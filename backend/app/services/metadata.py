import base64
import hashlib
import mimetypes
import re
from pathlib import Path
from typing import Any, Optional
from urllib.parse import parse_qsl, urlencode, urljoin, urlparse, urlunparse

import httpx
from bs4 import BeautifulSoup

from app.config import FAVICON_DIR, ensure_dirs

TRACKING_PARAMS = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "utm_id",
    "fbclid",
    "gclid",
    "mc_cid",
    "mc_eid",
    "ref",
    "ref_src",
}

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0.0.0 Safari/537.36"
)

# Domain / keyword -> (Tag Name, Color, Reason)
DOMAIN_TAG_RULES: list[tuple[re.Pattern[str], str, str, str]] = [
    (re.compile(r"(^|\.)github\.com$", re.I), "GitHub Repos", "#24292f", "GitHub domain"),
    (re.compile(r"(^|\.)gitlab\.com$", re.I), "Git Repos", "#fc6d26", "GitLab domain"),
    (re.compile(r"(^|\.)stackoverflow\.com$|(^|\.)stackexchange\.com$", re.I), "Dev Q&A", "#f48024", "Stack Exchange"),
    (re.compile(r"(^|\.)(x\.com|twitter\.com|reddit\.com|instagram\.com|facebook\.com|linkedin\.com|threads\.net|bsky\.app|mastodon\.social)$", re.I), "Social Media", "#3b82f6", "Social platform"),
    (re.compile(r"(^|\.)(youtube\.com|youtu\.be|vimeo\.com|twitch\.tv)$", re.I), "Video", "#ef4444", "Video platform"),
    (re.compile(r"(^|\.)(bleepingcomputer\.com|thehackernews\.com|krebsonsecurity\.com|darkreading\.com|securityweek\.com|threatpost\.com|cisa\.gov|cve\.org|nvd\.nist\.gov|exploit-db\.com)$", re.I), "Cyber News", "#dc2626", "Cybersecurity source"),
    (re.compile(r"(^|\.)(news\.ycombinator\.com|techcrunch\.com|theverge\.com|arstechnica\.com|wired\.com|tomshardware\.com|lobste\.rs)$", re.I), "Tech News", "#f97316", "Tech news site"),
    (re.compile(r"(^|\.)(gemini\.google\.com|chatgpt\.com|openai\.com|claude\.ai|anthropic\.com|huggingface\.co|perplexity\.ai)$", re.I), "AI Tools", "#8b5cf6", "AI platform"),
    (re.compile(r"(^|\.)(developer\.mozilla\.org|docs\.|readthedocs\.io|devdocs\.io)", re.I), "Documentation", "#0ea5e9", "Docs site"),
    (re.compile(r"(^|\.)(figma\.com|dribbble\.com|behance\.net|unsplash\.com|awwwards\.com|coolors\.co|lucide\.dev)$", re.I), "Design", "#ec4899", "Design resource"),
    (re.compile(r"(^|\.)(proxmox\.com|docker\.com|hub\.docker\.com|linuxserver\.io|tailscale\.com|cloudflare\.com|truenas\.com|home-assistant\.io)$", re.I), "Homelab & Self-Host", "#10b981", "Self-hosting / homelab"),
    (re.compile(r"(^|\.)(amazon\.|ebay\.|aliexpress\.|newegg\.)", re.I), "Shopping", "#eab308", "Shopping site"),
    (re.compile(r"(^|\.)(spotify\.com|music\.youtube\.com|soundcloud\.com|bandcamp\.com)$", re.I), "Music", "#22c55e", "Music platform"),
    (re.compile(r"(^|\.)(wikipedia\.org|arxiv\.org|scholar\.google\.com)$", re.I), "Research", "#64748b", "Reference / research"),
]

KEYWORD_TAG_RULES: list[tuple[re.Pattern[str], str, str, str]] = [
    (re.compile(r"\b(cybersecurity|infosec|vulnerability|zero[- ]day|ransomware|malware|pentest|ctf|cve-\d+)\b", re.I), "Cyber News", "#dc2626", "Security metadata"),
    (re.compile(r"\b(self[- ]host|homelab|docker|kubernetes|proxmox|linux|nginx|traefik)\b", re.I), "Homelab & Self-Host", "#10b981", "Homelab metadata"),
    (re.compile(r"\b(tutorial|guide|documentation|api reference|cheat ?sheet|handbook)\b", re.I), "Documentation", "#0ea5e9", "Docs / guide metadata"),
    (re.compile(r"\b(open[- ]source|repository|python|typescript|javascript|react|rust|golang)\b", re.I), "Programming", "#6366f1", "Dev metadata"),
    (re.compile(r"\b(llm|machine learning|artificial intelligence|neural|prompt|generative ai)\b", re.I), "AI Tools", "#8b5cf6", "AI metadata"),
    (re.compile(r"\b(ui|ux|design system|typography|palette|icon|svg|css)\b", re.I), "Design", "#ec4899", "Design metadata"),
    (re.compile(r"\b(tool|utility|calculator|converter|generator|online free)\b", re.I), "Tools", "#14b8a6", "Utility metadata"),
    (re.compile(r"\b(finance|investing|budget|stock|crypto|tax)\b", re.I), "Finance", "#16a34a", "Finance metadata"),
]


