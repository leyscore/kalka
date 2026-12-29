// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The files an artboard still takes from other sites. The canvas asks the web for nothing, so that opening a
//! design tells no one: they come when a person asks for them, and stay in the document from then on.
use crate::css::{Came, Placed, close, conditions, font_kind, held, named, quiet, split};
use crate::{address, get, page};
use kalka_doc::{Doc, Id, Kind, Name, escape_attr};
use kalka_files::{Added, asset_path};
use std::collections::{HashMap, HashSet};

/// Fonts of this one are found by the name of their family, in the catalogue.
const GOOGLE: &str = "fonts.googleapis.com";
/// How deep sheets may bring in others.
const DEEPEST: usize = 4;
/// The width a picture with several sizes is taken at: sharp on any screen.
const WIDE: f32 = 1600.0;

/// A place of a design that names files of other sites.
#[derive(Clone, Debug, PartialEq)]
pub struct Place {
    pub node: Id,
    /// The attribute; `None` for a `<style>` or a `<link>`, whose text is all its HTML.
    pub name: Option<Name>,
    pub text: String,
    says: Says,
}
#[derive(Clone, Copy, PartialEq, Debug)]
enum Says {
    File,
    /// A picture in several sizes.
    Sizes,
    Style,
    Sheet,
    Link,
}

/// A font that came.
#[derive(Clone, Debug, PartialEq)]
pub struct Font {
    pub family: String,
    /// `400`, or `100 900`.
    pub weight: String,
    pub italic: bool,
    /// The characters it is for; empty for all.
    pub range: String,
    pub bytes: Vec<u8>,
}

/// What came: the places that change, each with its new text, and what they name now.
#[derive(Default)]
pub struct Brought {
    pub places: Vec<(Place, String)>,
    pub files: Added,
    pub fonts: Vec<Font>,
}

/// A whole address on another site. One of this computer or its network is none, nor one without a certificate.
fn far(raw: &str) -> Option<String> {
    let s = raw.trim();
    let whole = if s.starts_with("//") { format!("https:{s}") } else { s.into() };
    if !whole.get(..8)?.eq_ignore_ascii_case("https://") {
        return None;
    }
    kalka_live::address::clean(&address::join(&whole, &whole)?)
}
fn part(raw: &str) -> &str {
    raw.find('#').map_or("", |i| &raw[i..])
}

// ---- what a design names

/// The places of an artboard and all it holds that name a file of another site.
pub fn places(d: &Doc, top: Id) -> Vec<Place> {
    let mut out = vec![];
    let mut note = |p: Place| {
        if !addresses(&p).is_empty() {
            out.push(p)
        }
    };
    for id in d.walk(top) {
        let n = d.node(id);
        if n.kind() == Kind::Raw {
            let t = n.text();
            let says = if t.starts_with("<style") { Says::Sheet } else { Says::Link };
            if t.contains("//") && (says == Says::Sheet || t.starts_with("<link")) {
                note(Place { node: id, name: None, text: t.into(), says })
            }
            continue;
        }
        for a in n.attrs().iter().filter(|a| a.value.contains("//")) {
            let says = match (a.name.text(), n.tag()) {
                ("style", _) => Says::Style,
                ("src", "img" | "input" | "video") | ("poster", "video") | ("href" | "xlink:href", "image" | "feimage" | "feImage") => Says::File,
                ("src", "source") if d.parent(id).is_some_and(|p| d.node(p).tag() == "video") => Says::File,
                ("srcset", "img" | "source") => Says::Sizes,
                _ => continue,
            };
            note(Place { node: id, name: Some(a.name), text: a.value.to_string(), says })
        }
    }
    out
}

/// The other sites these places name, but for the fonts of families the document has.
pub fn sites(places: &[Place], families: &[String]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for (url, family) in places.iter().flat_map(addresses) {
        let site = address::host(&url).to_ascii_lowercase();
        if site != GOOGLE && !family.is_some_and(|f| families.contains(&f)) && !out.contains(&site) {
            out.push(site)
        }
    }
    out
}

