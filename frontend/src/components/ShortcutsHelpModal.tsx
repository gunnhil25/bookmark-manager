import React from 'react';
import { Keyboard, X } from 'lucide-react';
import { KeyboardShortcuts } from '../types';
import { SHORTCUT_LABELS, formatShortcut } from '../utils/shortcuts';

interface ShortcutsHelpModalProps {
  open: boolean;
  shortcuts: KeyboardShortcuts;
  onClose: () => void;
  onCustomize: () => void;
}

export const ShortcutsHelpModal: React.FC<ShortcutsHelpModalProps> = ({
  open,
  shortcuts,
  onClose,
  onCustomize,
}) => {
  if (!open) return null;

  return (
    <div onClick={onClose} className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-100">Keyboard Shortcuts</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[65vh] overflow-y-auto">
          {Object.entries(SHORTCUT_LABELS).map(([key, label]) => (
            <div
              key={key}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-950/60 border border-slate-800/80"
            >
              <span className="text-xs text-slate-300">{label}</span>
              <kbd className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-[11px] font-mono text-indigo-300">
                {formatShortcut(shortcuts[key] || '')}
              </kbd>
            </div>
          ))}
        </div>

        <div className="px-5 py-3 border-t border-slate-800 flex items-center justify-between">
          <span className="text-xs text-slate-500">Tip: Press Ctrl+V anywhere to quick-add a copied URL</span>
          <button
            type="button"
            onClick={() => {
              onClose();
              onCustomize();
            }}
            className="text-xs font-medium text-indigo-400 hover:underline"
          >
            Customize Shortcuts →
          </button>
        </div>
      </div>
    </div>
  );
};
