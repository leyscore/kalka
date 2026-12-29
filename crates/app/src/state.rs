// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the app holds, and what messages do.
use crate::bell::Tone;
use crate::commands::{self, Command};
use crate::files::{self, Files};
use crate::secrets::Secrets;
use crate::shell::{Pop, Spots};
use crate::{agent, bell, build, code, design, draw, export, fill, find, folder, former, home, keys, knob, layout, left, link, marks, over_field, palette, panes, parts, people, person, products, proto, rail, rename, reshape, screens, settings, shell, stage, tool_bar, top_bar, voice, welcome, windows, with_ai, words};
use kalka_here::BROWSER;
use kalka_canvas::{Camera, Canvas, Wake};
use kalka_edit::Editor;
use kalka_files::Folder;
use kalka_gfx::Gpu;
use kalka_prefs::{Event, Own, Theme, WithAi};
use kalka_sys::{Ask, Dialogs, MenuBar};
use std::sync::mpsc::{Receiver, channel};
use kalka_ui::{App, Cx, Key, Mods, Ui};
use std::cell::Cell;
use std::path::PathBuf;
use std::sync::Arc;

/// Each part has its own messages; what several parts ask for is a command.
#[derive(Clone, Debug)]
pub enum Msg {
    Do(Command),
    /// Opens a menu, or closes the one there is.
    Pop(Option<Pop>),
    TopBar(top_bar::Msg),
    Rail(rail::Msg),
    Left(left::Msg),
    Stage(stage::Msg),
    Panes(panes::Msg),
    Design(design::Msg),
    Proto(proto::Msg),
    Parts(parts::Msg),
    People(people::Msg),
    Home(home::Msg),
    Welcome(welcome::Msg),
    Settings(settings::Msg),
    Former(former::Msg),
    Palette(palette::Msg),
    Keys(keys::Msg),
    Files(files::Msg),
    Find(find::Msg),
    Folder(folder::Msg),
    Rename(rename::Msg),
    Reshape(reshape::Msg),
    Link(link::Msg),
    Knob(knob::Msg),
    OverField(over_field::Msg),
    Screens(screens::Msg),
    Draw(draw::Msg),
    Voice(voice::Msg),
    Layout(layout::Msg),
    Bell(bell::Msg),
    Code(code::Msg),
    Products(products::Msg),
    Build(build::Msg),
    Fill(fill::Msg),
    /// Files let go on the window; on the canvas, where on it.
    Dropped(Vec<std::path::PathBuf>, Option<(f32, f32)>),
    Export(export::Msg),
    Launch(export::launch::Msg),
    Chat(agent::chat::Msg),
    Phone(agent::phone::Msg),
    WithAi(with_ai::Msg),
    /// This, once the person is signed in to a Kalka server: a window asks them to when they are not.
    /// Nothing comes of it if they close it.
    SignedIn(Box<Msg>),
}

/// An open document.
pub struct Tab {
    /// Its own, for as long as the app runs: its place in the row changes.
    pub(crate) key: u64,
    pub edit: Editor,
    /// Made when the tab comes on screen, let go when it leaves it.
    pub canvas: Option<Canvas>,
    pub(crate) panes: panes::Panes,
    pub files: Arc<Files>,
    pub path: Option<PathBuf>,
    /// Where the app itself put the view on this page; no more once it is there for good.
    pub(crate) placed: Option<Camera>,
    /// The view is on its way.
    pub(crate) flies: Option<crate::fly::Fly>,
    pub(crate) left: left::State,
    pub(crate) care: files::Care,
    /// The copy of unsaved work it was brought back from.
    pub(crate) from: Option<kalka_files::Left>,
    /// The selection is to be brought in sight.
    pub(crate) look: bool,
    /// Whether its arrows between screens show, once someone chose here.
    pub(crate) arrows: Option<bool>,
    /// A command that waits for the letters of these layers, which the page draws.
    pub(crate) then: Option<(Command, Vec<kalka_doc::Id>)>,
    /// The state of a layer the canvas shows, as under the pointer or on a phone. Only the canvas: nothing changed.
    pub as_if: kalka_canvas::AsIf,
    /// Others can have it open too.
    pub room: Option<people::room::Room>,
    /// The agents that changed the document since its last version in Git, which names them.
    pub hands: Vec<String>,
    /// The site it shows, when it is not a document.
    pub(crate) site: Option<Box<build::Open>>,
    /// The greater, the later it was in front.
    pub(crate) shown: u64,
    pub(crate) window: u32,
}

