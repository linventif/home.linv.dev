//! Encrypted backups with Plakar (https://plakar.io), every night, into `BACKUP_DIR`.
//!
//! An admin turns them on: the hub makes up a secret phrase, shows it once, and keeps it next to the data so
//! that it can work alone at night. Backups are useless without that phrase, whoever holds the disk.
//! `home-hub restore` brings everything back, on the same server or on a new one.

use std::{
    io::{BufRead, Write},
    path::{Path, PathBuf},
    process::Stdio,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

use anyhow::{Context, bail, ensure};
use axum::{
    Json, Router,
    extract::State,
    http::StatusCode,
    routing::{get, post},
};
use chrono::{DateTime, Timelike, Utc};
use rand::Rng;
use serde::{Deserialize, Serialize};
use tokio::process::Command;

use crate::{
    auth::{AdminUser, SureAdmin},
    config::Config,
    error::{AppError, AppResult},
    push::{self, Payload},
    routes::admin::save_setting,
    state::AppState,
    util::{log_activity, now},
};

/// Local hour of the nightly backup.
const HOUR: u32 = 3;
const MIN_PHRASE: usize = 16;
/// One backup per day for a week, per week for five weeks, per month for a year.
const KEEP: [&str; 12] = ["-days", "7", "-per-day", "1", "-weeks", "5", "-per-week", "1", "-months", "12", "-per-month", "1"];
const DB: &str = "home.db";

static RUNNING: AtomicBool = AtomicBool::new(false);

#[derive(Clone, Serialize, Deserialize)]
struct Outcome {
    at: DateTime<Utc>,
    /// `null`: it worked.
    error: Option<String>,
}

#[derive(Serialize)]
struct Saved {
    id: String,
    at: DateTime<Utc>,
}

#[derive(Serialize)]
struct Status {
    on: bool,
    running: bool,
    /// What prevents backups on this server, if anything: `folder` (nowhere to write) or `tool` (no Plakar).
    missing: Option<&'static str>,
    /// Backups are already in the folder, with a phrase the hub doesn't know: a reinstalled server.
    found: bool,
    hour: u32,
    last: Option<Outcome>,
    list: Vec<Saved>,
}

/// Phrase kept next to the database.
fn key_file(c: &Config) -> PathBuf {
    c.data_dir().join("backup.key")
}

fn phrase(c: &Config) -> Option<String> {
    std::fs::read_to_string(key_file(c)).ok().map(|p| p.trim().to_string()).filter(|p| !p.is_empty())
}

/// Six groups of four, without the characters that look alike once written down: about 118 bits.
fn new_phrase() -> String {
    const LETTERS: &[u8] = b"abcdefghjkmnpqrstuvwxyz23456789";
    let mut rng = rand::thread_rng();
    let group = |rng: &mut rand::rngs::ThreadRng| (0..4).map(|_| LETTERS[rng.gen_range(0..LETTERS.len())] as char).collect::<String>();
    (0..6).map(|_| group(&mut rng)).collect::<Vec<_>>().join("-")
}

/// In a container, a folder that isn't a volume disappears with the next update: refuse it.
fn usable(dir: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let Ok(meta) = std::fs::metadata(dir) else { return false };
    let in_container = Path::new("/.dockerenv").exists();
    if !meta.is_dir() || (in_container && std::fs::metadata("/").is_ok_and(|root| root.dev() == meta.dev())) {
        return false;
    }
    let probe = dir.join(".writable");
    std::fs::write(&probe, b"").and_then(|()| std::fs::remove_file(&probe)).is_ok()
}

/// A folder of our own: the disk may hold other things, and Plakar only starts in an empty one.
fn store(c: &Config) -> PathBuf {
    c.backup_dir.join("home-hub")
}

fn store_exists(c: &Config) -> bool {
    store(c).join("CONFIG").exists()
}

/// Runs Plakar with nothing from the environment of the hub, whose passwords it doesn't need.
async fn plakar(phrase: &str, args: &[&str]) -> anyhow::Result<String> {
    let home = std::env::temp_dir().join("home-hub-plakar");
    std::fs::create_dir_all(&home)?;
    let run = |args: Vec<String>| {
        let mut c = Command::new("plakar");
        c.env_clear().env("PATH", std::env::var_os("PATH").unwrap_or_default()).env("HOME", &home).env("PLAKAR_PASSPHRASE", phrase);
        c.args(args).stdin(Stdio::null()).kill_on_drop(true);
        c.output()
    };
    // It would otherwise ask plakar.io every day whether there is an update.
    run(vec!["-disable-security-check".into()]).await.context("Plakar introuvable")?;
    let out = run(args.iter().map(|a| a.to_string()).collect()).await?;
    if out.status.success() {
        return Ok(String::from_utf8_lossy(&out.stdout).into_owned());
    }
    if out.status.code() == Some(77) {
        bail!("la phrase secrète ne correspond pas à ces sauvegardes");
    }
    let text = String::from_utf8_lossy(&out.stderr);
    bail!("Plakar : {}", text.lines().rev().find(|l| !l.trim().is_empty()).unwrap_or("erreur inconnue").trim())
}

async fn list(dir: &Path, phrase: &str) -> anyhow::Result<Vec<Saved>> {
    Ok(parse_list(&plakar(phrase, &["at", &dir.to_string_lossy(), "ls"]).await?))
}

/// « 2026-12-29T20:56:42Z   493a43c8      11 B … », newest first.
fn parse_list(text: &str) -> Vec<Saved> {
    text.lines()
        .filter_map(|line| {
            let mut words = line.split_whitespace();
            let at = words.next()?.parse().ok()?;
            Some(Saved { at, id: words.next()?.to_string() })
        })
        .collect()
}

fn link_tree(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            link_tree(&entry.path(), &target)?;
        } else if std::fs::hard_link(entry.path(), &target).is_err() {
            // Another disk, or deleted meanwhile.
            match std::fs::copy(entry.path(), &target) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e),
                _ => {}
            }
        }
    }
    Ok(())
}

