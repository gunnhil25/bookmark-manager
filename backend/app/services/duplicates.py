import sqlite3
from typing import Any


def build_folder_paths(conn: sqlite3.Connection) -> dict[int, str]:
    rows = conn.execute("SELECT id, name, parent_id FROM folders").fetchall()
    by_id = {int(r["id"]): dict(r) for r in rows}
    paths: dict[int, str] = {}

    def resolve(fid: int) -> str:
        if fid in paths:
            return paths[fid]
        parts: list[str] = []
        seen: set[int] = set()
        curr: int | None = fid
        while curr is not None and curr in by_id and curr not in seen:
            seen.add(curr)
            parts.append(by_id[curr]["name"])
            curr = by_id[curr]["parent_id"]
        parts.reverse()
        path = " / ".join(parts)
        paths[fid] = path
        return path

    for fid in by_id:
        resolve(fid)
    return paths


def find_duplicate_groups(conn: sqlite3.Connection, hydrate_bookmarks_fn: Any) -> list[dict[str, Any]]:
    dup_rows = conn.execute(
        """
        SELECT normalized_url, COUNT(*) AS cnt
        FROM bookmarks
        GROUP BY normalized_url
        HAVING COUNT(*) > 1
        ORDER BY cnt DESC, normalized_url ASC
        """
    ).fetchall()

    if not dup_rows:
        return []

    folder_paths = build_folder_paths(conn)
    groups: list[dict[str, Any]] = []

    for row in dup_rows:
        norm = row["normalized_url"]
        bm_rows = conn.execute(
            "SELECT * FROM bookmarks WHERE normalized_url = ? ORDER BY visit_count DESC, created_at ASC",
            (norm,),
        ).fetchall()
        bookmarks = hydrate_bookmarks_fn(conn, bm_rows)
        distinct_raw_urls = {b["url"] for b in bookmarks}
        match_type = "exact" if len(distinct_raw_urls) == 1 else "normalized"
        bm_folder_paths = {
            b["id"]: (folder_paths.get(b["folder_id"], "Uncategorized") if b["folder_id"] else "Uncategorized")
            for b in bookmarks
        }
        groups.append(
            {
                "normalized_url": norm,
                "match_type": match_type,
                "count": len(bookmarks),
                "bookmarks": bookmarks,
                "folder_paths": bm_folder_paths,
            }
        )

    return groups


def resolve_duplicates(
    conn: sqlite3.Connection,
    keep_id: int,
    delete_ids: list[int],
    merge_tags: bool = True,
    merge_visits: bool = True,
) -> dict[str, Any]:
    clean_delete_ids = [did for did in delete_ids if did != keep_id]
    if not clean_delete_ids:
        return {"kept_id": keep_id, "deleted_count": 0}

    placeholders = ",".join("?" for _ in clean_delete_ids)

    if merge_tags:
        tag_rows = conn.execute(
            f"SELECT DISTINCT tag_id FROM bookmark_tags WHERE bookmark_id IN ({placeholders})",
            clean_delete_ids,
        ).fetchall()
        for tr in tag_rows:
            conn.execute(
                "INSERT OR IGNORE INTO bookmark_tags (bookmark_id, tag_id) VALUES (?, ?)",
                (keep_id, int(tr["tag_id"])),
            )

    if merge_visits:
        visit_sum = conn.execute(
            f"SELECT COALESCE(SUM(visit_count), 0) AS total FROM bookmarks WHERE id IN ({placeholders})",
            clean_delete_ids,
        ).fetchone()["total"]
        if visit_sum:
            conn.execute(
                "UPDATE bookmarks SET visit_count = visit_count + ?, updated_at = datetime('now') WHERE id = ?",
                (int(visit_sum), keep_id),
            )

    # Re-point workspace references to keep_id before deleting duplicates
    ws_rows = conn.execute(
        f"SELECT DISTINCT workspace_id FROM workspace_bookmarks WHERE bookmark_id IN ({placeholders})",
        clean_delete_ids,
    ).fetchall()
    for wr in ws_rows:
        conn.execute(
            "INSERT OR IGNORE INTO workspace_bookmarks (workspace_id, bookmark_id) VALUES (?, ?)",
            (int(wr["workspace_id"]), keep_id),
        )

    cur = conn.execute(
        f"DELETE FROM bookmarks WHERE id IN ({placeholders})",
        clean_delete_ids,
    )
    return {"kept_id": keep_id, "deleted_count": cur.rowcount}
