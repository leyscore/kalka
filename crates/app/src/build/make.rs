// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A design becomes a project of code, in a folder the person chooses, and opens in Build. It is the front alone: what
//! its pages list is in `src/data`, where a developer or an agent puts what a back gives.
use super::view::on as said;
use super::{Doing, Fail, Open, Step, Told, Tool, fresh, go_in, new_tab, tools, view};
use crate::bell::Tone;
use crate::export::{launch::roots, work::Site};
use crate::words::say;
use crate::{Kalka, Tab, t};
use kalka_doc::{Doc, Id};
use kalka_export::site::{Target, folder_name, pages_of};
use kalka_prefs::Website;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Press, Ui, bx, txt};
use std::path::{Path, PathBuf};

type U<'a> = Ui<'a, crate::Msg>;

#[derive(Clone, Debug)]
pub enum Msg {
    /// The design in front, else the last that was.
    Start,
    /// This page goes with the others, or stays out.
    Page(usize),
    /// Asks for the folder.
    Choose,
}

/// A design on its way to a project.
pub struct Make {
    /// Which design, by its tab: the person may close it meanwhile.
    of: u64,
    pub name: String,
    pub pages: Vec<Page>,
    /// The agent that asked, and whether it was told how it ended.
    pub by: Option<String>,
    pub told: bool,
    pub is: Stand,
}
pub struct Page {
    pub id: Id,
    pub name: String,
    /// Its address, when it goes with the others.
    pub route: Option<String>,
}
#[derive(PartialEq, Clone, Debug)]
pub enum Stand {
    Asked,
    Making,
    /// Where it is.
    Made(PathBuf),
    Not(String),
}
impl Make {
    /// Another choice of pages: which is the home page and what the others are called follow.
    fn choose(&mut self, d: &Doc, body: Id, on: &[Id]) {
        let kept = pages_of(d, &kept(d, body, on));
        for p in &mut self.pages {
            p.route = kept.iter().find(|k| k.id == p.id).map(|k| k.route.clone())
        }
    }
    fn on(&self) -> Vec<Id> {
        self.pages.iter().filter(|p| p.route.is_some()).map(|p| p.id).collect()
    }
}
/// What goes with these pages: their own artboards, and what they are on other screens.
fn kept(d: &Doc, body: Id, on: &[Id]) -> Vec<kalka_export::Root> {
    let mut all = roots(d, body);
    let out: Vec<Id> = pages_of(d, &all).iter().filter(|p| !on.contains(&p.id)).flat_map(|p| kalka_widths::screens(d, p.id)).collect();
    all.retain(|r| !out.contains(&r.id));
    // The phone's version of a page that stays out would be a page of its own.
    let stray: Vec<Id> = pages_of(d, &all).into_iter().map(|p| p.id).filter(|i| !on.contains(i)).collect();
    all.retain(|r| !stray.contains(&r.id));
    all
}

fn has_frames(t: &Tab) -> bool {
    t.site.is_none() && crate::export::frames(&t.edit.doc).next().is_some()
}
/// The design one would turn into a project: the one in front, else the last that was.
fn design(k: &Kalka) -> Option<usize> {
    let all = || k.tabs.iter().enumerate().filter(|(_, t)| has_frames(t));
    all().find(|(i, _)| *i == k.tab).or_else(|| all().max_by_key(|(_, t)| t.shown)).map(|t| t.0)
}
/// What the door of Build offers.
pub fn offer(k: &Kalka) -> Option<String> {
    design(k).map(|i| k.tabs[i].name())
}
pub fn can(k: &Kalka) -> bool {
    k.site().is_none() && k.tabs.get(k.tab).is_some_and(has_frames)
}

