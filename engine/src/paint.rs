//! Painting a page: stacking order, backgrounds, shadows, effects.
use crate::maths::Maths;
use unicode_properties::{GeneralCategoryGroup, UnicodeGeneralCategory};
use crate::border;
use crate::boxes::*;
use crate::color::Color;
use crate::fonts::Seg;
use crate::geom::*;
use crate::inline::central;
use crate::layout::*;
use crate::raster::*;
use crate::photos::Pixels;
use crate::res::{Image, Res};
use std::sync::Arc;
use crate::stroke::*;
use crate::style::*;
use crate::text::*;
use crate::tile::{self, GradF, Src, Tile};
use std::cell::RefCell;
use crate::hash::HashMap;
use std::rc::Rc;

/// Element that underlines, strikes or overlines the text it contains.
#[derive(Clone)]
pub struct Deco1 {
    st: Rc<Style>,
    /// Baseline (in the line's space); None = that of the line
    base: Option<f32>,
    /// Block whose lines carry the decoration of an ancestor: its letters give thickness and place
    font: Option<Rc<Style>>,
    run: Option<Rc<RefCell<Run>>>,
    /// Start of the element in the line
    from: Option<f32>,
}
/// Extent of a trimmed or lengthened decoration (text-decoration-inset), line by line.
#[derive(Default)]
struct Run {
    lines: Vec<(usize, f32, f32)>,
    /// Length of the inline boxes, padding included
    len: f32,
}
#[derive(Clone)]
struct Env {
    line: usize,
    clip: Clip,
    decos: Rc<Vec<Deco1>>,
    /// Perspective given by the parent
    persp: Option<M4>,
    p3d: bool,
    /// The box that gives them: they only apply to its direct children
    par: Option<usize>,
    /// Containing block: content, known height, direction
    cb: Rect,
    cbh: bool,
    cdir: Dir,
    cwm: Wm,
    port: Rect,
    /// Positioned box or current context
    cur: u64,
    /// Inside the element to draw (always true for a whole page)
    inside: bool,
    lbase: f32,
    /// Top of the line, or of the visible inline box, that carries the text
    itop: f32,
    /// Block that holds the lines
    flow: usize,
    /// Clip without that of the columns, and columns gone through: (clip, rectangle).
    /// Offsets and transforms move the columns with the content.
    base: Clip,
    cols: Rc<Vec<(Rect, Rect)>>,
    /// In columns, even out of their clip: each fragment is visited once per column there
    split: bool,
    /// Containing block, for motion paths only
    room: Option<(Rect, Rc<Frag>)>,
}
impl Env {
    /// Clip of a box's decoration: whole in its column, its shadow overflows it;
    /// whole in another one, nothing of it is seen here.
    fn whole(&self, r: &Rect, v: bool) -> Option<Clip> {
        let mut inside = true;
        for (z, t) in self.cols.iter() {
            let ax = |t: &Rect| if v { (t.x, t.r()) } else { (t.y, t.b()) };
            let ((a, b), (c, d), (e, g)) = (ax(r), ax(t), ax(z));
            if b - a > 0.05 && (b <= e + 0.02 || a >= g - 0.02) {
                return None;
            }
            inside &= a >= c - 0.02 && b <= d + 0.02
        }
        Some(if inside && !self.cols.is_empty() { self.base.clone() } else { self.clip.clone() })
    }
    fn refit(&mut self, m: &H, dry: bool) {
        if dry {
            // Dry run: columns clip little, their extent is enough
            self.clip = self.base.clone();
            return;
        }
        self.clip = self.cols.iter().fold(self.base.clone(), |c, r| c.rect(m, &edges(&r.0)))
    }
    fn shift(&mut self, m: &H, o: (f32, f32), dry: bool) {
        if self.cols.is_empty() || o == (0.0, 0.0) {
            return;
        }
        self.cols = Rc::new(self.cols.iter().map(|c| (c.0.off(o.0, o.1), c.1.off(o.0, o.1))).collect());
        self.refit(m, dry)
    }
    /// Part of the box that falls in the current column.
    fn piece(&self, r: Rect) -> Rect {
        let Some((_, c)) = self.cols.last() else { return r };
        let (x0, y0) = (r.x.max(c.x), r.y.max(c.y));
        // A box finished before the column counts for nothing there, placed at the start
        Rect::new(x0, y0, (r.r().min(c.r()) - x0).max(0.0), (r.b().min(c.b()) - y0).max(0.0))
    }
}
enum Op {
    Deco(Rc<Frag>, f32, f32, Clip),
    Cells(Rc<Frag>, f32, f32, Clip),
    Collapsed(Rc<Frag>, f32, f32, Clip),
    /// Rules; clip of each one when some overflow their column
    Rules(Rc<Frag>, f32, f32, Clip, Option<Box<Vec<Option<Clip>>>>),
    /// …, baseline of the line and difference between the exact place of the text and the pixel where it is placed, line number
    Text(Rc<Frag>, f32, f32, Clip, Rc<Vec<Deco1>>, (f32, f32), usize),
    Repl(Rc<Frag>, f32, f32, Clip),
    Ctl(Rc<Frag>, f32, f32, Clip),
    Outline(Rc<Frag>, f32, f32, Clip),
    Sub(Sub),
}
#[derive(Default)]
struct Sub {
    mark: Option<Box<Mark>>,
    /// Positioned boxes painted just after, in tree order (dry run)
    after: RefCell<Vec<ZItem>>,
    own: Vec<Op>,
    bgs: Vec<Op>,
    floats: Vec<Sub>,
    inl: Vec<Op>,
    outl: Vec<Op>,
}
/// Where a list comes from, to take back what the previous run recorded about it.
struct Mark {
    f: Rc<Frag>,
    x: f32,
    y: f32,
    key: Key,
    /// Not sorted yet: it will only be if the old record does not fit
    late: Option<Env>,
}
/// What the records of a fragment depend on, besides itself and its matrix.
#[derive(Clone, Copy, PartialEq)]
struct Key {
    clip: [i32; 4],
    base: [i32; 4],
    port: [f32; 4],
    cb: [f32; 4],
    flags: (bool, Dir, Wm, bool),
}
impl Key {
    fn of(e: &Env, ctx: bool) -> Option<Key> {
        let plain = e.decos.is_empty() && e.cols.is_empty() && !e.split && e.persp.is_none() && !e.p3d && e.inside && e.clip.m.is_none() && e.base.m.is_none();
        plain.then(|| Key { clip: e.clip.r, base: e.base.r, port: e.port.arr(), cb: e.cb.arr(), flags: (e.cbh, e.cdir, e.cwm, ctx) })
    }
}
/// What a run recorded for a fragment and everything it contains: slices of each list.
#[derive(Clone)]
pub struct Rec {
    f: *const Frag,
    at: [f32; 2],
    m: H,
    key: Key,
    grow: f32,
    placed: (u32, u32),
    texts: (u32, u32),
    looks: (u32, u32),
    /// First record contained in this one
    first: u32,
    ink: Rect,
    seen: Option<Rect>,
    reach: (f32, f32),
}
/// The previous run of a page that has barely changed.
#[derive(Default)]
pub struct Before {
    pub placed: Vec<Placed>,
    pub texts: Vec<Written>,
    pub looks: Vec<Look>,
    pub recs: Vec<Rec>,
}
/// A hole opened in the page: what is drawn behind the page shows through it.
#[derive(Clone, Debug, PartialEq)]
pub struct Hole {
    pub node: usize,
    /// x, y, width, height before transforms, in CSS pixels
    pub rect: [f32; 4],
    /// Matrix to the page, by rows
    pub matrix: [f32; 9],
    /// Horizontal and vertical radii: top left, top right, bottom right, bottom left
    pub radii: [[f32; 2]; 4],
    /// Area of the page where the hole stays visible
    pub clip: [f32; 4],
    /// Rounded parent that clips it too
    pub round: Option<Rounded>,
}
impl Hole {
    /// Rectangle of the page that contains its visible part.
    pub fn seen(&self) -> [f32; 4] {
        let r = |a: [f32; 4]| Rect::new(a[0], a[1], a[2], a[3]);
        r(self.rect).map(&H(self.matrix)).inter(&r(self.clip)).arr()
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct Rounded {
    pub rect: [f32; 4],
    pub radii: [[f32; 2]; 4],
    pub matrix: [f32; 9],
}
struct Ctx {
    f: Rc<Frag>,
    x: f32,
    y: f32,
    /// Rounding of the place, which the measures must not see
    slip: (f32, f32),
    env: Env,
    /// The other lines of the same element, painted with the first
    more: Vec<Ctx>,
}
/// Layer mask: the element and what it lets through of its following siblings.
struct Masked {
    how: KMask,
    by: Vec<ZItem>,
    of: Vec<ZItem>,
}
enum Z {
    Masked(Box<Masked>),
    Hole,
    Sub(Sub),
    Ctx(Box<Ctx>),
}
struct ZItem {
    z: i32,
    o: usize,
    w: Z,
}

/// A plane of a shared 3D space: what is painted on it, and its matrix.
struct Face {
    m: M4,
    r: Rect,
    w: Fw,
}
enum Fw {
    Own(Rc<Sub>),
    Body(Rc<Sub>),
    /// With the matrix of its parent
    Item(ZItem, M4),
}

/// A piece of element placed on the page.
#[derive(Clone, Copy, Debug)]
pub struct Placed {
    /// Node, or element that carries the pseudo-element
    pub node: usize,
    pub kind: Kind,
    /// Rectangle before transforms, and matrix to the page
    pub rect: Rect,
    /// What falls of it in the current column; `rect` outside columns
    pub part: Rect,
    pub m: H,
    /// Area of the page where it stays visible
    pub clip: Rect,
    pub no_hit: bool,
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    Element,
    Pseudo,
    Text,
}
/// A piece of text or an empty line, seen by the dry run.
#[derive(Clone)]
pub struct Written {
    pub f: Rc<Frag>,
    /// Place before transforms, and matrix to the page
    pub x: f32,
    pub y: f32,
    pub m: H,
    pub clip: Rect,
    /// Number of boxes painted before it
    pub after: usize,
    /// Element that carries it, when it does not come from the document
    pub owner: usize,
    /// Lines below, above, through
    pub deco: [Option<Color>; 3],
}
/// Dry run: the painter records the order, place and extent of each thing instead of drawing it.
#[derive(Default)]
pub struct Probe {
    pub placed: RefCell<Vec<Placed>>,
    /// Pieces of text and empty lines: fragment, place before transforms, matrix
    pub texts: RefCell<Vec<Written>>,
    /// Texts visited for a column that does not show them
    out: RefCell<std::collections::HashSet<(usize, u32, u32)>>,
    /// Pieces of boxes cut by a column
    cuts: RefCell<HashMap<(usize, u32, u32), Rect>>,
    /// Painted extent, without the safety margin of text
    pub ink: std::cell::Cell<Option<Rect>>,
    /// Farthest right and bottom edges of what is placed and visible
    pub reach: std::cell::Cell<(f32, f32)>,
    /// Number of this run
    run: u32,
    more: RefCell<HashMap<*const Frag, Vec<*const Frag>>>,
    made: RefCell<Vec<Rc<Frag>>>,
    /// Overflow of the blurs in progress, in pixels of the page
    grow: std::cell::Cell<f32>,
    /// Look of each drawing, to know what to repaint after an edit
    looks: Option<RefCell<Vec<Look>>>,
    /// Record nothing about the fragments
    pub still: bool,
    /// Fragments painted by a context that is not their parent
    runaway: RefCell<HashMap<u64, Vec<Rc<Frag>>>>,
    /// Also keep the fragment of each piece of `placed`
    pub parts: Option<RefCell<Vec<Rc<Frag>>>>,
    pub before: Option<Before>,
    pub recs: RefCell<Vec<Rec>>,
    /// Slices taken back: start and end in the old looks, start in the new ones
    pub same: RefCell<Vec<(u32, u32, u32)>>,
}
/// A drawing reduced to a fingerprint: two equal fingerprints give the same pixels.
#[derive(Clone, Copy, Debug)]
pub struct Look {
    pub sig: u64,
    /// The same fingerprint without the size, for a plain or empty background that only changes size
    pub skin: Option<(u64, bool)>,
    pub node: usize,
    /// Area of the page touched by this drawing, then by the whole fragment
    pub own: Rect,
    pub all: Rect,
    /// 1: acts on its descendants (effect, clip, order); 2: reads or spreads what is below
    pub deep: u8,
    /// Positioned: it is painted after its neighbours, with its descendants
    pub placed: bool,
    /// Fragment whose extent remains to be read at the end of the run
    from: *const Frag,
}
impl Probe {
    /// `looks`: also record the look of each drawing.
    pub fn new(looks: bool) -> Probe {
        thread_local!(static RUN: std::cell::Cell<u32> = const { std::cell::Cell::new(0) });
        RUN.set(RUN.get().wrapping_add(1).max(1));
        Probe { run: RUN.get(), looks: looks.then(RefCell::default), ..Probe::default() }
    }
    pub fn looks(&self) -> Vec<Look> {
        let mut v = self.looks.as_ref().map(|l| l.take()).unwrap_or_default();
        for l in v.iter_mut().filter(|l| !l.from.is_null()) {
            // The fragments are still alive: the visited tree and `made` hold them
            l.all = unsafe { (*l.from).ink.get() };
            l.from = std::ptr::null()
        }
        v
    }
    /// Takes back the memory room of lists that have become useless.
    pub fn reuse(&mut self, mut o: Before) {
        o.placed.clear();
        o.texts.clear();
        o.looks.clear();
        o.recs.clear();
        self.placed = RefCell::new(o.placed);
        self.texts = RefCell::new(o.texts);
        self.recs = RefCell::new(o.recs);
        if let Some(l) = &mut self.looks {
            *l = RefCell::new(o.looks)
        }
    }
    pub fn reserve(&self, o: &Before) {
        self.placed.borrow_mut().reserve(o.placed.len() + 64);
        self.texts.borrow_mut().reserve(o.texts.len() + 64);
        self.recs.borrow_mut().reserve(o.recs.len() + 64);
        if let Some(l) = &self.looks {
            l.borrow_mut().reserve(o.looks.len() + 64)
        }
    }
    /// The old record of a fragment at the same place.
    fn known(&self, f: &Rc<Frag>, x: f32, y: f32) -> Option<(&Before, usize)> {
        let o = self.before.as_ref()?;
        let i = f.memo.get() as usize;
        o.recs.get(i).filter(|r| r.f == Rc::as_ptr(f) && r.at == [x, y]).map(|_| (o, i))
    }
    /// Takes back the previous records if nothing could have changed them.
    fn again(&self, f: &Rc<Frag>, x: f32, y: f32, m: &H, key: &Key) -> bool {
        let Some((o, i)) = self.known(f, x, y) else { return false };
        let r = &o.recs[i];
        if r.m != *m || r.key != *key || r.grow != self.grow.get() {
            return false;
        }
        let (mut placed, mut texts, mut recs) = (self.placed.borrow_mut(), self.texts.borrow_mut(), self.recs.borrow_mut());
        let Some(mut looks) = self.looks.as_ref().map(|l| l.borrow_mut()) else { return false };
        let slice = |s: (u32, u32)| s.0 as usize..s.1 as usize;
        // How far each slice moves
        let (dp, dt, dl) = (placed.len() as i64 - r.placed.0 as i64, texts.len() as i64 - r.texts.0 as i64, looks.len() as i64 - r.looks.0 as i64);
        let to = |s: (u32, u32), d: i64| ((s.0 as i64 + d) as u32, (s.1 as i64 + d) as u32);
        placed.extend_from_slice(&o.placed[slice(r.placed)]);
        texts.extend(o.texts[slice(r.texts)].iter().map(|t| Written { after: (t.after as i64 + dp) as usize, ..t.clone() }));
        self.same.borrow_mut().push((r.looks.0, r.looks.1, looks.len() as u32));
        looks.extend_from_slice(&o.looks[slice(r.looks)]);
        let d = recs.len() as i64 - r.first as i64;
        for q in &o.recs[r.first as usize..=i] {
            // Contained in `f`, which is still alive
            unsafe { (*q.f).memo.set(recs.len() as u32) }
            recs.push(Rec { placed: to(q.placed, dp), texts: to(q.texts, dt), looks: to(q.looks, dl), first: (q.first as i64 + d) as u32, ..q.clone() })
        }
        if let Some(s) = r.seen {
            self.ink.set(Some(self.ink.get().map_or(s, |i| i.union(&s))))
        }
        self.far(r.reach);
        if f.up.get().0 == self.run {
            f.ink.set(Rect::NONE);
            self.add(Rc::as_ptr(f), r.ink)
        }
        true
    }
    fn far(&self, (r, b): (f32, f32)) {
        let o = self.reach.get();
        self.reach.set((o.0.max(r), o.1.max(b)))
    }
    /// Records a fragment and remembers what it gave.
    fn record(&self, f: &Rc<Frag>, x: f32, y: f32, m: &H, key: &Key, go: impl FnOnce()) {
        let n = |v: usize| v as u32;
        let len = || (n(self.placed.borrow().len()), n(self.texts.borrow().len()), n(self.looks.as_ref().map_or(0, |l| l.borrow().len())));
        let (p, t, l) = len();
        let first = n(self.recs.borrow().len());
        let (ink, far) = (self.ink.take(), self.reach.take());
        go();
        let (seen, reach) = (self.ink.get(), self.reach.get());
        self.far(far);
        self.ink.set(match (ink, seen) {
            (Some(a), Some(b)) => Some(a.union(&b)),
            (a, b) => a.or(b),
        });
        let (p1, t1, l1) = len();
        let mut recs = self.recs.borrow_mut();
        // Redoing two boxes costs less than remembering them
        if p1 - p < 3 {
            return;
        }
        f.memo.set(n(recs.len()));
        recs.push(Rec { f: Rc::as_ptr(f), at: [x, y], m: *m, key: *key, grow: self.grow.get(), placed: (p, p1), texts: (t, t1), looks: (l, l1), first, ink: f.ink.get(), seen, reach })
    }
    /// A group (opacity, filter, transform, rank) acts even if it draws nothing itself.
    fn group(&self, f: &Rc<Frag>, r: &Rect, m: &H, whole: bool, by: Option<&(usize, KMask)>) {
        let Some(l) = self.looks.as_ref().filter(|_| by.is_some() || is_ctx(&f.st, false, true) || f.st.z != ZIndex::Auto) else { return };
        use std::hash::{Hash, Hasher};
        let mut h = crate::hash::Quick::default();
        // Clipped as a block when a positioned box escapes from it: the edges mix differently
        whole.hash(&mut h);
        by.map(|b| (b.0, b.1 as u8)).hash(&mut h);
        Rc::as_ptr(&f.st).hash(&mut h);
        r.arr().iter().chain(&m.0).for_each(|v| v.to_bits().hash(&mut h));
        let reads = !f.st.backdrop.is_empty() || !f.st.filter.is_empty() || has_mask(&f.st);
        let node = f.bx.as_ref().and_then(|b| b.node.or(b.of)).unwrap_or(usize::MAX);
        l.borrow_mut().push(Look { sig: h.finish(), skin: None, node, own: Rect::NONE, all: Rect::NONE, deep: 1 | (reads as u8) << 1, placed: false, from: Rc::as_ptr(f) })
    }
    fn look(&self, o: &Op, f: &Rc<Frag>, r: &Rect, m: &H, c: &Clip, own: Rect) {
        let Some(l) = &self.looks else { return };
        use std::hash::{Hash, Hasher};
        let mut h = crate::hash::Quick::default();
        let st = &f.st;
        std::mem::discriminant(o).hash(&mut h);
        if let Op::Text(.., d, base, line) = o {
            (base.0.to_bits(), base.1.to_bits(), *line).hash(&mut h);
            for d in d.iter() {
                (Rc::as_ptr(&d.st), d.base.map(|b| b.to_bits())).hash(&mut h);
                for r in d.run.iter().map(|r| r.borrow()) {
                    r.len.to_bits().hash(&mut h);
                    r.lines.iter().for_each(|l| (l.0, l.1.to_bits(), l.2.to_bits()).hash(&mut h))
                }
            }
        }
        Rc::as_ptr(st).hash(&mut h);
        for v in [r.x, r.y].iter().chain(&m.0).chain(&f.bor).chain(&f.pad) {
            v.to_bits().hash(&mut h)
        }
        c.r.hash(&mut h);
        let flat = matches!(o, Op::Deco(..)) && st.kmask == KMask::None && !st.khole && m.0[1] == 0.0 && m.0[3] == 0.0 && m.0[6] == 0.0 && m.0[7] == 0.0 && f.bor == [0.0; 4] && st.bshadow.is_empty() && st.border_shape.is_none() && st.bimage.src == Img::None && st.bg.iter().all(|l| l.image == Img::None) && st.radius.iter().all(|r| r.0.is_zero() && r.1.is_zero()) && !(st.deco.under || st.deco.over || st.deco.through);
        let skin = flat.then(|| (h.finish(), !st.bgc.is_clear()));
        (r.w.to_bits(), r.h.to_bits()).hash(&mut h);
        match &f.k {
            FK::Text(t) => {
                t.sym.hash(&mut h);
                t.pos.iter().for_each(|p| p.to_bits().hash(&mut h));
                t.gl.iter().for_each(|g| (g.id, t.text.get(g.cl as usize)).hash(&mut h))
            }
            FK::Inline(a, b) => (*a, *b).hash(&mut h),
            _ => {}
        }
        if let Some(b) = &f.bx {
            if let K::Repl(r) = &b.k {
                Rc::as_ptr(r).hash(&mut h)
            }
        }
        if !(f.rules.is_empty() && f.bars.is_empty() && f.cborders.is_empty() && f.cellbg.is_empty()) {
            Rc::as_ptr(f).hash(&mut h)
        }
        let reads = !st.backdrop.is_empty() || !st.filter.is_empty() || !st.mask.is_empty() && has_mask(st);
        let deep = reads || is_ctx(st, false, true) || st.z != ZIndex::Auto || st.clips() || st.order != 0 || st.khole || *st.clip_path != ClipPath::None;
        let node = f.bx.as_ref().and_then(|b| b.node.or(b.of)).unwrap_or(usize::MAX);
        l.borrow_mut().push(Look { sig: h.finish(), skin, node, own, all: own, deep: deep as u8 | (reads as u8) << 1, placed: st.pos != Pos::Static, from: Rc::as_ptr(f) })
    }
    fn link(&self, f: &Rc<Frag>, p: &Rc<Frag>) {
        if self.still {
            return;
        }
        let (f1, p1) = (Rc::as_ptr(f), Rc::as_ptr(p));
        let (run, old) = f.up.get();
        if run != self.run {
            f.up.set((self.run, p1));
            f.ink.set(Rect::NONE);
            return;
        }
        if old == p1 {
            return;
        }
        // The same fragment is used in several columns: it counts for each parent
        let mut m = self.more.borrow_mut();
        let v = m.entry(f1).or_default();
        if !v.contains(&p1) {
            v.push(p1);
            drop(m);
            self.add(p1, f.ink.get())
        }
    }
    /// First element of the document above a fragment.
    fn owner(&self, f: &Frag) -> usize {
        let mut f = f as *const Frag;
        loop {
            // Same lifetime as in `add`
            let (n, (run, p)) = unsafe { ((*f).bx.as_ref().and_then(|b| b.node.or(b.of)), (*f).up.get()) };
            if let Some(n) = n {
                return n;
            }
            if run != self.run || p.is_null() {
                return usize::MAX;
            }
            f = p
        }
    }
    fn add(&self, f: *const Frag, r: Rect) {
        // The fragments live as long as the visited tree, or in `made`
        let (i, (run, p)) = unsafe { (&(*f).ink, (*f).up.get()) };
        if self.still || r.empty() || i.get().has(&r) || run != self.run {
            return;
        }
        i.set(i.get().union(&r));
        self.add(p, r);
        for p in self.more.borrow().get(&f).into_iter().flatten() {
            self.add(*p, r)
        }
    }
}

pub struct Painter<'a> {
    pub l: &'a L<'a>,
    pub res: &'a Res,
    pub g: &'a Glyphs,
    tree: Rc<crate::tree::Tree>,
    /// Ranks of the positioned boxes whose containing block is higher than their parent
    jumps: RefCell<Vec<u32>>,
    escaped: RefCell<HashMap<u64, Vec<ZItem>>>,
    /// Boxes of the positioned ones met, during a measurement
    sizes: RefCell<Option<Vec<Rect>>>,
    /// A positioned box changed context: the records no longer hold
    pub fled: std::cell::Cell<bool>,
    /// Box whose background covers the whole page
    canvas: Option<u64>,
    /// Boxes whose overflow is that of the window
    view: Vec<u64>,
    pub vw: f32,
    pub vh: f32,
    svgs: RefCell<HashMap<(usize, u32, u32), Arc<Pixels>>>,
    pub depth: std::cell::Cell<u32>,
    /// Page background painted inside the effects of the root
    root_bg: RefCell<Option<(H, Rc<Style>, Rect, Rc<Frag>)>>,
    /// The page mixes layers (mix-blend-mode), reads its background (backdrop-filter)
    blends: bool,
    backs: bool,
    /// An element follows a path (offset-path)
    moves: bool,
    tmask: RefCell<Option<Rc<Mask>>>,
    /// Drawing of the border, where a border-area background is seen
    bmask: RefCell<Option<Rc<Mask>>>,
    /// Broken inline box: all its lines end to end, where its images are placed
    strip: std::cell::Cell<Option<Rect>>,
    /// Scrolled area of a box whose background follows the content
    inside: std::cell::Cell<Option<Rect>>,
    /// In a transformed element, a fixed background scrolls like the others
    moved: std::cell::Cell<bool>,
    runs: RefCell<HashMap<(u64, usize), Rc<RefCell<Run>>>>,
    pub probe: Option<Probe>,
    /// Area of the page to paint: the rest is set aside without being visited
    pub zone: std::cell::Cell<Option<Rect>>,
    pub back_blur: f32,
    /// A single element to draw
    pub solo: Option<Solo>,
    /// Layer masks: the mask of each element that has one, itself for the mask
    pub masks: HashMap<usize, (usize, KMask)>,
    /// Holes opened in the page (`-kalka-hole`)
    pub holes: std::collections::HashSet<usize>,
    /// Stop just before the background of this element, and whether it is done
    until: std::cell::Cell<Option<usize>>,
    halted: std::cell::Cell<bool>,
    /// The page background has images
    sheet: bool,
    /// Matrix of the page
    base: std::cell::Cell<H>,
}
/// An element to draw alone: it and its descendants, and the clip of the image.
pub struct Solo {
    pub top: usize,
    pub nodes: std::collections::HashSet<usize>,
    pub clip: Clip,
}
impl Solo {
    fn has(&self, f: &Frag) -> bool {
        f.bx.as_ref().is_some_and(|b| self.nodes.contains(&b.node.or(b.of).unwrap_or(b.src.0 as usize)))
    }
}

thread_local! {
    static SOLID: std::cell::Cell<bool> = const { std::cell::Cell::new(false) };
}
/// True while drawing a layer mask that only looks at shapes.
pub fn solid_on() -> bool {
    SOLID.with(|s| s.get())
}
/// Layer mask of each element: the previous sibling that carries one, up to the next.
fn masked(c: &crate::cascade::Cascade) -> HashMap<usize, (usize, KMask)> {
    let mut o = HashMap::default();
    let st = |n: usize| c.styles.get(n).and_then(|s| s.as_ref());
    for (n, s) in c.styles.iter().enumerate() {
        let how = s.as_ref().map_or(KMask::None, |s| s.kmask);
        // A hidden mask masks nothing
        let on = |n: usize| st(n).is_some_and(|s| s.kmask != KMask::None && !matches!(s.display, Disp::None | Disp::Contents) && s.vis == Vis::Visible);
        let Some(p) = c.dom.parent(n).filter(|_| how != KMask::None && on(n)) else { continue };
        o.insert(n, (n, how));
        let kids = &c.dom.nodes[p].children;
        let at = kids.iter().position(|k| *k == n).unwrap_or(0);
        for &k in kids[at + 1..].iter().take_while(|k| !on(**k)) {
            // A box without rendering gives way to its children
            let mut v = vec![k];
            while let Some(k) = v.pop() {
                match st(k) {
                    Some(s) if s.display == Disp::Contents => v.extend(&c.dom.nodes[k].children),
                    Some(_) => drop(o.insert(k, (n, how))),
                    None => {}
                }
            }
        }
    }
    o
}
/// The same drawing, filled, for a mask that only looks at shapes. Nothing if it does not change.
fn bold(o: &Op) -> Option<Op> {
    let black = |c: &Color| if c.is_clear() { *c } else { Color::BLACK };
    let of = |f: &Rc<Frag>, fill: bool| {
        let mut s = (*f.st).clone();
        if fill {
            s.bgc = Color::BLACK
        }
        s.bg = Rc::default();
        s.bshadow = Rc::default();
        s.tshadow = Rc::default();
        s.color = black(&s.color);
        s.fill_color = s.fill_color.as_ref().map(black);
        for b in s.border.iter_mut() {
            b.c = b.c.as_ref().map(black)
        }
        s.bimage = Style::default().bimage.clone();
        let mut g = Frag::new(f.bx.clone(), Rc::new(s), f.k.clone());
        (g.w, g.h, g.bor, g.pad, g.base) = (f.w, f.h, f.bor, f.pad, f.base);
        Rc::new(g)
    };
    Some(match o {
        Op::Deco(f, x, y, c) => {
            // An empty mask counts by its shape
            let empty = f.st.kmask != KMask::None && f.kids.is_empty() && matches!(f.k, FK::Box);
            Op::Deco(of(f, has_bg(&f.st) || empty), *x, *y, c.clone())
        }
        Op::Text(f, x, y, c, d, a, b) => Op::Text(of(f, false), *x, *y, c.clone(), d.clone(), *a, *b),
        Op::Repl(f, x, y, c) if !matches!(&f.bx.as_ref()?.k, K::Repl(r) if matches!(r.k, RK::Svg(_))) => Op::Deco(of(f, true), *x, *y, c.clone()),
        _ => return None,
    })
}

/// From the border edge to that of the requested box.
fn inset_of(f: &Frag, b: BoxRef) -> [f32; 4] {
    match b {
        BoxRef::Border => [0.0; 4],
        BoxRef::Content => std::array::from_fn(|i| f.bor[i] + f.pad[i]),
        _ => f.bor,
    }
}
/// Joins the lines of a same filtered element: the filter sees them together.
fn lines(v: Vec<ZItem>) -> Vec<ZItem> {
    let mut o: Vec<ZItem> = Vec::with_capacity(v.len());
    for i in v {
        if let (Z::Ctx(c), Some(Z::Ctx(p))) = (&i.w, o.last().map(|p| &p.w)) {
            let id = |c: &Ctx| c.f.bx.as_ref().map(|b| b.id).filter(|_| matches!(c.f.k, FK::Inline(..)) && (!c.f.st.filter.is_empty() || c.f.st.opacity < 1.0));
            if id(c).is_some() && id(c) == id(p) {
                let (Z::Ctx(c), Some(Z::Ctx(p))) = (i.w, o.last_mut().map(|p| &mut p.w)) else { continue };
                p.more.push(*c);
                continue;
            }
        }
        o.push(i)
    }
    o
}
pub fn is_ctx(st: &Style, item: bool, inline: bool) -> bool {
    (st.z != ZIndex::Auto && (st.pos != Pos::Static || item))
        || st.opacity < 1.0
        || matches!(st.pos, Pos::Fixed | Pos::Sticky)
        || st.blend != Blend::Normal
        || st.isolate == Isolation::Isolate
        || !st.filter.is_empty()
        || !st.backdrop.is_empty()
        || *st.clip_path != ClipPath::None
        || has_mask(st)
        || st.will_sc
        || st.will_cb & 16 != 0
        || st.will_cb & 8 != 0 && (st.pos != Pos::Static || item)
        || st.ctype & 3 != 0 && false
        || (!inline && (st.has_transform() || st.perspective.is_some() || st.preserve3d || st.contain & 6 != 0))
}
/// The whole area of a layer, in the box's space.
pub fn everywhere(h: &H, l: &Layer) -> Option<Rect> {
    let b = l.bounds().map(|v| v as f32);
    Some(Rect::new(b[0], b[1], b[2] - b[0], b[3] - b[1]).map(&h.inv()?))
}
/// Adds a mask layer to those below.
pub fn mask_with(acc: &mut Option<Layer>, mut k: Layer, comp: MaskComp, lum: bool) {
    if lum {
        for p in k.px.chunks_exact_mut(4) {
            let v = (0.2126 * p[0] as f32 + 0.7152 * p[1] as f32 + 0.0722 * p[2] as f32 + 0.5) as u8;
            p.copy_from_slice(&[v; 4])
        }
    }
    let Some(a) = acc else { return *acc = Some(k) };
    for (d, s) in a.px.chunks_exact_mut(4).zip(k.px.chunks_exact(4)) {
        let (x, y) = (s[3] as u32, d[3] as u32);
        let v = match comp {
            MaskComp::Add => x + y - x * y / 255,
            MaskComp::Subtract => x * (255 - y) / 255,
            MaskComp::Intersect => x * y / 255,
            MaskComp::Exclude => (x * (255 - y) + y * (255 - x)) / 255,
        };
        d[3] = v.min(255) as u8
    }
}
/// End of the content of a box, to the right and to the bottom.
fn far(f: &Frag) -> (f32, f32) {
    f.kids.iter().filter(|k| !k.f.hide).fold((0.0, 0.0), |a: (f32, f32), k| {
        let b = if k.f.st.scrolls() { (0.0, 0.0) } else { far(&k.f) };
        (a.0.max(k.x + k.f.w.max(b.0)), a.1.max(k.y + k.f.h.max(b.1)))
    })
}
/// The lines of an inline box placed end to end.
fn strip(f: &Frag, r: &Rect) -> Option<Rect> {
    let z = &f.rules.first().filter(|_| matches!(f.k, FK::Inline(..)))?.0;
    Some(if f.st.wm.vertical() { Rect::new(r.x, r.y - z.x, r.w, z.w) } else { Rect::new(r.x - z.x, r.y, z.w, r.h) })
}
/// Its first line, from which clip-path is measured.
fn first_line(f: &Frag, r: &Rect) -> Rect {
    f.rules.get(1).filter(|_| matches!(f.k, FK::Inline(..))).map_or(*r, |z| z.0.off(r.x, r.y))
}
fn has_mask(st: &Style) -> bool {
    st.mask.iter().any(|m| m.image != Img::None) || st.mask_border.src != Img::None
}
fn has_bg(s: &Style) -> bool {
    !s.bgc.is_clear() || s.bg.iter().any(|l| l.image != Img::None)
}
/// A decoration that paints nothing.
fn blank(o: &Op) -> bool {
    matches!(o, Op::Deco(f, ..) if !has_bg(&f.st) && f.st.bshadow.is_empty() && f.st.border.iter().all(|b| b.width() <= 0.0) && f.st.border_shape.is_none())
}
fn full(c: &Clip) -> Clip {
    Clip { r: c.r, m: None }
}

fn bullet(a: f32, asc: f32) -> Rect {
    let t = (a * 2.0 / 3.0).trunc();
    let w = ((t + 1.0) / 2.0).trunc();
    Rect::new(1.0, asc - a + (3.0 * (a - t) / 2.0).trunc(), w, w)
}
/// Disc, or circle whose stroke sticks out by half a pixel.
fn round(r: &Rect, k: u8) -> Path {
    let e = ellipse(r.x + r.w / 2.0, r.y + r.h / 2.0, r.w / 2.0, r.h / 2.0);
    if k == 0 { e } else { stroke(&e, &Stroke::new(1.0), 2.0) }
}
/// Outline of a marker in the line's space. `a`: ascent of the font, `asc`: of the piece.
pub fn symbol(st: &Style, a: f32, asc: f32, k: u8) -> Path {
    let v = st.wm.vertical();
    let asc = if v { a } else { asc };
    let r = bullet(a, asc);
    match k {
        0 | 1 => round(&r, k),
        2 => vec![Seg::M(r.x, r.y), Seg::L(r.r(), r.y), Seg::L(r.r(), r.b()), Seg::L(r.x, r.b()), Seg::Z],
        _ => {
            let s = crate::style::q(st.font_size * 0.66);
            let y = asc - s;
            let v: [(f32, f32); 3] = match (k == 3, st.rtl()) {
                // Open: in the block direction
                (true, _) if st.wm == Wm::Vlr => [(0.0, 1.0), (0.5, 0.14), (1.0, 1.0)],
                (true, _) if v => [(0.0, 0.0), (0.5, 0.86), (1.0, 0.0)],
                (true, _) => [(0.0, 0.07), (0.5, 0.93), (1.0, 0.07)],
                (_, true) if v => [(0.93, 0.0), (0.07, 0.5), (0.93, 1.0)],
                _ if v && !st.rtl() => [(0.07, 0.0), (0.93, 0.5), (0.07, 1.0)],
                (_, true) => [(1.0, 0.0), (0.14, 0.5), (1.0, 1.0)],
                _ => [(0.0, 0.0), (0.86, 0.5), (0.0, 1.0)],
            };
            let v = v.map(|p| (p.0 * s, y + p.1 * s));
            vec![Seg::M(v[0].0, v[0].1), Seg::L(v[1].0, v[1].1), Seg::L(v[2].0, v[2].1), Seg::Z]
        }
    }
}

impl<'a> Painter<'a> {
    pub fn new(l: &'a L<'a>, res: &'a Res, g: &'a Glyphs, root: &B, depth: u32) -> Painter<'a> {
        let tree = l.tree(root);
        let dom = l.c.dom;
        // Background and overflow go from the root (or body) to the page
        let mut canvas = None;
        let mut view = vec![];
        let clips = |s: &Style| s.ovx != Overflow::Visible || s.ovy != Overflow::Visible;
        let body = root.node.filter(|n| dom.is_html(*n, "html")).and_then(|r| dom.nodes[r].children.iter().copied().find(|c| dom.is_html(*c, "body")));
        fn by_node(b: &B, n: usize) -> Option<u64> {
            if b.node == Some(n) {
                return Some(b.id);
            }
            b.kids.iter().find_map(|k| by_node(k, n))
        }
        let bid = body.and_then(|n| by_node(root, n)).and_then(|id| tree.up(id).map(|p| (id, p.1.clone())));
        if has_bg(&root.st) {
            canvas = Some(root.id)
        } else if let Some((id, s)) = &bid {
            if has_bg(s) && root.st.contain == 0 && s.contain == 0 {
                canvas = Some(*id)
            }
        }
        let pictures = |s: &Style| s.bg.iter().any(|l| l.image != Img::None);
        let sheet = match (canvas, &bid) {
            (Some(c), _) if c == root.id => pictures(&root.st),
            (Some(_), Some((_, s))) => pictures(s),
            _ => false,
        };
        if clips(&root.st) {
            view.push(root.id)
        } else if let Some((id, s)) = &bid {
            if clips(s) && root.st.contain == 0 && s.contain == 0 {
                view.push(*id)
            }
        }
        let (mut blends, mut backs, mut back_blur, mut masks, mut moves) = (false, false, 0f32, false, false);
        // Many elements share their style: each one is read only once, or nearly
        let mut seen = [std::ptr::null(); 256];
        for s in l.c.styles.iter().flatten().chain(l.c.pseudo.values()) {
            let p = Rc::as_ptr(s);
            if std::mem::replace(&mut seen[(p as usize >> 5) % 251], p) == p {
                continue;
            }
            blends |= s.blend != Blend::Normal;
            moves |= s.offset_path.is_some();
            masks |= s.kmask != KMask::None;
            for f in s.backdrop.iter() {
                backs = true;
                if let Filter::Blur(b) = f {
                    back_blur = back_blur.max(b * 3.0)
                }
            }
        }
        Painter { l, res, g, tree, jumps: RefCell::default(), escaped: RefCell::default(), sizes: RefCell::default(), fled: Default::default(), canvas, view, vw: l.vw, vh: l.vh, svgs: RefCell::default(), depth: depth.into(), tmask: RefCell::default(), bmask: RefCell::default(), strip: Default::default(), inside: Default::default(), moved: Default::default(), runs: RefCell::default(), root_bg: RefCell::default(), blends, backs, moves, probe: None, zone: Default::default(), back_blur, solo: None, masks: if masks { masked(l.c) } else { HashMap::default() }, base: H::ID.into(), holes: Default::default(), until: None.into(), halted: false.into(), sheet }
    }

