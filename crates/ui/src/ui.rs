// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::Icon;
use crate::host::{COPIED, Core};
use crate::input::{Cursor, Key, Mods, Pointer, Typed};
use crate::theme::Ink;
use crate::tree::{Mark, Para, Bx, Dir, FieldPart, Hand, NONE, Node, Size, Tree, Txt, What, bx};
use kalka_gfx::{Color, Line, Path, Picture, Rect, Scene, Text};
use std::hash::{Hash, Hasher};
use std::path::PathBuf;

/// What draws a node by itself, once it has its place.
pub(crate) type Paint<'a> = Box<dyn FnOnce(&mut Painter, Rect) + 'a>;

/// Where the app says what there is in the window. `'a` is how long it lends its data: a frame.
pub struct Ui<'a, M> {
    pub(crate) tree: Tree<M>,
    pub(crate) paints: Vec<Option<Paint<'a>>>,
    open: Vec<u32>,
    pub(crate) core: Core,
}

/// Something just declared, to say what it does.
pub struct On<'u, 'a, M> {
    ui: &'u mut Ui<'a, M>,
    node: u32,
}

/// What a field looks like and how it is typed in.
pub struct Field {
    pub(crate) hint: String,
    pub(crate) style: Txt,
    pub(crate) multi: bool,
    /// Enter begins a line, for long texts.
    pub(crate) lines: bool,
    pub(crate) secret: bool,
    pub(crate) auto: bool,
    pub(crate) all: bool,
    pub(crate) coming: f32,
    pub(crate) marks: Option<Vec<Mark>>,
    pub(crate) paras: Vec<Para>,
    pub(crate) caret: Option<(u64, usize, usize)>,
    pub(crate) bx: Bx,
}

impl Field {
    pub fn new(style: Txt) -> Field {
        Field { hint: String::new(), style, multi: false, lines: false, secret: false, auto: false, all: false, coming: 0.0, marks: None, paras: vec![], caret: None, bx: bx().fill_w() }
    }
    /// Shown while it is empty.
    pub fn hint(mut self, s: impl Into<String>) -> Field {
        self.hint = s.into();
        self
    }
    /// Several lines: Shift Enter adds one.
    pub fn multi(mut self) -> Field {
        self.multi = true;
        self
    }
    /// A long text: Enter begins a line, and Esc leaves what was typed. In a box that scrolls, the caret
    /// stays in sight.
    pub fn lines(mut self) -> Field {
        (self.multi, self.lines) = (true, true);
        self
    }
    pub fn secret(mut self) -> Field {
        self.secret = true;
        self
    }
    /// Some of its letters are bold, lean or lead somewhere. What the app changes in it can be undone as what is typed.
    pub fn marks(mut self, all: Vec<Mark>) -> Field {
        self.marks = Some(all);
        self
    }
    /// How each of its lines is: titles, lists, pictures. Shift Enter then begins a line of the same paragraph, which
    /// is a `\u{2028}`; a picture or a rule is a line that is one `\u{fffc}`.
    pub fn paras(mut self, all: Vec<Para>) -> Field {
        self.paras = all;
        self
    }
    /// Where the app puts the caret, or what it chooses, in bytes: once for each different first number.
    pub fn caret(mut self, ticket: u64, from: usize, to: usize) -> Field {
        self.caret = Some((ticket, from, to));
        self
    }
    /// Takes the keyboard when it appears.
    pub fn auto(mut self) -> Field {
        self.auto = true;
        self
    }
    /// Everything is chosen when it takes the keyboard.
    pub fn select_all(mut self) -> Field {
        self.all = true;
        self
    }
    /// Words are being written in it by the app: its last letters, so many, go from pale to whole.
    pub fn coming(mut self, letters: f32) -> Field {
        self.coming = letters;
        self
    }
    pub fn at(mut self, b: Bx) -> Field {
        self.bx = b;
        self
    }
}

/// The name of a node: its parent's, and its own.
pub(crate) fn id_in(parent: u64, key: impl Hash) -> u64 {
    struct Mix(u64);
    impl Hasher for Mix {
        fn finish(&self) -> u64 {
            self.0
        }
        fn write(&mut self, bytes: &[u8]) {
            for b in bytes.chunks(8) {
                let mut v = [0; 8];
                v[..b.len()].copy_from_slice(b);
                self.write_u64(u64::from_le_bytes(v))
            }
        }
        fn write_u64(&mut self, v: u64) {
            self.0 = (self.0.rotate_left(5) ^ v).wrapping_mul(0x9e3779b97f4a7c15)
        }
    }
    let mut h = Mix(parent);
    key.hash(&mut h);
    let v = h.finish();
    v ^ v >> 29
}

