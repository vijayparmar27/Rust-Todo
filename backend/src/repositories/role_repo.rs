use std::collections::HashMap;

use sqlx::PgPool;
use uuid::Uuid;

use crate::dto::ModulePermission;
use crate::error::{AppError, AppResult};
use crate::models::{RolePermissionRow, RoleRow, RoleWithCountRow, PERMISSION_MODULES, ROLE_ADMIN};

const ROLE_SELECT_WITH_COUNTS: &str = r#"
    SELECT
        r.id,
        r.slug,
        r.name,
        r.description,
        r.is_system,
        r.can_manage_workspace,
        COUNT(u.id)::BIGINT AS user_count,
        r.created_at,
        r.updated_at
    FROM roles r
    LEFT JOIN users u ON u.role = r.slug
"#;

pub fn normalize_permissions(input: &[ModulePermission]) -> AppResult<Vec<ModulePermission>> {
    let mut map: HashMap<String, (bool, bool, bool)> = HashMap::new();
    for item in input {
        let module = item.module.trim().to_lowercase();
        if !PERMISSION_MODULES.contains(&module.as_str()) {
            return Err(AppError::Validation(format!(
                "permissions: unknown module '{module}' (allowed: tasks, users, roles)"
            )));
        }
        map.insert(module, (item.can_read, item.can_write, item.can_delete));
    }

    Ok(PERMISSION_MODULES
        .iter()
        .map(|module| {
            let (can_read, can_write, can_delete) =
                map.get(*module).copied().unwrap_or((false, false, false));
            ModulePermission {
                module: (*module).to_string(),
                can_read,
                can_write,
                can_delete,
            }
        })
        .collect())
}

pub async fn fetch_permissions_for_role(
    pool: &PgPool,
    role_id: Uuid,
) -> AppResult<Vec<ModulePermission>> {
    let rows = sqlx::query_as::<_, RolePermissionRow>(
        r#"
        SELECT role_id, module, can_read, can_write, can_delete
        FROM role_permissions
        WHERE role_id = $1
        "#,
    )
    .bind(role_id)
    .fetch_all(pool)
    .await?;

    Ok(rows_to_matrix(&rows))
}

pub async fn fetch_permissions_for_role_slug(
    pool: &PgPool,
    role_slug: &str,
) -> AppResult<Vec<ModulePermission>> {
    let rows = sqlx::query_as::<_, RolePermissionRow>(
        r#"
        SELECT rp.role_id, rp.module, rp.can_read, rp.can_write, rp.can_delete
        FROM role_permissions rp
        INNER JOIN roles r ON r.id = rp.role_id
        WHERE r.slug = $1
        "#,
    )
    .bind(role_slug)
    .fetch_all(pool)
    .await?;

    Ok(rows_to_matrix(&rows))
}

pub async fn fetch_all_permissions_grouped(
    pool: &PgPool,
) -> AppResult<HashMap<Uuid, Vec<ModulePermission>>> {
    let rows = sqlx::query_as::<_, RolePermissionRow>(
        r#"
        SELECT role_id, module, can_read, can_write, can_delete
        FROM role_permissions
        "#,
    )
    .fetch_all(pool)
    .await?;

    let mut by_role: HashMap<Uuid, Vec<RolePermissionRow>> = HashMap::new();
    for row in rows {
        by_role.entry(row.role_id).or_default().push(row);
    }

    Ok(by_role
        .into_iter()
        .map(|(role_id, list)| (role_id, rows_to_matrix(&list)))
        .collect())
}

fn rows_to_matrix(rows: &[RolePermissionRow]) -> Vec<ModulePermission> {
    PERMISSION_MODULES
        .iter()
        .map(|module| {
            let found = rows.iter().find(|r| r.module == *module);
            ModulePermission {
                module: (*module).to_string(),
                can_read: found.is_some_and(|r| r.can_read),
                can_write: found.is_some_and(|r| r.can_write),
                can_delete: found.is_some_and(|r| r.can_delete),
            }
        })
        .collect()
}