/// Everything needed to start again, frozen at one instant: copying a live SQLite file would give a broken one.
async fn stage(s: &AppState) -> anyhow::Result<PathBuf> {
    let c = &s.config;
    let dir = c.data_dir().join(".snapshot");
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir)?;
    sqlx::query("VACUUM INTO ?").bind(dir.join(DB).to_string_lossy().as_ref()).execute(&s.db).await?;
    let (uploads, files, to) = (c.upload_dir.clone(), [c.vault_key_file.clone(), c.vapid_key_file.clone()], dir.clone());
    tokio::task::spawn_blocking(move || -> anyhow::Result<()> {
        if uploads.is_dir() {
            link_tree(&uploads, &to.join("uploads"))?;
        }
        for (file, name) in files.iter().zip(["vault.key", "vapid.key"]) {
            if file.exists() {
                std::fs::copy(file, to.join(name))?;
            }
        }
        Ok(())
    })
    .await??;
    Ok(dir)
}

async fn save(s: &AppState, phrase: &str) -> anyhow::Result<()> {
    let store = store(&s.config).to_string_lossy().into_owned();
    ensure!(usable(&s.config.backup_dir), "le dossier des sauvegardes n'est pas accessible");
    if !store_exists(&s.config) {
        plakar(phrase, &["at", &store, "create"]).await?;
    }
    let from = stage(s).await?;
    // Reads everything back: a backup that can't be read isn't one.
    let saved = plakar(phrase, &["at", &store, "backup", "-check", "-no-progress", &from.to_string_lossy()]).await;
    let _ = std::fs::remove_dir_all(&from);
    saved?;
    let mut prune = vec!["at", &store, "prune", "-apply"];
    prune.extend(KEEP);
    plakar(phrase, &prune).await?;
    plakar(phrase, &["at", &store, "maintenance"]).await?;
    Ok(())
}

async fn last(s: &AppState) -> Option<Outcome> {
    let text = crate::perms::setting(s, "backup_last").await.ok()??;
    serde_json::from_str(&text).ok()
}

/// One backup at a time; the second caller goes away empty-handed.
async fn run(s: &AppState) {
    let Some(phrase) = phrase(&s.config) else { return };
    if RUNNING.swap(true, Ordering::SeqCst) {
        return;
    }
    let before = last(s).await;
    let error = save(s, &phrase).await.err().map(|e| format!("{e:#}"));
    if let Some(e) = &error {
        tracing::error!("sauvegarde : {e}");
        // Once, not every night: the page of the settings keeps showing it.
        if before.is_none_or(|b| b.error.is_none()) {
            let admins = sqlx::query_scalar("SELECT id FROM users WHERE role = 'admin' AND disabled = 0").fetch_all(&s.db).await.unwrap_or_default();
            push::notify(
                s,
                admins,
                "backup",
                Payload { title: "La sauvegarde n'a pas marché".into(), body: e.clone(), url: "/admin/backups".into(), tag: "backup".into() },
            );
        }
    } else {
        tracing::info!("sauvegarde terminée dans {}", s.config.backup_dir.display());
    }
    if let Err(e) = save_setting(s, "backup_last", Outcome { at: now(), error }).await {
        tracing::warn!("sauvegarde : {}", e.message);
    }
    RUNNING.store(false, Ordering::SeqCst);
}

