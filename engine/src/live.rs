//! Open page: it is read, drawn piece by piece, and modified.
//!
//! An `Engine` lives on one thread with its pages. The font bytes are
//! shared between all threads. The thread must have a large stack (`STACK`).
use crate::photos::Data;
use crate::boxes::{B, Builder, Carry};
use crate::cascade::Cascade;
use crate::dom::{Dom, Kind as NK, Ns};
use crate::fonts::{Fonts, SFont, Store};
use crate::geom::*;
use crate::html::{parse_html, parse_xml};
use crate::layout::{Ax, Frag, FK, Kept, L};
use crate::svg::Laid;
use crate::read::{self, GlyphShape, TextRun, TextLine};
use crate::style::{BStyle, Disp, FloatK, Img, Pos, Size, Style, TAlign, WsCollapse, LP};
use crate::paint::{Before, Kind, Look, Painter, Placed, Probe, Rec, Solo, Hole, Written};
use crate::raster::{Clip, Layer};
use crate::res::Res;
use crate::text::Glyphs;
use crate::hash::HashMap;
use std::cell::RefCell;
use std::rc::Rc;

pub type Node = usize;
/// Recommended stack for the thread that holds an `Engine`: deeply nested pages need a lot of it.
pub const STACK: usize = 256 << 20;

struct Kit {
    store: Rc<Store>,
    glyphs: Glyphs,
    res: Res,
}
/// Elements drawn as a whole, even in a line.
const DRAWN: [&str; 14] = ["img", "svg", "video", "canvas", "iframe", "object", "embed", "audio", "input", "select", "textarea", "button", "progress", "meter"];
/// What the pages of one thread share: open fonts, decoded images, drawn letters.
#[derive(Clone)]
pub struct Engine(Rc<Kit>);
impl Engine {
    /// `load` gives the content of an address, or nothing. The engine reads neither the disk nor the network
    /// for an address written in a document.
    pub fn new(load: impl Fn(&str) -> Option<Vec<u8>> + 'static) -> Engine {
        Engine::with(move |u| load(u).map(Data::from))
    }
    /// Like `new`, with contents that are shared or left on disk (see `Data`).
    pub fn with(load: impl Fn(&str) -> Option<Data> + 'static) -> Engine {
        Engine(Rc::new(Kit { store: Rc::default(), glyphs: Glyphs::default(), res: Res::new(Box::new(load)) }))
    }
    /// A content that arrived later. Pages waiting for it take it at their next `update`.
    pub fn provide(&self, url: &str, data: impl Into<Data>) {
        self.0.res.give(url, data.into())
    }
    /// Forgets the images and fonts that no page uses any more.
    pub fn sweep(&self) {
        // Open fonts hold their bytes: they go away before them
        self.0.store.sweep();
        self.0.res.sweep()
    }
}

/// A piece of an element, in painting order.
#[derive(Clone, Debug)]
pub struct Piece {
    pub node: Node,
    pub kind: Kind,
    /// x, y, width, height before transforms, in CSS pixels
    pub rect: [f32; 4],
    /// Matrix to the page, by rows
    pub matrix: [f32; 9],
    /// Area of the page where it stays visible, clips included
    pub clip: [f32; 4],
}

/// Everything that can be recomputed. The fields are dropped in order: each one borrows from the following ones.
struct View {
    painter: Painter<'static>,
    frag: Rc<Frag>,
    carry: Option<Carry>,
    _root: B,
    _l: Rc<L<'static>>,
    _c: Rc<Cascade<'static>>,
    _fonts: Rc<Fonts>,
    _kit: Rc<Kit>,
    _dom: Rc<Dom>,
}
/// Extends a borrow of the content of an `Rc`.
///
/// # Safety
/// The caller keeps the `Rc` at least as long as the borrow and does not modify it in the meantime.
unsafe fn long<T>(r: &Rc<T>) -> &'static T {
    unsafe { &*Rc::as_ptr(r) }
}
/// What one version of the page leaves to the next.
struct Past {
    c: Cascade<'static>,
    kept: Kept,
    boxes: Carry,
    dirty: Vec<bool>,
    fonts: Rc<Fonts>,
}
impl View {
    /// `keep`: keep enough to quickly redo a small part.
    fn new(dom: &Rc<Dom>, kit: &Rc<Kit>, url: &str, w: f32, h: f32, keep: bool, past: Option<Past>) -> Option<View> {
        let k = unsafe { long(kit) };
        let (fonts, mut c, kept, boxes, dirty) = match past {
            Some(p) => (p.fonts, p.c, p.kept, p.boxes, p.dirty),
            None => {
                let fonts = Rc::new(Fonts::new(kit.store.clone()));
                // Safety: `View` keeps each `Rc`, declared after those that borrow it
                let mut c = Cascade::new(unsafe { long(dom) }, unsafe { long(&fonts) }, &k.res, url, w, h);
                crate::page::build(&mut c, &k.res, 0)?;
                (fonts, c, Kept::default(), Carry::default(), vec![true; dom.nodes.len()])
            }
        };
        if !keep {
            c.forget()
        }
        let c = Rc::new(c);
        let rc = unsafe { long(&c) };
        let mut l = L::new(rc, w, h);
        l.res = Some(&k.res);
        let l = Rc::new(l);
        let rl = unsafe { long(&l) };
        let mut b = Builder::new(rc, &k.res, 0);
        if keep {
            b.resume(boxes, dirty)
        }
        let root = b.build()?;
        let carry = keep.then(|| b.carry());
        if keep {
            l.resume(kept, &root)
        }
        let (_, _, frag) = crate::page::root_frag(rl, &root);
        if !keep {
            l.forget(&root)
        }
        let painter = Painter::new(rl, &k.res, &k.glyphs, &root, 0);
        Some(View { painter, frag, carry, _root: root, _l: l, _c: c, _fonts: fonts, _kit: kit.clone(), _dom: dom.clone() })
    }
    /// Takes the page apart, keeping what serves the next one, and its fragments: their addresses thus stay theirs alone.
    fn past(self) -> Option<(Past, Rc<Frag>)> {
        let View { painter, frag, carry, _root, _l, _c, _fonts, .. } = self;
        drop(painter);
        let kept = _l.kept();
        drop(_l);
        Some((Past { c: Rc::try_unwrap(_c).ok()?, kept, boxes: carry?, dirty: vec![], fonts: _fonts }, frag))
    }
    /// Place of the root, when the page background has images.
    fn sheet(&self) -> Option<[f32; 4]> {
        let k = self.frag.kids.first()?;
        self.painter.canvas_images().then_some([k.x, k.y, k.f.w, k.f.h])
    }
    /// Dry run: painting order, places and extents.
    fn probe(&mut self, looks: bool, before: Option<Before>, spare: Option<Before>) -> Probe {
        let mut b = Probe::new(looks);
        if let Some(o) = spare {
            b.reuse(o)
        }
        if let Some(o) = &before {
            b.reserve(o)
        }
        b.before = before;
        self.painter.probe = Some(b);
        let all = 1 << 28;
        let clip = Clip { r: [-all, -all, all, all], m: None };
        let mut none = Layer::new([0; 4]);
        self.painter.reset();
        self.painter.page(&mut none, &self.frag, 0.0, 0.0, &H::ID, &clip);
        self.painter.probe.take().unwrap()
    }
}

