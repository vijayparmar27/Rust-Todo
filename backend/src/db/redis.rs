use anyhow::{Context, Result};
use redis::aio::ConnectionManager;

use crate::config::Config;

pub async fn connect_redis(config: &Config) -> Result<ConnectionManager> {
    let client =
        redis::Client::open(config.redis_url.as_str()).context("Invalid REDIS_URL format")?;

    let manager = ConnectionManager::new(client)
        .await
        .context("Failed to establish Redis connection manager")?;

    tracing::info!("Connected to Redis");
    Ok(manager)
}

pub async fn ping_redis(manager: &ConnectionManager) -> Result<(), redis::RedisError> {
    let mut conn = manager.clone();
    let _: String = redis::cmd("PING").query_async(&mut conn).await?;
    Ok(())
}
