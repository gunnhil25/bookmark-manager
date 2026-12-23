import React, { useState } from 'react';
import {
  BookmarkPlus,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Keyboard,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  Sliders,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api';
import { AppSettings, Tag, ViewMode } from '../types';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_LABELS,
  eventToShortcut,
  formatShortcut,
} from '../utils/shortcuts';

interface SettingsModalProps {
  open: boolean;
  initialTab?: 'general' | 'capture' | 'import' | 'shortcuts' | 'tags';
  settings: AppSettings;
  tags: Tag[];
  onClose: () => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onDataChanged: () => void;
  onToast: (msg: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'general',
  settings,
  tags,
  onClose,
  onUpdateSettings,
  onDataChanged,
  onToast,
}) => {
  const [tab, setTab] = useState<'general' | 'capture' | 'import' | 'shortcuts' | 'tags'>(initialTab);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importRootFolder, setImportRootFolder] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string>('');
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [refreshingFavicons, setRefreshingFavicons] = useState(false);

  if (!open) return null;

  const origin = window.location.origin;
  const bookmarkletHref = `javascript:(function(){var u=encodeURIComponent(location.href),t=encodeURIComponent(document.title);window.open('${origin}/?quickadd=1&url='+u+'&title='+t,'bm_quickadd','width=620,height=720');})();`;

  const handleHtmlImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportResult('');
    try {
      const res = await api.importHtml(file, skipDuplicates, importRootFolder);
      setImportResult(
        `Imported ${res.imported} bookmarks across ${res.folders_created} new folders (${res.skipped_duplicates} duplicates skipped). Fetching ${res.favicons_queued} favicons in background.`
      );
      onDataChanged();
      onToast(`Imported ${res.imported} bookmarks!`);
    } catch (err: any) {
      setImportResult(`Import failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    setImportResult('');
    try {
      const res = await api.importJson(file, skipDuplicates);
      setImportResult(
        `Restored ${res.imported} bookmarks, ${res.folders_created} folders, ${res.tags_created} tags, ${res.workspaces_created} workspaces.`
      );
      onDataChanged();
      onToast('JSON backup restored!');
    } catch (err: any) {
      setImportResult(`Restore failed: ${err?.message || 'Unknown error'}`);
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleRecordKeyDown = async (e: React.KeyboardEvent, actionKey: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.key === 'Escape') {
      setRecordingKey(null);
      return;
    }
    const combo = eventToShortcut(e.nativeEvent);
    if (!combo) return;
    const next = { ...settings.keyboard_shortcuts, [actionKey]: combo };
    await onUpdateSettings({ keyboard_shortcuts: next });
    setRecordingKey(null);
    onToast(`Shortcut updated: ${SHORTCUT_LABELS[actionKey]} → ${formatShortcut(combo)}`);
  };

  const handleResetShortcuts = async () => {
    await onUpdateSettings({ keyboard_shortcuts: { ...DEFAULT_SHORTCUTS } });
    onToast('Keyboard shortcuts reset to defaults');
  };

  const handleRefreshFavicons = async () => {
    setRefreshingFavicons(true);
    try {
      const res = await api.refreshMissingFavicons();
      onToast(`Queued ${res.queued} missing favicons for background download`);
    } finally {
      setRefreshingFavicons(false);
    }
  };

  const handleUpdateTagColor = async (tag: Tag, color: string) => {
    await api.updateTag(tag.id, { color });
    onDataChanged();
  };

  const handleDeleteTag = async (tag: Tag) => {
    if (!confirm(`Delete tag "${tag.name}"?`)) return;
    await api.deleteTag(tag.id);
    onDataChanged();
  };

  const tabs = [
    { id: 'general', label: 'General', icon: Sliders },
    { id: 'capture', label: 'Quick Capture', icon: Zap },
    { id: 'import', label: 'Import & Export', icon: Upload },
    { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
    { id: 'tags', label: 'Manage Tags', icon: TagIcon },
  ] as const;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SettingsIcon className="w-4 h-4 text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-100">Settings</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded-lg text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-1 min-h-0 flex-col sm:flex-row">
          {/* Tab Nav */}
          <nav className="sm:w-48 shrink-0 border-b sm:border-b-0 sm:border-r border-slate-800 p-2.5 flex sm:flex-col gap-1 overflow-x-auto">
            {tabs.map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap transition ${
                    active
                      ? 'bg-indigo-500/20 text-indigo-300'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </nav>

          {/* Tab Body */}
          <div className="flex-1 p-5 overflow-y-auto space-y-5">
            {tab === 'general' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-slate-200">Show Top Visited Section</div>
                    <div className="text-xs text-slate-500">Pin your most frequently visited bookmarks at the top</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.show_top_visited}
                    onChange={(e) => onUpdateSettings({ show_top_visited: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-700 bg-slate-950 text-indigo-500"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-slate-200">Top Visited Count</div>
                    <div className="text-xs text-slate-500">How many top bookmarks to show on the dashboard</div>
                  </div>
                  <select
                    value={settings.top_visited_count}
                    onChange={(e) => onUpdateSettings({ top_visited_count: Number(e.target.value) })}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
                  >
                    {[4, 6, 8, 12, 16].map((n) => (
                      <option key={n} value={n}>
                        Top {n}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-slate-200">Default View</div>
                    <div className="text-xs text-slate-500">Layout used when opening Bookmark Manager</div>
                  </div>
                  <select
                    value={settings.default_view}
                    onChange={(e) => onUpdateSettings({ default_view: e.target.value as ViewMode })}
                    className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
                  >
                    <option value="bento">Bento View</option>
                    <option value="grid">Card Grid</option>
                    <option value="list">List View</option>
                    <option value="tree">Tree View</option>
                    <option value="moodboard">Moodboard Grid</option>
                    <option value="kanban">Folder Columns</option>
                    <option value="dock">Icon Dock</option>
                  </select>
                </div>

                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-slate-200">Open Bookmarks in New Tab</div>
                    <div className="text-xs text-slate-500">Keep Bookmark Manager open when clicking links</div>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.open_in_new_tab}
                    onChange={(e) => onUpdateSettings({ open_in_new_tab: e.target.checked })}
                    className="w-4 h-4 rounded border-slate-700 bg-slate-950 text-indigo-500"
                  />
                </div>

                <div className="pt-3 border-t border-slate-800 flex items-center justify-between">
                  <div>
                    <div className="text-sm font-medium text-slate-200">Favicon Cache</div>
                    <div className="text-xs text-slate-500">
                      Download and locally store favicons for any bookmarks missing one
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={refreshingFavicons}
                    onClick={handleRefreshFavicons}
                    className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshingFavicons ? 'animate-spin' : ''}`} />
                    Fetch Missing Favicons
                  </button>
                </div>
              </div>
            )}

            {tab === 'capture' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-4 space-y-2.5">
                  <h3 className="text-sm font-semibold text-indigo-200 flex items-center gap-1.5">
                    <BookmarkPlus className="w-4 h-4" /> Option 1: One-Click Bookmarklet (Zero Install)
                  </h3>
                  <p className="text-xs text-slate-300">
                    Drag this button directly onto your Chrome, Edge, or Firefox bookmarks bar. Clicking it on any
                    website opens the pre-filled Quick-Add popup with auto-suggested tags — no copy-pasting!
                  </p>
                  <div className="pt-1">
                    <a
                      href={bookmarkletHref}
                      onClick={(e) => {
                        e.preventDefault();
                        onToast('Drag this button to your browser bookmarks bar!');
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white shadow-lg shadow-indigo-500/20 cursor-grab"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" /> Save to Bookmark Manager
                    </a>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-1.5">
                    <Download className="w-4 h-4 text-emerald-400" /> Option 2: Browser Extension (Chrome / Edge / Firefox)
                  </h3>
                  <p className="text-xs text-slate-400">
                    Download our pre-configured Manifest V3 extension (already pointed at <code className="text-slate-200">{origin}</code>).
                    Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">Alt+B</kbd> on any webpage to save in one click!
                  </p>
                  <a
                    href={`/api/v1/extension/download?base_url=${encodeURIComponent(origin)}`}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
                  >
                    <Download className="w-3.5 h-3.5" /> Download Extension (.zip)
                  </a>
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1">
                  <h3 className="text-sm font-semibold text-slate-100">Option 3: Instant Paste Anywhere</h3>
                  <p className="text-xs text-slate-400">
                    Press <kbd className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-200">Ctrl+V</kbd> anywhere on the dashboard with a URL in your clipboard to immediately open the Quick-Add popup with metadata & tags auto-filled.
                  </p>
                </div>
              </div>
            )}

            {tab === 'import' && (
              <div className="space-y-5">
                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100">Import from Chrome, Edge, or Firefox</h3>
                  <p className="text-xs text-slate-400">
                    Export bookmarks as HTML from Chrome/Edge/Firefox Bookmark Manager, then upload the{' '}
                    <code className="text-slate-200">.html</code> file here. All folders, subfolders, and embedded favicons are preserved.
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={skipDuplicates}
                        onChange={(e) => setSkipDuplicates(e.target.checked)}
                        className="rounded border-slate-700 bg-slate-900 text-indigo-500"
                      />
                      Skip duplicate URLs
                    </label>
                    <input
                      type="text"
                      placeholder="Optional root folder (e.g. Chrome Import)"
                      value={importRootFolder}
                      onChange={(e) => setImportRootFolder(e.target.value)}
                      className="flex-1 min-w-[200px] rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <label className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white cursor-pointer inline-flex items-center gap-1.5">
                      <Upload className="w-3.5 h-3.5" />
                      {importing ? 'Importing...' : 'Import Browser HTML (.html)'}
                      <input
                        type="file"
                        accept=".html,.htm"
                        disabled={importing}
                        onChange={handleHtmlImport}
                        className="hidden"
                      />
                    </label>
                    <label className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer inline-flex items-center gap-1.5">
                      <FileJson className="w-3.5 h-3.5 text-amber-400" />
                      Restore JSON Backup (.json)
                      <input
                        type="file"
                        accept=".json"
                        disabled={importing}
                        onChange={handleJsonImport}
                        className="hidden"
                      />
                    </label>
                  </div>
                  {importResult && (
                    <div className="p-2.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-xs text-indigo-200">
                      {importResult}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-100">One-Click Export & Portable Backup</h3>
                  <p className="text-xs text-slate-400">
                    Download your entire bookmark library anytime for migration, browser re-import, or backup.
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <a
                      href="/api/v1/export/html"
                      download="bookmarks.html"
                      className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-100 transition"
                    >
                      <FileCode2 className="w-4 h-4 text-orange-400" />
                      Export HTML
                    </a>
                    <a
                      href="/api/v1/export/json"
                      download="bookmarks-backup.json"
                      className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-100 transition"
                    >
                      <FileJson className="w-4 h-4 text-amber-400" />
                      Export JSON
                    </a>
                    <a
                      href="/api/v1/export/markdown"
                      download="bookmarks.md"
                      className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-100 transition"
                    >
                      <FileText className="w-4 h-4 text-sky-400" />
                      Export Markdown
                    </a>
                  </div>
                </div>
              </div>
            )}

            {tab === 'shortcuts' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-400">
                    Click any shortcut badge and press your desired key combination.
                  </p>
                  <button
                    type="button"
                    onClick={handleResetShortcuts}
                    className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset Defaults
                  </button>
                </div>
                <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800 bg-slate-950/60">
                  {Object.keys(SHORTCUT_LABELS).map((actionKey) => {
                    const isRecording = recordingKey === actionKey;
                    const current = settings.keyboard_shortcuts[actionKey] || '';
                    return (
                      <div key={actionKey} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-200">{SHORTCUT_LABELS[actionKey]}</span>
                        <button
                          type="button"
                          onClick={() => setRecordingKey(isRecording ? null : actionKey)}
                          onKeyDown={(e) => (isRecording ? handleRecordKeyDown(e, actionKey) : undefined)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-mono border transition ${
                            isRecording
                              ? 'border-indigo-400 bg-indigo-500/20 text-indigo-200 animate-pulse'
                              : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-500'
                          }`}
                        >
                          {isRecording ? 'Press keys...' : formatShortcut(current)}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'tags' && (
              <div className="space-y-2.5">
                <p className="text-xs text-slate-400">
                  Customize tag colors or remove tags you no longer need.
                </p>
                {tags.length === 0 ? (
                  <p className="text-xs text-slate-500 py-8 text-center">No tags created yet.</p>
                ) : (
                  <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800 bg-slate-950/60">
                    {tags.map((t) => (
                      <div key={t.id} className="px-3.5 py-2 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <input
                            type="color"
                            value={t.color}
                            onChange={(e) => handleUpdateTagColor(t, e.target.value)}
                            className="w-6 h-6 rounded border border-slate-700 bg-slate-900 cursor-pointer p-0.5"
                          />
                          <span className="text-xs font-medium text-slate-200">{t.name}</span>
                          <span className="text-[11px] text-slate-500">({t.bookmark_count})</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteTag(t)}
                          className="p-1 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/15"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
