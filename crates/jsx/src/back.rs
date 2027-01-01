// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a person changes on the layers of a component that code draws, written back in that code: a value where
//! the code has it, the words of a text, a layer more or fewer.
//!
//! A value can come from anywhere: said on the element, chosen between two, looked up in a table. So places it
//! could be written at are tried one after the other, the nearest first, and the first kept with which the code
//! draws what the person made. When there is none the layer goes back to what the code says.
use crate::component::{about, find_uses, is_layer, sketch_at, with_default};
use crate::look::also;
use crate::syntax::{Expr, Node, Reader, Tag};
use crate::write::{Coding, as_given, is_prop, props_of, write_code};
use kalka_doc::{Doc, Id, name};
use kalka_export::markup::{js_string, push_jsx_text};
use kalka_parts::code::{Asked, Holds, Sketch, Taken, drawn_fields, drawn_style, places, same_style};
use kalka_parts::{Property, PropertyKind};
use kalka_style::Rgba;
use kalka_style::props::{self, Members};
use std::cell::Cell;
use std::collections::{HashMap, HashSet};

/// Props that say one thing together: `p`, or `px` and `py`.
const GROUPS: [&[&str]; 5] = [
    &["p", "padding", "px", "py", "pt", "pr", "pb", "pl"],
    &["rounded", "cornerRadius", "borderRadius", "roundedTL", "roundedTR", "roundedBR", "roundedBL"],
    &["gap", "rowGap", "columnGap"],
    &["bg", "fill", "background", "backgroundColor", "fills"],
    &["strokeWidth", "borderWidth", "strokeWeights"],
];
/// How many places are tried for one value.
const TRIES: usize = 16;
/// How many values one step may write: past that, a hand did not do it.
const MOST: usize = 60;

thread_local!(static MISSED: Cell<bool> = const { Cell::new(false) });
/// Whether something changed by hand since the last time this was asked could not be said in the code.
pub fn missed() -> bool {
    MISSED.replace(false)
}

/// The code as it is so far, with what it draws.
struct Now {
    code: String,
    sketch: Sketch,
    /// Where the element of each layer begins, by its key.
    at: HashMap<String, usize>,
}
struct Back<'a> {
    c: Id,
    asked: &'a Asked<'a>,
    now: Now,
    icons: Members,
    /// It is a copy of the component: how it fills the frame it is in is its own affair.
    copy: bool,
}

pub(crate) fn take(d: &mut Doc, c: Id, asked: &Asked) -> Option<Taken> {
    let (sketch, at) = sketch_at(d, asked).ok()?;
    let mut b = Back { c, asked, now: Now { code: asked.code.into(), sketch, at }, icons: asked.icons.clone(), copy: false };
    let there = places(d, c);
    let (mut said, mut looks) = (vec![], vec![]);
    let mut left = MOST;
    for (key, id) in ordered(&b.now.sketch, &there) {
        if b.look(d, &key, id, &mut left) && kalka_parts::is_instance(d, id) {
            looks.push(id)
        }
        b.words(d, &key, id);
        b.given(d, &key, id, &mut said)
    }
    let shape = b.shape(d, &there);
    if b.now.code == asked.code {
        return None;
    }
    let a = about(&b.now.code).ok()?;
    let mut keys = vec![];
    pair(d, c, &b.now.sketch, &mut keys);
    if !shape {
        // The same layers, each where it was.
        keys.clear()
    }
    let uses = find_uses(&a, asked.find)?;
    b.icons.retain(|n, _| a.icons.contains(n));
    Some(Taken { code: b.now.code, all: a.properties, uses, icons: b.icons, keys, said, looks })
}

