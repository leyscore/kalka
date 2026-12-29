// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A document of the server, open here and in the windows of others at the same time. The tab has the copy
//! this computer keeps, as any document of the server; the room joins it as soon as the server answers, and
//! from then on what each person does shows for all.
use crate::bell::Tone;
use super::clock;
use super::presence::{self, Presence};
use super::direct::Direct;
use super::sync::{self, End, Joined, Sync, Told};
use crate::server::Place;
use crate::files::Files;
use crate::{Kalka, Tab, t};
use kalka_doc::{Doc, Id};
use kalka_files::{Added, COMMENTS};
use kalka_notes::{Author, Op, read_list};
use kalka_peers::{Code, Ways};
use kalka_room::wire::{Peer, Queued};
use kalka_room::{Mirror, pack, unpack};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError};
use kalka_here::Instant;
use std::time::Duration;

/// What is done here goes to the others this often.
const PACE: Duration = Duration::from_millis(33);

/// How long the window waits, as it closes, for what was said to arrive.
const LAST: Duration = Duration::from_secs(5);

/// What the pictures of a document may weigh together, to go to who comes in a room without a server.
const PICTURES: usize = 96 << 20;

/// The room of a tab.
pub struct Room {
    pub url: String,
    pub id: String,
    /// `None` for a room between computers, without a server.
    place: Option<Place>,
    /// Such a room is found by it.
    pub code: Option<Code>,
    /// Others can find such a room.
    pub meets: bool,
    pub since: Instant,
    /// The pictures and fonts of the file, on their way to the others in such a room.
    pictures: Option<Receiver<Added>>,
    sync: Option<Sync>,
    /// `None` until the document came.
    mirror: Option<Mirror>,
    /// The document of the tab when the room was asked for: what was done to it since goes on.
    base: Option<(u64, kalka_files::Copy)>,
    /// What this computer kept of the room, to put away once all of it arrived.
    kept: Option<PathBuf>,
    pub looks: bool,
    pub online: bool,
    pub ended: Option<End>,
    /// The `rev` of the document the others know, and when they were told.
    said: u64,
    at: Instant,
    /// This person changed the document since its file was last sent.
    pub mine: bool,
    /// Pictures and fonts in the file that is on its way to the server.
    sending: Vec<Arc<str>>,
    typing: Option<Id>,
    /// Files the room says are only in the one the server keeps.
    files: Option<Receiver<Added>>,
    pending: Option<Receiver<Option<(Doc, Added)>>>,
    /// Comments of those who may only look, which no editor put in the document yet, over what it has.
    waiting: Vec<(Author, Vec<Op>)>,
    comments: Option<(Arc<str>, Arc<str>)>,
    /// Those put in the document here, to be told once the edits left.
    done: Vec<String>,
    pub me: Peer,
    pub presence: Presence,
}

/// Where what never arrived in the room of this copy is kept.
fn beside(copy: &Path) -> PathBuf {
    copy.with_extension("room")
}