/// The card where one chooses the pages, then the folder. `only`: the pages an agent named. Gives its tab.
pub fn start(k: &mut Kalka, at: usize, only: &[Id], by: Option<String>) -> Result<usize, &'static str> {
    const NONE: &str = "Draw a frame first: each large frame becomes a page of the site.";
    let tab = k.tabs.get_mut(at).ok_or(NONE)?;
    tab.edit.stop();
    let (of, name, e) = (tab.care.id, tab.name(), &tab.edit);
    let (d, body) = (&e.doc, e.body());
    let whole = pages_of(d, &roots(d, body));
    if whole.is_empty() {
        return Err(NONE);
    }
    let first = |i: &Id| kalka_widths::first_screen(d, *i).unwrap_or(*i);
    let picked: Vec<Id> = if only.is_empty() && by.is_none() { e.picked().iter().map(first).collect() } else { only.iter().map(first).collect() };
    let mut on: Vec<Id> = whole.iter().map(|p| p.id).filter(|i| picked.contains(i)).collect();
    if on.is_empty() {
        on = whole.iter().map(|p| p.id).collect()
    }
    let pages = whole.into_iter().map(|p| Page { id: p.id, name: p.name, route: None }).collect();
    let mut make = Make { of, name, pages, by, told: false, is: Stand::Asked };
    make.choose(d, body, &on);
    // Someone who draws elsewhere is not taken away from it: they are told.
    let stays = make.by.is_some() && k.tab != at && !k.is_home();
    let (was, card) = (k.tab, card_of(k, of));
    match card {
        Some(i) => k.show_tab(i),
        None => new_tab(k),
    }
    let i = k.tab;
    if let Some(o) = k.site_mut() {
        (o.make, o.step, o.tool, o.problem) = (Some(make), Step::Make, None, None)
    }
    if stays {
        k.show_tab(was)
    }
    Ok(i)
}
/// The card that waits already for this design.
pub fn card_of(k: &Kalka, of: u64) -> Option<usize> {
    k.tabs.iter().position(|t| t.site.as_ref().is_some_and(|o| o.step == Step::Make && o.make.as_ref().is_some_and(|m| m.of == of)))
}
/// The tab where what an agent asked for this design is, until it was told how it ended.
pub fn asked_for(k: &Kalka, of: u64) -> Option<usize> {
    k.tabs.iter().position(|t| t.site.as_ref().and_then(|o| o.make.as_ref()).is_some_and(|m| m.of == of && !m.told && (m.by.is_some() || matches!(m.is, Stand::Asked | Stand::Making))))
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Start => {
            let Some(at) = design(k) else { return };
            if let Err(why) = start(k, at, &[], None) {
                k.say_so(Tone::Wrong, t(why).into())
            }
        }
        Msg::Page(i) => {
            let Some(mut make) = k.site_mut().and_then(|o| o.make.take()) else { return };
            if let Some(e) = k.tabs.iter().find(|t| t.care.id == make.of).map(|t| &t.edit) {
                let mut on = make.on();
                if let Some(id) = make.pages.get(i).map(|p| p.id) {
                    if on.contains(&id) { on.retain(|o| *o != id) } else { on.push(id) }
                }
                make.choose(&e.doc, e.body(), &on)
            }
            if let Some(o) = k.site_mut() {
                (o.make, o.problem) = (Some(make), None)
            }
        }
        Msg::Choose => {
            if k.site().is_some_and(|o| o.step == Step::Make && o.make.as_ref().is_some_and(|m| m.is != Stand::Making && !m.on().is_empty())) {
                if kalka_here::BROWSER {
                    // There is no folder here: a machine of Kalka Cloud holds it.
                    into(k, k.now().care.id, Path::new(""))
                } else {
                    k.ask_project_folder()
                }
            }
        }
    }
}

