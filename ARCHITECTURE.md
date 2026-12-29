# System Architecture

Comprehensive architectural reference for **TaskFlow** (`backend/` Rust Axum API + `frontend/` Next.js Tailwind UI + PostgreSQL 16 + Redis 7).

---

## 1. High-Level Topology

```mermaid
flowchart LR
    Browser["Browser (localhost:3000)"]
    FE["Next.js 16 + Tailwind v4 (:3000)"]
    BE["Axum 0.8 Rust API (:8080)"]
    PG[("PostgreSQL 16 (host :5433 / container :5432)")]
    Redis[("Redis 7 (:6379)")]
    Swagger["Swagger UI (/swagger-ui/)"]

    Browser -->|"App Router pages & assets"| FE
    Browser -->|"REST JSON + Bearer JWT"| BE
    Swagger -->|"Interactive OpenAPI explorer"| BE
    BE -->|"SQLx PgPool + embedded migrations"| PG
    BE -->|"ConnectionManager (Cache & Dev Inbox)"| Redis
```

Two Docker Compose modes are supported:
- **Local dev (recommended):** `docker-compose.dev.yml` runs only `postgres` and `redis`; `cargo run` and `npm run dev` run natively on the host.
- **Full stack:** `docker-compose.yml` builds and runs `postgres`, `redis`, `backend`, and `frontend` with health-gated startup ordering.

---

## 2. Layered Backend Architecture (`backend/src/`)

Dependencies flow strictly **top-down** — handlers never execute SQL or Redis commands directly.

```text
HTTP Request
  └── routes.rs (CORS -> SetRequestId -> PropagateRequestId -> Trace -> Timeout -> Compression)
        └── middleware/auth.rs (AuthUser | RequireAdmin extractors)
              └── handlers/*.rs (Thin HTTP glue + validator::Validate + utoipa::path)
                    └── services/*.rs (Business logic, transactions coordination, cache policy)
                          ├── repositories/*.rs (Parameterized SQLx queries & transactions)
                          │     └── PostgreSQL 16
                          └── services/cache.rs (Redis GET / SETEX / DEL + dev email inbox)
                                └── Redis 7
```

| Layer | Responsibility | Key Files |
| :--- | :--- | :--- |
| Config & Bootstrap | Typed env parsing, `SecretString` redaction, prod safety guards, graceful shutdown | `main.rs`, `lib.rs`, `config.rs`, `state.rs` |
| Error Handling | Maps domain, SQLx (`23505`/`23503`/`23514`), and validator errors into `{ error: { code, message } }` | `error.rs` |
| Database / Infra | Connection pooling, startup `sqlx::migrate!`, Redis `ConnectionManager`, ping helpers | `db/postgres.rs`, `db/redis.rs` |
| Models & DTOs | `FromRow` structs, domain enums (`UserRole`, `TaskStatus`, `TaskPriority`), validated DTOs, exact `ViewMyTasksResponse` | `models/mod.rs`, `dto/mod.rs` |
| Repositories | Parameterized SQL queries, row locking (`FOR UPDATE`), atomic 2FA consumption | `repositories/user_repo.rs`, `role_repo.rs`, `task_repo.rs`, `task_attachment_repo.rs`, `auth_repo.rs` |
| Services | Argon2id (`spawn_blocking`), HS256 JWT, CSPRNG/dev-static OTP, cache-aside & invalidation, magic-byte image validation, idempotent seeding | `services/security.rs`, `auth.rs`, `email.rs`, `role.rs`, `task.rs`, `cache.rs`, `seed.rs` |
| Auth Extractors | `AuthUser` (verifies JWT and reads authoritative role, permissions & email via cache/PostgreSQL) and `RequireAdmin` / `require_permission` | `middleware/auth.rs` |
| API Docs | `utoipa` OpenAPI 3 spec + Swagger UI (enabled only when `APP_ENV=development`) | `openapi.rs`, `routes.rs` |

---

## 3. Database Schema (PostgreSQL 16 + SQLx Migrations)

Migrations in `backend/migrations/` run automatically on startup via `sqlx::migrate!("./migrations").run(&pool).await?`.

