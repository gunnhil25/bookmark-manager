import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Columns3,
  FolderTree,
  Grid2x2,
  Keyboard,
  LayoutGrid,
  List,
  Menu,
  Play,
  Plus,
  Rocket,
  Search,
  Sparkles,
  SquareStack,
  X,
  Zap,
} from 'lucide-react';
import { api } from './api';
import { BookmarkModal } from './components/BookmarkModal';
import { BookmarkViews } from './components/BookmarkViews';
import { CommandPalette } from './components/CommandPalette';
import { DuplicatesModal } from './components/DuplicatesModal';
import { FolderModal } from './components/FolderModal';
import { QuickCaptureModal } from './components/QuickCaptureModal';
import { SettingsPage, SettingsTab } from './components/SettingsPage';
import { ShortcutsHelpModal } from './components/ShortcutsHelpModal';
import { Sidebar } from './components/Sidebar';
import { TagModal } from './components/TagModal';
import { TopVisited } from './components/TopVisited';
import { WorkspaceModal } from './components/WorkspaceModal';
import {
  AppSettings,
  Bookmark,
  DuplicateGroup,
  Folder,
  Tag,
  ViewMode,
  Workspace,
} from './types';
import { DEFAULT_SHORTCUTS, isTypingInInput, matchesShortcut } from './utils/shortcuts';

const DEFAULT_APP_SETTINGS: AppSettings = {
  top_visited_count: 6,
  default_view: 'bento',
  show_top_visited: true,
  open_in_new_tab: true,
  theme: 'dark',
  keyboard_shortcuts: DEFAULT_SHORTCUTS,
};

const VIEW_OPTIONS: { id: ViewMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'bento', label: 'Bento', icon: SquareStack },
  { id: 'grid', label: 'Grid', icon: LayoutGrid },
  { id: 'list', label: 'List', icon: List },
  { id: 'tree', label: 'Tree', icon: FolderTree },
  { id: 'moodboard', label: 'Moodboard', icon: Sparkles },
  { id: 'kanban', label: 'Folders', icon: Columns3 },
  { id: 'dock', label: 'Icons', icon: Grid2x2 },
];

