// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! "Open from a URL", "Paste HTML" and "Import from Paper", in the sheet of Home that offers them. What answers, a site or the Paper app,
//! is asked on a thread of its own: it can be slow, and what the other documents wait for is not.
use super::desk::{self, Answer};
use super::{Kalka, State, m};
use crate::shell::Pop;
use crate::t;
use kalka_net::Net;
use kalka_ui::theme::*;
use kalka_ui::{Cx, Field, Icon, Key, Mods, Press, Ui, bx, title, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    Address,
    Html,
    /// The file open in the Paper app. Nothing to type: it is asked at once.
    Paper,
    Typed(String),
    Go,
    /// To the other ways, and what is being got is given up.
    Back,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Way {
    Address,
    Html,
    Paper,
}

/// Work on the network that ends when nobody waits for it any more.
struct Stops(Net);
impl Drop for Stops {
    fn drop(&mut self) {
        self.0.stop()
    }
}

/// What was asked for. It stays while the sheet is closed: what is typed is not lost.
#[derive(Default)]
pub(super) struct Web {
    pub way: Option<Way>,
    typed: String,
    /// The number of what is being got. What comes for another one was given up.
    waits: Option<u64>,
    asked: u64,
    /// Why the last one did not come.
    why: &'static str,
    /// The questions the Paper app is being asked: each counts for the person's plan there.
    net: Option<Stops>,
}

impl State {
    #[cfg(test)]
    pub(super) fn web_waits(&self) -> bool {
        self.web.waits.is_some()
    }
    /// It still waits for something, and it is `n`.
    fn got(&mut self, n: u64) -> bool {
        self.web.way.is_some() && self.web.waits.take_if(|w| *w == n).is_some()
    }
}

impl Kalka {
    pub(super) fn came(&mut self, n: u64, read: Result<Box<desk::Opened>, &'static str>) {
        // Nor does a document open over another one the person went to meanwhile.
        if !self.files.got(n) || !self.is_home() {
            return;
        }
        match read {
            Ok(o) => {
                self.pop = None;
                self.files.web = Web { asked: n, ..Web::default() };
                self.opened(String::new(), Ok(o))
            }
            Err(why) => self.files.web.why = why,
        }
    }
}

impl super::State {
    /// The next time, the ways to begin are shown first; what is on its way still comes.
    pub(crate) fn ways_shut(&mut self) {
        if self.web.waits.is_none() {
            self.web.way = None
        }
    }
}
pub(super) fn update(k: &mut Kalka, msg: Msg, cx: &mut Cx) {
    match msg {
        Msg::Address | Msg::Html | Msg::Paper => {
            let way = match msg {
                Msg::Html => Way::Html,
                Msg::Paper => Way::Paper,
                _ => Way::Address,
            };
            k.files.web = Web { way: Some(way), asked: k.files.web.asked, ..Web::default() };
            if !k.is_home() {
                k.go_home()
            }
            k.pop = Some(WAYS);
            cx.blur();
            if way == Way::Paper {
                update(k, Msg::Go, cx)
            }
        }
        Msg::Typed(s) => {
            k.files.web.typed = s;
            k.files.web.why = ""
        }
        Msg::Back => {
            k.files.web = Web { asked: k.files.web.asked, ..Web::default() };
            cx.blur()
        }
        Msg::Go => {
            let w = &mut k.files.web;
            let Some(way) = w.way else { return };
            if w.waits.is_some() || way != Way::Paper && w.typed.trim().is_empty() {
                return;
            }
            w.asked += 1;
            (w.waits, w.why) = (Some(w.asked), "");
            let (n, typed, net) = (w.asked, w.typed.clone(), Net::new());
            w.net = Some(Stops(net.clone()));
            // Whatever a page did to its reader, the sheet must hear of it.
            let read = move || match way {
                Way::Address => address(&typed),
                Way::Html => html(&typed),
                Way::Paper => kalka_paper::from_app(&net, kalka_paper::HERE).map(paper).map_err(|w| w.words()),
            };
            k.files.desk.aside(move || Answer::Came(n, std::panic::catch_unwind(std::panic::AssertUnwindSafe(read)).unwrap_or(Err(UNREAD))))
        }
    }
}

const UNREAD: &str = "Kalka could not read what is at this link.";

fn html(typed: &str) -> Result<Box<desk::Opened>, &'static str> {
    if kalka_paper::is_code(typed) {
        return kalka_paper::from_code(typed).map(paper).map_err(|w| w.words());
    }
    kalka_web::from_html(typed, "HTML").map(desk::Opened::new).map_err(|w| w.words())
}
fn paper(c: kalka_paper::Came) -> Box<desk::Opened> {
    let mut o = desk::Opened::new((c.doc, c.folder, c.added));
    o.told = Some(desk::Told::Paper { left: c.left, missing: c.missing });
    o
}
fn address(typed: &str) -> Result<Box<desk::Opened>, &'static str> {
    match kalka_web::from_address(typed, kalka_live::program().as_deref()).map_err(|w| w.words())? {
        kalka_web::Found::Page(d, f, a) => Ok(desk::Opened::new((d, f, a))),
        kalka_web::Found::File(name, bytes) => desk::read(&name, bytes).map_err(|_| UNREAD),
    }
}

