// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Mends issues. Each change is made only if it still holds for the document as it is now, which may
//! have changed since the check.
use crate::read::{DESCRIPTION, What, held, ink_of, paints, what, written_colors};
use crate::{Fix, Issue};
use kalka_doc::{Doc, Id, Name, name};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_style::paint::{is_drawing, set_fills};
use kalka_style::props::{self, restyle};
use kalka_style::stroke::{set_strokes, strokes};
use kalka_style::value::to_px;
use kalka_style::{Rgba, Rules, Said};

/// What to change, and on which layer.
#[derive(Clone, PartialEq, Debug)]
pub struct Mend {
    pub node: Id,
    pub fix: Fix,
}

/// The changes that leave the design as it looks, and so go together without a review.
pub fn safe_mends<'a>(all: impl IntoIterator<Item = &'a Issue>) -> Vec<Mend> {
    all.into_iter().filter_map(|i| Some(Mend { node: i.node, fix: i.fix.clone()? })).collect()
}

/// Makes the changes as one step to undo; gives how many could be made. A layer replaced by an instance
/// gives way to it: `replaced` is told both, for who keeps the selection.
pub fn mend(d: &mut Doc, all: &[Mend], mut replaced: impl FnMut(Id, Id)) -> usize {
    let own = !d.is_editing();
    if own {
        d.begin("Fix design issues")
    }
    let vars = Variables::of(d);
    let mut done = 0;
    let mut gone: Vec<Id> = vec![];
    for m in all {
        let id = m.node;
        if !d.has(id) || d.page_of(id).is_none() || !d.is_layer(id) {
            continue;
        }
        done += usize::from(match &m.fix {
            Fix::Paint { stroke, at, variable, was, .. } => vars.get(variable).is_some_and(|v| v.kind == VariableKind::Color && paint(d, id, *stroke, *at, &v.prop, *was)),
            Fix::Bind { css, variable, .. } => vars.get(variable).is_some_and(|v| v.kind == VariableKind::Number && write(d, id, css, &format!("var({})", v.prop))),
            Fix::Set(all) => {
                let mut any = false;
                for (css, n) in all {
                    any |= set(d, id, css, *n)
                }
                any
            }
            Fix::ToFrame => {
                let yes = what(d, id) == What::Group && is_free(d, id);
                if yes {
                    d.remove_attr(id, name::KALKA_TYPE)
                }
                yes
            }
            Fix::Delete => {
                let yes = d.has_attr(id, name::HIDDEN) && is_free(d, id) && !gone.contains(&id);
                if yes {
                    // Later: no change should look for a layer another took away.
                    gone.push(id)
                }
                yes
            }
            Fix::Order(all) => order(d, id, all),
            Fix::Decorative => {
                props::set(d, id, [(DESCRIPTION, Some("".into()))]);
                if d.node(id).tag_name() == name::IMG {
                    d.set_attr(id, Name::of("alt"), "")
                }
                true
            }
            Fix::Instance { component, .. } => match stand_in(d, id, *component) {
                Some(new) => {
                    replaced(id, new);
                    true
                }
                None => false,
            },
        })
    }
    for id in gone {
        if d.page_of(id).is_some() {
            d.remove(id)
        }
    }
    if own {
        d.commit()
    }
    done
}

/// Whether a layer's structure is the person's to change: unlocked, and no component's.
fn is_free(d: &Doc, id: Id) -> bool {
    !d.has_attr(id, name::KALKA_LOCKED) && !d.up(id).skip(1).any(|p| matches!(what(d, p), What::Component | What::Set | What::Instance))
}

/// Puts the layers of a frame in another order, when it still holds the same ones and nothing else.
fn order(d: &mut Doc, id: Id, all: &[Id]) -> bool {
    let (now, mut here, mut to) = (held(d, id), held(d, id), all.to_vec());
    here.sort_unstable();
    to.sort_unstable();
    let more = d.children(id).any(|k| !now.contains(&k) && d.node(k).kind() == kalka_doc::Kind::Element);
    if here != to || more || now == all || !matches!(what(d, id), What::Frame | What::Component) || !is_free(d, id) {
        return false;
    }
    all.iter().all(|k| d.move_to(*k, id, kalka_doc::NONE))
}

/// Has a variable set a paint that shows the very colour it has, or the one it `was` said to have.
fn paint(d: &mut Doc, id: Id, stroke: bool, at: usize, prop: &str, was: Option<Rgba>) -> bool {
    let rules = Rules::read(d.shown_sheets());
    let s = Said { doc: d, rules: &rules };
    let Some(color) = Rgba::parse(&d.variable(id, prop)) else { return false };
    let coats = paints(s, id, what(d, id));
    if !written_colors(s, id, &coats).iter().any(|w| w.stroke == stroke && w.at == at && w.color == was.unwrap_or(color)) {
        return false;
    }
    if is_drawing(d, id) {
        let css = if stroke { "stroke" } else { "fill" };
        let Some(now) = ink_of(d, id, css) else { return false };
        let n = Name::of(css);
        for i in d.walk(id).collect::<Vec<_>>() {
            if d.style(i, css) == now {
                d.set_style(i, css, &format!("var({prop})"))
            } else if d.attr(i, n) == now {
                d.set_attr(i, n, &format!("var({prop})"))
            }
        }
    } else if stroke {
        let mut all = strokes(s, id);
        all.list[at].paint.follows = Some(prop.into());
        set_strokes(d, &rules, id, &all)
    } else {
        let mut all = coats;
        all[at].follows = Some(prop.into());
        // No picture here has to be made again: those are left alone.
        set_fills(d, &rules, id, &all, (100.0, 100.0), &mut |f| f.image.clone())
    }
    true
}

