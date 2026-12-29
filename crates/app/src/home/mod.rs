// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Home: what the person wants to draw, the ways to begin, and the documents they opened last. It stands
//! in the place of the document, and shows by itself when none is open.
//!
//! Everything that makes its look is in [`look`], to be changed in one place.
mod files;
mod folder;
pub(crate) mod pictures;
mod prompt;
mod server;
pub(crate) mod shelf;
pub(crate) use folder::asked;
mod storage;

use crate::files::There;
use crate::settings::side_row;
use crate::settings::storage::is_one;
use crate::{Command, Kalka, t, top_bar};
use kalka_files::Left;
use kalka_ui::theme::*;
use kalka_ui::{Align, Cx, Enter, Icon, Ui, bx, txt};
use std::path::{Path, PathBuf};

pub(crate) use pictures::add as attach;
pub(crate) use prompt::{Size, begin, field, frames, send};

/// Sizes in points, and times in seconds.
mod look {
    /// The request, the line under it and the recent documents.
    pub const WIDE: f32 = 760.0;
    /// The page of a place, and its documents when there is room for four in a row.
    pub const PLACE_WIDE: f32 = 1040.0;
    /// The least space over the title.
    pub const TOP: f32 = 28.0;
    pub const TITLE: f32 = 44.0;
    pub const TITLE_LINE: f32 = 55.0;
    pub const UNDER_TITLE: f32 = 24.0;
    /// The field: its words, then its buttons.
    pub const ASK_WORDS: f32 = 112.0;
    pub const ASK_MOST: f32 = 260.0;
    pub const ASK_FOOT: f32 = 30.0;
    pub const ASK_SIZE: f32 = 18.0;
    pub const ASK_PAD: (f32, f32) = (18.0, 16.0);
    pub const ASK_ROUND: f32 = 12.0;
    /// The line of ways to begin.
    pub const LINE: f32 = 36.0;
    pub const UNDER_LINE: f32 = 56.0;
    /// From the title to the middle of the first folders. In a small window the title goes up for them to show.
    pub const SHOWS: f32 = 470.0;
    /// The panel of the other ways.
    pub const WAYS: f32 = 620.0;
    /// The longest side of a sheet that shows a size, and the shortest.
    pub const SHEET: (f32, f32) = (52.0, 20.0);
    /// Between two folders, across and down.
    pub const GAPS: (f32, f32) = (20.0, 28.0);
    /// A folder's height for its width, and its parts.
    pub const FOLDER: f32 = 5.0 / 6.0;
    pub const TAB: (f32, f32) = (104.0, 15.0);
    pub const FRONT: f32 = 62.0;
    pub const FOLDER_ROUND: f32 = 12.0;
    /// How far the front leans, in degrees, how high the sheet rises, and in how long.
    pub const LEAN: f32 = 22.0;
    pub const RISE: f32 = 8.0;
    pub const OPENS_IN: f32 = 0.3;
    /// How light the back and the front are, in OKLCH: in the dark theme, then in the light one.
    pub const BACK_LIGHT: (f32, f32) = (0.36, 0.80);
    pub const FRONT_LIGHT: (f32, f32) = (0.42, 0.88);
    /// The strongest colour of a folder: it stays paper.
    pub const STRONGEST: f32 = 0.085;
}

/// What the page shows.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Place {
    #[default]
    Home,
    /// The documents of this computer.
    Local,
    /// Those of the Kalka server the person is signed in to, and what was deleted there.
    Server,
    Trash,
    /// Those of the team's storage.
    Storage,
}

/// The menus of Home.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Pop {
    /// The other ways to begin.
    Ways,
    /// What can be done with a document, by its place in the list.
    File(usize),
}

