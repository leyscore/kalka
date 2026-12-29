// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Real products in a design: one picks a shop and its products in the place of the layers. What
//! reads shops and fills cards is in `kalka-sites`; here, nothing of it runs on the window's thread but the
//! change of the document.
pub(crate) mod thumbs;

use crate::bell::Tone;
use crate::services::{Lost, Reach, Services};
use crate::settings::bricks::{drop, icon_word};
use crate::words::say;
use crate::{Kalka, aside, design, t};
use kalka_doc::Id;
use kalka_edit::Editor;
use kalka_net::Net;
use kalka_prefs::{Link, Shop, ShopKind};
use kalka_sites::{MOST_CARDS, Mcp, Product, Put, Source, Trouble};
use kalka_ui::theme::*;
use kalka_ui::{Field, Icon, Ink, Item, Key, Mods, Press, Ui, bx, txt};
use std::sync::mpsc::Receiver;
use thumbs::Thumbs;

#[derive(Clone, Debug)]
pub enum Msg {
    /// Opens the panel; `true` to add a shop first.
    Open(bool),
    Close,
    /// Asks for the address of another shop, or no more.
    Add(bool),
    Address(String),
    Find,
    Pick(Source),
    /// The lists of the site at Webflow.
    Webflow,
    /// Forgets the shop on screen.
    Forget,
    Again,
    Query(String),
    /// Ticks a product, by its place.
    Tick(usize),
    Put,
    /// The prices of the cards that show products of this shop already.
    Prices,
}

#[derive(Default)]
pub struct State {
    asked: Option<Asked>,
    thumbs: Thumbs,
}
impl State {
    pub fn is_open(&self) -> bool {
        self.asked.is_some()
    }
    pub fn shut(&mut self) {
        self.asked = None;
        self.thumbs.clear()
    }
    /// Before each frame: the products go to the cards selected now.
    pub fn follow(&mut self, tab: u64, e: &Editor) {
        // Those on their way keep the cards they left for.
        let Some(w) = self.asked.as_mut().filter(|w| !w.putting) else { return };
        if (w.tab, &w.picked[..]) != (tab, e.picked()) {
            (w.picked, w.cards) = (e.picked().to_vec(), cards(e));
            if let Some(s) = w.from.as_ref().filter(|_| w.tab != tab) {
                w.there = kalka_sites::from_shop(&e.doc, s)
            }
            w.tab = tab
        }
    }
    pub fn give(&mut self, gpu: &mut kalka_gfx::Gpu) {
        self.thumbs.give(gpu)
    }
}

enum Told {
    Found(Result<Source, Trouble>),
    Lists(Result<Vec<(Source, String)>, Lack>),
    Read(Result<Vec<Product>, Lack>),
    /// Of the products at these places, in the same order; without one when it could not be had.
    Pictures(Vec<usize>, Vec<Option<(String, Vec<u8>)>>),
}
/// Why a tool that takes a sign-in gave nothing.
enum Lack {
    Trouble(Trouble),
    Lost(Lost),
}
impl From<Trouble> for Lack {
    fn from(t: Trouble) -> Lack {
        Lack::Trouble(t)
    }
}

struct Asked {
    /// The document the products are for, and its cards that were picked.
    tab: u64,
    picked: Vec<Id>,
    cards: Vec<Id>,
    adding: bool,
    address: String,
    from: Option<Source>,
    /// The lists of Webflow, once asked for.
    lists: Vec<(Source, String)>,
    all: Vec<Product>,
    read: bool,
    query: String,
    /// In the order they were ticked: it is the one of the design.
    ticked: Vec<usize>,
    /// The cards of the document that show products of this shop.
    there: Vec<(Id, String)>,
    busy: Option<(Net, Receiver<Told>)>,
    putting: bool,
    problem: Option<String>,
    said: Option<String>,
}
impl Drop for Asked {
    fn drop(&mut self) {
        stop(self.busy.take())
    }
}
fn stop(busy: Option<(Net, Receiver<Told>)>) {
    if let Some((net, _)) = busy {
        kalka_here::thread::spawn(move || net.stop());
    }
}

