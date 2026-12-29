//! Appli Android (dossier `android/`) : preuve du lien entre le site et l'APK, exigée par les passkeys.

use axum::Json;
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde_json::{Value, json};
use url::Url;

const PACKAGE: &str = "dev.linv.home";

/// Empreinte SHA-256 (publique) du certificat qui signe l'APK :
/// `keytool -list -v -keystore maison.jks`.
const CERT_SHA256: &str = "3C:08:01:31:94:75:5D:E2:F8:5F:F5:B8:13:8C:6D:F9:C8:9B:F2:EE:60:53:C3:15:8A:F4:96:F0:4A:60:AF:48";

/// `GET /.well-known/assetlinks.json` : Android le lit avant d'ouvrir les liens du hub dans l'appli et de
/// lui confier les passkeys du site.
pub async fn asset_links() -> Json<Value> {
    Json(json!([{
        "relation": ["delegate_permission/common.handle_all_urls", "delegate_permission/common.get_login_creds"],
        "target": { "namespace": "android_app", "package_name": PACKAGE, "sha256_cert_fingerprints": [CERT_SHA256] },
    }]))
}

/// Origine WebAuthn de l'appli : Android signe `android:apk-key-hash:<empreinte>` au lieu de l'adresse du site.
pub fn webauthn_origin() -> anyhow::Result<Url> {
    let cert = hex::decode(CERT_SHA256.replace(':', ""))?;
    Ok(Url::parse(&format!("android:apk-key-hash:{}", URL_SAFE_NO_PAD.encode(cert)))?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn origin_survives_the_url_parser() {
        // Comparée telle quelle à celle signée par le téléphone : ni minuscules, ni échappement.
        assert_eq!(webauthn_origin().unwrap().as_str(), "android:apk-key-hash:PAgBMZR1XeL4X_W4E4xt-cib8u5gU8MVivSW8Epgr0g");
    }
}