/// Due once a day from `HOUR`, or as soon as the server is back if it was off.
fn due(last: Option<DateTime<Utc>>, now: DateTime<Utc>, tz: chrono_tz::Tz) -> bool {
    let local = now.with_timezone(&tz);
    local.hour() >= HOUR && last.is_none_or(|l| l.with_timezone(&tz).date_naive() < local.date_naive())
}

pub fn spawn(s: AppState) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(Duration::from_secs(600));
        loop {
            tick.tick().await;
            if phrase(&s.config).is_some() && due(last(&s).await.map(|l| l.at), now(), s.config.timezone) {
                run(&s).await;
            }
        }
    });
}

pub fn router() -> Router<AppState> {
    Router::new()
        .route("/backups", get(status))
        .route("/backups/enable", post(enable))
        .route("/backups/run", post(run_now))
        .route("/backups/phrase", get(show_phrase))
}

async fn status(State(s): State<AppState>, _a: AdminUser) -> AppResult<Json<Status>> {
    let c = &s.config;
    let known = phrase(c);
    let missing = if c.house.is_some() {
        Some("hosted")
    } else if !usable(&c.backup_dir) {
        Some("folder")
    } else if !std::env::var_os("PATH").is_some_and(|p| std::env::split_paths(&p).any(|dir| dir.join("plakar").is_file())) {
        Some("tool")
    } else {
        None
    };
    let running = RUNNING.load(Ordering::SeqCst);
    let exists = store_exists(c);
    let list = match &known {
        Some(phrase) if missing.is_none() && exists && !running => list(&store(c), phrase).await.unwrap_or_default(),
        _ => vec![],
    };
    Ok(Json(Status { on: known.is_some(), running, missing, found: known.is_none() && exists, hour: HOUR, last: last(&s).await, list }))
}

#[derive(Deserialize)]
struct Enable {
    /// To carry on with backups made before: their phrase.
    phrase: Option<String>,
}

#[derive(Serialize)]
struct Phrase {
    phrase: String,
}

async fn enable(State(s): State<AppState>, AdminUser(a): AdminUser, Json(b): Json<Enable>) -> AppResult<Json<Phrase>> {
    let c = &s.config;
    if phrase(c).is_some() {
        return Err(AppError::conflict("Les sauvegardes sont déjà activées"));
    }
    crate::ensure!(usable(&c.backup_dir), "Le dossier des sauvegardes n'est pas accessible");
    let phrase = match crate::util::opt(b.phrase) {
        Some(given) => {
            crate::ensure!(given.chars().count() >= MIN_PHRASE, "Phrase secrète trop courte (16 caractères minimum)");
            if store_exists(c) {
                list(&store(c), &given).await.map_err(|e| AppError::bad_request(format!("Impossible : {e:#}")))?;
            }
            given
        }
        None => {
            crate::ensure!(!store_exists(c), "Ce dossier contient déjà des sauvegardes : donne leur phrase secrète");
            new_phrase()
        }
    };
    write_private(&key_file(c), &phrase).map_err(AppError::internal)?;
    log_activity(&s.db, Some(&a.id), "admin", "a activé les sauvegardes", None).await;
    let task = s.clone();
    tokio::spawn(async move { run(&task).await });
    Ok(Json(Phrase { phrase }))
}

fn write_private(path: &Path, text: &str) -> std::io::Result<()> {
    use std::os::unix::fs::OpenOptionsExt;
    std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?.write_all(text.as_bytes())
}

async fn run_now(State(s): State<AppState>, _a: AdminUser) -> AppResult<StatusCode> {
    crate::ensure!(phrase(&s.config).is_some(), "Active d'abord les sauvegardes");
    tokio::spawn(async move { run(&s).await });
    Ok(StatusCode::ACCEPTED)
}

/// The phrase again, for whoever lost the paper while the server still works.
async fn show_phrase(State(s): State<AppState>, SureAdmin(user): SureAdmin) -> AppResult<Json<Phrase>> {
    let phrase = phrase(&s.config).ok_or_else(|| AppError::not_found("Les sauvegardes ne sont pas activées"))?;
    log_activity(&s.db, Some(&user.id), "admin", "a relu la phrase secrète des sauvegardes", None).await;
    Ok(Json(Phrase { phrase }))
}