/// The person chose where it goes: `card` is the tab they chose it in.
pub fn into(k: &mut Kalka, card: u64, folder: &Path) {
    let Some(at) = k.tabs.iter().position(|t| t.care.id == card) else { return };
    let Some(make) = k.tabs[at].site.as_deref().filter(|o| o.step == Step::Make && o.busy.is_none()).and_then(|o| o.make.as_ref()) else { return };
    let (of, on, name) = (make.of, make.on(), make.name.clone());
    let made = k.tabs.iter().find(|t| t.care.id == of).ok_or("The design was closed. Open it again to turn it into a project.").and_then(|t| {
        let (d, body) = (&t.edit.doc, t.edit.body());
        // Read again: something may have been drawn, or taken away, since the card opened.
        let left: Vec<Id> = on.into_iter().filter(|i| d.is_layer(*i) && d.is_artboard(*i)).collect();
        let all: Vec<Id> = kept(d, body, &left).iter().map(|r| r.id).collect();
        let site = Site::of(d, &all, &name).ok_or("There is nothing to export.")?;
        let files = t.files.clone();
        let load: kalka_canvas::Load = std::sync::Arc::new(move |f| files.data(f));
        Ok((site, load))
    });
    let (keys, wake, parent) = (k.keys(), k.waker(), folder.to_path_buf());
    let Some(o) = k.tabs[at].site.as_deref_mut() else { return };
    let (site, load) = match made {
        Ok(x) => x,
        Err(why) => return stop(o, t(why).into()),
    };
    let called = folder_name(site.name());
    (o.problem, o.step) = (None, Step::Opening);
    o.way = Website { id: fresh(), tool: Tool::Folder.word().into(), name, address: String::new(), door: String::new(), place: String::new() };
    if let Some(m) = &mut o.make {
        m.is = Stand::Making
    }
    let way = o.way.clone();
    o.busy = Some(super::start(wake, Doing::Making, move |net, tell| {
        // Drawing asks for more room than a thread has.
        let made = kalka_here::thread::scope(|s| {
            let work = kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn_scoped(s, move || site.make(load, Target::React));
            work.ok()?.join().ok()
        });
        let (files, absent) = made.ok_or(Fail::Said("There is nothing to export."))?.map_err(|e| Fail::Said(e.0))?;
        if kalka_here::BROWSER {
            let mut way = way;
            tools::hold(net, &mut way, files)?;
            tell(Told::Made(way.clone(), absent));
            // The machine brings the libraries as it starts.
            tell(Told::Installing);
            return go_in(net, &keys, way, tell);
        }
        let at = write(&parent, &called, &files).map_err(|e| Fail::Computer(e.to_string()))?;
        let name = at.file_name().map_or(way.name.clone(), |n| n.to_string_lossy().into_owned());
        let way = Website { door: at.to_string_lossy().into_owned(), name, ..way };
        tell(Told::Made(way.clone(), absent));
        // The code is ours: nobody has to be asked whether to trust it, and nothing brought its libraries yet.
        tools::install(net, &keys, &way)?;
        go_in(net, &keys, way, tell)
    }))
}
/// In a folder of its own, under the one that was chosen: nothing that is there is written over.
fn write(parent: &Path, name: &str, files: &[kalka_export::File]) -> std::io::Result<PathBuf> {
    let mut n = 1;
    let at = loop {
        let at = parent.join(if n == 1 { name.to_string() } else { format!("{name}-{n}") });
        match kalka_here::fs::create_dir(&at) {
            Ok(()) => break at,
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists && n < 1000 => n += 1,
            Err(e) => return Err(e),
        }
    };
    let all = files.iter().try_for_each(|f| {
        let to = at.join(&f.path);
        to.parent().map_or(Ok(()), kalka_here::fs::create_dir_all)?;
        kalka_here::fs::write(to, &f.bytes)
    });
    // Half a project is worth nothing, and this folder was not there before.
    if let Err(e) = all {
        let _ = kalka_here::fs::remove_dir_all(&at);
        return Err(e);
    }
    Ok(at)
}
/// It was not made: the card is there again, and says why.
fn stop(o: &mut Open, why: String) {
    o.step = Step::Make;
    o.problem = Some(why.clone());
    if let Some(m) = &mut o.make {
        m.is = Stand::Not(why)
    }
}
/// It is written: what follows is to open it, as any folder.
pub(super) fn made(o: &mut Open, way: Website) {
    if let Some(m) = &mut o.make {
        m.is = Stand::Made(PathBuf::from(&way.door))
    }
    (o.way, o.installs) = (way, !kalka_here::BROWSER)
}
/// What went wrong before it was written is said on the card. `false`: it is there, and did not open.
pub(super) fn failed(o: &mut Open, f: &Fail) -> bool {
    if o.make.as_ref().is_none_or(|m| m.is != Stand::Making) {
        return false;
    }
    let why = match f {
        Fail::Said(w) => t(w).to_string(),
        Fail::Computer(w) => format!("{} {}", t("The project could not be written there."), crate::words::why(w)),
        _ => t("The project could not be written there.").into(),
    };
    stop(o, why);
    true
}

