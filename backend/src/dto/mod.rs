use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;
use validator::Validate;

use crate::models::{TaskPriority, TaskStatus};

// --- Health & Readiness ---

#[derive(Debug, Serialize, ToSchema)]
pub struct HealthResponse {
    pub status: &'static str,
    pub service: &'static str,
    pub env: &'static str,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct ReadyResponse {
    pub status: &'static str,
    pub postgres: &'static str,
    pub redis: &'static str,
}

// --- Seed ---

#[derive(Debug, Serialize, ToSchema)]
pub struct SeededUserInfo {
    pub id: Uuid,
    pub full_name: String,
    pub email: String,
    pub role: String,
    pub created: bool,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct SeedUsersResponse {
    pub message: String,
    pub users: Vec<SeededUserInfo>,
}

// --- Auth & 2FA ---

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct LoginRequest {
    #[validate(email(message = "must be a valid email address"))]
    pub email: String,
    #[validate(length(min = 1, message = "password is required"))]
    pub password: String,
}

/// First-step login response. Intentionally contains NO JWT token.
#[derive(Debug, Serialize, ToSchema)]
pub struct LoginResponse {
    pub login_challenge_id: Uuid,
    pub email: String,
    pub expires_in_seconds: i64,
    pub message: String,
}

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct Verify2faRequest {
    pub login_challenge_id: Uuid,
    #[validate(length(min = 6, max = 6, message = "verification code must be 6 digits"))]
    pub code: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ModulePermission {
    pub module: String,
    pub can_read: bool,
    pub can_write: bool,
    pub can_delete: bool,
}

impl ModulePermission {
    pub fn full_matrix(enabled: bool) -> Vec<Self> {
        crate::models::PERMISSION_MODULES
            .iter()
            .map(|module| Self {
                module: (*module).to_string(),
                can_read: enabled,
                can_write: enabled,
                can_delete: enabled,
            })
            .collect()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct UserSummaryResponse {
    pub id: Uuid,
    pub full_name: String,
    pub email: String,
    pub role: String,
    #[serde(default)]
    pub can_manage_workspace: bool,
    #[serde(default)]
    pub permissions: Vec<ModulePermission>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TeamMemberResponse {
    pub id: Uuid,
    pub full_name: String,
    pub email: String,
    pub role: String,
    pub assigned_task_count: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

fn default_staff_role() -> String {
    crate::models::ROLE_STAFF.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct RoleResponse {
    pub id: Uuid,
    pub slug: String,
    pub name: String,
    pub description: String,
    pub is_system: bool,
    pub can_manage_workspace: bool,
    pub permissions: Vec<ModulePermission>,
    pub user_count: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ListRolesResponse {
    pub roles: Vec<RoleResponse>,
}

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct CreateRoleRequest {
    #[validate(length(
        min = 2,
        max = 60,
        message = "name must be between 2 and 60 characters"
    ))]
    pub name: String,
    #[validate(length(max = 40, message = "slug must be at most 40 characters"))]
    pub slug: Option<String>,
    #[validate(length(max = 300, message = "description must be at most 300 characters"))]
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub can_manage_workspace: bool,
    pub permissions: Option<Vec<ModulePermission>>,
}

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct UpdateRoleRequest {
    #[validate(length(
        min = 2,
        max = 60,
        message = "name must be between 2 and 60 characters"
    ))]
    pub name: Option<String>,
    #[validate(length(max = 300, message = "description must be at most 300 characters"))]
    pub description: Option<String>,
    pub can_manage_workspace: Option<bool>,
    pub permissions: Option<Vec<ModulePermission>>,
}

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct CreateUserRequest {
    #[validate(length(
        min = 2,
        max = 120,
        message = "full_name must be between 2 and 120 characters"
    ))]
    pub full_name: String,
    #[validate(
        email(message = "must be a valid email address"),
        length(max = 254, message = "email must be at most 254 characters")
    )]
    pub email: String,
    #[validate(length(
        min = 8,
        max = 128,
        message = "password must be between 8 and 128 characters"
    ))]
    pub password: String,
    #[serde(default = "default_staff_role")]
    pub role: String,
}

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct UpdateUserRequest {
    #[validate(length(
        min = 2,
        max = 120,
        message = "full_name must be between 2 and 120 characters"
    ))]
    pub full_name: Option<String>,
    pub role: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct Verify2faResponse {
    pub access_token: String,
    pub token_type: &'static str,
    pub expires_in_seconds: i64,
    pub user: UserSummaryResponse,
}

#[derive(Debug, Deserialize, IntoParams)]
pub struct DevEmailLogQuery {
    pub email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct DevEmailLogResponse {
    pub recipient_email: String,
    pub subject: String,
    pub verification_code: String,
    pub login_challenge_id: Uuid,
    pub sent_at: DateTime<Utc>,
    pub expires_at: DateTime<Utc>,
    pub note: String,
}

// --- Tasks ---

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct CreateTaskRequest {
    #[validate(length(
        min = 1,
        max = 160,
        message = "title must be between 1 and 160 characters"
    ))]
    pub title: String,
    #[validate(length(max = 2000, message = "description must be at most 2000 characters"))]
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub status: TaskStatus,
    #[serde(default)]
    pub priority: TaskPriority,
    pub assigned_to_id: Option<Uuid>,
}

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct UpdateTaskRequest {
    #[validate(length(
        min = 1,
        max = 160,
        message = "title must be between 1 and 160 characters"
    ))]
    pub title: Option<String>,
    #[validate(length(max = 2000, message = "description must be at most 2000 characters"))]
    pub description: Option<String>,
    pub status: Option<TaskStatus>,
    pub priority: Option<TaskPriority>,
    pub assigned_to_id: Option<Uuid>,
    #[serde(default)]
    pub clear_assignee: bool,
}

