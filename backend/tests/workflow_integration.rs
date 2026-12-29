use std::path::PathBuf;
use std::sync::Arc;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use backend::config::{AppEnv, Config};
use backend::db::{postgres, redis as redis_db};
use backend::services::cache::CacheService;
use backend::state::AppState;
use http_body_util::BodyExt;
use redis::AsyncCommands;
use secrecy::SecretString;
use serde_json::{json, Value};
use sqlx::postgres::PgPoolOptions;
use sqlx::PgPool;
use tokio::sync::Mutex;
use tower::ServiceExt;
use uuid::Uuid;

// Serialize CREATE/DROP DATABASE calls to avoid PostgreSQL template1 lock contention
// when cargo test runs integration tests concurrently.
static DB_ADMIN_LOCK: Mutex<()> = Mutex::const_new(());

struct TestOptions {
    enable_dev_email_logs: bool,
    enable_seed_endpoint: bool,
    dev_static_2fa_code: Option<&'static str>,
}

impl Default for TestOptions {
    fn default() -> Self {
        Self {
            enable_dev_email_logs: true,
            enable_seed_endpoint: true,
            dev_static_2fa_code: None,
        }
    }
}

struct TestHarness {
    app: axum::Router,
    db: PgPool,
    admin_db_url: String,
    test_db_name: String,
    redis_prefix: String,
    redis_manager: redis::aio::ConnectionManager,
    uploads_dir: PathBuf,
}

impl TestHarness {
    async fn setup() -> Self {
        Self::setup_with_options(TestOptions::default()).await
    }

