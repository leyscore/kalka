// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an export links to: images and fonts of the document's folder, as files beside the page or in it.
use crate::sheet::{self, Item};
use crate::{File, Read};
use kalka_canvas::BASE;
use kalka_doc::decls;
use std::collections::HashMap;

pub struct Links<'a> {
    pub read: Read<'a>,
    /// Where the files go, relative to the page, such as `card.assets`.
    pub folder: String,
    pub embed: bool,
    /// The folder the document's page is in: its addresses start from there.
    pub base: String,
    pub files: Vec<File>,
    /// What each file of the document became.
    made: HashMap<String, Option<String>>,
}

impl<'a> Links<'a> {
    pub fn new(read: Read<'a>, name: &str, embed: bool, page: &str) -> Links<'a> {
        Links { read, folder: format!("{name}.assets"), embed, base: page.rsplit_once('/').map_or("", |p| p.0).into(), files: vec![], made: HashMap::new() }
    }

    /// The address to write in place of `url`, which a file of the folder `from` has. One that leads out of
    /// the document, or to nothing in it, stays as it is.
    pub fn link(&mut self, url: &str, from: &str, kind: &str) -> String {
        let u = url.trim();
        let Some(path) = self.path_of(u, from) else { return u.into() };
        if let Some(known) = self.made.get(&path) {
            return known.clone().unwrap_or_else(|| u.into());
        }
        let made = (self.read)(&path).map(|bytes| {
            if self.embed {
                return format!("data:{};base64,{}", mime(&path), base64(&bytes));
            }
            let name = path.rsplit('/').next().unwrap_or("file");
            let mut to = format!("{}/{kind}/{name}", self.folder);
            // Two files of the same name in two folders are two files here as well.
            let mut n = 2;
            while self.files.iter().any(|f| f.path == to) {
                to = format!("{}/{kind}/{n}-{name}", self.folder);
                n += 1
            }
            self.files.push(File { path: to.clone(), bytes });
            escape_url(&to)
        });
        self.made.insert(path, made.clone());
        made.unwrap_or_else(|| u.into())
    }
    /// The bytes an address of the page names, those it carries itself included, and what they are.
    pub fn bytes(&self, url: &str) -> Option<(Vec<u8>, &'static str)> {
        let u = url.trim();
        if let Some(d) = u.strip_prefix("data:") {
            let (head, body) = d.split_once(',')?;
            let mime = ["image/png", "image/jpeg", "image/webp", "image/avif", "image/gif", "image/svg+xml"].into_iter().find(|m| head.starts_with(m))?;
            let body = percent(body);
            return Some((if head.ends_with(";base64") { from_base64(&body) } else { body }, mime));
        }
        let path = self.path_of(u, &self.base)?;
        Some(((self.read)(&path)?, mime(&path)))
    }
    /// The file of the document an address names.
    fn path_of(&self, u: &str, from: &str) -> Option<String> {
        if let Some(path) = u.strip_prefix(BASE) {
            return inside("", &unescape_url(path));
        }
        let scheme = u.split_once(':').is_some_and(|(s, _)| !s.is_empty() && s.bytes().all(|c| c.is_ascii_alphanumeric() || matches!(c, b'+' | b'-' | b'.')));
        if u.is_empty() || u.starts_with(['#', '/', '\\']) || scheme {
            return None;
        }
        inside(from, &unescape_url(u.split(['?', '#']).next()?))
    }

    /// CSS with each `url(…)` linked.
    pub fn css(&mut self, css: &str, from: &str, kind: &str) -> String {
        each_url(css, &mut |u| self.link(u, from, kind))
    }

    /// An attribute's value, what it links to linked.
    pub fn attr(&mut self, tag: &str, name: &str, value: &str) -> String {
        let from = self.base.clone();
        match name {
            "src" | "poster" => self.link(value, &from, "images"),
            "href" | "xlink:href" if matches!(tag, "image" | "use" | "feimage") => self.link(value, &from, "images"),
            "srcset" if !value.contains("data:") => {
                let one = |v: &str| {
                    let (a, size) = v.trim().split_once(char::is_whitespace).unwrap_or((v.trim(), ""));
                    format!("{} {}", self.link(a, &from, "images"), size.trim()).trim().to_string()
                };
                value.split(',').filter(|v| !v.trim().is_empty()).map(one).collect::<Vec<_>>().join(", ")
            }
            _ => value.into(),
        }
    }

    /// Markup kept as written, with its `src` and `href` linked. A sheet of the document's own is left out:
    /// what the layers use of it is in the export already.
    pub fn raw(&mut self, html: &str) -> String {
        let mut out = String::new();
        let mut rest = html;
        while let Some(i) = [" src=\"", " href=\"", " src='", " href='"].iter().filter_map(|m| rest.find(m).map(|i| i + m.len())).min() {
            let quote = rest.as_bytes()[i - 1] as char;
            out.push_str(&rest[..i]);
            rest = &rest[i..];
            let end = rest.find(quote).unwrap_or(rest.len());
            let from = self.base.clone();
            out.push_str(&self.link(&rest[..end], &from, "files"));
            rest = &rest[end..]
        }
        out.push_str(rest);
        out
    }

    /// The `@font-face` rules of the families `text` names, from the document's fonts and from `sheet`, linked.
    pub(crate) fn font_faces(&mut self, sheet: &[Item], text: &str) -> String {
        let text = text.to_lowercase();
        const FONTS: &str = "fonts/fonts.css";
        let css = (self.read)(FONTS).map(|b| from_folder(&String::from_utf8_lossy(&b), FONTS)).unwrap_or_default();
        let mut out = String::new();
        for i in sheet::read(&css).iter().chain(sheet) {
            let Item::At { head, body } = i else { continue };
            let family = decls(body).find(|d| d.0 == "font-family").map(|d| kalka_style::letters::unquoted(d.1));
            if head != "@font-face" || !family.is_some_and(|f| !f.is_empty() && text.contains(&f.to_lowercase())) {
                continue;
            }
            out.push_str("@font-face {\n");
            for (n, v) in decls(body) {
                out.push_str(&format!("  {n}: {};\n", self.css(v, "", "fonts")))
            }
            out.push_str("}\n")
        }
        out
    }
}

/// CSS with each `url(…)` changed.
fn each_url(css: &str, f: &mut dyn FnMut(&str) -> String) -> String {
    let mut out = String::with_capacity(css.len());
    let mut rest = css;
    while let Some(i) = rest.find("url(") {
        out.push_str(&rest[..i]);
        let inner = rest[i + 4..].trim_start();
        let (address, after) = match inner.chars().next() {
            Some(q @ ('"' | '\'')) => {
                let (a, r) = inner[1..].split_once(q).unwrap_or((&inner[1..], ""));
                (a, r.split_once(')').map_or("", |p| p.1))
            }
            _ => inner.split_once(')').unwrap_or((inner, "")),
        };
        out.push_str(&format!("url('{}')", f(address).replace('\'', "%27")));
        rest = after
    }
    out.push_str(rest);
    out
}
/// The text of a stylesheet with the document's files named from its folder, so that it can be moved.
pub(crate) fn from_folder(css: &str, file: &str) -> String {
    let dir = file.rsplit_once('/').map_or("", |p| p.0);
    each_url(css, &mut |u| {
        let u = u.trim();
        if u.starts_with(['#', '/']) || u.split(['/', '?', '#']).next().is_some_and(|s| s.contains(':')) {
            return u.into();
        }
        let path = unescape_url(u.split(['?', '#']).next().unwrap_or(u));
        // Some sheets are written as if they were beside the pages.
        inside(dir, &path).or_else(|| inside("pages", &path)).map_or_else(|| u.into(), |p| format!("{BASE}{}", escape_url(&p)))
    })
}

/// `path` seen from the folder `from`, both in the document's; `None` when it leaves it.
fn inside(from: &str, path: &str) -> Option<String> {
    let mut parts: Vec<&str> = vec![];
    if path.contains(['\\', '\0']) {
        return None;
    }
    for p in from.split('/').chain(path.split('/')) {
        match p {
            "" | "." => {}
            ".." => {
                parts.pop()?;
            }
            p => parts.push(p),
        }
    }
    (!parts.is_empty()).then(|| parts.join("/"))
}

fn unescape_url(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    let hex = |c: Option<&u8>| c.and_then(|c| (*c as char).to_digit(16));
    while i < b.len() {
        if b[i] == b'%'
            && let (Some(h), Some(l)) = (hex(b.get(i + 1)), hex(b.get(i + 2)))
        {
            out.push((h * 16 + l) as u8);
            i += 3
        } else {
            out.push(b[i]);
            i += 1
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}
pub(crate) fn escape_url(s: &str) -> String {
    let mut out = String::new();
    for c in s.bytes() {
        if c.is_ascii_alphanumeric() || b"-_.~/".contains(&c) { out.push(c as char) } else { out.push_str(&format!("%{c:02X}")) }
    }
    out
}

fn percent(s: &str) -> Vec<u8> {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        match b.get(i + 1..i + 3).filter(|_| b[i] == b'%').and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok()) {
            Some(c) => {
                out.push(c);
                i += 3
            }
            None => {
                out.push(b[i]);
                i += 1
            }
        }
    }
    out
}
fn from_base64(b: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(b.len() / 4 * 3);
    let (mut held, mut bits) = (0u32, 0);
    for c in b {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => continue,
        };
        held = held << 6 | u32::from(v);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((held >> bits) as u8)
        }
    }
    out
}

