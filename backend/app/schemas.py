from typing import Any, Optional
from pydantic import BaseModel, Field


class TagCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=64)
    color: str = Field(default="#6366f1", max_length=20)


class TagUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=64)
    color: Optional[str] = Field(default=None, max_length=20)


class TagOut(BaseModel):
    id: int
    name: str
    color: str
    bookmark_count: int = 0


class FolderCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    parent_id: Optional[int] = None
    icon: str = "folder"
    color: str = "#6366f1"
    position: int = 0


class FolderUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    parent_id: Optional[int] = None
    clear_parent: bool = False
    icon: Optional[str] = None
    color: Optional[str] = None
    position: Optional[int] = None


class FolderOut(BaseModel):
    id: int
    name: str
    parent_id: Optional[int]
    icon: str
    color: str
    position: int
    bookmark_count: int = 0
    created_at: str


class BookmarkCreate(BaseModel):
    url: str = Field(..., min_length=1, max_length=4096)
    title: str = Field(default="", max_length=500)
    description: str = Field(default="", max_length=2000)
    notes: str = Field(default="", max_length=5000)
    folder_id: Optional[int] = None
    tag_ids: list[int] = Field(default_factory=list)
    tag_names: list[str] = Field(default_factory=list)
    favicon_path: Optional[str] = None
    favicon_url: Optional[str] = None
    og_image: Optional[str] = None
    is_pinned: bool = False
    fetch_metadata: bool = True


class BookmarkUpdate(BaseModel):
    url: Optional[str] = Field(default=None, min_length=1, max_length=4096)
    title: Optional[str] = Field(default=None, max_length=500)
    description: Optional[str] = Field(default=None, max_length=2000)
    notes: Optional[str] = Field(default=None, max_length=5000)
    folder_id: Optional[int] = None
    clear_folder: bool = False
    tag_ids: Optional[list[int]] = None
    favicon_path: Optional[str] = None
    og_image: Optional[str] = None
    is_pinned: Optional[bool] = None
    position: Optional[int] = None


class BookmarkOut(BaseModel):
    id: int
    url: str
    normalized_url: str
    title: str
    description: str
    notes: str
    folder_id: Optional[int]
    favicon_path: Optional[str]
    favicon_url: Optional[str]
    og_image: Optional[str]
    visit_count: int
    last_visited_at: Optional[str]
    is_pinned: bool
    position: int
    created_at: str
    updated_at: str
    tags: list[TagOut] = Field(default_factory=list)


class MetadataFetchRequest(BaseModel):
    url: str = Field(..., min_length=1, max_length=4096)


class SuggestedTag(BaseModel):
    name: str
    color: str
    reason: str
    existing_id: Optional[int] = None


class MetadataFetchResponse(BaseModel):
    url: str
    title: str
    description: str
    og_image: Optional[str]
    favicon_path: Optional[str]
    favicon_url: Optional[str]
    suggested_tags: list[SuggestedTag] = Field(default_factory=list)


class WorkspaceCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = Field(default="", max_length=500)
    icon: str = "rocket"
    color: str = "#8b5cf6"
    bookmark_ids: list[int] = Field(default_factory=list)


class WorkspaceUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    icon: Optional[str] = None
    color: Optional[str] = None
    bookmark_ids: Optional[list[int]] = None


class WorkspaceOut(BaseModel):
    id: int
    name: str
    description: str
    icon: str
    color: str
    position: int
    created_at: str
    bookmarks: list[BookmarkOut] = Field(default_factory=list)


class DuplicateGroup(BaseModel):
    normalized_url: str
    match_type: str  # "exact" or "normalized"
    count: int
    bookmarks: list[BookmarkOut]
    folder_paths: dict[int, str] = Field(default_factory=dict)


class DuplicateResolveRequest(BaseModel):
    keep_id: int
    delete_ids: list[int]
    merge_tags: bool = True
    merge_visits: bool = True


class UserRegister(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    password: str = Field(..., min_length=6, max_length=128)
    display_name: str = Field(default="", max_length=100)


class UserLogin(BaseModel):
    username: str = Field(..., min_length=1, max_length=64)
    password: str = Field(..., min_length=1, max_length=128)


class UserOut(BaseModel):
    id: int
    username: str
    display_name: str
    is_admin: bool
    created_at: str


class AuthResponse(BaseModel):
    access_token: str
    user: UserOut


class PasskeyOut(BaseModel):
    id: int
    device_name: str
    created_at: str
    last_used_at: Optional[str]


class PasskeyRegisterVerifyRequest(BaseModel):
    challenge_id: str
    device_name: str = Field(default="Passkey", max_length=100)
    credential: dict[str, Any]


class PasskeyLoginOptionsRequest(BaseModel):
    username: Optional[str] = None


class PasskeyLoginVerifyRequest(BaseModel):
    challenge_id: str
    credential: dict[str, Any]


class SmartCollectionCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    color: str = Field(default="#6366f1", max_length=20)
    filters: dict[str, Any] = Field(default_factory=dict)
    tag_ids: list[int] = Field(default_factory=list)
    sort_by: str = Field(default="created_desc", max_length=40)


class SmartCollectionOut(BaseModel):
    id: int
    name: str
    color: str
    filters: dict[str, Any]
    tag_ids: list[int]
    sort_by: str
    created_at: str


class BulkTagRequest(BaseModel):
    bookmark_ids: list[int]
    tag_ids: list[int]


class WorkspaceAddBookmarksRequest(BaseModel):
    bookmark_ids: list[int]


class BatchAutoTagRequest(BaseModel):
    untagged_only: bool = True


class BatchAutoTagApplyItem(BaseModel):
    bookmark_id: int
    tags: list[TagCreate]


class BatchAutoTagApplyRequest(BaseModel):
    items: list[BatchAutoTagApplyItem]


class BulkMoveRequest(BaseModel):
    bookmark_ids: list[int]
    folder_id: Optional[int] = None


class BulkDeleteRequest(BaseModel):
    bookmark_ids: list[int]


class PurgeLibraryRequest(BaseModel):
    confirmation: str = Field(..., min_length=1)
    include_folders: bool = False
    include_tags: bool = False
    include_workspaces: bool = False


class SettingsUpdate(BaseModel):
    settings: dict[str, Any]