fn head(ui: &mut Ui<crate::Msg>, name: &'static str) {
    ui.row("head", bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
        ui.small_button("back", Icon::ChevronLeft, false, crate::Msg::Files(super::Msg::Web(Msg::Back))).tip(t("Other ways to begin"), "");
        ui.text(t(name), title().fill());
    });
}

const WAYS: Pop = Pop::Home(crate::home::Pop::Ways);

/// One of the two is asked for: the sheet shows it instead of the ways.
pub(crate) fn is_asked(k: &Kalka) -> bool {
    k.files.web.way.is_some()
}
pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    let w = &k.files.web;
    let go = |m| crate::Msg::Files(super::Msg::Web(m));
    let busy = w.waits.is_some();
    if w.way == Some(Way::Paper) {
        ui.col("web", bx().w(wide).gap(10.0).pads(0.0, 0.0, 0.0, 4.0), |ui| {
            head(ui, "Import from Paper");
            let (words, ink) = if busy { ("Reading the file open in Paper…", INK_MUTED) } else { (w.why, INK) };
            ui.text(t(words), txt(13.0).line(18.0).color(ink).wrap().fill());
            if !busy {
                ui.foot(wide, vec![Press::new(t("Try again"), go(Msg::Go)).strong()])
            }
        });
        return;
    }
    let html = w.way == Some(Way::Html);
    let typed = |s| m(super::Msg::Web(Msg::Typed(s)));
    let (name, about, words) = match (html, busy) {
        (false, _) => ("Open from a URL", "A web page, or a link to a design file.", if busy { "Opening…" } else { "Open" }),
        (true, _) => ("Paste HTML", "Kalka turns it into layers you can edit: HTML with its styles, or React code with inline styles.", if busy { "Importing…" } else { "Import" }),
    };
    let none = busy || w.typed.trim().is_empty();
    let why = none.then(|| t(if busy { words } else { about }));
    let yes = Press::new(t(words), go(Msg::Go)).strong().off(why);
    ui.col("web", bx().w(wide).gap(10.0).pads(0.0, 0.0, 0.0, 4.0), |ui| {
        head(ui, name);
        if html {
            ui.col("box", bx().fill_w().h(130.0).pad(11.0).round(8.0).bg(FIELD), |ui| {
                ui.field("f", &w.typed, Field::new(txt(12.0).mono().line(17.0)).multi().auto().hint("<section class=\"hero\">…</section>").at(bx().fill().scroll())).on_text(typed).on_key(Key::Enter, Mods::CMD, go(Msg::Go)).on_key(Key::Esc, Mods::NONE, go(Msg::Back));
            });
            ui.foot(wide, vec![yes]);
        } else {
            ui.row("line", bx().fill_w().mid().gap(8.0), |ui| {
                ui.row("box", bx().fill().h(30.0).mid().pad_xy(12.0, 0.0).round(8.0).bg(FIELD), |ui| {
                    ui.field("f", &w.typed, Field::new(txt(13.0)).auto().hint("https://").at(bx().fill())).on_text(typed).on_key(Key::Enter, Mods::NONE, go(Msg::Go)).on_key(Key::Esc, Mods::NONE, go(Msg::Back));
                });
                ui.press("yes", yes);
            });
        }
        if !w.why.is_empty() {
            ui.text(t(w.why), txt(13.0).line(18.0).color(DANGER).wrap().fill());
        }
    });
}
