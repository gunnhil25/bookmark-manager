import React, { useState } from 'react';
import { CheckCircle2, CopyCheck, Folder as FolderIcon, GitMerge, Trash2, X } from 'lucide-react';
import { api, getDomain } from '../api';
import { DuplicateGroup } from '../types';
import { Favicon } from './Favicon';

interface DuplicatesModalProps {
  open: boolean;
  groups: DuplicateGroup[];
  onClose: () => void;
  onResolved: () => void;
}

export const DuplicatesModal: React.FC<DuplicatesModalProps> = ({
  open,
  groups,
  onClose,
  onResolved,
}) => {
  const [mergeTags, setMergeTags] = useState(true);
  const [mergeVisits, setMergeVisits] = useState(true);
  const [busyGroup, setBusyGroup] = useState<string | null>(null);
  const [cleaningAll, setCleaningAll] = useState(false);

  if (!open) return null;

  const handleKeep = async (group: DuplicateGroup, keepId: number) => {
    setBusyGroup(group.normalized_url);
    try {
      const deleteIds = group.bookmarks.filter((b) => b.id !== keepId).map((b) => b.id);
      await api.resolveDuplicates({
        keep_id: keepId,
        delete_ids: deleteIds,
        merge_tags: mergeTags,
        merge_visits: mergeVisits,
      });
      onResolved();
    } finally {
      setBusyGroup(null);
    }
  };

  const handleDeleteSingle = async (bmId: number, key: string) => {
    setBusyGroup(key);
    try {
      await api.deleteBookmark(bmId);
      onResolved();
    } finally {
      setBusyGroup(null);
    }
  };

  const handleCleanAllExact = async () => {
    const exactGroups = groups.filter((g) => g.match_type === 'exact');
    if (exactGroups.length === 0) return;
    if (!confirm(`Auto-merge & clean ${exactGroups.length} exact duplicate group(s)?`)) return;
    setCleaningAll(true);
    try {
      for (const g of exactGroups) {
        const keep = g.bookmarks[0];
        const deleteIds = g.bookmarks.slice(1).map((b) => b.id);
        await api.resolveDuplicates({
          keep_id: keep.id,
          delete_ids: deleteIds,
          merge_tags: mergeTags,
          merge_visits: mergeVisits,
        });
      }
      onResolved();
    } finally {
      setCleaningAll(false);
    }
  };

  const exactCount = groups.filter((g) => g.match_type === 'exact').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CopyCheck className="w-4 h-4 text-amber-400" />
            <h2 className="text-base font-semibold text-slate-100">
              Duplicate Bookmark Checker ({groups.length} {groups.length === 1 ? 'group' : 'groups'})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            {exactCount > 0 && (
              <button
                type="button"
                disabled={cleaningAll}
                onClick={handleCleanAllExact}
                className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white disabled:opacity-50"
              >
                {cleaningAll ? 'Cleaning...' : `Auto-Clean ${exactCount} Exact`}
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 py-2.5 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center gap-4 text-xs text-slate-300">
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={mergeTags}
              onChange={(e) => setMergeTags(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900 text-indigo-500"
            />
            Merge tags into kept bookmark
          </label>
          <label className="inline-flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={mergeVisits}
              onChange={(e) => setMergeVisits(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900 text-indigo-500"
            />
            Sum visit counts into kept bookmark
          </label>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {groups.length === 0 ? (
            <div className="py-14 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <p className="text-sm font-medium text-slate-200">No duplicate bookmarks found!</p>
              <p className="text-xs text-slate-500">Your bookmark library is completely clean.</p>
            </div>
          ) : (
            groups.map((group) => (
              <div
                key={group.normalized_url}
                className="rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-300 truncate">{group.normalized_url}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                      group.match_type === 'exact'
                        ? 'bg-red-500/20 text-red-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {group.match_type} ({group.count})
                  </span>
                </div>

                <div className="divide-y divide-slate-800/70">
                  {group.bookmarks.map((bm) => (
                    <div key={bm.id} className="p-3 flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {bm.title || getDomain(bm.url)}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">{bm.url}</div>
                          <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <FolderIcon className="w-3 h-3 text-indigo-400" />
                              {group.folder_paths[bm.id] || 'Uncategorized'}
                            </span>
                            <span>· {bm.visit_count} visits</span>
                            {bm.tags.map((t) => (
                              <span
                                key={t.id}
                                className="px-1.5 py-0.5 rounded text-[10px]"
                                style={{ backgroundColor: `${t.color}22`, color: '#e2e8f0' }}
                              >
                                #{t.name}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyGroup === group.normalized_url}
                          onClick={() => handleKeep(group, bm.id)}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white text-xs font-medium flex items-center gap-1 transition"
                        >
                          <GitMerge className="w-3.5 h-3.5" /> Keep This
                        </button>
                        <button
                          type="button"
                          disabled={busyGroup === group.normalized_url}
                          onClick={() => handleDeleteSingle(bm.id, group.normalized_url)}
                          title="Delete this copy"
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/15"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
