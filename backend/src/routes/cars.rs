//! Voitures partagées : qui a pris quelle voiture, quand elle revient, réservations.

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, post},
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;

use crate::{
    auth::{AdminUser, CurrentUser},
    error::{AppError, AppResult},
    state::AppState,
    push::{self, Payload},
    util::{log_activity, new_id, now, opt, required, valid_color},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/cars", get(list_cars).post(create_car))
        .route("/cars/{id}", get(get_car).patch(update_car).delete(delete_car))
        .route("/cars/{id}/trips", get(car_trips))
        .route("/cars/{id}/take", post(booking::take_car))
        .route("/cars/{id}/reserve", post(booking::reserve_car))
        .route("/cars/{id}/charge", post(charge_car))
        .route("/trips", get(list_trips))
        .route("/trips/{id}", get(get_trip).patch(booking::edit_trip))
        .route("/trips/{id}/start", post(booking::start_trip))
        .route("/trips/{id}/return", post(return_trip))
        .route("/trips/{id}/cancel", post(booking::cancel_trip))
        .route("/car-reasons", get(booking::list_reasons))
        .route("/car-reasons/{id}", axum::routing::patch(booking::update_reason))
        .route("/car-notifications", get(booking::list_notifications))
        .route("/car-notifications/{id}/read", post(booking::read_notification))
}

#[derive(Serialize, FromRow, Clone)]
pub struct Car {
    pub id: String,
    pub name: String,
    pub plate: Option<String>,
    pub color: String,
    pub seats: Option<i64>,
    pub mileage: Option<i64>,
    pub notes: Option<String>,
    pub is_electric: bool,
    pub archived: bool,
    pub created_at: DateTime<Utc>,
    #[sqlx(default)]
    pub photo_at: Option<DateTime<Utc>>,
    /// Drawing of the car, `None` to let the app pick one.
    #[sqlx(default)]
    pub shape: Option<String>,
    /// `charging` or `charged`, only while an electric car is parked.
    #[sqlx(default)]
    pub charge: Option<String>,
    #[sqlx(default)]
    pub charge_at: Option<DateTime<Utc>>,
}

#[derive(Serialize, FromRow, Clone)]
pub struct Trip {
    pub id: String,
    pub car_id: String,
    pub car_name: String,
    pub car_color: String,
    pub user_id: String,
    pub user_name: String,
    pub user_color: String,
    pub status: String,
    pub start_at: DateTime<Utc>,
    pub end_at: Option<DateTime<Utc>>,
    pub returned_at: Option<DateTime<Utc>>,
    pub destination: Option<String>,
    pub note: Option<String>,
    pub km_start: Option<i64>,
    pub km_end: Option<i64>,
    pub fuel_low: bool,
    pub charge_status: Option<String>,
    pub battery_percent: Option<i64>,
    pub fuel_full: Option<bool>,
    pub fuel_percent: Option<i64>,
    pub reason_id: Option<String>,
    pub reason: Option<String>,
    pub priority: String,
    pub public_transport_impossible: bool,
    pub cancellation_reason: Option<String>,
    pub superseded_by: Option<String>,
    pub created_at: DateTime<Utc>,
}

macro_rules! trip_select {
    () => {
        "SELECT t.id, t.car_id, c.name AS car_name, c.color AS car_color, t.user_id,
    u.name AS user_name, u.color AS user_color, t.status, t.start_at, t.end_at, t.returned_at,
    t.destination, t.note, t.km_start, t.km_end, t.fuel_low,
    t.charge_status, t.battery_percent, t.fuel_full, t.fuel_percent,
    t.reason_id, t.reason, t.priority, t.public_transport_impossible,
    t.cancellation_reason, t.superseded_by, t.created_at
    FROM car_trips t JOIN cars c ON c.id = t.car_id JOIN users u ON u.id = t.user_id"
    };
}

#[path = "car_booking.rs"]
mod booking;

#[derive(Serialize)]
pub struct CarWithStatus {
    #[serde(flatten)]
    pub car: Car,
    /// Trajet en cours (voiture sortie).
    pub current: Option<Trip>,
    /// Prochaines réservations.
    pub upcoming: Vec<Trip>,
    /// Dernier retour (pour savoir où/qui l'a utilisée en dernier, essence…).
    pub last: Option<Trip>,
}

