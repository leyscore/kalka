// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site made elsewhere, open on the canvas: one changes it with the tools of the editor, sees what changed,
//! and sends it back. A site is a tab like any other; what is of the site is in [`Open`].
//! Nothing here waits for the network on the window's thread.
pub(crate) mod agents;
mod changes;
mod data;
mod opens;
pub(crate) mod contents;
pub(crate) mod make;
pub(crate) mod send;
#[cfg(test)]
mod asked;
#[cfg(test)]
mod screens;
#[cfg(test)]
mod shelves;
mod pieces;
mod sheet;
mod sizes;
mod table;
pub(crate) mod tools;
mod view;

use crate::bell::Tone;
use crate::files::Files;
use crate::rail::Panel;
use crate::settings::Hidden;
use crate::parts::tint::{Slide, Tint};
use crate::sizes::Size as Screen;
use crate::{Kalka, Tab, t};
use changes::Made;
use kalka_canvas::Canvas;
use kalka_doc::{Doc, Id};
use kalka_edit::Editor;
use kalka_net::Net;
use kalka_prefs::Website;
use kalka_sites::Trouble;
use kalka_sites::model::{Crossing, Brief, FROM, Change, Edit, Item, List, Page, Planned, Platform, Site, Size, Token, What, Write};
use kalka_style::Rgba;
use kalka_ui::{Key, Mods};
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, Sender, TryRecvError, channel};
use std::sync::{Arc, Mutex};
use tools::{Came, Fail, Keys, Shared, Tool};
pub use pieces::{update as put_piece, ghost as piece_ghost, view as pieces_panel};
pub use sizes::{own_here, same_again};
pub use tools::RIGHTS;
pub use table::{instead, kinds, kinds_high};
pub use opens::lands;
pub use view::{SWITCH, chip, door, end, pages, paint_was, panel, pick_head, rows, strip, switch, versus};

/// What this part of the app is called: it may take another name.
pub const NAME: &str = "Build";

#[derive(Clone, Debug)]
pub enum Msg {
    /// From the design to the site, and back.
    Switch(bool),
    /// Another site than those that are open.
    New,
    Pick(Tool),
    /// One that was opened before, by what it is called here.
    Known(String),
    Forget(String),
    /// It is asked once more before a project goes with its code.
    Sure(String),
    /// The whole code of a project that Kalka Cloud keeps, for the person's computer.
    Code(String),
    Address(String),
    /// The two keys of an app of the shop.
    AppId(String),
    AppSecret(Hidden),
    /// Copies what the app may do.
    Rights,
    /// What a tool wants beside its key.
    Part(String),
    /// The address of the site that shows the contents.
    Shown(String),
    /// Where one makes the key.
    KeysAt,
    /// One of the sites the account sees.
    Place(usize),
    Go,
    /// Opens the sign-in page the browser held back.
    SignIn,
    /// The person lets the code of this folder run.
    Trust,
    Install,
    /// The page of the site where one adds the plugin.
    Plugin,
    /// Takes the plugin itself, to add it there.
    Download,
    Back,
    Stop,
    Again,
    /// The home page without one.
    Page(Option<String>),
    Search(String),
    Contents(contents::Msg),
    /// Changes go to all the elements of the kind, or to this one.
    Everywhere(bool),
    /// The fields the selected element can show are open; it shows this one, or words of its own; the content it is about.
    Binds(bool),
    Bind(Option<String>),
    Source,
    /// The page as on this screen.
    Size(Screen),
    /// What is selected has nothing of its own at this size any more.
    Same,
    Color(Option<usize>),
    Colors(bool),
    Slide(Slide, (f32, f32), bool),
    Hex(String),
    Review(bool),
    /// Shows a change on the page.
    See(usize),
    /// The changes of an element, by their places.
    TakeBack(Vec<usize>),
    /// How much of the page is as it was, from its left.
    Split(f32),
    Live(bool),
    Send,
    /// What was drawn, on its way to a site.
    Sends(send::Msg),
    /// A design that becomes a project.
    Makes(make::Msg),
    Publish,
    Discard,
    Undo,
    Pieces(pieces::Msg),
    /// The new page an agent asks for: made, or not.
    Wish(bool),
}

/// How far one is.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Step {
    /// Which tool, or which site of before.
    #[default]
    Choose,
    Address,
    /// With the address, the key the tool gives.
    Keys,
    /// Several sites behind one sign-in.
    Places,
    /// A folder is about to run its own code.
    Trust,
    Plugin,
    /// Which pages of a design become a project, and where.
    Make,
    /// On its way, or stopped on the way.
    Opening,
    Ready,
}

/// A page that is not on screen, with what was changed on it.
struct Stash {
    edit: Editor,
    files: Arc<Files>,
    placed: Option<kalka_canvas::Camera>,
    left: crate::left::State,
    of: Leaf,
}
/// What is known of one page.
#[derive(Default)]
struct Leaf {
    page: Page,
    /// The page as it was read: what changed is found by looking at both.
    was: Option<Doc>,
    made: Vec<Made>,
    plans: Vec<Planned>,
    looked: HashSet<Id>,
    /// Sent already, while something else of the page could not be.
    gone: Vec<Edit>,
    /// The colours of the site its looks were last read with.
    tints: Vec<(String, String)>,
    /// The state of the document `made` was read in.
    seen: Option<u64>,
    /// The size its looks were last read at.
    sized: Size,
    /// The state of the document they are of, on a tablet or a phone.
    fresh: u64,
    /// The page as it was read, at the size on screen.
    then: Option<(Size, Doc)>,
    /// The sizes something was given a look of its own at.
    used: Vec<Size>,
    /// The page before a component was put on it, and the one with it once that was undone.
    before: Option<Box<Side>>,
    after: Option<Box<Side>>,
    /// How often the page says each colour.
    tones: HashMap<u32, usize>,
}
/// A page and the site around it on the other side of a [`Crossing`].
struct Side {
    page: Stash,
    others: HashMap<Option<String>, Stash>,
    everywhere: HashSet<String>,
    /// What was changed on the other pages when one came from there.
    left: Vec<(Option<String>, Vec<Edit>)>,
    way: Crossing,
}
/// What putting a component is called among the steps of both pages.
const PLACED: &str = "Put a component";

/// What became of what was sent.
struct Sent {
    /// The items that were refused, and why.
    not: Vec<(String, Trouble)>,
    /// What is on the site now, by item.
    done: Vec<String>,
    published: Vec<Change>,
    /// The looks the site has no setting for.
    left: Vec<String>,
}
enum Told {
    Entered(Website, Shared, Box<Site>),
    /// The items of a list, for these words.
    Briefs(String, String, Vec<Brief>),
    Page(Option<String>, Box<Came>),
    /// The same page, with what its scripts put in it.
    Played(Option<String>, Box<Came>),
    Waiting(Vec<Change>),
    /// The way back from what was just sent.
    Way(Crossing),
    /// The site is on the other side, before a component or after it.
    Crossed(bool, Result<Crossing, (Crossing, Trouble)>),
    Sent(Sent),
    Undone,
    /// It brings the libraries first.
    Installing,
    /// Where its code is on this computer.
    Root(PathBuf),
    /// The versions of the items of a page, once some of it was sent.
    Fresh(Page),
    /// The colours of the site, once some of it was sent.
    Colors(Vec<Token>),
    Installed,
    /// A design was written as a project.
    /// Where it is, and the fonts it could not be given.
    Made(Website, Vec<String>),
    /// The code of the project of this name is among the downloads.
    Taken(String),
    /// The sites behind this sign-in.
    Places(Website, Vec<(String, String)>),
    /// The site has none to draw, or it did not open.
    NoPage(Option<Fail>),
    /// The contents of a list, for these words, and whether there are more.
    Rows(String, String, Vec<Brief>, bool),
    Sheet(Box<Item>),
    /// A page for something that was drawn.
    Born(send::Born),
    AllBorn,
    /// These pages were thrown away with the change that made them. What the site opens on, when one was on screen.
    Thrown(Vec<String>, Option<Box<Came>>),
    /// The page an agent asked for, once the person let it be made: its item and its title.
    Wished(String, String),
    Failed(Doing, Fail),
}
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Doing {
    Entering,
    Installing,
    Opening,
    Sending,
    Publishing,
    /// What waits is thrown away, or what went online comes back.
    TakingBack,
    Creating,
    /// Writing a design as a project, then opening it.
    Making,
    /// Reading a list or a content.
    Contents,
    /// Bringing the code of a project that Kalka Cloud keeps.
    Taking,
}
struct Busy {
    what: Doing,
    net: Net,
    told: Receiver<Told>,
    /// The site goes on with this way to the network: only what is given up is stopped.
    done: bool,
}
impl Drop for Busy {
    fn drop(&mut self) {
        if self.done {
            return;
        }
        let net = self.net.clone();
        kalka_here::thread::spawn(move || net.stop());
    }
}

