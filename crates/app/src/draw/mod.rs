// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Images and SVGs drawn from words, for the person and for agents, by a service the person pays with their
//! own key, or by their own Codex, whose subscription makes images too. Nothing is asked of one unless the person, or an agent they talk to, asked for a drawing.
pub(crate) mod examples;
pub(crate) mod finds;
pub mod retouch;
pub mod service;
mod styles;

use crate::bell::Tone;
use crate::agent::chat::Asker;
use crate::agent::rights;
use crate::design::pictures;
use crate::design::retouch::Picture;
use crate::files::Files;
use crate::words::say;
use crate::{Kalka, Tab, settings, spot, t};
use kalka_agent::{Answer, Outcome, Worker, find_by_name, id_of, layer_named, run};
use kalka_doc::{Doc, Id};
use kalka_net::Net;
use kalka_prefs::Web;
use kalka_ui::theme::*;
use kalka_ui::{Field, Ink, Key, Mods, Press, Ui, bx, txt};
use serde_json::{Value, json};
use service::{Kind, SHAPES, Shape};
use std::path::PathBuf;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Weak};

#[derive(Default)]
pub struct State {
    /// The window that asks what to draw.
    open: Option<Form>,
    jobs: Vec<Job>,
    retouches: Vec<retouch::Job>,
    /// What the graphics card holds of the examples.
    given: Vec<kalka_ui::Picture>,
    /// Icons agents look for: nothing of the document waits for them.
    finds: Vec<(By, Net, Receiver<Result<String, String>>)>,
    /// What waits for the person to let an agent look at a site.
    leaves: Vec<Leave>,
    /// A test's own service.
    stand_in: String,
    /// And its own Codex.
    codex: Option<PathBuf>,
}
struct Leave {
    files: Weak<Files>,
    tool: String,
    args: Value,
    by: By,
    /// None while another question is open.
    said: Option<Receiver<rights::Said>>,
}
struct Form {
    kind: Kind,
    prompt: String,
    shape: Shape,
    /// Pictures it starts from.
    after: Vec<examples::Example>,
    /// How it is made, when the person chose, and whether they are choosing.
    style: Option<usize>,
    styles: bool,
    /// What the place it goes to could show.
    idea: Option<String>,
}
/// The same, for the thread that asks.
enum After {
    Ready(Vec<u8>),
    /// A file of the document.
    File(String),
}

/// Where a drawing goes.
#[derive(Clone, PartialEq, Debug)]
enum Place {
    /// A frame of its own on the page.
    Page,
    In(Id),
    /// It takes the place of this layer, or fills it.
    Over(Id),
}
/// Who asked.
pub(crate) enum By {
    Person,
    /// The conversation's number, or none for an agent of another app and its session.
    Chat(u64, Asker),
    Session(u64, Asker),
}
struct Job {
    files: Weak<Files>,
    page: String,
    place: Place,
    kind: Kind,
    name: String,
    shape: Shape,
    by: By,
    net: Net,
    got: Receiver<Drawn>,
    came: Option<Drawn>,
}
/// A file, and what an agent is told of it beside.
type Drawn = Result<(Vec<u8>, String), String>;

#[derive(Clone, Debug)]
pub enum Msg {
    Open(Kind),
    Close,
    Prompt(String),
    Shape(Shape),
    /// The styles are shown, or no more; one is chosen, or left.
    Styles(bool),
    Style(Option<usize>),
    Go,
    Trace,
    /// Choose pictures to start from, or leave one.
    Example,
    NoExample(usize),
    Keys,
    /// Something is done to a picture.
    Retouch(Box<(Picture, retouch::Ask)>),
}

/// What agents ask of this.
pub(crate) const TOOLS: [&str; 5] = ["generate_image", "generate_svg", "vectorize_image", "find_photo", "find_icons"];
const NO_KEY: &str = "No service that draws is connected. Add a key in Settings, on the page Models.";

