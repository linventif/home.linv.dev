use std::path::PathBuf;

use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode, header},
};
use serde_json::{Value, json};
use tower::ServiceExt;

use crate::{
    config::{Config, Hosting},
    houses::{HOUSE_HEADER, Houses, house_of},
    server,
};

struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        let dir = std::env::temp_dir().join(format!("maison-houses-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        Self(dir)
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn config(folder: &Folder, max_houses: usize) -> (Config, Hosting) {
    let mut config = Config::from_env().unwrap();
    config.public_url = "https://maison.example".parse().unwrap();
    config.static_dir = None;
    let hosting = Hosting { dir: folder.0.join("houses"), max_houses, site_dir: None };
    config.hosting = Some(hosting.clone());
    (config, hosting)
}

async fn server_in(folder: &Folder, max_houses: usize) -> Router {
    let (config, hosting) = config(folder, max_houses);
    Houses::open_all(config, hosting).await.unwrap().router()
}

#[derive(Default, Clone)]
struct Browser {
    cookies: Vec<(String, String)>,
    ip: Option<&'static str>,
}

struct Answer {
    status: StatusCode,
    body: Value,
}

impl Browser {
    fn at(ip: &'static str) -> Self {
        Self { ip: Some(ip), ..Self::default() }
    }

    async fn ask(&mut self, app: &Router, method: &str, path: &str, extra: &[(&str, &str)], body: Option<Value>) -> Answer {
        let mut req = Request::builder().method(method).uri(path).header(header::CONTENT_TYPE, "application/json");
        if !self.cookies.is_empty() {
            let all: Vec<String> = self.cookies.iter().map(|(k, v)| format!("{k}={v}")).collect();
            req = req.header(header::COOKIE, all.join("; "));
        }
        if let Some(ip) = self.ip {
            req = req.header("cf-connecting-ip", ip);
        }
        for (name, value) in extra {
            req = req.header(*name, *value);
        }
        let body = body.map_or_else(Body::empty, |b| Body::from(b.to_string()));
        let res = app.clone().oneshot(req.body(body).unwrap()).await.unwrap();
        let status = res.status();
        for set in res.headers().get_all(header::SET_COOKIE) {
            let (name, value) = set.to_str().unwrap().split(';').next().unwrap().split_once('=').unwrap();
            self.cookies.retain(|(k, _)| k != name);
            if !value.is_empty() {
                self.cookies.push((name.into(), value.into()));
            }
        }
        let bytes = to_bytes(res.into_body(), 1 << 20).await.unwrap();
        Answer { status, body: serde_json::from_slice(&bytes).unwrap_or(Value::Null) }
    }

    async fn get(&mut self, app: &Router, path: &str) -> Answer {
        self.ask(app, "GET", path, &[], None).await
    }

    async fn post(&mut self, app: &Router, path: &str, body: Value) -> Answer {
        self.ask(app, "POST", path, &[], Some(body)).await
    }

    fn cookie(&self, name: &str) -> String {
        self.cookies.iter().find(|(k, _)| k == name).map(|(_, v)| v.clone()).unwrap_or_default()
    }

    async fn build(ip: &'static str, app: &Router, house: &str, username: &str) -> (Self, String) {
        let mut browser = Self::at(ip);
        let plan = json!({ "house": house, "name": username, "username": username, "password": "correct horse" });
        let made = browser.post(app, "/api/houses", plan).await;
        assert_eq!(made.status, StatusCode::CREATED, "{}", made.body);
        (browser, made.body["house"].as_str().unwrap().to_string())
    }
}

fn token_of(url: &str) -> &str {
    url.split_once('#').unwrap().1
}

#[tokio::test]
async fn building_a_house_signs_its_owner_in() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (mut lea, code) = Browser::build("203.0.113.1", &app, "The Oak House", "lea").await;
    let me = lea.get(&app, "/api/auth/me").await;
    assert_eq!((me.status, &me.body["username"], &me.body["role"]), (StatusCode::OK, &json!("lea"), &json!("admin")));
    let config = lea.get(&app, "/api/auth/config").await.body;
    assert_eq!((&config["app_name"], &config["house"], &config["hosted"]), (&json!("The Oak House"), &json!(code), &json!(true)));
}

#[tokio::test]
async fn houses_never_see_each_other() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (mut lea, oak) = Browser::build("203.0.113.1", &app, "Oak", "lea").await;
    let (mut noe, elm) = Browser::build("203.0.113.2", &app, "Elm", "noe").await;
    let note = json!({ "title": "gate", "body": "1234" });
    assert!(lea.post(&app, "/api/notes", note).await.status.is_success());

    assert_eq!(lea.get(&app, "/api/notes").await.body.as_array().unwrap().len(), 1);
    assert_eq!(noe.get(&app, "/api/notes").await.body, json!([]));

    let mut thief = noe.clone();
    thief.cookies.retain(|(k, _)| k != "maison_house");
    thief.cookies.push(("maison_house".into(), oak.clone()));
    assert_eq!(thief.get(&app, "/api/notes").await.status, StatusCode::UNAUTHORIZED);
    let aimed = noe.ask(&app, "GET", "/api/notes", &[(HOUSE_HEADER, &oak)], None).await;
    assert_eq!(aimed.status, StatusCode::UNAUTHORIZED);

    let login = json!({ "login": "noe", "password": "correct horse" });
    assert_eq!(Browser::default().ask(&app, "POST", "/api/auth/password", &[(HOUSE_HEADER, &oak)], Some(login.clone())).await.status, StatusCode::UNAUTHORIZED);
    assert_eq!(Browser::default().ask(&app, "POST", "/api/auth/password", &[(HOUSE_HEADER, &elm)], Some(login)).await.status, StatusCode::OK);
}