```mermaid
erDiagram
    USERS ||--o{ TASKS : "creates (created_by_id)"
    USERS ||--o{ TASKS : "assigned (assigned_to_id)"
    USERS ||--o{ TWO_FACTOR_CHALLENGES : "requests"
    TWO_FACTOR_CHALLENGES ||--o{ EMAIL_LOGS : "triggers"
    ROLES ||--o{ USERS : "classifies (slug)"
    ROLES ||--o{ ROLE_PERMISSIONS : "grants"
    TASKS ||--o{ TASK_ATTACHMENTS : "has"
    USERS ||--o{ TASK_ATTACHMENTS : "uploads"

    ROLES {
        uuid id PK
        text slug UK
        text name
        text description
        boolean is_system
        timestamptz created_at
        timestamptz updated_at
    }
    ROLE_PERMISSIONS {
        uuid role_id FK
        text module "tasks | users | roles"
        boolean can_read
        boolean can_write
        boolean can_delete
    }
    TASK_ATTACHMENTS {
        uuid id PK
        uuid task_id FK "ON DELETE CASCADE"
        text original_filename
        text stored_filename UK "UUID on disk"
        text content_type "png | jpeg | webp | gif"
        bigint size_bytes "1..=5242880"
        uuid uploaded_by_id FK "ON DELETE RESTRICT"
        timestamptz created_at
    }

    USERS {
        uuid id PK
        text full_name
        text email UK "CHECK (email = LOWER(email))"
        text hashed_password "Argon2id"
        text role "admin | staff"
        timestamptz created_at
        timestamptz updated_at
    }
    TASKS {
        uuid id PK
        text title
        text description
        text status "todo | in_progress | done"
        text priority "low | medium | high"
        uuid created_by_id FK "ON DELETE RESTRICT"
        uuid assigned_to_id FK "ON DELETE SET NULL"
        timestamptz created_at
        timestamptz updated_at
    }
    TWO_FACTOR_CHALLENGES {
        uuid id PK "login_challenge_id"
        uuid user_id FK "ON DELETE CASCADE"
        text code_hash "Argon2id"
        int attempts "default 0, max 5"
        timestamptz expires_at "+5 min"
        timestamptz used_at "nullable"
        timestamptz created_at
    }
    EMAIL_LOGS {
        uuid id PK
        text recipient_email "CHECK lowercase"
        text subject
        uuid challenge_id FK "ON DELETE SET NULL"
        text status "logged | sent | failed"
        timestamptz sent_at
        timestamptz expires_at
    }
```

---

## 4. End-to-End 2FA & Caching Flow

```mermaid
sequenceDiagram
    participant C as Client / Next.js
    participant API as Axum API
    participant PG as PostgreSQL
    participant R as Redis

    C->>API: POST /auth/login (email, password)
    API->>PG: SELECT user & verify Argon2id (spawn_blocking)
    API->>PG: INSERT two_factor_challenges (code_hash, +5m)
    API->>PG: INSERT email_logs (metadata only, no plaintext OTP)
    API->>R: SETEX dev:email_log:* (300s, dev-only)
    API-->>C: 200 { login_challenge_id, expires_in_seconds } (NO JWT)

    C->>API: GET /dev/email-logs/latest?email=...
    API->>R: GET dev:email_log:by_email:{email}
    API-->>C: 200 { verification_code, login_challenge_id, ... }

    C->>API: POST /auth/verify-2fa (login_challenge_id, code)
    API->>PG: Verify Argon2id hash, check expiry & attempts < 5
    API->>PG: Atomic UPDATE ... SET used_at = NOW() WHERE used_at IS NULL
    API-->>C: 200 { access_token, user }

    C->>API: GET /tasks/view-my-tasks (Bearer JWT)
    API->>R: GET tasks:view-my-tasks:{user_id}
    R-->>API: MISS
    API->>PG: SELECT assigned tasks JOIN users
    API->>R: SETEX tasks:view-my-tasks:{user_id} (300s, payload w/o cache.hit)
    API-->>C: 200 { user, tasks, summary, cache: { hit: false } }

    C->>API: GET /tasks/view-my-tasks (2nd call)
    API->>R: GET tasks:view-my-tasks:{user_id}
    R-->>API: HIT
    API-->>C: 200 { user, tasks, summary, cache: { hit: true } }

    C->>API: POST /tasks/assign OR PATCH /tasks/{id} (Admin JWT)
    API->>PG: TX: lock rows (FOR UPDATE), capture old + new assignees, UPDATE, COMMIT
    API->>R: DEL tasks:view-my-tasks:{old_id}, {new_id}
    API-->>C: 200 Updated tasks
```

---

## 5. Frontend Architecture (`frontend/src/`)

Strict separation between API transport, auth state, reusable UI components, and route pages:

```text
src/app/{login,admin,tasks}/page.tsx   # Route composition & page-level state
  ├── src/components/*.tsx             # Reusable Tailwind UI (zero direct fetch calls)
  ├── src/context/AuthContext.tsx      # JWT + user hydration via GET /auth/me
  └── src/lib/api/{client,auth,tasks,users}.ts  # Typed fetch wrapper + Bearer injection
        └── src/types/api.ts           # Mirrors backend DTO contracts
```

