use std::{
    collections::{HashMap, VecDeque},
    ops::Deref,
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use chrono::{DateTime, Utc};
use serde::Serialize;
use webauthn_rs::prelude::*;

use crate::{config::Config, crypto::Vault, mail::Mailer, push::Pusher, throttle::Throttle};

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
    /// For the connected home, chosen by an admin and usually on the home network.
    pub http: reqwest::Client,
    /// For addresses given by members: only reaches the internet.
    pub outside: reqwest::Client,
    pub throttle: Throttle,
    /// Checking a password takes a lot of memory: only a few at a time.
    pub hashing: tokio::sync::Semaphore,
    pub started_at: DateTime<Utc>,
    challenges: Mutex<HashMap<String, (Instant, Challenge)>>,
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
/// Anyone can ask for a challenge; beyond this many, the oldest are dropped.
const MAX_CHALLENGES: usize = 2_000;
pub const REQUEST_LOG_SIZE: usize = 300;

fn nearby() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(concat!("home-hub/", env!("CARGO_PKG_VERSION")))
        .build()
        .expect("HTTP client")
}

impl AppState {
    pub fn new(db: Db, config: Config, webauthn: Webauthn, mailer: Mailer, vault: Vault, pusher: Pusher) -> Self {
        let on_home_network = config.house.is_none();
        let http = if on_home_network { nearby() } else { crate::net::outside() };
        Self(Arc::new(Inner {
            db,
            config,
            webauthn,
            mailer,
            vault,
            pusher,
            http,
            outside: crate::net::outside(),
            throttle: Throttle::default(),
            hashing: tokio::sync::Semaphore::new(2),
            started_at: Utc::now(),
            challenges: Mutex::new(HashMap::new()),
            requests: Mutex::new(VecDeque::with_capacity(REQUEST_LOG_SIZE)),
        }))
    }

    pub fn new_token(&self) -> String {
        let secret = crate::util::random_token();
        match &self.config.house {
            Some(code) => format!("{code}{}{secret}", crate::houses::HOUSE_SEPARATOR),
            None => secret,
        }
    }

    pub fn put_challenge(&self, id: String, c: Challenge) {
        let mut map = self.challenges.lock().unwrap();
        map.retain(|_, (t, _)| t.elapsed() < CHALLENGE_TTL);
        if map.len() >= MAX_CHALLENGES {
            let oldest = map.iter().min_by_key(|(_, (t, _))| *t).map(|(id, _)| id.clone());
            oldest.and_then(|id| map.remove(&id));
        }
        map.insert(id, (Instant::now(), c));
    }

    pub fn take_challenge(&self, id: &str) -> Option<Challenge> {
        let mut map = self.challenges.lock().unwrap();
        map.remove(id).filter(|(t, _)| t.elapsed() < CHALLENGE_TTL).map(|(_, c)| c)
    }

    pub fn log_request(&self, e: RequestLogEntry) {
        let mut q = self.requests.lock().unwrap();
        if q.len() >= REQUEST_LOG_SIZE {
            q.pop_front();
        }
        q.push_back(e);
    }
}