impl Room {
    fn open(place: Place, id: String, t: &mut Tab, wake: kalka_canvas::Wake) -> Room {
        let kept = t.path.as_deref().map(beside).filter(|p| kalka_here::exists(&p));
        let had = kept.as_ref().and_then(|p| unpack(&kalka_here::fs::read(p).ok()?));
        let base = (t.edit.doc.rev(), t.care.copier.copy(&t.edit.doc));
        Room {
            url: place.url.clone(),
            sync: Some(Sync::open(place.clone(), id.clone(), had, wake)),
            id,
            place: Some(place),
            code: None,
            meets: true,
            since: Instant::now(),
            pictures: None,
            mirror: None,
            base: Some(base),
            kept,
            looks: false,
            online: false,
            ended: None,
            said: 0,
            at: Instant::now(),
            mine: false,
            sending: vec![],
            typing: None,
            files: None,
            pending: None,
            waiting: vec![],
            comments: None,
            done: vec![],
            me: Peer::new(),
            presence: Presence::default(),
        }
    }
    /// A room without a server, for the document of a tab: whoever has the code comes in.
    fn begin(code: Code, ways: Ways, t: &Tab, wake: kalka_canvas::Wake) -> Room {
        let by = sync::number();
        let (mirror, first) = Mirror::first(&t.edit.doc, by);
        let sync = Sync::direct(Direct::open(&code, ways, t.name(), Some((by, first)), wake));
        Room::between(code, sync, mirror, t.edit.doc.rev())
    }
    fn between(code: Code, sync: Sync, mirror: Mirror, said: u64) -> Room {
        Room {
            url: String::new(),
            id: String::new(),
            place: None,
            code: Some(code),
            meets: false,
            since: Instant::now(),
            pictures: None,
            sync: Some(sync),
            mirror: Some(mirror),
            base: None,
            kept: None,
            looks: false,
            online: true,
            ended: None,
            said,
            at: Instant::now(),
            mine: false,
            sending: vec![],
            typing: None,
            files: None,
            pending: None,
            waiting: vec![],
            comments: None,
            done: vec![],
            me: Peer::new(),
            presence: Presence::default(),
        }
    }
    /// The document is the room's now, whether or not the server answers at the moment.
    pub fn is_live(&self) -> bool {
        self.mirror.is_some() && self.ended.is_none()
    }
    /// All that was said is there.
    pub fn has_arrived(&self) -> bool {
        self.online && self.sync.as_ref().is_some_and(Sync::has_all)
    }
    /// What is there is known, and shown.
    pub(super) fn has_joined(&self) -> bool {
        self.mirror.is_some()
    }
    pub(super) fn mirror(&self) -> Option<&Mirror> {
        self.mirror.as_ref()
    }
    /// Tells the others where this person is, when that changed. Gives how long to wait when it is too soon.
    fn show_me(&mut self, who: &(String, u32, String), e: &kalka_edit::Editor, at: Option<(f32, f32)>) -> Option<Duration> {
        let (Some(m), Some(s), true) = (&self.mirror, &self.sync, self.online) else { return None };
        match self.presence.news(|after| presence::face(who, e, m, at, after)) {
            Ok(Some(b)) => s.face(&b),
            Ok(None) => {}
            Err(wait) => return Some(wait),
        }
        None
    }
    fn end(&mut self, e: End) {
        (self.online, self.ended) = (false, Some(e));
        (self.mirror, self.sync, self.base) = (None, None, None);
        self.presence = Presence::default()
    }
    /// Tells the others what was done here since the last time.
    fn say(&mut self, files: &Files, d: &Doc) {
        let (Some(m), Some(s)) = (&mut self.mirror, &self.sync) else { return };
        if self.looks || !self.online {
            return;
        }
        if self.said != d.rev() {
            // Pictures before the layers that show them.
            m.add_assets(files.added().into_iter().map(|(f, b)| (f.into(), b)));
            let all = m.changes(d);
            if !all.is_empty() {
                s.edits(&all);
                self.mine = true
            }
            (self.said, self.at) = (d.rev(), Instant::now())
        }
        if !self.done.is_empty() {
            s.comments_done(&std::mem::take(&mut self.done))
        }
    }
    /// The document closes. What did not arrive is kept beside its copy. `true` when the others have all of it.
    pub fn close(mut self, files: &Files, d: &Doc, copy: Option<&Path>, until: Option<Instant>) -> bool {
        self.say(files, d);
        if self.place.is_none() {
            // Everyone has the document. Nobody keeps the room.
            if let (Some(u), Some(s)) = (until, &self.sync) {
                s.flush(u);
            }
            return false;
        }
        let arrived = self.online && until.is_none_or(|u| self.sync.as_ref().is_some_and(|s| s.flush(u)));
        if let (Some(m), Some(copy)) = (&mut self.mirror, copy)
            && !arrived
            && !self.looks
        {
            m.changes(d);
            let _ = kalka_here::fs::write(beside(copy), pack(&m.whole(d), usize::MAX).concat());
        }
        arrived && self.is_live() && !self.looks
    }
}

