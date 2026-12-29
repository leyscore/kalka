// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The tools people build their sites with. Each one is a file that reads what it has into [`Product`]s;
//! `fill` puts these in a design, whatever tool they come from. Adding a tool is adding a file and its
//! [`Source`].
//!
//! Reading waits for the network: call it from a thread of your own.
mod book;
mod drawing;
pub mod far;
mod fill;
pub mod forms;
pub mod github;
pub mod hub;
pub mod headless;
mod mcp;
pub mod model;
mod money;
pub mod pretend;
pub mod shopify;
mod tree;
pub mod code;
pub mod webflow;
mod woo;
pub mod wordpress;

pub use fill::{MOST_CARDS, Put, Spot, fill, from_shop, price_again, spots};
pub use mcp::{Mcp, Tool};
pub use money::Money;

use kalka_net::{Answer, Ask, Error, Net};
use serde_json::Value;

/// What is read of a shop at most: a design never shows more, and a list of thousands is of no help.
pub const MOST: usize = 1000;
/// The most one answer can weigh.
const PAGE: usize = 24 << 20;

/// Something a site sells, or shows: an item of a list without a price is one too.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Product {
    /// What the tool calls it by. It stays when the rest changes.
    pub id: String,
    pub title: String,
    /// Plain words, without markup.
    pub about: String,
    pub price: Option<Money>,
    /// Its price before it was lowered.
    pub was: Option<Money>,
    /// The address of its main picture.
    pub picture: String,
    pub sold_out: bool,
}

/// Where products come from.
#[derive(Clone, Debug, PartialEq)]
pub enum Source {
    /// The public pages of a shop, which any browser reads without an account.
    Shopify { shop: String },
    Woo { shop: String },
    /// A list of a site at Webflow, through its MCP server and the person's sign-in.
    Webflow { list: String },
}

/// Why nothing could be read.
#[derive(Debug)]
pub enum Trouble {
    Net(Error),
    /// The sign-in is over.
    Over,
    /// The site answers, but not as this kind of shop does.
    NoShop,
    /// The tool itself said no, in its own words.
    Said(String),
    /// It said no for a reason one can act on: its name, then its words. `version` and `conflict` when the
    /// site changed meanwhile, `busy` when someone has the page open there, `rights`, `value`, `gone`.
    Refused(String, String),
}
impl From<Error> for Trouble {
    fn from(e: Error) -> Trouble {
        match e {
            Error::Status(401, _) => Trouble::Over,
            e => Trouble::Net(e),
        }
    }
}

/// The address of a shop from what a person types or pastes, a page of it for one: `https://` and its
/// name, with the folder a WordPress can be in left to [`find_shop`]. Only this computer goes without
/// encryption, and the names of what a developer has running.
pub fn shop_address(typed: &str) -> Option<String> {
    let s = typed.trim();
    let (kind, rest) = s.split_once("://").unwrap_or(("https", s));
    let host = rest.split(['/', '?', '#']).next()?.to_ascii_lowercase();
    let name = host.split(':').next()?;
    let here = kalka_net::is_named_here(name);
    let good = name.split('.').all(|p| !p.is_empty() && p.chars().all(|c| c.is_alphanumeric() || c == '-'));
    let port = host.split_once(':').is_none_or(|p| p.1.parse::<u16>().is_ok());
    let kind = kind.to_ascii_lowercase();
    (good && port && (here || name.contains('.')) && matches!(kind.as_str(), "http" | "https")).then(|| format!("{}://{host}", if here { &kind } else { "https" }))
}

/// Which kind of shop is at this address, by asking for one product each way.
pub fn find_shop(net: &Net, typed: &str) -> Result<Source, Trouble> {
    let root = shop_address(typed).ok_or(Trouble::NoShop)?;
    let mut first = None;
    if shopify::is_one(net, &root).unwrap_or_else(|e| {
        first = Some(e);
        false
    }) {
        return Ok(Source::Shopify { shop: root });
    }
    // Nobody answers: asking the other ways would only make the person wait longer.
    if let Some(Trouble::Net(e @ (Error::Address | Error::Stopped))) = first {
        return Err(Trouble::Net(e));
    }
    // A WordPress can live in a folder of the site.
    let path: Vec<&str> = typed.trim().split_once("://").map_or(typed.trim(), |p| p.1).split(['?', '#']).next().unwrap_or("").split('/').skip(1).filter(|p| !p.is_empty()).collect();
    for shop in std::iter::once(root.clone()).chain(path.first().filter(|p| p.chars().all(|c| c.is_ascii_alphanumeric() || "-_".contains(c))).map(|p| format!("{root}/{p}"))) {
        match woo::is_one(net, &shop) {
            Ok(true) => return Ok(Source::Woo { shop }),
            Ok(false) => first = None,
            Err(e) => first = first.or(Some(e)),
        }
    }
    Err(first.unwrap_or(Trouble::NoShop))
}

