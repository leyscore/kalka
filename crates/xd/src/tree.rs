// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The layers of a file, made ready to be written: which component each copies, what stands for a layer
//! told elsewhere, and how large each is.
use crate::shape;
use crate::text;
use kalka_foreign::{items, num, word};
use kalka_vector::{Bounds, Matrix, pt};
use serde_json::Value;
use std::collections::{HashMap, HashSet};

/// How deep layers may be in layers.
const DEEPEST: usize = 200;
/// More than any design has; a file made to fill the memory has more.
pub const MOST_LAYERS: usize = 1_000_000;

pub struct Layer<'f> {
    /// What it is drawn from.
    pub n: &'f Value,
    /// What says where it stands: `n`, or the note in its place.
    pub at: &'f Value,
    pub id: String,
    /// The id of the layer it copies.
    pub from: String,
    pub part: Part,
    /// From its own corner to its parent's.
    pub stands: Matrix,
    /// Where what it draws is, by its own corner: x, y, width, height.
    pub area: [f64; 4],
    pub kids: Vec<Layer<'f>>,
    /// The outline that cuts it.
    pub mask: Option<Box<Layer<'f>>>,
}
#[derive(PartialEq)]
pub enum Part {
    Plain,
    /// Shown under this name.
    Component(String),
    Instance,
}
/// An instance that shows another component than its place was made with.
pub struct Swap {
    pub around: String,
    pub instance: String,
    /// The layer of its place.
    pub place: String,
}

/// What the file says of a layer beyond how it looks.
pub fn about(n: &Value) -> &Value {
    &n["meta"]["ux"]
}
/// The layers a layer holds, the bottom first.
pub fn held(n: &Value) -> &[Value] {
    match word(n, "type") {
        k @ ("group" | "artboard") => items(&n[k]["children"]),
        _ => &[],
    }
}
/// A copy of a layer is called by its own id, whichever of the two members has it.
fn id_of(n: &Value) -> &str {
    match word(n, "id") {
        "" => word(n, "guid"),
        id => id,
    }
}
fn matrix(t: &Value) -> Matrix {
    let [a, b, c, d, e, f] = [("a", 1.0), ("b", 0.0), ("c", 0.0), ("d", 1.0), ("tx", 0.0), ("ty", 0.0)].map(|(k, usual)| num(&t[k], usual));
    Matrix { a, b, c, d, e, f }
}

/// What is around a layer being read.
#[derive(Default)]
struct Around<'f> {
    /// The layers of the components by what the copies around are called: the outermost first.
    from: Vec<HashMap<&'f str, &'f str>>,
    /// The other way round.
    to: Vec<&'f Value>,
    /// The outermost of the notes it is told by, which its own id begins with.
    under: &'f str,
    /// The nearest instance.
    instance: String,
}

#[derive(Default)]
pub struct Tree<'f> {
    /// All the layers of the components.
    known: HashMap<&'f str, &'f Value>,
    /// The components by the id of their symbol, or of their state.
    pub components: HashMap<&'f str, &'f Value>,
    taken: HashSet<String>,
    pub swaps: Vec<Swap>,
    pub count: usize,
    /// Outlines that cut layers which do not have them at hand.
    clips: Option<&'f Value>,
}

impl<'f> Tree<'f> {
    pub fn new(resources: &'f Value) -> Tree<'f> {
        Tree { clips: Some(&resources["clipPaths"]), ..Tree::default() }
    }
    /// The states of a component: itself, then those it lists.
    pub fn states(symbol: &'f Value) -> impl Iterator<Item = &'f Value> {
        std::iter::once(symbol).chain(items(&about(symbol)["states"]))
    }
    pub fn know(&mut self, symbols: &'f [Value]) {
        for s in symbols {
            for (i, state) in Tree::states(s).enumerate() {
                let called = if i == 0 { word(about(s), "symbolId") } else { word(about(state), "stateId") };
                self.components.entry(called).or_insert(state);
                let mut todo = vec![state];
                while let Some(n) = todo.pop() {
                    self.known.entry(id_of(n)).or_insert(n);
                    todo.extend(held(n))
                }
            }
        }
    }
    pub fn known(&self, id: &str) -> Option<&'f Value> {
        self.known.get(id).copied()
    }
    /// The component an instance shows, when the file has it.
    fn shown(&self, n: &Value) -> Option<&'f Value> {
        let u = about(n);
        let symbol = word(u, "symbolId");
        if symbol.is_empty() || word(n, "type") != "group" {
            return None;
        }
        self.components.get(word(u, "stateId")).or_else(|| self.components.get(symbol)).copied()
    }

