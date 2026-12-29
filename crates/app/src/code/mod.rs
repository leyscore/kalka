// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Code panel: the picked layers as code. Design JSX is also written there, and the canvas follows as it
//! is typed; the others are to read and to copy.
pub(crate) mod live;
mod page;
mod text;

use crate::layout::Spots;
use crate::{Kalka, Panel};
use kalka_doc::Id;
use kalka_jsx::{Flag, Language, Tint};
use kalka_ui::{Act, Cx, Key, Mods, Typed};
pub(crate) use live::icon_at;
use live::{Live, Went};
use text::{Caret, Change, Code};

/// The size of the letters, the width of one, and the height of a line.
const SIZE: f32 = 12.0;
const LETTER: f32 = SIZE * 0.6;
const ROW: f32 = 20.0;
/// Before the code: its numbers, and the arrows that fold.
const LEFT: f32 = 46.0;
const RIGHT: f32 = 10.0;
/// Over the first line.
const TOP: f32 = 8.0;
/// Names offered at once.
const OFFERS: usize = 8;
const NEW_LAYER: &str = "<Frame name=\"New frame\" w={320} h={240} bg=\"#ffffff\" />";
const NEW_COMPONENT: &str = "export default function Button({ label = \"Button\", size = \"md\", color = \"#2f5bea\" }) {
  return (
    <Frame flex=\"row\" px={size === \"lg\" ? 20 : 14} py={size === \"lg\" ? 12 : 8} bg={color} rounded={8}>
      <Text size={size === \"lg\" ? 16 : 14} weight={500} color=\"#ffffff\">{label}</Text>
    </Frame>
  )
}";

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Source {
    Jsx,
    Tailwind,
    Html,
}
impl Source {
    const ALL: [Source; 3] = [Source::Jsx, Source::Tailwind, Source::Html];
    fn id(self) -> &'static str {
        match self {
            Source::Jsx => "jsx",
            Source::Tailwind => "tailwind",
            Source::Html => "html",
        }
    }
    fn named(id: &str) -> Source {
        Source::ALL.into_iter().find(|s| s.id() == id).unwrap_or(Source::Html)
    }
    /// The same in every language.
    fn label(self) -> &'static str {
        match self {
            Source::Jsx => "Design JSX",
            Source::Tailwind => "Tailwind JSX",
            Source::Html => "HTML/CSS",
        }
    }
}

/// What the person may do with a code.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Way {
    Read,
    Write,
    /// Names are offered on the way.
    WriteJsx,
}

/// Names that go on with the word at the caret.
#[derive(Default)]
struct Offered {
    names: Vec<&'static str>,
    from: usize,
    at: usize,
}
#[derive(Default)]
struct Search {
    open: bool,
    words: String,
    with: String,
    exact: bool,
    hits: Vec<(usize, usize)>,
    /// The version of the text, and what was asked, that `hits` answers.
    of: Option<(u64, String, bool)>,
}

#[derive(Default)]
pub struct State {
    text: Code,
    /// The colours, of a version of the text.
    tints: (u64, Vec<Tint>),
    /// What is wrong in the text as it is.
    flags: Vec<Flag>,
    live: Live,
    /// The keyboard goes to the code.
    typing: bool,
    /// New layers are being written, with nothing picked.
    drafting: bool,
    too_many: bool,
    offered: Offered,
    search: Search,
    /// The layer that the code under the caret draws, and what that was worked out for.
    pointed: Option<Id>,
    pointed_for: Option<(u64, usize)>,
    /// The row to bring in sight, and a number that goes up with each asking.
    show: Option<(usize, u64)>,
    /// The caret moved: it has to be in sight.
    follow: bool,
    /// The pointer over the code, from its corner; for the words about what is wrong.
    over: Option<(f32, f32)>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Source(Source),
    Menu(bool),
    /// Begins new layers, or a component.
    Draft(bool),
    Reset,
    Copy,
    Guide,
    Type(Typed),
    /// The pointer on the code, from the corner of its first line.
    Point { act: Act, x: f32, y: f32, clicks: u8, mods: Mods },
    Leave,
    Take(usize),
    Words(String),
    With(String),
    Exact,
    /// To the next one, or to the one before.
    Step(bool),
    /// The one that is chosen, or all.
    Replace(bool),
    CloseSearch,
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Code(m)
}

/// Keys the code takes; the others are the app's.
fn is_ours(t: &Typed) -> bool {
    let Typed::Key(key, m) = t else { return true };
    match key {
        Key::Char(c) if m.cmd => !m.alt && "acxvzydf[]/".contains(*c) && (!m.shift || *c == 'z'),
        Key::Char(_) | Key::Space => !m.ctrl,
        Key::F(_) => false,
        _ => true,
    }
}