    async fn setup_with_options(opts: TestOptions) -> Self {
        let admin_db_url = std::env::var("TEST_DATABASE_ADMIN_URL").unwrap_or_else(|_| {
            "postgres://postgres:postgres_dev_password@127.0.0.1:5433/postgres".to_string()
        });
        let redis_url = std::env::var("TEST_REDIS_URL")
            .unwrap_or_else(|_| "redis://127.0.0.1:6379".to_string());

        let short_id = Uuid::new_v4().simple().to_string();
        let test_db_name = format!("task_manager_test_{}", &short_id[..12]);
        let redis_prefix = format!("test_{}", &short_id[..12]);
        let uploads_dir =
            std::env::temp_dir().join(format!("task_manager_uploads_{}", &short_id[..12]));

        {
            let _guard = DB_ADMIN_LOCK.lock().await;
            let admin_pool = PgPoolOptions::new()
                .max_connections(1)
                .connect(&admin_db_url)
                .await
                .expect("Failed to connect to PostgreSQL admin DB for integration test");

            sqlx::query(&format!(r#"CREATE DATABASE "{test_db_name}""#))
                .execute(&admin_pool)
                .await
                .expect("Failed to create temp test database");
            admin_pool.close().await;
        }

        let base_without_db = admin_db_url
            .rsplit_once('/')
            .map(|(prefix, _)| prefix)
            .expect("Invalid TEST_DATABASE_ADMIN_URL");
        let test_db_url = format!("{base_without_db}/{test_db_name}");

        let config = Arc::new(Config {
            app_env: AppEnv::Development,
            api_host: "127.0.0.1".to_string(),
            api_port: 0,
            database_url: SecretString::from(test_db_url),
            database_max_connections: 5,
            redis_url,
            jwt_secret: SecretString::from(
                "integration-test-secret-key-minimum-32-chars!".to_string(),
            ),
            jwt_expires_in_seconds: 3600,
            otp_expires_in_seconds: 300,
            otp_max_attempts: 5,
            task_cache_ttl_seconds: 300,
            enable_dev_email_logs: opts.enable_dev_email_logs,
            enable_seed_endpoint: opts.enable_seed_endpoint,
            dev_static_2fa_code: opts
                .dev_static_2fa_code
                .map(|code| SecretString::from(code.to_string())),
            seed_admin_name: "System Admin".to_string(),
            seed_admin_email: "admin@example.com".to_string(),
            seed_admin_password: SecretString::from("AdminPass123!".to_string()),
            seed_staff_name: "James Bond".to_string(),
            seed_staff_email: "jamesbond@example.com".to_string(),
            seed_staff_password: SecretString::from("BondPass007!".to_string()),
            cors_allowed_origins: vec!["http://localhost:3000".to_string()],
            uploads_dir: uploads_dir.to_string_lossy().to_string(),
        });

        let db = postgres::connect_postgres(&config)
            .await
            .expect("Failed to connect to temp test DB");
        postgres::run_migrations(&db)
            .await
            .expect("Failed to apply migrations to temp test DB");

        let redis_manager = redis_db::connect_redis(&config)
            .await
            .expect("Failed to connect to Redis for integration test");
        let cache = CacheService::new(
            redis_manager.clone(),
            config.task_cache_ttl_seconds,
            redis_prefix.clone(),
        );

        let state = AppState::new(config, db.clone(), cache);
        let app = backend::build_app(state);

        Self {
            app,
            db,
            admin_db_url,
            test_db_name,
            redis_prefix,
            redis_manager,
            uploads_dir,
        }
    }

    async fn request(
        &self,
        method: Method,
        uri: &str,
        bearer: Option<&str>,
        json_body: Option<Value>,
    ) -> (StatusCode, Value) {
        let mut builder = Request::builder().method(method).uri(uri);
        if let Some(token) = bearer {
            builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }

        let body = if let Some(payload) = json_body {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
            Body::from(payload.to_string())
        } else {
            Body::empty()
        };

        let response = self
            .app
            .clone()
            .oneshot(builder.body(body).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        let value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, value)
    }

    async fn upload_file(
        &self,
        uri: &str,
        bearer: Option<&str>,
        filename: &str,
        content_type: &str,
        data: &[u8],
    ) -> (StatusCode, Value) {
        let boundary = "----TaskFlowTestBoundary7MA4YWxkTrZu0gW";
        let mut body = Vec::new();
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\nContent-Type: {content_type}\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(data);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let mut builder = Request::builder().method(Method::POST).uri(uri).header(
            header::CONTENT_TYPE,
            format!("multipart/form-data; boundary={boundary}"),
        );
        if let Some(token) = bearer {
            builder = builder.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }

        let response = self
            .app
            .clone()
            .oneshot(builder.body(Body::from(body)).unwrap())
            .await
            .unwrap();
        let status = response.status();
        let bytes = response.into_body().collect().await.unwrap().to_bytes();
        let value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
        (status, value)
    }

    async fn seed(&self) {
        let (status, body) = self.request(Method::POST, "/seed/users", None, None).await;
        assert_eq!(status, StatusCode::OK, "seed failed: {body}");
    }

    async fn start_login(&self, email: &str, password: &str) -> (String, String) {
        let (status, login_body) = self
            .request(
                Method::POST,
                "/auth/login",
                None,
                Some(json!({ "email": email, "password": password })),
            )
            .await;
        assert_eq!(status, StatusCode::OK, "login failed: {login_body}");
        assert!(
            login_body.get("access_token").is_none(),
            "login MUST NOT return a JWT immediately"
        );
        let challenge_id = login_body["login_challenge_id"]
            .as_str()
            .expect("missing login_challenge_id")
            .to_string();

        let (log_status, log_body) = self
            .request(
                Method::GET,
                &format!("/dev/email-logs/latest?email={email}"),
                None,
                None,
            )
            .await;
        assert_eq!(
            log_status,
            StatusCode::OK,
            "dev email log missing: {log_body}"
        );
        let code = log_body["verification_code"]
            .as_str()
            .expect("missing verification_code")
            .to_string();

        (challenge_id, code)
    }

    async fn login_with_2fa(&self, email: &str, password: &str) -> (String, String, String) {
        let (challenge_id, code) = self.start_login(email, password).await;
        let (verify_status, verify_body) = self
            .request(
                Method::POST,
                "/auth/verify-2fa",
                None,
                Some(json!({
                    "login_challenge_id": challenge_id,
                    "code": code
                })),
            )
            .await;
        assert_eq!(
            verify_status,
            StatusCode::OK,
            "2fa verify failed: {verify_body}"
        );
        let token = verify_body["access_token"]
            .as_str()
            .expect("missing access_token")
            .to_string();
        (token, challenge_id, code)
    }

    async fn create_task(
        &self,
        admin_token: &str,
        title: &str,
        status: &str,
        priority: &str,
    ) -> String {
        let (code, body) = self
            .request(
                Method::POST,
                "/tasks",
                Some(admin_token),
                Some(json!({
                    "title": title,
                    "description": format!("Details for {title}"),
                    "status": status,
                    "priority": priority
                })),
            )
            .await;
        assert_eq!(code, StatusCode::CREATED, "create task failed: {body}");
        body["id"].as_str().unwrap().to_string()
    }

    async fn teardown(mut self) {
        self.db.close().await;
        let _ = std::fs::remove_dir_all(&self.uploads_dir);

        let pattern = format!("{}:*", self.redis_prefix);
        if let Ok(keys) = redis::cmd("KEYS")
            .arg(&pattern)
            .query_async::<Vec<String>>(&mut self.redis_manager)
            .await
        {
            if !keys.is_empty() {
                let _: Result<usize, _> = self.redis_manager.del(keys).await;
            }
        }

        let _guard = DB_ADMIN_LOCK.lock().await;
        if let Ok(admin_pool) = PgPoolOptions::new()
            .max_connections(1)
            .connect(&self.admin_db_url)
            .await
        {
            let _ = sqlx::query(&format!(
                r#"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{}' AND pid <> pg_backend_pid()"#,
                self.test_db_name
            ))
            .execute(&admin_pool)
            .await;
            let _ = sqlx::query(&format!(
                r#"DROP DATABASE IF EXISTS "{}""#,
                self.test_db_name
            ))
            .execute(&admin_pool)
            .await;
            admin_pool.close().await;
        }
    }
}

#[tokio::test]
async fn health_and_readiness_endpoints_report_ok() {
    let h = TestHarness::setup().await;

    let (status, health) = h.request(Method::GET, "/health", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(health["status"], "ok");

    let (status, ready) = h.request(Method::GET, "/ready", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(ready["status"], "ready");
    assert_eq!(ready["postgres"], "ok");
    assert_eq!(ready["redis"], "ok");

    h.teardown().await;
}

#[tokio::test]
async fn seed_creates_admin_and_james_bond_idempotently() {
    let h = TestHarness::setup().await;

    let (status, first) = h.request(Method::POST, "/seed/users", None, None).await;
    assert_eq!(status, StatusCode::OK);
    let users = first["users"].as_array().unwrap();
    assert_eq!(users.len(), 2);
    assert_eq!(users[0]["email"], "admin@example.com");
    assert_eq!(users[0]["role"], "admin");
    assert_eq!(users[0]["created"], true);
    assert_eq!(users[1]["email"], "jamesbond@example.com");
    assert_eq!(users[1]["role"], "staff");
    assert_eq!(users[1]["created"], true);

    let (status, second) = h.request(Method::POST, "/seed/users", None, None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(second["users"][0]["created"], false);
    assert_eq!(second["users"][1]["created"], false);

    h.teardown().await;
}

#[tokio::test]
async fn login_creates_2fa_challenge_without_jwt_and_hashes_code() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (challenge_id, code) = h.start_login("admin@example.com", "AdminPass123!").await;
    assert_eq!(code.len(), 6);
    assert!(code.chars().all(|c| c.is_ascii_digit()));

    // Ensure PostgreSQL stores only an Argon2id hash, never plaintext code.
    let stored_hash: (String,) =
        sqlx::query_as("SELECT code_hash FROM two_factor_challenges WHERE id = $1::uuid")
            .bind(&challenge_id)
            .fetch_one(&h.db)
            .await
            .unwrap();
    assert_ne!(stored_hash.0, code);
    assert!(stored_hash.0.starts_with("$argon2"));

    // Confirm email_logs recorded metadata for audit trail.
    let log_count: (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM email_logs WHERE challenge_id = $1::uuid")
            .bind(&challenge_id)
            .fetch_one(&h.db)
            .await
            .unwrap();
    assert_eq!(log_count.0, 1);

    h.teardown().await;
}

#[tokio::test]
async fn login_rejects_wrong_password_and_unknown_user() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (status, _) = h
        .request(
            Method::POST,
            "/auth/login",
            None,
            Some(json!({ "email": "admin@example.com", "password": "wrong-password" })),
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    let (status, _) = h
        .request(
            Method::POST,
            "/auth/login",
            None,
            Some(json!({ "email": "nobody@example.com", "password": "Password123!" })),
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    h.teardown().await;
}

#[tokio::test]
async fn verify_2fa_returns_jwt_and_rejects_reuse_and_concurrent_replay() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (challenge_id, code) = h.start_login("admin@example.com", "AdminPass123!").await;
    let payload = json!({ "login_challenge_id": challenge_id, "code": code });

    // Fire two concurrent verification attempts against the exact same challenge.
    let (res1, res2) = tokio::join!(
        h.request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(payload.clone())
        ),
        h.request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(payload.clone())
        ),
    );
    let statuses = [res1.0, res2.0];
    let ok_count = statuses.iter().filter(|&&s| s == StatusCode::OK).count();
    let unauth_count = statuses
        .iter()
        .filter(|&&s| s == StatusCode::UNAUTHORIZED)
        .count();
    assert_eq!(ok_count, 1, "exactly one concurrent replay may succeed");
    assert_eq!(unauth_count, 1, "duplicate concurrent replay must fail");

    // Sequential reuse after consumption is also rejected.
    let (reuse_status, _) = h
        .request(Method::POST, "/auth/verify-2fa", None, Some(payload))
        .await;
    assert_eq!(reuse_status, StatusCode::UNAUTHORIZED);

    h.teardown().await;
}

#[tokio::test]
async fn verify_2fa_rejects_incorrect_expired_and_locked_codes() {
    let h = TestHarness::setup().await;
    h.seed().await;

    // 1. Incorrect code rejected
    let (challenge_id, real_code) = h.start_login("admin@example.com", "AdminPass123!").await;
    let wrong_code = if real_code == "000000" {
        "111111"
    } else {
        "000000"
    };
    let (status, _) = h
        .request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(json!({ "login_challenge_id": challenge_id, "code": wrong_code })),
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // 2. Expired code rejected (even when code matches)
    sqlx::query(
        "UPDATE two_factor_challenges SET expires_at = NOW() - INTERVAL '10 seconds' WHERE id = $1::uuid",
    )
    .bind(&challenge_id)
    .execute(&h.db)
    .await
    .unwrap();
    let (status, _) = h
        .request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(json!({ "login_challenge_id": challenge_id, "code": real_code })),
        )
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);

    // 3. Challenge locks out after 5 failed attempts (429 Too Many Requests)
    let (lock_id, _) = h.start_login("admin@example.com", "AdminPass123!").await;
    for _ in 0..5 {
        let (status, _) = h
            .request(
                Method::POST,
                "/auth/verify-2fa",
                None,
                Some(json!({ "login_challenge_id": lock_id, "code": "999999" })),
            )
            .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }
    let (status, _) = h
        .request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(json!({ "login_challenge_id": lock_id, "code": "999999" })),
        )
        .await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);

    h.teardown().await;
}

