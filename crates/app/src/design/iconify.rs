// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Iconify, which has the open sets of icons: what sets there are, the names in each, a search, and the
//! drawings. All of it waits for the network, so it is only called from threads. Only names of sets, names
//! of icons and what a person types to find one leave the computer.
use kalka_canvas::Shot;
use kalka_net::{Ask, Net, encoded};
use kalka_style::icon::{alike, clean, is_name, set_of, short, subject};
use kalka_ui::Rect;
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::Duration;

/// Where it answers. Tests have one of their own.
#[derive(Clone)]
pub struct Iconify {
    pub host: String,
    pub net: Net,
}
impl Default for Iconify {
    fn default() -> Self {
        Iconify { host: "https://api.iconify.design".into(), net: Net::new() }
    }
}

/// A set of icons.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Set {
    /// What the names of its icons start with.
    pub prefix: String,
    pub name: String,
    pub total: usize,
    pub category: String,
    pub license: String,
    /// Its icons have colours of their own.
    pub colored: bool,
}

/// Icons asked for in one address.
const AT_ONCE: usize = 60;
/// The most a search over every set gives, and one in a set.
pub const FOUND: usize = 64;
pub const FOUND_IN_SET: usize = 999;
/// Asked at the same time.
const ABREAST: usize = 6;

fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}
fn names<'a>(v: &'a Value, prefix: &'a str) -> impl Iterator<Item = String> + 'a {
    v.as_array().into_iter().flatten().filter_map(Value::as_str).map(move |n| format!("{prefix}{n}")).filter(|n| is_name(n))
}
/// The sets, but for those Iconify has retired.
fn read_sets(v: &Value) -> Vec<Set> {
    let one = |(prefix, v): (&String, &Value)| {
        let known = is_name(&format!("{prefix}:x")) && v["hidden"] != true;
        known.then(|| Set {
            prefix: prefix.clone(),
            name: Some(text(v, "name")).filter(|n| !n.is_empty()).unwrap_or(prefix).into(),
            total: v["total"].as_u64().unwrap_or(0) as usize,
            category: text(v, "category").into(),
            license: text(&v["license"], "title").into(),
            colored: v["palette"] == true,
        })
    };
    let mut sets: Vec<Set> = v.as_object().into_iter().flatten().filter_map(one).collect();
    sets.sort_by_cached_key(|s| s.name.to_lowercase());
    sets
}
/// The names of a set: in one list, in lists by category, or in both.
fn read_names(v: &Value, set: &str) -> Vec<String> {
    let of = format!("{set}:");
    let mut seen = HashSet::new();
    let by = v["categories"].as_object().into_iter().flatten().map(|c| c.1);
    std::iter::once(&v["uncategorized"]).chain(by).flat_map(|l| names(l, &of).collect::<Vec<_>>()).filter(|n| seen.insert(n.clone())).collect()
}
/// The drawings of an answer, by the name of each.
fn read_drawings(v: &Value, set: &str) -> Vec<(String, String)> {
    let size = |v: &Value, n: &str, other: f64| v[n].as_f64().filter(|n| n.is_finite()).unwrap_or(other);
    let (wide, high) = (size(v, "width", 16.0), size(v, "height", 16.0));
    let (icons, others) = (&v["icons"], &v["aliases"]);
    // `turned` says how the icon is turned: itself, or the other name that turns it.
    let one = |name: &str, icon: &Value, turned: &Value| {
        let body = text(icon, "body");
        let (l, t, w, h) = (size(icon, "left", 0.0), size(icon, "top", 0.0), size(icon, "width", wide), size(icon, "height", high));
        let (x, y) = (l + w / 2.0, t + h / 2.0);
        let mut moves = vec![];
        let quarters = size(turned, "rotate", 0.0);
        if quarters != 0.0 {
            moves.push(format!("rotate({} {x} {y})", quarters * 90.0))
        }
        let (across, down) = (turned["hFlip"] == true, turned["vFlip"] == true);
        if across || down {
            moves.push(format!("translate({x} {y}) scale({} {}) translate({} {})", if across { -1 } else { 1 }, if down { -1 } else { 1 }, -x, -y))
        }
        let inside = if moves.is_empty() { body.to_string() } else { format!("<g transform=\"{}\">{body}</g>", moves.join(" ")) };
        let svg = format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\" viewBox=\"{l} {t} {w} {h}\">{inside}</svg>");
        let name = format!("{set}:{name}");
        let drawn = clean(&svg, &name).filter(|_| is_name(&name) && !body.is_empty())?;
        Some((name, drawn))
    };
    let own = icons.as_object().into_iter().flatten().filter_map(|(n, i)| one(n, i, i));
    let also = others.as_object().into_iter().flatten().filter_map(|(n, o)| {
        // One may lead to another.
        let mut parent = text(o, "parent");
        for _ in 0..5 {
            if icons[parent].is_object() {
                break;
            }
            parent = text(&others[parent], "parent")
        }
        one(n, &icons[parent], o)
    });
    own.chain(also).collect()
}

