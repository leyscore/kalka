// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Share: a document on the Kalka server for the team, its prototype behind a public link for a client, and
//! the way to the page for developers. Without a server, a room between the computers of those who have its code.
mod client;

use crate::bell::Tone;
use super::ago;
use super::direct::Direct;
use super::sync::{Sync, Told as Heard};
use crate::export::{Told, took};
use crate::files::There;
use crate::settings::server::why;
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, Tab, t};
use client::Shown;
use kalka_peers::Code;
use kalka_net::{Document, Net, Public, Refused, Server};
use kalka_ui::theme::*;
use kalka_ui::{Bx, Cx, Enter, Field, Float, Icon, Key, Mods, On, Press, Sign, Ui, bx, txt};
use std::collections::HashMap;
use kalka_here::Instant;
use std::time::Duration;

/// A link that follows its document shows it once nobody changed it for a while, or after a longer one when
/// somebody never stops.
const REST: Duration = Duration::from_secs(4);
const LONGEST: Duration = Duration::from_secs(30);
/// Before trying again when the server did not take it.
const AGAIN: Duration = Duration::from_secs(60);
/// How long a button says what it did.
const SAID: Duration = Duration::from_secs(2);

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum What {
    Id,
    /// The code of a room without a server.
    Room,
    Link,
    Code,
    Embed,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Open,
    /// The document goes on the server.
    Give,
    /// The others only look at it.
    Look(bool),
    /// The way to a document someone shared is asked for on Home, or no more.
    Ask,
    Leave,
    Joining(String),
    Join,
    /// The name others see is typed.
    Naming,
    Name(String),
    SignIn,
    /// The public link opens or closes.
    Public,
    Update,
    /// It follows the document, or no more.
    Live,
    Show,
    Copy(What),
    /// The prototype as one web page, on this computer.
    Alone,
    /// A room without a server opens for this document, or is left.
    Together,
    Part,
}
fn msg(m: Msg) -> crate::Msg {
    super::msg(super::Msg::Share(m))
}

#[derive(Default)]
pub struct State {
    /// The others will only look at the document that is about to go on the server.
    looks: bool,
    giving: Told<(u64, String, Result<String, Refused>)>,
    /// Why it did not go.
    not_given: Option<String>,
    /// The sheet of Home asks for the way to a document.
    asks: bool,
    typed: String,
    joining: Told<Result<Option<Document>, Refused>>,
    /// A room without a server that is being looked for.
    meeting: Option<Meeting>,
    not_joined: Option<String>,
    naming: bool,
    /// What is known of the documents of the server that are open, by their ids there.
    files: HashMap<String, File>,
    copied: Option<(What, Instant)>,
    alone: Told<Result<kalka_export::File, String>>,
}

struct Meeting {
    code: Code,
    sync: Sync,
    since: Instant,
    /// Someone who introduces answers.
    meets: bool,
}
/// Whoever is in a room is found by then, and their document is on its way.
const FOUND: Duration = Duration::from_secs(20);
/// A room just opened is not told to be out of reach yet.
const REACHED: Duration = Duration::from_secs(8);

#[derive(Default)]
struct File {
    doc: Option<Document>,
    public: Public,
    looking: Told<Result<(Option<Document>, Public), Refused>>,
    /// The public link is changing: what it is then, and whether it is to be copied.
    changing: Told<Result<Public, String>>,
    copies: bool,
    /// It began to change after it was looked at: what was seen then is of before.
    moved: bool,
    problem: Option<String>,
    pace: Option<Pace>,
}
/// What a public link last showed of a document that it follows.
struct Pace {
    sent: u64,
    seen: u64,
    first: Instant,
    last: Instant,
    /// Not before that.
    after: Option<Instant>,
}
impl Pace {
    fn new(rev: u64, now: Instant) -> Pace {
        Pace { sent: rev, seen: rev, first: now, last: now, after: None }
    }
    /// How long until the document is to be sent. `None` while the link shows it as it is.
    fn due(&mut self, rev: u64, now: Instant) -> Option<Duration> {
        if rev == self.sent {
            return None;
        }
        if rev != self.seen {
            if self.seen == self.sent {
                self.first = now
            }
            (self.seen, self.last) = (rev, now)
        }
        let at = (self.last + REST).min(self.first + LONGEST);
        Some(self.after.map_or(at, |a| a.max(at)).saturating_duration_since(now))
    }
}

