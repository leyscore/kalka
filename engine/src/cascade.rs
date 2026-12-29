//! Cascade: rule matching, inheritance, variables, animations.
use crate::copy;
use crate::css::*;
use crate::dom::*;
use crate::fonts::Fonts;
use crate::props::{self, Cx};
use crate::style::*;
use std::cell::{Cell, RefCell};
use crate::hash::HashMap;
use std::collections::HashSet;
use std::rc::Rc;

use crate::vars::{own, Toks};
type VarMap = HashMap<Rc<str>, Toks>;
type Frames = Rc<Vec<(Vec<f32>, Rc<Vec<Decl>>)>>;

struct Rule {
    sel: Selector,
    decls: Rc<Vec<Decl>>,
    cond: Vec<Cond>,
    /// Layer, then the same reversed for !important
    layer: [Rc<[u32]>; 2],
    /// Has ordinary, important declarations
    has: [bool; 2],
    /// Ids, classes or tags that an ancestor must carry, as fingerprints
    need: Vec<u32>,
    scope: Option<Rc<Scope>>,
    /// 0 browser, 2 author
    origin: u8,
    order: u32,
    /// Can target a host seen from its shadow tree
    hostish: bool,
    links: bool,
}
/// Rules of a tree (document or shadow tree), sorted by id, class or tag.
#[derive(Default)]
pub struct Tree {
    rules: Vec<Rule>,
    id: HashMap<Rc<str>, Vec<u32>>,
    class: HashMap<Rc<str>, Vec<u32>>,
    tag: HashMap<Rc<str>, Vec<u32>>,
    attr: HashMap<Rc<str>, Vec<u32>>,
    any: Vec<u32>,
    special: Vec<u32>,
    frames: HashMap<Rc<str>, Frames>,
    counters: HashMap<Rc<str>, Vec<Decl>>,
    tries: HashMap<Rc<str>, Vec<Decl>>,
}
#[derive(Clone)]
pub struct M {
    key: (u8, i32, Rc<[u32]>, (u32, u32, u32), i64, u32),
    decls: Rc<Vec<Decl>>,
    origin: u8,
    important: bool,
    /// Root of the tree that carries the rule
    tree: NodeId,
}
type Matched = Rc<Vec<M>>;
/// Columns of a block, and whether it can scroll towards the end of the block axis and of the inline axis.
#[derive(Clone, Copy, Default, PartialEq)]
pub struct Gauge {
    pub cols: usize,
    pub block: bool,
    pub inline: bool,
}
/// Original style of a scroll button: that of an ordinary button.
const SCROLL_BUTTON: &str = "writing-mode:horizontal-tb;margin:0;font:400 13.3333333px Arial;letter-spacing:normal;word-spacing:normal;line-height:normal;text-transform:none;text-indent:0;text-shadow:none;display:inline-block;appearance:auto;align-items:flex-start;text-align:center;padding:1px 6px;border:2px outset ButtonBorder;box-sizing:border-box;background-color:ButtonFace;color:ButtonText";
const SCROLL_BUTTON_OFF: &str = "color:light-dark(rgba(16,16,16,.3),rgba(255,255,255,.3));border-color:light-dark(rgba(118,118,118,.3),rgba(195,195,195,.3));background-color:light-dark(rgba(239,239,239,.3),rgba(19,1,1,.3))";
/// The retained declarations, by address, with the nature of the element (SVG, pseudo-element).
type ShareKey = (Vec<(usize, bool)>, u8);
/// Styles already computed, reused for elements with the same rules and equivalent parents.
#[derive(Default)]
struct Shared {
    /// Nature of a list of declarations: 0 shareable, 1 with the same parent only, 2 never
    /// Per declaration block: itself, `share_kind`, variables read
    kinds: HashMap<usize, (Rc<Vec<Decl>>, u8, Rc<Vec<Rc<str>>>)>,
    styles: HashMap<ShareKey, Vec<(Rc<Style>, Rc<Style>)>>,
    maps: HashMap<Vec<(Option<Rc<str>>, usize, bool)>, Rc<MatchMap>>,
}
/// Variables read by a value, fallbacks included.
fn refs(t: &[T], r: &mut Vec<Rc<str>>) {
    for x in t {
        match x {
            T::Func(f, a) => {
                if &**f == "var" {
                    if let Some(T::Ident(i)) = trim(a).first() {
                        r.push(i.clone())
                    }
                }
                refs(a, r)
            }
            T::Block(_, a) => refs(a, r),
            _ => {}
        }
    }
}
fn share_kind(d: &[Decl]) -> u8 {
    fn wide(t: &[T]) -> bool {
        t.iter().any(|t| match t {
            T::Ident(k) => WIDE.iter().any(|w| k.eq_ignore_ascii_case(w)),
            T::Func(_, a) | T::Block(_, a) => wide(a),
            _ => false,
        })
    }
    if d.iter().any(|d| own(&d.value) || d.name.starts_with("anim") || d.name.starts_with("-webkit-anim")) {
        2
    } else if d.iter().any(|d| &*d.name == "all" || wide(&d.value)) {
        1
    } else {
        0
    }
}
/// Reach of a page's selectors: what an edit can change beyond the element and its descendants.
#[derive(Default)]
pub struct Reach {
    /// `:has()`, `@scope`: the whole document
    pub all: bool,
    /// Neighbours, rank among siblings, `:empty`: the siblings and their descendants
    pub kin: bool,
    pub attrs: Vec<Rc<str>>,
}
/// Starting style of a drop-down list with `appearance: base-select`.
const BARE: &str = "opacity:1;display:inline-flex;font:inherit;color:inherit;letter-spacing:inherit;word-spacing:inherit;line-height:inherit;text-transform:inherit;text-indent:inherit;text-shadow:inherit;text-align:inherit;background-color:transparent;border:1px solid currentColor;border-radius:.5em;padding-block:.25em;padding-inline:.5em;gap:.5em;min-inline-size:calc-size(auto,max(size,24px));min-block-size:calc-size(auto,max(size,24px,1lh));box-sizing:border-box;align-items:normal;white-space:normal";
/// The same for an open list (`size`, `multiple`), then for what it contains.
const LIST: &str = "opacity:1;font:inherit;color:inherit;letter-spacing:inherit;word-spacing:inherit;line-height:inherit;text-transform:inherit;text-indent:inherit;text-shadow:inherit;text-align:inherit;background-color:transparent;border:1px solid currentColor;border-radius:0;overflow-inline:auto;overflow-block:auto;box-sizing:content-box;align-items:normal;vertical-align:baseline;white-space:normal;block-size:calc(max(24px,1lh)*";
const ITEM: &str = "background-color:transparent;min-inline-size:24px;min-block-size:max(24px,1lh);padding:0 .5em;display:flex;align-items:center;gap:.5em;white-space:nowrap;font-weight:inherit";
const TITLE: &str = "font-weight:bolder;padding:0 .5em;min-block-size:1lh";
const DIM: &str = "color:color-mix(in lab,currentColor 50%,transparent)";


impl Reach {
    fn selector(&mut self, s: &Selector) {
        for (c, l) in &s.parts {
            self.kin |= matches!(c, Comb::Next | Comb::Later);
            for x in l {
                match x {
                    Simple::Attr { name, .. } => self.attrs.push(name.to_ascii_lowercase().into()),
                    Simple::Has(_) | Simple::Scope | Simple::Host(_) | Simple::Slotted(_) | Simple::Part(_) => self.all = true,
                    Simple::Nth { of, .. } => {
                        self.kin = true;
                        of.iter().flat_map(|l| l.iter()).for_each(|s| self.selector(s))
                    }
                    Simple::Is(l) | Simple::Where(l) | Simple::Not(l) => l.iter().for_each(|s| self.selector(s)),
                    Simple::Pseudo(p) => self.kin |= &**p == "empty",
                    _ => {}
                }
            }
        }
    }
}
/// The last rule, in order, asks for `appearance: base-select`.
fn bare(l: &[M]) -> bool {
    l.iter().rev().find_map(|m| m.decls.iter().rev().find(|d| d.important == m.important && matches!(&*d.name, "appearance" | "-webkit-appearance")).map(|d| d.value.iter().any(|t| t.is("base-select")))) == Some(true)
}
type MatchMap = HashMap<Option<Rc<str>>, Matched>;

pub struct Prop {
    pub inherits: bool,
    pub initial: Option<Toks>,
    pub syntax: String,
}

pub struct Cascade<'a> {
    pub dom: &'a Dom,
    pub fonts: &'a Fonts,
    pub res: &'a crate::res::Res,
    pub vw: f32,
    /// SVG image seen by an element in dark theme (see `res::themed`).
    pub dark: bool,
    pub vh: f32,
    pub url: String,
    trees: HashMap<NodeId, Tree>,
    ua: Rc<Tree>,
    pub props: HashMap<Rc<str>, Prop>,
    /// A registered property is not inherited
    own_props: bool,
    pub init: Rc<Style>,
    inits: RefCell<Vec<Rc<Style>>>,
    pub styles: Vec<Option<Rc<Style>>>,
    pub pseudo: HashMap<(NodeId, Rc<str>), Rc<Style>>,
    matched: Vec<Option<Rc<MatchMap>>>,
    pub containers: HashMap<NodeId, (f32, f32)>,
    pub has_container: bool,
    /// The page has scroll markers or buttons; elements whose scrolling must be measured, and those measures
    pub marked: bool,
    pub gauged: Vec<NodeId>,
    /// Scrolling element whose group receives the marker of this element
    pub homes: HashMap<NodeId, NodeId>,
    pub gauges: HashMap<NodeId, Gauge>,
    /// An @container rule looks at styles, not only at sizes
    pub style_queries: bool,
    /// Elements for which a retained rule depends on a container
    fluid: RefCell<HashSet<NodeId>>,
    pub root_fs: f32,
    pub root_lh: f32,
    /// Metrics of the root font, read by the units rex, rch, rcap and ric
    root_m: [f32; 4],
    reach: std::cell::OnceCell<Reach>,
    classes: Vec<Vec<Rc<str>>>,
    /// Slot that receives a node
    pub slot_of: HashMap<NodeId, NodeId>,
    pub assigned: HashMap<NodeId, Vec<NodeId>>,
    hosts: HashMap<NodeId, NodeId>,
    vis: std::cell::Cell<bool>,
    in_has: std::cell::Cell<bool>,
    has_cache: RefCell<HashMap<(usize, NodeId), bool>>,
    /// For each scope, the last element looked at and the roots that contain it
    scopes: RefCell<HashMap<usize, ((NodeId, bool, Option<NodeId>), Rc<[(i64, NodeId)]>)>>,
    nth_cache: RefCell<HashMap<(NodeId, bool, bool), i32>>,
    pub target: Option<NodeId>,
    meta_lang: Cell<Option<NodeId>>,
    /// style attributes already read
    inline: RefCell<HashMap<String, Rc<Vec<Decl>>>>,
    shared: RefCell<Shared>,
    /// Variables already passed from a parent to its children
    handed: RefCell<HashMap<(usize, usize), (Vars, Vars)>>,
    /// Element copied by a "use": its rules are looked up as in a separate tree
    pub cut: Cell<Option<NodeId>>,
    copies: RefCell<HashMap<(NodeId, NodeId), Rc<MatchMap>>>,
    /// Marks of the ancestors of the last element seen, one level per ancestor
    above: RefCell<Vec<(NodeId, Box<Bloom>)>>,
}

/// The selector tells visited links apart.
fn links(s: &Selector) -> bool {
    s.parts.iter().flat_map(|p| p.1.iter()).any(|x| match x {
        Simple::Pseudo(p) => matches!(&**p, "visited" | "link"),
        Simple::Is(l) | Simple::Where(l) | Simple::Not(l) => l.iter().any(links),
        _ => false,
    })
}
fn hostish(s: &Selector) -> bool {
    s.parts.iter().any(|p| {
        p.1.iter().any(|x| match x {
            Simple::Host(_) | Simple::Scope => true,
            Simple::Is(l) | Simple::Where(l) | Simple::Not(l) => l.iter().any(hostish),
            _ => false,
        })
    })
}

/// What a rule is sorted by: any target necessarily carries one of these marks.
#[derive(Clone, Copy, PartialEq, PartialOrd)]
enum Mark {
    Tag,
    Attr,
    Class,
    Id,
}
fn marks(l: &[Simple]) -> Option<(Mark, Vec<(Mark, Rc<str>)>)> {
    let mut best: Option<(Mark, Vec<(Mark, Rc<str>)>)> = None;
    for s in l {
        let one = |m: Mark, x: &str| Some((m, vec![(m, x.to_ascii_lowercase().into())]));
        let k = match s {
            Simple::Id(x) => one(Mark::Id, x),
            Simple::Class(x) => one(Mark::Class, x),
            Simple::Tag(x, _) => one(Mark::Tag, x),
            Simple::Attr { name, .. } if !name.contains('|') => one(Mark::Attr, name),
            Simple::Is(l) | Simple::Where(l) if !l.is_empty() => {
                let v: Option<Vec<_>> = l.iter().map(|s| marks(&s.parts[0].1)).collect();
                v.map(|v| (v.iter().fold(Mark::Id, |a, x| if x.0 < a { x.0 } else { a }), v.into_iter().flat_map(|x| x.1).collect()))
            }
            _ => None,
        };
        if let Some(k) = k {
            if best.as_ref().is_none_or(|b| k.0 > b.0 || k.0 == b.0 && k.1.len() < b.1.len()) {
                best = Some(k)
            }
        }
    }
    best
}
fn print(kind: u8, s: &str) -> u32 {
    use std::hash::Hasher;
    let mut h = crate::hash::Quick::default();
    h.write_u8(kind);
    s.bytes().for_each(|b| h.write_u8(b.to_ascii_lowercase()));
    (h.finish() >> 20) as u32
}
/// Fingerprints that the ancestors of a target must carry.
fn needs(s: &Selector, above: bool, v: &mut Vec<u32>) {
    for (i, (c, l)) in s.parts.iter().enumerate() {
        if i > 0 && matches!(c, Comb::Next | Comb::Later) {
            continue;
        }
        let up = above || i > 0;
        for x in l {
            match x {
                Simple::Id(x) if up => v.push(print(0, x)),
                Simple::Class(x) if up => v.push(print(1, x)),
                Simple::Tag(x, _) if up => v.push(print(2, x)),
                Simple::Attr { name, .. } if up && !name.contains('|') => v.push(print(3, name)),
                Simple::Is(l) | Simple::Where(l) if l.len() == 1 => needs(&l[0], up, v),
                _ => {}
            }
        }
    }
}
/// Marks of the ancestors of an element, stored as bits: absent means absent.
type Bloom = [u64; 64];
fn bits(h: u32) -> [(usize, u64); 2] {
    [h, h >> 13].map(|h| ((h >> 6) as usize % 64, 1 << (h % 64)))
}

impl Tree {
    fn add(&mut self, r: Rule) {
        let i = self.rules.len() as u32;
        let low = &r.sel.parts[0].1;
        if r.hostish || low.iter().any(|x| matches!(x, Simple::Slotted(_) | Simple::Part(_))) {
            self.special.push(i)
        }
        if !low.iter().any(|x| matches!(x, Simple::Slotted(_) | Simple::Part(_) | Simple::Host(_))) {
            match marks(low) {
                Some((_, l)) => {
                    for (m, x) in l {
                        let t = match m {
                            Mark::Id => &mut self.id,
                            Mark::Class => &mut self.class,
                            Mark::Attr => &mut self.attr,
                            Mark::Tag => &mut self.tag,
                        };
                        t.entry(x).or_default().push(i)
                    }
                }
                None => self.any.push(i),
            }
        }
        self.rules.push(r);
    }
}

/// Makes the addresses of a style sheet absolute.
pub fn absolutize(t: &mut [T], base: &str) {
    for x in t {
        match x {
            T::Url(u) if !u.starts_with('#') => *u = crate::res::join(base, u).into(),
            T::Func(n, a) => {
                let a = Rc::make_mut(a);
                if &**n == "image-set" || &**n == "-webkit-image-set" {
                    for y in a.iter_mut() {
                        if let T::Str(s) = y {
                            *y = T::Url(s.clone())
                        }
                    }
                }
                if &**n == "src" {
                    if let Some(T::Str(s)) = a.first() {
                        *x = T::Url(crate::res::join(base, s).into());
                        continue;
                    }
                }
                absolutize(a, base)
            }
            T::Block(_, a) => absolutize(Rc::make_mut(a).as_mut_slice(), base),
            _ => {}
        }
    }
}

#[derive(Default)]
struct Layers {
    order: Vec<Vec<Rc<str>>>,
}
impl Layers {
    fn key(&mut self, p: &[Rc<str>]) -> Vec<u32> {
        let mut k = vec![];
        for i in 1..=p.len() {
            let n = match self.order.iter().position(|x| x == &p[..i]) {
                Some(n) => n,
                None => {
                    self.order.push(p[..i].to_vec());
                    self.order.len() - 1
                }
            };
            k.push(n as u32)
        }
        // Outside layers: after all the layers
        k.push(u32::MAX);
        k
    }
}