/// Every file of another site a place names, with the family of those of a font.
fn addresses(p: &Place) -> Vec<(String, Option<String>)> {
    let one = |u: Option<String>| u.map(|u| (u, None)).into_iter().collect();
    let css = match p.says {
        Says::File => return one(far(&p.text)),
        Says::Sizes => return one(sharpest(&p.text).map(|s| s.0)),
        Says::Link => return one(linked(&p.text).map(|l| l.0)),
        Says::Style => &p.text,
        Says::Sheet => inside(&p.text).1,
    };
    let s = Sheet::read(css);
    let spots = s.spots.iter().filter(|s| s.is != Is::Font).filter_map(|s| Some((far(&s.address)?, None)));
    let faces = s.faces.iter().flat_map(|f| f.files.iter().filter_map(|u| Some((far(u)?, Some(f.font.family.clone())))));
    spots.chain(faces).collect()
}

/// A `<style>` in three: its tag, what it holds, and its end.
fn inside(html: &str) -> (&str, &str, &str) {
    let from = html.find('>').map_or(html.len(), |i| i + 1);
    let to = html.rfind("</").filter(|t| *t >= from).unwrap_or(html.len());
    (&html[..from], &html[from..to], &html[to..])
}

/// The address of the sheet a `<link>` brings in and the screens it is for; `None` when it is off.
fn linked(html: &str) -> Option<(String, String)> {
    // The document reads its attributes when the element is one it shows.
    let mut d = Doc::new();
    d.add_page("");
    let top = d.pages()[0].body;
    d.read_nodes(&format!("<i{}", html.strip_prefix("<link")?), top);
    let i = d.children(top).next()?;
    let get = |n| d.attr(i, Name::of(n));
    let rel = get("rel").to_ascii_lowercase();
    let has = |w| rel.split_whitespace().any(|r| r == w);
    let on = has("stylesheet") && !has("alternate") && !d.has_attr(i, Name::of("disabled"));
    on.then(|| Some((far(get("href"))?, get("media").to_string())))?
}

/// Of a `srcset`, the picture to keep and the size it says: the least wide that is wide enough, else the widest.
fn sharpest(set: &str) -> Option<(String, &str)> {
    let mut best: Option<(String, &str, f32)> = None;
    for (url, size) in page::candidates(set) {
        let Some(url) = far(url) else { continue };
        let n = size.get(..size.len().saturating_sub(1)).and_then(|n| n.parse::<f32>().ok()).unwrap_or(1.0);
        let wide = if size.ends_with('w') { n } else { n * WIDE / 2.0 };
        let better = best.as_ref().is_none_or(|b| if b.2 >= WIDE { wide >= WIDE && wide < b.2 } else { wide > b.2 });
        if better {
            best = Some((url, size, wide))
        }
    }
    best.map(|b| (b.0, b.1))
}

// ---- sheets

#[derive(Clone, Copy, PartialEq, Debug)]
enum Is {
    Picture,
    Font,
    Import,
}
/// An address in a sheet, from its first byte to after its last. For an `@import`, that is the whole rule.
struct Spot<'a> {
    is: Is,
    from: usize,
    to: usize,
    address: String,
    /// What an `@import` says after its address.
    when: &'a str,
}
struct Face {
    font: Font,
    /// The ones pages like best first.
    files: Vec<String>,
}
#[derive(Default)]
struct Sheet<'a> {
    spots: Vec<Spot<'a>>,
    faces: Vec<Face>,
}

