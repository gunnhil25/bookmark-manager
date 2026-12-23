export type ViewMode =
  | 'grid'
  | 'list'
  | 'tree'
  | 'bento'
  | 'moodboard'
  | 'kanban'
  | 'dock'
  | 'explorer';

export interface User {
  id: number;
  username: string;
  display_name: string;
  is_admin: boolean;
  created_at: string;
}

export interface Passkey {
  id: number;
  device_name: string;
  created_at: string;
  last_used_at: string | null;
}

export interface Tag {
  id: number;
  name: string;
  color: string;
  bookmark_count: number;
}

export interface Folder {
  id: number;
  name: string;
  parent_id: number | null;
  icon: string;
  color: string;
  position: number;
  bookmark_count: number;
  created_at: string;
}

export interface Bookmark {
  id: number;
  url: string;
  normalized_url: string;
  title: string;
  description: string;
  notes: string;
  folder_id: number | null;
  favicon_path: string | null;
  favicon_url: string | null;
  og_image: string | null;
  visit_count: number;
  last_visited_at: string | null;
  is_pinned: boolean;
  position: number;
  created_at: string;
  updated_at: string;
  tags: Tag[];
}

export interface SuggestedTag {
  name: string;
  color: string;
  reason: string;
  existing_id: number | null;
}

export interface MetadataResponse {
  url: string;
  title: string;
  description: string;
  og_image: string | null;
  favicon_path: string | null;
  favicon_url: string | null;
  suggested_tags: SuggestedTag[];
}

export interface Workspace {
  id: number;
  name: string;
  description: string;
  icon: string;
  color: string;
  position: number;
  created_at: string;
  bookmarks: Bookmark[];
}

export interface DuplicateGroup {
  normalized_url: string;
  match_type: 'exact' | 'normalized';
  count: number;
  bookmarks: Bookmark[];
  folder_paths: Record<number, string>;
}

export interface SmartCollection {
  id: number;
  name: string;
  color: string;
  filters: Record<string, any>;
  tag_ids: number[];
  sort_by: string;
  created_at: string;
}

export interface LinkCheckItem {
  bookmark_id: number;
  url: string;
  title: string;
  favicon_path: string | null;
  folder_path: string;
  status_code: number | null;
  category: 'dead' | 'error' | 'redirect';
  error_message: string;
  final_url: string | null;
}

export interface LinkCheckStatus {
  status: 'idle' | 'running' | 'completed';
  checked: number;
  total: number;
  results: LinkCheckItem[];
}

export interface BatchAutoTagProposal {
  bookmark_id: number;
  title: string;
  url: string;
  favicon_path: string | null;
  current_tags: Tag[];
  suggested_tags: SuggestedTag[];
}

export interface KeyboardShortcuts {
  search: string;
  command_palette: string;
  new_bookmark: string;
  new_folder: string;
  workspaces: string;
  duplicates: string;
  settings: string;
  help: string;
  view_grid: string;
  view_list: string;
  view_tree: string;
  view_bento: string;
  view_moodboard: string;
  view_kanban: string;
  view_dock: string;
  [key: string]: string;
}

export interface AppSettings {
  top_visited_count: number;
  default_view: ViewMode;
  show_top_visited: boolean;
  show_rediscover: boolean;
  open_in_new_tab: boolean;
  theme: 'dark' | 'light' | 'system';
  keyboard_shortcuts: KeyboardShortcuts;
}