/// What was changed on a copy of a component, written in the code of that one as it is with the values the copy
/// was given: a change made on the copy that is pressed is the change of what is pressed. Gives the code, and the
/// layers all of whose changes are in it.
pub(crate) fn take_copy(d: &mut Doc, copy: Id, asked: &Asked) -> Option<(String, Vec<Id>)> {
    let (sketch, at) = sketch_at(d, asked).ok()?;
    let mut b = Back { c: copy, asked, now: Now { code: asked.code.into(), sketch, at }, icons: asked.icons.clone(), copy: true };
    let there = places(d, copy);
    let mut left = MOST;
    let mut whole = vec![];
    for (key, id) in ordered(&b.now.sketch, &there) {
        let looks = b.look(d, &key, id, &mut left);
        b.words(d, &key, id);
        let says = !matches!(at_key(&b.now.sketch, &key).map(|s| &s.holds), Some(Holds::Words(w)) if d.is_text_layer(id) && *w != d.text_of(id));
        if looks && says || !looks && says && at_key(&b.now.sketch, &key).is_some_and(|s| !is_changed(d, id, s)) {
            whole.push(id)
        }
    }
    (b.now.code != asked.code).then_some((b.now.code, whole))
}

fn each<'s>(s: &'s Sketch, f: &mut dyn FnMut(&'s Sketch)) {
    f(s);
    if let Holds::Layers(all) = &s.holds {
        all.iter().for_each(|k| each(k, f))
    }
}
fn at_key<'s>(s: &'s Sketch, key: &str) -> Option<&'s Sketch> {
    let mut out = None;
    each(s, &mut |k| {
        if k.key == key {
            out = Some(k)
        }
    });
    out
}
fn ordered(s: &Sketch, there: &HashMap<String, Id>) -> Vec<(String, Id)> {
    let mut out = vec![];
    each(s, &mut |k| out.extend(there.get(&k.key).map(|id| (k.key.clone(), *id))));
    out
}
fn is_slot(s: &Sketch) -> bool {
    s.fields.values().any(|v| v.to_string().contains("SLOT_CONTENT"))
}
/// Which place of the code each layer comes from, as far as there are the same layers.
pub(crate) fn pair(d: &Doc, id: Id, s: &Sketch, out: &mut Vec<(Id, String)>) {
    out.push((id, s.key.clone()));
    let Holds::Layers(kids) = &s.holds else { return };
    if s.of.is_some() || is_slot(s) {
        return;
    }
    let have: Vec<Id> = d.layers(id).collect();
    if have.len() == kids.len() {
        for (h, k) in have.into_iter().zip(kids).filter(|(h, k)| kalka_parts::is_instance(d, *h) == k.of.is_some() && (k.of.is_some() || d.node(*h).tag() == k.tag)) {
            pair(d, h, k, out)
        }
    }
}

/// What a layer would say in code if it were as the code draws it. The layer is left as it is.
fn props_as(d: &mut Doc, id: Id, s: &Sketch) -> Vec<(String, String)> {
    let style = d.attr(id, name::STYLE).to_string();
    let called = d.node(id).attr(name::KALKA_NAME).map(String::from);
    let hidden = d.has_attr(id, name::HIDDEN);
    let kept = d.node(id).attr(name::KALKA_PROPS).map(String::from);
    let says = |n| s.attrs.iter().find(|a| a.0 == n).map(|a| a.1.as_str());
    let put = |d: &mut Doc, n, v: Option<&str>| match v {
        Some(v) => d.set_attr(id, n, v),
        None => d.remove_attr(id, n),
    };
    let drawn = drawn_style(d, id, s);
    put(d, name::STYLE, Some(&drawn));
    if !s.key.is_empty() {
        if s.of.is_none() || says(name::KALKA_NAME).is_some() {
            put(d, name::KALKA_NAME, says(name::KALKA_NAME))
        }
        put(d, name::HIDDEN, says(name::HIDDEN));
    }
    let mut m = props::read(d, id);
    let own = drawn_fields(&m);
    if own != drawn_fields(&s.fields) {
        m.retain(|k, _| !own.contains_key(k));
        m.extend(drawn_fields(&s.fields));
        put(d, name::KALKA_PROPS, Some(&props::text(m)))
    }
    let out = props_of(d, id);
    put(d, name::STYLE, (!style.is_empty()).then_some(&style));
    put(d, name::KALKA_NAME, called.as_deref());
    put(d, name::HIDDEN, hidden.then_some(""));
    put(d, name::KALKA_PROPS, kept.as_deref());
    out
}
fn is_changed(d: &Doc, id: Id, s: &Sketch) -> bool {
    let says = |n| s.attrs.iter().find(|a| a.0 == n).map(|a| a.1.as_str());
    let inner = !s.key.is_empty();
    !same_style(&drawn_style(d, id, s), d.attr(id, name::STYLE))
        || inner && s.of.is_none() && (says(name::KALKA_NAME).unwrap_or("") != d.attr(id, name::KALKA_NAME) || says(name::HIDDEN).is_some() != d.has_attr(id, name::HIDDEN))
        || drawn_fields(&props::read(d, id)) != drawn_fields(&s.fields)
}