fn write(d: &mut Doc, id: Id, css: &str, to: &str) -> bool {
    let new = d.style(id, css) != to;
    if new {
        restyle(d, id, &[(css, to)])
    }
    new
}
fn set(d: &mut Doc, id: Id, css: &str, n: f32) -> bool {
    // An artboard has its place beside its style.
    if d.is_artboard(id) && matches!(css, "left" | "top") {
        let (x, y) = d.place(id);
        let to = if css == "left" { (n, y) } else { (x, n) };
        d.set_place(id, to.0, to.1);
        return to != (x, y);
    }
    write(d, id, css, &to_px(n))
}

/// Puts an instance where a layer is, looking as the layer did: what differs from the component, such
/// as the words of a button, is the instance's own. Both must hold the same tree of layers.
fn stand_in(d: &mut Doc, id: Id, component: Id) -> Option<Id> {
    let fits = |d: &Doc| d.has(component) && d.page_of(component).is_some() && kalka_parts::is_component(d, component) && what(d, id) == What::Frame && is_free(d, id);
    let parent = d.parent(id).filter(|_| fits(d))?;
    if tree(d, id).into_iter().map(|l| l.1).ne(tree(d, component).into_iter().map(|l| l.1)) || !kalka_parts::fits(d, component, parent) {
        return None;
    }
    let new = kalka_parts::make_instance(d, component)?;
    let place = d.place(id);
    d.insert(new, parent, id);
    if d.is_artboard(new) {
        d.set_place(new, place.0, place.1)
    }
    // Known as an instance first: what is written then is its own.
    d.follow();
    for (from, to) in tree(d, id).into_iter().zip(tree(d, new)) {
        carry(d, from.0, to.0)
    }
    d.remove(id);
    Some(new)
}
/// How deep a layer is, its tag, whether it is a text, and what it draws.
type Shape = (usize, &'static str, bool, String);
/// A layer and all it holds, each with its shape.
fn tree(d: &Doc, top: Id) -> Vec<(Id, Shape)> {
    let mut out = vec![];
    let mut todo = vec![(top, 0)];
    while let Some((id, deep)) = todo.pop() {
        out.push((id, (deep, d.node(id).tag(), d.is_text_layer(id), drawn(d, id))));
        todo.extend(held(d, id).into_iter().rev().map(|k| (k, deep + 1)))
    }
    out
}
/// What a drawing is made of: an instance takes its component's, so another one has no copy here.
fn drawn(d: &Doc, id: Id) -> String {
    if !is_drawing(d, id) {
        return String::new();
    }
    let attrs = d.walk(id).skip(1).flat_map(|i| d.node(i).attrs().iter()).filter(|a| !a.name.text().starts_with("data-kalka"));
    attrs.map(|a| format!("{}={:?} ", a.name.text(), a.value)).collect()
}
/// Gives a layer in an instance what the layer it replaces has and the component has not.
fn carry(d: &mut Doc, from: Id, to: Id) {
    // What only a layer itself has.
    let own = |n: Name| matches!(n, name::KALKA_ID | name::KALKA_TYPE | name::KALKA_PROPS) || n.text() == "id";
    let had: Vec<_> = d.node(from).attrs().iter().filter(|a| !own(a.name)).cloned().collect();
    let extra: Vec<Name> = d.node(to).attrs().iter().map(|a| a.name).filter(|n| !own(*n) && had.iter().all(|h| h.name != *n)).collect();
    for a in had {
        d.set_attr(to, a.name, &a.value)
    }
    for n in extra {
        d.remove_attr(to, n)
    }
    for key in ["fills", "strokes", "effects"] {
        let now = props::member(d, from, key);
        if now != props::member(d, to, key) {
            props::set(d, to, [(key, now)])
        }
    }
    let inside = |d: &Doc, id: Id| -> String { d.children(id).map(|k| if d.is_layer(k) { d.outer_html(k) } else { d.node(k).text().to_string() }).collect() };
    if d.is_text_layer(from) && inside(d, from) != inside(d, to) {
        for k in d.children(to).collect::<Vec<_>>() {
            d.remove(k)
        }
        for k in d.children(from).collect::<Vec<_>>() {
            let new = d.copy(k);
            d.insert(new, to, kalka_doc::NONE)
        }
    }
}
