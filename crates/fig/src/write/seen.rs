// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An artboard as the engine lays it out: where each layer stands, what CSS comes to, where words are.
use super::text::is_words;
use kalka_canvas::LAYER;
use kalka_doc::{Doc, Id, Kind, name};
use kalka_vector::Matrix;
use moteur::{Engine, Node, Page};
use std::collections::{HashMap, HashSet};

macro_rules! props {
    ($($id:ident $css:literal),* $(,)?) => {
        const PROPS: &[&str] = &[$($css),*];
        props!(@ 0usize; $($id)*);
    };
    (@ $n:expr; $id:ident $($rest:ident)*) => {
        // The last three of a run are asked by their place in it.
        #[allow(dead_code)]
        pub const $id: usize = $n;
        props!(@ $n + 1; $($rest)*);
    };
    (@ $n:expr;) => {};
}
// In runs of four where there is one for each side, from the top, or each corner, from the top left.
props! {
    DISPLAY "display", VISIBILITY "visibility", POSITION "position", Z "z-index", OPACITY "opacity", BLEND "mix-blend-mode", OVERFLOW "overflow", OVERFLOW_X "overflow-x",
    PADDING "padding-top", PADDING_1 "padding-right", PADDING_2 "padding-bottom", PADDING_3 "padding-left",
    MARGIN "margin-top", MARGIN_1 "margin-right", MARGIN_2 "margin-bottom", MARGIN_3 "margin-left",
    BORDER "border-top-width", BORDER_1 "border-right-width", BORDER_2 "border-bottom-width", BORDER_3 "border-left-width",
    LINE "border-top-style", LINE_1 "border-right-style", LINE_2 "border-bottom-style", LINE_3 "border-left-style",
    EDGE "border-top-color", EDGE_1 "border-right-color", EDGE_2 "border-bottom-color", EDGE_3 "border-left-color",
    RADIUS "border-top-left-radius", RADIUS_1 "border-top-right-radius", RADIUS_2 "border-bottom-right-radius", RADIUS_3 "border-bottom-left-radius",
    LIMIT "min-width", LIMIT_1 "min-height", LIMIT_2 "max-width", LIMIT_3 "max-height",
    OUTLINE "outline-style", OUTLINE_WIDTH "outline-width", OUTLINE_COLOR "outline-color", OUTLINE_OFFSET "outline-offset",
    DIRECTION "flex-direction", WRAP "flex-wrap", JUSTIFY "justify-content", ITEMS "align-items", SELF "align-self", CONTENT "align-content", JUSTIFY_ITEMS "justify-items", JUSTIFY_SELF "justify-self",
    COLUMN_GAP "column-gap", ROW_GAP "row-gap", COLUMN "grid-column-start", COLUMN_END "grid-column-end", ROW "grid-row-start", ROW_END "grid-row-end",
    GROUND "background-color", IMAGE "background-image", IMAGE_SIZE "background-size", IMAGE_PLACE "background-position", IMAGE_REPEAT "background-repeat", IMAGE_BLEND "background-blend-mode", CLIP "background-clip",
    SHADOW "box-shadow", LETTER_SHADOW "text-shadow", FILTER "filter", BACKDROP "backdrop-filter", CUT "clip-path", FIT "object-fit",
    FAMILY "font-family", SIZE "font-size", WEIGHT "font-weight", STYLE "font-style", LINE_HEIGHT "line-height", SPACING "letter-spacing", DECORATION "text-decoration-line", CASE "text-transform",
    COLOR "color", ALIGN "text-align", SPACE "white-space", ELLIPSIS "text-overflow", CLAMP "-webkit-line-clamp", INDENT "text-indent", RTL "direction",
}

