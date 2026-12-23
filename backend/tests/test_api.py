import io
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    db_file = tmp_path / "test_bookmarks.db"
    favicon_dir = tmp_path / "favicons"
    monkeypatch.setenv("BOOKMARK_MANAGER_DB_PATH", str(db_file))
    monkeypatch.setenv("BOOKMARK_MANAGER_FAVICON_DIR", str(favicon_dir))
    monkeypatch.setenv("BOOKMARK_MANAGER_SECRET_KEY", "test-secret-key-for-pytest")

    import app.config as cfg
    import app.database as db
    import app.services.metadata as meta_svc
    import app.main as main_mod

    monkeypatch.setattr(cfg, "DB_PATH", db_file)
    monkeypatch.setattr(cfg, "FAVICON_DIR", favicon_dir)
    monkeypatch.setattr(cfg, "AUTH_ENABLED", True)
    monkeypatch.setattr(db, "DB_PATH", db_file)
    monkeypatch.setattr(meta_svc, "FAVICON_DIR", favicon_dir)
    monkeypatch.setattr(main_mod, "FAVICON_DIR", favicon_dir)
    monkeypatch.setattr(main_mod, "AUTH_ENABLED", True)

    db.init_db()
    with TestClient(main_mod.app) as c:
        reg = c.post(
            "/api/v1/auth/register",
            json={"username": "alice", "password": "password123", "display_name": "Alice"},
        )
        assert reg.status_code == 201
        token = reg.json()["access_token"]
        c.headers.update({"Authorization": f"Bearer {token}"})
        yield c


def test_health(client: TestClient):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_multi_user_isolation_and_passkey_options(client: TestClient):
    # Alice creates a bookmark
    b_alice = client.post(
        "/api/v1/bookmarks",
        json={"url": "https://github.com/alice/repo", "title": "Alice Repo", "fetch_metadata": False},
    ).json()
    assert b_alice["title"] == "Alice Repo"

    # Passkey registration options for Alice
    pk_opts = client.post("/api/v1/auth/passkey/register/options")
    assert pk_opts.status_code == 200
    assert "challenge_id" in pk_opts.json()
    assert pk_opts.json()["options"]["user"]["name"] == "alice"

    # Register Bob (second user) and verify complete data isolation
    reg_bob = client.post(
        "/api/v1/auth/register",
        json={"username": "bob", "password": "bobpassword"},
        headers={},
    )
    assert reg_bob.status_code == 201
    bob_headers = {"Authorization": f"Bearer {reg_bob.json()['access_token']}"}
    bob_bms = client.get("/api/v1/bookmarks", headers=bob_headers).json()
    assert bob_bms == []

    # Bob cannot delete Alice's bookmark
    del_attempt = client.delete(f"/api/v1/bookmarks/{b_alice['id']}", headers=bob_headers)
    assert del_attempt.status_code == 404


def test_folders_nested_and_circular_guard(client: TestClient):
    r1 = client.post("/api/v1/folders", json={"name": "Tech", "color": "#6366f1"})
    assert r1.status_code == 201
    parent_id = r1.json()["id"]

    r2 = client.post("/api/v1/folders", json={"name": "Security", "parent_id": parent_id})
    assert r2.status_code == 201
    child_id = r2.json()["id"]

    r_bad = client.put(f"/api/v1/folders/{parent_id}", json={"parent_id": child_id})
    assert r_bad.status_code == 400

    folders = client.get("/api/v1/folders").json()
    assert len(folders) == 2