    /// Does the page background have images?
    pub fn canvas_images(&self) -> bool {
        self.sheet
    }
    fn up(&self, id: u64) -> Option<&(u64, Rc<Style>, bool)> {
        self.tree.up(id)
    }
    /// Is a cell, or its row, painted after the borders of its table?
    fn lifted(&self, b: &Bx) -> bool {
        let mut u = self.up(b.id);
        while let Some((over, s, _)) = u.filter(|u| matches!(u.1.display, Disp::Cell | Disp::Row | Disp::RowGroup | Disp::HeaderGroup | Disp::FooterGroup)) {
            if s.pos != Pos::Static || is_ctx(s, false, false) {
                return true;
            }
            u = self.up(*over)
        }
        false
    }
    fn rank(&self, f: &Frag) -> (u32, u32) {
        f.bx.as_ref().map_or((0, 0), |b| self.tree.rank(b.id))
    }
    /// Erases the leftovers of the previous drawing.
    /// Stops the next drawing just before the background of this element.
    pub fn stop_at(&self, n: Option<usize>) {
        self.until.set(n);
        self.halted.set(false)
    }
    pub fn reset(&self) {
        self.runs.borrow_mut().clear();
        self.escaped.borrow_mut().clear();
        self.jumps.borrow_mut().clear();
        self.root_bg.borrow_mut().take();
        self.tmask.borrow_mut().take();
    }
    /// Paints the page in a layer; `m` places the page, `clip` limits it.
    pub fn page(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: &Clip) {
        let c = self.l.c;
        if self.probe.is_none() && self.solo.is_none() && c.dom.root().is_some_and(|r| c.dom.is_html(r, "html") && c.styles[r].as_ref().is_some_and(|s| s.dark)) {
            // Dark theme: the page starts from a dark background
            let c = clip.cut(out.bounds());
            out.rect(c.r, &c, &solid(&Color::rgb8(0x12, 0x12, 0x12)), Blend::Normal)
        }
        if self.blends && self.probe.is_none() {
            // The root group is isolated from the white of the window
            let mut l = Layer::new(clip.cut(out.bounds()).r);
            let c = Clip { r: l.bounds(), m: None };
            self.page2(&mut l, f, x, y, m, &c);
            return out.compose(&l, clip, 1.0, Blend::Normal);
        }
        self.page2(out, f, x, y, m, clip)
    }
    /// Decodes ahead, on several cores, the photos that the area will show, each at the size where it will be seen.
    pub fn warm(&self, f: &Rc<Frag>, scale: f32) {
        let Some(z) = self.zone.get().filter(|_| self.res.photos()) else { return };
        let mut v: Vec<(Arc<crate::photos::Photo>, usize)> = vec![];
        // A badly guessed size (element enlarged by a transform) costs one more decoding, nothing else
        let mut add = |i: &Image, st: &Style, size: &dyn Fn(f32, f32) -> (f32, f32)| {
            let Image::Bitmap(b) = i else { return };
            let Some(p) = b.photo() else { return };
            let l = if st.img_render == ImgRender::Pixelated {
                0
            } else {
                let (sx, sy) = size(b.w as f32, b.h as f32);
                crate::photos::level(b.w, b.h, sx * scale, sy * scale)
            };
            match v.iter_mut().find(|o| Arc::ptr_eq(&o.0, p)) {
                Some(o) => o.1 = o.1.min(l),
                None => v.push((p.clone(), l)),
            }
        };
        let mut todo = vec![f];
        while let Some(f) = todo.pop() {
            if let Some(K::Repl(r)) = f.bx.as_ref().map(|b| &b.k) {
                if let RK::Img(i) = &r.k {
                    add(i, &f.st, &|w, h| {
                        let (x, y) = (f.w / w, f.h / h);
                        match f.st.fit {
                            Fit::Fill => (x, y),
                            Fit::Cover => (x.max(y), x.max(y)),
                            Fit::Contain => (x.min(y), x.min(y)),
                            _ => (1.0, 1.0),
                        }
                    })
                }
            }
            for l in f.st.bg.iter().chain(f.st.mask.iter()) {
                if let Img::Url(u) = &l.image {
                    if let Some(i) = self.res.images.borrow().get(&**u).and_then(|i| i.as_ref()) {
                        add(i, &f.st, &|w, h| {
                            let (x, y) = (f.w / w, f.h / h);
                            match &l.size {
                                BgSize::Cover => (x.max(y), x.max(y)),
                                BgSize::Contain => (x.min(y), x.min(y)),
                                BgSize::Len(a, b) => {
                                    let a = a.as_ref().map(|a| a.get(f.w) / w);
                                    let b = b.as_ref().map(|b| b.get(f.h) / h);
                                    (a.or(b).unwrap_or(1.0), b.or(a).unwrap_or(1.0))
                                }
                            }
                        })
                    }
                }
            }
            todo.extend(f.kids.iter().map(|k| &k.f).filter(|k| k.ink.get().meets(&z)))
        }
        v.retain(|(p, l)| !p.has(*l));
        crate::photos::Photo::warm(&v)
    }
    fn page2(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: &Clip) {
        self.base.set(*m);
        let vp = Rect::new(0.0, 0.0, self.vw, self.vh);
        let env = Env { line: 0, clip: clip.clone(), decos: Rc::default(), persp: None, p3d: false, par: None, cb: vp, cbh: true, cdir: f.st.dir, cwm: f.st.wm, port: vp, cur: 0, inside: self.solo.as_ref().is_none_or(|s| s.has(f)), lbase: 0.0, itop: 0.0, flow: 0, base: clip.clone(), cols: Rc::default(), split: false, room: None };
        if let Some(c) = self.canvas {
            // The background is aligned on the root box
            if let Some(s) = self.find(f, c, x, y).filter(|s| self.solo.as_ref().is_none_or(|o| o.has(&s.0))) {
                let (x, y, f) = f.kids.first().map(|k| (x + k.x, y + k.y, &k.f)).unwrap_or((x, y, f));
                let r = Rect::new(x, y, f.w, f.h);
                // The transform of the root does not touch the canvas background
                let mm = *m;
                let rs = &f.st.clone();
                if rs.opacity < 1.0 || !rs.filter.is_empty() || *rs.clip_path != ClipPath::None || has_mask(rs) {
                    *self.root_bg.borrow_mut() = Some((mm, s.0.st.clone(), r, f.clone()))
                } else {
                    self.canvas_bg(out, &mm, clip, &s.0.st, &r, f)
                }
            }
        }
        let mut z = vec![];
        self.item(f, x, y, env, None, &mut z);
        self.zs(out, z, &M4_of(m), &|_| true)
    }
    fn find(&self, f: &Rc<Frag>, id: u64, x: f32, y: f32) -> Option<(Rc<Frag>, f32, f32)> {
        if f.bx.as_ref().is_some_and(|b| b.id == id) {
            return Some((f.clone(), x, y));
        }
        f.kids.iter().find_map(|k| self.find(&k.f, id, x + k.x, y + k.y))
    }

