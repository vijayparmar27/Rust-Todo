# Testing Guide & Coverage Matrix

All **39 automated Rust tests** (`18` unit + `21` integration) plus frontend typecheck, lint, and production build checks are included and verified.

## Prerequisites

Start PostgreSQL (`5433`) and Redis (`6379`) via Docker Compose:

```bash
docker compose -f docker-compose.dev.yml up -d --wait
```

> Each integration test creates its own isolated temporary PostgreSQL database (`task_manager_test_<id>`) and unique Redis key prefix (`test_<id>`), runs SQLx migrations, and cleans up both afterward. Tests serialize `CREATE/DROP DATABASE` via `DB_ADMIN_LOCK` to prevent PostgreSQL `template1` lock contention.

---

## Automated Commands

```bash
# Backend formatting, lint, and all 39 tests
cd backend
cargo fmt -- --check
cargo clippy --all-targets -- -D warnings
cargo test

# Frontend typecheck, lint, and production build
cd ../frontend
npm run typecheck
npm run lint
npm run build
```

Optional test environment overrides (defaults match `docker-compose.dev.yml`):

- `TEST_DATABASE_ADMIN_URL` (default: `postgres://postgres:postgres_dev_password@127.0.0.1:5433/postgres`)
- `TEST_REDIS_URL` (default: `redis://127.0.0.1:6379`)

---

## Unit Tests (`18` tests)

| Module | Test | What It Verifies |
| :--- | :--- | :--- |
| `config.rs` | `dev_config_with_static_2fa_is_valid` | Optional 6-digit `DEV_STATIC_2FA_CODE` works in development |
| `config.rs` | `dev_static_2fa_rejects_non_numeric_or_wrong_length` | Non-numeric or non-6-digit static OTP fails config validation |
| `config.rs` | `short_jwt_secret_is_rejected` | JWT secrets shorter than 32 chars fail startup validation |
| `config.rs` | `production_rejects_default_jwt_and_dev_flags` | `APP_ENV=production` refuses default JWT secret, `DEV_STATIC_2FA_CODE`, `ENABLE_DEV_EMAIL_LOGS=true`, and `ENABLE_SEED_ENDPOINT=true` |
| `models/mod.rs` | `role_slug_normalizes_and_rejects_invalid_values` | Dynamic role slug normalization and validation |
| `models/mod.rs` | `task_status_parses_and_rejects_unknown_values` | Strict `todo` / `in_progress` / `done` status parsing |
| `models/mod.rs` | `task_priority_parses_and_rejects_unknown_values` | Strict `low` / `medium` / `high` priority parsing |
| `dto/mod.rs` | `login_request_validates_email_and_password` | Email format and non-empty password validation |
| `dto/mod.rs` | `verify_2fa_request_validates_length` | 6-character code validation |
| `dto/mod.rs` | `create_and_assign_task_requests_validate_required_fields` | Non-empty task title and non-empty `task_ids` list |
| `dto/mod.rs` | `create_and_update_user_requests_validate_fields` | Validates `full_name`, `email`, `password` length, and update payload fields |
| `services/security.rs` | `otp_is_six_numeric_digits` | CSPRNG OTP always generates 6 zero-padded numeric digits |
| `services/security.rs` | `argon2_hash_and_verify_round_trip` | Argon2id hashes start with `$argon2` and reject wrong input |
| `services/security.rs` | `jwt_issue_and_verify_round_trip` | Valid HS256 JWT preserves `sub`, `email`, `role`, `iat`, `exp` |
| `services/security.rs` | `jwt_rejects_tampered_token` | Modified tokens are rejected |
| `services/security.rs` | `jwt_rejects_expired_token` | Expired tokens are rejected |
| `services/task.rs` | `detects_valid_image_magic_bytes_and_rejects_svg_or_script` | Magic-byte detection accepts PNG/JPEG/GIF/WebP and rejects SVG/script payloads |
| `services/task.rs` | `sanitizes_filename_and_blocks_path_traversal` | Sanitizes uploaded filenames and prevents path traversal |

---

## Integration Tests (`backend/tests/workflow_integration.rs` — `21` tests)

| PDF Expectation | Integration Test |
| :--- | :--- |
| Health & dependency checks | `health_and_readiness_endpoints_report_ok` |
| Admin and James Bond can be created | `seed_creates_admin_and_james_bond_idempotently` |
| Login creates 2FA challenge, no JWT, hashed code | `login_creates_2fa_challenge_without_jwt_and_hashes_code` |
| Wrong password & unknown user rejected | `login_rejects_wrong_password_and_unknown_user` |
| Valid 2FA returns JWT; reuse & concurrent replay rejected | `verify_2fa_returns_jwt_and_rejects_reuse_and_concurrent_replay` *(uses `tokio::join!`)* |
| Incorrect, expired, and locked (5 attempts) codes rejected | `verify_2fa_rejects_incorrect_expired_and_locked_codes` |
| Dev static 2FA env code still hashed & single-use | `dev_static_2fa_code_from_config_is_hashed_and_single_use` |
| Dev endpoints gated when disabled | `dev_email_log_and_seed_endpoints_respect_disabled_flags` |
| Missing/invalid JWT returns `401` | `unauthenticated_requests_return_401` |
| James Bond cannot create/assign/update/list all (`403`) | `james_bond_cannot_create_assign_update_or_list_all_tasks` |
| Admin creates 5 tasks, assigns 3, Bond sees exact JSON contract | `admin_creates_5_tasks_assigns_3_and_james_bond_views_exact_contract` |
| `view-my-tasks` caches per user (`false` -> `true`) & invalidates on update + reassignment (both old and new assignees) | `view_my_tasks_caches_per_user_and_invalidates_on_update_and_reassignment` |
| Admin creates team members (`POST /users`) & updates roles (`PATCH /users/{id}`) with live JWT RBAC, self-demotion guard, and Redis cache invalidation | `admin_can_create_team_members_and_assign_roles_with_live_rbac_and_cache_invalidation` |
| Security headers & `64 KiB` JSON body limit | `security_headers_and_body_size_limit_enforced` |
| Re-login revokes prior challenge & verify purges dev email log | `login_revokes_previous_challenge_and_purges_dev_email_after_verify` |
| Login rate limiting | `login_rate_limits_excessive_attempts` |
| JWT `alg: none` rejected without internal error leakage | `jwt_algorithm_none_rejected_without_leaking_internals` |
| Admin tasks & users endpoints cache with `X-Cache` headers | `admin_tasks_and_users_endpoints_cache_and_invalidate_with_x_cache_headers` |
| Dynamic roles CRUD, permissions caching & guards | `dynamic_roles_crud_permissions_caching_and_guards` |
| Dynamic `read`/`write`/`delete` module permissions enforced live | `module_permissions_read_write_delete_enforced_and_cached` |
| Task image upload, magic-byte validation, sanitization, RBAC, download & disk cleanup | `task_image_attachments_upload_auth_magic_bytes_and_cleanup` |

---

## Latest Verification Snapshot

- `cargo fmt -- --check`: PASS
- `cargo clippy --all-targets -- -D warnings`: PASS (0 warnings)
- `cargo test`: **18/18 unit tests passed**, **21/21 integration tests passed**
- `npm run typecheck`: PASS
- `npm run lint`: PASS
- `npm run build`: PASS (10 static routes including `/login`, `/admin`, `/admin/roles`, `/admin/tasks`, `/admin/users`, `/tasks`, `/icon.svg`)
