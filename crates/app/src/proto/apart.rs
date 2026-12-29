// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The preview in a window of its own: the app started once more, which only plays. This side gives it
//! the document through a pipe, and again a moment after each change; when the pipe closes, so does that
//! window. Nothing is written on the disk.
//!
//! A message is a line of JSON, then the bytes of the files it names, one after the other. Only files
//! that changed are sent again.
use crate::bell::Tone;
use super::present::{self, Msg, act, bar, stage};
use crate::files::Files;
use crate::{Kalka, t, words};
use kalka_canvas::Wake;
use kalka_doc::{Doc, Id, name};
use kalka_files::{Added, Copier, Copy, Folder};
use kalka_film::Show;
use kalka_proto::player;
use kalka_ui::{App, Cx, Key, Mods, Rect, Ui, bx};
use serde_json::{Value, json};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

/// The argument that starts the app as this window.
pub const FLAG: &str = "--play";
/// How long the document has to stay as it is before it is sent.
const SETTLE: f64 = 0.2;
/// How often the window that plays looks at what it waits for, in seconds.
const LOOK: f32 = 0.05;

#[derive(Clone, Default, PartialEq, Debug)]
struct Head {
    name: String,
    page: usize,
    /// The `data-kalka-id` of the screen it starts from.
    start: String,
    light: bool,
    language: String,
    /// Where the files that are not sent are.
    place: Option<PathBuf>,
    gone: Vec<String>,
    files: Vec<(String, usize)>,
}
impl Head {
    fn write(&self) -> Value {
        let place = self.place.as_ref().map(|p| p.to_string_lossy());
        json!({"name": self.name, "page": self.page, "start": self.start, "light": self.light, "language": self.language, "place": place, "gone": self.gone, "files": self.files})
    }
    fn read(v: &Value) -> Head {
        let word = |k: &str| v[k].as_str().unwrap_or_default().to_string();
        let size = |v: &Value| v.as_u64().unwrap_or(0) as usize;
        let list = |k: &str| v[k].as_array().into_iter().flatten();
        Head {
            name: word("name"),
            page: size(&v["page"]),
            start: word("start"),
            light: v["light"] == true,
            language: word("language"),
            place: v["place"].as_str().map(PathBuf::from),
            gone: list("gone").filter_map(|f| f.as_str().map(String::from)).collect(),
            files: list("files").filter_map(|f| Some((f[0].as_str()?.to_string(), size(&f[1])))).collect(),
        }
    }
}

// ---- the window of the document

struct News {
    head: Head,
    copy: Copy,
    folder: Folder,
    added: Added,
}

/// The other window, seen from here.
pub(super) struct Apart {
    of: Arc<Files>,
    page: usize,
    start: Id,
    copier: Copier,
    /// The document as last sent, and since when it is another one.
    sent: u64,
    since: Option<(u64, f64)>,
    to: Sender<News>,
}
impl Apart {
    /// `to` is where that window reads.
    pub fn new(k: &Kalka, start: Id, to: impl Write + Send + 'static) -> std::io::Result<Apart> {
        let (news, todo) = channel();
        kalka_here::thread::Builder::new().name("preview apart".into()).spawn(move || send(todo, to))?;
        let t = k.now();
        let mut a = Apart { of: t.files.clone(), page: t.edit.page, start, copier: Copier::default(), sent: 0, since: None, to: news };
        a.give(k);
        Ok(a)
    }
    /// `false` when that window is closed.
    fn give(&mut self, k: &Kalka) -> bool {
        let Some(t) = k.tabs.iter().find(|t| Arc::ptr_eq(&t.files, &self.of)) else { return false };
        let d = &t.edit.doc;
        (self.sent, self.since) = (d.rev(), None);
        let start = if d.has(self.start) { d.attr(self.start, name::KALKA_ID) } else { "" };
        let head = Head { name: t.name(), page: self.page, start: start.into(), light: k.light(), language: k.language().into(), ..Head::default() };
        let folder = self.of.place().unwrap_or_default();
        self.to.send(News { head, copy: self.copier.copy(d), folder, added: self.of.added() }).is_ok()
    }
}