pub fn css_text(d: Vec<u8>) -> String {
    css_text_as(d, None)
}
/// `hint`: encoding announced by the element that loads the sheet.
pub fn css_text_as(d: Vec<u8>, hint: Option<&str>) -> String {
    if d.starts_with(&[0xFF, 0xFE]) || d.starts_with(&[0xFE, 0xFF]) {
        let le = d[0] == 0xFF;
        let u: Vec<u16> = d[2..].chunks_exact(2).map(|c| if le { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) }).collect();
        return String::from_utf16_lossy(&u);
    }
    // Announced encoding: @charset, <?xml encoding>, <meta charset>
    let head: String = d[..d.len().min(1024)].iter().map(|&b| (b as char).to_ascii_lowercase()).collect();
    let mut label = None;
    if d.starts_with(b"@charset \"") {
        let r = &head[10..];
        label = r.find('"').filter(|&k| r[k..].starts_with("\";")).map(|k| &r[..k])
    } else if head.starts_with("@charset") {
    } else if !d.starts_with(&[0xEF, 0xBB, 0xBF]) {
        for k in ["<?xml", "<meta"] {
            for p in head.match_indices(k).map(|x| x.0) {
                let t = &head[p..head[p..].find('>').map(|e| p + e).unwrap_or(head.len())];
                if let Some(c) = t.find(if k == "<?xml" { "encoding" } else { "charset" }).map(|c| &t[c + if k == "<?xml" { 8 } else { 7 }..]) {
                    let c = c.trim_start_matches([' ', '=', '"', '\'']);
                    let e = c.find(['"', '\'', ' ', ';', '/', '?']).unwrap_or(c.len());
                    label = label.or(Some(&c[..e]))
                }
            }
        }
    }
    let enc = label.and_then(|l| encoding_rs::Encoding::for_label(l.as_bytes())).filter(|e| *e != encoding_rs::UTF_16LE && *e != encoding_rs::UTF_16BE);
    if let (None, Some(h)) = (enc, hint.and_then(|h| encoding_rs::Encoding::for_label(h.trim().as_bytes()))) {
        return h.decode(&d).0.into_owned();
    }
    match enc {
        Some(e) if e != encoding_rs::UTF_8 => return e.decode(&d).0.into_owned(),
        _ => {}
    }
    match String::from_utf8(d) {
        Ok(s) => s.trim_start_matches('\u{feff}').to_string(),
        Err(e) if enc.is_some() => String::from_utf8_lossy(e.as_bytes()).into_owned(),
        Err(e) => encoding_rs::WINDOWS_1252.decode(e.as_bytes()).0.into_owned(),
    }
}

const NO_METRICS: &dyn Fn(&Style) -> [f32; 5] = &|_| [8.0, 8.0, 12.0, 16.0, 18.0];
const WIDE: [&str; 5] = ["inherit", "initial", "unset", "revert", "revert-layer"];