fn webflow(k: &Kalka) -> Option<&Link> {
    k.own.prefs.links.iter().find(|l| l.builder().is_some_and(|b| b.name == "Webflow") && k.own.prefs.link_works(l))
}
fn source(s: &Shop) -> Source {
    match s.kind {
        ShopKind::Shopify => Source::Shopify { shop: s.url.clone() },
        ShopKind::Woo => Source::Woo { shop: s.url.clone() },
    }
}

fn cards(e: &Editor) -> Vec<Id> {
    kalka_sites::spots(&e.doc, e.picked()).iter().map(|s| s.card).collect()
}

pub fn open(k: &mut Kalka, add: bool) {
    if kalka_here::BROWSER {
        return;
    }
    if k.here().next().is_none() {
        return;
    }
    k.settings.close();
    k.turn_aside();
    let e = &mut k.now_mut().edit;
    e.stop();
    let (picked, cards) = (e.picked().to_vec(), cards(e));
    let tab = k.now().care.id;
    k.products.asked = Some(Asked {
        tab, picked, cards, adding: add, address: String::new(), from: None, lists: vec![], all: vec![], read: false, query: String::new(), ticked: vec![], there: vec![], busy: None, putting: false, problem: None, said: None,
    });
    if add {
        return;
    }
    match k.own.prefs.shops.first().map(source) {
        Some(s) => choose(k, s),
        None if webflow(k).is_some() => lists(k),
        None => update(k, Msg::Add(true)),
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    if kalka_here::BROWSER {
        return;
    }
    if let Msg::Open(add) = m {
        return open(k, add);
    }
    let Some(w) = &mut k.products.asked else { return };
    // Once products are on their way into the design, all one can do is give up.
    if w.putting && !matches!(m, Msg::Close) {
        return;
    }
    match m {
        Msg::Open(_) => {}
        Msg::Close => {
            k.pop = None;
            k.products.shut()
        }
        Msg::Add(a) => {
            stop(w.busy.take());
            (w.adding, w.address, w.problem) = (a, String::new(), None);
            k.pop = None;
            // What was being read was left for this.
            if !a && !k.products.asked.as_ref().is_some_and(|w| w.read) {
                update(k, Msg::Again)
            }
        }
        Msg::Address(s) => (w.address, w.problem) = (s, None),
        Msg::Find if w.address.trim().is_empty() || w.busy.is_some() => {}
        Msg::Find if kalka_sites::shop_address(&w.address).is_none() => w.problem = Some(t("This is not the address of a shop. It looks like shop.example.com.").into()),
        Msg::Find => {
            let typed = w.address.clone();
            work(k, move |net| Told::Found(kalka_sites::find_shop(net, &typed)))
        }
        Msg::Pick(s) => choose(k, s),
        Msg::Webflow => lists(k),
        Msg::Again => match w.from.clone() {
            Some(s) => choose(k, s),
            None if webflow(k).is_some() => lists(k),
            None => {}
        },
        Msg::Forget => {
            let gone = w.from.clone();
            k.own.prefs.set(|p| p.shops.retain(|s| Some(source(s)) != gone));
            open(k, false)
        }
        Msg::Query(s) => w.query = s,
        Msg::Tick(i) => {
            w.said = None;
            match w.ticked.iter().position(|t| *t == i) {
                Some(at) => _ = w.ticked.remove(at),
                None if w.ticked.len() < MOST_CARDS => w.ticked.push(i),
                None => w.said = Some(say("{0} products at most go in at once.", &[&MOST_CARDS])),
            }
        }
        Msg::Put => put(k),
        Msg::Prices => prices(k),
    }
}

/// Does this on a thread, with a connection that closing the panel ends.
fn work(k: &mut Kalka, f: impl FnOnce(&Net) -> Told + Send + 'static) {
    let net = Net::new();
    let mine = net.clone();
    let told = k.apart(move || f(&mine));
    if let Some(w) = &mut k.products.asked {
        stop(w.busy.replace((net, told)));
        (w.problem, w.said) = (None, None)
    }
}
/// Reads the products of a shop.
fn choose(k: &mut Kalka, s: Source) {
    k.pop = None;
    let link = webflow(k).cloned();
    let secrets = k.secrets.clone();
    let there = k.products.asked.as_ref().and_then(|w| k.tabs.iter().find(|t| t.care.id == w.tab)).map(|t| kalka_sites::from_shop(&t.edit.doc, &s));
    let Some(w) = &mut k.products.asked else { return };
    (w.from, w.there, w.adding, w.read) = (Some(s.clone()), there.unwrap_or_default(), false, false);
    w.all.clear();
    w.ticked.clear();
    w.query.clear();
    // The next time begins with this one.
    k.own.prefs.set(|p| {
        if let Some(i) = p.shops.iter().position(|o| source(o) == s) {
            p.shops[..=i].rotate_right(1)
        }
    });
    work(k, move |net| {
        let all = match (&s, link) {
            (Source::Webflow { .. }, Some(l)) => session(net, &l, &secrets).and_then(|mut m| kalka_sites::read(net, &s, Some(&mut m)).map_err(|t| over(&l, t))),
            _ => kalka_sites::read(net, &s, None).map_err(Lack::from),
        };
        Told::Read(all)
    })
}
/// Asks Webflow for its lists.
fn lists(k: &mut Kalka) {
    k.pop = None;
    let Some(l) = webflow(k).cloned() else { return };
    let secrets = k.secrets.clone();
    if let Some(w) = &mut k.products.asked {
        (w.from, w.adding, w.read) = (None, false, false);
        w.all.clear();
        w.ticked.clear()
    }
    work(k, move |net| Told::Lists(session(net, &l, &secrets).and_then(|mut m| kalka_sites::lists(&mut m).map_err(|t| over(&l, t)))))
}
fn session(net: &Net, l: &Link, secrets: &crate::secrets::Secrets) -> Result<Mcp, Lack> {
    let (mut all, lost) = Services::one(l, secrets).ready(net);
    match all.pop().map(|s| s.reach) {
        Some(Reach::Web { url, token }) => Mcp::open(net, &url, token).map_err(|t| over(l, t)),
        _ => Err(lost.into_iter().next().map_or(Lack::Trouble(Trouble::Over), Lack::Lost)),
    }
}
fn over(l: &Link, t: Trouble) -> Lack {
    if matches!(t, Trouble::Over) { Lack::Lost(Lost::over(l)) } else { Lack::Trouble(t) }
}

/// The products that go in the design: those ticked, else the first ones for the cards that were picked.
fn chosen(w: &Asked) -> Vec<usize> {
    if !w.ticked.is_empty() {
        return w.ticked.clone();
    }
    shown(w).into_iter().filter(|i| !w.all[*i].sold_out).take(w.cards.len()).collect()
}
fn put(k: &mut Kalka) {
    let Some(w) = k.products.asked.as_mut().filter(|w| w.busy.is_none()) else { return };
    let which = chosen(w);
    let (Some(from), false) = (w.from.clone(), which.is_empty()) else { return };
    w.putting = true;
    let all: Vec<Product> = which.iter().map(|i| w.all[*i].clone()).collect();
    work(k, move |net| {
        // Several at a time: most of it is waiting for the shop.
        let next = std::sync::atomic::AtomicUsize::new(0);
        let made = std::sync::Mutex::new(vec![None; all.len()]);
        kalka_here::thread::scope(|s| {
            for _ in 0..all.len().min(6) {
                s.spawn(|| {
                    while let Some((i, p)) = Some(next.fetch_add(1, std::sync::atomic::Ordering::Relaxed)).and_then(|i| Some((i, all.get(i)?))) {
                        let one = kalka_sites::picture(net, p, &from, 1200).ok().and_then(|b| design::pictures::named(b).ok());
                        if let Ok(mut m) = made.lock() {
                            m[i] = one
                        }
                    }
                });
            }
        });
        Told::Pictures(which, made.into_inner().unwrap_or_default())
    })
}
/// The pictures are here: the design takes the products, in one step of undo.
fn place(k: &mut Kalka, which: Vec<usize>, pictures: Vec<Option<(String, Vec<u8>)>>) {
    let Some(w) = k.products.asked.take() else { return };
    k.products.thumbs.clear();
    let (Some(from), Some(t)) = (&w.from, k.tabs.iter_mut().find(|t| t.care.id == w.tab)) else { return };
    let missing = which.iter().zip(&pictures).filter(|(i, p)| p.is_none() && !w.all[**i].picture.is_empty()).count();
    let puts: Vec<Put> = which
        .iter()
        .zip(pictures)
        .map(|(i, p)| Put {
            product: &w.all[*i],
            picture: p.map(|(name, bytes)| {
                t.files.add(&name, &bytes);
                format!("../{name}")
            }),
        })
        .collect();
    let e = &mut t.edit;
    e.stop();
    // An agent may have worked meanwhile.
    let had = !w.cards.is_empty();
    let cards: Vec<Id> = w.cards.iter().copied().filter(|c| e.doc.has(*c) && e.doc.page_of(*c).is_some()).collect();
    if had && cards.is_empty() {
        return k.notice = Some(crate::t("The cards that were selected are no longer there.").into());
    }
    let page = e.doc.page_of(e.body()).unwrap_or(0);
    e.doc.begin("Products");
    let made = kalka_sites::fill(&mut e.doc, page, &cards, &puts, from);
    e.doc.commit();
    // A new artboard is picked whole, to be moved.
    let new = made.first().and_then(|c| e.doc.artboard_of(*c)).filter(|_| !had);
    e.pick(new.map_or(made, |b| vec![b]));
    t.look = true;
    if missing > 0 {
        k.say_and_keep(Tone::Hint, say("Pictures that could not be downloaded: {0}.", &[&missing]))
    }
}
fn prices(k: &mut Kalka) {
    let Some(w) = k.products.asked.as_mut().filter(|w| w.busy.is_none() && w.read) else { return };
    let (Some(from), Some(t)) = (&w.from, k.tabs.iter_mut().find(|t| t.care.id == w.tab)) else { return };
    let e = &mut t.edit;
    e.stop();
    let (mut done, mut gone) = (0, 0);
    e.doc.begin("Prices");
    for (card, id) in kalka_sites::from_shop(&e.doc, from) {
        match w.all.iter().find(|p| p.id == id) {
            Some(p) => {
                kalka_sites::price_again(&mut e.doc, card, p);
                done += 1
            }
            None => gone += 1,
        }
    }
    e.doc.commit();
    w.said = Some(if gone > 0 { say("Prices up to date: {0}. No longer in the shop: {1}.", &[&done, &gone]) } else { say("Prices up to date: {0}.", &[&done]) })
}

pub fn woken(k: &mut Kalka) {
    let Some(w) = &mut k.products.asked else { return };
    let Some(told) = w.busy.as_ref().and_then(|b| b.1.try_recv().ok()) else { return };
    w.busy = None;
    match told {
        Told::Found(Ok(s)) => {
            let shop = match &s {
                Source::Shopify { shop } => Shop { url: shop.clone(), kind: ShopKind::Shopify },
                Source::Woo { shop } => Shop { url: shop.clone(), kind: ShopKind::Woo },
                Source::Webflow { .. } => return,
            };
            k.own.prefs.set(|p| {
                p.shops.retain(|o| *o != shop);
                p.shops.insert(0, shop)
            });
            choose(k, s)
        }
        Told::Found(Err(e)) => w.problem = Some(why(e)),
        Told::Lists(Ok(all)) => {
            w.lists = all;
            match w.lists.first().map(|l| l.0.clone()) {
                Some(s) => choose(k, s),
                None => w.problem = Some(t("There is no list on your sites at Webflow yet.").into()),
            }
        }
        Told::Read(Ok(all)) => (w.all, w.read) = (all, true),
        Told::Lists(Err(e)) | Told::Read(Err(e)) => match e {
            Lack::Trouble(e) => w.problem = Some(why(e)),
            Lack::Lost(l) => {
                w.problem = Some(l.why.clone());
                k.lost(l)
            }
        },
        Told::Pictures(which, all) => place(k, which, all),
    }
}
fn why(e: Trouble) -> String {
    match e {
        Trouble::NoShop => t("No open shop answers here. Kalka reads shops made with Shopify, or with WooCommerce on WordPress, that any visitor can see.").into(),
        Trouble::Over => t("Sign in again: this server ended your session.").into(),
        Trouble::Said(s) if s.is_empty() => t("The service gave no answer. Try again in a moment.").into(),
        Trouble::Said(s) | Trouble::Refused(_, s) => s,
        Trouble::Net(e) => crate::words::why(&e.to_string()),
    }
}

// ---- the panel

fn on(m: Msg) -> crate::Msg {
    crate::Msg::Products(m)
}
/// The places of the products that hold what is typed.
fn shown(w: &Asked) -> Vec<usize> {
    let q = w.query.trim().to_lowercase();
    (0..w.all.len()).filter(|i| q.is_empty() || w.all[*i].title.to_lowercase().contains(&q)).collect()
}
/// What a shop is called in the list of shops.
fn name_of<'a>(k: &'a Kalka, w: &'a Asked, s: &Source) -> &'a str {
    let list = w.lists.iter().find(|l| l.0 == *s).map(|l| l.1.as_str());
    list.or_else(|| k.own.prefs.shops.iter().find(|o| source(o) == *s).map(Shop::name)).unwrap_or("Webflow")
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(w) = &k.products.asked else { return };
    if w.adding {
        return add(k, w, ui);
    }
    let many = chosen(w).len();
    let ready = many > 0 && w.read && !w.putting;
    let hint = match &w.said {
        Some(s) => s.clone(),
        None if w.cards.len() == 1 => t("The card you selected is copied for each product. It keeps its look.").into(),
        None if w.cards.is_empty() => t("Tick some products to make cards. To fill yours, select them first.").into(),
        None => say("They go in the {0} cards you selected, which keep their look.", &[&w.cards.len()]),
    };
    let words = match many {
        _ if w.putting => t("Adding…").to_string(),
        0 => t("Add products").into(),
        1 => t("Add 1 product").into(),
        n => say("Add {0} products", &[&n]),
    };
    let go = Press::new(words, on(Msg::Put)).off((!ready).then_some(hint.as_str()));
    let body = |ui: &mut Ui<'a, crate::Msg>| {
        bar(k, w, ui);
        list(k, w, ui);
        if !w.there.is_empty() && w.read && w.said.is_none() {
            icon_word(ui, Icon::Refresh, "Update the prices already in this document", INK, on(Msg::Prices))
        }
    };
    aside::view(ui, t("Products"), on(Msg::Close), body, w.said.as_deref().unwrap_or(""), Some(go))
}

