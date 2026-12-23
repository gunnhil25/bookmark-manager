import React, { useState } from 'react';
import { CheckSquare, FolderInput, Rocket, Tag as TagIcon, Trash2, X } from 'lucide-react';
import { Folder, Tag, Workspace } from '../types';

interface BulkActionBarProps {
  selectedCount: number;
  totalVisible: number;
  folders: Folder[];
  tags: Tag[];
  workspaces: Workspace[];
  onSelectAllVisible: () => void;
  onClear: () => void;
  onMoveToFolder: (folderId: number | null) => Promise<void>;
  onAddTag: (tagId: number) => Promise<void>;
  onAddToWorkspace: (workspaceId: number) => Promise<void>;
  onDeleteSelected: () => Promise<void>;
}

export const BulkActionBar: React.FC<BulkActionBarProps> = ({
  selectedCount,
  totalVisible,
  folders,
  tags,
  workspaces,
  onSelectAllVisible,
  onClear,
  onMoveToFolder,
  onAddTag,
  onAddToWorkspace,
  onDeleteSelected,
}) => {
  const [targetFolder, setTargetFolder] = useState<string>('');
  const [targetTag, setTargetTag] = useState<string>('');
  const [targetWs, setTargetWs] = useState<string>('');
  const [busy, setBusy] = useState(false);

  if (selectedCount === 0) return null;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[95vw] rounded-2xl border border-indigo-500/50 bg-slate-900/95 backdrop-blur-md shadow-2xl px-4 py-2.5 flex flex-wrap items-center gap-2.5 text-xs">
      <div className="flex items-center gap-2 pr-2 border-r border-slate-700">
        <CheckSquare className="w-4 h-4 text-indigo-400" />
        <span className="font-semibold text-slate-100">{selectedCount} selected</span>
        {selectedCount < totalVisible && (
          <button
            type="button"
            onClick={onSelectAllVisible}
            className="text-indigo-400 hover:underline text-[11px]"
          >
            Select all ({totalVisible})
          </button>
        )}
      </div>

      {/* Move to Folder */}
      <div className="flex items-center gap-1">
        <FolderInput className="w-3.5 h-3.5 text-slate-400" />
        <select
          value={targetFolder}
          onChange={(e) => {
            const v = e.target.value;
            setTargetFolder('');
            if (v === '') return;
            run(() => onMoveToFolder(v === '__none__' ? null : Number(v)));
          }}
          disabled={busy}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
        >
          <option value="">Move to folder...</option>
          <option value="__none__">Uncategorized</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </div>

      {/* Add Tag */}
      {tags.length > 0 && (
        <div className="flex items-center gap-1">
          <TagIcon className="w-3.5 h-3.5 text-slate-400" />
          <select
            value={targetTag}
            onChange={(e) => {
              const v = e.target.value;
              setTargetTag('');
              if (!v) return;
              run(() => onAddTag(Number(v)));
            }}
            disabled={busy}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
          >
            <option value="">Add tag...</option>
            {tags.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Add to Workspace */}
      {workspaces.length > 0 && (
        <div className="flex items-center gap-1">
          <Rocket className="w-3.5 h-3.5 text-slate-400" />
          <select
            value={targetWs}
            onChange={(e) => {
              const v = e.target.value;
              setTargetWs('');
              if (!v) return;
              run(() => onAddToWorkspace(Number(v)));
            }}
            disabled={busy}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200"
          >
            <option value="">Add to workspace...</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Delete */}
      <button
        type="button"
        disabled={busy}
        onClick={() => run(onDeleteSelected)}
        className="px-2.5 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white font-medium inline-flex items-center gap-1 transition"
      >
        <Trash2 className="w-3.5 h-3.5" /> Delete
      </button>

      <button
        type="button"
        onClick={onClear}
        title="Exit selection"
        className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};