/// The site of a tab.
#[derive(Default)]
pub struct Open {
    step: Step,
    tool: Option<Tool>,
    typed: String,
    app: (String, Hidden),
    /// The site that shows the contents, when they are in a tool of their own.
    shown: String,
    /// The key of another project of GitHub can do for this one.
    lent: Option<String>,
    /// Where its code is on this computer.
    root: PathBuf,
    copied: bool,
    places: Vec<(String, String)>,
    problem: Option<String>,
    /// The page of the site that adds a plugin.
    plugin: String,
    /// Its libraries are missing.
    installs: bool,
    way: Website,
    site: Site,
    platform: Option<Shared>,
    list: String,
    search: String,
    briefs: Vec<Brief>,
    /// The page on screen; the home page without one.
    item: Option<String>,
    leaf: Leaf,
    stash: HashMap<Option<String>, Stash>,
    /// The page on its way.
    going: Option<Option<String>>,
    everywhere: HashSet<String>,
    /// The size of screen the pages are seen at.
    size: Size,
    /// The page is shown whole once it is laid out at its new size: how it was laid out before, and whether that changed since.
    refit: Option<(u64, bool)>,
    kin: Option<Kin>,
    bound: Option<data::Bound>,
    binds: bool,
    pictures: Option<data::Pictures>,
    opens: opens::Way,
    color: Option<(usize, Tint)>,
    /// All the colours of the site are shown, not the first alone.
    colors: bool,
    review: bool,
    split: f32,
    /// The page as it was, for the comparison.
    old: Option<Canvas>,
    live: bool,
    waiting: Vec<Change>,
    published: Vec<Change>,
    busy: Option<Busy>,
    /// The page on screen, run out of sight for what its scripts put in it.
    plays: Option<Busy>,
    /// The window where the page moves as it does for its visitors.
    window: Option<(kalka_live::Run, Receiver<kalka_live::Event>)>,
    /// The looks of a page whose colours changed, on their way.
    looks: Option<Coming>,
    /// Another thread had the site when the plan was asked.
    late: bool,
    contents: contents::Contents,
    /// What the pages opened from the contents are called.
    titles: HashMap<String, String>,
    /// The design that becomes a project here.
    make: Option<make::Make>,
    /// The project one is about to delete.
    sure: Option<String>,
    /// The new page an agent asks for.
    wish: Option<agents::Wish>,
    /// Since when an agent waits for the site to be free.
    held: Option<kalka_here::Instant>,
    pieces: pieces::State,
    /// The way back from what was sent last.
    way_back: Option<Crossing>,
    /// Says which site this is, whatever page of it is open.
    me: Arc<()>,
}
struct Coming {
    item: Option<String>,
    size: Size,
    rev: u64,
    told: Receiver<Looks>,
}
type Looks = HashMap<Id, Vec<(&'static str, Arc<str>)>>;
/// The elements that share their look with the one selected.
struct Kin {
    of: Id,
    kind: String,
    all: Vec<Id>,
}

impl Open {
    pub fn is_ready(&self) -> bool {
        self.step == Step::Ready
    }
    /// Its page is on screen as it is, not beside what it was.
    pub(crate) fn shows_page(&self) -> bool {
        self.is_ready() && !self.review
    }
    pub fn name(&self) -> String {
        match self.way.name.trim() {
            "" => t("A site").into(),
            n => n.into(),
        }
    }
    fn of(&self, item: &Option<String>) -> Option<&Leaf> {
        if *item == self.item { Some(&self.leaf) } else { self.stash.get(item).map(|s| &s.of) }
    }
    fn leaves(&self) -> impl Iterator<Item = &Leaf> {
        self.stash.values().map(|s| &s.of).chain([&self.leaf])
    }
    /// What was changed on the pages that are not on screen.
    fn changed(&self) -> Vec<(Option<String>, Vec<Edit>)> {
        let mut all: Vec<_> = self.stash.iter().filter(|s| !s.1.of.made.is_empty()).map(|(i, s)| (i.clone(), s.of.made.iter().map(|m| m.edit.clone()).collect())).collect();
        all.sort_by(|a: &(Option<String>, Vec<Edit>), b| a.0.cmp(&b.0));
        all
    }
    /// How many changes are not sent, on all the pages.
    pub fn count(&self) -> usize {
        changes::all_edits(self.leaves().flat_map(|l| &l.made)).len()
    }
    /// Those the site takes, each once.
    fn good(&self) -> Vec<(&Made, &Write)> {
        let all: Vec<(&Made, &Planned)> = self.leaves().flat_map(|l| l.made.iter().zip(&l.plans)).collect();
        let kept = changes::all_edits(all.iter().map(|a| a.0));
        kept.into_iter().filter_map(|m| Some((m, all.iter().find(|a| std::ptr::eq(a.0, m))?.1.as_ref().ok()?))).collect()
    }
    /// These have no place for what waits beside what is online: it waits on this computer.
    fn waits_here(&self) -> bool {
        !matches!(self.site.tool.as_str(), "wordpress" | "folder" | "") && !self.is_code()
    }
    fn is(&self, tool: Tool) -> bool {
        self.way.tool == tool.word()
    }
    /// Its code is on this computer.
    fn is_code(&self) -> bool {
        Tool::of(&self.way.tool).is_some_and(Tool::is_code)
    }
    fn is_doing(&self, what: Doing) -> bool {
        self.busy.as_ref().is_some_and(|b| b.what == what)
    }
    /// Nothing may be sent or opened meanwhile.
    fn is_sending(&self) -> bool {
        [Doing::Sending, Doing::Publishing, Doing::TakingBack].into_iter().any(|d| self.is_doing(d))
    }
    /// How a style says each colour of the site, and what it is called there.
    fn colors(&self) -> Vec<(String, String)> {
        self.site.colors.iter().filter_map(|c| Some((variable(&c.used)?.to_string(), c.id.clone()))).collect()
    }
    /// Draws the page as it was, seen from the same place, while one compares.
    #[allow(clippy::too_many_arguments)]
    pub fn prepare(&mut self, files: &Arc<Files>, wake: &kalka_canvas::Wake, look: &kalka_canvas::Look, e: &Editor, scale: f32, gpu: &mut kalka_gfx::Gpu) -> bool {
        if !self.review {
            return false;
        }
        let size = sizes::at(&e.doc);
        if self.leaf.then.as_ref().is_none_or(|t| t.0 != size) {
            self.leaf.then = self.leaf.was.as_ref().map(|w| {
                let mut d = w.apart();
                sizes::show(&mut d, size);
                (size, d)
            })
        }
        let Some((_, was)) = &self.leaf.then else { return false };
        let Some(page) = was.pages().first().map(|p| p.body) else { return false };
        let c = self.old.get_or_insert_with(|| crate::stage::canvas(files.clone(), wake.clone()));
        c.set_look(was, look);
        c.prepare(was, page, &e.camera, e.view, scale, gpu)
    }
    /// What gives up what is open: its canvases are to be freed.
    pub fn canvases(&mut self) -> Option<Canvas> {
        self.old.take()
    }
}
/// `var(--ink, #000)` as `--ink`.
fn variable(used: &str) -> Option<&str> {
    let v = used.trim().strip_prefix("var(")?.split([',', ')']).next()?.trim();
    v.starts_with("--").then_some(v)
}

impl Kalka {
    /// What is open has pages, whether of a design or of a site: some tools only hold contents.
    pub(crate) fn has_pages(&self) -> bool {
        self.site().is_none_or(|o| has_pages(&o.site))
    }
    pub(crate) fn site(&self) -> Option<&Open> {
        if !crate::cloud::has_build() { None } else { self.tabs.get(self.tab)?.site.as_deref() }
    }
    pub(crate) fn site_mut(&mut self) -> Option<&mut Open> {
        if !crate::cloud::has_build() { None } else { self.tabs.get_mut(self.tab)?.site.as_deref_mut() }
    }
    /// A site is being chosen or opened: there is no page yet.
    pub(crate) fn at_door(&self) -> bool {
        !self.is_home() && (self.site().is_some_and(|o| !o.is_ready()) || self.peek.is_some())
    }
    /// Build is on screen, rather than a design.
    pub(crate) fn in_build(&self) -> bool {
        self.site().is_some() || self.peek.is_some()
    }
    /// What changed is being read over, in the place of the right panel.
    #[cfg(test)]
    pub(crate) fn reviews(&self) -> bool {
        self.site().is_some_and(|o| o.review)
    }
    fn keys(&self) -> Keys {
        let (browse, stuck, wake) = (self.browse.clone(), self.cloud.sites.stuck.clone(), self.waker());
        // A browser only opens a page right after a press, and some have stopped to believe it by then: the person is asked
        // to press again.
        let browse: crate::state::Browse = Arc::new(move |at: &str| {
            let opened = browse(at);
            if !opened && crate::cloud::in_cloud() && at.starts_with("http") {
                *tools::held(&stuck) = Some(at.into());
                wake()
            }
            opened || crate::cloud::in_cloud()
        });
        Keys { secrets: self.secrets.clone(), browse, last: Arc::new(crate::services::last_page()), room: self.own.disk.place().map(Into::into), wake: self.waker().into() }
    }
    /// Opens a site by what holds it. For the trials: a person goes through the door.
    pub fn open_site(&mut self, way: Website, platform: Box<dyn Platform>) {
        new_tab(self);
        if let Some(o) = self.site_mut() {
            (o.way, o.step) = (way.clone(), Step::Opening)
        }
        begin(self, Doing::Entering, move |_, tell| enter(way, platform, tell))
    }
    /// The changes of the site on screen, in words, and whether the site takes each.
    pub fn site_changes(&self) -> Vec<(String, bool)> {
        self.site().map(|o| o.leaf.made.iter().zip(&o.leaf.plans).map(|(m, p)| (view::title_of(o, m), p.is_ok())).collect()).unwrap_or_default()
    }
}

fn new_tab(k: &mut Kalka) {
    // Another one that was only being chosen is enough.
    let chooses = k.here().find(|i| k.tabs[*i].site.as_ref().is_some_and(|o| o.step == Step::Choose));
    if let Some(i) = chooses {
        return k.show_tab(i);
    }
    let mut tab = Tab::new(kalka_files::blank(), None);
    tab.site = Some(Box::new(Open { split: 0.5, ..Open::default() }));
    let panel = k.panel;
    k.add(tab);
    // The pages are there, whatever was open before.
    k.panel = panel.filter(|p| *p == Panel::Agent).or(Some(Panel::Layers));
    k.bare = false
}

/// Does this on a thread, which may say several things before it ends.
fn start(wake: kalka_canvas::Wake, what: Doing, f: impl FnOnce(&Net, &dyn Fn(Told)) -> Result<(), Fail> + Send + 'static) -> Busy {
    let net = Net::new();
    let mine = net.clone();
    let (tell, told): (Sender<Told>, _) = channel();
    kalka_here::thread::spawn(move || {
        let say = |x| {
            let _ = tell.send(x);
            wake()
        };
        if let Err(e) = f(&mine, &say) {
            say(Told::Failed(what, e))
        }
        drop(tell);
        wake()
    });
    Busy { what, net, told, done: false }
}
fn begin(k: &mut Kalka, what: Doing, f: impl FnOnce(&Net, &dyn Fn(Told)) -> Result<(), Fail> + Send + 'static) {
    let wake = k.waker();
    *tools::held(&k.cloud.sites.stuck) = None;
    let Some(o) = k.site_mut() else { return };
    o.problem = None;
    o.busy = Some(start(wake, what, f))
}

/// What a site is, then its pages, then the first of them.
fn enter(way: Website, platform: Box<dyn Platform>, tell: &dyn Fn(Told)) -> Result<(), Fail> {
    let p: Shared = Arc::new(Mutex::new(platform));
    let site = tools::lock(&p).site()?;
    let (list, drawn) = (first_list(&site).unwrap_or_default(), has_pages(&site));
    let kinds = kinds_of(&site).next().is_some();
    let beside = is_beside(&site);
    tell(Told::Entered(way, p.clone(), Box::new(site)));
    if drawn {
        briefs(&p, &list, "", tell)?
    }
    match drawn.then(|| tools::page(&p, None)) {
        Some(Ok(page)) => tell(Told::Page(None, Box::new(page))),
        // It is the site that shows the contents which asks for a password, not the tool that holds them.
        Some(Err(Fail::Over)) if beside => tell(Told::NoPage(Some(Fail::Trouble(Trouble::Refused("password".into(), String::new()))))),
        Some(Err(e)) if !kinds || matches!(e, Fail::Over | Fail::Install) => return Err(e),
        // Its contents are there all the same.
        none => tell(Told::NoPage(none.and_then(Result::err))),
    }
    tell(Told::Waiting(tools::lock(&p).changes(false)?));
    Ok(())
}
/// Whether the tool has pages one can draw: some only hold contents.
fn has_pages(s: &Site) -> bool {
    match Tool::of(&s.tool) {
        Some(Tool::Wix | Tool::Squarespace) => false,
        // They are those of the site that shows the contents, when one knows it.
        _ => !is_beside(s) || !s.address.is_empty(),
    }
}
/// Its contents are in a tool of their own, beside the site.
fn is_beside(s: &Site) -> bool {
    matches!(Tool::of(&s.tool), Some(Tool::Contentful | Tool::Storyblok | Tool::Sanity))
}
/// The lists of what pages are made of.
const MADE: [&str; 6] = ["theme", "wp_template", "wp_template_part", "wp_block", "wp_navigation", "elementor_library"];
/// The lists that are contents, not pages nor what they are made of.
fn kinds_of(s: &Site) -> impl Iterator<Item = &List> {
    let first = first_list(s).filter(|_| has_pages(s));
    s.lists.iter().filter(move |l| Some(&l.id) != first.as_ref() && !MADE.contains(&l.id.as_str()))
}
/// The list of the pages, whatever the tool calls it. An administrator of a WordPress may have hidden it from Kalka: its
/// first page is still drawn, and no other list takes the place of the pages.
fn first_list(s: &Site) -> Option<String> {
    // These have contents only: what is a page there is among them.
    if is_beside(s) {
        return None;
    }
    let l = s.lists.iter().find(|l| matches!(l.id.as_str(), "page" | "pages")).or(s.lists.first().filter(|_| s.tool != Tool::WordPress.word()))?;
    Some(l.id.clone())
}
/// How many of a list are read at once: past them one looks by name.
const MOST: usize = 200;
fn gather(p: &Shared, list: &str, search: &str) -> Result<(Vec<Brief>, bool), Fail> {
    let mut all = vec![];
    for page in 1.. {
        let b = tools::lock(p).list(list, search, page)?;
        let none = b.items.is_empty();
        all.extend(b.items);
        if none || page >= b.pages {
            break;
        }
        if all.len() >= MOST {
            return Ok((all, true));
        }
    }
    Ok((all, false))
}
fn briefs(p: &Shared, list: &str, search: &str, tell: &dyn Fn(Told)) -> Result<(), Fail> {
    // The site shows none.
    let all = if list.is_empty() { vec![] } else { gather(p, list, search)?.0 };
    tell(Told::Briefs(list.into(), search.into(), all));
    Ok(())
}

/// Escape leaves the review, once what is open over it is closed.
pub fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    if key != Key::Esc || mods != Mods::NONE || k.pop.is_some() {
        return false;
    }
    let c = |m| Msg::Contents(m);
    let m = match k.site() {
        Some(o) if o.review => Msg::Review(false),
        Some(o) if k.sees_contents() && o.contents.item.is_some() => c(contents::Msg::Item(None)),
        Some(o) if k.sees_contents() && o.leaf.was.is_some() => c(contents::Msg::Leave),
        _ => return false,
    };
    update(k, m);
    true
}
/// What Build does in a page of a browser: it shows where it begins, and what it takes to use it.
pub fn peek(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Switch(true) => {
            k.settings.close();
            k.leave_home();
            k.peek = Some(None)
        }
        Msg::Switch(false) => k.peek = None,
        Msg::Pick(tool) => k.peek = Some(Some(tool)),
        Msg::Stop => k.peek = None,
        _ => {}
    }
    k.pop = None
}
pub fn update(k: &mut Kalka, m: Msg) {
    if !crate::cloud::has_build() {
        return;
    }
    match m {
        Msg::Switch(site) => return switch_to(k, site),
        Msg::New => return new_tab(k),
        Msg::Sends(m) => return send::update(k, m),
        Msg::Makes(m) => return make::update(k, m),
        _ => {}
    }
    let prefs = &k.own.prefs;
    let known = |id: &str| prefs.websites.iter().find(|w| w.id == id).cloned();
    if let Msg::Known(id) = &m {
        if let Some(w) = known(id) {
            open(k, w)
        }
        return;
    }
    let Some(o) = k.site_mut() else { return };
    match m {
        Msg::Switch(_) | Msg::New | Msg::Known(_) | Msg::Sends(_) | Msg::Makes(_) | Msg::Pieces(_) => {}
        Msg::Pick(tool) => {
            (o.tool, o.problem) = (Some(tool), None);
            o.typed.clear();
            match tool {
                Tool::WordPress => o.step = Step::Address,
                Tool::Webflow => {
                    o.step = Step::Places;
                    o.places.clear();
                    let (way, keys) = (tools::webflow_way(fresh()), k.keys());
                    begin(k, Doing::Entering, move |net, tell| {
                        tools::enter(net, &keys, &way)?;
                        let all = tools::webflow_sites(net, &keys, &way)?;
                        tell(Told::Places(way, all));
                        Ok(())
                    })
                }
                Tool::Folder => k.ask_site_folder(),
                _ => {
                    (o.step, o.app, o.copied) = (Step::Keys, Default::default(), false);
                    o.shown.clear();
                    if tool == Tool::Github {
                        let one = k.own.prefs.websites.iter().find(|w| w.tool == tool.word()).map(|w| w.link().key_name());
                        if let Some(o) = k.site_mut() {
                            o.lent = one
                        }
                    }
                }
            }
        }
        Msg::Sure(id) => (o.sure, o.problem) = (Some(id), None),
        Msg::Code(id) => {
            let Some(way) = k.own.prefs.websites.iter().find(|w| w.id == id).cloned() else { return };
            begin(k, Doing::Taking, move |net, tell| {
                tools::take_out(net, &way)?;
                tell(Told::Taken(way.name));
                Ok(())
            })
        }
        Msg::Forget(id) => {
            let gone = known_link(k, &id);
            let was = k.own.prefs.websites.iter().find(|w| w.id == id).cloned().filter(|_| !k.tabs.iter().any(|t| t.site.as_ref().is_some_and(|o| o.way.id == id)));
            k.own.prefs.set(|p| p.websites.retain(|w| w.id != id));
            k.pop = None;
            if let Some(w) = was {
                let all: Option<PathBuf> = k.own.disk.place().map(Into::into);
                kalka_here::thread::spawn(move || tools::clear(all.as_deref(), &w));
            }
            // Its key goes with it.
            forget(k, gone)
        }
        Msg::Address(s) => (o.typed, o.problem) = (s, None),
        Msg::AppId(s) => (o.app.0, o.problem) = (s, None),
        Msg::AppSecret(s) => (o.app.1, o.problem) = (s, None),
        // The copy itself is made where the clipboard is.
        Msg::Rights => o.copied = true,
        Msg::Part(s) => (o.app.0, o.problem) = (s, None),
        Msg::Shown(s) => (o.shown, o.problem) = (s, None),
        Msg::KeysAt => {
            let at = o.tool.map_or("", Tool::keys_at);
            (k.browse)(at);
        }
        Msg::Place(i) => {
            let Some((id, name)) = o.places.get(i).cloned().filter(|_| o.busy.is_none()) else { return };
            let mut way = Website { place: id, name, ..o.way.clone() };
            let mut from = None;
            // Each site of a project has a room of its own: one that is known keeps its own.
            if o.is_code() {
                let all = &k.own.prefs.websites;
                let was = way.link().key_name();
                match all.iter().find(|w| w.door == way.door && w.place == way.place) {
                    Some(w) => way.id.clone_from(&w.id),
                    None if all.iter().any(|w| w.id == way.id) => way.id = fresh(),
                    None => {}
                }
                from = Some(was).filter(|w| way.tool == Tool::Github.word() && *w != way.link().key_name());
            }
            open_with(k, way, from)
        }
        Msg::Go if o.typed.trim().is_empty() || o.busy.is_some() => {}
        Msg::Go => {
            let typed = o.typed.clone();
            if o.step == Step::Keys {
                let tool = o.tool.unwrap_or(Tool::Shopify);
                if tool != Tool::Shopify {
                    return meet(k, tool);
                }
                if o.app.1.0.trim().is_empty() {
                    return;
                }
                // The same shop with other keys stays the same.
                let id = if o.way.tool == Tool::Shopify.word() && tools::bare(&o.way.door) == tools::bare(typed.trim()) { o.way.id.clone() } else { fresh() };
                let (app, secret) = (o.app.0.clone(), o.app.1.clone());
                let keys = k.keys();
                return begin(k, Doing::Entering, move |net, tell| {
                    let (way, p) = tools::meet_shop(net, &keys, &typed, (&app, &secret.0), id)?;
                    enter(way, p, tell)
                });
            }
            let (keys, id) = (k.keys(), fresh());
            begin(k, Doing::Entering, move |net, tell| {
                let (way, p) = tools::meet(net, &keys, &typed, id)?;
                enter(way, p, tell)
            })
        }
        Msg::SignIn => {
            let at = tools::held(&k.cloud.sites.stuck).take();
            if let Some(at) = at && !(k.browse)(&at) {
                *tools::held(&k.cloud.sites.stuck) = Some(at)
            }
        }
        Msg::Trust => {
            let way = o.way.clone();
            open(k, way)
        }
        Msg::Install => {
            let (way, keys) = (o.way.clone(), k.keys());
            begin(k, Doing::Installing, move |net, tell| {
                tools::install(net, &keys, &way)?;
                tell(Told::Installed);
                Ok(())
            })
        }
        Msg::Plugin => {
            let (page, browse) = (o.plugin.clone(), k.browse.clone());
            browse(&page);
        }
        Msg::Download => {
            let browse = k.browse.clone();
            browse(kalka_sites::wordpress::PLUGIN);
        }
        Msg::Back | Msg::Stop => {
            *tools::held(&k.cloud.sites.stuck) = None;
            let Some(o) = k.site_mut() else { return };
            let unused = (o.step == Step::Places).then(|| o.way.clone());
            (o.busy, o.problem, o.installs, o.going) = (None, None, false, None);
            o.step = match (&m, o.step) {
                (_, Step::Ready) => Step::Ready,
                (_, Step::Plugin) => Step::Address,
                (Msg::Stop, s @ (Step::Address | Step::Keys)) => s,
                _ => Step::Choose,
            };
            if o.step != Step::Keys {
                o.app = Default::default()
            }
            // An agent that waits for an answer has it: no.
            o.make = None;
            if let Some(w) = unused.filter(|w| !k.own.prefs.websites.iter().any(|x| x.id == w.id)) {
                let all: Option<PathBuf> = k.own.disk.place().map(Into::into);
                forget(k, [w.link().key_name()]);
                kalka_here::thread::spawn(move || tools::clear(all.as_deref(), &w));
            }
        }
        Msg::Again => match o.step {
            Step::Plugin | Step::Address | Step::Keys => update(k, Msg::Go),
            Step::Places => update(k, Msg::Pick(Tool::Webflow)),
            Step::Ready => {
                o.problem = None;
                let item = o.item.clone();
                if o.leaf.was.is_none() { read(k, item) } else { o.problem = None }
            }
            _ => {
                let way = o.way.clone();
                open(k, way)
            }
        },
        Msg::Page(item) => {
            contents::update(k, contents::Msg::Leave);
            go(k, item)
        }
        Msg::Contents(m) => contents::update(k, m),
        Msg::Search(s) => {
            let l = o.list.clone();
            o.search.clone_from(&s);
            look(k, l, s)
        }
        Msg::Everywhere(on) => {
            let Some(kind) = o.kin.as_ref().map(|k| k.kind.clone()) else { return };
            if on { o.everywhere.insert(kind) } else { o.everywhere.remove(&kind) };
            o.leaf.seen = None;
            if on {
                mirror(k)
            }
        }
        Msg::Binds(on) => o.binds = on,
        Msg::Bind(f) => data::bind(k, f),
        Msg::Source => data::source(k),
        Msg::Same => {
            let (size, e) = (o.size, &mut k.now_mut().edit);
            e.stop();
            let all = e.picked().to_vec();
            e.doc.without_last(|d| {
                d.begin("Same as on a computer");
                all.iter().for_each(|i| sizes::put(d, *i, size, &vec![]))
            })
        }
        Msg::Size(s) => see_at(k, sizes::size(s)),
        Msg::Colors(all) => (o.colors, o.color) = (all, None),
        Msg::Color(i) => o.color = i.filter(|i| o.color.is_none_or(|c| c.0 != *i)).map(|i| (i, Tint::default())),
        Msg::Slide(what, at, last) => {
            let Some((i, now)) = o.color.and_then(|c| Some((c.0, k.site_color(c.0)?))) else { return };
            let Some((_, tint)) = k.site_mut().and_then(|o| o.color.as_mut()) else { return };
            let c = tint.slide(now, what, at);
            paint(k, i, c, last)
        }
        Msg::Hex(s) => {
            let c = Rgba::parse(s.trim()).or_else(|| Rgba::parse(&format!("#{}", s.trim())));
            if let (Some((i, _)), Some(c)) = (o.color, c) {
                paint(k, i, c.opaque(), true)
            }
        }
        Msg::Review(on) => {
            if on && k.pop.is_some() {
                k.pop = None
            }
            let Some(o) = k.site_mut() else { return };
            (o.review, o.split, o.color) = (on, 0.5, None);
            let old = if on { None } else { o.old.take() };
            k.stage.gone.extend(old);
            k.now_mut().edit.stop();
            if on {
                k.now_mut().edit.unpick()
            }
        }
        Msg::See(i) => {
            let Some(m) = o.leaf.made.get(i) else { return };
            let id = m.layers.first().copied();
            // Each is looked at where it shows.
            if let What::Style { size, .. } = m.edit.what
                && (size != Size::All || o.leaf.used.contains(&o.size))
            {
                see_at(k, size)
            }
            if let Some(id) = id {
                let t = k.now_mut();
                if t.edit.doc.is_layer(id) && t.edit.doc.page_of(id).is_some() {
                    t.edit.pick([id]);
                    t.look = true
                }
            }
        }
        Msg::TakeBack(all) => {
            let made: Vec<Made> = all.iter().filter_map(|i| o.leaf.made.get(*i).cloned()).collect();
            let e = &mut k.now_mut().edit;
            e.stop();
            made.iter().for_each(|m| changes::take_back(&mut e.doc, m))
        }
        Msg::Split(x) => o.split = x.clamp(0.0, 1.0),
        Msg::Live(on) => o.live = on,
        Msg::Send => send(k),
        Msg::Publish | Msg::Discard | Msg::Undo => settle(k, m),
        Msg::Wish(yes) => agents::grant(k, yes),
    }
}
/// A sign-in that opens nothing any more leaves the system's store.
fn forget(k: &Kalka, names: impl IntoIterator<Item = String>) {
    for name in names {
        let secrets = k.secrets.clone();
        kalka_here::thread::spawn(move || secrets.write(&name, None));
    }
}
/// A tool that is opened with a key of the person.
fn meet(k: &mut Kalka, tool: Tool) {
    let Some(o) = k.site_mut() else { return };
    let typed = tools::Typed { at: &o.typed, part: &o.app.0, shown: &o.shown };
    let Some(mut way) = tools::way_of(tool, &typed) else {
        o.problem = Some(crate::words::say("Kalka does not recognize this address. Copy the one your browser shows on the page of your site at {0}.", &[&tool.name()]));
        return;
    };
    let (key, lent) = (o.app.1.clone(), o.lent.clone().filter(|_| tool == Tool::Github));
    if key.0.trim().is_empty() && lent.is_none() {
        return;
    }
    // The same site with another key stays the same: what waits for it is not lost.
    let one = |w: &&Website| w.door.eq_ignore_ascii_case(&way.door) && w.place == way.place && w.tool == way.tool;
    way.id = k.own.prefs.websites.iter().find(one).map_or_else(fresh, |w| w.id.clone());
    if let Some(i) = k.tabs.iter().position(|t| t.site.as_ref().is_some_and(|o| o.is_ready() && o.way.id == way.id)) {
        let was = k.tab;
        k.show_tab(i);
        return k.drop_tab(was);
    }
    let keys = k.keys();
    if let Some(o) = k.site_mut() {
        o.installs = false
    }
    begin(k, Doing::Entering, move |net, tell| {
        let key = match lent.filter(|_| key.0.trim().is_empty()) {
            Some(name) => tools::kept(&keys, &name, tool)?,
            None => key.0.clone(),
        };
        let way = tools::meet_key(net, &keys, way, &key)?;
        go_in(net, &keys, way, tell)
    })
}
/// Opens a site whose key is kept, unless one has to choose among several first.
fn go_in(net: &Net, keys: &Keys, way: Website, tell: &dyn Fn(Told)) -> Result<(), Fail> {
    if let Some(all) = tools::several(net, keys, &way) {
        tell(Told::Places(way, all));
        return Ok(());
    }
    let p = match tools::open(net, keys, &way) {
        // The session ended: the person signs in again, in their browser.
        Err(Fail::Over) if Tool::of(&way.tool).is_some_and(Tool::signs_in) => {
            tools::enter(net, keys, &way)?;
            tools::open(net, keys, &way)?
        }
        p => p?,
    };
    if !kalka_here::BROWSER && Tool::of(&way.tool).is_some_and(Tool::is_code) {
        tell(Told::Root(tools::folder_of(keys.room.as_deref(), &way)))
    }
    match enter(way.clone(), p, tell) {
        // The folder is ours: nobody else would bring them.
        Err(Fail::Install) if way.tool == Tool::Github.word() => {
            tell(Told::Installing);
            tools::install(net, keys, &way)?;
            enter(way.clone(), tools::open(net, keys, &way)?, tell)
        }
        r => r,
    }
}
fn known_link(k: &Kalka, id: &str) -> Option<String> {
    k.own.prefs.websites.iter().find(|w| w.id == id && w.tool != Tool::Folder.word()).map(|w| w.link().key_name())
}
/// A name nobody else has, for what is kept of a site.
fn fresh() -> String {
    let now = kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_micros());
    format!("{now:x}")
}

