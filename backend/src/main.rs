mod auth;
mod config;
mod crypto;
mod error;
mod ics;
mod mail;
mod perms;
mod push;
mod routes;
mod state;
mod util;

use std::{str::FromStr, time::Duration};

use anyhow::Context;

use axum::{
    Router,
    extract::{Request, State},
    http::{HeaderName, HeaderValue, header},
    middleware::{self, Next},
    response::Response,
};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use tower_http::{
    compression::CompressionLayer,
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
    trace::TraceLayer,
};
use tracing_subscriber::{EnvFilter, layer::SubscriberExt, util::SubscriberInitExt};
use webauthn_rs::prelude::*;

use crate::{config::Config, mail::Mailer, state::AppState};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(EnvFilter::try_from_default_env().unwrap_or_else(|_| "home_hub=info,tower_http=warn".into()))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let config = Config::from_env()?;
    let db = open_db(&config.database_url).await?;
    sqlx::migrate!("./migrations").run(&db).await?;

    // Commande de secours (accès root au serveur) : `home-hub reset-passkeys <identifiant>`
    // supprime les passkeys d'un compte pour qu'il puisse se reconnecter par mot de passe.
    let args: Vec<String> = std::env::args().collect();
    if args.get(1).map(String::as_str) == Some("reset-passkeys") {
        let username = args.get(2).context("usage : home-hub reset-passkeys <identifiant>")?;
        let r = sqlx::query("DELETE FROM passkeys WHERE user_id = (SELECT id FROM users WHERE username = ? COLLATE NOCASE)")
            .bind(username)
            .execute(&db)
            .await?;
        sqlx::query("UPDATE users SET lock_minutes = NULL WHERE username = ? COLLATE NOCASE").bind(username).execute(&db).await?;
        println!("{} passkey(s) supprimée(s) pour {username}", r.rows_affected());
        return Ok(());
    }

    let webauthn = {
        let mut b = WebauthnBuilder::new(config.rp_id(), &config.public_url)?.rp_name(&config.app_name);
        for o in &config.extra_origins {
            b = b.append_allowed_origin(o);
        }
        b.build()?
    };
    let mailer = Mailer::new(config.smtp.as_ref())?;
    let vault = crypto::Vault::load(config.vault_key.as_deref(), &config.vault_key_file)?;
    let pusher = push::Pusher::load(&config.vapid_key_file, config.public_url.as_str())?;
    let state = AppState::new(db, config.clone(), webauthn, mailer, vault, pusher);

    bootstrap_admin(&state).await?;
    spawn_background_jobs(state.clone());

    let mut app = Router::new()
        .nest("/api", routes::api_router().layer(middleware::from_fn_with_state(state.clone(), log_requests)))
        .with_state(state.clone());

    if let Some(dir) = &config.static_dir {
        tracing::info!("fichiers statiques servis depuis {}", dir.display());
        let spa = ServeDir::new(dir)
            .precompressed_gzip()
            .fallback(ServeFile::new(dir.join("index.html")));
        app = app.fallback_service(spa).layer(middleware::from_fn(cache_headers));
    }

    let app = app
        .layer(CompressionLayer::new())
        .layer(SetResponseHeaderLayer::if_not_present(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::REFERRER_POLICY,
            HeaderValue::from_static("strict-origin-when-cross-origin"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY")))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::CONTENT_SECURITY_POLICY,
            HeaderValue::from_static(
                "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; \
                 connect-src 'self'; font-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; \
                 base-uri 'self'; form-action 'self'; object-src 'none'",
            ),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            header::STRICT_TRANSPORT_SECURITY,
            HeaderValue::from_static("max-age=31536000"),
        ))
        .layer(SetResponseHeaderLayer::if_not_present(
            HeaderName::from_static("permissions-policy"),
            HeaderValue::from_static("camera=(self), microphone=(), geolocation=(), payment=(), usb=()"),
        ))
        .layer(TraceLayer::new_for_http());

    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    tracing::info!("hub en écoute sur http://{} (public : {})", config.bind, config.public_url);
    axum::serve(listener, app).with_graceful_shutdown(shutdown_signal()).await?;
    Ok(())
}

async fn open_db(url: &str) -> anyhow::Result<sqlx::SqlitePool> {
    let opts = SqliteConnectOptions::from_str(url)?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));
    if let Some(parent) = opts.get_filename().parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)?;
    }
    Ok(SqlitePoolOptions::new().max_connections(8).connect_with(opts).await?)
}

