use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Request, StatusCode, header},
};
use serde_json::{Value, json};
use tower::ServiceExt;
use webauthn_rs::prelude::WebauthnBuilder;

use super::{STATELESS_VERSION, tools::TOOLS};
use crate::{
    config::Config,
    crypto::Vault,
    mail::Mailer,
    push::Pusher,
    routes,
    state::{AppState, Db},
    util::{now, sha256_hex},
};

const LEA: &str = "hub_lea";
const GUEST: &str = "hub_guest";

struct House {
    app: Router,
    db: Db,
    folder: std::path::PathBuf,
}

impl Drop for House {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.folder);
    }
}

impl House {
    async fn new() -> Self {
        let folder = std::env::temp_dir().join(format!("maison-mcp-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&folder).unwrap();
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
            sqlx::query("INSERT INTO api_tokens (id, user_id, name, prefix, token_hash, created_at) VALUES (?1, ?1, 'assistant', 'hub_', ?2, ?3)")
                .bind(id)
                .bind(sha256_hex(token))
                .bind(now())
                .execute(&db)
                .await
                .unwrap();
        }
        let config = Config::from_env().unwrap();
        let webauthn = WebauthnBuilder::new(config.rp_id(), &config.public_url).unwrap().build().unwrap();
        let vault = Vault::load(None, &folder.join("vault.key")).unwrap();
        let pusher = Pusher::load(&folder.join("vapid.key"), config.public_url.as_str()).unwrap();
        let state = AppState::new(db.clone(), config, webauthn, Mailer::new(None).unwrap(), vault, pusher);
        Self { app: Router::new().nest("/api", routes::api_router()).with_state(state), db, folder }
    }

    async fn post(&self, token: Option<&str>, headers: &[(&str, &str)], body: String) -> (StatusCode, Value) {
        let mut request = Request::post("/api/mcp").header(header::CONTENT_TYPE, "application/json");
        if let Some(token) = token {
            request = request.header(header::AUTHORIZATION, format!("Bearer {token}"));
        }
        for (name, value) in headers {
            request = request.header(*name, *value);
        }
        let response = self.app.clone().oneshot(request.body(Body::from(body)).unwrap()).await.unwrap();
        let status = response.status();
        let bytes = to_bytes(response.into_body(), 1 << 22).await.unwrap();
        (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
    }

    async fn ask(&self, method: &str, params: Value) -> (StatusCode, Value) {
        self.post(Some(LEA), &[], json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }).to_string()).await
    }

    async fn use_tool_as(&self, token: &str, name: &str, arguments: Value) -> Result<Value, String> {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": name, "arguments": arguments } });
        let (status, answer) = self.post(Some(token), &[], body.to_string()).await;
        assert_eq!(status, StatusCode::OK, "{answer}");
        let text = answer["result"]["content"][0]["text"].as_str().unwrap_or_else(|| panic!("{answer}")).to_string();
        match answer["result"]["isError"].as_bool().unwrap() {
            true => Err(text),
            false => Ok(serde_json::from_str(&text).unwrap_or(Value::String(text))),
        }
    }

    async fn use_tool(&self, name: &str, arguments: Value) -> Result<Value, String> {
        self.use_tool_as(LEA, name, arguments).await
    }

    async fn ask_stateless(&self, headers: &[(&str, &str)], method: &str, params: Value) -> (StatusCode, Value) {
        let mut params = params;
        params["_meta"] = json!({
            "io.modelcontextprotocol/protocolVersion": STATELESS_VERSION,
            "io.modelcontextprotocol/clientCapabilities": {},
        });
        self.post(Some(LEA), headers, json!({ "jsonrpc": "2.0", "id": 7, "method": method, "params": params }).to_string()).await
    }
}

