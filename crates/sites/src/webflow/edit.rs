// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a person does on a page of Webflow, as values of its [`Key`]s: said at once, from what was read.
use super::page::{El, Key, Now, inline, place, short, slug};
use crate::code::css::sound;
use crate::code::digest::xxh64;
use crate::model::*;
use crate::tree::{RAW, Tree};
use crate::{one_line, s};
use serde_json::{Value as Json, json};

/// The item of the classes and the colours of the whole site.
pub const SITE: &str = "site/styles";
/// The classes Kalka makes for one element begin so.
const OWN: &str = "own-";
/// A picture that is not in the library yet, as `plan` calls it.
pub const COMING: &str = "coming";

/// What an edit comes to.
#[derive(Debug, Default)]
pub struct Done {
    /// The item it is written in: another one for what the whole site shares.
    pub item: String,
    pub pairs: Vec<(Key, Json)>,
    pub before: String,
    pub after: String,
}

/// The properties a class of Webflow is seen to take, said one by one.
pub const LOOKS: &[&str] = &["display", "position", "top", "right", "bottom", "left", "z-index", "float", "clear", "color", "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-attachment", "background-clip", "padding-top", "padding-right", "padding-bottom", "padding-left", "margin-top", "margin-right", "margin-bottom", "margin-left", "width", "height", "min-width", "min-height", "max-width", "max-height", "font-size", "font-family", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-transform", "text-decoration", "text-decoration-line", "text-shadow", "text-overflow", "text-wrap", "text-indent", "white-space", "word-break", "direction", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-top-left-radius", "border-top-right-radius", "border-bottom-left-radius", "border-bottom-right-radius", "box-shadow", "opacity", "filter", "backdrop-filter", "transform", "transform-origin", "rotate", "scale", "translate", "mix-blend-mode", "overflow", "overflow-x", "overflow-y", "flex-direction", "flex-wrap", "flex-grow", "flex-shrink", "flex-basis", "align-items", "align-self", "align-content", "justify-content", "justify-items", "justify-self", "row-gap", "column-gap", "grid-template-columns", "grid-template-rows", "grid-template-areas", "grid-auto-flow", "grid-auto-columns", "grid-auto-rows", "grid-column-start", "grid-column-end", "grid-row-start", "grid-row-end", "order", "object-fit", "object-position", "aspect-ratio", "cursor", "visibility", "pointer-events", "outline-width", "outline-style", "outline-color", "outline-offset", "transition", "animation", "mask-image", "clip-path", "fill", "font-feature-settings", "-webkit-line-clamp"];
/// Those that say several of them at once.
pub const SHORT: &[&str] = &["padding", "padding-inline", "padding-block", "margin", "margin-inline", "margin-block", "inset", "border", "border-top", "border-right", "border-bottom", "border-left", "border-width", "border-style", "border-color", "border-radius", "background", "gap", "flex", "flex-flow", "grid-column", "grid-row", "grid-gap", "outline", "place-items", "place-content", "place-self"];
const SIDES: [&str; 4] = ["top", "right", "bottom", "left"];
const CORNERS: [&str; 4] = ["top-left", "top-right", "bottom-right", "bottom-left"];