impl Kalka {
    /// Has the drawings made at this address instead of by the services: for tests.
    pub fn draw_at(&mut self, address: String) {
        self.draw.stand_in = address
    }
    /// The same for the catalogue of free fonts.
    pub fn fonts_at(&mut self, base: &str) {
        self.design.fonts.web.hosts = crate::design::catalogue::Hosts { api: format!("{base}/v1"), files: format!("{base}/files"), notes: format!("{base}/notes") }
    }
    pub fn draw_by(&mut self, codex: PathBuf) {
        self.draw.codex = Some(codex)
    }
    /// The person can have it draw: they gave its key, or it is the Codex of this computer.
    pub(crate) fn has_drawer(&self, service: &str) -> bool {
        if service == service::CODEX { self.draw.codex.is_some() || self.has_program(service) } else { self.has_key(service) }
    }
    pub(crate) fn draw_address(&self) -> String {
        self.draw.stand_in.clone()
    }
    /// The key of a service that draws, read off the window's thread.
    fn drawn<F>(&self, by: &'static str, work: F) -> (Net, Receiver<Drawn>)
    where
        F: FnOnce(&Net, &str) -> Drawn + Send + 'static,
    {
        let (net, secrets) = (Net::new(), self.secrets.clone());
        let mine = net.clone();
        let got = self.apart(move || {
            let key = secrets.read(by).map_err(|e| e.to_string())?.ok_or_else(|| t("Your computer no longer has the key of this service.").to_string())?;
            work(&mine, &key)
        });
        (net, got)
    }
}

/// Starts a drawing in a tab, or gives back the reason and who asked.
#[allow(clippy::too_many_arguments)]
fn start(k: &mut Kalka, i: usize, kind: Kind, prompt: String, shape: Shape, place: Place, name: String, after: Vec<After>, by: By) -> Result<&'static str, (String, By)> {
    let p = &k.own.prefs;
    let chosen = if kind == Kind::Image { &p.draw_image } else { &p.draw_svg };
    let o = if after.is_empty() { service::who(kind, chosen, |s| k.has_drawer(s)) } else { service::who_after(chosen, |s| k.has_drawer(s)) };
    let Some(o) = o else { return Err((t(if after.is_empty() { NO_KEY } else { "No service connected here can start from an image. Add a key of OpenRouter or fal.ai in Settings, on the page Models." }).into(), by)) };
    let (at, files) = (k.draw.stand_in.clone(), k.tabs[i].files.clone());
    let after = move || {
        let read = |a| match a {
            After::Ready(b) => Some(b),
            After::File(f) => examples::small(&files.read(&f)?),
        };
        after.into_iter().map(read).collect::<Option<Vec<Vec<u8>>>>().ok_or_else(|| t("This file cannot be read").to_string())
    };
    let (net, got) = if o.by == service::CODEX {
        let (net, program, folder) = (Net::new(), k.draw.codex.clone(), k.agents.home.join("agent"));
        let stop = net.stopped();
        let got = k.apart(move || {
            let program = program.or_else(|| kalka_sys::programs::find(service::CODEX)).ok_or("This program is no longer on your computer.")?;
            kalka_chat::codex_picture(&program, &prompt, shape.0, &after()?, &folder, &stop).map(|b| (b, String::new()))
        });
        (net, got)
    } else {
        k.drawn(o.by, move |net, key| service::draw(net, &o, key, &prompt, shape, &after()?, &at).map(|b| (b, String::new())))
    };
    push(k, i, kind, shape, place, name, by, net, got);
    Ok(o.name)
}
/// The same for a picture that becomes shapes.
fn trace(k: &mut Kalka, i: usize, id: Id, by: By) -> Result<(), (String, By)> {
    let Some(who) = service::who_traces(&k.own.prefs.draw_vector, |s| k.has_key(s)) else { return Err((t(NO_KEY).into(), by)) };
    let (d, files) = (&k.tabs[i].edit.doc, k.tabs[i].files.clone());
    let Some(file) = picture_of(d, id) else { return Err((t("This layer is not an image.").into(), by)) };
    let (name, at) = (d.layer_name(id).to_string(), k.draw.stand_in.clone());
    let (net, got) = k.drawn(who, move |net, key| {
        let bad = || t("This file cannot be read").to_string();
        let b = files.read(&file).ok_or_else(bad)?;
        // Every service reads PNG.
        let png = if b.starts_with(b"\x89PNG") {
            b
        } else {
            let mut out = std::io::Cursor::new(vec![]);
            image::load_from_memory(&b).map_err(|_| bad())?.write_to(&mut out, image::ImageFormat::Png).map_err(|_| bad())?;
            out.into_inner()
        };
        service::trace(net, who, key, &png, &at).map(|b| (b, String::new()))
    });
    push(k, i, Kind::Svg, SHAPES[0], Place::Over(id), name, by, net, got);
    Ok(())
}
/// The same for a photo that is found.
#[allow(clippy::too_many_arguments)]
fn seek(k: &mut Kalka, i: usize, query: String, number: usize, shape: Shape, place: Place, name: String, by: By) -> Result<(), (String, By)> {
    let Some(who) = finds::who(|s| k.has_key(s)) else { return Err((t("No service of photos is connected. Add a key of Pexels or Unsplash in Settings, on the page Models.").into(), by)) };
    let at = k.draw.stand_in.clone();
    let (net, got) = k.drawn(who, move |net, key| finds::photo(net, who, key, &query, shape, number, &at));
    push(k, i, Kind::Image, shape, place, name, by, net, got);
    Ok(())
}
#[allow(clippy::too_many_arguments)]
fn push(k: &mut Kalka, i: usize, kind: Kind, shape: Shape, place: Place, name: String, by: By, net: Net, got: Receiver<Drawn>) {
    let t = &k.tabs[i];
    let page = t.edit.doc.pages()[t.edit.page].id.to_string();
    k.draw.jobs.push(Job { files: Arc::downgrade(&t.files), page, place, kind, name, shape, by, net, got, came: None })
}

