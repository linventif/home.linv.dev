use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, Datelike, Utc};
use rand::RngCore;
use sha2::{Digest, Sha256};

use crate::{
    error::{AppError, AppResult},
    state::Db,
};

pub fn now() -> DateTime<Utc> {
    Utc::now()
}

pub fn new_id() -> String {
    uuid::Uuid::new_v4().to_string()
}

/// Jeton aléatoire de 32 octets encodé en base64url.
pub fn random_token() -> String {
    let mut buf = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

pub fn sha256_hex(data: &str) -> String {
    hex::encode(Sha256::digest(data.as_bytes()))
}

pub fn b64url(data: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(data)
}

/// Normalise un champ texte optionnel : espaces retirés, chaîne vide → None.
pub fn opt(s: Option<String>) -> Option<String> {
    s.map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

pub fn required(s: &str, field: &str, max: usize) -> AppResult<String> {
    let v = s.trim();
    if v.is_empty() {
        return Err(AppError::bad_request(format!("Le champ « {field} » est requis")));
    }
    if v.chars().count() > max {
        return Err(AppError::bad_request(format!("« {field} » est trop long ({max} caractères max)")));
    }
    Ok(v.to_string())
}

/// Dates far outside a lifetime are mistakes or attacks: chrono stops the program on sums that go past year 262000.
pub fn sensible(date: &impl Datelike) -> bool {
    (1900..=2100).contains(&date.year())
}

pub fn check_dates<'a, D: Datelike + 'a>(dates: impl IntoIterator<Item = &'a D>) -> AppResult<()> {
    crate::ensure!(dates.into_iter().all(sensible), "Date invalide");
    Ok(())
}

pub fn normalize_email(email: &str) -> AppResult<String> {
    let e = email.trim().to_lowercase();
    let valid = e.len() <= 254
        && e.split_once('@').is_some_and(|(l, d)| !l.is_empty() && d.contains('.') && !d.starts_with('.'));
    if !valid {
        return Err(AppError::bad_request("Adresse e-mail invalide"));
    }
    Ok(e)
}

/// Identifiant de connexion : 2 à 32 caractères parmi lettres, chiffres, `.`, `_`, `-`.
pub fn normalize_username(u: &str) -> AppResult<String> {
    let u = u.trim().to_lowercase();
    let ok = (2..=32).contains(&u.chars().count()) && u.chars().all(|c| c.is_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if !ok {
        return Err(AppError::bad_request("Identifiant invalide (2 à 32 caractères : lettres, chiffres, . _ -)"));
    }
    Ok(u)
}

pub fn valid_color(c: &str) -> bool {
    c.len() == 7 && c.starts_with('#') && c[1..].chars().all(|ch| ch.is_ascii_hexdigit())
}

/// Ajoute une ligne au fil d'activité (affiché sur l'accueil et dans l'admin).
pub async fn log_activity(db: &Db, user_id: Option<&str>, kind: &str, summary: &str, entity_id: Option<&str>) {
    let res = sqlx::query("INSERT INTO activity (user_id, kind, summary, entity_id, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(user_id)
        .bind(kind)
        .bind(summary)
        .bind(entity_id)
        .bind(now())
        .execute(db)
        .await;
    if let Err(e) = res {
        tracing::warn!("impossible d'écrire l'activité: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_dates_of_this_world() {
        let at = |s: &str| s.parse::<DateTime<Utc>>().unwrap();
        assert!(check_dates(&[at("2026-12-29T10:00:00Z"), at("1950-01-01T00:00:00Z")]).is_ok());
        assert!(check_dates(&[at("+262142-12-31T00:00:00Z")]).is_err());
        assert!(check_dates(&[at("2101-01-01T00:00:00Z")]).is_err());
    }
}
