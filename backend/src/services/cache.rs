use redis::aio::ConnectionManager;
use redis::AsyncCommands;
use uuid::Uuid;

use crate::dto::{
    CachedMyTasksPayload, DevEmailLogResponse, ListRolesResponse, ListTasksResponse,
    ListUsersResponse, UserSummaryResponse,
};

const AUTH_USER_CACHE_TTL_SECONDS: u64 = 60;

#[derive(Clone)]
pub struct CacheService {
    redis: ConnectionManager,
    task_cache_ttl_seconds: u64,
    key_prefix: String,
}

impl CacheService {
    pub fn new(redis: ConnectionManager, task_cache_ttl_seconds: u64, key_prefix: String) -> Self {
        Self {
            redis,
            task_cache_ttl_seconds,
            key_prefix,
        }
    }

    pub fn redis_manager(&self) -> &ConnectionManager {
        &self.redis
    }

    fn key(&self, suffix: &str) -> String {
        if self.key_prefix.is_empty() {
            suffix.to_string()
        } else {
            format!("{}:{suffix}", self.key_prefix)
        }
    }

    fn user_tasks_key(&self, user_id: Uuid) -> String {
        self.key(&format!("tasks:view-my-tasks:{user_id}"))
    }

    fn admin_all_tasks_key(&self) -> String {
        self.key("tasks:admin:all")
    }

    fn admin_all_users_key(&self) -> String {
        self.key("users:admin:all")
    }

    fn admin_all_roles_key(&self) -> String {
        self.key("roles:admin:all")
    }

    fn auth_user_key(&self, user_id: Uuid) -> String {
        self.key(&format!("users:auth:{user_id}"))
    }

    fn dev_email_latest_key(&self) -> String {
        self.key("dev:email_log:latest")
    }

    fn dev_email_by_recipient_key(&self, email: &str) -> String {
        self.key(&format!(
            "dev:email_log:by_email:{}",
            email.trim().to_lowercase()
        ))
    }

    pub async fn get_my_tasks(&self, user_id: Uuid) -> Option<CachedMyTasksPayload> {
        let mut conn = self.redis.clone();
        let key = self.user_tasks_key(user_id);

        match conn.get::<_, Option<String>>(&key).await {
            Ok(Some(raw)) => match serde_json::from_str::<CachedMyTasksPayload>(&raw) {
                Ok(payload) => Some(payload),
                Err(err) => {
                    tracing::warn!(error = ?err, %key, "Failed to deserialize cached tasks; evicting");
                    let _ = conn.del::<_, ()>(&key).await;
                    None
                }
            },
            Ok(None) => None,
            Err(err) => {
                tracing::warn!(error = ?err, %key, "Redis GET failed; falling back to PostgreSQL");
                None
            }
        }
    }

    pub async fn set_my_tasks(&self, user_id: Uuid, payload: &CachedMyTasksPayload) {
        let mut conn = self.redis.clone();
        let key = self.user_tasks_key(user_id);

        let serialized = match serde_json::to_string(payload) {
            Ok(s) => s,
            Err(err) => {
                tracing::warn!(error = ?err, "Failed to serialize task cache payload");
                return;
            }
        };

        if let Err(err) = conn
            .set_ex::<_, _, ()>(&key, serialized, self.task_cache_ttl_seconds)
            .await
        {
            tracing::warn!(error = ?err, %key, "Redis SETEX failed; continuing without cache write");
        }
    }

    pub async fn invalidate_users_tasks(&self, user_ids: &[Uuid]) {
        if user_ids.is_empty() {
            return;
        }
        let mut conn = self.redis.clone();
        let keys: Vec<String> = user_ids.iter().map(|id| self.user_tasks_key(*id)).collect();

        if let Err(err) = conn.del::<_, usize>(&keys).await {
            tracing::error!(error = ?err, ?keys, "Redis DEL failed during cache invalidation");
        } else {
            tracing::info!(?keys, "Invalidated task cache keys");
        }
    }

    pub async fn get_admin_all_tasks(&self) -> Option<ListTasksResponse> {
        self.get_json(&self.admin_all_tasks_key()).await
    }

    pub async fn set_admin_all_tasks(&self, payload: &ListTasksResponse) {
        self.set_json(
            &self.admin_all_tasks_key(),
            payload,
            self.task_cache_ttl_seconds,
        )
        .await;
    }

    pub async fn invalidate_admin_all_tasks(&self) {
        self.del_key(&self.admin_all_tasks_key()).await;
    }

    pub async fn get_admin_all_users(&self) -> Option<ListUsersResponse> {
        self.get_json(&self.admin_all_users_key()).await
    }

    pub async fn set_admin_all_users(&self, payload: &ListUsersResponse) {
        self.set_json(
            &self.admin_all_users_key(),
            payload,
            self.task_cache_ttl_seconds,
        )
        .await;
    }

    pub async fn invalidate_admin_all_users(&self) {
        self.del_key(&self.admin_all_users_key()).await;
    }

    pub async fn get_admin_all_roles(&self) -> Option<ListRolesResponse> {
        self.get_json(&self.admin_all_roles_key()).await
    }

    pub async fn set_admin_all_roles(&self, payload: &ListRolesResponse) {
        self.set_json(
            &self.admin_all_roles_key(),
            payload,
            self.task_cache_ttl_seconds,
        )
        .await;
    }

    pub async fn invalidate_admin_all_roles(&self) {
        self.del_key(&self.admin_all_roles_key()).await;
    }

    pub async fn get_auth_user(&self, user_id: Uuid) -> Option<UserSummaryResponse> {
        self.get_json(&self.auth_user_key(user_id)).await
    }

