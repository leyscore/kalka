// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Which addresses a page may have: those of the public internet, over `http` and `https`.
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

/// An address made whole: `kalka.design` is `https://kalka.design`. None when it is not one of the web,
/// or when it is of this computer or its network.
pub fn clean(typed: &str) -> Option<String> {
    let (whole, host, _) = web(typed)?;
    may_be_public(&host).then_some(whole)
}

/// The same for one of this computer or its network, `localhost:3000`, with its host and port: a site
/// being made. Only for what the person has typed, never for what a page, a file or an agent gives.
pub fn local(typed: &str) -> Option<(String, String, u16)> {
    let (whole, host, port) = web(typed)?;
    // `127.1` and the like: browsers write them another way, so nothing would match.
    let odd = host.parse::<IpAddr>().is_err() && (host.contains(['%', ' ']) || host.rsplit('.').next()?.starts_with(|c: char| c.is_ascii_digit()));
    (!may_be_public(&host) && !odd).then_some((whole, host, port))
}

fn web(typed: &str) -> Option<(String, String, u16)> {
    let s = typed.trim();
    if s.is_empty() || s.len() > 8192 || s.chars().any(|c| c.is_control() || c.is_whitespace() || c == '\\') {
        return None;
    }
    let low = s.to_ascii_lowercase();
    let whole = if low.starts_with("https://") || low.starts_with("http://") {
        s.to_string()
    } else if s.contains("://") || low.starts_with("//") {
        return None;
    } else {
        // Servers on one's own computer rarely have a certificate.
        let host = host_port(s.split(['/', '?', '#']).next()?, 443)?.0;
        format!("{}://{s}", if may_be_public(&host) { "https" } else { "http" })
    };
    let rest = whole.split_once("://")?.1;
    let authority = rest.split(['/', '?', '#']).next()?;
    if authority.contains('@') {
        return None;
    }
    let (host, port) = host_port(authority, if whole[..5].eq_ignore_ascii_case("https") { 443 } else { 80 })?;
    Some((whole, host, port))
}

/// `example.com:8080` or `[2001:db8::1]:443` in two.
pub fn host_port(s: &str, port: u16) -> Option<(String, u16)> {
    let (host, p) = match s.strip_prefix('[') {
        Some(r) => {
            let (h, p) = r.split_once(']')?;
            (h, if p.is_empty() { None } else { Some(p.strip_prefix(':')?) })
        }
        None => match s.split_once(':') {
            Some((h, p)) => (h, Some(p)),
            None => (s, None),
        },
    };
    let port = match p {
        Some(p) => p.parse().ok().filter(|p| *p != 0)?,
        None => port,
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    (!host.is_empty() && host.len() <= 253).then_some((host, port))
}

/// False for a name that can only be of this computer or its network. A true is not enough to connect:
/// what the name resolves to decides, see [`is_public`].
pub fn may_be_public(host: &str) -> bool {
    if let Ok(ip) = host.parse::<IpAddr>() {
        return is_public(ip);
    }
    let last = host.rsplit('.').next().unwrap_or("");
    let local = ["localhost", "local", "localdomain", "internal", "intranet", "lan", "home", "corp", "private", "arpa", "test", "invalid", "onion"];
    // `127.1`, `0x7f.1` and the like: numbers written another way.
    let number = last.starts_with(|c: char| c.is_ascii_digit());
    host.contains('.') && !local.contains(&last) && !number && !host.contains(['%', '/', '@', ':', ' '])
}

/// Whether an address is out on the internet, and not this computer, its network, or one set apart.
pub fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => public4(a),
        IpAddr::V6(a) => public6(a),
    }
}

