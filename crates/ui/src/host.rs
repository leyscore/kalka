// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Keeps the interface from one frame to the next: where the pointer is, what has the keyboard, how
//! far boxes are scrolled. It knows nothing of the window, so that tests drive it by hand.
mod reading;

use crate::field::{Did, Edit};
use crate::menus::{self, Menus};
use crate::input::{Act, Button, Cursor, Event, Key, Mods, Pointer, Typed};
use crate::motion::{Enter, Motion};
use crate::theme;
use crate::tree::{Align, FieldPart, Hand, Lead, NONE, Node, Tell, Thing, Tree, Txt, What, cut_words, lay_out, txt};
use crate::ui::{Field, Paint, Painter, Ui, id_in};
use kalka_gfx::{Color, Gpu, Mark, Rect, Scene, Soft, Text};
use foldhash::{HashMap, HashMapExt};
use kalka_here::Instant;
use std::time::Duration;

/// An app: what it holds, what it shows, and what each message does.
pub trait App: Sized {
    type Msg: Clone + 'static;
    fn view<'a>(&'a self, ui: &mut Ui<'a, Self::Msg>);
    fn update(&mut self, msg: Self::Msg, cx: &mut Cx);
    /// A key nothing in the interface took: the app's shortcuts.
    fn key(&mut self, _key: Key, _mods: Mods, _repeat: bool, _cx: &mut Cx) {}
    fn key_up(&mut self, _key: Key, _cx: &mut Cx) {}
    /// Before each frame, with the graphics card at hand: pictures to give it or take back. `true` when
    /// there is more to do, for another frame to follow.
    fn before_frame(&mut self, _gpu: &mut Gpu, _cx: &mut Cx) -> bool {
        false
    }
    /// Another thread asked for attention, with [`Wake`](crate::Wake).
    fn woken(&mut self, _cx: &mut Cx) {}
    /// The system hands these to the app: the paths of documents, or addresses that begin with a word of its own.
    fn asked(&mut self, _what: Vec<String>, _cx: &mut Cx) {}
    /// The window is being closed. `false` keeps it open.
    fn closing(&mut self, _cx: &mut Cx) -> bool {
        true
    }
    fn title(&self) -> String {
        "Kalka".into()
    }
    /// The app shows several windows, the first one 0: what comes next is about this one.
    fn turn_to(&mut self, _window: u32) {}
    /// The person has this window before them now.
    fn fronted(&mut self, _window: u32) {}
    /// A window is carried, over this place of another one when there is one; `done` once it is let go. `true` when
    /// the other one takes what it shows: it is out of sight then.
    fn carried(&mut self, _window: u32, _on: Option<(u32, (f32, f32))>, _done: bool, _cx: &mut Cx) -> bool {
        false
    }
    /// This window is no more. Another one was turned to.
    fn gone(&mut self, _window: u32) {}
    /// The light theme.
    fn is_light(&self, _system_light: bool) -> bool {
        false
    }
}

/// Words copied and pasted. The window's is the computer's.
pub trait Clipboard {
    fn read(&mut self) -> Option<String>;
    fn write(&mut self, s: &str);
    /// Files copied elsewhere.
    fn files(&mut self) -> Vec<std::path::PathBuf> {
        vec![]
    }
    /// The page another app copied, where it copied one.
    fn html(&mut self) -> Option<String> {
        None
    }
    /// A picture, four bytes a pixel after its width and its height.
    fn picture(&mut self) -> Option<(u32, u32, Vec<u8>)> {
        None
    }
}

#[derive(Default)]
struct Kept(String);
impl Clipboard for Kept {
    fn read(&mut self) -> Option<String> {
        Some(self.0.clone())
    }
    fn write(&mut self, s: &str) {
        self.0 = s.into()
    }
}

/// What the app may ask of the window while it takes a message.
pub struct Cx<'c> {
    core: &'c mut Core,
}

impl Cx<'_> {
    pub fn copy(&mut self, s: &str) {
        self.core.copied = Some((self.core.now, self.core.hover.clone()));
        self.core.clipboard.write(s)
    }
    pub fn paste(&mut self) -> Option<String> {
        self.core.clipboard.read()
    }
    pub fn pasted_files(&mut self) -> Vec<std::path::PathBuf> {
        self.core.clipboard.files()
    }
    pub fn pasted_html(&mut self) -> Option<String> {
        self.core.clipboard.html()
    }
    pub fn pasted_picture(&mut self) -> Option<(u32, u32, Vec<u8>)> {
        self.core.clipboard.picture()
    }
    /// The words chosen on a page that is read; empty when there are none.
    pub fn chosen_words(&self) -> &str {
        &self.core.lit.words
    }
    /// Takes the keyboard from the field that has it.
    pub fn blur(&mut self) {
        self.core.want_focus = Some(0)
    }
    pub fn focus(&mut self, id: u64) {
        self.core.want_focus = Some(id)
    }
    pub fn again_in(&mut self, seconds: f32) {
        self.core.wake_in(seconds)
    }
    pub fn mods(&self) -> Mods {
        self.core.mods
    }
    /// Where the pointer is in the window.
    pub fn pointer(&self) -> (f32, f32) {
        self.core.at
    }
    /// The pointer went there, and nothing in the window is told.
    pub(crate) fn put_pointer(&mut self, at: (f32, f32)) {
        self.core.at = at
    }
    pub fn window(&self) -> (f32, f32) {
        self.core.size
    }
    /// Seconds since the app started.
    pub fn time(&self) -> f64 {
        self.core.now
    }
    /// Nothing is to move: what is looked at is at its end.
    pub fn is_calm(&self) -> bool {
        self.core.at_rest
    }
    pub fn scale(&self) -> f32 {
        self.core.scale
    }
    /// How long the person has not touched the window.
    pub fn hands_off(&self) -> Duration {
        self.core.touched.map_or(Duration::MAX, |t| t.elapsed())
    }
    /// Something came for the person: when another app is in front, the icon of this one says so.
    pub fn call(&mut self) {
        self.core.calls = true
    }
    /// The window comes before those of the other apps, as far as the system lets it.
    pub fn front(&mut self) {
        self.core.front = true
    }
    /// Closes the app once this message is done.
    pub fn quit(&mut self) {
        self.core.quit = true
    }
    /// The app has several windows: they do this once this message is done.
    pub fn ask_window(&mut self, a: Asks) {
        self.core.windows.push(a)
    }
}

/// Where a new window comes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Opens {
    /// A little lower than this one.
    Beside,
    /// Under the pointer, which carries it, held at this place of it.
    Carried((f32, f32)),
}
/// What the app asks of its windows, known by their numbers.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Asks {
    /// One more, as large as the one that asks.
    Open(u32, Opens),
    /// It follows the pointer until its button is let go, held at this place of it.
    Carry(u32, (f32, f32)),
    /// The app closes with the last one.
    Close(u32),
    Front(u32),
}

#[derive(Default)]
pub(crate) struct Scroll {
    pub at: f32,
    pub sight: f32,
    pub content: f32,
    pub ticket: u64,
    seen: u64,
    /// Where the notches of a wheel bring it, and where it was left on its way there.
    pub to: Option<(f32, f32)>,
}

struct Ease {
    from: f32,
    to: f32,
    start: f64,
    seen: u64,
}

/// What stays between two frames.
pub(crate) struct Core {
    pub text: Text,
    pub size: (f32, f32),
    pub scale: f32,
    pub light: bool,
    pub mods: Mods,
    pub now: f64,
    pub hover: Vec<u64>,
    pub pressed: Vec<u64>,
    pub focus: u64,
    /// What was last said to be chosen, and in which field.
    chosen: (u64, usize, usize),
    /// What is chosen among words that are only read, and what that makes of the texts of this frame.
    pub reading: Option<reading::Reading>,
    pub lit: reading::Lit,
    /// Something was typed since the last frame: the caret must be in sight.
    follow: bool,
    pub focus_chain: Vec<u64>,
    pub scrolls: HashMap<u64, Scroll>,
    edits: HashMap<u64, (Edit, u64)>,
    eases: HashMap<u64, Ease>,
    motion: Motion,
    /// Nothing moves in any frame: what is looked at is at its end.
    pub at_rest: bool,
    /// Files are held over the window.
    pub over: bool,
    pub places: HashMap<u64, Rect>,
    pub watched: Vec<u64>,
    pub menus: Menus,
    /// This frame moves nothing by itself.
    pub calm: bool,
    /// Nor does what is being declared.
    pub at_once: bool,
    /// When the next frame is due although nothing happens.
    wake: Option<f64>,
    want_focus: Option<u64>,
    pub clipboard: Box<dyn Clipboard>,
    pub quit: bool,
    pub front: bool,
    calls: bool,
    /// What was asked of the window since it last looked.
    pub asked: Vec<crate::Frame>,
    pub windows: Vec<Asks>,
    /// The room its buttons take in its two upper corners.
    pub frame: (f32, f32),
    pub at: (f32, f32),
    /// The last event of a hand, on the computer's clock: what works between two frames looks at it.
    touched: Option<Instant>,
    turn: u64,
    /// Since when the pointer has been still, for what is shown after a while. Never, once the person pressed or
    /// typed: a hand that left the mouse where it was asks for nothing.
    still: f64,
    /// Since when the caret has not moved: it does not blink while typing.
    caret_at: f64,
    /// When something was last copied, and what the pointer was on: the button that did it says so.
    pub copied: Option<(f64, Vec<u64>)>,
    /// The last frame in the other theme, and since when it is left.
    turned: Option<(f64, kalka_gfx::Kept)>,
    /// The theme of the last frame, once there is one.
    was_light: Option<bool>,
    /// The words shown beside what the pointer is on.
    tip: Tip,
}