    // ------------------------------------------------------------ collection
    /// A child fragment: puts it in the right list.
    fn child(&self, p: &Rc<Frag>, k: &Kid, x: f32, y: f32, env: &Env, sub: &mut Sub, zs: &mut Vec<ZItem>) {
        let f = &k.f;
        // The top of the box that carries a text falls on a whole pixel: the lines keep a regular step
        let y = if matches!(f.k, FK::Text(_)) { y + (env.itop + 0.5).floor() - env.itop } else { y };
        let (x, y) = (x + k.x, y + k.y);
        if let Some(b) = &self.probe {
            b.link(f, p)
        } else if let Some(z) = self.zone.get() {
            // A line is painted whole: its strokes are measured on all of its text
            if !matches!(p.k, FK::Line | FK::Inline(..)) && !matches!(f.k, FK::Text(_) | FK::Inline(..)) && !f.ink.get().meets(&z) {
                return;
            }
        }
        let mut enter = None;
        if let Some(s) = self.solo.as_ref().filter(|s| !env.inside && s.has(f)) {
            // The clips of its parents do not count
            let mut e = env.clone();
            e.inside = true;
            e.base = s.clip.clone();
            e.clip = s.clip.clone();
            if !e.cols.is_empty() {
                e.refit(&self.cur_m(), self.probe.is_some())
            }
            enter = Some(e)
        }
        let env = enter.as_ref().unwrap_or(env);
        let same = f.bx.as_ref().zip(p.bx.as_ref()).is_some_and(|(a, b)| a.id == b.id) && matches!(p.k, FK::Bare);
        let mut lone = None;
        // Unbreakable: painted whole, unclipped, in the column where it starts
        let wm = p.st.wm;
        let tall = env.cols.last().is_some_and(|(_, t)| {
            let (o, h, ch) = if wm.vertical() { (if wm.flipped() { t.r() - x - f.w } else { x - t.x }, f.w, t.w) } else { (y - t.y, f.h, t.h) };
            match f.k {
                // Across an edge (drop cap, trimmed edge): each column shows its part
                FK::Line => h > ch + 0.02 || !(o < -0.02 && o + h > 0.02 || o < ch - 0.02 && o + h > ch + 0.02),
                // Entirely in one column, content included: its shadow and outline overflow it freely
                FK::Box => !f.bx.as_ref().is_some_and(|b| b.oof()) && o > -0.02 && o < ch - 0.02 && h > 0.02 && o + h <= ch + 0.02 && holds(f, wm, (-o, ch - o)),
                _ => false,
            }
        });
        if !env.cols.is_empty() && (tall || !matches!(f.k, FK::Inline(..)) && f.bx.as_ref().is_some_and(|b| self.l.mono(b, wm))) {
            let r = Rect::new(x, y, f.w, f.h);
            for (z, t) in env.cols.iter() {
                let (a, ch) = if wm.vertical() { (if wm.flipped() { t.r() - r.r() } else { r.x - t.x }, t.w) } else { (r.y - t.y, t.h) };
                // Empty at the edge of a column: its content overflows the one that ends there
                let flat = if wm.vertical() { f.w } else { f.h } < 0.02;
                let first = if wm.vertical() { z.x } else { z.y } < -1e5;
                if flat && (a < 0.02 && !first || a > ch + 0.02) || !flat && a > ch - 0.02 || a < -0.02 {
                    return;
                }
            }
            let mut e = env.clone();
            e.cols = Rc::default();
            e.split = true;
            e.refit(&self.cur_m(), self.probe.is_some());
            lone = Some(e)
        }
        let env = lone.as_ref().unwrap_or(env);
        let own = matches!(f.k, FK::Box | FK::Repl | FK::Inline(..)) || (matches!(f.k, FK::Bare) && f.bx.is_some()) || matches!(&f.k, FK::Text(t) if t.sym.is_some() && false);
        if same || !own {
            return self.collect(f, x, y, env, sub, zs, true);
        }
        let Some(b) = &f.bx else { return self.collect(f, x, y, env, sub, zs, true) };
        let st = &f.st;
        let mut env = env.clone();
        let inline = matches!(f.k, FK::Inline(..));
        let (mut x, mut y) = (x, y);
        if !b.wrap.is_empty() && !(p.bx.is_none() && matches!(p.k, FK::Bare)) {
            // Block that came out of an inline box: it keeps the offset and effects of this box
            for w in b.wrap.iter().filter(|w| w.st.pos == Pos::Relative) {
                let o = self.l.rel_offset(&w.st, env.cb.w, if env.cbh { Some(env.cb.h) } else { None }, env.cwm, env.cdir);
                x += o.0;
                y += o.1;
                env.shift(&self.cur_m(), o, self.probe.is_some())
            }
            if let Some(w) = b.wrap.iter().rev().filter(|w| self.solo.as_ref().is_none_or(|s| w.node.is_some_and(|n| s.nodes.contains(&n)))).find(|w| !b.oof() && (is_ctx(&w.st, false, true) || w.st.pos == Pos::Relative)) {
                let mut g = Frag::new(None, w.st.clone(), FK::Bare);
                g.w = f.w;
                g.h = f.h;
                g.kids.push(Kid { x: 0.0, y: 0.0, f: f.clone() });
                let ctx = is_ctx(&w.st, false, true);
                let g = Rc::new(g);
                if let Some(b) = &self.probe {
                    b.made.borrow_mut().push(g.clone());
                    b.link(&g, p)
                }
                return self.item(&g, x, y, env, Some(ctx), zs);
            }
        }
        let item = !b.oof() && (p.st.display.is_flex() || p.st.display.is_grid()) && matches!(p.k, FK::Box);
        if b.floating() && !item {
            // A float follows the offset of the inline boxes that contain it
            let mut id = b.id;
            while let Some((q, _, _)) = self.up(id) {
                let Some((_, s, _)) = self.up(*q).filter(|u| u.1.display == Disp::Inline) else { break };
                if s.pos == Pos::Relative {
                    let o = self.l.rel_offset(s, env.cb.w, if env.cbh { Some(env.cb.h) } else { None }, env.cwm, env.cdir);
                    x += o.0;
                    y += o.1;
                    env.shift(&self.cur_m(), o, self.probe.is_some())
                }
                id = *q
            }
        }
        if st.pos == Pos::Relative && !b.oof() {
            let o = self.l.rel_offset(st, env.cb.w, if env.cbh { Some(env.cb.h) } else { None }, env.cwm, env.cdir);
            x += o.0;
            y += o.1;
            env.shift(&self.cur_m(), o, self.probe.is_some())
        } else if st.pos == Pos::Sticky {
            let o = sticky(st, &Rect::new(x, y, f.w, f.h), &env);
            x += o.0;
            y += o.1
        }
        if (env.persp.is_some() || env.p3d) && !self.near3d(b, env.par) {
            env.persp = None;
            env.p3d = false
        }
        let ctx = is_ctx(st, item, inline) || b.root && (st.border.iter().any(|b| b.width() > 0.0) || !st.bshadow.is_empty()) || b.node.is_some_and(|n| self.masks.contains_key(&n));
        // A positioned box can belong to a context located between it and its containing block
        if b.oof() {
            env.decos = Rc::default();
            if let Some(pid) = p.bx.as_ref().map(|b| b.id) {
                let mut id = b.id;
                // `clip` also cuts those whose containing block is higher
                while let Some((q, _, _)) = self.up(id).filter(|u| u.0 != pid) {
                    if let Some(c) = self.up(*q).filter(|u| u.1.is_abs()).and_then(|u| u.1.clip) {
                        let o = p.kids.iter().find(|k| Rc::ptr_eq(&k.f, f)).map(|k| (x - k.x, y - k.y));
                        if let Some((o, r)) = o.zip(spot(p, *q)) {
                            env.clip = self.clip_rect(&env.clip, &clip_box(c, &Rect::new(r.x + o.0, r.y + o.1, r.w, r.h)));
                            env.base = env.clip.clone()
                        }
                    }
                    id = *q
                }
                let mut id = b.id;
                let mut found = None;
                while let Some((q, _, _)) = self.up(id) {
                    if *q == pid {
                        if id != b.id {
                            self.jumps.borrow_mut().push(self.rank(f).0)
                        }
                        if let Some(s) = found {
                            let mut z = vec![];
                            self.item(f, x, y, env, Some(ctx), &mut z);
                            self.fled.set(true);
                            if let Some(b) = &self.probe {
                                b.runaway.borrow_mut().entry(s).or_default().push(f.clone())
                            }
                            self.escaped.borrow_mut().entry(s).or_default().extend(z);
                            return;
                        }
                        break;
                    }
                    if found.is_none() {
                        if let Some((_, s, it)) = self.up(*q) {
                            if is_ctx(s, *it, s.display == Disp::Inline) {
                                found = Some(*q)
                            }
                        }
                    }
                    id = *q
                }
            }
        }
        if ctx || st.pos != Pos::Static {
            return self.item(f, x, y, env, Some(ctx), zs);
        }
        if b.floating() && !item {
            env.decos = Rc::default();
            // The effects of the inline box that contains it apply to it too
            let mut id = b.id;
            while let Some((q, _, _)) = self.up(id) {
                let Some((_, s, _)) = self.up(*q).filter(|u| u.1.display == Disp::Inline) else { break };
                if s.pos == Pos::Relative && !is_ctx(s, false, true) {
                    return self.item(f, x, y, env, Some(false), zs);
                }
                if is_ctx(s, false, true) {
                    self.jumps.borrow_mut().push(self.rank(f).0);
                    let mut z = vec![];
                    self.item(f, x, y, env, Some(false), &mut z);
                    self.fled.set(true);
                    if let Some(b) = &self.probe {
                        b.runaway.borrow_mut().entry(*q).or_default().push(f.clone())
                    }
                    self.escaped.borrow_mut().entry(*q).or_default().extend(z);
                    return;
                }
                id = *q
            }
            sub.floats.push(self.gather(f, x, y, env, zs));
            return;
        }
        if item || (!inline && b.inline_level() && !matches!(f.k, FK::Bare) || (matches!(f.k, FK::Bare) && b.inline_level() && st.display.table_part() == false && st.display != Disp::Inline)) {
            if !item || !st.display.table_part() {
                if !item || true {
                    if st.faux {
                        // The underline of a line goes through an inline button and aligns on its text
                        env.decos = Rc::new(env.decos.iter().map(|d| Deco1 { base: None, font: None, from: None, ..d.clone() }).collect())
                    } else if b.inline_level() {
                        env.decos = Rc::default()
                    }
                }
            }
            sub.inl.push(Op::Sub(self.gather(f, x, y, env, zs)));
            return;
        }
        // A block placed in an inline box keeps its decorations
        if b.wrap.iter().any(|w| w.st.deco.under || w.st.deco.over || w.st.deco.through) {
            let mut v = (*env.decos).clone();
            v.extend(b.wrap.iter().filter(|w| w.st.deco.under || w.st.deco.over || w.st.deco.through).map(|w| Deco1 { st: w.st.clone(), base: None, font: None, run: None, from: None }));
            env.decos = Rc::new(v)
        }
        self.collect(f, x, y, &env, sub, zs, true)
    }
    /// Is box `par` the parent of `b` in the document, skipping anonymous boxes?
    fn near3d(&self, b: &Bx, par: Option<usize>) -> bool {
        if !b.wrap.is_empty() {
            return false;
        }
        if !b.oof() {
            return true;
        }
        let dom = &self.l.c.dom;
        match (b.node, par) {
            (Some(n), Some(p)) if n != p => {
                let mut u = dom.parent(n);
                while let Some(k) = u.filter(|k| *k != p && self.l.c.styles.get(*k).and_then(|s| s.as_ref()).is_some_and(|s| s.display == Disp::Contents)) {
                    u = dom.parent(k)
                }
                u == Some(p)
            }
            _ => true,
        }
    }
    /// For a dry run: records a text that the current column does not show.
    fn beyond(&self, f: &Rc<Frag>, x: f32, y: f32, env: &Env) {
        let Some(b) = self.probe.as_ref().filter(|_| !env.cols.is_empty()) else { return };
        let v = f.st.wm.vertical();
        let (cx, cy) = (x + f.w / 2.0, y + f.h / 2.0);
        if env.cols.iter().any(|(_, t)| if v { cx < t.x || cx >= t.r() } else { cy < t.y || cy >= t.b() }) {
            b.out.borrow_mut().insert((Rc::as_ptr(f) as usize, x.to_bits(), y.to_bits()));
        }
    }
    fn item(&self, f: &Rc<Frag>, x: f32, y: f32, env: Env, ctx: Option<bool>, zs: &mut Vec<ZItem>) {
        // A transform other than a translation, an announced one or a painting containment starts from a whole pixel:
        // the fraction of the place is lost
        let (x, y, slip) = if !matches!(f.k, FK::Inline(..)) && (f.st.has_transform() && !self.slides(f) || f.st.will_cb & 32 != 0 || f.st.contain & 4 != 0) {
            let (a, b) = ((x + 0.5).floor(), (y + 0.5).floor());
            (a, b, (a - x, b - y))
        } else {
            (x, y, (0.0, 0.0))
        };
        // z-index only applies to positioned boxes and to flex or grid children
        let z = match f.st.z {
            ZIndex::N(n) if f.st.pos != Pos::Static || f.bx.as_ref().and_then(|b| self.up(b.id)).is_some_and(|u| u.2) => n,
            _ => 0,
        };
        let o = self.rank(f).0 as usize;
        if ctx.unwrap_or(true) {
            zs.push(ZItem { z, o, w: Z::Ctx(Box::new(Ctx { f: f.clone(), x, y, slip, env, more: vec![] })) });
            return;
        }
        if let Some(v) = self.sizes.borrow_mut().as_mut() {
            v.push(Rect::new(x, y, f.w, f.h))
        }
        let i = zs.len();
        zs.push(ZItem { z, o, w: Z::Hole });
        let near = env.persp.is_none() && !env.p3d;
        let mut inner = vec![];
        let mut s = self.gather(f, x, y, env, &mut inner);
        // Positioned boxes without a rank follow their parent: a block in one piece
        if near && s.mark.is_some() {
            s.after = inner.into()
        } else {
            zs.extend(inner)
        }
        zs[i].w = Z::Sub(s)
    }
    /// Sorts a fragment that is painted as a block.
    fn gather(&self, f: &Rc<Frag>, x: f32, y: f32, env: Env, zs: &mut Vec<ZItem>) -> Sub {
        let mut s = Sub::default();
        let key = self.probe.as_ref().filter(|b| b.looks.is_some() && f.bx.is_some()).and_then(|b| Some((b, Key::of(&env, false)?)));
        let mark = |key, late| Some(Box::new(Mark { f: f.clone(), x, y, key, late }));
        if let Some((b, key)) = key {
            if b.known(f, x, y).is_some_and(|(o, i)| o.recs[i].key == key) {
                s.mark = mark(key, Some(env));
                return s;
            }
        }
        let n = zs.len();
        self.collect(f, x, y, &env, &mut s, zs, false);
        if let Some((_, key)) = key.filter(|_| zs.len() == n || n == 0 && f.st.pos != Pos::Static && zs.iter().all(|z| z.z == 0)) {
            s.mark = mark(key, None)
        }
        s
    }
    /// Sorts the decoration and children of a fragment. `flow`: it shares its parent's list.
    fn collect(&self, f: &Rc<Frag>, x: f32, y: f32, env: &Env, sub: &mut Sub, zs: &mut Vec<ZItem>, flow: bool) {
        let st = &f.st;
        let vis = st.vis == Vis::Visible && !f.hide && env.inside;
        let id = f.bx.as_ref().map(|b| b.id).unwrap_or(0);
        let mut env = env.clone();
        let own = matches!(f.k, FK::Box | FK::Repl | FK::Inline(..));
        let ctl = f.bx.as_ref().and_then(|b| b.ctl).filter(|_| matches!(f.k, FK::Box));
        if let Some(c) = st.clip.filter(|_| st.is_abs() && own && st.filter.is_empty()) {
            // Applied in the page's space: the matrix is set later
            env.clip = self.clip_rect(&env.clip, &clip_box(c, &Rect::new(x, y, f.w, f.h)));
            env.base = env.clip.clone()
        }
        // Pieces with repeated edges: each one is drawn whole, only in its column
        let bits = if vis && st.box_deco_clone && !env.cols.is_empty() { L::pieces(f) } else { vec![] };
        for (p, l) in &bits {
            let mut g = Rc::try_unwrap(dup(f)).ok().unwrap();
            g.kids = Default::default();
            let (mut dx, mut dy) = (0.0, *p);
            if st.wm.vertical() {
                (dx, dy) = (if st.wm.flipped() { f.w - p - l } else { *p }, 0.0);
                g.w = *l
            } else {
                g.h = *l
            }
            let r = Rect::new(x + dx, y + dy, g.w, g.h);
            if let Some(c) = env.whole(&r, st.wm.vertical()) {
                let g = Rc::new(g);
                let op = Op::Deco(g.clone(), r.x, r.y, c.clone());
                if flow { sub.bgs.push(op) } else { sub.own.push(op) }
                if st.outline.width() > 0.0 || st.outline_auto {
                    sub.outl.push(Op::Outline(g, r.x, r.y, c))
                }
            }
        }
        if vis && own && bits.is_empty() && let Some(clip) = env.whole(&Rect::new(x, y, f.w, f.h), st.wm.vertical()) {
            if let Some(b) = self.probe.as_ref().filter(|_| !env.cols.is_empty()) {
                let (r, p) = (Rect::new(x, y, f.w, f.h), env.piece(Rect::new(x, y, f.w, f.h)));
                let p = if st.wm.vertical() { Rect::new(p.x, r.y, p.w, r.h) } else { Rect::new(r.x, p.y, r.w, p.h) };
                b.cuts.borrow_mut().insert((Rc::as_ptr(f) as usize, x.to_bits(), y.to_bits()), p);
            }
            // The background stops with the content when the bottom edge went alone into the next column
            let clip = match env.cols.last().filter(|_| f.cut > 0.0 && matches!(f.k, FK::Box)) {
                Some((_, t)) => {
                    let e = if !st.wm.vertical() { y + f.cut } else if st.wm.flipped() { x + f.w - f.cut } else { x + f.cut };
                    let r = if !st.wm.vertical() { Rect::new(-1e6, -1e6, 2e6, e + 1e6) } else if st.wm.flipped() { Rect::new(e, -1e6, 1e6, 2e6) } else { Rect::new(-1e6, -1e6, e + 1e6, 2e6) };
                    let inside = if st.wm.vertical() { e > t.x + 0.01 && e < t.r() - 0.01 } else { e > t.y + 0.01 && e < t.b() - 0.01 };
                    if inside { self.clip_rect(&clip, &r) } else { clip }
                }
                None => clip,
            };
            let op = Op::Deco(f.clone(), x, y, clip.clone());
            match f.k {
                FK::Inline(..) if flow => sub.inl.push(op),
                _ if !flow => sub.own.push(op),
                _ => sub.bgs.push(op),
            }
            if !f.cellbg.is_empty() {
                let op = Op::Cells(f.clone(), x, y, env.clip.clone());
                if flow { sub.bgs.push(op) } else { sub.own.push(op) }
            }
            if st.outline.width() > 0.0 || st.outline_auto {
                let r = Rect::new(x, y, f.w, f.h);
                let p = env.piece(r);
                if !env.cols.is_empty() && matches!(f.k, FK::Box) && p.w > 0.0 && p.h > 0.0 && (p.w < r.w - 0.02 || p.h < r.h - 0.02) {
                    // Broken between two columns: each piece is surrounded all the way
                    let mut g = Rc::try_unwrap(dup(f)).ok().unwrap();
                    g.kids = Default::default();
                    let v = st.wm.vertical();
                    if v { g.w = p.w } else { g.h = p.h }
                    sub.outl.push(Op::Outline(Rc::new(g), if v { p.x } else { x }, if v { y } else { p.y }, env.base.clone()))
                } else {
                    sub.outl.push(Op::Outline(f.clone(), x, y, clip))
                }
            }
            if ctl.is_some() {
                sub.inl.push(Op::Ctl(f.clone(), x, y, env.clip.clone()))
            }
        }
        match &f.k {
            FK::Repl => {
                // A hidden SVG drawing can contain visible shapes
                let draw = env.inside && !f.hide && f.bx.as_ref().is_some_and(|b| matches!(&b.k, K::Repl(r) if matches!(r.k, RK::Svg(_))));
                if vis || draw {
                    sub.inl.push(Op::Repl(f.clone(), x, y, env.clip.clone()))
                }
                return;
            }
            FK::Text(t) => {
                if vis {
                    let w = crate::inline::cq(*t.pos.last().unwrap_or(&0.0));
                    let a = along(st, f, x, y);
                    for r in env.decos.iter().filter_map(|d| d.run.as_ref()) {
                        let mut r = r.borrow_mut();
                        match r.lines.iter_mut().find(|l| l.0 == env.line) {
                            Some(l) => (l.1, l.2) = (l.1.min(a), l.2.max(a + w)),
                            _ => r.lines.push((env.line, a, a + w)),
                        }
                    }
                    self.beyond(f, x, y, &env);
                    sub.inl.push(Op::Text(f.clone(), x, y, env.clip.clone(), env.decos.clone(), (env.lbase, env.itop - (env.itop + 0.5).floor()), env.line))
                }
                return;
            }
            FK::Line => {
                if vis && f.void.is_some() && self.probe.is_some() {
                    self.beyond(f, x, y, &env);
                    sub.inl.push(Op::Text(f.clone(), x, y, env.clip.clone(), Rc::default(), (0.0, 0.0), 0))
                }
                env.line = Rc::as_ptr(f) as usize;
                env.itop = y;
                env.lbase = {
                let v = st.wm.vertical();
                let b = f.base.map(|b| b.0).unwrap_or(0.0);
                match (v, st.wm.flipped()) {
                    (false, _) => (y + 0.5).floor() + b,
                    (true, true) => x + f.w - b,
                    (true, false) => x + b,
                }
                };
                if env.decos.iter().any(|d| d.base.is_none() && (d.run.is_some() || d.st.deco.style == DecoStyle::Wavy || d.font.as_ref().is_none_or(|s| !Rc::ptr_eq(s, st)))) {
                    let from = f.kids.first().map(|k| along(st, &k.f, x + k.x, y + (env.itop + 0.5).floor() - env.itop + k.y));
                    let of = |d: &Deco1| if d.base.is_none() { {
                        // Each block of lines is trimmed for itself
                        let run = d.run.as_ref().map(|_| self.runs.borrow_mut().entry((Rc::as_ptr(&d.st) as usize as u64, env.flow)).or_default().clone());
                        Deco1 { font: Some(st.clone()), from, run, ..d.clone() }
                    } } else { d.clone() };
                    env.decos = Rc::new(env.decos.iter().map(of).collect())
                }
            }
            FK::Col(..) => {
                let v = st.wm.vertical();
                let r = if v { Rect::new(x, -1e6, f.w, 2e6) } else { Rect::new(-1e6, y, 2e6, f.h) };
                let FK::Col(_, first, last) = f.k else { unreachable!() };
                let mut r = r;
                if !v {
                    if first {
                        r.h += r.y + 1e6;
                        r.y = -1e6
                    }
                    if last {
                        r.h = 1e6 - r.y
                    }
                } else {
                    // The start is on the right when the lines go to the left
                    let (lo, hi) = if st.wm.flipped() { (last, first) } else { (first, last) };
                    if lo {
                        r.w += r.x + 1e6;
                        r.x = -1e6
                    }
                    if hi {
                        r.w = 1e6 - r.x
                    }
                }
                // The edge of a piece falls on a whole pixel, like that of a box
                env.clip = self.clip_rect(&env.clip, &edges(&r));
                let t = if v { Rect::new(x, -1e6, f.w, 2e6) } else { Rect::new(-1e6, y, 2e6, f.h) };
                env.cols = Rc::new(env.cols.iter().copied().chain([(r, t)]).collect())
            }
            _ => {}
        }
        if !matches!(f.k, FK::Inline(..) | FK::Line) {
            env.flow = f.bx.as_ref().map_or(0, |b| Rc::as_ptr(b) as *const () as usize)
        }
        if matches!(f.k, FK::Inline(..)) {
            if boxed(f) {
                env.itop = y
            }
            env.persp = None;
            env.p3d = false
        }
        if own {
            let d = &st.deco;
            if d.under || d.over || d.through {
                let mut v = (*env.decos).clone();
                let base = match f.k {
                    FK::Inline(..) => {
                        let (a, _) = self.l.fmet(st);
                        // Baseline of this box in the line
                        Some(match (st.wm.vertical(), st.wm.flipped()) {
                            (false, _) => y + (env.itop + 0.5).floor() - env.itop + f.bor[0] + f.pad[0] + a,
                            (true, true) => x + f.w - f.bor[1] - f.pad[1] - a,
                            (true, false) => x + f.bor[3] + f.pad[3] + a,
                        })
                    }
                    _ => None,
                };
                let run = (d.inset != Some([LP::ZERO, LP::ZERO])).then(|| {
                    // An inline box split by a block is trimmed at the ends of each half
                    let half = env.flow;
                    let r = self.runs.borrow_mut().entry((id, half)).or_default().clone();
                    if let FK::Inline(..) = f.k {
                        r.borrow_mut().len += f.is(st.wm)
                    }
                    r
                });
                let from = base.map(|_| along(st, f, x, y + (env.itop + 0.5).floor() - env.itop));
                v.push(Deco1 { st: st.clone(), base, font: None, run, from });
                env.decos = Rc::new(v)
            }
        }
        let mut open = (env.clip.clone(), env.base.clone());
        if matches!(f.k, FK::Bare) && st.contain & 4 != 0 && matches!(st.display, Disp::Table | Disp::InlineTable) {
            // A contained table also cuts its caption
            env.clip = self.clip_rect(&env.clip, &Rect::new(x, y, f.w, f.h));
            env.base = env.clip.clone()
        }
        if matches!(f.k, FK::Box) {
            let r = Rect::new(x, y, f.w, f.h);
            env.cb = Rect::new(x + f.bor[3] + f.pad[3], y + f.bor[0] + f.pad[0], (f.w - f.bor[1] - f.bor[3] - f.pad[1] - f.pad[3]).max(0.0), (f.h - f.bor[0] - f.bor[2] - f.pad[0] - f.pad[2]).max(0.0));
            env.cbh = !st.height.is_auto() && !st.height.intrinsic() || st.is_abs() || f.bx.as_ref().is_some_and(|b| b.id == u64::MAX >> 1 || self.up(b.id).is_some_and(|p| p.2));
            if matches!(st.display, Disp::Table | Disp::InlineTable | Disp::RowGroup | Disp::HeaderGroup | Disp::FooterGroup | Disp::Row) {
                // A percentage offset is not measured on the height of a table
                let v = st.wm.vertical();
                match sz(st, !v) {
                    Size::Len(l) if !l.has_pct() => if v { env.cb.w = l.get(0.0) } else { env.cb.h = l.get(0.0) },
                    _ => env.cbh = false,
                }
            }
            env.cdir = st.dir;
            env.cwm = st.wm;
            if self.moves && f.bx.as_ref().is_some_and(|b| b.id != u64::MAX >> 1) {
                env.room = Some((r, f.clone()))
            }
            if f.bx.as_ref().is_some_and(|b| !b.anon) {
                env.persp = st.perspective.map(|d| {
                    let (ox, oy) = (x + st.porigin.0.raw(f.w), y + st.porigin.1.raw(f.h));
                    M4::translate(ox, oy, 0.0).mul(&M4::persp(d.max(1.0))).mul(&M4::translate(-ox, -oy, 0.0))
                });
                env.p3d = st.preserve3d && !flattens(st);
                env.par = f.bx.as_ref().and_then(|b| b.node)
            }
            open = (env.clip.clone(), env.base.clone());
            let paint_c = st.contain & 4 != 0;
            let (cx, cy) = (st.ovx != Overflow::Visible, st.ovy != Overflow::Visible);
            if (cx || cy || paint_c || ctl.is_some_and(|c| matches!(c.0, Ctl::Text | Ctl::Area | Ctl::Select | Ctl::List | Ctl::File))) && !self.view.contains(&id) && !(st.display.table_part() && !matches!(st.display, Disp::Cell | Disp::Caption)) {
                let (rf, mg) = if (st.ovx == Overflow::Clip || !cx) && (st.ovy == Overflow::Clip || !cy) { st.ov_clip_margin } else { (BoxRef::Padding, 0.0) };
                // A margin smaller than the padding reduces it, and the rounding follows
                let e = inset_of(f, rf);
                let (e, mg) = if e.iter().all(|v| *v >= mg) { (e.map(|v| v - mg), 0.0) } else { (e, mg) };
                let rr = perched(st, &r).inset(e);
                let mut pr = rr.r.grow(mg);
                if !paint_c && !cx && cy {
                    pr.x = -1e6;
                    pr.w = 2e6
                }
                if !paint_c && !cy && cx {
                    pr.y = -1e6;
                    pr.h = 2e6
                }
                env.clip = if let Some(s) = self.shaped(f, x, y).filter(|_| paint_c || cx && cy) {
                    self.shaped_clip(&s, &self.cur_m(), &env.clip)
                } else if rr.square() || (cx != cy && !paint_c) { self.clip_rect(&env.clip, &pr) } else { self.clip_rr(&env.clip, &RRect { r: pr, ..rr.outset(mg) }) };
                env.base = env.clip.clone();
                if st.scrolls() {
                    // A sticky element follows the exact place of the frame, not its pixels
                    let g = |a: f32, b: f32| if a.abs() > 1e5 || b.abs() > 1e5 { 0.0 } else { a - b };
                    let s = snap(&r);
                    env.port = Rect::new(pr.x + g(r.x, s.x), pr.y + g(r.y, s.y), pr.w + g(r.w, s.w), pr.h + g(r.h, s.h))
                }
            }
        }
        if vis && (own || !f.bars.is_empty()) && (!f.bars.is_empty() || !f.rules.is_empty() && !matches!(f.k, FK::Inline(..)) && !is_fieldset(f.bx.as_ref().unwrap())) {
            // A rule specific to a column overflows it; the others are cut there
            let own = (!env.cols.is_empty() && f.bars.iter().any(|b| b.2 & 2 != 0)).then(|| {
                Box::new(
                    f.bars
                        .iter()
                        .map(|(r, _, k)| {
                            let r = r.off(x, y);
                            let v = st.wm.vertical();
                            let r = if *k & 2 == 0 { r } else if v { Rect::new(r.x + if st.wm.flipped() { r.w - 0.5 } else { 0.0 }, r.y, 0.5, r.h) } else { Rect::new(r.x, r.y, r.w, 0.5) };
                            if *k & 2 == 0 { Some(env.clip.clone()) } else { env.whole(&r, v) }
                        })
                        .collect::<Vec<_>>(),
                )
            });
            sub.bgs.push(Op::Rules(f.clone(), x, y, env.clip.clone(), own))
        }
        env.cur = id;
        // The decoration of a table goes under its caption, even when they overlap
        let mut caps: Vec<&Kid> = vec![];
        if matches!(f.k, FK::Bare) && f.kids.len() > 1 && matches!(st.display, Disp::Table | Disp::InlineTable) {
            caps = f.kids.iter().filter(|k| k.f.st.display == Disp::Caption).collect()
        }
        let first = f.kids.iter().filter(|k| caps.is_empty() || k.f.st.display != Disp::Caption);
        for k in first.chain(caps.iter().copied()) {
            // The frame of a fieldset does not cut its legend
            if k.f.bx.as_ref().is_some_and(|b| b.legend) {
                let e = Env { clip: open.0.clone(), base: open.1.clone(), ..env.clone() };
                self.child(f, k, x, y, &e, sub, zs);
                continue;
            }
            self.child(f, k, x, y, &env, sub, zs)
        }
        if vis && !f.cborders.is_empty() {
            sub.bgs.push(Op::Collapsed(f.clone(), x, y, env.clip.clone()))
        }
        let _ = zs;
    }
    /// Clips are computed straight away with the current matrix.
    fn clip_rect(&self, c: &Clip, r: &Rect) -> Clip {
        self.cut(c, &self.cur_m(), r)
    }
    /// Straight clip; in a dry run, its extent is enough.
    fn cut(&self, c: &Clip, m: &H, r: &Rect) -> Clip {
        if self.probe.is_none() {
            return c.rect(m, r);
        }
        let b = r.map(m);
        c.cut([b.x.floor() as i32, b.y.floor() as i32, b.r().ceil() as i32, b.b().ceil() as i32])
    }
    fn clip_rr(&self, c: &Clip, r: &RRect) -> Clip {
        if r.square() || self.probe.is_some() { self.clip_rect(c, &r.r) } else { c.path(&self.cur_m(), &r.path(), false) }
    }
    fn cur_m(&self) -> H {
        CUR.with(|c| *c.borrow().last().unwrap_or(&H::ID))
    }

