// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The documents of the Kalka server the person is signed in to, and its trash.
use crate::bell::Tone;
use super::{Msg, Place, msg};
use crate::settings::server as account;
use crate::when::date;
use crate::words::say;
use crate::{Kalka, files::may_edit, t};
use kalka_net::{Binned, Document, Net, Refused, Server};
use kalka_ui::theme::*;
use kalka_ui::{Align, Face, Icon, Press, Ui, bx, txt};
use std::sync::mpsc::Receiver;

/// Why the thing asked for was not done, and what is there now.
type Told = (Option<Refused>, Result<(Vec<Document>, Option<Vec<Binned>>), Refused>);

#[derive(Default)]
pub struct State {
    /// The server these are of.
    url: String,
    /// `None` until it answered once.
    pub documents: Option<Vec<Document>>,
    trash: Option<Vec<Binned>>,
    problem: Option<String>,
    /// What was asked, each with the server it was asked of.
    busy: Vec<(String, Receiver<Told>)>,
    /// Asked for while it was busy.
    again: bool,
    /// To erase for good, once the person says so.
    erase: Option<Binned>,
}

/// Asks for what the server has.
pub(crate) fn look(k: &mut Kalka) {
    if !k.home.server.busy.is_empty() {
        k.home.server.again = true;
        return;
    }
    ask(k, |_, _| Ok(()))
}
/// Does something there, then looks again.
fn ask(k: &mut Kalka, what: impl FnOnce(&Net, &Server) -> Result<(), Refused> + Send + 'static) {
    let Some(place) = k.server() else { return };
    let s = &mut k.home.server;
    if s.url != place.url {
        *s = State { url: place.url.clone(), ..State::default() }
    }
    k.looked_at(&place.url);
    let with_trash = has_trash(k);
    let url = place.url.clone();
    let told = k.apart(move || {
        // Without its key, the session is over for this computer.
        let Ok(server) = place.open() else { return (None, Err(Refused::Ended)) };
        let net = Net::new();
        let not_done = what(&net, &server).err();
        let seen = || Ok((server.documents(&net)?, with_trash.then(|| server.trash(&net)).transpose()?));
        (not_done, seen())
    });
    k.home.server.busy.push((url, told))
}
/// Whether the person sees the trash: those who only look do not.
fn has_trash(k: &Kalka) -> bool {
    k.server().is_some() && k.own.prefs.account.role != "viewer"
}

pub(super) fn woken(k: &mut Kalka) {
    let mut told = vec![];
    k.home.server.busy.retain(|(url, b)| match b.try_recv() {
        Ok(t) => {
            told.push((url.clone(), t));
            false
        }
        Err(e) => e == std::sync::mpsc::TryRecvError::Empty,
    });
    for (url, (not_done, seen)) in told {
        // The person may have gone to another one since.
        if k.home.server.url != url {
            continue;
        }
        if let Some(e) = not_done.filter(|e| !matches!(e, Refused::Ended)) {
            k.say_so(Tone::Wrong, if matches!(e, Refused::NotAllowed) { t("You can only look at this file.").into() } else { account::why(e) })
        }
        // Something else was done since: what is there then comes next.
        let last = k.home.server.busy.is_empty();
        match seen {
            Ok((documents, trash)) if last => {
                k.follow(&url, &documents.iter().map(|d| (d.id.as_str(), d.saved)).collect::<Vec<_>>());
                let s = &mut k.home.server;
                (s.documents, s.trash, s.problem) = (Some(documents), trash, None);
                if k.is_home() {
                    k.fill_shelf()
                }
            }
            Ok(_) => {}
            Err(Refused::Ended) => k.session_over(&url),
            Err(e) => k.home.server.problem = Some(account::why(e)),
        }
    }
    if k.home.server.busy.is_empty() && std::mem::take(&mut k.home.server.again) {
        look(k)
    }
}

pub(super) fn bin(k: &mut Kalka, id: String, name: String) {
    // Out of the list at once; it comes back if the server says no.
    if let Some(d) = &mut k.home.server.documents {
        d.retain(|d| d.id != id)
    }
    ask(k, move |net, s| s.bin(net, &id));
    k.say_so(Tone::Done, say("“{0}” is in the trash of the server.", &[&name]))
}
pub(super) fn restore(k: &mut Kalka, id: String) {
    if let Some(b) = &mut k.home.server.trash {
        b.retain(|b| b.id != id)
    }
    ask(k, move |net, s| s.restore(net, &id))
}
pub(super) fn ask_erase(k: &mut Kalka, id: Option<String>) {
    let s = &mut k.home.server;
    s.erase = id.and_then(|id| s.trash.as_ref()?.iter().find(|b| b.id == id).cloned())
}
pub(super) fn erase(k: &mut Kalka) {
    let Some(b) = k.home.server.erase.take() else { return };
    if let Some(all) = &mut k.home.server.trash {
        all.retain(|o| o.id != b.id)
    }
    ask(k, move |net, s| s.erase(net, &b.id))
}