pub struct State {
    shown: bool,
    place: Place,
    /// What the person asks for. It stays while they look elsewhere.
    pub(crate) words: String,
    /// And what goes with it.
    pictures: pictures::Pictures,
    find: String,
    shelf: shelf::Shelf,
    copies: files::Copies,
    server: server::State,
    storage: storage::State,
    /// A draft just deleted. It goes for good with the next one, or when the app closes.
    binned: Option<Left>,
    /// Of the person's clock, in seconds.
    offset: i64,
}
impl Default for State {
    fn default() -> State {
        State { shown: false, place: Place::Home, words: String::new(), pictures: Default::default(), find: String::new(), shelf: Default::default(), copies: Default::default(), server: Default::default(), storage: Default::default(), binned: None, offset: kalka_sys::clock_offset() }
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    Show(Place),
    Words(String),
    /// What was typed goes to the AI.
    Ask,
    /// Pictures to go with it: from a dialog, or let go on the field, where another file opens.
    Attach,
    Let(Vec<PathBuf>),
    /// What is pasted in the field is no words.
    Paste,
    TakeOff(usize),
    /// The models, to connect one.
    Models,
    Begin(&'static Size),
    /// A way of the panel, which closes.
    Way(Box<crate::Msg>),
    Find(String),
    /// Rows rather than folders.
    Rows(bool),
    Open(PathBuf),
    /// Files let go on the page.
    Drop(Vec<PathBuf>),
    Duplicate(PathBuf),
    /// Takes a document off the list; the document stays where it is.
    Forget(PathBuf),
    ForgetAll,
    /// The same for a draft, by where its copy is.
    OpenDraft(PathBuf),
    /// A copy of the example that comes with the app.
    OpenExample,
    CopyDraft(PathBuf),
    Bin(PathBuf),
    Unbin,
    /// Asks the server again what it has.
    Look,
    /// A document of the server, by its id, with its name.
    OpenShared(String, String),
    /// The same of the storage: asks again, sets one up, opens a document.
    LookStored,
    SetStorage,
    OpenStored(String, String),
    BinShared(String, String),
    /// Of its trash.
    Restore(String),
    AskErase(Option<String>),
    Erase,
    Docs,
    /// The page of the Kalka Cloud the app is in.
    Console,
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Home(m)
}

impl State {
    pub(crate) fn see_home(&mut self) {
        self.place = Place::Home
    }
    pub(crate) fn words_mut(&mut self) -> &mut String {
        &mut self.words
    }
    /// It stays on screen though a document opens.
    /// Each window has its own.
    pub(crate) fn shown(&mut self) -> &mut bool {
        &mut self.shown
    }
    pub(crate) fn stay(&mut self) {
        self.shown = true
    }
    /// Keeps the pictures of the documents there.
    pub fn remember(&mut self, folder: &Path) {
        self.shelf.keep_in(folder.join("covers"))
    }
}

impl Kalka {
    /// Home is what the window shows, or what the settings cover.
    pub fn is_home(&self) -> bool {
        self.home.shown || self.here().next().is_none()
    }
    pub(crate) fn go_home(&mut self) {
        if let Some(t) = self.tabs.get_mut(self.tab) {
            t.edit.stop()
        }
        self.settings.close();
        self.pop = None;
        self.home.shown = true;
        self.look_for_drafts();
        self.fill_shelf()
    }
    pub(crate) fn leave_home(&mut self) {
        self.home.shown = false;
        self.drop_left()
    }
    /// The draft that was deleted goes for good.
    pub(crate) fn empty_bin(&mut self) {
        if let Some(l) = self.home.binned.take() {
            self.files.drafts.retain(|d| d.copy != l.copy);
            self.discard(l)
        }
    }
    /// Asks for the picture of the document a question is about.
    pub(crate) fn picture_of(&mut self, path: PathBuf) {
        if self.home.shelf.of(&path).is_none() {
            self.home.shelf.want(vec![path], self.waker())
        }
    }
    /// Asks for the pictures of the documents that are listed: one may have changed since.
    pub(crate) fn fill_shelf(&mut self) {
        let all: Vec<PathBuf> = files::listed(self).into_iter().map(|e| e.path.into()).collect();
        self.home.shelf.want(all, self.waker())
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Show(p) => {
            k.home.place = p;
            k.home.find.clear();
            match p {
                Place::Server | Place::Trash => server::look(k),
                Place::Storage => storage::look(k),
                Place::Home | Place::Local => {}
            }
            k.go_home()
        }
        Msg::Words(s) => k.home.words = s,
        Msg::Ask if k.welcome.is_open() => crate::welcome::send(k, cx),
        Msg::Ask => prompt::send(k),
        Msg::Attach => k.ask_pictures(),
        Msg::Let(all) => {
            let (pictures, others): (Vec<_>, Vec<_>) = all.into_iter().partition(|p| pictures::is_one(p));
            attach(k, pictures);
            others.iter().for_each(|p| k.open(p))
        }
        Msg::Paste => pictures::paste(k, cx, |all| msg(Msg::Let(all))),
        Msg::TakeOff(i) => k.home.pictures.remove(i),
        Msg::Models => crate::settings::open_at(k, crate::settings::Page::Models),
        Msg::Begin(s) => {
            k.pop = None;
            prompt::begin(k, s)
        }
        Msg::Way(m) => {
            k.pop = None;
            kalka_ui::App::update(k, *m, cx)
        }
        Msg::Find(s) => k.home.find = s,
        Msg::Rows(on) => k.own.prefs.set(|p| p.home_rows = on),
        Msg::Open(p) => k.open(&p),
        Msg::Drop(all) => all.iter().for_each(|p| k.open(p)),
        Msg::Duplicate(p) => {
            k.pop = None;
            files::duplicate(k, p)
        }
        Msg::Forget(p) => {
            k.pop = None;
            k.own.prefs.set(|s| s.recent.retain(|r| Path::new(&r.path) != p))
        }
        Msg::OpenDraft(p) => k.open_draft(&p),
        Msg::OpenExample => crate::welcome::sample::open(k),
        Msg::CopyDraft(p) => {
            k.pop = None;
            k.copy_draft(&p)
        }
        Msg::Bin(p) => {
            k.pop = None;
            k.empty_bin();
            k.home.binned = k.files.drafts.iter().find(|l| l.copy == p).cloned()
        }
        Msg::Unbin => k.home.binned = None,
        Msg::Look => server::look(k),
        Msg::OpenShared(id, name) => {
            k.pop = None;
            if let Some(p) = k.server() {
                k.open_shared(There::Server(p), id, name)
            }
        }
        Msg::LookStored => storage::look(k),
        Msg::SetStorage => crate::settings::storage::open(k, Some(msg(Msg::LookStored))),
        Msg::OpenStored(id, name) => {
            k.pop = None;
            if let Some(s) = k.storage() {
                k.open_shared(There::Storage(s), id, name)
            }
        }
        Msg::BinShared(id, name) => {
            k.pop = None;
            server::bin(k, id, name)
        }
        Msg::Restore(id) => server::restore(k, id),
        Msg::AskErase(id) => server::ask_erase(k, id),
        Msg::Erase => server::erase(k),
        Msg::ForgetAll => k.own.prefs.set(|p| p.recent.clear()),
        Msg::Console => (k.cloud.tells)(crate::cloud::Tells::Console),
        Msg::Docs => crate::commands::run(k, Command::Docs, cx),
    }
}

/// Reads what other threads did.
pub(crate) fn woken(k: &mut Kalka) {
    files::woken(k);
    server::woken(k);
    storage::woken(k);
    pictures::woken(k)
}
/// The person looks at what the place of this address has: the server, or the storage.
pub(crate) fn shows(k: &Kalka, url: &str) -> bool {
    k.is_home() && if is_one(url) { k.home.place == Place::Storage } else { matches!(k.home.place, Place::Server | Place::Trash) || k.home.place == Place::Home && crate::cloud::in_cloud() }
}
/// Asks that place again what it has.
pub(crate) fn look_at(k: &mut Kalka, url: &str) {
    if is_one(url) { storage::look(k) } else { server::look(k) }
}
pub fn windows<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    server::window(k, ui)
}
/// Gives the card the pictures that came.
pub(crate) fn before_frame(k: &mut Kalka, gpu: &mut kalka_gfx::Gpu) {
    k.home.shelf.give(gpu);
    k.home.pictures.give(gpu);
    k.agents.pictures.give(gpu)
}

const SIDE_W: f32 = 250.0;
const FOLDED_W: f32 = 52.0;

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let folded = k.own.prefs.folded;
    let side_w = if folded { FOLDED_W } else { SIDE_W };
    ui.col("home", bx().fill().bg(GROUND), |ui| {
        top_bar::home(k, ui);
        ui.row("main", bx().fill().pads(8.0, 0.0, 8.0, 8.0), |ui| {
            ui.row("sheet", bx().fill().bg(PANEL).border(LINE).round(12.0).pad(1.0), |ui| {
                ui.col("side", bx().w(side_w).fill_h().gap(2.0).pads(9.0, 12.0, 10.0, 12.0), |ui| side(k, ui, folded));
                ui.vline();
                let (w, h) = (ui.window().0 - 19.0 - side_w, ui.window().1 - crate::layout::TOP_H - 10.0);
                ui.stack("page", bx().fill().bg(PAGE).rounds([0.0, 11.0, 11.0, 0.0]).enter(Enter::From(0.0, 0.0, 0.0)), |ui| {
                    // Each place scrolls by itself, from its top.
                    let place = server::shown(k);
                    ui.stack(place as u8, bx().fill().scroll().justify(Align::Center), |ui| match place {
                        Place::Home => {
                            let wide = (w - 64.0).min(look::WIDE);
                            // A daily agent being made takes the room above.
                            let top = start(h, k.asks_ai());
                            let made = ui.ease("made", crate::agent::autos::is_at_home(k) as u8 as f32, 0.22);
                            let top = top + (top.min(48.0) - top) * made;
                            ui.col("in", bx().w(wide).align(Align::Center).pads(0.0, top, 0.0, 48.0), |ui| {
                                prompt::view(k, ui, wide);
                                crate::agent::autos::at_home(k, ui, look::UNDER_LINE);
                                crate::files::left(k, ui, wide);
                                files::view(k, ui, wide)
                            });
                        }
                        _ => {
                            let wide = (w - 64.0).min(look::PLACE_WIDE);
                            ui.col("in", bx().w(wide).pads(0.0, 40.0, 0.0, 48.0), |ui| if place == Place::Trash { server::trash(k, ui, wide) } else { files::view(k, ui, wide) });
                        }
                    });
                })
                .on_files(|f| msg(Msg::Drop(f)));
            });
        });
        top_bar::opening(k, ui)
    }).holds_window(crate::layout::TOP_H);
}

