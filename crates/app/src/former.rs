// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the Kalka made before this one left on this computer. Its settings are taken by themselves at the first launch.
//! Its keys wait for the person's yes, in the first questions or in the settings, since the system may ask for theirs.
//! So do its conversations and its libraries, in the settings, since there may be a lot to read.
use crate::settings::links;
use crate::{Kalka, t};
use kalka_prefs::{Former, FormerVersion, FormerWork, SealedKey};
use kalka_canvas::STACK;
use kalka_parts::library::{self, Asset, Info, Shelf};
use serde_json::Value;
use kalka_sys::former::Opener;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Ui, bx, txt};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::mpsc::{Receiver, TryRecvError};

#[derive(Default)]
pub struct State {
    folder: PathBuf,
    /// Those that could be of use here.
    keys: Arc<Vec<SealedKey>>,
    looking: Option<Receiver<Vec<SealedKey>>>,
    taking: Option<Receiver<Taken>>,
    /// It kept conversations or libraries.
    has_work: bool,
    /// They are on their way here.
    bringing: Option<(Receiver<Brought>, Arc<Far>)>,
    /// The conversations that came were given to the open documents.
    given: bool,
    /// Some of them could not be read the last time.
    lost: bool,
    /// Why some of them are not here.
    problem: Option<String>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Take,
    /// They stay where they are, and are not offered again.
    Leave,
    /// The same for its conversations and its libraries.
    Bring,
    Stop,
    LeaveWork,
}

/// How far they are, between the thread that brings them and the window.
#[derive(Default)]
struct Far {
    some: AtomicUsize,
    /// The conversations are all here.
    talks: AtomicBool,
    stop: AtomicBool,
}

/// What came of taking them.
struct Taken {
    /// The names of those that are here now.
    names: Vec<String>,
    /// The places of those that could not be read.
    missed: Vec<usize>,
    /// What the system's store of this app said, or that of the other, for the diary.
    why: Option<String>,
    /// This app cannot keep a key.
    stuck: bool,
}

/// What came of bringing its work.
#[derive(Default)]
struct Brought {
    talks: usize,
    libraries: usize,
    /// What could not be brought, for the diary.
    missed: Vec<String>,
}

impl Kalka {
    /// Looks in its folder. `new`: this app has nothing of its own yet, and takes its settings. That is before the
    /// window opens, as one's own settings are; after that, another thread looks for the keys.
    pub fn look_at_former(&mut self, folder: PathBuf, new: bool) {
        self.former = State { folder: folder.clone(), has_work: FormerWork::is_in(&folder), ..State::default() };
        if new && let Some(f) = Former::read(&folder) {
            self.own.prefs.set(|p| f.give(p));
            self.former.keys = Arc::new(f.keys(&self.own.prefs));
            if let Some(photo) = f.photo() {
                self.photo.take_from(move || Ok(photo), self.own.disk.clone())
            }
            self.take_layout();
            self.log("App", "The settings of the former Kalka were taken", "", false)
        } else if !new && !self.own.prefs.former_keys_done {
            let prefs = self.own.prefs.clone();
            self.former.looking = Some(self.apart(move || Former::read(&folder).map(|f| f.keys(&prefs)).unwrap_or_default()))
        }
    }
    /// Brings its conversations and its libraries. Only the person asks for it: there may be a lot, and a launch that
    /// did it by itself once took all the memory of a computer.
    fn bring_work(&mut self) {
        let Some(home) = self.own.disk.place().map(PathBuf::from).filter(|_| self.former.bringing.is_none()) else { return };
        // What it was writing is on the disk before anything is put beside.
        crate::agent::settle_kept(self);
        let far = Arc::new(Far::default());
        let (from, on, wake) = (self.former.folder.clone(), far.clone(), self.waker());
        let (tell, told) = std::sync::mpsc::channel();
        let work = move || {
            let _ = tell.send(bring(&from, &home, &on, &|| wake()));
            wake()
        };
        if kalka_here::thread::Builder::new().name("former work".into()).stack_size(STACK).spawn(work).is_ok() {
            (self.former.bringing, self.former.lost) = (Some((told, far)), false)
        }
    }
    /// The conversations of before are being put beside those of here.
    pub(crate) fn waits_for_former(&self) -> bool {
        self.former.bringing.as_ref().is_some_and(|b| !b.1.talks.load(Relaxed))
    }
    /// There are conversations or libraries to offer.
    pub fn has_former_work(&self) -> bool {
        self.former.has_work && !self.own.prefs.former_work_done
    }
    /// There are keys to offer, in place of which the person gave none since.
    pub fn has_former_keys(&self) -> bool {
        !self.own.prefs.former_keys_done && self.former.keys.iter().any(|s| self.is_missed(s))
    }
    fn is_missed(&self, s: &SealedKey) -> bool {
        s.names.iter().any(|n| !self.has_key(n))
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Leave => k.own.prefs.set(|p| p.former_keys_done = true),
        Msg::LeaveWork => k.own.prefs.set(|p| p.former_work_done = true),
        Msg::Bring => k.bring_work(),
        Msg::Stop => {
            if let Some((_, far)) = &k.former.bringing {
                far.stop.store(true, Relaxed)
            }
        }
        Msg::Take if k.former.taking.is_some() => {}
        Msg::Take => {
            k.former.problem = None;
            let (keys, folder, secrets) = (k.former.keys.clone(), k.former.folder.clone(), k.secrets.clone());
            // One given since stays.
            let there = k.own.prefs.keys.clone();
            k.former.taking = Some(k.apart(move || {
                let mut all = Taken { names: vec![], missed: vec![], why: None, stuck: false };
                let sealed: Vec<&[u8]> = keys.iter().flat_map(|k| &k.sealed).map(|s| &s[..]).collect();
                let opener = Opener::ask(&folder, &sealed).map_err(|e| all.why = Some(e.to_string())).ok();
                for (i, s) in keys.iter().enumerate() {
                    let parts: Option<Vec<String>> = opener.as_ref().and_then(|o| s.sealed.iter().map(|s| o.open(s)).collect());
                    let Some(parts) = parts else {
                        all.missed.push(i);
                        continue;
                    };
                    let key = parts.join("\n");
                    for n in s.names.iter().filter(|n| !there.contains(n)) {
                        match secrets.write(n, Some(&key)) {
                            Ok(()) => all.names.push(n.clone()),
                            Err(e) => (all.why, all.stuck) = (Some(e.to_string()), true),
                        }
                    }
                }
                all
            }))
        }
    }
}