impl Tab {
    pub fn new(mut doc: kalka_doc::Doc, folder: Option<Folder>) -> Tab {
        kalka_jsx::watch(&mut doc);
        let path = folder.as_ref().filter(|f| !f.is_nowhere()).map(|f| f.path.clone());
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
        Tab { key: NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed), edit: Editor::new(doc), canvas: None, panes: Default::default(), files: Arc::new(Files::new(folder, Default::default())), path, placed: None, flies: None, left: Default::default(), care: files::Care::new(), from: None, look: false, arrows: None, then: None, as_if: Default::default(), room: None, hands: vec![], site: None, shown: 0, window: 0 }
    }
    /// An agent had the document at `rev`, and may have changed it since.
    pub(crate) fn worked(&mut self, who: &str, rev: u64) {
        let who = if who.trim().is_empty() { "Agent" } else { who.trim() };
        if self.edit.doc.rev() != rev && !self.hands.iter().any(|h| h == who) {
            self.hands.push(who.into())
        }
    }
    pub fn name(&self) -> String {
        if let Some(o) = &self.site {
            return o.name();
        }
        match &self.path {
            Some(p) => p.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
            None if matches!(self.edit.doc.name.as_str(), "" | "Untitled") => crate::t("Untitled").into(),
            None => self.edit.doc.name.clone(),
        }
    }
    /// Shows a page, whole.
    pub(crate) fn show_page(&mut self, i: usize) {
        self.edit.go_to_page(i);
        self.placed = None
    }
    /// Its canvases, to give back to the card.
    pub(crate) fn canvases(&mut self) -> Vec<Canvas> {
        let was = self.site.as_mut().and_then(|o| o.canvases());
        self.canvas.take().into_iter().chain(self.panes.canvases()).chain(was).collect()
    }
    /// Tells the editor what the letters of the texts selected look like, or asks the page for them.
    pub(crate) fn knows_letters(&mut self) -> bool {
        let texts = self.edit.texts_to_trace();
        let Some(canvas) = &mut self.canvas else { return false };
        let all = if texts.is_empty() { Some(vec![]) } else { canvas.trace(&self.edit.doc, &texts) };
        let known = all.is_some();
        if let Some(all) = all {
            self.edit.set_traces(canvas, all)
        }
        known
    }
    /// The editor with what it needs to know where layers are.
    pub fn with_sight<R>(&mut self, f: impl FnOnce(&mut Editor, &Canvas) -> R) -> Option<R> {
        self.canvas.as_ref().map(|c| f(&mut self.edit, c))
    }
}

/// What a file dialog was opened for.
enum For {
    /// The person's picture.
    Photo,
    /// Where the diary goes.
    Diary,
    /// A picture for a paint of the selection, in the tab of this number.
    Picture(u64, design::Spot),
    /// The same for a video.
    Video(u64, design::Spot),
    /// Pictures and videos to put on the canvas.
    Place(u64),
    Solid(u64),
    /// Sounds for the film in the timeline.
    Sound(u64),
    /// Fonts that go with the document of this tab.
    Fonts(u64),
    /// Where what was exported goes.
    Export(kalka_export::File),
    /// Variables another tool wrote, for this tab.
    Tokens(u64),
    /// Where the trace of this conversation goes.
    Trace(u64),
    /// And where what was said in it goes, to be read.
    Talk(u64),
    /// The folder of a site.
    Site,
    /// Where the project a design becomes goes, for the card in this tab.
    Project(u64),
}

/// Under this width a page of a browser opens without its panels.
const PHONE: f32 = 860.0;
/// Around a page that its site hands over: the site knows this number.
const HANDED: f32 = 39.0;
pub type Browse = Arc<dyn Fn(&str) -> bool + Send + Sync>;

pub struct Kalka {
    /// Those of all the windows, and the place of the one in front in this window.
    pub tabs: Vec<Tab>,
    pub tab: usize,
    pub(crate) windows: windows::State,
    pub(crate) closes: Vec<u64>,
    pub pop: Option<Pop>,
    pub panel: Option<rail::Panel>,
    pub(crate) carried: Option<rail::Carried>,
    /// The documents of the tabs closed, the last one at the end.
    pub(crate) shut: Vec<files::Shut>,
    /// What stays between two launches: the settings, the diary.
    pub own: Own,
    /// The computer's own theme, as last told.
    system_light: Cell<bool>,
    /// The keys of services.
    pub secrets: Secrets,
    /// Shows a page in the person's browser. Tests put their own.
    pub browse: Browse,
    /// Told whether a document the app was asked to open is there. A page of a browser says it to the site it is in.
    pub came: Arc<dyn Fn(bool)>,
    pub(crate) home: home::State,
    pub(crate) cloud: crate::cloud::State,
    pub(crate) welcome: welcome::State,
    pub(crate) settings: settings::State,
    /// What the Kalka made before this one left on this computer.
    pub(crate) former: former::State,
    pub(crate) photo: person::Photo,
    /// Who introduces computers for a room without a server. Tests put their own.
    pub ways: kalka_peers::Ways,
    /// The first screen of Build is looked at in a page of a browser, which cannot open a site, and the tool chosen there.
    pub(crate) peek: Option<Option<build::tools::Tool>>,
    /// The document came from the site that shows this page.
    handed: bool,
    /// The interface without its panels.
    pub bare: bool,
    /// The tab in front at the last frame, and whether it shows a site.
    pub(crate) front: Option<(u64, bool)>,
    /// The tab that slides away with its side of the app, and until when: its pictures are still seen.
    pub(crate) leaves: Option<(u64, f64)>,
    pub(crate) tools: tool_bar::State,
    pub(crate) palette: palette::State,
    pub(crate) keys: keys::State,
    pub(crate) find: find::State,
    pub(crate) folder: folder::State,
    pub(crate) rename: rename::State,
    pub(crate) reshape: reshape::State,
    pub(crate) link: link::State,
    pub(crate) knob: knob::State,
    pub(crate) over_field: over_field::State,
    pub(crate) screens: screens::State,
    /// How the canvas shows its colours; never kept.
    pub vision: kalka_gfx::Vision,
    pub(crate) layout: layout::State,
    pub(crate) bell: bell::State,
    /// What agents wait for on the sites that are open.
    pub(crate) on_sites: build::agents::State,
    pub(crate) bar: top_bar::State,
    pub(crate) code: code::State,
    pub(crate) export: export::State,
    /// What was drawn and waits to be put on a site.
    pub(crate) sending: Option<Box<build::send::Design>>,
    pub(crate) stage: stage::State,
    pub(crate) design: design::State,
    /// The layers copied last, with the files of their document, and the look: every document pastes them.
    pub(crate) clips: (kalka_edit::Clips, Option<Arc<Files>>),
    pub(crate) look: Option<kalka_edit::Look>,
    pub(crate) proto: proto::State,
    pub(crate) parts: parts::State,
    pub(crate) people: people::State,
    pub(crate) products: products::State,
    /// The small pictures of the contents of the sites that are open.
    pub(crate) site_pictures: products::thumbs::Thumbs,
    pub(crate) fill: fill::State,
    /// Files on their way to the canvas.
    pub(crate) drops: crate::drop::State,
    pub(crate) agents: agent::State,
    pub(crate) draw: draw::State,
    pub(crate) voice: voice::State,
    pub(crate) renew: crate::renew::State,
    /// Something went wrong: words shown until they are read.
    pub notice: Option<String>,
    /// What pictures take on the graphics card.
    pub card_megabytes: f32,
    pub(crate) files: files::State,
    pub(crate) wake: Wake,
    dialogs: Dialogs,
    asked: Vec<(u64, For)>,
    asks: u64,
    menu: Option<MenuBar>,
    /// Asked for once, by the real app only: tests speak English.
    system_language: String,
    /// The Mac's menu bar was made with the lines about AI.
    menu_has_ai: bool,
}

