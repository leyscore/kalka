// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The boxes of a frame, and where each one goes.
use crate::input::{Cursor, Key, Mods, Pointer, Typed};
use crate::motion::Enter;
use crate::theme::Ink;
use kalka_gfx::{Face, Rect, Text, Type, Words};
use std::rc::Rc;
use unicode_segmentation::UnicodeSegmentation;

/// How large a side is.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Size {
    /// As its content.
    #[default]
    Hug,
    /// Its share of what is left.
    Fill(f32),
    /// As its content and this much air, then an equal part of what is left; the air gives way first.
    Airy(f32),
    Px(f32),
}

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Align {
    #[default]
    Start,
    Center,
    End,
    /// Along the main side only: the first at the start, the last at the end.
    Between,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub(crate) enum Dir {
    Row,
    Col,
    Stack,
}

/// Where a box out of the flow goes.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Float {
    /// From its parent's top left corner.
    At(f32, f32),
    /// Beside its parent, over everything, on the side that has room: under or above, right or left.
    /// The number is the space between them.
    Under(f32),
    UnderRight(f32),
    Above(f32),
    Beside(f32),
    BesideLeft(f32),
    /// From the window's top left corner, moved to stay in it, over everything.
    Window(f32, f32),
    /// In the middle of the window, over everything.
    Middle,
}

impl Float {
    /// Leaves its parent's clip and covers what is declared after it.
    pub(crate) fn is_layer(self) -> bool {
        !matches!(self, Float::At(..))
    }
}

/// How a box looks and where its content goes. Made with [`bx`] and the methods that follow it.
#[derive(Clone, Copy, Debug)]
pub struct Bx {
    pub(crate) w: Size,
    pub(crate) h: Size,
    pub(crate) min_w: f32,
    pub(crate) max_w: f32,
    pub(crate) min_h: f32,
    pub(crate) max_h: f32,
    pub(crate) align: Align,
    pub(crate) justify: Align,
    pub(crate) gap: f32,
    /// Between the lines of a row that wraps; negative when it does not wrap.
    pub(crate) wrap: f32,
    /// Left, top, right, bottom.
    pub(crate) pad: [f32; 4],
    pub(crate) bg: Ink,
    pub(crate) bg2: Option<Ink>,
    pub(crate) hover: Option<Ink>,
    pub(crate) border: Ink,
    pub(crate) border_w: f32,
    pub(crate) radii: [f32; 4],
    /// How far down, how blurred, how strong.
    pub(crate) shadow: Option<(f32, f32, f32)>,
    pub(crate) clip: bool,
    pub(crate) scroll: bool,
    pub(crate) float: Option<Float>,
    pub(crate) level: u8,
    pub(crate) enter: Option<Enter>,
    pub(crate) glides: Option<Ink>,
    /// In how many seconds it goes to a new place.
    pub(crate) settles: Option<f32>,
}

/// A box as large as its content.
pub const fn bx() -> Bx {
    Bx {
        w: Size::Hug,
        h: Size::Hug,
        min_w: 0.0,
        max_w: f32::INFINITY,
        min_h: 0.0,
        max_h: f32::INFINITY,
        align: Align::Start,
        justify: Align::Start,
        gap: 0.0,
        wrap: -1.0,
        pad: [0.0; 4],
        bg: Ink::CLEAR,
        bg2: None,
        hover: None,
        border: Ink::CLEAR,
        border_w: 0.0,
        radii: [0.0; 4],
        shadow: None,
        clip: false,
        scroll: false,
        float: None,
        level: 0,
        enter: None,
        glides: None,
        settles: None,
    }
}

