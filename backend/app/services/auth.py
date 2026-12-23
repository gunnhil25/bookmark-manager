import base64
import hashlib
import hmac
import json
import secrets
import sqlite3
import time
from typing import Any, Optional
from urllib.parse import urlparse

from fastapi import Depends, HTTPException, Query, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import AUTH_ENABLED, get_secret_key
from app.database import claim_legacy_data_for_user, db_session

TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days
PBKDF2_ITERATIONS = 260_000

security_scheme = HTTPBearer(auto_error=False)

# In-memory short-lived WebAuthn challenge store: {challenge_id: (challenge_bytes, user_id_or_none, expires_at)}
_WEBAUTHN_CHALLENGES: dict[str, tuple[bytes, Optional[int], float]] = {}


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt}${dk.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, iter_str, salt, expected_hex = stored_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), int(iter_str))
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(data: str) -> bytes:
    pad = "=" * (-len(data) % 4)
    return base64.urlsafe_b64decode(data + pad)


def create_access_token(user_id: int, username: str) -> str:
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}).encode("utf-8"))
    payload = _b64url_encode(
        json.dumps(
            {
                "sub": user_id,
                "usr": username,
                "exp": int(time.time()) + TOKEN_TTL_SECONDS,
            }
        ).encode("utf-8")
    )
    signing_input = f"{header}.{payload}".encode("ascii")
    sig = hmac.new(get_secret_key().encode("utf-8"), signing_input, hashlib.sha256).digest()
    return f"{header}.{payload}.{_b64url_encode(sig)}"


def decode_access_token(token: str) -> Optional[dict[str, Any]]:
    try:
        header_b64, payload_b64, sig_b64 = token.split(".", 2)
        signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
        expected_sig = hmac.new(get_secret_key().encode("utf-8"), signing_input, hashlib.sha256).digest()
        if not hmac.compare_digest(_b64url_encode(expected_sig), sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if payload.get("exp", 0) < time.time():
            return None
        return payload
    except Exception:
        return None


def ensure_default_local_user(conn: sqlite3.Connection) -> dict[str, Any]:
    """Used only when BOOKMARK_MANAGER_AUTH_ENABLED=false."""
    row = conn.execute("SELECT * FROM users ORDER BY id ASC LIMIT 1").fetchone()
    if row:
        return dict(row)
    cur = conn.execute(
        "INSERT INTO users (username, display_name, password_hash, is_admin) VALUES (?, ?, ?, 1)",
        ("local", "Local User", hash_password(secrets.token_urlsafe(24))),
    )
    uid = int(cur.lastrowid)
    claim_legacy_data_for_user(conn, uid)
    return dict(conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone())


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    token: Optional[str] = Query(default=None),
) -> dict[str, Any]:
    if not AUTH_ENABLED:
        with db_session() as conn:
            return ensure_default_local_user(conn)

    raw_token = credentials.credentials if credentials else token
    if not raw_token:
        raise HTTPException(status_code=401, detail="Not authenticated")

    payload = decode_access_token(raw_token)
    if not payload or not payload.get("sub"):
        raise HTTPException(status_code=401, detail="Invalid or expired token")

    with db_session() as conn:
        user = conn.execute("SELECT * FROM users WHERE id = ?", (int(payload["sub"]),)).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        return dict(user)


def store_webauthn_challenge(challenge: bytes, user_id: Optional[int]) -> str:
    now = time.time()
    # Clean expired challenges
    expired = [k for k, v in _WEBAUTHN_CHALLENGES.items() if v[2] < now]
    for k in expired:
        _WEBAUTHN_CHALLENGES.pop(k, None)
    cid = secrets.token_urlsafe(24)
    _WEBAUTHN_CHALLENGES[cid] = (challenge, user_id, now + 300)
    return cid


def consume_webauthn_challenge(challenge_id: str) -> tuple[bytes, Optional[int]]:
    entry = _WEBAUTHN_CHALLENGES.pop(challenge_id, None)
    if not entry or entry[2] < time.time():
        raise HTTPException(status_code=400, detail="Passkey challenge expired. Please try again.")
    return entry[0], entry[1]


def get_rp_info(request: Request) -> tuple[str, str]:
    """Derive WebAuthn (rp_id, expected_origin) from the incoming request headers."""
    origin_hdr = request.headers.get("origin", "").strip()
    if origin_hdr:
        parsed = urlparse(origin_hdr)
        rp_id = parsed.hostname or "localhost"
        return rp_id, origin_hdr
    host_hdr = request.headers.get("x-forwarded-host") or request.headers.get("host") or "localhost:8080"
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "http"
    parsed = urlparse(f"{proto}://{host_hdr}")
    rp_id = parsed.hostname or "localhost"
    origin = f"{proto}://{host_hdr}"
    return rp_id, origin
