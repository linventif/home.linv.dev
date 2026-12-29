//! Inventaire de la maison : ce qu'on a déjà, où c'est rangé, quand ça périme, quand il en reste peu.

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, patch, post},
};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    routes::shopping,
    state::AppState,
    util::{new_id, now, opt, required},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/inventory", get(list).post(create))
        .route("/inventory/{id}", patch(update).delete(remove))
        .route("/inventory/{id}/to-shopping", post(to_shopping))
}

pub const LOCATIONS: &[&str] = &["fridge", "freezer", "pantry", "cellar", "bathroom", "cleaning", "garage", "other"];

#[derive(Serialize, FromRow)]
pub struct InvItem {
    pub id: String,
    pub name: String,
    pub quantity: f64,
    pub unit: Option<String>,
    pub location: String,
    pub category: String,
    pub expires_on: Option<NaiveDate>,
    pub min_quantity: Option<f64>,
    pub note: Option<String>,
    pub updated_by_name: Option<String>,
    pub updated_at: DateTime<Utc>,
}

macro_rules! inv_select {
    () => {
        "SELECT i.id, i.name, i.quantity, i.unit, i.location, i.category, i.expires_on, i.min_quantity, i.note,
           u.name AS updated_by_name, i.updated_at
         FROM inventory_items i LEFT JOIN users u ON u.id = i.updated_by"
    };
}

#[derive(Deserialize)]
struct ListQuery {
    location: Option<String>,
}

async fn list(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<ListQuery>) -> AppResult<Json<Vec<InvItem>>> {
    Ok(Json(
        sqlx::query_as(concat!(inv_select!(), " WHERE (?1 IS NULL OR i.location = ?1) ORDER BY i.location, i.name COLLATE NOCASE"))
            .bind(q.location)
            .fetch_all(&s.db)
            .await?,
    ))
}

async fn fetch(s: &AppState, id: &str) -> AppResult<InvItem> {
    sqlx::query_as(concat!(inv_select!(), " WHERE i.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Article introuvable"))
}

/// Pour l'accueil : bientôt périmés (≤ 3 jours ou dépassés) et stocks bas.
pub async fn alerts(s: &AppState, today: NaiveDate) -> AppResult<(Vec<InvItem>, Vec<InvItem>)> {
    let expiring = sqlx::query_as(concat!(
        inv_select!(),
        " WHERE i.expires_on IS NOT NULL AND i.expires_on <= ? AND i.quantity > 0 ORDER BY i.expires_on LIMIT 20"
    ))
    .bind(today + Duration::days(3))
    .fetch_all(&s.db)
    .await?;
    let low = sqlx::query_as(concat!(
        inv_select!(),
        " WHERE i.min_quantity IS NOT NULL AND i.quantity <= i.min_quantity ORDER BY i.name COLLATE NOCASE LIMIT 20"
    ))
    .fetch_all(&s.db)
    .await?;
    Ok((expiring, low))
}

#[derive(Deserialize)]
struct ItemInput {
    name: Option<String>,
    quantity: Option<f64>,
    unit: Option<String>,
    location: Option<String>,
    category: Option<String>,
    /// `""` pour retirer la date.
    expires_on: Option<String>,
    /// Négatif ou absent : pas de seuil.
    min_quantity: Option<f64>,
    note: Option<String>,
    /// Ajustement relatif (ex. -1 quand on en utilise un), appliqué après `quantity`.
    adjust: Option<f64>,
}

fn check(location: &str, category: &str, quantity: f64) -> AppResult<()> {
    crate::ensure!(LOCATIONS.contains(&location), "Emplacement inconnu");
    crate::ensure!(shopping::CATEGORIES.contains(&category), "Rayon inconnu");
    crate::ensure!(quantity.is_finite() && (0.0..=100_000.0).contains(&quantity), "Quantité invalide");
    Ok(())
}

fn parse_date(v: &str) -> AppResult<Option<NaiveDate>> {
    if v.trim().is_empty() {
        return Ok(None);
    }
    let date = NaiveDate::parse_from_str(v.trim(), "%Y-%m-%d").map_err(|_| AppError::bad_request("Date de péremption invalide"))?;
    crate::util::check_dates([&date])?;
    Ok(Some(date))
}

#[derive(Serialize)]
struct Created {
    #[serde(flatten)]
    item: InvItem,
    /// L'article existait déjà au même endroit : sa quantité a été augmentée.
    merged: bool,
}

