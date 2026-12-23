import asyncio
import json
import sqlite3
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

from fastapi import BackgroundTasks, FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles

from app.config import FAVICON_DIR, STATIC_DIR, ensure_dirs
from app.database import db_session, get_all_settings, init_db
from app.schemas import (
    BookmarkCreate,
    BookmarkOut,
    BookmarkUpdate,
    BulkDeleteRequest,
    BulkMoveRequest,
    DuplicateGroup,
    DuplicateResolveRequest,
    FolderCreate,
    FolderOut,
    FolderUpdate,
    MetadataFetchRequest,
    MetadataFetchResponse,
    SettingsUpdate,
    TagCreate,
    TagOut,
    TagUpdate,
    WorkspaceCreate,
    WorkspaceOut,
    WorkspaceUpdate,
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
from app.services.metadata import (
    download_and_cache_favicon,
    ensure_url_scheme,
    fetch_url_metadata,
    normalize_url,
)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    ensure_dirs()
    init_db()
    yield


app = FastAPI(title="Bookmark Manager API", version="1.0.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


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
async def refresh_missing_favicons(background_tasks: BackgroundTasks):
    with db_session() as conn:
        rows = conn.execute(
            "SELECT id, url FROM bookmarks WHERE favicon_path IS NULL OR favicon_path = ''"
        ).fetchall()
    items = [(int(r["id"]), r["url"]) for r in rows]
    if items:
        background_tasks.add_task(_background_refresh_favicons, items)
    return {"queued": len(items)}


# ---------------- METADATA & TAG SUGGESTION ---------------- #


@app.post("/api/v1/metadata/fetch", response_model=MetadataFetchResponse)
async def fetch_metadata(req: MetadataFetchRequest):
    with db_session() as conn:
        existing_tags = [dict(r) for r in conn.execute("SELECT id, name, color FROM tags").fetchall()]
    data = await fetch_url_metadata(req.url, existing_tags=existing_tags)
    return data


# ---------------- BOOKMARKS ---------------- #


@app.get("/api/v1/bookmarks", response_model=list[BookmarkOut])
def list_bookmarks(
    q: Optional[str] = Query(default=None),
    folder_id: Optional[int] = Query(default=None),
    uncategorized: bool = Query(default=False),
    tag_ids: Optional[str] = Query(default=None, description="Comma-separated tag IDs"),
    sort: str = Query(default="created_desc"),
):
    with db_session() as conn:
        clauses: list[str] = []
        params: list[Any] = []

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

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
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
async def create_bookmark(payload: BookmarkCreate):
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
                url, normalized_url, title, description, notes, folder_id,
                favicon_path, favicon_url, og_image, is_pinned
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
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
            existing = conn.execute("SELECT id FROM tags WHERE name = ? COLLATE NOCASE", (clean,)).fetchone()
            if existing:
                all_tag_ids.add(int(existing["id"]))
            else:
                tcur = conn.execute("INSERT INTO tags (name) VALUES (?)", (clean,))
                all_tag_ids.add(int(tcur.lastrowid))

        for tid in all_tag_ids:
            conn.execute(
                "INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)",
                (bm_id, tid),
            )

        row = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bm_id,)).fetchone()
        return hydrate_bookmarks(conn, [row])[0]