fn tags(code: &str) -> Vec<Tag> {
    let mut r = Reader::new(code);
    let _ = r.program();
    r.tags.sort_by_key(|t| t.from);
    r.tags.dedup_by_key(|t| t.from);
    r.tags
}
fn tag_at(code: &str, at: usize) -> Option<Tag> {
    tags(code).into_iter().find(|t| t.from == at)
}

/// A value written in code that is nothing but itself.
#[derive(Clone, Debug, PartialEq)]
enum Plain {
    Words(String),
    Number(f64),
    Flag(bool),
}
impl Plain {
    /// From a prop as it is written: `="a"`, `={12}`, nothing.
    fn of(v: &str) -> Option<Plain> {
        if v.is_empty() {
            return Some(Plain::Flag(true));
        }
        let code = format!("<A a{v} />");
        let mut r = Reader::new(&code);
        let steps = r.program().ok()?;
        let mut out = None;
        steps.first()?.walk(&mut |n| {
            if let Expr::Element(e) = &n.is {
                out = e.props.first().and_then(|p| Plain::of_node(&p.1))
            }
            false
        });
        out
    }
    fn of_node(n: &Node) -> Option<Plain> {
        Some(match &n.is {
            Expr::Str(s) => Plain::Words(s.to_string()),
            Expr::Num(n) => Plain::Number(*n),
            Expr::Minus(n) => if let Expr::Num(n) = n.is { Plain::Number(-n) } else { return None },
            Expr::Bool(b) => Plain::Flag(*b),
            _ => return None,
        })
    }
    fn is(&self, other: &Plain) -> bool {
        match (self, other) {
            (Plain::Words(a), Plain::Words(b)) => a == b || Rgba::parse(a).is_some_and(|x| Some(x) == Rgba::parse(b)),
            (Plain::Number(a), Plain::Number(b)) => (a - b).abs() < 0.005,
            _ => self == other,
        }
    }
    fn code(&self) -> String {
        match self {
            Plain::Words(s) => js_string(s),
            Plain::Number(n) => crate::run::shown(*n),
            Plain::Flag(b) => b.to_string(),
        }
    }
    fn words(&self) -> String {
        match self {
            Plain::Words(s) => s.clone(),
            _ => self.code(),
        }
    }
}

/// Where the code has a value as it is, within a part of it.
fn found(code: &str, of: &Plain, within: (usize, usize)) -> Vec<(usize, usize)> {
    let mut r = Reader::new(code);
    let Ok(steps) = r.program() else { return vec![] };
    let mut out = vec![];
    for s in &steps {
        s.walk(&mut |n| {
            if n.at >= within.0
                && n.at < within.1
                && Plain::of_node(n).is_some_and(|p| p.is(of))
                && let Some(to) = end_of(code, n.at)
            {
                out.push((n.at, to))
            }
            // A number after a minus is not one by itself.
            !matches!(n.is, Expr::Minus(_))
        })
    }
    out.sort_unstable();
    out.dedup();
    out
}
/// Where a text in quotes, a number, or a word that begins there ends.
fn end_of(code: &str, at: usize) -> Option<usize> {
    let b = code.as_bytes();
    let q = *b.get(at)?;
    if matches!(q, b'"' | b'\'' | b'`') {
        let mut i = at + 1;
        while *b.get(i)? != q {
            i += if b[i] == b'\\' { 2 } else { 1 }
        }
        return Some(i + 1);
    }
    let first = at + usize::from(q == b'-');
    let n = b[first..].iter().take_while(|c| c.is_ascii_alphanumeric() || **c == b'.').count();
    (n > 0 && (b[first].is_ascii_digit() || b[first] == b'.' || matches!(&code[at..first + n], "true" | "false"))).then_some(first + n)
}
fn put(code: &str, (from, to): (usize, usize), new: &str) -> String {
    format!("{}{new}{}", &code[..from], &code[to..])
}
/// The one name that `{label}` is.
fn name_in(v: &str) -> Option<&str> {
    let n = v.trim().strip_prefix('=').unwrap_or(v.trim()).trim().strip_prefix('{')?.strip_suffix('}')?.trim();
    (!n.is_empty() && !n.starts_with(|c: char| c.is_ascii_digit()) && n.bytes().all(|b| crate::syntax::is_name(b, false)) && !matches!(n, "true" | "false" | "null")).then_some(n)
}

