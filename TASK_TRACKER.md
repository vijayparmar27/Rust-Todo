# Task Tracker

Live build and submission tracker for **TaskFlow** (`backend/` Rust Axum + `frontend/` Next.js Tailwind + PostgreSQL 16 + Redis 7).

**Overall Status:** Core application, tests, docs, and screenshots **complete** — ready for final DB reset (optional) and GitHub push.

---

## Phase Progress

| Phase | Scope | Status | Verification |
| :---: | :--- | :---: | :--- |
| 1 | Workspace scaffold, `.env.example`, Docker Compose (`dev` + full) | DONE | `postgres` (`5433`) & `redis` (`6379`) healthy |
| 2 | Backend config, error envelope, SQLx migrations, Redis pool, health/ready | DONE | Migrations auto-applied; `/ready` returns `200` |
| 3 | Auth, Argon2id, 2FA (5m TTL, single-use, lockout), dev email logs, RBAC | DONE | Integration tests + concurrent replay test pass |
| 4 | Tasks CRUD/assign/update, transactional Redis cache invalidation, Swagger UI | DONE | Exact JSON contract + `MISS -> HIT` verified |
| 5 | Next.js App Router + Tailwind CSS UI (`/login`, `/admin`, `/tasks`) | DONE | `typecheck`, `lint`, `build`, browser E2E pass |
| 6 | Unit tests (`15`), integration tests (`12`), CI workflow, validation script | DONE | `cargo test` 27/27 pass; `clippy -D warnings` pass |
| 7 | Documentation (`README`, `ARCHITECTURE`, `TESTING`, `REQUIREMENTS_CHECKLIST`, `AI_USAGE`, `AGENTS`) & 3 screenshots | DONE | 0 console errors; 3 screenshots in `docs/screenshots/` |
| 8 | Final submission prep (clean 5/3 live DB + push to GitHub) | PENDING | See remaining actions below |

---

## Completed Tasks

### Infrastructure & Database
- [x] Create `docker-compose.dev.yml` (PostgreSQL 16 on `5433:5432` + Redis 7 on `6379:6379`)
- [x] Create `docker-compose.yml` (full stack: `postgres`, `redis`, `backend`, `frontend`)
- [x] Create multi-stage `backend/Dockerfile` and `frontend/Dockerfile` (`standalone`)
- [x] Create SQL migrations `0001_create_users.sql`, `0002_create_tasks.sql`, `0003_create_auth_and_email_logs.sql`
- [x] Add `.env.example`, `backend/.env.example`, `frontend/.env.example`, `.gitignore`, `.editorconfig`

### Backend (Rust + Axum + SQLx + Redis)
- [x] Implement `config.rs` (`SecretString`, production safety guards, optional `DEV_STATIC_2FA_CODE`)
- [x] Implement unified `error.rs` JSON envelope + SQLx/validator error mapping
- [x] Implement `repositories/` (`user_repo`, `task_repo`, `auth_repo`) with `FOR UPDATE` transactions
- [x] Implement `services/` (`security`, `auth`, `email`, `task`, `cache`, `seed`)
- [x] Implement `middleware/auth.rs` (`AuthUser` and `RequireAdmin` extractors)
- [x] Implement all handlers (`health`, `ready`, `seed`, `login`, `verify-2fa`, `me`, `dev/email-logs/latest`, `users`, `tasks`, `tasks/assign`, `tasks/{id}`, `tasks/view-my-tasks`)
- [x] Mount `utoipa` OpenAPI spec + Swagger UI at `/swagger-ui/` (dev-only)

### Frontend (Next.js 16 + Tailwind CSS v4)
- [x] Separate API client layer in `src/lib/api/` and shared DTO types in `src/types/api.ts`
- [x] Implement `AuthContext` with `sessionStorage` + `/auth/me` hydration
- [x] Build reusable components (`AppHeader`, `AuthGuard`, `TaskForm`, `TaskTable`, `AssignTasksPanel`, `DevEmailCodeHelper`, `CacheStatusPill`, `StatusBadge`, `PriorityBadge`, `AlertBanner`, `LoadingSpinner`, `EmptyState`)
- [x] Build `/login` (2-step auth + dev helper + seed button), `/admin` (create & assign), `/tasks` (assigned tasks + cache badge + `403` RBAC test)
- [x] Add mobile responsiveness (`390x844` verified: hamburger nav menu, mobile selectable task cards, stacked summary cards, full-width touch buttons)
- [x] Add `src/app/icon.svg` (resolved `favicon.ico` 404) and widen assignee dropdown (`sm:max-w-md`)

