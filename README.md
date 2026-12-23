# Bookmark Manager

A self-hosted, fast, visual bookmark manager built with **FastAPI + SQLite** and **React + TypeScript + Tailwind CSS**.

## Features

- **Top X Visited Dashboard**: Configurable top visited strip tracking your most-used links.
- **7 Switchable Views**: Bento View, Card Grid, List View, Tree View (nested folders/subfolders), Moodboard Grid (visual masonry), Folder Columns (drag-and-drop Kanban), and Icon Dock (speed-dial ideal for unnamed favicon-only bookmarks).
- **Local Favicon Caching**: Automatically downloads and caches favicons locally in `/data/favicons/` with crisp monogram fallbacks.
- **Folders & Subfolders**: Unlimited nested folder hierarchy with color coding.
- **Smart Tagging**: Custom tag names, full color picker, multi-tag search/filtering, and **auto-suggested tags** based on domain rules, page metadata, and your existing tags.
- **Zero Copy-Paste Quick Capture**:
  - Floating `+` Quick-Add modal with auto-metadata fill.
  - One-click **Drag-to-Bookmarks-Bar Bookmarklet** (Settings → Quick Capture).
  - Downloadable pre-configured **Manifest V3 Browser Extension** (Chrome/Edge/Firefox) right from Settings → Quick Capture (`Alt+B`).
  - Global **`Ctrl+V`** anywhere on the dashboard to instantly save a copied URL.
- **Workspace Launchers**: Group bookmarks (e.g. Coding = GitHub + Gemini + StackOverflow) and launch all tabs with a single click.
- **Duplicate Bookmark Checker**: Detects exact and normalized URL duplicates (ignoring `www.`, trailing slashes, `utm_*` params) with side-by-side Keep & Merge (tags + visit counts).
- **Import & One-Click Export**:
  - Import Chrome, Edge, and Firefox `bookmarks.html` exports (preserving nested folders and embedded icons) or restore full JSON backups.
  - One-click export to **Standard Netscape HTML**, **JSON**, and **Markdown**.
- **Customizable Keyboard Shortcuts**: Built-in defaults (`/`, `Ctrl+K`, `N`, `F`, `W`, `D`, `1`–`7`, `,`, `?`) with an interactive key-recorder in Settings.

## Quick Deploy (Docker Compose / Proxmox LXC)

```bash
git clone https://github.com/gunnhil25/bookmark-manager.git
cd bookmark-manager
docker compose pull && docker compose up -d
```

Then open `http://<your-host>:8080` (set `PORT=8090` in `.env` if port `8080` is already in use). All SQLite data and cached favicons persist in `./data`.