/// All the products of a source, up to [`MOST`]. `mcp` is only asked for tools that need one.
pub fn read(net: &Net, from: &Source, mcp: Option<&mut Mcp>) -> Result<Vec<Product>, Trouble> {
    match (from, mcp) {
        (Source::Shopify { shop }, _) => shopify::read(net, shop),
        (Source::Woo { shop }, _) => woo::read(net, shop),
        (Source::Webflow { list }, Some(m)) => webflow::read(m, list),
        (Source::Webflow { .. }, None) => Err(Trouble::Over),
    }
}
/// The lists of a tool that has several, those that look like products first: what [`Source`] takes, and
/// its name.
pub fn lists(mcp: &mut Mcp) -> Result<Vec<(Source, String)>, Trouble> {
    Ok(webflow::lists(mcp)?.into_iter().map(|(list, name)| (Source::Webflow { list }, name)).collect())
}

/// The bytes of a picture, about `wide` pixels wide when the shop can make it smaller. A shop can only send to the web, or to where it is itself: its answer never
/// makes Kalka look around the person's own network.
pub fn picture(net: &Net, p: &Product, from: &Source, wide: u32) -> Result<Vec<u8>, Trouble> {
    const PICTURE: usize = 20 << 20;
    let home = match from {
        Source::Shopify { shop } | Source::Woo { shop } => shop.as_str(),
        Source::Webflow { .. } => "",
    };
    let own = p.picture.strip_prefix(home).is_some_and(|r| !home.is_empty() && r.starts_with('/'));
    let named = p.picture.strip_prefix("https://").and_then(|r| r.split(['/', ':', '?']).next());
    if !own && !named.is_some_and(|h| h.contains('.') && h.contains(|c: char| c.is_ascii_alphabetic())) {
        return Err(Trouble::Net(Error::Address));
    }
    let address = if matches!(from, Source::Shopify { .. }) { shopify::smaller(&p.picture, wide) } else { p.picture.clone() };
    Ok(net.send(Ask::get(address))?.good()?.bytes(PICTURE)?)
}

