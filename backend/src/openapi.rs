use utoipa::openapi::security::{HttpAuthScheme, HttpBuilder, SecurityScheme};
use utoipa::{Modify, OpenApi};

use crate::dto::{
    AssignTasksRequest, AssignTasksResponse, CacheMeta, CreateRoleRequest, CreateTaskRequest,
    CreateUserRequest, DevEmailLogResponse, HealthResponse, ListAttachmentsResponse,
    ListRolesResponse, ListTasksResponse, ListUsersResponse, LoginRequest, LoginResponse,
    ModulePermission, MyTaskItem, MyTasksSummary, MyTasksUser, ReadyResponse, RoleResponse,
    SeedUsersResponse, SeededUserInfo, TaskAttachmentResponse, TaskDetailResponse,
    TeamMemberResponse, UpdateRoleRequest, UpdateTaskRequest, UpdateUserRequest,
    UserSummaryResponse, Verify2faRequest, Verify2faResponse, ViewMyTasksResponse,
};
use crate::error::{ErrorDetail, ErrorResponse};
use crate::handlers::{auth, dev, health, roles, seed, tasks, users};
use crate::models::{TaskPriority, TaskStatus};

struct SecurityAddon;

impl Modify for SecurityAddon {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        if let Some(components) = openapi.components.as_mut() {
            components.add_security_scheme(
                "bearer_auth",
                SecurityScheme::Http(
                    HttpBuilder::new()
                        .scheme(HttpAuthScheme::Bearer)
                        .bearer_format("JWT")
                        .build(),
                ),
            );
        }
    }
}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Task Management API",
        version = "0.1.0",
        description = "Axum + PostgreSQL (SQLx) + Redis Task Management API with 2FA, JWT auth, dynamic RBAC roles, and per-user caching."
    ),
    modifiers(&SecurityAddon),
    paths(
        health::health,
        health::ready,
        seed::seed_users,
        auth::login,
        auth::verify_2fa,
        auth::me,
        dev::latest_email_log,
        users::list_users,
        users::create_user,
        users::update_user,
        users::delete_user,
        roles::list_roles,
        roles::create_role,
        roles::update_role,
        roles::delete_role,
        tasks::create_task,
        tasks::list_tasks,
        tasks::assign_tasks,
        tasks::update_task,
        tasks::delete_task,
        tasks::view_my_tasks,
        tasks::list_attachments,
        tasks::upload_attachment,
        tasks::download_attachment,
        tasks::delete_attachment
    ),
    components(schemas(
        TaskStatus,
        TaskPriority,
        ModulePermission,
        TaskAttachmentResponse,
        ListAttachmentsResponse,
        HealthResponse,
        ReadyResponse,
        SeededUserInfo,
        SeedUsersResponse,
        LoginRequest,
        LoginResponse,
        Verify2faRequest,
        Verify2faResponse,
        UserSummaryResponse,
        TeamMemberResponse,
        CreateUserRequest,
        UpdateUserRequest,
        RoleResponse,
        ListRolesResponse,
        CreateRoleRequest,
        UpdateRoleRequest,
        DevEmailLogResponse,
        CreateTaskRequest,
        UpdateTaskRequest,
        AssignTasksRequest,
        AssignTasksResponse,
        TaskDetailResponse,
        ListTasksResponse,
        ListUsersResponse,
        MyTasksUser,
        MyTaskItem,
        MyTasksSummary,
        CacheMeta,
        ViewMyTasksResponse,
        ErrorResponse,
        ErrorDetail
    )),
    tags(
        (name = "Health", description = "Liveness and readiness probes"),
        (name = "Dev / Seed", description = "Development-only seed and email log endpoints"),
        (name = "Auth", description = "Two-factor authentication and JWT session endpoints"),
        (name = "Users", description = "Admin team member & role assignment endpoints"),
        (name = "Roles", description = "Dynamic RBAC role management (Admin only)"),
        (name = "Tasks", description = "Task creation, assignment, updates, and cached staff view")
    )
)]
pub struct ApiDoc;