/// Once one has shown, the next ones do not make the person wait again.
#[derive(Default)]
struct Tip {
    /// What it is about, and since when it shows.
    of: Option<(u64, f64)>,
    /// When it was last in sight.
    last: f64,
    /// As it was drawn, for it to fade.
    drawn: Option<(kalka_gfx::Kept, Rect)>,
}
/// From light to dark, and back.
const TURNS: f32 = 0.32;
/// How long the next tip comes at once.
const WARM: f64 = 0.35;
const TIP_GOES: f64 = 0.1;

/// How long the button that copied shows a tick.
pub(crate) const COPIED: f64 = 1.4;

impl Core {
    fn new() -> Core {
        Core {
            text: Text::new(),
            size: (0.0, 0.0),
            scale: 1.0,
            light: false,
            mods: Mods::NONE,
            now: 0.0,
            hover: vec![],
            pressed: vec![],
            focus: 0,
            chosen: (0, 0, 0),
            reading: None,
            lit: reading::Lit::default(),
            follow: false,
            focus_chain: vec![],
            scrolls: HashMap::new(),
            edits: HashMap::new(),
            eases: HashMap::new(),
            motion: Motion::default(),
            at_rest: false,
            over: false,
            places: HashMap::new(),
            watched: vec![],
            menus: Menus::default(),
            calm: false,
            at_once: false,
            wake: None,
            want_focus: None,
            clipboard: Box::new(Kept::default()),
            quit: false,
            front: false,
            calls: false,
            asked: vec![],
            windows: vec![],
            frame: (0.0, 0.0),
            at: (-1.0, -1.0),
            touched: None,
            turn: 0,
            still: 0.0,
            caret_at: 0.0,
            copied: None,
            turned: None,
            was_light: None,
            tip: Tip::default(),
        }
    }
    pub fn wake_in(&mut self, seconds: f32) {
        let t = self.now + seconds as f64;
        self.wake = Some(self.wake.map_or(t, |w| w.min(t)))
    }
    pub fn edit(&mut self, id: u64, value: &str, f: &Field) -> &Edit {
        let turn = self.turn;
        let new = !self.edits.contains_key(&id);
        let e = self.edits.entry(id).or_insert_with(|| (Edit::new(value, f), turn));
        let went = e.0.told(value) | e.0.placed(f.caret);
        (e.0.all, e.0.paras) = (f.all, !f.paras.is_empty());
        e.1 = turn;
        if new && f.auto {
            self.want_focus = Some(id)
        }
        // Words that the app adds at the caret are in sight, like those that are typed, and it does not blink.
        if went && self.focus == id {
            (self.follow, self.caret_at) = (true, self.now)
        }
        &self.edits[&id].0
    }
    /// What is typed in a field that nobody else keeps.
    pub fn typed(&self, id: u64) -> String {
        self.edits.get(&id).map_or(String::new(), |e| e.0.text.clone())
    }
    pub fn composing(&self) -> bool {
        self.edits.get(&self.focus).is_some_and(|e| !e.0.composing.is_empty())
    }
    pub fn comes(&mut self, id: u64, seconds: f32) -> f32 {
        self.eases.entry(id).or_insert(Ease { from: 0.0, to: 1.0, start: self.now, seen: self.turn });
        self.ease(id, 1.0, seconds)
    }
    /// How long ago this was first asked.
    pub fn since(&mut self, id: u64) -> f32 {
        self.ease(id, 0.0, 0.0);
        self.eases.get(&id).map_or(0.0, |e| (self.now - e.start) as f32)
    }
    /// Where it goes, or went last, if it was asked for in the frame before.
    pub fn went(&mut self, id: u64) -> Option<f32> {
        let turn = self.turn;
        self.eases.get_mut(&id).map(|e| {
            e.seen = turn;
            e.to
        })
    }
    /// The same, at once when nothing is to move.
    pub fn goes(&mut self, id: u64, target: f32, seconds: f32) -> f32 {
        if self.at_once {
            self.eases.insert(id, Ease { from: target, to: target, start: self.now, seen: self.turn });
            return target;
        }
        let calm = self.calm;
        self.ease(id, target, if calm { 0.0 } else { seconds })
    }
    pub fn ease(&mut self, id: u64, target: f32, seconds: f32) -> f32 {
        let (now, turn) = (self.now, self.turn);
        let e = self.eases.entry(id).or_insert(Ease { from: target, to: target, start: now, seen: turn });
        let at = |e: &Ease| {
            let t = ((now - e.start) as f32 / seconds.max(1e-3)).clamp(0.0, 1.0);
            // Exactly there at the end: what is a hair off its place would be drawn as if it still moved.
            (if t < 1.0 { e.from + (e.to - e.from) * (1.0 - (1.0 - t).powi(3)) } else { e.to }, t)
        };
        e.seen = turn;
        if e.to != target {
            (e.from, e.to, e.start) = (at(e).0, target, now)
        }
        let (v, t) = at(e);
        if t < 1.0 && e.from != e.to {
            self.wake_in(0.0)
        }
        v
    }
}

/// The interface of an app that is running.
pub struct Host<M> {
    pub(crate) core: Core,
    tree: Tree<M>,
    /// The one of the frame before, whose room the next one takes.
    spare: Tree<M>,
    scene: Scene,
    /// The node pressed, where, with which button and how many times in a row.
    press: Option<Press>,
    last_click: (f64, f32, f32, u8),
    /// A scroll bar being dragged: the box, and where in the thumb.
    bar: Option<(u64, f32)>,
    /// When a drag near an edge last scrolled.
    crept: f64,
    /// When the last frame was.
    framed: f64,
    /// Space went down in a field that listens for it: since when, what to say next, and what to say in the end.
    held: Option<(f64, Option<M>, M)>,
}
/// How long Space is down before it is no letter.
const HELD: f64 = 0.35;

#[derive(Clone, Copy)]
struct Press {
    id: u64,
    button: Button,
    x: f32,
    y: f32,
    clicks: u8,
    dragging: bool,
    /// Choosing words in a field.
    field: bool,
    /// Choosing words that are only read.
    reads: bool,
}