impl<'a> Cascade<'a> {
    pub fn new(dom: &'a Dom, fonts: &'a Fonts, res: &'a crate::res::Res, url: &str, vw: f32, vh: f32) -> Cascade<'a> {
        let classes = dom
            .nodes
            .iter()
            .map(|n| match &n.kind {
                Kind::Element(e) => e.attr("class").map(|c| c.split_ascii_whitespace().map(|x| x.into()).collect()).unwrap_or_default(),
                _ => vec![],
            })
            .collect();
        let base = (0..dom.nodes.len()).filter(|&n| dom.is_html(n, "base")).find_map(|n| dom.attr(n, "href")).map(|h| crate::res::join(url, h)).unwrap_or(url.to_string());
        let mut c = Cascade {
            dom,
            fonts,
            res,
            vw,
            vh,
            url: base,
            trees: HashMap::default(),
            ua: Rc::default(),
            props: HashMap::default(),
            own_props: false,
            init: Rc::new(Style::default()),
            inits: RefCell::default(),
            styles: vec![],
            pseudo: HashMap::default(),
            matched: vec![],
            containers: HashMap::default(),
            has_container: false,
            marked: false,
            gauged: vec![],
            homes: HashMap::default(),
            gauges: HashMap::default(),
            style_queries: false,
            fluid: RefCell::default(),
            root_fs: 16.0,
            root_lh: 18.0,
            root_m: [8.0, 8.0, 12.0, 16.0],
            reach: Default::default(),
            classes,
            slot_of: HashMap::default(),
            assigned: HashMap::default(),
            hosts: dom.shadow.iter().map(|(h, s)| (*s, *h)).collect(),
            vis: Default::default(),
            dark: url.ends_with('\0'),
            in_has: Default::default(),
            has_cache: RefCell::default(),
            scopes: RefCell::default(),
            nth_cache: RefCell::default(),
            target: url.split_once('#').and_then(|x| dom.by_id(x.1)),
            meta_lang: Cell::new((0..dom.nodes.len()).find(|&n| dom.is_html(n, "meta") && dom.attr(n, "http-equiv").is_some_and(|h| h.eq_ignore_ascii_case("content-language")))),
            inline: RefCell::default(),
            shared: RefCell::default(),
            handed: RefCell::default(),
            cut: Cell::new(None),
            copies: RefCell::default(),
            above: RefCell::default(),
        };
        c.slots();
        c.load();
        c
    }
    /// Forgets what is only used to compute styles again.
    pub fn forget(&mut self) {
        self.shared = RefCell::default();
        self.inline = RefCell::default();
        self.handed = RefCell::default();
        self.has_cache = RefCell::default();
        self.scopes = RefCell::default();
        self.nth_cache = RefCell::default()
    }
    fn slots(&mut self) {
        for (&host, &sr) in &self.dom.shadow {
            let mut slots = vec![];
            self.dom.walk_tree(sr, &mut |n| {
                if self.dom.is_html(n, "slot") {
                    slots.push(n)
                }
            });
            for &c in &self.dom.nodes[host].children {
                let name = match &self.dom.nodes[c].kind {
                    Kind::Element(e) => e.attr("slot").unwrap_or(""),
                    Kind::Text(_) => "",
                    _ => continue,
                };
                if let Some(&s) = slots.iter().find(|&&s| self.dom.attr(s, "name").unwrap_or("") == name) {
                    self.slot_of.insert(c, s);
                    self.assigned.entry(s).or_default().push(c);
                }
            }
        }
    }
    pub fn supported(&self, n: &str, v: &[T]) -> bool {
        let i = Style::default();
        let mut st = i.clone();
        let cx = Cx { parent: &i, init: &i, root_fs: 16.0, root_lh: 18.0, vw: 800.0, vh: 600.0, cq: (0.0, 0.0), quirks: false, metrics: NO_METRICS, svg: false, night: false, script: 1.0 };
        if let [t] = trim(v) {
            if WIDE.iter().any(|k| t.is(k)) {
                let p = props::physical(n, &i);
                return props::inert(n) || names_of(p.as_deref().unwrap_or(n)).iter().all(|n| copy::copy(&mut st, &i, n));
            }
        }
        props::apply(&mut st, n, v, &cx)
    }
    #[allow(clippy::too_many_arguments)]
    fn parse_sheet(&self, css: &str, base: &str, anon: &mut u32, layer: Vec<Rc<str>>, cond: Vec<Cond>, depth: u32, out: &mut Vec<Item>) {
        let sup = |n: &str, v: &[T]| self.supported(n, v);
        let mut p = Parser { env: Env { width: self.vw, height: self.vh, dark: self.dark, supports: &sup }, out: vec![], anon: *anon, ns: vec![], base: base.to_string() };
        p.sheet(css, layer.clone(), cond.clone());
        *anon = p.anon;
        for it in p.out {
            match it {
                Item::Import { url, layer: l, cond: c } => {
                    let mut nl = layer.clone();
                    if let Some(l) = l {
                        nl.extend(l);
                        out.push(Item::LayerOrder(nl.clone()))
                    }
                    let mut nc = cond.clone();
                    nc.extend(c);
                    let u = crate::res::join(base, &url);
                    if depth < 8 {
                        if let Some((d, _)) = self.res.fetch(&u) {
                            self.parse_sheet(&css_text_as(d, self.charset().as_deref()), &u, anon, nl, nc, depth + 1, out)
                        }
                    }
                }
                x => out.push(x),
            }
        }
    }
    /// Encoding written in the page, when it is not UTF-8: it applies to its sheets without their own encoding.
    fn charset(&self) -> Option<String> {
        let dom = self.dom;
        let clean = |s: &str| {
            let s = s.trim_start_matches([' ', '=', '"', '\'']);
            s.split(['"', '\'', ' ', ';', '?']).next().unwrap_or("").to_string()
        };
        let mut l = None;
        if dom.xml {
            if let Some(Kind::ProcessingInstruction(p)) = dom.nodes[0].children.first().map(|&c| &dom.nodes[c].kind) {
                l = p.strip_prefix("xml ").and_then(|p| p.split_once("encoding")).map(|x| clean(x.1))
            }
        } else {
            l = dom.nodes.iter().take(200).find_map(|n| match &n.kind {
                Kind::Element(e) if e.name == "meta" => e.attr("charset").map(|c| c.trim().to_string()).or_else(|| e.attr("content").and_then(|c| c.split_once("charset")).map(|x| clean(x.1))),
                _ => None,
            })
        }
        l.filter(|l| encoding_rs::Encoding::for_label(l.as_bytes()).is_some_and(|e| e != encoding_rs::UTF_8 && e != encoding_rs::UTF_16LE && e != encoding_rs::UTF_16BE))
    }
    /// Style sheets of a tree, in document order: (text, base address).
    fn sheets(&self, r: NodeId) -> Vec<(String, String)> {
        let dom = self.dom;
        let mut src: Vec<(String, String)> = vec![];
        let wrap = |e: &Elem, c: String| match e.attr("media") {
            Some(m) if !m.trim().is_empty() => format!("@media {m}{{{c}\n}}"),
            _ => c,
        };
        dom.walk_tree(r, &mut |n| {
            if let Kind::ProcessingInstruction(p) = &dom.nodes[n].kind {
                if !p.starts_with("xml-stylesheet") || p.contains("text/xsl") {
                    return;
                }
                let Some(h) = p.split("href=").nth(1).filter(|h| h.len() > 1) else { return };
                let q = h.chars().next().unwrap();
                let h = h[1..].split(q).next().unwrap_or("");
                let u = crate::res::join(&self.url, &crate::html::decode_entities(h, true, &[]));
                match h.strip_prefix('#') {
                    Some(id) => {
                        if let Some(e) = dom.by_id(id) {
                            src.push((dom.text_of(e), self.url.clone()))
                        }
                    }
                    None => {
                        if let Some((d, _)) = self.res.fetch(&u) {
                            src.push((css_text_as(d, self.charset().as_deref()), u))
                        }
                    }
                }
                return;
            }
            let Some(e) = dom.elem(n) else { return };
            if e.name == "style" && matches!(e.ns, Ns::Html | Ns::Svg) {
                let ty = e.attr("type").unwrap_or("").trim();
                if ty.is_empty() || ty.eq_ignore_ascii_case("text/css") {
                    src.push((wrap(e, dom.text_of(n)), self.url.clone()))
                }
            } else if e.name == "link" && e.ns == Ns::Html {
                let rel = e.attr("rel").unwrap_or("").to_ascii_lowercase();
                let has = |k: &str| rel.split_ascii_whitespace().any(|x| x == k);
                let ty = e.attr("type").unwrap_or("").split(';').next().unwrap().trim();
                if has("stylesheet") && !has("alternate") && e.attr("disabled").is_none() && (ty.is_empty() || ty.eq_ignore_ascii_case("text/css")) {
                    if let Some(h) = e.attr("href").filter(|h| !h.is_empty()) {
                        let u = crate::res::join(&self.url, h);
                        if let Some((d, m)) = self.res.fetch(&u) {
                            if m.is_empty() || m.contains("css") || dom.quirks {
                                src.push((wrap(e, css_text_as(d, e.attr("charset").or(self.charset().as_deref()))), u))
                            }
                        }
                    }
                }
            }
        });
        src
    }
    fn load(&mut self) {
        props::ROOT_M.set([8.0, 8.0, 12.0, 16.0]);
        let mut anon = 0;
        let mut order = 0;
        // The browser's sheet does not depend on the page: read once per thread
        thread_local! {
            static UA: RefCell<[Option<(Rc<Tree>, u32, u32)>; 2]> = const { RefCell::new([None, None]) };
        }
        let old = self.dom.quirks as usize;
        let kept = UA.with(|u| u.borrow()[old].clone());
        if let Some((t, a, o)) = kept {
            (self.ua, anon, order) = (t, a, o)
        } else {
            let mut ua = vec![];
            self.parse_sheet(include_str!("ua.css"), "", &mut anon, vec![], vec![], 0, &mut ua);
            self.parse_sheet(include_str!("ua-svg.css"), "", &mut anon, vec![], vec![], 0, &mut ua);
            self.parse_sheet(include_str!("ua-math.css"), "", &mut anon, vec![], vec![], 0, &mut ua);
            if self.dom.quirks {
                self.parse_sheet(include_str!("ua-quirks.css"), "", &mut anon, vec![], vec![], 0, &mut ua)
            }
            self.ua = Rc::new(Self::install(ua, 0, &mut order));
            UA.with(|u| u.borrow_mut()[old] = Some((self.ua.clone(), anon, order)))
        }
        self.has_container |= self.dom.nodes.iter().any(|n| matches!(&n.kind, Kind::Element(e) if e.attr("style").is_some_and(cq_units)));
        let mut roots: Vec<NodeId> = vec![0];
        roots.extend(self.dom.shadow.values().copied());
        roots.sort();
        let mut faces: Vec<Vec<Decl>> = vec![];
        let mut pals = vec![];
        let mut feats = vec![];
        let mut flay = Layers::default();
        for r in roots {
            let mut items = vec![];
            for (css, u) in self.sheets(r) {
                self.has_container |= cq_units(&css);
                self.parse_sheet(&css, &u, &mut anon, vec![], vec![], 0, &mut items)
            }
            for i in &items {
                match i {
                    Item::FontFace(d) => faces.push(d.clone()),
                    Item::LayerOrder(l) => {
                        flay.key(l);
                    }
                    Item::FontFeature { fams, vals, layer } => {
                        flay.key(layer);
                        feats.push((layer.clone(), fams.clone(), vals.clone()))
                    }
                    Item::FontPalette { name, decls } => pals.push((name.clone(), decls.clone())),
                    Item::Property { name, decls } => {
                        let f = |n: &str| decls.iter().rev().find(|d| &*d.name == n).map(|d| d.value.clone());
                        let Some(T::Str(sy)) = f("syntax").and_then(|v| trim(&v).first().cloned()) else { continue };
                        let Some(inh) = f("inherits").and_then(|v| trim(&v).first().cloned()) else { continue };
                        let ini = f("initial-value");
                        if ini.is_none() && sy.trim() != "*" {
                            continue;
                        }
                        self.props.insert(name.clone(), Prop { inherits: inh.is("true"), initial: ini, syntax: sy.to_string() });
                    }
                    Item::Style { cond, .. } if !cond.is_empty() => {
                        self.has_container = true;
                        self.style_queries |= cond.iter().any(|c| c.0.iter().any(|(_, q)| to_text(q).contains("style(")))
                    }
                    _ => {}
                }
            }
            let t = Self::install(items, 2, &mut order);
            self.trees.insert(r, t);
        }
        let get = |u: &str| self.res.font(u);
        for f in &faces {
            self.fonts.add_face(f, &get)
        }
        feats.sort_by_cached_key(|f| flay.key(&f.0));
        for (_, fams, vals) in feats {
            for f in fams {
                for (k, n, v) in &vals {
                    self.fonts.named.borrow_mut().insert((f.clone(), k.to_string(), n.to_string()), v.clone());
                }
            }
        }
        for (n, d) in pals {
            self.palette(&n, &d)
        }
        self.own_props = self.props.values().any(|p| !p.inherits);
        let mut vars = Vars::default();
        for (n, p) in &self.props {
            if let Some(i) = &p.initial {
                vars.set(n, i.clone())
            }
        }
        let mut st = Style { vars, ..Style::default() };
        let mx = |s: &Style| self.fonts.metrics(s);
        let base = Rc::new(Style::default());
        let cx = self.cx(&base, &mx, false);
        self.type_vars(&mut st, &base, &cx, self.props.keys());
        for (n, p) in &mut self.props {
            p.initial = st.vars.get(n).cloned()
        }
        let vars = st.vars;
        // <meta name=color-scheme>: the page's starting theme
        let meta = |n: NodeId, k: &str| self.dom.attr(n, k).unwrap_or("").to_ascii_lowercase();
        let dark = (0..self.dom.nodes.len()).find(|&n| self.dom.is_html(n, "meta") && meta(n, "name") == "color-scheme").is_some_and(|n| {
            let c = meta(n, "content");
            let has = |w: &str| c.split_ascii_whitespace().any(|x| x == w);
            has("dark") && !has("light") && !has("normal")
        });
        self.init = Rc::new(Style { vars, dark, ..Style::default() });
        self.inits.borrow_mut().clear();
    }
    fn palette(&self, n: &str, d: &[Decl]) {
        let f = |k: &str| d.iter().rev().find(|x| &*x.name == k).map(|x| x.value.clone());
        let fams: Vec<String> = f("font-family")
            .and_then(|v| props::parse_family(&v))
            .unwrap_or_default()
            .into_iter()
            .filter_map(|x| if let Family::Name(n) = x { Some(n.to_string()) } else { None })
            .collect();
        let base = match f("base-palette").and_then(|v| trim(&v).first().cloned()) {
            Some(T::Num(v, _)) => (v as u16).min(0x7fff),
            Some(t) if t.is("light") => 0x8001,
            Some(t) if t.is("dark") => 0x8002,
            _ => 0,
        };
        let mut over = vec![];
        if let Some(v) = f("override-colors") {
            let st = Style::default();
            let cx = Cx { parent: &st, init: &st, root_fs: 16.0, root_lh: 18.0, vw: 0.0, vh: 0.0, cq: (0.0, 0.0), quirks: false, metrics: NO_METRICS, svg: false, night: false, script: 1.0 };
            for p in split_comma(&v) {
                let p = no_ws(p);
                if let (Some(i), Some(c)) = (p.first().and_then(|t| cx.num(&st, t)), p.get(1).and_then(|t| cx.color(&st, t))) {
                    over.push((i.round() as u16, c.srgb()))
                }
            }
        }
        self.fonts.add_palette(n, &fams, base, over)
    }
    fn install(items: Vec<Item>, origin: u8, order: &mut u32) -> Tree {
        let mut t = Tree::default();
        let mut lay = Layers::default();
        let mut raw = vec![];
        for i in items {
            match i {
                Item::Style { sel, decls, cond, layer, scope } => {
                    lay.key(&layer);
                    *order += 1;
                    raw.push((sel, decls, cond, layer, scope, *order))
                }
                Item::LayerOrder(l) => {
                    lay.key(&l);
                }
                Item::Keyframes { name, frames } => {
                    t.frames.insert(name, Rc::new(frames));
                }
                Item::PositionTry { name, decls } => {
                    t.tries.insert(name, decls);
                }
                Item::CounterStyle { name, decls } => {
                    t.counters.insert(name, decls);
                }
                _ => {}
            }
        }
        for (sel, decls, cond, layer, scope, order) in raw {
            let layer: Rc<[u32]> = lay.key(&layer).into();
            let layer = [layer.clone(), layer.iter().map(|x| u32::MAX - *x).collect()];
            let has = [false, true].map(|i| decls.iter().any(|d| d.important == i));
            for s in sel.iter() {
                let mut need = vec![];
                if !hostish(s) {
                    needs(s, false, &mut need);
                    need.sort_unstable();
                    need.dedup()
                }
                t.add(Rule { has, need, hostish: hostish(s), links: links(s), sel: s.clone(), decls: decls.clone(), cond: cond.clone(), layer: layer.clone(), scope: scope.clone(), origin, order })
            }
        }
        t
    }

    // ------------------------------------------------------------ selector matching
    fn root_of(&self, mut n: NodeId) -> NodeId {
        while let Some(p) = self.dom.parent(n) {
            n = p
        }
        n
    }
    fn siblings(&self, n: NodeId) -> impl Iterator<Item = NodeId> + '_ {
        let p = self.dom.parent(n);
        let cut = self.cut.get() == Some(n);
        p.into_iter().flat_map(|p| self.dom.nodes[p].children.iter().copied()).filter(move |&c| if cut { c == n } else { self.dom.elem(c).is_some() })
    }
    fn prev(&self, n: NodeId) -> Option<NodeId> {
        let mut r = None;
        for s in self.siblings(n) {
            if s == n {
                return r;
            }
            r = Some(s)
        }
        None
    }
    /// Elements of the document that match a list of selectors, in order.
    pub fn query(&self, css: &str) -> Vec<NodeId> {
        let l = crate::css::selectors(css);
        let mut v = vec![];
        self.dom.walk_tree(0, &mut |n| {
            if self.dom.elem(n).is_some() && self.any(&l, n, 0) {
                v.push(n)
            }
        });
        v
    }
    fn any(&self, l: &[Selector], n: NodeId, sc: NodeId) -> bool {
        l.iter().any(|s| s.pseudo.is_none() && self.matches(s, 0, n, sc))
    }
    /// Does the selector (from compound i) match n?
    pub fn matches(&self, s: &Selector, i: usize, n: NodeId, sc: NodeId) -> bool {
        let p = &s.parts[i].1;
        if !p.iter().all(|x| self.simple(x, n, sc)) || matches!(p[..], [Simple::Has(_)]) && self.dom.shadow.get(&n) == Some(&sc) {
            return false;
        }
        if i + 1 == s.parts.len() {
            return true;
        }
        // A shadow tree goes up to its host for ":host x"
        let up = |n: NodeId| -> Option<NodeId> {
            // nothing beyond the host
            if self.cut.get() == Some(n) || self.dom.shadow.get(&n) == Some(&sc) {
                return None;
            }
            let p = self.dom.parent(n)?;
            match self.dom.nodes[p].kind {
                Kind::Element(_) => Some(p),
                Kind::ShadowRoot if p == sc && hostish(s) => self.hosts.get(&p).copied(),
                _ => None,
            }
        };
        match s.parts[i + 1].0 {
            Comb::Child => up(n).is_some_and(|p| self.matches(s, i + 1, p, sc)),
            Comb::Desc => {
                let mut c = n;
                while let Some(p) = up(c) {
                    if self.matches(s, i + 1, p, sc) {
                        return true;
                    }
                    c = p
                }
                false
            }
            Comb::Next => self.prev(n).is_some_and(|p| self.matches(s, i + 1, p, sc)),
            Comb::Later => self.siblings(n).take_while(|&x| x != n).any(|x| self.matches(s, i + 1, x, sc)),
        }
    }
    fn lang(&self, n: NodeId) -> String {
        let mut c = Some(n);
        while let Some(x) = c {
            if let Some(l) = self.dom.elem(x).and_then(|e| e.attr("xml:lang").or(e.attr("lang"))) {
                return l.to_string();
            }
            c = self.dom.parent(x).or_else(|| self.hosts.get(&x).copied())
        }
        self.default_lang()
    }
    fn default_lang(&self) -> String {
        let c = self.meta_lang.get().and_then(|m| self.dom.attr(m, "content")).unwrap_or("").trim();
        if c.contains(',') { String::new() } else { c.to_string() }
    }
    /// True if the element reads from right to left according to its attributes.
    pub fn dir_of(&self, n: NodeId) -> bool {
        let mut c = Some(n);
        while let Some(x) = c {
            if let Some(e) = self.dom.elem(x) {
                match e.attr("dir").map(|d| d.to_ascii_lowercase()).as_deref() {
                    Some("rtl") => return true,
                    Some("ltr") => return false,
                    Some("auto") => return self.auto_dir(x).unwrap_or(false),
                    _ if e.name == "bdi" && e.ns == Ns::Html => return self.auto_dir(x).unwrap_or(false),
                    _ => {}
                }
            }
            c = self.dom.parent(x).or_else(|| self.hosts.get(&x).copied())
        }
        false
    }
    fn auto_dir(&self, n: NodeId) -> Option<bool> {
        let e = self.dom.elem(n)?;
        if e.name == "input" {
            return strong(e.attr("value").unwrap_or(""));
        }
        let kids = match self.assigned.get(&n) {
            Some(a) if e.name == "slot" => a,
            _ => &self.dom.nodes[n].children,
        };
        for &c in kids {
            let r = match &self.dom.nodes[c].kind {
                Kind::Text(t) => strong(t),
                Kind::Element(e) if !matches!(e.name.as_str(), "bdi" | "script" | "style" | "textarea") && e.attr("dir").is_none() => self.auto_dir(c),
                _ => None,
            };
            if r.is_some() {
                return r;
            }
        }
        None
    }
    fn nth(&self, n: NodeId, of_type: bool, last: bool) -> i32 {
        if let Some(&r) = self.nth_cache.borrow().get(&(n, of_type, last)) {
            return r;
        }
        let mut l: Vec<NodeId> = self.siblings(n).collect();
        if l.is_empty() {
            return 1;
        }
        if last {
            l.reverse()
        }
        let mut c = self.nth_cache.borrow_mut();
        let mut counts: HashMap<(&str, Ns), i32> = HashMap::default();
        for (i, &x) in l.iter().enumerate() {
            let v = if of_type {
                let e = self.dom.elem(x).unwrap();
                let k = counts.entry((e.name.as_str(), e.ns)).or_insert(0);
                *k += 1;
                *k
            } else {
                i as i32 + 1
            };
            c.insert((x, of_type, last), v);
        }
        c[&(n, of_type, last)]
    }
    fn simple(&self, s: &Simple, n: NodeId, sc: NodeId) -> bool {
        let Some(e) = self.dom.elem(n) else { return false };
        // A host is only visible from its shadow tree through :host
        if self.dom.shadow.get(&n) == Some(&sc) {
            return self.on_host(s, n, sc) == Some(true);
        }
        let html = e.ns == Ns::Html && !self.dom.xml;
        match s {
            Simple::Any => true,
            Simple::Tag(lower, raw) => {
                if html {
                    **lower == *e.name
                } else {
                    **raw == *e.name
                }
            }
            Simple::Ns(u) => e.ns == Ns::of(u.as_deref().unwrap_or("")),
            Simple::Id(i) => e.attr("id").is_some_and(|x| if self.dom.quirks { x.eq_ignore_ascii_case(i) } else { x == &**i }),
            Simple::Class(c) => self.classes[n].iter().any(|x| if self.dom.quirks { x.eq_ignore_ascii_case(c) } else { x == c }),
            Simple::Attr { name, op, val, ci } => {
                let v = match name.strip_prefix("*|") {
                    Some(l) => e.attrs.iter().find(|a| a.0.rsplit(':').next() == Some(l)),
                    None => {
                        let nm = name.strip_prefix('|').unwrap_or(name);
                        e.attrs.iter().find(|a| if html { a.0.eq_ignore_ascii_case(nm) } else { a.0 == nm })
                    }
                };
                let Some((_, v)) = v else { return false };
                const CI: &[&str] = &[
                    "type", "align", "dir", "lang", "media", "method", "rel", "shape", "valign", "bgcolor", "checked", "charset", "color", "disabled", "enctype", "face", "frame", "hreflang", "http-equiv", "language", "multiple",
                    "nowrap", "rules", "scope", "selected", "target", "text", "vlink", "link", "clear", "compact", "noshade", "axis", "codetype", "declare", "defer", "direction", "nohref", "noresize", "readonly", "rev", "scrolling",
                    "valuetype", "accept", "accept-charset", "alink",
                ];
                if ci.unwrap_or(html && CI.contains(&&*name.to_ascii_lowercase())) {
                    attr_op(*op, &v.to_ascii_lowercase(), &val.to_ascii_lowercase())
                } else {
                    attr_op(*op, v, val)
                }
            }
            Simple::Is(l) | Simple::Where(l) => self.any(l, n, sc),
            Simple::Not(l) => !self.any(l, n, sc),
            // A :has() inside another one, even through &, never matches
            Simple::Has(_) if self.in_has.get() => false,
            Simple::Has(l) => {
                let k = (Rc::as_ptr(l) as *const () as usize, n);
                if let Some(&r) = self.has_cache.borrow().get(&k) {
                    return r;
                }
                let v = self.vis.replace(false);
                self.in_has.set(true);
                let r = l.iter().any(|(c, s)| self.has(*c, s, n));
                self.vis.set(v);
                self.in_has.set(false);
                self.has_cache.borrow_mut().insert(k, r);
                r
            }
            Simple::Nth { a, b, last, of_type, of } => {
                let i = match of {
                    Some(l) => {
                        if !self.any(l, n, sc) {
                            return false;
                        }
                        let sib: Vec<NodeId> = self.siblings(n).filter(|&x| self.any(l, x, sc)).collect();
                        let i = sib.iter().position(|&x| x == n).unwrap_or(0);
                        (if *last { sib.len().max(1) - i } else { i + 1 }) as i32
                    }
                    None => self.nth(n, *of_type, *last),
                };
                if *a == 0 { i == *b } else { (i - b) % a == 0 && (i - b) / a >= 0 }
            }
            Simple::Pseudo(p) => self.pseudo_class(p, n, e),
            Simple::Lang(l) => {
                let g = self.lang(n).to_ascii_lowercase();
                l.iter().any(|w| lang_match(&g, &w.to_ascii_lowercase()))
            }
            Simple::Dir(rtl) => self.dir_of(n) == *rtl,
            Simple::Scope => n == sc || (matches!(self.dom.nodes[sc].kind, Kind::Document) && self.dom.root() == Some(n)),
            Simple::Host(_) => false,
            Simple::Slotted(_) | Simple::Part(_) => true,
            Simple::Never => false,
        }
    }
    /// Simple selector against a host seen from its shadow tree. `None`: it cannot designate it,
    /// and `:not()` does not make it true either.
    fn on_host(&self, s: &Simple, n: NodeId, sc: NodeId) -> Option<bool> {
        let of = |l: &[Selector]| {
            let mut r = None;
            for s in l.iter().filter(|s| s.pseudo.is_none()) {
                let p = &s.parts[0].1;
                let v = if s.parts.len() > 1 || p.iter().all(|x| matches!(x, Simple::Has(_))) { None } else { p.iter().map(|x| self.on_host(x, n, sc)).try_fold(true, |a, x| x.map(|x| a && x)) };
                match v {
                    Some(true) => return v,
                    Some(false) => r = v,
                    None => {}
                }
            }
            r
        };
        match s {
            Simple::Host(l) => Some(l.as_ref().is_none_or(|l| self.any(l, n, self.root_of(n)))),
            Simple::Scope => Some(true),
            Simple::Is(l) | Simple::Where(l) => of(l),
            Simple::Not(l) => of(l).map(|v| !v),
            Simple::Has(l) => Some(l.iter().any(|(c, s)| self.has_in(*c, s, sc))),
            _ => None,
        }
    }
    /// `:host:has(x)` searches in the shadow tree.
    fn has_in(&self, c: Comb, s: &Selector, sc: NodeId) -> bool {
        matches!(c, Comb::Desc | Comb::Child) && {
            let mut r = false;
            self.dom.walk_tree(sc, &mut |x| r = r || self.dom.elem(x).is_some() && self.matches(s, 0, x, sc) && (c == Comb::Desc || self.dom.parent(x) == Some(sc)));
            r
        }
    }
    fn has(&self, c: Comb, s: &Selector, n: NodeId) -> bool {
        let test = |x: NodeId| self.dom.elem(x).is_some() && self.has_match(s, 0, x, n, c);
        fn walk(d: &Dom, n: NodeId, f: &dyn Fn(NodeId) -> bool) -> bool {
            d.nodes[n].children.iter().any(|&c| f(c) || walk(d, c, f))
        }
        match c {
            Comb::Desc | Comb::Child => walk(self.dom, n, &test),
            _ => self.siblings(n).skip_while(|&x| x != n).skip(1).any(|x| test(x) || (s.parts.len() > 1 && walk(self.dom, x, &test))),
        }
    }
    /// Like `matches`, but the last compound must be linked to the anchor by the given combinator.
    fn has_match(&self, s: &Selector, i: usize, n: NodeId, anchor: NodeId, lead: Comb) -> bool {
        if !s.parts[i].1.iter().all(|x| if matches!(x, Simple::Scope) { n == anchor } else { self.simple(x, n, anchor) }) {
            return false;
        }
        let ups = |n: NodeId| std::iter::successors(self.dom.parent_elem(n), |&x| self.dom.parent_elem(x));
        let befores = |n: NodeId| self.siblings(n).take_while(move |&x| x != n);
        if i + 1 == s.parts.len() {
            return match lead {
                Comb::Desc => ups(n).any(|x| x == anchor) || n == anchor,
                Comb::Child => self.dom.parent(n) == Some(anchor),
                Comb::Next => self.prev(n) == Some(anchor),
                Comb::Later => befores(n).any(|x| x == anchor),
            };
        }
        let go = |p: NodeId| self.has_match(s, i + 1, p, anchor, lead);
        match s.parts[i + 1].0 {
            Comb::Child => self.dom.parent_elem(n).is_some_and(go),
            Comb::Desc => ups(n).any(go),
            Comb::Next => self.prev(n).is_some_and(go),
            Comb::Later => befores(n).any(go),
        }
    }
    pub fn disabled(&self, n: NodeId) -> bool {
        let e = self.dom.elem(n).unwrap();
        if !matches!(e.name.as_str(), "input" | "button" | "select" | "textarea" | "option" | "optgroup" | "fieldset") {
            return false;
        }
        if e.attr("disabled").is_some() {
            return true;
        }
        let mut c = n;
        while let Some(p) = self.dom.parent_elem(c) {
            if self.dom.attr(p, "disabled").is_some() {
                if self.dom.is_html(p, "optgroup") && e.name == "option" {
                    return true;
                }
                let first_legend = self.dom.is_html(c, "legend") && self.siblings(c).find(|&x| self.dom.is_html(x, "legend")) == Some(c);
                if self.dom.is_html(p, "fieldset") && !first_legend {
                    return true;
                }
            }
            c = p
        }
        false
    }
    fn pseudo_class(&self, p: &str, n: NodeId, e: &Elem) -> bool {
        let html = e.ns == Ns::Html;
        let nm = e.name.as_str();
        let form = html && matches!(nm, "input" | "button" | "select" | "textarea" | "option" | "optgroup" | "fieldset");
        let ty = || input_type(e);
        match p {
            "root" => self.dom.root() == Some(n) && self.cut.get() != Some(n),
            // At rest, the first link of a target group is the current one
            "target-current" => {
                let to = |x: NodeId| self.dom.is_html(x, "a") && self.dom.attr(x, "href").and_then(|h| h.strip_prefix('#')).is_some_and(|h| self.dom.by_id(h).is_some());
                let mut u = self.flat_parent(n).filter(|_| to(n));
                while let Some(p) = u.filter(|p| !self.styles[*p].as_ref().is_some_and(|s| s.targets)) {
                    u = self.flat_parent(p)
                }
                u.is_some_and(|u| {
                    let mut first = None;
                    self.dom.walk_tree(u, &mut |x| if first.is_none() && to(x) { first = Some(x) });
                    first == Some(n)
                })
            }
            "empty" => !self.dom.nodes[n].children.iter().any(|&c| match &self.dom.nodes[c].kind {
                Kind::Element(_) => true,
                Kind::Text(t) => !t.is_empty(),
                _ => false,
            }),
            "link" | "any-link" | "-webkit-any-link" => (html && matches!(nm, "a" | "area") && e.attr("href").is_some() && (&*p != "link" || !self.visited(e))) || (matches!(e.ns, Ns::Svg | Ns::MathMl) && nm == "a" && (e.attr("href").is_some() || e.attr("xlink:href").is_some())),
            "visited" => self.visited(e),
            "enabled" => form && !self.disabled(n),
            "disabled" => form && self.disabled(n),
            "checked" => {
                html && match nm {
                    "input" => matches!(ty().as_str(), "checkbox" | "radio") && e.attr("checked").is_some(),
                    "option" => e.attr("selected").is_some() || self.default_option(n),
                    _ => false,
                }
            }
            "indeterminate" => html && ((nm == "progress" && e.attr("value").is_none()) || (nm == "input" && ty() == "radio" && !self.radio_group(n))),
            "default" => html && ((nm == "input" && matches!(ty().as_str(), "checkbox" | "radio") && e.attr("checked").is_some()) || (nm == "option" && e.attr("selected").is_some()) || self.default_button(n)),
            "required" => html && matches!(nm, "input" | "select" | "textarea") && e.attr("required").is_some(),
            "optional" => html && matches!(nm, "input" | "select" | "textarea") && e.attr("required").is_none(),
            "read-write" => {
                let field = match nm {
                    "input" => !matches!(ty().as_str(), "checkbox" | "radio" | "range" | "color" | "file" | "submit" | "image" | "reset" | "button" | "hidden"),
                    "textarea" => true,
                    _ => false,
                };
                html && if field { e.attr("readonly").is_none() && !self.disabled(n) } else { self.editable(n) }
            }
            "read-only" => !self.pseudo_class("read-write", n, e),
            "placeholder-shown" => html && matches!(nm, "input" | "textarea") && e.attr("placeholder").is_some() && e.attr("value").unwrap_or("").is_empty() && self.dom.text_of(n).is_empty(),
            "valid" | "invalid" => html && matches!(nm, "input" | "select" | "textarea" | "form" | "fieldset" | "button") && self.invalid(n) == (p == "invalid"),
            "in-range" | "out-of-range" => html && nm == "input" && (e.attr("min").is_some() || e.attr("max").is_some()) && self.invalid(n) == (p == "out-of-range"),
            "target" => self.target == Some(n),
            "target-within" => std::iter::successors(self.target, |&x| self.dom.parent(x)).any(|x| x == n),
            "open" => html && matches!(nm, "details" | "dialog") && e.attr("open").is_some(),
            "defined" => !(html && nm.contains('-')) || e.attr("is").is_some(),
            _ => false,
        }
    }
    fn invalid(&self, n: NodeId) -> bool {
        let e = self.dom.elem(n).unwrap();
        let req = e.attr("required").is_some();
        match e.name.as_str() {
            "form" | "fieldset" => {
                let mut r = false;
                self.dom.walk_tree(n, &mut |x| {
                    if x != n && self.dom.elem(x).is_some_and(|e| matches!(e.name.as_str(), "input" | "select" | "textarea")) && self.invalid(x) {
                        r = true
                    }
                });
                r
            }
            "textarea" => req && self.dom.text_of(n).is_empty(),
            "input" => {
                if self.disabled(n) || e.attr("readonly").is_some() {
                    return false;
                }
                let t = input_type(e);
                let v = e.attr("value").unwrap_or("");
                if req && t == "checkbox" {
                    return e.attr("checked").is_none();
                }
                if req && t == "radio" {
                    return !self.radio_group(n);
                }
                if v.is_empty() {
                    return req;
                }
                match t.as_str() {
                    "email" => !v.contains('@') || v.starts_with('@') || v.ends_with('@'),
                    "url" => !v.contains(':'),
                    "number" => {
                        let Ok(x) = v.parse::<f64>() else { return false };
                        let lim = |k: &str| e.attr(k).and_then(|m| m.parse::<f64>().ok());
                        lim("min").is_some_and(|m| x < m) || lim("max").is_some_and(|m| x > m)
                    }
                    _ => false,
                }
            }
            "select" => {
                let mut v = None;
                self.dom.walk_tree(n, &mut |x| {
                    if self.dom.is_html(x, "option") && (v.is_none() || self.dom.attr(x, "selected").is_some()) {
                        v = Some(self.dom.attr(x, "value").map(|s| s.to_string()).unwrap_or(self.dom.text_of(x)))
                    }
                });
                req && v.is_none_or(|v| v.is_empty())
            }
            _ => false,
        }
    }
    fn editable(&self, n: NodeId) -> bool {
        std::iter::successors(Some(n), |&x| self.dom.parent_elem(x)).find_map(|x| self.dom.attr(x, "contenteditable")).is_some_and(|v| v != "false")
    }
    fn default_button(&self, n: NodeId) -> bool {
        let sub = |x: NodeId| self.dom.elem(x).is_some_and(|e| (e.name == "button" && !matches!(e.attr("type"), Some("button" | "reset"))) || (e.name == "input" && matches!(input_type(e).as_str(), "submit" | "image")));
        if !sub(n) {
            return false;
        }
        let Some(f) = std::iter::successors(self.dom.parent_elem(n), |&x| self.dom.parent_elem(x)).find(|&x| self.dom.is_html(x, "form")) else { return false };
        let mut first = None;
        self.dom.walk_tree(f, &mut |y| {
            if first.is_none() && sub(y) {
                first = Some(y)
            }
        });
        first == Some(n)
    }
    /// First option of a closed list without a choice.
    pub fn default_option(&self, n: NodeId) -> bool {
        let Some(s) = std::iter::successors(self.dom.parent_elem(n), |&x| self.dom.parent_elem(x)).find(|&x| self.dom.is_html(x, "select")) else { return false };
        if self.dom.attr(s, "multiple").is_some() || self.dom.attr(s, "size").and_then(|s| s.parse::<u32>().ok()).unwrap_or(1) > 1 {
            return false;
        }
        let mut first = None;
        let mut any = false;
        self.dom.walk_tree(s, &mut |y| {
            if self.dom.is_html(y, "option") {
                first.get_or_insert(y);
                any |= self.dom.attr(y, "selected").is_some()
            }
        });
        !any && first == Some(n)
    }
    fn radio_group(&self, n: NodeId) -> bool {
        let name = self.dom.attr(n, "name");
        (0..self.dom.nodes.len()).any(|x| self.dom.is_html(x, "input") && self.dom.held(x) && self.dom.attr(x, "checked").is_some() && (x == n || (name.is_some() && self.dom.attr(x, "name") == name)))
    }