fn public4(a: Ipv4Addr) -> bool {
    let [x, y, z, _] = a.octets();
    !(matches!(x, 0 | 10 | 127 | 224..=255)
        || x == 100 && (64..128).contains(&y)
        || x == 169 && y == 254
        || x == 172 && (16..32).contains(&y)
        || x == 192 && (y == 168 || y == 0 && (z == 0 || z == 2) || y == 88 && z == 99)
        || x == 198 && (y == 18 || y == 19 || y == 51 && z == 100)
        || x == 203 && y == 0 && z == 113)
}

fn public6(a: Ipv6Addr) -> bool {
    let s = a.segments();
    let v4 = |h: u16, l: u16| public4(Ipv4Addr::new((h >> 8) as u8, h as u8, (l >> 8) as u8, l as u8));
    match s {
        // An IPv4 address inside an IPv6 one, as networks without IPv4 give: what is inside decides.
        [0x64, 0xff9b, 0, 0, 0, 0, h, l] => v4(h, l),
        [0x2002, h, l, ..] => v4(h, l),
        // Teredo, benchmarks, ORCHID, documentation.
        [0x2001, 0..0x200, ..] | [0x2001, 0xdb8, ..] | [0x3fff, 0..0x1000, ..] => false,
        // Everything handed out on the internet is in 2000::/3.
        _ => s[0] & 0xe000 == 0x2000,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_public_web() {
        assert_eq!(clean(" kalka.design ").as_deref(), Some("https://kalka.design"));
        assert_eq!(clean("HTTP://a.com:8080/x?y=a@b#z").as_deref(), Some("HTTP://a.com:8080/x?y=a@b#z"));
        assert_eq!(clean("https://bücher.de").as_deref(), Some("https://bücher.de"));
        assert_eq!(host_port("[2606::1]:8443", 1), Some(("2606::1".into(), 8443)));
        assert_eq!(host_port("[2606::1]", 443), Some(("2606::1".into(), 443)));
        for a in [
            "", "file:///etc/passwd", "javascript://a.com", "//a.com", "localhost", "localhost:3000", "http://localhost./", "http://app.localhost", "http://router", "http://nas.local", "http://127.0.0.1", "http://127.1",
            "http://2130706433", "http://0x7f.0.0.1", "http://192.168.1.1", "http://169.254.169.254/latest", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://[fe80::1%25eth0]/", "https://a.com@127.0.0.1", "https://me:pass@a.com",
            "https://a.com:0", "https://a.com:99999", "https://a.com\\@b", "a b.com", "https://", "metadata.google.internal",
        ] {
            assert_eq!(clean(a), None, "{a}")
        }
    }

    #[test]
    fn what_the_person_types_of_their_own() {
        assert_eq!(local("localhost:3000/a?b"), Some(("http://localhost:3000/a?b".into(), "localhost".into(), 3000)));
        assert_eq!(local("https://nas.local"), Some(("https://nas.local".into(), "nas.local".into(), 443)));
        assert_eq!(local("http://[::1]:81/"), Some(("http://[::1]:81/".into(), "::1".into(), 81)));
        for a in ["kalka.design", "127.1", "http://0x7f.1", "http://me:pass@localhost", "file:///etc/passwd", "ftp://localhost", ""] {
            assert_eq!(local(a), None, "{a}")
        }
    }

    #[test]
    fn addresses_set_apart() {
        for a in ["0.0.0.0", "10.1.2.3", "100.64.0.1", "127.8.8.8", "169.254.1.1", "172.31.0.1", "192.168.0.1", "198.18.0.1", "224.0.0.1", "255.255.255.255", "::", "::1", "::ffff:8.8.8.8", "64:ff9b::a00:1", "2002:7f00:1::", "2001::1", "2001:db8::1", "fc00::1", "fe80::1", "ff02::1"] {
            assert!(!is_public(a.parse().unwrap()), "{a}")
        }
        for a in ["1.1.1.1", "172.32.0.1", "100.63.0.1", "192.0.66.2", "2606:4700::1111", "2a00:1450::1", "64:ff9b::808:808"] {
            assert!(is_public(a.parse().unwrap()), "{a}")
        }
    }
}