/// The document in what someone pasted: its id, or an address that has it. What follows is left out.
fn id_in(typed: &str) -> Option<&str> {
    let s = typed.trim();
    let after = ["/share/", "/design/", "/rooms/", "/documents/", "&open="].iter().find_map(|m| s.split_once(m)).map_or(s, |p| p.1);
    let id = after.split(['?', '#', '/']).next()?;
    (id.len() == 32 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())).then_some(id)
}
fn embed(url: &str) -> String {
    format!("{url}/embed")
}
fn code(url: &str) -> String {
    format!(r#"<iframe src="{}" width="100%" height="640" style="border:0;border-radius:12px" allow="fullscreen" loading="lazy"></iframe>"#, embed(url))
}
/// The id on the server of what a tab shows, when it is there.
fn id_of(t: &Tab) -> Option<&str> {
    t.room.as_ref().filter(|r| r.is_live() && r.code.is_none()).map(|r| &*r.id)
}

impl Kalka {
    /// A call to the server, away from the window.
    fn call<T: Send + 'static>(&self, f: impl FnOnce(&Net, &Server) -> Result<T, Refused> + Send + 'static) -> Told<Result<T, Refused>> {
        let place = self.server()?;
        Some(self.apart(move || f(&Net::new(), &place.open().map_err(|_| Refused::Ended)?)))
    }
    /// The document on screen, when it is on the server: its id there, and what is known of it.
    fn share_file(&self) -> Option<(&str, Option<&File>)> {
        let id = id_of(self.tabs.get(self.tab)?)?;
        Some((id, self.people.share.files.get(id)))
    }
    /// What is known of the document of the tab, when it is on the server.
    fn shared_mut(&mut self, i: usize) -> Option<&mut File> {
        let id = id_of(&self.tabs[i])?.to_string();
        Some(self.people.share.files.entry(id).or_default())
    }
    fn is_followed(&self, t: &Tab) -> bool {
        t.path.as_ref().and_then(|p| self.copy_of(p)).is_some_and(|c| !c.follows.is_empty())
    }
    /// The public link of a tab's document follows this page of it. Empty, it follows nothing.
    fn follow_page(&mut self, i: usize, page: String) {
        if let Some(p) = self.tabs[i].path.clone() {
            self.change_copied(&p, |c| c.follows = page)
        }
    }
    /// Looks at what the server knows of the document on screen: others may have changed it.
    fn look_at_shared(&mut self) {
        let Some(id) = id_of(self.now()).map(String::from) else { return };
        let looking = self.call(move |net, s| {
            let public = match s.public(net, &id) {
                // One older than public links has none.
                Err(Refused::NotThere) => Ok(Public::default()),
                p => p,
            };
            Ok((s.document(net, &id)?, public?))
        });
        if let Some(f) = self.shared_mut(self.tab) {
            (f.looking, f.moved) = (looking, f.changing.is_some())
        }
    }
    fn write_alone(&mut self) {
        let t = self.now();
        let files = t.files.clone();
        match Shown::of(t, t.edit.page, std::sync::Arc::new(move |f| files.data(f))) {
            Some(s) => self.people.share.alone = self.apart_deep(move || s.alone()),
            None => self.notice = Some(t_(client::NO_FILE)),
        }
    }
    pub(crate) fn is_making_alone(&self) -> bool {
        self.people.share.alone.is_some()
    }
    /// Sends a page to the public link of a tab's document. `alone`: nobody asked for it now, and a link that
    /// someone closed stays closed.
    fn publish(&mut self, i: usize, page: usize, alone: bool) {
        let t = &self.tabs[i];
        let (Some(id), Some(place)) = (id_of(t).map(String::from), self.server()) else { return };
        let files = t.files.clone();
        let shown = Shown::of(t, page, std::sync::Arc::new(move |f| files.data(f)));
        let rev = t.edit.doc.rev();
        let Some(f) = self.shared_mut(i) else { return };
        f.problem = None;
        let Some(shown) = shown else {
            f.problem = Some(t_(client::NO_SCREEN));
            f.copies = false;
            // The page the link follows is gone, or empty.
            f.pace = Some(Pace::new(rev, Instant::now()));
            return;
        };
        f.pace = Some(Pace { after: f.pace.as_ref().and_then(|p| p.after), ..Pace::new(rev, Instant::now()) });
        let changing = self.apart_deep(move || {
            let server = place.open()?;
            let net = Net::new();
            if alone && server.public(&net, &id).map_err(not_changed)?.url.is_none() {
                return Ok(Public::default());
            }
            server.publish(&net, &id, shown.write()?).map_err(not_changed)
        });
        if let Some(f) = self.shared_mut(i) {
            (f.changing, f.moved) = (changing, true)
        }
    }
}
fn t_(words: &'static str) -> String {
    t(words).into()
}
fn not_changed(r: Refused) -> String {
    match r {
        Refused::Large => t_("This prototype is too large to share. Use smaller images, or fewer frames on this page."),
        Refused::NotAllowed => t_("You can no longer change this file there."),
        r => why(r),
    }
}

