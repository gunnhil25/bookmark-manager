import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Folder as FolderIcon,
  Link2Off,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { api, getDomain } from '../api';
import { LinkCheckItem, LinkCheckStatus } from '../types';
import { Favicon } from './Favicon';

interface LinkCheckerModalProps {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  onToast: (msg: string) => void;
}

export const LinkCheckerModal: React.FC<LinkCheckerModalProps> = ({
  open,
  onClose,
  onChanged,
  onToast,
}) => {
  const [scan, setScan] = useState<LinkCheckStatus>({
    status: 'idle',
    checked: 0,
    total: 0,
    results: [],
  });
  const [filterCat, setFilterCat] = useState<'all' | 'dead' | 'error' | 'redirect'>('all');
  const [selectedToDelete, setSelectedToDelete] = useState<number[]>([]);
  const [dismissedIds, setDismissedIds] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    const poll = async () => {
      try {
        const s = await api.getLinkCheckStatus();
        if (active) setScan(s);
      } catch {
        // ignore
      }
    };
    poll();
    const timer = setInterval(poll, 1800);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [open]);

  const visibleResults = useMemo(() => {
    const dismissed = new Set(dismissedIds);
    return scan.results.filter((r) => {
      if (dismissed.has(r.bookmark_id)) return false;
      if (filterCat !== 'all' && r.category !== filterCat) return false;
      return true;
    });
  }, [scan.results, dismissedIds, filterCat]);

  if (!open) return null;

  const startScan = async () => {
    setSelectedToDelete([]);
    setDismissedIds([]);
    const s = await api.startLinkCheck();
    setScan(s);
  };

  const toggleSelect = (bid: number) => {
    setSelectedToDelete((prev) =>
      prev.includes(bid) ? prev.filter((x) => x !== bid) : [...prev, bid]
    );
  };

  const handleUpdateRedirect = async (item: LinkCheckItem) => {
    if (!item.final_url) return;
    setBusy(true);
    try {
      await api.updateBookmark(item.bookmark_id, { url: item.final_url });
      setDismissedIds((prev) => [...prev, item.bookmark_id]);
      onChanged();
      onToast('Updated bookmark to redirected URL');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSelected = async () => {
    if (selectedToDelete.length === 0) return;
    if (
      !confirm(
        `Permanently delete ${selectedToDelete.length} reviewed bookmark(s)? This cannot be undone.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.bulkDeleteBookmarks(selectedToDelete);
      setSelectedToDelete([]);
      const s = await api.getLinkCheckStatus();
      setScan(s);
      onChanged();
      onToast(`Deleted ${selectedToDelete.length} dead bookmark(s)`);
    } finally {
      setBusy(false);
    }
  };

  const pct = scan.total > 0 ? Math.round((scan.checked / scan.total) * 100) : 0;
  const deadCount = scan.results.filter((r) => r.category === 'dead' && !dismissedIds.includes(r.bookmark_id)).length;
  const errorCount = scan.results.filter((r) => r.category === 'error' && !dismissedIds.includes(r.bookmark_id)).length;
  const redirectCount = scan.results.filter((r) => r.category === 'redirect' && !dismissedIds.includes(r.bookmark_id)).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-4xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Link2Off className="w-4 h-4 text-rose-400" />
            <h2 className="text-base font-semibold text-slate-100">Dead Link & Redirect Checker</h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={scan.status === 'running'}
              onClick={startScan}
              className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-50"
            >
              {scan.status === 'running' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              {scan.status === 'running' ? `Scanning (${scan.checked}/${scan.total})...` : 'Start Scan'}
            </button>
            <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        {scan.status === 'running' && (
          <div className="px-5 py-3 bg-slate-950/70 border-b border-slate-800 space-y-1.5">
            <div className="flex justify-between text-xs text-slate-300">
              <span>Checking links in background... (you can keep browsing)</span>
              <span>{pct}%</span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-indigo-500 transition-all duration-300"
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}

        {/* Filter Bar */}
        {scan.status !== 'idle' && (
          <div className="px-5 py-2.5 bg-slate-950/50 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All Flagged (${deadCount + errorCount + redirectCount})` },
                  { id: 'dead', label: `Dead 404/5xx (${deadCount})` },
                  { id: 'error', label: `Unreachable (${errorCount})` },
                  { id: 'redirect', label: `Redirects (${redirectCount})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilterCat(t.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                    filterCat === t.id
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-slate-500">
              Review each link manually — nothing is deleted until you check & confirm.
            </span>
          </div>
        )}

        {/* Results */}
        <div className="p-5 overflow-y-auto flex-1 space-y-2.5">
          {scan.status === 'idle' ? (
            <div className="py-14 text-center space-y-3">
              <AlertTriangle className="w-10 h-10 text-amber-400/70 mx-auto" />
              <p className="text-sm font-medium text-slate-200">Check your bookmarks for dead links or redirects</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                Scans your library in the background and flags 404/5xx pages, unreachable domains, and changed URLs so
                you can review every single one before keeping, updating, or deleting.
              </p>
              <button
                type="button"
                onClick={startScan}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
              >
                Scan All Bookmarks
              </button>
            </div>
          ) : visibleResults.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-400 mx-auto" />
              <p className="text-sm font-medium text-slate-200">
                {scan.status === 'running' ? 'No issues found so far...' : 'No flagged links in this category!'}
              </p>
            </div>
          ) : (
            visibleResults.map((item) => {
              const checked = selectedToDelete.includes(item.bookmark_id);
              return (
                <div
                  key={item.bookmark_id}
                  className={`rounded-xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition ${
                    checked
                      ? 'border-rose-500/50 bg-rose-500/10'
                      : 'border-slate-800 bg-slate-950/60'
                  }`}
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(item.bookmark_id)}
                      title="Mark for deletion"
                      className="mt-1 rounded border-slate-600 bg-slate-900 text-rose-500 focus:ring-rose-500"
                    />
                    <Favicon faviconPath={item.favicon_path} url={item.url} title={item.title} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-slate-100 truncate">
                          {item.title || getDomain(item.url)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${
                            item.category === 'dead'
                              ? 'bg-rose-500/20 text-rose-300'
                              : item.category === 'error'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-sky-500/20 text-sky-300'
                          }`}
                        >
                          {item.error_message}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">{item.url}</div>
                      {item.category === 'redirect' && item.final_url && (
                        <div className="text-[11px] text-sky-300 truncate mt-0.5 flex items-center gap-1">
                          <ArrowRight className="w-3 h-3 shrink-0" /> {item.final_url}
                        </div>
                      )}
                      <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
                        <FolderIcon className="w-3 h-3" /> {item.folder_path}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open in new tab to verify manually"
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 inline-flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" /> Verify
                    </a>
                    {item.category === 'redirect' && item.final_url && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleUpdateRedirect(item)}
                        className="px-2.5 py-1.5 rounded-lg bg-sky-600/20 hover:bg-sky-600 text-sky-300 hover:text-white text-xs font-medium transition"
                      >
                        Update URL
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setDismissedIds((prev) => [...prev, item.bookmark_id]);
                        setSelectedToDelete((prev) => prev.filter((x) => x !== item.bookmark_id));
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800/60 hover:bg-slate-800 text-xs text-slate-400 hover:text-slate-200"
                    >
                      Keep
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Review Bar */}
        {selectedToDelete.length > 0 && (
          <div className="px-5 py-3 border-t border-slate-800 bg-slate-950 flex items-center justify-between">
            <span className="text-xs text-slate-300">
              <strong className="text-rose-400">{selectedToDelete.length}</strong> bookmark(s) marked for deletion
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedToDelete([])}
                className="px-3 py-1.5 rounded-xl text-xs text-slate-400 hover:bg-slate-800"
              >
                Uncheck All
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleDeleteSelected}
                className="px-4 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-xs font-semibold text-white flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" /> Delete {selectedToDelete.length} Reviewed
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
