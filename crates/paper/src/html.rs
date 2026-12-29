// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Elements of React code as the HTML of layers.
use crate::shader;
use kalka_doc::escape_attr;
use kalka_jsx::{Kid, Prop, Tag};
use std::collections::{BTreeSet, HashMap};

/// What a design never holds: code, other pages, and what speaks for a whole page.
const NEVER: &[&str] = &["script", "style", "link", "meta", "base", "title", "head", "template", "noscript", "iframe", "frame", "object", "embed", "portal"];
/// The attributes HTML elements keep. Those of drawings are too many to list: all but what runs code.
const KEPT: &[&str] = &["alt", "title", "type", "placeholder", "value", "width", "height", "colSpan", "rowSpan", "role", "checked", "disabled", "controls", "lang", "dir"];
/// Attributes of drawings whose name has capitals in SVG too.
const CAPITALS: &[&str] = &[
    "viewBox", "preserveAspectRatio", "gradientUnits", "gradientTransform", "spreadMethod", "patternUnits", "patternContentUnits", "patternTransform", "clipPathUnits", "maskUnits", "maskContentUnits",
    "startOffset", "textLength", "lengthAdjust", "pathLength", "markerWidth", "markerHeight", "markerUnits", "refX", "refY", "filterUnits", "primitiveUnits", "stdDeviation", "baseFrequency", "numOctaves",
    "stitchTiles", "tableValues", "kernelMatrix", "edgeMode", "surfaceScale", "specularExponent", "specularConstant", "diffuseConstant", "xChannelSelector", "yChannelSelector",
];
/// The properties a bare number is not a length for.
const BARE: &[&str] = &[
    "opacity", "z-index", "font-weight", "line-height", "flex", "flex-grow", "flex-shrink", "order", "zoom", "scale", "aspect-ratio", "grid-row", "grid-row-start", "grid-row-end", "grid-column", "grid-column-start",
    "grid-column-end", "grid-area", "column-count", "columns", "tab-size", "orphans", "widows", "fill-opacity", "stroke-opacity", "stop-opacity", "flood-opacity", "stroke-miterlimit", "-webkit-line-clamp", "line-clamp",
    "animation-iteration-count",
];

/// Where an artboard is and how large, as far as its code says.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Frame {
    pub at: Option<(f32, f32)>,
    /// What it has when its own style gives it no size in pixels.
    pub size: (Option<f64>, Option<f64>),
}

/// `backgroundColor` as `background-color`, `WebkitTextStroke` as `-webkit-text-stroke`.
fn dashed(name: &str) -> String {
    if name.contains('-') {
        return name.into();
    }
    let mut out = String::with_capacity(name.len() + 4);
    if name.starts_with("ms") && name[2..].starts_with(|c: char| c.is_ascii_uppercase()) {
        out.push('-')
    }
    for c in name.chars() {
        if c.is_ascii_uppercase() {
            out.push('-');
            out.push(c.to_ascii_lowercase())
        } else {
            out.push(c)
        }
    }
    out
}
/// The declarations of a `style`, in their order.
pub fn declarations(t: &Tag) -> Vec<(String, String)> {
    let Some(Prop::Group(all)) = t.prop("style") else { return vec![] };
    let one = |(k, v): &(String, Prop)| {
        let k = dashed(k);
        // How sharp letters look is up to each computer.
        if k.ends_with("font-smoothing") || !k.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) {
            return None;
        }
        let v = match v {
            Prop::Words(s) => s.trim().to_string(),
            Prop::Number(n) if *n == 0.0 || k.starts_with("--") || BARE.contains(&&*k) => n.to_string(),
            Prop::Number(n) => format!("{n}px"),
            _ => return None,
        };
        (!v.is_empty() && is_whole(&v)).then_some((k, v))
    };
    all.iter().filter_map(one).collect()
}
/// Whether a value ends where it should: one that does not would take in what comes after it.
fn is_whole(v: &str) -> bool {
    let (mut open, mut quote, mut chars) = (0, None, v.chars());
    while let Some(c) = chars.next() {
        match (c, quote) {
            ('\\', _) => {
                if chars.next().is_none() {
                    return false;
                }
            }
            (c, Some(q)) => quote = Some(q).filter(|q| *q != c),
            ('"' | '\'', _) => quote = Some(c),
            ('(', _) => open += 1,
            (')', _) => open -= 1,
            ('{' | '}', _) => return false,
            (';', _) if open == 0 => return false,
            _ => {}
        }
        if open < 0 {
            return false;
        }
    }
    open == 0 && quote.is_none()
}