impl Bx {
    pub const fn w(mut self, px: f32) -> Bx {
        self.w = Size::Px(px);
        self
    }
    pub const fn h(mut self, px: f32) -> Bx {
        self.h = Size::Px(px);
        self
    }
    pub const fn size(self, w: f32, h: f32) -> Bx {
        self.w(w).h(h)
    }
    pub const fn fill_w(mut self) -> Bx {
        self.w = Size::Fill(1.0);
        self
    }
    pub const fn fill_h(mut self) -> Bx {
        self.h = Size::Fill(1.0);
        self
    }
    pub const fn fill(self) -> Bx {
        self.fill_w().fill_h()
    }
    /// A share of the height left.
    pub const fn share_h(mut self, of: f32) -> Bx {
        self.h = Size::Fill(of);
        self
    }
    /// A share of the width left: 2 takes twice as much as 1.
    pub const fn share(mut self, of: f32) -> Bx {
        self.w = Size::Fill(of);
        self
    }
    /// As wide as its content with `air` in all beside it, and an equal part of the width left: side by
    /// side, such boxes keep the same margin whatever their words.
    pub const fn airy(mut self, air: f32) -> Bx {
        self.w = Size::Airy(air);
        self
    }
    pub const fn min_w(mut self, px: f32) -> Bx {
        self.min_w = px;
        self
    }
    pub const fn max_w(mut self, px: f32) -> Bx {
        self.max_w = px;
        self
    }
    /// At least this high, whatever is in it.
    pub const fn min_h(mut self, px: f32) -> Bx {
        self.min_h = px;
        self
    }
    pub const fn max_h(mut self, px: f32) -> Bx {
        self.max_h = px;
        self
    }
    /// Across the direction: up and down in a row.
    pub const fn align(mut self, a: Align) -> Bx {
        self.align = a;
        self
    }
    /// Along the direction: left and right in a row.
    pub const fn justify(mut self, a: Align) -> Bx {
        self.justify = a;
        self
    }
    /// In the middle across the direction.
    pub const fn mid(self) -> Bx {
        self.align(Align::Center)
    }
    /// In the middle both ways.
    pub const fn center(self) -> Bx {
        self.align(Align::Center).justify(Align::Center)
    }
    pub const fn gap(mut self, px: f32) -> Bx {
        self.gap = px;
        self
    }
    /// A row goes on to the next line when it is full.
    pub const fn wrap(mut self, gap: f32) -> Bx {
        self.wrap = gap;
        self
    }
    pub const fn pad(self, px: f32) -> Bx {
        self.pads(px, px, px, px)
    }
    pub const fn pad_xy(self, x: f32, y: f32) -> Bx {
        self.pads(x, y, x, y)
    }
    pub const fn pads(mut self, left: f32, top: f32, right: f32, bottom: f32) -> Bx {
        self.pad = [left, top, right, bottom];
        self
    }
    pub const fn bg(mut self, c: Ink) -> Bx {
        self.bg = c;
        self
    }
    /// From the first colour at the top to this one at the bottom.
    pub const fn bg_to(mut self, c: Ink) -> Bx {
        self.bg2 = Some(c);
        self
    }
    /// The ground while the pointer is on it.
    pub const fn hover(mut self, c: Ink) -> Bx {
        self.hover = Some(c);
        self
    }
    pub const fn border(mut self, c: Ink) -> Bx {
        self.border = c;
        if self.border_w == 0.0 {
            self.border_w = 1.0
        }
        self
    }
    pub const fn border_w(mut self, px: f32) -> Bx {
        self.border_w = px;
        self
    }
    pub const fn round(self, r: f32) -> Bx {
        self.rounds([r; 4])
    }
    /// Top left, top right, bottom right, bottom left.
    pub const fn rounds(mut self, r: [f32; 4]) -> Bx {
        self.radii = r;
        self
    }
    /// The shadow of what floats over the design: short and light, the same everywhere.
    pub const fn floats(self) -> Bx {
        self.shadow(2.0, 10.0, 0.22)
    }
    pub const fn shadow(mut self, down: f32, blur: f32, strength: f32) -> Bx {
        self.shadow = Some((down, blur, strength));
        self
    }
    /// Hides what goes past its edges.
    pub const fn clip(mut self) -> Bx {
        self.clip = true;
        self
    }
    /// Scrolls up and down when its content is taller.
    pub const fn scroll(mut self) -> Bx {
        self.scroll = true;
        self.clip = true;
        self
    }
    /// Takes the box out of the flow.
    pub const fn float(mut self, f: Float) -> Bx {
        self.float = Some(f);
        self
    }
    /// Higher ones cover lower ones, for what covers other menus: dialogs, notices.
    pub const fn level(mut self, level: u8) -> Bx {
        self.level = level;
        self
    }
    /// How it comes in sight the first time it is declared, and goes.
    pub const fn enter(mut self, e: Enter) -> Bx {
        self.enter = Some(e);
        self
    }
    /// The ground of the one that is on, among its siblings: it goes from one to the next.
    pub const fn glides(mut self, c: Ink) -> Bx {
        self.glides = Some(c);
        self
    }
    /// Goes to its new place in its parent rather than being there at once.
    pub const fn settles(self) -> Bx {
        self.settles_in(0.2)
    }
    /// The same, in so many seconds, for a longer way. With 0 it is there at once, and its place is known when
    /// it goes to another one later.
    pub const fn settles_in(mut self, seconds: f32) -> Bx {
        self.settles = Some(seconds);
        self
    }
}

/// How words look. Made with [`txt`] and the methods that follow it.
#[derive(Clone, Copy, Debug)]
pub struct Txt {
    pub(crate) font: Type,
    pub(crate) color: Ink,
    pub(crate) spacing: f32,
    pub(crate) line: f32,
    pub(crate) align: Align,
    /// The most lines; 1 cuts what does not fit with an ellipsis.
    pub(crate) lines: u32,
    pub(crate) balanced: bool,
    pub(crate) fill: bool,
    pub(crate) strike: bool,
    /// Its end is what tells: the ellipsis is at its start.
    pub(crate) tail: bool,
}

/// Words of the interface at a size.
pub const fn txt(size: f32) -> Txt {
    Txt { font: Type { size, face: Face::Regular }, color: crate::theme::INK, spacing: 0.0, line: 0.0, align: Align::Start, lines: 1, balanced: false, fill: false, strike: false, tail: false }
}