async fn fetch_trip(s: &AppState, id: &str) -> AppResult<Trip> {
    sqlx::query_as(concat!(trip_select!(), " WHERE t.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Trajet introuvable"))
}

async fn get_trip(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<Trip>> {
    Ok(Json(fetch_trip(&s, &id).await?))
}

async fn fetch_car(s: &AppState, id: &str) -> AppResult<Car> {
    sqlx::query_as("SELECT * FROM cars WHERE id = ?")
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Voiture introuvable"))
}

pub async fn car_status(s: &AppState, car: Car) -> AppResult<CarWithStatus> {
    let current: Option<Trip> =
        sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.status = 'ongoing' ORDER BY t.start_at DESC LIMIT 1"))
            .bind(&car.id)
            .fetch_optional(&s.db)
            .await?;
    let upcoming: Vec<Trip> = sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.status = 'planned' AND COALESCE(t.end_at, t.start_at) >= ?
         ORDER BY t.start_at LIMIT 5"))
    .bind(&car.id)
    .bind(now())
    .fetch_all(&s.db)
    .await?;
    let last: Option<Trip> =
        sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? AND t.status = 'done' ORDER BY t.returned_at DESC LIMIT 1"))
            .bind(&car.id)
            .fetch_optional(&s.db)
            .await?;
    Ok(CarWithStatus { car, current, upcoming, last })
}

#[derive(Deserialize)]
struct ListQuery {
    #[serde(default)]
    archived: bool,
}

async fn list_cars(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<ListQuery>) -> AppResult<Json<Vec<CarWithStatus>>> {
    let cars: Vec<Car> = sqlx::query_as("SELECT * FROM cars WHERE archived = ? ORDER BY name")
        .bind(q.archived)
        .fetch_all(&s.db)
        .await?;
    let mut out = Vec::with_capacity(cars.len());
    for c in cars {
        out.push(car_status(&s, c).await?);
    }
    Ok(Json(out))
}

async fn get_car(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<CarWithStatus>> {
    let car = fetch_car(&s, &id).await?;
    Ok(Json(car_status(&s, car).await?))
}

#[derive(Deserialize)]
struct CarInput {
    name: Option<String>,
    plate: Option<String>,
    color: Option<String>,
    seats: Option<i64>,
    mileage: Option<i64>,
    notes: Option<String>,
    is_electric: Option<bool>,
    archived: Option<bool>,
    /// Empty to let the app pick one.
    shape: Option<String>,
}

fn shape(input: Option<String>, current: Option<String>) -> AppResult<Option<String>> {
    let Some(input) = input else { return Ok(current) };
    let shape = opt(Some(input));
    crate::ensure!(shape.as_deref().is_none_or(crate::perms::valid_slug), "Dessin inconnu");
    Ok(shape)
}

async fn create_car(State(s): State<AppState>, u: CurrentUser, Json(b): Json<CarInput>) -> AppResult<Json<Car>> {
    let name = required(b.name.as_deref().unwrap_or(""), "nom", 60)?;
    let color = b.color.unwrap_or_else(|| "#64748b".into());
    crate::ensure!(valid_color(&color), "Couleur invalide");
    let id = new_id();
    sqlx::query(
        "INSERT INTO cars (id, name, plate, color, seats, mileage, notes, is_electric, shape, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&name)
    .bind(opt(b.plate))
    .bind(&color)
    .bind(b.seats)
    .bind(b.mileage)
    .bind(opt(b.notes))
    .bind(b.is_electric.unwrap_or(false))
    .bind(shape(b.shape, None)?)
    .bind(now())
    .execute(&s.db)
    .await?;
    log_activity(&s.db, Some(&u.id), "car", &format!("a ajouté la voiture {name}"), Some(&id)).await;
    Ok(Json(fetch_car(&s, &id).await?))
}

async fn update_car(
    State(s): State<AppState>,
    _u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<CarInput>,
) -> AppResult<Json<Car>> {
    let car = fetch_car(&s, &id).await?;
    let name = match b.name {
        Some(n) => required(&n, "nom", 60)?,
        None => car.name,
    };
    let color = b.color.unwrap_or(car.color);
    crate::ensure!(valid_color(&color), "Couleur invalide");
    sqlx::query("UPDATE cars SET name = ?, plate = ?, color = ?, seats = ?, mileage = ?, notes = ?, is_electric = ?, archived = ?, shape = ? WHERE id = ?")
        .bind(name)
        .bind(if b.plate.is_some() { opt(b.plate) } else { car.plate })
        .bind(color)
        .bind(b.seats.or(car.seats))
        .bind(b.mileage.or(car.mileage))
        .bind(if b.notes.is_some() { opt(b.notes) } else { car.notes })
        .bind(b.is_electric.unwrap_or(car.is_electric))
        .bind(b.archived.unwrap_or(car.archived))
        .bind(shape(b.shape, car.shape)?)
        .bind(&id)
        .execute(&s.db)
        .await?;
    Ok(Json(fetch_car(&s, &id).await?))
}

async fn delete_car(State(s): State<AppState>, AdminUser(u): AdminUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let car = fetch_car(&s, &id).await?;
    sqlx::query("DELETE FROM cars WHERE id = ?").bind(&id).execute(&s.db).await?;
    let _ = tokio::fs::remove_file(s.config.upload_dir.join("cars").join(&id)).await;
    log_activity(&s.db, Some(&u.id), "car", &format!("a supprimé la voiture {}", car.name), None).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct TripsQuery {
    from: Option<DateTime<Utc>>,
    to: Option<DateTime<Utc>>,
    limit: Option<i64>,
}

async fn car_trips(
    State(s): State<AppState>,
    _u: CurrentUser,
    Path(id): Path<String>,
    Query(q): Query<TripsQuery>,
) -> AppResult<Json<Vec<Trip>>> {
    Ok(Json(
        sqlx::query_as(concat!(trip_select!(), " WHERE t.car_id = ? ORDER BY t.start_at DESC LIMIT ?"))
            .bind(id)
            .bind(q.limit.unwrap_or(30).clamp(1, 200))
            .fetch_all(&s.db)
            .await?,
    ))
}

/// Trajets non annulés qui chevauchent [from, to] (pour le planning).
async fn list_trips(State(s): State<AppState>, _u: CurrentUser, Query(q): Query<TripsQuery>) -> AppResult<Json<Vec<Trip>>> {
    let from = q.from.unwrap_or_else(|| now() - Duration::days(7));
    let to = q.to.unwrap_or_else(|| now() + Duration::days(30));
    Ok(Json(
        sqlx::query_as(concat!(trip_select!(), " WHERE t.status != 'cancelled' AND t.start_at < ?
             AND COALESCE(t.returned_at, t.end_at, CASE WHEN t.status = 'ongoing' THEN ? ELSE t.start_at END) >= ?
             ORDER BY t.start_at"))
        .bind(to)
        .bind(now())
        .bind(from)
        .fetch_all(&s.db)
        .await?,
    ))
}

fn can_edit(u: &CurrentUser, t: &Trip) -> AppResult<()> {
    if t.user_id != u.id && !u.is_admin() {
        return Err(AppError::forbidden("Ce trajet appartient à quelqu'un d'autre"));
    }
    Ok(())
}

#[derive(Deserialize)]
struct ReturnInput {
    km_end: Option<i64>,
    charge_status: Option<String>,
    battery_percent: Option<i64>,
    fuel_full: Option<bool>,
    fuel_percent: Option<i64>,
    note: Option<String>,
}

impl ReturnInput {
    /// Vérifie la déclaration au retour et prépare le texte du journal d'activité.
    fn energy_note(&self, is_electric: bool) -> AppResult<String> {
        if is_electric {
            crate::ensure!(self.fuel_full.is_none() && self.fuel_percent.is_none(), "Une voiture électrique n'a pas de niveau de carburant");
            match self.charge_status.as_deref() {
                Some("level") => {
                    let percent = self.battery_percent.ok_or_else(|| AppError::bad_request("Indique le pourcentage de batterie restant"))?;
                    crate::ensure!((0..=100).contains(&percent), "Le pourcentage de batterie doit être compris entre 0 et 100");
                    Ok(format!("batterie : {percent} %"))
                }
                Some(status @ ("needs_charge" | "charging")) => {
                    crate::ensure!(self.battery_percent.is_none(), "Choisis un état de charge ou un pourcentage de batterie");
                    Ok(if status == "needs_charge" { "à charger" } else { "en charge" }.into())
                }
                _ => Err(AppError::bad_request("Indique si la voiture est à charger, en charge ou son pourcentage de batterie")),
            }
        } else {
            crate::ensure!(self.charge_status.is_none() && self.battery_percent.is_none(), "Cette voiture n'est pas électrique");
            match self.fuel_full {
                Some(true) => {
                    crate::ensure!(self.fuel_percent.is_none(), "Choisis plein fait ou un niveau de carburant restant");
                    Ok("plein fait".into())
                }
                Some(false) => {
                    let percent = self.fuel_percent.ok_or_else(|| AppError::bad_request("Indique le niveau de carburant restant"))?;
                    crate::ensure!((0..=100).contains(&percent), "Le niveau de carburant doit être compris entre 0 et 100");
                    Ok(format!("plein non fait, carburant : {percent} %"))
                }
                None => Err(AppError::bad_request("Indique si le plein a été fait")),
            }
        }
    }
}

async fn record_return(db: &crate::state::Db, t: &Trip, is_electric: bool, b: ReturnInput) -> AppResult<String> {
    // N'importe qui peut "rendre" une voiture (ex. ramenée par quelqu'un d'autre).
    crate::ensure!(t.status == "ongoing", "Cette voiture n'est pas sortie");
    if let (Some(end), Some(start)) = (b.km_end, t.km_start) {
        crate::ensure!(end >= start, "Le kilométrage de retour est inférieur à celui du départ");
    }
    let energy = b.energy_note(is_electric)?;
    let charging = b.charge_status.as_deref() == Some("charging");
    let fuel_low = b.fuel_full == Some(false) && b.fuel_percent.is_some_and(|percent| percent <= 25);
    let mut tx = db.begin().await?;
    sqlx::query(
        "UPDATE car_trips SET status = 'done', returned_at = ?, km_end = ?, fuel_low = ?,
         charge_status = ?, battery_percent = ?, fuel_full = ?, fuel_percent = ?,
         note = CASE WHEN ? IS NULL THEN note ELSE COALESCE(note || ' — ', '') || ? END WHERE id = ?",
    )
    .bind(now())
    .bind(b.km_end)
    .bind(fuel_low)
    .bind(b.charge_status)
    .bind(b.battery_percent)
    .bind(b.fuel_full)
    .bind(b.fuel_percent)
    .bind(opt(b.note.clone()))
    .bind(opt(b.note))
    .bind(&t.id)
    .execute(&mut *tx)
    .await?;
    if let Some(km) = b.km_end {
        sqlx::query("UPDATE cars SET mileage = ? WHERE id = ?").bind(km).bind(&t.car_id).execute(&mut *tx).await?;
    }
    set_charge(&mut tx, &t.car_id, charging.then_some("charging")).await?;
    tx.commit().await?;
    Ok(energy)
}

async fn set_charge(conn: &mut sqlx::SqliteConnection, car_id: &str, charge: Option<&str>) -> AppResult<()> {
    sqlx::query("UPDATE cars SET charge = ?, charge_at = ? WHERE id = ?")
        .bind(charge)
        .bind(charge.map(|_| now()))
        .bind(car_id)
        .execute(conn)
        .await?;
    Ok(())
}

#[derive(Deserialize)]
struct ChargeInput {
    charging: bool,
}

/// Plugged in, or unplugged because it is full: anyone near the car can say it.
async fn charge(db: &crate::state::Db, car: &Car, charging: bool) -> AppResult<()> {
    crate::ensure!(car.is_electric, "Cette voiture n'est pas électrique");
    let mut tx = db.begin_with("BEGIN IMMEDIATE").await?;
    let out: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM car_trips WHERE car_id = ? AND status = 'ongoing')")
        .bind(&car.id)
        .fetch_one(&mut *tx)
        .await?;
    crate::ensure!(!out, "Cette voiture est sortie");
    set_charge(&mut tx, &car.id, Some(if charging { "charging" } else { "charged" })).await?;
    tx.commit().await?;
    Ok(())
}

async fn charge_car(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Json(b): Json<ChargeInput>) -> AppResult<StatusCode> {
    let car = fetch_car(&s, &id).await?;
    charge(&s.db, &car, b.charging).await?;
    let what = if b.charging { "a branché" } else { "a débranché" };
    log_activity(&s.db, Some(&u.id), "car", &format!("{what} la {}", car.name), None).await;
    Ok(StatusCode::NO_CONTENT)
}

async fn return_trip(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<ReturnInput>,
) -> AppResult<Json<Trip>> {
    let t = fetch_trip(&s, &id).await?;
    let car = fetch_car(&s, &t.car_id).await?;
    let energy = record_return(&s.db, &t, car.is_electric, b).await?;
    log_activity(&s.db, Some(&u.id), "car", &format!("a rendu la {} ({energy})", t.car_name), Some(&id)).await;
    Ok(Json(fetch_trip(&s, &id).await?))
}

/// Voitures non rendues 10 min après l'heure prévue : on prévient (une fois) celui qui l'a.
pub async fn notify_late_returns(s: &AppState) {
    let late: Vec<(String, String, String, DateTime<Utc>)> = match sqlx::query_as(
        "SELECT t.id, t.user_id, c.name, t.end_at FROM car_trips t JOIN cars c ON c.id = t.car_id
         WHERE t.status = 'ongoing' AND t.end_at IS NOT NULL AND t.end_at < ?",
    )
    .bind(now() - Duration::minutes(10))
    .fetch_all(&s.db)
    .await
    {
        Ok(r) => r,
        Err(e) => return tracing::warn!("retards voitures: {e}"),
    };
    for (trip_id, user_id, car, end_at) in late {
        // Clé incluant l'heure prévue : si le retour est repoussé puis encore dépassé, on prévient à nouveau.
        if push::once(s, &format!("late:{trip_id}:{}", end_at.timestamp())).await {
            let at = end_at.with_timezone(&s.config.timezone).format("%Hh%M");
            push::notify(
                s,
                vec![user_id],
                "car_late",
                Payload {
                    title: format!("🚗 La {car} n'est pas rendue"),
                    body: format!("Retour prévu à {at}. Pense à la marquer rendue dans l'appli."),
                    url: "/cars".into(),
                    tag: format!("late-{trip_id}"),
                },
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn return_input(value: Value) -> ReturnInput {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn return_requires_an_explicit_energy_declaration_for_the_motorization() {
        for value in [json!({}), json!({ "fuel_low": false }), json!({ "fuel_low": true })] {
            let input = return_input(value);
            assert!(input.energy_note(true).is_err());
            assert!(input.energy_note(false).is_err());
        }
        for value in [
            json!({ "charge_status": "needs_charge" }),
            json!({ "charge_status": "charging" }),
            json!({ "charge_status": "level", "battery_percent": 0 }),
            json!({ "charge_status": "level", "battery_percent": 100 }),
        ] {
            let input = return_input(value);
            assert!(input.energy_note(true).is_ok());
            assert!(input.energy_note(false).is_err());
        }
        for value in [
            json!({ "fuel_full": true }),
            json!({ "fuel_full": false, "fuel_percent": 0 }),
            json!({ "fuel_full": false, "fuel_percent": 100 }),
        ] {
            let input = return_input(value);
            assert!(input.energy_note(false).is_ok());
            assert!(input.energy_note(true).is_err());
        }
    }

    #[test]
    fn contradictory_missing_or_out_of_range_energy_is_rejected() {
        for value in [
            json!({ "charge_status": "unknown" }),
            json!({ "charge_status": "level" }),
            json!({ "charge_status": "level", "battery_percent": -1 }),
            json!({ "charge_status": "level", "battery_percent": 101 }),
            json!({ "charge_status": "charging", "battery_percent": 50 }),
            json!({ "charge_status": "needs_charge", "battery_percent": 0 }),
            json!({ "charge_status": "charging", "fuel_full": false }),
            json!({ "charge_status": "charging", "fuel_percent": 50 }),
        ] {
            let error = return_input(value.clone()).energy_note(true).unwrap_err();
            assert_eq!(error.status, StatusCode::BAD_REQUEST, "{value}");
        }
        for value in [
            json!({ "fuel_full": false }),
            json!({ "fuel_full": false, "fuel_percent": -1 }),
            json!({ "fuel_full": false, "fuel_percent": 101 }),
            json!({ "fuel_full": true, "fuel_percent": 100 }),
            json!({ "fuel_full": true, "charge_status": "charging" }),
            json!({ "fuel_full": true, "battery_percent": 50 }),
        ] {
            let error = return_input(value.clone()).energy_note(false).unwrap_err();
            assert_eq!(error.status, StatusCode::BAD_REQUEST, "{value}");
        }
        for value in [json!({ "battery_percent": 12.5 }), json!({ "fuel_percent": 12.5 }), json!({ "fuel_full": "false" })] {
            assert!(serde_json::from_value::<ReturnInput>(value).is_err());
        }
    }

    async fn empty_db() -> crate::state::Db {
        sqlx::sqlite::SqlitePoolOptions::new().max_connections(1).connect("sqlite::memory:").await.unwrap()
    }

    async fn insert_user(db: &crate::state::Db) {
        sqlx::query("INSERT INTO users (id, username, name, calendar_token, created_at) VALUES ('driver', 'driver', 'Driver', 'driver', ?)")
            .bind(now()).execute(db).await.unwrap();
    }

    async fn test_trip(db: &crate::state::Db, id: &str) -> Trip {
        sqlx::query_as(concat!(trip_select!(), " WHERE t.id = ?"))
            .bind(id).fetch_one(db).await.unwrap()
    }

    #[tokio::test]
    async fn returns_persist_energy_and_mileage_without_mixing_motorization_fields() {
        let db = empty_db().await;
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        insert_user(&db).await;
        for (index, is_electric, value, low) in [
            (0, true, json!({ "charge_status": "needs_charge" }), false),
            (1, true, json!({ "charge_status": "charging" }), false),
            (2, true, json!({ "charge_status": "level", "battery_percent": 0 }), false),
            (3, true, json!({ "charge_status": "level", "battery_percent": 100 }), false),
            (4, false, json!({ "fuel_full": true }), false),
            (5, false, json!({ "fuel_full": false, "fuel_percent": 25 }), true),
            (6, false, json!({ "fuel_full": false, "fuel_percent": 26 }), false),
        ] {
            let id = format!("trip-{index}");
            sqlx::query("INSERT INTO cars (id, name, mileage, is_electric, created_at) VALUES (?1, ?1, 100, ?2, ?3)")
                .bind(&id).bind(is_electric).bind(now()).execute(&db).await.unwrap();
            sqlx::query("INSERT INTO car_trips (id, car_id, user_id, status, start_at, km_start, note, created_at) VALUES (?1, ?1, 'driver', 'ongoing', ?2, 100, 'Départ', ?2)")
                .bind(&id).bind(now()).execute(&db).await.unwrap();
            let trip = test_trip(&db, &id).await;
            let mut input = return_input(value.clone());
            input.km_end = Some(150);
            input.note = Some("Garée devant".into());
            assert!(!record_return(&db, &trip, is_electric, input).await.unwrap().is_empty());
            let returned = test_trip(&db, &id).await;
            assert_eq!(returned.status, "done");
            assert!(returned.returned_at.is_some());
            assert_eq!(returned.km_end, Some(150));
            assert_eq!(returned.note.as_deref(), Some("Départ — Garée devant"));
            assert_eq!(returned.fuel_low, low);
            let serialized = serde_json::to_value(&returned).unwrap();
            for field in ["charge_status", "battery_percent", "fuel_full", "fuel_percent"] {
                assert_eq!(serialized[field], value[field], "{id}: {field}");
            }
            let car: Car = sqlx::query_as("SELECT * FROM cars WHERE id = ?").bind(&id).fetch_one(&db).await.unwrap();
            assert_eq!(car.is_electric, is_electric);
            assert_eq!(car.mileage, Some(150));
            assert!(record_return(&db, &returned, is_electric, return_input(value)).await.is_err());
        }
    }

    #[tokio::test]
    async fn the_plug_follows_the_car() {
        let db = empty_db().await;
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        insert_user(&db).await;
        for (id, electric) in [("zoe", true), ("clio", false)] {
            sqlx::query("INSERT INTO cars (id, name, is_electric, created_at) VALUES (?1, ?1, ?2, ?3)").bind(id).bind(electric).bind(now()).execute(&db).await.unwrap();
        }
        sqlx::query("INSERT INTO car_trips (id, car_id, user_id, status, start_at, created_at) VALUES ('trip', 'zoe', 'driver', 'ongoing', ?1, ?1)")
            .bind(now()).execute(&db).await.unwrap();
        async fn car(db: &crate::state::Db, id: &str) -> Car {
            sqlx::query_as("SELECT * FROM cars WHERE id = ?").bind(id).fetch_one(db).await.unwrap()
        }
        assert!(charge(&db, &car(&db, "clio").await, true).await.is_err(), "no plug on a petrol car");
        assert!(charge(&db, &car(&db, "zoe").await, true).await.is_err(), "it is on the road");
        record_return(&db, &test_trip(&db, "trip").await, true, return_input(json!({ "charge_status": "charging" }))).await.unwrap();
        let zoe = car(&db, "zoe").await;
        assert_eq!(zoe.charge.as_deref(), Some("charging"));
        assert!(zoe.charge_at.is_some());
        charge(&db, &zoe, false).await.unwrap();
        assert_eq!(car(&db, "zoe").await.charge.as_deref(), Some("charged"));
    }

    #[tokio::test]
    async fn invalid_returns_leave_the_trip_and_car_unchanged() {
        let db = empty_db().await;
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        insert_user(&db).await;
        sqlx::query("INSERT INTO cars (id, name, mileage, is_electric, created_at) VALUES ('car', 'Électrique', 100, 1, ?)")
            .bind(now()).execute(&db).await.unwrap();
        sqlx::query("INSERT INTO car_trips (id, car_id, user_id, status, start_at, km_start, created_at) VALUES ('trip', 'car', 'driver', 'ongoing', ?1, 100, ?1)")
            .bind(now()).execute(&db).await.unwrap();
        let trip = test_trip(&db, "trip").await;
        for value in [
            json!({ "km_end": 150 }),
            json!({ "km_end": 150, "fuel_full": true }),
            json!({ "km_end": 150, "charge_status": "level", "battery_percent": 101 }),
            json!({ "km_end": 99, "charge_status": "charging" }),
        ] {
            assert!(record_return(&db, &trip, true, return_input(value)).await.is_err());
        }
        let untouched = test_trip(&db, "trip").await;
        assert_eq!(untouched.status, "ongoing");
        assert!(untouched.returned_at.is_none());
        assert!(untouched.charge_status.is_none());
        let (mileage,): (i64,) = sqlx::query_as("SELECT mileage FROM cars WHERE id = 'car'").fetch_one(&db).await.unwrap();
        assert_eq!(mileage, 100);
    }

    #[tokio::test]
    async fn migration_preserves_legacy_fuel_warnings_without_inventing_a_full_tank() {
        let db = empty_db().await;
        for migration in sqlx::migrate!("./migrations").iter().filter(|migration| migration.version < 10) {
            sqlx::raw_sql(migration.sql.clone()).execute(&db).await.unwrap();
        }
        insert_user(&db).await;
        sqlx::query("INSERT INTO cars (id, name, created_at) VALUES ('car', 'Ancienne voiture', ?)")
            .bind(now()).execute(&db).await.unwrap();
        for fuel_low in [false, true] {
            sqlx::query("INSERT INTO car_trips (id, car_id, user_id, status, start_at, returned_at, fuel_low, created_at) VALUES (?1, 'car', 'driver', 'done', ?2, ?2, ?3, ?2)")
                .bind(format!("legacy-{fuel_low}")).bind(now()).bind(fuel_low).execute(&db).await.unwrap();
        }
        sqlx::raw_sql(include_str!("../../migrations/0010_car_energy.sql")).execute(&db).await.unwrap();
        sqlx::raw_sql(include_str!("../../migrations/0011_car_priorities.sql")).execute(&db).await.unwrap();
        let car: Car = sqlx::query_as("SELECT * FROM cars WHERE id = 'car'").fetch_one(&db).await.unwrap();
        assert!(!car.is_electric);
        for fuel_low in [false, true] {
            let trip = test_trip(&db, &format!("legacy-{fuel_low}")).await;
            assert_eq!(trip.fuel_low, fuel_low);
            assert!(trip.fuel_full.is_none());
            assert!(trip.fuel_percent.is_none());
            assert!(trip.charge_status.is_none());
            assert!(trip.battery_percent.is_none());
        }
        for update in [
            "UPDATE cars SET is_electric = 2",
            "UPDATE car_trips SET charge_status = 'unknown'",
            "UPDATE car_trips SET battery_percent = 101",
            "UPDATE car_trips SET fuel_full = 2",
            "UPDATE car_trips SET fuel_percent = -1",
        ] {
            assert!(sqlx::query(update).execute(&db).await.is_err(), "{update}");
        }
    }
}
