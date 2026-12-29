use axum::extract::{Path, State};
use axum::http::{HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;
use uuid::Uuid;
use validator::Validate;

use crate::dto::{CreateUserRequest, ListUsersResponse, TeamMemberResponse, UpdateUserRequest};
use crate::error::{AppResult, ErrorResponse};
use crate::middleware::auth::AuthUser;
use crate::models::PermissionAction;
use crate::state::AppState;

#[utoipa::path(
    get,
    path = "/users",
    tag = "Users",
    security(("bearer_auth" = [])),
    responses(
        (status = 200, description = "List of team members (requires users:read)", body = ListUsersResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing users:read permission", body = ErrorResponse)
    )
)]
pub async fn list_users(State(state): State<AppState>, auth_user: AuthUser) -> AppResult<Response> {
    auth_user.require_permission("users", PermissionAction::Read)?;
    let (users, hit) = state.auth_service.list_users().await?;
    let mut response = Json(ListUsersResponse { users }).into_response();
    response.headers_mut().insert(
        HeaderName::from_static("x-cache"),
        HeaderValue::from_static(if hit { "HIT" } else { "MISS" }),
    );
    Ok(response)
}

#[utoipa::path(
    post,
    path = "/users",
    tag = "Users",
    security(("bearer_auth" = [])),
    request_body = CreateUserRequest,
    responses(
        (status = 201, description = "Team member created (requires users:write)", body = TeamMemberResponse),
        (status = 400, description = "Validation error", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing users:write permission", body = ErrorResponse),
        (status = 409, description = "Email already exists", body = ErrorResponse)
    )
)]
pub async fn create_user(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Json(payload): Json<CreateUserRequest>,
) -> AppResult<(StatusCode, Json<TeamMemberResponse>)> {
    auth_user.require_permission("users", PermissionAction::Write)?;
    payload.validate()?;
    let created = state.auth_service.create_user(payload).await?;
    Ok((StatusCode::CREATED, Json(created)))
}

#[utoipa::path(
    patch,
    path = "/users/{id}",
    tag = "Users",
    security(("bearer_auth" = [])),
    params(("id" = Uuid, Path, description = "User UUID")),
    request_body = UpdateUserRequest,
    responses(
        (status = 200, description = "Team member updated (requires users:write)", body = TeamMemberResponse),
        (status = 400, description = "Validation error or self-demotion blocked", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing users:write permission", body = ErrorResponse),
        (status = 404, description = "Team member not found", body = ErrorResponse),
        (status = 409, description = "Cannot demote last remaining admin", body = ErrorResponse)
    )
)]
pub async fn update_user(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateUserRequest>,
) -> AppResult<Json<TeamMemberResponse>> {
    auth_user.require_permission("users", PermissionAction::Write)?;
    payload.validate()?;
    let updated = state
        .auth_service
        .update_user(auth_user.user_id, id, payload)
        .await?;
    Ok(Json(updated))
}

#[utoipa::path(
    delete,
    path = "/users/{id}",
    tag = "Users",
    security(("bearer_auth" = [])),
    params(("id" = Uuid, Path, description = "User UUID")),
    responses(
        (status = 200, description = "Team member deleted (requires users:delete)"),
        (status = 400, description = "Cannot delete own account", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing users:delete permission", body = ErrorResponse),
        (status = 404, description = "Team member not found", body = ErrorResponse),
        (status = 409, description = "Cannot delete last admin or user with created tasks", body = ErrorResponse)
    )
)]
pub async fn delete_user(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    auth_user.require_permission("users", PermissionAction::Delete)?;
    state
        .auth_service
        .delete_user(auth_user.user_id, id)
        .await?;
    Ok(Json(
        json!({ "message": "Team member deleted successfully." }),
    ))
}
