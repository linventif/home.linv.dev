//! Requests to addresses that come from members (calendar feeds) or from their phones (push servers).
//!
//! The hub sits inside the home network: without this filter, a member could make it read the router, another
//! server, or itself. Only public addresses are reachable, checked on the very address that gets connected to, so
//! that a name cannot change its mind between the check and the request.

use std::{
    net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr},
    sync::Arc,
    time::Duration,
};

use reqwest::{
    dns::{Addrs, Name, Resolve, Resolving},
    redirect::Policy,
};
use url::{Host, Url};

const MAX_REDIRECTS: usize = 5;

/// An address of the internet, not of this server or of the home network.
pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => is_public_v4(ip),
        IpAddr::V6(ip) => is_public_v6(ip),
    }
}

fn is_public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(ip.is_private()
        || ip.is_loopback()
        || ip.is_link_local()
        || ip.is_multicast()
        || ip.is_documentation()
        || a == 0
        || a >= 240
        || (a == 100 && (64..128).contains(&b)) // shared by the customers of a provider, also used by VPNs
        || (a == 192 && b == 0 && c == 0)
        || (a == 198 && (b == 18 || b == 19)))
}

fn is_public_v6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    let embedded = |hi: u16, lo: u16| Ipv4Addr::from((u32::from(hi) << 16) | u32::from(lo));
    if let Some(v4) = ip.to_ipv4_mapped() {
        return is_public_v4(v4);
    }
    // NAT64: the IPv4 address is at the end.
    if s[..6] == [0x64, 0xff9b, 0, 0, 0, 0] {
        return is_public_v4(embedded(s[6], s[7]));
    }
    // Global addresses all start with 2 or 3; 2001::/32 (Teredo), 2002::/16 (6to4) hide an IPv4 address.
    (s[0] & 0xe000) == 0x2000 && s[0] != 0x2002 && !(s[0] == 0x2001 && (s[1] == 0 || s[1] == 0xdb8))
}

/// A host written as a number never goes through name resolution, so it is checked here.
pub fn may_reach(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && match url.host() {
            Some(Host::Ipv4(ip)) => is_public_v4(ip),
            Some(Host::Ipv6(ip)) => is_public_v6(ip),
            Some(Host::Domain(_)) => true,
            None => false,
        }
}

struct PublicOnly;

impl Resolve for PublicOnly {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let found: Vec<SocketAddr> = tokio::net::lookup_host((name.as_str(), 0)).await?.filter(|a| is_public(a.ip())).collect();
            if found.is_empty() {
                return Err("no public address".into());
            }
            Ok(Box::new(found.into_iter()) as Addrs)
        })
    }
}

/// Client for addresses the hub did not choose itself.
pub fn outside() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(concat!("home-hub/", env!("CARGO_PKG_VERSION")))
        // A proxy would resolve the names in our place.
        .no_proxy()
        .dns_resolver(Arc::new(PublicOnly))
        .redirect(Policy::custom(|attempt| {
            if attempt.previous().len() > MAX_REDIRECTS || !may_reach(attempt.url()) { attempt.stop() } else { attempt.follow() }
        }))
        .build()
        .expect("HTTP client")
}

/// Reads the answer without ever holding more than `max` bytes.
pub async fn read_limited(mut response: reqwest::Response, max: usize) -> anyhow::Result<Vec<u8>> {
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(reqwest::Error::without_url)? {
        anyhow::ensure!(body.len() + chunk.len() <= max, "calendrier trop volumineux");
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

/// Push servers of the browsers and phones. Anything else is not a subscription.
pub fn is_push_server(url: &Url) -> bool {
    let Some(Host::Domain(host)) = url.host() else { return false };
    url.scheme() == "https"
        && url.port().is_none()
        && (["fcm.googleapis.com", "updates.push.services.mozilla.com"].contains(&host)
            || [".push.apple.com", ".notify.windows.com"].iter().any(|end| host.ends_with(end)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(s: &str) -> Url {
        s.parse().unwrap()
    }

    #[test]
    fn home_network_is_out_of_reach() {
        for ip in [
            "127.0.0.1", "10.0.0.4", "192.168.1.1", "172.16.0.1", "169.254.169.254", "100.100.1.1", "0.0.0.0", "224.0.0.1", "255.255.255.255",
            "::1", "::", "fe80::1", "fd00::1", "::ffff:192.168.1.1", "64:ff9b::10.0.0.1", "2002:c0a8:0101::1", "ff02::1",
        ] {
            assert!(!is_public(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["1.1.1.1", "172.15.0.1", "100.128.0.1", "2606:4700::1111", "::ffff:1.1.1.1"] {
            assert!(is_public(ip.parse().unwrap()), "{ip}");
        }
        // Every way to write 127.0.0.1 in a link.
        for link in ["http://127.0.0.1/", "http://2130706433/", "http://0x7f.1/", "http://[::1]:8080/", "http://[::ffff:7f00:1]/", "file:///etc/passwd"] {
            assert!(!may_reach(&url(link)), "{link}");
        }
        assert!(may_reach(&url("https://calendar.google.com/x.ics")));
    }

    #[tokio::test]
    async fn names_that_lead_home_are_refused() {
        let server = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = server.local_addr().unwrap().port();
        let visited = tokio::time::timeout(Duration::from_millis(300), server.accept());
        let (visited, answer) = tokio::join!(visited, outside().get(format!("http://localhost:{port}/")).send());
        assert!(answer.is_err());
        assert!(visited.is_err(), "nothing may reach the local server");
    }

    #[test]
    fn push_servers() {
        for ok in ["https://fcm.googleapis.com/fcm/send/abc", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/x", "https://wns2-par02p.notify.windows.com/w/?token=x"] {
            assert!(is_push_server(&url(ok)), "{ok}");
        }
        for no in ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.evil.example/x", "https://192.168.1.1/", "https://fcm.googleapis.com:8443/x", "https://evilpush.apple.com/"] {
            assert!(!is_push_server(&url(no)), "{no}");
        }
    }
}
