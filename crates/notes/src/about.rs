// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a design says of itself beyond what it draws: the arrows between its screens, how its site and its
//! pages are called in search results and shared links, and what its pictures show.
//!
//! Nothing here opens a step of undo: begin one, write, and commit it. What cannot be read counts as not
//! there, and stays in the file until it is written over.
use kalka_doc::{Doc, Id, Name, name};
use kalka_files::SITE;
use kalka_style::props::{self, Members, member, text_of};
use serde_json::{Value, json};
use std::collections::HashMap;

const ENTRIES: &str = "pluginData";
/// The most characters a text keeps, and the label of an arrow.
pub const LONGEST: usize = 1000;
pub const LONGEST_LABEL: usize = 80;

/// What a layer, or the body of a page, holds for the app under a name.
fn entry(d: &Doc, id: Id, key: &str) -> Option<Value> {
    let all = member(d, id, ENTRIES)?;
    let one = all.as_array()?.iter().find(|v| is_entry(v, key))?;
    serde_json::from_str(one["value"].as_str()?).ok()
}
fn is_entry(v: &Value, key: &str) -> bool {
    v["pluginId"] == "kalka" && v["key"] == key
}
fn set_entry(d: &mut Doc, id: Id, key: &str, to: Option<Value>) {
    let mut all = match member(d, id, ENTRIES) {
        Some(Value::Array(a)) => a,
        _ => vec![],
    };
    if to.is_none() && !all.iter().any(|v| is_entry(v, key)) {
        return;
    }
    all.retain(|v| !is_entry(v, key));
    all.extend(to.map(|v| json!({ "key": key, "pluginId": "kalka", "value": v.to_string() })));
    props::set(d, id, [(ENTRIES, (!all.is_empty()).then_some(Value::Array(all)))])
}
/// A text on one line, no longer than what is kept.
fn one_line(text: &str, most: usize) -> String {
    let all = text.split_whitespace().collect::<Vec<_>>().join(" ");
    all.chars().take(most).collect::<String>().trim_end().into()
}

/// A side of a screen.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Side {
    Top,
    Right,
    Bottom,
    Left,
}
impl Side {
    pub const ALL: [Side; 4] = [Side::Top, Side::Right, Side::Bottom, Side::Left];
    const NAMES: [&str; 4] = ["top", "right", "bottom", "left"];
}
/// Where an arrow holds to a screen: a side, and how far along it, from 0 to 1.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Spot {
    pub side: Side,
    pub along: f32,
}
/// How an arrow goes from one screen to the other.
#[derive(Clone, Copy, PartialEq, Eq, Default, Debug)]
pub enum Shape {
    /// Right angles.
    #[default]
    Elbow,
    Straight,
    Curve,
}
/// The most places one arrow is made to go through.
pub const MOST_THROUGH: usize = 24;

/// An arrow from one screen of a page to another. It says how a site fits together: no click follows it, and
/// no export has it. Screens go by their ids in the file.
#[derive(Clone, PartialEq, Default, Debug)]
pub struct Arrow {
    pub id: String,
    pub from: String,
    pub to: String,
    /// What leads from one to the other; empty for nothing.
    pub label: String,
    pub shape: Shape,
    pub dashed: bool,
    /// `#rrggbb`; empty for the colour of all arrows.
    pub color: String,
    /// Where it leaves the first screen and reaches the second; `None` for the most natural place.
    pub start: Option<Spot>,
    pub end: Option<Spot>,
    /// The places it was pulled to, in order, from the middle of the top left corners of the two screens: they
    /// follow when these move.
    pub through: Vec<(f32, f32)>,
    /// The part of an arrow drawn corner by corner its label sits on; `None` for the longest.
    pub label_on: Option<usize>,
}
impl Arrow {
    /// The same way, walked from the other end.
    pub fn turned(mut self) -> Arrow {
        std::mem::swap(&mut self.from, &mut self.to);
        std::mem::swap(&mut self.start, &mut self.end);
        self.through.reverse();
        self.label_on = self.label_on.map(|i| self.through.len().saturating_sub(i));
        self
    }
}
fn is_color(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
}
fn number(v: &Value) -> Option<f32> {
    v.as_f64().map(|n| n as f32).filter(|n| n.abs() < 1e7)
}
fn spot(v: Option<&Value>) -> Option<Spot> {
    let v = v?;
    let side = Side::NAMES.iter().position(|n| v["side"] == *n)?;
    Some(Spot { side: Side::ALL[side], along: number(&v["along"])?.clamp(0.0, 1.0) })
}