impl<'a, M> Ui<'a, M> {
    /// In the room of a tree that serves no more.
    pub(crate) fn new(core: Core, mut tree: Tree<M>) -> Ui<'a, M> {
        tree.nodes.clear();
        tree.hands.clear();
        let mut ui = Ui { tree, paints: vec![], open: vec![], core };
        let root = ui.add(1, bx().fill(), What::Box(Dir::Stack));
        ui.open.push(root);
        ui
    }
    pub(crate) fn finish(mut self) -> (Tree<M>, Vec<Option<Paint<'a>>>, Core) {
        self.tree.nodes[0].end = self.tree.nodes.len() as u32;
        (self.tree, self.paints, self.core)
    }

    fn add(&mut self, id: u64, bx: Bx, what: What) -> u32 {
        let i = self.tree.nodes.len() as u32;
        self.tree.nodes.push(Node { id, parent: self.open.last().copied().unwrap_or(NONE), end: i + 1, bx, what, rect: Rect::default(), want: (0.0, 0.0), sight: Rect::default(), hem: NONE, level: 0, hand: NONE, at_once: self.core.at_once });
        i
    }
    /// The name of what is being filled now.
    pub fn id(&self) -> u64 {
        self.tree.nodes[*self.open.last().expect("the root is open") as usize].id
    }
    /// The name a node of this key has here.
    pub fn id_of(&self, key: impl Hash) -> u64 {
        id_in(self.id(), key)
    }
    /// The name a node of this key has in another one.
    pub fn id_under(&self, of: u64, key: impl Hash) -> u64 {
        id_in(of, key)
    }
    /// For what has no key: its place among its siblings.
    fn next_id(&self) -> u64 {
        id_in(self.id(), self.tree.nodes.len() as u32 - self.open.last().expect("the root is open"))
    }

    fn container(&mut self, key: impl Hash, dir: Dir, b: Bx, body: impl FnOnce(&mut Self)) -> On<'_, 'a, M> {
        let id = self.id_of(key);
        let node = self.add(id, b, What::Box(dir));
        self.open.push(node);
        body(self);
        self.open.pop();
        self.tree.nodes[node as usize].end = self.tree.nodes.len() as u32;
        On { ui: self, node }
    }
    /// Its content one after the other, from left to right.
    pub fn row(&mut self, key: impl Hash, b: Bx, body: impl FnOnce(&mut Self)) -> On<'_, 'a, M> {
        self.container(key, Dir::Row, b, body)
    }
    /// From top to bottom.
    pub fn col(&mut self, key: impl Hash, b: Bx, body: impl FnOnce(&mut Self)) -> On<'_, 'a, M> {
        self.container(key, Dir::Col, b, body)
    }
    /// One over the other. `justify` places them left to right, `align` top to bottom.
    pub fn stack(&mut self, key: impl Hash, b: Bx, body: impl FnOnce(&mut Self)) -> On<'_, 'a, M> {
        self.container(key, Dir::Stack, b, body)
    }
    /// A box with nothing in it: a line, a swatch, a gap.
    pub fn rect(&mut self, key: impl Hash, b: Bx) -> On<'_, 'a, M> {
        self.container(key, Dir::Stack, b, |_| {})
    }
    /// Room between two things.
    pub fn space(&mut self, px: f32) {
        let id = self.next_id();
        self.add(id, bx().size(px, px), What::Box(Dir::Stack));
    }
    /// Pushes what follows to the other end.
    pub fn push(&mut self) {
        let id = self.next_id();
        self.add(id, bx().fill(), What::Box(Dir::Stack));
    }

    pub fn text(&mut self, s: impl Into<String>, style: Txt) -> On<'_, 'a, M> {
        let id = self.next_id();
        let b = Bx { w: if style.fill { Size::Fill(1.0) } else { Size::Hug }, ..bx() };
        let node = self.add(id, b, What::Text { style, text: s.into(), rows: vec![] });
        On { ui: self, node }
    }
    pub fn icon(&mut self, icon: Icon, side: f32, color: Ink) -> On<'_, 'a, M> {
        let id = self.next_id();
        // What copies says that it did, on the button itself: a pen draws a tick in its place for a moment.
        if icon == Icon::Copy
            && let Some(ago) = self.core.copied.as_ref().filter(|c| c.1.contains(&self.id())).map(|c| self.core.now - c.0)
            && ago < COPIED
        {
            self.core.wake_in(if ago < 0.3 { 0.0 } else { (COPIED - ago) as f32 });
            let part = if self.core.calm { 1.0 } else { crate::motion::out(ago as f32 / 0.28) };
            self.paints.push(Some(Box::new(move |p, r| p.tick(r.grown(side * 0.16), color, part))));
            let node = self.add(id, bx().size(side, side), What::Paint(self.paints.len() as u32 - 1));
            return On { ui: self, node };
        }
        let node = self.add(id, bx().size(side, side), What::Icon { icon, color });
        On { ui: self, node }
    }
    /// The mark of what folds: it points down once open, and turns on its way.
    pub fn fold_mark(&mut self, open: bool, side: f32, color: Ink) -> On<'_, 'a, M> {
        let id = self.next_id();
        // Each step is a drawing kept in the sheet: eight are enough for so small a mark.
        let step = (self.core.goes(id, if open { 1.0 } else { 0.0 }, TURNS) * 8.0).round() as u64;
        self.paints.push(Some(Box::new(move |p, r| p.text.drawing(p.scene, FOLDS + step, r, color.of(p.light), |side| chevron(step as f32 / 8.0, side)))));
        let node = self.add(id, bx().size(side, side), What::Paint(self.paints.len() as u32 - 1));
        On { ui: self, node }
    }
    /// A node drawn by the app.
    pub fn paint(&mut self, key: impl Hash, b: Bx, f: impl FnOnce(&mut Painter, Rect) + 'a) -> On<'_, 'a, M> {
        let id = self.id_of(key);
        self.paints.push(Some(Box::new(f)));
        let node = self.add(id, b, What::Paint(self.paints.len() as u32 - 1));
        On { ui: self, node }
    }
    pub fn image(&mut self, key: impl Hash, b: Bx, p: Picture, radius: f32) -> On<'_, 'a, M> {
        self.paint(key, b, move |c, r| c.scene.image(r, p, radius, 1.0))
    }

    /// A field to type in. What is typed is kept until it loses the keyboard, even when the app does
    /// not take it: `on_text` tells each change, `on_commit` the end.
    pub fn field(&mut self, key: impl Hash, value: &str, f: Field) -> On<'_, 'a, M> {
        let id = self.id_of(key);
        let held = self.core.focus == id;
        let e = self.core.edit(id, value, &f);
        let mut shown = if held { e.shown() } else { value.to_string() };
        let mut marks = f.marks.unwrap_or_default();
        if held && !e.composing.is_empty() {
            // Letters being composed push what is after them.
            for m in &mut marks {
                m.from += if m.from >= e.caret { e.composing.len() } else { 0 };
                m.to += if m.to >= e.caret { e.composing.len() } else { 0 }
            }
        }
        marks.retain(|m| m.from < m.to && shown.is_char_boundary(m.from) && shown.is_char_boundary(m.to));
        if f.secret {
            shown = "•".repeat(shown.chars().count())
        }
        let empty = shown.is_empty();
        if empty && !(held && self.core.composing()) {
            shown = f.hint
        }
        let part = FieldPart { shown, marks, paras: f.paras, empty, rows: vec![], style: f.style, multi: f.multi, lines: f.lines, secret: f.secret, coming: f.coming };
        let mut b = f.bx;
        b.clip = true;
        let node = self.add(id, b, What::Field(Box::new(part)));
        On { ui: self, node }
    }

    /// Many rows of one height in a box that scrolls: only those in sight are declared. `show` brings a
    /// row in sight, once for each different second number.
    pub fn list(&mut self, key: impl Hash, b: Bx, count: usize, row: f32, show: Option<(usize, u64)>, mut f: impl FnMut(&mut Self, usize)) -> On<'_, 'a, M> {
        let id = self.id_of(&key);
        let s = self.core.scrolls.entry(id).or_default();
        let sight = if s.sight > 0.0 { s.sight } else { self.core.size.1 };
        if let Some((i, ticket)) = show
            && s.ticket != ticket
        {
            // Not laid out yet, how much of it is seen is a guess: it is looked at again.
            if s.sight > 0.0 {
                s.ticket = ticket
            }
            let (top, bottom) = (i as f32 * row, (i + 1) as f32 * row);
            if top < s.at {
                s.at = top
            } else if bottom > s.at + sight {
                s.at = bottom - sight
            }
        }
        let at = s.at.min((count as f32 * row - sight).max(0.0));
        let first = ((at / row) as usize).min(count);
        let last = (((at + sight) / row) as usize + 2).min(count);
        self.col(key, b.scroll(), |ui| {
            ui.rect("before", bx().fill_w().h(first as f32 * row));
            for i in first..last {
                f(ui, i)
            }
            ui.rect("after", bx().fill_w().h((count - last) as f32 * row));
        })
    }

    /// The box that scrolls about to be declared with this key stays at its end as it grows, as long as it
    /// was there. `now` brings it there.
    pub fn stay_at_end(&mut self, key: impl Hash, now: bool) {
        let id = self.id_of(key);
        let s = self.core.scrolls.entry(id).or_default();
        if now || s.at >= s.content - s.sight - 4.0 {
            s.at = f32::MAX
        }
    }
    /// Brings the end of a box that scrolls in sight, once for each different number, by the key it is about
    /// to be declared with here.
    pub fn show_end(&mut self, key: impl Hash, ticket: u64) {
        let id = self.id_of(key);
        let s = self.core.scrolls.entry(id).or_default();
        if s.ticket != ticket {
            // It is brought back to the last place there is once the box is laid out.
            (s.ticket, s.at) = (ticket, f32::MAX)
        }
    }
    /// Brings what is between two heights of a box that scrolls in sight, once for each different number, by the
    /// key it is about to be declared with here.
    pub fn show_part(&mut self, key: impl Hash, top: f32, bottom: f32, ticket: u64) {
        let id = self.id_of(key);
        let s = self.core.scrolls.entry(id).or_default();
        if s.ticket == ticket {
            return;
        }
        if s.sight > 0.0 {
            s.ticket = ticket;
            s.at = s.at.min(top).max(bottom - s.sight).max(0.0)
        } else {
            // Not laid out yet, how much of it is seen is not known: it is looked at again.
            self.again_in(0.0)
        }
    }
    /// How far a box that scrolls was scrolled, by the key it is about to be declared with here.
    pub fn scrolled(&self, key: impl Hash) -> f32 {
        self.core.scrolls.get(&self.id_of(key)).map_or(0.0, |s| s.at)
    }

    /// The pointer is on what is being filled now, or on something in it.
    pub fn hot(&self) -> bool {
        self.core.hover.contains(&self.id())
    }
    /// The words chosen on a page that is read; empty when there are none.
    pub fn chosen_words(&self) -> &str {
        &self.core.lit.words
    }
    /// What is being filled now is pressed.
    pub fn held(&self) -> bool {
        self.core.pressed.contains(&self.id())
    }
    /// How far a hand that holds the part `key` of what is being filled now is felt: from 0 to 1, and back once it lets go.
    pub fn grip(&mut self, key: impl Hash) -> f32 {
        let id = self.id_of(key);
        let held = self.core.pressed.contains(&id);
        self.ease((id, "grip"), if held { 1.0 } else { 0.0 }, 0.14)
    }
    /// The keyboard goes to something in what is being filled now.
    pub fn focused(&self) -> bool {
        self.core.focus_chain.contains(&self.id())
    }
    pub fn is_light(&self) -> bool {
        self.core.light
    }
    /// The room the system's own buttons take in the first corner of the window, and ours in the other.
    pub fn frame_buttons(&self) -> (f32, f32) {
        self.core.frame
    }
    /// The window, in points.
    pub fn window(&self) -> (f32, f32) {
        self.core.size
    }
    /// Physical pixels in a point.
    pub fn scale(&self) -> f32 {
        self.core.scale
    }
    /// Where the pointer is in the window.
    pub fn pointer(&self) -> (f32, f32) {
        self.core.at
    }
    pub fn mods(&self) -> Mods {
        self.core.mods
    }
    /// Files are held over the window: where they can be let go may say so.
    pub fn files_over(&self) -> bool {
        self.core.over
    }
    /// Where a node was in the last frame.
    pub fn was_at(&self, id: u64) -> Option<Rect> {
        self.core.places.get(&id).copied()
    }
    /// Asks to know where a node is, for `was_at` in the next frame.
    pub fn watch(&mut self, id: u64) {
        self.core.watched.push(id)
    }
    /// How wide words are.
    pub fn width(&mut self, s: &str, t: Txt) -> f32 {
        self.core.text.words(s, t.font, t.spacing).width
    }
    /// Nothing moves by itself in this frame: what eases is at its end at once.
    pub fn calm(&mut self) {
        self.core.calm = true
    }
    /// Whether nothing moves by itself.
    pub fn is_calm(&self) -> bool {
        self.core.calm
    }
    /// The same for what is declared until it is told otherwise: a panel that turns to something else has
    /// nothing to show on its way. Gives what was said before.
    pub fn at_once(&mut self, yes: bool) -> bool {
        std::mem::replace(&mut self.core.at_once, yes)
    }
    /// Declares what is about `key`: all of it is at its place when it comes in sight or turns to another key,
    /// and what is added to it later is seen coming.
    pub fn about<R>(&mut self, key: impl Hash, body: impl FnOnce(&mut Self) -> R) -> R {
        let id = self.id_of(("about", key));
        let first = self.core.since(id) == 0.0;
        let was = self.at_once(first);
        self.at_once(first || was);
        let r = body(self);
        self.at_once(was);
        r
    }
    /// A number that goes to `target` in about `seconds`, a frame at a time.
    pub fn ease(&mut self, key: impl Hash, target: f32, seconds: f32) -> f32 {
        let id = self.id_of(key);
        self.core.goes(id, target, seconds)
    }
    /// Where that number was last told to go: for what leaves from the place it had.
    pub fn went(&mut self, key: impl Hash) -> Option<f32> {
        let id = self.id_of(key);
        self.core.went(id)
    }
    /// Seconds since something of this key was first declared here; `None` when nothing is to move.
    pub fn since(&mut self, key: impl Hash) -> Option<f32> {
        let id = self.id_of(key);
        if self.core.calm { None } else { Some(self.core.since(id)) }
    }
    /// Goes from 0 to 1 in about `seconds` from the first frame that asks for this key: the way in of what
    /// just appeared.
    pub fn comes(&mut self, key: impl Hash, seconds: f32) -> f32 {
        let id = self.id_of(key);
        self.core.comes(id, if self.core.calm { 0.0 } else { seconds })
    }
    /// Asks for another frame in so many seconds, for what changes by itself.
    pub fn again_in(&mut self, seconds: f32) {
        self.core.wake_in(seconds)
    }
    /// Seconds since the app started.
    pub fn time(&self) -> f64 {
        self.core.now
    }
}