/// From one side to the other, to the last tab that was open there.
fn switch_to(k: &mut Kalka, site: bool) {
    if k.site().is_some() == site {
        return;
    }
    let was = k.tab;
    let to = k.here().filter(|i| k.tabs[*i].site.is_some() == site).max_by_key(|i| k.tabs[*i].shown);
    match to {
        Some(i) => k.show_tab(i),
        None if site => new_tab(k),
        None => k.add(Tab::new(kalka_files::blank(), None)),
    }
    // One where nothing was opened yet has nothing to keep.
    if !site && k.tabs.get(was).and_then(|t| t.site.as_ref()).is_some_and(|o| matches!(o.step, Step::Choose | Step::Address | Step::Keys | Step::Places | Step::Trust) && o.busy.is_none()) {
        k.drop_tab(was)
    }
}

impl Kalka {
    /// A folder that is no document of ours but the code of a site, opened as if it were: it has its place in Build.
    pub(crate) fn open_site_folder(&mut self, at: &std::path::Path) {
        new_tab(self);
        self.site_folder(at)
    }
    /// The person chose the folder of a site.
    pub(crate) fn site_folder(&mut self, at: &std::path::Path) {
        let name = at.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let door = at.to_string_lossy().into_owned();
        // It was let in once: it is not asked again.
        let known: Vec<Website> = self.own.prefs.websites.iter().filter(|w| w.door == door).cloned().collect();
        if let Some(w) = known.first() {
            // It holds several sites: this one or another.
            let place = if w.place.is_empty() { String::new() } else { w.place.clone() };
            let all = !place.is_empty() && !self.tabs.iter().any(|t| t.site.as_ref().is_some_and(|o| o.is_ready() && o.way.id == w.id));
            return open(self, Website { place: if all { String::new() } else { place }, ..w.clone() });
        }
        if let Some(o) = self.site_mut().filter(|o| !o.is_ready()) {
            o.way = Website { id: fresh(), tool: Tool::Folder.word().into(), name, address: String::new(), door, place: String::new() };
            (o.step, o.problem) = (Step::Trust, None)
        }
    }
    fn site_color(&self, i: usize) -> Option<Rgba> {
        let o = self.site()?;
        let c = o.site.colors.get(i)?;
        let e = &self.now().edit;
        let mine = variable(&c.used).and_then(|n| Some(e.doc.style(board(&e.doc)?, n))).filter(|v| !v.is_empty());
        Rgba::parse(mine.unwrap_or(&c.value))
    }
}
/// The colours of a site, those that are the same together, the ones the page on screen uses most first. A variable that
/// was changed leaves the others, and stands beside them.
fn palette(o: &Open, now: impl Fn(usize) -> Option<Rgba>) -> Vec<(Rgba, Vec<usize>)> {
    let mut all: Vec<(u32, Rgba, Vec<usize>)> = vec![];
    for (i, token) in o.site.colors.iter().enumerate() {
        let Some(c) = now(i) else { continue };
        let was = Rgba::parse(&token.value).unwrap_or(c).bits();
        match all.iter_mut().find(|g| g.0 == was && g.1.bits() == c.bits()) {
            Some(g) => g.2.push(i),
            None => all.push((was, c, vec![i])),
        }
    }
    let often = |was: u32| o.leaf.tones.get(&was).copied().unwrap_or(0);
    let first: HashMap<u32, usize> = all.iter().rev().map(|g| (g.0, g.2[0])).collect();
    all.sort_by_key(|g| (std::cmp::Reverse(often(g.0)), first[&g.0]));
    // After those one sees at first, the greys stand together from light to dark, then the others by their hue.
    let place = |c: Rgba| {
        let [l, a, b] = c.lab();
        let grey = a.hypot(b) < 0.03;
        (!grey, if grey { 0 } else { (b.atan2(a).to_degrees() / 20.0).round() as i32 }, (-l * 1000.0) as i32)
    };
    if let Some(rest) = all.get_mut(FIRST - 1..).filter(|r| r.len() > 1) {
        rest.sort_by_key(|g| (place(Rgba::parse(&o.site.colors[g.2[0]].value).unwrap_or(g.1)), first[&g.0]))
    }
    all.into_iter().map(|g| (g.1, g.2)).collect()
}
/// How many colours one sees before asking for all: two rows.
const FIRST: usize = 10;
fn board(d: &Doc) -> Option<Id> {
    d.layers(d.pages().first()?.body).next()
}
/// Tries another value for a colour of the site, on the whole page.
fn paint(k: &mut Kalka, i: usize, c: Rgba, last: bool) {
    let Some(name) = k.site().and_then(|o| variable(&o.site.colors.get(i)?.used).map(String::from)) else { return };
    let d = &mut k.now_mut().edit.doc;
    let Some(b) = board(d) else { return };
    if !d.is_editing() {
        d.begin("Change a color")
    }
    // The page says it again on its own body, which is in the artboard.
    let inner = d.layers(b).next().filter(|_| d.layers(b).count() == 1);
    for id in [Some(b), inner].into_iter().flatten() {
        d.set_style(id, &name, &c.css())
    }
    if last {
        d.commit()
    }
}

