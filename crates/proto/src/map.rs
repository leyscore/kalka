// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The page's flows as a map: each screen, how many clicks it is from the start, and each way from one to
//! another. The copies of a screen for other widths count as that screen.
use crate::links::{flows, in_order, links, screens, source};
use crate::model::Do;
use crate::guess::first_screen;
use kalka_doc::{Doc, Id};
use std::collections::{HashMap, HashSet, VecDeque};

#[derive(Clone, PartialEq, Debug)]
pub struct Stop {
    pub screen: Id,
    /// `None` when nothing leads to it.
    pub clicks: Option<u32>,
}
/// What is clicked on one screen to come to another, and what it says.
#[derive(Clone, PartialEq, Debug)]
pub struct Path {
    pub from: Id,
    pub to: Id,
    pub layer: Id,
    pub says: String,
    pub overlay: bool,
}
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Map {
    /// Where its flows begin, or the screen they would begin at.
    pub starts: Vec<Id>,
    pub stops: Vec<Stop>,
    pub paths: Vec<Path>,
}

pub fn map(d: &Doc, page: usize) -> Map {
    let list = in_order(d, page);
    let known: HashSet<Id> = list.iter().copied().collect();
    // The screen itself, or the one it is a copy of.
    let main = |s: Id| source(d, s).and_then(|of| d.by_kalka_id(&of)).or(Some(s)).filter(|s| known.contains(s));
    let mut paths: Vec<Path> = vec![];
    let mut seen = HashSet::new();
    for s in &list {
        for l in links(d, *s) {
            let to = d.artboard_of(l.to).and_then(main);
            if let Some(to) = to.filter(|to| to != s && !matches!(l.kind, Do::ScrollTo | Do::ChangeTo))
                && seen.insert((*s, to, l.from))
            {
                paths.push(Path { from: *s, to, layer: l.from, says: says(d, l.from), overlay: l.kind == Do::Overlay })
            }
        }
    }
    let mut starts: Vec<Id> = flows(d, page).iter().map(|f| f.at).filter_map(main).collect();
    if starts.is_empty() {
        starts.extend(first_screen(d, page))
    }
    let mut far: HashMap<Id, u32> = starts.iter().map(|s| (*s, 0)).collect();
    let mut next: VecDeque<Id> = starts.iter().copied().collect();
    while let Some(s) = next.pop_front() {
        for p in paths.iter().filter(|p| p.from == s) {
            if !far.contains_key(&p.to) {
                far.insert(p.to, far[&s] + 1);
                next.push_back(p.to)
            }
        }
    }
    Map { starts, stops: list.iter().map(|s| Stop { screen: *s, clicks: far.get(s).copied() }).collect(), paths }
}

/// The widths of the copies of a screen, widest first.
pub fn other_widths(d: &Doc, page: usize, screen: Id) -> Vec<f32> {
    let id = d.attr(screen, kalka_doc::name::KALKA_ID);
    let copies = screens(d, page).into_iter().filter(|s| source(d, *s).is_some_and(|of| of == id));
    let mut out: Vec<f32> = copies.filter_map(|s| kalka_doc::px(d.style(s, "width"))).collect();
    out.sort_by(|a, b| b.total_cmp(a));
    out
}

/// The first words a layer shows, else its name.
fn says(d: &Doc, id: Id) -> String {
    let words = d.walk(id).filter(|i| d.is_layer(*i) && d.is_text_layer(*i)).map(|i| d.text_of(i)).find(|t| !t.trim().is_empty());
    words.map_or_else(|| d.layer_name(id), |t| t.split_whitespace().collect::<Vec<_>>().join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{Reaction, write};
    use crate::guess::tests::{at, page};

    #[test]
    fn clicks_are_counted_from_the_start() {
        let mut d = page(concat!(
            r#"<div data-kalka-id="a" data-kalka-name="Home"><p data-kalka-id="a1">Prices</p></div><div data-kalka-id="b" data-kalka-name="Pricing"><p data-kalka-id="b1">Back</p></div>"#,
            r#"<div data-kalka-id="c" data-kalka-name="Alone"></div><div data-kalka-id="d" data-kalka-props='{"responsiveSource":"b"}' style="width: 393px"></div>"#
        ));
        for (from, to) in [("a1", "d"), ("b1", "a")] {
            let id = at(&d, from);
            write(&mut d, id, &[Reaction::to(to)])
        }
        let m = map(&d, 0);
        let [a, b, c] = ["a", "b", "c"].map(|i| at(&d, i));
        assert_eq!(m.stops.iter().map(|s| (s.screen, s.clicks)).collect::<Vec<_>>(), [(a, Some(0)), (b, Some(1)), (c, None)]);
        assert_eq!((m.paths.len(), m.paths[0].says.as_str(), m.paths[0].overlay), (2, "Prices", false));
        assert_eq!(other_widths(&d, 0, b), [393.0])
    }
}
