// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The screens of a site, on one that is nowhere: opened, changed, read again, sent, put online, taken back.
//! `KALKA_SHOTS=folder` keeps a picture of each step, in both themes, in French; `KALKA_ENGLISH=1` in English.
use crate::settings::Hidden;
use super::{Msg, Step, Tool};
use crate::sizes::Size as Screen;
use crate::{Kalka, Tab};
use kalka_doc::Id;
use kalka_prefs::Website;
use std::sync::Arc;
use kalka_sites::Trouble;
use kalka_sites::model::*;
use kalka_ui::{Harness, Key, Mods};
use std::collections::BTreeMap;

const CSS: &str = ":root{--accent:#c2410c;--ink:#1c1917;--paper:#fffaf3;--sand:#f3e7d6;--leaf:#4d5d3a}*{box-sizing:border-box}a{color:inherit;text-decoration:none}body{margin:0;background:var(--paper);color:var(--ink);font-family:Geist,sans-serif}header{display:flex;align-items:center;justify-content:space-between;padding:24px 64px}header nav{display:flex;gap:28px;font-size:15px}.brand{font-size:20px;font-weight:700;margin:0}.hero{display:grid;grid-template-columns:1.1fr 1fr;gap:56px;align-items:center;padding:48px 64px 72px}.hero h1{font-size:68px;line-height:1.02;letter-spacing:-0.03em;margin:0 0 20px;font-weight:600}.hero p{font-size:19px;line-height:1.55;margin:0 0 32px;color:#6b5d50;max-width:440px}.btn{display:inline-block;background:var(--accent);color:#fff;border-radius:999px;padding:14px 26px;font-size:16px;font-weight:600;text-decoration:none}.shot{height:420px;border-radius:28px;background:radial-gradient(circle at 32% 34%,#f7c98b 0 14%,transparent 15%),radial-gradient(circle at 66% 58%,#d98b4a 0 22%,transparent 23%),linear-gradient(140deg,#e9c49a,#b9642f)}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:28px;padding:56px 64px 80px;background:var(--sand)}.card{background:#fff;border-radius:20px;padding:22px}.card .pic{height:150px;border-radius:12px;margin-bottom:18px}.card h3{margin:0 0 6px;font-size:20px}.card p{margin:0 0 18px;color:#6b5d50;font-size:15px}.card .btn{padding:10px 18px;font-size:14px}form{padding:48px 64px;display:flex;gap:12px}input{border:1px solid #d9c9b4;border-radius:10px;padding:12px 14px;font-size:15px;background:#fff}footer{padding:28px 64px;font-size:14px;color:#6b5d50}@media (max-width:900px){.hero{gap:32px;padding:40px 40px 56px}.hero h1{font-size:46px}.shot{height:340px}header,form,footer{padding-left:40px;padding-right:40px}.grid{grid-template-columns:1fr 1fr;padding:40px}}@media (max-width:600px){header{padding:18px 24px}header nav{gap:16px;font-size:14px}.hero,.grid{grid-template-columns:1fr;padding:28px 24px 40px}.hero h1{font-size:44px}.shot{height:240px}form{flex-direction:column;padding:32px 24px}footer{padding:24px}}";

/// A bakery: a header every page has, a home page and two others.
pub(super) struct Bakery {
    home: BTreeMap<String, Piece>,
    accent: String,
    kept: Vec<Change>,
    live: Vec<Change>,
    version: usize,
    /// Someone else is at work on it.
    beaten: bool,
    many: usize,
    /// The lists its administrator hides.
    hides: Vec<&'static str>,
    /// The ways it has to make a page, and those that were made.
    pub(super) makers: Vec<(String, String)>,
    pub(super) made: Vec<String>,
    /// It makes no more than this many.
    pub(super) most: usize,
    thrown: Vec<String>,
    /// It has a component, and whether it is on the page.
    pieces: Option<bool>,
    /// What was added, by item.
    pub(super) added: Arc<std::sync::Mutex<Vec<(String, Vec<New>)>>>,
    /// How many of its answers may leave, for the trial of a site that is long to open.
    gate: Option<Arc<std::sync::atomic::AtomicUsize>>,
}
impl Bakery {
    pub fn new() -> Bakery {
        let words = |w: &str| Piece { words: Some(w.into()), ..Piece::default() };
        let button = |w: &str| Piece { shared: "button".into(), link: Some("/order".into()), ..words(w) };
        let home = [("0", words("Bread worth waking up for")), ("1", words("Baked at four every morning, with flour from the valley and nothing to hurry it.")), ("2", button("Order for tomorrow")), ("3", words("Country loaf")), ("4", button("Add")), ("5", words("Rye and honey")), ("6", button("Add")), ("7", words("Butter brioche")), ("8", button("Add")), ("9", Piece::default())];
        Bakery { home: home.into_iter().map(|(a, p)| (a.to_string(), p)).collect(), accent: "#c2410c".into(), kept: vec![], live: vec![], version: 1, beaten: false, many: 0, hides: vec![], makers: vec![], made: vec![], most: usize::MAX, thrown: vec![], pieces: None, added: Default::default(), gate: None }
    }
    fn waits(&self, n: usize) {
        while self.gate.as_ref().is_some_and(|g| g.load(std::sync::atomic::Ordering::SeqCst) < n) {
            kalka_here::thread::sleep(std::time::Duration::from_millis(2))
        }
    }
    fn html(&self) -> String {
        let w = |at: &str| self.home.get(at).and_then(|p| p.words.clone()).unwrap_or_default();
        let card = |n: usize, pic: &str, about: &str| format!("<div class=\"card\"><div class=\"pic\" style=\"background:{pic}\"></div><h3 data-kalka-from=\"home@{n}\">{}</h3><p>{about}</p><div data-kalka-from=\"home@{}\"><a class=\"btn\" href=\"/order\">{}</a></div></div>", w(&n.to_string()), n + 1, w(&(n + 1).to_string()));
        format!(
            "<!doctype html><html><head><title>Moulin</title><style>{}</style></head><body><header data-kalka-from=\"head@0\"><p class=\"brand\" data-kalka-from=\"head@1\">Moulin</p><nav><a href=\"/\">Bread</a><a href=\"/about\">The bakery</a><a href=\"/visit\">Visit</a></nav></header><section class=\"hero\"><div><h1 data-kalka-from=\"home@0\">{}</h1><p data-kalka-from=\"home@1\">{}</p><div data-kalka-from=\"home@2\"><a class=\"btn\" href=\"/order\">{}</a></div></div><div class=\"shot\"></div></section><section class=\"grid\">{}{}{}</section><form data-kalka-from=\"home@9\"><input name=\"email\" placeholder=\"Your e-mail\"><input name=\"town\" placeholder=\"Your town\"></form>{}<footer>Open from seven to one, closed on Mondays</footer></body></html>",
            CSS.replace("#c2410c", &self.accent), w("0"), w("1"), w("2"),
            card(3, "linear-gradient(135deg,#e2b37a,#a65a24)", "Sourdough, a dark crust, 900 g"), card(5, "linear-gradient(135deg,#c79a6b,#5d3a1e)", "Dense, sweet, keeps a week"), card(7, "linear-gradient(135deg,#f6d28f,#d9903d)", "On Saturdays only"), if self.pieces == Some(true) { "<b data-kalka-from=\"home@10\">New</b>" } else { "" }
        )
    }
}
impl Platform for Bakery {
    fn site(&mut self) -> Result<Site, Trouble> {
        self.waits(1);
        let color = |id: &str, name: &str, value: &str| Token { id: id.into(), name: name.into(), value: value.into(), used: format!("var(--{id})") };
        let list = |id: &str, name: &str, count| List { id: id.into(), name: name.into(), count, grows: false };
        let font = |id: &str, name: &str| Token { id: id.into(), name: name.into(), value: name.into(), used: String::new() };
        Ok(Site {
            tool: "wordpress".into(), name: "Moulin".into(), address: "https://moulin.example/".into(), person: "Sam".into(),
            may: May { write: true, publish: true, upload: true, restyle: true },
            lists: [list("page", "Pages", 3 + self.many), list("post", "Articles", 0)].into_iter().filter(|l| !self.hides.contains(&l.id.as_str())).collect(),
            colors: vec![color("accent", "Accent", &self.accent), color("ink", "Ink", "#1c1917"), color("paper", "Paper", "#fffaf3"), color("sand", "Sand", "#f3e7d6"), color("leaf", "Leaf", "#4d5d3a"), color("gone", "Unused", "#1d4ed8")],
            fonts: vec![font("body", "Geist"), font("display", "Fraunces")], makers: self.makers.clone(),
            components: self.pieces.iter().map(|_| Component { id: "badge".into(), name: "Badge".into(), ..Component::default() }).collect(),
        })
    }
    fn list(&mut self, list: &str, search: &str, _: usize) -> Result<Briefs, Trouble> {
        self.waits(2);
        if self.hides.contains(&list) || list.is_empty() {
            return Err(Trouble::Refused("hidden".into(), "Kept out".into()));
        }
        let mut all = vec![("home".to_string(), "Home".to_string(), "https://moulin.example/", false), ("about".into(), "The bakery".into(), "https://moulin.example/about", false), ("visit".into(), "Visit".into(), "https://moulin.example/visit", true)];
        all.extend((0..self.many).map(|i| (format!("p{i}"), format!("Bread number {i} of the winter collection"), "https://moulin.example/p", false)));
        let items = all.into_iter().filter(|a| list == "page" && a.1.to_lowercase().contains(&search.to_lowercase())).map(|(id, title, address, draft)| Brief { id, title, address: address.into(), draft, ..Brief::default() }).collect();
        Ok(Briefs { items, pages: 1 })
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        if self.thrown.iter().any(|t| t == id) {
            return Err(Trouble::Refused("gone".into(), String::new()));
        }
        Ok(Item { id: id.into(), address: format!("https://moulin.example/{id}"), ..Item::default() })
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        self.waits(3);
        if item.is_some_and(|i| self.thrown.iter().any(|t| t == i)) {
            return Err(Trouble::Refused("gone".into(), String::new()));
        }
        let part = |title: &str, touches, pieces| Part { title: title.into(), version: self.version.to_string(), touches, pieces, ..Part::default() };
        let head = [("0".to_string(), Piece::default()), ("1".to_string(), Piece { words: Some("Moulin".into()), ..Piece::default() })].into();
        let parts = [("home".to_string(), part("Home", Some(1), self.home.clone())), ("head".to_string(), part("Header", None, head))].into();
        let mut parts: BTreeMap<String, Part> = parts;
        if let Some((i, title)) = item.and_then(|i| Some((i, self.made.get(i.strip_prefix("new-")?.parse::<usize>().ok()?)?))) {
            parts.insert(i.into(), part(title, Some(1), [(String::new(), Piece::default())].into()));
            let html = format!("<html><head><style>{CSS}</style></head><body><header data-kalka-from=\"head@0\"><p class=\"brand\" data-kalka-from=\"head@1\">Moulin</p></header><main data-kalka-from=\"{i}@\"></main></body></html>");
            return Ok(Page { address: format!("https://moulin.example/{i}"), read: "https://moulin.example/".into(), html: Some(html), parts, ..Page::default() });
        }
        let html = match item {
            Some("about") => format!("<html><head><style>{CSS}</style></head><body><section class=\"hero\"><h1 data-kalka-from=\"home@0\">{}</h1></section></body></html>", self.home["0"].words.clone().unwrap_or_default()),
            _ => self.html(),
        };
        Ok(Page { address: "https://moulin.example/".into(), read: "https://moulin.example/".into(), html: Some(html), parts, ..Page::default() })
    }
    fn add(&mut self, _: &mut Page, _: &str) -> Result<(), Trouble> {
        Ok(())
    }
    fn create(&mut self, _: &str, title: &str) -> Result<Change, Trouble> {
        if self.made.len() >= self.most {
            return Err(Trouble::Refused("rights".into(), String::new()));
        }
        self.made.push(title.into());
        let c = Change { id: format!("made-{}", self.made.len()), item: format!("new-{}", self.made.len() - 1), title: title.into(), ..Change::default() };
        self.kept.push(c.clone());
        Ok(c)
    }
    fn vary(&mut self, _: &str, _: &[(String, String)]) -> Result<Change, Trouble> {
        Ok(Change::default())
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        edits.iter().map(|e| {
            if let What::Color { .. } = e.what {
                return Ok(Write { item: "styles".into(), title: "Styles".into(), touches: None, before: String::new(), after: String::new(), version: String::new() });
            }
            let item = e.on.item().ok_or(Cannot::Unknown)?;
            let p = page.parts.get(item).ok_or(Cannot::Unknown)?;
            if matches!(e.what, What::Move { .. }) {
                return Err(Cannot::Locked);
            }
            Ok(Write { item: item.into(), title: p.title.clone(), version: p.version.clone(), touches: p.touches, before: String::new(), after: String::new() })
        }).collect()
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        assert!(self.plan(page, edits).iter().all(|p| p.is_ok()));
        let mut out: Vec<Sent> = vec![];
        for (e, w) in edits.iter().zip(self.plan(page, edits)) {
            let w = w.unwrap();
            if self.beaten && w.item == "home" {
                if !out.iter().any(|s| s.item == w.item) {
                    out.push(Sent { item: w.item, title: w.title, done: Err(Trouble::Refused("version".into(), String::new())), left: vec![] })
                }
                continue;
            }
            match (&e.on, &e.what) {
                (Origin::Piece { at, .. }, What::Words(new)) if w.item == "home" => self.home.get_mut(at).unwrap().words = Some(new.clone()),
                (_, What::Place { .. }) => {
                    self.pieces = Some(true);
                    self.home.insert("10".into(), Piece { words: Some("New".into()), kind: "Badge".into(), ..Piece::default() });
                }
                (_, What::Color { value, .. }) => self.accent = value.clone(),
                (_, What::Add { new, .. }) => self.added.lock().unwrap().push((w.item.clone(), new.clone())),
                _ => {}
            }
            if !out.iter().any(|s| s.item == w.item) {
                let c = Change { id: (self.kept.len() + self.live.len()).to_string(), item: w.item.clone(), title: w.title.clone(), person: "Sam".into(), live: false };
                self.kept.push(c.clone());
                out.push(Sent { item: w.item, title: w.title, done: Ok(Some(c)), left: vec![] })
            }
        }
        self.version += 1;
        Ok(out)
    }
    fn way_back(&mut self) -> Option<Crossing> {
        self.pieces.map(|_| Crossing::default())
    }
    fn cross(&mut self, _: &mut Crossing) -> Result<Vec<Sent>, Trouble> {
        if self.beaten {
            return Err(Trouble::Refused("conflict".into(), String::new()));
        }
        self.pieces = self.pieces.map(|p| !p);
        // The pages open then are good again.
        if self.pieces == Some(true) { self.version += 1 } else { self.version -= 1 }
        self.kept.clear();
        Ok(vec![])
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        Ok(if live { self.live.clone() } else { self.kept.clone() })
    }
    fn publish(&mut self, change: &str, _: bool) -> Result<Change, Trouble> {
        let i = self.kept.iter().position(|c| c.id == change).ok_or(Trouble::Refused("gone".into(), String::new()))?;
        let mut c = self.kept.remove(i);
        c.live = true;
        self.live.push(c.clone());
        Ok(c)
    }
    fn undo(&mut self, change: &str, _: bool) -> Result<Change, Trouble> {
        let i = self.live.iter().position(|c| c.id == change).ok_or(Trouble::Refused("gone".into(), String::new()))?;
        Ok(self.live.remove(i))
    }
    fn discard(&mut self, change: &str) -> Result<(), Trouble> {
        self.thrown.extend(self.kept.iter().filter(|c| c.id == change && c.id.starts_with("made-")).map(|c| c.item.clone()));
        self.kept.retain(|c| c.id != change);
        Ok(())
    }
    fn upload(&mut self, _: &str, _: &[u8], _: &str) -> Result<There, Trouble> {
        Ok(There::default())
    }
}

