//! Groupes de membres et sections accessibles.
//!
//! - `family` : accès à tout.
//! - `extended` (entourage) : seulement les sections listées dans le réglage `extended_features`.
//! Le contrôle se fait dans l'extracteur `CurrentUser` à partir du chemin de la requête.

use crate::{error::AppResult, state::AppState};

pub const FEATURES: &[&str] = &["cars", "agenda", "chores", "rules", "shopping", "inventory", "notes", "issues", "share", "vault", "house"];
pub const DEFAULT_EXTENDED: &[&str] = &["agenda", "shopping", "notes", "issues", "share"];

/// Section d'une route d'API (premier segment du chemin, avec ou sans le préfixe /api).
/// `None` : route toujours accessible (accueil, compte, connexion…).
pub fn feature_for_path(path: &str) -> Option<&'static str> {
    let p = path.strip_prefix("/api").unwrap_or(path);
    let first = p.trim_start_matches('/').split('/').next().unwrap_or("");
    Some(match first {
        "cars" | "trips" | "car-reasons" | "car-notifications" => "cars",
        "events" | "calendar" => "agenda",
        "chores" => "chores",
        "rules" => "rules",
        "shopping" => "shopping",
        "inventory" => "inventory",
        "notes" => "notes",
        "issues" => "issues",
        "clips" => "share",
        "vault" => "vault",
        "home" | "devices" => "house",
        _ => return None,
    })
}

/// Section correspondant à une ligne du fil d'activité (`None` : jamais montrée à l'étendu).
pub fn feature_for_activity(kind: &str) -> Option<&'static str> {
    Some(match kind {
        "car" => "cars",
        "event" => "agenda",
        "chore" => "chores",
        "rule" => "rules",
        "shopping" => "shopping",
        "note" => "notes",
        "issue" => "issues",
        "clip" => "share",
        "device" => "house",
        _ => return None,
    })
}

pub async fn extended_features(s: &AppState) -> AppResult<Vec<String>> {
    let v: Option<(String,)> = sqlx::query_as("SELECT value FROM settings WHERE key = 'extended_features'").fetch_optional(&s.db).await?;
    Ok(match v.and_then(|(v,)| serde_json::from_str::<Vec<String>>(&v).ok()) {
        Some(list) => list.into_iter().filter(|f| FEATURES.contains(&f.as_str())).collect(),
        None => DEFAULT_EXTENDED.iter().map(|s| s.to_string()).collect(),
    })
}

/// Sections accessibles à un groupe.
pub async fn features_for(s: &AppState, group: &str) -> AppResult<Vec<String>> {
    if group == "extended" { extended_features(s).await } else { Ok(FEATURES.iter().map(|s| s.to_string()).collect()) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths() {
        assert_eq!(feature_for_path("/api/cars/123/take"), Some("cars"));
        assert_eq!(feature_for_path("/trips"), Some("cars"));
        assert_eq!(feature_for_path("/api/car-reasons/work"), Some("cars"));
        assert_eq!(feature_for_path("/car-notifications/123/read"), Some("cars"));
        assert_eq!(feature_for_path("/calendar/feeds"), Some("agenda"));
        assert_eq!(feature_for_path("/api/chores/123/complete"), Some("chores"));
        assert_eq!(feature_for_path("/api/rules/parking-reverse"), Some("rules"));
        assert_eq!(feature_for_activity("chore"), Some("chores"));
        assert_eq!(feature_for_activity("rule"), Some("rules"));
        assert_eq!(feature_for_path("/api/vault/x/secret"), Some("vault"));
        assert_eq!(feature_for_path("/devices"), Some("house"));
        assert_eq!(feature_for_path("/api/dashboard"), None);
        assert_eq!(feature_for_path("/iot-alerts"), None);
        assert_eq!(feature_for_path("/api/iot-alerts/123/resolve"), None);
        assert_eq!(feature_for_path("/account/passkeys"), None);
    }
}
