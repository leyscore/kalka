//! Layout: blocks, floats, positioned boxes, columns.
use crate::boxes::*;
use crate::cascade::Cascade;
use crate::fonts::Fonts;
use crate::geom::Rect;
use crate::style::*;
use crate::thin::Thin;
use crate::tree::Tree;
use std::cell::{Cell, RefCell};
use crate::hash::HashMap;
use std::rc::Rc;

/// Physical indices (top, right, bottom, left) of the logical edges.
#[derive(Clone, Copy, Debug)]
pub struct Ax {
    pub bs: usize,
    pub be: usize,
    pub is: usize,
    pub ie: usize,
}
/// Side obtained through an aspect ratio. Chromium divides whole 64ths: a result one rounding
/// error away from a 64th (1000 / (1600 / 380) = 237.49997) is that 64th.
fn near(x: f32) -> f32 {
    let k = (x as f64 * 64.0).round() / 64.0;
    if (x as f64 - k).abs() <= x.abs() as f64 * 1.5e-7 { k as f32 } else { x }
}
fn by_ratio(x: f32) -> f32 {
    q(near(x))
}

impl Ax {
    pub fn new(wm: Wm, dir: Dir) -> Ax {
        let (bs, be) = match wm {
            Wm::Htb => (0, 2),
            Wm::Vrl | Wm::Srl => (1, 3),
            _ => (3, 1),
        };
        let (mut is, mut ie) = match wm {
            Wm::Htb => (3, 1),
            Wm::Slr => (2, 0),
            _ => (0, 2),
        };
        if dir == Dir::Rtl {
            std::mem::swap(&mut is, &mut ie)
        }
        Ax { bs, be, is, ie }
    }
    pub fn of(s: &Style) -> Ax {
        Ax::new(s.wm, s.dir)
    }
}

/// Constraints given to a box, in its own writing mode.
#[derive(Clone, Copy, Debug)]
pub struct Cs {
    /// Available space
    pub aw: f32,
    pub ah: Option<f32>,
    /// Bases of percentages
    pub pw: f32,
    pub ph: Option<f32>,
    /// Base of margins and padding
    pub mp: f32,
    /// Imposed sizes (border box)
    pub fw: Option<f32>,
    pub fh: Option<f32>,
    /// The imposed height counts as definite for the children
    pub fdef: bool,
    pub shrink: bool,
    /// Auto width stretched even for a table or a separate block
    pub stretch: bool,
    /// Fragmentation: height of a column and position of the box in the strip
    pub frag: Option<(f32, f32)>,
    /// Auto height stretched to the room (blocks in quirks mode, grid)
    pub hstretch: bool,
    /// Trimming requested by a parent: first and last lines
    pub trim: (bool, bool),
    /// The same trimming at the start and end of each column
    pub ctrim: (bool, bool),
    /// Break wanted before the last child
    pub tail: bool,
    /// New block formatting context
    pub root: bool,
    /// Direct child of a cell
    pub incell: bool,
    /// Formulas: height above and below the baseline, or width, that an operator must cover
    pub reach: Option<(bool, f32, f32)>,
}
impl Cs {
    pub fn new(aw: f32, ah: Option<f32>) -> Cs {
        Cs { aw, ah, pw: aw, ph: ah, mp: aw, fw: None, fh: None, fdef: true, shrink: false, stretch: false, frag: None, hstretch: false, trim: (false, false), ctrim: (false, false), tail: false, root: false, incell: false, reach: None }
    }
}

#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub struct Strut {
    pub p: f32,
    pub n: f32,
    /// Quirky margins
    pub q: f32,
}
impl Strut {
    fn put(&mut self, m: f32, quirky: bool) {
        if quirky && m >= 0.0 { self.q = self.q.max(m) } else { self.add(m) }
    }
    pub fn add(&mut self, m: f32) {
        if m >= 0.0 { self.p = self.p.max(m) } else { self.n = self.n.min(m) }
    }
    pub fn join(&mut self, o: Strut) {
        self.p = self.p.max(o.p);
        self.n = self.n.min(o.n);
        self.q = self.q.max(o.q)
    }
    pub fn sum(&self) -> f32 {
        self.p.max(self.q) + self.n
    }
}

/// Text of a block after white space collapsing, and where each character comes from.
#[derive(Default)]
pub struct Words {
    pub tx: Vec<char>,
    /// From this character on, number in the text node, then one by one
    pub map: Vec<(u32, u32)>,
}
impl std::ops::Deref for Words {
    type Target = Vec<char>;
    fn deref(&self) -> &Vec<char> {
        &self.tx
    }
}
impl Words {
    /// Number in the text node.
    pub fn from(&self, i: u32) -> u32 {
        let k = self.map.partition_point(|m| m.0 <= i);
        if k == 0 { i } else { self.map[k - 1].1 + i - self.map[k - 1].0 }
    }
}
/// Forced line break of a line without text: its box, its character, the place of the caret in the line.
#[derive(Clone)]
pub struct Void {
    pub bx: B,
    pub text: Rc<Words>,
    pub at: u32,
    pub r: Rect,
}
#[derive(Clone)]
pub struct Txt {
    /// Glyph, position along the line, offset
    pub gl: Rc<Vec<crate::fonts::Glyph>>,
    pub pos: Rc<Vec<f32>>,
    pub asc: f32,
    pub desc: f32,
    pub text: Rc<Words>,
    /// First and last characters in `text`
    pub at: (u32, u32),
    pub rtl: bool,
    pub sym: Option<u8>,
}
#[derive(Clone)]
pub enum FK {
    Box,
    /// Box without decoration (table wrapper, column strip)
    Bare,
    Line,
    /// Inline box: start and end edges present
    Inline(bool, bool),
    Text(Txt),
    Repl,
    /// Column: offset in the strip and height; first and last
    Col(f32, bool, bool),
}
impl Frag {
    pub fn new(bx: Option<B>, st: Rc<Style>, k: FK) -> Frag {
        Frag { bx, st, k, w: 0.0, h: 0.0, kids: vec![], bor: [0.0; 4], pad: [0.0; 4], base: None, oof: RefCell::default(), rules: Default::default(), bars: Default::default(), cborders: Default::default(), cellbg: Default::default(), end: Strut::default(), base_syn: false, hide: false, ink: Cell::new(Rect::ALL), up: Cell::new((0, std::ptr::null())), memo: Cell::new(u32::MAX), void: None, cut: 0.0 }
    }
}
pub struct Kid {
    pub x: f32,
    pub y: f32,
    pub f: Rc<Frag>,
}
pub struct Frag {
    pub bx: Option<B>,
    pub st: Rc<Style>,
    pub k: FK,
    pub w: f32,
    pub h: f32,
    pub kids: Vec<Kid>,
    pub bor: [f32; 4],
    pub pad: [f32; 4],
    /// First and last baselines, from the start of the block
    pub base: Option<(f32, f32)>,
    pub oof: RefCell<Thin<Oof>>,
    /// Rules between columns: (rectangle, vertical?)
    pub rules: Thin<(Rect, bool)>,
    /// Gap rules: rectangle, stroke, vertical
    /// Rectangle, stroke, bits: 1 vertical, 2 specific to a column, 4 formula bar
    pub bars: Thin<(Rect, Border, u8)>,
    /// Collapsed borders of a table: (rectangle, border, colour, horizontal)
    pub cborders: Thin<(Rect, Border, crate::color::Color, bool)>,
    /// Background strips of the rows and columns of a table: (background rectangle, painted area, style)
    pub cellbg: Thin<(Rect, Rect, Rc<Style>)>,
    /// End margin that sticks out
    pub end: Strut,
    /// Initial scrolling (rtl, reversed direction): overflowing area
    pub base_syn: bool,
    pub hide: bool,
    /// Everything that this fragment and its children paint, in the page's space; everything if unknown
    pub ink: Cell<Rect>,
    /// Parent in the dry run whose number is here
    pub up: Cell<(u32, *const Frag)>,
    /// Its place in the records of the last run
    pub memo: Cell<u32>,
    pub void: Option<Box<Void>>,
    /// End of the content when the bottom edge went alone into the next column; negative: broken elsewhere.
    /// Inline box split by a block: 1 at its start, 2 at its end, 3 at both.
    pub cut: f32,
}
impl Frag {
    pub fn is(&self, wm: Wm) -> f32 {
        if wm.vertical() { self.h } else { self.w }
    }
    pub fn bs(&self, wm: Wm) -> f32 {
        if wm.vertical() { self.w } else { self.h }
    }
}
#[derive(Clone)]
pub struct Oof {
    pub bx: B,
    pub x: f32,
    pub y: f32,
    /// Edge placed on the static point: 0 physical start, 1 middle, 2 end
    pub ax: u8,
    pub ay: u8,
    /// Inline boxes that contain it (and whether they count for a fixed one), from the outside in
    pub inl: Vec<(u64, bool)>,
    pub wm: Wm,
    pub dir: Dir,
    /// Available static position (grid, flex)
    pub area: Option<Rect>,
    /// Length of the container on its inline and block axes when the alignment is "safe"
    pub safe: (Option<f32>, Option<f32>),
}
/// Edge placed on the static place: 0 start, 1 middle, 2 end. `i0`: physical side of the start in the parent.
pub fn static_side(al: Align, st: &Style, i0: usize, rtl: bool) -> u8 {
    let a = Ax::of(st);
    match al.k {
        Al::Center | Al::AnchorCenter => 1,
        // Edge specific to the child
        Al::SelfStart | Al::SelfEnd => if (a.is == i0 || a.bs == i0) == (al.k == Al::SelfStart) { 0 } else { 2 },
        Al::End | Al::FlexEnd | Al::LastBaseline => 2,
        Al::Right if !rtl => 2,
        Al::Left if rtl => 2,
        _ => 0,
    }
}
impl Oof {
    /// The inline box that serves as containing block.
    pub fn owner(&self) -> Option<u64> {
        self.inl.iter().rev().find(|i| i.1 || self.bx.st.pos == Pos::Absolute).map(|i| i.0)
    }
}

/// A float, in coordinates of the block formatting context (x from the left edge of the line).
#[derive(Clone)]
pub struct Fl {
    pub x0: f32,
    pub x1: f32,
    pub y0: f32,
    pub y1: f32,
    pub left: bool,
    /// Drop cap
    pub cap: bool,
    /// Outline (shape-outside)
    pub shape: Option<Rc<crate::shapes::Contour>>,
}
#[derive(Clone, Default)]
pub struct Bfc {
    pub fl: Vec<Fl>,
    pub top: f32,
    /// How far down the text already placed and its annotations go: an annotation does not go above
    pub ann: (f32, Option<f32>),
    /// Bottom of the lines already placed
    pub low: f32,
    /// Margin just above the block to place
    pub gap: f32,
}
/// Floats already met while going up a run of margins still open.
#[derive(Default)]
struct Adj {
    bits: u8,
    fl: Vec<(B, f32)>,
}
impl Bfc {
    /// Bounds left by the floats to a box that must not cover them.
    fn room(&self, y: f32, h: f32, x0: f32, x1: f32) -> (f32, f32) {
        self.hard_over(y, h.max(0.015), x0, x1)
    }
    /// Free left and right bounds over [y, y+h).
    pub fn bounds(&self, y: f32, h: f32, x0: f32, x1: f32) -> (f32, f32) {
        let (mut l, mut r) = (x0, x1);
        let h = h.max(0.015);
        for f in &self.fl {
            if f.y0 < y + h && f.y1 > y && f.x1 > f.x0 {
                match &f.shape {
                    None => {
                        if f.left {
                            l = l.max(f.x1)
                        } else {
                            r = r.min(f.x0)
                        }
                    }
                    Some(s) => {
                        // The line is cut at the bottom of the float
                        let v = s.span((y - f.y0).max(0.0), (y + h).min(f.y1) - f.y0);
                        if let Some(v) = v {
                            if f.left {
                                l = l.max(q((f.x0 + v.1).min(f.x1)))
                            } else {
                                r = r.min(crate::inline::cq((f.x0 + v.0).max(f.x0)))
                            }
                        }
                    }
                }
            }
        }
        (l, r)
    }
    fn hard(&self, y: f32, x0: f32, x1: f32) -> (f32, f32) {
        let (mut l, mut r) = (x0, x1);
        for f in &self.fl {
            if f.y0 < y + 0.015 && f.y1 > y && f.x1 > f.x0 {
                if f.left { l = l.max(f.x1) } else { r = r.min(f.x0) }
            }
        }
        (l, r)
    }
    fn hard_over(&self, y: f32, h: f32, x0: f32, x1: f32) -> (f32, f32) {
        let (mut l, mut r) = (x0, x1);
        for f in self.fl.iter().filter(|f| f.y0 < y + h && f.y1 > y && f.x1 > f.x0) {
            if f.left { l = l.max(f.x1) } else { r = r.min(f.x0) }
        }
        (l, r)
    }
    /// Next height where the room changes.
    pub fn next(&self, y: f32) -> Option<f32> {
        self.fl
            .iter()
            .flat_map(|f| match &f.shape {
                Some(_) if f.y1 > y => vec![(y + 1.0).floor().min(f.y1)],
                _ => vec![f.y1],
            })
            .filter(|v| *v > y)
            .min_by(|a, b| a.partial_cmp(b).unwrap())
    }
    pub fn place(&mut self, w: f32, h: f32, left: bool, y: f32, x0: f32, x1: f32) -> (f32, f32) {
        let mut y = if self.fl.is_empty() { y } else { y.max(self.top) };
        loop {
            let (l, r) = self.hard(y, x0, x1);
            if r - l >= w - 0.01 || (l <= x0 && r >= x1) {
                let x = if left { l } else { r - w };
                self.top = y;
                self.fl.push(Fl { x0: x, x1: x + w.max(0.0), y0: y, y1: y + h, left, cap: false, shape: None });
                return (x, y);
            }
            match self.fl.iter().map(|f| f.y1).filter(|v| *v > y).min_by(|a, b| a.partial_cmp(b).unwrap()) {
                Some(n) => y = n,
                None => {
                    let x = if left { l } else { r - w };
                    self.top = y;
                    self.fl.push(Fl { x0: x, x1: x + w.max(0.0), y0: y, y1: y + h, left, cap: false, shape: None });
                    return (x, y);
                }
            }
        }
    }
    /// Bottom of the drop caps, on one side or both.
    pub fn caps(&self, left: Option<bool>) -> Option<f32> {
        self.fl.iter().filter(|f| f.cap && left.is_none_or(|l| l == f.left)).map(|f| f.y1).reduce(f32::max)
    }
    /// A drop cap is placed beside the floats already there, without going below.
    fn place_cap(&mut self, w: f32, h: f32, left: bool, y: f32, x0: f32, x1: f32) -> (f32, f32) {
        let (l, r) = self.hard_over(y, h, x0, x1);
        let x = if left { l } else { r - w };
        self.fl.push(Fl { x0: x, x1: x + w, y0: y, y1: y + h, left, cap: true, shape: None });
        (x, y)
    }
    /// Bottom of the floats to clear: 1 left, 2 right, 3 both.
    pub fn clear(&self, k: u8) -> Option<f32> {
        self.fl.iter().filter(|f| !f.cap && k & if f.left { 1 } else { 2 } != 0).map(|f| f.y1).max_by(|a, b| a.partial_cmp(b).unwrap())
    }
    pub fn bottom(&self) -> f32 {
        self.fl.iter().map(|f| f.y1).fold(f32::MIN, f32::max)
    }
}

/// Assembles the children in logical coordinates then converts to physical ones.
pub struct Asm {
    pub wm: Wm,
    pub dir: Dir,
    pub v: Vec<(f32, f32, Rc<Frag>)>,
    pub oof: Vec<(f32, f32, Oof)>,
}
/// Offset of a relatively positioned box.
pub fn rel_offset(st: &Style, w: f32, h: Option<f32>, wm: Wm, dir: Dir) -> (f32, f32) {
    if st.pos != Pos::Relative {
        return (0.0, 0.0);
    }
    let g = |s: &Size, b: Option<f32>| match s {
        Size::Len(l) => l.opt(b),
        _ => None,
    };
    let (l, r) = (g(&st.inset[3], Some(w)), g(&st.inset[1], Some(w)));
    let (t, b) = (g(&st.inset[0], h), g(&st.inset[2], h));
    let x = match (l, r) {
        (Some(l), Some(r)) => if if wm.vertical() { matches!(wm, Wm::Vrl | Wm::Srl) } else { dir == Dir::Rtl } { -r } else { l },
        (Some(l), _) => l,
        (_, Some(r)) => -r,
        _ => 0.0,
    };
    let y = match (t, b) {
        (Some(t), Some(b)) => if wm.vertical() && (dir == Dir::Rtl) != (wm == Wm::Slr) { -b } else { t },
        _ => t.or(b.map(|b| -b)).unwrap_or(0.0),
    };
    (x, y)
}
impl Asm {
    pub fn new(st: &Style) -> Asm {
        Asm { wm: st.wm, dir: st.dir, v: vec![], oof: vec![] }
    }
    /// Physical position of a logical rectangle in a container (is, bs).
    pub fn phys(wm: Wm, dir: Dir, i: f32, b: f32, wi: f32, wb: f32, is: f32, bs: f32) -> (f32, f32) {
        let i = if (dir == Dir::Rtl) != (wm == Wm::Slr) { is - i - wi } else { i };
        let b = if wm.flipped() { bs - b - wb } else { b };
        if wm.vertical() { (b, i) } else { (i, b) }
    }
    pub fn finish(self, is: f32, bs: f32) -> (Vec<Kid>, Vec<Oof>) {
        let mut kids = vec![];
        let mut oof = vec![];
        for (i, b, f) in self.v {
            let (x, y) = Asm::phys(self.wm, self.dir, i, b, f.is(self.wm), f.bs(self.wm), is, bs);
            for mut o in f.oof.take().into_iter() {
                for w in f.bx.iter().flat_map(|b| &b.wrap).filter(|w| L::abs_cb(&w.st, &FK::Inline(true, true), false)) {
                    o.inl.insert(0, (w.id, w.st.tinted()))
                }
                // A fixed box keeps its place in the page: the relative offset of its parents counts
                let d = if o.bx.st.pos == Pos::Fixed && f.st.pos == Pos::Relative { rel_offset(&f.st, if self.wm.vertical() { bs } else { is }, None, self.wm, self.dir) } else { (0.0, 0.0) };
                oof.push(Oof { x: o.x + x + d.0, y: o.y + y + d.1, area: o.area.map(|a| a.off(x, y)), ..o })
            }
            kids.push(Kid { x, y, f })
        }
        for (i, b, mut o) in self.oof {
            let (x, y) = Asm::phys(self.wm, self.dir, i, b, 0.0, 0.0, is, bs);
            // The logical start edge becomes a physical edge
            let ir = (self.dir == Dir::Rtl) != (self.wm == Wm::Slr);
            let (mut a, mut c) = (o.ax, o.ay);
            if ir {
                a = 2 - a
            }
            if self.wm.flipped() {
                c = 2 - c
            }
            if self.wm.vertical() {
                std::mem::swap(&mut a, &mut c)
            }
            o.x = x;
            o.y = y;
            o.ax = a;
            o.ay = c;
            oof.push(o)
        }
        (kids, oof)
    }
}

type BKey = [u32; 12];
/// Layouts of each box, one per set of constraints.
type Laid = HashMap<u64, Vec<(BKey, Rc<Frag>)>>;
/// Layouts kept from one version of the page to the next.
#[derive(Default)]
pub struct Kept {
    root: Option<B>,
    tree: Option<Tree>,
    /// Boxes computed for a place in columns, and computations of temporary boxes
    cut: Vec<u64>,
    calm: HashMap<u64, bool>,
    odd: Vec<u64>,
    known: Vec<Option<B>>,
    cache: Laid,
    mmc: HashMap<u64, (f32, f32)>,
    tmc: HashMap<u64, Vec<(u32, (Strut, bool))>>,
    tables: HashMap<u64, Rc<crate::table::Info>>,
    cbor: HashMap<u64, [f32; 4]>,
}
pub struct L<'a> {
    pub c: &'a Cascade<'a>,
    pub f: &'a Fonts,
    /// Images, for shapes taken from an image
    pub res: Option<&'a crate::res::Res>,
    pub vw: f32,
    pub vh: f32,
    pub quirks: bool,
    pub mmc: RefCell<HashMap<u64, (f32, f32)>>,
    /// Known height of the parent during a computation of intrinsic sizes
    pub mm_ph: Cell<Option<f32>>,
    pub tmc: RefCell<HashMap<u64, Vec<(u32, (Strut, bool))>>>,
    pub cache: RefCell<Laid>,
    pub grid_sub: RefCell<HashMap<u64, crate::grid::Sub>>,
    pub anchors: RefCell<Vec<(Rc<str>, Rect)>>,
    /// Lines still visible (line-clamp)
    pub clamp: std::cell::Cell<Option<u32>>,
    /// Some content follows the last allowed line; draw the ellipsis
    pub clamp_more: std::cell::Cell<bool>,
    pub clamp_dots: std::cell::Cell<bool>,
    /// The last line kept is trimmed
    pub clamp_trim: std::cell::Cell<bool>,
    pub tables: RefCell<HashMap<u64, Rc<crate::table::Info>>>,
    pub cbor: RefCell<HashMap<u64, [f32; 4]>>,
    /// Baseline of the row, for the current cell
    pub cell_asc: std::cell::Cell<Option<f32>>,
    /// Place in the columns of the next child laid out by `lay_item`
    pub item_frag: std::cell::Cell<Option<(f32, f32)>>,
    /// Width of the columns of the last flex container, and known height of a positioned box
    pub lines_w: std::cell::Cell<f32>,
    /// Cells of a table or row with a written height
    pub tight: RefCell<std::collections::HashSet<u64>>,
    pub given_h: std::cell::Cell<Option<(u64, f32)>>,
    /// Child before which to break earlier, found by `kids`
    redo: std::cell::Cell<Option<(usize, bool)>>,
    pub item_tail: std::cell::Cell<bool>,
    /// Lines before which to break, and for each placed line: does it start a column?
    pub line_brk: RefCell<(Vec<usize>, Vec<bool>)>,
    /// Smallest height that was missing for a child to be kept with the previous one
    pub short: std::cell::Cell<f32>,
    /// The same for a first line that did not fit under the margins and edges of its boxes
    pub short_top: std::cell::Cell<f32>,
    /// Rows found at the first pass of a grid whose children get their width from their height
    pub rows1: RefCell<Vec<f32>>,
    pub guess: RefCell<Option<(u64, Vec<f32>, f32)>>,
    /// Columns of the current line, for the floats it contains
    pub line_fr: std::cell::Cell<Option<(f32, f32)>>,
    /// Broken annotation being laid out: its box, and the piece to place
    pub rt_part: std::cell::Cell<Option<(u64, usize, usize)>>,
    /// An orphan line stayed for lack of room before it
    pub viol: std::cell::Cell<bool>,
    /// Break made where it was to be avoided
    pub tied: std::cell::Cell<bool>,
    /// Orphans and widows allowed, to keep two boxes together
    pub loose: std::cell::Cell<bool>,
    /// Place where an anchored positioned box can overflow, when it exceeds its containing block
    pub wide: std::cell::Cell<Option<Rect>>,
    /// We are measuring the content of columns to balance: those inside balance too
    pub probe: std::cell::Cell<bool>,
    /// Column strip of the box that places its positioned boxes
    oof_frag: std::cell::Cell<Option<(f32, f32)>>,
    /// Boxes of the tree by number
    known: RefCell<Vec<Option<B>>>,
    root_b: RefCell<Option<B>>,
    tree: RefCell<Option<Rc<Tree>>>,
    cut: RefCell<Vec<u64>>,
    /// Boxes where nothing depends on the available height
    calm: RefCell<HashMap<u64, bool>>,
    odd: RefCell<Vec<u64>>,
}

pub fn sz(st: &Style, v: bool) -> &Size {
    if v { &st.height } else { &st.width }
}
pub fn sz_min(st: &Style, v: bool) -> &Size {
    if v { &st.min_h } else { &st.min_w }
}
pub fn sz_max(st: &Style, v: bool) -> &Size {
    if v { &st.max_h } else { &st.max_w }
}
/// Trimming at the edge of columns: a box that asks for its own no longer follows the container's.
fn ctrim_of(cs: &Cs, st: &Style) -> (bool, bool) {
    let (t, c) = (st.box_trim, st.box_deco_clone);
    (if t.0 { c } else { cs.ctrim.0 }, if t.1 { c } else { cs.ctrim.1 })
}
/// Empty line around a block placed in an inline box.
pub fn hollow(b: &Bx) -> bool {
    b.kids.iter().all(|k| crate::boxes::blank(k) || matches!(k.k, K::Inline) && k.shell.is_some() && hollow(k))
}
/// Room reserved for the scrollbar on each side, requested by "scrollbar-gutter".
pub fn gutter(st: &Style) -> [f32; 4] {
    if st.gutter == 0 || st.sb_width == 2 {
        return [0.0; 4];
    }
    let (v, two) = (st.wm.vertical(), st.gutter > 1);
    let one = |on: bool| if on || two { if st.sb_width == 1 { 10.0 } else { 15.0 } } else { 0.0 };
    if v { [one(false), 0.0, one(true), 0.0] } else { [0.0, one(!st.rtl()), 0.0, one(st.rtl())] }
}
/// The same box without children or size containment.
fn hollowed(b: &B) -> Bx {
    let mut e = crate::boxes::clone(b);
    e.kids = vec![];
    Rc::make_mut(&mut e.st).contain &= !(1 | 8);
    e
}
pub fn bfc_root(b: &Bx) -> bool {
    use Disp::*;
    let s = &b.st;
    b.root || s.float != FloatK::None || s.is_abs() || !matches!(s.display, Block | ListItem) || s.scrolls() && !b.lent || s.contain & (2 | 4) != 0 || s.col_count.is_some() || s.col_width.is_some() || s.col_height.is_some() || b.is_repl() || b.ctl.is_some() || b.legend || s.ac.k != Al::Normal
        || s.col_span || is_fieldset(b) || s.ctype != 0
}
pub fn is_fieldset(b: &Bx) -> bool {
    b.kids.first().is_some_and(|k| k.legend)
}
pub fn multicol(s: &Style) -> bool {
    (s.col_count.is_some() || s.col_width.is_some() || s.col_height.is_some()) && matches!(s.display, Disp::Block | Disp::ListItem | Disp::RootListItem | Disp::InlineBlock | Disp::FlowRoot | Disp::Cell | Disp::Caption)
}
pub fn sum(a: &[f32; 4], i: usize, j: usize) -> f32 {
    a[i] + a[j]
}