impl State {
    /// The documents that are no branch of another, or of one that is not there.
    pub fn mains(&self) -> impl Iterator<Item = &Document> {
        let all = self.documents.as_deref().unwrap_or_default();
        all.iter().filter(|d| d.of.as_ref().is_none_or(|of| !all.iter().any(|o| o.id == *of)))
    }
    pub fn branches(&self, id: &str) -> impl Iterator<Item = &Document> {
        self.documents.as_deref().unwrap_or_default().iter().filter(move |d| d.of.as_deref() == Some(id))
    }
}
pub(super) fn can_bin(k: &Kalka, d: &Document) -> bool {
    may_edit(&k.own.prefs.account, d)
}

/// The place that is shown: without a server, or without its trash, another one stands in.
pub(super) fn shown(k: &Kalka) -> Place {
    match k.home.place {
        Place::Server | Place::Trash if k.own.prefs.account.url.is_empty() => Place::Home,
        Place::Trash if !has_trash(k) => Place::Server,
        p => p,
    }
}
pub(super) fn places<'a>(k: &'a Kalka) -> Vec<(Place, Icon, &'a str)> {
    let a = &k.own.prefs.account;
    if a.url.is_empty() {
        return vec![];
    }
    let mut all = vec![(Place::Server, Icon::Server, if a.server.is_empty() { t("Server") } else { a.server.as_str() })];
    if has_trash(k) {
        all.push((Place::Trash, Icon::Trash, t("Trash")))
    }
    all
}

/// What stands in the place of the documents: why there are none. `false` when there are some.
pub(super) fn instead<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) -> bool {
    let s = &k.home.server;
    if k.server().is_none() {
        note(ui, wide, t("Your session on this server ended. Sign in again."), "", Some((t("Sign in"), crate::Msg::SignedIn(Box::new(msg(Msg::Look))))));
        return true;
    }
    if let Some(p) = &s.problem {
        note(ui, wide, p, "", Some((t("Try again"), msg(Msg::Look))));
        if s.documents.is_none() {
            return true;
        }
        ui.space(20.0)
    }
    let none = match shown(k) {
        Place::Trash => s.trash.as_ref().map(Vec::is_empty),
        _ => s.documents.as_ref().map(Vec::is_empty),
    };
    match none {
        None => note(ui, wide, t("Looking…"), "", None),
        Some(true) if shown(k) == Place::Trash => note(ui, wide, t("The trash is empty"), t("What you delete from the server waits here for 30 days."), None),
        Some(true) => note(ui, wide, t("No files on this server yet"), t("The documents your team shares show here."), None),
        Some(false) => return false,
    }
    true
}
pub(super) fn note<'a>(ui: &mut Ui<'a, crate::Msg>, wide: f32, title: &str, more: &str, act: Option<(&'static str, crate::Msg)>) {
    ui.col("note", bx().w(wide).pad(24.0).gap(4.0).round(12.0).bg(CARD).align(Align::Center), |ui| {
        ui.text(title, txt(14.0).medium());
        if !more.is_empty() {
            ui.text(more, txt(14.0).color(INK_MUTED));
        }
        if let Some((words, m)) = act {
            ui.space(8.0);
            ui.text_button("act", words, true, m);
        }
    });
}

pub(super) fn trash<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    ui.row("head", bx().w(wide).h(36.0).mid(), |ui| {
        ui.text(t("Trash"), txt(24.0).face(Face::Display).line(30.0).fill());
    });
    ui.space(20.0);
    if instead(k, ui, wide) {
        return;
    }
    let day = |ms: i64| {
        let (y, m, d) = date((ms / 1000 + k.home.offset).div_euclid(86_400));
        format!("{y}-{m:02}-{d:02}")
    };
    ui.col("rows", bx().w(wide).gap(2.0), |ui| {
        for b in k.home.server.trash.iter().flatten() {
            let when = if b.by.is_empty() {
                say("Deleted on {0}. Erased for good on {1}.", &[&day(b.at), &day(b.until)])
            } else {
                say("Deleted by {0} on {1}. Erased for good on {2}.", &[&b.by, &day(b.at), &day(b.until)])
            };
            ui.row(b.id.as_str(), bx().fill_w().h(60.0).mid().gap(8.0).pads(14.0, 0.0, 10.0, 0.0).round(8.0).hover(HOVER), |ui| {
                ui.col("words", bx().fill_w(), |ui| {
                    ui.text(&b.name, txt(14.0).medium().line(20.0).fill());
                    ui.text(when, txt(13.0).color(INK_MUTED).line(18.0).fill());
                });
                ui.text_button("erase", t("Erase…"), false, msg(Msg::AskErase(Some(b.id.clone()))));
                ui.text_button("back", t("Restore"), false, msg(Msg::Restore(b.id.clone())));
            });
        }
    });
}

pub(super) fn window<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(b) = &k.home.server.erase else { return };
    let no = || msg(Msg::AskErase(None));
    let answers = vec![Press::new(t("Cancel"), no()), Press::new(t("Erase for good"), msg(Msg::Erase)).danger()];
    let words = t("It goes away for everyone on the server, with its versions. Nothing brings it back.");
    ui.question("erase", &say("Erase “{0}”?", &[&b.name]), words, no(), |ui| super::asked(k, ui, None), answers)
}