fn open(k: &mut Kalka, way: Website) {
    open_with(k, way, None)
}
/// `from`: what the key of this site is kept under for now.
fn open_with(k: &mut Kalka, way: Website, from: Option<String>) {
    // It may be open in another tab.
    if let Some(i) = k.tabs.iter().position(|t| t.site.as_ref().is_some_and(|o| o.is_ready() && o.way.id == way.id)) {
        let was = k.tab;
        k.show_tab(i);
        if k.tabs[was].site.as_ref().is_some_and(|o| !o.is_ready()) {
            k.drop_tab(was)
        }
        return;
    }
    let keys = k.keys();
    let Some(o) = k.site_mut() else { return };
    (o.way, o.step, o.installs) = (way.clone(), Step::Opening, false);
    begin(k, Doing::Entering, move |net, tell| {
        if let Some(from) = from {
            tools::hand(&keys, &from, &way)?
        }
        go_in(net, &keys, way, tell)
    })
}
fn look(k: &mut Kalka, list: String, search: String) {
    let Some(p) = k.site_mut().filter(|o| !o.is_sending() && o.going.is_none()).and_then(|o| o.platform.clone()) else { return };
    begin(k, Doing::Opening, move |_, tell| briefs(&p, &list, &search, tell))
}

// ---- sizes

