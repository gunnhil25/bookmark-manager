import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Folder as FolderIcon,
  Pencil,
  Pin,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { getDomain } from '../api';
import { Bookmark, Folder, ViewMode } from '../types';
import { Favicon } from './Favicon';

interface BookmarkViewsProps {
  viewMode: ViewMode;
  bookmarks: Bookmark[];
  folders: Folder[];
  selectionMode?: boolean;
  selectedIds?: Set<number>;
  onToggleSelect?: (id: number) => void;
  onVisit: (bm: Bookmark) => void;
  onEdit: (bm: Bookmark) => void;
  onDelete: (bm: Bookmark) => void;
  onTogglePin: (bm: Bookmark) => void;
  onRefreshFavicon: (bm: Bookmark) => void;
  onTagClick: (tagId: number) => void;
  onMoveBookmark: (bm: Bookmark, folderId: number | null) => void;
}

const TagPills: React.FC<{ bm: Bookmark; onTagClick: (id: number) => void; max?: number }> = ({
  bm,
  onTagClick,
  max = 4,
}) => {
  if (!bm.tags.length) return null;
  const shown = bm.tags.slice(0, max);
  const extra = bm.tags.length - shown.length;
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTagClick(t.id);
          }}
          style={{ backgroundColor: `${t.color}22`, borderColor: `${t.color}55`, color: '#e2e8f0' }}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] border hover:brightness-125 transition"
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: t.color }} />
          {t.name}
        </button>
      ))}
      {extra > 0 && <span className="text-[10px] text-slate-500">+{extra}</span>}
    </div>
  );
};

const CardActions: React.FC<{
  bm: Bookmark;
  onEdit: (bm: Bookmark) => void;
  onDelete: (bm: Bookmark) => void;
  onTogglePin: (bm: Bookmark) => void;
  onRefreshFavicon: (bm: Bookmark) => void;
}> = ({ bm, onEdit, onDelete, onTogglePin, onRefreshFavicon }) => (
  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
    <button
      type="button"
      title={bm.is_pinned ? 'Unpin' : 'Pin'}
      onClick={(e) => {
        e.stopPropagation();
        onTogglePin(bm);
      }}
      className={`p-1 rounded-md hover:bg-slate-700/80 ${bm.is_pinned ? 'text-indigo-400' : 'text-slate-400 hover:text-white'}`}
    >
      <Pin className="w-3.5 h-3.5" />
    </button>
    <button
      type="button"
      title="Refresh favicon"
      onClick={(e) => {
        e.stopPropagation();
        onRefreshFavicon(bm);
      }}
      className="p-1 rounded-md hover:bg-slate-700/80 text-slate-400 hover:text-white"
    >
      <RefreshCw className="w-3.5 h-3.5" />
    </button>
    <button
      type="button"
      title="Edit"
      onClick={(e) => {
        e.stopPropagation();
        onEdit(bm);
      }}
      className="p-1 rounded-md hover:bg-slate-700/80 text-slate-400 hover:text-white"
    >
      <Pencil className="w-3.5 h-3.5" />
    </button>
    <button
      type="button"
      title="Delete"
      onClick={(e) => {
        e.stopPropagation();
        onDelete(bm);
      }}
      className="p-1 rounded-md hover:bg-red-500/20 text-slate-400 hover:text-red-400"
    >
      <Trash2 className="w-3.5 h-3.5" />
    </button>
  </div>
);

