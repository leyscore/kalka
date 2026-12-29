// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::Error;
use std::net::{IpAddr, ToSocketAddrs};
use ureq::http::Uri;

/// The machine of an address of the web, for messages. Says no to anything else, and to a key that
/// would cross the internet in clear.
pub fn host_of(address: &str, secret: bool) -> Result<String, Error> {
    let uri: Uri = address.parse().map_err(|_| Error::Address)?;
    let host = uri.host().filter(|h| !h.is_empty()).ok_or(Error::Address)?;
    // A name before the machine's is there to mislead, or a password that would be written in logs.
    if uri.authority().is_none_or(|a| a.as_str().contains('@')) {
        return Err(Error::Address);
    }
    match uri.scheme_str() {
        Some("https") => {}
        Some("http") if !secret || is_near(host) => {}
        Some("http") => return Err(Error::Clear(host.into())),
        _ => return Err(Error::Address),
    }
    Ok(host.into())
}

/// On this computer or on the network it is in.
pub(crate) fn is_near(host: &str) -> bool {
    match host.trim_matches(['[', ']']).parse() {
        Ok(IpAddr::V4(a)) => a.is_loopback() || a.is_private() || a.is_link_local(),
        Ok(IpAddr::V6(a)) => a.is_loopback() || a.is_unique_local() || a.is_unicast_link_local(),
        Err(_) => {
            let h = host.to_ascii_lowercase();
            h == "localhost" || is_kept_name(&h)
        }
    }
}
/// The names developers give to what runs on their computer: nobody can own one on the web.
fn is_kept_name(h: &str) -> bool {
    [".localhost", ".local", ".test"].iter().any(|e| h.ends_with(e))
}
/// Whether a machine is named as those of a developer are: `localhost`, `shop.test`. It asks nobody.
pub fn is_named_here(host: &str) -> bool {
    let h = host.trim_matches(['[', ']']).to_ascii_lowercase();
    h == "localhost" || is_kept_name(&h) || h.parse::<IpAddr>().is_ok_and(|a| a.is_loopback())
}
/// Whether what is said to a machine stays on this computer. A `shop.test` is looked up, which can take a moment: it
/// can also be another machine of the network.
pub fn is_here(host: &str) -> bool {
    let h = host.trim_matches(['[', ']']).to_ascii_lowercase();
    if !is_named_here(&h) {
        return false;
    }
    if !(h.ends_with(".local") || h.ends_with(".test")) {
        return true;
    }
    (h.as_str(), 80).to_socket_addrs().is_ok_and(|a| {
        let all: Vec<_> = a.collect();
        !all.is_empty() && all.iter().all(|a| a.ip().is_loopback())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_web_and_no_key_in_clear() {
        for a in ["file:///etc/passwd", "ftp://a.b/c", "/just/a/path", "", "https://", "https://a@b.c/", "https://a b.c/"] {
            assert!(matches!(host_of(a, false), Err(Error::Address)), "{a}")
        }
        assert_eq!(host_of("https://a.b:8443/c?d", true).unwrap(), "a.b");
        assert_eq!(host_of("http://a.b/", false).unwrap(), "a.b");
        for a in ["http://a.b/", "http://8.8.8.8/", "http://localhost.evil.com/", "http://127.0.0.1.evil.com/"] {
            assert!(matches!(host_of(a, true), Err(Error::Clear(_))), "{a}")
        }
        for a in ["http://localhost:11434/v1", "http://127.0.0.1/", "http://[::1]:80/", "http://192.168.1.4/", "http://studio.local/", "http://shop.test/"] {
            assert!(host_of(a, true).is_ok(), "{a}")
        }
    }
    #[test]
    fn what_a_developer_has_running_is_here() {
        for h in ["localhost", "a.LOCALHOST", "127.0.0.1", "[::1]", "::1"] {
            assert!(is_named_here(h) && is_here(h), "{h}")
        }
        // Nothing answers to that name: it is not known to be here.
        assert!(is_named_here("nobody-has-this.test") && !is_here("nobody-has-this.test"));
        for h in ["a.b", "test", "localhost.evil.com", "a.test.evil.com", "192.168.1.4", ""] {
            assert!(!is_named_here(h) && !is_here(h), "{h}")
        }
    }
}
