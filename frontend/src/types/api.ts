export type UserRole = string;
export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskPriority = "low" | "medium" | "high";

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
  };
}

export type ModuleName = "tasks" | "users" | "roles";
export type PermissionAction = "read" | "write" | "delete";

export interface ModulePermission {
  module: ModuleName | string;
  can_read: boolean;
  can_write: boolean;
  can_delete: boolean;
}

export interface UserSummary {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  can_manage_workspace?: boolean;
  permissions?: ModulePermission[];
}

export interface RoleItem {
  id: string;
  slug: string;
  name: string;
  description: string;
  is_system: boolean;
  can_manage_workspace: boolean;
  permissions: ModulePermission[];
  user_count: number;
  created_at: string;
  updated_at: string;
}

export interface ListRolesResponse {
  roles: RoleItem[];
}

export interface CreateRoleRequest {
  name: string;
  slug?: string;
  description?: string;
  can_manage_workspace: boolean;
  permissions?: ModulePermission[];
}

export interface UpdateRoleRequest {
  name?: string;
  description?: string;
  can_manage_workspace?: boolean;
  permissions?: ModulePermission[];
}

export interface TeamMember extends UserSummary {
  assigned_task_count: number;
  created_at: string;
  updated_at: string;
}

export interface CreateUserRequest {
  full_name: string;
  email: string;
  password: string;
  role: UserRole;
}

export interface UpdateUserRequest {
  full_name?: string;
  role?: UserRole;
}

export interface SeededUserInfo extends UserSummary {
  created: boolean;
}

export interface SeedUsersResponse {
  message: string;
  users: SeededUserInfo[];
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface LoginResponse {
  login_challenge_id: string;
  email: string;
  expires_in_seconds: number;
  message: string;
}

export interface Verify2faRequest {
  login_challenge_id: string;
  code: string;
}

export interface Verify2faResponse {
  access_token: string;
  token_type: string;
  expires_in_seconds: number;
  user: UserSummary;
}

export interface DevEmailLogResponse {
  recipient_email: string;
  subject: string;
  verification_code: string;
  login_challenge_id: string;
  sent_at: string;
  expires_at: string;
  note: string;
}

export interface CreateTaskRequest {
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigned_to_id?: string;
}

export interface UpdateTaskRequest {
  title?: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  assigned_to_id?: string;
  clear_assignee?: boolean;
}

export interface AssignTasksRequest {
  task_ids: string[];
  assignee_id?: string;
  assignee_email?: string;
}

export interface TaskDetail {
  id: string;
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  created_by_id: string;
  created_by_email: string;
  assigned_to_id: string | null;
  assigned_to: string | null;
  attachment_count?: number;
  created_at: string;
  updated_at: string;
}

export interface TaskAttachment {
  id: string;
  task_id: string;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  uploaded_by_id: string;
  url: string;
  created_at: string;
}

export interface ListAttachmentsResponse {
  attachments: TaskAttachment[];
}

export interface ListTasksResponse {
  tasks: TaskDetail[];
  total: number;
}

export interface ListUsersResponse {
  users: TeamMember[];
}

export interface AssignTasksResponse {
  message: string;
  assignee: UserSummary;
  assigned_tasks: TaskDetail[];
  invalidated_user_ids: string[];
}

export interface MyTaskItem {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  assigned_to: string;
}

export interface ViewMyTasksResponse {
  user: {
    email: string;
    role: UserRole;
  };
  tasks: MyTaskItem[];
  summary: {
    total_assigned_tasks: number;
  };
  cache: {
    hit: boolean;
  };
}
