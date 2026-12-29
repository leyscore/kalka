//! Box tree: generated content, counters, anonymous boxes.
use crate::cascade::{input_type, Cascade};
use crate::counter;
use crate::dom::*;
use crate::res::{Image, Res};
use crate::style::*;
use std::cell::{OnceCell, RefCell};
use crate::hash::HashMap;
use std::rc::Rc;

pub type B = Rc<Bx>;

#[derive(Clone)]
pub enum RK {
    Img(Rc<Image>),
    /// <svg> element of the document
    Svg(NodeId),
    Frame(Rc<crate::page::Inner>),
    Empty,
    /// Colour or gradient image in content
    Paint(Img),
}
#[derive(Clone)]
pub struct Repl {
    pub k: RK,
    pub w: Option<f32>,
    pub h: Option<f32>,
    pub ratio: Option<f32>,
    /// Shown part: x, y, width, height, as fractions of the image
    pub view: Option<[f32; 4]>,
    /// Controls placed on top
    pub over: Option<Rc<crate::page::Inner>>,
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Ctl {
    Text,
    Area,
    Button,
    Select,
    List,
    Check,
    Radio,
    Range,
    /// Thumb of a slider whose track or thumb is styled by the page
    Thumb,
    Color,
    Progress,
    Meter,
    File,
    /// Icons of date and time fields
    Cal,
    Clock,
}
/// Placeholder of a missing image: a torn page with a folded corner.
const TORN: &str = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='16' height='16'><linearGradient id='g' gradientUnits='userSpaceOnUse' x1='0' x2='0' y1='1' y2='11'><stop stop-color='%23dfe9fc'/><stop offset='.25' stop-color='%23cedef9'/><stop offset='.5' stop-color='%23c8d9f5'/><stop offset='1' stop-color='%23bfd0ef'/></linearGradient><linearGradient id='h' gradientUnits='userSpaceOnUse' x1='0' x2='0' y1='0' y2='16'><stop stop-color='%23a3a3a3'/><stop offset='1' stop-color='%23868687'/></linearGradient><clipPath id='c'><path d='M0 0H11L16 4.5V8L7 16H0ZM16 11V16H10Z'/></clipPath><g clip-path='url(%23c)'><path fill='url(%23g)' d='M0 0H11V4.5H16V16H0Z'/><path fill='%23fff' d='M2 6Q2 5 3.5 4.7Q4 3 5.5 3Q7 3 7.4 4.6Q8 5 8 6Z'/><path fill='%2358ae39' d='M1 15Q4 10 7.5 10Q10 10 12 13L13 13.5L15 15.5H1Z'/><path fill='none' stroke='url(%23h)' d='M.5 0V15.5H15.5V4.5H10.5V.5H0M10.5 .5L15.5 4.5'/></g></svg>";
#[derive(Clone)]
pub enum K {
    Box,
    Inline,
    Text(Rc<Vec<char>>),
    Br,
    Repl(Rc<Repl>),
    /// Drawn marker
    Sym(u8),
}
/// Place of a box in a table that has one row for each number. A marked number has none.
pub fn row(id: u64) -> usize {
    usize::try_from(id).unwrap_or(usize::MAX)
}
pub struct Bx {
    /// Its bits from 39 up are marks: 64 bits on every machine
    pub id: u64,
    pub node: Option<NodeId>,
    pub anon: bool,
    pub st: Rc<Style>,
    /// Style on the first line, if it changes
    pub fl: Option<Rc<Style>>,
    pub k: K,
    pub kids: Vec<B>,
    /// Start and end edges that are present (inline box split by a block)
    pub edges: (bool, bool),
    /// Inline boxes that contained this block
    pub wrap: crate::thin::Thin<B>,
    pub ctl: Option<(Ctl, f32, Option<f32>)>,
    pub marker: Option<B>,
    pub legend: bool,
    /// Body whose overflow became the window's
    pub lent: bool,
    /// Drop cap
    pub letter: bool,
    /// Root of the document
    pub root: bool,
    /// Element that carries this pseudo-element
    pub of: Option<NodeId>,
    /// Piece of an inline box split by a block: number of the whole box
    pub shell: Option<u64>,
    /// Marker of a list item
    pub mark: bool,
    pub ifc: crate::thin::Slot<crate::inline::Ifc>,
    /// Text node of the document and first character taken, u32::MAX otherwise
    pub src: (u32, u32),
}
impl Bx {
    pub fn inline_level(&self) -> bool {
        !matches!(self.k, K::Box | K::Repl(_)) || self.st.display.inline_level()
    }
    pub fn oof(&self) -> bool {
        !matches!(self.k, K::Text(_) | K::Br) && self.st.is_abs()
    }
    pub fn floating(&self) -> bool {
        !matches!(self.k, K::Text(_) | K::Br) && self.st.float != FloatK::None && !self.st.is_abs()
    }
    pub fn text(&self) -> Option<&Rc<Vec<char>>> {
        if let K::Text(t) = &self.k { Some(t) } else { None }
    }
    /// Drawing without a natural size, only proportions.
    pub fn only_ratio(&self) -> bool {
        matches!(&self.k, K::Repl(r) if r.w.is_none() && r.h.is_none() && r.ratio.is_some())
    }
    pub fn is_repl(&self) -> bool {
        matches!(self.k, K::Repl(_))
    }
    /// Does it contain lines of text?
    pub fn has_lines(&self) -> bool {
        self.kids.first().is_some_and(|k| k.is_line_content()) || self.kids.iter().any(|k| k.is_line_content())
    }
    fn is_line_content(&self) -> bool {
        !self.oof() && !self.floating() && self.inline_level()
    }
}

/// A counter instance: (name, owner parent, value, reversed)
#[derive(Clone)]
struct Inst {
    /// Scope (contain: style) where it was born: it cannot be changed from a deeper scope
    lvl: u32,
    owner: usize,
    val: i32,
    rev: bool,
}
pub struct Builder<'a> {
    pub c: &'a Cascade<'a>,
    pub res: &'a Res,
    next: RefCell<usize>,
    counters: RefCell<HashMap<Rc<str>, Vec<Inst>>>,
    lvl: std::cell::Cell<u32>,
    quote: RefCell<i32>,
    path: RefCell<Vec<usize>>,
    /// First line styles: the elements they come from
    firsts: RefCell<HashMap<*const Style, (Rc<Style>, Vec<NodeId>)>>,
    /// Markers made before the content, which can change the counters
    early: RefCell<HashMap<NodeId, Option<B>>>,
    /// Styles of anonymous boxes, by parent style
    anons: RefCell<Anons>,
    pub depth: u32,
    /// Body whose overflow became the window's
    lent: Option<NodeId>,
    /// Boxes kept from one version of the page to the next, and elements to rebuild
    keep: Option<(RefCell<Vec<Option<Made>>>, Vec<bool>)>,
    /// Uses of counters and quotes: `list-item`, then the others
    used: std::cell::Cell<(u32, u32)>,
}
type Anons = HashMap<(*const Style, Disp, bool), (Rc<Style>, Rc<Style>)>;
/// Boxes of an element that depend only on itself and its descendants.
struct Made {
    b: Vec<B>,
    /// Value left in the list counter, to restore for what follows
    li: Option<i32>,
}
/// What a builder leaves to the next one.
#[derive(Default)]
pub struct Carry {
    pub next: usize,
    made: Vec<Option<Made>>,
    anons: Anons,
}