impl<M> On<'_, '_, M> {
    fn hand(self, h: Hand<M>) -> Self {
        let t = &mut self.ui.tree;
        let n = &mut t.nodes[self.node as usize];
        t.hands.push((h, n.hand));
        n.hand = t.hands.len() as u32 - 1;
        self
    }
    pub fn id(&self) -> u64 {
        self.ui.tree.nodes[self.node as usize].id
    }
    pub fn on_click(self, m: M) -> Self {
        self.hand(Hand::Click(m))
    }
    pub fn on_double(self, m: M) -> Self {
        self.hand(Hand::Double(m))
    }
    /// On the press rather than when the button comes back up, as menus do.
    pub fn on_press(self, f: impl Fn(Pointer) -> M + 'static) -> Self {
        self.on_pointer(move |p| (p.act == crate::Act::Down && p.button == crate::Button::Left).then(|| f(p)))
    }
    /// The other button, where it was pressed in the window.
    pub fn on_right(self, f: impl Fn((f32, f32)) -> M + 'static) -> Self {
        self.hand(Hand::Right(Box::new(move |p| Some(f(p)))))
    }
    /// Everything the pointer does here; once pressed, everywhere until the button comes back up.
    pub fn on_pointer(self, f: impl Fn(Pointer) -> Option<M> + 'static) -> Self {
        self.hand(Hand::Pointer(Box::new(f)))
    }
    /// The left button held and moved more than a few points, then let go.
    pub fn on_drag(self, f: impl Fn(Pointer) -> Option<M> + 'static) -> Self {
        self.hand(Hand::Drag(Box::new(f)))
    }
    /// A key, while the keyboard goes to this or to something in it, or to nothing at all.
    pub fn on_key(self, key: Key, mods: Mods, m: M) -> Self {
        self.hand(Hand::Key(key, mods, m))
    }
    /// Space held for a moment in a field where nothing is written says `start`, and `stop` once it is let go, though
    /// the field be gone by then. Pressed quickly, it is a space.
    pub fn on_held(self, start: M, stop: M) -> Self {
        self.hand(Hand::Held(start, stop))
    }
    pub fn on_hover(self, f: impl Fn(bool) -> M + 'static) -> Self {
        self.hand(Hand::Hover(Box::new(move |b| Some(f(b)))))
    }
    /// A press anywhere else. It does nothing else, as closing a menu.
    pub fn on_outside(self, m: M) -> Self {
        self.hand(Hand::Outside(m, false))
    }
    /// A press anywhere else, which also does what it was for.
    pub fn on_leave(self, m: M) -> Self {
        self.hand(Hand::Outside(m, true))
    }
    /// Each change of a field.
    pub fn on_text(self, f: impl Fn(String) -> M + 'static) -> Self {
        self.hand(Hand::Text(Box::new(move |s| Some(f(s)))))
    }
    /// Enter, or the keyboard going elsewhere after a change.
    pub fn on_commit(self, f: impl Fn(String) -> M + 'static) -> Self {
        self.hand(Hand::Commit(Box::new(move |s| Some(f(s)))))
    }
    /// The keyboard comes to a field, or leaves it.
    pub fn on_focus(self, f: impl Fn(bool) -> M + 'static) -> Self {
        self.hand(Hand::Focus(Box::new(move |b| Some(f(b)))))
    }
    /// What is chosen in the field each time it changes, or where its caret is: both in bytes.
    pub fn on_chosen(self, f: impl Fn(usize, usize) -> M + 'static) -> Self {
        self.hand(Hand::Chosen(Box::new(move |(a, b)| Some(f(a, b)))))
    }
    /// A press here leaves the keyboard to the field that has it, with what is chosen in it.
    pub fn keeps_keyboard(self) -> Self {
        self.hand(Hand::Keeps)
    }
    /// The keyboard, while no field has it: for words the app draws itself, their caret at a place of the
    /// window. A key it does not answer goes on.
    pub fn on_type(self, caret: Rect, f: impl Fn(Typed) -> Option<M> + 'static) -> Self {
        self.hand(Hand::Type(caret, Box::new(f)))
    }
    /// The words in it can be chosen with the pointer, from one text to another, and copied. Not those of its
    /// buttons, which stay buttons.
    pub fn reads(self) -> Self {
        self.hand(Hand::Reads)
    }
    /// Files let go here.
    pub fn on_files(self, f: impl Fn(Vec<PathBuf>) -> M + 'static) -> Self {
        self.hand(Hand::Files(Box::new(move |b| Some(f(b)))))
    }
    /// What is pasted in this field is no words: the message then asks for the files or the picture.
    pub fn on_paste(self, m: M) -> Self {
        self.hand(Hand::Paste(m))
    }
    /// Shown after the pointer stays on it a while, with its shortcut.
    pub fn tip(self, words: impl Into<String>, keys: impl Into<String>) -> Self {
        self.hand(Hand::Tip(words.into(), keys.into()))
    }
    /// The first `high` points of it are the window's bar: a press where nothing else answers carries the
    /// window, and two make it as large as the screen.
    pub fn holds_window(self, high: f32) -> Self {
        self.hand(Hand::Holds(high))
    }
    /// A button that asks something of the window itself.
    pub fn asks_window(self, what: crate::Frame) -> Self {
        self.hand(Hand::Frame(what))
    }
    pub fn cursor(self, c: Cursor) -> Self {
        self.hand(Hand::Cursor(c))
    }
}

