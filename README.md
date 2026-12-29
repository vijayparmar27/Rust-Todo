# TaskFlow — Full Stack Rust (Axum) + Next.js Task Management App

Implementation of the Full Stack Rust Developer Coding Assignment featuring:

- **Backend**: Rust (Edition 2021), **Axum 0.8**, **Tokio**, **SQLx 0.8** (PostgreSQL 16 + embedded SQL migrations), **Redis 7** (`ConnectionManager`), **Argon2id**, **JWT (HS256)**, **validator**, **utoipa Swagger UI**, structured JSON `tracing`.
- **Frontend**: **Next.js 16** (App Router, TypeScript), **Tailwind CSS v4**, separated API client layer (`src/lib/api/*`), reusable UI components (`src/components/*`).
- **Docker Compose**:
  - `docker-compose.dev.yml` — **PostgreSQL + Redis containers only** (for fast local `cargo run` + `npm run dev` development).
  - `docker-compose.yml` — Full containerized stack (`postgres`, `redis`, `backend`, `frontend`).

---

## Architecture Overview

```text
Browser (http://localhost:3000)
  ├── Next.js + Tailwind CSS (App Router)
  │     ├── /login        -> Split-card 2-step email/password + 6-digit 2FA
  │     ├── /admin        -> Dashboard overview with live KPIs & charts
  │     ├── /admin/tasks  -> Create, edit, filter, bulk-assign tasks & attach images
  │     ├── /admin/users  -> Add team members, edit & assign dynamic roles
  │     ├── /admin/roles  -> Manage dynamic roles & read/write/delete permissions
  │     └── /tasks        -> Assigned tasks, images, Redis HIT/MISS badge, 403 RBAC test
  └── Rust Axum API (http://localhost:8080)
        ├── Swagger UI: http://localhost:8080/swagger-ui/
        ├── PostgreSQL 16 (host 5433 -> container 5432) — source of truth
        └── Redis 7 (6379) — per-user task cache & ephemeral dev email inbox
```

### Repository Structure

```text
demo/
├── docker-compose.dev.yml      # PostgreSQL + Redis only (recommended local dev)
├── docker-compose.yml          # Full stack (postgres, redis, backend, frontend)
├── .env.example
├── .editorconfig               # Consistent formatting rules across editors
├── .github/workflows/ci.yml    # GitHub Actions CI (backend + frontend checks)
├── AGENTS.md                   # AI coding agent guide & architectural invariants
├── CLAUDE.md                   # Pointer wrapper to AGENTS.md
├── AI_USAGE.md
├── ARCHITECTURE.md             # System topology, sequence/ER diagrams, trade-offs
├── REQUIREMENTS_CHECKLIST.md   # Line-by-line PDF audit matrix
├── TASK_TRACKER.md             # Phased build tracker & remaining submission steps
├── TESTING.md                  # Unit, integration & manual test matrix
├── scripts/validate_workflow.sh # One-command 11-step API validation script
├── docs/screenshots/           # Captured frontend verification screenshots
├── backend/
│   ├── Cargo.toml
│   ├── Dockerfile
│   ├── .env.example
│   ├── migrations/
│   │   ├── 0001_create_users.sql
│   │   ├── 0002_create_tasks.sql
│   │   ├── 0003_create_auth_and_email_logs.sql
│   │   ├── 0004_create_roles.sql
│   │   ├── 0005_create_role_permissions.sql
│   │   └── 0006_create_task_attachments.sql
│   ├── src/
│   │   ├── config.rs           # Env config with secrecy::SecretString & prod guards
│   │   ├── error.rs            # Unified JSON error envelope
│   │   ├── state.rs            # Shared AppState & DI wiring
│   │   ├── openapi.rs          # utoipa OpenAPI spec + Swagger UI
│   │   ├── routes.rs           # Router + CORS, trace, timeout, request-id layers
│   │   ├── db/                 # PostgreSQL pool + SQLx migrations, Redis manager
│   │   ├── models/             # Enums & SQLx FromRow structs
│   │   ├── dto/                # Validated request/response DTOs
│   │   ├── repositories/       # Parameterized SQL queries & transactions
│   │   ├── services/           # Auth, 2FA, Argon2id/JWT, tasks, cache, email, seed
│   │   ├── middleware/         # AuthUser & RequireAdmin Axum extractors
│   │   └── handlers/           # Thin HTTP handlers
│   └── tests/
│       └── workflow_integration.rs
└── frontend/
    ├── Dockerfile
    ├── .env.example
    └── src/
        ├── app/                # /login, /admin, /tasks routes
        ├── components/         # Reusable Tailwind components
        ├── context/            # AuthContext (JWT + session hydration)
        ├── lib/api/            # API service modules (no fetch in components)
        └── types/              # Shared TypeScript API interfaces
```