/// All the arrows a page has, by its body. One whose screen is gone is there too, for undo to bring both
/// back: do not draw it.
pub fn arrows(d: &Doc, body: Id) -> Vec<Arrow> {
    let Some(Value::Array(all)) = entry(d, body, "screenArrows") else { return vec![] };
    let mut out: Vec<Arrow> = vec![];
    for v in all.iter().filter_map(Value::as_object) {
        let through = v.get("through").and_then(Value::as_array).into_iter().flatten();
        let a = Arrow {
            id: text_of(v, "id").into(),
            from: text_of(v, "from").into(),
            to: text_of(v, "to").into(),
            label: text_of(v, "label").into(),
            shape: match text_of(v, "shape") {
                "straight" => Shape::Straight,
                "curve" => Shape::Curve,
                _ => Shape::Elbow,
            },
            dashed: v.get("dashed") == Some(&Value::Bool(true)),
            color: Some(text_of(v, "color")).filter(|c| is_color(c)).unwrap_or("").into(),
            start: spot(v.get("start")),
            end: spot(v.get("end")),
            through: through.filter_map(|p| Some((number(p.get(0)?)?, number(p.get(1)?)?))).take(MOST_THROUGH).collect(),
            label_on: v.get("labelOn").and_then(Value::as_u64).map(|n| n as usize).filter(|n| *n <= MOST_THROUGH),
        };
        if ![&a.id, &a.from, &a.to].iter().any(|s| s.is_empty() || s.len() > 64) && out.iter().all(|o| o.id != a.id) {
            out.push(a)
        }
    }
    out
}
pub fn set_arrows(d: &mut Doc, body: Id, all: &[Arrow]) {
    let one = |a: &Arrow| {
        let mut v = json!({ "id": a.id, "from": a.from, "to": a.to });
        let label = one_line(&a.label, LONGEST_LABEL);
        if !label.is_empty() {
            v["label"] = label.into()
        }
        match a.shape {
            Shape::Elbow => {}
            Shape::Straight => v["shape"] = "straight".into(),
            Shape::Curve => v["shape"] = "curve".into(),
        }
        if a.dashed {
            v["dashed"] = true.into()
        }
        if is_color(&a.color) {
            v["color"] = a.color.as_str().into()
        }
        for (key, at) in [("start", a.start), ("end", a.end)] {
            if let Some(s) = at {
                v[key] = json!({ "side": Side::NAMES[s.side as usize], "along": round(s.along, 100000.0) })
            }
        }
        if !a.through.is_empty() {
            v["through"] = a.through.iter().take(MOST_THROUGH).map(|p| json!([round(p.0, 10.0), round(p.1, 10.0)])).collect()
        }
        if let Some(on) = a.label_on {
            v["labelOn"] = on.into()
        }
        v
    };
    set_entry(d, body, "screenArrows", (!all.is_empty()).then(|| all.iter().map(one).collect()))
}
fn round(v: f32, parts: f64) -> f64 {
    (v as f64 * parts).round() / parts
}
fn new_id() -> String {
    use std::hash::{BuildHasher, Hasher, RandomState};
    format!("{:012x}", RandomState::new().build_hasher().finish() >> 16)
}
/// An arrow with an id of its own.
pub fn arrow(d: &Doc, from: Id, to: Id, label: &str) -> Arrow {
    let id = |i: Id| d.attr(i, name::KALKA_ID).to_string();
    Arrow { id: new_id(), from: id(from), to: id(to), label: label.into(), ..Arrow::default() }
}
/// Gives the copy of a page the arrows of the page, between the copies of its screens.
pub fn copy_arrows(d: &mut Doc, from: Id, to: Id) {
    let all = arrows(d, from);
    if all.is_empty() {
        return;
    }
    // A copy has its layers in the same order.
    let ids: HashMap<&str, &str> = d.walk(from).zip(d.walk(to)).map(|(a, b)| (d.attr(a, name::KALKA_ID), d.attr(b, name::KALKA_ID))).collect();
    let all: Vec<Arrow> = all.into_iter().filter_map(|a| Some(Arrow { id: new_id(), from: ids.get(&*a.from)?.to_string(), to: ids.get(&*a.to)?.to_string(), ..a })).collect();
    set_arrows(d, to, &all)
}

