//! Partage rapide entre membres : textes / liens à copier et photos (presse-papier familial).

use axum::{
    Json, Router,
    body::Body,
    extract::{DefaultBodyLimit, Multipart, Path, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, patch, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;
use tokio::io::AsyncWriteExt;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    state::AppState,
    util::{log_activity, new_id, now, opt},
};

pub const MAX_FILE_BYTES: usize = 25 * 1024 * 1024;
/// All shared files together: a full disk would stop the whole house.
const MAX_TOTAL_BYTES: i64 = 5 * 1024 * 1024 * 1024;
const MAX_TEXT_CHARS: usize = 20_000;

/// Types affichés tels quels dans la page. Tout le reste (dont SVG/HTML) est servi en pièce jointe.
const INLINE_MIME: &[&str] = &["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/clips", get(list).post(create_text))
        .route("/clips/upload", post(upload).layer(DefaultBodyLimit::max(MAX_FILE_BYTES + 64 * 1024)))
        .route("/clips/{id}", patch(update).delete(remove))
        .route("/clips/{id}/file", get(file))
}

#[derive(Serialize, FromRow)]
pub struct Clip {
    pub id: String,
    pub kind: String,
    pub text: Option<String>,
    pub file_name: Option<String>,
    pub mime: Option<String>,
    pub size: Option<i64>,
    pub pinned: bool,
    pub created_by: Option<String>,
    pub created_by_name: Option<String>,
    pub created_by_color: Option<String>,
    pub created_at: DateTime<Utc>,
}

macro_rules! clip_select {
    () => {
        "SELECT c.id, c.kind, c.text, c.file_name, c.mime, c.size, c.pinned, c.created_by, u.name AS created_by_name,
           u.color AS created_by_color, c.created_at
         FROM clips c LEFT JOIN users u ON u.id = c.created_by"
    };
}

async fn list(State(s): State<AppState>, _u: CurrentUser) -> AppResult<Json<Vec<Clip>>> {
    Ok(Json(
        sqlx::query_as(concat!(clip_select!(), " ORDER BY c.pinned DESC, c.created_at DESC LIMIT 200"))
            .fetch_all(&s.db)
            .await?,
    ))
}

async fn fetch(s: &AppState, id: &str) -> AppResult<Clip> {
    sqlx::query_as(concat!(clip_select!(), " WHERE c.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Élément introuvable"))
}

#[derive(Deserialize)]
struct TextInput {
    text: String,
}

async fn create_text(State(s): State<AppState>, u: CurrentUser, Json(b): Json<TextInput>) -> AppResult<Json<Clip>> {
    let text = b.text.trim().to_string();
    crate::ensure!(!text.is_empty(), "Rien à partager");
    crate::ensure!(text.chars().count() <= MAX_TEXT_CHARS, "Texte trop long");
    let id = new_id();
    sqlx::query("INSERT INTO clips (id, kind, text, created_by, created_at) VALUES (?, 'text', ?, ?, ?)")
        .bind(&id)
        .bind(&text)
        .bind(&u.id)
        .bind(now())
        .execute(&s.db)
        .await?;
    log_activity(&s.db, Some(&u.id), "clip", "a partagé un texte", Some(&id)).await;
    Ok(Json(fetch(&s, &id).await?))
}

fn clean_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("fichier");
    let cleaned: String = base.chars().filter(|c| !c.is_control() && *c != '"').take(120).collect();
    if cleaned.trim().is_empty() { "fichier".into() } else { cleaned }
}

/// Envoi multipart : champ `file` (obligatoire) et `text` (légende facultative).
async fn upload(State(s): State<AppState>, u: CurrentUser, mut form: Multipart) -> AppResult<Json<Clip>> {
    let id = new_id();
    tokio::fs::create_dir_all(&s.config.upload_dir).await.map_err(AppError::internal)?;
    let path = s.config.upload_dir.join(&id);

    let used: i64 = sqlx::query_scalar("SELECT COALESCE(SUM(size), 0) FROM clips WHERE kind = 'file'").fetch_one(&s.db).await?;
    crate::ensure!(used < MAX_TOTAL_BYTES, "Le partage est plein : supprime d'abord quelques fichiers");

    let mut caption: Option<String> = None;
    let mut saved: Option<(String, String, usize)> = None;
    while let Some(mut field) = form.next_field().await.map_err(|e| AppError::bad_request(format!("Envoi invalide : {e}")))? {
        match field.name() {
            Some("text") => caption = opt(field.text().await.ok()).map(|t| t.chars().take(2000).collect()),
            Some("file") if saved.is_none() => {
                let name = clean_file_name(field.file_name().unwrap_or("photo"));
                let mime = field.content_type().unwrap_or("application/octet-stream").to_ascii_lowercase();
                let mut out = tokio::fs::File::create(&path).await.map_err(AppError::internal)?;
                let mut size = 0usize;
                loop {
                    let chunk = match field.chunk().await {
                        Ok(Some(c)) => c,
                        Ok(None) => break,
                        Err(e) => {
                            let _ = tokio::fs::remove_file(&path).await;
                            return Err(AppError::bad_request(format!("Envoi interrompu ou trop gros (25 Mo max) : {e}")));
                        }
                    };
                    size += chunk.len();
                    if size > MAX_FILE_BYTES {
                        let _ = tokio::fs::remove_file(&path).await;
                        return Err(AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "Fichier trop gros (25 Mo max)"));
                    }
                    out.write_all(&chunk).await.map_err(AppError::internal)?;
                }
                out.flush().await.map_err(AppError::internal)?;
                saved = Some((name, mime, size));
            }
            _ => {}
        }
    }
    let Some((name, mime, size)) = saved else {
        return Err(AppError::bad_request("Aucun fichier reçu"));
    };
    if size == 0 {
        let _ = tokio::fs::remove_file(&path).await;
        return Err(AppError::bad_request("Fichier vide"));
    }

    sqlx::query(
        "INSERT INTO clips (id, kind, text, file_name, mime, size, created_by, created_at) VALUES (?, 'file', ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&caption)
    .bind(&name)
    .bind(&mime)
    .bind(size as i64)
    .bind(&u.id)
    .bind(now())
    .execute(&s.db)
    .await?;
    let what = if mime.starts_with("image/") { "une photo" } else { "un fichier" };
    log_activity(&s.db, Some(&u.id), "clip", &format!("a partagé {what}"), Some(&id)).await;
    Ok(Json(fetch(&s, &id).await?))
}