// ---- the card

const ROW: f32 = 36.0;
pub fn view(o: &Open, ui: &mut U) {
    let Some(m) = &o.make else { return };
    let words = t("Kalka writes its pages, components, styles and images as a React project, and opens it here. A developer or an agent can add accounts and a database to the same project later.");
    let title = say("Turn “{0}” into a project", &[&m.name]);
    let title = match &m.by {
        Some(by) => say("{0} wants to turn “{1}” into a project", &[by, &m.name]),
        None => title,
    };
    view::head(ui, true, &title, words);
    ui.space(16.0);
    let n = m.pages.len();
    ui.col("pages", bx().fill_w().h((n as f32).min(6.5) * ROW).scroll(), |ui| {
        for (i, p) in m.pages.iter().enumerate() {
            let is = p.route.is_some();
            ui.row(("page", i), bx().fill_w().h(ROW).mid().gap(12.0).pad_xy(10.0, 0.0).round(8.0).hover(FIELD), |ui| {
                ui.check("on", if p.name.trim().is_empty() { t("Untitled") } else { &p.name }, is, said(super::Msg::Makes(Msg::Page(i))));
                ui.push();
                if let Some(r) = &p.route {
                    ui.text(format!("/{r}"), txt(13.0).color(INK_MUTED));
                }
            })
            .on_click(said(super::Msg::Makes(Msg::Page(i))));
        }
    });
    view::wrong(o, ui);
    ui.space(18.0);
    let none = m.pages.iter().all(|p| p.route.is_none());
    view::foot(ui, vec![Press::new(t(if kalka_here::BROWSER { "Make the project" } else { "Choose where it goes…" }), said(super::Msg::Makes(Msg::Choose))).strong().off(none.then(|| t("Choose at least one page")))])
}
/// The way in, for the design that is open beside.
pub fn row(k: &Kalka, ui: &mut U) {
    let Some(name) = offer(k) else { return };
    ui.row("make", bx().fill_w().h(52.0).mid().gap(12.0).pad_xy(14.0, 0.0).round(12.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.icon(Icon::Frame, 16.0, INK_LABEL);
        ui.text(say("Turn “{0}” into a project", &[&name]), txt(13.0).medium().fill());
    })
    .tip(t(if kalka_here::BROWSER { "Its frames become the pages of a site, kept in Kalka Cloud" } else { "Its frames become the pages of a site, in a folder you choose" }), "")
    .on_click(said(super::Msg::Makes(Msg::Start)));
}
/// Where what was made is.
pub fn place(o: &Open, ui: &mut U) {
    if kalka_here::BROWSER {
        return;
    }
    if let Some(Stand::Made(at)) = o.make.as_ref().map(|m| &m.is) {
        ui.space(14.0);
        view::folder(ui, &at.to_string_lossy())
    }
}

#[cfg(test)]
mod tests {
    use super::super::asked::Agent;
    use super::super::screens::{calm, on, press, shot, until, window};
    use super::super::{Msg as Build, send};
    use super::*;
    use super::super::sizes;
    use kalka_sites::model::Size;
    use kalka_ui::Harness;
    use serde_json::json;