    // ------------------------------------------------------------ collecting rules
    /// Keeps the marks of the ancestors of `n` up to date.
    fn climb(&self, n: NodeId) {
        let mut v = self.above.borrow_mut();
        let p = self.dom.parent_elem(n);
        while v.last().is_some_and(|l| Some(l.0) != p) {
            v.pop();
        }
        if v.is_empty() {
            let up: Vec<NodeId> = std::iter::successors(p, |&x| self.dom.parent_elem(x)).collect();
            for x in up.into_iter().rev() {
                self.mark(x, &mut v)
            }
        }
    }
    /// List that is always open: several choices, or several lines.
    fn open_list(&self, n: NodeId) -> bool {
        self.dom.attr(n, "multiple").is_some() || self.dom.attr(n, "size").and_then(crate::hints::int).unwrap_or(0) > 1
    }
    fn mark(&self, x: NodeId, v: &mut Vec<(NodeId, Box<Bloom>)>) {
        let mut b = v.last().map_or_else(|| Box::new([0; 64]), |l| l.1.clone());
        let e = self.dom.elem(x).unwrap();
        for h in e.attr("id").map(|i| print(0, i)).into_iter().chain(self.classes[x].iter().map(|c| print(1, c))).chain([print(2, &e.name)]).chain(e.attrs.iter().map(|a| print(3, &a.0))) {
            bits(h).iter().for_each(|&(i, m)| b[i] |= m)
        }
        v.push((x, b))
    }
    fn collect(&self, n: NodeId) -> MatchMap {
        let mut out: HashMap<Option<Rc<str>>, Vec<M>> = HashMap::default();
        let e = self.dom.elem(n).unwrap();
        let root = self.root_of(n);
        if self.has_container {
            self.fluid.borrow_mut().remove(&n);
        }
        self.climb(n);
        self.gather(&self.ua, n, root, 0, 0, &mut out);
        if let Some(t) = self.trees.get(&root) {
            self.gather(t, n, root, 0, 0, &mut out)
        }
        // Rules coming from the shadow tree carried by the element
        if let Some(&sr) = self.dom.shadow.get(&n) {
            if let Some(t) = self.trees.get(&sr) {
                self.gather(t, n, sr, 1, 1, &mut out)
            }
        }
        if let Some(&s) = self.slot_of.get(&n) {
            let r = self.root_of(s);
            if let Some(t) = self.trees.get(&r) {
                self.gather(t, n, r, 1, 2, &mut out)
            }
        }
        if e.attr("part").is_some() {
            if let Some(&h) = self.hosts.get(&root) {
                let r = self.root_of(h);
                if let Some(t) = self.trees.get(&r) {
                    self.gather(t, n, r, -1, 3, &mut out)
                }
            }
        }
        let own = out.entry(None).or_default();
        let pic = if e.name == "img" {
            let sup = |_: &str, _: &[T]| true;
            crate::hints::picture_source(self.dom, n, &Env { width: self.vw, height: self.vh, dark: self.dark, supports: &sup })
        } else {
            None
        };
        let mut h = crate::hints::hints(self.dom, n, pic);
        if !h.is_empty() {
            for d in &mut h {
                if &*d.name == "background-image" {
                    absolutize(Rc::make_mut(&mut d.value).as_mut_slice(), &self.url)
                }
            }
            own.push(M { key: (1, 0, Rc::new([]), (0, 0, 0), 0, 0), decls: Rc::new(h), origin: 1, important: false, tree: self.root_of(n) })
        }
        if let Some(s) = e.attr("style") {
            let known = self.inline.borrow().get(s).cloned();
            let d = known.unwrap_or_else(|| {
                let d = Rc::new(crate::css::style_attr(s, &self.url));
                self.inline.borrow_mut().insert(s.into(), d.clone());
                d
            });
            for imp in [false, true] {
                if d.iter().any(|x| x.important == imp) {
                    own.push(M { key: (if imp { 6 } else { 3 }, 0, Rc::new([u32::MAX, u32::MAX]), (0, 0, 0), i64::MAX, u32::MAX), decls: d.clone(), origin: 2, important: imp, tree: self.root_of(n) })
                }
            }
        }
        let l = crate::hints::moved(self.dom, n);
        if !l.is_empty() {
            own.push(M { key: (5, 0, Rc::new([u32::MAX, u32::MAX]), (0, 0, 0), i64::MAX, u32::MAX), decls: Rc::new(l), origin: 2, important: false, tree: self.root_of(n) })
        }
        let ua = |s: &str| M { key: (0, 0, Rc::new([u32::MAX, u32::MAX]), (0, 0, 0), i64::MAX, u32::MAX), decls: Rc::new(crate::css::style_attr(s, "")), origin: 0, important: false, tree: self.root_of(n) };
        if e.name == "button" && self.dom.parent_elem(n).is_some_and(|p| self.dom.is_html(p, "select")) {
            own.push(ua("font:inherit;color:inherit;letter-spacing:inherit;word-spacing:inherit;line-height:inherit;text-transform:inherit;text-indent:inherit;text-shadow:inherit;text-align:inherit"))
        }
        if e.name == "select" && e.ns == Ns::Html && e.attr("multiple").is_none() && e.attr("size").and_then(crate::hints::int).unwrap_or(0) <= 1 {
            // `appearance: base-select` changes the browser's starting style
            own.sort_by(|a, b| a.key.cmp(&b.key));
            if bare(own) {
                own.retain(|m| m.origin != 0 || !m.important);
                own.push(ua(BARE));
                if self.disabled(n) {
                    own.push(ua(DIM))
                }
                out.entry(Some("picker-icon".into())).or_default().push(ua("content:counter(-kalka-none,disclosure-open);display:block;margin-inline-start:auto"))
            }
        }
        let own = out.entry(None).or_default();
        if e.name == "select" && e.ns == Ns::Html && self.open_list(n) {
            own.sort_by(|a, b| a.key.cmp(&b.key));
            if bare(own) {
                own.retain(|m| m.origin != 0 || !m.important);
                own.push(ua(&format!("{LIST}{})", e.attr("size").and_then(crate::hints::int).filter(|v| *v > 0).unwrap_or(4))));
                own.push(ua(if self.disabled(n) { DIM } else { "" }))
            }
        } else if e.ns == Ns::Html && matches!(e.name.as_str(), "option" | "optgroup" | "legend") {
            let up = |x: NodeId, t: &str| self.dom.ups(x).find(|&p| self.dom.is_html(p, t));
            // The list that contains it already has its rules
            let list = up(n, "select").filter(|&s| self.open_list(s) && self.matched[s].as_ref().and_then(|m| m.get(&None)).is_some_and(|m| bare(m)));
            if let Some(s) = list {
                let dim = |x: NodeId| self.disabled(x) && !self.disabled(s);
                match e.name.as_str() {
                    "option" => {
                        own.push(ua(ITEM));
                        own.push(ua(if dim(n) { DIM } else { "color:inherit" }));
                        out.entry(Some("checkmark".into())).or_default().push(ua(if e.attr("selected").is_some() { "content:'\\2713'" } else { "content:'\\2713';visibility:hidden" }))
                    }
                    "optgroup" => {
                        own.push(ua("font-weight:inherit;color:inherit"));
                        let t = out.entry(Some("before".into())).or_default();
                        t.push(ua(TITLE));
                        // A written title replaces the one of the attribute
                        if e.attr("label").is_none_or(|l| l.is_empty()) || self.dom.nodes[n].children.iter().any(|&c| self.dom.is_html(c, "legend")) {
                            t.push(ua("display:none"))
                        }
                        t.push(ua(if dim(n) { DIM } else { "" }))
                    }
                    _ => {
                        own.push(ua(TITLE));
                        own.push(ua(if up(n, "optgroup").is_some_and(dim) { DIM } else { "" }))
                    }
                }
            }
        }
        out.into_iter()
            .map(|(k, mut v)| {
                v.sort_by(|a, b| a.key.cmp(&b.key));
                v.shrink_to_fit();
                (k, Rc::new(v))
            })
            .collect()
    }
    /// mode: 0 same tree, 1 host seen from its shadow, 2 ::slotted, 3 ::part
    fn gather(&self, t: &Tree, n: NodeId, sc: NodeId, ctx: i32, mode: u8, out: &mut HashMap<Option<Rc<str>>, Vec<M>>) {
        let e = self.dom.elem(n).unwrap();
        let mut cand: Vec<u32> = vec![];
        if mode == 0 {
            if let Some(l) = e.attr("id").and_then(|i| t.id.get(&*i.to_ascii_lowercase())) {
                cand.extend(l)
            }
            for c in &self.classes[n] {
                if let Some(l) = t.class.get(&*c.to_ascii_lowercase()) {
                    cand.extend(l)
                }
            }
            if let Some(l) = t.tag.get(&*e.name.to_ascii_lowercase()) {
                cand.extend(l)
            }
            if !t.attr.is_empty() {
                for a in &e.attrs {
                    if let Some(l) = t.attr.get(&*a.0.to_ascii_lowercase()) {
                        cand.extend(l)
                    }
                }
            }
            cand.extend(&t.any);
            let above = self.above.borrow();
            if let Some((_, b)) = above.last() {
                cand.retain(|&i| t.rules[i as usize].need.iter().all(|&h| bits(h).iter().all(|&(i, m)| b[i] & m != 0)))
            } else {
                cand.retain(|&i| t.rules[i as usize].need.is_empty())
            }
        } else {
            cand.extend(&t.special);
        }
        cand.sort();
        cand.dedup();
        for i in cand {
            let r = &t.rules[i as usize];
            let low = &r.sel.parts[0].1;
            let mut prox = i64::MIN;
            let mut test = || match mode {
                1 => r.hostish && !low.iter().any(|x| matches!(x, Simple::Slotted(_) | Simple::Part(_))) && self.matches(&r.sel, 0, n, sc),
                2 => {
                    let Some(l) = low.iter().find_map(|x| if let Simple::Slotted(l) = x { Some(l) } else { None }) else { return false };
                    self.any(l, n, self.root_of(n)) && self.matches(&r.sel, 0, self.slot_of[&n], sc)
                }
                3 => {
                    let Some(l) = low.iter().find_map(|x| if let Simple::Part(l) = x { Some(l) } else { None }) else { return false };
                    let have = |p: &str| e.attr("part").unwrap_or("").split_ascii_whitespace().any(|x| x == p);
                    l.iter().all(|p| have(p)) && self.hosts.get(&self.root_of(n)).is_some_and(|&h| self.matches(&r.sel, 0, h, sc))
                }
                _ => match &r.scope {
                    None => self.matches(&r.sel, 0, n, sc),
                    Some(s) => match self.scoped(&r.sel, s, n, sc) {
                        Some(d) => {
                            prox = -d;
                            true
                        }
                        None => false,
                    },
                },
            };
            // A visited link: the rule is tried as if it were not; the real state only changes colours
            let mut decls = r.decls.clone();
            let hit = if r.links {
                self.vis.set(true);
                let v = test();
                self.vis.set(false);
                let u = test();
                if u != v {
                    decls = Self::colors(&r.decls, v)
                }
                u || v
            } else {
                test()
            };
            if hit && !r.cond.is_empty() {
                self.fluid.borrow_mut().insert(n);
            }
            if !hit || !r.cond.iter().all(|c| self.container(c, n, r.sel.pseudo.is_some())) {
                continue;
            }
            for imp in [false, true] {
                if !r.has[imp as usize] {
                    continue;
                }
                let rank = match (r.origin, imp) {
                    (0, false) => 0,
                    (_, false) => 3,
                    (0, true) => 8,
                    _ => 6,
                };
                let layer = r.layer[imp as usize].clone();
                let ctx = if imp { ctx } else { -ctx };
                out.entry(r.sel.pseudo.clone()).or_default().push(M { key: (rank, ctx, layer, r.sel.spec, prox, r.order), decls: decls.clone(), origin: r.origin, important: imp, tree: sc })
            }
        }
    }
    /// The colours :visited can change, or everything else.
    fn colors(d: &Rc<Vec<Decl>>, keep: bool) -> Rc<Vec<Decl>> {
        const OK: [&str; 16] = ["color", "background-color", "border-color", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-block-start-color", "border-block-end-color", "border-inline-start-color", "border-inline-end-color", "column-rule-color", "outline-color", "text-decoration-color", "fill", "stroke"];
        let mut v: Vec<Decl> = d.iter().filter(|d| OK.contains(&&*d.name) == keep).cloned().collect();
        if keep && let Some(a) = d.iter().rfind(|d| &*d.name == "all") {
            v.splice(0..0, OK.iter().map(|k| Decl { name: (*k).into(), ..a.clone() }));
        }
        if keep {
            // A list of colours does not go through :visited
            for d in v.iter_mut().filter(|d| &*d.name == "column-rule-color" && format!("{:?}", d.value).contains("Comma")) {
                d.value = Rc::new(crate::css::tokenize("currentcolor"))
            }
        }
        Rc::new(v)
    }
    fn visited(&self, e: &Elem) -> bool {
        self.vis.get() && (e.name == "a" || e.name == "area") && e.attr("href").is_some_and(|h| h.trim().is_empty() || crate::res::join(&self.url, h) == self.url)
    }
    /// Distance to the nearest suitable scope root (@scope).
    fn scoped(&self, sel: &Selector, s: &Scope, n: NodeId, sc: NodeId) -> Option<i64> {
        let key = (n, self.vis.get(), self.cut.get());
        let known = self.scopes.borrow().get(&(s as *const Scope as usize)).filter(|x| x.0 == key).map(|x| x.1.clone());
        let roots = known.unwrap_or_else(|| {
            let l: Rc<[(i64, NodeId)]> = self.scope_roots(s, n, sc).into();
            self.scopes.borrow_mut().insert(s as *const Scope as usize, (key, l.clone()));
            l
        });
        roots.iter().find(|r| self.matches(sel, 0, n, r.1)).map(|r| r.0)
    }
    /// Roots of a scope that contains the element, from nearest to farthest, with their distance.
    fn scope_roots(&self, s: &Scope, n: NodeId, sc: NodeId) -> Vec<(i64, NodeId)> {
        let mut l = vec![];
        let mut c = Some(n);
        let mut d = 0;
        while let Some(x) = c.filter(|&x| self.dom.elem(x).is_some()) {
            let is_root = if s.start.is_empty() { self.dom.root() == Some(x) || self.dom.shadow.get(&x) == Some(&sc) } else { self.any(&s.start, x, sc) };
            if is_root && !std::iter::successors(Some(n), |&z| if z == x { None } else { self.dom.parent(z) }).any(|z| self.any(&s.end, z, x)) {
                l.push((d, x))
            }
            d += 1;
            c = self.dom.parent(x)
        }
        l
    }
    pub fn flat_parent(&self, n: NodeId) -> Option<NodeId> {
        if let Some(&s) = self.slot_of.get(&n) {
            return Some(s);
        }
        let p = self.dom.parent(n)?;
        match self.dom.nodes[p].kind {
            Kind::ShadowRoot => self.hosts.get(&p).copied(),
            Kind::Element(_) => Some(p),
            _ => None,
        }
    }
    fn container(&self, c: &Cond, n: NodeId, pseudo: bool) -> bool {
        c.0.iter().any(|(name, q)| self.contained(name, q, n, pseudo))
    }
    fn contained(&self, name: &Option<Rc<str>>, q: &[T], n: NodeId, pseudo: bool) -> bool {
        let s = to_text(q);
        let has = |k: &str| s.contains(k);
        let both = has("aspect") || has("orientation");
        let (w, h, i, b) = (has("width"), has("height"), has("inline-size"), has("block-size"));
        let mut p = if pseudo { Some(n) } else { self.flat_parent(n) };
        while let Some(x) = p {
            p = self.flat_parent(x);
            let Some(st) = self.styles.get(x).and_then(|s| s.clone()) else { continue };
            if name.as_ref().is_some_and(|n| !st.cname.contains(n)) {
                continue;
            }
            if q.is_empty() {
                return true;
            }
            let v = st.wm.vertical();
            let ni = both || i || if v { h } else { w };
            let nb = both || b || if v { w } else { h };
            if (ni && st.ctype == 0) || (nb && st.ctype != 2) {
                continue;
            }
            return self.cond_q(q, &st, self.containers.get(&x).copied()).unwrap_or(false);
        }
        false
    }
    fn cond_q(&self, q: &[T], st: &Rc<Style>, sz: Option<(f32, f32)>) -> Option<bool> {
        cond_expr(q, &mut |t| match t {
            T::Block('(', a) => {
                let sz = sz?;
                let (w, h) = (sz.0 / st.zoom, sz.1 / st.zoom);
                let (i, b) = if st.wm.vertical() { (h, w) } else { (w, h) };
                let mx = |s: &Style| self.fonts.metrics(s);
                let cx = self.cx(st, &mx, false);
                feature(
                    a,
                    &mut |n| {
                        Some(match n {
                            "width" => Fv::Len(w),
                            "height" => Fv::Len(h),
                            "inline-size" => Fv::Len(i),
                            "block-size" => Fv::Len(b),
                            "aspect-ratio" => Fv::Ratio(w / h),
                            "orientation" => Fv::Id(if h >= w { "portrait" } else { "landscape" }),
                            _ => return None,
                        })
                    },
                    &|v, u| cx.px(st, &T::Dim(v, u.into())),
                )
            }
            T::Func(n, a) if &**n == "style" => self.style_query(a, &st.vars, Some(st)),
            _ => None,
        })
    }
    /// style(--x: value), alone or combined.
    fn style_query(&self, a: &[T], vars: &Vars, st: Option<&Rc<Style>>) -> Option<bool> {
        if trim(a).first().is_some_and(|x| matches!(x, T::Block('(', _)) || x.is("not")) {
            return cond_expr(a, &mut |x| if let T::Block('(', b) = x { self.style_query(b, vars, st) } else { None });
        }
        let k = a.iter().position(|x| matches!(x, T::Colon));
        let head = trim(&a[..k.unwrap_or(a.len())]);
        let name = head.first()?.ident()?;
        let same = |x: &[T], y: &[T]| to_text(trim(x)) == to_text(trim(y));
        let cur = vars.get(name);
        if name.starts_with("--") {
            let ini = self.props.get(name).and_then(|p| p.initial.clone());
            return Some(match k {
                None => cur.is_some_and(|c| ini.is_none_or(|i| !same(&i, c))),
                Some(k) => {
                    let v = trim(&a[k + 1..]);
                    if let [t] = v {
                        if t.is("initial") {
                            return Some(match (cur, ini) {
                                (None, None) => true,
                                (Some(c), Some(i)) => same(c, &i),
                                _ => false,
                            });
                        }
                    }
                    let v = self.subst(v, vars, None, 0)?;
                    let col = |t: &[T]| {
                        let mx = |s: &Style| self.fonts.metrics(s);
                        let s = st.cloned().unwrap_or(self.init.clone());
                        let r = if let [x] = trim(t) { self.cx(&s, &mx, false).color(&s, x).map(|c| c.rgba8()) } else { None };
                        r
                    };
                    let typed = self.props.get(name).is_some_and(|p| p.syntax.contains("<color>"));
                    cur.is_some_and(|c| same(c, &v) || (typed && col(c).is_some() && col(c) == col(&v)))
                }
            });
        }
        let st = st?;
        let mut t = (**st).clone();
        let mx = |s: &Style| self.fonts.metrics(s);
        let cx = self.cx(st, &mx, false);
        Some(props::apply(&mut t, name, trim(&a[k? + 1..]), &cx) && format!("{t:?}") == format!("{:?}", **st))
    }

    // ------------------------------------------------------------ values
    fn cx<'b>(&'b self, parent: &'b Style, m: &'b dyn Fn(&Style) -> [f32; 5], svg: bool) -> Cx<'b> {
        Cx { parent, init: &self.init, root_fs: self.root_fs, root_lh: self.root_lh, vw: self.vw, vh: self.vh, cq: (self.vw, self.vh), quirks: self.dom.quirks, metrics: m, svg, night: self.dark, script: 1.0 }
    }
    /// Replaces var(), env(), attr() and if(). None if a reference is missing without a fallback value.
    fn subst(&self, t: &[T], vars: &Vars, el: Option<NodeId>, depth: u32) -> Option<Vec<T>> {
        if depth > 32 {
            return None;
        }
        let mut o = Vec::with_capacity(t.len());
        for x in t {
            match x {
                T::Func(n, a) if matches!(&**n, "var" | "env" | "attr") => {
                    let k = a.iter().position(|x| matches!(x, T::Comma));
                    let head = no_ws(&a[..k.unwrap_or(a.len())]);
                    let name = head.first()?.ident()?;
                    let v = match &**n {
                        "var" => vars.get(name).map(|v| (**v).clone()),
                        "env" => match name {
                            "safe-area-inset-top" | "safe-area-inset-right" | "safe-area-inset-bottom" | "safe-area-inset-left" => Some(vec![T::Dim(0.0, "px".into())]),
                            _ => None,
                        },
                        _ => attr_value(el.and_then(|e| self.dom.elem(e)).and_then(|e| if e.ns == Ns::Html && !self.dom.xml { e.attr(&name.to_ascii_lowercase()) } else { e.attr(name) }), head.get(1), k.is_none()).filter(|v| match head.get(1) {
                            Some(T::Func(_, a)) => {
                                let i = Style::default();
                                let cx = Cx { parent: &i, init: &i, root_fs: 16.0, root_lh: 18.0, vw: self.vw, vh: self.vh, cq: (0.0, 0.0), quirks: false, metrics: NO_METRICS, svg: false, night: false, script: 1.0 };
                                // A value of the wrong type gives way to the fallback
                                !matches!(typed(to_text(a).trim(), v, &i, &cx), Some(None)) || v.iter().any(|t| matches!(t, T::Func(n, _) if matches!(&**n, "var" | "attr" | "env")))
                            }
                            _ => true,
                        }),
                    };
                    match v {
                        Some(v) => o.extend(self.subst(&v, vars, el, depth + 1)?),
                        None => o.extend(self.subst(&a[k? + 1..], vars, el, depth + 1)?),
                    }
                }
                T::Func(n, _) if matches!(&**n, "sibling-index" | "sibling-count") => {
                    let (mut i, mut k) = (1, 1);
                    if let Some(e) = el {
                        k = self.siblings(e).count().max(1);
                        i = self.siblings(e).position(|x| x == e).map_or(1, |i| i + 1)
                    }
                    o.push({
                        let n = if &**n == "sibling-index" { i } else { k };
                        T::Num(n as f32, Some(n as i32))
                    })
                }
                T::Func(n, a) if &**n == "if" => {
                    for br in a.split(|x| matches!(x, T::Semi)) {
                        let Some(c) = br.iter().position(|x| matches!(x, T::Colon)) else { continue };
                        let cond = trim(&br[..c]);
                        let sup = |n: &str, v: &[T]| self.supported(n, v);
                        let env = Env { width: self.vw, height: self.vh, dark: self.dark, supports: &sup };
                        let ok = cond.first().is_some_and(|t| t.is("else"))
                            || cond_expr(cond, &mut |t| match t {
                                T::Func(f, a) if &**f == "media" => Some(media_query(a, &env) || media_query(&[T::Block('(', a.clone())], &env)),
                                T::Func(f, a) if &**f == "supports" => Some(supports(a, &env, &[]) || supports(&[T::Block('(', a.clone())], &env, &[])),
                                T::Func(f, a) if &**f == "style" => self.style_query(a, vars, None),
                                _ => None,
                            })
                            .unwrap_or(false);
                        if ok {
                            o.extend(self.subst(trim(&br[c + 1..]), vars, el, depth + 1)?);
                            break;
                        }
                    }
                }
                T::Func(n, a) if has_var(a) || has_place(a) => o.push(T::Func(n.clone(), Rc::new(self.subst(a, vars, el, depth + 1)?))),
                T::Block(c, a) if has_var(a) || has_place(a) => o.push(T::Block(*c, Rc::new(self.subst(a, vars, el, depth + 1)?))),
                x => o.push(x.clone()),
            }
        }
        Some(o)
    }

    /// Variables of an element: cascade, references between them, cycles.
    /// What a child receives from its parent's variables, before its own rules.
    fn passed(&self, from: &Vars) -> Vars {
        if !self.own_props {
            return from.clone();
        }
        if let Some((_, v)) = self.handed.borrow().get(&from.place()) {
            return v.clone();
        }
        let mut v = from.clone();
        for (n, p) in self.props.iter().filter(|p| !p.1.inherits) {
            match &p.initial {
                Some(i) => v.set(n, i.clone()),
                None => v.remove(n),
            }
        }
        let mut h = self.handed.borrow_mut();
        // The key is an address: the variables that carry it stay alive with it
        h.insert(from.place(), (from.clone(), v.clone()));
        h.insert(v.place(), (v.clone(), v.clone()));
        v
    }
    fn variables(&self, m: &[M], parent: &Rc<Style>, el: Option<NodeId>, over: &[(Rc<str>, Toks)]) -> Vars {
        let mut v = self.passed(&parent.vars);
        let reset = |v: &mut Vars, from: &Vars, n: &Rc<str>| match from.get(n) {
            Some(x) => v.set(n, x.clone()),
            None => v.remove(n),
        };
        let mut raw: VarMap = HashMap::default();
        for (_, d) in list(m).filter(|x| x.1.name.starts_with("--")) {
            if let [T::Ident(k)] = trim(&d.value) {
                let k = k.to_ascii_lowercase();
                if WIDE.contains(&k.as_str()) {
                    raw.remove(&d.name);
                    if k == "inherit" {
                        reset(&mut v, &parent.vars, &d.name)
                    } else if k == "initial" {
                        reset(&mut v, &self.init.vars, &d.name)
                    }
                    continue;
                }
            }
            raw.insert(d.name.clone(), d.value.clone());
        }
        for (n, x) in over {
            if n.starts_with("--") {
                raw.insert(n.clone(), x.clone());
            }
        }
        // A variable caught in a cycle becomes invalid
        let deps: HashMap<Rc<str>, Vec<Rc<str>>> = raw
            .iter()
            .filter(|(_, t)| has_var(t))
            .map(|(n, t)| {
                let mut r = vec![];
                refs(t, &mut r);
                (n.clone(), r)
            })
            .collect();
        fn order(n: &Rc<str>, deps: &HashMap<Rc<str>, Vec<Rc<str>>>, seen: &mut HashMap<Rc<str>, bool>, stack: &mut Vec<Rc<str>>, out: &mut Vec<Rc<str>>, bad: &mut Vec<Rc<str>>) {
            match seen.get(n) {
                Some(true) => return,
                Some(false) => {
                    let i = stack.iter().position(|x| x == n).unwrap();
                    bad.extend(stack[i..].iter().cloned());
                    return;
                }
                None => {}
            }
            seen.insert(n.clone(), false);
            stack.push(n.clone());
            for r in deps.get(n).into_iter().flatten() {
                order(r, deps, seen, stack, out, bad)
            }
            stack.pop();
            seen.insert(n.clone(), true);
            out.push(n.clone())
        }
        let (mut seen, mut out, mut bad) = (HashMap::default(), vec![], vec![]);
        for n in raw.keys() {
            order(n, &deps, &mut seen, &mut vec![], &mut out, &mut bad)
        }
        for n in out {
            let Some(x) = raw.get(&n) else { continue };
            if bad.contains(&n) {
                reset(&mut v, &self.init.vars, &n);
                continue;
            }
            if !has_var(x) {
                v.set(&n, x.clone());
                continue;
            }
            match self.subst(x, &v, el, 0) {
                Some(r) => match trim(&r) {
                    [t] if t.is("inherit") || t.is("unset") || t.is("revert") || t.is("revert-layer") => reset(&mut v, &parent.vars, &n),
                    [t] if t.is("initial") => reset(&mut v, &self.init.vars, &n),
                    _ => v.set(&n, Rc::new(r)),
                },
                None if self.props.get(&n).is_some_and(|p| p.inherits) => reset(&mut v, &parent.vars, &n),
                None => reset(&mut v, &self.init.vars, &n),
            }
        }
        v
    }

    /// Effective zoom of the element.
    fn zoom_of(&self, m: &[M], parent: &Rc<Style>, el: Option<NodeId>, over: &[(Rc<str>, Toks)], svg: bool) -> f32 {
        let any = |n: &str| n == "zoom";
        if !m.iter().any(|m| m.decls.iter().any(|d| any(&d.name))) && !over.iter().any(|o| any(&o.0)) {
            return parent.zoom;
        }
        let mx = |s: &Style| self.fonts.metrics(s);
        let cx = self.cx(parent, &mx, svg);
        let mut st = Style::child_of(parent, &self.init);
        if list(m).any(|(_, d)| any(&d.name) && d.has_var) {
            st.vars = self.variables(m, parent, el, over)
        }
        for (_, d) in list(m).filter(|x| any(&x.1.name)) {
            self.one(&mut st, d, 0, &cx, parent, el, &|_| None)
        }
        for (n, v) in over.iter().filter(|o| any(&o.0)) {
            let d = Decl { name: n.clone(), has_var: has_var(v) || has_place(v), value: v.clone(), important: false };
            self.one(&mut st, &d, 0, &cx, parent, el, &|_| None)
        }
        st.zoom
    }
    /// Starting values at this scale.
    fn init_at(&self, z: f32) -> Rc<Style> {
        let mut c = self.inits.borrow_mut();
        if let Some(x) = c.iter().find(|x| x.zoom == z) {
            return x.clone();
        }
        if c.len() > 16 {
            c.clear()
        }
        let s = Rc::new(self.init.scaled(z));
        c.push(s.clone());
        s
    }
    /// Computes a style from the retained rules.
    fn compute(&self, m: &[M], parent: &Rc<Style>, el: Option<NodeId>, over: &[(Rc<str>, Toks)]) -> Style {
        let e = el.and_then(|e| self.dom.elem(e));
        let mx = |s: &Style| self.fonts.metrics(s);
        let svg = e.is_some_and(|e| e.ns == Ns::Svg);
        // A zoom of its own first changes the scale of everything that comes from the parent
        let (grown, init);
        let mut parent = parent;
        let z = self.zoom_of(m, parent, el, over, svg);
        if z != parent.zoom {
            grown = Rc::new(Style { zoom: z, ..parent.scaled(z / parent.zoom) });
            parent = &grown
        }
        let mut st = if z != 1.0 {
            init = self.init_at(z);
            Style::child_of(parent, &init)
        } else {
            init = self.init.clone();
            Style::child_of(parent, &init)
        };
        let mut cx = Cx { init: &init, ..self.cx(parent, &mx, svg) };
        if !self.containers.is_empty() {
            cx.cq = self.cq_size(el)
        }
        let named = list(m).any(|(_, d)| d.name.starts_with("--")) || over.iter().any(|o| o.0.starts_with("--"));
        if !named {
            st.vars = self.passed(&parent.vars)
        } else {
            st.vars = self.variables(m, parent, el, over);
            // Typed variables are brought to their computed value once the font is known
        }
        if let Some(l) = e.and_then(|e| e.attr("xml:lang").or(e.attr("lang"))) {
            st.lang = if l.bytes().any(|b| b.is_ascii_uppercase()) { l.to_ascii_lowercase().into() } else { l.into() }
        }
        let rv = list(m).any(|(_, d)| matches!(trim(&d.value), [t] if t.is("revert") || t.is("revert-layer")));
        let mono = |st: &mut Style| {
            if st.mono() != parent.mono() && !st.fabs {
                // "monospace" alone: 13 px by default instead of 16
                let z = st.zoom;
                st.font_size = if st.fkw > 0 {
                    let k = st.fkw as usize - 1;
                    (if st.mono() { [9.0, 10.0, 12.0, 13.0, 16.0, 20.0, 26.0, 39.0] } else { [9.0, 10.0, 13.0, 16.0, 18.0, 24.0, 32.0, 48.0] })[k] * z
                } else if st.mono() {
                    st.font_size * 13.0 / 16.0
                } else {
                    st.font_size * 16.0 / 13.0
                }
            }
        };
        for pass in 0..3 {
            let mut snap: Vec<(u8, Style)> = vec![];
            let mut lsnap: Vec<(u8, Vec<u32>, Style)> = vec![];
            for (mm, d) in list(m) {
                if d.name.starts_with("--") || &*d.name == "zoom" {
                    continue;
                }
                if rv {
                    let o = if mm.origin == 0 { 0 } else { 2 };
                    if !mm.important && !snap.iter().any(|s| s.0 == o) {
                        snap.push((o, st.clone()))
                    }
                    let k = if mm.important { mm.key.2.iter().map(|x| u32::MAX - *x).collect() } else { mm.key.2.to_vec() };
                    if !lsnap.iter().any(|s| s.0 == o && s.1 == k) {
                        lsnap.push((o, k, st.clone()))
                    }
                }
                let back = |k: &str| -> Option<Style> {
                    let o = if mm.origin == 0 { 0 } else { 2 };
                    if k == "revert" {
                        return snap.iter().find(|s| s.0 == o).map(|s| s.1.clone());
                    }
                    let l: Vec<u32> = if mm.important { mm.key.2.iter().map(|x| u32::MAX - *x).collect() } else { mm.key.2.to_vec() };
                    lsnap.iter().find(|s| s.0 == o && s.1 == l).map(|s| s.2.clone())
                };
                if mm.origin != 0 && (d.name.starts_with("background") || d.name.starts_with("border")) && !matches!(trim(&d.value), [t] if t.is("revert")) {
                    st.themed = true
                }
                self.one(&mut st, d, pass, &cx, parent, el, &back);
            }
            if pass == 0 && st.math_depth != parent.math_depth {
                cx.script = crate::math::script(&self.fonts.primary(parent), parent.math_depth, st.math_depth)
            }
            if pass == 1 {
                if !over.iter().any(|o| matches!(&*o.0, "font-size" | "font-family" | "font")) {
                    mono(&mut st)
                }
                // A line height in em waits for the final font size
                if let Some((_, d)) = list(m).filter(|x| matches!(&*x.1.name, "font" | "line-height" | "all")).last() {
                    let slash = d.value.iter().position(|t| matches!(t, T::Delim('/')));
                    let late = match &*d.name {
                        "line-height" => Some(d.clone()),
                        "font" => slash.and_then(|i| {
                            let mut rest = d.value[i + 1..].iter().skip_while(|t| matches!(t, T::Ws)).cloned();
                            let value: Vec<T> = rest.next().into_iter().collect();
                            // A refused shorthand leaves nothing behind
                            crate::props::parse_family(&rest.collect::<Vec<_>>())?;
                            Some(Decl { name: "line-height".into(), has_var: false, value: value.into(), important: false })
                        }),
                        _ => None,
                    };
                    if let Some(d) = late.filter(|d| !d.value.iter().any(|t| matches!(t, T::Ident(_)))) {
                        self.one(&mut st, &d, pass, &cx, parent, el, &|_| None)
                    }
                }
            }
            for (n, v) in over {
                if !n.starts_with("--") && &**n != "zoom" {
                    let d = Decl { name: n.clone(), has_var: has_var(v) || has_place(v), value: v.clone(), important: false };
                    self.one(&mut st, &d, pass, &cx, parent, el, &|_| None)
                }
            }
            if pass == 1 {
                if over.iter().any(|o| matches!(&*o.0, "font-size" | "font-family" | "font")) {
                    mono(&mut st)
                }
                // The received values already have their type
                if named && !self.props.is_empty() {
                    let names = list(m).map(|x| &x.1.name).chain(over.iter().map(|o| &o.0)).filter(|n| n.starts_with("--"));
                    let mut seen = std::collections::HashSet::new();
                    self.type_vars(&mut st, parent, &cx, names.filter(|n| seen.insert(*n)))
                }
            }
        }
        st
    }
    /// Variables declared with @property: computed value (lengths in pixels, numbers) or rejected.
    fn type_vars<'b>(&self, st: &mut Style, parent: &Rc<Style>, cx: &Cx, names: impl Iterator<Item = &'b Rc<str>>) {
        let mut v = st.vars.clone();
        for n in names {
            let Some(p) = self.props.get(n) else { continue };
            let Some(x) = v.get(n) else { continue };
            let Some(r) = typed(p.syntax.trim(), x, st, cx) else { continue };
            match r {
                Some(r) => v.set(n, Rc::new(r)),
                None => {
                    let from = if p.inherits { parent.vars.get(n).cloned() } else { None };
                    if let Some(i) = from.or(p.initial.clone()) {
                        v.set(n, i)
                    }
                }
            }
        }
        st.vars = v
    }
    fn cq_size(&self, el: Option<NodeId>) -> (f32, f32) {
        let (mut w, mut h) = (None, None);
        let mut p = el.and_then(|e| self.flat_parent(e));
        while let Some(x) = p {
            if let (Some(st), Some(s)) = (self.styles.get(x).and_then(|s| s.as_ref()), self.containers.get(&x)) {
                let v = st.wm.vertical();
                if st.ctype == 2 || (st.ctype == 1 && !v) {
                    w.get_or_insert(s.0 / st.zoom);
                }
                if st.ctype == 2 || (st.ctype == 1 && v) {
                    h.get_or_insert(s.1 / st.zoom);
                }
            }
            p = self.flat_parent(x)
        }
        (w.unwrap_or(self.vw), h.unwrap_or(self.vh))
    }
    #[allow(clippy::too_many_arguments)]
    fn one(&self, st: &mut Style, d: &Decl, pass: u8, cx: &Cx, parent: &Rc<Style>, el: Option<NodeId>, back: &dyn Fn(&str) -> Option<Style>) {
        let name: &str = &d.name;
        if name != "all" && phase(name) != pass {
            return;
        }
        let subbed;
        let mut v: &[T] = &d.value;
        if d.has_var {
            let vars = st.vars.clone();
            match self.subst(v, &vars, el, 0) {
                Some(x) => {
                    subbed = x;
                    v = &subbed
                }
                None => return self.unset(st, name, parent, cx),
            }
        }
        let v = trim(v);
        if let [T::Ident(k)] = v {
            let k = k.to_ascii_lowercase();
            if WIDE.contains(&k.as_str()) {
                let phys = props::physical(name, st);
                let src: Option<Style> = match k.as_str() {
                    "inherit" => Some((**parent).clone()),
                    "initial" => Some(cx.init.clone()),
                    "unset" => None,
                    k => back(k),
                };
                for n in names_of(phys.as_deref().unwrap_or(name)) {
                    if name == "all" && phase(&n) != pass {
                        continue;
                    }
                    match &src {
                        Some(s) => {
                            copy::copy(st, s, &n);
                            if k == "inherit" {
                                self.own_color(st, s, &n, cx)
                            } else if k == "initial" && &*n == "color" && st.dark {
                                // CanvasText
                                st.color = crate::color::Color::rgb8(255, 255, 255)
                            }
                        }
                        None => self.unset(st, &n, parent, cx),
                    }
                }
                return;
            }
            if k == "-internal-quirk-inherit" {
                // Quirks mode: a table takes the colour of body
                let body = self.dom.root().and_then(|r| self.dom.nodes[r].children.iter().copied().find(|&c| self.dom.is_html(c, "body")));
                if let Some(s) = body.and_then(|b| self.styles[b].as_ref()) {
                    st.color = s.color
                }
                return;
            }
        }
        let ok = props::apply(st, name, v, cx);
        if name != "color" && (st.cur_decls.is_some() || uses_current(v)) {
            let phys = props::physical(name, st);
            let mut l = st.cur_decls.take().map_or(vec![], |l| (*l).clone());
            let names = names_of(phys.as_deref().unwrap_or(name));
            l.retain(|x| !names.contains(&x.0));
            if uses_current(v) {
                l.push((phys.as_deref().unwrap_or(name).into(), Rc::new(v.to_vec())))
            }
            st.cur_decls = (!l.is_empty()).then(|| Rc::new(l))
        }
        if !ok && d.has_var {
            self.unset(st, name, parent, cx)
        }
    }
    /// Takes from a parent `s` a value in currentcolor: it follows the child's colour.
    fn own_color(&self, st: &mut Style, s: &Style, n: &str, cx: &Cx) {
        let Some(x) = s.cur_decls.iter().flat_map(|l| l.iter()).rev().find(|x| names_of(&x.0).iter().any(|k| **k == *n)) else { return };
        let mut t = s.clone();
        t.color = st.color;
        props::apply(&mut t, &x.0, &x.1, cx);
        copy::copy(st, &t, n);
        let mut l = st.cur_decls.take().map_or(vec![], |l| (*l).clone());
        l.push(x.clone());
        st.cur_decls = Some(Rc::new(l))
    }
    fn unset(&self, st: &mut Style, name: &str, parent: &Rc<Style>, cx: &Cx) {
        let phys = props::physical(name, st);
        for n in names_of(phys.as_deref().unwrap_or(name)) {
            let from = if copy::INHERITED.contains(&&*n) { &**parent } else { cx.init };
            copy::copy(st, from, &n);
        }
    }

    // ------------------------------------------------------------ walk
    pub fn run(&mut self) {
        let n = self.dom.nodes.len();
        self.styles = vec![None; n];
        self.pseudo.clear();
        self.gauged.clear();
        self.homes.clear();
        self.shared.borrow_mut().styles.clear();
        if self.matched.len() != n || self.has_container {
            self.matched = vec![None; n];
        }
        if let Some(r) = self.dom.root() {
            let mut p = (*self.init).clone();
            p.lang = self.default_lang().into();
            self.visit(r, &Rc::new(p));
        }
        self.handed = RefCell::default()
    }
    /// Receives the size of the containers after a layout. Returns the elements whose style changed,
    /// or nothing if no size moved.
    pub fn resized(&mut self, now: HashMap<NodeId, (f32, f32)>) -> Option<Vec<NodeId>> {
        let old = std::mem::replace(&mut self.containers, now);
        let new = &self.containers;
        let moved: HashSet<NodeId> = new.keys().chain(old.keys()).copied().filter(|k| new.get(k) != old.get(k)).collect();
        if moved.is_empty() {
            return None;
        }
        let root = self.dom.root();
        let fluid = self.fluid.borrow().clone();
        let own: Vec<NodeId> = (0..self.styles.len())
            .filter(|&n| Some(n) != root && self.styles[n].is_some() && self.dom.held(n))
            .filter(|n| {
                fluid.contains(n)
                    || self.matched[*n].as_ref().is_some_and(|m| {
                        let p = self.flat_parent(*n).and_then(|p| self.styles[p].as_ref());
                        m.values().flat_map(|l| l.iter()).any(|m| p.map_or(0, |p| self.kind_of(m, &p.vars)) == 2)
                    })
            })
            .filter(|&n| std::iter::successors(Some(n), |&n| self.flat_parent(n)).any(|n| moved.contains(&n)))
            .collect();
        Some(self.revise(self.dom, &[], &own, &[]).unwrap_or_else(|| {
            self.run();
            (0..self.styles.len()).filter(|&n| self.styles[n].is_some()).collect()
        }))
    }
    fn visit(&mut self, n: NodeId, parent: &Rc<Style>) {
        if self.matched[n].is_none() {
            let m = self.intern(self.collect(n));
            self.matched[n] = Some(m)
        }
        let ms = self.matched[n].clone().unwrap();
        let empty: Matched = Rc::default();
        let is_root = self.dom.root() == Some(n);
        let st = self.styled(ms.get(&None).unwrap_or(&empty), parent, n, false, is_root);
        if is_root {
            self.root_fs = st.font_size / st.zoom;
            self.root_lh = match st.line_height {
                Lh::Normal => self.fonts.metrics(&st)[4],
                Lh::Num(k) => k * st.font_size,
                Lh::Px(v) => v,
            } / st.zoom;
            let m = self.fonts.metrics(&st);
            self.root_m = [m[0] / st.zoom, m[1] / st.zoom, m[2] / st.zoom, m[3] / st.zoom];
            props::ROOT_M.set(self.root_m)
        }
        self.styles[n] = Some(st.clone());
        self.pseudos(n, &ms, &st);
        let depth = self.above.borrow().len();
        for c in self.flat_children(n) {
            if self.dom.elem(c).is_some() {
                // Siblings share the marks of their ancestors
                if self.above.borrow().len() == depth && self.dom.parent_elem(c) == Some(n) && (depth > 0 || self.dom.root() == Some(n)) && self.matched[c].is_none() {
                    self.mark(n, &mut self.above.borrow_mut())
                }
                self.visit(c, &st)
            }
        }
        self.above.borrow_mut().truncate(depth)
    }
    /// The group that receives the marker of an element: that of the first scrolling block that moves it.
    fn marker_home(&self, n: NodeId) -> Option<NodeId> {
        let pos = |s: &Style| match s.pos {
            Pos::Fixed => 2,
            Pos::Absolute => 1,
            _ => 0,
        };
        let mut away = pos(self.styles[n].as_ref()?);
        let mut u = self.flat_parent(n);
        while let Some(p) = u {
            let s = self.styles[p].as_ref()?;
            if crate::layout::L::fixed_cb(s) || away == 1 && s.pos != Pos::Static {
                away = 0
            }
            if away == 0 {
                if self.pseudo.contains_key(&(p, "scroll-marker-group".into())) {
                    return Some(p);
                }
                away = pos(s)
            }
            u = self.flat_parent(p)
        }
        None
    }
    /// Markers, marker groups and scroll buttons of an element.
    fn scroll_parts(&mut self, n: NodeId, ms: &MatchMap, st: &Rc<Style>) {
        let grid = |s: &Style| s.display.is_flex() || s.display.is_grid();
        // The layout parent, skipping elements without a box
        let mut u = self.flat_parent(n);
        while let Some(s) = u.and_then(|u| self.styles[u].as_ref()).filter(|s| s.display == Disp::Contents) {
            let _ = s;
            u = self.flat_parent(u.unwrap())
        }
        let item = u.and_then(|u| self.styles[u].as_ref()).is_some_and(|s| grid(s));
        let root = self.dom.root() == Some(n);
        let all = |names: &[&str]| -> Vec<M> {
            let mut v: Vec<M> = names.iter().filter_map(|k| ms.get(&Some((*k).into()))).flat_map(|m| m.iter().cloned()).collect();
            v.sort_by(|a, b| a.key.cmp(&b.key));
            v
        };
        let ua = |t: &str| M { key: (0, 0, Rc::new([]), (0, 0, 0), 0, 0), decls: Rc::new(decls(&tokenize(t))), origin: 0, important: false, tree: 0 };
        // The style parent is not the layout parent
        let mut free = (**st).clone();
        free.display = Disp::Block;
        let free = Rc::new(free);
        const LINK: &str = "color:-webkit-link;text-decoration:underline";
        let drawn = |s: &Style| s.display != Disp::None && matches!(&*s.content, ContentV::List(_));
        let mut put = vec![];
        if st.marks > 0 && (st.scrolls() || root) && st.display != Disp::Contents {
            let mut v = all(&["scroll-marker-group"]);
            v.insert(0, ua("display:block"));
            let mut s = self.finish(&v, &free, n, true, false);
            s.contain |= if s.is_abs() { 2 | 16 } else { 1 | 2 | 16 };
            if item {
                s.display = s.display.blockify()
            }
            let within = grid(&s);
            put.push(("scroll-marker-group".to_string(), s));
            if ms.keys().flatten().any(|k| k.starts_with("column::scroll-marker")) && crate::layout::multicol(st) {
                self.gauged.push(n);
                for (k, l) in [("", &["column::scroll-marker"][..]), (":target-current", &["column::scroll-marker", "column::scroll-marker:target-current"][..])] {
                    let mut l = all(l);
                    l.insert(0, ua(LINK));
                    let mut s = self.finish(&l, &free, n, true, false);
                    if within {
                        s.display = s.display.blockify()
                    }
                    if drawn(&s) {
                        put.push((format!("column::scroll-marker{k}"), s))
                    }
                }
            }
        }
        if ms.keys().flatten().any(|k| k.starts_with("scroll-marker") && !k.starts_with("scroll-marker-group")) {
            let to = self.marker_home(n);
            if let Some(u) = to {
                self.homes.insert(n, u);
            }
            let within = to.is_some_and(|u| grid(&self.pseudo[&(u, "scroll-marker-group".into())]));
            for (k, l) in [("", &["scroll-marker"][..]), (":target-current", &["scroll-marker", "scroll-marker:target-current"][..])] {
                let mut l = all(l);
                l.insert(0, ua(LINK));
                let mut s = self.finish(&l, &free, n, true, false);
                if within {
                    s.display = s.display.blockify()
                }
                if drawn(&s) {
                    put.push((format!("scroll-marker{k}"), s))
                }
            }
        }
        if ms.keys().flatten().any(|k| k.starts_with("scroll-button(")) {
            let (v, rtl) = (st.wm.vertical(), st.rtl());
            let (bs, be) = match st.wm {
                Wm::Htb => ("up", "down"),
                Wm::Vlr => ("left", "right"),
                _ => ("right", "left"),
            };
            let (a, z) = if v { ("up", "down") } else { ("left", "right") };
            let (is, ie) = if rtl { (z, a) } else { (a, z) };
            for (i, (log, phys)) in [("block-start", bs), ("inline-start", is), ("inline-end", ie), ("block-end", be)].into_iter().enumerate() {
                for on in [false, true] {
                    let t = if on { ":enabled" } else { ":disabled" };
                    let names: Vec<String> = [log, phys, "*"].iter().flat_map(|k| [format!("scroll-button({k})"), format!("scroll-button({k}){t}")]).collect();
                    let mut l = all(&names.iter().map(|s| s.as_str()).collect::<Vec<_>>());
                    if !on {
                        l.insert(0, ua(SCROLL_BUTTON_OFF))
                    }
                    l.insert(0, ua(SCROLL_BUTTON));
                    let mut s = self.finish(&l, &free, n, true, false);
                    if item {
                        s.display = s.display.blockify()
                    }
                    if drawn(&s) {
                        put.push((format!("scroll-button({i}){}", if on { ":enabled" } else { "" }), s));
                        self.gauged.push(n)
                    }
                }
            }
        }
        self.marked |= !put.is_empty();
        for (k, s) in put {
            self.pseudo.insert((n, k.into()), Rc::new(s));
        }
    }
    fn pseudos(&mut self, n: NodeId, ms: &MatchMap, st: &Rc<Style>) {
        if st.marks > 0 || ms.keys().flatten().any(|k| k.starts_with("scroll-") || k.starts_with("column::")) {
            self.scroll_parts(n, ms, st)
        }
        let dressed = |l: &[&str]| l.iter().any(|k| ms.get(&Some((*k).into())).is_some_and(|m| m.iter().any(|m| m.origin != 0)));
        for (k, m) in ms.iter() {
            if let Some(k) = k {
                // Useless where this pseudo-element does not exist
                {
                    let tag = &*self.dom.elem(n).unwrap().name;
                    let idle = match &**k {
                        "marker" => !matches!(st.display, Disp::ListItem | Disp::RootListItem | Disp::InlineListItem | Disp::InlineRootListItem) && tag != "summary",
                        "placeholder" => !matches!(tag, "input" | "textarea"),
                        "file-selector-button" => tag != "input",
                        "details-content" => tag != "details",
                        "checkmark" => tag != "option" || m.iter().all(|m| m.origin != 0),
                        "picker-icon" => tag != "select" || !st.bare_sel,
                        "first-line" | "first-letter" => false,
                        "before" | "after" => !m.iter().any(|m| m.decls.iter().any(|d| matches!(&*d.name, "content" | "all"))),
                        "-webkit-progress-bar" | "-webkit-progress-value" => tag != "progress",
                        "-webkit-meter-bar" | "-webkit-meter-optimum-value" | "-webkit-meter-suboptimum-value" | "-webkit-meter-even-less-good-value" => tag != "meter",
                        // Track, thumb and swatch: only if the page styles them
                        "-webkit-slider-runnable-track" | "-webkit-slider-thumb" => tag != "input" || !dressed(&["-webkit-slider-runnable-track", "-webkit-slider-thumb"]),
                        "-webkit-color-swatch-wrapper" | "-webkit-color-swatch" => tag != "input" || st.appearance && !dressed(&["-webkit-color-swatch-wrapper", "-webkit-color-swatch"]),
                        // The engine does not draw the others
                        _ => true,
                    };
                    if idle {
                        continue;
                    }
                }
                let s = self.styled(m, st, n, true, false);
                self.pseudo.insert((n, k.clone()), s);
            }
        }
        if let Some(p) = self.pseudo.get(&(n, "details-content".into())).cloned() {
            for k in ["before", "after", "first-line", "first-letter"] {
                let k: Rc<str> = format!("details-content::{k}").into();
                if let Some(m) = ms.get(&Some(k.clone())) {
                    let s = self.styled(m, &p, n, true, false);
                    self.pseudo.insert((n, k), s);
                }
            }
        }
        // The marker of a ::before or ::after inherits from it
        if !ms.keys().flatten().any(|k| k.ends_with("::marker")) {
            return;
        }
        for k in ["before", "after"] {
            let (Some(m), Some(p)) = (ms.get(&Some(format!("{k}::marker").into())), self.pseudo.get(&(n, k.into())).cloned()) else { continue };
            let mut l: Vec<M> = ms.get(&Some("marker".into())).into_iter().flat_map(|v| v.iter()).filter(|m| m.origin == 0).cloned().collect();
            l.extend(m.iter().cloned());
            let s = self.styled(&l, &p, n, true, false);
            self.pseudo.insert((n, format!("{k}::marker").into()), s);
        }
    }

    // ------------------------------------------------------------ after an edit
    /// What the page's selectors look at around an element.
    pub fn reach(&self) -> &Reach {
        self.reach.get_or_init(|| {
            let mut r = Reach::default();
            for x in self.trees.values().flat_map(|t| &t.rules) {
                r.all |= x.scope.is_some();
                r.selector(&x.sel);
                r.kin |= x.decls.iter().any(|d| d.has_var && crate::css::has_place(&d.value))
            }
            // A rank among siblings written in an attribute
            r.kin |= self.dom.nodes.iter().any(|n| matches!(&n.kind, Kind::Element(e) if e.attr("style").is_some_and(|s| s.contains("sibling-"))));
            r
        })
    }
    /// Takes the styles up again after an edit of the document. `deep`: elements whose rules must be reviewed,
    /// with their descendants; `own`: without them; `moved`: they changed parent. Returns the elements whose style changed, or nothing if everything must be redone.
    pub fn revise(&mut self, dom: &'a Dom, deep: &[NodeId], own: &[NodeId], moved: &[NodeId]) -> Option<Vec<NodeId>> {
        self.dom = dom;
        props::ROOT_M.set(self.root_m);
        let n = dom.nodes.len();
        self.styles.resize(n, None);
        self.matched.resize(n, None);
        self.classes.resize(n, vec![]);
        self.copies = RefCell::default();
        self.has_cache = RefCell::default();
        self.scopes = RefCell::default();
        self.nth_cache = RefCell::default();
        self.above = RefCell::default();
        self.handed = RefCell::default();
        let class = |n: NodeId| dom.attr(n, "class").map(|c| c.split_ascii_whitespace().map(|x| x.into()).collect()).unwrap_or_default();
        for &n in own {
            self.classes[n] = class(n)
        }
        let mut stale = vec![0u8; n];
        for &r in deep {
            if stale[r] < 2 {
                dom.walk_tree(r, &mut |n| {
                    stale[n] = 2;
                    self.classes[n] = class(n)
                })
            }
        }
        for &n in own {
            stale[n] = stale[n].max(1)
        }
        for &n in moved {
            stale[n] = 3
        }
        let mut todo: Vec<(usize, NodeId)> = deep.iter().chain(own).filter(|&&n| dom.elem(n).is_some()).map(|&n| (dom.ups(n).count(), n)).collect();
        todo.sort();
        todo.dedup();
        let root = dom.root()?;
        let mut out = vec![];
        for (_, n) in todo {
            if stale[n] == 0 || !dom.held(n) {
                continue;
            }
            let parent = match dom.parent_elem(n) {
                Some(p) => self.styles[p].clone()?,
                None => {
                    let mut p = (*self.init).clone();
                    p.lang = self.default_lang().into();
                    Rc::new(p)
                }
            };
            self.redo(n, &parent, 0, &mut stale, &mut out)
        }
        (!out.contains(&root)).then_some(out)
    }
    /// `moved`: 0 parent with the same style, 1 same inheritance, 2 changed inheritance.
    fn redo(&mut self, n: NodeId, parent: &Rc<Style>, moved: u8, stale: &mut [u8], out: &mut Vec<NodeId>) {
        let old = self.matched[n].clone();
        let again = std::mem::take(&mut stale[n]);
        let moved = if again == 3 { 2 } else { moved };
        if again > 0 || old.is_none() || (moved > 0 && self.fluid.borrow().contains(&n)) {
            let m = self.intern(self.collect(n));
            self.matched[n] = Some(m)
        }
        let ms = self.matched[n].clone().unwrap();
        let e = self.dom.elem(n).unwrap();
        let root = self.dom.root() == Some(n);
        let alone = !root && (e.name == "bdi" || ["lang", "xml:lang", "dir"].iter().any(|a| e.attr(a).is_some()));
        let kind = ms.values().flat_map(|l| l.iter()).map(|m| self.kind_of(m, &parent.vars)).max().unwrap_or(0);
        let was = self.styles[n].clone();
        let keep = was.is_some() && old.as_ref().is_some_and(|o| Rc::ptr_eq(o, &ms)) && moved < 2 && !(moved == 1 && (kind > 0 || alone)) && !(again > 0 && (kind == 2 || alone));
        let mut next = 0;
        let st = match (keep, was) {
            (true, Some(s)) => s,
            (_, was) => {
                let empty: Matched = Rc::default();
                let st = self.styled(ms.get(&None).unwrap_or(&empty), parent, n, false, root);
                if !was.as_ref().is_some_and(|w| Rc::ptr_eq(w, &st)) {
                    next = if was.is_some_and(|w| w.same_for_kids(&st)) { 1 } else { 2 }
                }
                self.styles[n] = Some(st.clone());
                for k in old.iter().flat_map(|o| o.keys()).flatten() {
                    self.pseudo.remove(&(n, k.clone()));
                }
                self.pseudos(n, &ms, &st);
                out.push(n);
                st
            }
        };
        if next == 0 && again < 2 {
            return;
        }
        for c in self.flat_children(n) {
            if self.dom.elem(c).is_some() {
                self.redo(c, &st, next, stale, out)
            }
        }
    }
    /// `share_kind` of a retained rule, knowing the variables the element receives.
    fn kind_of(&self, m: &M, vars: &Vars) -> u8 {
        let mut s = self.shared.borrow_mut();
        let (_, k, r) = s.kinds.entry(Rc::as_ptr(&m.decls) as usize).or_insert_with(|| {
            let mut r = vec![];
            m.decls.iter().filter(|d| d.has_var).for_each(|d| refs(&d.value, &mut r));
            r.sort();
            r.dedup();
            (m.decls.clone(), share_kind(&m.decls), Rc::new(r))
        });
        if vars.odd.iter().any(|o| r.binary_search(o).is_ok()) { 2 } else { *k }
    }
    /// A single copy of the retained rules for the elements that have the same ones.
    fn intern(&self, m: MatchMap) -> Rc<MatchMap> {
        let mut ks: Vec<_> = m.iter().collect();
        ks.sort_by(|a, b| a.0.cmp(b.0));
        let key: Vec<_> = ks.iter().flat_map(|(k, l)| l.iter().map(|x| ((*k).clone(), Rc::as_ptr(&x.decls) as usize, x.important))).collect();
        self.shared.borrow_mut().maps.entry(key).or_insert_with(|| Rc::new(m)).clone()
    }
    /// Style of an element, taken from another one when the rules and the parent necessarily give the same.
    fn styled(&self, m: &[M], parent: &Rc<Style>, n: NodeId, pseudo: bool, is_root: bool) -> Rc<Style> {
        let make = || Rc::new(self.finish(m, parent, n, pseudo, is_root));
        let e = self.dom.elem(n).unwrap();
        if is_root || e.name == "bdi" || ["lang", "xml:lang", "dir"].iter().any(|a| e.attr(a).is_some()) {
            return make();
        }
        let key: ShareKey = (m.iter().map(|m| (Rc::as_ptr(&m.decls) as usize, m.important)).collect(), (e.ns == Ns::Svg) as u8 | (pseudo as u8) << 1);
        let kind = m.iter().map(|m| self.kind_of(m, &parent.vars)).max().unwrap_or(0);
        if kind == 2 {
            return make();
        }
        {
            let s = self.shared.borrow();
            if let Some(l) = s.styles.get(&key) {
                if let Some(x) = l.iter().find(|x| Rc::ptr_eq(&x.0, parent) || (kind == 0 && x.0.same_for_kids(parent))) {
                    return x.1.clone();
                }
            }
        }
        let r = make();
        let mut s = self.shared.borrow_mut();
        let l = s.styles.entry(key).or_default();
        if l.len() >= 4 {
            l.remove(0);
        }
        l.push((parent.clone(), r.clone()));
        r
    }
    pub fn flat_children(&self, n: NodeId) -> Vec<NodeId> {
        if let Some(&s) = self.dom.shadow.get(&n) {
            return self.dom.nodes[s].children.clone();
        }
        self.assigned.get(&n).unwrap_or(&self.dom.nodes[n].children).clone()
    }
    /// Style of a node (or of its pseudo-element) computed again with another parent, for example ::first-line.
    pub fn with_parent(&self, n: NodeId, pseudo: Option<&str>, parent: &Rc<Style>) -> Rc<Style> {
        let k = pseudo.map(|p| p.into());
        if let Some(c) = self.cut.get() {
            let had = self.copies.borrow().get(&(c, n)).cloned();
            let m = had.unwrap_or_else(|| {
                let m = Rc::new(self.collect(n));
                self.copies.borrow_mut().insert((c, n), m.clone());
                m
            });
            if let Some(m) = m.get(&k) {
                return Rc::new(self.finish(m, parent, n, pseudo.is_some(), false));
            }
        }
        match self.matched[n].as_ref().and_then(|m| m.get(&k)) {
            Some(m) => Rc::new(self.finish(m, parent, n, pseudo.is_some(), false)),
            None => Rc::new(Style::child_of(parent, &self.init)),
        }
    }
    fn finish(&self, m: &[M], parent: &Rc<Style>, n: NodeId, pseudo: bool, is_root: bool) -> Style {
        let flat;
        let mut parent = parent;
        if parent.zoom != 1.0 && !pseudo && self.dom.name(n) != "svg" && self.dom.elem(n).is_some_and(|e| e.ns == Ns::Svg) {
            // Only the outer svg keeps its zoom
            flat = Rc::new(parent.unzoomed());
            parent = &flat
        }
        let mut st = self.compute(m, parent, Some(n), &[]);
        if st.anims.iter().any(|a| &*a.name != "") {
            if let Some(s) = self.animate(&st, m, parent, n) {
                st = s
            }
        }
        if !pseudo {
            let e = self.dom.elem(n).unwrap();
            if e.ns == Ns::Html && (e.attr("dir").is_some_and(|d| d.eq_ignore_ascii_case("auto")) || (e.name == "bdi" && !e.attr("dir").is_some_and(|d| d.eq_ignore_ascii_case("ltr") || d.eq_ignore_ascii_case("rtl")))) {
                st.dir = if self.auto_dir(n).unwrap_or(false) { Dir::Rtl } else { Dir::Ltr }
            }
        }
        // `math` only applies to formula elements
        if matches!(st.display, Disp::Math | Disp::BlockMath) && (pseudo || self.dom.elem(n).unwrap().ns != Ns::MathMl) {
            st.display = if st.display == Disp::Math { Disp::Inline } else { Disp::Block }
        }
        // A closed list with its original look ignores the page's line height
        if !pseudo && st.appearance && !st.bare_sel && self.dom.is_html(n, "select") && !self.open_list(n) {
            st.line_height = Lh::Normal
        }
        // A table does not pass on the centring of `center` or `align`
        if !pseudo && matches!(st.talign, TAlign::WLeft | TAlign::WRight | TAlign::WCenter) && self.dom.is_html(n, "table") {
            st.talign = TAlign::Start
        }
        adjust(&mut st, parent, is_root);
        // In a 3D space, a hidden back face is painted apart
        if st.backface_hidden && parent.preserve3d {
            st.will_sc = true;
            st.will_cb |= 1
        }
        st
    }
    /// Applies a declaration to an already computed style.
    pub fn set(&self, st: &mut Style, name: &str, v: &[T]) {
        let mx = |s: &Style| self.fonts.metrics(s);
        let cx = self.cx(&self.init, &mx, false);
        if let [T::Ident(i)] = trim(v) {
            if matches!(&**i, "unset" | "initial" | "revert" | "revert-layer") {
                let i = self.init.clone();
                if st.anchored.iter().any(|a| &*a.0 == name) {
                    Rc::make_mut(&mut st.anchored).retain(|a| &*a.0 != name)
                }
                match name {
                    "left" => st.inset[3] = Size::Auto,
                    "right" => st.inset[1] = Size::Auto,
                    "top" => st.inset[0] = Size::Auto,
                    "bottom" => st.inset[2] = Size::Auto,
                    "inset" => st.inset = i.inset.clone(),
                    "width" => st.width = i.width.clone(),
                    "height" => st.height = i.height.clone(),
                    "min-width" => st.min_w = i.min_w.clone(),
                    "min-height" => st.min_h = i.min_h.clone(),
                    "max-width" => st.max_w = i.max_w.clone(),
                    "max-height" => st.max_h = i.max_h.clone(),
                    "margin-left" => st.margin[3] = i.margin[3].clone(),
                    "margin-right" => st.margin[1] = i.margin[1].clone(),
                    "margin-top" => st.margin[0] = i.margin[0].clone(),
                    "margin-bottom" => st.margin[2] = i.margin[2].clone(),
                    _ => {}
                }
                return;
            }
        }
        props::apply(st, name, v, &cx);
    }
    /// Declarations of an @position-try rule.
    pub fn fallback(&self, st: &mut Style, name: &str, el: Option<NodeId>) {
        let r = el.map(|e| self.root_of(e));
        let d = r.and_then(|r| self.trees.get(&r)).and_then(|t| t.tries.get(name)).or_else(|| self.trees.get(&0).and_then(|t| t.tries.get(name)));
        // Name written in the host's shadow tree, through ::slotted() or ::part()
        let d = d.or_else(|| self.trees.values().find_map(|t| t.tries.get(name)));
        for d in d.into_iter().flatten() {
            let v = if d.has_var { self.subst(&d.value, &st.vars, None, 0) } else { None };
            self.set(st, &d.name, v.as_deref().unwrap_or(&d.value))
        }
    }
    pub fn counter_style(&self, name: &str) -> Option<&Vec<Decl>> {
        self.trees.values().find_map(|t| t.counters.get(name))
    }
    fn animate(&self, base: &Style, m: &[M], parent: &Rc<Style>, el: NodeId) -> Option<Style> {
        let mx = |s: &Style| self.fonts.metrics(s);
        let cx = self.cx(parent, &mx, false);
        let mut st: Option<Style> = None;
        // An !important declaration wins over the animation
        let firm: Vec<String> = list(m).filter(|(m, _)| m.important).flat_map(|(_, d)| {
            let p = props::physical(&d.name, base);
            names_of(p.as_deref().unwrap_or(&d.name)).into_iter().map(|k| k.to_string()).collect::<Vec<_>>()
        }).collect();
        // A name written by an outer sheet (::part) is first looked up in its own tree
        let from = list(m).filter(|(_, d)| matches!(&*d.name, "animation" | "animation-name" | "-webkit-animation" | "-webkit-animation-name")).last().map(|x| x.0.tree);
        for a in base.anims.iter() {
            let r = from.unwrap_or(self.root_of(el));
            let fr = self.trees.get(&r).and_then(|t| t.frames.get(&a.name)).or_else(|| self.trees.get(&0).and_then(|t| t.frames.get(&a.name)));
            let Some(fr) = fr else { continue };
            // A finished animation is shown at its end, an infinite or paused one at its start
            let total = a.dur * a.iter;
            let t = if a.iter.is_finite() && !a.paused && total + a.delay < 60.0 { total } else { -a.delay };
            let phase = if t < 0.0 {
                0
            } else if t >= total {
                2
            } else {
                1
            };
            if (phase == 0 && a.fill & 2 == 0) || (phase == 2 && a.fill & 1 == 0) {
                continue;
            }
            let t = t.clamp(0.0, total);
            let ov = if a.dur > 0.0 {
                t / a.dur
            } else if phase == 2 && a.iter.is_finite() {
                a.iter
            } else {
                0.0
            };
            let mut it = ov.floor();
            let mut p = ov - it;
            if phase == 2 && p == 0.0 && ov > 0.0 {
                p = 1.0;
                it -= 1.0
            }
            let rev = match a.dir {
                0 => false,
                1 => true,
                2 => it as i64 % 2 == 1,
                _ => it as i64 % 2 == 0,
            };
            let p = if rev { 1.0 - p } else { p };
            let mut keys: Vec<(f32, &Vec<Decl>)> = fr.iter().flat_map(|(o, d)| o.iter().map(move |o| (*o, &**d))).collect();
            keys.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap());
            let mut names: Vec<Rc<str>> = vec![];
            for d in keys.iter().flat_map(|k| k.1) {
                if !names.contains(&d.name) && !d.important && !d.name.starts_with("animation") && !matches!(&*d.name, "contain" | "container-type" | "container-name" | "container" | "direction" | "writing-mode" | "text-orientation" | "unicode-bidi" | "will-change") {
                    names.push(d.name.clone())
                }
            }
            let cur = st.unwrap_or(base.clone());
            let mut out = cur.clone();
            for n in names {
                let has = |k: &(f32, &Vec<Decl>)| k.1.iter().rev().find(|d| d.name == n && !d.important).cloned();
                let lo = keys.iter().rev().filter(|k| k.0 <= p).find_map(|k| Some((k.0, Some(has(k)?)))).unwrap_or((0.0, None));
                let hi = keys.iter().filter(|k| k.0 > p).find_map(|k| Some((k.0, Some(has(k)?)))).unwrap_or(if lo.0 >= 1.0 { lo.clone() } else { (1.0, None) });
                let own = keys.iter().filter(|k| k.0 == lo.0 && has(k).is_some()).find_map(|k| k.1.iter().rev().find(|d| &*d.name == "animation-timing-function"));
                let tm = own
                    .and_then(|d| {
                        let mut t = Style::default();
                        t.anims = Rc::new(vec![a.clone()]);
                        props::apply(&mut t, "animation-timing-function", &d.value, &cx).then(|| t.anims[0].timing.clone())
                    })
                    .unwrap_or(a.timing.clone());
                let q = if hi.0 > lo.0 { (p - lo.0) / (hi.0 - lo.0) } else { 0.0 };
                let q = crate::anim::ease(&tm, q);
                if firm.iter().any(|k| **k == *n) {
                    continue;
                }
                let val = |d: &Option<Decl>| match d {
                    None => cur.clone(),
                    Some(d) if matches!(trim(&d.value), [T::Ident(k)] if k.eq_ignore_ascii_case("revert-layer")) => cur.clone(),
                    Some(d) => self.compute(m, parent, Some(el), &[(d.name.clone(), d.value.clone())]),
                };
                let (sa, sb) = (val(&lo.1), val(&hi.1));
                if n.starts_with("--") {
                    let mut x = if q < 0.5 { sa.vars.get(&n) } else { sb.vars.get(&n) }.cloned();
                    if let (Some(p), Some(a), Some(b)) = (self.props.get(&n), sa.vars.get(&n), sb.vars.get(&n)) {
                        if let Some(y) = self.lerp_var(&p.syntax, a, b, q, base) {
                            x = Some(Rc::new(y))
                        }
                    }
                    if let Some(x) = x {
                        out = self.compute(m, parent, Some(el), &[(n.clone(), x)])
                    }
                    continue;
                }
                let phys = props::physical(&n, &cur);
                for k in names_of(phys.as_deref().unwrap_or(&n)) {
                    if !firm.iter().any(|f| **f == *k) {
                        crate::anim::lerp(&mut out, &sa, &sb, &k, q);
                        // "background" is copied as a block: its fixed parts stay
                        for f in firm.iter().filter(|f| f.strip_prefix(&*k).is_some_and(|r| r.starts_with('-'))) {
                            crate::copy::copy(&mut out, &cur, f);
                        }
                    }
                }
            }
            st = Some(out)
        }
        st
    }
    fn lerp_var(&self, syntax: &str, a: &[T], b: &[T], t: f32, st: &Style) -> Option<Vec<T>> {
        use crate::color::{mix, Hue, Sp};
        let mx = |s: &Style| self.fonts.metrics(s);
        let cx = self.cx(st, &mx, false);
        let (a, b) = (trim(a).first()?, trim(b).first()?);
        let n = |a: f32, b: f32| a + (b - a) * t;
        let r = if syntax.contains("<color>") {
            let c = mix(&cx.color(st, a)?, &cx.color(st, b)?, t, Sp::Srgb, Hue::Shorter).srgb();
            let mut v = vec![T::Ident("srgb".into())];
            for x in &c[..3] {
                v.extend([T::Ws, T::Num(*x, None)])
            }
            v.extend([T::Ws, T::Delim('/'), T::Ws, T::Num(c[3], None)]);
            T::Func("color".into(), Rc::new(v))
        } else if syntax.contains("<angle>") {
            T::Dim(n(cx.angle(st, a)?, cx.angle(st, b)?), "deg".into())
        } else if syntax.contains("<number>") || syntax.contains("<integer>") {
            let v = n(cx.num(st, a)?, cx.num(st, b)?);
            T::Num(if syntax.contains("integer") { v.round() } else { v }, None)
        } else if syntax.contains("<length") || syntax.contains("<percentage>") {
            match (a, b) {
                (T::Pct(a), T::Pct(b)) => T::Pct(n(*a, *b)),
                _ => T::Dim(n(cx.px(st, a)?, cx.px(st, b)?), "px".into()),
            }
        } else {
            return None;
        };
        Some(vec![r])
    }
}

