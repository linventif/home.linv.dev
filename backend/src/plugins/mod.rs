#[cfg(test)]
mod tests;

use std::{
    path::{Component, Path as FilePath, PathBuf},
    sync::OnceLock,
};

use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, Path, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::get,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    perms::{ROOMS, setting, valid_slug},
    state::AppState,
    util::{random_token, sha256_hex},
};

const HELPERS: [(&str, &str); 2] = [("maison.js", include_str!("maison.js")), ("maison.css", include_str!("maison.css"))];
const READABLE: [&str; 9] = ["agenda", "shopping", "inventory", "chores", "issues", "notes", "rules", "cars", "people"];
const ADDABLE: [&str; 4] = ["agenda", "shopping", "issues", "notes"];
const BIGGEST_FILE: u64 = 20 * 1024 * 1024;
const BIGGEST_STORE: usize = 64 * 1024;
const LOCKED_IN: &str = "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; \
     img-src 'self' data: blob:; font-src 'self' data:; media-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; \
     frame-ancestors 'self'";

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Manifest {
    name: String,
    #[serde(default = "attic")]
    room: String,
    #[serde(default)]
    reads: Vec<String>,
    #[serde(default)]
    adds: Vec<String>,
    #[serde(default)]
    guests: bool,
}

fn attic() -> String {
    "infos".into()
}

#[derive(Serialize, Debug)]
pub struct Plugin {
    pub id: String,
    pub name: String,
    pub room: String,
    pub reads: Vec<String>,
    pub adds: Vec<String>,
    pub page: String,
    #[serde(skip)]
    guests: bool,
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/plugins/{id}/store", get(load).put(save).layer(DefaultBodyLimit::max(BIGGEST_STORE)))
        .route("/plugins/{id}/page/{ticket}/{*file}", get(serve))
}

fn read(folder: &FilePath, id: &str) -> Result<Plugin, String> {
    if !valid_slug(id) {
        return Err("a folder name has 1 to 30 lowercase letters or dashes".into());
    }
    let text = std::fs::read_to_string(folder.join(id).join("plugin.json")).map_err(|e| format!("plugin.json: {e}"))?;
    let m: Manifest = serde_json::from_str(&text).map_err(|e| format!("plugin.json: {e}"))?;
    let name = m.name.trim();
    if name.is_empty() || name.chars().count() > 30 {
        return Err("name: 1 to 30 characters".into());
    }
    let rooms: Vec<&str> = ROOMS.iter().map(|(room, _)| *room).collect();
    if !rooms.contains(&m.room.as_str()) {
        return Err(format!("room: one of {}", rooms.join(", ")));
    }
    let unknown = |asked: &[String], known: &[&str]| asked.iter().find(|a| !known.contains(&a.as_str())).cloned();
    if let Some(section) = unknown(&m.reads, &READABLE) {
        return Err(format!("reads: {section} is not one of {}", READABLE.join(", ")));
    }
    if let Some(section) = unknown(&m.adds, &ADDABLE) {
        return Err(format!("adds: {section} is not one of {}", ADDABLE.join(", ")));
    }
    let page = format!("/api/plugins/{id}/page/{}/index.html", ticket(id));
    Ok(Plugin { id: id.into(), name: name.into(), room: m.room, reads: m.reads, adds: m.adds, page, guests: m.guests })
}

fn installed(folder: &FilePath) -> Vec<Plugin> {
    let Ok(entries) = std::fs::read_dir(folder) else { return vec![] };
    let mut plugins: Vec<Plugin> = entries
        .flatten()
        .filter(|e| e.path().is_dir())
        .filter_map(|e| {
            let id = e.file_name().to_string_lossy().into_owned();
            read(folder, &id).inspect_err(|why| tracing::warn!("plugin {id} left out: {why}")).ok()
        })
        .collect();
    plugins.sort_by(|a, b| a.name.cmp(&b.name));
    plugins
}

pub fn open_to(s: &AppState, group: &str) -> Vec<Plugin> {
    let Some(folder) = &s.config.plugins_dir else { return vec![] };
    installed(folder).into_iter().filter(|p| p.guests || group == "family").collect()
}

fn ticket(id: &str) -> String {
    static SECRET: OnceLock<String> = OnceLock::new();
    let secret = SECRET.get_or_init(random_token);
    sha256_hex(&format!("{secret}:{id}:{secret}"))[..32].to_string()
}

fn nothing_here() -> AppError {
    AppError::not_found("No such plugin")
}

async fn serve(State(s): State<AppState>, Path((id, asked_with, file)): Path<(String, String, String)>) -> AppResult<Response> {
    if !valid_slug(&id) || asked_with != ticket(&id) {
        return Err(nothing_here());
    }
    let content = match HELPERS.iter().find(|(name, _)| *name == file) {
        Some((_, text)) => text.as_bytes().to_vec(),
        None => {
            let folder = s.config.plugins_dir.as_ref().ok_or_else(nothing_here)?.join(&id);
            let path = tokio::task::spawn_blocking(move || inside(&folder, &file)).await.map_err(AppError::internal)?.ok_or_else(nothing_here)?;
            return Ok(page(kind_of(&path), tokio::fs::read(&path).await.map_err(|_| nothing_here())?));
        }
    };
    Ok(page(kind_of(FilePath::new(&file)), content))
}

fn page(kind: &'static str, content: Vec<u8>) -> Response {
    let headers = [
        (header::CONTENT_TYPE, kind),
        (header::CONTENT_SECURITY_POLICY, LOCKED_IN),
        (header::X_FRAME_OPTIONS, "SAMEORIGIN"),
        (header::REFERRER_POLICY, "no-referrer"),
        (header::CACHE_CONTROL, "private, no-cache"),
        (header::ACCESS_CONTROL_ALLOW_ORIGIN, "null"),
    ];
    (headers, content).into_response()
}

fn inside(folder: &FilePath, file: &str) -> Option<PathBuf> {
    let file = FilePath::new(file);
    let plain = file.components().all(|c| matches!(c, Component::Normal(name) if !name.to_string_lossy().starts_with('.')));
    if !plain || file == FilePath::new("plugin.json") {
        return None;
    }
    let (folder, path) = (folder.canonicalize().ok()?, folder.join(file).canonicalize().ok()?);
    let size = path.metadata().ok().filter(|m| m.is_file())?.len();
    (path.starts_with(&folder) && size <= BIGGEST_FILE).then_some(path)
}

fn kind_of(path: &FilePath) -> &'static str {
    match path.extension().and_then(|e| e.to_str()).unwrap_or_default() {
        "html" => "text/html; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "woff2" => "font/woff2",
        "mp3" => "audio/mpeg",
        "mp4" => "video/mp4",
        _ => "application/octet-stream",
    }
}

fn known(s: &AppState, u: &CurrentUser, id: &str) -> AppResult<String> {
    open_to(s, &u.group).iter().find(|p| p.id == id).map(|p| format!("plugin:{}", p.id)).ok_or_else(nothing_here)
}

async fn load(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Value>> {
    let key = known(&s, &u, &id)?;
    Ok(Json(setting(&s, &key).await?.and_then(|text| serde_json::from_str(&text).ok()).unwrap_or(Value::Null)))
}

async fn save(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Json(content): Json<Value>) -> AppResult<StatusCode> {
    let key = known(&s, &u, &id)?;
    sqlx::query("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
        .bind(key)
        .bind(content.to_string())
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}