impl Txt {
    pub const fn face(mut self, face: Face) -> Txt {
        self.font.face = face;
        self
    }
    pub const fn medium(self) -> Txt {
        self.face(Face::Medium)
    }
    pub const fn semibold(self) -> Txt {
        self.face(Face::Semibold)
    }
    pub const fn mono(self) -> Txt {
        self.face(Face::Mono)
    }
    pub const fn color(mut self, c: Ink) -> Txt {
        self.color = c;
        self
    }
    /// Space added after each letter.
    pub const fn spacing(mut self, px: f32) -> Txt {
        self.spacing = px;
        self
    }
    /// Height of a line; the letters are in its middle.
    pub const fn line(mut self, px: f32) -> Txt {
        self.line = px;
        self
    }
    /// Takes all the width there is.
    pub const fn fill(mut self) -> Txt {
        self.fill = true;
        self
    }
    /// In the middle of all the width there is.
    pub const fn center(mut self) -> Txt {
        self.align = Align::Center;
        self.fill()
    }
    pub const fn right(mut self) -> Txt {
        self.align = Align::End;
        self.fill()
    }
    /// Goes on over as many lines as needed.
    /// Its lines are about as long as each other, for a title: none ends with a word alone.
    pub const fn balanced(mut self) -> Txt {
        self.balanced = true;
        self.wrap()
    }
    pub const fn wrap(mut self) -> Txt {
        self.lines = u32::MAX;
        self
    }
    /// Goes on over a few lines, then an ellipsis.
    pub const fn lines(mut self, most: u32) -> Txt {
        self.lines = most;
        self
    }
    pub const fn strike(mut self) -> Txt {
        self.strike = true;
        self
    }
    /// For a path, on one line: what does not fit goes from its start, up to the next folder.
    pub const fn tail(mut self) -> Txt {
        self.tail = true;
        self
    }
    /// Where a line of this width starts in the room it has.
    pub(crate) fn start(&self, room: f32, line: f32) -> f32 {
        match self.align {
            Align::Center => (room - line) / 2.0,
            Align::End => room - line,
            _ => 0.0,
        }
    }
    pub fn line_height(&self) -> f32 {
        if self.line > 0.0 { self.line } else { (self.font.size * 1.4).round() }
    }
}

#[derive(Clone)]
pub(crate) struct Row {
    pub start: usize,
    pub end: usize,
    pub words: Rc<Words>,
    /// Where it is in a field, and how high.
    pub x: f32,
    pub y: f32,
    pub h: f32,
    /// The paragraph it is in, when they are said.
    pub para: usize,
}
impl Row {
    fn new(start: usize, end: usize, words: Rc<Words>) -> Row {
        Row { start, end, words, x: 0.0, y: 0.0, h: 0.0, para: 0 }
    }
}

/// A paragraph of a long text: how its words are, and what is beside them.
#[derive(Clone, Debug)]
pub struct Para {
    pub look: Txt,
    /// Between it and the one before.
    pub above: f32,
    /// From the left edge.
    pub indent: f32,
    pub lead: Lead,
    /// What is there in the place of words: the paragraph is one character then.
    pub thing: Option<Thing>,
}
/// What is at the left of a paragraph.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum Lead {
    #[default]
    None,
    /// A dot, or a number with its mark.
    Dot,
    Number(String),
    /// The bar of a quote.
    Bar,
    /// A ground behind it all, as code has.
    Ground,
}
/// Something in a text that is no words, as wide as it is.
#[derive(Clone, Debug)]
pub enum Thing {
    Rule,
    /// How high it is for its width; without its picture, its place and its name.
    Picture { picture: Option<kalka_gfx::Picture>, high: f32, most: f32, name: String },
    /// Something only the site shows: its mark and its name.
    Named(crate::Icon, String),
}
impl Thing {
    fn high(&self, width: f32) -> f32 {
        match self {
            Thing::Rule => 25.0,
            Thing::Picture { high, most, .. } => (width * high).min(*most).round(),
            Thing::Named(..) => 44.0,
        }
    }
}

/// How some letters of a field are written: which bytes, and what they are.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Mark {
    pub from: usize,
    pub to: usize,
    pub bold: bool,
    pub italic: bool,
    pub link: bool,
    pub strike: bool,
    pub code: bool,
}

pub(crate) struct FieldPart {
    pub shown: String,
    pub marks: Vec<Mark>,
    /// One for each line of the value; none when all are alike.
    pub paras: Vec<Para>,
    /// The value is empty: `shown` is the hint.
    pub empty: bool,
    pub rows: Vec<Row>,
    pub style: Txt,
    pub multi: bool,
    pub lines: bool,
    pub secret: bool,
    pub coming: f32,
}

pub(crate) enum What {
    Box(Dir),
    Text { style: Txt, text: String, rows: Vec<Row> },
    Icon { icon: crate::Icon, color: Ink },
    /// Drawn by who declared it: index in the painters.
    Paint(u32),
    Field(Box<FieldPart>),
}

pub(crate) struct Node {
    pub id: u64,
    pub parent: u32,
    /// The index after its last descendant.
    pub end: u32,
    pub bx: Bx,
    pub what: What,
    pub rect: Rect,
    /// The size its content asks for.
    pub want: (f32, f32),
    /// What its ancestors let through, in the window.
    pub sight: Rect,
    /// The nearest one around it that hides what goes past its rounded corners.
    pub hem: u32,
    pub level: u8,
    pub hand: u32,
    /// Said where nothing was to move: it is at its place.
    pub at_once: bool,
}

pub(crate) const NONE: u32 = u32::MAX;

pub(crate) type Tell<A, M> = Box<dyn Fn(A) -> Option<M>>;

/// What is asked of the window itself.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Frame {
    /// It follows the pointer until the button comes back up.
    Move,
    /// As large as the screen, or as before.
    Zoom,
    Minimise,
    Close,
}

pub(crate) enum Hand<M> {
    /// Its top, so high, is the window's: pressed where nothing else answers, it carries the window.
    Holds(f32),
    /// A button of the window.
    Frame(Frame),
    Click(M),
    Double(M),
    /// Its words can be chosen and copied.
    Reads,
    Right(Tell<(f32, f32), M>),
    Pointer(Tell<Pointer, M>),
    Drag(Tell<Pointer, M>),
    Key(Key, Mods, M),
    Hover(Tell<bool, M>),
    Outside(M, /** The press goes on to what is under. */ bool),
    Text(Tell<String, M>),
    Commit(Tell<String, M>),
    Focus(Tell<bool, M>),
    /// What is chosen in a field, in bytes.
    Chosen(Tell<(usize, usize), M>),
    /// Space held in a field where nothing is written, then let go.
    Held(M, M),
    /// Pressed, it leaves the keyboard where it is.
    Keeps,
    Files(Tell<Vec<std::path::PathBuf>, M>),
    Paste(M),
    Type(Rect, Tell<Typed, M>),
    Tip(String, String),
    Cursor(Cursor),
}