/// What the properties of an element come to.
#[derive(Default)]
pub struct Values(Vec<Option<String>>);
impl Values {
    pub fn get(&self, p: usize) -> &str {
        self.0.get(p).and_then(|v| v.as_deref()).unwrap_or("")
    }
    /// In pixels, 0 for a word.
    pub fn px(&self, p: usize) -> f64 {
        kalka_style::value::px(self.get(p)).unwrap_or(0.0).into()
    }
    /// Those of the four sides from `p` on.
    pub fn four(&self, p: usize) -> [f64; 4] {
        std::array::from_fn(|i| self.px(p + i))
    }
    /// The width of the border on each side.
    pub fn border(&self) -> [f64; 4] {
        std::array::from_fn(|i| if matches!(self.get(LINE + i), "none" | "hidden" | "") { 0.0 } else { self.px(BORDER + i) })
    }
}

/// A layer that has a box.
pub struct Seen {
    pub node: Node,
    /// From its corner to the page.
    pub m: Matrix,
    /// From its corner to that of the layer around, or to the canvas.
    pub at: Matrix,
    pub w: f64,
    pub h: f64,
    pub css: Values,
    /// It is only on the page where nothing is hidden.
    pub hidden: bool,
}

/// Words of a text, or among layers: what is in one node.
#[derive(Default, Clone)]
pub struct Said {
    pub text: String,
    /// Around all its lines, before it is turned.
    pub rect: [f64; 4],
    pub m: Matrix,
    pub lines: usize,
    first: f64,
    last: f64,
    /// The font the first letters are drawn with.
    pub family: String,
}
impl Said {
    fn add(&mut self, r: &moteur::Ligne) {
        let [x, y, w, h] = r.rect.map(f64::from);
        let mid = y + h / 2.0;
        if self.lines == 0 {
            *self = Said { text: r.text.clone(), rect: [x, y, w, h], m: matrix(&r.matrix), lines: 1, first: mid, last: mid, family: r.family.clone() };
            return;
        }
        if (mid - self.last).abs() > h * 0.5 {
            self.lines += 1;
            if !self.text.ends_with(' ') {
                self.text.push(' ')
            }
        }
        self.text.push_str(&r.text);
        self.last = mid;
        self.rect = around(self.rect, [x, y, w, h])
    }
    /// The room its lines take when each is `line` high; the letters' own when `line` is 0.
    pub fn block(&self, line: f64) -> [f64; 4] {
        let [x, y, w, h] = self.rect;
        if line <= 0.0 { [x, y, w, h] } else { [x, self.first - line / 2.0, w, self.last - self.first + line] }
    }
}
fn around(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    let (x, y) = (a[0].min(b[0]), a[1].min(b[1]));
    [x, y, (a[0] + a[2]).max(b[0] + b[2]) - x, (a[1] + a[3]).max(b[1] + b[3]) - y]
}

pub struct Board {
    pub page: Page,
    /// The same with nothing hidden, when something is.
    whole: Option<Page>,
    pub seen: HashMap<Id, Seen>,
    /// The texts, each a layer that holds words only.
    pub texts: HashSet<Id>,
    pub said: HashMap<Id, Said>,
    /// By the node they are in: words beside layers, those of a field or before an element.
    loose: HashMap<Node, Said>,
}

/// The engine's matrix, by rows.
fn matrix(m: &[f32; 9]) -> Matrix {
    let [a, c, e, b, d, f, ..] = m.map(f64::from);
    Matrix { a, b, c, d, e, f }
}