impl<M: Clone + 'static> Host<M> {
    pub fn new() -> Host<M> {
        Host { core: Core::new(), tree: Tree::new(), spare: Tree::new(), scene: Scene::new(1.0), press: None, last_click: (0.0, 0.0, 0.0, 0), bar: None, crept: 0.0, framed: 0.0, held: None }
    }
    pub fn set_clipboard(&mut self, c: Box<dyn Clipboard>) {
        self.core.clipboard = c
    }
    /// Time goes on, for what the app asks before a frame.
    pub fn at(&mut self, now: f64) {
        self.core.now = now;
        self.core.wake = None
    }
    pub fn cx(&mut self) -> Cx<'_> {
        Cx { core: &mut self.core }
    }
    /// What was asked of the window since the last time.
    pub fn asked(&mut self) -> Vec<crate::Frame> {
        std::mem::take(&mut self.core.asked)
    }
    pub fn windows_asked(&mut self) -> Vec<Asks> {
        std::mem::take(&mut self.core.windows)
    }
    /// The letters that are drawn and what was copied are the app's, not a window's: they go from one to the other.
    pub fn hand_to(&mut self, other: &mut Host<M>) {
        std::mem::swap(&mut self.core.text, &mut other.core.text);
        std::mem::swap(&mut self.core.clipboard, &mut other.core.clipboard)
    }
    /// A button was let go elsewhere: nothing is pressed any more.
    pub fn let_go(&mut self) {
        self.press = None;
        self.core.pressed.clear()
    }
    /// The room the window's buttons take in its two upper corners.
    pub fn set_frame_buttons(&mut self, first: f32, last: f32) {
        self.core.frame = (first, last)
    }
    /// The app asked to come in front.
    pub fn take_front(&mut self) -> bool {
        std::mem::take(&mut self.core.front)
    }
    /// The app called for the person since the last time.
    pub fn take_call(&mut self) -> bool {
        std::mem::take(&mut self.core.calls)
    }
    /// The app asked to close.
    pub fn quit(&self) -> bool {
        self.core.quit
    }
    /// When the next frame is due, in seconds since the start.
    pub fn wake(&self) -> Option<f64> {
        self.core.wake
    }
    /// Another frame, as soon as the window may.
    pub(crate) fn wake_soon(&mut self) {
        self.core.wake_in(0.0)
    }
    /// Declares, lays out and draws a frame.
    pub fn frame<'a>(&mut self, now: f64, size: (f32, f32), scale: f32, light: bool, view: impl FnOnce(&mut Ui<'a, M>)) -> (&Scene, &mut Text) {
        let mut core = std::mem::replace(&mut self.core, Core::new());
        core.now = now;
        core.size = size;
        core.scale = scale;
        core.light = light;
        // What was asked just before the frame stays.
        core.wake = core.wake.filter(|w| *w >= now);
        core.turn += 1;
        core.watched.clear();
        core.menus.begin();
        core.calm = core.at_rest;
        core.at_once = false;
        self.creep(&mut core);
        glide(&mut core, now - self.framed);
        self.framed = now;
        let had = core.focus;
        let mut ui = Ui::new(core, std::mem::replace(&mut self.spare, Tree::new()));
        view(&mut ui);
        let (mut tree, mut paints, mut core) = ui.finish();
        core.menus.end();
        let turn = core.turn;
        {
            let Core { scrolls, text, .. } = &mut core;
            lay_out(&mut tree.nodes, text, size, &mut |id, content, sight| {
                let s = scrolls.entry(id).or_default();
                s.at = s.at.min(content - sight).max(0.0);
                (s.sight, s.content, s.seen) = (sight, content, turn);
                s.at
            });
        }
        if std::mem::take(&mut core.follow) {
            follow_caret(&tree, &mut core)
        }
        core.places.clear();
        for id in std::mem::take(&mut core.watched) {
            if let Some(i) = tree.find(id) {
                core.places.insert(id, tree.nodes[i as usize].rect);
            }
        }
        self.spare = std::mem::replace(&mut self.tree, tree);
        self.core = core;
        // What is gone is forgotten, except how far a box was scrolled: a panel comes back as it was.
        self.core.edits.retain(|_, e| e.1 == turn);
        if let Some((since, Some(_), _)) = &self.held {
            self.core.wake_in((since + HELD - now).max(0.0) as f32)
        }
        if self.core.scrolls.len() > 512 {
            self.core.scrolls.retain(|_, s| s.seen + 1000 > turn)
        }
        if had != 0 && !self.core.edits.contains_key(&had) {
            self.core.focus = 0;
            self.core.focus_chain.clear()
        }
        self.hover();
        // What is under a pointer that stays changes when the box scrolls.
        if self.press.is_some_and(|p| p.reads && p.dragging) { self.read_to() } else { self.light() }
        self.draw(&mut paints);
        if self.core.text.awaits() {
            // Emojis met for the first time, that another thread draws.
            self.core.wake_in(0.03)
        }
        self.core.eases.retain(|_, e| e.seen == turn);
        self.core.motion.end(turn);
        if self.core.want_focus.is_some() {
            self.core.wake_in(0.0)
        }
        (&self.scene, &mut self.core.text)
    }

    /// The node pressed, or what is left of what held it: a row of a list goes away once it is scrolled out.
    fn pressed(&self) -> Option<u32> {
        let p = self.press?;
        self.tree.find(p.id).or_else(|| self.core.pressed.iter().find_map(|id| self.tree.find(*id)))
    }
    /// A box that takes drags scrolls by itself while one stays near its top or its bottom.
    fn creep(&mut self, core: &mut Core) {
        const EDGE: f32 = 24.0;
        let took = (core.now - self.crept) as f32;
        self.crept = core.now;
        if !self.press.is_some_and(|p| p.dragging && p.button == Button::Left) {
            return;
        }
        let reads = self.press.is_some_and(|p| p.reads);
        let takes = |i: &u32| self.tree.nodes[*i as usize].bx.scroll && (reads || self.tree.hands(*i).any(|h| matches!(h, Hand::Drag(_))));
        let Some(i) = core.pressed.iter().filter_map(|id| self.tree.find(*id)).find(takes) else { return };
        let n = &self.tree.nodes[i as usize];
        let (over, under) = (n.rect.y + EDGE - core.at.1, core.at.1 - (n.rect.bottom() - EDGE));
        let by = if over > 0.0 { -over } else { under.max(0.0) };
        let s = core.scrolls.entry(n.id).or_default();
        let to = (s.at + by.clamp(-60.0, 60.0) * 12.0 * took.min(0.05)).clamp(0.0, (s.content - s.sight).max(0.0));
        if by != 0.0 && (to != s.at || took == 0.0) {
            s.at = to;
            core.wake_in(0.0)
        }
    }

    /// The scene is right only when every letter had room: `true` when it has to be drawn again.
    pub fn next_frame(&mut self) -> bool {
        let again = self.core.text.next_frame();
        if again {
            self.core.motion.forget();
            self.core.tip.drawn = None;
            // Its letters may have moved on the graphics card.
            self.core.turned = None
        }
        again
    }

    // ---- drawing

    fn draw(&mut self, paints: &mut [Option<Paint>]) {
        let (now, turn, calm) = (self.core.now, self.core.turn, self.core.calm);
        let mut motion = std::mem::take(&mut self.core.motion);
        if self.scene.scale != self.core.scale {
            motion.forget()
        }
        motion.leave(&self.scene, now, calm, |id| self.tree.find(id).is_some(), |m| self.tree.nodes.iter().any(|n| matches!(n.bx.enter, Some(Enter::Side(_))) && !m.knows(n.id)));
        if self.core.was_light.replace(self.core.light).is_some_and(|l| l != self.core.light) {
            self.core.turned = (!calm).then(|| (now, self.scene.kept(&Mark::default(), &self.scene.mark())))
        }
        self.scene.clear(self.core.scale);
        // The button under the pointer that is held gives way.
        let held = self.press.filter(|p| p.button == Button::Left && !p.dragging).and_then(|p| self.tree.find(p.id)).and_then(|i| self.tree.chain(i).find(|i| self.tree.hands(*i).any(|h| matches!(h, Hand::Click(_)))));
        let window = Rect::new(0.0, 0.0, self.core.size.0, self.core.size.1);
        // The parts being drawn that move: where they end, from where, how they go and how what floats over them does.
        let mut open: Vec<(usize, Mark, [Soft; 2], u32)> = vec![];
        let mut moves = false;
        for i in 0..=self.tree.nodes.len() {
            while let Some((_, from, [soft, over], of)) = open.pop_if(|o| o.0 <= i) {
                let n = &self.tree.nodes[of as usize];
                let level = n.level as usize;
                self.scene.soften_levels(&from, soft, n.sight, ..=level);
                // A menu it opened goes where it goes, but is not held within what holds it.
                self.scene.soften_levels(&from, over, window, level + 1..);
                if let Some(e) = n.bx.enter {
                    let to = self.scene.mark();
                    motion.shown(n.id, e, n.sight, from, to)
                }
            }
            let Some(n) = self.tree.nodes.get(i) else { break };
            let mut soft = Soft::NONE;
            self.core.at_once = n.at_once;
            if let Some(e) = n.bx.enter {
                if let Enter::Side(_) = e {
                    motion.draw_gone(&mut self.scene, now, true);
                }
                let (s, m) = motion.enter(n.id, e, n.rect, now, turn, calm || n.at_once);
                soft = s;
                moves |= m
            }
            if let Some(takes) = n.bx.settles.filter(|_| n.parent != NONE) {
                let p = &self.tree.nodes[n.parent as usize];
                // Scrolled with its parent, it does not move in it.
                let down = self.core.scrolls.get(&p.id).filter(|_| p.bx.scroll).map_or(0.0, |s| s.at);
                let (x, y) = (n.rect.x - p.rect.x, n.rect.y - p.rect.y + down);
                soft.by.0 += self.core.goes(id_in(n.id, "x"), x, takes) - x;
                soft.by.1 += self.core.goes(id_in(n.id, "y"), y, takes) - y
            }
            // Nor does a menu give way with the button that opened it.
            let over = soft;
            let key = id_in(n.id, "held");
            let small = n.rect.h <= 48.0 && n.rect.w <= 200.0;
            if small && (held == Some(i as u32) || self.core.eases.contains_key(&key)) {
                let on = held == Some(i as u32);
                let v = self.core.goes(key, if on { 1.0 } else { 0.0 }, if on { 0.08 } else { 0.22 });
                if v > 0.0 {
                    soft.scale *= 1.0 - 0.06 * v;
                    soft.about = n.rect.center()
                }
            }
            if n.bx.enter.is_some() || !soft.is_none() {
                open.push((n.end as usize, self.scene.mark(), [soft, over], i as u32))
            }
            if n.rect.w <= 0.0 && n.rect.h <= 0.0 {
                continue;
            }
            let seen = n.sight.cut(&n.rect.grown(60.0));
            if seen.is_empty() {
                continue;
            }
            self.scene.set_level(n.level as usize);
            // The clip of a node is what its ancestors let through, whatever was open before.
            self.scene.push_free_clip();
            self.scene.push_clip(n.sight);
            draw_node(n, &mut self.core, &mut self.scene, paints);
            // The ground of the one that is on goes under all of them.
            if let What::Box(_) = n.what {
                let mut c = i + 1;
                while c < n.end as usize {
                    let k = &self.tree.nodes[c];
                    if let Some(ink) = k.bx.glides {
                        let at = [k.rect.x - n.rect.x, k.rect.y - n.rect.y, k.rect.w, k.rect.h];
                        let mut e = 0;
                        let at = at.map(|v| {
                            e += 1;
                            self.core.goes(id_in(n.id, ("glides", e)), v, 0.22)
                        });
                        self.scene.rounded(Rect::new(n.rect.x + at[0], n.rect.y + at[1], at[2], at[3]), k.bx.radii, ink.of(self.core.light), 0.0, Color::CLEAR)
                    }
                    c = k.end as usize
                }
            }
            self.scene.pop_clip();
            self.scene.pop_clip()
        }
        self.core.at_once = false;
        moves |= motion.draw_gone(&mut self.scene, now, false);
        self.core.motion = motion;
        if moves {
            self.core.wake_in(0.0)
        }
        self.draw_bars();
        self.draw_tip();
        if let Some((at, was)) = &self.core.turned {
            let t = (now - at) as f32 / TURNS;
            if t < 1.0 && !calm {
                self.scene.colors_from(was, crate::motion::out(t), self.core.light);
                self.core.wake_in(0.0)
            } else {
                self.core.turned = None
            }
        }
    }

    fn draw_bars(&mut self) {
        for i in 0..self.tree.nodes.len() {
            let n = &self.tree.nodes[i];
            if !n.bx.scroll {
                continue;
            }
            let (there, near) = (id_in(n.id, "bar"), id_in(n.id, "bar-near"));
            let held = self.bar.is_some_and(|b| b.0 == n.id);
            let on = held || self.core.hover.contains(&n.id);
            if !on && !self.core.eases.contains_key(&there) {
                continue;
            }
            let Some(t) = thumb(n, &self.core) else { continue };
            if !self.core.eases.contains_key(&there) {
                self.core.goes(there, 0.0, 0.0);
            }
            let ink = self.core.goes(there, if on { 1.0 } else { 0.0 }, if on { 0.12 } else { 0.25 });
            // Thin until the pointer comes for it.
            let (x, y) = self.core.at;
            let close = held || on && x >= t.x - 3.0 && x <= n.rect.right() && y >= t.y && y <= t.bottom();
            let wide = self.core.goes(near, if close { 1.0 } else { 0.0 }, 0.14);
            if ink <= 0.0 {
                continue;
            }
            let w = 4.0 + 3.0 * wide;
            self.scene.set_level(n.level as usize);
            self.scene.push_clip(n.sight);
            self.scene.rounded(Rect::new(t.right() - w, t.y, w, t.h), [w / 2.0; 4], theme::INK.fade((0.22 + 0.16 * wide) * ink).of(self.core.light), 0.0, Color::CLEAR);
            self.scene.pop_clip()
        }
    }

    fn draw_tip(&mut self) {
        let asked = self.press.is_none() && self.core.still.is_finite();
        if asked && self.tip() {
            return;
        }
        let (now, tip) = (self.core.now, &mut self.core.tip);
        tip.of = None;
        if !asked {
            // A press or a key puts it away at once, and the next one waits again.
            (tip.last, tip.drawn) = (f64::NEG_INFINITY, None)
        }
        let t = (now - tip.last) / TIP_GOES;
        if t >= 1.0 || self.core.calm {
            tip.drawn = None
        }
        if let Some((k, r)) = &tip.drawn {
            let from = self.scene.mark();
            self.scene.put(k);
            self.scene.soften(&from, Soft { alpha: 1.0 - t as f32, ..Soft::NONE }, *r);
            self.core.wake_in(0.0)
        }
    }
    /// Draws the words about what the pointer is on; `false` when there are none, or not yet.
    fn tip(&mut self) -> bool {
        let hit = self.tree.hit(self.core.at.0, self.core.at.1);
        let Some((i, words, keys)) = self.tree.chain(hit).find_map(|i| self.tree.hands(i).find_map(|h| if let Hand::Tip(a, b) = h { Some((i, a.clone(), b.clone())) } else { None })) else { return false };
        if words.is_empty() {
            return false;
        }
        let (id, now) = (self.tree.nodes[i as usize].id, self.core.now);
        let warm = now - self.core.tip.last < WARM;
        // It stays while the pointer moves on what it is about.
        let since = match self.core.tip.of {
            Some((of, at)) if of == id => at,
            _ => {
                let wait = self.core.still + 0.5 - now;
                if wait > 0.0 && !warm {
                    self.core.wake_in(wait as f32);
                    return false;
                }
                // Beside one that was there, it has nothing to come from.
                if warm { f64::NEG_INFINITY } else { now.min(self.core.still + 0.5) }
            }
        };
        (self.core.tip.of, self.core.tip.last) = (Some((id, since)), now);
        let r = self.tree.nodes[i as usize].rect;
        let (t, k) = (txt(12.0).color(theme::INK), txt(12.0).color(theme::INK_FAINT));
        let core = &mut self.core;
        let w = core.text.words(&words, t.font, 0.0).width;
        let kw = if keys.is_empty() { 0.0 } else { core.text.words(&keys, k.font, 0.0).width + 8.0 };
        let (bw, bh) = (w + kw + 16.0, 26.0);
        let x = (r.x + (r.w - bw) / 2.0).min(core.size.0 - bw - 6.0).max(6.0);
        let y = if r.bottom() + 6.0 + bh < core.size.1 { r.bottom() + 6.0 } else { r.y - bh - 6.0 };
        let b = Rect::new(x, y, bw, bh);
        self.scene.set_level(250);
        let came = if core.calm { 1.0 } else { ((core.now - since) as f32 / 0.14).clamp(0.0, 1.0) };
        let from = self.scene.mark();
        self.scene.shadow(b.moved(0.0, 3.0), 6.0, 10.0, Color(if core.light { 0x00000022 } else { 0x00000066 }));
        self.scene.rounded(b, [6.0; 4], theme::MENU.of(core.light), 1.0, theme::LINE.of(core.light));
        let mut p = Painter { scene: &mut self.scene, text: &mut core.text, light: core.light };
        p.words(&words, t, x + 8.0, y + 4.5);
        p.words(&keys, k, x + 16.0 + w, y + 4.5);
        if came < 1.0 {
            // It comes from what it is about.
            let by = if y > r.y { -3.0 } else { 3.0 };
            self.scene.soften(&from, Soft { alpha: came, by: (0.0, by * (1.0 - came)), ..Soft::NONE }, b.grown(20.0));
            self.core.wake_in(0.0)
        }
        self.core.tip.drawn = Some((self.scene.kept(&from, &self.scene.mark()), b.grown(20.0)));
        true
    }

    // ---- events

    /// The pointer's shape.
    pub fn cursor(&self) -> Cursor {
        if self.press.map_or_else(|| self.is_on_words(), |p| p.reads) {
            return Cursor::Text;
        }
        let i = match self.press.and_then(|p| self.tree.find(p.id)) {
            Some(i) => i,
            None => self.tree.hit(self.core.at.0, self.core.at.1),
        };
        self.tree
            .chain(i)
            .find_map(|i| {
                let n = &self.tree.nodes[i as usize];
                self.tree.hands(i).find_map(|h| if let Hand::Cursor(c) = h { Some(*c) } else { None }).or(matches!(n.what, What::Field(_)).then_some(Cursor::Text))
            })
            .unwrap_or_default()
    }
    /// Whether a field has the keyboard, and where its caret is, for the window of an input method.
    pub fn typing(&self) -> Option<Rect> {
        if self.core.focus == 0 {
            return self.typed_in().map(|t| t.0);
        }
        let i = self.tree.find(self.core.focus)?;
        Some(self.tree.nodes[i as usize].rect)
    }

    /// The node typed in without being a field.
    fn typed_in(&self) -> Option<(Rect, &Tell<Typed, M>)> {
        self.tree.hands.iter().rev().find_map(|h| if let Hand::Type(r, f) = &h.0 { Some((*r, f)) } else { None })
    }
    fn type_on(&self, t: Typed, out: &mut Vec<M>) -> bool {
        let m = self.typed_in().filter(|_| self.core.focus == 0).and_then(|n| n.1(t));
        let heard = m.is_some();
        out.extend(m);
        heard
    }

    fn hover(&mut self) -> bool {
        let i = if self.press.is_some() { self.press.and_then(|p| self.tree.find(p.id)).unwrap_or(NONE) } else { self.tree.hit(self.core.at.0, self.core.at.1) };
        let now: Vec<u64> = self.tree.chain(i).map(|i| self.tree.nodes[i as usize].id).collect();
        let changed = now != self.core.hover;
        if changed {
            self.core.hover = now;
            self.core.wake_in(0.0)
        }
        changed
    }

    fn pointer(&self, i: u32, act: Act) -> Pointer {
        let r = self.tree.nodes[i as usize].rect;
        let (x, y) = self.core.at;
        let p = self.press;
        Pointer {
            act,
            x: x - r.x,
            y: y - r.y,
            dx: p.map_or(0.0, |p| x - p.x),
            dy: p.map_or(0.0, |p| y - p.y),
            button: p.map_or(Button::Left, |p| p.button),
            clicks: p.map_or(1, |p| p.clicks),
            mods: self.core.mods,
            rect: r,
        }
    }

    /// Tells the innermost node that listens and answers.
    fn tell(&self, from: u32, act: Act, out: &mut Vec<M>) -> bool {
        for i in self.tree.chain(from) {
            for h in self.tree.hands(i) {
                if let Hand::Pointer(f) = h
                    && let Some(m) = f(self.pointer(i, act))
                {
                    out.push(m);
                    return true;
                }
            }
        }
        false
    }

    /// Gives the keyboard to a field, or to none with 0.
    fn focus(&mut self, id: u64, out: &mut Vec<M>) {
        let old = self.core.focus;
        if old == id {
            return;
        }
        if id != 0 {
            self.stop_reading()
        }
        if old != 0 {
            let typed = self.core.edits.get_mut(&old).and_then(|e| e.0.leave());
            if let Some(i) = self.tree.find(old) {
                for h in self.tree.hands(i) {
                    match h {
                        Hand::Commit(f) => out.extend(typed.clone().and_then(f)),
                        Hand::Focus(f) => out.extend(f(false)),
                        _ => {}
                    }
                }
            }
        }
        self.core.focus = 0;
        self.core.focus_chain.clear();
        self.core.caret_at = self.core.now;
        if let (Some(i), Some(e)) = (self.tree.find(id), self.core.edits.get_mut(&id)) {
            e.0.enter();
            self.core.focus = id;
            self.core.focus_chain = self.tree.chain(i).map(|i| self.tree.nodes[i as usize].id).collect();
            for h in self.tree.hands(i) {
                if let Hand::Focus(f) = h {
                    out.extend(f(true))
                }
            }
        }
    }
    /// Does what the app asked for since the last event.
    pub fn settle(&mut self, out: &mut Vec<M>) {
        if let Some(id) = self.core.want_focus.take() {
            self.focus(id, out)
        }
        if let Some((since, start, _)) = &mut self.held
            && self.core.now - *since >= HELD
        {
            out.extend(start.take())
        }
    }
    /// Space goes down, stays down, or is let go. `true` when it is not for the field.
    fn hold(&mut self, e: &Event, out: &mut Vec<M>) -> bool {
        if self.held.is_none() {
            let Event::Key { key: Key::Space, repeat: false } = e else { return false };
            let id = self.core.focus;
            let empty = self.core.edits.get(&id).is_some_and(|e| e.0.text.is_empty() && e.0.composing.is_empty());
            let i = self.tree.find(id).filter(|_| empty && id != 0 && self.core.mods == Mods::NONE);
            let said = i.and_then(|i| self.tree.hands(i).find_map(|h| if let Hand::Held(a, b) = h { Some((a.clone(), b.clone())) } else { None }));
            let Some((start, stop)) = said else { return false };
            self.held = Some((self.core.now, Some(start), stop));
            return true;
        }
        match e {
            Event::Key { key: Key::Space, .. } => return true,
            Event::Text(s) if s == " " => return true,
            Event::Key { .. } | Event::Text(_) | Event::Compose(_) | Event::Down(_) | Event::KeyUp(Key::Space) | Event::Front(false) => {}
            _ => return false,
        }
        let begun = self.held.as_ref().is_some_and(|h| h.1.is_none());
        // Once it is no letter, only letting it go ends it.
        if begun && !matches!(e, Event::KeyUp(_) | Event::Front(false)) {
            return false;
        }
        let Some((_, _, stop)) = self.held.take() else { return false };
        if begun {
            out.push(stop)
        } else if !matches!(e, Event::Front(false)) {
            // It was a letter, before those that follow it.
            self.write(" ", out);
        }
        matches!(e, Event::KeyUp(_))
    }
    fn write(&mut self, s: &str, out: &mut Vec<M>) -> bool {
        self.type_in(|e, multi| {
            e.composing.clear();
            e.insert(s, multi);
            Did::Changed
        }, out)
    }

    /// Takes an event. Gives the app's messages, a key nothing took, and whether to draw again.
    pub fn event(&mut self, now: f64, e: &Event) -> (Vec<M>, Option<(Key, bool)>, bool) {
        self.core.now = now;
        if !matches!(e, Event::Front(_)) {
            self.core.touched = Some(Instant::now())
        }
        let mut out = vec![];
        let mut left = None;
        self.settle(&mut out);
        if self.hold(e, &mut out) {
            return (out, None, true);
        }
        let again = match e {
            Event::Move { x, y } => self.moved(*x, *y, &mut out),
            Event::Leave => {
                if self.press.is_none() {
                    self.core.at = (-1.0, -1.0);
                }
                self.hover()
            }
            Event::Down(b) => {
                self.down(*b, &mut out);
                true
            }
            Event::Up(b) => {
                self.up(*b, &mut out);
                true
            }
            Event::Wheel { dx, dy, smooth } => self.wheel(*dx, *dy, *smooth, &mut out),
            Event::Pinch(k) => {
                let i = self.tree.hit(self.core.at.0, self.core.at.1);
                self.tell(i, Act::Pinch(*k), &mut out)
            }
            Event::Mods(m) => {
                self.core.mods = *m;
                true
            }
            Event::Key { key, repeat } => {
                self.core.still = f64::INFINITY;
                if !self.key(*key, &mut out) {
                    left = Some((*key, *repeat))
                }
                true
            }
            Event::KeyUp(_) => false,
            Event::Text(s) => {
                self.core.still = f64::INFINITY;
                let typed = !self.core.mods.cmd && if self.core.focus == 0 { self.type_on(Typed::Text(s.clone()), &mut out) } else { self.write(s, &mut out) };
                typed
            }
            Event::Compose(s) if self.core.focus == 0 => self.type_on(Typed::Compose(s.clone()), &mut out),
            Event::Compose(s) => self.core.edits.get_mut(&self.core.focus).is_some_and(|e| {
                e.0.composing = s.clone();
                true
            }),
            Event::Files(files) => {
                self.core.over = false;
                let i = self.tree.hit(self.core.at.0, self.core.at.1);
                out.extend(self.tree.chain(i).find_map(|i| self.tree.hands(i).find_map(|h| if let Hand::Files(f) = h { f(files.clone()) } else { None })));
                true
            }
            Event::FilesOver(_) | Event::FilesGone => {
                self.core.over = matches!(e, Event::FilesOver(_));
                true
            }
            Event::Front(front) => {
                if !front {
                    self.core.mods = Mods::NONE
                }
                true
            }
        };
        self.tell_chosen(&mut out);
        let again = again || !out.is_empty();
        (out, left, again)
    }

    fn tell_chosen(&mut self, out: &mut Vec<M>) {
        let id = self.core.focus;
        let Some((a, b)) = self.core.edits.get(&id).filter(|_| id != 0).map(|e| e.0.chosen()) else { return self.core.chosen = (0, 0, 0) };
        if std::mem::replace(&mut self.core.chosen, (id, a, b)) == (id, a, b) {
            return;
        }
        let Some(i) = self.tree.find(id) else { return };
        for h in self.tree.hands(i) {
            if let Hand::Chosen(f) = h {
                out.extend(f((a, b)))
            }
        }
    }
    fn moved(&mut self, x: f32, y: f32, out: &mut Vec<M>) -> bool {
        if self.core.at == (x, y) {
            return false;
        }
        let tip = self.core.now - self.core.still > 0.5;
        self.core.at = (x, y);
        self.core.still = self.core.now;
        self.core.menus.pointed();
        if let Some((id, grip)) = self.bar {
            if let Some(i) = self.tree.find(id) {
                let r = self.tree.nodes[i as usize].rect;
                let s = self.core.scrolls.entry(id).or_default();
                s.at = ((y - r.y - grip) / r.h * s.content).clamp(0.0, (s.content - s.sight).max(0.0))
            }
            return true;
        }
        let Some(p) = &mut self.press else {
            let before = self.core.hover.clone();
            let changed = self.hover();
            if changed {
                self.tell_hover(&before, out)
            }
            let i = self.tree.hit(x, y);
            let told = self.tell(i, Act::Hover, out);
            // Something waits for the pointer to be still.
            let waits = self.tree.chain(i).any(|i| self.tree.hands(i).any(|h| matches!(h, Hand::Tip(..))));
            return changed || told || tip || waits;
        };
        let started = !p.dragging && (x - p.x).hypot(y - p.y) > 3.0;
        p.dragging |= started;
        let p = *p;
        let Some(i) = self.pressed() else { return false };
        if p.field {
            let at = self.place_at(i, x, y);
            if let Some(e) = self.core.edits.get_mut(&p.id) {
                e.0.go(at, true)
            }
            return true;
        }
        if p.reads {
            if p.dragging {
                self.read_to()
            }
            return p.dragging;
        }
        if !p.dragging {
            return self.tell(i, Act::Drag, out);
        }
        if started {
            self.tell_drag(i, Act::Down, out);
        }
        self.tell_drag(i, Act::Drag, out) || self.tell(i, Act::Drag, out)
    }
    fn tell_drag(&self, i: u32, act: Act, out: &mut Vec<M>) -> bool {
        if self.press.is_none_or(|p| p.button != Button::Left) {
            return false;
        }
        let said = self.tree.chain(i).find_map(|i| self.tree.hands(i).find_map(|h| if let Hand::Drag(f) = h { Some(f(self.pointer(i, act))) } else { None }));
        let heard = said.is_some();
        out.extend(said.flatten());
        heard
    }
    fn tell_hover(&self, before: &[u64], out: &mut Vec<M>) {
        for (list, other, on) in [(before, &self.core.hover[..], false), (&self.core.hover[..], before, true)] {
            for id in list.iter().filter(|i| !other.contains(i)) {
                let Some(i) = self.tree.find(*id) else { continue };
                for h in self.tree.hands(i) {
                    match h {
                        Hand::Hover(f) => out.extend(f(on)),
                        Hand::Pointer(f) if !on => out.extend(f(self.pointer(i, Act::Leave))),
                        _ => {}
                    }
                }
            }
        }
    }

    fn down(&mut self, button: Button, out: &mut Vec<M>) {
        let (x, y) = self.core.at;
        let i = self.tree.hit(x, y);
        // What floats and is not pressed closes, the highest first.
        let chain: Vec<u32> = self.tree.chain(i).collect();
        let mut outside: Vec<(u8, u32, M, bool)> = vec![];
        for k in 0..self.tree.nodes.len() as u32 {
            for h in self.tree.hands(k) {
                if let Hand::Outside(m, pass) = h
                    && !chain.contains(&k)
                {
                    outside.push((self.tree.nodes[k as usize].level, k, m.clone(), *pass))
                }
            }
        }
        outside.sort_by_key(|o| std::cmp::Reverse((o.0, o.1)));
        // A press on something above what closes is for both.
        let above = self.tree.nodes.get(i as usize).map_or(0, |n| n.level);
        let stops = outside.iter().any(|o| !o.3 && o.0 >= above);
        out.extend(outside.into_iter().map(|o| o.2));
        if stops {
            return self.focus(0, out);
        }
        if button == Button::Left
            && let Some(&b) = chain.iter().find(|b| self.tree.nodes[**b as usize].bx.scroll)
            && let Some(t) = thumb(&self.tree.nodes[b as usize], &self.core)
            && x >= t.x - 3.0
            && y >= t.y
            && y < t.bottom()
        {
            let n = &self.tree.nodes[b as usize];
            self.bar = Some((n.id, y - t.y));
            return;
        }
        // A menu may be about what is chosen.
        let over = chain.iter().any(|i| self.tree.nodes[*i as usize].bx.float.is_some_and(crate::Float::is_layer));
        let reads = self.read_at(i);
        if button == Button::Left && !over && !(reads.is_some() && self.core.mods.shift) {
            self.core.reading = None
        }
        let (t, lx, ly, n) = self.last_click;
        let clicks = if self.core.now - t < 0.4 && (lx - x).hypot(ly - y) < 4.0 && button == Button::Left { n % 3 + 1 } else { 1 };
        self.last_click = (self.core.now, x, y, clicks);
        if i == NONE {
            return self.focus(0, out);
        }
        if button == Button::Left && self.holds_window(i, y) {
            self.focus(0, out);
            self.core.asked.push(if clicks == 2 { crate::Frame::Zoom } else { crate::Frame::Move });
            return;
        }
        let id = self.tree.nodes[i as usize].id;
        let field = matches!(self.tree.nodes[i as usize].what, What::Field(_)) && button == Button::Left;
        self.press = Some(Press { id, button, x, y, clicks, dragging: false, field, reads: false });
        self.core.pressed = chain.iter().map(|i| self.tree.nodes[*i as usize].id).collect();
        if field || !self.tree.chain(i).any(|i| self.tree.hands(i).any(|h| matches!(h, Hand::Keeps))) {
            self.focus(if field { id } else { 0 }, out)
        }
        if field {
            let at = self.place_at(i, x, y);
            let choose = self.core.mods.shift;
            let thing = self.thing_at(i, x, y).filter(|_| clicks == 1 && !choose);
            if let (Some((a, b)), Some((e, _))) = (thing, self.core.edits.get_mut(&id)) {
                (e.anchor, e.caret) = (a, b);
                self.press = None;
                return;
            }
            self.core.caret_at = self.core.now;
            if let Some((e, _)) = self.core.edits.get_mut(&id) {
                match clicks {
                    // The first press of a field that chooses everything keeps it chosen.
                    1 if e.all && self.core.focus == id && e.chosen() == (0, e.text.len()) && !e.text.is_empty() && !choose => self.press = None,
                    1 => e.go(at, choose),
                    2 => e.choose_word(at),
                    _ => (e.anchor, e.caret) = (0, e.text.len()),
                }
            }
            return;
        }
        if let Some(of) = reads {
            match button {
                Button::Left => {
                    self.press = self.press.map(|p| Press { reads: true, ..p });
                    return self.read_from(of, clicks);
                }
                Button::Right => self.read_right(of),
                Button::Middle => {}
            }
        }
        if button == Button::Right {
            let said = self.tree.chain(i).find_map(|i| self.tree.hands(i).find_map(|h| if let Hand::Right(f) = h { f((x, y)) } else { None }));
            if let Some(m) = said {
                self.press = None;
                self.core.pressed.clear();
                return out.push(m);
            }
        }
        self.tell(i, Act::Down, out);
    }

    /// A button is down on something.
    pub fn is_pressed(&self) -> bool {
        self.press.is_some()
    }
    /// The pointer is on something that takes a press, rather than on what holds the window.
    pub fn takes_presses(&self) -> bool {
        let (x, y) = self.core.at;
        let i = self.tree.hit(x, y);
        i != NONE && !self.holds_window(i, y)
    }
    /// Nothing answers a press there but the window's bar.
    fn holds_window(&self, i: u32, y: f32) -> bool {
        for i in self.tree.chain(i) {
            let n = &self.tree.nodes[i as usize];
            if matches!(n.what, What::Field(_)) {
                return false;
            }
            for h in self.tree.hands(i) {
                match h {
                    Hand::Click(_) | Hand::Double(_) | Hand::Pointer(_) | Hand::Drag(_) | Hand::Frame(_) => return false,
                    Hand::Holds(high) if y < n.rect.y + high => return true,
                    _ => {}
                }
            }
            // A menu is over the bar, not in it.
            if n.bx.float.is_some_and(crate::Float::is_layer) {
                return false;
            }
        }
        false
    }

    fn up(&mut self, button: Button, out: &mut Vec<M>) {
        if self.bar.take().is_some() {
            return;
        }
        let Some(p) = self.press.filter(|p| p.button == button) else { return };
        if let Some(i) = self.pressed().filter(|_| !p.field && !p.reads) {
            if p.dragging && self.tell_drag(i, Act::Up, out) {
            } else {
                self.tell(i, Act::Up, out);
                let over: Vec<u32> = self.tree.chain(self.tree.hit(self.core.at.0, self.core.at.1)).collect();
                if button == Button::Left {
                    for i in self.tree.chain(i).filter(|i| over.contains(i)) {
                        let mut heard = false;
                        for h in self.tree.hands(i) {
                            match h {
                                Hand::Double(m) if p.clicks == 2 => {
                                    out.push(m.clone());
                                    heard = true
                                }
                                Hand::Click(m) => {
                                    out.push(m.clone());
                                    heard = true
                                }
                                Hand::Frame(f) => {
                                    self.core.asked.push(*f);
                                    heard = true
                                }
                                _ => {}
                            }
                        }
                        if heard {
                            break;
                        }
                    }
                }
            }
        }
        self.press = None;
        self.core.pressed.clear();
        self.core.still = f64::INFINITY;
        self.hover();
    }

    fn wheel(&mut self, dx: f32, dy: f32, smooth: bool, out: &mut Vec<M>) -> bool {
        let hit = self.tree.hit(self.core.at.0, self.core.at.1);
        let chain: Vec<u32> = self.tree.chain(hit).collect();
        for i in chain {
            let n = &self.tree.nodes[i as usize];
            for h in self.tree.hands(i) {
                if let Hand::Pointer(f) = h
                    && let Some(m) = f(self.pointer(i, Act::Wheel { dx, dy, smooth }))
                {
                    out.push(m);
                    return true;
                }
            }
            if n.bx.scroll {
                let s = self.core.scrolls.entry(n.id).or_default();
                // The notches add up, wherever the box is on its way.
                let from = s.to.map_or(s.at, |t| t.0);
                let to = (from - dy).clamp(0.0, (s.content - s.sight).max(0.0));
                if to != from {
                    if smooth || self.core.calm { (s.at, s.to) = (to, None) } else { s.to = Some((to, s.at)) }
                    return true;
                }
            }
            // A menu does not scroll what is under it.
            if n.bx.float.is_some_and(crate::Float::is_layer) {
                return false;
            }
        }
        false
    }

    // ---- keys

    fn key(&mut self, key: Key, out: &mut Vec<M>) -> bool {
        let mods = self.core.mods;
        let focus = self.core.focus;
        if focus != 0 {
            if let Some(i) = self.tree.find(focus) {
                let composing = self.core.composing();
                if !composing {
                    for i in self.tree.chain(i) {
                        for h in self.tree.hands(i) {
                            if let Hand::Key(k, m, msg) = h
                                && (*k, *m) == (key, mods)
                            {
                                out.push(msg.clone());
                                return true;
                            }
                        }
                    }
                }
            }
            // What is looked for in a long menu is typed; the arrows and Enter are for what is found.
            if focus == self.core.menus.find && mods == Mods::NONE && matches!(key, Key::Down | Key::Up | Key::Enter) && !self.core.composing() {
                self.menu_key(key, out);
                return true;
            }
            if key == Key::Tab && !mods.cmd && !mods.alt {
                self.next_field(mods.shift, out);
                return true;
            }
            let at = self.tree.find(focus);
            let (lines, multi) = at.and_then(|i| self.field_part(i)).map_or((false, false), |f| (f.lines, f.multi));
            // Each letter already told what is typed: leaving loses nothing. Several lines take a while to write:
            // where only leaving tells them, Esc keeps them too.
            let keeps = lines || multi && at.is_some_and(|i| self.tree.hands(i).any(|h| matches!(h, Hand::Commit(_))));
            if keeps && key == Key::Esc && !self.core.composing() {
                self.focus(0, out);
                return true;
            }
            // Shift, in a text that has paragraphs, begins a line of the same one.
            let same = mods.shift && self.tree.find(focus).and_then(|i| self.field_part(i)).is_some_and(|f| !f.paras.is_empty());
            let typed = if lines && key == Key::Enter { Mods { shift: true, alt: same, ..mods } } else { mods };
            return self.type_in(|e, multi| e.key(key, typed, multi), out)
                // Letters without ⌘ are typed, not shortcuts.
                || !mods.cmd && !mods.ctrl && matches!(key, Key::Char(_) | Key::Space);
        }
        if self.read_key(key, mods) || self.type_on(Typed::Key(key, mods), out) {
            return true;
        }
        // A menu that is open takes the arrows.
        if mods == Mods::NONE && self.menu_key(key, out) {
            return true;
        }
        // With no field, what is highest and declared last answers first. The keys of a field are for when one
        // types in it, but in a window, where Enter ends what it is for.
        let mut best: Option<(u8, u32, &M)> = None;
        for i in (0..self.tree.nodes.len() as u32).filter(|i| self.tree.nodes[*i as usize].level > 0 || self.field_part(*i).is_none()) {
            for h in self.tree.hands(i) {
                if let Hand::Key(k, m, msg) = h
                    && (*k, *m) == (key, mods)
                    && best.is_none_or(|b| self.tree.nodes[i as usize].level >= b.0)
                {
                    best = Some((self.tree.nodes[i as usize].level, i, msg))
                }
            }
        }
        out.extend(best.map(|b| b.2.clone()));
        best.is_some()
    }

    fn menu_key(&mut self, key: Key, out: &mut Vec<M>) -> bool {
        match self.core.menus.key(key) {
            menus::Did::Nothing => return false,
            menus::Did::Moved => {}
            menus::Did::Chose(id) => {
                let clicks = self.tree.find(id).into_iter().flat_map(|i| self.tree.hands(i));
                out.extend(clicks.filter_map(|h| if let Hand::Click(m) = h { Some(m.clone()) } else { None }))
            }
        }
        true
    }

    fn next_field(&mut self, back: bool, out: &mut Vec<M>) {
        // What is behind a window is not reached from it.
        let level = self.tree.find(self.core.focus).map_or(0, |i| self.tree.nodes[i as usize].level);
        let fields: Vec<u64> = self.tree.nodes.iter().filter(|n| n.level == level && matches!(n.what, What::Field(_))).map(|n| n.id).collect();
        let Some(at) = fields.iter().position(|f| *f == self.core.focus) else { return };
        let to = (at + if back { fields.len() - 1 } else { 1 }) % fields.len();
        self.focus(fields[to], out);
        if let Some((e, _)) = self.core.edits.get_mut(&fields[to]) {
            (e.anchor, e.caret) = (0, e.text.len())
        }
    }

    fn field_part(&self, i: u32) -> Option<&FieldPart> {
        if let What::Field(f) = &self.tree.nodes[i as usize].what { Some(f) } else { None }
    }

    fn type_in(&mut self, f: impl FnOnce(&mut Edit, bool) -> Did, out: &mut Vec<M>) -> bool {
        let id = self.core.focus;
        let Some(i) = self.tree.find(id) else { return false };
        let Some(part) = self.field_part(i) else { return false };
        let (multi, secret) = (part.multi, part.secret);
        let Some((e, _)) = self.core.edits.get_mut(&id) else { return false };
        self.core.caret_at = self.core.now;
        self.core.follow = true;
        let mut did = f(e, multi);
        match did {
            Did::Nothing => return false,
            Did::Line(down, choose) => {
                let part = if let What::Field(f) = &self.tree.nodes[i as usize].what { f } else { return true };
                let at = row_of(part, e.caret);
                let x = part.rows[at].x + part.rows[at].words.x_of(e.caret - part.rows[at].start);
                let to = if down { at + 1 } else { at.wrapping_sub(1) };
                let to = part.rows.get(to).map(|r| r.start + r.words.byte_at(x - r.x)).unwrap_or(if down { e.text.len() } else { 0 });
                e.go(to, choose);
                did = Did::Moved
            }
            Did::Edge(end, choose) => {
                let part = if let What::Field(f) = &self.tree.nodes[i as usize].what { f } else { return true };
                let r = if part.empty { None } else { part.rows.get(row_of(part, e.caret)) };
                let to = r.filter(|_| multi).map(|r| if end { r.end } else { r.start }).unwrap_or(if end { e.text.len() } else { 0 });
                e.go(to, choose);
                did = Did::Moved
            }
            Did::Paste => {
                did = Did::Moved;
                let words = self.core.clipboard.read();
                let aside = self.tree.hands(i).find_map(|h| if let Hand::Paste(m) = h { Some(m) } else { None });
                // Files copied elsewhere come with their names as words.
                if let Some(m) = aside.filter(|_| words.as_ref().is_none_or(|w| w.trim().is_empty()) || !self.core.clipboard.files().is_empty()) {
                    out.push(m.clone())
                } else if let Some(s) = words {
                    e.insert(&s, multi);
                    did = Did::Changed
                }
            }
            Did::Copy(s) => {
                if !secret {
                    self.core.clipboard.write(&s.replace('\u{2028}', "\n"))
                }
                return true;
            }
            Did::Cut(s) => {
                if !secret {
                    self.core.clipboard.write(&s.replace('\u{2028}', "\n"))
                }
                did = Did::Changed
            }
            _ => {}
        }
        let text = e.text.clone();
        match did {
            Did::Changed => {
                for h in self.tree.hands(i) {
                    if let Hand::Text(f) = h {
                        out.extend(f(text.clone()))
                    }
                }
            }
            Did::Commit => {
                e.before = e.text.clone();
                let mut heard = false;
                for h in self.tree.hands(i) {
                    if let Hand::Commit(f) = h {
                        out.extend(f(text.clone()));
                        heard = true
                    }
                }
                if !heard || !multi {
                    self.focus(0, out)
                }
            }
            Did::Cancel => {
                let back = e.before.clone();
                let changed = e.text != back;
                e.text = back.clone();
                if changed {
                    for h in self.tree.hands(i) {
                        if let Hand::Text(f) = h {
                            out.extend(f(back.clone()))
                        }
                    }
                }
                self.focus(0, out)
            }
            _ => {}
        }
        true
    }

    /// The byte of a field's text nearest to a place in the window.
    fn place_at(&self, i: u32, x: f32, y: f32) -> usize {
        let n = &self.tree.nodes[i as usize];
        let Some(f) = self.field_part(i) else { return 0 };
        let Some((e, _)) = self.core.edits.get(&n.id) else { return 0 };
        if f.empty {
            return 0;
        }
        // Between two paragraphs, the nearest.
        let y = y - n.rect.y;
        let row = if f.multi { f.rows.iter().position(|r| y < r.y + r.h).map_or(f.rows.len() - 1, |i| if i > 0 && y < (f.rows[i].y + f.rows[i - 1].y + f.rows[i - 1].h) / 2.0 && y < f.rows[i].y { i - 1 } else { i }) } else { 0 };
        let r = &f.rows[row];
        if f.thing(r).is_some() {
            return if x > n.rect.x + r.x + (n.rect.w - r.x) / 2.0 { r.end } else { r.start }.min(e.text.len());
        }
        let at = r.start + r.words.byte_at(x - n.rect.x - start_of(f, n, e, row));
        // One dot stands for each letter.
        if f.secret { e.text.char_indices().nth(at / '•'.len_utf8()).map_or(e.text.len(), |c| c.0) } else { at.min(e.text.len()) }
    }

    /// The bytes of what is no words in a text, when the pointer is on it.
    fn thing_at(&self, i: u32, x: f32, y: f32) -> Option<(usize, usize)> {
        let (n, f) = (&self.tree.nodes[i as usize], self.field_part(i)?);
        let (x, y) = (x - n.rect.x, y - n.rect.y);
        let r = f.rows.iter().find(|r| y >= r.y && y < r.y + r.h && x >= r.x)?;
        f.thing(r).map(|_| (r.start, r.end))
    }

    /// The nodes that show these words, for tests.
    pub fn words(&self) -> impl Iterator<Item = (&str, Rect)> {
        self.tree.nodes.iter().filter_map(|n| match &n.what {
            What::Text { text, .. } => Some((text.as_str(), n.rect.cut(&n.sight))),
            What::Field(f) => Some((f.shown.as_str(), n.rect.cut(&n.sight))),
            _ => None,
        })
    }
    /// The nodes that say something when the pointer stays on them, for tests.
    pub fn tips(&self) -> impl Iterator<Item = (&str, Rect)> {
        (0..self.tree.nodes.len() as u32).flat_map(move |i| self.tree.hands(i).filter_map(move |h| if let Hand::Tip(a, _) = h { Some((a.as_str(), self.tree.nodes[i as usize].rect)) } else { None }))
    }
    pub(crate) fn rect_of(&self, id: u64) -> Option<Rect> {
        self.tree.find(id).map(|i| self.tree.nodes[i as usize].rect)
    }
    pub fn node_count(&self) -> usize {
        self.tree.nodes.len()
    }
}