impl Kalka {
    pub fn new(wake: Wake) -> Kalka {
        Kalka {
            tabs: vec![],
            tab: 0,
            windows: Default::default(),
            closes: vec![],
            pop: None,
            panel: Some(rail::Panel::Layers),
            carried: None,
            shut: vec![],
            own: Own::nowhere(),
            system_light: Cell::new(false),
            secrets: Default::default(),
            browse: Arc::new(kalka_sys::open_page),
            came: Arc::new(|_| {}),
            home: Default::default(),
            cloud: Default::default(),
            welcome: Default::default(),
            settings: Default::default(),
            former: Default::default(),
            photo: person::Photo::new(wake.clone()),
            ways: people::direct::public_ways(),
            peek: None,
            handed: false,
            bare: false,
            front: None,
            leaves: None,
            tools: Default::default(),
            palette: Default::default(),
            keys: Default::default(),
            find: Default::default(),
            folder: Default::default(),
            rename: Default::default(),
            reshape: Default::default(),
            link: Default::default(),
            knob: Default::default(),
            over_field: Default::default(),
            screens: Default::default(),
            vision: Default::default(),
            layout: Default::default(),
            bell: Default::default(),
            bar: Default::default(),
            code: Default::default(),
            export: Default::default(),
            sending: None,
            on_sites: Default::default(),
            stage: Default::default(),
            design: Default::default(),
            clips: Default::default(),
            look: None,
            proto: Default::default(),
            parts: Default::default(),
            people: Default::default(),
            products: Default::default(),
            site_pictures: Default::default(),
            fill: Default::default(),
            drops: Default::default(),
            agents: Default::default(),
            draw: Default::default(),
            voice: Default::default(),
            renew: Default::default(),
            notice: None,
            files: files::State::new(wake.clone()),
            card_megabytes: 0.0,
            dialogs: Dialogs::new(wake.clone()),
            wake,
            asked: vec![],
            asks: 0,
            menu: None,
            system_language: String::new(),
            menu_has_ai: true,
        }
    }
    /// What only the real app does: what it kept for itself, and the Mac's menu bar.
    pub fn start(&mut self) {
        if let Some(f) = kalka_sys::own_folder() {
            let new = !kalka_here::exists(&f.join("settings.json"));
            self.remember(f.clone());
            if let Some(old) = kalka_sys::former::folder() {
                self.look_at_former(old, new)
            }
            if let Err(e) = self.serve_agents(&f) {
                self.log("Agents", "The port for agents did not open", &e.to_string(), true)
            }
        }
        self.secrets = Secrets::system();
        self.system_language = kalka_sys::language();
        words::speak(self.language());
        self.menu = commands::bar_of_the_mac(self);
        self.menu_has_ai = self.has_ai();
        if let Some(s) = crate::renew::source() {
            self.renew_from(s)
        }
        self.fill_shelf();
        if self.has_ai() {
            settings::look_at_programs(self)
        }
        self.open_welcome()
    }
    /// The same in a page of a browser, where somebody tries it: straight to the design, without what a page cannot do.
    #[cfg(target_arch = "wasm32")]
    /// `wide` is how wide the page is: on a phone, panels would leave no room for the design. `handed` when the site it is
    /// in gives the document: it stands where the site had it, and nothing comes over it.
    pub fn start_in_page(&mut self, wide: f32, handed: bool) {
        self.handed = handed;
        if let Some(f) = kalka_sys::own_folder() {
            self.remember(f)
        }
        self.own.prefs.set(|p| (p.with_ai, p.welcomed) = (WithAi::Without, true));
        if handed {
            self.own.prefs.set(|p| p.toured = true)
        }
        if wide < PHONE {
            self.panel = None;
            self.own.prefs.set(|p| (p.left, p.right) = (kalka_prefs::Stand::Hidden, kalka_prefs::Stand::Hidden))
        }
        self.system_language = kalka_sys::language();
        words::speak(self.language());
        self.fill_shelf()
    }
    /// The code of the language the interface speaks.
    pub(crate) fn language(&self) -> &str {
        if self.own.prefs.language.is_empty() { &self.system_language } else { &self.own.prefs.language }
    }
    /// Lets AI agents of this computer in; they find the way in this folder.
    pub fn serve_agents(&mut self, folder: &std::path::Path) -> std::io::Result<()> {
        let has_ai = self.has_ai();
        self.agents.start(folder, self.wake.clone(), has_ai)
    }
    /// Where agents reach the app.
    pub fn agents_address(&self) -> Option<&kalka_agent::Address> {
        self.agents.address()
    }
    /// Takes back what was kept in this folder, and keeps the rest there.
    pub fn remember(&mut self, folder: PathBuf) {
        self.windows.folder = Some(folder.clone());
        self.files.rescue_in(folder.join("unsaved"));
        self.design.remember(&folder);
        self.parts.remember(&folder);
        self.home.remember(&folder);
        self.own = Own::open(folder, now(), self.wake.clone());
        if self.own.prefs.seed.is_empty() {
            self.own.prefs.set(|p| (p.seed, p.color) = person::fresh())
        }
        self.photo.load(&self.own.disk);
        self.remember_reads();
        self.take_layout();
        self.settings.look_at_system(self.wake.clone());
        self.log("App", "Kalka opened", &format!("{} on {} {}", crate::VERSION, std::env::consts::OS, std::env::consts::ARCH), false)
    }
    /// Notes something technical in the diary. Never what a person asked, drew, or named.
    pub fn log(&mut self, kind: &str, label: &str, detail: &str, bad: bool) {
        self.own.log(Event { at: now(), kind: kind.into(), label: label.into(), detail: detail.into(), bad })
    }
    pub(crate) fn has_rulers(&self) -> bool {
        self.own.prefs.rulers && !self.bare && !self.is_wide()
    }
    /// The person gave a key for this service.
    pub fn has_key(&self, service: &str) -> bool {
        self.own.prefs.keys.iter().any(|k| k == service)
    }
    /// Does this on a thread of its own, then wakes the window to read what came of it.
    pub(crate) fn apart<T: Send + 'static>(&self, f: impl FnOnce() -> T + Send + 'static) -> Receiver<T> {
        let (tell, told) = channel();
        let wake = self.waker();
        kalka_here::thread::spawn(move || {
            let _ = tell.send(f());
            wake()
        });
        told
    }
    /// Asks for another frame, from any thread.
    pub(crate) fn waker(&self) -> Wake {
        self.wake.clone()
    }
    /// The interface is light now.
    pub fn light(&self) -> bool {
        match self.own.prefs.theme {
            Theme::Dark => false,
            Theme::Light => true,
            Theme::Auto => self.system_light.get(),
        }
    }
    pub fn add(&mut self, mut t: Tab) {
        t.window = self.window();
        self.settings.close();
        self.peek = None;
        self.set_welcome_aside();
        self.leave_home();
        if self.has_ai() && self.own.prefs.with_ai == WithAi::First {
            self.panel = Some(rail::Panel::Agent);
            if !BROWSER {
                settings::look_at_programs(self)
            }
        }
        self.tabs.push(t);
        self.tab = self.tabs.len() - 1;
        self.offer_tour()
    }
    /// The person wants to see the AI.
    pub fn has_ai(&self) -> bool {
        !crate::cloud::no_agents() && self.own.prefs.with_ai != WithAi::Without
    }
    pub fn now(&self) -> &Tab {
        &self.tabs[self.tab]
    }
    pub fn now_mut(&mut self) -> &mut Tab {
        &mut self.tabs[self.tab]
    }
    /// From a design to a site or back, the one that is left is drawn until it is out of sight.
    fn turn_side(&mut self, cx: &mut Cx) {
        let now = self.tabs.get(self.tab).map(|t| (t.key, t.site.is_some()));
        if let (Some(was), Some(now)) = (self.front, now)
            && was.1 != now.1
        {
            self.leaves = Some((was.0, cx.time() + 0.5))
        }
        self.front = now;
        match self.leaves {
            Some((_, until)) if until > cx.time() => cx.again_in((until - cx.time()) as f32),
            _ => self.leaves = None,
        }
    }
    pub fn show_tab(&mut self, i: usize) {
        if i < self.tabs.len() {
            self.go_to_tab(i);
            self.settings.close();
            self.peek = None;
            self.leave_home();
            self.now_mut().edit.stop();
            self.tab = i
        }
    }

    // ---- file dialogs of the settings and the panel

    fn ask(&mut self, what: For, a: Ask) {
        self.asks += 1;
        self.asked.push((self.asks, what));
        self.dialogs.ask(self.asks, a)
    }
    pub(crate) fn ask_photo(&mut self) {
        let kinds = vec![(crate::t("Images").into(), ["png", "jpg", "jpeg", "webp", "gif"].map(String::from).into())];
        self.ask(For::Photo, Ask { title: crate::t("Choose a photo").into(), kinds, ..Ask::default() })
    }
    pub(crate) fn ask_picture(&mut self, x: design::Spot) {
        self.ask(For::Picture(self.now().care.id, x), Ask { title: crate::t("Choose image").into(), ..Ask::default() })
    }
    pub(crate) fn ask_video(&mut self, x: design::Spot) {
        let kinds = vec![(crate::t("Video").into(), crate::drop::VIDEOS.map(String::from).into())];
        self.ask(For::Video(self.now().care.id, x), Ask { title: crate::t("Choose video").into(), kinds, ..Ask::default() })
    }
    pub(crate) fn ask_placed(&mut self) {
        let kinds = vec![(crate::t("Images, videos and 3D objects").into(), crate::drop::PLACED.iter().chain(&crate::drop::VIDEOS).chain(&kalka_solid::ENDS).chain(&crate::proto::lottie::ENDS).map(|e| e.to_string()).collect())];
        self.ask(For::Place(self.now().care.id), Ask { title: crate::t("Place image/video…").trim_end_matches('…').into(), kinds, many: true, ..Ask::default() })
    }
    /// A file for an object in space: a new one, or in place of the one selected.
    pub(crate) fn ask_solid(&mut self, swaps: bool) {
        let kinds = vec![(crate::t("3D objects").into(), kalka_solid::ENDS.map(String::from).into())];
        let tab = self.now().care.id;
        self.ask(if swaps { For::Solid(tab) } else { For::Place(tab) }, Ask { title: crate::t("Import a 3D object").into(), kinds, many: !swaps, ..Ask::default() })
    }
    pub(crate) fn ask_sound(&mut self) {
        let kinds = vec![(crate::t("Sounds").into(), crate::proto::sounds::ENDS.map(String::from).into())];
        self.ask(For::Sound(self.now().care.id), Ask { title: crate::t("Add a sound").into(), kinds, many: true, ..Ask::default() })
    }
    pub(crate) fn ask_fonts(&mut self) {
        let kinds = vec![(crate::t("Fonts").into(), ["ttf", "otf", "woff", "woff2"].map(String::from).into())];
        self.ask(For::Fonts(self.now().care.id), Ask { title: crate::t("Add font").into(), kinds, many: true, ..Ask::default() })
    }
    pub(crate) fn ask_tokens(&mut self) {
        let kinds = vec![(crate::t("Variables").into(), vec!["json".to_string(), "tokens".into()])];
        self.ask(For::Tokens(self.now().care.id), Ask { title: crate::t("Import variables").into(), kinds, ..Ask::default() })
    }
    pub(crate) fn ask_diary(&mut self) {
        self.ask(For::Diary, Ask { title: crate::t("Save diagnostics").into(), save_as: Some("kalka-diagnostics.json".into()), ..Ask::default() })
    }
    pub(crate) fn ask_trace(&mut self, chat: u64, name: String) {
        self.ask(For::Trace(chat), Ask { title: crate::t("Save the trace…").trim_end_matches('…').into(), kinds: vec![("JSON".into(), vec!["json".into()])], save_as: Some(name), ..Ask::default() })
    }
    pub(crate) fn ask_talk(&mut self, chat: u64, name: String) {
        self.ask(For::Talk(chat), Ask { title: crate::t("Export the conversation…").trim_end_matches('…').into(), kinds: vec![("Markdown".into(), vec!["md".into()])], save_as: Some(name), ..Ask::default() })
    }
    pub(crate) fn ask_export(&mut self, f: kalka_export::File) {
        let end = f.path.rsplit_once('.').map_or(String::new(), |p| p.1.to_string());
        let ask = Ask { title: crate::t("Export").into(), kinds: vec![(end.to_uppercase(), vec![end])], save_as: Some(f.path.clone()), ..Ask::default() };
        self.ask(For::Export(f), ask)
    }
    pub(crate) fn ask_site_folder(&mut self) {
        self.ask(For::Site, Ask { title: crate::t("Choose the folder of your site").into(), folder: true, ..Ask::default() })
    }
    pub(crate) fn ask_project_folder(&mut self) {
        self.ask(For::Project(self.now().care.id), Ask { title: crate::t("Choose where the project goes").into(), folder: true, ..Ask::default() })
    }
    fn answered(&mut self) {
        for (n, paths) in self.dialogs.answers() {
            let Some(i) = self.asked.iter().position(|a| a.0 == n) else { continue };
            let what = self.asked.remove(i).1;
            let Some(p) = paths.first() else { continue };
            // The person may be in another window by now.
            if let For::Picture(tab, _) | For::Video(tab, _) | For::Place(tab) | For::Solid(tab) | For::Sound(tab) | For::Tokens(tab) | For::Project(tab) = &what
                && let Some(t) = self.tabs.iter().find(|t| t.care.id == *tab)
            {
                self.go_to_window(t.window)
            }
            match what {
                For::Photo => self.photo.take(p.clone(), self.own.disk.clone()),
                For::Diary => settings::save_diary(self, p),
                For::Picture(tab, x) if self.tabs.get(self.tab).is_some_and(|t| t.care.id == tab) => self.read_picture(x, p),
                For::Video(tab, x) if self.tabs.get(self.tab).is_some_and(|t| t.care.id == tab) => self.read_video(x, p),
                For::Place(tab) if self.tabs.get(self.tab).is_some_and(|t| t.care.id == tab) => self.drop_files(paths, None),
                For::Solid(tab) if self.tabs.get(self.tab).is_some_and(|t| t.care.id == tab) => self.swap_solid(design::space::From::File(p.clone())),
                For::Sound(tab) if self.now().care.id == tab => proto::sounds::add(self, paths),
                For::Picture(..) | For::Video(..) | For::Place(_) | For::Solid(_) | For::Sound(_) => {}
                For::Tokens(tab) if self.now().care.id == tab => self.import_variables(p),
                For::Tokens(_) => {}
                For::Fonts(tab) => self.read_fonts(tab, paths),
                For::Talk(chat) => agent::copy::save(self, chat, p.clone()),
                For::Trace(chat) => agent::trace::save(self, chat, p.clone()),
                For::Site => self.site_folder(p),
                For::Project(card) => build::make::into(self, card, p),
                For::Export(f) => self.write_export(f, p.clone()),
            }
        }
    }
}