    // ------------------------------------------------------------ painting
    fn zs(&self, out: &mut Layer, z: Vec<ZItem>, m: &M4, keep: &dyn Fn(i32) -> bool) {
        let mut v: Vec<ZItem> = z.into_iter().filter(|i| keep(i.z)).collect();
        if self.probe.is_some() && !self.jumps.borrow().is_empty() {
            v = v.into_iter().fold(vec![], |mut v, i| {
                self.loosen(i, &mut v);
                v
            })
        }
        v.sort_by_key(|i| (i.z, i.o));
        if self.probe.is_none() {
            v = lines(v)
        }
        self.bind(&mut v);
        for i in v {
            match i.w {
                Z::Hole => {}
                Z::Masked(k) => self.masked(out, *k, m),
                Z::Sub(s) => self.sub(out, &s, &m.h()),
                Z::Ctx(c) => self.ctx(out, *c, m),
            }
        }
    }
    /// Joins each layer mask and the siblings it covers, at the mask's place.
    fn bind(&self, v: &mut Vec<ZItem>) {
        if self.masks.is_empty() {
            return;
        }
        let of = |i: &ZItem| {
            let Z::Ctx(c) = &i.w else { return None };
            let n = c.f.bx.as_ref()?.node?;
            let (by, how) = *self.masks.get(&n)?;
            // Drawn alone, an element ignores the masks of its parents, and a mask shows itself
            let off = self.solo.as_ref().is_some_and(|s| s.top == by || !s.nodes.contains(&by));
            (!off).then_some((by, how, n == by))
        };
        if !v.iter().any(|i| of(i).is_some()) {
            return;
        }
        v.sort_by_key(|i| (i.z, i.o));
        let mut at: HashMap<usize, usize> = HashMap::default();
        let mut o: Vec<ZItem> = vec![];
        let mut late = vec![];
        for i in v.drain(..) {
            match of(&i) {
                None => o.push(i),
                Some((by, how, true)) => match at.get(&by).map(|k| &mut o[*k].w) {
                    Some(Z::Masked(k)) => k.by.push(i),
                    _ => {
                        at.insert(by, o.len());
                        o.push(ZItem { z: i.z, o: i.o, w: Z::Masked(Box::new(Masked { how, by: vec![i], of: vec![] })) })
                    }
                },
                Some((by, ..)) => late.push((by, i)),
            }
        }
        for (by, i) in late {
            match at.get(&by).map(|k| &mut o[*k].w) {
                Some(Z::Masked(k)) => k.of.push(i),
                // The mask is outside the area to paint: nothing is seen
                _ if self.probe.is_none() => {}
                _ => o.push(i),
            }
        }
        o.sort_by_key(|i| (i.z, i.o));
        *v = o
    }
    fn masked(&self, out: &mut Layer, k: Masked, m: &M4) {
        let put = |out: &mut Layer, v: Vec<ZItem>| {
            for i in v {
                if let Z::Ctx(mut c) = i.w {
                    if self.probe.is_none() {
                        c.env.clip = c.env.clip.cut(out.bounds());
                        c.env.base = c.env.base.cut(out.bounds())
                    }
                    self.ctx(out, *c, m)
                }
            }
        };
        if self.probe.is_some() {
            put(out, k.by);
            return put(out, k.of);
        }
        // Only the place of the mask counts
        let mut r = out.bounds();
        if self.zone.get().is_some() {
            let ink = k.by.iter().fold(Rect::NONE, |a, i| if let Z::Ctx(c) = &i.w { a.union(&c.f.ink.get()) } else { a });
            let b = ink.map(&self.base.get());
            r = Clip { r, m: None }.cut([b.x.floor() as i32 - 1, b.y.floor() as i32 - 1, b.r().ceil() as i32 + 1, b.b().ceil() as i32 + 1]).r
        }
        if r[0] >= r[2] || r[1] >= r[3] || k.of.is_empty() {
            return;
        }
        let mut a = Layer::new(r);
        let was = SOLID.with(|s| s.replace(k.how == KMask::Outline));
        put(&mut a, k.by);
        SOLID.with(|s| s.set(was));
        if a.px.chunks_exact(4).all(|p| p[3] == 0) {
            return;
        }
        let mut l = Layer::new(r);
        put(&mut l, k.of);
        for (d, s) in l.px.chunks_exact_mut(4).zip(a.px.chunks_exact(4)) {
            let v = if k.how == KMask::Luminance { (0.2126 * s[0] as f32 + 0.7152 * s[1] as f32 + 0.0722 * s[2] as f32 + 0.5) as u32 } else { s[3] as u32 };
            if v < 255 {
                d.iter_mut().for_each(|c| *c = ((*c as u32 * v + 127) / 255) as u8)
            }
        }
        out.compose(&l, &Clip { r, m: None }, 1.0, Blend::Normal)
    }
    fn sub(&self, out: &mut Layer, s: &Sub, m: &H) {
        if let Some(b) = &self.probe {
            return self.note_sub(b, s, m);
        }
        self.ops(out, &s.own, m);
        self.body(out, s, m)
    }
    fn body(&self, out: &mut Layer, s: &Sub, m: &H) {
        self.ops(out, &s.bgs, m);
        for f in &s.floats {
            self.sub(out, f, m)
        }
        self.ops(out, &s.inl, m);
        self.ops(out, &s.outl, m)
    }
    fn note_sub(&self, b: &Probe, s: &Sub, m: &H) {
        let Some(k) = &s.mark else { return self.note_all(b, s, m) };
        let Some(env) = &k.late else { return b.record(&k.f, k.x, k.y, m, &k.key, || self.note_all(b, s, m)) };
        if !self.fled.get() && b.again(&k.f, k.x, k.y, m, &k.key) {
            return;
        }
        // Nothing came out of it the first time: nothing comes out
        b.record(&k.f, k.x, k.y, m, &k.key, || {
            self.note_all(b, &self.now(k, env), m)
        })
    }
    fn note_all(&self, b: &Probe, s: &Sub, m: &H) {
        self.note(b, &s.own, m);
        self.note(b, &s.bgs, m);
        for f in &s.floats {
            self.note_sub(b, f, m)
        }
        self.note(b, &s.inl, m);
        self.note(b, &s.outl, m);
        let after = s.after.take();
        if !after.is_empty() {
            self.zs(&mut Layer::new([0; 4]), after, &M4_of(m), &|_| true)
        }
    }
    /// Sorts for good a list put off until later.
    fn now(&self, k: &Mark, env: &Env) -> Sub {
        let mut s = Sub::default();
        let mut z = vec![];
        self.collect(&k.f, k.x, k.y, env, &mut s, &mut z, false);
        s.after = z.into();
        s
    }
    /// A positioned box from elsewhere slips into the middle of a block: its items each take back their rank.
    fn loosen(&self, i: ZItem, v: &mut Vec<ZItem>) {
        let Z::Sub(mut s) = i.w else { return v.push(i) };
        let Some(k) = &s.mark else { return v.push(ZItem { w: Z::Sub(s), ..i }) };
        let (a, b) = self.rank(&k.f);
        if !self.jumps.borrow().iter().any(|j| *j > a && *j <= b) {
            return v.push(ZItem { w: Z::Sub(s), ..i });
        }
        if let Some(env) = &k.late {
            s = self.now(k, env)
        }
        s.mark = None;
        let after = s.after.take();
        v.push(ZItem { z: i.z, o: i.o, w: Z::Sub(s) });
        after.into_iter().for_each(|z| self.loosen(z, v))
    }
    /// Records what each drawing would cover.
    fn note(&self, b: &Probe, v: &[Op], m: &H) {
        for o in v {
            let mut shown = true;
            if let Op::Text(f, x, y, c, ds, ..) = o {
                shown = b.out.borrow().is_empty() || !b.out.borrow().contains(&(Rc::as_ptr(f) as usize, x.to_bits(), y.to_bits()));
                if shown {
                    let mut deco = [None; 3];
                    for d in ds.iter() {
                        let k = d.st.deco.color.unwrap_or(d.st.color);
                        for (o, on) in deco.iter_mut().zip([d.st.deco.under, d.st.deco.over, d.st.deco.through]) {
                            if on {
                                *o = Some(k)
                            }
                        }
                    }
                    let clip = Rect::new(c.r[0] as f32, c.r[1] as f32, (c.r[2] - c.r[0]) as f32, (c.r[3] - c.r[1]) as f32);
                    b.texts.borrow_mut().push(Written { f: f.clone(), x: *x, y: *y, m: *m, clip, after: b.placed.borrow().len(), owner: b.owner(f), deco });
                }
                if matches!(f.k, FK::Line) {
                    continue;
                }
            }
            // `e`: drawing outside the rectangle; `loose`: safety margin, absent from the reported extent
            let (f, x, y, c, e, loose) = match o {
                Op::Sub(s) => {
                    self.note_sub(b, s, m);
                    continue;
                }
                Op::Deco(f, x, y, c) => {
                    let st = &f.st;
                    let mut r = Rect::new(*x, *y, f.w, f.h);
                    for h in st.bshadow.iter().filter(|h| !h.inset && !h.color.is_clear()) {
                        r = r.union(&Rect::new(*x, *y, f.w, f.h).grow(h.spread + h.blur * 1.5).off(h.x, h.y))
                    }
                    if let Some(s) = self.shaped(f, *x, *y) {
                        r = r.union(&s.extent(st))
                    }
                    if st.bimage.src != Img::None {
                        let o = st.bimage.outset.iter().zip(f.bor).map(|(o, b)| match o {
                            Ok(l) => l.raw(0.0),
                            Err(k) => k * b,
                        });
                        r = r.union(&Rect::new(*x, *y, f.w, f.h).grow(o.fold(0.0, f32::max)))
                    }
                    for i in st.bg.iter().chain(st.mask.iter()).map(|l| &l.image).chain([&st.bimage.src]) {
                        if let Img::Url(u) = i {
                            self.res.image(u);
                        }
                    }
                    (f, *x, *y, c, r, 4.0)
                }
                Op::Cells(f, x, y, c) => (f, *x, *y, c, f.cellbg.iter().fold(Rect::new(*x, *y, f.w, f.h), |a, z| a.union(&z.1.off(*x, *y))), 2.0),
                Op::Collapsed(f, x, y, c) => (f, *x, *y, c, f.cborders.iter().fold(Rect::new(*x, *y, f.w, f.h), |a, z| a.union(&z.0.off(*x, *y))), 2.0),
                Op::Rules(f, x, y, c, _) => {
                    let r = f.bars.iter().map(|b| b.0).chain(f.rules.iter().map(|r| r.0)).fold(Rect::new(*x, *y, f.w, f.h), |a, z| a.union(&z.off(*x, *y)));
                    (f, *x, *y, c, r, 20.0)
                }
                Op::Text(f, x, y, c, ds, ..) => {
                    let st = &f.st;
                    // A thick, shifted or lengthened stroke sticks out of the text
                    let line = ds.iter().fold(0f32, |a, d| {
                        let len = d.run.as_ref().map_or(0.0, |r| r.borrow().lines.iter().map(|l| l.2 - l.1).sum::<f32>().max(r.borrow().len).max(f.w) * 2.0);
                        let v = |l: &LP| l.raw(len).abs();
                        let o = d.st.deco.thick.iter().flatten().map(v).chain(d.st.deco.inset.iter().flatten().map(v)).chain(d.st.under_off.iter().map(v)).sum::<f32>();
                        a.max(o)
                    });
                    let r = Rect::new(*x, *y, f.w, f.h);
                    let e = st.tshadow.iter().filter(|s| !s.ink(st).is_clear()).fold(r, |a, s| a.union(&r.grow(s.blur * 1.5).off(s.x, s.y)));
                    (f, *x, *y, c, e, st.font_size * 2.0 + 20.0 + line)
                }
                Op::Repl(f, x, y, c) => {
                    let free = (f.st.ovx == Overflow::Visible || f.st.ovy == Overflow::Visible) && matches!(&f.bx.as_ref().unwrap().k, K::Repl(r) if matches!(r.k, RK::Svg(_)) || matches!(r.k, RK::Img(_)) && f.st.fit != Fit::Fill);
                    (f, *x, *y, c, Rect::new(*x, *y, f.w, f.h), if free { 1e9 } else { 2.0 + f.st.ov_clip_margin.1 })
                }
                Op::Ctl(f, x, y, c) => (f, *x, *y, c, Rect::new(*x, *y, f.w, f.h), 24.0),
                Op::Outline(f, x, y, c) => {
                    let off = f.st.outline_off.max(-f.w.min(f.h) / 2.0);
                    let w = (off + if f.st.outline_auto { 3.0 } else { f.st.outline.width() }).max(0.0);
                    {
                        let r = self.shaped(f, *x, *y).map_or_else(|| self.ringed(f, *x, *y).iter().fold(Rect::new(*x, *y, f.w, f.h), |a, r| a.union(r)), |s| s.extent(&f.st));
                        (f, *x, *y, c, r.grow(w), 2.0)
                    }
                }
            };
            let k = Rect::new(c.r[0] as f32, c.r[1] as f32, (c.r[2] - c.r[0]) as f32, (c.r[3] - c.r[1]) as f32);
            let g = b.grow.get();
            if !c.empty() {
                b.look(o, f, &Rect::new(x, y, f.w, f.h), m, c, e.grow(loose).map(m).inter(&k).grow(g + 1.0));
                let seen = e.map(m).inter(&k);
                if !seen.empty() {
                    let seen = seen.grow(g);
                    b.ink.set(Some(b.ink.get().map_or(seen, |i| i.union(&seen))))
                }
                let far = e.grow(loose).map(m).inter(&k);
                if !far.empty() {
                    b.add(Rc::as_ptr(f), far.grow(g + 1.0))
                }
            }
            let text = matches!(o, Op::Text(..));
            if !text && !matches!(o, Op::Deco(..)) {
                continue;
            }
            let Some(bx) = &f.bx else { continue };
            let (node, kind) = match (bx.node, bx.of) {
                (Some(n), _) => (n, if text { Kind::Text } else { Kind::Element }),
                (_, Some(n)) => (n, Kind::Pseudo),
                _ if text && shown && bx.src.0 != u32::MAX => (bx.src.0 as usize, Kind::Text),
                _ => continue,
            };
            if let Some(p) = &b.parts {
                p.borrow_mut().push(f.clone())
            }
            let rect = Rect::new(x, y, f.w, f.h);
            let r = rect.map(m).inter(&k);
            if !r.empty() {
                b.far((r.r(), r.b()))
            }
            let part = if text || b.cuts.borrow().is_empty() { None } else { b.cuts.borrow().get(&(Rc::as_ptr(f) as usize, x.to_bits(), y.to_bits())).copied() }.unwrap_or(rect);
            b.placed.borrow_mut().push(Placed { node, kind, rect, part, m: *m, clip: k, no_hit: f.st.pointer_none })
        }
    }
    /// Paints a piece alone: shadows, background, border, outline, image. Neither its text nor its children.
    pub fn piece(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: &Clip) {
        if matches!(f.k, FK::Text(_)) {
            return;
        }
        let b = f.bx.as_ref();
        let mut v = vec![Op::Deco(f.clone(), x, y, clip.clone())];
        if matches!(f.k, FK::Repl) {
            v.push(Op::Repl(f.clone(), x, y, clip.clone()))
        }
        if b.is_some_and(|b| b.ctl.is_some()) {
            v.push(Op::Ctl(f.clone(), x, y, clip.clone()))
        }
        if !matches!(f.k, FK::Inline(..)) && (f.st.outline_auto || f.st.outline.width() > 0.0) {
            v.push(Op::Outline(f.clone(), x, y, clip.clone()))
        }
        self.ops(out, &v, m)
    }
    fn ops(&self, out: &mut Layer, v: &[Op], m: &H) {
        if let Some(b) = &self.probe {
            return self.note(b, v, m);
        }
        let plain = solid_on();
        for o in v {
            if self.halted.get() {
                return;
            }
            let bold = if plain { bold(o) } else { None };
            match bold.as_ref().unwrap_or(o) {
                Op::Outline(..) if plain => {}
                Op::Deco(f, x, y, c) => self.deco(out, f, *x, *y, m, c),
                Op::Cells(f, x, y, c) => {
                    for (r, z, st) in &f.cellbg {
                        self.masks_of(f, *x, *y, m, c.cut(out.bounds()).r, st, |_, _| {});
                        let k = c.rect(m, &snap(&z.off(*x, *y)));
                        self.background(out, m, &k, st, &r.off(*x, *y), [0.0; 4], [0.0; 4], None, true)
                    }
                }
                Op::Collapsed(f, x, y, c) => {
                    for (r, b, col, hz) in &f.cborders {
                        let r = snap(&r.off(*x, *y));
                        let s = match b.s {
                            BStyle::Inset => BStyle::Ridge,
                            BStyle::Outset => BStyle::Groove,
                            s => s,
                        };
                        border::bar(out, m, &r, s, col, *hz, if *hz { 0 } else { 3 }, c, Blend::Normal)
                    }
                }
                Op::Rules(f, x, y, c, own) => {
                    let tone = |s| match s {
                        BStyle::Inset => BStyle::Ridge,
                        BStyle::Outset => BStyle::Groove,
                        s => s,
                    };
                    for (i, (r, b, v)) in f.bars.iter().enumerate() {
                        let c = match own {
                            Some(w) => match &w[i] {
                                Some(c) => c,
                                None => continue,
                            },
                            None => c,
                        };
                        if *v & 4 != 0 {
                            // The bar of a formula is centred on its place, to the pixel
                            let mut r = snap(&r.off(*x, *y));
                            r.y -= (r.h / 2.0).floor();
                            border::bar(out, m, &r, BStyle::Solid, &f.st.color, true, 0, c, Blend::Normal);
                            continue;
                        }
                        let v = *v & 1 != 0;
                        border::bar(out, m, &snap(&r.off(*x, *y)), tone(b.s), &b.c.unwrap_or(f.st.color), !v, if v { 3 } else { 0 }, c, Blend::Normal)
                    }
                    for (r, v) in &f.rules {
                        let b = if *v == !f.st.wm.vertical() { &f.st.col_rule } else { &f.st.row_rule };
                        border::bar(out, m, &snap(&r.off(*x, *y)), tone(b.s), &b.c.unwrap_or(f.st.color), !*v, if *v { 3 } else { 0 }, c, Blend::Normal)
                    }
                }
                Op::Text(f, x, y, c, d, lb, ln) => self.text(out, f, *x, *y, m, c, d, *lb, *ln),
                Op::Repl(f, x, y, c) => self.repl(out, f, *x, *y, m, c),
                Op::Ctl(f, x, y, c) => crate::controls::draw(self, out, f, *x, *y, m, c),
                Op::Outline(f, x, y, c) => {
                    let mut rs = self.ringed(f, *x, *y);
                    let mut main = vec![rs[0]];
                    if let (FK::Inline(..), Some(b)) = (&f.k, &f.bx) {
                        // The lines of a same box share an outline, drawn with the first
                        let mates = v.iter().filter_map(|o| if let Op::Outline(g, x, y, k) = o { Some((g, x, y, k)) } else { None }).filter(|o| matches!(o.0.k, FK::Inline(..)) && o.0.bx.as_ref().is_some_and(|g| g.id == b.id) && o.3.r == c.r);
                        let mut first = true;
                        for (n, g) in mates.enumerate() {
                            if Rc::ptr_eq(g.0, f) {
                                first = n == 0;
                                continue;
                            }
                            main.push(Rect::new(*g.1, *g.2, g.0.w, g.0.h));
                            rs.extend(self.ringed(g.0, *g.1, *g.2))
                        }
                        if rs.len() > 1 && self.shaped(f, *x, *y).is_none() {
                            let edge = f.bor.iter().all(|b| *b > 0.0);
                            if first {
                                if self.ring_all(out, &f.st, &rs, &main, edge, m, c) {
                                    continue;
                                }
                            } else if self.ring_all(&mut Layer::new([0; 4]), &f.st, &rs, &main, edge, m, &Clip { r: [0; 4], m: None }) {
                                continue;
                            }
                        }
                    } else if rs.len() > 1 && self.shaped(f, *x, *y).is_none() && self.ring_all(out, &f.st, &rs, &main, f.bor.iter().all(|b| *b > 0.0), m, c) {
                        continue;
                    }
                    self.outline(out, f, *x, *y, m, c)
                }
                Op::Sub(s) => self.sub(out, s, m),
            }
        }
    }
    /// Is the transform of a fragment only a translation?
    fn slides(&self, f: &Frag) -> bool {
        f.st.offset_path.is_none() && {
            let m = self.tf(f, &Rect::new(0.0, 0.0, f.w, f.h), &None).0;
            (0..12).all(|i| (m[i] - if i % 5 == 0 { 1.0 } else { 0.0 }).abs() < 1e-6)
        }
    }
    /// Transform matrix of a fragment, in its parent's space.
    fn tf(&self, f: &Frag, r: &Rect, cb: &Option<(Rect, Rc<Frag>)>) -> M4 {
        let st = &f.st;
        if !st.has_transform() || matches!(f.k, FK::Inline(..)) {
            return M4::ID;
        }
        let (x, y, w, h) = (r.x, r.y, r.w, r.h);
        let (mut bx, mut by, mut bw, mut bh) = (0.0, 0.0, w, h);
        if st.tbox == BoxRef::Content {
            bx = f.bor[3] + f.pad[3];
            by = f.bor[0] + f.pad[0];
            bw = w - bx - f.bor[1] - f.pad[1];
            bh = h - by - f.bor[2] - f.pad[2]
        }
        let (ox, oy, oz) = (x + bx + st.torigin.0.raw(bw), y + by + st.torigin.1.raw(bh), st.torigin.2);
        let mut m = M4::translate(ox, oy, oz);
        if let Some(t) = &st.translate {
            m = m.mul(&M4::translate(t.0.raw(bw), t.1.raw(bh), t.2))
        }
        if let Some(r) = st.rotate {
            m = m.mul(&M4::rotate(r.0, r.1, r.2, r.3))
        }
        if let Some(s) = st.scale {
            m = m.mul(&M4::scale(s.0, s.1, s.2))
        }
        if st.offset_path.is_some() {
            if let Some(k) = self.motion(f, r, cb, (ox - x, oy - y)) {
                m = m.mul(&k)
            }
        }
        m.mul(&list_matrix(&st.transform, bw, bh)).mul(&M4::translate(-ox, -oy, -oz))
    }
    /// Place and angle given by a motion path.
    fn motion(&self, f: &Frag, r: &Rect, cb: &Option<(Rect, Rc<Frag>)>, o: (f32, f32)) -> Option<M4> {
        use crate::motion::*;
        let p = f.st.offset_path.as_ref()?;
        let room = match cb {
            Some((c, g)) => {
                let k = match p.1 {
                    BoxRef::Stroke | BoxRef::View => BoxRef::Border,
                    k => k,
                };
                let b = self.refbox(g, k, &Rect::new(0.0, 0.0, c.w, c.h));
                Room { size: (b.r.w, b.r.h), outline: RRect { r: Rect::new(0.0, 0.0, b.r.w, b.r.h), ..b }.path(), off: (r.x - c.x - b.r.x, r.y - c.y - b.r.y) }
            }
            None => page(self.vw, self.vh, (r.x, r.y)),
        };
        place(&f.st, (r.w, r.h), o, &room, false, |u| crate::svg::outline(self, u, f.st.zoom))
    }
    fn ctx(&self, out: &mut Layer, c: Ctx, pm: &M4) {
        let Ctx { f, x, y, slip, mut env, more } = c;
        let st = f.st.clone();
        if let Some(s) = self.solo.as_ref().filter(|_| !env.inside) {
            env.clip = s.clip.clone();
            env.base = s.clip.clone()
        }
        if self.depth.get() > 300 || self.halted.get() || (env.clip.empty() && self.probe.is_none()) {
            return;
        }
        let mut m = if env.p3d { *pm } else { pm.flat() };
        let inline = matches!(f.k, FK::Inline(..));
        if !inline {
            if let Some(p) = &env.persp {
                m = m.mul(p)
            }
            if self.probe.is_some() && slip != (0.0, 0.0) {
                m = m.mul(&M4::translate(-slip.0, -slip.1, 0.0))
            }
            m = m.mul(&self.tf(&f, &env.piece(Rect::new(x, y, f.w, f.h)), &env.room))
        }
        if m.0.iter().any(|v| !v.is_finite()) {
            return;
        }
        // Its plane can be hidden or seen edge-on without its 3D children being so
        let deep = !inline && st.preserve3d && !flattens(&st);
        if st.backface_hidden && m.back_facing() && env.inside && !deep {
            return;
        }
        let h = m.h();
        if m.det() == 0.0 || edge_on(&h) && !deep {
            return;
        }
        if !env.inside {
            // Around the element drawn alone: neither clip nor effect
            self.depth.set(self.depth.get() + 1);
            let c = env.clip.clone();
            self.inside(out, &f, x, y, &env, &m, c.clone(), c);
            self.depth.set(self.depth.get() - 1);
            return;
        }
        let r = Rect::new(x, y, f.w, f.h);
        let mut clip = if env.cols.is_empty() { env.clip.clone() } else { env.base.clone() };
        if let Some(b) = &self.probe {
            let key = Key::of(&env, true).filter(|_| b.looks.is_some() && f.bx.is_some() && m.flat() == m);
            if let Some(k) = &key {
                if !self.fled.get() && b.again(&f, x, y, &h, k) {
                    return;
                }
            }
            let go = || {
            b.group(&f, &r, &h, f.bx.as_ref().is_some_and(|b| self.escaped.borrow().contains_key(&b.id)), f.bx.as_ref().and_then(|b| b.node).and_then(|n| self.masks.get(&n)));
            match &*st.clip_path {
                ClipPath::Shape(s, k) => {
                    let rf = self.refbox(&f, *k, &first_line(&f, &r));
                    clip = self.cut(&clip, &h, &crate::svg::bounds(&shape_path(s, &rf.r, &rf.r)).unwrap_or(Rect::NONE))
                }
                ClipPath::Box(k) => clip = self.cut(&clip, &h, &self.refbox(&f, *k, &first_line(&f, &r)).r),
                _ => {}
            }
            for i in st.mask.iter().map(|l| &l.image) {
                if let Img::Url(u) = i {
                    self.res.image(u);
                }
            }
            let whole = clip.clone();
            for c in env.cols.iter() {
                clip = self.cut(&clip, &h, &c.0)
            }
            let g = b.grow.get();
            // An SVG filter or a backdrop can depend on everything
            let far = !st.backdrop.is_empty() || st.filter.iter().any(|f| matches!(f, Filter::Url(_)));
            let e = st.filter.iter().fold(0f32, |a, f| a + match f {
                Filter::Blur(s) => s * 3.0 + 1.0,
                Filter::Drop(s) => s.blur * 1.5 + s.x.abs().max(s.y.abs()) + 1.0,
                _ => 0.0,
            }) * h.scale_of().max(1.0);
            b.grow.set(g + if far { 1e8 } else { e });
            self.depth.set(self.depth.get() + 1);
            self.inside(out, &f, x, y, &env, &m, clip, whole);
            self.depth.set(self.depth.get() - 1);
            b.grow.set(g);
            };
            match &key {
                Some(k) => b.record(&f, x, y, &h, k, go),
                None => go(),
            }
            return;
        }
        // Simple clip-path: a clip is enough
        let mut post_clip = None;
        match &*st.clip_path {
            ClipPath::None => {}
            ClipPath::Url(u) => post_clip = Some(u.clone()),
            ClipPath::Shape(s, b) => {
                let rf = self.refbox(&f, *b, &first_line(&f, &r));
                clip = clip.path(&h, &shape_path(s, &rf.r, &rf.r), shape_eo(s))
            }
            ClipPath::Box(b) => clip = clip.path(&h, &self.refbox(&f, *b, &first_line(&f, &r)).path(), false),
        }
        if let Some(u) = &post_clip {
            match crate::svg::clip_path(self, u, &first_line(&f, &r), st.zoom, &h, &clip) {
                Some(k) => clip = k,
                None => {}
            }
        }
        // With a filter, the clip `clip` comes after it
        if let Some([t, r, b, l]) = st.clip.filter(|_| st.is_abs() && !st.filter.is_empty()) {
            let (l, t) = (l.unwrap_or(0.0), t.unwrap_or(0.0));
            clip = clip.rect(&h, &Rect::new(x + l, y + t, (r.unwrap_or(f.w) - l).max(0.0), (b.unwrap_or(f.h) - t).max(0.0)))
        }
        if clip.empty() {
            return;
        }
        let whole = clip.clone();
        for c in env.cols.iter() {
            clip = clip.rect(&h, &c.0)
        }
        let blur = st.filter.iter().fold(0f32, |a, f| a + match f {
            Filter::Blur(s) => s * 3.0 + 1.0,
            Filter::Drop(s) => s.blur * 3.0 + s.x.abs().max(s.y.abs()) + 1.0,
            Filter::Url(_) => 200.0,
            _ => 0.0,
        }) * h.scale_of().max(1.0);
        let mask = has_mask(&st);
        let op = if solid_on() { 1.0 } else { st.opacity };
        let group = op < 1.0 || !st.filter.is_empty() || mask || st.blend != Blend::Normal || !st.backdrop.is_empty() || (self.blends && f.bx.as_ref().is_none_or(|b| b.id != u64::MAX >> 1) && (!self.backs || mixes(&f) || more.iter().any(|c| mixes(&c.f)))) || (*st.clip_path != ClipPath::None && f.bx.as_ref().is_some_and(|b| self.escaped.borrow().contains_key(&b.id))) || (self.backs && (*st.clip_path != ClipPath::None || st.will_sc || st.will_cb & 16 != 0));
        self.depth.set(self.depth.get() + 1);
        if !group {
            self.inside(out, &f, x, y, &env, &m, clip, whole);
            self.depth.set(self.depth.get() - 1);
            return;
        }
        // A positioned box gone out of the element's clip keeps its effects: each one is clipped before the layer
        let own = (whole.clone(), clip.clone());
        let fled = *st.clip_path == ClipPath::None && st.clip.is_none() && st.filter.is_empty() && f.bx.as_ref().is_some_and(|b| self.escaped.borrow().contains_key(&b.id));
        let whole = if fled { Clip { r: out.bounds(), m: None } } else { whole };
        let mut b = whole.cut(out.bounds()).r;
        if b[0] < b[2] && b[1] < b[3] {
            if blur > 0.0 {
                let e = blur.ceil().min(2000.0) as i32;
                b = [b[0] - e, b[1] - e, b[2] + e, b[3] + e]
            }
            if let (true, true, false) = (self.zone.get().is_some(), st.backdrop.is_empty(), inline) {
                // The layer is limited to what the element really paints
                let ink = more.iter().fold(f.ink.get(), |r, c| r.union(&c.f.ink.get()));
                let k = ink.map(&self.base.get());
                if ink.w > 0.0 && ink.h > 0.0 && [k.x, k.y, k.w, k.h].iter().all(|v| v.is_finite()) {
                    let k = [k.x.floor() - 2.0, k.y.floor() - 2.0, k.r().ceil() + 2.0, k.b().ceil() + 2.0].map(|v| v.clamp(-1e9, 1e9) as i32);
                    b = [b[0].max(k[0]), b[1].max(k[1]), b[2].min(k[2]).max(b[0].max(k[0])), b[3].min(k[3]).max(b[1].max(k[1]))]
                }
            }
            // A filter that only changes colours also changes the backdrop; the others leave it below
            let tint = !st.filter.is_empty() && st.filter.iter().all(|z| !matches!(z, Filter::Blur(_) | Filter::Drop(_) | Filter::Url(_)));
            let mut under = None;
            // The root has nothing behind it
            if !st.backdrop.is_empty() && !f.bx.as_ref().is_some_and(|b| b.root) {
                let k = self.backdrop(out, self.shaped(&f, r.x, r.y), &st, &r, &h, &clip);
                if !tint {
                    if let Some((l, c)) = k {
                        out.compose(&l, &c, st.opacity, Blend::Normal)
                    }
                } else {
                    under = k
                }
            }
            if !h.affine() && !st.filter.is_empty() {
                // In perspective, the effect is computed flat then follows the element
                let l = Layer::new(whole.cut(out.bounds()).r);
                if let Some(mut l) = self.flat(l, &f, x, y, &env, &h, &whole) {
                    if mask {
                        self.mask(&mut l, &f, &st, &r, &h)
                    }
                    out.compose(&l, &whole, op, st.blend)
                }
                self.depth.set(self.depth.get() - 1);
                return;
            }
            let mut l = Layer::new(b);
            let put = |l: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, env: &Env| {
                let c = if fled { (own.1.cut(b), own.0.cut(b)) } else { (env.cols.iter().fold(Clip { r: b, m: None }, |k, c| k.rect(&h, &c.0)), Clip { r: b, m: None }) };
                self.inside(l, f, x, y, env, &m, c.0, c.1)
            };
            // The box of an SVG filter also covers the layers placed in the element
            let size = st.filter.iter().any(|z| matches!(z, Filter::Url(_))).then(|| more.iter().fold(self.sized(&f, x, y, &env), |r, c| r.union(&self.sized(&c.f, c.x, c.y, &c.env)))).unwrap_or(r);
            put(&mut l, &f, x, y, &env);
            for c in &more {
                put(&mut l, &c.f, c.x, c.y, &c.env)
            }
            let mut blend = st.blend;
            if let Some((k, c)) = under {
                let top = std::mem::replace(&mut l, Layer::new(b));
                l.compose(&k, &c, 1.0, Blend::Normal);
                l.compose(&top, &Clip { r: b, m: None }, 1.0, blend);
                blend = Blend::Normal
            }
            let mut taint = false;
            for z in st.filter.iter() {
                l = self.filter(l, z, &h, &size, taint);
                taint |= matches!(z, Filter::Drop(_))
            }
            if mask {
                self.mask(&mut l, &f, &st, &r, &h)
            }
            out.compose_as(&l, &whole, op, blend, !st.backdrop.is_empty())
        }
        self.depth.set(self.depth.get() - 1)
    }
    /// Paints a filtered element without its transform, then projects the resulting image.
    #[allow(clippy::too_many_arguments)]
    fn flat(&self, mut out: Layer, f: &Rc<Frag>, x: f32, y: f32, env: &Env, h: &H, clip: &Clip) -> Option<Layer> {
        let st = &f.st;
        let size = self.sized(f, x, y, env);
        let e = st.filter.iter().fold(2f32, |a, z| a + match z {
            Filter::Blur(s) => s * 3.0,
            Filter::Drop(s) => s.blur * 3.0 + s.x.abs().max(s.y.abs()),
            Filter::Url(_) => 200.0,
            _ => 0.0,
        });
        // Sharpness: the scale at the middle of the element
        let (cx, cy) = (x + f.w / 2.0, y + f.h / 2.0);
        let (o, a, b) = (h.at(cx, cy), h.at(cx + 1.0, cy), h.at(cx, cy + 1.0));
        let d = ((a.0 - o.0) * (b.1 - o.1) - (a.1 - o.1) * (b.0 - o.0)).abs().sqrt();
        let r = size.grow(e).inter(&Rect::new(x, y, f.w, f.h).grow(3000.0));
        let s = if d.is_finite() { d.clamp(0.5, 4.0) } else { 1.0 }.min(8192.0 / r.w.max(r.h).max(1.0)).min((6e7 / (r.w * r.h).max(1.0)).sqrt());
        let q = H::sc(s, s);
        let g = r.map(&q);
        let mut l = Layer::new([g.x.floor() as i32, g.y.floor() as i32, g.r().ceil() as i32, g.b().ceil() as i32]);
        let c = Clip { r: l.bounds(), m: None };
        self.inside(&mut l, f, x, y, env, &M4_of(&q), c.clone(), c);
        for z in st.filter.iter() {
            l = self.filter(l, z, &q, &size, false)
        }
        let m = h.mul(&H::sc(1.0 / s, 1.0 / s)).mul(&H::tr(l.x as f32, l.y as f32));
        let r = Rect::new(0.0, 0.0, l.w as f32, l.h as f32);
        let i = crate::raster::ImgSh::new(&l.bitmap().into(), &m, false, (false, false))?;
        out.frect(&m, &r, clip, &Paint::Sh(&i), Blend::Normal);
        Some(out)
    }
    /// Box of an element joined with those of the layers it contains, before its transform.
    fn sized(&self, f: &Rc<Frag>, x: f32, y: f32, env: &Env) -> Rect {
        let zone = self.zone.replace(None);
        let kept = self.escaped.take();
        let old = self.sizes.replace(Some(vec![]));
        let (mut s, mut z) = (Sub::default(), vec![]);
        self.collect(f, x, y, env, &mut s, &mut z, false);
        let mut r = self.sizes.replace(old).unwrap_or_default().iter().fold(Rect::new(x, y, f.w, f.h), |r, k| r.union(k));
        self.escaped.replace(kept);
        for i in z {
            if let Z::Ctx(c) = i.w {
                let mut k = self.sized(&c.f, c.x, c.y, &c.env);
                if !matches!(c.f.k, FK::Inline(..)) {
                    let t = self.tf(&c.f, &c.env.piece(Rect::new(c.x, c.y, c.f.w, c.f.h)), &c.env.room);
                    k = k.map(&c.env.persp.as_ref().map_or(t, |p| p.mul(&t)).h())
                }
                r = r.union(&k)
            }
        }
        self.zone.set(zone);
        r
    }
    /// The planes of a shared 3D space, in painting order.
    #[allow(clippy::too_many_arguments)]
    fn faces(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, env: &Env, m: &M4, clip: Clip, base: Clip, v: &mut Vec<Face>) {
        let h = m.h();
        CUR.with(|c| c.borrow_mut().push(h));
        let bg = if f.bx.as_ref().is_some_and(|b| b.root) { self.root_bg.borrow_mut().take() } else { None };
        if let Some((bm, bs, br, bf)) = bg {
            self.canvas_bg(out, &bm, &clip, &bs, &br, &bf)
        }
        let mut env = env.clone();
        env.clip = clip;
        env.base = base;
        env.persp = None;
        env.p3d = false;
        let mut s = Sub::default();
        let mut z = vec![];
        self.collect(f, x, y, &env, &mut s, &mut z, false);
        if let Some(b) = &f.bx {
            if let Some(e) = self.escaped.borrow_mut().remove(&b.id) {
                z.extend(e)
            }
        }
        z.sort_by_key(|i| (i.z, i.o));
        let mut z = lines(z);
        self.bind(&mut z);
        let r = f.kids.iter().fold(Rect::new(x, y, f.w, f.h), |r, k| r.union(&Rect::new(x + k.x, y + k.y, k.f.w, k.f.h)));
        let shown = !(f.st.backface_hidden && m.back_facing()) && !edge_on(&h);
        let s = Rc::new(s);
        // A plane where nothing is painted does not cut others
        if shown && !s.own.iter().all(blank) {
            v.push(Face { m: *m, r, w: Fw::Own(s.clone()) })
        }
        let empty = s.floats.is_empty() && s.bgs.iter().chain(&s.inl).chain(&s.outl).all(blank);
        let mut body = (shown && !empty).then(|| Face { m: *m, r, w: Fw::Body(s) });
        for i in z {
            if i.z >= 0 {
                v.extend(body.take())
            }
            let Z::Ctx(c) = &i.w else {
                if shown && !matches!(i.w, Z::Hole) {
                    v.push(Face { m: *m, r, w: Fw::Item(i, *m) })
                }
                continue;
            };
            let q = Rect::new(c.x, c.y, c.f.w, c.f.h);
            if !c.env.p3d {
                if shown {
                    v.push(Face { m: *m, r: q, w: Fw::Item(i, *m) })
                }
                continue;
            }
            let mut k = *m;
            if let Some(p) = &c.env.persp {
                k = k.mul(p)
            }
            k = k.mul(&self.tf(&c.f, &c.env.piece(q), &c.env.room));
            if k.0.iter().any(|v| !v.is_finite()) || k.det() == 0.0 {
                continue;
            }
            let st = &c.f.st;
            if st.preserve3d && !flattens(st) && c.env.inside && c.more.is_empty() && self.depth.get() < 300 {
                let e = &c.env;
                let whole = if e.cols.is_empty() { e.clip.clone() } else { e.base.clone() };
                let h = k.h();
                let clip = e.cols.iter().fold(whole.clone(), |a, c| a.rect(&h, &c.0));
                self.depth.set(self.depth.get() + 1);
                self.faces(out, &c.f, c.x, c.y, e, &k, clip, whole, v);
                self.depth.set(self.depth.get() - 1)
            } else {
                v.push(Face { m: k, r: q, w: Fw::Item(i, *m) })
            }
        }
        v.extend(body);
        CUR.with(|c| c.borrow_mut().pop());
    }
    /// Paints the planes from the farthest to the nearest, cutting those that go through each other.
    fn scene(&self, out: &mut Layer, v: Vec<Face>) {
        let mut p = vec![];
        for (n, f) in v.iter().enumerate() {
            if let Some(q) = Poly::new(n, &f.m, &f.r) {
                p.push(q)
            }
        }
        let mut o = vec![];
        crate::geom::order(p, &mut o, 0);
        let b = out.bounds();
        let all = Rect::new(b[0] as f32, b[1] as f32, (b[2] - b[0]) as f32, (b[3] - b[1]) as f32);
        let mut v: Vec<Option<Face>> = v.into_iter().map(Some).collect();
        let mut img: HashMap<usize, Layer> = HashMap::default();
        for q in &o {
            if q.cuts.is_empty() {
                if let Some(f) = v[q.n].take() {
                    self.face(out, f)
                }
                continue;
            }
            // Piece of a cut plane: the plane is painted once, each piece shows its part of it
            if let Some(f) = v[q.n].take() {
                let mut l = Layer::new(b);
                self.face(&mut l, f);
                img.insert(q.n, l);
            }
            let part = q.cuts.iter().fold(vec![(all.x, all.y), (all.r(), all.y), (all.r(), all.b()), (all.x, all.b())], |p, c| half(&p, c));
            if part.len() < 3 {
                continue;
            }
            let mut path: Path = part.iter().enumerate().map(|(i, p)| if i == 0 { Seg::M(p.0, p.1) } else { Seg::L(p.0, p.1) }).collect();
            path.push(Seg::Z);
            let c = Clip { r: b, m: None }.path(&H::ID, &path, false);
            if let Some(l) = img.get(&q.n) {
                out.compose(l, &c, 1.0, Blend::Normal)
            }
        }
    }
    fn face(&self, out: &mut Layer, f: Face) {
        let h = f.m.h();
        match f.w {
            Fw::Own(s) => {
                CUR.with(|c| c.borrow_mut().push(h));
                self.ops(out, &s.own, &h)
            }
            Fw::Body(s) => {
                CUR.with(|c| c.borrow_mut().push(h));
                self.body(out, &s, &h)
            }
            Fw::Item(i, m) => {
                CUR.with(|c| c.borrow_mut().push(m.h()));
                self.zs(out, vec![i], &m, &|_| true)
            }
        }
        CUR.with(|c| c.borrow_mut().pop());
    }
    /// Content of a stacking context.
    #[allow(clippy::too_many_arguments)]
    fn inside(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, env: &Env, m: &M4, clip: Clip, base: Clip) {
        if self.probe.is_none() && env.inside && f.st.preserve3d && !flattens(&f.st) {
            let mut v = vec![];
            self.faces(out, f, x, y, env, m, clip, base, &mut v);
            return self.scene(out, v);
        }
        let h = m.h();
        CUR.with(|c| c.borrow_mut().push(h));
        let bg = if f.bx.as_ref().is_some_and(|b| b.root) { self.root_bg.borrow_mut().take() } else { None };
        let sheet = bg.is_some();
        if let Some((bm, bs, br, bf)) = bg {
            self.canvas_bg(out, &bm, &clip, &bs, &br, &bf)
        }
        let mut env = env.clone();
        env.clip = clip;
        env.base = base;
        env.persp = None;
        env.p3d = false;
        let mut s = Sub::default();
        let mut z = vec![];
        self.collect(f, x, y, &env, &mut s, &mut z, false);
        let mut far: Vec<Rc<Frag>> = vec![];
        if let Some(b) = &f.bx {
            if let Some(e) = self.escaped.borrow_mut().remove(&b.id) {
                z.extend(e)
            }
            far.extend(self.probe.as_ref().and_then(|p| p.runaway.borrow_mut().remove(&b.id)).into_iter().flatten())
        }
        self.bind(&mut z);
        let (neg, pos): (Vec<ZItem>, Vec<ZItem>) = z.into_iter().partition(|i| i.z < 0);
        self.ops(out, &s.own, &h);
        self.zs(out, neg, m, &|_| true);
        // The outline of the context's root comes after its children
        self.body(out, &s, &h);
        self.zs(out, pos, m, &|_| true);
        if let Some(b) = &self.probe {
            // Painted with this context, they count in its area; the page background has no edge
            for k in far {
                b.add(Rc::as_ptr(f), k.ink.get())
            }
            if sheet {
                b.add(Rc::as_ptr(f), Rect::new(-1e7, -1e7, 2e7, 2e7))
            }
        }
        CUR.with(|c| c.borrow_mut().pop());
    }