/// Declarations in cascade order.
fn list(m: &[M]) -> impl Iterator<Item = (&M, &Decl)> {
    m.iter().flat_map(|m| m.decls.iter().filter(move |d| d.important == m.important).map(move |d| (m, d)))
}
/// 0: what changes the meaning of the others; 1: fonts and colour; 2: the rest.
fn phase(n: &str) -> u8 {
    match n {
        "zoom" | "direction" | "writing-mode" | "-webkit-writing-mode" | "color-scheme" | "text-orientation" | "-webkit-text-orientation" | "math-depth" | "math-style" | "math-shift" => 0,
        "color" | "font" | "line-height" => 1,
        n if n.starts_with("font-") => 1,
        _ => 2,
    }
}
fn attr_op(op: char, v: &str, w: &str) -> bool {
    match op {
        '=' => v == w,
        '~' => !w.is_empty() && v.split_ascii_whitespace().any(|x| x == w),
        '|' => v == w || v.strip_prefix(w).is_some_and(|r| r.starts_with('-')),
        '^' => !w.is_empty() && v.starts_with(w),
        '$' => !w.is_empty() && v.ends_with(w),
        '*' => !w.is_empty() && v.contains(w),
        _ => true,
    }
}
/// Computed value of a simple type from @property or attr(). `None`: unchecked type; `Some(None)`: refused value.
fn typed(sy: &str, x: &[T], st: &Style, cx: &Cx) -> Option<Option<Vec<T>>> {
    let t = trim(x);
    let one = if let [t] = t { Some(t) } else { None };
    Some(match sy {
        "<length>" => one.and_then(|t| cx.px(st, t)).map(|v| vec![T::Dim(v / st.zoom, "px".into())]),
        "<number>" => one.and_then(|t| cx.num(st, t)).map(|v| vec![T::Num(v, (v.fract() == 0.0).then_some(v as i32))]),
        "<integer>" => one.and_then(|t| cx.num(st, t)).map(|v| vec![T::Num(v.round(), Some(v.round() as i32))]),
        "<angle>" => one.and_then(|t| cx.angle(st, t)).map(|v| vec![T::Dim(v, "deg".into())]),
        "<color>" => one.and_then(|t| cx.color(st, t)).map(|_| t.to_vec()),
        "<percentage>" => one.filter(|t| matches!(t, T::Pct(_) | T::Func(..))).map(|_| t.to_vec()),
        "<length-percentage>" => one.and_then(|t| cx.len_(st, t, true)).map(|l| if let LP::Px(v) = l { vec![T::Dim(v / st.zoom, "px".into())] } else { t.to_vec() }),
        _ => return None,
    })
}
fn attr_value(raw: Option<&str>, ty: Option<&T>, bare: bool) -> Option<Vec<T>> {
    let Some(r) = raw else { return (ty.is_none() && bare).then(|| vec![T::Str("".into())]) };
    match ty {
        None => Some(vec![T::Str(r.into())]),
        Some(T::Func(f, _)) if &**f == "type" => Some(tokenize(r)),
        Some(t) if t.is("raw-string") => Some(vec![T::Str(r.into())]),
        Some(T::Ident(u)) => {
            let v: f32 = r.trim().parse().ok()?;
            Some(vec![if &**u == "number" { T::Num(v, None) } else { T::Dim(v, u.to_ascii_lowercase().into()) }])
        }
        Some(T::Delim('%')) => Some(vec![T::Pct(r.trim().parse().ok()?)]),
        _ => None,
    }
}
fn lang_match(g: &str, w: &str) -> bool {
    if w.is_empty() || g.is_empty() {
        return w.is_empty() && g.is_empty();
    }
    let gp: Vec<&str> = g.split('-').collect();
    let wp: Vec<&str> = w.split('-').collect();
    if wp[0] != "*" && wp[0] != gp[0] {
        return false;
    }
    let mut gi = 1;
    for x in &wp[1..] {
        if *x == "*" {
            continue;
        }
        loop {
            match gp.get(gi) {
                None => return false,
                Some(y) if y == x => {
                    gi += 1;
                    break;
                }
                Some(y) if y.len() == 1 => return false,
                _ => gi += 1,
            }
        }
    }
    true
}
pub fn input_type(e: &Elem) -> String {
    const KNOWN: &[&str] = &["hidden", "search", "tel", "url", "email", "password", "date", "month", "week", "time", "datetime-local", "number", "range", "color", "checkbox", "radio", "file", "submit", "image", "reset", "button"];
    let t = e.attr("type").unwrap_or("text").to_ascii_lowercase();
    if KNOWN.contains(&t.as_str()) { t } else { "text".into() }
}