#[tokio::test]
async fn nobody_gets_in_without_a_token() {
    let house = House::new().await;
    let list = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }).to_string();
    assert_eq!(house.post(None, &[], list.clone()).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(house.post(Some("hub_wrong"), &[], list.clone()).await.0, StatusCode::UNAUTHORIZED);
    assert_eq!(house.post(None, &[("cookie", "hub_session=something")], list).await.0, StatusCode::UNAUTHORIZED);
}

#[tokio::test]
async fn assistants_that_shake_hands_first() {
    let house = House::new().await;
    let (_, hello) = house.ask("initialize", json!({ "protocolVersion": "2025-06-18", "capabilities": {} })).await;
    assert_eq!(hello["result"]["protocolVersion"], "2025-06-18");
    assert_eq!(hello["result"]["serverInfo"]["name"], "maison");
    let (_, newer) = house.ask("initialize", json!({ "protocolVersion": "2099-01-01" })).await;
    assert_eq!(newer["result"]["protocolVersion"], "2025-11-25");
    let ready = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" }).to_string();
    assert_eq!(house.post(Some(LEA), &[], ready).await, (StatusCode::ACCEPTED, Value::Null));
    assert_eq!(house.ask("ping", json!({})).await.1["result"], json!({}));
    let (status, unknown) = house.ask("resources/list", json!({})).await;
    assert_eq!((status, &unknown["error"]["code"]), (StatusCode::OK, &json!(-32601)));
}

#[tokio::test]
async fn assistants_that_say_everything_in_each_request() {
    let house = House::new().await;
    let version = ("mcp-protocol-version", STATELESS_VERSION);
    let (_, found) = house.ask_stateless(&[version, ("mcp-method", "server/discover")], "server/discover", json!({})).await;
    assert_eq!(found["result"]["supportedVersions"], json!([STATELESS_VERSION]));
    assert_eq!(found["result"]["resultType"], "complete");
    let headers = [version, ("mcp-method", "tools/call"), ("mcp-name", "list_shopping")];
    let (status, listed) = house.ask_stateless(&headers, "tools/call", json!({ "name": "list_shopping" })).await;
    assert_eq!((status, &listed["result"]["isError"]), (StatusCode::OK, &json!(false)));

    let (status, other_tool) = house.ask_stateless(&headers, "tools/call", json!({ "name": "send_message" })).await;
    assert_eq!((status, &other_tool["error"]["code"]), (StatusCode::BAD_REQUEST, &json!(-32020)));
    let (status, gone) = house.ask_stateless(&[version, ("mcp-method", "ping")], "ping", json!({})).await;
    assert_eq!((status, &gone["error"]["code"]), (StatusCode::NOT_FOUND, &json!(-32601)));
    let bare = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" }).to_string();
    let (status, incomplete) = house.post(Some(LEA), &[version], bare.clone()).await;
    assert_eq!((status, &incomplete["error"]["code"]), (StatusCode::BAD_REQUEST, &json!(-32602)));
    let (status, future) = house.post(Some(LEA), &[("mcp-protocol-version", "2099-01-01")], bare).await;
    assert_eq!((status, &future["error"]["code"]), (StatusCode::BAD_REQUEST, &json!(-32022)));
    assert_eq!(future["error"]["data"]["supported"][0], STATELESS_VERSION);
}

