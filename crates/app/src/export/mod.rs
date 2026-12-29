// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers as files: the Export section of the right panel, the menus that export, and the selection in the
//! clipboard as something else. What takes time is done in `work`, away from the window.
pub mod command;
mod copy;
pub(crate) mod film;
mod film_view;
pub(crate) mod launch;
mod panel;
mod raster;
pub(crate) mod work;

pub(crate) use copy::As;
pub(crate) use panel::{section, view};
use crate::bell::Tone;
use crate::proto::sounds::Later;
use crate::words::say;
use crate::{Kalka, t};
use copy::Copied;
use kalka_doc::{Doc, Id, name};
use kalka_export::site::Target;
use kalka_export::{Excerpt, Failed, File, Format, LONGEST, Quality, Root, SCALES, Setting, TOO_LARGE, fits, read_settings, write_settings};
use kalka_files::Copier;
use kalka_gfx::{Gpu, Picture};
use kalka_proto::scenes::Scenes;
use kalka_style::value;
use kalka_ui::{Cx, Edit};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, channel};
use work::{Ground, Look, Order, Set};

/// What a line of the section opens, by its place.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Pop {
    Format(usize),
    Scale(usize),
    Pace(usize),
    /// What is seldom changed.
    More(usize),
    /// The pages of the site, and its languages.
    Pages,
    Languages,
}
#[derive(Clone, Debug)]
pub enum Msg {
    /// The panel shows the export, or the design again.
    Open(bool),
    /// The first file, by its format.
    First(Format),
    Add,
    Remove(usize),
    Format(usize, Format),
    Scale(usize, f32),
    Pace(usize, u32),
    Length(usize, Edit),
    Quality(usize, Quality),
    /// A GIF plays one time, or over and over.
    Once(usize),
    /// A film without its sounds, or with them.
    Mute(usize),
    /// A film goes to the clipboard, or where the person says.
    Board(bool),
    /// What is seldom changed of a film, shown or folded.
    Fold,
    /// Of the film that was just made: watched, put in the clipboard, or its settings again.
    Watch,
    Take,
    Again,
    /// The screen of the timeline as a film.
    Film,
    /// Not the films that are being made, after all.
    Stop,
    Type(usize, Edit),
    /// Images inside the page, or beside it.
    Embed,
    Go,
}

/// A thread broke: nobody else would say it.
const BROKEN: Failed = Failed("Something in this design could not be exported.");
const NOT_TAKEN: &str = "This system does not take files from Kalka. Open the file instead.";
const UNSEEN: Failed = Failed("The preview could not be drawn. You can still export.");
/// Layers whose picture is shown, at most.
const SHOWN: usize = 6;
/// How many pictures there are of so many layers: the last place says how many more.
fn pictures(layers: usize) -> usize {
    if layers > SHOWN { SHOWN - 1 } else { layers }
}
const PRESETS: [f32; 7] = [0.5, 0.75, 1.0, 1.5, 2.0, 3.0, 4.0];

pub(crate) type Told<T> = Option<Receiver<T>>;
/// What the preview shows: layers of a tab, at a state of its document.
type Of = (u64, u64, Vec<Id>);

/// A layer as it will come out: its picture, its size in points of the canvas, and the ground it needs; or why
/// there is none.
type Seen = Result<(Picture, [f32; 2], Option<Ground>), &'static str>;

/// A film that is on the disk.
struct Done {
    file: PathBuf,
    name: String,
    weight: usize,
    /// It is in the clipboard.
    taken: bool,
}
#[derive(Default)]
pub struct State {
    /// The panel shows the export rather than the design.
    pub open: bool,
    linked: bool,
    /// The pictures of the first layers, what they were made of, and those being made.
    looks: Vec<Seen>,
    of: Option<Of>,
    drawing: Told<Vec<Look>>,
    /// How the last export ended, until something changes.
    said: Option<Result<String, String>>,
    making: Told<Result<File, Failed>>,
    progress: Arc<film::Progress>,
    writing: Told<Result<Done, String>>,
    copying: Told<Result<Copied, Failed>>,
    raster: raster::Raster,
    /// Only the film is shown of all the files: it was asked from the timeline.
    alone: bool,
    /// A film goes to the clipboard rather than where the person says.
    board: bool,
    /// What is seldom changed of a film is shown.
    unfolded: bool,
    /// The film that was made last, until something changes.
    done: Option<Done>,
    taking: Told<bool>,
    /// What the film will weigh, and what of: the same as `of`, with its settings.
    guess: Option<film::Guess>,
    guess_of: Option<(Of, Setting)>,
    guessing: Told<Result<film::Guess, Failed>>,
    guess_progress: Arc<film::Progress>,
    pub(crate) launch: launch::State,
}

/// The frames of all the pages people see.
pub(crate) fn frames(d: &Doc) -> impl Iterator<Item = Id> {
    d.pages().iter().filter(|p| !p.internal).flat_map(|p| shown(d, p.body))
}
/// The layers of a page or a frame, without those that are hidden.
fn shown(d: &Doc, of: Id) -> impl Iterator<Item = Id> {
    d.layers(of).filter(|i| d.node(*i).attr(name::HIDDEN).is_none())
}
/// The picked layers, without those inside another, or the page itself.
fn targets(k: &Kalka) -> Vec<Id> {
    let e = &k.now().edit;
    let picked: HashSet<Id> = e.picked().iter().copied().collect();
    let v: Vec<Id> = e.picked().iter().copied().filter(|i| !e.doc.up(*i).skip(1).any(|u| picked.contains(&u))).collect();
    if v.is_empty() { vec![e.body()] } else { v }
}
/// The first of them: all a closed section shows, asked at each frame.
fn target(k: &Kalka) -> Id {
    let e = &k.now().edit;
    e.picked().iter().copied().find(|i| !e.doc.up(*i).skip(1).any(|u| e.is_picked(u))).unwrap_or(e.body())
}
/// What a target draws, and its name.
fn drawn(k: &Kalka, target: Id) -> (Vec<Id>, String) {
    let e = &k.now().edit;
    if target == e.body() {
        let name = e.doc.pages().iter().find(|p| p.body == target).map_or(String::new(), |p| p.name.clone());
        return (shown(&e.doc, target).collect(), name);
    }
    (vec![target], e.doc.layer_name(target))
}
pub(crate) fn excerpt(d: &Doc, ids: &[Id]) -> Option<Excerpt> {
    let roots: Vec<Root> = ids.iter().map(|i| Root { id: *i, rect: [0.0; 4] }).collect();
    Excerpt::of(d, &roots)
}