/// What was saved of this copy did not all arrive in its room: it does when the document next opens, or
/// once the line is back.
pub(crate) fn is_behind(k: &Kalka, copy: &Path) -> bool {
    match k.room_at(copy) {
        Some(r) => !r.online,
        None => kalka_here::exists(&beside(copy)) && k.tabs.iter().all(|t| t.path.as_deref() != Some(copy)),
    }
}
/// The window closes: what was said gets a moment to arrive.
pub(crate) fn finish(k: &mut Kalka) {
    let until = Instant::now() + LAST;
    for t in &mut k.tabs {
        if let Some(r) = t.room.take() {
            r.close(&t.files, &t.edit.doc, t.path.as_deref(), Some(until));
        }
    }
}

/// What the person may only look at goes back to what it was.
fn undo_all(t: &mut Tab) -> bool {
    let any = !t.edit.doc.is_editing() && !t.edit.is_busy() && t.edit.typing().is_none() && t.edit.doc.can_undo();
    if any {
        while t.edit.doc.undo().is_some() {}
        t.edit.tidy()
    }
    any
}

impl Kalka {
    /// The room of the document of this copy, while there is one.
    pub(crate) fn room_at(&self, copy: &Path) -> Option<&Room> {
        self.tabs.iter().find(|t| t.path.as_deref() == Some(copy))?.room.as_ref().filter(|r| r.is_live())
    }
    fn room_at_mut(&mut self, copy: &Path) -> Option<&mut Room> {
        self.tabs.iter_mut().find(|t| t.path.as_deref() == Some(copy))?.room.as_mut().filter(|r| r.is_live())
    }
    /// The file of a room is on its way to the server.
    pub(crate) fn room_sends(&mut self, copy: &Path) {
        if let Some(r) = self.room_at_mut(copy) {
            r.mine = false;
            r.sending = r.mirror.as_ref().map(Mirror::assets).unwrap_or_default()
        }
    }
    /// It is there: the room no longer keeps the pictures it holds.
    pub(crate) fn room_sent(&mut self, copy: &Path) {
        if let Some(r) = self.room_at_mut(copy)
            && let Some(m) = &mut r.mirror
        {
            let sent = std::mem::take(&mut r.sending);
            m.in_file(|f| sent.iter().any(|s| **s == *f))
        }
    }

    /// The person signs out of the server: its rooms go on without them.
    pub(crate) fn leave_rooms(&mut self) {
        for t in &mut self.tabs {
            if let Some(r) = t.room.take_if(|r| r.place.is_some()) {
                r.close(&t.files, &t.edit.doc, t.path.as_deref(), None);
            }
        }
    }
    /// Opens the room of what a tab shows, when it is a document of the server the person is signed in to.
    fn enter_rooms(&mut self) {
        let Some(place) = self.server() else { return };
        for i in 0..self.tabs.len() {
            let t = &self.tabs[i];
            if t.room.is_some() || t.care.saving || !t.edit.doc.is_saved() || t.edit.is_busy() {
                continue;
            }
            let Some(p) = &t.path else { continue };
            // What waits to go without a room of its own asks the person first.
            if let Some(id) = self.copy_of(p).filter(|c| c.url == place.url && (!c.waits || kalka_here::exists(&beside(p)) || self.is_of_room(p))).map(|c| c.id.clone()) {
                self.enter(i, place.clone(), id)
            }
        }
    }
    /// Joins the room of a document, which this tab shows.
    pub(crate) fn enter(&mut self, i: usize, place: Place, id: String) {
        super::remarks::know(self, i);
        let wake = self.waker();
        let t = &mut self.tabs[i];
        t.room = Some(Room::open(place, id, t, wake))
    }

