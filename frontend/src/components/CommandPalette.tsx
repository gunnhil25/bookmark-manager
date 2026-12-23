import React, { useMemo, useState } from 'react';
import { Play, Search, X } from 'lucide-react';
import { getDomain } from '../api';
import { Bookmark, Workspace } from '../types';
import { Favicon } from './Favicon';

interface CommandPaletteProps {
  open: boolean;
  bookmarks: Bookmark[];
  workspaces: Workspace[];
  onClose: () => void;
  onVisitBookmark: (bm: Bookmark) => void;
  onLaunchWorkspace: (ws: Workspace) => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  bookmarks,
  workspaces,
  onClose,
  onVisitBookmark,
  onLaunchWorkspace,
}) => {
  const [query, setQuery] = useState('');

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchedWs = workspaces
      .filter((w) => !q || w.name.toLowerCase().includes(q) || w.description.toLowerCase().includes(q))
      .slice(0, 4);
    const matchedBm = bookmarks
      .filter(
        (b) =>
          !q ||
          b.title.toLowerCase().includes(q) ||
          b.url.toLowerCase().includes(q) ||
          b.tags.some((t) => t.name.toLowerCase().includes(q))
      )
      .slice(0, 12);
    return { matchedWs, matchedBm };
  }, [query, bookmarks, workspaces]);

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] bg-black/65 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-800">
          <Search className="w-4 h-4 text-indigo-400 shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to bookmark, tag, or launch a workspace..."
            className="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 focus:outline-none"
          />
          <button type="button" onClick={onClose} className="text-slate-500 hover:text-slate-200">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto p-2 space-y-2">
          {results.matchedWs.length > 0 && (
            <div>
              <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Workspaces
              </div>
              {results.matchedWs.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    onLaunchWorkspace(ws);
                    onClose();
                  }}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-xl hover:bg-slate-800 text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ws.color }} />
                    <span className="text-xs font-semibold text-slate-100">{ws.name}</span>
                    <span className="text-[11px] text-slate-500">{ws.bookmarks.length} URLs</span>
                  </div>
                  <span className="text-[11px] text-indigo-400 flex items-center gap-1">
                    <Play className="w-3 h-3 fill-current" /> Launch
                  </span>
                </button>
              ))}
            </div>
          )}

          <div>
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Bookmarks
            </div>
            {results.matchedBm.map((bm) => (
              <button
                key={bm.id}
                type="button"
                onClick={() => {
                  onVisitBookmark(bm);
                  onClose();
                }}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-slate-800 text-left"
              >
                <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="sm" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-100 truncate">
                    {bm.title || getDomain(bm.url)}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{bm.url}</div>
                </div>
                <div className="flex gap-1">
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
              </button>
            ))}
            {results.matchedBm.length === 0 && results.matchedWs.length === 0 && (
              <div className="py-8 text-center text-xs text-slate-500">No matches found</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