    // ------------------------------------------------------------ holes
    /// The holes that the page can really open. A hole stays an ordinary background when a parent
    /// is painted apart (opacity, filter, blend, mask) or clips it otherwise than as an upright
    /// rectangle and a single rounded rectangle.
    pub fn find_holes(&self, placed: &[Placed]) -> Vec<Hole> {
        let c = self.l.c;
        let asked: Vec<usize> = c.styles.iter().enumerate().filter(|(_, s)| s.as_ref().is_some_and(|s| s.khole)).map(|(n, _)| n).collect();
        if asked.is_empty() {
            return vec![];
        }
        let mut at: HashMap<usize, Vec<usize>> = HashMap::default();
        for &n in &asked {
            c.dom.ups(n).for_each(|u| {
                at.entry(u).or_default();
            })
        }
        for (i, p) in placed.iter().enumerate().filter(|(_, p)| p.kind == Kind::Element) {
            if let Some(v) = at.get_mut(&p.node) {
                v.push(i)
            }
        }
        let one = |n: usize| match at.get(&n).map(|v| &v[..]) {
            Some([i]) => Some(&placed[*i]),
            _ => None,
        };
        let plain = |s: &Style| s.corner.iter().all(|c| *c == 2.0 || c.is_infinite());
        let hole = |n: usize| -> Option<Hole> {
            let st = c.styles[n].as_ref()?;
            let p = one(n)?;
            let apart = |n: usize, s: &Style| s.opacity < 1.0 || !s.filter.is_empty() || !s.backdrop.is_empty() || has_mask(s) || s.blend != Blend::Normal || *s.clip_path != ClipPath::None || self.masks.contains_key(&n) || (self.blends || self.backs) && is_ctx(s, true, false);
            let page = |n: usize| c.dom.is_html(n, "html") || c.dom.is_html(n, "body");
            if page(n) || apart(n, st) || !plain(st) || st.vis != Vis::Visible || st.display == Disp::Inline || st.display.table_part() || p.rect.empty() {
                return None;
            }
            let (mut round, mut pos) = (None, st.pos);
            for u in c.dom.ups(n).skip(1) {
                let Some(s) = c.styles.get(u).and_then(|s| s.as_ref()) else { continue };
                if c.dom.elem(u).is_some_and(|e| e.ns != crate::dom::Ns::Html) || !page(u) && apart(u, s) {
                    return None;
                }
                // A positioned box escapes the clips between it and its containing block
                let holds = match pos {
                    Pos::Fixed => L::fixed_cb(s),
                    Pos::Absolute => s.pos != Pos::Static || s.will_cb & 4 != 0 || L::fixed_cb(s),
                    _ => true,
                };
                if !holds || s.display == Disp::Contents {
                    continue;
                }
                if (s.clips() || s.contain & 4 != 0 || s.clip.is_some()) && !page(u) {
                    let q = one(u)?;
                    if q.m.0[1] != 0.0 || q.m.0[3] != 0.0 || !q.m.affine() {
                        return None;
                    }
                    let rr = perched(s, &q.rect).inset(std::array::from_fn(|i| s.border[i].width()));
                    if !rr.square() && (s.ovx == s.ovy || s.contain & 4 != 0) {
                        if round.is_some() || !plain(s) || s.ovx == Overflow::Clip && s.ov_clip_margin != (BoxRef::Padding, 0.0) {
                            return None;
                        }
                        round = Some(Rounded { rect: rr.r.arr(), radii: rr.rad.map(|r| [r.0, r.1]), matrix: q.m.0 })
                    }
                }
                pos = s.pos
            }
            let rr = perched(st, &p.rect);
            Some(Hole { node: n, rect: rr.r.arr(), matrix: p.m.0, radii: rr.rad.map(|r| [r.0, r.1]), clip: p.clip.arr(), round })
        };
        asked.into_iter().filter_map(hole).collect()
    }

    // ------------------------------------------------------------ effects
    /// The background already painted under a box, filtered, and the shape where to put it.
    pub fn backdrop(&self, out: &Layer, form: Option<crate::bshape::Shaped>, st: &Style, r: &Rect, h: &H, clip: &Clip) -> Option<(Layer, Clip)> {
        let rr = perched(st, r);
        let c = if let Some(s) = &form { self.shaped_outer(s, h, &clip.cut(out.bounds())) } else if rr.square() { clip.rect(h, &rr.r) } else { clip.path(h, &rr.path(), false) }.cut(out.bounds());
        if c.empty() {
            return None;
        }
        let mut l = Layer::new(c.r);
        // Edges repeated as a mirror, like Chromium
        for y in 0..l.h {
            let o = ((y + l.y - out.y) * out.w + l.x - out.x) as usize * 4;
            let d = (y * l.w) as usize * 4;
            let n = l.w as usize * 4;
            l.px[d..d + n].copy_from_slice(&out.px[o..o + n])
        }
        for f in st.backdrop.iter() {
            l = match f {
                Filter::Blur(s) => blur_mirror(&l, s * h.scale_of()),
                // The backdrop stays in sRGB
                Filter::Url(u) => crate::svg::filter(self, u, l, h, r, true, false),
                f => crate::fx::simple(l, f, h),
            }
        }
        Some((l, c))
    }
    pub fn filter(&self, l: Layer, f: &Filter, h: &H, r: &Rect, taint: bool) -> Layer {
        match f {
            Filter::Url(u) => crate::svg::filter(self, u, l, h, r, false, taint),
            f => crate::fx::simple(l, f, h),
        }
    }
    fn mask(&self, l: &mut Layer, f: &Rc<Frag>, st: &Rc<Style>, r: &Rect, h: &H) {
        let mut acc: Option<Layer> = None;
        let c = Clip { r: l.bounds(), m: None };
        let layers: Vec<&BgLayer> = st.mask.iter().filter(|m| m.image != Img::None).collect();
        for m in layers.iter().rev() {
            let mut k = Layer::new(l.bounds());
            let mut lum = m.lum.unwrap_or(false);
            let svg = if let Img::Url(u) = &m.image { crate::svg::mask(self, u, r, st.zoom, h, &c) } else { None };
            if let Some((z, lu)) = svg {
                k = z;
                if m.lum.is_none() {
                    lum = lu
                }
            } else {
                let s = strip(f, r);
                let cut = if s.is_some() {
                    Some(RRect::rect(match m.clip {
                        BoxRef::Padding => r.inset(f.bor),
                        BoxRef::Content => r.inset(std::array::from_fn(|i| f.bor[i] + f.pad[i])),
                        _ => *r,
                    }))
                } else {
                    // Trimmed to whole pixels, rounded corners included
                    match m.clip {
                        BoxRef::Padding => Some(perched(st, r).inset(f.bor)),
                        BoxRef::Content => Some(RRect { r: snap(&r.inset(std::array::from_fn(|i| f.bor[i] + f.pad[i]))), ..perched(st, r).inset(std::array::from_fn(|i| f.bor[i] + f.pad[i])) }),
                        BoxRef::Border => Some(perched(st, r)),
                        _ => None,
                    }
                };
                let s = s.unwrap_or(*r);
                match everywhere(h, l).filter(|_| m.clip == BoxRef::NoClip) {
                    Some(a) => self.layer(&mut k, h, &c, st, m, &s, f.bor, f.pad, None, &a, Blend::Normal),
                    None => self.layer(&mut k, h, &c, st, m, &s, f.bor, f.pad, cut, &cut.map_or(snap(r), |c| c.r), Blend::Normal),
                }
            }
            mask_with(&mut acc, k, m.comp, lum)
        }
        if st.mask_border.src != Img::None {
            let mut k = Layer::new(l.bounds());
            self.border_image(&mut k, h, &c, st, &st.mask_border.clone(), &snap(r), f.bor);
            acc = Some(match acc {
                None => k,
                Some(mut a) => {
                    for (d, s) in a.px.chunks_exact_mut(4).zip(k.px.chunks_exact(4)) {
                        d[3] = (d[3] as u32 * s[3] as u32 / 255) as u8
                    }
                    a
                }
            })
        }
        if let Some(a) = acc {
            crate::svg::apply_mask(l, &a, false)
        }
    }
    pub fn refbox(&self, f: &Frag, b: BoxRef, r: &Rect) -> RRect {
        let rr = rrect(&f.st, r);
        match b {
            BoxRef::Padding => rr.inset(f.bor),
            BoxRef::HalfBorder => rr.inset(f.bor.map(|b| b / 2.0)),
            BoxRef::Content | BoxRef::Fill => rr.inset(std::array::from_fn(|i| f.bor[i] + f.pad[i])),
            BoxRef::Margin => {
                let m = self.l.margin(&f.st, r.w);
                let o = crate::shapes::grow;
                RRect { r: Rect { x: r.x - m[3], y: r.y - m[0], w: r.w + m[1] + m[3], h: r.h + m[0] + m[2] }, rad: [o(rr.rad[0], m[3], m[0]), o(rr.rad[1], m[1], m[0]), o(rr.rad[2], m[1], m[2]), o(rr.rad[3], m[3], m[2])], shape: rr.shape, cut: rr.cut }
            }
            _ => rr,
        }
    }

