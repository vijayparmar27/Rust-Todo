# AGENTS.md — Repository Guide for AI Coding Agents

Single source of truth for AI agents working in **TaskFlow** (`backend/` Rust Axum API + `frontend/` Next.js Tailwind UI + PostgreSQL 16 + Redis 7).

## Project Map

- `backend/` — Rust (Edition 2021), Axum `0.8`, Tokio, SQLx `0.8`, Redis `0.27`, Argon2id, JWT `HS256`, `utoipa` Swagger UI.
- `frontend/` — Next.js `16` (App Router, TypeScript strict), Tailwind CSS `v4`. *(See `frontend/AGENTS.md` for Next.js-specific notes.)*
- `docker-compose.dev.yml` — **PostgreSQL + Redis only** (default local dev workflow).
- `docker-compose.yml` — Full containerized stack (`postgres`, `redis`, `backend`, `frontend`).
- `scripts/validate_workflow.sh` — Reproduces the 11-step PDF validation end-to-end against `http://localhost:8080`.
- Docs: `README.md`, `ARCHITECTURE.md`, `TESTING.md`, `REQUIREMENTS_CHECKLIST.md`, `TASK_TRACKER.md`, `AI_USAGE.md`.

## Essential Commands

```bash
# 1. Start databases only (PostgreSQL host port 5433 -> container 5432, Redis 6379)
docker compose -f docker-compose.dev.yml up -d --wait

# 2. Backend dev / verify
cd backend
cargo run                                       # Runs SQLx migrations on boot, listens on :8080
cargo fmt -- --check
cargo clippy --all-targets -- -D warnings
cargo test                                      # 18 unit + 21 isolated integration tests

# 3. Frontend dev / verify
cd frontend
npm run dev                                     # Listens on :3000
npm run typecheck
npm run lint
npm run build

# 4. End-to-end API smoke test (requires backend + DBs running)
./scripts/validate_workflow.sh
```

## Non-Negotiable Architecture Rules

1. **Backend layering:** `handlers` → `middleware` → `services` → `repositories` → DB/Redis. Handlers must NOT run raw SQL or Redis commands directly.
2. **Frontend separation:** UI components and pages must NOT call `fetch()` directly. Put all HTTP requests in `frontend/src/lib/api/*` using `apiRequest` from `src/lib/api/client.ts` and shared interfaces in `src/types/api.ts`.
3. **Database queries:** Use parameterized `sqlx::query` / `sqlx::query_as` (not `query!` macros) so builds succeed without a live DB or `.sqlx/` offline cache. Always update `backend/migrations/` sequentially (`0007_...sql`) for schema changes; never edit applied migrations.
4. **No hardcoded task data:** Frontend renders exclusively from the Rust API.
5. **Preserve exact response contract** for `GET /tasks/view-my-tasks`:
   `{ user: { email, role }, tasks: [{ id, title, status, priority, assigned_to }], summary: { total_assigned_tasks }, cache: { hit } }`.
6. **Cache correctness:** Store `CachedMyTasksPayload` in Redis **without** `cache.hit` baked in. On any task create (with assignee), assign, or update, invalidate Redis keys for **both previous and new** `assigned_to_id` after PostgreSQL commit.
7. **Security invariants:**
   - Never return a JWT from `POST /auth/login`.
   - Never store plaintext passwords or 2FA codes in PostgreSQL (`Argon2id` only, inside `tokio::task::spawn_blocking`).
   - Keep `consume_challenge_atomic` (`UPDATE ... WHERE used_at IS NULL AND expires_at > NOW() AND attempts < $2`) intact.
   - Keep `Config::validate()` production guards intact (refuses default `JWT_SECRET`, `ENABLE_DEV_EMAIL_LOGS=true`, `ENABLE_SEED_ENDPOINT=true`, or `DEV_STATIC_2FA_CODE` when `APP_ENV=production`).
   - Admin endpoints must extract `RequireAdmin`.

## Known Gotchas (Save Time!)

- **Host Postgres port is `5433`** (not `5432`) in `docker-compose.dev.yml`, `docker-compose.yml`, and `backend/.env` because `5432` is often already occupied on the host. Inside Docker networking it stays `postgres:5432`.
- **`sqlx` crate features:** Keep `["runtime-tokio", "tls-rustls", "postgres", "uuid", "chrono", "migrate", "derive", "macros"]` — removing `derive` breaks `FromRow`, removing `macros` breaks `sqlx::migrate!`.
- **Parallel integration tests:** Keep `DB_ADMIN_LOCK` around `CREATE/DROP DATABASE` in `backend/tests/workflow_integration.rs` to prevent PostgreSQL `template1` lock contention.
- **`secrecy::SecretString::from("...")`:** Avoid `.into()` inside `SecretString::from(...)` — it causes ambiguous `E0283` inference with `axum`/`bytes`/`sqlx` `From<&str>` impls.
- **React 19 ESLint rule (`react-hooks/set-state-in-effect`):** Do not call a helper that synchronously triggers `setState` at the top of `useEffect`; perform the async promise chain inside `useEffect` with an `active` cancellation flag.
- **React dev StrictMode:** `next dev` runs mount effects twice, so a cold `/tasks` visit can hit `MISS` then `HIT` immediately on load. Test single-fire behavior with `npm run build && npm run start`.
- **Next.js env vars in Docker:** `NEXT_PUBLIC_API_URL` is baked at **build time** and called by the **browser**, so it must be `http://localhost:8080` (not `http://backend:8080`).
- **Changing `.env` requires restarting `cargo run`:** `dotenvy` loads environment variables only at startup.

## Keeping Docs Accurate

When changing behavior, routes, env vars, or tests:
- Update `REQUIREMENTS_CHECKLIST.md`, `TESTING.md`, `TASK_TRACKER.md`, and `README.md` in the same change.
- Update `ARCHITECTURE.md` if layering, DB schema, or cache keys change.
- Never claim tests passed without running them and checking exit codes.