impl<'a> Sheet<'a> {
    fn read(css: &'a str) -> Sheet<'a> {
        let mut out = Sheet::default();
        out.part(css, 0, css.len(), Is::Picture);
        out
    }
    fn part(&mut self, css: &'a str, from: usize, end: usize, is: Is) {
        let b = css.as_bytes();
        let word = |i: usize, w: &str| b[i..end].get(..w.len()).is_some_and(|h| h.eq_ignore_ascii_case(w.as_bytes()));
        let mut i = from;
        while i < end {
            match b[i] {
                b'"' | b'\'' => i = quiet(css, i),
                b'/' if b.get(i + 1) == Some(&b'*') => i = quiet(css, i),
                b'\\' => i += 2,
                b'@' if word(i, "@import") => {
                    let at = i + 7 + (css[i + 7..].len() - css[i + 7..].trim_start().len());
                    let Some((address, long)) = named(&css[at..]) else {
                        i += 7;
                        continue;
                    };
                    let stop = css[at + long..].find(';').map_or(css.len(), |e| at + long + e);
                    let to = (stop + 1).min(css.len());
                    self.spots.push(Spot { is: Is::Import, from: i, to, address, when: css[at + long..stop].trim() });
                    i = to
                }
                b'@' if word(i, "@font-face") => {
                    let Some(open) = css[i..].find('{').map(|o| i + o) else { return };
                    let to = close(css, open);
                    self.faces.extend(face(&css[open + 1..to]));
                    self.part(css, open + 1, to, Is::Font);
                    i = (to + 1).max(i + 1)
                }
                b'u' | b'U' if word(i, "url(") && (i == 0 || !(b[i - 1].is_ascii_alphanumeric() || matches!(b[i - 1], b'-' | b'_'))) => {
                    let Some((address, long)) = named(&css[i..]) else {
                        i += 4;
                        continue;
                    };
                    self.spots.push(Spot { is, from: i, to: i + long, address, when: "" });
                    i += long.max(4)
                }
                _ => i += 1,
            }
        }
    }
}

fn face(body: &str) -> Option<Face> {
    let mut font = Font { family: String::new(), weight: "400".into(), italic: false, range: String::new(), bytes: vec![] };
    let mut files: Vec<(usize, String)> = vec![];
    for (name, value) in split(body, b';').into_iter().filter_map(|d| d.split_once(':')) {
        let value = value.trim();
        match &*name.trim().to_ascii_lowercase() {
            "font-family" => font.family = value.trim_matches(['"', '\'']).trim().into(),
            "font-style" => font.italic = ["italic", "oblique"].iter().any(|w| value.to_ascii_lowercase().contains(w)),
            "font-weight" => font.weight = weight(value),
            // These words go in a sheet of the document: only what a range can say.
            "unicode-range" if value.bytes().all(|c| c.is_ascii_hexdigit() || matches!(c, b'U' | b'u' | b'+' | b'-' | b'?' | b',' | b' ')) => font.range = value.into(),
            "src" => {
                for one in split(value, b',') {
                    let low = one.to_ascii_lowercase();
                    let Some((address, _)) = low.find("url(").and_then(|i| named(&one[i..])) else { continue };
                    let rank = ["woff2", "woff", "truetype", ".ttf", "opentype", ".otf"].iter().position(|k| low.contains(k)).unwrap_or(9);
                    files.push((rank, address))
                }
            }
            _ => {}
        }
    }
    files.sort_by_key(|f| f.0);
    (!font.family.is_empty()).then(|| Face { font, files: files.into_iter().map(|f| f.1).collect() })
}
fn weight(said: &str) -> String {
    let one = |w: &str| match w {
        "normal" => Some(400),
        "bold" => Some(700),
        w => w.parse::<u16>().ok().filter(|w| (1..=1000).contains(w)),
    };
    let all: Vec<String> = said.split_whitespace().filter_map(one).take(2).map(|w| w.to_string()).collect();
    if all.is_empty() { "400".into() } else { all.join(" ") }
}

/// Whether a `unicode-range` has one of these characters.
pub fn covers(range: &str, chars: &[char]) -> bool {
    let hex = |s: &str| u32::from_str_radix(s, 16).ok();
    range.split(',').any(|p| {
        let Some(p) = p.trim().strip_prefix(['U', 'u']).and_then(|p| p.strip_prefix('+')) else { return false };
        let (a, b) = p.split_once('-').unwrap_or((p, p));
        let (Some(a), Some(b)) = (hex(&a.replace('?', "0")), hex(&b.replace('?', "F"))) else { return false };
        chars.iter().any(|c| (a..=b).contains(&(*c as u32)))
    })
}

/// The rules of a sheet brought in, under what its `@import` said.
fn under(css: String, when: &str) -> String {
    let (layer, needs, media) = conditions(when);
    let mut out = css;
    if !media.is_empty() {
        out = format!("@media {media} {{\n{out}\n}}")
    }
    if !needs.is_empty() {
        let needs = if needs.starts_with('(') { needs.into() } else { format!("({needs})") };
        out = format!("@supports {needs} {{\n{out}\n}}")
    }
    match layer {
        Some(l) => format!("@layer {l} {{\n{out}\n}}"),
        None => out,
    }
}

// ---- bringing them in

/// Gets what these places name, and says what they become. `chars` are those the design writes: a font comes
/// in parts, and only the ones it needs do. It waits for the sites: call it from a thread of its own.
pub fn bring(places: Vec<Place>, chars: &[char]) -> Brought {
    let mut site = get::Site::new(false);
    bring_with(places, chars, &mut |want| site.all(want))
}

struct Haul {
    /// The words of the sheets, by the address they were asked at.
    sheets: HashMap<String, String>,
    files: Came,
    placed: Placed,
}

pub(crate) fn bring_with(places: Vec<Place>, chars: &[char], get: &mut dyn FnMut(Vec<String>) -> Vec<(String, Vec<u8>)>) -> Brought {
    let mut h = Haul { sheets: HashMap::new(), files: Came::new(), placed: Placed::default() };
    // Sheets first, level by level: they name the rest.
    let mut want: Vec<String> = vec![];
    for p in &places {
        match p.says {
            Says::Link => want.extend(linked(&p.text).map(|l| l.0)),
            Says::Sheet => want.extend(imports(inside(&p.text).1, None)),
            _ => {}
        }
    }
    let mut asked = HashSet::new();
    for _ in 0..=DEEPEST {
        want.retain(|u| address::host(u) != GOOGLE && asked.insert(u.clone()));
        if want.is_empty() {
            break;
        }
        let mut more = vec![];
        for (url, bytes) in get(std::mem::take(&mut want)) {
            let css = moteur::decode_text(bytes);
            // A page that says that the sheet is gone.
            if css.trim_start().starts_with('<') {
                continue;
            }
            more.extend(imports(&css, Some(&url)));
            h.sheets.insert(url, css);
        }
        want = more
    }

    let (mut files, mut faces) = (vec![], vec![]);
    let mut note = |css: &str, base: Option<&str>| {
        let s = Sheet::read(css);
        files.extend(s.spots.iter().filter(|s| s.is == Is::Picture).filter_map(|s| whole(&s.address, base)));
        faces.extend(s.faces.into_iter().filter(|f| f.font.range.is_empty() || covers(&f.font.range, chars)).map(|mut f| {
            f.files = f.files.iter().filter_map(|u| whole(u, base)).collect();
            f
        }))
    };
    for (url, css) in &h.sheets {
        note(css, Some(url))
    }
    for p in &places {
        match p.says {
            Says::Style => note(&p.text, None),
            Says::Sheet => note(inside(&p.text).1, None),
            _ => {}
        }
    }
    files.extend(places.iter().filter(|p| matches!(p.says, Says::File | Says::Sizes)).flat_map(addresses).map(|a| a.0));
    files.sort();
    files.dedup();
    h.files = get(files).into_iter().filter(|f| is_shown(&f.1)).collect();

    let fonts = fonts(faces, get);
    let places = places.into_iter().filter_map(|p| h.turned(&p).filter(|t| *t != p.text).map(|t| (p, t))).collect();
    Brought { places, files: h.placed.0, fonts }
}

/// An address as a sheet at `base` means it; one of the design itself is whole already.
fn whole(raw: &str, base: Option<&str>) -> Option<String> {
    match base {
        Some(b) => far(&address::join(b, raw)?),
        None => far(raw),
    }
}
fn imports(css: &str, base: Option<&str>) -> Vec<String> {
    Sheet::read(css).spots.iter().filter(|s| s.is == Is::Import).filter_map(|s| whole(&s.address, base)).collect()
}
/// Whether some bytes are a picture or a clip: a page that says it is gone is not.
fn is_shown(b: &[u8]) -> bool {
    match asset_path(b) {
        p if p.ends_with(".png") => b.starts_with(b"\x89PNG"),
        p if p.ends_with(".svg") => String::from_utf8_lossy(b).contains("<svg"),
        _ => true,
    }
}

/// One file for each face: the first of its addresses that gives a font.
fn fonts(mut faces: Vec<Face>, get: &mut dyn FnMut(Vec<String>) -> Vec<(String, Vec<u8>)>) -> Vec<Font> {
    let mut out: Vec<Font> = vec![];
    let mut came = Came::new();
    while !faces.is_empty() {
        faces.retain(|f| !f.files.is_empty());
        let mut want: Vec<String> = faces.iter().map(|f| f.files[0].clone()).filter(|u| !came.contains_key(u)).collect();
        want.sort();
        want.dedup();
        came.extend(get(want));
        faces.retain_mut(|f| {
            let url = f.files.remove(0);
            let Some(bytes) = came.get(&url).filter(|b| font_kind(b).is_some()) else { return true };
            let same = |o: &Font| (&o.family, &o.weight, o.italic, &o.range) == (&f.font.family, &f.font.weight, f.font.italic, &f.font.range);
            if !out.iter().any(same) {
                out.push(Font { bytes: bytes.clone(), ..f.font.clone() })
            }
            false
        })
    }
    out.sort_by(|a, b| (&a.family, &a.weight, a.italic, &a.range).cmp(&(&b.family, &b.weight, b.italic, &b.range)));
    out
}

impl Haul {
    fn file(&mut self, url: &str, raw: &str) -> Option<String> {
        Some(self.placed.picture(self.files.get(url)?) + part(raw))
    }
    /// A place with what came instead of its addresses.
    fn turned(&mut self, p: &Place) -> Option<String> {
        Some(match p.says {
            Says::File => self.file(&far(&p.text)?, &p.text)?,
            Says::Sizes => {
                let (url, size) = sharpest(&p.text)?;
                format!("{} {size}", self.file(&url, "")?).trim_end().into()
            }
            Says::Style => self.css(&p.text, None, 0),
            Says::Sheet => {
                let (tag, css, end) = inside(&p.text);
                format!("{tag}{}{end}", held(self.css(css, None, 0)))
            }
            Says::Link => {
                let (url, media) = linked(&p.text)?;
                let css = self.sheets.get(&url)?.clone();
                let mut out = String::from("<style data-kalka-source=\"");
                escape_attr(&mut out, &url);
                if !media.is_empty() {
                    out.push_str("\" media=\"");
                    escape_attr(&mut out, &media)
                }
                format!("{out}\">{}</style>", held(self.css(&css, Some(&url), 1)))
            }
        })
    }
    /// A sheet with what came. One it brings in takes the place of its `@import`.
    fn css(&mut self, css: &str, base: Option<&str>, deep: usize) -> String {
        let mut out = String::with_capacity(css.len());
        // An `@import` only counts before every rule: once one is written out, those that stay go first.
        let mut first = String::new();
        let mut at = 0;
        for s in Sheet::read(css).spots {
            out.push_str(&css[at..s.from]);
            at = s.to;
            let url = whole(&s.address, base);
            // What a sheet of another site names stays there, wherever the sheet is.
            let there = |a: &str| base.and(url.as_ref()).map(|u| u.clone() + part(a));
            if s.is == Is::Import {
                let own = url.as_ref().filter(|_| deep < DEEPEST).and_then(|u| Some((u, self.sheets.get(u)?.clone())));
                match (own, there(&s.address)) {
                    (Some((u, css)), _) => out.push_str(&under(self.css(&css, Some(u), deep + 1), s.when)),
                    (None, Some(u)) => first.push_str(&format!("@import url(\"{u}\") {};\n", s.when)),
                    (None, None) => first.push_str(&format!("{}\n", &css[s.from..s.to])),
                }
                continue;
            }
            let came = url.as_ref().filter(|_| s.is == Is::Picture).and_then(|u| self.file(u, &s.address));
            match came.or_else(|| there(&s.address)) {
                Some(to) => out.push_str(&format!("url(\"{}\")", to.replace(['"', '\\', '\n'], ""))),
                None => out.push_str(&css[s.from..s.to]),
            }
        }
        out.push_str(&css[at..]);
        first + &out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PNG: &[u8] = b"\x89PNG one";

    fn doc(html: &str) -> (Doc, Id) {
        let mut d = Doc::new();
        d.add_page("");
        let top = d.pages()[0].body;
        d.read_nodes(&format!("<div>{html}</div>"), top);
        let board = d.children(top).next().unwrap();
        (d, board)
    }
    fn brought(html: &str, files: &[(&str, &[u8])]) -> (String, Brought, Vec<String>) {
        let (mut d, top) = doc(html);
        let mut asked = vec![];
        let b = bring_with(places(&d, top), &['a', 'é'], &mut |want| {
            asked.extend(want.iter().cloned());
            files.iter().filter(|f| want.iter().any(|w| w == f.0)).map(|f| (f.0.to_string(), f.1.to_vec())).collect()
        });
        for (p, to) in &b.places {
            match p.name {
                Some(n) => d.set_attr(p.node, n, to),
                None => d.set_text(p.node, to),
            }
        }
        (d.outer_html(top), b, asked)
    }

    #[test]
    fn what_a_design_names_on_other_sites_is_found() {
        let (d, top) = doc("<img src='//cdn.a.com/i.png'><img src='http://b.com/i.png'><img src='https://localhost/i.png'><img src='https://192.168.1.2/i.png'><img src='https://u:p@c.com/i.png'><a href='https://d.com'>x</a>
            <p style='background:url(https://E.com/i.png)'></p><link rel=stylesheet href='https://fonts.googleapis.com/css2?family=X'><link rel='alternate stylesheet' href='https://f.com/a.css'>
            <style>/* url(https://g.com/no.png) */ p{content:'url(https://g.com/no.png)'} @font-face{font-family:'Own';src:url(https://h.com/a.woff2)}</style><video><source src='https://i.com/v.mp4'></video>");
        let p = places(&d, top);
        assert_eq!(sites(&p, &[]), ["cdn.a.com", "e.com", "h.com", "i.com"]);
        assert_eq!(sites(&p, &["Own".into()]), ["cdn.a.com", "e.com", "i.com"]);
    }

    #[test]
    fn they_come_in_the_document() {
        let at = format!("../{}", asset_path(PNG));
        let (html, b, asked) = brought(
            "<img src='https://a.com/i.png#x'><img src='https://a.com/gone.png'><img srcset='https://a.com/s.png 400w, https://a.com/i.png 1800w, https://a.com/xl.png 3000w'><p style='color:red;background:url(https://a.com/i.png)'></p>
             <link rel=stylesheet href='https://a.com/css/s.css' media='screen'><style>@import 'https://a.com/css/m.css' layer(base) print; @import 'https://a.com/css/gone.css'; b{top:0}</style>",
            &[
                ("https://a.com/i.png", PNG),
                ("https://a.com/gone.png", b"<html>Not found"),
                ("https://a.com/css/s.css", b"p{background:url(../i.png),url(no.png)} </STYLE> @font-face{font-family:F;font-weight:bold;src:url(f.eot),url(f.woff2) format('woff2')} @font-face{font-family:F;unicode-range:U+400-4ff;src:url(ru.woff2)}"),
                ("https://a.com/css/m.css", b"i{top:0}"),
                ("https://a.com/css/f.woff2", b"wOF2x"),
            ],
        );
        for has in [
            &*format!("<img src=\"{at}#x\">"),
            "<img src=\"https://a.com/gone.png\">",
            &format!("<img srcset=\"{at} 1800w\">"),
            &format!("background:url(\"{at}\")"),
            &format!("<style data-kalka-source=\"https://a.com/css/s.css\" media=\"screen\">p{{background:url(\"{at}\"),url(\"https://a.com/css/no.png\")}} <\\/STYLE>"),
            "<style>@import 'https://a.com/css/gone.css';\n@layer base {\n@media print {\ni{top:0}\n}\n}  b{top:0}</style>",
        ] {
            assert!(html.contains(has), "{has}\n{html}")
        }
        assert_eq!(b.files.len(), 1);
        assert_eq!(b.fonts, [Font { family: "F".into(), weight: "700".into(), italic: false, range: String::new(), bytes: b"wOF2x".to_vec() }]);
        assert!(!asked.iter().any(|u| u.contains("ru.woff2") || u.contains("f.eot") || u.contains("xl.png")), "{asked:?}");
    }

    #[test]
    fn what_is_broken_ends() {
        for css in ["@import", "@import url(", "@import 'https://a.com/x.css", "@font-face", "@font-face{src:url(", "url(", "p{a:url('https://a.com/é", "\\", "/*", "@font-face{font-family:A;src:url(https://a.com/x)"] {
            brought(&format!("<style>{css}</style><p style=\"{css}//\"></p>"), &[("https://a.com/x.css", b"@import 'x.css'; p{}"), ("https://a.com/x", b"no")]);
        }
        brought("<link rel=stylesheet href='https://a.com/x.css'>", &[("https://a.com/x.css", b"@import 'x.css'; p{}")]);
    }
}