/// What draws in the window, in points.
pub struct Painter<'p> {
    pub scene: &'p mut Scene,
    pub text: &'p mut Text,
    pub light: bool,
}

impl Painter<'_> {
    pub fn fill(&mut self, r: Rect, c: Ink) {
        self.scene.fill(r, c.of(self.light))
    }
    pub fn round(&mut self, r: Rect, radius: f32, c: Ink) {
        self.scene.rounded(r, [radius; 4], c.of(self.light), 0.0, Color::CLEAR)
    }
    pub fn line(&mut self, a: (f32, f32), b: (f32, f32), width: f32, c: Ink) {
        self.scene.line(a, b, Line { width, color: c.of(self.light), dash: (0.0, 0.0) })
    }
    pub fn outline(&mut self, r: Rect, width: f32, c: Ink) {
        self.scene.outline(r, Line { width, color: c.of(self.light), dash: (0.0, 0.0) })
    }
    /// A line of words whose box starts at `(x, y)`.
    pub fn words(&mut self, s: &str, t: Txt, x: f32, y: f32) -> f32 {
        let w = self.text.words(s, t.font, t.spacing);
        let base = y + (t.line_height() - w.up - w.down) / 2.0 + w.up;
        self.text.draw(self.scene, &w, x, base, t.color.of(self.light));
        w.width
    }
    /// The same, cut with an ellipsis when it is wider than `most`.
    pub fn words_in(&mut self, s: &str, t: Txt, x: f32, y: f32, most: f32) -> f32 {
        let w = crate::tree::cut_words(self.text, s, &t, most, false);
        let base = y + (t.line_height() - w.up - w.down) / 2.0 + w.up;
        self.text.draw(self.scene, &w, x, base, t.color.of(self.light));
        w.width
    }
    /// Words that read upwards, their line `x` to the right and starting at the bottom, `y`.
    pub fn words_up(&mut self, s: &str, t: Txt, x: f32, y: f32) -> f32 {
        let w = self.text.words(s, t.font, t.spacing);
        let base = x + (t.line_height() - w.up - w.down) / 2.0 + w.up;
        self.text.draw_up(self.scene, &w, base, y, t.color.of(self.light));
        w.width
    }
    pub fn width(&mut self, s: &str, t: Txt) -> f32 {
        self.text.words(s, t.font, t.spacing).width
    }
    pub fn icon(&mut self, icon: Icon, r: Rect, c: Ink) {
        self.text.drawing(self.scene, icon as u64, r, c.of(self.light), |side| icon_path(icon, side))
    }
}

