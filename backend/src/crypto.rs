//! Chiffrement des secrets du coffre (XChaCha20-Poly1305).
//!
//! Clé : `VAULT_KEY` (n'importe quelle chaîne longue, dérivée en SHA-256) si définie, sinon un fichier
//! `vault.key` créé au premier démarrage à côté des données. Une fuite de la seule base SQLite (sauvegarde
//! téléchargée, copie…) ne révèle donc pas les mots de passe.

use std::path::Path;

use anyhow::Context;
use base64::{Engine, engine::general_purpose::STANDARD};
use chacha20poly1305::{
    XChaCha20Poly1305, XNonce,
    aead::{Aead, Generate, Key, KeyInit},
};
use rand::RngCore;
use sha2::{Digest, Sha256};

#[derive(Clone)]
pub struct Vault {
    cipher: XChaCha20Poly1305,
}

impl Vault {
    pub fn load(env_key: Option<&str>, key_file: &Path) -> anyhow::Result<Self> {
        let raw: [u8; 32] = match env_key {
            Some(k) => {
                anyhow::ensure!(k.len() >= 16, "VAULT_KEY trop courte (16 caractères minimum)");
                Sha256::digest(k.as_bytes()).into()
            }
            None => {
                if key_file.exists() {
                    let hex_key = std::fs::read_to_string(key_file).with_context(|| format!("lecture de {}", key_file.display()))?;
                    let bytes = hex::decode(hex_key.trim()).context("vault.key invalide")?;
                    bytes.try_into().map_err(|_| anyhow::anyhow!("vault.key doit faire 32 octets"))?
                } else {
                    let mut k = [0u8; 32];
                    rand::thread_rng().fill_bytes(&mut k);
                    if let Some(dir) = key_file.parent() {
                        std::fs::create_dir_all(dir)?;
                    }
                    write_private(key_file, &hex::encode(k))?;
                    tracing::info!("clé du coffre générée dans {}", key_file.display());
                    k
                }
            }
        };
        Ok(Self { cipher: XChaCha20Poly1305::new(&Key::<XChaCha20Poly1305>::from(raw)) })
    }

    /// base64(nonce de 24 octets ‖ texte chiffré + tag)
    pub fn encrypt(&self, plain: &str) -> anyhow::Result<String> {
        let nonce = XNonce::generate();
        let ct = self.cipher.encrypt(&nonce, plain.as_bytes()).map_err(|_| anyhow::anyhow!("chiffrement impossible"))?;
        let mut out = nonce.to_vec();
        out.extend_from_slice(&ct);
        Ok(STANDARD.encode(out))
    }

    pub fn decrypt(&self, data: &str) -> anyhow::Result<String> {
        let bytes = STANDARD.decode(data).context("secret illisible")?;
        anyhow::ensure!(bytes.len() > 24, "secret tronqué");
        let nonce = XNonce::try_from(&bytes[..24]).map_err(|_| anyhow::anyhow!("nonce invalide"))?;
        let plain = self
            .cipher
            .decrypt(&nonce, &bytes[24..])
            .map_err(|_| anyhow::anyhow!("déchiffrement impossible (clé du coffre changée ?)"))?;
        Ok(String::from_utf8(plain)?)
    }
}

fn write_private(path: &Path, content: &str) -> anyhow::Result<()> {
    #[cfg(unix)]
    {
        use std::{io::Write, os::unix::fs::OpenOptionsExt};
        let mut f = std::fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(path)?;
        f.write_all(content.as_bytes())?;
        Ok(())
    }
    #[cfg(not(unix))]
    {
        std::fs::write(path, content)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_and_tamper() {
        let dir = std::env::temp_dir().join(format!("vault-test-{}", uuid::Uuid::new_v4()));
        let v = Vault::load(None, &dir.join("vault.key")).unwrap();
        let enc = v.encrypt("motdepasse-wifi").unwrap();
        assert_ne!(enc, "motdepasse-wifi");
        assert_eq!(v.decrypt(&enc).unwrap(), "motdepasse-wifi");
        // Même fichier de clé → même clé.
        let v2 = Vault::load(None, &dir.join("vault.key")).unwrap();
        assert_eq!(v2.decrypt(&enc).unwrap(), "motdepasse-wifi");
        // Autre clé → refus.
        let other = Vault::load(Some("une-autre-cle-tres-longue"), &dir.join("x")).unwrap();
        assert!(other.decrypt(&enc).is_err());
        let _ = std::fs::remove_dir_all(dir);
    }
}
