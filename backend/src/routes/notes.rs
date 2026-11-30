//! Notes communes : notes libres et listes à cocher (courses, à faire…), modifiables par tous.

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::get,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    state::AppState,
    util::{log_activity, new_id, now, required, valid_color},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/notes", get(list_notes).post(create_note))
        .route("/notes/{id}", get(get_note).patch(update_note).delete(delete_note))
}

#[derive(Serialize, Deserialize, Clone)]
pub struct ChecklistItem {
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub done: bool,
}

#[derive(FromRow)]
struct NoteRow {
    id: String,
    title: String,
    content: String,
    kind: String,
    items: String,
    color: Option<String>,
    pinned: bool,
    archived: bool,
    created_by_name: Option<String>,
    updated_by_name: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct Note {
    pub id: String,
    pub title: String,
    pub content: String,
    pub kind: String,
    pub items: Vec<ChecklistItem>,
    pub color: Option<String>,
    pub pinned: bool,
    pub archived: bool,
    pub created_by_name: Option<String>,
    pub updated_by_name: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

impl From<NoteRow> for Note {
    fn from(r: NoteRow) -> Self {
        Note {
            items: serde_json::from_str(&r.items).unwrap_or_default(),
            id: r.id,
            title: r.title,
            content: r.content,
            kind: r.kind,
            color: r.color,
            pinned: r.pinned,
            archived: r.archived,
            created_by_name: r.created_by_name,
            updated_by_name: r.updated_by_name,
            created_at: r.created_at,
            updated_at: r.updated_at,
        }
    }
}

macro_rules! note_select {
    () => {
        "SELECT n.id, n.title, n.content, n.kind, n.items, n.color, n.pinned, n.archived,
    cu.name AS created_by_name, uu.name AS updated_by_name, n.created_at, n.updated_at
    FROM notes n LEFT JOIN users cu ON cu.id = n.created_by LEFT JOIN users uu ON uu.id = n.updated_by"
    };
}

#[derive(Deserialize)]
struct ListQuery {
    #[serde(default)]
    archived: bool,
}

pub async fn fetch_notes(s: &AppState, archived: bool) -> AppResult<Vec<Note>> {
    let rows: Vec<NoteRow> =
        sqlx::query_as(concat!(note_select!(), " WHERE n.archived = ? ORDER BY n.pinned DESC, n.updated_at DESC"))
            .bind(archived)
            .fetch_all(&s.db)
            .await?;
    Ok(rows.into_iter().map(Note::from).collect())
}

async fn list_notes(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<ListQuery>) -> AppResult<Json<Vec<Note>>> {
    Ok(Json(fetch_notes(&s, q.archived).await?))
}

async fn fetch_note(s: &AppState, id: &str) -> AppResult<Note> {
    let row: NoteRow = sqlx::query_as(concat!(note_select!(), " WHERE n.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Note introuvable"))?;
    Ok(row.into())
}

async fn get_note(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Note>> {
    Ok(Json(fetch_note(&s, &id).await?))
}

#[derive(Deserialize)]
struct NoteInput {
    title: Option<String>,
    content: Option<String>,
    kind: Option<String>,
    items: Option<Vec<ChecklistItem>>,
    color: Option<String>,
    pinned: Option<bool>,
    archived: Option<bool>,
}

fn clean_items(items: Vec<ChecklistItem>) -> AppResult<String> {
    crate::ensure!(items.len() <= 500, "Trop d'éléments dans la liste");
    let items: Vec<ChecklistItem> = items
        .into_iter()
        .filter(|i| !i.text.trim().is_empty())
        .map(|i| ChecklistItem {
            id: if i.id.is_empty() { new_id() } else { i.id.chars().take(64).collect() },
            text: i.text.trim().chars().take(300).collect(),
            done: i.done,
        })
        .collect();
    serde_json::to_string(&items).map_err(AppError::internal)
}

fn check_color(c: &Option<String>) -> AppResult<()> {
    if let Some(c) = c {
        crate::ensure!(c.is_empty() || valid_color(c), "Couleur invalide");
    }
    Ok(())
}

async fn create_note(State(s): State<AppState>, u: CurrentUser, Json(b): Json<NoteInput>) -> AppResult<Json<Note>> {
    let title = required(b.title.as_deref().unwrap_or(""), "titre", 120)?;
    let kind = b.kind.unwrap_or_else(|| "note".into());
    crate::ensure!(kind == "note" || kind == "checklist", "Type de note inconnu");
    let content = b.content.unwrap_or_default();
    crate::ensure!(content.len() <= 50_000, "Note trop longue");
    check_color(&b.color)?;
    let id = new_id();
    sqlx::query(
        "INSERT INTO notes (id, title, content, kind, items, color, pinned, created_by, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&title)
    .bind(content)
    .bind(&kind)
    .bind(clean_items(b.items.unwrap_or_default())?)
    .bind(b.color.filter(|c| !c.is_empty()))
    .bind(b.pinned.unwrap_or(false))
    .bind(&u.id)
    .bind(&u.id)
    .bind(now())
    .bind(now())
    .execute(&s.db)
    .await?;
    log_activity(&s.db, Some(&u.id), "note", &format!("a créé la note « {title} »"), Some(&id)).await;
    Ok(Json(fetch_note(&s, &id).await?))
}

async fn update_note(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<NoteInput>,
) -> AppResult<Json<Note>> {
    let n = fetch_note(&s, &id).await?;
    let title = match b.title {
        Some(t) => required(&t, "titre", 120)?,
        None => n.title,
    };
    let content = b.content.unwrap_or(n.content);
    crate::ensure!(content.len() <= 50_000, "Note trop longue");
    let kind = b.kind.unwrap_or(n.kind);
    crate::ensure!(kind == "note" || kind == "checklist", "Type de note inconnu");
    check_color(&b.color)?;
    let items = match b.items {
        Some(i) => clean_items(i)?,
        None => serde_json::to_string(&n.items).map_err(AppError::internal)?,
    };
    sqlx::query(
        "UPDATE notes SET title = ?, content = ?, kind = ?, items = ?, color = ?, pinned = ?, archived = ?,
           updated_by = ?, updated_at = ? WHERE id = ?",
    )
    .bind(title)
    .bind(content)
    .bind(kind)
    .bind(items)
    .bind(match b.color {
        Some(c) if c.is_empty() => None,
        Some(c) => Some(c),
        None => n.color,
    })
    .bind(b.pinned.unwrap_or(n.pinned))
    .bind(b.archived.unwrap_or(n.archived))
    .bind(&u.id)
    .bind(now())
    .bind(&id)
    .execute(&s.db)
    .await?;
    Ok(Json(fetch_note(&s, &id).await?))
}

async fn delete_note(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let n = fetch_note(&s, &id).await?;
    sqlx::query("DELETE FROM notes WHERE id = ?").bind(&id).execute(&s.db).await?;
    log_activity(&s.db, Some(&u.id), "note", &format!("a supprimé la note « {} »", n.title), None).await;
    Ok(StatusCode::NO_CONTENT)
}