impl App for Kalka {
    type Msg = Msg;

    fn view<'a>(&'a self, ui: &mut Ui<'a, Msg>) {
        words::speak(self.language());
        if self.settings.is_calm(&self.own.prefs) {
            ui.calm()
        }
        // Nothing to see, while another window shows its only tab.
        if !self.is_lent() {
            shell::view(self, ui)
        }
    }

    fn update(&mut self, m: Msg, cx: &mut Cx) {
        let here = self.window();
        design::bind::settle(self, Some(&m));
        match m {
            // A page opens sites only by a Cloud, and has no microphone.
            Msg::Build(m) if !crate::cloud::has_build() => build::peek(self, m),
            Msg::Chat(_) if crate::cloud::no_agents() => {}
            Msg::Phone(_) | Msg::Voice(_) | Msg::Products(_) | Msg::Launch(_) | Msg::Former(_) if BROWSER => {}
            // On Home, a menu could still ask something of the document behind it.
            Msg::Do(c) if (self.is_home() || self.welcome.is_open()) && !commands::can(self, c) => self.pop = None,
            Msg::Do(c) => {
                self.pop = None;
                commands::run(self, c, cx)
            }
            Msg::Pop(p) => {
                if p == Some(Pop::Bell) {
                    self.bell.read()
                }
                if p.is_none() {
                    self.files.ways_shut()
                }
                self.pop = p
            }
            Msg::TopBar(m) => top_bar::update(self, m, cx),
            Msg::Rail(m) => rail::update(self, m),
            Msg::Palette(m) => palette::update(self, m, cx),
            Msg::Keys(m) => keys::update(self, m),
            Msg::Folder(m) => folder::update(self, m, cx),
            Msg::Find(m) => find::update(self, m, cx),
            Msg::Rename(m) => rename::update(self, m, cx),
            Msg::Reshape(m) => reshape::update(self, m),
            Msg::Link(m) => link::update(self, m),
            Msg::Knob(m) => knob::update(self, m),
            Msg::OverField(m) => over_field::update(self, m),
            Msg::Screens(m) => screens::update(self, m),
            Msg::Draw(m) => draw::update(self, m),
            Msg::Voice(m) => voice::update(self, m),
            Msg::Layout(m) => layout::update(self, m, cx),
            Msg::Bell(m) => bell::update(self, m, cx),
            Msg::Code(m) => code::update(self, m, cx),
            Msg::Products(m) => products::update(self, m),
            Msg::Build(build::Msg::Pieces(m)) => build::put_piece(self, m, cx.window()),
            Msg::Build(m) => {
                if matches!(m, build::Msg::Rights) {
                    cx.copy(build::RIGHTS)
                }
                build::update(self, m)
            }
            Msg::Fill(m) => fill::update(self, m),
            Msg::Dropped(files, at) => self.drop_files(files, at),
            Msg::Export(m) => export::update(self, m),
            Msg::Launch(m) => export::launch::update(self, m),
            Msg::Chat(m) => agent::chat::update(self, m, cx),
            Msg::Phone(m) => agent::phone::update(self, m),
            Msg::WithAi(m) => with_ai::update(self, m, cx),
            Msg::Left(m) => left::update(self, m, cx),
            Msg::Stage(m) => stage::update(self, m, cx),
            Msg::Panes(m) => panes::update(self, m),
            Msg::Design(m) => design::update(self, m, cx),
            Msg::Proto(m) => proto::update(self, m, cx),
            Msg::Parts(m) => parts::update(self, m, cx),
            Msg::People(m) => people::update(self, m, cx),
            Msg::Home(m) => home::update(self, m, cx),
            Msg::Welcome(m) => welcome::update(self, m, cx),
            Msg::Former(m) => former::update(self, m),
            Msg::Settings(m) => settings::update(self, m, cx),
            Msg::Files(m) => files::update(self, m, cx),
            Msg::SignedIn(m) if self.server().is_some() => self.update(*m, cx),
            Msg::SignedIn(m) => settings::server::open(self, Some(*m)),
        }
        self.go_on_closing(cx);
        self.back_to_window(here, cx);
        reshape::settle(self);
        screens::settle(self)
    }

    fn key(&mut self, key: Key, mods: Mods, _repeat: bool, cx: &mut Cx) {
        design::bind::settle(self, None);
        if self.files.is_asking() || self.pop == Some(Pop::Reshape) || self.settings.server.is_open() || agent::phone::is_asking(self) {
            return;
        }
        let taken = if self.settings.is_open() {
            settings::key(self, key, mods)
        } else if self.welcome.is_open() {
            // Nothing behind the questions hears the keys.
            return welcome::key(self, key, cx);
        } else if self.is_home() {
            false
        } else if self.is_reading() {
            self.pop == Some(Pop::Keys) && keys::key(self, key, mods) || folder::key(self, key, mods)
        } else {
            self.pop == Some(Pop::Keys) && keys::key(self, key, mods) || screens::key(self, key, mods) || proto::key(self, key, mods, cx) || people::key(self, key, mods) || agent::point::key(self, key, mods) || agent::look::key(self, key, mods) || build::key(self, key, mods) || !self.sees_variables() && !self.at_door() && !self.sees_contents() && (stage::key(self, key, mods) || stage::digit(self, key, mods, cx))
        };
        if taken {
            return;
        }
        if let Some(c) = commands::asked(self, key, mods) {
            let here = self.window();
            keys::pressed(self, c);
            commands::run(self, c, cx);
            self.back_to_window(here, cx)
        }
    }
    fn key_up(&mut self, key: Key, _: &mut Cx) {
        stage::key_up(self, key)
    }

    fn before_frame(&mut self, gpu: &mut Gpu, cx: &mut Cx) -> bool {
        let here = self.window();
        let more = self.ready_frame(gpu, cx);
        self.back_to_window(here, cx);
        more
    }

    fn asked(&mut self, what: Vec<String>, _cx: &mut Cx) {
        what.iter().for_each(|w| self.hand(w))
    }
    fn woken(&mut self, cx: &mut Cx) {
        let here = self.window();
        self.take_answers(cx);
        self.back_to_window(here, cx)
    }
    fn closing(&mut self, cx: &mut Cx) -> bool {
        let here = self.window();
        let closes = if self.has_windows() {
            self.close_window(cx)
        } else {
            self.own.disk.finish();
            let done = self.finish();
            if done {
                (0..self.tabs.len()).for_each(|i| agent::leave(self, i));
                crate::renew::put(self)
            }
            done
        };
        self.back_to_window(here, cx);
        closes
    }
    fn turn_to(&mut self, window: u32) {
        self.go_to_window(window)
    }
    fn fronted(&mut self, window: u32) {
        self.window_fronted(window)
    }
    fn carried(&mut self, window: u32, on: Option<(u32, (f32, f32))>, done: bool, cx: &mut Cx) -> bool {
        self.window_carried(window, on, done, cx)
    }
    fn gone(&mut self, window: u32) {
        self.window_gone(window)
    }
    fn title(&self) -> String {
        self.tabs.get(self.tab).filter(|_| !self.is_home()).map_or("Kalka".into(), Tab::name)
    }
    fn is_light(&self, system: bool) -> bool {
        self.system_light.set(system);
        self.light()
    }
}

