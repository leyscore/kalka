// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a site repeats: markup of the same shape found several times becomes one part, with a property for
//! each thing that differs.
use super::{Page, Part, Prop};
use crate::markup::slug;
use crate::tree::{Given, Node, Say, Tag, Use};
use kalka_doc::{Doc, Id, name};
use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};

/// The fewest elements worth a part, the most properties one has and the most parts of a site.
const LEAST: usize = 3;
const PROPS: usize = 10;
const PARTS: usize = 60;

/// Finds them in pages, the largest first, and leaves a use of the part at each place.
pub(super) fn find(d: &Doc, pages: &mut [Page]) -> Vec<Part> {
    let mut parts: Vec<Part> = vec![];
    // Shapes with too many differences to be read as one part.
    let ends = ends_of(pages);
    let mut refused = std::collections::HashSet::new();
    while parts.len() < PARTS {
        let mut seen: HashMap<u64, (usize, usize)> = HashMap::new();
        // In the order they are met, for two exports of a document to be the same.
        let mut order = vec![];
        let mut count = |shape: u64, weight: usize| {
            let e = seen.entry(shape).or_insert_with(|| {
                order.push(shape);
                (0, weight)
            });
            e.0 += 1
        };
        for p in &*pages {
            p.body.iter().for_each(|n| kids_shapes(n, &mut count))
        }
        for p in &parts {
            kids_shapes(&p.body, &mut count)
        }
        let best = order.iter().filter(|s| !refused.contains(*s)).map(|s| (*s, seen[s])).filter(|(_, (n, weight))| *n > 1 && *weight >= LEAST);
        let Some((shape, _)) = best.reduce(|a, b| if b.1.1 > a.1.1 { b } else { a }) else { break };
        let mut found: Vec<&Tag> = vec![];
        for p in &*pages {
            p.body.iter().for_each(|n| of_shape(n, shape, false, &mut found))
        }
        for p in &parts {
            of_shape(&p.body, shape, false, &mut found)
        }
        // One shape is not one thing: a field and a card can both be two texts in a box.
        let alike = alike(d, &found);
        let found: Vec<&Tag> = found.into_iter().zip(&alike).filter(|x| *x.1).map(|x| x.0).collect();
        let mut holes = vec![];
        let nodes: Vec<Node> = found.iter().map(|t| Node::Tag((*t).clone())).collect();
        let body = merge(&From { d, parts: &parts }, &nodes.iter().collect::<Vec<_>>(), None, &mut holes);
        if holes.len() > PROPS || nodes.len() < 2 {
            refused.insert(shape);
            continue;
        }
        let name = part_name(d, &found, &parts, &ends);
        let at = parts.len();
        let mut next = 0;
        let mut are = alike.iter();
        let mut put = |n: &mut Node| {
            if are.next() != Some(&true) {
                return;
            }
            *n = Node::Use(Use { part: at, given: holes.iter().map(|h| h.given[next].clone()).collect() });
            next += 1
        };
        for p in &mut *pages {
            p.body.iter_mut().for_each(|n| replace(n, shape, false, &mut put))
        }
        for p in &mut parts {
            replace(&mut p.body, shape, false, &mut put)
        }
        parts.push(Part { name, props: named(&holes), body })
    }
    parts
}

