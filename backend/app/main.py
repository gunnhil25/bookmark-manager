import asyncio
import json
import sqlite3
from contextlib import asynccontextmanager
from typing import Any, Optional

from fastapi import BackgroundTasks, Depends, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles
from webauthn import (
    base64url_to_bytes,
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.config import AUTH_ENABLED, FAVICON_DIR, STATIC_DIR, ensure_dirs
from app.database import claim_legacy_data_for_user, db_session, get_all_settings, init_db
from app.schemas import (
    AuthResponse,
    BatchAutoTagApplyRequest,
    BatchAutoTagRequest,
    BookmarkCreate,
    BookmarkOut,
    BookmarkUpdate,
    BulkDeleteRequest,
    BulkMoveRequest,
    BulkTagRequest,
    DuplicateGroup,
    DuplicateResolveRequest,
    FolderCreate,
    FolderOut,
    FolderUpdate,
    MetadataFetchRequest,
    MetadataFetchResponse,
    PasskeyLoginOptionsRequest,
    PasskeyLoginVerifyRequest,
    PasskeyOut,
    PasskeyRegisterVerifyRequest,
    PurgeLibraryRequest,
    SettingsUpdate,
    SmartCollectionCreate,
    SmartCollectionOut,
    TagCreate,
    TagOut,
    TagUpdate,
    UserLogin,
    UserOut,
    UserRegister,
    WorkspaceAddBookmarksRequest,
    WorkspaceCreate,
    WorkspaceOut,
    WorkspaceUpdate,
)
from app.services.auth import (
    consume_webauthn_challenge,
    create_access_token,
    get_current_user,
    get_rp_info,
    hash_password,
    store_webauthn_challenge,
    verify_password,
)
from app.services.duplicates import find_duplicate_groups, resolve_duplicates
from app.services.import_export import (
    build_browser_extension_zip,
    export_full_json,
    export_markdown,
    export_netscape_html,
    import_full_json,
    import_netscape_html,
)
from app.services.link_checker import (
    get_scan_state,
    remove_bookmark_from_scan_results,
    run_dead_link_scan,
)
from app.services.metadata import (
    download_and_cache_favicon,
    ensure_url_scheme,
    fetch_url_metadata,
    normalize_url,
    suggest_tags,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_dirs()
    init_db()
    yield


app = FastAPI(title="Bookmark Manager API", version="2.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _user_to_out(u: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": int(u["id"]),
        "username": u["username"],
        "display_name": u["display_name"] or u["username"],
        "is_admin": bool(u["is_admin"]),
        "created_at": u["created_at"],
    }


def hydrate_bookmarks(conn: sqlite3.Connection, rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    if not rows:
        return []
    bm_ids = [int(r["id"]) for r in rows]
    placeholders = ",".join("?" for _ in bm_ids)
    tag_rows = conn.execute(
        f"""
        SELECT bt.bookmark_id, t.id, t.name, t.color
        FROM bookmark_tags bt
        JOIN tags t ON t.id = bt.tag_id
        WHERE bt.bookmark_id IN ({placeholders})
        ORDER BY t.name ASC
        """,
        bm_ids,
    ).fetchall()

    tags_by_bm: dict[int, list[dict[str, Any]]] = {}
    for tr in tag_rows:
        tags_by_bm.setdefault(int(tr["bookmark_id"]), []).append(
            {"id": int(tr["id"]), "name": tr["name"], "color": tr["color"], "bookmark_count": 0}
        )

    result: list[dict[str, Any]] = []
    for r in rows:
        d = dict(r)
        d["is_pinned"] = bool(d["is_pinned"])
        d["tags"] = tags_by_bm.get(int(d["id"]), [])
        result.append(d)
    return result


async def _background_refresh_favicons(bookmark_items: list[tuple[int, str]]) -> None:
    sem = asyncio.Semaphore(6)

    async def process_one(bid: int, url: str) -> None:
        async with sem:
            try:
                favicon_path, favicon_url = await download_and_cache_favicon(url, [])
                if favicon_path:
                    with db_session() as conn:
                        conn.execute(
                            "UPDATE bookmarks SET favicon_path = ?, favicon_url = COALESCE(?, favicon_url) WHERE id = ?",
                            (favicon_path, favicon_url, bid),
                        )
            except Exception:
                pass

    await asyncio.gather(*(process_one(bid, url) for bid, url in bookmark_items))


@app.get("/api/v1/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


# ---------------- AUTH & PASSKEYS (WEBAUTHN) ---------------- #


@app.get("/api/v1/auth/status")
def auth_status():
    with db_session() as conn:
        user_count = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
        passkey_count = conn.execute("SELECT COUNT(*) AS cnt FROM passkeys").fetchone()["cnt"]
    return {
        "auth_enabled": AUTH_ENABLED,
        "has_users": user_count > 0,
        "has_passkeys": passkey_count > 0,
    }


@app.post("/api/v1/auth/register", response_model=AuthResponse, status_code=201)
def register_user(payload: UserRegister):
    username = payload.username.strip()
    display_name = payload.display_name.strip() or username
    with db_session() as conn:
        existing = conn.execute("SELECT id FROM users WHERE username = ? COLLATE NOCASE", (username,)).fetchone()
        if existing:
            raise HTTPException(status_code=409, detail="Username is already taken")
        total_users = conn.execute("SELECT COUNT(*) AS cnt FROM users").fetchone()["cnt"]
        is_first = total_users == 0
        cur = conn.execute(
            "INSERT INTO users (username, display_name, password_hash, is_admin) VALUES (?, ?, ?, ?)",
            (username, display_name, hash_password(payload.password), 1 if is_first else 0),
        )
        uid = int(cur.lastrowid)
        if is_first:
            claim_legacy_data_for_user(conn, uid)
        user = dict(conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone())
    token = create_access_token(uid, user["username"])
    return {"access_token": token, "user": _user_to_out(user)}


@app.post("/api/v1/auth/login", response_model=AuthResponse)
def login_user(payload: UserLogin):
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM users WHERE username = ? COLLATE NOCASE",
            (payload.username.strip(),),
        ).fetchone()
        if not row or not verify_password(payload.password, row["password_hash"]):
            raise HTTPException(status_code=401, detail="Invalid username or password")
        user = dict(row)
    token = create_access_token(int(user["id"]), user["username"])
    return {"access_token": token, "user": _user_to_out(user)}


@app.get("/api/v1/auth/me", response_model=UserOut)
def get_me(user: dict[str, Any] = Depends(get_current_user)):
    return _user_to_out(user)


@app.get("/api/v1/auth/passkeys", response_model=list[PasskeyOut])
def list_passkeys(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        rows = conn.execute(
            "SELECT id, device_name, created_at, last_used_at FROM passkeys WHERE user_id = ? ORDER BY id DESC",
            (int(user["id"]),),
        ).fetchall()
        return [dict(r) for r in rows]


@app.delete("/api/v1/auth/passkeys/{passkey_id}")
def delete_passkey(passkey_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        cur = conn.execute(
            "DELETE FROM passkeys WHERE id = ? AND user_id = ?",
            (passkey_id, int(user["id"])),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Passkey not found")
    return {"deleted": True}


@app.post("/api/v1/auth/passkey/register/options")
def passkey_register_options(request: Request, user: dict[str, Any] = Depends(get_current_user)):
    rp_id, _ = get_rp_info(request)
    uid = int(user["id"])
    with db_session() as conn:
        existing_rows = conn.execute(
            "SELECT credential_id FROM passkeys WHERE user_id = ?",
            (uid,),
        ).fetchall()

    exclude_credentials = [
        PublicKeyCredentialDescriptor(id=base64url_to_bytes(r["credential_id"]))
        for r in existing_rows
    ]

    options = generate_registration_options(
        rp_id=rp_id,
        rp_name="Bookmark Manager",
        user_id=str(uid).encode("utf-8"),
        user_name=user["username"],
        user_display_name=user["display_name"] or user["username"],
        exclude_credentials=exclude_credentials,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.PREFERRED,
        ),
    )
    challenge_id = store_webauthn_challenge(options.challenge, uid)
    return {"challenge_id": challenge_id, "options": json.loads(options_to_json(options))}


@app.post("/api/v1/auth/passkey/register/verify", response_model=PasskeyOut)
def passkey_register_verify(
    req: PasskeyRegisterVerifyRequest,
    request: Request,
    user: dict[str, Any] = Depends(get_current_user),
):
    rp_id, expected_origin = get_rp_info(request)
    expected_challenge, challenge_uid = consume_webauthn_challenge(req.challenge_id)
    uid = int(user["id"])
    if challenge_uid != uid:
        raise HTTPException(status_code=400, detail="Passkey challenge user mismatch")

    try:
        verification = verify_registration_response(
            credential=req.credential,
            expected_challenge=expected_challenge,
            expected_origin=expected_origin,
            expected_rp_id=rp_id,
            require_user_verification=False,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Passkey registration failed: {exc}")

    cred_id_b64 = bytes_to_base64url(verification.credential_id)
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO passkeys (user_id, credential_id, public_key, sign_count, device_name)
            VALUES (?, ?, ?, ?, ?)
            """,
            (
                uid,
                cred_id_b64,
                verification.credential_public_key,
                verification.sign_count,
                req.device_name.strip() or "Passkey",
            ),
        )
        row = conn.execute(
            "SELECT id, device_name, created_at, last_used_at FROM passkeys WHERE id = ?",
            (int(cur.lastrowid),),
        ).fetchone()
        return dict(row)


@app.post("/api/v1/auth/passkey/login/options")
def passkey_login_options(req: PasskeyLoginOptionsRequest, request: Request):
    rp_id, _ = get_rp_info(request)
    allow_credentials: list[PublicKeyCredentialDescriptor] = []
    uid: Optional[int] = None

    if req.username and req.username.strip():
        with db_session() as conn:
            u = conn.execute(
                "SELECT id FROM users WHERE username = ? COLLATE NOCASE",
                (req.username.strip(),),
            ).fetchone()
            if u:
                uid = int(u["id"])
                rows = conn.execute(
                    "SELECT credential_id FROM passkeys WHERE user_id = ?",
                    (uid,),
                ).fetchall()
                allow_credentials = [
                    PublicKeyCredentialDescriptor(id=base64url_to_bytes(r["credential_id"]))
                    for r in rows
                ]

    options = generate_authentication_options(
        rp_id=rp_id,
        allow_credentials=allow_credentials or None,
        user_verification=UserVerificationRequirement.PREFERRED,
    )
    challenge_id = store_webauthn_challenge(options.challenge, uid)
    return {"challenge_id": challenge_id, "options": json.loads(options_to_json(options))}


@app.post("/api/v1/auth/passkey/login/verify", response_model=AuthResponse)
def passkey_login_verify(req: PasskeyLoginVerifyRequest, request: Request):
    rp_id, expected_origin = get_rp_info(request)
    expected_challenge, _ = consume_webauthn_challenge(req.challenge_id)

    raw_id = req.credential.get("id") or req.credential.get("rawId")
    if not raw_id:
        raise HTTPException(status_code=400, detail="Missing credential ID")

    with db_session() as conn:
        pk = conn.execute(
            "SELECT * FROM passkeys WHERE credential_id = ?",
            (raw_id,),
        ).fetchone()
        if not pk:
            raise HTTPException(status_code=401, detail="Passkey not recognized")

        try:
            verification = verify_authentication_response(
                credential=req.credential,
                expected_challenge=expected_challenge,
                expected_origin=expected_origin,
                expected_rp_id=rp_id,
                credential_public_key=pk["public_key"],
                credential_current_sign_count=int(pk["sign_count"]),
                require_user_verification=False,
            )
        except Exception as exc:
            raise HTTPException(status_code=401, detail=f"Passkey verification failed: {exc}")

        conn.execute(
            "UPDATE passkeys SET sign_count = ?, last_used_at = datetime('now') WHERE id = ?",
            (verification.new_sign_count, int(pk["id"])),
        )
        user = dict(conn.execute("SELECT * FROM users WHERE id = ?", (int(pk["user_id"]),)).fetchone())

    token = create_access_token(int(user["id"]), user["username"])
    return {"access_token": token, "user": _user_to_out(user)}


# ---------------- FAVICONS ---------------- #


@app.get("/api/v1/favicons/{filename}")
def get_favicon(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=400, detail="Invalid filename")
    path = FAVICON_DIR / filename
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Favicon not found")
    return FileResponse(path, headers={"Cache-Control": "public, max-age=2592000"})


@app.post("/api/v1/favicons/refresh-missing")
async def refresh_missing_favicons(
    background_tasks: BackgroundTasks,
    user: dict[str, Any] = Depends(get_current_user),
):
    with db_session() as conn:
        rows = conn.execute(
            "SELECT id, url FROM bookmarks WHERE user_id = ? AND (favicon_path IS NULL OR favicon_path = '')",
            (int(user["id"]),),
        ).fetchall()
    items = [(int(r["id"]), r["url"]) for r in rows]
    if items:
        background_tasks.add_task(_background_refresh_favicons, items)
    return {"queued": len(items)}


# ---------------- METADATA & TAG SUGGESTION ---------------- #


@app.post("/api/v1/metadata/fetch", response_model=MetadataFetchResponse)
async def fetch_metadata(req: MetadataFetchRequest, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        existing_tags = [
            dict(r)
            for r in conn.execute("SELECT id, name, color FROM tags WHERE user_id = ?", (int(user["id"]),)).fetchall()
        ]
    return await fetch_url_metadata(req.url, existing_tags=existing_tags)


@app.post("/api/v1/tags/auto-suggest-batch")
def batch_auto_suggest_tags(
    req: BatchAutoTagRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    with db_session() as conn:
        existing_tags = [
            dict(r)
            for r in conn.execute("SELECT id, name, color FROM tags WHERE user_id = ?", (uid,)).fetchall()
        ]
        bm_rows = conn.execute(
            "SELECT * FROM bookmarks WHERE user_id = ? ORDER BY id DESC",
            (uid,),
        ).fetchall()
        bookmarks = hydrate_bookmarks(conn, bm_rows)

    proposals: list[dict[str, Any]] = []
    for bm in bookmarks:
        if req.untagged_only and bm["tags"]:
            continue
        current_names = {t["name"].lower() for t in bm["tags"]}
        suggestions = suggest_tags(
            bm["url"],
            bm["title"],
            bm["description"],
            bm["notes"],
            existing_tags,
        )
        new_suggestions = [s for s in suggestions if s["name"].lower() not in current_names]
        if new_suggestions:
            proposals.append(
                {
                    "bookmark_id": bm["id"],
                    "title": bm["title"],
                    "url": bm["url"],
                    "favicon_path": bm["favicon_path"],
                    "current_tags": bm["tags"],
                    "suggested_tags": new_suggestions,
                }
            )
    return {"total_scanned": len(bookmarks), "matched": len(proposals), "proposals": proposals}


@app.post("/api/v1/tags/apply-batch")
def batch_apply_tags(
    req: BatchAutoTagApplyRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    applied_links = 0
    created_tags = 0
    with db_session() as conn:
        for item in req.items:
            bm = conn.execute(
                "SELECT id FROM bookmarks WHERE id = ? AND user_id = ?",
                (item.bookmark_id, uid),
            ).fetchone()
            if not bm:
                continue
            for t in item.tags:
                clean = t.name.strip()
                if not clean:
                    continue
                existing = conn.execute(
                    "SELECT id FROM tags WHERE user_id = ? AND name = ? COLLATE NOCASE",
                    (uid, clean),
                ).fetchone()
                if existing:
                    tid = int(existing["id"])
                else:
                    cur = conn.execute(
                        "INSERT INTO tags (user_id, name, color) VALUES (?, ?, ?)",
                        (uid, clean, t.color),
                    )
                    tid = int(cur.lastrowid)
                    created_tags += 1
                res = conn.execute(
                    "INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)",
                    (item.bookmark_id, tid),
                )
                if res.rowcount > 0:
                    applied_links += 1
    return {"applied_links": applied_links, "created_tags": created_tags}


# ---------------- DEAD LINK CHECKER ---------------- #


@app.post("/api/v1/links/check")
async def start_link_check(
    background_tasks: BackgroundTasks,
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    current = get_scan_state(uid)
    if current["status"] == "running":
        return current
    background_tasks.add_task(run_dead_link_scan, uid)
    return {"status": "running", "checked": 0, "total": 0, "results": []}


@app.get("/api/v1/links/check/status")
def link_check_status(user: dict[str, Any] = Depends(get_current_user)):
    return get_scan_state(int(user["id"]))


# ---------------- BOOKMARKS ---------------- #


@app.get("/api/v1/bookmarks", response_model=list[BookmarkOut])
def list_bookmarks(
    q: Optional[str] = Query(default=None),
    folder_id: Optional[int] = Query(default=None),
    uncategorized: bool = Query(default=False),
    tag_ids: Optional[str] = Query(default=None, description="Comma-separated tag IDs"),
    sort: str = Query(default="created_desc"),
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    with db_session() as conn:
        clauses: list[str] = ["b.user_id = ?"]
        params: list[Any] = [uid]

        if uncategorized:
            clauses.append("b.folder_id IS NULL")
        elif folder_id is not None:
            clauses.append("b.folder_id = ?")
            params.append(folder_id)

        if q and q.strip():
            like = f"%{q.strip()}%"
            clauses.append(
                """(
                    b.title LIKE ? OR b.url LIKE ? OR b.description LIKE ? OR b.notes LIKE ?
                    OR EXISTS (
                        SELECT 1 FROM bookmark_tags bt
                        JOIN tags t ON t.id = bt.tag_id
                        WHERE bt.bookmark_id = b.id AND t.name LIKE ?
                    )
                )"""
            )
            params.extend([like, like, like, like, like])

        if tag_ids:
            parsed_ids = [int(x) for x in tag_ids.split(",") if x.strip().isdigit()]
            for tid in parsed_ids:
                clauses.append(
                    "EXISTS (SELECT 1 FROM bookmark_tags bt WHERE bt.bookmark_id = b.id AND bt.tag_id = ?)"
                )
                params.append(tid)

        where_sql = f"WHERE {' AND '.join(clauses)}"
        order_map = {
            "created_desc": "b.is_pinned DESC, b.created_at DESC, b.id DESC",
            "created_asc": "b.is_pinned DESC, b.created_at ASC, b.id ASC",
            "visits_desc": "b.visit_count DESC, b.last_visited_at DESC, b.id DESC",
            "title_asc": "LOWER(CASE WHEN b.title != '' THEN b.title ELSE b.url END) ASC",
            "updated_desc": "b.updated_at DESC, b.id DESC",
        }
        order_sql = order_map.get(sort, order_map["created_desc"])

        rows = conn.execute(f"SELECT b.* FROM bookmarks b {where_sql} ORDER BY {order_sql}", params).fetchall()
        return hydrate_bookmarks(conn, rows)


@app.post("/api/v1/bookmarks", response_model=BookmarkOut, status_code=201)
async def create_bookmark(payload: BookmarkCreate, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    url = ensure_url_scheme(payload.url)
    norm = normalize_url(url)

    title = payload.title.strip()
    description = payload.description.strip()
    favicon_path = payload.favicon_path
    favicon_url = payload.favicon_url
    og_image = payload.og_image

    if payload.fetch_metadata and (not favicon_path or not title):
        meta = await fetch_url_metadata(url)
        if not title and meta["title"]:
            title = meta["title"]
        if not description and meta["description"]:
            description = meta["description"]
        if not favicon_path and meta["favicon_path"]:
            favicon_path = meta["favicon_path"]
        if not favicon_url and meta["favicon_url"]:
            favicon_url = meta["favicon_url"]
        if not og_image and meta["og_image"]:
            og_image = meta["og_image"]

    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO bookmarks (
                user_id, url, normalized_url, title, description, notes, folder_id,
                favicon_path, favicon_url, og_image, is_pinned
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                uid,
                url,
                norm,
                title,
                description,
                payload.notes.strip(),
                payload.folder_id,
                favicon_path,
                favicon_url,
                og_image,
                1 if payload.is_pinned else 0,
            ),
        )
        bm_id = int(cur.lastrowid)

        all_tag_ids = set(payload.tag_ids)
        for tname in payload.tag_names:
            clean = tname.strip()
            if not clean:
                continue
            existing = conn.execute(
                "SELECT id FROM tags WHERE user_id = ? AND name = ? COLLATE NOCASE",
                (uid, clean),
            ).fetchone()
            if existing:
                all_tag_ids.add(int(existing["id"]))
            else:
                tcur = conn.execute("INSERT INTO tags (user_id, name) VALUES (?, ?)", (uid, clean))
                all_tag_ids.add(int(tcur.lastrowid))

        for tid in all_tag_ids:
            conn.execute(
                "INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)",
                (bm_id, tid),
            )

        row = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bm_id,)).fetchone()
        return hydrate_bookmarks(conn, [row])[0]


@app.put("/api/v1/bookmarks/{bookmark_id}", response_model=BookmarkOut)
def update_bookmark(
    bookmark_id: int,
    payload: BookmarkUpdate,
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM bookmarks WHERE id = ? AND user_id = ?",
            (bookmark_id, uid),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Bookmark not found")

        updates: list[str] = []
        params: list[Any] = []

        if payload.url is not None:
            url = ensure_url_scheme(payload.url)
            updates.extend(["url = ?", "normalized_url = ?"])
            params.extend([url, normalize_url(url)])
        if payload.title is not None:
            updates.append("title = ?")
            params.append(payload.title.strip())
        if payload.description is not None:
            updates.append("description = ?")
            params.append(payload.description.strip())
        if payload.notes is not None:
            updates.append("notes = ?")
            params.append(payload.notes.strip())
        if payload.clear_folder:
            updates.append("folder_id = NULL")
        elif payload.folder_id is not None:
            updates.append("folder_id = ?")
            params.append(payload.folder_id)
        if payload.favicon_path is not None:
            updates.append("favicon_path = ?")
            params.append(payload.favicon_path)
        if payload.og_image is not None:
            updates.append("og_image = ?")
            params.append(payload.og_image)
        if payload.is_pinned is not None:
            updates.append("is_pinned = ?")
            params.append(1 if payload.is_pinned else 0)
        if payload.position is not None:
            updates.append("position = ?")
            params.append(payload.position)

        if updates:
            updates.append("updated_at = datetime('now')")
            params.extend([bookmark_id, uid])
            conn.execute(f"UPDATE bookmarks SET {', '.join(updates)} WHERE id = ? AND user_id = ?", params)

        if payload.tag_ids is not None:
            conn.execute("DELETE FROM bookmark_tags WHERE bookmark_id = ?", (bookmark_id,))
            for tid in set(payload.tag_ids):
                conn.execute(
                    "INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)",
                    (bookmark_id, tid),
                )

        row = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
        return hydrate_bookmarks(conn, [row])[0]


@app.delete("/api/v1/bookmarks/{bookmark_id}")
def delete_bookmark(bookmark_id: int, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        cur = conn.execute("DELETE FROM bookmarks WHERE id = ? AND user_id = ?", (bookmark_id, uid))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Bookmark not found")
    remove_bookmark_from_scan_results(uid, bookmark_id)
    return {"deleted": True, "id": bookmark_id}


@app.post("/api/v1/bookmarks/{bookmark_id}/visit", response_model=BookmarkOut)
def record_visit(bookmark_id: int, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        cur = conn.execute(
            """
            UPDATE bookmarks
            SET visit_count = visit_count + 1, last_visited_at = datetime('now')
            WHERE id = ? AND user_id = ?
            """,
            (bookmark_id, uid),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Bookmark not found")
        row = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
        return hydrate_bookmarks(conn, [row])[0]


@app.post("/api/v1/bookmarks/{bookmark_id}/refresh-favicon", response_model=BookmarkOut)
async def refresh_single_favicon(bookmark_id: int, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        row = conn.execute(
            "SELECT * FROM bookmarks WHERE id = ? AND user_id = ?",
            (bookmark_id, uid),
        ).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="Bookmark not found")
        url = row["url"]

    meta = await fetch_url_metadata(url)
    with db_session() as conn:
        conn.execute(
            """
            UPDATE bookmarks
            SET favicon_path = COALESCE(?, favicon_path),
                favicon_url = COALESCE(?, favicon_url),
                og_image = COALESCE(?, og_image),
                updated_at = datetime('now')
            WHERE id = ? AND user_id = ?
            """,
            (meta["favicon_path"], meta["favicon_url"], meta["og_image"], bookmark_id, uid),
        )
        updated = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
        return hydrate_bookmarks(conn, [updated])[0]


@app.post("/api/v1/bookmarks/bulk-move")
def bulk_move_bookmarks(req: BulkMoveRequest, user: dict[str, Any] = Depends(get_current_user)):
    if not req.bookmark_ids:
        return {"updated": 0}
    uid = int(user["id"])
    placeholders = ",".join("?" for _ in req.bookmark_ids)
    with db_session() as conn:
        cur = conn.execute(
            f"UPDATE bookmarks SET folder_id = ?, updated_at = datetime('now') WHERE user_id = ? AND id IN ({placeholders})",
            [req.folder_id, uid, *req.bookmark_ids],
        )
        return {"updated": cur.rowcount}


@app.post("/api/v1/bookmarks/bulk-tag")
def bulk_tag_bookmarks(req: BulkTagRequest, user: dict[str, Any] = Depends(get_current_user)):
    if not req.bookmark_ids or not req.tag_ids:
        return {"added": 0}
    uid = int(user["id"])
    added = 0
    with db_session() as conn:
        bm_ph = ",".join("?" for _ in req.bookmark_ids)
        valid_bms = [
            int(r["id"])
            for r in conn.execute(
                f"SELECT id FROM bookmarks WHERE user_id = ? AND id IN ({bm_ph})",
                [uid, *req.bookmark_ids],
            ).fetchall()
        ]
        tag_ph = ",".join("?" for _ in req.tag_ids)
        valid_tags = [
            int(r["id"])
            for r in conn.execute(
                f"SELECT id FROM tags WHERE user_id = ? AND id IN ({tag_ph})",
                [uid, *req.tag_ids],
            ).fetchall()
        ]
        for bid in valid_bms:
            for tid in valid_tags:
                cur = conn.execute(
                    "INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)",
                    (bid, tid),
                )
                if cur.rowcount > 0:
                    added += 1
    return {"added": added}


@app.post("/api/v1/bookmarks/bulk-delete")
def bulk_delete_bookmarks(req: BulkDeleteRequest, user: dict[str, Any] = Depends(get_current_user)):
    if not req.bookmark_ids:
        return {"deleted": 0}
    uid = int(user["id"])
    placeholders = ",".join("?" for _ in req.bookmark_ids)
    with db_session() as conn:
        cur = conn.execute(
            f"DELETE FROM bookmarks WHERE user_id = ? AND id IN ({placeholders})",
            [uid, *req.bookmark_ids],
        )
        deleted = cur.rowcount
    for bid in req.bookmark_ids:
        remove_bookmark_from_scan_results(uid, bid)
    return {"deleted": deleted}


@app.post("/api/v1/bookmarks/purge")
def purge_library(req: PurgeLibraryRequest, user: dict[str, Any] = Depends(get_current_user)):
    if req.confirmation.strip().upper() != "DELETE":
        raise HTTPException(status_code=400, detail="Confirmation text must be 'DELETE'")
    uid = int(user["id"])
    counts = {"bookmarks": 0, "folders": 0, "tags": 0, "workspaces": 0}
    with db_session() as conn:
        counts["bookmarks"] = conn.execute("DELETE FROM bookmarks WHERE user_id = ?", (uid,)).rowcount
        if req.include_folders:
            counts["folders"] = conn.execute("DELETE FROM folders WHERE user_id = ?", (uid,)).rowcount
        if req.include_tags:
            counts["tags"] = conn.execute("DELETE FROM tags WHERE user_id = ?", (uid,)).rowcount
        if req.include_workspaces:
            counts["workspaces"] = conn.execute("DELETE FROM workspaces WHERE user_id = ?", (uid,)).rowcount
    return {"purged": True, **counts}


# ---------------- FOLDERS ---------------- #


@app.get("/api/v1/folders", response_model=list[FolderOut])
def list_folders(user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT f.*, COUNT(b.id) AS bookmark_count
            FROM folders f
            LEFT JOIN bookmarks b ON b.folder_id = f.id AND b.user_id = f.user_id
            WHERE f.user_id = ?
            GROUP BY f.id
            ORDER BY f.position ASC, f.name COLLATE NOCASE ASC
            """,
            (uid,),
        ).fetchall()
        return [dict(r) for r in rows]


@app.post("/api/v1/folders", response_model=FolderOut, status_code=201)
def create_folder(payload: FolderCreate, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        cur = conn.execute(
            "INSERT INTO folders (user_id, name, parent_id, icon, color, position) VALUES (?, ?, ?, ?, ?, ?)",
            (uid, payload.name.strip(), payload.parent_id, payload.icon, payload.color, payload.position),
        )
        fid = int(cur.lastrowid)
        row = conn.execute("SELECT *, 0 AS bookmark_count FROM folders WHERE id = ?", (fid,)).fetchone()
        return dict(row)


@app.put("/api/v1/folders/{folder_id}", response_model=FolderOut)
def update_folder(
    folder_id: int,
    payload: FolderUpdate,
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM folders WHERE id = ? AND user_id = ?",
            (folder_id, uid),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Folder not found")
        if payload.parent_id == folder_id:
            raise HTTPException(status_code=400, detail="Folder cannot be its own parent")

        if payload.parent_id is not None:
            curr: Optional[int] = payload.parent_id
            while curr is not None:
                if curr == folder_id:
                    raise HTTPException(status_code=400, detail="Circular folder nesting is not allowed")
                p = conn.execute("SELECT parent_id FROM folders WHERE id = ? AND user_id = ?", (curr, uid)).fetchone()
                curr = p["parent_id"] if p else None

        updates: list[str] = []
        params: list[Any] = []
        if payload.name is not None:
            updates.append("name = ?")
            params.append(payload.name.strip())
        if payload.clear_parent:
            updates.append("parent_id = NULL")
        elif payload.parent_id is not None:
            updates.append("parent_id = ?")
            params.append(payload.parent_id)
        if payload.icon is not None:
            updates.append("icon = ?")
            params.append(payload.icon)
        if payload.color is not None:
            updates.append("color = ?")
            params.append(payload.color)
        if payload.position is not None:
            updates.append("position = ?")
            params.append(payload.position)

        if updates:
            params.extend([folder_id, uid])
            conn.execute(f"UPDATE folders SET {', '.join(updates)} WHERE id = ? AND user_id = ?", params)

        row = conn.execute(
            """
            SELECT f.*, COUNT(b.id) AS bookmark_count
            FROM folders f
            LEFT JOIN bookmarks b ON b.folder_id = f.id
            WHERE f.id = ?
            GROUP BY f.id
            """,
            (folder_id,),
        ).fetchone()
        return dict(row)


@app.delete("/api/v1/folders/{folder_id}")
def delete_folder(folder_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        cur = conn.execute(
            "DELETE FROM folders WHERE id = ? AND user_id = ?",
            (folder_id, int(user["id"])),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Folder not found")
    return {"deleted": True, "id": folder_id}


# ---------------- TAGS ---------------- #


@app.get("/api/v1/tags", response_model=list[TagOut])
def list_tags(user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT t.id, t.name, t.color, COUNT(bt.bookmark_id) AS bookmark_count
            FROM tags t
            LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
            WHERE t.user_id = ?
            GROUP BY t.id
            ORDER BY t.name COLLATE NOCASE ASC
            """,
            (uid,),
        ).fetchall()
        return [dict(r) for r in rows]


@app.post("/api/v1/tags", response_model=TagOut, status_code=201)
def create_tag(payload: TagCreate, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        existing = conn.execute(
            "SELECT id, name, color FROM tags WHERE user_id = ? AND name = ? COLLATE NOCASE",
            (uid, payload.name.strip()),
        ).fetchone()
        if existing:
            return {**dict(existing), "bookmark_count": 0}
        cur = conn.execute(
            "INSERT INTO tags (user_id, name, color) VALUES (?, ?, ?)",
            (uid, payload.name.strip(), payload.color),
        )
        tid = int(cur.lastrowid)
        return {"id": tid, "name": payload.name.strip(), "color": payload.color, "bookmark_count": 0}


@app.put("/api/v1/tags/{tag_id}", response_model=TagOut)
def update_tag(tag_id: int, payload: TagUpdate, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM tags WHERE id = ? AND user_id = ?",
            (tag_id, uid),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Tag not found")
        updates: list[str] = []
        params: list[Any] = []
        if payload.name is not None:
            dup = conn.execute(
                "SELECT id FROM tags WHERE user_id = ? AND name = ? COLLATE NOCASE AND id != ?",
                (uid, payload.name.strip(), tag_id),
            ).fetchone()
            if dup:
                raise HTTPException(status_code=409, detail="Tag name already exists")
            updates.append("name = ?")
            params.append(payload.name.strip())
        if payload.color is not None:
            updates.append("color = ?")
            params.append(payload.color)
        if updates:
            params.extend([tag_id, uid])
            conn.execute(f"UPDATE tags SET {', '.join(updates)} WHERE id = ? AND user_id = ?", params)
        row = conn.execute(
            """
            SELECT t.id, t.name, t.color, COUNT(bt.bookmark_id) AS bookmark_count
            FROM tags t
            LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
            WHERE t.id = ?
            GROUP BY t.id
            """,
            (tag_id,),
        ).fetchone()
        return dict(row)


@app.delete("/api/v1/tags/{tag_id}")
def delete_tag(tag_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        cur = conn.execute(
            "DELETE FROM tags WHERE id = ? AND user_id = ?",
            (tag_id, int(user["id"])),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Tag not found")
    return {"deleted": True, "id": tag_id}


# ---------------- WORKSPACES ---------------- #


def _hydrate_workspaces(conn: sqlite3.Connection, ws_rows: list[sqlite3.Row]) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for ws in ws_rows:
        bm_rows = conn.execute(
            """
            SELECT b.*
            FROM workspace_bookmarks wb
            JOIN bookmarks b ON b.id = wb.bookmark_id
            WHERE wb.workspace_id = ?
            ORDER BY wb.position ASC, wb.bookmark_id ASC
            """,
            (ws["id"],),
        ).fetchall()
        d = dict(ws)
        d["bookmarks"] = hydrate_bookmarks(conn, bm_rows)
        result.append(d)
    return result


@app.get("/api/v1/workspaces", response_model=list[WorkspaceOut])
def list_workspaces(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM workspaces WHERE user_id = ? ORDER BY position ASC, id ASC",
            (int(user["id"]),),
        ).fetchall()
        return _hydrate_workspaces(conn, rows)


@app.post("/api/v1/workspaces", response_model=WorkspaceOut, status_code=201)
def create_workspace(payload: WorkspaceCreate, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        cur = conn.execute(
            "INSERT INTO workspaces (user_id, name, description, icon, color) VALUES (?, ?, ?, ?, ?)",
            (uid, payload.name.strip(), payload.description.strip(), payload.icon, payload.color),
        )
        ws_id = int(cur.lastrowid)
        for idx, bid in enumerate(payload.bookmark_ids):
            conn.execute(
                "INSERT OR IGNORE INTO workspace_bookmarks (workspace_id, bookmark_id, position) VALUES (?, ?, ?)",
                (ws_id, bid, idx),
            )
        row = conn.execute("SELECT * FROM workspaces WHERE id = ?", (ws_id,)).fetchone()
        return _hydrate_workspaces(conn, [row])[0]


@app.put("/api/v1/workspaces/{workspace_id}", response_model=WorkspaceOut)
def update_workspace(
    workspace_id: int,
    payload: WorkspaceUpdate,
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    with db_session() as conn:
        existing = conn.execute(
            "SELECT * FROM workspaces WHERE id = ? AND user_id = ?",
            (workspace_id, uid),
        ).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Workspace not found")
        updates: list[str] = []
        params: list[Any] = []
        if payload.name is not None:
            updates.append("name = ?")
            params.append(payload.name.strip())
        if payload.description is not None:
            updates.append("description = ?")
            params.append(payload.description.strip())
        if payload.icon is not None:
            updates.append("icon = ?")
            params.append(payload.icon)
        if payload.color is not None:
            updates.append("color = ?")
            params.append(payload.color)
        if updates:
            params.extend([workspace_id, uid])
            conn.execute(f"UPDATE workspaces SET {', '.join(updates)} WHERE id = ? AND user_id = ?", params)

        if payload.bookmark_ids is not None:
            conn.execute("DELETE FROM workspace_bookmarks WHERE workspace_id = ?", (workspace_id,))
            for idx, bid in enumerate(payload.bookmark_ids):
                conn.execute(
                    "INSERT OR IGNORE INTO workspace_bookmarks (workspace_id, bookmark_id, position) VALUES (?, ?, ?)",
                    (workspace_id, bid, idx),
                )

        row = conn.execute("SELECT * FROM workspaces WHERE id = ?", (workspace_id,)).fetchone()
        return _hydrate_workspaces(conn, [row])[0]


@app.post("/api/v1/workspaces/{workspace_id}/add-bookmarks", response_model=WorkspaceOut)
def add_bookmarks_to_workspace(
    workspace_id: int,
    req: WorkspaceAddBookmarksRequest,
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    with db_session() as conn:
        ws = conn.execute(
            "SELECT * FROM workspaces WHERE id = ? AND user_id = ?",
            (workspace_id, uid),
        ).fetchone()
        if not ws:
            raise HTTPException(status_code=404, detail="Workspace not found")
        max_pos = conn.execute(
            "SELECT COALESCE(MAX(position), -1) AS mp FROM workspace_bookmarks WHERE workspace_id = ?",
            (workspace_id,),
        ).fetchone()["mp"]
        for offset, bid in enumerate(req.bookmark_ids, start=1):
            conn.execute(
                "INSERT OR IGNORE INTO workspace_bookmarks (workspace_id, bookmark_id, position) VALUES (?, ?, ?)",
                (workspace_id, bid, int(max_pos) + offset),
            )
        row = conn.execute("SELECT * FROM workspaces WHERE id = ?", (workspace_id,)).fetchone()
        return _hydrate_workspaces(conn, [row])[0]


@app.delete("/api/v1/workspaces/{workspace_id}")
def delete_workspace(workspace_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        cur = conn.execute(
            "DELETE FROM workspaces WHERE id = ? AND user_id = ?",
            (workspace_id, int(user["id"])),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Workspace not found")
    return {"deleted": True, "id": workspace_id}


@app.post("/api/v1/workspaces/{workspace_id}/launch")
def launch_workspace(workspace_id: int, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        ws = conn.execute(
            "SELECT * FROM workspaces WHERE id = ? AND user_id = ?",
            (workspace_id, uid),
        ).fetchone()
        if not ws:
            raise HTTPException(status_code=404, detail="Workspace not found")
        rows = conn.execute(
            """
            SELECT b.id, b.url, b.title
            FROM workspace_bookmarks wb
            JOIN bookmarks b ON b.id = wb.bookmark_id
            WHERE wb.workspace_id = ?
            ORDER BY wb.position ASC
            """,
            (workspace_id,),
        ).fetchall()
        bm_ids = [int(r["id"]) for r in rows]
        if bm_ids:
            placeholders = ",".join("?" for _ in bm_ids)
            conn.execute(
                f"UPDATE bookmarks SET visit_count = visit_count + 1, last_visited_at = datetime('now') WHERE id IN ({placeholders})",
                bm_ids,
            )
        return {"workspace_id": workspace_id, "urls": [r["url"] for r in rows], "count": len(rows)}


# ---------------- SMART COLLECTIONS ---------------- #


@app.get("/api/v1/collections", response_model=list[SmartCollectionOut])
def list_collections(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        rows = conn.execute(
            "SELECT * FROM smart_collections WHERE user_id = ? ORDER BY id ASC",
            (int(user["id"]),),
        ).fetchall()
        result: list[dict[str, Any]] = []
        for r in rows:
            result.append(
                {
                    "id": int(r["id"]),
                    "name": r["name"],
                    "color": r["color"],
                    "filters": json.loads(r["filters_json"] or "{}"),
                    "tag_ids": json.loads(r["tag_ids_json"] or "[]"),
                    "sort_by": r["sort_by"],
                    "created_at": r["created_at"],
                }
            )
        return result


@app.post("/api/v1/collections", response_model=SmartCollectionOut, status_code=201)
def create_collection(payload: SmartCollectionCreate, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        cur = conn.execute(
            """
            INSERT INTO smart_collections (user_id, name, color, filters_json, tag_ids_json, sort_by)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                uid,
                payload.name.strip(),
                payload.color,
                json.dumps(payload.filters),
                json.dumps(payload.tag_ids),
                payload.sort_by,
            ),
        )
        r = conn.execute("SELECT * FROM smart_collections WHERE id = ?", (int(cur.lastrowid),)).fetchone()
        return {
            "id": int(r["id"]),
            "name": r["name"],
            "color": r["color"],
            "filters": json.loads(r["filters_json"] or "{}"),
            "tag_ids": json.loads(r["tag_ids_json"] or "[]"),
            "sort_by": r["sort_by"],
            "created_at": r["created_at"],
        }


@app.delete("/api/v1/collections/{collection_id}")
def delete_collection(collection_id: int, user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        cur = conn.execute(
            "DELETE FROM smart_collections WHERE id = ? AND user_id = ?",
            (collection_id, int(user["id"])),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Collection not found")
    return {"deleted": True, "id": collection_id}


# ---------------- DUPLICATES ---------------- #


@app.get("/api/v1/duplicates", response_model=list[DuplicateGroup])
def list_duplicates(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        return find_duplicate_groups(conn, int(user["id"]), hydrate_bookmarks)


@app.post("/api/v1/duplicates/resolve")
def resolve_duplicate_group(req: DuplicateResolveRequest, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        exists = conn.execute(
            "SELECT id FROM bookmarks WHERE id = ? AND user_id = ?",
            (req.keep_id, uid),
        ).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Bookmark to keep not found")
        return resolve_duplicates(
            conn,
            user_id=uid,
            keep_id=req.keep_id,
            delete_ids=req.delete_ids,
            merge_tags=req.merge_tags,
            merge_visits=req.merge_visits,
        )


# ---------------- IMPORT & EXPORT ---------------- #


@app.post("/api/v1/import/html")
async def import_html_bookmarks(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    skip_duplicates: bool = Query(default=True),
    root_folder_name: Optional[str] = Query(default=None),
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    raw = await file.read()
    try:
        content = raw.decode("utf-8")
    except UnicodeDecodeError:
        content = raw.decode("latin-1", errors="ignore")

    with db_session() as conn:
        stats = import_netscape_html(
            conn,
            uid,
            content,
            skip_duplicates=skip_duplicates,
            root_folder_name=root_folder_name.strip() if root_folder_name else None,
        )
        missing = conn.execute(
            "SELECT id, url FROM bookmarks WHERE user_id = ? AND (favicon_path IS NULL OR favicon_path = '')",
            (uid,),
        ).fetchall()
        missing_items = [(int(r["id"]), r["url"]) for r in missing]

    if missing_items:
        background_tasks.add_task(_background_refresh_favicons, missing_items)

    return {**stats, "favicons_queued": len(missing_items)}


@app.post("/api/v1/import/json")
async def import_json_bookmarks(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    skip_duplicates: bool = Query(default=True),
    user: dict[str, Any] = Depends(get_current_user),
):
    uid = int(user["id"])
    raw = await file.read()
    try:
        payload = json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid JSON file: {exc}")

    with db_session() as conn:
        stats = import_full_json(conn, uid, payload, skip_duplicates=skip_duplicates)
        missing = conn.execute(
            "SELECT id, url FROM bookmarks WHERE user_id = ? AND (favicon_path IS NULL OR favicon_path = '')",
            (uid,),
        ).fetchall()
        missing_items = [(int(r["id"]), r["url"]) for r in missing]

    if missing_items:
        background_tasks.add_task(_background_refresh_favicons, missing_items)

    return {**stats, "favicons_queued": len(missing_items)}


@app.get("/api/v1/export/html")
def export_html(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        content = export_netscape_html(conn, int(user["id"]))
    return Response(
        content=content,
        media_type="text/html; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="bookmarks.html"'},
    )


@app.get("/api/v1/export/json")
def export_json(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        data = export_full_json(conn, int(user["id"]))
    return JSONResponse(
        content=data,
        headers={"Content-Disposition": 'attachment; filename="bookmarks-backup.json"'},
    )


@app.get("/api/v1/export/markdown")
def export_md(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        content = export_markdown(conn, int(user["id"]))
    return PlainTextResponse(
        content=content,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="bookmarks.md"'},
    )


@app.get("/api/v1/extension/download")
def download_extension(request: Request, base_url: Optional[str] = Query(default=None)):
    origin = base_url or str(request.base_url).rstrip("/")
    zip_bytes = build_browser_extension_zip(origin)
    return Response(
        content=zip_bytes,
        media_type="application/zip",
        headers={"Content-Disposition": 'attachment; filename="bookmark-manager-extension.zip"'},
    )


# ---------------- SETTINGS ---------------- #


@app.get("/api/v1/settings")
def get_settings(user: dict[str, Any] = Depends(get_current_user)):
    with db_session() as conn:
        return get_all_settings(conn, int(user["id"]))


@app.put("/api/v1/settings")
def update_settings(payload: SettingsUpdate, user: dict[str, Any] = Depends(get_current_user)):
    uid = int(user["id"])
    with db_session() as conn:
        for key, value in payload.settings.items():
            conn.execute(
                "INSERT OR REPLACE INTO user_settings (user_id, key, value) VALUES (?, ?, ?)",
                (uid, key, json.dumps(value)),
            )
        return get_all_settings(conn, uid)


# ---------------- STATIC SPA SERVING ---------------- #


if STATIC_DIR.is_dir():
    assets_dir = STATIC_DIR / "assets"
    if assets_dir.is_dir():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        candidate = STATIC_DIR / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        index = STATIC_DIR / "index.html"
        if index.is_file():
            return FileResponse(index)
        raise HTTPException(status_code=404, detail="Frontend not built")