/// What all the pages of the site have in common; empty for what nobody said.
#[derive(Clone, PartialEq, Eq, Default, Debug)]
pub struct Site {
    pub name: String,
    /// Where it will be, as the person wrote it.
    pub address: String,
    /// Such as `fr`.
    pub language: String,
    /// The id in the file of the layer drawn as its icon.
    pub icon: String,
}
/// What a screen says of the page it draws; empty for what nobody said.
#[derive(Clone, PartialEq, Eq, Default, Debug)]
pub struct Sheet {
    pub title: String,
    pub description: String,
    /// The id in the file of the layer whose picture goes with a shared link.
    pub image: String,
}

fn words(v: &Members, key: &str) -> String {
    Some(text_of(v, key)).filter(|t| t.chars().count() <= LONGEST).unwrap_or("").into()
}
/// `old` with these texts, an empty one taken away; `None` once nothing is left. What this app does not know
/// stays.
fn told(old: Option<Value>, all: [(&str, &str); 4]) -> Option<Value> {
    let mut m = if let Some(Value::Object(m)) = old { m } else { Members::new() };
    for (k, v) in all.into_iter().filter(|x| !x.0.is_empty()) {
        match one_line(v, LONGEST) {
            v if v.is_empty() => m.shift_remove(k),
            v => m.insert(k.into(), v.into()),
        };
    }
    (!m.is_empty()).then_some(Value::Object(m))
}

fn site_text(d: &Doc) -> Option<Value> {
    serde_json::from_str(&d.text_file(SITE)).ok()
}
pub fn site(d: &Doc) -> Site {
    let Some(Value::Object(m)) = site_text(d) else { return Site::default() };
    Site { name: words(&m, "name"), address: words(&m, "address"), language: words(&m, "language"), icon: words(&m, "icon") }
}
pub fn set_site(d: &mut Doc, to: &Site) {
    if site(d) != *to {
        let v = told(site_text(d), [("name", &to.name), ("address", &to.address), ("language", &to.language), ("icon", &to.icon)]);
        d.set_text_file(SITE, &v.map(|v| v.to_string()).unwrap_or_default())
    }
}
pub fn sheet(d: &Doc, screen: Id) -> Sheet {
    let Some(Value::Object(m)) = entry(d, screen, "pageDetails") else { return Sheet::default() };
    Sheet { title: words(&m, "title"), description: words(&m, "description"), image: words(&m, "shareImage") }
}
pub fn set_sheet(d: &mut Doc, screen: Id, to: &Sheet) {
    if sheet(d, screen) != *to {
        let v = told(entry(d, screen, "pageDetails"), [("title", &to.title), ("description", &to.description), ("shareImage", &to.image), ("", "")]);
        set_entry(d, screen, "pageDetails", v)
    }
}