def ensure_url_scheme(raw_url: str) -> str:
    url = raw_url.strip()
    if not url:
        return url
    if not re.match(r"^[a-zA-Z][a-zA-Z0-9+.-]*://", url):
        url = "https://" + url
    return url


def normalize_url(raw_url: str) -> str:
    url = ensure_url_scheme(raw_url)
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    port = parsed.port
    if (parsed.scheme == "http" and port == 80) or (parsed.scheme == "https" and port == 443):
        port = None
    netloc = f"{host}:{port}" if port else host

    path = re.sub(r"/+", "/", parsed.path or "/")
    if path != "/" and path.endswith("/"):
        path = path[:-1]

    filtered_query = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=True)
        if k.lower() not in TRACKING_PARAMS
    ]
    filtered_query.sort()
    query = urlencode(filtered_query)

    return urlunparse(("https", netloc, path, "", query, ""))


def extract_domain(url: str) -> str:
    parsed = urlparse(ensure_url_scheme(url))
    return (parsed.hostname or "").lower()


def _ext_from_content_type(content_type: str, fallback_url: str = "") -> str:
    ct = (content_type or "").split(";")[0].strip().lower()
    mapping = {
        "image/png": ".png",
        "image/x-icon": ".ico",
        "image/vnd.microsoft.icon": ".ico",
        "image/svg+xml": ".svg",
        "image/jpeg": ".jpg",
        "image/webp": ".webp",
        "image/gif": ".gif",
    }
    if ct in mapping:
        return mapping[ct]
    guessed, _ = mimetypes.guess_type(fallback_url)
    if guessed in mapping:
        return mapping[guessed]
    return ".png"


def save_data_uri_favicon(data_uri: str, url_key: str) -> Optional[str]:
    """Save an embedded data:image/...;base64,... icon from browser bookmark exports."""
    if not data_uri or not data_uri.startswith("data:image/"):
        return None
    match = re.match(r"^data:(image/[a-zA-Z0-9+.-]+);base64,(.+)$", data_uri.strip(), re.S)
    if not match:
        return None
    content_type, b64_data = match.group(1), match.group(2)
    try:
        raw = base64.b64decode(b64_data)
    except Exception:
        return None
    if not raw or len(raw) > 512 * 1024:
        return None
    ensure_dirs()
    ext = _ext_from_content_type(content_type)
    digest = hashlib.sha256(url_key.encode("utf-8")).hexdigest()[:16]
    filename = f"{digest}{ext}"
    (FAVICON_DIR / filename).write_bytes(raw)
    return filename


async def download_and_cache_favicon(
    page_url: str,
    candidate_urls: list[str],
    client: Optional[httpx.AsyncClient] = None,
) -> tuple[Optional[str], Optional[str]]:
    """Try candidate favicon URLs, then Google S2 fallback. Returns (local_filename, source_url)."""
    ensure_dirs()
    domain = extract_domain(page_url)
    if not domain:
        return None, None

    digest = hashlib.sha256(domain.encode("utf-8")).hexdigest()[:16]
    # Check if we already have a cached favicon for this domain
    for existing in FAVICON_DIR.glob(f"{digest}.*"):
        if existing.stat().st_size > 0:
            return existing.name, None

    ordered_candidates: list[str] = []
    for c in candidate_urls:
        if c and c not in ordered_candidates:
            ordered_candidates.append(c)

    parsed = urlparse(ensure_url_scheme(page_url))
    root_ico = f"{parsed.scheme}://{parsed.netloc}/favicon.ico"
    if root_ico not in ordered_candidates:
        ordered_candidates.append(root_ico)

    # High-res Google S2 favicon fallback (cached locally once downloaded)
    s2_url = f"https://www.google.com/s2/favicons?domain={domain}&sz=128"
    ordered_candidates.append(s2_url)

    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient(
            timeout=6.0,
            follow_redirects=True,
            headers={"User-Agent": USER_AGENT},
        )
    try:
        for icon_url in ordered_candidates:
            try:
                if icon_url.startswith("data:image/"):
                    saved = save_data_uri_favicon(icon_url, domain)
                    if saved:
                        return saved, icon_url
                    continue
                resp = await client.get(icon_url)
                if resp.status_code != 200:
                    continue
                ct = resp.headers.get("content-type", "").lower()
                data = resp.content
                if not data or len(data) < 32 or len(data) > 1024 * 1024:
                    continue
                # Reject HTML error pages disguised as 200
                if "text/html" in ct or data[:15].lstrip().lower().startswith(b"<!doctype html") or data[:6].lstrip().lower().startswith(b"<html"):
                    continue
                ext = _ext_from_content_type(ct, icon_url)
                filename = f"{digest}{ext}"
                (FAVICON_DIR / filename).write_bytes(data)
                return filename, icon_url
            except Exception:
                continue
    finally:
        if owns_client:
            await client.aclose()

    return None, None


