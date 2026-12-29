use std::sync::Arc;

use sqlx::PgPool;

use crate::config::Config;
use crate::services::auth::AuthService;
use crate::services::cache::CacheService;
use crate::services::email::EmailService;
use crate::services::role::RoleService;
use crate::services::security::SecurityService;
use crate::services::seed::SeedService;
use crate::services::task::TaskService;

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub db: PgPool,
    pub cache: CacheService,
    pub security: SecurityService,
    pub auth_service: AuthService,
    pub role_service: RoleService,
    pub task_service: TaskService,
    pub seed_service: SeedService,
}

impl AppState {
    pub fn new(config: Arc<Config>, db: PgPool, cache: CacheService) -> Self {
        let security = SecurityService::new(config.clone());
        let email = EmailService::new(config.clone(), db.clone(), cache.clone());
        let auth_service = AuthService::new(
            config.clone(),
            db.clone(),
            cache.clone(),
            security.clone(),
            email,
        );
        let role_service = RoleService::new(db.clone(), cache.clone());
        let task_service = TaskService::new(config.clone(), db.clone(), cache.clone());
        let seed_service =
            SeedService::new(config.clone(), db.clone(), cache.clone(), security.clone());

        Self {
            config,
            db,
            cache,
            security,
            auth_service,
            role_service,
            task_service,
            seed_service,
        }
    }
}
