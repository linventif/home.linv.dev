//! The living room: one conversation shared by the whole house.

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{delete, get, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    push::{self, Payload},
    state::{AppState, Db},
    util::{now, required},
};

const PAGE: i64 = 60;
const MAX_CHARS: usize = 2_000;

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/chat", get(list).post(send))
        .route("/chat/read", post(read))
        .route("/chat/{id}", delete(remove))
}

#[derive(Serialize, FromRow)]
pub struct Message {
    pub id: i64,
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    pub user_color: Option<String>,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

macro_rules! message_select {
    () => {
        "SELECT m.id, m.user_id, u.name AS user_name, u.color AS user_color, m.body, m.created_at
         FROM messages m LEFT JOIN users u ON u.id = m.user_id"
    };
}

#[derive(Serialize)]
struct Page {
    /// Oldest first.
    messages: Vec<Message>,
    /// Older messages are available.
    more: bool,
}

#[derive(Deserialize)]
struct Before {
    before: Option<i64>,
}

async fn page(db: &Db, before: Option<i64>) -> AppResult<Page> {
    let mut messages: Vec<Message> = sqlx::query_as(concat!(message_select!(), " WHERE m.id < ? ORDER BY m.id DESC LIMIT ?"))
        .bind(before.unwrap_or(i64::MAX))
        .bind(PAGE + 1)
        .fetch_all(db)
        .await?;
    let more = messages.len() as i64 > PAGE;
    messages.truncate(PAGE as usize);
    messages.reverse();
    Ok(Page { messages, more })
}

async fn list(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<Before>) -> AppResult<Json<Page>> {
    Ok(Json(page(&s.db, q.before).await?))
}

/// What the home screen says about the conversation.
#[derive(Serialize)]
pub struct Summary {
    pub unread: i64,
    pub last: Option<Message>,
}

pub async fn summary(db: &Db, user_id: &str) -> AppResult<Summary> {
    // Someone who has just arrived does not have the whole past to catch up on.
    let unread = sqlx::query_scalar(
        "SELECT COUNT(*) FROM messages m, users me
         WHERE me.id = ?1 AND m.id > me.chat_read_id AND m.user_id IS NOT ?1 AND m.created_at >= me.created_at",
    )
    .bind(user_id)
    .fetch_one(db)
    .await?;
    let last = sqlx::query_as(concat!(message_select!(), " ORDER BY m.id DESC LIMIT 1")).fetch_optional(db).await?;
    Ok(Summary { unread, last })
}

#[derive(Deserialize)]
struct Input {
    body: String,
}

async fn insert(db: &Db, user_id: &str, body: &str) -> AppResult<Message> {
    let id = sqlx::query("INSERT INTO messages (user_id, body, created_at) VALUES (?, ?, ?)")
        .bind(user_id)
        .bind(body)
        .bind(now())
        .execute(db)
        .await?
        .last_insert_rowid();
    Ok(sqlx::query_as(concat!(message_select!(), " WHERE m.id = ?")).bind(id).fetch_one(db).await?)
}

async fn send(State(s): State<AppState>, u: CurrentUser, Json(b): Json<Input>) -> AppResult<Json<Message>> {
    let body = required(&b.body, "Message", MAX_CHARS)?;
    let message = insert(&s.db, &u.id, &body).await?;
    // Whoever answers has seen the rest.
    mark_read(&s.db, &u.id, message.id).await?;
    let others: Vec<String> = sqlx::query_scalar("SELECT id FROM users WHERE disabled = 0 AND id != ?").bind(&u.id).fetch_all(&s.db).await?;
    let short: String = body.chars().take(180).collect();
    push::notify(
        &s,
        others,
        "chat",
        Payload { title: u.name.clone(), body: if short.len() < body.len() { format!("{short}…") } else { short }, url: "/chat".into(), tag: "chat".into() },
    );
    Ok(Json(message))
}

#[derive(Deserialize)]
struct ReadUpTo {
    id: i64,
}

async fn mark_read(db: &Db, user_id: &str, id: i64) -> AppResult<()> {
    // Never moves back: two devices may report in any order.
    sqlx::query("UPDATE users SET chat_read_id = MAX(chat_read_id, MIN(?1, (SELECT COALESCE(MAX(id), 0) FROM messages))) WHERE id = ?2")
        .bind(id)
        .bind(user_id)
        .execute(db)
        .await?;
    Ok(())
}

async fn read(State(s): State<AppState>, u: CurrentUser, Json(b): Json<ReadUpTo>) -> AppResult<StatusCode> {
    mark_read(&s.db, &u.id, b.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Your own messages, or any of them for an admin.
async fn delete_message(db: &Db, id: i64, user_id: &str, is_admin: bool) -> AppResult<()> {
    let done = sqlx::query("DELETE FROM messages WHERE id = ? AND (user_id = ? OR ?)").bind(id).bind(user_id).bind(is_admin).execute(db).await?;
    if done.rows_affected() == 0 {
        return Err(AppError::not_found("Message introuvable"));
    }
    Ok(())
}

async fn remove(State(s): State<AppState>, u: CurrentUser, Path(id): Path<i64>) -> AppResult<StatusCode> {
    delete_message(&s.db, id, &u.id, u.role == "admin").await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn database() -> Db {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        for id in ["ana", "bob"] {
            sqlx::query("INSERT INTO users (id, username, name, color, role, calendar_token, created_at) VALUES (?1, ?1, ?1, '#112233', 'member', ?1, '2020-01-01T00:00:00+00:00')")
                .bind(id)
                .execute(&db)
                .await
                .unwrap();
        }
        db
    }

    #[tokio::test]
    async fn unread_ignores_my_messages_and_never_goes_back() {
        let db = database().await;
        let first = insert(&db, "ana", "Coucou").await.unwrap();
        insert(&db, "ana", "On mange à 20 h").await.unwrap();
        assert_eq!(summary(&db, "ana").await.unwrap().unread, 0);
        let bob = summary(&db, "bob").await.unwrap();
        assert_eq!((bob.unread, bob.last.unwrap().body.as_str()), (2, "On mange à 20 h"));

        mark_read(&db, "bob", i64::MAX).await.unwrap();
        mark_read(&db, "bob", first.id).await.unwrap();
        assert_eq!(summary(&db, "bob").await.unwrap().unread, 0);
        // A read marker beyond the last message must not hide the next one.
        insert(&db, "ana", "À table !").await.unwrap();
        assert_eq!(summary(&db, "bob").await.unwrap().unread, 1);
    }

    #[tokio::test]
    async fn pages_go_back_without_gaps() {
        let db = database().await;
        for i in 0..(PAGE + 5) {
            insert(&db, "ana", &i.to_string()).await.unwrap();
        }
        let last = page(&db, None).await.unwrap();
        assert!(last.more && last.messages.len() as i64 == PAGE);
        let older = page(&db, Some(last.messages[0].id)).await.unwrap();
        assert!(!older.more);
        assert_eq!(older.messages.iter().map(|m| m.body.as_str()).collect::<Vec<_>>(), ["0", "1", "2", "3", "4"]);
    }

    #[tokio::test]
    async fn only_the_author_or_an_admin_deletes() {
        let db = database().await;
        let m = insert(&db, "ana", "Oups").await.unwrap();
        assert!(delete_message(&db, m.id, "bob", false).await.is_err());
        delete_message(&db, m.id, "ana", false).await.unwrap();
        let m = insert(&db, "ana", "Encore").await.unwrap();
        delete_message(&db, m.id, "bob", true).await.unwrap();
    }
}
