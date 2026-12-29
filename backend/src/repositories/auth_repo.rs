use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

use crate::error::AppResult;
use crate::models::{EmailLogRow, TwoFactorChallengeRow};

pub async fn create_challenge(
    pool: &PgPool,
    user_id: Uuid,
    code_hash: &str,
    expires_at: DateTime<Utc>,
) -> AppResult<TwoFactorChallengeRow> {
    let id = Uuid::new_v4();
    let row = sqlx::query_as::<_, TwoFactorChallengeRow>(
        r#"
        INSERT INTO two_factor_challenges (id, user_id, code_hash, expires_at)
        VALUES ($1, $2, $3, $4)
        RETURNING id, user_id, code_hash, attempts, expires_at, used_at, created_at
        "#,
    )
    .bind(id)
    .bind(user_id)
    .bind(code_hash)
    .bind(expires_at)
    .fetch_one(pool)
    .await?;
    Ok(row)
}

pub async fn find_challenge_by_id(
    pool: &PgPool,
    challenge_id: Uuid,
) -> AppResult<Option<TwoFactorChallengeRow>> {
    let row = sqlx::query_as::<_, TwoFactorChallengeRow>(
        r#"
        SELECT id, user_id, code_hash, attempts, expires_at, used_at, created_at
        FROM two_factor_challenges
        WHERE id = $1
        "#,
    )
    .bind(challenge_id)
    .fetch_optional(pool)
    .await?;
    Ok(row)
}

pub async fn increment_challenge_attempts(
    pool: &PgPool,
    challenge_id: Uuid,
    max_attempts: i32,
) -> AppResult<()> {
    sqlx::query(
        r#"
        UPDATE two_factor_challenges
        SET attempts = attempts + 1
        WHERE id = $1 AND used_at IS NULL AND attempts < $2
        "#,
    )
    .bind(challenge_id)
    .bind(max_attempts)
    .execute(pool)
    .await?;
    Ok(())
}

/// Invalidates any previous unused challenges for a user when a fresh login starts.
pub async fn revoke_open_challenges_for_user(pool: &PgPool, user_id: Uuid) -> AppResult<()> {
    sqlx::query(
        r#"
        UPDATE two_factor_challenges
        SET used_at = NOW()
        WHERE user_id = $1 AND used_at IS NULL
        "#,
    )
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(())
}

/// Atomically consumes a challenge exactly once if unused, unexpired, and below max attempts.
pub async fn consume_challenge_atomic(
    pool: &PgPool,
    challenge_id: Uuid,
    max_attempts: i32,
) -> AppResult<Option<Uuid>> {
    let user_id: Option<(Uuid,)> = sqlx::query_as(
        r#"
        UPDATE two_factor_challenges
        SET used_at = NOW()
        WHERE id = $1
          AND used_at IS NULL
          AND expires_at > NOW()
          AND attempts < $2
        RETURNING user_id
        "#,
    )
    .bind(challenge_id)
    .bind(max_attempts)
    .fetch_optional(pool)
    .await?;

    Ok(user_id.map(|row| row.0))
}

/// Persists non-sensitive email dispatch metadata (never stores plaintext OTP codes).
pub async fn create_email_log(
    pool: &PgPool,
    recipient_email: &str,
    subject: &str,
    challenge_id: Option<Uuid>,
    status: &str,
    expires_at: DateTime<Utc>,
) -> AppResult<EmailLogRow> {
    let id = Uuid::new_v4();
    let normalized = recipient_email.trim().to_lowercase();
    let row = sqlx::query_as::<_, EmailLogRow>(
        r#"
        INSERT INTO email_logs (id, recipient_email, subject, challenge_id, status, expires_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id, recipient_email, subject, challenge_id, status, sent_at, expires_at
        "#,
    )
    .bind(id)
    .bind(normalized)
    .bind(subject)
    .bind(challenge_id)
    .bind(status)
    .bind(expires_at)
    .fetch_one(pool)
    .await?;
    Ok(row)
}