impl Kalka {
    /// The same as `apart`, with the stack the engine wants.
    pub(crate) fn apart_deep<T: Send + 'static>(&self, f: impl FnOnce() -> T + Send + 'static) -> Told<T> {
        let (tell, told) = channel();
        let wake = self.waker();
        let begun = kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn(move || {
            let _ = tell.send(f());
            wake()
        });
        begun.is_ok().then_some(told)
    }
    pub(crate) fn load(&self) -> kalka_canvas::Load {
        let files = self.now().files.clone();
        Arc::new(move |f| files.data(f))
    }
    /// Makes files of layers, then asks where they go. `sets`: the layers that come out together, the name of
    /// their files, and what files. `film`: the first of them are a page, which has one.
    fn make(&mut self, sets: Vec<(Vec<Id>, String, Vec<Setting>)>, film: Option<(Vec<usize>, film::Whole)>) {
        let Some(o) = self.order(sets, film) else {
            self.notice = Some(t("There is nothing to export.").into());
            return;
        };
        self.export.progress = o.progress.clone();
        self.export.making = self.apart_deep(move || work::make(o));
        if self.export.making.is_none() {
            self.exported(Err(t(BROKEN.0).into()))
        }
    }
    fn order(&self, sets: Vec<(Vec<Id>, String, Vec<Setting>)>, mut film: Option<(Vec<usize>, film::Whole)>) -> Option<Order> {
        let ids: Vec<Id> = sets.iter().flat_map(|s| s.0.iter().copied()).collect();
        let part = excerpt(&self.now().edit.doc, &ids)?;
        let sets = sets.into_iter().map(|(ids, name, files)| Set { count: ids.len(), name, files, film: film.take() }).collect();
        let progress = Arc::new(film::Progress::new(self.waker()));
        Some(Order { part, sets, load: self.load(), embed: !self.export.linked, archive: self.now().name(), progress })
    }
    /// The picked layers in one file.
    pub(crate) fn export_as(&mut self, format: Format) {
        let all: Vec<Id> = targets(self).into_iter().flat_map(|x| drawn(self, x).0).collect();
        let name = match targets(self)[..] {
            [one] => drawn(self, one).1,
            _ => self.now().name(),
        };
        self.make(vec![(all, name, vec![Setting::of(format)])], None)
    }
    /// The picked layers as a file of Figma, with the components, styles, variables and pictures they use:
    /// those can be anywhere in the document, so all of it goes to the thread.
    pub(crate) fn export_fig(&mut self) {
        let layers = targets(self);
        let d = &self.now().edit.doc;
        let name = if let [one] = layers[..] { d.layer_name(one) } else { self.now().name() };
        let order = work::Fig { copy: Copier::default().copy(d), picked: work::spots(d, &layers), folder: self.now().files.place().unwrap_or_default(), load: self.load(), name };
        self.export.making = self.apart_deep(move || order.make())
    }
    pub(crate) fn export_frames(&mut self) {
        let all = frames(&self.now().edit.doc).collect();
        self.make(vec![(all, self.now().name(), vec![Setting::of(Format::Pdf)])], None)
    }
    /// The picked frames as a web site, those of the page when none is picked.
    pub(crate) fn export_site(&mut self, to: Target) {
        let e = &self.now().edit;
        let mut all: Vec<Id> = e.picked().iter().copied().filter(|i| e.doc.is_artboard(*i)).flat_map(|i| kalka_widths::screens(&e.doc, kalka_widths::first_screen(&e.doc, i).unwrap_or(i))).collect();
        if all.is_empty() {
            all = shown(&e.doc, e.body()).collect()
        }
        let name = self.now().name();
        let Some(site) = work::Site::of(&self.now().edit.doc, &all, &name) else {
            return self.exported(Err(t("There is nothing to export.").into()));
        };
        let load = self.load();
        self.export.making = self.apart_deep(move || {
            let (files, _) = site.make(load, to)?;
            kalka_export::archive_of(&files, &format!("{} {}", kalka_export::safe_name(&name), to.label())).ok_or(Failed("There is nothing to export."))
        })
    }
    pub(crate) fn write_export(&mut self, f: File, mut to: PathBuf) {
        // Some systems leave the end of the name out.
        if to.extension().is_none()
            && let Some((_, end)) = f.path.rsplit_once('.')
        {
            to.set_extension(end);
        }
        self.export.writing = Some(self.apart(move || {
            let name = to.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            kalka_files::write_file(&to, &f.bytes).map_err(|e| e.0)?;
            Ok(Done { file: to, name, weight: f.bytes.len(), taken: false })
        }))
    }
    /// Puts a film in the clipboard. It is a file there, in the app's own folder: only the last one is kept.
    fn board_export(&mut self, f: File, folder: PathBuf, copy: fn(&[PathBuf]) -> bool) {
        self.export.writing = Some(self.apart(move || {
            let _ = kalka_here::fs::remove_dir_all(&folder);
            kalka_here::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
            let file = folder.join(&f.path);
            kalka_files::write_file(&file, &f.bytes).map_err(|e| e.0)?;
            let taken = copy(std::slice::from_ref(&file));
            Ok(Done { file, name: f.path, weight: f.bytes.len(), taken })
        }))
    }
    /// Reads what the threads made.
    pub(crate) fn export_woken(&mut self, cx: &mut Cx) {
        if let Some(r) = ended(&mut self.export.making) {
            match r.unwrap_or(Err(BROKEN)) {
                Ok(f) if self.export.board && self.shows_export() && film_of(self, &targets(self)).is_some() => {
                    let folder = kalka_sys::own_folder().unwrap_or_else(std::env::temp_dir).join("copied");
                    self.board_export(f, folder, |all| kalka_sys::copy_files(all))
                }
                Ok(f) => self.ask_export(f),
                Err(film::STOPPED) => {}
                Err(e) => self.exported(Err(t(e.0).into())),
            }
        }
        if let Some(r) = ended(&mut self.export.writing) {
            let r = match r.unwrap_or(Err(String::new())) {
                Ok(w) => {
                    let refused = self.export.board && !w.taken;
                    let words = say(if w.taken { "“{0}” is in the clipboard." } else { "“{0}” is exported." }, &[&w.name]);
                    let film = self.shows_export() && film_of(self, &targets(self)).is_some();
                    self.export.done = film.then_some(w);
                    if film && refused { Err(t(NOT_TAKEN).into()) } else { Ok(words) }
                }
                Err(why) => Err(format!("{} {}", t("The file could not be written."), crate::words::why(&why)).trim_end().into()),
            };
            self.exported(r)
        }
        if let Some(taken) = took(&mut self.export.taking)
            && let Some(d) = &mut self.export.done
        {
            d.taken = taken;
            self.export.said = Some(if taken { Ok(say("“{0}” is in the clipboard.", &[&d.name])) } else { Err(t(NOT_TAKEN).into()) })
        }
        if let Some(r) = took(&mut self.export.copying) {
            self.copied(r, cx)
        }
        self.rastered()
    }
    /// Said where the person pressed, or over the canvas when it came from a menu.
    fn exported(&mut self, r: Result<String, String>) {
        if self.shows_export() {
            self.export.said = Some(r)
        } else {
            match r {
                Ok(words) => self.say_so(Tone::Done, words),
                Err(why) => self.say_so(Tone::Wrong, why),
            }
        }
    }
    /// Whether the right panel is about what is exported.
    pub(crate) fn shows_export(&self) -> bool {
        self.export.open && !self.shows_launch() && !self.design.prototype && self.now().edit.tool != kalka_edit::Tool::Frame
    }
    /// Before each frame: the preview follows the layers, one drawing at a time.
    pub(crate) fn follow_export(&mut self, gpu: &mut Gpu) {
        self.follow_launch(gpu);
        if let Some(v) = ended(&mut self.export.drawing) {
            self.export.forget(gpu);
            // A preview that is not there never hides what can be exported.
            let v = v.unwrap_or_else(|| vec![Err(UNSEEN)]);
            let put = |l: Look| match l {
                Ok((b, size, on)) => gpu.add(b.w, b.h, &b.pixels).map(|p| (p, size, on)).ok_or(UNSEEN.0),
                Err(e) => Err(e.0),
            };
            self.export.looks = v.into_iter().map(put).collect()
        }
        if self.tabs.is_empty() || !self.shows_export() {
            self.export.forget(gpu);
            (self.export.of, self.export.said, self.export.done, self.export.alone) = (None, None, None, false);
            self.export.forget_guess();
            return;
        }
        let of = (self.now().care.id, self.now().edit.doc.rev(), targets(self));
        if self.export.of.as_ref() != Some(&of) && self.export.making.is_none() {
            (self.export.said, self.export.done) = (None, None)
        }
        self.follow_guess(&of);
        let e = &self.now().edit;
        if self.export.drawing.is_some() || self.export.of.as_ref() == Some(&of) || e.is_busy() {
            return;
        }
        let parts: Vec<_> = of.2.iter().take(pictures(of.2.len())).map(|i| excerpt(&e.doc, &drawn(self, *i).0)).collect();
        // Other layers: the old pictures would say what is not picked.
        let others = self.export.of.as_ref().is_none_or(|o| (o.0, &o.2) != (of.0, &of.2));
        let load = self.load();
        self.export.drawing = self.apart_deep(move || work::looks(parts, load));
        self.export.of = Some(of);
        if others {
            self.export.forget(gpu)
        }
    }
}
impl Kalka {
    /// What the film will weigh follows its settings, one try at a time, never while a film is made.
    fn follow_guess(&mut self, of: &Of) {
        if let Some(r) = ended(&mut self.export.guessing) {
            self.export.guess = r.and_then(Result::ok)
        }
        let film = film_of(self, &of.2).map(|(_, s)| s).filter(|_| self.export.done.is_none());
        let Some(s) = film.filter(|s| !too_large(*s, self.seen_size(&of.2, *s))) else { return self.export.forget_guess() };
        let is = (of.clone(), s);
        if self.export.guess_of.as_ref() == Some(&is) || self.export.making.is_some() || self.now().edit.is_busy() || self.export.looks.is_empty() || self.export.drawing.is_some() {
            return;
        }
        if self.export.guessing.is_some() {
            return self.export.guess_progress.stop();
        }
        let sets = of.2.iter().map(|x| drawn(self, *x)).map(|(ids, name)| (ids, name, vec![s])).collect();
        (self.export.guess, self.export.guess_of) = (None, Some(is));
        if let Some(o) = self.order(sets, page_film(self, &of.2)) {
            self.export.guess_progress = o.progress.clone();
            self.export.guessing = self.apart_deep(move || work::guess(o))
        }
    }
    /// The size of what is taken, as its picture says it.
    fn seen_size(&self, all: &[Id], s: Setting) -> [f32; 2] {
        size_of(self, all, s, self.export.looks.first().and_then(|l| l.as_ref().ok()).map_or([0.0; 2], |l| l.1))
    }
}
impl State {
    fn forget_guess(&mut self) {
        if self.guess_of.take().is_some() {
            self.guess = None;
            self.guess_progress.stop()
        }
    }
    fn forget(&mut self, gpu: &mut Gpu) {
        for (p, ..) in self.looks.drain(..).flatten() {
            gpu.free(p)
        }
    }
}
/// What a thread came to: `Some(None)` when it broke on its way, which has to be said.
fn ended<T>(r: &mut Told<T>) -> Option<Option<T>> {
    match r.as_ref()?.try_recv() {
        Err(std::sync::mpsc::TryRecvError::Empty) => None,
        v => {
            *r = None;
            Some(v.ok())
        }
    }
}
pub(crate) fn took<T>(r: &mut Told<T>) -> Option<T> {
    let v = r.as_ref()?.try_recv();
    if !matches!(v, Err(std::sync::mpsc::TryRecvError::Empty)) {
        *r = None
    }
    v.ok()
}

