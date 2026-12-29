pub mod config;
pub mod db;
pub mod dto;
pub mod error;
pub mod handlers;
pub mod middleware;
pub mod models;
pub mod openapi;
pub mod repositories;
pub mod routes;
pub mod services;
pub mod state;

use routes::build_router;
use state::AppState;

pub fn build_app(state: AppState) -> axum::Router {
    build_router(state)
}
