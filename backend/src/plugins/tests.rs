use axum::{
    Router,
    body::{Body, to_bytes},
    http::{HeaderMap, Request, StatusCode, header},
};
use serde_json::{Value, json};
use tower::ServiceExt;
use webauthn_rs::prelude::WebauthnBuilder;

use super::{BIGGEST_STORE, LOCKED_IN, installed, read, ticket};
use crate::{
    config::Config,
    crypto::Vault,
    mail::Mailer,
    push::Pusher,
    routes,
    state::AppState,
    util::{now, sha256_hex},
};

const LEA: &str = "hub_lea";
const GUEST: &str = "hub_guest";

struct House {
    app: Router,
    folder: std::path::PathBuf,
}

impl Drop for House {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

impl House {
    async fn new() -> Self {
        let folder = std::env::temp_dir().join(format!("maison-plugins-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(folder.join("plugins")).unwrap();
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        for (id, group, token) in [("lea", "family", LEA), ("guest", "extended", GUEST)] {
            sqlx::query("INSERT INTO users (id, username, name, color, role, member_group, calendar_token, created_at) VALUES (?1, ?1, ?1, '#1b62bd', 'member', ?2, ?1, ?3)")
                .bind(id)
                .bind(group)
                .bind(now())
                .execute(&db)
                .await
                .unwrap();
            sqlx::query("INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, created_at) VALUES (?1, ?1, 'script', 'hub_', ?2, ?3)")
                .bind(id)
                .bind(sha256_hex(token))
                .bind(now())
                .execute(&db)
                .await
                .unwrap();
        }
        let mut config = Config::from_env().unwrap();
        config.plugins_dir = Some(folder.join("plugins"));
        let webauthn = WebauthnBuilder::new(config.rp_id(), &config.public_url).unwrap().build().unwrap();
        let vault = Vault::load(None, &folder.join("vault.key")).unwrap();
        let pusher = Pusher::load(&folder.join("vapid.key"), config.public_url.as_str()).unwrap();
        let state = AppState::new(db, config, webauthn, Mailer::new(None).unwrap(), vault, pusher);
        let house = Self { app: Router::new().nest("/api", routes::api_router()).with_state(state), folder };
        house.write("pigs/plugin.json", r#"{ "name": "Guinea pigs", "reads": ["shopping"] }"#);
        house.write("pigs/index.html", "<h1>Pigs</h1>");
        house
    }

    fn write(&self, file: &str, content: &str) {
        let path = self.folder.join("plugins").join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, content).unwrap();
    }

    async fn ask(&self, method: &str, path: &str, token: Option<&str>, body: Option<String>) -> (StatusCode, HeaderMap, String) {
        let mut request = Request::builder().method(method).uri(path).header(header::CONTENT_TYPE, "application/json");
        if let Some(token) = token {
            request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        let response = self.app.clone().oneshot(request.body(body.map_or_else(Body::empty, Body::from)).unwrap()).await.unwrap();
        let (status, headers) = (response.status(), response.headers().clone());
        let bytes = to_bytes(response.into_body(), 1 << 22).await.unwrap();
        (status, headers, String::from_utf8_lossy(&bytes).into_owned())
    }

    async fn plugins_of(&self, token: &str) -> Vec<Value> {
        let (_, _, me) = self.ask("GET", "/api/auth/me", Some(token), None).await;
        serde_json::from_str::<Value>(&me).unwrap()["plugins"].as_array().unwrap().clone()
    }
}

#[tokio::test]
async fn a_folder_becomes_a_page_locked_in_its_frame() {
    let house = House::new().await;
    let plugins = house.plugins_of(LEA).await;
    assert_eq!((plugins.len(), &plugins[0]["name"], &plugins[0]["room"]), (1, &json!("Guinea pigs"), &json!("infos")));
    let (status, headers, page) = house.ask("GET", plugins[0]["page"].as_str().unwrap(), None, None).await;
    assert_eq!((status, page.as_str()), (StatusCode::OK, "<h1>Pigs</h1>"));
    assert_eq!(headers[header::CONTENT_SECURITY_POLICY], LOCKED_IN);
    assert!(LOCKED_IN.starts_with("sandbox ") && !LOCKED_IN.contains("allow-same-origin") && LOCKED_IN.contains("connect-src 'none'"));
    assert_eq!(headers[header::X_FRAME_OPTIONS], "SAMEORIGIN");
    let (status, headers, _) = house.ask("GET", &format!("/api/plugins/pigs/page/{}/maison.js", ticket("pigs")), None, None).await;
    assert_eq!((status, headers[header::CONTENT_TYPE].to_str().unwrap()), (StatusCode::OK, "text/javascript; charset=utf-8"));
}

#[tokio::test]
async fn nothing_outside_the_folder_can_be_read() {
    let house = House::new().await;
    house.write("pigs/.secret", "hidden");
    house.write("other/plugin.json", r#"{ "name": "Other" }"#);
    house.write("other/index.html", "other");
    std::fs::write(house.folder.join("outside.txt"), "outside").unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(house.folder.join("outside.txt"), house.folder.join("plugins/pigs/link.txt")).unwrap();
    let key = ticket("pigs");
    for file in ["../../outside.txt", "..%2F..%2Foutside.txt", "%2E%2E/other/index.html", "%2Fetc%2Fpasswd", ".secret", "link.txt", "plugin.json", "missing.html"] {
        let (status, _, body) = house.ask("GET", &format!("/api/plugins/pigs/page/{key}/{file}"), Some(LEA), None).await;
        assert_eq!(status, StatusCode::NOT_FOUND, "{file}: {body}");
    }
    let (status, ..) = house.ask("GET", &format!("/api/plugins/other/page/{key}/index.html"), Some(LEA), None).await;
    assert_eq!(status, StatusCode::NOT_FOUND, "the key of another plugin");
}

#[tokio::test]
async fn guests_only_see_what_is_open_to_them() {
    let house = House::new().await;
    house.write("pool-rules/plugin.json", r#"{ "name": "Pool rules", "guests": true }"#);
    let names: Vec<Value> = house.plugins_of(GUEST).await.iter().map(|p| p["name"].clone()).collect();
    assert_eq!(names, ["Pool rules"]);
    assert_eq!(house.plugins_of(LEA).await.len(), 2);
    assert_eq!(house.ask("GET", "/api/plugins/pigs/store", Some(GUEST), None).await.0, StatusCode::NOT_FOUND);
    assert_eq!(house.ask("GET", "/api/plugins/pigs/store", None, None).await.0, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn a_plugin_keeps_its_own_notebook() {
    let house = House::new().await;
    let store = "/api/plugins/pigs/store";
    assert_eq!(house.ask("GET", store, Some(LEA), None).await.2, "null");
    assert_eq!(house.ask("PUT", store, Some(LEA), Some(r#"{"fed":true}"#.into())).await.0, StatusCode::NO_CONTENT);
    assert_eq!(house.ask("GET", store, Some(LEA), None).await.2, r#"{"fed":true}"#);
    let too_big = json!("x".repeat(BIGGEST_STORE)).to_string();
    assert_eq!(house.ask("PUT", store, Some(LEA), Some(too_big)).await.0, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(house.ask("PUT", "/api/plugins/unknown/store", Some(LEA), Some("1".into())).await.0, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn a_broken_plugin_is_left_out_with_a_reason() {
    let house = House::new().await;
    for (id, manifest, reason) in [
        ("no-name", r#"{ "name": " " }"#, "name"),
        ("not-json", "{", "plugin.json"),
        ("typo", r#"{ "name": "Typo", "read": ["shopping"] }"#, "unknown field"),
        ("codes", r#"{ "name": "Codes", "reads": ["vault"] }"#, "vault is not one of"),
        ("writer", r#"{ "name": "Writer", "adds": ["chat"] }"#, "chat is not one of"),
        ("cellar", r#"{ "name": "Cellar", "room": "cellar" }"#, "room"),
        ("Bad_Name", r#"{ "name": "Bad" }"#, "folder name"),
    ] {
        house.write(&format!("{id}/plugin.json"), manifest);
        let why = read(&house.folder.join("plugins"), id).unwrap_err();
        assert!(why.contains(reason), "{id}: {why}");
    }
    assert_eq!(installed(&house.folder.join("plugins")).len(), 1);
}

#[test]
fn the_examples_are_valid() {
    let folder = std::path::Path::new("../examples/plugins");
    assert_eq!(installed(folder).len(), std::fs::read_dir(folder).unwrap().count());
}
