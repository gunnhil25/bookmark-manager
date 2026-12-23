import React, { useMemo, useState } from 'react';
import {
  ArrowUp,
  Bookmark as BookmarkIcon,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  HardDrive,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { getDomain } from '../api';
import { Bookmark, Folder } from '../types';
import { Favicon } from './Favicon';

interface ExplorerViewProps {
  bookmarks: Bookmark[];
  folders: Folder[];
  onVisit: (bm: Bookmark) => void;
  onEditBookmark: (bm: Bookmark) => void;
  onDeleteBookmark: (bm: Bookmark) => void;
  onBulkDeleteBookmarks: (ids: number[]) => Promise<void>;
  onBulkMoveBookmarks: (ids: number[], targetFolderId: number | null) => Promise<void>;
  onNewBookmark: (folderId: number | null) => void;
  onNewFolder: (parentId: number | null) => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (folder: Folder) => void;
  onMoveFolder: (folderId: number, newParentId: number | null) => Promise<void>;
}

export const ExplorerView: React.FC<ExplorerViewProps> = ({
  bookmarks,
  folders,
  onVisit,
  onEditBookmark,
  onDeleteBookmark,
  onBulkDeleteBookmarks,
  onBulkMoveBookmarks,
  onNewBookmark,
  onNewFolder,
  onEditFolder,
  onDeleteFolder,
  onMoveFolder,
}) => {
  // null = Root (top-level folders + uncategorized bookmarks)
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [paneMode, setPaneMode] = useState<'details' | 'icons'>('details');
  const [showFilesInTree, setShowFilesInTree] = useState<boolean>(
    () => localStorage.getItem('bm_explorer_show_files') === '1'
  );
  const [rootExpanded, setRootExpanded] = useState<boolean>(false);
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});
  const [selectedBmIds, setSelectedBmIds] = useState<Set<number>>(new Set());
  const [dragOverTarget, setDragOverTarget] = useState<string | null>(null);

  const toggleShowFilesInTree = () => {
    setShowFilesInTree((prev) => {
      const next = !prev;
      localStorage.setItem('bm_explorer_show_files', next ? '1' : '0');
      return next;
    });
  };

  const folderById = useMemo(() => {
    const map: Record<number, Folder> = {};
    for (const f of folders) map[f.id] = f;
    return map;
  }, [folders]);

  const childrenByParent = useMemo(() => {
    const map: Record<string, Folder[]> = {};
    for (const f of folders) {
      const k = f.parent_id == null ? 'root' : String(f.parent_id);
      if (!map[k]) map[k] = [];
      map[k].push(f);
    }
    return map;
  }, [folders]);

  const bookmarksByFolder = useMemo(() => {
    const map: Record<string, Bookmark[]> = {};
    for (const b of bookmarks) {
      const k = b.folder_id == null ? 'root' : String(b.folder_id);
      if (!map[k]) map[k] = [];
      map[k].push(b);
    }
    return map;
  }, [bookmarks]);

  // Breadcrumb chain from root -> currentFolderId
  const breadcrumbs = useMemo(() => {
    const chain: Folder[] = [];
    let cur = currentFolderId;
    const seen = new Set<number>();
    while (cur != null && folderById[cur] && !seen.has(cur)) {
      seen.add(cur);
      chain.unshift(folderById[cur]);
      cur = folderById[cur].parent_id;
    }
    return chain;
  }, [currentFolderId, folderById]);

  const currentSubfolders = useMemo(
    () => childrenByParent[currentFolderId == null ? 'root' : String(currentFolderId)] || [],
    [childrenByParent, currentFolderId]
  );

  const currentBookmarks = useMemo(
    () => bookmarks.filter((b) => (b.folder_id ?? null) === currentFolderId),
    [bookmarks, currentFolderId]
  );

  const navigateTo = (fid: number | null) => {
    setCurrentFolderId(fid);
    setSelectedBmIds(new Set());
    if (fid != null) {
      // Expand ancestors in left tree
      const nextExp: Record<number, boolean> = {};
      let cur: number | null = fid;
      while (cur != null && folderById[cur]) {
        nextExp[cur] = true;
        cur = folderById[cur].parent_id;
      }
      setExpanded((prev) => ({ ...prev, ...nextExp }));
    }
  };

  const toggleSelectBm = (id: number, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedBmIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBookmarkDragStart = (e: React.DragEvent, bm: Bookmark) => {
    const ids = selectedBmIds.has(bm.id) ? Array.from(selectedBmIds) : [bm.id];
    e.dataTransfer.setData('application/x-bm-ids', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleFolderDragStart = (e: React.DragEvent, folder: Folder) => {
    e.dataTransfer.setData('application/x-folder-id', String(folder.id));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDropOnTarget = async (e: React.DragEvent, targetFolderId: number | null) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverTarget(null);

    const rawBmIds = e.dataTransfer.getData('application/x-bm-ids');
    if (rawBmIds) {
      try {
        const ids: number[] = JSON.parse(rawBmIds);
        if (ids.length > 0) {
          await onBulkMoveBookmarks(ids, targetFolderId);
          setSelectedBmIds(new Set());
        }
      } catch {
        // ignore
      }
      return;
    }

    const rawFolderId = e.dataTransfer.getData('application/x-folder-id');
    if (rawFolderId) {
      const fid = Number(rawFolderId);
      if (fid && fid !== targetFolderId) {
        await onMoveFolder(fid, targetFolderId);
      }
    }
  };

  const renderTree = (parentKey: string, depth = 0): React.ReactNode => {
    const list = childrenByParent[parentKey] || [];
    return list.map((f) => {
      const childFolders = childrenByParent[String(f.id)] || [];
      const childBms = showFilesInTree ? bookmarksByFolder[String(f.id)] || [] : [];
      const hasExpandable = childFolders.length > 0 || childBms.length > 0;
      const isExp = expanded[f.id] ?? (depth === 0 && !showFilesInTree);
      const isActive = currentFolderId === f.id;
      const dropKey = `tree-${f.id}`;
      const isOver = dragOverTarget === dropKey;

      return (
        <div key={f.id}>
          <div
            draggable
            onDragStart={(e) => handleFolderDragStart(e, f)}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverTarget(dropKey);
            }}
            onDragLeave={() => setDragOverTarget((prev) => (prev === dropKey ? null : prev))}
            onDrop={(e) => handleDropOnTarget(e, f.id)}
            onClick={() => navigateTo(f.id)}
            style={{ paddingLeft: `${depth * 14 + 8}px` }}
            className={`group flex items-center gap-1.5 pr-2 py-1.5 rounded-lg text-xs cursor-pointer transition ${
              isOver
                ? 'ring-2 ring-indigo-500 bg-indigo-500/20 text-indigo-200'
                : isActive
                ? 'bg-indigo-500/20 text-indigo-300 font-semibold'
                : 'text-slate-300 hover:bg-slate-800/70'
            }`}
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (hasExpandable) setExpanded((p) => ({ ...p, [f.id]: !isExp }));
              }}
              className={`w-4 h-4 flex items-center justify-center text-slate-500 ${
                hasExpandable ? 'hover:text-slate-200' : 'opacity-0 pointer-events-none'
              }`}
            >
              {isExp ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            </button>
            {isActive ? (
              <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: f.color }} />
            ) : (
              <FolderIcon className="w-3.5 h-3.5 shrink-0" style={{ color: f.color }} />
            )}
            <span className="truncate flex-1">{f.name}</span>
            <span className="text-[10px] text-slate-500">{f.bookmark_count}</span>
          </div>
          {hasExpandable && isExp && (
            <>
              {renderTree(String(f.id), depth + 1)}
              {childBms.map((bm) => (
                <div
                  key={`tree-bm-${bm.id}`}
                  draggable
                  onDragStart={(e) => handleBookmarkDragStart(e, bm)}
                  onClick={() => onVisit(bm)}
                  title={`${bm.title || getDomain(bm.url)}\n${bm.url}`}
                  style={{ paddingLeft: `${(depth + 1) * 14 + 24}px` }}
                  className="flex items-center gap-1.5 pr-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 cursor-grab active:cursor-grabbing transition"
                >
                  <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xs" />
                  <span className="truncate flex-1">{bm.title || getDomain(bm.url)}</span>
                </div>
              ))}
            </>
          )}
        </div>
      );
    });
  };

  const parentFolderId = currentFolderId != null ? folderById[currentFolderId]?.parent_id ?? null : null;

  return (
    <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 overflow-hidden flex flex-col h-[72vh] min-h-[460px]">
      {/* Explorer Top Toolbar & Address Bar */}
      <div className="px-3 py-2.5 border-b border-slate-800 bg-slate-950/60 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={currentFolderId === null}
          onClick={() => navigateTo(parentFolderId)}
          title="Up one folder"
          className="p-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-slate-300 disabled:opacity-35"
        >
          <ArrowUp className="w-3.5 h-3.5" />
        </button>

        {/* Address Bar / Breadcrumbs (each segment is a drop target!) */}
        <div className="flex-1 min-w-[200px] flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-800 bg-slate-900/90 text-xs overflow-x-auto">
          <button
            type="button"
            onClick={() => navigateTo(null)}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOverTarget('crumb-root');
            }}
            onDragLeave={() => setDragOverTarget((p) => (p === 'crumb-root' ? null : p))}
            onDrop={(e) => handleDropOnTarget(e, null)}
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded transition ${
              dragOverTarget === 'crumb-root'
                ? 'ring-2 ring-indigo-500 bg-indigo-500/20 text-indigo-200'
                : currentFolderId === null
                ? 'font-semibold text-indigo-300'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <HardDrive className="w-3.5 h-3.5" />
            Root
          </button>
          {breadcrumbs.map((bc) => {
            const dk = `crumb-${bc.id}`;
            return (
              <React.Fragment key={bc.id}>
                <ChevronRight className="w-3 h-3 text-slate-600 shrink-0" />
                <button
                  type="button"
                  onClick={() => navigateTo(bc.id)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOverTarget(dk);
                  }}
                  onDragLeave={() => setDragOverTarget((p) => (p === dk ? null : p))}
                  onDrop={(e) => handleDropOnTarget(e, bc.id)}
                  className={`px-1.5 py-0.5 rounded truncate max-w-[140px] transition ${
                    dragOverTarget === dk
                      ? 'ring-2 ring-indigo-500 bg-indigo-500/20 text-indigo-200'
                      : bc.id === currentFolderId
                      ? 'font-semibold text-indigo-300'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {bc.name}
                </button>
              </React.Fragment>
            );
          })}
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onNewFolder(currentFolderId)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs text-slate-200"
          >
            <FolderPlus className="w-3.5 h-3.5 text-indigo-400" />
            <span className="hidden sm:inline">New Folder</span>
          </button>
          <button
            type="button"
            onClick={() => onNewBookmark(currentFolderId)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-medium text-white"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">New Bookmark</span>
          </button>

          {selectedBmIds.size > 0 && (
            <button
              type="button"
              onClick={async () => {
                const ids = Array.from(selectedBmIds);
                if (!confirm(`Delete ${ids.length} selected bookmark(s)?`)) return;
                await onBulkDeleteBookmarks(ids);
                setSelectedBmIds(new Set());
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-xs font-medium transition"
            >
              <Trash2 className="w-3.5 h-3.5" /> Delete ({selectedBmIds.size})
            </button>
          )}

          <div className="inline-flex rounded-lg border border-slate-800 bg-slate-900 p-0.5">
            <button
              type="button"
              onClick={() => setPaneMode('details')}
              title="Details view"
              className={`p-1 rounded ${paneMode === 'details' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPaneMode('icons')}
              title="Icons view"
              className={`p-1 rounded ${paneMode === 'icons' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-slate-200'}`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 2-Pane Split Body */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Left Navigation Tree Pane */}
        <div className="w-60 shrink-0 border-r border-slate-800/80 bg-slate-950/40 flex flex-col hidden sm:flex">
          <div className="px-2.5 py-1.5 border-b border-slate-800/70 flex items-center justify-between">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Navigation
            </span>
            <button
              type="button"
              onClick={toggleShowFilesInTree}
              title={showFilesInTree ? 'Hide bookmarks in tree (folders only)' : 'Show bookmarks inside tree folders'}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium border transition ${
                showFilesInTree
                  ? 'border-indigo-500/50 bg-indigo-500/20 text-indigo-300'
                  : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
              }`}
            >
              <BookmarkIcon className="w-2.5 h-2.5" />
              {showFilesInTree ? 'Files: On' : 'Files: Off'}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            <div
              onClick={() => navigateTo(null)}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverTarget('tree-root');
              }}
              onDragLeave={() => setDragOverTarget((p) => (p === 'tree-root' ? null : p))}
              onDrop={(e) => handleDropOnTarget(e, null)}
              className={`flex items-center gap-1.5 px-2 py-1.5 rounded-lg text-xs cursor-pointer transition ${
                dragOverTarget === 'tree-root'
                  ? 'ring-2 ring-indigo-500 bg-indigo-500/20 text-indigo-200'
                  : currentFolderId === null
                  ? 'bg-indigo-500/20 text-indigo-300 font-semibold'
                  : 'text-slate-300 hover:bg-slate-800/70'
              }`}
            >
              {showFilesInTree && (bookmarksByFolder['root']?.length || 0) > 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRootExpanded((v) => !v);
                  }}
                  className="w-4 h-4 flex items-center justify-center text-slate-500 hover:text-slate-200"
                >
                  {rootExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                </button>
              )}
              <HardDrive className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate flex-1">Root (Uncategorized)</span>
              <span className="text-[10px] text-slate-500">{bookmarksByFolder['root']?.length || 0}</span>
            </div>
            {showFilesInTree && rootExpanded && (bookmarksByFolder['root'] || []).map((bm) => (
              <div
                key={`tree-root-bm-${bm.id}`}
                draggable
                onDragStart={(e) => handleBookmarkDragStart(e, bm)}
                onClick={() => onVisit(bm)}
                title={`${bm.title || getDomain(bm.url)}\n${bm.url}`}
                className="flex items-center gap-1.5 pl-7 pr-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-slate-100 hover:bg-slate-800/60 cursor-grab active:cursor-grabbing transition"
              >
                <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xs" />
                <span className="truncate flex-1">{bm.title || getDomain(bm.url)}</span>
              </div>
            ))}
            {renderTree('root', 0)}
          </div>
        </div>

        {/* Right File & Folder Content Pane */}
        <div className="flex-1 overflow-y-auto p-3">
          {/* Up-directory drop zone when inside a subfolder */}
          {currentFolderId !== null && (
            <div
              onDoubleClick={() => navigateTo(parentFolderId)}
              onClick={() => navigateTo(parentFolderId)}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverTarget('up-dir');
              }}
              onDragLeave={() => setDragOverTarget((p) => (p === 'up-dir' ? null : p))}
              onDrop={(e) => handleDropOnTarget(e, parentFolderId)}
              className={`mb-2 flex items-center gap-2 px-3 py-2 rounded-xl border border-dashed text-xs cursor-pointer transition ${
                dragOverTarget === 'up-dir'
                  ? 'border-indigo-500 bg-indigo-500/20 text-indigo-200'
                  : 'border-slate-800 text-slate-400 hover:bg-slate-800/50'
              }`}
            >
              <ArrowUp className="w-3.5 h-3.5" />
              <span>.. (Parent folder — click to go up, or drop items here to move up)</span>
            </div>
          )}

          {currentSubfolders.length === 0 && currentBookmarks.length === 0 ? (
            <div className="py-16 text-center text-xs text-slate-500 space-y-2">
              <FolderOpen className="w-8 h-8 mx-auto text-slate-600" />
              <p>This folder is empty.</p>
              <p>Drag bookmarks or folders here, or click "New Folder" / "New Bookmark" above.</p>
            </div>
          ) : paneMode === 'details' ? (
            <div className="divide-y divide-slate-800/60 rounded-xl border border-slate-800/80 bg-slate-950/30">
              {/* Subfolders first */}
              {currentSubfolders.map((folder) => {
                const dk = `item-folder-${folder.id}`;
                const isOver = dragOverTarget === dk;
                return (
                  <div
                    key={`f-${folder.id}`}
                    draggable
                    onDragStart={(e) => handleFolderDragStart(e, folder)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverTarget(dk);
                    }}
                    onDragLeave={() => setDragOverTarget((p) => (p === dk ? null : p))}
                    onDrop={(e) => handleDropOnTarget(e, folder.id)}
                    onDoubleClick={() => navigateTo(folder.id)}
                    className={`group flex items-center gap-3 px-3 py-2 cursor-pointer transition ${
                      isOver ? 'ring-2 ring-indigo-500 bg-indigo-500/20' : 'hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="w-4 shrink-0" />
                    <FolderIcon className="w-4 h-4 shrink-0" style={{ color: folder.color }} />
                    <button
                      type="button"
                      onClick={() => navigateTo(folder.id)}
                      className="text-xs font-semibold text-slate-100 truncate flex-1 text-left hover:underline"
                    >
                      {folder.name}
                    </button>
                    <span className="text-[11px] text-slate-500 shrink-0">
                      {folder.bookmark_count} items
                    </span>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition">
                      <button
                        type="button"
                        title="Add subfolder"
                        onClick={(e) => {
                          e.stopPropagation();
                          onNewFolder(folder.id);
                        }}
                        className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                      >
                        <FolderPlus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Rename / edit folder"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditFolder(folder);
                        }}
                        className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete folder"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteFolder(folder);
                        }}
                        className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Bookmarks */}
              {currentBookmarks.map((bm) => {
                const selected = selectedBmIds.has(bm.id);
                return (
                  <div
                    key={`b-${bm.id}`}
                    draggable
                    onDragStart={(e) => handleBookmarkDragStart(e, bm)}
                    onClick={(e) => toggleSelectBm(bm.id, e)}
                    onDoubleClick={() => onVisit(bm)}
                    className={`group flex items-center gap-3 px-3 py-2 cursor-grab active:cursor-grabbing transition ${
                      selected ? 'bg-indigo-500/15' : 'hover:bg-slate-800/50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleSelectBm(bm.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-3.5 h-3.5 rounded border-slate-600 bg-slate-900 text-indigo-500 shrink-0"
                    />
                    <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-slate-100 truncate">
                        {bm.title || getDomain(bm.url)}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{getDomain(bm.url)}</div>
                    </div>
                    <div className="hidden md:flex items-center gap-1 shrink-0">
                      {bm.tags.slice(0, 2).map((t) => (
                        <span
                          key={t.id}
                          className="px-1.5 py-0.5 rounded text-[10px]"
                          style={{ backgroundColor: `${t.color}22`, color: '#cbd5e1' }}
                        >
                          {t.name}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition">
                      <button
                        type="button"
                        title="Open link"
                        onClick={(e) => {
                          e.stopPropagation();
                          onVisit(bm);
                        }}
                        className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Edit bookmark"
                        onClick={(e) => {
                          e.stopPropagation();
                          onEditBookmark(bm);
                        }}
                        className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete bookmark"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteBookmark(bm);
                        }}
                        className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* Icons Grid Mode inside Explorer */
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5">
              {currentSubfolders.map((folder) => {
                const dk = `grid-folder-${folder.id}`;
                const isOver = dragOverTarget === dk;
                return (
                  <div
                    key={`gf-${folder.id}`}
                    draggable
                    onDragStart={(e) => handleFolderDragStart(e, folder)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverTarget(dk);
                    }}
                    onDragLeave={() => setDragOverTarget((p) => (p === dk ? null : p))}
                    onDrop={(e) => handleDropOnTarget(e, folder.id)}
                    onClick={() => navigateTo(folder.id)}
                    className={`group relative flex flex-col items-center p-3 rounded-xl border cursor-pointer transition ${
                      isOver
                        ? 'ring-2 ring-indigo-500 border-indigo-500 bg-indigo-500/20'
                        : 'border-slate-800/80 bg-slate-950/40 hover:bg-slate-800/60'
                    }`}
                  >
                    <FolderIcon className="w-9 h-9" style={{ color: folder.color }} />
                    <span className="mt-2 text-xs font-medium text-slate-200 truncate w-full text-center">
                      {folder.name}
                    </span>
                    <span className="text-[10px] text-slate-500">{folder.bookmark_count} items</span>
                  </div>
                );
              })}

              {currentBookmarks.map((bm) => {
                const selected = selectedBmIds.has(bm.id);
                return (
                  <div
                    key={`gb-${bm.id}`}
                    draggable
                    onDragStart={(e) => handleBookmarkDragStart(e, bm)}
                    onClick={(e) => toggleSelectBm(bm.id, e)}
                    onDoubleClick={() => onVisit(bm)}
                    className={`group relative flex flex-col items-center p-3 rounded-xl border cursor-grab active:cursor-grabbing transition ${
                      selected
                        ? 'border-indigo-500 bg-indigo-500/15'
                        : 'border-slate-800/80 bg-slate-950/40 hover:bg-slate-800/60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleSelectBm(bm.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute top-2 left-2 w-3.5 h-3.5 rounded border-slate-600 bg-slate-900 text-indigo-500"
                    />
                    <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="lg" />
                    <span className="mt-2 text-xs font-medium text-slate-200 truncate w-full text-center">
                      {bm.title || getDomain(bm.url)}
                    </span>
                    <span className="text-[10px] text-slate-500 truncate w-full text-center">
                      {getDomain(bm.url)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Status Bar */}
      <div className="px-4 py-2 border-t border-slate-800 bg-slate-950/60 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <span>
          {currentSubfolders.length} folder(s), {currentBookmarks.length} bookmark(s)
          {selectedBmIds.size > 0 ? ` · ${selectedBmIds.size} selected` : ''}
        </span>
        <span>
          Drag bookmarks (or multi-select & drag) onto any folder, breadcrumb, or left tree to move · Double-click to open
        </span>
      </div>
    </div>
  );
};