---

## Quick Start (Recommended: Docker for Postgres/Redis Only)

> **Note**: Host PostgreSQL port defaults to `5433` (`5433:5432`) to avoid conflicts with an existing local PostgreSQL instance on `5432`. Override with `POSTGRES_PORT` if needed.

### 1. Start PostgreSQL and Redis Containers

```bash
docker compose -f docker-compose.dev.yml up -d --wait
```

### 2. Run Backend Locally (Migrations Apply Automatically)

```bash
cd backend
cp .env.example .env
cargo run
```

The API listens on `http://localhost:8080`:
- Health: `GET http://localhost:8080/health`
- Readiness: `GET http://localhost:8080/ready`
- Swagger UI: `http://localhost:8080/swagger-ui/`

*(Optional: you can also run migrations manually with `sqlx migrate run` using `DATABASE_URL` from `backend/.env`.)*

### 3. Run Frontend Locally

```bash
cd frontend
cp .env.example .env.local
npm install
npm run dev
```

Open `http://localhost:3000` (redirects to `/login`).

---

## Alternative: Full Stack via Docker Compose

```bash
cp .env.example .env
docker compose up -d --build --wait
```

Services:
- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:8080`
- Swagger UI: `http://localhost:8080/swagger-ui/`
- PostgreSQL: `localhost:5433` (internal `postgres:5432`)
- Redis: `localhost:6379` (internal `redis:6379`)

---

## Seed Credentials (Development Only)

Configured via environment variables (see `.env.example` / `backend/.env.example`):

| User | Email | Role | Default Dev Password |
| :--- | :--- | :--- | :--- |
| System Admin | `admin@example.com` | `admin` | `AdminPass123!` |
| James Bond | `jamesbond@example.com` | `staff` | `BondPass007!` |

### Development 2FA Code (`DEV_STATIC_2FA_CODE`)

- In `backend/.env` (and `.env.example`), `DEV_STATIC_2FA_CODE=123456` provides a convenient fixed 6-digit code during local development.
- **Security guarantees preserved**: the code is still Argon2id-hashed in `two_factor_challenges`, expires in 5 minutes, is single-use (atomic update), locks after 5 failed attempts, and is **rejected at startup if set in `APP_ENV=production`**.
- Leave `DEV_STATIC_2FA_CODE=` blank to generate a cryptographically random 6-digit OTP via `OsRng` on every login.
- You can always retrieve the active dev code via the UI **Fetch latest code** button, `GET /dev/email-logs/latest?email=<email>`, or backend logs (`DEV 2FA EMAIL DISPATCHED`).

---

## API Endpoints