/// Changes made since the last `update`.
#[derive(Default)]
struct Edits {
    any: bool,
    /// Redo everything
    all: bool,
    /// Repaint the whole page
    whole: bool,
    /// Elements whose rules must be reviewed, with their descendants, then without them
    deep: Vec<Node>,
    own: Vec<Node>,
    moved: Vec<Node>,
    /// Nodes whose box must be redone
    boxes: Vec<Node>,
    /// Nodes to repaint in full, where they were and where they are
    seen: Vec<Node>,
}

pub struct Page {
    view: Option<View>,
    placed: Vec<Placed>,
    parts: RefCell<Option<Vec<Rc<Frag>>>>,
    texts: Vec<Written>,
    /// Fonts given by `text_runs`
    given_fonts: RefCell<Vec<Rc<SFont>>>,
    holes: Vec<Hole>,
    ink: Option<Rect>,
    reach: (f32, f32),
    dom: Rc<Dom>,
    kit: Rc<Kit>,
    url: String,
    size: (f32, f32),
    missing: Vec<String>,
    ground: [u8; 4],
    edits: Edits,
    looks: Vec<Look>,
    looks_before: Vec<Look>,
    /// Previous lists, to reuse their space at the next change
    spare: Option<Before>,
    /// Records of the last run, and what was reused from it. The page background does not count:
    /// `html` and `body` are redone at each change.
    recs: Vec<Rec>,
    same: Vec<(u32, u32, u32)>,
    /// A positioned element is painted in a context that is not its containing block, before then now
    fled: (bool, bool),
    keep: bool,
    /// Always redo the whole page
    tangled: bool,
    given: u64,
}
impl Page {
    /// Opens an HTML document (or XML if it starts with `<?xml` or if the address says so).
    pub fn open(e: &Engine, html: &str, base: &str, w: f32, h: f32) -> Page {
        let p = base.split(['?', '#']).next().unwrap_or("");
        let xml = html.trim_start().starts_with("<?xml") || [".xhtml", ".xht", ".xml", ".svg"].iter().any(|x| p.ends_with(x));
        Page::of(e, if xml { parse_xml(html) } else { parse_html(html) }, base, w, h)
    }
    fn of(e: &Engine, dom: Dom, base: &str, w: f32, h: f32) -> Page {
        let mut p = Page { view: None, placed: vec![], parts: RefCell::default(), texts: vec![], given_fonts: RefCell::default(), holes: vec![], ink: None, reach: (0.0, 0.0), dom: Rc::new(dom), kit: e.0.clone(), url: base.into(), size: (w, h), missing: vec![], ground: [0; 4], edits: Edits::default(), looks: vec![], looks_before: vec![], spare: None, recs: vec![], same: vec![], fled: (false, false), keep: false, tangled: false, given: 0 };
        p.rebuild();
        p
    }
    /// The same page, read again from scratch.
    #[doc(hidden)]
    pub fn fresh(&self) -> Page {
        let mut p = Page::of(&Engine(self.kit.clone()), (*self.dom).clone(), &self.url, self.size.0, self.size.1);
        p.ground = self.ground;
        p
    }
    fn rebuild(&mut self) {
        self.parts.take();
        self.spare = None;
        self.view = None;
        self.kit.res.missing.borrow_mut().clear();
        self.view = View::new(&self.dom, &self.kit, &self.url, self.size.0, self.size.1, self.keep, None);
        // An anchor or a container size links distant elements
        self.tangled = self.view.as_ref().is_some_and(|v| v._c.style_queries || v._c.styles.iter().flatten().any(|s| !s.anchor_name.is_empty()));
        self.measure(None);
        self.missing = std::mem::take(&mut *self.kit.res.missing.borrow_mut())
    }
    fn measure(&mut self, before: Option<Before>) {
        self.given = self.kit.res.version.get();
        self.edits = Edits::default();
        (self.placed, self.texts, self.ink, self.looks) = match &mut self.view {
            Some(v) => {
                let mut p = v.probe(self.keep, before, self.spare.take());
                let l = p.looks();
                self.reach = p.reach.get();
                self.fled = (self.fled.1, v.painter.fled.get());
                self.recs = if v.painter.fled.get() { vec![] } else { p.recs.take() };
                self.same = p.same.take();
                if let Some(mut b) = p.before.take() {
                    self.looks_before = std::mem::take(&mut b.looks);
                    b.texts.clear();
                    self.spare = Some(b)
                }
                (p.placed.into_inner(), p.texts.into_inner(), p.ink.get(), l)
            }
            None => {
                self.recs = vec![];
                self.reach = (0.0, 0.0);
                (vec![], vec![], None, vec![])
            }
        };
        if let Some(v) = &mut self.view {
            self.holes = v.painter.find_holes(&self.placed);
            v.painter.holes = self.holes.iter().map(|h| h.node).collect()
        }
    }
    /// Prepares the page for frequent edits: the first edit is then as fast as the next ones.
    /// `false` gives back the memory this takes.
    pub fn keep(&mut self, on: bool) {
        if on != self.keep {
            self.keep = on;
            let e = std::mem::take(&mut self.edits);
            self.rebuild();
            self.edits = Edits { any: e.any, all: e.any, ..Edits::default() }
        }
    }
    /// Applies the edits and the resources that arrived. Returns the areas of the page to repaint (x, y, width, height).
    /// Until then, `paint`, `boxes` and `hit` show the previous page.
    pub fn update(&mut self) -> Vec<[f32; 4]> {
        let late = self.given != self.kit.res.version.get() && self.missing.iter().any(|u| self.kit.res.has(u));
        if !self.edits.any && !late {
            return vec![];
        }
        let before = self.extent();
        let open: Vec<(Node, [f32; 4])> = self.holes.iter().map(|h| (h.node, h.seen())).collect();
        if late || self.edits.all || !self.keep || self.tangled || !self.partly() {
            self.keep = true;
            self.rebuild();
            return vec![before.union(&self.extent()).arr()];
        }
        let mut z = self.zones(before);
        // A hole that opens or closes because of a parent
        z.extend(open.iter().filter(|o| self.holes.iter().all(|h| h.node != o.0)).map(|o| o.1));
        z.extend(self.holes.iter().filter(|h| open.iter().all(|o| h.node != o.0)).map(|h| h.seen()));
        z
    }
    /// Everything the page may have painted, window included.
    fn extent(&self) -> Rect {
        let (w, h) = self.content_size();
        let r = Rect::new(0.0, 0.0, self.size.0.max(w), self.size.1.max(h));
        self.ink.map_or(r, |i| r.union(&i))
    }
    /// Redoes only what changed. False if the page must be redone in full.
    fn partly(&mut self) -> bool {
        self.parts.take();
        let Some(v) = self.view.take_if(|v| !v._c.marked) else { return false };
        let n = self.dom.nodes.len();
        let root = self.dom.root();
        let (masks, sheet) = (v.painter.masks.clone(), v.sheet());
        let Some((mut p, old)) = v.past() else { return false };
        // Many versions later, the box numbers have spread out: we start afresh
        if p.boxes.next > n * 8 + 4096 || self.edits.deep.iter().chain(&self.edits.own).any(|x| Some(*x) == root && self.edits.own.contains(x)) {
            return false;
        }
        let Some(mut changed) = p.c.revise(unsafe { long(&self.dom) }, &self.edits.deep, &self.edits.own, &self.edits.moved) else { return false };
        if p.c.marked {
            return false;
        }
        if changed.iter().any(|&n| p.c.styles[n].as_ref().is_some_and(|s| !s.anchor_name.is_empty())) {
            return false;
        }
        let dirty = |l: &[Node]| {
            let mut d = vec![false; n];
            for &x in l {
                for u in self.dom.ups(x) {
                    if std::mem::replace(&mut d[u], true) {
                        break;
                    }
                }
            }
            d
        };
        p.dirty = dirty(&[&changed[..], &self.edits.boxes].concat());
        self.kit.res.missing.borrow_mut().clear();
        let next = |p| View::new(&self.dom, &self.kit, &self.url, self.size.0, self.size.1, true, Some(p));
        self.view = next(p);
        // A container changed size: its rules and its units too
        let mut old = vec![old];
        for _ in 0..4 {
            let Some(v) = self.view.take_if(|v| v._c.has_container && crate::page::containers(&v.frag) != v._c.containers) else { break };
            let now = crate::page::containers(&v.frag);
            let Some((mut p, f)) = v.past() else { return false };
            old.push(f);
            let more = p.c.resized(now).unwrap_or_default();
            if more.iter().any(|x| Some(*x) == root) {
                return false;
            }
            p.dirty = dirty(&more);
            changed.extend(more);
            self.view = next(p)
        }
        let e = std::mem::take(&mut self.edits);
        let take = |r: &mut Vec<Rec>| std::mem::take(r);
        let (looks, mut recs) = (std::mem::take(&mut self.looks), take(&mut self.recs));
        if self.view.as_ref().is_none_or(|v| v.painter.masks != masks) {
            // A layer mask appeared, went away or covers others: the painting order is no longer the same
            recs.clear()
        }
        self.looks_before = looks;
        if !recs.is_empty() {
            let b = Before { placed: std::mem::take(&mut self.placed), texts: std::mem::take(&mut self.texts), looks: std::mem::take(&mut self.looks_before), recs };
            self.measure(Some(b))
        } else {
            self.measure(None)
        }
        drop(old);
        for m in self.kit.res.missing.borrow_mut().drain(..) {
            if !self.missing.contains(&m) {
                self.missing.push(m)
            }
        }
        let body = root.and_then(|r| self.dom.nodes[r].children.iter().copied().find(|&c| self.dom.is_html(c, "body")));
        // A background image of the page is aligned on the root: if it changes size, everything moves
        let whole = e.whole || self.view.as_ref().is_some_and(|v| v.sheet() != sheet);
        self.edits = Edits { whole: whole || changed.iter().any(|n| Some(*n) == body || Some(*n) == root), seen: e.seen, ..Edits::default() };
        true
    }
    /// Areas where the look differs between two versions.
    fn zones(&mut self, before: Rect) -> Vec<[f32; 4]> {
        let e = std::mem::take(&mut self.edits);
        let old = std::mem::take(&mut self.looks_before);
        let z = self.differences(e, before, &old);
        if let Some(s) = &mut self.spare {
            s.looks = old
        }
        z
    }
    fn differences(&mut self, e: Edits, before: Rect, old: &[Look]) -> Vec<[f32; 4]> {
        let all = before.union(&self.extent());
        if e.whole {
            return vec![all.arr()];
        }
        let mut z = Zones(vec![]);
        // The slices reused as they are have not changed
        let rest = |n: usize, mut v: Vec<(u32, u32)>| {
            v.sort_unstable();
            let mut o = vec![];
            let mut a = 0;
            for (b, e) in v {
                if b as usize > a {
                    o.push(a..b as usize)
                }
                a = a.max(e as usize)
            }
            o.push(a.min(n)..n);
            o
        };
        let same = if e.seen.is_empty() { std::mem::take(&mut self.same) } else { vec![] };
        let was: Vec<&Look> = rest(old.len(), same.iter().map(|s| (s.0, s.1)).collect()).into_iter().flat_map(|r| &old[r]).collect();
        let now: Vec<&Look> = rest(self.looks.len(), same.iter().map(|s| (s.2, s.2 + s.1 - s.0)).collect()).into_iter().flat_map(|r| &self.looks[r]).collect();
        let mut count: HashMap<u64, i32> = HashMap::default();
        for l in &was {
            *count.entry(l.sig).or_default() += 1
        }
        for l in &now {
            *count.entry(l.sig).or_default() -= 1
        }
        let mut sizes: HashMap<(Node, u64), Rect> = HashMap::default();
        // Becoming positioned, or ceasing to be, changes the painting order of the whole content
        let mut placed: HashMap<Node, (bool, Rect)> = HashMap::default();
        for l in was.iter().filter(|l| count[&l.sig] != 0) {
            placed.insert(l.node, (l.placed, l.all));
        }
        for l in now.iter().filter(|l| count[&l.sig] != 0) {
            if let Some((_, r)) = placed.get(&l.node).filter(|o| o.0 != l.placed) {
                z.add(r.union(&l.all))
            }
        }
        let seen: std::collections::HashSet<Node> = e.seen.iter().copied().collect();
        for (new, l) in was.iter().map(|l| (false, *l)).chain(now.iter().map(|l| (true, *l))) {
            if seen.contains(&l.node) {
                z.add(l.all);
                continue;
            }
            if count[&l.sig] == 0 {
                continue;
            }
            // An effect also touches the positioned elements painted with it, wherever they are
            if l.deep > 0 && (self.fled.0 || self.fled.1) {
                return vec![all.arr()];
            }
            // Neither background nor stroke: nothing is seen
            if l.deep == 0 && l.skin.is_some_and(|s| !s.1) {
                continue;
            }
            match l.skin {
                Some((s, _)) if l.deep == 0 => {
                    if !new {
                        sizes.insert((l.node, s), l.own);
                    } else if let Some(o) = sizes.remove(&(l.node, s)) {
                        // A plain background that grows: only the difference is seen
                        for r in differ(&o, &l.own) {
                            z.add(r)
                        }
                    } else {
                        z.add(l.own)
                    }
                }
                _ => z.add(if l.deep > 0 { l.all } else { l.own }),
            }
        }
        for r in sizes.into_values() {
            z.add(r)
        }
        // A blur or a backdrop read back spreads what changes under it
        for _ in 0..4 {
            let mut more = false;
            for l in old.iter().chain(&self.looks).filter(|l| l.deep & 2 != 0) {
                if z.0.iter().any(|r| r.meets(&l.all)) && !z.0.iter().any(|r| r.has(&l.all)) {
                    z.add(l.all);
                    more = true
                }
            }
            if !more {
                break;
            }
        }
        z.0.iter().map(|r| r.inter(&all).arr()).filter(|r| r[2] > 0.0 && r[3] > 0.0).collect()
    }
    pub fn resize(&mut self, w: f32, h: f32) {
        if (w, h) != self.size {
            self.size = (w, h);
            self.rebuild()
        }
    }
    /// Addresses the document asks for that the caller did not provide.
    pub fn missing(&self) -> &[String] {
        &self.missing
    }