/// The page as on another screen.
fn see_at(k: &mut Kalka, to: Size) {
    let t = k.now_mut();
    if sizes::at(&t.edit.doc) == to {
        return;
    }
    t.edit.stop();
    sizes::show(&mut t.edit.doc, to);
    refit(t);
    if let Some(o) = k.site_mut() {
        (o.size, o.leaf.seen) = (to, None)
    }
}
pub fn refit(t: &mut Tab) {
    let laid = t.canvas.as_ref().map(|c| (c.laid(), false));
    if let Some(o) = t.site.as_deref_mut() {
        o.refit = laid
    }
}
#[derive(PartialEq, Eq, Debug)]
pub enum Stepped {
    Here,
    /// The page is now at another size.
    Size,
    /// The step is that of a component: the site has to follow, with [`cross`].
    Component,
}
/// Undoes or does again. Going from one size to another is no change: it goes with the change beside it.
pub fn step_back(e: &mut Editor, undo: bool) -> Stepped {
    let is = |l: Option<&str>| l == Some(sizes::STEP);
    let size = sizes::at(&e.doc);
    // With nothing but sizes left, there is nothing to undo.
    while e.typing().is_none() && is(if undo { e.doc.last_label() } else { e.doc.next_label() }) {
        if undo { e.undo() } else { e.redo() };
    }
    if e.typing().is_none() && (if undo { e.doc.last_label() } else { e.doc.next_label() }) == Some(PLACED) {
        return Stepped::Component;
    }
    let any = if undo { e.doc.steps() > 0 } else { e.doc.next_label().is_some() };
    if any || e.typing().is_some() {
        if undo { e.undo() } else { e.redo() };
    } else {
        sizes::show(&mut e.doc, size)
    }
    if sizes::at(&e.doc) == size { Stepped::Here } else { Stepped::Size }
}
/// Takes a component away that was put on the page, or puts it again: its code goes or comes, then the page is as it was
/// on that side, with its own steps.
pub fn cross(k: &mut Kalka, undo: bool) {
    if !crate::cloud::has_build() {
        return;
    }
    let Some(o) = k.site_mut().filter(|o| o.busy.is_none() && !o.review) else { return };
    let side = if undo { &o.leaf.before } else { &o.leaf.after };
    let (Some(side), Some(p)) = (side, o.platform.clone()) else { return };
    // The code of the other pages would no longer be the one they were changed in.
    if side.left != o.changed() {
        k.say_so(Tone::Hint, t("Another page was changed since. Undo that first.").into());
        return;
    }
    let side = if undo { o.leaf.before.as_mut() } else { o.leaf.after.as_mut() };
    let Some(mut way) = side.map(|s| std::mem::take(&mut s.way)) else { return };
    begin(k, Doing::Sending, move |_, tell| {
        let done = tools::lock(&p).cross(&mut way);
        tell(Told::Crossed(undo, match done {
            Ok(_) => Ok(way),
            Err(e) => Err((way, e)),
        }));
        tell(Told::Waiting(tools::lock(&p).changes(false)?));
        Ok(())
    })
}
fn crossed(k: &mut Kalka, i: usize, undo: bool, done: Result<Crossing, (Crossing, Trouble)>) {
    let tab = &mut k.tabs[i];
    let Some(mut o) = tab.site.take() else { return };
    let from = if undo { &mut o.leaf.before } else { &mut o.leaf.after };
    let (mut side, way) = match (from.take(), done) {
        (Some(s), Ok(way)) => (s, way),
        (mut s, Err((way, e))) => {
            if let Some(s) = &mut s {
                s.way = way
            }
            *from = s;
            tab.site = Some(o);
            return k.say_so(Tone::Wrong, tools::why(e));
        }
        (None, _) => return tab.site = Some(o),
    };
    tab.edit.stop();
    // It goes on being seen from the same place.
    if sizes::at(&side.page.edit.doc) == sizes::at(&tab.edit.doc) {
        side.page.placed = tab.placed;
        (side.page.edit.camera, side.page.edit.view) = (tab.edit.camera, tab.edit.view)
    }
    // The page before the component has its step too: the last one there, or the next.
    if undo { side.page.edit.doc.undo() } else { tab.edit.doc.redo() };
    o.size = sizes::at(&side.page.edit.doc);
    let others = std::mem::replace(&mut o.stash, side.others);
    let everywhere = std::mem::replace(&mut o.everywhere, side.everywhere);
    let item = o.item.clone();
    let page = show(k, i, o, item, side.page);
    let Some(o) = k.tabs[i].site.as_deref_mut() else { return };
    let other = Some(Box::new(Side { page, others, everywhere, left: o.changed(), way }));
    if undo { o.leaf.after = other } else { o.leaf.before = other }
}

// ---- pages

