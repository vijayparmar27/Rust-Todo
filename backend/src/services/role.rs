use sqlx::PgPool;
use uuid::Uuid;

use crate::dto::{
    CreateRoleRequest, ListRolesResponse, ModulePermission, RoleResponse, UpdateRoleRequest,
};
use crate::error::{AppError, AppResult};
use crate::models::{normalize_role_slug, RoleWithCountRow};
use crate::repositories::role_repo;
use crate::services::cache::CacheService;

#[derive(Clone)]
pub struct RoleService {
    db: PgPool,
    cache: CacheService,
}

impl RoleService {
    pub fn new(db: PgPool, cache: CacheService) -> Self {
        Self { db, cache }
    }

    pub async fn list_roles(&self) -> AppResult<(ListRolesResponse, bool)> {
        if let Some(cached) = self.cache.get_admin_all_roles().await {
            return Ok((cached, true));
        }

        let rows = role_repo::list_all_with_counts(&self.db).await?;
        let mut perms_map = role_repo::fetch_all_permissions_grouped(&self.db).await?;
        let roles = rows
            .into_iter()
            .map(|row| {
                let perms = perms_map
                    .remove(&row.id)
                    .unwrap_or_else(|| ModulePermission::full_matrix(row.can_manage_workspace));
                to_role_response(row, perms)
            })
            .collect();
        let payload = ListRolesResponse { roles };
        self.cache.set_admin_all_roles(&payload).await;
        Ok((payload, false))
    }

    pub async fn create_role(&self, req: CreateRoleRequest) -> AppResult<RoleResponse> {
        let name = req.name.trim();
        if name.len() < 2 {
            return Err(AppError::Validation(
                "name: must contain at least 2 non-space characters".to_string(),
            ));
        }

        let raw_slug = match req.slug.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(explicit) => explicit,
            None => name,
        };
        let slug = normalize_role_slug(raw_slug).map_err(AppError::Validation)?;

        let permissions = match req.permissions {
            Some(ref list) => role_repo::normalize_permissions(list)?,
            None => ModulePermission::full_matrix(req.can_manage_workspace),
        };
        let can_manage_workspace = req.can_manage_workspace;

        let (created, saved_perms) = role_repo::create_role_tx(
            &self.db,
            &slug,
            name,
            &req.description,
            can_manage_workspace,
            &permissions,
        )
        .await?;
        self.cache.invalidate_admin_all_roles().await;
        Ok(to_role_response(created, saved_perms))
    }

    pub async fn update_role(
        &self,
        role_id: Uuid,
        req: UpdateRoleRequest,
    ) -> AppResult<RoleResponse> {
        if req.name.is_none()
            && req.description.is_none()
            && req.can_manage_workspace.is_none()
            && req.permissions.is_none()
        {
            return Err(AppError::Validation(
                "Provide at least one field to update (name, description, can_manage_workspace, or permissions)."
                    .to_string(),
            ));
        }

        let next_name = match req.name {
            Some(n) => {
                let t = n.trim();
                if t.len() < 2 {
                    return Err(AppError::Validation(
                        "name: must contain at least 2 non-space characters".to_string(),
                    ));
                }
                Some(t.to_string())
            }
            None => None,
        };

        let explicit_perms = match req.permissions {
            Some(ref list) => Some(role_repo::normalize_permissions(list)?),
            None => None,
        };

        let result = role_repo::update_role_tx(
            &self.db,
            role_id,
            next_name,
            req.description,
            req.can_manage_workspace,
            explicit_perms,
        )
        .await?;

        self.cache.invalidate_admin_all_roles().await;
        if result.permission_changed {
            for uid in result.affected_user_ids {
                self.cache.invalidate_auth_user(uid).await;
            }
        }

        Ok(to_role_response(result.role, result.permissions))
    }

    pub async fn delete_role(&self, role_id: Uuid) -> AppResult<()> {
        role_repo::delete_role_tx(&self.db, role_id).await?;
        self.cache.invalidate_admin_all_roles().await;
        Ok(())
    }
}

fn to_role_response(row: RoleWithCountRow, permissions: Vec<ModulePermission>) -> RoleResponse {
    RoleResponse {
        id: row.id,
        slug: row.slug,
        name: row.name,
        description: row.description,
        is_system: row.is_system,
        can_manage_workspace: row.can_manage_workspace,
        permissions,
        user_count: row.user_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
    }
}
