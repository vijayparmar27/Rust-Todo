use std::path::{Component, Path, PathBuf};
use std::str::FromStr;
use std::sync::Arc;

use sqlx::PgPool;
use uuid::Uuid;

use crate::config::Config;
use crate::dto::{
    AssignTasksRequest, AssignTasksResponse, CacheMeta, CachedMyTasksPayload, CreateTaskRequest,
    ListAttachmentsResponse, ListTasksResponse, MyTaskItem, MyTasksSummary, MyTasksUser,
    TaskAttachmentResponse, TaskDetailResponse, UpdateTaskRequest, UserSummaryResponse,
    ViewMyTasksResponse,
};
use crate::error::{AppError, AppResult};
use crate::models::{TaskAttachmentRow, TaskPriority, TaskStatus, TaskWithAssigneeRow};
use crate::repositories::task_repo::UpdateTaskParams;
use crate::repositories::{role_repo, task_attachment_repo, task_repo, user_repo};
use crate::services::cache::CacheService;

pub const MAX_IMAGE_BYTES: usize = 5 * 1024 * 1024;

#[derive(Clone)]
pub struct TaskService {
    config: Arc<Config>,
    db: PgPool,
    cache: CacheService,
}

impl TaskService {
    pub fn new(config: Arc<Config>, db: PgPool, cache: CacheService) -> Self {
        Self { config, db, cache }
    }

    pub async fn create_task(
        &self,
        admin_id: Uuid,
        req: CreateTaskRequest,
    ) -> AppResult<TaskDetailResponse> {
        let title = req.title.trim();
        if title.is_empty() {
            return Err(AppError::Validation(
                "title: task title cannot be blank".to_string(),
            ));
        }

        if let Some(assignee_id) = req.assigned_to_id {
            user_repo::find_by_id(&self.db, assignee_id)
                .await?
                .ok_or_else(|| AppError::NotFound(format!("Assignee {assignee_id} not found.")))?;
        }

        let row = task_repo::create_task(
            &self.db,
            title,
            &req.description,
            req.status,
            req.priority,
            admin_id,
            req.assigned_to_id,
        )
        .await?;

        self.cache.invalidate_admin_all_tasks().await;
        if let Some(assignee_id) = row.assigned_to_id {
            self.cache.invalidate_users_tasks(&[assignee_id]).await;
            self.cache.invalidate_admin_all_users().await;
        }

        to_task_detail(row)
    }

    pub async fn list_all_tasks(&self) -> AppResult<(ListTasksResponse, bool)> {
        if let Some(cached) = self.cache.get_admin_all_tasks().await {
            return Ok((cached, true));
        }
        let rows = task_repo::list_all(&self.db).await?;
        let tasks: Vec<TaskDetailResponse> = rows
            .into_iter()
            .map(to_task_detail)
            .collect::<AppResult<_>>()?;
        let total = tasks.len();
        let payload = ListTasksResponse { tasks, total };
        self.cache.set_admin_all_tasks(&payload).await;
        Ok((payload, false))
    }

    pub async fn assign_tasks(&self, req: AssignTasksRequest) -> AppResult<AssignTasksResponse> {
        let mut seen = std::collections::HashSet::new();
        let unique_task_ids: Vec<Uuid> = req
            .task_ids
            .into_iter()
            .filter(|id| seen.insert(*id))
            .collect();

        if unique_task_ids.is_empty() {
            return Err(AppError::Validation(
                "task_ids: at least one task ID is required".to_string(),
            ));
        }

        let assignee = match (req.assignee_id, req.assignee_email.as_deref()) {
            (Some(id), _) => user_repo::find_by_id(&self.db, id).await?,
            (None, Some(email)) => user_repo::find_by_email(&self.db, email).await?,
            (None, None) => {
                return Err(AppError::Validation(
                    "Either assignee_id or assignee_email must be provided.".to_string(),
                ))
            }
        }
        .ok_or_else(|| AppError::NotFound("Target assignee user not found.".to_string()))?;

        let result = task_repo::assign_tasks_tx(&self.db, &unique_task_ids, assignee.id).await?;

        self.cache
            .invalidate_users_tasks(&result.affected_user_ids)
            .await;
        self.cache.invalidate_admin_all_tasks().await;
        self.cache.invalidate_admin_all_users().await;

        let assigned_tasks = result
            .tasks
            .into_iter()
            .map(to_task_detail)
            .collect::<AppResult<_>>()?;

        let assignee_ctx = user_repo::find_auth_context_by_id(&self.db, assignee.id)
            .await?
            .ok_or_else(|| AppError::NotFound("Target assignee user not found.".to_string()))?;
        let assignee_permissions =
            role_repo::fetch_permissions_for_role_slug(&self.db, &assignee_ctx.role).await?;
        let assignee_summary = UserSummaryResponse {
            id: assignee_ctx.id,
            full_name: assignee_ctx.full_name,
            email: assignee_ctx.email,
            role: assignee_ctx.role,
            can_manage_workspace: assignee_ctx.can_manage_workspace,
            permissions: assignee_permissions,
        };

        Ok(AssignTasksResponse {
            message: format!(
                "Assigned {} task(s) to {}.",
                unique_task_ids.len(),
                assignee_summary.email
            ),
            assignee: assignee_summary,
            assigned_tasks,
            invalidated_user_ids: result.affected_user_ids,
        })
    }