impl Kalka {
    fn ready_frame(&mut self, gpu: &mut Gpu, cx: &mut Cx) -> bool {
        for mut c in self.stage.gone.drain(..) {
            c.clear(gpu)
        }
        // First: what it looks at is the last frame, before anything of it changes.
        let dropping = self.follow_dropper(gpu, cx);
        let speaks_anew = words::speak(self.language());
        if self.menu.is_some() && (speaks_anew || self.menu_has_ai != self.has_ai()) {
            self.menu_has_ai = self.has_ai();
            self.menu = commands::bar_of_the_mac(self)
        }
        self.follow_crop(gpu);
        self.follow_space(gpu);
        self.follow_lotties();
        self.give_paint(gpu);
        self.follow_reel(gpu);
        self.follow_icons(gpu, cx);
        self.photo.give(gpu);
        self.products.give(gpu);
        if self.site_pictures.is_used() && self.tabs.iter().all(|t| t.site.is_none()) {
            self.site_pictures.clear()
        }
        self.site_pictures.give(gpu);
        self.folder.give(gpu);
        agent::photos::give(self, gpu);
        agent::plays::before_frame(self, gpu, cx);
        agent::daily::give(self, gpu);
        draw::examples::give(self, gpu);
        self.keep_layout();
        if let Some(s) = self.bell.follow(&mut self.notice) {
            cx.again_in(s)
        }
        if let Some(s) = crate::renew::tend(self) {
            cx.again_in(s)
        }
        // Agents work for the window the person is in.
        self.in_window_ahead(|k| agent::serve(k, cx));
        self.tend_cloud();
        if let Some(s) = self.tend_files() {
            cx.again_in(s)
        }
        if let Some(s) = self.tend_rooms(cx) {
            cx.again_in(s)
        }
        people::tend(self, cx);
        self.follow_folder(cx);
        home::before_frame(self, gpu);
        welcome::before_frame(self, cx);
        if self.is_home() || self.settings.is_open() {
            return false;
        }
        if proto::before_frame(self, gpu, cx) {
            return false;
        }
        people::follow(self, gpu, cx);
        if crate::cloud::has_build() {
            build::follow(self)
        }
        if !crate::cloud::no_agents() {
            agent::along::follow(self, cx);
            agent::fade::follow(self, cx)
        }
        let at = self.tab;
        self.turn_side(cx);
        let still = self.leaves.map(|l| l.0);
        for i in 0..self.tabs.len() {
            if i != at && still != Some(self.tabs[i].key) && !self.is_seen_aside(self.tabs[i].key) {
                self.tabs[i].canvases().iter_mut().for_each(|c| c.clear(gpu))
            }
        }
        let mut look = marks::look(&self.own.prefs, &self.tabs[at], self.light(), self.settings.is_calm(&self.own.prefs));
        look.tried = crate::design::shade::tried(self);
        look.font = crate::design::shop::tried(self);
        let spots = Spots::of(self, cx.window());
        let calm = self.moves_nothing();
        let wake = self.wake.clone();
        let t = &mut self.tabs[at];
        t.fly_on(cx);
        let more = t.prepare_panes(spots.stage, &look, cx.scale(), gpu, &wake, |s| cx.again_in(s));
        let sight = t.panes.sight(spots.stage);
        // A window without a size yet, as a page is at first, has no place to show anything from.
        if !(sight.w > 0.0 && sight.h > 0.0) {
            return false;
        }
        t.edit.view = (sight.w, sight.h);
        let free = spots.free();
        t.edit.under = ((free.x - sight.x).clamp(0.0, sight.w), (sight.right() - free.right()).clamp(0.0, sight.w));
        let to = t.heads_to();
        let canvas = t.canvas.get_or_insert_with(|| stage::canvas(t.files.clone(), wake));
        let page = t.edit.body();
        canvas.heads_to(to);
        let more = more | t.site.as_deref_mut().is_some_and(|s| s.prepare(&t.files, &self.wake, &look, &t.edit, cx.scale(), gpu));
        t.edit.find_marked();
        canvas.set_look(&t.edit.doc, &look);
        canvas.read(t.edit.typing());
        let more = more | canvas.prepare(&t.edit.doc, page, &t.edit.camera, t.edit.view, cx.scale(), gpu);
        t.edit.follow_points(canvas);
        t.edit.follow_regions(canvas);
        if proto::timeline::before_frame(self, sight, gpu, cx) {
            return true;
        }
        let t = &mut self.tabs[at];
        // The letters a command waited for may be there. It is forgotten when something else was selected.
        if let Some((c, of)) = t.then.take()
            && of == t.edit.picked()
        {
            // It waits again when they are not.
            commands::run(self, c, cx);
            if self.tabs[at].then.is_none() {
                return true;
            }
        }
        let t = &mut self.tabs[at];
        let Some(canvas) = &mut t.canvas else { return true };
        // Shown whole at first, again as sizes come, until the person moves the view.
        // Not between panels that leave no place yet, as in a page that is still getting its size.
        if free.w > 100.0 && free.h > 100.0 && t.placed.is_none_or(|c| c == t.edit.camera) {
            if self.handed {
                t.edit.zoom_to_top(canvas, HANDED)
            } else {
                t.edit.zoom_to_fit(canvas)
            }
            let done = !canvas.is_waiting();
            let still = t.placed == Some(t.edit.camera);
            t.placed = Some(if done && still { Camera { zoom: 0.0, ..t.edit.camera } } else { t.edit.camera });
            if !(done && still) {
                return true;
            }
        }
        if let Some(s) = canvas.again_in() {
            cx.again_in(s)
        }
        self.card_megabytes = gpu.picture_megabytes() as f32;
        // Something was asked to be seen: only once where it is is known.
        if t.look && !canvas.is_waiting() {
            t.look = false;
            let sight = t.edit.camera.sight(t.edit.view.0, t.edit.view.1);
            if t.edit.bounds(&*canvas).is_some_and(|r| r.x < sight.x || r.y < sight.y || r.right() > sight.right() || r.bottom() > sight.bottom()) {
                let calm = cx.is_calm() || calm;
                t.fly(cx, calm, crate::fly::TAKES, |t| t.with_sight(|e, s| e.zoom_to_picked(s)));
                return true;
            }
        }
        t.left.follow(&t.edit);
        self.find.follow(at, &t.edit);
        self.fill.follow(t.care.id, &t.edit);
        self.products.follow(t.care.id, &t.edit);
        self.tools.follow(t.edit.tool);
        self.follow_links();
        self.follow_parts(gpu, cx);
        self.follow_code(cx);
        self.follow_export(gpu);
        self.frame_design() || more || dropping
    }