    // ------------------------------------------------------------ decoration
    fn deco(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: &Clip) {
        let st = &f.st;
        let b = f.bx.as_ref().unwrap();
        if st.bg.iter().any(|l| l.fixed) {
            let mut u = self.up(b.id);
            while u.is_some_and(|u| !u.1.has_transform()) {
                u = u.and_then(|u| self.up(u.0))
            }
            self.moved.set(st.has_transform() || u.is_some())
        }
        if st.box_deco_clone {
            let v = L::pieces(f);
            if !v.is_empty() {
                for (p, l) in v {
                    let mut g = Rc::try_unwrap(dup(f)).ok().unwrap();
                    g.kids = Default::default();
                    let (mut dx, mut dy) = (0.0, p);
                    if st.wm.vertical() {
                        (dx, dy) = (if st.wm.flipped() { f.w - p - l } else { p }, 0.0);
                        g.w = l
                    } else {
                        g.h = l
                    }
                    self.deco(out, &Rc::new(g), x + dx, y + dy, m, clip)
                }
                return;
            }
        }
        let r = Rect::new(x, y, f.w, f.h);
        let mut r = r;
        let mut bor = f.bor;
        let mut hole = None;
        if matches!(st.display, Disp::RowGroup | Disp::HeaderGroup | Disp::FooterGroup | Disp::Row | Disp::Column | Disp::ColumnGroup) {
            // The shadows of the rows are seen, not their borders
            for h in st.bshadow.iter().rev().filter(|h| !h.inset && !f.hide) {
                self.shadow(out, m, clip, &RRect::rect(snap(&r)), h, st.bgc.srgb()[3] >= 1.0)
            }
            return;
        }
        if let Some((k, on)) = f.rules.first().filter(|_| is_fieldset(b)) {
            // Fieldset: the border goes through the middle of the legend
            if *on {
                let v = st.wm.vertical();
                let d = if v { k.w - f.bor[if st.wm.flipped() { 1 } else { 3 }] } else { k.h - f.bor[0] } / 2.0;
                if d > 0.0 && !v {
                    r.y += d;
                    r.h -= d
                } else if d > 0.0 {
                    r.w -= d;
                    if !st.wm.flipped() {
                        r.x += d
                    }
                }
            }
            hole = Some(k.off(x, y))
        }
        let s = snap(&r);
        if let FK::Inline(a, z) = f.k {
            let e = crate::inline::sides(st.wm);
            let (l, q) = if st.rtl() { (e[1], e[3]) } else { (e[3], e[1]) };
            if !a {
                bor[l] = 0.0
            }
            if !z {
                bor[q] = 0.0
            }
        }
        let collapsed = st.bcollapse == BorderCollapse::Collapse && matches!(st.display, Disp::Table | Disp::InlineTable | Disp::Cell);
        let mut rr = perched(st, &r);
        if collapsed {
            rr = RRect::rect(s)
        }
        if let FK::Inline(a, z) = f.k {
            // The cut side is not rounded, and does not squeeze the rounding of the other
            let (s, e) = if st.rtl() { (z, a) } else { (a, z) };
            let keep = if st.wm.vertical() { [s, s, e, e] } else { [s, e, e, s] };
            if !(a && z) {
                rr = RRect { r: snap(&r), ..corners(st, &r, keep) }.fit()
            }
        }
        let is_canvas = self.canvas == Some(b.id);
        if b.node.is_some() && b.node == self.until.get() {
            return self.halted.set(true);
        }
        let open = b.node.is_some_and(|n| self.holes.contains(&n));
        if let Some(s) = self.shaped(f, x, y).filter(|_| !(st.appearance && !st.themed && b.ctl.is_some())) {
            return self.shaped_deco(out, f, &s, x, y, m, clip, !is_canvas && has_bg(st), open);
        }
        // Drop shadows
        if !st.bshadow.is_empty() {
            let cut;
            let mut rr = rr;
            let clip = match f.k {
                // Nothing sticks out on the side where the box continues on another line
                FK::Inline(a, z) if !((a || f.cut as u8 & 1 != 0) && (z || f.cut as u8 & 2 != 0)) => {
                    let (a, z) = (a || f.cut as u8 & 1 != 0, z || f.cut as u8 & 2 != 0);
                    let (a, z) = if st.rtl() { (z, a) } else { (a, z) };
                    let (lo, hi) = (if a { 1e4 } else { 0.0 }, if z { 1e4 } else { 0.0 });
                    let q = if st.wm.vertical() { Rect::new(s.x - 1e4, s.y - lo, s.w + 2e4, s.h + lo + hi) } else { Rect::new(s.x - lo, s.y - 1e4, s.w + lo + hi, s.h + 2e4) };
                    cut = clip.rect(m, &q);
                    // The shadow, however, continues up to the break
                    let far = st.bshadow.iter().map(|h| h.x.abs().max(h.y.abs()) + 2.0 * h.blur + h.spread.abs()).fold(0.0, f32::max).ceil();
                    let (lo, hi) = (if a { 0.0 } else { far }, if z { 0.0 } else { far });
                    let q = &mut rr.r;
                    if st.wm.vertical() { (q.y, q.h) = (q.y - lo, q.h + lo + hi) } else { (q.x, q.w) = (q.x - lo, q.w + lo + hi) }
                    &cut
                }
                _ => clip,
            };
            for h in st.bshadow.iter().rev().filter(|h| !h.inset) {
                self.shadow(out, m, clip, &rr, h, !is_canvas && st.bgc.srgb()[3] >= 1.0)
            }
        }
        let vis_b = |i: usize| bor[i] > 0.0 && !matches!(st.border[i].s, BStyle::None | BStyle::Hidden);
        if crate::controls::frame(self, out, f, &s, m, clip) {
            return self.inset_shadows(out, m, clip, st, &rr, bor);
        }
        if open {
            out.erase(&if rr.square() { clip.rect(m, &rr.r) } else { clip.path(m, &rr.path(), false) })
        } else if !is_canvas && has_bg(st) {
            // On its own layer, the background of a cell stops at the collapsed borders
            let inner;
            let clip = if collapsed && st.display == Disp::Cell && self.lifted(b) {
                inner = clip.rect(m, &snap(&Rect::new(r.x + bor[3], r.y + bor[0], (r.w - bor[1] - bor[3]).max(0.0), (r.h - bor[0] - bor[2]).max(0.0))));
                &inner
            } else {
                clip
            };
            self.masks_of(f, x, y, m, clip.cut(out.bounds()).r, st, |l, k| border::border(l, m, &rr, bor, std::array::from_fn(|i| if bor[i] > 0.0 { st.border[i].s } else { BStyle::None }), [Color::BLACK; 4], k, Blend::Normal));
            let round = !rr.square();
            let all_op = (0..4).all(|i| vis_b(i) && matches!(st.border[i].s, BStyle::Solid | BStyle::Double | BStyle::Groove | BStyle::Ridge | BStyle::Inset | BStyle::Outset) && self.bc(st, i).srgb()[3] == 1.0);
            let any_b = (0..4).any(vis_b);
            if st.scrolls() && st.bg.iter().any(|l| l.local) {
                // From the corner of the box to the end of the content
                let (w, h) = far(f);
                let p = snap(&r).inset(bor);
                self.inside.set(Some(Rect::new(p.x, p.y, p.w.max(w - bor[3]), p.h.max(h - bor[0]))))
            }
            let bleed = if !round || !any_b || st.bimage.src != Img::None || collapsed { 0 } else if all_op && f.cut == 0.0 { 1 } else { 2 };
            if bleed == 2 && st.bg.iter().all(|l| l.clip == BoxRef::Border) {
                // Background and border clipped together
                let c = clip.path(m, &rr.path(), false).cut(out.bounds());
                if !c.empty() {
                    let mut l = Layer::new(c.r);
                    let k = Clip { r: c.r, m: None };
                    self.background(&mut l, m, &k, st, &r, bor, f.pad, Some(RRect::rect(rr.r)), false);
                    self.inset_shadows(&mut l, m, &k, st, &rr, bor);
                    self.lines(&mut l, m, &k, st, &rr, bor, true);
                    out.compose(&l, &c, 1.0, Blend::Normal)
                }
                self.inside.set(None);
                return;
            }
            let shape = if bleed == 1 { rr.inset(std::array::from_fn(|i| bor[i] * if st.border[i].s == BStyle::Double { 1.0 / 6.0 } else { 0.5 })) } else { rr };
            self.strip.set(strip(f, &r));
            if !(round && st.clips() && bor == [0.0; 4] && !f.kids.is_empty() && !b_root(f) && covered(f, &Rect::new(0.0, 0.0, f.w, f.h), 4)) {
                self.background(out, m, clip, st, &r, bor, f.pad, Some(shape), false);
            }
            self.strip.set(None);
            self.inside.set(None)
        }
        self.inset_shadows(out, m, clip, st, &rr, bor);
        if collapsed {
            return;
        }
        if let Some(h) = hole {
            let mut p = rect_path(&Rect::new(-1e6, -1e6, 2e6, 2e6));
            let h = match (st.wm.vertical(), st.wm.flipped()) {
                (false, _) => Rect { y: h.y.min(r.y), h: h.h.max(f.bor[0]), ..h },
                (_, false) => Rect { x: h.x.min(r.x), w: h.w.max(f.bor[3]), ..h },
                _ => {
                    let w = h.w.max(f.bor[1]);
                    Rect { x: h.r().max(r.r()) - w, w, ..h }
                }
            };
            RRect::rect(h).add(&mut p);
            let c = clip.path(m, &p, true);
            return self.borders(out, m, &c, st, &rr, bor, strip(f, &r));
        }
        self.borders(out, m, clip, st, &rr, bor, strip(f, &r))
    }
    fn inset_shadows(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Style, rr: &RRect, bor: [f32; 4]) {
        for h in st.bshadow.iter().rev().filter(|h| h.inset) {
            let i = rr.inset(bor);
            if i.r.empty() {
                continue;
            }
            let c = if i.square() && m.axis() {
                // An upright box clips sharply, on the pixel grid
                let z = i.r.map(m);
                let (x, y) = (z.x.round(), z.y.round());
                clip.rect(&H::ID, &Rect::new(x, y, z.r().round() - x, z.b().round() - y))
            } else if i.square() && m.affine() {
                // Rotated, it clips without smoothing
                let z = clip.cut(out.bounds());
                if z.empty() {
                    continue;
                }
                let mut k = cover(m, &i.path(), false, z.r);
                k.a.iter_mut().for_each(|a| *a = if *a >= 128 { 255 } else { 0 });
                z.with(Rc::new(k))
            } else {
                clip.path(m, &i.path(), false)
            }
            .cut(out.bounds());
            if c.empty() {
                continue;
            }
            let mut q = i;
            q.r = q.r.off(h.x, h.y);
            let q = if h.spread >= 0.0 { q.inset([h.spread; 4]) } else { q.outset(-h.spread) };
            if h.blur <= 0.0 {
                // The hole stops at the edge of the box
                if !q.square() && !q.r.empty() {
                    let mut k = cover(m, &i.path(), false, c.r);
                    let z = cover(m, &q.path(), false, c.r);
                    for y in 0..z.h {
                        for x in 0..z.w {
                            let (u, v) = (x + z.x - k.x, y + z.y - k.y);
                            if (0..k.w).contains(&u) && (0..k.h).contains(&v) {
                                let a = &mut k.a[(v * k.w + u) as usize];
                                *a = a.saturating_sub(z.a[(y * z.w + x) as usize])
                            }
                        }
                    }
                    out.mask(&k, &clip.cut(c.r), &solid(&h.color), Blend::Normal);
                    continue;
                }
                let mut p = i.path();
                let hole = q.r.inter(&i.r);
                if !hole.empty() {
                    p.extend(rect_path(&hole))
                }
                out.fill(m, &p, true, &c, &solid(&h.color), Blend::Normal);
                continue;
            }
            let sg = h.blur / 2.0 * m.scale_of();
            let e = (sg * 3.0).ceil() as i32 + 2;
            let b = [c.r[0] - e, c.r[1] - e, c.r[2] + e, c.r[3] + e];
            let mut p = q.path();
            if q.r.empty() {
                p.clear()
            }
            let k = cover(m, &p, false, b);
            // Everything except the hole
            let mut z = Mask { x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1], a: vec![255; ((b[2] - b[0]) * (b[3] - b[1])) as usize] };
            if k.w > 0 {
                for (y, k_row) in k.a.chunks_exact(k.w as usize).enumerate() {
                    let i = ((y as i32 + k.y - z.y) * z.w + k.x - z.x) as usize;
                    for (z, k) in z.a[i..].iter_mut().zip(k_row) {
                        *z = 255 - k
                    }
                }
            }
            out.mask(&blur_mask(&z, sg, sg), &c, &solid(&h.color), Blend::Normal)
        }
    }
    fn shadow(&self, out: &mut Layer, m: &H, clip: &Clip, rr: &RRect, h: &Shadow, full: bool) {
        if h.color.is_clear() {
            return;
        }
        let mut q = rr.outset(h.spread);
        q.r = q.r.off(h.x, h.y);
        if q.r.empty() {
            return;
        }
        // The box itself stays empty; opaque, it covers one pixel of its shadow
        let hole = if full { rr.inset([1.0; 4]) } else { rr.clone() };
        let rr = &hole;
        if rr.r.empty() {
            return self.shade(out, m, &clip.cut(out.bounds()), h, &q);
        }
        let far = q.r.grow(h.blur * 2.0 + 10.0).union(&rr.r.grow(10.0));
        let c = if rr.square() && m.axis() || !m.affine() {
            let mut p = rect_path(&far);
            if m.axis() {
                // An upright hole falls sharply on the grid
                let z = rr.r.map(m);
                let (x, y) = (z.x.round(), z.y.round());
                let z = Rect::new(x, y, z.r().round() - x, z.b().round() - y);
                p = rect_path(&far.map(m));
                p.extend(rect_path(&z));
                return self.shade(out, m, &clip.path(&H::ID, &p, true).cut(out.bounds()), h, &q);
            }
            rr.add(&mut p);
            clip.path(m, &p, true).cut(out.bounds())
        } else {
            let v = [m.at(far.x, far.y), m.at(far.r(), far.y), m.at(far.x, far.b()), m.at(far.r(), far.b())];
            let b = v.iter().fold([f32::MAX, f32::MAX, f32::MIN, f32::MIN], |b, v| [b[0].min(v.0), b[1].min(v.1), b[2].max(v.0), b[3].max(v.1)]);
            let c = clip.cut(out.bounds()).cut([b[0].floor() as i32, b[1].floor() as i32, b[2].ceil() as i32, b[3].ceil() as i32]);
            if c.empty() {
                return;
            }
            let mut k = cover(m, &rr.path(), false, c.r);
            if rr.square() {
                // A straight hole is cut without smoothing, even rotated
                k.a.iter_mut().for_each(|a| *a = if *a >= 128 { 255 } else { 0 })
            }
            c.with(Rc::new(crate::bshape::except(&k, c.r)))
        };
        self.shade(out, m, &c, h, &q)
    }
    /// Shadow of the box `q`, in the area `c`.
    fn shade(&self, out: &mut Layer, m: &H, c: &Clip, h: &Shadow, q: &RRect) {
        if c.empty() {
            return;
        }
        let sg = h.blur / 2.0 * m.scale_of();
        if sg <= 0.0 {
            return out.fill(m, &q.path(), false, c, &solid(&h.color), Blend::Normal);
        }
        if q.square() && m.axis() {
            let (a, b) = (m.at(q.r.x, q.r.y), m.at(q.r.r(), q.r.b()));
            let d = Rect::new(a.0.min(b.0), a.1.min(b.1), (a.0 - b.0).abs(), (a.1 - b.1).abs());
            if let Some(k) = rect_shadow(&d, sg, c.r) {
                return out.mask(&k, c, &solid(&h.color), Blend::Normal);
            }
        }
        let e = (sg * 3.0).ceil() as i32 + 2;
        if m.0[1] == 0.0 && m.0[3] == 0.0 && m.affine() && m.0[0] > 0.0 && m.0[4] > 0.0 && sg < 100.0 {
            // The middle of the shadow is plain: a small box is blurred, and kept for the next ones
            let (kx, ky) = (m.0[0], m.0[4]);
            let (mut a, mut b) = (m.at(q.r.x, q.r.y), m.at(q.r.r(), q.r.b()));
            let rad = q.rad.map(|r| (r.0 * kx, r.1 * ky));
            // A rounded box large enough for its blur is placed on the pixel grid, widened if needed
            let win = (sg * 1.8799712 + 0.5).floor() as i32;
            let gap = if sg < 2.0 { crate::raster::bell_small(sg).len() as i32 - 1 } else if win % 2 == 1 { 3 * (win / 2) } else { 3 * (win / 2) - 1 };
            let most = |v: [f32; 4]| v[0].max(v[1]).ceil() + v[2].max(v[3]).ceil() + 2.0 * gap as f32 + 1.0;
            if q.shape == [2.0; 4] && most([rad[0].0, rad[3].0, rad[1].0, rad[2].0]) < b.0 - a.0 && most([rad[0].1, rad[1].1, rad[2].1, rad[3].1]) < b.1 - a.1 {
                (a, b) = ((a.0.floor(), a.1.floor()), (b.0.ceil(), b.1.ceil()))
            }
            let cut: [(f32, f32); 4] = std::array::from_fn(|i| if i % 2 == 0 { (q.cut[i].0 * kx, q.cut[i].1 * ky) } else { (q.cut[i].0 * ky, q.cut[i].1 * kx) });
            let far = cut.iter().fold(0f32, |a, b| a.max(b.0.abs()).max(b.1.abs()));
            let side = |v: [f32; 4]| (v.iter().fold(0f32, |a, b| a.max(*b)) + far).ceil() as i32 + e;
            let (nx, ny) = (side(rad.map(|r| r.0)), side(rad.map(|r| r.1)));
            let (x, y) = (a.0.floor(), a.1.floor());
            let (bw, bh) = (b.0 - a.0, b.1 - a.1);
            let more = (((bw - 2.0 * nx as f32).floor() as i32 - 4).max(0), ((bh - 2.0 * ny as f32).floor() as i32 - 4).max(0));
            let r = Rect::new(a.0 - x, a.1 - y, bw - more.0 as f32, bh - more.1 as f32);
            let mut key = [0u32; 16];
            let v = [r.x, r.y, r.w, r.h, sg].into_iter().chain(rad.iter().flat_map(|r| [r.0, r.1])).map(|v| (v * 256.0).round() as u32);
            key.iter_mut().zip(v).for_each(|(k, v)| *k = v);
            key[13] = q.shape[0].to_bits() ^ q.shape[1].to_bits().rotate_left(8);
            key[15] = cut.iter().fold(0u32, |k, c| k.rotate_left(8) ^ (c.0 * 256.0).round() as i32 as u32 ^ ((c.1 * 256.0).round() as i32 as u32).rotate_left(13));
            key[14] = q.shape[2].to_bits() ^ q.shape[3].to_bits().rotate_left(8);
            let kept = self.g.shadows.borrow().get(&key).cloned();
            let k = kept.unwrap_or_else(|| {
                let s = RRect { r, rad, shape: q.shape, cut };
                let k = Rc::new(blur_mask(&cover(&H::ID, &s.path(), false, [-e, -e, r.r().ceil() as i32 + e, r.b().ceil() as i32 + e]), sg, sg));
                let mut t = self.g.shadows.borrow_mut();
                if t.len() > 500 {
                    t.clear()
                }
                t.insert(key, k.clone());
                k
            });
            let cut = (nx + 1 - k.x, ny + 1 - k.y);
            let k = stretch(&k, cut, more, (x as i32, y as i32), c.r);
            return out.mask(&k, c, &solid(&h.color), Blend::Normal);
        }
        let k = cover(m, &q.path(), false, [c.r[0] - e, c.r[1] - e, c.r[2] + e, c.r[3] + e]);
        let k = blur_mask(&k, sg, sg);
        out.mask(&k, c, &solid(&h.color), Blend::Normal)
    }
    pub fn bc(&self, st: &Style, i: usize) -> Color {
        // An embossed border without its own colour is grey, whatever the text colour
        st.border[i].c.unwrap_or(if matches!(st.border[i].s, BStyle::Inset | BStyle::Outset | BStyle::Groove | BStyle::Ridge) && !st.display.table_part() && !matches!(st.display, Disp::Table | Disp::InlineTable) { Color::rgb8(238, 238, 238) } else { st.color })
    }
    #[allow(clippy::too_many_arguments)]
    fn borders(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Style, rr: &RRect, bor: [f32; 4], row: Option<Rect>) {
        if let Some(z) = row.filter(|_| st.bimage.src != Img::None) {
            // Broken into several lines, the image goes around the lines placed end to end
            let bor = std::array::from_fn(|i| st.border[i].width());
            let o: [f32; 4] = std::array::from_fn(|i| match &st.bimage.outset[i] {
                Ok(l) => -l.get(0.0),
                Err(k) => -k * bor[i],
            });
            if self.border_image(out, m, &clip.rect(m, &rr.r.inset(o)), st, &st.bimage.clone(), &snap(&z), bor) {
                return;
            }
        }
        if st.bimage.src != Img::None && self.border_image(out, m, clip, st, &st.bimage.clone(), &rr.r, bor) {
            return;
        }
        if bor.iter().all(|b| *b <= 0.0) {
            return;
        }
        self.lines(out, m, clip, st, rr, bor, false)
    }
    #[allow(clippy::too_many_arguments)]
    fn lines(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Style, rr: &RRect, bor: [f32; 4], spill: bool) {
        border::lined(out, m, rr, bor, std::array::from_fn(|i| if bor[i] > 0.0 { st.border[i].s } else { BStyle::None }), std::array::from_fn(|i| self.bc(st, i)), clip, Blend::Normal, spill)
    }
    fn outline(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: &Clip) {
        let st = &f.st;
        if self.shaped_outline(out, f, x, y, m, clip) {
            return;
        }
        let r = Rect::new(x, y, f.w, f.h);
        let r = snap(&r);
        let w = st.outline.width();
        let c = st.outline.c.unwrap_or(st.color);
        if st.outline_auto {
            // The stroke goes on the edge, or on the border if there is one all around
            let d = st.outline_off.max(-r.w.min(r.h) / 2.0) - if f.bor.iter().all(|b| *b > 0.0) { 1.0 } else { 0.0 };
            let mut q = rrect(st, &r).widen(d);
            let least = if st.appearance && f.bx.as_ref().is_some_and(|b| b.ctl.is_some()) { 2.0 } else { 3.0 };
            for i in (0..4).filter(|i| q.shape[*i] == 2.0) {
                let r = q.rad[i];
                q.rad[i] = (r.0.max(least).min(q.r.w / 2.0), r.1.max(least).min(q.r.h / 2.0))
            }
            // A light rim, half hidden below, sets it apart from the background
            let s = Stroke::new(2.0);
            out.stroke(m, &q.widen(1.0).path(), &s, clip, &solid(&HALO), Blend::Normal);
            out.stroke(m, &q.path(), &s, clip, &solid(&c), Blend::Normal);
            return;
        }
        // The outer edge keeps at least twice the thickness of the stroke
        let (ox, oy) = (st.outline_off.max(-r.w / 2.0) + w, st.outline_off.max(-r.h / 2.0) + w);
        let mut q = rrect(st, &r).widen(ox.max(oy));
        q.r = Rect { x: r.x - ox, y: r.y - oy, w: r.w + 2.0 * ox, h: r.h + 2.0 * oy };
        border::border(out, m, &q, [w; 4], [st.outline.s; 4], [c; 4], clip, Blend::Normal)
    }

    // ------------------------------------------------------------ backgrounds
    fn canvas_bg(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Rc<Style>, r: &Rect, f: &Frag) {
        if self.probe.is_some() {
            return;
        }
        let c = clip.cut(out.bounds());
        self.moved.set(false);
        if !st.bgc.is_clear() {
            out.rect(c.r, &c, &solid(&st.bgc), Blend::Normal)
        }
        // An image does not go under the room reserved for the scrollbar
        let g = crate::layout::gutter(&f.st);
        let c = if g == [0.0; 4] { c } else { c.rect(m, &Rect::new(0.0, 0.0, self.vw, 1e6).inset([0.0, g[1], 0.0, g[3]])) };
        for l in st.bg.iter().rev() {
            let big = Rect::new(-1e5, -1e5, 2e5, 2e5);
            self.layer(out, m, &c, st, l, r, f.bor, f.pad, None, &big, l.blend)
        }
    }
    /// Prepares the clips of a background that is only seen in the text or in the border.
    #[allow(clippy::too_many_arguments)]
    pub fn masks_of(&self, f: &Rc<Frag>, x: f32, y: f32, m: &H, r: [i32; 4], st: &Style, border: impl FnOnce(&mut Layer, &Clip)) {
        let has = |a: BoxRef| st.bg.iter().any(|l| l.clip == a || l.clip == BoxRef::BorderText);
        if r[0] >= r[2] || r[1] >= r[3] {
            return;
        }
        let k = Clip { r, m: None };
        let mask = |l: Layer| Some(Rc::new(Mask { x: l.x, y: l.y, w: l.w, h: l.h, a: l.px.chunks_exact(4).map(|p| p[3]).collect() }));
        if has(BoxRef::Text) {
            let mut l = Layer::new(r);
            self.texts(&mut l, f, x, y, y, m, &k);
            *self.tmask.borrow_mut() = mask(l)
        }
        if has(BoxRef::BorderArea) {
            let mut l = Layer::new(r);
            border(&mut l, &k);
            *self.bmask.borrow_mut() = mask(l)
        }
    }
    /// Clip of a background placed in the text, in the border or in both.
    fn inked(&self, clip: &Clip, b: BoxRef) -> Clip {
        let (t, a) = (self.tmask.borrow(), self.bmask.borrow());
        match (b, &*t, &*a) {
            (BoxRef::Text, Some(t), _) => clip.with(t.clone()),
            (BoxRef::BorderArea, _, Some(a)) => clip.with(a.clone()),
            (BoxRef::BorderText, Some(t), Some(a)) => clip.with(Rc::new(Mask { a: t.a.iter().zip(&a.a).map(|(t, a)| *t.max(a)).collect(), ..Mask { x: t.x, y: t.y, w: t.w, h: t.h, a: vec![] } })),
            _ => clip.clone(),
        }
    }
    /// Colour then images, from the last to the first.
    #[allow(clippy::too_many_arguments)]
    pub fn background(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Rc<Style>, r: &Rect, bor: [f32; 4], pad: [f32; 4], shape: Option<RRect>, cell: bool) {
        let s = snap(r);
        if m.affine() && bor == [0.0; 4] && self.speck(out, m, clip, st, &s, shape.as_ref()) {
            return;
        }
        let rr = shape.unwrap_or(RRect::rect(s));
        let full_rr = if cell { RRect::rect(s) } else { perched(st, r) };
        let clipped = |b: BoxRef| -> RRect {
            match b {
                // The scrolling background stops at the border
                BoxRef::Border if self.inside.get().is_some() => full_rr.inset(bor),
                BoxRef::Padding => full_rr.inset(bor),
                BoxRef::Content => full_rr.inset(std::array::from_fn(|i| bor[i] + pad[i])),
                // An outline drawn by border-shape can leave the box; the clip stops at it
                BoxRef::BorderArea | BoxRef::BorderText => RRect::rect(Rect::new(s.x - s.w, s.y - s.h, 3.0 * s.w, 3.0 * s.h)),
                _ => rr,
            }
        };
        let blends = st.bg.iter().any(|l| l.blend != Blend::Normal && l.image != Img::None);
        if blends {
            let c = clip.cut(out.bounds());
            let e = m;
            let (a, b) = (e.at(s.x, s.y), e.at(s.r(), s.b()));
            let c2 = if m.axis() { c.cut([a.0.min(b.0).floor() as i32, a.1.min(b.1).floor() as i32, a.0.max(b.0).ceil() as i32, a.1.max(b.1).ceil() as i32]) } else { c.clone() };
            if c2.empty() {
                return;
            }
            let mut l = Layer::new(c2.r);
            let k = full(&c2);
            self.bg_layers(&mut l, m, &k, st, r, bor, pad, &clipped);
            out.compose(&l, &c2, 1.0, Blend::Normal);
            return;
        }
        // Several layers with round corners: painted together, clipped only once
        let k = st.bg.last().map_or(BoxRef::Border, |l| l.clip);
        let n = st.bg.iter().filter(|l| l.image != Img::None).count() + !st.bgc.is_clear() as usize;
        if n > 1 && matches!(k, BoxRef::Border | BoxRef::Padding | BoxRef::Content) && self.inside.get().is_none() && self.strip.get().is_none() && st.bg.iter().all(|l| l.clip == k) {
            let q = clipped(k);
            let c = if q.square() { Clip { r: [0; 4], m: None } } else { clip.path(m, &q.path(), false).cut(out.bounds()) };
            if !q.square() {
                if !c.empty() {
                    let mut l = Layer::new(c.r);
                    self.bg_layers(&mut l, m, &Clip { r: c.r, m: None }, st, r, bor, pad, &|_| RRect::rect(q.r));
                    out.compose(&l, &c, 1.0, Blend::Normal)
                }
                return;
            }
        }
        self.bg_layers(out, m, clip, st, r, bor, pad, &clipped)
    }
    /// Very reduced page: a box of less than two pixels is painted in a single colour, without drawing its outline.
    fn speck(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Style, s: &Rect, shape: Option<&RRect>) -> bool {
        let z = m.scale_of();
        if z >= 0.5 || s.w * z >= 2.0 || s.h * z >= 2.0 || s.w.min(s.h) * z < 0.25 || self.inside.get().is_some() || self.strip.get().is_some() {
            return false;
        }
        let plain = |l: &BgLayer| match &l.image {
            Img::None => l.clip != BoxRef::Text,
            Img::Grad(_) => l.blend == Blend::Normal && !l.fixed && matches!(l.clip, BoxRef::Border | BoxRef::Padding) && matches!(l.size, BgSize::Len(None, None) | BgSize::Cover | BgSize::Contain),
            _ => false,
        };
        if !st.bg.iter().all(plain) {
            return false;
        }
        let Some(inv) = m.inv() else { return true };
        let (x, y) = m.at(s.x + s.w / 2.0, s.y + s.h / 2.0);
        let (w, h) = if m.0[1].abs() > m.0[0].abs() { (s.h * z / 2.0, s.w * z / 2.0) } else { (s.w * z / 2.0, s.h * z / 2.0) };
        let k = shape.map_or(1.0, |q| 1.0 - q.rad.iter().map(|r| r.0 * r.1).sum::<f32>() * (1.0 - std::f32::consts::FRAC_PI_4) / (s.w * s.h));
        let r = [x - w, y - h, x + w, y + h];
        if !st.bgc.is_clear() {
            let c = crate::raster::pm(&st.bgc);
            out.speck(r, k, clip, |_, _| c)
        }
        for l in st.bg.iter().rev() {
            if let Img::Grad(g) = &l.image {
                let (g, i) = (GradF::new(g, s.w, s.h, st.color), &inv.0);
                out.speck(r, k, clip, |x, y| tile::to8(g.at(i[0] * x + i[1] * y + i[2] - s.x, i[3] * x + i[4] * y + i[5] - s.y)))
            }
        }
        true
    }
    #[allow(clippy::too_many_arguments)]
    fn bg_layers(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Rc<Style>, r: &Rect, bor: [f32; 4], pad: [f32; 4], clipped: &dyn Fn(BoxRef) -> RRect) {
        if !st.bgc.is_clear() {
            let k = st.bg.last().map(|l| l.clip).unwrap_or(BoxRef::Border);
            let clip = &self.inked(clip, k);
            let q = clipped(k);
            if q.square() {
                out.frect(m, &q.r, clip, &solid(&st.bgc), Blend::Normal)
            } else {
                out.fill(m, &q.path(), false, clip, &solid(&st.bgc), Blend::Normal)
            }
        }
        for l in st.bg.iter().rev() {
            if l.image == Img::None {
                continue;
            }
            let q = clipped(l.clip);
            let shape = if q.square() { None } else { Some(q) };
            let c = self.inked(clip, l.clip);
            match self.strip.get() {
                Some(z) => self.layer(out, m, &c, st, l, &z, bor, pad, Some(shape.unwrap_or(RRect::rect(q.r))), &q.r, l.blend),
                None => self.layer(out, m, &c, st, l, r, bor, pad, shape, &q.r, l.blend),
            }
        }
    }
    /// A background image. `area`: painted area.
    #[allow(clippy::too_many_arguments)]
    pub fn layer(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Rc<Style>, l: &BgLayer, r: &Rect, bor: [f32; 4], pad: [f32; 4], shape: Option<RRect>, area: &Rect, blend: Blend) {
        if l.image == Img::None {
            return;
        }
        let m = *m;
        let mut area = *area;
        let within = |s: Rect| match l.origin {
            BoxRef::Border => s,
            BoxRef::Content => s.inset(std::array::from_fn(|i| bor[i] + pad[i])),
            _ => s.inset(bor),
        };
        // Positioning area snapped to the pixel, the same with its fractions, and the frame from which it is measured
        let (pos, exact, from) = if l.fixed && !self.moved.get() {
            let v = Rect::new(0.0, 0.0, self.vw, self.vh);
            (v, v, v)
        } else if let Some(z) = self.inside.get().filter(|_| l.local) {
            let v = match l.origin {
                BoxRef::Border => z.inset(bor.map(|b| -b)),
                BoxRef::Content => z.inset(pad),
                _ => z,
            };
            (v, v, v)
        } else {
            (within(snap(r)), within(*r), *r)
        };
        if matches!(l.clip, BoxRef::Padding | BoxRef::Content) && shape.is_none() && area.w < 1e5 {
            let s = snap(r);
            area = if l.clip == BoxRef::Padding { s.inset(bor) } else { s.inset(std::array::from_fn(|i| bor[i] + pad[i])) }
        }
        let (iw, ih, ir) = self.natural(&l.image);
        let (iw, ih) = (iw.map(|v| v * st.zoom), ih.map(|v| v * st.zoom));
        let (pw, ph) = (pos.w, pos.h);
        // Size of a tile
        let concrete = |w: Option<f32>, h: Option<f32>| -> (f32, f32) {
            match (w, h) {
                (Some(w), Some(h)) => (w, h),
                (Some(w), None) => (w, ir.map(|r| w / r).or(ih).unwrap_or(ph)),
                (None, Some(h)) => (ir.map(|r| h * r).or(iw).unwrap_or(pw), h),
                (None, None) => match (iw, ih, ir) {
                    (Some(w), Some(h), _) => (w, h),
                    (Some(w), None, Some(r)) => (w, w / r),
                    (None, Some(h), Some(r)) => (h * r, h),
                    (Some(w), None, None) => (w, ph),
                    (None, Some(h), None) => (pw, h),
                    (None, None, Some(r)) => if pw / ph > r { (ph * r, ph) } else { (pw, pw / r) },
                    _ => (pw, ph),
                },
            }
        };
        let (mut tw, mut th) = match &l.size {
            BgSize::Len(w, h) => concrete(w.as_ref().map(|w| w.get(exact.w).max(0.0)), h.as_ref().map(|h| h.get(exact.h).max(0.0))),
            k => match ir {
                None => (pw, ph),
                Some(a) => {
                    let wide = pw / ph.max(1e-6) > a;
                    let fit_h = wide == (*k == BgSize::Contain);
                    let (mut w, mut h) = if fit_h { (ph * a, ph) } else { (pw, pw / a) };
                    // The dependent dimension is snapped if it falls less than a pixel away
                    if fit_h {
                        if (w - pw).abs() < 1.0 { w = pw }
                    } else if (h - ph).abs() < 1.0 {
                        h = ph
                    }
                    (w, h)
                }
            },
        };
        if tw <= 0.0 || th <= 0.0 {
            return;
        }
        let auto = matches!(&l.size, BgSize::Len(a, b) if a.is_none() || b.is_none());
        if l.repeat.0 == Rep::Round {
            let n = (pw / tw).round().max(1.0);
            let k = pw / n;
            if auto && l.repeat.1 != Rep::Round && matches!(&l.size, BgSize::Len(_, None)) {
                th *= k / tw
            }
            tw = k
        }
        if l.repeat.1 == Rep::Round {
            let n = (ph / th).round().max(1.0);
            let k = ph / n;
            if auto && l.repeat.0 != Rep::Round && matches!(&l.size, BgSize::Len(None, _)) {
                tw *= k / th
            }
            th = k
        }
        // A single image keeps its fractions to the end: its start and its size are each rounded on their own.
        // Returns the start of the tile, its step if it repeats, what is painted, and the stretching that fills whole pixels.
        let axis = |rep: Rep, p: &LP, (at, area): (f32, f32), (xat, xarea): (f32, f32), (from, wide): (f32, f32), t: f32| -> (f32, Option<f32>, Option<(f32, f32, f32)>) {
            let n = (area / t + 1e-3).floor();
            match rep {
                Rep::Space if n >= 2.0 => (at, Some(t + (area - n * t) / (n - 1.0)), None),
                Rep::No | Rep::Space => {
                    let o = crate::style::q(xat - from + p.get(xarea - t));
                    let (x, hid) = if o > 0.0 { ((from + o + 0.5).floor(), 0.0) } else { ((from + 0.5).floor(), -o) };
                    let left = t - hid;
                    let w = (left + 0.5).floor().max(1.0f32.min(left));
                    // What sticks out of the frame is cut on both sides of the rounding
                    let (ex, end) = (wide - o.max(0.0), (from + wide + 0.5).floor() - x);
                    if ex > 0.0 && ex <= left && end > 0.0 && end <= w { (x - hid, None, Some((x, end, ex))) } else { (x - hid, None, Some((x, w, left))) }
                }
                _ => (at + p.get(area - t), Some(t), None),
            }
        };
        // A page background or a mask without a clip is painted beyond the frame
        let far = |a: f32, b: f32, w: f32| if a < b - 1.0 { (a, f32::INFINITY) } else { (b, w) };
        let (mut x, sx, kx) = axis(l.repeat.0, &l.pos.0, (pos.x, pw), (exact.x, exact.w), far(area.x, from.x, from.w), tw);
        let (mut y, sy, ky) = axis(l.repeat.1, &l.pos.1, (pos.y, ph), (exact.y, exact.h), far(area.y, from.y, from.h), th);
        let mut a = area;
        if let Some((s, w, _)) = kx {
            let (l, r) = (a.x.max(s), a.r().min(s + w));
            a.x = l;
            a.w = r - l
        }
        if let Some((s, h, _)) = ky {
            let (t, b) = (a.y.max(s), a.b().min(s + h));
            a.y = t;
            a.h = b - t
        }
        if a.empty() {
            return;
        }
        let stretch = match (kx, ky) {
            (Some((s, w, u)), Some((t, h, v))) => {
                let (i, j) = (w / u, h / v);
                Some((s - (s - x) * i, t - (t - y) * j, i, j))
            }
            // A repeated picture of which a single tile covers the box is drawn once: the part
            // that the exact box shows fills the snapped box
            _ if !matches!(l.image, Img::Grad(_) | Img::Color(_)) => {
                let e = match l.clip {
                    BoxRef::Border => Some(*r),
                    BoxRef::Padding => Some(r.inset(bor)),
                    BoxRef::Content => Some(r.inset(std::array::from_fn(|i| bor[i] + pad[i]))),
                    _ => None,
                };
                e.and_then(|e| {
                    let one = |k: Option<(f32, f32, f32)>, x: f32, t: f32, (ax, aw): (f32, f32), ew: f32| {
                        let (s, w, u) = k.unwrap_or((ax, aw, ew));
                        ((w - u).abs() < 1.0 && u > 0.0 && s >= x - 1e-3 && s + u <= x + t + 1e-3).then(|| (s - (s - x) * w / u, w / u))
                    };
                    let (x, i) = one(kx, x, tw, (a.x, a.w), e.w)?;
                    let (y, j) = one(ky, y, th, (a.y, a.h), e.h)?;
                    Some((x, y, i, j))
                })
            }
            _ => None,
        };
        if let (Img::Url(u), Some((x, y, i, j))) = (&l.image, stretch) {
            if let Some(Image::Svg(s)) = self.res.image(u).as_deref() {
                // A drawing is painted in place if it falls between two pixels, or if, greatly enlarged, it would not fit in memory
                let whole = |v: f32| (v - v.round()).abs() < 1e-3;
                let ((p, q), (r, b)) = (m.at(x, y), m.at(x + tw * i, y + th * j));
                let odd = !(whole(p) && whole(q) && whole(r) && whole(b));
                if blend == Blend::Normal && (odd || tw as f64 * th as f64 * (m.scale_of() as f64).powi(2) > 3e7) {
                    let mut c = clip.rect(&m, &a);
                    if let Some(s) = shape {
                        c = c.path(&m, &s.path(), false)
                    }
                    let m = m.mul(&H::new(i, 0.0, 0.0, j, x, y));
                    return s.draw(self, out, &m, &c, &Rect::new(0.0, 0.0, tw, th), st.zoom);
                }
            }
        }
        let Some(mut src) = self.src_for(&l.image, tw, th, &m, st, stretch.is_none()) else { return };
        if let (Src::Bmp(_, ku, kv, _), Some((px, py, i, j))) = (&mut src, stretch) {
            (x, y) = (px, py);
            (*ku, *kv) = (*ku / i, *kv / j);
            (tw, th) = (tw * i, th * j)
        }
        let Some(inv) = m.inv() else { return };
        // A non-repeated image fills its rectangle snapped to the pixel
        // A single tile covers everything: its edges do not mix with those opposite
        let one = a.x >= x - 1e-3 && a.y >= y - 1e-3 && a.r() <= x + tw + 1e-3 && a.b() <= y + th + 1e-3;
        let (sx, sy) = if one { (None, None) } else { (sx, sy) };
        let t = Tile { src, inv, x, y, w: tw, h: th, sx, sy }.cells(&m, ((0.0, 0.0), (1.0, 1.0)));
        let p = tile::paint(&t);
        match shape {
            // The path alone gives the edge: cutting it by the rectangle too would count partial pixels twice
            Some(s) if a.x <= s.r.x + 1e-3 && a.y <= s.r.y + 1e-3 && a.r() >= s.r.r() - 1e-3 && a.b() >= s.r.b() - 1e-3 => out.fill(&m, &s.path(), false, clip, &p, blend),
            Some(s) => {
                let c = clip.path(&m, &s.path(), false);
                out.frect(&m, &a, &c, &p, blend)
            }
            None => out.frect(&m, &a, clip, &p, blend),
        }
    }
    /// Natural dimensions: width, height, ratio.
    pub fn natural(&self, i: &Img) -> (Option<f32>, Option<f32>, Option<f32>) {
        match i {
            Img::Url(u) => match self.res.image(u).as_deref() {
                Some(Image::Bitmap(b)) => (Some(b.w as f32), Some(b.h as f32), Some(b.w as f32 / b.h as f32)),
                Some(Image::Svg(s)) => s.size(),
                None => (None, None, None),
            },
            Img::Dense(i, d) => {
                let (w, h, r) = self.natural(i);
                // A vector drawing has no density
                if matches!(&**i, Img::Url(u) if matches!(self.res.image(u).as_deref(), Some(Image::Svg(_)))) {
                    return (w, h, r);
                }
                (w.map(|w| w / d), h.map(|h| h / d), r)
            }
            Img::CrossFade(v) => v.iter().map(|x| self.natural(&x.0)).find(|n| n.0.is_some()).unwrap_or((None, None, None)),
            _ => (None, None, None),
        }
    }
    /// Prepares an image for a rectangle w × h.
    pub fn src(&self, i: &Img, w: f32, h: f32, m: &H, st: &Style) -> Option<Src> {
        self.src_for(i, w, h, m, st, false)
    }
    /// `many`: the tile repeats; a drawing is then prepared slightly larger, to the next whole pixel.
    fn src_for(&self, i: &Img, w: f32, h: f32, m: &H, st: &Style, many: bool) -> Option<Src> {
        let near = st.img_render == ImgRender::Pixelated;
        Some(match i {
            Img::None => return None,
            Img::Grad(g) => Src::Grad(GradF::new(g, w, h, st.color)),
            Img::Color(c) => Src::Color(pm(c)),
            Img::Url(u) => match &*self.res.image(u)? {
                Image::Bitmap(b) => Tile::bmp(b, w, h, m, near),
                Image::Svg(s) => {
                    let k = m.scale_of().clamp(0.01, 20.0);
                    let near = |v: f32| (if many { (v - 1e-3).ceil() } else { v.round() }).max(1.0) as u32;
                    let (pw, ph) = (near(w * k), near(h * k));
                    if pw as u64 * ph as u64 > 80_000_000 {
                        return None;
                    }
                    let key = (Rc::as_ptr(s) as usize, pw, ph);
                    let b = self.svgs.borrow().get(&key).cloned();
                    let b = b.unwrap_or_else(|| {
                        let b = Arc::new(s.render(self, pw, ph, w, h, st.zoom));
                        self.svgs.borrow_mut().insert(key, b.clone());
                        b
                    });
                    Src::Bmp(b.clone(), b.w as f32 / w, b.h as f32 / h, false)
                }
            },
            Img::Dense(i, _) => return self.src_for(i, w, h, m, st, many),
            Img::CrossFade(v) => {
                let (pw, ph) = (w.ceil().max(1.0) as i32, h.ceil().max(1.0) as i32);
                if pw as i64 * ph as i64 > 50_000_000 {
                    return None;
                }
                let mut acc = vec![0f32; (pw * ph * 4) as usize];
                for (i, k) in v.iter() {
                    let mut l = Layer::new([0, 0, pw, ph]);
                    if let Some(s) = self.src(i, w, h, &H::ID, st) {
                        let t = Tile { src: s, inv: H::ID, x: 0.0, y: 0.0, w, h, sx: None, sy: None };
                        l.rect([0, 0, pw, ph], &Clip { r: [0, 0, pw, ph], m: None }, &tile::paint(&t), Blend::Normal)
                    }
                    for (a, p) in acc.iter_mut().zip(&l.px) {
                        *a += *p as f32 * k
                    }
                }
                let px = acc.iter().map(|v| (v + 0.5).clamp(0.0, 255.0) as u8).collect();
                Src::Bmp(Arc::new(Pixels::new(pw as u32, ph as u32, px)), 1.0, 1.0, false)
            }
        })
    }
    /// Image stretched in a rectangle.
    pub fn draw_img(&self, out: &mut Layer, m: &H, i: &Img, r: &Rect, clip: &Clip, st: &Style) {
        if r.empty() {
            return;
        }
        let (Some(s), Some(inv)) = (self.src(i, r.w, r.h, m, st), m.inv()) else { return };
        let t = Tile { src: s, inv, x: r.x, y: r.y, w: r.w, h: r.h, sx: None, sy: None };
        out.frect(m, r, clip, &tile::paint(&t), Blend::Normal)
    }
    #[allow(clippy::too_many_arguments)]
    fn border_image(&self, out: &mut Layer, m: &H, clip: &Clip, st: &Style, b: &BorderImage, r: &Rect, bor: [f32; 4]) -> bool {
        let (iw, ih, ir) = self.natural(&b.src);
        if let Img::Url(u) = &b.src {
            if self.res.image(u).is_none() {
                return false;
            }
        }
        let o: [f32; 4] = std::array::from_fn(|i| match &b.outset[i] {
            Ok(l) => l.get(0.0),
            Err(k) => k * bor[i],
        });
        let a = Rect { x: r.x - o[3], y: r.y - o[0], w: r.w + o[1] + o[3], h: r.h + o[0] + o[2] };
        let (nw, nh) = match (iw, ih, ir) {
            (Some(w), Some(h), _) => (w, h),
            (Some(w), _, Some(r)) => (w, w / r),
            (_, Some(h), Some(r)) => (h * r, h),
            (_, _, Some(r)) => if a.w / a.h > r { (a.h * r, a.h) } else { (a.w, a.w / r) },
            (w, h, _) => (w.unwrap_or(a.w), h.unwrap_or(a.h)),
        };
        if nw <= 0.0 || nh <= 0.0 || a.empty() {
            return true;
        }
        let s: [f32; 4] = std::array::from_fn(|i| {
            let d = if i % 2 == 0 { nh } else { nw };
            crate::style::q(b.slice[i].raw(d)).clamp(0.0, d)
        });
        let mut w: [f32; 4] = std::array::from_fn(|i| {
            let d = if i % 2 == 0 { a.h } else { a.w };
            match &b.width[i] {
                None => if iw.is_some() || ir.is_some() || true { s[i] } else { bor[i] },
                Some(Ok(l)) => l.get(d),
                Some(Err(k)) => k * bor[i],
            }
        });
        let f = (a.w / (w[1] + w[3]).max(1e-6)).min(a.h / (w[0] + w[2]).max(1e-6));
        if f < 1.0 {
            w = w.map(|x| x * f)
        }
        let w = w.map(|x| x.round());
        let Some(inv) = m.inv() else { return true };
        // A vector drawing is cut sharply: its edge pixel does not mix two pieces
        let crisp = matches!(&b.src, Img::Url(u) if self.res.image(u).is_some_and(|i| matches!(*i, crate::res::Image::Svg(_))));
        // A piece: source (x, y, w, h) to destination, with repetition
        let mut piece = |src: Rect, dst: Rect, rx: (Rep, f32), ry: (Rep, f32)| {
            if src.empty() || dst.empty() {
                return;
            }
            let ax = |rep: Rep, k: f32, sl: f32, dl: f32| -> (f32, f32, Option<f32>) {
                // size of the tile, start, step
                match rep {
                    Rep::No => (dl, 0.0, None),
                    Rep::Repeat => {
                        let t = sl * k;
                        (t, (dl - t) / 2.0, Some(t))
                    }
                    Rep::Round => {
                        let n = (dl / (sl * k)).round().max(1.0);
                        (dl / n, 0.0, Some(dl / n))
                    }
                    Rep::Space => {
                        let t = sl * k;
                        let n = (dl / t + 1e-3).floor();
                        if n < 1.0 {
                            return (0.0, 0.0, None);
                        }
                        let g = (dl - n * t) / (n + 1.0);
                        (t, g, Some(t + g))
                    }
                }
            };
            let (tw, x0, sx) = ax(rx.0, rx.1, src.w, dst.w);
            let (th, y0, sy) = ax(ry.0, ry.1, src.h, dst.h);
            if tw <= 0.0 || th <= 0.0 {
                return;
            }
            let (kx, ky) = (tw / src.w, th / src.h);
            let Some(im) = self.src(&b.src, nw, nh, &m.mul(&H::sc(kx, ky)), st) else { return };
            if matches!(im, Src::Grad(_)) && (sx.is_some() || sy.is_some()) {
                let t = Tile { src: im, inv, x: dst.x + x0, y: dst.y + y0, w: tw, h: th, sx, sy }.cells(m, ((src.x, src.y), (1.0 / kx, 1.0 / ky)));
                return out.frect(m, &dst, clip, &tile::paint(&t), Blend::Normal);
            }
            let q = Slice { src: im, inv, dst: (dst.x + x0, dst.y + y0), tw, th, sx, sy, k: (kx, ky), s: src, near: st.img_render == ImgRender::Pixelated, crisp };
            out.frect(m, &dst, clip, &Paint::Sh(&q), Blend::Normal)
        };
        let (mw, mh) = (nw - s[1] - s[3], nh - s[0] - s[2]);
        let (dw, dh) = (a.w - w[1] - w[3], a.h - w[0] - w[2]);
        let (rh, rv) = (b.repeat.0, b.repeat.1);
        let one = (Rep::No, 1.0);
        let (x1, x2, y1, y2) = (a.x + w[3], a.r() - w[1], a.y + w[0], a.b() - w[2]);
        piece(Rect::new(0.0, 0.0, s[3], s[0]), Rect::new(a.x, a.y, w[3], w[0]), one, one);
        piece(Rect::new(nw - s[1], 0.0, s[1], s[0]), Rect::new(x2, a.y, w[1], w[0]), one, one);
        piece(Rect::new(nw - s[1], nh - s[2], s[1], s[2]), Rect::new(x2, y2, w[1], w[2]), one, one);
        piece(Rect::new(0.0, nh - s[2], s[3], s[2]), Rect::new(a.x, y2, w[3], w[2]), one, one);
        let k = |w: f32, s: f32| if s > 0.0 { w / s } else { 1.0 };
        piece(Rect::new(s[3], 0.0, mw, s[0]), Rect::new(x1, a.y, dw, w[0]), (rh, k(w[0], s[0])), one);
        piece(Rect::new(s[3], nh - s[2], mw, s[2]), Rect::new(x1, y2, dw, w[2]), (rh, k(w[2], s[2])), one);
        piece(Rect::new(0.0, s[0], s[3], mh), Rect::new(a.x, y1, w[3], dh), one, (rv, k(w[3], s[3])));
        piece(Rect::new(nw - s[1], s[0], s[1], mh), Rect::new(x2, y1, w[1], dh), one, (rv, k(w[1], s[1])));
        if b.fill {
            let kx = if s[0] > 0.0 && w[0] > 0.0 { w[0] / s[0] } else if s[2] > 0.0 && w[2] > 0.0 { w[2] / s[2] } else { 1.0 };
            let ky = if s[3] > 0.0 && w[3] > 0.0 { w[3] / s[3] } else if s[1] > 0.0 && w[1] > 0.0 { w[1] / s[1] } else { 1.0 };
            piece(Rect::new(s[3], s[0], mw, mh), Rect::new(x1, y1, dw, dh), (rh, kx), (rv, ky))
        }
        true
    }

    // ------------------------------------------------------------ replaced elements
    fn repl(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: &Clip) {
        let st = &f.st;
        let Some(b) = &f.bx else { return };
        let K::Repl(rp) = &b.k else { return };
        let r = Rect::new(x, y, f.w, f.h);
        let c = r.inset(std::array::from_fn(|i| f.bor[i] + f.pad[i]));
        let rr = perched(st, &r).inset(std::array::from_fn(|i| f.bor[i] + f.pad[i]));
        // A frame and an image painted by the engine stay in their box; an image or a drawing follow "overflow"
        let paint_c = st.contain & 4 != 0;
        let (cx, cy) = (st.ovx != Overflow::Visible, st.ovy != Overflow::Visible);
        let top = matches!(rp.k, RK::Svg(n) if self.l.c.dom.root() == Some(n));
        let free = matches!(rp.k, RK::Svg(_) | RK::Img(_)) && !(cx && cy) && !paint_c && !top;
        let mut clip = clip.clone();
        if let Some(s) = self.shaped(f, x, y).filter(|_| st.ovx != Overflow::Visible) {
            clip = self.shaped_clip(&s, m, &clip)
        }
        if free {
            if cx || cy {
                let mut c = snap(&c);
                if !cx {
                    (c.x, c.w) = (-1e6, 2e6)
                }
                if !cy {
                    (c.y, c.h) = (-1e6, 2e6)
                }
                clip = clip.rect(m, &c)
            }
        } else if (matches!(rp.k, RK::Svg(_)) || (st.ovx == Overflow::Clip || !cx) && (st.ovy == Overflow::Clip || !cy)) && st.ov_clip_margin != (BoxRef::Content, 0.0) && matches!(rp.k, RK::Svg(_) | RK::Img(_)) {
            let (b, g) = st.ov_clip_margin;
            let rr = perched(st, &r).inset(inset_of(f, b));
            clip = if rr.square() { clip.rect(m, &rr.r.grow(g)) } else { clip.path(m, &rr.outset(g).path(), false) }
        } else {
            clip = if rr.square() { clip.rect(m, &snap(&c)) } else { clip.path(m, &rr.path(), false) }
        }
        if clip.empty() {
            return;
        }
        // object-fit
        let fit = |iw: Option<f32>, ih: Option<f32>, ir: Option<f32>| -> Rect {
            let (w, h) = match st.fit {
                Fit::Fill => (c.w, c.h),
                k => {
                    let a = ir.or(iw.zip(ih).map(|(w, h)| w / h));
                    let box_ = |cover: bool| match a {
                        None => (c.w, c.h),
                        Some(a) => if (c.w / c.h > a) != cover { (c.h * a, c.h) } else { (c.w, c.w / a) },
                    };
                    let nat = match (iw, ih) {
                        (Some(w), Some(h)) => (w, h),
                        (Some(w), _) => (w, a.map(|a| w / a).unwrap_or(c.h)),
                        (_, Some(h)) => (a.map(|a| h * a).unwrap_or(c.w), h),
                        _ => box_(false),
                    };
                    match k {
                        Fit::Contain => box_(false),
                        Fit::Cover => box_(true),
                        Fit::None => nat,
                        _ => {
                            let b = box_(false);
                            if nat.0 <= b.0 && nat.1 <= b.1 { nat } else { b }
                        }
                    }
                }
            };
            Rect::new(c.x + st.opos.0.raw(c.w - w), c.y + st.opos.1.raw(c.h - h), w, h)
        };
        match &rp.k {
            RK::Img(i) => {
                let r = fit(rp.w, rp.h, rp.ratio);
                // Place of the whole image when only a part is shown
                let whole = |d: &Rect| match rp.view {
                    Some([x, y, w, h]) => Rect::new(d.x - x / w * d.w, d.y - y / h * d.h, d.w / w, d.h / h),
                    None => *d,
                };
                match &**i {
                    Image::Bitmap(b) => {
                        let d = snap(&r);
                        if d.empty() {
                            return;
                        }
                        let Some(inv) = m.inv() else { return };
                        let q = d;
                        let d = whole(&d);
                        let t = Tile { src: Tile::bmp(b, d.w, d.h, m, st.img_render == ImgRender::Pixelated), inv, x: d.x, y: d.y, w: d.w, h: d.h, sx: None, sy: None };
                        out.frect(m, &q, &clip, &tile::paint(&t), Blend::Normal)
                    }
                    Image::Svg(s) => {
                        let d = snap(&r);
                        if !d.empty() {
                            let clip = if rp.view.is_some() { clip.rect(m, &d) } else { clip.clone() };
                            let (d, r) = (whole(&d), whole(&r));
                            // Drawn at its exact size, then placed on whole pixels
                            let m = m.mul(&H::tr(d.x, d.y)).mul(&H::sc(d.w / r.w, d.h / r.h));
                            s.draw(self, out, &m, &clip, &Rect::new(0.0, 0.0, r.w, r.h), st.zoom)
                        }
                    }
                }
            }
            RK::Svg(n) => {
                // Drawn at its exact size, from a corner placed on a whole pixel
                let m = m.mul(&H::tr((r.x + 0.5).floor() - r.x, (r.y + 0.5).floor() - r.y));
                crate::svg::inline(self, out, *n, st, &c, &m, &clip)
            }
            RK::Frame(p) => p.draw(self, out, m, &clip, &snap(&c)),
            RK::Paint(i) => self.draw_img(out, m, i, &snap(&c), &clip, st),
            RK::Empty => {}
        }
        if let Some(p) = &rp.over {
            let (c, z) = (snap(&c), st.zoom);
            p.draw(self, out, &m.mul(&H::tr(c.x, c.y)).mul(&H::sc(z, z)), &clip, &Rect::new(0.0, 0.0, c.w / z, c.h / z))
        }
    }

    // ------------------------------------------------------------ text
    #[allow(clippy::too_many_arguments)]
    fn text(&self, out: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, m: &H, clip: &Clip, decos: &Rc<Vec<Deco1>>, (lb, off): (f32, f32), line: usize) {
        let FK::Text(t) = &f.k else { return };
        let st = &f.st;
        let r = Rect::new(x, y, f.w, f.h);
        // Outside the visible area: nothing to do
        if m.is_tr() {
            let e = st.font_size * 2.0 + 20.0 + st.tshadow.iter().fold(0.0, |a: f32, s| a.max(s.blur * 2.0 + s.x.abs().max(s.y.abs())));
            let (a, b) = m.at(r.x, r.y);
            if a - e > clip.r[2] as f32 || b - e > clip.r[3] as f32 || a + r.w + e < clip.r[0] as f32 || b + r.h + e < clip.r[1] as f32 {
                return;
            }
        }
        let lh = m.mul(&line_h(st.wm, &r));
        let first = self.l.f.primary(st);
        let base = |f: &crate::fonts::SFont| axes(central(st), t.asc, &first, f);
        let fill = st.fill_color.unwrap_or(st.color);
        if let Some(k) = t.sym {
            return self.symbol(out, f, k, t, &lh, clip, &fill, (x, y));
        }
        let run = |l: &mut Layer, c: &Clip, p: &Paint, col: &Color, shade: Option<&H>| {
            for (g, u) in t.gl.iter().zip(t.pos.iter()) {
                let ch = t.text.get(g.cl as usize).copied().unwrap_or(' ');
                if matches!(ch, '\n' | '\t' | '\u{200b}') {
                    continue;
                }
                let (gm, gx, gy) = place(g, *u, base(&g.font));
                let mut q = if g.up { lh.mul(&gm) } else { lh };
                if let Some(d) = shade {
                    q = q.mul(d);
                    self.g.shade(l, &q, &g.font, g.id, gx, gy, c, p, col)
                } else {
                    self.g.glyph(l, &q, &g.font, g.id, gx, gy, c, p, col, Blend::Normal)
                }
            }
        };
        let wdt = *t.pos.last().unwrap_or(&0.0);
        let mut lines = self.lines_of(f, t, decos, lb, x, y, wdt, line);
        if !st.wm.vertical() {
            lines.iter_mut().for_each(|d| d.free = off)
        }
        // Shadows: from the last to the first, under all the text
        for s in st.tshadow.iter().rev() {
            let ink = s.ink(st);
            if ink.is_clear() {
                continue;
            }
            // The offset rotates with the letters lying down, as in Chromium
            let d = H::tr(s.x, s.y);
            let h = lh.mul(&d);
            let p = solid(&ink);
            let sg = s.blur / 2.0 * m.scale_of();
            if sg <= 0.0 {
                self.deco_lines(out, &h, clip, &lines, t, st, false, Some(&ink));
                run(out, clip, &p, &ink, Some(&d));
                self.deco_lines(out, &h, clip, &lines, t, st, true, Some(&ink));
                continue;
            }
            let e = (sg * 3.0).ceil() as i32 + 2;
            let c = clip.cut(out.bounds()).r;
            // Limits the layer to the surroundings of the text
            let g = t.asc + if st.wm.vertical() { s.x.abs() + s.y.abs() } else { 0.0 };
            let q = [h.at(-g, -g), h.at(wdt + g, -g), h.at(wdt + g, t.asc + g + t.desc), h.at(-g, t.asc + g + t.desc)];
            let (mut a, mut b) = ((f32::MAX, f32::MAX), (f32::MIN, f32::MIN));
            for z in q {
                a = (a.0.min(z.0), a.1.min(z.1));
                b = (b.0.max(z.0), b.1.max(z.1))
            }
            let bx = [(c[0] - e).max(a.0.floor() as i32), (c[1] - e).max(a.1.floor() as i32), (c[2] + e).min(b.0.ceil() as i32), (c[3] + e).min(b.1.ceil() as i32)];
            if bx[0] >= bx[2] || bx[1] >= bx[3] {
                continue;
            }
            let mut l = Layer::new(bx);
            let k = Clip { r: bx, m: None };
            self.deco_lines(&mut l, &h, &k, &lines, t, st, false, Some(&ink));
            run(&mut l, &k, &p, &ink, Some(&d));
            self.deco_lines(&mut l, &h, &k, &lines, t, st, true, Some(&ink));
            let l = blur_layer(&l, sg, sg);
            out.compose(&l, clip, 1.0, Blend::Normal)
        }
        self.deco_lines(out, &lh, clip, &lines, t, st, false, None);
        let (sw, sc) = &st.text_stroke;
        let stroke_first = st.paint_order[0] == 1;
        let do_stroke = |out: &mut Layer| {
            if *sw > 0.0 {
                let c = sc.unwrap_or(st.color);
                let p = solid(&c);
                for (g, u) in t.gl.iter().zip(t.pos.iter()) {
                    let (gm, gx, gy) = place(g, *u, base(&g.font));
                    let q = if g.up { lh.mul(&gm) } else { lh };
                    self.g.outlined(out, &q, &g.font, g.id, gx, gy, *sw, clip, &p)
                }
            }
        };
        if stroke_first {
            do_stroke(out)
        }
        if !fill.is_clear() {
            run(out, clip, &solid(&fill), &fill, None)
        }
        if !stroke_first {
            do_stroke(out)
        }
        if let Some(e) = &st.emphasis {
            self.emphasis(out, f, t, e, &lh, clip)
        }
        self.deco_lines(out, &lh, clip, &lines, t, st, true, None)
    }
    fn emphasis(&self, out: &mut Layer, f: &Frag, t: &Txt, e: &Emphasis, lh: &H, clip: &Clip) {
        let st = &f.st;
        let Some(mk) = &e.mark else { return };
        let mut s = (**st).clone();
        s.font_size = (s.font_size * 0.5).round();
        s.letter = LP::ZERO;
        let tx: Vec<char> = mk.chars().collect();
        let g = self.l.glyphs(&tx, 0, tx.len(), &s, false);
        if g.is_empty() {
            return;
        }
        let mf = &g[0].font;
        let (eb, em) = (self.l.em_of(st, &t.gl), self.l.mark_em(&s, &g[0]));
        let mid = mf.face.center(g[0].id, mf.size);
        let c = e.color.unwrap_or(st.fill_color.unwrap_or(st.color));
        let under = st.emph_under;
        let mut last = u32::MAX;
        for (i, x) in t.gl.iter().enumerate() {
            if x.cl == last {
                continue;
            }
            last = x.cl;
            let ch = t.text.get(x.cl as usize).copied().unwrap_or(' ');
            if ch.is_whitespace() || ch.is_control() || (ch.general_category_group() == GeneralCategoryGroup::Punctuation && !matches!(ch, '#' | '%' | '&' | '@' | '§' | '¶' | '‰' | '‱' | '٪' | '؉' | '؊' | '⁊' | '⹋' | '＃' | '％' | '＆' | '＠')) {
                continue;
            }
            let adv: f32 = t.gl[i..].iter().take_while(|g| g.cl == x.cl).map(|g| g.adv).sum();
            if adv <= 0.0 {
                continue;
            }
            // In the middle of the letter, without its spacing
            let half = (adv - st.letter.raw(st.font_size)) / 2.0;
            let u = t.pos[i] + half - mid.0;
            let y = if under { t.asc + eb.1 + em.0 } else { (t.asc - eb.0 - em.1).floor() };
            let mut p = u;
            for z in &g {
                if z.up {
                    // Upright in a column: the middle of the drawing on the axis of the marks
                    let v = if under { t.asc + t.desc + em.0 } else { -em.1 };
                    let gm = H::new(0.0, -1.0, 1.0, 0.0, t.pos[i] + half, v);
                    let q = lh.mul(&gm);
                    self.g.glyph(out, &q, &z.font, z.id, -mid.0, -mid.1, clip, &solid(&c), &c, Blend::Normal)
                } else {
                    self.g.glyph(out, lh, &z.font, z.id, p + z.xo, y + z.yo, clip, &solid(&c), &c, Blend::Normal)
                }
                p += z.adv
            }
        }
    }
    /// Drawn markers: disc, circle, square, triangles.
    #[allow(clippy::too_many_arguments)]
    fn symbol(&self, out: &mut Layer, f: &Frag, k: u8, t: &Txt, lh: &H, clip: &Clip, c: &Color, at: (f32, f32)) {
        let a = self.l.f.primary(&f.st).asc;
        let p = solid(c);
        if k > 2 || f.st.wm.vertical() {
            return out.fill(lh, &symbol(&f.st, a, t.asc, k), false, clip, &p, Blend::Normal);
        }
        // The marker takes whole pixels
        let r = bullet(a, t.asc);
        let r = snap(&Rect::new(r.x + at.0, r.y + at.1, r.w, r.h));
        let r = Rect::new(r.x - at.0, r.y - at.1, r.w, r.h);
        match k {
            2 => out.frect(lh, &r, clip, &p, Blend::Normal),
            0 => out.fill(lh, &round(&r, 0), false, clip, &p, Blend::Normal),
            _ => out.stroke(lh, &round(&r, 0), &Stroke::new(1.0), clip, &p, Blend::Normal),
        }
    }
    /// Text of a box in black: used as a clip for background-clip: text.
    fn texts(&self, l: &mut Layer, f: &Rc<Frag>, x: f32, y: f32, top: f32, m: &H, clip: &Clip) {
        let top = if matches!(f.k, FK::Line) || matches!(f.k, FK::Inline(..)) && boxed(f) { y } else { top };
        if let FK::Text(t) = &f.k {
            let st = &f.st;
            let lh = m.mul(&line_h(st.wm, &Rect::new(x, y, f.w, f.h)));
            for (g, u) in t.gl.iter().zip(t.pos.iter()) {
                if t.text.get(g.cl as usize).is_some_and(|c| c.is_whitespace()) {
                    continue;
                }
                let (gm, gx, gy) = place(g, *u, axes(central(st), t.asc, &self.l.f.primary(st), &g.font));
                let q = if g.up { lh.mul(&gm) } else { lh };
                self.g.glyph(l, &q, &g.font, g.id, gx, gy, clip, &solid(&Color::BLACK), &Color::BLACK, Blend::Normal)
            }
            if let Some(e) = &st.emphasis {
                self.emphasis(l, f, t, &Emphasis { color: Some(Color::BLACK), ..(**e).clone() }, &lh, clip)
            }
        }
        for k in &f.kids {
            let y = if matches!(k.f.k, FK::Text(_)) { y + (top + 0.5).floor() - top } else { y };
            self.texts(l, &k.f, x + k.x, y + k.y, top, m, clip)
        }
    }

    /// Decoration lines of a piece of text, in the line's space.
    #[allow(clippy::too_many_arguments)]
    fn lines_of(&self, f: &Frag, t: &Txt, d: &[Deco1], lb: f32, x: f32, y: f32, tw: f32, line: usize) -> Vec<DLine> {
        let mut o = vec![];
        let st = &f.st;
        for k in d {
            let ds = &k.st;
            let fs = k.font.as_ref().unwrap_or(ds);
            let sf = self.l.f.primary(fs);
            let (asc, desc) = (sf.asc, sf.desc);
            // Baseline of the decorating element, measured from the top of the piece
            let b = k.base.unwrap_or(lb);
            let bl = match (st.wm.vertical(), st.wm.flipped()) {
                (false, _) => b - y,
                (true, true) => x + f.w - b,
                (true, false) => if st.wm == Wm::Slr { b - x } else { b - x },
            };
            let _ = t;
            let c = ds.deco.color.unwrap_or(ds.fill_color.unwrap_or(ds.color));
            let auto = (fs.font_size / 10.0).max(1.0);
            let auto_th = ds.deco.thick.is_none();
            let th = match &ds.deco.thick {
                None => auto,
                Some(None) => if sf.face.ul.1 > 0.0 { sf.face.ul.1 * sf.size } else { auto },
                Some(Some(l)) => l.get(fs.font_size),
            };
            // Exact thickness for places, whole for the stroke
            let raw = th.max(1.0);
            let (raw, th) = match (auto_th, ds.deco.style) {
                (false, _) => (raw.round(), raw.round()),
                (_, DecoStyle::Dashed | DecoStyle::Dotted) => (raw, raw.round()),
                _ => (raw, raw.floor()),
            };
            let (mut a, mut w) = (0.0, tw);
            if let Some(r) = &k.run {
                let r = r.borrow();
                if let Some(i) = r.lines.iter().position(|l| l.0 == line) {
                    let l = r.lines[i];
                    let clone = ds.box_deco_clone;
                    let len = if clone { l.2 - l.1 } else { r.lines.iter().map(|l| l.2 - l.1).sum::<f32>().max(r.len) };
                    let (mut s, mut e) = match &ds.deco.inset {
                        None => [(th / 3.0).round().max(1.0); 2].into(),
                        Some([s, e]) => (s.get(len), e.get(len)),
                    };
                    if !clone && i > 0 {
                        s = 0.0
                    }
                    if !clone && i + 1 < r.lines.len() {
                        e = 0.0
                    }
                    if ds.dir == Dir::Rtl {
                        std::mem::swap(&mut s, &mut e)
                    }
                    // A negative end lengthens the first piece, a positive end goes through several
                    let p = along(st, f, x, y);
                    let (mut b, mut c) = (p, p + tw);
                    if b <= l.1 + 0.02 {
                        b += s.min(0.0)
                    }
                    if c >= l.2 - 0.02 {
                        c -= e.min(0.0)
                    }
                    b = b.max(l.1 + s);
                    c = c.min(l.2 - e);
                    a = b - p;
                    w = (c - b).max(0.0)
                }
            }
            let vert_c = central(ds);
            let (a2, d2) = if vert_c { (((asc + desc) / 2.0).ceil(), ((asc + desc) / 2.0).floor()) } else { (asc, desc) };
            let base_a = if vert_c { bl + asc - a2 } else { bl };
            // Bits: 1 under, 2 left, 4 right, 8 from-font
            let up = ds.under_pos;
            // To the right of a vertical text, the underline takes the place of the overline
            let right = vert_c && (up & 4 != 0 || up & 2 == 0 && (ds.lang.starts_with("ja") || ds.lang.starts_with("ko")));
            let x0 = k.from.map_or(0.0, |s| s - along(st, f, x, y));
            if ds.deco.under {
                let under = up & 1 != 0 || vert_c;
                let off = ds.under_off.as_ref().map(|l| l.get(fs.font_size));
                let yy = if under {
                    if right { bl - a2 - off.unwrap_or(0.0) - th } else { bl + d2 + off.unwrap_or(0.0) }
                } else if up & 8 != 0 {
                    base_a + sf.face.ul.0 * sf.size + off.unwrap_or(0.0)
                } else {
                    match off {
                        Some(o) => base_a + o,
                        None => base_a + (raw / 2.0).ceil().max(1.0),
                    }
                };
                o.push(DLine { a, y: yy.round(), th, st: ds.deco.style, c, w, kind: 0, down: !right, ink: ds.skip_ink != 0, x0, raw, free: 0.0 })
            }
            if ds.deco.over {
                let yy = if right { bl + d2 } else if vert_c { d2 - a2 - th } else { -th };
                o.push(DLine { a, y: yy.round(), th, st: ds.deco.style, c, w, kind: 1, down: right, ink: ds.skip_ink != 0, x0, raw, free: 0.0 })
            }
            if ds.deco.through {
                // Measured from the top of the text, like Chromium
                let yy = 2.0 * asc / 3.0 - raw / 2.0;
                o.push(DLine { a, y: yy.round(), th, st: ds.deco.style, c, w, kind: 2, down: true, ink: false, x0, raw, free: 0.0 })
            }
        }
        o
    }
    #[allow(clippy::too_many_arguments)]
    fn deco_lines(&self, out: &mut Layer, h: &H, clip: &Clip, v: &[DLine], t: &Txt, st: &Style, through: bool, col: Option<&Color>) {
        for d in v.iter().filter(|d| (d.kind == 2) == through) {
            let c = col.copied().unwrap_or(d.c);
            if c.is_clear() || d.w <= 0.0 {
                continue;
            }
            let p = solid(&c);
            // The stroke is snapped to the screen's pixels, except in vertical text
            let mut d = d.clone();
            let (o, u) = (h.at(0.0, d.y), h.at(0.0, d.y + 1.0));
            let e = (u.0 - o.0, u.1 - o.1);
            // The stroke is placed on a whole pixel, its gaps are measured before
            let mut free = d.free + d.y;
            if e.0.abs() < 1e-4 && (e.1.abs() - 1.0).abs() < 1e-4 {
                d.y += ((o.1 + 0.001).round() - o.1) * e.1
            }
            free -= d.y;
            let d = &d;
            let (tot, y0) = match d.st {
                DecoStyle::Double => (d.th * 3.0, if d.down { d.y } else { d.y - 2.0 * d.th }),
                _ => (d.th, d.y),
            };
            // Gaps around the letters
            let mut cl = clip.clone();
            if d.ink && st.skip_ink != 0 {
                let mut x = vec![];
                let (a, b) = if d.st == DecoStyle::Wavy {
                    let (m, e) = (d.y + wave(d.raw.round(), d.kind), 0.29 * (3.0 * d.raw + 1.0) + d.raw / 2.0);
                    (m - e, m + e)
                } else {
                    // Strip measured by Chromium: half a pixel less at each end
                    let e = if matches!(d.st, DecoStyle::Dashed | DecoStyle::Dotted) { 0.5 } else { 0.0 };
                    (free + y0 + 0.5 - e, free + y0 + tot - d.th + d.raw.max(1.0) - 0.5 - e)
                };
                for (g, u) in t.gl.iter().zip(t.pos.iter()) {
                    if g.up || g.font.face.bitmap {
                        continue;
                    }
                    let ch = t.text.get(g.cl as usize).copied().unwrap_or(' ') as u32;
                    if st.skip_ink < 2 && ((0x2e80..0xa000).contains(&ch) || (0xac00..0xd7b0).contains(&ch)) {
                        continue;
                    }
                    let by = axes(central(st), t.asc, &self.l.f.primary(st), &g.font).1;
                    crossings(&g.font, g.id, u + g.xo, by + g.yo, a, b, &mut x)
                }
                if !x.is_empty() {
                    let e = d.raw.min(13.0);
                    let mut q = rect_path(&Rect::new(-1e5, -1e4, 2e5, 2e4));
                    x.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
                    let mut m: Vec<(f32, f32)> = vec![];
                    for (l, r) in x {
                        let (l, r) = (l - e, r + e);
                        match m.last_mut() {
                            Some(z) if l <= z.1 => z.1 = z.1.max(r),
                            _ => m.push((l, r)),
                        }
                    }
                    // The edges of the gaps fall on whole pixels
                    let snap = |x: f32| {
                        let (a, b) = (h.at(x, 0.0), h.at(x + 1.0, 0.0));
                        let e = (b.0 - a.0, b.1 - a.1);
                        match (e.0.abs() < 1e-4, e.1.abs() < 1e-4) {
                            (false, true) => x + (a.0.round() - a.0) / e.0,
                            (true, false) => x + (a.1.round() - a.1) / e.1,
                            _ => x,
                        }
                    };
                    for (l, r) in m {
                        let (l, r) = (snap(l), snap(r));
                        q.extend(rect_path(&Rect::new(l, a - 1.0, r - l, b - a + 2.0)))
                    }
                    cl = cl.path(h, &q, true)
                }
            }
            let bar = |out: &mut Layer, y: f32| out.frect(h, &Rect::new(d.a, y, d.w, d.th), &cl, &p, Blend::Normal);
            match d.st {
                DecoStyle::Solid => bar(out, d.y),
                DecoStyle::Double => {
                    bar(out, d.y);
                    let g = d.th + 1.0;
                    bar(out, if d.down { d.y + g } else { d.y - g })
                }
                DecoStyle::Dotted | DecoStyle::Dashed => {
                    let round = d.st == DecoStyle::Dotted && d.th > 3.0;
                    // The stroke starts from a whole pixel of the screen, its middle too if its thickness is even
                    let (o, e) = (h.at(d.a, 0.0), h.at(d.a + 1.0, 0.0));
                    let e = (e.0 - o.0, e.1 - o.1);
                    let whole = |x: f32| match (e.0.abs() < 1e-4, e.1.abs() < 1e-4) {
                        (false, true) if (e.0 - 1.0).abs() < 1e-4 => (o.0 + x + 0.001).floor() - o.0,
                        (true, false) if (e.1 - 1.0).abs() < 1e-4 => (o.1 + x + 0.001).floor() - o.1,
                        _ => x,
                    };
                    let (a, w) = (whole(0.0), whole(d.w));
                    let (a, w) = (d.a + a, w - a);
                    let y = d.y + (d.raw / 2.0).floor() + if d.th % 2.0 == 1.0 { 0.5 } else { 0.0 };
                    let sty = if d.st == DecoStyle::Dotted { BStyle::Dotted } else { BStyle::Dashed };
                    let dash = border::dashes(sty, d.th, w.floor(), false);
                    if sty == BStyle::Dotted && !round && dash.is_some() {
                        // Small square dots: an exact spacing, cut at the end of the text
                        let mut x = 0.0;
                        let n = if w <= 2.0 * d.th { w } else { d.th };
                        while x < w {
                            out.frect(h, &Rect::new(a + x, y - d.raw / 2.0, n.min(w - x), d.raw), &cl, &p, Blend::Normal);
                            x += 2.0 * d.th
                        }
                        continue;
                    }
                    let mut s = Stroke::new(d.raw);
                    let i = if round { d.th / 2.0 } else { 0.0 };
                    if let Some((v, cap)) = dash {
                        s.dash = v;
                        s.cap = cap
                    }
                    out.stroke(h, &vec![Seg::M(a + i, y), Seg::L(a + w - i, y)], &s, &cl, &p, Blend::Normal)
                }
                DecoStyle::Wavy => {
                    let (cp, step) = (0.5 + (3.0 * d.raw + 0.5).round(), 0.5 + (2.0 * d.raw + 0.5).round());
                    let y = d.y + wave(d.raw.round(), d.kind);
                    let x0 = d.x0 + ((d.a - d.x0) / (2.0 * step)).floor() * 2.0 * step - 2.0 * step;
                    let mut q = vec![Seg::M(x0, y)];
                    let mut x = x0;
                    while x < d.a + d.w + 2.0 * step {
                        q.push(Seg::C(x + step, y + cp, x + step, y - cp, x + 2.0 * step, y));
                        x += 2.0 * step
                    }
                    let k = cl.rect(h, &Rect::new(d.a, y - cp - d.raw * 2.0, d.w, 2.0 * cp + 4.0 * d.raw));
                    out.stroke(h, &q, &Stroke { join: 0, ..Stroke::new(d.raw) }, &k, &p, Blend::Normal)
                }
            }
        }
    }
}
/// Position of a piece of text along its line, in the drawing direction.
fn along(st: &Style, f: &Frag, x: f32, y: f32) -> f32 {
    if !st.wm.vertical() {
        x
    } else if st.wm == Wm::Slr {
        -(y + f.h)
    } else {
        y
    }
}
/// Middle of a wavy line, from the place the straight line would have.
fn wave(th: f32, kind: u8) -> f32 {
    0.5 + match kind {
        0 => th + 1.0,
        1 => -th - 1.0,
        _ => 0.0,
    }
}
#[derive(Clone)]
struct DLine {
    /// Start, counted from the edge of the piece
    a: f32,
    y: f32,
    th: f32,
    st: DecoStyle,
    c: Color,
    w: f32,
    kind: u8,
    down: bool,
    ink: bool,
    /// Start of the decorating element, from which the waves begin
    x0: f32,
    /// Exact thickness
    raw: f32,
    /// Offset of the text before it is placed on a whole pixel
    free: f32,
}
/// Repeated piece of image (border-image).
struct Slice {
    src: Src,
    inv: H,
    dst: (f32, f32),
    tw: f32,
    th: f32,
    sx: Option<f32>,
    sy: Option<f32>,
    k: (f32, f32),
    s: Rect,
    near: bool,
    crisp: bool,
}
impl Shader for Slice {
    fn at(&self, x: f32, y: f32) -> [u8; 4] {
        let (u, v) = self.inv.at(x, y);
        let (mut u, mut v) = (u - self.dst.0, v - self.dst.1);
        if let Some(s) = self.sx {
            u = u.rem_euclid(s);
            if u >= self.tw {
                return [0; 4];
            }
        }
        if let Some(s) = self.sy {
            v = v.rem_euclid(s);
            if v >= self.th {
                return [0; 4];
            }
        }
        let (u, v) = (u / self.k.0 + self.s.x, v / self.k.1 + self.s.y);
        match &self.src {
            Src::Cell { .. } => [0; 4],
            Src::Color(c) => *c,
            Src::Grad(g) => tile::to8(g.at(u, v)),
            Src::Bmp(b, kx, ky, _) => {
                let (w, h, d) = (b.w as f32, b.h as f32, b.px());
                // The pixels of the neighbouring pieces are not read
                let (x0, x1, y0, y1) = (self.s.x * kx, (self.s.r() * kx).min(w), self.s.y * ky, (self.s.b() * ky).min(h));
                let (x0, x1) = if self.crisp && x1.floor() > x0.ceil() { (x0.ceil(), x1.floor()) } else { (x0, x1) };
                let (y0, y1) = if self.crisp && y1.floor() > y0.ceil() { (y0.ceil(), y1.floor()) } else { (y0, y1) };
                let px = |i: f32, j: f32| -> [u8; 4] {
                    let i = i.clamp(x0.floor(), (x1.ceil() - 1.0).max(x0.floor())) as usize;
                    let j = j.clamp(y0.floor(), (y1.ceil() - 1.0).max(y0.floor())) as usize;
                    let k = (j.min(b.h as usize - 1) * b.w as usize + i.min(b.w as usize - 1)) * 4;
                    [d[k], d[k + 1], d[k + 2], d[k + 3]]
                };
                let (s, t) = (u * kx, v * ky);
                if self.near {
                    return px(s.floor(), t.floor());
                }
                let (s, t) = (s - 0.5, t - 0.5);
                let four = |i: f32, j: f32| (px(i, j), px(i + 1.0, j), px(i, j + 1.0), px(i + 1.0, j + 1.0));
                // A repeated or rotated piece is read without loss
                if self.sx.is_some() || self.sy.is_some() || self.inv.0[1] != 0.0 || self.inv.0[3] != 0.0 {
                    let (p, q, r, z) = four(s.floor(), t.floor());
                    return tile::smooth(p, q, r, z, s - s.floor(), t - t.floor());
                }
                let ((i, a), (j, c)) = (tile::step(s), tile::step(t));
                let (p, q, r, z) = four(i as f32, j as f32);
                tile::blend(p, q, r, z, a, c)
            }
        }
    }
}