def test_bookmarks_tags_visits_and_bulk_actions(client: TestClient):
    tag = client.post("/api/v1/tags", json={"name": "Cyber News", "color": "#dc2626"}).json()
    folder = client.post("/api/v1/folders", json={"name": "Reading"}).json()

    bm1 = client.post(
        "/api/v1/bookmarks",
        json={"url": "https://www.bleepingcomputer.com/news/", "title": "", "fetch_metadata": False},
    ).json()
    bm2 = client.post(
        "/api/v1/bookmarks",
        json={"url": "https://thehackernews.com/", "title": "THN", "fetch_metadata": False},
    ).json()

    # Bulk move & bulk tag
    mv = client.post("/api/v1/bookmarks/bulk-move", json={"bookmark_ids": [bm1["id"], bm2["id"]], "folder_id": folder["id"]})
    assert mv.json()["updated"] == 2
    tg = client.post("/api/v1/bookmarks/bulk-tag", json={"bookmark_ids": [bm1["id"], bm2["id"]], "tag_ids": [tag["id"]]})
    assert tg.json()["added"] == 2

    # Record visits
    v1 = client.post(f"/api/v1/bookmarks/{bm1['id']}/visit").json()
    v2 = client.post(f"/api/v1/bookmarks/{bm1['id']}/visit").json()
    assert v1["visit_count"] == 1
    assert v2["visit_count"] == 2

    # Filter by tag
    filtered = client.get(f"/api/v1/bookmarks?tag_ids={tag['id']}").json()
    assert len(filtered) == 2


def test_batch_auto_tag_review_and_apply(client: TestClient):
    bm = client.post(
        "/api/v1/bookmarks",
        json={"url": "https://github.com/gunnhil25/bookmark-manager", "title": "Bookmark Manager", "fetch_metadata": False},
    ).json()

    preview = client.post("/api/v1/tags/auto-suggest-batch", json={"untagged_only": True}).json()
    assert preview["matched"] == 1
    suggested = preview["proposals"][0]["suggested_tags"]
    assert any(s["name"] == "GitHub Repos" for s in suggested)

    # Apply only the approved tag
    applied = client.post(
        "/api/v1/tags/apply-batch",
        json={
            "items": [
                {
                    "bookmark_id": bm["id"],
                    "tags": [{"name": "GitHub Repos", "color": "#24292f"}],
                }
            ]
        },
    ).json()
    assert applied["applied_links"] == 1
    assert applied["created_tags"] == 1


def test_duplicates_detection_and_merge_resolution(client: TestClient):
    t1 = client.post("/api/v1/tags", json={"name": "Dev", "color": "#6366f1"}).json()
    t2 = client.post("/api/v1/tags", json={"name": "Tools", "color": "#10b981"}).json()

    b1 = client.post(
        "/api/v1/bookmarks",
        json={"url": "https://github.com/example/repo", "title": "Repo", "tag_ids": [t1["id"]], "fetch_metadata": False},
    ).json()
    b2 = client.post(
        "/api/v1/bookmarks",
        json={"url": "http://www.github.com/example/repo/?utm_source=twitter", "title": "Repo Copy", "tag_ids": [t2["id"]], "fetch_metadata": False},
    ).json()

    client.post(f"/api/v1/bookmarks/{b1['id']}/visit")
    client.post(f"/api/v1/bookmarks/{b2['id']}/visit")
    client.post(f"/api/v1/bookmarks/{b2['id']}/visit")

    dups = client.get("/api/v1/duplicates").json()
    assert len(dups) == 1
    assert dups[0]["count"] == 2
    assert dups[0]["match_type"] == "normalized"

    res = client.post(
        "/api/v1/duplicates/resolve",
        json={"keep_id": b1["id"], "delete_ids": [b2["id"]], "merge_tags": True, "merge_visits": True},
    ).json()
    assert res["deleted_count"] == 1

    remaining = client.get("/api/v1/bookmarks").json()
    assert len(remaining) == 1
    assert remaining[0]["visit_count"] == 3
    assert len(remaining[0]["tags"]) == 2