fn is_far(s: &str) -> bool {
    s.starts_with("https://") || s.starts_with("http://")
}
/// Goes through the addresses a value names in `url()`: `with` says what takes the place of each.
fn addresses(v: &str, with: &mut dyn FnMut(&str) -> Option<String>) -> String {
    let (mut out, mut rest) = (String::new(), v);
    while let Some(i) = rest.find("url(") {
        let inside = &rest[i + 4..];
        let lead = inside.len() - inside.trim_start().len();
        let quote = inside[lead..].chars().next().filter(|c| matches!(c, '"' | '\''));
        let from = lead + usize::from(quote.is_some());
        let Some(len) = inside[from..].find(quote.unwrap_or(')')) else { break };
        let said = inside[from..from + len].trim();
        out.push_str(&rest[..i]);
        out.push_str("url(\"");
        out.push_str(&with(said).unwrap_or_else(|| said.replace('"', "%22")));
        out.push_str("\")");
        let after = &inside[from + len..];
        let Some(end) = after.find(')') else { return out };
        rest = &after[end + 1..]
    }
    out.push_str(rest);
    out
}

/// The files of the web that some elements show.
pub fn wants(kids: &[Kid], out: &mut BTreeSet<String>) {
    for t in kids.iter().filter_map(|k| if let Kid::Tag(t) = k { Some(t) } else { None }) {
        out.extend(["src", "href", "xlinkHref", "poster", "image"].iter().filter_map(|p| shown(t, p)).map(String::from));
        for (_, v) in declarations(t) {
            addresses(&v, &mut |u| {
                if is_far(u) {
                    out.insert(u.into());
                }
                None
            });
        }
        wants(&t.kids, out)
    }
}
/// The picture a prop names on the web. The address of a link is no picture.
fn shown<'t>(t: &'t Tag, prop: &str) -> Option<&'t str> {
    let holds = match prop {
        "href" | "xlinkHref" => matches!(&*t.name, "image" | "feImage"),
        "src" => t.name != "video" && t.name != "audio" && t.name != "source",
        _ => true,
    };
    t.prop(prop)?.words().filter(|s| holds && is_far(s))
}

/// Writes elements as layers. `files` says where each file that came is now.
pub struct Writer<'a> {
    pub files: &'a HashMap<String, String>,
    pub out: String,
}

