import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

DEFAULT_DATA_DIR = Path(os.getenv("BOOKMARK_MANAGER_DATA_DIR", str(BASE_DIR / "data")))
DB_PATH = Path(os.getenv("BOOKMARK_MANAGER_DB_PATH", str(DEFAULT_DATA_DIR / "bookmarks.db")))
FAVICON_DIR = Path(os.getenv("BOOKMARK_MANAGER_FAVICON_DIR", str(DEFAULT_DATA_DIR / "favicons")))
STATIC_DIR = Path(os.getenv("BOOKMARK_MANAGER_STATIC_DIR", str(BASE_DIR / "static")))


def ensure_dirs() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    FAVICON_DIR.mkdir(parents=True, exist_ok=True)