pub(crate) struct Tree<M> {
    pub nodes: Vec<Node>,
    pub hands: Vec<(Hand<M>, u32)>,
}

impl<M> Tree<M> {
    pub fn new() -> Tree<M> {
        Tree { nodes: vec![], hands: vec![] }
    }
    pub fn hands(&self, i: u32) -> impl Iterator<Item = &Hand<M>> {
        let mut at = self.nodes[i as usize].hand;
        std::iter::from_fn(move || {
            let h = self.hands.get(at as usize)?;
            at = h.1;
            Some(&h.0)
        })
    }
    /// The node and its ancestors, inside first.
    pub fn chain(&self, i: u32) -> impl Iterator<Item = u32> {
        std::iter::successors(Some(i).filter(|i| *i != NONE), |i| Some(self.nodes[*i as usize].parent).filter(|p| *p != NONE))
    }
    pub fn find(&self, id: u64) -> Option<u32> {
        self.nodes.iter().position(|n| n.id == id).map(|i| i as u32)
    }
    /// The node the pointer is on: the one drawn last among those that show or listen.
    pub fn hit(&self, x: f32, y: f32) -> u32 {
        let mut best = NONE;
        for (i, n) in self.nodes.iter().enumerate() {
            let counts = n.hand != NONE || n.bx.scroll || !n.bx.bg.is_clear() || n.bx.hover.is_some() || matches!(n.what, What::Field(_));
            if counts && n.rect.holds(x, y) && n.sight.holds(x, y) && (best == NONE || n.level >= self.nodes[best as usize].level) {
                best = i as u32
            }
        }
        best
    }
}

/// Cuts a text in lines no wider than `width`.
pub(crate) fn rows_of(text: &mut Text, s: &str, t: &Txt, width: f32, most: u32) -> Vec<Row> {
    rows_with(text, s, &[], t, width, most)
}
/// The words from a byte to another, each part as it is marked.
fn part_of(text: &mut Text, s: &str, marks: &[Mark], t: &Txt, a: usize, b: usize) -> Rc<Words> {
    let here = marks.iter().filter(|m| (m.bold || m.italic || m.code) && m.from < b && m.to > a);
    let face = |m: &Mark| if m.code { kalka_gfx::Face::Mono } else if m.bold { kalka_gfx::Face::Bold } else { t.font.face };
    let parts: Vec<_> = here.map(|m| (m.from.max(a) - a..m.to.min(b) - a, face(m), m.italic)).collect();
    text.mixed(&s[a..b], t.font, t.spacing, &parts)
}
fn rows_with(text: &mut Text, s: &str, marks: &[Mark], t: &Txt, width: f32, most: u32) -> Vec<Row> {
    let mut out = vec![];
    let mut from = 0;
    let line = |text: &mut Text, a: usize, b: usize| Row::new(a, b, part_of(text, s, marks, t, a, b));
    for part in s.split_inclusive('\n') {
        let end = from + part.trim_end_matches('\n').len();
        let mut a = from;
        from += part.len();
        loop {
            let whole = part_of(text, s, marks, t, a, end);
            if whole.width <= width + 0.5 || a == end {
                out.push(Row::new(a, end, whole));
                break;
            }
            // The last place a line may end before the edge, else before the letter that goes over.
            let mut cut = 0;
            let mut last = 0;
            let (mut earlier, mut before) = (' ', ' ');
            // Never inside what is seen as one letter, as an emoji of several.
            for (i, one) in s[a..end].grapheme_indices(true) {
                let Some(c) = one.chars().next() else { continue };
                // French puts a space before these marks, that stay with their word; `/name` stays whole too.
                let kept = before.is_whitespace() && "?!:;»".contains(c) || before == '/' && earlier.is_whitespace();
                let breaks = i > 0 && !c.is_whitespace() && !kept && (before.is_whitespace() || matches!(before, '-' | '–' | '—' | '/') || c >= '\u{2e80}' && !"、。，．」』）！？：；ー".contains(c));
                if breaks {
                    cut = i
                }
                if whole.x_of(i + one.len()) > width + 0.5 && !c.is_whitespace() {
                    break;
                }
                last = i + one.len();
                (earlier, before) = (before, c)
            }
            let cut = if cut > 0 { cut } else { last.max(s[a..end].graphemes(true).next().map_or(1, str::len)) };
            if a + cut >= end {
                out.push(Row::new(a, end, whole));
                break;
            }
            out.push(line(text, a, a + cut));
            a += cut;
            if out.len() as u32 > most {
                break;
            }
        }
    }
    if s.is_empty() || s.ends_with('\n') {
        out.push(line(text, s.len(), s.len()))
    }
    if out.len() as u32 > most {
        out.truncate(most as usize);
        let l = out.last_mut().expect("at least a line");
        *l = Row::new(l.start, l.end, cut_words(text, s[l.start..].split('\n').next().unwrap_or(""), t, width, true))
    }
    out
}