| Method | Endpoint | Access | Purpose |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | Public | Liveness probe |
| `GET` | `/ready` | Public | Readiness probe (pings PostgreSQL & Redis) |
| `POST` | `/seed/users` | Dev-gated | Idempotently seed Admin & James Bond |
| `POST` | `/auth/login` | Public | Validate credentials, create 2FA challenge (**NO JWT**) |
| `GET` | `/dev/email-logs/latest?email=` | Dev-gated | Fetch latest ephemeral dev verification code |
| `POST` | `/auth/verify-2fa` | Public | Verify 6-digit single-use code (5-min expiry) & return JWT |
| `GET` | `/auth/me` | Authenticated | Return current user profile/role |
| `GET` | `/users` | Admin only | List team members with assigned task counts & timestamps |
| `POST` | `/users` | Admin only | Create team member (Argon2id password) & assign initial role (`admin`/`staff`) |
| `PATCH` | `/users/{id}` | Admin only | Update team member name or role (self-demotion/last-admin guards + Redis invalidation) |
| `POST` | `/tasks` | Admin only | Create task (`403` for `staff`) |
| `GET` | `/tasks` | Admin only | List all tasks |
| `POST` | `/tasks/assign` | Admin only | Transactional task assignment + Redis cache invalidation |
| `PATCH` | `/tasks/{id}` | Admin only | Update task + Redis cache invalidation |
| `GET` | `/tasks/view-my-tasks` | Authenticated | Return assigned tasks for logged-in user + `cache.hit` |

---

## 11-Step Validation Workflow (`curl`)

```bash
# 1. Seed users
curl -s -X POST http://localhost:8080/seed/users | jq

# 2. Admin login (returns login_challenge_id, NO JWT)
ADMIN_CHALLENGE=$(curl -s -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"AdminPass123!"}' | jq -r '.login_challenge_id')

# 3. Retrieve Admin 2FA code from dev email log
ADMIN_CODE=$(curl -s "http://localhost:8080/dev/email-logs/latest?email=admin@example.com" | jq -r '.verification_code')

# 4. Verify Admin 2FA -> receive Admin JWT
ADMIN_TOKEN=$(curl -s -X POST http://localhost:8080/auth/verify-2fa \
  -H "Content-Type: application/json" \
  -d "{\"login_challenge_id\":\"$ADMIN_CHALLENGE\",\"code\":\"$ADMIN_CODE\"}" | jq -r '.access_token')

# 5. Create 5 tasks as Admin
T1=$(curl -s -X POST http://localhost:8080/tasks -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"title":"Audit JWT verification middleware","description":"Ensure expired tokens return 401","status":"todo","priority":"high"}' | jq -r '.id')
T2=$(curl -s -X POST http://localhost:8080/tasks -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"title":"Verify Redis cache invalidation","description":"Evict old and new assignee keys","status":"todo","priority":"medium"}' | jq -r '.id')
T3=$(curl -s -X POST http://localhost:8080/tasks -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"title":"Document API validation curl steps","description":"Add commands to README","status":"todo","priority":"low"}' | jq -r '.id')
curl -s -X POST http://localhost:8080/tasks -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"title":"Review PostgreSQL index coverage","status":"in_progress","priority":"medium"}' | jq '.id'
curl -s -X POST http://localhost:8080/tasks -H "Authorization: Bearer $ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"title":"Draft production env checklist","status":"todo","priority":"low"}' | jq '.id'

# 6. Assign exactly 3 tasks to James Bond
curl -s -X POST http://localhost:8080/tasks/assign \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"task_ids\":[\"$T1\",\"$T2\",\"$T3\"],\"assignee_email\":\"jamesbond@example.com\"}" | jq

# 7. James Bond login + retrieve 2FA code
BOND_CHALLENGE=$(curl -s -X POST http://localhost:8080/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"jamesbond@example.com","password":"BondPass007!"}' | jq -r '.login_challenge_id')
BOND_CODE=$(curl -s "http://localhost:8080/dev/email-logs/latest?email=jamesbond@example.com" | jq -r '.verification_code')

# 8. Verify James Bond 2FA -> receive James Bond JWT
BOND_TOKEN=$(curl -s -X POST http://localhost:8080/auth/verify-2fa \
  -H "Content-Type: application/json" \
  -d "{\"login_challenge_id\":\"$BOND_CHALLENGE\",\"code\":\"$BOND_CODE\"}" | jq -r '.access_token')

# 9. Attempt to create a task as James Bond -> 403 Forbidden
curl -i -X POST http://localhost:8080/tasks \
  -H "Authorization: Bearer $BOND_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"title":"Blocked Task","status":"todo","priority":"high"}'

# 10. View James Bond's tasks (1st call -> cache.hit = false)
curl -s http://localhost:8080/tasks/view-my-tasks \
  -H "Authorization: Bearer $BOND_TOKEN" | jq

# 11. View James Bond's tasks again (2nd call -> cache.hit = true)
curl -s http://localhost:8080/tasks/view-my-tasks \
  -H "Authorization: Bearer $BOND_TOKEN" | jq
```

