use std::env;

use anyhow::{bail, Context, Result};
use secrecy::{ExposeSecret, SecretString};

pub const DEFAULT_DEV_JWT_SECRET: &str = "dev-only-change-this-jwt-secret-minimum-32-characters";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppEnv {
    Development,
    Production,
}

impl AppEnv {
    pub fn is_development(self) -> bool {
        matches!(self, Self::Development)
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Development => "development",
            Self::Production => "production",
        }
    }
}

#[derive(Debug, Clone)]
pub struct Config {
    pub app_env: AppEnv,
    pub api_host: String,
    pub api_port: u16,
    pub database_url: SecretString,
    pub database_max_connections: u32,
    pub redis_url: String,
    pub jwt_secret: SecretString,
    pub jwt_expires_in_seconds: i64,
    pub otp_expires_in_seconds: i64,
    pub otp_max_attempts: i32,
    pub task_cache_ttl_seconds: u64,
    pub uploads_dir: String,
    pub enable_dev_email_logs: bool,
    pub enable_seed_endpoint: bool,
    pub dev_static_2fa_code: Option<SecretString>,
    pub seed_admin_name: String,
    pub seed_admin_email: String,
    pub seed_admin_password: SecretString,
    pub seed_staff_name: String,
    pub seed_staff_email: String,
    pub seed_staff_password: SecretString,
    pub cors_allowed_origins: Vec<String>,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let _ = dotenvy::dotenv();

        let app_env = match env::var("APP_ENV")
            .unwrap_or_else(|_| "development".to_string())
            .to_lowercase()
            .as_str()
        {
            "production" | "prod" => AppEnv::Production,
            _ => AppEnv::Development,
        };

        let api_host = env::var("API_HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let api_port = parse_env_or("API_PORT", 8080_u16)?;

        let database_url = SecretString::from(
            env::var("DATABASE_URL")
                .context("DATABASE_URL must be set (e.g. postgres://user:pass@host:5432/db)")?,
        );
        let database_max_connections = parse_env_or("DATABASE_MAX_CONNECTIONS", 10_u32)?;
        let redis_url =
            env::var("REDIS_URL").unwrap_or_else(|_| "redis://127.0.0.1:6379".to_string());

        let jwt_secret = SecretString::from(
            env::var("JWT_SECRET").unwrap_or_else(|_| DEFAULT_DEV_JWT_SECRET.to_string()),
        );
        let jwt_expires_in_seconds = parse_env_or("JWT_EXPIRES_IN_SECONDS", 3600_i64)?;
        let otp_expires_in_seconds = parse_env_or("OTP_EXPIRES_IN_SECONDS", 300_i64)?;
        let otp_max_attempts = parse_env_or("OTP_MAX_ATTEMPTS", 5_i32)?;
        let task_cache_ttl_seconds = parse_env_or("TASK_CACHE_TTL_SECONDS", 300_u64)?;
        let uploads_dir = env::var("UPLOADS_DIR")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "./uploads".to_string());

        let enable_dev_email_logs =
            parse_bool_env("ENABLE_DEV_EMAIL_LOGS", app_env.is_development());
        let enable_seed_endpoint = parse_bool_env("ENABLE_SEED_ENDPOINT", app_env.is_development());
        let dev_static_2fa_code = env::var("DEV_STATIC_2FA_CODE")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .map(SecretString::from);

        let seed_admin_name =
            env::var("SEED_ADMIN_NAME").unwrap_or_else(|_| "System Admin".to_string());
        let seed_admin_email = env::var("SEED_ADMIN_EMAIL")
            .unwrap_or_else(|_| "admin@example.com".to_string())
            .trim()
            .to_lowercase();
        let seed_admin_password = SecretString::from(
            env::var("SEED_ADMIN_PASSWORD").unwrap_or_else(|_| "AdminPass123!".to_string()),
        );

        let seed_staff_name =
            env::var("SEED_STAFF_NAME").unwrap_or_else(|_| "James Bond".to_string());
        let seed_staff_email = env::var("SEED_STAFF_EMAIL")
            .unwrap_or_else(|_| "jamesbond@example.com".to_string())
            .trim()
            .to_lowercase();
        let seed_staff_password = SecretString::from(
            env::var("SEED_STAFF_PASSWORD").unwrap_or_else(|_| "BondPass007!".to_string()),
        );

        let cors_allowed_origins = env::var("CORS_ALLOWED_ORIGINS")
            .unwrap_or_else(|_| "http://localhost:3000".to_string())
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();

        let cfg = Self {
            app_env,
            api_host,
            api_port,
            database_url,
            database_max_connections,
            redis_url,
            jwt_secret,
            jwt_expires_in_seconds,
            otp_expires_in_seconds,
            otp_max_attempts,
            task_cache_ttl_seconds,
            uploads_dir,
            enable_dev_email_logs,
            enable_seed_endpoint,
            dev_static_2fa_code,
            seed_admin_name,
            seed_admin_email,
            seed_admin_password,
            seed_staff_name,
            seed_staff_email,
            seed_staff_password,
            cors_allowed_origins,
        };