/// Before each frame, whatever is on screen: what the server answered, and links that follow their document.
pub fn follow(k: &mut Kalka, cx: &mut Cx) {
    if let Some((_, at)) = k.people.share.copied {
        match SAID.saturating_sub(at.elapsed()) {
            Duration::ZERO => k.people.share.copied = None,
            left => cx.again_in(left.as_secs_f32()),
        }
    }
    if let Some((tab, url, made)) = took(&mut k.people.share.giving) {
        given(k, tab, url, made)
    }
    match took(&mut k.people.share.alone) {
        Some(Ok(f)) => k.ask_export(f),
        Some(Err(e)) => k.say_so(Tone::Wrong, e),
        None => {}
    }
    if let Some(found) = took(&mut k.people.share.joining) {
        joined(k, found)
    }
    if k.pop == Some(Pop::Share)
        && let Some(r) = k.now().room.as_ref().filter(|r| r.code.is_some() && !r.meets)
        && let Some(left) = REACHED.checked_sub(r.since.elapsed())
    {
        cx.again_in(left.as_secs_f32() + 0.1)
    }
    met(k, cx);
    // The panel stays open while the document goes on the server, and then says what is there.
    if k.pop == Some(Pop::Share) && k.share_file().is_some_and(|f| f.1.is_none()) {
        k.look_at_shared()
    }
    let mut ended = false;
    let mut copy = None;
    let mut known = vec![];
    for (id, f) in &mut k.people.share.files {
        match took(&mut f.looking) {
            Some(Ok((doc, public))) => {
                f.doc = doc;
                if !f.moved {
                    known.push((id.clone(), public.url.is_some()));
                    f.public = public
                }
            }
            Some(Err(Refused::Ended)) => ended = true,
            _ => {}
        }
        match took(&mut f.changing) {
            Some(Ok(p)) => {
                if std::mem::take(&mut f.copies) {
                    copy = p.url.clone()
                }
                known.push((id.clone(), p.url.is_some()));
                f.public = p
            }
            Some(Err(e)) => {
                (f.problem, f.copies) = (Some(e), false);
                if let Some(p) = &mut f.pace {
                    // What it shows is not what was sent.
                    (p.sent, p.after) = (u64::MAX, Some(Instant::now() + AGAIN))
                }
            }
            None => {}
        }
    }
    if let Some(p) = k.server() {
        if !known.is_empty() {
            k.own.prefs.set(|s| {
                for (id, on) in known {
                    s.copied.iter_mut().filter(|c| c.id == id && c.url == p.url).for_each(|c| c.public = on)
                }
            })
        }
        if ended {
            k.session_over(&p.url)
        }
    }
    if let Some(url) = copy {
        cx.copy(&url);
        k.people.share.copied = Some((What::Link, Instant::now()))
    }
    let now = Instant::now();
    for i in 0..k.tabs.len() {
        let t = &k.tabs[i];
        let Some(id) = id_of(t).map(String::from).filter(|_| k.is_followed(t)) else { continue };
        if !t.room.as_ref().is_some_and(|r| r.online && !r.looks) {
            continue;
        }
        let (rev, busy) = (t.edit.doc.rev(), t.edit.is_busy() || t.edit.typing().is_some());
        let f = k.people.share.files.entry(id).or_default();
        let Some(due) = f.pace.get_or_insert_with(|| Pace::new(rev, now)).due(rev, now) else { continue };
        if !due.is_zero() {
            cx.again_in(due.as_secs_f32());
            continue;
        }
        if f.changing.is_some() {
            continue;
        }
        if busy {
            cx.again_in(0.5);
            continue;
        }
        let page = t.path.as_ref().and_then(|p| k.copy_of(p)).and_then(|c| t.edit.doc.pages().iter().position(|p| p.id == c.follows));
        match page {
            Some(p) => k.publish(i, p, true),
            None => k.follow_page(i, String::new()),
        }
    }
}

