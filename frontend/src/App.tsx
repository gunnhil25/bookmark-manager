import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  Columns3,
  FolderTree,
  Grid2x2,
  HardDrive,
  Keyboard,
  LayoutGrid,
  List,
  Loader2,
  Menu,
  Monitor,
  Moon,
  Play,
  Plus,
  Rocket,
  Search,
  Sparkles,
  SquareStack,
  Sun,
  X,
  Zap,
} from 'lucide-react';
import { api, getAuthToken, getDomain, setAuthToken } from './api';
import { AuthScreen } from './components/AuthScreen';
import { AutoTagModal } from './components/AutoTagModal';
import { BookmarkModal } from './components/BookmarkModal';
import { BookmarkViews } from './components/BookmarkViews';
import { BulkActionBar } from './components/BulkActionBar';
import { CommandPalette } from './components/CommandPalette';
import { DuplicatesModal } from './components/DuplicatesModal';
import {
  BookmarkFilters,
  DEFAULT_FILTERS,
  FilterPopover,
  countActiveFilters,
} from './components/FilterPopover';
import { ExplorerView } from './components/ExplorerView';
import { FolderModal } from './components/FolderModal';
import { LinkCheckerModal } from './components/LinkCheckerModal';
import { QuickCaptureModal } from './components/QuickCaptureModal';
import { RediscoverWidget } from './components/RediscoverWidget';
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
  SmartCollection,
  Tag,
  User,
  ViewMode,
  Workspace,
} from './types';
import { DEFAULT_SHORTCUTS, isTypingInInput, matchesShortcut } from './utils/shortcuts';

const DEFAULT_APP_SETTINGS: AppSettings = {
  top_visited_count: 6,
  default_view: 'bento',
  show_top_visited: true,
  show_rediscover: true,
  open_in_new_tab: true,
  theme: 'dark',
  keyboard_shortcuts: DEFAULT_SHORTCUTS,
};

const VIEW_OPTIONS: { id: ViewMode; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'bento', label: 'Bento', icon: SquareStack },
  { id: 'grid', label: 'Grid', icon: LayoutGrid },
  { id: 'list', label: 'List', icon: List },
  { id: 'tree', label: 'Tree', icon: FolderTree },
  { id: 'explorer', label: 'Explorer', icon: HardDrive },
  { id: 'moodboard', label: 'Moodboard', icon: Sparkles },
  { id: 'kanban', label: 'Folders', icon: Columns3 },
  { id: 'dock', label: 'Icons', icon: Grid2x2 },
];