async fn create(State(s): State<AppState>, u: CurrentUser, Json(b): Json<ItemInput>) -> AppResult<Json<Created>> {
    let name = required(b.name.as_deref().unwrap_or(""), "article", 80)?;
    let location = b.location.unwrap_or_else(|| "pantry".into());
    let category = b.category.unwrap_or_else(|| "other".into());
    let quantity = b.quantity.unwrap_or(1.0);
    check(&location, &category, quantity)?;
    let expires = parse_date(b.expires_on.as_deref().unwrap_or(""))?;

    // Même article au même endroit : on additionne plutôt que de dupliquer.
    let existing: Option<(String,)> =
        sqlx::query_as("SELECT id FROM inventory_items WHERE name = ? COLLATE NOCASE AND location = ?")
            .bind(&name)
            .bind(&location)
            .fetch_optional(&s.db)
            .await?;
    if let Some((id,)) = existing {
        sqlx::query(
            "UPDATE inventory_items SET quantity = quantity + ?, expires_on = COALESCE(?, expires_on), updated_by = ?, updated_at = ? WHERE id = ?",
        )
        .bind(quantity)
        .bind(expires)
        .bind(&u.id)
        .bind(now())
        .bind(&id)
        .execute(&s.db)
        .await?;
        return Ok(Json(Created { item: fetch(&s, &id).await?, merged: true }));
    }

    let id = new_id();
    sqlx::query(
        "INSERT INTO inventory_items (id, name, quantity, unit, location, category, expires_on, min_quantity, note, updated_by,
           created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(quantity)
    .bind(opt(b.unit))
    .bind(&location)
    .bind(&category)
    .bind(expires)
    .bind(b.min_quantity.filter(|m| *m >= 0.0))
    .bind(opt(b.note))
    .bind(&u.id)
    .bind(now())
    .bind(now())
    .execute(&s.db)
    .await?;
    Ok(Json(Created { item: fetch(&s, &id).await?, merged: false }))
}

async fn update(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Json(b): Json<ItemInput>) -> AppResult<Json<InvItem>> {
    let it = fetch(&s, &id).await?;
    let name = match b.name {
        Some(n) => required(&n, "article", 80)?,
        None => it.name,
    };
    let location = b.location.unwrap_or(it.location);
    let category = b.category.unwrap_or(it.category);
    let quantity = (b.quantity.unwrap_or(it.quantity) + b.adjust.unwrap_or(0.0)).max(0.0);
    check(&location, &category, quantity)?;
    let expires = match b.expires_on {
        Some(v) => parse_date(&v)?,
        None => it.expires_on,
    };
    let min_quantity = match b.min_quantity {
        Some(m) if m < 0.0 => None,
        Some(m) => Some(m),
        None => it.min_quantity,
    };
    sqlx::query(
        "UPDATE inventory_items SET name = ?, quantity = ?, unit = ?, location = ?, category = ?, expires_on = ?, min_quantity = ?,
           note = ?, updated_by = ?, updated_at = ? WHERE id = ?",
    )
    .bind(name)
    .bind(quantity)
    .bind(if b.unit.is_some() { opt(b.unit) } else { it.unit })
    .bind(location)
    .bind(category)
    .bind(expires)
    .bind(min_quantity)
    .bind(if b.note.is_some() { opt(b.note) } else { it.note })
    .bind(&u.id)
    .bind(now())
    .bind(&id)
    .execute(&s.db)
    .await?;
    Ok(Json(fetch(&s, &id).await?))
}

async fn remove(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    sqlx::query("DELETE FROM inventory_items WHERE id = ?").bind(id).execute(&s.db).await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn to_shopping(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<serde_json::Value>> {
    let it = fetch(&s, &id).await?;
    let (item, duplicate) = shopping::add_item(&s, &u.id, &it.name, None, Some(it.category), None).await?;
    Ok(Json(serde_json::json!({ "name": item.name, "duplicate": duplicate })))
}

/// Emplacement par défaut selon le rayon d'achat.
fn default_location(category: &str) -> &'static str {
    match category {
        "fresh" | "meat" => "fridge",
        "frozen" => "freezer",
        "hygiene" | "baby" => "bathroom",
        "household" => "cleaning",
        "drinks" => "cellar",
        _ => "pantry",
    }
}

/// Quantité numérique d'une saisie de courses (« 2 », « 500g » → 500, « 1,5 L » → 1.5) ; 1 par défaut.
fn parse_qty(q: Option<&str>) -> (f64, Option<String>) {
    let Some(q) = q.map(|q| q.trim().trim_start_matches(['x', 'X']).trim()).filter(|q| !q.is_empty()) else {
        return (1.0, None);
    };
    let num: String = q.chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',').collect();
    let unit = q[num.len()..].trim().trim_start_matches(['x', 'X']).trim().to_string();
    let value = num.replace(',', ".").parse::<f64>().ok().filter(|v| *v > 0.0).unwrap_or(1.0);
    (value, (!unit.is_empty()).then_some(unit))
}

/// Range un article acheté : augmente le stock existant (même nom, n'importe où) ou le crée.
pub async fn stock_from_shopping(s: &AppState, user_id: &str, name: &str, quantity: Option<&str>, category: &str) -> AppResult<()> {
    let (qty, unit) = parse_qty(quantity);
    let existing: Option<(String,)> = sqlx::query_as("SELECT id FROM inventory_items WHERE name = ? COLLATE NOCASE ORDER BY updated_at DESC LIMIT 1")
        .bind(name)
        .fetch_optional(&s.db)
        .await?;
    match existing {
        Some((id,)) => {
            sqlx::query("UPDATE inventory_items SET quantity = quantity + ?, updated_by = ?, updated_at = ? WHERE id = ?")
                .bind(qty)
                .bind(user_id)
                .bind(now())
                .bind(id)
                .execute(&s.db)
                .await?;
        }
        None => {
            let category = if shopping::CATEGORIES.contains(&category) { category } else { "other" };
            sqlx::query(
                "INSERT INTO inventory_items (id, name, quantity, unit, location, category, updated_by, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(new_id())
            .bind(name)
            .bind(qty)
            .bind(unit)
            .bind(default_location(category))
            .bind(category)
            .bind(user_id)
            .bind(now())
            .bind(now())
            .execute(&s.db)
            .await?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::parse_qty;

    #[test]
    fn quantities() {
        assert_eq!(parse_qty(None), (1.0, None));
        assert_eq!(parse_qty(Some("2")), (2.0, None));
        assert_eq!(parse_qty(Some("500g")), (500.0, Some("g".into())));
        assert_eq!(parse_qty(Some("1,5 L")), (1.5, Some("L".into())));
        assert_eq!(parse_qty(Some("x3")), (3.0, None));
        assert_eq!(parse_qty(Some("paquet")), (1.0, Some("paquet".into())));
    }
}
