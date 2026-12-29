// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the rules of an artboard say of how a layer moves: its `animation` and its `transition`. Only a rule
//! for one class is a class of the document: `.card p` or `#hero` stays in a `<style>` of the artboard.
use crate::rules::{plain, rules_in, without_comments};
use crate::selector::{PATIENCE, Selector, about};
use kalka_doc::{Doc, Id, Kind, decls};
use std::cell::RefCell;
use std::rc::Rc;

struct Rest {
    selector: Selector,
    scope: Option<Selector>,
    says: Vec<(String, String, bool)>,
}
/// The rules of a sheet that say how something moves at rest, by the text of the sheet.
type Known = Vec<(String, Rc<Vec<Rest>>)>;

thread_local! {
    /// A document is asked of all its layers at once.
    static KNOWN: RefCell<Known> = const { RefCell::new(vec![]) };
}

fn rests(text: &str) -> Rc<Vec<Rest>> {
    KNOWN.with_borrow_mut(|known| {
        if let Some(k) = known.iter().find(|k| k.0 == text) {
            return k.1.clone();
        }
        let (css, mut out) = (without_comments(text), vec![]);
        for r in rules_in(text, 0).into_iter().filter(|r| r.media.is_empty()) {
            let says: Vec<_> = plain(decls(&css[r.body.clone()])).filter(|x| x.0.starts_with("animation") || x.0.starts_with("transition")).map(|(n, v, s)| (n.to_string(), v.to_string(), s)).collect();
            if says.is_empty() {
                continue;
            }
            for s in r.selectors.iter().filter_map(|s| Selector::read(s)).filter(|s| s.pseudo.is_empty()) {
                let scope = match &r.scope {
                    Some(o) => match Selector::read(o) {
                        None => continue,
                        o => o,
                    },
                    None => None,
                };
                out.push(Rest { selector: s, scope, says: says.clone() })
            }
        }
        // Among equals, as they are written.
        out.sort_by_key(|r| r.selector.strength);
        if known.len() == 32 {
            known.remove(0);
        }
        let out = Rc::new(out);
        known.push((text.into(), out.clone()));
        out
    })
}

/// The last of some properties that a layer has, by its own style, the rules of its artboard or its classes,
/// with its name: a shorthand and what it covers are asked together. Only of `animation` and `transition`.
pub fn moving(d: &Doc, id: Id, names: &[&str]) -> Option<(String, String)> {
    let plainly = |f: (&str, &str)| (f.0.to_string(), f.1.to_string());
    let own = names.iter().any(|n| !d.style(id, n).is_empty());
    let mut found = None;
    let top = d.artboard_of(id).filter(|t| *t != id);
    let sheets = top.into_iter().flat_map(|t| d.children(t)).filter(|c| d.node(*c).kind() == Kind::Raw && d.node(*c).text().starts_with("<style"));
    let (mut firm, mut patience) = (false, PATIENCE);
    let mut strongest = (0, 0, 0);
    for s in sheets {
        for r in rests(d.node(s).text()).iter() {
            for (n, v, strong) in r.says.iter().filter(|x| names.contains(&&*x.0)) {
                let wins = *strong && !firm || *strong == firm && r.selector.strength >= strongest;
                if wins && about(d, id, r.scope.as_ref(), &r.selector, &mut patience).is_some_and(|on| on.is_empty()) {
                    (found, firm, strongest) = (Some((n.clone(), v.clone())), *strong, r.selector.strength)
                }
            }
        }
    }
    // The classes of the document come before the sheets of the artboard.
    if firm {
        return found;
    }
    let said = d.last_look(id, names).map(plainly);
    if own || said.is_some() && strongest < (0, 1, 0) { said } else { found.or(said) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_strongest_rule_says_how_a_layer_moves() {
        let mut d = kalka_doc::Doc::new();
        let (body, _) = d.read_page("<body><div data-kalka-id='home'><style>/* { */ .card p { /* x */ animation: a 1s } p { animation: b 1s; transition: opacity 1s } p:hover { /* no */ animation: c 1s } @media (max-width: 9px) { .card p { animation: d 1s } }</style><div class='card'><p data-kalka-id='in' class='up'>x</p></div><p data-kalka-id='out'>x</p><p data-kalka-id='up' class='up'>x</p><p data-kalka-id='own' style='animation-name:mine'>x</p></div></body>");
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        d.set_sheet("styles/classes.css", ".up { animation: e 1s }");
        let of = |id: &str| moving(&d, d.by_kalka_id(id).unwrap(), &["animation", "animation-name"]).map(|f| f.1);
        assert_eq!(["in", "out", "up", "own"].map(of), ["a 1s", "b 1s", "e 1s", "mine"].map(|s| Some(s.to_string())));
        assert_eq!(moving(&d, d.by_kalka_id("in").unwrap(), &["transition"]).unwrap().1, "opacity 1s")
    }
}
