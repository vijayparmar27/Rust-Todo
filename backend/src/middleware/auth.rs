use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use uuid::Uuid;

use crate::dto::{ModulePermission, UserSummaryResponse};
use crate::error::AppError;
use crate::models::PermissionAction;
use crate::repositories::{role_repo, user_repo};
use crate::state::AppState;

/// Authenticated user extracted from `Authorization: Bearer <JWT>`.
#[derive(Debug, Clone)]
pub struct AuthUser {
    pub user_id: Uuid,
    pub email: String,
    pub role: String,
    pub can_manage_workspace: bool,
    pub permissions: Vec<ModulePermission>,
}

impl AuthUser {
    pub fn has_permission(&self, module: &str, action: PermissionAction) -> bool {
        self.permissions.iter().any(|p| {
            p.module == module
                && match action {
                    PermissionAction::Read => p.can_read,
                    PermissionAction::Write => p.can_write,
                    PermissionAction::Delete => p.can_delete,
                }
        })
    }

    pub fn require_permission(
        &self,
        module: &str,
        action: PermissionAction,
    ) -> Result<(), AppError> {
        if self.has_permission(module, action) {
            return Ok(());
        }
        Err(AppError::Forbidden(format!(
            "Forbidden: missing '{module}:{}' permission.",
            action.as_str()
        )))
    }
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let header_value = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or_else(|| AppError::Unauthorized("Missing Authorization header.".to_string()))?;

        let token = header_value
            .strip_prefix("Bearer ")
            .or_else(|| header_value.strip_prefix("bearer "))
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| {
                AppError::Unauthorized("Authorization header must use Bearer scheme.".to_string())
            })?;

        let claims = state.security.verify_jwt(token)?;
        let user_id = Uuid::parse_str(&claims.sub)
            .map_err(|_| AppError::Unauthorized("Invalid user identifier in token.".to_string()))?;

        // Check Redis auth cache first (evicted immediately on role/permission updates)
        // so warm cache hits avoid PostgreSQL completely while preserving live RBAC.
        if let Some(cached) = state.cache.get_auth_user(user_id).await {
            if !cached.permissions.is_empty() {
                return Ok(Self {
                    user_id: cached.id,
                    email: cached.email,
                    role: cached.role,
                    can_manage_workspace: cached.can_manage_workspace,
                    permissions: cached.permissions,
                });
            }
        }

        let ctx = user_repo::find_auth_context_by_id(&state.db, user_id)
            .await?
            .ok_or_else(|| AppError::Unauthorized("User account no longer exists.".to_string()))?;
        let permissions = role_repo::fetch_permissions_for_role_slug(&state.db, &ctx.role).await?;

        let summary = UserSummaryResponse {
            id: ctx.id,
            full_name: ctx.full_name,
            email: ctx.email.clone(),
            role: ctx.role.clone(),
            can_manage_workspace: ctx.can_manage_workspace,
            permissions: permissions.clone(),
        };
        state.cache.set_auth_user(&summary).await;

        Ok(Self {
            user_id: ctx.id,
            email: ctx.email,
            role: ctx.role,
            can_manage_workspace: ctx.can_manage_workspace,
            permissions,
        })
    }
}

/// Authenticated user guaranteed to hold workspace management privileges (`admin`
/// or a dynamic role with `can_manage_workspace = true`).
#[derive(Debug, Clone)]
pub struct RequireAdmin(pub AuthUser);

impl FromRequestParts<AppState> for RequireAdmin {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        if !user.can_manage_workspace {
            return Err(AppError::Forbidden(
                "Forbidden: administrator role is required for this action.".to_string(),
            ));
        }
        Ok(Self(user))
    }
}