#[tokio::test]
async fn nonsense_is_refused_politely() {
    let house = House::new().await;
    for (body, code) in [("{", -32700), ("[]", -32600), (r#"{"jsonrpc":"2.0","id":1}"#, -32600)] {
        let (status, answer) = house.post(Some(LEA), &[], body.into()).await;
        assert_eq!((status, &answer["error"]["code"]), (StatusCode::BAD_REQUEST, &json!(code)), "{body}");
    }
    let (_, unknown) = house.ask("tools/call", json!({ "name": "burn_the_house" })).await;
    assert_eq!(unknown["error"]["code"], -32602);
}

#[tokio::test]
async fn an_assistant_does_the_shopping() {
    let house = House::new().await;
    house.use_tool("add_shopping_item", json!({ "name": "Milk", "quantity": "2" })).await.unwrap();
    let list = house.use_tool("list_shopping", json!({})).await.unwrap();
    let text = list.to_string();
    assert!(text.contains("Milk") && text.contains("lea"), "{text}");
    let id: String = sqlx::query_scalar("SELECT id FROM shopping_items").fetch_one(&house.db).await.unwrap();
    house.use_tool("check_shopping_item", json!({ "id": id, "checked": true })).await.unwrap();
    assert!(sqlx::query_scalar::<_, bool>("SELECT checked FROM shopping_items").fetch_one(&house.db).await.unwrap());
}

#[tokio::test]
async fn an_assistant_fills_the_agenda_and_the_chores() {
    let house = House::new().await;
    let event = json!({ "title": "Dentist", "start_at": "2026-05-01T18:00:00+02:00", "end_at": "2026-05-01T19:00:00+02:00" });
    house.use_tool("add_event", event).await.unwrap();
    let period = json!({ "from": "2026-05-01T00:00:00+02:00", "to": "2026-05-02T00:00:00+02:00" });
    assert_eq!(house.use_tool("list_events", period).await.unwrap()[0]["title"], "Dentist");

    let today = chrono::Utc::now().date_naive() - chrono::Duration::days(1);
    let chore = json!({ "title": "Bins", "frequency": "weekly", "interval": 1, "start_date": today.to_string() });
    house.use_tool("add_chore", chore).await.unwrap();
    let chores = house.use_tool("list_chores", json!({})).await.unwrap();
    let bins = &chores["chores"][0];
    house.use_tool("complete_chore", json!({ "id": bins["id"], "due_date": bins["next_due"] })).await.unwrap();
    let (done,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM chore_completions").fetch_one(&house.db).await.unwrap();
    assert_eq!(done, 1);
}

#[tokio::test]
async fn an_assistant_never_gets_more_rights_than_its_owner() {
    let house = House::new().await;
    assert!(house.use_tool("list_cars", json!({})).await.is_ok());
    assert!(house.use_tool_as(GUEST, "list_cars", json!({})).await.is_err());
    assert!(house.use_tool_as(GUEST, "list_shopping", json!({})).await.is_ok());
}

#[tokio::test]
async fn arguments_cannot_reach_another_page() {
    let house = House::new().await;
    for id in ["../vault", "1/../../account", "x?replace=true", "", "a b"] {
        let refused = house.use_tool("check_shopping_item", json!({ "id": id, "checked": true })).await.unwrap_err();
        assert!(refused.contains("\"id\" is not valid"), "{refused}");
    }
    let extra = house.use_tool("add_shopping_item", json!({ "name": "Milk", "added_by": "guest" })).await.unwrap_err();
    assert!(extra.contains("does not take"), "{extra}");
    let missing = house.use_tool("add_shopping_item", json!({})).await.unwrap_err();
    assert!(missing.contains("\"name\" is missing"), "{missing}");
}

#[tokio::test]
async fn every_tool_leads_to_a_real_page_away_from_secrets() {
    let house = House::new().await;
    for tool in TOOLS {
        assert!(["/vault", "/account", "/admin", "/push", "/auth"].iter().all(|closed| !tool.path.starts_with(closed)), "{}", tool.name);
        let path = format!("/api{}", tool.path.replace("{id}", "nothing"));
        let request = Request::builder().method(tool.method).uri(path).header(header::AUTHORIZATION, format!("Bearer {LEA}"));
        let response = house.app.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
        let (status, bytes) = (response.status(), to_bytes(response.into_body(), 1 << 22).await.unwrap());
        assert_ne!(status, StatusCode::METHOD_NOT_ALLOWED, "{}", tool.name);
        assert!(!String::from_utf8_lossy(&bytes).contains("Route d'API inconnue"), "{}", tool.name);
        for input in tool.inputs.iter().filter(|i| tool.path.contains(&format!("{{{}}}", i.name))) {
            assert!(input.required, "{}", tool.name);
        }
    }
}