/// The server made a document for a tab: its copy is saved where the others of the server are, and goes.
fn given(k: &mut Kalka, tab: u64, url: String, made: Result<String, Refused>) {
    match made {
        Ok(id) => {
            // It may have been closed meanwhile.
            if let Some(i) = k.tabs.iter().position(|t| t.care.id == tab) {
                k.save_as_shared(i, url, id);
            }
        }
        Err(Refused::Ended) => {
            k.session_over(&url);
            crate::settings::server::open(k, Some(msg(Msg::Open)))
        }
        Err(e) => k.people.share.not_given = Some(why(e)),
    }
}
/// Looks whether the document of the room that is looked for came.
fn met(k: &mut Kalka, cx: &mut Cx) {
    let Some(m) = &mut k.people.share.meeting else { return };
    let mut found = None;
    while found.is_none()
        && let Ok(t) = m.sync.told.try_recv()
    {
        match t {
            Heard::Doc(j) => found = Some(j),
            Heard::Meets(on) => m.meets = on,
            // It takes the time it takes.
            Heard::Came(_) => m.since = Instant::now() + FOUND * 5,
            Heard::Left(_) => m.since = Instant::now(),
            _ => {}
        }
    }
    if let Some(j) = found
        && let Some(m) = k.people.share.meeting.take()
    {
        let s = &mut k.people.share;
        s.typed.clear();
        s.asks = false;
        if matches!(k.pop, Some(Pop::Share | WAYS)) {
            k.pop = None
        }
        return k.enter_direct(m.code, m.sync, *j);
    }
    let Some(m) = &k.people.share.meeting else { return };
    match FOUND.saturating_sub(m.since.elapsed()) {
        Duration::ZERO => {
            k.people.share.not_joined = Some(t_(if m.meets { "Nobody is in this room now. Ask whoever shared it to open the file." } else { NO_WAY }));
            k.people.share.meeting = None
        }
        left => cx.again_in(left.as_secs_f32()),
    }
}
const NO_WAY: &str = "The others can’t be reached. Check your connection, or share the file on a Kalka server.";
fn joined(k: &mut Kalka, found: Result<Option<Document>, Refused>) {
    let Some(p) = k.server() else { return };
    match found {
        Ok(Some(d)) => {
            let s = &mut k.people.share;
            s.typed.clear();
            // Nor does it open over another document the person went to meanwhile.
            if std::mem::take(&mut s.asks) && !k.is_home() {
                return;
            }
            if matches!(k.pop, Some(Pop::Share | WAYS)) {
                k.pop = None
            }
            k.open_shared(There::Server(p), d.id, d.name)
        }
        Ok(None) => k.people.share.not_joined = Some(t_(NO_FILE)),
        Err(Refused::Ended) => {
            k.session_over(&p.url);
            crate::settings::server::open(k, Some(msg(Msg::Join)))
        }
        Err(e) => k.people.share.not_joined = Some(why(e)),
    }
}
const WAYS: Pop = Pop::Home(crate::home::Pop::Ways);
const NO_FILE: &str = "No file has this link or ID on your server.";

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    // Home asks here too, with no document open.
    let writing = k.tabs.get(k.tab).is_some_and(|t| t.care.saving);
    let s = &mut k.people.share;
    match m {
        Msg::Alone => k.write_alone(),
        Msg::Open => {
            (s.naming, s.not_joined, s.not_given) = (false, None, None);
            s.files.values_mut().for_each(|f| f.problem = None);
            k.pop = Some(Pop::Share);
            k.look_at_shared()
        }
        Msg::Give => {
            if s.giving.is_some() || writing {
                return;
            }
            let (looks, tab, name) = (s.looks, k.now().care.id, k.now().name());
            let Some(place) = k.server() else { return };
            k.people.share.not_given = None;
            k.people.share.giving = Some(k.apart(move || {
                let make = || {
                    let (s, net) = (place.open().map_err(|_| Refused::Ended)?, Net::new());
                    let id = s.create(&net, &name)?.id;
                    if looks {
                        s.set_to_look(&net, &id, true)?
                    }
                    Ok(id)
                };
                let made = make();
                (tab, place.url, made)
            }))
        }
        Msg::Look(on) => {
            let Some(id) = id_of(k.now()).map(String::from) else {
                k.people.share.looks = on;
                return;
            };
            let Some(f) = k.shared_mut(k.tab) else { return };
            let (Some(d), None) = (&mut f.doc, &f.looking) else { return };
            // Shown at once; what the server says next is what is true.
            d.to_look = on;
            let public = f.public.clone();
            let looking = k.call(move |net, s| {
                s.set_to_look(net, &id, on)?;
                Ok((s.document(net, &id)?, public))
            });
            if let Some(f) = k.shared_mut(k.tab) {
                (f.looking, f.moved) = (looking, f.changing.is_some())
            }
        }
        Msg::Ask => {
            (s.asks, s.not_joined) = (true, None);
            k.pop = Some(WAYS);
            cx.blur()
        }
        Msg::Leave => {
            (s.asks, s.joining, s.meeting, s.not_joined) = (false, None, None, None);
            s.typed.clear();
            cx.blur()
        }
        Msg::Joining(w) => (s.typed, s.not_joined) = (w, None),
        Msg::Join => {
            if s.typed.trim().is_empty() || s.joining.is_some() || s.meeting.is_some() {
                return;
            }
            if s.asks {
                // Back from the page that signs in, the sheet is closed.
                k.pop = Some(WAYS)
            }
            if let Some(code) = Code::read(&s.typed) {
                // One this window is in already.
                if let Some(i) = k.tabs.iter().position(|t| t.room.as_ref().is_some_and(|r| r.code.as_ref() == Some(&code))) {
                    (k.people.share.asks, k.pop) = (false, None);
                    k.people.share.typed.clear();
                    return k.show_tab(i);
                }
                let sync = Sync::direct(Direct::open(&code, k.ways.clone(), String::new(), None, k.waker()));
                k.people.share.meeting = Some(Meeting { code, sync, since: Instant::now(), meets: false });
                return;
            }
            let Some(id) = id_in(&s.typed).map(String::from) else {
                s.not_joined = Some(t_(NO_FILE));
                return;
            };
            if k.server().is_none() {
                return crate::settings::server::open(k, Some(msg(Msg::Join)));
            }
            k.people.share.joining = k.call(move |net, s| s.document(net, &id))
        }
        Msg::Naming => s.naming = true,
        Msg::Name(n) => {
            s.naming = false;
            cx.blur();
            k.own.prefs.set(|p| p.name = n.trim().into())
        }
        Msg::SignIn => crate::settings::server::open(k, Some(msg(Msg::Open))),
        Msg::Public | Msg::Update | Msg::Live => {
            let (i, followed, place) = (k.tab, k.is_followed(k.now()), k.server());
            let page = k.now().edit.page;
            let of = k.now().edit.doc.pages()[page].id.clone();
            let Some(id) = id_of(k.now()).map(String::from) else { return };
            let Some(f) = k.shared_mut(i).filter(|f| f.changing.is_none()) else { return };
            match m {
                Msg::Public if f.public.url.is_some() => {
                    f.problem = None;
                    k.follow_page(i, String::new());
                    let changing = place.map(|p| {
                        k.apart(move || {
                            p.open()?.unpublish(&Net::new(), &id).map_err(not_changed)?;
                            Ok(Public::default())
                        })
                    });
                    if let Some(f) = k.shared_mut(i) {
                        (f.changing, f.moved) = (changing, true)
                    }
                }
                Msg::Live if followed => k.follow_page(i, String::new()),
                m => {
                    f.copies = matches!(m, Msg::Public);
                    if followed || matches!(m, Msg::Live) {
                        k.follow_page(i, of)
                    }
                    k.publish(i, page, false)
                }
            }
        }
        Msg::Show => {
            if let Some(url) = k.share_file().and_then(|f| f.1?.public.url.clone()) {
                (k.browse)(&url);
            }
        }
        Msg::Together => {
            let code = Code::new();
            cx.copy(&code.to_string());
            k.people.share.copied = Some((What::Room, Instant::now()));
            k.open_direct(code)
        }
        Msg::Part => k.leave_direct(),
        Msg::Copy(What::Room) => {
            if let Some(c) = k.now().room.as_ref().and_then(|r| r.code.as_ref()) {
                cx.copy(&c.to_string());
                k.people.share.copied = Some((What::Room, Instant::now()))
            }
        }
        Msg::Copy(what) => {
            let Some((id, f)) = k.share_file() else { return };
            let url = f.and_then(|f| f.public.url.as_deref()).unwrap_or_default();
            let words = match what {
                What::Id => crate::cloud::link(&k.own.prefs.account.url, id).unwrap_or_else(|| id.to_string()),
                What::Room => id.to_string(),
                What::Link => url.to_string(),
                What::Code => code(url),
                What::Embed => embed(url),
            };
            cx.copy(&words);
            k.people.share.copied = Some((what, Instant::now()))
        }
    }
}

