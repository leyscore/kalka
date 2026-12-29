// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! MCP: the services the person's agents can call, and the panel that sets one.
use super::brain_marks::library;
use super::bricks::{column, drop, field, hint, icon_word, line_button, side_and};
use super::key_window::Hidden;
use super::msg;
use crate::{Kalka, services, t};
use kalka_net::{Ask, Net, sign_in};
use kalka_prefs::{Auth, BUILDERS, LIBRARIES, Library, Link, ShopKind, TOOLS, command_words, link_address, variables_of};
use kalka_ui::theme::*;
use kalka_ui::{Field, Icon, Item, Key, Mods, Ui, bx, txt};
use serde_json::json;
use std::collections::HashMap;
use std::sync::mpsc::Receiver;
use std::time::Duration;

#[derive(Clone, Debug)]
pub enum Msg {
    /// Looks for a service by its name.
    Find(String),
    /// Connects this one of those the public directory gave.
    Take(usize),
    /// Connects one Kalka knows, by its name.
    Connect(&'static str),
    /// The library agents look in first.
    First(&'static str),
    Turn(String),
    SignIn(String),
    /// The person does not wait for their browser any more.
    GiveUp,
    Add,
    Edit(String),
    Close,
    Name(String),
    /// A program of this computer, not a server of the web.
    Here(bool),
    Place(String),
    Auth(Auth),
    Key(Hidden),
    Save,
    SignOut,
    More,
    /// Asks before it deletes, or not any more.
    Drop(bool),
    Dropped,
}
pub(super) fn on(m: Msg) -> crate::Msg {
    msg(super::Msg::Link(m))
}

#[derive(Clone, Copy, PartialEq)]
enum At {
    Name,
    Place,
    Key,
    All,
}
pub struct Form {
    link: Link,
    here: bool,
    key: Hidden,
    wrong: Option<(At, String)>,
    dropping: bool,
    /// What only a program reads of a service Kalka knows.
    more: bool,
    /// The key is being written or forgotten; then this happens to the service.
    busy: Option<(Change, Receiver<Result<(), String>>)>,
}
enum Change {
    /// Whether its key is there, and whether the browser opens for one.
    Keep { link: Link, there: bool, enter: bool },
    Forget(String),
}
/// A sign-in in the browser.
struct Trip {
    id: String,
    net: Net,
    /// Whether it gave a key: it may ask for none.
    told: Receiver<Result<bool, String>>,
    /// Nothing says yet that it wants one.
    knocks: bool,
}
impl Drop for Trip {
    fn drop(&mut self) {
        let net = self.net.clone();
        kalka_here::thread::spawn(move || net.stop());
    }
}

#[derive(Default)]
pub struct State {
    pub form: Option<Form>,
    trip: Option<Trip>,
    pub market: super::market::State,
    /// Why a service could not be called or signed in to, by its `id`.
    pub wrong: HashMap<String, String>,
}

pub fn update(k: &mut Kalka, m: Msg) {
    let s = &mut k.settings.links;
    match m {
        Msg::Find(words) => super::market::find(k, words),
        Msg::Take(i) => {
            let Some(l) = super::market::taken(k, i).map(|l| Link { id: fresh(k), ..l }) else { return };
            k.own.prefs.set(|p| p.links.push(l.clone()));
            if l.auth == Auth::Browser { begin(k, &l.id, true) } else { k.settings.links.form = Some(form(l)) }
        }
        Msg::Connect(name) => {
            let Some(l) = LIBRARIES.iter().chain(TOOLS).chain(BUILDERS).find(|l| l.name == name) else { return };
            let of = |l: &Link| known(l).is_some_and(|b| b.name == name);
            if !k.own.prefs.links.iter().any(of) {
                let new = Link { id: fresh(k), name: l.name.into(), url: l.url.into(), auth: l.auth, ..Link::default() };
                k.own.prefs.set(|p| p.links.push(new))
            }
            k.own.prefs.set(|p| p.links.iter_mut().filter(|l| of(l)).for_each(|l| l.on = true));
            let Some(l) = k.own.prefs.links.iter().find(|l| of(l)).cloned() else { return };
            match l.auth {
                _ if k.own.prefs.link_works(&l) => {}
                Auth::Browser => begin(k, &l.id, false),
                // Its key is what is missing.
                _ => k.settings.links.form = Some(Form { more: true, ..form(l) }),
            }
        }
        Msg::First(name) => {
            k.pop = None;
            k.own.prefs.set(|p| p.first_library = name.into())
        }
        Msg::Turn(id) => k.own.prefs.set(|p| p.links.iter_mut().filter(|l| l.id == id).for_each(|l| l.on = !l.on)),
        Msg::SignIn(id) => begin(k, &id, false),
        Msg::GiveUp => s.trip = None,
        Msg::Add => s.form = Some(form(Link::default())),
        Msg::Edit(id) => s.form = k.own.prefs.links.iter().find(|l| l.id == id).cloned().map(form),
        m => {
            let Some(f) = s.form.as_mut().filter(|f| f.busy.is_none()) else { return };
            match m {
                Msg::Close => return s.form = None,
                Msg::Save => return save(k),
                Msg::Drop(d) => return f.dropping = d,
                Msg::More => return f.more = !f.more,
                Msg::Dropped => {
                    let l = f.link.clone();
                    return keep(k, l.key_name(), Some(None), Change::Forget(l.id));
                }
                Msg::SignOut => {
                    let id = &f.link.id;
                    // As it was before what is typed here.
                    let Some(l) = k.own.prefs.links.iter().find(|l| l.id == *id).cloned() else { return };
                    return keep(k, l.key_name(), Some(None), Change::Keep { link: l, there: false, enter: false });
                }
                Msg::Name(n) => f.link.name = n,
                Msg::Place(p) if f.here => f.link.command = p,
                Msg::Place(p) => f.link.url = p,
                Msg::Key(h) => f.key = h,
                Msg::Auth(a) => (f.link.auth, f.key) = (a, Hidden::default()),
                Msg::Here(h) if h != f.here => (f.here, f.link.auth, f.key) = (h, Auth::None, Hidden::default()),
                _ => {}
            }
            f.wrong = None
        }
    }
}
fn form(link: Link) -> Form {
    Form { here: !link.command.is_empty(), link, key: Hidden::default(), wrong: None, dropping: false, more: false, busy: None }
}
/// From the clock, so that a new service does not take the key of one removed.
fn fresh(k: &Kalka) -> String {
    let last = k.own.prefs.links.iter().filter_map(|l| l.id.parse::<u64>().ok()).max();
    last.map_or(0, |n| n + 1).max(crate::state::now().max(0) as u64).to_string()
}
/// The key kept for a service is for what it was then: it is not sent to another address, nor given to
/// another program.
fn has_key(k: &Kalka, l: &Link) -> bool {
    let same = |o: &Link| o.id == l.id && o.auth == l.auth && o.url == l.url.trim() && o.command == l.command.trim();
    k.has_key(&l.key_name()) && k.own.prefs.links.iter().any(same)
}

fn save(k: &mut Kalka) {
    let Some(f) = &k.settings.links.form else { return };
    let mut l = f.link.clone();
    for s in [&mut l.name, &mut l.url, &mut l.command] {
        *s = s.trim().into()
    }
    if f.here { l.url.clear() } else { l.command.clear() }
    let there = has_key(k, &l);
    let key = f.key.0.trim();
    let same = |a: &str| a.to_lowercase() == l.name.to_lowercase();
    let taken = same("kalka") || k.own.prefs.links.iter().any(|o| o.id != l.id && same(&o.name));
    let wrong = if l.name.is_empty() {
        Some((At::Name, "This field can’t be empty."))
    } else if taken || l.name.chars().count() > 80 {
        Some((At::Name, "Another service has this name, or it is too long: 80 characters at most, and not kalka."))
    } else if !f.here && link_address(&l.url).is_none() {
        Some((At::Place, ADDRESS))
    } else if f.here && command_words(&l.command).is_none() {
        Some((At::Place, COMMAND))
    } else if key.is_empty() && !there && matches!(l.auth, Auth::Token | Auth::Env) {
        Some((At::Key, "This field can’t be empty."))
    } else if l.auth == Auth::Token && key.contains(|c: char| c.is_whitespace() || c.is_control()) {
        Some((At::Key, "There is a space or a line break in it."))
    } else if l.auth == Auth::Env && variables_of(key).is_none() {
        Some((At::Key, "One of the lines is not KEY=value."))
    } else {
        None
    };
    if let Some((at, why)) = wrong {
        return say(k, at, t(why).into());
    }
    if l.id.is_empty() {
        l.id = fresh(k)
    }
    let write = match key {
        "" if there || !k.has_key(&l.key_name()) => None,
        "" => Some(None),
        key => Some(Some(key.to_string())),
    };
    let name = l.key_name();
    let there = there || !key.is_empty();
    let enter = l.auth == Auth::Browser && !there;
    keep(k, name, write, Change::Keep { link: l, there, enter })
}
fn say(k: &mut Kalka, at: At, why: String) {
    if let Some(f) = &mut k.settings.links.form {
        f.wrong = Some((at, why))
    }
}
/// Does this once the key is written: `None` leaves the one there is, `Some(None)` forgets it.
fn keep(k: &mut Kalka, name: String, key: Option<Option<String>>, c: Change) {
    let secrets = k.secrets.clone();
    let told = k.apart(move || key.map_or(Ok(()), |key| secrets.write(&name, key.as_deref())).map_err(|e| e.to_string()));
    if let Some(f) = &mut k.settings.links.form {
        (f.busy, f.wrong) = (Some((c, told)), None)
    }
}

/// Whether a server lets anyone in. A refusal says that it wants a key.
fn is_open(net: &Net, url: &str) -> Result<bool, String> {
    let hello = json!({ "jsonrpc": "2.0", "id": 1, "method": "initialize", "params": { "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "Kalka", "version": env!("CARGO_PKG_VERSION") } } });
    let ask = Ask::post(url).header("accept", "application/json, text/event-stream").json(&hello).stays().silence(Duration::from_secs(15));
    net.send(ask).map(|a| (200..300).contains(&a.status())).map_err(|e| e.to_string())
}
/// Opens the browser for a service, and waits for its key on a thread. `knocks`: only if it wants one.
fn begin(k: &mut Kalka, id: &str, knocks: bool) {
    let Some(l) = k.own.prefs.links.iter().find(|l| l.id == id) else { return };
    let (url, name) = (l.url.clone(), l.key_name());
    let (net, browse, secrets) = (Net::new(), k.browse.clone(), k.secrets.clone());
    let (mine, last) = (net.clone(), services::last_page());
    let told = k.apart(move || {
        if knocks && is_open(&mine, &url)? {
            return Ok(false);
        }
        let mut shown = true;
        let pass = sign_in(&mine, &url, last, |page| {
            shown = browse(&page);
            if !shown {
                mine.stop()
            }
        });
        match pass {
            _ if !shown => Err(t("Your browser could not be opened.").into()),
            Ok(p) => secrets.write(&name, Some(&p.written())).map(|()| true).map_err(|e| e.to_string()),
            Err(e) => Err(services::why(e)),
        }
    });
    let s = &mut k.settings.links;
    s.wrong.remove(id);
    s.trip = Some(Trip { id: id.into(), net, told, knocks })
}

pub fn woken(k: &mut Kalka) {
    super::market::woken(k);
    let s = &mut k.settings.links;
    if let Some(said) = s.trip.as_ref().and_then(|t| t.told.try_recv().ok())
        && let Some(id) = s.trip.take().map(|t| t.id.clone())
    {
        match said {
            Err(why) => _ = s.wrong.insert(id, crate::words::why(&why)),
            Ok(false) => k.own.prefs.set(|p| p.links.iter_mut().filter(|l| l.id == id).for_each(|l| l.auth = Auth::None)),
            Ok(true) => k.own.prefs.set(|p| {
                let name = p.links.iter().find(|l| l.id == id).map(Link::key_name);
                p.keys.extend(name.filter(|n| !p.keys.contains(n)))
            }),
        }
    }
    let s = &mut k.settings.links;
    let Some(f) = &mut s.form else { return };
    let Some(done) = f.busy.as_ref().and_then(|b| b.1.try_recv().ok()) else { return };
    let Some((change, _)) = f.busy.take() else { return };
    if let Err(e) = done {
        return say(k, At::All, e);
    }
    s.form = None;
    let (Change::Keep { link: Link { id, .. }, .. } | Change::Forget(id)) = &change;
    s.wrong.remove(id);
    s.trip.take_if(|t| t.id == *id);
    let next = if let Change::Keep { link, enter: true, .. } = &change { Some(link.id.clone()) } else { None };
    k.own.prefs.set(|p| match change {
        Change::Forget(id) => {
            p.keys.retain(|n| *n != format!("link-{id}"));
            p.links.retain(|l| l.id != id)
        }
        Change::Keep { link: l, there, .. } => {
            let name = l.key_name();
            p.keys.retain(|n| *n != name);
            if there {
                p.keys.push(name)
            }
            match p.links.iter_mut().find(|o| o.id == l.id) {
                Some(o) => *o = l,
                None => p.links.push(l),
            }
        }
    });
    // What the person set is a service one signs in to: that is what comes next.
    if let Some(id) = next {
        begin(k, &id, false)
    }
}

impl Kalka {
    pub(super) fn is_finding_services(&self) -> bool {
        !self.settings.links.market.words.trim().is_empty()
    }
}

/// How large the logo of a service is, in the list and in its panel.
pub(crate) const LOGO: f32 = 40.0;

/// What the agent is connected to, then what it can be connected to, each by its logo.
pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    ui.col("find", bx().fill_w().pads(8.0, 0.0, 8.0, 28.0), |ui| super::market::field(k, ui));
    if k.is_finding_services() {
        let known = LIBRARIES.iter().chain(TOOLS).chain(BUILDERS);
        return super::market::found(k, ui, known.collect());
    }
    let p = &k.own.prefs;
    let shops = |kind| p.shops.iter().filter(|s| s.kind == kind).map(|s| s.name()).collect::<Vec<_>>();
    let kinds = [("Shopify", ShopKind::Shopify), ("WordPress", ShopKind::Woo)];
    let (mine, others): (Vec<_>, Vec<_>) = kinds.iter().map(|(name, kind)| (*name, *kind, shops(*kind))).partition(|s| !s.2.is_empty());
    let known_ones = || LIBRARIES.iter().chain(TOOLS).chain(BUILDERS);
    let of = |b: &Library| p.links.iter().find(|l| known(l).is_some_and(|o| o.name == b.name));

    ui.col("mine", bx().fill_w().gap(4.0).pads(0.0, 0.0, 0.0, 32.0), |ui| {
        title(ui, "Connected", "");
        if p.links.is_empty() && mine.is_empty() {
            nothing(ui, "Nothing yet", "Your agent draws from what it knows. Give it real screens to study, or your own contents.")
        }
        for l in known_ones().filter_map(of) {
            linked(k, ui, l)
        }
        for (name, _, names) in &mine {
            entry(ui, name, |ui| library(ui, name, LOGO), name, &names.join(", "), None, false, |ui| _ = ui.icon(Icon::Chevron, 14.0, INK_MUTED), Some(crate::Msg::Products(crate::products::Msg::Open(false))))
        }
        for l in p.links.iter().filter(|l| known(l).is_none()) {
            linked(k, ui, l)
        }
        let on: Vec<_> = p.links_on().iter().filter_map(|l| l.library()).collect();
        if on.len() > 1 {
            ui.row("first", bx().fill_w().mid().gap(8.0).pads(8.0, 8.0, 0.0, 0.0), |ui| {
                ui.text(t("When it looks for ideas, it opens this one first:"), txt(13.0).color(INK_MUTED));
                drop(ui, k, "first-library", on[0].name, 0.0, || on.iter().map(|b| Item::new(b.name, on_first(b)).on(b.name == on[0].name)).collect())
            });
        }
    });

    ui.col("more", bx().fill_w().gap(12.0).pads(0.0, 0.0, 0.0, 32.0), |ui| {
        title(ui, "Connect more", "");
        let w = tile_width(wide);
        ui.row("tiles", bx().fill_w().wrap(TILE_GAP).gap(TILE_GAP).pad_xy(8.0, 0.0), |ui| {
            for b in known_ones().filter(|b| of(b).is_none()) {
                let (price, go) = match b.auth {
                    _ if b.paid => ("Paid account", "Sign in"),
                    Auth::Browser => ("", "Sign in"),
                    Auth::None => ("No account", "Connect"),
                    _ => ("", "Connect"),
                };
                tile(ui, w, b.name, |ui| library(ui, b.name, TILE_LOGO), b.name, t(b.about), price, go, false, on(Msg::Connect(b.name)))
            }
            for (name, kind, _) in &others {
                let about = if *kind == ShopKind::Woo { "The products of a shop made with WooCommerce" } else { "The products of your shop, by its address" };
                tile(ui, w, name, |ui| library(ui, name, TILE_LOGO), name, t(about), "", "Connect", false, crate::Msg::Products(crate::products::Msg::Open(true)))
            }
            another(ui, w, on(Msg::Add))
        });
    });
}

/// The name of a part of a page, and what it is for.
pub fn title(ui: &mut Ui<'_, crate::Msg>, name: &'static str, about: &'static str) {
    ui.col(name, bx().fill_w().gap(2.0).pads(8.0, 0.0, 8.0, 0.0), |ui| {
        ui.text(t(name), txt(14.0).semibold().line(20.0).fill());
        if !about.is_empty() {
            ui.text(t(about), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
        }
    });
}
/// With nothing connected: the agent, and the places that wait for a service.
pub fn nothing(ui: &mut Ui<'_, crate::Msg>, name: &'static str, about: &'static str) {
    ui.row("nothing", bx().fill_w().mid().gap(20.0).pads(8.0, 12.0, 8.0, 0.0), |ui| {
        ui.row("places", bx().mid(), |ui| {
            super::bricks::agent_face(ui, 0, LOGO);
            for i in 0..2 {
                ui.paint(("line", i), bx().size(20.0, LOGO), |p, r| {
                    for x in [4.0, 9.0, 14.0] {
                        p.round(kalka_ui::Rect::new(r.x + x, r.y + r.h / 2.0 - 1.0, 2.0, 2.0), 1.0, INK_FAINT)
                    }
                });
                ui.rect(("place", i), bx().size(LOGO, LOGO).round(LOGO / 4.0).bg(FIELD).border(LINE));
            }
        });
        ui.col("words", bx().fill_w().gap(2.0), |ui| {
            ui.text(t(name), txt(14.0).medium().line(20.0).fill());
            ui.text(t(about), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
        });
    });
}

/// A service there is: what it brings, whether it is on, and what is wrong with it.
pub(super) fn linked<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, l: &'a Link) {
    // The one its panel is about.
    let open = k.settings.links.form.as_ref().is_some_and(|f| f.link.id == l.id);
    let about = known(l).map_or_else(|| place(l), |b| t(b.about).to_string());
    entry(ui, &l.id, |ui| face(ui, l, LOGO), &l.name, &about, k.settings.links.wrong.get(&l.id), open, |ui| end(k, ui, l), Some(on(Msg::Edit(l.id.clone()))))
}
/// Where a service of the person's own is, without what only a program reads.
fn place(l: &Link) -> String {
    let host = l.url.split_once("://").map_or("", |a| a.1).split(['/', '?', '#']).next().unwrap_or_default();
    if host.is_empty() { t("A program of this computer").into() } else { host.into() }
}
/// The logo of a service, or the first letter of its name.
pub(crate) fn face(ui: &mut Ui<'_, crate::Msg>, l: &Link, side: f32) {
    match known(l) {
        Some(b) => library(ui, b.name, side),
        None => letter(ui, &l.name, side),
    }
}
/// For one whose logo Kalka does not have.
pub fn letter(ui: &mut Ui<'_, crate::Msg>, name: &str, side: f32) {
    ui.row("letter", bx().size(side, side).center().round(side / 4.0).bg(PILL), |ui| {
        let first: String = name.trim().chars().take(1).flat_map(char::to_uppercase).collect();
        ui.text(first, txt(side * 0.42).semibold().color(INK_LABEL));
    });
}
pub fn sign(ui: &mut Ui<'_, crate::Msg>, icon: Icon, side: f32) {
    ui.row("sign", bx().size(side, side).center().round(side / 4.0).bg(PILL), |ui| {
        ui.icon(icon, side / 2.0, INK_LABEL);
    });
}
#[allow(clippy::too_many_arguments)]
pub fn entry<'a>(ui: &mut Ui<'a, crate::Msg>, key: &str, logo: impl FnOnce(&mut Ui<'a, crate::Msg>), name: &str, about: &str, wrong: Option<&String>, open: bool, end: impl FnOnce(&mut Ui<'a, crate::Msg>), m: Option<crate::Msg>) {
    let b = bx().fill_w().h(60.0).mid().gap(12.0).pads(8.0, 0.0, 12.0, 0.0).round(10.0);
    let b = if open { b.bg(ACCENT_SOFT) } else { b };
    let r = ui.row(key, if m.is_some() && !open { b.hover(HOVER) } else { b }, |ui| {
        logo(ui);
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(name, txt(14.0).medium().line(20.0).fill());
            ui.text(wrong.map_or(about, |w| w), txt(13.0).color(if wrong.is_some() { DANGER } else { INK_MUTED }).line(18.0).fill());
        });
        end(ui);
    });
    if let Some(m) = m {
        r.on_click(m);
    }
}

const TILE_GAP: f32 = 8.0;
const TILE_LOGO: f32 = 32.0;
const TILE_H: f32 = 148.0;
/// Four on a line, fewer when the window is narrow. `wide`: the page without what hangs out of it.
pub fn tile_width(wide: f32) -> f32 {
    column(wide, 4.0, 180.0)
}
/// A service there could be. The whole of it is the button, which says what it does under the pointer.
#[allow(clippy::too_many_arguments)]
pub fn tile<'a>(ui: &mut Ui<'a, crate::Msg>, w: f32, key: &str, logo: impl FnOnce(&mut Ui<'a, crate::Msg>), name: &str, about: &str, price: &'static str, go: &'static str, open: bool, m: crate::Msg) {
    let b = bx().size(w, TILE_H).pad(14.0).round(12.0);
    ui.col(("tile", key), if open { b.bg(ACCENT_SOFT) } else { b.bg(FIELD).hover(FIELD_HOVER) }, |ui| {
        let hot = ui.hot();
        ui.row("top", bx().fill_w(), |ui| {
            logo(ui);
            ui.push();
            if hot && !open {
                ui.text(t(go), txt(13.0).medium().color(ACCENT_TEXT).line(18.0));
            } else if !price.is_empty() {
                ui.text(t(price), txt(12.0).color(INK_MUTED).line(18.0));
            }
        });
        ui.space(14.0);
        ui.text(name, txt(14.0).medium().line(20.0).fill());
        ui.text(about, txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
    })
    .on_click(m);
}
/// As large as the others, and last: one that is not among them.
fn another(ui: &mut Ui<'_, crate::Msg>, w: f32, m: crate::Msg) {
    ui.col("own", bx().size(w, TILE_H).pad(14.0).mid().round(12.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.icon(Icon::Plus, 28.0, INK);
        ui.space(8.0);
        ui.text(t("Another service"), txt(14.0).medium().line(20.0));
        ui.text(t("Your notes, your data or your tasks, by its address"), txt(13.0).color(INK_MUTED).line(18.0).wrap().center().fill());
    })
    .on_click(m);
}
/// What Kalka knows of a service: a library or a tool sites are built with.
fn known(l: &Link) -> Option<&'static Library> {
    l.library().or(l.tool()).or(l.builder())
}
fn on_first(b: &Library) -> crate::Msg {
    on(Msg::First(b.name))
}

/// What is at the end of a service: whether it is on, or what it waits for.
fn end<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, l: &Link) {
    let going = k.settings.links.trip.as_ref().is_some_and(|t| t.id == l.id);
    if going {
        let knocks = k.settings.links.trip.as_ref().is_some_and(|t| t.knocks);
        ui.text(t(if knocks { "Connecting…" } else { "Waiting for the browser…" }), txt(13.0).color(INK_MUTED));
        line_button(ui, "stop", "Cancel", super::Msg::Link(Msg::GiveUp));
    } else if k.own.prefs.link_works(l) {
        ui.toggle("on", l.on, on(Msg::Turn(l.id.clone())));
    } else if l.auth == Auth::Browser {
        line_button(ui, "in", "Sign in", super::Msg::Link(Msg::SignIn(l.id.clone())));
    } else {
        super::brains::to_set_up(ui)
    }
    ui.icon(Icon::Chevron, 14.0, INK_MUTED);
}

const ADDRESS: &str = "It starts with https://, or with http:// for this computer only. A key does not go in it.";
const COMMAND: &str = "What you would type in a terminal, such as npx -y @notionhq/notion-mcp-server.";

pub fn panel<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(f) = &k.settings.links.form else { return };
    // What it is, not what is typed: the panel keeps its place while the address changes.
    let was = k.own.prefs.links.iter().find(|l| l.id == f.link.id);
    let ours = was.and_then(known);
    let name = ours.map_or_else(|| t(if was.is_none() { "Another service" } else { "Connection" }), |b| b.name);
    side_and(ui, name, on(Msg::Close), |ui| foot(k, ui, f), |ui| {
        if let (Some(l), Some(b)) = (was, ours) {
            about(k, ui, l, b);
            ui.row("more", bx().h(28.0).mid().gap(6.0), |ui| {
                ui.fold_mark(f.more, 12.0, INK_MUTED);
                ui.text(t("Advanced settings"), txt(13.0).medium());
            })
            .on_click(on(Msg::More));
        }
        if ours.is_none() || f.more {
            fields(k, ui, f)
        }
        if let Some((At::All, why)) = &f.wrong {
            ui.text(why, txt(13.0).color(DANGER).line(18.0).wrap().fill());
        }
    })
}
/// A service Kalka knows, as the person knows it.
fn about<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, l: &'a Link, b: &'static Library) {
    ui.col("about", bx().fill_w().gap(16.0), |ui| {
        library(ui, b.name, 56.0);
        ui.text(t(b.about), txt(14.0).line(20.0).wrap().fill());
        ui.row("state", bx().fill_w().mid().gap(8.0), |ui| {
            let works = k.own.prefs.link_works(l);
            let (dot, words) = match () {
                _ if !works => (DANGER, "Signed out"),
                _ if l.on => (WORKS, "Your agent uses it"),
                _ => (INK_OFF, "Your agent leaves it aside"),
            };
            ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(dot));
            ui.text(t(words), txt(13.0).color(INK_MUTED).fill());
            if works {
                ui.toggle("on", l.on, on(Msg::Turn(l.id.clone())));
            } else if l.auth == Auth::Browser {
                line_button(ui, "in", "Sign in", super::Msg::Link(Msg::SignIn(l.id.clone())));
            }
        });
        if l.auth == Auth::Browser && k.own.prefs.link_works(l) && !k.settings.links.form.as_ref().is_some_and(|f| f.more) {
            icon_word(ui, Icon::LogOut, "Sign out", INK_MUTED, on(Msg::SignOut))
        }
    });
}
/// Held at the bottom of the panel: how to leave the service, and how to keep what is typed.
fn foot<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, f: &'a Form) {
    let (l, there) = (&f.link, has_key(k, &f.link));
    let was = k.own.prefs.links.iter().find(|o| o.id == l.id);
    if was.is_some() {
        if f.dropping {
            icon_word(ui, Icon::Trash, "Delete connection", DANGER, on(Msg::Dropped));
            ui.push();
            ui.text_button("keep", t("Keep it"), false, on(Msg::Drop(false)));
            return;
        }
        icon_word(ui, Icon::Trash, "Delete", DANGER, on(Msg::Drop(true)))
    }
    if was.and_then(known).is_some() && !f.more {
        return;
    }
    ui.push();
    if was.is_none() {
        ui.text_button("no", t("Cancel"), false, on(Msg::Close));
    }
    let words = match l.auth {
        _ if f.busy.is_some() => "Saving…",
        Auth::Browser if !there => "Save and sign in",
        _ => "Save",
    };
    ui.text_button("save", t(words), true, on(Msg::Save));
}
fn fields<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, f: &'a Form) {
    let l = &f.link;
    let new = l.id.is_empty();
    let there = has_key(k, l);
    piece(ui, f, At::Name, "Connection name", "As you want to read it here, in 80 characters at most.", |ui| {
        let h = hint("");
        field(ui, "name", &l.name, if new { h.auto() } else { h }, 0.0, |s| super::Msg::Link(Msg::Name(s)), true).on_key(Key::Enter, Mods::NONE, on(Msg::Save));
    });
    ui.col("server", bx().fill_w().gap(6.0), |ui| {
        ui.text(t("Server"), txt(13.0).medium().line(18.0));
        ui.segments("kind", |ui| {
            ui.segment("web", t("Remote (URL)"), !f.here, on(Msg::Here(false)));
            ui.segment("here", t("Local (command)"), f.here, on(Msg::Here(true)));
        });
    });
    let (title, about, words, value) = if f.here { ("Command", COMMAND, "npx -y @notionhq/notion-mcp-server", &l.command) } else { ("MCP server URL", ADDRESS, "https://example.com/mcp", &l.url) };
    piece(ui, f, At::Place, title, about, |ui| {
        field(ui, title, value, hint(words), 0.0, |s| super::Msg::Link(Msg::Place(s)), true).on_key(Key::Enter, Mods::NONE, on(Msg::Save));
    });
    ui.col("auth", bx().fill_w().gap(6.0), |ui| {
        ui.text(t("Authentication"), txt(13.0).medium().line(18.0));
        ui.segments("auth", |ui| {
            let ways: &[_] = if f.here { &[("None", Auth::None), ("Environment", Auth::Env)] } else { &[("None", Auth::None), ("Token", Auth::Token), ("Sign in", Auth::Browser)] };
            for (words, a) in ways {
                ui.segment(*words, t(words), l.auth == *a, on(Msg::Auth(*a)));
            }
        });
    });
    const KEPT: &str = "Kept by your computer, with its own passwords. Only this service receives it.";
    let say = |s| super::Msg::Link(Msg::Key(Hidden(s)));
    match l.auth {
        Auth::None => {}
        Auth::Token => piece(ui, f, At::Key, "Bearer token", KEPT, |ui| {
            field(ui, "token", &f.key.0, hint(t(if there { "There is one already. What you type here replaces it." } else { "Enter bearer token" })).secret(), 0.0, say, true).on_key(Key::Enter, Mods::NONE, on(Msg::Save));
        }),
        Auth::Env => piece(ui, f, At::Key, "Environment variables", "One KEY=value per line, such as an API key. They are kept by your computer, with its own passwords.", |ui| {
            ui.col("box", bx().fill_w().h(96.0).scroll().pad_xy(12.0, 8.0).round(6.0).bg(FIELD), |ui| {
                let long = Field::new(txt(13.0).mono().line(20.0)).hint(if there { t("There is one already. What you type here replaces it.") } else { "API_KEY=…" }).lines();
                ui.field("env", &f.key.0, long.at(bx().fill_w().min_h(80.0))).on_text(|s| on(Msg::Key(Hidden(s))));
            });
        }),
        Auth::Browser => {
            let words = if there { "Signed in. What the server gave is kept by your computer, with its own passwords." } else { "Once you save, the server’s sign-in page opens in your browser." };
            ui.text(t(words), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
            if there {
                icon_word(ui, Icon::LogOut, "Sign out", INK_MUTED, on(Msg::SignOut))
            }
        }
    }
}
/// A setting under its name, with what it is or what is wrong with it below.
fn piece<'a>(ui: &mut Ui<'a, crate::Msg>, f: &'a Form, at: At, name: &'static str, about: &'static str, body: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    ui.col(name, bx().fill_w().gap(6.0), |ui| {
        ui.text(t(name), txt(13.0).medium().line(18.0));
        body(ui);
        let (words, ink) = f.wrong.as_ref().filter(|w| w.0 == at).map_or((t(about), INK_MUTED), |w| (w.1.as_str(), DANGER));
        ui.text(words, txt(12.0).color(ink).line(17.0).wrap().fill());
    });
}
