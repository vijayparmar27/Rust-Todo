use std::collections::HashSet;

use sqlx::PgPool;
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::models::{TaskPriority, TaskStatus, TaskWithAssigneeRow};

const TASK_SELECT_JOIN: &str = r#"
    SELECT
        t.id,
        t.title,
        t.description,
        t.status,
        t.priority,
        t.created_by_id,
        creator.email AS created_by_email,
        t.assigned_to_id,
        assignee.email AS assigned_to_email,
        (SELECT COUNT(*)::BIGINT FROM task_attachments ta WHERE ta.task_id = t.id) AS attachment_count,
        t.created_at,
        t.updated_at
    FROM tasks t
    INNER JOIN users creator ON creator.id = t.created_by_id
    LEFT JOIN users assignee ON assignee.id = t.assigned_to_id
"#;

pub async fn create_task(
    pool: &PgPool,
    title: &str,
    description: &str,
    status: TaskStatus,
    priority: TaskPriority,
    created_by_id: Uuid,
    assigned_to_id: Option<Uuid>,
) -> AppResult<TaskWithAssigneeRow> {
    let id = Uuid::new_v4();
    sqlx::query(
        r#"
        INSERT INTO tasks (id, title, description, status, priority, created_by_id, assigned_to_id)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        "#,
    )
    .bind(id)
    .bind(title.trim())
    .bind(description.trim())
    .bind(status.as_str())
    .bind(priority.as_str())
    .bind(created_by_id)
    .bind(assigned_to_id)
    .execute(pool)
    .await?;

    find_by_id(pool, id)
        .await?
        .ok_or_else(|| AppError::Internal(anyhow::anyhow!("Inserted task not found")))
}

pub async fn find_by_id(pool: &PgPool, task_id: Uuid) -> AppResult<Option<TaskWithAssigneeRow>> {
    let query = format!("{TASK_SELECT_JOIN} WHERE t.id = $1");
    let row = sqlx::query_as::<_, TaskWithAssigneeRow>(&query)
        .bind(task_id)
        .fetch_optional(pool)
        .await?;
    Ok(row)
}

pub async fn list_all(pool: &PgPool) -> AppResult<Vec<TaskWithAssigneeRow>> {
    let query = format!(
        "{TASK_SELECT_JOIN} ORDER BY t.created_at ASC, CASE t.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END"
    );
    let rows = sqlx::query_as::<_, TaskWithAssigneeRow>(&query)
        .fetch_all(pool)
        .await?;
    Ok(rows)
}

pub async fn list_assigned_to(pool: &PgPool, user_id: Uuid) -> AppResult<Vec<TaskWithAssigneeRow>> {
    let query = format!(
        "{TASK_SELECT_JOIN} WHERE t.assigned_to_id = $1 ORDER BY CASE t.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.created_at ASC"
    );
    let rows = sqlx::query_as::<_, TaskWithAssigneeRow>(&query)
        .bind(user_id)
        .fetch_all(pool)
        .await?;
    Ok(rows)
}

pub struct AssignResult {
    pub tasks: Vec<TaskWithAssigneeRow>,
    pub affected_user_ids: Vec<Uuid>,
}

/// Assigns tasks atomically in a transaction, returning all affected old + new assignee IDs.
pub async fn assign_tasks_tx(
    pool: &PgPool,
    task_ids: &[Uuid],
    assignee_id: Uuid,
) -> AppResult<AssignResult> {
    let mut tx = pool.begin().await?;

    let existing: Vec<(Uuid, Option<Uuid>)> = sqlx::query_as(
        r#"
        SELECT id, assigned_to_id
        FROM tasks
        WHERE id = ANY($1)
        FOR UPDATE
        "#,
    )
    .bind(task_ids)
    .fetch_all(&mut *tx)
    .await?;

    if existing.len() != task_ids.len() {
        let found_ids: HashSet<Uuid> = existing.iter().map(|(id, _)| *id).collect();
        let missing: Vec<String> = task_ids
            .iter()
            .filter(|id| !found_ids.contains(id))
            .map(ToString::to_string)
            .collect();
        return Err(AppError::NotFound(format!(
            "Task(s) not found: {}",
            missing.join(", ")
        )));
    }

    let mut affected: HashSet<Uuid> = HashSet::new();
    affected.insert(assignee_id);
    for (_, prev_assignee) in &existing {
        if let Some(prev_id) = prev_assignee {
            affected.insert(*prev_id);
        }
    }

    sqlx::query(
        r#"
        UPDATE tasks
        SET assigned_to_id = $1, updated_at = NOW()
        WHERE id = ANY($2)
        "#,
    )
    .bind(assignee_id)
    .bind(task_ids)
    .execute(&mut *tx)
    .await?;

    let select_query = format!(
        "{TASK_SELECT_JOIN} WHERE t.id = ANY($1) ORDER BY CASE t.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, t.created_at ASC"
    );
    let updated_tasks = sqlx::query_as::<_, TaskWithAssigneeRow>(&select_query)
        .bind(task_ids)
        .fetch_all(&mut *tx)
        .await?;

    tx.commit().await?;

    let mut affected_user_ids: Vec<Uuid> = affected.into_iter().collect();
    affected_user_ids.sort();

    Ok(AssignResult {
        tasks: updated_tasks,
        affected_user_ids,
    })
}