/// Where a shop is given by its address.
fn add<'a>(k: &'a Kalka, w: &'a Asked, ui: &mut Ui<'a, crate::Msg>) {
    let more = !k.own.prefs.shops.is_empty() || webflow(k).is_some();
    let back = on(if more { Msg::Add(false) } else { Msg::Close });
    let esc = back.clone();
    let body = |ui: &mut Ui<'a, crate::Msg>| {
        ui.row("address", bx().fill_w().h(32.0).mid().pad_xy(12.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.field("f", &w.address, Field::new(txt(13.0)).hint("shop.example.com").auto().at(bx().fill())).on_text(|s| on(Msg::Address(s))).on_key(Key::Enter, Mods::NONE, on(Msg::Find)).on_key(Key::Esc, Mods::NONE, esc);
        });
        match &w.problem {
            Some(p) => ui.text(p.clone(), txt(13.0).color(DANGER).line(18.0).wrap().fill()),
            None => ui.text("Shopify, WooCommerce", txt(13.0).color(INK_MUTED).fill()).tip(t("Shopify, or WordPress with WooCommerce. Kalka reads what any visitor sees: names, pictures and prices. It changes nothing in your shop."), ""),
        };
        ui.foot(0.0, vec![Press::new(t(if w.busy.is_some() { "Looking…" } else { "Connect" }), on(Msg::Find)).strong()]);
    };
    aside::view(ui, t("Connect your shop"), back, body, "", None)
}