/// The same number of lines, cut at the least width that keeps it.
fn balanced_rows(text: &mut Text, s: &str, t: &Txt, width: f32) -> Vec<Row> {
    let mut best = rows_of(text, s, t, width, t.lines);
    let (mut low, mut high) = (width / 2.0, width);
    while best.len() > 1 && high - low > 4.0 {
        let mid = (low + high) / 2.0;
        // Counted without a limit: a text that has one could need more.
        if rows_of(text, s, t, mid, u32::MAX).len() <= best.len() {
            best = rows_of(text, s, t, mid, t.lines);
            high = mid
        } else {
            low = mid
        }
    }
    best
}

/// A line cut with an ellipsis where it goes past `width`.
pub(crate) fn cut_words(text: &mut Text, s: &str, t: &Txt, width: f32, always: bool) -> Rc<Words> {
    let whole = text.words(s, t.font, t.spacing);
    if whole.width <= width + 0.5 && !always {
        return whole;
    }
    let dots = text.words("…", t.font, t.spacing).width;
    if t.tail {
        let from = whole.stops.iter().find(|x| whole.width - x.1 <= width - dots).map_or(s.len(), |x| x.0);
        // A name too long for the room is cut where it must be.
        let from = s[from..].find(['/', '\\']).map_or(from, |n| from + n);
        return text.words(&format!("…{}", &s[from..]), t.font, t.spacing);
    }
    let end = whole.stops.iter().rev().find(|x| x.1 <= width - dots).map_or(0, |x| x.0);
    text.words(&format!("{}…", s[..end].trim_end()), t.font, t.spacing)
}