impl Writer<'_> {
    /// Writes one artboard, and answers where it stands when it says so.
    pub fn artboard(&mut self, t: &Tag, title: &str, f: Frame) -> Option<(f32, f32)> {
        let mut css = declarations(t);
        let px = |css: &[(String, String)], k: &str| css.iter().rev().find(|d| d.0 == k).and_then(|d| d.1.strip_suffix("px").unwrap_or(&d.1).parse::<f64>().ok());
        let at = f.at.or_else(|| Some((px(&css, "left")? as f32, px(&css, "top")? as f32)));
        for (k, given) in [("width", f.size.0), ("height", f.size.1)] {
            if let Some(n) = given.filter(|_| px(&css, k).is_none()) {
                // A frame that grows with what it holds keeps doing it.
                let grows = css.iter().any(|d| d.0 == k && d.1.contains("content"));
                if !grows {
                    css.retain(|d| d.0 != k);
                    css.push((k.into(), format!("{n}px")))
                }
            }
        }
        // The canvas places artboards: what they hold is placed in them.
        css.retain(|d| !matches!(&*d.0, "position" | "left" | "top" | "right" | "bottom" | "inset" | "margin"));
        css.push(("position".into(), "relative".into()));
        self.tag(t, Some((title, css)), false);
        at
    }
    pub fn kids(&mut self, kids: &[Kid], drawing: bool) {
        for k in kids {
            match k {
                Kid::Tag(t) => self.tag(t, None, drawing),
                Kid::Words(w) => w.chars().for_each(|c| match c {
                    '&' => self.out.push_str("&amp;"),
                    '<' => self.out.push_str("&lt;"),
                    '>' => self.out.push_str("&gt;"),
                    c => self.out.push(c),
                }),
            }
        }
    }
    fn put(&mut self, name: &str, value: &str) {
        self.out.push(' ');
        self.out.push_str(name);
        self.out.push_str("=\"");
        escape_attr(&mut self.out, value);
        self.out.push('"')
    }
    fn file(&self, address: &str) -> Option<String> {
        self.files.get(address).map(|f| format!("../{f}"))
    }

    fn tag(&mut self, t: &Tag, top: Option<(&str, Vec<(String, String)>)>, drawing: bool) {
        // `motion.div` is a `<div>` that moves; a component from elsewhere is a box with what it holds.
        let own = t.name.rsplit('.').next().unwrap_or("");
        let is_part = own.starts_with(|c: char| c.is_ascii_uppercase());
        let shade = if is_part { shader::read(own, t) } else { None };
        let tag = match own {
            "html" | "body" => "div",
            "Image" if t.prop("src").is_some() => "img",
            _ if is_part => "div",
            s => s,
        };
        if NEVER.contains(&&*tag.to_ascii_lowercase()) || !tag.starts_with(|c: char| c.is_ascii_alphabetic()) || !tag.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
            return;
        }
        let drawing = drawing || tag == "svg";
        let (title, mut css) = match top {
            Some((title, css)) => (Some(title), css),
            None => (None, declarations(t)),
        };
        self.out.push('<');
        self.out.push_str(tag);
        let named = title.or_else(|| ["layer-name", "layerName", "data-name"].iter().find_map(|n| t.prop(n)?.words())).or(is_part.then_some(own));
        if let Some(n) = named.map(str::trim).filter(|n| !n.is_empty()) {
            self.put("data-kalka-name", n)
        }
        if let Some(s) = shade {
            for k in ["width", "height"] {
                if let Some(n) = t.prop(k).and_then(Prop::number).filter(|_| !css.iter().any(|d| d.0 == k)) {
                    css.push((k.into(), format!("{n}px")))
                }
            }
            match s {
                shader::Found::Live(s) => {
                    self.put("data-paper-shader", "");
                    self.put("data-kalka-shader", &s.write())
                }
                shader::Found::Still(look) => {
                    css.push(("background-image".into(), look));
                    css.push(("background-size".into(), "cover".into()))
                }
            }
        }
        for (k, v) in &t.props {
            self.attribute(tag, k, v, drawing, is_part)
        }
        // Sizes hold the padding and the borders in Paper, and wherever such code is meant to go.
        let any = |of: &[&str]| css.iter().any(|d| of.iter().any(|o| d.0.starts_with(o)));
        if any(&["padding", "border"]) && any(&["width", "height", "min-", "max-", "flex-basis"]) && !any(&["box-sizing"]) {
            css.push(("box-sizing".into(), "border-box".into()))
        }
        let mut style = String::new();
        for (k, v) in css {
            let v = addresses(&v, &mut |u| self.file(u));
            style.push_str(&format!("{}{k}: {v}", if style.is_empty() { "" } else { "; " }))
        }
        if !style.is_empty() {
            self.put("style", &style)
        }
        self.out.push('>');
        if matches!(tag, "img" | "br" | "hr" | "input" | "wbr" | "source" | "track" | "col" | "area") {
            return;
        }
        self.kids(&t.kids, drawing);
        self.out.push_str("</");
        self.out.push_str(tag);
        self.out.push('>')
    }

    fn attribute(&mut self, tag: &str, k: &str, v: &Prop, drawing: bool, is_part: bool) {
        let v = match v {
            Prop::Words(s) => s.clone(),
            Prop::Number(n) => n.to_string(),
            Prop::Flag(true) => String::new(),
            _ => return,
        };
        let low = k.to_ascii_lowercase();
        match k {
            "src" | "href" | "xlinkHref" | "poster" => {
                let picture = k == "src" || k == "poster" || matches!(tag, "image" | "feImage");
                let fine = match picture {
                    true => is_far(&v) || v.starts_with("data:image/"),
                    // The parts of a drawing name one another; a link goes to the web, to a page, to someone.
                    false => v.starts_with('#') || !drawing && (is_far(&v) || v.starts_with("mailto:") || v.starts_with("tel:") || v.starts_with('/')),
                };
                if fine && (tag != "div" || k == "href" && !is_part) {
                    let v = self.file(&v).unwrap_or(v);
                    self.put(if k == "xlinkHref" { "href" } else { k }, &v)
                }
            }
            "className" | "class" | "style" | "id" if !drawing || k == "style" => {}
            "className" | "class" => {}
            _ if low.starts_with("on") || low.starts_with("data-kalka") || low.starts_with("layer") || is_part => {}
            _ if drawing => {
                if k.starts_with(|c: char| c.is_ascii_alphabetic()) && k.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) {
                    let named = if CAPITALS.contains(&k) { k.into() } else { dashed(k) };
                    let v = addresses(&v, &mut |_| None);
                    // `url("#a")` is how CSS says it; attributes of drawings do without the quotes.
                    self.put(&named, &v.replace("url(\"#", "url(#").replace("\")", ")"))
                }
            }
            _ if KEPT.contains(&k) || low.starts_with("aria-") && low.bytes().all(|b| b.is_ascii_alphabetic() || b == b'-') => self.put(&low, &v),
            _ => {}
        }
    }
}