/// Which shop, and what is looked for in it.
fn bar<'a>(k: &'a Kalka, w: &'a Asked, ui: &mut Ui<'a, crate::Msg>) {
    ui.col("bar", bx().fill_w().gap(6.0), |ui| {
        let name = w.from.as_ref().map_or("Webflow", |s| name_of(k, w, s));
        drop(ui, k, "shop", name, 0.0, || {
            let item = |s: Source, name: &str| Item::new(name, on(Msg::Pick(s.clone()))).on(w.from.as_ref() == Some(&s));
            let mut all: Vec<Item<crate::Msg>> = k.own.prefs.shops.iter().map(|s| item(source(s), s.name())).collect();
            match webflow(k) {
                Some(_) if w.lists.is_empty() => all.push(Item::new("Webflow", on(Msg::Webflow)).on(w.from.is_none())),
                Some(_) => all.extend(w.lists.iter().map(|(s, n)| item(s.clone(), n))),
                None => {}
            }
            all.push(Item::LINE);
            all.push(Item::new(t("Connect another shop…"), on(Msg::Add(true))));
            if matches!(w.from, Some(Source::Shopify { .. } | Source::Woo { .. })) {
                all.push(Item::new(t("Forget this shop"), on(Msg::Forget)))
            }
            all
        });
        ui.row("find", bx().fill_w().h(28.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD), |ui| {
            ui.icon(Icon::Search, 14.0, INK_FAINT);
            ui.field("q", &w.query, Field::new(txt(13.0)).hint(t("Search products")).auto().at(bx().fill())).on_text(|s| on(Msg::Query(s))).on_key(Key::Esc, Mods::NONE, on(Msg::Close));
        });
    });
}

