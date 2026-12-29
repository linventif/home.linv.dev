//! Photos de voiture et photos de profil. Le téléphone recadre / réduit l'image et l'envoie en JPEG ;
//! le serveur vérifie que c'en est bien un.

use axum::{
    Router,
    body::{Body, Bytes},
    extract::{DefaultBodyLimit, Multipart, Path, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
    routing::MethodRouter,
    routing::{get, post},
};

/// Routes de la photo de profil, montées dans le routeur `/account`.
pub fn avatar_route() -> MethodRouter<AppState> {
    post(set_avatar)
        .delete(delete_avatar)
        .layer(DefaultBodyLimit::max(MAX_BYTES + 64 * 1024))
}

use crate::{
    auth::CurrentUser,
    error::{AppError, AppResult},
    state::AppState,
    util::now,
};

const MAX_BYTES: usize = 5 * 1024 * 1024;

pub fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/cars/{id}/photo",
            get(get_car_photo)
                .post(set_car_photo)
                .delete(delete_car_photo),
        )
        .route("/users/{id}/avatar", get(get_avatar))
        .layer(DefaultBodyLimit::max(MAX_BYTES + 64 * 1024))
}

fn path(upload_dir: &std::path::Path, dir: &str, id: &str) -> AppResult<std::path::PathBuf> {
    // Les paramètres d'URL sont décodés : un slash encodé ne doit pas permettre de lire hors des photos.
    uuid::Uuid::parse_str(id).map_err(|_| AppError::not_found("Photo introuvable"))?;
    Ok(upload_dir.join(dir).join(id))
}

/// Lit le champ `file` (JPEG) du formulaire.
async fn read_jpeg(mut form: Multipart) -> AppResult<Bytes> {
    while let Some(field) = form
        .next_field()
        .await
        .map_err(|e| AppError::bad_request(format!("Envoi invalide : {e}")))?
    {
        if field.name() != Some("file") {
            continue;
        }
        let bytes = field.bytes().await.map_err(|_| {
            AppError::new(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Photo trop lourde (5 Mo max)",
            )
        })?;
        crate::ensure!(bytes.len() <= MAX_BYTES, "Photo trop lourde (5 Mo max)");
        crate::ensure!(
            bytes.starts_with(&[0xFF, 0xD8, 0xFF]),
            "Format attendu : photo JPEG"
        );
        return Ok(bytes);
    }
    Err(AppError::bad_request("Aucune photo reçue"))
}

async fn save(s: &AppState, dir: &str, id: &str, bytes: &[u8]) -> AppResult<()> {
    tokio::fs::create_dir_all(s.config.upload_dir.join(dir))
        .await
        .map_err(AppError::internal)?;
    tokio::fs::write(path(&s.config.upload_dir, dir, id)?, bytes)
        .await
        .map_err(AppError::internal)
}

async fn serve(s: &AppState, dir: &str, id: &str) -> AppResult<Response> {
    let bytes = tokio::fs::read(path(&s.config.upload_dir, dir, id)?)
        .await
        .map_err(|_| AppError::not_found("Pas de photo"))?;
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            // L'URL contient ?v=<date> : immuable pour une version donnée.
            (
                header::CACHE_CONTROL,
                "private, max-age=31536000, immutable",
            ),
            (
                header::CONTENT_SECURITY_POLICY,
                "default-src 'none'; sandbox",
            ),
        ],
        Body::from(bytes),
    )
        .into_response())
}

async fn car_exists(s: &AppState, id: &str) -> AppResult<()> {
    let found: Option<(String,)> = sqlx::query_as("SELECT id FROM cars WHERE id = ?")
        .bind(id)
        .fetch_optional(&s.db)
        .await?;
    found
        .map(|_| ())
        .ok_or_else(|| AppError::not_found("Voiture introuvable"))
}

async fn get_car_photo(
    State(s): State<AppState>,
    _u: CurrentUser,
    Path(id): Path<String>,
) -> AppResult<Response> {
    car_exists(&s, &id).await?;
    serve(&s, "cars", &id).await
}

async fn set_car_photo(
    State(s): State<AppState>,
    _u: CurrentUser,
    Path(id): Path<String>,
    form: Multipart,
) -> AppResult<StatusCode> {
    car_exists(&s, &id).await?;
    let bytes = read_jpeg(form).await?;
    save(&s, "cars", &id, &bytes).await?;
    sqlx::query("UPDATE cars SET photo_at = ? WHERE id = ?")
        .bind(now())
        .bind(&id)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_car_photo(
    State(s): State<AppState>,
    _u: CurrentUser,
    Path(id): Path<String>,
) -> AppResult<StatusCode> {
    car_exists(&s, &id).await?;
    let _ = tokio::fs::remove_file(path(&s.config.upload_dir, "cars", &id)?).await;
    sqlx::query("UPDATE cars SET photo_at = NULL WHERE id = ?")
        .bind(&id)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn get_avatar(
    State(s): State<AppState>,
    _u: CurrentUser,
    Path(id): Path<String>,
) -> AppResult<Response> {
    let found: Option<(String,)> = sqlx::query_as(
        "SELECT id FROM users WHERE id = ? AND disabled = 0 AND avatar_at IS NOT NULL",
    )
    .bind(&id)
    .fetch_optional(&s.db)
    .await?;
    if found.is_none() {
        return Err(AppError::not_found("Pas de photo"));
    }
    serve(&s, "avatars", &id).await
}

async fn set_avatar(
    State(s): State<AppState>,
    u: CurrentUser,
    form: Multipart,
) -> AppResult<StatusCode> {
    let bytes = read_jpeg(form).await?;
    save(&s, "avatars", &u.id, &bytes).await?;
    // The last choice wins: a new photo replaces the drawing.
    sqlx::query("UPDATE users SET avatar_at = ?, face = NULL WHERE id = ?")
        .bind(now())
        .bind(&u.id)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

async fn delete_avatar(State(s): State<AppState>, u: CurrentUser) -> AppResult<StatusCode> {
    let _ = tokio::fs::remove_file(path(&s.config.upload_dir, "avatars", &u.id)?).await;
    sqlx::query("UPDATE users SET avatar_at = NULL WHERE id = ?")
        .bind(&u.id)
        .execute(&s.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photo_paths_stay_inside_upload_directory() {
        let root = std::path::Path::new("uploads");
        let id = "4cf6e085-0844-48b2-b9b5-fb71e60b4a1f";
        assert_eq!(
            path(root, "avatars", id).unwrap(),
            root.join("avatars").join(id)
        );
        for id in [
            "../vapid.key",
            "../../vapid.key",
            "/etc/passwd",
            "..\\vapid.key",
            "",
        ] {
            assert!(path(root, "avatars", id).is_err(), "{id}");
        }
    }
}
