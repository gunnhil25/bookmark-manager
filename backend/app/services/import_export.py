import html
from html.parser import HTMLParser
import io
import json
import sqlite3
import time
import zipfile
from datetime import datetime, timezone
from typing import Any, Optional

from app.database import get_all_settings
from app.services.metadata import ensure_url_scheme, normalize_url, save_data_uri_favicon


def _get_or_create_folder(conn: sqlite3.Connection, user_id: int, name: str, parent_id: Optional[int]) -> int:
    clean_name = name.strip() or "Imported"
    if parent_id is None:
        row = conn.execute(
            "SELECT id FROM folders WHERE user_id = ? AND name = ? AND parent_id IS NULL",
            (user_id, clean_name),
        ).fetchone()
    else:
        row = conn.execute(
            "SELECT id FROM folders WHERE user_id = ? AND name = ? AND parent_id = ?",
            (user_id, clean_name, parent_id),
        ).fetchone()
    if row:
        return int(row["id"])
    cur = conn.execute(
        "INSERT INTO folders (user_id, name, parent_id) VALUES (?, ?, ?)",
        (user_id, clean_name, parent_id),
    )
    return int(cur.lastrowid)


def import_netscape_html(
    conn: sqlite3.Connection,
    user_id: int,
    html_content: str,
    skip_duplicates: bool = True,
    root_folder_name: Optional[str] = None,
) -> dict[str, int]:
    """Parse Chrome/Edge/Firefox Netscape Bookmark HTML export preserving full folder hierarchy."""
    stats = {"imported": 0, "skipped_duplicates": 0, "folders_created": 0}

    existing_urls: set[str] = set()
    if skip_duplicates:
        for row in conn.execute("SELECT normalized_url FROM bookmarks WHERE user_id = ?", (user_id,)).fetchall():
            existing_urls.add(row["normalized_url"])

    initial_folder_id: Optional[int] = None
    if root_folder_name:
        initial_folder_id = _get_or_create_folder(conn, user_id, root_folder_name, None)

    known_folder_ids: set[int] = {
        int(r["id"]) for r in conn.execute("SELECT id FROM folders WHERE user_id = ?", (user_id,)).fetchall()
    }

    class NetscapeParser(HTMLParser):
        def __init__(self) -> None:
            super().__init__(convert_charrefs=True)
            self.folder_stack: list[Optional[int]] = [initial_folder_id]
            self.pending_folder: Optional[str] = None
            self.in_h3 = False
            self.in_a = False
            self.buf: list[str] = []
            self.cur_a_attrs: dict[str, str] = {}

        def handle_starttag(self, tag: str, attrs: list[tuple[str, Optional[str]]]) -> None:
            t = tag.lower()
            attr_map = {k.lower(): (v or "") for k, v in attrs}
            if t == "h3":
                self.in_h3 = True
                self.buf = []
            elif t == "dl":
                if self.pending_folder is not None:
                    parent_id = self.folder_stack[-1]
                    fid = _get_or_create_folder(conn, user_id, self.pending_folder, parent_id)
                    if fid not in known_folder_ids:
                        known_folder_ids.add(fid)
                        stats["folders_created"] += 1
                    self.folder_stack.append(fid)
                    self.pending_folder = None
                else:
                    self.folder_stack.append(self.folder_stack[-1])
            elif t == "a":
                self.in_a = True
                self.buf = []
                self.cur_a_attrs = attr_map

        def handle_endtag(self, tag: str) -> None:
            t = tag.lower()
            if t == "h3" and self.in_h3:
                self.pending_folder = "".join(self.buf).strip()
                self.in_h3 = False
                self.buf = []
            elif t == "dl":
                if len(self.folder_stack) > 1:
                    self.folder_stack.pop()
                self.pending_folder = None
            elif t == "a" and self.in_a:
                title = "".join(self.buf).strip()
                href = self.cur_a_attrs.get("href", "").strip()
                icon_attr = self.cur_a_attrs.get("icon", "")
                add_date = self.cur_a_attrs.get("add_date", "")
                self.in_a = False
                self.buf = []
                self.cur_a_attrs = {}

                if href and href.lower().startswith(("http://", "https://")):
                    url = ensure_url_scheme(href)
                    norm = normalize_url(url)
                    if skip_duplicates and norm in existing_urls:
                        stats["skipped_duplicates"] += 1
                    else:
                        current_folder_id = self.folder_stack[-1]
                        favicon_path = save_data_uri_favicon(icon_attr, norm) if icon_attr else None
                        created_at = None
                        if add_date and add_date.isdigit():
                            try:
                                ts = int(add_date)
                                if ts > 10_000_000_000:
                                    ts = ts // 1000
                                created_at = datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
                            except Exception:
                                created_at = None
                        if created_at:
                            conn.execute(
                                """
                                INSERT INTO bookmarks (user_id, url, normalized_url, title, folder_id, favicon_path, created_at, updated_at)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                                """,
                                (user_id, url, norm, title, current_folder_id, favicon_path, created_at, created_at),
                            )
                        else:
                            conn.execute(
                                """
                                INSERT INTO bookmarks (user_id, url, normalized_url, title, folder_id, favicon_path)
                                VALUES (?, ?, ?, ?, ?, ?)
                                """,
                                (user_id, url, norm, title, current_folder_id, favicon_path),
                            )
                        existing_urls.add(norm)
                        stats["imported"] += 1

        def handle_data(self, data: str) -> None:
            if self.in_h3 or self.in_a:
                self.buf.append(data)

    parser = NetscapeParser()
    parser.feed(html_content)
    parser.close()
    return stats


