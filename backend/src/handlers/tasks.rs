use axum::extract::{Multipart, Path, State};
use axum::http::header::{CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::{HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde_json::json;
use uuid::Uuid;
use validator::Validate;

use crate::dto::{
    AssignTasksRequest, AssignTasksResponse, CreateTaskRequest, ListAttachmentsResponse,
    ListTasksResponse, TaskAttachmentResponse, TaskDetailResponse, UpdateTaskRequest,
    ViewMyTasksResponse,
};
use crate::error::{AppError, AppResult, ErrorResponse};
use crate::middleware::auth::AuthUser;
use crate::models::PermissionAction;
use crate::services::task::MAX_IMAGE_BYTES;
use crate::state::AppState;

#[utoipa::path(
    post,
    path = "/tasks",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    request_body = CreateTaskRequest,
    responses(
        (status = 201, description = "Task created (requires tasks:write)", body = TaskDetailResponse),
        (status = 400, description = "Validation error", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing tasks:write permission", body = ErrorResponse)
    )
)]
pub async fn create_task(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Json(payload): Json<CreateTaskRequest>,
) -> AppResult<(StatusCode, Json<TaskDetailResponse>)> {
    auth_user.require_permission("tasks", PermissionAction::Write)?;
    payload.validate()?;
    let task = state
        .task_service
        .create_task(auth_user.user_id, payload)
        .await?;
    Ok((StatusCode::CREATED, Json(task)))
}

#[utoipa::path(
    get,
    path = "/tasks",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    responses(
        (status = 200, description = "List all tasks (requires tasks:read)", body = ListTasksResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing tasks:read permission", body = ErrorResponse)
    )
)]
pub async fn list_tasks(State(state): State<AppState>, auth_user: AuthUser) -> AppResult<Response> {
    auth_user.require_permission("tasks", PermissionAction::Read)?;
    let (list, hit) = state.task_service.list_all_tasks().await?;
    let mut response = Json(list).into_response();
    response.headers_mut().insert(
        HeaderName::from_static("x-cache"),
        HeaderValue::from_static(if hit { "HIT" } else { "MISS" }),
    );
    Ok(response)
}

#[utoipa::path(
    post,
    path = "/tasks/assign",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    request_body = AssignTasksRequest,
    responses(
        (status = 200, description = "Tasks assigned and affected caches invalidated (requires tasks:write)", body = AssignTasksResponse),
        (status = 400, description = "Validation error", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing tasks:write permission", body = ErrorResponse),
        (status = 404, description = "Task or assignee not found", body = ErrorResponse)
    )
)]
pub async fn assign_tasks(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Json(payload): Json<AssignTasksRequest>,
) -> AppResult<Json<AssignTasksResponse>> {
    auth_user.require_permission("tasks", PermissionAction::Write)?;
    payload.validate()?;
    let res = state.task_service.assign_tasks(payload).await?;
    Ok(Json(res))
}

#[utoipa::path(
    patch,
    path = "/tasks/{id}",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    params(("id" = Uuid, Path, description = "Task UUID")),
    request_body = UpdateTaskRequest,
    responses(
        (status = 200, description = "Task updated and affected caches invalidated (requires tasks:write)", body = TaskDetailResponse),
        (status = 400, description = "Validation error", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing tasks:write permission", body = ErrorResponse),
        (status = 404, description = "Task or assignee not found", body = ErrorResponse)
    )
)]
pub async fn update_task(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<UpdateTaskRequest>,
) -> AppResult<Json<TaskDetailResponse>> {
    auth_user.require_permission("tasks", PermissionAction::Write)?;
    payload.validate()?;
    let updated = state.task_service.update_task(id, payload).await?;
    Ok(Json(updated))
}

#[utoipa::path(
    delete,
    path = "/tasks/{id}",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    params(("id" = Uuid, Path, description = "Task UUID")),
    responses(
        (status = 200, description = "Task deleted and caches invalidated (requires tasks:delete)"),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing tasks:delete permission", body = ErrorResponse),
        (status = 404, description = "Task not found", body = ErrorResponse)
    )
)]
pub async fn delete_task(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<serde_json::Value>> {
    auth_user.require_permission("tasks", PermissionAction::Delete)?;
    state.task_service.delete_task(id).await?;
    Ok(Json(json!({ "message": "Task deleted successfully." })))
}

#[utoipa::path(
    get,
    path = "/tasks/view-my-tasks",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    responses(
        (status = 200, description = "Assigned tasks for current user with Redis cache metadata", body = ViewMyTasksResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse)
    )
)]
pub async fn view_my_tasks(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> AppResult<Response> {
    let res = state.task_service.view_my_tasks(auth_user.user_id).await?;
    let hit = res.cache.hit;
    let mut response = Json(res).into_response();
    response.headers_mut().insert(
        HeaderName::from_static("x-cache"),
        HeaderValue::from_static(if hit { "HIT" } else { "MISS" }),
    );
    Ok(response)
}

#[utoipa::path(
    get,
    path = "/tasks/{id}/attachments",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    params(("id" = Uuid, Path, description = "Task UUID")),
    responses(
        (status = 200, description = "List image attachments (tasks:read or assigned user)", body = ListAttachmentsResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden", body = ErrorResponse),
        (status = 404, description = "Task not found", body = ErrorResponse)
    )
)]
pub async fn list_attachments(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<Uuid>,
) -> AppResult<Json<ListAttachmentsResponse>> {
    let can_read_all = auth_user.has_permission("tasks", PermissionAction::Read);
    let res = state
        .task_service
        .list_attachments(id, auth_user.user_id, can_read_all)
        .await?;
    Ok(Json(res))
}