impl Back<'_> {
    /// The code `new`, when it is sound and draws what `ok` looks for.
    fn try_it(&mut self, d: &mut Doc, new: String, ok: &mut dyn FnMut(&mut Doc, &Now) -> bool) -> bool {
        let Ok((sketch, at)) = sketch_at(d, &Asked { code: &new, given: self.asked.given, find: self.asked.find, icons: self.icons.clone() }) else { return false };
        let next = Now { code: new, sketch, at };
        let done = ok(d, &next);
        if done {
            self.now = next
        }
        done
    }
    fn first_of(&mut self, d: &mut Doc, all: Vec<String>, ok: &mut dyn FnMut(&mut Doc, &Now) -> bool) -> bool {
        let mut seen = HashSet::new();
        for new in all.into_iter().filter(|c| seen.insert(c.clone())).take(TRIES).collect::<Vec<_>>() {
            if self.try_it(d, new, ok) {
                return true;
            }
        }
        MISSED.set(true);
        false
    }

    /// How a layer looks. `true` when all that was changed is in the code.
    fn look(&mut self, d: &mut Doc, key: &str, id: Id, left: &mut usize) -> bool {
        let Some(s) = at_key(&self.now.sketch, key).filter(|s| !is_slot(s) && is_changed(d, id, s)).cloned() else { return false };
        let is_root = key.is_empty();
        let is_copy = is_root && self.copy;
        let fills = |id| ["width", "height"].map(|n| is_copy && kalka_doc::px(d.style(id, n)).is_none());
        let [w, h] = fills(id);
        let ours = move |p: &(String, String)| {
            let n = p.0.as_str();
            !(is_root && matches!(n, "name" | "x" | "y" | "position" | "visible" | "locked") || is_copy && matches!(n, "grow" | "alignSelf" | "justifySelf") || w && n == "w" || h && n == "h")
        };
        let after: Vec<_> = props_of(d, id).into_iter().filter(ours).collect();
        let before: Vec<_> = props_as(d, id, &s).into_iter().filter(ours).collect();
        let mut names: Vec<&str> = after.iter().filter(|p| !before.contains(p)).map(|p| p.0.as_str()).collect();
        names.extend(before.iter().map(|p| p.0.as_str()).filter(|n| after.iter().all(|a| a.0 != *n)));
        let mut whole = true;
        let mut done: Vec<&[&str]> = vec![];
        for n in names {
            let group = GROUPS.iter().find(|g| g.contains(&n)).copied();
            if group.is_some_and(|g| done.contains(&g)) || *left == 0 {
                continue;
            }
            *left -= 1;
            done.extend(group);
            let of = |l: &[(String, String)], n: &str| l.iter().find(|p| p.0 == n).map(|p| p.1.clone());
            let part: Vec<&str> = group.map_or(vec![n], |g| g.to_vec());
            let want: Vec<Option<String>> = part.iter().map(|n| of(&after, n)).collect();
            let Some(at) = self.now.at.get(key).copied() else { return false };
            let Some(tag) = tag_at(&self.now.code, at) else { return false };
            let all = ways(&self.now.code, &tag, n, of(&before, n), of(&after, n), &part, &after);
            whole &= self.first_of(d, all, &mut |d, now| {
                let Some(s) = at_key(&now.sketch, key) else { return false };
                let made = props_as(d, id, s);
                part.iter().zip(&want).all(|(n, w)| match (of(&made, n), w) {
                    (None, None) => true,
                    (Some(a), Some(b)) => a == *b || Plain::of(&a).zip(Plain::of(b)).is_some_and(|(a, b)| a.is(&b)),
                    _ => false,
                })
            })
        }
        whole
    }

    /// The words of a text.
    fn words(&mut self, d: &mut Doc, key: &str, id: Id) {
        let Some(Holds::Words(was)) = at_key(&self.now.sketch, key).map(|s| &s.holds) else { return };
        let new = d.text_of(id);
        if *was == new || !d.is_text_layer(id) {
            return;
        }
        let code = &self.now.code;
        let Some(tag) = self.now.at.get(key).and_then(|at| tag_at(code, *at)) else { return };
        let mut all = vec![];
        if let Some((a, b)) = tag.inside {
            let has = &code[a..b];
            if let Some(n) = name_in(has) {
                all.extend(with_default(code, n, &new))
            }
            if !has.contains(['{', '<']) || matches!(tag.kids[..], [(x, _)] if code[x..].starts_with('{') && Plain::of(&format!("={}", has.trim())).is_some()) {
                let mut t = String::new();
                push_jsx_text(&mut t, &new);
                all.push(put(code, (a, b), &t))
            }
        }
        let was = Plain::Words(was.clone());
        for within in [(tag.from, tag.to), (0, code.len())] {
            all.extend(found(code, &was, within).into_iter().map(|at| put(code, at, &js_string(&new))))
        }
        self.first_of(d, all, &mut |_, now| matches!(at_key(&now.sketch, key).map(|s| &s.holds), Some(Holds::Words(w)) if *w == new));
    }

    /// The values that an instance in the component was given by hand.
    fn given(&mut self, d: &mut Doc, key: &str, id: Id, said: &mut Vec<(Id, String)>) {
        let Some(s) = at_key(&self.now.sketch, key).filter(|s| s.of.is_some()).cloned() else { return };
        let Some(serde_json::Value::Object(own)) = props::member(d, id, "componentPropertyAssignments") else { return };
        let Some(c) = kalka_parts::component_of(d, id) else { return };
        let all: Vec<Property> = kalka_parts::properties(d, c);
        for p in all.iter().filter(|p| own.contains_key(&p.id)) {
            let new = kalka_parts::value_of(d, id, p);
            let now = |s: &Sketch| s.given.iter().find(|g| g.0 == p.id).map_or(p.default.clone(), |g| g.1.clone());
            let was = now(&s);
            if was != new {
                let (Some(a), Some(b)) = (as_given(&p.kind, &was), as_given(&p.kind, &new)) else { continue };
                let as_prop = |v: &serde_json::Value| format!("={{{v}}}");
                let Some(tag) = self.now.at.get(key).and_then(|at| tag_at(&self.now.code, *at)).filter(|_| is_prop(&p.name)) else { continue };
                let after = [(p.name.clone(), as_prop(&b))];
                let ways = ways(&self.now.code, &tag, &p.name, Some(as_prop(&a)), Some(as_prop(&b)), &[&p.name], &after);
                self.first_of(d, ways, &mut |_, n| at_key(&n.sketch, key).is_some_and(|s| now(s) == new));
                if at_key(&self.now.sketch, key).is_none_or(|s| now(s) != new) {
                    continue;
                }
            }
            if p.kind != PropertyKind::Variant {
                said.push((id, p.id.clone()))
            }
        }
    }

    // ---- which layers there are

    /// Writes the layers put in, taken away and moved. `true` when there were any.
    fn shape(&mut self, d: &mut Doc, there: &HashMap<String, Id>) -> bool {
        let key_of: HashMap<Id, &str> = there.iter().map(|(k, i)| (*i, k.as_str())).collect();
        let sketch = self.now.sketch.clone();
        let mut frames: Vec<(&Sketch, Id)> = vec![];
        each(&sketch, &mut |s| {
            if let (Holds::Layers(kids), Some(id), false) = (&s.holds, there.get(&s.key), s.of.is_some() || is_slot(s)) {
                let have: Vec<Option<&str>> = d.layers(*id).map(|k| key_of.get(&k).copied()).collect();
                if have != kids.iter().map(|k| Some(k.key.as_str())).collect::<Vec<_>>() {
                    frames.push((s, *id))
                }
            }
        });
        if frames.is_empty() {
            return false;
        }
        let code = self.now.code.clone();
        let tags: HashMap<usize, Tag> = tags(&code).into_iter().map(|t| (t.from, t)).collect();
        // Which thing in the code each layer is of.
        let mut piece: HashMap<&str, (usize, usize)> = HashMap::new();
        let mut of_piece: HashMap<(usize, usize), Vec<&str>> = HashMap::new();
        each(&sketch, &mut |s| {
            let (Holds::Layers(kids), Some(t)) = (&s.holds, self.now.at.get(&s.key).and_then(|a| tags.get(a))) else { return };
            for k in kids {
                let at = self.now.at.get(&k.key).copied().filter(|a| *a < code.len());
                // What fills a slot has no element: it is where the property is named.
                let name = k.attrs.iter().find(|a| a.0 == name::KALKA_NAME).map(|a| a.1.as_str());
                let p = t.kids.iter().find(|p| at.is_some_and(|a| p.0 <= a && a < p.1) || is_slot(k) && name.is_some_and(|n| code[p.0..p.1].contains(n)));
                if let Some(p) = p {
                    piece.insert(&k.key, *p);
                    of_piece.entry(*p).or_default().push(&k.key)
                }
            }
        });
        let coding = Coding::default();
        let mut inside: HashMap<usize, Vec<Part>> = HashMap::new();
        for (s, id) in &frames {
            let Some(t) = self.now.at.get(&s.key).and_then(|a| tags.get(a)) else { continue };
            let Holds::Layers(kids) = &s.holds else { continue };
            let mut want: Vec<Part> = vec![];
            for k in d.layers(*id) {
                match key_of.get(&k).and_then(|k| piece.get(k)) {
                    Some(p) => {
                        if want.last() != Some(&Part::Old(*p)) {
                            want.push(Part::Old(*p))
                        }
                    }
                    None if key_of.contains_key(&k) => {}
                    None => {
                        if let Some(svg) = Some(d.attr(k, crate::icon_name()).to_string()).filter(|i| !i.is_empty()) {
                            self.icons.entry(svg).or_insert_with(|| d.outer_html(k).into());
                        }
                        for (n, svg) in crate::icons_in(d, [k]) {
                            self.icons.entry(n).or_insert_with(|| svg.into());
                        }
                        want.push(Part::New(k))
                    }
                }
            }
            // What draws nothing just now stays after what it was after.
            for (i, p) in t.kids.iter().enumerate() {
                if kids.iter().any(|k| piece.get(k.key.as_str()) == Some(p)) {
                    continue;
                }
                let before = t.kids[..i].iter().rev().find_map(|q| want.iter().position(|w| *w == Part::Old(*q)));
                want.insert(before.map_or(0, |b| b + 1), Part::Old(*p))
            }
            // One thing cannot be written twice.
            let old: Vec<&Part> = want.iter().filter(|w| matches!(w, Part::Old(_))).collect();
            if old.iter().enumerate().any(|(i, w)| old[..i].contains(w)) {
                MISSED.set(true);
                return true;
            }
            inside.insert(t.from, want);
        }
        let w = Weave { d, code: &code, tags: &tags, inside: &inside, coding: &coding };
        let new = w.text(0, code.len());
        let c = self.c;
        let fits = |d: &Doc, now: &Now| {
            let mut n = 0;
            each(&now.sketch, &mut |_| n += 1);
            let mut keys = vec![];
            pair(d, c, &now.sketch, &mut keys);
            // A text with a box is written as two elements.
            keys.len() == n || keys.len() + 2 * inside.values().flatten().filter(|p| matches!(p, Part::New(_))).count() >= n
        };
        let ok = is_free_of(d, c, &new, self.asked.find);
        if !ok || !self.try_it(d, new, &mut |d, now| fits(d, now)) {
            MISSED.set(true)
        }
        true
    }
}
fn is_free_of(d: &Doc, c: Id, code: &str, find: &dyn Fn(&str) -> Option<Id>) -> bool {
    about(code).ok().and_then(|a| find_uses(&a, find)).is_some_and(|all| all.iter().all(|u| u.1 != c && kalka_parts::can_hold(d, c, u.1)))
}