/// Words with what only dresses them, `Two <b>words</b>`: written as one.
fn is_words(t: &Tag) -> bool {
    fn small(n: &Node) -> bool {
        match n {
            Node::Text(_) => true,
            Node::Tag(t) => matches!(t.tag.as_str(), "b" | "i" | "em" | "strong" | "span" | "br" | "u" | "s" | "small" | "code" | "mark" | "sub" | "sup" | "a") && t.kids.iter().all(small),
            _ => false,
        }
    }
    t.kids.iter().any(|n| matches!(n, Node::Text(s) if matches!(s, Say::Prop(_)) || !s.is().trim().is_empty())) && t.kids.iter().all(small)
}
/// The shape of a node, and how many elements it is: what it is made of, not what it says.
fn shape(n: &Node, f: &mut dyn FnMut(u64, usize)) -> (u64, usize) {
    let mut h = DefaultHasher::new();
    match n {
        Node::Text(_) => 1u8.hash(&mut h),
        Node::Raw(_) | Node::Slot(_) => 2u8.hash(&mut h),
        Node::Use(u) => (3u8, u.part).hash(&mut h),
        Node::Tag(t) => return shape_of(t, f),
    }
    (h.finish(), 0)
}
fn shape_of(t: &Tag, f: &mut dyn FnMut(u64, usize)) -> (u64, usize) {
    let mut h = DefaultHasher::new();
    let mut weight = 1;
    t.tag.hash(&mut h);
    if t.tag == "svg" {
        return (h.finish(), 1);
    }
    t.attrs.iter().for_each(|a| a.0.hash(&mut h));
    if is_words(t) {
        4u8.hash(&mut h)
    } else {
        for k in &t.kids {
            let (s, w) = shape(k, f);
            s.hash(&mut h);
            weight += w
        }
    }
    t.kids.is_empty().hash(&mut h);
    f(h.finish(), weight);
    (h.finish(), weight)
}
/// The shapes in a node, its own apart: a page or a part is not a part of itself.
fn kids_shapes(n: &Node, f: &mut dyn FnMut(u64, usize)) {
    if let Node::Tag(t) = n {
        t.kids.iter().for_each(|k| {
            shape(k, f);
        })
    }
}
fn is_of(t: &Tag, of: u64) -> bool {
    shape_of(t, &mut |_, _| {}).0 == of
}
fn of_shape<'a>(n: &'a Node, of: u64, own: bool, out: &mut Vec<&'a Tag>) {
    let Node::Tag(t) = n else { return };
    if own && is_of(t, of) {
        return out.push(t);
    }
    t.kids.iter().for_each(|k| of_shape(k, of, true, out))
}
fn replace(n: &mut Node, of: u64, own: bool, put: &mut dyn FnMut(&mut Node)) {
    let Node::Tag(t) = n else { return };
    if own && is_of(t, of) {
        return put(n);
    }
    t.kids.iter_mut().for_each(|k| replace(k, of, true, put))
}

/// Which of several elements of one shape are the most that go together: they look the same or have one name, or
/// go with one that does.
fn alike(d: &Doc, all: &[&Tag]) -> Vec<bool> {
    // The number at its end only tells one from the next.
    let named = |t: &Tag| slug(d.attr(t.layer, name::KALKA_NAME)).trim_end_matches(|c: char| c.is_ascii_digit() || c == '-').to_string();
    let mut group: Vec<usize> = (0..all.len()).collect();
    let mut seen: HashMap<(bool, String), usize> = HashMap::new();
    for (i, t) in all.iter().enumerate() {
        let look = t.attrs.iter().filter(|a| matches!(a.0.as_str(), "class" | "style")).map(|a| format!("{:?}", a.1)).collect::<String>();
        for key in [(true, look), (false, named(t))].into_iter().filter(|k| k.0 || !matches!(k.1.as_str(), "" | "frame" | "group" | "rectangle" | "container")) {
            let first = *seen.entry(key).or_insert(i);
            let (from, to) = (group[i], group[first]);
            group.iter_mut().filter(|g| **g == from).for_each(|g| *g = to)
        }
    }
    let many = |g: usize| group.iter().filter(|x| **x == g).count();
    let best = group.iter().copied().reduce(|a, b| if many(b) > many(a) { b } else { a });
    group.iter().map(|g| Some(*g) == best).collect()
}

