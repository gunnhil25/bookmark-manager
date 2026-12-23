import asyncio
import time
from typing import Any

import httpx

from app.database import db_session
from app.services.duplicates import build_folder_paths
from app.services.metadata import USER_AGENT

# Per-user in-memory scan state: {user_id: {status, checked, total, started_at, finished_at, results}}
_SCAN_STATES: dict[int, dict[str, Any]] = {}


def get_scan_state(user_id: int) -> dict[str, Any]:
    return _SCAN_STATES.get(
        user_id,
        {
            "status": "idle",
            "checked": 0,
            "total": 0,
            "started_at": None,
            "finished_at": None,
            "results": [],
        },
    )


def remove_bookmark_from_scan_results(user_id: int, bookmark_id: int) -> None:
    state = _SCAN_STATES.get(user_id)
    if state and isinstance(state.get("results"), list):
        state["results"] = [r for r in state["results"] if r["bookmark_id"] != bookmark_id]


async def run_dead_link_scan(user_id: int) -> None:
    with db_session() as conn:
        rows = conn.execute(
            "SELECT id, url, title, folder_id, favicon_path FROM bookmarks WHERE user_id = ? ORDER BY id ASC",
            (user_id,),
        ).fetchall()
        folder_paths = build_folder_paths(conn, user_id)

    items = [dict(r) for r in rows]
    state: dict[str, Any] = {
        "status": "running",
        "checked": 0,
        "total": len(items),
        "started_at": time.time(),
        "finished_at": None,
        "results": [],
    }
    _SCAN_STATES[user_id] = state

    if not items:
        state["status"] = "completed"
        state["finished_at"] = time.time()
        return

    sem = asyncio.Semaphore(12)

    async with httpx.AsyncClient(
        timeout=8.0,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT, "Accept": "text/html,*/*;q=0.8"},
    ) as client:

        async def check_one(bm: dict[str, Any]) -> None:
            async with sem:
                url = bm["url"]
                category = None
                status_code = None
                error_msg = ""
                final_url = None
                try:
                    resp = await client.head(url)
                    # Many servers reject HEAD with 405/403/400; retry with GET
                    if resp.status_code in (400, 403, 405, 501):
                        resp = await client.get(url)
                    status_code = resp.status_code
                    final_url = str(resp.url)
                    if status_code in (404, 410) or status_code >= 500:
                        category = "dead"
                        error_msg = f"HTTP {status_code}"
                    elif status_code in (401, 403):
                        # Don't mark 401/403 as dead (often paywalls/bot protection), skip unless needed
                        category = None
                    elif final_url and final_url.rstrip("/") != url.rstrip("/") and resp.history:
                        # Only flag meaningful host or path redirects (ignore simple http->https or trailing slash)
                        if final_url.replace("https://", "").replace("http://", "").replace("www.", "").rstrip("/") != url.replace("https://", "").replace("http://", "").replace("www.", "").rstrip("/"):
                            category = "redirect"
                            error_msg = f"Redirects to {final_url}"
                except httpx.TimeoutException:
                    category = "error"
                    error_msg = "Request timed out"
                except httpx.ConnectError as exc:
                    category = "error"
                    error_msg = f"Connection failed: {str(exc)[:120]}"
                except Exception as exc:
                    category = "error"
                    error_msg = str(exc)[:120]

                if category:
                    state["results"].append(
                        {
                            "bookmark_id": bm["id"],
                            "url": url,
                            "title": bm["title"],
                            "favicon_path": bm["favicon_path"],
                            "folder_path": folder_paths.get(bm["folder_id"], "Uncategorized")
                            if bm["folder_id"]
                            else "Uncategorized",
                            "status_code": status_code,
                            "category": category,
                            "error_message": error_msg,
                            "final_url": final_url,
                        }
                    )
                state["checked"] += 1

        await asyncio.gather(*(check_one(bm) for bm in items))

    # Sort dead first, then errors, then redirects
    order = {"dead": 0, "error": 1, "redirect": 2}
    state["results"].sort(key=lambda r: (order.get(r["category"], 9), r["bookmark_id"]))
    state["status"] = "completed"
    state["finished_at"] = time.time()
