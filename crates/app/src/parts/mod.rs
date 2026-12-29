// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components, variables and what goes with them, as the person sees them. What they mean is in
//! `kalka_parts`.
//!
//! - `deeds`: the commands on components. `edits`: what the controls of the panels change.
//! - `component`: the sections of the right panel. `chooser`: the list a component is chosen from.
//! - `vars`: the page of the variables. `tint`: a colour chosen by hand.
//! - `styles`: the styles of the document.
//! - `theme`: makes a theme from colours.
//! - `books`: the libraries, their window, and what the document takes from them.
//! - `lint`: the design issues, their panel and their marks.
//! - `behave`: which control a component is.
//! - `play`: the playground of a component.
//! - `versions`: the versions of the document, and what a version differs by.
//! - `assets`: the panel of the components. `previews`: their small pictures.
use crate::Kalka;
use crate::shell;
use kalka_doc::Id;
use kalka_parts::styles::StyleUse;
use kalka_parts::{Drives, Links};
use kalka_ui::{Cx, Edit};

mod assets;
mod behave;
pub(crate) mod bits;
mod books;
mod chooser;
mod component;
mod deeds;
mod edits;
mod lint;
pub(crate) use lint::setup as rules;
mod play;
mod previews;
mod styles;
mod theme;
pub(crate) mod tint;
mod vars;
mod versions;

pub(crate) use assets::{ghost, view as assets};
pub(crate) use books::view as libraries;
pub(crate) use component::{coded_of, head, sections};
pub(crate) use deeds::{can, run};
pub use deeds::Deed;
pub use edits::Change;
pub(crate) use lint::marks::{is_on as is_on_mark, paint as paint_marks, pointed as pointed_issues, pointer as mark_pointer};
pub(crate) use lint::panel::view as issues;
pub(crate) use play::view as playground;
pub(crate) use styles::{local_styles, style_button, style_line};
pub(crate) use vars::view as variables;
pub(crate) use versions::compare::view as version_window;
pub(crate) use versions::panel::view as versions;

/// What a button of these panels opens.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Pick {
    /// What else a component or an instance can do.
    More,
    /// The kinds of properties.
    NewProperty,
    /// The card of a property of a component, by its place.
    Property(usize),
    /// What a variant property offers: of which layer, and which one.
    Values(Id, usize),
    /// A component is chosen.
    Component(For),
    /// Which property decides something of a layer.
    Link(Drives),
    /// The details of a component of the assets.
    Asset(Piece),
    /// Something of the page of the variables.
    Var(vars::Tray),
    /// The styles a section of the selection can take.
    Styles(StyleUse),
    /// What to do with a style of the list.
    StyleMenu(Id),
    /// The collections a new theme can be for.
    ThemeInto,
    /// What else to do with the libraries, and with one, by its place among those of this computer.
    Libraries,
    Library(usize),
    /// The form that publishes a library, and an update looked at.
    Publish,
    Review,
    /// Which design issues are looked for, and what to do with those of a rule.
    Rules,
    Rule(kalka_lint::Rule),
    /// What to do with a version, by its place in its list; the branches; a version compared.
    Kept(usize),
    Commit(usize),
    Branches,
    Compare,
    /// Something of how a component behaves.
    Behave(behave::Tray),
    /// The playground of a component, and a menu of it.
    Play,
    PlayValue(usize),
}
/// A component of the assets.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Piece {
    Own(Id),
    /// Of a version of a library, by the number of its book.
    Lent(u64, Id),
}
impl Piece {
    /// 0 for the document's own.
    fn book(self) -> u64 {
        match self {
            Piece::Own(_) => 0,
            Piece::Lent(b, _) => b,
        }
    }
}
/// What a component is chosen for.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum For {
    /// The instance shows it.
    Swap(Id),
    /// A property of an instance, by its place.
    Value(Id, usize),
    /// What a property of a component is worth at first.
    Default(Id, usize),
    /// Another layer of a slot.
    Slot(Id),
    /// One more that a slot offers first.
    Preferred(Id, usize),
}

#[derive(Clone, Debug)]
pub enum Msg {
    Change(Change),
    /// The hand on the shades of a colour property: of which layer, which one, and where it is.
    Slide(Id, usize, tint::Slide, (f32, f32)),
    /// Letters of a field, not kept before they are all there.
    Typing,
    /// Looks for a component among those to choose.
    Find(String),
    Chosen(For, Id),
    /// Looks for one in the assets.
    Search(String),
    /// Opens the first of those found.
    FirstAsset,
    /// Small pictures, or a list.
    Grid(bool),
    Folder(String),
    /// Puts an instance in the middle of the view, or in the frame selected.
    Insert(Piece),
    /// One carried from the panel: where the pointer is in the window, and whether it is let go.
    Carry(Piece, (f32, f32), bool),
    NotCarried,
    Show(Id),
    /// Opens the page of the variables.
    Variables,
    Var(vars::Msg),
    Style(styles::Msg),
    /// Begins a theme, on the page of the variables.
    Theme,
    NewTheme(theme::Msg),
    Book(books::Msg),
    Lint(lint::Msg),
    Version(versions::Msg),
    Play(play::Msg),
}

