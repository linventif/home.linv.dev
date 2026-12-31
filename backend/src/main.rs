mod android;
mod auth;
mod backup;
mod config;
mod crypto;
mod error;
mod houses;
#[cfg(test)]
mod houses_tests;
mod ics;
mod mail;
mod mcp;
mod net;
mod perms;
mod plugins;
mod push;
mod routes;
mod server;
mod state;
mod throttle;
mod util;

use anyhow::Context;
use tracing_subscriber::{EnvFilter, layer::SubscriberExt, util::SubscriberInitExt};

use crate::config::Config;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| "home_hub=info,tower_http=warn".into()))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = Config::from_env()?;
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["restore", ref snapshot @ ..] => backup::restore(&config, snapshot.first().copied()).await,
        ["reset-passkeys", username, ref house @ ..] => reset_passkeys(&config, username, house.first().copied()).await,
        ["reset-passkeys"] => anyhow::bail!("usage: home-hub reset-passkeys <username> [house code]"),
        _ => server::run(config).await,
    }
}

async fn reset_passkeys(config: &Config, username: &str, house: Option<&str>) -> anyhow::Result<()> {
    let database_url = match (&config.hosting, house) {
        (Some(hosting), Some(code)) => {
            anyhow::ensure!(houses::is_code(code) && hosting.dir.join(code).is_dir(), "no house has the code {code}");
            config.for_house(code, "", &hosting.dir.join(code)).database_url
        }
        (Some(_), None) => anyhow::bail!("this server holds several houses: add the code of the house"),
        (None, _) => config.database_url.clone(),
    };
    let db = server::open_db(&database_url).await.context("cannot open the database")?;
    let removed = sqlx::query("DELETE FROM passkeys WHERE user_id = (SELECT id FROM users WHERE username = ? COLLATE NOCASE)")
        .bind(username)
        .execute(&db)
        .await?;
    sqlx::query("UPDATE users SET lock_minutes = NULL WHERE username = ? COLLATE NOCASE").bind(username).execute(&db).await?;
    println!("{} passkey(s) removed for {username}", removed.rows_affected());
    Ok(())
}