/// One thing a frame holds in the code: what it had, or a layer that is new.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Part {
    Old((usize, usize)),
    New(Id),
}
/// The code again, with what some of its frames hold in another order.
struct Weave<'a> {
    d: &'a Doc,
    code: &'a str,
    tags: &'a HashMap<usize, Tag>,
    inside: &'a HashMap<usize, Vec<Part>>,
    coding: &'a Coding,
}
impl Weave<'_> {
    fn text(&self, from: usize, to: usize) -> String {
        let next = self.inside.keys().copied().filter(|a| (from..to).contains(a)).min();
        let Some((t, parts)) = next.and_then(|a| Some((self.tags.get(&a)?, self.inside.get(&a)?))) else { return self.code[from..to].into() };
        let line = self.code[..t.from].rfind('\n').map_or(0, |n| n + 1);
        let level = self.code[line..t.from].bytes().take_while(|c| *c == b' ').count() / 2;
        let mut out = self.code[from..t.from].to_string();
        let open = t.inside.map_or_else(|| self.code[..t.to].rfind("/>").unwrap_or(t.to), |i| i.0);
        out.push_str(self.code[t.from..open].trim_end());
        let tag = &self.code[t.from + 1..t.named];
        if parts.is_empty() {
            if t.inside.is_some() {
                out.truncate(out.trim_end_matches('>').len())
            }
            out.push_str(" />")
        } else {
            if t.inside.is_none() {
                out.push('>')
            }
            for p in parts {
                out.push('\n');
                out.extend(std::iter::repeat_n("  ", level + 1));
                match p {
                    Part::Old((a, b)) => out.push_str(self.text(*a, *b).trim()),
                    Part::New(id) => out.push_str(&write_code(self.d, *id, level + 1, self.coding)),
                }
            }
            out.push('\n');
            out.extend(std::iter::repeat_n("  ", level));
            out.push_str(&format!("</{tag}>"))
        }
        out + &self.text(t.to, to)
    }
}