fn send(todo: Receiver<News>, to: impl Write) {
    let mut to = std::io::BufWriter::new(to);
    let mut last = Added::new();
    while let Ok(mut n) = todo.recv() {
        // Only what it is now.
        while let Ok(later) = todo.try_recv() {
            n = later
        }
        let Ok(texts) = n.folder.texts(&n.copy) else { continue };
        let mut now = n.added;
        now.extend(texts.into_iter().map(|(f, b)| (f, b.into())));
        let new: Vec<_> = now.iter().filter(|(f, b)| last.get(*f).is_none_or(|o| !Arc::ptr_eq(o, b) && o != *b)).collect();
        n.head.files = new.iter().map(|(f, b)| (f.to_string(), b.len())).collect();
        n.head.gone = last.keys().filter(|f| !now.contains_key(*f)).cloned().collect();
        n.head.place = (!n.folder.is_nowhere()).then(|| n.folder.path.clone());
        let write = |to: &mut dyn Write| {
            serde_json::to_writer(&mut *to, &n.head.write())?;
            to.write_all(b"\n")?;
            for (_, b) in &new {
                to.write_all(b)?
            }
            to.flush()
        };
        if write(&mut to).is_err() {
            return;
        }
        last = now
    }
}

/// Opens that window, from a screen or from where the page starts.
pub(super) fn open(k: &mut Kalka, at: Option<Id>) {
    let Some(start) = present::start_of(k, at) else { return };
    present::leave(k);
    let made = std::env::current_exe().and_then(|e| Command::new(e).arg(FLAG).stdin(Stdio::piped()).spawn()).and_then(|mut child| {
        let pipe = child.stdin.take().ok_or(std::io::ErrorKind::BrokenPipe)?;
        // Waited for, or it would stay in the system's list after it closes.
        kalka_here::thread::Builder::new().name("preview".into()).spawn(move || child.wait())?;
        Apart::new(k, start, pipe)
    });
    match made {
        Ok(a) => k.proto.apart = Some(a),
        Err(_) => k.say_so(Tone::Wrong, t("The new window could not be opened.").into()),
    }
}
/// Before each frame: sends the document when it has changed. In how long to come back.
pub(super) fn follow(k: &mut Kalka, now: f64) -> Option<f32> {
    let mut a = k.proto.apart.take()?;
    let rev = k.tabs.iter().find(|t| Arc::ptr_eq(&t.files, &a.of))?.edit.doc.rev();
    if rev != a.sent && a.since.is_none_or(|s| s.0 != rev) {
        a.since = Some((rev, now))
    }
    let left = a.since.map(|s| s.1 + SETTLE - now);
    // Its window was closed when nobody reads any more: it is let go of.
    if left.is_some_and(|l| l <= 0.0) && !a.give(k) {
        return None;
    }
    let again = a.since.map(|_| left.unwrap_or(SETTLE).max(0.01) as f32);
    k.proto.apart = Some(a);
    again
}

// ---- the window that plays

/// A document that came, with the files its place lacks.
struct Came {
    head: Head,
    doc: Doc,
    files: Arc<Files>,
}

/// Reads until the other side closes.
fn receive(from: impl Read, to: Sender<Option<Came>>, wake: Wake) {
    let mut from = BufReader::new(from);
    let mut files = Added::new();
    let mut one = || -> std::io::Result<Came> {
        let mut line = String::new();
        if from.read_line(&mut line)? == 0 {
            return Err(std::io::ErrorKind::UnexpectedEof.into());
        }
        let head = Head::read(&serde_json::from_str(&line)?);
        for f in &head.gone {
            files.remove(f);
        }
        for (f, size) in &head.files {
            let mut b = vec![0; *size];
            from.read_exact(&mut b)?;
            files.insert(f.clone(), b.into());
        }
        let (doc, _, added) = kalka_files::from_files(&head.name, files.clone()).map_err(|e| std::io::Error::other(e.0))?;
        let place = head.place.as_ref().and_then(|p| Folder::look(p).ok());
        Ok(Came { doc, files: Arc::new(Files::new(place, added)), head })
    };
    loop {
        let came = one().ok();
        let last = came.is_none();
        if to.send(came).is_err() {
            return;
        }
        wake();
        if last {
            return;
        }
    }
}