def test_workspaces_and_smart_collections(client: TestClient):
    b1 = client.post("/api/v1/bookmarks", json={"url": "https://github.com", "title": "GitHub", "fetch_metadata": False}).json()
    b2 = client.post("/api/v1/bookmarks", json={"url": "https://gemini.google.com", "title": "Gemini", "fetch_metadata": False}).json()

    ws = client.post(
        "/api/v1/workspaces",
        json={"name": "Coding", "description": "Dev stack", "bookmark_ids": [b1["id"]]},
    ).json()
    ws_updated = client.post(f"/api/v1/workspaces/{ws['id']}/add-bookmarks", json={"bookmark_ids": [b2["id"]]}).json()
    assert len(ws_updated["bookmarks"]) == 2

    launched = client.post(f"/api/v1/workspaces/{ws['id']}/launch").json()
    assert launched["count"] == 2

    # Smart Collection CRUD
    col = client.post(
        "/api/v1/collections",
        json={"name": "Unvisited GitHub", "color": "#10b981", "filters": {"visitStatus": "unvisited"}, "tag_ids": [], "sort_by": "created_desc"},
    ).json()
    assert col["name"] == "Unvisited GitHub"
    assert len(client.get("/api/v1/collections").json()) == 1
    assert client.delete(f"/api/v1/collections/{col['id']}").status_code == 200


def test_import_export_html_json_markdown_and_extension(client: TestClient):
    sample_html = """<!DOCTYPE NETSCAPE-Bookmark-file-1>
    <TITLE>Bookmarks</TITLE>
    <H1>Bookmarks</H1>
    <DL><p>
        <DT><H3>Bookmarks Bar</H3>
        <DL><p>
            <DT><H3>Homelab</H3>
            <DL><p>
                <DT><A HREF="https://proxmox.com" ADD_DATE="1700000000">Proxmox VE</A>
            </DL><p>
            <DT><A HREF="https://github.com" ADD_DATE="1700000001">GitHub</A>
        </DL><p>
    </DL><p>
    """
    r_imp = client.post(
        "/api/v1/import/html?skip_duplicates=true",
        files={"file": ("bookmarks.html", sample_html.encode("utf-8"), "text/html")},
    )
    assert r_imp.status_code == 200
    assert r_imp.json()["imported"] == 2
    assert r_imp.json()["folders_created"] == 2

    assert "Proxmox VE" in client.get("/api/v1/export/html").text
    assert "[Proxmox VE](https://proxmox.com)" in client.get("/api/v1/export/markdown").text
    assert len(client.get("/api/v1/export/json").json()["bookmarks"]) == 2

    r_ext = client.get("/api/v1/extension/download?base_url=http://192.168.1.50:8080")
    assert r_ext.status_code == 200
    zf = zipfile.ZipFile(io.BytesIO(r_ext.content))
    assert "manifest.json" in zf.namelist()


def test_settings_and_custom_shortcuts(client: TestClient):
    s = client.get("/api/v1/settings").json()
    assert s["top_visited_count"] == 6
    assert s["show_rediscover"] is True

    updated = client.put(
        "/api/v1/settings",
        json={"settings": {"top_visited_count": 8, "show_rediscover": False}},
    ).json()
    assert updated["top_visited_count"] == 8
    assert updated["show_rediscover"] is False


def test_purge_library_requires_confirmation(client: TestClient):
    client.post("/api/v1/folders", json={"name": "Temp"})
    client.post("/api/v1/bookmarks", json={"url": "https://example.com", "title": "Ex", "fetch_metadata": False})

    bad = client.post("/api/v1/bookmarks/purge", json={"confirmation": "nope"})
    assert bad.status_code == 400
    assert len(client.get("/api/v1/bookmarks").json()) == 1

    ok = client.post(
        "/api/v1/bookmarks/purge",
        json={"confirmation": "DELETE", "include_folders": True},
    )
    assert ok.status_code == 200
    assert ok.json()["bookmarks"] == 1
    assert ok.json()["folders"] == 1
    assert client.get("/api/v1/bookmarks").json() == []
    assert client.get("/api/v1/folders").json() == []
