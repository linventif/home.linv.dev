//! Écran d'accueil : tout ce qu'il faut voir d'un coup d'œil sur le téléphone.

use axum::{
    Json, Router,
    extract::{Query, State},
    routing::get,
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::{
    auth::CurrentUser,
    error::AppResult,
    routes::{calendar, cars, chat, inventory, issues, notes, shopping},
    state::AppState,
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/dashboard", get(dashboard))
        .route("/activity", get(activity))
        .route("/users", get(users))
}

#[derive(Serialize, FromRow)]
pub struct ActivityEntry {
    pub id: i64,
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    pub user_color: Option<String>,
    pub kind: String,
    pub summary: String,
    pub entity_id: Option<String>,
    pub created_at: DateTime<Utc>,
}

/// `include_auth`: with sign-ins, codes and settings, for admins only. The rest is what the living room shows.
pub async fn fetch_activity(s: &AppState, limit: i64, include_auth: bool) -> AppResult<Vec<ActivityEntry>> {
    Ok(sqlx::query_as(
        "SELECT a.id, a.user_id, u.name AS user_name, u.color AS user_color, a.kind, a.summary, a.entity_id, a.created_at
         FROM activity a LEFT JOIN users u ON u.id = a.user_id
         WHERE (?1 OR a.kind NOT IN ('auth', 'vault', 'admin')) ORDER BY a.id DESC LIMIT ?2",
    )
    .bind(include_auth)
    .bind(limit.clamp(1, 500))
    .fetch_all(&s.db)
    .await?)
}

#[derive(Deserialize)]
struct ActivityQuery {
    limit: Option<i64>,
}

/// Fil d'activité visible par l'utilisateur : l'entourage ne voit que les sections qui lui sont ouvertes.
async fn visible_activity(s: &AppState, u: &CurrentUser, limit: i64) -> AppResult<Vec<ActivityEntry>> {
    if u.group == "family" {
        return fetch_activity(s, limit, false).await;
    }
    let allowed = crate::perms::features_for(s, "extended").await?;
    Ok(fetch_activity(s, 500, false)
        .await?
        .into_iter()
        .filter(|a| crate::perms::feature_for_activity(&a.kind).is_some_and(|f| allowed.iter().any(|x| x == f)))
        .take(limit.max(0) as usize)
        .collect())
}

async fn activity(State(s): State<AppState>, u: CurrentUser, Query(q): Query<ActivityQuery>) -> AppResult<Json<Vec<ActivityEntry>>> {
    Ok(Json(visible_activity(&s, &u, q.limit.unwrap_or(50).min(200)).await?))
}

#[derive(Serialize, FromRow)]
pub struct Member {
    pub id: String,
    pub name: String,
    pub color: String,
    pub role: String,
    #[serde(rename = "group")]
    pub member_group: String,
    pub relation: Option<String>,
    pub avatar_at: Option<DateTime<Utc>>,
    pub face: Option<String>,
}

async fn users(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<Vec<Member>>> {
    Ok(Json(
        sqlx::query_as("SELECT id, name, color, role, member_group, relation, avatar_at, face FROM users WHERE disabled = 0 ORDER BY member_group DESC, name")
            .fetch_all(&s.db)
            .await?,
    ))
}

#[derive(Serialize)]
struct Dashboard {
    cars: Vec<cars::CarWithStatus>,
    /// Aujourd'hui + demain.
    events: Vec<calendar::Occurrence>,
    open_issues: Vec<issues::Issue>,
    pinned_notes: Vec<notes::Note>,
    /// Articles encore à acheter.
    shopping: Vec<String>,
    /// Inventaire : bientôt périmés et stocks bas.
    expiring: Vec<inventory::InvItem>,
    low_stock: Vec<inventory::InvItem>,
    activity: Vec<ActivityEntry>,
    chat: Option<chat::Summary>,
}

#[derive(Deserialize)]
struct DashboardQuery {
    /// Début de la journée locale du téléphone (sinon minuit dans le fuseau de la maison).
    day_start: Option<DateTime<Utc>>,
}

async fn dashboard(State(s): State<AppState>, u: CurrentUser, Query(q): Query<DashboardQuery>) -> AppResult<Json<Dashboard>> {
    crate::util::check_dates(&q.day_start)?;
    let day_start = q.day_start.unwrap_or_else(|| {
        let local = Utc::now().with_timezone(&s.config.timezone).date_naive().and_hms_opt(0, 0, 0).unwrap();
        local.and_local_timezone(s.config.timezone).earliest().map(|d| d.with_timezone(&Utc)).unwrap_or_else(Utc::now)
    });

    // Chaque bloc n'est rempli que si la section est accessible (groupe étendu).
    let features = crate::perms::features_for(&s, &u.group).await?;
    let can = |f: &str| features.iter().any(|x| x == f);

    let mut car_list = Vec::new();
    if can("cars") {
        let car_rows: Vec<cars::Car> = sqlx::query_as("SELECT * FROM cars WHERE archived = 0 ORDER BY name").fetch_all(&s.db).await?;
        for c in car_rows {
            car_list.push(cars::car_status(&s, c).await?);
        }
    }
    let events = if can("agenda") { calendar::occurrences(&s, Some(&u), day_start, day_start + Duration::days(2), None).await? } else { vec![] };
    let open_issues = if can("issues") { issues::fetch_open_issues(&s, &u.id).await? } else { vec![] };
    let pinned_notes =
        if can("notes") { notes::fetch_notes(&s, false).await?.into_iter().filter(|n| n.pinned).take(6).collect() } else { vec![] };
    let activity = visible_activity(&s, &u, 15).await?;
    let shopping = if can("shopping") {
        shopping::active_items(&s).await?.into_iter().filter(|i| !i.checked).map(|i| i.name).collect()
    } else {
        vec![]
    };
    let today = day_start.with_timezone(&s.config.timezone).date_naive();
    let (expiring, low_stock) = if can("inventory") { inventory::alerts(&s, today).await? } else { (vec![], vec![]) };

    let chat = if can("chat") { Some(chat::summary(&s.db, &u.id).await?) } else { None };

    Ok(Json(Dashboard { cars: car_list, events, open_issues, pinned_notes, shopping, expiring, low_stock, activity, chat }))
}
