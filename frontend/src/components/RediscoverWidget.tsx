import React, { useMemo, useState } from 'react';
import { Compass, ExternalLink, Shuffle } from 'lucide-react';
import { getDomain } from '../api';
import { Bookmark } from '../types';
import { Favicon } from './Favicon';

interface RediscoverWidgetProps {
  bookmarks: Bookmark[];
  onVisit: (bm: Bookmark) => void;
}

export const RediscoverWidget: React.FC<RediscoverWidgetProps> = ({ bookmarks, onVisit }) => {
  const [seed, setSeed] = useState(0);

  const picks = useMemo(() => {
    const unvisited = bookmarks.filter((b) => b.visit_count === 0);
    if (unvisited.length === 0) return [];
    // Deterministic shuffle per seed
    const copy = [...unvisited];
    let s = (seed + 1) * 9301 + 49297;
    for (let i = copy.length - 1; i > 0; i--) {
      s = (s * 9301 + 49297) % 233280;
      const j = s % (i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy.slice(0, 3);
  }, [bookmarks, seed]);

  if (picks.length === 0) return null;

  return (
    <section className="mb-6">
      <div className="flex items-center justify-between mb-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Compass className="w-3.5 h-3.5 text-emerald-400" />
          Rediscover Unvisited Bookmarks
        </h2>
        <button
          type="button"
          onClick={() => setSeed((x) => x + 1)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900 hover:bg-slate-800 text-[11px] text-slate-300 transition"
        >
          <Shuffle className="w-3 h-3 text-emerald-400" /> Shuffle
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {picks.map((bm) => (
          <button
            key={bm.id}
            type="button"
            onClick={() => onVisit(bm)}
            className="group flex items-center gap-3 p-3 rounded-xl border border-emerald-500/20 bg-emerald-500/5 hover:bg-emerald-500/10 hover:border-emerald-500/40 transition text-left"
          >
            <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="md" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-100 truncate">
                {bm.title || getDomain(bm.url)}
              </div>
              <div className="text-[11px] text-slate-400 truncate">{getDomain(bm.url)}</div>
            </div>
            <ExternalLink className="w-3.5 h-3.5 text-emerald-400 opacity-60 group-hover:opacity-100 shrink-0" />
          </button>
        ))}
      </div>
    </section>
  );
};
