use std::sync::Arc;

use anyhow::{Context, Result};
use argon2::password_hash::rand_core::OsRng as ArgonOsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use chrono::{Duration, Utc};
use jsonwebtoken::{decode, encode, Algorithm, DecodingKey, EncodingKey, Header, Validation};
use rand::Rng;
use secrecy::ExposeSecret;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::config::Config;
use crate::error::{AppError, AppResult};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JwtClaims {
    pub sub: String,
    pub email: String,
    pub role: String,
    pub iat: i64,
    pub exp: i64,
}

#[derive(Clone)]
pub struct SecurityService {
    config: Arc<Config>,
}

impl SecurityService {
    pub fn new(config: Arc<Config>) -> Self {
        Self { config }
    }

    /// Generates a cryptographically random 6-digit zero-padded verification code.
    pub fn generate_otp_code() -> String {
        let mut rng = rand::rngs::OsRng;
        let value: u32 = rng.gen_range(0..1_000_000);
        format!("{value:06}")
    }

    /// Hashes passwords or 2FA codes using Argon2id on Tokio's blocking pool.
    pub async fn hash_secret(&self, plaintext: String) -> AppResult<String> {
        tokio::task::spawn_blocking(move || -> Result<String> {
            let salt = SaltString::generate(&mut ArgonOsRng);
            let hash = Argon2::default()
                .hash_password(plaintext.as_bytes(), &salt)
                .map_err(|e| anyhow::anyhow!("Argon2 hashing failed: {e}"))?
                .to_string();
            Ok(hash)
        })
        .await
        .context("Password hashing task panicked")?
        .map_err(AppError::Internal)
    }

    /// Verifies passwords or 2FA codes using Argon2id on Tokio's blocking pool.
    pub async fn verify_secret(&self, plaintext: String, phc_hash: String) -> AppResult<bool> {
        tokio::task::spawn_blocking(move || -> Result<bool> {
            let parsed = PasswordHash::new(&phc_hash)
                .map_err(|e| anyhow::anyhow!("Invalid stored hash format: {e}"))?;
            Ok(Argon2::default()
                .verify_password(plaintext.as_bytes(), &parsed)
                .is_ok())
        })
        .await
        .context("Password verification task panicked")?
        .map_err(AppError::Internal)
    }

    pub fn issue_jwt(&self, user_id: Uuid, email: &str, role: &str) -> AppResult<String> {
        let now = Utc::now();
        let exp = now + Duration::seconds(self.config.jwt_expires_in_seconds);
        let claims = JwtClaims {
            sub: user_id.to_string(),
            email: email.to_string(),
            role: role.to_string(),
            iat: now.timestamp(),
            exp: exp.timestamp(),
        };

        let key = EncodingKey::from_secret(self.config.jwt_secret.expose_secret().as_bytes());
        encode(&Header::new(Algorithm::HS256), &claims, &key)
            .map_err(|e| AppError::Internal(anyhow::anyhow!("JWT encoding failed: {e}")))
    }

    pub fn verify_jwt(&self, token: &str) -> AppResult<JwtClaims> {
        let key = DecodingKey::from_secret(self.config.jwt_secret.expose_secret().as_bytes());
        let mut validation = Validation::new(Algorithm::HS256);
        validation.validate_exp = true;

        decode::<JwtClaims>(token, &key, &validation)
            .map(|data| data.claims)
            .map_err(|e| {
                tracing::debug!(error = %e, "JWT verification failed");
                AppError::Unauthorized("Invalid or expired token.".to_string())
            })
    }

    /// Runs a dummy Argon2id check when a login email does not exist to reduce
    /// timing-based account enumeration.
    pub async fn verify_dummy_secret(&self, plaintext: String) {
        const DUMMY_ARGON2_HASH: &str =
            "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRmb3JkdW1teQ$q4K8H8kX1f1eX6bA2sB9cD4eF7gH0iJ3kL6mN9oP2qR";
        let _ = self
            .verify_secret(plaintext, DUMMY_ARGON2_HASH.to_string())
            .await;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::AppEnv;
    use secrecy::SecretString;

    fn test_config() -> Arc<Config> {
        Arc::new(Config {
            app_env: AppEnv::Development,
            api_host: "127.0.0.1".into(),
            api_port: 8080,
            database_url: SecretString::from("postgres://unused".to_string()),
            database_max_connections: 1,
            redis_url: "redis://127.0.0.1:6379".into(),
            jwt_secret: SecretString::from(
                "unit-test-jwt-secret-key-at-least-32-bytes!".to_string(),
            ),
            jwt_expires_in_seconds: 3600,
            otp_expires_in_seconds: 300,
            otp_max_attempts: 5,
            task_cache_ttl_seconds: 300,
            uploads_dir: "./uploads".into(),
            enable_dev_email_logs: true,
            enable_seed_endpoint: true,
            dev_static_2fa_code: None,
            seed_admin_name: "Admin".into(),
            seed_admin_email: "admin@example.com".into(),
            seed_admin_password: SecretString::from("AdminPass123!".to_string()),
            seed_staff_name: "James Bond".into(),
            seed_staff_email: "jamesbond@example.com".into(),
            seed_staff_password: SecretString::from("BondPass007!".to_string()),
            cors_allowed_origins: vec!["http://localhost:3000".into()],
        })
    }

    #[test]
    fn otp_is_six_numeric_digits() {
        for _ in 0..50 {
            let code = SecurityService::generate_otp_code();
            assert_eq!(code.len(), 6);
            assert!(code.chars().all(|c| c.is_ascii_digit()));
        }
    }

    #[tokio::test]
    async fn argon2_hash_and_verify_round_trip() {
        let svc = SecurityService::new(test_config());
        let hash = svc.hash_secret("BondPass007!".into()).await.unwrap();
        assert!(hash.starts_with("$argon2"));
        assert!(svc
            .verify_secret("BondPass007!".into(), hash.clone())
            .await
            .unwrap());
        assert!(!svc.verify_secret("WrongPass!".into(), hash).await.unwrap());
    }

    #[test]
    fn jwt_issue_and_verify_round_trip() {
        let svc = SecurityService::new(test_config());
        let uid = Uuid::new_v4();
        let token = svc
            .issue_jwt(uid, "jamesbond@example.com", "staff")
            .unwrap();
        let claims = svc.verify_jwt(&token).unwrap();
        assert_eq!(claims.sub, uid.to_string());
        assert_eq!(claims.email, "jamesbond@example.com");
        assert_eq!(claims.role, "staff");
        assert!(claims.exp > claims.iat);
    }

    #[test]
    fn jwt_rejects_tampered_token() {
        let svc = SecurityService::new(test_config());
        let token = svc
            .issue_jwt(Uuid::new_v4(), "admin@example.com", "admin")
            .unwrap();
        let tampered = format!("{token}x");
        assert!(svc.verify_jwt(&tampered).is_err());
    }

    #[test]
    fn jwt_rejects_expired_token() {
        let mut cfg = (*test_config()).clone();
        cfg.jwt_expires_in_seconds = -120;
        let svc = SecurityService::new(Arc::new(cfg));
        let token = svc
            .issue_jwt(Uuid::new_v4(), "jamesbond@example.com", "staff")
            .unwrap();
        assert!(svc.verify_jwt(&token).is_err());
    }
}
