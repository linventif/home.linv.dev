use std::{net::SocketAddr, str::FromStr, sync::Arc, time::Duration};

use axum::{
    Router,
    extract::{Request, State},
    http::{HeaderMap, HeaderName, HeaderValue, Method, header},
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
use webauthn_rs::prelude::*;

use crate::{
    android, auth, backup,
    config::Config,
    crypto,
    error::AppError,
    houses::{self, Houses},
    mail::Mailer,
    push, routes,
    state::{AppState, RequestLogEntry},
    util,
};

const STAYS_FRESH_BEHIND_CLOUDFLARE: HeaderValue = HeaderValue::from_static("private, no-cache");
const NEVER_CHANGES: HeaderValue = HeaderValue::from_static("public, max-age=31536000, immutable");
const FOLDERS_WITH_HASHED_NAMES: [&str; 2] = ["/assets/", "/_site/"];
const CONTENT_SECURITY_POLICY: &str = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; \
     connect-src 'self'; font-src 'self'; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; \
     base-uri 'self'; form-action 'self'; object-src 'none'";
const ICS_PATH: &str = "/calendar/ics/";

pub async fn run(config: Config) -> anyhow::Result<()> {
    let app = match config.hosting.clone() {
        Some(hosting) => Houses::open_all(config.clone(), hosting).await?.router(),
        None => {
            let state = open_state(config.clone()).await?;
            bootstrap_admin(&state).await?;
            spawn_background_jobs(state.clone());
            house_router(state)
        }
    };
    let app = with_headers(with_pages(app, &config));
    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    tracing::info!("listening on http://{} (public: {})", config.bind, config.public_url);
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(shutdown_signal()).await?;
    Ok(())
}

pub async fn open_state(config: Config) -> anyhow::Result<AppState> {
    let db = open_db(&config.database_url).await?;
    let mut webauthn = WebauthnBuilder::new(config.rp_id(), &config.public_url)?.rp_name(&config.app_name);
    for origin in &config.extra_origins {
        webauthn = webauthn.append_allowed_origin(origin);
    }
    let webauthn = webauthn.append_allowed_origin(&android::webauthn_origin()?).build()?;
    let mailer = Mailer::new(config.smtp.as_ref())?;
    let vault = crypto::Vault::load(config.vault_key.as_deref(), &config.vault_key_file)?;
    let pusher = push::Pusher::load(&config.vapid_key_file, config.public_url.as_str())?;
    Ok(AppState::new(db, config, webauthn, mailer, vault, pusher))
}

pub async fn open_db(url: &str) -> anyhow::Result<sqlx::SqlitePool> {
    let opts = SqliteConnectOptions::from_str(url)?
        .create_if_missing(true)
        .journal_mode(SqliteJournalMode::Wal)
        .foreign_keys(true)
        .busy_timeout(Duration::from_secs(5));
    if let Some(parent) = opts.get_filename().parent().filter(|p| !p.as_os_str().is_empty()) {
        std::fs::create_dir_all(parent)?;
    }
    let db = SqlitePoolOptions::new().max_connections(8).connect_with(opts).await?;
    sqlx::migrate!("./migrations").run(&db).await?;
    Ok(db)
}

pub fn house_router(state: AppState) -> Router {
    let config = Arc::new(state.config.clone());
    Router::new()
        .nest(
            "/api",
            routes::api_router()
                .layer(CatchPanicLayer::custom(|_: Box<dyn std::any::Any + Send>| AppError::internal("panic").into_response()))
                .layer(middleware::from_fn_with_state(config, same_origin))
                .layer(middleware::from_fn_with_state(state.clone(), log_requests)),
        )
        .route("/.well-known/assetlinks.json", get(android::asset_links))
        .with_state(state)
}

pub fn with_pages(app: Router, config: &Config) -> Router {
    let Some(dir) = &config.static_dir else { return app };
    tracing::info!("static files served from {}", dir.display());
    let index = ServeFile::new(dir.join("index.html"));
    let site = config.hosting.as_ref().and_then(|h| h.site_dir.clone());
    let app = match site {
        Some(site) => app
            .fallback_service(ServeDir::new(dir).precompressed_gzip().fallback(ServeDir::new(&site).fallback(index)))
            .layer(middleware::from_fn_with_state(Arc::new(site.join("index.html")), houses::front_page)),
        None => app.fallback_service(ServeDir::new(dir).precompressed_gzip().fallback(index)),
    };
    app.layer(middleware::from_fn(cache_headers))
}

fn with_headers(app: Router) -> Router {
    let always = |name: HeaderName, value: &'static str| SetResponseHeaderLayer::if_not_present(name, HeaderValue::from_static(value));
    app.layer(CompressionLayer::new())
        .layer(always(header::X_CONTENT_TYPE_OPTIONS, "nosniff"))
        .layer(always(header::REFERRER_POLICY, "strict-origin-when-cross-origin"))
        .layer(always(header::X_FRAME_OPTIONS, "DENY"))
        .layer(always(header::CONTENT_SECURITY_POLICY, CONTENT_SECURITY_POLICY))
        .layer(always(header::STRICT_TRANSPORT_SECURITY, "max-age=31536000"))
        .layer(always(HeaderName::from_static("permissions-policy"), "camera=(self), microphone=(), geolocation=(), payment=(), usb=()"))
        .layer(TraceLayer::new_for_http())
}

async fn bootstrap_admin(s: &AppState) -> anyhow::Result<()> {
    let (n,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users").fetch_one(&s.db).await?;
    if n > 0 {
        return Ok(());
    }
    let c = &s.config;
    if c.admin_password.is_none() && !(c.email_login && c.admin_email.is_some()) {
        tracing::warn!("no member yet: set ADMIN_PASSWORD to be able to sign in");
        return Ok(());
    }
    let is_the_public_example = c.admin_password.as_deref() == Some("change-moi-vite");
    anyhow::ensure!(!is_the_public_example, "choose your own ADMIN_PASSWORD in .env: everyone can read the one of the example");
    let err = |e: AppError| anyhow::anyhow!(e.message);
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
    tracing::info!(%username, "first admin created");
    Ok(())
}

async fn survive_panics(name: &str, work: impl Future<Output = ()> + Send + 'static) {
    if let Err(e) = tokio::spawn(work).await {
        tracing::error!("{name}: {e}");
    }
}

pub fn spawn_background_jobs(state: AppState) {
    backup::spawn(state.clone());
    let feeds = state.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(60)).await;
        let mut tick = tokio::time::interval(Duration::from_secs(30 * 60));
        loop {
            tick.tick().await;
            let s = feeds.clone();
            survive_panics("calendar feeds", async move { routes::calendar::sync_all_feeds(&s).await }).await;
        }
    });
    let notifications = state.clone();
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(60));
        loop {
            tick.tick().await;
            let (cars, agenda) = (notifications.clone(), notifications.clone());
            survive_panics("late cars", async move { routes::cars::notify_late_returns(&cars).await }).await;
            survive_panics("reminders", async move { routes::calendar::notify_reminders(&agenda).await }).await;
        }
    });
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(3600));
        loop {
            tick.tick().await;
            let state = state.clone();
            survive_panics("cleanup", async move { cleanup(&state).await }).await;
        }
    });
}

