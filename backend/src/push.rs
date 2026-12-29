//! Notifications Web Push (RFC 8030 / 8291 / 8292) vers les applis installées.
//!
//! Clé VAPID générée au premier démarrage (`VAPID_KEY_FILE`, à côté des données). Les envois partent en
//! tâche de fond : une action de l'utilisateur n'attend jamais les serveurs de push.

use std::path::Path;

use anyhow::Context;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::Serialize;
use web_push_native::{
    Auth, WebPushBuilder,
    jwt_simple::{algorithms::ES256KeyPair, prelude::ECDSAP256PublicKeyLike},
    p256::PublicKey,
};

use crate::{net, perms, state::AppState, util::now};

/// Événements notifiables (clé, libellé, section requise pour l'entourage).
pub const EVENTS: &[(&str, &str, &str)] = &[
    // Une alerte de la maison concerne aussi l'entourage sans accès aux commandes domotiques.
    ("iot_alert", "Alertes des appareils connectés", ""),
    ("chat", "Messages du salon", "chat"),
    ("issue_new", "Nouveau souci", "issues"),
    ("issue_assigned", "On me confie un souci", "issues"),
    ("issue_resolved", "Mon souci est réglé", "issues"),
    (
        "car_conflict",
        "Changements sur mes réservations",
        "cars",
    ),
    (
        "car_late",
        "Je n'ai pas rendu une voiture à l'heure",
        "cars",
    ),
    (
        "event_reminder",
        "Rappel 30 min avant mes événements",
        "agenda",
    ),
    (
        "shopping_started",
        "Quelqu'un commence les courses",
        "shopping",
    ),
];

pub struct Pusher {
    key: ES256KeyPair,
    pub public_key_b64: String,
    contact: String,
}

#[derive(Serialize, Clone)]
pub struct Payload {
    pub title: String,
    pub body: String,
    /// Page à ouvrir au clic.
    pub url: String,
    /// Regroupe les notifications du même sujet (la plus récente remplace l'ancienne).
    pub tag: String,
}

impl Pusher {
    pub fn load(key_file: &Path, contact_url: &str) -> anyhow::Result<Self> {
        let key = if key_file.exists() {
            let raw = hex::decode(std::fs::read_to_string(key_file)?.trim())
                .context("vapid.key invalide")?;
            ES256KeyPair::from_bytes(&raw)
                .map_err(|e| anyhow::anyhow!("vapid.key invalide: {e}"))?
        } else {
            let kp = ES256KeyPair::generate();
            if let Some(dir) = key_file.parent() {
                std::fs::create_dir_all(dir)?;
            }
            write_private(key_file, &hex::encode(kp.to_bytes()))?;
            tracing::info!("clé VAPID générée dans {}", key_file.display());
            kp
        };
        let public_key_b64 =
            URL_SAFE_NO_PAD.encode(key.public_key().public_key().to_bytes_uncompressed());
        Ok(Self {
            key,
            public_key_b64,
            contact: contact_url.to_string(),
        })
    }
}

fn write_private(path: &Path, content: &str) -> anyhow::Result<()> {
    #[cfg(unix)]
    {
        use std::{io::Write, os::unix::fs::OpenOptionsExt};
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(path)?;
        f.write_all(content.as_bytes())?;
    }
    #[cfg(not(unix))]
    std::fs::write(path, content)?;
    Ok(())
}

#[derive(sqlx::FromRow)]
struct Sub {
    id: String,
    endpoint: String,
    p256dh: String,
    auth: String,
}

/// Envoie `payload` aux destinataires qui ont activé `event` (et qui ont accès à la section).
/// N'attend pas les envois.
pub fn notify(s: &AppState, user_ids: Vec<String>, event: &'static str, payload: Payload) {
    if user_ids.is_empty() {
        return;
    }
    let s = s.clone();
    tokio::spawn(async move {
        if let Err(e) = notify_now(&s, &user_ids, event, &payload).await {
            tracing::warn!("notification {event}: {e:#}");
        }
    });
}

