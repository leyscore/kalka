// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an answer changed in a frame, in a few words: those of the agent when it said something of that frame, else
//! what is found by reading the frame as it was and as it is. No model is asked.
use crate::t;
use crate::words::say;
use kalka_doc::{Doc, Id, Kind, decls, name};
use kalka_proto::line::{self, Row};
use std::collections::{BTreeMap, HashSet};

/// The longest sentence of the agent that is taken, and the longest words of a layer that are repeated.
const LONG: usize = 140;
const SHORT: usize = 32;

#[derive(PartialEq)]
struct Layer {
    name: String,
    style: String,
    class: String,
    /// Its own words, not those of the layers in it.
    text: String,
    /// What it shows, then all the rest: where it leads, what it does.
    shows: String,
    does: String,
}
/// A frame, to be compared with what it becomes.
pub(super) struct Seen {
    layers: BTreeMap<String, Layer>,
    moves: BTreeMap<String, Row>,
    sheets: Vec<std::sync::Arc<str>>,
    pub moving: Vec<Id>,
}
/// The same one after a change, though its place in the document is another.
fn key(d: &Doc, id: Id) -> String {
    let own = d.attr(id, name::KALKA_ID);
    if own.is_empty() { format!("{id:?}") } else { own.into() }
}
impl Seen {
    pub fn of(d: &Doc, board: Id) -> Seen {
        let mut layers = BTreeMap::new();
        for id in d.walk(board).filter(|i| d.node(*i).kind() == Kind::Element) {
            let mut l = Layer { name: d.layer_name(id), style: d.attr(id, name::STYLE).into(), class: d.attr(id, name::CLASS).into(), text: String::new(), shows: String::new(), does: String::new() };
            for c in d.children(id).filter(|c| d.node(*c).kind() == Kind::Text) {
                l.text.push_str(d.node(c).text())
            }
            l.text = l.text.split_whitespace().collect::<Vec<_>>().join(" ");
            for a in d.node(id).attrs() {
                let n = a.name;
                if [name::STYLE, name::CLASS, name::KALKA_ID, name::KALKA_NAME].contains(&n) {
                    continue;
                }
                let is_shown = [name::KALKA_SOLID, name::KALKA_LOTTIE, name::KALKA_SHADER].contains(&n) || matches!(n.text(), "src" | "srcset" | "d" | "points" | "viewBox");
                let to = if is_shown { &mut l.shows } else { &mut l.does };
                to.push_str(n.text());
                to.push_str(&a.value);
            }
            layers.insert(key(d, id), l);
        }
        let rows = line::rows(d, board, &[], |_| None);
        let moving = rows.iter().map(|r| r.id).collect();
        Seen { layers, moves: rows.into_iter().map(|r| (key(d, r.id), r)).collect(), sheets: d.shown_sheets().iter().map(|s| s.css.clone().into()).collect(), moving }
    }
    /// Its layers move otherwise than they did, or some that did not.
    pub fn moves_anew(&self, was: &Seen) -> bool {
        // What it is called in the document is not how it moves.
        let same = |a: &Row, b: &Row| (&a.tracks, a.preset, &a.own, &a.span, a.whole) == (&b.tracks, b.preset, &b.own, &b.span, b.whole);
        !self.moves.is_empty() && (self.moves.len() != was.moves.len() || self.moves.iter().any(|(k, r)| was.moves.get(k).is_none_or(|w| !same(r, w))))
    }
    /// How long all of it plays once, in milliseconds. What never ends is seen for a while.
    pub fn long(&self) -> f32 {
        let all: Vec<&Row> = self.moves.values().collect();
        let last = all.iter().map(|r| r.ends()).max().unwrap_or(0);
        if all.iter().any(|r| r.is_endless()) { last.clamp(3000, 5000) as f32 } else { last.clamp(200, 8000) as f32 }
    }
}

/// The sort of thing a property of a style is.
fn sort(prop: &str) -> &'static str {
    let is = |all: &[&str]| all.iter().any(|a| prop.starts_with(a));
    if is(&["animation", "--kalka", "transition"]) {
        ""
    } else if is(&["border-radius", "border-top-", "border-bottom-", "corner"]) && prop.ends_with("radius") || prop == "border-radius" {
        "corners"
    } else if is(&["color", "background", "fill", "stroke", "opacity", "border", "outline", "--"]) {
        "colors"
    } else if is(&["font", "line-height", "letter-spacing", "text", "word"]) {
        "type"
    } else if is(&["padding", "margin", "gap", "row-gap", "column-gap"]) {
        "spacing"
    } else if is(&["width", "height", "min-", "max-", "aspect"]) {
        "size"
    } else if is(&["box-shadow", "filter", "backdrop", "mix-blend", "mask"]) {
        "effects"
    } else {
        "layout"
    }
}
fn short(s: &str) -> String {
    let cut: String = s.chars().take(SHORT).collect();
    if cut.len() < s.len() { cut.trim_end().to_string() + "…" } else { cut }
}