#[tokio::test]
async fn dev_static_2fa_code_from_config_is_hashed_and_single_use() {
    let h = TestHarness::setup_with_options(TestOptions {
        dev_static_2fa_code: Some("123456"),
        ..Default::default()
    })
    .await;
    h.seed().await;

    let (challenge_id, logged_code) = h.start_login("admin@example.com", "AdminPass123!").await;
    assert_eq!(logged_code, "123456");

    // Still stored as Argon2id hash in PostgreSQL.
    let stored_hash: (String,) =
        sqlx::query_as("SELECT code_hash FROM two_factor_challenges WHERE id = $1::uuid")
            .bind(&challenge_id)
            .fetch_one(&h.db)
            .await
            .unwrap();
    assert_ne!(stored_hash.0, "123456");
    assert!(stored_hash.0.starts_with("$argon2"));

    // Works once, fails on reuse.
    let (status, _) = h
        .request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(json!({ "login_challenge_id": challenge_id, "code": "123456" })),
        )
        .await;
    assert_eq!(status, StatusCode::OK);

    let (reuse, _) = h
        .request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(json!({ "login_challenge_id": challenge_id, "code": "123456" })),
        )
        .await;
    assert_eq!(reuse, StatusCode::UNAUTHORIZED);

    h.teardown().await;
}

#[tokio::test]
async fn dev_email_log_and_seed_endpoints_respect_disabled_flags() {
    let h = TestHarness::setup_with_options(TestOptions {
        enable_dev_email_logs: false,
        enable_seed_endpoint: false,
        dev_static_2fa_code: None,
    })
    .await;

    let (seed_status, _) = h.request(Method::POST, "/seed/users", None, None).await;
    assert_eq!(seed_status, StatusCode::FORBIDDEN);

    let (log_status, _) = h
        .request(Method::GET, "/dev/email-logs/latest", None, None)
        .await;
    assert_eq!(log_status, StatusCode::FORBIDDEN);

    h.teardown().await;
}

#[tokio::test]
async fn unauthenticated_requests_return_401() {
    let h = TestHarness::setup().await;

    let (s1, _) = h.request(Method::GET, "/auth/me", None, None).await;
    let (s2, _) = h.request(Method::GET, "/users", None, None).await;
    let (s3, _) = h.request(Method::GET, "/tasks", None, None).await;
    let (s4, _) = h
        .request(
            Method::POST,
            "/tasks",
            None,
            Some(json!({ "title": "Nope", "status": "todo", "priority": "low" })),
        )
        .await;
    let (s5, _) = h
        .request(Method::GET, "/tasks/view-my-tasks", None, None)
        .await;

    for status in [s1, s2, s3, s4, s5] {
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }

    // Invalid bearer token also rejected
    let (s6, _) = h
        .request(
            Method::GET,
            "/tasks/view-my-tasks",
            Some("not-a-valid-jwt"),
            None,
        )
        .await;
    assert_eq!(s6, StatusCode::UNAUTHORIZED);

    h.teardown().await;
}

#[tokio::test]
async fn james_bond_cannot_create_assign_update_or_list_all_tasks() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (admin_token, _, _) = h.login_with_2fa("admin@example.com", "AdminPass123!").await;
    let task_id = h
        .create_task(&admin_token, "Admin Only Task", "todo", "high")
        .await;
    let (bond_token, _, _) = h
        .login_with_2fa("jamesbond@example.com", "BondPass007!")
        .await;

    let (create_status, create_body) = h
        .request(
            Method::POST,
            "/tasks",
            Some(&bond_token),
            Some(json!({ "title": "Unauthorized", "status": "todo", "priority": "high" })),
        )
        .await;
    assert_eq!(
        create_status,
        StatusCode::FORBIDDEN,
        "expected 403 on create: {create_body}"
    );

    let (assign_status, _) = h
        .request(
            Method::POST,
            "/tasks/assign",
            Some(&bond_token),
            Some(json!({
                "task_ids": [task_id],
                "assignee_email": "jamesbond@example.com"
            })),
        )
        .await;
    assert_eq!(assign_status, StatusCode::FORBIDDEN);

    let (update_status, _) = h
        .request(
            Method::PATCH,
            &format!("/tasks/{task_id}"),
            Some(&bond_token),
            Some(json!({ "status": "done" })),
        )
        .await;
    assert_eq!(update_status, StatusCode::FORBIDDEN);

    let (list_status, _) = h
        .request(Method::GET, "/tasks", Some(&bond_token), None)
        .await;
    assert_eq!(list_status, StatusCode::FORBIDDEN);

    let (users_status, _) = h
        .request(Method::GET, "/users", Some(&bond_token), None)
        .await;
    assert_eq!(users_status, StatusCode::FORBIDDEN);

    h.teardown().await;
}

#[tokio::test]
async fn admin_creates_5_tasks_assigns_3_and_james_bond_views_exact_contract() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (admin_token, _, _) = h.login_with_2fa("admin@example.com", "AdminPass123!").await;
    let specs = [
        ("Review Q1 API logs", "todo", "high"),
        ("Update JWT rotation doc", "todo", "medium"),
        ("Verify Redis eviction policy", "todo", "low"),
        ("Prepare release notes", "in_progress", "medium"),
        ("Archive legacy endpoints", "todo", "low"),
    ];
    let mut ids = Vec::new();
    for (title, status, priority) in specs {
        ids.push(h.create_task(&admin_token, title, status, priority).await);
    }
    assert_eq!(ids.len(), 5);

    let (assign_status, assign_body) = h
        .request(
            Method::POST,
            "/tasks/assign",
            Some(&admin_token),
            Some(json!({
                "task_ids": [&ids[0], &ids[1], &ids[2]],
                "assignee_email": "jamesbond@example.com"
            })),
        )
        .await;
    assert_eq!(
        assign_status,
        StatusCode::OK,
        "assign failed: {assign_body}"
    );
    assert_eq!(assign_body["assigned_tasks"].as_array().unwrap().len(), 3);

    let (bond_token, _, _) = h
        .login_with_2fa("jamesbond@example.com", "BondPass007!")
        .await;
    let (status, view) = h
        .request(Method::GET, "/tasks/view-my-tasks", Some(&bond_token), None)
        .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(view["user"]["email"], "jamesbond@example.com");
    assert_eq!(view["user"]["role"], "staff");
    assert_eq!(view["summary"]["total_assigned_tasks"], 3);
    assert_eq!(view["cache"]["hit"], false);

    let tasks = view["tasks"].as_array().unwrap();
    assert_eq!(tasks.len(), 3);
    for task in tasks {
        assert_eq!(task["assigned_to"], "jamesbond@example.com");
        assert!(task.get("id").is_some());
        assert!(task.get("title").is_some());
        assert!(task.get("status").is_some());
        assert!(task.get("priority").is_some());
    }

    // Confirm unassigned tasks are NOT visible to James Bond.
    let titles: Vec<&str> = tasks.iter().map(|t| t["title"].as_str().unwrap()).collect();
    assert!(!titles.contains(&"Prepare release notes"));
    assert!(!titles.contains(&"Archive legacy endpoints"));

    h.teardown().await;
}