// ---- the panel

type U<'a> = Ui<'a, crate::Msg>;

/// Asks for the prototype as one web page, on this computer.
pub fn alone() -> crate::Msg {
    msg(Msg::Alone)
}

/// The blue button of the bar, and what it opens.
pub fn button(k: &Kalka, ui: &mut U<'_>) {
    ui.stack("share-at", bx().h(30.0), |ui| {
        ui.text_button("share", t("Share"), true, msg(Msg::Open));
        opened(k, ui, Float::UnderRight(6.0), 64.0)
    });
}
/// The same in the bar of the preview, `look` being the one of its buttons.
pub fn quiet_button(k: &Kalka, ui: &mut U<'_>, look: Bx) {
    ui.stack("share-at", bx().h(28.0), |ui| {
        ui.row("share", look, |ui| {
            ui.icon(Icon::Share, 12.0, INK_LABEL);
            ui.text(t("Share"), txt(12.0).medium());
        })
        .on_click(msg(Msg::Open));
        opened(k, ui, Float::Above(16.0), 148.0)
    });
}
/// `less` is how much of the window's height it leaves.
fn opened(k: &Kalka, ui: &mut U<'_>, at: Float, less: f32) {
    if k.pop == Some(Pop::Share) {
        ui.popover("panel", at, bx().w(340.0).max_h(ui.window().1 - less).gap(22.0).pad(14.0), crate::Msg::Pop(None), |ui| ui.about("share", |ui| panel(k, ui)));
    }
}

fn note<'u, 'a>(ui: &'u mut U<'a>, words: impl Into<String>) -> On<'u, 'a, crate::Msg> {
    ui.text(words, txt(12.0).color(INK_MUTED).line(17.0).wrap().fill())
}
fn wrong(ui: &mut U<'_>, words: Option<&String>) {
    if let Some(w) = words {
        ui.row(("wrong", w), bx().fill_w().enter(Enter::From(0.0, -6.0, 0.0)), |ui| {
            ui.text(w.clone(), txt(12.0).color(DANGER).line(17.0).wrap().fill());
        });
    }
}
/// A button of the panel. One that does nothing now is faint.
fn press(ui: &mut U<'_>, key: &'static str, icon: Option<Icon>, words: &str, b: Bx, strong: bool, can: bool, m: Msg) {
    sign_or_press(ui, key, icon.map(Ok), words, b, strong, can, m)
}
/// The same, with a sign that draws itself for what was just done.
#[allow(clippy::too_many_arguments)]
fn sign_or_press(ui: &mut U<'_>, key: &'static str, icon: Option<Result<Icon, Sign>>, words: &str, b: Bx, strong: bool, can: bool, m: Msg) {
    let ink = if !can { INK_OFF } else if strong { kalka_ui::Ink::WHITE } else { INK };
    let b = b.h(28.0).center().gap(6.0).pad_xy(10.0, 0.0).round(6.0).bg(if strong && can { ACCENT } else { FIELD });
    let b = if can { b.hover(if strong { ACCENT_HOVER } else { FIELD_HOVER }) } else { b };
    let on = ui.row(key, b, |ui| {
        match icon {
            Some(Ok(i)) => _ = ui.icon(i, 14.0, ink),
            Some(Err(s)) => ui.sign_drawn("sign", s, 14.0),
            None => {}
        }
        ui.text(words, txt(13.0).medium().color(ink));
    });
    if can {
        on.on_click(msg(m));
    }
}
/// A button that says for a moment that it copied.
fn copies(k: &Kalka, ui: &mut U<'_>, what: What, icon: Icon, words: &str, b: Bx, strong: bool) {
    let done = k.people.share.copied.is_some_and(|c| c.0 == what);
    let key = match what {
        What::Id => "id",
        What::Room => "room",
        What::Link => "link",
        What::Code => "code",
        What::Embed => "embed",
    };
    sign_or_press(ui, key, Some(if done { Err(Sign::Done) } else { Ok(icon) }), if done { t("Copied") } else { words }, b, strong, true, Msg::Copy(what))
}
fn title(ui: &mut U<'_>, words: &str) {
    ui.text(words, txt(13.0).medium());
}