pub(super) fn moulin() -> Website {
    Website { id: "moulin".into(), tool: "wordpress".into(), name: "Moulin".into(), address: "https://moulin.example/".into(), door: "https://moulin.example/".into(), place: String::new() }
}
pub(super) fn window(w: f32, tall: f32) -> Option<Harness<Kalka>> {
    let mut k = Kalka::new(Arc::new(|| {}));
    if std::env::var("KALKA_SHOTS").is_ok() && std::env::var("KALKA_ENGLISH").is_err() {
        k.own.prefs.set(|p| p.language = "fr".into())
    }
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    d.start_history();
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, w, tall);
    h.open_gpu().then_some(h)
}
/// Frames until this is so: other threads take their time.
pub(super) fn until(h: &mut Harness<Kalka>, what: &str, is: impl Fn(&Kalka) -> bool) {
    for _ in 0..3000 {
        let mut turns = 0;
        h.until(|_| {
            turns += 1;
            turns > 2
        });
        h.frame();
        if is(&h.app) {
            return;
        }
        kalka_here::thread::sleep(std::time::Duration::from_millis(10))
    }
    panic!("{what} never came: {:?}", h.app.site().map(|o| (o.step, o.problem.clone(), o.busy.as_ref().map(|b| b.what))))
}
pub(super) fn on(m: Msg) -> crate::Msg {
    crate::Msg::Build(m)
}
pub(super) fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.3);
    kalka_here::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_none_or(|c| !c.is_busy()));
    h.frame()
}
pub(super) fn shot(h: &mut Harness<Kalka>, name: &str) {
    let Ok(folder) = std::env::var("KALKA_SHOTS") else { return };
    for (theme, end) in [(kalka_prefs::Theme::Dark, "dark"), (kalka_prefs::Theme::Light, "light")] {
        h.app.own.prefs.set(|p| p.theme = theme);
        h.scale = 2.0;
        for _ in 0..4 {
            h.pixels();
            h.wait(0.1);
            kalka_here::thread::sleep(std::time::Duration::from_millis(60))
        }
        h.shot(&format!("{folder}/{name}-{end}.png"))
    }
    h.scale = 1.0;
    h.frame()
}
pub(super) fn at(h: &Harness<Kalka>, from: &str) -> Id {
    let d = &h.app.now().edit.doc;
    d.walk(d.pages()[0].body).find(|i| d.attr(*i, kalka_doc::Name::of(FROM)) == from).unwrap()
}
pub(super) fn opened(h: &mut Harness<Kalka>, b: Bakery) {
    h.app.open_site(moulin(), Box::new(b));
    until(h, "the page", |k| k.site().is_some_and(|o| o.is_ready() && o.leaf.was.is_some() && o.busy.is_none()));
    calm(h)
}

/// The first page is drawn all the same, and the articles never pass for pages.
#[test]
fn what_an_administrator_hides_is_not_there() {
    for hides in [vec!["page"], vec!["page", "post"]] {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        let all = hides.len() == 2;
        opened(&mut h, Bakery { hides, ..Bakery::new() });
        assert!(h.sees(crate::t("Home page")) && !h.sees("The bakery"));
        assert_eq!(h.sees("Articles"), !all);
        assert_eq!(h.sees(crate::t("Contents")), !all);
        assert_eq!(h.app.site().unwrap().problem, None);
        shot(&mut h, if all { "61-all-hidden" } else { "60-pages-hidden" });
        if !all {
            // Hidden while the site is open.
            assert_eq!(super::tools::why(Trouble::Refused("hidden".into(), "Kept out".into())), crate::t("An administrator of the site has hidden this from Kalka."));
        }
    }
}
#[test]
fn a_site_is_opened_changed_read_again_sent_and_put_online() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    assert!(h.app.site_changes().is_empty(), "nothing was changed: {:?}", h.app.site_changes());
    shot(&mut h, "2-page");
    let (title, button) = (at(&h, "home@0"), at(&h, "home@2"));
    let a = h.app.now().edit.doc.layers(button).next().unwrap();
    h.app.now_mut().edit.pick([a]);
    calm(&mut h);
    shot(&mut h, "3-button");
    // Every button of the site at once.
    h.send(on(Msg::Everywhere(true)));
    let e = &mut h.app.now_mut().edit;
    e.doc.set_style(a, "background-color", "#1d4ed8");
    e.doc.set_words(title, "Bread worth getting up for");
    calm(&mut h);
    h.app.now_mut().edit.pick([]);
    calm(&mut h);
    let other = at(&h, "home@4");
    let d = &h.app.now().edit.doc;
    let like = d.layers(other).next().unwrap();
    assert_eq!(d.style(like, "background-color"), "#1d4ed8", "the others look like it");
    assert_eq!(h.app.site().unwrap().count(), 2, "{:?}", h.app.site_changes());
    // A field someone receives, and what nobody knows the place of.
    let e = &mut h.app.now_mut().edit;
    let form = e.doc.walk(e.doc.pages()[0].body).find(|i| e.doc.attr(*i, kalka_doc::Name::of("name")) == "town").unwrap();
    e.doc.remove(form);
    calm(&mut h);
    h.send(on(Msg::Review(true)));
    calm(&mut h);
    shot(&mut h, "4-review");
    assert!(h.app.reviews());
    h.send(on(Msg::Send));
    until(&mut h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.waiting.is_empty()));
    calm(&mut h);
    shot(&mut h, "5-sent");
    h.send(on(Msg::Publish));
    until(&mut h, "what is online", |k| k.site().is_some_and(|o| o.busy.is_none() && o.waiting.is_empty() && !o.published.is_empty()));
    calm(&mut h);
    shot(&mut h, "6-online");
    h.send(on(Msg::Undo));
    until(&mut h, "what was there", |k| k.site().is_some_and(|o| o.busy.is_none() && o.published.is_empty()));
}

