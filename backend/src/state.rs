use std::{
    collections::{HashMap, VecDeque},
    ops::Deref,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use chrono::{DateTime, Utc};
use serde::Serialize;
use webauthn_rs::prelude::*;

use crate::{config::Config, crypto::Vault, mail::Mailer, push::Pusher};

pub type Db = sqlx::SqlitePool;

pub enum Challenge {
    Register { user_id: String, name: String, state: PasskeyRegistration },
    Login(DiscoverableAuthentication),
    Verify { user_id: String, state: PasskeyAuthentication },
}

#[derive(Clone, Serialize)]
pub struct RequestLogEntry {
    pub at: DateTime<Utc>,
    pub method: String,
    pub path: String,
    pub status: u16,
    pub duration_ms: u64,
}

pub struct Inner {
    pub db: Db,
    pub config: Config,
    pub webauthn: Webauthn,
    pub mailer: Mailer,
    pub vault: Vault,
    pub pusher: Pusher,
    pub http: reqwest::Client,
    pub started_at: DateTime<Utc>,
    challenges: Mutex<HashMap<String, (Instant, Challenge)>>,
    login_failures: Mutex<HashMap<String, (u32, Instant)>>,
    pub requests: Mutex<VecDeque<RequestLogEntry>>,
}

#[derive(Clone)]
pub struct AppState(Arc<Inner>);

impl Deref for AppState {
    type Target = Inner;
    fn deref(&self) -> &Inner {
        &self.0
    }
}

const CHALLENGE_TTL: Duration = Duration::from_secs(300);
const LOCKOUT_AFTER: u32 = 8;
const LOCKOUT_FOR: Duration = Duration::from_secs(15 * 60);
pub const REQUEST_LOG_SIZE: usize = 300;

impl AppState {
    pub fn new(db: Db, config: Config, webauthn: Webauthn, mailer: Mailer, vault: Vault, pusher: Pusher) -> Self {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .user_agent(concat!("home-hub/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("client HTTP");
        Self(Arc::new(Inner {
            db,
            config,
            webauthn,
            mailer,
            vault,
            pusher,
            http,
            started_at: Utc::now(),
            challenges: Mutex::new(HashMap::new()),
            login_failures: Mutex::new(HashMap::new()),
            requests: Mutex::new(VecDeque::with_capacity(REQUEST_LOG_SIZE)),
        }))
    }

    pub fn put_challenge(&self, id: String, c: Challenge) {
        let mut map = self.challenges.lock().unwrap();
        map.retain(|_, (t, _)| t.elapsed() < CHALLENGE_TTL);
        map.insert(id, (Instant::now(), c));
    }

    pub fn take_challenge(&self, id: &str) -> Option<Challenge> {
        let mut map = self.challenges.lock().unwrap();
        map.remove(id).filter(|(t, _)| t.elapsed() < CHALLENGE_TTL).map(|(_, c)| c)
    }

    /// Vrai si trop d'échecs récents pour cette clé (e-mail) : connexion refusée temporairement.
    pub fn is_locked(&self, key: &str) -> bool {
        let map = self.login_failures.lock().unwrap();
        map.get(key).is_some_and(|(n, t)| *n >= LOCKOUT_AFTER && t.elapsed() < LOCKOUT_FOR)
    }

    pub fn record_failure(&self, key: &str) {
        let mut map = self.login_failures.lock().unwrap();
        let entry = map.entry(key.to_string()).or_insert((0, Instant::now()));
        if entry.1.elapsed() >= LOCKOUT_FOR {
            *entry = (0, Instant::now());
        }
        entry.0 += 1;
        entry.1 = Instant::now();
    }

    pub fn clear_failures(&self, key: &str) {
        self.login_failures.lock().unwrap().remove(key);
    }

    pub fn log_request(&self, e: RequestLogEntry) {
        let mut q = self.requests.lock().unwrap();
        if q.len() >= REQUEST_LOG_SIZE {
            q.pop_front();
        }
        q.push_back(e);
    }
}