/// Above the numbers of the icons, of the app's drawings and of the marks, which are kept in the same place.
const FOLDS: u64 = 6 << 32;
const TURNS: f32 = 0.2;

/// The mark that points right, turned towards down by a part of a quarter.
fn chevron(turned: f32, side: f32) -> Path {
    let k = side / 240.0;
    let (sin, cos) = (turned * std::f32::consts::FRAC_PI_2).sin_cos();
    let at = |x: f32, y: f32| ((120.0 + x * cos - y * sin) * k, (120.0 + x * sin + y * cos) * k);
    let mut all = Path::default();
    for l in Icon::Chevron.lines().split(';') {
        let n: Vec<f32> = l.split(' ').filter_map(|v| v.parse().ok()).collect();
        let points: Vec<(f32, f32)> = n.chunks_exact(2).map(|p| at(p[0] - 120.0, p[1] - 120.0)).collect();
        all.add(Path::stroke(&points, (15.0 * k).max(1.0)))
    }
    all
}

/// A filled drawing: outlines of points on a grid of `grid`, `x y x y;x y x y`, a hole turning the other
/// way than what it is in.
pub fn filled(outlines: &str, grid: f32, side: f32) -> Path {
    let k = side / grid;
    let mut p = Path::default();
    for l in outlines.split(';') {
        let n: Vec<f32> = l.split(' ').filter_map(|v| v.parse().ok()).collect();
        for (i, at) in n.chunks_exact(2).enumerate() {
            if i == 0 { p.move_to(at[0] * k, at[1] * k) } else { p.line_to(at[0] * k, at[1] * k) }
        }
        p.close()
    }
    p
}

fn icon_path(icon: Icon, side: f32) -> Path {
    // A creature is made of pixels, not of lines.
    if icon == Icon::Agent {
        return filled(icon.lines(), 240.0, side);
    }
    let k = side / 240.0;
    let mut all = Path::default();
    for l in icon.lines().split(';') {
        let n: Vec<f32> = l.split(' ').filter_map(|v| v.parse().ok()).collect();
        let points: Vec<(f32, f32)> = n.chunks_exact(2).map(|p| (p[0] * k, p[1] * k)).collect();
        all.add(Path::stroke(&points, (15.0 * k).max(1.0)))
    }
    all
}
