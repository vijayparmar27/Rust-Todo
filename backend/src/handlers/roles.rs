use axum::extract::{Path, State};
use axum::http::{HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;
use uuid::Uuid;
use validator::Validate;

use crate::dto::{CreateRoleRequest, ListRolesResponse, RoleResponse, UpdateRoleRequest};
use crate::error::{AppResult, ErrorResponse};
use crate::middleware::auth::AuthUser;
use crate::models::PermissionAction;
use crate::state::AppState;

#[utoipa::path(
    get,
    path = "/roles",
    tag = "Roles",
    security(("bearer_auth" = [])),
    responses(
        (status = 200, description = "List all roles with permissions and user counts (requires roles:read)", body = ListRolesResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing roles:read permission", body = ErrorResponse)
    )
)]
pub async fn list_roles(State(state): State<AppState>, auth_user: AuthUser) -> AppResult<Response> {
    auth_user.require_permission("roles", PermissionAction::Read)?;
    let (list, hit) = state.role_service.list_roles().await?;
    let mut response = Json(list).into_response();
    response.headers_mut().insert(
        HeaderName::from_static("x-cache"),
        HeaderValue::from_static(if hit { "HIT" } else { "MISS" }),
    );
    Ok(response)
}

#[utoipa::path(
    post,
    path = "/roles",
    tag = "Roles",
    security(("bearer_auth" = [])),
    request_body = CreateRoleRequest,
    responses(
        (status = 201, description = "Role created (requires roles:write)", body = RoleResponse),
        (status = 400, description = "Validation error", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing roles:write permission", body = ErrorResponse),
        (status = 409, description = "Role slug already exists", body = ErrorResponse)
    )
)]
pub async fn create_role(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Json(payload): Json<CreateRoleRequest>,
) -> AppResult<(StatusCode, Json<RoleResponse>)> {
    auth_user.require_permission("roles", PermissionAction::Write)?;
    payload.validate()?;
    let created = state.role_service.create_role(payload).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[utoipa::path(
    patch,
    path = "/roles/{id}",
    tag = "Roles",
    security(("bearer_auth" = [])),
    params(("id" = Uuid, Path, description = "Role UUID")),
    request_body = UpdateRoleRequest,
    responses(
        (status = 200, description = "Role and module permissions updated (requires roles:write)", body = RoleResponse),
        (status = 400, description = "Validation error", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing roles:write permission", body = ErrorResponse),
        (status = 404, description = "Role not found", body = ErrorResponse)
    )
)]
pub async fn update_role(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateRoleRequest>,
) -> AppResult<Json<RoleResponse>> {
    auth_user.require_permission("roles", PermissionAction::Write)?;
    payload.validate()?;
    let updated = state.role_service.update_role(id, payload).await?;
    Ok(Json(updated))
}

#[utoipa::path(
    delete,
    path = "/roles/{id}",
    tag = "Roles",
    security(("bearer_auth" = [])),
    params(("id" = Uuid, Path, description = "Role UUID")),
    responses(
        (status = 200, description = "Custom role deleted (requires roles:delete)"),
        (status = 400, description = "System role cannot be deleted", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing roles:delete permission", body = ErrorResponse),
        (status = 404, description = "Role not found", body = ErrorResponse),
        (status = 409, description = "Role is still assigned to users", body = ErrorResponse)
    )
)]
pub async fn delete_role(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    auth_user.require_permission("roles", PermissionAction::Delete)?;
    state.role_service.delete_role(id).await?;
    Ok(Json(json!({ "message": "Role deleted successfully." })))
}