#[tokio::test]
async fn api_tokens_and_calendar_links_find_their_house_alone() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (mut lea, _) = Browser::build("203.0.113.1", &app, "Oak", "lea").await;
    let (_, elm) = Browser::build("203.0.113.2", &app, "Elm", "noe").await;

    let token = lea.post(&app, "/api/account/tokens", json!({ "name": "script" })).await.body["token"].as_str().unwrap().to_string();
    let bearer = format!("Bearer {token}");
    let me = Browser::default().ask(&app, "GET", "/api/auth/me", &[("authorization", &bearer)], None).await;
    assert_eq!(me.body["username"], "lea");

    let secret = token.split_once('.').unwrap().1;
    let moved = format!("Bearer hub_{elm}.{secret}");
    assert_eq!(Browser::default().ask(&app, "GET", "/api/auth/me", &[("authorization", &moved)], None).await.status, StatusCode::UNAUTHORIZED);

    let calendar = lea.get(&app, "/api/auth/me").await.body["calendar_token"].as_str().unwrap().to_string();
    assert_eq!(Browser::default().get(&app, &format!("/api/calendar/ics/{calendar}.ics")).await.status, StatusCode::OK);
}

#[tokio::test]
async fn an_invitation_lets_someone_in_as_a_plain_member() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (mut lea, code) = Browser::build("203.0.113.1", &app, "Oak", "lea").await;
    let invite = lea.post(&app, "/api/admin/invites", json!({ "group": "family" })).await.body;
    let url = invite["url"].as_str().unwrap();
    assert!(url.starts_with(&format!("https://maison.example/join#{code}.")), "{url}");

    let mut max = Browser::at("203.0.113.3");
    let door = [(HOUSE_HEADER, code.as_str())];
    let look = max.ask(&app, "POST", "/api/auth/invite", &door, Some(json!({ "invite": token_of(url) }))).await;
    assert_eq!((look.status, &look.body["house"]), (StatusCode::OK, &json!("Oak")));

    let person = json!({ "invite": token_of(url), "name": "Max", "username": "max", "password": "battery staple", "role": "admin" });
    assert_eq!(max.ask(&app, "POST", "/api/auth/join", &door, Some(person.clone())).await.status, StatusCode::CREATED);
    assert_eq!(max.cookie("maison_house"), code);
    let me = max.get(&app, "/api/auth/me").await.body;
    assert_eq!((&me["username"], &me["role"], &me["group"]), (&json!("max"), &json!("member"), &json!("family")));
    assert_eq!(max.post(&app, "/api/admin/invites", json!({ "group": "family" })).await.status, StatusCode::FORBIDDEN);

    let twin = Browser::at("203.0.113.4").ask(&app, "POST", "/api/auth/join", &door, Some(person)).await;
    assert_eq!((twin.status, &twin.body["code"]), (StatusCode::CONFLICT, &json!("username_taken")));
    let left = &lea.get(&app, "/api/admin/invites").await.body[0]["uses_left"];
    assert_eq!(left, 9, "a refused name gives its place back");
}