/// What changed, in one sentence. Nothing when nothing did, but for its place on the canvas.
pub(super) fn found(was: &Seen, now: &Seen, board: &str) -> Option<String> {
    if now.moves_anew(was) {
        let long = kalka_style::value::show(now.long() / 1000.0, 1);
        return Some(say("Layers that move: {0}, in {1} s", &[&now.moves.len(), &long]));
    }
    let (mut texts, mut sorts, mut does) = (vec![], vec![], false);
    let add = |s: &'static str, sorts: &mut Vec<&'static str>| {
        if !s.is_empty() && !sorts.contains(&s) {
            sorts.push(s)
        }
    };
    for (k, n) in &now.layers {
        let Some(w) = was.layers.get(k).filter(|w| *w != n) else { continue };
        if w.text != n.text {
            texts.push((&w.text, &n.text))
        }
        if w.style != n.style {
            let (a, b): (BTreeMap<_, _>, BTreeMap<_, _>) = (decls(&w.style).collect(), decls(&n.style).collect());
            for p in a.keys().chain(b.keys()).copied().collect::<HashSet<_>>() {
                // A frame that goes elsewhere on the canvas is the same frame.
                if a.get(p) != b.get(p) && !(k == board && matches!(p, "left" | "top" | "position")) {
                    add(sort(p), &mut sorts)
                }
            }
        }
        if w.class != n.class {
            add("style", &mut sorts)
        }
        if w.shows != n.shows {
            add("pictures", &mut sorts)
        }
        does |= w.does != n.does
    }
    if was.sheets != now.sheets {
        add("style", &mut sorts)
    }
    let gone = |a: &Seen, b: &Seen| a.layers.keys().filter(|k| !b.layers.contains_key(*k)).count();
    let (new, old) = (gone(now, was), gone(was, now));
    let mut all = vec![];
    match texts.as_slice() {
        [] => {}
        [(a, b)] if !a.is_empty() && !b.is_empty() => all.push(say("“{0}” becomes “{1}”", &[&short(a), &short(b)])),
        t => all.push(say("Texts changed: {0}", &[&t.len()])),
    }
    match (new, old) {
        (0, 0) => {}
        (n, 0) => all.push(say("Layers added: {0}", &[&n])),
        (0, n) => all.push(say("Layers removed: {0}", &[&n])),
        (n, _) => all.push(say("Layers drawn again: {0}", &[&n])),
    }
    if !sorts.is_empty() {
        sorts.sort_unstable();
        all.push(say("Changed: {0}", &[&sorts.iter().take(3).map(|s| t(s)).collect::<Vec<_>>().join(", ")]))
    }
    if all.is_empty() && does {
        all.push(t("What its layers do was changed").into())
    }
    if all.is_empty() && now.layers.iter().any(|(k, n)| was.layers.get(k).is_some_and(|w| w.name != n.name)) {
        all.push(t("Layers were renamed").into())
    }
    all.truncate(2);
    (!all.is_empty()).then(|| all.join(". "))
}

/// What the agent said of this frame: agents often go through them in a list, `Name: what was done`.
pub(super) fn quoted(answer: &str, frame: &str) -> Option<String> {
    let frame = frame.to_lowercase();
    let mut best: Option<(usize, &str)> = None;
    for l in answer.lines() {
        let Some(item) = l.trim_start().strip_prefix(['-', '*', '•']) else { continue };
        let Some((who, what)) = item.split_once(':') else { continue };
        let (who, what) = (bare(who).to_lowercase(), what.trim());
        let n = who.chars().count();
        // Whole words of the name, the most of them.
        let is_it = frame.match_indices(&who).any(|(i, w)| {
            let edge = |c: Option<char>| c.is_none_or(|c| !c.is_alphanumeric());
            edge(frame[..i].chars().next_back()) && edge(frame[i + w.len()..].chars().next())
        });
        if n >= 3 && is_it && !what.is_empty() && best.is_none_or(|b| n > b.0) {
            best = Some((n, what))
        }
    }
    let what = bare(best?.1);
    // Its first sentence.
    let end = what.match_indices(['.', '!', '?']).map(|(i, _)| i).find(|i| what[i + 1..].starts_with(' ')).map_or(what.len(), |i| i + 1);
    let one = what[..end].trim_end_matches('.');
    if one.is_empty() || one.chars().count() > LONG {
        return None;
    }
    let mut c = one.chars();
    c.next().map(|f| f.to_uppercase().chain(c).collect())
}
fn bare(s: &str) -> String {
    s.replace("**", "").replace("__", "").replace('`', "").trim().into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_agent_says_what_it_did_to_a_frame() {
        let a = "All is set.\n- Prêt : le radis gonfle.\n- **Préparation** : la tige monte de la graine, les feuilles s'ouvrent. Puis l'écran passe seul.\n- Rappels : le soleil.";
        assert_eq!(quoted(a, "6 · Prêt · Préparation").as_deref(), Some("La tige monte de la graine, les feuilles s'ouvrent"));
        assert_eq!(quoted(a, "Prêts"), None);
        assert_eq!(quoted("- to: do", "to do"), None);
    }
    #[test]
    fn what_changed_is_read() {
        let doc = |html: &str| {
            let mut d = kalka_files::blank();
            kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 300.0, 300.0));
            let b = d.layers(d.pages()[0].body).next().unwrap();
            d.begin("x");
            d.read_inner(html, b);
            d.commit();
            Seen::of(&d, b)
        };
        let was = doc("<p data-kalka-id='a' style='color:red'>Hello</p><p data-kalka-id='b'>Two</p>");
        let said = |html| found(&was, &doc(html), "");
        assert_eq!(said("<p data-kalka-id='a' style='color:red'>Hi</p><p data-kalka-id='b'>Two</p>").as_deref(), Some("“Hello” becomes “Hi”"));
        assert_eq!(said("<p data-kalka-id='a' style='color:blue;padding:2px'>Hello</p><p data-kalka-id='b'>Two</p>").as_deref(), Some("Changed: colors, spacing"));
        assert_eq!(said("<p data-kalka-id='a' style='color:red'>Hello</p>").as_deref(), Some("Layers removed: 1"));
        assert!(said("<p data-kalka-id='a' style='color:red;animation:1.2s kalka-x'>Hello</p><p data-kalka-id='b'>Two</p>").is_none_or(|s| s.starts_with("Layers that move")));
    }
}