/// The document's file a layer shows.
fn picture_of(d: &Doc, id: Id) -> Option<String> {
    let back = d.style(id, "background-image").to_string();
    let back = if back.is_empty() { d.style(id, "background").to_string() } else { back };
    let src = d.attr(id, kalka_doc::name::SRC).to_string();
    let said = if src.is_empty() { back.split_once("url(")?.1.split_once(')')?.0.trim_matches(['"', '\'', ' ']).to_string() } else { src };
    (!said.contains(':')).then(|| said.trim_start_matches("../").to_string())
}
fn short(prompt: &str) -> String {
    let line = prompt.trim().lines().next().unwrap_or("");
    let cut: String = line.chars().take(40).collect();
    cut.trim_end_matches(['.', ',', ' ']).to_string()
}

/// An agent asks for a drawing; it hears of it once it is on the canvas.
pub(crate) fn asked(k: &mut Kalka, i: usize, tool: &str, args: &Value, by: By) {
    let finds = matches!(tool, "find_photo" | "find_icons");
    if finds && k.own.prefs.web == Web::Off {
        return by.answer(Answer::refused("The person keeps you from the web. Draw it yourself, as <svg>."));
    }
    if finds
        && let By::Chat(n, _) = by
    {
        let site = if tool == "find_icons" { "iconify.design" } else { finds::who(|s| k.has_key(s)).map_or("", finds::home) };
        let said = match site {
            // Without a key, there is nobody to ask: that is what it is told.
            "" => None,
            s => match rights::look(k, n, s) {
                rights::Site::Open => None,
                rights::Site::Asked(r) => Some(Some(r)),
                rights::Site::Later => Some(None),
            },
        };
        if let Some(said) = said {
            return k.draw.leaves.push(Leave { files: Arc::downgrade(&k.tabs[i].files), tool: tool.into(), args: args.clone(), by, said });
        }
    }
    found(k, i, tool, args, by)
}
/// The same once the person let it.
fn found(k: &mut Kalka, i: usize, tool: &str, args: &Value, by: By) {
    let word = |n: &str| args[n].as_str().unwrap_or("").trim().to_string();
    let finds = matches!(tool, "find_photo" | "find_icons");
    if tool == "find_icons" {
        let all: Vec<String> = args["icons"].as_array().into_iter().flatten().filter_map(|i| Some(i.as_str()?.trim().to_string())).filter(|i| !i.is_empty()).collect();
        if all.is_empty() || all.len() > finds::ICONS {
            return by.answer(Answer::refused(format!("icons: 1 to {} names or words.", finds::ICONS)));
        }
        let (net, set, at) = (Net::new(), word("set"), k.draw.stand_in.clone());
        let mine = net.clone();
        let got = k.apart(move || finds::icons(&mine, &all, &set, &at));
        return k.draw.finds.push((by, net, got));
    }
    let what = if tool == "find_photo" { "query" } else { "prompt" };
    let taken = match &by {
        By::Chat(n, _) => k.agents.worker_of(Some(*n), None),
        By::Session(n, _) => k.agents.worker_of(None, Some(*n)),
        By::Person => None,
    }
    .map(|w| w.taken.clone())
    .unwrap_or_default();
    let d = &k.tabs[i].edit.doc;
    // Said before anything is paid.
    let layer = |n: &str| {
        let w = word(n);
        if w.is_empty() {
            return Ok(None);
        }
        let id = find_by_name(&k.tabs[i], &w)?;
        match taken.iter().find(|t| d.is_inside(id, t.0) || t.0 == id) {
            Some((_, who)) => Err(format!("{who} is building {w:?} now. Work elsewhere, or tell the person.")),
            None => Ok(Some(id)),
        }
    };
    let ready = (|| {
        if tool == "vectorize_image" {
            return Ok((Place::Over(layer("id")?.ok_or("id is missing.")?), SHAPES[0], vec![]));
        }
        if word(what).is_empty() {
            return Err(format!("{what} is missing: what to see."));
        }
        let place = match (layer("replace_id")?, layer("parent_id")?) {
            (Some(r), _) => Place::Over(r),
            (_, Some(p)) => Place::In(p),
            _ => Place::Page,
        };
        let near = match place {
            Place::Over(r) => k.tabs[i].canvas.as_ref().and_then(|c| c.rect_of(d, r)).map(|r| service::nearest(r.w, r.h)),
            _ => None,
        };
        let mut after = vec![];
        for n in args["example_ids"].as_array().into_iter().flatten().filter(|_| tool == "generate_image") {
            let n = n.as_str().unwrap_or("");
            let file = picture_of(d, find_by_name(&k.tabs[i], n)?).ok_or_else(|| format!("{n:?} has no picture of the document."))?;
            after.push(After::File(file))
        }
        if after.len() > examples::MOST {
            return Err(format!("example_ids: up to {}.", examples::MOST));
        }
        Ok((place, SHAPES.into_iter().find(|s| s.0 == word("shape")).or(near).unwrap_or(SHAPES[1]), after))
    })();
    let began = match ready {
        Err(why) => Err((why, by)),
        Ok((Place::Over(id), ..)) if tool == "vectorize_image" => trace(k, i, id, by),
        Ok((place, shape, after)) => {
            let (kind, prompt) = (if tool == "generate_svg" { Kind::Svg } else { Kind::Image }, word(what));
            let name = if word("name").is_empty() { short(&prompt) } else { word("name") };
            if finds {
                let number = args["number"].as_u64().unwrap_or(1) as usize;
                seek(k, i, prompt, number, shape, place, name, by)
            } else {
                start(k, i, kind, prompt, shape, place, name, after, by).map(|_| ())
            }
        }
    };
    if let Err((why, by)) = began {
        by.answer(Answer::refused(why))
    }
}
impl By {
    pub(crate) fn answer(self, a: Answer) {
        match self {
            By::Person => {}
            By::Chat(_, w) | By::Session(_, w) => w.answer(a),
        }
    }
}