/// Gives every node its rectangle. `scroll` tells how far a box is scrolled, given its id, the height
/// of its content and its own.
pub(crate) fn lay_out(nodes: &mut [Node], text: &mut Text, window: (f32, f32), scroll: &mut dyn FnMut(u64, f32, f32) -> f32) {
    if nodes.is_empty() {
        return;
    }
    // Widths wanted, the innermost first.
    for i in (0..nodes.len()).rev() {
        let mut w = match &nodes[i].what {
            What::Text { style, text: s, .. } => s.split('\n').map(|l| text.words(l, style.font, style.spacing).width).fold(0.0, f32::max).ceil(),
            What::Field(f) => f.rows_width(text),
            What::Icon { .. } | What::Paint(_) => 0.0,
            What::Box(dir) => {
                let (mut sum, mut most, mut n) = (0f32, 0f32, 0);
                let mut kids = Kids::of(nodes, i);
                while let Some(c) = kids.next(nodes) {
                    if nodes[c].bx.float.is_none() {
                        sum += nodes[c].want.0;
                        most = most.max(nodes[c].want.0);
                        n += 1
                    }
                }
                let b = &nodes[i].bx;
                b.pad[0] + b.pad[2] + if *dir == Dir::Row { sum + b.gap * (n as f32 - 1.0).max(0.0) } else { most }
            }
        };
        match nodes[i].bx.w {
            Size::Px(v) => w = v,
            Size::Airy(air) => w += air,
            _ => {}
        }
        nodes[i].want.0 = w.clamp(nodes[i].bx.min_w, nodes[i].bx.max_w.max(nodes[i].bx.min_w))
    }
    // Widths given, the outermost first.
    nodes[0].rect = Rect::new(0.0, 0.0, window.0, window.1);
    for i in 0..nodes.len() {
        let What::Box(dir) = nodes[i].what else { continue };
        let b = nodes[i].bx;
        let inner = (nodes[i].rect.w - b.pad[0] - b.pad[2]).max(0.0);
        let (mut left, mut shares, mut n, mut soft, mut airy) = (inner, 0f32, 0, 0f32, 0f32);
        let mut kids = Kids::of(nodes, i);
        while let Some(c) = kids.next(nodes) {
            let k = &nodes[c];
            if k.bx.float.is_some() {
                continue;
            }
            n += 1;
            match k.bx.w {
                Size::Fill(s) => shares += s,
                Size::Airy(_) => {
                    airy += 1.0;
                    left -= k.want.0
                }
                _ => left -= k.want.0,
            }
            if k.bx.w == Size::Hug && matches!(k.what, What::Text { .. }) {
                soft += k.want.0
            }
        }
        left -= b.gap * (n as f32 - 1.0).max(0.0);
        let over = (-left).max(0.0).min(soft);
        let mut kids = Kids::of(nodes, i);
        while let Some(c) = kids.next(nodes) {
            let k = &nodes[c];
            let (min, max) = (k.bx.min_w, k.bx.max_w.max(k.bx.min_w));
            let w = match (k.bx.float, k.bx.w) {
                (_, Size::Px(v)) => v,
                (Some(f), Size::Fill(_)) if f.is_layer() => window.0,
                (Some(_), Size::Fill(_)) => nodes[i].rect.w,
                (Some(_), Size::Hug | Size::Airy(_)) => k.want.0,
                (None, Size::Fill(s)) if dir == Dir::Row && b.wrap < 0.0 => left.max(0.0) * s / shares.max(1.0),
                (None, Size::Fill(_)) => inner,
                (None, Size::Airy(_)) if dir == Dir::Row && b.wrap < 0.0 => (k.want.0 + (if shares > 0.0 { left.min(0.0) } else { left }) / airy).max(0.0),
                (None, Size::Airy(_)) => k.want.0.min(inner),
                // Words give way first when a row is too narrow.
                (None, Size::Hug) if dir == Dir::Row => {
                    if over > 0.0 && matches!(k.what, What::Text { .. }) { k.want.0 - over * k.want.0 / soft } else { k.want.0 }
                }
                (None, Size::Hug) => k.want.0.min(inner),
            };
            nodes[c].rect.w = w.clamp(min, max)
        }
    }
    // Heights wanted.
    for i in (0..nodes.len()).rev() {
        let width = nodes[i].rect.w;
        let mut h = match &mut nodes[i].what {
            What::Text { style, text: s, rows } => {
                *rows = if style.lines == 1 { vec![Row::new(0, s.len(), cut_words(text, s, style, width, false))] } else if style.balanced { balanced_rows(text, s, style, width) } else { rows_of(text, s, style, width, style.lines) };
                rows.len() as f32 * style.line_height()
            }
            What::Field(f) => {
                f.lay(text, width);
                f.rows.last().map_or(0.0, |r| r.y + r.h)
            }
            What::Icon { .. } | What::Paint(_) => 0.0,
            What::Box(dir) => {
                let dir = *dir;
                let b = nodes[i].bx;
                b.pad[1] + b.pad[3] + if dir == Dir::Row && b.wrap >= 0.0 { wrapped(nodes, i, None) } else { content_height(nodes, i, dir) }
            }
        };
        let b = nodes[i].bx;
        if let Size::Px(v) = b.h {
            h = v
        }
        nodes[i].want.1 = h.max(b.min_h).min(b.max_h)
    }
    // Heights given, and places.
    for i in 0..nodes.len() {
        let What::Box(dir) = nodes[i].what else { continue };
        let b = nodes[i].bx;
        let r = nodes[i].rect;
        let inner = Rect::new(r.x + b.pad[0], r.y + b.pad[1], (r.w - b.pad[0] - b.pad[2]).max(0.0), (r.h - b.pad[1] - b.pad[3]).max(0.0));
        let down = if b.scroll {
            let content = content_height(nodes, i, dir) + b.pad[1] + b.pad[3];
            scroll(nodes[i].id, content, r.h)
        } else {
            0.0
        };
        let (mut left, mut shares, mut n) = (if dir == Dir::Row { inner.w } else { inner.h }, 0f32, 0);
        let mut kids = Kids::of(nodes, i);
        while let Some(c) = kids.next(nodes) {
            let k = &nodes[c];
            if k.bx.float.is_none() {
                n += 1;
                match (dir, k.bx.h) {
                    (Dir::Row, _) => left -= k.rect.w,
                    (_, Size::Fill(s)) if !b.scroll => shares += s,
                    _ => left -= k.want.1,
                }
            }
        }
        left -= b.gap * (n as f32 - 1.0).max(0.0);
        let free = if shares > 0.0 { 0.0 } else { left.max(0.0) };
        let (mut at, step) = match b.justify {
            Align::Start => (0.0, 0.0),
            Align::Center => (free / 2.0, 0.0),
            Align::End => (free, 0.0),
            Align::Between => (0.0, free / (n as f32 - 1.0).max(1.0)),
        };
        if dir == Dir::Row && b.wrap >= 0.0 {
            wrapped(nodes, i, Some((inner.x, inner.y - down)));
        }
        let place = |a: Align, room: f32, size: f32| match a {
            Align::Center => (room - size) / 2.0,
            Align::End => room - size,
            _ => 0.0,
        };
        let mut kids = Kids::of(nodes, i);
        while let Some(c) = kids.next(nodes) {
            let k = &mut nodes[c];
            if let Some(f) = k.bx.float {
                k.rect.h = match k.bx.h {
                    Size::Fill(_) if f.is_layer() => window.1,
                    Size::Fill(_) => r.h,
                    _ => k.want.1.min(if f.is_layer() { window.1 - 16.0 } else { f32::MAX }),
                };
                let (w, h) = (k.rect.w, k.rect.h);
                let whole = k.bx.w == Size::Fill(1.0) && k.bx.h == Size::Fill(1.0);
                let stay = |v: f32, size: f32, room: f32| v.min(room - size - 8.0).max(8.0);
                // The other side when there is more room there.
                let pick = |first: f32, other: f32, size: f32, room: f32| if first + size > room - 8.0 && other >= 8.0 || first < 8.0 { other } else { first };
                (k.rect.x, k.rect.y) = match f {
                    Float::At(x, y) => (r.x + x, r.y + y - down),
                    _ if whole => (0.0, 0.0),
                    Float::Under(g) => (stay(r.x, w, window.0), stay(pick(r.bottom() + g, r.y - g - h, h, window.1), h, window.1)),
                    Float::UnderRight(g) => (stay(r.right() - w, w, window.0), stay(pick(r.bottom() + g, r.y - g - h, h, window.1), h, window.1)),
                    Float::Above(g) => (stay(r.x + (r.w - w) / 2.0, w, window.0), stay(pick(r.y - g - h, r.bottom() + g, h, window.1), h, window.1)),
                    Float::Beside(g) => (stay(pick(r.right() + g, r.x - g - w, w, window.0), w, window.0), stay(r.y, h, window.1)),
                    Float::BesideLeft(g) => (stay(pick(r.x - g - w, r.right() + g, w, window.0), w, window.0), stay(r.y, h, window.1)),
                    Float::Window(x, y) => (stay(x, w, window.0), stay(y, h, window.1)),
                    Float::Middle => ((window.0 - w) / 2.0, (window.1 - h) / 2.0),
                };
                continue;
            }
            match dir {
                Dir::Row if b.wrap >= 0.0 => {}
                Dir::Row => {
                    k.rect.h = if let Size::Fill(_) = k.bx.h { inner.h.min(k.bx.max_h) } else { k.want.1 };
                    k.rect.x = inner.x + at;
                    k.rect.y = inner.y + place(b.align, inner.h, k.rect.h) - down;
                    at += k.rect.w + b.gap + step
                }
                Dir::Col => {
                    k.rect.h = match k.bx.h {
                        Size::Fill(s) if !b.scroll => (left.max(0.0) * s / shares.max(1.0)).min(k.bx.max_h),
                        _ => k.want.1,
                    };
                    k.rect.x = inner.x + place(b.align, inner.w, k.rect.w);
                    k.rect.y = inner.y + at - down;
                    at += k.rect.h + b.gap + step
                }
                Dir::Stack => {
                    k.rect.h = if let Size::Fill(_) = k.bx.h { inner.h.min(k.bx.max_h) } else { k.want.1 };
                    k.rect.x = inner.x + place(b.justify, inner.w, k.rect.w);
                    k.rect.y = inner.y + place(b.align, inner.h, k.rect.h) - down
                }
            }
        }
    }
    // What each one lets through, and over what it is.
    let window = Rect::new(0.0, 0.0, window.0, window.1);
    for i in 0..nodes.len() {
        let (mut sight, mut level, mut hem) = (window, nodes[i].bx.level, NONE);
        if i > 0 {
            let p = &nodes[nodes[i].parent as usize];
            level = level.max(p.level);
            if nodes[i].bx.float.is_some_and(Float::is_layer) {
                level = level.max(p.level + 1)
            } else {
                sight = if p.bx.clip { p.sight.cut(&p.rect) } else { p.sight };
                hem = if p.bx.clip && p.bx.radii.iter().any(|r| *r > 0.0) { nodes[i].parent } else { p.hem }
            }
        }
        if hem != NONE {
            let around = &nodes[hem as usize];
            nodes[i].bx.radii = within(nodes[i].bx.radii, nodes[i].rect, around.bx.radii, around.rect)
        }
        nodes[i].hem = hem;
        nodes[i].sight = sight;
        nodes[i].level = level
    }
}