#[tokio::test]
async fn view_my_tasks_caches_per_user_and_invalidates_on_update_and_reassignment() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (admin_token, _, _) = h.login_with_2fa("admin@example.com", "AdminPass123!").await;
    let t1 = h
        .create_task(&admin_token, "High task", "todo", "high")
        .await;
    let t2 = h
        .create_task(&admin_token, "Medium task", "todo", "medium")
        .await;
    let t3 = h.create_task(&admin_token, "Low task", "todo", "low").await;
    let (assign_status, _) = h
        .request(
            Method::POST,
            "/tasks/assign",
            Some(&admin_token),
            Some(json!({
                "task_ids": [&t1, &t2, &t3],
                "assignee_email": "jamesbond@example.com"
            })),
        )
        .await;
    assert_eq!(assign_status, StatusCode::OK);

    let (bond_token, _, _) = h
        .login_with_2fa("jamesbond@example.com", "BondPass007!")
        .await;

    // Cold read -> MISS; Admin's own cache is independent.
    let (_, bond_miss) = h
        .request(Method::GET, "/tasks/view-my-tasks", Some(&bond_token), None)
        .await;
    assert_eq!(bond_miss["cache"]["hit"], false);
    assert_eq!(bond_miss["summary"]["total_assigned_tasks"], 3);

    // Second read -> HIT.
    let (_, bond_hit) = h
        .request(Method::GET, "/tasks/view-my-tasks", Some(&bond_token), None)
        .await;
    assert_eq!(bond_hit["cache"]["hit"], true);

    // Admin's cache key is independent -> still MISS for Admin.
    let (_, admin_miss) = h
        .request(
            Method::GET,
            "/tasks/view-my-tasks",
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(admin_miss["cache"]["hit"], false);
    assert_eq!(admin_miss["summary"]["total_assigned_tasks"], 0);

    // Updating a task invalidates James Bond's cache.
    let (upd_status, _) = h
        .request(
            Method::PATCH,
            &format!("/tasks/{t1}"),
            Some(&admin_token),
            Some(json!({ "status": "in_progress" })),
        )
        .await;
    assert_eq!(upd_status, StatusCode::OK);

    let (_, after_update) = h
        .request(Method::GET, "/tasks/view-my-tasks", Some(&bond_token), None)
        .await;
    assert_eq!(after_update["cache"]["hit"], false);
    assert_eq!(after_update["tasks"][0]["status"], "in_progress");

    // Re-warm cache, then reassign one task from James Bond -> Admin.
    let (_, warmed) = h
        .request(Method::GET, "/tasks/view-my-tasks", Some(&bond_token), None)
        .await;
    assert_eq!(warmed["cache"]["hit"], true);
    let (_, admin_warmed) = h
        .request(
            Method::GET,
            "/tasks/view-my-tasks",
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(admin_warmed["cache"]["hit"], true);

    let (reassign_status, _) = h
        .request(
            Method::POST,
            "/tasks/assign",
            Some(&admin_token),
            Some(json!({
                "task_ids": [&t3],
                "assignee_email": "admin@example.com"
            })),
        )
        .await;
    assert_eq!(reassign_status, StatusCode::OK);

    // BOTH previous assignee (Bond) and new assignee (Admin) caches are invalidated.
    let (_, bond_after_reassign) = h
        .request(Method::GET, "/tasks/view-my-tasks", Some(&bond_token), None)
        .await;
    assert_eq!(bond_after_reassign["cache"]["hit"], false);
    assert_eq!(bond_after_reassign["summary"]["total_assigned_tasks"], 2);

    let (_, admin_after_reassign) = h
        .request(
            Method::GET,
            "/tasks/view-my-tasks",
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(admin_after_reassign["cache"]["hit"], false);
    assert_eq!(admin_after_reassign["summary"]["total_assigned_tasks"], 1);

    h.teardown().await;
}

#[tokio::test]
async fn admin_can_create_team_members_and_assign_roles_with_live_rbac_and_cache_invalidation() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (admin_token, _, _) = h.login_with_2fa("admin@example.com", "AdminPass123!").await;

    // 1. Admin creates a new staff team member with Argon2id-hashed password.
    let (create_status, created) = h
        .request(
            Method::POST,
            "/users",
            Some(&admin_token),
            Some(json!({
                "full_name": "Moneypenny",
                "email": "Moneypenny@Example.com",
                "password": "StrongPassword123!",
                "role": "staff"
            })),
        )
        .await;
    assert_eq!(
        create_status,
        StatusCode::CREATED,
        "create user failed: {created}"
    );
    assert_eq!(created["email"], "moneypenny@example.com");
    assert_eq!(created["role"], "staff");
    assert_eq!(created["assigned_task_count"], 0);
    let member_id = created["id"].as_str().unwrap().to_string();

    let stored_pw: (String,) =
        sqlx::query_as("SELECT hashed_password FROM users WHERE id = $1::uuid")
            .bind(&member_id)
            .fetch_one(&h.db)
            .await
            .unwrap();
    assert_ne!(stored_pw.0, "StrongPassword123!");
    assert!(stored_pw.0.starts_with("$argon2"));

    // Duplicate email rejected with 409 Conflict.
    let (dup_status, _) = h
        .request(
            Method::POST,
            "/users",
            Some(&admin_token),
            Some(json!({
                "full_name": "Duplicate User",
                "email": "moneypenny@example.com",
                "password": "AnotherPassword123!",
                "role": "staff"
            })),
        )
        .await;
    assert_eq!(dup_status, StatusCode::CONFLICT);

    // 2. Assign a task to the new member and confirm /users reports assigned_task_count = 1.
    let task_id = h
        .create_task(&admin_token, "Coordinate briefing", "todo", "medium")
        .await;
    let (assign_status, _) = h
        .request(
            Method::POST,
            "/tasks/assign",
            Some(&admin_token),
            Some(json!({
                "task_ids": [task_id],
                "assignee_id": member_id
            })),
        )
        .await;
    assert_eq!(assign_status, StatusCode::OK);

    let (list_status, list_body) = h
        .request(Method::GET, "/users", Some(&admin_token), None)
        .await;
    assert_eq!(list_status, StatusCode::OK);
    let listed_member = list_body["users"]
        .as_array()
        .unwrap()
        .iter()
        .find(|u| u["id"] == member_id)
        .expect("new member missing from GET /users");
    assert_eq!(listed_member["assigned_task_count"], 1);

    // 3. New staff member logs in via 2FA, warms cache, and cannot access admin routes.
    let (member_token, _, _) = h
        .login_with_2fa("moneypenny@example.com", "StrongPassword123!")
        .await;
    let (s_create, _) = h
        .request(
            Method::POST,
            "/tasks",
            Some(&member_token),
            Some(json!({ "title": "Forbidden", "status": "todo", "priority": "low" })),
        )
        .await;
    assert_eq!(s_create, StatusCode::FORBIDDEN);
    let (s_add_user, _) = h
        .request(
            Method::POST,
            "/users",
            Some(&member_token),
            Some(json!({
                "full_name": "Rogue User",
                "email": "rogue@example.com",
                "password": "Password123!",
                "role": "admin"
            })),
        )
        .await;
    assert_eq!(s_add_user, StatusCode::FORBIDDEN);
    let (s_patch_user, _) = h
        .request(
            Method::PATCH,
            &format!("/users/{member_id}"),
            Some(&member_token),
            Some(json!({ "role": "admin" })),
        )
        .await;
    assert_eq!(s_patch_user, StatusCode::FORBIDDEN);

    let (_, miss_before) = h
        .request(
            Method::GET,
            "/tasks/view-my-tasks",
            Some(&member_token),
            None,
        )
        .await;
    assert_eq!(miss_before["cache"]["hit"], false);
    assert_eq!(miss_before["user"]["role"], "staff");
    let (_, hit_before) = h
        .request(
            Method::GET,
            "/tasks/view-my-tasks",
            Some(&member_token),
            None,
        )
        .await;
    assert_eq!(hit_before["cache"]["hit"], true);

    // 4. Promote staff -> admin. Cache is invalidated and EXISTING JWT gains admin access immediately.
    let (promote_status, promoted) = h
        .request(
            Method::PATCH,
            &format!("/users/{member_id}"),
            Some(&admin_token),
            Some(json!({ "full_name": "Eve Moneypenny", "role": "admin" })),
        )
        .await;
    assert_eq!(promote_status, StatusCode::OK, "promote failed: {promoted}");
    assert_eq!(promoted["full_name"], "Eve Moneypenny");
    assert_eq!(promoted["role"], "admin");

    let (_, after_promote) = h
        .request(
            Method::GET,
            "/tasks/view-my-tasks",
            Some(&member_token),
            None,
        )
        .await;
    assert_eq!(after_promote["cache"]["hit"], false);
    assert_eq!(after_promote["user"]["role"], "admin");

    let (promoted_create_status, _) = h
        .request(
            Method::POST,
            "/tasks",
            Some(&member_token),
            Some(json!({ "title": "Now Allowed", "status": "todo", "priority": "high" })),
        )
        .await;
    assert_eq!(promoted_create_status, StatusCode::CREATED);

    // 5. Self-demotion is blocked.
    let (self_demote_status, _) = h
        .request(
            Method::PATCH,
            &format!("/users/{member_id}"),
            Some(&member_token),
            Some(json!({ "role": "staff" })),
        )
        .await;
    assert_eq!(self_demote_status, StatusCode::BAD_REQUEST);

    // 6. Another admin demotes them back to staff -> EXISTING JWT loses admin access immediately.
    let (demote_status, demoted) = h
        .request(
            Method::PATCH,
            &format!("/users/{member_id}"),
            Some(&admin_token),
            Some(json!({ "role": "staff" })),
        )
        .await;
    assert_eq!(demote_status, StatusCode::OK);
    assert_eq!(demoted["role"], "staff");

    let (after_demote_create, _) = h
        .request(
            Method::POST,
            "/tasks",
            Some(&member_token),
            Some(json!({ "title": "Blocked Again", "status": "todo", "priority": "low" })),
        )
        .await;
    assert_eq!(after_demote_create, StatusCode::FORBIDDEN);

    let (_, after_demote_view) = h
        .request(
            Method::GET,
            "/tasks/view-my-tasks",
            Some(&member_token),
            None,
        )
        .await;
    assert_eq!(after_demote_view["cache"]["hit"], false);
    assert_eq!(after_demote_view["user"]["role"], "staff");

    // 7. Empty PATCH and missing user return 400 and 404.
    let (empty_patch_status, _) = h
        .request(
            Method::PATCH,
            &format!("/users/{member_id}"),
            Some(&admin_token),
            Some(json!({})),
        )
        .await;
    assert_eq!(empty_patch_status, StatusCode::BAD_REQUEST);

    let (missing_status, _) = h
        .request(
            Method::PATCH,
            &format!("/users/{}", Uuid::new_v4()),
            Some(&admin_token),
            Some(json!({ "role": "staff" })),
        )
        .await;
    assert_eq!(missing_status, StatusCode::NOT_FOUND);

    // 8. Unauthenticated POST/PATCH /users return 401.
    let (unauth_post, _) = h
        .request(
            Method::POST,
            "/users",
            None,
            Some(json!({
                "full_name": "Anon User",
                "email": "anon@example.com",
                "password": "Password123!",
                "role": "staff"
            })),
        )
        .await;
    let (unauth_patch, _) = h
        .request(
            Method::PATCH,
            &format!("/users/{member_id}"),
            None,
            Some(json!({ "role": "admin" })),
        )
        .await;
    assert_eq!(unauth_post, StatusCode::UNAUTHORIZED);
    assert_eq!(unauth_patch, StatusCode::UNAUTHORIZED);

    h.teardown().await;
}

#[tokio::test]
async fn security_headers_and_body_size_limit_enforced() {
    let h = TestHarness::setup().await;

    let response = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();

    assert_eq!(response.status(), StatusCode::OK);
    let headers = response.headers();
    assert_eq!(
        headers
            .get("x-content-type-options")
            .and_then(|v| v.to_str().ok()),
        Some("nosniff")
    );
    assert_eq!(
        headers.get("x-frame-options").and_then(|v| v.to_str().ok()),
        Some("DENY")
    );
    assert_eq!(
        headers.get("referrer-policy").and_then(|v| v.to_str().ok()),
        Some("no-referrer")
    );
    assert_eq!(
        headers
            .get(header::CACHE_CONTROL)
            .and_then(|v| v.to_str().ok()),
        Some("no-store")
    );
    assert!(headers.get("permissions-policy").is_some());

    // Oversized body (> 64 KiB) rejected with 413 Payload Too Large.
    let huge_body = format!(
        r#"{{"email":"a@b.com","password":"{}"}}"#,
        "x".repeat(70_000)
    );
    let too_large = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::POST)
                .uri("/auth/login")
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(huge_body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(too_large.status(), StatusCode::PAYLOAD_TOO_LARGE);

    h.teardown().await;
}

#[tokio::test]
async fn login_revokes_previous_challenge_and_purges_dev_email_after_verify() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (old_challenge, old_code) = h.start_login("admin@example.com", "AdminPass123!").await;
    let (new_challenge, new_code) = h.start_login("admin@example.com", "AdminPass123!").await;

    // Prior unconsumed challenge is invalidated when a newer login starts.
    let (old_status, _) = h
        .request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(json!({ "login_challenge_id": old_challenge, "code": old_code })),
        )
        .await;
    assert_eq!(old_status, StatusCode::UNAUTHORIZED);

    // Newer challenge succeeds.
    let (new_status, _) = h
        .request(
            Method::POST,
            "/auth/verify-2fa",
            None,
            Some(json!({ "login_challenge_id": new_challenge, "code": new_code })),
        )
        .await;
    assert_eq!(new_status, StatusCode::OK);

    // Consumed dev email preview is deleted immediately from Redis.
    let (log_status, _) = h
        .request(
            Method::GET,
            "/dev/email-logs/latest?email=admin@example.com",
            None,
            None,
        )
        .await;
    assert_eq!(log_status, StatusCode::NOT_FOUND);

    h.teardown().await;
}