/// Puts what came on the canvas.
pub(crate) fn follow(k: &mut Kalka) {
    examples::follow(k);
    retouch::follow(k);
    for l in std::mem::take(&mut k.draw.leaves) {
        let stopped = matches!(l.by, By::Chat(c, _) if !k.agents.is_at_work(c));
        let Some(i) = k.tabs.iter().position(|t| std::ptr::eq(Arc::as_ptr(&t.files), l.files.as_ptr())).filter(|_| !stopped) else {
            l.by.answer(Answer::refused("Stopped."));
            continue;
        };
        match l.said.as_ref().map(Receiver::try_recv) {
            // Its turn to ask, unless the answer to the other question let it.
            None => asked(k, i, &l.tool, &l.args, l.by),
            Some(Ok(Ok(()))) => found(k, i, &l.tool, &l.args, l.by),
            Some(Ok(Err(why))) => l.by.answer(Answer::refused(why)),
            Some(Err(std::sync::mpsc::TryRecvError::Empty)) => k.draw.leaves.push(l),
            Some(Err(_)) => l.by.answer(Answer::refused("The person did not answer.")),
        }
    }
    for (by, net, got) in std::mem::take(&mut k.draw.finds) {
        let stopped = matches!(by, By::Chat(c, _) if !k.agents.is_at_work(c));
        match got.try_recv() {
            _ if stopped => {
                net.stop();
                by.answer(Answer::refused("Stopped."))
            }
            Ok(Ok(said)) => by.answer(Answer::said(said)),
            Ok(Err(why)) => by.answer(Answer::refused(why)),
            Err(std::sync::mpsc::TryRecvError::Empty) => k.draw.finds.push((by, net, got)),
            Err(_) => by.answer(Answer::refused("They did not come.")),
        }
    }
    let mut n = 0;
    while n < k.draw.jobs.len() {
        let j = &mut k.draw.jobs[n];
        let chat = if let By::Chat(c, _) = j.by { Some(c) } else { None };
        let stopped = chat.is_some_and(|c| !k.agents.is_at_work(c));
        let Some(i) = k.tabs.iter().position(|t| std::ptr::eq(Arc::as_ptr(&t.files), j.files.as_ptr())).filter(|_| !stopped) else {
            // The document was closed, or the person stopped the agent.
            let j = k.draw.jobs.remove(n);
            j.net.stop();
            j.by.answer(Answer::refused("Stopped."));
            continue;
        };
        if j.came.is_none() {
            j.came = match j.got.try_recv() {
                Ok(r) => Some(r),
                Err(std::sync::mpsc::TryRecvError::Empty) => None,
                Err(_) => Some(Err(t("The drawing did not come.").into())),
            }
        }
        // Not in the middle of what the person does.
        if j.came.is_none() || k.tabs[i].edit.doc.is_editing() {
            n += 1;
            continue;
        }
        let j = k.draw.jobs.remove(n);
        land(k, i, j)
    }
}
fn land(k: &mut Kalka, i: usize, j: Job) {
    let Job { page, place, kind, name, shape, by, came, .. } = j;
    let (bytes, note) = match came {
        Some(Ok(b)) => b,
        Some(Err(why)) => {
            if matches!(by, By::Person) {
                k.say_and_keep(Tone::Wrong, why.clone())
            }
            return by.answer(Answer::refused(why));
        }
        None => return,
    };
    // The agent takes back its drawing as any of its steps.
    let who = match &by {
        By::Person => None,
        By::Chat(n, _) => k.agents.name_of(Some(*n), None),
        By::Session(n, _) => k.agents.name_of(None, Some(*n)),
    };
    let tab = &mut k.tabs[i];
    let rev = tab.edit.doc.rev();
    let worker = match &by {
        By::Person => None,
        By::Chat(n, _) => k.agents.worker_of(Some(*n), None),
        By::Session(n, _) => k.agents.worker_of(None, Some(*n)),
    };
    let (mut own, mut worker) = (Worker::default(), worker);
    let w = worker.as_deref_mut().unwrap_or(&mut own);
    let mut a = put(tab, w, &page, place.clone(), kind, &name, shape, bytes.clone());
    if a.failed && place != Place::Page {
        // Its place is no longer one it can have. It was paid: it goes beside.
        a = put(tab, w, &page, Place::Page, kind, &name, shape, bytes)
    }
    tab.edit.tidy();
    if let Some(who) = who {
        tab.worked(&who, rev)
    }
    if matches!(by, By::Person) {
        if a.failed {
            k.say_and_keep(Tone::Wrong, a.text)
        } else if i == k.tab
            && let Some(id) = ids(&a.text).first().and_then(|n| layer_named(&k.tabs[i].edit.doc, n))
        {
            let tab = &mut k.tabs[i];
            tab.edit.pick(vec![id]);
            kalka_agent::Desk::show(tab, &[id])
        }
        return;
    }
    if !a.failed && !note.is_empty() {
        a.text = format!("{}\n{note}", a.text)
    }
    by.answer(a)
}
fn ids(said: &str) -> Vec<String> {
    let v: Value = serde_json::from_str(said).unwrap_or_default();
    v["ids"].as_array().into_iter().flatten().filter_map(|i| Some(i.as_str()?.to_string())).collect()
}

