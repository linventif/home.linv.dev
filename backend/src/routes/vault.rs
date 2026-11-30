//! Coffre familial : liens utiles, codes (portail, alarme), wifi, mots de passe communs.
//! Les champs non sensibles sont visibles par tous les membres ; le secret est toujours chiffré en base.
//! Un élément « fort » (protected, par défaut pour mots de passe, codes et wifi) ne se lit, ne se modifie
//! et ne se supprime qu'après une vérification récente par passkey / empreinte. Les lectures sont journalisées.

use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::get,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sqlx::FromRow;

use crate::{
    auth::{CurrentUser, SessionUser},
    error::{AppError, AppResult},
    state::AppState,
    util::{log_activity, new_id, now, opt, required},
};

/// Une vérification par empreinte vaut pour ce nombre de minutes.
pub const VERIFY_WINDOW_MIN: i64 = 5;
const KINDS: &[&str] = &["link", "password", "code", "wifi", "note"];

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/vault", get(list).post(create))
        .route("/vault/{id}", axum::routing::patch(update).delete(remove))
        .route("/vault/{id}/secret", get(reveal))
}

#[derive(Serialize, FromRow)]
pub struct Entry {
    id: String,
    kind: String,
    title: String,
    url: Option<String>,
    username: Option<String>,
    has_secret: bool,
    protected: bool,
    audience: String,
    notes: Option<String>,
    pinned: bool,
    updated_by_name: Option<String>,
    updated_at: DateTime<Utc>,
}

macro_rules! entry_select {
    () => {
        "SELECT e.id, e.kind, e.title, e.url, e.username, e.secret_enc IS NOT NULL AS has_secret, e.protected, e.audience, e.notes, e.pinned,
           u.name AS updated_by_name, e.updated_at
         FROM vault_entries e LEFT JOIN users u ON u.id = e.updated_by"
    };
}

async fn list(State(s): State<AppState>, u: CurrentUser) -> AppResult<Json<Vec<Entry>>> {
    // L'entourage ne voit que les éléments partagés avec lui.
    Ok(Json(
        sqlx::query_as(concat!(entry_select!(), " WHERE (? = 'family' OR e.audience = 'all') ORDER BY e.pinned DESC, e.kind, e.title COLLATE NOCASE"))
            .bind(&u.group)
            .fetch_all(&s.db)
            .await?,
    ))
}

/// L'entourage n'accède qu'aux éléments `audience = all` (introuvable sinon).
fn check_audience(u: &CurrentUser, e: &Entry) -> AppResult<()> {
    if u.group != "family" && e.audience != "all" {
        return Err(AppError::not_found("Élément introuvable"));
    }
    Ok(())
}

async fn fetch(s: &AppState, id: &str) -> AppResult<Entry> {
    sqlx::query_as(concat!(entry_select!(), " WHERE e.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Élément introuvable"))
}

#[derive(Deserialize)]
struct EntryInput {
    kind: Option<String>,
    title: Option<String>,
    url: Option<String>,
    username: Option<String>,
    /// Absent : inchangé. `""` : supprime le secret.
    secret: Option<String>,
    notes: Option<String>,
    pinned: Option<bool>,
    /// `family` (défaut) ou `all` (visible aussi par l'entourage).
    audience: Option<String>,
    /// « Fort » : empreinte obligatoire. Par défaut : oui sauf pour les liens et notes.
    protected: Option<bool>,
}

fn check_url(url: &Option<String>) -> AppResult<()> {
    if let Some(u) = url {
        let parsed: url::Url = u.parse().map_err(|_| AppError::bad_request("Lien invalide (il doit commencer par https://)"))?;
        crate::ensure!(matches!(parsed.scheme(), "http" | "https"), "Seuls les liens http(s) sont acceptés");
    }
    Ok(())
}

/// Écrire un secret demande aussi une vérification récente (sinon un téléphone déverrouillé suffirait à
/// remplacer un mot de passe commun).
fn require_verified(status: &crate::auth::SessionStatus, user: &CurrentUser) -> AppResult<()> {
    if user.session.is_none() {
        return Err(AppError::forbidden("Les jetons d'API n'ont pas accès aux secrets du coffre"));
    }
    if !status.verified_within(VERIFY_WINDOW_MIN) {
        return Err(AppError::new(StatusCode::PRECONDITION_REQUIRED, "Confirme avec ton empreinte").with_code("verify_required"));
    }
    Ok(())
}

async fn create(State(s): State<AppState>, su: SessionUser, Json(b): Json<EntryInput>) -> AppResult<Json<Entry>> {
    let u = gate(&s, su).await?;
    let kind = b.kind.unwrap_or_else(|| "password".into());
    crate::ensure!(KINDS.contains(&kind.as_str()), "Type inconnu");
    let title = required(b.title.as_deref().unwrap_or(""), "titre", 80)?;
    let url = opt(b.url);
    check_url(&url)?;
    let secret = opt(b.secret);
    let protected = b.protected.unwrap_or(!matches!(kind.as_str(), "link" | "note"));
    // L'entourage ne crée que des éléments qu'il peut voir.
    let audience = if u.0.group == "family" { b.audience.unwrap_or_else(|| "family".into()) } else { "all".into() };
    crate::ensure!(audience == "family" || audience == "all", "Visibilité inconnue");
    if secret.is_some() && protected {
        require_verified(&u.1, &u.0)?;
    }
    let enc = secret.as_deref().map(|p| s.vault.encrypt(p)).transpose()?;
    let id = new_id();
    sqlx::query(
        "INSERT INTO vault_entries (id, kind, title, url, username, secret_enc, notes, protected, audience, pinned, created_by,
           updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&kind)
    .bind(&title)
    .bind(&url)
    .bind(opt(b.username))
    .bind(enc)
    .bind(opt(b.notes))
    .bind(protected)
    .bind(&audience)
    .bind(b.pinned.unwrap_or(false))
    .bind(&u.0.id)
    .bind(&u.0.id)
    .bind(now())
    .bind(now())
    .execute(&s.db)
    .await?;
    log_activity(&s.db, Some(&u.0.id), "vault", &format!("a ajouté « {title} » au coffre"), Some(&id)).await;
    Ok(Json(fetch(&s, &id).await?))
}

