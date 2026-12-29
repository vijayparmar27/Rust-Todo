use std::net::SocketAddr;
use std::sync::Arc;

use anyhow::Context;
use backend::config::Config;
use backend::db::{postgres, redis};
use backend::services::cache::CacheService;
use backend::state::AppState;
use tokio::net::TcpListener;
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    init_tracing();

    let config = Arc::new(Config::from_env().context("Failed to load configuration")?);
    let pg_pool = postgres::connect_postgres(&config).await?;
    postgres::run_migrations(&pg_pool).await?;

    let redis_manager = redis::connect_redis(&config).await?;
    let cache_service =
        CacheService::new(redis_manager, config.task_cache_ttl_seconds, String::new());

    let state = AppState::new(config.clone(), pg_pool, cache_service);
    let app = backend::build_app(state);

    let addr: SocketAddr = format!("{}:{}", config.api_host, config.api_port)
        .parse()
        .context("Invalid API_HOST:API_PORT bind address")?;

    tracing::info!(
        %addr,
        env = %config.app_env.as_str(),
        swagger_ui = %if config.app_env.is_development() { "/swagger-ui" } else { "disabled" },
        "Starting Task Management API server"
    );

    let listener = TcpListener::bind(addr)
        .await
        .with_context(|| format!("Failed to bind TCP listener on {addr}"))?;

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await
        .context("Server terminated with error")?;

    tracing::info!("Server shut down cleanly");
    Ok(())
}

fn init_tracing() {
    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,backend=debug,tower_http=info"));

    tracing_subscriber::registry()
        .with(env_filter)
        .with(tracing_subscriber::fmt::layer().json())
        .init();
}

async fn shutdown_signal() {
    let ctrl_c = async {
        tokio::signal::ctrl_c()
            .await
            .expect("Failed to install Ctrl+C handler");
    };

    #[cfg(unix)]
    let terminate = async {
        tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("Failed to install SIGTERM handler")
            .recv()
            .await;
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