#[allow(clippy::too_many_arguments)]
fn put(tab: &mut Tab, w: &mut Worker, page: &str, place: Place, kind: Kind, name: &str, shape: Shape, bytes: Vec<u8>) -> Answer {
    // A layer that went in the meantime leaves the drawing a frame of its own: it was paid.
    let there = |id: Id| tab.edit.doc.page_of(id).is_some();
    let place = match place {
        Place::In(p) if !there(p) => Place::Page,
        Place::Over(p) if !there(p) => Place::Page,
        p => p,
    };
    if place == Place::Page
        && let Some(n) = tab.edit.doc.pages().iter().position(|p| *p.id == *page)
        && n != tab.edit.page
    {
        tab.show_page(n)
    }
    let d = &tab.edit.doc;
    let quoted = name.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;");
    let args = if kind == Kind::Svg {
        let old = if let Place::Over(o) = place { Some((d.attr(o, kalka_doc::name::STYLE).to_string(), tab.canvas.as_ref().and_then(|c| c.rect_of(d, o)).map(|r| (r.w.round(), r.h.round())))) } else { None };
        let Some(svg) = dressed(&String::from_utf8_lossy(&bytes), &quoted, old) else { return Answer::refused(t("What came is not an SVG that can be read.")) };
        match place {
            Place::Page => json!({ "html": svg }),
            Place::In(p) => json!({ "html": svg, "parent_id": id_of(d, p) }),
            Place::Over(o) => json!({ "html": svg, "replace_id": id_of(d, o) }),
        }
    } else {
        let (file, bytes) = match pictures::named(bytes) {
            Ok(b) => b,
            Err(why) => return Answer::refused(t(why)),
        };
        tab.files.add(&file, &bytes);
        let (src, (_, x, y)) = (format!("../{file}"), shape);
        match place {
            Place::Page => json!({ "html": format!("<div data-kalka-name=\"{quoted}\" style=\"width: {}px; height: {}px; background: url({src}) center / cover no-repeat\"></div>", x / 2, y / 2) }),
            Place::In(p) => json!({ "parent_id": id_of(d, p), "html": format!("<img data-kalka-name=\"{quoted}\" alt=\"{quoted}\" src=\"{src}\" style=\"width: 100%; aspect-ratio: {x} / {y}; object-fit: cover; display: block\">") }),
            Place::Over(o) => {
                let id = id_of(d, o);
                let what = if d.node(o).tag() == "img" { json!({ "id": id, "attributes": { "src": src } }) } else { json!({ "id": id, "styles": { "background-image": format!("url({src})"), "background-size": "cover", "background-position": "center" } }) };
                match run(tab, w, "batch_update", &json!({ "operations": [what] })) {
                    Outcome::Done(a) if !a.failed => return Answer::said(json!({ "ids": [id] }).to_string()),
                    Outcome::Done(a) => return a,
                    Outcome::Look(_) => return Answer::said(""),
                }
            }
        }
    };
    match run(tab, w, "write_html", &args) {
        Outcome::Done(a) => a,
        Outcome::Look(_) => Answer::said(""),
    }
}