impl<M: Clone + 'static> Default for Host<M> {
    fn default() -> Self {
        Host::new()
    }
}

/// Where a row of a field starts, from the left of the field.
fn start_of(f: &FieldPart, n: &Node, e: &Edit, row: usize) -> f32 {
    if !f.paras.is_empty() {
        return f.rows[row].x;
    }
    let w = f.rows[row].words.width;
    match f.style.align {
        Align::Center if w < n.rect.w => (n.rect.w - w) / 2.0,
        Align::End if w < n.rect.w => n.rect.w - w - 1.0,
        _ => -e.off,
    }
}

/// The letters of a row that are still coming, and how much of each is there.
fn tail(f: &FieldPart, l: &crate::tree::Row) -> Vec<(usize, f32)> {
    if f.empty || f.coming <= 0.0 {
        return vec![];
    }
    let from = f.shown[l.start.min(f.shown.len())..].char_indices().map(|c| l.start + c.0).take_while(|b| *b < l.end);
    let after = f.shown[l.end.min(f.shown.len())..].chars().take(f.coming as usize + 1).count();
    let all: Vec<usize> = from.collect();
    all.iter().rev().enumerate().map(|(i, b)| (b - l.start, (i + after) as f32 + 0.5)).take_while(|b| b.1 < f.coming).map(|(b, i)| (b, i / f.coming)).collect::<Vec<_>>().into_iter().rev().collect()
}

