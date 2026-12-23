import React, { useMemo, useState } from 'react';
import { Check, Pencil, Play, Plus, Rocket, Search, Trash2, X } from 'lucide-react';
import { api, getDomain } from '../api';
import { Bookmark, Workspace } from '../types';
import { Favicon } from './Favicon';

const WS_COLORS = ['#8b5cf6', '#6366f1', '#0ea5e9', '#10b981', '#f97316', '#ec4899', '#ef4444'];

interface WorkspaceModalProps {
  open: boolean;
  workspaces: Workspace[];
  bookmarks: Bookmark[];
  onClose: () => void;
  onChanged: () => void;
  onLaunch: (ws: Workspace) => void;
}

export const WorkspaceModal: React.FC<WorkspaceModalProps> = ({
  open,
  workspaces,
  bookmarks,
  onClose,
  onChanged,
  onLaunch,
}) => {
  const [editing, setEditing] = useState<Workspace | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#8b5cf6');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);

  const filteredBookmarks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bookmarks;
    return bookmarks.filter(
      (b) =>
        b.title.toLowerCase().includes(q) ||
        b.url.toLowerCase().includes(q) ||
        b.tags.some((t) => t.name.toLowerCase().includes(q))
    );
  }, [bookmarks, search]);

  if (!open) return null;

  const startCreate = () => {
    setEditing(null);
    setCreating(true);
    setName('');
    setDescription('');
    setColor('#8b5cf6');
    setSelectedIds([]);
    setSearch('');
  };

  const startEdit = (ws: Workspace) => {
    setEditing(ws);
    setCreating(true);
    setName(ws.name);
    setDescription(ws.description);
    setColor(ws.color);
    setSelectedIds(ws.bookmarks.map((b) => b.id));
    setSearch('');
  };

  const toggleBm = (id: number) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    try {
      if (editing) {
        await api.updateWorkspace(editing.id, {
          name: name.trim(),
          description: description.trim(),
          color,
          bookmark_ids: selectedIds,
        });
      } else {
        await api.createWorkspace({
          name: name.trim(),
          description: description.trim(),
          color,
          bookmark_ids: selectedIds,
        });
      }
      setCreating(false);
      setEditing(null);
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (ws: Workspace) => {
    if (!confirm(`Delete workspace "${ws.name}"?`)) return;
    await api.deleteWorkspace(ws.id);
    onChanged();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Rocket className="w-4 h-4 text-violet-400" />
            <h2 className="text-base font-semibold text-slate-100">Workspace Launchers</h2>
          </div>
          <div className="flex items-center gap-2">
            {!creating && (
              <button
                type="button"
                onClick={startCreate}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> New Workspace
              </button>
            )}
            <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1">
          {creating ? (
            <form onSubmit={handleSave} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Workspace Name</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    placeholder="e.g. Coding, Morning News, Homelab"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1">Description</label>
                  <input
                    type="text"
                    placeholder="Opens GitHub + Gemini + StackOverflow"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-400">Accent:</span>
                {WS_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    style={{ backgroundColor: c }}
                    className={`w-5 h-5 rounded-full ${color === c ? 'ring-2 ring-white scale-110' : 'opacity-70'}`}
                  />
                ))}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-medium text-slate-400">
                    Select Bookmarks to Launch ({selectedIds.length} selected)
                  </label>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      placeholder="Filter bookmarks..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="pl-8 pr-2.5 py-1 rounded-lg border border-slate-700 bg-slate-950 text-xs text-slate-200 focus:outline-none"
                    />
                  </div>
                </div>
                <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-800 divide-y divide-slate-800/70 bg-slate-950/60">
                  {filteredBookmarks.map((bm) => {
                    const checked = selectedIds.includes(bm.id);
                    return (
                      <button
                        key={bm.id}
                        type="button"
                        onClick={() => toggleBm(bm.id)}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 text-left transition ${
                          checked ? 'bg-indigo-500/15' : 'hover:bg-slate-800/50'
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded flex items-center justify-center border ${
                            checked ? 'bg-indigo-600 border-indigo-500 text-white' : 'border-slate-600'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </div>
                        <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xs" />
                        <span className="text-xs font-medium text-slate-200 truncate flex-1">
                          {bm.title || getDomain(bm.url)}
                        </span>
                        <span className="text-[11px] text-slate-500 truncate max-w-[180px]">
                          {getDomain(bm.url)}
                        </span>
                      </button>
                    );
                  })}
                  {filteredBookmarks.length === 0 && (
                    <div className="p-6 text-center text-xs text-slate-500">No bookmarks found</div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreating(false);
                    setEditing(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs text-slate-400 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
                >
                  {editing ? 'Save Workspace' : 'Create Workspace'}
                </button>
              </div>
            </form>
          ) : workspaces.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <Rocket className="w-10 h-10 text-violet-400/60 mx-auto" />
              <p className="text-sm text-slate-300">No workspace launchers yet</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Group related bookmarks (like GitHub + Gemini + StackOverflow for Coding) and launch them all in one click.
              </p>
              <button
                type="button"
                onClick={startCreate}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white"
              >
                Create First Workspace
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {workspaces.map((ws) => (
                <div
                  key={ws.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: ws.color }} />
                      <div>
                        <h3 className="text-sm font-semibold text-slate-100">{ws.name}</h3>
                        {ws.description && <p className="text-xs text-slate-400">{ws.description}</p>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLaunch(ws)}
                        disabled={ws.bookmarks.length === 0}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-40"
                      >
                        <Play className="w-3 h-3 fill-current" /> Launch ({ws.bookmarks.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(ws)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(ws)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/15"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  {ws.bookmarks.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {ws.bookmarks.map((bm) => (
                        <span
                          key={bm.id}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-900 border border-slate-800 text-xs text-slate-300"
                        >
                          <Favicon faviconPath={bm.favicon_path} url={bm.url} title={bm.title} size="xs" />
                          <span className="truncate max-w-[160px]">{bm.title || getDomain(bm.url)}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