### Testing, AI Guides & Documentation
- [x] Implement dynamic team member creation & live role management (`POST /users`, `PATCH /users/{id}`, DB-backed `AuthUser` role lookup, self-demotion & last-admin guards, Redis cache invalidation on role change)
- [x] Upgrade frontend UI with cohesive charcoal/emerald design (`/login`, `/admin`, `/admin/tasks`, `/admin/users`, `/tasks`) and add `AddMemberModal` / `EditMemberModal` / inline role selector
- [x] Add `18` Rust unit tests (`config`, `models`, `dto`, `services::security`, `services::task`)
- [x] Add `21` isolated integration tests (`backend/tests/workflow_integration.rs`) including concurrent 2FA replay race (`tokio::join!`), security hardening, Redis `X-Cache` headers, dynamic roles/permissions, and task image attachments
- [x] Implement task image attachments (`0006_create_task_attachments.sql`, magic-byte validation, `UPLOADS_DIR`, authenticated `Bearer` blob loading, create/edit upload UI, lightbox gallery, attachment count badge, read-only staff view, disk cleanup on delete)
- [x] Implement dynamic roles (`0004_create_roles.sql`) and dynamic per-module `read`/`write`/`delete` permissions (`0005_create_role_permissions.sql`) with `/admin/roles` matrix UI
- [x] Harden security (Redis Lua rate limiting, security headers, `64 KiB` JSON body limit, route-scoped `6 MiB` multipart limit, prior challenge revocation, consumed dev email purge) and expand Redis caching with `X-Cache` headers
- [x] Verify `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`
- [x] Verify `npm run typecheck`, `npm run lint`, `npm run build`
- [x] Verify live 11-step API workflow + browser E2E flows (James Bond & Admin)
- [x] Save 3 screenshots in `docs/screenshots/` (`login-2fa.png`, `admin-console.png`, `tasks-view-rbac.png`)
- [x] Write `README.md`, `ARCHITECTURE.md`, `TESTING.md`, `REQUIREMENTS_CHECKLIST.md`, `AI_USAGE.md`, `TASK_TRACKER.md`
- [x] Add AI workflow accelerators: `AGENTS.md`, `CLAUDE.md`, `.github/workflows/ci.yml`, `scripts/validate_workflow.sh`

---

## Remaining Manual Actions (Before Submission)

- [ ] **Restart running backend** (`cargo run` in `backend/`) so it applies migrations `0004`–`0006`, loads `DEV_STATIC_2FA_CODE=123456` from `backend/.env`, and exposes `/roles` and `/tasks/{id}/attachments`
- [ ] **Optional DB reset to exact 5 / 3 count:** delete the extra manual test task (`title = 'dev'`) or run `./scripts/validate_workflow.sh` on a clean DB
- [ ] **Initialize Git & push to GitHub:**
  ```bash
  git init
  git add .
  git commit -m "feat: full-stack Rust Axum + Next.js task manager"
  git remote add origin <your-repo-url>
  git push -u origin main
  ```

---

## Optional Future Enhancements (Post-Assessment)

- [ ] Plug real SMTP / Mailtrap provider behind `EmailService` (`lettre`)
- [ ] Move JWT from `sessionStorage` to `HttpOnly` + `Secure` + `SameSite` cookies + CSRF protection
- [ ] Add rate limiting middleware on `/auth/login` and `/auth/verify-2fa`
- [ ] Add Admin UI controls for inline task status/priority editing (`PATCH /tasks/{id}`) and task deletion
- [ ] Add Playwright automated browser E2E tests in CI
- [ ] Add `cargo sqlx prepare` offline query verification in CI