pub fn base64(b: &[u8]) -> String {
    const SET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(b.len().div_ceil(3) * 4);
    for c in b.chunks(3) {
        let n = u32::from(c[0]) << 16 | u32::from(*c.get(1).unwrap_or(&0)) << 8 | u32::from(*c.get(2).unwrap_or(&0));
        for i in 0..4 {
            out.push(if i <= c.len() { SET[(n >> (18 - 6 * i)) as usize & 63] as char } else { '=' })
        }
    }
    out
}

pub(crate) fn mime(path: &str) -> &'static str {
    match path.rsplit_once('.').map(|p| p.1.to_ascii_lowercase()).as_deref() {
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        Some("avif") => "image/avif",
        Some("gif") => "image/gif",
        Some("svg") => "image/svg+xml",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("woff2") => "font/woff2",
        Some("woff") => "font/woff",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_out_of_the_folder_is_read() {
        let read = |p: &str| Some(p.as_bytes().to_vec());
        let mut l = Links::new(&read, "x", false, "pages/home.html");
        for u in ["../../etc/passwd", "/etc/passwd", "file:///etc/passwd", "https://a.b/c.png", "#a", "..\\..\\a", "%2e%2e/%2e%2e/a"] {
            assert_eq!(l.link(u, "pages", "images"), u)
        }
        assert!(l.files.is_empty());
        assert_eq!(l.css("a url( \"../assets/a b.png?1\" ) url(../b/a%20b.png)", "pages", "images"), "a url('x.assets/images/a%20b.png') url('x.assets/images/2-a%20b.png')");
        assert_eq!(l.files[0].bytes, b"assets/a b.png");
        assert_eq!(l.attr("img", "srcset", "../assets/a%20b.png 2x, ../c.png"), "x.assets/images/a%20b.png 2x, x.assets/images/c.png");
        assert_eq!(l.raw("<script src=\"../s.js\"></script>"), "<script src=\"x.assets/files/s.js\"></script>")
    }
    #[test]
    fn base64_pads() {
        assert_eq!([&b""[..], b"a", b"ab", b"abc"].map(base64), ["", "YQ==", "YWI=", "YWJj"]);
        assert_eq!(["", "YQ==", "YWI=", "YWJj"].map(|s| from_base64(s.as_bytes())), [&b""[..], b"a", b"ab", b"abc"]);
        let read = |_: &str| None;
        assert_eq!(Links::new(&read, "x", true, "p.html").bytes("data:image/svg+xml;utf8,%3Csvg/>"), Some((b"<svg/>".to_vec(), "image/svg+xml")))
    }
}
