use std::{
    collections::HashMap,
    net::SocketAddr,
    path::{Path, PathBuf},
    sync::{Arc, RwLock},
};

use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Request, State},
    http::{HeaderMap, Method, StatusCode, Uri, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{any, get, post},
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use rand::Rng;
use serde::{Deserialize, Serialize};
use serde_json::json;
use tower::ServiceExt;

use crate::{
    android,
    auth::create_session,
    config::{Config, Hosting},
    error::{AppError, AppResult},
    routes::admin::{NewUser, insert_user},
    server,
    state::AppState,
    throttle::{ClientIp, Throttle},
    util::{normalize_username, required},
};

pub const HOUSE_COOKIE: &str = "maison_house";
pub const HOUSE_HEADER: &str = "x-maison-house";
pub const HOUSE_SEPARATOR: char = '.';

const CODE_LETTERS: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";
const CODE_LENGTH: usize = 8;
const HOUSE_COOKIE_DAYS: i64 = 400;
const ABOUT_FILE: &str = "house.json";
const FIRST_COLOR: &str = "#6366f1";
const HOUSES_PER_ADDRESS: u32 = 3;
const HOUSES_PER_QUARTER_HOUR: u32 = 20;
const CODES_PER_ADDRESS: u32 = 20;

#[derive(Serialize, Deserialize)]
struct About {
    name: String,
}

#[derive(Clone)]
pub struct Houses(Arc<Inner>);

struct Inner {
    config: Config,
    hosting: Hosting,
    open: RwLock<HashMap<String, Router>>,
    building: tokio::sync::Mutex<()>,
    throttle: Throttle,
}

impl Houses {
    pub async fn open_all(config: Config, hosting: Hosting) -> anyhow::Result<Self> {
        std::fs::create_dir_all(&hosting.dir)?;
        let houses = Self(Arc::new(Inner {
            config,
            hosting,
            open: RwLock::default(),
            building: tokio::sync::Mutex::default(),
            throttle: Throttle::default(),
        }));
        for entry in std::fs::read_dir(&houses.0.hosting.dir)? {
            let dir = entry?.path();
            let Some(code) = dir.file_name().and_then(|n| n.to_str()).filter(|n| is_code(n)) else { continue };
            if let Err(e) = houses.reopen(code, &dir).await {
                tracing::error!("house {code} stays closed: {e:#}");
            }
        }
        tracing::info!("{} houses open", houses.count());
        Ok(houses)
    }

    async fn reopen(&self, code: &str, dir: &Path) -> anyhow::Result<()> {
        let about: About = serde_json::from_slice(&std::fs::read(dir.join(ABOUT_FILE))?)?;
        let state = server::open_state(self.0.config.for_house(code, &about.name, dir)).await?;
        self.welcome(code, state);
        Ok(())
    }

    fn welcome(&self, code: &str, state: AppState) {
        server::spawn_background_jobs(state.clone());
        self.0.open.write().unwrap().insert(code.to_string(), server::house_router(state));
    }

    fn count(&self) -> usize {
        self.0.open.read().unwrap().len()
    }

    fn find(&self, code: &str) -> Option<Router> {
        self.0.open.read().unwrap().get(code).cloned()
    }

    fn unused_code(&self) -> (String, PathBuf) {
        loop {
            let code = random_code();
            let dir = self.0.hosting.dir.join(&code);
            if !dir.exists() {
                return (code, dir);
            }
        }
    }

    pub fn router(self) -> Router {
        let config = Arc::new(self.0.config.clone());
        let api = Router::new()
            .route("/api/health", get(|| async { Json(json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") })) }))
            .route("/api/houses", post(build))
            .route("/api/houses/enter", post(enter))
            .route("/api/houses/leave", post(leave))
            .layer(DefaultBodyLimit::max(16 * 1024))
            .layer(middleware::from_fn_with_state(config, server::same_origin));
        Router::new()
            .merge(api)
            .route("/api/{*path}", any(knock))
            .route("/.well-known/assetlinks.json", get(android::asset_links))
            .with_state(self)
    }
}

pub fn is_code(code: &str) -> bool {
    code.len() == CODE_LENGTH && code.bytes().all(|b| CODE_LETTERS.contains(&b))
}

fn random_code() -> String {
    let mut rng = rand::thread_rng();
    (0..CODE_LENGTH).map(|_| CODE_LETTERS[rng.gen_range(0..CODE_LETTERS.len())] as char).collect()
}

fn code_inside_token(token: &str) -> Option<String> {
    let (head, _) = token.split_once(HOUSE_SEPARATOR)?;
    let code = head.rsplit('_').next()?;
    is_code(code).then(|| code.to_string())
}

pub fn house_of(uri: &Uri, headers: &HeaderMap) -> Option<String> {
    let text = |name: &str| headers.get(name).and_then(|v| v.to_str().ok());
    if let Some(token) = text("authorization").and_then(|v| v.strip_prefix("Bearer ")) {
        return code_inside_token(token.trim());
    }
    if let Some(token) = uri.path().strip_prefix("/api/calendar/ics/") {
        return code_inside_token(token);
    }
    if let Some(code) = text(HOUSE_HEADER) {
        return is_code(code).then(|| code.to_string());
    }
    CookieJar::from_headers(headers).get(HOUSE_COOKIE).map(|c| c.value().to_string()).filter(|c| is_code(c))
}

pub fn remember_house(config: &Config, jar: CookieJar) -> CookieJar {
    let Some(code) = &config.house else { return jar };
    jar.add(
        Cookie::build((HOUSE_COOKIE, code.clone()))
            .path("/")
            .http_only(true)
            .secure(config.secure_cookies())
            .same_site(SameSite::Lax)
            .max_age(time::Duration::days(HOUSE_COOKIE_DAYS))
            .build(),
    )
}

async fn knock(State(houses): State<Houses>, req: Request) -> Response {
    let house = house_of(req.uri(), req.headers()).and_then(|code| houses.find(&code));
    match house {
        Some(router) => router.oneshot(as_if_just_arrived(req)).await.into_response(),
        None if req.uri().path() == "/api/auth/config" => Json(json!({
            "app_name": houses.0.config.app_name, "email_login": false, "email_delivery": false, "hosted": true, "house": null,
        }))
        .into_response(),
        None => AppError::unauthorized("Choose a house first").with_code("no_house").into_response(),
    }
}

fn as_if_just_arrived(mut req: Request) -> Request {
    let visitor = req.extensions_mut().remove::<ConnectInfo<SocketAddr>>();
    req.extensions_mut().clear();
    if let Some(visitor) = visitor {
        req.extensions_mut().insert(visitor);
    }
    req
}

#[derive(Deserialize)]
struct Plan {
    house: String,
    name: String,
    username: String,
    password: String,
}

async fn build(
    State(houses): State<Houses>,
    jar: CookieJar,
    ClientIp(ip): ClientIp,
    headers: HeaderMap,
    Json(plan): Json<Plan>,
) -> AppResult<(StatusCode, CookieJar, Json<serde_json::Value>)> {
    let name = required(&plan.house, "house", 40)?;
    let owner = required(&plan.name, "name", 60)?;
    let username = normalize_username(&plan.username)?;
    crate::ensure!(plan.password.chars().count() >= 8, "The password needs at least 8 characters");

    let inner = &houses.0;
    if !inner.throttle.attempt(&[(format!("build:{ip}"), HOUSES_PER_ADDRESS), ("build".into(), HOUSES_PER_QUARTER_HOUR)]) {
        return Err(AppError::too_many("Too many new houses, wait 15 minutes").with_code("too_many"));
    }
    let _one_at_a_time = inner.building.lock().await;
    if houses.count() >= inner.hosting.max_houses {
        return Err(AppError::new(StatusCode::SERVICE_UNAVAILABLE, "This server is full").with_code("server_full"));
    }

    let (code, dir) = houses.unused_code();
    std::fs::create_dir(&dir).map_err(AppError::internal)?;
    let settled = settle(&houses, &code, &dir, &name, NewUser {
        username: &username,
        email: None,
        name: &owner,
        color: FIRST_COLOR,
        role: "admin",
        password: Some(&plan.password),
    })
    .await;
    let (state, id) = match settled {
        Ok(done) => done,
        Err(e) => {
            let _ = std::fs::remove_dir_all(&dir);
            return Err(e);
        }
    };
    let device = headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).map(str::to_string);
    let jar = create_session(&state, jar, &id, "password", device).await?;
    let jar = remember_house(&state.config, jar);
    houses.welcome(&code, state);
    Ok((StatusCode::CREATED, jar, Json(json!({ "house": code }))))
}

async fn settle(houses: &Houses, code: &str, dir: &Path, name: &str, owner: NewUser<'_>) -> AppResult<(AppState, String)> {
    let state = server::open_state(houses.0.config.for_house(code, name, dir)).await?;
    let id = insert_user(&state, owner).await?;
    let about = serde_json::to_vec(&About { name: name.to_string() }).map_err(AppError::internal)?;
    std::fs::write(dir.join(ABOUT_FILE), about).map_err(AppError::internal)?;
    Ok((state, id))
}

#[derive(Deserialize)]
struct Enter {
    code: String,
}

async fn enter(State(houses): State<Houses>, jar: CookieJar, ClientIp(ip): ClientIp, Json(b): Json<Enter>) -> AppResult<(CookieJar, StatusCode)> {
    if !houses.0.throttle.attempt(&[(format!("enter:{ip}"), CODES_PER_ADDRESS)]) {
        return Err(AppError::too_many("Too many tries, wait 15 minutes").with_code("too_many"));
    }
    let code: String = b.code.to_lowercase().chars().filter(char::is_ascii_alphanumeric).collect();
    if houses.find(&code).is_none() {
        return Err(AppError::not_found("No house has this code").with_code("house_not_found"));
    }
    let here = Config { house: Some(code), ..houses.0.config.clone() };
    Ok((remember_house(&here, jar), StatusCode::NO_CONTENT))
}

async fn leave(jar: CookieJar) -> (CookieJar, StatusCode) {
    (jar.remove(Cookie::build(HOUSE_COOKIE).path("/").build()), StatusCode::NO_CONTENT)
}

pub async fn front_page(State(page): State<Arc<PathBuf>>, req: Request, next: Next) -> Response {
    if !wants_front_page(&req) {
        return next.run(req).await;
    }
    match tokio::fs::read(page.as_ref()).await {
        Ok(html) => ([(header::CONTENT_TYPE, "text/html; charset=utf-8"), (header::VARY, "Cookie, User-Agent")], html).into_response(),
        Err(_) => next.run(req).await,
    }
}

fn wants_front_page(req: &Request) -> bool {
    let headers = req.headers();
    let in_android_app = headers.get(header::USER_AGENT).and_then(|v| v.to_str().ok()).is_some_and(|ua| ua.contains("MaisonApp/"));
    matches!(*req.method(), Method::GET | Method::HEAD)
        && req.uri().path() == "/"
        && !in_android_app
        && CookieJar::from_headers(headers).get(HOUSE_COOKIE).is_none()
}