/// Crée le premier administrateur (ADMIN_EMAIL) si la base est vide.
async fn bootstrap_admin(s: &AppState) -> anyhow::Result<()> {
    let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users").fetch_one(&s.db).await?;
    if n > 0 {
        return Ok(());
    }
    let c = &s.config;
    if c.admin_password.is_none() && !(c.email_login && c.admin_email.is_some()) {
        tracing::warn!("aucun utilisateur : définis ADMIN_PASSWORD pour pouvoir te connecter");
        return Ok(());
    }
    let err = |e: error::AppError| anyhow::anyhow!(e.message);
    let username = util::normalize_username(&c.admin_username).map_err(err)?;
    let email = c.admin_email.as_deref().map(util::normalize_email).transpose().map_err(err)?;
    routes::admin::insert_user(
        s,
        routes::admin::NewUser {
            username: &username,
            email: email.as_deref(),
            name: &c.admin_name,
            color: "#6366f1",
            role: "admin",
            password: c.admin_password.as_deref(),
        },
    )
    .await
    .map_err(err)?;
    tracing::info!(%username, "administrateur initial créé");
    Ok(())
}

fn spawn_background_jobs(state: AppState) {
    // Calendriers externes : toutes les 30 minutes (première passe 1 min après le démarrage).
    let s = state.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        let mut tick = tokio::time::interval(Duration::from_secs(30 * 60));
        loop {
            tick.tick().await;
            routes::calendar::sync_all_feeds(&s).await;
        }
    });
    // Notifications planifiées : retards de voiture et rappels d'agenda (toutes les minutes).
    let s2 = state.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        loop {
            tick.tick().await;
            routes::cars::notify_late_returns(&s2).await;
            routes::calendar::notify_reminders(&s2).await;
        }
    });
    // Nettoyage des sessions / codes expirés et de l'historique d'activité (> 1 an).
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(3600));
        loop {
            tick.tick().await;
            let now = util::now();
            let _ = sqlx::query("DELETE FROM sessions WHERE expires_at < ?").bind(now).execute(&state.db).await;
            let _ = sqlx::query("DELETE FROM email_codes WHERE expires_at < ?").bind(now).execute(&state.db).await;
            routes::devices::cleanup(&state).await;
            routes::clips::cleanup(&state).await;
            let _ = sqlx::query("DELETE FROM sent_notifications WHERE sent_at < ?")
                .bind(now - chrono::Duration::days(30))
                .execute(&state.db)
                .await;
            let _ = sqlx::query("DELETE FROM activity WHERE created_at < ?")
                .bind(now - chrono::Duration::days(365))
                .execute(&state.db)
                .await;
        }
    });
}

/// Journal des dernières requêtes d'API (consultable dans l'admin, pour le debug).
async fn log_requests(State(s): State<AppState>, req: Request, next: Next) -> Response {
    let method = req.method().to_string();
    let path = req.uri().path().to_string();
    let started = std::time::Instant::now();
    let res = next.run(req).await;
    // Les rapports réguliers des appareils noieraient le journal : on ne garde que leurs erreurs.
    if path == "/device/report" && res.status().is_success() {
        return res;
    }
    // Le jeton du flux ICS est dans l'URL : on ne le garde pas dans le journal.
    let path = if path.starts_with("/calendar/ics/") { "/calendar/ics/…".into() } else { path };
    s.log_request(state::RequestLogEntry {
        at: util::now(),
        method,
        path: format!("/api{path}"),
        status: res.status().as_u16(),
        duration_ms: started.elapsed().as_millis() as u64,
    });
    res
}

/// Les fichiers fingerprintés de Vite sont immuables ; le reste (index.html, sw.js) toujours revalidé.
async fn cache_headers(req: Request, next: Next) -> Response {
    let immutable = req.uri().path().starts_with("/assets/");
    let is_api = req.uri().path().starts_with("/api/");
    let mut res = next.run(req).await;
    if !is_api && !res.headers().contains_key(header::CACHE_CONTROL) {
        // `private` : sinon Cloudflare remplace `no-cache` par son propre délai (4 h) sur sw.js, manifest…
        let v = if immutable { "public, max-age=31536000, immutable" } else { "private, no-cache" };
        res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static(v));
    }
    res
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let term = async {
        if let Ok(mut s) = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            s.recv().await;
        }
    };
    #[cfg(not(unix))]
    let term = std::future::pending::<()>();
    tokio::select! { _ = ctrl_c => {}, _ = term => {} }
    tracing::info!("arrêt demandé");
}
