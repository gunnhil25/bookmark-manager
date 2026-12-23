import React, { useState } from 'react';
import { getDomain, getFaviconSrc } from '../api';

const FALLBACK_COLORS = [
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#10b981',
  '#06b6d4',
  '#3b82f6',
];

function hashColor(text: string): string {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return FALLBACK_COLORS[Math.abs(hash) % FALLBACK_COLORS.length];
}

interface FaviconProps {
  faviconPath: string | null;
  url: string;
  title?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-4 h-4 text-[9px] rounded',
  sm: 'w-5 h-5 text-[10px] rounded',
  md: 'w-7 h-7 text-xs rounded-lg',
  lg: 'w-10 h-10 text-base rounded-xl',
  xl: 'w-12 h-12 text-lg rounded-2xl',
};

export const Favicon: React.FC<FaviconProps> = ({
  faviconPath,
  url,
  title,
  size = 'md',
  className = '',
}) => {
  const [errored, setErrored] = useState(false);
  const src = getFaviconSrc(faviconPath);
  const domain = getDomain(url);
  const letter = (title?.trim()?.[0] || domain?.[0] || '?').toUpperCase();
  const bg = hashColor(domain || url);

  if (src && !errored) {
    return (
      <div
        className={`shrink-0 flex items-center justify-center overflow-hidden bg-slate-800/80 dark:bg-slate-800/80 border border-slate-700/50 ${SIZE_MAP[size]} ${className}`}
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setErrored(true)}
          className="w-full h-full object-contain p-0.5"
        />
      </div>
    );
  }

  return (
    <div
      style={{ backgroundColor: `${bg}22`, borderColor: `${bg}55`, color: bg }}
      className={`shrink-0 flex items-center justify-center font-bold border select-none ${SIZE_MAP[size]} ${className}`}
      title={domain}
    >
      {letter}
    </div>
  );
};