async fn notify_now(
    s: &AppState,
    user_ids: &[String],
    event: &str,
    payload: &Payload,
) -> anyhow::Result<()> {
    let feature = EVENTS
        .iter()
        .find(|(k, _, _)| *k == event)
        .map(|(_, _, f)| *f)
        .unwrap_or("");
    let open = |group: &'static str| async move { perms::features_for(s, group).await.map_err(|e| anyhow::anyhow!(e.message)) };
    let family_ok = event_available(feature, &open("family").await?);
    let extended_ok = event_available(feature, &open("extended").await?);
    let body = payload_bytes(event, payload)?;
    for uid in user_ids {
        let row: Option<(String, Option<bool>)> = sqlx::query_as(
            "SELECT u.member_group, (SELECT enabled FROM notification_prefs p WHERE p.user_id = u.id AND p.event = ?)
             FROM users u WHERE u.id = ? AND u.disabled = 0",
        )
        .bind(event)
        .bind(uid)
        .fetch_optional(&s.db)
        .await?;
        let Some((group, enabled)) = row else {
            continue;
        };
        if enabled == Some(false) || !(if group == "extended" { extended_ok } else { family_ok }) {
            continue;
        }
        let subs: Vec<Sub> = sqlx::query_as(
            "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?",
        )
        .bind(uid)
        .fetch_all(&s.db)
        .await?;
        for sub in subs {
            send_one(s, &sub, &body, event == "iot_alert").await;
        }
    }
    Ok(())
}

fn payload_bytes(event: &str, payload: &Payload) -> anyhow::Result<Vec<u8>> {
    let mut value = serde_json::to_value(payload)?;
    if event == "iot_alert" {
        value["requireInteraction"] = true.into();
    }
    Ok(serde_json::to_vec(&value)?)
}

/// Une section vide désigne une notification globale, visible dans les préférences de tous.
pub fn event_available(feature: &str, features: &[String]) -> bool {
    feature.is_empty() || features.iter().any(|allowed| allowed == feature)
}

/// Envoie à un abonnement ; le supprime s'il n'existe plus (404/410).
async fn send_one(s: &AppState, sub: &Sub, body: &[u8], urgent: bool) {
    let result: anyhow::Result<reqwest::StatusCode> = async {
        let ua_public =
            PublicKey::from_sec1_bytes(&URL_SAFE_NO_PAD.decode(sub.p256dh.trim_end_matches('='))?)?;
        let auth_bytes = URL_SAFE_NO_PAD.decode(sub.auth.trim_end_matches('='))?;
        anyhow::ensure!(auth_bytes.len() == 16, "clé auth invalide");
        anyhow::ensure!(net::is_push_server(&sub.endpoint.parse()?), "serveur de push inconnu");
        let builder = WebPushBuilder::new(
            sub.endpoint.parse()?,
            ua_public,
            Auth::clone_from_slice(&auth_bytes),
        );
        // Le risque reste dans l'app ; éviter une alerte push périmée plusieurs jours plus tard.
        let builder = if urgent {
            builder.with_valid_duration(std::time::Duration::from_secs(600))
        } else {
            builder
        };
        let req = builder
        .with_vapid(&s.pusher.key, &s.pusher.contact)
        .build(body.to_vec())
        .map_err(|e| anyhow::anyhow!("{e}"))?;
        let (parts, body) = req.into_parts();
        let mut rb = s
            .outside
            .post(parts.uri.to_string())
            .body(body);
        for (k, v) in parts.headers.iter() {
            rb = rb.header(k.as_str(), v.as_bytes());
        }
        // « normal » attend que le téléphone sorte de veille, parfois des heures : un rappel ou un retard de
        // voiture arriverait trop tard. Chaque message affiche une notification, « high » est donc permis.
        rb = rb.header("Urgency", "high");
        // Without the address: whoever has it can wake up the phone.
        Ok(rb.send().await.map_err(reqwest::Error::without_url)?.status())
    }
    .await;
    match result {
        Ok(st) if st.is_success() => {
            let _ = sqlx::query("UPDATE push_subscriptions SET last_used_at = ? WHERE id = ?")
                .bind(now())
                .bind(&sub.id)
                .execute(&s.db)
                .await;
        }
        Ok(st) if st.as_u16() == 404 || st.as_u16() == 410 => {
            tracing::info!("abonnement push expiré, supprimé");
            let _ = sqlx::query("DELETE FROM push_subscriptions WHERE id = ?")
                .bind(&sub.id)
                .execute(&s.db)
                .await;
        }
        Ok(st) => tracing::warn!("serveur de push: HTTP {st}"),
        Err(e) => tracing::warn!("envoi push impossible: {e:#}"),
    }
}

/// Envoi direct à un utilisateur, sans préférences (notification de test).
pub fn notify_direct(s: &AppState, user_id: String, payload: Payload) {
    let s = s.clone();
    tokio::spawn(async move {
        let body = match serde_json::to_vec(&payload) {
            Ok(b) => b,
            Err(_) => return,
        };
        let subs: Vec<Sub> = sqlx::query_as(
            "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?",
        )
        .bind(&user_id)
        .fetch_all(&s.db)
        .await
        .unwrap_or_default();
        for sub in subs {
            send_one(&s, &sub, &body, false).await;
        }
    });
}

