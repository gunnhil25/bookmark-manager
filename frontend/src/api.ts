import {
  AppSettings,
  BatchAutoTagProposal,
  Bookmark,
  DuplicateGroup,
  Folder,
  LinkCheckStatus,
  MetadataResponse,
  Passkey,
  SmartCollection,
  Tag,
  User,
  Workspace,
} from './types';

const BASE = '/api/v1';
const TOKEN_KEY = 'bm_access_token';

export function getAuthToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setAuthToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export function getAuthenticatedUrl(path: string): string {
  const token = getAuthToken();
  if (!token) return `${BASE}${path}`;
  const sep = path.includes('?') ? '&' : '?';
  return `${BASE}${path}${sep}token=${encodeURIComponent(token)}`;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const headers: Record<string, string> = {
    ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init?.headers as Record<string, string>) || {}),
  };

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers,
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) message = typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail);
    } catch {
      const txt = await res.text().catch(() => '');
      if (txt) message = txt;
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const api = {
  // Auth & Passkeys
  getAuthStatus(): Promise<{ auth_enabled: boolean; has_users: boolean; has_passkeys: boolean }> {
    return request('/auth/status');
  },

  register(payload: { username: string; password: string; display_name?: string }): Promise<{ access_token: string; user: User }> {
    return request('/auth/register', { method: 'POST', body: JSON.stringify(payload) });
  },

  login(payload: { username: string; password: string }): Promise<{ access_token: string; user: User }> {
    return request('/auth/login', { method: 'POST', body: JSON.stringify(payload) });
  },

  getMe(): Promise<User> {
    return request('/auth/me');
  },

  listPasskeys(): Promise<Passkey[]> {
    return request('/auth/passkeys');
  },

  deletePasskey(id: number): Promise<{ deleted: boolean }> {
    return request(`/auth/passkeys/${id}`, { method: 'DELETE' });
  },

  passkeyRegisterOptions(): Promise<{ challenge_id: string; options: any }> {
    return request('/auth/passkey/register/options', { method: 'POST' });
  },

  passkeyRegisterVerify(payload: {
    challenge_id: string;
    device_name: string;
    credential: Record<string, any>;
  }): Promise<Passkey> {
    return request('/auth/passkey/register/verify', { method: 'POST', body: JSON.stringify(payload) });
  },

  passkeyLoginOptions(username?: string): Promise<{ challenge_id: string; options: any }> {
    return request('/auth/passkey/login/options', {
      method: 'POST',
      body: JSON.stringify({ username: username || null }),
    });
  },

  passkeyLoginVerify(payload: {
    challenge_id: string;
    credential: Record<string, any>;
  }): Promise<{ access_token: string; user: User }> {
    return request('/auth/passkey/login/verify', { method: 'POST', body: JSON.stringify(payload) });
  },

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

  bulkMoveBookmarks(bookmark_ids: number[], folder_id: number | null): Promise<{ updated: number }> {
    return request('/bookmarks/bulk-move', {
      method: 'POST',
      body: JSON.stringify({ bookmark_ids, folder_id }),
    });
  },

  bulkTagBookmarks(bookmark_ids: number[], tag_ids: number[]): Promise<{ added: number }> {
    return request('/bookmarks/bulk-tag', {
      method: 'POST',
      body: JSON.stringify({ bookmark_ids, tag_ids }),
    });
  },

  bulkDeleteBookmarks(bookmark_ids: number[]): Promise<{ deleted: number }> {
    return request('/bookmarks/bulk-delete', {
      method: 'POST',
      body: JSON.stringify({ bookmark_ids }),
    });
  },

  purgeLibrary(payload: {
    confirmation: string;
    include_folders: boolean;
    include_tags: boolean;
    include_workspaces: boolean;
  }): Promise<{ purged: boolean; bookmarks: number; folders: number; tags: number; workspaces: number }> {
    return request('/bookmarks/purge', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Batch Auto-Tag
  batchAutoSuggestTags(untaggedOnly: boolean): Promise<{
    total_scanned: number;
    matched: number;
    proposals: BatchAutoTagProposal[];
  }> {
    return request('/tags/auto-suggest-batch', {
      method: 'POST',
      body: JSON.stringify({ untagged_only: untaggedOnly }),
    });
  },

  batchApplyTags(items: { bookmark_id: number; tags: { name: string; color: string }[] }[]): Promise<{
    applied_links: number;
    created_tags: number;
  }> {
    return request('/tags/apply-batch', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  },

  // Dead Link Checker
  startLinkCheck(): Promise<LinkCheckStatus> {
    return request('/links/check', { method: 'POST' });
  },

  getLinkCheckStatus(): Promise<LinkCheckStatus> {
    return request('/links/check/status');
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

  addBookmarksToWorkspace(workspaceId: number, bookmarkIds: number[]): Promise<Workspace> {
    return request<Workspace>(`/workspaces/${workspaceId}/add-bookmarks`, {
      method: 'POST',
      body: JSON.stringify({ bookmark_ids: bookmarkIds }),
    });
  },

  deleteWorkspace(id: number): Promise<{ deleted: boolean }> {
    return request(`/workspaces/${id}`, { method: 'DELETE' });
  },

  launchWorkspace(id: number): Promise<{ workspace_id: number; urls: string[]; count: number }> {
    return request(`/workspaces/${id}/launch`, { method: 'POST' });
  },

  // Smart Collections
  listCollections(): Promise<SmartCollection[]> {
    return request<SmartCollection[]>('/collections');
  },

  createCollection(payload: {
    name: string;
    color: string;
    filters: Record<string, any>;
    tag_ids: number[];
    sort_by: string;
  }): Promise<SmartCollection> {
    return request<SmartCollection>('/collections', { method: 'POST', body: JSON.stringify(payload) });
  },

  deleteCollection(id: number): Promise<{ deleted: boolean }> {
    return request(`/collections/${id}`, { method: 'DELETE' });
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