#[test]
fn a_color_of_the_site_changes_wherever_it_is_and_can_be_taken_back() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    h.send(on(Msg::Color(Some(0))));
    calm(&mut h);
    h.send(on(Msg::Hex("4d5d3a".into())));
    calm(&mut h);
    shot(&mut h, "7-color");
    assert_eq!(h.app.site_changes(), [("Accent".to_string(), true)]);
    h.send(on(Msg::Color(None)));
    h.send(on(Msg::TakeBack(vec![0])));
    calm(&mut h);
    assert!(h.app.site_changes().is_empty(), "{:?}", h.app.site_changes())
}

/// Online, it is the colour of the site: the panel no longer shows the one it was.
#[test]
fn a_color_that_went_online_is_the_one_shown() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    h.send(on(Msg::Color(Some(0))));
    calm(&mut h);
    h.send(on(Msg::Hex("4d5d3a".into())));
    calm(&mut h);
    h.send(on(Msg::Color(None)));
    h.send(on(Msg::Send));
    until(&mut h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.waiting.is_empty()));
    h.send(on(Msg::Publish));
    until(&mut h, "what is online", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.published.is_empty()));
    calm(&mut h);
    assert_eq!(h.app.site_color(0).unwrap().css(), "#4d5d3a");
}

#[test]
fn the_colors_of_a_site_are_few_at_first() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    let o = h.app.site_mut().unwrap();
    let token = |name: &str, value: String| kalka_sites::model::Token { id: name.into(), name: name.into(), value, used: format!("var(--{name})") };
    o.site.colors = (0..16).map(|i| token(&format!("grey-{i}"), format!("#{0:02x}{0:02x}{0:02x}", 40 + i * 10))).collect();
    o.site.colors.extend(["ink", "text", "line"].map(|n| token(n, "#ff0000".into())));
    o.leaf.tones = [(0xff0000ff, 9), (0x5a5a5aff, 4)].into();
    let all = |h: &Harness<Kalka>| super::palette(h.app.site().unwrap(), |i| h.app.site_color(i));
    let was = all(&h);
    assert_eq!((was.len(), &was[0].1[..], &was[1].1[..]), (17, &[16, 17, 18][..], &[5][..]), "the same together, the most used first");
    calm(&mut h);
    shot(&mut h, "colors-few");
    // One of them changes, and leaves the two others.
    h.send(on(Msg::Color(Some(17))));
    calm(&mut h);
    shot(&mut h, "colors-same");
    h.send(on(Msg::Hex("00aa00".into())));
    let now = all(&h);
    assert_eq!((now.len(), &now[0].1[..], &now[1].1[..]), (18, &[16, 18][..], &[17][..]));
    h.send(on(Msg::Colors(true)));
    calm(&mut h);
    shot(&mut h, "colors-all")
}
#[test]
fn what_someone_else_wrote_meanwhile_is_said_and_nothing_is_lost() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery { beaten: true, ..Bakery::new() });
    let title = at(&h, "home@0");
    h.app.now_mut().edit.doc.set_words(title, "Mine");
    calm(&mut h);
    h.send(on(Msg::Review(true)));
    h.send(on(Msg::Send));
    until(&mut h, "the refusal", |k| k.site().is_some_and(|o| o.busy.is_none() && o.problem.is_some()));
    calm(&mut h);
    shot(&mut h, "8-refused");
    assert_eq!(h.app.site().unwrap().count(), 1);
    assert_eq!(h.app.now().edit.doc.text_of(title), "Mine")
}

#[test]
fn each_page_keeps_its_changes_and_one_reads_the_design_beside() {
    let Some(mut h) = window(900.0, 560.0) else { return };
    opened(&mut h, Bakery { many: 40, ..Bakery::new() });
    shot(&mut h, "9-small");
    let title = at(&h, "home@0");
    h.app.now_mut().edit.doc.set_words(title, "Mine");
    calm(&mut h);
    h.send(on(Msg::Page(Some("about".into()))));
    until(&mut h, "the other page", |k| k.site().is_some_and(|o| o.item.as_deref() == Some("about") && o.busy.is_none()));
    calm(&mut h);
    assert_eq!(h.app.site().unwrap().count(), 1, "the change of the first page is kept");
    h.send(on(Msg::Switch(false)));
    calm(&mut h);
    assert!(h.app.site().is_none());
    h.send(on(Msg::Switch(true)));
    calm(&mut h);
    assert_eq!(h.app.site().unwrap().item.as_deref(), Some("about"));
    h.send(on(Msg::Page(None)));
    calm(&mut h);
    assert_eq!(h.app.now().edit.doc.text_of(title), "Mine")
}

#[test]
fn a_page_is_changed_for_a_phone_alone() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    let title = at(&h, "home@0");
    let wide = |h: &Harness<Kalka>, id| h.app.now().canvas.as_ref().unwrap().rect_of(&h.app.now().edit.doc, id).unwrap().w;
    h.app.now_mut().edit.pick([title]);
    calm(&mut h);
    assert!(h.sees("68"));
    let before = wide(&h, title);
    // The third of the strip, before the zoom.
    let (x, y) = at_size(&h, 2);
    h.click(x, y);
    until(&mut h, "the looks of a phone", |k| k.site().is_some_and(|o| o.leaf.sized == Size::Phone && o.looks.is_none()));
    calm(&mut h);
    assert!(wide(&h, title) < 390.0 && before > 500.0, "the rules of the site for a phone hold");
    assert!(h.sees("44"), "the panel says what the phone has");
    assert!(h.app.site_changes().is_empty(), "looking changes nothing: {:?}", h.app.site_changes());
    shot(&mut h, "20-phone");
    h.click_text("44");
    h.type_text("38");
    h.key(Key::Enter, Mods::NONE);
    calm(&mut h);
    let o = h.app.site().unwrap();
    let (size, style) = match &o.leaf.made[..] {
        [m] => match &m.edit.what {
            What::Style { size, style, .. } => (*size, style.clone()),
            w => panic!("{w:?}"),
        },
        all => panic!("{all:?}"),
    };
    assert!(size == Size::Phone && style.contains(&("font-size".into(), "38px".into())), "{style:?}");
    shot(&mut h, "21-phone-changed");
    h.send(on(Msg::Size(Screen::Computer)));
    until(&mut h, "the looks of a computer", |k| k.site().is_some_and(|o| o.leaf.sized == Size::All && o.looks.is_none()));
    calm(&mut h);
    assert!(h.sees("68") && (wide(&h, title) - before).abs() < 1.0, "a computer has what it had");
    shot(&mut h, "22-computer");
    // Undone, it shows where it was; done again too.
    h.send(crate::Msg::Do(crate::Command::Undo));
    calm(&mut h);
    assert!(h.app.site_changes().is_empty() && h.app.site().unwrap().size == Size::Phone);
    h.send(crate::Msg::Do(crate::Command::Redo));
    calm(&mut h);
    assert_eq!(h.app.site().unwrap().count(), 1);
    h.send(on(Msg::Size(Screen::Tablet)));
    calm(&mut h);
    shot(&mut h, "23-tablet");
    h.send(on(Msg::Review(true)));
    h.send(on(Msg::See(0)));
    calm(&mut h);
    assert_eq!(h.app.site().unwrap().size, Size::Phone, "a change is looked at where it shows");
    shot(&mut h, "24-review");
    h.send(on(Msg::Review(false)));
    h.app.now_mut().edit.pick([title]);
    calm(&mut h);
    // The section says what is the phone's own, and gives it back.
    let dot = h.tipped(crate::t("Same as on desktop")).expect("a dot beside the section");
    h.click(dot.x + dot.w / 2.0, dot.y + dot.h / 2.0);
    calm(&mut h);
    shot(&mut h, "25-own");
    h.click_text(crate::t("Font size"));
    calm(&mut h);
    until(&mut h, "its looks", |k| k.site().is_some_and(|o| o.looks.is_none() && o.leaf.fresh == k.now().edit.doc.rev()));
    // The panel reads less often while the computer is busy.
    for _ in 0..50 {
        if h.sees("44") {
            break;
        }
        calm(&mut h)
    }
    assert!(h.app.site_changes().is_empty(), "{:?}", h.app.site_changes());
    assert!(h.sees("44"));
    // The next page is seen as on a phone too, and what is sent leaves the size as it is.
    h.app.now_mut().edit.doc.set_style(title, "color", "#1d4ed8");
    calm(&mut h);
    h.send(on(Msg::Send));
    until(&mut h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.waiting.is_empty()));
    calm(&mut h);
    assert_eq!(super::sizes::at(&h.app.now().edit.doc), Size::Phone);
    assert!(h.app.site_changes().is_empty())
}
/// Where one of the strip of screens is: it stands on the left of the zoom.
fn at_size(h: &Harness<Kalka>, i: usize) -> (f32, f32) {
    let r = h.tipped(Screen::ALL[i].name()).unwrap();
    (r.x + r.w / 2.0, r.y + r.h / 2.0)
}