#[derive(Default)]
pub struct State {
    pub(crate) previews: previews::Previews,
    /// What is typed to find a component to choose, and in the assets.
    find: String,
    search: String,
    /// The folders of the assets that are shut.
    pub(crate) shut: std::collections::HashSet<String>,
    carried: Option<(Piece, (f32, f32))>,
    links: Links,
    /// The shade the hand is on, and how many steps there were before it, with the document after it.
    tint: tint::Tint,
    slid: Option<(usize, u64)>,
    pub(crate) vars: vars::State,
    styles: styles::State,
    theme: theme::State,
    pub(crate) books: books::Books,
    pub(crate) lint: lint::Lint,
    versions: versions::State,
    play: Option<play::Play>,
    /// The right panel within its margins, and 6 over them on each side.
    wide: f32,
    /// The document the links are of.
    of: u64,
}

impl State {
    pub(crate) fn remember(&mut self, folder: &std::path::Path) {
        self.books.remember(folder);
        self.versions.remember(folder)
    }
    /// The colour of the design issues of a layer in the lists, and of a page.
    pub(crate) fn issue_flag(&self, k: &Kalka, id: Id) -> Option<kalka_ui::Ink> {
        self.lint.flag(id).filter(|_| k.marks_issues() && k.now().care.id == self.of)
    }
    pub(crate) fn issue_page_flag(&self, k: &Kalka, body: Id) -> Option<kalka_ui::Ink> {
        self.lint.page_flag(body).filter(|_| k.marks_issues() && k.now().care.id == self.of)
    }
}

impl Kalka {
    /// Before each frame: the components of the document on screen, and their pictures.
    pub(crate) fn follow_parts(&mut self, gpu: &mut kalka_gfx::Gpu, cx: &mut Cx) {
        let tab = &self.tabs[self.tab];
        if self.parts.of != tab.care.id {
            self.parts.links = Links::default();
            self.parts.of = tab.care.id;
            self.parts.carried = None;
            self.parts.styles = styles::State::default();
            self.design.set_style(None)
        }
        self.follow_books(gpu);
        self.follow_styles();
        self.follow_lint(cx);
        self.follow_versions(gpu, cx);
        play::follow(self, gpu);
        let tab = &self.tabs[self.tab];
        self.parts.links.follow(&tab.edit.doc);
        self.parts.vars.follow(&tab.edit.doc, tab.care.id);
        if kalka_jsx::missed() {
            self.notice = Some(crate::t("The code works this one out: change it there.").into())
        }
        self.parts.wide = crate::Spots::of(self, cx.window()).right.map_or(0.0, |r| r.w - 18.0);
        if !matches!(self.pop, Some(shell::Pop::Parts(Pick::Component(_)))) {
            self.parts.find.clear()
        }
        if let Some(s) = self.parts.previews.follow(tab, &self.parts.books, gpu, &self.wake) {
            cx.again_in(s)
        }
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Change(c) => {
            if c.closes() {
                k.pop = None
            }
            edits::change(k, c)
        }
        Msg::Slide(id, i, what, at) => edits::slide(k, id, i, what, at),
        Msg::Typing => {}
        Msg::Find(s) => k.parts.find = s,
        Msg::Chosen(what, c) => {
            k.pop = None;
            edits::chosen(k, what, c)
        }
        Msg::Search(s) => k.parts.search = s,
        Msg::FirstAsset => {
            if let Some(p) = assets::first(k) {
                cx.blur();
                k.pop = Some(shell::Pop::Parts(Pick::Asset(p)))
            }
        }
        Msg::Grid(on) => k.own.prefs.set(|p| p.assets_list = !on),
        Msg::Folder(name) => {
            if !k.parts.shut.remove(&name) {
                k.parts.shut.insert(name);
            }
        }
        Msg::Insert(c) => {
            k.pop = None;
            deeds::insert(k, c, None)
        }
        Msg::Carry(c, at, false) => {
            k.pop = None;
            k.parts.carried = Some((c, at))
        }
        Msg::Carry(c, at, true) => {
            if k.parts.carried.take().is_some() {
                let stage = crate::Spots::of(k, cx.window()).stage;
                let over = |r: Option<kalka_ui::Rect>| r.is_some_and(|r| r.holds(at.0, at.1));
                let spots = crate::Spots::of(k, cx.window());
                if stage.holds(at.0, at.1) && !over(spots.left) && !over(spots.right) {
                    let to = k.now().edit.camera.to_canvas(at.0 - stage.x, at.1 - stage.y);
                    deeds::insert(k, c, Some(to))
                }
            }
        }
        Msg::NotCarried => k.parts.carried = None,
        Msg::Variables => k.panel = Some(crate::rail::Panel::Variables),
        Msg::Var(m) => vars::update(k, m, cx),
        Msg::Style(m) => styles::update(k, m),
        Msg::Theme => theme::open_new(k),
        Msg::NewTheme(m) => theme::update(k, m),
        Msg::Book(m) => books::update(k, m),
        Msg::Lint(m) => lint::update(k, m),
        Msg::Play(m) => play::update(k, m),
        Msg::Version(m) => versions::update(k, m, cx),
        Msg::Show(id) => {
            k.pop = None;
            deeds::show(k, id)
        }
    }
}

/// Keeps what a field ends with, when it is something else.
fn words(was: &str, to: impl Fn(String) -> Change + Clone + 'static) -> impl Fn(Edit) -> crate::Msg + Clone + 'static {
    let was = was.to_string();
    move |e| {
        crate::Msg::Parts(match e {
            Edit::Done(s) if s != was => Msg::Change(to(s)),
            _ => Msg::Typing,
        })
    }
}