/// Where the title begins, for the field to be in the middle of the page.
fn start(page: f32, asks: bool) -> f32 {
    let half = look::TITLE_LINE + look::UNDER_TITLE + (look::ASK_WORDS + look::ASK_FOOT) / 2.0;
    if asks { (page / 2.0 - half).min(page - look::SHOWS).max(look::TOP).round() } else { (page * 0.14).max(look::TOP).round() }
}

fn side<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, folded: bool) {
    let fold = |ui: &mut Ui<'a, crate::Msg>| {
        let words = if folded { "Show the names" } else { "Only show icons" };
        ui.icon_button("fold", Icon::Sidebar, 32.0, false, crate::settings::fold()).tip(t(words), "");
    };
    if folded {
        fold(ui)
    }
    ui.row("where", bx().fill_w().h(if folded { 48.0 } else { 56.0 }).mid().gap(10.0).pads(if folded { 0.0 } else { 9.0 }, 0.0, 0.0, 8.0), |ui| {
        ui.tile(32.0);
        if !folded {
            let (name, place) = match k.server() {
                Some(_) => (k.own.prefs.account.server.as_str(), k.own.prefs.account.email.as_str()),
                None => ("Kalka", t(crate::settings::HERE)),
            };
            ui.col("words", bx().fill_w(), |ui| {
                ui.text(name, txt(15.0).semibold().line(20.0).fill());
                ui.text(place, txt(13.0).color(INK_MUTED).line(19.0).fill());
            });
            fold(ui)
        }
    });
    let place = server::shown(k);
    side_row(ui, "home", Icon::Home, t("Home"), place == Place::Home, folded, msg(Msg::Show(Place::Home)));
    if kalka_here::BROWSER {
        // A page has no folder, no server and no storage to show.
    } else if folded {
        ui.row("files", bx().fill_w().pad_xy(6.0, 8.0), |ui| ui.hline());
    } else {
        ui.row("files", bx().fill_w().h(38.0).pads(10.0, 13.0, 0.0, 0.0), |ui| {
            ui.text(t("Files"), txt(13.0).color(INK_MUTED).line(18.0));
        });
    }
    if !kalka_here::BROWSER {
        side_row(ui, "local", Icon::Monitor, t("Local files"), place == Place::Local, folded, msg(Msg::Show(Place::Local)));
    }
    for (p, icon, name) in server::places(k) {
        side_row(ui, if p == Place::Trash { "trash" } else { "server" }, icon, name, place == p, folded, msg(Msg::Show(p)));
    }
    if !kalka_here::BROWSER {
        side_row(ui, "storage", Icon::Cloud, t("Shared storage"), place == Place::Storage, folded, msg(Msg::Show(Place::Storage)));
    }
    ui.push();
    if crate::cloud::in_cloud() {
        side_row(ui, "console", Icon::Cloud, t("People and plan"), false, folded, msg(Msg::Console));
    }
    side_row(ui, "docs", Icon::Help, t("Documentation"), false, folded, msg(Msg::Docs));
    let me = ui.row("me", bx().fill_w().h(48.0).mid().gap(10.0).pads(if folded { 0.0 } else { 8.0 }, 0.0, 10.0, 0.0).round(8.0).hover(FIELD), |ui| {
        k.my_face(ui, 32.0);
        if !folded {
            ui.col("who", bx().fill_w(), |ui| {
                ui.text(k.my_name(), txt(14.0).medium().line(19.0).fill());
                ui.text(t("Account and settings"), txt(13.0).color(INK_MUTED).line(18.0).fill());
            });
            ui.icon(Icon::Chevron, 14.0, INK_MUTED);
        }
    });
    let me = me.on_click(crate::Msg::Do(Command::Settings));
    if folded {
        me.tip(t("Account and settings"), "");
    }
}