/// Something that differs: what it is each time.
#[derive(Clone)]
struct Hole {
    hint: String,
    attr: String,
    tag: String,
    is_slot: bool,
    given: Vec<Given>,
}
/// The property that has these values, a new one when none has.
fn hole(holes: &mut Vec<Hole>, hint: &str, (tag, attr): (&str, &str), is_slot: bool, given: Vec<Given>) -> usize {
    // What a picture is called is often read beside it too.
    let is_said = |a: &str| matches!(a, "" | "alt" | "title" | "aria-label" | "placeholder");
    if let Some(i) = holes.iter().position(|h| h.is_slot == is_slot && (h.attr == attr || is_said(&h.attr) && is_said(attr)) && h.given == given) {
        if attr.is_empty() && !holes[i].attr.is_empty() {
            (holes[i].hint, holes[i].attr) = (hint.into(), String::new())
        }
        return i;
    }
    holes.push(Hole { hint: hint.into(), attr: attr.into(), tag: tag.into(), is_slot, given });
    holes.len() - 1
}
/// What says how properties are called: the layers, and the parts there are already.
struct From<'a> {
    d: &'a Doc,
    parts: &'a [Part],
}
/// One node for several of the same shape. `around` is the element they are in.
fn merge(d: &From, all: &[&Node], around: Option<&Tag>, holes: &mut Vec<Hole>) -> Node {
    let first = all[0];
    if all.iter().all(|n| *n == first) && !has_props(first) {
        return first.clone();
    }
    let slot = |holes: &mut Vec<Hole>, hint: &str| Node::Slot(hole(holes, hint, ("", ""), true, all.iter().map(|n| Given::Nodes(vec![(*n).clone()])).collect()));
    match first {
        Node::Text(_) => {
            let said = all.iter().map(|n| if let Node::Text(s) = n { Given::Say(s.clone()) } else { Given::Say("".into()) }).collect();
            Node::Text(Say::Prop(hole(holes, &hint_of(d.d, around), ("", ""), false, said)))
        }
        Node::Raw(_) | Node::Slot(_) => slot(holes, "content"),
        Node::Tag(t) if t.tag == "svg" && !(holes.len() < DRAWING && same_drawing(d, all, holes)) => slot(holes, "icon"),
        Node::Tag(t) => {
            let tags: Vec<&Tag> = all.iter().filter_map(|n| if let Node::Tag(t) = n { Some(t) } else { None }).collect();
            let mut out = Tag { kids: vec![], ..t.clone() };
            for (i, (key, v)) in out.attrs.iter_mut().enumerate() {
                if matches!(v, Say::Prop(_)) || tags.iter().any(|t| t.attrs[i].1 != *v) {
                    let hint = match key.as_str() {
                        "src" => "image".into(),
                        // The look of the whole, or of one thing in it.
                        "class" if around.is_none() => "look".into(),
                        "class" => match hint_of(d.d, Some(t)).as_str() {
                            "text" => "look".into(),
                            n => format!("{n}-look"),
                        },
                        k => k.to_string(),
                    };
                    *v = Say::Prop(hole(holes, &hint, (&t.tag, key), false, tags.iter().map(|t| Given::Say(t.attrs[i].1.clone())).collect()))
                }
            }
            if is_words(t) && !tags.iter().all(|t| matches!(t.kids.as_slice(), [Node::Text(_)])) {
                out.kids = if tags.iter().all(|x| x.kids == t.kids) && !t.kids.iter().any(has_props) {
                    t.kids.clone()
                } else {
                    vec![Node::Slot(hole(holes, &hint_of(d.d, Some(t)), ("", ""), true, tags.iter().map(|t| Given::Nodes(t.kids.clone())).collect()))]
                }
            } else {
                out.kids = (0..t.kids.len()).map(|i| merge(d, &tags.iter().map(|t| &t.kids[i]).collect::<Vec<_>>(), Some(t), holes)).collect()
            }
            Node::Tag(out)
        }
        Node::Use(u) => {
            let uses: Vec<&Use> = all.iter().filter_map(|n| if let Node::Use(u) = n { Some(u) } else { None }).collect();
            let given = (0..u.given.len()).map(|i| {
                let g = &u.given[i];
                let own = &d.parts[u.part].props[i];
                let here = || uses.iter().map(|u| u.given[i].clone()).collect::<Vec<_>>();
                match g {
                    Given::Say(s) if matches!(s, Say::Prop(_)) || uses.iter().any(|u| u.given[i] != *g) => Given::Say(Say::Prop(hole(holes, &own.name, (&own.tag, &own.attr), false, here()))),
                    Given::Nodes(n) if n.iter().any(has_props) || uses.iter().any(|u| u.given[i] != *g) => Given::Nodes(vec![Node::Slot(hole(holes, &own.name, ("", ""), true, here()))]),
                    g => g.clone(),
                }
            });
            Node::Use(Use { part: u.part, given: given.collect() })
        }
    }
}
/// How many things one drawing may have for itself, with what is around it, before each is given whole.
const DRAWING: usize = 6;
/// Whether drawings are one, a colour or two apart.
fn same_drawing(d: &From, all: &[&Node], holes: &[Hole]) -> bool {
    fn lines(n: &Node, h: &mut DefaultHasher) {
        if let Node::Tag(t) = n {
            (&t.tag, t.kids.len()).hash(h);
            t.attrs.iter().for_each(|a| a.0.hash(h));
            t.kids.iter().for_each(|k| lines(k, h))
        }
    }
    let of = |n: &Node| {
        let mut h = DefaultHasher::new();
        lines(n, &mut h);
        h.finish()
    };
    let first = of(all[0]);
    if !all.iter().all(|n| of(n) == first) {
        return false;
    }
    let mut own = holes.to_vec();
    for i in 0..if let Node::Tag(t) = all[0] { t.kids.len() } else { 0 } {
        let kids: Vec<&Node> = all.iter().filter_map(|n| if let Node::Tag(t) = n { t.kids.get(i) } else { None }).collect();
        merge(d, &kids, None, &mut own);
        if own.len() > holes.len() + 2 {
            return false;
        }
    }
    true
}
/// Whether a node of a part holds one of its properties, which has another number in another part.
pub(super) fn has_props(n: &Node) -> bool {
    match n {
        Node::Text(s) => matches!(s, Say::Prop(_)),
        Node::Raw(_) => false,
        Node::Slot(_) => true,
        Node::Tag(t) => t.attrs.iter().any(|a| matches!(a.1, Say::Prop(_))) || t.kids.iter().any(has_props),
        Node::Use(u) => u.given.iter().any(|g| match g {
            Given::Say(s) => matches!(s, Say::Prop(_)),
            Given::Nodes(n) => n.iter().any(has_props),
        }),
    }
}