struct Plays {
    head: Head,
    doc: Doc,
    show: Show,
}

/// The window that only plays.
pub struct Player {
    wake: Wake,
    from: Receiver<Option<Came>>,
    now: Option<Plays>,
    /// The document as it is now, until its screen is painted.
    next: Option<Plays>,
    over: Vec<Show>,
    /// The menu of the flows is open.
    open: bool,
}

impl Player {
    pub fn new(from: impl Read + Send + 'static, wake: Wake) -> Player {
        let (to, came) = channel();
        let w = wake.clone();
        // Reading a document goes as deep as its layers.
        let _ = kalka_here::thread::Builder::new().name("document".into()).stack_size(64 << 20).spawn(move || receive(from, to, w));
        Player { wake, from: came, now: None, next: None, over: vec![], open: false }
    }
    pub fn playing(&self) -> Option<(&Doc, &Show)> {
        self.now.as_ref().map(|p| (&p.doc, &p.show))
    }
    fn take(&mut self, c: Came) {
        let (d, page) = (&c.doc, c.head.page);
        let find = |id: &str| d.by_kalka_id(id).filter(|i| d.page_of(*i) == Some(page) && d.artboard_of(*i) == Some(*i));
        let Some(start) = find(&c.head.start).or_else(|| player::starts_at(d, page, &[])) else { return };
        let files = c.files.clone();
        let mut show = Show::new(d, page, start, Arc::new(move |f| files.data(f)), self.wake.clone());
        show.calm = kalka_sys::wants_calm();
        // It goes on from the screen it was on.
        let on = self.now.as_ref().map(|p| p.doc.attr(p.show.player.screen(), name::KALKA_ID));
        if let Some(on) = on.and_then(find).filter(|s| *s != start) {
            show.go_on(d, on)
        }
        words::speak(&c.head.language);
        let old = self.next.replace(Plays { head: c.head, doc: c.doc, show });
        self.over.extend(old.map(|o| o.show))
    }
}

impl App for Player {
    type Msg = Msg;

    fn view<'a>(&'a self, ui: &mut Ui<'a, Msg>) {
        let Some(p) = &self.now else { return };
        let (w, h) = ui.window();
        let at = Rect::new(0.0, 0.0, w, h);
        ui.stack("present", bx().fill().bg(present::behind(&p.doc, p.head.page)).clip(), |ui| {
            stage(ui, &p.doc, &p.show, at, None, |m| m);
            bar(ui, p.head.name.clone(), &p.doc, &p.show, at, self.open, |_| (), |m| m)
        });
    }
    fn update(&mut self, m: Msg, cx: &mut Cx) {
        if !matches!(m, Msg::Pointer(p) if p.act != kalka_ui::Act::Down) {
            self.open = false
        }
        match m {
            Msg::Leave => cx.quit(),
            Msg::Flows(open) => self.open = open,
            _ => {
                if let Some(p) = &mut self.now {
                    act(&mut p.show, &p.doc, m);
                    follow_address(&mut p.show)
                }
            }
        }
    }
    fn key(&mut self, key: Key, mods: Mods, _: bool, cx: &mut Cx) {
        let Some(p) = &mut self.now else { return };
        let taken = present::clip(&mut p.show, &p.doc, key, mods, cx) || p.show.keys(&p.doc, &super::codes(key, mods));
        follow_address(&mut p.show);
        if !taken && (key == Key::Esc || mods.cmd && key == Key::Char('w')) {
            cx.quit()
        }
    }
    fn before_frame(&mut self, gpu: &mut kalka_gfx::Gpu, cx: &mut Cx) -> bool {
        for mut s in self.over.drain(..) {
            s.clear(gpu)
        }
        let (view, scale, time) = (cx.window(), cx.scale(), cx.time());
        for p in [&mut self.now, &mut self.next].into_iter().flatten() {
            if let Some(s) = p.show.prepare(&p.doc, view, scale, time, gpu) {
                cx.again_in(s)
            }
            follow_address(&mut p.show)
        }
        // Nothing else asks for a frame here: on a Mac the window stayed empty until the pointer moved.
        if self.now.is_none() || self.next.is_some() {
            self.woken(cx);
            cx.again_in(LOOK)
        }
        if self.next.as_ref().is_some_and(|p| p.show.is_still()) {
            let old = std::mem::replace(&mut self.now, self.next.take());
            self.over.extend(old.map(|o| o.show));
            return true;
        }
        false
    }
    fn woken(&mut self, cx: &mut Cx) {
        while let Ok(c) = self.from.try_recv() {
            match c {
                Some(c) => self.take(c),
                None => cx.quit(),
            }
        }
    }
    fn title(&self) -> String {
        self.now.as_ref().map_or("Kalka".into(), |p| p.head.name.clone())
    }
    fn is_light(&self, system: bool) -> bool {
        self.now.as_ref().map_or(system, |p| p.head.light)
    }
}