async fn cleanup(state: &AppState) {
    let now = util::now();
    let days_ago = |days| now - chrono::Duration::days(days);
    for (sql, before) in [
        ("DELETE FROM sessions WHERE expires_at < ?", now),
        ("DELETE FROM email_codes WHERE expires_at < ?", now),
        ("DELETE FROM invites WHERE expires_at < ?", now),
        ("DELETE FROM api_tokens WHERE COALESCE(last_used_at, created_at) < ?", days_ago(auth::TOKEN_IDLE_DAYS)),
        ("DELETE FROM sent_notifications WHERE sent_at < ?", days_ago(30)),
        ("DELETE FROM activity WHERE created_at < ?", days_ago(365)),
    ] {
        let _ = sqlx::query(sql).bind(before).execute(&state.db).await;
    }
    routes::devices::cleanup(state).await;
    routes::clips::cleanup(state).await;
}

pub async fn same_origin(State(config): State<Arc<Config>>, req: Request, next: Next) -> Response {
    let reads = matches!(*req.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    if !reads && !allowed_origin(&config, req.headers()) {
        return AppError::forbidden("Demande venue d'un autre site").into_response();
    }
    next.run(req).await
}

fn allowed_origin(c: &Config, headers: &HeaderMap) -> bool {
    let get = |name| headers.get(name).and_then(|v: &HeaderValue| v.to_str().ok());
    let Some(origin) = get(header::ORIGIN) else {
        return !matches!(get(HeaderName::from_static("sec-fetch-site")), Some("cross-site" | "same-site"));
    };
    let Ok(origin) = origin.parse::<Url>() else { return false };
    let host = origin.host_str().map(|h| origin.port().map_or_else(|| h.to_string(), |p| format!("{h}:{p}")));
    std::iter::once(&c.public_url).chain(&c.extra_origins).any(|known| known.origin() == origin.origin()) || (host.is_some() && host.as_deref() == get(header::HOST))
}

async fn log_requests(State(s): State<AppState>, req: Request, next: Next) -> Response {
    let method = req.method().to_string();
    let path = without_calendar_token(req.uri().path());
    let started = std::time::Instant::now();
    let res = next.run(req).await;
    s.log_request(RequestLogEntry {
        at: util::now(),
        method,
        path: format!("/api{path}"),
        status: res.status().as_u16(),
        duration_ms: started.elapsed().as_millis() as u64,
    });
    res
}

fn without_calendar_token(path: &str) -> String {
    if path.starts_with(ICS_PATH) { format!("{ICS_PATH}…") } else { path.to_string() }
}

async fn cache_headers(req: Request, next: Next) -> Response {
    let path = req.uri().path();
    let hashed = FOLDERS_WITH_HASHED_NAMES.iter().any(|folder| path.starts_with(folder));
    let is_api = path.starts_with("/api/");
    let mut res = next.run(req).await;
    if !is_api && !res.headers().contains_key(header::CACHE_CONTROL) {
        res.headers_mut().insert(header::CACHE_CONTROL, if hashed { NEVER_CHANGES } else { STAYS_FRESH_BEHIND_CLOUDFLARE });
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
    tracing::info!("stopping");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_own_pages_may_change_things() {
        let mut config = crate::config::Config::from_env().unwrap();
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