/// As a person does: by its words, where they are.
pub(super) fn press(h: &mut Harness<Kalka>, words: &'static str) {
    calm(h);
    h.click_text(crate::t(words));
    calm(h)
}
/// Whatever the bar says of the site, in the language with the longest words, it says it inside the window.
#[test]
fn the_bar_of_a_site_stays_in_the_window() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    h.app.own.prefs.set(|p| p.language = "fr".into());
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    h.app.add(Tab::new(d, None));
    opened(&mut h, Bakery::new());
    let title = at(&h, "home@0");
    h.app.now_mut().edit.doc.set_words(title, "Mine");
    for wide in [1440.0, 1080.0, 1000.0, 900.0] {
        // With the three buttons of a Mac, which leave the least room.
        h.host.set_frame_buttons(68.0, 0.0);
        h.size = (wide, 700.0);
        h.send(on(Msg::Review(false)));
        calm(&mut h);
        for (review, words) in [(false, "Review 1 change"), (true, "Keep editing")] {
            h.send(on(Msg::Review(review)));
            calm(&mut h);
            shot(&mut h, &format!("bar-{wide}-{review}"));
            match h.find(crate::t(words)) {
                Some(r) => assert!(r.right() <= wide - 20.0, "{words} ends at {} of {wide}", r.right()),
                None => assert!(review && wide < 1000.0, "no {words} at {wide}"),
            }
        }
    }
    h.app.own.prefs.set(|p| p.language = "en".into())
}
#[test]
fn a_person_finds_the_way_with_the_mouse_alone() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    press(&mut h, "Build");
    press(&mut h, "WordPress");
    assert!(h.sees(crate::t("The address of your WordPress")));
    // The field waits for the address.
    h.type_text("moulin.example");
    assert_eq!(h.app.site().unwrap().typed, "moulin.example");
    press(&mut h, "Design");
    assert!(h.app.site().is_none());
    opened(&mut h, Bakery::new());
    let title = at(&h, "home@0");
    h.app.now_mut().edit.doc.set_words(title, "Mine");
    press(&mut h, "Review 1 change");
    assert!(h.app.reviews() && h.sees(crate::t("Before")) && h.sees(crate::t("After")));
    // The line between both follows the hand.
    let split = h.app.site().unwrap().split;
    let spot = crate::shell::Spots::of(&h.app, (1440.0, 900.0)).stage;
    let (x, y) = (spot.x + spot.w * split, spot.y + spot.h / 2.0);
    h.drag((x, y), (x + 120.0, y));
    calm(&mut h);
    assert!((h.app.site().unwrap().split - split - 120.0 / spot.w).abs() < 0.02, "{} then {}", split, h.app.site().unwrap().split);
    shot(&mut h, "4b-split");
    h.key(Key::Esc, Mods::NONE);
    calm(&mut h);
    assert!(!h.app.reviews(), "Escape goes back to the page");
    // Closed with something to send, it asks.
    h.send(crate::Msg::Do(crate::Command::CloseTab));
    calm(&mut h);
    shot(&mut h, "10-close");
    press(&mut h, "Review them");
    assert!(h.app.reviews());
    press(&mut h, "Send");
    until(&mut h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.waiting.is_empty()));
    press(&mut h, "Put online");
    until(&mut h, "what is online", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.published.is_empty()));
    h.send(crate::Msg::Do(crate::Command::CloseTab));
    calm(&mut h);
    assert!(h.app.tabs.iter().all(|t| t.site.is_none()), "nothing to lose: it closes")
}
/// In a page of a browser, Build shows where it begins and what it takes to use it.
#[test]
fn a_page_of_a_browser_shows_the_door_only() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    calm(&mut h);
    super::peek(&mut h.app, Msg::Switch(true));
    calm(&mut h);
    shot(&mut h, "0b-page");
    assert!(h.app.at_door() && h.sees("Download the app to use Build") && h.sees("Log in"));
    super::peek(&mut h.app, Msg::Pick(Tool::WordPress));
    calm(&mut h);
    assert!(h.sees("Download the app to open your WordPress site") && h.app.site().is_none());
    super::peek(&mut h.app, Msg::Switch(false));
    calm(&mut h);
    assert!(!h.app.at_door())
}
#[test]
fn the_door_asks_only_what_it_needs() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    calm(&mut h);
    shot(&mut h, "0-design");
    h.send(on(Msg::Switch(true)));
    calm(&mut h);
    shot(&mut h, "1-door");
    assert!(h.app.at_door());
    h.app.own.prefs.set(|p| p.websites = vec![moulin(), Website { id: "b".into(), tool: "folder".into(), name: "Portfolio".into(), door: "/Users/sam/Sites/portfolio".into(), ..Website::default() }]);
    calm(&mut h);
    shot(&mut h, "1b-door");
    h.send(on(Msg::Pick(Tool::WordPress)));
    calm(&mut h);
    shot(&mut h, "1c-address");
    h.key(Key::Esc, Mods::NONE);
    calm(&mut h);
    assert_eq!(h.app.site().unwrap().step, Step::Choose);
    // A WordPress without the plugin: the way to it is there.
    let went = Arc::new(std::sync::Mutex::new(vec![]));
    let to = went.clone();
    h.app.browse = Arc::new(move |u| {
        to.lock().unwrap().push(u.to_string());
        true
    });
    let o = h.app.site_mut().unwrap();
    (o.step, o.plugin) = (Step::Plugin, "https://moulin.example/wp-admin/plugin-install.php?tab=upload".into());
    calm(&mut h);
    shot(&mut h, "1c-plugin");
    press(&mut h, "Download the plugin");
    press(&mut h, "Open the plugins page");
    assert_eq!(*went.lock().unwrap(), [kalka_sites::wordpress::PLUGIN, "https://moulin.example/wp-admin/plugin-install.php?tab=upload"]);
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    calm(&mut h);
    // A folder runs its own code: nothing of it does before one says so.
    h.app.site_folder(&std::env::temp_dir());
    calm(&mut h);
    shot(&mut h, "1d-trust");
    assert_eq!(h.app.site().unwrap().step, Step::Trust);
    h.send(on(Msg::Back));
    // Left without a site, nothing of it stays.
    h.send(on(Msg::Switch(false)));
    calm(&mut h);
    assert!(h.app.tabs.iter().all(|t| t.site.is_none()))
}