def export_netscape_html(conn: sqlite3.Connection, user_id: int) -> str:
    """Export all bookmarks & folders to standard Netscape Bookmark HTML format."""
    folders = [dict(r) for r in conn.execute("SELECT * FROM folders WHERE user_id = ? ORDER BY position, name", (user_id,)).fetchall()]
    bookmarks = [dict(r) for r in conn.execute("SELECT * FROM bookmarks WHERE user_id = ? ORDER BY position, id", (user_id,)).fetchall()]

    children_by_parent: dict[Optional[int], list[dict[str, Any]]] = {}
    for f in folders:
        children_by_parent.setdefault(f["parent_id"], []).append(f)

    bms_by_folder: dict[Optional[int], list[dict[str, Any]]] = {}
    for b in bookmarks:
        bms_by_folder.setdefault(b["folder_id"], []).append(b)

    lines: list[str] = [
        "<!DOCTYPE NETSCAPE-Bookmark-file-1>",
        "<!-- This is an automatically generated file by Bookmark Manager. -->",
        '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
        "<TITLE>Bookmarks</TITLE>",
        "<H1>Bookmarks</H1>",
        "<DL><p>",
    ]

    def to_unix(dt_str: Optional[str]) -> int:
        if not dt_str:
            return int(time.time())
        try:
            dt = datetime.strptime(dt_str[:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc)
            return int(dt.timestamp())
        except Exception:
            return int(time.time())

    def render_folder(folder_id: Optional[int], indent: int) -> None:
        pad = "    " * indent
        for bm in bms_by_folder.get(folder_id, []):
            ts = to_unix(bm.get("created_at"))
            title = html.escape(bm["title"] or bm["url"])
            url = html.escape(bm["url"], quote=True)
            lines.append(f'{pad}<DT><A HREF="{url}" ADD_DATE="{ts}">{title}</A>')
        for child in children_by_parent.get(folder_id, []):
            ts = to_unix(child.get("created_at"))
            fname = html.escape(child["name"])
            lines.append(f'{pad}<DT><H3 ADD_DATE="{ts}">{fname}</H3>')
            lines.append(f"{pad}<DL><p>")
            render_folder(child["id"], indent + 1)
            lines.append(f"{pad}</DL><p>")

    render_folder(None, 1)
    lines.append("</DL><p>")
    return "\n".join(lines) + "\n"


def export_full_json(conn: sqlite3.Connection, user_id: int) -> dict[str, Any]:
    folders = [dict(r) for r in conn.execute("SELECT * FROM folders WHERE user_id = ? ORDER BY id", (user_id,)).fetchall()]
    tags = [dict(r) for r in conn.execute("SELECT * FROM tags WHERE user_id = ? ORDER BY id", (user_id,)).fetchall()]
    bookmarks = [dict(r) for r in conn.execute("SELECT * FROM bookmarks WHERE user_id = ? ORDER BY id", (user_id,)).fetchall()]
    bm_tags = [
        dict(r)
        for r in conn.execute(
            "SELECT bt.bookmark_id, bt.tag_id FROM bookmark_tags bt JOIN bookmarks b ON b.id = bt.bookmark_id WHERE b.user_id = ?",
            (user_id,),
        ).fetchall()
    ]
    workspaces = [dict(r) for r in conn.execute("SELECT * FROM workspaces WHERE user_id = ? ORDER BY position, id", (user_id,)).fetchall()]
    ws_bms = [
        dict(r)
        for r in conn.execute(
            "SELECT wb.workspace_id, wb.bookmark_id, wb.position FROM workspace_bookmarks wb JOIN workspaces w ON w.id = wb.workspace_id WHERE w.user_id = ? ORDER BY wb.position",
            (user_id,),
        ).fetchall()
    ]
    settings = get_all_settings(conn, user_id)

    tag_map: dict[int, list[int]] = {}
    for row in bm_tags:
        tag_map.setdefault(row["bookmark_id"], []).append(row["tag_id"])
    for bm in bookmarks:
        bm["tag_ids"] = tag_map.get(bm["id"], [])

    ws_map: dict[int, list[int]] = {}
    for row in ws_bms:
        ws_map.setdefault(row["workspace_id"], []).append(row["bookmark_id"])
    for ws in workspaces:
        ws["bookmark_ids"] = ws_map.get(ws["id"], [])

    return {
        "format": "bookmark-manager-backup",
        "version": 1,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "folders": folders,
        "tags": tags,
        "bookmarks": bookmarks,
        "workspaces": workspaces,
        "settings": settings,
    }


def import_full_json(conn: sqlite3.Connection, user_id: int, payload: dict[str, Any], skip_duplicates: bool = True) -> dict[str, int]:
    stats = {"imported": 0, "skipped_duplicates": 0, "folders_created": 0, "tags_created": 0, "workspaces_created": 0}

    old_to_new_folder: dict[int, int] = {}
    raw_folders = payload.get("folders", [])
    remaining = list(raw_folders)
    for _ in range(len(raw_folders) + 2):
        if not remaining:
            break
        next_remaining = []
        progressed = False
        for f in remaining:
            pid = f.get("parent_id")
            if pid is None or pid in old_to_new_folder:
                new_pid = old_to_new_folder.get(pid) if pid is not None else None
                fid = _get_or_create_folder(conn, user_id, f.get("name", "Imported"), new_pid)
                conn.execute(
                    "UPDATE folders SET icon = ?, color = ? WHERE id = ?",
                    (f.get("icon", "folder"), f.get("color", "#6366f1"), fid),
                )
                old_to_new_folder[f["id"]] = fid
                stats["folders_created"] += 1
                progressed = True
            else:
                next_remaining.append(f)
        remaining = next_remaining
        if not progressed:
            for f in remaining:
                fid = _get_or_create_folder(conn, user_id, f.get("name", "Imported"), None)
                old_to_new_folder[f["id"]] = fid
                stats["folders_created"] += 1
            break

    old_to_new_tag: dict[int, int] = {}
    for t in payload.get("tags", []):
        name = (t.get("name") or "").strip()
        if not name:
            continue
        row = conn.execute("SELECT id FROM tags WHERE user_id = ? AND name = ? COLLATE NOCASE", (user_id, name)).fetchone()
        if row:
            tid = int(row["id"])
        else:
            cur = conn.execute("INSERT INTO tags (user_id, name, color) VALUES (?, ?, ?)", (user_id, name, t.get("color", "#6366f1")))
            tid = int(cur.lastrowid)
            stats["tags_created"] += 1
        old_to_new_tag[t["id"]] = tid

    existing_urls: dict[str, int] = {
        r["normalized_url"]: int(r["id"])
        for r in conn.execute("SELECT id, normalized_url FROM bookmarks WHERE user_id = ?", (user_id,)).fetchall()
    }
    old_to_new_bm: dict[int, int] = {}
    for b in payload.get("bookmarks", []):
        raw_url = (b.get("url") or "").strip()
        if not raw_url:
            continue
        url = ensure_url_scheme(raw_url)
        norm = normalize_url(url)
        if skip_duplicates and norm in existing_urls:
            old_to_new_bm[b.get("id", -1)] = existing_urls[norm]
            stats["skipped_duplicates"] += 1
            continue
        new_fid = old_to_new_folder.get(b.get("folder_id")) if b.get("folder_id") is not None else None
        cur = conn.execute(
            """
            INSERT INTO bookmarks (user_id, url, normalized_url, title, description, notes, folder_id, og_image, visit_count, is_pinned)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                url,
                norm,
                b.get("title", ""),
                b.get("description", ""),
                b.get("notes", ""),
                new_fid,
                b.get("og_image"),
                int(b.get("visit_count", 0)),
                1 if b.get("is_pinned") else 0,
            ),
        )
        new_bid = int(cur.lastrowid)
        old_to_new_bm[b.get("id", new_bid)] = new_bid
        existing_urls[norm] = new_bid
        stats["imported"] += 1

        for old_tid in b.get("tag_ids", []):
            new_tid = old_to_new_tag.get(old_tid)
            if new_tid:
                conn.execute(
                    "INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)",
                    (new_bid, new_tid),
                )

    for ws in payload.get("workspaces", []):
        name = (ws.get("name") or "").strip()
        if not name:
            continue
        cur = conn.execute(
            "INSERT INTO workspaces (user_id, name, description, icon, color) VALUES (?, ?, ?, ?, ?)",
            (user_id, name, ws.get("description", ""), ws.get("icon", "rocket"), ws.get("color", "#8b5cf6")),
        )
        ws_id = int(cur.lastrowid)
        stats["workspaces_created"] += 1
        for pos, old_bid in enumerate(ws.get("bookmark_ids", [])):
            new_bid = old_to_new_bm.get(old_bid)
            if new_bid:
                conn.execute(
                    "INSERT OR IGNORE INTO workspace_bookmarks (workspace_id, bookmark_id, position) VALUES (?, ?, ?)",
                    (ws_id, new_bid, pos),
                )

    if isinstance(payload.get("settings"), dict):
        for k, v in payload["settings"].items():
            conn.execute(
                "INSERT OR REPLACE INTO user_settings (user_id, key, value) VALUES (?, ?, ?)",
                (user_id, k, json.dumps(v)),
            )

    return stats


def export_markdown(conn: sqlite3.Connection, user_id: int) -> str:
    folders = [dict(r) for r in conn.execute("SELECT * FROM folders WHERE user_id = ? ORDER BY position, name", (user_id,)).fetchall()]
    bookmarks = [dict(r) for r in conn.execute("SELECT * FROM bookmarks WHERE user_id = ? ORDER BY position, id", (user_id,)).fetchall()]
    tag_rows = conn.execute(
        """
        SELECT bt.bookmark_id, t.name
        FROM bookmark_tags bt
        JOIN tags t ON t.id = bt.tag_id
        WHERE t.user_id = ?
        ORDER BY t.name
        """,
        (user_id,),
    ).fetchall()

    tags_by_bm: dict[int, list[str]] = {}
    for row in tag_rows:
        tags_by_bm.setdefault(row["bookmark_id"], []).append(row["name"])

    children_by_parent: dict[Optional[int], list[dict[str, Any]]] = {}
    for f in folders:
        children_by_parent.setdefault(f["parent_id"], []).append(f)

    bms_by_folder: dict[Optional[int], list[dict[str, Any]]] = {}
    for b in bookmarks:
        bms_by_folder.setdefault(b["folder_id"], []).append(b)

    lines: list[str] = [
        "# Bookmarks Export",
        f"_Exported on {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}_",
        "",
    ]

    def render_bm(bm: dict[str, Any]) -> str:
        title = (bm["title"] or bm["url"]).replace("[", "\\[").replace("]", "\\]")
        tag_list = tags_by_bm.get(bm["id"], [])
        tag_str = " " + " ".join(f"`#{t}`" for t in tag_list) if tag_list else ""
        desc = f" — {bm['description']}" if bm.get("description") else ""
        return f"- [{title}]({bm['url']}){tag_str}{desc}"

    if bms_by_folder.get(None):
        lines.append("## Uncategorized")
        lines.append("")
        for bm in bms_by_folder[None]:
            lines.append(render_bm(bm))
        lines.append("")

    def render_folder(folder: dict[str, Any], depth: int) -> None:
        heading = "#" * min(depth, 6)
        lines.append(f"{heading} {folder['name']}")
        lines.append("")
        for bm in bms_by_folder.get(folder["id"], []):
            lines.append(render_bm(bm))
        if bms_by_folder.get(folder["id"]):
            lines.append("")
        for child in children_by_parent.get(folder["id"], []):
            render_folder(child, depth + 1)

    for root_folder in children_by_parent.get(None, []):
        render_folder(root_folder, 2)

    return "\n".join(lines).strip() + "\n"


def build_browser_extension_zip(base_url: str) -> bytes:
    """Generate a ready-to-load Chrome/Edge/Firefox Manifest V3 extension ZIP pre-pointed at base_url."""
    clean_base = base_url.rstrip("/")
    manifest = {
        "manifest_version": 3,
        "name": "Bookmark Manager Quick Save",
        "version": "1.0.0",
        "description": "Save the current tab to your self-hosted Bookmark Manager in one click.",
        "permissions": ["activeTab", "storage"],
        "action": {
            "default_title": "Save to Bookmark Manager",
            "default_popup": "popup.html",
        },
        "commands": {
            "_execute_action": {
                "suggested_key": {"default": "Alt+B"},
                "description": "Open Bookmark Manager Quick Save",
            }
        },
    }

    popup_html = """<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; width: 320px; margin: 0; padding: 14px; background: #0f172a; color: #f8fafc; }
    h3 { margin: 0 0 10px; font-size: 14px; display: flex; align-items: center; justify-content: space-between; }
    label { display: block; font-size: 11px; color: #94a3b8; margin: 8px 0 4px; }
    input, select { width: 100%; box-sizing: border-box; padding: 7px 9px; border-radius: 6px; border: 1px solid #334155; background: #1e293b; color: #f8fafc; font-size: 12px; }
    button { margin-top: 12px; width: 100%; padding: 8px; border-radius: 6px; border: none; background: #6366f1; color: white; font-weight: 600; cursor: pointer; font-size: 13px; }
    button:hover { background: #4f46e5; }
    .status { margin-top: 8px; font-size: 12px; color: #34d399; min-height: 16px; }
    .err { color: #f87171; }
    .row { display: flex; gap: 6px; margin-top: 8px; }
    .secondary { background: #334155; margin-top: 6px; font-weight: 500; }
    .secondary:hover { background: #475569; }
  </style>
</head>
<body>
  <h3>Bookmark Manager <span style="font-size:11px;color:#818cf8">Quick Save</span></h3>
  <label>Server URL</label>
  <input id="server" type="url" />
  <label>Title</label>
  <input id="title" type="text" />
  <label>URL</label>
  <input id="url" type="url" />
  <label>Folder</label>
  <select id="folder"><option value="">Uncategorized</option></select>
  <button id="save">Save Bookmark</button>
  <button id="openFull" class="secondary">Open Full Quick-Add Popup</button>
  <div id="status" class="status"></div>
  <script src="popup.js"></script>
</body>
</html>
"""

    popup_js = f"""const DEFAULT_SERVER = {json.dumps(clean_base)};

async function init() {{
  const serverInput = document.getElementById('server');
  const titleInput = document.getElementById('title');
  const urlInput = document.getElementById('url');
  const folderSelect = document.getElementById('folder');
  const statusEl = document.getElementById('status');

  const stored = await chrome.storage.local.get(['serverUrl']);
  serverInput.value = stored.serverUrl || DEFAULT_SERVER;

  const [tab] = await chrome.tabs.query({{ active: true, currentWindow: true }});
  if (tab) {{
    titleInput.value = tab.title || '';
    urlInput.value = tab.url || '';
  }}

  async function loadFolders() {{
    const base = serverInput.value.replace(/\\/+$/, '');
    try {{
      const res = await fetch(`${{base}}/api/v1/folders`);
      if (!res.ok) return;
      const folders = await res.json();
      folderSelect.innerHTML = '<option value="">Uncategorized</option>';
      for (const f of folders) {{
        const opt = document.createElement('option');
        opt.value = f.id;
        opt.textContent = f.name;
        folderSelect.appendChild(opt);
      }}
    }} catch (e) {{}}
  }}
  await loadFolders();

  serverInput.addEventListener('change', async () => {{
    await chrome.storage.local.set({{ serverUrl: serverInput.value.replace(/\\/+$/, '') }});
    await loadFolders();
  }});

  document.getElementById('save').addEventListener('click', async () => {{
    const base = serverInput.value.replace(/\\/+$/, '');
    await chrome.storage.local.set({{ serverUrl: base }});
    statusEl.className = 'status';
    statusEl.textContent = 'Saving...';
    try {{
      const res = await fetch(`${{base}}/api/v1/bookmarks`, {{
        method: 'POST',
        headers: {{ 'Content-Type': 'application/json' }},
        body: JSON.stringify({{
          url: urlInput.value,
          title: titleInput.value,
          folder_id: folderSelect.value ? Number(folderSelect.value) : null,
          fetch_metadata: true,
        }}),
      }});
      if (!res.ok) throw new Error('HTTP ' + res.status);
      statusEl.textContent = 'Saved to Bookmark Manager!';
      setTimeout(() => window.close(), 900);
    }} catch (err) {{
      statusEl.className = 'status err';
      statusEl.textContent = 'Failed: ' + err.message;
    }}
  }});

  document.getElementById('openFull').addEventListener('click', () => {{
    const base = serverInput.value.replace(/\\/+$/, '');
    const u = encodeURIComponent(urlInput.value);
    const t = encodeURIComponent(titleInput.value);
    chrome.tabs.create({{ url: `${{base}}/?quickadd=1&url=${{u}}&title=${{t}}` }});
    window.close();
  }});
}}

init();
"""

    readme = (
        "Bookmark Manager Quick Save Extension\n"
        "=====================================\n"
        "1. Unzip this folder.\n"
        "2. Chrome / Edge: Go to chrome://extensions (or edge://extensions), enable Developer Mode,\n"
        "   click 'Load unpacked', and select this unzipped folder.\n"
        "3. Firefox: Go to about:debugging#/runtime/this-firefox -> 'Load Temporary Add-on' -> select manifest.json.\n"
        f"4. Pre-configured server URL: {clean_base} (you can change it anytime inside the popup).\n"
        "5. Press Alt+B or click the extension icon on any website to save in one click!\n"
    )

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("manifest.json", json.dumps(manifest, indent=2))
        zf.writestr("popup.html", popup_html)
        zf.writestr("popup.js", popup_js)
        zf.writestr("README.txt", readme)
    return buf.getvalue()