/// What a text is for: the name its layer was given, or its place.
fn hint_of(d: &Doc, t: Option<&Tag>) -> String {
    let Some(t) = t else { return "text".into() };
    let own = slug(d.attr(t.layer, name::KALKA_NAME));
    match t.tag.as_str() {
        _ if !own.is_empty() && own.len() <= 24 => own,
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => "title".into(),
        "a" | "button" | "label" => "label".into(),
        _ => "text".into(),
    }
}
/// Properties with a name each, that code can use.
fn named(holes: &[Hole]) -> Vec<Prop> {
    let is_text = |h: &Hole| h.hint == "text" && h.attr.is_empty() && !h.is_slot;
    // Of several texts nobody named, the first says what the others are about.
    let first = holes.iter().position(is_text).filter(|_| holes.iter().filter(|h| is_text(h)).count() > 1 && !holes.iter().any(|h| h.hint == "title"));
    const KEPT: &[&str] = &["class", "default", "new", "in", "for", "if", "else", "slot", "children", "key", "ref", "return", "this", "null", "true", "false", "with", "do", "case", "switch", "function", "import", "export", "delete", "void", "while", "let", "const", "var", "static", "public", "props", "is", "set"];
    let mut taken: HashMap<String, usize> = HashMap::new();
    holes
        .iter()
        .enumerate()
        .map(|(i, h)| {
            let hint = if Some(i) == first { "title" } else { &h.hint };
            let mut base = crate::react::camel(hint.trim_matches(|c: char| c.is_ascii_digit() || c == '-'));
            base.retain(|c| c.is_ascii_alphanumeric());
            if base.is_empty() || base.starts_with(|c: char| c.is_ascii_digit()) {
                base = "text".into()
            }
            if KEPT.contains(&base.as_str()) {
                base.push_str("Value")
            }
            let n = taken.entry(base.clone()).or_insert(0);
            *n += 1;
            Prop { name: if *n == 1 { base } else { format!("{base}{n}") }, is_slot: h.is_slot, attr: h.attr.clone(), tag: h.tag.clone() }
        })
        .collect()
}
/// What the author of the page calls all of them: `tile`, from their one class `wk-tile`.
fn class_word(d: &Doc, found: &[&Tag]) -> Option<String> {
    let class = d.attr(found[0].layer, name::CLASS).trim();
    let (before, word) = class.split_once('-')?;
    let is_word = word.len() > 3 && word.bytes().all(|b| b.is_ascii_lowercase());
    // Two or three letters before, that say whose it is; not those of a utility, such as `bg-white`.
    let is_own = (2..=3).contains(&before.len()) && before.bytes().all(|b| b.is_ascii_lowercase()) && !matches!(before, "bg" | "px" | "py" | "pt" | "pb" | "pl" | "pr" | "mx" | "my" | "mt" | "mb" | "ml" | "mr" | "gap" | "col" | "row" | "min" | "max" | "top" | "css" | "sr");
    (is_word && is_own && found.iter().all(|t| d.attr(t.layer, name::CLASS).trim() == class)).then(|| word.into())
}
/// `PriceCard`: what most of its layers are called, else what it is.
fn part_name(d: &Doc, found: &[&Tag], parts: &[Part], (tops, bottoms): &(Vec<Id>, Vec<Id>)) -> String {
    let pascal = |s: &str| -> String {
        let s = slug(s);
        let words = s.split('-').filter(|w| !w.is_empty() && !w.bytes().all(|c| c.is_ascii_digit()));
        words.take(4).map(|w| w[..1].to_ascii_uppercase() + &w[1..]).collect()
    };
    let mut names: Vec<(String, usize)> = vec![];
    for t in found {
        let said = d.attr(t.layer, name::KALKA_NAME);
        // A layer called after its words says what one of them holds, not what they all are.
        let n = if crate::markup::is_its_words(d, t.layer, said) { String::new() } else { pascal(said) };
        match names.iter_mut().find(|x| x.0 == n) {
            Some(x) => x.1 += 1,
            None => names.push((n, 1)),
        }
    }
    // `Row Moulin` and `Row Escale` are rows; `Email Field` and `Password Field` are fields.
    if names.len() > 1 && names.iter().all(|n| n.1 == 1) {
        let words = |n: &str| -> Vec<String> {
            let mut out: Vec<String> = vec![];
            for c in n.chars() {
                if c.is_ascii_uppercase() || out.is_empty() { out.push(c.into()) } else if let Some(w) = out.last_mut() { w.push(c) }
            }
            out
        };
        let all: Vec<Vec<String>> = names.iter().map(|n| words(&n.0)).collect();
        let most = all.iter().map(Vec::len).min().unwrap_or(0);
        let starts = (0..most).take_while(|i| all.iter().all(|w| w[*i] == all[0][*i])).count();
        let ends = (1..=most).take_while(|i| all.iter().all(|w| w[w.len() - i] == all[0][all[0].len() - i])).count();
        let shared = if starts > 0 { all[0][..starts].concat() } else { all[0][all[0].len() - ends..].concat() };
        if !shared.is_empty() {
            names = vec![(shared, names.len())]
        }
    }
    let said = names.into_iter().filter(|n| !matches!(n.0.as_str(), "" | "Frame" | "Group" | "Div" | "Rectangle" | "Container")).reduce(|a, b| if b.1 > a.1 { b } else { a });
    let holds = |tags: &[&str]| found[0].kids.iter().any(|k| any_tag(k, tags));
    let base = match (said.map(|s| s.0).or_else(|| class_word(d, found).map(|w| pascal(&w))), found[0].tag.as_str()) {
        (Some(n), _) => n,
        (_, "header") => "Header".into(),
        (_, "footer") => "Footer".into(),
        (_, "nav") => "Navigation".into(),
        (_, "a") if found[0].kids.len() > 1 && holds(&["img", "h2", "h3", "h4", "p"]) => "Card".into(),
        (_, "a" | "button") => "Button".into(),
        (_, "li") => "Item".into(),
        (_, "form") => "Form".into(),
        _ if found.iter().all(|t| tops.contains(&t.layer)) => "Header".into(),
        _ if found.iter().all(|t| bottoms.contains(&t.layer)) => "Footer".into(),
        _ if found[0].kids.len() > 1 && holds(&["h2", "h3", "h4", "img", "svg", "p"]) => "Card".into(),
        _ => "Block".into(),
    };
    let base = match base.as_str() {
        "Layout" | "Fragment" | "Head" | "HeadContent" | "Scripts" | "Page" | "Route" | "RootDocument" | "Astro" | "Props" => format!("{base}Block"),
        b if b.starts_with(|c: char| c.is_ascii_digit()) => format!("Part{b}"),
        _ => base,
    };
    (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}{n}") }).find(|n| !parts.iter().any(|p| p.name.eq_ignore_ascii_case(n))).unwrap_or(base)
}
/// The layers pages start with, and those they end with.
fn ends_of(pages: &[Page]) -> (Vec<Id>, Vec<Id>) {
    fn go(n: &Node, last: bool, out: &mut Vec<Id>) {
        let Node::Tag(t) = n else { return };
        if let Some(Node::Tag(k)) = if last { t.kids.last() } else { t.kids.first() } {
            out.push(k.layer);
            // Not down to the words.
            if k.kids.len() > 1 {
                go(&Node::Tag(k.clone()), last, out)
            }
        }
    }
    let (mut tops, mut bottoms) = (vec![], vec![]);
    for n in pages.iter().flat_map(|p| &p.body) {
        go(n, false, &mut tops);
        go(n, true, &mut bottoms)
    }
    (tops, bottoms)
}
fn any_tag(n: &Node, tags: &[&str]) -> bool {
    matches!(n, Node::Tag(t) if tags.contains(&t.tag.as_str()) || t.kids.iter().any(|k| any_tag(k, tags)))
}
/// Every layer of a node, for tests to tell that none is lost.
#[cfg(test)]
pub(super) fn layers(n: &Node, out: &mut Vec<Id>) {
    if let Node::Tag(t) = n {
        out.push(t.layer);
        t.kids.iter().for_each(|k| layers(k, out))
    }
}
