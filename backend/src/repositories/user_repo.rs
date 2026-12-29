use chrono::{DateTime, Utc};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::error::{AppError, AppResult};
use crate::models::UserRow;

/// A role is considered workspace-admin-capable (protected by last-admin and
/// self-demotion guards) when it is the system `admin` role or holds both
/// `users:write` and `roles:write` permissions. Partial roles like `tasks:read`
/// must not satisfy the last-admin check.
const IS_ADMIN_CAPABLE_ROLE_SQL: &str = r#"(
    r.slug = 'admin' OR (
        EXISTS (
            SELECT 1 FROM role_permissions rp
            WHERE rp.role_id = r.id AND rp.module = 'users' AND rp.can_write = TRUE
        )
        AND EXISTS (
            SELECT 1 FROM role_permissions rp
            WHERE rp.role_id = r.id AND rp.module = 'roles' AND rp.can_write = TRUE
        )
    )
)"#;

#[derive(Debug, Clone, FromRow)]
pub struct TeamMemberRow {
    pub id: Uuid,
    pub full_name: String,
    pub email: String,
    pub role: String,
    pub assigned_task_count: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, FromRow)]
pub struct AuthContextRow {
    pub id: Uuid,
    pub full_name: String,
    pub email: String,
    pub role: String,
    pub can_manage_workspace: bool,
}

const TEAM_MEMBER_SELECT: &str = r#"
    SELECT
        u.id,
        u.full_name,
        u.email,
        u.role,
        COUNT(t.id)::BIGINT AS assigned_task_count,
        u.created_at,
        u.updated_at
    FROM users u
    LEFT JOIN tasks t ON t.assigned_to_id = u.id
"#;