impl Iconify {
    fn json(&self, path: &str) -> Option<Value> {
        let v = self.net.send(Ask::get(format!("{}/{path}", self.host)).silence(Duration::from_secs(15))).ok()?.good().ok()?.json(24 << 20).ok()?;
        v.is_object().then_some(v)
    }
    pub fn sets(&self) -> Option<Vec<Set>> {
        Some(read_sets(&self.json("collections")?)).filter(|l| !l.is_empty())
    }
    /// All the icons of a set.
    pub fn listed(&self, set: &str) -> Option<Vec<String>> {
        Some(read_names(&self.json(&format!("collection?prefix={}", encoded(set)))?, set))
    }
    /// The icons that answer to words, in a set or in all of them.
    pub fn found(&self, words: &str, set: &str) -> Option<Vec<String>> {
        let within = if set.is_empty() { format!("limit={FOUND}") } else { format!("limit={FOUND_IN_SET}&prefix={}", encoded(set)) };
        let v = self.json(&format!("search?query={}&{within}", encoded(words)))?;
        Some(names(&v["icons"], "").collect())
    }
    /// Icons in the addresses they are asked with, a set at a time.
    pub fn trips(mut icons: Vec<String>) -> Vec<Vec<String>> {
        icons.retain(|i| is_name(i));
        // Those of a set stay in the order they show.
        icons.sort_by(|a, b| set_of(a).cmp(set_of(b)));
        icons.chunk_by(|a, b| set_of(a) == set_of(b)).flat_map(|c| c.chunks(AT_ONCE)).map(<[String]>::to_vec).collect()
    }
    /// The drawings of icons of one set. A set that is no more has none; `None` when nothing answers.
    pub fn drawn(&self, icons: &[String]) -> Option<Vec<(String, String)>> {
        let set = set_of(icons.first()?);
        let all: Vec<&str> = icons.iter().map(|i| short(i)).collect();
        Some(read_drawings(&self.json(&format!("{set}.json?icons={}", all.join(",")))?, set))
    }

    /// The drawings of icons of any sets, by the name of each: those that are there, none when nothing
    /// answers.
    pub fn all(&self, icons: Vec<String>) -> HashMap<String, String> {
        abreast(&Self::trips(icons), |t| self.drawn(t)).into_iter().flatten().collect()
    }

    /// What stands in a set for each of these icons, with its drawing. `None` when nothing answers.
    pub fn swapped(&self, icons: &[String], set: &str) -> Option<Vec<Swap>> {
        let names = self.listed(set)?;
        let mut out: Vec<Swap> = vec![];
        let mut others = vec![];
        for i in icons {
            match alike(i, &names) {
                Some(to) => out.push(Swap { from: i.clone(), to: to.clone(), svg: String::new() }),
                None => others.push(i),
            }
        }
        // The search knows other words for the same: `search` finds Phosphor's `magnifying-glass`.
        out.extend(abreast(&others, |i| {
            let to = self.found(&subject(i).replace('-', " "), set)?.into_iter().find(|n| set_of(n) == set)?;
            Some(Swap { from: i.to_string(), to, svg: String::new() })
        }));
        let trips = Self::trips(out.iter().map(|s| s.to.clone()).collect::<HashSet<_>>().into_iter().collect());
        let many = trips.len();
        let came: Vec<Vec<(String, String)>> = abreast(&trips, |t| self.drawn(t));
        if came.is_empty() && many > 0 {
            return None;
        }
        let came: HashMap<String, String> = came.into_iter().flatten().collect();
        out.retain_mut(|s| came.get(&s.to).map(|svg| s.svg = svg.clone()).is_some());
        Some(out)
    }
}
/// An icon in place of another.
pub struct Swap {
    pub from: String,
    pub to: String,
    pub svg: String,
}
/// Does a few at the same time, and gives what came of them.
fn abreast<T: Sync, R: Send>(all: &[T], f: impl Fn(&T) -> Option<R> + Sync) -> Vec<R> {
    all.chunks(ABREAST).flat_map(|some| kalka_here::thread::scope(|s| some.iter().map(|t| s.spawn(|| f(t))).collect::<Vec<_>>().into_iter().filter_map(|t| t.join().ok()?).collect::<Vec<_>>())).collect()
}