---

## Final `GET /tasks/view-my-tasks` Response (Captured Live)

First call (`cache.hit = false`):

```json
{
  "user": {
    "email": "jamesbond@example.com",
    "role": "staff"
  },
  "tasks": [
    {
      "id": "3306dc4a-0e20-4c0d-87fa-d5fe1c435b24",
      "title": "Audit JWT verification middleware",
      "status": "todo",
      "priority": "high",
      "assigned_to": "jamesbond@example.com"
    },
    {
      "id": "30480b30-2f44-4523-bdb5-eed7def59b07",
      "title": "Verify Redis cache invalidation",
      "status": "todo",
      "priority": "medium",
      "assigned_to": "jamesbond@example.com"
    },
    {
      "id": "163876e0-5400-4719-af95-c47170d9b919",
      "title": "Document API validation curl steps",
      "status": "todo",
      "priority": "low",
      "assigned_to": "jamesbond@example.com"
    }
  ],
  "summary": {
    "total_assigned_tasks": 3
  },
  "cache": {
    "hit": false
  }
}
```

Second identical call immediately afterward returned `"cache": { "hit": true }`.

---

## Security & Design Highlights

- **Argon2id hashing off the async runtime**: Passwords and 6-digit OTP codes are hashed/verified inside `tokio::task::spawn_blocking`.
- **Single-use atomic 2FA**: `UPDATE two_factor_challenges SET used_at = NOW() WHERE id = $1 AND used_at IS NULL AND expires_at > NOW() AND attempts < $2` prevents concurrent replay attacks; 5 failed attempts lock the challenge (`429 Too Many Requests`).
- **No plaintext OTP in PostgreSQL**: `two_factor_challenges` stores only `code_hash`; `email_logs` stores dispatch metadata only. Dev retrieval via `GET /dev/email-logs/latest` reads from an ephemeral 5-minute Redis key gated by `APP_ENV=development` and `ENABLE_DEV_EMAIL_LOGS=true`.
- **Accurate cache invalidation**: `POST /tasks/assign` and `PATCH /tasks/{id}` execute inside PostgreSQL transactions, collect both previous and new `assigned_to_id` values, commit, and delete Redis keys for every affected user.
- **Production hardening note**: The frontend stores the JWT in `sessionStorage` to attach `Authorization: Bearer <token>` directly as requested for this local assessment; in production, migrate to `HttpOnly` + `Secure` + `SameSite` cookies with CSRF protection and plug in an SMTP/Mailtrap adapter.

---

## Running Tests & Quality Checks

Ensure PostgreSQL (`5433`) and Redis (`6379`) are running (`docker compose -f docker-compose.dev.yml up -d --wait`).

```bash
# Backend checks & tests (15 unit + 12 isolated integration tests)
cd backend
cargo fmt -- --check
cargo clippy --all-targets -- -D warnings
cargo test

# Frontend checks & production build
cd ../frontend
npm run typecheck
npm run lint
npm run build
```

Additional documentation:
- [ARCHITECTURE.md](./ARCHITECTURE.md) — system diagrams, layering, DB schema, design trade-offs
- [TASK_TRACKER.md](./TASK_TRACKER.md) — phase tracker & remaining submission checklist
- [REQUIREMENTS_CHECKLIST.md](./REQUIREMENTS_CHECKLIST.md) — full audit against every PDF requirement
- [TESTING.md](./TESTING.md) — complete unit & integration test matrix
- [AGENTS.md](./AGENTS.md) — AI coding guide, invariants & known gotchas
- [AI_USAGE.md](./AI_USAGE.md) — AI tool disclosure and manual changes
- Validation script: `./scripts/validate_workflow.sh` (one-command 11-step API check on a clean DB)
- CI workflow: `.github/workflows/ci.yml`
- Screenshots: `docs/screenshots/`
