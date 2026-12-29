use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;

use crate::dto::SeedUsersResponse;
use crate::error::{AppResult, ErrorResponse};
use crate::state::AppState;

#[utoipa::path(
    post,
    path = "/seed/users",
    tag = "Dev / Seed",
    responses(
        (status = 200, description = "Admin and James Bond users ensured idempotently", body = SeedUsersResponse),
        (status = 403, description = "Seed endpoint disabled outside development", body = ErrorResponse)
    )
)]
pub async fn seed_users(
    State(state): State<AppState>,
) -> AppResult<(StatusCode, Json<SeedUsersResponse>)> {
    let res = state.seed_service.seed_default_users().await?;
    Ok((StatusCode::OK, Json(res)))
}