fn row_of(f: &FieldPart, byte: usize) -> usize {
    f.rows.iter().rposition(|r| r.start <= byte).unwrap_or(0)
}

/// Scrolls the box a long text is in when its caret is out of sight.
fn follow_caret<M>(tree: &Tree<M>, core: &mut Core) {
    let Some(i) = tree.find(core.focus) else { return };
    let n = &tree.nodes[i as usize];
    let What::Field(f) = &n.what else { return };
    let Some(b) = tree.chain(i).map(|i| &tree.nodes[i as usize]).find(|b| f.multi && b.bx.scroll) else { return };
    let Some((e, _)) = core.edits.get(&n.id) else { return };
    let r = &f.rows[if f.empty { 0 } else { row_of(f, e.caret) }];
    let (top, lh) = (n.rect.y + r.y, r.h);
    let (over, under) = (b.rect.y + b.bx.pad[1] - top, top + lh - (b.rect.bottom() - b.bx.pad[3]));
    let by = if over > 0.0 { -over } else { under.max(0.0) };
    if by != 0.0 {
        let s = core.scrolls.entry(b.id).or_default();
        s.at = (s.at + by).max(0.0);
        core.wake_in(0.0)
    }
}

/// Boxes turned by the notches of a wheel go there without a jump. Two fingers are smooth by themselves.
fn glide(core: &mut Core, took: f64) {
    let mut moves = false;
    for s in core.scrolls.values_mut() {
        let Some((to, left)) = s.to else { continue };
        // Something else moved it meanwhile: it has the last word.
        if s.at != left {
            s.to = None;
            continue;
        }
        // The first frame after a while is as long as another.
        let part = 1.0 - (-(took.clamp(0.0, 0.034) as f32) / 0.055).exp();
        s.at += (to - s.at) * part;
        if (to - s.at).abs() < 0.4 { (s.at, s.to) = (to, None) } else { s.to = Some((to, s.at)) }
        moves = true
    }
    if moves {
        core.wake_in(0.0)
    }
}