/// What a public address says, `None` when it is not there or is no data.
fn public(net: &Net, address: String) -> Result<Option<(Value, u64)>, Trouble> {
    let a: Answer = net.send(Ask::get(address).header("accept", "application/json"))?;
    match a.status() {
        // Asked too much, or broken for now: that says nothing of what the site is.
        429 | 500.. => return Err(a.good().err().map_or(Trouble::NoShop, Trouble::Net)),
        200 => {}
        _ => return Ok(None),
    }
    let pages = a.header("x-wp-totalpages").parse().unwrap_or(1);
    match a.json(PAGE) {
        Ok(v) => Ok(Some((v, pages))),
        Err(Error::Broken(..)) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

/// A page of the web as it comes, for what its scripts say of it.
fn public_words(net: &Net, address: &str) -> Result<String, Trouble> {
    Ok(String::from_utf8_lossy(&net.send(Ask::get(address))?.good()?.bytes(PAGE)?).into_owned())
}
/// Some data as words: nothing for nothing.
fn s(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        v => v.to_string(),
    }
}
/// Some data with what those who write it leave in: notes, and a comma after the last line.
fn loose(text: &str) -> Option<Value> {
    if let Ok(v) = serde_json::from_str(text) {
        return Some(v);
    }
    let mut out = String::with_capacity(text.len());
    let (mut rest, mut comma) = (text, None);
    while let Some(c) = rest.chars().next() {
        let long = match c {
            '"' => {
                let mut skip = false;
                rest[1..].find(|c| { let end = c == '"' && !skip; skip = c == '\\' && !skip; end }).map_or(rest.len(), |e| e + 2)
            }
            '/' if rest.starts_with("/*") => { rest = rest.find("*/").map_or("", |e| &rest[e + 2..]); continue }
            '/' if rest.starts_with("//") => { rest = rest.find('\n').map_or("", |e| &rest[e..]); continue }
            _ => c.len_utf8(),
        };
        match c {
            '}' | ']' => if let Some(at) = comma.take() { out.replace_range(at..at + 1, " ") },
            ',' => comma = Some(out.len()),
            c if c.is_whitespace() => {}
            _ => comma = None,
        }
        out.push_str(&rest[..long]);
        rest = &rest[long..]
    }
    serde_json::from_str(&out).ok()
}
/// A picture is known by how it begins: some tools refuse one whose name says something else.
fn kind_of_picture(b: &[u8]) -> Option<&'static str> {
    Some(match b {
        [0x89, b'P', b'N', b'G', ..] => "image/png",
        [0xff, 0xd8, 0xff, ..] => "image/jpeg",
        [b'G', b'I', b'F', b'8', ..] => "image/gif",
        _ if b.get(..4) == Some(b"RIFF") && b.get(8..12) == Some(b"WEBP") => "image/webp",
        _ if b.get(4..12) == Some(b"ftypavif") => "image/avif",
        _ if b.get(4..12) == Some(b"ftypheic") => "image/heic",
        _ => return None,
    })
}
/// The words of a piece of HTML, on one line.
fn plain(html: &str) -> String {
    let mut out = String::new();
    let mut rest = html;
    while let Some(i) = rest.find('<') {
        out.push_str(&rest[..i]);
        let tag = &rest[i..];
        // What a script or a style holds are no words.
        let low = tag.get(..7).unwrap_or(tag).to_ascii_lowercase();
        let end = if low.starts_with("<script") { tag.find("</script").map(|e| e + 1) } else if low.starts_with("<style") { tag.find("</style").map(|e| e + 1) } else { Some(0) };
        let Some(end) = end.and_then(|e| Some(e + tag[e..].find('>')?)) else { return one_line(&out) };
        // `<b>bold</b>er` is one word, a paragraph's end is not.
        if !["<b>", "</b", "<i>", "</i", "<em", "</em", "<str", "</str", "<spa", "</spa", "<a ", "</a"].iter().any(|t| low.starts_with(t)) {
            out.push(' ')
        }
        rest = &tag[end + 1..]
    }
    out.push_str(rest);
    one_line(&out)
}
fn one_line(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i + 1..];
        let Some((name, after)) = rest.split_once(';').filter(|(n, _)| n.len() < 9) else {
            out.push('&');
            continue;
        };
        let sign = match name {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            "nbsp" => Some(' '),
            "euro" => Some('€'),
            "pound" => Some('£'),
            "yen" => Some('¥'),
            "ndash" => Some('–'),
            "mdash" => Some('—'),
            "hellip" => Some('…'),
            "rsquo" => Some('’'),
            "lsquo" => Some('‘'),
            "ldquo" => Some('“'),
            "rdquo" => Some('”'),
            "laquo" => Some('«'),
            "raquo" => Some('»'),
            "copy" => Some('©'),
            "reg" => Some('®'),
            "trade" => Some('™'),
            "bull" => Some('•'),
            "middot" => Some('\u{b7}'),
            "times" => Some('×'),
            "deg" => Some('°'),
            "rarr" => Some('→'),
            "larr" => Some('←'),
            "eacute" => Some('é'),
            "egrave" => Some('è'),
            "ecirc" => Some('ê'),
            "agrave" => Some('à'),
            "acirc" => Some('â'),
            "ccedil" => Some('ç'),
            "ocirc" => Some('ô'),
            "ucirc" => Some('û'),
            "ugrave" => Some('ù'),
            "icirc" => Some('î'),
            "iuml" => Some('ï'),
            "euml" => Some('ë'),
            "auml" => Some('ä'),
            "ouml" => Some('ö'),
            "uuml" => Some('ü'),
            "szlig" => Some('ß'),
            "ntilde" => Some('ñ'),
            n => n.strip_prefix('#').and_then(|n| n.strip_prefix(['x', 'X']).map_or_else(|| n.parse().ok(), |h| u32::from_str_radix(h, 16).ok())).and_then(char::from_u32).filter(|c| !c.is_control()),
        };
        match sign {
            Some(c) => {
                out.push(c);
                rest = after
            }
            None => out.push('&'),
        }
    }
    out.push_str(rest);
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shop_is_known_by_any_of_its_pages() {
        for (typed, to) in [
            (" shop.example.com ", "https://shop.example.com"),
            ("http://Shop.example.com/products/a?x=1", "https://shop.example.com"),
            ("http://127.0.0.1:80/x", "http://127.0.0.1:80"),
            ("http://shop.test/x", "http://shop.test"),
            ("shop.local", "https://shop.local"),
            ("été.example", "https://été.example"),
        ] {
            assert_eq!(shop_address(typed).as_deref(), Some(to))
        }
        for typed in ["", "shop", "https://", "ftp://a.b", "me:pw@a.b", "a b.c", "a..b", "file:///etc", "a.b:x", "a.b\"/"] {
            assert_eq!(shop_address(typed), None, "{typed}")
        }
    }
    #[test]
    fn markup_becomes_words() {
        assert_eq!(plain("<p>Soft &amp; <b>warm</b>er</p><p>100&nbsp;% wool &#8211; &euro; &bogus; a & b</p><style>p{}</style>"), "Soft & warmer 100 % wool – € &bogus; a & b");
        assert_eq!(plain("a <script>if (1<2) x</script>b <broken"), "a b");
        assert_eq!(plain("<é"), "");
    }
}