export default function App() {
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateGroup[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);

  const [viewMode, setViewMode] = useState<ViewMode>('bento');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('created_desc');
  const [selectedFolderId, setSelectedFolderId] = useState<number | null>(null);
  const [showUncategorized, setShowUncategorized] = useState(false);
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals
  const [bmModalOpen, setBmModalOpen] = useState(false);
  const [editingBm, setEditingBm] = useState<Bookmark | null>(null);
  const [quickAddUrl, setQuickAddUrl] = useState('');
  const [quickAddTitle, setQuickAddTitle] = useState('');

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [defaultParentFolderId, setDefaultParentFolderId] = useState<number | null>(null);

  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<Tag | null>(null);

  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [duplicatesModalOpen, setDuplicatesModalOpen] = useState(false);
  const [quickCaptureModalOpen, setQuickCaptureModalOpen] = useState(false);
  const [activePage, setActivePage] = useState<'dashboard' | 'settings'>('dashboard');
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('general');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3400);
    return () => clearTimeout(t);
  }, [toast]);

  const loadAll = useCallback(async () => {
    try {
      const [bms, flds, tgs, wss, dups, stgs] = await Promise.all([
        api.listBookmarks({ sort: sortBy }),
        api.listFolders(),
        api.listTags(),
        api.listWorkspaces(),
        api.listDuplicates(),
        api.getSettings(),
      ]);
      setBookmarks(bms);
      setFolders(flds);
      setTags(tgs);
      setWorkspaces(wss);
      setDuplicates(dups);
      setSettings(stgs);
      return stgs;
    } catch (err) {
      console.error('Failed to load data', err);
      return null;
    }
  }, [sortBy]);

  // Initial load + handle ?quickadd=1&url=...&title=... from bookmarklet / extension
  useEffect(() => {
    loadAll().then((stgs) => {
      if (stgs?.default_view) {
        setViewMode(stgs.default_view);
      }
    });

    const params = new URLSearchParams(window.location.search);
    if (params.get('quickadd') === '1') {
      const u = params.get('url') || '';
      const t = params.get('title') || '';
      setEditingBm(null);
      setQuickAddUrl(u);
      setQuickAddTitle(t);
      setBmModalOpen(true);
      // Clean URL without reloading
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, []);

  // Re-fetch when sort changes
  useEffect(() => {
    api.listBookmarks({ sort: sortBy }).then(setBookmarks).catch(() => {});
  }, [sortBy]);

  const handleUpdateSettings = async (partial: Partial<AppSettings>) => {
    const updated = await api.updateSettings(partial);
    setSettings(updated);
  };

  // Global paste handler: paste any URL anywhere on the page to open Quick-Add
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingInInput(e.target) || bmModalOpen || quickCaptureModalOpen || activePage === 'settings') return;
      const text = e.clipboardData?.getData('text/plain')?.trim() || '';
      if (/^https?:\/\/\S+$/i.test(text)) {
        e.preventDefault();
        setEditingBm(null);
        setQuickAddUrl(text);
        setQuickAddTitle('');
        setBmModalOpen(true);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [bmModalOpen, quickCaptureModalOpen, activePage]);

  // Global customizable keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const sc = settings.keyboard_shortcuts;
      if (e.key === 'Escape') {
        setBmModalOpen(false);
        setFolderModalOpen(false);
        setTagModalOpen(false);
        setWorkspaceModalOpen(false);
        setDuplicatesModalOpen(false);
        setQuickCaptureModalOpen(false);
        setCommandPaletteOpen(false);
        setHelpModalOpen(false);
        return;
      }

      if (matchesShortcut(e, sc.command_palette)) {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }

      if (isTypingInInput(e.target)) return;
      if (
        bmModalOpen ||
        folderModalOpen ||
        tagModalOpen ||
        workspaceModalOpen ||
        duplicatesModalOpen ||
        quickCaptureModalOpen ||
        commandPaletteOpen
      ) {
        return;
      }

      if (matchesShortcut(e, sc.search)) {
        e.preventDefault();
        setActivePage('dashboard');
        setTimeout(() => searchInputRef.current?.focus(), 0);
      } else if (matchesShortcut(e, sc.new_bookmark)) {
        e.preventDefault();
        setEditingBm(null);
        setQuickAddUrl('');
        setQuickAddTitle('');
        setBmModalOpen(true);
      } else if (matchesShortcut(e, sc.new_folder)) {
        e.preventDefault();
        setEditingFolder(null);
        setDefaultParentFolderId(selectedFolderId);
        setFolderModalOpen(true);
      } else if (matchesShortcut(e, sc.workspaces)) {
        e.preventDefault();
        setWorkspaceModalOpen(true);
      } else if (matchesShortcut(e, sc.duplicates)) {
        e.preventDefault();
        setDuplicatesModalOpen(true);
      } else if (matchesShortcut(e, sc.settings)) {
        e.preventDefault();
        setSettingsInitialTab('general');
        setActivePage((p) => (p === 'settings' ? 'dashboard' : 'settings'));
      } else if (matchesShortcut(e, sc.help)) {
        e.preventDefault();
        setHelpModalOpen((v) => !v);
      } else if (matchesShortcut(e, sc.view_grid)) {
        setActivePage('dashboard');
        setViewMode('grid');
      } else if (matchesShortcut(e, sc.view_list)) {
        setActivePage('dashboard');
        setViewMode('list');
      } else if (matchesShortcut(e, sc.view_tree)) {
        setActivePage('dashboard');
        setViewMode('tree');
      } else if (matchesShortcut(e, sc.view_bento)) {
        setActivePage('dashboard');
        setViewMode('bento');
      } else if (matchesShortcut(e, sc.view_moodboard)) {
        setActivePage('dashboard');
        setViewMode('moodboard');
      } else if (matchesShortcut(e, sc.view_kanban)) {
        setActivePage('dashboard');
        setViewMode('kanban');
      } else if (matchesShortcut(e, sc.view_dock)) {
        setActivePage('dashboard');
        setViewMode('dock');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    settings.keyboard_shortcuts,
    selectedFolderId,
    bmModalOpen,
    folderModalOpen,
    tagModalOpen,
    workspaceModalOpen,
    duplicatesModalOpen,
    quickCaptureModalOpen,
    commandPaletteOpen,
  ]);

  // Include descendant folder IDs when filtering by a parent folder
  const descendantFolderIds = useMemo(() => {
    if (selectedFolderId == null) return null;
    const set = new Set<number>([selectedFolderId]);
    let added = true;
    while (added) {
      added = false;
      for (const f of folders) {
        if (f.parent_id != null && set.has(f.parent_id) && !set.has(f.id)) {
          set.add(f.id);
          added = true;
        }
      }
    }
    return set;
  }, [selectedFolderId, folders]);

  const filteredBookmarks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return bookmarks.filter((bm) => {
      if (showUncategorized && bm.folder_id !== null) return false;
      if (!showUncategorized && descendantFolderIds && (!bm.folder_id || !descendantFolderIds.has(bm.folder_id))) {
        return false;
      }
      if (selectedTagIds.length > 0) {
        const bmTagIds = new Set(bm.tags.map((t) => t.id));
        if (!selectedTagIds.every((id) => bmTagIds.has(id))) return false;
      }
      if (q) {
        const inTitle = bm.title.toLowerCase().includes(q);
        const inUrl = bm.url.toLowerCase().includes(q);
        const inDesc = bm.description.toLowerCase().includes(q);
        const inNotes = bm.notes.toLowerCase().includes(q);
        const inTags = bm.tags.some((t) => t.name.toLowerCase().includes(q));
        if (!inTitle && !inUrl && !inDesc && !inNotes && !inTags) return false;
      }
      return true;
    });
  }, [bookmarks, showUncategorized, descendantFolderIds, selectedTagIds, searchQuery]);

  const uncategorizedCount = useMemo(
    () => bookmarks.filter((b) => b.folder_id === null).length,
    [bookmarks]
  );

  const handleVisit = async (bm: Bookmark) => {
    if (settings.open_in_new_tab) {
      window.open(bm.url, '_blank', 'noopener,noreferrer');
    } else {
      window.location.href = bm.url;
    }
    try {
      const updated = await api.recordVisit(bm.id);
      setBookmarks((prev) => prev.map((x) => (x.id === bm.id ? updated : x)));
    } catch {
      // ignore
    }
  };

  const handleDeleteBookmark = async (bm: Bookmark) => {
    if (!confirm(`Delete "${bm.title || bm.url}"?`)) return;
    await api.deleteBookmark(bm.id);
    await loadAll();
    showToast('Bookmark deleted');
  };

  const handleTogglePin = async (bm: Bookmark) => {
    const updated = await api.updateBookmark(bm.id, { is_pinned: !bm.is_pinned });
    setBookmarks((prev) => prev.map((x) => (x.id === bm.id ? updated : x)));
  };

  const handleRefreshFavicon = async (bm: Bookmark) => {
    showToast('Refreshing favicon...');
    const updated = await api.refreshFavicon(bm.id);
    setBookmarks((prev) => prev.map((x) => (x.id === bm.id ? updated : x)));
    showToast('Favicon refreshed');
  };

  const handleMoveBookmark = async (bm: Bookmark, folderId: number | null) => {
    await api.updateBookmark(bm.id, {
      folder_id: folderId,
      clear_folder: folderId === null,
    });
    await loadAll();
    showToast('Bookmark moved');
  };

  const handleDeleteFolder = async (folder: Folder) => {
    if (!confirm(`Delete folder "${folder.name}" and any subfolders? Bookmarks inside will become Uncategorized.`)) {
      return;
    }
    await api.deleteFolder(folder.id);
    if (selectedFolderId === folder.id) setSelectedFolderId(null);
    await loadAll();
    showToast('Folder deleted');
  };

  const handleLaunchWorkspace = async (ws: Workspace) => {
    if (ws.bookmarks.length === 0) {
      showToast(`Workspace "${ws.name}" has no bookmarks yet.`);
      return;
    }
    // Open tabs synchronously in click handler to minimize popup blocking
    let blocked = 0;
    for (const bm of ws.bookmarks) {
      const win = window.open(bm.url, '_blank', 'noopener,noreferrer');
      if (!win) blocked++;
    }
    try {
      await api.launchWorkspace(ws.id);
      await loadAll();
    } catch {
      // ignore
    }
    if (blocked > 0) {
      showToast(
        `Opened ${ws.bookmarks.length - blocked}/${ws.bookmarks.length} tabs (${blocked} blocked by browser popup blocker — allow popups for this site once).`
      );
    } else {
      showToast(`Launched "${ws.name}" (${ws.bookmarks.length} tabs)`);
    }
  };

  const activeFolder = folders.find((f) => f.id === selectedFolderId);

  return (
    <div className="h-screen flex bg-slate-950 text-slate-100 overflow-hidden">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex h-full">
        <Sidebar
          folders={folders}
          tags={tags}
          workspaces={workspaces}
          totalBookmarks={bookmarks.length}
          uncategorizedCount={uncategorizedCount}
          duplicateCount={duplicates.length}
          selectedFolderId={selectedFolderId}
          showUncategorized={showUncategorized}
          isSettingsPage={activePage === 'settings'}
          selectedTagIds={selectedTagIds}
          onSelectAll={() => {
            setSelectedFolderId(null);
            setShowUncategorized(false);
            setActivePage('dashboard');
          }}
          onSelectUncategorized={() => {
            setSelectedFolderId(null);
            setShowUncategorized(true);
            setActivePage('dashboard');
          }}
          onSelectFolder={(id) => {
            setSelectedFolderId(id);
            setShowUncategorized(false);
            setActivePage('dashboard');
          }}
          onToggleTag={(id) => {
            setActivePage('dashboard');
            setSelectedTagIds((prev) =>
              prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
            );
          }}
          onClearTags={() => setSelectedTagIds([])}
          onNewFolder={(parentId = null) => {
            setEditingFolder(null);
            setDefaultParentFolderId(parentId);
            setFolderModalOpen(true);
          }}
          onEditFolder={(folder) => {
            setEditingFolder(folder);
            setFolderModalOpen(true);
          }}
          onDeleteFolder={handleDeleteFolder}
          onNewTag={() => {
            setEditingTag(null);
            setTagModalOpen(true);
          }}
          onLaunchWorkspace={handleLaunchWorkspace}
          onOpenWorkspaces={() => setWorkspaceModalOpen(true)}
          onOpenDuplicates={() => setDuplicatesModalOpen(true)}
          onOpenSettings={() => {
            setSettingsInitialTab('general');
            setActivePage('settings');
          }}
        />
      </div>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div className="relative z-10 h-full">
            <Sidebar
              folders={folders}
              tags={tags}
              workspaces={workspaces}
              totalBookmarks={bookmarks.length}
              uncategorizedCount={uncategorizedCount}
              duplicateCount={duplicates.length}
              selectedFolderId={selectedFolderId}
              showUncategorized={showUncategorized}
              isSettingsPage={activePage === 'settings'}
              selectedTagIds={selectedTagIds}
              onSelectAll={() => {
                setSelectedFolderId(null);
                setShowUncategorized(false);
                setActivePage('dashboard');
                setMobileMenuOpen(false);
              }}
              onSelectUncategorized={() => {
                setSelectedFolderId(null);
                setShowUncategorized(true);
                setActivePage('dashboard');
                setMobileMenuOpen(false);
              }}
              onSelectFolder={(id) => {
                setSelectedFolderId(id);
                setShowUncategorized(false);
                setActivePage('dashboard');
                setMobileMenuOpen(false);
              }}
              onToggleTag={(id) => {
                setActivePage('dashboard');
                setSelectedTagIds((prev) =>
                  prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                );
              }}
              onClearTags={() => setSelectedTagIds([])}
              onNewFolder={(parentId = null) => {
                setEditingFolder(null);
                setDefaultParentFolderId(parentId);
                setFolderModalOpen(true);
              }}
              onEditFolder={(folder) => {
                setEditingFolder(folder);
                setFolderModalOpen(true);
              }}
              onDeleteFolder={handleDeleteFolder}
              onNewTag={() => {
                setEditingTag(null);
                setTagModalOpen(true);
              }}
              onLaunchWorkspace={handleLaunchWorkspace}
              onOpenWorkspaces={() => {
                setWorkspaceModalOpen(true);
                setMobileMenuOpen(false);
              }}
              onOpenDuplicates={() => {
                setDuplicatesModalOpen(true);
                setMobileMenuOpen(false);
              }}
              onOpenSettings={() => {
                setSettingsInitialTab('general');
                setActivePage('settings');
                setMobileMenuOpen(false);
              }}
            />
          </div>
          <div className="flex-1 bg-black/60" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top Bar */}
        <header className="px-4 sm:px-6 py-3 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="md:hidden p-2 rounded-xl border border-slate-800 text-slate-300"
          >
            <Menu className="w-4 h-4" />
          </button>

          {/* Search */}
          <div className="relative flex-1 min-w-[200px] max-w-xl">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search bookmarks, URLs, tags, notes... (press / or Ctrl+K)"
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-800 bg-slate-900/80 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-2.5 text-slate-500 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Right Toolbar */}
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => setQuickCaptureModalOpen(true)}
              title="Zero Copy-Paste Quick Capture (Bookmarklet & Browser Extension)"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-300"
            >
              <Zap className="w-3.5 h-3.5 text-amber-400" />
              Quick Capture
            </button>

            <button
              type="button"
              onClick={() => setHelpModalOpen(true)}
              title="Keyboard Shortcuts (?)"
              className="p-2 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-100"
            >
              <Keyboard className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                setEditingBm(null);
                setQuickAddUrl('');
                setQuickAddTitle('');
                setBmModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 transition"
            >
              <Plus className="w-4 h-4" />
              <span>Add Bookmark</span>
            </button>
          </div>
        </header>

        {/* Scrollable Main Area: Settings Page OR Bookmarks Dashboard */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 py-5">
          {activePage === 'settings' ? (
            <SettingsPage
              initialTab={settingsInitialTab}
              settings={settings}
              tags={tags}
              onBack={() => setActivePage('dashboard')}
              onUpdateSettings={handleUpdateSettings}
              onDataChanged={loadAll}
              onToast={showToast}
            />
          ) : (
            <>
              {/* Workspace Quick Launcher Strip (if any exist) */}
              {workspaces.length > 0 && (
                <div className="mb-5 flex items-center gap-2 overflow-x-auto pb-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1 shrink-0 mr-1">
                    <Rocket className="w-3.5 h-3.5 text-violet-400" /> Launch:
                  </span>
                  {workspaces.map((ws) => (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => handleLaunchWorkspace(ws)}
                      className="shrink-0 inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-900/80 hover:border-indigo-500/50 hover:bg-slate-800 text-xs font-medium text-slate-200 transition"
                    >
                      <span className="w-2 h-2 rounded-full" style={{ backgroundColor: ws.color }} />
                      {ws.name}
                      <span className="text-[10px] text-slate-500">{ws.bookmarks.length}</span>
                      <Play className="w-3 h-3 text-indigo-400 fill-current" />
                    </button>
                  ))}
                </div>
              )}

              {/* Top X Visited */}
              {settings.show_top_visited && !searchQuery && selectedFolderId === null && !showUncategorized && selectedTagIds.length === 0 && (
                <TopVisited
                  bookmarks={bookmarks}
                  count={settings.top_visited_count}
                  onChangeCount={(n) => handleUpdateSettings({ top_visited_count: n })}
                  onVisit={handleVisit}
                />
              )}

              {/* Section Header + View Switcher + Sort */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-100">
                    {showUncategorized
                      ? 'Uncategorized Bookmarks'
                      : activeFolder
                      ? activeFolder.name
                      : 'All Bookmarks'}
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      ({filteredBookmarks.length})
                    </span>
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {/* View Switcher */}
                  <div className="inline-flex items-center p-1 rounded-xl border border-slate-800 bg-slate-900/80 overflow-x-auto">
                    {VIEW_OPTIONS.map((v) => {
                      const Icon = v.icon;
                      const active = viewMode === v.id;
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => setViewMode(v.id)}
                          title={`${v.label} View`}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
                            active
                              ? 'bg-indigo-600 text-white shadow'
                              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/70'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span className="hidden lg:inline">{v.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Sort */}
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-slate-300 focus:outline-none"
                  >
                    <option value="created_desc">Newest First</option>
                    <option value="visits_desc">Most Visited</option>
                    <option value="title_asc">Alphabetical (A-Z)</option>
                    <option value="created_asc">Oldest First</option>
                  </select>
                </div>
              </div>

              {/* Active Views */}
              <BookmarkViews
                viewMode={viewMode}
                bookmarks={filteredBookmarks}
                folders={folders}
                onVisit={handleVisit}
                onEdit={(bm) => {
                  setEditingBm(bm);
                  setBmModalOpen(true);
                }}
                onDelete={handleDeleteBookmark}
                onTogglePin={handleTogglePin}
                onRefreshFavicon={handleRefreshFavicon}
                onTagClick={(tid) =>
                  setSelectedTagIds((prev) =>
                    prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid]
                  )
                }
                onMoveBookmark={handleMoveBookmark}
              />
            </>
          )}
        </main>
      </div>

      {/* Floating Quick-Add + Button (Mobile / Quick Access) */}
      <button
        type="button"
        onClick={() => {
          setEditingBm(null);
          setQuickAddUrl('');
          setQuickAddTitle('');
          setBmModalOpen(true);
        }}
        title="Add New Bookmark (N)"
        className="fixed bottom-6 right-6 z-30 w-12 h-12 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-xl shadow-indigo-500/30 flex items-center justify-center transition-transform hover:scale-105"
      >
        <Plus className="w-6 h-6" />
      </button>

      {/* Modals */}
      <BookmarkModal
        open={bmModalOpen}
        editing={editingBm}
        initialUrl={quickAddUrl}
        initialTitle={quickAddTitle}
        defaultFolderId={selectedFolderId}
        folders={folders}
        tags={tags}
        onClose={() => setBmModalOpen(false)}
        onSaved={() => {
          loadAll();
          showToast(editingBm ? 'Bookmark updated' : 'Bookmark saved!');
        }}
        onTagCreated={(tag) => setTags((prev) => (prev.some((x) => x.id === tag.id) ? prev : [...prev, tag]))}
      />

      <FolderModal
        open={folderModalOpen}
        editing={editingFolder}
        defaultParentId={defaultParentFolderId}
        folders={folders}
        onClose={() => setFolderModalOpen(false)}
        onSaved={() => {
          loadAll();
          showToast(editingFolder ? 'Folder updated' : 'Folder created');
        }}
      />

      <TagModal
        open={tagModalOpen}
        editing={editingTag}
        onClose={() => setTagModalOpen(false)}
        onSaved={() => {
          loadAll();
          showToast('Tag saved');
        }}
      />

      <WorkspaceModal
        open={workspaceModalOpen}
        workspaces={workspaces}
        bookmarks={bookmarks}
        onClose={() => setWorkspaceModalOpen(false)}
        onChanged={loadAll}
        onLaunch={handleLaunchWorkspace}
      />

      <DuplicatesModal
        open={duplicatesModalOpen}
        groups={duplicates}
        onClose={() => setDuplicatesModalOpen(false)}
        onResolved={() => {
          loadAll();
          showToast('Duplicates cleaned up');
        }}
      />

      <QuickCaptureModal
        open={quickCaptureModalOpen}
        onClose={() => setQuickCaptureModalOpen(false)}
        onToast={showToast}
      />

      <CommandPalette
        open={commandPaletteOpen}
        bookmarks={bookmarks}
        workspaces={workspaces}
        onClose={() => setCommandPaletteOpen(false)}
        onVisitBookmark={handleVisit}
        onLaunchWorkspace={handleLaunchWorkspace}
      />

      <ShortcutsHelpModal
        open={helpModalOpen}
        shortcuts={settings.keyboard_shortcuts}
        onClose={() => setHelpModalOpen(false)}
        onCustomize={() => {
          setSettingsInitialTab('shortcuts');
          setActivePage('settings');
        }}
      />

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-700 text-xs font-medium text-slate-100 shadow-2xl">
          {toast}
        </div>
      )}
    </div>
  );
}