const DESCRIPTION: &str = "imageDescription";
/// What a picture shows, for those who cannot see it: empty for one that only decorates, `None` while nobody
/// said.
pub fn description(d: &Doc, id: Id) -> Option<String> {
    if let Some(Value::String(s)) = entry(d, id, DESCRIPTION) {
        return Some(s);
    }
    let alt = Name::of("alt");
    (d.node(id).tag_name() == name::IMG && d.has_attr(id, alt)).then(|| d.attr(id, alt).into())
}
/// Says it, in the layer's HTML too.
pub fn describe(d: &mut Doc, id: Id, to: Option<&str>) {
    let to = to.map(|t| one_line(t, LONGEST));
    if description(d, id) == to {
        return;
    }
    let [alt, role, label, hidden] = ["alt", "role", "aria-label", "aria-hidden"].map(Name::of);
    let set = |d: &mut Doc, n: Name, v: Option<&str>| match v {
        Some(v) => d.set_attr(id, n, v),
        None if d.has_attr(id, n) => d.remove_attr(id, n),
        None => {}
    };
    // An `<img>` has a word of its own for it, which the official app reads.
    if d.node(id).tag_name() == name::IMG {
        set(d, alt, to.as_deref());
        return set_entry(d, id, DESCRIPTION, None);
    }
    let shows = to.as_deref().filter(|t| !t.is_empty());
    if shows.is_some() || d.attr(id, role) == "img" {
        set(d, role, shows.map(|_| "img"));
        set(d, label, shows)
    }
    set(d, hidden, to.as_deref().filter(|t| t.is_empty()).map(|_| "true"));
    set_entry(d, id, DESCRIPTION, to.map(Value::from))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn doc() -> (Doc, Id) {
        let mut d = Doc::new();
        d.add_page("One");
        let body = d.pages()[0].body;
        d.read_nodes("<div data-kalka-id=\"1:1\"><img data-kalka-id=\"1:3\" alt=\"Old\"><div data-kalka-id=\"1:4\"></div></div><div data-kalka-id=\"1:2\"></div>", body);
        d.start_history();
        (d, body)
    }
    fn at(d: &Doc, id: &str) -> Id {
        d.by_kalka_id(id).unwrap()
    }

    #[test]
    fn how_an_arrow_was_drawn_is_kept() {
        let (mut d, body) = doc();
        let plain = arrow(&d, at(&d, "1:1"), at(&d, "1:2"), "");
        let drawn = Arrow {
            shape: Shape::Curve,
            dashed: true,
            color: "#15803d".into(),
            start: Some(Spot { side: Side::Top, along: 0.25 }),
            end: Some(Spot { side: Side::Left, along: 1.0 }),
            through: vec![(10.5, -20.0), (300.0, 0.0)],
            label_on: Some(0),
            ..plain.clone()
        };
        for a in [&plain, &drawn] {
            set_arrows(&mut d, body, std::slice::from_ref(a));
            assert_eq!(arrows(&d, body), [a.clone()])
        }
        let back = drawn.clone().turned();
        assert_eq!((back.start, back.through[0], &back.from, back.label_on), (drawn.end, (300.0, 0.0), &drawn.to, Some(2)));
        // What a stranger wrote is read as far as it can be.
        let odd = json!([{ "id": "a", "from": "1:1", "to": "1:2", "color": "url(x)", "shape": 3, "start": { "side": "in", "along": 2 }, "end": { "side": "top", "along": 7 }, "through": [[1e300, 0], "x", [4, 5]] }]);
        set_entry(&mut d, body, "screenArrows", Some(odd));
        let a = &arrows(&d, body)[0];
        assert_eq!((&*a.color, a.shape, a.start, a.end.unwrap().along, &a.through[..]), ("", Shape::Elbow, None, 1.0, &[(4.0, 5.0)][..]))
    }

    #[test]
    fn arrows_are_written_undone_and_follow_a_copy() {
        let (mut d, body) = doc();
        let one = arrow(&d, at(&d, "1:1"), at(&d, "1:2"), "  Sign\n in ");
        d.begin("Link screens");
        set_arrows(&mut d, body, std::slice::from_ref(&one));
        d.commit();
        assert_eq!(arrows(&d, body), [Arrow { label: "Sign in".into(), ..one }]);
        let copy = d.copy(body);
        copy_arrows(&mut d, body, copy);
        let ids: Vec<String> = d.layers(copy).map(|i| d.attr(i, name::KALKA_ID).to_string()).collect();
        let a = &arrows(&d, copy)[0];
        assert_eq!((&a.from, &a.to, &*a.label), (&ids[0], &ids[1], "Sign in"));
        d.undo();
        d.undo();
        assert!(arrows(&d, body).is_empty())
    }
    #[test]
    fn details_keep_what_is_not_known_and_go_when_empty() {
        let (mut d, _) = doc();
        d.read_text_file(SITE, r#"{"name":"Acme","later":1}"#);
        set_site(&mut d, &Site { language: "fr".into(), ..Site::default() });
        assert_eq!(&*d.text_file(SITE), r#"{"later":1,"language":"fr"}"#);
        d.undo();
        assert_eq!(site(&d).name, "Acme");
        let s = at(&d, "1:1");
        set_sheet(&mut d, s, &Sheet { title: "Bikes".into(), ..Sheet::default() });
        assert_eq!(sheet(&d, s).title, "Bikes");
        set_sheet(&mut d, s, &Sheet::default());
        assert!(!d.has_attr(s, name::KALKA_PROPS))
    }
    #[test]
    fn a_picture_says_what_it_shows() {
        let (mut d, _) = doc();
        let (img, div) = (at(&d, "1:3"), at(&d, "1:4"));
        let was = d.outer_html(div);
        assert_eq!((description(&d, img).as_deref(), description(&d, div)), (Some("Old"), None));
        for to in [Some("A bike"), Some(""), None] {
            for i in [img, div] {
                describe(&mut d, i, to);
                assert_eq!(description(&d, i).as_deref(), to)
            }
            assert_eq!(d.attr(div, Name::of("aria-label")), to.unwrap_or(""));
            assert_eq!(d.has_attr(div, Name::of("aria-hidden")), to == Some(""))
        }
        assert_eq!(d.outer_html(div), was)
    }
}