#[tokio::test]
async fn cancelled_or_made_up_invitations_are_refused() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (mut lea, code) = Browser::build("203.0.113.1", &app, "Oak", "lea").await;
    let door = [(HOUSE_HEADER, code.as_str())];
    let invite = lea.post(&app, "/api/admin/invites", json!({ "group": "extended" })).await.body;
    let token = token_of(invite["url"].as_str().unwrap()).to_string();
    let path = format!("/api/admin/invites/{}", invite["id"].as_str().unwrap());
    assert_eq!(lea.ask(&app, "DELETE", &path, &[], None).await.status, StatusCode::NO_CONTENT);
    for wrong in [token, format!("{code}.made-up"), String::new()] {
        let person = json!({ "invite": wrong, "name": "Max", "username": "max", "password": "battery staple" });
        let answer = Browser::default().ask(&app, "POST", "/api/auth/join", &door, Some(person)).await;
        assert_eq!((answer.status, &answer.body["code"]), (StatusCode::NOT_FOUND, &json!("invite_invalid")));
    }
}

#[tokio::test]
async fn old_or_used_up_invitations_are_refused() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (mut lea, code) = Browser::build("203.0.113.1", &app, "Oak", "lea").await;
    let door = [(HOUSE_HEADER, code.as_str())];
    let file = folder.0.join("houses").join(&code).join("home.db");
    let db = sqlx::SqlitePool::connect(&format!("sqlite://{}", file.display())).await.unwrap();
    for (username, wear) in [("max", "expires_at = '2020-01-01T00:00:00+00:00'"), ("zoe", "uses_left = 0")] {
        let invite = lea.post(&app, "/api/admin/invites", json!({ "group": "family" })).await.body;
        let person = json!({ "invite": token_of(invite["url"].as_str().unwrap()), "name": "Max", "username": username, "password": "battery staple" });
        let id = invite["id"].as_str().unwrap();
        sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE invites SET {wear} WHERE id = ?"))).bind(id).execute(&db).await.unwrap();
        for path in ["/api/auth/invite", "/api/auth/join"] {
            let answer = Browser::default().ask(&app, "POST", path, &door, Some(person.clone())).await;
            assert_eq!((answer.status, &answer.body["code"]), (StatusCode::NOT_FOUND, &json!("invite_invalid")), "{path} {wear}");
        }
    }
}

#[tokio::test]
async fn houses_are_still_there_after_a_restart() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (mut lea, _) = Browser::build("203.0.113.1", &app, "Oak", "lea").await;
    drop(app);
    let app = server_in(&folder, 10).await;
    assert_eq!(lea.get(&app, "/api/auth/me").await.body["username"], "lea");
    assert_eq!(lea.get(&app, "/api/auth/config").await.body["app_name"], "Oak");
}

#[tokio::test]
async fn a_refused_house_leaves_nothing_behind() {
    let folder = Folder::new();
    let app = server_in(&folder, 1).await;
    let plan = |password: &str| json!({ "house": "Oak", "name": "Lea", "username": "lea", "password": password });
    assert_eq!(Browser::at("203.0.113.1").post(&app, "/api/houses", plan("short")).await.status, StatusCode::BAD_REQUEST);
    assert_eq!(Browser::at("203.0.113.1").post(&app, "/api/houses", plan(&"x".repeat(600))).await.status, StatusCode::BAD_REQUEST);
    assert_eq!(std::fs::read_dir(folder.0.join("houses")).unwrap().count(), 0);

    Browser::build("203.0.113.2", &app, "Oak", "lea").await;
    let full = Browser::at("203.0.113.3").post(&app, "/api/houses", plan("correct horse")).await;
    assert_eq!((full.status, &full.body["code"]), (StatusCode::SERVICE_UNAVAILABLE, &json!("server_full")));
}

#[tokio::test]
async fn one_address_cannot_build_a_whole_town() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    for name in ["a1", "a2", "a3"] {
        Browser::build("203.0.113.1", &app, "Oak", name).await;
    }
    let plan = json!({ "house": "Oak", "name": "Lea", "username": "lea", "password": "correct horse" });
    assert_eq!(Browser::at("203.0.113.1").post(&app, "/api/houses", plan).await.status, StatusCode::TOO_MANY_REQUESTS);
}