/// The bar of a box whose content is taller than it.
fn thumb(n: &Node, core: &Core) -> Option<Rect> {
    let s = core.scrolls.get(&n.id)?;
    if s.content <= s.sight + 1.0 || s.sight < 40.0 {
        return None;
    }
    let h = (s.sight / s.content * n.rect.h).max(24.0);
    let y = n.rect.y + s.at / (s.content - s.sight) * (n.rect.h - h);
    Some(Rect::new(n.rect.right() - 8.0, y + 2.0, 6.0, h - 4.0))
}

/// What is at the left of the paragraphs of a text, and behind them.
fn beside(p: &mut Painter, f: &FieldPart, r: Rect) {
    let mut i = 0;
    while i < f.rows.len() {
        let first = &f.rows[i];
        let n = f.rows[i..].iter().take_while(|r| r.para == first.para).count();
        let last = &f.rows[i + n - 1];
        i += n;
        let Some(a) = f.paras.get(first.para) else { continue };
        let (y, size) = (r.y + first.y, a.look.font.size);
        let left = r.x + a.indent;
        match &a.lead {
            Lead::None => {}
            Lead::Dot => {
                let side = (size * 0.32).round().max(4.0);
                p.round(Rect::new(left - size * 0.95, y + (first.h - side) / 2.0, side, side), side / 2.0, theme::INK_MUTED)
            }
            Lead::Number(s) => {
                let look = Txt { color: theme::INK_MUTED, ..a.look };
                let w = p.width(s, look);
                p.words(s, look, left - size * 0.45 - w, y);
            }
            Lead::Bar => {
                // Quotes one after the other have one bar.
                let on = f.rows.get(i).and_then(|r| f.paras.get(r.para)).is_some_and(|n| n.lead == Lead::Bar);
                let end = if on { f.rows[i].y } else { last.y + last.h };
                p.round(Rect::new(r.x, y, 3.0, end - first.y), if on { 0.0 } else { 1.5 }, theme::INK_FAINT.fade(0.5))
            }
            Lead::Ground => p.round(Rect::new(r.x, y - 10.0, r.w, last.y + last.h - first.y + 20.0), 8.0, theme::FIELD),
        }
    }
}
/// What is no words in a text, in its place.
fn thing(p: &mut Painter, t: &Thing, r: Rect, chosen: bool) {
    let r = Rect::new(r.x + 2.0, r.y + 2.0, r.w - 4.0, r.h - 4.0);
    match t {
        Thing::Rule => p.fill(Rect::new(r.x, (r.y + r.h / 2.0).round(), r.w, 1.0), if chosen { theme::ACCENT } else { theme::INK_FAINT.fade(0.45) }),
        Thing::Picture { picture: Some(i), high, .. } => {
            // Taller than it may be, it is whole and at the left.
            let place = Rect::new(r.x, r.y, r.w.min(r.h / high.max(0.01)), r.h);
            p.scene.image(place, *i, 8.0, 1.0);
            if chosen {
                p.scene.rounded(place.grown(1.0), [9.0; 4], Color::CLEAR, 2.0, theme::ACCENT.of(p.light))
            }
            return;
        }
        Thing::Picture { name, .. } => named(p, crate::Icon::Image, name, r),
        Thing::Named(icon, name) => named(p, *icon, name, r),
    }
    if chosen && !matches!(t, Thing::Rule) {
        p.scene.rounded(r.grown(1.0), [9.0; 4], Color::CLEAR, 2.0, theme::ACCENT.of(p.light))
    }
}
fn named(p: &mut Painter, icon: crate::Icon, name: &str, r: Rect) {
    p.round(r, 8.0, theme::FIELD);
    let y = r.y + r.h / 2.0;
    p.icon(icon, Rect::new(r.x + 14.0, y - 8.0, 16.0, 16.0), theme::INK_MUTED);
    p.words_in(name, crate::txt(13.0).line(18.0).color(theme::INK_MUTED), r.x + 40.0, y - 9.0, (r.w - 54.0).max(0.0));
}

