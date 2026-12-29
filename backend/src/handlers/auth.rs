use axum::extract::State;
use axum::Json;
use validator::Validate;

use crate::dto::{
    LoginRequest, LoginResponse, UserSummaryResponse, Verify2faRequest, Verify2faResponse,
};
use crate::error::{AppResult, ErrorResponse};
use crate::middleware::auth::AuthUser;
use crate::state::AppState;

#[utoipa::path(
    post,
    path = "/auth/login",
    tag = "Auth",
    request_body = LoginRequest,
    responses(
        (status = 200, description = "2FA challenge created (NO JWT issued yet)", body = LoginResponse),
        (status = 400, description = "Validation error", body = ErrorResponse),
        (status = 401, description = "Invalid credentials", body = ErrorResponse)
    )
)]
pub async fn login(
    State(state): State<AppState>,
    Json(payload): Json<LoginRequest>,
) -> AppResult<Json<LoginResponse>> {
    payload.validate()?;
    let res = state.auth_service.start_login(payload).await?;
    Ok(Json(res))
}

#[utoipa::path(
    post,
    path = "/auth/verify-2fa",
    tag = "Auth",
    request_body = Verify2faRequest,
    responses(
        (status = 200, description = "2FA verified and JWT access token returned", body = Verify2faResponse),
        (status = 400, description = "Validation error", body = ErrorResponse),
        (status = 401, description = "Invalid, expired, or reused code", body = ErrorResponse),
        (status = 429, description = "Maximum verification attempts exceeded", body = ErrorResponse)
    )
)]
pub async fn verify_2fa(
    State(state): State<AppState>,
    Json(payload): Json<Verify2faRequest>,
) -> AppResult<Json<Verify2faResponse>> {
    payload.validate()?;
    let res = state.auth_service.verify_2fa(payload).await?;
    Ok(Json(res))
}

#[utoipa::path(
    get,
    path = "/auth/me",
    tag = "Auth",
    security(("bearer_auth" = [])),
    responses(
        (status = 200, description = "Current authenticated user", body = UserSummaryResponse),
        (status = 401, description = "Unauthorized", body = ErrorResponse)
    )
)]
pub async fn me(
    State(state): State<AppState>,
    auth_user: AuthUser,
) -> AppResult<Json<UserSummaryResponse>> {
    let summary = state
        .auth_service
        .get_user_summary(auth_user.user_id)
        .await?;
    Ok(Json(summary))
}