/// Changes the first big title of the page on screen, sends it, puts it online, then takes it back.
/// Other words, then another colour, in all that says something on the page, one after the other: tells what is refused.
fn each_text(h: &mut Harness<Kalka>) {
    let d = &h.app.now().edit.doc;
    let says = |c: kalka_doc::Id| d.node(c).kind() == kalka_doc::Kind::Text && !d.node(c).text().trim().is_empty();
    let ink = |i: kalka_doc::Id| d.up(i).any(|u| d.node(u).tag() == "svg" || matches!(d.node(u).tag(), "script" | "style" | "noscript" | "template"));
    let all: Vec<_> = d.walk(d.pages()[0].body).filter(|i| says(*i) && !ink(*i)).collect();
    let (mut words, mut looks) = (0, 0);
    for t in &all {
        let d = &h.app.now().edit.doc;
        let (up, was) = (d.parent(*t).unwrap(), d.node(*t).text().trim().to_owned());
        for looked in [false, true] {
            let e = &mut h.app.now_mut().edit;
            e.doc.begin("Trial");
            if looked { e.doc.set_style(up, "color", "#123456") } else { e.doc.set_text(*t, "Kalkaword") }
            e.doc.commit();
            h.send(on(Msg::Review(false)));
            let o = h.app.site().unwrap();
            let good = !o.leaf.plans.is_empty() && o.leaf.plans.iter().all(|p| p.is_ok());
            if !good {
                *(if looked { &mut looks } else { &mut words }) += 1;
                let d = &h.app.now().edit.doc;
                let html: String = d.outer_html(up).chars().take(260).collect();
                eprintln!("NO {} {was:?} {:?} {:?} {html}", if looked { "look" } else { "words" }, o.leaf.plans, o.leaf.made.iter().map(|m| (&m.edit, m.cannot)).collect::<Vec<_>>())
            }
            h.app.now_mut().edit.undo();
            h.send(on(Msg::Review(false)));
        }
    }
    eprintln!("EVERY {} texts, {words} words refused, {looks} looks refused", all.len());
    assert!(h.app.site_changes().is_empty())
}
fn there_and_back(h: &mut Harness<Kalka>, name: &str, new: &str) {
    until(h, "the page", |k| k.site().is_some_and(|o| o.is_ready() && o.leaf.was.is_some() && o.busy.is_none()));
    calm(h);
    assert!(h.app.site_changes().is_empty(), "nothing was changed: {:?}", h.app.site_changes());
    if std::env::var_os("KALKA_EVERY").is_some() {
        each_text(h)
    }
    // The title, or what says the words of KALKA_WORDS: the title of some pages is in several pieces.
    let said = |h: &Harness<Kalka>, words: Option<&str>| {
        let d = &h.app.now().edit.doc;
        let mine = |i: &kalka_doc::Id| d.attr(*i, kalka_doc::Name::of(FROM)) != "" && words.map_or(d.node(*i).tag() == "h1", |w| d.text_of(*i).trim() == w);
        d.walk(d.pages()[0].body).filter(mine).last()
    };
    let asked = std::env::var("KALKA_WORDS").ok();
    let title = said(h, asked.as_deref()).expect("a title");
    let was = h.app.now().edit.doc.text_of(title).trim().to_owned();
    h.app.now_mut().edit.pick([title]);
    calm(h);
    shot(h, &format!("{name}-1-page"));
    h.app.now_mut().edit.doc.set_words(title, new);
    // On a phone it is of another colour.
    h.send(on(Msg::Size(Screen::Phone)));
    calm(h);
    shot(h, &format!("{name}-1b-phone"));
    h.app.now_mut().edit.doc.set_style(title, "color", "#1d4ed8");
    h.app.now_mut().edit.pick([]);
    calm(h);
    assert_eq!(h.app.site_changes().iter().map(|c| c.1).collect::<Vec<_>>(), [true, true], "{:?} {:?}", h.app.site_changes(), h.app.site().unwrap().leaf.plans);
    h.send(on(Msg::Review(true)));
    calm(h);
    shot(h, &format!("{name}-2-review"));
    h.send(on(Msg::Send));
    until(h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && (!o.waiting.is_empty() || !o.published.is_empty() || o.problem.is_some())));
    assert_eq!(h.app.site().unwrap().problem, None);
    calm(h);
    shot(h, &format!("{name}-3-sent"));
    // A folder has no copy to look at first.
    if h.app.site().unwrap().published.is_empty() {
        h.send(on(Msg::Publish))
    }
    until(h, "what is online", |k| k.site().is_some_and(|o| o.busy.is_none() && (!o.published.is_empty() || o.problem.is_some())));
    assert_eq!(h.app.site().unwrap().problem, None);
    calm(h);
    let seen = |h: &Harness<Kalka>, words: &str| said(h, Some(words)).is_some();
    assert!(seen(h, new), "it is on the site");
    let color = |h: &Harness<Kalka>| {
        h.app.now().edit.doc.look(said(h, Some(new)).unwrap(), "color").replace(' ', "").to_lowercase()
    };
    let is_blue = |c: &str| c.contains("1d4ed8") || c.contains("29,78,216");
    until(h, "the looks of a phone", |k| k.site().is_some_and(|o| o.leaf.sized == Size::Phone && o.looks.is_none()));
    assert!(is_blue(&color(h)), "on a phone it is blue: {}", color(h));
    h.send(on(Msg::Size(Screen::Computer)));
    until(h, "the looks of a computer", |k| k.site().is_some_and(|o| o.leaf.sized == Size::All && o.looks.is_none()));
    calm(h);
    assert!(!is_blue(&color(h)), "and not on a computer: {}", color(h));
    shot(h, &format!("{name}-4-online"));
    h.send(on(Msg::Undo));
    until(h, "what was there", |k| k.site().is_some_and(|o| o.busy.is_none() && o.published.is_empty()));
    assert!(seen(h, &was), "it is as it was");
    if super::kinds_of(&h.app.site().unwrap().site).next().is_some() {
        super::shelves::contents_seen(h, name)
    }
}
/// `KALKA_SITE=folder`: a project made with Astro or React, its libraries installed. It is left as it was.
#[test]
fn a_folder_of_this_computer() {
    let (Ok(folder), Some(mut h)) = (std::env::var("KALKA_SITE"), window(1440.0, 900.0)) else { return };
    h.send(on(Msg::Switch(true)));
    h.app.site_folder(std::path::Path::new(&folder));
    h.send(on(Msg::Trust));
    calm(&mut h);
    shot(&mut h, "folder-0-opening");
    there_and_back(&mut h, "folder", "Changed from Kalka");
    let names: std::collections::HashSet<&str> = h.app.site().unwrap().briefs.iter().map(|b| b.title.as_str()).collect();
    assert_eq!(names.len(), h.app.site().unwrap().briefs.len(), "each page has a name of its own: {names:?}")
}
/// `KALKA_PLAYS=folder`: a project made with Astro whose home page is filled by its own scripts, with `kalka-page` beside
/// the program of this trial. The page is there first, then what they put in it, seen from the same place.
#[test]
fn what_the_scripts_of_a_site_draw() {
    let (Ok(folder), Some(mut h)) = (std::env::var("KALKA_PLAYS"), window(1440.0, 900.0)) else { return };
    h.send(on(Msg::Switch(true)));
    h.app.site_folder(std::path::Path::new(&folder));
    h.send(on(Msg::Trust));
    until(&mut h, "the page", |k| k.site().is_some_and(|o| o.is_ready()));
    calm(&mut h);
    let count = |h: &Harness<Kalka>| { let d = &h.app.now().edit.doc; d.walk(d.pages()[0].body).count() };
    let (was, seen) = (count(&h), h.app.now().edit.camera);
    assert!(h.app.site().unwrap().leaf.page.plays && h.app.site().unwrap().busy.is_none(), "one works meanwhile");
    shot(&mut h, "plays-0");
    let start = kalka_here::Instant::now();
    until(&mut h, "what its scripts draw", |k| k.site().is_some_and(|o| o.plays.is_none()));
    calm(&mut h);
    println!("{was} layers, then {} in {:?}", count(&h), start.elapsed());
    assert!(count(&h) > was && h.app.now().edit.camera == seen);
    assert_eq!(h.app.site().unwrap().count(), 0, "it is no change of the site");
    shot(&mut h, "plays-1");
    if let Some(c) = std::env::var("KALKA_NEAR").ok() {
        let n: Vec<f32> = c.split(',').filter_map(|n| n.parse().ok()).collect();
        h.app.now_mut().edit.camera = kalka_canvas::Camera { x: n[0], y: n[1], zoom: n[2] };
        calm(&mut h);
        shot(&mut h, "plays-2")
    }
    // The same page moves in a window of its own, until that is closed.
    h.send(crate::Msg::Do(crate::Command::Play));
    let first = h.app.site().unwrap().window.as_ref().unwrap().1.recv_timeout(std::time::Duration::from_secs(60));
    assert!(matches!(first, Ok(kalka_live::Event::Shown)), "{first:?} at {}", h.app.site().unwrap().leaf.page.read);
    println!("shown");
    kalka_here::thread::sleep(std::time::Duration::from_secs(std::env::var("KALKA_LOOK").ok().and_then(|s| s.parse().ok()).unwrap_or(5)));
    h.frame();
    assert!(h.app.site().unwrap().window.is_some(), "it stays")
}
/// Designs and sites side by side: every name is on one line, and only the tab in front has a ground.
#[test]
fn the_tabs_are_one_row() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    calm(&mut h);
    shot(&mut h, "tabs-1-alone");
    for name in ["Escale", "Moulin"] {
        let mut d = kalka_files::blank();
        d.name = name.into();
        kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
        d.start_history();
        h.app.add(Tab::new(d, None))
    }
    h.app.show_tab(1);
    calm(&mut h);
    shot(&mut h, "tabs-2-design");
    h.send(on(Msg::Switch(true)));
    h.app.site_mut().unwrap().way = Website { id: "1".into(), tool: Tool::Folder.word().into(), name: "atelier".into(), address: String::new(), door: String::new(), place: String::new() };
    calm(&mut h);
    let of_names: Vec<f32> = ["Escale", "Moulin", "atelier"].iter().map(|n| h.find_all(n).into_iter().min_by(|a, b| a.y.total_cmp(&b.y)).unwrap()).map(|r| r.y + r.h / 2.0).collect();
    assert!(of_names.iter().all(|y| (y - of_names[0]).abs() < 0.1), "{of_names:?}");
    shot(&mut h, "tabs-3-build");
    let r = h.find("Escale").unwrap();
    h.move_to(r.x + 4.0, r.y + 4.0);
    h.wait(0.3);
    shot(&mut h, "tabs-4-pointed");
    h.send(crate::Msg::Home(crate::home::Msg::Show(crate::home::Place::Home)));
    h.move_to(700.0, 600.0);
    calm(&mut h);
    shot(&mut h, "tabs-5-home");
}
/// From a site, another tab is for another site; a design is one side away, and each side comes back to its last tab.
#[test]
fn a_new_tab_stays_on_its_side() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    h.send(crate::Msg::Do(crate::Command::New));
    assert!(h.app.site().is_none());
    let designs = h.app.tabs.len();
    h.send(on(Msg::Switch(true)));
    h.app.site_mut().unwrap().step = Step::Ready;
    let first = h.app.tab;
    h.send(crate::Msg::Do(crate::Command::New));
    assert!(h.app.site().is_some_and(|o| o.step == Step::Choose) && h.app.tab != first && h.app.tabs.len() == designs + 2);
    calm(&mut h);
    shot(&mut h, "new-tab");
    h.send(crate::Msg::TopBar(crate::top_bar::Msg::Show(first)));
    h.send(on(Msg::Switch(false)));
    assert!(h.app.site().is_none());
    h.send(on(Msg::Switch(true)));
    assert_eq!(h.app.tab, first)
}
/// `KALKA_DRAWN_FOR=address KALKA_BROWSER=program [KALKA_WAY=page+blank]`: two artboards become two pages of a WordPress
/// of this computer, by the way that is named.
#[test]
fn a_design_sent_to_a_wordpress() {
    let (Ok(at), Ok(browser), Some(mut h)) = (std::env::var("KALKA_DRAWN_FOR"), std::env::var("KALKA_BROWSER"), window(1440.0, 900.0)) else { return };
    h.app.browse = Arc::new(move |page| std::process::Command::new(&browser).arg(page).spawn().is_ok());
    super::send::tests::drawn(&mut h);
    let to = |m| on(Msg::Sends(m));
    use super::send::Msg as Sends;
    h.send(to(Sends::Start));
    calm(&mut h);
    shot(&mut h, "sends-0-door");
    h.send(on(Msg::Pick(Tool::WordPress)));
    h.send(on(Msg::Address(at)));
    h.send(on(Msg::Go));
    filled(&mut h)
}
/// The same, for a project of code: `KALKA_DRAWN_INTO=folder`, left as it was.
#[test]
fn a_design_sent_to_a_project() {
    let (Ok(folder), Some(mut h)) = (std::env::var("KALKA_DRAWN_INTO"), window(1440.0, 900.0)) else { return };
    super::send::tests::drawn(&mut h);
    h.send(on(Msg::Sends(super::send::Msg::Start)));
    calm(&mut h);
    h.app.site_folder(std::path::Path::new(&folder));
    h.send(on(Msg::Trust));
    filled(&mut h);
    if std::env::var("KALKA_KEEP").is_err() {
        h.send(on(Msg::Undo));
        until(&mut h, "what was there", |k| k.site().is_some_and(|o| o.busy.is_none() && o.published.is_empty()));
    }
}
/// The same, for one at GitHub: `KALKA_DRAWN_HUB=127.0.0.1:1234`, the site of `github/hub.mjs`.
#[test]
fn a_design_sent_to_github() {
    let (Ok(hub), Some(mut h)) = (std::env::var("KALKA_DRAWN_HUB"), window(1440.0, 900.0)) else { return };
    super::send::tests::drawn(&mut h);
    h.send(on(Msg::Sends(super::send::Msg::Start)));
    h.send(on(Msg::Pick(Tool::Github)));
    h.send(on(Msg::Address(format!("{hub}/acme/site"))));
    h.send(on(Msg::AppSecret(Hidden("token".into()))));
    h.send(on(Msg::Go));
    filled(&mut h)
}
/// Both artboards on the site that opens, then online.
fn filled(h: &mut Harness<Kalka>) {
    let to = |m| on(Msg::Sends(m));
    use super::send::Msg as Sends;
    // What a project is made with can take minutes to come.
    let is = |k: &Kalka| k.site().is_some_and(|o| o.busy.is_none() && (o.is_ready() || o.problem.is_some()));
    assert!((0..9).any(|_| std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| until(h, "the site", is))).is_ok()));
    until(h, "the page", |k| k.site().is_some_and(|o| o.is_ready() && o.leaf.was.is_some() && o.busy.is_none()));
    calm(h);
    shot(h, "sends-1-waits");
    let ways = h.app.site().unwrap().site.makers.clone();
    let way = std::env::var("KALKA_WAY").ok().map_or(0, |w| ways.iter().position(|x| x.0 == w).unwrap_or_else(|| panic!("{w} in {ways:?}")));
    h.send(to(Sends::New(way)));
    until(h, "both pages", |k| k.sending.is_none());
    until(h, "the first of them", |k| k.site().is_some_and(|o| o.busy.is_none() && o.going.is_none()));
    calm(h);
    shot(h, "sends-2-filled");
    let o = h.app.site().unwrap();
    assert_eq!((o.count(), o.good().len()), (2, 2), "{:?}", h.app.site_changes());
    h.send(on(Msg::Send));
    until(h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && (o.count() == 0 || o.problem.is_some())));
    assert_eq!(h.app.site().unwrap().problem, None);
    calm(h);
    shot(h, "sends-3-sent");
    // A folder has no copy to look at first.
    if h.app.site().unwrap().published.is_empty() {
        h.send(on(Msg::Publish))
    }
    until(h, "what is online", |k| k.site().is_some_and(|o| o.busy.is_none() && (!o.published.is_empty() || o.problem.is_some())));
    assert_eq!(h.app.site().unwrap().problem, None);
    calm(h);
    for b in &h.app.site().unwrap().briefs {
        eprintln!("PAGE {} {}", b.title, b.address)
    }
}
/// `KALKA_WORDPRESS_AT=address KALKA_BROWSER=program`: a WordPress of this computer with the plug-in; the program is
/// given the page to sign in on, and says yes there as a person would.
#[test]
fn a_wordpress_from_its_address() {
    let (Ok(at), Ok(browser), Some(mut h)) = (std::env::var("KALKA_WORDPRESS_AT"), std::env::var("KALKA_BROWSER"), window(1440.0, 900.0)) else { return };
    h.app.browse = Arc::new(move |page| std::process::Command::new(&browser).arg(page).spawn().is_ok());
    h.send(on(Msg::Switch(true)));
    h.send(on(Msg::Pick(Tool::WordPress)));
    h.send(on(Msg::Address(at)));
    h.send(on(Msg::Go));
    there_and_back(&mut h, "wordpress", "Changé depuis Kalka");
    assert_eq!(h.app.own.prefs.websites.len(), 1)
}
/// The same, with `KALKA_HIDES=program`, given the lists its administrator hides from Kalka: nothing for all to show.
#[test]
fn a_wordpress_that_hides_some() {
    let var = std::env::var;
    let (Ok(at), Ok(browser), Ok(hides), Some(mut h)) = (var("KALKA_WORDPRESS_AT"), var("KALKA_BROWSER"), var("KALKA_HIDES"), window(1440.0, 900.0)) else { return };
    let hide = |all: &[&str]| assert!(std::process::Command::new(&hides).args(all).status().unwrap().success());
    hide(&["page"]);
    h.app.browse = Arc::new(move |page| std::process::Command::new(&browser).arg(page).spawn().is_ok());
    h.send(on(Msg::Switch(true)));
    h.send(on(Msg::Pick(Tool::WordPress)));
    h.send(on(Msg::Address(at)));
    h.send(on(Msg::Go));
    until(&mut h, "the page", |k| k.site().is_some_and(|o| o.busy.is_none() && (o.is_ready() || o.problem.is_some())));
    calm(&mut h);
    shot(&mut h, "hides-1-pages");
    let o = h.app.site().unwrap();
    eprintln!("lists: {:?}, pages: {:?}", o.site.lists.iter().map(|l| &l.id).collect::<Vec<_>>(), o.briefs.len());
    assert!(o.problem.is_none() && o.leaf.was.is_some() && o.briefs.is_empty() && h.sees(crate::t("Home page")));
    let still = |k: &Kalka| k.site().is_some_and(|o| o.busy.is_none() && o.contents.listing.is_none() && o.contents.reading.is_none());
    let to = |m| on(Msg::Contents(m));
    h.send(to(super::contents::Msg::List("post".into())));
    until(&mut h, "the articles", still);
    let first = h.app.site().unwrap().contents.rows[0].id.clone();
    // While they are on screen.
    hide(&["page", "post"]);
    h.send(to(super::contents::Msg::Item(Some(first))));
    until(&mut h, "an answer", still);
    calm(&mut h);
    shot(&mut h, "hides-2-meanwhile");
    let said = h.sees(crate::t("An administrator of the site has hidden this from Kalka."));
    hide(&[]);
    assert!(said)
}
/// `KALKA_SHOPIFY_AT=address`: the shop `crates/sites/tests/shopify/shop.mjs` serves on this computer, let in by the
/// two keys of an app as a person gives them.
#[test]
fn a_shopify_from_its_keys() {
    let (Ok(at), Some(mut h)) = (std::env::var("KALKA_SHOPIFY_AT"), window(1440.0, 900.0)) else { return };
    h.send(on(Msg::Switch(true)));
    h.send(on(Msg::Pick(Tool::Shopify)));
    h.send(on(Msg::Address(at.trim_start_matches("http://").into())));
    h.send(on(Msg::AppId("app".into())));
    // A wrong key is said at the door, and keeps what was typed.
    h.send(on(Msg::AppSecret(Hidden("wrong".into()))));
    h.send(on(Msg::Go));
    until(&mut h, "a refusal", |k| k.site().is_some_and(|o| o.busy.is_none()));
    calm(&mut h);
    shot(&mut h, "shopify-0-refused");
    assert_eq!(h.app.site().unwrap().step, Step::Keys);
    assert!(h.app.site().unwrap().problem.is_some() && h.app.own.prefs.websites.is_empty());
    h.send(on(Msg::AppSecret(Hidden("s&cret".into()))));
    h.send(on(Msg::Go));
    until(&mut h, "the shop", |k| k.site().is_some_and(|o| o.busy.is_none() && (o.is_ready() || o.problem.is_some())));
    calm(&mut h);
    assert_eq!(h.app.site().unwrap().problem, None);
    shot(&mut h, "shopify-1-page");
    super::shelves::contents_seen(&mut h, "shopify");
    // Opened again, with the keys the computer kept.
    let way = h.app.own.prefs.websites[0].clone();
    h.send(on(Msg::New));
    h.app.tabs.retain(|t| t.site.as_ref().is_none_or(|o| !o.is_ready()));
    h.app.tab = h.app.tabs.len() - 1;
    h.send(on(Msg::Known(way.id)));
    until(&mut h, "the shop again", |k| k.site().is_some_and(|o| o.busy.is_none() && (o.is_ready() || o.problem.is_some())));
    assert_eq!(h.app.site().unwrap().problem, None)
}
/// The tools that are opened with one key: what each asks, and an address that is another thing.
#[test]
fn each_tool_says_what_it_asks() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    h.send(on(Msg::Switch(true)));
    calm(&mut h);
    shot(&mut h, "0-tools");
    for (m, name) in [(Msg::Pick(Tool::Storyblok), "storyblok"), (Msg::Pick(Tool::Contentful), "contentful"), (Msg::Pick(Tool::Sanity), "sanity"), (Msg::Pick(Tool::Wix), "wix"), (Msg::Pick(Tool::Squarespace), "squarespace"), (Msg::Pick(Tool::Github), "github")] {
        h.send(on(m));
        calm(&mut h);
        shot(&mut h, &format!("1-{name}"));
        h.send(on(Msg::Address("https://".into())));
        h.send(on(Msg::AppSecret(Hidden("key".into()))));
        h.send(on(Msg::Go));
        let o = h.app.site().unwrap();
        assert!(o.problem.is_some() && o.busy.is_none() && o.step == Step::Keys, "{name}");
        calm(&mut h);
        if name == "sanity" {
            shot(&mut h, "1-sanity-no")
        }
        h.send(on(Msg::Back))
    }
}
/// `KALKA_KEYED="storyblok 127.0.0.1:1234/spaces/1 token"`: one of the tools `KALKA_SERVE=1` keeps on this computer, in
/// `crates/sites/tests`, or a project served by `github/hub.mjs`; its key, and the site that shows its contents.
#[test]
fn a_tool_from_its_key() {
    let (Ok(all), Some(mut h)) = (std::env::var("KALKA_KEYED"), window(1440.0, 900.0)) else { return };
    let mut all = all.split(' ').map(String::from);
    let (tool, at, key, shown) = (all.next().unwrap(), all.next().unwrap(), all.next().unwrap(), all.next().unwrap_or_default());
    h.send(on(Msg::Switch(true)));
    h.send(on(Msg::Pick(Tool::of(&tool).unwrap())));
    h.send(on(Msg::Address(at)));
    h.send(on(Msg::Shown(shown)));
    h.send(on(Msg::AppSecret(Hidden("wrong".into()))));
    h.send(on(Msg::Go));
    until(&mut h, "a refusal", |k| k.site().is_some_and(|o| o.busy.is_none()));
    calm(&mut h);
    shot(&mut h, &format!("{tool}-0-refused"));
    let o = h.app.site().unwrap();
    eprintln!("refused: {:?}", o.problem);
    assert!(o.step == Step::Keys && o.problem.is_some() && h.app.own.prefs.websites.is_empty());
    h.send(on(Msg::AppSecret(Hidden(key))));
    h.send(on(Msg::Go));
    calm(&mut h);
    shot(&mut h, &format!("{tool}-0-opening"));
    let there = |k: &Kalka| k.site().is_some_and(|o| o.busy.is_none() && (o.is_ready() || o.problem.is_some() || o.step == Step::Places));
    let long = |h: &mut Harness<Kalka>| (0..60).any(|_| std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| until(h, "the site", there))).is_ok());
    assert!(long(&mut h));
    if h.app.site().unwrap().step == Step::Places {
        calm(&mut h);
        shot(&mut h, &format!("{tool}-0-places"));
        h.send(on(Msg::Place(0)));
        assert!(long(&mut h));
    }
    calm(&mut h);
    let o = h.app.site().unwrap();
    assert_eq!(o.problem, None);
    let drawn = o.leaf.was.is_some();
    if tool == "github" { there_and_back(&mut h, &tool, "Changed from Kalka") } else {
        if drawn {
            shot(&mut h, &format!("{tool}-1-page"))
        }
        super::shelves::contents_seen(&mut h, &tool)
    }
    // Opened again, with the key the computer kept.
    let way = h.app.own.prefs.websites[0].clone();
    assert_eq!(h.app.own.prefs.websites.len(), 1);
    h.send(on(Msg::New));
    h.app.tabs.retain(|t| t.site.as_ref().is_none_or(|o| !o.is_ready()));
    h.app.tab = h.app.tabs.len() - 1;
    calm(&mut h);
    shot(&mut h, &format!("{tool}-9-known"));
    h.send(on(Msg::Known(way.id)));
    assert!(long(&mut h));
    assert_eq!(h.app.site().unwrap().problem, None)
}
/// `KALKA_HUB=127.0.0.1:1234 KALKA_HUB_FILE=src/routes/index.tsx`: the site of `github/hub.mjs`, whose first title is in
/// this file. What waits is found again, thrown away, refused when someone wrote the same words, accepted by someone else.
#[test]
fn a_project_others_work_on_too() {
    let var = std::env::var;
    let (Ok(hub), Ok(file), Some(mut h)) = (var("KALKA_HUB"), var("KALKA_HUB_FILE"), window(1440.0, 900.0)) else { return };
    let ask = |what: &str, body: serde_json::Value| {
        let a = kalka_net::Net::new().send(kalka_net::Ask::new(kalka_net::Verb::POST, format!("http://{hub}/pretend/{what}")).json(&body)).unwrap();
        a.json(1 << 24).unwrap()
    };
    let there = |k: &Kalka| k.site().is_some_and(|o| o.busy.is_none() && (o.is_ready() || o.problem.is_some()));
    let long = |h: &mut Harness<Kalka>| {
        assert!((0..60).any(|_| std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| until(h, "the site", there))).is_ok()));
        calm(h);
        assert_eq!(h.app.site().unwrap().problem, None)
    };
    let title = |h: &Harness<Kalka>| {
        let d = &h.app.now().edit.doc;
        d.walk(d.pages()[0].body).find(|i| d.node(*i).tag() == "h1" && d.attr(*i, kalka_doc::Name::of(FROM)) != "").expect("a title")
    };
    let words = |h: &Harness<Kalka>| h.app.now().edit.doc.text_of(title(h));
    let write = |h: &mut Harness<Kalka>, new: &str| {
        let id = title(h);
        h.app.now_mut().edit.doc.set_words(id, new);
        calm(h);
        h.send(on(Msg::Send));
        until(h, "an answer", |k| k.site().is_some_and(|o| o.busy.is_none()));
        calm(h)
    };
    let again = |h: &mut Harness<Kalka>| {
        let id = h.app.own.prefs.websites[0].id.clone();
        h.send(on(Msg::New));
        h.app.tabs.retain(|t| t.site.as_ref().is_none_or(|o| !o.is_ready()));
        h.app.tab = h.app.tabs.len() - 1;
        h.send(on(Msg::Known(id)));
        long(h)
    };
    h.send(on(Msg::Switch(true)));
    h.send(on(Msg::Pick(Tool::Github)));
    h.send(on(Msg::Address(format!("{hub}/acme/site"))));
    h.send(on(Msg::AppSecret(Hidden("token".into()))));
    h.send(on(Msg::Go));
    long(&mut h);
    let was = words(&h);
    write(&mut h, "Waits there");
    again(&mut h);
    let o = h.app.site().unwrap();
    assert!(o.waiting.len() == 1 && !o.waiting[0].title.is_empty() && words(&h) == "Waits there", "{:?}", o.waiting);
    h.send(on(Msg::Discard));
    until(&mut h, "nothing", |k| k.site().is_some_and(|o| o.busy.is_none()));
    calm(&mut h);
    let o = h.app.site().unwrap();
    assert!(o.problem.is_none() && o.waiting.is_empty() && words(&h) == was, "{:?} {:?}", o.problem, o.waiting);
    assert_eq!(ask("state", serde_json::json!({}))["branches"], serde_json::json!(["main"]));
    // Someone writes the same words before this is sent.
    let now = ask("file", serde_json::json!({ "branch": "main", "file": file }))["text"].as_str().unwrap().to_string();
    ask("commit", serde_json::json!({ "branch": "main", "files": { file.clone(): now.replace(&was, "Theirs") } }));
    write(&mut h, "Mine");
    let o = h.app.site().unwrap();
    assert!(o.problem.is_some() && o.waiting.is_empty() && o.count() == 1 && words(&h) == "Mine", "{:?} {:?} {}", o.problem, o.waiting, o.count());
    eprintln!("said: {:?}", o.problem);
    again(&mut h);
    assert_eq!(words(&h), "Theirs");
    // Then accepts what is proposed, at GitHub.
    write(&mut h, "Mine after theirs");
    assert_eq!(h.app.site().unwrap().problem, None);
    let last = ask("state", serde_json::json!({}))["pulls"].as_array().unwrap().last().unwrap()["number"].clone();
    ask("merge", serde_json::json!({ "number": last }));
    again(&mut h);
    assert!(h.app.site().unwrap().waiting.is_empty() && words(&h) == "Mine after theirs");
    // As it came, for the next trial.
    write(&mut h, &was);
    h.send(on(Msg::Publish));
    until(&mut h, "what is online", |k| k.site().is_some_and(|o| o.busy.is_none()));
    assert_eq!(h.app.site().unwrap().problem, None)
}
/// A folder that holds two sites asks which, and each is known apart.
#[test]
fn a_folder_with_several_sites_asks_which() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    let top = std::env::temp_dir().join(format!("kalka-two-{}", kalka_here::run_number()));
    for (n, name) in [("artifacts/shop", "The shop"), ("artifacts/blog", "The blog")] {
        let at = top.join(n);
        kalka_here::fs::create_dir_all(&at).unwrap();
        kalka_here::fs::write(at.join("package.json"), format!("{{\"name\":\"{name}\",\"devDependencies\":{{\"vite\":\"7\",\"react\":\"19\"}}}}")).unwrap();
        kalka_here::fs::write(at.join("index.html"), "").unwrap()
    }
    h.send(on(Msg::Switch(true)));
    h.app.site_folder(&top);
    h.send(on(Msg::Trust));
    until(&mut h, "the sites", |k| k.site().is_some_and(|o| o.busy.is_none()));
    calm(&mut h);
    shot(&mut h, "1g-two");
    let o = h.app.site().unwrap();
    assert_eq!((o.step, o.places.iter().map(|p| p.0.as_str()).collect::<Vec<_>>()), (Step::Places, vec!["artifacts/blog", "artifacts/shop"]));
    assert!(h.sees("The shop"));
    // The other one is known already: this one gets a room of its own.
    let way = h.app.site().unwrap().way.clone();
    h.app.own.prefs.set(|p| p.websites = vec![Website { place: "artifacts/blog".into(), ..way.clone() }]);
    h.send(on(Msg::Place(1)));
    let o = h.app.site().unwrap();
    assert!(o.way.place == "artifacts/shop" && o.way.id != way.id && o.step == Step::Opening);
    h.send(on(Msg::Back));
    kalka_here::fs::remove_dir_all(&top).unwrap()
}
/// The way in to Webflow, with nothing asked of it.
#[test]
fn one_of_several_sites_is_chosen() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    h.send(on(Msg::Switch(true)));
    h.send(on(Msg::Pick(Tool::Shopify)));
    calm(&mut h);
    shot(&mut h, "1e-shopify");
    h.send(on(Msg::Back));
    let o = h.app.site_mut().unwrap();
    (o.step, o.way) = (Step::Places, super::tools::webflow_way("w".into()));
    o.places = [("a", "Moulin"), ("b", "Portfolio"), ("c", "Atelier Nord")].map(|p| (p.0.into(), p.1.into())).into();
    calm(&mut h);
    shot(&mut h, "1f-webflow");
    assert!(h.sees("Atelier Nord"));
    h.key(Key::Esc, Mods::NONE);
    h.send(on(Msg::Back));
    assert_eq!(h.app.site().unwrap().step, Step::Choose)
}