    /// For all open documents, at each frame. Gives the seconds until something is due.
    pub(crate) fn tend_rooms(&mut self, cx: &kalka_ui::Cx) -> Option<f32> {
        self.enter_rooms();
        let mut next: Option<f32> = None;
        let mut undone = false;
        let me = self.my_name();
        let who = (me.clone(), self.own.prefs.color % 8, self.own.prefs.seed.clone());
        // The pointer over the canvas before the person, and nowhere else.
        let seen = (!self.is_home() && !self.settings.is_open() && self.playing().is_none()).then_some(self.tab);
        let here = self.window();
        let stage = crate::Spots::of(self, cx.window()).stage;
        let (x, y) = cx.pointer();
        let mut soon = |s: Duration| next = Some(next.map_or(s.as_secs_f32(), |n: f32| n.min(s.as_secs_f32())));
        for (i, t) in self.tabs.iter_mut().enumerate() {
            let sight = t.panes.sight(stage);
            let Some(r) = t.room.as_mut().filter(|r| r.is_live()) else { continue };
            let at = (seen == Some(i) && sight.holds(x, y)).then_some((x - sight.x, y - sight.y));
            // Another window says where the person is in its own.
            if t.window == here
                && let Some(wait) = r.show_me(&who, &t.edit, at)
            {
                soon(wait)
            }
            // Texts of others wait while the person types in them.
            let typing = t.edit.typing();
            if r.typing != typing {
                if r.typing.is_some()
                    && let Some(m) = &mut r.mirror
                {
                    m.let_go(&mut t.edit.doc)
                }
                r.typing = typing
            }
            if r.looks {
                r.say_comments(&t.edit.doc, &me);
                undone |= undo_all(t);
                continue;
            }
            if r.said != t.edit.doc.rev() || !r.done.is_empty() {
                let left = PACE.saturating_sub(r.at.elapsed());
                if left.is_zero() {
                    r.say(&t.files, &t.edit.doc)
                } else {
                    soon(left)
                }
            }
        }
        if undone {
            self.notice = Some(t("You can only look at this file, and comment on it.").into())
        }
        next
    }

