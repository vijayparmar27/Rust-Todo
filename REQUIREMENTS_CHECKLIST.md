# Assessment Requirements Checklist

Complete audit of [Full_Stack_Rust_Developer_Coding_Assessment.docx (1).pdf](./Full_Stack_Rust_Developer_Coding_Assessment.docx%20(1).pdf) against the implemented codebase.

## Required 11-Step Workflow

| Step | Requirement | Implementation | Verified By | Status |
| :---: | :--- | :--- | :--- | :---: |
| 1 | Create Admin and James Bond | `POST /seed/users` (`backend/src/services/seed.rs`) | `seed_creates_admin_and_james_bond_idempotently` + live run | DONE |
| 2 | Admin login triggers 2FA email code, returns `login_challenge_id` (no JWT) | `POST /auth/login` (`backend/src/services/auth.rs`) | `login_creates_2fa_challenge_without_jwt_and_hashes_code` | DONE |
| 3 | Retrieve code from dev email log or console output | `GET /dev/email-logs/latest?email=` + `tracing::info!` log | `login_creates_2fa_challenge_without_jwt_and_hashes_code` + UI helper | DONE |
| 4 | Verify Admin 2FA and receive Admin JWT | `POST /auth/verify-2fa` | `verify_2fa_returns_jwt_and_rejects_reuse_and_concurrent_replay` | DONE |
| 5 | Create exactly 5 tasks as Admin | `POST /tasks` (`RequireAdmin`) | `admin_creates_5_tasks_assigns_3_and_james_bond_views_exact_contract` + live run | DONE |
| 6 | Assign exactly 3 tasks to James Bond | `POST /tasks/assign` (`RequireAdmin`, transactional) | `admin_creates_5_tasks_assigns_3_and_james_bond_views_exact_contract` + live run | DONE |
| 7 | James Bond login + retrieve 2FA code | `POST /auth/login` + `GET /dev/email-logs/latest?email=jamesbond@example.com` | Browser E2E + live run | DONE |
| 8 | Verify James Bond 2FA -> JWT | `POST /auth/verify-2fa` | Browser E2E + live run | DONE |
| 9 | James Bond `POST /tasks` returns `403 Forbidden` | `RequireAdmin` extractor (`backend/src/middleware/auth.rs`) | `james_bond_cannot_create_assign_update_or_list_all_tasks` + UI RBAC card | DONE |
| 10 | View James Bond's tasks in frontend (exact 3 tasks) | `frontend/src/app/tasks/page.tsx` -> `GET /tasks/view-my-tasks` | Browser E2E (`docs/screenshots/tasks-view-rbac.png`) | DONE |
| 11 | Second `GET /tasks/view-my-tasks` returns `cache.hit = true` | Redis per-user cache (`backend/src/services/cache.rs`) | `view_my_tasks_caches_per_user_and_invalidates_on_update_and_reassignment` + live run | DONE |

## Expected API Shape

| Endpoint | Purpose | Status |
| :--- | :--- | :---: |
| `POST /seed/users` | Create Admin & James Bond idempotently (dev-gated) | DONE |
| `POST /auth/login` | Validate credentials, create 2FA challenge, emit email event | DONE |
| `GET /dev/email-logs/latest` | Dev-only endpoint to inspect latest OTP (supports `?email=`) | DONE |
| `POST /auth/verify-2fa` | Verify OTP (5m TTL, single-use, attempt cap) & issue JWT | DONE |
| `POST /tasks` | Create task (Admin only; `403` for staff) | DONE |
| `POST /tasks/assign` | Assign tasks (Admin only; invalidates affected caches) | DONE |
| `GET /tasks/view-my-tasks` | Assigned tasks for current user with `summary` & `cache.hit` | DONE |
| Extra: `GET /health`, `GET /ready`, `GET /auth/me`, `GET/POST /users`, `PATCH/DELETE /users/{id}`, `GET/POST /roles`, `PATCH/DELETE /roles/{id}`, `GET /tasks`, `PATCH/DELETE /tasks/{id}`, `GET/POST /tasks/{id}/attachments`, `GET/DELETE /tasks/{id}/attachments/{attachment_id}`, `GET /swagger-ui/` | Readiness, session check, dynamic team/role/permission CRUD, task updates & deletion, image attachments, OpenAPI | DONE |

## Minimum Data Model

| Model | Table / Migration | Fields Included | Status |
| :--- | :--- | :--- | :---: |
| `User` | `users` (`0001_create_users.sql`) | `id`, `full_name`, `email`, `hashed_password`, `role`, `created_at`, `updated_at` | DONE |
| `Task` | `tasks` (`0002_create_tasks.sql`) | `id`, `title`, `description`, `status`, `priority`, `created_by_id`, `assigned_to_id`, `created_at`, `updated_at` | DONE |
| `TwoFactorChallenge` | `two_factor_challenges` (`0003_create_auth_and_email_logs.sql`) | `id`, `user_id`, `code_hash` (Argon2id), `attempts`, `expires_at`, `used_at`, `created_at` | DONE |
| `EmailLog` | `email_logs` (`0003_create_auth_and_email_logs.sql`) | `id`, `recipient_email`, `subject`, `challenge_id`, `status`, `sent_at`, `expires_at` (no plaintext OTP) | DONE |

## Security, 2FA & Caching Rules

- [x] First login never returns a JWT (`LoginResponse` has no token field)
- [x] Codes expire after 5 minutes (`OTP_EXPIRES_IN_SECONDS=300`)
- [x] Codes are single-use via atomic SQL `UPDATE ... WHERE used_at IS NULL`
- [x] Incorrect, expired, reused, concurrently replayed, and brute-forced (`>= 5` attempts -> `429`) codes are rejected
- [x] Persisted challenge code is Argon2id-hashed (`two_factor_challenges.code_hash`); `email_logs` stores metadata only
- [x] Optional dev static OTP (`DEV_STATIC_2FA_CODE` in `.env`) is strictly blocked in `APP_ENV=production`
- [x] Per-user Redis caching (`tasks:view-my-tasks:{user_id}`) with `cache.hit: false` then `true`
- [x] Transactional invalidation on `POST /tasks/assign` and `PATCH /tasks/{id}` for **both old and new** assignees

## Technical Stack Compliance

- [x] Rust stable Edition 2021+, Axum, Tokio, Serde
- [x] SQLx + PostgreSQL 16 + SQL migrations (`backend/migrations/`)
- [x] Redis 7 (`ConnectionManager`)
- [x] Argon2id password/OTP hashing + HS256 JWT
- [x] Next.js (App Router, TypeScript) + Tailwind CSS v4 with separated `lib/api/*` and `components/*`
- [x] `cargo fmt`, `cargo clippy --all-targets -- -D warnings`, `cargo test` (18 unit + 21 integration)
- [x] Optional extras included: Docker Compose (`dev` + full stack), OpenAPI/Swagger UI, structured JSON `tracing`

## Submission Artifacts Checklist

- [x] `README.md` (setup, migrations, run, seed, `curl` validation, test instructions, pasted final `GET /tasks/view-my-tasks` response)
- [x] `AI_USAGE.md`
- [x] `TESTING.md` & `REQUIREMENTS_CHECKLIST.md`
- [x] `.env.example`, `backend/.env.example`, `frontend/.env.example`
- [x] Application code, SQL migrations, unit & integration tests
- [x] Screenshots in `docs/screenshots/`
- [ ] Push to a GitHub repository *(run `git init`, commit, and push when ready)*