impl<'a> L<'a> {
    pub fn new(c: &'a Cascade<'a>, vw: f32, vh: f32) -> L<'a> {
        let lang = c.dom.root().and_then(|r| c.dom.attr(r, "lang")).unwrap_or("");
        if &**c.fonts.lang.borrow() != lang {
            *c.fonts.lang.borrow_mut() = lang.into()
        }
        L {
            c,
            f: c.fonts,
            res: None,
            vw,
            vh,
            quirks: c.dom.quirks,
            mmc: RefCell::default(),
            mm_ph: Cell::new(None),
            tmc: RefCell::default(),
            cache: RefCell::default(),
            grid_sub: RefCell::default(),
            anchors: RefCell::default(),
            clamp: Default::default(),
            clamp_more: Default::default(),
            clamp_dots: Default::default(),
            clamp_trim: Default::default(),
            tables: Default::default(),
            cbor: Default::default(),
            cell_asc: Default::default(),
            item_frag: Default::default(),
            lines_w: Default::default(),
            tight: Default::default(),
            given_h: Default::default(),
            redo: Default::default(),
            item_tail: Default::default(),
            line_brk: Default::default(),
            short: std::cell::Cell::new(f32::MAX),
            short_top: std::cell::Cell::new(f32::MAX),
            guess: RefCell::new(None),
            rows1: Default::default(),
            line_fr: Default::default(),
            rt_part: Default::default(),
            viol: Default::default(),
            tied: Default::default(),
            loose: Default::default(),
            wide: Default::default(),
            probe: Default::default(),
            oof_frag: Default::default(),
            known: Default::default(),
            root_b: Default::default(),
            tree: Default::default(),
            cut: Default::default(),
            calm: Default::default(),
            odd: Default::default(),
        }
    }
    /// Sets the computations aside, for the next version of the page.
    pub fn kept(&self) -> Kept {
        if !self.grid_sub.borrow().is_empty() {
            return Kept::default();
        }
        Kept { root: self.root_b.take(), tree: self.tree.take().and_then(|t| Rc::try_unwrap(t).ok()), known: self.known.take(), cache: self.cache.take(), mmc: self.mmc.take(), tmc: self.tmc.take(), tables: self.tables.take(), cbor: self.cbor.take(), cut: self.cut.take(), calm: self.calm.take(), odd: self.odd.take() }
    }
    /// Takes back the computations of the boxes that stayed the same under `root`.
    pub fn resume(&self, mut o: Kept, root: &B) {
        // A box no longer changes once made: the same one at the same address has the same descendants
        fn news(b: &B, known: &[Option<B>], live: &mut [bool], v: &mut Vec<B>) {
            if known.get(row(b.id)).is_some_and(|k| k.as_ref().is_some_and(|k| Rc::ptr_eq(k, b))) {
                live[row(b.id)] = true;
                return;
            }
            v.push(b.clone());
            b.kids.iter().chain(&b.marker).for_each(|k| news(k, known, live, v))
        }
        fn gone(b: &B, known: &[Option<B>], live: &[bool], v: &mut Vec<u64>) {
            if live.get(row(b.id)) == Some(&true) && known[row(b.id)].as_ref().is_some_and(|k| Rc::ptr_eq(k, b)) {
                return;
            }
            v.push(b.id);
            b.kids.iter().chain(&b.marker).for_each(|k| gone(k, known, live, v))
        }
        let mut live = vec![false; o.known.len()];
        let (mut fresh, mut old) = (vec![], vec![]);
        news(root, &o.known, &mut live, &mut fresh);
        if let Some(r) = &o.root {
            gone(r, &o.known, &live, &mut old)
        }
        // Same content at another address: the parent had copied it
        fn alike(a: &B, b: &B, m: &mut HashMap<u64, bool>) -> bool {
            if Rc::ptr_eq(a, b) {
                return true;
            }
            if let Some(r) = m.get(&b.id) {
                return *r;
            }
            let r = a.id == b.id
                && a.node == b.node
                && Rc::ptr_eq(&a.st, &b.st)
                && a.fl.is_none()
                && b.fl.is_none()
                && match (&a.k, &b.k) {
                    (K::Box, K::Box) | (K::Inline, K::Inline) | (K::Br, K::Br) => true,
                    (K::Text(x), K::Text(y)) => Rc::ptr_eq(x, y),
                    (K::Repl(x), K::Repl(y)) => Rc::ptr_eq(x, y),
                    (K::Sym(x), K::Sym(y)) => x == y,
                    _ => false,
                }
                && a.edges == b.edges
                && a.ctl == b.ctl
                && (a.legend, a.letter, a.root, a.of, a.shell, a.mark) == (b.legend, b.letter, b.root, b.of, b.shell, b.mark)
                && a.wrap.len() == b.wrap.len()
                && a.kids.len() == b.kids.len()
                && a.marker.is_some() == b.marker.is_some()
                && a.wrap.iter().zip(&b.wrap).chain(a.kids.iter().zip(&b.kids)).chain(a.marker.iter().zip(&b.marker)).all(|(a, b)| alike(a, b, m));
            m.insert(b.id, r);
            r
        }
        let mut seen = HashMap::default();
        let mut same = std::collections::HashSet::new();
        for b in &fresh {
            if o.known.get(row(b.id)).is_some_and(|a| a.as_ref().is_some_and(|a| alike(a, b, &mut seen))) {
                same.insert(b.id);
            }
        }
        // Boxes rebuilt for a colour or a shadow: their computations still hold
        let mut inks = Inks::default();
        if let Some(r) = o.root.as_ref().filter(|r| !Rc::ptr_eq(r, root)) {
            inks.pair(r, root)
        }
        let mut again = vec![];
        for (id, (_, b)) in &inks.boxes {
            if o.cbor.contains_key(id) || o.odd.contains(id) {
                continue;
            }
            let whole = |l: &Vec<(BKey, Rc<Frag>)>| l.iter().filter(|x| x.0[7] & 16 == 0).map(|x| Some((x.0, inks.frag(&x.1, None)?))).collect::<Option<Vec<_>>>();
            again.push((b.id, o.cache.get(id).and_then(whole), o.calm.get(id).copied(), o.mmc.get(id).copied(), o.tmc.get(id).cloned()))
        }
        // A cell with collapsed borders depends on its neighbours
        for id in o.cbor.keys().chain(old.iter().filter(|i| !same.contains(i))).chain(&o.odd) {
            o.cache.remove(id);
            o.calm.remove(id);
            o.mmc.remove(id);
            o.tmc.remove(id);
        }
        for id in o.cut.drain(..) {
            if let Some(l) = o.cache.get_mut(&id) {
                l.retain(|x| x.0[7] & 16 == 0)
            }
        }
        for id in old.iter().filter(|i| !same.contains(i)) {
            o.tables.remove(id);
            o.cbor.remove(id);
        }
        for id in old {
            if let Some(k) = o.known.get_mut(row(id)) {
                *k = None
            }
        }
        for (id, cache, calm, mmc, tmc) in again {
            cache.map(|v| o.cache.insert(id, v));
            calm.map(|v| o.calm.insert(id, v));
            mmc.map(|v| o.mmc.insert(id, v));
            tmc.map(|v| o.tmc.insert(id, v));
        }
        for b in &fresh {
            if o.known.len() <= row(b.id) {
                o.known.resize(row(b.id) + 1, None)
            }
            o.known[row(b.id)] = Some(b.clone())
        }
        *self.tree.borrow_mut() = Some(Rc::new(Tree::new(root, o.tree.map(|t| (t, &fresh[..])))));
        *self.root_b.borrow_mut() = Some(root.clone());
        *self.known.borrow_mut() = o.known;
        *self.cache.borrow_mut() = o.cache;
        *self.calm.borrow_mut() = o.calm;
        *self.mmc.borrow_mut() = o.mmc;
        *self.tmc.borrow_mut() = o.tmc;
        *self.tables.borrow_mut() = o.tables;
        *self.cbor.borrow_mut() = o.cbor
    }
    /// Records the computation of a temporary box, whose number will be reused for another one.
    fn strange(&self, id: u64) {
        if id >= 1 << 28 {
            self.odd.borrow_mut().push(id)
        }
    }
    pub fn tree(&self, root: &B) -> Rc<Tree> {
        self.tree.borrow_mut().get_or_insert_with(|| Rc::new(Tree::new(root, None))).clone()
    }
    /// Forgets everything that was only used for layout.
    pub fn forget(&self, root: &Bx) {
        // The lines keep their own letters
        fn clear(b: &Bx) {
            b.ifc.clear();
            b.kids.iter().chain(&b.marker).for_each(|k| clear(k))
        }
        clear(root);
        *self.known.borrow_mut() = vec![];
        *self.root_b.borrow_mut() = None;
        *self.cut.borrow_mut() = vec![];
        *self.odd.borrow_mut() = vec![];
        *self.cache.borrow_mut() = HashMap::default();
        *self.mmc.borrow_mut() = HashMap::default();
        *self.tmc.borrow_mut() = HashMap::default();
        *self.tables.borrow_mut() = HashMap::default();
        *self.grid_sub.borrow_mut() = HashMap::default();
    }
    fn rc(&self, b: &Bx) -> B {
        match self.known.borrow().get(row(b.id)) {
            Some(Some(k)) if std::ptr::eq(&**k, b) => k.clone(),
            _ => share(b),
        }
    }
    pub fn border(&self, b: &Bx) -> [f32; 4] {
        if matches!(b.st.display, Disp::RowGroup | Disp::HeaderGroup | Disp::FooterGroup | Disp::Row | Disp::Column | Disp::ColumnGroup) && matches!(b.k, K::Box) {
            return [0.0; 4];
        }
        if b.st.bcollapse == BorderCollapse::Collapse && matches!(b.k, K::Box) {
            if b.st.display == Disp::Cell {
                if let Some(e) = self.cbor.borrow().get(&b.id) {
                    return *e;
                }
            } else if matches!(b.st.display, Disp::Table | Disp::InlineTable) {
                if let Some(e) = self.tinfo(b).edge {
                    return e;
                }
            }
        }
        std::array::from_fn(|i| b.st.border[i].width())
    }
    pub fn padding(&self, b: &Bx, mp: f32) -> [f32; 4] {
        if matches!(b.st.display, Disp::RowGroup | Disp::HeaderGroup | Disp::FooterGroup | Disp::Row | Disp::Column | Disp::ColumnGroup) && matches!(b.k, K::Box) {
            return [0.0; 4];
        }
        if b.st.bcollapse == BorderCollapse::Collapse && matches!(b.st.display, Disp::Table | Disp::InlineTable) && matches!(b.k, K::Box) {
            return [0.0; 4];
        }
        std::array::from_fn(|i| b.st.padding[i].get(mp).max(0.0))
    }
    /// Margins; auto counts as 0.
    pub fn margin(&self, s: &Style, mp: f32) -> [f32; 4] {
        std::array::from_fn(|i| if let Size::Len(l) = &s.margin[i] { l.get(mp) } else { 0.0 })
    }

    // ------------------------------------------------------------ sizes
    /// Wanted width/height ratio: (ratio, applied to the border box)
    pub fn ratio(&self, b: &Bx) -> Option<(f32, bool)> {
        let nat = if let K::Repl(r) = &b.k { r.ratio } else { None };
        match &b.st.aspect {
            Some((auto, r)) => {
                if *auto {
                    if let Some(n) = nat {
                        return Some((n, false));
                    }
                }
                match r {
                    Some(r) if *r > 0.0 && r.is_finite() => Some((*r, b.st.border_box && !*auto)),
                    _ => nat.map(|n| (n, false)),
                }
            }
            None => nat.map(|n| (n, false)),
        }
    }
    /// True if the box comes from a direct child of the block, and not from an inline element that it splits.
    fn own_kid(&self, b: &Bx, k: &Bx) -> bool {
        let Some(mut n) = k.node else { return !k.anon };
        while let Some(p) = self.c.flat_parent(n) {
            if Some(p) == b.node {
                return true;
            }
            if self.c.styles[p].as_ref().is_none_or(|s| s.display != Disp::Contents) {
                return b.node.is_none();
            }
            n = p
        }
        true
    }
    /// Inline size (border box) for an intrinsic size or a length.
    pub fn is_of(&self, b: &Bx, s: &Size, cs: &Cs, pb: f32, m: f32) -> Option<f32> {
        let box_ = |v: f32| if b.st.border_box { v.max(pb) } else { v.max(0.0) + pb };
        // A known height gives the intrinsic sizes through the aspect ratio
        let mm = || match self.ratio(b).filter(|_| !b.is_repl()).and_then(|r| Some((r, self.bsize_def(b, cs)?))) {
            Some(((r, bb), h)) => {
                let w = self.ratio_is(b, h, r, bb, &self.border(b), &self.padding(b, cs.mp)) - pb;
                (w, w)
            }
            None => self.mm_in(b, self.known_h(b, cs)),
        };
        Some(match s {
            Size::Len(l) => box_(l.get(cs.pw)),
            Size::Min => mm().0 + pb,
            Size::Max => mm().1 + pb,
            Size::Fit => {
                let (a, z) = mm();
                (cs.aw - m).max(a + pb).min(z + pb)
            }
            Size::FitLen(l) => {
                let (a, z) = mm();
                box_(l.get(cs.pw)).max(a + pb).min(z + pb)
            }
            Size::Stretch => (cs.aw - m).max(pb),
            Size::Content => mm().1 + pb,
            Size::CalcSize(k, e) => {
                let base = match &**k {
                    Size::Auto => (cs.aw - m).max(pb),
                    k => self.is_of(b, k, cs, pb, m)?,
                };
                let base = if b.st.border_box { base } else { base - pb };
                box_(calc_size(e, base, Some(cs.pw)))
            }
            _ => return None,
        })
    }
    /// calc-size() applied to a border box size; `pb`: borders and padding.
    pub fn resized(&self, b: &Bx, e: &[crate::css::T], v: f32, pb: f32, pct: Option<f32>) -> f32 {
        let own = if b.st.border_box { 0.0 } else { pb };
        (calc_size(e, v - own, pct).max(0.0) + own).max(pb)
    }
    pub fn isize(&self, b: &Bx, cs: &Cs) -> f32 {
        if let Some(w) = cs.fw {
            return w;
        }
        let st = &b.st;
        let v = st.wm.vertical();
        let a = Ax::of(st);
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let pb = sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie);
        let ma = self.margin(st, cs.mp);
        let m = sum(&ma, a.is, a.ie);
        let mut tied = false;
        let mut w = match sz(st, v) {
            Size::Auto | Size::None => None,
            Size::CalcSize(k, _) if k.is_auto() => None,
            s => self.is_of(b, s, cs, pb, m),
        };
        if w.is_none() {
            // Aspect ratio and known height
            if let Some((r, bb)) = self.ratio(b) {
                if b.is_repl() {
                    w = Some(self.repl_size(b, cs).0)
                } else if let Some(h) = self.bsize_def(b, cs) {
                    let stretchy = !cs.shrink && !b.st.inline_block() && matches!(sz(st, !v), Size::Auto);
                    if !stretchy {
                        w = Some(self.ratio_is(b, h, r, bb, &bo, &pa));
                        tied = true;
                        if matches!(sz_min(st, v), Size::Auto) && !st.scrolls() {
                            w = w.map(|x| x.max(self.mm_raw(b).0 + pb))
                        }
                    }
                }
            } else if b.is_repl() {
                w = Some(self.repl_size(b, cs).0)
            }
        }
        let w = w.unwrap_or_else(|| {
            let fit = cs.shrink || (!cs.stretch && (st.inline_block() || matches!(st.display, Disp::Table | Disp::InlineTable) || st.float != FloatK::None || b.ctl.is_some() || b.legend));
            if fit {
                let (n, x) = self.grid_lim(b, cs, pb, m, true).unwrap_or_else(|| self.mm_in(b, self.known_h(b, cs)));
                (cs.aw - m).max(n + pb).min(x + pb)
            } else {
                (cs.aw - m).max(pb)
            }
        });
        let w = match sz(st, v) {
            Size::CalcSize(k, e) if k.is_auto() => self.resized(b, e, w, pb, Some(cs.pw)),
            _ => w,
        };
        // Width obtained from the height by a keyword: the automatic minimum remains the content
        let w = if matches!(sz(st, v), Size::Min | Size::Max | Size::Fit) && matches!(sz_min(st, v), Size::Auto) && !st.scrolls() && !b.is_repl() && self.ratio(b).is_some() && self.bsize_def(b, cs).is_some() {
            w.max(self.mm_raw(b).0 + pb)
        } else {
            w
        };
        let w = if tied { w } else { self.carried(b, w, cs, &bo, &pa, pb) };
        self.clamp_is(b, w, cs, pb, m)
    }
    /// Height bounds transferred through the aspect ratio onto a width that is not written.
    pub fn carried(&self, b: &Bx, w: f32, cs: &Cs, bo: &[f32; 4], pa: &[f32; 4], pb: f32) -> f32 {
        let (st, v) = (&b.st, b.st.wm.vertical());
        let Some((r, bb)) = self.ratio(b).filter(|_| !b.is_repl() && !matches!(sz(st, v), Size::Len(_) | Size::Stretch | Size::CalcSize(..))) else { return w };
        let via = |s: &Size| match s {
            Size::Len(_) => self.bs_of(b, s, cs, None).map(|h| self.ratio_is(b, h, r, bb, bo, pa)),
            _ => None,
        };
        let mut x = w;
        if let Some(m) = via(sz_max(st, !v)) {
            x = x.min(m);
        }
        if let Some(m) = via(sz_min(st, !v)) {
            x = x.max(m)
        }
        x.max(pb)
    }
    /// Height of the content if it is known before layout.
    pub fn known_h(&self, b: &Bx, cs: &Cs) -> Option<f32> {
        let a = Ax::of(&b.st);
        Some((self.bsize_def(b, cs)? - sum(&self.border(b), a.bs, a.be) - sum(&self.padding(b, cs.mp), a.bs, a.be)).max(0.0))
    }
    pub fn clamp_is(&self, b: &Bx, mut w: f32, cs: &Cs, pb: f32, m: f32) -> f32 {
        let v = b.st.wm.vertical();
        if let Some(x) = self.is_of(b, sz_max(&b.st, v), cs, pb, m) {
            w = w.min(x)
        } else if matches!(sz_max(&b.st, v), Size::None) && b.is_repl() {
            // already taken into account
        }
        let least = match sz_min(&b.st, v) {
            // The automatic minimum of a box with an aspect ratio is its content
            Size::CalcSize(k, e) if k.is_auto() => {
                let x = if self.ratio(b).is_some() && !b.st.scrolls() && !b.is_repl() { self.mm_raw(b).0 + pb } else { 0.0 };
                Some(self.resized(b, e, x, pb, Some(cs.pw)))
            }
            s => self.is_of(b, s, cs, pb, m),
        };
        if let Some(x) = least {
            w = w.max(x)
        }
        w.max(pb)
    }
    /// Width obtained from the height through the ratio.
    pub fn ratio_is(&self, b: &Bx, h: f32, r: f32, bb: bool, bo: &[f32; 4], pa: &[f32; 4]) -> f32 {
        let a = Ax::of(&b.st);
        let r = if b.st.wm.vertical() { 1.0 / r } else { r };
        if bb {
            return by_ratio(h * r);
        }
        let ib = sum(bo, a.is, a.ie) + sum(pa, a.is, a.ie);
        let hb = sum(bo, a.bs, a.be) + sum(pa, a.bs, a.be);
        by_ratio((h - hb).max(0.0) * r) + ib
    }
    pub fn ratio_bs(&self, b: &Bx, w: f32, r: f32, bb: bool, bo: &[f32; 4], pa: &[f32; 4]) -> f32 {
        let a = Ax::of(&b.st);
        let r = if b.st.wm.vertical() { 1.0 / r } else { r };
        if bb {
            return by_ratio(w / r);
        }
        let ib = sum(bo, a.is, a.ie) + sum(pa, a.is, a.ie);
        let hb = sum(bo, a.bs, a.be) + sum(pa, a.bs, a.be);
        by_ratio((w - ib).max(0.0) / r) + hb
    }
    /// Height (border box) known before layout, without the min and max bounds.
    pub fn bs_of(&self, b: &Bx, s: &Size, cs: &Cs, content: Option<f32>) -> Option<f32> {
        let a = Ax::of(&b.st);
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let pb = sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be);
        let box_ = |v: f32| if b.st.border_box { v.max(pb) } else { v.max(0.0) + pb };
        match s {
            Size::Len(l) => {
                if l.has_pct() {
                    return cs.ph.map(|p| box_(l.get(p)));
                }
                Some(box_(l.get(0.0)))
            }
            Size::Stretch => cs.ah.map(|h| {
                let m = self.margin(&b.st, cs.mp);
                (h - sum(&m, a.bs, a.be)).max(pb)
            }),
            Size::Min | Size::Max | Size::Fit | Size::Content => content,
            Size::FitLen(l) => match (l.opt(cs.ph), content) {
                (Some(l), Some(c)) => Some(box_(l).min(c)),
                (_, c) => c,
            },
            Size::CalcSize(k, e) => {
                let base = match &**k {
                    Size::Auto => content,
                    k => self.bs_of(b, k, cs, content),
                }?;
                let base = if b.st.border_box { base } else { base - pb };
                Some(box_(calc_size(e, base, cs.ph)))
            }
            _ => None,
        }
    }
    pub fn clamp_bs(&self, b: &Bx, mut h: f32, cs: &Cs, content: Option<f32>) -> f32 {
        let v = b.st.wm.vertical();
        // The maximum height of a cell does not reduce it
        if let Some(x) = self.bs_of(b, sz_max(&b.st, !v), cs, content).filter(|_| b.st.display != Disp::Cell) {
            h = h.min(x)
        }
        // Without a reference height, the percentages of a calculation are worth zero; its lengths stay
        let least = match sz_min(&b.st, !v) {
            s @ Size::Len(LP::Calc(_)) if cs.ph.is_none() => self.bs_of(b, s, &Cs { ph: Some(0.0), ..cs.clone() }, content),
            s => self.bs_of(b, s, cs, content),
        };
        if let Some(x) = least {
            h = h.max(x)
        }
        h
    }
    /// Definite height: imposed or written.
    pub fn bsize_def(&self, b: &Bx, cs: &Cs) -> Option<f32> {
        if let Some(h) = cs.fh {
            return cs.fdef.then_some(h);
        }
        let v = b.st.wm.vertical();
        let h = self.bs_of(b, sz(&b.st, !v), cs, None).or_else(|| if cs.hstretch && sz(&b.st, !v).is_auto() { self.bs_of(b, &Size::Stretch, cs, None) } else { None })?;
        Some(self.clamp_bs(b, h, cs, None))
    }
    /// Final height from that of the content.
    pub fn bsize(&self, b: &Bx, cs: &Cs, w: f32, content: f32) -> f32 {
        if let Some(h) = cs.fh {
            return h;
        }
        let v = b.st.wm.vertical();
        let s = sz(&b.st, !v);
        // Contained size: the content does not count
        let content = if b.st.contain & 1 != 0 && b.st.display.is_flex() {
            let a = Ax::of(&b.st);
            sum(&self.border(b), a.bs, a.be) + sum(&self.padding(b, cs.mp), a.bs, a.be) + (if v { b.st.ci_size.0 } else { b.st.ci_size.1 }).flatten().unwrap_or(0.0)
        } else {
            content
        };
        let content = match (if v { b.st.ci_size.0 } else { b.st.ci_size.1 }).flatten() {
            Some(x) if b.st.contain & 1 != 0 && (b.st.display.is_grid() || is_fieldset(b)) => {
                let a = Ax::of(&b.st);
                x + sum(&self.border(b), a.bs, a.be) + sum(&self.padding(b, cs.mp), a.bs, a.be)
            }
            _ => content,
        };
        let c = Some(content);
        let mut h = match (s, self.ratio(b)) {
            // The automatic height comes from the width, then goes through calc-size()
            (Size::CalcSize(k, e), Some((r, bb))) if k.is_auto() => {
                let (a, bo, pa) = (Ax::of(&b.st), self.border(b), self.padding(b, cs.mp));
                let x = self.ratio_bs(b, w, r, bb, &bo, &pa);
                let x = if matches!(sz_min(&b.st, !v), Size::Auto) && !b.st.scrolls() && !b.is_repl() { x.max(content) } else { x };
                Some(self.resized(b, e, x, sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be), cs.ph))
            }
            (Size::Min | Size::Max | Size::Fit | Size::Content, Some(_)) if !b.is_repl() => None,
            _ => self.bs_of(b, s, cs, c),
        };
        if h.is_none() && cs.hstretch && s.is_auto() {
            h = self.bs_of(b, &Size::Stretch, cs, None)
        }
        if b.st.display == Disp::Cell {
            h = h.map(|h| h.max(content))
        }
        let mut c = c;
        let h = h.unwrap_or_else(|| {
            if let Some((r, bb)) = self.ratio(b) {
                let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
                let x = self.ratio_bs(b, w, r, bb, &bo, &pa);
                if !matches!(sz_min(&b.st, !v), Size::CalcSize(..)) {
                    c = Some(x)
                }
                // A percentage height without a reference is not `auto`: the content does not enlarge the box
                let free = matches!(sz_min(&b.st, !v), Size::Auto) && !matches!(s, Size::Len(l) if l.has_pct());
                return if free && !b.st.scrolls() && !b.is_repl() { x.max(content) } else { x };
            }
            content
        });
        self.clamp_bs(b, h, cs, c)
    }
    /// Quirks mode: html and body fill the window.
    pub fn quirk_fill(&self, b: &Bx, cs: &Cs) -> Option<f32> {
        let st = &b.st;
        let (v, a) = (st.wm.vertical(), Ax::of(st));
        if !self.quirks || cs.fh.is_some() || !sz(st, !v).is_auto() || st.is_abs() || st.float != FloatK::None || st.inline_block() {
            return None;
        }
        let n = b.node?;
        let root = self.c.dom.root()?;
        let is_body = self.c.dom.is_html(n, "body") && self.c.dom.parent(n) == Some(root);
        if !is_body && !(self.c.dom.is_html(n, "html") && root == n) {
            return None;
        }
        let ma = self.margin(st, cs.mp);
        let mut fill = if v { self.vw } else { self.vh } - sum(&ma, a.bs, a.be);
        if let Some(r) = self.c.styles[root].clone().filter(|_| is_body) {
            let rm = self.margin(&r, cs.mp);
            // A height given to html replaces the window's
            if let Size::Len(l) = sz(&r, !v) {
                if !l.has_pct() {
                    let l = l.get(0.0);
                    return Some(if r.border_box { l - r.border[a.bs].width() - r.border[a.be].width() - r.padding[a.bs].get(cs.mp) - r.padding[a.be].get(cs.mp) } else { l } - sum(&ma, a.bs, a.be));
                }
            }
            fill -= sum(&rm, a.bs, a.be) + r.border[a.bs].width() + r.border[a.be].width() + r.padding[a.bs].get(cs.mp) + r.padding[a.be].get(cs.mp)
        }
        Some(fill)
    }
    /// Size of a replaced element (border box, logical direction).
    pub fn repl_size(&self, b: &Bx, cs: &Cs) -> (f32, f32) {
        let K::Repl(r) = &b.k else { return (0.0, 0.0) };
        let st = &b.st;
        let v = st.wm.vertical();
        let a = Ax::of(st);
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let (pi, pbk) = (sum(&bo, a.is, a.ie) + sum(&pa, a.is, a.ie), sum(&bo, a.bs, a.be) + sum(&pa, a.bs, a.be));
        let ma = self.margin(st, cs.mp);
        let mi = sum(&ma, a.is, a.ie);
        let (mut nw, mut nh) = if v { (r.h, r.w) } else { (r.w, r.h) };
        if st.contain & 1 != 0 {
            let (cw, ch) = if v { (st.ci_size.1, st.ci_size.0) } else { (st.ci_size.0, st.ci_size.1) };
            nw = Some(cw.flatten().unwrap_or(0.0));
            nh = Some(ch.flatten().unwrap_or(0.0))
        }
        let ra = if st.contain & 1 != 0 && st.aspect.is_none() { None } else { self.ratio(b) };
        let ratio = ra.map(|r| if v { 1.0 / r.0 } else { r.0 });
        let bb = ra.is_some_and(|r| r.1);
        // Goes from one dimension to the other, as a border box
        let to_h = |w: f32| ratio.map(|r| if bb { near(w / r) } else { near((w - pi).max(0.0) / r) + pbk });
        let to_w = |h: f32| ratio.map(|r| if bb { near(h * r) } else { near((h - pbk).max(0.0) * r) + pi });
        let intr = |s: &Size| matches!(s, Size::Min | Size::Max | Size::Fit | Size::Content | Size::FitLen(_));
        let ws = sz(st, v);
        let hs = sz(st, !v);
        let w0 = cs.fw.or_else(|| if intr(ws) { None } else { self.is_of(b, ws, cs, pi, mi) });
        let h0 = cs.fh.or_else(|| if intr(hs) { None } else { self.bs_of(b, hs, cs, None) }).or_else(|| if cs.hstretch { self.bs_of(b, &Size::Stretch, cs, None) } else { None });
        // The sizes of an image are rounded to the nearest
        let near = |v: f32| (v * 64.0).round() / 64.0;
        let natw = nw.map(|w| near(w) + pi);
        let nath = nh.map(|h| near(h) + pbk);
        // A keyword follows the height given by the aspect ratio
        let tied = h0.and_then(to_w);
        let maxw = if intr(sz_max(st, v)) { tied.or(natw).unwrap_or(f32::MAX) } else { self.is_of(b, sz_max(st, v), cs, pi, mi).unwrap_or(f32::MAX) };
        let minw = if intr(sz_min(st, v)) { tied.or(natw).unwrap_or(0.0) } else { self.is_of(b, sz_min(st, v), cs, pi, mi).unwrap_or(0.0) }.max(pi);
        let own = nh.map(|h| h + pbk);
        let maxh = self.bs_of(b, sz_max(st, !v), cs, own).unwrap_or(f32::MAX);
        let minh = self.bs_of(b, sz_min(st, !v), cs, own).unwrap_or(0.0).max(pbk);
        let cw = |w: f32| w.min(maxw).max(minw);
        let ch = |h: f32| h.min(maxh).max(minh);
        let (w, h) = match (w0, h0) {
            (Some(w), Some(h)) => (if cs.fw.is_some() { w } else { cw(w) }, if cs.fh.is_some() { h } else { ch(h) }),
            (Some(w), None) => {
                let w = if cs.fw.is_some() { w } else { cw(w) };
                (w, ch(to_h(w).or(nath).unwrap_or(150.0 + pbk)))
            }
            (None, Some(h)) => {
                let h = if cs.fh.is_some() { h } else { ch(h) };
                (cw(to_w(h).or(natw).unwrap_or(300.0 + pi)), h)
            }
            (None, None) => {
                let (w, h) = match (natw, nath, ratio) {
                    (Some(w), Some(h), _) if st.aspect.is_none_or(|a| a.0) || ratio.is_none() => (w, h),
                    (Some(w), _, Some(_)) => (w, to_h(w).unwrap()),
                    (None, Some(h), Some(_)) => (to_w(h).unwrap(), h),
                    (None, None, Some(_)) => {
                        // Ratio alone: takes the available width
                        let w = if cs.shrink || st.inline_block() || st.display == Disp::Inline && false { (cs.aw - mi).max(pi) } else { (cs.aw - mi).max(pi) };
                        let w = if w.is_finite() && w < 1e7 { w } else { 300.0 + pi };
                        (w, to_h(w).unwrap())
                    }
                    (w, h, _) => (w.unwrap_or(300.0 + pi), h.unwrap_or(150.0 + pbk)),
                };
                if ratio.is_some() && !bb {
                    // Table of the min/max constraints of CSS 2
                    let (iw, ih) = (w - pi, h - pbk);
                    let (xw, xh, mw, mh) = ((maxw - pi).max(minw - pi), (maxh - pbk).max(minh - pbk), minw - pi, minh - pbk);
                    let (rw, rh) = fit_repl(iw, ih, mw, xw, mh, xh);
                    (rw + pi, rh + pbk)
                } else {
                    let w2 = cw(w);
                    let h2 = if w2 != w && ratio.is_some() { to_h(w2).unwrap() } else { h };
                    let h3 = ch(h2);
                    (if h3 != h2 && ratio.is_some() { cw(to_w(h3).unwrap()) } else { w2 }, h3)
                }
            }
        };
        (q(w), q(h))
    }

    // ------------------------------------------------------------ intrinsic sizes
    /// min-content and max-content widths of the content (without border or padding).
    pub fn mm(&self, b: &Bx) -> (f32, f32) {
        let st = &b.st;
        if (b.ctl.is_none() || b.ctl.as_ref().is_some_and(|c| !matches!(c.0, Ctl::Select | Ctl::List))) && st.contain & (1 | 8) != 0 {
            if let Some(Some(w)) = if st.wm.vertical() { st.ci_size.1 } else { st.ci_size.0 } {
                return (w, w);
            }
            // Grid and columns keep their tracks, as without children
            return if st.display.is_grid() || multicol(st) { self.mm_calc(&hollowed(&self.rc(b))) } else { (0.0, 0.0) };
        }
        self.mm_raw(b)
    }
    fn mm_raw(&self, b: &Bx) -> (f32, f32) {
        let ph = self.mm_ph.get();
        if ph.is_some() && self.tall(b, true) {
            // Depends on the parent's height: nothing to keep
            let r = self.mm_calc(b);
            self.mm_ph.set(ph);
            return (r.0.max(0.0), r.1.max(r.0).max(0.0));
        }
        if let Some(r) = self.mmc.borrow().get(&b.id) {
            return *r;
        }
        self.mm_ph.set(None);
        let r = self.mm_calc(b);
        self.mm_ph.set(ph);
        let r = (r.0.max(0.0), r.1.max(r.0).max(0.0));
        self.mmc.borrow_mut().insert(b.id, r);
        self.strange(b.id);
        r
    }
    /// Intrinsic sizes of the content when the height of this box (content) is known or not.
    pub fn mm_in(&self, b: &Bx, h: Option<f32>) -> (f32, f32) {
        let old = self.mm_ph.replace(h);
        let r = self.mm(b);
        self.mm_ph.set(old);
        r
    }
    /// Does it contain an element with an aspect ratio whose height is a share of its own?
    pub fn tall(&self, b: &Bx, top: bool) -> bool {
        let v = b.st.wm.vertical();
        let pct = |s: &Size| matches!(s, Size::Len(l) if l.has_pct());
        if b.is_repl() || b.st.aspect.is_some() && !top {
            return pct(sz(&b.st, !v)) || pct(sz_max(&b.st, !v)) || pct(sz_min(&b.st, !v));
        }
        // Wrapped flex columns: their number depends on the height
        if b.st.display.is_flex() && b.st.fwrap != FlexWrap::No && pct(sz(&b.st, !v)) && matches!(b.st.fdir, FlexDir::Col | FlexDir::ColRev) {
            return true;
        }
        (top || pct(sz(&b.st, !v)) || b.anon || matches!(b.k, K::Inline)) && b.kids.iter().any(|k| !k.oof() && (k.st.wm.vertical() != v && !matches!(k.k, K::Text(_)) || self.tall(k, false)))
    }
    fn mm_calc(&self, b: &Bx) -> (f32, f32) {
        let st = &b.st;
        if let K::Repl(_) = &b.k {
            let cs = Cs { ph: self.mm_ph.get(), ..Cs::new(0.0, None) };
            let mut x = (*b.st).clone();
            // A width percentage does not count here
            let v = st.wm.vertical();
            let s = if v { &mut x.height } else { &mut x.width };
            if matches!(s, Size::Len(l) if l.has_pct()) {
                *s = Size::Auto
            }
            let s = if v { &mut x.max_h } else { &mut x.max_w };
            if matches!(s, Size::Len(l) if l.has_pct()) {
                *s = Size::None
            }
            let mut c = clone_repl(b);
            c.st = Rc::new(x);
            let a = Ax::of(st);
            let (bo, pa) = (self.border(b), self.padding(b, 0.0));
            let ratio_only = matches!(&b.k, K::Repl(r) if r.w.is_none() && r.h.is_none() && (r.ratio.is_some() || st.aspect.is_some()));
            let w = self.repl_size(&c, &cs).0 - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie);
            // Negative margins do not give it any width
            let ma = self.margin(st, 0.0);
            if ratio_only && (w == 0.0 || (w + sum(&ma, a.is, a.ie)).abs() < 0.02 && sz(st, v).is_auto()) {
                // Without a width of its own, it brings nothing; a share of the parent is worth 300 px
                return (0.0, if matches!(sz(st, v), Size::Len(l) if l.has_pct()) { 300.0 } else { 0.0 });
            }
            return (w, w);
        }
        if let Some((k, w, _)) = b.ctl {
            match k {
                Ctl::Text | Ctl::Area | Ctl::File | Ctl::Select => {
                    let min = if matches!(sz(st, st.wm.vertical()), Size::Len(l) if l.has_pct()) { 0.0 } else { w };
                    return (min, w);
                }
                Ctl::Check | Ctl::Radio => return (w, w),
                Ctl::Range => {
                    let min = if matches!(sz(st, st.wm.vertical()), Size::Len(l) if l.has_pct()) { 0.0 } else { w };
                    return (min, w);
                }
                _ => {}
            }
        }
        if matches!(st.display, Disp::Math | Disp::BlockMath) {
            return self.mm_math(b);
        }
        if st.display.is_flex() {
            return self.mm_flex(b);
        }
        if st.display.is_grid() {
            return self.mm_grid(b);
        }
        if matches!(st.display, Disp::Table | Disp::InlineTable) {
            self.mm_ph.set(None)
        }
        if matches!(st.display, Disp::Table | Disp::InlineTable) {
            return self.mm_table(b);
        }
        let spans = multicol(st) && !b.has_lines() && b.kids.iter().any(|k| k.st.col_span || k.legend);
        let mut r = self.mm_flow2(b, spans);
        if multicol(st) {
            let gap = self.col_gap(st, 0.0);
            match (st.col_count, st.col_width) {
                (n, Some(w)) => {
                    let n = n.unwrap_or(1).max(1) as f32;
                    r = (r.0.min(w), (r.1.max(w) * n + gap * (n - 1.0)).max(w))
                }
                (Some(n), None) => {
                    let n = n as f32;
                    r = (r.0 * n + gap * (n - 1.0), r.1 * n + gap * (n - 1.0))
                }
                _ => {}
            }
            if spans {
                for k in b.kids.iter().filter(|k| (k.st.col_span || k.legend) && !k.oof()) {
                    let c = self.mm_outer(k, &b.st);
                    r = (r.0.max(c.0), r.1.max(c.1))
                }
            }
        }
        r
    }
    pub fn mm_flow(&self, b: &Bx) -> (f32, f32) {
        self.mm_flow2(b, false)
    }
    /// `cols`: without the elements that span all the columns.
    fn mm_flow2(&self, b: &Bx, cols: bool) -> (f32, f32) {
        if b.has_lines() {
            return self.mm_inline(b);
        }
        let mut r = (0f32, 0f32);
        // Widths of the consecutive floats, on the left and right
        let (mut fl, mut fr) = (0f32, 0f32);
        for k in &b.kids {
            if k.oof() || (k.st.col_span || k.legend) && cols {
                continue;
            }
            let c = self.mm_outer(k, &b.st);
            r.0 = r.0.max(c.0);
            if k.floating() {
                let cl = self.clear_bits(k.st.clear, &b.st);
                if cl & 1 != 0 {
                    r.1 = r.1.max(fl + fr);
                    fl = 0.0
                }
                if cl & 2 != 0 {
                    r.1 = r.1.max(fl + fr);
                    fr = 0.0
                }
                if self.float_left(k.st.float, &b.st) { fl += c.1 } else { fr += c.1 }
                continue;
            }
            let cl = self.clear_bits(k.st.clear, &b.st);
            if cl != 0 {
                r.1 = r.1.max(fl + fr);
                if cl & 1 != 0 {
                    fl = 0.0
                }
                if cl & 2 != 0 {
                    fr = 0.0
                }
            }
            if bfc_root(k) {
                r.1 = r.1.max(fl + fr + c.1);
                fl = 0.0;
                fr = 0.0
            } else {
                r.1 = r.1.max(c.1).max(fl + fr)
            }
        }
        r.1 = r.1.max(fl + fr);
        r
    }
    /// Contribution of a child: border box and margins, in the parent's direction.
    pub fn mm_outer(&self, k: &Bx, p: &Style) -> (f32, f32) {
        let r = self.mm_signed(k, p);
        (r.0.max(0.0), r.1.max(0.0))
    }
    /// With the negative margins.
    pub fn mm_signed(&self, k: &Bx, p: &Style) -> (f32, f32) {
        let (a, z) = self.mm_border(k, p);
        let ma = self.margin(&k.st, 0.0);
        let x = Ax::of(p);
        let m = sum(&ma, x.is, x.ie);
        (a + m, z + m)
    }
    pub fn mm_border(&self, k: &Bx, p: &Style) -> (f32, f32) {
        let st = &k.st;
        let pv = p.wm.vertical();
        let (bo, pa) = (self.border(k), self.padding(k, 0.0));
        let x = Ax::of(p);
        let pb = sum(&bo, x.is, x.ie) + sum(&pa, x.is, x.ie);
        let size = |s: &Size| match s {
            Size::Len(l) if !l.has_pct() => Some(if st.border_box { l.get(0.0).max(pb) } else { l.get(0.0).max(0.0) + pb }),
            _ => None,
        };
        let (s, mn, mx) = (sz(st, pv), sz_min(st, pv), sz_max(st, pv));
        let ortho = st.wm.vertical() != pv;
        // Height of the child's content, for the percentages of its own children
        let up = Cs { ph: self.mm_ph.get(), ..Cs::new(0.0, None) };
        let kh = if k.is_repl() || k.anon || matches!(k.k, K::Inline) { up.ph } else if ortho { None } else { self.known_h(k, &up) };
        let mut r = match size(s) {
            Some(v) => (v, v),
            None => {
                if ortho {
                    // Block size of the child: it must be laid out
                    let av = self.mm_ph.get().unwrap_or(if pv { self.vw } else { self.vh });
                    // The parent block has no width yet: its percentages are worth zero
                    let cs = Cs { shrink: true, mp: 0.0, ..Cs::new(av, None) };
                    let f = self.layout_new(k, &cs);
                    let v = if pv { f.h } else { f.w };
                    (v, v)
                } else {
                    let mut via = None;
                    if let Some((r, bb)) = self.ratio(k) {
                        if !k.is_repl() {
                            if let Some(h) = self.bsize_def(k, &up) {
                                let w = self.ratio_is(k, h, r, bb, &bo, &pa);
                                let lo = if matches!(mn, Size::Auto) && !st.scrolls() { self.mm_in(k, kh).0 + pb } else { 0.0 };
                                via = Some((w.max(lo), w.max(lo)))
                            }
                        }
                    }
                    let c = up.ph.and_then(|_| self.grid_lim(k, &up, pb, 0.0, false)).unwrap_or_else(|| self.mm_in(k, kh));
                    let mut c = via.unwrap_or((c.0 + pb, c.1 + pb));
                    if let (None, Some((r, bb)), false) = (via, self.ratio(k), k.is_repl()) {
                        // Written min and max heights, transferred to the width
                        let tied = |s: &Size| matches!(s, Size::Len(_)).then(|| self.bs_of(k, s, &up, None)).flatten().map(|h| self.ratio_is(k, h, r, bb, &bo, &pa));
                        if let Some(w) = tied(sz_max(st, !pv)) {
                            c = (c.0.min(w), c.1.min(w))
                        }
                        if let Some(w) = tied(sz_min(st, !pv)) {
                            c = (c.0.max(w), c.1.max(w))
                        }
                    }
                    let k0 = k;
                    match s {
                        Size::Min => (c.0, c.0),
                        Size::Max | Size::Content => (c.1, c.1),
                        Size::CalcSize(k, e) => {
                            let c = match &**k {
                                Size::Min => (c.0, c.0),
                                Size::Max | Size::Content => (c.1, c.1),
                                k => size(k).map_or(c, |v| (v, v)),
                            };
                            (self.resized(k0, e, c.0, pb, None), self.resized(k0, e, c.1, pb, None))
                        }
                        Size::Len(l) if l.has_pct() && (k.is_repl() || matches!(k.ctl, Some((Ctl::Text | Ctl::Area | Ctl::File | Ctl::Select, ..)))) => (pb, c.1),
                        _ => c,
                    }
                }
            }
        };
        if k.is_repl() && matches!(mx, Size::Len(l) if l.has_pct()) {
            r.0 = pb
        }
        let lim = |s: &Size| match s {
            Size::CalcSize(z, e) if !ortho => {
                let x = match &**z {
                    Size::Auto if self.ratio(k).is_some() && !st.scrolls() => self.mm_in(k, kh).0 + pb,
                    Size::Auto => 0.0,
                    Size::Min => self.mm_in(k, kh).0 + pb,
                    Size::Len(_) => size(z)?,
                    _ => self.mm_in(k, kh).1 + pb,
                };
                Some(self.resized(k, e, x, pb, None))
            }
            Size::Min | Size::Max | Size::Content if k.only_ratio() => None,
            Size::Min | Size::Max | Size::Content if !ortho => {
                if let Some((r, bb)) = self.ratio(k).filter(|_| !k.is_repl()) {
                    if let Some(h) = self.bsize_def(k, &up) {
                        return Some(self.ratio_is(k, h, r, bb, &bo, &pa));
                    }
                }
                let c = self.mm_in(k, kh);
                Some(if matches!(s, Size::Min) { c.0 } else { c.1 } + pb)
            }
            s => size(s),
        };
        if let Some(v) = lim(mx) {
            r = (r.0.min(v), r.1.min(v))
        }
        // A percentage minimum is measured on a zero width
        let least = match mn {
            Size::Len(l) if l.has_pct() => size(&Size::Len(LP::Px(l.get(0.0).max(0.0)))),
            s => lim(s),
        };
        if let Some(v) = least {
            r = (r.0.max(v), r.1.max(v))
        } else if matches!(mn, Size::Fit) && !ortho {
            let c = self.mm_in(k, kh);
            r = (r.0.max(c.0 + pb), r.1.max(c.1 + pb))
        }
        if matches!(st.display, Disp::Table | Disp::InlineTable) && !ortho {
            let c = self.mm_in(k, kh);
            r = (r.0.max(c.0 + pb), r.1.max(c.0 + pb))
        }
        r
    }
    pub fn float_left(&self, f: FloatK, p: &Style) -> bool {
        let rtl = p.rtl();
        match f {
            FloatK::Left => true,
            FloatK::Right => false,
            FloatK::InlineEnd => rtl,
            _ => !rtl,
        }
    }
    pub fn clear_bits(&self, c: ClearK, p: &Style) -> u8 {
        match c {
            ClearK::None => 0,
            ClearK::Left => 1,
            ClearK::Right => 2,
            ClearK::Both => 3,
            ClearK::InlineStart => if p.rtl() { 2 } else { 1 },
            ClearK::InlineEnd => if p.rtl() { 1 } else { 2 },
        }
    }

    // ------------------------------------------------------------ collapsed margins
    fn no_edge(&self, b: &Bx, mp: f32, i: usize) -> bool {
        b.st.border[i].width() == 0.0 && b.st.padding[i].get(mp) <= 0.0
    }
    /// In quirks mode, body and cells ignore the default margins of their first and last children.
    fn quirky(&self, b: &Bx) -> bool {
        self.quirks && (b.st.display == Disp::Cell || b.node.is_some_and(|n| self.c.dom.is_html(n, "body")))
    }
    /// An empty editable element keeps the room of a line.
    pub fn typed(&self, b: &Bx) -> bool {
        let dom = self.c.dom;
        let on = |n: crate::dom::NodeId| dom.attr(n, "contenteditable").is_some_and(|v| !v.eq_ignore_ascii_case("false") && !v.eq_ignore_ascii_case("inherit"));
        b.kids.iter().all(|k| k.oof() || k.floating()) && b.node.is_some_and(|n| on(n) && !dom.parent_elem(n).is_some_and(on))
    }
    /// Top margin of a block collapsed with its first children; true if the whole block is collapsed through.
    pub fn top_strut(&self, b: &Bx, cbw: f32, wm: Wm) -> (Strut, bool) {
        self.strut(b, cbw, wm, &mut Adj::default())
    }
    /// First child to clear from a float in the run of margins opened by this block.
    fn chain_clear(&self, b: &Bx, wm: Wm) -> u8 {
        if bfc_root(b) || b.st.wm != wm || b.has_lines() {
            return 0;
        }
        for k in b.kids.iter().filter(|k| !k.oof() && !k.floating()) {
            let c = self.clear_bits(k.st.clear, &b.st);
            let c = if c != 0 { c } else { self.chain_clear(k, wm) };
            if c != 0 {
                return c;
            }
            if !hollow(k) && !k.kids.is_empty() && !k.has_lines() || bfc_root(k) {
                break;
            }
        }
        0
    }
    /// Does a box that avoids floats fit beside those of the run?
    fn beside(&self, k: &Bx, p: &Bx, w: f32, wm: Wm, adj: &Adj) -> bool {
        let a = Ax::of(&p.st);
        let used: f32 = adj.fl.iter().map(|(f, cw)| {
            let m = self.margin(&f.st, *cw);
            let c = Cs { shrink: true, ..self.child_cs(&p.st, &f.st, *cw, None, None) };
            (self.layout_new(f, &c).is(wm) + m[a.is] + m[a.ie]).max(0.0)
        }).sum();
        if used <= 0.0 {
            return true;
        }
        let free = w - used;
        let m = self.margin(&k.st, w);
        let auto = matches!(sz(&k.st, wm.vertical()), Size::Auto | Size::Stretch) && !k.is_repl() && k.st.display != Disp::Table;
        if auto { free > 0.0 } else { self.isize(k, &Cs { shrink: true, ..Cs::new(free.max(0.0), None) }) + m[a.is].max(0.0) + m[a.ie].min(0.0) <= free + 0.02 }
    }
    fn strut(&self, b: &Bx, cbw: f32, wm: Wm, adj: &mut Adj) -> (Strut, bool) {
        let a = Ax::new(wm, Dir::Ltr);
        let mut s = Strut::default();
        let m = |i: usize| if let Size::Len(l) = &b.st.margin[i] { l.get(cbw) } else { 0.0 };
        s.put(m(a.bs), b.st.quirky[a.bs]);
        if bfc_root(b) || b.st.wm != wm {
            return (s, false);
        }
        let fresh = adj.bits == 0 && adj.fl.is_empty();
        if fresh && let Some(r) = self.tmc.borrow().get(&b.id).and_then(|v| v.iter().find(|x| x.0 == cbw.to_bits())) {
            return r.1;
        }
        let r = self.top_strut2(b, cbw, wm, s, m(a.be), adj);
        // The result only holds without a float before, or a float to pass on
        if !fresh || adj.bits != 0 {
            return r;
        }
        self.tmc.borrow_mut().entry(b.id).or_default().push((cbw.to_bits(), r));
        self.strange(b.id);
        r
    }
    fn top_strut2(&self, b: &Bx, cbw: f32, wm: Wm, mut s: Strut, mb: f32, adj: &mut Adj) -> (Strut, bool) {
        let a = Ax::new(wm, Dir::Ltr);
        if !self.no_edge(b, cbw, a.bs) {
            return (s, false);
        }
        let mut through = true;
        if b.has_lines() {
            through = self.ifc(b).empty()
        } else {
            let cs = Cs::new(cbw, None);
            let bo = self.border(b);
            let pa = self.padding(b, cbw);
            let w = self.isize(b, &cs) - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie);
            for k in &b.kids {
                if k.floating() {
                    adj.bits |= if self.float_left(k.st.float, &b.st) { 1 } else { 2 };
                    adj.fl.push((k.clone(), w));
                    continue;
                }
                if k.oof() {
                    continue;
                }
                // Cleared from a float: its margin does not go up into the parent's
                if self.clear_bits(k.st.clear, &b.st) & adj.bits != 0 {
                    through = false;
                    break;
                }
                if bfc_root(k) && !adj.fl.is_empty() && !self.beside(k, b, w, wm, adj) {
                    through = false;
                    break;
                }
                let (mut t, mut th) = self.strut(k, w, wm, adj);
                // `stretch` in a written height: the box is not empty
                let v = !wm.vertical();
                if th && [sz(&k.st, v), sz_min(&k.st, v)].iter().any(|s| matches!(s, Size::Stretch)) && matches!(sz(&b.st, v), Size::Len(l) if !l.has_pct() && l.get(0.0) > 0.0) {
                    th = false;
                    t = Strut::default();
                    t.put(if let Size::Len(l) = &k.st.margin[a.bs] { l.get(w) } else { 0.0 }, k.st.quirky[a.bs])
                }
                if self.quirky(b) {
                    t.q = 0.0
                }
                s.join(t);
                if !th {
                    through = false;
                    break;
                }
            }
        }
        if through && (b.marker.is_some() && !b.has_lines() || self.typed(b)) {
            through = false
        }
        if through {
            let v = wm.vertical();
            let z = |s: &Size| match s {
                Size::Len(l) => l.has_pct() || l.get(0.0) == 0.0,
                _ => true,
            };
            let zm = |s: &Size| match s {
                Size::Len(l) => l.has_pct() || l.get(0.0) == 0.0,
                _ => true,
            };
            through = self.no_edge(b, cbw, a.be) && z(sz(&b.st, !v)) && zm(sz_min(&b.st, !v)) && b.st.aspect.is_none() && !(b.st.contain & 1 != 0 && (if v { b.st.ci_size.0 } else { b.st.ci_size.1 }).flatten().is_some_and(|h| h > 0.0))
        }
        if through {
            s.put(mb, b.st.quirky[a.be])
        }
        (s, through)
    }

    // ------------------------------------------------------------ general entry
    /// Constraints for a child whose writing mode can differ.
    pub fn child_cs(&self, p: &Style, k: &Style, w: f32, h: Option<f32>, avail_h: Option<f32>) -> Cs {
        if p.wm.vertical() == k.wm.vertical() {
            return Cs { aw: w, ah: avail_h.or(h), pw: w, ph: h, mp: w, ..Cs::new(w, h) };
        }
        let vp = if p.wm.vertical() { self.vw } else { self.vh };
        let aw = h.unwrap_or_else(|| {
            // Unknown height: the window, limited by the parent's fixed bounds
            let v = p.wm.vertical();
            let a = Ax::of(p);
            let g = |s: &Size| match s {
                Size::Len(l) if !l.has_pct() => Some(if p.border_box { (l.get(0.0) - p.border[a.bs].width() - p.border[a.be].width() - p.padding[a.bs].get(w) - p.padding[a.be].get(w)).max(0.0) } else { l.get(0.0) }),
                _ => None,
            };
            let mut z = g(sz(p, !v)).unwrap_or(f32::MAX);
            if let Some(m) = g(sz_max(p, !v)) {
                z = z.min(m)
            }
            if let Some(m) = g(sz_min(p, !v)) {
                z = z.max(m)
            }
            z.min(vp)
        });
        Cs { aw, ah: Some(w), pw: h.unwrap_or(vp), ph: Some(w), mp: w, shrink: true, ..Cs::new(aw, Some(w)) }
    }
    /// Nothing in this box looks at the height it is offered: at equal width and height, it gives the same drawing.
    fn calm(&self, b: &Bx) -> bool {
        if let Some(r) = self.calm.borrow().get(&b.id) {
            return *r;
        }
        let st = &b.st;
        let px = |s: &Size| match s {
            Size::Len(l) => matches!(l, LP::Px(_)),
            s => !matches!(s, Size::Stretch | Size::FitLen(_) | Size::CalcSize(..)),
        };
        let own = match &b.k {
            K::Text(_) | K::Br | K::Sym(_) => true,
            _ => {
                use Disp::*;
                matches!(st.display, Block | Inline | InlineBlock | ListItem | Flex | InlineFlex | Grid | InlineGrid | FlowRoot | Table | InlineTable | RowGroup | HeaderGroup | FooterGroup | Row | Cell | Caption | Column | ColumnGroup)
                    && b.ctl.is_none()
                    && !st.wm.vertical()
                    && px(&st.height)
                    && px(&st.min_h)
                    && px(&st.max_h)
                    && st.aspect.is_none()
                    && st.contain & 1 == 0
                    && st.line_clamp.is_none()
                    && st.gap.0.as_ref().is_none_or(|g| matches!(g, LP::Px(_)))
                    && (!matches!(st.pos, Pos::Relative | Pos::Sticky) || [0, 2].iter().all(|i| px(&st.inset[*i])))
                    && !multicol(st)
                    && !is_fieldset(b)
            }
        };
        let col = st.display.is_flex() && matches!(st.fdir, FlexDir::Col | FlexDir::ColRev);
        let item = st.display.is_flex() || st.display.is_grid();
        let r = own && b.kids.iter().chain(&b.marker).all(|k| self.calm(k) && !(item && k.is_repl()) && (!col || px(&k.st.basis)));
        self.calm.borrow_mut().insert(b.id, r);
        self.strange(b.id);
        r
    }
    /// A drawing already made that also suits this request: same width, and the imposed height is the one it took by itself.
    fn settled(&self, b: &Bx, cs: &Cs, key: &BKey) -> Option<Rc<Frag>> {
        const FREE: u32 = 0b111;
        // The parts of a table align on each other
        if cs.frag.is_some() || cs.hstretch || self.quirks || b.st.display.table_part() || matches!(b.st.display, Disp::Table | Disp::InlineTable) {
            return None;
        }
        let cache = self.cache.borrow();
        let l = cache.get(&b.id)?;
        if !self.calm(b) {
            return None;
        }
        let near = |k: &BKey, f: &Frag| {
            k[7] & !FREE == key[7] & !FREE && k[4] == key[4] && k[8..] == key[8..] && (k[6] == key[6] || k[6] == 0x7fc0_1234 && !b.st.display.is_grid() && cs.fh == Some(f.h))
        };
        if !l.iter().any(|x| near(&x.0, &x.1)) {
            return None;
        }
        drop(cache);
        let w = self.isize(b, cs);
        let mut cache = self.cache.borrow_mut();
        let l = cache.get_mut(&b.id)?;
        let f = l.iter().find(|x| near(&x.0, &x.1) && x.1.w == w)?.1.clone();
        l.push((*key, reuse(&f)));
        Some(reuse(&f))
    }
    /// Lays out a box that opens its own context.
    pub fn layout_new(&self, b: &Bx, cs: &Cs) -> Rc<Frag> {
        if cs.reach.is_some() || self.rt_part.get().is_some_and(|p| p.0 == b.id) {
            return Rc::new(self.layout(b, &Cs { root: true, ..*cs }, &mut Bfc::default(), 0.0, 0.0));
        }
        let o = |v: Option<f32>| v.map(|x| x.to_bits()).unwrap_or(0x7fc0_1234);
        let fr = cs.frag.unwrap_or((0.0, 0.0));
        let flags = cs.fdef as u32 | (cs.shrink as u32) << 1 | (cs.stretch as u32) << 2 | (cs.hstretch as u32) << 3 | (cs.frag.is_some() as u32) << 4 | (cs.trim.0 as u32) << 5 | (cs.trim.1 as u32) << 6 | (cs.tail as u32) << 7 | (cs.ctrim.0 as u32) << 8 | (cs.ctrim.1 as u32) << 9 | (cs.incell as u32) << 10 | ((self.loose.get() && cs.frag.is_some()) as u32) << 11 | ((self.probe.get() && cs.frag.is_none()) as u32) << 12;
        let key: BKey = [cs.aw.to_bits(), o(cs.ah), cs.pw.to_bits(), o(cs.ph), cs.mp.to_bits(), o(cs.fw), o(cs.fh), flags, fr.0.to_bits(), if cs.frag.is_none() { 0 } else if fr.0 < 0.0 { fr.1.to_bits() } else { fr.1.rem_euclid(fr.0.max(1.0)).to_bits() ^ if fr.1 > 0.01 { 1 << 31 } else { 0 } }, self.grid_sub.borrow().get(&b.id).map(|s| s.ver).unwrap_or(0), if b.st.display == Disp::Cell { o(self.cell_asc.get()) } else { 0 }];
        if let Some(f) = self.cache.borrow().get(&b.id).and_then(|l| l.iter().find(|x| x.0 == key)) {
            return reuse(&f.1);
        }
        if let Some(f) = self.settled(b, cs, &key) {
            return f;
        }
        let mut bfc = Bfc::default();
        let clamp = self.clamp.replace(None);
        let mut f = Rc::new(self.layout(b, &Cs { root: true, ..*cs }, &mut bfc, 0.0, 0.0));
        self.clamp.set(clamp);
        let mut c = self.cache.borrow_mut();
        let l = c.entry(b.id).or_insert_with(|| Vec::with_capacity(1));
        // Two different places often give the same drawing: only one is kept
        if cs.frag.is_none() {
            for (k, o) in l.iter().rev().take(4) {
                if k[7] & 16 == 0 && twin(&mut f, o) {
                    f = o.clone();
                    break;
                }
            }
        }
        l.push((key, reuse(&f)));
        drop(c);
        if cs.frag.is_some() {
            self.cut.borrow_mut().push(b.id)
        }
        self.strange(b.id);
        f
    }
    /// Lays out a box. (bx, by): corner of its border box in the block formatting context.
    pub fn layout(&self, b: &Bx, cs: &Cs, bfc: &mut Bfc, bx: f32, by: f32) -> Frag {
        let st = &b.st;
        if let K::Repl(_) = &b.k {
            let (w, h) = self.repl_size(b, cs);
            return self.make(b, FK::Repl, w, h, Asm::new(st), cs, Option::None);
        }
        if st.box_deco_clone && cs.frag.is_some() && let Some(f) = self.cloned(b, cs, bfc, bx, by) {
            return f;
        }
        // Contained size: measured as without children, then filled
        if st.contain & 1 != 0 && cs.fh.is_none() && (st.display.is_grid() || multicol(st) || is_fieldset(b)) && (if st.wm.vertical() { st.ci_size.0 } else { st.ci_size.1 }).flatten().is_none() {
            let e = self.layout(&hollowed(&self.rc(b)), cs, &mut Bfc::default(), 0.0, 0.0);
            return self.layout(b, &Cs { fh: Some(e.bs(st.wm)), ..*cs }, bfc, bx, by);
        }
        use Disp::*;
        match st.display {
            FlowRoot | InlineBlock if st.line_clamp.is_some() && st.box_orient_v && !multicol(st) => {
                let o = (self.clamp.replace(st.line_clamp), self.clamp_more.replace(false), self.clamp_dots.replace(false));
                let ot = self.clamp_trim.replace(st.box_trim.1);
                let save = bfc.clone();
                let mut f = self.block(b, cs, bfc, bx, by);
                if self.clamp_more.get() {
                    // Second pass, with the ellipsis
                    *bfc = save;
                    self.clamp.set(st.line_clamp);
                    self.clamp_dots.set(true);
                    f = self.block(b, cs, bfc, bx, by)
                }
                self.clamp.set(o.0);
                self.clamp_more.set(o.1);
                self.clamp_dots.set(o.2);
                self.clamp_trim.set(ot);
                f
            }
            Math | BlockMath => self.math(b, cs, bfc, bx, by),
            _ if st.display.is_flex() => self.footed(b, cs, self.flex(b, cs)),
            _ if st.display.is_grid() => self.footed(b, cs, self.grid(b, cs)),
            Table | InlineTable => self.table(b, cs),
            _ if is_fieldset(b) => self.fieldset(b, cs),
            _ if multicol(st) => self.columns(b, cs),
            _ => self.block(b, cs, bfc, bx, by),
        }
    }
    /// Finishes a box: conversion to physical coordinates and positioned children.
    pub fn make(&self, b: &Bx, k: FK, w: f32, h: f32, asm: Asm, cs: &Cs, base: Option<(f32, f32)>) -> Frag {
        let st = &b.st;
        let (pw, ph) = if st.wm.vertical() { (h, w) } else { (w, h) };
        let (kids, oof) = asm.finish(w, h);
        let mut f = Frag {
            bx: Some(self.rc(b)),
            st: st.clone(),
            k,
            w: pw,
            h: ph,
            kids,
            bor: self.border(b),
            pad: self.padding(b, cs.mp),
            base: base.filter(|_| st.contain & 2 == 0),
            oof: RefCell::new(oof.into()),
            rules: Default::default(), bars: Default::default(),
            cborders: Default::default(),
            cellbg: Default::default(),
            end: Strut::default(),
            base_syn: false,
            hide: false,
            ink: Cell::new(Rect::ALL), up: Cell::new((0, std::ptr::null())), memo: Cell::new(u32::MAX),
        void: None, cut: 0.0,
        };
        self.place_oof(&mut f, cs.frag);
        if st.snap.kind != 0 && st.scrolls() {
            crate::snap::start(&mut f)
        }
        f
    }

    // ------------------------------------------------------------ blocks
    pub fn block(&self, b: &Bx, cs: &Cs, bfc: &mut Bfc, bx: f32, by: f32) -> Frag {
        let st = &b.st;
        let a = Ax::of(st);
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let w = self.isize(b, cs);
        let cw = (w - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie)).max(0.0);
        let top = bo[a.bs] + pa[a.bs];
        let bot = bo[a.be] + pa[a.be];
        let hdef = self.bsize_def(b, cs).map(|h| (h - top - bot).max(0.0)).or_else(|| {
            // Aspect ratio: known height
            let (r, bb) = self.ratio(b)?;
            (st.scrolls() || !matches!(sz_min(st, !st.wm.vertical()), Size::Auto)).then(|| (self.clamp_bs(b, self.ratio_bs(b, w, r, bb, &bo, &pa), cs, None) - top - bot).max(0.0))
        });
        // In quirks mode, a percentage height goes up past the blocks with auto height
        let hpct = hdef.or_else(|| {
            let (r, bb) = self.ratio(b)?;
            Some((self.clamp_bs(b, self.ratio_bs(b, w, r, bb, &bo, &pa), cs, None) - top - bot).max(0.0))
        });
        let hpct = hpct.or(if (self.quirks && !cs.incell && cs.fh.is_none() && sz(st, !st.wm.vertical()).is_auto() && matches!(st.display, Disp::Block | Disp::ListItem | Disp::RootListItem | Disp::FlowRoot) && !st.is_abs()) || b.anon && st.display == Disp::Block || b.id >> 41 & 1 == 1 && b.node.is_none() && st.display == Disp::FlowRoot { cs.ph } else { None });
        let root = cs.root || bfc_root(b);
        let mut asm = Asm::new(st);
        // Left line edge of the content in the context
        let ll = if a.is == 3 || (a.is == 0 && st.wm != Wm::Slr) || (st.wm == Wm::Slr && a.is == 2) { bo[a.is] + pa[a.is] } else { bo[a.ie] + pa[a.ie] };
        let (x0, y0) = (bx + ll, by + top);
        let start = bo[a.is] + pa[a.is];
        // Only the lines of the block itself can let an annotation go up into its padding
        if !b.has_lines() {
            if top > 0.0 {
                bfc.gap = 0.0
            }
            bfc.ann.0 = bfc.ann.0.max(by + top - bfc.gap)
        }
        // In columns, a block borrows nothing from the one before it
        if top > 0.0 || cs.frag.is_some() {
            bfc.ann.0 = bfc.ann.0.max(by + bo[a.bs]);
            bfc.low = bfc.low.max(by + bo[a.bs])
        }
        let frag = cs.frag.filter(|_| !(st.scrolls() && root) && st.contain & 1 == 0);
        let mut end = Strut::default();
        let mut base = None;
        let mut content;
        let lay = |bfc: &mut Bfc, asm: &mut Asm, frag: Option<(f32, f32)>| -> (f32, Option<(f32, f32)>, Strut) {
            if b.has_lines() {
                let fr = frag.map(|f| (f.0, f.1 + top));
                let save = frag.map(|_| bfc.clone());
                // Around a block placed in an inline box, the neighbouring lines count too
                let cut = |k: Option<&B>, end: bool| b.anon && k.is_some_and(|k| k.shell.is_some() && !if end { k.edges.1 } else { k.edges.0 });
                let orphans = if self.loose.get() || cut(b.kids.first(), false) { 1 } else { st.orphans as usize };
                let widows = if self.loose.get() || cut(b.kids.last(), true) { 1 } else { st.widows as usize };
                let mut early: Vec<usize> = vec![];
                let r = loop {
                    let old = self.line_brk.replace((early.clone(), vec![]));
                    let r = self.lines(b, cw, hpct, bfc, x0, y0, fr, start, top, (st.box_trim.0 || cs.trim.0, st.box_trim.1 || cs.trim.1), ctrim_of(cs, st), asm);
                    let log = self.line_brk.replace(old).1;
                    let Some(fr) = fr else { break r };
                    let top_ = crate::brk::within(fr, 0.0) == 0.0;
                    if top_ && (1..log.len()).find(|i| log[*i]).is_some_and(|i| i < orphans) {
                        self.viol.set(true)
                    }
                    // A bottom edge that does not fit under the last line takes it along
                    let tail = || {
                        let (n, k) = (log.len(), widows.max(1));
                        let e = Self::next_col(fr, (r.0 - 0.03).max(0.0));
                        let ok = bot > 0.0 && cs.fh.is_none() && hdef.is_none() && n > k && n - k >= orphans.max(1) && !log[n - k..].iter().any(|b| *b);
                        // Or it is the bottom edge of a parent that does not fit
                        let up = cs.tail && n >= k + orphans.max(1) && early.is_empty() && !log[n - k..].iter().any(|b| *b);
                        let ok = ok && r.0 <= e + 0.02 && r.0 + bot > e + 0.02;
                        if ok {
                            self.short.set(self.short.get().min(r.0 + bot - e))
                        }
                        // At the very top of a column, the last line leaves even alone rather than the edge without it
                        let any = !ok && bot > 0.0 && cs.fh.is_none() && hdef.is_none() && early.is_empty() && n > 1 && !log[n - 1] && !st.box_deco_clone && r.0 <= e + 0.02 && r.0 + bot > e + 0.02 && frag.is_some_and(|f| crate::brk::within(f, 0.0) == 0.0);
                        (up || ok).then_some(n - k).or(any.then_some(n - 1))
                    };
                    match crate::brk::lonely(&log, orphans, widows, crate::brk::within(fr, 0.0) == 0.0).or_else(tail) {
                        Some(i) if !early.contains(&i) && early.len() < 6 => {
                            // What was missing for the first line pushed away, before moving the others
                            let lines: Vec<(f32, f32)> = asm.v.iter().filter(|v| matches!(v.2.k, FK::Line)).map(|v| (v.1, v.2.bs(st.wm))).collect();
                            if let Some(j) = (1..log.len().min(lines.len())).find(|j| log[*j]).filter(|_| early.is_empty()) {
                                let c = crate::brk::col_at(fr, lines[j - 1].0);
                                let need = lines[j - 1].0 + lines[j - 1].1 + lines[j].1 - (c.1 + c.2 - fr.1);
                                if need > 0.02 {
                                    self.short.set(self.short.get().min(need))
                                }
                            }
                            early.push(i);
                            *bfc = save.clone().unwrap();
                            asm.v.clear();
                            asm.oof.clear()
                        }
                        _ => break r,
                    }
                };
                (r.0, r.1, Strut::default())
            } else {
                let mut early = vec![];
                if cs.tail {
                    let n = b.kids.iter().filter(|k| !k.oof() && !k.floating()).count();
                    if let Some(l) = b.kids.iter().rev().find(|k| !k.oof() && !k.floating()) {
                        early.push((n - 1, self.can_tail(l)))
                    }
                }
                loop {
                    let save = frag.map(|_| bfc.clone());
                    let r = self.kids(b, cw, hpct, cs, bfc, x0, y0, start, top, frag, root, &early, asm);
                    match self.redo.take() {
                        Some(j) if !early.contains(&j) && early.len() < 40 => {
                            early.push(j);
                            *bfc = save.unwrap();
                            asm.v.clear();
                            asm.oof.clear()
                        }
                        _ => {
                            // A bottom edge that does not fit under the last child takes it along
                            let flow = |k: &&B| !k.oof() && !k.floating();
                            let l = b.kids.iter().rev().find(flow).filter(|_| frag.is_some() && bot > 0.0 && cs.fh.is_none() && hdef.is_none() && r.0 > 0.03);
                            if let Some(l) = l {
                                let fr = frag.map(|f| (f.0, f.1 + top)).unwrap();
                                let e = Self::next_col(fr, r.0 - 0.03);
                                let n = b.kids.iter().filter(flow).count();
                                let within = self.can_tail(l) || asm.v.iter().rev().find(|v| v.2.bx.as_ref().is_some_and(|x| x.id == l.id)).is_some_and(|v| self.lines_tail(l, &v.2));
                                let j = (n - 1, within);
                                if (n > 1 || within) && r.0 <= e + 0.02 && r.0 + r.2.sum().max(0.0) + bot > e + 0.02 && !early.iter().any(|e| e.0 == n - 1) && early.len() < 40 && !b.kids.last().is_some_and(|k| k.floating()) {
                                    self.short.set(self.short.get().min(r.0 + r.2.sum().max(0.0) + bot - e));
                                    early.push(j);
                                    *bfc = save.unwrap();
                                    asm.v.clear();
                                    asm.oof.clear();
                                    continue;
                                }
                            }
                            break r;
                        }
                    }
                }
            }
        };
        let lr0 = bfc.bounds(y0, 0.0, x0, x0 + cw);
        let r = lay(bfc, &mut asm, frag);
        content = r.0;
        base = base.or(r.1);
        end.join(r.2);
        if let Some((_, _, ih)) = b.ctl {
            if let Some(h) = ih.filter(|_| !(st.box_trim.0 || st.box_trim.1)) {
                content = h.max(if matches!(b.ctl, Some((Ctl::Area | Ctl::List | Ctl::Text, ..))) { 0.0 } else { content })
            }
        }
        if content == 0.0 && self.typed(b) {
            content = self.lh(st)
        }
        // The margin of the last child only comes out if nothing holds it
        let v = st.wm.vertical();
        let auto_h = cs.fh.is_none() && hdef.is_none() && !cs.hstretch;
        let out = !root && auto_h && bot == 0.0;
        if out && self.ratio(b).is_some() {
            // Height given by the aspect ratio: the margin of the last child does not count
            end = Strut::default()
        }
        if !out {
            if self.quirky(b) {
                end.q = 0.0
            }
            let m = end.sum();
            // A margin does not go past the end of a column
            let m = match frag.filter(|_| m > 0.0 && content > 0.0) {
                Some(f) => m.min((Self::next_col((f.0, f.1 + top), (content - 0.03).max(0.0)) - content).max(0.0)),
                None => m,
            };
            content += m;
            if content < 0.0 {
                content = 0.0
            }
            end = Strut::default()
        }
        if root {
            let fb = bfc.fl.iter().map(|f| f.y1).fold(f32::MIN, f32::max);
            content = content.max(fb - y0)
        }
        if st.contain & 1 != 0 && !matches!(b.ctl, Some((Ctl::Select | Ctl::List, ..))) {
            content = (if v { st.ci_size.0 } else { st.ci_size.1 }).flatten().unwrap_or(0.0);
            end = Strut::default()
        }
        if self.quirks && b.kids.is_empty() && b.node.is_some_and(|n| self.c.dom.is_html(n, "li")) && false {
            content = 0.0
        }
        let mut h = self.bsize(b, cs, w, content + top + bot);
        // Changed by its minimum or maximum height, the block keeps the margin of its last child inside
        if h > content + top + bot + 0.02 || h < content + top + bot - 0.02 && !sz_max(st, !v).is_auto() {
            end = Strut::default()
        }
        if let Some(x) = self.quirk_fill(b, cs) {
            h = h.max(x)
        }
        // Alignment of the content in a block taller than it
        let free = h - top - bot - content;
        let mut foot = 0.0;
        if let Some(f) = frag.filter(|_| bot > 0.0 && !st.box_deco_clone && cs.fh.is_none() && !b.is_repl() && b.ctl.is_none()) {
            // The bottom edge does not break: it goes whole into the next column
            let c = h - bot;
            let e = Self::next_col(f, (c - 0.03).max(0.0));
            if h > e + 0.02 && c > 0.02 {
                self.short.set(self.short.get().min(h - e));
                self.tied.set(true);
                h = e + crate::brk::taken(f, e, bot);
                foot = c
            }
        }
        if st.display == Disp::Cell && cs.fh.is_some() {
            let d = match (self.cell_asc.get(), &st.valign) {
                (Some(x), _) => (x - base.filter(|_| st.contain & 2 == 0).map(|b| b.0).unwrap_or(top + content)).max(0.0),
                (_, VAlign::Middle) => q(free / 2.0).max(0.0),
                (_, VAlign::Bottom) => free.max(0.0),
                _ => 0.0,
            };
            for x in asm.v.iter_mut() {
                x.1 += d
            }
            for x in asm.oof.iter_mut() {
                x.1 += d
            }
            base = base.map(|(p, q)| (p + d, q + d))
        }
        let k = match b.ctl {
            Some((Ctl::Button | Ctl::Text | Ctl::Select | Ctl::File, ..)) => Al::Center,
            _ => match st.ac.k {
                Al::Center | Al::Evenly | Al::Around => Al::Center,
                Al::End | Al::FlexEnd | Al::LastBaseline => Al::End,
                _ => Al::Start,
            },
        };
        // In a cell or a scrolling box, a content that is too large stays at the start unless "unsafe"
        let safe = st.ac.safe || !st.ac.hard && (st.scrolls() || st.display == Disp::Cell);
        // A block broken between columns does not align its content
        let cut = frag.is_some_and(|f| {
            let e = Self::next_col((f.0, f.1), 0.0);
            top + content > e + 0.02 || h > e + 0.02
        });
        if k != Al::Start && !cut && (free > 0.0 || matches!(b.ctl, Some((Ctl::Text, ..))) || (st.ac.k != Al::Normal && !safe && matches!(st.ac.k, Al::Center | Al::End | Al::FlexEnd))) {
            let d = if k == Al::Center { q(free / 2.0) } else { free };
            for x in asm.v.iter_mut() {
                x.1 += d
            }
            for x in asm.oof.iter_mut() {
                x.1 += d
            }
            base = base.map(|(p, q)| (p + d, q + d))
        }
        if let Some(m) = &b.marker {
            // The marker starts from the edge of the element, pushed by the floats
            let (l, r) = lr0;
            let d = if st.rtl() { x0 + cw - r } else { l - x0 };
            self.put_marker(b, m, &mut asm, d.max(0.0), top, &mut base, &mut h, cs)
        }
        match b.ctl {
            Some((Ctl::Check | Ctl::Radio | Ctl::Range | Ctl::Progress | Ctl::Meter, ..)) => {
                let z = if st.wm == Wm::Vlr { 0.0 } else { h };
                base = Some((z, z))
            }
            Some((Ctl::Color, ..)) => {
                // The disc sits on its baseline
                let foot = b.kids.first().map_or(4.0 * st.zoom, |k| k.st.padding[2].get(0.0));
                let z = h - bot - foot;
                base = Some((z, z))
            }
            _ => {}
        }
        let mut f = self.make(b, FK::Box, w, h, asm, cs, base);
        f.end = end;
        // When broken, it does not have its four edges in the same column
        f.cut = if foot == 0.0 && frag.is_some_and(|f| h > Self::next_col(f, 0.0) + 0.02) { -1.0 } else { foot };
        f
    }
    /// Bottom edge of a flex or grid container between columns: whole, like that of a block.
    fn footed(&self, b: &Bx, cs: &Cs, mut f: Frag) -> Frag {
        let st = &b.st;
        let Some(fr) = cs.frag.filter(|_| cs.fh.is_none() && !st.box_deco_clone && !st.scrolls() && st.contain & 1 == 0 && b.ctl.is_none()) else { return f };
        let a = Ax::of(st);
        let (bot, h) = (f.bor[a.be] + f.pad[a.be], f.bs(st.wm));
        let c = h - bot;
        let e = Self::next_col(fr, (c - 0.03).max(0.0));
        if bot > 0.0 && c > 0.02 && h > e + 0.02 {
            self.short.set(self.short.get().min(h - e));
            self.tied.set(true);
            let to = e + crate::brk::taken(fr, e, bot);
            if st.wm.vertical() { f.w = to } else { f.h = to }
            f.cut = c
        }
        f
    }
    /// Outside marker, placed on the first baseline.
    #[allow(clippy::too_many_arguments)]
    pub fn put_marker(&self, b: &Bx, m: &B, asm: &mut Asm, start: f32, top: f32, base: &mut Option<(f32, f32)>, h: &mut f32, cs: &Cs) {
        let st = &b.st;
        let (i, asc, f) = match &m.k {
            K::Sym(k) => {
                let f = self.symbol(m, *k);
                let (asc, _) = self.fmet(&m.st);
                let a = Ax::of(&m.st);
                let me = if let Size::Len(l) = &m.st.margin[a.ie] { l.get(0.0) } else { 0.0 };
                // The offset starts from the edge of the content
                (start - me, asc, f)
            }
            _ => {
                let c = self.child_cs(st, &m.st, 1e6, None, None);
                let f = self.layout_new(m, &Cs { shrink: true, ..c });
                let w = f.is(st.wm);
                let asc = match f.base {
                    Some(b) if !m.is_repl() => b.0,
                    _ => f.bs(st.wm),
                };
                let a = Ax::of(&m.st);
                let me = if let Size::Len(l) = &m.st.margin[a.ie] { l.get(0.0) } else { 0.0 };
                (start - w - me, asc, f)
            }
        };
        let line_h = {
            let (a, d) = self.lead(&m.st);
            (a, a + d)
        };
        let y = match base {
            Some(p) => {
                // A marker taller than the content pushes it down
                let tall = if matches!(m.k, K::Sym(_)) { line_h.0 } else { asc };
                let head = asm.v.iter().find(|k| !k.2.st.is_abs() && k.2.st.float == FloatK::None).map_or(top, |k| k.1);
                let d = q(tall - (p.0 - head));
                if d > 0.02 && cs.frag.is_none() && !st.box_trim.0 && !cs.ctrim.0 {
                    asm.v.iter_mut().for_each(|x| x.1 += d);
                    asm.oof.iter_mut().for_each(|x| x.1 += d);
                    *p = (p.0 + d, p.1 + d);
                    if cs.fh.is_none() && sz(st, !st.wm.vertical()).is_auto() {
                        *h += d
                    }
                }
                p.0 - asc
            }
            None => {
                // Without a line, the marker gives its height to the element
                let tall = if m.is_repl() { asc.max(line_h.0) } else { line_h.0 };
                let y = top + tall - if m.is_repl() { asc } else { self.fmet(&m.st).0.max(asc) };
                *base = Some((top + tall, top + tall));
                if cs.fh.is_none() && sz(st, !st.wm.vertical()).is_auto() {
                    let a = Ax::of(st);
                    let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
                    *h = h.max(top + (line_h.1 + tall - line_h.0).max(f.bs(st.wm)) + bo[a.be] + pa[a.be])
                }
                y
            }
        };
        asm.v.insert(0, (i, y, f))
    }
    pub fn symbol(&self, m: &B, k: u8) -> Rc<Frag> {
        let (a, d) = self.fmet(&m.st);
        let fa = self.f.primary(&m.st).asc;
        let t = (fa * 2.0 / 3.0).trunc();
        let w = if k >= 3 { q(m.st.font_size * 0.66) } else { ((t + 1.0) / 2.0).trunc() + 2.0 };
        let v = m.st.wm.vertical();
        Rc::new(Frag {
            bx: Some(m.clone()),
            st: m.st.clone(),
            k: FK::Text(Txt { gl: Rc::default(), pos: Rc::default(), asc: a, desc: d, text: Rc::default(), at: (0, 0), rtl: m.st.rtl(), sym: Some(k) }),
            w: if v { a + d } else { w },
            h: if v { w } else { a + d },
            kids: vec![],
            bor: [0.0; 4],
            pad: [0.0; 4],
            base: None,
            oof: RefCell::default(),
            rules: Default::default(), bars: Default::default(),
            cborders: Default::default(),
            cellbg: Default::default(),
            end: Strut::default(),
            base_syn: false,
            hide: false,
            ink: Cell::new(Rect::ALL), up: Cell::new((0, std::ptr::null())), memo: Cell::new(u32::MAX),
        void: None, cut: 0.0,
        })
    }
    /// Pushes a position to the start of the next column.
    pub fn next_col(f: (f32, f32), y: f32) -> f32 {
        let c = crate::brk::col_at(f, y);
        c.1 + c.2 - f.1
    }
    /// Does a piece of height h placed at y cross a column edge?
    pub fn crosses(f: (f32, f32), y: f32, h: f32) -> bool {
        let c = crate::brk::col_at(f, y);
        let r = f.1 + y - c.1;
        r > 0.02 && r + h > c.2 + 0.02 || h > c.2 + 0.02 && crate::brk::grows(f, y)
    }
    /// Records what the column lacked to keep this piece, top margin included.
    pub fn lacks(&self, f: (f32, f32), y: f32, h: f32) {
        let c = crate::brk::col_at(f, y);
        let need = f.1 + y - c.1 + h - c.2;
        if need > 0.0 {
            self.short.set(self.short.get().min(need))
        }
    }
    /// First following column where this piece fits, or the last one, which grows.
    pub fn push(f: (f32, f32), y: f32, h: f32) -> f32 {
        let mut y = Self::next_col(f, y);
        while Self::crosses(f, y, h) {
            y = Self::next_col(f, y)
        }
        y
    }
    /// Block level children. Returns (height of the content, baselines, end margin).
    #[allow(clippy::too_many_arguments)]
    fn kids(&self, b: &Bx, cw: f32, hdef: Option<f32>, cs: &Cs, bfc: &mut Bfc, x0: f32, y0: f32, start: f32, top: f32, frag: Option<(f32, f32)>, root: bool, early: &[(usize, bool)], asm: &mut Asm) -> (f32, Option<(f32, f32)>, Strut) {
        let st = &b.st;
        let wm = st.wm;
        let a = Ax::of(st);
        let mut y = 0f32;
        let gap = bfc.gap;
        let mut s = Strut::default();
        // The margin of the first child is already in the block's
        let mut at_top = !root && self.no_edge(b, cs.mp, a.bs);
        let mut base: Option<(f32, f32)> = None;
        let mut brk_after = false;
        let mut stop: Option<(f32, Option<(f32, f32)>)> = None;
        let (mut nob, mut nob_after, mut imposed) = (false, false, false);
        let mut seq: Vec<crate::brk::Seq> = vec![];
        let fr = frag.map(|f| (f.0, f.1 + top));
        // x counted from the left of the line, which is its start in sideways-lr too
        let rtl = st.rtl();
        let mut after_clr = false;
        // Trimming passed on to the first and last in-flow children
        let trim = (st.box_trim.0 || cs.trim.0, st.box_trim.1 || cs.trim.1);
        let flow = |k: &&B| !k.oof() && !k.floating() && !(k.anon && hollow(k));
        let (tf, tl) = if trim.0 || trim.1 { (b.kids.iter().find(flow).map(|k| k.id), b.kids.iter().rev().find(flow).map(|k| k.id)) } else { (None, None) };
        let mut at_first = true;
        // A child that is not just white space has already been placed
        let mut seen = false;
        let mut quirky = self.quirky(b);
        for k in &b.kids {
            at_first &= k.oof() || k.floating();
            if k.oof() {
                let p = if at_top { y } else { y + s.sum() };
                // Inline level originally: at its place in an empty line
                let (ax, ay) = (static_side(k.st.js, &k.st, a.is, st.rtl()), static_side(k.st.as_, &k.st, a.bs, false));
                let mut i = [0.0, cw / 2.0, cw][ax as usize];
                if k.st.orig_inline {
                    let (l, r) = bfc.bounds(y0 + p, 0.0, x0, x0 + cw);
                    let (l, r) = (l - x0, r - x0);
                    let (mut a, z) = if rtl { (cw - r, cw - l) } else { (l, r) };
                    if !st.indent.1 && at_first {
                        a += st.indent.0.get(cw)
                    }
                    i = match st.talign {
                        TAlign::Center | TAlign::WCenter => (a + z) / 2.0,
                        TAlign::End => z,
                        TAlign::Right | TAlign::WRight => if rtl { a } else { z },
                        TAlign::Left | TAlign::WLeft => if rtl { z } else { a },
                        _ => a,
                    }
                }
                // After a content that ends with the column, its place stays at the bottom of that column
                let low = fr.is_some_and(|f| seen && f.1 + p > 0.02 && crate::brk::within(f, p) == 0.0);
                let p = if low { p - 1.0 / 64.0 } else { p };
                asm.oof.push((start + i, top + p, Oof { bx: k.clone(), x: 0.0, y: 0.0, ax, ay, inl: vec![], wm, dir: st.dir, area: None, safe: Default::default() }));
                continue;
            }
            if k.floating() {
                let p = if at_top { y } else { y + s.sum() };
                let (i, bb, f) = self.float(k, st, cw, hdef, bfc, x0, y0 + p, fr.map(|f| (f.0, f.1 - y0)));
                asm.v.push((start + if rtl { cw - (i - x0) - f.is(wm) } else { i - x0 }, top + bb - y0, f));
                continue;
            }
            let clamp0 = self.clamp.get();
            let ks = &k.st;
            let kax = Ax::of(st);
            let mut kcs = self.child_cs(st, ks, cw, hdef, None);
            kcs.incell = st.display == Disp::Cell;
            if !root && let Some(h) = kcs.ah.filter(|_| wm.vertical() == ks.wm.vertical()) {
                // `stretch` ignores the margins that touch an open edge of the parent
                let m = self.margin(ks, cw);
                let open = |i: usize| if self.no_edge(b, cs.mp, i) { m[i] } else { 0.0 };
                kcs.ah = Some(h + open(a.bs) + open(a.be))
            }
            // In such a cell, a scrolling box x % high counts for nothing until the cell has its height
            if hdef.is_none() && st.display == Disp::Cell && ks.scrolls() && matches!(sz(ks, !wm.vertical()), Size::Len(l) if l.has_pct()) && self.tight.borrow().contains(&b.id) {
                kcs.ph = Some(0.0)
            }
            if !k.is_repl() && matches!(ks.display, Disp::Block | Disp::FlowRoot | Disp::ListItem | Disp::RootListItem) {
                kcs.ctrim = ctrim_of(cs, st);
                let e = |s: usize| ks.border[s].width() == 0.0 && ks.padding[s].get(cw) == 0.0;
                kcs.trim = (trim.0 && tf == Some(k.id) && e(a.bs), trim.1 && tl == Some(k.id) && e(a.be))
            }
            let ma = self.margin(ks, cw);
            let (mut mt, mut through) = self.top_strut(k, cw, wm);
            // A known percentage height prevents the margins from meeting through the block
            if through && hdef.is_some_and(|h| [sz(ks, !wm.vertical()), sz_min(ks, !wm.vertical())].iter().any(|s| matches!(s, Size::Len(l) if l.has_pct() && l.get(h) > 0.0) || matches!(s, Size::Stretch) && h > 0.0)) {
                through = false;
                mt = Strut::default();
                mt.put(ma[kax.bs], ks.quirky[kax.bs])
            }
            // Position of a block collapsed through: as if it had a bottom edge
            if quirky {
                mt.q = 0.0
            }
            // A child to clear further down: its margins do not go up to here
            let mut stop_at = 0;
            if !bfc.fl.is_empty() && !bfc_root(k) && ks.wm == wm {
                let bits = self.chain_clear(k, wm);
                if bits != 0 && let Some(c) = bfc.clear(bits) {
                    let mut t = s;
                    t.join(mt);
                    if y0 + if at_top { y } else { y + t.sum() } < c {
                        stop_at = bits;
                        (mt, through) = self.strut(k, cw, wm, &mut Adj { bits, fl: vec![] })
                    }
                }
            }
            let mut own = if through && !bfc_root(k) {
                let mut t = Strut::default();
                t.put(ma[kax.bs], ks.quirky[kax.bs]);
                self.top_strut2(k, cw, wm, t, 0.0, &mut Adj { bits: stop_at, fl: vec![] }).0
            } else {
                mt
            };
            if quirky {
                own.q = 0.0
            }
            quirky = quirky && through;
            let new = bfc_root(k) || ks.wm != wm;
            let mut pos = if at_top {
                y
            } else {
                let mut t = s;
                t.join(own);
                y + t.sum()
            };
            // Forced break
            if let Some(f) = fr {
                let (eb, ea) = (crate::brk::edge(k, true), crate::brk::edge(k, false));
                // Requested before the first child, it is already taken before the whole box
                let must = eb.0 && seen || brk_after || early.contains(&(seq.len(), false));
                kcs.tail = early.contains(&(seq.len(), true));
                nob = eb.1 || nob_after;
                nob_after = ea.1;
                imposed = must;
                if must && f.1 + y <= 0.01 && seen {
                    // An empty first child is enough for the break to count
                    y = Self::next_col(f, y);
                    s = Strut::default();
                    let mut t = Strut::default();
                    t.join(mt);
                    at_top = false;
                    pos = y + t.sum()
                } else if must && f.1 + pos > 0.01 {
                    let p = f.1 + y;
                    let r = p - (p / f.0 + 1e-4).floor() * f.0;
                    if r > 0.02 || !asm.v.is_empty() {
                        y = if r > 0.02 { Self::next_col(f, y) } else { y };
                        s = Strut::default();
                        let mut t = Strut::default();
                        t.join(mt);
                        at_top = false;
                        pos = y + t.sum()
                    }
                } else if pos > y {
                    // A margin that touches a break is trimmed
                    if crate::brk::within(f, y) == 0.0 && f.1 + y > 0.01 && !asm.v.is_empty() {
                        pos = y
                    } else if Self::next_col(f, y) <= pos {
                        pos = Self::next_col(f, y)
                    }
                }
                brk_after = ea.0;
            }
            let was_loose = self.loose.get();
            if early.contains(&(seq.len() + LOOSE, false)) {
                self.loose.set(true)
            }
            // Clearance
            let cl = self.clear_bits(ks.clear, st);
            let mut cleared = false;
            if cl != 0 {
                if let Some(c) = bfc.clear(cl) {
                    if y0 + pos < c {
                        pos = c - y0;
                        cleared = true;
                        at_top = false
                    }
                }
            }
            let kis = |f: &Frag| f.is(wm);
            let (mis, mie) = (&ks.margin[kax.is], &ks.margin[kax.ie]);
            // Inline position of a block of width w in [l, l+aw]
            let js = if ks.js.k == Al::Auto && st.ji.k != Al::Normal && self.own_kid(b, k) { st.ji } else { ks.js };
            let place_i = |w: f32, l: f32, aw: f32| -> f32 {
                let free = aw - w - ma[kax.is] - ma[kax.ie];
                match (mis.is_auto(), mie.is_auto()) {
                    (true, true) => l + q(free / 2.0).max(0.0),
                    (true, false) => l + free.max(0.0),
                    (false, true) => l + ma[kax.is],
                    _ => {
                        let r = free;
                        let k0 = js.k;
                        let al = match k0 {
                            Al::Center if r > 0.0 || !js.safe => return l + ma[kax.is] + q(r / 2.0),
                            k if !matches!(k, Al::Normal | Al::Auto | Al::Stretch) => {
                                let side = static_side(js, ks, kax.is, rtl);
                                return l + ma[kax.is] + if side == 2 && (r > 0.0 || !js.safe) { r } else { 0.0 };
                            }
                            _ => match st.talign {
                                TAlign::WCenter => 1,
                                TAlign::WRight if !rtl => 2,
                                TAlign::WLeft if rtl => 2,
                                _ => 0,
                            },
                        };
                        match al {
                            1 => l + ma[kax.is] + (q(r / 2.0)).max(0.0),
                            2 => l + ma[kax.is] + r.max(0.0),
                            _ => l + ma[kax.is],
                        }
                    }
                }
            };
            if !matches!(js.k, Al::Normal | Al::Auto | Al::Stretch) {
                kcs.shrink = true
            }
            if js.k == Al::Stretch && k.ctl.is_some() && matches!(ks.display, Disp::Block) {
                kcs.stretch = true
            }
            let mut f;
            let i;
            if new {
                // New context: beside the floats if there is enough room
                let mut py = y0 + pos;
                let (mut hh, mut tries, mut none) = (0.0f32, 0, false);
                loop {
                    let (l, r) = bfc.room(py, hh, x0, x0 + cw);
                    let mut soft = false;
                    let blocked = l > x0 || r < x0 + cw;
                    let mut c = kcs;
                    let (il, ir) = (l - x0, x0 + cw - r);
                    let (ins, ine) = if rtl { (ir, il) } else { (il, ir) };
                    if blocked && ks.wm.vertical() == wm.vertical() {
                        // The margin overlaps the float
                        let ms = ma[kax.is].max(ins);
                        let me = ma[kax.ie].max(ine);
                        let kv = wm.vertical();
                        let auto = (matches!(sz(ks, kv), Size::Auto | Size::Stretch) || matches!(sz_min(ks, kv), Size::Stretch) || matches!(sz_max(ks, kv), Size::Stretch)) && !matches!(ks.display, Disp::Table) && ks.wm.vertical() == wm.vertical();
                        soft = auto && !k.is_repl() || matches!(ks.display, Disp::Table);
                        none = auto && !k.is_repl() && cw - ms - me < -0.01;
                        if auto && !k.is_repl() {
                            c.aw = cw - ms - me + ma[kax.is] + ma[kax.ie]
                        } else if matches!(ks.display, Disp::Table) {
                            c.aw = cw - ms - me + ma[kax.is] + ma[kax.ie]
                        }
                    }
                    if let Some(fr) = fr {
                        c.frag = Some((fr.0, fr.1 + py - y0))
                    }
                    let tied = self.tied.get();
                    f = self.layout_new(k, &c);
                    if fr.is_some_and(|fr| self.stuck(&f, wm, fr, py - y0, seen)) {
                        self.tied.set(tied)
                    }
                    let w = kis(&f);
                    let (l2, r2) = bfc.room(py, f.bs(wm), x0, x0 + cw);
                    if blocked || l2 > x0 || r2 < x0 + cw {
                        let (il, ir) = (l2 - x0, x0 + cw - r2);
                        let (ins, ine) = if rtl { (ir, il) } else { (il, ir) };
                        // The start margin counts from the edge of the container
                        let ms = if ine > 0.0 && !mis.is_auto() { ma[kax.is].max(ins) } else { ins };
                        if w > cw - ms - ine + 0.02 && (w > 0.0 || l2 > r2 + 0.02) || none {
                            // Taller than expected: a narrower place at the same level
                            let can = soft || matches!(sz(ks, wm.vertical()), Size::Auto | Size::Stretch) && !k.is_repl();
                            if can && !none && f.bs(wm) > hh && (l2, r2) != (l, r) && tries < 6 {
                                hh = f.bs(wm);
                                tries += 1;
                                continue;
                            }
                            hh = 0.0;
                            none = false;
                            if let Some(n) = bfc.next(py) {
                                py = n;
                                continue;
                            }
                        }
                        let auto2 = mis.is_auto() || mie.is_auto() || matches!(st.talign, TAlign::WCenter);
                        pos = py - y0;
                        i = if auto2 { place_i(w, ins, cw - ins - ine) } else if ins > 0.0 { ma[kax.is].max(ins).min((cw - ine - w).max(ins)) } else { place_i(w, 0.0, cw).min((cw - ine - w).max(0.0)).max(0.0) };
                        break;
                    }
                    pos = py - y0;
                    i = place_i(w, 0.0, cw);
                    break;
                }
                if let Some(fr) = fr {
                    if Self::crosses(fr, pos, f.bs(wm)) && self.solid2(k, wm) {
                        self.lacks(fr, pos, f.bs(wm));
                        pos = Self::push(fr, pos, f.bs(wm))
                    } else if self.stuck(&f, wm, fr, pos, seen) {
                        pos = Self::next_col(fr, pos);
                        let (fw, fh) = (kis(&f), kcs.fh);
                        f = self.layout_new(k, &Cs { fw: Some(fw), fh, frag: Some((fr.0, fr.1 + pos)), ..kcs })
                    }
                }
            } else {
                let w = self.isize(k, &kcs);
                i = place_i(w, 0.0, cw);
                kcs.fw = Some(w);
                let left = if rtl { cw - i - w } else { i };
                bfc.gap = if at_top { gap } else { (pos - y).max(0.0) };
                let save = bfc.clone();
                let mut c = kcs;
                c.frag = fr.map(|f| (f.0, f.1 + pos));
                let tied = self.tied.get();
                let mut g = self.layout(k, &c, bfc, x0 + left, y0 + pos);
                if let Some(fr) = fr {
                    let push = self.solid2(k, wm) && Self::crosses(fr, pos, g.bs(wm));
                    if push || self.stuck(&g, wm, fr, pos, seen) {
                        if push {
                            self.lacks(fr, pos, g.bs(wm))
                        }
                        self.tied.set(tied);
                        *bfc = save;
                        pos = if push { Self::push(fr, pos, g.bs(wm)) } else { Self::next_col(fr, pos) };
                        c.frag = Some((fr.0, fr.1 + pos));
                        g = self.layout(k, &c, bfc, x0 + left, y0 + pos)
                    }
                }
                f = Rc::new(g)
            }
            if ks.pos == Pos::Relative || !k.wrap.is_empty() {
                f = self.shift_wrap(k, f)
            }
            if let Some(fr) = fr {
                seq.push((pos, nob, imposed, self.can_tail(k) && crate::brk::ends_in(&f, wm)));
                if let Some(j) = crate::brk::back(&seq, fr) {
                    self.loose.set(was_loose);
                    self.redo.set(Some(j));
                    self.short.set(self.short.get().min(f.bs(wm)));
                    return (0.0, None, Strut::default());
                }
                self.loose.set(was_loose);
                if crate::brk::viol(&seq, fr) {
                    let j = (seq.len() - 1 + LOOSE, false);
                    if !early.contains(&j) && !self.solid2(k, wm) {
                        // Better too few lines than a break to avoid
                        self.redo.set(Some(j));
                        return (0.0, None, Strut::default());
                    }
                    self.tied.set(true)
                }
            }
            let mut h = f.bs(wm);
            if let Some(fr) = fr.filter(|_| self.mono(k, wm)) {
                h = crate::brk::taken(fr, pos, h)
            }
            // The last baseline of a scrolling block is the bottom of its margin
            let low = (k.st.scrolls() && matches!(k.st.display, Disp::Block | Disp::ListItem | Disp::RootListItem | Disp::FlowRoot) && k.ctl.is_none() && k.st.wm.vertical() == wm.vertical()).then(|| f.bs(wm) + ma[kax.be]);
            // A child written in the other direction gives none
            let along = k.st.wm.vertical() == wm.vertical();
            if let Some(bl) = f.base.filter(|_| along).or(low.filter(|_| st.display == Disp::Cell || !k.is_repl() && matches!(st.display, Disp::InlineBlock | Disp::InlineRootListItem)).map(|l| (l, l))) {
                let o = top + pos;
                base = Some((base.map(|b| b.0).unwrap_or(o + bl.0), o + low.unwrap_or(bl.1)))
            }
            seen |= !(k.anon && hollow(k));
            let fend = f.end;
            asm.v.push((start + i, top + pos, f));
            if through && !new {
                if cleared {
                    // An empty cleared block: its two margins meet, its place is given by the top one
                    y = pos - own.sum();
                    s = mt;
                    after_clr = true;
                } else if !at_top {
                    s.join(mt)
                }
            } else {
                at_top = false;
                after_clr = false;
                y = pos + h;
                s = fend;
                s.put(ma[kax.be], ks.quirky[kax.be])
            }
            if self.clamp.get() == Some(0) {
                if clamp0 != Some(0) {
                    stop = Some((y, base))
                } else if h > 0.0 {
                    self.clamp_more.set(true)
                }
            }
        }
        if let Some((y, base)) = stop {
            return (y, base, Strut::default());
        }
        if at_top {
            // Everything is collapsed through: nothing to return, the margin is in the block's
            return (y, base, Strut::default());
        }
        if after_clr {
            // The margin of a cleared block does not come out at the bottom of the parent
            return ((y + s.sum()).max(0.0), base, Strut::default());
        }
        (y, base, s)
    }
    /// Box that overflows its column rather than being broken.
    pub fn mono(&self, k: &Bx, wm: Wm) -> bool {
        k.is_repl() || k.st.scrolls() && !(k.st.display.table_part() && k.st.display != Disp::Cell) || k.st.contain & 1 != 0 || k.ctl.is_some() || k.st.wm.vertical() != wm.vertical()
    }
    /// Box that does not break between two columns.
    pub fn solid2(&self, k: &Bx, wm: Wm) -> bool {
        self.solid(k) || k.st.wm.vertical() != wm.vertical()
    }
    pub fn solid(&self, k: &Bx) -> bool {
        k.is_repl() || k.st.br_inside != BreakK::Auto && !k.oof() || k.st.scrolls() || k.st.contain & 1 != 0 || k.ctl.is_some() || k.st.inline_block()
    }
    /// Shifts a block that came out of a positioned inline box.
    fn shift_wrap(&self, _k: &B, f: Rc<Frag>) -> Rc<Frag> {
        f
    }
    /// Places a float. Returns the position (left line edge, top) of its border box.
    #[allow(clippy::too_many_arguments)]
    pub fn float(&self, k: &B, p: &Style, cw: f32, hdef: Option<f32>, bfc: &mut Bfc, x0: f32, y: f32, frag: Option<(f32, f32)>) -> (f32, f32, Rc<Frag>) {
        let wm = p.wm;
        let mut c = self.child_cs(p, &k.st, cw, hdef, None);
        c.shrink = true;
        let ma = self.margin(&k.st, cw);
        let ax = Ax::new(wm, Dir::Ltr);
        let (mut ml, mut mr) = (ma[ax.is], ma[ax.ie]);
        let cap = k.letter && k.st.initial_letter.is_some();
        if cap {
            // The first line indent also applies to the drop cap
            let i = p.indent.0.get(cw);
            if self.float_left(k.st.float, p) { ml += i } else { mr += i }
        }
        let f = self.layout_new(k, &c);
        let (w, h) = (f.is(wm), f.bs(wm));
        let left = self.float_left(k.st.float, p);
        let mut y = y;
        if let Some(cl) = bfc.clear(self.clear_bits(k.st.clear, p)) {
            y = y.max(cl)
        }
        if let Some(v) = bfc.caps(if cap { None } else { Some(left) }) {
            y = y.max(v)
        }
        let (tw, th) = (w + ml + mr, (h + ma[ax.bs] + ma[ax.be]).max(0.0));
        if let Some(fr) = frag {
            if Self::crosses(fr, y, th) && self.solid2(k, wm) {
                y = Self::push(fr, y, th)
            } else if crate::brk::within(fr, y) > 0.0 && !self.solid2(k, wm) {
                // Its first line does not fit: the whole float goes to the next column
                let p = y + ma[ax.bs];
                let g = self.layout_new(k, &Cs { fw: Some(w), frag: Some((fr.0, fr.1 + p)), ..c });
                if self.stuck(&g, wm, fr, p, false) {
                    y = Self::next_col(fr, y)
                }
            }
        }
        let (x, py) = if cap { bfc.place_cap(tw.max(0.0), th, left, y, x0, x0 + cw) } else { bfc.place(tw, th, left, y, x0, x0 + cw) };
        let mut f = f;
        if let Some(fr) = frag.filter(|_| k.st.wm.vertical() == wm.vertical()) {
            let auto = sz(&k.st, !wm.vertical()).is_auto();
            let g = self.layout_new(k, &Cs { fw: Some(w), frag: Some((fr.0, fr.1 + py + ma[ax.bs])), ..c });
            if auto || !self.solid2(k, wm) {
                if let Some(l) = bfc.fl.last_mut() {
                    l.y1 += g.bs(wm) - h
                }
                f = g
            }
        }
        if let Some(fr) = frag.filter(|_| ma[ax.be] > 0.0) {
            // Its bottom margin stops at the end of the column
            let low = py + ma[ax.bs] + f.bs(wm);
            let end = Self::next_col(fr, low - 0.03);
            if let Some(l) = bfc.fl.last_mut().filter(|l| l.y1 > end) {
                l.y1 = end.max(low)
            }
        }
        if !matches!(&*k.st.shape, ShapeOut::None) {
            let s = crate::shapes::outside(self, k, &f, &ma, wm, cw);
            bfc.fl.last_mut().unwrap().shape = s.map(Rc::new);
        }
        (x + ml, py + ma[ax.bs], f)
    }

    // ------------------------------------------------------------ fieldset
    fn fieldset(&self, b: &Bx, cs: &Cs) -> Frag {
        let st = &b.st;
        let a = Ax::of(st);
        let wm = st.wm;
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let w = self.isize(b, cs);
        let cw = (w - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie)).max(0.0);
        let lg = &b.kids[0];
        let c = self.child_cs(st, &lg.st, cw, None, None);
        let lf = self.layout_new(lg, &Cs { shrink: true, ..c });
        let lm = self.margin(&lg.st, cw);
        let lh = lf.bs(wm);
        let lw = lf.is(wm);
        // The legend covers the top border
        let over = (lh - bo[a.bs]).max(0.0);
        let ly = if lh > bo[a.bs] { 0.0 } else { q((bo[a.bs] - lh) / 2.0) };
        let shift = lh.max(bo[a.bs]) - bo[a.bs] + lm[a.be].max(0.0) * 1.0;
        let shift = if over > 0.0 { shift } else { 0.0 };
        let free = cw - lw - lm[a.is] - lm[a.ie];
        let auto = (lg.st.margin[a.is].is_auto(), lg.st.margin[a.ie].is_auto());
        let al = match (auto, lg.st.talign) {
            ((true, true), _) => q(free / 2.0),
            ((true, false), _) => free,
            (_, TAlign::WCenter | TAlign::Center) if self.legend_align(lg) => q(free / 2.0),
            (_, TAlign::WRight) if self.legend_align(lg) && !st.rtl() => free,
            (_, TAlign::WLeft) if self.legend_align(lg) && st.rtl() => free,
            _ => 0.0,
        };
        let li = bo[a.is] + pa[a.is] + lm[a.is] + al.max(0.0);
        // The rest of the content, in an anonymous block
        let mut inner = crate::boxes::clone(&share(b));
        inner.id = b.id | 1 << 40;
        inner.kids = b.kids[1..].to_vec();
        let mut is = (*b.st).clone();
        for i in 0..4 {
            is.border[i].w = 0.0;
            is.margin[i] = Size::Len(LP::ZERO)
        }
        is.contain &= !1;
        // Positioned boxes are placed relative to the fieldset itself
        is.contain &= !6;
        is.will_cb = 0;
        is.preserve3d = false;
        crate::style::plain(&mut is);
        is.pos = Pos::Static;
        is.width = Size::Auto;
        is.min_w = Size::Auto;
        is.max_w = Size::None;
        is.min_h = Size::Auto;
        is.max_h = Size::None;
        is.height = Size::Auto;
        is.ovx = Overflow::Visible;
        is.ovy = Overflow::Visible;
        if matches!(is.display, Disp::Block | Disp::InlineBlock) {
            is.display = Disp::FlowRoot
        }
        inner.st = Rc::new(is);
        inner.ctl = None;
        let iw = w - sum(&bo, a.is, a.ie);
        let top = bo[a.bs] + shift;
        let hd = self.bsize_def(b, cs).map(|h| (h - top - bo[a.be]).max(0.0));
        let frag = cs.frag.filter(|_| !st.scrolls() && st.contain & 1 == 0);
        let inf = self.layout_new(&inner, &Cs { fw: Some(iw), fh: hd, mp: cs.mp, frag: frag.map(|f| (f.0, f.1 + top)), ..Cs::new(iw, hd) });
        let h = self.bsize(b, cs, w, top + inf.bs(wm) + bo[a.be]);
        let mut asm = Asm::new(st);
        let base = inf.base.map(|x| (x.0 + top, x.1 + top));
        asm.v.push((li, ly, lf));
        asm.v.push((bo[a.is], top, bare(inf)));
        let mut f = self.make(b, FK::Box, w, h, asm, cs, base);
        // Gap in the border behind the legend: kept in rules
        let k = &f.kids[0];
        f.rules = vec![(Rect::new(k.x, k.y, k.f.w, k.f.h), over > 0.0)].into();
        f
    }
    fn legend_align(&self, l: &B) -> bool {
        l.node.is_some_and(|n| self.c.dom.attr(n, "align").is_some())
    }

    // ------------------------------------------------------------ columns
    /// `box-decoration-break: clone`: borders and padding repeated in each
    /// column. The content follows its own strip, shown piece by piece between them.
    fn cloned(&self, b: &Bx, cs: &Cs, bfc: &mut Bfc, bx: f32, by: f32) -> Option<Frag> {
        let st = &b.st;
        let (a, wm) = (Ax::of(st), st.wm);
        if self.solid(b) || !(matches!(st.display, Disp::Block | Disp::FlowRoot | Disp::ListItem | Disp::RootListItem) || st.display.is_flex() || st.display.is_grid()) {
            return None;
        }
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let (top, bot) = (bo[a.bs] + pa[a.bs], bo[a.be] + pa[a.be]);
        let round = st.radius.iter().any(|r| !r.0.is_zero() || !r.1.is_zero());
        if top + bot <= 0.0 && !round && st.bshadow.is_empty() && !st.bg.iter().any(|l| l.image != Img::None) {
            return None;
        }
        let fr = cs.frag?;
        // Does it fit in its column?
        {
            let mut z = (**st).clone();
            z.box_deco_clone = false;
            let mut x = share(b);
            let y = Rc::get_mut(&mut x).unwrap();
            y.kids = b.kids.clone();
            y.marker = b.marker.clone();
            y.st = Rc::new(z);
            let save = bfc.clone();
            let f = self.layout(&x, cs, bfc, bx, by);
            *bfc = save;
            let e = self.extent(&f, wm, false, None).max(f.bs(wm));
            if e <= Self::next_col(fr, 0.0) + 0.02 {
                return None;
            }
        }
        let start = bo[a.is] + pa[a.is];
        let w = self.isize(b, cs);
        let cw = (w - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie)).max(0.0);
        let own = matches!(sz(st, !wm.vertical()), Size::Len(_)) && !st.border_box;
        let hdef = self.bsize_def(b, cs).or(cs.fh).map(|h| {
            let mut c = (h - top - bot).max(0.0);
            if !own {
                // Height including edges: those of each column are deduced from it
                for _ in 0..crate::brk::col_at(fr, (h - 0.03).max(0.0)).0 - crate::brk::col_at(fr, 0.0).0 {
                    c -= top + bot
                }
            }
            c.max(0.0)
        });
        let mut inner = crate::boxes::clone(&share(b));
        inner.id = b.id | 1 << 44;
        inner.kids = b.kids.clone();
        inner.marker = None;
        inner.ctl = None;
        let block = !st.display.is_flex() && !st.display.is_grid();
        let mut z = (**st).clone();
        {
            let i = &self.c.init;
            if block {
                z.display = Disp::FlowRoot
            }
            z.box_deco_clone = false;
            z.border = i.border.clone();
            z.bimage = i.bimage.clone();
            z.padding = i.padding.clone();
            z.margin = i.margin.clone();
            z.radius = i.radius.clone();
            z.bg = i.bg.clone();
            z.bgc = i.bgc.clone();
            z.bshadow = i.bshadow.clone();
            z.outline = i.outline.clone();
            z.outline_auto = false;
            z.pos = i.pos.clone();
            z.float = i.float.clone();
            z.z = i.z.clone();
            z.opacity = 1.0;
            z.transform = i.transform.clone();
            (z.translate, z.rotate, z.scale, z.perspective) = (None, None, None, None);
            z.filter = i.filter.clone();
            z.backdrop = i.backdrop.clone();
            z.blend = i.blend.clone();
            z.mask = i.mask.clone();
            z.mask_border = i.mask_border.clone();
            z.clip_path = i.clip_path.clone();
            z.clip = None;
            z.contain = 0;
            z.aspect = None;
            z.border_box = false;
            (z.br_before, z.br_after) = (BreakK::Auto, BreakK::Auto);
            let (zero, none) = (i.min_w.clone(), i.max_w.clone());
            (z.min_w, z.min_h, z.max_w, z.max_h) = (zero.clone(), zero, none.clone(), none);
            (z.width, z.height) = (Size::Auto, Size::Auto);
            if let Some(h) = hdef {
                *(if wm.vertical() { &mut z.width } else { &mut z.height }) = Size::Len(LP::Px(h))
            }
        }
        inner.st = Rc::new(z);
        let ofr = (fr.0, fr.1 + top);
        // Outer column number i: start of the content and height, without and with the repeated edges
        let row = |i: usize, last: usize| -> (f32, f32) {
            let mut y = 0.0;
            for _ in 0..i {
                y = Self::next_col(ofr, y)
            }
            let mut e = Self::next_col(ofr, y);
            if i < last {
                e -= bot
            }
            if i > 0 && i <= last {
                y += top
            }
            (y, (e - y).max(1.0))
        };
        let lay = |last: usize| -> (f32, Rc<Frag>) {
            let n = last.min(60) + 2;
            let v: Vec<f32> = (0..n).map(|i| row(i, last).1).collect();
            let hb = crate::brk::band2(&v, false);
            (hb, self.layout_new(&inner, &Cs { fw: Some(cw), frag: Some((hb, 0.0)), ..Cs::new(cw, hdef) }))
        };
        let at = |hb: f32, y: f32| crate::brk::col_at((hb, 0.0), (y - 0.03).max(0.0)).0;
        let (hb, f) = lay(usize::MAX);
        let y = f.bs(wm);
        let last = at(hb, y);
        let (hb, f) = lay(last);
        let end = row(last, last).0 + y - crate::brk::col_n(hb, last).0;
        let used = at(hb, self.extent(&f, wm, true, Some(hb)).max(y)) + 1;
        let mut asm = Asm::new(st);
        let oofs: Vec<Oof> = f.oof.take().into_iter().collect();
        for i in 0..used {
            let (c0, ch) = crate::brk::col_n(hb, i);
            let mut ka = Asm::new(st);
            ka.v.push((0.0, -c0, bare(dup(&f))));
            let (kk, _) = ka.finish(cw, ch);
            let (pw, ph) = if wm.vertical() { (ch, cw) } else { (cw, ch) };
            let cf = Frag { void: None, cut: 0.0, bx: None, st: inner.st.clone(), k: FK::Col(c0, i == 0, i + 1 == used), w: pw, h: ph, kids: kk, bor: [0.0; 4], pad: [0.0; 4], base: None, oof: RefCell::default(), rules: Default::default(), bars: Default::default(), cborders: Default::default(), cellbg: Default::default(), end: Strut::default(), base_syn: false, hide: false, ink: Cell::new(Rect::ALL), up: Cell::new((0, std::ptr::null())), memo: Cell::new(u32::MAX) };
            let (kx, ky) = (cf.kids[0].x, cf.kids[0].y);
            for o in &oofs {
                let p = if !wm.vertical() { o.y } else if wm.flipped() { f.w - o.x } else { o.x };
                if crate::brk::col_at((hb, 0.0), p).0.min(used - 1) == i {
                    cf.oof.borrow_mut().push(Oof { x: o.x + kx, y: o.y + ky, ..o.clone() })
                }
            }
            asm.v.push((start, top + row(i, last).0, Rc::new(cf)))
        }
        let mut base = f.base.map(|x| (x.0 + top, x.1 + top));
        let mut h = self.bsize(b, cs, w, end + top + bot);
        if hdef.is_some() {
            h = end + top + bot
        }
        if let Some(m) = &b.marker {
            self.put_marker(b, m, &mut asm, 0.0, top, &mut base, &mut h, cs)
        }
        Some(self.make(b, FK::Box, w, h, asm, cs, base))
    }
    /// Pieces of a box whose edges are repeated in each column: (start, length) in the block direction.
    pub fn pieces(f: &Frag) -> Vec<(f32, f32)> {
        if !f.st.box_deco_clone || !matches!(f.k, FK::Box) || multicol(&f.st) && f.kids.iter().any(|k| k.f.bx.is_some() && matches!(k.f.k, FK::Box)) {
            return vec![];
        }
        let wm = f.st.wm;
        let a = Ax::of(&f.st);
        let (t, z) = (f.bor[a.bs] + f.pad[a.bs], f.bor[a.be] + f.pad[a.be]);
        let len = f.bs(wm);
        let v: Vec<(f32, f32)> = f.kids.iter().filter(|k| matches!(k.f.k, FK::Col(..))).map(|k| {
            let p = if !wm.vertical() { k.y } else if wm.flipped() { f.w - k.x - k.f.w } else { k.x };
            (p - t, k.f.bs(wm) + t + z)
        }).filter(|p| p.0 < len - t - 0.01).collect();
        // A real multi-column container has its columns side by side
        if v.len() < 2 || v.windows(2).any(|w| w[1].0 < w[0].0 + w[0].1 - 0.5) {
            return vec![];
        }
        let n = v.len();
        v.into_iter().enumerate().map(|(i, p)| if i + 1 == n { (p.0, len - p.0) } else { p }).collect()
    }
    pub fn col_gap(&self, st: &Style, w: f32) -> f32 {
        st.gap.1.as_ref().map(|g| g.get(w)).unwrap_or(st.font_size)
    }
    fn columns(&self, b: &Bx, cs: &Cs) -> Frag {
        let st = &b.st;
        let a = Ax::of(st);
        let wm = st.wm;
        let (bo, pa) = (self.border(b), self.padding(b, cs.mp));
        let w = self.isize(b, cs);
        let cw = (w - sum(&bo, a.is, a.ie) - sum(&pa, a.is, a.ie)).max(0.0);
        let (top, bot, start) = (bo[a.bs] + pa[a.bs], bo[a.be] + pa[a.be], bo[a.is] + pa[a.is]);
        let gap = self.col_gap(st, cw);
        let n = match (st.col_count, st.col_width) {
            (c, Some(w)) => {
                let k = ((cw + gap) / (w.max(1.0) + gap)).floor().max(1.0) as u32;
                c.map(|c| c.min(k)).unwrap_or(k)
            }
            (Some(c), None) => c,
            _ => 1,
        }
        .max(1);
        let colw = q(((cw - gap * (n - 1) as f32) / n as f32).max(0.0));
        // The height of a cell is only a minimum
        let hdef = self.bsize_def(b, cs).filter(|_| st.display != Disp::Cell).map(|h| (h - top - bot).max(0.0));
        // Height obtained from the aspect ratio: the columns stick to it too
        let hdef = hdef.or_else(|| self.ratio(b).filter(|_| cs.fh.is_none() && sz(st, !st.wm.vertical()).is_auto()).map(|(r, bb)| (self.ratio_bs(b, self.isize(b, cs), r, bb, &bo, &pa) - top - bot).max(0.0)));
        let hmax = {
            let m = self.clamp_bs(b, 1e7, cs, None);
            if m < 1e6 { Some((m - top - bot).max(0.0)) } else { None }
        };
        let limit = match (hdef, hmax) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (a, b) => a.or(b),
        };
        // Imposed height of the columns, and rows of columns
        let rowh = st.col_height.or(if st.col_wrap == 1 { hdef } else { None });
        let wrap = (st.col_wrap == 1 || (st.col_wrap == 0 && rowh.is_some())) && rowh.is_some();
        let rgap = if wrap || st.col_wrap == 1 { st.gap.0.as_ref().map(|g| g.get(hdef.unwrap_or(0.0))).unwrap_or(st.font_size) } else { 0.0 };
        // In columns: one row per outer column
        let ofr2 = cs.frag.map(|f| (f.0, f.1 + top));
        let ofr = cs.frag.filter(|_| rowh.is_none() && !st.scrolls() && st.contain & 1 == 0).map(|f| (f.0, f.1 + top));
        // Rows of imposed height: start of the current row
        let rs = std::cell::Cell::new(0f32);
        let rfr = cs.frag.filter(|_| wrap && !st.scrolls() && st.contain & 1 == 0).map(|f| (f.0, f.1 + top));
        let after = |s: f32, h: f32| -> f32 {
            let c = s + (h + rgap).max(1.0);
            let Some(fr) = rfr else { return c };
            let e = Self::next_col(fr, (s + h.max(1.0) - 0.03).max(0.0));
            if c >= e - 0.02 || c + h > e + 0.02 { e } else { c }
        };
        // The row where y falls
        let row_of = |y: f32, h: f32| -> f32 {
            let mut s = rs.get();
            for _ in 0..4000 {
                let n = after(s, h);
                if n > y + 0.01 {
                    break;
                }
                s = n
            }
            s
        };
        // Row r of a piece placed at y0: place, height, and is it the last possible one?
        let row_at = |y0: f32, r: usize| -> (f32, f32, bool) {
            const INF: f32 = 1e7;
            let left = limit.map(|l| (l - y0).max(0.0));
            if let Some(h) = rowh {
                return if wrap {
                    // The rows follow a fixed step; when broken by the outer columns, they go to the next one
                    let hh = h.max(1.0);
                    let mut s = row_of(y0, h);
                    let mut y = y0.max(s);
                    if y >= s + hh - 0.01 {
                        s = after(s, h);
                        y = s
                    }
                    let mut r = r;
                    if rfr.is_none() && r > 0 {
                        return (s + r as f32 * (h + rgap).max(1.0), hh, false);
                    }
                    loop {
                        let e = s + hh;
                        let z = rfr.map(|f| Self::next_col(f, y)).unwrap_or(e).min(e);
                        if r == 0 {
                            return (y, z - y, false);
                        }
                        r -= 1;
                        y = z;
                        if y >= e - 0.01 {
                            s = after(s, h);
                            y = s
                        }
                    }
                } else { (y0, left.map(|l| l.min(h)).unwrap_or(h), true) };
            }
            let Some(fr) = ofr else { return (y0, left.unwrap_or(INF), true) };
            let mut y = y0;
            for _ in 0..r {
                y = Self::next_col(fr, y)
            }
            let c = crate::brk::col_at(fr, y);
            let h = c.1 + c.2 - fr.1 - y;
            match left {
                Some(l) if y0 + l <= y + h + 0.01 => (y, (y0 + l - y).max(1.0), true),
                _ => (y, h, false),
            }
        };
        // The content is cut into pieces by the elements that span the columns
        let mut segs: Vec<(Vec<B>, Option<B>)> = vec![];
        // Boxes of given height cut by such an element: pieces, height to share
        let mut cutb: Vec<(Vec<u64>, f32)> = vec![];
        fn split(l: &L, kids: &[B], out: &mut Vec<(Vec<B>, Option<B>)>, ph: Option<f32>, cutb: &mut Vec<(Vec<u64>, f32)>) {
            let mut cur = vec![];
            for k in kids {
                if k.st.col_span && !k.oof() && !k.floating() && !k.inline_level() {
                    out.push((std::mem::take(&mut cur), Some(k.clone())));
                    continue;
                }
                if !k.oof() && !k.floating() && matches!(k.k, K::Box) && !bfc_root(k) && !L::fixed_cb(&k.st) && has_span(k) {
                    let mut sub = vec![];
                    split(l, &k.kids, &mut sub, None, cutb);
                    let m = sub.len();
                    let given = match sz(&k.st, !k.st.wm.vertical()) {
                        Size::Len(v) if v.has_pct() => ph.map(|p| v.get(p)),
                        Size::Len(v) => Some(v.get(0.0)),
                        _ => None,
                    }
                    .map(|v| {
                        let a = Ax::of(&k.st);
                        let (bo, pa) = (l.border(k), l.padding(k, 0.0));
                        if k.st.border_box { (v - sum(&bo, a.bs, a.be) - sum(&pa, a.bs, a.be)).max(0.0) } else { v }
                    });
                    let mut ids = vec![];
                    for (i, (s, sp)) in sub.into_iter().enumerate() {
                        let mut x = crate::boxes::clone(k);
                        let mut n = l.mmc.borrow().len() as u64 + (1 << 42) + i as u64 * 7919 + k.id * 104729;
                        std::mem::swap(&mut x.id, &mut n);
                        x.kids = s;
                        ids.push(x.id);
                        let mut z = (*x.st).clone();
                        let a = Ax::of(&z);
                        let cut = !z.box_deco_clone;
                        if i > 0 && cut {
                            z.border[a.bs].w = 0.0;
                            z.padding[a.bs] = LP::ZERO;
                            z.margin[a.bs] = Size::Len(LP::ZERO)
                        }
                        if i + 1 < m && cut {
                            z.border[a.be].w = 0.0;
                            z.padding[a.be] = LP::ZERO;
                            z.margin[a.be] = Size::Len(LP::ZERO)
                        }
                        x.st = Rc::new(z);
                        if !(x.kids.is_empty() && i > 0 && m > 1 && given.is_none()) {
                            cur.push(Rc::new(x))
                        }
                        if let Some(sp) = sp {
                            out.push((std::mem::take(&mut cur), Some(sp)))
                        }
                    }
                    if let Some(h) = given.filter(|_| m > 1) {
                        cutb.push((ids, h))
                    }
                    continue;
                }
                cur.push(k.clone())
            }
            out.push((cur, None))
        }
        if b.has_lines() {
            segs.push((b.kids.clone(), None))
        } else {
            split(self, &b.kids, &mut segs, hdef, &mut cutb)
        }
        let mut eaten: crate::hash::HashMap<u64, f32> = Default::default();
        /// Gives each piece what remains of the height of its box.
        fn share_h(kids: &mut [B], cutb: &[(Vec<u64>, f32)], eaten: &crate::hash::HashMap<u64, f32>) {
            let n = kids.len();
            for i in 0..n {
                if i > 0 && i + 1 < n {
                    continue;
                }
                let mut x = crate::boxes::clone(&kids[i]);
                if let Some((p, c)) = cutb.iter().find_map(|c| c.0.iter().position(|j| *j == x.id).map(|p| (p, c))) {
                    let left = (c.1 - c.0[..p].iter().filter_map(|j| eaten.get(j)).sum::<f32>()).max(0.0);
                    let mut z = (*x.st).clone();
                    let v = z.wm.vertical();
                    let len = Size::Len(LP::Px(left));
                    let last = p + 1 == c.0.len();
                    z.border_box = false;
                    let (h, m) = if v { (&mut z.width, &mut z.max_w) } else { (&mut z.height, &mut z.max_h) };
                    if last { *h = len } else { (*h, *m) = (Size::Auto, len) }
                    x.st = Rc::new(z)
                }
                share_h(&mut x.kids, cutb, eaten);
                kids[i] = Rc::new(x)
            }
        }
        fn eat(f: &Frag, cutb: &[(Vec<u64>, f32)], eaten: &mut crate::hash::HashMap<u64, f32>, d: usize) {
            for k in &f.kids {
                if let Some(b) = k.f.bx.as_ref().filter(|_| matches!(k.f.k, FK::Box)) {
                    if cutb.iter().any(|c| c.0.contains(&b.id)) {
                        let a = Ax::of(&k.f.st);
                        eaten.insert(b.id, k.f.bs(k.f.st.wm) - sum(&k.f.bor, a.bs, a.be) - sum(&k.f.pad, a.bs, a.be));
                    }
                }
                if d < 40 && matches!(k.f.k, FK::Box | FK::Bare) {
                    eat(&k.f, cutb, eaten, d + 1)
                }
            }
        }
        let mut asm = Asm::new(st);
        let mut y = 0f32;
        let mut base = None;
        let mut bars = vec![];
        let mut thru: Vec<(usize, Vec<(f32, f32)>, Vec<(usize, usize, usize, usize)>)> = vec![];
        let mut parts: Vec<(usize, Vec<(f32, f32)>, Vec<(usize, usize, usize, usize)>)> = vec![];
        let ns = segs.len();
        let mut s = Strut::default();
        for (si, (kids, span)) in segs.into_iter().enumerate() {
            if !kids.is_empty() {
                y += s.sum();
                s = Strut::default();
                let mut inner = crate::boxes::clone(&share(b));
                inner.id = (b.id | 1 << 41) + ((si as u64) << 45);
                inner.kids = kids;
                if !cutb.is_empty() {
                    share_h(&mut inner.kids, &cutb, &eaten)
                }
                let mut is = Style::child_of(st, &self.c.init);
                is.display = Disp::FlowRoot;
                is.wm = st.wm;
                is.dir = st.dir;
                inner.st = Rc::new(is);
                inner.node = None;
                inner.marker = None;
                inner.ctl = None;
                let nn = n as usize;
                let y1 = y;
                let run = |h: Option<f32>| -> Rc<Frag> {
                    let c = Cs { ctrim: (st.box_trim.0 || cs.ctrim.0, st.box_trim.1 || cs.ctrim.1), trim: ((st.box_trim.0 || cs.trim.0) && si == 0, (st.box_trim.1 || cs.trim.1) && si + 1 == ns), fw: Some(colw), frag: h.map(|h| (h, 0.0)), ph: hdef, ..Cs::new(colw, if hdef.is_some() { hdef.map(|h| (h - y1).max(0.0)) } else { None }) };
                    self.layout_new(&inner, &c)
                };
                let count = |f: &Frag, h: f32, abs: bool| -> usize {
                    let e = self.extent(f, wm, abs, Some(h));
                    let c = crate::brk::col_at((h, 0.0), (e - 0.03).max(0.0));
                    c.0 + 1
                };
                let balance = !st.col_fill_auto || self.probe.get() && cs.frag.is_none() && limit.is_none() && rowh.is_none() || (si + 1 < ns);
                let bounded = row_at(y, 0).1 < 1e6;
                let mut k = 0usize;
                let mut solo = 0f32;
                let late = Cell::new(0f32);
                let mut f;
                let mut hb;
                if bounded {
                    // All rows full: how many are needed?
                    let fill = |y: f32| -> (usize, f32, Rc<Frag>) {
                        let mut k = 0;
                        loop {
                            let r = row_at(y, k);
                            let mut v = vec![];
                            for r in 0..k {
                                v.resize(v.len() + nn, row_at(y, r).1)
                            }
                            v.push(r.1);
                            let hb = crate::brk::band(&v);
                            self.viol.set(false);
                            let f = run(Some(hb));
                            let u = count(&f, hb, false);
                            let low = !r.2 && k < 400 && !crate::brk::avoid(st.br_before) && rfr.is_none() && {
                                let n = row_at(y, k + 1);
                                n.1 > r.1 + 0.02 && (self.viol.get() || self.tallest(&f, wm, 0.0) > r.1 + 0.02)
                            };
                            // First content too tall: larger outer columns would avoid it
                            if k == 0 && !r.2 && ofr.is_some() && late.get() == 0.0 {
                                let need = self.tallest(&f, wm, 0.0) - r.1;
                                late.set(if need > 0.02 { need } else { 0.0 })
                            }
                            if low {
                                k += 1;
                                continue;
                            }
                            if r.2 || u <= (k + 1) * nn || k > 400 {
                                return (k, hb, f);
                            }
                            // Rows of the same height: go straight to the right one
                            k = if wrap && k > 0 && rfr.is_none() { ((u - 1) / nn).max(k + 1) } else { k + 1 }
                        }
                    };
                    (k, hb, f) = fill(y);
                    if let Some(fr) = ofr {
                        // Nothing fitted in the first row: everything leaves for the next column
                        let r0 = row_at(y, 0);
                        if !r0.2 && crate::brk::within(fr, y) > 0.0 && self.head_at(&f, wm).is_some_and(|l| l >= r0.1 - 0.02) {
                            y = r0.0 + r0.1;
                            // With something above, this move is an ordinary break
                            let own = cs.frag.is_some_and(|c| crate::brk::within(c, 0.0) < 0.02);
                            let was = late.replace(0.0);
                            (k, hb, f) = fill(y);
                            if own {
                                late.set(was)
                            }
                        }
                    }
                } else {
                    f = run(None);
                    hb = 0.0;
                    if !balance {
                        // Nothing limits the height: everything fits in one column, except for forced breaks
                        let v = self.fills(&run(Some(crate::brk::band(&[1e6]))), wm, crate::brk::band(&[1e6]));
                        solo = v.into_iter().fold(0.02, f32::max);
                        hb = crate::brk::band(&[solo]);
                        f = run(Some(hb))
                    }
                }
                let bands = |k: usize, h: f32| -> f32 {
                    let mut v = vec![];
                    for r in 0..k {
                        v.resize(v.len() + nn, row_at(y, r).1)
                    }
                    v.push(h);
                    crate::brk::band(&v)
                };
                // Rows with forced breaks: each one has the height of its own columns
                let rows = wrap || st.col_wrap == 1 && !bounded;
                let mut plan: Vec<(f32, f32)> = vec![];
                if rows && balance && rfr.is_none() && ofr.is_none() && inner.kids.iter().any(|k| has_forced(k, 0)) {
                    let big = crate::brk::band(&[1e6]);
                    let v = self.fills(&run(Some(big)), wm, big);
                    let most = rowh.unwrap_or(1e6);
                    if v.len() > nn && v.iter().take((v.len() - 1) / nn * nn).all(|h| *h <= most + 0.01) {
                        let mut t = y;
                        for c in v.chunks(nn) {
                            let mut n = vec![1f32; c.len()];
                            for _ in c.len()..nn {
                                let i = (0..c.len()).max_by(|a, b| (c[*a] / n[*a]).total_cmp(&(c[*b] / n[*b])).then(b.cmp(a))).unwrap();
                                n[i] += 1.0
                            }
                            let x = c.iter().zip(&n).map(|(c, n)| c / n).fold(1.0, f32::max).min(most.max(1.0));
                            plan.push((t, x));
                            t += rowh.unwrap_or(x) + rgap
                        }
                        k = plan.len() - 1;
                        let hs: Vec<f32> = plan.iter().enumerate().flat_map(|(r, p)| std::iter::repeat_n(p.1, if r < k { nn } else { 1 })).collect();
                        hb = crate::brk::band(&hs);
                        f = run(Some(hb))
                    }
                }
                let wrap = wrap || !plan.is_empty();
                let row_at = |y0: f32, r: usize| plan.get(r).map_or_else(|| row_at(y0, r), |p| (p.0, p.1, false));
                let lastr = row_at(y, k);
                let avail = bounded.then_some(lastr.1);
                let mut h = if solo > 0.0 { solo } else { lastr.1 };
                if balance && plan.is_empty() {
                    let done = if k > 0 { crate::brk::col_n(hb, k * nn).0 } else { 0.0 };
                    let (tot, tall) = if k > 0 {
                        ((self.extent(&f, wm, true, Some(hb)) - done).max(0.0), self.tallest(&f, wm, done))
                    } else {
                        let was = self.probe.replace(true);
                        let whole = run(None);
                        self.probe.set(was);
                        let t = self.extent(&whole, wm, true, None);
                        (t, self.tallest(&whole, wm, -1e6).min(t))
                    };
                    let up = |x: f32| ((x * 64.0 - 0.01).ceil() / 64.0).max(1.0 / 64.0);
                    let mut lo = up((tot / n as f32).max(tall));
                    let mut most = (k + 1) * nn;
                    if inner.kids.iter().any(|k| has_forced(k, 0)) {
                        // Forced breaks: each run has its height, the free breaks go to the tallest ones
                        let hb = bands(k, 1e6);
                        let f = run(Some(hb));
                        let mut v = self.fills(&f, wm, hb);
                        v.drain(..(k * nn).min(v.len()));
                        if v.len() > 1 {
                            most = most.max(k * nn + v.len());
                            let mut c = vec![1f32; v.len()];
                            for _ in v.len()..nn {
                                let i = (0..v.len()).max_by(|a, b| (v[*a] / c[*a]).total_cmp(&(v[*b] / c[*b])).then(b.cmp(a))).unwrap();
                                c[i] += 1.0
                            }
                            lo = v.iter().zip(&c).map(|(v, c)| v / c).fold(tall, f32::max).max(1.0 / 64.0)
                        }
                    }
                    if let Some(m) = avail {
                        lo = lo.min(m.max(1.0))
                    }
                    h = lo;
                    self.short.set(f32::MAX);
                    self.short_top.set(f32::MAX);
                    hb = bands(k, h);
                    let out = self.tied.replace(false);
                    f = run(Some(hb));
                    let mut tries = 0;
                    while tot > 0.0 && (self.tied.replace(false) || count(&f, hb, true) > most
                        // Nothing allows a break before the very first content
                        || k == 0 && self.head_at(&f, wm).is_some_and(|l| l >= h - 0.02)) && avail.is_none_or(|m| h < m) && tries < 400 {
                        let top = self.short_top.replace(f32::MAX);
                        let step = self.shortage(&f, wm, hb, k * nn).map_or(f32::MAX, |s| s.min(top)).min(self.short.replace(f32::MAX));
                        let mut next = if step < 1e6 { up(h + step.max(1.0 / 64.0)) } else { (h + 0.97).ceil() };
                        if let Some(m) = avail {
                            next = next.min(m.max(1.0))
                        }
                        h = next;
                        hb = bands(k, h);
                        f = run(Some(hb));
                        tries += 1
                    }
                    // Too few lines here do not enlarge the outer columns
                    if ofr.is_some() {
                        self.tied.set(out)
                    }
                }
                if late.get() > 0.0 {
                    self.short.set(self.short.get().min(late.get()));
                    self.tied.set(true)
                }
                if !cutb.is_empty() {
                    eat(&f, &cutb, &mut eaten, 0)
                }
                let used = count(&f, hb, true);
                let col = |i: usize| crate::brk::col_n(hb, i);
                // Row of a column: what goes past the last row is added to it
                let place = |i: usize| -> (usize, f32) {
                    let r = i / nn;
                    if r <= k { (i % nn, row_at(y, r).0) } else if lastr.2 || !wrap { (i - k * nn, lastr.0) } else { (i % nn, row_at(y, r).0) }
                };
                let kr = if wrap { ((used - 1) / nn).max(k) } else { k };
                let endc = used.max(kr * nn + 1);
                let rest = (self.extent(&f, wm, true, Some(hb)) - col(kr * nn).0).max(0.0).min(h);
                let one = endc <= kr * nn + 1;
                let last_h = if rowh.is_some() && (wrap || !balance) && si + 1 == ns { if rowh.is_some_and(|h| h < 1.0) { 0.0 } else if plan.is_empty() { lastr.1 } else { rowh.unwrap_or(0.0) } } else if balance { if one && limit.is_none() { rest } else { h } } else if hdef.is_none() && one { rest } else { h };
                let seg_h = row_at(y, kr).0 - y + last_h;
                if base.is_none() {
                    // Brought back to the column where it falls
                    let p = |x: f32| {
                        let c = crate::brk::col_at((hb, 0.0), x);
                        x - c.1 + top + place(c.0).1
                    };
                    // First baseline: the highest of all the columns
                    fn first(f: &Frag, wm: Wm, o: f32, d: u32, v: &mut Vec<f32>) {
                        for k in &f.kids {
                            let o = o + if !wm.vertical() { k.y } else if wm.flipped() { f.w - k.x - k.f.w } else { k.x };
                            if let (FK::Line, Some(b)) = (&k.f.k, k.f.base) {
                                v.push(o + b.0)
                            } else if d < 20 && k.f.st.wm == wm && !k.f.bx.as_ref().is_some_and(|b| b.oof() || b.floating()) {
                                first(&k.f, wm, o, d + 1, v)
                            }
                        }
                    }
                    let mut v = vec![];
                    first(&f, wm, 0.0, 0, &mut v);
                    base = f.base.map(|x| (v.iter().fold(p(x.0), |a, b| a.min(p(*b))), p(x.1)))
                }
                let oofs: Vec<Oof> = f.oof.take().into_iter().collect();
                for i in 0..used {
                    let (c0, ch) = col(i);
                    let mut ka = Asm::new(st);
                    ka.v.push((0.0, -c0, bare(dup(&f))));
                    let (kk, _) = ka.finish(colw, ch);
                    let (pw, ph) = if wm.vertical() { (ch, colw) } else { (colw, ch) };
                    let cf = Frag { void: None, cut: 0.0, bx: None, st: inner.st.clone(), k: FK::Col(c0, i == 0, i + 1 == used), w: pw, h: ph, kids: kk, bor: [0.0; 4], pad: [0.0; 4], base: None, oof: RefCell::default(), rules: Default::default(), bars: Default::default(), cborders: Default::default(), cellbg: Default::default(), end: Strut::default(), base_syn: false, hide: false, ink: Cell::new(Rect::ALL), up: Cell::new((0, std::ptr::null())), memo: Cell::new(u32::MAX) };
                    // Each positioned box starts from the column where its place falls
                    let (kx, ky) = (cf.kids[0].x, cf.kids[0].y);
                    for o in &oofs {
                        let v = wm.vertical();
                        let p = if !v { o.y } else if wm.flipped() { f.w - o.x } else { o.x };
                        let al = if !v { o.ay } else if wm.flipped() { 2 - o.ax } else { o.ax };
                        let lead = if al == 0 { 0.0 } else {
                            let c = self.child_cs(st, &o.bx.st, colw, None, None);
                            let b = self.layout_new(&o.bx, &Cs { shrink: true, ..c }).bs(wm);
                            if al == 2 { b } else { b / 2.0 }
                        };
                        let c = crate::brk::col_at((hb, 0.0), p - lead).0.min(used - 1);
                        if c == i {
                            cf.oof.borrow_mut().push(Oof { x: o.x + kx, y: o.y + ky, ..o.clone() })
                        }
                    }
                    let (ci, ry) = place(i);
                    asm.v.push((start + ci as f32 * (colw + gap), top + ry, Rc::new(cf)));
                }
                if crate::gaps::any(st) {
                    let nr = kr + 1;
                    let nc = if st.col_count.is_none() && st.gaps.ax[0].vis == 1 { used.min(nn) } else if wrap || !lastr.2 { nn } else { used.saturating_sub(k * nn).max(nn) };
                    // The last rule goes to the bottom of a block of known height
                    let low = if si + 1 == ns && !wrap && hdef.is_some() { row_at(y, kr).1.max(last_h) } else { last_h };
                    let rows: Vec<(f32, f32)> = (0..nr).map(|r| { let a = row_at(y, r); (a.0, if r < kr { a.1 } else { low }) }).collect();
                    let it: Vec<_> = (0..used).map(|i| (place(i).0, 1, (i / nn).min(kr), 1)).collect();
                    parts.push((nc, rows, it))
                }
                y += seg_h
            }
            if let Some(sp) = span {
                let ma = self.margin(&sp.st, cw);
                s.add(ma[a.bs]);
                y += s.sum();
                let c = Cs { stretch: !matches!(sp.st.display, Disp::Table), ..self.child_cs(st, &sp.st, cw, hdef, None) };
                let mut f = self.layout_new(&sp, &c);
                if let Some(h) = rowh.filter(|_| wrap) {
                    // No room in the row: the next one
                    let s0 = row_of(y, h);
                    if y > s0 + 0.01 && y + f.bs(wm) > s0 + h + 0.01 {
                        y = after(s0, h)
                    }
                    rs.set(row_of(y, h))
                }
                if let Some(fr) = ofr {
                    if y > 0.0 && crate::brk::edge(&sp, true).0 && crate::brk::within(fr, y) > 0.0 {
                        y = Self::next_col(fr, y)
                    }
                    let h = f.bs(wm);
                    let auto = sz(&sp.st, !wm.vertical()).is_auto();
                    let (y2, g) = self.lay_brk(&sp, wm, fr, y, h, auto, false, &f, &|b, at| self.layout_new(&sp, &Cs { frag: at, fh: if auto { b } else { None }, ..c }));
                    y = y2;
                    f = g
                }
                let wsp = f.is(wm);
                let (sa, ea) = (sp.st.margin[a.is].is_auto(), sp.st.margin[a.ie].is_auto());
                let free = cw - wsp - ma[a.is] - ma[a.ie];
                let i = match (sa, ea) {
                    (true, true) => q(free / 2.0).max(0.0),
                    (true, false) => free,
                    _ => ma[a.is],
                };
                if base.is_none() {
                    base = f.base.map(|x| (x.0 + top + y, x.1 + top + y))
                }
                let h = f.bs(wm);
                asm.v.push((start + i, top + y, f));
                y += h;
                s = Strut::default();
                s.add(ma[a.be])
            }
        }
        y += s.sum();
        // Rules of all the gaps: as many as in the part that has the most columns
        let most = parts.iter().map(|s| s.0).max().filter(|_| st.gaps.ax[0].vis == 1);
        let mut last: Option<f32> = None;
        for (nc, rows, it) in parts {
            let cols: Vec<(f32, f32)> = (0..most.unwrap_or(nc)).map(|i| (i as f32 * (colw + gap), colw)).collect();
            let mut gs = (**st).clone();
            let g = Rc::make_mut(&mut gs.gaps);
            if g.ax[0].brk == 0 {
                g.ax[0].brk = 2
            }
            // Pieces that join at the crossings are a single rule
            if g.ax[1].brk == 0 || g.ax[1].inset[2].is_none() && g.ax[1].inset[3].is_none() {
                g.ax[1].brk = 1
            }
            if g.ax[0].vis == 0 {
                g.ax[0].vis = 3
            }
            let mut l = crate::gaps::grid(&gs, &cols, &rows, [0.0, 0.0], &it, &crate::gaps::cut(ofr2), Some(rowh.unwrap_or(0.0)));
            if gs.gaps.ax[0].brk == 1 {
                // Uninterrupted rules: they go through the elements that cover all the columns
                l.retain(|b| b.ax == 1);
                thru.push((nc, rows, it))
            } else if most.is_some() {
                // Beyond the columns of the box, no heading interrupts the rules
                if let (Some(e), Some(t)) = (last, rows.first().map(|r| r.0)) {
                    l.iter_mut().filter(|b| b.ax == 0 && b.pos > cw && (b.a - t).abs() < 0.02).for_each(|b| b.a = e)
                }
                last = rows.last().map(|r| r.0 + r.1)
            }
            bars.extend(l)
        }
        if let Some(nc) = thru.iter().map(|t| t.0).max() {
            let cols: Vec<(f32, f32)> = (0..nc).map(|i| (i as f32 * (colw + gap), colw)).collect();
            let (mut rows, mut it) = (vec![], vec![]);
            for (_, r, u) in thru {
                it.extend(u.iter().map(|i| (i.0, 1, rows.len() + i.2, 1)));
                rows.extend(r)
            }
            let mut gs = (**st).clone();
            let g = Rc::make_mut(&mut gs.gaps);
            if g.ax[0].vis == 0 {
                g.ax[0].vis = 3
            }
            let mut l = crate::gaps::grid(&gs, &cols, &rows, [0.0, 0.0], &it, &crate::gaps::cut(ofr2), Some(rowh.unwrap_or(0.0)));
            for b in &mut l {
                if let Some(k) = rows.iter().position(|r| r.0 == b.a).filter(|k| *k > 0) {
                    b.a = rows[k - 1].0 + rows[k - 1].1
                }
            }
            l.retain(|b| b.ax == 0);
            if st.gaps.over { bars.extend(l) } else { bars.splice(0..0, l); }
        }
        let h = self.bsize(b, cs, w, y.max(0.0) + top + bot);
        if st.display == Disp::Cell && cs.fh.is_some() && ofr.is_none() {
            // Like the content of an ordinary cell
            let free = h - top - bot - y.max(0.0);
            let d = match (self.cell_asc.get(), &st.valign) {
                (Some(x), _) => (x - base.map_or(top + y, |b: (f32, f32)| b.0)).max(0.0),
                (_, VAlign::Middle) => q(free / 2.0).max(0.0),
                (_, VAlign::Bottom) => free.max(0.0),
                _ => 0.0,
            };
            asm.v.iter_mut().for_each(|x| x.1 += d);
            asm.oof.iter_mut().for_each(|x| x.1 += d);
            base = base.map(|(p, q)| (p + d, q + d))
        }
        if let Some(m) = &b.marker {
            let mut hh = h;
            self.put_marker(b, m, &mut asm, 0.0, top, &mut base, &mut hh, cs)
        }
        let mut f = self.make(b, FK::Box, w, h, asm, cs, base);
        self.put_bars(&mut f, st, bars, start, top);
        f
    }
    /// Extent of the content in the block direction (overflow included).
    fn extent(&self, f: &Frag, wm: Wm, abs: bool, band: Option<f32>) -> f32 {
        fn go(l: &L, f: &Frag, wm: Wm, o: f32, m: &mut f32, depth: u32, abs: bool, band: Option<f32>) {
            let tall = depth > 0 && (matches!(f.k, FK::Line) || f.bx.as_ref().is_some_and(|b| l.mono(b, wm)));
            let e = o + band.filter(|_| tall).map(|b| crate::brk::taken((b, 0.0), o, f.bs(wm))).unwrap_or(f.bs(wm));
            if !matches!(f.k, FK::Bare) || depth == 0 {
                *m = m.max(e)
            }
            if tall && band.is_some() || (if wm.vertical() { f.st.ovx } else { f.st.ovy } != Overflow::Visible && depth > 0 && matches!(f.k, FK::Box)) || matches!(f.k, FK::Col(..)) || depth > 40 {
                return;
            }
            for k in &f.kids {
                if !abs && k.f.st.is_abs() && matches!(k.f.k, FK::Box | FK::Repl) {
                    continue;
                }
                if k.f.bx.as_ref().is_some_and(|b| b.floating() && false) {
                    continue;
                }
                let b = if wm.vertical() { if wm.flipped() { f.w - k.x - k.f.w } else { k.x } } else { k.y };
                if matches!(k.f.k, FK::Text(_)) {
                    continue;
                }
                go(l, &k.f, wm, o + b, m, depth + 1, abs, band)
            }
        }
        let mut m = 0.0;
        go(self, f, wm, 0.0, &mut m, 0, abs, band);
        m
    }
    /// Filled height in each column.
    fn fills(&self, f: &Frag, wm: Wm, hb: f32) -> Vec<f32> {
        fn go(f: &Frag, wm: Wm, o: f32, hb: f32, v: &mut Vec<f32>) {
            for k in &f.kids {
                if k.f.st.is_abs() || matches!(k.f.k, FK::Text(_)) {
                    continue;
                }
                let b = o + if wm.vertical() { if wm.flipped() { f.w - k.x - k.f.w } else { k.x } } else { k.y };
                let e = b + k.f.bs(wm);
                if !matches!(k.f.k, FK::Bare) {
                    let c = crate::brk::col_at((hb, 0.0), (e - 0.03).max(0.0));
                    if v.len() <= c.0 {
                        v.resize(c.0 + 1, 0.0)
                    }
                    v[c.0] = v[c.0].max(e - c.1)
                }
                if !matches!(k.f.k, FK::Line | FK::Repl | FK::Col(..)) {
                    go(&k.f, wm, b, hb, v)
                }
            }
        }
        let mut v = vec![0.0];
        go(f, wm, 0.0, hb, &mut v);
        v
    }
    /// Tallest unbreakable piece.
    fn tallest(&self, f: &Frag, wm: Wm, from: f32) -> f32 {
        self.tallest_in(f, wm, from, false)
    }
    /// `inner`: in columns inside columns, each line counts alone.
    fn tallest_in(&self, f: &Frag, wm: Wm, from: f32, inner: bool) -> f32 {
        let mut m = 0f32;
        // The first lines and the last ones of a text stay together
        let lines: Vec<(f32, f32)> = f.kids.iter().filter(|k| matches!(k.f.k, FK::Line)).map(|k| (if wm.vertical() { if wm.flipped() { f.w - k.x - k.f.w } else { k.x } } else { k.y }, k.f.bs(wm))).collect();
        if let (Some(l), true) = (lines.last().filter(|_| !inner), lines.first().is_some_and(|l| from - l.0 <= 0.02)) {
            let n = lines.len();
            let (o, w) = ((f.st.orphans as usize).clamp(1, n), (f.st.widows as usize).min(n));
            // Too few lines for both rules: those of the start come first
            let w = if n <= w { n } else { w.min(n - o) };
            m = m.max(lines[o - 1].0 + lines[o - 1].1 - lines[0].0);
            if w > 0 {
                m = m.max(l.0 + l.1 - lines[n - w].0)
            }
        }
        // Run of unbreakable pieces that nothing allows to separate
        let (mut run, mut tied) = (0f32, false);
        for k in &f.kids {
            let at = from - if wm.vertical() { if wm.flipped() { f.w - k.x - k.f.w } else { k.x } } else { k.y };
            let solid = match &k.f.k {
                FK::Line | FK::Repl => true,
                FK::Box => k.f.bx.as_ref().is_some_and(|b| self.solid2(b, wm)),
                _ => false,
            };
            if solid && at > 0.02 {
                continue;
            }
            if solid {
                let a = Ax::new(wm, Dir::Ltr);
                let ma = if k.f.bx.as_ref().is_some_and(|b| b.floating()) { self.margin(&k.f.st, 0.0) } else { [0.0; 4] };
                let h = k.f.bs(wm) + ma[a.bs] + ma[a.be];
                let flow = k.f.bx.as_ref().is_some_and(|b| !b.floating());
                run = if flow && (tied || crate::brk::avoid(k.f.st.br_before)) { run + h } else { h };
                tied = flow && crate::brk::avoid(k.f.st.br_after);
                m = m.max(run)
            } else if !k.f.st.is_abs() {
                (run, tied) = (0.0, false);
                m = m.max(self.tallest_in(&k.f, wm, at, inner || matches!(k.f.k, FK::Col(..))))
            }
        }
        m
    }
    /// How much to enlarge the columns for something to change.
    fn shortage(&self, f: &Frag, wm: Wm, h: f32, from: usize) -> Option<f32> {
        // For each piece placed at the top of a column, what was missing in the previous one
        fn go(l: &L, f: &Frag, wm: Wm, o: f32, h: f32, from: usize, prev: &mut f32, best: &mut f32) {
            for k in &f.kids {
                let b = o + if wm.vertical() { if wm.flipped() { f.w - k.x - k.f.w } else { k.x } } else { k.y };
                if matches!(k.f.k, FK::Col(..)) {
                    *prev = prev.max(b + k.f.bs(wm));
                    continue;
                }
                let leaf = matches!(k.f.k, FK::Line | FK::Repl) || k.f.bx.as_ref().is_some_and(|b| l.solid2(b, wm)) || k.f.kids.is_empty();
                if leaf {
                    let e = b + k.f.bs(wm);
                    let c = crate::brk::col_at((h, 0.0), b);
                    let p = crate::brk::col_at((h, 0.0), (*prev - 0.03).max(0.0));
                    if c.0 > p.0 && b - c.1 < 0.02 {
                        let left = p.1 + p.2 - *prev;
                        let need = k.f.bs(wm) - left;
                        if need > 0.0 && p.0 >= from {
                            *best = best.min(need)
                        }
                    } else if e > c.1 + c.2 && c.0 >= from {
                        let need = e - c.1 - c.2;
                        *best = best.min(if b - c.1 > 0.02 { need } else { 1f32.max(need / 16.0) })
                    }
                    *prev = prev.max(e)
                } else {
                    go(l, &k.f, wm, b, h, from, prev, best)
                }
            }
        }
        let (mut p, mut b) = (0.0, f32::MAX);
        go(self, f, wm, 0.0, h, from, &mut p, &mut b);
        (b < f32::MAX).then_some(b)
    }
    /// Place of the very first unbreakable content.
    fn head_at(&self, f: &Frag, wm: Wm) -> Option<f32> {
        let mut best = None;
        for k in &f.kids {
            if k.f.st.is_abs() || matches!(k.f.k, FK::Text(_)) {
                continue;
            }
            let b = if wm.vertical() { if wm.flipped() { f.w - k.x - k.f.w } else { k.x } } else { k.y };
            let p = if matches!(k.f.k, FK::Line | FK::Repl | FK::Col(..)) || k.f.kids.iter().all(|k| k.f.st.is_abs()) || k.f.bx.as_ref().is_some_and(|b| self.solid2(b, wm)) { Some(0.0) } else { self.head_at(&k.f, wm) };
            if let Some(p) = p {
                // A flex or grid container without a height fits exactly at the edge of the column
                let p = if k.f.kids.is_empty() && k.f.bs(wm) <= 0.0 && (k.f.st.display.is_flex() || k.f.st.display.is_grid()) { p - 0.05 } else { p };
                best = Some(best.unwrap_or(f32::MAX).min(b + p))
            }
        }
        best
    }

    // ------------------------------------------------------------ positioned boxes
    pub fn abs_cb(st: &Style, k: &FK, repl: bool) -> bool {
        if matches!(k, FK::Text(_) | FK::Line | FK::Bare | FK::Col(..)) {
            return false;
        }
        st.pos != Pos::Static || st.tinted() || st.will_cb & 4 != 0 || (Self::fixed_cb(st) && !(matches!(k, FK::Inline(..)) || (st.display == Disp::Inline && !repl)))
    }
    pub fn fixed_cb(st: &Style) -> bool {
        st.has_transform() || st.perspective.is_some() || !st.filter.is_empty() || !st.backdrop.is_empty() || st.contain & 6 != 0 || st.preserve3d || st.will_cb & 3 != 0
    }
    /// Whole page: the root in a box the size of the window.
    pub fn root(&self, r: &B, _aw: f32, _ah: f32) -> (f32, f32, Rc<Frag>) {
        // Already recorded by `resume`; otherwise, the whole tree
        if !self.root_b.borrow().as_ref().is_some_and(|o| Rc::ptr_eq(o, r)) {
            fn know(b: &B, k: &mut Vec<Option<B>>) {
                if b.id < 1 << 28 {
                    if k.len() <= row(b.id) {
                        k.resize(row(b.id) + 1, None)
                    }
                    k[row(b.id)] = Some(b.clone())
                }
                b.kids.iter().chain(&b.marker).for_each(|c| know(c, k))
            }
            know(r, &mut self.known.borrow_mut());
            *self.root_b.borrow_mut() = Some(r.clone())
        }
        let mut b = crate::boxes::clone(r);
        let mut s = Style::default();
        s.display = Disp::FlowRoot;
        s.wm = r.st.wm;
        s.dir = r.st.dir;
        b.st = Rc::new(s);
        b.id = u64::MAX >> 1;
        b.node = None;
        b.anon = true;
        b.k = K::Box;
        b.kids = vec![r.clone()];
        b.marker = None;
        b.ctl = None;
        b.root = false;
        b.legend = false;
        let v = r.st.wm.vertical();
        let (iw, ih) = if v { (self.vh, self.vw) } else { (self.vw, self.vh) };
        let cs = Cs { fw: Some(iw), fh: Some(ih), ..Cs::new(iw, Some(ih)) };
        let f = self.layout_new(&b, &cs);
        let mut f = Rc::try_unwrap(dup(&f)).ok().unwrap();
        // The page's gutter also reduces the area of fixed elements
        let g = gutter(&r.st);
        let cb = Rect::new(0.0, 0.0, self.vw, self.vh).inset([0, 1, 2, 3].map(|i| g[i]));
        for _ in 0..50 {
            let l: Vec<Oof> = f.oof.take().into_vec();
            if l.is_empty() {
                break;
            }
            self.put_all(&mut f, l, |_| cb, &b.st, None)
        }
        (0.0, 0.0, Rc::new(f))
    }
    /// Placement of the positioned boxes in page order: those contained by a first one go before the next,
    /// which can be anchored to them.
    pub fn put_all(&self, f: &mut Frag, l: Vec<Oof>, cb: impl Fn(&Oof) -> Rect, st: &Style, frag: Option<(f32, f32)>) {
        let mut l: std::collections::VecDeque<Oof> = l.into();
        let kept: Vec<Oof> = f.oof.take().into_vec();
        let mut wait = kept;
        let mut n = 0;
        while let Some(o) = l.pop_front() {
            self.oof_frag.set(frag);
            self.put_oof(f, &o, cb(&o), st);
            self.oof_frag.set(None);
            n += 1;
            let new = f.oof.take().into_vec();
            // Only fixed ones change reference here: the others wait for the next round
            let root = f.bx.as_ref().is_none_or(|b| b.id == u64::MAX >> 1);
            if root && n < 10_000 {
                for z in new.into_iter().rev() {
                    l.push_front(z)
                }
            } else {
                wait.extend(new)
            }
        }
        f.oof.borrow_mut().extend(wait)
    }
    fn place_oof(&self, f: &mut Frag, frag: Option<(f32, f32)>) {
        let st = f.st.clone();
        let inl = st.display == Disp::Inline && !matches!(f.k, FK::Repl | FK::Box);
        let abs = Self::abs_cb(&st, &f.k, matches!(f.k, FK::Repl));
        let fixed = Self::fixed_cb(&st) && !inl;
        for _ in 0..20 {
            // Inline boxes split by blocks: their place is read here, between the pieces
            let list: Vec<Oof> = f.oof.take().into_vec();
            if list.is_empty() {
                return;
            }
            let mut left = vec![];
            for o in list {
                let own = o.owner().and_then(|id| self.shell_rect(f, id));
                if let Some((r, w)) = own {
                    let mut b = crate::boxes::clone(&o.bx);
                    b.wrap = w.clone().into();
                    self.oof_frag.set(frag);
                    self.put_oof(f, &Oof { bx: Rc::new(b), inl: vec![], ..o }, r, &w[0].st);
                    self.oof_frag.set(None)
                } else {
                    left.push(o)
                }
            }
            if !abs {
                f.oof.borrow_mut().extend(left);
                return;
            }
            let (mine, rest): (Vec<Oof>, Vec<Oof>) = left.into_iter().partition(|o| o.bx.st.pos != Pos::Fixed || fixed);
            f.oof.borrow_mut().extend(rest);
            if mine.is_empty() {
                return;
            }
            let g = if st.scrolls() { gutter(&st) } else { [0.0; 4] };
            let cb = Rect::new(f.bor[3], f.bor[0], f.w - f.bor[1] - f.bor[3], f.h - f.bor[0] - f.bor[2]).inset(g);
            self.put_all(f, mine, |o| o.area.filter(|_| st.display.is_grid() && o.inl.is_empty()).unwrap_or(cb), &st, frag)
        }
    }
    /// Area of an inline box split by blocks, and its inline boxes from the inside out.
    fn shell_rect(&self, f: &Frag, id: u64) -> Option<(Rect, Vec<B>)> {
        fn go(f: &Frag, id: u64, x: f32, y: f32, line: Option<(f32, f32)>, v: &mut Vec<(Rect, [f32; 4])>, w: &mut Vec<B>) {
            for k in &f.kids {
                let (x, y) = (x + k.x, y + k.y);
                let Some(b) = &k.f.bx else {
                    let l = if matches!(k.f.k, FK::Line) { Some(if k.f.st.wm.vertical() { (x, k.f.w) } else { (y, k.f.h) }) } else { line };
                    go(&k.f, id, x, y, l, v, w);
                    continue;
                };
                if b.oof() {
                    continue;
                }
                if let Some(i) = b.wrap.iter().position(|w| w.id == id) {
                    v.push((Rect::new(x, y, k.f.w, k.f.h), [0.0; 4]));
                    if w.is_empty() {
                        *w = b.wrap[i..].to_vec()
                    }
                } else if matches!(k.f.k, FK::Inline(..)) && b.shell == Some(id) {
                    let mut r = Rect::new(x, y, k.f.w, k.f.h);
                    if let Some((p, e)) = line.filter(|l| l.1 == 0.0) {
                        if k.f.st.wm.vertical() { (r.x, r.w) = (p, e) } else { (r.y, r.h) = (p, e) }
                    }
                    v.push((r, k.f.bor))
                } else if matches!(k.f.k, FK::Inline(..)) || b.anon {
                    go(&k.f, id, x, y, line, v, w)
                }
            }
        }
        let (mut v, mut w) = (vec![], vec![]);
        go(f, id, 0.0, 0.0, None, &mut v, &mut w);
        if w.is_empty() {
            return None;
        }
        let r = crate::inline::span_of(&v, w[0].st.wm, f.st.rtl());
        Some((r, w))
    }
    /// Lays out a positioned box in the given rectangle and adds it to the fragment.
    pub fn put_oof(&self, f: &mut Frag, o: &Oof, cb: Rect, cst: &Style) {
        let frag = self.oof_frag.take();
        let wide = if f.bx.as_ref().is_none_or(|b| b.id == u64::MAX >> 1) {
            // Page: it scrolls towards the end of the lines and of the blocks
            let a = Ax::of(cst);
            let far = |side: usize| if a.ie == side || a.be == side { 1e6 } else { 0.0 };
            let (t, r, b, l) = (far(0), far(1), far(2), far(3));
            (o.bx.st.pos != Pos::Fixed).then(|| Rect::new(cb.x - l, cb.y - t, cb.w + l + r, cb.h + t + b))
        } else {
            o.area.map(|_| Rect::new(f.bor[3], f.bor[0], f.w - f.bor[1] - f.bor[3], f.h - f.bor[0] - f.bor[2]))
        };
        self.wide.set(wide);
        let r = self.absolute(o, cb, cst, &|| f.kids.iter().map(|k| (k.x, k.y, k.f.clone())).collect());
        let Some(r) = r else { return };
        let (x, y, k) = self.oof_brk(o, cb, cst.wm, f.w, frag, r);
        for z in k.oof.take().into_iter() {
            f.oof.borrow_mut().push(Oof { x: z.x + x, y: z.y + y, ..z })
        }
        f.kids.push(Kid { x, y, f: k })
    }
    /// Breaks a positioned box between columns. `fw`: width of the reference, for reversed directions.
    pub fn oof_brk(&self, o: &Oof, cb: Rect, wm: Wm, fw: f32, frag: Option<(f32, f32)>, r: (f32, f32, Rc<Frag>)) -> (f32, f32, Rc<Frag>) {
        let (mut x, mut y, mut k) = r;
        if let Some(fr) = frag.filter(|_| o.bx.st.wm.vertical() == wm.vertical()) {
            // In columns: the positioned box breaks too
            let p = if !wm.vertical() { y } else if wm.flipped() { fw - x - k.w } else { x };
            // Placed by an anchor: the resolved style, not the original one
            let bx = match k.bx.as_ref().filter(|_| crate::anchor::concerned(&o.bx)) {
                Some(b) => {
                    let mut b = crate::boxes::clone(b);
                    b.id = o.bx.id | 63 << 43;
                    self.cache.borrow_mut().remove(&b.id);
                    Rc::new(b)
                }
                None => o.bx.clone(),
            };
            let st = &bx.st;
            let v = wm.vertical();
            let h = k.bs(wm);
            let auto = sz(st, !v).is_auto() && !(if v { !st.inset[1].is_auto() && !st.inset[3].is_auto() } else { !st.inset[0].is_auto() && !st.inset[2].is_auto() });
            let old = k.clone();
            let (p2, n) = self.lay_brk(&bx, wm, fr, p, h, auto, false, &old, &|b, at| {
                let (cw, ch) = if v { (cb.h, cb.w) } else { (cb.w, cb.h) };
                let cs = Cs { fw: Some(old.is(wm)), fh: b, frag: at, ..Cs::new(cw, Some(ch)) };
                let f = self.layout_new(&bx, &cs);
                if bx.id == o.bx.id {
                    return f;
                }
                let mut f = Rc::try_unwrap(dup(&f)).ok().unwrap();
                f.bx = old.bx.clone();
                Rc::new(f)
            });
            if !v { y += p2 - p } else if wm.flipped() { x -= p2 - p + n.w - k.w } else { x += p2 - p }
            k = n
        }
        (x, y, k)
    }
    /// Gap rules, brought to the physical coordinates of the fragment.
    pub fn put_bars(&self, f: &mut Frag, st: &Style, l: Vec<crate::gaps::Bar>, start: f32, top: f32) {
        let v = st.wm.vertical();
        let (w, h) = (f.is(st.wm), f.bs(st.wm));
        for b in l {
            let rw = b.st.width();
            let (i, bb, wi, wb) = if b.ax == 0 { (start + b.pos - rw / 2.0, top + b.a, rw, b.b - b.a) } else { (start + b.a, top + b.pos - rw / 2.0, b.b - b.a, rw) };
            let (x, y) = Asm::phys(st.wm, st.dir, i, bb, wi, wb, w, h);
            f.bars.push((if v { Rect::new(x, y, wb, wi) } else { Rect::new(x, y, wi, wb) }, b.st, ((b.ax == 0) != v) as u8 | (b.own as u8) << 1))
        }
    }
    /// None when the element must not be seen (position-visibility).
    pub fn absolute(&self, o: &Oof, cb: Rect, cst: &Style, seen: crate::anchor::Seen) -> Option<(f32, f32, Rc<Frag>)> {
        if crate::anchor::concerned(&o.bx) {
            return crate::anchor::absolute(self, o, cb, cst, seen);
        }
        let r = self.place_abs(&o.bx, o, cb, cst, &Default::default());
        Some((r.0, r.1, r.2))
    }
    pub fn place_abs(&self, b: &B, o: &Oof, cb: Rect, cst: &Style, pl: &crate::anchor::Place) -> (f32, f32, Rc<Frag>, bool) {
        let st = &b.st;
        let cis = if cst.wm.vertical() { cb.h } else { cb.w };
        let v = st.wm.vertical();
        // Own alignments: inline axis of the container = justify-self
        let (jx, jy) = if cst.wm.vertical() { (st.as_, st.js) } else { (st.js, st.as_) };
        let zero = |hz: bool| pl.area.is_some() || (pl.anchor.is_some() && (if hz { jx } else { jy }).k == Al::AnchorCenter);
        let ins = |i: usize, base: f32| match &st.inset[i] {
            Size::Len(l) => Some(l.get(base)),
            _ if zero(i % 2 == 1) => Some(0.0),
            _ => None,
        };
        let (l, r, t, bt) = (ins(3, cb.w), ins(1, cb.w), ins(0, cb.h), ins(2, cb.h));
        let ma = self.margin(st, cis);
        let (sx, sy) = (o.x - cb.x, o.y - cb.y);
        // Available room on an axis, from the fixed edges or the static position
        let avail = |a: Option<f32>, z: Option<f32>, s: f32, al: u8, size: f32| -> f32 {
            match (a, z) {
                (None, None) => match al {
                    0 => size - s,
                    2 => s,
                    _ => 2.0 * s.min(size - s),
                },
                _ => size - a.unwrap_or(0.0) - z.unwrap_or(0.0),
            }
            .max(0.0)
        };
        let aw = avail(l, r, sx, o.ax, cb.w);
        let ah = avail(t, bt, sy, o.ay, cb.h);
        let table = matches!(st.display, Disp::Table);
        let stretch = |a: Align, i: Option<f32>, j: Option<f32>| i.is_some() && j.is_some() && (a.k == Al::Stretch || (pl.area.is_none() && matches!(a.k, Al::Normal | Al::Auto))) && !b.is_repl() && (!table || a.k == Al::Stretch);
        let (stx, sty) = (stretch(jx, l, r), stretch(jy, t, bt));
        let (ai, ab, pi, pb, sti, stb) = if v { (ah, aw, cb.h, cb.w, sty, stx) } else { (aw, ah, cb.w, cb.h, stx, sty) };
        let mut cs = Cs { aw: ai, ah: Some(ab), pw: pi, ph: Some(pb), mp: cis, shrink: !sti, stretch: sti, hstretch: false, ..Cs::new(ai, Some(ab)) };
        if stb && sz(st, !v).is_auto() {
            // Stretched unless the aspect ratio gives the height
            if self.ratio(b).is_none() || (sz(st, v).is_auto() && !sti) {
                cs.hstretch = true
            }
        }
        if cs.hstretch && self.ratio(b).is_some() && sti && sz(st, v).is_auto() {
            cs.hstretch = false
        }
        if cs.hstretch && st.display.is_flex() && cs.shrink {
            // Its width can depend on the height its edges give it
            let a = Ax::of(st);
            self.given_h.set(Some((b.id, (ab - sum(&ma, a.bs, a.be)).max(0.0))));
            self.mmc.borrow_mut().remove(&b.id);
        }
        let f = self.layout_new(b, &cs);
        let pos = |a: Option<f32>, z: Option<f32>, s: f32, al: u8, size: f32, w: f32, i0: usize, i1: usize, start_first: bool, ali: Align, cb_end_first: bool| -> f32 {
            let (m0, m1) = (ma[i0], ma[i1]);
            let z0 = zero(i0 == 3);
            let (a0, a1) = (st.margin[i0].is_auto() && !z0, st.margin[i1].is_auto() && !z0);
            match (a, z) {
                (None, None) => match al {
                    0 => s + m0,
                    2 => s - w - m1,
                    _ => s - w / 2.0 + (m0 - m1) / 2.0,
                },
                (Some(a), None) => a + m0,
                (None, Some(z)) => size - z - m1 - w,
                (Some(a), Some(z)) => {
                    let free = size - a - z - w - m0 - m1;
                    match (a0, a1) {
                        (true, true) => {
                            if free < 0.0 && i0 == 3 {
                                if start_first { a } else { size - z - w }
                            } else {
                                a + q(free / 2.0)
                            }
                        }
                        (true, false) => a + free,
                        (false, true) => a + m0,
                        _ if pl.on && (z0 || !matches!(ali.k, Al::Normal | Al::Auto | Al::Stretch)) => {
                            let hz = i0 == 3;
                            let (o, lo, hi) = if hz { (cb.x, pl.limit.x, pl.limit.r()) } else { (cb.y, pl.limit.y, pl.limit.b()) };
                            // 0 start, 1 middle, 2 end, 3 centred on the anchor
                            let own = Ax::new(st.wm, st.dir);
                            let own_first = if hz { !(own.is == 1 || own.bs == 1) } else { !(own.is == 2 || own.bs == 2) };
                            let k = match ali.k {
                                Al::AnchorCenter if pl.anchor.is_some() => 3,
                                Al::Center | Al::AnchorCenter => 1,
                                Al::End | Al::FlexEnd | Al::LastBaseline => if start_first { 2 } else { 0 },
                                Al::SelfEnd => if own_first { 2 } else { 0 },
                                Al::SelfStart => if own_first { 0 } else { 2 },
                                Al::Right if hz => 2,
                                Al::Left if hz => 0,
                                Al::Normal | Al::Auto if pl.area.is_some() => {
                                    let fixed = (!st.inset[i0].is_auto(), !st.inset[i1].is_auto());
                                    let bits = pl.area.map(|p| if hz { p.0 } else { p.1 }).unwrap();
                                    match (fixed, bits) {
                                        ((true, false), _) => 0,
                                        ((false, true), _) => 2,
                                        (_, 1 | 3) => 2,
                                        (_, 4 | 6) => 0,
                                        _ => 3,
                                    }
                                }
                                _ => if start_first { 0 } else { 2 },
                            };
                            let v = match k {
                                0 => a + m0,
                                1 => a + m0 + free / 2.0,
                                2 => a + m0 + free,
                                _ => {
                                    let r = pl.anchor.unwrap();
                                    let c = if hz { r.x + r.w / 2.0 } else { r.y + r.h / 2.0 };
                                    c - o - (w + m0 + m1) / 2.0 + m0
                                }
                            };
                            // Overflow: first stay in the area, otherwise within the original limit
                            let (mut p, tw) = (v - m0, w + m0 + m1);
                            let (z0, z1) = (a, size - z);
                            if ali.safe && tw > z1 - z0 {
                                if start_first { z0 + m0 } else { z1 - tw + m0 }
                            } else {
                                if k == 3 && tw <= z1 - z0 {
                                    p = p.min(z1 - tw).max(z0)
                                } else if tw > z1 - z0 {
                                    let (l0, l1) = ((lo - o).min(z0), (hi - o).max(z1));
                                    p = if tw <= l1 - l0 { p.min(l1 - tw).max(l0) } else if start_first { l0 } else { l1 - tw }
                                }
                                p + m0
                            }
                        }
                        _ => {
                            let e = |k: Al| match k {
                                Al::Center | Al::AnchorCenter => 1,
                                Al::End | Al::FlexEnd | Al::LastBaseline => 2,
                                Al::SelfEnd => 2,
                                Al::Right if i0 == 3 => 3,
                                Al::Left if i0 == 3 => 4,
                                _ => 0,
                            };
                            let mut k = e(ali.k);
                            if ali.safe && free < 0.0 {
                                k = 0
                            }
                            if free < 0.0 && matches!(k, 1 | 2) && !ali.hard && !pl.on {
                                // Too large for its edges: it stays in its container, otherwise it starts from the start
                                let (l0, l1, tw) = (a.min(0.0), (size - z).max(size), w + m0 + m1);
                                let p = a + if k == 1 { free / 2.0 } else if cb_end_first { 0.0 } else { free };
                                return m0 + if tw <= l1 - l0 { p.min(l1 - tw).max(l0) } else if start_first { l0 } else { l1 - tw };
                            }
                            match k {
                                1 => a + m0 + free / 2.0,
                                2 => if cb_end_first { a + m0 } else { a + m0 + free },
                                3 => a + m0 + free,
                                4 => a + m0,
                                _ => if start_first { a + m0 } else { size - z - m1 - w },
                            }
                        }
                    }
                }
            }
        };
        // Direction of the container: which edge wins when everything is fixed
        let ax = Ax::new(cst.wm, cst.dir);
        let x_first = !(ax.is == 1 || ax.bs == 1);
        let y_first = !(ax.is == 2 || ax.bs == 2);
        // "safe": too large for the container, it is aligned on the start edge
        let (mut sx, mut sy, mut oax, mut oay) = (sx, sy, o.ax, o.ay);
        if o.safe != (None, None) {
            let ca = Ax::new(o.wm, o.dir);
            let hz = !o.wm.vertical();
            let (rx, ry) = if hz { o.safe } else { (o.safe.1, o.safe.0) };
            let start = if hz { (ca.is, ca.bs) } else { (ca.bs, ca.is) };
            let fix = |s: &mut f32, al: &mut u8, room: Option<f32>, need: f32, far: bool| {
                if let Some(room) = room.filter(|r| need > *r) {
                    *s += room * ((if far { 2.0 } else { 0.0 }) - *al as f32) / 2.0;
                    *al = if far { 2 } else { 0 }
                }
            };
            fix(&mut sx, &mut oax, rx, f.w + ma[1] + ma[3], start.0 == 1);
            fix(&mut sy, &mut oay, ry, f.h + ma[0] + ma[2], start.1 == 2)
        }
        let x = pos(l, r, sx, oax, cb.w, f.w, 3, 1, x_first, jx, !x_first);
        let y = pos(t, bt, sy, oay, cb.h, f.h, 0, 2, y_first, jy, !y_first);
        // Does it fit in the room left by its edges?
        let fit = |a: Option<f32>, z: Option<f32>, p: f32, w: f32, m0: f32, m1: f32, size: f32| p - m0 >= a.unwrap_or(0.0).min(size) - 0.02 && p + w + m1 <= size - z.unwrap_or(0.0) + 0.02;
        let fits = !pl.on || (fit(l, r, x, f.w, ma[3], ma[1], cb.w) && fit(t, bt, y, f.h, ma[0], ma[2], cb.h));
        (q(cb.x + x), q(cb.y + y), f, fits)
    }
}
impl Style {
    pub fn inline_block(&self) -> bool {
        self.display.inline_level() && self.display != Disp::Inline
    }
}
fn has_span(b: &Bx) -> bool {
    b.kids.iter().any(|k| !k.oof() && !k.floating() && ((k.st.col_span && !k.inline_level()) || (matches!(k.k, K::Box) && !bfc_root(k) && !L::fixed_cb(&k.st) && has_span(k))))
}
/// Shallow copy of a fragment (the children are shared, the list of positioned boxes is its own).
/// Boxes from before and now that only differ by what is painted, with all their descendants.
#[derive(Default)]
struct Inks {
    boxes: HashMap<u64, (B, B)>,
    /// Styles already compared
    styles: HashMap<(usize, usize), bool>,
    /// Fragments already taken back
    frags: RefCell<HashMap<usize, Option<Rc<Frag>>>>,
}
impl Inks {
    /// Looks for these boxes under `a` and `b`. The parents of which something else changed are not among them.
    fn pair(&mut self, a: &B, b: &B) {
        if !self.same(a, b) && a.node == b.node && a.kids.len() == b.kids.len() {
            for (x, y) in a.kids.iter().zip(&b.kids) {
                if !Rc::ptr_eq(x, y) {
                    self.pair(x, y)
                }
            }
        }
    }
    fn same(&mut self, a: &B, b: &B) -> bool {
        if Rc::ptr_eq(a, b) {
            return true;
        }
        let r = a.id != b.id
            && a.node == b.node
            && match (&a.k, &b.k) {
                (K::Box, K::Box) | (K::Inline, K::Inline) | (K::Br, K::Br) => true,
                (K::Text(x), K::Text(y)) => x == y,
                _ => false,
            }
            && a.fl.is_none()
            && b.fl.is_none()
            && a.ctl == b.ctl
            && a.ctl.is_none_or(|c| matches!(c.0, Ctl::Button))
            && a.wrap.is_empty()
            && b.wrap.is_empty()
            && a.shell.is_none()
            && b.shell.is_none()
            && !a.st.display.table_part()
            && (a.anon, a.edges, a.legend, a.lent, a.letter, a.root, a.of, a.mark, a.src) == (b.anon, b.edges, b.legend, b.lent, b.letter, b.root, b.of, b.mark, b.src)
            && a.kids.len() == b.kids.len()
            && a.marker.is_some() == b.marker.is_some()
            && self.style(&a.st, &b.st)
            && a.kids.iter().zip(&b.kids).chain(a.marker.iter().zip(&b.marker)).all(|(a, b)| self.same(a, b));
        if r {
            self.boxes.insert(a.id, (a.clone(), b.clone()));
        }
        r
    }
    fn style(&mut self, a: &Rc<Style>, b: &Rc<Style>) -> bool {
        if Rc::ptr_eq(a, b) {
            return true;
        }
        let k = (Rc::as_ptr(a) as usize, Rc::as_ptr(b) as usize);
        if let Some(r) = self.styles.get(&k) {
            return *r;
        }
        // Comparing two whole styles is slow: beyond that, doing the layout again is better
        let r = self.styles.len() < 24 && a.same_layout(b);
        self.styles.insert(k, r);
        r
    }
    /// The fragment as layout would have rebuilt it, if nothing but colours separates it from it.
    fn frag(&self, f: &Rc<Frag>, up: Option<&(B, B)>) -> Option<Rc<Frag>> {
        let k = Rc::as_ptr(f) as usize;
        if let Some(r) = self.frags.borrow().get(&k) {
            return r.clone();
        }
        let r = self.frag_new(f, up);
        self.frags.borrow_mut().insert(k, r.clone());
        r
    }
    fn frag_new(&self, f: &Rc<Frag>, up: Option<&(B, B)>) -> Option<Rc<Frag>> {
        let to = match &f.bx {
            Some(b) => match self.boxes.get(&b.id) {
                Some(p) if Rc::ptr_eq(&p.0, b) => Some(p),
                None if b.id < 1 << 28 => return Some(f.clone()),
                _ => return None,
            },
            None => None,
        };
        // Rules, strokes and positioned boxes hold their own colours or their own boxes
        if !(f.rules.is_empty() && f.bars.is_empty() && f.cborders.is_empty() && f.cellbg.is_empty() && f.oof.borrow().is_empty()) || f.void.is_some() {
            return None;
        }
        // A line has the style of its block
        let from = to.or(up).filter(|p| Rc::ptr_eq(&p.0.st, &f.st))?;
        let mut g = Rc::try_unwrap(dup(f)).ok()?;
        g.st = from.1.st.clone();
        g.bx = to.map(|p| p.1.clone());
        for k in &mut g.kids {
            k.f = self.frag(&k.f, Some(from))?
        }
        Some(Rc::new(g))
    }
}
pub fn dup(f: &Rc<Frag>) -> Rc<Frag> {
    Rc::new(Frag {
        bx: f.bx.clone(),
        st: f.st.clone(),
        k: match &f.k {
            FK::Box => FK::Box,
            FK::Bare => FK::Bare,
            FK::Line => FK::Line,
            FK::Inline(a, b) => FK::Inline(*a, *b),
            FK::Text(t) => FK::Text(t.clone()),
            FK::Repl => FK::Repl,
            FK::Col(a, b, c) => FK::Col(*a, *b, *c),
        },
        w: f.w,
        h: f.h,
        kids: f.kids.iter().map(|k| Kid { x: k.x, y: k.y, f: k.f.clone() }).collect(),
        bor: f.bor,
        pad: f.pad,
        base: f.base,
        oof: RefCell::new(f.oof.borrow().clone()),
        rules: f.rules.clone(),
        bars: f.bars.clone(),
        cborders: f.cborders.clone(),
        cellbg: f.cellbg.clone(),
        end: f.end,
        base_syn: f.base_syn,
        hide: f.hide,
        ink: Cell::new(Rect::ALL), up: Cell::new((0, std::ptr::null())), memo: Cell::new(u32::MAX),
        void: f.void.clone(),
        cut: f.cut,
    })
}
/// The same fragment if it no longer carries anything to place, otherwise a copy: its positioned boxes go to whoever receives it.
pub fn reuse(f: &Rc<Frag>) -> Rc<Frag> {
    if f.oof.borrow().is_empty() { f.clone() } else { dup(f) }
}
/// Is `a` the same drawing as `b`? Its children identical to those of `b` replace them along the way.
fn twin(a: &mut Rc<Frag>, b: &Rc<Frag>) -> bool {
    if Rc::ptr_eq(a, b) {
        return true;
    }
    // Kept elsewhere: already compared when it was made
    let Some(a) = Rc::get_mut(a) else { return false };
    let mut same = a.kids.len() == b.kids.len();
    for (x, y) in a.kids.iter_mut().zip(&b.kids) {
        if twin(&mut x.f, &y.f) {
            x.f = y.f.clone();
            same &= x.x.to_bits() == y.x.to_bits() && x.y.to_bits() == y.y.to_bits()
        } else {
            same = false
        }
    }
    same && a.w.to_bits() == b.w.to_bits()
        && a.h.to_bits() == b.h.to_bits()
        && match (&a.bx, &b.bx) {
            (Some(x), Some(y)) => Rc::ptr_eq(x, y),
            (x, y) => x.is_none() && y.is_none(),
        }
        && Rc::ptr_eq(&a.st, &b.st)
        && match (&a.k, &b.k) {
            (FK::Box, FK::Box) | (FK::Bare, FK::Bare) | (FK::Line, FK::Line) | (FK::Repl, FK::Repl) => true,
            (FK::Inline(p, q), FK::Inline(r, s)) => p == r && q == s,
            (FK::Text(x), FK::Text(y)) => {
                let same = |g: &crate::fonts::Glyph, h: &crate::fonts::Glyph| g.id == h.id && g.cl == h.cl && g.adv == h.adv && g.xo == h.xo && g.yo == h.yo && g.up == h.up && g.unsafe_ == h.unsafe_ && Rc::ptr_eq(&g.font, &h.font);
                Rc::ptr_eq(&x.text, &y.text) && x.at == y.at && x.asc == y.asc && x.desc == y.desc && x.rtl == y.rtl && x.sym == y.sym && x.pos == y.pos && (Rc::ptr_eq(&x.gl, &y.gl) || x.gl.len() == y.gl.len() && x.gl.iter().zip(y.gl.iter()).all(|(g, h)| same(g, h)))
            }
            _ => false,
        }
        && a.bor == b.bor
        && a.pad == b.pad
        && a.base == b.base
        && a.end == b.end
        && a.base_syn == b.base_syn
        && a.hide == b.hide
        && a.cut == b.cut
        && a.void.is_none()
        && b.void.is_none()
        && [a, &**b].iter().all(|f| f.oof.borrow().is_empty() && f.rules.is_empty() && f.bars.is_empty() && f.cborders.is_empty() && f.cellbg.is_empty())
}
/// Same fragment, without decoration.
pub fn bare(f: Rc<Frag>) -> Rc<Frag> {
    let mut g = Rc::try_unwrap(f).unwrap_or_else(|f| Rc::try_unwrap(dup(&f)).ok().unwrap());
    g.k = FK::Bare;
    Rc::new(g)
}
pub fn share(b: &Bx) -> B {
    // A box is only known by reference here: light copy that keeps the identity
    let mut c = Bx {
        id: b.id,
        node: b.node,
        anon: b.anon,
        st: b.st.clone(),
        fl: b.fl.clone(),
        k: b.k.clone(),
        kids: vec![],
        edges: b.edges,
        wrap: b.wrap.clone(),
        ctl: b.ctl,
        marker: None,
        legend: b.legend,
        lent: b.lent,
        letter: b.letter,
        root: b.root, of: b.of, shell: b.shell, mark: b.mark,
        ifc: Default::default(),
        src: b.src,
    };
    c.kids = b.kids.clone();
    Rc::new(c)
}
fn clone_repl(b: &Bx) -> Bx {
    Rc::try_unwrap(share(b)).ok().unwrap()
}
/// Table of min/max sizes of CSS 2.1 § 10.4.
fn fit_repl(w: f32, h: f32, mnw: f32, mxw: f32, mnh: f32, mxh: f32) -> (f32, f32) {
    let (mxw, mxh) = (mxw.max(mnw), mxh.max(mnh));
    if w <= 0.0 || h <= 0.0 {
        return (w.min(mxw).max(mnw), h.min(mxh).max(mnh));
    }
    let (ow, oh, uw, uh) = (w > mxw, h > mxh, w < mnw, h < mnh);
    match (ow, oh, uw, uh) {
        (true, true, ..) => {
            if mxw / w <= mxh / h {
                (mxw, mnh.max(mxw * h / w))
            } else {
                (mnw.max(mxh * w / h), mxh)
            }
        }
        (_, _, true, true) => {
            if mnw / w <= mnh / h {
                (mxw.min(mnh * w / h), mnh)
            } else {
                (mnw, mxh.min(mnw * h / w))
            }
        }
        (true, _, _, true) => (mxw, mnh),
        (_, true, true, _) => (mnw, mxh),
        (true, ..) => (mxw, (mxw * h / w).max(mnh)),
        (_, _, true, _) => (mnw, (mnw * h / w).min(mxh)),
        (_, true, ..) => ((mxh * w / h).max(mnw), mxh),
        (_, _, _, true) => ((mnh * w / h).min(mxw), mnh),
        _ => (w, h),
    }
}
/// calc-size(): the word "size" is worth the base size.
fn calc_size(e: &[crate::css::T], base: f32, pct: Option<f32>) -> f32 {
    use crate::css::T;
    fn sub(t: &[T], b: f32) -> Vec<T> {
        t.iter()
            .map(|x| match x {
                x if x.is("size") => T::Dim(b, "px".into()),
                T::Func(n, a) => T::Func(n.clone(), Rc::new(sub(a, b))),
                T::Block(c, a) => T::Block(*c, Rc::new(sub(a, b))),
                x => x.clone(),
            })
            .collect()
    }
    let t = T::Func("calc".into(), Rc::new(sub(e, base)));
    let st = Style::default();
    let m = |_: &Style| [8.0, 8.0, 12.0, 16.0, 18.0];
    let cx = crate::props::Cx { parent: &st, init: &st, root_fs: 16.0, root_lh: 18.0, vw: 0.0, vh: 0.0, cq: (0.0, 0.0), quirks: false, metrics: &m, svg: false, night: false, script: 1.0 };
    cx.len_(&st, &t, true).map(|l| l.get(pct.unwrap_or(0.0))).unwrap_or(base)
}
/// Is a column break forced inside this box?
/// Marks, in the list of chosen breaks, a child whose lines can stay alone.
const LOOSE: usize = 1 << (usize::BITS / 2);
fn has_forced(k: &Bx, d: usize) -> bool {
    crate::brk::forced(k.st.br_before) || crate::brk::forced(k.st.br_after) || d < 40 && k.kids.iter().any(|k| has_forced(k, d + 1))
}
#[test]
fn box_sizes() {
    println!("Frag {} Kid {} Txt {} FK {} Bx {} Style {} Own {} Inh {} Glyph {} Ifc {} Node {}", std::mem::size_of::<Frag>(), std::mem::size_of::<Kid>(), std::mem::size_of::<Txt>(), std::mem::size_of::<FK>(), std::mem::size_of::<Bx>(), std::mem::size_of::<Style>(), std::mem::size_of::<crate::style::Own>(), std::mem::size_of::<crate::style::Inh>(), std::mem::size_of::<crate::fonts::Glyph>(), std::mem::size_of::<crate::inline::Ifc>(), std::mem::size_of::<crate::dom::Node>());
}