def suggest_tags(
    url: str,
    title: str,
    description: str,
    keywords: str,
    existing_tags: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Generate smart tag suggestions from domain rules, page metadata, and existing user tags."""
    domain = extract_domain(url)
    combined_text = f"{title} {description} {keywords} {url}"
    existing_by_lower = {t["name"].lower(): t for t in existing_tags}

    suggestions: list[dict[str, Any]] = []
    seen: set[str] = set()

    def add_suggestion(name: str, color: str, reason: str) -> None:
        key = name.strip().lower()
        if not key or key in seen:
            return
        seen.add(key)
        existing = existing_by_lower.get(key)
        suggestions.append(
            {
                "name": existing["name"] if existing else name,
                "color": existing["color"] if existing else color,
                "reason": reason,
                "existing_id": existing["id"] if existing else None,
            }
        )

    for pattern, tag_name, color, reason in DOMAIN_TAG_RULES:
        if pattern.search(domain):
            add_suggestion(tag_name, color, reason)

    for pattern, tag_name, color, reason in KEYWORD_TAG_RULES:
        if pattern.search(combined_text):
            add_suggestion(tag_name, color, reason)

    # Match existing user tags appearing in page title/description/keywords/url
    lower_text = combined_text.lower()
    for tag in existing_tags:
        tname = tag["name"].strip()
        if len(tname) >= 3 and tname.lower() not in seen:
            if re.search(rf"\b{re.escape(tname.lower())}\b", lower_text):
                add_suggestion(tname, tag["color"], "Matches existing tag")

    return suggestions[:6]


async def fetch_url_metadata(
    raw_url: str,
    existing_tags: Optional[list[dict[str, Any]]] = None,
) -> dict[str, Any]:
    url = ensure_url_scheme(raw_url)
    title = ""
    description = ""
    keywords = ""
    og_image: Optional[str] = None
    icon_candidates: list[str] = []

    async with httpx.AsyncClient(
        timeout=7.0,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml,*/*;q=0.8"},
    ) as client:
        try:
            resp = await client.get(url)
            content_type = resp.headers.get("content-type", "").lower()
            if resp.status_code < 400 and ("html" in content_type or not content_type):
                # Limit parsing to first 300KB for speed
                html = resp.text[:300_000]
                soup = BeautifulSoup(html, "html.parser")

                og_title = soup.find("meta", property="og:title")
                if soup.title and soup.title.string:
                    title = soup.title.string.strip()
                if not title and og_title and og_title.get("content"):
                    title = str(og_title["content"]).strip()

                meta_desc = soup.find("meta", attrs={"name": re.compile(r"^description$", re.I)})
                og_desc = soup.find("meta", property="og:description")
                if meta_desc and meta_desc.get("content"):
                    description = str(meta_desc["content"]).strip()
                elif og_desc and og_desc.get("content"):
                    description = str(og_desc["content"]).strip()

                meta_kw = soup.find("meta", attrs={"name": re.compile(r"^keywords$", re.I)})
                if meta_kw and meta_kw.get("content"):
                    keywords = str(meta_kw["content"]).strip()

                og_img = soup.find("meta", property="og:image")
                if og_img and og_img.get("content"):
                    og_image = urljoin(str(resp.url), str(og_img["content"]).strip())

                # Collect icon links prioritizing apple-touch-icon & png/svg icons
                for link in soup.find_all("link", rel=True):
                    rels = " ".join(link.get("rel", [])).lower()
                    href = link.get("href")
                    if not href:
                        continue
                    if any(r in rels for r in ("apple-touch-icon", "icon", "shortcut")):
                        abs_href = urljoin(str(resp.url), str(href).strip())
                        if "apple-touch-icon" in rels or abs_href.endswith(".svg") or abs_href.endswith(".png"):
                            icon_candidates.insert(0, abs_href)
                        else:
                            icon_candidates.append(abs_href)
        except Exception:
            pass

        favicon_path, favicon_url = await download_and_cache_favicon(url, icon_candidates, client=client)

    suggested = suggest_tags(url, title, description, keywords, existing_tags or [])

    return {
        "url": url,
        "title": title[:500],
        "description": description[:2000],
        "og_image": og_image,
        "favicon_path": favicon_path,
        "favicon_url": favicon_url,
        "suggested_tags": suggested,
    }