fn panel(k: &Kalka, ui: &mut U<'_>) {
    ui.col("team", bx().fill_w().gap(10.0), |ui| {
        ui.text(t("Share this file"), txt(14.0).semibold());
        match k.now().room.as_ref().filter(|r| r.is_live()) {
            Some(r) if r.code.is_some() => together(k, ui, r),
            Some(r) => on_server(k, ui, r),
            None => elsewhere(k, ui),
        }
    });
    let live = k.now().room.as_ref().is_some_and(|r| r.is_live());
    if !live {
        ui.col("join", bx().fill_w().gap(6.0), |ui| {
            title(ui, t("Open a file someone shared"));
            join_line(k, ui)
        });
    }
    if live && k.now().room.as_ref().is_some_and(|r| r.code.is_none()) {
        public(k, ui)
    }
    ui.row("developers", bx().fill_w().mid().gap(12.0), |ui| {
        ui.col("words", bx().fill_w(), |ui| title(ui, t("Prepare for developers")));
        ui.row("go", bx().h(28.0).center().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.text(t("Prepare"), txt(13.0).medium());
        })
        .on_click(crate::Msg::Do(crate::commands::Command::Prepare))
        .tip(t("Its screens, components, states and interactions on one page, with the code of each screen."), "");
    });
}

/// A document that is on no server.
fn elsewhere(k: &Kalka, ui: &mut U<'_>) {
    let s = &k.people.share;
    let a = &k.own.prefs.account;
    if k.server().is_none() {
        note(ui, t("On a Kalka server, your team works on this file with you, and a client opens its prototype from a link."));
        press(ui, "sign", Some(Icon::LogIn), t("Sign in to a server"), bx().fill_w(), true, true, Msg::SignIn);
    } else if a.role == "viewer" {
        note(ui, say("Your account on {0} only looks at files. An administrator can change that.", &[&a.server]));
    } else {
        who(ui, s.looks, &a.server, true);
        let waits = s.giving.is_some() || k.is_writing(k.tab) || k.now().path.as_ref().and_then(|p| k.copy_of(p)).is_some_and(|c| c.url == a.url);
        press(ui, "give", Some(Icon::Server), &say(if waits { "Saving on {0}…" } else { "Save on {0}" }, &[&a.server]), bx().fill_w(), true, !waits, Msg::Give);
        wrong(ui, s.not_given.as_ref());
    }
    ui.col("now", bx().fill_w(), |ui| press(ui, "together", None, t("Work together now"), bx().fill_w(), false, true, Msg::Together))
        .tip(t("Whoever has the room code edits this file with you while it is open, without a server. Everyone in the room can see the others’ IP address."), "");
    ui.row("me", bx().fill_w().mid().gap(10.0), |ui| {
        k.my_face(ui, 24.0);
        if s.naming {
            typed(ui, "name", &k.my_name(), Field::new(txt(13.0)).auto().select_all(), |f| {
                f.on_commit(|n| msg(Msg::Name(n)));
            });
        } else {
            ui.text(say("Others see you as {0}", &[&k.my_name()]), txt(13.0).wrap().fill());
            ui.row("change", bx().h(28.0).center().pad_xy(10.0, 0.0).round(6.0).hover(FIELD), |ui| {
                ui.text(t("Change"), txt(13.0).color(INK_LABEL));
            })
            .on_click(msg(Msg::Naming));
        }
    });
}
/// A field, whose changes the caller hears.
fn typed(ui: &mut U<'_>, key: &'static str, value: &str, f: Field, on: impl FnOnce(On<'_, '_, crate::Msg>)) {
    ui.row(key, bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| on(ui.field("f", value, f)));
}

/// Who may change the document, and for who may say it, the choice.
fn who(ui: &mut U<'_>, looks: bool, server: &str, may: bool) {
    let words = say(if looks { "Members of {0} only look at it, except who made it and the administrators." } else { "Members of {0} open it as their account lets them: a viewer only looks." }, &[&server]);
    if !may {
        note(ui, &words);
        return;
    }
    ui.col("who", bx().fill_w(), |ui| {
        ui.segments("role", |ui| {
            ui.segment("edit", t("Can edit"), !looks, msg(Msg::Look(false)));
            ui.segment("view", t("Can view"), looks, msg(Msg::Look(true)));
        });
    })
    .tip(words, "");
}