impl Board {
    pub fn open(e: &Engine, d: &Doc, board: Id, read: kalka_export::Read) -> Board {
        let page = filled(e, kalka_canvas::open_board(e, d, board, ""), read);
        let whole = d.walk(board).any(|i| d.has_attr(i, name::HIDDEN)).then(|| filled(e, kalka_canvas::open_whole(e, d, board), read));
        let mut b = Board { page, whole, seen: HashMap::new(), texts: HashSet::new(), said: HashMap::new(), loose: HashMap::new() };
        let mut todo = vec![board];
        while let Some(i) = todo.pop() {
            if is_words(d, i) { b.texts.insert(i); } else { todo.extend(d.layers(i)) }
        }
        let mut seen = std::mem::take(&mut b.seen);
        let mut runs = (HashMap::new(), HashMap::new());
        gather(d, &b.page, board, false, &b.texts, &mut seen, &mut runs);
        if let Some(p) = &b.whole {
            gather(d, p, board, true, &b.texts, &mut seen, &mut runs)
        }
        b.seen = seen;
        (b.said, b.loose) = runs;
        b
    }
    pub fn page_of(&self, s: &Seen) -> &Page {
        self.whole.as_ref().filter(|_| s.hidden).unwrap_or(&self.page)
    }
    pub fn loose_at(&self, s: &Seen, node: Node) -> Option<&Said> {
        // Nodes have one number on each page: those of the second are kept apart by `gather`.
        self.loose.get(&if s.hidden { usize::MAX - node } else { node }).filter(|w| !w.text.trim().is_empty())
    }
}

/// Gives a page the files it asked for, until it asks for nothing new.
fn filled(e: &Engine, mut page: Page, read: kalka_export::Read) -> Page {
    let (mut asked, links) = (HashSet::new(), kalka_export::Links::new(read, "", true, ""));
    loop {
        let mut found = false;
        for url in page.missing().to_vec() {
            if !asked.insert(url.clone()) {
                continue;
            }
            let file = url.split(['?', '#']).next().unwrap_or_default();
            if let Some((b, _)) = links.bytes(file) {
                e.provide(&url, b);
                found = true
            }
        }
        if !found {
            return page;
        }
        page.update();
    }
}

type Runs = (HashMap<Id, Said>, HashMap<Node, Said>);

fn gather(d: &Doc, page: &Page, board: Id, hidden: bool, texts: &HashSet<Id>, seen: &mut HashMap<Id, Seen>, runs: &mut Runs) {
    let layer = |n: Node| page.attr(n, LAYER).and_then(|v| v.parse::<Id>().ok());
    let mut boxes: HashMap<Id, (Node, Matrix, [f64; 4])> = HashMap::new();
    for b in page.boxes().filter(|b| matches!(b.kind, moteur::Kind::Element)) {
        let Some(id) = layer(b.node) else { continue };
        let r = b.rect.map(f64::from);
        boxes.entry(id).and_modify(|x| x.2 = around(x.2, r)).or_insert_with(|| (b.node, matrix(&b.matrix), r));
    }
    let corner = |id: Id| boxes.get(&id).map(|(_, m, r)| *m * Matrix::moved(r[0], r[1]));
    for (id, (node, _, r)) in &boxes {
        if seen.contains_key(id) {
            continue;
        }
        let Some(m) = corner(*id) else { continue };
        let up = d.up(*id).skip(1).take_while(|_| *id != board).find_map(corner);
        let at = up.and_then(|u| u.back()).unwrap_or(Matrix::SAME) * m;
        seen.insert(*id, Seen { node: *node, m, at, w: r[2], h: r[3], css: Values(page.styles(*node, PROPS)), hidden });
    }
    for r in page.text_runs() {
        let mut n = r.node;
        let owner = loop {
            match (layer(n), page.parent(n)) {
                (Some(id), _) => break Some(id),
                (None, Some(up)) => n = up,
                _ => break None,
            }
        };
        let Some(owner) = owner.filter(|o| seen.get(o).is_some_and(|s| s.hidden == hidden)) else { continue };
        if d.up(owner).any(|i| d.node(i).kind() == Kind::Element && d.node(i).tag_name() == name::SVG) {
            continue;
        }
        match d.up(owner).find(|i| texts.contains(i)) {
            Some(t) => runs.0.entry(t).or_default().add(&r),
            None => runs.1.entry(if hidden { usize::MAX - r.node } else { r.node }).or_default().add(&r),
        }
    }
}