pub async fn list_all_with_counts(pool: &PgPool) -> AppResult<Vec<RoleWithCountRow>> {
    let query = format!(
        "{ROLE_SELECT_WITH_COUNTS} GROUP BY r.id ORDER BY r.is_system DESC, r.can_manage_workspace DESC, r.name ASC"
    );
    let rows = sqlx::query_as::<_, RoleWithCountRow>(&query)
        .fetch_all(pool)
        .await?;
    Ok(rows)
}

pub async fn create_role_tx(
    pool: &PgPool,
    slug: &str,
    name: &str,
    description: &str,
    can_manage_workspace: bool,
    permissions: &[ModulePermission],
) -> AppResult<(RoleWithCountRow, Vec<ModulePermission>)> {
    let mut tx = pool.begin().await?;
    let id = Uuid::new_v4();

    let row = sqlx::query_as::<_, RoleRow>(
        r#"
        INSERT INTO roles (id, slug, name, description, is_system, can_manage_workspace)
        VALUES ($1, $2, $3, $4, FALSE, $5)
        RETURNING id, slug, name, description, is_system, can_manage_workspace, created_at, updated_at
        "#,
    )
    .bind(id)
    .bind(slug)
    .bind(name.trim())
    .bind(description.trim())
    .bind(can_manage_workspace)
    .fetch_one(&mut *tx)
    .await
    .map_err(|err| match &err {
        sqlx::Error::Database(db_err) if db_err.code().as_deref() == Some("23505") => {
            AppError::Conflict(format!("A role with slug '{slug}' already exists."))
        }
        _ => AppError::from(err),
    })?;

    for perm in permissions {
        sqlx::query(
            r#"
            INSERT INTO role_permissions (role_id, module, can_read, can_write, can_delete)
            VALUES ($1, $2, $3, $4, $5)
            "#,
        )
        .bind(id)
        .bind(&perm.module)
        .bind(perm.can_read)
        .bind(perm.can_write)
        .bind(perm.can_delete)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    Ok((
        RoleWithCountRow {
            id: row.id,
            slug: row.slug,
            name: row.name,
            description: row.description,
            is_system: row.is_system,
            can_manage_workspace: row.can_manage_workspace,
            user_count: 0,
            created_at: row.created_at,
            updated_at: row.updated_at,
        },
        permissions.to_vec(),
    ))
}

pub struct UpdateRoleResult {
    pub role: RoleWithCountRow,
    pub permissions: Vec<ModulePermission>,
    pub permission_changed: bool,
    pub affected_user_ids: Vec<Uuid>,
}

pub async fn update_role_tx(
    pool: &PgPool,
    role_id: Uuid,
    name: Option<String>,
    description: Option<String>,
    can_manage_workspace: Option<bool>,
    explicit_permissions: Option<Vec<ModulePermission>>,
) -> AppResult<UpdateRoleResult> {
    let mut tx = pool.begin().await?;

    let existing = sqlx::query_as::<_, RoleRow>(
        r#"
        SELECT id, slug, name, description, is_system, can_manage_workspace, created_at, updated_at
        FROM roles
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(role_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound(format!("Role {role_id} not found.")))?;

    let current_rows = sqlx::query_as::<_, RolePermissionRow>(
        r#"
        SELECT role_id, module, can_read, can_write, can_delete
        FROM role_permissions
        WHERE role_id = $1
        "#,
    )
    .bind(role_id)
    .fetch_all(&mut *tx)
    .await?;
    let current_perms = rows_to_matrix(&current_rows);

    let next_name = name
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| existing.name.clone());
    let next_desc = description
        .map(|s| s.trim().to_string())
        .unwrap_or_else(|| existing.description.clone());

    let next_perms = if let Some(perms) = explicit_permissions {
        perms
    } else if let Some(flag) = can_manage_workspace {
        if flag != existing.can_manage_workspace {
            ModulePermission::full_matrix(flag)
        } else {
            current_perms.clone()
        }
    } else {
        current_perms.clone()
    };

    let next_can_manage = can_manage_workspace.unwrap_or(existing.can_manage_workspace);

    if existing.slug == ROLE_ADMIN {
        let missing_any = next_perms
            .iter()
            .any(|p| !p.can_read || !p.can_write || !p.can_delete);
        if !next_can_manage || missing_any {
            return Err(AppError::BadRequest(
                "System 'admin' role must retain full read, write, and delete permissions."
                    .to_string(),
            ));
        }
    }

    let perms_changed = next_perms.iter().any(|next| {
        current_perms
            .iter()
            .find(|curr| curr.module == next.module)
            .is_none_or(|curr| {
                curr.can_read != next.can_read
                    || curr.can_write != next.can_write
                    || curr.can_delete != next.can_delete
            })
    });
    let permission_changed = perms_changed || next_can_manage != existing.can_manage_workspace;

    sqlx::query(
        r#"
        UPDATE roles
        SET name = $1,
            description = $2,
            can_manage_workspace = $3,
            updated_at = NOW()
        WHERE id = $4
        "#,
    )
    .bind(&next_name)
    .bind(&next_desc)
    .bind(next_can_manage)
    .bind(role_id)
    .execute(&mut *tx)
    .await?;

    for perm in &next_perms {
        sqlx::query(
            r#"
            INSERT INTO role_permissions (role_id, module, can_read, can_write, can_delete, updated_at)
            VALUES ($1, $2, $3, $4, $5, NOW())
            ON CONFLICT (role_id, module)
            DO UPDATE SET
                can_read = EXCLUDED.can_read,
                can_write = EXCLUDED.can_write,
                can_delete = EXCLUDED.can_delete,
                updated_at = NOW()
            "#,
        )
        .bind(role_id)
        .bind(&perm.module)
        .bind(perm.can_read)
        .bind(perm.can_write)
        .bind(perm.can_delete)
        .execute(&mut *tx)
        .await?;
    }

    let affected_user_ids: Vec<Uuid> = if permission_changed {
        let rows: Vec<(Uuid,)> = sqlx::query_as("SELECT id FROM users WHERE role = $1")
            .bind(&existing.slug)
            .fetch_all(&mut *tx)
            .await?;
        rows.into_iter().map(|(id,)| id).collect()
    } else {
        Vec::new()
    };

    let select_query = format!("{ROLE_SELECT_WITH_COUNTS} WHERE r.id = $1 GROUP BY r.id");
    let updated = sqlx::query_as::<_, RoleWithCountRow>(&select_query)
        .bind(role_id)
        .fetch_one(&mut *tx)
        .await?;

    tx.commit().await?;

    Ok(UpdateRoleResult {
        role: updated,
        permissions: next_perms,
        permission_changed,
        affected_user_ids,
    })
}

pub async fn delete_role_tx(pool: &PgPool, role_id: Uuid) -> AppResult<RoleRow> {
    let mut tx = pool.begin().await?;

    let existing = sqlx::query_as::<_, RoleRow>(
        r#"
        SELECT id, slug, name, description, is_system, can_manage_workspace, created_at, updated_at
        FROM roles
        WHERE id = $1
        FOR UPDATE
        "#,
    )
    .bind(role_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound(format!("Role {role_id} not found.")))?;

    if existing.is_system {
        return Err(AppError::BadRequest(format!(
            "System role '{}' cannot be deleted.",
            existing.slug
        )));
    }

    let (count,): (i64,) = sqlx::query_as("SELECT COUNT(*)::BIGINT FROM users WHERE role = $1")
        .bind(&existing.slug)
        .fetch_one(&mut *tx)
        .await?;
    if count > 0 {
        return Err(AppError::Conflict(format!(
            "Cannot delete role '{}' because {} user(s) are assigned to it. Reassign them first.",
            existing.slug, count
        )));
    }

    sqlx::query("DELETE FROM roles WHERE id = $1")
        .bind(role_id)
        .execute(&mut *tx)
        .await?;

    tx.commit().await?;
    Ok(existing)
}