/// One `<svg>` with a name and a size: its own, or that of the layer it takes the place of, whose style it
/// takes but for its picture. What runs in it is left out by `write_html`.
fn dressed(said: &str, name: &str, old: Option<(String, Option<(f32, f32)>)>) -> Option<String> {
    let from = said.find("<svg")?;
    let all = &said[from..said.rfind("</svg>")? + 6];
    let end = all.find('>')?;
    let (head, rest) = (&all[4..end], &all[end..]);
    let (closed, head) = (head.ends_with('/'), head.trim_end_matches('/'));
    if closed {
        return None;
    }
    let of = |n: &str| head.split_once(&format!(" {n}=")).and_then(|(_, r)| { let q = r.chars().next()?; r[1..].split_once(q) }).map(|v| v.0.to_string());
    let long = |n: &str| of(n)?.trim_end_matches("px").trim().parse::<f32>().ok().filter(|v| *v > 0.0);
    let view: Vec<f32> = of("viewBox").unwrap_or_default().split([' ', ',']).filter_map(|p| p.parse().ok()).collect();
    let seen = (view.len() == 4 && view[2] > 0.0 && view[3] > 0.0).then(|| (view[2], view[3]));
    let ratio = seen.map_or(1.0, |v| v.0 / v.1);
    let (w, h) = match (long("width"), long("height")) {
        (Some(w), Some(h)) => (w, h),
        (Some(w), _) => (w, w / ratio),
        (_, Some(h)) => (h * ratio, h),
        _ => seen.unwrap_or((300.0, 300.0)),
    };
    let mut head = head.to_string();
    for n in ["width", "height", "style", "data-kalka-name", "data-kalka-id"] {
        if let Some(v) = of(n) {
            head = head.replace(&format!(" {n}=\"{v}\""), "").replace(&format!(" {n}='{v}'"), "")
        }
    }
    if seen.is_none() {
        head.push_str(&format!(" viewBox=\"0 0 {w} {h}\""))
    }
    // A drawing in a unit of its own is shown at a size one can work with.
    let k = if w.max(h) > 1024.0 { 512.0 / w.max(h) } else { 1.0 };
    let (mut style, (w, h)) = match old {
        Some((s, size)) => (s, size.unwrap_or((w * k, h * k))),
        None => (String::new(), (w * k, h * k)),
    };
    style = style.split(';').map(str::trim).filter(|s| !s.is_empty() && !["background", "object-", "width", "height", "aspect-ratio"].iter().any(|p| s.starts_with(p))).collect::<Vec<_>>().join("; ");
    let style = format!("{style}{}width: {}px; height: {}px", if style.is_empty() { "" } else { "; " }, w.round(), h.round()).replace('"', "'");
    Some(format!("<svg data-kalka-name=\"{name}\"{head} style=\"{style}\"{rest}"))
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Open(kind) => {
            k.pop = None;
            let all = service::all(kind);
            if !all.iter().any(|s| k.has_key(s)) && !(kind == Kind::Image && k.has_drawer(service::CODEX)) {
                return settings::ask_for_key(k, title_of(kind), &all, false, crate::Msg::Draw(m));
            }
            let e = &k.now().edit;
            // The place that is selected says the shape.
            let shape = e.picked().first().and_then(|p| k.now().canvas.as_ref()?.rect_of(&e.doc, *p)).map_or(SHAPES[1], |r| service::nearest(r.w, r.h));
            let idea = (kind == Kind::Image).then(|| styles::idea(k)).flatten();
            k.draw.open = Some(Form { kind, prompt: String::new(), shape, after: vec![], style: None, styles: false, idea })
        }
        Msg::Close => k.draw.open = None,
        Msg::Prompt(s) => {
            if let Some(f) = &mut k.draw.open {
                f.prompt = s
            }
        }
        Msg::Shape(s) => {
            if let Some(f) = &mut k.draw.open {
                f.shape = s
            }
        }
        Msg::Styles(on) => {
            if let Some(f) = &mut k.draw.open {
                f.styles = on
            }
        }
        Msg::Style(s) => {
            if let Some(f) = &mut k.draw.open {
                (f.style, f.styles) = (s, false)
            }
        }
        Msg::Go => {
            let Some(f) = k.draw.open.take_if(|f| !f.prompt.trim().is_empty() && !examples::are_coming(&f.after)) else { return };
            // What it starts from stays.
            let place = if f.after.is_empty() { place_of(k) } else { Place::Page };
            let after = f.after.into_iter().map(|e| After::Ready(e.data)).collect();
            let prompt = f.prompt.trim().to_string();
            let name = short(&prompt);
            match start(k, k.tab, f.kind, styles::dressed(&prompt, f.style), f.shape, place, name, after, By::Person) {
                Ok(who) => k.notice = Some(say("{0} is drawing. It comes on the canvas by itself.", &[&who])),
                Err((why, _)) => k.say_so(Tone::Wrong, why),
            }
        }
        Msg::Trace => {
            let Some(id) = k.now().edit.picked().first().copied() else { return };
            if service::who_traces("", |s| k.has_key(s)).is_none() {
                return settings::ask_for_key(k, "Image vectorization", &service::TRACERS, false, crate::Msg::Draw(m));
            }
            match trace(k, k.tab, id, By::Person) {
                Ok(()) => k.notice = Some(t("The image becomes shapes. They take its place by themselves.").into()),
                Err((why, _)) => k.say_so(Tone::Wrong, why),
            }
        }
        Msg::Example => k.ask_examples(),
        Msg::NoExample(n) => {
            if let Some(f) = k.draw.open.as_mut().filter(|f| n < f.after.len()) {
                f.after.remove(n);
            }
        }
        Msg::Retouch(b) => retouch::ask(k, b.0, b.1),
        Msg::Keys => {
            k.draw.open = None;
            settings::open_at(k, settings::Page::Models)
        }
    }
}
/// The window that asks what to draw is under the selection.
pub(crate) fn is_open(k: &Kalka) -> bool {
    k.draw.open.is_some()
}
/// Another picture is drawn after this one, that the document has.
fn open_after(k: &mut Kalka, address: &str, (w, h): (u32, u32)) {
    let after = vec![examples::of_document(k, address)];
    k.draw.open = Some(Form { kind: Kind::Image, prompt: String::new(), shape: service::nearest(w as f32, h as f32), after, style: None, styles: false, idea: None })
}
/// An image or an empty layer that is selected takes the drawing; a frame with layers gets it inside.
fn place_of(k: &Kalka) -> Place {
    let e = &k.now().edit;
    match e.picked() {
        [one] if e.doc.layers(*one).next().is_none() && e.doc.text_of(*one).trim().is_empty() => Place::Over(*one),
        [one] if kalka_edit::is_frame(&e.doc, *one) => Place::In(*one),
        _ => Place::Page,
    }
}
/// Whether the selection is an image that can become shapes.
pub fn can_trace(k: &Kalka) -> bool {
    let e = &k.now().edit;
    matches!(e.picked(), [one] if picture_of(&e.doc, *one).is_some())
}

