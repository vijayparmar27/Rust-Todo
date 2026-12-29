# AI Usage Disclosure

## Tools Used

- **Antigravity (Google DeepMind coding agent, Gemini Helium)** — used to review the assessment PDF, propose the architecture plan, scaffold the monorepo (`backend/`, `frontend/`, Docker Compose files), implement initial modules, generate integration tests, and draft documentation.

## What AI Assisted With

- Translating the PDF requirements into a layered Rust (`axum`, `sqlx`, `redis`, `utoipa`) backend architecture and Next.js App Router + Tailwind CSS frontend structure.
- Drafting PostgreSQL migrations (`0001_create_users.sql`, `0002_create_tasks.sql`, `0003_create_auth_and_email_logs.sql`) with constraints and foreign keys.
- Implementing the 2-step Argon2id + single-use atomic 2FA flow, JWT RBAC extractors (`AuthUser`, `RequireAdmin`), and Redis cache-aside + transactional invalidation logic.
- Generating unit and integration tests (`backend/tests/workflow_integration.rs`) and multi-stage Dockerfiles.

## Manual Review, Decisions & Verification Performed

- **Database decision**: Reviewed the PDF preference for PostgreSQL (`SQLx` + SQL migrations) over MongoDB and explicitly chose PostgreSQL 16 + `sqlx::migrate!`.
- **Plaintext OTP security boundary**: Separated non-sensitive dispatch metadata in PostgreSQL (`email_logs`) and Argon2id hashes in `two_factor_challenges` from the development-only ephemeral Redis preview (`GET /dev/email-logs/latest`).
- **Dev static 2FA env option**: Added optional `DEV_STATIC_2FA_CODE` in `.env` for faster local testing while still hashing via Argon2id, enforcing 5-min expiry and single-use, and hard-failing startup if set when `APP_ENV=production`.
- **Port conflict fix**: Host port `5432` was already in use locally, so host mappings default to `5433:5432` while container-to-container networking remains `postgres:5432`.
- **Compile & lint fixes**: Added `derive` and `macros` features to `sqlx` in `backend/Cargo.toml`; refactored initial `useEffect` data fetches in `admin/page.tsx` and `tasks/page.tsx` to comply with React 19's `react-hooks/set-state-in-effect` rule; removed ambiguous `.into()` calls in `config.rs` tests; added `frontend/src/app/icon.svg` to eliminate the `favicon.ico` 404.
- **Verification**: Executed `cargo fmt -- --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test` (15 unit + 12 integration tests including concurrent 2FA replay race), `npm run typecheck`, `npm run lint`, `npm run build`, live 11-step API validation, and browser E2E checks.

## Understanding of Key Design Choices

- **Why `spawn_blocking` for Argon2id**: Argon2id is intentionally CPU/memory-heavy; running it off Tokio's async worker threads prevents blocking concurrent HTTP requests.
- **Why atomic `UPDATE ... WHERE used_at IS NULL`**: Prevents concurrent replay attacks from consuming the same 6-digit 2FA code twice.
- **Why `cached` payload omits `cache.hit`**: Redis stores `{ user, tasks, summary }`; the API attaches `cache: { hit: true }` on cache hits and `cache: { hit: false }` on DB misses so cached responses report accurate metadata.
- **Why transactional invalidation collects previous assignees**: Reassigning a task away from a user invalidates both the old and new assignee's cache keys after the PostgreSQL commit succeeds.