/// Nothing is ever written in its folder. What is here already stays as it is.
fn bring(from: &Path, home: &Path, far: &Far, wake: &dyn Fn()) -> Brought {
    let mut out = Brought::default();
    let goes = || !far.stop.load(Relaxed);
    let work = FormerWork::open(from);
    if let Some(work) = &work {
        for (path, talks) in work.talks(crate::agent::MOST_KEPT, &goes) {
            if !goes() {
                break;
            }
            match crate::agent::add_kept(home, &path, talks) {
                Ok(n) => out.talks += n,
                Err(e) => out.missed.push(format!("{}: {e}", path.display())),
            }
        }
    }
    far.some.store(out.talks, Relaxed);
    far.talks.store(true, Relaxed);
    wake();
    let Some(work) = work else { return out };
    let shelf = Shelf::new(home.join("libraries"));
    let lost = work.libraries(&|library, id| shelf.has(library, id), &mut |v| {
        let info = info_of(&v);
        let name = info.name.clone();
        let made = kalka_fig::read_scene(&name, &v.graph, &v.bytes).and_then(|(d, files)| library::adopt(&d, info, &files).map_or_else(|| Err(kalka_files::Bad("nothing in it could be read".into())), |v| shelf.put(&v)));
        match made {
            Ok(()) => out.libraries += 1,
            Err(e) => out.missed.push(format!("{name}: {e}")),
        }
        far.some.store(out.talks + out.libraries, Relaxed);
        wake();
        goes()
    });
    if lost > 0 {
        out.missed.push(format!("{lost} versions of libraries that could not be read"))
    }
    out
}
fn info_of(v: &FormerVersion) -> Info {
    let word = |v: &Value, k: &str| v[k].as_str().unwrap_or("").to_string();
    let m = &v.manifest;
    let one = |a: &Value| Asset { key: word(a, "key"), set: a["type"] == "COMPONENT_SET", name: word(a, "name"), note: word(a, "description"), source: word(a, "sourceNodeId"), hash: String::new() };
    Info { library: word(m, "libraryId"), id: word(m, "revisionId"), previous: word(m, "previousRevisionId"), name: word(m, "name"), about: word(m, "description"), at: v.at, assets: m["assets"].as_array().into_iter().flatten().map(one).collect() }
}