fn title_of(kind: Kind) -> &'static str {
    if kind == Kind::Image { "Generate an image" } else { "Generate an SVG" }
}
pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(f) = &k.draw.open else { return };
    let msg = crate::Msg::Draw;
    let p = &k.own.prefs;
    let image = f.kind == Kind::Image;
    let who_after = service::who_after(&p.draw_image, |s| k.has_drawer(s)).filter(|_| image);
    let who = if f.after.is_empty() { service::who(f.kind, if image { &p.draw_image } else { &p.draw_svg }, |s| k.has_drawer(s)) } else { who_after };
    let empty = f.prompt.trim().is_empty();
    let name = t(title_of(f.kind));
    // Nothing that was typed is lost by a press on the canvas, which may well be to choose where it goes.
    let idea = f.idea.as_deref().filter(|_| empty && f.after.is_empty());
    let high = if !f.after.is_empty() { 268.0 } else if image { 210.0 } else { 172.0 } + if idea.is_some() { 38.0 } else { 0.0 };
    let beside = (empty && f.after.is_empty()).then(|| msg(Msg::Close));
    spot::view(k, ui, name, (400.0, high), msg(Msg::Close), beside, |ui| {
        // Not without a key: it was asked for first.
        let Some(who) = who else { return };
        ui.col("scroll", bx().fill_w().min_h(60.0).max_h(120.0).pad_xy(12.0, 9.0).round(8.0).bg(FIELD).scroll(), |ui| {
            ui.field("prompt", &f.prompt, Field::new(txt(13.0).line(20.0)).lines().auto().hint(t("What do you want to see?")).at(bx().fill_w()))
                .on_text(move |s| msg(Msg::Prompt(s)))
                .on_key(Key::Enter, Mods::NONE, msg(Msg::Go));
        });
        if let Some(idea) = idea {
            styles::offer(ui, idea)
        }
        if !f.after.is_empty() {
            examples::view(ui, &f.after)
        }
        if image {
            ui.row("from", bx().fill_w().h(28.0).mid().gap(2.0), |ui| {
                styles::button(ui, f.style, f.styles);
                if who_after.is_some() && f.after.is_empty() {
                    examples::view(ui, &f.after)
                }
            });
        }
        ui.row("how", bx().fill_w().h(30.0).mid().gap(2.0), |ui| {
            for s in SHAPES.into_iter().filter(|_| image) {
                let on = f.shape.0 == s.0;
                ui.row(s.0, bx().h(28.0).mid().gap(5.0).pad_xy(7.0, 0.0).round(6.0).bg(if on { PILL } else { Ink::CLEAR }).hover(FIELD), |ui| {
                    let side = 11.0 / (s.1.max(s.2) as f32);
                    ui.rect("frame", bx().size((s.1 as f32 * side).round(), (s.2 as f32 * side).round()).round(2.0).border(if on { INK } else { INK_FAINT }));
                    ui.text(s.0, txt(12.0).color(if on { INK } else { INK_MUTED }));
                })
                .on_click(msg(Msg::Shape(s)));
            }
            ui.push();
            ui.press("yes", Press::new(t("Generate"), msg(Msg::Go)).strong().off(empty.then(|| t("Say what you want to see first."))));
        });
        ui.row("who", bx().fill_w().mid().gap(6.0), |ui| {
            let paid = if who.by == service::CODEX { say("{0}, with your subscription", &[&who.name]) } else { say("{0}, paid to {1} with your key", &[&who.name, &service::service_name(who.by)]) };
            ui.text(paid, txt(12.0).color(INK_FAINT).fill());
            ui.row("change", bx().h(20.0).mid(), |ui| {
                ui.text(t("Change"), txt(12.0).color(INK_MUTED));
            })
            .on_click(msg(Msg::Keys));
        });
    });
}

#[test]
fn an_svg_comes_with_a_size_and_a_name() {
    let s = dressed("Here:\n<svg xmlns=\"x\" viewBox=\"0 0 200 100\" width='100%'><path/></svg> done", "A boat", None).unwrap();
    assert_eq!(s, "<svg data-kalka-name=\"A boat\" xmlns=\"x\" viewBox=\"0 0 200 100\" style=\"width: 200px; height: 100px\"><path/></svg>");
    let s = dressed("<svg width=\"2048\" height=\"1024\"><path/></svg>", "x", Some(("position: absolute; left: 4px; background-image: url(a); width: 3px".into(), Some((40.0, 20.0))))).unwrap();
    assert!(s.contains("viewBox=\"0 0 2048 1024\"") && s.contains("style=\"position: absolute; left: 4px; width: 40px; height: 20px\""), "{s}");
    assert!(dressed("Sorry, I cannot", "x", None).is_none());
}