/// Another page of the site: what was changed on this one stays with it.
fn go(k: &mut Kalka, item: Option<String>) {
    let Some(o) = k.site_mut().filter(|o| o.item != item && !o.is_sending() && o.going.as_ref() != Some(&item)) else { return };
    if o.stash.contains_key(&item) {
        (o.going, o.busy) = (None, None);
        return turn(k, item, None);
    }
    read(k, item)
}
fn read(k: &mut Kalka, item: Option<String>) {
    let Some(o) = k.site_mut() else { return };
    let Some(p) = o.platform.clone() else { return };
    o.going = Some(item.clone());
    begin(k, Doing::Opening, move |_, tell| {
        tell(Told::Page(item.clone(), Box::new(tools::page(&p, item.as_deref())?)));
        Ok(())
    })
}
/// Whether the page on screen can be seen moving: one a project of this computer serves, with all its scripts.
pub fn can_visit(k: &Kalka) -> bool {
    // A browser has no window for a page that is on a machine: it would need the session.
    !kalka_here::BROWSER && k.site().is_some_and(|o| o.is_ready() && !o.contents.on && !o.review && (o.is(Tool::Folder) || o.is(Tool::Github)) && !o.leaf.page.read.is_empty())
}
/// Opens the page in a window of its own, as its visitors have it, at the size one looks at. What was not sent yet is
/// not there.
pub fn visit(k: &mut Kalka) {
    if !can_visit(k) {
        return;
    }
    let (wake, name) = (k.waker(), k.now().name());
    let wide = k.site().and_then(|o| sizes::width(&k.now().edit.doc, o.size)).map(|w| w as u32);
    let Some(o) = k.site_mut() else { return };
    let (width, height) = match o.size {
        Size::All => (1440, 900),
        Size::Tablet => (wide.unwrap_or(768), 1024),
        Size::Phone => (wide.unwrap_or(390), 844),
    };
    let ask = kalka_live::Ask { address: o.leaf.page.read.clone(), width, height, typed: true, calm: false };
    let (tell, told) = channel();
    let on = move |e| {
        let _ = tell.send(e);
        wake()
    };
    // The one that was open goes away first.
    o.window = None;
    o.window = kalka_live::program().and_then(|p| kalka_live::visit(&p, &name, &ask, on).ok()).map(|run| (run, told));
    if o.window.is_none() {
        k.say_so(Tone::Wrong, t("The preview could not be opened.").into())
    }
}
/// Runs the scripts of a page that is on screen, and shows what they put in it once they are done: nobody waits for them.
fn play(k: &mut Kalka, i: usize, item: Option<String>, page: Page) {
    let wake = k.waker();
    let Some(o) = k.tabs.get_mut(i).and_then(|t| t.site.as_deref_mut()) else { return };
    let Some(p) = o.platform.clone() else { return };
    o.plays = Some(start(wake, Doing::Opening, move |_, tell| {
        if let Some(came) = tools::play(&p, item.as_deref(), &page) {
            tell(Told::Played(item, Box::new(came)))
        }
        Ok(())
    }))
}
/// Puts a page on screen: the one that came, or the one that was put aside.
fn turn(k: &mut Kalka, item: Option<String>, came: Option<Came>) {
    let at = k.tab;
    turn_in(k, at, item, came);
}
/// Gives the page that was there when it is the same one, read again.
fn turn_in(k: &mut Kalka, at: usize, item: Option<String>, came: Option<Came>) -> Option<Stash> {
    let tab = k.tabs.get_mut(at)?;
    let mut o = tab.site.take()?;
    tab.edit.stop();
    let same = o.item == item;
    let next = match came {
        Some(Came { page, mut doc, files, tones }) => {
            kalka_jsx::watch(&mut doc);
            if let Some(board) = doc.pages().first().and_then(|p| doc.layers(p.body).next()) {
                let brief = o.briefs.iter().find(|b| Some(&b.id) == item.as_ref()).map(|b| b.title.trim()).filter(|t| !t.is_empty());
                let name = brief.map_or_else(|| o.name(), str::to_string);
                doc.set_attr(board, kalka_doc::name::KALKA_NAME, &name)
            }
            data::mark(&o.site, &page, &mut doc);
            if same && o.leaf.was.is_some() {
                keep_notes(&tab.edit.doc, &mut doc)
            }
            let was = doc.apart();
            if o.leaf.was.is_none() && o.stash.is_empty() && o.size == Size::All {
                o.size = sizes::first(&doc)
            }
            sizes::show(&mut doc, o.size);
            doc.start_history();
            let mut edit = Editor::new(doc);
            edit.window = true;
            edit.doc.set_last_follower(Box::new(sizes::Keeper));
            edit.doc.mark_saved();
            let left = Default::default();
            // Read again, it is still seen from the same place.
            let placed = tab.placed.filter(|_| same && o.leaf.was.is_some());
            if placed.is_some() {
                (edit.camera, edit.view) = (tab.edit.camera, tab.edit.view)
            }
            Stash { edit, files, placed, left, of: Leaf { page, was: Some(was), tones, ..Leaf::default() } }
        }
        None => match o.stash.remove(&item) {
            Some(mut s) => {
                if sizes::at(&s.edit.doc) != o.size {
                    sizes::show(&mut s.edit.doc, o.size);
                    s.placed = None
                }
                s
            }
            None => {
                tab.site = Some(o);
                return None;
            }
        },
    };
    let before = o.item.clone();
    let last = show(k, at, o, item, next);
    if same {
        return Some(last);
    }
    let of = &last.of;
    // One nothing was done to is read again: the site may have changed. What was written on it is not on the site.
    if of.was.is_some() && (!of.made.is_empty() || of.before.is_some() || of.after.is_some() || !kalka_notes::threads(&last.edit.doc).is_empty())
        && let Some(o) = k.tabs[at].site.as_deref_mut()
    {
        o.stash.insert(before, last);
    }
    None
}
/// Puts a page in the tab, and gives the one that was there.
fn show(k: &mut Kalka, at: usize, mut o: Box<Open>, item: Option<String>, next: Stash) -> Stash {
    let tab = &mut k.tabs[at];
    let canvases: Vec<Canvas> = tab.canvas.take().into_iter().chain(tab.panes.canvases()).chain(o.old.take()).collect();
    tab.panes = Default::default();
    let (old, new) = (Arc::as_ptr(&tab.files), next.files.clone());
    let last = Stash {
        edit: std::mem::replace(&mut tab.edit, next.edit),
        files: std::mem::replace(&mut tab.files, next.files),
        placed: std::mem::replace(&mut tab.placed, next.placed),
        left: std::mem::replace(&mut tab.left, next.left),
        of: std::mem::replace(&mut o.leaf, next.of),
    };
    o.item = item;
    (o.looks, o.refit) = (None, None);
    (o.kin, o.bound, o.pictures, o.color, o.step) = (None, None, None, None, Step::Ready);
    tab.site = Some(o);
    // What was worked out of the page before is not for this one, nor what is on its way to it.
    tab.care.id = crate::files::Care::new().id;
    // Those who work on this site go on with it, on this page.
    k.agents.moved(old, &new);
    k.stage.gone.extend(canvases);
    last
}

/// The comments and the notes of a review stay when the page is read again: the site does not have them. Each
/// goes on what came from the same place of the site, else on the nearest around it.
fn keep_notes(old: &Doc, new: &mut Doc) {
    let mut all = kalka_notes::threads(old);
    if all.is_empty() {
        return;
    }
    let boards = |d: &Doc| d.pages().first().map(|p| (p.id.clone(), p.body, d.layers(p.body).next()));
    let (Some((_, body, _)), Some((page, new_body, Some(board)))) = (boards(old), boards(new)) else { return };
    let mut there: HashMap<String, String> = HashMap::new();
    let mut now = |layer: &str| {
        let find = || {
            let mut at = old.by_kalka_id(layer);
            while let Some(id) = at {
                if let Some(from) = changes::said(old, id, FROM) {
                    // Several come from one place where the site repeats it.
                    let nth = old.walk(body).filter(|i| changes::said(old, *i, FROM) == Some(from)).position(|i| i == id).unwrap_or(0);
                    let same: Vec<Id> = new.walk(new_body).filter(|i| changes::said(new, *i, FROM) == Some(from)).collect();
                    if let Some(i) = same.get(nth).or(same.last()) {
                        return *i;
                    }
                }
                at = old.parent(id)
            }
            board
        };
        if let Some(l) = there.get(layer) {
            return l.clone();
        }
        let found = find();
        let to = new.lasting_id(found);
        there.insert(layer.into(), to.clone());
        to
    };
    all.iter_mut().for_each(|t| t.moves(&page, &mut now));
    all.retain(|t| !t.is_for_developers());
    kalka_notes::write_threads(new, &all)
}

// ---- what changed

/// Before a frame: reads again what changed when the page did.
pub fn follow(k: &mut Kalka) {
    send::follow(k);
    pieces::again(k);
    // Which was in front last, for the way from one side to the other.
    let last = k.here().filter(|i| *i != k.tab).map(|i| k.tabs[i].shown).max();
    if let (Some(last), Some(t)) = (last, k.tabs.get_mut(k.tab))
        && t.shown <= last
    {
        t.shown = last + 1
    }
    follow_in(k, k.tab)
}
/// The same for the site of any tab: an agent works on one that is not in front too.
fn follow_in(k: &mut Kalka, at: usize) {
    let wake = k.waker();
    let Some(tab) = k.tabs.get_mut(at).filter(|t| t.site.as_ref().is_some_and(|o| o.is_ready())) else { return };
    data::came(tab);
    pieces::follow(tab);
    let Some(o) = tab.site.as_deref_mut() else { return };
    if o.leaf.was.is_none() {
        return;
    }
    if let (Some((was, seen)), Some(c)) = (o.refit, &tab.canvas) {
        // Its width comes first, then its height.
        if c.laid() != was {
            (o.refit, tab.placed, o.split) = (Some((c.laid(), true)), None, 0.5)
        } else if seen && !c.is_busy() {
            o.refit = None
        }
    }
    let e = &tab.edit;
    o.leaf.looked.extend(e.picked());
    // Something else was done since: the component is not put again.
    if !e.doc.can_redo() && o.busy.is_none() {
        o.leaf.after = None
    }
    let rev = e.doc.rev();
    kin(o, e);
    data::follow(o, &e.doc, e.one());
    if e.doc.is_editing() || e.typing().is_some() {
        return;
    }
    if o.leaf.seen == Some(rev) {
        if o.late {
            plan(o)
        }
        return;
    }
    // What is of one kind follows the one that changed.
    if let Some(kin) = o.kin.as_ref().filter(|k| o.everywhere.contains(&k.kind))
        && let Some(was) = &o.leaf.was
    {
        changes::mirror(was, &mut tab.edit.doc, kin.of, &kin.all);
    }
    let colors = o.colors();
    let files = tab.files.clone();
    let made = o.leaf.was.as_ref().map(|was| {
        changes::read(&changes::Read { was, now: &tab.edit.doc, page: &o.leaf.page, everywhere: &o.everywhere, colors: &colors, looked: &o.leaf.looked, file: &|f| files.read(f) })
    });
    o.leaf.made = made.unwrap_or_default();
    for m in o.leaf.made.iter_mut().filter(|m| m.cannot.is_none()) {
        m.cannot = data::refuses(&o.site, &o.leaf.page, &m.edit)
    }
    let gone = &o.leaf.gone;
    o.leaf.made.retain(|m| !gone.contains(&m.edit));
    o.leaf.seen = Some(tab.edit.doc.rev());
    // What was done or undone may have been at another size.
    o.size = sizes::at(&tab.edit.doc);
    o.leaf.used = sizes::used(&tab.edit.doc);
    if o.leaf.then.as_ref().is_some_and(|t| t.0 != o.size) {
        k.stage.gone.extend(o.old.take())
    }
    let tints: Vec<(String, String)> = o.leaf.made.iter().filter_map(|m| if let What::Color { id, value } = &m.edit.what { Some((id.clone(), value.clone())) } else { None }).collect();
    // What is typed at one size may change what the rules make of the rest: a line follows its letters.
    let stale = o.size != Size::All && o.leaf.fresh != tab.edit.doc.rev();
    if (tints != o.leaf.tints || o.size != o.leaf.sized || stale) && o.looks.is_none() {
        let (doc, files) = (tab.edit.doc.apart(), tab.files.clone());
        let (tell, told) = channel();
        kalka_here::thread::spawn(move || {
            let _ = tell.send(tools::looks(&doc, &files));
            wake()
        });
        o.looks = Some(Coming { item: o.item.clone(), size: o.size, rev: tab.edit.doc.rev(), told });
        (o.leaf.tints, o.leaf.sized, o.leaf.fresh) = (tints, o.size, tab.edit.doc.rev())
    }
    if o.leaf.made.is_empty() {
        tab.edit.doc.mark_saved()
    }
    plan(o)
}
/// Asks the site what it makes of the changes. It has them already: nothing is sent.
fn plan(o: &mut Open) {
    let Some(p) = &o.platform else { return };
    let edits: Vec<Edit> = o.leaf.made.iter().map(|m| m.edit.clone()).collect();
    let (said, late) = match p.try_lock() {
        Ok(p) => (p.plan(&o.leaf.page, &edits), p.pending()),
        Err(_) => {
            // Until then, none of them can be sent.
            o.late = true;
            o.leaf.plans = o.leaf.made.iter().map(|_| Err(kalka_sites::model::Cannot::Old)).collect();
            return;
        }
    };
    o.late = late;
    o.leaf.plans = o.leaf.made.iter().zip(said).map(|(m, p)| m.cannot.map_or(p, Err)).collect()
}
/// Those that look as the one selected does.
fn kin(o: &mut Open, e: &Editor) {
    let Some(one) = e.one().and_then(|id| changes::owner(&e.doc, id)) else { return o.kin = None };
    // The tree is gone through again only for another one, not at each letter.
    if o.kin.as_ref().is_some_and(|k| k.of == one) {
        return;
    }
    let of = changes::look_of(&e.doc, one);
    let kind = changes::piece(&o.leaf.page, &of).map(|p| p.shared.clone()).filter(|s| !s.is_empty());
    o.kin = kind.map(|kind| Kin { of: one, all: changes::shared(&e.doc, &o.leaf.page, e.body()).remove(&kind).unwrap_or_default(), kind });
}
fn mirror(k: &mut Kalka) {
    let tab = k.now_mut();
    if let Some(o) = tab.site.as_deref()
        && let (Some(kin), Some(was)) = (&o.kin, &o.leaf.was)
    {
        changes::mirror(was, &mut tab.edit.doc, kin.of, &kin.all);
    }
}

