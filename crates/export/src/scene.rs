// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What layers draw, as shapes, words and pictures in the order they are painted: what SVG, PDF and PPTX are
//! written from. Everything comes from where the engine put it. What no such file has a word for is a picture.
use crate::ground::{self, Image, Paint, Rect, color, len};
use crate::links::Links;
use crate::look::Paper;
use crate::outline::outlines;
use crate::picture::Bitmap;
use crate::shot::extent;
use crate::soft::coverage;
use kalka_canvas::LAYER;
use kalka_doc::Id;
use kalka_style::Rgba;
use kalka_style::value::{call, calls, list, px, words};
use kalka_vector::pt;
use moteur::{Kind, Ligne, Node, Page, Seg};
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

/// The six numbers of `matrix(…)`, from a layer's own place to the page.
pub type Turn = [f32; 6];

/// What a file can say by itself.
#[derive(Clone, Copy)]
pub(crate) struct Can {
    /// Blurs and shadows of whole groups.
    pub filters: bool,
    /// Images of any kind, and drawings as they are written.
    pub any_image: bool,
    /// Cuts and slants of whole groups, any gradient, and words a picture shows already. Without it all stands
    /// straight or is turned, and nothing leaves what cuts it.
    pub groups: bool,
    /// Pixels a point of the page has in the pictures of what it can't.
    pub sharp: f32,
}