thread_local! {
    static CUR: RefCell<Vec<H>> = const { RefCell::new(vec![]) };
}
#[allow(non_snake_case)]
fn M4_of(h: &H) -> M4 {
    let m = &h.0;
    M4([m[0], m[3], 0.0, m[6], m[1], m[4], 0.0, m[7], 0.0, 0.0, 1.0, 0.0, m[2], m[5], 0.0, m[8]])
}
/// A plane seen exactly edge-on.
fn edge_on(h: &H) -> bool {
    h.affine() && h.0[0] * h.0[4] - h.0[1] * h.0[3] == 0.0
}
fn b_root(f: &Frag) -> bool {
    f.bx.as_ref().is_some_and(|b| b.root)
}
/// Does a child with an opaque background hide the whole rectangle? The background below is then not painted: it would show at the edge of a rounded corner.
fn covered(f: &Frag, r: &Rect, deep: u8) -> bool {
    deep > 0 && f.kids.iter().any(|k| {
        let st = &k.f.st;
        if !matches!(k.f.k, FK::Box) || k.f.hide || st.pos != Pos::Static || st.has_transform() || flattens(st) || st.vis != Vis::Visible || st.will_sc {
            return false;
        }
        let here = Rect::new(r.x - k.x, r.y - k.y, r.w, r.h);
        here.x >= 0.0 && here.y >= 0.0 && here.r() <= k.f.w && here.b() <= k.f.h
            && (st.bgc.a >= 1.0 && st.bg.iter().all(|l| l.clip == BoxRef::Border) && st.radius.iter().all(|c| c.0.is_zero() && c.1.is_zero()) || covered(&k.f, &here, deep - 1))
    })
}
/// Does a descendant of this stacking context blend into it? If not, the context lets the background show through.
fn mixes(f: &Frag) -> bool {
    f.kids.iter().any(|k| {
        let own = k.f.bx.as_ref().filter(|_| matches!(k.f.k, FK::Box)).map(|b| &b.st);
        own.is_some_and(|s| s.blend != Blend::Normal) || !own.is_some_and(|s| is_ctx(s, false, false)) && mixes(&k.f)
    })
}
fn flattens(st: &Style) -> bool {
    st.opacity < 1.0 || !st.filter.is_empty() || st.clips() || st.blend != Blend::Normal || *st.clip_path != ClipPath::None || has_mask(st) || st.isolate == Isolation::Isolate || !st.backdrop.is_empty() || st.contain & 4 != 0 || st.will_cb & 16 != 0
}
fn blur_mirror(l: &Layer, s: f32) -> Layer {
    let s = s.min(BLUR_MAX);
    if s <= 0.0 || l.w == 0 || l.h == 0 {
        return Layer { x: l.x, y: l.y, w: l.w, h: l.h, px: l.px.clone() };
    }
    let e = (s * 3.0).ceil() as i32;
    let mut b = Layer::new([l.x - e, l.y - e, l.x + l.w + e, l.y + l.h + e]);
    let mir = |v: i32, n: i32| {
        let p = 2 * n;
        let k = v.rem_euclid(p);
        if k >= n { p - 1 - k } else { k }
    };
    for y in 0..b.h {
        let sy = mir(y - e, l.h);
        for x in 0..b.w {
            let sx = mir(x - e, l.w);
            let (i, j) = (((sy * l.w + sx) * 4) as usize, ((y * b.w + x) * 4) as usize);
            b.px[j..j + 4].copy_from_slice(&l.px[i..i + 4])
        }
    }
    let k = blur_layer(&b, s, s);
    let mut o = Layer::new(l.bounds());
    let c = Clip { r: o.bounds(), m: None };
    o.compose(&k, &c, 1.0, Blend::Normal);
    o
}
/// Snapping of a rectangle to the pixels.
/// Light rim around an automatic outline.
pub const HALO: Color = Color::WHITE;
pub fn snap(r: &Rect) -> Rect {
    if r.w.abs() > 1e5 { *r } else { r.snap() }
}
/// Edges of a column placed on whole pixels; the open sides stay far away.
fn edges(r: &Rect) -> Rect {
    let f = |v: f32| if v.abs() > 9e5 { v } else { (v + 0.5).floor() };
    let (x, y) = (f(r.x), f(r.y));
    Rect::new(x, y, f(r.r()) - x, f(r.b()) - y)
}
/// Rounded rectangle of a box.
pub fn rrect(st: &Style, r: &Rect) -> RRect {
    corners(st, r, [true; 4]).fit()
}
/// Box placed on whole pixels, with its radii measured before.
pub fn perched(st: &Style, r: &Rect) -> RRect {
    RRect { r: snap(r), ..corners(st, r, [true; 4]) }.fit()
}
/// Radii of a box; `keep`: the corners that keep one, from the top left.
fn corners(st: &Style, r: &Rect, keep: [bool; 4]) -> RRect {
    RRect { r: *r, rad: std::array::from_fn(|i| if !keep[i] { (0.0, 0.0) } else { (st.radius[i].0.raw(r.w).max(0.0), st.radius[i].1.raw(r.h).max(0.0)) }), shape: st.corner, cut: [(0.0, 0.0); 4] }
}
fn sticky(st: &Style, r: &Rect, e: &Env) -> (f32, f32) {
    let g = |s: &Size, b: f32| if let Size::Len(l) = s { Some(l.get(b)) } else { None };
    let p = &e.port;
    let one = |a: Option<f32>, z: Option<f32>, lo: f32, hi: f32, plo: f32, phi: f32, clo: f32, chi: f32| -> f32 {
        let mut d = 0.0;
        if let Some(z) = z {
            // End edge first, the start wins
            let lim = phi - z;
            if hi > lim {
                d = (lim - hi).max(clo - lo).min(0.0)
            }
        }
        if let Some(a) = a {
            let lim = plo + a;
            if lo + d < lim {
                d = (lim - lo).min((chi - hi).max(0.0))
            }
        }
        d
    };
    (
        one(g(&st.inset[3], p.w), g(&st.inset[1], p.w), r.x, r.r(), p.x, p.r(), e.cb.x, e.cb.r()),
        one(g(&st.inset[0], p.h), g(&st.inset[2], p.h), r.y, r.b(), p.y, p.b(), e.cb.y, e.cb.b()),
    )
}
pub fn shape_eo(s: &Shape) -> bool {
    match s {
        Shape::Polygon(e, ..) | Shape::Path(e, ..) | Shape::Cmds(e, _) => *e,
        _ => false,
    }
}
/// Path of a CSS shape in its reference box.
pub fn shape_path(s: &Shape, r: &Rect, _p: &Rect) -> Path {
    let at = |p: &Option<(LP, LP)>| p.as_ref().map(|p| (p.0.raw(r.w), p.1.raw(r.h))).unwrap_or((r.w / 2.0, r.h / 2.0));
    match s {
        Shape::Inset(e, d) => {
            let e: [f32; 4] = std::array::from_fn(|i| e[i].raw(if i % 2 == 0 { r.h } else { r.w }));
            let (mut w, mut h) = (r.w - e[1] - e[3], r.h - e[0] - e[2]);
            let (mut x, mut y) = (r.x + e[3], r.y + e[0]);
            if w < 0.0 {
                x += w * e[3] / (e[1] + e[3]);
                w = 0.0
            }
            if h < 0.0 {
                y += h * e[0] / (e[0] + e[2]);
                h = 0.0
            }
            RRect { r: Rect::new(x, y, w, h), rad: std::array::from_fn(|i| (d[i].0.raw(r.w), d[i].1.raw(r.h))), shape: [2.0; 4], cut: [(0.0, 0.0); 4] }.fit().path()
        }
        Shape::Circle(e, p) => {
            let (cx, cy) = at(p);
            let k = if let Extent::Len(l) = e { l.raw(((r.w * r.w + r.h * r.h) / 2.0).sqrt()) } else { tile::radius((e, e), true, cx, cy, r.w, r.h).0 };
            ellipse(r.x + cx, r.y + cy, k, k)
        }
        Shape::Ellipse(a, b, p) => {
            let (cx, cy) = at(p);
            let one = |e: &Extent, c: f32, l: f32| match e {
                Extent::Len(v) => v.raw(l),
                Extent::FarthestSide | Extent::FarthestCorner => c.abs().max((l - c).abs()),
                _ => c.abs().min((l - c).abs()),
            };
            ellipse(r.x + cx, r.y + cy, one(a, cx, r.w), one(b, cy, r.h))
        }
        Shape::Polygon(_, v, round) => {
            let mut o = vec![];
            let v: Vec<(f32, f32)> = v.iter().map(|p| (r.x + p.0.raw(r.w), r.y + p.1.raw(r.h))).collect();
            let round = round.raw(0.0);
            if round > 0.0 && v.len() > 2 {
                return rounded(&v, round);
            }
            for (i, &(x, y)) in v.iter().enumerate() {
                o.push(if i == 0 { Seg::M(x, y) } else { Seg::L(x, y) })
            }
            o.push(Seg::Z);
            o
        }
        Shape::Path(_, d, z) => crate::svg::path(d).into_iter().map(|s| shift(grown(s, *z), r.x, r.y)).collect(),
        Shape::Cmds(_, c) => {
            let mut o = String::new();
            let ((mut cx, mut cy), mut from) = ((0f32, 0f32), (0f32, 0f32));
            for (k, v, rel) in c.iter() {
                let (bx, by) = if *rel { (cx, cy) } else { (0.0, 0.0) };
                let n = match k {
                    'M' | 'L' | 'T' => 2,
                    'Q' | 'S' => 4,
                    'C' => 6,
                    'A' => 7,
                    'Z' => 0,
                    _ => 1,
                };
                let end = match k {
                    'H' => (bx + v[0].raw(r.w), cy),
                    'V' => (cx, by + v[0].raw(r.h)),
                    'Z' => from,
                    _ => (bx + v[n - 2].raw(r.w), by + v[n - 1].raw(r.h)),
                };
                if *k == 'M' {
                    from = end
                }
                o.push(if *rel { k.to_ascii_lowercase() } else { *k });
                for (i, l) in v.iter().take(n).enumerate() {
                    // Arc radii and flags: raw lengths and numbers
                    let x = match k.to_ascii_uppercase() {
                        'V' => l.raw(r.h),
                        'A' => match i {
                            0 | 1 if v.len() > 7 => l.raw(((r.w * r.w + r.h * r.h) / 2.0).sqrt()),
                            0 | 5 => l.raw(r.w),
                            1 | 6 => l.raw(r.h),
                            _ => l.raw(0.0),
                        },
                        'H' => l.raw(r.w),
                        _ => l.raw(if i % 2 == 0 { r.w } else { r.h }),
                    };
                    // Control point counted from another point than that of the command
                    let x = match v.get(n + i / 2).filter(|_| "QCS".contains(*k)).map(|c| c.raw(0.0) as u8) {
                        Some(f @ 1..) => {
                            let p = [(cx, cy), end, (0.0, 0.0)][f as usize - 1];
                            x + if i % 2 == 0 { p.0 - bx } else { p.1 - by }
                        }
                        _ => x,
                    };
                    o.push_str(&format!(" {x}"))
                }
                (cx, cy) = end;
            }
            crate::svg::path(&o).into_iter().map(|s| shift(s, r.x, r.y)).collect()
        }
    }
}
fn grown(s: Seg, k: f32) -> Seg {
    if k == 1.0 {
        return s;
    }
    match s {
        Seg::M(a, b) => Seg::M(a * k, b * k),
        Seg::L(a, b) => Seg::L(a * k, b * k),
        Seg::Q(a, b, c, d) => Seg::Q(a * k, b * k, c * k, d * k),
        Seg::C(a, b, c, d, e, f) => Seg::C(a * k, b * k, c * k, d * k, e * k, f * k),
        Seg::K(a, b, w, c, d) => Seg::K(a * k, b * k, w, c * k, d * k),
        Seg::Z => Seg::Z,
    }
}
/// Polygon with rounded corners.
fn rounded(v: &[(f32, f32)], r: f32) -> Path {
    let n = v.len();
    let mut o = vec![];
    for i in 0..n {
        let (a, p, b) = (v[(i + n - 1) % n], v[i], v[(i + 1) % n]);
        let to = |q: (f32, f32)| {
            let (x, y) = (q.0 - p.0, q.1 - p.1);
            let l = x.hypot_(y).max(1e-6);
            (x / l, y / l, l)
        };
        let (u, w) = (to(a), to(b));
        let half = (u.0 * w.0 + u.1 * w.1).clamp(-1.0, 1.0).acos_() / 2.0;
        let d = (r / half.tan_().max(1e-6)).min(u.2 / 2.0).min(w.2 / 2.0);
        let k = d * half.tan_() * 4.0 / 3.0 * ((std::f32::consts::FRAC_PI_2 - half) / 2.0).tan_();
        let (s, e) = ((p.0 + u.0 * d, p.1 + u.1 * d), (p.0 + w.0 * d, p.1 + w.1 * d));
        o.push(if i == 0 { Seg::M(s.0, s.1) } else { Seg::L(s.0, s.1) });
        o.push(Seg::C(s.0 - u.0 * k, s.1 - u.1 * k, e.0 - w.0 * k, e.1 - w.1 * k, e.0, e.1))
    }
    o.push(Seg::Z);
    o
}
pub fn shift(s: Seg, x: f32, y: f32) -> Seg {
    match s {
        Seg::M(a, b) => Seg::M(a + x, b + y),
        Seg::L(a, b) => Seg::L(a + x, b + y),
        Seg::Q(a, b, c, d) => Seg::Q(a + x, b + y, c + x, d + y),
        Seg::C(a, b, c, d, e, f) => Seg::C(a + x, b + y, c + x, d + y, e + x, f + y),
        Seg::K(a, b, w, c, d) => Seg::K(a + x, b + y, w, c + x, d + y),
        Seg::Z => Seg::Z,
    }
}