export const BookmarkViews: React.FC<BookmarkViewsProps> = ({
  viewMode,
  bookmarks,
  folders,
  selectionMode = false,
  selectedIds,
  onToggleSelect,
  onVisit,
  onEdit,
  onDelete,
  onTogglePin,
  onRefreshFavicon,
  onTagClick,
  onMoveBookmark,
}) => {
  const [treeCollapsed, setTreeCollapsed] = useState<Record<number, boolean>>({});
  const isSelected = (id: number) => Boolean(selectedIds?.has(id));
  const handleItemClick = (bm: Bookmark) => {
    if (selectionMode && onToggleSelect) {
      onToggleSelect(bm.id);
    } else {
      onVisit(bm);
    }
  };
  const renderCheckbox = (bm: Bookmark) =>
    selectionMode && onToggleSelect ? (
      <input
        type="checkbox"
        checked={isSelected(bm.id)}
        onChange={() => onToggleSelect(bm.id)}
        onClick={(e) => e.stopPropagation()}
        className="w-4 h-4 rounded border-slate-600 bg-slate-900 text-indigo-500 focus:ring-indigo-500 shrink-0"
      />
    ) : null;
  const folderById = useMemo(() => {
    const map: Record<number, Folder> = {};
    for (const f of folders) map[f.id] = f;
    return map;
  }, [folders]);

  if (bookmarks.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-slate-800 py-16 text-center">
        <p className="text-slate-400 text-sm">No bookmarks match your current filter.</p>
        <p className="text-slate-500 text-xs mt-1">
          Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">N</kbd> or paste any URL anywhere to add one.
        </p>
      </div>
    );
  }

  // 1. LIST VIEW
  if (viewMode === 'list') {
    return (
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 overflow-hidden divide-y divide-slate-800/60">
        {bookmarks.map((bm) => {
          const folder = bm.folder_id ? folderById[bm.folder_id] : null;
          return (
            <div
              key={bm.id}
              onClick={() => handleItemClick(bm)}
              className={`group flex items-center gap-3 px-4 py-2.5 cursor-pointer transition-colors ${
                isSelected(bm.id) ? 'bg-indigo-500/15' : 'hover:bg-slate-800/50'
              }`}
            >
              {renderCheckbox(bm)}
              <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {bm.is_pinned && <Pin className="w-3 h-3 text-indigo-400 shrink-0" />}
                  <span className="text-sm font-medium text-slate-100 truncate">
                    {bm.title || getDomain(bm.url)}
                  </span>
                  <span className="text-xs text-slate-500 truncate hidden md:inline">
                    {getDomain(bm.url)}
                  </span>
                </div>
                {bm.description && (
                  <p className="text-xs text-slate-500 truncate">{bm.description}</p>
                )}
              </div>
              <div className="hidden lg:flex items-center gap-2 shrink-0">
                <TagPills bm={bm} onTagClick={onTagClick} max={3} />
              </div>
              {folder && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] bg-slate-800 text-slate-300 shrink-0">
                  <FolderIcon className="w-3 h-3" style={{ color: folder.color }} />
                  {folder.name}
                </span>
              )}
              <span className="text-[11px] text-slate-500 w-10 text-right shrink-0">
                {bm.visit_count}v
              </span>
              <CardActions
                bm={bm}
                onEdit={onEdit}
                onDelete={onDelete}
                onTogglePin={onTogglePin}
                onRefreshFavicon={onRefreshFavicon}
              />
            </div>
          );
        })}
      </div>
    );
  }

  // 2. TREE VIEW
  if (viewMode === 'tree') {
    const childrenByParent: Record<string, Folder[]> = {};
    for (const f of folders) {
      const k = f.parent_id == null ? 'root' : String(f.parent_id);
      if (!childrenByParent[k]) childrenByParent[k] = [];
      childrenByParent[k].push(f);
    }
    const bmsByFolder: Record<string, Bookmark[]> = {};
    for (const bm of bookmarks) {
      const k = bm.folder_id == null ? 'uncategorized' : String(bm.folder_id);
      if (!bmsByFolder[k]) bmsByFolder[k] = [];
      bmsByFolder[k].push(bm);
    }

    const renderTreeBranch = (folder: Folder, depth: number): React.ReactNode => {
      const subFolders = childrenByParent[String(folder.id)] || [];
      const bms = bmsByFolder[String(folder.id)] || [];
      const isCollapsed = !!treeCollapsed[folder.id];
      return (
        <div key={folder.id} className={depth > 0 ? 'ml-5 border-l border-slate-800 pl-3' : ''}>
          <button
            type="button"
            onClick={() => setTreeCollapsed((p) => ({ ...p, [folder.id]: !p[folder.id] }))}
            className="w-full flex items-center gap-2 py-2 px-2 rounded-lg hover:bg-slate-800/50 text-left"
          >
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4 text-slate-500" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-500" />
            )}
            <FolderIcon className="w-4 h-4" style={{ color: folder.color }} />
            <span className="text-sm font-semibold text-slate-200">{folder.name}</span>
            <span className="text-xs text-slate-500">({bms.length})</span>
          </button>
          {!isCollapsed && (
            <div className="space-y-1 ml-4">
              {bms.map((bm) => (
                <div
                  key={bm.id}
                  onClick={() => onVisit(bm)}
                  className="group flex items-center gap-2.5 py-1.5 px-2.5 rounded-lg hover:bg-slate-800/60 cursor-pointer"
                >
                  <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xs" />
                  <span className="text-sm text-slate-200 truncate">{bm.title || getDomain(bm.url)}</span>
                  <span className="text-xs text-slate-500 truncate hidden sm:inline">{getDomain(bm.url)}</span>
                  <div className="ml-auto flex items-center gap-2">
                    <TagPills bm={bm} onTagClick={onTagClick} max={2} />
                    <CardActions
                      bm={bm}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onTogglePin={onTogglePin}
                      onRefreshFavicon={onRefreshFavicon}
                    />
                  </div>
                </div>
              ))}
              {subFolders.map((sf) => renderTreeBranch(sf, depth + 1))}
            </div>
          )}
        </div>
      );
    };

    const uncat = bmsByFolder['uncategorized'] || [];
    return (
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/40 p-4 space-y-2">
        {(childrenByParent['root'] || []).map((f) => renderTreeBranch(f, 0))}
        {uncat.length > 0 && (
          <div className="pt-2 border-t border-slate-800/70">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-2 py-1">
              Uncategorized ({uncat.length})
            </div>
            <div className="space-y-1 ml-2">
              {uncat.map((bm) => (
                <div
                  key={bm.id}
                  onClick={() => onVisit(bm)}
                  className="group flex items-center gap-2.5 py-1.5 px-2.5 rounded-lg hover:bg-slate-800/60 cursor-pointer"
                >
                  <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xs" />
                  <span className="text-sm text-slate-200 truncate">{bm.title || getDomain(bm.url)}</span>
                  <span className="text-xs text-slate-500 truncate hidden sm:inline">{getDomain(bm.url)}</span>
                  <div className="ml-auto flex items-center gap-2">
                    <TagPills bm={bm} onTagClick={onTagClick} max={2} />
                    <CardActions
                      bm={bm}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onTogglePin={onTogglePin}
                      onRefreshFavicon={onRefreshFavicon}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. BENTO VIEW
  if (viewMode === 'bento') {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 auto-rows-[minmax(130px,auto)] gap-3.5">
        {bookmarks.map((bm, idx) => {
          const isHero = bm.is_pinned || (idx === 0 && bm.visit_count > 2);
          const isWide = !isHero && idx % 5 === 0 && Boolean(bm.description || bm.og_image);
          const accent = bm.tags[0]?.color || '#6366f1';
          const folder = bm.folder_id ? folderById[bm.folder_id] : null;

          return (
            <div
              key={bm.id}
              onClick={() => handleItemClick(bm)}
              style={{
                backgroundImage: `radial-gradient(circle at top right, ${accent}18, transparent 60%)`,
              }}
              className={`group relative rounded-2xl border p-4 flex flex-col justify-between cursor-pointer transition-all hover:-translate-y-0.5 ${
                isSelected(bm.id)
                  ? 'border-indigo-500 bg-indigo-500/15'
                  : 'border-slate-800/80 bg-slate-900/70 hover:border-indigo-500/50'
              } ${
                isHero ? 'sm:col-span-2 sm:row-span-2' : isWide ? 'sm:col-span-2' : ''
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {renderCheckbox(bm)}
                    <Favicon
                      faviconPath={bm.favicon_path}
                      url={bm.url}
                      title={bm.title}
                      size={isHero ? 'lg' : 'md'}
                    />
                    <div className="min-w-0">
                      <h3 className={`font-semibold text-slate-100 truncate ${isHero ? 'text-base' : 'text-sm'}`}>
                        {bm.title || getDomain(bm.url)}
                      </h3>
                      <p className="text-xs text-slate-500 truncate">{getDomain(bm.url)}</p>
                    </div>
                  </div>
                  <CardActions
                    bm={bm}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onTogglePin={onTogglePin}
                    onRefreshFavicon={onRefreshFavicon}
                  />
                </div>

                {isHero && bm.og_image && (
                  <div className="mt-3 rounded-xl overflow-hidden border border-slate-800/80 h-32 bg-slate-950">
                    <img
                      src={bm.og_image}
                      alt=""
                      loading="lazy"
                      onError={(e) => ((e.currentTarget.parentElement as HTMLElement).style.display = 'none')}
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}

                {(bm.description || bm.notes) && (
                  <p className={`mt-2.5 text-xs text-slate-400 ${isHero ? 'line-clamp-3' : 'line-clamp-2'}`}>
                    {bm.description || bm.notes}
                  </p>
                )}
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-800/50 flex items-center justify-between gap-2">
                <TagPills bm={bm} onTagClick={onTagClick} max={isHero ? 5 : 2} />
                <div className="flex items-center gap-2 text-[11px] text-slate-500 shrink-0">
                  {folder && <span className="truncate max-w-[90px]">{folder.name}</span>}
                  <span>{bm.visit_count}v</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // 4. MOODBOARD GRID VIEW (Visual Masonry)
  if (viewMode === 'moodboard') {
    return (
      <div className="masonry-grid">
        {bookmarks.map((bm) => {
          const accent = bm.tags[0]?.color || '#6366f1';
          return (
            <div
              key={bm.id}
              onClick={() => onVisit(bm)}
              className="masonry-item group rounded-2xl border border-slate-800/80 bg-slate-900/75 overflow-hidden hover:border-indigo-500/50 cursor-pointer transition-all"
            >
              {bm.og_image ? (
                <div className="relative bg-slate-950">
                  <img
                    src={bm.og_image}
                    alt=""
                    loading="lazy"
                    onError={(e) => (e.currentTarget.style.display = 'none')}
                    className="w-full max-h-56 object-cover"
                  />
                </div>
              ) : (
                <div
                  style={{
                    background: `linear-gradient(135deg, ${accent}33 0%, rgba(15,23,42,0.9) 100%)`,
                  }}
                  className="h-28 flex items-center justify-center relative"
                >
                  <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xl" />
                </div>
              )}

              <div className="p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xs" />
                    <h3 className="text-sm font-semibold text-slate-100 truncate">
                      {bm.title || getDomain(bm.url)}
                    </h3>
                  </div>
                  <CardActions
                    bm={bm}
                    onEdit={onEdit}
                    onDelete={onDelete}
                    onTogglePin={onTogglePin}
                    onRefreshFavicon={onRefreshFavicon}
                  />
                </div>
                <p className="text-[11px] text-slate-500 truncate mt-0.5">{getDomain(bm.url)}</p>
                {bm.description && (
                  <p className="text-xs text-slate-400 mt-2 line-clamp-4">{bm.description}</p>
                )}
                {bm.notes && (
                  <p className="text-xs text-indigo-300/80 bg-indigo-500/10 rounded-lg px-2 py-1.5 mt-2">
                    {bm.notes}
                  </p>
                )}
                {bm.tags.length > 0 && (
                  <div className="mt-3">
                    <TagPills bm={bm} onTagClick={onTagClick} max={5} />
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  // 5. KANBAN / COLUMNS BY FOLDER VIEW
  if (viewMode === 'kanban') {
    const columns: { id: number | null; name: string; color: string; items: Bookmark[] }[] = [
      { id: null, name: 'Uncategorized', color: '#64748b', items: [] },
      ...folders.map((f) => ({ id: f.id, name: f.name, color: f.color, items: [] as Bookmark[] })),
    ];
    const colMap = new Map<number | null, (typeof columns)[number]>();
    for (const c of columns) colMap.set(c.id, c);
    for (const bm of bookmarks) {
      const col = colMap.get(bm.folder_id) || colMap.get(null)!;
      col.items.push(bm);
    }
    const visibleCols = columns.filter((c) => c.items.length > 0 || c.id !== null);

    return (
      <div className="flex gap-4 overflow-x-auto pb-4 items-start">
        {visibleCols.map((col) => (
          <div
            key={String(col.id)}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const rawId = e.dataTransfer.getData('text/bookmark-id');
              const bm = bookmarks.find((b) => String(b.id) === rawId);
              if (bm && bm.folder_id !== col.id) {
                onMoveBookmark(bm, col.id);
              }
            }}
            className="w-72 shrink-0 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3"
          >
            <div className="flex items-center justify-between mb-3 px-1">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: col.color }} />
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300 truncate">
                  {col.name}
                </h3>
              </div>
              <span className="text-[11px] text-slate-500">{col.items.length}</span>
            </div>
            <div className="space-y-2 max-h-[65vh] overflow-y-auto pr-1">
              {col.items.map((bm) => (
                <div
                  key={bm.id}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData('text/bookmark-id', String(bm.id))}
                  onClick={() => onVisit(bm)}
                  className="group p-2.5 rounded-xl border border-slate-800/80 bg-slate-900 hover:border-indigo-500/40 cursor-pointer transition"
                >
                  <div className="flex items-center gap-2">
                    <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="sm" />
                    <span className="text-xs font-medium text-slate-100 truncate flex-1">
                      {bm.title || getDomain(bm.url)}
                    </span>
                    <CardActions
                      bm={bm}
                      onEdit={onEdit}
                      onDelete={onDelete}
                      onTogglePin={onTogglePin}
                      onRefreshFavicon={onRefreshFavicon}
                    />
                  </div>
                  <div className="text-[11px] text-slate-500 truncate mt-1">{getDomain(bm.url)}</div>
                  {bm.tags.length > 0 && (
                    <div className="mt-2">
                      <TagPills bm={bm} onTagClick={onTagClick} max={2} />
                    </div>
                  )}
                </div>
              ))}
              {col.items.length === 0 && (
                <div className="text-[11px] text-slate-600 text-center py-6 border border-dashed border-slate-800 rounded-xl">
                  Drop bookmarks here
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    );
  }

  // 6. ICON DOCK / SPEED-DIAL VIEW (great for unnamed favicon-only bookmarks)
  if (viewMode === 'dock') {
    return (
      <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-7 lg:grid-cols-9 gap-3">
        {bookmarks.map((bm) => (
          <div
            key={bm.id}
            onClick={() => handleItemClick(bm)}
            title={`${bm.title || getDomain(bm.url)}\n${bm.url}`}
            className={`group relative flex flex-col items-center p-3 rounded-2xl border cursor-pointer transition-all hover:-translate-y-0.5 ${
              isSelected(bm.id)
                ? 'border-indigo-500 bg-indigo-500/15'
                : 'border-slate-800/80 bg-slate-900/60 hover:bg-slate-800/80 hover:border-indigo-500/50'
            }`}
          >
            {selectionMode && (
              <div className="absolute top-1.5 left-1.5">{renderCheckbox(bm)}</div>
            )}
            <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xl" />
            <span className="mt-2 text-[11px] font-medium text-slate-200 truncate w-full text-center">
              {bm.title || getDomain(bm.url)}
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onEdit(bm);
              }}
              className="opacity-0 group-hover:opacity-100 absolute top-1.5 right-1.5 p-1 rounded-md bg-slate-900/90 text-slate-400 hover:text-white transition"
            >
              <Pencil className="w-3 h-3" />
            </button>
          </div>
        ))}
      </div>
    );
  }

  // 7. DEFAULT: CARD GRID VIEW
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
      {bookmarks.map((bm) => {
        const folder = bm.folder_id ? folderById[bm.folder_id] : null;
        return (
          <div
            key={bm.id}
            onClick={() => handleItemClick(bm)}
            className={`group rounded-2xl border p-4 flex flex-col justify-between cursor-pointer transition-all hover:-translate-y-0.5 ${
              isSelected(bm.id)
                ? 'border-indigo-500 bg-indigo-500/15'
                : 'border-slate-800/80 bg-slate-900/65 hover:border-indigo-500/50'
            }`}
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  {renderCheckbox(bm)}
                  <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="md" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {bm.is_pinned && <Pin className="w-3 h-3 text-indigo-400 shrink-0" />}
                      <h3 className="text-sm font-semibold text-slate-100 truncate">
                        {bm.title || getDomain(bm.url)}
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 truncate flex items-center gap-1">
                      {getDomain(bm.url)}
                      <ExternalLink className="w-2.5 h-2.5 opacity-0 group-hover:opacity-100" />
                    </p>
                  </div>
                </div>
                <CardActions
                  bm={bm}
                  onEdit={onEdit}
                  onDelete={onDelete}
                  onTogglePin={onTogglePin}
                  onRefreshFavicon={onRefreshFavicon}
                />
              </div>

              {(bm.description || bm.notes) && (
                <p className="mt-2.5 text-xs text-slate-400 line-clamp-2">
                  {bm.description || bm.notes}
                </p>
              )}
            </div>

            <div className="mt-3 pt-2.5 border-t border-slate-800/60 flex items-center justify-between gap-2">
              <TagPills bm={bm} onTagClick={onTagClick} max={3} />
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 shrink-0">
                {folder && (
                  <span className="inline-flex items-center gap-1">
                    <FolderIcon className="w-3 h-3" style={{ color: folder.color }} />
                    <span className="truncate max-w-[75px]">{folder.name}</span>
                  </span>
                )}
                <span>· {bm.visit_count}v</span>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