/// The corners of a box, bent where they would go past the rounded ones of the box around it: what clips is a
/// plain rectangle.
fn within(own: [f32; 4], r: Rect, around: [f32; 4], o: Rect) -> [f32; 4] {
    let (left, top, right, bottom) = (r.x - o.x, r.y - o.y, o.right() - r.right(), o.bottom() - r.bottom());
    let most = r.w.min(r.h) / 2.0;
    let mut all = own;
    for (i, (dx, dy)) in [(left, top), (right, top), (right, bottom), (left, bottom)].into_iter().enumerate() {
        let bend = around[i].min(o.w.min(o.h) / 2.0);
        let (dx, dy) = (dx.max(0.0), dy.max(0.0));
        if dx < bend && dy < bend && (bend - dx).hypot(bend - dy) > bend {
            all[i] = own[i].max(bend - dx.min(dy)).min(most.max(own[i]))
        }
    }
    all
}

/// Walks the nodes right inside one, without holding on to the tree.
struct Kids {
    at: usize,
    end: usize,
}
impl Kids {
    fn of(nodes: &[Node], i: usize) -> Kids {
        Kids { at: i + 1, end: nodes[i].end as usize }
    }
    fn next(&mut self, nodes: &[Node]) -> Option<usize> {
        let at = self.at;
        if at >= self.end {
            return None;
        }
        self.at = nodes[at].end as usize;
        Some(at)
    }
}

fn content_height(nodes: &[Node], i: usize, dir: Dir) -> f32 {
    let (mut sum, mut most, mut n) = (0f32, 0f32, 0);
    let mut kids = Kids::of(nodes, i);
    while let Some(c) = kids.next(nodes) {
        if nodes[c].bx.float.is_none() {
            sum += nodes[c].want.1;
            most = most.max(nodes[c].want.1);
            n += 1
        }
    }
    if dir == Dir::Col { sum + nodes[i].bx.gap * (n as f32 - 1.0).max(0.0) } else { most }
}

/// Lays a row over several lines; gives its height, and places its children when told from where.
fn wrapped(nodes: &mut [Node], i: usize, from: Option<(f32, f32)>) -> f32 {
    let b = nodes[i].bx;
    let room = nodes[i].rect.w - b.pad[0] - b.pad[2];
    let (mut x, mut y, mut tall) = (0f32, 0f32, 0f32);
    let mut kids = Kids::of(nodes, i);
    while let Some(c) = kids.next(nodes) {
        let k = &mut nodes[c];
        if k.bx.float.is_some() {
            continue;
        }
        if x > 0.0 && x + k.rect.w > room + 0.5 {
            y += tall + b.wrap;
            (x, tall) = (0.0, 0.0)
        }
        if let Some(o) = from {
            k.rect = Rect::new(o.0 + x, o.1 + y, k.rect.w, k.want.1)
        }
        x += k.rect.w + b.gap;
        tall = tall.max(k.want.1)
    }
    y + tall
}