pub fn woken(k: &mut Kalka) {
    if k.former.bringing.is_some() && !k.waits_for_former() && !std::mem::replace(&mut k.former.given, true) {
        crate::agent::read_kept_again(k)
    }
    let brought = k.former.bringing.as_ref().and_then(|l| match l.0.try_recv() {
        Ok(b) => Some(b),
        Err(TryRecvError::Empty) => None,
        Err(TryRecvError::Disconnected) => Some(Brought { missed: vec!["It stopped before the end".into()], ..Brought::default() }),
    });
    if let Some(b) = brought {
        let stopped = k.former.bringing.take().is_some_and(|b| b.1.stop.load(Relaxed));
        (k.former.given, k.former.lost) = (false, !b.missed.is_empty());
        // Until then it is offered: what is here already is passed over.
        if !stopped && b.missed.is_empty() {
            k.own.prefs.set(|p| p.former_work_done = true)
        }
        if b.talks + b.libraries + b.missed.len() > 0 {
            k.log("App", "The work of the former Kalka", &format!("{} conversations, {} versions of libraries. {}", b.talks, b.libraries, b.missed.join(". ")), !b.missed.is_empty())
        }
        if b.libraries > 0 {
            k.parts.books.look_again()
        }
    }
    if let Some(keys) = k.former.looking.as_ref().and_then(|l| l.try_recv().ok()) {
        (k.former.keys, k.former.looking) = (Arc::new(keys), None)
    }
    let Some(done) = k.former.taking.as_ref().and_then(|l| l.try_recv().ok()) else { return };
    k.former.taking = None;
    let some = done.names.len();
    k.own.prefs.set(|p| {
        p.keys.extend(done.names);
        p.former_keys_done = done.missed.is_empty() && !done.stuck
    });
    k.log("App", "The keys of the former Kalka", &format!("{some} taken, {} not read. {}", done.missed.len(), done.why.clone().unwrap_or_default()), !done.missed.is_empty() || done.stuck);
    k.former.problem = if done.stuck {
        done.why
    } else if done.missed.is_empty() {
        None
    } else {
        let of: Vec<&str> = done.missed.iter().filter_map(|i| k.former.keys.get(*i)).map(|s| &*s.of).collect();
        Some(format!("{} {}", t("Could not be read. Type them again:"), few(&of)))
    }
}

/// The line that offers its conversations and its libraries.
pub(crate) fn offer_work(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    if !k.has_former_work() {
        return;
    }
    let far = k.former.bringing.as_ref().map(|b| &b.1);
    let stops = far.is_some_and(|f| f.stop.load(Relaxed));
    let about = match far.map(|f| f.some.load(Relaxed)) {
        None => t("Its conversations and its libraries").to_string(),
        Some(0) => t("Coming, you can go on working").to_string(),
        Some(n) => crate::words::say("Coming, you can go on working ({0} so far)", &[&n.to_string()]),
    };
    let lost = k.former.lost.then(|| t("Some of it could not be read. The rest is here.").to_string());
    let end = |ui: &mut Ui<'_, crate::Msg>| {
        let (words, m) = if far.is_some() { ("Stop", Msg::Stop) } else if k.former.lost { ("Try again", Msg::Bring) } else { ("Bring it in", Msg::Bring) };
        let b = bx().h(32.0).center().round(8.0).pad_xy(14.0, 0.0).bg(PILL);
        let r = ui.row("bring", if stops { b } else { b.hover(FIELD_HOVER) }, |ui| {
            ui.text(t(words), txt(13.0).medium().color(if stops { INK_FAINT } else { INK }));
        });
        if !stops {
            r.on_click(crate::Msg::Former(m));
        }
        if far.is_none() {
            ui.small_button("leave", Icon::Close, false, crate::Msg::Former(Msg::LeaveWork)).tip(t("Leave it there"), "");
        }
    };
    ui.col("offer-work", bx().fill_w().pads(0.0, 0.0, 0.0, 28.0), |ui| links::entry(ui, "former-work", |ui| links::sign(ui, Icon::Clock, links::LOGO), t("Your work from the former Kalka"), &about, lost.as_ref(), false, end, None));
}

/// The first ones, and how many others.
fn few(of: &[&str]) -> String {
    let more = if of.len() > 4 { format!(" +{}", of.len() - 3) } else { String::new() };
    of[..if more.is_empty() { of.len() } else { 3 }].join(", ") + &more
}

/// The line that offers them. `asked`: among the first questions, where one goes on without them by going on.
pub(crate) fn offer(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, asked: bool) {
    if !k.has_former_keys() {
        return;
    }
    let busy = k.former.taking.is_some();
    let of: Vec<&str> = k.former.keys.iter().filter(|s| k.is_missed(s)).map(|s| &*s.of).collect();
    let about = if busy { t("Your computer may ask you first").to_string() } else { few(&of) };
    let wrong = k.former.problem.as_ref();
    let end = |ui: &mut Ui<'_, crate::Msg>| {
        let words = if wrong.is_some() { "Try again" } else { "Bring them in" };
        let b = bx().h(32.0).center().round(8.0).pad_xy(14.0, 0.0).bg(PILL);
        let r = ui.row("take", if busy { b } else { b.hover(FIELD_HOVER) }, |ui| {
            ui.text(t(words), txt(13.0).medium().color(if busy { INK_FAINT } else { INK }));
        });
        if !busy {
            r.on_click(crate::Msg::Former(Msg::Take)).tip(of.join(", "), "");
        }
        if !asked && !busy {
            ui.small_button("leave", Icon::Close, false, crate::Msg::Former(Msg::Leave)).tip(t("Leave them there"), "");
        }
    };
    let line = |ui: &mut Ui<'_, crate::Msg>| links::entry(ui, "former", |ui| links::sign(ui, Icon::Key, links::LOGO), t("Your keys from the former Kalka"), &about, wrong, false, end, None);
    if asked { ui.col("offer", bx().fill_w().round(13.0).bg(FIELD), line) } else { ui.col("offer", bx().fill_w().pads(0.0, 0.0, 0.0, 28.0), line) };
}