/// In a room without a server.
fn together(k: &Kalka, ui: &mut U<'_>, r: &super::room::Room) {
    let n = r.presence.others.len() + 1;
    let (ink, words) = if n > 1 {
        (kalka_ui::Ink::same(0x34c759ff), say("{0} people here", &[&n]))
    } else if !r.meets && r.since.elapsed() > REACHED {
        (INK_FAINT, t_(NO_WAY))
    } else {
        (INK_MUTED, t_("Nobody else is here yet"))
    };
    state(ui, ink, words);
    copies(k, ui, What::Room, Icon::Copy, t("Copy room code"), bx().fill_w(), true);
    press(ui, "part", None, t("Leave the room"), bx().fill_w(), false, true, Msg::Part);
}
fn state(ui: &mut U<'_>, ink: kalka_ui::Ink, words: String) {
    ui.row("state", bx().fill_w().gap(8.0), |ui| {
        ui.col("dot", bx().pads(0.0, 5.0, 0.0, 0.0), |ui| {
            ui.rect("d", bx().size(8.0, 8.0).round(4.0).bg(ink));
        });
        ui.text(words, txt(13.0).line(18.0).wrap().fill());
    });
}

fn on_server(k: &Kalka, ui: &mut U<'_>, r: &super::room::Room) {
    let a = &k.own.prefs.account;
    let n = r.presence.others.len() + 1;
    let (ink, words) = if !r.online {
        (INK_FAINT, t_("The server doesn’t answer. Your changes stay here and go there once it does."))
    } else if n > 1 {
        (kalka_ui::Ink::same(0x34c759ff), say("{0} people here, saved on {1}", &[&n, &a.server]))
    } else {
        (INK_MUTED, say("Saved on {0}", &[&a.server]))
    };
    state(ui, ink, words);
    let doc = k.people.share.files.get(&r.id).and_then(|f| f.doc.as_ref());
    if r.looks {
        note(ui, t("You can only look at this file, and comment on it."));
    }
    if let Some(d) = doc {
        who(ui, d.to_look, &a.server, a.role == "admin" || a.role == "editor" && d.by == a.id)
    }
    let words = if crate::cloud::in_cloud() { "Copy link" } else { "Copy file ID" };
    ui.col("id", bx().fill_w(), |ui| copies(k, ui, What::Id, Icon::Copy, t(words), bx().fill_w(), false)).tip(t("A teammate opens this file with it, from Home or from Share."), "");
}

fn join_line(k: &Kalka, ui: &mut U<'_>) {
    let s = &k.people.share;
    ui.row("line", bx().fill_w().gap(6.0), |ui| {
        typed(ui, "typed", &s.typed, Field::new(txt(13.0)).hint(t("Its link, ID or room code")), |f| {
            f.on_text(|w| msg(Msg::Joining(w))).on_key(Key::Enter, Mods::NONE, msg(Msg::Join));
        });
        press(ui, "go", None, t(if s.joining.is_some() || s.meeting.is_some() { "Opening…" } else { "Open" }), bx(), false, !s.typed.trim().is_empty() && s.joining.is_none() && s.meeting.is_none(), Msg::Join);
    });
    wrong(ui, s.not_joined.as_ref())
}
/// The same from Home, in the sheet that offers it, as a page or a piece of HTML is asked for there.
pub fn join<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    let s = &k.people.share;
    let busy = s.joining.is_some() || s.meeting.is_some();
    let (words, about) = (t(if busy { "Opening…" } else { "Open" }), t("They copy it from the Share button of the file."));
    let why = (busy || s.typed.trim().is_empty()).then_some(if busy { words } else { about });
    ui.col("join", bx().w(wide).gap(10.0).pads(0.0, 0.0, 0.0, 4.0), |ui| {
        ui.row("head", bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
            ui.small_button("back", Icon::ChevronLeft, false, msg(Msg::Leave)).tip(t("Other ways to begin"), "");
            ui.text(t("Open a file someone shared"), kalka_ui::title().fill());
        });
        ui.row("line", bx().fill_w().mid().gap(8.0), |ui| {
            ui.row("box", bx().fill().h(30.0).mid().pad_xy(12.0, 0.0).round(8.0).bg(FIELD), |ui| {
                ui.field("f", &s.typed, Field::new(txt(13.0)).auto().hint(t("Its link, ID or room code")).at(bx().fill()))
                    .on_text(|w| msg(Msg::Joining(w)))
                    .on_key(Key::Enter, Mods::NONE, msg(Msg::Join))
                    .on_key(Key::Esc, Mods::NONE, msg(Msg::Leave));
            });
            ui.press("yes", Press::new(words, msg(Msg::Join)).strong().off(why));
        });
        wrong(ui, s.not_joined.as_ref())
    });
}
/// An address of ours names a room: Home shows it, and the person says whether they go.
pub fn show_room(k: &mut Kalka, room: String) {
    k.go_home();
    let s = &mut k.people.share;
    (s.asks, s.not_joined, s.typed) = (true, None, room);
    k.pop = Some(WAYS)
}
pub fn ask_to_join() -> crate::Msg {
    msg(Msg::Ask)
}
/// The way to a shared document is asked for: the sheet of Home shows it instead of the ways.
pub fn is_joining(k: &Kalka) -> bool {
    k.people.share.asks
}