impl FieldPart {
    /// Cuts its lines, and gives each its place.
    fn lay(&mut self, text: &mut Text, width: f32) {
        let lh = self.style.line_height();
        if !self.multi {
            self.rows = vec![Row { h: lh, ..Row::new(0, self.shown.len(), text.words(&self.shown, self.style.font, self.style.spacing)) }];
            return;
        }
        let marks: &[Mark] = if self.empty { &[] } else { &self.marks };
        if self.paras.is_empty() {
            self.rows = rows_with(text, &self.shown, marks, &self.style, width - 2.0, u32::MAX);
            self.rows.iter_mut().enumerate().for_each(|(i, r)| (r.y, r.h) = (i as f32 * lh, lh));
            return;
        }
        let (mut out, mut y, mut from) = (vec![], 0.0, 0);
        let all: Vec<&str> = self.shown.split('\n').collect();
        for (i, line) in all.into_iter().enumerate() {
            // Letters being composed may be a line ahead of what the app said.
            let p = &self.paras[i.min(self.paras.len() - 1)];
            y += if i > 0 { p.above } else { 0.0 };
            let room = width - 2.0 - p.indent;
            if let Some(t) = p.thing.as_ref().filter(|_| line == "\u{fffc}") {
                let h = t.high(room);
                out.push(Row { x: p.indent, y, h, para: i, ..Row::new(from, from + line.len(), text.words("", p.look.font, 0.0)) });
                y += h
            } else {
                let lh = p.look.line_height();
                let mut at = from;
                for part in line.split('\u{2028}') {
                    let near: Vec<Mark> = marks.iter().filter(|m| m.from < at + part.len() && m.to > at).map(|m| Mark { from: m.from.max(at) - at, to: m.to.min(at + part.len()) - at, ..*m }).collect();
                    for r in rows_with(text, part, &near, &p.look, room, u32::MAX) {
                        out.push(Row { start: r.start + at, end: r.end + at, x: p.indent, y, h: lh, para: i, ..r });
                        y += lh
                    }
                    at += part.len() + '\u{2028}'.len_utf8()
                }
            }
            from += line.len() + 1
        }
        self.rows = out
    }
    pub fn thing(&self, row: &Row) -> Option<&Thing> {
        self.paras.get(row.para)?.thing.as_ref().filter(|_| &self.shown[row.start..row.end] == "\u{fffc}")
    }
    pub fn look(&self, row: &Row) -> &Txt {
        self.paras.get(row.para).map_or(&self.style, |p| &p.look)
    }
    fn rows_width(&self, text: &mut Text) -> f32 {
        self.shown.split('\n').map(|l| text.words(l, self.style.font, self.style.spacing).width).fold(0.0, f32::max).ceil() + 2.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_fills_a_rounded_box_has_its_corners() {
        let around = Rect::new(10.0, 10.0, 200.0, 100.0);
        let fit = |r: Rect| within([0.0; 4], r, [12.0; 4], around);
        // Inside a border of one point, then only at the bottom right, then away from the corners.
        assert_eq!(fit(Rect::new(11.0, 11.0, 198.0, 98.0)), [11.0; 4]);
        assert_eq!(fit(Rect::new(80.0, 50.0, 130.0, 60.0)), [0.0, 0.0, 12.0, 0.0]);
        assert_eq!(fit(Rect::new(16.0, 16.0, 100.0, 50.0)), [0.0; 4]);
        // One that is rounder stays so, and a thin line is not bent past itself.
        assert_eq!(within([20.0; 4], around, [12.0; 4], around), [20.0; 4]);
        assert_eq!(fit(Rect::new(10.0, 10.0, 200.0, 4.0))[0], 2.0)
    }

    #[test]
    fn a_path_keeps_its_end() {
        let (mut text, t) = (Text::new(), txt(13.0).tail());
        let path = "/Users/ada/Downloads/a-project";
        let of = |text: &mut Text, s: &str| text.words(s, t.font, t.spacing).width;
        let same = |text: &mut Text, room: f32, s: &str| assert_eq!(cut_words(text, path, &t, room, false).width, of(text, s), "{s} in {room}");
        let (whole, two, one) = (of(&mut text, path), of(&mut text, "…/Downloads/a-project"), of(&mut text, "…/a-project"));
        same(&mut text, whole, path);
        same(&mut text, two + 2.0, "…/Downloads/a-project");
        same(&mut text, two - 2.0, "…/a-project");
        // The name alone is too long.
        let least = cut_words(&mut text, path, &t, one - 10.0, false).width;
        assert!(least > 0.0 && least <= one - 10.0, "{least} {one}")
    }

    #[test]
    fn a_line_never_ends_inside_an_emoji() {
        let one = "👩🏽‍🚀";
        let rows = rows_of(&mut Text::new(), &one.repeat(12), &txt(20.0), 90.0, u32::MAX);
        assert!(rows.len() > 2);
        assert!(rows.iter().all(|r| r.start % one.len() == 0 && r.end > r.start))
    }

    #[test]
    fn a_mark_stays_with_its_word_and_a_title_is_even() {
        let mut text = Text::new();
        let t = txt(20.0);
        let mut cut = |s: &str, width: f32, even: bool| -> Vec<String> {
            let rows = if even { balanced_rows(&mut text, s, &t.balanced(), width) } else { rows_of(&mut text, s, &t, width, u32::MAX) };
            rows.iter().map(|r| s[r.start..r.end].trim_end().to_string()).collect()
        };
        // Just too narrow for the last word.
        for (words, last) in [("Comment nous avez-vous connus ?", "connus ?"), ("A skill such as /critique", "/critique")] {
            let narrow = (100..600).rev().map(|w| w as f32).find(|w| cut(words, *w, false).len() == 2).unwrap();
            assert_eq!(cut(words, narrow, false)[1], last);
        }
        assert_eq!(cut("one two three four five six", 205.0, true), ["one two three", "four five six"]);
        assert_eq!(cut("one two", 500.0, true), ["one two"]);
    }
}
