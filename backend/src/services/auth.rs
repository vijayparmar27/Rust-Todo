use std::sync::Arc;

use chrono::{Duration, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::config::Config;
use crate::dto::{
    CreateUserRequest, DevEmailLogResponse, LoginRequest, LoginResponse, TeamMemberResponse,
    UpdateUserRequest, UserSummaryResponse, Verify2faRequest, Verify2faResponse,
};
use crate::error::{AppError, AppResult};
use crate::repositories::user_repo::TeamMemberRow;
use crate::repositories::{auth_repo, role_repo, user_repo};
use crate::services::cache::CacheService;
use crate::services::email::EmailService;
use crate::services::security::SecurityService;

#[derive(Clone)]
pub struct AuthService {
    config: Arc<Config>,
    db: PgPool,
    cache: CacheService,
    security: SecurityService,
    email: EmailService,
}

impl AuthService {
    pub fn new(
        config: Arc<Config>,
        db: PgPool,
        cache: CacheService,
        security: SecurityService,
        email: EmailService,
    ) -> Self {
        Self {
            config,
            db,
            cache,
            security,
            email,
        }
    }

    pub async fn start_login(&self, req: LoginRequest) -> AppResult<LoginResponse> {
        let email = req.email.trim().to_lowercase();
        let allowed = self
            .cache
            .check_rate_limit(&format!("login:email:{email}"), 10, 60)
            .await;
        if !allowed {
            return Err(AppError::TooManyRequests(
                "Too many login attempts. Please wait a minute and try again.".to_string(),
            ));
        }

        let user = match user_repo::find_by_email(&self.db, &email).await? {
            Some(user) => user,
            None => {
                // Equalize timing to avoid revealing whether an email is registered.
                self.security.verify_dummy_secret(req.password).await;
                return Err(AppError::Unauthorized(
                    "Invalid email or password.".to_string(),
                ));
            }
        };

        let password_ok = self
            .security
            .verify_secret(req.password, user.hashed_password.clone())
            .await?;
        if !password_ok {
            return Err(AppError::Unauthorized(
                "Invalid email or password.".to_string(),
            ));
        }

        // Revoke any older unconsumed challenges so only the newest OTP is valid.
        auth_repo::revoke_open_challenges_for_user(&self.db, user.id).await?;

        let otp_code = match self.config.active_dev_static_2fa_code() {
            Some(static_code) => static_code.to_string(),
            None => SecurityService::generate_otp_code(),
        };
        let code_hash = self.security.hash_secret(otp_code.clone()).await?;
        let expires_at = Utc::now() + Duration::seconds(self.config.otp_expires_in_seconds);

        let challenge =
            auth_repo::create_challenge(&self.db, user.id, &code_hash, expires_at).await?;

        self.email
            .send_2fa_code(&user.email, challenge.id, &otp_code, expires_at)
            .await?;

        Ok(LoginResponse {
            login_challenge_id: challenge.id,
            email: user.email,
            expires_in_seconds: self.config.otp_expires_in_seconds,
            message: "Two-factor verification code sent. Verify via POST /auth/verify-2fa to receive a JWT.".to_string(),
        })
    }

    pub async fn verify_2fa(&self, req: Verify2faRequest) -> AppResult<Verify2faResponse> {
        let allowed = self
            .cache
            .check_rate_limit(&format!("verify:cid:{}", req.login_challenge_id), 20, 60)
            .await;
        if !allowed {
            return Err(AppError::TooManyRequests(
                "Too many verification attempts. Please start login again.".to_string(),
            ));
        }

        let code = req.code.trim();
        if code.len() != 6 || !code.chars().all(|c| c.is_ascii_digit()) {
            return Err(AppError::Validation(
                "code: verification code must be 6 numeric digits".to_string(),
            ));
        }

        let challenge = auth_repo::find_challenge_by_id(&self.db, req.login_challenge_id)
            .await?
            .ok_or_else(|| {
                AppError::Unauthorized("Invalid or unknown login challenge.".to_string())
            })?;

        if challenge.used_at.is_some() {
            return Err(AppError::Unauthorized(
                "Verification code has already been used.".to_string(),
            ));
        }

        if challenge.expires_at <= Utc::now() {
            return Err(AppError::Unauthorized(
                "Verification code has expired. Please start login again.".to_string(),
            ));
        }

        if challenge.attempts >= self.config.otp_max_attempts {
            return Err(AppError::TooManyRequests(
                "Maximum verification attempts exceeded. Please start login again.".to_string(),
            ));
        }

        let code_matches = self
            .security
            .verify_secret(code.to_string(), challenge.code_hash)
            .await?;

        if !code_matches {
            auth_repo::increment_challenge_attempts(
                &self.db,
                challenge.id,
                self.config.otp_max_attempts,
            )
            .await?;
            return Err(AppError::Unauthorized(
                "Invalid verification code.".to_string(),
            ));
        }

        // Atomic single-use update prevents concurrent replay attacks.
        let consumed_user_id = auth_repo::consume_challenge_atomic(
            &self.db,
            challenge.id,
            self.config.otp_max_attempts,
        )
        .await?
        .ok_or_else(|| {
            AppError::Unauthorized(
                "Verification code is expired, locked, or already used.".to_string(),
            )
        })?;

        let ctx = user_repo::find_auth_context_by_id(&self.db, consumed_user_id)
            .await?
            .ok_or_else(|| AppError::Unauthorized("User no longer exists.".to_string()))?;
        let permissions = role_repo::fetch_permissions_for_role_slug(&self.db, &ctx.role).await?;

        // Remove ephemeral dev email preview immediately after successful consumption.
        self.cache
            .delete_dev_email_log(&ctx.email, challenge.id)
            .await;

        let user_summary = UserSummaryResponse {
            id: ctx.id,
            full_name: ctx.full_name,
            email: ctx.email,
            role: ctx.role,
            can_manage_workspace: ctx.can_manage_workspace,
            permissions,
        };
        let access_token =
            self.security
                .issue_jwt(user_summary.id, &user_summary.email, &user_summary.role)?;

        Ok(Verify2faResponse {
            access_token,
            token_type: "Bearer",
            expires_in_seconds: self.config.jwt_expires_in_seconds,
            user: user_summary,
        })
    }

    pub async fn get_latest_dev_email(
        &self,
        email: Option<&str>,
    ) -> AppResult<DevEmailLogResponse> {
        if !self.config.dev_email_logs_enabled() {
            return Err(AppError::Forbidden(
                "Development email log endpoint is disabled.".to_string(),
            ));
        }

        self.email.get_latest_dev_email(email).await.ok_or_else(|| {
            AppError::NotFound(
                "No recent verification email found. Trigger POST /auth/login first.".to_string(),
            )
        })
    }

    pub async fn get_user_summary(&self, user_id: Uuid) -> AppResult<UserSummaryResponse> {
        if let Some(cached) = self.cache.get_auth_user(user_id).await {
            if !cached.permissions.is_empty() {
                return Ok(cached);
            }
        }
        let ctx = user_repo::find_auth_context_by_id(&self.db, user_id)
            .await?
            .ok_or_else(|| AppError::NotFound("User not found.".to_string()))?;
        let permissions = role_repo::fetch_permissions_for_role_slug(&self.db, &ctx.role).await?;
        let summary = UserSummaryResponse {
            id: ctx.id,
            full_name: ctx.full_name,
            email: ctx.email,
            role: ctx.role,
            can_manage_workspace: ctx.can_manage_workspace,
            permissions,
        };
        self.cache.set_auth_user(&summary).await;
        Ok(summary)
    }

    pub async fn list_users(&self) -> AppResult<(Vec<TeamMemberResponse>, bool)> {
        if let Some(cached) = self.cache.get_admin_all_users().await {
            return Ok((cached.users, true));
        }
        let users = user_repo::list_all_with_counts(&self.db).await?;
        let mapped: Vec<TeamMemberResponse> = users
            .into_iter()
            .map(to_team_member)
            .collect::<AppResult<_>>()?;
        let payload = crate::dto::ListUsersResponse {
            users: mapped.clone(),
        };
        self.cache.set_admin_all_users(&payload).await;
        Ok((mapped, false))
    }

    pub async fn create_user(&self, req: CreateUserRequest) -> AppResult<TeamMemberResponse> {
        let full_name = req.full_name.trim();
        if full_name.len() < 2 {
            return Err(AppError::Validation(
                "full_name: must contain at least 2 non-space characters".to_string(),
            ));
        }

        let email = req.email.trim().to_lowercase();
        if user_repo::find_by_email(&self.db, &email).await?.is_some() {
            return Err(AppError::Conflict(
                "A team member with that email address already exists.".to_string(),
            ));
        }

        let password_hash = self.security.hash_secret(req.password).await?;
        let created =
            user_repo::create_user(&self.db, full_name, &email, &password_hash, &req.role).await?;
        self.cache.invalidate_admin_all_users().await;
        self.cache.invalidate_admin_all_roles().await;
        to_team_member(created)
    }

    pub async fn update_user(
        &self,
        actor_id: Uuid,
        target_id: Uuid,
        req: UpdateUserRequest,
    ) -> AppResult<TeamMemberResponse> {
        if req.full_name.is_none() && req.role.is_none() {
            return Err(AppError::Validation(
                "Provide at least one field to update (full_name or role).".to_string(),
            ));
        }

        let trimmed_name = match req.full_name {
            Some(name) => {
                let t = name.trim();
                if t.len() < 2 {
                    return Err(AppError::Validation(
                        "full_name: must contain at least 2 non-space characters".to_string(),
                    ));
                }
                Some(t.to_string())
            }
            None => None,
        };

        let result =
            user_repo::update_user_tx(&self.db, actor_id, target_id, trimmed_name, req.role)
                .await?;

        // Always evict auth summary and admin users directory on profile/role change.
        self.cache.invalidate_auth_user(target_id).await;
        self.cache.invalidate_admin_all_users().await;
        // Cached /tasks/view-my-tasks embeds user.role, so evict it after commit.
        if result.role_changed {
            self.cache.invalidate_users_tasks(&[target_id]).await;
            self.cache.invalidate_admin_all_roles().await;
        }

        to_team_member(result.user)
    }

    pub async fn delete_user(&self, actor_id: Uuid, target_id: Uuid) -> AppResult<()> {
        user_repo::delete_user_tx(&self.db, actor_id, target_id).await?;
        self.cache.invalidate_auth_user(target_id).await;
        self.cache.invalidate_users_tasks(&[target_id]).await;
        self.cache.invalidate_admin_all_users().await;
        self.cache.invalidate_admin_all_roles().await;
        self.cache.invalidate_admin_all_tasks().await;
        Ok(())
    }
}

pub fn to_team_member(row: TeamMemberRow) -> AppResult<TeamMemberResponse> {
    Ok(TeamMemberResponse {
        id: row.id,
        full_name: row.full_name,
        email: row.email,
        role: row.role,
        assigned_task_count: row.assigned_task_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
    })
}
