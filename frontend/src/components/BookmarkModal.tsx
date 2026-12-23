import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Plus, Sparkles, Wand2, X } from 'lucide-react';
import { api } from '../api';
import { Bookmark, Folder, SuggestedTag, Tag } from '../types';
import { Favicon } from './Favicon';

const TAG_PRESET_COLORS = [
  '#6366f1',
  '#8b5cf6',
  '#ec4899',
  '#ef4444',
  '#f97316',
  '#eab308',
  '#10b981',
  '#14b8a6',
  '#0ea5e9',
  '#3b82f6',
  '#64748b',
];

interface BookmarkModalProps {
  open: boolean;
  editing: Bookmark | null;
  initialUrl?: string;
  initialTitle?: string;
  defaultFolderId?: number | null;
  folders: Folder[];
  tags: Tag[];
  onClose: () => void;
  onSaved: (bm: Bookmark) => void;
  onTagCreated: (tag: Tag) => void;
}

export const BookmarkModal: React.FC<BookmarkModalProps> = ({
  open,
  editing,
  initialUrl = '',
  initialTitle = '',
  defaultFolderId = null,
  folders,
  tags,
  onClose,
  onSaved,
  onTagCreated,
}) => {
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [selectedTagIds, setSelectedTagIds] = useState<number[]>([]);
  const [isPinned, setIsPinned] = useState(false);
  const [faviconPath, setFaviconPath] = useState<string | null>(null);
  const [faviconUrl, setFaviconUrl] = useState<string | null>(null);
  const [ogImage, setOgImage] = useState<string | null>(null);

  const [suggestedTags, setSuggestedTags] = useState<SuggestedTag[]>([]);
  const [fetchingMeta, setFetchingMeta] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Inline new tag
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState('#6366f1');

  const lastFetchedUrl = useRef('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setSuggestedTags([]);
    if (editing) {
      setUrl(editing.url);
      setTitle(editing.title);
      setDescription(editing.description);
      setNotes(editing.notes);
      setFolderId(editing.folder_id != null ? String(editing.folder_id) : '');
      setSelectedTagIds(editing.tags.map((t) => t.id));
      setIsPinned(editing.is_pinned);
      setFaviconPath(editing.favicon_path);
      setFaviconUrl(editing.favicon_url);
      setOgImage(editing.og_image);
      lastFetchedUrl.current = editing.url;
    } else {
      setUrl(initialUrl);
      setTitle(initialTitle);
      setDescription('');
      setNotes('');
      setFolderId(defaultFolderId != null ? String(defaultFolderId) : '');
      setSelectedTagIds([]);
      setIsPinned(false);
      setFaviconPath(null);
      setFaviconUrl(null);
      setOgImage(null);
      lastFetchedUrl.current = '';
      if (initialUrl) {
        triggerFetchMeta(initialUrl, !initialTitle);
      }
    }
  }, [open, editing, initialUrl, initialTitle, defaultFolderId]);

  const triggerFetchMeta = async (targetUrl: string, overwriteTitle = false) => {
    const trimmed = targetUrl.trim();
    if (!trimmed || trimmed.length < 4) return;
    setFetchingMeta(true);
    try {
      const meta = await api.fetchMetadata(trimmed);
      lastFetchedUrl.current = trimmed;
      if ((overwriteTitle || !title.trim()) && meta.title) setTitle(meta.title);
      if (!description.trim() && meta.description) setDescription(meta.description);
      if (meta.favicon_path) setFaviconPath(meta.favicon_path);
      if (meta.favicon_url) setFaviconUrl(meta.favicon_url);
      if (meta.og_image) setOgImage(meta.og_image);
      setSuggestedTags(meta.suggested_tags || []);
    } catch {
      // Ignore metadata failures gracefully
    } finally {
      setFetchingMeta(false);
    }
  };

  // Auto-fetch metadata when user pastes/types a valid URL
  useEffect(() => {
    if (!open || editing) return;
    const trimmed = url.trim();
    if (!trimmed || trimmed === lastFetchedUrl.current) return;
    if (!/\.[a-z]{2,}/i.test(trimmed)) return;
    const timer = setTimeout(() => {
      triggerFetchMeta(trimmed);
    }, 650);
    return () => clearTimeout(timer);
  }, [url, open, editing]);

  if (!open) return null;

  const toggleTag = (id: number) => {
    setSelectedTagIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const applySuggestedTag = async (st: SuggestedTag) => {
    if (st.existing_id) {
      if (!selectedTagIds.includes(st.existing_id)) {
        setSelectedTagIds((prev) => [...prev, st.existing_id!]);
      }
      return;
    }
    const existing = tags.find((t) => t.name.toLowerCase() === st.name.toLowerCase());
    if (existing) {
      if (!selectedTagIds.includes(existing.id)) {
        setSelectedTagIds((prev) => [...prev, existing.id]);
      }
      return;
    }
    try {
      const created = await api.createTag({ name: st.name, color: st.color });
      onTagCreated(created);
      setSelectedTagIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
    } catch {
      // ignore
    }
  };

  const handleQuickCreateTag = async () => {
    const clean = newTagName.trim();
    if (!clean) return;
    try {
      const created = await api.createTag({ name: clean, color: newTagColor });
      onTagCreated(created);
      setSelectedTagIds((prev) => (prev.includes(created.id) ? prev : [...prev, created.id]));
      setNewTagName('');
    } catch {
      // ignore
    }
  };

  // Build indented folder options
  const buildFolderOptions = () => {
    const byParent: Record<string, Folder[]> = {};
    for (const f of folders) {
      const k = f.parent_id == null ? 'root' : String(f.parent_id);
      if (!byParent[k]) byParent[k] = [];
      byParent[k].push(f);
    }
    const opts: { id: number; label: string }[] = [];
    const walk = (parentKey: string, depth: number) => {
      for (const f of byParent[parentKey] || []) {
        opts.push({ id: f.id, label: `${'— '.repeat(depth)}${f.name}` });
        walk(String(f.id), depth + 1);
      }
    };
    walk('root', 0);
    return opts;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!url.trim()) {
      setError('Please enter a URL');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const parsedFolderId = folderId ? Number(folderId) : null;
      let saved: Bookmark;
      if (editing) {
        saved = await api.updateBookmark(editing.id, {
          url: url.trim(),
          title: title.trim(),
          description: description.trim(),
          notes: notes.trim(),
          folder_id: parsedFolderId,
          clear_folder: parsedFolderId === null,
          tag_ids: selectedTagIds,
          is_pinned: isPinned,
        });
      } else {
        saved = await api.createBookmark({
          url: url.trim(),
          title: title.trim(),
          description: description.trim(),
          notes: notes.trim(),
          folder_id: parsedFolderId,
          tag_ids: selectedTagIds,
          favicon_path: faviconPath,
          favicon_url: faviconUrl,
          og_image: ogImage,
          is_pinned: isPinned,
          fetch_metadata: !faviconPath,
        });
      }
      onSaved(saved);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save bookmark');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {url ? (
              <Favicon faviconPath={faviconPath} url={url} title={title} size="sm" />
            ) : null}
            <h2 className="text-base font-semibold text-slate-100">
              {editing ? 'Edit Bookmark' : 'Add New Bookmark'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {error && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          )}

          {/* URL */}
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">URL *</label>
            <div className="flex gap-2">
              <input
                type="text"
                autoFocus
                placeholder="https://github.com/..."
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => triggerFetchMeta(url, true)}
                disabled={fetchingMeta || !url.trim()}
                title="Fetch page title, favicon & auto-suggest tags"
                className="px-3 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5 disabled:opacity-50"
              >
                {fetchingMeta ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5 text-indigo-400" />
                )}
                Auto-fill
              </button>
            </div>
          </div>

          {/* Name & Folder */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Name <span className="text-slate-500">(optional)</span>
              </label>
              <input
                type="text"
                placeholder="Leave blank to use favicon + domain"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Save Location</label>
              <select
                value={folderId}
                onChange={(e) => setFolderId(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-indigo-500 focus:outline-none"
              >
                <option value="">Uncategorized</option>
                {buildFolderOptions().map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Auto-Suggested Tags */}
          {suggestedTags.length > 0 && (
            <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-3">
              <div className="flex items-center gap-1.5 text-xs font-medium text-indigo-300 mb-2">
                <Sparkles className="w-3.5 h-3.5" />
                Auto-suggested tags (click to apply)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {suggestedTags.map((st) => (
                  <button
                    key={st.name}
                    type="button"
                    onClick={() => applySuggestedTag(st)}
                    title={st.reason}
                    style={{ borderColor: `${st.color}88`, backgroundColor: `${st.color}22` }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs text-slate-100 border hover:brightness-125 transition"
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: st.color }} />
                    + {st.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tags Picker + Inline Tag Creation */}
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Tags</label>
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {tags.map((t) => {
                const active = selectedTagIds.includes(t.id);
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleTag(t.id)}
                    style={{
                      backgroundColor: active ? `${t.color}33` : 'rgba(15, 23, 42, 0.7)',
                      borderColor: active ? t.color : 'rgba(51, 65, 85, 0.9)',
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs text-slate-200 border transition"
                  >
                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />
                    {t.name}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="color"
                value={newTagColor}
                onChange={(e) => setNewTagColor(e.target.value)}
                title="Pick custom tag color"
                className="w-8 h-8 rounded-lg border border-slate-700 bg-slate-950 cursor-pointer p-0.5"
              />
              <input
                type="text"
                placeholder="Create new tag (e.g. Cyber News)..."
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleQuickCreateTag();
                  }
                }}
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleQuickCreateTag}
                className="px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="flex gap-1.5 mt-2">
              {TAG_PRESET_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setNewTagColor(c)}
                  style={{ backgroundColor: c }}
                  className={`w-4 h-4 rounded-full transition-transform ${
                    newTagColor === c ? 'ring-2 ring-white scale-110' : 'opacity-70 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>

          {/* Description & Notes */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Description</label>
              <textarea
                rows={2}
                placeholder="Auto-fetched page summary..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">Personal Notes</label>
              <textarea
                rows={2}
                placeholder="Why did you save this?"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isPinned}
              onChange={(e) => setIsPinned(e.target.checked)}
              className="rounded border-slate-700 bg-slate-950 text-indigo-500 focus:ring-indigo-500"
            />
            Pin this bookmark to top (featured in Bento view)
          </label>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-medium text-slate-400 hover:text-white hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white flex items-center gap-1.5 disabled:opacity-60"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {editing ? 'Save Changes' : 'Save Bookmark'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
