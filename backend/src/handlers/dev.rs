use axum::extract::{Query, State};
use axum::Json;

use crate::dto::{DevEmailLogQuery, DevEmailLogResponse};
use crate::error::{AppResult, ErrorResponse};
use crate::state::AppState;

#[utoipa::path(
    get,
    path = "/dev/email-logs/latest",
    tag = "Dev / Seed",
    params(DevEmailLogQuery),
    responses(
        (status = 200, description = "Latest dev verification code email", body = DevEmailLogResponse),
        (status = 403, description = "Disabled outside development", body = ErrorResponse),
        (status = 404, description = "No recent verification email found", body = ErrorResponse)
    )
)]
pub async fn latest_email_log(
    State(state): State<AppState>,
    Query(query): Query<DevEmailLogQuery>,
) -> AppResult<Json<DevEmailLogResponse>> {
    let entry = state
        .auth_service
        .get_latest_dev_email(query.email.as_deref())
        .await?;
    Ok(Json(entry))
}