    pub async fn update_task(
        &self,
        task_id: Uuid,
        req: UpdateTaskRequest,
    ) -> AppResult<TaskDetailResponse> {
        if let Some(ref title) = req.title {
            if title.trim().is_empty() {
                return Err(AppError::Validation(
                    "title: task title cannot be blank".to_string(),
                ));
            }
        }

        let next_assignee_id = if req.clear_assignee {
            Some(None)
        } else if let Some(uid) = req.assigned_to_id {
            user_repo::find_by_id(&self.db, uid)
                .await?
                .ok_or_else(|| AppError::NotFound(format!("Assignee {uid} not found.")))?;
            Some(Some(uid))
        } else {
            None
        };

        let result = task_repo::update_task_tx(
            &self.db,
            task_id,
            UpdateTaskParams {
                title: req.title,
                description: req.description,
                status: req.status,
                priority: req.priority,
                next_assignee_id,
            },
        )
        .await?;

        let assignee_changed = next_assignee_id.is_some();
        self.cache
            .invalidate_users_tasks(&result.affected_user_ids)
            .await;
        self.cache.invalidate_admin_all_tasks().await;
        if assignee_changed {
            self.cache.invalidate_admin_all_users().await;
        }

        to_task_detail(result.task)
    }

    pub async fn delete_task(&self, task_id: Uuid) -> AppResult<()> {
        let stored_files =
            task_attachment_repo::list_stored_filenames_for_task(&self.db, task_id).await?;
        let prev_assignee = task_repo::delete_task_tx(&self.db, task_id).await?;

        for filename in stored_files {
            self.remove_disk_file(&filename).await;
        }

        self.cache.invalidate_admin_all_tasks().await;
        if let Some(uid) = prev_assignee {
            self.cache.invalidate_users_tasks(&[uid]).await;
            self.cache.invalidate_admin_all_users().await;
        }
        Ok(())
    }

    pub async fn view_my_tasks(&self, user_id: Uuid) -> AppResult<ViewMyTasksResponse> {
        if let Some(cached) = self.cache.get_my_tasks(user_id).await {
            return Ok(ViewMyTasksResponse {
                user: cached.user,
                tasks: cached.tasks,
                summary: cached.summary,
                cache: CacheMeta { hit: true },
            });
        }

        let user = user_repo::find_by_id(&self.db, user_id)
            .await?
            .ok_or_else(|| AppError::NotFound("User not found.".to_string()))?;

        let rows = task_repo::list_assigned_to(&self.db, user_id).await?;
        let mut tasks = Vec::with_capacity(rows.len());
        for row in rows {
            let status = TaskStatus::from_str(&row.status)
                .map_err(|e| AppError::Internal(anyhow::anyhow!(e)))?;
            let priority = TaskPriority::from_str(&row.priority)
                .map_err(|e| AppError::Internal(anyhow::anyhow!(e)))?;
            tasks.push(MyTaskItem {
                id: row.id,
                title: row.title,
                status,
                priority,
                assigned_to: row.assigned_to_email.unwrap_or_else(|| user.email.clone()),
            });
        }

        let payload = CachedMyTasksPayload {
            user: MyTasksUser {
                email: user.email,
                role: user.role,
            },
            summary: MyTasksSummary {
                total_assigned_tasks: tasks.len(),
            },
            tasks,
        };

        self.cache.set_my_tasks(user_id, &payload).await;

        Ok(ViewMyTasksResponse {
            user: payload.user,
            tasks: payload.tasks,
            summary: payload.summary,
            cache: CacheMeta { hit: false },
        })
    }

    // --- Task Image Attachments ---

