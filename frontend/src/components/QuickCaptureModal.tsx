import React, { useEffect, useRef, useState } from 'react';
import { BookmarkPlus, Check, ClipboardPaste, Copy, Download, X, Zap } from 'lucide-react';

interface QuickCaptureModalProps {
  open: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const QuickCaptureModal: React.FC<QuickCaptureModalProps> = ({
  open,
  onClose,
  onToast,
}) => {
  const bookmarkletRef = useRef<HTMLAnchorElement>(null);
  const [copied, setCopied] = useState(false);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const bookmarkletCode = `javascript:(function(){var u=encodeURIComponent(location.href),t=encodeURIComponent(document.title);window.open('${origin}/?quickadd=1&url='+u+'&title='+t,'bm_quickadd','width=620,height=720');})();`;

  // Set javascript: href via DOM ref so React's JSX sanitizer does not rewrite it to about:blank#blocked
  useEffect(() => {
    if (open && bookmarkletRef.current) {
      bookmarkletRef.current.setAttribute('href', bookmarkletCode);
    }
  }, [open, bookmarkletCode]);

  if (!open) return null;

  const handleCopyBookmarklet = async () => {
    try {
      await navigator.clipboard.writeText(bookmarkletCode);
      setCopied(true);
      onToast('Bookmarklet code copied! Paste it into a new bookmark URL.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      onToast('Could not copy automatically — please drag the button to your bookmarks bar.');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-400" />
            <h2 className="text-base font-semibold text-slate-100">Quick Capture (No Copy-Paste)</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {/* Option 1: Bookmarklet */}
          <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 space-y-2.5">
            <h3 className="text-sm font-semibold text-indigo-200 flex items-center gap-1.5">
              <BookmarkPlus className="w-4 h-4" /> Option 1: One-Click Bookmarklet (Zero Install)
            </h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              Drag the button below directly onto your Chrome, Edge, or Firefox bookmarks bar. Clicking it on any
              website opens the pre-filled Quick-Add popup with auto-suggested tags — no copy-pasting needed.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-2">
              <a
                ref={bookmarkletRef}
                draggable
                onClick={(e) => {
                  e.preventDefault();
                  onToast('Drag this button onto your browser bookmarks bar (do not click it here)!');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 cursor-grab active:cursor-grabbing"
              >
                <BookmarkPlus className="w-3.5 h-3.5" /> Save to Bookmark Manager
              </a>
              <button
                type="button"
                onClick={handleCopyBookmarklet}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 transition"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied!' : 'Copy Code'}
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Manual fallback: Right-click your bookmarks bar → <strong>Add page</strong> → paste the copied code into
              the <strong>URL</strong> field.
            </p>
          </div>

          {/* Option 2: Browser Extension */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
              <Download className="w-4 h-4 text-emerald-400" /> Option 2: Browser Extension (Chrome / Edge / Firefox)
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Download our pre-configured Manifest V3 extension (already pointed at{' '}
              <code className="text-slate-200">{origin}</code>). Press{' '}
              <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">Alt+B</kbd> or click the toolbar icon
              on any webpage to save in one click.
            </p>
            <div className="pt-1">
              <a
                href={`/api/v1/extension/download?base_url=${encodeURIComponent(origin)}`}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
              >
                <Download className="w-3.5 h-3.5" /> Download Extension (.zip)
              </a>
            </div>
          </div>

          {/* Option 3: Global Paste */}
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
              <ClipboardPaste className="w-4 h-4 text-sky-400" /> Option 3: Instant Paste Anywhere
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">Ctrl+V</kbd> anywhere on the
              dashboard with a URL in your clipboard to immediately open the Quick-Add popup with title, favicon, and
              suggested tags auto-filled.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