fn draw_node(n: &Node, core: &mut Core, scene: &mut Scene, paints: &mut [Option<Paint>]) {
    let (b, r, light) = (&n.bx, n.rect, core.light);
    if let Some((down, blur, strength)) = b.shadow {
        scene.shadow(r.moved(0.0, down), b.radii[0], blur, Color::BLACK.fade(if light { strength * 0.4 } else { strength }))
    }
    let mut bg = b.bg;
    if let Some(over) = b.hover.filter(|h| *h != b.bg) {
        let (on, key) = (core.hover.contains(&n.id), id_in(n.id, "hover"));
        if on || core.eases.contains_key(&key) {
            let first = !core.eases.contains_key(&key);
            if first {
                core.goes(key, 0.0, 0.0);
            }
            bg = bg.toward(over, core.goes(key, if on { 1.0 } else { 0.0 }, 0.12))
        }
    }
    let c = bg.of(light);
    scene.gradient(r, b.radii, (c, b.bg2.map_or(c, |c| c.of(light))), b.border_w, b.border.of(light));
    let mut p = Painter { scene, text: &mut core.text, light };
    match &n.what {
        What::Box(_) => {}
        What::Icon { icon, color } => p.icon(*icon, r, *color),
        What::Paint(i) => {
            if let Some(f) = paints[*i as usize].take() {
                p.scene.push_clip(r);
                f(&mut p, r);
                p.scene.pop_clip()
            }
        }
        What::Text { style, rows, .. } => {
            let lh = style.line_height();
            for (i, row) in rows.iter().enumerate() {
                let w = &row.words;
                let x = r.x + style.start(r.w, w.width);
                if let Some((a, z)) = core.lit.parts.get(&n.id).filter(|l| l.0 < row.end.max(row.start + 1) && l.1 > row.start) {
                    let (x0, x1) = (w.x_of(a.saturating_sub(row.start)), w.x_of(z.min(&row.end) - row.start));
                    p.fill(Rect::new(x + x0, r.y + i as f32 * lh, (x1 - x0).max(2.0), lh), theme::ACCENT.fade(0.45))
                }
                let base = r.y + i as f32 * lh + (lh - w.up - w.down) / 2.0 + w.up;
                p.text.draw(p.scene, w, x, base, style.color.of(light));
                if style.strike {
                    let y = base - style.font.size * 0.3;
                    p.line((x, y), (x + w.width, y), 1.0, style.color)
                }
            }
        }
        What::Field(f) => {
            let held = core.focus == n.id;
            let Some((e, _)) = core.edits.get_mut(&n.id) else { return };
            let top = r.y + if f.multi { 0.0 } else { (r.h - f.style.line_height()) / 2.0 };
            let dot = |at: usize| if f.secret { e.text[..at].chars().count() * '•'.len_utf8() } else { at };
            let (a, z) = e.chosen();
            let (a, z, caret) = (dot(a), dot(z), dot(e.caret) + e.composing.len());
            let row = if f.empty { 0 } else { row_of(f, caret) };
            if held && !f.multi && !f.empty {
                // The caret stays in sight.
                let x = f.rows[0].words.x_of(caret);
                e.off = e.off.min(x).max(x - r.w + 2.0).min((f.rows[0].words.width - r.w + 2.0).max(0.0)).max(0.0)
            }
            p.scene.push_clip(r.grown(1.0));
            if !f.paras.is_empty() {
                beside(&mut p, f, r)
            }
            for (i, l) in f.rows.iter().enumerate() {
                let (x, y, lh) = (r.x + start_of(f, n, e, i), top + l.y, l.h);
                let in_it = held && a < z && a < l.end.max(l.start + 1) && z > l.start && !f.empty;
                if let Some(t) = f.thing(l) {
                    thing(&mut p, t, Rect::new(x, y, r.w - l.x, lh), in_it);
                    continue;
                }
                if in_it {
                    let x0 = l.words.x_of(a.saturating_sub(l.start));
                    let x1 = l.words.x_of(z.min(l.end) - l.start);
                    p.fill(Rect::new(x + x0, y, (x1 - x0).max(2.0), lh), theme::ACCENT.fade(0.45))
                }
                let look = f.look(l);
                let color = if f.empty { theme::INK_FAINT } else { look.color };
                let w = &l.words;
                let (base, color) = (y + (lh - w.up - w.down) / 2.0 + w.up, color.of(light));
                let small = look.font.size;
                let mut struck = vec![];
                for m in f.marks.iter().filter(|m| !f.empty && m.from < l.end && m.to > l.start) {
                    let (x0, x1) = (w.x_of(m.from.max(l.start) - l.start), w.x_of(m.to.min(l.end) - l.start));
                    if m.code {
                        p.round(Rect::new(x + x0 - 2.0, base - small * 0.95, x1 - x0 + 4.0, small * 1.3), 4.0, theme::FIELD_HOVER)
                    }
                    if m.link {
                        p.fill(Rect::new(x + x0, base + 2.0, x1 - x0, 1.0), theme::ACCENT)
                    }
                    if m.strike {
                        struck.push((x + x0, x + x1))
                    }
                }
                let paler = tail(f, l);
                if let Some(first) = paler.first() {
                    // Each letter apart, cut out of the same words: none moves as it comes.
                    let mut part = |from: f32, to: f32, k: f32| {
                        p.scene.push_clip(Rect::new(from, y, to - from, lh));
                        p.text.draw(p.scene, w, x, base, color.fade(k));
                        p.scene.pop_clip()
                    };
                    part(r.x - 1.0, x + w.x_of(first.0), 1.0);
                    for (i, (at, k)) in paler.iter().enumerate() {
                        let to = paler.get(i + 1).map_or(r.right() + 1.0, |n| x + w.x_of(n.0));
                        part(x + w.x_of(*at), to, *k)
                    }
                } else if !held && !f.multi && !f.empty && w.width > r.w + 0.5 {
                    // At rest, what goes on says so.
                    let cut = cut_words(p.text, &f.shown, look, r.w, false);
                    p.text.draw(p.scene, &cut, r.x, base, color)
                } else {
                    p.text.draw(p.scene, w, x, base, color)
                }
                for (x0, x1) in struck {
                    p.fill(Rect::new(x0, base - small * 0.3, x1 - x0, 1.0), look.color)
                }
            }
            if held && a == z {
                let since = core.now - core.caret_at;
                if since.rem_euclid(1.0) < 0.5 {
                    let l = &f.rows[row];
                    let past = if f.empty { 0.0 } else if f.thing(l).is_some() && caret > l.start { r.w - l.x - 1.0 } else { l.words.x_of(caret - l.start) };
                    let x = r.x + start_of(f, n, e, row) + past;
                    let mark = Rect::new(x.max(r.x), top + l.y + 1.0, 1.0, l.h - 2.0);
                    p.fill(mark, theme::INK)
                }
            }
            p.scene.pop_clip();
            if held {
                let into = (core.now - core.caret_at).rem_euclid(0.5);
                core.wake_in(0.5 - into as f32 + 0.005)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An animation the app draws asks for the next frame at once, before each.
    #[test]
    fn a_frame_asked_at_once_before_a_frame_comes() {
        let mut h = Host::<()>::new();
        h.at(2.0);
        h.cx().again_in(0.0);
        h.frame(2.0, (10.0, 10.0), 1.0, false, |_| {});
        assert_eq!(h.wake(), Some(2.0));
        h.at(2.1);
        assert_eq!(h.wake(), None)
    }
}
