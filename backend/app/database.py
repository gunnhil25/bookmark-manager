import json
import sqlite3
from contextlib import contextmanager
from typing import Any, Iterator

from app.config import DB_PATH, ensure_dirs

DEFAULT_SETTINGS: dict[str, Any] = {
    "top_visited_count": 6,
    "default_view": "bento",
    "show_top_visited": True,
    "show_rediscover": True,
    "open_in_new_tab": True,
    "theme": "dark",
    "keyboard_shortcuts": {
        "search": "/",
        "command_palette": "ctrl+k",
        "new_bookmark": "n",
        "new_folder": "f",
        "workspaces": "w",
        "duplicates": "d",
        "settings": ",",
        "help": "?",
        "view_grid": "1",
        "view_list": "2",
        "view_tree": "3",
        "view_bento": "4",
        "view_moodboard": "5",
        "view_kanban": "6",
        "view_dock": "7",
    },
}

SCHEMA_SQL = """
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    is_admin INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS passkeys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    credential_id TEXT NOT NULL UNIQUE,
    public_key BLOB NOT NULL,
    sign_count INTEGER NOT NULL DEFAULT 0,
    device_name TEXT NOT NULL DEFAULT 'Passkey',
    transports TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    last_used_at TEXT NULL
);

CREATE TABLE IF NOT EXISTS folders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    parent_id INTEGER NULL REFERENCES folders(id) ON DELETE CASCADE,
    icon TEXT DEFAULT 'folder',
    color TEXT DEFAULT '#6366f1',
    position INTEGER DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookmarks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NULL REFERENCES users(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    normalized_url TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    folder_id INTEGER NULL REFERENCES folders(id) ON DELETE SET NULL,
    favicon_path TEXT NULL,
    favicon_url TEXT NULL,
    og_image TEXT NULL,
    visit_count INTEGER NOT NULL DEFAULT 0,
    last_visited_at TEXT NULL,
    is_pinned INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bookmarks_normalized_url ON bookmarks(normalized_url);
CREATE INDEX IF NOT EXISTS idx_bookmarks_folder_id ON bookmarks(folder_id);
CREATE INDEX IF NOT EXISTS idx_bookmarks_visit_count ON bookmarks(visit_count DESC);

CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL COLLATE NOCASE,
    color TEXT NOT NULL DEFAULT '#6366f1',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS bookmark_tags (
    bookmark_id INTEGER NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
    tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
    PRIMARY KEY (bookmark_id, tag_id)
);

CREATE TABLE IF NOT EXISTS workspaces (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    icon TEXT NOT NULL DEFAULT 'rocket',
    color TEXT NOT NULL DEFAULT '#8b5cf6',
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workspace_bookmarks (
    workspace_id INTEGER NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    bookmark_id INTEGER NOT NULL REFERENCES bookmarks(id) ON DELETE CASCADE,
    position INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (workspace_id, bookmark_id)
);

CREATE TABLE IF NOT EXISTS smart_collections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#6366f1',
    filters_json TEXT NOT NULL DEFAULT '{}',
    tag_ids_json TEXT NOT NULL DEFAULT '[]',
    sort_by TEXT NOT NULL DEFAULT 'created_desc',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_settings (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (user_id, key)
);
"""


def get_connection() -> sqlite3.Connection:
    ensure_dirs()
    conn = sqlite3.connect(str(DB_PATH), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def _column_exists(conn: sqlite3.Connection, table: str, column: str) -> bool:
    cols = conn.execute(f"PRAGMA table_info({table})").fetchall()
    return any(c["name"] == column for c in cols)


def _migrate_existing_schema(conn: sqlite3.Connection) -> None:
    """Safely upgrade pre-multi-user databases without losing existing data."""
    for table in ("folders", "bookmarks", "tags", "workspaces"):
        if not _column_exists(conn, table, "user_id"):
            conn.execute(f"ALTER TABLE {table} ADD COLUMN user_id INTEGER NULL")

    # Recreate tags table if legacy UNIQUE(name) constraint prevents two users having same tag name
    table_sql_row = conn.execute(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name='tags'"
    ).fetchone()
    if table_sql_row and "UNIQUE" in (table_sql_row["sql"] or "").upper():
        conn.execute("PRAGMA foreign_keys = OFF;")
        conn.execute(
            """
            CREATE TABLE tags_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NULL REFERENCES users(id) ON DELETE CASCADE,
                name TEXT NOT NULL COLLATE NOCASE,
                color TEXT NOT NULL DEFAULT '#6366f1',
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            )
            """
        )
        conn.execute(
            "INSERT INTO tags_new (id, user_id, name, color, created_at) SELECT id, user_id, name, color, created_at FROM tags"
        )
        conn.execute("DROP TABLE tags")
        conn.execute("ALTER TABLE tags_new RENAME TO tags")
        conn.execute("PRAGMA foreign_keys = ON;")

    conn.execute("CREATE INDEX IF NOT EXISTS idx_folders_user ON folders(user_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_bookmarks_user ON bookmarks(user_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_tags_user_name ON tags(user_id, name COLLATE NOCASE)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_workspaces_user ON workspaces(user_id)")


def claim_legacy_data_for_user(conn: sqlite3.Connection, user_id: int) -> None:
    """Assign any pre-auth unowned rows to the first registered user."""
    for table in ("folders", "bookmarks", "tags", "workspaces"):
        conn.execute(f"UPDATE {table} SET user_id = ? WHERE user_id IS NULL", (user_id,))
    # Copy legacy global settings if user has none yet
    legacy_rows = conn.execute("SELECT key, value FROM settings").fetchall()
    for r in legacy_rows:
        conn.execute(
            "INSERT OR IGNORE INTO user_settings (user_id, key, value) VALUES (?, ?, ?)",
            (user_id, r["key"], r["value"]),
        )


def init_db() -> None:
    ensure_dirs()
    with db_session() as conn:
        conn.executescript(SCHEMA_SQL)
        _migrate_existing_schema(conn)


def get_all_settings(conn: sqlite3.Connection, user_id: int) -> dict[str, Any]:
    rows = conn.execute(
        "SELECT key, value FROM user_settings WHERE user_id = ?",
        (user_id,),
    ).fetchall()
    result = dict(DEFAULT_SETTINGS)
    result["keyboard_shortcuts"] = dict(DEFAULT_SETTINGS["keyboard_shortcuts"])
    for row in rows:
        try:
            parsed = json.loads(row["value"])
            if row["key"] == "keyboard_shortcuts" and isinstance(parsed, dict):
                merged = dict(DEFAULT_SETTINGS["keyboard_shortcuts"])
                merged.update(parsed)
                result["keyboard_shortcuts"] = merged
            else:
                result[row["key"]] = parsed
        except json.JSONDecodeError:
            result[row["key"]] = row["value"]
    return result