/// The codes in which an element could say another value for a prop, the likeliest first.
fn ways(code: &str, tag: &Tag, prop: &str, was: Option<String>, new: Option<String>, group: &[&str], after: &[(String, String)]) -> Vec<String> {
    let mut out = vec![];
    let named = |n: &str| tag.props.iter().rev().find(|p| &code[p.0..p.1] == n);
    let here = named(prop).or_else(|| also(prop).iter().find_map(|n| named(n)));
    let (was, plain) = (was.and_then(|v| Plain::of(&v)), new.as_deref().and_then(Plain::of));
    let gap = |from: usize| code[..from].trim_end().len();
    if let Some((from, name, to)) = here.copied() {
        let v = &code[name..to];
        match &new {
            Some(new) if is_fixed(v) => out.push(put(code, (name, to), new)),
            None if is_fixed(v) => out.push(put(code, (gap(from), to), "")),
            _ => {}
        }
        if let (Some(n), Some(p)) = (name_in(v), &plain) {
            out.extend(with_default(code, n, &p.words()))
        }
        if let (Some(was), Some(p)) = (&was, &plain) {
            out.extend(found(code, was, (name, to)).into_iter().map(|at| put(code, at, &p.code())))
        }
    }
    let theirs: Vec<_> = tag.props.iter().filter(|p| group.contains(&&code[p.0..p.1])).collect();
    if theirs.iter().all(|p| is_fixed(&code[p.1..p.2])) && (here.is_none() || group.len() > 1) {
        // All that says it, said again where the first was.
        let new: String = group.iter().filter_map(|n| after.iter().find(|a| a.0 == *n)).map(|(n, v)| format!(" {n}{v}")).collect();
        let at = theirs.first().map_or_else(|| tag.props.last().map_or(tag.named, |p| p.2), |p| gap(p.0));
        let mut text = code.to_string();
        for p in theirs.iter().rev() {
            text.replace_range(gap(p.0)..p.2, "")
        }
        text.insert_str(at, &new);
        out.push(text)
    }
    if let (Some(was), Some(p)) = (&was, &plain) {
        out.extend(found(code, was, (0, code.len())).into_iter().map(|at| put(code, at, &p.code())))
    }
    if let (Some((_, name, to)), Some(new)) = (here.copied(), &new)
        && !code[name..to].contains('(')
        && was.is_none()
    {
        out.push(put(code, (name, to), new))
    }
    out
}
/// A value that is the same whatever the component is given.
fn is_fixed(v: &str) -> bool {
    if v.is_empty() || !v.starts_with("={") {
        return true;
    }
    let code = format!("<A a{v} />");
    let mut r = Reader::new(&code);
    let Ok(steps) = r.program() else { return false };
    let mut fixed = true;
    for s in &steps {
        s.walk(&mut |n| {
            if let Expr::Name(n) = &n.is {
                fixed &= matches!(&**n, "designVar" | "linearGradient" | "radialGradient" | "diamondGradient" | "angularGradient" | "backgroundBlur" | "blur" | "dropShadow" | "innerShadow" | "solid" | "undefined")
            }
            true
        })
    }
    fixed
}