/// Here there is nowhere to say that an address leads nowhere: it does nothing.
fn follow_address(s: &mut Show) {
    if let Some(a) = s.take_address() {
        kalka_sys::open_page(&a);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_ui::Harness;

    fn arrives(h: &mut Harness<Player>, name: &str) {
        h.until(|p| p.playing().is_some_and(|(d, s)| s.is_still() && d.layer_name(s.player.screen()) == name));
    }

    #[test]
    fn another_window_plays_the_document_and_follows_it() {
        let mut d = kalka_files::blank();
        let home = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 300.0, 400.0));
        let login = kalka_files::add_artboard(&mut d, 0, "Login", (400.0, 0.0, 300.0, 400.0));
        d.read_nodes(r##"<a data-kalka-name="Go" style="position:absolute;left:0;top:0;width:300px;height:400px;background:#ff0000"></a>"##, home);
        let go = d.layers(home).next().unwrap();
        let to = kalka_proto::links::id_of(&mut d, login);
        kalka_proto::model::write(&mut d, go, &[kalka_proto::model::Reaction::to(&to)]);
        d.start_history();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(crate::Tab::new(d, None));
        let (from, pipe) = std::io::pipe().unwrap();
        let mut h = Harness::new(Player::new(from, Arc::new(|| {})), 800.0, 600.0);
        if !h.open_gpu() {
            return;
        }
        k.proto.apart = Some(Apart::new(&k, home, pipe).unwrap());
        arrives(&mut h, "Home");
        assert!(h.sees("Previewing") && h.app.title() == k.now().name());
        h.click(400.0, 200.0);
        arrives(&mut h, "Login");

        // What changes there changes here, on the screen it was on.
        k.now_mut().edit.doc.read_nodes(r##"<div data-kalka-name="New"></div>"##, login);
        assert!(k.now().edit.doc.rev() > 0);
        k.now_mut().edit.doc.set_attr(login, name::KALKA_NAME, "Sign in");
        assert!(follow(&mut k, 10.0).is_some());
        assert_eq!(follow(&mut k, 10.5), None);
        assert_eq!(follow(&mut k, 11.0), None);
        arrives(&mut h, "Sign in");
        assert_eq!(h.app.now.as_ref().unwrap().doc.attr(h.app.now.as_ref().unwrap().show.player.start(), name::KALKA_NAME), "Home");

        // The document is closed: so is its window.
        k.tabs.clear();
        assert!(follow(&mut k, 12.0).is_none() && k.proto.apart.is_none());
        let from = &h.app.from;
        assert!(from.recv_timeout(std::time::Duration::from_secs(5)).is_ok_and(|c| c.is_none()))
    }
}
