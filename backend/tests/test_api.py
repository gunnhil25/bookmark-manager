import io
import json
import os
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

    import app.config as cfg
    import app.database as db
    import app.services.metadata as meta_svc
    import app.main as main_mod

    monkeypatch.setattr(cfg, "DB_PATH", db_file)
    monkeypatch.setattr(cfg, "FAVICON_DIR", favicon_dir)
    monkeypatch.setattr(db, "DB_PATH", db_file)
    monkeypatch.setattr(meta_svc, "FAVICON_DIR", favicon_dir)
    monkeypatch.setattr(main_mod, "FAVICON_DIR", favicon_dir)

    db.init_db()
    with TestClient(main_mod.app) as c:
        yield c


def test_health(client: TestClient):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}


def test_folders_nested_and_circular_guard(client: TestClient):
    r1 = client.post("/api/v1/folders", json={"name": "Tech", "color": "#6366f1"})
    assert r1.status_code == 201
    parent_id = r1.json()["id"]

    r2 = client.post("/api/v1/folders", json={"name": "Security", "parent_id": parent_id})
    assert r2.status_code == 201
    child_id = r2.json()["id"]

    # Circular nesting must fail
    r_bad = client.put(f"/api/v1/folders/{parent_id}", json={"parent_id": child_id})
    assert r_bad.status_code == 400

    folders = client.get("/api/v1/folders").json()
    assert len(folders) == 2


def test_bookmarks_tags_and_visits(client: TestClient):
    tag = client.post("/api/v1/tags", json={"name": "Cyber News", "color": "#dc2626"}).json()
    bm = client.post(
        "/api/v1/bookmarks",
        json={
            "url": "https://www.bleepingcomputer.com/news/",
            "title": "",
            "tag_ids": [tag["id"]],
            "fetch_metadata": False,
        },
    ).json()
    assert bm["title"] == ""
    assert bm["visit_count"] == 0
    assert len(bm["tags"]) == 1

    # Record visits
    v1 = client.post(f"/api/v1/bookmarks/{bm['id']}/visit").json()
    v2 = client.post(f"/api/v1/bookmarks/{bm['id']}/visit").json()
    assert v1["visit_count"] == 1
    assert v2["visit_count"] == 2

    # Filter by tag
    filtered = client.get(f"/api/v1/bookmarks?tag_ids={tag['id']}").json()
    assert len(filtered) == 1
    assert filtered[0]["id"] == bm["id"]


def test_tag_auto_suggestions():
    from app.services.metadata import suggest_tags

    s1 = suggest_tags("https://github.com/gunnhil25/bookmark-manager", "Bookmark Manager", "", "", [])
    assert any(s["name"] == "GitHub Repos" for s in s1)

    s2 = suggest_tags(
        "https://thehackernews.com/2026/zero-day",
        "Critical Zero-Day Vulnerability in Linux",
        "Cybersecurity advisory",
        "",
        [{"id": 9, "name": "Linux", "color": "#10b981"}],
    )
    names = [s["name"] for s in s2]
    assert "Cyber News" in names
    assert "Linux" in names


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


def test_workspaces_launch(client: TestClient):
    b1 = client.post("/api/v1/bookmarks", json={"url": "https://github.com", "title": "GitHub", "fetch_metadata": False}).json()
    b2 = client.post("/api/v1/bookmarks", json={"url": "https://gemini.google.com", "title": "Gemini", "fetch_metadata": False}).json()
    b3 = client.post("/api/v1/bookmarks", json={"url": "https://stackoverflow.com", "title": "StackOverflow", "fetch_metadata": False}).json()

    ws = client.post(
        "/api/v1/workspaces",
        json={"name": "Coding", "description": "Dev stack", "bookmark_ids": [b1["id"], b2["id"], b3["id"]]},
    ).json()
    assert len(ws["bookmarks"]) == 3

    launched = client.post(f"/api/v1/workspaces/{ws['id']}/launch").json()
    assert launched["count"] == 3
    assert set(launched["urls"]) == {"https://github.com", "https://gemini.google.com", "https://stackoverflow.com"}

    all_bms = client.get("/api/v1/bookmarks").json()
    assert all(b["visit_count"] == 1 for b in all_bms)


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

    # Export HTML
    r_html = client.get("/api/v1/export/html")
    assert r_html.status_code == 200
    assert "NETSCAPE-Bookmark-file-1" in r_html.text
    assert "Proxmox VE" in r_html.text

    # Export Markdown
    r_md = client.get("/api/v1/export/markdown")
    assert r_md.status_code == 200
    assert "[Proxmox VE](https://proxmox.com)" in r_md.text

    # Export JSON
    r_json = client.get("/api/v1/export/json")
    assert r_json.status_code == 200
    backup = r_json.json()
    assert backup["format"] == "bookmark-manager-backup"
    assert len(backup["bookmarks"]) == 2

    # Download browser extension zip
    r_ext = client.get("/api/v1/extension/download?base_url=http://192.168.1.50:8080")
    assert r_ext.status_code == 200
    zf = zipfile.ZipFile(io.BytesIO(r_ext.content))
    assert "manifest.json" in zf.namelist()
    assert "http://192.168.1.50:8080" in zf.read("popup.js").decode("utf-8")


def test_settings_and_custom_shortcuts(client: TestClient):
    s = client.get("/api/v1/settings").json()
    assert s["top_visited_count"] == 6
    assert s["keyboard_shortcuts"]["search"] == "/"

    updated = client.put(
        "/api/v1/settings",
        json={"settings": {"top_visited_count": 8, "keyboard_shortcuts": {**s["keyboard_shortcuts"], "search": "ctrl+f"}}},
    ).json()
    assert updated["top_visited_count"] == 8
    assert updated["keyboard_shortcuts"]["search"] == "ctrl+f"