#[tokio::test]
async fn login_rate_limits_excessive_attempts() {
    let h = TestHarness::setup().await;
    h.seed().await;

    for _ in 0..10 {
        let (status, _) = h
            .request(
                Method::POST,
                "/auth/login",
                None,
                Some(json!({ "email": "admin@example.com", "password": "wrong-password" })),
            )
            .await;
        assert_eq!(status, StatusCode::UNAUTHORIZED);
    }

    let (limited_status, _) = h
        .request(
            Method::POST,
            "/auth/login",
            None,
            Some(json!({ "email": "admin@example.com", "password": "wrong-password" })),
        )
        .await;
    assert_eq!(limited_status, StatusCode::TOO_MANY_REQUESTS);

    h.teardown().await;
}

#[tokio::test]
async fn jwt_algorithm_none_rejected_without_leaking_internals() {
    let h = TestHarness::setup().await;

    // Unsigned JWT with alg=none
    let forged = "eyJhbGciOiJub25lIiwidHlwIjoiSldUIn0.eyJzdWIiOiIwMDAwMDAwMC0wMDAwLTAwMDAtMDAwMC0wMDAwMDAwMDAwMDEiLCJlbWFpbCI6ImFkbWluQGV4YW1wbGUuY29tIiwicm9sZSI6ImFkbWluIiwiaWF0IjoxNzAwMDAwMDAwLCJleHAiOjIwMDAwMDAwMDB9.";
    let (status, body) = h
        .request(Method::GET, "/tasks/view-my-tasks", Some(forged), None)
        .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    assert_eq!(body["error"]["message"], "Invalid or expired token.");

    h.teardown().await;
}

