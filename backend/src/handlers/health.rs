use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;

use crate::db::{postgres, redis};
use crate::dto::{HealthResponse, ReadyResponse};
use crate::state::AppState;

#[utoipa::path(
    get,
    path = "/health",
    tag = "Health",
    responses(
        (status = 200, description = "API is alive", body = HealthResponse)
    )
)]
pub async fn health(State(state): State<AppState>) -> Json<HealthResponse> {
    Json(HealthResponse {
        status: "ok",
        service: "task-manager-api",
        env: state.config.app_env.as_str(),
    })
}

#[utoipa::path(
    get,
    path = "/ready",
    tag = "Health",
    responses(
        (status = 200, description = "PostgreSQL and Redis are reachable", body = ReadyResponse),
        (status = 503, description = "A dependency is unhealthy", body = ReadyResponse)
    )
)]
pub async fn ready(State(state): State<AppState>) -> (StatusCode, Json<ReadyResponse>) {
    let pg_ok = postgres::ping_postgres(&state.db).await.is_ok();
    let redis_ok = redis::ping_redis(state.cache.redis_manager()).await.is_ok();

    let status_code = if pg_ok && redis_ok {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    };

    (
        status_code,
        Json(ReadyResponse {
            status: if pg_ok && redis_ok {
                "ready"
            } else {
                "degraded"
            },
            postgres: if pg_ok { "ok" } else { "error" },
            redis: if redis_ok { "ok" } else { "error" },
        }),
    )
}
