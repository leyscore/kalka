// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a site says of itself in search results, in the links people share and in a tab.
use super::{Page, Site};
use crate::File;
use crate::tree::push_attr;
use kalka_doc::Id;
use std::collections::HashMap;

/// The pixels of the picture of a shared link: what the social networks and the chats cut theirs to.
pub const SHARED: [u32; 2] = [1200, 630];
/// The pixels of a side of the icon.
pub const ICON: u32 = 512;
pub(super) const ICON_FILE: &str = "icon.png";

/// What was said of a site before it was written; empty for what nobody said.
#[derive(Default)]
pub struct Launch {
    pub name: String,
    pub address: String,
    pub language: String,
    /// A PNG of [`ICON`] pixels.
    pub icon: Option<Vec<u8>>,
    /// By the artboard of each page.
    pub cards: HashMap<Id, Card>,
}
#[derive(Default)]
pub struct Card {
    pub title: String,
    pub description: String,
    /// A JPEG of [`SHARED`] pixels.
    pub image: Option<Vec<u8>>,
}

/// `https://example.com` of an address as people write it: `example.com/`, `http://www.example.com/fr`. `None` for
/// what a browser would not open.
pub fn origin(address: &str) -> Option<String> {
    let s = address.trim();
    let (scheme, rest) = match s.split_once("://") {
        Some((h, r)) if h.eq_ignore_ascii_case("https") => ("https", r),
        Some((h, r)) if h.eq_ignore_ascii_case("http") => ("http", r),
        Some(_) => return None,
        None => ("https", s),
    };
    let host = rest.split(['/', '?', '#']).next()?.to_lowercase();
    let (name, port) = host.split_once(':').unwrap_or((&host, "1"));
    let is_part = |p: &str| !p.is_empty() && !p.starts_with('-') && !p.ends_with('-') && p.chars().all(|c| c.is_alphanumeric() || c == '-');
    (port.parse::<u16>().is_ok() && (name == "localhost" || name.contains('.')) && name.split('.').all(is_part)).then(|| format!("{scheme}://{host}"))
}
/// A language as `lang` says it: `fr`, `pt-BR`.
pub(super) fn is_language(s: &str) -> bool {
    let mut parts = s.split('-');
    parts.next().is_some_and(|p| (2..=3).contains(&p.len()) && p.bytes().all(|c| c.is_ascii_alphabetic())) && parts.all(|p| (1..=8).contains(&p.len()) && p.bytes().all(|c| c.is_ascii_alphanumeric()))
}

/// Puts in a site what was said of it. The boards are those of its pages, in order.
pub(super) fn put(s: &mut Site, boards: &[Id], l: &Launch) {
    s.address = origin(&l.address);
    if is_language(&l.language) {
        s.lang = l.language.clone()
    }
    if let Some(png) = &l.icon {
        s.icon = true;
        s.files.push(File { path: ICON_FILE.into(), bytes: png.clone() })
    }
    for (p, board) in s.pages.iter_mut().zip(boards) {
        let Some(c) = l.cards.get(board) else { continue };
        p.title = c.title.trim().into();
        p.description = c.description.trim().into();
        if let Some(jpg) = &c.image {
            let route = if p.route.is_empty() { "home" } else { &p.route };
            let path = (1..).map(|n| if n == 1 { format!("images/share-{route}.jpg") } else { format!("images/share-{route}-{n}.jpg") }).find(|n| !s.files.iter().any(|f| f.path.eq_ignore_ascii_case(n))).unwrap_or_default();
            s.files.push(File { path: path.clone(), bytes: jpg.clone() });
            p.image = Some(path)
        }
    }
}

impl Site {
    /// Whether anything was said for the links people share.
    pub(super) fn has_cards(&self) -> bool {
        self.address.is_some() || self.pages.iter().any(|p| !p.description.is_empty() || p.image.is_some())
    }
    /// The address of a page once the site is up.
    pub(super) fn place(&self, p: &Page) -> Option<String> {
        self.address.as_ref().filter(|_| p.route != "404").map(|a| format!("{a}/{}", p.route))
    }
    /// The `<meta>` of a page: `name` or `property`, what it is called, what it says.
    pub(super) fn metas(&self, p: &Page) -> Vec<(&'static str, &'static str, String)> {
        let mut out = vec![];
        let mut say = |by, name, v: String| if !v.is_empty() { out.push((by, name, v)) };
        say("name", "description", p.description.clone());
        if !self.has_cards() {
            return out;
        }
        say("property", "og:type", "website".into());
        say("property", "og:title", self.title(p));
        say("property", "og:description", p.description.clone());
        say("property", "og:site_name", self.name.clone());
        say("property", "og:url", self.place(p).unwrap_or_default());
        if let Some(i) = &p.image {
            say("property", "og:image", format!("{}/{i}", self.address.as_deref().unwrap_or("")));
            say("property", "og:image:width", SHARED[0].to_string());
            say("property", "og:image:height", SHARED[1].to_string());
        }
        say("name", "twitter:card", if p.image.is_some() { "summary_large_image" } else { "summary" }.into());
        out
    }
    /// Where crawlers find the map of the site.
    pub(super) fn robots(&self, map: &str) -> Option<File> {
        self.address.as_ref().map(|a| super::file("public/robots.txt", format!("User-agent: *\nAllow: /\n\nSitemap: {a}/{map}\n")))
    }
}
/// `<meta name="…" content="…">`
pub(super) fn meta(by: &str, name: &str, content: &str) -> String {
    let mut out = String::from("<meta");
    push_attr(&mut out, by, name);
    push_attr(&mut out, "content", content);
    out + ">"
}
