//! Signalements : « cuisine pas rangée », « ampoule grillée », « plus de PQ »…

use axum::{
    Json, Router,
    extract::{Path, Query, State},
    http::StatusCode,
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::FromRow;

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    state::AppState,
    push::{self, Payload},
    util::{log_activity, new_id, now, opt, required},
};

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/issues", get(list_issues).post(create_issue))
        .route("/issues/{id}", get(get_issue).patch(update_issue).delete(delete_issue))
        .route("/issues/{id}/comments", post(add_comment))
        .route(
            "/issues/{id}/photos",
            post(upload_photos).layer(axum::extract::DefaultBodyLimit::max(4 * MAX_PHOTO_BYTES + 64 * 1024)),
        )
        .route("/issues/photos/{pid}", get(get_photo).delete(delete_photo))
}

pub const CATEGORIES: &[&str] = &["cleaning", "kitchen", "bathroom", "breakdown", "supplies", "garden", "pool", "car", "other"];
const PRIORITIES: &[&str] = &["low", "normal", "high"];
const STATUSES: &[&str] = &["open", "in_progress", "resolved"];

#[derive(Serialize, FromRow)]
pub struct Issue {
    pub id: String,
    pub title: String,
    pub description: Option<String>,
    pub category: String,
    pub location: Option<String>,
    pub priority: String,
    pub status: String,
    pub reported_by: Option<String>,
    pub reported_by_name: Option<String>,
    pub assigned_to: Option<String>,
    pub assigned_to_name: Option<String>,
    pub resolved_by_name: Option<String>,
    pub resolved_at: Option<DateTime<Utc>>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub comment_count: i64,
    pub photo_count: i64,
    /// Première photo (miniature dans la liste).
    pub cover_photo: Option<String>,
}

#[derive(Serialize, FromRow)]
pub struct Photo {
    pub id: String,
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    pub created_at: DateTime<Utc>,
}

macro_rules! issue_select {
    () => {
        "SELECT i.id, i.title, i.description, i.category, i.location, i.priority, i.status,
    i.reported_by, r.name AS reported_by_name, i.assigned_to, a.name AS assigned_to_name, rb.name AS resolved_by_name,
    i.resolved_at, i.created_at, i.updated_at,
    (SELECT COUNT(*) FROM issue_comments c WHERE c.issue_id = i.id) AS comment_count,
    (SELECT COUNT(*) FROM issue_photos p WHERE p.issue_id = i.id) AS photo_count,
    (SELECT p.id FROM issue_photos p WHERE p.issue_id = i.id ORDER BY p.created_at LIMIT 1) AS cover_photo
    FROM issues i LEFT JOIN users r ON r.id = i.reported_by LEFT JOIN users a ON a.id = i.assigned_to
    LEFT JOIN users rb ON rb.id = i.resolved_by"
    };
}

#[derive(Serialize, FromRow)]
pub struct Comment {
    pub id: String,
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    pub user_color: Option<String>,
    pub body: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Serialize)]
pub struct IssueDetail {
    #[serde(flatten)]
    issue: Issue,
    comments: Vec<Comment>,
    photos: Vec<Photo>,
}

#[derive(Deserialize)]
struct ListQuery {
    /// `open` (défaut : ouverts + en cours), `resolved`, `all`
    status: Option<String>,
}