#[tokio::test]
async fn other_sites_cannot_build_or_enter() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let plan = json!({ "house": "Oak", "name": "Lea", "username": "lea", "password": "correct horse" });
    let evil = [("origin", "https://evil.example"), ("host", "maison.example")];
    assert_eq!(Browser::default().ask(&app, "POST", "/api/houses", &evil, Some(plan)).await.status, StatusCode::FORBIDDEN);
    assert_eq!(Browser::default().ask(&app, "POST", "/api/houses/enter", &evil, Some(json!({ "code": "x" }))).await.status, StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn a_house_on_a_shared_server_cannot_read_the_network_around_it() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (mut lea, _) = Browser::build("203.0.113.1", &app, "Oak", "lea").await;
    let router = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = router.local_addr().unwrap().port();
    for address in [format!("http://127.0.0.1:{port}/"), format!("http://localhost:{port}/")] {
        let saved = lea.ask(&app, "PUT", "/api/admin/settings", &[], Some(json!({ "iot_api_url": address }))).await;
        assert_eq!(saved.status, StatusCode::NO_CONTENT);
        let (visit, home) = tokio::join!(tokio::time::timeout(std::time::Duration::from_millis(400), router.accept()), lea.get(&app, "/api/home"));
        assert!(visit.is_err(), "{address} was reached");
        assert_eq!(home.body["pool"], Value::Null);
    }
}

#[tokio::test]
async fn entering_with_a_code_then_leaving() {
    let folder = Folder::new();
    let app = server_in(&folder, 10).await;
    let (_, code) = Browser::build("203.0.113.1", &app, "Oak", "lea").await;
    let mut phone = Browser::at("203.0.113.5");
    let before = phone.get(&app, "/api/auth/me").await;
    assert_eq!((before.status, &before.body["code"]), (StatusCode::UNAUTHORIZED, &json!("no_house")));
    assert_eq!(phone.post(&app, "/api/houses/enter", json!({ "code": "aaaaaaaa" })).await.body["code"], "house_not_found");
    let typed = format!(" {}-{} ", code[..4].to_uppercase(), &code[4..]);
    assert_eq!(phone.post(&app, "/api/houses/enter", json!({ "code": typed })).await.status, StatusCode::NO_CONTENT);
    assert_eq!(phone.get(&app, "/api/auth/config").await.body["app_name"], "Oak");
    phone.post(&app, "/api/houses/leave", json!({})).await;
    assert_eq!(phone.get(&app, "/api/auth/config").await.body["house"], Value::Null);
}

#[tokio::test]
async fn a_single_house_keeps_its_plain_links() {
    let folder = Folder::new();
    let (mut config, _) = config(&folder, 1);
    config.hosting = None;
    config.database_url = format!("sqlite://{}", folder.0.join("home.db").display());
    config.vault_key_file = folder.0.join("vault.key");
    config.vapid_key_file = folder.0.join("vapid.key");
    let state = server::open_state(config).await.unwrap();
    assert!(!state.new_token().contains('.'));
    let app = server::house_router(state);
    let answer = Browser::default().get(&app, "/api/auth/config").await.body;
    assert_eq!((&answer["hosted"], &answer["house"]), (&json!(false), &Value::Null));
}

#[test]
fn a_folder_name_can_never_come_from_a_request() {
    let with = |name: &'static str, value: &'static str| {
        let headers = [(header::HeaderName::from_static(name), header::HeaderValue::from_static(value))].into_iter().collect();
        house_of(&"/api/notes".parse().unwrap(), &headers)
    };
    assert_eq!(with("x-maison-house", "abcdefgh"), Some("abcdefgh".into()));
    for wrong in ["../../etc", "abcdefg", "abcdefgh/..", "ABCDEFGH", ""] {
        assert_eq!(with("x-maison-house", wrong), None, "{wrong}");
    }
    assert_eq!(with("cookie", "maison_house=../secret"), None);
    assert_eq!(with("authorization", "Bearer dev_abcdefgh.xyz"), Some("abcdefgh".into()));
    assert_eq!(with("authorization", "Bearer dev_xyz"), None);
}