@app.put("/api/v1/bookmarks/{bookmark_id}", response_model=BookmarkOut)
def update_bookmark(bookmark_id: int, payload: BookmarkUpdate):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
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
            params.append(bookmark_id)
            conn.execute(f"UPDATE bookmarks SET {', '.join(updates)} WHERE id = ?", params)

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
def delete_bookmark(bookmark_id: int):
    with db_session() as conn:
        cur = conn.execute("DELETE FROM bookmarks WHERE id = ?", (bookmark_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Bookmark not found")
    return {"deleted": True, "id": bookmark_id}


@app.post("/api/v1/bookmarks/{bookmark_id}/visit", response_model=BookmarkOut)
def record_visit(bookmark_id: int):
    with db_session() as conn:
        cur = conn.execute(
            """
            UPDATE bookmarks
            SET visit_count = visit_count + 1, last_visited_at = datetime('now')
            WHERE id = ?
            """,
            (bookmark_id,),
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Bookmark not found")
        row = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
        return hydrate_bookmarks(conn, [row])[0]


@app.post("/api/v1/bookmarks/{bookmark_id}/refresh-favicon", response_model=BookmarkOut)
async def refresh_single_favicon(bookmark_id: int):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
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
            WHERE id = ?
            """,
            (meta["favicon_path"], meta["favicon_url"], meta["og_image"], bookmark_id),
        )
        updated = conn.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
        return hydrate_bookmarks(conn, [updated])[0]


@app.post("/api/v1/bookmarks/bulk-move")
def bulk_move_bookmarks(req: BulkMoveRequest):
    if not req.bookmark_ids:
        return {"updated": 0}
    placeholders = ",".join("?" for _ in req.bookmark_ids)
    with db_session() as conn:
        cur = conn.execute(
            f"UPDATE bookmarks SET folder_id = ?, updated_at = datetime('now') WHERE id IN ({placeholders})",
            [req.folder_id, *req.bookmark_ids],
        )
        return {"updated": cur.rowcount}


@app.post("/api/v1/bookmarks/bulk-delete")
def bulk_delete_bookmarks(req: BulkDeleteRequest):
    if not req.bookmark_ids:
        return {"deleted": 0}
    placeholders = ",".join("?" for _ in req.bookmark_ids)
    with db_session() as conn:
        cur = conn.execute(f"DELETE FROM bookmarks WHERE id IN ({placeholders})", req.bookmark_ids)
        return {"deleted": cur.rowcount}


# ---------------- FOLDERS ---------------- #


@app.get("/api/v1/folders", response_model=list[FolderOut])
def list_folders():
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT f.*, COUNT(b.id) AS bookmark_count
            FROM folders f
            LEFT JOIN bookmarks b ON b.folder_id = f.id
            GROUP BY f.id
            ORDER BY f.position ASC, f.name COLLATE NOCASE ASC
            """
        ).fetchall()
        return [dict(r) for r in rows]


@app.post("/api/v1/folders", response_model=FolderOut, status_code=201)
def create_folder(payload: FolderCreate):
    with db_session() as conn:
        cur = conn.execute(
            "INSERT INTO folders (name, parent_id, icon, color, position) VALUES (?, ?, ?, ?, ?)",
            (payload.name.strip(), payload.parent_id, payload.icon, payload.color, payload.position),
        )
        fid = int(cur.lastrowid)
        row = conn.execute("SELECT *, 0 AS bookmark_count FROM folders WHERE id = ?", (fid,)).fetchone()
        return dict(row)


@app.put("/api/v1/folders/{folder_id}", response_model=FolderOut)
def update_folder(folder_id: int, payload: FolderUpdate):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM folders WHERE id = ?", (folder_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Folder not found")
        if payload.parent_id == folder_id:
            raise HTTPException(status_code=400, detail="Folder cannot be its own parent")

        # Prevent circular parent references
        if payload.parent_id is not None:
            curr: Optional[int] = payload.parent_id
            while curr is not None:
                if curr == folder_id:
                    raise HTTPException(status_code=400, detail="Circular folder nesting is not allowed")
                p = conn.execute("SELECT parent_id FROM folders WHERE id = ?", (curr,)).fetchone()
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
            params.append(folder_id)
            conn.execute(f"UPDATE folders SET {', '.join(updates)} WHERE id = ?", params)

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
def delete_folder(folder_id: int):
    with db_session() as conn:
        cur = conn.execute("DELETE FROM folders WHERE id = ?", (folder_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Folder not found")
    return {"deleted": True, "id": folder_id}


# ---------------- TAGS ---------------- #


@app.get("/api/v1/tags", response_model=list[TagOut])
def list_tags():
    with db_session() as conn:
        rows = conn.execute(
            """
            SELECT t.id, t.name, t.color, COUNT(bt.bookmark_id) AS bookmark_count
            FROM tags t
            LEFT JOIN bookmark_tags bt ON bt.tag_id = t.id
            GROUP BY t.id
            ORDER BY t.name COLLATE NOCASE ASC
            """
        ).fetchall()
        return [dict(r) for r in rows]


@app.post("/api/v1/tags", response_model=TagOut, status_code=201)
def create_tag(payload: TagCreate):
    with db_session() as conn:
        existing = conn.execute(
            "SELECT id, name, color FROM tags WHERE name = ? COLLATE NOCASE",
            (payload.name.strip(),),
        ).fetchone()
        if existing:
            return {**dict(existing), "bookmark_count": 0}
        cur = conn.execute(
            "INSERT INTO tags (name, color) VALUES (?, ?)",
            (payload.name.strip(), payload.color),
        )
        tid = int(cur.lastrowid)
        return {"id": tid, "name": payload.name.strip(), "color": payload.color, "bookmark_count": 0}


@app.put("/api/v1/tags/{tag_id}", response_model=TagOut)
def update_tag(tag_id: int, payload: TagUpdate):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM tags WHERE id = ?", (tag_id,)).fetchone()
        if not existing:
            raise HTTPException(status_code=404, detail="Tag not found")
        updates: list[str] = []
        params: list[Any] = []
        if payload.name is not None:
            updates.append("name = ?")
            params.append(payload.name.strip())
        if payload.color is not None:
            updates.append("color = ?")
            params.append(payload.color)
        if updates:
            params.append(tag_id)
            try:
                conn.execute(f"UPDATE tags SET {', '.join(updates)} WHERE id = ?", params)
            except sqlite3.IntegrityError:
                raise HTTPException(status_code=409, detail="Tag name already exists")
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
def delete_tag(tag_id: int):
    with db_session() as conn:
        cur = conn.execute("DELETE FROM tags WHERE id = ?", (tag_id,))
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
def list_workspaces():
    with db_session() as conn:
        rows = conn.execute("SELECT * FROM workspaces ORDER BY position ASC, id ASC").fetchall()
        return _hydrate_workspaces(conn, rows)


@app.post("/api/v1/workspaces", response_model=WorkspaceOut, status_code=201)
def create_workspace(payload: WorkspaceCreate):
    with db_session() as conn:
        cur = conn.execute(
            "INSERT INTO workspaces (name, description, icon, color) VALUES (?, ?, ?, ?)",
            (payload.name.strip(), payload.description.strip(), payload.icon, payload.color),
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
def update_workspace(workspace_id: int, payload: WorkspaceUpdate):
    with db_session() as conn:
        existing = conn.execute("SELECT * FROM workspaces WHERE id = ?", (workspace_id,)).fetchone()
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
            params.append(workspace_id)
            conn.execute(f"UPDATE workspaces SET {', '.join(updates)} WHERE id = ?", params)

        if payload.bookmark_ids is not None:
            conn.execute("DELETE FROM workspace_bookmarks WHERE workspace_id = ?", (workspace_id,))
            for idx, bid in enumerate(payload.bookmark_ids):
                conn.execute(
                    "INSERT OR IGNORE INTO workspace_bookmarks (workspace_id, bookmark_id, position) VALUES (?, ?, ?)",
                    (workspace_id, bid, idx),
                )

        row = conn.execute("SELECT * FROM workspaces WHERE id = ?", (workspace_id,)).fetchone()
        return _hydrate_workspaces(conn, [row])[0]


@app.delete("/api/v1/workspaces/{workspace_id}")
def delete_workspace(workspace_id: int):
    with db_session() as conn:
        cur = conn.execute("DELETE FROM workspaces WHERE id = ?", (workspace_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Workspace not found")
    return {"deleted": True, "id": workspace_id}


@app.post("/api/v1/workspaces/{workspace_id}/launch")
def launch_workspace(workspace_id: int):
    with db_session() as conn:
        ws = conn.execute("SELECT * FROM workspaces WHERE id = ?", (workspace_id,)).fetchone()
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


# ---------------- DUPLICATES ---------------- #


@app.get("/api/v1/duplicates", response_model=list[DuplicateGroup])
def list_duplicates():
    with db_session() as conn:
        return find_duplicate_groups(conn, hydrate_bookmarks)


@app.post("/api/v1/duplicates/resolve")
def resolve_duplicate_group(req: DuplicateResolveRequest):
    with db_session() as conn:
        exists = conn.execute("SELECT id FROM bookmarks WHERE id = ?", (req.keep_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="Bookmark to keep not found")
        return resolve_duplicates(
            conn,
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
):
    raw = await file.read()
    try:
        content = raw.decode("utf-8")
    except UnicodeDecodeError:
        content = raw.decode("latin-1", errors="ignore")

    with db_session() as conn:
        stats = import_netscape_html(
            conn,
            content,
            skip_duplicates=skip_duplicates,
            root_folder_name=root_folder_name.strip() if root_folder_name else None,
        )
        missing = conn.execute(
            "SELECT id, url FROM bookmarks WHERE favicon_path IS NULL OR favicon_path = ''"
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
):
    raw = await file.read()
    try:
        payload = json.loads(raw.decode("utf-8"))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid JSON file: {exc}")

    with db_session() as conn:
        stats = import_full_json(conn, payload, skip_duplicates=skip_duplicates)
        missing = conn.execute(
            "SELECT id, url FROM bookmarks WHERE favicon_path IS NULL OR favicon_path = ''"
        ).fetchall()
        missing_items = [(int(r["id"]), r["url"]) for r in missing]

    if missing_items:
        background_tasks.add_task(_background_refresh_favicons, missing_items)

    return {**stats, "favicons_queued": len(missing_items)}


@app.get("/api/v1/export/html")
def export_html():
    with db_session() as conn:
        content = export_netscape_html(conn)
    return Response(
        content=content,
        media_type="text/html; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="bookmarks.html"'},
    )


@app.get("/api/v1/export/json")
def export_json():
    with db_session() as conn:
        data = export_full_json(conn)
    return JSONResponse(
        content=data,
        headers={"Content-Disposition": 'attachment; filename="bookmarks-backup.json"'},
    )


@app.get("/api/v1/export/markdown")
def export_md():
    with db_session() as conn:
        content = export_markdown(conn)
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
def get_settings():
    with db_session() as conn:
        return get_all_settings(conn)


@app.put("/api/v1/settings")
def update_settings(payload: SettingsUpdate):
    with db_session() as conn:
        for key, value in payload.settings.items():
            conn.execute(
                "INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)",
                (key, json.dumps(value)),
            )
        return get_all_settings(conn)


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
