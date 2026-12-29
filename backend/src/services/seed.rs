use std::sync::Arc;

use secrecy::ExposeSecret;
use sqlx::PgPool;

use crate::config::Config;
use crate::dto::{SeedUsersResponse, SeededUserInfo};
use crate::error::{AppError, AppResult};
use crate::models::{ROLE_ADMIN, ROLE_STAFF};
use crate::repositories::user_repo;
use crate::services::cache::CacheService;
use crate::services::security::SecurityService;

#[derive(Clone)]
pub struct SeedService {
    config: Arc<Config>,
    db: PgPool,
    cache: CacheService,
    security: SecurityService,
}

impl SeedService {
    pub fn new(
        config: Arc<Config>,
        db: PgPool,
        cache: CacheService,
        security: SecurityService,
    ) -> Self {
        Self {
            config,
            db,
            cache,
            security,
        }
    }

    pub async fn seed_default_users(&self) -> AppResult<SeedUsersResponse> {
        if !self.config.seed_endpoint_enabled() {
            return Err(AppError::Forbidden(
                "Seed endpoint is disabled outside development.".to_string(),
            ));
        }

        let admin_hash = self
            .security
            .hash_secret(self.config.seed_admin_password.expose_secret().to_string())
            .await?;
        let staff_hash = self
            .security
            .hash_secret(self.config.seed_staff_password.expose_secret().to_string())
            .await?;

        let (admin, admin_created) = user_repo::upsert_seed_user(
            &self.db,
            &self.config.seed_admin_name,
            &self.config.seed_admin_email,
            &admin_hash,
            ROLE_ADMIN,
        )
        .await?;

        let (staff, staff_created) = user_repo::upsert_seed_user(
            &self.db,
            &self.config.seed_staff_name,
            &self.config.seed_staff_email,
            &staff_hash,
            ROLE_STAFF,
        )
        .await?;

        let users = vec![
            SeededUserInfo {
                id: admin.id,
                full_name: admin.full_name,
                email: admin.email,
                role: admin.role,
                created: admin_created,
            },
            SeededUserInfo {
                id: staff.id,
                full_name: staff.full_name,
                email: staff.email,
                role: staff.role,
                created: staff_created,
            },
        ];

        if admin_created || staff_created {
            self.cache.invalidate_admin_all_users().await;
            self.cache.invalidate_admin_all_roles().await;
        }

        Ok(SeedUsersResponse {
            message: "Seed completed idempotently.".to_string(),
            users,
        })
    }
}
