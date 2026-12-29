// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Text: how letters, lines and paragraphs are set.
use crate::props::{self, num, num_of, restyle};
use crate::value::{list, number, show, to_px, words};
use crate::Said;
use kalka_doc::{Doc, Id};

/// The unit of the space between lines or letters.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Measure {
    #[default]
    Auto,
    Pixels,
    Percent,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Case {
    #[default]
    Original,
    Upper,
    Lower,
    Title,
}
impl Case {
    pub const ALL: [Case; 4] = [Case::Original, Case::Upper, Case::Lower, Case::Title];
    pub fn name(self) -> &'static str {
        ["Original", "Uppercase", "Lowercase", "Title case"][self as usize]
    }
    pub fn css(self) -> &'static str {
        ["none", "uppercase", "lowercase", "capitalize"][self as usize]
    }
}

/// What most fonts do unless they are told not to.
pub const FEATURES: [(&str, &str); 3] = [("liga", "Standard ligatures"), ("calt", "Contextual alternates"), ("kern", "Kerning")];

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Letters {
    /// The first family asked for.
    pub family: String,
    pub weight: f32,
    pub size: f32,
    /// In the unit beside it; the size of the letters times 1.2 when it is automatic.
    pub line: (f32, Measure),
    pub spacing: (f32, Measure),
    pub italic: bool,
    pub underline: bool,
    pub strike: bool,
    pub case: Case,
    /// Left, centre, right, justified.
    pub across: u8,
    /// Top, middle, bottom.
    pub down: u8,
    /// The lines after which it is cut; 0 shows it whole.
    pub lines: u32,
    pub features: [bool; 3],
    /// Right to left, left to right, or as its words are.
    pub direction: Option<bool>,
    /// Between paragraphs, before their first line, and between the items of a list.
    pub paragraph: [f32; 3],
}

pub const DEFAULT_FAMILY: &str = "Inter";
const PARAGRAPH: [&str; 3] = ["paragraphSpacing", "paragraphIndent", "listSpacing"];

pub fn unquoted(family: &str) -> String {
    family.trim().trim_matches(['"', '\'']).to_string()
}

/// How much larger than those around the letters of a tag are, when nothing says their size.
fn scale_of(tag: &str) -> f32 {
    match tag {
        "h1" => 2.0,
        "h2" => 1.5,
        "h3" => 1.17,
        "h5" => 0.83,
        "h6" => 0.67,
        "small" => 1.0 / 1.2,
        _ => 1.0,
    }
}
/// What a browser says of the letters of a button or a field: they take none of them from what holds them.
fn of_control(tag: &str, name: &str) -> Option<&'static str> {
    if !matches!(tag, "button" | "input" | "select" | "textarea") {
        return None;
    }
    Some(match name {
        "font-family" => "Arial",
        "font-size" => "13.333px",
        "text-align" if tag == "button" => "center",
        "text-align" => "start",
        "text-transform" => "none",
        "font-weight" | "font-style" | "letter-spacing" | "line-height" => "normal",
        _ => return None,
    })
}
/// A property words take from what holds them, where some tags say it by themselves.
fn or_by_tag(s: Said, id: Id, name: &str, tags: &[&str], theirs: &'static str) -> String {
    for i in s.doc.up(id) {
        let v = s.get(i, name);
        match &*v {
            "" => {}
            "inherit" => continue,
            _ => return v.into_owned(),
        }
        if tags.contains(&s.doc.node(i).tag()) {
            return theirs.into();
        }
        if let Some(v) = of_control(s.doc.node(i).tag(), name) {
            return v.into();
        }
    }
    String::new()
}

/// The letters of a part of a text: a line under the whole is under its parts too.
pub fn letters_in(s: Said, part: Id, whole: Id) -> Letters {
    let mut l = letters(s, part);
    for i in s.doc.up(part).take_while(|i| *i != whole).skip(1).chain([whole]) {
        let (under, through) = lines(s, i);
        l.underline |= under;
        l.strike |= through
    }
    l
}
/// A line under the words, and one through them.
fn lines(s: Said, id: Id) -> (bool, bool) {
    match s.last(id, &["text-decoration", "text-decoration-line"]) {
        Some(d) => {
            let v = s.solve(id, d.1);
            let has = |w: &str| words(&v).any(|x| x == w);
            (has("underline"), has("line-through"))
        }
        None => (matches!(s.doc.node(id).tag(), "u" | "ins"), matches!(s.doc.node(id).tag(), "s" | "del" | "strike")),
    }
}

