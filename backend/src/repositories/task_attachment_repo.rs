use sqlx::PgPool;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::models::TaskAttachmentRow;

pub const MAX_ATTACHMENTS_PER_TASK: i64 = 10;

pub async fn count_for_task(pool: &PgPool, task_id: Uuid) -> AppResult<i64> {
    let (count,): (i64,) =
        sqlx::query_as("SELECT COUNT(*)::BIGINT FROM task_attachments WHERE task_id = $1")
            .bind(task_id)
            .fetch_one(pool)
            .await?;
    Ok(count)
}

pub async fn list_for_task(pool: &PgPool, task_id: Uuid) -> AppResult<Vec<TaskAttachmentRow>> {
    let rows = sqlx::query_as::<_, TaskAttachmentRow>(
        r#"
        SELECT id, task_id, original_filename, stored_filename, content_type, size_bytes, uploaded_by_id, created_at
        FROM task_attachments
        WHERE task_id = $1
        ORDER BY created_at ASC
        "#,
    )
    .bind(task_id)
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn find_by_id(
    pool: &PgPool,
    task_id: Uuid,
    attachment_id: Uuid,
) -> AppResult<Option<TaskAttachmentRow>> {
    let row = sqlx::query_as::<_, TaskAttachmentRow>(
        r#"
        SELECT id, task_id, original_filename, stored_filename, content_type, size_bytes, uploaded_by_id, created_at
        FROM task_attachments
        WHERE task_id = $1 AND id = $2
        "#,
    )
    .bind(task_id)
    .bind(attachment_id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn list_stored_filenames_for_task(
    pool: &PgPool,
    task_id: Uuid,
) -> AppResult<Vec<String>> {
    let rows: Vec<(String,)> =
        sqlx::query_as("SELECT stored_filename FROM task_attachments WHERE task_id = $1")
            .bind(task_id)
            .fetch_all(pool)
            .await?;
    Ok(rows.into_iter().map(|(s,)| s).collect())
}

#[allow(clippy::too_many_arguments)]
pub async fn create_attachment(
    pool: &PgPool,
    id: Uuid,
    task_id: Uuid,
    original_filename: &str,
    stored_filename: &str,
    content_type: &str,
    size_bytes: i64,
    uploaded_by_id: Uuid,
) -> AppResult<TaskAttachmentRow> {
    let row = sqlx::query_as::<_, TaskAttachmentRow>(
        r#"
        INSERT INTO task_attachments (
            id, task_id, original_filename, stored_filename, content_type, size_bytes, uploaded_by_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING id, task_id, original_filename, stored_filename, content_type, size_bytes, uploaded_by_id, created_at
        "#,
    )
    .bind(id)
    .bind(task_id)
    .bind(original_filename)
    .bind(stored_filename)
    .bind(content_type)
    .bind(size_bytes)
    .bind(uploaded_by_id)
    .fetch_one(pool)
    .await?;
    Ok(row)
}

pub async fn delete_attachment(
    pool: &PgPool,
    task_id: Uuid,
    attachment_id: Uuid,
) -> AppResult<TaskAttachmentRow> {
    let row = sqlx::query_as::<_, TaskAttachmentRow>(
        r#"
        DELETE FROM task_attachments
        WHERE task_id = $1 AND id = $2
        RETURNING id, task_id, original_filename, stored_filename, content_type, size_bytes, uploaded_by_id, created_at
        "#,
    )
    .bind(task_id)
    .bind(attachment_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("Task attachment not found.".to_string()))?;
    Ok(row)
}