/// `home-hub restore [id]`, with the app stopped. What was there is set aside, never deleted.
pub async fn restore(c: &Config, id: Option<&str>) -> anyhow::Result<()> {
    let store = &store(c);
    ensure!(store_exists(c), "aucune sauvegarde dans {}", store.display());
    let phrase = match std::env::var("BACKUP_PHRASE").ok().filter(|p| !p.is_empty()).or_else(|| phrase(c)) {
        Some(p) => p,
        None => {
            print!("Phrase secrète des sauvegardes : ");
            std::io::stdout().flush()?;
            std::io::stdin().lock().lines().next().context("phrase secrète manquante")??.trim().to_string()
        }
    };
    let saved = list(store, &phrase).await?;
    for b in &saved {
        println!("{}  {}", b.id, b.at.with_timezone(&c.timezone).format("%d/%m/%Y %H:%M"));
    }
    let chosen = match id {
        Some(id) => saved.iter().find(|b| b.id == id).with_context(|| format!("pas de sauvegarde {id}"))?,
        None => saved.first().context("aucune sauvegarde")?,
    };
    let data = c.data_dir();
    std::fs::create_dir_all(&data)?;
    let fresh = data.join(".restore");
    let _ = std::fs::remove_dir_all(&fresh);
    std::fs::create_dir_all(&fresh)?;
    plakar(&phrase, &["at", &store.to_string_lossy(), "restore", "-to", &fresh.to_string_lossy(), &chosen.id]).await?;
    ensure!(fresh.join(DB).is_file(), "cette sauvegarde ne contient pas de base de données");

    let aside = data.join(format!("before-restore-{}", now().format("%Y%m%d-%H%M%S")));
    std::fs::create_dir_all(&aside)?;
    let db = c.database_file();
    // The write-ahead log belongs to the old database: left there, it would corrupt the restored one.
    for suffix in ["-wal", "-shm"] {
        let mut file = db.clone().into_os_string();
        file.push(suffix);
        set_aside(Path::new(&file), &aside)?;
    }
    for (name, target) in [(DB, db), ("uploads", c.upload_dir.clone()), ("vault.key", c.vault_key_file.clone()), ("vapid.key", c.vapid_key_file.clone())] {
        let from = fresh.join(name);
        if from.exists() {
            set_aside(&target, &aside)?;
            std::fs::rename(&from, &target).with_context(|| format!("restauration de {}", target.display()))?;
        }
    }
    let _ = std::fs::remove_dir_all(&fresh);
    // Backups go on with the same phrase.
    write_private(&key_file(c), &phrase)?;
    println!("Sauvegarde {} restaurée.", chosen.id);
    // Empty on a new server: nothing to keep.
    if std::fs::remove_dir(&aside).is_err() {
        println!("L'état précédent est dans {}.", aside.display());
    }
    Ok(())
}

fn set_aside(file: &Path, aside: &Path) -> anyhow::Result<()> {
    if let (true, Some(name)) = (file.exists(), file.file_name()) {
        std::fs::rename(file, aside.join(name)).with_context(|| format!("mise de côté de {}", file.display()))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn once_a_day_from_the_chosen_hour() {
        let tz = chrono_tz::Europe::Paris;
        let at = |t: &str| t.parse::<DateTime<Utc>>().unwrap();
        assert!(!due(None, at("2026-12-29T01:30:00Z"), tz)); // 2:30 in Paris
        assert!(due(None, at("2026-12-29T02:00:00Z"), tz));
        assert!(!due(Some(at("2026-12-29T02:00:00Z")), at("2026-12-29T22:00:00Z"), tz));
        assert!(due(Some(at("2026-12-28T20:00:00Z")), at("2026-12-29T02:10:00Z"), tz));
        // Turned on after midnight, before the usual hour: that one counts for the day.
        assert!(!due(Some(at("2026-12-28T23:30:00Z")), at("2026-12-29T02:10:00Z"), tz));
    }

    #[test]
    fn phrases_are_long_and_easy_to_copy() {
        let phrase = new_phrase();
        assert_eq!(phrase.len(), 29);
        assert!(phrase.chars().all(|c| c == '-' || (c.is_ascii_alphanumeric() && !"0o1li".contains(c))));
        assert_ne!(phrase, new_phrase());
    }

    #[test]
    fn reads_the_list_of_plakar() {
        let list = parse_list("2026-12-29T20:56:42Z   493a43c8      11 B        0s /data/.snapshot\n\nautre chose\n");
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].id, "493a43c8");
    }
}