/// The words of a value, those between parentheses or quotes in one piece.
fn pieces(v: &str, by: char) -> Vec<String> {
    let (mut out, mut now, mut deep, mut quote) = (vec![], String::new(), 0, None);
    for c in v.chars() {
        match c {
            c if quote == Some(c) => quote = None,
            '"' | '\'' if quote.is_none() => quote = Some(c),
            '(' if quote.is_none() => deep += 1,
            ')' if quote.is_none() => deep -= 1,
            _ => {}
        }
        if deep == 0 && quote.is_none() && (c == by || by == ' ' && c.is_whitespace()) {
            if !now.is_empty() {
                out.push(std::mem::take(&mut now))
            }
        } else {
            now.push(c)
        }
    }
    if !now.trim().is_empty() {
        out.push(now)
    }
    out.into_iter().map(|p| p.trim().to_string()).collect()
}
/// A property said the long way, which is how Webflow keeps them. An empty value is one to take away; `None` for what
/// has no long way here.
pub fn long(name: &str, value: &str) -> Option<Vec<(String, String)>> {
    let all = pieces(value, ' ');
    let gone = all.is_empty();
    // One value for four sides, two, three or four.
    let four = |all: &[String]| -> Option<[String; 4]> {
        let at = |i: usize| all.get(i).cloned();
        Some(match all.len() {
            0 => Default::default(),
            1 => [at(0)?, at(0)?, at(0)?, at(0)?],
            2 => [at(0)?, at(1)?, at(0)?, at(1)?],
            3 => [at(0)?, at(1)?, at(2)?, at(1)?],
            4 => [at(0)?, at(1)?, at(2)?, at(3)?],
            _ => return None,
        })
    };
    let two = |a: &str, b: &str, all: &[String]| -> Option<Vec<(String, String)>> {
        let first = all.first().cloned().unwrap_or_default();
        (all.len() < 3).then(|| vec![(a.into(), first.clone()), (b.into(), all.get(1).cloned().unwrap_or(first))])
    };
    let line = |all: &[String]| -> Option<[String; 3]> {
        if all.is_empty() {
            return Some(Default::default());
        }
        let mut out = ["medium".to_string(), "none".to_string(), "currentColor".to_string()];
        let mut had = [false; 3];
        for v in all {
            let i = if ["none", "hidden", "dotted", "dashed", "solid", "double", "groove", "ridge", "inset", "outset"].contains(&v.as_str()) {
                1
            } else if v.starts_with(|c: char| c.is_ascii_digit() || c == '.') || v.starts_with("calc(") || matches!(v.as_str(), "thin" | "medium" | "thick") {
                0
            } else {
                2
            };
            if std::mem::replace(&mut had[i], true) {
                return None;
            }
            out[i] = v.clone()
        }
        // Without a line there is no width: Webflow says so.
        if out[1] == "none" && !had[0] {
            out[0] = "0px".into()
        }
        Some(out)
    };
    let kinds = ["width", "style", "color"];
    let slashed = |a: &str, b: &str| -> Option<Vec<(String, String)>> {
        let v = pieces(value, '/');
        (v.len() < 3).then(|| vec![(a.into(), v.first().cloned().unwrap_or_default()), (b.into(), v.get(1).cloned().unwrap_or_else(|| if gone { String::new() } else { "auto".into() }))])
    };
    Some(match name {
        "padding" | "margin" => SIDES.iter().zip(four(&all)?).map(|(s, v)| (format!("{name}-{s}"), v)).collect(),
        "inset" => SIDES.iter().zip(four(&all)?).map(|(s, v)| (s.to_string(), v)).collect(),
        "padding-inline" | "margin-inline" => two(&name.replace("inline", "left"), &name.replace("inline", "right"), &all)?,
        "padding-block" | "margin-block" => two(&name.replace("block", "top"), &name.replace("block", "bottom"), &all)?,
        "border-radius" if !value.contains('/') => CORNERS.iter().zip(four(&all)?).map(|(c, v)| (format!("border-{c}-radius"), v)).collect(),
        "border-width" | "border-style" | "border-color" => SIDES.iter().zip(four(&all)?).map(|(s, v)| (format!("border-{s}-{}", &name[7..]), v)).collect(),
        "border" => {
            let l = line(&all)?;
            SIDES.iter().flat_map(|s| kinds.iter().zip(&l).map(move |(k, v)| (format!("border-{s}-{k}"), v.clone()))).collect()
        }
        "border-top" | "border-right" | "border-bottom" | "border-left" | "outline" => kinds.iter().zip(line(&all)?).map(|(k, v)| (format!("{name}-{k}"), v)).collect(),
        "background" => match all.as_slice() {
            [] => ["background-color", "background-image"].map(|n| (n.to_string(), String::new())).into(),
            [v] if v == "none" => vec![("background-color".into(), "transparent".into()), ("background-image".into(), "none".into())],
            _ if pieces(value, ',').iter().all(|p| p.contains("gradient(") && pieces(p, ' ').len() == 1) => vec![("background-image".into(), value.trim().into())],
            [v] if v.starts_with("url(") => vec![("background-image".into(), v.clone())],
            [v] => vec![("background-color".into(), v.clone()), ("background-image".into(), "none".into())],
            _ => return None,
        },
        "gap" | "grid-gap" => two("row-gap", "column-gap", &all)?,
        "flex" => {
            let v: [&str; 3] = match all.iter().map(String::as_str).collect::<Vec<_>>()[..] {
                [] => ["", "", ""],
                ["none"] => ["0", "0", "auto"],
                ["auto"] => ["1", "1", "auto"],
                ["initial"] => ["0", "1", "auto"],
                [n] if n.parse::<f64>().is_ok() => [n, "1", "0%"],
                [n, m] if m.parse::<f64>().is_ok() => [n, m, "0%"],
                [n, b] => [n, "1", b],
                [n, m, b] => [n, m, b],
                _ => return None,
            };
            ["flex-grow", "flex-shrink", "flex-basis"].iter().zip(v).map(|(n, v)| (n.to_string(), v.to_string())).collect()
        }
        "flex-flow" => {
            let wrap = all.iter().find(|v| v.contains("wrap")).cloned();
            let way = all.iter().find(|v| !v.contains("wrap")).cloned();
            vec![("flex-direction".into(), way.unwrap_or_else(|| if gone { String::new() } else { "row".into() })), ("flex-wrap".into(), wrap.unwrap_or_else(|| if gone { String::new() } else { "nowrap".into() }))]
        }
        "grid-column" => slashed("grid-column-start", "grid-column-end")?,
        "grid-row" => slashed("grid-row-start", "grid-row-end")?,
        "place-items" => two("align-items", "justify-items", &all)?,
        "place-content" => two("align-content", "justify-content", &all)?,
        "place-self" => two("align-self", "justify-self", &all)?,
        n if LOOKS.contains(&n) => vec![(n.into(), value.trim().into())],
        _ => return None,
    })
}
/// The properties of a style for one width and one state, as keys of a class.
fn looks(now: &Now, class: &[String], style: &Style, size: Size, state: State) -> Result<Vec<(Key, Json)>, Cannot> {
    let (w, p) = place(size, state);
    let mut out = vec![];
    for (name, value) in style {
        if !sound(name, value) || value.contains("!important") {
            return Err(Cannot::Value);
        }
        let known = now.class(class);
        for (mut n, v) in long(name, value).ok_or(Cannot::Kind)? {
            // The way it is said there already: Webflow has two for these.
            let old = format!("grid-{n}");
            if n.ends_with("-gap") && known.is_some_and(|c| c.says.keys().any(|k| k.2 == old)) {
                n = old
            }
            let k = Key::Look(class.to_vec(), (w.into(), p.into(), n));
            out.retain(|o: &(Key, Json)| o.0 != k);
            out.push((k, if v.is_empty() { Json::Null } else { json!(v) }))
        }
    }
    Ok(out)
}
fn is_own(name: &str) -> bool {
    name.strip_prefix(OWN).is_some_and(|n| n.len() == 6 && n.bytes().all(|b| b.is_ascii_hexdigit()))
}
/// The classes everyone shares, without the one Kalka made for this element.
fn shared(classes: &[String]) -> &[String] {
    match classes.split_last() {
        Some((l, rest)) if is_own(l) => rest,
        _ => classes,
    }
}
/// The class [`Reach::Everywhere`] changes from this element: the last one that is not its own.
pub fn everywhere<'n>(now: &'n Now, e: &El) -> Option<&'n super::page::Class> {
    let all = shared(&e.classes);
    (1..=all.len()).rev().find_map(|n| now.class(&all[..n]))
}
/// A name no class has.
fn fresh(now: &Now, id: &str) -> String {
    (0..).map(|n| format!("{OWN}{}", &xxh64(format!("{id}/{n}").as_bytes())[..6])).find(|f| !now.classes.iter().any(|c| c.path.last() == Some(f))).unwrap_or_default()
}