#[test]
fn the_side_that_is_left_is_drawn_until_it_is_out_of_sight() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    h.moves();
    h.wait(1.0);
    let site = h.app.tab;
    h.send(on(Msg::Switch(false)));
    h.wait(0.2);
    assert!(h.app.site().is_none() && h.app.tabs[site].canvas.is_some(), "its pictures are still seen");
    h.wait(0.6);
    assert!(h.app.tabs[site].canvas.is_none(), "then the graphics card has them back")
}

#[test]
fn a_zoom_goes_there_and_a_hand_stops_it() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    calm(&mut h);
    h.moves();
    h.wait(1.0);
    let zoom = |h: &Harness<Kalka>| h.app.now().edit.camera.zoom;
    let was = zoom(&h);
    h.send(crate::Msg::Do(crate::Command::Zoom200));
    h.wait(0.05);
    assert!(zoom(&h) > was && zoom(&h) < 2.0, "{was} {}", zoom(&h));
    // Asked again on its way, it goes on from where it was going.
    h.send(crate::Msg::Do(crate::Command::ZoomIn));
    h.wait(0.5);
    assert!((zoom(&h) - 4.0).abs() < 1e-3, "{}", zoom(&h));
    h.send(crate::Msg::Do(crate::Command::Zoom50));
    h.wait(0.05);
    h.app.now_mut().edit.camera.pan(10.0, 0.0);
    let left = zoom(&h);
    h.wait(0.5);
    assert_eq!(zoom(&h), left)
}