#[derive(Debug, Deserialize, Validate, ToSchema)]
pub struct AssignTasksRequest {
    #[validate(length(min = 1, message = "at least one task_id is required"))]
    pub task_ids: Vec<Uuid>,
    pub assignee_id: Option<Uuid>,
    #[validate(email(message = "must be a valid email address"))]
    pub assignee_email: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TaskDetailResponse {
    pub id: Uuid,
    pub title: String,
    pub description: String,
    pub status: TaskStatus,
    pub priority: TaskPriority,
    pub created_by_id: Uuid,
    pub created_by_email: String,
    pub assigned_to_id: Option<Uuid>,
    pub assigned_to: Option<String>,
    #[serde(default)]
    pub attachment_count: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct TaskAttachmentResponse {
    pub id: Uuid,
    pub task_id: Uuid,
    pub original_filename: String,
    pub content_type: String,
    pub size_bytes: i64,
    pub uploaded_by_id: Uuid,
    pub url: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ListAttachmentsResponse {
    pub attachments: Vec<TaskAttachmentResponse>,
}

#[derive(Debug, Serialize, ToSchema)]
pub struct AssignTasksResponse {
    pub message: String,
    pub assignee: UserSummaryResponse,
    pub assigned_tasks: Vec<TaskDetailResponse>,
    pub invalidated_user_ids: Vec<Uuid>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ListTasksResponse {
    pub tasks: Vec<TaskDetailResponse>,
    pub total: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ListUsersResponse {
    pub users: Vec<TeamMemberResponse>,
}

// --- Exact Validation Response for GET /tasks/view-my-tasks ---

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MyTasksUser {
    pub email: String,
    pub role: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MyTaskItem {
    pub id: Uuid,
    pub title: String,
    pub status: TaskStatus,
    pub priority: TaskPriority,
    pub assigned_to: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct MyTasksSummary {
    pub total_assigned_tasks: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct CacheMeta {
    pub hit: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CachedMyTasksPayload {
    pub user: MyTasksUser,
    pub tasks: Vec<MyTaskItem>,
    pub summary: MyTasksSummary,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
pub struct ViewMyTasksResponse {
    pub user: MyTasksUser,
    pub tasks: Vec<MyTaskItem>,
    pub summary: MyTasksSummary,
    pub cache: CacheMeta,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn login_request_validates_email_and_password() {
        let valid = LoginRequest {
            email: "jamesbond@example.com".into(),
            password: "BondPass007!".into(),
        };
        assert!(valid.validate().is_ok());

        let bad_email = LoginRequest {
            email: "not-an-email".into(),
            password: "BondPass007!".into(),
        };
        assert!(bad_email.validate().is_err());

        let empty_pw = LoginRequest {
            email: "jamesbond@example.com".into(),
            password: "".into(),
        };
        assert!(empty_pw.validate().is_err());
    }

    #[test]
    fn verify_2fa_request_validates_length() {
        let valid = Verify2faRequest {
            login_challenge_id: Uuid::new_v4(),
            code: "123456".into(),
        };
        assert!(valid.validate().is_ok());

        let short = Verify2faRequest {
            login_challenge_id: Uuid::new_v4(),
            code: "1234".into(),
        };
        assert!(short.validate().is_err());
    }

    #[test]
    fn create_and_assign_task_requests_validate_required_fields() {
        let bad_task = CreateTaskRequest {
            title: "".into(),
            description: "".into(),
            status: TaskStatus::Todo,
            priority: TaskPriority::Medium,
            assigned_to_id: None,
        };
        assert!(bad_task.validate().is_err());

        let bad_assign = AssignTasksRequest {
            task_ids: vec![],
            assignee_id: None,
            assignee_email: Some("jamesbond@example.com".into()),
        };
        assert!(bad_assign.validate().is_err());
    }

    #[test]
    fn create_and_update_user_requests_validate_fields() {
        let valid_create = CreateUserRequest {
            full_name: "Elena Vance".into(),
            email: "elena@example.com".into(),
            password: "StrongPassword123!".into(),
            role: "staff".to_string(),
        };
        assert!(valid_create.validate().is_ok());

        let short_name = CreateUserRequest {
            full_name: "A".into(),
            email: "elena@example.com".into(),
            password: "StrongPassword123!".into(),
            role: "staff".to_string(),
        };
        assert!(short_name.validate().is_err());

        let short_pw = CreateUserRequest {
            full_name: "Elena Vance".into(),
            email: "elena@example.com".into(),
            password: "short".into(),
            role: "admin".to_string(),
        };
        assert!(short_pw.validate().is_err());

        let bad_email = CreateUserRequest {
            full_name: "Elena Vance".into(),
            email: "not-valid".into(),
            password: "StrongPassword123!".into(),
            role: "staff".to_string(),
        };
        assert!(bad_email.validate().is_err());

        let bad_update = UpdateUserRequest {
            full_name: Some("X".into()),
            role: None,
        };
        assert!(bad_update.validate().is_err());
    }
}