#[utoipa::path(
    post,
    path = "/tasks/{id}/attachments",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    params(("id" = Uuid, Path, description = "Task UUID")),
    responses(
        (status = 201, description = "Image uploaded (multipart field 'file', PNG/JPEG/WebP/GIF <= 5 MB, requires tasks:write)", body = TaskAttachmentResponse),
        (status = 400, description = "Invalid image file", body = ErrorResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing tasks:write permission", body = ErrorResponse),
        (status = 404, description = "Task not found", body = ErrorResponse),
        (status = 409, description = "Maximum attachments per task reached", body = ErrorResponse)
    )
)]
pub async fn upload_attachment(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path(id): Path<Uuid>,
    mut multipart: Multipart,
) -> AppResult<(StatusCode, Json<TaskAttachmentResponse>)> {
    auth_user.require_permission("tasks", PermissionAction::Write)?;

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|e| AppError::BadRequest(format!("Invalid multipart upload: {e}")))?
    {
        if field.name() != Some("file") {
            continue;
        }
        let filename = field.file_name().unwrap_or("image").to_string();
        let data = field
            .bytes()
            .await
            .map_err(|e| AppError::BadRequest(format!("Failed reading uploaded file: {e}")))?;

        if data.len() > MAX_IMAGE_BYTES {
            return Err(AppError::Validation(
                "Image exceeds maximum allowed size of 5 MB.".to_string(),
            ));
        }

        let created = state
            .task_service
            .upload_image_attachment(id, auth_user.user_id, &filename, data.to_vec())
            .await?;
        return Ok((StatusCode::CREATED, Json(created)));
    }

    Err(AppError::Validation(
        "Missing multipart form field 'file'.".to_string(),
    ))
}

#[utoipa::path(
    get,
    path = "/tasks/{id}/attachments/{attachment_id}",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    params(
        ("id" = Uuid, Path, description = "Task UUID"),
        ("attachment_id" = Uuid, Path, description = "Attachment UUID")
    ),
    responses(
        (status = 200, description = "Image bytes (tasks:read or assigned user)"),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden", body = ErrorResponse),
        (status = 404, description = "Attachment not found", body = ErrorResponse)
    )
)]
pub async fn download_attachment(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path((task_id, attachment_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Response> {
    let can_read_all = auth_user.has_permission("tasks", PermissionAction::Read);
    let (meta, bytes) = state
        .task_service
        .read_attachment_bytes(task_id, attachment_id, auth_user.user_id, can_read_all)
        .await?;

    let mut response = (StatusCode::OK, bytes).into_response();
    let headers = response.headers_mut();
    if let Ok(ct) = HeaderValue::from_str(&meta.content_type) {
        headers.insert(CONTENT_TYPE, ct);
    }
    if let Ok(cd) = HeaderValue::from_str(&format!(
        "inline; filename=\"{}\"",
        meta.original_filename.replace('"', "")
    )) {
        headers.insert(CONTENT_DISPOSITION, cd);
    }
    Ok(response)
}

#[utoipa::path(
    delete,
    path = "/tasks/{id}/attachments/{attachment_id}",
    tag = "Tasks",
    security(("bearer_auth" = [])),
    params(
        ("id" = Uuid, Path, description = "Task UUID"),
        ("attachment_id" = Uuid, Path, description = "Attachment UUID")
    ),
    responses(
        (status = 200, description = "Attachment deleted (requires tasks:delete)"),
        (status = 401, description = "Unauthorized", body = ErrorResponse),
        (status = 403, description = "Forbidden — missing tasks:delete permission", body = ErrorResponse),
        (status = 404, description = "Attachment not found", body = ErrorResponse)
    )
)]
pub async fn delete_attachment(
    State(state): State<AppState>,
    auth_user: AuthUser,
    Path((task_id, attachment_id)): Path<(Uuid, Uuid)>,
) -> AppResult<Json<serde_json::Value>> {
    auth_user.require_permission("tasks", PermissionAction::Delete)?;
    state
        .task_service
        .delete_attachment(task_id, attachment_id)
        .await?;
    Ok(Json(
        json!({ "message": "Attachment deleted successfully." }),
    ))
}