pub(crate) enum Part {
    Group(Group),
    Shape(Box<Shape>),
    Photo(Photo),
    Shot(Shot),
    Text(Box<Text>),
    /// An `<svg>` of the document, in the box it fills.
    Drawing(Drawing),
}
/// What holds for all that is in a layer, or a part of it.
#[derive(Default)]
pub(crate) struct Group {
    pub id: Option<Id>,
    pub opacity: f32,
    /// `""` for the usual one.
    pub blend: String,
    pub effects: Vec<Effect>,
    pub cut: Option<Cut>,
    pub parts: Vec<Part>,
    /// The box around all it holds.
    pub reach: Rect,
}
#[derive(Clone, Debug)]
pub(crate) enum Effect {
    Blur(f32),
    Shadow(Shadow),
}
/// The part of a group that shows.
#[derive(Clone)]
pub(crate) struct Cut {
    pub path: Path,
    pub turn: Option<Turn>,
}
#[derive(Clone)]
pub(crate) enum Path {
    Round(Round),
    /// Inside by the even-odd rule when `true`.
    Lines(Vec<Seg>, bool),
}
/// A box and the radii of its corners, across and down, clockwise from the top left.
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub(crate) struct Round {
    pub rect: Rect,
    pub radii: [[f32; 2]; 4],
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Shadow {
    pub color: Rgba,
    pub x: f32,
    pub y: f32,
    pub blur: f32,
    pub spread: f32,
}
pub(crate) struct Shape {
    pub turn: Option<Turn>,
    pub round: Round,
    pub shadows: Vec<Shadow>,
    pub inner: Vec<Shadow>,
    /// From the one under all to the one over all.
    pub fills: Vec<Fill>,
    /// Top, right, bottom, left.
    pub border: [Edge; 4],
    /// Around the box, this far from it.
    pub outline: Option<(Edge, f32)>,
}
pub(crate) struct Fill {
    pub paint: Paint,
    /// Where a gradient or a picture is, and whether it goes on beside and below.
    pub tile: Rect,
    pub again: [bool; 2],
    pub inside: Round,
}
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub(crate) struct Edge {
    pub width: f32,
    pub color: Rgba0,
    pub line: Line,
}
#[derive(Clone, Copy, Debug, PartialEq, Default)]
pub(crate) enum Line {
    #[default]
    Solid,
    Dashed,
    Dotted,
}
/// A colour, clear to begin with.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Rgba0(pub Rgba);
impl Default for Rgba0 {
    fn default() -> Rgba0 {
        Rgba0(Rgba::of(0))
    }
}
/// A picture of the document, all of it in `rect`, seen through `inside`.
pub(crate) struct Photo {
    pub turn: Option<Turn>,
    pub image: Rc<Image>,
    pub rect: Rect,
    pub inside: Round,
}
/// What the engine painted.
pub(crate) struct Shot {
    pub picture: Bitmap,
    pub rect: Rect,
}
pub(crate) struct Text {
    pub turn: Option<Turn>,
    pub run: Ligne,
    /// The families asked for, the one used first.
    pub family: String,
    pub shadows: Vec<Shadow>,
    pub word_spacing: f32,
    /// Its words are pushed apart to fill the line.
    pub justified: bool,
    pub from_right: bool,
    /// Its letters are under one another.
    pub goes_down: bool,
    /// A picture shows it already.
    pub unseen: bool,
    /// The background that shows through its letters.
    pub fill: Option<Paint>,
    /// The box its lines are laid in, and how it lays them.
    pub block: Node,
    pub inner: Rect,
    pub align: String,
}
pub(crate) struct Drawing {
    pub id: Id,
    /// What it draws may leave its box.
    pub spills: bool,
    pub node: Node,
    pub turn: Option<Turn>,
    pub rect: Rect,
}

const NAMES: &[&str] = &[
    "opacity", "mix-blend-mode", "filter", "backdrop-filter", "overflow-x", "overflow-y", "display", "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-clip",
    "background-origin", "background-attachment", "background-blend-mode", "box-shadow", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius", "border-top-width",
    "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "border-top-color", "border-right-color", "border-bottom-color",
    "border-left-color", "outline-width", "outline-style", "outline-color", "outline-offset", "padding-top", "padding-right", "padding-bottom", "padding-left", "object-fit", "object-position", "border-collapse", "font-family",
    "text-shadow", "word-spacing", "text-align", "direction", "clip-path", "mask-image", "border-image-source", "-webkit-text-stroke-width",
    "writing-mode",
];
struct Said(Vec<Option<String>>);
impl Said {
    fn get(&self, name: &str) -> &str {
        NAMES.iter().position(|n| *n == name).and_then(|i| self.0.get(i)?.as_deref()).unwrap_or("")
    }
    fn px(&self, name: &str) -> f32 {
        px(self.get(name)).unwrap_or(0.0)
    }
    fn has(&self, name: &str) -> bool {
        !matches!(self.get(name), "" | "none")
    }
}

/// What is known of an element.
struct Known {
    id: Option<Id>,
    up: Option<Node>,
    said: Said,
    /// All of it is a picture.
    whole: bool,
    cut: Option<Cut>,
    opacity: f32,
    blend: String,
    effects: Vec<Effect>,
    /// Hides what leaves its box.
    clips: bool,
    /// Its background shows only through its letters.
    through: Option<Paint>,
}

impl Known {
    /// Whether it has a background.
    fn paints(&self) -> bool {
        self.said.has("background-image") || color(self.said.get("background-color")).is_some_and(|c| c.a > 0.0)
    }
}

pub(crate) struct Stage<'a, 'b> {
    pub paper: &'b Paper<'a>,
    pub page: &'b Page,
    pub links: &'b mut Links<'a>,
    pub can: Can,
    /// The same page once more, with some CSS added.
    pub again: &'b dyn Fn(&str) -> Page,
    /// Where the page's corner is in the file.
    pub shift: [f32; 2],
    known: HashMap<Node, Rc<Known>>,
    boxes: Rc<[moteur::Boite]>,
    /// The first piece of each element.
    first: HashMap<Node, usize>,
    images: HashMap<String, Option<Rc<Image>>>,
    /// Elements that turned out to be pictures once all they hold was placed.
    flat: HashSet<Node>,
}
/// What the engine is asked to paint when a part can't be cut.
#[derive(Clone, Copy)]
enum From {
    Box(usize),
    All(Node),
}

/// A step from the exported layer down to what is painted: into a layer, or into the part of it that shows.
type Step = (Node, bool);
struct Open {
    step: Step,
    group: Group,
    /// What each part takes, to know whether anything is cut.
    reach: Vec<Option<Rect>>,
    /// Whether the file cuts it.
    hard: bool,
}

impl<'a, 'b> Stage<'a, 'b> {
    pub fn new(paper: &'b Paper<'a>, page: &'b Page, links: &'b mut Links<'a>, can: Can, again: &'b dyn Fn(&str) -> Page, shift: [f32; 2]) -> Self {
        let boxes: Rc<[moteur::Boite]> = page.boxes().collect();
        let mut first = HashMap::new();
        for (i, b) in boxes.iter().enumerate().filter(|b| b.1.kind == Kind::Element) {
            first.entry(b.node).or_insert(i);
        }
        Stage { paper, page, links, can, again, shift, known: HashMap::new(), boxes, first, images: HashMap::new(), flat: HashSet::new() }
    }

    /// All that `root` paints.
    pub fn parts(&mut self, root: Node) -> Vec<Part> {
        loop {
            let known = self.flat.len();
            let out = self.read(root);
            if self.flat.len() == known {
                return out;
            }
        }
    }
    fn read(&mut self, root: Node) -> Vec<Part> {
        let boxes = self.boxes.clone();
        let mut runs = self.page.text_runs().into_iter().peekable();
        let mut open = vec![Open { step: (usize::MAX, false), group: Group { opacity: 1.0, ..Group::default() }, reach: vec![], hard: true }];
        let mut shot = HashSet::new();
        for i in 0..=boxes.len() {
            while runs.peek().is_some_and(|r| r.after <= i) {
                let Some(run) = runs.next() else { break };
                let owner = if self.page.name(run.node).is_empty() { self.page.parent(run.node) } else { Some(run.node) };
                let Some(owner) = owner else { continue };
                let seen = self.walk(root, owner, true, run.clip, &mut open, &mut shot);
                // Words in a picture can still be copied, from a file that has pictures of blurs.
                if seen || self.can.groups && !self.can.filters && self.is_pictured(root, owner) {
                    let reach = mapped(run.rect, &run.matrix);
                    if let Some(mut t) = self.text(owner, run) {
                        t.unseen = !seen;
                        if !seen {
                            (t.shadows, t.fill) = (vec![], None)
                        }
                        self.put(&mut open, Part::Text(Box::new(t)), self.moved(grown(reach, 4.0)), From::All(owner))
                    }
                }
            }
            let Some(b) = boxes.get(i) else { break };
            if b.kind != Kind::Text && self.walk(root, b.node, b.kind == Kind::Pseudo, b.clip, &mut open, &mut shot) {
                self.element(i, &mut open)
            }
        }
        while open.len() > 1 {
            close(&mut open)
        }
        open.pop().map_or(vec![], |o| o.group.parts)
    }

    fn moved(&self, r: Rect) -> Rect {
        [r[0] + self.shift[0], r[1] + self.shift[1], r[2], r[3]]
    }
    /// A place in the file: a box moved there, or the box as it is and the way to it.
    fn placed(&self, r: Rect, m: &[f32; 9]) -> (Rect, Option<Turn>) {
        let t = [m[0], m[3], m[1], m[4], m[2] + self.shift[0], m[5] + self.shift[1]];
        if (t[0] - 1.0).abs() < 1e-5 && (t[3] - 1.0).abs() < 1e-5 && t[1].abs() < 1e-5 && t[2].abs() < 1e-5 { ([r[0] + t[4], r[1] + t[5], r[2], r[3]], None) } else { (r, Some(t)) }
    }

    fn place_of(&self, n: Node) -> Option<&moteur::Boite> {
        self.first.get(&n).map(|i| &self.boxes[*i])
    }
    fn known(&mut self, n: Node) -> Rc<Known> {
        if let Some(k) = self.known.get(&n) {
            return k.clone();
        }
        let k = Rc::new(self.learn(n, Said(self.page.styles(n, NAMES)), self.place_of(n).cloned()));
        self.known.insert(n, k.clone());
        k
    }
    fn learn(&mut self, n: Node, said: Said, at: Option<moteur::Boite>) -> Known {
        let own = at.as_ref().is_none_or(|b| b.kind == Kind::Element);
        let tag = if own { self.page.name(n) } else { "" };
        let id: Option<Id> = self.page.attr(n, LAYER).and_then(|v| v.parse().ok());
        // The document knows nothing of what a shadow tree holds.
        let shadow_tree = own && id.is_some_and(|id| self.paper.doc.children(id).any(|c| self.paper.doc.node(c).text().starts_with("<template shadowroot")));
        let mut effects = vec![];
        // What a mask cuts is in the picture of the layer they are in.
        let mut whole = shadow_tree || own && id.is_some_and(|id| crate::masks::holds_mask(self.paper.doc, id)) || matches!(tag, "video" | "canvas" | "iframe" | "object" | "embed" | "progress" | "meter" | "select" | "audio")
            || tag == "input" && matches!(self.page.attr(n, "type"), Some("checkbox" | "radio" | "range" | "color" | "file" | "date" | "time" | "month" | "week" | "datetime-local" | "image"))
            || said.has("mask-image")
            || said.px("-webkit-text-stroke-width") > 0.0;
        for (name, inside) in calls(said.get("filter")) {
            match name {
                "blur" if self.can.filters => effects.push(Effect::Blur(px(inside).unwrap_or(0.0))),
                "drop-shadow" if self.can.filters => effects.extend(shadow(inside).map(|s| Effect::Shadow(s.0))),
                _ => whole = true,
            }
        }
        let mut cut = None;
        if let Some(b) = &at {
            // Seen from a point, a box has no matrix of six numbers.
            whole |= b.matrix[6].abs() > 1e-6 || b.matrix[7].abs() > 1e-6;
            if !self.can.groups {
                let m = &b.matrix;
                whole |= said.has("clip-path") || said.get("writing-mode").starts_with(['v', 's']) || (m[0] - m[4]).abs() > 1e-3 || (m[1] + m[3]).abs() > 1e-3
            }
            if said.has("clip-path") {
                let (rect, turn) = self.placed(b.rect, &b.matrix);
                cut = basic_shape(said.get("clip-path"), rect).map(|path| Cut { path, turn });
                whole |= cut.is_none()
            }
        }
        let through = said.get("background-clip").contains("text").then(|| self.letters_ground(&said, at.as_ref()?));
        whole |= matches!(through, Some(None));
        let blend = said.get("mix-blend-mode");
        Known {
            id,
            up: self.page.parent(n),
            whole,
            cut,
            opacity: said.get("opacity").parse().unwrap_or(1.0),
            blend: if blend == "normal" { String::new() } else { blend.into() },
            effects,
            clips: tag != "svg" && said.get("display") != "inline" && ["overflow-x", "overflow-y"].iter().any(|o| !matches!(said.get(o), "visible" | "")),
            through: through.flatten(),
            said,
        }
    }

    /// Opens the groups `n` is in, from `root`. `false` when it is not to be drawn: elsewhere, in a picture
    /// already, or clear. `within` for what is inside its box.
    fn walk(&mut self, root: Node, n: Node, within: bool, clip: Rect, open: &mut Vec<Open>, shot: &mut HashSet<Node>) -> bool {
        let mut chain = vec![];
        let mut at = Some(n);
        loop {
            let Some(x) = at else { return false };
            let k = self.known(x);
            chain.push((x, k.clone()));
            if x == root {
                break;
            }
            at = k.up
        }
        chain.reverse();
        let mut steps: Vec<Step> = vec![];
        let mut whole = None;
        for (x, k) in &chain {
            if k.opacity <= 0.0 {
                return false;
            }
            steps.push((*x, false));
            if !self.can.groups && !k.blend.is_empty() && x != &root {
                // It mixes with what is behind: that has to be in the picture too.
                let ground = chain.iter().take_while(|c| c.0 != *x).filter(|c| c.1.paints()).last().map_or(root, |c| c.0);
                self.flat.insert(ground);
            }
            if k.whole || self.flat.contains(x) {
                whole = Some(*x);
                break;
            }
            if k.clips && (*x != n || within) && self.is_cut(*x, clip) {
                steps.push((*x, true))
            }
        }
        if let Some(x) = whole
            && !shot.insert(x)
        {
            return false;
        }
        let same = open[1..].iter().zip(&steps).take_while(|(o, s)| o.step == **s).count();
        while open.len() > same + 1 {
            close(open)
        }
        for s in &steps[same..] {
            let k = self.known(s.0);
            let mut group = Group { id: k.id.filter(|_| !s.1), opacity: 1.0, ..Group::default() };
            if s.1 {
                group.cut = self.inside_of(s.0)
            } else {
                group.blend = k.blend.clone();
                // A picture of a layer has its own opacity, filters and cuts.
                if whole != Some(s.0) {
                    group.opacity = k.opacity;
                    group.effects = k.effects.clone();
                    group.cut = k.cut.clone()
                }
            }
            open.push(Open { step: *s, group, reach: vec![], hard: self.can.groups })
        }
        if let Some(x) = whole {
            if let Some(s) = self.shot(x) {
                let r = s.rect;
                self.put(open, Part::Shot(s), r, From::All(x))
            }
            return false;
        }
        true
    }

    /// Whether an element that shows is in a layer that is a picture.
    fn is_pictured(&mut self, root: Node, n: Node) -> bool {
        let (mut at, mut whole) = (Some(n), false);
        while let Some(x) = at {
            let k = self.known(x);
            if k.opacity <= 0.0 {
                return false;
            }
            whole |= k.whole || self.flat.contains(&x);
            if x == root {
                return whole;
            }
            at = k.up
        }
        false
    }
    /// Whether what shows only in `clip` is cut by the box of `n`: what is placed elsewhere is not.
    fn is_cut(&self, n: Node, clip: Rect) -> bool {
        self.place_of(n).is_some_and(|b| {
            let r = mapped(b.rect, &b.matrix);
            clip[0] >= r[0] - 1.5 && clip[1] >= r[1] - 1.5 && clip[0] + clip[2] <= r[0] + r[2] + 1.5 && clip[1] + clip[3] <= r[1] + r[3] + 1.5
        })
    }
    fn inside_of(&mut self, n: Node) -> Option<Cut> {
        let b = self.place_of(n)?.clone();
        let k = self.known(n);
        let (rect, turn) = self.placed(b.rect, &b.matrix);
        let round = Round { rect, radii: radii(&k.said, rect) };
        let mut inside = round.less(widths(&k.said));
        // One side may still let things out.
        for (i, o) in ["overflow-x", "overflow-y"].iter().enumerate() {
            if k.said.get(o) == "visible" {
                inside.rect[i] -= 1e4;
                inside.rect[i + 2] += 2e4
            }
        }
        Some(Cut { path: Path::Round(inside), turn })
    }

    /// The engine's picture of an element with all that is in it.
    fn shot(&self, n: Node) -> Option<Shot> {
        let i = extent(self.page, n, self.again);
        self.pictured(i, &|x, y, w, h, z, to| self.page.paint_node(n, x, y, w, h, z, to))
    }
    #[allow(clippy::type_complexity)]
    fn pictured(&self, i: Rect, paint: &dyn Fn(i32, i32, u32, u32, f32, &mut [u8])) -> Option<Shot> {
        if !(i[2] > 0.0 && i[3] > 0.0) {
            return None;
        }
        // No more than 4,000 pixels a side, however large the layer.
        let z = self.can.sharp.min(4000.0 / i[2].max(i[3]));
        let (x, y) = (((i[0] - 2.0) * z).floor(), ((i[1] - 2.0) * z).floor());
        let (w, h) = (((i[0] + i[2] + 2.0) * z).ceil() - x, ((i[1] + i[3] + 2.0) * z).ceil() - y);
        let mut b = Bitmap { w: w as u32, h: h as u32, pixels: vec![0; w as usize * h as usize * 4] };
        paint(x as i32, y as i32, b.w, b.h, z, &mut b.pixels);
        let e = b.inked()?;
        let rect = [(x + e[0] as f32) / z, (y + e[1] as f32) / z, (e[2] - e[0]) as f32 / z, (e[3] - e[1]) as f32 / z];
        Some(Shot { picture: b.cut(e), rect: self.moved(rect) })
    }

    /// A piece of an element, or what it has before and after its words, and what fills it.
    fn element(&mut self, i: usize, open: &mut Vec<Open>) {
        let boxes = self.boxes.clone();
        let b = &boxes[i];
        let own = b.kind == Kind::Element;
        let k = if own { self.known(b.node) } else { Rc::new(self.learn(b.node, Said(self.page.box_styles(i, NAMES)), Some(b.clone()))) };
        if !own && k.opacity <= 0.0 {
            return;
        }
        // An element's groups are open already.
        let apart = !own && (k.opacity < 1.0 || !k.blend.is_empty() || !k.effects.is_empty() || k.cut.is_some());
        if apart {
            open.push(Open { step: (usize::MAX, false), group: Group { id: None, opacity: k.opacity, blend: k.blend.clone(), effects: k.effects.clone(), cut: k.cut.clone(), ..Group::default() }, reach: vec![], hard: true })
        }
        self.piece(i, &k, own, open);
        if apart {
            close(open)
        }
    }
    fn piece(&mut self, i: usize, k: &Known, own: bool, open: &mut [Open]) {
        let boxes = self.boxes.clone();
        let b = &boxes[i];
        let id = k.id.filter(|_| own);
        let (rect, turn) = self.placed(b.rect, &b.matrix);
        let map = |r: Rect| turn.map_or(r, |t| turned(r, &t));
        let mut round = Round { rect, radii: radii(&k.said, rect) };
        let mut edges = border(&k.said);
        // A word broken in two has its sides at its two ends.
        if own && k.said.get("display") == "inline" {
            let mut same = boxes.iter().filter(|x| x.node == b.node && x.kind == Kind::Element);
            let first = same.clone().next().is_some_and(|x| x.rect == b.rect);
            let last = same.next_back().is_some_and(|x| x.rect == b.rect);
            if let Some(e) = &mut edges {
                if !first {
                    e[3] = Edge::default();
                    (round.radii[0], round.radii[3]) = ([0.0; 2], [0.0; 2])
                }
                if !last {
                    e[1] = Edge::default();
                    (round.radii[1], round.radii[2]) = ([0.0; 2], [0.0; 2])
                }
            }
        }
        let fills = self.fills(&k.said, round, false);
        let shadows: Option<Vec<_>> = if k.said.get("box-shadow") == "none" { Some(vec![]) } else { list(k.said.get("box-shadow")).map(shadow).collect() };
        let outline = {
            let e = edge(&k.said, "outline");
            if k.said.get("outline-style") == "auto" { Some(None) } else { e.map(|e| (e.width > 0.0 && e.color.0.a > 0.0).then_some((e, k.said.px("outline-offset")))) }
        };
        let hard = !self.can.groups && (fills.iter().flatten().any(|f| !stands(f)) || shadows.iter().flatten().any(|s| s.1 && (s.0.spread != 0.0 || s.0.blur <= 1.0)) || shadows.iter().flatten().filter(|s| s.1).count() > 1
            || edges.is_some_and(|e| strokes(&round, &e).iter().any(|s| matches!(s, Stroke::Area(_, _, Some(_))))));
        let odd = hard || id.is_some_and(|id| {
            let l = self.paper.look(id);
            l.0.iter().any(|(n, v)| n == "corner-shape" && v != "round" || n.starts_with("background") && [" in hsl", " in hwb", " in lch", " in oklch"].iter().any(|s| v.contains(s)))
        });
        // Frosted glass: what is behind, as the engine blurs it, seen through the box.
        if own && k.said.has("backdrop-filter") && k.effects.is_empty() && k.blend.is_empty()
            && let Some(id) = id
            && let Some(s) = self.glass(i, id, open)
        {
            let r = s.rect;
            let cut = Some(Cut { path: Path::Round(round), turn });
            if self.can.groups {
                self.put(open, Part::Group(Group { opacity: 1.0, cut, parts: vec![Part::Shot(s)], reach: r, ..Group::default() }), r, From::Box(i))
            } else if let (None, Some(s)) = (turn, crop(&s, &round)) {
                self.put(open, Part::Shot(s), r, From::Box(i))
            }
        }
        // A live background is a picture everywhere.
        let odd = odd || own && self.page.name(b.node) == kalka_canvas::GROUND;
        // Files that read few kinds of images, and no drawing but plain ones, get the engine's picture of them.
        let odd = odd || own && !self.can.any_image && match self.page.name(b.node) {
            "img" => {
                let src = self.page.attr(b.node, "src").unwrap_or("").to_string();
                self.image(&src).is_some_and(|i| !self.reads(&i))
            }
            "svg" => outlines(self.paper, self.page, b.node, rect).is_none(),
            _ => false,
        };
        match (fills, edges, shadows, outline) {
            (Some(fills), Some(border), Some(shadows), Some(outline)) if (own || !k.whole) && !odd && !k.said.has("border-image-source") => {
                let (inner, outer): (Vec<_>, Vec<_>) = shadows.into_iter().filter(|s| s.0.color.a > 0.0).partition(|s| s.1);
                let s = Shape { turn, round, shadows: outer.into_iter().map(|s| s.0).collect(), inner: inner.into_iter().map(|s| s.0).collect(), fills, border, outline };
                if s.paints() {
                    let r = s.reach();
                    self.put(open, Part::Shape(Box::new(s)), map(r), From::Box(i))
                }
            }
            _ => {
                if let Some(s) = self.box_shot(i) {
                    let r = s.rect;
                    self.put(open, Part::Shot(s), r, From::Box(i))
                }
                // It has the image too.
                return;
            }
        }
        self.content(i, k, own, round, turn, open)
    }
    /// What an image or a drawing shows in its box.
    fn content(&mut self, i: usize, k: &Known, own: bool, round: Round, turn: Option<Turn>, open: &mut [Open]) {
        let boxes = self.boxes.clone();
        let b = &boxes[i];
        let map = |r: Rect| turn.map_or(r, |t| turned(r, &t));
        let id = k.id;
        let content = round.less(widths(&k.said)).less(["top", "right", "bottom", "left"].map(|s| k.said.px(&format!("padding-{s}"))));
        match if own { self.page.name(b.node) } else { "" } {
            "img" => {
                let src = self.page.attr(b.node, "src").unwrap_or("").to_string();
                if let Some(image) = self.image(&src) {
                    let [x, y, w, h] = content.rect;
                    let (nw, nh) = (image.w.max(1e-3), image.h.max(1e-3));
                    let fit = |k: f32| [nw * k, nh * k];
                    let (less, more) = ((w / nw).min(h / nh), (w / nw).max(h / nh));
                    let size = match k.said.get("object-fit") {
                        "cover" => fit(more),
                        "contain" => fit(less),
                        "none" => fit(1.0),
                        "scale-down" => fit(less.min(1.0)),
                        _ => [w, h],
                    };
                    let at = ground::place(k.said.get("object-position"), [w - size[0], h - size[1]]).unwrap_or([(w - size[0]) / 2.0, (h - size[1]) / 2.0]);
                    let p = Part::Photo(Photo { turn, image, rect: [x + at[0], y + at[1], size[0], size[1]], inside: content });
                    self.put(open, p, map(content.rect), From::Box(i))
                }
            }
            "svg" => {
                if let Some(id) = id {
                    // What it draws may leave its box.
                    let r = self.moved(extent(self.page, b.node, self.again));
                    let p = Part::Drawing(Drawing { id, spills: k.said.get("overflow-x") == "visible", node: b.node, turn, rect: content.rect });
                    self.put(open, p, r, From::All(b.node))
                }
            }
            _ => {}
        }
    }
    /// Adds what is painted next, without what the boxes around it cut when the file can't cut it.
    fn put(&mut self, open: &mut [Open], mut p: Part, mut reach: Rect, from: From) {
        if !self.can.groups {
            for o in open.iter().filter(|o| o.step.1) {
                let Some(Cut { path: Path::Round(r), turn }) = &o.group.cut else { continue };
                if turn.is_some() {
                    // Straight in a turned box: only a picture of all of it is right.
                    if !turn.is_some_and(|t| r.holds(turned(reach, &back(&t)))) {
                        self.flat.insert(o.step.0);
                    }
                    continue;
                }
                // The letters themselves, not the room around them.
                let tight = match &p {
                    Part::Text(t) if t.turn.is_none() => [t.run.rect[0], t.run.baseline - t.run.size * 0.7, t.run.rect[2], t.run.size * 0.7],
                    _ => reach,
                };
                if r.holds(tight) {
                    continue;
                }
                p = match trimmed(p, r) {
                    Ok(p) => p,
                    Err(p) => {
                        let shot = match (p, from) {
                            (Part::Shot(s), _) => Some(s),
                            (Part::Text(_), From::All(n)) => {
                                self.flat.insert(n);
                                return;
                            }
                            (_, From::All(n)) => self.shot(n),
                            (_, From::Box(i)) => self.box_shot(i),
                        };
                        let Some(s) = shot.and_then(|s| crop(&s, r)) else { return };
                        reach = s.rect;
                        Part::Shot(s)
                    }
                }
            }
        }
        if let Some(o) = open.last_mut() {
            o.group.parts.push(p);
            o.reach.push(Some(reach))
        }
    }
    /// The page behind a box and the box itself, without what is in it or over it.
    fn glass(&self, i: usize, id: Id, open: &[Open]) -> Option<Shot> {
        let root = open.get(1)?.step.0;
        let b = &self.boxes[i];
        if b.node == root {
            return None;
        }
        let mark = |n: Node| self.page.attr(n, LAYER).map(|v| format!("[{LAYER}=\"{v}\"]"));
        let (me, root) = (format!("[{LAYER}=\"{id}\"]"), mark(root)?);
        let area = mapped(b.rect, &b.matrix);
        let over: Vec<String> = self.boxes[i + 1..].iter().filter(|o| o.kind == Kind::Element && self.first.get(&o.node).is_some_and(|f| *f > i) && touches(mapped(o.rect, &o.matrix), area)).take(2000).filter_map(|o| mark(o.node)).collect();
        let mut css = format!("body *{{visibility:hidden}}{root},{root} *{{visibility:visible}}{me}{{color:transparent!important;-webkit-text-fill-color:transparent!important;border-color:transparent!important;background:none!important;box-shadow:none!important;outline:none!important}}{me}::before,{me}::after{{display:none!important}}{me} *{{visibility:hidden!important}}");
        if !over.is_empty() {
            css.push_str(&format!("{}{{visibility:hidden!important}}", over.join(",")))
        }
        let page = (self.again)(&css);
        self.pictured(area, &|x, y, w, h, z, to| page.paint(x, y, w, h, z, to))
    }
    /// A picture of a box alone, when a file can't say what it is filled with.
    fn box_shot(&self, i: usize) -> Option<Shot> {
        let b = &self.boxes[i];
        let far = list(self.page.box_styles(i, &["box-shadow"]).pop()??.as_str()).filter_map(shadow).fold(0.0, |a: f32, (s, _)| a.max(s.blur * 1.5 + s.spread + s.x.abs().max(s.y.abs())));
        let outline = self.page.box_styles(i, &["outline-width", "outline-offset"]).iter().flatten().filter_map(|v| px(v)).sum::<f32>();
        self.pictured(mapped(grown(b.rect, far.max(outline).max(0.0)), &b.matrix), &|x, y, w, h, z, to| self.page.paint_box(i, x, y, w, h, z, to))
    }

    fn text(&mut self, owner: Node, run: Ligne) -> Option<Text> {
        let k = self.known(owner);
        // The background of the nearest layer that lets it show through letters.
        let mut fill = None;
        let mut at = Some(owner);
        while let Some(x) = at.filter(|_| run.color[3] < 1.0) {
            let k = self.known(x);
            if let Some(t) = &k.through {
                fill = Some(t.clone());
                break;
            }
            if k.said.get("display") != "inline" && x != owner {
                break;
            }
            at = k.up
        }
        let said = k.said.get("text-shadow");
        let shadows = if said == "none" { vec![] } else { list(said).filter_map(shadow).map(|s| s.0).collect() };
        if run.color[3] <= 0.0 && fill.is_none() && shadows.is_empty() || run.text.trim().is_empty() && run.shape.is_empty() && run.underline.is_none() && run.strike.is_none() {
            return None;
        }
        let (rect, turn) = self.placed(run.rect, &run.matrix);
        let mut run = run;
        let goes_down = k.said.get("writing-mode").starts_with(['v', 's']);
        if turn.is_none() {
            let by = [rect[0] - run.rect[0], rect[1] - run.rect[1]];
            run.rect = rect;
            run.baseline += by[usize::from(!goes_down)];
            for l in &mut run.letters {
                l.x += by[0];
                l.y += by[1]
            }
            run.shape = run.shape.iter().map(|s| map_seg(s, &|x, y| (x + by[0], y + by[1]))).collect()
        }
        let asked = k.said.get("font-family");
        let family = if run.family.is_empty() || list(asked).next().is_some_and(|f| kalka_style::letters::unquoted(f).eq_ignore_ascii_case(&run.family)) { asked.to_string() } else { format!("\"{}\", {asked}", run.family) };
        let mut block = owner;
        while self.known(block).said.get("display") == "inline"
            && let Some(up) = self.known(block).up
        {
            block = up
        }
        let b = self.known(block);
        let inner = self.place_of(block).map_or(run.rect, |p| Round { rect: if turn.is_none() { self.moved(p.rect) } else { p.rect }, ..Round::default() }.less(widths(&b.said)).less(["top", "right", "bottom", "left"].map(|s| b.said.px(&format!("padding-{s}")))).rect);
        let strong = run.text.chars().find(|c| c.is_alphabetic());
        Some(Text {
            goes_down,
            unseen: false,
            turn,
            family,
            shadows,
            word_spacing: k.said.px("word-spacing"),
            justified: k.said.get("text-align") == "justify",
            from_right: strong.is_some_and(is_right_to_left) || strong.is_none() && k.said.get("direction") == "rtl",
            fill,
            run,
            block,
            inner,
            align: b.said.get("text-align").to_string(),
        })
    }

    /// The one paint of a background seen through letters.
    fn letters_ground(&mut self, said: &Said, b: &moteur::Boite) -> Option<Paint> {
        let (rect, _) = self.placed(b.rect, &b.matrix);
        let mut all = self.fills(said, Round { rect, radii: Default::default() }, true)?;
        let one = all.pop()?;
        (all.is_empty() && !matches!(one.paint, Paint::Image(_)) && one.again == [false; 2]).then_some(one.paint)
    }

    /// What is in a box, the lowest first; `None` for what has no word. `letters` for what is seen through its letters
    /// alone, which is not of the box.
    fn fills(&mut self, said: &Said, round: Round, letters: bool) -> Option<Vec<Fill>> {
        let bor = widths(said);
        let pad = ["top", "right", "bottom", "left"].map(|s| said.px(&format!("padding-{s}")));
        let boxed = |name: &str| match name {
            "padding-box" => round.less(bor),
            "content-box" => round.less(bor).less(pad),
            _ => round,
        };
        let nth = |name: &str, i: usize| {
            let all: Vec<&str> = list(said.get(name)).collect();
            all.get(i % all.len().max(1)).map_or(String::new(), |v| v.to_string())
        };
        let images: Vec<&str> = list(said.get("background-image")).filter(|v| *v != "none").collect();
        let mut out = vec![];
        // It stops where the lowest picture does.
        let lowest = nth("background-clip", list(said.get("background-image")).count().max(1) - 1);
        if let Some(c) = color(said.get("background-color")).filter(|c| c.a > 0.0 && (lowest == "text") == letters) {
            let inside = boxed(&lowest);
            out.push(Fill { paint: Paint::Color(c), tile: inside.rect, again: [false; 2], inside })
        }
        if images.is_empty() {
            return Some(out);
        }
        if list(said.get("background-blend-mode")).any(|b| b != "normal") || said.get("background-attachment").contains("fixed") {
            return None;
        }
        for (i, v) in list(said.get("background-image")).enumerate().collect::<Vec<_>>().into_iter().rev() {
            let clip = nth("background-clip", i);
            if v == "none" || (clip == "text") != letters {
                continue;
            }
            let inside = boxed(&clip);
            let origin = nth("background-origin", i);
            let area = boxed(if origin.is_empty() { "padding-box" } else { &origin }).rect;
            let place = |own| ground::tile(area, own, &nth("background-size", i), &nth("background-position", i), &nth("background-repeat", i));
            let (paint, (tile, mut again)) = if let Some(("url", u)) = call(v) {
                // One that can't be read draws nothing.
                let Some(image) = self.image(u.trim_matches(['"', '\''])) else { continue };
                if !self.reads(&image) {
                    return None;
                }
                let t = place(Some([image.w, image.h]))?;
                (Paint::Image(image), t)
            } else {
                let t = place(None)?;
                (ground::gradient(v, t.0)?, t)
            };
            if tile[2] <= 0.0 || tile[3] <= 0.0 {
                continue;
            }
            for k in 0..2 {
                again[k] &= tile[k] > inside.rect[k] + 0.01 || tile[k] + tile[k + 2] < inside.rect[k] + inside.rect[k + 2] - 0.01
            }
            out.push(Fill { paint, tile, again, inside })
        }
        Some(out)
    }

    fn reads(&self, i: &Image) -> bool {
        self.can.any_image || matches!(i.mime, "image/png" | "image/jpeg" | "image/webp" | "image/gif")
    }
    /// A picture of the document, read once.
    fn image(&mut self, url: &str) -> Option<Rc<Image>> {
        if let Some(i) = self.images.get(url) {
            return i.clone();
        }
        let made = self.links.bytes(url).and_then(|(bytes, mime)| {
            let (w, h) = if mime == "image/svg+xml" { svg_size(&bytes)? } else { photo_size(&bytes)? };
            Some(Rc::new(Image { bytes, mime, w, h }))
        });
        self.images.insert(url.into(), made.clone());
        made
    }
}

/// Ends a group and leaves it in the one around it; one that cuts nothing leaves what it holds.
fn close(open: &mut Vec<Open>) {
    let Some(mut o) = open.pop() else { return };
    let Some(up) = open.last_mut() else { return };
    let all = o.reach.iter().flatten().copied().reduce(union);
    if let (Some(Cut { path: Path::Round(r), turn: None }), true) = (&o.group.cut, o.step.1)
        && o.reach.iter().flatten().all(|x| r.holds(*x))
    {
        o.group.cut = None
    }
    if !o.hard {
        o.group.cut = None
    }
    if o.group.parts.is_empty() {
        return;
    }
    if o.step.1 && o.group.cut.is_none() {
        up.group.parts.append(&mut o.group.parts);
        up.reach.append(&mut o.reach);
        return;
    }
    let shown = match (&o.group.cut, all) {
        (Some(Cut { path: Path::Round(r), turn }), Some(a)) => Some(meet(a, turn.map_or(r.rect, |t| turned(r.rect, &t)))),
        (_, a) => a,
    };
    o.group.reach = all.unwrap_or_default();
    up.group.parts.push(Part::Group(o.group));
    up.reach.push(shown)
}

/// Whether PowerPoint has a fill like it: a colour, a line of colours, or a picture seen once.
fn stands(f: &Fill) -> bool {
    match &f.paint {
        Paint::Color(_) => true,
        // It reads a hundred colours.
        Paint::Linear { stops, .. } => stops.len() <= 98 && f.again == [false; 2] && (0..4).all(|i| (f.tile[i] - f.inside.rect[i]).abs() < 0.6),
        Paint::Radial { .. } => false,
        Paint::Image(_) => f.again == [false; 2] && (f.inside.is_square() || covers(f.tile, f.inside.rect)),
    }
}
fn covers(a: Rect, b: Rect) -> bool {
    a[0] <= b[0] + 0.6 && a[1] <= b[1] + 0.6 && a[0] + a[2] >= b[0] + b[2] - 0.6 && a[1] + a[3] >= b[1] + b[3] - 0.6
}
/// What shows of a part in a box, when that is a part of the same kind.
fn trimmed(p: Part, r: &Round) -> Result<Part, Part> {
    // One corner of the two is the other's, or both are square.
    let both = |a: &Round| if a.is_square() && r.is_square() { Some(Round { rect: meet(a.rect, r.rect), ..Round::default() }) } else if a.holds(r.rect) { Some(*r) } else { None };
    match p {
        Part::Photo(mut p) if p.turn.is_none() => match both(&p.inside) {
            Some(i) => {
                p.inside = i;
                Ok(Part::Photo(p))
            }
            None => Err(Part::Photo(p)),
        },
        Part::Shape(mut s) if s.turn.is_none() && s.inner.is_empty() && s.outline.is_none() && s.border.iter().all(|e| e.width <= 0.0) && s.fills.iter().all(|f| matches!(f.paint, Paint::Color(_)) && f.inside == s.round) => match both(&s.round) {
            Some(i) if s.shadows.is_empty() || i == *r => {
                s.shadows.clear();
                s.round = i;
                s.fills.iter_mut().for_each(|f| (f.inside, f.tile) = (i, i.rect));
                Ok(Part::Shape(s))
            }
            _ => Err(Part::Shape(s)),
        },
        p => Err(p),
    }
}
/// What shows of a picture in a box.
fn crop(s: &Shot, r: &Round) -> Option<Shot> {
    let (w, h) = (s.picture.w as usize, s.picture.h as usize);
    let z = s.picture.w as f32 / s.rect[2];
    let inside = coverage(&r.path(), s.rect, z, w, h);
    let mut b = Bitmap { w: s.picture.w, h: s.picture.h, pixels: s.picture.pixels.clone() };
    for (p, a) in b.pixels.as_chunks_mut::<4>().0.iter_mut().zip(inside) {
        p.iter_mut().for_each(|v| *v = (f32::from(*v) * a).round() as u8)
    }
    let e = b.inked()?;
    Some(Shot { rect: [s.rect[0] + e[0] as f32 / z, s.rect[1] + e[1] as f32 / z, (e[2] - e[0]) as f32 / z, (e[3] - e[1]) as f32 / z], picture: b.cut(e) })
}
/// The way back.
fn back(t: &Turn) -> Turn {
    let d = t[0] * t[3] - t[1] * t[2];
    let [a, b, c, e] = [t[3] / d, -t[1] / d, -t[2] / d, t[0] / d];
    [a, b, c, e, -(a * t[4] + c * t[5]), -(b * t[4] + e * t[5])]
}

impl Group {
    /// Whether it changes nothing of what it holds.
    pub fn is_plain(&self) -> bool {
        self.opacity >= 1.0 && self.blend.is_empty() && self.effects.is_empty() && self.cut.is_none()
    }
}
impl Shape {
    fn paints(&self) -> bool {
        !self.fills.is_empty() || !self.shadows.is_empty() || !self.inner.is_empty() || self.outline.is_some() || self.border.iter().any(|e| e.width > 0.0 && e.color.0.a > 0.0)
    }
    /// Whether nothing under it shows through.
    pub fn is_full(&self) -> bool {
        self.fills.iter().any(|f| matches!(&f.paint, Paint::Color(c) if c.a >= 1.0) && f.inside == self.round)
    }
    fn reach(&self) -> Rect {
        let r = self.round.rect;
        let around = self.outline.map_or(r, |(e, by)| grown(r, (by + e.width).max(0.0)));
        self.shadows.iter().fold(around, |a, s| {
            let g = grown(r, s.spread + s.blur * 1.5);
            union(a, [g[0] + s.x, g[1] + s.y, g[2], g[3]])
        })
    }
}
impl Round {
    pub fn is_square(&self) -> bool {
        self.radii.iter().all(|r| r[0] <= 0.0 || r[1] <= 0.0)
    }
    /// The box left inside when each side takes some; negative makes it larger.
    pub fn less(&self, [t, r, b, l]: [f32; 4]) -> Round {
        let [x, y, w, h] = self.rect;
        let (cx, cy) = ([l, r, r, l], [t, t, b, b]);
        // A square corner stays square when the box grows.
        let radii = std::array::from_fn(|i| {
            let [rx, ry] = self.radii[i];
            if rx <= 0.0 || ry <= 0.0 { [0.0; 2] } else { [(rx - cx[i]).max(0.0), (ry - cy[i]).max(0.0)] }
        });
        Round { rect: [x + l, y + t, (w - l - r).max(0.0), (h - t - b).max(0.0)], radii }
    }
    pub fn grown(&self, by: f32) -> Round {
        self.less([-by; 4])
    }
    pub fn moved(&self, x: f32, y: f32) -> Round {
        Round { rect: [self.rect[0] + x, self.rect[1] + y, self.rect[2], self.rect[3]], radii: self.radii }
    }
    fn holds(&self, r: Rect) -> bool {
        let [x, y, w, h] = self.rect;
        let (a, b, c, d) = (r[0] - x, r[1] - y, x + w - r[0] - r[2], y + h - r[1] - r[3]);
        if a < -0.6 || b < -0.6 || c < -0.6 || d < -0.6 {
            return false;
        }
        // Each corner of the box must be inside the curve of that corner.
        [(a, b), (c, b), (c, d), (a, d)].iter().zip(self.radii).all(|((dx, dy), [rx, ry])| {
            let (u, v) = ((rx - dx.max(0.0)) / rx.max(1e-3), (ry - dy.max(0.0)) / ry.max(1e-3));
            u <= 0.0 || v <= 0.0 || u.hypot(v) <= 1.02
        })
    }
    /// Its edge, clockwise, as curves.
    pub fn path(&self) -> Vec<Seg> {
        const K: f32 = 0.552_284_8;
        let [x, y, w, h] = self.rect;
        let (r, b) = (x + w, y + h);
        let [a, c, d, e] = self.radii;
        let mut out = vec![Seg::M(x + a[0], y), Seg::L(r - c[0], y)];
        let mut corner = |has: [f32; 2], p: [f32; 6]| {
            if has[0] > 0.0 && has[1] > 0.0 {
                out.push(Seg::C(p[0], p[1], p[2], p[3], p[4], p[5]))
            }
        };
        let k = |v: f32| v * (1.0 - K);
        corner(c, [r - k(c[0]), y, r, y + k(c[1]), r, y + c[1]]);
        out.push(Seg::L(r, b - d[1]));
        let mut corner = |has: [f32; 2], p: [f32; 6]| {
            if has[0] > 0.0 && has[1] > 0.0 {
                out.push(Seg::C(p[0], p[1], p[2], p[3], p[4], p[5]))
            }
        };
        corner(d, [r, b - k(d[1]), r - k(d[0]), b, r - d[0], b]);
        out.push(Seg::L(x + e[0], b));
        if e[0] > 0.0 && e[1] > 0.0 {
            out.push(Seg::C(x + k(e[0]), b, x, b - k(e[1]), x, b - e[1]))
        }
        out.push(Seg::L(x, y + a[1]));
        if a[0] > 0.0 && a[1] > 0.0 {
            out.push(Seg::C(x, y + k(a[1]), x + k(a[0]), y, x + a[0], y))
        }
        out.push(Seg::Z);
        out
    }
}

/// What draws a border.
pub(crate) enum Stroke {
    /// The same line all around, its middle on this box.
    Around(Round, Edge),
    /// An area to fill, by the even-odd rule, and the wedge it is seen through.
    Area(Vec<Seg>, Rgba, Option<Vec<Seg>>),
    /// A line of dashes along one side.
    Side([f32; 4], Edge),
}
/// The lines around a box. CSS draws them inside its edge.
pub(crate) fn strokes(round: &Round, e: &[Edge; 4]) -> Vec<Stroke> {
    let shows = |e: &Edge| e.width > 0.0 && e.color.0.a > 0.0;
    if !e.iter().any(shows) {
        return vec![];
    }
    // Dashes start again at each square corner.
    if e.iter().all(|x| *x == e[0]) && (e[0].line == Line::Solid || !round.is_square()) {
        return vec![Stroke::Around(round.grown(-e[0].width / 2.0), e[0])];
    }
    let widths = e.map(|e| e.width);
    let [x, y, w, h] = round.rect;
    let [t, r, b, l] = widths;
    let mut out = vec![];
    let solid = |e: &Edge| e.line == Line::Solid;
    let ring = || [round.path(), round.less(widths).path()].concat();
    let shown: Vec<usize> = (0..4).filter(|i| shows(&e[*i])).collect();
    // One colour for all there is: one ring, unless a corner between a side and none has to be cut.
    if shown.iter().all(|i| solid(&e[*i]) && e[*i].color == e[shown[0]].color) && e.iter().all(|e| shows(e) || e.width == 0.0) {
        // Readers of PDF draw a hairline where a ring has no width: a side alone is no ring.
        if round.is_square() && shown.len() < 4 {
            let sides = [[x, y, w, t], [x + w - r, y + t, r, h - t - b], [x, y + h - b, w, b], [x, y + t, l, h - t - b]];
            let path = shown.iter().flat_map(|i| Round { rect: sides[*i], radii: [[0.0; 2]; 4] }.path()).collect();
            return vec![Stroke::Area(path, e[shown[0]].color.0, None)];
        }
        if shown.len() > 1 {
            return vec![Stroke::Area(ring(), e[shown[0]].color.0, None)];
        }
    }
    for i in shown {
        // From the outer corners to the inner ones, and as far beyond as a round corner needs.
        let inner = [[x + l, y + t], [x + w - r, y + t], [x + w - r, y + h - b], [x + l, y + h - b]];
        let outer = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
        let (a, z) = (i, (i + 1) % 4);
        if solid(&e[i]) {
            let far = |k: usize| {
                let d = [inner[k][0] - outer[k][0], inner[k][1] - outer[k][1]];
                let n = (round.radii[k][0].max(round.radii[k][1]) / d[0].hypot(d[1]).max(0.01)).max(1.0);
                [outer[k][0] + d[0] * n, outer[k][1] + d[1] * n]
            };
            let wedge = if round.is_square() { [outer[a], outer[z], inner[z], inner[a]] } else { [outer[a], outer[z], far(z), far(a)] };
            let mut path: Vec<Seg> = wedge.iter().enumerate().map(|(i, p)| if i == 0 { Seg::M(p[0], p[1]) } else { Seg::L(p[0], p[1]) }).collect();
            path.push(Seg::Z);
            if round.is_square() { out.push(Stroke::Area(path, e[i].color.0, None)) } else { out.push(Stroke::Area(ring(), e[i].color.0, Some(path))) }
        } else {
            let m = e[i].width / 2.0;
            let line = [[x, y + m, x + w, y + m], [x + w - m, y, x + w - m, y + h], [x, y + h - m, x + w, y + h - m], [x + m, y, x + m, y + h]][i];
            out.push(Stroke::Side(line, e[i]))
        }
    }
    out
}

fn widths(s: &Said) -> [f32; 4] {
    ["top", "right", "bottom", "left"].map(|side| if matches!(s.get(&format!("border-{side}-style")), "none" | "hidden") { 0.0 } else { s.px(&format!("border-{side}-width")) })
}
fn border(s: &Said) -> Option<[Edge; 4]> {
    let [t, r, b, l] = ["border-top", "border-right", "border-bottom", "border-left"].map(|n| edge(s, n));
    Some([t?, r?, b?, l?])
}
fn edge(s: &Said, name: &str) -> Option<Edge> {
    let width = s.px(&format!("{name}-width"));
    let line = match s.get(&format!("{name}-style")) {
        "none" | "hidden" | "" => return Some(Edge::default()),
        "solid" => Line::Solid,
        "dashed" => Line::Dashed,
        "dotted" => Line::Dotted,
        _ if width == 0.0 => Line::Solid,
        _ => return None,
    };
    Some(Edge { width, color: Rgba0(color(s.get(&format!("{name}-color")))?), line })
}
/// The radii of a box, smaller when they meet.
fn radii(s: &Said, [_, _, w, h]: Rect) -> [[f32; 2]; 4] {
    let mut out = ["top-left", "top-right", "bottom-right", "bottom-left"].map(|c| {
        let v = s.get(match c {
            "top-left" => "border-top-left-radius",
            "top-right" => "border-top-right-radius",
            "bottom-right" => "border-bottom-right-radius",
            _ => "border-bottom-left-radius",
        });
        let mut two = words(v);
        let a = two.next().unwrap_or("0px");
        [len(a, w).unwrap_or(0.0).max(0.0), len(two.next().unwrap_or(a), h).unwrap_or(0.0).max(0.0)]
    });
    let [a, b, c, d] = out;
    let k = [w / (a[0] + b[0]), w / (c[0] + d[0]), h / (a[1] + d[1]), h / (b[1] + c[1])].into_iter().filter(|v| v.is_finite()).fold(1.0, f32::min);
    out.iter_mut().flatten().for_each(|v| *v *= k);
    out
}
/// A shadow as the engine writes it, and whether it is inside: `rgb(0, 0, 0) 0px 1px 2px 0px inset`.
fn shadow(v: &str) -> Option<(Shadow, bool)> {
    let mut s = (Shadow { color: Rgba::BLACK, x: 0.0, y: 0.0, blur: 0.0, spread: 0.0 }, false);
    let mut n = 0;
    for w in words(v) {
        if w == "inset" {
            s.1 = true
        } else if let Some(l) = px(w) {
            *[&mut s.0.x, &mut s.0.y, &mut s.0.blur, &mut s.0.spread].into_iter().nth(n)? = l;
            n += 1
        } else {
            s.0.color = color(w)?
        }
    }
    Some(s)
}

/// What each side has: `1px 2px` is what all four have.
fn four(v: &str) -> Option<[&str; 4]> {
    let w: Vec<&str> = words(v).collect();
    let at = |i: usize| w.get(i).or_else(|| w.get(i.wrapping_sub(2))).or_else(|| w.first()).copied();
    Some([at(0)?, at(1)?, at(2)?, at(3)?])
}
/// `clip-path`, for the shapes files have.
fn basic_shape(v: &str, r: Rect) -> Option<Path> {
    let (name, inside) = call(v)?;
    let (shape, at) = inside.split_once(" at ").or_else(|| inside.strip_prefix("at ").map(|a| ("", a))).unwrap_or((inside, "50% 50%"));
    let oval = |rx: f32, ry: f32, at: [f32; 2]| Path::Round(Round { rect: [r[0] + at[0] - rx, r[1] + at[1] - ry, rx * 2.0, ry * 2.0], radii: [[rx, ry]; 4] });
    match name {
        "circle" => {
            let at = ground::place(at.trim(), [r[2], r[3]])?;
            let shape = shape.trim();
            let sides = [at[0], r[2] - at[0], at[1], r[3] - at[1]].map(f32::abs);
            let d = match shape {
                "" | "closest-side" => sides.into_iter().fold(f32::MAX, f32::min),
                "farthest-side" => sides.into_iter().fold(0.0, f32::max),
                v => len(v, r[2].hypot(r[3]) / std::f32::consts::SQRT_2)?,
            };
            Some(oval(d, d, at))
        }
        "ellipse" => {
            let at = ground::place(at.trim(), [r[2], r[3]])?;
            let two: Vec<&str> = words(shape).collect();
            let (rx, ry) = match two[..] {
                [a, b] => (len(a, r[2])?, len(b, r[3])?),
                [] => (at[0].abs().min((r[2] - at[0]).abs()), at[1].abs().min((r[3] - at[1]).abs())),
                _ => return None,
            };
            Some(oval(rx, ry, at))
        }
        "inset" => {
            let (sides, round) = inside.split_once("round").unwrap_or((inside, "0px"));
            let [t, ri, b, l] = four(sides)?;
            let by = [len(t, r[3])?, len(ri, r[2])?, len(b, r[3])?, len(l, r[2])?];
            let mut out = Round { rect: r, ..Round::default() }.less(by);
            if round.contains('/') {
                return None;
            }
            for (to, v) in out.radii.iter_mut().zip(four(round)?) {
                *to = [len(v, r[2])?, len(v, r[3])?].map(|v| v.min(out.rect[2] / 2.0).min(out.rect[3] / 2.0))
            }
            Some(Path::Round(out))
        }
        "polygon" => {
            let mut even = false;
            let mut out = vec![];
            for p in list(inside) {
                if matches!(p, "evenodd" | "nonzero") {
                    even = p == "evenodd";
                    continue;
                }
                let mut w = words(p);
                let (x, y) = (r[0] + len(w.next()?, r[2])?, r[1] + len(w.next()?, r[3])?);
                out.push(if out.is_empty() { Seg::M(x, y) } else { Seg::L(x, y) })
            }
            out.push(Seg::Z);
            Some(Path::Lines(out, even))
        }
        _ => None,
    }
}

/// The size of a photo as it is shown: a camera held upright says so in the file.
fn photo_size(b: &[u8]) -> Option<(f32, f32)> {
    use image::ImageDecoder;
    let mut d = image::ImageReader::new(std::io::Cursor::new(b)).with_guessed_format().ok()?.into_decoder().ok()?;
    let (w, h) = d.dimensions();
    use image::metadata::Orientation::*;
    let lying = matches!(d.orientation(), Ok(Rotate90 | Rotate270 | Rotate90FlipH | Rotate270FlipH));
    Some(if lying { (h as f32, w as f32) } else { (w as f32, h as f32) })
}
/// The size an SVG file gives itself.
fn svg_size(b: &[u8]) -> Option<(f32, f32)> {
    let s = String::from_utf8_lossy(b);
    let tag = s.split_once("<svg")?.1.split_once('>')?.0;
    let attr = |n: &str| {
        let after = tag.split_once(&format!(" {n}=")).or_else(|| tag.split_once(&format!("\n{n}=")))?.1;
        after[1..].split(after.chars().next()?).next()
    };
    let size = |n: &str| attr(n).and_then(px);
    let seen: Vec<f32> = attr("viewBox").map(|v| v.split([' ', ',']).filter_map(|n| n.parse().ok()).collect()).unwrap_or_default();
    let ratio = (seen.len() == 4 && seen[2] > 0.0 && seen[3] > 0.0).then(|| seen[3] / seen[2]);
    Some(match (size("width"), size("height"), ratio) {
        (Some(w), Some(h), _) => (w, h),
        (Some(w), None, r) => (w, w * r.unwrap_or(1.0)),
        (None, Some(h), r) => (h / r.unwrap_or(1.0), h),
        (None, None, Some(r)) => (300.0, 300.0 * r),
        _ => (300.0, 150.0),
    })
}

fn is_right_to_left(c: char) -> bool {
    matches!(u32::from(c), 0x590..=0x8FF | 0xFB1D..=0xFDFF | 0xFE70..=0xFEFF | 0x10800..=0x10FFF | 0x1E800..=0x1EFFF)
}

pub(crate) fn map_seg(s: &Seg, f: &dyn Fn(f32, f32) -> (f32, f32)) -> Seg {
    match *s {
        Seg::M(x, y) => {
            let p = f(x, y);
            Seg::M(p.0, p.1)
        }
        Seg::L(x, y) => {
            let p = f(x, y);
            Seg::L(p.0, p.1)
        }
        Seg::Q(a, b, x, y) => {
            let (c, p) = (f(a, b), f(x, y));
            Seg::Q(c.0, c.1, p.0, p.1)
        }
        Seg::C(a, b, c, d, x, y) => {
            let (m, n, p) = (f(a, b), f(c, d), f(x, y));
            Seg::C(m.0, m.1, n.0, n.1, p.0, p.1)
        }
        Seg::K(a, b, w, x, y) => {
            let (c, p) = (f(a, b), f(x, y));
            Seg::K(c.0, c.1, w, p.0, p.1)
        }
        Seg::Z => Seg::Z,
    }
}
/// The same outline without pieces of ellipses, which few formats know: curves in their place.
pub(crate) fn plain(all: &[Seg]) -> Cow<'_, [Seg]> {
    if !all.iter().any(|s| matches!(s, Seg::K(..))) {
        return Cow::Borrowed(all);
    }
    let at = |x: f32, y: f32| pt(x, y);
    let (mut from, mut start) = (at(0.0, 0.0), at(0.0, 0.0));
    let mut out = vec![];
    for s in all {
        match *s {
            Seg::K(a, b, w, x, y) => {
                for c in kalka_vector::Seg::bow(from, at(a, b), w.into(), at(x, y)) {
                    let [b, c, d] = [c.b, c.c, c.d].map(|p| (p.x as f32, p.y as f32));
                    out.push(Seg::C(b.0, b.1, c.0, c.1, d.0, d.1))
                }
            }
            s => out.push(s),
        }
        from = match *s {
            Seg::M(x, y) => {
                start = at(x, y);
                start
            }
            Seg::L(x, y) | Seg::Q(_, _, x, y) | Seg::C(.., x, y) | Seg::K(.., x, y) => at(x, y),
            Seg::Z => start,
        }
    }
    Cow::Owned(out)
}
pub(crate) fn square([x, y, w, h]: Rect) -> Vec<Seg> {
    vec![Seg::M(x, y), Seg::L(x + w, y), Seg::L(x + w, y + h), Seg::L(x, y + h), Seg::Z]
}
pub(crate) fn grown(r: Rect, by: f32) -> Rect {
    [r[0] - by, r[1] - by, (r[2] + by * 2.0).max(0.0), (r[3] + by * 2.0).max(0.0)]
}
pub(crate) fn union(a: Rect, b: Rect) -> Rect {
    let (x, y) = (a[0].min(b[0]), a[1].min(b[1]));
    [x, y, (a[0] + a[2]).max(b[0] + b[2]) - x, (a[1] + a[3]).max(b[1] + b[3]) - y]
}
fn touches(a: Rect, b: Rect) -> bool {
    let m = meet(a, b);
    m[2] > 0.0 && m[3] > 0.0
}
fn meet(a: Rect, b: Rect) -> Rect {
    let (x, y) = (a[0].max(b[0]), a[1].max(b[1]));
    [x, y, ((a[0] + a[2]).min(b[0] + b[2]) - x).max(0.0), ((a[1] + a[3]).min(b[1] + b[3]) - y).max(0.0)]
}
fn mapped(r: Rect, m: &[f32; 9]) -> Rect {
    turned(r, &[m[0], m[3], m[1], m[4], m[2], m[5]])
}
/// The box around a box that was turned.
pub(crate) fn turned([x, y, w, h]: Rect, t: &Turn) -> Rect {
    let all = [(x, y), (x + w, y), (x, y + h), (x + w, y + h)].map(|(x, y)| [t[0] * x + t[2] * y + t[4], t[1] * x + t[3] * y + t[5], 0.0, 0.0]);
    all.into_iter().reduce(union).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pieces_of_ellipses_become_curves() {
        let w = std::f32::consts::FRAC_1_SQRT_2;
        let all = [Seg::M(10.0, 0.0), Seg::K(10.0, 10.0, w, 0.0, 10.0), Seg::L(0.0, 0.0), Seg::Z, Seg::K(10.0, 10.0, w, 0.0, 10.0)];
        let v = plain(&all);
        let [_, Seg::C(a, b, c, d, x, y), _, _, Seg::C(e, ..)] = v[..] else { panic!("{v:?}") };
        for (is, wanted) in [(a, 10.0), (b, 5.523), (c, 5.523), (d, 10.0), (x, 0.0), (y, 10.0), (e, 10.0)] {
            assert!((is - wanted).abs() < 0.01, "{is} {wanted}")
        }
        assert!(matches!(plain(&all[..1]), Cow::Borrowed(_)));
    }
}