    pub async fn ensure_can_view_task(
        &self,
        task_id: Uuid,
        viewer_id: Uuid,
        has_tasks_read: bool,
    ) -> AppResult<TaskWithAssigneeRow> {
        let task = task_repo::find_by_id(&self.db, task_id)
            .await?
            .ok_or_else(|| AppError::NotFound(format!("Task {task_id} not found.")))?;
        if has_tasks_read || task.assigned_to_id == Some(viewer_id) {
            return Ok(task);
        }
        Err(AppError::Forbidden(
            "Forbidden: you do not have permission to view attachments for this task.".to_string(),
        ))
    }

    pub async fn list_attachments(
        &self,
        task_id: Uuid,
        viewer_id: Uuid,
        has_tasks_read: bool,
    ) -> AppResult<ListAttachmentsResponse> {
        self.ensure_can_view_task(task_id, viewer_id, has_tasks_read)
            .await?;
        let rows = task_attachment_repo::list_for_task(&self.db, task_id).await?;
        Ok(ListAttachmentsResponse {
            attachments: rows.into_iter().map(to_attachment_response).collect(),
        })
    }

    pub async fn upload_image_attachment(
        &self,
        task_id: Uuid,
        uploader_id: Uuid,
        raw_filename: &str,
        bytes: Vec<u8>,
    ) -> AppResult<TaskAttachmentResponse> {
        task_repo::find_by_id(&self.db, task_id)
            .await?
            .ok_or_else(|| AppError::NotFound(format!("Task {task_id} not found.")))?;

        if bytes.is_empty() {
            return Err(AppError::Validation(
                "Uploaded image file is empty.".to_string(),
            ));
        }
        if bytes.len() > MAX_IMAGE_BYTES {
            return Err(AppError::Validation(
                "Image exceeds maximum allowed size of 5 MB.".to_string(),
            ));
        }

        let (mime, ext) = detect_image_type(&bytes).ok_or_else(|| {
            AppError::Validation(
                "Unsupported file type. Only valid PNG, JPEG, WebP, and GIF images are allowed."
                    .to_string(),
            )
        })?;

        let existing_count = task_attachment_repo::count_for_task(&self.db, task_id).await?;
        if existing_count >= task_attachment_repo::MAX_ATTACHMENTS_PER_TASK {
            return Err(AppError::Conflict(format!(
                "Maximum of {} images per task reached.",
                task_attachment_repo::MAX_ATTACHMENTS_PER_TASK
            )));
        }

        let attachment_id = Uuid::new_v4();
        let stored_filename = format!("{attachment_id}.{ext}");
        let original_filename = sanitize_original_filename(raw_filename, ext);

        let uploads_dir = PathBuf::from(&self.config.uploads_dir);
        tokio::fs::create_dir_all(&uploads_dir).await.map_err(|e| {
            AppError::Internal(anyhow::anyhow!("Failed to create uploads dir: {e}"))
        })?;

        let target_path = safe_join_filename(&uploads_dir, &stored_filename)?;
        tokio::fs::write(&target_path, &bytes)
            .await
            .map_err(|e| AppError::Internal(anyhow::anyhow!("Failed to save image file: {e}")))?;

        let created = match task_attachment_repo::create_attachment(
            &self.db,
            attachment_id,
            task_id,
            &original_filename,
            &stored_filename,
            mime,
            bytes.len() as i64,
            uploader_id,
        )
        .await
        {
            Ok(row) => row,
            Err(err) => {
                let _ = tokio::fs::remove_file(&target_path).await;
                return Err(err);
            }
        };

        self.cache.invalidate_admin_all_tasks().await;
        Ok(to_attachment_response(created))
    }

    pub async fn read_attachment_bytes(
        &self,
        task_id: Uuid,
        attachment_id: Uuid,
        viewer_id: Uuid,
        has_tasks_read: bool,
    ) -> AppResult<(TaskAttachmentResponse, Vec<u8>)> {
        self.ensure_can_view_task(task_id, viewer_id, has_tasks_read)
            .await?;

        let row = task_attachment_repo::find_by_id(&self.db, task_id, attachment_id)
            .await?
            .ok_or_else(|| AppError::NotFound("Task attachment not found.".to_string()))?;

        let uploads_dir = PathBuf::from(&self.config.uploads_dir);
        let target_path = safe_join_filename(&uploads_dir, &row.stored_filename)?;
        let bytes = tokio::fs::read(&target_path)
            .await
            .map_err(|_| AppError::NotFound("Stored image file is missing.".to_string()))?;

        Ok((to_attachment_response(row), bytes))
    }

    pub async fn delete_attachment(&self, task_id: Uuid, attachment_id: Uuid) -> AppResult<()> {
        let deleted =
            task_attachment_repo::delete_attachment(&self.db, task_id, attachment_id).await?;
        self.remove_disk_file(&deleted.stored_filename).await;
        self.cache.invalidate_admin_all_tasks().await;
        Ok(())
    }