// ---- sending

fn send(k: &mut Kalka) {
    let Some(o) = k.site_mut().filter(|o| o.busy.is_none()) else { return };
    let Some(p) = o.platform.clone() else { return };
    let live = o.live && o.site.may.publish;
    let edits: Vec<Edit> = o.good().iter().map(|g| g.0.edit.clone()).collect();
    if !edits.is_empty() {
        send_all(k, p, edits, live)
    }
}
fn send_all(k: &mut Kalka, p: Shared, edits: Vec<Edit>, live: bool) {
    let Some(o) = k.site_mut() else { return };
    // The pages share some of what they are made of: one is enough to say it all.
    let mut page = o.leaf.page.clone();
    for l in o.leaves() {
        for (id, part) in &l.page.parts {
            page.parts.entry(id.clone()).or_insert_with(|| part.clone());
        }
    }
    let again = Again::of(o);
    // A page that was made in a project also waits in the list its code keeps of them.
    let code = o.is(Tool::Folder) || o.is(Tool::Github);
    begin(k, Doing::Sending, move |_, tell| {
        let mut not = vec![];
        let mut kept = vec![];
        let mut done = vec![];
        let mut left = vec![];
        for s in tools::lock(&p).send(&page, &edits)? {
            left.extend(s.left);
            match s.done {
                Ok(c) => {
                    done.push(s.item);
                    kept.extend(c)
                }
                Err(e) => not.push((s.title, e)),
            }
        }
        let mut published = vec![];
        if live {
            if code && not.is_empty() {
                let more = tools::lock(&p).changes(false)?.into_iter().filter(|c| kept.iter().all(|k| k.id != c.id)).collect::<Vec<_>>();
                kept.extend(more)
            }
            for c in kept {
                match tools::lock(&p).publish(&c.id, false) {
                    Ok(c) => published.push(c),
                    Err(e) => not.push((c.title, e)),
                }
            }
        }
        let whole = not.is_empty();
        if let Some(way) = tools::lock(&p).way_back().filter(|_| whole && !live) {
            tell(Told::Way(way))
        }
        tell(Told::Sent(Sent { not, done, published, left }));
        tell(Told::Waiting(tools::lock(&p).changes(false)?));
        again.read(&p, whole, live, tell)
    })
}
/// What is on screen, read again once the site changed.
struct Again {
    /// The page, and the list of the pages.
    page: Option<(Option<String>, String, String)>,
    contents: Option<(String, String)>,
    /// The content that is open.
    sheet: Option<String>,
    /// The site has colours.
    colors: bool,
}
impl Again {
    fn of(o: &Open) -> Again {
        let c = &o.contents;
        Again { page: o.leaf.was.is_some().then(|| (o.item.clone(), o.list.clone(), o.search.clone())), contents: c.on.then(|| (c.list.clone(), c.search.clone())), sheet: c.item.clone(), colors: !o.site.colors.is_empty() }
    }
    /// `page`: whole, and not what its parts are at only.
    fn read(&self, p: &Shared, page: bool, lists: bool, tell: &dyn Fn(Told)) -> Result<(), Fail> {
        if let Some((list, search)) = &self.contents {
            contents::rows(p, list, search, tell)?
        }
        // One that was thrown away is no longer there.
        if let Some(Ok(i)) = self.sheet.as_ref().map(|i| tools::lock(p).item(i)) {
            tell(Told::Sheet(Box::new(i)))
        }
        // One of them may be what was sent.
        if self.colors && let Ok(s) = tools::lock(p).site() {
            tell(Told::Colors(s.colors))
        }
        let Some((item, list, search)) = &self.page else { return Ok(()) };
        if lists {
            briefs(p, list, search, tell)?
        }
        if page { tell(Told::Page(item.clone(), Box::new(tools::page(p, item.as_deref())?))) } else { tell(Told::Fresh(tools::lock(p).open(item.as_deref())?)) }
        Ok(())
    }
}
/// What waits on the site goes online, or away; what went online comes back.
fn settle(k: &mut Kalka, m: Msg) {
    k.pop = None;
    let Some(o) = k.site_mut().filter(|o| o.busy.is_none()) else { return };
    let Some(p) = o.platform.clone() else { return };
    let mut again = Again::of(o);
    // The pages open here that a change may have made.
    let held: Vec<String> = o.stash.keys().chain([&o.item]).flatten().filter(|i| !matches!(m, Msg::Publish) && o.waiting.iter().chain(&o.published).any(|c| c.item == **i)).cloned().collect();
    // Pages changed here are not read again: what one did there would go.
    let still = o.count() == 0;
    let all = if matches!(m, Msg::Undo) { o.published.clone() } else { o.waiting.clone() };
    let what = if matches!(m, Msg::Publish) { Doing::Publishing } else { Doing::TakingBack };
    begin(k, what, move |_, tell| {
        let (mut not, mut published) = (vec![], vec![]);
        for c in all.into_iter().rev() {
            let mut p = tools::lock(&p);
            let done = match m {
                Msg::Publish => p.publish(&c.id, false).map(|c| published.push(c)),
                Msg::Undo => p.undo(&c.id, false).map(|_| ()),
                _ => p.discard(&c.id),
            };
            if let Err(e) = done {
                not.push((c.title, e))
            }
        }
        published.reverse();
        let whole = not.is_empty();
        tell(match m {
            Msg::Undo if whole => Told::Undone,
            _ => Told::Sent(Sent { not, done: vec![], published, left: vec![] }),
        });
        tell(Told::Waiting(tools::lock(&p).changes(false)?));
        let gone: Vec<String> = held.into_iter().filter(|i| matches!(tools::lock(&p).item(i), Err(Trouble::Refused(why, _)) if why == "gone")).collect();
        if !gone.is_empty() {
            let mut home = None;
            if let Some(page) = again.page.as_mut().filter(|a| a.0.as_ref().is_some_and(|i| gone.contains(i))) {
                page.0 = None;
                home = Some(Box::new(tools::page(&p, None)?))
            }
            tell(Told::Thrown(gone, home))
        }
        again.read(&p, still && whole, true, tell)
    })
}