    pub async fn set_auth_user(&self, user: &UserSummaryResponse) {
        self.set_json(
            &self.auth_user_key(user.id),
            user,
            AUTH_USER_CACHE_TTL_SECONDS,
        )
        .await;
    }

    pub async fn invalidate_auth_user(&self, user_id: Uuid) {
        self.del_key(&self.auth_user_key(user_id)).await;
    }

    async fn get_json<T: serde::de::DeserializeOwned>(&self, key: &str) -> Option<T> {
        let mut conn = self.redis.clone();
        match conn.get::<_, Option<String>>(key).await {
            Ok(Some(raw)) => match serde_json::from_str::<T>(&raw) {
                Ok(val) => Some(val),
                Err(err) => {
                    tracing::warn!(error = ?err, %key, "Failed to deserialize cached JSON; evicting");
                    let _ = conn.del::<_, ()>(key).await;
                    None
                }
            },
            Ok(None) => None,
            Err(err) => {
                tracing::warn!(error = ?err, %key, "Redis GET failed; falling back to PostgreSQL");
                None
            }
        }
    }

    async fn set_json<T: serde::Serialize>(&self, key: &str, value: &T, ttl_seconds: u64) {
        let mut conn = self.redis.clone();
        let serialized = match serde_json::to_string(value) {
            Ok(s) => s,
            Err(err) => {
                tracing::warn!(error = ?err, %key, "Failed to serialize cache JSON");
                return;
            }
        };
        if let Err(err) = conn.set_ex::<_, _, ()>(key, serialized, ttl_seconds).await {
            tracing::warn!(error = ?err, %key, "Redis SETEX failed; continuing without cache write");
        }
    }

    async fn del_key(&self, key: &str) {
        let mut conn = self.redis.clone();
        if let Err(err) = conn.del::<_, usize>(key).await {
            tracing::error!(error = ?err, %key, "Redis DEL failed during cache invalidation");
        } else {
            tracing::info!(%key, "Invalidated Redis cache key");
        }
    }

    pub async fn set_dev_email_log(&self, entry: &DevEmailLogResponse, ttl_seconds: u64) {
        let mut conn = self.redis.clone();
        let serialized = match serde_json::to_string(entry) {
            Ok(s) => s,
            Err(err) => {
                tracing::warn!(error = ?err, "Failed to serialize dev email log");
                return;
            }
        };

        let latest_key = self.dev_email_latest_key();
        let user_key = self.dev_email_by_recipient_key(&entry.recipient_email);

        if let Err(err) = conn
            .set_ex::<_, _, ()>(&latest_key, &serialized, ttl_seconds)
            .await
        {
            tracing::warn!(error = ?err, %latest_key, "Failed to store latest dev email log in Redis");
        }
        if let Err(err) = conn
            .set_ex::<_, _, ()>(&user_key, &serialized, ttl_seconds)
            .await
        {
            tracing::warn!(error = ?err, %user_key, "Failed to store scoped dev email log in Redis");
        }
    }

    pub async fn get_dev_email_log(&self, email: Option<&str>) -> Option<DevEmailLogResponse> {
        let mut conn = self.redis.clone();
        let key = match email {
            Some(addr) if !addr.trim().is_empty() => self.dev_email_by_recipient_key(addr),
            _ => self.dev_email_latest_key(),
        };

        match conn.get::<_, Option<String>>(&key).await {
            Ok(Some(raw)) => serde_json::from_str::<DevEmailLogResponse>(&raw).ok(),
            Ok(None) => None,
            Err(err) => {
                tracing::warn!(error = ?err, %key, "Failed to read dev email log from Redis");
                None
            }
        }
    }

    /// Removes ephemeral dev email previews after a challenge is consumed so
    /// verified OTP codes do not remain readable in Redis until TTL expiry.
    pub async fn delete_dev_email_log(&self, email: &str, challenge_id: Uuid) {
        let mut conn = self.redis.clone();
        let user_key = self.dev_email_by_recipient_key(email);
        let latest_key = self.dev_email_latest_key();

        if let Ok(Some(raw)) = conn.get::<_, Option<String>>(&user_key).await {
            if let Ok(entry) = serde_json::from_str::<DevEmailLogResponse>(&raw) {
                if entry.login_challenge_id == challenge_id {
                    let _ = conn.del::<_, ()>(&user_key).await;
                }
            }
        }

        if let Ok(Some(raw)) = conn.get::<_, Option<String>>(&latest_key).await {
            if let Ok(entry) = serde_json::from_str::<DevEmailLogResponse>(&raw) {
                if entry.login_challenge_id == challenge_id {
                    let _ = conn.del::<_, ()>(&latest_key).await;
                }
            }
        }
    }

    /// Atomic Redis fixed-window rate limiter. Returns `true` if allowed, `false` if exceeded.
    /// Fails open with a warning if Redis is unavailable.
    pub async fn check_rate_limit(&self, bucket: &str, limit: i64, window_seconds: i64) -> bool {
        let mut conn = self.redis.clone();
        let key = self.key(&format!("rl:{bucket}"));
        let script = redis::Script::new(
            r#"
            local count = redis.call('INCR', KEYS[1])
            if count == 1 then
                redis.call('EXPIRE', KEYS[1], ARGV[1])
            end
            return count
            "#,
        );

        match script
            .key(&key)
            .arg(window_seconds)
            .invoke_async::<i64>(&mut conn)
            .await
        {
            Ok(count) => count <= limit,
            Err(err) => {
                tracing::warn!(error = ?err, %key, "Rate limiter Redis check failed; failing open");
                true
            }
        }
    }
}