/// Does all the in-flow content of a fragment fit between these two edges, measured from its start?
fn holds(f: &Frag, wm: Wm, to: (f32, f32)) -> bool {
    f.kids.iter().all(|k| {
        let f2 = &k.f;
        if f2.st.is_abs() || matches!(f2.k, FK::Text(_)) {
            return !f2.st.is_abs();
        }
        let (o, h) = if wm.vertical() { (if wm.flipped() { f.w - k.x - f2.w } else { k.x }, f2.w) } else { (k.y, f2.h) };
        (matches!(f2.k, FK::Inline(..)) || o >= to.0 - 0.02 && o + h <= to.1 + 0.02) && holds(f2, wm, (to.0 - o, to.1 - o))
    })
}

/// An inline box that is seen or takes room; the others do not count to place their text.
fn boxed(f: &Frag) -> bool {
    let st = &f.st;
    let zero = |s: &Size| matches!(s, Size::Len(l) if l.is_zero());
    has_bg(st) || !st.bshadow.is_empty() || st.pos != Pos::Static || f.bor != [0.0; 4] || f.pad != [0.0; 4] || !st.margin.iter().all(zero)
}

/// Rectangle kept by the `clip` property of a box.
fn clip_box([t, r, b, l]: [Option<f32>; 4], k: &Rect) -> Rect {
    let (l, t, r, b) = (l.unwrap_or(0.0), t.unwrap_or(0.0), r.unwrap_or(k.w), b.unwrap_or(k.h));
    Rect::new(k.x + l, k.y + t, (r - l).max(0.0), (b - t).max(0.0))
}
/// Place of a box in a fragment that contains it.
fn spot(p: &Frag, id: u64) -> Option<Rect> {
    p.kids.iter().find_map(|k| {
        if k.f.bx.as_ref().is_some_and(|b| b.id == id) {
            return Some(Rect::new(k.x, k.y, k.f.w, k.f.h));
        }
        spot(&k.f, id).map(|r| Rect::new(r.x + k.x, r.y + k.y, r.w, r.h))
    })
}