impl Kalka {
    pub(crate) fn shows_code(&self) -> bool {
        self.panel == Some(Panel::Code) && !self.bare && !self.settings.is_open()
    }
    /// The layer that the code under the caret draws.
    pub(crate) fn pointed_by_code(&self) -> Option<Id> {
        self.code.pointed.filter(|i| self.shows_code() && self.code.typing && self.now().edit.doc.parent(*i).is_some() && !self.now().edit.is_picked(*i))
    }
    /// Before each frame: the code follows the layers, and what is shown of it follows the code.
    pub(crate) fn follow_code(&mut self, cx: &mut Cx) {
        if !self.shows_code() {
            self.code.typing = false;
            return;
        }
        self.follow_layers(cx);
        let source = self.source();
        let wide = Spots::of(self, cx.window()).left.map_or(0.0, |r| r.w);
        self.code.lay_out(wide, Some(if source == Source::Html { Language::Html } else { Language::Jsx }));
        self.code.point(source, &self.tabs[self.tab].edit.doc)
    }
    fn code_changed(&mut self, cx: &Cx) {
        self.code.live.heard(cx.time());
        self.code.flags.clear();
        self.code.follow = true
    }
}

impl State {
    /// Another text to show: nothing of the one before stays.
    pub(crate) fn hold(&mut self, text: String) {
        *self = State::default();
        self.text.set(text);
        self.text.choose(Caret::new(0))
    }
    pub(crate) fn text(&self) -> &str {
        self.text.text()
    }
    /// Before each frame: the lines cut for this width, their colours, and what is to be brought in sight.
    pub(crate) fn lay_out(&mut self, wide: f32, language: Option<Language>) {
        self.text.lay_out(((wide - LEFT - RIGHT) / LETTER) as usize);
        self.color(language);
        self.find();
        if std::mem::take(&mut self.follow) {
            self.show = Some((self.text.place(self.text.main().at).0, self.show.map_or(1, |v| v.1 + 1)))
        }
    }
    fn find(&mut self) {
        let f = &mut self.search;
        let of = (self.text.version, f.words.clone(), f.exact);
        if f.open && f.of.as_ref() != Some(&of) {
            f.hits = self.text.find(&f.words, f.exact);
            f.of = Some(of)
        }
    }
    fn point(&mut self, source: Source, d: &kalka_doc::Doc) {
        let is = (self.text.version, self.text.main().at);
        if self.pointed_for != Some(is) {
            // The whole code is read for it: not when that takes a while.
            let reads = source == Source::Jsx && self.typing && self.text.text().len() < 300_000;
            self.pointed = if reads { kalka_jsx::element_at(self.text.text(), is.1).and_then(|at| match self.live.component() {
                Some(c) => kalka_jsx::component::layer_at(d, c, self.text.text(), at),
                None => self.live.layer_of(at),
            }) } else { None };
            self.pointed_for = Some(is)
        }
    }
    /// Looks for names that go on with the word just typed.
    fn offer(&mut self) {
        let c = self.text.main();
        self.offered = Offered::default();
        if c.is_bare() {
            let o = kalka_jsx::offers(self.text.text(), c.at);
            self.offered = Offered { names: o.names, from: o.from, at: 0 }
        }
    }
    fn take(&mut self, i: usize) -> bool {
        let Some(n) = self.offered.names.get(i).copied() else { return false };
        self.text.complete(self.offered.from, n);
        self.offered = Offered::default();
        true
    }
    /// Goes to the match after the caret, or before it.
    fn step(&mut self, on: bool, stay: bool) {
        self.find();
        let (a, b) = self.text.main().range();
        let hits = &self.search.hits;
        let to = match on {
            true => hits.iter().find(|h| if stay { h.0 >= a } else { h.0 >= b && *h != &(a, b) }).or(hits.first()),
            false => hits.iter().rev().find(|h| h.0 < a).or(hits.last()),
        };
        if let Some((a, b)) = to.copied() {
            self.text.choose(Caret::of(a, b));
            self.follow = true
        }
    }
    /// Which match is chosen, from 1.
    fn hit(&self) -> Option<usize> {
        let r = self.text.main().range();
        self.search.hits.iter().position(|h| *h == r).map(|i| i + 1)
    }
}

fn typed(s: &mut State, t: Typed, way: Way, cx: &mut Cx) {
    let writes = way != Way::Read;
    let mut offer = false;
    match t {
        Typed::Text(w) => {
            s.text.composing.clear();
            if writes {
                s.text.type_in(&w);
                offer = true
            }
        }
        Typed::Compose(w) => {
            if writes {
                s.text.composing = w
            }
            return;
        }
        Typed::Key(key, m) => {
            let n = s.offered.names.len();
            let moves = matches!(key, Key::Up | Key::Down) && !m.alt && !m.cmd && !m.shift;
            match key {
                Key::Up if n > 0 && moves => return s.offered.at = (s.offered.at + n - 1) % n,
                Key::Down if n > 0 && moves => return s.offered.at = (s.offered.at + 1) % n,
                Key::Enter | Key::Tab if n > 0 && m == Mods::NONE => {
                    s.take(s.offered.at);
                }
                Key::Esc if n > 0 => return s.offered = Offered::default(),
                Key::Esc if s.search.open => return s.search.open = false,
                Key::Esc => {
                    if !s.text.calm() {
                        s.typing = false
                    }
                }
                Key::Char('f') if m.cmd => {
                    let c = s.text.main();
                    if !c.is_bare() && s.text.line_of(c.at) == s.text.line_of(c.anchor) {
                        s.search.words = s.text.text()[c.range().0..c.range().1].into()
                    }
                    return s.search.open = true;
                }
                Key::Char(c @ ('c' | 'x')) if m.cmd => {
                    cx.copy(&s.text.chosen());
                    if c == 'x' && writes {
                        s.text.cut()
                    }
                }
                Key::Char('v') if m.cmd => {
                    if let Some(w) = cx.paste().filter(|_| writes) {
                        s.text.paste(&w)
                    }
                }
                _ => {
                    s.text.key(key, m, writes);
                    // What is offered follows the word as it gets shorter.
                    offer = key == Key::Backspace && n > 0
                }
            }
        }
    }
    s.offered.names.clear();
    if offer && way == Way::WriteJsx {
        s.offer()
    }
    s.follow = true
}

