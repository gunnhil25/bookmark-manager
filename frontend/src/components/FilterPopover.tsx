import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Filter, Layers, RotateCcw, X } from 'lucide-react';
import { getDomain } from '../api';
import { Bookmark, Folder, Tag } from '../types';

export interface BookmarkFilters {
  folderMode: 'all' | 'uncategorized' | 'folder';
  folderId: number | null;
  includeSubfolders: boolean;
  tagMode: 'all' | 'untagged' | 'tagged';
  domain: string;
  visitStatus: 'all' | 'visited' | 'unvisited';
  pinnedOnly: boolean;
  hasNotesOnly: boolean;
  unnamedOnly: boolean;
  dateRange: 'all' | '7d' | '30d' | '90d' | '365d';
}

export const DEFAULT_FILTERS: BookmarkFilters = {
  folderMode: 'all',
  folderId: null,
  includeSubfolders: true,
  tagMode: 'all',
  domain: '',
  visitStatus: 'all',
  pinnedOnly: false,
  hasNotesOnly: false,
  unnamedOnly: false,
  dateRange: 'all',
};

interface FilterPopoverProps {
  filters: BookmarkFilters;
  selectedTagIds: number[];
  folders: Folder[];
  tags: Tag[];
  bookmarks: Bookmark[];
  onChangeFilters: (next: BookmarkFilters) => void;
  onToggleTag: (id: number) => void;
  onClearAll: () => void;
  onSaveCollection: (name: string) => Promise<void>;
}

export function countActiveFilters(filters: BookmarkFilters, selectedTagIds: number[]): number {
  let count = 0;
  if (filters.folderMode !== 'all') count++;
  if (filters.tagMode !== 'all') count++;
  if (selectedTagIds.length > 0) count++;
  if (filters.domain) count++;
  if (filters.visitStatus !== 'all') count++;
  if (filters.pinnedOnly) count++;
  if (filters.hasNotesOnly) count++;
  if (filters.unnamedOnly) count++;
  if (filters.dateRange !== 'all') count++;
  return count;
}