pub fn letters(s: Said, id: Id) -> Letters {
    let get = |n: &str| or_by_tag(s, id, n, &[], "");
    let size = font_size(s, id);
    let line = get("line-height");
    let line = match number(&line) {
        Some((n, "px")) => (n, Measure::Pixels),
        Some((n, "%")) => (n, Measure::Percent),
        Some((n, "" | "em")) => (n * 100.0, Measure::Percent),
        _ => (size * 1.2, Measure::Auto),
    };
    let gap = get("letter-spacing");
    let spacing = match number(&gap) {
        Some((n, "em")) => (n * 100.0, Measure::Percent),
        Some((n, "%")) => (n, Measure::Percent),
        Some((n, _)) => (n, Measure::Pixels),
        None => (0.0, Measure::Pixels),
    };
    let (underline, strike) = lines(s, id);
    let features = get("font-feature-settings");
    let own = props::read(s.doc, id);
    let cut = s.last(id, &["-webkit-line-clamp", "line-clamp"]).and_then(|c| c.1.parse().ok()).unwrap_or(0);
    Letters {
        family: list(&get("font-family")).next().map_or(DEFAULT_FAMILY.into(), unquoted),
        weight: match &*or_by_tag(s, id, "font-weight", &["b", "strong", "h1", "h2", "h3", "h4", "h5", "h6", "th"], "bold") {
            "bold" | "bolder" => 700.0,
            w => number(w).map_or(400.0, |n| n.0),
        },
        size,
        line,
        spacing,
        italic: matches!(&*or_by_tag(s, id, "font-style", &["i", "em", "cite", "var", "dfn", "address"], "italic"), v if v.starts_with("italic") || v.starts_with("oblique")),
        underline,
        strike,
        case: Case::ALL.into_iter().find(|c| c.css() == get("text-transform")).unwrap_or_default(),
        across: match &*get("text-align") {
            "center" => 1,
            "right" | "end" => 2,
            "justify" => 3,
            _ => 0,
        },
        down: match &*s.get(id, "align-content") {
            "center" => 1,
            "end" | "flex-end" => 2,
            "" if s.doc.node(id).tag() == "button" => 1,
            _ => 0,
        },
        lines: if cut == 0 && s.get(id, "text-overflow") == "ellipsis" { 1 } else { cut },
        features: FEATURES.map(|f| {
            let own = list(&features).find_map(|one| {
                let mut w = words(one);
                (w.next()?.trim_matches(['"', '\'']) == f.0).then(|| !matches!(w.next(), Some("0" | "off")))
            });
            own.unwrap_or(true)
        }),
        direction: match &*s.get(id, "direction") {
            "rtl" => Some(true),
            "ltr" => Some(false),
            _ => None,
        },
        paragraph: PARAGRAPH.map(|k| num_of(own.get(k), 0.0)),
    }
}
/// The size of the letters of a layer, in pixels.
pub fn font_size(s: Said, id: Id) -> f32 {
    // `em` and `%` are of the size around: worked out from the outside in.
    let mut scale = 1.0;
    for i in s.doc.up(id) {
        let tag = s.doc.node(i).tag();
        let v = s.get(i, "font-size");
        let v = if v.is_empty() { of_control(tag, "font-size").unwrap_or_default() } else { &v };
        match number(v) {
            Some((n, "px")) => return n * scale,
            Some((n, "rem")) => return n * 16.0 * scale,
            Some((n, "pt")) => return n * 4.0 / 3.0 * scale,
            Some((n, "em")) => scale *= n,
            Some((n, "%")) => scale *= n / 100.0,
            _ => scale *= scale_of(tag),
        }
    }
    16.0 * scale
}

