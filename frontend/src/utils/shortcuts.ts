import { KeyboardShortcuts } from '../types';

export const DEFAULT_SHORTCUTS: KeyboardShortcuts = {
  search: '/',
  command_palette: 'ctrl+k',
  new_bookmark: 'n',
  new_folder: 'f',
  workspaces: 'w',
  duplicates: 'd',
  settings: ',',
  help: '?',
  view_grid: '1',
  view_list: '2',
  view_tree: '3',
  view_bento: '4',
  view_moodboard: '5',
  view_kanban: '6',
  view_dock: '7',
  view_explorer: '8',
};

export const SHORTCUT_LABELS: Record<string, string> = {
  search: 'Focus Search Bar',
  command_palette: 'Open Command Palette',
  new_bookmark: 'Add New Bookmark',
  new_folder: 'Create New Folder',
  workspaces: 'Open Workspaces',
  duplicates: 'Open Duplicate Checker',
  settings: 'Open Settings',
  help: 'Show Shortcuts Cheat Sheet',
  view_grid: 'Switch to Grid View',
  view_list: 'Switch to List View',
  view_tree: 'Switch to Tree View',
  view_bento: 'Switch to Bento View',
  view_moodboard: 'Switch to Moodboard View',
  view_kanban: 'Switch to Folder Columns View',
  view_dock: 'Switch to Icon Dock View',
  view_explorer: 'Switch to File Explorer View',
};

export function eventToShortcut(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('ctrl');
  if (e.altKey) parts.push('alt');
  const key = e.key.toLowerCase();
  if (['control', 'meta', 'alt', 'shift'].includes(key)) {
    return '';
  }
  if (e.shiftKey && key.length > 1) {
    parts.push('shift');
  }
  parts.push(key === ' ' ? 'space' : key);
  return parts.join('+');
}

export function matchesShortcut(e: KeyboardEvent, binding: string | undefined): boolean {
  if (!binding) return false;
  return eventToShortcut(e) === binding.toLowerCase().trim();
}

export function formatShortcut(binding: string): string {
  if (!binding) return 'Unbound';
  return binding
    .split('+')
    .map((p) => {
      if (p === 'ctrl') return 'Ctrl';
      if (p === 'alt') return 'Alt';
      if (p === 'shift') return 'Shift';
      if (p === 'space') return 'Space';
      return p.length === 1 ? p.toUpperCase() : p;
    })
    .join(' + ');
}

export function isTypingInInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}