/// The words of an element as HTML, for a page or for who changes them.
pub fn html_of(now: &Now, w: &Json) -> String {
    let mut out = String::new();
    for one in w.as_array().into_iter().flatten() {
        if let Some(t) = one.as_str() {
            kalka_doc::escape_text(&mut out, t);
            continue;
        }
        let kind = one[0].as_str().unwrap_or_default();
        if kind.is_empty() {
            out.push_str("<br>");
            continue;
        }
        let tag = match kind {
            "Strong" => "strong",
            "Emphasized" => "em",
            "Superscript" => "sup",
            "Subscript" => "sub",
            "Link" => "a",
            _ => "span",
        };
        out.push_str(&format!("<{tag}"));
        if kind == "Link" {
            out.push_str(" href=\"");
            kalka_doc::escape_attr(&mut out, &now.href(&one[2]));
            out.push('"')
        }
        let classes: Vec<String> = one[1].as_array().into_iter().flatten().map(|c| slug(&s(c))).collect();
        if !classes.is_empty() {
            out.push_str(&format!(" class=\"{}\"", classes.join(" ")))
        }
        out.push('>');
        out.push_str(&html_of(now, &one[3]));
        out.push_str(&format!("</{tag}>"))
    }
    out
}
/// A text of a page as it is read, its spaces kept.
fn read_text(t: &str) -> String {
    let mut out = String::new();
    let mut rest = t;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        let end = rest.find(';').filter(|e| *e < 12).map_or(1, |e| e + 1);
        let sign = &rest[..end];
        out.push_str(&match sign {
            "&nbsp;" | "&#160;" | "&#xa0;" | "&#xA0;" => "\u{a0}".to_string(),
            "&#32;" => " ".into(),
            s => one_line(s),
        });
        rest = &rest[end..]
    }
    out.push_str(rest);
    // A line that is cut in the source is one all the same.
    out.replace(['\n', '\r', '\t'], " ")
}
/// New words, `None` when they hold what the words of Webflow cannot.
pub fn words_of(now: &Now, old: &Json, html: &str) -> Option<Json> {
    let t = Tree::read(html);
    let mut links = vec![];
    let mut classed = vec![];
    known(old, &mut links, &mut classed);
    fn known(w: &Json, links: &mut Vec<Json>, classed: &mut Vec<Vec<String>>) {
        for one in w.as_array().into_iter().flatten().filter(|o| o.is_array()) {
            links.push(one[2].clone());
            classed.push(one[1].as_array().into_iter().flatten().map(s).collect());
            known(&one[3], links, classed)
        }
    }
    struct With<'w> {
        now: &'w Now,
        links: Vec<Json>,
        classed: Vec<Vec<String>>,
    }
    fn say(out: &mut Vec<Json>, t: String) {
        match out.last_mut() {
            _ if t.is_empty() => {}
            Some(Json::String(l)) => l.push_str(&t),
            _ => out.push(json!(t)),
        }
    }
    fn of(t: &Tree, n: usize, w: &With) -> Option<Json> {
        let node = &t.all[n];
        let (mut out, mut at) = (vec![], node.inner.start);
        for b in &node.below {
            let one = &t.all[*b];
            say(&mut out, read_text(&t.html[at..one.open.start]));
            at = one.end;
            let classes = t.classes(*b);
            // A class by what it is called in the page: one of the words before, or one of the site.
            let named = if classes.is_empty() { vec![] } else { w.classed.iter().find(|c| c.iter().map(|c| slug(c)).eq(classes.iter().cloned())).cloned().or_else(|| w.now.classes.iter().map(|c| &c.path).find(|p| p.iter().map(|c| slug(c)).eq(classes.iter().cloned())).cloned())? };
            let kind = match one.tag.as_str() {
                "strong" | "b" => "Strong",
                "em" | "i" => "Emphasized",
                "sup" => "Superscript",
                "sub" => "Subscript",
                "a" => "Link",
                "br" => "",
                "span" if !named.is_empty() => "Span",
                // One without anything says nothing.
                "span" if t.attr(*b, "style").is_none() => {
                    for v in of(t, *b, w)?.as_array()? {
                        match v {
                            Json::String(t) => say(&mut out, t.clone()),
                            v => out.push(v.clone()),
                        }
                    }
                    continue;
                }
                t if RAW.contains(&t) => return None,
                _ => return None,
            };
            if t.attr(*b, "style").is_some_and(|s| !s.is_empty()) {
                return None;
            }
            let link = if kind == "Link" {
                let to = t.attr(*b, "href").unwrap_or_default();
                let old = w.links.iter().find(|l| !l.is_null() && w.now.href(l) == to);
                w.now.linked(old.unwrap_or(&Json::Null), &to)
            } else {
                Json::Null
            };
            let inner = of(t, *b, w)?;
            // An empty mark is what is left of one when its words are taken away.
            if !kind.is_empty() && inner == json!([]) {
                continue;
            }
            out.push(json!([kind, named, link, inner]))
        }
        say(&mut out, read_text(&t.html[at..node.inner.end]));
        Some(json!(out))
    }
    of(&t, 0, &With { now, links, classed })
}