    /// A layer that is on a page, or an artboard's, whose corner is there.
    pub fn read(&mut self, n: &'f Value, corner: [f64; 2]) -> Option<Layer<'f>> {
        let mut l = self.make(n, None, &Around::default(), 0)?;
        l.stands = Matrix::moved(-corner[0], -corner[1]) * l.stands;
        Some(l)
    }
    /// A component, whose layers copy nothing.
    pub fn read_component(&mut self, n: &'f Value, named: String) -> Option<Layer<'f>> {
        let kids = self.make_kids(n, None, &Around::default(), 1);
        self.finish(n, n, id_of(n).into(), String::new(), Part::Component(named), kids)
    }

    /// `source`: the layer it copies, for one in an instance.
    fn make(&mut self, at: &'f Value, source: Option<&'f Value>, up: &Around<'f>, depth: usize) -> Option<Layer<'f>> {
        if depth > DEEPEST || self.count >= MOST_LAYERS {
            return None;
        }
        // The file says once what several copies have, and leaves a note where the others are.
        let note = word(at, "type") == "syncRef";
        let n = if note { *self.known.get(word(at, "syncSourceGuid"))? } else { at };
        if !matches!(word(n, "type"), "group" | "shape" | "text") {
            return None;
        }
        let own = id_of(at);
        let id = if up.under.is_empty() {
            own.to_string()
        } else {
            up.to.iter().find_map(|m| m[own].as_str()).map_or_else(|| format!("{}-{own}", up.under), String::from)
        };
        let source = if note { Some(n) } else { source };
        let mut inside = Around { from: up.from.clone(), to: up.to.clone(), under: if note && up.under.is_empty() { own } else { up.under }, instance: up.instance.clone() };
        let shows = self.shown(n);
        let mut from = source.map_or("", id_of).to_string();
        let mut kids_of = source;
        if let Some(c) = shows {
            let other = source.is_some_and(|s| self.shown(s).is_none_or(|x| !std::ptr::eq(x, c)));
            if other && !up.instance.is_empty() {
                self.swaps.push(Swap { around: up.instance.clone(), instance: id.clone(), place: from.clone() })
            }
            if other || source.is_none() {
                from = id_of(c).into();
                kids_of = Some(c)
            }
            let map = &about(n)["syncMap"];
            inside.from.push(map.as_object().into_iter().flatten().filter_map(|(k, v)| Some((v.as_str()?, k.as_str()))).collect());
            inside.to.push(map);
            inside.instance = id.clone()
        }
        let kids = self.make_kids(n, kids_of, &inside, depth + 1);
        self.finish(n, at, id, from, if shows.is_some() { Part::Instance } else { Part::Plain }, kids)
    }

    fn make_kids(&mut self, n: &'f Value, source: Option<&'f Value>, inside: &Around<'f>, depth: usize) -> Vec<Layer<'f>> {
        let kids = held(n);
        let sources = source.map_or(vec![None; kids.len()], |s| if std::ptr::eq(s, n) { kids.iter().map(Some).collect() } else { self.pair(kids, held(s), inside) });
        kids.iter().zip(sources).filter_map(|(k, s)| self.make(k, s, inside, depth)).collect()
    }
    /// The layers of a component that those of its copy are copies of. Older files do not say it: they
    /// are in the same order there, under the same names.
    fn pair(&self, kids: &'f [Value], its: &'f [Value], inside: &Around<'f>) -> Vec<Option<&'f Value>> {
        let mut out: Vec<Option<&Value>> = kids
            .iter()
            .map(|k| {
                let told = match word(k, "syncSourceGuid") {
                    "" => inside.from.iter().find_map(|m| m.get(id_of(k)).copied())?,
                    id => id,
                };
                its.iter().find(|s| id_of(s) == told)
            })
            .collect();
        let alike = |a: &Value, b: &Value| word(a, "type") == word(b, "type") && word(&a["shape"], "type") == word(&b["shape"], "type");
        for named in [true, false] {
            let mut next = 0;
            for (i, k) in kids.iter().enumerate() {
                if out[i].is_some() {
                    continue;
                }
                let free = |s: &&Value| !out.iter().flatten().any(|o| std::ptr::eq(*o, *s));
                if let Some(j) = (next..its.len()).find(|j| free(&&its[*j]) && alike(k, &its[*j]) && (!named || word(k, "name") == word(&its[*j], "name"))) {
                    out[i] = Some(&its[j]);
                    next = j + 1
                }
            }
        }
        out
    }

    fn finish(&mut self, n: &'f Value, at: &'f Value, mut id: String, from: String, part: Part, kids: Vec<Layer<'f>>) -> Option<Layer<'f>> {
        self.count += 1;
        if id.is_empty() || self.taken.contains(&id) {
            id = format!("{id}-{}", self.count)
        }
        self.taken.insert(id.clone());
        // A note may say the place alone.
        let place = if at["transform"].is_object() { &at["transform"] } else { &n["transform"] };
        let mask = match items(&about(n)["clipPathResources"]["children"]) {
            [] => self.clips.and_then(|c| items(&c[word(&n["style"]["clipPath"], "ref")]["children"]).first()),
            [m, ..] => Some(m),
        };
        let mask = mask.and_then(|m| {
            let area = shape::area(m)?;
            Some(Box::new(Layer { n: m, at: m, id: String::new(), from: String::new(), part: Part::Plain, stands: matrix(&m["transform"]), area, kids: vec![], mask: None }))
        });
        let area = match word(n, "type") {
            "shape" => shape::area(n)?,
            "text" => text::area(n),
            _ => group_area(at, n, &kids, mask.as_deref()),
        };
        Some(Layer { n, at, id, from, part, stands: matrix(place), area, kids, mask })
    }
}

/// The room of a layer in what it is in.
pub fn reach(l: &Layer) -> Option<Bounds> {
    let [x, y, w, h] = l.area;
    Bounds::of([(x, y), (x + w, y), (x + w, y + h), (x, y + h)].map(|(x, y)| l.stands.on(pt(x, y))))
}
/// Whether a group shows a part of itself that one scrolls, or repeats a cell in a frame.
pub fn window(at: &Value, n: &Value) -> bool {
    !word(about(at), "scrollingType").is_empty() || !word(about(n), "scrollingType").is_empty() || about(n)["repeatGrid"].is_object()
}
fn group_area(at: &Value, n: &Value, kids: &[Layer], mask: Option<&Layer>) -> [f64; 4] {
    let u = about(n);
    let grid = &u["repeatGrid"];
    if grid.is_object() {
        return [0.0, 0.0, num(&grid["width"], 0.0).max(0.0), num(&grid["height"], 0.0).max(0.0)];
    }
    let all = match mask {
        Some(m) => reach(m),
        None => Bounds::of(kids.iter().filter_map(reach).flat_map(|b| [b.min, b.max])),
    };
    let mut area = all.map_or([0.0, 0.0, num(&u["width"], 0.0).max(0.0), num(&u["height"], 0.0).max(0.0)], |b| [b.min.x, b.min.y, b.size().x, b.size().y]);
    let scrolls = [about(at), u].into_iter().find(|u| !word(u, "scrollingType").is_empty());
    if let Some(s) = scrolls {
        for (way, i, from, long) in [("horizontal", 0, "offsetX", "viewportWidth"), ("vertical", 1, "offsetY", "viewportHeight")] {
            let kind = word(s, "scrollingType");
            if (kind == way || kind == "both") && s[long].is_number() {
                (area[i], area[i + 2]) = (num(&s[from], area[i]), num(&s[long], 0.0).max(0.0))
            }
        }
    }
    area
}
