import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  FileCode2,
  FileJson,
  FileText,
  Fingerprint,
  Keyboard,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings as SettingsIcon,
  ShieldCheck,
  Sliders,
  Sparkles,
  Sun,
  Tag as TagIcon,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api, getAuthenticatedUrl } from '../api';
import { AppSettings, Passkey, Tag, User, ViewMode } from '../types';
import {
  DEFAULT_SHORTCUTS,
  SHORTCUT_LABELS,
  eventToShortcut,
  formatShortcut,
} from '../utils/shortcuts';
import { createPasskeyCredential, isWebAuthnAvailable } from '../utils/webauthn';

export type SettingsTab = 'general' | 'import' | 'shortcuts' | 'tags' | 'account';

interface SettingsPageProps {
  initialTab?: SettingsTab;
  settings: AppSettings;
  tags: Tag[];
  user: User | null;
  authEnabled: boolean;
  onBack: () => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => Promise<void>;
  onDataChanged: () => void;
  onOpenAutoTag: () => void;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  initialTab = 'general',
  settings,
  tags,
  user,
  authEnabled,
  onBack,
  onUpdateSettings,
  onDataChanged,
  onOpenAutoTag,
  onLogout,
  onToast,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importRootFolder, setImportRootFolder] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string>('');
  const [recordingKey, setRecordingKey] = useState<string | null>(null);
  const [refreshingFavicons, setRefreshingFavicons] = useState(false);

  // Passkeys state
  const [passkeys, setPasskeys] = useState<Passkey[]>([]);
  const [passkeyName, setPasskeyName] = useState('Bitwarden');
  const [addingPasskey, setAddingPasskey] = useState(false);
  const webAuthnOk = isWebAuthnAvailable();

  // Safe Purge / Reset state
  const [purgeModalOpen, setPurgeModalOpen] = useState(false);
  const [backupConfirmed, setBackupConfirmed] = useState(false);
  const [purgeFolders, setPurgeFolders] = useState(false);
  const [purgeTags, setPurgeTags] = useState(false);
  const [purgeWorkspaces, setPurgeWorkspaces] = useState(false);
  const [purgeConfirmText, setPurgeConfirmText] = useState('');
  const [purging, setPurging] = useState(false);

  const handlePurgeLibrary = async () => {
    if (!backupConfirmed || purgeConfirmText.trim().toUpperCase() !== 'DELETE') return;
    setPurging(true);
    try {
      const res = await api.purgeLibrary({
        confirmation: purgeConfirmText.trim().toUpperCase(),
        include_folders: purgeFolders,
        include_tags: purgeTags,
        include_workspaces: purgeWorkspaces,
      });
      setPurgeModalOpen(false);
      setBackupConfirmed(false);
      setPurgeConfirmText('');
      onDataChanged();
      onToast(
        `Cleared ${res.bookmarks} bookmarks${res.folders ? `, ${res.folders} folders` : ''}${res.tags ? `, ${res.tags} tags` : ''}`
      );
    } catch (err: any) {
      onToast(`Purge failed: ${err?.message || 'Error'}`);
    } finally {
      setPurging(false);
    }
  };

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab === 'account' && authEnabled) {
      api.listPasskeys().then(setPasskeys).catch(() => {});
    }
  }, [tab, authEnabled]);

  const handleRegisterPasskey = async () => {
    setAddingPasskey(true);
    try {
      const { challenge_id, options } = await api.passkeyRegisterOptions();
      const credential = await createPasskeyCredential(options);
      await api.passkeyRegisterVerify({
        challenge_id,
        device_name: passkeyName.trim() || 'Passkey',
        credential,
      });
      const list = await api.listPasskeys();
      setPasskeys(list);
      onToast('Passkey registered! You can now sign in with Bitwarden / biometrics.');
    } catch (err: any) {
      onToast(`Passkey error: ${err?.message || 'Registration failed'}`);
    } finally {
      setAddingPasskey(false);
    }
  };

  const handleDeletePasskey = async (pk: Passkey) => {
    if (!confirm(`Remove passkey "${pk.device_name}"?`)) return;
    await api.deletePasskey(pk.id);
    setPasskeys((prev) => prev.filter((x) => x.id !== pk.id));
    onToast('Passkey removed');
  };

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
    { id: 'import', label: 'Import & Export', icon: Upload },
    { id: 'shortcuts', label: 'Keyboard Shortcuts', icon: Keyboard },
    { id: 'tags', label: 'Manage Tags', icon: TagIcon },
    ...(authEnabled ? [{ id: 'account' as const, label: 'Account & Passkeys', icon: ShieldCheck }] : []),
  ] as const;

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-10">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-300 transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Bookmarks
          </button>
          <div className="flex items-center gap-2">
            <SettingsIcon className="w-5 h-5 text-indigo-400" />
            <h1 className="text-xl font-bold text-slate-100">Settings, Import & Export</h1>
          </div>
        </div>
      </div>

      {/* Horizontal Tabs */}
      <div className="flex items-center gap-1.5 p-1 rounded-2xl border border-slate-800 bg-slate-900/70 overflow-x-auto">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold whitespace-nowrap transition ${
                active
                  ? 'bg-indigo-600 text-white shadow'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Page Body */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-900/50 p-6">
        {tab === 'general' && (
          <div className="space-y-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-200">Appearance / Theme</div>
                <div className="text-xs text-slate-500">Choose Light, Dark, or follow your OS system theme</div>
              </div>
              <div className="inline-flex items-center p-1 rounded-xl border border-slate-700 bg-slate-950">
                {(
                  [
                    { id: 'light', label: 'Light', icon: Sun },
                    { id: 'dark', label: 'Dark', icon: Moon },
                    { id: 'system', label: 'System', icon: Monitor },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = (settings.theme || 'dark') === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onUpdateSettings({ theme: opt.id })}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        active
                          ? 'bg-indigo-600 text-white shadow'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-200">Show Top Visited Section</div>
                <div className="text-xs text-slate-500">Pin your most frequently visited bookmarks at the top of the dashboard</div>
              </div>
              <input
                type="checkbox"
                checked={settings.show_top_visited}
                onChange={(e) => onUpdateSettings({ show_top_visited: e.target.checked })}
                className="w-4 h-4 rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-200">Show Rediscover Unvisited Widget</div>
                <div className="text-xs text-slate-500">Surface 3 random unvisited bookmarks on the dashboard to check out someday</div>
              </div>
              <input
                type="checkbox"
                checked={settings.show_rediscover ?? true}
                onChange={(e) => onUpdateSettings({ show_rediscover: e.target.checked })}
                className="w-4 h-4 rounded border-slate-700 bg-slate-950 text-indigo-500"
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-200">Top Visited Count</div>
                <div className="text-xs text-slate-500">How many top bookmarks to display on the main dashboard</div>
              </div>
              <select
                value={settings.top_visited_count}
                onChange={(e) => onUpdateSettings({ top_visited_count: Number(e.target.value) })}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
              >
                {[4, 6, 8, 12, 16].map((n) => (
                  <option key={n} value={n}>
                    Top {n}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-medium text-slate-200">Default View</div>
                <div className="text-xs text-slate-500">Layout used when opening Bookmark Manager</div>
              </div>
              <select
                value={settings.default_view}
                onChange={(e) => onUpdateSettings({ default_view: e.target.value as ViewMode })}
                className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
              >
                <option value="bento">Bento View</option>
                <option value="grid">Card Grid</option>
                <option value="list">List View</option>
                <option value="tree">Tree View</option>
                <option value="explorer">File Explorer</option>
                <option value="moodboard">Moodboard Grid</option>
                <option value="kanban">Folder Columns</option>
                <option value="dock">Icon Dock</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-4">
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

            <div className="pt-4 border-t border-slate-800 flex items-center justify-between gap-4">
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
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${refreshingFavicons ? 'animate-spin' : ''}`} />
                Fetch Missing Favicons
              </button>
            </div>

            {/* Danger Zone: Clear All Bookmarks / Reset */}
            <div className="pt-5 border-t border-rose-500/20">
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/5 p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-rose-400 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> Danger Zone — Clear All Bookmarks
                  </div>
                  <div className="text-xs text-slate-400 mt-0.5">
                    Reset your library anytime. You will be prompted to export a backup before anything is purged.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setBackupConfirmed(false);
                    setPurgeConfirmText('');
                    setPurgeFolders(false);
                    setPurgeTags(false);
                    setPurgeWorkspaces(false);
                    setPurgeModalOpen(true);
                  }}
                  className="px-4 py-2 rounded-xl bg-rose-600/20 hover:bg-rose-600 border border-rose-500/40 text-xs font-semibold text-rose-300 hover:text-white inline-flex items-center gap-1.5 transition"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Clear All Bookmarks...
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'import' && (
          <div className="space-y-5">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">Import from Chrome, Edge, or Firefox</h3>
              <p className="text-xs text-slate-400">
                Export bookmarks as HTML from Chrome, Edge, or Firefox Bookmark Manager, then upload the{' '}
                <code className="text-slate-200">.html</code> file here. All folders, subfolders, and embedded favicons
                are preserved.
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
                  className="flex-1 min-w-[220px] rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-200"
                />
              </div>
              <div className="flex flex-wrap gap-2.5 pt-1">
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
                <div className="p-3 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-xs text-indigo-200">
                  {importResult}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">One-Click Export & Portable Backup</h3>
              <p className="text-xs text-slate-400">
                Download your entire bookmark library anytime for migration, browser re-import, or backup.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <a
                  href={getAuthenticatedUrl('/export/html')}
                  download="bookmarks.html"
                  className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-100 transition"
                >
                  <FileCode2 className="w-4 h-4 text-orange-400" />
                  Export HTML
                </a>
                <a
                  href={getAuthenticatedUrl('/export/json')}
                  download="bookmarks-backup.json"
                  className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-100 transition"
                >
                  <FileJson className="w-4 h-4 text-amber-400" />
                  Export JSON
                </a>
                <a
                  href={getAuthenticatedUrl('/export/markdown')}
                  download="bookmarks.md"
                  className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-slate-100 transition"
                >
                  <FileText className="w-4 h-4 text-sky-400" />
                  Export Markdown
                </a>
              </div>
            </div>
          </div>
        )}

        {tab === 'shortcuts' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-400">
                Click any shortcut badge and press your desired key combination.
              </p>
              <button
                type="button"
                onClick={handleResetShortcuts}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Defaults
              </button>
            </div>
            <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800 bg-slate-950/60">
              {Object.keys(SHORTCUT_LABELS).map((actionKey) => {
                const isRecording = recordingKey === actionKey;
                const current = settings.keyboard_shortcuts[actionKey] || '';
                return (
                  <div key={actionKey} className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-xs text-slate-200">{SHORTCUT_LABELS[actionKey]}</span>
                    <button
                      type="button"
                      onClick={() => setRecordingKey(isRecording ? null : actionKey)}
                      onKeyDown={(e) => (isRecording ? handleRecordKeyDown(e, actionKey) : undefined)}
                      className={`px-3 py-1 rounded-lg text-xs font-mono border transition ${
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
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                Customize tag colors, remove tags, or review auto-suggested tags across your entire library.
              </p>
              <button
                type="button"
                onClick={onOpenAutoTag}
                className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-semibold text-white inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" /> Auto-Tag Review
              </button>
            </div>
            {tags.length === 0 ? (
              <p className="text-xs text-slate-500 py-10 text-center">No tags created yet.</p>
            ) : (
              <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800 bg-slate-950/60">
                {tags.map((t) => (
                  <div key={t.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <input
                        type="color"
                        value={t.color}
                        onChange={(e) => handleUpdateTagColor(t, e.target.value)}
                        className="w-7 h-7 rounded-lg border border-slate-700 bg-slate-900 cursor-pointer p-0.5"
                      />
                      <span className="text-xs font-medium text-slate-200">{t.name}</span>
                      <span className="text-[11px] text-slate-500">({t.bookmark_count} bookmarks)</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteTag(t)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-red-500/15"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'account' && user && (
          <div className="space-y-6">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-slate-100">{user.display_name}</div>
                <div className="text-xs text-slate-400">
                  @{user.username} {user.is_admin ? '· Admin' : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="px-3.5 py-2 rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 inline-flex items-center gap-1.5"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign Out
              </button>
            </div>

            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-5 space-y-4">
              <div className="flex items-center gap-2">
                <Fingerprint className="w-4 h-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">Passkeys (Bitwarden / Biometrics)</h3>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Register a passkey saved in Bitwarden, Windows Hello, Touch ID, or a hardware security key for
                passwordless sign-in.
              </p>

              {!webAuthnOk ? (
                <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-300">
                  Passkeys require a secure context (HTTPS via Nginx/Caddy/Tailscale Serve, or <code>localhost</code>).
                  You are currently connected over plain HTTP.
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={passkeyName}
                    onChange={(e) => setPasskeyName(e.target.value)}
                    placeholder="Device / vault name (e.g. Bitwarden)"
                    className="flex-1 min-w-[200px] rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-100 focus:border-indigo-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={addingPasskey}
                    onClick={handleRegisterPasskey}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {addingPasskey ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    Register Passkey
                  </button>
                </div>
              )}

              {passkeys.length > 0 && (
                <div className="divide-y divide-slate-800/70 rounded-xl border border-slate-800 bg-slate-900/60">
                  {passkeys.map((pk) => (
                    <div key={pk.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-medium text-slate-200">{pk.device_name}</div>
                        <div className="text-[11px] text-slate-500">
                          Added {pk.created_at.slice(0, 10)}
                          {pk.last_used_at ? ` · Last used ${pk.last_used_at.slice(0, 10)}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeletePasskey(pk)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-400 hover:bg-rose-500/15"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Safe Purge / Reset Confirmation Modal */}
      {purgeModalOpen && (
        <div
          onClick={() => setPurgeModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl border border-rose-500/40 bg-slate-900 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2 text-rose-400">
                <AlertTriangle className="w-5 h-5" />
                <h3 className="text-base font-bold">Clear All Bookmarks</h3>
              </div>
              <button
                type="button"
                onClick={() => setPurgeModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 space-y-2.5">
                <p className="font-semibold text-amber-300">
                  Step 1: Have you made a backup first?
                </p>
                <p className="text-slate-300 leading-relaxed">
                  Purging permanently deletes all bookmarks in your account and cannot be undone. Download a portable
                  backup first so you can restore anytime:
                </p>
                <div className="flex flex-wrap gap-2 pt-0.5">
                  <a
                    href={getAuthenticatedUrl('/export/json')}
                    download="bookmarks-backup.json"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-100 font-semibold"
                  >
                    <FileJson className="w-3.5 h-3.5 text-amber-400" /> Download JSON Backup
                  </a>
                  <a
                    href={getAuthenticatedUrl('/export/html')}
                    download="bookmarks.html"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 hover:bg-slate-800 text-slate-100 font-semibold"
                  >
                    <FileCode2 className="w-3.5 h-3.5 text-orange-400" /> Download HTML Backup
                  </a>
                </div>
              </div>

              <div className="space-y-2">
                <p className="font-medium text-slate-300">Also remove (optional):</p>
                <div className="flex flex-wrap gap-3">
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={purgeFolders}
                      onChange={(e) => setPurgeFolders(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-rose-500"
                    />
                    All Folders
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={purgeTags}
                      onChange={(e) => setPurgeTags(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-rose-500"
                    />
                    All Tags
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={purgeWorkspaces}
                      onChange={(e) => setPurgeWorkspaces(e.target.checked)}
                      className="rounded border-slate-700 bg-slate-950 text-rose-500"
                    />
                    All Workspaces
                  </label>
                </div>
              </div>

              <label className="flex items-start gap-2 p-3 rounded-xl border border-slate-800 bg-slate-950/60 cursor-pointer">
                <input
                  type="checkbox"
                  checked={backupConfirmed}
                  onChange={(e) => setBackupConfirmed(e.target.checked)}
                  className="mt-0.5 rounded border-slate-600 bg-slate-900 text-rose-500"
                />
                <span className="text-slate-200">
                  I confirm I have backed up my bookmarks (or accept permanent deletion).
                </span>
              </label>

              <div>
                <label className="block text-slate-400 mb-1">
                  Step 2: Type <strong className="text-rose-400 font-mono">DELETE</strong> to confirm:
                </label>
                <input
                  type="text"
                  value={purgeConfirmText}
                  onChange={(e) => setPurgeConfirmText(e.target.value)}
                  placeholder="Type DELETE"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-mono text-slate-100 focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setPurgeModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-400 hover:bg-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!backupConfirmed || purgeConfirmText.trim().toUpperCase() !== 'DELETE' || purging}
                  onClick={handlePurgeLibrary}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                >
                  {purging ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                  Permanently Clear All Bookmarks
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