// ---- layers that become code

/// The code that draws what a component is now, with its properties as parameters.
pub(crate) fn code_for(d: &Doc, c: Id) -> Result<(String, Vec<(String, String)>), &'static str> {
    let all = kalka_parts::defined(d, c);
    if all.iter().any(|p| !matches!(p.kind, PropertyKind::Text | PropertyKind::Boolean)) || kalka_parts::Control::of(d, c).is_some() {
        return Err("A component with slots, swapped instances or a behavior cannot become code yet.");
    }
    let mut coding = Coding::default();
    let mut params = vec![];
    let mut ids = vec![];
    let mut taken = HashSet::new();
    for p in &all {
        let stem = ident(&p.name, false);
        let n = (1..).map(|i| if i == 1 { stem.clone() } else { format!("{stem}{i}") }).find(|n| taken.insert(n.clone())).unwrap_or(stem);
        for (id, what) in kalka_parts::driven(d, c, &p.id) {
            match what {
                kalka_parts::Drives::Text => coding.words.insert(id, n.clone()),
                _ => coding.shows.insert(id, n.clone()),
            };
        }
        let first = if p.kind == PropertyKind::Boolean { p.default.clone() } else { js_string(&p.default) };
        params.push(format!("{n} = {first}"));
        ids.push((p.id.clone(), format!("code:{n}")))
    }
    let name = ident(&d.layer_name(c), true);
    let name = if is_layer(&name) { format!("{name}Component") } else { name };
    let body = write_code(d, c, 2, &coding);
    // The component is what the function is: what it returns is its frame.
    let body = body.strip_prefix("<Component").and_then(|b| b.strip_suffix("</Component>").map(|b| format!("<Frame{b}</Frame>")).or(b.strip_suffix("/>").map(|b| format!("<Frame{b}/>")))).unwrap_or(body);
    let mut body = body;
    if let Some(t) = tag_at(&body, 0) {
        for (from, named, to) in t.props.iter().rev().copied() {
            if matches!(&body[from..named], "name" | "x" | "y" | "position" | "properties" | "propertyRefs") {
                let from = body[..from].trim_end().len();
                body.replace_range(from..to, "")
            }
        }
    }
    let takes = if params.is_empty() { String::new() } else { format!("{{ {} }}", params.join(", ")) };
    Ok((format!("export default function {name}({takes}) {{\n  return (\n    {body}\n  )\n}}\n"), ids))
}
/// Words as one name: `Primary button` is `PrimaryButton`, or `primaryButton`.
fn ident(s: &str, big: bool) -> String {
    let mut out = String::new();
    for w in s.split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()) {
        let up = big || !out.is_empty();
        let (a, b) = w.split_at(1);
        out.push_str(&if up { a.to_ascii_uppercase() } else { a.to_ascii_lowercase() });
        out.push_str(b)
    }
    const KEPT: [&str; 14] = ["default", "function", "return", "if", "else", "const", "let", "var", "new", "class", "for", "in", "switch", "case"];
    if out.is_empty() || out.starts_with(|c: char| c.is_ascii_digit()) || KEPT.contains(&&*out) {
        out.insert_str(0, if big { "Component" } else { "prop" })
    }
    out
}