/// How large icons are drawn to be shown, how many are side by side in a sheet, and from one to the next.
pub const SIDE: f32 = 20.0;
pub const ACROSS: usize = 8;
pub const STEP: f32 = SIDE + 4.0;

/// Draws icons next to each other in one go, `ink` where they take a colour. On a thread with
/// [`kalka_canvas::STACK`].
pub fn draw(icons: &[String], ink: &str, scale: f32) -> (u32, u32, Vec<u8>) {
    let (w, h) = (STEP * ACROSS as f32, STEP * icons.len().div_ceil(ACROSS) as f32);
    let mut html = format!("<div style=\"position:relative;width:{w}px;height:{h}px;color:{ink}\">");
    for (i, svg) in icons.iter().enumerate() {
        let (x, y) = ((i % ACROSS) as f32 * STEP + 2.0, (i / ACROSS) as f32 * STEP + 2.0);
        // The first of two attributes of one name is the one that is read.
        html += &svg.replacen("<svg", &format!("<svg preserveAspectRatio=\"xMidYMid meet\" style=\"position:absolute;left:{x}px;top:{y}px;width:{SIDE}px;height:{SIDE}px\""), 1)
    }
    html += "</div>";
    let mut d = kalka_files::blank();
    let body = d.pages()[0].body;
    d.read_nodes(&html, body);
    let all = d.children(body).last().unwrap_or(body);
    // Nothing in an icon asks for a file.
    Shot::alone(&d, all, Arc::new(|_| None)).open().picture(Rect::new(0.0, 0.0, w, h), scale)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn answers_are_read() {
        let v = json!({"b-set": {"name": "B", "total": 12, "category": "UI 24px", "license": {"title": "MIT"}, "palette": true}, "old": {"name": "Old", "hidden": true}, "../x": {"name": "Bad"}, "a": {}});
        let sets = read_sets(&v);
        assert_eq!(sets.iter().map(|s| (&*s.prefix, &*s.name, s.colored)).collect::<Vec<_>>(), [("a", "a", false), ("b-set", "B", true)]);
        let v = json!({"uncategorized": ["x", "No"], "categories": {"One": ["y", "x"], "Two": ["z"]}});
        assert_eq!(read_names(&v, "s"), ["s:x", "s:y", "s:z"]);
        let v = json!({"width": 24, "height": 24, "icons": {"up": {"body": "<path d='M0 0'/>"}, "bad": {"body": "<script/>"}}, "aliases": {"down": {"parent": "also", "vFlip": true}, "also": {"parent": "up"}, "lost": {"parent": "nobody"}}});
        let l = read_drawings(&v, "s");
        assert_eq!(l.iter().map(|l| &*l.0).collect::<Vec<_>>(), ["s:up", "s:down", "s:also"]);
        assert!(l[1].1.contains("scale(1 -1)") && l[0].1.contains("viewBox=\"0 0 24 24\""), "{l:?}");
        let many: Vec<String> = (0..70).map(|i| format!("a:i{i}")).chain(["b:x".into(), "../bad".into()]).collect();
        assert_eq!(Iconify::trips(many).iter().map(Vec::len).collect::<Vec<_>>(), [60, 10, 1])
    }

    /// Each in its own cell, in the colour asked for.
    #[test]
    fn icons_are_drawn_side_by_side() {
        let one = clean("<svg viewBox='0 0 24 24'><path fill='currentColor' d='M0 0h24v24H0z'/></svg>", "a:b").unwrap();
        let line = clean("<svg viewBox='0 0 24 24'><path fill='none' stroke='currentColor' stroke-width='4' d='M0 12h24'/></svg>", "a:c").unwrap();
        let (w, h, px) = kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn(move || draw(&[one, line], "#ff0000ff", 2.0)).unwrap().join().unwrap();
        let at = |x: f32, y: f32| px[(y as u32 * 2 * w + x as u32 * 2) as usize * 4..][..4].to_vec();
        assert_eq!((w, h), (384, 48));
        assert_eq!([at(1.0, 1.0), at(12.0, 4.0), at(36.0, 12.0), at(36.0, 4.0)], [[0, 0, 0, 0], [255, 0, 0, 255], [255, 0, 0, 255], [0, 0, 0, 0]])
    }
}
