import {
  AppSettings,
  Bookmark,
  DuplicateGroup,
  Folder,
  MetadataResponse,
  Tag,
  Workspace,
} from './types';

const BASE = '/api/v1';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Request failed (${res.status})`);
  }
  return res.json();
}

export const api = {
  // Bookmarks
  listBookmarks(params?: {
    q?: string;
    folder_id?: number | null;
    uncategorized?: boolean;
    tag_ids?: number[];
    sort?: string;
  }): Promise<Bookmark[]> {
    const qs = new URLSearchParams();
    if (params?.q) qs.set('q', params.q);
    if (params?.uncategorized) qs.set('uncategorized', 'true');
    else if (params?.folder_id != null) qs.set('folder_id', String(params.folder_id));
    if (params?.tag_ids && params.tag_ids.length > 0) qs.set('tag_ids', params.tag_ids.join(','));
    if (params?.sort) qs.set('sort', params.sort);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<Bookmark[]>(`/bookmarks${suffix}`);
  },

  createBookmark(payload: {
    url: string;
    title?: string;
    description?: string;
    notes?: string;
    folder_id?: number | null;
    tag_ids?: number[];
    tag_names?: string[];
    favicon_path?: string | null;
    favicon_url?: string | null;
    og_image?: string | null;
    is_pinned?: boolean;
    fetch_metadata?: boolean;
  }): Promise<Bookmark> {
    return request<Bookmark>('/bookmarks', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateBookmark(
    id: number,
    payload: {
      url?: string;
      title?: string;
      description?: string;
      notes?: string;
      folder_id?: number | null;
      clear_folder?: boolean;
      tag_ids?: number[];
      is_pinned?: boolean;
    }
  ): Promise<Bookmark> {
    return request<Bookmark>(`/bookmarks/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  deleteBookmark(id: number): Promise<{ deleted: boolean }> {
    return request(`/bookmarks/${id}`, { method: 'DELETE' });
  },

  recordVisit(id: number): Promise<Bookmark> {
    return request<Bookmark>(`/bookmarks/${id}/visit`, { method: 'POST' });
  },

  refreshFavicon(id: number): Promise<Bookmark> {
    return request<Bookmark>(`/bookmarks/${id}/refresh-favicon`, { method: 'POST' });
  },

  refreshMissingFavicons(): Promise<{ queued: number }> {
    return request('/favicons/refresh-missing', { method: 'POST' });
  },

  fetchMetadata(url: string): Promise<MetadataResponse> {
    return request<MetadataResponse>('/metadata/fetch', {
      method: 'POST',
      body: JSON.stringify({ url }),
    });
  },

  // Folders
  listFolders(): Promise<Folder[]> {
    return request<Folder[]>('/folders');
  },

  createFolder(payload: {
    name: string;
    parent_id?: number | null;
    color?: string;
    icon?: string;
  }): Promise<Folder> {
    return request<Folder>('/folders', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateFolder(
    id: number,
    payload: { name?: string; parent_id?: number | null; clear_parent?: boolean; color?: string }
  ): Promise<Folder> {
    return request<Folder>(`/folders/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  deleteFolder(id: number): Promise<{ deleted: boolean }> {
    return request(`/folders/${id}`, { method: 'DELETE' });
  },

  // Tags
  listTags(): Promise<Tag[]> {
    return request<Tag[]>('/tags');
  },

  createTag(payload: { name: string; color: string }): Promise<Tag> {
    return request<Tag>('/tags', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateTag(id: number, payload: { name?: string; color?: string }): Promise<Tag> {
    return request<Tag>(`/tags/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  deleteTag(id: number): Promise<{ deleted: boolean }> {
    return request(`/tags/${id}`, { method: 'DELETE' });
  },

  // Workspaces
  listWorkspaces(): Promise<Workspace[]> {
    return request<Workspace[]>('/workspaces');
  },

  createWorkspace(payload: {
    name: string;
    description?: string;
    color?: string;
    icon?: string;
    bookmark_ids: number[];
  }): Promise<Workspace> {
    return request<Workspace>('/workspaces', { method: 'POST', body: JSON.stringify(payload) });
  },

  updateWorkspace(
    id: number,
    payload: {
      name?: string;
      description?: string;
      color?: string;
      icon?: string;
      bookmark_ids?: number[];
    }
  ): Promise<Workspace> {
    return request<Workspace>(`/workspaces/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  deleteWorkspace(id: number): Promise<{ deleted: boolean }> {
    return request(`/workspaces/${id}`, { method: 'DELETE' });
  },

  launchWorkspace(id: number): Promise<{ workspace_id: number; urls: string[]; count: number }> {
    return request(`/workspaces/${id}/launch`, { method: 'POST' });
  },

  // Duplicates
  listDuplicates(): Promise<DuplicateGroup[]> {
    return request<DuplicateGroup[]>('/duplicates');
  },

  resolveDuplicates(payload: {
    keep_id: number;
    delete_ids: number[];
    merge_tags: boolean;
    merge_visits: boolean;
  }): Promise<{ kept_id: number; deleted_count: number }> {
    return request('/duplicates/resolve', { method: 'POST', body: JSON.stringify(payload) });
  },

  // Import
  importHtml(file: File, skipDuplicates: boolean, rootFolderName?: string): Promise<Record<string, number>> {
    const fd = new FormData();
    fd.append('file', file);
    const qs = new URLSearchParams({ skip_duplicates: String(skipDuplicates) });
    if (rootFolderName?.trim()) qs.set('root_folder_name', rootFolderName.trim());
    return request(`/import/html?${qs.toString()}`, { method: 'POST', body: fd });
  },

  importJson(file: File, skipDuplicates: boolean): Promise<Record<string, number>> {
    const fd = new FormData();
    fd.append('file', file);
    return request(`/import/json?skip_duplicates=${skipDuplicates}`, { method: 'POST', body: fd });
  },

  // Settings
  getSettings(): Promise<AppSettings> {
    return request<AppSettings>('/settings');
  },

  updateSettings(settings: Partial<AppSettings>): Promise<AppSettings> {
    return request<AppSettings>('/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    });
  },
};

export function getDomain(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

export function getFaviconSrc(faviconPath: string | null): string | null {
  if (!faviconPath) return null;
  return `/api/v1/favicons/${encodeURIComponent(faviconPath)}`;
}