impl<'a> Builder<'a> {
    pub fn new(c: &'a Cascade<'a>, res: &'a Res, depth: u32) -> Builder<'a> {
        let st = |n: usize| c.styles.get(n).and_then(|s| s.as_ref());
        let root = c.dom.root().filter(|r| c.dom.is_html(*r, "html") && st(*r).is_some_and(|s| s.ovx == Overflow::Visible && s.ovy == Overflow::Visible && s.contain == 0));
        let lent = root.and_then(|r| c.dom.nodes[r].children.iter().copied().find(|k| c.dom.is_html(*k, "body"))).filter(|b| st(*b).is_some_and(|s| s.scrolls() && s.contain == 0));
        Builder { lent, c, res, next: RefCell::new(0), counters: RefCell::default(), lvl: Default::default(), quote: RefCell::new(0), path: RefCell::new(vec![usize::MAX]), firsts: RefCell::default(), early: RefCell::default(), anons: RefCell::default(), depth, keep: None, used: Default::default() }
    }
    /// Takes back the boxes of a previous version, except those of the elements in `dirty`.
    pub fn resume(&mut self, mut o: Carry, dirty: Vec<bool>) {
        o.made.resize_with(dirty.len(), || None);
        // A box changed while its parent is hidden will not be reused either
        o.made.iter_mut().zip(&dirty).filter(|(_, d)| **d).for_each(|(m, _)| *m = None);
        self.next = RefCell::new(o.next);
        self.anons = RefCell::new(o.anons);
        self.keep = Some((RefCell::new(o.made), dirty))
    }
    pub fn carry(self) -> Carry {
        Carry { next: self.next.into_inner(), made: self.keep.map(|k| k.0.into_inner()).unwrap_or_default(), anons: self.anons.into_inner() }
    }
    fn uses(&self, n: &str) {
        let u = self.used.get();
        self.used.set(if n == "list-item" { (u.0 + 1, u.1) } else { (u.0, u.1 + 1) })
    }
    fn bx(&self, node: Option<NodeId>, st: Rc<Style>, k: K, kids: Vec<B>) -> Bx {
        let mut n = self.next.borrow_mut();
        *n += 1;
        Bx { id: *n as u64, node, anon: node.is_none(), st, fl: None, k, kids, edges: (true, true), wrap: Default::default(), ctl: None, marker: None, legend: false, lent: node.is_some() && node == self.lent, letter: false, root: false, of: None, shell: None, mark: false, ifc: Default::default(), src: (u32::MAX, 0) }
    }
    fn anon_style(&self, p: &Rc<Style>, d: Disp) -> Rc<Style> {
        self.anons
            .borrow_mut()
            .entry((Rc::as_ptr(p), d, false))
            .or_insert_with(|| {
                let mut s = Style::child_of(p, &self.c.init);
                s.display = d;
                s.orig_inline = d.inline_level();
                if d == Disp::Block && matches!(p.ubidi, UBidi::Override | UBidi::IsolateOverride) {
                    // The forced direction of a block applies to all of its text
                    s.ubidi = p.ubidi
                }
                (p.clone(), Rc::new(s))
            })
            .1
            .clone()
    }
    /// The style of a field: at least an inline block.
    fn control_style(&self, st: &Rc<Style>) -> Rc<Style> {
        if st.display != Disp::Inline && !st.display.table_part() && !(st.in_ruby && st.display == Disp::InlineTable) {
            return st.clone();
        }
        let make = || {
            let mut s = (**st).clone();
            s.faux = s.display == Disp::Inline;
            s.display = Disp::InlineBlock;
            (st.clone(), Rc::new(s))
        };
        self.anons.borrow_mut().entry((Rc::as_ptr(st), Disp::InlineBlock, true)).or_insert_with(make).1.clone()
    }
    fn anon(&self, p: &Rc<Style>, d: Disp, kids: Vec<B>) -> B {
        let st = self.anon_style(p, d);
        Rc::new(self.bx(None, st, K::Box, kids))
    }
    pub fn text(&self, st: &Rc<Style>, t: &str) -> B {
        if st.combine && matches!(st.wm, Wm::Vrl | Wm::Vlr) && !t.trim().is_empty() {
            return self.combined(st, t, u32::MAX as usize);
        }
        Rc::new(self.bx(None, st.clone(), K::Text(Rc::new(t.chars().collect())), vec![]))
    }

    pub fn build(&self) -> Option<B> {
        let r = self.c.dom.root()?;
        let st = self.c.styles[r].clone()?;
        if st.display == Disp::None {
            return None;
        }
        if self.c.dom.elem(r).is_some_and(|e| e.ns == Ns::Svg && e.name == "svg") {
            // SVG document: the root fills the window, unless a size is given
            let mut s = (*st).clone();
            s.display = Disp::Block;
            for v in [&mut s.width, &mut s.height] {
                if *v == Size::Auto {
                    *v = Size::Len(LP::Pct(100.0))
                }
            }
            let mut b = clone(self.elem2(r, self.c.dom.elem(r).unwrap(), false, "svg", Rc::new(s), &None).first()?);
            b.root = true;
            return Some(Rc::new(b));
        }
        let v = self.elem(r, &None);
        let at = v.iter().position(|b| b.node == Some(r)).unwrap_or(0);
        let mut b = clone(v.get(at)?);
        b.root = true;
        // Markers and buttons of the page itself
        b.kids.splice(0..0, v[..at].iter().cloned());
        b.kids.extend(v[at + 1..].iter().cloned());
        // The writing mode of body becomes the page's
        let dom = self.c.dom;
        let body = dom.nodes[r].children.iter().copied().find(|c| dom.is_html(*c, "body"));
        if let (true, Some(s)) = (dom.is_html(r, "html"), body.and_then(|n| self.c.styles[n].clone())) {
            if (s.wm, s.dir) != (b.st.wm, b.st.dir) && s.contain == 0 && b.st.contain == 0 && s.display != Disp::None {
                let t = Rc::make_mut(&mut b.st);
                t.wm = s.wm;
                t.dir = s.dir;
                for k in b.kids.iter_mut().filter(|k| k.anon && k.node.is_none() && k.of.is_none()) {
                    let mut x = clone(k);
                    let t = Rc::make_mut(&mut x.st);
                    t.wm = s.wm;
                    t.dir = s.dir;
                    *k = Rc::new(x)
                }
            }
        }
        Some(Rc::new(b))
    }

    /// HTML content of a foreignObject.
    pub fn foreign(&self, n: NodeId, st: &Rc<Style>, w: f32, h: f32) -> Option<B> {
        let mut s = Style::child_of(st, &self.c.init);
        s.display = Disp::FlowRoot;
        s.width = Size::Len(LP::Px(w));
        s.height = Size::Len(LP::Px(h));
        s.pos = Pos::Relative;
        let s = Rc::new(s);
        let k = self.children(n, &s, &None);
        let kids = self.block_kids(&s, k);
        let mut b = self.bx(None, s, K::Box, kids);
        b.root = true;
        Some(Rc::new(b))
    }

    // ------------------------------------------------------------ counters
    /// Number of items of a list, without those of the lists it contains.
    fn items_of(&self, n: NodeId) -> i32 {
        let dom = self.c.dom;
        let own = |&&c: &&NodeId| self.c.styles[c].as_ref().is_some_and(|s| s.display != Disp::None);
        dom.nodes[n].children.iter().filter(own).map(|&c| {
            let s = self.c.styles[c].as_ref().unwrap();
            let list = s.contain & 16 != 0 || ["ol", "ul", "menu"].iter().any(|k| dom.is_html(c, k)) || s.c_reset.iter().any(|x| &*x.0 == "list-item");
            matches!(s.display, Disp::ListItem | Disp::RootListItem) as i32 + if list { 0 } else { self.items_of(c) }
        }).sum()
    }
    fn enter(&self, st: &Style, owner: usize, implicit: Option<(i32, bool)>, pre_reset: Option<(i32, bool)>) {
        for n in st.c_reset.iter().map(|x| &x.0).chain(st.c_inc.iter().map(|x| &x.0)).chain(st.c_set.iter().map(|x| &x.0)) {
            self.uses(n)
        }
        if implicit.is_some() || pre_reset.is_some() {
            self.uses("list-item")
        }
        let mut c = self.counters.borrow_mut();
        let lvl = self.lvl.get();
        let reset = |c: &mut HashMap<Rc<str>, Vec<Inst>>, n: &Rc<str>, v: i32, rev: bool| {
            let l = c.entry(n.clone()).or_default();
            if l.last().is_some_and(|i| i.owner == owner && i.lvl == lvl) {
                l.pop();
            }
            l.push(Inst { lvl, owner, val: v, rev })
        };
        let li: Rc<str> = "list-item".into();
        for (n, v, rev) in st.c_reset.iter() {
            if *n == li && pre_reset.is_some() {
                continue;
            }
            reset(&mut c, n, *v, *rev)
        }
        if let Some((v, rev)) = pre_reset {
            reset(&mut c, &li, v, rev)
        }
        let mut inc: Vec<(Rc<str>, i32)> = st.c_inc.iter().cloned().collect();
        if let Some((v, abs)) = implicit {
            if !inc.iter().any(|x| x.0 == li) && !abs {
                inc.push((li.clone(), v))
            }
        }
        for (n, v) in inc {
            let l = c.entry(n.clone()).or_default();
            if l.last().is_none_or(|i| i.lvl < lvl) {
                l.push(Inst { lvl, owner, val: 0, rev: false })
            }
            let i = l.last_mut().unwrap();
            i.val = i.val.checked_add(if implicit.is_some() && n == li && i.rev && !st.c_inc.iter().any(|x| x.0 == li) { -v } else { v }).unwrap_or(i.val)
        }
        if let Some((v, true)) = implicit {
            let l = c.entry(li.clone()).or_default();
            if l.last().is_none_or(|i| i.lvl < lvl) {
                l.push(Inst { lvl, owner, val: 0, rev: false })
            }
            l.last_mut().unwrap().val = v
        }
        for (n, v) in st.c_set.iter() {
            let l = c.entry(n.clone()).or_default();
            if l.last().is_none_or(|i| i.lvl < lvl) {
                l.push(Inst { lvl, owner, val: 0, rev: false })
            }
            l.last_mut().unwrap().val = *v
        }
    }
    /// Closes the counters created by the children of an element.
    fn leave(&self, owner: usize) {
        for l in self.counters.borrow_mut().values_mut() {
            while l.last().is_some_and(|i| i.owner == owner) {
                l.pop();
            }
        }
    }
    fn quotes(&self, st: &Style, el: Option<NodeId>, d: i32, open: bool) -> String {
        let d = d.max(0) as usize;
        if let Some(q) = &st.quotes {
            if q.is_empty() {
                return String::new();
            }
            let p = &q[d.min(q.len() - 1)];
            return if open { p.0.to_string() } else { p.1.to_string() };
        }
        // The language is the one around the quoted element
        let up = el.and_then(|e| self.c.dom.parent(e)).and_then(|p| self.c.styles.get(p)?.clone());
        let q = crate::quotes::of(up.map(|p| p.lang.clone()).as_ref().unwrap_or(&st.lang));
        q[(d.min(1)) * 2 + !open as usize].to_string()
    }
    fn image_box(&self, st: &Rc<Style>, i: &Img, node: Option<NodeId>) -> Option<B> {
        let (r, dens) = self.img(i, 1.0)?;
        let k = 1.0 / dens;
        let r = Repl { w: r.w.map(|w| w * k * st.zoom), h: r.h.map(|w| w * k * st.zoom), ..r };
        let mut st = st.clone();
        if matches!(r.k, RK::Paint(_)) && node.is_none() {
            // A gradient set by content takes the size of the box that contains it
            let s = Rc::make_mut(&mut st);
            (s.width, s.height) = (Size::Len(LP::Pct(100.0)), Size::Len(LP::Pct(100.0)))
        }
        Some(Rc::new(self.bx(node, st, K::Repl(Rc::new(r)), vec![])))
    }
    fn img(&self, i: &Img, d: f32) -> Option<(Repl, f32)> {
        match i {
            Img::Url(u) => self.res.image(u).map(|i| (repl(i), d)),
            Img::Dense(i, k) => self.img(i, d * k),
            Img::None => None,
            x => Some((Repl { k: RK::Paint(x.clone()), w: None, h: None, ratio: None, view: None, over: None }, d)),
        }
    }
    fn content(&self, st: &Rc<Style>, l: &[Content], el: Option<NodeId>) -> Vec<B> {
        let mut o: Vec<B> = vec![];
        let mut s = String::new();
        let ist = self.anon_style(st, Disp::Inline);
        for c in l {
            if matches!(c, Content::OpenQuote | Content::CloseQuote | Content::NoOpen | Content::NoClose) {
                self.uses("")
            }
            match c {
                Content::Str(t) => s.push_str(t),
                Content::Attr(a) => s.push_str(
                    el.and_then(|e| {
                        let x = self.c.dom.elem(e)?;
                        if x.ns == Ns::Html && !self.c.dom.xml { x.attr(&a.to_ascii_lowercase()) } else { x.attr(a) }
                    })
                    .unwrap_or(""),
                ),
                Content::Counter(n, sty) => {
                    self.uses(n);
                    let v = self.counters.borrow().get(n).and_then(|l| l.last()).map(|i| i.val).unwrap_or(0);
                    if let Some(k) = counter::triangle(self.c, sty) {
                        if !s.is_empty() {
                            o.push(self.text(&ist, &std::mem::take(&mut s)))
                        }
                        // A triangle takes 0.66 times the text
                        o.push(Rc::new(self.bx(None, ist.clone(), K::Sym(k), vec![])))
                    } else {
                        s.push_str(&counter::text(self.c, sty, v))
                    }
                }
                Content::Counters(n, sep, sty) => {
                    self.uses(n);
                    let v: Vec<i32> = self.counters.borrow().get(n).map(|l| l.iter().map(|i| i.val).collect()).unwrap_or_default();
                    let v = if v.is_empty() { vec![0] } else { v };
                    s.push_str(&v.iter().map(|v| counter::text(self.c, sty, *v)).collect::<Vec<_>>().join(sep))
                }
                Content::OpenQuote => {
                    let mut q = self.quote.borrow_mut();
                    s.push_str(&self.quotes(st, el, *q, true));
                    *q += 1
                }
                Content::CloseQuote => {
                    let mut q = self.quote.borrow_mut();
                    if *q > 0 {
                        *q -= 1;
                        s.push_str(&self.quotes(st, el, *q, false))
                    }
                }
                Content::NoOpen => *self.quote.borrow_mut() += 1,
                Content::NoClose => {
                    let mut q = self.quote.borrow_mut();
                    *q = (*q - 1).max(0)
                }
                Content::Image(i) => {
                    if !s.is_empty() {
                        o.push(self.text(&ist, &std::mem::take(&mut s)))
                    }
                    o.extend(self.image_box(&ist, i, None))
                }
            }
        }
        if !s.is_empty() {
            o.push(self.text(&ist, &s))
        }
        o
    }
    fn pseudo(&self, n: NodeId, name: &str, fl: &Option<Rc<Style>>) -> Vec<B> {
        let Some(st) = self.c.pseudo.get(&(n, name.into())).cloned() else { return vec![] };
        if st.display == Disp::None {
            return vec![];
        }
        let ContentV::List(l) = &*st.content else { return vec![] };
        let owner = *self.path.borrow().last().unwrap();
        let li = matches!(st.display, Disp::ListItem | Disp::RootListItem);
        self.enter(&st, owner, li.then_some((1, false)), None);
        let me = usize::MAX - 1 - n * 2 - (name == "after") as usize;
        self.path.borrow_mut().push(me);
        let mut kids = self.content(&st, l, Some(n));
        let fls = fl.as_ref().map(|f| self.c.with_parent(n, Some(name), f));
        if let Some(f) = &fls {
            kids = kids.into_iter().map(|k| self.with_fl(k, f)).collect()
        }
        let r = self.wrap(None, n, st, kids, fls);
        self.path.borrow_mut().pop();
        self.leave(me);
        r.into_iter()
            .map(|b| {
                let mut x = clone(&b);
                x.of = Some(n);
                Rc::new(x)
            })
            .collect()
    }
    /// The group of scroll markers of an element, in the order of its descendants.
    fn marker_group(&self, n: NodeId, st: &Rc<Style>) -> Vec<B> {
        if !self.c.marked || st.marks == 0 {
            return vec![];
        }
        let Some(gs) = self.c.pseudo.get(&(n, "scroll-marker-group".into())).cloned().filter(|s| s.display != Disp::None) else { return vec![] };
        let saved = (self.counters.borrow().clone(), *self.quote.borrow());
        let mut kids = vec![];
        let mut first = true;
        let mut add = |d: NodeId, k: &str| {
            let on = std::mem::take(&mut first);
            let name = format!("{k}:target-current");
            kids.extend(self.pseudo(d, if on { &name } else { k }, &None))
        };
        for _ in 0..self.c.gauges.get(&n).map_or(0, |g| g.cols) {
            if self.c.pseudo.contains_key(&(n, "column::scroll-marker".into())) {
                add(n, "column::scroll-marker")
            }
        }
        let mut todo: Vec<NodeId> = self.c.flat_children(n);
        todo.reverse();
        while let Some(d) = todo.pop() {
            if !self.c.styles[d].as_ref().is_some_and(|s| s.display != Disp::None) {
                continue;
            }
            if self.c.homes.get(&d) == Some(&n) {
                add(d, "scroll-marker")
            }
            todo.extend(self.c.flat_children(d).into_iter().rev())
        }
        (*self.counters.borrow_mut(), *self.quote.borrow_mut()) = saved;
        self.wrap(None, n, gs, kids, None).into_iter().map(|b| self.of(b, n)).collect()
    }
    fn scroll_buttons(&self, n: NodeId) -> Vec<B> {
        if !self.c.marked {
            return vec![];
        }
        let g = self.c.gauges.get(&n).copied().unwrap_or_default();
        let mut o = vec![];
        for (i, on) in [false, false, g.inline, g.block].into_iter().enumerate() {
            for b in self.pseudo(n, &format!("scroll-button({i}){}", if on { ":enabled" } else { "" }), &None) {
                let mut b = clone(&b);
                b.ctl = Some((Ctl::Button, 0.0, None));
                o.push(Rc::new(b))
            }
        }
        o
    }
    /// A box without an element of its own, born from element `n`.
    fn of(&self, b: B, n: NodeId) -> B {
        let mut x = clone(&b);
        x.of = Some(n);
        Rc::new(x)
    }
    fn with_fl(&self, b: B, f: &Rc<Style>) -> B {
        if !matches!(b.k, K::Text(_)) {
            return b;
        }
        let mut x = clone(&b);
        x.fl = Some(self.anon_style(f, Disp::Inline));
        Rc::new(x)
    }

    // ------------------------------------------------------------ elements
    fn children(&self, n: NodeId, st: &Rc<Style>, fl: &Option<Rc<Style>>) -> Vec<B> {
        let mut o = vec![];
        let tst = OnceCell::new();
        // The text of an element without a box keeps its line height and colours in an anonymous inline box
        let own = st.display == Disp::Contents && self.c.flat_parent(n).and_then(|p| self.c.styles[p].as_ref()).is_some_and(|p| p.font_size != st.font_size || p.line_height != st.line_height || p.family != st.family || p.color != st.color);
        // Only a block that nothing precedes shares its parent's first line
        let mut fl = fl;
        let mut inl = false;
        for c in self.c.flat_children(n) {
            match &self.c.dom.nodes[c].kind {
                Kind::Text(t) if !t.is_empty() => {
                    let s: &Rc<Style> = tst.get_or_init(|| self.anon_style(st, Disp::Inline));
                    if st.combine && matches!(st.wm, Wm::Vrl | Wm::Vlr) && (st.display == Disp::Inline || !t.trim_matches([' ', '\t', '\n', '\r', '\u{c}']).is_empty()) {
                        o.push(self.combined(s, t, c));
                        continue;
                    }
                    let mut b = self.bx(None, s.clone(), K::Text(Rc::new(t.chars().collect())), vec![]);
                    b.fl = fl.as_ref().map(|f| self.anon_style(f, Disp::Inline));
                    b.src = (c as u32, 0);
                    if own && !t.chars().all(|c| c.is_ascii_whitespace()) {
                        b = self.bx(None, s.clone(), K::Inline, vec![Rc::new(b)])
                    }
                    inl |= fl.is_some() && !t.chars().all(|c| c.is_ascii_whitespace());
                    o.push(Rc::new(b))
                }
                Kind::Element(_) => {
                    let mut block = false;
                    if let Some(s) = self.c.styles[c].as_ref().filter(|s| fl.is_some() && s.display != Disp::None && s.float == FloatK::None && !s.is_abs()) {
                        block = !s.display.inline_level() && s.display != Disp::Contents;
                        inl |= !block
                    }
                    o.extend(self.elem(c, if block && inl { &None } else { fl }));
                    if block {
                        fl = &None
                    }
                }
                _ => {}
            }
        }
        o
    }
    /// `text-combine-upright`: a piece of text laid flat in a one em square, squeezed if it is too wide.
    fn combined(&self, p: &Rc<Style>, t: &str, n: NodeId) -> B {
        let mut s = (**p).clone();
        s.display = Disp::InlineBlock;
        s.wm = Wm::Htb;
        s.combine = false;
        s.letter = LP::ZERO;
        s.indent = Style::clone(&self.c.init).indent;
        s.nowrap = true;
        s.line_height = Lh::Num(1.0);
        s.talign = TAlign::Start;
        s.dir = Dir::Ltr;
        let fs = s.font_size;
        let mut v: Vec<char> = vec![];
        for c in t.chars() {
            let c = if matches!(c, '\t' | '\n' | '\r' | '\u{c}') { ' ' } else { c };
            if !(c == ' ' && p.ws == WsCollapse::Collapse && v.last().is_none_or(|l| *l == ' ')) {
                v.push(c)
            }
        }
        while p.ws == WsCollapse::Collapse && v.last() == Some(&' ') {
            v.pop();
        }
        let w: f32 = self.c.fonts.shape(&v, 0, v.len(), &s, false).iter().map(|g| g.adv).sum();
        s.width = Size::Len(LP::Px(w));
        s.height = Size::Len(LP::Px(fs));
        let e = Size::Len(LP::Px((fs - w) / 2.0));
        s.margin[1] = e.clone();
        s.margin[3] = e;
        // The text is centred in its square, to the pixel below, and the square on the true middle of the line
        let f = self.c.fonts.primary(&s);
        let tall = f.asc + f.desc;
        let half = |x: f32| x - x.floor();
        s.pos = Pos::Relative;
        s.inset[0] = Size::Len(LP::Px(half((fs - tall) / 2.0).round()));
        s.inset[3] = Size::Len(LP::Px(half(tall / 2.0)));
        if w > fs * 1.1 {
            s.transform = Rc::new(vec![Tf::Scale(fs * 1.1 / w, 1.0, 1.0)])
        }
        let s = Rc::new(s);
        let mut b = self.bx(None, self.anon_style(&s, Disp::Inline), K::Text(Rc::new(t.chars().collect())), vec![]);
        b.src = (n as u32, 0);
        let mut o = self.bx(None, s, K::Box, vec![Rc::new(b)]);
        o.src = (u32::MAX, u32::MAX);
        Rc::new(o)
    }
    /// Inside a formula, only formula elements have a box.
    fn parts(&self, kids: Vec<B>) -> Vec<B> {
        kids.into_iter().filter(|k| k.node.is_some_and(|n| self.c.dom.elem(n).is_some_and(|e| e.ns == Ns::MathMl))).collect()
    }
    fn formula(&self, n: NodeId, nm: &str, st: Rc<Style>) -> Vec<B> {
        let mut kids = if nm == "mspace" { vec![] } else { self.children(n, &st, &None) };
        if crate::math::TOKENS.contains(&nm) {
            kids = self.block_kids(&st, kids)
        } else {
            kids = self.parts(kids);
            if matches!(nm, "msqrt" | "mpadded") && !kids.is_empty() {
                kids = vec![self.anon(&st, Disp::BlockMath, kids)]
            }
        }
        vec![Rc::new(self.bx(Some(n), st, K::Box, kids))]
    }
    fn elem(&self, n: NodeId, fl: &Option<Rc<Style>>) -> Vec<B> {
        let Some(st) = self.c.styles[n].clone() else { return vec![] };
        if st.display == Disp::None {
            return vec![];
        }
        let dom = self.c.dom;
        let e = dom.elem(n).unwrap();
        let html = e.ns == Ns::Html;
        let nm = e.name.as_str();
        // Counters
        let owner = *self.path.borrow().last().unwrap();
        let isolated = st.contain & 16 != 0;
        let mut implicit = None;
        if st.display.list_item() {
            implicit = Some((1, false))
        }
        let mut pre = None;
        let mine = |s: &Style| s.c_reset.iter().map(|x| &x.0).chain(s.c_inc.iter().map(|x| &x.0)).chain(s.c_set.iter().map(|x| &x.0)).any(|x| &**x == "list-item");
        if implicit.is_some() && !mine(&st) {
            // Without a list around, each parent counts its own items
            let list = |x: NodeId| ["ol", "ul", "menu"].iter().any(|k| dom.is_html(x, k)) || self.c.styles[x].as_ref().is_some_and(|s| mine(s));
            let up = dom.parent_elem(n);
            if !std::iter::successors(up, |&x| dom.parent_elem(x)).any(list) {
                if let Some(p) = up {
                    let mut k = 0;
                    for &c in dom.nodes[p].children.iter() {
                        if self.c.styles[c].as_ref().is_some_and(|s| s.display.list_item()) {
                            k = match dom.attr(c, "value").filter(|_| dom.is_html(c, "li")).and_then(crate::hints::int) {
                                Some(v) => v,
                                None => k + 1,
                            }
                        }
                        if c == n {
                            break;
                        }
                    }
                    implicit = Some((k, true))
                }
            }
        }
        if html {
            if nm == "li" {
                if let Some(v) = e.attr("value").and_then(crate::hints::int) {
                    implicit = Some((v, true))
                }
            } else if nm == "ol" {
                let rev = e.attr("reversed").is_some();
                let start = e.attr("start").and_then(crate::hints::int);
                pre = Some(if rev {
                    let k = self.items_of(n);
                    (start.unwrap_or(k) + 1, true)
                } else {
                    (start.unwrap_or(1) - 1, false)
                });
                let own = st.c_reset.iter().find(|x| &*x.0 == "list-item");
                if own.map_or(!st.c_reset.is_empty(), |x| x.1 != 0 || x.2) {
                    pre = None
                }
            }
        }
        // Reversed counter set in CSS: starts from the number of items
        let st = if st.c_reset.iter().any(|x| x.2 && x.1 == i32::MIN) {
            let mut s = (*st).clone();
            let k = self.items_of(n);
            s.c_reset = Rc::new(s.c_reset.iter().map(|x| if x.2 && x.1 == i32::MIN { (x.0.clone(), k + 1, true) } else { x.clone() }).collect());
            Rc::new(s)
        } else {
            st
        };
        if st.display == Disp::Contents {
            // Without a box: its counters do not count, those of its children go to the parent
            let mut r = self.elem2(n, e, html, nm, st, fl);
            r.extend(self.scroll_buttons(n));
            return r;
        }
        let used = self.used.get();
        self.enter(&st, owner, implicit, pre);
        // A list starts again from zero: its numbers do not depend on what comes before
        let list = pre.is_some() || st.c_reset.iter().any(|x| &*x.0 == "list-item");
        if let (Some((made, dirty)), None) = (&self.keep, fl) {
            if !dirty[n] {
                if let Some(m) = &made.borrow()[n] {
                    if let Some(v) = m.li {
                        if let Some(i) = self.counters.borrow_mut().get_mut("list-item").and_then(|l| l.last_mut()) {
                            i.val = v
                        }
                    }
                    let r = m.b.clone();
                    self.used.set(used);
                    self.leave(n);
                    return r;
                }
            }
        }
        let saved = isolated.then(|| (self.counters.borrow().clone(), *self.quote.borrow()));
        if isolated {
            self.lvl.set(self.lvl.get() + 1)
        }
        self.path.borrow_mut().push(n);
        let group = self.marker_group(n, &st);
        let after = st.marks == 2;
        let mut r = self.elem2(n, e, html, nm, st, fl);
        self.path.borrow_mut().pop();
        self.leave(n);
        if let Some((c, q)) = saved {
            self.lvl.set(self.lvl.get() - 1);
            *self.counters.borrow_mut() = c;
            *self.quote.borrow_mut() = q
        }
        r.extend(self.scroll_buttons(n));
        let at = if after { r.len() } else { 0 };
        r.splice(at..at, group);
        if let (Some((made, _)), None) = (&self.keep, fl) {
            let now = self.used.get();
            let whole = now.1 == used.1 && (now.0 == used.0 || (list && implicit.is_none()));
            let li = (list && whole).then(|| self.counters.borrow().get("list-item").and_then(|l| l.last()).map(|i| i.val)).flatten();
            made.borrow_mut()[n] = whole.then(|| Made { b: r.clone(), li });
            if whole {
                self.used.set(used)
            }
        }
        r
    }
    fn elem2(&self, n: NodeId, e: &Elem, html: bool, nm: &str, st: Rc<Style>, fl: &Option<Rc<Style>>) -> Vec<B> {
        let dom = self.c.dom;
        if st.display == Disp::Contents {
            if (html && matches!(nm, "br" | "wbr" | "meter" | "progress" | "canvas" | "embed" | "object" | "audio" | "iframe" | "img" | "video" | "frame" | "frameset" | "input" | "textarea" | "select")) || (e.ns == Ns::Svg && nm == "svg") {
                return vec![];
            }
            let f = fl.as_ref().map(|f| self.c.with_parent(n, None, f));
            let mut k = self.pseudo(n, "before", &f);
            k.extend(self.children(n, &st, &f));
            k.extend(self.pseudo(n, "after", &f));
            return k;
        }
        // content: url() on an element
        if let ContentV::List(l) = &*st.content {
            if let [Content::Image(i)] = &l[..] {
                if let Some(b) = self.image_box(&st, i, Some(n)) {
                    return vec![b];
                }
            }
        }
        if e.ns == Ns::Svg {
            if nm != "svg" {
                return vec![];
            }
            let r = crate::svg::intrinsic(dom, n, &st);
            return vec![Rc::new(self.bx(Some(n), st, K::Repl(Rc::new(Repl { k: RK::Svg(n), w: r.0, h: r.1, ratio: r.2, view: None, over: None })), vec![]))];
        }
        if html {
            if let Some(r) = self.special(n, e, nm, &st, fl) {
                return r;
            }
        }
        // An inline fieldset is an inline block, as a table part it is a block
        let st = match html && nm == "fieldset" {
            true if st.display.table_part() => {
                let mut s = (*st).clone();
                s.display = Disp::FlowRoot;
                Rc::new(s)
            }
            // It keeps margins and floats inside
            true if st.display == Disp::Block => {
                let mut s = (*st).clone();
                s.display = Disp::FlowRoot;
                Rc::new(s)
            }
            true => self.control_style(&st),
            _ => st,
        };
        if e.ns == Ns::MathMl && matches!(st.display, Disp::Math | Disp::BlockMath) {
            return self.formula(n, nm, st);
        }
        let fls = self.first_line(n, &st, fl);
        if st.display.list_item() {
            let m = self.marker(Some(n), n, &st);
            self.early.borrow_mut().insert(n, m);
        }
        let mut kids = self.pseudo(n, "before", &fls);
        if html && nm == "option" {
            let k = self.pseudo(n, "checkmark", &None);
            kids.splice(0..0, k);
        }
        match e.attr("label").filter(|l| html && nm == "option" && !l.is_empty()) {
            Some(l) => kids.push(self.text(&self.anon_style(&st, Disp::Inline), l)),
            None => kids.extend(self.children(n, &st, &fls)),
        }
        if e.ns == Ns::MathMl && nm == "mtd" && st.display == Disp::Cell && !kids.is_empty() {
            let k = self.parts(kids);
            kids = vec![self.anon(&st, Disp::BlockMath, k)]
        }
        kids.extend(self.pseudo(n, "after", &fls));
        if st.content_vis == 2 && st.contain & 1 != 0 && st.display != Disp::Inline {
            kids.clear()
        }
        if html && nm == "fieldset" {
            let i = kids.iter().position(|k| k.node.is_some_and(|x| dom.is_html(x, "legend")) && !k.oof() && !k.floating());
            if let Some(i) = i {
                let mut l = clone(&kids.remove(i));
                l.legend = true;
                let mut s = (*l.st).clone();
                s.display = s.display.blockify();
                l.st = Rc::new(s);
                kids.insert(0, Rc::new(l))
            }
        }
        self.wrap(Some(n), n, st, kids, fls)
    }
    /// First line style seen by the children of an element.
    fn first_line(&self, n: NodeId, st: &Rc<Style>, fl: &Option<Rc<Style>>) -> Option<Rc<Style>> {
        let root = matches!(st.display, Disp::InlineBlock | Disp::InlineRootListItem);
        let block = root || matches!(st.display, Disp::Block | Disp::ListItem | Disp::RootListItem | Disp::FlowRoot | Disp::Cell | Disp::Caption);
        let of = fl.as_ref().filter(|_| !root && st.float == FloatK::None && !st.is_abs());
        if !block {
            return of.filter(|_| matches!(st.display, Disp::Inline | Disp::InlineListItem | Disp::Ruby | Disp::RubyText)).map(|f| self.c.with_parent(n, None, f));
        }
        // The first line of a block is also that of the blocks that start with it: their styles
        // apply closest to the text, the farthest first
        let k: Rc<str> = "first-line".into();
        let mut by = of.and_then(|f| self.firsts.borrow().get(&Rc::as_ptr(f)).map(|x| x.1.clone())).unwrap_or_default();
        if self.c.pseudo.contains_key(&(n, k.clone())) {
            by.push(n)
        }
        if by.is_empty() {
            return of.map(|f| self.c.with_parent(n, None, f));
        }
        let s = by.iter().fold(st.clone(), |s, b| self.c.with_parent(*b, Some(&k), &s));
        self.firsts.borrow_mut().insert(Rc::as_ptr(&s), (s.clone(), by));
        Some(s)
    }
    /// Creates the box of an element around its children.
    fn wrap(&self, node: Option<NodeId>, el: NodeId, st: Rc<Style>, kids: Vec<B>, fl: Option<Rc<Style>>) -> Vec<B> {
        use Disp::*;
        if st.display == Inline {
            return self.inline_box(node, st, kids, fl);
        }
        if matches!(st.display, Ruby | BlockRuby) {
            return self.ruby(node, st, kids, fl);
        }
        if st.display == RubyText {
            let kids = self.block_kids(&st, kids);
            let mut b = self.bx(node, st, K::Box, kids);
            b.fl = fl;
            return vec![Rc::new(b)];
        }
        let mut kids = kids;
        if st.display == InlineListItem {
            if let Some(m) = self.puce(node, el, &st) {
                let mut m = clone(&m);
                m.mark = true;
                kids.insert(0, Rc::new(m))
            }
            let mut s = (*st).clone();
            s.display = Inline;
            return self.inline_box(node, Rc::new(s), kids, fl);
        }
        if let Some(f) = self.c.pseudo.get(&(el, "first-letter".into())) {
            if node.is_some() && matches!(st.display, Block | ListItem | RootListItem | InlineBlock | InlineRootListItem | FlowRoot | Cell | Caption) {
                // The first letter inherits from the first line
                let f = fl.as_ref().map_or(f.clone(), |l| self.c.with_parent(el, Some("first-letter"), l));
                self.first_letter(&mut kids, &f, el, Option::None);
            }
        }
        let mut marker: Option<B> = Option::None;
        if matches!(st.display, ListItem | RootListItem | InlineRootListItem) {
            if let Some(m) = self.puce(node, el, &st) {
                if st.lst_in {
                    let mut m = clone(&m);
                    m.mark = true;
                    kids.insert(0, Rc::new(m))
                } else {
                    marker = Some(m)
                }
            }
        }
        let kids = if st.display.is_flex() || st.display.is_grid() {
            self.item_kids(&st, kids)
        } else if matches!(st.display, Table | InlineTable | RowGroup | HeaderGroup | FooterGroup | Row) {
            let mut kids = self.table_kids(&st, st.display, kids);
            if matches!(st.display, Table | InlineTable) {
                // The writing mode of the table applies to its groups and rows
                fn same(k: &mut B, st: &Style) {
                    if !matches!(k.st.display, RowGroup | HeaderGroup | FooterGroup | Row | Column | ColumnGroup) {
                        return;
                    }
                    if (k.st.wm, k.st.dir) != (st.wm, st.dir) || k.kids.iter().any(|c| c.st.display == Row && (c.st.wm, c.st.dir) != (st.wm, st.dir)) {
                        let mut b = clone(k);
                        let s = Rc::make_mut(&mut b.st);
                        s.wm = st.wm;
                        s.dir = st.dir;
                        b.kids.iter_mut().for_each(|c| same(c, st));
                        *k = Rc::new(b)
                    }
                }
                kids.iter_mut().for_each(|k| same(k, &st))
            }
            kids
        } else if matches!(st.display, Column | ColumnGroup) {
            kids.into_iter().filter(|k| k.st.display == Column).collect()
        } else {
            let mut kids = self.block_kids(&st, kids);
            if let (Some(f), Some(k)) = (&fl, kids.iter_mut().find(|k| !k.oof() && !k.floating())) {
                // The first line of the block is that of the anonymous block that contains it
                if k.anon && k.fl.is_none() && matches!(k.k, K::Box) {
                    let mut b = clone(k);
                    b.fl = Some(f.clone());
                    *k = Rc::new(b)
                }
            }
            if st.mtrim != [false; 4] {
                let a = crate::layout::Ax::of(&st);
                if st.mtrim[0] {
                    trim_edge(&mut kids, a.bs, a.be, false)
                }
                if st.mtrim[2] {
                    trim_edge(&mut kids, a.be, a.bs, true)
                }
                for (on, s) in [(st.mtrim[3], a.is), (st.mtrim[1], a.ie)] {
                    for k in kids.iter_mut().filter(|k| on && !k.inline_level() && !k.oof() && !k.floating()) {
                        *k = no_margin(k, &[s])
                    }
                }
            }
            kids
        };
        let mut b = self.bx(node, st, K::Box, kids);
        b.marker = marker;
        b.fl = fl;
        vec![Rc::new(b)]
    }
    /// `<ruby>`: an inline box with one column per annotation. Text without annotation stays as is.
    fn ruby(&self, node: Option<NodeId>, st: Rc<Style>, kids: Vec<B>, fl: Option<Rc<Style>>) -> Vec<B> {
        let mut o: Vec<B> = vec![];
        let mut run: Vec<B> = vec![];
        for k in kids {
            if k.st.display == Disp::RubyText && matches!(k.k, K::Box) && !k.oof() && !k.floating() {
                let cs = self.anon_style(&st, Disp::Ruby);
                let mut base = self.fix_parts(&self.anon_style(&st, Disp::Inline), std::mem::take(&mut run));
                let mut rt = clone(&k);
                let s = Rc::make_mut(&mut rt.st);
                s.indent = (LP::ZERO, false, false);
                s.line_height = Lh::Normal;
                // It is an inline box: no transform
                for p in ["transform", "translate", "rotate", "scale"] {
                    crate::copy::copy(s, &self.c.init, p);
                }
                if let Some(f) = &mut rt.fl {
                    Rc::make_mut(f).line_height = Lh::Normal
                }
                base.push(Rc::new(rt));
                let mut c = self.bx(None, cs, K::Inline, base);
                c.anon = true;
                c.fl = fl.as_ref().map(|f| self.anon_style(f, Disp::Ruby));
                o.push(Rc::new(c))
            } else {
                run.push(k)
            }
        }
        o.extend(self.fix_parts(&self.anon_style(&st, Disp::Inline), run));
        if st.display == Disp::BlockRuby {
            let mut s = (*st).clone();
            s.display = Disp::Block;
            let st = Rc::new(s);
            let kids = self.block_kids(&st, o);
            let mut b = self.bx(node, st, K::Box, kids);
            b.fl = fl;
            return vec![Rc::new(b)];
        }
        let mut b = self.bx(node, st, K::Inline, o);
        b.fl = fl;
        vec![Rc::new(b)]
    }
    /// An inline box; the blocks it contains split it into pieces.
    fn inline_box(&self, node: Option<NodeId>, st: Rc<Style>, kids: Vec<B>, fl: Option<Rc<Style>>) -> Vec<B> {
        let kids = self.fix_parts(&st, kids);
        let is_blk = |k: &B| !k.inline_level() && !k.oof() && !k.floating();
        let mut whole = self.bx(node, st.clone(), K::Inline, vec![]);
        whole.fl = fl;
        if !kids.iter().any(is_blk) {
            whole.kids = kids;
            return vec![Rc::new(whole)];
        }
        let shell = Rc::new(whole);
        let mut o: Vec<B> = vec![];
        let mut cur: Vec<B> = vec![];
        let mut first = true;
        let piece = |cur: &mut Vec<B>, first: &mut bool, last: bool, o: &mut Vec<B>| {
            let mut x = clone(&shell);
            x.id = {
                let mut n = self.next.borrow_mut();
                *n += 1;
                *n as u64
            };
            x.shell = Some(shell.id);
            x.kids = std::mem::take(cur);
            x.edges = (*first, last);
            *first = false;
            o.push(Rc::new(x))
        };
        for k in kids {
            if is_blk(&k) {
                piece(&mut cur, &mut first, false, &mut o);
                let mut b = clone(&k);
                b.wrap.push(shell.clone());
                o.push(Rc::new(b))
            } else {
                cur.push(k)
            }
        }
        piece(&mut cur, &mut first, true, &mut o);
        o
    }
    fn puce(&self, node: Option<NodeId>, el: NodeId, st: &Rc<Style>) -> Option<B> {
        match node.and_then(|n| self.early.borrow_mut().remove(&n)) {
            Some(m) => m,
            None => self.marker(node, el, st),
        }
    }
    fn marker(&self, node: Option<NodeId>, el: NodeId, st: &Rc<Style>) -> Option<B> {
        let name = match (node, self.path.borrow().last()) {
            (Some(_), _) => "marker",
            (None, Some(p)) if *p == usize::MAX - 1 - el * 2 => "before::marker",
            _ => "after::marker",
        };
        let ms = match self.c.pseudo.get(&(el, name.into())) {
            Some(p) => {
                // A marker only accepts text properties and its content: no margin, background or size
                let mut m = Style::child_of(p, &self.c.init);
                m.display = Disp::InlineBlock;
                for k in ["content", "unicode-bidi"] {
                    crate::copy::copy(&mut m, p, k);
                }
                m
            }
            None => {
                let mut s = Style::child_of(st, &self.c.init);
                s.display = Disp::InlineBlock;
                s.ubidi = UBidi::Isolate;
                s.numeric = Rc::new(vec![(*b"tnum", 1)]);
                s.ttransform = (0, false, false);
                s
            }
        };
        let mut ms = ms;
        ms.indent = (LP::ZERO, false, false);
        ms.talign = TAlign::Start;
        ms.talign_last = TAlign::Auto;
        let inside = st.lst_in || matches!(st.display, Disp::InlineListItem | Disp::Inline);
        if inside {
            ms.display = Disp::Inline;
            ms.orig_inline = true
        } else {
            ms.ws = WsCollapse::Preserve;
            ms.nowrap = true
        }
        let normal = !matches!(&*ms.content, ContentV::List(_));
        if matches!(&*ms.content, ContentV::None) {
            return None;
        }
        let inside = st.lst_in || matches!(st.display, Disp::InlineListItem | Disp::Inline);
        self.uses("list-item");
        let v = self.counters.borrow().get("list-item").and_then(|l| l.last()).map(|i| i.val).unwrap_or(0);
        let fs = ms.font_size;
        let asc = self.c.fonts.primary(&ms).asc;
        if !normal {
            let ContentV::List(l) = &*ms.content.clone() else { unreachable!() };
            let st = Rc::new(ms);
            let k = self.content(&st, l, Some(el));
            if inside {
                return Some(Rc::new(self.bx(None, st, K::Inline, k)));
            }
            let k = self.block_kids(&st, k);
            return Some(Rc::new(self.bx(None, st, K::Box, k)));
        }
        if let Some((mut r, d)) = self.img(&st.lst_img, 1.0) {
            r.w = r.w.map(|w| w / d);
            r.h = r.h.map(|w| w / d);
            if r.w.is_none() && r.h.is_none() {
                r.w = Some(asc / 2.0);
                r.h = Some(asc / 2.0)
            }
            ms.margin[if st.rtl() { 3 } else { 1 }] = Size::Len(LP::Px(7.0));
            return Some(Rc::new(self.bx(None, Rc::new(ms), K::Repl(Rc::new(r)), vec![])));
        }
        let t = match &st.lst {
            ListStyle::None => return None,
            ListStyle::Str(s) => s.to_string(),
            ListStyle::Symbols(k, l) => counter::symbols(k, l, v) + " ",
            ListStyle::Name(n) => match counter::marker(self.c, n, v) {
                counter::Marker::Sym(k) => {
                    // A triangle measures 0.66 times the text
                    let (a, b) = if k >= 3 {
                        if inside { (0.0, q(fs * 0.4)) } else { (0.0, q(fs * 0.66) + 8.0) }
                    } else if inside { (-1.0, fs) } else { (0.0, (asc * 2.0 / 3.0).trunc() + 8.0) };
                    let a_ = crate::layout::Ax::of(&ms);
                    ms.margin[a_.is] = Size::Len(LP::Px(a));
                    ms.margin[a_.ie] = Size::Len(LP::Px(b));
                    ms.display = Disp::Inline;
                    return Some(Rc::new(self.bx(None, Rc::new(ms), K::Sym(k), vec![])));
                }
                counter::Marker::Text(t) => t,
            },
        };
        let st = Rc::new(ms);
        let ist = self.anon_style(&st, Disp::Inline);
        let k = vec![self.text(&ist, &t)];
        Some(Rc::new(self.bx(None, st, if inside { K::Inline } else { K::Box }, k)))
    }
    /// Separates the first letter from the first text.
    fn first_letter(&self, kids: &mut Vec<B>, f: &Rc<Style>, el: NodeId, within: Option<&Rc<Style>>) -> bool {
        for i in 0..kids.len() {
            let k = kids[i].clone();
            if k.oof() || k.floating() || k.mark {
                continue;
            }
            match &k.k {
                K::Text(t) => {
                    let ws = |c: char| matches!(c, ' ' | '\n' | '\t' | '\r');
                    let Some(a) = t.iter().position(|&c| !ws(c)) else { continue };
                    let punct = |c: char| {
                        use unicode_properties::{GeneralCategory as G, UnicodeGeneralCategory};
                        matches!(c.general_category(), G::OpenPunctuation | G::ClosePunctuation | G::InitialPunctuation | G::FinalPunctuation | G::OtherPunctuation | G::ConnectorPunctuation | G::DashPunctuation)
                    };
                    // After the letter: no opening punctuation or dash, a typographic space only before punctuation
                    let after = |c: char| {
                        use unicode_properties::{GeneralCategory as G, UnicodeGeneralCategory};
                        punct(c) && !matches!(c.general_category(), G::OpenPunctuation | G::DashPunctuation)
                    };
                    let thin = |c: char| matches!(c as u32, 0x1680 | 0x2000..=0x200A | 0x202F | 0x205F);
                    let gap = |i: usize, ok: &dyn Fn(char) -> bool| {
                        let n = t[i..].iter().take_while(|c| ok(**c)).count();
                        n > 0 && t.get(i + n).is_some_and(|c| after(*c))
                    };
                    // The first line is empty: it has no first letter
                    if t[..a].contains(&'\n') && matches!(k.st.ws, WsCollapse::Preserve | WsCollapse::PreserveBreaks | WsCollapse::BreakSpaces) {
                        return true;
                    }
                    let mut b = a;
                    let mark = |c: char| unicode_normalization::char::is_combining_mark(c) || matches!(c as u32, 0xFE00..=0xFE0F | 0x200D);
                    while b < t.len() && (punct(t[b]) || b > a && (mark(t[b]) || thin(t[b]) || t[b] == '\u{a0}')) {
                        b += 1
                    }
                    if b < t.len() && !ws(t[b]) {
                        // A flag is made of two regional letters
                        let flag = |i: usize| t.get(i).is_some_and(|c| matches!(*c as u32, 0x1F1E6..=0x1F1FF));
                        b += 1 + (flag(b) && flag(b + 1)) as usize;
                        while b < t.len() {
                            // A virama binds the next consonant (scripts of India)
                            let bound = matches!(t[b - 1] as u32, 0x94D | 0x9CD | 0xACD | 0xB4D | 0xC4D | 0xD4D) && t[b].is_alphabetic();
                            if !bound && !mark(t[b]) {
                                break;
                            }
                            b += 1
                        }
                        while b < t.len() && (after(t[b]) || mark(t[b]) || gap(b, &thin)) {
                            b += 1
                        }
                    }
                    if b == a {
                        return true;
                    }
                    // Preserved spaces are part of the first letter
                    let a = if matches!(k.st.ws, WsCollapse::Preserve | WsCollapse::BreakSpaces) && !t[..a].contains(&'\n') { 0 } else { a };
                    // It inherits from the box that contains this text
                    let st = within.map_or(f.clone(), |p| self.c.with_parent(el, Some("first-letter"), p));
                    let mut s = (*st).clone();
                    if s.float != FloatK::None {
                        s.initial_letter = None
                    }
                    if let Some((size, sink)) = s.initial_letter {
                        // Drop cap: a float whose capital covers "size" lines
                        let fonts = &self.c.fonts;
                        let ps = &k.st;
                        let pf = fonts.primary(ps);
                        let lh = match ps.line_height {
                            Lh::Normal => pf.asc + pf.desc + pf.gap.round(),
                            Lh::Num(n) => n * ps.font_size,
                            Lh::Px(v) => v,
                        };
                        let cap = pf.face.m[4] * pf.size;
                        let lf = fonts.primary(&s);
                        let high = (size - 1.0) * lh + cap;
                        let central = ps.wm.vertical() && !matches!(ps.wm, Wm::Slr | Wm::Srl);
                        // A tab keeps its width in the block
                        if let Ok(n) = s.tab_size {
                            let sp = pf.face.gid(32).map_or(0.0, |g| pf.face.adv(g) * pf.size);
                            s.tab_size = Err(n * sp)
                        }
                        s.font_size = high / lf.face.m[4].max(0.1);
                        s.size_adjust = None;
                        let lf = fonts.primary(&s);
                        s.line_height = Lh::Px(lf.asc + lf.desc);
                        let b1 = pf.asc + ((lh - pf.asc - pf.desc) / 2.0).floor();
                        let push = (size - sink).max(0.0) * lh;
                        let ax = crate::layout::Ax::of(&s);
                        let m = if let Size::Len(l) = &s.margin[ax.bs] { l.raw(0.0) } else { 0.0 };
                        let own = lf.asc + lf.desc;
                        // At least as tall as the lines it sinks into
                        let top = if central { (size * lh - own) / 2.0 } else { b1 + (size - 1.0) * lh - lf.asc };
                        s.margin[ax.bs] = Size::Len(LP::Px(m + top));
                        if size < sink {
                            let m = if let Size::Len(l) = &s.margin[ax.be] { l.raw(0.0) } else { 0.0 };
                            s.margin[ax.be] = Size::Len(LP::Px(m + (sink * lh - top - own).max(0.0)))
                        }
                        // The indent of the line adds to the one the letter inherits
                        s.initial_letter = Some((push, if central { lh / 2.0 } else { b1 }));
                        s.float = FloatK::InlineStart;
                        s.clear = ClearK::None;
                        s.display = Disp::Block
                    } else if s.float == FloatK::None {
                        s.display = Disp::Inline
                    }
                    let inl = s.display == Disp::Inline;
                    let st = Rc::new(s);
                    let ist = self.anon_style(&st, Disp::Inline);
                    let mut tb = self.bx(None, ist, K::Text(Rc::new(t[a..b].to_vec())), vec![]);
                    tb.src = (k.src.0, k.src.1 + a as u32);
                    let tb = Rc::new(tb);
                    let mut l = self.bx(None, st, if inl { K::Inline } else { K::Box }, vec![tb]);
                    l.letter = true;
                    let mut rep = vec![];
                    if a > 0 {
                        let mut x = clone(&k);
                        x.k = K::Text(Rc::new(t[..a].to_vec()));
                        rep.push(Rc::new(x))
                    }
                    rep.push(Rc::new(l));
                    if b < t.len() {
                        let mut x = clone(&k);
                        x.k = K::Text(Rc::new(t[b..].to_vec()));
                        x.src.1 += b as u32;
                        rep.push(Rc::new(x))
                    }
                    kids.splice(i..=i, rep);
                    return true;
                }
                K::Br | K::Repl(_) => return true,
                K::Sym(_) => continue,
                K::Inline => {
                    let mut x = clone(&k);
                    if self.first_letter(&mut x.kids, f, el, Some(k.fl.as_ref().unwrap_or(&k.st))) {
                        kids[i] = Rc::new(x);
                        return true;
                    }
                }
                K::Box => {
                    // A block, even empty, keeps the first line for itself
                    if matches!(k.st.display, Disp::Block | Disp::ListItem | Disp::RootListItem | Disp::FlowRoot) && k.ctl.is_none() {
                        let mut x = clone(&k);
                        if self.first_letter(&mut x.kids, f, el, Some(&k.st)) {
                            kids[i] = Rc::new(x)
                        }
                    }
                    return true;
                }
            }
        }
        false
    }

    // ------------------------------------------------------------ anonymous boxes
    /// Wraps isolated table parts.
    fn fix_parts(&self, st: &Rc<Style>, kids: Vec<B>) -> Vec<B> {
        if !kids.iter().any(|k| k.st.display.table_part() && matches!(k.k, K::Box)) {
            return kids;
        }
        let mut o = vec![];
        let mut run: Vec<B> = vec![];
        let part = |k: &B| matches!(k.k, K::Box) && k.st.display.table_part();
        let inline = st.display == Disp::Inline;
        let flush = |run: &mut Vec<B>, o: &mut Vec<B>| {
            let mut tail = vec![];
            while run.last().is_some_and(|k| !part(k)) {
                tail.push(run.pop().unwrap())
            }
            if !run.is_empty() {
                let d = if inline { Disp::InlineTable } else { Disp::Table };
                let ts = self.anon_style(st, d);
                let k = self.table_kids(&ts, d, std::mem::take(run));
                o.push(Rc::new(self.bx(None, ts, K::Box, k)))
            }
            tail.reverse();
            o.extend(tail)
        };
        for k in kids {
            if part(&k) || (!run.is_empty() && blank(&k)) {
                run.push(k)
            } else {
                flush(&mut run, &mut o);
                o.push(k)
            }
        }
        flush(&mut run, &mut o);
        o
    }
    fn block_kids(&self, st: &Rc<Style>, kids: Vec<B>) -> Vec<B> {
        let kids = self.fix_parts(st, kids);
        let blk = |k: &B| !k.inline_level() && !k.oof() && !k.floating();
        if !kids.iter().any(blk) {
            // Only white space and floats: no line
            let real = kids.iter().any(|k| !k.oof() && !k.floating() && !blank(k));
            if !real && kids.iter().all(|k| k.oof() || k.floating() || blank(k)) && kids.iter().any(|k| k.oof() || k.floating()) {
                return kids.into_iter().filter(|k| !blank(k)).collect();
            }
            if !real {
                return vec![];
            }
            return kids;
        }
        let mut o: Vec<B> = vec![];
        let mut run: Vec<B> = vec![];
        fn bare(k: &B) -> bool {
            k.oof() || k.floating() || blank(k) || matches!(k.k, K::Inline) && k.kids.iter().all(bare)
        }
        let flush = |run: &mut Vec<B>, o: &mut Vec<B>| {
            if run.is_empty() {
                return;
            }
            let mut r = std::mem::take(run);
            if r.iter().all(bare) {
                // No text beside the floats: they stay direct children
                let n = r.iter().take_while(|k| k.oof() || k.floating()).count();
                o.extend(r.drain(..n));
                if r.is_empty() {
                    return;
                }
            }
            if r.iter().all(|k| k.oof() || k.floating() || blank(k)) {
                o.extend(r.into_iter().filter(|k| !blank(k)))
            } else {
                let mut a = cutting(st, self.anon(st, Disp::Block, r));
                if !st.indent.1 && !st.indent.2 && !st.indent.0.is_zero() && o.iter().any(|k| !k.oof() && !k.floating()) {
                    // Only the first line of the block is indented
                    let mut b = clone(&a);
                    Rc::make_mut(&mut b.st).indent.0 = LP::ZERO;
                    a = Rc::new(b)
                }
                o.push(a)
            }
        };
        for k in kids {
            if blk(&k) {
                flush(&mut run, &mut o);
                o.push(k)
            } else if run.is_empty() && k.oof() {
                o.push(k)
            } else {
                // A float enters the line that follows it: their widths add up
                run.push(k)
            }
        }
        flush(&mut run, &mut o);
        o
    }
    fn item_kids(&self, st: &Rc<Style>, kids: Vec<B>) -> Vec<B> {
        let kids = self.fix_parts(st, kids);
        let mut o: Vec<B> = vec![];
        let mut run: Vec<B> = vec![];
        let flush = |run: &mut Vec<B>, o: &mut Vec<B>| {
            let r = std::mem::take(run);
            if !r.is_empty() && !r.iter().all(|k| matches!(&k.k, K::Text(t) if t.iter().all(|c| matches!(c, ' ' | '\t' | '\n' | '\r' | '\u{c}')))) {
                let a = self.anon(st, Disp::Block, r);
                o.push(a)
            }
        };
        for k in kids {
            if matches!(k.k, K::Text(_) | K::Br | K::Sym(_)) || (matches!(k.k, K::Inline) && k.node.is_none() && k.st.display == Disp::Inline) {
                run.push(k)
            } else {
                flush(&mut run, &mut o);
                o.push(k)
            }
        }
        flush(&mut run, &mut o);
        o
    }
    fn table_kids(&self, st: &Rc<Style>, d: Disp, kids: Vec<B>) -> Vec<B> {
        use Disp::*;
        let table = matches!(d, Table | InlineTable);
        let ok = |k: &B| {
            matches!(k.k, K::Box)
                && match d {
                    Row => k.st.display == Cell,
                    RowGroup | HeaderGroup | FooterGroup => k.st.display == Row,
                    _ => matches!(k.st.display, RowGroup | HeaderGroup | FooterGroup | Row | Caption | Column | ColumnGroup),
                }
        };
        let mut o: Vec<B> = vec![];
        let mut run: Vec<B> = vec![];
        let flush = |run: &mut Vec<B>, o: &mut Vec<B>| {
            let r = std::mem::take(run);
            if r.iter().all(blank) {
                return;
            }
            if d == Row {
                let cs = self.anon_style(st, Cell);
                let k = self.block_kids(&cs, r);
                o.push(Rc::new(self.bx(Option::None, cs, K::Box, k)))
            } else {
                let rs = self.anon_style(st, Row);
                let k = self.table_kids(&rs, Row, r);
                o.push(Rc::new(self.bx(Option::None, rs, K::Box, k)))
            }
        };
        for k in kids {
            if ok(&k) {
                flush(&mut run, &mut o);
                o.push(k)
            } else if matches!(&k.k, K::Text(t) if t.iter().all(|c| matches!(c, ' ' | '\t' | '\n' | '\r' | '\u{c}'))) {
                // White space between table parts never makes a cell
            } else {
                // Even a positioned box gets a cell of its own, empty
                run.push(k)
            }
        }
        flush(&mut run, &mut o);
        if table {
            // Direct rows go into an anonymous group
            let mut p: Vec<B> = vec![];
            let mut rows: Vec<B> = vec![];
            let fl = |rows: &mut Vec<B>, p: &mut Vec<B>| {
                if !rows.is_empty() {
                    p.push(self.anon(st, RowGroup, std::mem::take(rows)))
                }
            };
            for k in o {
                if k.st.display == Row && matches!(k.k, K::Box) {
                    rows.push(k)
                } else {
                    fl(&mut rows, &mut p);
                    p.push(k)
                }
            }
            fl(&mut rows, &mut p);
            return p;
        }
        o
    }

    // ------------------------------------------------------------ special HTML elements
    /// Image that could not be read: a placeholder and the alternative text.
    fn missing(&self, n: NodeId, st: &Rc<Style>, alt: &str, src: bool, quirks: bool) -> Option<Vec<B>> {
        // Without a doctype, a single given side is worth both
        let mut fit = st.clone();
        if quirks && st.width.is_auto() != st.height.is_auto() {
            let s = Rc::make_mut(&mut fit);
            if s.width.is_auto() { s.width = s.height.clone() } else { s.height = s.width.clone() }
        }
        let st = if st.aspect.is_none() { &fit } else { st };
        let z = st.zoom;
        let hollow = |w: f32, h: f32| K::Repl(Rc::new(Repl { k: RK::Empty, w: Some(w), h: Some(h), ratio: None, view: None, over: None }));
        let nothing = || Some(vec![Rc::new(self.bx(Some(n), st.clone(), hollow(0.0, 0.0), vec![]))]);
        let icon = |p: &Rc<Style>| {
            let mut s = Style::child_of(p, &self.c.init);
            s.display = Disp::Block;
            s.float = if st.rtl() { FloatK::Right } else { FloatK::Left };
            let k = match self.res.image(TORN) {
                Some(i) => K::Repl(Rc::new(Repl { w: Some(16.0 * z), h: Some(16.0 * z), ..repl(i) })),
                None => hollow(16.0 * z, 16.0 * z),
            };
            Rc::new(self.bx(None, Rc::new(s), k, vec![]))
        };
        let text = |p: &Rc<Style>| (!alt.is_empty()).then(|| self.text(&self.anon_style(p, Disp::Inline), alt));
        let whole = !(st.width.is_auto() && st.height.is_auto()) && (st.aspect.is_some() || !st.width.is_auto() && !st.height.is_auto());
        if whole && (quirks || alt.is_empty()) {
            // Known size: a frame, with the placeholder if it fits
            let small = |s: &Size| matches!(s, Size::Len(l) if !l.has_pct() && l.get(0.0) < 18.0 * z);
            // An empty `src` or `srcset` counts as a lost image
            let e = self.c.dom.elem(n);
            let src = src || ["src", "srcset"].iter().any(|a| e.is_some_and(|e| e.attr(a).is_some_and(|v| v.is_empty() || !v.trim().is_empty())));
            let bare = (src || !alt.is_empty()) && (small(&st.width) || small(&st.height));
            if bare && alt.is_empty() {
                return nothing();
            }
            let mut s = (*self.control_style(st)).clone();
            // One free side, held by `aspect-ratio`: the placeholder then counts in the height
            let free = st.width.is_auto() || st.height.is_auto();
            if !free {
                (s.ovx, s.ovy, s.ov_clip_margin) = (Overflow::Clip, Overflow::Clip, (BoxRef::Content, 0.0))
            }
            let s = Rc::new(s);
            let mut bs = Style::child_of(&s, &self.c.init);
            bs.display = Disp::Block;
            if !bare {
                for b in bs.border.iter_mut() {
                    *b = Border { w: 1.0, s: BStyle::Solid, c: Some(crate::color::Color::rgb8(0xc0, 0xc0, 0xc0)) }
                }
                bs.padding = [LP::Px(z), LP::Px(z), LP::Px(z), LP::Px(z)];
            }
            bs.border_box = true;
            (bs.ovx, bs.ovy) = (Overflow::Hidden, Overflow::Hidden);
            // The frame takes the written sizes again, inside the image's own box: with a
            // padding counted in the size, or a percentage, it is cut or falls short
            (bs.width, bs.height, bs.max_w, bs.max_h) = (fit.width.clone(), fit.height.clone(), fit.max_w.clone(), fit.max_h.clone());
            let bs = Rc::new(bs);
            let mut kids = vec![];
            if !bare && (src || !alt.is_empty()) {
                kids.push(icon(&bs))
            }
            kids.extend(text(&bs));
            let inner = Rc::new(self.bx(None, bs, K::Box, kids));
            return Some(vec![Rc::new(self.bx(Some(n), s, K::Box, vec![inner]))]);
        }
        let told = self.c.dom.elem(n).is_some_and(|e| e.attr("alt").is_some());
        if alt.is_empty() && (told || !src) {
            let mut s = (**st).clone();
            if st.display == Disp::Inline {
                (s.width, s.height) = (Size::Auto, Size::Auto)
            }
            return Some(vec![Rc::new(self.bx(Some(n), Rc::new(s), hollow(0.0, 0.0), vec![]))]);
        }
        // Otherwise a simple piece of text preceded by the placeholder
        let input = self.c.dom.elem(n).is_some_and(|e| e.name == "input");
        let mut s = if input { (**st).clone() } else { (*self.control_style(st)).clone() };
        if st.display == Disp::Inline {
            (s.width, s.height, s.aspect) = (Size::Auto, Size::Auto, None)
        }
        let s = Rc::new(s);
        let mut kids = vec![icon(&s)];
        kids.extend(text(&s));
        Some(self.wrap(Some(n), n, s, kids, None))
    }
    fn special(&self, n: NodeId, e: &Elem, nm: &str, st: &Rc<Style>, fl: &Option<Rc<Style>>) -> Option<Vec<B>> {
        let dom = self.c.dom;
        let z = st.zoom;
        let num = |k: &str| e.attr(k).and_then(crate::hints::dim).and_then(|d| d.strip_suffix("px").and_then(|v| v.parse::<f32>().ok()));
        let rep = |r: Repl| {
            let mut r = Repl { w: r.w.map(|w| w * z), h: r.h.map(|h| h * z), ..r };
            r.show(&st.oview);
            Some(vec![Rc::new(self.bx(Some(n), st.clone(), K::Repl(Rc::new(r)), vec![]))])
        };
        let empty = |w: Option<f32>, h: Option<f32>, ratio: Option<f32>| Repl { k: RK::Empty, w, h, ratio, view: None, over: None };
        match nm {
            "br" => {
                let mut b = self.bx(Some(n), st.clone(), K::Br, vec![]);
                b.fl = fl.as_ref().map(|f| self.c.with_parent(n, None, f));
                Some(vec![Rc::new(b)])
            }
            "wbr" => Some(vec![self.text(st, "\u{200b}")]),
            "img" | "input" if nm == "img" || input_type(e) == "image" => {
                let src = self.source(n, e);
                if let Some((u, d)) = &src {
                    if let Some(i) = self.res.image(&crate::res::themed(&crate::res::join(&self.c.url, u), st.dark)) {
                        let mut r = repl(i);
                        r.w = r.w.map(|w| w / d);
                        r.h = r.h.map(|w| w / d);
                        return rep(r);
                    }
                }
                // Missing image: alternative text
                let alt = e.attr("alt").unwrap_or("");
                if nm == "img" {
                    return self.missing(n, st, alt, src.is_some(), dom.quirks);
                }
                let alt = e.attr("alt").unwrap_or("Submit");
                self.missing(n, st, alt, !alt.is_empty(), dom.quirks || e.attr("alt").is_none())
            }
            "canvas" => {
                let (w, h) = (e.attr("width").and_then(crate::hints::int).filter(|v| *v >= 0).unwrap_or(300) as f32, e.attr("height").and_then(crate::hints::int).filter(|v| *v >= 0).unwrap_or(150) as f32);
                rep(empty(Some(w), Some(h), (h > 0.0).then_some(w / h)))
            }
            "video" => {
                let i = e.attr("poster").and_then(|p| self.res.image(&crate::res::join(&self.c.url, p)));
                let over = e.attr("controls").map(|_| crate::media::controls(true, i.is_none(), self.depth));
                rep(Repl { over, ..i.map_or(empty(Some(300.0), Some(150.0), None), repl) })
            }
            "audio" => rep(Repl { over: Some(crate::media::controls(false, false, self.depth)), ..empty(Some(300.0), Some(54.0), None) }),
            "iframe" | "frame" | "object" | "embed" => {
                let mut r = empty(Some(300.0), Some(150.0), None);
                let u = match nm {
                    "object" => e.attr("data"),
                    _ => e.attr("src"),
                };
                let doc = e.attr("srcdoc").filter(|_| nm == "iframe").map(|s| s.to_string());
                if let Some(u) = u.filter(|u| !u.is_empty() && doc.is_none()) {
                    let u = crate::res::join(&self.c.url, u);
                    if matches!(nm, "object" | "embed") {
                        if let Some(i) = self.res.image(&u) {
                            return rep(repl(i));
                        }
                    }
                    match self.res.fetch(&u) {
                        Some((d, m)) if self.depth < 4 && !m.starts_with("image/") && (nm != "object" || m.is_empty() || m.starts_with("text/") || ["xml", "json", "javascript"].iter().any(|x| m.ends_with(x))) => {
                            let s = crate::cascade::css_text(d);
                            r.k = RK::Frame(Rc::new(crate::page::Inner::lazy(s, u, m.contains("xml") || m.contains("xhtml"), self.depth + 1)))
                        }
                        Some(_) => {
                            if let Some(i) = self.res.image(&u) {
                                if nm == "iframe" {
                                    r.k = RK::Img(i)
                                }
                            }
                        }
                        None => {}
                    }
                    if nm == "object" && matches!(r.k, RK::Empty) {
                        return None;
                    }
                } else if nm == "object" {
                    return None;
                }
                if let Some(s) = doc {
                    if self.depth < 4 {
                        r.k = RK::Frame(Rc::new(crate::page::Inner::lazy(s, self.c.url.clone(), false, self.depth + 1)))
                    }
                }
                rep(r)
            }
            "input" | "textarea" | "select" | "button" | "progress" | "meter" => self.control(n, e, nm, st),
            "details" => {
                let open = e.attr("open").is_some();
                let mut kids = self.pseudo(n, "before", &None);
                let ch = self.c.flat_children(n);
                let sum = ch.iter().copied().find(|&c| dom.is_html(c, "summary"));
                if let Some(s) = sum {
                    kids.extend(self.elem(s, &None))
                } else {
                    let mut s = Style::child_of(st, &self.c.init);
                    s.display = Disp::ListItem;
                    s.lst_in = true;
                    s.lst = ListStyle::Name(if open { "disclosure-open" } else { "disclosure-closed" }.into());
                    let s = Rc::new(s);
                    let ist = self.anon_style(&s, Disp::Inline);
                    let mut k = vec![self.text(&ist, "Details")];
                    if let Some(m) = self.marker(None, n, &s) {
                        k.insert(0, m)
                    }
                    kids.push(Rc::new(self.bx(None, s, K::Box, k)))
                }
                let own = self.c.pseudo.get(&(n, "details-content".into())).cloned();
                // When closed, the content is only seen if the page asks for it: an empty box remains, apart
                if !open && own.as_ref().is_none_or(|s| s.content_vis == 2) {
                    let mut s = (*own.unwrap_or(self.anon_style(st, Disp::Block))).clone();
                    s.contain |= 23;
                    if s.display == Disp::Contents {
                        s.display = Disp::None
                    }
                    if s.display != Disp::None {
                        kids.extend(self.wrap(None, n, Rc::new(s), vec![], None))
                    }
                } else {
                    let cst = own.unwrap_or(self.anon_style(st, Disp::Block));
                    let ist = self.anon_style(&cst, Disp::Inline);
                    let line = Some("details-content::first-line").filter(|k| self.c.pseudo.contains_key(&(n, (*k).into())));
                    let line = line.map(|k| self.c.with_parent(n, Some(k), &cst));
                    let mut k = self.pseudo(n, "details-content::before", &None);
                    for c in ch {
                        if Some(c) == sum {
                            continue;
                        }
                        match &dom.nodes[c].kind {
                            Kind::Text(t) => {
                                let t = self.text(&ist, t);
                                k.push(match &line {
                                    Some(f) => self.with_fl(t, f),
                                    None => t,
                                })
                            }
                            Kind::Element(_) => k.extend(self.elem(c, &line)),
                            _ => {}
                        }
                    }
                    k.extend(self.pseudo(n, "details-content::after", &None));
                    if let Some(f) = self.c.pseudo.get(&(n, "details-content::first-letter".into())) {
                        let f = line.as_ref().map_or(f.clone(), |l| self.c.with_parent(n, Some("details-content::first-letter"), l));
                        self.first_letter(&mut k, &f, n, None);
                    }
                    if cst.display == Disp::Contents {
                        kids.extend(k)
                    } else if cst.display != Disp::None {
                        kids.extend(self.wrap(None, n, cst, k, line))
                    }
                }
                kids.extend(self.pseudo(n, "after", &None));
                Some(self.wrap(Some(n), n, st.clone(), kids, None))
            }
            "frameset" => rep(empty(num("width"), None, None)),
            _ => None,
        }
    }
    /// Address and density of the chosen image (src, srcset, picture).
    fn source(&self, n: NodeId, e: &Elem) -> Option<(String, f32)> {
        let dom = self.c.dom;
        let pick = |s: &str, sizes: Option<&str>| -> Option<(String, f32)> {
            let mut best: Option<(String, f32)> = None;
            let sup = |_: &str, _: &[crate::css::T]| true;
            let env = crate::css::Env { width: self.c.vw, height: self.c.vh, dark: false, supports: &sup };
            let mut sw = self.c.vw;
            if let Some(z) = sizes {
                for p in crate::css::split_comma(&crate::css::tokenize(z)) {
                    let p = crate::css::trim(p);
                    let Some((l, m)) = p.split_last() else { continue };
                    let st = Style::default();
                    let m0 = |_: &Style| [8.0, 8.0, 12.0, 16.0, 18.0];
                    let cx = crate::props::Cx { parent: &st, init: &st, root_fs: 16.0, root_lh: 18.0, vw: self.c.vw, vh: self.c.vh, cq: (0.0, 0.0), quirks: false, metrics: &m0, svg: false, night: false, script: 1.0 };
                    if crate::css::trim(m).is_empty() || crate::css::media_query(m, &env) {
                        if let Some(v) = cx.px(&st, l) {
                            sw = v
                        }
                        break;
                    }
                }
            }
            let mut rest = s.trim_start_matches([' ', '\n', '\t', ',']);
            while !rest.is_empty() {
                let e = rest.find(|c: char| c.is_ascii_whitespace()).unwrap_or(rest.len());
                let mut u = &rest[..e];
                rest = &rest[e..];
                let mut d = 1.0;
                if u.ends_with(',') {
                    u = u.trim_end_matches(',')
                } else {
                    let c = rest.find(',').unwrap_or(rest.len());
                    for x in rest[..c].split_ascii_whitespace() {
                        if let Some(v) = x.strip_suffix('x').and_then(|v| v.parse::<f32>().ok()) {
                            d = v
                        } else if let Some(v) = x.strip_suffix('w').and_then(|v| v.parse::<f32>().ok()) {
                            d = v / sw
                        }
                    }
                    rest = &rest[c..]
                }
                let better = match &best {
                    None => true,
                    Some((_, b)) => (*b < 1.0 && d > *b) || (d >= 1.0 && d < *b),
                };
                if better {
                    best = Some((u.to_string(), d))
                }
                rest = rest.trim_start_matches([' ', '\n', '\t', ','])
            }
            best
        };
        let sup = |_: &str, _: &[crate::css::T]| true;
        let env = crate::css::Env { width: self.c.vw, height: self.c.vh, dark: self.c.dark, supports: &sup };
        if let Some(r) = crate::hints::picture_source(dom, n, &env).and_then(|s| dom.elem(s)).and_then(|s| pick(s.attr("srcset")?, s.attr("sizes"))) {
            return Some(r);
        }
        if let Some(r) = e.attr("srcset").and_then(|x| pick(x, e.attr("sizes"))) {
            return Some(r);
        }
        e.attr("src").filter(|s| !s.trim().is_empty()).map(|s| (s.to_string(), 1.0))
    }
    /// Drop-down list with `appearance: base-select`: an ordinary box, its choice and its arrow.
    fn bare_select(&self, n: NodeId, st: &Rc<Style>, sel: Option<NodeId>, label: &dyn Fn(NodeId) -> String) -> Vec<B> {
        let dom = self.c.dom;
        let ist = self.anon_style(st, Disp::Inline);
        let part = |o: &mut Vec<B>, c: Option<NodeId>| {
            let t = sel.map(label).unwrap_or_default();
            if !t.is_empty() {
                let s = c.and_then(|c| self.c.styles[c].clone());
                let ist = s.as_ref().map_or(ist.clone(), |s| self.anon_style(s, Disp::Inline));
                o.push(Rc::new(self.bx(c, s.unwrap_or_else(|| self.anon_style(st, Disp::Block)), K::Box, vec![self.text(&ist, &t)])))
            }
        };
        let mut kids = self.pseudo(n, "before", &None);
        // A button as first child replaces the content
        let own = dom.nodes[n].children.iter().copied().find(|&c| dom.elem(c).is_some()).filter(|&c| dom.is_html(c, "button"));
        match own {
            Some(b) => {
                for &c in &dom.nodes[b].children {
                    match &dom.nodes[c].kind {
                        Kind::Element(e) if e.name == "selectedcontent" => match sel.filter(|&s| dom.nodes[s].children.iter().any(|&k| dom.elem(k).is_some())) {
                            Some(s) => {
                                let k = self.children(s, st, &None);
                                kids.push(Rc::new(self.bx(Some(c), self.c.styles[c].clone().unwrap_or(self.anon_style(st, Disp::Block)), K::Box, self.block_kids(st, k))))
                            }
                            None => part(&mut kids, Some(c)),
                        },
                        Kind::Element(_) => kids.extend(self.elem(c, &None)),
                        Kind::Text(t) if !t.trim().is_empty() => kids.push(self.text(&ist, t)),
                        _ => {}
                    }
                }
            }
            None => part(&mut kids, None),
        }
        kids.extend(self.pseudo(n, "picker-icon", &None));
        kids.extend(self.pseudo(n, "after", &None));
        self.wrap(Some(n), n, st.clone(), kids, None)
    }
    fn control(&self, n: NodeId, e: &Elem, nm: &str, st: &Rc<Style>) -> Option<Vec<B>> {
        let dom = self.c.dom;
        let z = st.zoom;
        let f = self.c.fonts.primary(st);
        let ch = self.c.fonts.metrics(st)[1];
        let lh = match st.line_height {
            Lh::Normal => f.asc + f.desc + f.gap.round(),
            Lh::Num(k) => q(k * (st.font_size * 64.0).round() / 64.0),
            Lh::Px(v) => (v * 64.0).round() / 64.0,
        };
        // Average width of a character, as in the OS/2 table
        let avg = f.face.avg.map(|a| a * f.size).unwrap_or(ch);
        // The writing mode stays the field's
        let ph = || self.c.pseudo.get(&(n, "placeholder".into())).map(|p| {
            let mut s = (**p).clone();
            s.wm = st.wm;
            s.dir = st.dir;
            s.orient = st.orient;
            Rc::new(s)
        });
        let block = |st: &Rc<Style>, pre: bool, wrap: bool| {
            let mut s = Style::child_of(st, &self.c.init);
            s.display = Disp::Block;
            if pre && s.ws == WsCollapse::Collapse {
                s.ws = WsCollapse::Preserve
            }
            s.nowrap = !wrap;
            if st.ubidi == UBidi::Plaintext {
                s.ubidi = UBidi::Plaintext
            }
            Rc::new(s)
        };
        let make = |ctl: Ctl, w: f32, h: Option<f32>, kids: Vec<B>| {
            // A flex or grid button arranges its text like a child
            let kids = if st.display.is_flex() || st.display.is_grid() { self.item_kids(st, kids) } else { kids };
            let mut b = self.bx(Some(n), self.control_style(st), K::Box, kids);
            if matches!(ctl, Ctl::Text) && (st.col_count.is_some() || st.col_width.is_some()) {
                // A one-line field has no columns
                let s = Rc::make_mut(&mut b.st);
                (s.col_count, s.col_width) = (None, None)
            }
            b.ctl = Some((ctl, w, h));
            Some(vec![Rc::new(b)])
        };
        let line = |s: &Rc<Style>, t: &str| {
            let ist = self.anon_style(s, Disp::Inline);
            let k = vec![self.text(&ist, if t.is_empty() { "\u{200b}" } else { t })];
            let mut s = s.clone();
            // An active field shows its text without an ellipsis
            if st.text_overflow.is_some() && e.attr("autofocus").is_none() {
                Rc::make_mut(&mut s).text_overflow = st.text_overflow.clone()
            }
            Rc::new(self.bx(None, s, K::Box, k))
        };
        match nm {
            "button" => {
                let mut kids = self.pseudo(n, "before", &None);
                kids.extend(self.children(n, st, &None));
                kids.extend(self.pseudo(n, "after", &None));
                let mut v = self.wrap(Some(n), n, self.control_style(st), kids, None);
                let b = v.pop()?;
                let mut b = clone(&b);
                b.ctl = Some((Ctl::Button, 0.0, None));
                Some(vec![Rc::new(b)])
            }
            "textarea" => {
                let num = |k: &str, d: i32| e.attr(k).and_then(crate::hints::int).filter(|v| *v > 0).unwrap_or(d) as f32;
                let (cols, rows) = (num("cols", 20), num("rows", 2));
                let t = dom.text_of(n);
                let (s, t) = if t.is_empty() && e.attr("placeholder").is_some() {
                    let mut s = ph().map(|s| (*s).clone()).unwrap_or(Style::child_of(st, &self.c.init));
                    s.display = Disp::Block;
                    (Rc::new(s), e.attr("placeholder").unwrap().to_string())
                } else {
                    (block(st, st.ws != WsCollapse::Collapse, !st.nowrap), t)
                };
                // field-sizing: content: the size of the text
                let dims = if st.field_content {
                    (t.split('\n').map(|l| self.width(&s, l)).fold(0.0, f32::max).ceil(), None)
                } else {
                    // Room for the scrollbars
                    let bar = [15.0, 10.0, 0.0][st.sb_width.min(2) as usize] * z;
                    let (ox, oy) = if st.wm.vertical() { (st.ovy, st.ovx) } else { (st.ovx, st.ovy) };
                    let side = if matches!(oy, Overflow::Hidden | Overflow::Clip) { 0.0 } else { bar };
                    ((cols * avg).ceil() + side, Some(rows * lh + if ox == Overflow::Scroll { bar } else { 0.0 }))
                };
                let mut v = make(Ctl::Area, dims.0, dims.1, vec![line(&s, &t)])?;
                // A field is not laid out in columns
                if crate::layout::multicol(&v[0].st) {
                    let mut b = clone(&v[0]);
                    let s = Rc::make_mut(&mut b.st);
                    (s.col_count, s.col_width, s.col_height) = (None, None, None);
                    v[0] = Rc::new(b)
                }
                // "visible" means "auto" in a field
                if v[0].st.ovx == Overflow::Visible || v[0].st.ovy == Overflow::Visible {
                    let mut b = clone(&v[0]);
                    let s = Rc::make_mut(&mut b.st);
                    for o in [&mut s.ovx, &mut s.ovy] {
                        if *o == Overflow::Visible {
                            *o = Overflow::Auto
                        }
                    }
                    v[0] = Rc::new(b)
                }
                Some(v)
            }
            "select" => {
                let mut opts = vec![];
                dom.walk_tree(n, &mut |x| {
                    if dom.is_html(x, "option") {
                        opts.push(x)
                    }
                });
                let label = |x: NodeId| -> String {
                    let t = dom.attr(x, "label").filter(|l| !l.is_empty());
                    // Spaces written in the attribute stay
                    if let Some(l) = t {
                        return l.replace(['\n', '\t', '\r'], " ");
                    }
                    let t = dom.text_of(x);
                    t.split_ascii_whitespace().collect::<Vec<_>>().join(" ")
                };
                let size = e.attr("size").and_then(crate::hints::int).unwrap_or(0);
                if e.attr("multiple").is_some() || size > 1 {
                    let rows = if size > 0 { size } else { 4 } as f32;
                    let kids = if st.contain & 1 == 0 { self.block_kids(st, self.children(n, st, &None).into_iter().filter(|k| !blank(k) && !(matches!(k.k, K::Text(_)) && dom.parent(k.src.0 as usize) == Some(n))).collect()) } else { vec![] };
                    if st.bare_sel {
                        return Some(self.wrap(Some(n), n, st.clone(), kids, None));
                    }
                    let rh = lh.max(st.font_size * 1.2) + 1.0;
                    return make(Ctl::List, 0.0, Some((rows * rh).round()), kids);
                }
                let sel = opts.iter().rev().copied().find(|&o| dom.attr(o, "selected").is_some()).or(opts.first().copied());
                if st.bare_sel {
                    return Some(self.bare_select(n, st, sel, &label));
                }
                if st.contain & 1 != 0 {
                    opts.clear()
                }
                let w = match sel.filter(|_| st.field_content) {
                    Some(o) => self.width(st, &label(o)),
                    // An option in a group counts four more spaces, as in the open list
                    None => opts.iter().map(|&o| self.width(st, &(if dom.ups(o).any(|p| dom.is_html(p, "optgroup")) { "    " } else { "" }.to_string() + &label(o)))).fold(0.0, f32::max),
                };
                let mut s = (*block(st, true, false)).clone();
                let mut extra = 0.0;
                if st.appearance {
                    s.padding = [LP::Px(z), LP::Px(16.0 * z), LP::Px(z), LP::Px(4.0 * z)];
                    if st.rtl() {
                        s.padding.swap(1, 3)
                    }
                    extra = 20.0 * z
                }
                if let Lh::Normal = st.line_height {
                    s.line_height = Lh::Px(f.asc + f.desc)
                }
                // Text that is too long stops before the arrow
                (s.ovx, s.ovy) = (Overflow::Clip, Overflow::Clip);
                s.ov_clip_margin = (BoxRef::Content, 0.0);
                make(Ctl::Select, w.ceil() + extra, None, vec![line(&Rc::new(s), &sel.map(label).unwrap_or_default())])
            }
            "progress" | "meter" => {
                let bar = nm == "progress";
                let ctl = if bar { Ctl::Progress } else { Ctl::Meter };
                if st.appearance && !st.themed {
                    return make(ctl, 0.0, None, vec![]);
                }
                // Without the system look: a bar and its filled part
                let part = |k: &str, kids: Vec<B>, w: Option<f32>| {
                    let mut s = (**self.c.pseudo.get(&(n, k.into()))?).clone();
                    if s.display == Disp::None {
                        return None;
                    }
                    if let Some(w) = w {
                        s.width = Size::Len(LP::Pct(w * 100.0))
                    }
                    Some(Rc::new(self.bx(None, Rc::new(s), K::Box, kids)))
                };
                let (t, zone) = crate::controls::gauge(e, bar);
                let kind = if bar { "-webkit-progress-value" } else { ["-webkit-meter-optimum-value", "-webkit-meter-suboptimum-value", "-webkit-meter-even-less-good-value"][zone] };
                let v = part(kind, vec![], Some(t.unwrap_or(0.0)));
                let mut kids: Vec<B> = part(if bar { "-webkit-progress-bar" } else { "-webkit-meter-bar" }, v.into_iter().collect(), None).into_iter().collect();
                if !bar {
                    // The gauge takes the middle half
                    let mut s = (*block(st, false, true)).clone();
                    (s.width, s.height) = (Size::Len(LP::Pct(100.0)), Size::Len(LP::Pct(50.0)));
                    let mid = Rc::new(self.bx(None, Rc::new(s), K::Box, kids));
                    let mut s = (*block(st, false, true)).clone();
                    (s.width, s.height, s.display) = (Size::Len(LP::Pct(100.0)), Size::Len(LP::Pct(100.0)), Disp::Flex);
                    s.ai = Align { k: Al::Center, ..s.ai };
                    kids = vec![Rc::new(self.bx(None, Rc::new(s), K::Box, vec![mid]))]
                }
                make(ctl, 0.0, None, kids)
            }
            _ => {
                let t = input_type(e);
                let v = e.attr("value").unwrap_or("");
                match t.as_str() {
                    "checkbox" | "radio" if !st.appearance => {
                        // Without the system look, a simple box
                        let mut k = self.pseudo(n, "before", &None);
                        k.extend(self.pseudo(n, "after", &None));
                        Some(self.wrap(Some(n), n, self.control_style(st), k, None))
                    }
                    "checkbox" | "radio" => {
                        // 13 px, without padding or border: the system look erases them. Nothing without it
                        let c = if st.appearance { 13.0 * z } else { 0.0 };
                        let v = make(if t == "radio" { Ctl::Radio } else { Ctl::Check }, c, Some(c), vec![]);
                        if st.padding.iter().all(|p| *p == LP::ZERO) && st.border.iter().all(|b| b.width() == 0.0) {
                            return v;
                        }
                        v.map(|v| {
                            v.iter()
                                .map(|b| {
                                    let mut b = clone(b);
                                    let s = Rc::make_mut(&mut b.st);
                                    s.padding = [LP::ZERO; 4];
                                    s.border.iter_mut().for_each(|b| b.s = BStyle::None);
                                    Rc::new(b)
                                })
                                .collect()
                        })
                    }
                    "range" => {
                        let get = |k: &str| self.c.pseudo.get(&(n, k.into())).cloned();
                        let (Some(rail), Some(knob)) = (get("-webkit-slider-runnable-track"), get("-webkit-slider-thumb")) else {
                            // Tick marks need more height
                            let tall = if crate::controls::marks(dom, n).is_some() { 22.0 } else { 16.0 };
                            return make(Ctl::Range, 129.0 * z, Some(tall * z), vec![]);
                        };
                        let t = crate::controls::slide(e);
                        let room = |g: f32| {
                            let mut s = (*block(st, false, true)).clone();
                            (s.grow, s.basis) = (g, Size::Len(LP::ZERO));
                            Rc::new(self.bx(None, Rc::new(s), K::Box, vec![]))
                        };
                        let mut kids = vec![room(t)];
                        if knob.display != Disp::None {
                            let mut s = (*knob).clone();
                            (s.grow, s.shrink) = (0.0, 0.0);
                            if s.appearance || st.appearance {
                                s.appearance = true;
                                let d = Size::Len(LP::Px(16.0 * z));
                                (s.width, s.height) = (d.clone(), d)
                            }
                            let own = s.appearance;
                            let mut b = self.bx(None, Rc::new(s), K::Box, vec![]);
                            if own {
                                b.ctl = Some((Ctl::Thumb, 16.0 * z, Some(16.0 * z)))
                            }
                            kids.push(Rc::new(b))
                        }
                        kids.push(room(1.0 - t));
                        let mut s = (*rail).clone();
                        s.display = Disp::Flex;
                        s.ai = Align { k: Al::Start, ..s.ai };
                        let rail = Rc::new(self.bx(None, Rc::new(s), K::Box, kids));
                        let mut s = (*block(st, false, true)).clone();
                        (s.display, s.height) = (Disp::Flex, Size::Len(LP::Pct(100.0)));
                        let row = Rc::new(self.bx(None, Rc::new(s), K::Box, vec![rail]));
                        make(Ctl::Range, 129.0 * z, None, vec![row])
                    }
                    "color" => {
                        let get = |k: &str| self.c.pseudo.get(&(n, k.into())).cloned();
                        let kids = match (get("-webkit-color-swatch-wrapper"), get("-webkit-color-swatch")) {
                            (Some(o), Some(i)) => {
                                let mut s = (*i).clone();
                                let c = v.strip_prefix('#').filter(|v| v.len() == 6).and_then(|v| u32::from_str_radix(v, 16).ok()).unwrap_or(0);
                                s.bgc = crate::color::Color::rgb8((c >> 16) as u8, (c >> 8) as u8, c as u8);
                                let i = Rc::new(self.bx(None, Rc::new(s), K::Box, vec![]));
                                vec![Rc::new(self.bx(None, o, K::Box, vec![i]))]
                            }
                            _ => vec![],
                        };
                        make(Ctl::Color, 0.0, None, kids)
                    }
                    "submit" | "reset" | "button" => {
                        let d = match t.as_str() {
                            "submit" => "Submit",
                            "reset" => "Reset",
                            _ => "",
                        };
                        let v = if e.attr("value").is_some() { v } else { d };
                        let ist = self.anon_style(st, Disp::Inline);
                        let mut k = vec![];
                        k.push(self.text(&ist, if v.is_empty() { "\u{200b}" } else { v }));
                        if st.display.is_flex() || st.display.is_grid() {
                            // The text of an input button does not become a grid child
                            let mut s = (**st).clone();
                            s.display = if st.inline_block() { Disp::InlineBlock } else { Disp::Block };
                            let mut b = self.bx(Some(n), Rc::new(s), K::Box, k);
                            b.ctl = Some((Ctl::Button, 0.0, None));
                            return Some(vec![Rc::new(b)]);
                        }
                        make(Ctl::Button, 0.0, None, k)
                    }
                    "file" => {
                        let s = block(st, true, false);
                        let bs = self.c.pseudo.get(&(n, "file-selector-button".into())).cloned().unwrap_or_else(|| self.anon_style(st, Disp::InlineBlock));
                        let ist = self.anon_style(&bs, Disp::Inline);
                        let mut b = self.bx(None, bs, K::Box, vec![self.text(&ist, "Choose File")]);
                        b.ctl = Some((Ctl::Button, 0.0, None));
                        let ist = self.anon_style(&s, Disp::Inline);
                        let inner = self.bx(None, s, K::Box, vec![Rc::new(b), self.text(&ist, "No file chosen")]);
                        make(Ctl::File, 253.0 * z, None, vec![Rc::new(inner)])
                    }
                    "date" | "time" | "month" | "week" | "datetime-local" => {
                        let (shown, long, n) = dates(&t, v);
                        let w = long.iter().map(|x| self.width(st, x)).fold(0.0, f32::max) + 2.0 * n * z;
                        let mut row = (*block(st, true, false)).clone();
                        row.display = Disp::Flex;
                        row.ai = Align { k: Al::Center, ..row.ai };
                        let row = Rc::new(row);
                        let mut s = (*block(&row, true, false)).clone();
                        s.width = Size::Len(LP::Px(w.ceil()));
                        // The icon stays at the end of the field
                        (s.grow, s.shrink) = (1.0, 0.0);
                        s.padding = [LP::Px(z), LP::ZERO, LP::Px(z), LP::ZERO];
                        let s = Rc::new(s);
                        let mut k = vec![];
                        for (x, field) in shown {
                            let mut i = (*self.anon_style(&s, Disp::Inline)).clone();
                            if field {
                                i.padding[1] = LP::Px(z);
                                i.padding[3] = LP::Px(z)
                            }
                            let i = Rc::new(i);
                            let t = self.text(&self.anon_style(&i, Disp::Inline), &x);
                            k.push(Rc::new(self.bx(None, i, K::Inline, vec![t])))
                        }
                        let edit = Rc::new(self.bx(None, s, K::Box, k));
                        let mut i = (*block(&row, true, false)).clone();
                        let d = if t == "time" { st.font_size * 1.05 + 6.0 * z } else { st.font_size + 4.0 * z };
                        i.width = Size::Len(LP::Px(d));
                        i.height = Size::Len(LP::Px(d));
                        i.shrink = 0.0;
                        let gap = if t == "time" { 8.0 * z } else { 0.0 };
                        i.margin[if st.rtl() { 1 } else { 3 }] = Size::Len(LP::Px(gap));
                        i.appearance = true;
                        let mut i = self.bx(None, Rc::new(i), K::Box, vec![]);
                        i.ctl = Some((if t == "time" { Ctl::Clock } else { Ctl::Cal }, 0.0, None));
                        make(Ctl::Text, w.ceil() + d + gap, None, vec![Rc::new(self.bx(None, row, K::Box, vec![edit, Rc::new(i)]))])
                    }
                    _ => {
                        let size = e.attr("size").and_then(crate::hints::int).filter(|v| *v > 0).unwrap_or(20) as f32;
                        let (s, txt) = if v.is_empty() && e.attr("placeholder").is_some() {
                            let mut s = ph().map(|s| (*s).clone()).unwrap_or(Style::child_of(st, &self.c.init));
                            s.display = Disp::Block;
                            s.nowrap = true;
                            (Rc::new(s), e.attr("placeholder").unwrap().replace(['\n', '\r'], ""))
                        } else {
                            let d = match t.as_str() {
                                "password" => "•".repeat(v.chars().count()),
                                _ => v.replace(['\n', '\r'], ""),
                            };
                            (block(st, true, false), d)
                        };
                        // A line height smaller than the font's does not count
                        let mut s = s;
                        let g = self.c.fonts.primary(&s);
                        let nat = g.asc + g.desc + g.gap.round();
                        if match s.line_height { Lh::Normal => false, Lh::Num(k) => k * s.font_size < nat, Lh::Px(v) => v < nat } {
                            Rc::make_mut(&mut s).line_height = Lh::Normal
                        }
                        // The text is cut at the edge of the content, not in the padding
                        let ed = Rc::make_mut(&mut s);
                        (ed.ovx, ed.ovy) = (Overflow::Clip, Overflow::Clip);
                        // A height in percent or as a keyword brings the line height back to the font's
                        let lh = if matches!(st.height, Size::Auto | Size::Stretch) { lh.max(nat) } else { f.asc + f.desc + f.gap.round() };
                        // The field reserves room for the widest character of the font
                        let avg = avg.max(avg.round());
                        let mx = f.face.xmax.filter(|_| f.face.avg.is_some()).map(|a| (a * f.size).round()).unwrap_or(0.0);
                        let w = (size * avg + if mx > 0.0 { mx - avg } else { 0.0 }).ceil();
                        let w = if st.field_content { self.width(&s, &txt).ceil() + if t == "number" { 15.0 * z } else { 0.0 } } else { w };
                        make(Ctl::Text, w, Some(lh), vec![line(&s, &txt)])
                    }
                }
            }
        }
    }
    pub fn width(&self, st: &Style, t: &str) -> f32 {
        let mut c: Vec<char> = t.chars().collect();
        if st.ttransform != (0, false, false) {
            c = crate::inline::transform(st, &c, &mut false)
        }
        self.c.fonts.shape(&c, 0, c.len(), st, false).iter().map(|g| g.adv).sum()
    }
}
impl Repl {
    /// object-view-box: a part of the image becomes the image.
    fn show(&mut self, v: &Option<Rc<Shape>>) {
        let (Some(v), Some(w), Some(h), RK::Img(_)) = (v.as_deref(), self.w, self.h, &self.k) else { return };
        let Shape::Inset(e, _) = v else { return };
        let (x, y) = (e[3].raw(w) / w, e[0].raw(h) / h);
        let (a, b) = (1.0 - x - e[1].raw(w) / w, 1.0 - y - e[2].raw(h) / h);
        if a > 0.0 && b > 0.0 && (a * b).is_finite() {
            self.view = Some([x, y, a, b]);
            (self.w, self.h) = (Some(w * a), Some(h * b));
            self.ratio = Some(w * a / (h * b))
        }
    }
}
pub fn repl(i: Rc<Image>) -> Repl {
    let (w, h, ratio) = match &*i {
        Image::Bitmap(b) => (Some(b.w as f32), Some(b.h as f32), (b.h > 0).then_some(b.w as f32 / b.h as f32)),
        Image::Svg(s) => s.size(),
    };
    Repl { k: RK::Img(i), w, h, ratio, view: None, over: None }
}
pub fn clone(b: &B) -> Bx {
    Bx {
        id: b.id,
        node: b.node,
        anon: b.anon,
        st: b.st.clone(),
        fl: b.fl.clone(),
        k: b.k.clone(),
        kids: b.kids.clone(),
        edges: b.edges,
        wrap: b.wrap.clone(),
        ctl: b.ctl,
        marker: b.marker.clone(),
        legend: b.legend,
        lent: b.lent,
        letter: b.letter,
        root: b.root, of: b.of, shell: b.shell, mark: b.mark,
        ifc: Default::default(),
        src: b.src,
    }
}
/// Text made only of collapsing white space.
pub fn blank(k: &B) -> bool {
    match &k.k {
        K::Text(t) => match k.st.ws {
            WsCollapse::Collapse => t.iter().all(|c| matches!(c, ' ' | '\t' | '\n' | '\r' | '\u{c}')),
            WsCollapse::PreserveBreaks => t.iter().all(|c| matches!(c, ' ' | '\t')),
            _ => false,
        },
        _ => false,
    }
}

/// Text of a date field: displayed pieces (true: editable part), longest texts, number of parts.
fn dates(t: &str, v: &str) -> (Vec<(String, bool)>, Vec<String>, f32) {
    const M: [&str; 12] = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    let num = |s: &str, n: usize| (s.len() >= n && s.bytes().all(|c| c.is_ascii_digit())).then(|| s.parse::<u32>().ok()).flatten();
    let ymd = |s: &str| {
        let p: Vec<&str> = s.split('-').collect();
        let [y, m, d] = p[..] else { return None };
        Some((num(y, 4)?, num(m, 2).filter(|m| (1..=12).contains(m))?, num(d, 2).filter(|d| (1..=31).contains(d))?))
    };
    let hm = |s: &str| {
        let mut p = s.split(':');
        Some((num(p.next()?, 2).filter(|h| *h < 24)?, num(p.next()?, 2).filter(|m| *m < 60)?))
    };
    let mut out: Vec<(String, bool)> = vec![];
    let day = |out: &mut Vec<(String, bool)>, d: Option<(u32, u32, u32)>| {
        let (a, b, c) = d.map(|(y, m, d)| (format!("{m:02}"), format!("{d:02}"), format!("{y:04}"))).unwrap_or(("mm".into(), "dd".into(), "yyyy".into()));
        out.extend([(a, true), ("/".into(), false), (b, true), ("/".into(), false), (c, true)])
    };
    let hour = |out: &mut Vec<(String, bool)>, h: Option<(u32, u32)>| {
        let (a, b, c) = h.map(|(h, m)| (format!("{:02}", if h % 12 == 0 { 12 } else { h % 12 }), format!("{m:02}"), if h < 12 { "AM" } else { "PM" })).unwrap_or(("--".into(), "--".into(), "--"));
        out.extend([(a, true), (":".into(), false), (b, true), ("\u{202f}".into(), false), (c.into(), true)])
    };
    let s = |x: &[&str]| x.iter().map(|x| x.to_string()).collect::<Vec<_>>();
    match t {
        "date" => {
            day(&mut out, ymd(v));
            (out, s(&["mm/00/000000"]), 3.0)
        }
        "time" => {
            hour(&mut out, hm(v));
            (out, s(&["00:00\u{202f}AM", "00:00\u{202f}PM"]), 3.0)
        }
        "month" => {
            let d = ymd(&format!("{v}-01"));
            out.push((d.map(|d| M[d.1 as usize - 1].to_string()).unwrap_or("---------".into()), true));
            out.push((" ".into(), false));
            out.push((d.map(|d| format!("{:04}", d.0)).unwrap_or("----".into()), true));
            (out, M.iter().map(|m| format!("{m} 000000")).collect(), 2.0)
        }
        "week" => {
            let d = v.split_once("-W").and_then(|(y, w)| Some((num(y, 4)?, num(w, 2)?)));
            out.push(("Week ".into(), false));
            out.push((d.map(|d| format!("{:02}", d.1)).unwrap_or("--".into()), true));
            out.push((", ".into(), false));
            out.push((d.map(|d| format!("{:04}", d.0)).unwrap_or("----".into()), true));
            (out, s(&["Week 00, 000000"]), 2.0)
        }
        _ => {
            let d = v.split_once(['T', ' ']).and_then(|(a, b)| Some((ymd(a)?, hm(b)?)));
            day(&mut out, d.map(|d| d.0));
            out.push((", ".into(), false));
            hour(&mut out, d.map(|d| d.1));
            (out, s(&["mm/00/000000, 00:00\u{202f}AM", "mm/00/000000, 00:00\u{202f}PM"]), 6.0)
        }
    }
}

fn no_margin(k: &B, s: &[usize]) -> B {
    let mut b = clone(k);
    let mut st = (*b.st).clone();
    for i in s {
        st.margin[*i] = Size::Len(LP::ZERO)
    }
    b.st = Rc::new(st);
    Rc::new(b)
}
fn flat(st: &Style, s: usize) -> bool {
    st.border[s].width() == 0.0 && matches!(st.padding[s], LP::Px(v) if v == 0.0)
}
/// Empty block that margins go through.
fn hollow(k: &B, a: usize, z: usize) -> bool {
    let st = &k.st;
    match &k.k {
        K::Inline => k.kids.iter().all(|x| x.oof() || x.floating() || blank(x) || hollow(x, a, z)),
        K::Box => {
            let v = a % 2 == 1;
            let h = if v { &st.width } else { &st.height };
            let m = if v { &st.min_w } else { &st.min_h };
            let none = |s: &Size| s.is_auto() || matches!(s, Size::Len(LP::Px(v)) if *v == 0.0);
            matches!(st.display, Disp::Block | Disp::ListItem) && k.ctl.is_none() && !st.scrolls() && st.contain == 0 && none(h) && none(m) && flat(st, a) && flat(st, z) && k.kids.iter().all(|x| x.oof() || x.floating() || blank(x) || hollow(x, a, z))
        }
        _ => false,
    }
}
/// Removes the margins stuck to an edge of the container (`a`: this side, `z`: the opposite one).
fn trim_edge(kids: &mut [B], a: usize, z: usize, back: bool) {
    let n = kids.len();
    for i in 0..n {
        let i = if back { n - 1 - i } else { i };
        let k = &kids[i];
        if k.oof() || k.floating() {
            continue;
        }
        if k.inline_level() {
            return;
        }
        if hollow(k, a, z) {
            kids[i] = no_margin(k, &[a, z]);
            continue;
        }
        let mut b = clone(&no_margin(k, &[a]));
        let st = b.st.clone();
        let auto = !back || if a % 2 == 1 { st.width.is_auto() } else { st.height.is_auto() };
        if matches!(st.display, Disp::Block | Disp::ListItem) && matches!(b.k, K::Box) && flat(&st, a) && auto && !st.scrolls() && b.ctl.is_none() {
            trim_edge(&mut b.kids, a, z, back)
        }
        kids[i] = Rc::new(b);
        return;
    }
}
/// An anonymous box breaks its lines like the block that contains it.
fn cutting(st: &Style, a: B) -> B {
    if st.text_overflow.is_none() || st.ovx == Overflow::Visible {
        return a;
    }
    let mut b = clone(&a);
    Rc::make_mut(&mut b.st).text_overflow = st.text_overflow.clone();
    Rc::new(b)
}