pub fn update(k: &mut Kalka, m: Msg) {
    let all = targets(k);
    match m {
        Msg::Embed => {
            k.pop = None;
            k.export.linked ^= true
        }
        Msg::Open(on) => {
            k.export.launch.open = false;
            (k.export.open, k.export.alone) = (on, false)
        }
        Msg::First(format) => change(k, &all, |v| *v = vec![Setting::of(format)]),
        Msg::Go => {
            k.export.said = None;
            let film = film_of(k, &all);
            let files = film.map_or_else(|| read_settings(&k.now().edit.doc, all[0]), |(_, s)| vec![s]);
            k.export.done = None;
            k.export.guess_progress.stop();
            // Said at once, rather than after the others are drawn.
            let large = |seen: [f32; 2]| files.iter().any(|s| too_large(*s, size_of(k, &all, *s, seen)));
            if k.export.looks.iter().flatten().any(|l| large(l.1)) {
                return k.exported(Err(t(TOO_LARGE).into()));
            }
            let sets = all.iter().map(|x| drawn(k, *x)).map(|(ids, name)| (ids, name, files.clone())).collect();
            let film = page_film(k, &all);
            k.make(sets, film)
        }
        Msg::Type(i, e) => {
            let Some(now) = read_settings(&k.now().edit.doc, all[0]).get(i).map(|s| s.scale) else { return };
            let to = match e {
                Edit::Done(s) => value::typed(s.trim().trim_end_matches(['x', 'X', '×'])).filter(|v| *v > 0.0),
                Edit::Step(by) => Some((now + by * 0.5).max(0.5)),
                _ => None,
            };
            if let Some(to) = to.filter(|v| value::show(*v, 2) != value::show(now, 2)) {
                change(k, &all, |v| v[i].scale = to)
            }
        }
        Msg::Add => {
            (k.export.open, k.export.alone) = (true, false);
            // Another file is most often the same picture, twice as large, as long as it can be made.
            let fits = |s: &Setting| s.scale <= 4.0 && !too_large(*s, k.seen_size(&all, *s));
            let last = read_settings(&k.now().edit.doc, all[0]).last().copied();
            let next = last.map_or(Setting::default(), |l| Some(Setting { scale: l.scale * 2.0, ..l }).filter(fits).unwrap_or(l));
            change(k, &all, |v| v.push(next))
        }
        Msg::Remove(i) => change(k, &all, |v| {
            v.remove(i);
        }),
        Msg::Format(i, f) => {
            k.pop = None;
            change(k, &all, |v| v[i] = v[i].turned(f))
        }
        Msg::Scale(i, s) => {
            k.pop = None;
            change(k, &all, |v| v[i].scale = s)
        }
        Msg::Pace(i, fps) => {
            k.pop = None;
            change(k, &all, |v| v[i].fps = fps)
        }
        Msg::Length(i, e) => {
            let d = &k.now().edit.doc;
            if !d.is_artboard(all[0]) {
                return;
            }
            let Some(s) = read_settings(d, all[0]).get(i).copied() else { return };
            let to = match e {
                // Emptied, it follows the animations again.
                Edit::Done(w) if w.trim().is_empty() => Some(0.0),
                Edit::Done(w) => value::typed(w.trim().trim_end_matches(['s', 'S'])).filter(|v| *v > 0.0),
                Edit::Step(by) => Some((film::length(d, all[0], s) + by * 0.5).max(0.5)),
                _ => None,
            };
            if let Some(to) = to.map(|v| v.min(LONGEST)).filter(|v| *v != s.length) {
                change(k, &all, |v| v[i].length = to)
            }
        }
        Msg::Quality(i, q) => change(k, &all, |v| v[i].quality = q),
        Msg::Once(i) => change(k, &all, |v| v[i].once ^= true),
        Msg::Mute(i) => change(k, &all, |v| v[i].mute ^= true),
        Msg::Board(on) => k.export.board = on,
        Msg::Fold => k.export.unfolded ^= true,
        Msg::Watch => {
            if k.export.done.as_ref().is_some_and(|d| !kalka_sys::open_film(&d.file)) {
                k.export.said = Some(Err(t("The file could not be opened.").into()))
            }
        }
        Msg::Take => {
            let Some(d) = &k.export.done else { return };
            let file = d.file.clone();
            k.export.taking = Some(k.apart(move || kalka_here::is_file(&file) && kalka_sys::copy_files(&[file])))
        }
        Msg::Again => (k.export.done, k.export.said) = (None, None),
        Msg::Film => {
            let Some(l) = k.timeline() else { return };
            let Some(screen) = l.screen() else { return };
            // The whole film, when there is one: that is of the page.
            let whole = l.scene().is_some();
            let s = if whole { k.now().edit.body() } else { screen };
            k.now_mut().edit.pick(if whole { None } else { Some(screen) });
            (k.export.launch.open, k.export.open, k.design.prototype, k.export.alone) = (false, true, false, true);
            if !read_settings(&k.now().edit.doc, s).iter().any(|x| x.format.is_film()) {
                let mut to = Setting::of(Format::Mp4);
                if whole {
                    // As sharp as people expect of a video, however small its frames are drawn.
                    let side = size_of(k, &[s], to, [0.0; 2]).into_iter().fold(f32::MAX, f32::min);
                    to.scale = PRESETS.into_iter().find(|p| *p >= 1.0 && side * p >= 1080.0).unwrap_or(if side >= 270.0 { 4.0 } else { 1.0 })
                }
                change(k, &[s], |v| v.push(to))
            }
        }
        Msg::Stop => k.export.progress.stop(),
    }
}
/// The film that is all the panel is about, with its place among the files: the only one of a frame or a page, or the
/// one the timeline asked for.
fn film_of(k: &Kalka, all: &[Id]) -> Option<(usize, Setting)> {
    let [one] = all[..] else { return None };
    let list = read_settings(&k.now().edit.doc, one);
    let film = list.iter().copied().enumerate().find(|(_, s)| s.format.is_film())?;
    ((list.len() == 1 || k.export.alone) && can_be_films(k, all)).then_some(film)
}
/// Whether no file can have so many pixels.
fn too_large(s: Setting, size: [f32; 2]) -> bool {
    let [w, h] = size.map(|v| v * s.scale);
    s.format.is_picture() && !fits(w, h) || s.format.is_film() && w.max(h) > kalka_video::LARGEST as f32
}
/// The scenes of the page that is taken, by the places of their frames among its own.
fn page_scenes(k: &Kalka, all: &[Id]) -> Option<(Vec<usize>, Scenes)> {
    let e = &k.now().edit;
    let [one] = all[..] else { return None };
    if one != e.body() {
        return None;
    }
    let (mut film, ids) = (Scenes::read(&e.doc, e.page), drawn(k, one).0);
    let place = |f: Id| ids.iter().position(|i| *i == f);
    film.all.retain(|s| place(s.frame).is_some());
    (!film.all.is_empty()).then(|| (film.all.iter().filter_map(|s| place(s.frame)).collect(), film))
}
fn page_film(k: &Kalka, all: &[Id]) -> Option<(Vec<usize>, film::Whole)> {
    let (places, film) = page_scenes(k, all)?;
    Some((places, film::Whole { sounds: Later::new(k, film.clone()), film }))
}
/// How large a file is at its own scale: a film of a page is as its first scene. `seen` is what is drawn of the rest.
fn size_of(k: &Kalka, all: &[Id], s: Setting, seen: [f32; 2]) -> [f32; 2] {
    let first = s.format.is_film().then(|| page_scenes(k, all)).flatten().map(|p| p.1.all[0].frame);
    first.and_then(|f| k.now().canvas.as_ref()?.rect_of(&k.now().edit.doc, f)).map_or(seen, |r| [r.w, r.h])
}
/// All of them are frames, or a page with scenes: only those have a film.
fn can_be_films(k: &Kalka, all: &[Id]) -> bool {
    // A browser gives one thread, which a film would hold for minutes.
    !kalka_here::BROWSER && (page_scenes(k, all).is_some() || all.iter().all(|i| k.now().edit.doc.is_artboard(*i)))
}
/// All the targets take the files of the first, changed.
fn change(k: &mut Kalka, all: &[Id], f: impl FnOnce(&mut Vec<Setting>)) {
    let d = &mut k.now_mut().edit.doc;
    let mut v = read_settings(d, all[0]);
    f(&mut v);
    v.iter_mut().for_each(|s| s.scale = s.scale.clamp(*SCALES.start(), *SCALES.end()));
    d.begin("Export settings");
    all.iter().for_each(|i| write_settings(d, *i, &v));
    d.commit()
}

