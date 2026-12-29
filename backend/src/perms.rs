//! Groupes de membres et sections accessibles.
//!
//! - `family` : accès à tout.
//! - `extended` (entourage) : seulement les sections listées dans le réglage `extended_features`.
//! Le contrôle se fait dans l'extracteur `CurrentUser` à partir du chemin de la requête.

use crate::{
    error::{AppError, AppResult},
    state::AppState,
};

pub const FEATURES: &[&str] = &["cars", "agenda", "chores", "rules", "shopping", "inventory", "notes", "issues", "share", "vault", "chat", "house"];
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
        "chat" => "chat",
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

/// Rooms of the house shown on the home screen, in their default order, with the sections they hold.
pub const ROOMS: &[(&str, &[&str])] = &[
    ("agenda", &["agenda"]),
    ("shopping", &["shopping", "inventory"]),
    ("todo", &["chores", "issues"]),
    ("chat", &["chat"]),
    ("cars", &["cars"]),
    ("infos", &["notes", "rules", "vault", "share"]),
];
pub const ROOFS: &[&str] = &["pitched", "flat"];

pub async fn setting(s: &AppState, key: &str) -> AppResult<Option<String>> {
    Ok(sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(&s.db).await?)
}

/// Sections the admin switched off for the whole family.
pub async fn disabled_features(s: &AppState) -> AppResult<Vec<String>> {
    Ok(setting(s, "disabled_features").await?.and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default())
}

/// Chosen order first, then any room it does not mention (added by an update).
pub fn ordered_rooms(chosen: &[String]) -> Vec<&'static str> {
    let mut rooms: Vec<&'static str> = chosen.iter().filter_map(|c| ROOMS.iter().find(|(id, _)| id == c).map(|(id, _)| *id)).collect();
    for (id, _) in ROOMS {
        if !rooms.contains(id) {
            rooms.push(id);
        }
    }
    let mut seen = std::collections::HashSet::new();
    rooms.retain(|id| seen.insert(*id));
    rooms
}

#[derive(serde::Serialize)]
pub struct House {
    /// Every room, most important first. A room without any accessible section is not drawn.
    pub rooms: Vec<&'static str>,
    pub roof: String,
    /// How the home screen is drawn. The app falls back to its default when it does not know this style.
    pub style: String,
    /// Connected equipment that exists here: `pool`, `garden`, `solar` or `sensor`.
    pub equipment: Vec<&'static str>,
    /// Without any car, there is no garage.
    pub has_cars: bool,
    /// An admin has already gone through the first setup.
    pub ready: bool,
    /// Icon of the app for everyone. `None`: the season and the holidays decide.
    pub icon: Option<String>,
}

pub async fn house(s: &AppState) -> AppResult<House> {
    let chosen: Vec<String> = setting(s, "room_order").await?.and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default();
    let roof = setting(s, "roof").await?.filter(|r| ROOFS.contains(&r.as_str())).unwrap_or_else(|| "pitched".into());
    let style = setting(s, "home_style").await?.filter(|v| valid_slug(v)).unwrap_or_else(|| "house".into());
    let has_cars = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM cars WHERE archived = 0)").fetch_one(&s.db).await?;
    let ready = setting(s, "house_ready").await?.is_some();
    let icon = setting(s, "app_icon").await?.filter(|v| valid_slug(v));
    Ok(House { rooms: ordered_rooms(&chosen), roof, style, equipment: equipment(s).await?, has_cars, ready, icon })
}

/// Home styles and car shapes are drawn by the app: here, only the shape of the name is checked.
pub fn valid_slug(v: &str) -> bool {
    (1..=30).contains(&v.len()) && v.bytes().all(|c| c.is_ascii_lowercase() || c == b'-')
}

async fn equipment(s: &AppState) -> AppResult<Vec<&'static str>> {
    let iot = setting(s, "iot_api_url").await?.filter(|u| !u.is_empty()).is_some() || s.config.iot_api_url.is_some();
    let kinds: Vec<String> = sqlx::query_scalar("SELECT DISTINCT kind FROM devices WHERE disabled = 0").fetch_all(&s.db).await?;
    let mut list = if iot { vec!["pool"] } else { vec![] };
    for kind in kinds {
        let drawn = match kind.as_str() { "pool" => "pool", "garden" => "garden", "solar" | "energy" => "solar", _ => "sensor" };
        if !list.contains(&drawn) {
            list.push(drawn);
        }
    }
    Ok(list)
}

/// Sections open to a group, without those switched off by the admin.
/// The connected home only exists once there is a device.
pub async fn features_for(s: &AppState, group: &str) -> AppResult<Vec<String>> {
    let mut list: Vec<String> = if group == "extended" { extended_features(s).await? } else { FEATURES.iter().map(|s| s.to_string()).collect() };
    let off = disabled_features(s).await?;
    list.retain(|f| !off.contains(f));
    if list.iter().any(|f| f == "house") && equipment(s).await?.is_empty() {
        list.retain(|f| f != "house");
    }
    Ok(list)
}

/// Refuses a section switched off by the admin, or not open to the member's group.
pub async fn check(s: &AppState, group: &str, feature: &str) -> AppResult<()> {
    if disabled_features(s).await?.iter().any(|f| f == feature) {
        return Err(AppError::forbidden("Cette section est désactivée").with_code("forbidden_section"));
    }
    if group == "extended" && !extended_features(s).await?.iter().any(|f| f == feature) {
        return Err(AppError::forbidden("Cette section est réservée à la famille").with_code("forbidden_section"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rooms_keep_the_chosen_order_and_never_get_lost() {
        let order = ordered_rooms(&["cars".into(), "unknown".into(), "todo".into(), "cars".into()]);
        assert_eq!(order, ["cars", "todo", "agenda", "shopping", "chat", "infos"]);
        let mut held: Vec<&str> = ROOMS.iter().flat_map(|(_, f)| f.iter().copied()).chain(["house"]).collect();
        held.sort();
        let mut all = FEATURES.to_vec();
        all.sort();
        assert_eq!(held, all, "every section belongs to one room");
    }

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
        assert_eq!(feature_for_path("/api/chat/read"), Some("chat"));
        assert_eq!(feature_for_path("/devices"), Some("house"));
        assert_eq!(feature_for_path("/api/dashboard"), None);
        assert_eq!(feature_for_path("/iot-alerts"), None);
        assert_eq!(feature_for_path("/api/iot-alerts/123/resolve"), None);
        assert_eq!(feature_for_path("/account/passkeys"), None);
        // Setting up a device stays possible while the section is closed.
        assert_eq!(feature_for_path("/api/admin/devices"), None);
    }
}