/// Each thing that comes is told and drawn when it comes, one can stop at any time, and the page waits for nothing.
/// `KALKA_FILM=folder` keeps every image of it.
#[test]
fn a_site_is_drawn_while_it_opens() {
    use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
    let Some(mut h) = window(1440.0, 900.0) else { return };
    h.moves();
    let gate = Arc::new(AtomicUsize::new(0));
    let film = std::env::var("KALKA_FILM").ok();
    let mut n = 0;
    let mut runs = |h: &mut Harness<Kalka>, secs: f64| {
        for _ in 0..(secs * 30.0) as usize {
            kalka_ui::App::woken(&mut h.app, &mut h.host.cx());
            h.wait(1.0 / 30.0);
            if let (Some(to), Some((w, high, p))) = (&film, film.as_ref().and_then(|_| h.pixels())) {
                let rgb = image::DynamicImage::ImageRgba8(image::RgbaImage::from_raw(w, high, p).unwrap()).to_rgb8();
                rgb.save(format!("{to}/{n:04}.png")).unwrap();
                n += 1
            }
        }
    };
    h.app.open_site(moulin(), Box::new(Bakery { gate: Some(gate.clone()), ..Bakery::new() }));
    runs(&mut h, 4.6);
    assert!(h.find(&crate::words::say("Connecting to {0}…", &[&"WordPress"])).is_some() && h.find(crate::t("Stop")).is_some());
    let next = |h: &mut Harness<Kalka>, to: usize, came: fn(&super::Open) -> bool| {
        gate.store(to, SeqCst);
        until(h, "what comes", move |k| k.site().is_some_and(came))
    };
    next(&mut h, 1, |o| o.platform.is_some());
    runs(&mut h, 1.8);
    assert!(h.find(crate::t("Looking for its pages…")).is_some());
    next(&mut h, 2, |o| !o.briefs.is_empty());
    runs(&mut h, 3.0);
    assert!(h.find(crate::t("Bringing its home page…")).is_some());
    next(&mut h, 3, |o| o.is_ready());
    // The page is there at once, whatever is still drawn over it.
    assert!(!h.app.at_door());
    runs(&mut h, 2.4);
}
/// What a reviewer finds is seen on the page of the site, and stays there: beside another page, another tab, the
/// design, and once the page is read again.
#[test]
fn the_notes_of_a_review_are_seen_on_a_site() {
    use kalka_notes::judge::{self, Found, Weight};
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    let page = h.app.now().edit.doc.pages()[0].id.clone();
    let on = |h: &mut Harness<Kalka>, from: &str| {
        let id = at(h, from);
        kalka_notes::Anchor { page: page.clone(), layer: h.app.now_mut().edit.doc.lasting_id(id), x: 0.0, y: 0.0 }
    };
    let (first, second) = (on(&mut h, "home@0"), on(&mut h, "home@5"));
    let files = Arc::as_ptr(&h.app.now().files);
    h.app.beside(files, |d| {
        judge::begin_round(d, "r", first.clone(), vec![first.layer.clone()], "Reviewer", 1);
        let found = |at, problem: &str| Found { at, weight: Weight::Important, problem: problem.into(), fix: "Darker".into() };
        judge::end_round(d, "r", 6.0, "Calm.", vec![found(first, "The title is pale"), found(second, "Too small")], 2);
    });
    calm(&mut h);
    let seen = |h: &Harness<Kalka>| h.sees("6/10") && h.sees("1") && h.sees("2");
    assert!(seen(&h));
    h.click_text("1");
    h.wait(0.2);
    assert!(h.sees("The title is pale"));
    shot(&mut h, "70-review");
    h.key(kalka_ui::Key::Esc, kalka_ui::Mods::NONE);
    h.wait(0.2);
    assert!(!h.sees("The title is pale") && seen(&h));
    assert_eq!(h.app.site().unwrap().count(), 0, "a note is no change of the site");
    // Another page and back, then the design and back.
    h.send(super::view::on(Msg::Page(Some("about".into()))));
    until(&mut h, "the other page", |k| k.site().is_some_and(|o| o.item.as_deref() == Some("about") && o.busy.is_none()));
    calm(&mut h);
    assert!(!seen(&h));
    h.send(super::view::on(Msg::Page(None)));
    until(&mut h, "the first page", |k| k.site().is_some_and(|o| o.item.is_none() && o.busy.is_none()));
    calm(&mut h);
    assert!(seen(&h));
    h.send(super::view::on(Msg::Switch(false)));
    calm(&mut h);
    assert!(!seen(&h));
    h.send(super::view::on(Msg::Switch(true)));
    calm(&mut h);
    assert!(seen(&h));
    // Read again from the site, the layers are new ones.
    let was = at(&h, "home@5");
    super::read(&mut h.app, None);
    until(&mut h, "the page again", |k| k.site().is_some_and(|o| o.going.is_none() && o.busy.is_none()));
    calm(&mut h);
    let d = &h.app.now().edit.doc;
    let all = kalka_notes::threads(d);
    let r = judge::last_round(&all).unwrap();
    assert_eq!(d.by_kalka_id(&r.problems[1].thread.at.layer), Some(at(&h, "home@5")), "{was}");
    assert!(d.by_kalka_id(&r.frames[0]).is_some() && seen(&h));
    // And in the smallest window.
    h.size = (900.0, 560.0);
    calm(&mut h);
    h.click_text("1");
    h.wait(0.3);
    assert!(h.sees("The title is pale") && h.sees("6/10"));
    shot(&mut h, "71-review-small");
}