    async fn remove_disk_file(&self, stored_filename: &str) {
        let uploads_dir = PathBuf::from(&self.config.uploads_dir);
        if let Ok(path) = safe_join_filename(&uploads_dir, stored_filename) {
            if let Err(err) = tokio::fs::remove_file(&path).await {
                if err.kind() != std::io::ErrorKind::NotFound {
                    tracing::warn!(error = ?err, ?path, "Failed to delete stored attachment file");
                }
            }
        }
    }
}

/// Validates actual image magic bytes instead of trusting client filename or MIME header.
/// Intentionally rejects SVG to prevent stored XSS.
pub fn detect_image_type(bytes: &[u8]) -> Option<(&'static str, &'static str)> {
    if bytes.len() >= 8 && bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        return Some(("image/png", "png"));
    }
    if bytes.len() >= 3 && bytes.starts_with(b"\xFF\xD8\xFF") {
        return Some(("image/jpeg", "jpg"));
    }
    if bytes.len() >= 6 && (bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a")) {
        return Some(("image/gif", "gif"));
    }
    if bytes.len() >= 12 && bytes.starts_with(b"RIFF") && &bytes[8..12] == b"WEBP" {
        return Some(("image/webp", "webp"));
    }
    None
}

fn sanitize_original_filename(raw: &str, fallback_ext: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("image");
    let cleaned: String = base
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-' || *c == '_' || *c == ' ')
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        format!("image.{fallback_ext}")
    } else if trimmed.len() > 120 {
        trimmed[..120].to_string()
    } else {
        trimmed.to_string()
    }
}

fn safe_join_filename(dir: &Path, filename: &str) -> AppResult<PathBuf> {
    let mut components = Path::new(filename).components();
    match (components.next(), components.next()) {
        (Some(Component::Normal(name)), None) => Ok(dir.join(name)),
        _ => Err(AppError::BadRequest(
            "Invalid storage filename.".to_string(),
        )),
    }
}

fn to_attachment_response(row: TaskAttachmentRow) -> TaskAttachmentResponse {
    TaskAttachmentResponse {
        id: row.id,
        task_id: row.task_id,
        original_filename: row.original_filename,
        content_type: row.content_type,
        size_bytes: row.size_bytes,
        uploaded_by_id: row.uploaded_by_id,
        url: format!("/tasks/{}/attachments/{}", row.task_id, row.id),
        created_at: row.created_at,
    }
}

fn to_task_detail(row: TaskWithAssigneeRow) -> AppResult<TaskDetailResponse> {
    let status =
        TaskStatus::from_str(&row.status).map_err(|e| AppError::Internal(anyhow::anyhow!(e)))?;
    let priority = TaskPriority::from_str(&row.priority)
        .map_err(|e| AppError::Internal(anyhow::anyhow!(e)))?;

    Ok(TaskDetailResponse {
        id: row.id,
        title: row.title,
        description: row.description,
        status,
        priority,
        created_by_id: row.created_by_id,
        created_by_email: row.created_by_email,
        assigned_to_id: row.assigned_to_id,
        assigned_to: row.assigned_to_email,
        attachment_count: row.attachment_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_valid_image_magic_bytes_and_rejects_svg_or_script() {
        assert_eq!(
            detect_image_type(b"\x89PNG\r\n\x1a\n\x00\x00"),
            Some(("image/png", "png"))
        );
        assert_eq!(
            detect_image_type(b"\xFF\xD8\xFF\xE0abcd"),
            Some(("image/jpeg", "jpg"))
        );
        assert_eq!(
            detect_image_type(b"GIF89a\x01\x00"),
            Some(("image/gif", "gif"))
        );
        assert_eq!(
            detect_image_type(b"RIFF\x24\x00\x00\x00WEBP"),
            Some(("image/webp", "webp"))
        );
        assert_eq!(
            detect_image_type(b"<svg xmlns='http://www.w3.org/2000/svg'></svg>"),
            None
        );
        assert_eq!(detect_image_type(b"#!/bin/sh\necho hi"), None);
    }

    #[test]
    fn sanitizes_filename_and_blocks_path_traversal() {
        assert_eq!(
            sanitize_original_filename("../../evil\"<>.png", "png"),
            "evil.png"
        );
        assert!(safe_join_filename(Path::new("/tmp"), "../secret").is_err());
        assert!(safe_join_filename(Path::new("/tmp"), "sub/file.png").is_err());
        assert!(safe_join_filename(Path::new("/tmp"), "safe.png").is_ok());
    }
}