/// The link for people without an account.
fn public(k: &Kalka, ui: &mut U<'_>) {
    let file = k.share_file();
    let r = k.now().room.as_ref();
    let can = r.is_some_and(|r| r.is_live() && r.has_joined() && !r.looks);
    let f = file.and_then(|f| f.1);
    let url = f.and_then(|f| f.public.url.as_deref()).filter(|_| can);
    let changing = f.is_some_and(|f| f.changing.is_some());
    ui.col("public", bx().fill_w().gap(10.0), |ui| {
        ui.row("head", bx().fill_w().mid().gap(12.0), |ui| {
            ui.col("words", bx().fill_w().gap(2.0), |ui| {
                title(ui, t("Public link"));
                note(ui, match () {
                    () if changing && url.is_none() => t_("Sending the prototype…"),
                    () if can => return,
                    () => t_("Who may change this file can open one."),
                });
            });
            if can {
                ui.toggle("on", url.is_some() || changing && f.is_some_and(|f| f.copies), msg(Msg::Public)).tip(t("A client opens the prototype of this page in a browser, without an account, and comments on it."), "");
            }
        });
        if let (Some(url), Some(f)) = (url, f) {
            ui.row("link", bx().fill_w().gap(6.0).enter(Enter::From(0.0, -6.0, 0.0)), |ui| {
                ui.row("url", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).clip(), |ui| {
                    ui.text(url, txt(13.0).fill());
                });
                copies(k, ui, What::Link, Icon::Copy, t("Copy link"), bx(), true);
            });
            ui.col("sent", bx().fill_w().gap(10.0).enter(Enter::From(0.0, -6.0, 0.03)), |ui| {
                ui.row("two", bx().fill_w().gap(6.0), |ui| {
                    press(ui, "open", Some(Icon::LinkOut), t("Open"), bx().fill_w(), false, true, Msg::Show);
                    press(ui, "update", Some(Icon::Refresh), t(if changing { "Sending…" } else { "Update" }), bx().fill_w(), false, !changing, Msg::Update);
                });
                let said = f.public.comments;
                let words = if said > 0 { say("Last sent: {0}. Client comments: {1}", &[&ago(f.public.sent), &said]) } else { say("Last sent: {0}", &[&ago(f.public.sent)]) };
                note(ui, words);
            });
            ui.row("follow", bx().fill_w().mid().gap(12.0).enter(Enter::From(0.0, -6.0, 0.06)), |ui| {
                ui.col("words", bx().fill_w(), |ui| title(ui, t("Follow the file")));
                ui.toggle("on", k.is_followed(k.now()), msg(Msg::Live)).tip(t("Your changes are sent by themselves while the file is open here."), "");
            });
            ui.row("embed", bx().fill_w().gap(6.0).enter(Enter::From(0.0, -6.0, 0.09)), |ui| {
                copies(k, ui, What::Code, Icon::SourceCode, t("Embed code"), bx().fill_w(), false);
                copies(k, ui, What::Embed, Icon::Link, t("Embed link"), bx().fill_w(), false);
            })
            .tip(t("The code goes in a site or a document, the link where one asks for an address, such as Notion."), "");
        }
        wrong(ui, f.and_then(|f| f.problem.as_ref()))
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_by_its_id_or_an_address_that_has_it() {
        let id = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6";
        for typed in [id.to_string(), format!(" https://a.b/share/{id}?x=1 "), format!("https://a.b/design/{id}/my-shop?server=c"), format!("kalka://x/documents/{id}#p")] {
            assert_eq!(id_in(&typed), Some(id), "{typed}")
        }
        for typed in ["", "hello", "https://a.b/share/", &id[1..], &id.to_uppercase(), &format!("{id}0"), "https://a.b/share/../../../etc/passwd"] {
            assert_eq!(id_in(typed), None, "{typed}")
        }
    }
    #[test]
    fn a_link_waits_for_a_rest_but_not_for_ever() {
        let start = Instant::now();
        let at = |s: u64| start + Duration::from_secs(s);
        let mut p = Pace::new(1, start);
        assert_eq!(p.due(1, at(100)), None);
        assert_eq!(p.due(2, at(100)), Some(REST));
        assert_eq!(p.due(2, at(103)), Some(Duration::from_secs(1)));
        assert_eq!(p.due(2, at(104)), Some(Duration::ZERO));
        // Somebody who never stops.
        for s in 101..130 {
            assert_ne!(p.due(s, at(s)), Some(Duration::ZERO), "{s}")
        }
        assert_eq!(p.due(130, at(130)), Some(Duration::ZERO));
        p.after = Some(at(160));
        assert_eq!(p.due(130, at(130)), Some(Duration::from_secs(30)))
    }
}