/// What the button of the timeline does.
pub(crate) fn film_of_timeline() -> crate::Msg {
    msg(Msg::Film)
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Export(m)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Tab;
    use crate::commands::Command;
    use kalka_export::Bitmap;
    use kalka_ui::Harness;

    const PAGE: &str = "<div data-kalka-name=Home style='position: relative; width: 300px; height: 200px; background-color: #ffffff'>\
<div data-kalka-name=Card style='position: absolute; left: 40px; top: 40px; width: 90px; height: 60px; background-color: #6c5ce7'><p>Hello</p></div></div>\
<div data-kalka-name=Other style='position: relative; width: 100px; height: 100px; background-color: #00b894'></div>";

    fn open() -> Harness<Kalka> {
        let mut d = kalka_files::blank();
        let body = d.pages()[0].body;
        d.read_nodes(PAGE, body);
        d.start_history();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(Tab::new(d, None));
        Harness::new(k, 1200.0, 800.0)
    }
    fn pick(h: &mut Harness<Kalka>, name: &str) {
        let e = &mut h.app.now_mut().edit;
        let id = e.doc.walk(e.body()).find(|i| e.doc.layer_name(*i) == name).unwrap();
        e.pick([id])
    }
    fn made(h: &mut Harness<Kalka>) -> File {
        h.app.export.making.take().unwrap().recv().unwrap().unwrap()
    }
    /// What the clipboard gets, once the thread is done.
    fn copied(h: &mut Harness<Kalka>, how: As) -> String {
        h.send(crate::Msg::Do(Command::CopyAs(how)));
        if let Some(r) = h.app.export.copying.take() {
            let r = r.recv().unwrap();
            h.app.copied(r, &mut h.host.cx())
        }
        h.host.cx().paste().unwrap()
    }

    #[test]
    fn a_layer_becomes_its_files() {
        let mut h = open();
        pick(&mut h, "Card");
        for m in [Msg::Add, Msg::Add, Msg::Format(1, Format::Svg), Msg::Type(0, Edit::Done("1,5x".into()))] {
            h.send(msg(m))
        }
        assert_eq!(h.app.now().edit.doc.steps(), 4);
        h.send(msg(Msg::Go));
        let f = made(&mut h);
        assert_eq!(f.path, "Untitled.zip");
        let has = |n: &[u8]| f.bytes.windows(n.len()).any(|w| w == n);
        assert!(has(b"Card@1.5x.png") && has(b"Card.svg"));
        h.send(msg(Msg::Remove(1)));
        h.send(msg(Msg::Go));
        let f = made(&mut h);
        let p = image::load_from_memory(&f.bytes).unwrap();
        assert_eq!((f.path.as_str(), p.width(), p.height()), ("Card@1.5x.png", 135, 90))
    }

    #[test]
    fn a_frame_becomes_a_film_of_its_animations() {
        use kalka_proto::keys::{self, Key, Pace, Track, What};
        let mut h = open();
        if !h.open_gpu() {
            return;
        }
        let e = &mut h.app.now_mut().edit;
        let card = e.doc.walk(e.body()).find(|i| e.doc.layer_name(*i) == "Card").unwrap();
        e.doc.begin("Move");
        keys::write(&mut e.doc, card, &[Track::new(What::Position, [(0, 0.0), (1000, 150.0)].map(|(at, x)| Key { at, v: [x, 0.0, 0.0, 0.0], pace: Pace::Even }).into()).unwrap()]);
        e.doc.commit();
        // A layer has no film.
        pick(&mut h, "Card");
        assert!(!can_be_films(&h.app, &targets(&h.app)));
        h.send(msg(Msg::First(Format::Gif)));
        h.send(msg(Msg::Go));
        assert_eq!(h.app.export.making.take().unwrap().recv().unwrap(), Err(film::ONLY_FRAMES));
        pick(&mut h, "Home");
        for m in [Msg::First(Format::Mp4), Msg::Pace(0, 24), Msg::Format(0, Format::Gif), Msg::Pace(0, 20), Msg::Go] {
            h.send(msg(m))
        }
        let f = made(&mut h);
        assert_eq!((f.path.as_str(), h.app.export.progress.share()), ("Home.gif", Some(1.0)));
        // As long as what moves and half a second more; then as long as asked.
        assert_eq!(moments(&f.bytes), 1500);
        let mut frames = image::AnimationDecoder::into_frames(image::codecs::gif::GifDecoder::new(std::io::Cursor::new(&f.bytes)).unwrap());
        let red = |f: &image::Frame, x: u32| f.buffer().get_pixel(x, 90).0[0];
        let first = frames.next().unwrap().unwrap();
        let last = frames.last().unwrap().unwrap();
        assert_eq!((first.buffer().dimensions(), red(&first, 42), red(&first, 200)), ((300, 200), 0x6c, 255));
        assert_eq!((red(&last, 42), red(&last, 200)), (255, 0x6c));
        h.send(msg(Msg::Length(0, Edit::Done("0,8 s".into()))));
        h.send(msg(Msg::Go));
        assert_eq!(moments(&made(&mut h).bytes), 800);
        // Emptied, it follows the animations; stopped, nothing is said.
        h.send(msg(Msg::Length(0, Edit::Done(String::new()))));
        h.send(msg(Msg::Go));
        h.send(msg(Msg::Stop));
        assert_eq!(h.app.export.making.take().unwrap().recv().unwrap(), Err(film::STOPPED))
    }
    /// How long a GIF lasts, in milliseconds.
    fn moments(gif: &[u8]) -> u32 {
        let d = image::codecs::gif::GifDecoder::new(std::io::Cursor::new(gif)).unwrap();
        image::AnimationDecoder::into_frames(d).map(|f| f.unwrap().delay().numer_denom_ms().0).sum()
    }

    #[test]
    fn a_page_becomes_a_film_of_its_scenes_with_its_sounds() {
        use kalka_proto::keys::Pace;
        use kalka_proto::scenes::{How, Into, Scene, Sound};
        let mut h = open();
        if !h.open_gpu() {
            return;
        }
        // One second of a high tone, then of a low one, eight thousand moments a second.
        let tone = |i: u32| ((i as f32 / 8000.0 * if i < 8000 { 2000.0 } else { 300.0 } * std::f32::consts::TAU).sin() * 16_000.0) as i16;
        let mut sound = [&b"RIFF"[..], &32_036u32.to_le_bytes(), b"WAVEfmt \x10\0\0\0\x01\0\x01\0", &8000u32.to_le_bytes(), &16_000u32.to_le_bytes(), b"\x02\0\x10\0data", &32_000u32.to_le_bytes()].concat();
        sound.extend((0..16_000).flat_map(|i| tone(i).to_le_bytes()));
        let t = h.app.now_mut();
        t.files.add("assets/sounds/a.wav", &sound);
        let ids: Vec<Id> = shown(&t.edit.doc, t.edit.body()).collect();
        let into = Into { how: How::Fade, long: 400, pace: Pace::Even, ..Into::default() };
        let film = Scenes {
            all: vec![Scene { frame: ids[1], long: 1000, into: Into::default() }, Scene { frame: ids[0], long: 1000, into }],
            sounds: vec![Sound { file: "assets/sounds/a.wav".into(), name: "a".into(), line: 0, at: 0, from: 0, long: 2000, loud: 1.0, rise: 0, fall: 0 }],
        };
        t.edit.doc.begin("Film");
        film.write(&mut t.edit.doc, 0);
        t.edit.doc.commit();
        t.edit.pick([]);
        let there = std::process::Command::new("ffmpeg").arg("-version").output().is_ok();
        let dir = std::env::temp_dir().join(format!("kalka-export-{}", kalka_here::run_number()));
        kalka_here::fs::create_dir_all(&dir).unwrap();
        for format in [Format::Mp4, Format::Webm] {
            let body = h.app.now().edit.body();
            change(&mut h.app, &[body], |v| *v = vec![Setting::of(format)]);
            h.send(msg(Msg::Go));
            let f = h.app.export.making.take().unwrap().recv().unwrap().unwrap();
            assert_eq!(f.path.rsplit_once('.').unwrap().1, format.extension());
            if !there {
                continue;
            }
            let to = dir.join(&f.path);
            kalka_here::fs::write(&to, &f.bytes).unwrap();
            let read = |how: &[&str]| {
                let out = std::process::Command::new("ffmpeg").args(["-v", "warning", "-xerror", "-i"]).arg(&to).args(how).arg("-").output().unwrap();
                assert!(out.stderr.is_empty(), "{format:?}: {}", String::from_utf8_lossy(&out.stderr));
                out.stdout
            };
            // As large as its first scene, which is 100 by 100, for two seconds.
            let seen = read(&["-f", "rawvideo", "-pix_fmt", "rgb24", "-fps_mode", "passthrough"]);
            assert_eq!(seen.len(), 100 * 100 * 3 * 60, "{format:?}");
            let at = |n: usize| &seen[n * 30_000 + (50 * 100 + 50) * 3..][..3];
            assert!(at(10)[0] < 20 && at(10)[1].abs_diff(184) < 8, "the green one: {:?}", at(10));
            assert!(at(55) != at(10) && at(36) != at(10) && at(36) != at(55), "one becomes the other");
            let heard: Vec<f32> = read(&["-f", "f32le", "-ac", "1", "-ar", "48000"]).chunks(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
            assert!(heard.len().abs_diff(96_000) < 2100, "{format:?} {}", heard.len());
            let turns = |from: usize| heard[from..from + 4800].windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count();
            // It changes with the scene, to a few thousandths of a second.
            let change = (40_000..56_000).step_by(48).find(|i| heard[*i..i + 240].windows(2).filter(|w| w[0] < 0.0 && w[1] >= 0.0).count() < 5).unwrap();
            assert!((turns(20_000) as i32 - 200).abs() < 4 && (turns(70_000) as i32 - 30).abs() < 3, "{format:?} {} {}", turns(20_000), turns(70_000));
            assert!(change.abs_diff(48_000) < 260, "{format:?} {change}")
        }
        kalka_here::fs::remove_dir_all(dir).unwrap()
    }

    #[test]
    fn a_tall_frame_is_seen_and_leaves() {
        // A phone, a long page, a screen, a line.
        for (w, height) in [(390, 844), (390, 9000), (1440, 900), (3000, 120)] {
            let mut h = open();
            if !h.open_gpu() {
                return;
            }
            let e = &mut h.app.now_mut().edit;
            let home = e.doc.layers(e.body()).next().unwrap();
            e.doc.begin("Size");
            e.doc.set_styles(home, &[("width", &format!("{w}px")), ("height", &format!("{height}px"))]);
            e.doc.commit();
            pick(&mut h, "Home");
            h.send(msg(Msg::Open(true)));
            h.until(|k| !k.export.looks.is_empty());
            let Ok((_, size, _)) = &h.app.export.looks[0] else { panic!("{w} x {height}: no preview") };
            assert_eq!(*size, [w as f32, height as f32]);
        }
    }

    /// A screen of a phone that moves by its own rules, and one that does not move, as an agent writes them.
    const PHONES: &str = "\
<div data-kalka-name='6 · Ready' style='position: relative; width: 390px; height: 844px; background-color: #1f2d27'><style>@keyframes mo-fill { from { transform: scaleX(0) } to { transform: scaleX(1) } } @keyframes mo-stem { from { transform: scaleY(0) } to { transform: scaleY(1) } }</style>\
<div data-kalka-name=Sky style='position: absolute; left: 0px; top: 0px; width: 390px; height: 320px; background-color: #d3e2c2'></div>\
<div data-kalka-name=Stem class=stem style='position: absolute; left: 189px; top: 215px; width: 12px; height: 165px; background-color: #4a7f47'></div>\
<p data-kalka-name=Words style='position: absolute; left: 24px; top: 520px; margin: 0px; font-size: 44px; color: #ffffff'>Your garden</p>\
<div data-kalka-name=Fill class=fill style='position: absolute; left: 24px; top: 784px; width: 342px; height: 8px; background-color: #d3e2c2'></div></div>\
<div data-kalka-name=Still style='position: absolute; left: 480px; top: 0px; width: 390px; height: 844px; background-color: #a62b45'></div>";

    const RULES: &str = ".fill { transform-origin: left; animation: mo-fill 1.6s ease-out both } .stem { transform-origin: bottom; animation: mo-stem 0.7s 0.1s ease-out both }";

    /// A stem grows from the ground, a hand turns around its end: from where `transform-origin` says, not the middle.
    #[test]
    fn what_grows_does_from_where_it_stands() {
        const STEM: &str = "<div data-kalka-name=Pot style='position: relative; width: 200px; height: 200px; background-color: #ffffff'>\
<style>@keyframes up { from { transform: scale(0.2) } to { transform: scale(1) } } @keyframes round { from { transform: rotate(-90deg) } to { transform: rotate(0deg) } }</style>\
<div data-kalka-name=Stem style='position: absolute; left: 40px; top: 60px; width: 20px; height: 100px; background-color: #000000; transform-origin: 50% 100%; animation: up 1s linear both'></div>\
<div data-kalka-name=Hand style='position: absolute; left: 140px; top: 100px; width: 10px; height: 50px; background-color: #000000; transform-origin: 5px 50px; animation: round 1s linear both'></div></div>";
        let mut d = kalka_files::blank();
        let body = d.pages()[0].body;
        d.read_nodes(STEM, body);
        d.start_history();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(Tab::new(d, None));
        let mut h = Harness::new(k, 1200.0, 800.0);
        if !h.open_gpu() {
            return;
        }
        pick(&mut h, "Pot");
        h.send(msg(Msg::First(Format::Gif)));
        h.send(msg(Msg::Go));
        let f = made(&mut h);
        let all: Vec<_> = image::AnimationDecoder::into_frames(image::codecs::gif::GifDecoder::new(std::io::Cursor::new(&f.bytes)).unwrap()).map(|f| f.unwrap().into_buffer()).collect();
        let dark = |p: &image::RgbaImage, x: u32, y: u32| p.get_pixel(x, y).0[0] < 90;
        let first = &all[0];
        // A fifth of the stem, on the ground; the hand lies to the left of its end.
        assert!(dark(first, 50, 157) && dark(first, 50, 143) && !dark(first, 50, 136) && !dark(first, 50, 110), "the stem is not on the ground");
        assert!(dark(first, 100, 150) && dark(first, 140, 150) && !dark(first, 145, 110), "the hand does not hold to its end");
        for p in &all {
            assert!(dark(p, 50, 157) && !dark(p, 50, 163))
        }
        let last = all.last().unwrap();
        assert!(dark(last, 50, 63) && dark(last, 145, 103) && !dark(last, 110, 150))
    }

    #[test]
    fn a_phone_leaves_from_the_timeline() {
        let mut d = kalka_files::blank();
        d.set_sheet("styles/classes.css", RULES);
        let body = d.pages()[0].body;
        d.read_nodes(PHONES, body);
        d.start_history();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(Tab::new(d, None));
        let mut h = Harness::new(k, 1920.0, 1080.0);
        if !h.open_gpu() {
            return;
        }
        for (name, moving, long) in [("6 · Ready", true, 2100), ("Still", false, 5000)] {
            pick(&mut h, name);
            h.send(crate::Msg::Do(Command::Timeline));
            h.send(film_of_timeline());
            if !moving {
                h.send(msg(Msg::Open(true)));
                h.send(msg(Msg::First(Format::Mp4)))
            }
            h.until(|k| !k.export.looks.is_empty());
            assert!(h.sees(&say("Export {0}", &[&name])), "{name}: no button");
            for format in [Format::Mp4, Format::Webm, Format::Gif] {
                h.send(msg(Msg::Format(0, format)));
                h.click_text(&say("Export {0}", &[&name]));
                let f = made(&mut h);
                if let Ok(to) = std::env::var("KALKA_SHOTS") {
                    kalka_here::fs::write(format!("{to}/{}", f.path), &f.bytes).unwrap()
                }
                if format == Format::Gif {
                    assert!(moments(&f.bytes).abs_diff(long) < 60, "{name}: {}", moments(&f.bytes))
                }
                if format == Format::Gif && moving {
                    // What plain CSS moves is where it says at each moment: the bar grows from the left.
                    let all: Vec<_> = image::AnimationDecoder::into_frames(image::codecs::gif::GifDecoder::new(std::io::Cursor::new(&f.bytes)).unwrap()).map(|f| f.unwrap().into_buffer()).collect();
                    let long = |p: &image::RgbaImage| (24..366).filter(|x| p.get_pixel(*x, 788).0[0] > 150).count();
                    let bars: Vec<usize> = all.iter().map(long).collect();
                    assert!(bars[0] < 12 && bars.last() == Some(&342) && bars.windows(2).all(|w| w[0] <= w[1]), "{bars:?}");
                    assert!(bars.iter().filter(|b| (40..300).contains(*b)).count() > 6, "{bars:?}")
                }
                let many = f.bytes.len();
                assert!(many > 500, "{name} {format:?}: {many}")
            }
            h.send(crate::Msg::Do(Command::Timeline))
        }
    }

    /// The panel of a film: its settings, what it will weigh, and the film once it is made. To judge how it looks:
    /// `KALKA_WORDS=fr KALKA_SHOTS=folder cargo test -p kalka-app --lib a_film_has_a_panel`.
    #[test]
    fn a_film_has_a_panel_of_its_own() {
        use kalka_prefs::Theme;
        let to = std::env::var("KALKA_SHOTS").ok();
        let folder = std::env::temp_dir().join(format!("kalka-films-{}", kalka_here::run_number()));
        kalka_here::fs::create_dir_all(&folder).unwrap();
        for (theme_name, theme) in [("light", Theme::Light), ("dark", Theme::Dark)] {
            let mut d = kalka_files::blank();
            d.set_sheet("styles/classes.css", RULES);
            let body = d.pages()[0].body;
            d.read_nodes(PHONES, body);
            d.start_history();
            let mut k = Kalka::new(Arc::new(|| {}));
            k.add(Tab::new(d, None));
            k.own.prefs.set(|p| (p.theme, p.language) = (theme, std::env::var("KALKA_WORDS").unwrap_or("en".into())));
            let mut h = Harness::new(k, 1440.0, 900.0);
            if !h.open_gpu() {
                return;
            }
            h.scale = 2.0;
            let shot = |h: &mut Harness<Kalka>, name: &str| {
                if let Some(to) = &to {
                    h.wait(0.5);
                    h.shot(&format!("{to}/film-{name}-{theme_name}.png"))
                }
            };
            pick(&mut h, "6 · Ready");
            h.send(msg(Msg::Open(true)));
            h.send(msg(Msg::First(Format::Png)));
            // From the timeline it is about the film, whatever else the frame becomes.
            h.send(crate::Msg::Do(Command::Timeline));
            h.send(film_of_timeline());
            h.send(crate::Msg::Do(Command::Timeline));
            for (format, quality) in [(Format::Mp4, Quality::Good), (Format::Mp4, Quality::Light), (Format::Webm, Quality::Good), (Format::Gif, Quality::Good)] {
                h.send(msg(Msg::Format(1, format)));
                h.send(msg(Msg::Quality(1, quality)));
                let want = |k: &Kalka| film_of(k, &targets(k)).map(|f| f.1);
                h.until(|k| k.export.guess.is_some() && k.export.guess_of.as_ref().map(|g| g.1) == want(k));
                let guess = h.app.export.guess.unwrap();
                h.send(msg(Msg::Go));
                let f = made(&mut h);
                assert!(f.path.ends_with(format.extension()), "{}", f.path);
                let off = guess.weight / f.bytes.len() as f32;
                println!("{format:?} {quality:?}: {guess:?} for {} bytes", f.bytes.len());
                assert!((0.4..2.5).contains(&off), "{format:?}: {guess:?} for {}", f.bytes.len())
            }
            h.send(msg(Msg::Format(1, Format::Mp4)));
            h.until(|k| k.export.guess.is_some() && !k.export.looks.is_empty());
            shot(&mut h, "settings");
            h.send(msg(Msg::Fold));
            shot(&mut h, "advanced");
            h.send(msg(Msg::Fold));
            h.send(msg(Msg::Go));
            h.until(|k| k.export.progress.share() > Some(0.4));
            shot(&mut h, "busy");
            let f = made(&mut h);
            h.app.write_export(File { path: f.path.clone(), bytes: f.bytes.clone() }, folder.join(&f.path));
            h.until(|k| k.export.done.is_some());
            shot(&mut h, "done");
            assert!(h.sees(t("Open the file")) && h.sees(t("Copy")) && !h.sees(t("Quality")));
            assert_eq!(kalka_here::fs::read(&h.app.export.done.as_ref().unwrap().file).unwrap(), f.bytes);
            h.click_text(t("Change the settings"));
            h.frame();
            assert!(h.sees(t("Quality")) && h.app.export.done.is_none());
            // In the clipboard it is a file too; a system that takes none still has it.
            h.send(msg(Msg::Board(true)));
            for takes in [true, false] {
                h.app.board_export(File { path: f.path.clone(), bytes: vec![1; 2000] }, folder.join("copied"), if takes { |_| true } else { |_| false });
                h.app.export.done = None;
                h.until(|k| k.export.done.is_some());
                assert_eq!((h.app.export.done.as_ref().unwrap().taken, h.app.export.said.as_ref().unwrap().is_ok()), (takes, takes));
                shot(&mut h, if takes { "taken" } else { "refused" })
            }
            // Another setting is another film.
            h.send(msg(Msg::Pace(1, 60)));
            h.until(|k| k.export.done.is_none())
        }
        kalka_here::fs::remove_dir_all(folder).unwrap()
    }

    #[test]
    fn what_breaks_is_said_and_hides_nothing() {
        let mut h = open();
        if !h.open_gpu() {
            return;
        }
        pick(&mut h, "Home");
        h.send(msg(Msg::Open(true)));
        h.until(|k| !k.export.looks.is_empty());
        // A preview whose thread broke: the formats are there all the same.
        h.app.export.drawing = Some(channel().1);
        h.wait(0.1);
        assert!(h.sees(UNSEEN.0) && h.sees("MP4"));
        h.send(msg(Msg::First(Format::Mp4)));
        h.until(|k| k.export.drawing.is_none());
        h.app.export.making = Some(channel().1);
        h.app.export_woken(&mut h.host.cx());
        h.wait(0.1);
        assert_eq!(h.app.export.said, Some(Err(BROKEN.0.into())));
        assert!(h.sees("Export Home"))
    }

    #[test]
    fn frames_are_pages_and_a_page_is_one_picture() {
        let mut h = open();
        h.send(crate::Msg::Do(Command::ExportFrames));
        let f = made(&mut h);
        assert_eq!(f.path, "Untitled.pdf");
        let text = String::from_utf8_lossy(&f.bytes).into_owned();
        assert_eq!(text.matches("/Type /Page\n").count() + text.matches("/Type /Page ").count() + text.matches("/Type/Page/").count(), 2, "{}", &text[..200]);
        // Nothing picked: the settings are the page's.
        h.send(msg(Msg::Add));
        h.send(msg(Msg::Go));
        assert!(made(&mut h).path.ends_with("@1x.png"))
    }

    #[test]
    fn large_frames_become_a_site() {
        let mut h = open();
        h.send(crate::Msg::Do(Command::ExportSite(Target::Astro)));
        // None is large enough to be a page.
        assert!(h.app.export.making.take().unwrap().recv().unwrap().is_err());
        let e = &mut h.app.now_mut().edit;
        let home = e.doc.layers(e.body()).next().unwrap();
        e.doc.begin("Larger");
        e.doc.set_styles(home, &[("width", "900px"), ("height", "600px")]);
        e.doc.commit();
        h.send(crate::Msg::Do(Command::ExportSite(Target::Astro)));
        let f = made(&mut h);
        assert_eq!(f.path, "Untitled Astro.zip");
        assert!(f.bytes.windows(21).any(|w| w == b"src/pages/index.astro"))
    }

    #[test]
    fn a_layer_becomes_a_file_of_figma() {
        let mut h = open();
        pick(&mut h, "Card");
        h.send(crate::Msg::Do(Command::ExportFig));
        let f = made(&mut h);
        assert_eq!(f.path, "Card.fig");
        let d = kalka_fig::read("Card", &f.bytes).unwrap().0;
        let names: Vec<String> = d.layers(d.pages()[0].body).map(|i| d.layer_name(i)).collect();
        assert_eq!(names, ["Card"]);
        assert!(d.text_of(d.pages()[0].body).contains("Hello"))
    }

    #[test]
    fn the_selection_is_copied_as_something_else() {
        let mut h = open();
        pick(&mut h, "Card");
        assert_eq!(copied(&mut h, As::Text), "Hello");
        assert_eq!(copied(&mut h, As::Path), "//FRAME[@name='Home']/FRAME[@name='Card']");
        let id = copied(&mut h, As::Id);
        assert_eq!(h.app.now().edit.doc.by_kalka_id(&id), h.app.now().edit.one());
        assert_eq!(copied(&mut h, As::Css), "width: 90px;\nheight: 60px;\nbackground-color: #6c5ce7;\n");
        assert!(copied(&mut h, As::Svg).starts_with("<svg"))
    }

    /// Home as it is painted.
    fn painted(h: &Harness<Kalka>) -> Bitmap {
        let e = &h.app.now().edit;
        let home = e.doc.layers(e.body()).next().unwrap();
        let (part, load) = (excerpt(&e.doc, &[home]).unwrap(), h.app.load());
        kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn(move || work::shoot(&part, load, 2.0, 8192.0).unwrap()).unwrap().join().unwrap()
    }
    #[test]
    fn a_layer_becomes_a_picture_of_itself() {
        let mut h = open();
        if !h.open_gpu() {
            return;
        }
        let calm = |h: &mut Harness<Kalka>| {
            h.wait(0.2);
            kalka_here::thread::sleep(std::time::Duration::from_millis(130));
            h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
            h.frame()
        };
        calm(&mut h);
        let was = painted(&h);
        for (layer, turned) in [("Card", ""), ("Card", "rotate(20deg)")] {
            pick(&mut h, layer);
            let id = h.app.now().edit.one().unwrap();
            if !turned.is_empty() {
                let e = &mut h.app.now_mut().edit;
                e.doc.begin("Turn");
                e.doc.set_style(id, "transform", turned);
                e.doc.set_style(id, "box-shadow", "0 4px 12px #000000");
                e.doc.commit();
                calm(&mut h)
            }
            let was = if turned.is_empty() { was.clone() } else { painted(&h) };
            h.send(crate::Msg::Do(Command::Rasterize));
            for _ in 0..500 {
                kalka_here::thread::sleep(std::time::Duration::from_millis(10));
                h.app.rastered();
                if h.app.export.raster.is_done() {
                    break;
                }
            }
            calm(&mut h);
            let e = &h.app.now().edit;
            let one = e.one().unwrap();
            assert_eq!((e.doc.layer_name(one).as_str(), e.doc.has(id) && e.doc.page_of(id).is_some()), ("Image", false));
            if turned.is_empty() {
                assert_eq!(["left", "top", "width", "height"].map(|n| e.doc.style(one, n)), ["40px", "40px", "90px", "60px"])
            }
            let now = painted(&h);
            assert_eq!((now.w, now.h), (was.w, was.h));
            let most = now.pixels.iter().zip(&was.pixels).map(|(a, b)| a.abs_diff(*b)).max();
            assert!(most <= Some(3), "{most:?}");
            h.send(crate::Msg::Do(Command::Undo));
            calm(&mut h);
            assert!(h.app.now().edit.doc.page_of(id).is_some())
        }
    }
    #[test]
    fn a_frame_stands_for_the_document() {
        let mut h = open();
        let is = |h: &Harness<Kalka>| kalka_files::thumbnail(&h.app.now().edit.doc);
        for (layer, on) in [("Card", false), ("Other", true), ("Other", false), ("Home", true)] {
            pick(&mut h, layer);
            h.send(crate::Msg::Do(Command::Thumbnail));
            assert_eq!(is(&h), h.app.now().edit.one().filter(|_| on), "{layer}")
        }
    }
}