/// What the person does in a code, whichever part of the window shows it.
pub(crate) fn act(s: &mut State, m: Msg, way: Way, cx: &mut Cx) {
    match m {
        Msg::Type(t) => typed(s, t, way, cx),
        Msg::Point { act, x, y, clicks, mods } => {
            let row = ((y - TOP) / ROW).max(0.0) as usize;
            let at = s.text.at(row, (x - LEFT) / LETTER);
            match act {
                Act::Down => {
                    cx.blur();
                    s.typing = true;
                    s.offered.names.clear();
                    let line = s.text.rows().get(row).filter(|r| x < LEFT && r.is_first).map(|r| r.line);
                    if let Some(l) = line.filter(|l| s.text.is_folded(*l) || s.text.folds_to(*l).is_some()) {
                        return s.text.fold(l);
                    }
                    let c = match clicks {
                        2 => s.text.word_at(at),
                        3.. => s.text.line_at(at),
                        _ if mods.alt => return s.text.add(at),
                        _ => (if mods.shift { s.text.main().anchor } else { at }, at),
                    };
                    s.text.choose(Caret::of(c.0, c.1))
                }
                Act::Drag => {
                    s.text.stretch(at);
                    s.follow = true
                }
                Act::Hover => s.over = Some((x, y)),
                _ => {}
            }
        }
        Msg::Leave => s.typing = false,
        Msg::Take(i) => {
            s.take(i);
            s.follow = true
        }
        Msg::Words(w) => {
            s.search.words = w;
            s.step(true, true)
        }
        Msg::With(w) => s.search.with = w,
        Msg::Exact => s.search.exact = !s.search.exact,
        Msg::Step(on) => s.step(on, false),
        Msg::Replace(all) => {
            s.find();
            let new = |(from, to): (usize, usize)| Change { from, to, new: s.search.with.clone() };
            if all {
                let v = s.search.hits.iter().copied().map(new).collect();
                s.text.replace(v)
            } else if s.hit().is_some() {
                let one = new(s.text.main().range());
                s.text.replace(vec![one]);
                s.step(true, true)
            } else {
                s.step(true, false)
            }
        }
        Msg::CloseSearch => {
            s.search.open = false;
            s.typing = true;
            cx.blur()
        }
        // Of the panel alone.
        Msg::Source(_) | Msg::Menu(_) | Msg::Draft(_) | Msg::Reset | Msg::Guide => {}
        Msg::Copy => cx.copy(s.text.text()),
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let version = k.code.text.version;
    let way = if k.source() == Source::Jsx { Way::WriteJsx } else { Way::Read };
    let s = &mut k.code;
    match m {
        Msg::Source(x) => {
            k.pop = None;
            k.own.prefs.set(|p| p.code = x.id().into())
        }
        Msg::Menu(on) => k.pop = on.then_some(crate::Pop::Code),
        Msg::Draft(component) => {
            let new = if component { NEW_COMPONENT } else { NEW_LAYER };
            s.drafting = true;
            s.text.set(new.into());
            s.text.choose(Caret::new(new.len()));
            s.typing = true;
            cx.blur();
            return k.code_changed(cx);
        }
        Msg::Reset => {
            s.live.reset();
            s.drafting = false;
            s.flags.clear()
        }
        Msg::Guide => cx.copy(kalka_jsx::GUIDE),
        m => {
            let types = matches!(m, Msg::Type(_));
            act(s, m, way, cx);
            if types {
                if k.code.text.version != version {
                    k.code_changed(cx)
                }
                return;
            }
        }
    }
    if k.code.text.version != version && k.code.live.shown.is_some() && k.source() == Source::Jsx {
        k.code_changed(cx)
    }
}

pub use page::{paper, view};

/// How the state of the code is said under it, and whether it is good news.
fn state_of(k: &Kalka) -> (&'static str, Option<bool>) {
    if k.source() != Source::Jsx {
        return ("Generated, read only", None);
    }
    match k.code.live.went {
        Went::Idle => ("Up to date", None),
        Went::Updating => ("Updating…", None),
        Went::Live => ("Updated live", Some(true)),
        Went::Failed(_) => ("Preview failed", Some(false)),
    }
}