    pub(super) fn rooms_woken(&mut self) {
        for i in 0..self.tabs.len() {
            let Some(r) = &mut self.tabs[i].room else { continue };
            let told: Vec<Told> = r.sync.iter().flat_map(|s| s.told.try_iter()).collect();
            // Together: the document is written once.
            let mut edits = vec![];
            for x in told {
                match x {
                    Told::Edits(c) => edits.extend(c),
                    x => {
                        self.hear(i, std::mem::take(&mut edits));
                        self.told(i, x)
                    }
                }
            }
            self.hear(i, edits);
            self.take_missing(i);
            self.say_pictures(i);
            self.take_pending(i);
            let Some(r) = &mut self.tabs[i].room else { continue };
            if r.kept.is_some() && r.has_arrived() {
                r.kept.take().map(kalka_here::fs::remove_file);
            }
        }
    }
    fn told(&mut self, i: usize, what: Told) {
        let Some(r) = &mut self.tabs[i].room else { return };
        match what {
            Told::Doc(j) => return self.joined(i, *j),
            Told::Again(all) => {
                r.online = true;
                return self.hear(i, all);
            }
            Told::Edits(all) => return self.hear(i, all),
            Told::Looks(on) => {
                // May only look from now on: what they did while they could change it stays, and is no longer theirs
                // to take back.
                let newly = on && !r.looks && r.is_live();
                r.looks = on;
                if newly {
                    self.tabs[i].edit.doc.start_history()
                }
            }
            Told::Here(me, others) => {
                r.me = me;
                r.presence.here(others)
            },
            Told::Came(p) => r.presence.came(p),
            Told::Left(p) => r.presence.left(&p),
            Told::Face(p, b) => r.presence.heard(&p, &b),
            Told::Comment(q) => return self.comment_came(i, q),
            Told::Pending if r.looks || r.pending.is_some() => {}
            Told::Pending => {
                let (Some(place), id) = (r.place.clone(), r.id.clone()) else { return };
                let read = move || {
                    let (net, server) = (kalka_net::Net::new(), place.open().ok()?);
                    let (version, b) = server.pending(&net, &id).ok()??;
                    let (doc, _, added) = kalka_files::from_bytes("", &b).ok()?;
                    server.take_pending(&net, &id, &version).ok()?.then_some((doc, added))
                };
                let told = self.apart(read);
                if let Some(r) = &mut self.tabs[i].room {
                    r.pending = Some(told)
                }
            }
            Told::Compact(n) => {
                let t = &mut self.tabs[i];
                if let Some(r) = &mut t.room {
                    r.say(&t.files, &t.edit.doc);
                    if let (Some(m), Some(s)) = (&r.mirror, &r.sync) {
                        s.whole(n, &m.whole(&t.edit.doc))
                    }
                }
            }
            Told::Misses(to, known, mine) => {
                let t = &mut self.tabs[i];
                let Some(r) = &mut t.room else { return };
                r.say(&t.files, &t.edit.doc);
                if let (Some(m), Some(s)) = (&r.mirror, &r.sync) {
                    s.missed(to, mine, m.since(&t.edit.doc, &known))
                }
            }
            Told::Meets(on) => r.meets = on,
            Told::Away => {
                r.online = false;
                r.presence.here(vec![])
            }
            Told::Ended(e) => {
                let url = r.url.clone();
                let (was, looks) = (r.is_live(), r.looks);
                r.end(e);
                if e == End::SignedOut {
                    // Asked for again once the person signs in.
                    self.tabs[i].room = None;
                    return self.session_over(&url);
                }
                let words = match e {
                    // Its file still goes there.
                    _ if !was => return,
                    End::Gone => "“{0}” is no longer on the server. What you see is your copy of it.",
                    End::NotAllowed => "You can no longer open “{0}” on the server. What you see is your copy of it.",
                    End::Foreign if looks => "You can look at this file, not change it on the server. What you do stays in a copy.",
                    End::Foreign => "Someone opened “{0}” in an older Kalka. Your changes go there each time it is saved.",
                    _ => return,
                };
                self.say_and_keep(Tone::Hint, crate::words::say(words, &[&self.tabs[i].name()]))
            }
        }
    }
    /// The document of the room takes the place of the copy, with what was done meanwhile.
    fn joined(&mut self, i: usize, j: Joined) {
        let Joined { mut doc, mut mirror, added, mut first } = j;
        let t = &mut self.tabs[i];
        let Some(r) = &mut t.room else { return };
        let looks = r.looks;
        if let Some((rev, base)) = r.base.take()
            && !looks
            && rev != t.edit.doc.rev()
        {
            t.edit.stop();
            if let Ok(base) = base.open("", &Default::default()) {
                let mine = kalka_versions::compare_since(&base, &doc, &t.edit.doc);
                kalka_versions::bring(&mut doc, &t.edit.doc, &mine, None, "Edit");
                first.extend(mirror.changes(&doc));
                r.mine = true
            }
        }
        for (f, b) in added {
            if !t.files.has(&f) {
                t.files.add(&f, &b)
            }
        }
        if let Some(s) = &r.sync
            && !first.is_empty()
        {
            s.edits(&first)
        }
        let r = &mut self.tabs[i].room;
        if let Some(r) = r {
            (r.said, r.mirror, r.online) = (doc.rev(), Some(mirror), true)
        }
        self.replace_doc(i, doc);
        let t = &mut self.tabs[i];
        t.care.copier = Default::default();
        if looks { t.edit.doc.mark_saved() } else { t.edit.doc.mark_unsaved() }
        // Its copy follows by itself: closing asks nothing.
        t.care.auto |= !looks
    }
    /// What others did.
    fn hear(&mut self, i: usize, all: Vec<kalka_room::Change>) {
        if all.is_empty() {
            return;
        }
        let me = self.my_name();
        let t = &mut self.tabs[i];
        let Some(r) = t.room.as_mut().filter(|r| r.is_live()) else { return };
        if r.looks {
            // Written since the last frame: it would go with what waits.
            r.say_comments(&t.edit.doc, &me)
        }
        let Some(m) = &mut r.mirror else { return };
        let page = t.edit.body();
        if let Some((_, own)) = &r.comments {
            // Without what waits, which the room does not know.
            t.edit.doc.read_text_file(COMMENTS, own)
        }
        let typing = t.edit.typing();
        let got = m.apply(&mut t.edit.doc, &all, typing);
        for (f, b) in got.assets {
            t.files.add(&f, &b)
        }
        if let Some(p) = t.edit.doc.pages().iter().position(|p| p.body == page) {
            t.edit.page = p
        }
        t.edit.tidy();
        let missing = got.in_file.iter().any(|f| !t.files.has(f));
        if r.looks {
            r.comments = None;
            r.know_comments(&t.edit.doc);
            r.show_waiting(&mut t.edit.doc);
            t.edit.doc.mark_saved()
        } else {
            t.edit.doc.mark_unsaved()
        }
        if missing && r.files.is_none() {
            let (Some(place), id) = (r.place.clone(), r.id.clone()) else { return };
            let read = move || {
                let b = place.open().ok().and_then(|s| s.file(&kalka_net::Net::new(), &id).ok()?);
                b.and_then(|b| Some(kalka_files::from_bytes("", &b).ok()?.2)).unwrap_or_default()
            };
            let told = self.apart(read);
            if let Some(r) = &mut self.tabs[i].room {
                r.files = Some(told)
            }
        }
    }
    fn take_missing(&mut self, i: usize) {
        let t = &mut self.tabs[i];
        let Some(r) = &mut t.room else { return };
        if let Some(added) = came(&mut r.files) {
            for (f, b) in added.into_iter().filter(|(f, _)| !t.files.has(f)) {
                t.files.add(&f, &b)
            }
            if let Some(c) = &mut t.canvas {
                c.reload()
            }
        }
    }
    /// Those who come have them too.
    fn say_pictures(&mut self, i: usize) {
        let t = &mut self.tabs[i];
        let Some(r) = &mut t.room else { return };
        if let (Some(all), Some(m)) = (came(&mut r.pictures), &mut r.mirror) {
            m.add_assets(all.into_iter().map(|(f, b)| (f.into(), b)));
            // They are said although nobody changed the document.
            r.said = u64::MAX;
            r.say(&t.files, &t.edit.doc)
        }
    }
    /// Opens a room without a server for the document on screen.
    pub(super) fn open_direct(&mut self, code: Code) {
        let (ways, wake, i) = (self.ways.clone(), self.waker(), self.tab);
        let t = &mut self.tabs[i];
        // What is half typed is said with the rest.
        t.edit.stop();
        let mut room = Room::begin(code, ways, t, wake);
        let (copy, files) = (t.care.copier.copy(&t.edit.doc), t.files.clone());
        room.pictures = Some(self.apart(move || {
            let read = |f: &str| files.read(f);
            let Ok(all) = copy.open("", &Default::default()).and_then(|d| kalka_files::whole(&d, &read)) else { return Added::new() };
            let mut left = PICTURES;
            let mut fits = |b: &Vec<u8>| {
                let ok = b.len() <= left;
                left -= if ok { b.len() } else { 0 };
                ok
            };
            all.into_iter().filter(|(f, b)| (f.starts_with("assets/") || f.starts_with("fonts/")) && fits(b)).map(|(f, b)| (f, b.into())).collect()
        }));
        self.tabs[i].room = Some(room)
    }
    /// Someone's document came, from a room without a server: it is here as a new one, not saved yet.
    pub(super) fn enter_direct(&mut self, code: Code, sync: Sync, j: Joined) {
        let Joined { doc, mirror, added, .. } = j;
        let mut t = Tab::new(doc, None);
        for (f, b) in added {
            t.files.add(&f, &b)
        }
        t.edit.doc.mark_unsaved();
        t.room = Some(Room { meets: true, ..Room::between(code, sync, mirror, t.edit.doc.rev()) });
        self.add(t)
    }
    /// The document stays, for this person alone.
    pub(super) fn leave_direct(&mut self) {
        let t = self.now_mut();
        if t.room.as_ref().is_some_and(|r| r.code.is_some())
            && let Some(r) = t.room.take()
        {
            r.close(&t.files, &t.edit.doc, None, None);
        }
    }
    /// A version from outside takes the place of the document, for all. It can be undone.
    fn take_pending(&mut self, i: usize) {
        let t = &mut self.tabs[i];
        let Some(r) = t.room.as_mut().filter(|r| r.is_live()) else { return };
        if let Some(Some((new, added))) = came(&mut r.pending) {
            for (f, b) in added {
                t.files.add(&f, &b)
            }
            t.edit.stop();
            t.edit.doc.commit();
            sync::put(&mut t.edit.doc, &new);
            t.edit.tidy()
        }
    }