/// Applique verrou et politique passkey comme `CurrentUser`, en gardant l'état de vérification.
async fn gate(s: &AppState, su: SessionUser) -> AppResult<(CurrentUser, crate::auth::SessionStatus)> {
    if su.user.group == "extended" && !crate::perms::extended_features(s).await?.iter().any(|f| f == "vault") {
        return Err(AppError::forbidden("Cette section est réservée à la famille").with_code("forbidden_section"));
    }
    if su.status.must_add_passkey {
        return Err(AppError::forbidden("Ajoute une passkey pour continuer").with_code("passkey_required"));
    }
    if su.status.locked {
        return Err(AppError::new(StatusCode::LOCKED, "Appli verrouillée").with_code("locked"));
    }
    Ok((su.user, su.status))
}

async fn update(State(s): State<AppState>, su: SessionUser, Path(id): Path<String>, Json(b): Json<EntryInput>) -> AppResult<Json<Entry>> {
    let (u, status) = gate(&s, su).await?;
    let e = fetch(&s, &id).await?;
    check_audience(&u, &e)?;
    let audience = if u.group == "family" { b.audience.clone().unwrap_or(e.audience.clone()) } else { e.audience.clone() };
    crate::ensure!(audience == "family" || audience == "all", "Visibilité inconnue");
    let kind = b.kind.unwrap_or(e.kind);
    crate::ensure!(KINDS.contains(&kind.as_str()), "Type inconnu");
    let title = match b.title {
        Some(t) => required(&t, "titre", 80)?,
        None => e.title,
    };
    let url = if b.url.is_some() { opt(b.url) } else { e.url };
    check_url(&url)?;
    // Toucher un élément fort (secret, ou retrait de la protection) demande l'empreinte.
    let protected = b.protected.unwrap_or(e.protected);
    if e.protected && (b.secret.is_some() || !protected) {
        require_verified(&status, &u)?;
    }
    if !e.protected && protected && b.secret.is_some() {
        require_verified(&status, &u)?;
    }
    let new_secret = match b.secret {
        Some(v) if v.is_empty() => Some(None),
        Some(v) => Some(Some(s.vault.encrypt(&v)?)),
        None => None,
    };
    sqlx::query(
        "UPDATE vault_entries SET kind = ?, title = ?, url = ?, username = ?, notes = ?, protected = ?, audience = ?, pinned = ?, updated_by = ?, updated_at = ?,
           secret_enc = CASE WHEN ? THEN ? ELSE secret_enc END WHERE id = ?",
    )
    .bind(kind)
    .bind(&title)
    .bind(url)
    .bind(if b.username.is_some() { opt(b.username) } else { e.username })
    .bind(if b.notes.is_some() { opt(b.notes) } else { e.notes })
    .bind(protected)
    .bind(&audience)
    .bind(b.pinned.unwrap_or(e.pinned))
    .bind(&u.id)
    .bind(now())
    .bind(new_secret.is_some())
    .bind(new_secret.flatten())
    .bind(&id)
    .execute(&s.db)
    .await?;
    log_activity(&s.db, Some(&u.id), "vault", &format!("a modifié « {title} » dans le coffre"), Some(&id)).await;
    Ok(Json(fetch(&s, &id).await?))
}

async fn remove(State(s): State<AppState>, su: SessionUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let (u, status) = gate(&s, su).await?;
    let e = fetch(&s, &id).await?;
    check_audience(&u, &e)?;
    if e.protected && e.has_secret {
        require_verified(&status, &u)?;
    }
    sqlx::query("DELETE FROM vault_entries WHERE id = ?").bind(&id).execute(&s.db).await?;
    log_activity(&s.db, Some(&u.id), "vault", &format!("a supprimé « {} » du coffre", e.title), None).await;
    Ok(StatusCode::NO_CONTENT)
}

async fn reveal(State(s): State<AppState>, su: SessionUser, Path(id): Path<String>) -> AppResult<Json<Value>> {
    let (u, status) = gate(&s, su).await?;
    let row: Option<(String, Option<String>, bool, String)> =
        sqlx::query_as("SELECT title, secret_enc, protected, audience FROM vault_entries WHERE id = ?").bind(&id).fetch_optional(&s.db).await?;
    let (title, enc, protected, audience) = row.ok_or_else(|| AppError::not_found("Élément introuvable"))?;
    if u.group != "family" && audience != "all" {
        return Err(AppError::not_found("Élément introuvable"));
    }
    if protected {
        require_verified(&status, &u)?;
    } else if u.session.is_none() {
        return Err(AppError::forbidden("Les jetons d'API n'ont pas accès aux secrets du coffre"));
    }
    let enc = enc.ok_or_else(|| AppError::not_found("Pas de secret pour cet élément"))?;
    let secret = s.vault.decrypt(&enc).map_err(AppError::internal)?;
    log_activity(&s.db, Some(&u.id), "vault", &format!("a affiché le secret « {title} »"), Some(&id)).await;
    Ok(Json(json!({ "secret": secret })))
}
