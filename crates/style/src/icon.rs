// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Icons of a set, such as `lucide:heart`: a drawing that knows which icon it is. `data-icon` holds the
//! name, `data-kalka-glyph` a sum of what was drawn when it was placed, to tell whether a person has
//! redrawn it since. The icon takes its colour from `color`.
use crate::{Rgba, Said, props};
use kalka_doc::{Doc, Id, NONE, Name, name, px_text};
use std::sync::LazyLock;

pub static ICON: LazyLock<Name> = LazyLock::new(|| Name::of("data-icon"));
static GLYPH: LazyLock<Name> = LazyLock::new(|| Name::of("data-kalka-glyph"));
/// What a drawing says of itself on its `<svg>`, that another one changes.
const OWN: [&str; 6] = ["viewBox", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"];
/// What an icon can be made of.
const PARTS: [&str; 20] = [
    "svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "defs", "lineargradient", "radialgradient", "stop", "clippath", "mask", "pattern", "symbol", "use", "title", "marker",
];

/// The name of the icon a layer is, empty when it is none.
pub fn icon_of(d: &Doc, id: Id) -> &str {
    if d.node(id).tag_name() == name::SVG { d.attr(id, *ICON) } else { "" }
}
/// `heart` for `lucide:heart`.
pub fn short(icon: &str) -> &str {
    icon.split_once(':').map_or(icon, |i| i.1)
}
/// `lucide` for `lucide:heart`.
pub fn set_of(icon: &str) -> &str {
    icon.split_once(':').map_or("", |i| i.0)
}
/// Small letters, digits and dashes around one colon: it can stand in an address.
pub fn is_name(s: &str) -> bool {
    let plain = |s: &str| !s.is_empty() && s.len() < 100 && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_');
    s.split_once(':').is_some_and(|(a, b)| plain(a) && plain(b))
}

/// Says which icon a drawing is, as it is drawn now.
pub fn mark(d: &mut Doc, id: Id, icon: &str) {
    let sum = sum(d, id);
    d.set_attr(id, *ICON, icon);
    d.set_attr(id, *GLYPH, &sum)
}
/// Leaves a drawing like any other.
pub fn unmark(d: &mut Doc, id: Id) {
    d.remove_attr(id, *ICON);
    d.remove_attr(id, *GLYPH)
}
/// Whether a person changed what an icon draws. One marked by another program is taken as it is.
pub fn is_redrawn(d: &Doc, id: Id) -> bool {
    d.has_attr(id, *GLYPH) && d.attr(id, *GLYPH) != sum(d, id)
}
/// Of the shapes and of how they are painted, not of what Kalka notes on them. FNV-1a: it is kept in files.
fn sum(d: &Doc, id: Id) -> String {
    fn add(d: &Doc, id: Id, h: &mut u64) {
        let mut put = |s: &str| s.bytes().chain([0]).for_each(|b| *h = (*h ^ u64::from(b)).wrapping_mul(0x100_0000_01b3));
        put(d.node(id).tag());
        for a in d.node(id).attrs().iter().filter(|a| !a.name.text().starts_with("data-kalka-")) {
            put(a.name.text());
            put(&a.value)
        }
        d.children(id).for_each(|k| add(d, k, h));
        *h = h.wrapping_mul(31)
    }
    let mut h = 0xcbf2_9ce4_8422_2325;
    d.children(id).for_each(|k| add(d, k, &mut h));
    format!("{h:x}")
}

/// The colour an icon takes. None for one that only has colours of its own, as a flag.
pub fn color_of(s: Said, id: Id) -> Option<Rgba> {
    let takes = s.doc.walk(id).any(|i| s.doc.node(i).attrs().iter().any(|a| matches!(a.name.text(), "fill" | "stroke" | "style" | "stop-color") && a.value.to_ascii_lowercase().contains("currentcolor")));
    takes.then(|| Rgba::parse(&s.inherited(id, "color")).unwrap_or(Rgba::BLACK))
}

/// An icon that comes from outside, with nothing left but what draws it. What its parts are called
/// starts with its name: two icons of a page never answer to the same one.
pub fn clean(svg: &str, icon: &str) -> Option<String> {
    let own = format!("{}-", icon.replace(':', "-"));
    let mut d = Doc::new();
    let holder = d.read_loose(svg, None, &mut |tag, attrs| {
        attrs.retain_mut(|a| {
            let (n, v) = (a.name.text(), a.value.trim());
            let low = v.to_ascii_lowercase();
            let href = matches!(n, "href" | "xlink:href");
            // The only addresses are those of its own parts.
            let far = low.split("url(").skip(1).any(|u| !u.trim_start_matches(['"', '\'', ' ']).starts_with('#')) || href && !v.starts_with('#');
            if far || n.starts_with("on") || n.starts_with("data-") || n == "class" || low.contains("javascript:") {
                return false;
            }
            let new = match n {
                // One taken from a document has it already.
                "id" => format!("{own}{}", v.strip_prefix(&*own).unwrap_or(v)),
                _ if href => format!("#{own}{}", v[1..].strip_prefix(&*own).unwrap_or(&v[1..])),
                _ if low.contains("url(") => ["url(#", "url('#", "url(\"#"].iter().fold(v.to_string(), |v, u| v.replace(&format!("{u}{own}"), u).replace(u, &format!("{u}{own}"))),
                _ => return true,
            };
            a.value = new.into();
            true
        });
        PARTS.contains(&tag)
    });
    let top = d.children(holder).find(|i| d.node(*i).tag_name() == name::SVG)?;
    let raw: Vec<Id> = d.walk(top).filter(|i| d.node(*i).kind() == kalka_doc::Kind::Raw).collect();
    // A comment, a style sheet: nothing that draws.
    if raw.iter().any(|i| !d.node(*i).text().starts_with("<!--")) || !d.children(top).any(|k| d.node(k).kind() == kalka_doc::Kind::Element) {
        return None;
    }
    let out = d.outer_html(top);
    let id = format!(" {}=\"{}\"", name::KALKA_ID.text(), d.attr(top, name::KALKA_ID));
    Some(out.replacen(&id, "", 1))
}
/// A clean icon as a layer of the size its long side is given, and that size.
pub fn layer(svg: &str, icon: &str, side: f32) -> Option<(String, f32, f32)> {
    let mut d = Doc::new();
    let holder = d.read_loose(svg, None, &mut |_, _| true);
    let id = d.children(holder).find(|i| d.node(*i).tag_name() == name::SVG)?;
    let view: Vec<f32> = d.attr(id, Name::of("viewBox")).split([' ', ',']).filter_map(|v| v.parse().ok()).collect();
    let (w, h) = if let [_, _, w, h] = view[..] && w > 0.0 && h > 0.0 { (w, h) } else { (1.0, 1.0) };
    let k = side / w.max(h);
    let (w, h) = (w * k, h * k);
    for n in ["width", "height"] {
        d.remove_attr(id, Name::of(n))
    }
    // Resized out of its proportions, it stretches.
    d.set_attr(id, Name::of("preserveAspectRatio"), "none");
    d.set_attr(id, name::KALKA_NAME, short(icon));
    d.set_attr(id, name::STYLE, &format!("display: block; width: {}; height: {}", px_text(w), px_text(h)));
    mark(&mut d, id, icon);
    Some((d.outer_html(id), w, h))
}

/// Draws another icon in place of one, in its frame and its colour. `svg` is clean. The layer takes its
/// name too, unless a person has named it. Inside a step that is open.
pub fn redraw(d: &mut Doc, id: Id, icon: &str, svg: &str) -> bool {
    let holder = d.read_loose(svg, None, &mut |_, _| true);
    let Some(from) = d.children(holder).find(|i| d.node(*i).tag_name() == name::SVG) else {
        d.scrap(holder);
        return false;
    };
    let (was, named) = (icon_of(d, id).to_string(), d.layer_name(id));
    if named == short(&was) || named == was {
        d.set_attr(id, name::KALKA_NAME, short(icon))
    }
    for k in d.children(id).collect::<Vec<_>>() {
        d.remove(k)
    }
    for n in OWN.map(Name::of) {
        let v = d.attr(from, n).to_string();
        if !v.is_empty() {
            d.set_attr(id, n, &v)
        } else if d.has_attr(id, n) {
            d.remove_attr(id, n)
        }
    }
    d.set_attr(id, Name::of("preserveAspectRatio"), "none");
    for k in d.children(from).collect::<Vec<_>>() {
        d.loosen(k);
        d.insert(k, id, NONE)
    }
    d.scrap(holder);
    // What was noted of the paints of the old one.
    props::set(d, id, [("fills", None), ("strokes", None)]);
    mark(d, id, icon);
    true
}

/// Words sets put after the name of an icon for the way it is drawn, as in `-bold`. What is left without
/// them is what it shows, that other sets mostly call the same.
const WAYS: [&str; 22] = [
    "outline", "outlined", "line", "linear", "bold", "fill", "filled", "solid", "duotone", "twotone", "thin", "light", "regular", "rounded", "round", "sharp", "broken", "bulk", "stroke", "mini", "micro", "alt",
];
/// What an icon shows: `trash` for `lucide:trash-2`.
pub fn subject(icon: &str) -> &str {
    let mut s = short(icon);
    while let Some((start, end)) = s.rsplit_once('-') {
        if start.is_empty() || !(WAYS.contains(&end) || !end.is_empty() && end.bytes().all(|b| b.is_ascii_digit())) {
            break;
        }
        s = start
    }
    s
}
/// The icon of a set that shows the same: the one with the plainest name.
pub fn alike<'a>(icon: &str, names: &'a [String]) -> Option<&'a String> {
    let of = subject(icon);
    names.iter().filter(|n| subject(n) == of).min_by_key(|n| (short(n) != short(icon), n.len()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Rules;

    const HEART: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><defs><clipPath id="a"><path d="M0 0H9"/></clipPath></defs><path clip-path="url(#a)" fill="none" stroke="currentColor" d="M1 1H9"/></svg>"##;

    #[test]
    fn an_icon_only_draws() {
        let c = clean(HEART, "lucide:heart").unwrap();
        assert!(c.contains("id=\"lucide-heart-a\"") && c.contains("url(#lucide-heart-a)") && !c.contains("data-kalka"), "{c}");
        assert!(clean("<p>no</p>", "a:b").is_none() && clean("<svg></svg>", "a:b").is_none() && clean("<svg><style>*{}</style><path/></svg>", "a:b").is_none());
        let bad = clean(r##"<svg onload="x"><g onclick="y" fill="url(http://a/b)"><path d="M0 0"/><use href="http://a"/><use href="#q"/><image href="http://a"/><foreignObject><p/></foreignObject></g></svg>"##, "a:b").unwrap();
        assert!(!["onload", "onclick", "http", "image", "foreign"].iter().any(|w| bad.to_lowercase().contains(w)) && bad.contains("#a-b-q"), "{bad}");
        assert!(is_name("mdi:cat-2") && !["mdi", "mdi:", ":a", "a:b:c", "a:../b", "A:b"].iter().any(|n| is_name(n)))
    }

    #[test]
    fn an_icon_is_placed_redrawn_and_swapped() {
        let (html, w, h) = layer(&clean(HEART.replace("0 0 24 24", "0 0 48 24").as_str(), "lucide:heart").unwrap(), "lucide:heart", 24.0).unwrap();
        assert_eq!((w, h), (24.0, 12.0));
        let mut d = Doc::new();
        let (page, _) = d.read_page(&format!("<body>{html}</body>"));
        let id = d.children(page).next().unwrap();
        assert_eq!((icon_of(&d, id), d.layer_name(id).as_str(), is_redrawn(&d, id)), ("lucide:heart", "heart", false));
        let color = |d: &Doc| color_of(Said { doc: d, rules: &Rules::read(d.sheets()) }, id);
        assert_eq!(color(&d), Some(Rgba::BLACK));
        d.begin("Edit");
        d.set_style(id, "color", "#ff0000");
        assert!(!is_redrawn(&d, id));
        assert_eq!(color(&d).unwrap().digits(), "FF0000");
        let path = d.children(id).nth(1).unwrap();
        d.set_attr(path, Name::of("d"), "M0 0H1");
        assert!(is_redrawn(&d, id));
        assert!(redraw(&mut d, id, "tabler:star", "<svg viewBox=\"0 0 10 10\"><path fill=\"#112233\" d=\"M0 0H7\"/></svg>"));
        d.commit();
        assert_eq!((icon_of(&d, id), d.layer_name(id).as_str(), is_redrawn(&d, id), color(&d)), ("tabler:star", "star", false, None));
        assert_eq!((d.children(id).count(), d.attr(id, Name::of("viewBox")), d.style(id, "color")), (1, "0 0 10 10", "#ff0000"));
        d.undo();
        assert_eq!((icon_of(&d, id), d.children(id).count()), ("lucide:heart", 2))
    }

    #[test]
    fn other_sets_have_the_same_icon() {
        assert_eq!([subject("lucide:trash-2"), subject("ph:star-bold"), subject("x:line"), subject("solar:home-2-linear")], ["trash", "star", "line", "home"]);
        let names = ["mdi:home-outline", "mdi:home", "mdi:homes"].map(String::from);
        assert_eq!(alike("lucide:home", &names), Some(&names[1]));
        assert_eq!(alike("a:home-outline", &names), Some(&names[0]));
        assert_eq!(alike("a:cat", &names), None)
    }
}