    /// While what was made opens, a long folder and a long name stay in the card, and so does its button.
    #[test]
    fn a_long_folder_stays_in_the_card() {
        for (n, (w, name)) in [(1440.0, "new-project-e7d4-oleg-mayhopar-workers-d"), (720.0, "new-project-e7d4-oleg-mayhopar-workers-d"), (1440.0, &*"a-very-long-name-".repeat(9))].into_iter().enumerate() {
            let Some(mut h) = window(w, 700.0) else { return };
            h.send(on(Build::Switch(true)));
            let at = std::env::home_dir().unwrap().join("Downloads/clients/2026").join(name);
            let o = h.app.site_mut().unwrap();
            o.way = Website { id: "1".into(), tool: Tool::Folder.word().into(), name: name.into(), door: at.to_string_lossy().into(), ..o.way.clone() };
            o.make = Some(Make { of: 0, name: name.into(), pages: vec![], by: None, told: false, is: Stand::Made(at) });
            o.step = Step::Opening;
            calm(&mut h);
            shot(&mut h, &format!("opens-long-{n}"));
            let (stop, title) = (h.find(t("Stop")).unwrap(), h.find(&say("Opening {0}…", &[&name])).unwrap());
            // 12 in the button and 16 in the card on its right, 16 in the card on the left.
            let (left, right) = (title.x - 16.0, stop.right() + 28.0);
            assert!(right - left <= 561.0 && right <= w && title.right() < stop.x, "{left} {right} {title:?} {stop:?}")
        }
    }