async fn file(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Response> {
    let c = fetch(&s, &id).await?;
    crate::ensure!(c.kind == "file", "Pas de fichier pour cet élément");
    let bytes = tokio::fs::read(s.config.upload_dir.join(&c.id))
        .await
        .map_err(|_| AppError::not_found("Fichier manquant sur le serveur"))?;
    let mime = c.mime.unwrap_or_default();
    let name = c.file_name.unwrap_or_else(|| "fichier".into());
    let inline = INLINE_MIME.contains(&mime.as_str());
    let (ctype, disposition) = if inline {
        (mime, format!("inline; filename=\"{name}\""))
    } else {
        ("application/octet-stream".to_string(), format!("attachment; filename=\"{name}\""))
    };
    Ok((
        [
            (header::CONTENT_TYPE, ctype),
            (header::CONTENT_DISPOSITION, disposition),
            // Contenu immuable (identifiant unique), mais privé : jamais dans un cache partagé.
            (header::CACHE_CONTROL, "private, max-age=31536000, immutable".to_string()),
            (header::CONTENT_SECURITY_POLICY, "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox".to_string()),
        ],
        Body::from(bytes),
    )
        .into_response())
}

#[derive(Deserialize)]
struct UpdateInput {
    pinned: Option<bool>,
    text: Option<String>,
}

async fn update(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>, Json(b): Json<UpdateInput>) -> AppResult<Json<Clip>> {
    let c = fetch(&s, &id).await?;
    if let Some(t) = &b.text {
        if c.created_by.as_deref() != Some(u.id.as_str()) && !u.is_admin() {
            return Err(AppError::forbidden("Seul l'auteur ou un admin peut modifier ce texte"));
        }
        crate::ensure!(t.chars().count() <= MAX_TEXT_CHARS, "Texte trop long");
        crate::ensure!(c.kind == "file" || !t.trim().is_empty(), "Le texte ne peut pas être vide");
    }
    sqlx::query("UPDATE clips SET pinned = ?, text = ? WHERE id = ?")
        .bind(b.pinned.unwrap_or(c.pinned))
        .bind(match b.text {
            Some(t) => opt(Some(t)),
            None => c.text,
        })
        .bind(&id)
        .execute(&s.db)
        .await?;
    Ok(Json(fetch(&s, &id).await?))
}

async fn remove(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let c = fetch(&s, &id).await?;
    if c.created_by.as_deref() != Some(u.id.as_str()) && !u.is_admin() {
        return Err(AppError::forbidden("Seul l'auteur ou un admin peut supprimer cet élément"));
    }
    sqlx::query("DELETE FROM clips WHERE id = ?").bind(&id).execute(&s.db).await?;
    if c.kind == "file" {
        let _ = tokio::fs::remove_file(s.config.upload_dir.join(&id)).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

/// Le partage est éphémère : éléments non épinglés supprimés après 30 jours (fichiers compris).
pub async fn cleanup(s: &AppState) {
    let cutoff = now() - chrono::Duration::days(30);
    let old: Vec<(String, String)> = match sqlx::query_as("SELECT id, kind FROM clips WHERE pinned = 0 AND created_at < ?")
        .bind(cutoff)
        .fetch_all(&s.db)
        .await
    {
        Ok(rows) => rows,
        Err(e) => return tracing::warn!("nettoyage du partage: {e}"),
    };
    for (id, kind) in old {
        if kind == "file" {
            let _ = tokio::fs::remove_file(s.config.upload_dir.join(&id)).await;
        }
        let _ = sqlx::query("DELETE FROM clips WHERE id = ?").bind(&id).execute(&s.db).await;
    }
}