        cfg.validate()?;
        Ok(cfg)
    }

    pub fn validate(&self) -> Result<()> {
        let secret = self.jwt_secret.expose_secret();
        if secret.len() < 32 {
            bail!("JWT_SECRET must be at least 32 characters long");
        }
        if matches!(self.app_env, AppEnv::Production) {
            if secret == DEFAULT_DEV_JWT_SECRET {
                bail!("Production environment cannot use the default development JWT_SECRET");
            }
            if self.enable_dev_email_logs {
                bail!("ENABLE_DEV_EMAIL_LOGS must be false in production");
            }
            if self.enable_seed_endpoint {
                bail!("ENABLE_SEED_ENDPOINT must be false in production");
            }
            if self.dev_static_2fa_code.is_some() {
                bail!("DEV_STATIC_2FA_CODE must not be set in production");
            }
        }
        if let Some(code) = &self.dev_static_2fa_code {
            let value = code.expose_secret();
            if value.len() != 6 || !value.chars().all(|c| c.is_ascii_digit()) {
                bail!("DEV_STATIC_2FA_CODE must be exactly 6 numeric digits");
            }
        }
        if self.otp_expires_in_seconds <= 0 {
            bail!("OTP_EXPIRES_IN_SECONDS must be positive");
        }
        if self.otp_max_attempts <= 0 {
            bail!("OTP_MAX_ATTEMPTS must be positive");
        }
        Ok(())
    }

    pub fn dev_email_logs_enabled(&self) -> bool {
        self.app_env.is_development() && self.enable_dev_email_logs
    }

    pub fn seed_endpoint_enabled(&self) -> bool {
        self.app_env.is_development() && self.enable_seed_endpoint
    }

    pub fn active_dev_static_2fa_code(&self) -> Option<&str> {
        if !self.dev_email_logs_enabled() {
            return None;
        }
        self.dev_static_2fa_code
            .as_ref()
            .map(ExposeSecret::expose_secret)
    }
}

fn parse_env_or<T>(key: &str, default: T) -> Result<T>
where
    T: std::str::FromStr,
    T::Err: std::error::Error + Send + Sync + 'static,
{
    match env::var(key) {
        Ok(val) if !val.trim().is_empty() => val
            .trim()
            .parse::<T>()
            .with_context(|| format!("Invalid value for {key}: {val}")),
        _ => Ok(default),
    }
}

fn parse_bool_env(key: &str, default: bool) -> bool {
    match env::var(key) {
        Ok(val) => matches!(
            val.trim().to_lowercase().as_str(),
            "true" | "1" | "yes" | "on"
        ),
        Err(_) => default,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_config() -> Config {
        Config {
            app_env: AppEnv::Development,
            api_host: "127.0.0.1".into(),
            api_port: 8080,
            database_url: SecretString::from("postgres://unused".to_string()),
            database_max_connections: 5,
            redis_url: "redis://127.0.0.1:6379".into(),
            jwt_secret: SecretString::from("a-very-strong-custom-secret-key-at-least-32!"),
            jwt_expires_in_seconds: 3600,
            otp_expires_in_seconds: 300,
            otp_max_attempts: 5,
            task_cache_ttl_seconds: 300,
            uploads_dir: "./uploads".into(),
            enable_dev_email_logs: true,
            enable_seed_endpoint: true,
            dev_static_2fa_code: None,
            seed_admin_name: "System Admin".into(),
            seed_admin_email: "admin@example.com".into(),
            seed_admin_password: SecretString::from("AdminPass123!"),
            seed_staff_name: "James Bond".into(),
            seed_staff_email: "jamesbond@example.com".into(),
            seed_staff_password: SecretString::from("BondPass007!"),
            cors_allowed_origins: vec!["http://localhost:3000".into()],
        }
    }

    #[test]
    fn dev_config_with_static_2fa_is_valid() {
        let mut cfg = base_config();
        cfg.dev_static_2fa_code = Some(SecretString::from("123456"));
        assert!(cfg.validate().is_ok());
        assert_eq!(cfg.active_dev_static_2fa_code(), Some("123456"));
    }

    #[test]
    fn dev_static_2fa_rejects_non_numeric_or_wrong_length() {
        let mut cfg = base_config();
        cfg.dev_static_2fa_code = Some(SecretString::from("12ab56"));
        assert!(cfg.validate().is_err());

        cfg.dev_static_2fa_code = Some(SecretString::from("1234"));
        assert!(cfg.validate().is_err());
    }

    #[test]
    fn short_jwt_secret_is_rejected() {
        let mut cfg = base_config();
        cfg.jwt_secret = SecretString::from("too-short");
        assert!(cfg.validate().is_err());
    }

    #[test]
    fn production_rejects_default_jwt_and_dev_flags() {
        let mut cfg = base_config();
        cfg.app_env = AppEnv::Production;
        cfg.enable_dev_email_logs = false;
        cfg.enable_seed_endpoint = false;
        assert!(cfg.validate().is_ok());

        let mut with_default_jwt = cfg.clone();
        with_default_jwt.jwt_secret = SecretString::from(DEFAULT_DEV_JWT_SECRET);
        assert!(with_default_jwt.validate().is_err());

        let mut with_static_otp = cfg.clone();
        with_static_otp.dev_static_2fa_code = Some(SecretString::from("123456"));
        assert!(with_static_otp.validate().is_err());

        let mut with_dev_logs = cfg.clone();
        with_dev_logs.enable_dev_email_logs = true;
        assert!(with_dev_logs.validate().is_err());

        let mut with_seed = cfg;
        with_seed.enable_seed_endpoint = true;
        assert!(with_seed.validate().is_err());
    }
}