    /// A folder of its own, gone with the trial.
    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Folder {
            let at = std::env::temp_dir().join(format!("kalka-make-{name}-{}", kalka_here::run_number()));
            let _ = kalka_here::fs::remove_dir_all(&at);
            kalka_here::fs::create_dir_all(&at).unwrap();
            Folder(at)
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = kalka_here::fs::remove_dir_all(&self.0);
        }
    }
    fn make(h: &Harness<Kalka>) -> &Make {
        h.app.site().unwrap().make.as_ref().unwrap()
    }
    fn routes(h: &Harness<Kalka>) -> Vec<Option<&str>> {
        make(h).pages.iter().map(|p| p.route.as_deref()).collect()
    }
    fn chosen(h: &mut Harness<Kalka>, at: &Path) {
        let card = h.app.now().care.id;
        into(&mut h.app, card, at)
    }

    #[test]
    fn nothing_is_written_over() {
        let f = Folder::new("twice");
        let file = |s: &str| [kalka_export::File { path: "src/a.txt".into(), bytes: s.into() }];
        let (a, b) = (write(&f.0, "shop", &file("1")).unwrap(), write(&f.0, "shop", &file("2")).unwrap());
        assert_eq!((a, b), (f.0.join("shop"), f.0.join("shop-2")));
        assert_eq!(kalka_here::fs::read(f.0.join("shop/src/a.txt")).unwrap(), b"1");
        // One that cannot be written whole is not left there.
        let bad = [kalka_export::File { path: "x".into(), bytes: vec![] }, kalka_export::File { path: "x/y".into(), bytes: vec![] }];
        assert!(write(&f.0, "bad", &bad).is_err() && !kalka_here::exists(&f.0.join("bad")))
    }

    #[test]
    fn one_chooses_the_pages() {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        send::tests::drawn(&mut h);
        press(&mut h, "Build");
        shot(&mut h, "make-0-door");
        let name = h.app.tabs.iter().find(|t| t.site.is_none() && has_frames(t) && t.shown > 0).unwrap().name();
        h.click_text(&say("Turn “{0}” into a project", &[&name]));
        calm(&mut h);
        assert_eq!(routes(&h), [Some(""), Some("the-menu")]);
        shot(&mut h, "make-1-card");
        // Without the first, the other is the home page; its phone's version does not come back alone.
        h.click_text("Winter menu");
        calm(&mut h);
        assert_eq!(routes(&h), [None, Some("")]);
        h.click_text("The menu");
        calm(&mut h);
        assert_eq!(routes(&h), [None, None]);
        shot(&mut h, "make-2-none");
        h.click_text("Winter menu");
        h.click_text("The menu");
        calm(&mut h);
        assert_eq!(routes(&h), [Some(""), Some("the-menu")]);
        // The way back is the door.
        h.send(on(Build::Back));
        assert!(h.app.site().unwrap().make.is_none() && h.app.site().unwrap().step == Step::Choose);
        // What is picked in the design is what goes.
        press(&mut h, "Design");
        let id = h.app.now().edit.doc.by_kalka_id("menu").unwrap();
        h.app.now_mut().edit.pick([id]);
        h.send(crate::Msg::Do(crate::Command::MakeProject));
        calm(&mut h);
        assert_eq!(routes(&h), [None, Some("")])
    }

    #[test]
    fn what_cannot_be_written_is_said_on_the_card() {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        send::tests::drawn(&mut h);
        h.send(crate::Msg::Do(crate::Command::MakeProject));
        chosen(&mut h, Path::new("/nowhere/at/all"));
        until(&mut h, "why", |k| k.site().is_some_and(|o| o.busy.is_none() && o.problem.is_some()));
        calm(&mut h);
        assert!(h.app.site().unwrap().step == Step::Make && matches!(make(&h).is, Stand::Not(_)));
        shot(&mut h, "make-3-refused");
        // The design is closed meanwhile.
        let i = h.app.tabs.iter().position(|t| t.care.id == make(&h).of).unwrap();
        h.app.drop_tab(i);
        let f = Folder::new("closed");
        chosen(&mut h, &f.0);
        assert!(h.app.site().unwrap().problem.as_ref().unwrap().contains(t("The design was closed. Open it again to turn it into a project.")));
        assert_eq!(kalka_here::fs::read_dir(&f.0).unwrap().count(), 0)
    }

    #[test]
    fn an_agent_asks_and_the_person_chooses() {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        send::tests::drawn(&mut h);
        let mut a = Agent::new(&mut h, "makes");
        assert!(a.is_refused(&mut h, "get_site", json!({})).contains("make_project"));
        assert!(a.is_refused(&mut h, "make_project", json!({ "ids": ["hero"] })).contains("not a frame"));
        assert!(a.does(&mut h, "find_tools", json!({ "query": "turn this design into a project in Build" })).starts_with("make_project"));
        // No.
        let is_asked = |k: &Kalka| k.site().and_then(|o| o.make.as_ref()).is_some_and(|m| m.is == Stand::Asked);
        let r = a.starts("make_project", json!({}));
        until(&mut h, "the card", is_asked);
        calm(&mut h);
        shot(&mut h, "make-4-an-agent-asks");
        h.send(on(Build::Back));
        let (said, failed) = a.ends(&mut h, r);
        assert!(failed && said.contains("no project was made"), "{said}");
        // Yes, for one page. No libraries are brought in a trial: what follows is not looked at.
        press(&mut h, "Design");
        let r = a.starts("make_project", json!({ "ids": ["menu"] }));
        until(&mut h, "the card", is_asked);
        assert_eq!(routes(&h), [None, Some("")]);
        let f = Folder::new("asked");
        chosen(&mut h, &f.0);
        let (said, failed) = a.ends(&mut h, r);
        h.send(on(Build::Stop));
        assert!(!failed && said.contains("written in") && said.contains("\"The menu\" at /."), "{said}");
        let at = kalka_here::fs::read_dir(&f.0).unwrap().next().unwrap().unwrap().path();
        assert!(kalka_here::is_file(&at.join("src/routes/index.tsx")) && kalka_here::is_file(&at.join("README.md")))
    }

    /// `KALKA_MAKE=design.kalka KALKA_MAKE_SAYS=words of its first page KALKA_MADE_IN=empty folder`, and
    /// `KALKA_MADE_FOR=390` when it is drawn at that narrow width alone: the whole way,
    /// from the design to a page changed in Build and written in the folder. It brings the real libraries.
    #[test]
    fn from_a_design_to_its_project() {
        let (Ok(from), Ok(words), Ok(to)) = (std::env::var("KALKA_MAKE"), std::env::var("KALKA_MAKE_SAYS"), std::env::var("KALKA_MADE_IN")) else { return };
        let Some(mut h) = window(1440.0, 900.0) else { return };
        h.app.open(Path::new(&from));
        until(&mut h, "the design", |k| k.tabs.iter().any(|t| has_frames(t) && t.name() != "Untitled"));
        calm(&mut h);
        shot(&mut h, "make-5-design");
        h.send(crate::Msg::Do(crate::Command::MakeProject));
        calm(&mut h);
        shot(&mut h, "make-6-card");
        chosen(&mut h, Path::new(&to));
        until(&mut h, "the libraries", |k| k.site().is_some_and(|o| o.installs));
        shot(&mut h, "make-7-installs");
        let is = |k: &Kalka| k.site().is_some_and(|o| o.busy.is_none());
        assert!((0..9).any(|_| std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| until(&mut h, "the project", is))).is_ok()));
        assert!(h.app.site().unwrap().is_ready(), "{:?}", h.app.site().unwrap().problem);
        calm(&mut h);
        shot(&mut h, "make-8-in-build");
        // It is seen at the size it was drawn for, nothing waits, and what fills the window has no edge to pull.
        let e = &h.app.now().edit;
        let (first, own) = (sizes::first(&e.doc), sizes::drawn(&e.doc));
        let board = e.doc.layers(e.body()).next().unwrap();
        assert_eq!((h.app.site().unwrap().size, h.app.site_changes().len()), (first, 0));
        assert_eq!(std::env::var("KALKA_MADE_FOR").ok().and_then(|w| w.parse().ok()), own);
        assert!(own.is_none_or(|w| e.doc.style(board, "width") == format!("{w}px")));
        let page = e.doc.layers(board).next().unwrap();
        h.app.now_mut().edit.pick([page]);
        calm(&mut h);
        let r = h.app.now().canvas.as_ref().unwrap().rect_of(&h.app.now().edit.doc, page).unwrap();
        let (x, y) = h.app.now().edit.camera.to_view(r.right(), r.y + r.h / 2.0);
        assert!(h.app.now().canvas.as_ref().is_some_and(|c| h.app.now().edit.grip_at(c, x, y).is_none()));
        for (size, name) in [(Size::All, "make-8-computer"), (Size::Tablet, "make-8-tablet"), (Size::Phone, "make-8-phone"), (first, "make-8-again")] {
            h.send(on(Build::Size(sizes::screen(size))));
            calm(&mut h);
            shot(&mut h, name)
        }
        assert_eq!(h.app.site_changes().len(), 0);
        let d = &h.app.now().edit.doc;
        let id = d.walk(d.pages()[0].body).filter(|i| d.is_layer(*i) && d.text_of(*i).trim() == words).last().expect("the words");
        h.app.now_mut().edit.pick([id]);
        h.app.now_mut().edit.doc.set_words(id, "Changed in Build");
        calm(&mut h);
        assert_eq!(h.app.site_changes().iter().map(|c| c.1).collect::<Vec<_>>(), [true], "{:?}", h.app.site_changes());
        shot(&mut h, "make-9-changed");
        // A look changed where it was drawn is its look everywhere.
        h.app.now_mut().edit.doc.begin("Color");
        h.app.now_mut().edit.doc.set_style(id, "color", "#00aa00");
        h.app.now_mut().edit.doc.commit();
        calm(&mut h);
        let made = &h.app.site().unwrap().leaf.made;
        assert!(made.iter().any(|m| matches!(m.edit.what, kalka_sites::model::What::Style { size: Size::All, .. })), "{made:?}");
        h.send(on(Build::Live(true)));
        h.send(on(Build::Send));
        until(&mut h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && o.count() == 0));
        let at = PathBuf::from(&h.app.site().unwrap().way.door);
        let holds = |p: &Path| kalka_here::fs::read_to_string(p).is_ok_and(|s| s.contains("Changed in Build"));
        let all: Vec<PathBuf> = ["src/data", "src/routes", "src/components"].iter().flat_map(|f| kalka_here::fs::read_dir(at.join(f)).into_iter().flatten().flatten()).map(|f| f.path()).filter(|p| holds(p)).collect();
        println!("written in {all:?}");
        assert_eq!(all.len(), 1)
    }
}
