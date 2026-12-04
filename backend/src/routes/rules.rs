//! Règles partagées de la maison, lisibles sans passer par un formulaire.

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
    state::{AppState, Db},
    util::{log_activity, new_id, now, required},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/rules", get(list_rules).post(create_rule))
        .route("/rules/{id}", get(get_rule).patch(update_rule).delete(delete_rule))
}

const CATEGORIES: &[&str] = &["house", "cars", "animals", "other"];

#[derive(Serialize, FromRow)]
struct HouseRule {
    id: String,
    title: String,
    body: String,
    category: String,
    created_by_name: Option<String>,
    updated_by_name: Option<String>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

macro_rules! rule_select {
    () => {
        "SELECT r.id, r.title, r.body, r.category, cu.name AS created_by_name, uu.name AS updated_by_name,
                r.created_at, r.updated_at
         FROM house_rules r LEFT JOIN users cu ON cu.id = r.created_by LEFT JOIN users uu ON uu.id = r.updated_by"
    };
}

#[derive(Deserialize)]
struct RulesQuery {
    category: Option<String>,
}

async fn list_rules(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<RulesQuery>) -> AppResult<Json<Vec<HouseRule>>> {
    if let Some(category) = &q.category {
        crate::ensure!(CATEGORIES.contains(&category.as_str()), "Catégorie de règle invalide");
    }
    Ok(Json(sqlx::query_as(concat!(rule_select!(), " WHERE (?1 IS NULL OR r.category = ?1) ORDER BY r.category, r.title, r.id"))
        .bind(q.category).fetch_all(&s.db).await?))
}

async fn fetch_rule(db: &Db, id: &str) -> AppResult<HouseRule> {
    sqlx::query_as(concat!(rule_select!(), " WHERE r.id = ?"))
        .bind(id).fetch_optional(db).await?.ok_or_else(|| AppError::not_found("Règle introuvable"))
}

async fn get_rule(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<HouseRule>> {
    Ok(Json(fetch_rule(&s.db, &id).await?))
}

#[derive(Deserialize, Default)]
struct RuleInput {
    title: Option<String>,
    body: Option<String>,
    category: Option<String>,
}

fn validate(title: &str, body: &str, category: &str) -> AppResult<String> {
    let title = required(title, "titre", 100)?;
    crate::ensure!(body.chars().count() <= 4000, "Les précisions sont trop longues (4 000 caractères maximum)");
    crate::ensure!(CATEGORIES.contains(&category), "Catégorie de règle invalide");
    Ok(title)
}

async fn save_rule(db: &Db, user_id: &str, id: Option<&str>, b: RuleInput) -> AppResult<HouseRule> {
    let old = match id { Some(id) => Some(fetch_rule(db, id).await?), None => None };
    let title = b.title.as_deref().or_else(|| old.as_ref().map(|rule| rule.title.as_str())).unwrap_or("");
    let body = b.body.as_deref().or_else(|| old.as_ref().map(|rule| rule.body.as_str())).unwrap_or("").trim();
    let category = b.category.as_deref().or_else(|| old.as_ref().map(|rule| rule.category.as_str())).unwrap_or("house");
    let title = validate(title, body, category)?;
    let at = now();
    let id = id.map(str::to_string).unwrap_or_else(new_id);
    if old.is_some() {
        sqlx::query("UPDATE house_rules SET title = ?, body = ?, category = ?, updated_by = ?, updated_at = ? WHERE id = ?")
            .bind(title).bind(body).bind(category).bind(user_id).bind(at).bind(&id).execute(db).await?;
    } else {
        sqlx::query("INSERT INTO house_rules (id, title, body, category, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&id).bind(title).bind(body).bind(category).bind(user_id).bind(user_id).bind(at).bind(at).execute(db).await?;
    }
    fetch_rule(db, &id).await
}

async fn create_rule(State(s): State<AppState>, u: CurrentUser, Json(b): Json<RuleInput>) -> AppResult<Json<HouseRule>> {
    let rule = save_rule(&s.db, &u.id, None, b).await?;
    log_activity(&s.db, Some(&u.id), "rule", &format!("a ajouté la règle « {} »", rule.title), Some(&rule.id)).await;
    Ok(Json(rule))
}

async fn update_rule(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Json(b): Json<RuleInput>) -> AppResult<Json<HouseRule>> {
    let rule = save_rule(&s.db, &u.id, Some(&id), b).await?;
    log_activity(&s.db, Some(&u.id), "rule", &format!("a modifié la règle « {} »", rule.title), Some(&rule.id)).await;
    Ok(Json(rule))
}

async fn delete_rule(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let rule = fetch_rule(&s.db, &id).await?;
    sqlx::query("DELETE FROM house_rules WHERE id = ?").bind(&id).execute(&s.db).await?;
    log_activity(&s.db, Some(&u.id), "rule", &format!("a supprimé la règle « {} »", rule.title), None).await;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn parking_rule_is_seeded_once_and_rules_can_be_managed_without_losing_omitted_fields() {
        let db = sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        let seeded = fetch_rule(&db, "parking-reverse").await.unwrap();
        assert_eq!(seeded.body, "Se garer systématiquement en marche arrière.");
        assert_eq!(seeded.category, "cars");
        sqlx::query("INSERT INTO users (id, username, name, calendar_token, created_at) VALUES ('member', 'member', 'Membre', 'member', ?)")
            .bind(now()).execute(&db).await.unwrap();
        let added = save_rule(&db, "member", None, RuleInput { title: Some("  Animaux  ".into()), body: Some("Fermer le portail.".into()), category: Some("animals".into()) }).await.unwrap();
        assert_eq!(added.title, "Animaux");
        assert_eq!(added.created_by_name.as_deref(), Some("Membre"));
        let edited = save_rule(&db, "member", Some(&added.id), RuleInput { title: Some("Portail".into()), ..RuleInput::default() }).await.unwrap();
        assert_eq!(edited.body, added.body);
        assert_eq!(edited.category, "animals");
        assert!(save_rule(&db, "member", Some(&added.id), RuleInput { category: Some("invalid".into()), ..RuleInput::default() }).await.is_err());
        assert_eq!(fetch_rule(&db, &added.id).await.unwrap().title, "Portail");
    }
}
