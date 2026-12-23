import React, { useEffect, useState } from 'react';
import { Check, Loader2, Sparkles, X } from 'lucide-react';
import { api, getDomain } from '../api';
import { BatchAutoTagProposal } from '../types';
import { Favicon } from './Favicon';

interface AutoTagModalProps {
  open: boolean;
  onClose: () => void;
  onApplied: () => void;
  onToast: (msg: string) => void;
}

export const AutoTagModal: React.FC<AutoTagModalProps> = ({
  open,
  onClose,
  onApplied,
  onToast,
}) => {
  const [untaggedOnly, setUntaggedOnly] = useState(true);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [proposals, setProposals] = useState<BatchAutoTagProposal[]>([]);
  const [totalScanned, setTotalScanned] = useState(0);

  // Map: bookmark_id -> Set of approved tag names
  const [approved, setApproved] = useState<Record<number, string[]>>({});

  const runPreview = async (onlyUntagged: boolean) => {
    setLoading(true);
    try {
      const res = await api.batchAutoSuggestTags(onlyUntagged);
      setProposals(res.proposals);
      setTotalScanned(res.total_scanned);
      const initial: Record<number, string[]> = {};
      for (const p of res.proposals) {
        initial[p.bookmark_id] = p.suggested_tags.map((t) => t.name);
      }
      setApproved(initial);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      runPreview(untaggedOnly);
    }
  }, [open, untaggedOnly]);

  if (!open) return null;

  const toggleTag = (bmId: number, tagName: string) => {
    setApproved((prev) => {
      const cur = prev[bmId] || [];
      const next = cur.includes(tagName) ? cur.filter((x) => x !== tagName) : [...cur, tagName];
      return { ...prev, [bmId]: next };
    });
  };

  const selectAll = () => {
    const next: Record<number, string[]> = {};
    for (const p of proposals) {
      next[p.bookmark_id] = p.suggested_tags.map((t) => t.name);
    }
    setApproved(next);
  };

  const deselectAll = () => {
    setApproved({});
  };

  const totalApprovedLinks = Object.values(approved).reduce((sum, arr) => sum + arr.length, 0);

  const handleApply = async () => {
    const items = proposals
      .map((p) => {
        const chosenNames = new Set(approved[p.bookmark_id] || []);
        const tags = p.suggested_tags
          .filter((t) => chosenNames.has(t.name))
          .map((t) => ({ name: t.name, color: t.color }));
        return { bookmark_id: p.bookmark_id, tags };
      })
      .filter((item) => item.tags.length > 0);

    if (items.length === 0) return;
    setApplying(true);
    try {
      const res = await api.batchApplyTags(items);
      onApplied();
      onToast(`Applied ${res.applied_links} approved tag(s) (${res.created_tags} new tags created)`);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-100">Auto-Tag Review</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 py-2.5 bg-slate-950/60 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={untaggedOnly}
              onChange={(e) => setUntaggedOnly(e.target.checked)}
              className="rounded border-slate-700 bg-slate-900 text-indigo-500"
            />
            Only scan untagged bookmarks
          </label>
          <div className="flex items-center gap-2">
            <span className="text-slate-500">
              {proposals.length} matches from {totalScanned} bookmarks
            </span>
            <button type="button" onClick={selectAll} className="text-indigo-400 hover:underline">
              Select all
            </button>
            <span className="text-slate-600">·</span>
            <button type="button" onClick={deselectAll} className="text-slate-400 hover:underline">
              Clear
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-2.5">
          {loading ? (
            <div className="py-14 flex flex-col items-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
              Analyzing bookmarks for tag suggestions...
            </div>
          ) : proposals.length === 0 ? (
            <div className="py-14 text-center text-xs text-slate-400">
              No new tag suggestions found. Try unchecking "Only scan untagged bookmarks".
            </div>
          ) : (
            proposals.map((p) => {
              const selected = approved[p.bookmark_id] || [];
              return (
                <div
                  key={p.bookmark_id}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 flex flex-col gap-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Favicon faviconPath={p.favicon_path} url={p.url} title={p.title} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-slate-100 truncate">
                        {p.title || getDomain(p.url)}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">{p.url}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pl-9">
                    <span className="text-[10px] uppercase tracking-wider text-slate-500 mr-1">
                      Click to approve/reject:
                    </span>
                    {p.suggested_tags.map((st) => {
                      const isOn = selected.includes(st.name);
                      return (
                        <button
                          key={st.name}
                          type="button"
                          onClick={() => toggleTag(p.bookmark_id, st.name)}
                          title={st.reason}
                          style={{
                            backgroundColor: isOn ? `${st.color}33` : 'rgba(15,23,42,0.7)',
                            borderColor: isOn ? st.color : 'rgba(51,65,85,0.7)',
                          }}
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs border transition ${
                            isOn ? 'text-white' : 'text-slate-500 line-through opacity-60'
                          }`}
                        >
                          {isOn && <Check className="w-3 h-3" />}
                          {st.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
          <span className="text-xs text-slate-400">
            <strong className="text-slate-200">{totalApprovedLinks}</strong> tag assignment(s) approved
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="px-3.5 py-1.5 rounded-xl text-xs text-slate-400 hover:bg-slate-800">
              Cancel
            </button>
            <button
              type="button"
              disabled={applying || totalApprovedLinks === 0}
              onClick={handleApply}
              className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
            >
              {applying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Apply {totalApprovedLinks} Approved Tags
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