/// Straight to the member's other devices, whatever their preferences: something changed in their account.
pub fn notify_others(s: &AppState, user_id: String, except_session: Option<String>, payload: Payload) {
    let s = s.clone();
    tokio::spawn(async move {
        let Ok(body) = serde_json::to_vec(&payload) else { return };
        let subs: Vec<Sub> = sqlx::query_as(
            "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ? AND session IS NOT ?",
        )
        .bind(&user_id)
        .bind(except_session)
        .fetch_all(&s.db)
        .await
        .unwrap_or_default();
        for sub in subs {
            send_one(&s, &sub, &body, false).await;
        }
    });
}

/// Membres actifs (hors `except`), pour les notifications « à tout le monde ».
pub async fn everyone_except(s: &AppState, except: &str) -> Vec<String> {
    sqlx::query_as::<_, (String,)>("SELECT id FROM users WHERE disabled = 0 AND id != ?")
        .bind(except)
        .fetch_all(&s.db)
        .await
        .map(|r| r.into_iter().map(|(id,)| id).collect())
        .unwrap_or_default()
}

/// Marque une notification unique (rappel, retard) ; renvoie faux si elle a déjà été envoyée.
pub async fn once(s: &AppState, key: &str) -> bool {
    sqlx::query(
        "INSERT INTO sent_notifications (key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING",
    )
    .bind(key)
    .bind(now())
    .execute(&s.db)
    .await
    .map(|r| r.rows_affected() == 1)
    .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use web_push_native::p256::SecretKey;

    #[test]
    fn iot_alerts_are_available_without_house_access() {
        let features = vec!["agenda".into(), "issues".into()];
        let (_, _, required) = EVENTS.iter().find(|(key, _, _)| *key == "iot_alert").unwrap();
        assert!(event_available(required, &features));
        assert!(event_available(required, &[]));
        assert!(!event_available("house", &features));
    }

    #[test]
    fn iot_notification_requests_interaction_and_keeps_its_destination() {
        let payload = Payload { title: "🚨 Risque de débordement de la douche".into(), body: "Pompe Douche : eau haute".into(), url: "/#iot-alert-123".into(), tag: "iot-alert:123".into() };
        let alert: serde_json::Value = serde_json::from_slice(&payload_bytes("iot_alert", &payload).unwrap()).unwrap();
        assert_eq!(alert["requireInteraction"], true);
        assert_eq!(alert["url"], "/#iot-alert-123");
        assert_eq!(alert["tag"], "iot-alert:123");
        let normal: serde_json::Value = serde_json::from_slice(&payload_bytes("issue_new", &payload).unwrap()).unwrap();
        assert!(normal.get("requireInteraction").is_none());
    }

    #[test]
    fn message_encrypted_for_the_phone_and_signed() {
        let dir = std::env::temp_dir().join(format!("vapid-test-{}", uuid::Uuid::new_v4()));
        let p = Pusher::load(&dir.join("vapid.key"), "https://home.example").unwrap();
        // Clé publique VAPID au format attendu par pushManager.subscribe (point P-256 non compressé).
        assert_eq!(URL_SAFE_NO_PAD.decode(&p.public_key_b64).unwrap().len(), 65);
        // La clé est conservée d'un démarrage à l'autre (sinon tous les abonnements seraient perdus).
        assert_eq!(
            Pusher::load(&dir.join("vapid.key"), "https://home.example")
                .unwrap()
                .public_key_b64,
            p.public_key_b64
        );

        // « Téléphone » : sa paire de clés et son secret d'authentification.
        let phone = SecretKey::from_slice(&[7u8; 32]).unwrap();
        let auth = Auth::clone_from_slice(&[3u8; 16]);
        let req = WebPushBuilder::new(
            "https://fcm.googleapis.com/fcm/send/abc".parse().unwrap(),
            phone.public_key(),
            auth,
        )
        .with_vapid(&p.key, &p.contact)
        .build(br#"{"title":"Coucou"}"#.to_vec())
        .unwrap();
        let authz = req
            .headers()
            .get("authorization")
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        assert!(authz.starts_with("vapid t="), "{authz}");
        assert_eq!(req.headers().get("content-encoding").unwrap(), "aes128gcm");
        let body = req.into_body();
        assert!(
            !body.windows(6).any(|w| w == b"Coucou"),
            "le contenu doit être chiffré"
        );
        let plain = web_push_native::decrypt(body, &phone, &auth).unwrap();
        assert_eq!(plain, br#"{"title":"Coucou"}"#);
        let _ = std::fs::remove_dir_all(dir);
    }
}
