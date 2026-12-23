import React, { useMemo, useState } from 'react';
import {
  Bookmark as BookmarkIcon,
  ChevronDown,
  ChevronRight,
  CopyCheck,
  Folder as FolderIcon,
  FolderOpen,
  FolderPlus,
  Inbox,
  Layers,
  Link2Off,
  LogOut,
  Pencil,
  Play,
  Plus,
  Rocket,
  Settings,
  Sparkles,
  Tag as TagIcon,
  Trash2,
} from 'lucide-react';
import { Folder, SmartCollection, Tag, User, Workspace } from '../types';

interface SidebarProps {
  folders: Folder[];
  tags: Tag[];
  workspaces: Workspace[];
  collections: SmartCollection[];
  user: User | null;
  authEnabled: boolean;
  totalBookmarks: number;
  uncategorizedCount: number;
  duplicateCount: number;
  selectedFolderId: number | null;
  showUncategorized: boolean;
  isSettingsPage?: boolean;
  selectedTagIds: number[];
  onSelectAll: () => void;
  onSelectUncategorized: () => void;
  onSelectFolder: (id: number) => void;
  onToggleTag: (id: number) => void;
  onClearTags: () => void;
  onNewFolder: (parentId?: number | null) => void;
  onEditFolder: (folder: Folder) => void;
  onDeleteFolder: (folder: Folder) => void;
  onNewTag: () => void;
  onLaunchWorkspace: (ws: Workspace) => void;
  onOpenWorkspaces: () => void;
  onApplyCollection: (col: SmartCollection) => void;
  onDeleteCollection: (col: SmartCollection) => void;
  onOpenDuplicates: () => void;
  onOpenLinkChecker: () => void;
  onOpenAutoTag: () => void;
  onOpenSettings: () => void;
  onLogout: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  folders,
  tags,
  workspaces,
  collections,
  user,
  authEnabled,
  totalBookmarks,
  uncategorizedCount,
  duplicateCount,
  selectedFolderId,
  showUncategorized,
  isSettingsPage = false,
  selectedTagIds,
  onSelectAll,
  onSelectUncategorized,
  onSelectFolder,
  onToggleTag,
  onClearTags,
  onNewFolder,
  onEditFolder,
  onDeleteFolder,
  onNewTag,
  onLaunchWorkspace,
  onOpenWorkspaces,
  onApplyCollection,
  onDeleteCollection,
  onOpenDuplicates,
  onOpenLinkChecker,
  onOpenAutoTag,
  onOpenSettings,
  onLogout,
}) => {
  const [expanded, setExpanded] = useState<Record<number, boolean>>({});

  const childrenByParent = useMemo(() => {
    const map: Record<string, Folder[]> = {};
    for (const f of folders) {
      const key = f.parent_id == null ? 'root' : String(f.parent_id);
      if (!map[key]) map[key] = [];
      map[key].push(f);
    }
    return map;
  }, [folders]);

  const toggleExpand = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpanded((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderFolderTree = (parentKey: string, depth = 0): React.ReactNode => {
    const list = childrenByParent[parentKey] || [];
    return list.map((folder) => {
      const hasChildren = (childrenByParent[String(folder.id)] || []).length > 0;
      const isExpanded = expanded[folder.id] ?? depth === 0;
      const isSelected = !isSettingsPage && selectedFolderId === folder.id && !showUncategorized;

      return (
        <div key={folder.id}>
          <div
            onClick={() => onSelectFolder(folder.id)}
            style={{ paddingLeft: `${depth * 14 + 8}px` }}
            className={`group flex items-center gap-1.5 pr-2 py-1.5 rounded-lg text-sm cursor-pointer transition-colors ${
              isSelected
                ? 'bg-indigo-500/20 text-indigo-300 font-medium'
                : 'text-slate-300 hover:bg-slate-800/70'
            }`}
          >
            <button
              type="button"
              onClick={(e) => (hasChildren ? toggleExpand(folder.id, e) : e.stopPropagation())}
              className={`w-4 h-4 flex items-center justify-center text-slate-500 ${
                hasChildren ? 'hover:text-slate-200' : 'opacity-0 pointer-events-none'
              }`}
            >
              {isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            </button>
            {isSelected ? (
              <FolderOpen className="w-4 h-4 shrink-0" style={{ color: folder.color }} />
            ) : (
              <FolderIcon className="w-4 h-4 shrink-0" style={{ color: folder.color }} />
            )}
            <span className="truncate flex-1">{folder.name}</span>
            <span className="text-[11px] text-slate-500 group-hover:hidden">{folder.bookmark_count}</span>
            <div className="hidden group-hover:flex items-center gap-0.5">
              <button
                type="button"
                title="Add subfolder"
                onClick={(e) => {
                  e.stopPropagation();
                  setExpanded((p) => ({ ...p, [folder.id]: true }));
                  onNewFolder(folder.id);
                }}
                className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
              >
                <Plus className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Edit folder"
                onClick={(e) => {
                  e.stopPropagation();
                  onEditFolder(folder);
                }}
                className="p-0.5 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
              >
                <Pencil className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Delete folder"
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteFolder(folder);
                }}
                className="p-0.5 rounded hover:bg-red-500/20 text-slate-400 hover:text-red-400"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
          {hasChildren && isExpanded && renderFolderTree(String(folder.id), depth + 1)}
        </div>
      );
    });
  };

  return (
    <aside className="w-64 shrink-0 border-r border-slate-800/80 bg-slate-900/60 flex flex-col h-full overflow-hidden">
      {/* Brand */}
      <div className="px-4 py-4 border-b border-slate-800/80 flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/25">
          <BookmarkIcon className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-bold tracking-tight text-slate-100 truncate">Bookmark Manager</h1>
          <p className="text-[11px] text-slate-400 truncate">Personal Web Vault</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
        {/* Core Filters */}
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={onSelectAll}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-sm transition-colors ${
              !isSettingsPage && selectedFolderId === null && !showUncategorized
                ? 'bg-indigo-500/20 text-indigo-300 font-medium'
                : 'text-slate-300 hover:bg-slate-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <BookmarkIcon className="w-4 h-4" />
              All Bookmarks
            </span>
            <span className="text-xs text-slate-500">{totalBookmarks}</span>
          </button>

          <button
            type="button"
            onClick={onSelectUncategorized}
            className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-sm transition-colors ${
              !isSettingsPage && showUncategorized
                ? 'bg-indigo-500/20 text-indigo-300 font-medium'
                : 'text-slate-300 hover:bg-slate-800/70'
            }`}
          >
            <span className="flex items-center gap-2">
              <Inbox className="w-4 h-4" />
              Uncategorized
            </span>
            <span className="text-xs text-slate-500">{uncategorizedCount}</span>
          </button>
        </div>

        {/* Workspaces Quick Launcher */}
        <div>
          <div className="px-2 mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <Rocket className="w-3 h-3" /> Workspaces
            </span>
            <button
              type="button"
              onClick={onOpenWorkspaces}
              title="Manage Workspaces"
              className="text-slate-400 hover:text-indigo-400 p-0.5 rounded"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
          {workspaces.length === 0 ? (
            <button
              type="button"
              onClick={onOpenWorkspaces}
              className="w-full text-left px-2.5 py-2 rounded-lg border border-dashed border-slate-800 text-xs text-slate-500 hover:text-slate-300 hover:border-slate-700 transition-colors"
            >
              + Create a workspace launcher
            </button>
          ) : (
            <div className="space-y-1">
              {workspaces.map((ws) => (
                <div
                  key={ws.id}
                  className="group flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-800/40 hover:bg-slate-800 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onLaunchWorkspace(ws)}
                    className="flex items-center gap-2 min-w-0 flex-1 text-left"
                    title={`Launch ${ws.bookmarks.length} URLs in ${ws.name}`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: ws.color }}
                    />
                    <span className="text-xs font-medium text-slate-200 truncate">{ws.name}</span>
                    <span className="text-[10px] text-slate-500">({ws.bookmarks.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onLaunchWorkspace(ws)}
                    title="Launch all bookmarks"
                    className="p-1 rounded-md bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500 hover:text-white transition-colors"
                  >
                    <Play className="w-3 h-3 fill-current" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Smart Collections */}
        {collections.length > 0 && (
          <div>
            <div className="px-2 mb-1.5 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
                <Layers className="w-3 h-3" /> Smart Collections
              </span>
            </div>
            <div className="space-y-0.5">
              {collections.map((col) => (
                <div
                  key={col.id}
                  onClick={() => onApplyCollection(col)}
                  className="group flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800/70 cursor-pointer transition-colors"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: col.color }} />
                    <span className="truncate">{col.name}</span>
                  </span>
                  <button
                    type="button"
                    title="Delete collection"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteCollection(col);
                    }}
                    className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-400"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Folders Tree */}
        <div>
          <div className="px-2 mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Folders
            </span>
            <button
              type="button"
              onClick={() => onNewFolder(null)}
              title="New Folder"
              className="text-slate-400 hover:text-indigo-400 p-0.5 rounded"
            >
              <FolderPlus className="w-3.5 h-3.5" />
            </button>
          </div>
          {folders.length === 0 ? (
            <p className="px-2.5 text-xs text-slate-500">No folders yet</p>
          ) : (
            <div className="space-y-0.5">{renderFolderTree('root', 0)}</div>
          )}
        </div>

        {/* Tags */}
        <div>
          <div className="px-2 mb-1.5 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1">
              <TagIcon className="w-3 h-3" /> Tags
            </span>
            <div className="flex items-center gap-1">
              {selectedTagIds.length > 0 && (
                <button
                  type="button"
                  onClick={onClearTags}
                  className="text-[10px] text-indigo-400 hover:underline mr-1"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={onNewTag}
                title="New Tag"
                className="text-slate-400 hover:text-indigo-400 p-0.5 rounded"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          {tags.length === 0 ? (
            <p className="px-2.5 text-xs text-slate-500">No tags yet</p>
          ) : (
            <div className="flex flex-wrap gap-1.5 px-1.5">
              {tags.map((tag) => {
                const active = selectedTagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => onToggleTag(tag.id)}
                    style={{
                      backgroundColor: active ? `${tag.color}33` : 'rgba(30, 41, 59, 0.6)',
                      borderColor: active ? tag.color : 'rgba(51, 65, 85, 0.8)',
                      color: active ? '#fff' : '#cbd5e1',
                    }}
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs border transition-all hover:brightness-110"
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: tag.color }}
                    />
                    <span className="truncate max-w-[110px]">{tag.name}</span>
                    <span className="text-[10px] opacity-60">{tag.bookmark_count}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Footer Actions */}
      <div className="p-2.5 border-t border-slate-800/80 space-y-1">
        <button
          type="button"
          onClick={onOpenAutoTag}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800/80 transition-colors"
        >
          <Sparkles className="w-4 h-4 text-indigo-400" />
          Auto-Tag Review
        </button>

        <button
          type="button"
          onClick={onOpenLinkChecker}
          className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800/80 transition-colors"
        >
          <Link2Off className="w-4 h-4 text-rose-400" />
          Dead Link Checker
        </button>

        <button
          type="button"
          onClick={onOpenDuplicates}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800/80 transition-colors"
        >
          <span className="flex items-center gap-2">
            <CopyCheck className="w-4 h-4 text-amber-400" />
            Duplicate Checker
          </span>
          {duplicateCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/20 text-amber-300">
              {duplicateCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs transition-colors ${
            isSettingsPage
              ? 'bg-indigo-500/20 text-indigo-300 font-medium'
              : 'text-slate-300 hover:bg-slate-800/80'
          }`}
        >
          <Settings className={`w-4 h-4 ${isSettingsPage ? 'text-indigo-400' : 'text-slate-400'}`} />
          Settings, Import & Export
        </button>

        {authEnabled && user && (
          <div className="pt-1.5 mt-1 border-t border-slate-800/80 flex items-center justify-between px-2 py-1">
            <span className="text-[11px] text-slate-400 truncate">{user.display_name}</span>
            <button
              type="button"
              onClick={onLogout}
              title="Sign Out"
              className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