pub fn woken(k: &mut Kalka) {
    for i in 0..k.tabs.len() {
        if let Some(o) = k.tabs[i].site.as_deref_mut()
            && let Some(end) = o.window.as_ref().and_then(|w| w.1.try_iter().find(|e| matches!(e, kalka_live::Event::Closed | kalka_live::Event::Failed(_))))
        {
            o.window = None;
            if matches!(end, kalka_live::Event::Failed(_)) {
                k.say_so(Tone::Wrong, t("The preview could not be opened.").into())
            }
        }
        for slot in 0..4 {
            while let Some(o) = k.tabs.get_mut(i).and_then(|t| t.site.as_deref_mut()) {
                let c = &mut o.contents;
                let busy = [&mut o.busy, &mut c.listing, &mut c.reading, &mut o.plays].into_iter().nth(slot);
                let Some(busy) = busy else { break };
                match busy.as_ref().map(|b| b.told.try_recv()) {
                    Some(Ok(told)) => take(k, i, told),
                    Some(Err(TryRecvError::Disconnected)) => {
                        if let Some(mut b) = busy.take() {
                            b.done = true
                        }
                        o.late = true;
                        break;
                    }
                    _ => break,
                }
            }
        }
        let Some(tab) = k.tabs.get_mut(i) else { continue };
        let Some((c, looks)) = tab.site.as_deref_mut().and_then(|o| match o.looks.as_ref()?.told.try_recv() {
            Ok(looks) => Some((o.looks.take()?, looks)),
            Err(TryRecvError::Disconnected) => {
                o.looks = None;
                None
            }
            _ => None,
        }) else { continue };
        if tab.site.as_ref().is_some_and(|o| o.item == c.item) {
            let still = tab.edit.doc.rev() == c.rev;
            // The rules for a narrow screen are only known to the engine.
            tab.edit.doc.set_drawn(looks, if c.size == Size::All { &[] } else { &tools::READ });
            // Changed meanwhile, they are read once more.
            if let Some(o) = tab.site.as_deref_mut().filter(|_| still) {
                o.leaf.fresh = tab.edit.doc.rev()
            }
        }
    }
}
fn take(k: &mut Kalka, i: usize, told: Told) {
    let Some(o) = k.tabs[i].site.as_deref_mut() else { return };
    match told {
        Told::Entered(way, p, site) => {
            (o.way, o.platform, o.step) = (way.clone(), Some(p), Step::Opening);
            // They are with the system now.
            (o.app, o.installs) = (Default::default(), false);
            if !site.name.is_empty() && !o.is_code() {
                o.way.name.clone_from(&site.name)
            }
            o.way.address.clone_from(&site.address);
            o.list = first_list(&site).unwrap_or_default();
            // What is on this computer has no visitor: there is no copy to look at first.
            o.live = o.is(Tool::Folder);
            o.site = *site;
            let way = o.way.clone();
            // One without a door is of the trials.
            if !way.door.is_empty() {
                let this = (way.door.clone(), way.place.clone());
                let same = |w: &Website| (&w.door, &w.place) == (&this.0, &this.1);
                let old: Vec<String> = k.own.prefs.websites.iter().filter(|w| same(w) && w.id != way.id && w.tool != Tool::Folder.word()).map(|w| w.link().key_name()).collect();
                forget(k, old);
                k.own.prefs.set(|p| {
                    p.websites.retain(|w| !same(w));
                    p.websites.insert(0, way)
                })
            }
        }
        Told::Briefs(list, search, mut all) => {
            if o.search == search {
                if o.is_code() && first_list(&o.site).as_ref() == Some(&list) {
                    all.iter_mut().filter(|b| b.address.trim_matches('/').is_empty()).for_each(|b| b.title = t("Home page").into())
                }
                (o.list, o.briefs) = (list, all)
            }
        }
        Told::Page(item, came) => {
            o.going = None;
            let plays = came.page.plays.then(|| came.page.clone());
            // After a send, the other pages show what is on the site too.
            if o.is_sending() {
                let old: Vec<Canvas> = o.old.take().into_iter().collect();
                let way = o.way_back.take().filter(|_| o.pieces.is_going());
                let (others, everywhere) = (std::mem::take(&mut o.stash), std::mem::take(&mut o.everywhere));
                o.review = false;
                k.stage.gone.extend(old);
                let page = turn_in(k, i, item.clone(), Some(*came));
                // A component can be taken away again, and what was done before it.
                if let (Some(mut page), Some(way)) = (page, way) {
                    let tab = &mut k.tabs[i];
                    page.edit.doc.mark(PLACED);
                    tab.edit.doc.mark(PLACED);
                    tab.edit.doc.mark_saved();
                    if let Some(o) = tab.site.as_deref_mut() {
                        o.leaf.before = Some(Box::new(Side { page, others, everywhere, left: vec![], way }))
                    }
                }
            } else {
                turn_in(k, i, item.clone(), Some(*came));
            }
            pieces::came(&mut k.tabs[i]);
            if let Some(page) = plays {
                play(k, i, item, page)
            }
        }
        Told::Played(item, came) => {
            // One that was touched meanwhile stays as it is: it has them the next time it is read.
            // Nor does one a component was put on: the way back from it would be lost.
            let still = o.item == item && o.count() == 0 && o.busy.is_none() && o.going.is_none() && o.leaf.before.is_none() && o.leaf.after.is_none();
            if still && !k.tabs[i].edit.doc.is_editing() {
                turn_in(k, i, item, Some(*came));
            }
        }
        Told::Waiting(all) => o.waiting = all,
        Told::Way(way) => o.way_back = Some(way),
        Told::Crossed(undo, done) => crossed(k, i, undo, done),
        Told::Colors(all) => {
            // The one in hand is known by its place among them.
            if !o.site.colors.iter().map(|c| &c.id).eq(all.iter().map(|c| &c.id)) {
                o.color = None
            }
            o.site.colors = all
        }
        Told::Fresh(page) => {
            for l in o.stash.values_mut().map(|s| &mut s.of).chain([&mut o.leaf]) {
                for (id, part) in &mut l.page.parts {
                    if let Some(new) = page.parts.get(id) {
                        part.version.clone_from(&new.version)
                    }
                }
                l.seen = None
            }
        }
        Told::Sent(s) => sent(k, i, s),
        Told::Undone => {
            o.published.clear();
            let words = if o.is(Tool::Github) { "Your project is as it was before. Your site follows in a few minutes." } else { "Your site is as it was before." };
            k.say_so(Tone::Done, t(words).into())
        }
        Told::Root(at) => o.root = at,
        Told::Installing => (o.installs, o.step) = (true, Step::Opening),
        Told::Places(way, all) => {
            o.busy = None;
            (o.way, o.places, o.step) = (way, all, Step::Places);
            // Only one: there is nothing to choose.
            if o.places.len() == 1 {
                let was = std::mem::replace(&mut k.tab, i);
                update(k, Msg::Place(0));
                k.tab = was
            }
        }
        Told::Made(way, absent) => {
            make::made(o, way);
            if !absent.is_empty() {
                let words = crate::words::say("The project does not bring {0}: Kalka has no file of it. Another font shows where a computer lacks it.", &[&absent.join(", ")]);
                k.say_and_keep(Tone::Hint, words)
            }
        }
        Told::Taken(name) => k.say_so(Tone::Done, crate::words::say("The code of {0} is in your downloads.", &[&name])),
        Told::Installed => {
            let way = o.way.clone();
            o.busy = None;
            let was = std::mem::replace(&mut k.tab, i);
            open(k, way);
            k.tab = was
        }
        Told::NoPage(why) => {
            o.step = Step::Ready;
            let first = kinds_of(&o.site).next().map(|l| l.id.clone());
            let was = std::mem::replace(&mut k.tab, i);
            if let Some(l) = first {
                contents::update(k, contents::Msg::List(l))
            }
            k.tab = was;
            if let Some(f) = why {
                k.say_so(Tone::Wrong, tools::said(f))
            }
        }
        told @ (Told::Rows(..) | Told::Sheet(_)) => contents::came(o, told),
        Told::Born(b) => send::born(k, b),
        Told::AllBorn => {
            o.busy = None;
            let here = i == k.tab;
            send::all_born(k, here)
        }
        Told::Thrown(all, home) => {
            if o.item.as_ref().is_some_and(|i| all.contains(i)) {
                o.review = false;
                // Read before what was done there: that stays.
                let home = if o.stash.contains_key(&None) { None } else { home.map(|c| *c) };
                turn_in(k, i, None, home);
            }
            if let Some(o) = k.tabs[i].site.as_deref_mut() {
                o.stash.retain(|i, _| i.as_ref().is_none_or(|i| !all.contains(i)))
            }
        }
        Told::Wished(item, title) => agents::made(k, i, item, title),
        Told::Failed(what, f) => failed(k, i, what, f),
    }
}
fn sent(k: &mut Kalka, i: usize, s: Sent) {
    let Some(o) = k.tabs[i].site.as_deref_mut() else { return };
    let name = o.name();
    if let Some((title, e)) = s.not.into_iter().next() {
        // What went is not sent twice; what did not stays on the page, with why.
        for l in o.stash.values_mut().map(|s| &mut s.of).chain([&mut o.leaf]) {
            let went = l.made.iter().zip(&l.plans).filter(|(_, p)| p.as_ref().is_ok_and(|w| s.done.contains(&w.item))).map(|(m, _)| m.edit.clone());
            l.gone.extend(went);
            l.seen = None
        }
        o.pieces.stop();
        o.published.extend(s.published);
        let why = tools::why(e);
        o.problem = Some(if title.is_empty() { why } else { format!("{title}{} {why}", if crate::words::now() == 3 { " :" } else { ":" }) });
        return;
    }
    if o.pieces.is_going() {
        return;
    }
    let online = !s.published.is_empty();
    let left = view::properties(&s.left);
    o.published = s.published;
    let words = match (online, s.done.is_empty()) {
        (true, _) if o.is(Tool::Github) => t("Your project has your changes at GitHub. Your site follows in a few minutes.").into(),
        (false, false) if o.is(Tool::Github) => t("Your changes wait at GitHub. Visitors do not see them yet.").into(),
        (true, _) if o.is(Tool::Folder) => crate::words::say("Written in {0}.", &[&name]),
        (true, _) => crate::words::say("{0} is up to date online.", &[&name]),
        (false, false) if o.waits_here() => t(if crate::cloud::in_cloud() { "Your changes wait in Kalka Cloud. Visitors do not see them yet." } else { "Your changes wait on this computer. Visitors do not see them yet." }).into(),
        (false, false) => t("Your changes wait on the site. Visitors do not see them yet.").into(),
        (false, true) => t("What was waiting is gone.").into(),
    };
    if !left.is_empty() {
        return k.say_so(Tone::Hint, format!("{words} {}", crate::words::say("It has no setting for some looks: {0}.", &[&left])));
    }
    k.say_so(Tone::Done, words)
}
fn failed(k: &mut Kalka, i: usize, what: Doing, f: Fail) {
    let Some(o) = k.tabs[i].site.as_deref_mut() else { return };
    if what == Doing::Making && make::failed(o, &f) {
        return;
    }
    if what == Doing::Creating {
        let words = tools::said(f);
        if let Some(w) = &mut o.wish {
            w.failed(&words)
        }
        return k.say_so(Tone::Wrong, words);
    }
    if what == Doing::Taking {
        return k.say_so(Tone::Wrong, tools::said(f));
    }
    if what == Doing::Contents {
        o.contents.problem = Some(tools::said(f));
        return;
    }
    let going = o.going.take().flatten();
    if what == Doing::Opening {
        send::not_opened(k, going.as_deref())
    }
    let Some(o) = k.tabs[i].site.as_deref_mut() else { return };
    if let Fail::NoPlugin(page) = f {
        (o.plugin, o.step, o.problem) = (page, Step::Plugin, None);
        return;
    }
    // What brings the libraries of a new project may fail alone, for want of a network: it is done again.
    o.installs = matches!(f, Fail::Install) || what == Doing::Making && o.installs && matches!(f, Fail::Trouble(_));
    if let Fail::Keys(tool) = f
        && o.step != Step::Keys
    {
        // It was taken back there: one gives another.
        (o.step, o.tool, o.lent) = (Step::Keys, Some(tool), None);
        (o.typed, o.app.0) = tools::typed_for(&o.way);
        o.shown = tools::bare(&o.way.address).into()
    }
    let words = tools::said(f);
    o.problem = Some(words.clone());
    // The page is there already: what went wrong is said beside it.
    if o.is_ready() && what == Doing::Opening {
        k.say_so(Tone::Wrong, words)
    }
}

// ---- closing

/// A site has changes that were not sent.
pub fn is_unsent(t: &Tab) -> bool {
    t.site.as_ref().is_some_and(|o| o.count() > 0)
}
/// Fields that go with something taken away: what receives the form would not find them.
fn lost_fields(o: &Open, m: &Made) -> Vec<String> {
    let (What::Remove, Some(was), Some(id)) = (&m.edit.what, &o.leaf.was, m.layers.first()) else { return vec![] };
    if !was.has(*id) {
        return vec![];
    }
    let html = was.outer_html(was.artboard_of(*id).unwrap_or(*id));
    kalka_sites::forms::lost(&html, &m.edit.on)
}
