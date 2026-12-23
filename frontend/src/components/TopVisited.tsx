import React from 'react';
import { ExternalLink, Flame, TrendingUp } from 'lucide-react';
import { getDomain } from '../api';
import { Bookmark } from '../types';
import { Favicon } from './Favicon';

interface TopVisitedProps {
  bookmarks: Bookmark[];
  count: number;
  onChangeCount: (n: number) => void;
  onVisit: (bm: Bookmark) => void;
}

export const TopVisited: React.FC<TopVisitedProps> = ({
  bookmarks,
  count,
  onChangeCount,
  onVisit,
}) => {
  const topList = [...bookmarks]
    .filter((b) => b.visit_count > 0)
    .sort((a, b) => b.visit_count - a.visit_count)
    .slice(0, count);

  if (topList.length === 0) {
    return (
      <section className="mb-6 rounded-2xl border border-slate-800/80 bg-slate-900/40 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <TrendingUp className="w-4 h-4 text-indigo-400" />
          <span>
            <strong className="text-slate-200">Top {count} Visited</strong> will appear here as you open your bookmarks.
          </span>
        </div>
        <select
          value={count}
          onChange={(e) => onChangeCount(Number(e.target.value))}
          className="bg-slate-800 border border-slate-700 rounded-lg px-2 py-1 text-xs text-slate-300"
        >
          {[4, 6, 8, 12].map((n) => (
            <option key={n} value={n}>
              Top {n}
            </option>
          ))}
        </select>
      </section>
    );
  }

  return (
    <section className="mb-6">
      <div className="flex items-center justify-between mb-2.5">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
          <Flame className="w-3.5 h-3.5 text-orange-400" />
          Top {count} Most Visited
        </h2>
        <select
          value={count}
          onChange={(e) => onChangeCount(Number(e.target.value))}
          className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-400 hover:text-slate-200"
        >
          {[4, 6, 8, 12].map((n) => (
            <option key={n} value={n}>
              Show Top {n}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {topList.map((bm) => (
          <button
            key={bm.id}
            type="button"
            onClick={() => onVisit(bm)}
            className="group relative flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-800/80 bg-slate-900/70 hover:bg-slate-800/80 hover:border-indigo-500/40 transition-all text-left"
          >
            <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="md" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-slate-100 truncate">
                {bm.title || getDomain(bm.url)}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{getDomain(bm.url)}</div>
            </div>
            <span className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-orange-500/15 text-orange-300">
              {bm.visit_count}
            </span>
            <ExternalLink className="w-3 h-3 text-slate-500 opacity-0 group-hover:opacity-100 absolute top-1.5 right-1.5 transition-opacity" />
          </button>
        ))}
      </div>
    </section>
  );
};