/// The simple properties behind a name.
fn names_of(n: &str) -> Vec<Rc<str>> {
    if n == "all" {
        return copy::INHERITED.iter().chain(copy::OWN).filter(|x| !matches!(**x, "direction" | "unicode-bidi")).map(|x| (*x).into()).collect();
    }
    let n = copy::modern(n);
    match copy::shorthand(n) {
        Some(l) => l.iter().flat_map(|x| names_of(x)).collect(),
        None => vec![n.into()],
    }
}

pub fn strong(t: &str) -> Option<bool> {
    use unicode_bidi::BidiClass::*;
    t.chars().find_map(|c| match unicode_bidi::bidi_class(c) {
        L => Some(false),
        R | AL => Some(true),
        _ => None,
    })
}

/// Final corrections required by CSS.
pub fn adjust(st: &mut Style, parent: &Style, is_root: bool) {
    st.orig_inline = st.display.inline_level();
    let item = parent.display.is_flex() || parent.display.is_grid() || matches!(parent.display, Disp::Math | Disp::BlockMath) || parent.items;
    st.items = item && st.display == Disp::Contents;
    if st.display != Disp::None && st.display != Disp::Contents {
        if is_root || st.is_abs() || st.float != FloatK::None || item {
            st.display = st.display.blockify()
        } else if st.display == Disp::Inline && st.wm != parent.wm {
            st.display = Disp::InlineBlock
        } else {
            if st.display == Disp::RubyText && !matches!(parent.display, Disp::Ruby | Disp::BlockRuby) {
                st.display = Disp::Inline
            }
            // Nothing inline in a ruby contains a block
            st.in_ruby = matches!(parent.display, Disp::Ruby | Disp::BlockRuby | Disp::RubyText) || parent.in_ruby && matches!(parent.display, Disp::Inline | Disp::Contents);
            if st.in_ruby {
                st.display = st.display.inlinify()
            }
        }
        if st.is_abs() {
            st.float = FloatK::None
        }
        // A text clamped to n lines is an ordinary block, not a flex box
        if st.line_clamp.is_some() && st.box_orient_v {
            match st.display {
                Disp::WebkitBox => st.display = Disp::FlowRoot,
                Disp::WebkitInlineBox => st.display = Disp::InlineBlock,
                _ => {}
            }
        }
    }
    if is_root && st.display == Disp::Contents {
        st.display = Disp::Block
    }
    // visible and clip become auto and hidden next to a scrolling axis
    let sc = |o: Overflow| !matches!(o, Overflow::Visible | Overflow::Clip);
    if sc(st.ovx) != sc(st.ovy) {
        for o in [&mut st.ovx, &mut st.ovy] {
            match *o {
                Overflow::Visible => *o = Overflow::Auto,
                Overflow::Clip => *o = Overflow::Hidden,
                _ => {}
            }
        }
    }
    if st.gutter > 0 && (is_root && !st.is_abs() || !is_root && sc(st.ovx)) {
        let g = crate::layout::gutter(st);
        for (i, g) in g.into_iter().enumerate().filter(|g| g.1 > 0.0) {
            if is_root {
                if let Size::Len(LP::Px(v)) = &mut st.margin[i] {
                    *v += g
                }
            } else if let LP::Px(v) = &mut st.padding[i] {
                *v += g;
                // The gutter is taken from the written size
                let s = if i % 2 == 1 { &mut st.width } else { &mut st.height };
                if let (Size::Len(LP::Px(w)), false) = (s, st.border_box) {
                    *w = (*w - g).max(0.0)
                }
            }
        }
    }
    st.contain |= match st.ctype {
        2 => 1 | 16,
        1 => 8 | 16,
        _ => 0,
    } | match st.content_vis {
        1 => 2 | 4 | 16,
        2 => 1 | 2 | 4 | 16,
        _ => 0,
    };
    // Containment does not apply to every box
    st.contain &= match st.display {
        Disp::Ruby | Disp::BlockRuby | Disp::RubyText | Disp::RowGroup | Disp::HeaderGroup | Disp::FooterGroup | Disp::Row | Disp::Column | Disp::ColumnGroup => 16,
        Disp::Cell | Disp::Table | Disp::InlineTable => 2 | 4 | 16,
        _ => 31,
    };
    if st.ji.legacy && st.ji.k == Al::Normal && parent.ji.legacy && matches!(parent.ji.k, Al::Left | Al::Right | Al::Center) {
        st.ji = parent.ji
    }
    // A line takes a whole number of pixels
    let whole = |w: f32| if w > 0.0 && w < 1.0 { 1.0 } else { w.floor() };
    for b in &mut st.border {
        b.w = whole(b.w)
    }
    if [&st.outline, &st.col_rule, &st.row_rule].iter().any(|b| whole(b.w) != b.w) {
        let o = &mut *st.own;
        for b in [&mut o.outline, &mut o.col_rule, &mut o.row_rule] {
            b.w = whole(b.w)
        }
    }
    if st.hyphens == Hyphens::Auto && st.lang.is_empty() {
        st.hyphens = Hyphens::Manual
    }
}
/// A length relative to the container (10cqw…) appears in this text.
pub fn cq_units(s: &str) -> bool {
    s.match_indices("cq").any(|(i, _)| {
        let b = s.as_bytes();
        i > 0 && (b[i - 1].is_ascii_digit() || b[i - 1] == b'.') && matches!(b.get(i + 2), Some(b'w' | b'h' | b'i' | b'b' | b'm')) && !b.get(i + 3).is_some_and(|c| c.is_ascii_alphanumeric() && !matches!(b.get(i + 3..i + 5), Some(b"in" | b"ax")))
    })
}

/// Does the value depend on the text colour?
fn uses_current(v: &[T]) -> bool {
    v.iter().any(|t| match t {
        T::Ident(n) => n.eq_ignore_ascii_case("currentcolor"),
        T::Func(_, a) => uses_current(a),
        _ => false,
    })
}