pub struct UpdateTaskParams {
    pub title: Option<String>,
    pub description: Option<String>,
    pub status: Option<TaskStatus>,
    pub priority: Option<TaskPriority>,
    pub next_assignee_id: Option<Option<Uuid>>,
}

pub struct UpdateResult {
    pub task: TaskWithAssigneeRow,
    pub affected_user_ids: Vec<Uuid>,
}

pub async fn update_task_tx(
    pool: &PgPool,
    task_id: Uuid,
    params: UpdateTaskParams,
) -> AppResult<UpdateResult> {
    let mut tx = pool.begin().await?;

    let existing: Option<(String, String, String, String, Option<Uuid>)> = sqlx::query_as(
        r#"
        SELECT title, description, status, priority, assigned_to_id
        FROM tasks
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(task_id)
    .fetch_optional(&mut *tx)
    .await?;

    let (curr_title, curr_desc, curr_status, curr_priority, curr_assignee) =
        existing.ok_or_else(|| AppError::NotFound(format!("Task {task_id} not found.")))?;

    let new_title = params
        .title
        .map(|s| s.trim().to_string())
        .unwrap_or(curr_title);
    let new_desc = params
        .description
        .map(|s| s.trim().to_string())
        .unwrap_or(curr_desc);
    let new_status = params
        .status
        .map(|s| s.as_str().to_string())
        .unwrap_or(curr_status);
    let new_priority = params
        .priority
        .map(|p| p.as_str().to_string())
        .unwrap_or(curr_priority);
    let new_assignee = params.next_assignee_id.unwrap_or(curr_assignee);

    let mut affected = HashSet::new();
    if let Some(prev) = curr_assignee {
        affected.insert(prev);
    }
    if let Some(next) = new_assignee {
        affected.insert(next);
    }

    sqlx::query(
        r#"
        UPDATE tasks
        SET title = $1,
            description = $2,
            status = $3,
            priority = $4,
            assigned_to_id = $5,
            updated_at = NOW()
        WHERE id = $6
        "#,
    )
    .bind(new_title)
    .bind(new_desc)
    .bind(new_status)
    .bind(new_priority)
    .bind(new_assignee)
    .bind(task_id)
    .execute(&mut *tx)
    .await?;

    let select_query = format!("{TASK_SELECT_JOIN} WHERE t.id = $1");
    let updated = sqlx::query_as::<_, TaskWithAssigneeRow>(&select_query)
        .bind(task_id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;

    let mut affected_user_ids: Vec<Uuid> = affected.into_iter().collect();
    affected_user_ids.sort();

    Ok(UpdateResult {
        task: updated,
        affected_user_ids,
    })
}

pub async fn delete_task_tx(pool: &PgPool, task_id: Uuid) -> AppResult<Option<Uuid>> {
    let deleted: Option<(Option<Uuid>,)> = sqlx::query_as(
        r#"
        DELETE FROM tasks
        WHERE id = $1
        RETURNING assigned_to_id
        "#,
    )
    .bind(task_id)
    .fetch_optional(pool)
    .await?;

    let prev_assignee = deleted
        .ok_or_else(|| AppError::NotFound(format!("Task {task_id} not found.")))?
        .0;

    Ok(prev_assignee)
}
