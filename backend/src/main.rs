mod android;
mod auth;
mod backup;
mod config;
mod crypto;
mod error;
mod ics;
mod mail;
mod net;
mod perms;
mod plugins;
mod push;
mod routes;
mod state;
mod throttle;
mod util;

use std::{net::SocketAddr, str::FromStr, time::Duration};

use anyhow::Context;

use axum::{
    Router,
    extract::{Request, State},
    http::{HeaderName, HeaderValue, Method, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::get,
};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions};
use tower_http::{
    catch_panic::CatchPanicLayer,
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
    let args: Vec<String> = std::env::args().collect();
    // Before opening the database, which is about to be replaced.
    if args.get(1).map(String::as_str) == Some("restore") {
        return backup::restore(&config, args.get(2).map(String::as_str)).await;
    }

    let db = open_db(&config.database_url).await?;
    sqlx::migrate!("./migrations").run(&db).await?;

    // Commande de secours (accès root au serveur) : `home-hub reset-passkeys <identifiant>`
    // supprime les passkeys d'un compte pour qu'il puisse se reconnecter par mot de passe.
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
        b = b.append_allowed_origin(&android::webauthn_origin()?);
        b.build()?
    };
    let mailer = Mailer::new(config.smtp.as_ref())?;
    let vault = crypto::Vault::load(config.vault_key.as_deref(), &config.vault_key_file)?;
    let pusher = push::Pusher::load(&config.vapid_key_file, config.public_url.as_str())?;
    let state = AppState::new(db, config.clone(), webauthn, mailer, vault, pusher);

    bootstrap_admin(&state).await?;
    spawn_background_jobs(state.clone());

    let mut app = Router::new()
        .nest(
            "/api",
            routes::api_router()
                // One request that goes wrong must not take the others with it.
                .layer(CatchPanicLayer::custom(|_: Box<dyn std::any::Any + Send>| error::AppError::internal("panic").into_response()))
                .layer(middleware::from_fn_with_state(state.clone(), same_origin))
                .layer(middleware::from_fn_with_state(state.clone(), log_requests)),
        )
        .route("/.well-known/assetlinks.json", get(android::asset_links))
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
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(shutdown_signal()).await?;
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
    // Everyone can read this one in the project.
    anyhow::ensure!(c.admin_password.as_deref() != Some("change-moi-vite"), "choisis ton propre ADMIN_PASSWORD dans .env, celui de l'exemple est public");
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

/// Runs one step of a background job by itself: if it stops on a bug, the job still goes on.
async fn step(name: &str, work: impl Future<Output = ()> + Send + 'static) {
    if let Err(e) = tokio::spawn(work).await {
        tracing::error!("{name}: {e}");
    }
}

fn spawn_background_jobs(state: AppState) {
    backup::spawn(state.clone());
    // Calendriers externes : toutes les 30 minutes (première passe 1 min après le démarrage).
    let s = state.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        let mut tick = tokio::time::interval(Duration::from_secs(30 * 60));
        loop {
            tick.tick().await;
            let s = s.clone();
            step("calendar feeds", async move { routes::calendar::sync_all_feeds(&s).await }).await;
        }
    });
    // Notifications planifiées : retards de voiture et rappels d'agenda (toutes les minutes).
    let s2 = state.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        loop {
            tick.tick().await;
            let (cars, agenda) = (s2.clone(), s2.clone());
            step("late cars", async move { routes::cars::notify_late_returns(&cars).await }).await;
            step("reminders", async move { routes::calendar::notify_reminders(&agenda).await }).await;
        }
    });
    // Nettoyage des sessions / codes expirés et de l'historique d'activité (> 1 an).
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(3600));
        loop {
            tick.tick().await;
            let state = state.clone();
            step("cleanup", async move { cleanup(&state).await }).await;
        }
    });
}

async fn cleanup(state: &AppState) {
    let now = util::now();
    let _ = sqlx::query("DELETE FROM sessions WHERE expires_at < ?").bind(now).execute(&state.db).await;
    let _ = sqlx::query("DELETE FROM email_codes WHERE expires_at < ?").bind(now).execute(&state.db).await;
    let _ = sqlx::query("DELETE FROM api_tokens WHERE COALESCE(last_used_at, created_at) < ?")
        .bind(now - chrono::Duration::days(auth::TOKEN_IDLE_DAYS))
        .execute(&state.db)
        .await;
    let _ = sqlx::query("DELETE FROM sent_notifications WHERE sent_at < ?")
        .bind(now - chrono::Duration::days(30))
        .execute(&state.db)
        .await;
    let _ = sqlx::query("DELETE FROM activity WHERE created_at < ?")
        .bind(now - chrono::Duration::days(365))
        .execute(&state.db)
        .await;
    routes::devices::cleanup(state).await;
    routes::clips::cleanup(state).await;
}

/// Refuses changes asked by another site, which the browser would send with the member's session. Scripts have no
/// `Origin` and no session either.
async fn same_origin(State(s): State<AppState>, req: Request, next: Next) -> Response {
    let reads = matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    if !reads && !allowed_origin(&s.config, req.headers()) {
        return error::AppError::forbidden("Demande venue d'un autre site").into_response();
    }
    next.run(req).await
}

fn allowed_origin(c: &Config, headers: &axum::http::HeaderMap) -> bool {
    let get = |name| headers.get(name).and_then(|v: &HeaderValue| v.to_str().ok());
    let Some(origin) = get(header::ORIGIN) else {
        return !matches!(get(HeaderName::from_static("sec-fetch-site")), Some("cross-site" | "same-site"));
    };
    let Ok(origin) = origin.parse::<Url>() else { return false };
    let host = origin.host_str().map(|h| origin.port().map_or_else(|| h.to_string(), |p| format!("{h}:{p}")));
    std::iter::once(&c.public_url).chain(&c.extra_origins).any(|known| known.origin() == origin.origin()) || (host.is_some() && host.as_deref() == get(header::HOST))
}

/// Journal des dernières requêtes d'API (consultable dans l'admin, pour le debug).
async fn log_requests(State(s): State<AppState>, req: Request, next: Next) -> Response {
    let method = req.method().to_string();
    let path = req.uri().path().to_string();
    let started = std::time::Instant::now();
    let res = next.run(req).await;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_own_pages_may_change_things() {
        let mut config = Config::from_env().unwrap();
        config.public_url = "https://home.example".parse().unwrap();
        config.extra_origins = vec!["http://localhost:5173".parse().unwrap()];
        let ask = |pairs: &[(&'static str, &'static str)]| {
            let headers = pairs.iter().map(|(k, v)| (HeaderName::from_static(k), HeaderValue::from_static(v))).collect();
            allowed_origin(&config, &headers)
        };
        assert!(ask(&[]), "script");
        assert!(ask(&[("origin", "https://home.example"), ("host", "app:8080")]));
        assert!(ask(&[("origin", "http://localhost:5173")]));
        assert!(ask(&[("origin", "http://192.168.1.4:8080"), ("host", "192.168.1.4:8080")]), "straight from the home network");
        assert!(!ask(&[("origin", "https://other.home.example"), ("host", "home.example")]));
        assert!(!ask(&[("origin", "https://evil.example"), ("host", "home.example")]));
        assert!(!ask(&[("origin", "null"), ("host", "home.example")]));
        assert!(!ask(&[("sec-fetch-site", "same-site")]));
    }
}