#[tokio::test]
async fn admin_tasks_and_users_endpoints_cache_and_invalidate_with_x_cache_headers() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (admin_token, _, _) = h.login_with_2fa("admin@example.com", "AdminPass123!").await;

    let header_of = |resp: &axum::response::Response| -> String {
        resp.headers()
            .get("x-cache")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string()
    };

    let get_with_header = |uri: &'static str, token: String| {
        let app = h.app.clone();
        async move {
            app.oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri(uri)
                    .header(header::AUTHORIZATION, format!("Bearer {token}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap()
        }
    };

    // GET /tasks: cold MISS -> warm HIT
    let r1 = get_with_header("/tasks", admin_token.clone()).await;
    assert_eq!(r1.status(), StatusCode::OK);
    assert_eq!(header_of(&r1), "MISS");

    let r2 = get_with_header("/tasks", admin_token.clone()).await;
    assert_eq!(r2.status(), StatusCode::OK);
    assert_eq!(header_of(&r2), "HIT");

    // Creating a task invalidates GET /tasks cache.
    let task_id = h
        .create_task(&admin_token, "Cache Test Task", "todo", "high")
        .await;
    let r3 = get_with_header("/tasks", admin_token.clone()).await;
    assert_eq!(r3.status(), StatusCode::OK);
    assert_eq!(header_of(&r3), "MISS");

    // GET /users: cold MISS -> warm HIT
    let u1 = get_with_header("/users", admin_token.clone()).await;
    assert_eq!(u1.status(), StatusCode::OK);
    assert_eq!(header_of(&u1), "MISS");

    let u2 = get_with_header("/users", admin_token.clone()).await;
    assert_eq!(u2.status(), StatusCode::OK);
    assert_eq!(header_of(&u2), "HIT");

    // Assigning task invalidates both GET /tasks and GET /users caches.
    let (assign_status, _) = h
        .request(
            Method::POST,
            "/tasks/assign",
            Some(&admin_token),
            Some(json!({
                "task_ids": [task_id],
                "assignee_email": "jamesbond@example.com"
            })),
        )
        .await;
    assert_eq!(assign_status, StatusCode::OK);

    let r4 = get_with_header("/tasks", admin_token.clone()).await;
    assert_eq!(header_of(&r4), "MISS");
    let u3 = get_with_header("/users", admin_token.clone()).await;
    assert_eq!(header_of(&u3), "MISS");

    // GET /tasks/view-my-tasks also emits X-Cache header.
    let m1 = get_with_header("/tasks/view-my-tasks", admin_token.clone()).await;
    assert_eq!(header_of(&m1), "MISS");
    let m2 = get_with_header("/tasks/view-my-tasks", admin_token.clone()).await;
    assert_eq!(header_of(&m2), "HIT");

    h.teardown().await;
}

