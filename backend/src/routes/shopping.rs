//! Liste de courses partagée : ajout rapide, rayon deviné d'après l'historique, articles cochés en magasin.

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{get, patch, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    state::AppState,
    util::{log_activity, new_id, now, opt, required},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/shopping", get(list).post(add))
        .route("/shopping/suggestions", get(suggestions))
        .route("/shopping/clear", post(clear))
        .route("/shopping/{id}", patch(update).delete(remove))
}

pub const CATEGORIES: &[&str] =
    &["produce", "fresh", "meat", "bakery", "grocery", "frozen", "drinks", "hygiene", "household", "baby", "pets", "other"];

#[derive(Serialize, FromRow)]
pub struct Item {
    pub id: String,
    pub name: String,
    pub quantity: Option<String>,
    pub category: String,
    pub note: Option<String>,
    pub added_by: Option<String>,
    pub added_by_name: Option<String>,
    pub added_by_color: Option<String>,
    pub checked: bool,
    pub checked_by_name: Option<String>,
    pub checked_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
}

macro_rules! item_select {
    () => {
        "SELECT i.id, i.name, i.quantity, i.category, i.note, i.added_by, a.name AS added_by_name, a.color AS added_by_color,
           i.checked, c.name AS checked_by_name, i.checked_at, i.created_at
         FROM shopping_items i LEFT JOIN users a ON a.id = i.added_by LEFT JOIN users c ON c.id = i.checked_by"
    };
}

/// Articles de la liste en cours (à acheter + déjà dans le panier).
pub async fn active_items(s: &AppState) -> AppResult<Vec<Item>> {
    Ok(sqlx::query_as(concat!(item_select!(), " WHERE i.cleared = 0 ORDER BY i.checked, i.category, i.name COLLATE NOCASE"))
        .fetch_all(&s.db)
        .await?)
}

async fn list(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<Vec<Item>>> {
    Ok(Json(active_items(&s).await?))
}

async fn fetch(s: &AppState, id: &str) -> AppResult<Item> {
    sqlx::query_as(concat!(item_select!(), " WHERE i.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Article introuvable"))
}

#[derive(Serialize, FromRow)]
struct Suggestion {
    name: String,
    category: String,
    count: i64,
}

/// Articles achetés le plus souvent, qui ne sont pas déjà sur la liste.
async fn suggestions(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<Vec<Suggestion>>> {
    Ok(Json(
        sqlx::query_as(
            "SELECT h.name, h.category, COUNT(*) AS count FROM shopping_items h
             WHERE h.cleared = 1
               AND NOT EXISTS (SELECT 1 FROM shopping_items a WHERE a.cleared = 0 AND a.name = h.name COLLATE NOCASE)
             GROUP BY h.name COLLATE NOCASE ORDER BY count DESC, MAX(h.created_at) DESC LIMIT 40",
        )
        .fetch_all(&s.db)
        .await?,
    ))
}

#[derive(Deserialize)]
struct ItemInput {
    name: Option<String>,
    quantity: Option<String>,
    category: Option<String>,
    note: Option<String>,
    checked: Option<bool>,
}

fn check_category(c: &str) -> AppResult<()> {
    crate::ensure!(CATEGORIES.contains(&c), "Rayon inconnu");
    Ok(())
}

#[derive(Serialize)]
struct Added {
    #[serde(flatten)]
    item: Item,
    /// L'article était déjà sur la liste (non acheté) : rien n'a été ajouté.
    duplicate: bool,
}

async fn add(State(s): State<AppState>, u: CurrentUser, Json(b): Json<ItemInput>) -> AppResult<Json<Added>> {
    let name = required(b.name.as_deref().unwrap_or(""), "article", 80)?;
    let quantity = opt(b.quantity).map(|q| q.chars().take(30).collect::<String>());

    let existing: Option<(String,)> =
        sqlx::query_as("SELECT id FROM shopping_items WHERE cleared = 0 AND checked = 0 AND name = ? COLLATE NOCASE")
            .bind(&name)
            .fetch_optional(&s.db)
            .await?;
    if let Some((id,)) = existing {
        if quantity.is_some() {
            sqlx::query("UPDATE shopping_items SET quantity = ? WHERE id = ?").bind(&quantity).bind(&id).execute(&s.db).await?;
        }
        return Ok(Json(Added { item: fetch(&s, &id).await?, duplicate: true }));
    }

    // Sans rayon précisé : celui utilisé la dernière fois pour cet article.
    let category = match b.category {
        Some(c) => c,
        None => sqlx::query_as::<_, (String,)>(
            "SELECT category FROM shopping_items WHERE name = ? COLLATE NOCASE ORDER BY created_at DESC LIMIT 1",
        )
        .bind(&name)
        .fetch_optional(&s.db)
        .await?
        .map(|(c,)| c)
        .unwrap_or_else(|| "other".into()),
    };
    check_category(&category)?;

    let id = new_id();
    sqlx::query(
        "INSERT INTO shopping_items (id, name, quantity, category, note, added_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(&quantity)
    .bind(&category)
    .bind(opt(b.note))
    .bind(&u.id)
    .bind(now())
    .execute(&s.db)
    .await?;
    Ok(Json(Added { item: fetch(&s, &id).await?, duplicate: false }))
}

async fn update(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<ItemInput>,
) -> AppResult<Json<Item>> {
    let it = fetch(&s, &id).await?;
    let name = match b.name {
        Some(n) => required(&n, "article", 80)?,
        None => it.name,
    };
    let category = b.category.unwrap_or(it.category);
    check_category(&category)?;
    let checked = b.checked.unwrap_or(it.checked);
    let toggled = checked != it.checked;
    sqlx::query(
        "UPDATE shopping_items SET name = ?, quantity = ?, category = ?, note = ?, checked = ?,
           checked_by = CASE WHEN ? THEN (CASE WHEN ? THEN ? ELSE NULL END) ELSE checked_by END,
           checked_at = CASE WHEN ? THEN (CASE WHEN ? THEN ? ELSE NULL END) ELSE checked_at END
         WHERE id = ?",
    )
    .bind(name)
    .bind(if b.quantity.is_some() { opt(b.quantity) } else { it.quantity })
    .bind(category)
    .bind(if b.note.is_some() { opt(b.note) } else { it.note })
    .bind(checked)
    .bind(toggled)
    .bind(checked)
    .bind(&u.id)
    .bind(toggled)
    .bind(checked)
    .bind(now())
    .bind(&id)
    .execute(&s.db)
    .await?;
    Ok(Json(fetch(&s, &id).await?))
}

async fn remove(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    // Supprimé de la liste en cours : on ne garde pas un article ajouté par erreur dans l'historique.
    sqlx::query("DELETE FROM shopping_items WHERE id = ? AND cleared = 0").bind(id).execute(&s.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Fin des courses : les articles cochés quittent la liste (gardés pour l'historique).
async fn clear(State(s): State<AppState>, u: CurrentUser) -> AppResult<Json<serde_json::Value>> {
    let r = sqlx::query("UPDATE shopping_items SET cleared = 1 WHERE cleared = 0 AND checked = 1").execute(&s.db).await?;
    let n = r.rows_affected();
    if n > 0 {
        let label = if n > 1 { "articles" } else { "article" };
        log_activity(&s.db, Some(&u.id), "shopping", &format!("a fait les courses ({n} {label}) 🛒"), None).await;
    }
    Ok(Json(serde_json::json!({ "cleared": n })))
}