Key frontend behaviors:
- `AuthGuard` enforces login redirect and role gating (`admin` for `/admin`).
- `src/app/tasks/page.tsx` renders assigned tasks exclusively from `GET /tasks/view-my-tasks`, displays `cache.hit`, and exposes a live `POST /tasks` RBAC check showing the backend's `403 Forbidden`.
- `next.config.ts` uses `output: "standalone"` for minimal production Docker images.
- `NEXT_PUBLIC_API_URL` is inlined at build time for browser requests (`http://localhost:8080`).

---

## 6. Key Design Decisions & Trade-Offs

| Decision | Why | Production Upgrade Path |
| :--- | :--- | :--- |
| Parameterized `sqlx::query_as` instead of `query!` | Avoids requiring a live DB or committed `.sqlx/` cache during Docker builds while staying SQL-injection-safe | Optionally add `cargo sqlx prepare` in CI for compile-time SQL verification |
| Argon2id in `tokio::task::spawn_blocking` | Keeps Tokio worker threads responsive under CPU/memory-heavy hashing | Add per-IP / per-email rate limiting middleware |
| Atomic `UPDATE ... WHERE used_at IS NULL` | Prevents concurrent 2FA replay races (verified by `tokio::join!` test) | Keep as-is; add periodic cleanup job for expired rows |
| Redis payload omits `cache.hit` | Prevents caching `"hit": false` and returning inaccurate metadata | Keep as-is; consider `Redis` cluster/Sentinel for HA |
| Redis fail-open on `GET`/`SETEX` error | Keeps `GET /tasks/view-my-tasks` available while reporting degraded Redis on `/ready` | Alert on `/ready` `503` and Redis error logs |
| `sessionStorage` for JWT in browser | Matches PDF requirement to attach Bearer JWT directly on requests; tab-scoped | Migrate to `HttpOnly` + `Secure` + `SameSite` cookies with CSRF token |
| Dev email preview in Redis (5-min TTL) | Satisfies `GET /dev/email-logs/latest` without storing plaintext OTPs in PostgreSQL | Plug in `lettre` SMTP / Mailtrap / SES adapter behind `EmailService` |
| `DEV_STATIC_2FA_CODE` gated in dev | Speeds up manual testing while still hashing & enforcing expiry/single-use; hard-fails in production | Never set outside local dev |

---

## 7. Security Boundaries Summary

- **Production startup guards (`Config::validate`)** refuse startup if `APP_ENV=production` and any of the following hold: default dev `JWT_SECRET`, `JWT_SECRET < 32 chars`, `ENABLE_DEV_EMAIL_LOGS=true`, `ENABLE_SEED_ENDPOINT=true`, or `DEV_STATIC_2FA_CODE` is set.
- **No plaintext secrets persisted:** `users.hashed_password` and `two_factor_challenges.code_hash` store Argon2id PHC strings only; `email_logs` stores metadata only.
- **Strict RBAC & Dynamic Module Permissions:** endpoints verify `tasks` / `users` / `roles` × `read` / `write` / `delete` via `AuthUser::require_permission` (or `RequireAdmin` where appropriate), returning `401` if unauthenticated and `403` if missing permission.
- **Image upload hardening:** `GET/POST /tasks/{id}/attachments` uses a route-scoped `6 MiB` body limit (while all JSON routes enforce `64 KiB`), validates PNG/JPEG/WebP/GIF magic bytes (rejects SVG/scripts), sanitizes filenames, enforces `5 MiB` max / `10` images per task, stores files under UUID names in `UPLOADS_DIR`, serves bytes only to authenticated `tasks:read` users or the task's assignee via `Bearer` token (`X-Content-Type-Options: nosniff`), and deletes disk files on attachment or task deletion.
- **HTTP & auth hardening:** Redis Lua rate limiting, revocation of prior open 2FA challenges on re-login, purging consumed dev email logs from Redis, dummy Argon2id timing equalization, and security headers (`nosniff`, `DENY`, `no-referrer`, `no-store`, `permissions-policy`, HSTS in prod).
- **Redis cache keys:** `tasks:view-my-tasks:{user_id}`, `tasks:admin:all`, `users:admin:all`, `users:auth:{user_id}`, `roles:admin:all` (with `X-Cache: HIT | MISS` headers).
- **No SQL error leakage:** database internals are logged server-side via `tracing` while clients receive structured JSON error envelopes.