    // ------------------------------------------------------------ reading
    pub fn root(&self) -> Option<Node> {
        self.dom.root()
    }
    pub fn children(&self, n: Node) -> &[Node] {
        &self.dom.nodes[n].children
    }
    pub fn parent(&self, n: Node) -> Option<Node> {
        self.dom.parent(n)
    }
    /// Name of the element, empty for a text.
    pub fn name(&self, n: Node) -> &str {
        self.dom.name(n)
    }
    pub fn attr(&self, n: Node, name: &str) -> Option<&str> {
        self.dom.attr(n, name)
    }
    pub fn text(&self, n: Node) -> String {
        self.dom.text_of(n)
    }
    /// First element that matches the selector, then all of them.
    pub fn query(&self, css: &str) -> Option<Node> {
        self.query_all(css).into_iter().next()
    }
    pub fn query_all(&self, css: &str) -> Vec<Node> {
        self.view.as_ref().map(|v| v._c.query(css)).unwrap_or_default()
    }
    /// All visible elements and texts, in painting order.
    pub fn boxes(&self) -> impl ExactSizeIterator<Item = Piece> + '_ {
        self.placed.iter().map(|p| Piece { node: p.node, kind: p.kind, rect: p.rect.arr(), matrix: p.m.0, clip: p.clip.arr() })
    }
    /// Extent of everything that is drawn, shadows included: x, y, width, height.
    /// The page background, which covers everything, does not count.
    pub fn ink(&self) -> [f32; 4] {
        self.ink.unwrap_or(Rect::new(0.0, 0.0, 0.0, 0.0)).arr()
    }
    /// The painter of a single element, with what it contains.
    fn solo(&self, n: Node, clip: Clip) -> Option<(&View, Painter<'_>)> {
        let v = self.view.as_ref()?;
        let mut nodes = std::collections::HashSet::new();
        self.dom.walk_tree(n, &mut |x| {
            nodes.insert(x);
        });
        let mut p = Painter::new(&v._l, &v._kit.res, &v._kit.glyphs, &v._root, 0);
        p.solo = Some(Solo { top: n, nodes, clip });
        Some((v, p))
    }
    /// Painted extent of a single element with its content, without the clips or effects of its parents.
    /// An element that draws nothing gives a zero width and height.
    pub fn ink_of(&self, n: Node) -> [f32; 4] {
        let all = 1 << 28;
        let clip = Clip { r: [-all, -all, all, all], m: None };
        let Some((v, mut p)) = self.solo(n, clip.clone()) else { return [0.0; 4] };
        let mut b = Probe::new(false);
        b.still = true;
        p.probe = Some(b);
        p.page(&mut Layer::new([0; 4]), &v.frag, 0.0, 0.0, &H::ID, &clip);
        p.probe.take().and_then(|b| b.ink.get()).unwrap_or(Rect::new(0.0, 0.0, 0.0, 0.0)).arr()
    }
    /// Paints a single element with its content, at its place in the page: without the rest of the page, or the clips,
    /// opacity, filters and masks of its parents. Their transforms stay. Same measures as `paint`.
    #[allow(clippy::too_many_arguments)]
    pub fn paint_node(&self, n: Node, x: i32, y: i32, w: u32, h: u32, scale: f32, px: &mut [u8]) {
        let r = [x, y, x + w as i32, y + h as i32];
        let clip = Clip { r, m: None };
        let Some((v, p)) = self.solo(n, clip.clone()) else { return px.fill(0) };
        let mut l = Layer::new(r);
        p.page(&mut l, &v.frag, 0.0, 0.0, &H::sc(scale, scale), &clip);
        let k = l.px.len().min(px.len());
        px[..k].copy_from_slice(&l.px[..k])
    }
    /// The fragments of the pieces of `boxes()`, looked up at the first request.
    fn part(&self, i: usize) -> Option<Rc<Frag>> {
        let mut parts = self.parts.borrow_mut();
        if parts.is_none() {
            let v = self.view.as_ref()?;
            let mut p = Painter::new(&v._l, &v._kit.res, &v._kit.glyphs, &v._root, 0);
            let mut b = Probe::new(false);
            b.still = true;
            b.parts = Some(RefCell::default());
            p.probe = Some(b);
            let all = 1 << 28;
            p.page(&mut Layer::new([0; 4]), &v.frag, 0.0, 0.0, &H::ID, &Clip { r: [-all, -all, all, all], m: None });
            *parts = p.probe.take()?.parts.map(|p| p.into_inner())
        }
        parts.as_ref()?.get(i).cloned()
    }
    /// Computed values of piece `i` of `boxes()`, pseudo-elements included. For a text: those of its line.
    pub fn box_styles(&self, i: usize, names: &[&str]) -> Vec<Option<String>> {
        let Some(f) = self.part(i) else { return vec![None; names.len()] };
        names.iter().map(|x| read::value(&f.st, Some(&f), x)).collect()
    }
    /// Paints piece `i` of `boxes()` alone: shadows, background, border, outline, image or SVG. Without its text, its children,
    /// or any opacity, filter, clip or mask. Same measures as `paint`, transforms included.
    #[allow(clippy::too_many_arguments)]
    pub fn paint_box(&self, i: usize, x: i32, y: i32, w: u32, h: u32, scale: f32, px: &mut [u8]) {
        px.fill(0);
        let (Some(v), Some(f), Some(p)) = (self.view.as_ref(), self.part(i), self.placed.get(i)) else { return };
        let r = [x, y, x + w as i32, y + h as i32];
        let mut l = Layer::new(r);
        let q = Painter::new(&v._l, &v._kit.res, &v._kit.glyphs, &v._root, 0);
        q.piece(&mut l, &f, p.rect.x, p.rect.y, &H::sc(scale, scale).mul(&p.m), &Clip { r, m: None });
        let k = l.px.len().min(px.len());
        px[..k].copy_from_slice(&l.px[..k])
    }
    /// Width and height of the content, overflow included.
    pub fn content_size(&self) -> (f32, f32) {
        self.reach
    }
    /// Topmost element under a point of the page.
    pub fn hit(&self, x: f32, y: f32) -> Option<Node> {
        self.hits(x, y).next()
    }
    /// All the elements under a point, from topmost to bottommost.
    pub fn hit_all(&self, x: f32, y: f32) -> Vec<Node> {
        let mut v = vec![];
        for n in self.hits(x, y) {
            if !v.contains(&n) {
                v.push(n)
            }
        }
        v
    }
    fn hits(&self, x: f32, y: f32) -> impl Iterator<Item = Node> + '_ {
        self.placed.iter().rev().filter_map(move |p| {
            let r = Rect::new(x, y, 0.001, 0.001);
            if p.no_hit || !p.clip.meets(&r) {
                return None;
            }
            let (a, b) = p.m.inv()?.at(x, y);
            if !(a >= p.rect.x && a < p.rect.r() && b >= p.rect.y && b < p.rect.b()) {
                return None;
            }
            if p.kind == Kind::Text { self.dom.parent(p.node).filter(|n| matches!(self.dom.nodes[*n].kind, NK::Element(_))) } else { Some(p.node) }
        })
    }

    /// Pieces of an element: x, y, width, height in the page, transforms included.
    pub fn rects(&self, n: Node) -> Vec<[f32; 4]> {
        self.placed.iter().filter(|p| p.node == n && p.kind == Kind::Element).map(|p| p.part.map(&p.m).arr()).collect()
    }
    /// The rectangle around an element, like `getBoundingClientRect`: empty pieces do not count if there are
    /// others, a table counts its caption, an inline box counts the blocks it contains.
    pub fn bounds(&self, n: Node) -> Option<[f32; 4]> {
        let v = self.rects(n);
        let mut o: Option<Rect> = None;
        let mut join = |r: &[f32; 4]| {
            if r[2] > 0.0 && r[3] > 0.0 {
                let r = Rect::new(r[0], r[1], r[2], r[3]);
                o = Some(o.map_or(r, |o| o.union(&r)))
            }
        };
        v.iter().for_each(&mut join);
        self.bounds_in(n, &mut join);
        o.map(|r| r.arr()).or(v.first().copied())
    }
    /// Blocks placed in an inline box, at any depth, and captions of a table.
    fn bounds_in(&self, n: Node, join: &mut impl FnMut(&[f32; 4])) {
        let Some(d) = self.styled(n).map(|s| s.display).filter(|d| matches!(d, Disp::Inline | Disp::Table | Disp::InlineTable)) else { return };
        let hollow = d == Disp::Inline && self.hollow(n);
        for k in self.dom.nodes[n].children.iter().copied() {
            let Some(s) = self.styled(k).filter(|s| !s.is_abs() && s.float == FloatK::None) else { continue };
            if d != Disp::Inline && s.display == Disp::Caption || d == Disp::Inline && s.display.blockify() == s.display && s.display != Disp::None {
                let Some(mut r) = self.bounds(k) else { continue };
                // A block in a line takes the whole width of its container
                if d == Disp::Inline && !s.wm.vertical() {
                    if let Some(c) = self.dom.ups(n).find(|u| self.styled(*u).is_some_and(|s| s.display != Disp::Inline && s.display != Disp::Contents)).and_then(|u| self.inner(u)) {
                        (r[0], r[2]) = (c.x, c.w)
                    }
                }
                join(&r)
            } else if d == Disp::Inline && s.display == Disp::Inline {
                if hollow && !self.dom.elem(k).is_some_and(|e| DRAWN.contains(&e.name.as_str())) {
                    if let Some(r) = self.bounds(k) {
                        join(&r)
                    }
                }
                self.bounds_in(k, join)
            }
        }
    }
    /// An inline element without any decoration of its own, whose inline children have the same font and
    /// no margins, has no box in Chromium: its place is that of its children, padding included.
    fn hollow(&self, n: Node) -> bool {
        let (Some(v), Some(s)) = (self.view.as_ref(), self.styled(n)) else { return false };
        let none = |v: &[LP; 4]| v.iter().all(|x| x.is_zero());
        let tight = |v: &[Size; 4]| v.iter().all(|x| x.is_auto() || matches!(x, Size::Len(l) if l.is_zero()));
        let bare = |s: &Style| {
            s.bg.iter().all(|l| l.image == Img::None)
                && s.bgc.a == 0.0
                && s.pos == Pos::Static
                && s.opacity == 1.0
                && s.outline.s == BStyle::None
                && s.border.iter().all(|b| b.s == BStyle::None || b.w == 0.0)
                && tight(&s.margin)
                && none(&s.padding)
        };
        let f = v._fonts.primary(s);
        let like = |k: &Style| {
            let g = v._fonts.primary(k);
            tight(&k.margin) && (f.asc, f.desc) == (g.asc, g.desc)
        };
        s.display == Disp::Inline
            && bare(s)
            && self.dom.nodes[n].children.iter().filter_map(|&k| self.styled(k)).all(|k| k.display != Disp::Inline || like(k))
            && ["before", "after"].iter().all(|p| v._c.pseudo.get(&(n, (*p).into())).is_none_or(|k| k.display != Disp::Inline || like(k)))
    }
    /// The lines of text of an element (or of a text node), in document order: one piece per line,
    /// per text node and per writing direction. An empty line gives a piece without characters, where the caret goes.
    pub fn lines(&self, n: Node) -> Vec<TextLine> {
        let mut rank: HashMap<Node, usize> = HashMap::default();
        self.dom.walk_tree(n, &mut |x| {
            let k = rank.len();
            rank.insert(x, k);
        });
        let mut o: Vec<TextLine> = vec![];
        for Written { f, x, y, m, .. } in &self.texts {
            let vertical = f.st.wm.vertical();
            if let Some(v) = &f.void {
                let src = v.bx.src.0;
                let (node, at) = if src != u32::MAX { (src as usize, v.text.from(v.at)) } else if let Some(b) = v.bx.node { (b, 0) } else { continue };
                if rank.contains_key(&node) {
                    o.push(TextLine { node, from: at, to: at, rect: v.r.off(*x, *y).arr(), matrix: m.0, xs: vec![0.0], rtl: f.st.rtl(), vertical })
                }
                continue;
            }
            if f.bx.as_ref().is_none_or(|b| !rank.contains_key(&(b.src.0 as usize))) {
                continue;
            }
            let Some((node, from, to, xs, rtl)) = read::edges(f) else { continue };
            o.push(TextLine { node: node as usize, from, to, rect: [*x, *y, f.w, f.h], matrix: m.0, xs, rtl, vertical })
        }
        o.sort_by_key(|t| (rank[&t.node], t.from, t.to));
        self.fill_gaps(&mut o);
        self.svg_lines(n, &rank, &mut o);
        if o.is_empty() {
            o.extend(self.caret(n))
        }
        o
    }
    fn fill_gaps(&self, o: &mut [TextLine]) {
        // Removed spaces go to the previous piece, or to the first one; a line break belongs to nobody
        let mut i = 0;
        while i < o.len() {
            let node = o[i].node;
            let e = i + o[i..].iter().take_while(|t| t.node == node).count();
            if let NK::Text(t) = &self.dom.nodes[node].kind {
                let c: Vec<char> = t.chars().collect();
                let keep = self.dom.parent(node).and_then(|p| self.styled(p)).is_some_and(|s| !matches!(s.ws, WsCollapse::Collapse | WsCollapse::PreserveSpaces));
                let nl = |k: u32| keep && c.get(k as usize) == Some(&'\n');
                let mut at = 0;
                for j in i..e {
                    let to = o[j].from;
                    if j > i {
                        let p = &mut o[j - 1];
                        while at < to && !nl(at) {
                            p.xs.push(*p.xs.last().unwrap());
                            at += 1;
                            p.to = at
                        }
                        if at < to && nl(at) {
                            at += 1
                        }
                    }
                    let t = &mut o[j];
                    if at < to {
                        let a = t.xs[0];
                        t.xs.splice(0..0, std::iter::repeat_n(a, (to - at) as usize));
                        t.from = at
                    }
                    at = t.to
                }
                let p = &mut o[e - 1];
                while (at as usize) < c.len() && !nl(at) {
                    p.xs.push(*p.xs.last().unwrap());
                    at += 1;
                    p.to = at
                }
            }
            i = e
        }
    }
    /// The texts of the svgs of the document, with the box number of the svg and its visible area.
    fn svg_texts(&self, keep: impl Fn(Node) -> bool) -> Vec<(usize, Laid)> {
        let Some(v) = &self.view else { return vec![] };
        let mut o = vec![];
        for (i, p) in self.placed.iter().enumerate() {
            if p.kind != Kind::Element || self.dom.name(p.node) != "svg" || !keep(p.node) {
                continue;
            }
            let Some(f) = self.part(i).filter(|f| matches!(f.k, FK::Repl)) else { continue };
            let c = p.rect.inset(std::array::from_fn(|i| f.bor[i] + f.pad[i]));
            if !c.empty() {
                let q = Painter::new(&v._l, &v._kit.res, &v._kit.glyphs, &v._root, 0);
                o.extend(crate::svg::laid(&q, p.node, &f.st, &c, &p.m).into_iter().map(|t| (i, t)))
            }
        }
        o
    }
    /// The letters of SVG texts: one piece per letter, rotated like it along a path.
    fn svg_lines(&self, n: Node, rank: &HashMap<Node, usize>, o: &mut Vec<TextLine>) {
        let up: Vec<Node> = self.dom.ups(n).collect();
        let from = o.len();
        for (_, t) in self.svg_texts(|s| rank.contains_key(&s) || up.contains(&s)) {
            if let Some((k, m, a, d)) = t.void.filter(|v| rank.contains_key(&v.0) || self.dom.ups(v.0).any(|x| x == n)) {
                o.push(TextLine { node: k, from: 0, to: 0, rect: [0.0, -a, 0.0, a + d], matrix: t.m.mul(&m).0, xs: vec![0.0], rtl: t.st.rtl(), vertical: false })
            }
            for (i, r) in t.runs.iter().enumerate() {
                if !rank.contains_key(&r.src.0) || i > 0 && t.runs[i - 1].src == r.src {
                    continue;
                }
                let m = t.m.mul(&r.m).mul(&H::tr(-r.g.xo, -r.g.yo));
                let w = r.g.adv;
                o.push(TextLine { node: r.src.0, from: r.src.1, to: r.src.2, rect: [0.0, -r.asc, w, r.asc + r.desc], matrix: m.0, xs: read::spread(&r.text, w, (r.src.2 - r.src.1) as usize, r.rtl), rtl: r.rtl, vertical: false })
            }
        }
        o[from..].sort_by_key(|t| (rank.get(&t.node).copied().unwrap_or(0), t.from))
    }
    /// The inside of an element: without border or padding, in the page.
    fn inner(&self, n: Node) -> Option<Rect> {
        let p = self.placed.iter().find(|p| p.node == n && p.kind == Kind::Element && !p.part.empty())?;
        let f = read::find(&self.view.as_ref()?.frag, n)?;
        Some(p.part.inset(std::array::from_fn(|i| f.bor[i] + f.pad[i])).map(&p.m))
    }
    /// Place of the caret in an element without text.
    fn caret(&self, n: Node) -> Option<TextLine> {
        let v = self.view.as_ref()?;
        let st = self.styled(n)?;
        let p = self.placed.iter().find(|p| p.node == n && p.kind == Kind::Element)?;
        let f = read::find(&v.frag, n)?;
        if matches!(f.k, FK::Repl) {
            return None;
        }
        let e: [f32; 4] = std::array::from_fn(|i| f.bor[i] + f.pad[i]);
        let r = Rect::new(p.rect.x + e[3], p.rect.y + e[0], (p.rect.w - e[1] - e[3]).max(0.0), (p.rect.h - e[0] - e[2]).max(0.0));
        let (wm, ax) = (st.wm, Ax::of(st));
        let vertical = wm.vertical();
        let (a, d) = v._l.fmet(st);
        // A field of one line has it in its middle, however high it is.
        let tall = if self.tag(n) == "input" && !vertical { r.h } else { v._l.lh(st) };
        let half = ((tall - a - d) / 2.0).max(0.0);
        // Where the line starts: 0 on the left (or at the top), 1 at the end
        let end = matches!(ax.is, 1 | 2) as u8 as f32;
        let k = match st.talign {
            TAlign::Center | TAlign::WCenter | TAlign::ICenter => 0.5,
            TAlign::Left | TAlign::WLeft => 0.0,
            TAlign::Right | TAlign::WRight => 1.0,
            TAlign::End => 1.0 - end,
            _ => end,
        };
        let rect = if vertical {
            [if wm.flipped() { r.r() - half - a - d } else { r.x + half }, r.y + r.h * k, a + d, 0.0]
        } else {
            [r.x + r.w * k, r.y + half, 0.0, a + d]
        };
        Some(TextLine { node: n, from: 0, to: 0, rect, matrix: p.m.0, xs: vec![0.0], rtl: st.rtl(), vertical })
    }
    fn styled(&self, n: Node) -> Option<&crate::style::Style> {
        self.view.as_ref()?._c.styles.get(n)?.as_deref()
    }
    /// All the displayed texts, in painting order: one per line and per style, with placed letters.
    pub fn text_runs(&self) -> Vec<TextRun> {
        let Some(v) = &self.view else { return vec![] };
        let mut o = vec![];
        for t in &self.texts {
            o.extend(read::run(t, &v._l, &mut self.given_fonts.borrow_mut()))
        }
        o
    }
    /// The texts of the document's SVGs: one per `<text>` element, text node and style. `text_runs` leaves them out
    /// because an SVG is painted in one go. The `x`, `y` and `axes` of each letter follow the path.
    pub fn svg_text_runs(&self) -> Vec<TextRun> {
        let mut fonts = self.given_fonts.borrow_mut();
        self.svg_texts(|_| true).iter().flat_map(|(i, t)| read::svg_runs(t, i + 1, self.placed[*i].clip, &mut fonts)).collect()
    }
    /// Shape of a glyph from `text_runs`, in thousandths of the text size, y pointing down, from the baseline.
    /// Font numbers are only valid for this page.
    pub fn letter(&self, font: u32, glyph: u32) -> Option<GlyphShape> {
        read::letter(self.given_fonts.borrow().get(font as usize)?, glyph, &self.kit.glyphs)
    }
    /// Family of a font from `text_runs`, as its file names it.
    pub fn font_family(&self, font: u32) -> Option<String> {
        self.given_fonts.borrow().get(font as usize).map(|f| read::family(f))
    }
    /// Computed value of a property, written like `getComputedStyle`: lengths in pixels, colours resolved.
    /// `width` and `height` give the real size. Nothing if the engine does not know the name or does not display the element.
    pub fn style(&self, n: Node, name: &str) -> Option<String> {
        self.styles(n, &[name]).pop()?
    }
    /// Several values at once, faster than one by one.
    pub fn styles(&self, n: Node, names: &[&str]) -> Vec<Option<String>> {
        let Some(st) = self.styled(n) else { return vec![None; names.len()] };
        let f = self.view.as_ref().and_then(|v| read::find(&v.frag, n));
        // The automatic minimum size only applies in a flex or a grid
        let item = self.dom.parent(n).and_then(|p| self.styled(p)).is_some_and(|p| p.display.is_flex() || p.display.is_grid());
        names.iter().map(|x| read::value(st, f.as_deref(), x).map(|v| if !item && v == "auto" && matches!(*x, "min-width" | "min-height") { "0px".into() } else { v })).collect()
    }
    /// HTML of a node, tag included.
    pub fn html(&self, n: Node) -> String {
        let mut s = String::new();
        self.dom.html(n, &mut s);
        s
    }

    // ------------------------------------------------------------ edits
    // Each one changes the document at once; `update` recomputes the page.
    fn tag(&self, n: Node) -> &str {
        self.dom.name(n)
    }
    /// A stylesheet, a base address: everything depends on it.
    fn global(&self, n: Node) -> bool {
        let mut g = false;
        self.dom.walk_tree(n, &mut |x| g |= matches!(self.tag(x), "style" | "link" | "base" | "meta" | "script"));
        g || matches!(self.dom.nodes[n].kind, NK::ProcessingInstruction(_)) || self.dom.ups(n).any(|x| matches!(self.tag(x), "style" | "head"))
    }
    /// A form field can change the state of the others, of the group and of the form.
    fn field(&self, n: Node) -> bool {
        let mut g = false;
        self.dom.walk_tree(n, &mut |x| g |= matches!(self.tag(x), "input" | "button" | "select" | "option" | "optgroup" | "textarea" | "fieldset" | "form" | "summary" | "legend"));
        g
    }
    /// Records what a change of `n` can alter. `kids`: its place or its content, `attr`: an attribute.
    fn touch(&mut self, n: Node, attr: Option<&str>) {
        self.edits.any = true;
        if self.edits.all {
            return;
        }
        let root = self.dom.root();
        let special = |d: &Dom, x: Node| d.attr(x, "dir").is_some_and(|v| v.eq_ignore_ascii_case("auto")) || d.name(x) == "bdi";
        let text = attr.is_none() && self.dom.elem(n).is_none();
        if Some(n) == root || self.global(n) || !self.dom.shadow.is_empty() || self.view.is_none() || (attr == Some("id") && self.url.contains('#')) {
            self.edits.all = true;
            return;
        }
        let Some(v) = self.view.as_ref().filter(|v| v.carry.is_some()) else { return self.edits.all = true };
        let r = v._c.reach();
        let (all, kin, named) = (r.all, r.kin, attr.is_some_and(|a| r.attrs.iter().any(|x| x.eq_ignore_ascii_case(a))));
        let parent = self.dom.parent(n).filter(|p| self.dom.elem(*p).is_some());
        if attr == Some("id") || self.dom.ups(n).any(|x| self.dom.elem(x).is_some_and(|e| e.ns == Ns::Svg)) {
            self.edits.whole = true
        }
        if let Some(b) = self.dom.ups(n).find(|&x| special(&self.dom, x)) {
            if Some(b) == root {
                self.edits.all = true
            }
            self.edits.deep.push(b)
        }
        if attr == Some("style") && !named {
            self.edits.own.push(n)
        } else if all || self.field(n) {
            self.edits.deep.extend(root)
        } else if kin {
            // The siblings, and those of the parent if it becomes empty
            self.edits.deep.extend(parent.and_then(|p| self.dom.parent(p)).filter(|p| self.dom.elem(*p).is_some()).or(parent).or(root))
        } else if !text {
            self.edits.deep.push(n)
        }
        if let Some(d) = parent.filter(|p| self.tag(*p) == "details") {
            self.edits.deep.push(d)
        }
        self.edits.boxes.push(n);
        self.edits.boxes.extend(parent);
        // In a formula, a sign stretches according to its neighbours, and their rank sets the size of the text: it is redone in full
        if let Some(f) = self.dom.ups(n).filter(|&x| self.dom.elem(x).is_some_and(|e| e.ns == Ns::MathMl)).last() {
            self.dom.walk_tree(f, &mut |x| self.edits.boxes.push(x));
            self.edits.deep.push(f)
        }
        // The tick marks of a slider come from a list placed elsewhere
        if self.dom.ups(n).any(|x| self.tag(x) == "datalist") || attr.is_some_and(|a| a == "id" || a == "list") {
            let l: Vec<Node> = (0..self.dom.nodes.len()).filter(|&x| self.tag(x) == "input" && self.dom.attr(x, "list").is_some()).collect();
            self.edits.boxes.extend(&l);
            self.edits.seen.extend(l)
        }
        if text {
            // A text is recognised by its letters; in a field, the field draws it
            let f = self.dom.ups(n).skip(1).find(|&x| matches!(self.tag(x), "textarea" | "select" | "button" | "object" | "iframe" | "video"));
            self.edits.seen.extend(f)
        } else if attr != Some("style") {
            self.edits.seen.push(n)
        }
    }
    fn dom_mut(&mut self) -> &mut Dom {
        Rc::make_mut(&mut self.dom)
    }
    pub fn set_attr(&mut self, n: Node, name: &str, value: &str) {
        self.attribute(n, name, Some(value))
    }
    pub fn remove_attr(&mut self, n: Node, name: &str) {
        self.attribute(n, name, None)
    }
    fn attribute(&mut self, n: Node, name: &str, value: Option<&str>) {
        let Some(e) = self.dom.elem(n) else { return };
        if e.attr(name) == value {
            return;
        }
        // First container unit of the page
        if name == "style" && value.is_some_and(crate::cascade::cq_units) && self.view.as_ref().is_some_and(|v| !v._c.has_container) {
            self.edits.all = true
        }
        // Before and after: a selector can depend on the old value
        self.touch(n, Some(name));
        if let NK::Element(e) = &mut self.dom_mut().nodes[n].kind {
            match (e.attrs.iter().position(|a| a.0 == name), value) {
                (Some(i), Some(v)) => e.attrs[i].1 = v.into(),
                (Some(i), None) => {
                    e.attrs.remove(i);
                }
                (None, Some(v)) => e.attrs.push((name.into(), v.into())),
                _ => {}
            }
        }
        self.touch(n, Some(name))
    }
    /// Sets a property in the `style` attribute; an empty value removes it.
    pub fn set_style(&mut self, n: Node, name: &str, value: &str) {
        let old = self.dom.attr(n, "style").unwrap_or("").to_string();
        let mut o = String::new();
        let mut done = value.trim().is_empty();
        for d in declarations(&old) {
            let same = d.split(':').next().is_some_and(|k| k.trim().eq_ignore_ascii_case(name));
            let d = if !same {
                d.trim().to_string()
            } else if done {
                continue;
            } else {
                done = true;
                format!("{name}: {}", value.trim())
            };
            if !d.is_empty() {
                if !o.is_empty() {
                    o.push_str("; ")
                }
                o.push_str(&d)
            }
        }
        if !done {
            if !o.is_empty() {
                o.push_str("; ")
            }
            o.push_str(&format!("{name}: {}", value.trim()))
        }
        self.attribute(n, "style", (!o.is_empty()).then_some(o.as_str()))
    }
    /// Changes a text; on an element, replaces all of its content.
    pub fn set_text(&mut self, n: Node, text: &str) {
        if let NK::Text(t) = &self.dom.nodes[n].kind {
            if t == text {
                return;
            }
            if let NK::Text(t) = &mut self.dom_mut().nodes[n].kind {
                *t = text.into()
            }
            return self.touch(n, None);
        }
        if self.dom.elem(n).is_none() {
            return;
        }
        if let [c] = self.dom.nodes[n].children[..] {
            if matches!(self.dom.nodes[c].kind, NK::Text(_)) {
                return self.set_text(c, text);
            }
        }
        for c in self.dom.nodes[n].children.clone() {
            self.remove(c)
        }
        if !text.is_empty() {
            let d = self.dom_mut();
            let c = d.push(NK::Text(text.into()));
            d.append(n, c);
            self.touch(c, None)
        }
    }
    /// Adds HTML inside `parent`, before `before` or at the end. Returns the created nodes.
    pub fn insert_html(&mut self, parent: Node, before: Option<Node>, html: &str) -> Vec<Node> {
        let wrap = match (self.tag(parent), self.dom.elem(parent).map(|e| e.ns)) {
            (_, Some(Ns::Svg)) if self.tag(parent) != "foreignObject" => "<svg>",
            ("table", _) => "<table>",
            ("tbody" | "thead" | "tfoot", _) => "<table><tbody>",
            ("tr", _) => "<table><tbody><tr>",
            ("colgroup", _) => "<table><colgroup>",
            ("select", _) => "<select>",
            _ => "<body>",
        };
        let d = parse_html(&format!("<!DOCTYPE html>{wrap}{html}"));
        let last = wrap.rsplit('<').next().unwrap_or("").trim_end_matches('>');
        let mut at = None;
        d.walk_tree(0, &mut |x| {
            if at.is_none() && d.name(x) == last {
                at = Some(x)
            }
        });
        let Some(at) = at else { return vec![] };
        let mut o = vec![];
        for &c in &d.nodes[at].children {
            o.push(self.dom_mut().graft(&d, c, parent, before))
        }
        for &c in &o {
            self.touch(c, None)
        }
        o
    }
    /// Removes a node and its content.
    pub fn remove(&mut self, n: Node) {
        if self.dom.parent(n).is_none() {
            return;
        }
        self.touch(n, None);
        self.edits.deep.retain(|x| *x != n);
        self.edits.boxes.retain(|x| *x != n);
        self.dom_mut().detach(n)
    }
    /// Moves a node into `parent`, before `before` or at the end.
    pub fn move_to(&mut self, n: Node, parent: Node, before: Option<Node>) {
        if before == Some(n) || self.dom.ups(parent).any(|x| x == n) {
            return;
        }
        self.touch(n, None);
        let d = self.dom_mut();
        match before {
            Some(b) => d.insert_before(parent, n, b),
            None => d.append(parent, n),
        }
        if self.dom.elem(n).is_some() {
            self.edits.deep.push(n);
            self.edits.moved.push(n)
        }
        self.touch(n, None)
    }

    // ------------------------------------------------------------ drawing
    /// Premultiplied RGBA colour placed under the page, transparent at first. Backdrop filters
    /// and blend modes that reach the background depend on it.
    pub fn set_ground(&mut self, c: [u8; 4]) {
        self.ground = c
    }
    /// Draws an area of the page enlarged `scale` times. `x` and `y` are in pixels of the enlarged image;
    /// `px` receives `w * h` premultiplied RGBA pixels, transparent where nothing is painted.
    pub fn paint(&self, x: i32, y: i32, w: u32, h: u32, scale: f32, px: &mut [u8]) {
        self.paint_to(None, x, y, w, h, scale, px)
    }
    /// The holes really opened by `-kalka-hole`, in document order.
    pub fn holes(&self) -> &[Hole] {
        &self.holes
    }
    /// Like `paint`, stopped just before the background of this element: what is seen behind it.
    #[allow(clippy::too_many_arguments)]
    pub fn paint_under(&self, n: Node, x: i32, y: i32, w: u32, h: u32, scale: f32, px: &mut [u8]) {
        self.paint_to(Some(n), x, y, w, h, scale, px)
    }
    #[allow(clippy::too_many_arguments)]
    fn paint_to(&self, until: Option<Node>, x: i32, y: i32, w: u32, h: u32, scale: f32, px: &mut [u8]) {
        let Some(v) = &self.view else { return px.fill(0) };
        let p = &v.painter;
        // A backdrop read back and blurred depends on what surrounds the tile
        let e = (p.back_blur * scale).ceil().min(1500.0) as i32;
        let r = [x - e, y - e, x + w as i32 + e, y + h as i32 + e];
        let mut l = Layer::new(r);
        if self.ground[3] > 0 {
            l.px.chunks_exact_mut(4).for_each(|p| p.copy_from_slice(&self.ground))
        }
        p.reset();
        p.stop_at(until);
        let k = 1.0 / scale;
        p.zone.set(Some(Rect::new(r[0] as f32 * k, r[1] as f32 * k, (r[2] - r[0]) as f32 * k, (r[3] - r[1]) as f32 * k)));
        p.warm(&v.frag, scale);
        p.page(&mut l, &v.frag, 0.0, 0.0, &H::sc(scale, scale), &Clip { r, m: None });
        p.zone.set(None);
        p.stop_at(None);
        let n = w as usize * 4;
        for (j, d) in px.chunks_exact_mut(n).take(h as usize).enumerate() {
            let o = ((j as i32 + e) * l.w + e) as usize * 4;
            d.copy_from_slice(&l.px[o..o + n])
        }
    }
}
impl Drop for Page {
    fn drop(&mut self) {
        self.view = None
    }
}
/// Declarations of a `style` attribute, without cutting inside a string or parentheses.
fn declarations(s: &str) -> Vec<&str> {
    let (mut o, mut from, mut deep, mut quote) = (vec![], 0, 0, None);
    let mut it = s.char_indices();
    while let Some((i, c)) = it.next() {
        match (quote, c) {
            (_, '\\') => {
                it.next();
            }
            (Some(q), c) if q == c => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'') => quote = Some(c),
            (None, '(' | '[' | '{') => deep += 1,
            (None, ')' | ']' | '}') => deep -= 1,
            (None, ';') if deep <= 0 => {
                o.push(&s[from..i]);
                from = i + 1
            }
            _ => {}
        }
    }
    o.push(&s[from..]);
    o
}
/// Strips covered by only one of the two rectangles.
fn differ(a: &Rect, b: &Rect) -> Vec<Rect> {
    if a.empty() || b.empty() || !a.meets(b) {
        return vec![*a, *b];
    }
    let (i, u) = (a.inter(b), a.union(b));
    [Rect::new(u.x, u.y, u.w, i.y - u.y), Rect::new(u.x, i.b(), u.w, u.b() - i.b()), Rect::new(u.x, u.y, i.x - u.x, u.h), Rect::new(i.r(), u.y, u.r() - i.r(), u.h)].into_iter().filter(|r| r.w > 0.0 && r.h > 0.0).map(|r| r.grow(5.0)).collect()
}
/// Areas to repaint, joined when they touch or become numerous.
struct Zones(Vec<Rect>);
impl Zones {
    fn add(&mut self, r: Rect) {
        if r.empty() || self.0.iter().any(|z| z.has(&r)) {
            return;
        }
        let mut r = r;
        while let Some(i) = self.0.iter().position(|z| z.meets(&r)) {
            r = r.union(&self.0.swap_remove(i))
        }
        self.0.push(r);
        if self.0.len() > 24 {
            // Joins the two whose union wastes the least
            let v = &self.0;
            let area = |r: &Rect| r.w * r.h;
            let mut best = (f32::MAX, 0, 1);
            for i in 0..v.len() {
                for j in i + 1..v.len() {
                    let w = area(&v[i].union(&v[j])) - area(&v[i]) - area(&v[j]);
                    if w < best.0 {
                        best = (w, i, j)
                    }
                }
            }
            let b = self.0.swap_remove(best.2);
            let a = self.0.swap_remove(best.1);
            self.add(a.union(&b))
        }
    }
}