/// A family as CSS says it.
pub fn family_css(family: &str) -> String {
    let f: String = family.chars().filter(|c| !c.is_control() && !matches!(c, '"' | '\\' | ';' | '{' | '}')).collect();
    let plain = !f.is_empty() && f.chars().all(|c| c.is_alphanumeric() || c == '-') && !f.starts_with(|c: char| c.is_ascii_digit());
    if plain { f } else { format!("\"{f}\"") }
}
/// `size` is that of the letters: a percent is a share of it.
pub fn set_line(d: &mut Doc, id: Id, to: (f32, Measure)) {
    let n = to.0.max(0.0);
    let css = match to.1 {
        Measure::Auto => "normal".into(),
        Measure::Pixels => to_px(n),
        Measure::Percent => show(n / 100.0, 4),
    };
    restyle(d, id, &[("line-height", css)]);
    if props::member(d, id, "lineHeightUnit").is_some() {
        props::set(d, id, [("lineHeightUnit", None)])
    }
}
/// The same space in another unit.
pub fn in_unit(now: (f32, Measure), to: Measure, size: f32) -> (f32, Measure) {
    let px = if now.1 == Measure::Percent { now.0 * size / 100.0 } else { now.0 };
    (if to == Measure::Percent { (px / size.max(0.01) * 100.0).round() } else { (px * 100.0).round() / 100.0 }, to)
}
pub fn spacing_css(to: (f32, Measure)) -> String {
    match to {
        (0.0, _) => "0px".into(),
        (n, Measure::Percent) => format!("{}em", show(n / 100.0, 4)),
        (n, _) => to_px(n),
    }
}
pub fn set_across(d: &mut Doc, id: Id, at: u8) {
    restyle(d, id, &[("text-align", ["left", "center", "right", "justify"][at.min(3) as usize])])
}
pub fn set_down(d: &mut Doc, id: Id, at: u8) {
    restyle(d, id, &[("align-content", ["", "center", "end"][at.min(2) as usize])])
}
/// Cuts a text after some lines, with an ellipsis; 0 shows it whole.
pub fn set_lines(d: &mut Doc, id: Id, lines: u32) {
    let on = |v: &str, yes: bool| if yes { v.to_string() } else { String::new() };
    let was_one = d.style(id, "white-space") == "nowrap";
    let mut css = vec![
        ("overflow", on("hidden", lines > 0)),
        ("text-overflow", on("ellipsis", lines == 1)),
        ("display", on("-webkit-box", lines > 1)),
        ("-webkit-box-orient", on("vertical", lines > 1)),
        ("-webkit-line-clamp", on(&lines.to_string(), lines > 1)),
    ];
    if lines == 1 || was_one {
        css.push(("white-space", if lines == 1 { "nowrap" } else { "pre-wrap" }.into()))
    }
    restyle(d, id, &css)
}
pub fn set_feature(d: &mut Doc, id: Id, now: &str, tag: &str, on: bool) {
    let mut all: Vec<String> = list(now).filter(|o| *o != "normal" && !words(o).next().is_some_and(|w| w.trim_matches(['"', '\'']) == tag)).map(|o| o.replace('\'', "\"")).collect();
    if !on {
        all.push(format!("\"{tag}\" 0"))
    }
    restyle(d, id, &[("font-feature-settings", if all.is_empty() && !now.is_empty() { "normal".into() } else { all.join(", ") })])
}
pub fn set_direction(d: &mut Doc, id: Id, to: Option<bool>) {
    restyle(d, id, &[("direction", to.map_or("", |r| if r { "rtl" } else { "ltr" }))])
}
/// Between paragraphs, before their first line, or between the items of a list.
pub fn set_paragraph(d: &mut Doc, id: Id, which: usize, to: f32) {
    let key = PARAGRAPH[which.min(2)];
    // Taken back to nothing, it is still said: the paragraphs would keep the space they have.
    let said = to != 0.0 || props::member(d, id, key).is_some();
    props::set(d, id, [(key, said.then(|| num(to)))]);
    if which == 1 {
        restyle(d, id, &[("text-indent", if to == 0.0 { String::new() } else { to_px(to) })])
    }
}

/// How a text takes its size: as wide as its lines, as high as them, or neither.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Extent {
    Width,
    Height,
    Fixed,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Rules;

    #[test]
    fn letters_come_from_what_holds_them() {
        let mut d = Doc::new();
        let (page, _) = d.read_page("<body><div style='font: x; font-family: \"Open Sans\", serif; font-size: 20px; font-weight: bold; line-height: 1.5; text-align: center'><p style='font-size: 0.5em; letter-spacing: 0.02em; font-feature-settings: \"liga\" 0'>a</p></div></body>");
        let p = d.layers(d.layers(page).next().unwrap()).next().unwrap();
        let r = Rules::default();
        let get = |d: &Doc| letters(Said { doc: d, rules: &r }, p);
        let l = get(&d);
        assert_eq!((l.family.as_str(), l.size, l.weight, l.line, l.spacing, l.across), ("Open Sans", 10.0, 700.0, (150.0, Measure::Percent), (2.0, Measure::Percent), 1));
        assert_eq!(l.features, [false, true, true]);
        set_feature(&mut d, p, "\"liga\" 0", "liga", true);
        set_feature(&mut d, p, "", "kern", false);
        assert_eq!(get(&d).features, [true, true, false]);
        assert_eq!((family_css("Evil\"; color: red"), family_css("Inter")), ("\"Evil color: red\"".into(), "Inter".into()));
        set_line(&mut d, p, in_unit(l.line, Measure::Pixels, l.size));
        assert_eq!(d.style(p, "line-height"), "15px");
        set_lines(&mut d, p, 3);
        assert_eq!(get(&d).lines, 3);
        set_lines(&mut d, p, 1);
        assert_eq!(get(&d).lines, 1);
        set_lines(&mut d, p, 0);
        assert_eq!((get(&d).lines, d.style(p, "display"), d.style(p, "white-space")), (0, "", "pre-wrap"));
    }
    #[test]
    fn a_tag_and_what_is_around_say_how_words_look() {
        let mut d = Doc::new();
        let (page, _) = d.read_page("<body><h1 style='text-decoration: underline'>a <b>b</b> <i style='font-weight: 400'>c</i></h1></body>");
        let h = d.layers(page).next().unwrap();
        let parts: Vec<Id> = d.layers(h).collect();
        let r = Rules::default();
        let s = Said { doc: &d, rules: &r };
        let of = |i: Id| { let l = letters_in(s, i, h); (l.weight, l.size, l.italic, l.underline) };
        assert_eq!([of(h), of(parts[0]), of(parts[1])], [(700.0, 32.0, false, true), (700.0, 32.0, false, true), (400.0, 32.0, true, true)]);
        assert!(!letters(s, parts[0]).underline);
    }
}
