//! Limits on guesses: passwords, codes sent by e-mail.

use std::{
    collections::HashMap,
    net::{IpAddr, SocketAddr},
    sync::Mutex,
    time::{Duration, Instant},
};

use axum::{
    extract::{ConnectInfo, FromRequestParts},
    http::request::Parts,
};

pub const WINDOW: Duration = Duration::from_secs(15 * 60);
/// Beyond, the oldest entries are dropped: someone sending random names must not fill the memory.
const MAX_KEYS: usize = 10_000;

/// Counts tries per key over 15 minutes.
#[derive(Default)]
pub struct Throttle(Mutex<HashMap<String, (u32, Instant)>>);

/// What a try counts against: a key, and how many tries it may have.
pub type Limit = (String, u32);

impl Throttle {
    /// Counts one try against every key, before looking at the password: tries sent all at once count too.
    /// `false` when one of the keys has none left; nothing is counted then.
    pub fn attempt(&self, limits: &[Limit]) -> bool {
        let mut map = self.0.lock().unwrap();
        if map.len() >= MAX_KEYS {
            map.retain(|_, (_, since)| since.elapsed() < WINDOW);
        }
        if limits.iter().any(|(key, max)| map.get(key).is_some_and(|(n, since)| n >= max && since.elapsed() < WINDOW)) {
            return false;
        }
        for (key, _) in limits {
            if map.len() >= MAX_KEYS && !map.contains_key(key) {
                let oldest = map.iter().min_by_key(|(_, (_, since))| *since).map(|(k, _)| k.clone());
                oldest.and_then(|k| map.remove(&k));
            }
            let entry = map.entry(key.clone()).or_insert((0, Instant::now()));
            if entry.1.elapsed() >= WINDOW {
                *entry = (0, Instant::now());
            }
            entry.0 += 1;
        }
        true
    }

    /// The try was right: it no longer counts, and the first key starts afresh.
    pub fn succeeded(&self, limits: &[Limit]) {
        let mut map = self.0.lock().unwrap();
        for (i, (key, _)) in limits.iter().enumerate() {
            if i == 0 {
                map.remove(key);
            } else if let Some((n, _)) = map.get_mut(key) {
                *n = n.saturating_sub(1);
            }
        }
    }
}

/// Where a request comes from, as told by Cloudflare. The hub is only reachable through its tunnel; from the
/// home network the header could be made up, which is why accounts have a limit of their own as well.
pub struct ClientIp(pub String);

impl<S: Send + Sync> FromRequestParts<S> for ClientIp {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Self::Rejection> {
        let told = parts.headers.get("cf-connecting-ip").and_then(|v| v.to_str().ok()).and_then(|v| v.parse::<IpAddr>().ok());
        let ip = told.or_else(|| parts.extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip()));
        // One home has a whole IPv6 /64 to itself.
        Ok(Self(match ip {
            Some(IpAddr::V6(v6)) => v6.segments()[..4].iter().map(|s| format!("{s:x}")).collect::<Vec<_>>().join(":"),
            Some(ip) => ip.to_string(),
            None => "unknown".into(),
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stops_after_the_limit_and_a_right_answer_clears_only_its_own_key() {
        let t = Throttle::default();
        let limits = [("lea|1.1.1.1".to_string(), 3), ("1.1.1.1".to_string(), 5)];
        assert!((0..3).all(|_| t.attempt(&limits)));
        assert!(!t.attempt(&limits), "fourth try");
        // The same address can still try another account, twice.
        let other = [("noe|1.1.1.1".to_string(), 3), ("1.1.1.1".to_string(), 5)];
        assert!(t.attempt(&other) && t.attempt(&other));
        assert!(!t.attempt(&other), "the address has used up its tries");
        t.succeeded(&other);
        assert!(t.attempt(&other), "a right password gives its try back");
        assert!(!t.attempt(&other));
        assert!(!t.attempt(&limits));
    }

    #[test]
    fn memory_stays_bounded() {
        let t = Throttle::default();
        for i in 0..MAX_KEYS + 50 {
            t.attempt(&[(format!("x{i}"), 8)]);
        }
        assert!(t.0.lock().unwrap().len() <= MAX_KEYS);
    }
}
