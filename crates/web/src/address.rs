// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Addresses: what a person types, what a page writes, and the names made of them.

/// An address typed by a person, made whole: `kalka.design` is `https://kalka.design`.
pub(crate) fn typed(s: &str) -> Option<String> {
    let s = s.trim();
    let low = s.to_ascii_lowercase();
    let whole = if low.starts_with("https://") || low.starts_with("http://") {
        s.to_string()
    } else if s.contains("://") || low.starts_with("//") {
        return None;
    } else if kalka_net::is_named_here(host(&format!("http://{s}"))) {
        // What a developer has running answers without a certificate.
        format!("http://{s}")
    } else {
        format!("https://{s}")
    };
    let h = host(&whole);
    let known = kalka_net::is_named_here(h) || h.contains('.');
    let clean = !whole.contains(|c: char| c.is_whitespace() || c.is_control() || matches!(c, '"' | '<' | '>' | '\\'));
    (known && clean && whole.len() < 8192 && !authority(&whole).contains('@')).then_some(whole)
}

fn authority(url: &str) -> &str {
    let rest = url.split_once("://").map_or("", |u| u.1);
    rest.split(['/', '?', '#']).next().unwrap_or("")
}

/// The machine of an address, without its port.
pub(crate) fn host(url: &str) -> &str {
    let a = authority(url);
    match a.strip_prefix('[') {
        Some(v6) => v6.split(']').next().unwrap_or(""),
        None => a.split(':').next().unwrap_or(""),
    }
}

/// This computer: a page that runs there may use what is there, a page of the web may not.
pub(crate) use kalka_net::is_here;

/// The whole address of what a page or a sheet at `base` names; `None` for what is not on the web.
pub(crate) fn join(base: &str, raw: &str) -> Option<String> {
    let raw = raw.trim();
    let raw = raw.split('#').next().unwrap_or("");
    if raw.is_empty() {
        return None;
    }
    let scheme = raw.split([':', '/', '?']).next().filter(|s| raw[s.len()..].starts_with(':'));
    let (scheme_of, _) = base.split_once("://")?;
    let whole = match scheme {
        Some(s) if s.eq_ignore_ascii_case("http") || s.eq_ignore_ascii_case("https") => format!("{}{}", s.to_ascii_lowercase(), &raw[s.len()..]),
        Some(_) => return None,
        None if raw.starts_with("//") => format!("{scheme_of}:{raw}"),
        None => {
            let base = base.split(['?', '#']).next().unwrap_or("");
            let top = scheme_of.len() + 3 + authority(base).len();
            if raw.starts_with('/') {
                format!("{}{raw}", &base[..top])
            } else if raw.starts_with('?') {
                format!("{base}{raw}")
            } else {
                let folder = base[top..].rfind('/').map_or(top, |i| top + i);
                format!("{}/{raw}", &base[..folder])
            }
        }
    };
    let top = whole.find("://")? + 3 + authority(&whole).len();
    let (path, query) = whole[top..].split_at(whole[top..].find('?').unwrap_or(whole.len() - top));
    let mut parts: Vec<&str> = vec![];
    let all: Vec<&str> = path.split('/').skip(1).collect();
    for (i, p) in all.iter().enumerate() {
        let last = i + 1 == all.len();
        match *p {
            "." | "%2e" | "%2E" if last => parts.push(""),
            "." | "%2e" | "%2E" => {}
            ".." => {
                parts.pop();
                if last {
                    parts.push("")
                }
            }
            p => parts.push(p),
        }
    }
    Some(clean(&format!("{}/{}{query}", &whole[..top], parts.join("/"))))
}

/// Letters an address cannot have, written the way it can.
fn clean(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.bytes() {
        match c {
            0..=32 | 127.. | b'"' | b'<' | b'>' | b'\\' | b'^' | b'`' | b'{' | b'|' | b'}' => out.push_str(&format!("%{c:02X}")),
            c => out.push(c as char),
        }
    }
    out
}

pub(crate) fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        let two = b.get(i + 1..i + 3).and_then(|h| std::str::from_utf8(h).ok()).and_then(|h| u8::from_str_radix(h, 16).ok());
        match two {
            Some(c) if b[i] == b'%' => {
                out.push(c);
                i += 3
            }
            _ => {
                out.push(b[i]);
                i += 1
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn path(url: &str) -> &str {
    let rest = url.split_once("://").map_or("", |u| u.1);
    rest[authority(url).len()..].split(['?', '#']).next().unwrap_or("")
}

/// `example.com pricing`: the machine, then the page.
pub(crate) fn name_of(url: &str) -> String {
    let h = host(url);
    let mut out = h.strip_prefix("www.").unwrap_or(h).to_string();
    for p in path(url).split('/') {
        let p = decode(p);
        let p = [".html", ".htm", ".php"].iter().find_map(|e| p.strip_suffix(e)).unwrap_or(&p);
        if !p.is_empty() && p != "index" {
            out.push(' ');
            out.extend(p.chars().map(|c| if c.is_control() || matches!(c, '/' | '\\' | ':') { '-' } else { c }))
        }
    }
    out
}

/// The name of the file at an address.
pub(crate) fn file_name(url: &str) -> String {
    let n = decode(path(url).rsplit('/').next().unwrap_or(""));
    if n.is_empty() { host(url).into() } else { n.replace(['/', '\\'], "-") }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn typed_addresses() {
        assert_eq!(typed(" kalka.design ").unwrap(), "https://kalka.design");
        assert_eq!(typed("localhost:3000/a").unwrap(), "http://localhost:3000/a");
        assert_eq!(typed("shop.test/a").unwrap(), "http://shop.test/a");
        for bad in ["", "kalka", "file:///etc/passwd", "ftp://a.b", "a.b/<x>", "https://me@a.b", "javascript:alert(1)", "//a.b"] {
            assert_eq!(typed(bad), None, "{bad}")
        }
    }

    #[test]
    fn addresses_of_a_page() {
        let j = |raw| join("https://a.b/c/d.html?x=1/2#y", raw);
        for (raw, whole) in [
            ("e.css", "https://a.b/c/e.css"),
            ("../../../e.css?v=../1", "https://a.b/e.css?v=../1"),
            ("/e/./f.png", "https://a.b/e/f.png"),
            ("//z.y/e", "https://z.y/e"),
            ("?p=2", "https://a.b/c/d.html?p=2"),
            ("HTTP://z.y", "http://z.y/"),
            ("un deux.png#s", "https://a.b/c/un%20deux.png"),
        ] {
            assert_eq!(j(raw).as_deref(), Some(whole), "{raw}")
        }
        for none in ["data:image/png;base64,AA", "#a", "", "javascript:x", "file:///a", "blob:https://a.b/1"] {
            assert_eq!(j(none), None, "{none}")
        }
        assert_eq!(join("https://a.b", "e").unwrap(), "https://a.b/e");
    }

    #[test]
    fn names() {
        assert_eq!(name_of("https://www.a.b/pricing/in%20euros.html?x"), "a.b pricing in euros");
        assert_eq!(name_of("https://a.b"), "a.b");
        assert_eq!(file_name("https://a.b/c/My%20file.fig?dl=1"), "My file.fig");
        assert_eq!(file_name("https://a.b/"), "a.b");
    }
}