#[tokio::test]
async fn dynamic_roles_crud_permissions_caching_and_guards() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (admin_token, _, _) = h.login_with_2fa("admin@example.com", "AdminPass123!").await;

    // 1. Default seeded system roles exist and GET /roles caches in Redis (MISS -> HIT).
    let r1 = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/roles")
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(r1.status(), StatusCode::OK);
    assert_eq!(
        r1.headers().get("x-cache").and_then(|v| v.to_str().ok()),
        Some("MISS")
    );
    let r1_body: Value =
        serde_json::from_slice(&r1.into_body().collect().await.unwrap().to_bytes()).unwrap();
    let roles_arr = r1_body["roles"].as_array().unwrap();
    assert_eq!(roles_arr.len(), 2);
    let admin_role_id = roles_arr.iter().find(|r| r["slug"] == "admin").unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();

    let r2 = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri("/roles")
                .header(header::AUTHORIZATION, format!("Bearer {admin_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(
        r2.headers().get("x-cache").and_then(|v| v.to_str().ok()),
        Some("HIT")
    );

    // 2. Create custom staff-level role "QA Engineer" (auto-slug qa_engineer).
    let (create_status, qa_role) = h
        .request(
            Method::POST,
            "/roles",
            Some(&admin_token),
            Some(json!({
                "name": "QA Engineer",
                "description": "Verifies releases and views assigned QA tasks.",
                "can_manage_workspace": false
            })),
        )
        .await;
    assert_eq!(
        create_status,
        StatusCode::CREATED,
        "create role failed: {qa_role}"
    );
    assert_eq!(qa_role["slug"], "qa_engineer");
    assert_eq!(qa_role["is_system"], false);
    assert_eq!(qa_role["can_manage_workspace"], false);
    let qa_role_id = qa_role["id"].as_str().unwrap().to_string();

    // Unknown role rejected when creating a user.
    let (bad_user_role, _) = h
        .request(
            Method::POST,
            "/users",
            Some(&admin_token),
            Some(json!({
                "full_name": "Unknown Role User",
                "email": "unknown@example.com",
                "password": "StrongPassword123!",
                "role": "nonexistent_role"
            })),
        )
        .await;
    assert_eq!(bad_user_role, StatusCode::BAD_REQUEST);

    // 3. Assign new user to custom role "qa_engineer"; verify RBAC blocks admin endpoints.
    let (u_status, qa_user) = h
        .request(
            Method::POST,
            "/users",
            Some(&admin_token),
            Some(json!({
                "full_name": "Q Branch",
                "email": "q@example.com",
                "password": "StrongPassword123!",
                "role": "qa_engineer"
            })),
        )
        .await;
    assert_eq!(
        u_status,
        StatusCode::CREATED,
        "create qa user failed: {qa_user}"
    );
    assert_eq!(qa_user["role"], "qa_engineer");
    let qa_user_id = qa_user["id"].as_str().unwrap().to_string();

    let (qa_token, _, _) = h
        .login_with_2fa("q@example.com", "StrongPassword123!")
        .await;
    let (blocked, _) = h
        .request(
            Method::POST,
            "/tasks",
            Some(&qa_token),
            Some(json!({ "title": "Nope", "status": "todo", "priority": "low" })),
        )
        .await;
    assert_eq!(blocked, StatusCode::FORBIDDEN);

    // 4. Cannot delete role while assigned to a user (409) or delete system admin (400).
    let (del_in_use, _) = h
        .request(
            Method::DELETE,
            &format!("/roles/{qa_role_id}"),
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(del_in_use, StatusCode::CONFLICT);

    let (del_system, _) = h
        .request(
            Method::DELETE,
            &format!("/roles/{admin_role_id}"),
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(del_system, StatusCode::BAD_REQUEST);

    let (strip_admin, _) = h
        .request(
            Method::PATCH,
            &format!("/roles/{admin_role_id}"),
            Some(&admin_token),
            Some(json!({ "can_manage_workspace": false })),
        )
        .await;
    assert_eq!(strip_admin, StatusCode::BAD_REQUEST);

    // 5. Elevate custom role "qa_engineer" to can_manage_workspace = true -> EXISTING JWT immediately gets access!
    let (elevate_status, elevated) = h
        .request(
            Method::PATCH,
            &format!("/roles/{qa_role_id}"),
            Some(&admin_token),
            Some(json!({ "can_manage_workspace": true })),
        )
        .await;
    assert_eq!(elevate_status, StatusCode::OK);
    assert_eq!(elevated["can_manage_workspace"], true);

    let (allowed_now, _) = h
        .request(
            Method::POST,
            "/tasks",
            Some(&qa_token),
            Some(
                json!({ "title": "Allowed by custom role", "status": "todo", "priority": "high" }),
            ),
        )
        .await;
    assert_eq!(allowed_now, StatusCode::CREATED);

    // 6. Reassign user back to staff and delete custom role cleanly.
    let (reassign_role, _) = h
        .request(
            Method::PATCH,
            &format!("/users/{qa_user_id}"),
            Some(&admin_token),
            Some(json!({ "role": "staff" })),
        )
        .await;
    assert_eq!(reassign_role, StatusCode::OK);

    let (del_ok, _) = h
        .request(
            Method::DELETE,
            &format!("/roles/{qa_role_id}"),
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(del_ok, StatusCode::OK);

    h.teardown().await;
}

#[tokio::test]
async fn module_permissions_read_write_delete_enforced_and_cached() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (admin_token, _, _) = h.login_with_2fa("admin@example.com", "AdminPass123!").await;

    // 1. Create a granular role: tasks R/W (NO delete), users R only, roles none.
    let (create_status, custom_role) = h
        .request(
            Method::POST,
            "/roles",
            Some(&admin_token),
            Some(json!({
                "name": "Task Lead",
                "description": "Can view and manage tasks, view users, no deletes.",
                "can_manage_workspace": false,
                "permissions": [
                    { "module": "tasks", "can_read": true, "can_write": true, "can_delete": false },
                    { "module": "users", "can_read": true, "can_write": false, "can_delete": false },
                    { "module": "roles", "can_read": false, "can_write": false, "can_delete": false }
                ]
            })),
        )
        .await;
    assert_eq!(create_status, StatusCode::CREATED, "{custom_role}");
    let role_id = custom_role["id"].as_str().unwrap().to_string();

    let (u_status, lead_user) = h
        .request(
            Method::POST,
            "/users",
            Some(&admin_token),
            Some(json!({
                "full_name": "Felix Leiter",
                "email": "felix@example.com",
                "password": "StrongPassword123!",
                "role": "task_lead"
            })),
        )
        .await;
    assert_eq!(u_status, StatusCode::CREATED, "{lead_user}");
    let lead_user_id = lead_user["id"].as_str().unwrap().to_string();

    let (lead_token, _, _) = h
        .login_with_2fa("felix@example.com", "StrongPassword123!")
        .await;

    // 2. Verify allowed actions: tasks:read, tasks:write, users:read
    let (s, _) = h
        .request(Method::GET, "/tasks", Some(&lead_token), None)
        .await;
    assert_eq!(s, StatusCode::OK);
    let task_id = h
        .create_task(&lead_token, "Lead Created Task", "todo", "medium")
        .await;
    let (s, _) = h
        .request(Method::GET, "/users", Some(&lead_token), None)
        .await;
    assert_eq!(s, StatusCode::OK);

    // 3. Verify denied actions: tasks:delete, users:write, users:delete, roles:read
    let (s, body) = h
        .request(
            Method::DELETE,
            &format!("/tasks/{task_id}"),
            Some(&lead_token),
            None,
        )
        .await;
    assert_eq!(
        s,
        StatusCode::FORBIDDEN,
        "expected 403 tasks:delete: {body}"
    );
    assert!(body["error"]["message"]
        .as_str()
        .unwrap()
        .contains("tasks:delete"));

    let (s, _) = h
        .request(
            Method::POST,
            "/users",
            Some(&lead_token),
            Some(json!({
                "full_name": "Blocked",
                "email": "blocked@example.com",
                "password": "Password123!",
                "role": "staff"
            })),
        )
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    let (s, _) = h
        .request(Method::GET, "/roles", Some(&lead_token), None)
        .await;
    assert_eq!(s, StatusCode::FORBIDDEN);

    // 4. Dynamically grant tasks:delete to task_lead -> existing JWT immediately allowed!
    let (p_status, _) = h
        .request(
            Method::PATCH,
            &format!("/roles/{role_id}"),
            Some(&admin_token),
            Some(json!({
                "permissions": [
                    { "module": "tasks", "can_read": true, "can_write": true, "can_delete": true },
                    { "module": "users", "can_read": true, "can_write": false, "can_delete": false },
                    { "module": "roles", "can_read": false, "can_write": false, "can_delete": false }
                ]
            })),
        )
        .await;
    assert_eq!(p_status, StatusCode::OK);

    // 5. Verify granular role keeps can_manage_workspace = false, cannot bypass last-admin guard,
    //    and assign_tasks returns the assignee's real module permissions.
    assert_eq!(custom_role["can_manage_workspace"], false);
    let (viewer_role_status, viewer_role) = h
        .request(
            Method::POST,
            "/roles",
            Some(&admin_token),
            Some(json!({
                "name": "Task Viewer",
                "description": "Read-only access to tasks.",
                "can_manage_workspace": false,
                "permissions": [
                    { "module": "tasks", "can_read": true, "can_write": false, "can_delete": false },
                    { "module": "users", "can_read": false, "can_write": false, "can_delete": false },
                    { "module": "roles", "can_read": false, "can_write": false, "can_delete": false }
                ]
            })),
        )
        .await;
    assert_eq!(viewer_role_status, StatusCode::CREATED, "{viewer_role}");
    assert_eq!(viewer_role["can_manage_workspace"], false);

    let (assign_res_status, assign_res) = h
        .request(
            Method::POST,
            "/tasks/assign",
            Some(&admin_token),
            Some(json!({
                "task_ids": [&task_id],
                "assignee_id": lead_user_id
            })),
        )
        .await;
    assert_eq!(assign_res_status, StatusCode::OK, "{assign_res}");
    let assignee_perms = assign_res["assignee"]["permissions"].as_array().unwrap();
    let tasks_perm = assignee_perms
        .iter()
        .find(|p| p["module"] == "tasks")
        .unwrap();
    assert_eq!(tasks_perm["can_read"], true);
    assert_eq!(tasks_perm["can_write"], true);
    assert_eq!(tasks_perm["can_delete"], true);

    // Second real admin tries to demote sole remaining admin? Instead, create a viewer user
    // and confirm another user with task_lead cannot make the sole admin demotable or deletable.
    let (admin_list_status, users_list) = h
        .request(Method::GET, "/users", Some(&admin_token), None)
        .await;
    assert_eq!(admin_list_status, StatusCode::OK);
    let admin_id = users_list["users"]
        .as_array()
        .unwrap()
        .iter()
        .find(|u| u["email"] == "admin@example.com")
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    // Temporarily give lead_user a co-admin? No: check DELETE by creating a user-manager role
    // with users:write + users:delete (but NO roles:write), and verify deleting the sole admin -> 409.
    let (um_role_status, um_role) = h
        .request(
            Method::POST,
            "/roles",
            Some(&admin_token),
            Some(json!({
                "name": "User Manager",
                "can_manage_workspace": false,
                "permissions": [
                    { "module": "tasks", "can_read": false, "can_write": false, "can_delete": false },
                    { "module": "users", "can_read": true, "can_write": true, "can_delete": true },
                    { "module": "roles", "can_read": false, "can_write": false, "can_delete": false }
                ]
            })),
        )
        .await;
    assert_eq!(um_role_status, StatusCode::CREATED, "{um_role}");
    let (um_user_status, _) = h
        .request(
            Method::POST,
            "/users",
            Some(&admin_token),
            Some(json!({
                "full_name": "HR Manager",
                "email": "hr@example.com",
                "password": "StrongPassword123!",
                "role": "user_manager"
            })),
        )
        .await;
    assert_eq!(um_user_status, StatusCode::CREATED);
    let (um_token, _, _) = h
        .login_with_2fa("hr@example.com", "StrongPassword123!")
        .await;

    let (demote_last_admin, _) = h
        .request(
            Method::PATCH,
            &format!("/users/{admin_id}"),
            Some(&um_token),
            Some(json!({ "role": "staff" })),
        )
        .await;
    assert_eq!(demote_last_admin, StatusCode::CONFLICT);
    let (delete_last_admin, _) = h
        .request(
            Method::DELETE,
            &format!("/users/{admin_id}"),
            Some(&um_token),
            None,
        )
        .await;
    assert_eq!(delete_last_admin, StatusCode::CONFLICT);

    // 6. Clean up the task created by lead_user before deleting lead_user.
    let (del_task, _) = h
        .request(
            Method::DELETE,
            &format!("/tasks/{task_id}"),
            Some(&lead_token),
            None,
        )
        .await;
    assert_eq!(del_task, StatusCode::OK);

    // 7. Admin can delete the team member (tasks created_by_id is clear now).
    let (del_user, _) = h
        .request(
            Method::DELETE,
            &format!("/users/{lead_user_id}"),
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(del_user, StatusCode::OK);

    // Deleted user's existing JWT is rejected on next call (cache evicted).
    let (after_del, _) = h
        .request(Method::GET, "/tasks/view-my-tasks", Some(&lead_token), None)
        .await;
    assert_eq!(after_del, StatusCode::UNAUTHORIZED);

    h.teardown().await;
}

#[tokio::test]
async fn task_image_attachments_upload_auth_magic_bytes_and_cleanup() {
    let h = TestHarness::setup().await;
    h.seed().await;

    let (admin_token, _, _) = h.login_with_2fa("admin@example.com", "AdminPass123!").await;
    let (bond_token, _, _) = h
        .login_with_2fa("jamesbond@example.com", "BondPass007!")
        .await;

    let assigned_task = h
        .create_task(&admin_token, "Inspect intel photo", "todo", "high")
        .await;
    let unassigned_task = h
        .create_task(&admin_token, "Internal admin task", "todo", "low")
        .await;

    let (assign_status, _) = h
        .request(
            Method::POST,
            "/tasks/assign",
            Some(&admin_token),
            Some(json!({
                "task_ids": [&assigned_task],
                "assignee_email": "jamesbond@example.com"
            })),
        )
        .await;
    assert_eq!(assign_status, StatusCode::OK);

    // Valid minimal 1x1 transparent PNG.
    let valid_png: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44,
        0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00, 0x00, 0x1F,
        0x15, 0xC4, 0x89, 0x00, 0x00, 0x00, 0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00,
        0x01, 0x00, 0x00, 0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];

    // 1. Admin uploads a valid PNG with path-traversal filename (must be sanitized).
    let (upload_status, uploaded) = h
        .upload_file(
            &format!("/tasks/{assigned_task}/attachments"),
            Some(&admin_token),
            "../../evidence.png",
            "image/png",
            valid_png,
        )
        .await;
    assert_eq!(
        upload_status,
        StatusCode::CREATED,
        "upload failed: {uploaded}"
    );
    let att_id = uploaded["id"].as_str().unwrap().to_string();
    assert_eq!(uploaded["content_type"], "image/png");
    assert!(!uploaded["original_filename"]
        .as_str()
        .unwrap()
        .contains(".."));

    // Confirm attachment_count == 1 in GET /tasks while /tasks/view-my-tasks keeps exact contract.
    let (list_tasks_status, tasks_body) = h
        .request(Method::GET, "/tasks", Some(&admin_token), None)
        .await;
    assert_eq!(list_tasks_status, StatusCode::OK);
    let task_entry = tasks_body["tasks"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["id"] == assigned_task)
        .unwrap();
    assert_eq!(task_entry["attachment_count"], 1);

    // 2. Reject SVG/script disguised as .png.
    let fake_png = b"<svg onload=\"alert(1)\"></svg>";
    let (bad_status, _) = h
        .upload_file(
            &format!("/tasks/{assigned_task}/attachments"),
            Some(&admin_token),
            "evil.png",
            "image/png",
            fake_png,
        )
        .await;
    assert_eq!(bad_status, StatusCode::BAD_REQUEST);

    // 3. Assigned staff CAN list and download their task's attachment.
    let (bond_list_status, bond_list) = h
        .request(
            Method::GET,
            &format!("/tasks/{assigned_task}/attachments"),
            Some(&bond_token),
            None,
        )
        .await;
    assert_eq!(bond_list_status, StatusCode::OK);
    assert_eq!(bond_list["attachments"].as_array().unwrap().len(), 1);

    let dl_resp = h
        .app
        .clone()
        .oneshot(
            Request::builder()
                .method(Method::GET)
                .uri(format!("/tasks/{assigned_task}/attachments/{att_id}"))
                .header(header::AUTHORIZATION, format!("Bearer {bond_token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(dl_resp.status(), StatusCode::OK);
    assert_eq!(
        dl_resp
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok()),
        Some("image/png")
    );
    assert_eq!(
        dl_resp
            .headers()
            .get("x-content-type-options")
            .and_then(|v| v.to_str().ok()),
        Some("nosniff")
    );
    let dl_bytes = dl_resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(dl_bytes.as_ref(), valid_png);

    // 4. Staff CANNOT upload, delete, or view unassigned task attachments.
    let (staff_upload, _) = h
        .upload_file(
            &format!("/tasks/{assigned_task}/attachments"),
            Some(&bond_token),
            "staff.png",
            "image/png",
            valid_png,
        )
        .await;
    assert_eq!(staff_upload, StatusCode::FORBIDDEN);

    let (staff_del, _) = h
        .request(
            Method::DELETE,
            &format!("/tasks/{assigned_task}/attachments/{att_id}"),
            Some(&bond_token),
            None,
        )
        .await;
    assert_eq!(staff_del, StatusCode::FORBIDDEN);

    let (unassigned_list, _) = h
        .request(
            Method::GET,
            &format!("/tasks/{unassigned_task}/attachments"),
            Some(&bond_token),
            None,
        )
        .await;
    assert_eq!(unassigned_list, StatusCode::FORBIDDEN);

    // 5. Unauthenticated download returns 401.
    let (unauth_dl, _) = h
        .request(
            Method::GET,
            &format!("/tasks/{assigned_task}/attachments/{att_id}"),
            None,
            None,
        )
        .await;
    assert_eq!(unauth_dl, StatusCode::UNAUTHORIZED);

    // 6. Confirm file exists on disk, then delete attachment and confirm disk cleanup.
    let stored_before: Vec<_> = std::fs::read_dir(&h.uploads_dir)
        .unwrap()
        .filter_map(Result::ok)
        .collect();
    assert_eq!(stored_before.len(), 1);

    let (del_att_status, _) = h
        .request(
            Method::DELETE,
            &format!("/tasks/{assigned_task}/attachments/{att_id}"),
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(del_att_status, StatusCode::OK);

    let stored_after_att_del: Vec<_> = std::fs::read_dir(&h.uploads_dir)
        .unwrap()
        .filter_map(Result::ok)
        .collect();
    assert_eq!(stored_after_att_del.len(), 0);

    // 7. Upload to unassigned_task and confirm DELETE /tasks/{id} cleans up disk file.
    let (u2_status, _) = h
        .upload_file(
            &format!("/tasks/{unassigned_task}/attachments"),
            Some(&admin_token),
            "cleanup.png",
            "image/png",
            valid_png,
        )
        .await;
    assert_eq!(u2_status, StatusCode::CREATED);
    assert_eq!(
        std::fs::read_dir(&h.uploads_dir)
            .unwrap()
            .filter_map(Result::ok)
            .count(),
        1
    );

    let (del_task_status, _) = h
        .request(
            Method::DELETE,
            &format!("/tasks/{unassigned_task}"),
            Some(&admin_token),
            None,
        )
        .await;
    assert_eq!(del_task_status, StatusCode::OK);
    assert_eq!(
        std::fs::read_dir(&h.uploads_dir)
            .unwrap()
            .filter_map(Result::ok)
            .count(),
        0
    );

    h.teardown().await;
}