    /// What other threads have ready.
    fn take_answers(&mut self, cx: &mut Cx) {
        crate::services::woken(cx);
        welcome::woken(self);
        if !BROWSER {
            former::woken(self);
            crate::renew::woken(self);
        }
        self.answered();
        if let Some(m) = settings::woken(self) {
            self.update(m, cx)
        }
        if !BROWSER && self.is_ahead() {
            agent::serve_on(self, cx)
        }
        home::woken(self);
        if let Some(e) = self.own.disk.problem() {
            self.say_and_keep(Tone::Wrong, format!("{} {e}", crate::t("Your settings could not be saved.")))
        }
        self.files_woken();
        if let Some(m) = self.cloud_woken() {
            self.update(m, cx)
        }
        if !BROWSER {
            products::woken(self)
        }
        if crate::cloud::has_build() {
            build::woken(self)
        }
        fill::woken(self);
        self.export_woken(cx);
        people::woken(self, cx);
        self.take_pictures();
        self.take_solids();
        self.take_drops();
        self.take_fonts();
        self.take_far();
        let chosen = self.menu.as_ref().map(MenuBar::chosen).unwrap_or_default();
        for n in chosen {
            if let Some(c) = commands::numbered(n).filter(|c| commands::can(self, *c)) {
                commands::run(self, c, cx)
            }
        }
    }
}

/// In seconds, universal time.
pub(crate) fn now() -> i64 {
    kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}