#[test]
fn a_component_goes_away_and_comes_again_with_what_was_done_around_it() {
    use crate::Command::{Redo, Undo};
    let Some(mut h) = window(1440.0, 900.0) else { return };
    let mut site = Bakery::new();
    site.pieces = Some(false);
    opened(&mut h, site);
    let free = |k: &Kalka| k.site().is_some_and(|o| o.busy.is_none());
    let step = |h: &mut Harness<Kalka>, c| {
        h.send(crate::Msg::Do(c));
        until(h, "the other side", free);
        calm(h)
    };
    let says = |h: &Harness<Kalka>, w: &str| {
        let d = &h.app.now().edit.doc;
        d.text_of(d.pages()[0].body).contains(w)
    };
    let title = |h: &Harness<Kalka>| {
        let d = &h.app.now().edit.doc;
        d.walk(d.pages()[0].body).find(|i| d.node(*i).tag() == "h1").unwrap()
    };
    let words = |h: &mut Harness<Kalka>, w: &str| {
        let t = title(h);
        h.app.now_mut().edit.pick([t]);
        h.app.now_mut().edit.doc.set_words(t, w);
        calm(h)
    };
    words(&mut h, "Before");
    h.send(on(Msg::Pieces(super::pieces::Msg::Put("badge".into()))));
    until(&mut h, "the component", |k| free(k) && k.site().is_some_and(|o| o.leaf.before.is_some()));
    calm(&mut h);
    assert!(says(&h, "New") && says(&h, "Before") && h.app.site_changes().is_empty());
    words(&mut h, "After");
    step(&mut h, Undo);
    assert!(says(&h, "New") && says(&h, "Before"));
    step(&mut h, Undo);
    assert!(!says(&h, "New") && says(&h, "Before") && h.app.site_changes().len() == 1);
    step(&mut h, Undo);
    assert!(says(&h, "Bread worth waking up for") && h.app.site_changes().is_empty() && !h.app.now().edit.doc.can_undo());
    for _ in 0..3 {
        step(&mut h, Redo)
    }
    assert!(says(&h, "New") && says(&h, "After") && !h.app.now().edit.doc.can_redo());
    // What was done since on another page is made of the code with the component in it.
    step(&mut h, Undo);
    let go = |h: &mut Harness<Kalka>, to: Option<&str>| {
        h.send(on(Msg::Page(to.map(String::from))));
        until(h, "the page", |k| free(k) && k.site().is_some_and(|o| o.item.as_deref() == to));
        calm(h)
    };
    go(&mut h, Some("about"));
    words(&mut h, "Elsewhere");
    go(&mut h, None);
    step(&mut h, Undo);
    assert!(says(&h, "New") && h.sees(crate::t("Another page was changed since. Undo that first.")));
    go(&mut h, Some("about"));
    step(&mut h, Undo);
    go(&mut h, None);
    step(&mut h, Undo);
    assert!(!says(&h, "New") && h.app.now().edit.doc.can_redo());
    // Something else instead: it does not come again.
    words(&mut h, "Another way");
    assert!(!h.app.now().edit.doc.can_redo() && h.app.site().unwrap().leaf.after.is_none());
    step(&mut h, Redo);
    assert!(!says(&h, "New") && says(&h, "Another way"))
}

/// `KALKA_SITE=folder of a project KALKA_CARD=words of a card KALKA_PIECE=name`: a card is copied and says something
/// else, then a component of the project is put on the page and gets its words, and all of it is written.
#[test]
fn components_of_a_real_project() {
    let (Ok(folder), Ok(card), Ok(piece)) = (std::env::var("KALKA_SITE"), std::env::var("KALKA_CARD"), std::env::var("KALKA_PIECE")) else { return };
    let dragged = std::env::var("KALKA_DRAG").is_ok();
    let Some(mut h) = window(1440.0, 900.0) else { return };
    h.send(on(Msg::Switch(true)));
    h.app.site_folder(std::path::Path::new(&folder));
    h.send(on(Msg::Trust));
    let quiet = |k: &Kalka| k.site().is_some_and(|o| o.is_ready() && o.leaf.was.is_some() && o.busy.is_none());
    until(&mut h, "the page", quiet);
    calm(&mut h);
    let d = &h.app.now().edit.doc;
    let words = d.walk(d.pages()[0].body).filter(|i| d.text_of(*i).trim() == card).last().expect("the card");
    let whole = d.up(words).find(|u| d.node(*u).tag() == "li");
    if let Some(whole) = whole {
        h.app.now_mut().edit.pick([whole]);
        calm(&mut h);
        h.key(Key::Char('d'), Mods::CMD);
        calm(&mut h);
        let copy = h.app.now().edit.one().expect("the copy");
        let d = &h.app.now().edit.doc;
        let words = d.walk(copy).filter(|i| d.text_of(*i).trim() == card).last().unwrap();
        h.app.now_mut().edit.doc.set_words(words, "Added in Kalka");
        calm(&mut h);
        eprintln!("changes {:?}", h.app.site_changes());
        assert!(h.app.site_changes().iter().all(|c| c.1), "{:?}", h.app.site().unwrap().leaf.plans);
    }
    h.app.panel = Some(crate::rail::Panel::Assets);
    calm(&mut h);
    shot(&mut h, "pieces-1-panel");
    h.size = (900.0, 560.0);
    h.app.own.prefs.set(|p| p.assets_list = true);
    calm(&mut h);
    shot(&mut h, "pieces-1-small");
    h.size = (1440.0, 900.0);
    h.app.own.prefs.set(|p| p.assets_list = false);
    calm(&mut h);
    let before = h.app.now().edit.doc.outer_html(h.app.now().edit.doc.pages()[0].body);
    let r = h.find(&piece).expect("the component in the panel");
    if dragged {
        let onto = {
            let (e, spot) = (&h.app.now().edit, crate::shell::Spots::of(&h.app, (1440.0, 900.0)).stage);
            let c = h.app.now().canvas.as_ref().unwrap();
            let r = e.camera.rect_to_view(e.doc.up(words).find_map(|w| c.rect_of(&e.doc, w)).expect("where it stands"));
            (spot.x + r.x + r.w / 2.0, spot.y + r.y + r.h / 2.0)
        };
        h.drag((r.x + r.w / 2.0, r.y - 20.0), onto)
    } else {
        h.click(r.x + r.w / 2.0, r.y - 20.0);
    }
    until(&mut h, "the component on the page", quiet);
    calm(&mut h);
    shot(&mut h, "pieces-2-placed");
    let o = h.app.site().unwrap();
    assert!(o.problem.is_none() && o.published.is_empty() && !o.waiting.is_empty(), "{:?} {:?}", o.problem, h.app.notice);
    // It goes away, then what was done before it, and all of it comes again.
    let html = |h: &Harness<Kalka>| h.app.now().edit.doc.outer_html(h.app.now().edit.doc.pages()[0].body);
    let placed = html(&h);
    let step = |h: &mut Harness<Kalka>, c| {
        h.send(crate::Msg::Do(c));
        until(h, "the other side", quiet);
        calm(h);
    };
    use crate::Command::{Redo, Undo};
    step(&mut h, Undo);
    let o = h.app.site().unwrap();
    assert!(o.problem.is_none() && o.waiting.is_empty() && html(&h) == before, "{:?} {:?} {:?}", o.problem, o.waiting, h.app.notice);
    assert_eq!((h.app.site_changes().len(), h.app.site_changes().iter().all(|c| c.1)), (whole.is_some() as usize, true), "{:?}", o.leaf.plans);
    shot(&mut h, "pieces-2b-undone");
    if whole.is_some() {
        step(&mut h, Undo);
        step(&mut h, Undo);
        assert!(h.app.site_changes().is_empty() && !h.app.now().edit.doc.can_undo(), "{:?}", h.app.site_changes());
        step(&mut h, Redo);
        step(&mut h, Redo);
    }
    for _ in 0..2 {
        step(&mut h, Redo);
        assert!(html(&h) == placed && !h.app.site().unwrap().waiting.is_empty() && !h.app.now().edit.doc.can_redo());
        step(&mut h, Undo);
        assert!(html(&h) == before);
    }
    step(&mut h, Redo);
    let new = h.app.now().edit.one().expect("the new one is selected");
    let d = &h.app.now().edit.doc;
    let words = d.walk(new).find(|i| d.layers(*i).next().is_none() && !d.text_of(*i).trim().is_empty() && super::changes::words_of(d, *i) != kalka_sites::model::Origin::Unknown).expect("its words");
    h.app.now_mut().edit.doc.set_words(words, "Written in Kalka");
    calm(&mut h);
    eprintln!("changes {:?} {:?}", h.app.site_changes(), h.app.site().unwrap().leaf.plans);
    h.send(on(Msg::Send));
    until(&mut h, "all of it written", quiet);
    calm(&mut h);
    shot(&mut h, "pieces-3-written");
    let o = h.app.site().unwrap();
    assert!(o.problem.is_none() && !o.published.is_empty(), "{:?}", o.problem)
}
/// `KALKA_SECTION_AT=address KALKA_BROWSER=program KALKA_TITLE=page`: a section goes on one page of a WordPress whose
/// template has the title beside the content, and on no other.
#[test]
fn a_section_on_one_page_of_a_wordpress() {
    let var = std::env::var;
    let (Ok(at), Ok(browser), Ok(title), Some(mut h)) = (var("KALKA_SECTION_AT"), var("KALKA_BROWSER"), var("KALKA_TITLE"), window(1440.0, 900.0)) else { return };
    h.app.browse = Arc::new(move |page| std::process::Command::new(&browser).arg(page).spawn().is_ok());
    super::send::tests::drawn(&mut h);
    let id = h.app.now().edit.doc.by_kalka_id("hero").unwrap();
    h.app.now_mut().edit.pick([id]);
    calm(&mut h);
    h.send(on(Msg::Sends(super::send::Msg::Start)));
    h.send(on(Msg::Pick(Tool::WordPress)));
    h.send(on(Msg::Address(at)));
    h.send(on(Msg::Go));
    until(&mut h, "the site", |k| k.site().is_some_and(|o| o.is_ready() && o.leaf.was.is_some() && o.busy.is_none()));
    let item = h.app.site().unwrap().briefs.iter().find(|b| b.title == title).unwrap().id.clone();
    h.send(on(Msg::Page(Some(item.clone()))));
    until(&mut h, "the page", |k| k.site().is_some_and(|o| o.is_ready() && o.leaf.was.is_some() && o.busy.is_none() && o.going.is_none() && o.item.as_deref() == Some(&*item)));
    calm(&mut h);
    h.send(on(Msg::Sends(super::send::Msg::Here)));
    calm(&mut h);
    shot(&mut h, "section-put");
    let l = &h.app.site().unwrap().leaf;
    assert_eq!(l.plans.iter().map(|p| p.as_ref().ok().and_then(|p| p.touches)).collect::<Vec<_>>(), [Some(1)])
}
