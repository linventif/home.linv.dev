use std::{net::SocketAddr, path::PathBuf};

use anyhow::{Context, bail};
use chrono_tz::Tz;
use url::Url;

#[derive(Clone, Debug)]
pub struct SmtpConfig {
    pub host: String,
    pub port: u16,
    pub username: Option<String>,
    pub password: Option<String>,
    pub from: String,
    /// `starttls` (587), `tls` (465) ou `none` (relais local).
    pub security: String,
}

#[derive(Clone, Debug)]
pub struct Config {
    pub bind: SocketAddr,
    pub database_url: String,
    /// URL publique vue par le navigateur (sert d'origine WebAuthn et décide du cookie `Secure`).
    pub public_url: Url,
    pub extra_origins: Vec<Url>,
    pub static_dir: Option<PathBuf>,
    /// Dossier des fichiers partagés (photos…).
    pub upload_dir: PathBuf,
    pub vault_key: Option<String>,
    pub vault_key_file: PathBuf,
    pub vapid_key_file: PathBuf,
    /// Where the encrypted backups go: another disk, a network drive…
    pub backup_dir: PathBuf,
    pub plugins_dir: Option<PathBuf>,
    pub admin_username: String,
    pub admin_email: Option<String>,
    /// Connexion par code e-mail (par défaut : seulement si SMTP est configuré).
    pub email_login: bool,
    pub admin_name: String,
    pub admin_password: Option<String>,
    pub smtp: Option<SmtpConfig>,
    pub iot_api_url: Option<Url>,
    pub timezone: Tz,
    pub session_days: i64,
    pub app_name: String,
}

fn var(key: &str) -> Option<String> {
    std::env::var(key).ok().map(|v| v.trim().to_string()).filter(|v| !v.is_empty())
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let public_url: Url = var("PUBLIC_URL")
            .unwrap_or_else(|| "http://localhost:5173".into())
            .parse()
            .context("PUBLIC_URL invalide")?;
        if public_url.host_str().is_none() {
            bail!("PUBLIC_URL doit contenir un hôte");
        }

        let extra_origins = var("EXTRA_ORIGINS")
            .map(|v| {
                v.split(',')
                    .filter(|s| !s.trim().is_empty())
                    .map(|s| s.trim().parse::<Url>().with_context(|| format!("EXTRA_ORIGINS: {s}")))
                    .collect::<anyhow::Result<Vec<_>>>()
            })
            .transpose()?
            .unwrap_or_default();

        let static_dir = var("STATIC_DIR").map(PathBuf::from).or_else(|| {
            let p = PathBuf::from("../frontend/dist");
            p.is_dir().then_some(p)
        });

        let smtp = match var("SMTP_HOST") {
            Some(host) => Some(SmtpConfig {
                security: var("SMTP_SECURITY").unwrap_or_else(|| "starttls".into()),
                port: var("SMTP_PORT").map(|p| p.parse()).transpose().context("SMTP_PORT")?.unwrap_or(587),
                username: var("SMTP_USERNAME"),
                password: var("SMTP_PASSWORD"),
                from: var("SMTP_FROM").context("SMTP_FROM est requis quand SMTP_HOST est défini")?,
                host,
            }),
            None => None,
        };

        let timezone: Tz = var("TZ_NAME")
            .unwrap_or_else(|| "Europe/Paris".into())
            .parse()
            .map_err(|e| anyhow::anyhow!("TZ_NAME invalide: {e}"))?;

        let email_login = match var("EMAIL_LOGIN").as_deref() {
            Some("true" | "1") => true,
            Some("false" | "0") => false,
            _ => smtp.is_some(),
        };

        Ok(Self {
            email_login,
            bind: var("BIND_ADDR").unwrap_or_else(|| "0.0.0.0:8080".into()).parse().context("BIND_ADDR")?,
            database_url: var("DATABASE_URL").unwrap_or_else(|| "sqlite://data/home.db".into()),
            public_url,
            extra_origins,
            static_dir,
            upload_dir: var("UPLOAD_DIR").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("data/uploads")),
            vault_key: var("VAULT_KEY"),
            vapid_key_file: var("VAPID_KEY_FILE").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("data/vapid.key")),
            vault_key_file: var("VAULT_KEY_FILE").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("data/vault.key")),
            backup_dir: var("BACKUP_DIR").map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/backups")),
            admin_username: var("ADMIN_USERNAME").unwrap_or_else(|| "admin".into()),
            admin_email: var("ADMIN_EMAIL"),
            admin_name: var("ADMIN_NAME").unwrap_or_else(|| "Admin".into()),
            admin_password: var("ADMIN_PASSWORD"),
            smtp,
            iot_api_url: var("IOT_API_URL").map(|u| u.parse()).transpose().context("IOT_API_URL")?,
            timezone,
            session_days: var("SESSION_DAYS").map(|d| d.parse()).transpose().context("SESSION_DAYS")?.unwrap_or(90),
            plugins_dir: plugins_dir(),
            app_name: var("APP_NAME").unwrap_or_else(|| "Maison".into()),
        })
    }

    pub fn database_file(&self) -> PathBuf {
        let path = self.database_url.trim_start_matches("sqlite:").trim_start_matches("//");
        PathBuf::from(path.split('?').next().unwrap_or(path))
    }

    /// Folder of the database, where the hub keeps its keys.
    pub fn data_dir(&self) -> PathBuf {
        self.database_file().parent().filter(|p| !p.as_os_str().is_empty()).map_or_else(|| PathBuf::from("."), PathBuf::from)
    }

    pub fn secure_cookies(&self) -> bool {
        self.public_url.scheme() == "https"
    }

    pub fn rp_id(&self) -> &str {
        self.public_url.host_str().unwrap_or("localhost")
    }
}

fn plugins_dir() -> Option<PathBuf> {
    let several_houses = matches!(var("HOSTED").as_deref(), Some("true" | "1"));
    (!several_houses).then(|| var("PLUGINS_DIR").map_or_else(|| PathBuf::from("data/plugins"), PathBuf::from))
}
