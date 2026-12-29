use std::sync::Arc;

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::config::Config;
use crate::dto::DevEmailLogResponse;
use crate::error::AppResult;
use crate::repositories::auth_repo;
use crate::services::cache::CacheService;

/// Dispatches 2FA verification emails.
///
/// Security model:
/// - PostgreSQL `email_logs` stores ONLY non-sensitive metadata (no plaintext OTP).
/// - In development mode (`APP_ENV=development` && `ENABLE_DEV_EMAIL_LOGS=true`),
///   logs the code to console and writes an ephemeral 5-minute preview to Redis so
///   `GET /dev/email-logs/latest` works without persisting plaintext codes in PostgreSQL.
#[derive(Clone)]
pub struct EmailService {
    config: Arc<Config>,
    db: PgPool,
    cache: CacheService,
}

impl EmailService {
    pub fn new(config: Arc<Config>, db: PgPool, cache: CacheService) -> Self {
        Self { config, db, cache }
    }

    pub async fn send_2fa_code(
        &self,
        recipient_email: &str,
        challenge_id: Uuid,
        verification_code: &str,
        expires_at: DateTime<Utc>,
    ) -> AppResult<()> {
        let subject = "Your Task Manager Verification Code";
        let normalized_email = recipient_email.trim().to_lowercase();

        let log_row = auth_repo::create_email_log(
            &self.db,
            &normalized_email,
            subject,
            Some(challenge_id),
            "logged",
            expires_at,
        )
        .await?;

        if self.config.dev_email_logs_enabled() {
            tracing::info!(
                recipient = %normalized_email,
                challenge_id = %challenge_id,
                verification_code = %verification_code,
                expires_at = %expires_at,
                "DEV 2FA EMAIL DISPATCHED (never logged in production)"
            );

            let entry = DevEmailLogResponse {
                recipient_email: normalized_email,
                subject: subject.to_string(),
                verification_code: verification_code.to_string(),
                login_challenge_id: challenge_id,
                sent_at: log_row.sent_at,
                expires_at,
                note: "Development-only ephemeral preview stored in Redis; PostgreSQL email_logs and two_factor_challenges never store plaintext codes.".to_string(),
            };

            let ttl = self.config.otp_expires_in_seconds.max(60) as u64;
            self.cache.set_dev_email_log(&entry, ttl).await;
        } else {
            tracing::info!(
                recipient = %normalized_email,
                challenge_id = %challenge_id,
                "2FA email event recorded (connect SMTP/Mailtrap adapter for real delivery)"
            );
        }

        Ok(())
    }

    pub async fn get_latest_dev_email(&self, email: Option<&str>) -> Option<DevEmailLogResponse> {
        self.cache.get_dev_email_log(email).await
    }
}