pub async fn find_by_email(pool: &PgPool, email: &str) -> AppResult<Option<UserRow>> {
    let normalized = email.trim().to_lowercase();
    let row = sqlx::query_as::<_, UserRow>(
        r#"
        SELECT id, full_name, email, hashed_password, role, created_at, updated_at
        FROM users
        WHERE email = $1
        "#,
    )
    .bind(normalized)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn find_by_id(pool: &PgPool, id: Uuid) -> AppResult<Option<UserRow>> {
    let row = sqlx::query_as::<_, UserRow>(
        r#"
        SELECT id, full_name, email, hashed_password, role, created_at, updated_at
        FROM users
        WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn find_auth_context_by_id(pool: &PgPool, id: Uuid) -> AppResult<Option<AuthContextRow>> {
    let row = sqlx::query_as::<_, AuthContextRow>(
        r#"
        SELECT u.id, u.full_name, u.email, u.role, r.can_manage_workspace
        FROM users u
        INNER JOIN roles r ON r.slug = u.role
        WHERE u.id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn list_all(pool: &PgPool) -> AppResult<Vec<UserRow>> {
    let rows = sqlx::query_as::<_, UserRow>(
        r#"
        SELECT id, full_name, email, hashed_password, role, created_at, updated_at
        FROM users
        ORDER BY role ASC, email ASC
        "#,
    )
    .fetch_all(pool)
    .await?;
    Ok(rows)
}

pub async fn list_all_with_counts(pool: &PgPool) -> AppResult<Vec<TeamMemberRow>> {
    let query = format!(
        "{TEAM_MEMBER_SELECT} GROUP BY u.id ORDER BY u.role ASC, u.full_name ASC, u.email ASC"
    );
    let rows = sqlx::query_as::<_, TeamMemberRow>(&query)
        .fetch_all(pool)
        .await?;
    Ok(rows)
}

pub async fn create_user(
    pool: &PgPool,
    full_name: &str,
    email: &str,
    hashed_password: &str,
    role_slug: &str,
) -> AppResult<TeamMemberRow> {
    let normalized = email.trim().to_lowercase();
    let role = role_slug.trim().to_lowercase();
    let id = Uuid::new_v4();

    let exists: Option<(bool,)> = sqlx::query_as("SELECT TRUE FROM roles WHERE slug = $1")
        .bind(&role)
        .fetch_optional(pool)
        .await?;
    if exists.is_none() {
        return Err(AppError::Validation(format!(
            "role: role '{role}' does not exist"
        )));
    }

    let row = sqlx::query_as::<_, UserRow>(
        r#"
        INSERT INTO users (id, full_name, email, hashed_password, role)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id, full_name, email, hashed_password, role, created_at, updated_at
        "#,
    )
    .bind(id)
    .bind(full_name.trim())
    .bind(&normalized)
    .bind(hashed_password)
    .bind(&role)
    .fetch_one(pool)
    .await
    .map_err(|err| match &err {
        sqlx::Error::Database(db_err) if db_err.code().as_deref() == Some("23505") => {
            AppError::Conflict("A team member with that email address already exists.".to_string())
        }
        _ => AppError::from(err),
    })?;

    Ok(TeamMemberRow {
        id: row.id,
        full_name: row.full_name,
        email: row.email,
        role: row.role,
        assigned_task_count: 0,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}

pub struct UpdateUserResult {
    pub user: TeamMemberRow,
    pub role_changed: bool,
}

pub async fn update_user_tx(
    pool: &PgPool,
    actor_id: Uuid,
    target_id: Uuid,
    full_name: Option<String>,
    role: Option<String>,
) -> AppResult<UpdateUserResult> {
    let mut tx = pool.begin().await?;

    let target_next_role = if let Some(ref r) = role {
        let slug = r.trim().to_lowercase();
        let role_query = format!(
            "SELECT {IS_ADMIN_CAPABLE_ROLE_SQL} AS is_admin FROM roles r WHERE r.slug = $1"
        );
        let role_info: Option<(bool,)> = sqlx::query_as(&role_query)
            .bind(&slug)
            .fetch_optional(&mut *tx)
            .await?;
        let is_admin = role_info
            .ok_or_else(|| AppError::Validation(format!("role: role '{slug}' does not exist")))?
            .0;
        Some((slug, is_admin))
    } else {
        None
    };

    // Lock the target user and all admin-capable users in deterministic ID order
    // so concurrent role updates cannot deadlock or leave zero workspace admins.
    let lock_query = format!(
        r#"
        SELECT u.id, u.full_name, u.role, {IS_ADMIN_CAPABLE_ROLE_SQL} AS is_admin
        FROM users u
        INNER JOIN roles r ON r.slug = u.role
        WHERE u.id = $1 OR {IS_ADMIN_CAPABLE_ROLE_SQL}
        ORDER BY u.id ASC
        FOR UPDATE OF u
        "#
    );
    let locked: Vec<(Uuid, String, String, bool)> = sqlx::query_as(&lock_query)
        .bind(target_id)
        .fetch_all(&mut *tx)
        .await?;

    let (_, curr_name, curr_role_str, curr_is_admin) = locked
        .iter()
        .find(|(id, _, _, _)| *id == target_id)
        .ok_or_else(|| AppError::NotFound(format!("Team member {target_id} not found.")))?;

    let admin_count = locked.iter().filter(|(_, _, _, is_adm)| *is_adm).count();

    let next_name = full_name
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| curr_name.clone());
    let (next_role_str, next_is_admin) =
        target_next_role.unwrap_or_else(|| (curr_role_str.clone(), *curr_is_admin));
    let role_changed = next_role_str != *curr_role_str;

    if *curr_is_admin && !next_is_admin {
        if actor_id == target_id {
            return Err(AppError::BadRequest(
                "You cannot demote your own administrator account.".to_string(),
            ));
        }
        if admin_count <= 1 {
            return Err(AppError::Conflict(
                "Cannot demote the last remaining administrator.".to_string(),
            ));
        }
    }

    sqlx::query(
        r#"
        UPDATE users
        SET full_name = $1,
            role = $2,
            updated_at = NOW()
        WHERE id = $3
        "#,
    )
    .bind(&next_name)
    .bind(&next_role_str)
    .bind(target_id)
    .execute(&mut *tx)
    .await?;

    let select_query = format!("{TEAM_MEMBER_SELECT} WHERE u.id = $1 GROUP BY u.id");
    let updated = sqlx::query_as::<_, TeamMemberRow>(&select_query)
        .bind(target_id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;

    Ok(UpdateUserResult {
        user: updated,
        role_changed,
    })
}

/// Inserts a user idempotently by email. Returns `(user, created)`.
pub async fn upsert_seed_user(
    pool: &PgPool,
    full_name: &str,
    email: &str,
    hashed_password: &str,
    role_slug: &str,
) -> AppResult<(UserRow, bool)> {
    let normalized = email.trim().to_lowercase();
    let id = Uuid::new_v4();

    let inserted = sqlx::query_as::<_, UserRow>(
        r#"
        INSERT INTO users (id, full_name, email, hashed_password, role)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (email) DO NOTHING
        RETURNING id, full_name, email, hashed_password, role, created_at, updated_at
        "#,
    )
    .bind(id)
    .bind(full_name.trim())
    .bind(&normalized)
    .bind(hashed_password)
    .bind(role_slug)
    .fetch_optional(pool)
    .await?;

    if let Some(user) = inserted {
        return Ok((user, true));
    }

    let existing = find_by_email(pool, &normalized)
        .await?
        .ok_or_else(|| anyhow::anyhow!("User disappeared during idempotent seed"))?;
    Ok((existing, false))
}

pub async fn delete_user_tx(pool: &PgPool, actor_id: Uuid, target_id: Uuid) -> AppResult<()> {
    if actor_id == target_id {
        return Err(AppError::BadRequest(
            "You cannot delete your own account.".to_string(),
        ));
    }

    let mut tx = pool.begin().await?;

    let lock_query = format!(
        r#"
        SELECT u.id, {IS_ADMIN_CAPABLE_ROLE_SQL} AS is_admin
        FROM users u
        INNER JOIN roles r ON r.slug = u.role
        WHERE u.id = $1 OR {IS_ADMIN_CAPABLE_ROLE_SQL}
        ORDER BY u.id ASC
        FOR UPDATE OF u
        "#
    );
    let locked: Vec<(Uuid, bool)> = sqlx::query_as(&lock_query)
        .bind(target_id)
        .fetch_all(&mut *tx)
        .await?;

    let (_, is_admin) = locked
        .iter()
        .find(|(id, _)| *id == target_id)
        .ok_or_else(|| AppError::NotFound(format!("Team member {target_id} not found.")))?;
    let admin_count = locked.iter().filter(|(_, cm)| *cm).count();

    if *is_admin && admin_count <= 1 {
        return Err(AppError::Conflict(
            "Cannot delete the last remaining administrator.".to_string(),
        ));
    }

    // Reassigning tasks created_by_id is ON DELETE RESTRICT, so surface a clear 409 if needed.
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(target_id)
        .execute(&mut *tx)
        .await
        .map_err(|err| match &err {
            sqlx::Error::Database(db_err) if db_err.code().as_deref() == Some("23503") => {
                AppError::Conflict(
                    "Cannot delete this user because they created tasks that still exist."
                        .to_string(),
                )
            }
            _ => AppError::from(err),
        })?;

    tx.commit().await?;
    Ok(())
}