/// Pieces that only make sense together, so that one is not moved out, copied or added alone.
fn is_part(kind: &str) -> bool {
    matches!(kind, "ListItem" | "Icon" | "DynamoList" | "DynamoItem" | "DynamoEmpty" | "TabsMenu" | "TabsLink" | "TabsContent" | "TabsPane" | "SliderMask" | "SliderSlide" | "SliderArrow" | "SliderNav" | "DropdownToggle" | "DropdownList" | "DropdownLink" | "NavbarMenu" | "NavbarButton" | "NavbarLink" | "NavbarBrand" | "FormSuccessMessage" | "FormErrorMessage" | "Slot")
}
/// Whether anything can be put in it.
fn holds(e: &El) -> bool {
    matches!(e.kind.as_str(), "Body" | "Block" | "Section" | "Container" | "BlockContainer" | "Grid" | "Row" | "Column" | "Link" | "LinkBlock" | "ListItem" | "DOM" | "DynamoItem" | "DynamoEmpty" | "TabsPane" | "SliderSlide" | "DropdownList" | "NavbarMenu" | "FormForm" | "FormSuccessMessage" | "FormErrorMessage" | "HFlex" | "VFlex" | "QuickStack" | "Cell") && !e.is_words() && !e.bound.contains_key("text")
}
/// Whether Kalka can make another one that is the very same.
pub fn makes(e: &El) -> bool {
    let known = matches!(e.kind.as_str(), "Heading" | "Paragraph" | "Block" | "Section" | "Link" | "Image" | "List" | "ListItem" | "Blockquote" | "DOM") || inline(&e.kind);
    known && e.bound.is_empty() && !(e.kind == "Link" && e.link.is_null()) && e.below.iter().all(makes)
}
/// It cannot go away: Webflow has no way to hide it.
pub fn stays(e: &El) -> bool {
    e.kind == "Body" || e.shows.is_some() || e.kind == "Slot" || e.bound.contains_key("visibility") || inline(&e.kind)
}
pub fn is_fixed(e: &El) -> bool {
    e.kind == "Body" || is_part(&e.kind) && e.kind != "ListItem"
}
/// The collection whose content is shown there: that of the closest list, or of the page itself.
pub fn list_of(up: &[&El], page: Option<&str>) -> Option<String> {
    up.iter().rev().find(|u| u.kind == "DynamoWrapper").map(|u| s(&u.list["list"])).or_else(|| page.map(Into::into)).filter(|l| !l.is_empty())
}

/// The elements over this one, from the top.
pub fn above<'e>(tree: &'e El, id: &str) -> Vec<&'e El> {
    let mut out = vec![];
    tree.each(&mut vec![], &mut |e, up| {
        if e.id == id {
            out = up.to_vec()
        }
    });
    out
}
fn ids(e: &El) -> Vec<String> {
    e.below.iter().map(|b| b.id.clone()).collect()
}