export const FilterPopover: React.FC<FilterPopoverProps> = ({
  filters,
  selectedTagIds,
  folders,
  tags,
  bookmarks,
  onChangeFilters,
  onToggleTag,
  onClearAll,
  onSaveCollection,
}) => {
  const [open, setOpen] = useState(false);
  const [collectionName, setCollectionName] = useState('');
  const [savingCol, setSavingCol] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, [open]);

  const activeCount = countActiveFilters(filters, selectedTagIds);

  // Build indented folder options
  const folderOptions = useMemo(() => {
    const byParent: Record<string, Folder[]> = {};
    for (const f of folders) {
      const k = f.parent_id == null ? 'root' : String(f.parent_id);
      if (!byParent[k]) byParent[k] = [];
      byParent[k].push(f);
    }
    const opts: { id: number; label: string; count: number }[] = [];
    const walk = (parentKey: string, depth: number) => {
      for (const f of byParent[parentKey] || []) {
        opts.push({ id: f.id, label: `${'— '.repeat(depth)}${f.name}`, count: f.bookmark_count });
        walk(String(f.id), depth + 1);
      }
    };
    walk('root', 0);
    return opts;
  }, [folders]);

  // Top domains across library
  const topDomains = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const bm of bookmarks) {
      const d = getDomain(bm.url);
      if (d) counts[d] = (counts[d] || 0) + 1;
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40);
  }, [bookmarks]);

  const folderSelectValue =
    filters.folderMode === 'uncategorized'
      ? '__uncategorized__'
      : filters.folderMode === 'folder' && filters.folderId != null
      ? String(filters.folderId)
      : '__all__';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
          activeCount > 0 || open
            ? 'border-indigo-500/60 bg-indigo-500/15 text-indigo-200'
            : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
        }`}
      >
        <Filter className="w-3.5 h-3.5" />
        <span>Filter</span>
        {activeCount > 0 && (
          <span className="px-1.5 py-0.2 rounded-full bg-indigo-500 text-white text-[10px] font-bold">
            {activeCount}
          </span>
        )}
        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 mt-2 z-40 w-80 sm:w-96 rounded-2xl border border-slate-700/90 bg-slate-900 shadow-2xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
              <Filter className="w-3.5 h-3.5 text-indigo-400" />
              Filter Bookmarks
            </span>
            <div className="flex items-center gap-2">
              {activeCount > 0 && (
                <button
                  type="button"
                  onClick={onClearAll}
                  className="inline-flex items-center gap-1 text-[11px] text-indigo-400 hover:text-indigo-300"
                >
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              )}
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Folder Filter */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium text-slate-400">Folder</label>
            <select
              value={folderSelectValue}
              onChange={(e) => {
                const v = e.target.value;
                if (v === '__all__') {
                  onChangeFilters({ ...filters, folderMode: 'all', folderId: null });
                } else if (v === '__uncategorized__') {
                  onChangeFilters({ ...filters, folderMode: 'uncategorized', folderId: null });
                } else {
                  onChangeFilters({ ...filters, folderMode: 'folder', folderId: Number(v) });
                }
              }}
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
            >
              <option value="__all__">All Folders</option>
              <option value="__uncategorized__">Uncategorized Only</option>
              {folderOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label} ({opt.count})
                </option>
              ))}
            </select>
            {filters.folderMode === 'folder' && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={filters.includeSubfolders}
                  onChange={(e) => onChangeFilters({ ...filters, includeSubfolders: e.target.checked })}
                  className="rounded border-slate-700 bg-slate-950 text-indigo-500"
                />
                Include subfolders
              </label>
            )}
          </div>

          {/* Domain & Visit Status */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Website / Domain</label>
              <select
                value={filters.domain}
                onChange={(e) => onChangeFilters({ ...filters, domain: e.target.value })}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">All Domains</option>
                {topDomains.map(([dom, cnt]) => (
                  <option key={dom} value={dom}>
                    {dom} ({cnt})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Visit Activity</label>
              <select
                value={filters.visitStatus}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    visitStatus: e.target.value as BookmarkFilters['visitStatus'],
                  })
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">Any Activity</option>
                <option value="visited">Visited at least once</option>
                <option value="unvisited">Never visited</option>
              </select>
            </div>
          </div>

          {/* Date Added & Tag Mode */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Date Added</label>
              <select
                value={filters.dateRange}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    dateRange: e.target.value as BookmarkFilters['dateRange'],
                  })
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">Any Time</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
                <option value="90d">Last 90 Days</option>
                <option value="365d">Last Year</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1">Tag Status</label>
              <select
                value={filters.tagMode}
                onChange={(e) =>
                  onChangeFilters({
                    ...filters,
                    tagMode: e.target.value as BookmarkFilters['tagMode'],
                  })
                }
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">All Bookmarks</option>
                <option value="tagged">Has Tags</option>
                <option value="untagged">Untagged Only</option>
              </select>
            </div>
          </div>

          {/* Quick Attribute Toggles */}
          <div className="flex flex-wrap gap-2 pt-0.5">
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-950/70 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.pinnedOnly}
                onChange={(e) => onChangeFilters({ ...filters, pinnedOnly: e.target.checked })}
                className="rounded border-slate-700 bg-slate-900 text-indigo-500"
              />
              Pinned
            </label>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-950/70 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.hasNotesOnly}
                onChange={(e) => onChangeFilters({ ...filters, hasNotesOnly: e.target.checked })}
                className="rounded border-slate-700 bg-slate-900 text-indigo-500"
              />
              Has Notes
            </label>
            <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-950/70 text-[11px] text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={filters.unnamedOnly}
                onChange={(e) => onChangeFilters({ ...filters, unnamedOnly: e.target.checked })}
                className="rounded border-slate-700 bg-slate-900 text-indigo-500"
              />
              Unnamed Only
            </label>
          </div>

          {/* Tags Multi-Select */}
          {tags.length > 0 && (
            <div>
              <label className="block text-[11px] font-medium text-slate-400 mb-1.5">Tags</label>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                {tags.map((t) => {
                  const active = selectedTagIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onToggleTag(t.id)}
                      style={{
                        backgroundColor: active ? `${t.color}33` : 'rgba(15, 23, 42, 0.7)',
                        borderColor: active ? t.color : 'rgba(51, 65, 85, 0.9)',
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] text-slate-200 border transition"
                    >
                      <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: t.color }} />
                      {t.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {/* Save as Smart Collection */}
          {activeCount > 0 && (
            <div className="pt-3 border-t border-slate-800 space-y-1.5">
              <label className="text-[11px] font-medium text-slate-400 flex items-center gap-1">
                <Layers className="w-3 h-3 text-indigo-400" /> Save as Smart Collection
              </label>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={collectionName}
                  onChange={(e) => setCollectionName(e.target.value)}
                  placeholder="e.g. Unvisited GitHub Repos"
                  className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-200 focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={savingCol || !collectionName.trim()}
                  onClick={async () => {
                    setSavingCol(true);
                    try {
                      await onSaveCollection(collectionName.trim());
                      setCollectionName('');
                      setOpen(false);
                    } finally {
                      setSavingCol(false);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white disabled:opacity-50"
                >
                  Save
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