export default function App() {
  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(true);
  const [hasUsers, setHasUsers] = useState(false);
  const [hasPasskeys, setHasPasskeys] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [collections, setCollections] = useState<SmartCollection[]>([]);
  const [duplicates, setDuplicates] = useState<DuplicateGroup[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_APP_SETTINGS);

  const [viewMode, setViewMode] = useState<ViewMode>('bento');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState('created_desc');
  const [filters, setFilters] = useState<BookmarkFilters>(DEFAULT_FILTERS);
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const [visibleLimit, setVisibleLimit] = useState<number>(60);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedBookmarkIds, setSelectedBookmarkIds] = useState<Set<number>>(new Set());
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const selectedFolderId = filters.folderMode === 'folder' ? filters.folderId : null;
  const showUncategorized = filters.folderMode === 'uncategorized';

  // Modals
  const [bmModalOpen, setBmModalOpen] = useState(false);
  const [editingBm, setEditingBm] = useState<Bookmark | null>(null);
  const [quickAddUrl, setQuickAddUrl] = useState('');
  const [quickAddTitle, setQuickAddTitle] = useState('');
  const [quickAddFolderId, setQuickAddFolderId] = useState<number | null>(null);

  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState<Folder | null>(null);
  const [defaultParentFolderId, setDefaultParentFolderId] = useState<number | null>(null);

  const [tagModalOpen, setTagModalOpen] = useState(false);
  const [editingTag, setEditingTag] = useState<Tag | null>(null);

  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [duplicatesModalOpen, setDuplicatesModalOpen] = useState(false);
  const [linkCheckerModalOpen, setLinkCheckerModalOpen] = useState(false);
  const [autoTagModalOpen, setAutoTagModalOpen] = useState(false);
  const [quickCaptureModalOpen, setQuickCaptureModalOpen] = useState(false);
  const [activePage, setActivePage] = useState<'dashboard' | 'settings'>('dashboard');
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('general');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Sync theme (dark / light / system) to <html> class & localStorage
  useEffect(() => {
    const mode = settings.theme || (localStorage.getItem('bm_theme') as AppSettings['theme']) || 'dark';
    localStorage.setItem('bm_theme', mode);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const isDark = mode === 'dark' || (mode === 'system' && mq.matches);
      document.documentElement.classList.toggle('dark', isDark);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  const cycleTheme = async () => {
    const order: AppSettings['theme'][] = ['dark', 'light', 'system'];
    const cur = settings.theme || 'dark';
    const next = order[(order.indexOf(cur) + 1) % order.length];
    setSettings((s) => ({ ...s, theme: next }));
    try {
      await handleUpdateSettings({ theme: next });
    } catch {
      // ignore if offline
    }
    showToast(`Theme: ${next.charAt(0).toUpperCase() + next.slice(1)}`);
  };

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
      const [bms, flds, tgs, wss, cols, dups, stgs] = await Promise.all([
        api.listBookmarks(),
        api.listFolders(),
        api.listTags(),
        api.listWorkspaces(),
        api.listCollections(),
        api.listDuplicates(),
        api.getSettings(),
      ]);
      setBookmarks(bms);
      setFolders(flds);
      setTags(tgs);
      setWorkspaces(wss);
      setCollections(cols);
      setDuplicates(dups);
      setSettings(stgs);
      return stgs;
    } catch (err: any) {
      if (err?.status === 401) {
        setAuthToken(null);
        setUser(null);
      }
      console.error('Failed to load data', err);
      return null;
    }
  }, []);

  // Auth bootstrap
  useEffect(() => {
    const boot = async () => {
      try {
        const st = await api.getAuthStatus();
        setAuthEnabled(st.auth_enabled);
        setHasUsers(st.has_users);
        setHasPasskeys(st.has_passkeys);
        if (!st.auth_enabled || getAuthToken()) {
          try {
            const me = await api.getMe();
            setUser(me);
          } catch {
            setAuthToken(null);
            setUser(null);
          }
        }
      } catch {
        // ignore
      } finally {
        setAuthReady(true);
      }
    };
    boot();
  }, []);

  // Load user's library once authenticated + handle ?quickadd=1
  useEffect(() => {
    if (!authReady) return;
    if (authEnabled && !user) return;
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
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [authReady, authEnabled, user, loadAll]);

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setBookmarks([]);
    setFolders([]);
    setTags([]);
    setWorkspaces([]);
    setCollections([]);
    setDuplicates([]);
    setActivePage('dashboard');
    setSelectionMode(false);
    setSelectedBookmarkIds(new Set());
  };

  // Reset pagination chunk when filters/search/sort change
  useEffect(() => {
    setVisibleLimit(60);
  }, [filters, selectedTagIds, searchQuery, sortBy, viewMode]);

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
      } else if (matchesShortcut(e, sc.view_explorer)) {
        setActivePage('dashboard');
        setViewMode('explorer');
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
    if (!filters.includeSubfolders) return set;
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
  }, [selectedFolderId, folders, filters.includeSubfolders]);

  const filteredBookmarks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const nowMs = Date.now();
    const dateDaysMap: Record<BookmarkFilters['dateRange'], number> = {
      all: 0,
      '7d': 7,
      '30d': 30,
      '90d': 90,
      '365d': 365,
    };
    const cutoffMs =
      filters.dateRange === 'all' ? 0 : nowMs - dateDaysMap[filters.dateRange] * 86_400_000;

    const matched = bookmarks.filter((bm) => {
      if (showUncategorized && bm.folder_id !== null) return false;
      if (!showUncategorized && descendantFolderIds && (!bm.folder_id || !descendantFolderIds.has(bm.folder_id))) {
        return false;
      }
      if (filters.tagMode === 'untagged' && bm.tags.length > 0) return false;
      if (filters.tagMode === 'tagged' && bm.tags.length === 0) return false;
      if (selectedTagIds.length > 0) {
        const bmTagIds = new Set(bm.tags.map((t) => t.id));
        if (!selectedTagIds.every((id) => bmTagIds.has(id))) return false;
      }
      if (filters.domain && getDomain(bm.url) !== filters.domain) return false;
      if (filters.visitStatus === 'visited' && bm.visit_count <= 0) return false;
      if (filters.visitStatus === 'unvisited' && bm.visit_count > 0) return false;
      if (filters.pinnedOnly && !bm.is_pinned) return false;
      if (filters.hasNotesOnly && !bm.notes.trim()) return false;
      if (filters.unnamedOnly && bm.title.trim() !== '') return false;
      if (cutoffMs > 0) {
        const createdMs = Date.parse(bm.created_at.replace(' ', 'T') + 'Z');
        if (!Number.isNaN(createdMs) && createdMs < cutoffMs) return false;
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

    // Client-side sort for instant response across all parameters
    const sorted = [...matched];
    sorted.sort((a, b) => {
      switch (sortBy) {
        case 'created_asc':
          return a.created_at.localeCompare(b.created_at) || a.id - b.id;
        case 'visits_desc':
          return b.visit_count - a.visit_count || b.id - a.id;
        case 'visits_asc':
          return a.visit_count - b.visit_count || b.id - a.id;
        case 'last_visited_desc':
          return (b.last_visited_at || '').localeCompare(a.last_visited_at || '') || b.visit_count - a.visit_count;
        case 'updated_desc':
          return b.updated_at.localeCompare(a.updated_at) || b.id - a.id;
        case 'title_asc':
          return (a.title || getDomain(a.url)).localeCompare(b.title || getDomain(b.url), undefined, { sensitivity: 'base' });
        case 'title_desc':
          return (b.title || getDomain(b.url)).localeCompare(a.title || getDomain(a.url), undefined, { sensitivity: 'base' });
        case 'domain_asc':
          return getDomain(a.url).localeCompare(getDomain(b.url)) || (a.title || '').localeCompare(b.title || '');
        case 'pinned_desc':
          return Number(b.is_pinned) - Number(a.is_pinned) || b.visit_count - a.visit_count || b.id - a.id;
        case 'created_desc':
        default:
          return Number(b.is_pinned) - Number(a.is_pinned) || b.created_at.localeCompare(a.created_at) || b.id - a.id;
      }
    });
    return sorted;
  }, [bookmarks, showUncategorized, descendantFolderIds, selectedTagIds, searchQuery, filters, sortBy]);

  const shouldPaginate = viewMode !== 'tree' && viewMode !== 'kanban' && viewMode !== 'explorer';
  const displayedBookmarks = useMemo(
    () => (shouldPaginate ? filteredBookmarks.slice(0, visibleLimit) : filteredBookmarks),
    [filteredBookmarks, shouldPaginate, visibleLimit]
  );
  const activeFilterCount = countActiveFilters(filters, selectedTagIds);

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

  const handleMoveFolder = async (folderId: number, newParentId: number | null) => {
    try {
      await api.updateFolder(folderId, {
        parent_id: newParentId,
        clear_parent: newParentId === null,
      });
      await loadAll();
      showToast('Folder moved');
    } catch (err: any) {
      showToast(err?.message || 'Cannot move folder there');
    }
  };

  const handleDeleteFolder = async (folder: Folder) => {
    if (!confirm(`Delete folder "${folder.name}" and any subfolders? Bookmarks inside will become Uncategorized.`)) {
      return;
    }
    await api.deleteFolder(folder.id);
    if (selectedFolderId === folder.id) {
      setFilters((f) => ({ ...f, folderMode: 'all', folderId: null }));
    }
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

  const toggleBookmarkSelect = (id: number) => {
    setSelectedBookmarkIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveCollection = async (name: string) => {
    await api.createCollection({
      name,
      color: '#6366f1',
      filters,
      tag_ids: selectedTagIds,
      sort_by: sortBy,
    });
    await loadAll();
    showToast(`Saved Smart Collection "${name}"`);
  };

  const handleApplyCollection = (col: SmartCollection) => {
    setFilters({ ...DEFAULT_FILTERS, ...(col.filters as Partial<BookmarkFilters>) });
    setSelectedTagIds(col.tag_ids || []);
    if (col.sort_by) setSortBy(col.sort_by);
    setActivePage('dashboard');
    showToast(`Applied "${col.name}"`);
  };

  const handleDeleteCollection = async (col: SmartCollection) => {
    if (!confirm(`Delete Smart Collection "${col.name}"?`)) return;
    await api.deleteCollection(col.id);
    await loadAll();
    showToast('Smart Collection deleted');
  };

  const activeFolder = folders.find((f) => f.id === selectedFolderId);

  if (!authReady) {
    return (
      <div className="h-screen bg-slate-950 text-slate-400 flex items-center justify-center gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-400" /> Loading Bookmark Manager...
      </div>
    );
  }

  if (authEnabled && !user) {
    return (
      <AuthScreen
        hasUsers={hasUsers}
        hasPasskeys={hasPasskeys}
        onAuthenticated={(u) => {
          setUser(u);
          setHasUsers(true);
        }}
      />
    );
  }

  return (
    <div className="h-screen flex bg-slate-950 text-slate-100 overflow-hidden">
      {/* Desktop Sidebar */}
      <div className="hidden md:flex h-full">
        <Sidebar
          folders={folders}
          tags={tags}
          workspaces={workspaces}
          collections={collections}
          user={user}
          authEnabled={authEnabled}
          totalBookmarks={bookmarks.length}
          uncategorizedCount={uncategorizedCount}
          duplicateCount={duplicates.length}
          selectedFolderId={selectedFolderId}
          showUncategorized={showUncategorized}
          isSettingsPage={activePage === 'settings'}
          selectedTagIds={selectedTagIds}
          onSelectAll={() => {
            setFilters((f) => ({ ...f, folderMode: 'all', folderId: null }));
            setActivePage('dashboard');
          }}
          onSelectUncategorized={() => {
            setFilters((f) => ({ ...f, folderMode: 'uncategorized', folderId: null }));
            setActivePage('dashboard');
          }}
          onSelectFolder={(id) => {
            setFilters((f) => ({ ...f, folderMode: 'folder', folderId: id }));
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
          onApplyCollection={handleApplyCollection}
          onDeleteCollection={handleDeleteCollection}
          onOpenDuplicates={() => setDuplicatesModalOpen(true)}
          onOpenLinkChecker={() => setLinkCheckerModalOpen(true)}
          onOpenAutoTag={() => setAutoTagModalOpen(true)}
          onOpenSettings={() => {
            setSettingsInitialTab('general');
            setActivePage('settings');
          }}
          onLogout={handleLogout}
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
              collections={collections}
              user={user}
              authEnabled={authEnabled}
              totalBookmarks={bookmarks.length}
              uncategorizedCount={uncategorizedCount}
              duplicateCount={duplicates.length}
              selectedFolderId={selectedFolderId}
              showUncategorized={showUncategorized}
              isSettingsPage={activePage === 'settings'}
              selectedTagIds={selectedTagIds}
              onSelectAll={() => {
                setFilters((f) => ({ ...f, folderMode: 'all', folderId: null }));
                setActivePage('dashboard');
                setMobileMenuOpen(false);
              }}
              onSelectUncategorized={() => {
                setFilters((f) => ({ ...f, folderMode: 'uncategorized', folderId: null }));
                setActivePage('dashboard');
                setMobileMenuOpen(false);
              }}
              onSelectFolder={(id) => {
                setFilters((f) => ({ ...f, folderMode: 'folder', folderId: id }));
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
              onApplyCollection={(c) => {
                handleApplyCollection(c);
                setMobileMenuOpen(false);
              }}
              onDeleteCollection={handleDeleteCollection}
              onOpenDuplicates={() => {
                setDuplicatesModalOpen(true);
                setMobileMenuOpen(false);
              }}
              onOpenLinkChecker={() => {
                setLinkCheckerModalOpen(true);
                setMobileMenuOpen(false);
              }}
              onOpenAutoTag={() => {
                setAutoTagModalOpen(true);
                setMobileMenuOpen(false);
              }}
              onOpenSettings={() => {
                setSettingsInitialTab('general');
                setActivePage('settings');
                setMobileMenuOpen(false);
              }}
              onLogout={handleLogout}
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
              onClick={cycleTheme}
              title={`Theme: ${settings.theme || 'dark'} (click to switch Dark / Light / System)`}
              className="p-2 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-slate-100"
            >
              {settings.theme === 'light' ? (
                <Sun className="w-4 h-4 text-amber-500" />
              ) : settings.theme === 'system' ? (
                <Monitor className="w-4 h-4 text-indigo-400" />
              ) : (
                <Moon className="w-4 h-4 text-indigo-400" />
              )}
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
              user={user}
              authEnabled={authEnabled}
              onBack={() => setActivePage('dashboard')}
              onUpdateSettings={handleUpdateSettings}
              onDataChanged={loadAll}
              onOpenAutoTag={() => setAutoTagModalOpen(true)}
              onLogout={handleLogout}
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
              {settings.show_top_visited && !searchQuery && activeFilterCount === 0 && (
                <TopVisited
                  bookmarks={bookmarks}
                  count={settings.top_visited_count}
                  onChangeCount={(n) => handleUpdateSettings({ top_visited_count: n })}
                  onVisit={handleVisit}
                />
              )}

              {/* Rediscover Unvisited Bookmarks */}
              {(settings.show_rediscover ?? true) && !searchQuery && activeFilterCount === 0 && (
                <RediscoverWidget bookmarks={bookmarks} onVisit={handleVisit} />
              )}

              {/* Section Header + View Switcher + Filter + Sort */}
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-base font-bold text-slate-100">
                    {showUncategorized
                      ? 'Uncategorized Bookmarks'
                      : activeFolder
                      ? activeFolder.name
                      : 'All Bookmarks'}
                    <span className="ml-2 text-xs font-normal text-slate-500">
                      ({filteredBookmarks.length}
                      {filteredBookmarks.length !== bookmarks.length ? ` of ${bookmarks.length}` : ''})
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

                  {/* Bulk Select Toggle */}
                  <button
                    type="button"
                    onClick={() => {
                      if (selectionMode) {
                        setSelectionMode(false);
                        setSelectedBookmarkIds(new Set());
                      } else {
                        setSelectionMode(true);
                      }
                    }}
                    title="Bulk select bookmarks"
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                      selectionMode
                        ? 'border-indigo-500 bg-indigo-600 text-white'
                        : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <CheckSquare className="w-3.5 h-3.5" />
                    <span>{selectionMode ? 'Done' : 'Select'}</span>
                  </button>

                  {/* Filter Dropdown Picker */}
                  <FilterPopover
                    filters={filters}
                    selectedTagIds={selectedTagIds}
                    folders={folders}
                    tags={tags}
                    bookmarks={bookmarks}
                    onChangeFilters={setFilters}
                    onToggleTag={(tid) =>
                      setSelectedTagIds((prev) =>
                        prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid]
                      )
                    }
                    onClearAll={() => {
                      setFilters(DEFAULT_FILTERS);
                      setSelectedTagIds([]);
                    }}
                    onSaveCollection={handleSaveCollection}
                  />

                  {/* Sort Dropdown Picker */}
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    title="Sort bookmarks"
                    className="rounded-xl border border-slate-800 bg-slate-900 px-2.5 py-2 text-xs text-slate-300 focus:border-indigo-500 focus:outline-none"
                  >
                    <option value="created_desc">Newest Added</option>
                    <option value="created_asc">Oldest Added</option>
                    <option value="visits_desc">Most Visited</option>
                    <option value="visits_asc">Least Visited</option>
                    <option value="last_visited_desc">Recently Visited</option>
                    <option value="updated_desc">Recently Updated</option>
                    <option value="title_asc">Title (A → Z)</option>
                    <option value="title_desc">Title (Z → A)</option>
                    <option value="domain_asc">Website / Domain (A → Z)</option>
                    <option value="pinned_desc">Pinned First</option>
                  </select>
                </div>
              </div>

              {/* Active Filter Summary Chips */}
              {activeFilterCount > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 mb-4">
                  {filters.folderMode === 'uncategorized' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      Folder: Uncategorized
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, folderMode: 'all', folderId: null }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {filters.folderMode === 'folder' && activeFolder && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      Folder: {activeFolder.name}
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, folderMode: 'all', folderId: null }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {filters.domain && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      Domain: {filters.domain}
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, domain: '' }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {filters.visitStatus !== 'all' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      {filters.visitStatus === 'visited' ? 'Visited' : 'Never Visited'}
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, visitStatus: 'all' }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {filters.dateRange !== 'all' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      Added: Last {filters.dateRange}
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, dateRange: 'all' }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {filters.tagMode !== 'all' && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      {filters.tagMode === 'untagged' ? 'Untagged Only' : 'Has Tags'}
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, tagMode: 'all' }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {filters.pinnedOnly && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      Pinned
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, pinnedOnly: false }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {filters.hasNotesOnly && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      Has Notes
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, hasNotesOnly: false }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {filters.unnamedOnly && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-indigo-500/15 border border-indigo-500/30 text-[11px] text-indigo-200">
                      Unnamed Only
                      <button type="button" onClick={() => setFilters((f) => ({ ...f, unnamedOnly: false }))}>
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setFilters(DEFAULT_FILTERS);
                      setSelectedTagIds([]);
                    }}
                    className="text-[11px] text-slate-400 hover:text-indigo-300 px-1.5"
                  >
                    Clear all
                  </button>
                </div>
              )}

              {/* Active Views */}
              {viewMode === 'explorer' ? (
                <ExplorerView
                  bookmarks={filteredBookmarks}
                  folders={folders}
                  onVisit={handleVisit}
                  onEditBookmark={(bm) => {
                    setEditingBm(bm);
                    setBmModalOpen(true);
                  }}
                  onDeleteBookmark={handleDeleteBookmark}
                  onBulkDeleteBookmarks={async (ids) => {
                    await api.bulkDeleteBookmarks(ids);
                    await loadAll();
                    showToast(`Deleted ${ids.length} bookmark(s)`);
                  }}
                  onBulkMoveBookmarks={async (ids, targetFid) => {
                    await api.bulkMoveBookmarks(ids, targetFid);
                    await loadAll();
                    showToast(`Moved ${ids.length} bookmark(s)`);
                  }}
                  onNewBookmark={(fid) => {
                    setEditingBm(null);
                    setQuickAddUrl('');
                    setQuickAddTitle('');
                    setQuickAddFolderId(fid);
                    setBmModalOpen(true);
                  }}
                  onNewFolder={(parentId) => {
                    setEditingFolder(null);
                    setDefaultParentFolderId(parentId);
                    setFolderModalOpen(true);
                  }}
                  onEditFolder={(folder) => {
                    setEditingFolder(folder);
                    setFolderModalOpen(true);
                  }}
                  onDeleteFolder={handleDeleteFolder}
                  onMoveFolder={handleMoveFolder}
                />
              ) : (
                <BookmarkViews
                  viewMode={viewMode}
                  bookmarks={displayedBookmarks}
                  folders={folders}
                  selectionMode={selectionMode}
                  selectedIds={selectedBookmarkIds}
                  onToggleSelect={toggleBookmarkSelect}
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
              )}

              {/* Pagination / Load More Bar for Large Libraries */}
              {shouldPaginate && filteredBookmarks.length > visibleLimit && (
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3 py-3 rounded-2xl border border-slate-800/80 bg-slate-900/50 text-xs text-slate-400">
                  <span>
                    Showing <strong className="text-slate-200">{displayedBookmarks.length}</strong> of{' '}
                    <strong className="text-slate-200">{filteredBookmarks.length}</strong> bookmarks
                  </span>
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((n) => n + 60)}
                    className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                  >
                    Load 60 More
                  </button>
                  <button
                    type="button"
                    onClick={() => setVisibleLimit(filteredBookmarks.length)}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium"
                  >
                    Show All ({filteredBookmarks.length})
                  </button>
                </div>
              )}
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
        defaultFolderId={quickAddFolderId ?? selectedFolderId}
        folders={folders}
        tags={tags}
        onClose={() => {
          setBmModalOpen(false);
          setQuickAddFolderId(null);
        }}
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

      <LinkCheckerModal
        open={linkCheckerModalOpen}
        onClose={() => setLinkCheckerModalOpen(false)}
        onChanged={loadAll}
        onToast={showToast}
      />

      <AutoTagModal
        open={autoTagModalOpen}
        onClose={() => setAutoTagModalOpen(false)}
        onApplied={loadAll}
        onToast={showToast}
      />

      <BulkActionBar
        selectedCount={selectedBookmarkIds.size}
        totalVisible={displayedBookmarks.length}
        folders={folders}
        tags={tags}
        workspaces={workspaces}
        onSelectAllVisible={() =>
          setSelectedBookmarkIds(new Set(displayedBookmarks.map((b) => b.id)))
        }
        onClear={() => {
          setSelectedBookmarkIds(new Set());
          setSelectionMode(false);
        }}
        onMoveToFolder={async (fid) => {
          const ids = Array.from(selectedBookmarkIds);
          await api.bulkMoveBookmarks(ids, fid);
          await loadAll();
          setSelectedBookmarkIds(new Set());
          setSelectionMode(false);
          showToast(`Moved ${ids.length} bookmark(s)`);
        }}
        onAddTag={async (tid) => {
          const ids = Array.from(selectedBookmarkIds);
          await api.bulkTagBookmarks(ids, [tid]);
          await loadAll();
          showToast(`Tagged ${ids.length} bookmark(s)`);
        }}
        onAddToWorkspace={async (wid) => {
          const ids = Array.from(selectedBookmarkIds);
          await api.addBookmarksToWorkspace(wid, ids);
          await loadAll();
          showToast(`Added ${ids.length} bookmark(s) to workspace`);
        }}
        onDeleteSelected={async () => {
          const ids = Array.from(selectedBookmarkIds);
          if (!confirm(`Permanently delete ${ids.length} selected bookmark(s)?`)) return;
          await api.bulkDeleteBookmarks(ids);
          await loadAll();
          setSelectedBookmarkIds(new Set());
          setSelectionMode(false);
          showToast(`Deleted ${ids.length} bookmark(s)`);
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