pub struct Editor<'n> {
    pub now: &'n Now,
    /// The item whose piece it is, and the content a template is seen with: its list.
    pub item: &'n str,
    pub page: Option<&'n str>,
    /// What the new elements are numbered from.
    pub seed: &'n str,
}
impl Editor<'_> {
    pub fn edit(&self, at: &str, what: &What) -> Result<Done, Cannot> {
        if let What::Color { id, value } = what {
            let v = self.now.vars.iter().find(|v| v.id == *id).ok_or(Cannot::Unknown)?;
            if v.kind != "Color" || !sound("color", value) || value.trim().is_empty() || value.contains("var(") {
                return Err(Cannot::Value);
            }
            return Ok(Done { item: SITE.into(), pairs: vec![(Key::Color(id.clone()), json!(value.trim()))], before: v.value.clone(), after: value.trim().into() });
        }
        let tree = self.now.trees.get(self.item).ok_or(Cannot::Unknown)?;
        let e = super::page::at(tree, at).ok_or(Cannot::Unknown)?;
        // The words of an element are not pieces of their own.
        if inline(&e.kind) {
            return Err(Cannot::Unknown);
        }
        let mut d = self.one(tree, e, what)?;
        if d.item.is_empty() {
            d.item = self.item.into()
        }
        // What is not there yet is said whole, with all that was done to it since.
        if d.pairs.iter().any(|p| p.0.element().is_some_and(|i| i.starts_with(super::page::NEW)) && !matches!(p.0, Key::New(_))) {
            d.pairs = self.within(tree, d.pairs)?
        }
        Ok(d)
    }
    fn within(&self, tree: &El, pairs: Vec<(Key, Json)>) -> Result<Vec<(Key, Json)>, Cannot> {
        let mut then = self.now.clone();
        let mut n = 0;
        let seed = xxh64(format!("{}{pairs:?}", self.seed).as_bytes());
        let mut next = || {
            n += 1;
            format!("{}w{}{n}", super::page::NEW, &seed[..8])
        };
        for (k, v) in &pairs {
            then.set(self.item, k, v, &mut next)
        }
        let after = then.trees.get(self.item).ok_or(Cannot::Unknown)?;
        let mut out: Vec<(Key, Json)> = vec![];
        for (k, v) in pairs {
            let Some(id) = k.element().filter(|i| i.starts_with(super::page::NEW) && !matches!(k, Key::New(_))) else {
                out.push((k, v));
                continue;
            };
            let root = above(tree, id).into_iter().find(|u| u.is_new()).map_or(id, |u| u.id.as_str());
            let Some(e) = after.find(root) else { continue };
            // Something of the page put in what is still to be made: it would have to be made again too.
            if e.all().iter().any(|b| !b.is_new() && !inline(&b.kind)) {
                return Err(Cannot::Kind);
            }
            let k = Key::New(root.into());
            out.retain(|o| o.0 != k);
            out.push((k, e.kept()))
        }
        Ok(out)
    }
    fn one(&self, tree: &El, e: &El, what: &What) -> Result<Done, Cannot> {
        let now = self.now;
        let up = above(tree, &e.id);
        let done = |pairs, before: String, after: String| Ok(Done { item: String::new(), pairs, before, after });
        match what {
            What::Words(html) => {
                if e.bound.contains_key("text") {
                    return Err(Cannot::Given);
                }
                if !e.is_words() {
                    return Err(Cannot::Kind);
                }
                let old = e.words();
                let new = words_of(now, &old, html).ok_or(Cannot::Value)?;
                let read = |w: &Json| one_line(&super::page::flat(w));
                done(vec![(Key::Words(e.id.clone()), new.clone())], read(&old), read(&new))
            }
            What::Link(l) => {
                if e.link.is_null() {
                    return Err(Cannot::Kind);
                }
                if e.link["sourceType"].is_string() {
                    return Err(Cannot::Given);
                }
                if l.chars().any(char::is_control) || l.trim().to_lowercase().starts_with("javascript:") {
                    return Err(Cannot::Value);
                }
                let new = now.linked(&e.link, l);
                done(vec![(Key::Link(e.id.clone()), new.clone())], now.href(&e.link), now.href(&new))
            }
            What::Picture { picture, alt } => {
                if e.kind != "Image" {
                    return Err(Cannot::Kind);
                }
                if e.bound.contains_key("assetId") {
                    return Err(Cannot::Given);
                }
                let id = match picture {
                    Picture::There(p) if p.id.is_empty() => now.assets.iter().find(|a| *a.1 == p.address).map(|a| a.0.clone()).ok_or(Cannot::Value)?,
                    Picture::There(p) => p.id.clone(),
                    Picture::New { .. } => COMING.into(),
                };
                let alt = match alt {
                    Some(a) => Some(a.clone()),
                    // Words of its own were said of the picture before.
                    None if id == e.asset => e.alt.clone(),
                    None => None,
                };
                done(vec![(Key::Picture(e.id.clone()), json!([id, alt]))], now.assets.get(&e.asset).cloned().unwrap_or_default(), called(picture))
            }
            What::Style { style, size, state, reach } => self.style(e, style, *size, *state, *reach),
            What::Show(field) => {
                let list = list_of(&up, self.page).ok_or(Cannot::Kind)?;
                let bound = e.bound.get("text");
                // A setting of the component it is in.
                if bound.is_some_and(|b| b["sourceType"] != "cms") {
                    return Err(Cannot::Given);
                }
                if bound.is_none() && (!e.is_words() || !matches!(e.kind.as_str(), "Heading" | "Paragraph" | "Block")) {
                    return Err(Cannot::Kind);
                }
                let fields = now.fields.get(&list).map(Vec::as_slice).unwrap_or_default();
                let before = match bound {
                    Some(b) => fields.iter().find(|f| b["fieldId"] == *f.1).map(|f| f.2.clone()).unwrap_or_default(),
                    None => one_line(&super::page::flat(&e.words())),
                };
                match field {
                    Some(f) => {
                        let f = fields.iter().find(|x| x.0 == *f && now.texts.contains(&x.1)).ok_or(Cannot::Value)?;
                        // Marks among its words would not come back.
                        if bound.is_none() && e.below.iter().any(|b| b.kind != "String") {
                            return Err(Cannot::Kind);
                        }
                        done(vec![(Key::Shows(e.id.clone()), json!({ "list": list, "field": f.1 }))], before, f.2.clone())
                    }
                    None if bound.is_none() => Err(Cannot::Kind),
                    None => {
                        let own = now.said.get(&e.id).cloned().unwrap_or_default();
                        done(vec![(Key::Shows(e.id.clone()), json!({ "text": own }))], before, own.clone())
                    }
                }
            }
            What::Repeat { count, by, down } => {
                if e.kind != "DynamoWrapper" {
                    return Err(Cannot::Kind);
                }
                let r = repeat(e);
                // Webflow says it changed the order and does not.
                if (*down, by) != (r.down, &r.by) {
                    return Err(Cannot::Given);
                }
                if !(1..=100).contains(count) {
                    return Err(Cannot::Value);
                }
                done(vec![(Key::Many(e.id.clone()), json!(count))], r.count.to_string(), count.to_string())
            }
            What::Remove => {
                let before = brief(e);
                if e.is_new() {
                    let (p, i) = tree.over(&e.id).ok_or(Cannot::Unknown)?;
                    let mut all = ids(p);
                    all.remove(i);
                    let mut pairs = vec![(Key::Inside(p.id.clone()), json!(all))];
                    if !p.is_new() {
                        pairs.push((Key::New(e.id.clone()), Json::Null))
                    }
                    return done(pairs, before, String::new());
                }
                if stays(e) || up.is_empty() {
                    return Err(Cannot::Locked);
                }
                done(vec![(Key::Hidden(e.id.clone()), json!(true))], before, String::new())
            }
            What::Move { near, side } => {
                let Origin::Piece { item, at } = near else { return Err(Cannot::Unknown) };
                if item != self.item {
                    return Err(Cannot::Kind);
                }
                let n = super::page::at(tree, at).ok_or(Cannot::Unknown)?;
                if is_fixed(e) || n.kind == "Body" {
                    return Err(Cannot::Locked);
                }
                let ((from, _), (to, _)) = (tree.over(&e.id).ok_or(Cannot::Locked)?, tree.over(&n.id).ok_or(Cannot::Locked)?);
                // In itself, or out of the list whose content it shows.
                let dynamo = |id: &str| above(tree, id).iter().rev().find(|u| u.kind == "DynamoItem").map(|u| u.id.clone());
                if e.find(&to.id).is_some() || dynamo(&e.id) != dynamo(&n.id) {
                    return Err(Cannot::Kind);
                }
                if from.id != to.id {
                    self.can_hold(to)?;
                    if is_part(&e.kind) {
                        return Err(Cannot::Kind);
                    }
                }
                if e.id == n.id {
                    return Err(Cannot::Kind);
                }
                let mut all = ids(to);
                all.retain(|i| *i != e.id);
                let at = all.iter().position(|i| *i == n.id).ok_or(Cannot::Unknown)? + (*side == Side::After) as usize;
                all.insert(at, e.id.clone());
                let mut pairs = vec![(Key::Inside(to.id.clone()), json!(all))];
                if from.id != to.id {
                    let mut left = ids(from);
                    left.retain(|i| *i != e.id);
                    pairs.push((Key::Inside(from.id.clone()), json!(left)))
                }
                done(pairs, brief(e), brief(e))
            }
            What::Copy => {
                if !makes(e) {
                    return Err(Cannot::Kind);
                }
                let (p, i) = tree.over(&e.id).ok_or(Cannot::Locked)?;
                let mut n = 0;
                let new = copy(e, &mut |_| self.number(&e.id, &mut n));
                let mut all = ids(p);
                all.insert(i + 1, new.id.clone());
                done(vec![(Key::New(new.id.clone()), new.kept()), (Key::Inside(p.id.clone()), json!(all))], String::new(), brief(e))
            }
            What::Add { new, side } => {
                let (p, i) = tree.over(&e.id).ok_or(Cannot::Locked)?;
                self.can_hold(p)?;
                let mut n = 0;
                let mut pairs = vec![];
                let mut all = ids(p);
                let mut at = i + (*side == Side::After) as usize;
                let mut after = vec![];
                let mut now = self.now.clone();
                for one in new {
                    let made = self.make(&mut now, one, &e.id, &mut n, &mut pairs)?;
                    after.push(brief(&made));
                    all.insert(at, made.id.clone());
                    at += 1;
                    pairs.push((Key::New(made.id.clone()), made.kept()))
                }
                pairs.push((Key::Inside(p.id.clone()), json!(all)));
                done(pairs, String::new(), after.join(", "))
            }
            What::Value(_) | What::Color { .. } | What::Another { .. } | What::Place { .. } => Err(Cannot::Kind),
        }
    }
    fn can_hold(&self, p: &El) -> Result<(), Cannot> {
        if holds(p) { Ok(()) } else { Err(Cannot::Kind) }
    }
    /// What an element that does not exist yet is called: another name each time, and the same when `plan` and `send`
    /// say the same edit.
    fn number(&self, near: &str, n: &mut usize) -> String {
        *n += 1;
        let taken = |id: &str| self.now.trees.values().any(|t| t.find(id).is_some());
        (0..).map(|k| format!("{}{}", super::page::NEW, &xxh64(format!("{}/{near}/{n}/{k}", self.seed).as_bytes())[..12])).find(|id| !taken(id)).unwrap_or_default()
    }
    fn style(&self, e: &El, style: &Style, size: Size, state: State, reach: Reach) -> Result<Done, Cannot> {
        let now = self.now;
        if e.shows.is_some() || e.kind == "Slot" {
            return Err(Cannot::Kind);
        }
        let said = |v: &Style| v.iter().map(|(n, v)| format!("{n}: {v}")).collect::<Vec<_>>().join("; ");
        let was = |class: &[String], pairs: &[(Key, Json)]| {
            let c = now.class(class);
            let one = |k: &Key| if let Key::Look(_, at) = k { Some(format!("{}: {}", at.2, c?.says.get(at)?)) } else { None };
            pairs.iter().filter_map(|p| one(&p.0)).collect::<Vec<_>>().join("; ")
        };
        if reach == Reach::Everywhere {
            let c = everywhere(now, e).ok_or(Cannot::Kind)?;
            if c.borrowed {
                return Err(Cannot::Locked);
            }
            let pairs = looks(now, &c.path, style, size, state)?;
            let before = was(&c.path, &pairs);
            return Ok(Done { item: SITE.into(), pairs, before, after: said(style) });
        }
        // Its own class, made by a change that waits: it goes on with it.
        let alone = || now.trees.values().flat_map(|t| t.all()).filter(|x| x.classes == e.classes).count() == 1;
        if now.fresh.contains(&e.classes) && alone() && e.classes.last().is_some_and(|c| is_own(c)) {
            let pairs = looks(now, &e.classes, style, size, state)?;
            let before = was(&e.classes, &pairs);
            return Ok(Done { pairs, before, after: said(style), item: String::new() });
        }
        // One that is online can have been given to other elements since: a new one takes what it said.
        let mut path = shared(&e.classes).to_vec();
        path.push(fresh(now, &e.id));
        let mut pairs = vec![(Key::Class(path.clone()), json!(true))];
        let mut wanted = looks(now, &path, style, size, state)?;
        if let Some(old) = now.class(&e.classes).filter(|_| shared(&e.classes).len() < e.classes.len()) {
            for (at, v) in &old.says {
                let k = Key::Look(path.clone(), at.clone());
                if !wanted.iter().any(|w| w.0 == k) {
                    pairs.push((k, json!(v)))
                }
            }
        }
        wanted.retain(|w| !w.1.is_null());
        let before = was(&e.classes, &wanted);
        // Taking away what only the shared classes say changes nothing here.
        if wanted.is_empty() && shared(&e.classes).len() == e.classes.len() {
            return Ok(Done { before, after: said(style), ..Done::default() });
        }
        pairs.extend(wanted);
        pairs.push((Key::Classes(e.id.clone()), json!(path)));
        Ok(Done { pairs, before, after: said(style), item: String::new() })
    }
    /// A piece of design as an element, with a class for its looks.
    fn make(&self, now: &mut Now, new: &New, near: &str, n: &mut usize, pairs: &mut Vec<(Key, Json)>) -> Result<El, Cannot> {
        let id = self.number(near, n);
        let mut e = El { id, ..El::default() };
        let style = match new {
            New::Box { style, inner, link, .. } => {
                (e.kind, e.tag) = if link.is_empty() { ("Block".into(), "div".into()) } else { ("Link".into(), "a".into()) };
                if !link.is_empty() {
                    e.link = now.linked(&Json::Null, link)
                }
                for i in inner {
                    e.below.push(self.make(now, i, near, n, pairs)?)
                }
                style
            }
            New::Words { level, html, style } => {
                if *level > 6 {
                    return Err(Cannot::Value);
                }
                (e.kind, e.tag) = if *level > 0 { ("Heading".into(), format!("h{level}")) } else { ("Paragraph".into(), "p".into()) };
                let w = words_of(now, &json!([]), html).ok_or(Cannot::Value)?;
                e.set_words(&w, &mut || self.number(near, n));
                style
            }
            New::Picture { picture, alt, style } => {
                (e.kind, e.tag) = ("Image".into(), "img".into());
                e.asset = match picture {
                    Picture::There(p) if !p.id.is_empty() => p.id.clone(),
                    Picture::There(p) => now.assets.iter().find(|a| *a.1 == p.address).map(|a| a.0.clone()).ok_or(Cannot::Value)?,
                    Picture::New { .. } => COMING.into(),
                };
                e.alt = Some(alt.clone());
                style
            }
            // Its icons are pictures of its library: `as_pictures` made them so.
            New::Drawing { .. } => return Err(Cannot::Kind),
            New::Button { html, link, style } => {
                (e.kind, e.tag) = ("Link".into(), "a".into());
                e.link = now.linked(&Json::Null, link);
                let w = words_of(now, &json!([]), html).ok_or(Cannot::Value)?;
                if w == json!([]) {
                    return Err(Cannot::Value);
                }
                e.set_words(&w, &mut || self.number(near, n));
                style
            }
        };
        if !style.is_empty() || !style.looks.is_empty() {
            let path = vec![fresh(now, &e.id)];
            let k = Key::Class(path.clone());
            now.set("", &k, &json!(true), &mut String::new);
            pairs.push((k, json!(true)));
            pairs.extend(looks(now, &path, style, Size::All, State::Always)?.into_iter().filter(|l| !l.1.is_null()));
            // A tablet there is all that is narrower than a computer.
            for (size, state, look) in style.clone().falling().looks {
                pairs.extend(looks(now, &path, &look, size, state)?.into_iter().filter(|l| !l.1.is_null()))
            }
            e.classes = path
        }
        Ok(e)
    }
}
/// The same with other numbers. An identifier of the page is only for one.
fn copy(e: &El, next: &mut dyn FnMut(&str) -> String) -> El {
    let mut n = El { id: next(&e.id), below: vec![], ..e.clone() };
    n.attrs.retain(|a| !matches!(a.0.as_str(), "id" | "href") && a.0 != super::bring::MARK);
    n.below = e.below.iter().map(|b| copy(b, next)).collect();
    n
}
/// What an element is, in a few words.
fn brief(e: &El) -> String {
    let words: Vec<String> = e.all().iter().filter(|b| b.kind == "String" && !b.text.trim().is_empty()).map(|b| b.text.trim().to_string()).collect();
    let t: String = words.join(" ").chars().take(80).collect();
    if t.is_empty() { e.kind.clone() } else { t }
}
/// The list a wrapper shows.
pub fn repeat(e: &El) -> Repeat {
    let l = &e.list;
    let first = &l["sort"][0];
    Repeat {
        list: s(&l["list"]),
        count: l["limit"].as_u64().unwrap_or(100) as usize,
        by: s(&first["fieldSlug"]),
        down: first["direction"] == "descending",
        only: l["filters"].as_array().into_iter().flatten().map(|f| f.to_string()).collect(),
        skips: l["offset"].as_u64().unwrap_or(0) as usize,
        more: l["pagination"].is_object(),
        none: e.below.iter().any(|b| b.kind == "DynamoEmpty"),
        ..Repeat::default()
    }
}