const OPEN_ISSUES_SQL: &str = concat!(issue_select!(), " WHERE i.status != 'resolved'
    ORDER BY CASE WHEN i.assigned_to = ? OR i.assigned_to IS NULL THEN 0 ELSE 1 END,
      CASE i.priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, i.created_at DESC");

pub async fn fetch_open_issues(s: &AppState, viewer_id: &str) -> AppResult<Vec<Issue>> {
    Ok(sqlx::query_as(OPEN_ISSUES_SQL)
    .bind(viewer_id)
    .fetch_all(&s.db)
    .await?)
}

async fn list_issues(State(s): State<AppState>, u: CurrentUser, Query(q): Query<ListQuery>) -> AppResult<Json<Vec<Issue>>> {
    let rows = match q.status.as_deref() {
        None | Some("open") => fetch_open_issues(&s, &u.id).await?,
        Some("resolved") => {
            sqlx::query_as(concat!(issue_select!(), " WHERE i.status = 'resolved' ORDER BY i.resolved_at DESC LIMIT 100"))
                .fetch_all(&s.db)
                .await?
        }
        Some("all") => sqlx::query_as(concat!(issue_select!(), " ORDER BY i.created_at DESC LIMIT 300")).fetch_all(&s.db).await?,
        Some(_) => return Err(AppError::bad_request("Filtre inconnu")),
    };
    Ok(Json(rows))
}

async fn fetch_issue(s: &AppState, id: &str) -> AppResult<Issue> {
    sqlx::query_as(concat!(issue_select!(), " WHERE i.id = ?"))
        .bind(id)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Signalement introuvable"))
}

async fn get_issue(State(s): State<AppState>, _u: CurrentUser, Path(id): Path<String>) -> AppResult<Json<IssueDetail>> {
    let issue = fetch_issue(&s, &id).await?;
    let comments = sqlx::query_as(
        "SELECT c.id, c.user_id, u.name AS user_name, u.color AS user_color, c.body, c.created_at
         FROM issue_comments c LEFT JOIN users u ON u.id = c.user_id WHERE c.issue_id = ? ORDER BY c.created_at",
    )
    .bind(&id)
    .fetch_all(&s.db)
    .await?;
    let photos = sqlx::query_as(
        "SELECT p.id, p.user_id, u.name AS user_name, p.created_at
         FROM issue_photos p LEFT JOIN users u ON u.id = p.user_id WHERE p.issue_id = ? ORDER BY p.created_at",
    )
    .bind(&id)
    .fetch_all(&s.db)
    .await?;
    Ok(Json(IssueDetail { issue, comments, photos }))
}

#[derive(Deserialize)]
struct IssueInput {
    title: Option<String>,
    description: Option<String>,
    category: Option<String>,
    location: Option<String>,
    priority: Option<String>,
    status: Option<String>,
    /// `""` pour désassigner.
    assigned_to: Option<String>,
}

async fn check_user(s: &AppState, id: &str) -> AppResult<()> {
    let found: Option<(String,)> = sqlx::query_as("SELECT id FROM users WHERE id = ?").bind(id).fetch_optional(&s.db).await?;
    crate::ensure!(found.is_some(), "Membre inconnu");
    Ok(())
}

async fn create_issue(State(s): State<AppState>, u: CurrentUser, Json(b): Json<IssueInput>) -> AppResult<Json<Issue>> {
    let title = required(b.title.as_deref().unwrap_or(""), "titre", 120)?;
    let category = b.category.unwrap_or_else(|| "other".into());
    crate::ensure!(CATEGORIES.contains(&category.as_str()), "Catégorie inconnue");
    let priority = b.priority.unwrap_or_else(|| "normal".into());
    crate::ensure!(PRIORITIES.contains(&priority.as_str()), "Priorité inconnue");
    let assigned = opt(b.assigned_to);
    if let Some(a) = &assigned {
        check_user(&s, a).await?;
    }
    let location = opt(b.location);
    let id = new_id();
    sqlx::query(
        "INSERT INTO issues (id, title, description, category, location, priority, status, reported_by, assigned_to,
           created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&title)
    .bind(opt(b.description))
    .bind(&category)
    .bind(&location)
    .bind(&priority)
    .bind(&u.id)
    .bind(&assigned)
    .bind(now())
    .bind(now())
    .execute(&s.db)
    .await?;
    log_activity(&s.db, Some(&u.id), "issue", &format!("a signalé : {title}"), Some(&id)).await;

    // Notifications : la personne assignée reçoit « pour toi », les autres « nouveau signalement ».
    let url = format!("/issues/{id}");
    let mut others = push::everyone_except(&s, &u.id).await;
    if let Some(a) = assigned.as_ref().filter(|a| **a != u.id) {
        others.retain(|x| x != a);
        push::notify(
            &s,
            vec![a.clone()],
            "issue_assigned",
            Payload { title: format!("📌 Pour toi : {title}"), body: format!("{} te l'a confié", u.name), url: url.clone(), tag: format!("issue-{id}") },
        );
    }
    let where_ = location.as_ref().map(|l| format!(" · {l}")).unwrap_or_default();
    let urgent = if priority == "high" { "🚨 " } else { "⚠️ " };
    push::notify(
        &s,
        others,
        "issue_new",
        Payload { title: format!("{urgent}{title}"), body: format!("Signalé par {}{where_}", u.name), url, tag: format!("issue-{id}") },
    );
    Ok(Json(fetch_issue(&s, &id).await?))
}

async fn update_issue(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<IssueInput>,
) -> AppResult<Json<Issue>> {
    let i = fetch_issue(&s, &id).await?;
    let title = match b.title {
        Some(t) => required(&t, "titre", 120)?,
        None => i.title.clone(),
    };
    let category = b.category.unwrap_or(i.category);
    crate::ensure!(CATEGORIES.contains(&category.as_str()), "Catégorie inconnue");
    let priority = b.priority.unwrap_or(i.priority);
    crate::ensure!(PRIORITIES.contains(&priority.as_str()), "Priorité inconnue");
    let status = b.status.unwrap_or(i.status.clone());
    crate::ensure!(STATUSES.contains(&status.as_str()), "Statut inconnu");
    let old_assigned = i.assigned_to.clone();
    let assigned = match b.assigned_to {
        Some(a) if a.is_empty() => None,
        Some(a) => {
            check_user(&s, &a).await?;
            Some(a)
        }
        None => i.assigned_to,
    };
    let reporter = i.reported_by.clone();
    let resolving = status == "resolved" && i.status != "resolved";
    let new_assigned = assigned.clone();
    let reopening = status != "resolved" && i.status == "resolved";
    sqlx::query(
        "UPDATE issues SET title = ?, description = ?, category = ?, location = ?, priority = ?, status = ?, assigned_to = ?,
           resolved_by = CASE WHEN ? THEN ? WHEN ? THEN NULL ELSE resolved_by END,
           resolved_at = CASE WHEN ? THEN ? WHEN ? THEN NULL ELSE resolved_at END,
           updated_at = ? WHERE id = ?",
    )
    .bind(&title)
    .bind(if b.description.is_some() { opt(b.description) } else { i.description })
    .bind(category)
    .bind(if b.location.is_some() { opt(b.location) } else { i.location })
    .bind(priority)
    .bind(&status)
    .bind(assigned)
    .bind(resolving)
    .bind(&u.id)
    .bind(reopening)
    .bind(resolving)
    .bind(now())
    .bind(reopening)
    .bind(now())
    .bind(&id)
    .execute(&s.db)
    .await?;
    let url = format!("/issues/{id}");
    if let Some(a) = new_assigned.filter(|a| *a != u.id && old_assigned.as_deref() != Some(a.as_str())) {
        push::notify(
            &s,
            vec![a],
            "issue_assigned",
            Payload { title: format!("📌 Pour toi : {title}"), body: format!("{} te l'a confié", u.name), url: url.clone(), tag: format!("issue-{id}") },
        );
    }
    if resolving {
        if let Some(r) = reporter.filter(|r| *r != u.id) {
            push::notify(
                &s,
                vec![r],
                "issue_resolved",
                Payload { title: format!("✅ Réglé : {title}"), body: format!("Merci {} !", u.name), url: url.clone(), tag: format!("issue-{id}") },
            );
        }
        log_activity(&s.db, Some(&u.id), "issue", &format!("a réglé : {title} ✅"), Some(&id)).await;
    } else if status == "in_progress" && i.status == "open" {
        log_activity(&s.db, Some(&u.id), "issue", &format!("s'occupe de : {title}"), Some(&id)).await;
    } else if reopening {
        log_activity(&s.db, Some(&u.id), "issue", &format!("a rouvert : {title}"), Some(&id)).await;
    }
    Ok(Json(fetch_issue(&s, &id).await?))
}

async fn delete_issue(State(s): State<AppState>, u: CurrentUser, Path(id): Path<String>) -> AppResult<StatusCode> {
    let i = fetch_issue(&s, &id).await?;
    if i.reported_by.as_deref() != Some(u.id.as_str()) && !u.is_admin() {
        return Err(AppError::forbidden("Seul l'auteur ou un admin peut supprimer ce signalement"));
    }
    let photos: Vec<(String,)> = sqlx::query_as("SELECT id FROM issue_photos WHERE issue_id = ?").bind(&id).fetch_all(&s.db).await?;
    sqlx::query("DELETE FROM issues WHERE id = ?").bind(&id).execute(&s.db).await?;
    for (pid,) in photos {
        let _ = tokio::fs::remove_file(photo_path(&s, &pid)).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

// --- Photos -----------------------------------------------------------------------------------

const MAX_PHOTO_BYTES: usize = 15 * 1024 * 1024;
const PHOTO_MIME: &[&str] = &["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];

fn photo_path(s: &AppState, id: &str) -> std::path::PathBuf {
    s.config.upload_dir.join("issues").join(id)
}

/// Envoi multipart : un ou plusieurs champs `file` (images uniquement, 15 Mo max chacune).
async fn upload_photos(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(id): Path<String>,
    mut form: axum::extract::Multipart,
) -> AppResult<Json<Vec<String>>> {
    let issue = fetch_issue(&s, &id).await?;
    tokio::fs::create_dir_all(s.config.upload_dir.join("issues")).await.map_err(AppError::internal)?;
    let mut saved = Vec::new();
    while let Some(field) = form.next_field().await.map_err(|e| AppError::bad_request(format!("Envoi invalide : {e}")))? {
        if field.name() != Some("file") {
            continue;
        }
        let mime = field.content_type().unwrap_or("").to_ascii_lowercase();
        if !PHOTO_MIME.contains(&mime.as_str()) {
            return Err(AppError::bad_request("Seules les photos (JPEG, PNG, WebP…) sont acceptées"));
        }
        let bytes = field.bytes().await.map_err(|_| AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "Photo trop lourde (15 Mo max)"))?;
        crate::ensure!(!bytes.is_empty(), "Photo vide");
        if bytes.len() > MAX_PHOTO_BYTES {
            return Err(AppError::new(StatusCode::PAYLOAD_TOO_LARGE, "Photo trop lourde (15 Mo max)"));
        }
        let pid = new_id();
        tokio::fs::write(photo_path(&s, &pid), &bytes).await.map_err(AppError::internal)?;
        sqlx::query("INSERT INTO issue_photos (id, issue_id, user_id, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(&pid)
            .bind(&id)
            .bind(&u.id)
            .bind(&mime)
            .bind(bytes.len() as i64)
            .bind(now())
            .execute(&s.db)
            .await?;
        saved.push(pid);
    }
    crate::ensure!(!saved.is_empty(), "Aucune photo reçue");
    sqlx::query("UPDATE issues SET updated_at = ? WHERE id = ?").bind(now()).bind(&id).execute(&s.db).await?;
    let n = saved.len();
    let what = if n > 1 { format!("{n} photos") } else { "une photo".into() };
    log_activity(&s.db, Some(&u.id), "issue", &format!("a ajouté {what} à : {}", issue.title), Some(&id)).await;
    Ok(Json(saved))
}

async fn get_photo(State(s): State<AppState>, _u: CurrentUser, Path(pid): Path<String>) -> AppResult<axum::response::Response> {
    use axum::{body::Body, http::header, response::IntoResponse};
    let (mime,): (String,) = sqlx::query_as("SELECT mime FROM issue_photos WHERE id = ?")
        .bind(&pid)
        .fetch_optional(&s.db)
        .await?
        .ok_or_else(|| AppError::not_found("Photo introuvable"))?;
    let bytes = tokio::fs::read(photo_path(&s, &pid)).await.map_err(|_| AppError::not_found("Photo manquante sur le serveur"))?;
    let mime = if PHOTO_MIME.contains(&mime.as_str()) { mime } else { "application/octet-stream".into() };
    Ok((
        [
            (header::CONTENT_TYPE, mime),
            (header::CACHE_CONTROL, "private, max-age=31536000, immutable".to_string()),
            (header::CONTENT_SECURITY_POLICY, "default-src 'none'; sandbox".to_string()),
        ],
        Body::from(bytes),
    )
        .into_response())
}

async fn delete_photo(State(s): State<AppState>, u: CurrentUser, Path(pid): Path<String>) -> AppResult<StatusCode> {
    let row: Option<(Option<String>, Option<String>)> = sqlx::query_as(
        "SELECT p.user_id, i.reported_by FROM issue_photos p JOIN issues i ON i.id = p.issue_id WHERE p.id = ?",
    )
    .bind(&pid)
    .fetch_optional(&s.db)
    .await?;
    let (author, reporter) = row.ok_or_else(|| AppError::not_found("Photo introuvable"))?;
    if author.as_deref() != Some(u.id.as_str()) && reporter.as_deref() != Some(u.id.as_str()) && !u.is_admin() {
        return Err(AppError::forbidden("Seul l'auteur de la photo, du signalement ou un admin peut la supprimer"));
    }
    sqlx::query("DELETE FROM issue_photos WHERE id = ?").bind(&pid).execute(&s.db).await?;
    let _ = tokio::fs::remove_file(photo_path(&s, &pid)).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct CommentInput {
    body: String,
}

async fn add_comment(
    State(s): State<AppState>,
    u: CurrentUser,
    Path(id): Path<String>,
    Json(b): Json<CommentInput>,
) -> AppResult<StatusCode> {
    fetch_issue(&s, &id).await?;
    let body = required(&b.body, "commentaire", 2000)?;
    sqlx::query("INSERT INTO issue_comments (id, issue_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(new_id())
        .bind(&id)
        .bind(&u.id)
        .bind(body)
        .bind(now())
        .execute(&s.db)
        .await?;
    sqlx::query("UPDATE issues SET updated_at = ? WHERE id = ?").bind(now()).bind(&id).execute(&s.db).await?;
    Ok(StatusCode::CREATED)
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn test_db() -> sqlx::SqlitePool {
        let db = sqlx::sqlite::SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::migrate!("./migrations").run(&db).await.unwrap();
        for id in ["viewer", "other"] {
            sqlx::query("INSERT INTO users (id, username, name, calendar_token, created_at) VALUES (?1, ?1, ?1, ?1, ?2)")
                .bind(id)
                .bind("2026-11-01T00:00:00Z")
                .execute(&db)
                .await
                .unwrap();
        }
        db
    }

    async fn insert_issue(db: &sqlx::SqlitePool, id: &str, assignee: Option<&str>, priority: &str, status: &str, day: u32) {
        sqlx::query("INSERT INTO issues (id, title, assigned_to, priority, status, created_at, updated_at) VALUES (?1, ?1, ?2, ?3, ?4, ?5, ?5)")
            .bind(id)
            .bind(assignee)
            .bind(priority)
            .bind(status)
            .bind(format!("2026-11-{day:02}T00:00:00Z"))
            .execute(db)
            .await
            .unwrap();
    }

    async fn open_ids(db: &sqlx::SqlitePool, viewer: &str) -> Vec<String> {
        sqlx::query_as::<_, Issue>(OPEN_ISSUES_SQL)
            .bind(viewer)
            .fetch_all(db)
            .await
            .unwrap()
            .into_iter()
            .map(|issue| issue.id)
            .collect()
    }

    #[tokio::test]
    async fn open_issues_prioritize_viewer_and_unassigned_together() {
        let db = test_db().await;
        for (id, assignee, priority, status, day) in [
            ("other_high", Some("other"), "high", "open", 9),
            ("mine_low", Some("viewer"), "low", "open", 8),
            ("unassigned_high", None, "high", "open", 1),
            ("mine_high", Some("viewer"), "high", "in_progress", 2),
            ("unassigned_normal", None, "normal", "open", 4),
            ("mine_normal", Some("viewer"), "normal", "open", 3),
            ("unassigned_low", None, "low", "open", 7),
            ("other_normal", Some("other"), "normal", "in_progress", 10),
            ("resolved_unassigned", None, "high", "resolved", 11),
            ("resolved_mine", Some("viewer"), "high", "resolved", 12),
        ] {
            insert_issue(&db, id, assignee, priority, status, day).await;
        }
        assert_eq!(open_ids(&db, "viewer").await, [
            "mine_high", "unassigned_high", "unassigned_normal", "mine_normal", "mine_low", "unassigned_low", "other_high", "other_normal",
        ]);
        assert_eq!(open_ids(&db, "other").await, [
            "other_high", "unassigned_high", "other_normal", "unassigned_normal", "unassigned_low", "mine_high", "mine_normal", "mine_low",
        ]);
    }

    #[tokio::test]
    async fn open_issues_sort_all_rows_before_any_display_limit() {
        let db = test_db().await;
        for index in 0..301 {
            insert_issue(&db, &format!("other_{index}"), Some("other"), "high", "open", 3).await;
        }
        insert_issue(&db, "mine_low", Some("viewer"), "low", "open", 1).await;
        insert_issue(&db, "unassigned_low", None, "low", "open", 2).await;
        let ids = open_ids(&db, "viewer").await;
        assert_eq!(ids.len(), 303);
        assert_eq!(&ids[..2], ["unassigned_low", "mine_low"]);
    }
}