    /// Someone who may only look, or a client, wrote a comment.
    fn comment_came(&mut self, i: usize, q: Queued) {
        let me = self.my_name();
        let t = &mut self.tabs[i];
        let Some(r) = t.room.as_mut().filter(|r| r.is_live()) else { return };
        if r.looks {
            r.say_comments(&t.edit.doc, &me)
        }
        let by = Author { client: q.user.starts_with("client:"), name: q.name, ..Author::default() };
        let ops = kalka_notes::read_ops(&q.ops);
        let d = &mut t.edit.doc;
        if r.looks {
            r.waiting.push((by, ops));
            r.know_comments(d);
            r.show_waiting(d)
        } else {
            let mut all = read_list(&d.text_file(COMMENTS));
            if kalka_notes::apply_ops(&mut all, &ops, &by, clock()) {
                kalka_notes::write_threads(d, &all)
            }
            r.done.push(q.id)
        }
    }
}
/// What another thread brought, once.
fn came<T>(from: &mut Option<Receiver<T>>) -> Option<T> {
    let got = from.as_ref()?.try_recv();
    if !matches!(got, Err(TryRecvError::Empty)) {
        *from = None
    }
    got.ok()
}

/// For those who may only look: what they write goes to the server, which hands it to an editor.
impl Room {
    fn know_comments(&mut self, d: &Doc) {
        let now = d.text_file(COMMENTS);
        self.comments.get_or_insert_with(|| (now.clone(), now));
    }
    fn say_comments(&mut self, d: &Doc, me: &str) {
        self.know_comments(d);
        let now = d.text_file(COMMENTS);
        if let Some((_, shown)) = self.comments.as_mut().filter(|c| !Arc::ptr_eq(&c.1, &now)) {
            let ops = kalka_notes::ops_between(&read_list(shown), &read_list(&now), me);
            *shown = now;
            if let Some(s) = &self.sync {
                kalka_notes::write_ops(&ops).iter().for_each(|o| s.comment(o))
            }
            self.waiting.push((Author { name: me.into(), ..Author::default() }, ops))
        }
    }
    /// Shows what waits over what the document has. What it has by now no longer waits.
    fn show_waiting(&mut self, d: &mut Doc) {
        let Some((own, shown)) = &mut self.comments else { return };
        let mut all = read_list(own);
        self.waiting.retain(|(by, ops)| kalka_notes::apply_ops(&mut all, ops, by, clock()));
        d.read_text_file(COMMENTS, own);
        if !self.waiting.is_empty() {
            kalka_notes::write_threads(d, &all)
        }
        *shown = d.text_file(COMMENTS);
        d.mark_saved()
    }
}