/// What can be done with each element of a page or of a component.
pub fn all_pieces(now: &Now, item: &str, page: Option<&str>) -> std::collections::BTreeMap<String, Piece> {
    let Some(tree) = now.trees.get(item) else { return Default::default() };
    let mut out = std::collections::BTreeMap::new();
    tree.each(&mut vec![], &mut |e, up| {
        if inline(&e.kind) || e.hidden || up.iter().any(|u| u.is_words() || u.hidden) {
            return;
        }
        let at = up.iter().map(|u| &u.id).chain([&e.id]).map(|i| short(i)).collect::<Vec<_>>().join(".");
        let list = list_of(up, page);
        let bound = e.bound.get("text");
        let field = bound.map(|b| now.fields.get(&s(&b["collectionId"])).and_then(|f| f.iter().find(|f| b["fieldId"] == *f.1)).map(|f| f.0.clone()).unwrap_or_default());
        let cms = bound.is_some_and(|b| b["sourceType"] == "cms");
        let plain = e.is_words() && matches!(e.kind.as_str(), "Heading" | "Paragraph" | "Block") && e.below.iter().all(|b| b.kind == "String");
        out.insert(
            at,
            Piece {
                kind: e.shows.as_ref().map_or_else(|| e.kind.clone(), |_| "Component".into()),
                name: e.shows.as_ref().map(|s| s.1.clone()).unwrap_or_default(),
                words: if e.is_words() { Some(html_of(now, &e.words())) } else { bound.and_then(|_| now.said.get(&e.id)).cloned() },
                picture: (e.kind == "Image" && !e.bound.contains_key("assetId")).then(|| There { id: e.asset.clone(), address: now.assets.get(&e.asset).cloned().unwrap_or_default(), alt: e.alt.clone().unwrap_or_default() }),
                link: (!e.link.is_null() && !e.link["sourceType"].is_string()).then(|| now.href(&e.link)),
                shows: field,
                takes: if list.is_some() && (cms || plain) { Takes::Words } else { Takes::Nothing },
                frees: cms && list.is_some(),
                repeats: (e.kind == "DynamoWrapper").then(|| repeat(e)),
                stays: is_fixed(e),
                kept: stays(e) && !e.is_new(),
                single: !makes(e),
                dated: false,
                shared: everywhere(now, e).filter(|c| !c.borrowed).and_then(|c| c.path.last().cloned()).unwrap_or_default(),
            },
        );
    });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_says_several_things_is_said_the_long_way() {
        let of = |n: &str, v: &str| long(n, v).map(|l| l.iter().map(|(n, v)| format!("{n}:{v}")).collect::<Vec<_>>().join(";")).unwrap_or_else(|| "no".into());
        for (n, v, to) in [
            ("padding", "1px 2px 3px", "padding-top:1px;padding-right:2px;padding-bottom:3px;padding-left:2px"),
            ("margin-inline", "auto", "margin-left:auto;margin-right:auto"),
            ("border-radius", "4px", "border-top-left-radius:4px;border-top-right-radius:4px;border-bottom-right-radius:4px;border-bottom-left-radius:4px"),
            ("border-top", "solid 1px rgb(1, 2, 3)", "border-top-width:1px;border-top-style:solid;border-top-color:rgb(1, 2, 3)"),
            ("border-top", "none", "border-top-width:0px;border-top-style:none;border-top-color:currentColor"),
            ("background", "#fff", "background-color:#fff;background-image:none"),
            ("background", "linear-gradient(red, blue)", "background-image:linear-gradient(red, blue)"),
            ("background", "url(a.png) center / cover", "no"),
            ("gap", "4px 8px", "row-gap:4px;column-gap:8px"),
            ("flex", "1", "flex-grow:1;flex-shrink:1;flex-basis:0%"),
            ("grid-column", "1 / span 2", "grid-column-start:1;grid-column-end:span 2"),
            ("inset", "0", "top:0;right:0;bottom:0;left:0"),
            ("padding", "", "padding-top:;padding-right:;padding-bottom:;padding-left:"),
            ("--mine", "1", "no"),
            ("font", "12px a", "no"),
        ] {
            assert_eq!(of(n, v), to, "{n}: {v}")
        }
        assert!(SHORT.iter().all(|n| long(n, "").is_some_and(|l| l.iter().all(|l| LOOKS.contains(&l.0.as_str())))))
    }
    #[test]
    fn words_go_to_webflow_and_back() {
        let mut now = Now::default();
        now.pages.insert("p9".into(), "/about".into());
        let old = json!(["a ", ["Link", ["Text Link"], { "mode": "page", "to": { "pageId": "p9" }, "openInNewTab": true }, ["b"]], " & c\u{a0}", ["", [], null, []], "d"]);
        let html = html_of(&now, &old);
        assert_eq!(html, "a <a href=\"/about\" class=\"text-link\">b</a> &amp; c\u{a0}<br>d");
        assert_eq!(words_of(&now, &old, &html), Some(old.clone()));
        let w = words_of(&now, &old, "x<b> y </b><span>z</span><i></i>&nbsp;<a href=\"mailto:a@b.c\">m</a>").unwrap();
        assert_eq!(w, json!(["x", ["Strong", [], null, [" y "]], "z\u{a0}", ["Link", [], { "mode": "email", "to": "a@b.c" }, ["m"]]]));
        for bad in ["<img src=x>", "<span style=\"color:red\">a</span>", "<b class=\"none\">a</b>", "<script>1</script>", "<p>a</p>"] {
            assert_eq!(words_of(&now, &old, bad), None, "{bad}")
        }
    }
}
