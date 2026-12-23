import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

DEFAULT_DATA_DIR = Path(os.getenv("BOOKMARK_MANAGER_DATA_DIR", str(BASE_DIR / "data")))
DB_PATH = Path(os.getenv("BOOKMARK_MANAGER_DB_PATH", str(DEFAULT_DATA_DIR / "bookmarks.db")))
FAVICON_DIR = Path(os.getenv("BOOKMARK_MANAGER_FAVICON_DIR", str(DEFAULT_DATA_DIR / "favicons")))
STATIC_DIR = Path(os.getenv("BOOKMARK_MANAGER_STATIC_DIR", str(BASE_DIR / "static")))
AUTH_ENABLED = os.getenv("BOOKMARK_MANAGER_AUTH_ENABLED", "true").lower() not in ("0", "false", "no")


def ensure_dirs() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    FAVICON_DIR.mkdir(parents=True, exist_ok=True)


def get_secret_key() -> str:
    env_key = os.getenv("BOOKMARK_MANAGER_SECRET_KEY", "").strip()
    if env_key:
        return env_key
    ensure_dirs()
    key_file = DB_PATH.parent / ".secret_key"
    if key_file.is_file():
        stored = key_file.read_text(encoding="utf-8").strip()
        if stored:
            return stored
    generated = secrets.token_urlsafe(48)
    key_file.write_text(generated, encoding="utf-8")
    return generated