const ROW: f32 = 56.0;
fn list<'a>(k: &'a Kalka, w: &'a Asked, ui: &mut Ui<'a, crate::Msg>) {
    let quiet = txt(13.0).color(INK_MUTED);
    let all = shown(w);
    let around = bx().fill().clip();
    let Some(from) = w.from.as_ref().filter(|_| !all.is_empty()) else {
        ui.col("none", around.center().gap(12.0), |ui| {
            let words = match &w.problem {
                Some(p) => p.as_str(),
                None if !w.read => t("Reading your products…"),
                None if w.all.is_empty() => t("There is no product here yet."),
                None => t("No product has that name."),
            };
            ui.col("words", bx().fill_w().center(), |ui| {
                ui.text(words, quiet.line(18.0).wrap().center());
            });
            if w.problem.is_some() {
                ui.text_button("again", t("Try again"), false, on(Msg::Again));
            }
        });
        return;
    };
    // Another search begins at its top.
    let ticket = w.query.bytes().fold(w.all.len() as u64, |h, b| h.wrapping_mul(31).wrapping_add(b as u64));
    ui.list("all", around, all.len(), ROW, Some((0, ticket)), |ui, i| {
        let (at, p) = (all[i], &w.all[all[i]]);
        let is_on = w.ticked.contains(&at);
        ui.row(&p.id, bx().fill_w().h(ROW).mid().gap(10.0).pad_xy(8.0, 0.0).round(8.0).bg(if is_on { FIELD } else { Ink::CLEAR }).hover(FIELD), |ui| {
            let (bg, line) = if is_on { (ACCENT, ACCENT) } else { (Ink::CLEAR, INK.fade(0.25)) };
            ui.row("box", bx().size(16.0, 16.0).center().round(4.0).bg(bg).border(line), |ui| {
                if is_on {
                    ui.icon(Icon::Tick, 12.0, Ink::WHITE);
                }
            });
            match k.products.thumbs.of(p, from, k) {
                Some(pic) => _ = ui.image("picture", bx().size(40.0, 40.0), pic, 6.0),
                None => _ = ui.rect("picture", bx().size(40.0, 40.0).round(6.0).bg(PILL)),
            }
            ui.col("words", bx().fill_w().gap(2.0), |ui| {
                ui.text(&*p.title, txt(13.0).medium().line(18.0).fill());
                ui.row("price", bx().fill_w().mid().gap(6.0), |ui| {
                    if let Some(m) = &p.price {
                        ui.text(m.shown(""), quiet.line(18.0));
                    }
                    if let Some(m) = &p.was {
                        ui.text(m.shown(""), quiet.color(INK_FAINT).line(18.0).strike());
                    }
                    if p.sold_out {
                        ui.push();
                        ui.text(t("Sold out"), txt(12.0).color(INK_FAINT));
                    }
                });
            });
        })
        .on_click(on(Msg::Tick(at)));
    });
}
