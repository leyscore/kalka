// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! From the design to a site: what was drawn waits, one opens a site and a page of it, and it takes its place there,
//! on that page or on new ones. Then it is changed and sent as the rest of the page is: nothing goes before.
use super::changes::{owner, said};
use super::{Doing, Open, Told, begin, board, briefs, first_list, go, has_pages, see_at, switch_to, tools};
use crate::bell::Tone;
use crate::export::launch::roots;
use crate::layout::{GAP, isle};
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, NONE, name};
use kalka_export::plain::{Lost, PAGE, plain};
use kalka_sites::model::{FROM, Size};
use kalka_ui::theme::*;
use kalka_ui::{Enter, Float, Icon, Item, Rect, Ui, bx, txt};
use std::collections::{BTreeMap, BTreeSet, HashMap};

type U<'a> = Ui<'a, crate::Msg>;

#[derive(Clone, Debug)]
pub enum Msg {
    /// What is selected, else every page of the design.
    Start,
    Cancel,
    /// On the page that is open.
    Here,
    /// The ways to make a new page, when there are several.
    Ways(bool),
    /// On new pages, made this way.
    New(usize),
    /// As code to paste in a site nobody can draw in, or as the file of an element of Wix.
    Code { file: bool },
}

/// What waits to be put on a site.
pub struct Design {
    /// A page each, or one piece of one.
    pieces: Vec<Piece>,
    files: BTreeMap<String, Vec<u8>>,
    /// The artboards of the design, by what links say of them.
    boards: Vec<(String, String)>,
    /// The rules of its fonts, their files in them.
    faces: String,
    lost: BTreeSet<Lost>,
    fonts: BTreeSet<String>,
    ways: bool,
    /// The new pages that are not filled yet, with the artboard each is for.
    queue: Vec<(String, String)>,
    /// They are all made, and the first is still to be opened: one was in another tab.
    ready: bool,
    /// The artboards that are on their page.
    filled: BTreeSet<String>,
    /// Where the artboards are on the site, by the same.
    there: HashMap<String, (String, String)>,
    /// The site the pages were made on.
    site: String,
}
struct Piece {
    /// Its artboard, for the links that lead there.
    of: String,
    name: String,
    html: String,
}
/// A page that was made for an artboard: which, its item and its address.
pub struct Born {
    pub of: String,
    pub item: String,
    pub address: String,
}

fn on(m: Msg) -> crate::Msg {
    crate::Msg::Build(super::Msg::Sends(m))
}

/// The layers to send: those that are picked and in none that is picked, in the order of the page.
fn chosen(k: &Kalka) -> Vec<Id> {
    let e = &k.now().edit;
    let d = &e.doc;
    let picked: Vec<Id> = d.walk(e.body()).filter(|i| e.picked().contains(i)).collect();
    let mut out: Vec<Id> = vec![];
    for id in picked {
        // The other widths of a page are looks of the first.
        let id = if d.is_artboard(id) { kalka_widths::first_screen(d, id).unwrap_or(id) } else { id };
        if !out.contains(&id) && !d.up(id).skip(1).any(|u| out.contains(&u)) {
            out.push(id)
        }
    }
    if out.is_empty() {
        let pages = kalka_export::site::pages_of(d, &roots(d, e.body()));
        out = pages.into_iter().map(|p| p.id).collect()
    }
    out
}
pub fn can(k: &Kalka) -> bool {
    k.site().is_none() && (!k.now().edit.picked().is_empty() || crate::export::frames(&k.now().edit.doc).next().is_some())
}

fn collect(k: &Kalka) -> Option<Design> {
    let (d, files) = (&k.now().edit.doc, &k.now().files);
    let read = |f: &str| files.read(f);
    let all = roots(d, k.now().edit.body());
    let boards = kalka_export::site::pages_of(d, &all).into_iter().map(|p| (d.attr(p.id, name::KALKA_ID).to_string(), p.name)).collect();
    let mut out = Design { pieces: vec![], files: BTreeMap::new(), boards, faces: String::new(), lost: BTreeSet::new(), fonts: BTreeSet::new(), ways: false, queue: vec![], ready: false, filled: BTreeSet::new(), there: HashMap::new(), site: String::new() };
    for id in chosen(k) {
        let Some(p) = plain(d, &all, id, &read).filter(|p| !p.html.is_empty()) else { continue };
        out.lost.extend(p.lost);
        out.fonts.extend(p.fonts);
        match out.pieces.last_mut().filter(|_| !p.whole).filter(|l| l.of.is_empty()) {
            // Pieces go together, one under the other.
            Some(last) => last.html += &p.html,
            None => out.pieces.push(Piece { of: if p.whole { d.attr(id, name::KALKA_ID).into() } else { String::new() }, name: p.name, html: p.html }),
        }
    }
    if let Some(page) = chosen(k).first().and_then(|i| d.page_of(*i)) {
        out.faces = kalka_export::block::faces(d, page, &read, &out.fonts)
    }
    let mut apart = kalka_files::blank();
    for p in &out.pieces {
        for id in apart.read_layers(&p.html) {
            for f in apart.walk(id).flat_map(|i| named(&apart, i)) {
                if let Some(bytes) = files.read(&f) {
                    out.files.insert(f, bytes);
                }
            }
        }
    }
    (!out.pieces.is_empty()).then_some(out)
}
/// The attributes of a layer that speak of a file.
const SPEAK: [&str; 7] = ["style", "data-kalka-tablet", "data-kalka-phone", "data-kalka-hover", "data-kalka-focus", "data-kalka-pressed", "src"];
/// The files of the document a layer shows.
fn named(d: &Doc, id: Id) -> Vec<String> {
    let mut out = vec![];
    for n in SPEAK {
        let Some(v) = said(d, id, n) else { continue };
        if n == "src" {
            out.push(v.trim_start_matches("../").to_string())
        } else {
            out.extend(v.split("url(").skip(1).filter_map(|u| u.split_once(')')).map(|u| u.0.trim().trim_matches(['"', '\'']).trim_start_matches("../").to_string()))
        }
    }
    out.retain(|f| !f.is_empty() && !f.starts_with("data:") && !f.contains("://"));
    out
}

pub fn update(k: &mut Kalka, m: Msg) {
    if !crate::cloud::has_build() {
        return;
    }
    match m {
        Msg::Start => {
            if !can(k) {
                return;
            }
            k.now_mut().edit.stop();
            let Some(d) = collect(k) else { return k.say_so(Tone::Wrong, t("There is nothing to send here.").into()) };
            k.sending = Some(Box::new(d));
            switch_to(k, true)
        }
        Msg::Cancel => k.sending = None,
        Msg::Ways(open) => {
            if let Some(d) = &mut k.sending {
                d.ways = open
            }
        }
        Msg::Here => {
            let Some(d) = k.sending.take() else { return };
            if d.pieces.len() != 1 || !is_open(k) {
                return k.sending = Some(d);
            }
            if put(k, &d, 0) {
                k.say_so(Tone::Done, t("It is on the page. Move it where you want, then review and send.").into())
            } else {
                k.sending = Some(d);
                k.say_so(Tone::Wrong, t("Nothing on this page can take it. Try a new page.").into())
            }
        }
        Msg::Code { file } => {
            let Some([p]) = k.sending.as_ref().map(|d| &d.pieces[..]) else { return };
            let (name, html) = (p.name.clone(), p.html.clone());
            let Some(d) = &k.sending else { return };
            let (files, faces) = (d.files.clone(), d.faces.clone());
            let to = there(d, k.site(), &html);
            k.hand_block(move || kalka_export::block::block(&name, &html, &faces, &|f| files.get(f).cloned(), &|id| to.get(id).cloned().flatten()), file)
        }
        Msg::New(way) => {
            let Some(o) = k.site().filter(|o| o.busy.is_none() && o.site.may.write) else { return };
            let Some((list, _)) = ways(o).into_iter().nth(way) else { return };
            let (Some(p), pages, search, site) = (o.platform.clone(), first_list(&o.site).unwrap_or_default(), o.search.clone(), o.way.id.clone()) else { return };
            let Some(d) = &mut k.sending else { return };
            (d.ways, d.site) = (false, site);
            // Those that were made before something went wrong are not made twice.
            let names: Vec<(String, String)> = d.pieces.iter().filter(|p| !d.there.contains_key(&p.of)).map(|p| (p.of.clone(), p.name.clone())).collect();
            // Those that could not be opened then are filled now.
            d.queue = d.pieces.iter().filter(|p| !d.filled.contains(&p.of)).filter_map(|p| Some((p.of.clone(), d.there.get(&p.of)?.0.clone()))).collect();
            begin(k, Doing::Creating, move |_, tell| {
                let mut trouble: Option<super::Fail> = None;
                for (of, title) in names {
                    let made = tools::lock(&p).create(&list, title.trim()).map(|c| c.item);
                    match made.and_then(|item| Ok((tools::lock(&p).item(&item)?.address, item))) {
                        Ok((address, item)) => tell(Told::Born(Born { of, item, address })),
                        Err(e) => {
                            trouble = Some(e.into());
                            break;
                        }
                    }
                }
                let lists = || {
                    tell(Told::Waiting(tools::lock(&p).changes(false)?));
                    briefs(&p, &pages, &search, tell)
                };
                // What went wrong is said, and the pages that are there are filled all the same.
                if let Some(e) = trouble.or(lists().err()) {
                    tell(Told::Failed(Doing::Creating, e))
                }
                tell(Told::AllBorn);
                Ok(())
            })
        }
    }
}
/// A page was made.
pub(super) fn born(k: &mut Kalka, b: Born) {
    if let Some(d) = &mut k.sending {
        d.queue.push((b.of.clone(), b.item.clone()));
        d.there.insert(b.of, (b.item, b.address));
    }
}
/// They all are: each is opened in its turn, and filled. When one looks at another tab, once one is back.
pub(super) fn all_born(k: &mut Kalka, here: bool) {
    if let Some(d) = &mut k.sending {
        d.ready = !here;
        if !here {
            return;
        }
        d.queue.retain(|q| d.pieces.iter().any(|p| p.of == q.0));
        let first = d.queue.first().map(|q| q.1.clone());
        if first.is_some() {
            go(k, first)
        }
    }
}
/// A page did not open: those that wait for it stop there, and can be asked for again.
pub(super) fn not_opened(k: &mut Kalka, item: Option<&str>) {
    if let Some(d) = k.sending.as_mut().filter(|d| item.is_some() && d.queue.first().map(|q| &*q.1) == item) {
        d.queue.clear()
    }
}
/// The page is on screen, and its changes were read.
fn is_open(k: &Kalka) -> bool {
    k.site().is_some_and(|o| o.is_ready() && o.leaf.was.is_some() && o.going.is_none() && !o.contents.on && !o.is_sending())
}
/// Before a frame: the new page that is on screen gets what it was made for, then the next is opened.
pub(super) fn follow(k: &mut Kalka) {
    if k.sending.as_ref().is_some_and(|d| d.ready && k.site().is_some_and(|o| o.way.id == d.site && o.busy.is_none())) {
        return all_born(k, true);
    }
    let Some(d) = &k.sending else { return };
    let (Some((of, item)), Some(o)) = (d.queue.first().cloned(), k.site()) else { return };
    if d.site != o.way.id || !is_open(k) || o.busy.is_some() || o.item.as_deref() != Some(&*item) {
        return;
    }
    let Some(mut d) = k.sending.take() else { return };
    let good = d.pieces.iter().position(|p| p.of == of).is_some_and(|i| put(k, &d, i));
    d.queue.remove(0);
    if good {
        d.filled.insert(of);
        // What is on this page is read before it is put aside.
        super::follow(k)
    } else {
        k.say_so(Tone::Wrong, t("The new page is there, but Kalka cannot fill it.").into())
    }
    let n = d.pieces.len();
    if let Some(next) = d.queue.first().map(|q| q.1.clone()) {
        k.sending = Some(d);
        return go(k, Some(next));
    }
    if d.filled.len() < n {
        // The rest still waits.
        return k.sending = Some(d);
    }
    if n > 1 {
        let first = d.there.get(&d.pieces[0].of).map(|t| t.0.clone());
        go(k, first)
    }
    k.say_so(Tone::Done, if n > 1 { say("The {0} new pages are filled. Look at them, then review and send.", &[&n]) } else { t("The new page is filled. Look at it, then review and send.").into() })
}

// ---- in its place

/// What holds the parts of a page one after the other: past what is around all of them.
fn flow(d: &Doc) -> Option<Id> {
    let mut at = board(d)?;
    loop {
        let all: Vec<Id> = parts(d, at).collect();
        let [one] = all[..] else { return Some(at) };
        if d.is_text_layer(one) || d.layers(one).next().is_none() || said(d, at, FROM).is_some_and(|f| !f.is_empty()) && said(d, one, FROM).is_none() {
            return Some(at);
        }
        at = one
    }
}
fn parts(d: &Doc, at: Id) -> impl Iterator<Item = Id> {
    d.layers(at).filter(|i| !matches!(d.node(*i).tag(), "header" | "footer" | "nav" | "script" | "style"))
}
/// Where something new goes: in what waits to be filled, else under the part that is selected, else at the end.
/// In a page the site puts in a frame that others share, with its title for instance, it goes among what is the page's own.
fn spot(d: &Doc, picked: &[Id], item: Option<&str>) -> Option<(Id, Id)> {
    if let Some(empty) = d.walk(board(d)?).find(|i| said(d, *i, FROM).is_some_and(|f| f.ends_with('@'))) {
        return Some((empty, NONE));
    }
    let own = item.and_then(|item| {
        let mine = |i: Id| said(d, i, FROM).and_then(|f| f.strip_prefix(item)).is_some_and(|f| f.starts_with('@'));
        d.walk(board(d)?).find(|i| mine(*i)).and_then(|i| d.parent(i))
    });
    let flow = own.or_else(|| flow(d))?;
    let is = |i: &Id| owner(d, *i) == Some(*i);
    let under = picked.iter().rev().find_map(|p| d.up(*p).find(|i| d.parent(*i) == Some(flow))).filter(is);
    let after = under.or_else(|| parts(d, flow).filter(is).last())?;
    Some((flow, d.next(after).unwrap_or(NONE)))
}
/// The pages of the site the links of a piece lead to, when it has them.
fn there(w: &Design, o: Option<&Open>, html: &str) -> HashMap<String, Option<String>> {
    let to = |id: &str| {
        if let Some((_, a)) = w.there.get(id) {
            return Some(a.clone());
        }
        let name = &w.boards.iter().find(|b| b.0 == id)?.1;
        o?.briefs.iter().find(|b| b.title.trim().eq_ignore_ascii_case(name.trim())).map(|b| b.address.clone()).filter(|a| !a.is_empty())
    };
    html.split(PAGE).skip(1).filter_map(|p| p.split('"').next()).map(|id| (id.to_string(), to(id))).collect()
}
/// Puts one of what waits on the page that is open.
fn put(k: &mut Kalka, w: &Design, i: usize) -> bool {
    // What it is on other screens is said apart.
    see_at(k, Size::All);
    let Some(o) = k.site() else { return false };
    let (boards, item) = (there(w, Some(o), &w.pieces[i].html), o.item.clone());
    let tab = k.now_mut();
    let picked = tab.edit.picked().to_vec();
    let Some((into, before)) = spot(&tab.edit.doc, &picked, item.as_deref()) else { return false };
    // Two sites may call two pictures the same.
    let mut names: HashMap<&str, String> = HashMap::new();
    for (f, bytes) in &w.files {
        let mut name = f.clone();
        for n in 2.. {
            match tab.files.read(&name) {
                Some(b) if b == *bytes => break,
                Some(_) => {
                    let (folder, last) = f.rsplit_once('/').map_or(("", f.as_str()), |x| (x.0, x.1));
                    name = format!("{folder}{}{n}-{last}", if folder.is_empty() { "" } else { "/" })
                }
                None => {
                    tab.files.add(&name, bytes);
                    break;
                }
            }
        }
        if name != *f {
            names.insert(f, name);
        }
    }
    let e = &mut tab.edit;
    e.stop();
    let new = e.doc.read_layers(&w.pieces[i].html);
    let all: Vec<Id> = new.iter().flat_map(|n| e.doc.walk(*n).collect::<Vec<_>>()).collect();
    e.doc.begin("Send to the site");
    for id in all {
        if !names.is_empty() {
            for f in named(&e.doc, id) {
                let Some(new) = names.get(&*f) else { continue };
                for n in SPEAK {
                    if let Some(v) = said(&e.doc, id, n).filter(|v| v.contains(&*f)).map(|v| v.replace(&*f, new)) {
                        e.doc.set_attr(id, kalka_doc::Name::of(n), &v)
                    }
                }
            }
        }
        for n in ["href", "data-kalka-to"] {
            let Some(at) = said(&e.doc, id, n).and_then(|v| v.strip_prefix(PAGE)).map(|v| boards.get(v).cloned().flatten()) else { continue };
            match at {
                Some(a) => e.doc.set_attr(id, kalka_doc::Name::of(n), &a),
                None => e.doc.remove_attr(id, kalka_doc::Name::of(n)),
            }
        }
    }
    for id in &new {
        e.doc.insert(*id, into, before)
    }
    // A page that was as tall as its window is now as tall as what it holds.
    if let Some(b) = board(&e.doc)
        && let Some(h) = Some(e.doc.style(b, "height").to_string()).filter(|h| h.ends_with("px"))
    {
        e.doc.set_style(b, "height", "");
        e.doc.set_style(b, "min-height", &h)
    }
    e.doc.commit();
    e.pick(new);
    tab.look = true;
    true
}

// ---- what one sees

/// The ways to make a page there: the list each is for, and its name.
pub(super) fn ways(o: &Open) -> Vec<(String, String)> {
    if !o.site.may.write || !has_pages(&o.site) {
        return vec![];
    }
    if !o.site.makers.is_empty() {
        return o.site.makers.clone();
    }
    let first = first_list(&o.site);
    o.site.lists.iter().filter(|l| l.grows && Some(&l.id) == first.as_ref()).map(|l| (l.id.clone(), l.name.clone())).collect()
}
fn title(d: &Design) -> String {
    match &d.pieces[..] {
        [one] => say("“{0}” is ready", &[&one.name]),
        all => say("{0} pages are ready", &[&all.len()]),
    }
}
/// What stays in the design, said before anything goes.
fn stays(d: &Design) -> Option<String> {
    let all: Vec<&str> = d.lost.iter().map(|l| match l {
        Lost::Moves => t("animations"),
        Lost::Beside => t("some decorations"),
        Lost::PhoneApart => t("the phone screen drawn apart"),
        Lost::Kind => t("videos and forms"),
    }).collect();
    (!all.is_empty()).then(|| say("Not carried over: {0}", &[&all.join(", ")]))
}
/// Its fonts are not the site's.
fn fonts(d: &Design, o: &Open) -> Option<String> {
    let has = |f: &str| o.site.fonts.iter().any(|t| t.name.eq_ignore_ascii_case(f) || t.value.to_lowercase().contains(&f.to_lowercase()));
    let any = |f: &str| matches!(f, "sans-serif" | "serif" | "monospace" | "system-ui" | "Arial" | "Helvetica" | "Georgia" | "Times New Roman" | "Courier New" | "Verdana");
    let all: Vec<&str> = d.fonts.iter().map(|f| f.as_str()).filter(|f| !has(f) && !any(f)).collect();
    (!all.is_empty()).then(|| say("The site needs the font {0}", &[&all.join(", ")]))
}

/// Beside the door: it waits while one chooses the site.
pub fn note(k: &Kalka, ui: &mut U) {
    let Some(d) = &k.sending else { return };
    ui.row("waits", isle(BAR).mid().gap(10.0).h(44.0).pads(14.0, 0.0, 8.0, 0.0).enter(Enter::Rise), |ui| {
        ui.icon(Icon::Layers, 15.0, ACCENT);
        ui.text(title(d), txt(13.0).medium());
        ui.text(t("Choose its site"), txt(13.0).color(INK_MUTED));
        // Some sites let nobody draw in them, and are not even to be opened for this.
        if d.pieces.len() == 1 {
            ui.text(t("or"), txt(13.0).color(INK_MUTED));
            ui.text_button("code", t("Copy its code"), false, on(Msg::Code { file: false })).tip(t("For the code block of any site"), "");
        }
        ui.icon_button("x", Icon::Close, 26.0, false, on(Msg::Cancel)).tip(t("Cancel"), "");
    });
    ui.space(14.0)
}
const TALL: f32 = 60.0;
/// Over the page: where it goes.
pub fn view<'a>(k: &'a Kalka, ui: &mut U<'a>, stage: Rect) {
    let (Some(d), Some(o)) = (&k.sending, k.site().filter(|o| o.is_ready())) else { return };
    // Among the contents of a site that has pages, it waits for one of them.
    if o.review || k.sees_contents() && has_pages(&o.site) {
        return;
    }
    let ways = ways(o);
    let busy = o.is_doing(Doing::Creating) || !d.queue.is_empty();
    let one = d.pieces.len() == 1;
    let here = one && has_pages(&o.site) && !busy;
    // It lets no app change its pages, and one puts the code there oneself.
    let code = one && !has_pages(&o.site);
    let wix = code && o.site.tool == "wix";
    let words = title(d);
    let under = if busy {
        t("Making it…").to_string()
    } else if code {
        t("Paste its code in a code block of the site").into()
    } else if !o.site.may.write {
        t("Your account on this site may not add to it").into()
    } else if !here && ways.is_empty() {
        if has_pages(&o.site) { t("Kalka cannot make pages here. Send one page or one section, and put it on a page that is there.") } else { t("This site takes one page or one section at a time, as code") }.into()
    } else {
        stays(d).or_else(|| fonts(d, o)).unwrap_or_else(|| if one { t("On this page, it goes under the part you select") } else { t("Each becomes a page of the site") }.into())
    };
    let new = if one { t("New page") } else { t("New pages") };
    let (a, b) = (ui.width(&words, txt(13.0).medium()).ceil(), ui.width(&under, txt(12.0)).ceil());
    let button = |ui: &mut U, w: &str| ui.width(w, txt(13.0).medium()).ceil() + 24.0 + 8.0;
    let main = if code { t("Copy its code") } else { t("Put it here") };
    let new = if wix { t("Save it for Wix…") } else { new };
    let (first, second) = (if here || code { button(ui, main) } else { 0.0 }, if !wix && (ways.is_empty() || busy) { 0.0 } else { button(ui, new) });
    let wide = (14.0 + 26.0 + a.max(b) + 16.0 + first + second + 34.0).min(stage.w - 24.0);
    let at = Float::At(((stage.w - wide) / 2.0).round(), stage.h - TALL - GAP - 6.0);
    ui.row("sends", isle(BAR).size(wide, TALL).mid().pads(14.0, 0.0, 8.0, 0.0).enter(Enter::Rise).float(at), |ui| {
        ui.icon(Icon::Layers, 16.0, ACCENT);
        ui.space(10.0);
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(words, txt(13.0).medium());
            ui.text(under, txt(12.0).color(INK_MUTED));
        });
        ui.space(16.0);
        if second > 0.0 {
            ui.stack("new", bx(), |ui| {
                ui.text_button("add", new, !here && !code, on(if wix { Msg::Code { file: true } } else if ways.len() > 1 { Msg::Ways(!d.ways) } else { Msg::New(0) }));
                if d.ways {
                    let lines = ways.iter().enumerate().map(|(i, w)| Item::new(super::contents::told(&w.1), on(Msg::New(i)))).collect();
                    ui.menu("ways", Float::Above(8.0), 180.0, lines, on(Msg::Ways(false)))
                }
            });
            ui.space(8.0)
        }
        if first > 0.0 {
            ui.text_button("here", main, true, on(if code { Msg::Code { file: false } } else { Msg::Here }));
            ui.space(8.0)
        }
        ui.icon_button("x", Icon::Close, 26.0, false, on(Msg::Cancel)).tip(t("Cancel"), "");
    })
    .on_click(on(Msg::Ways(false)));
}

#[cfg(test)]
pub(super) mod tests {
    use super::super::screens::{Bakery, calm, on, opened, press, shot, until, window};
    use super::super::Msg as Build;
    use super::*;
    use kalka_sites::model::{New, State};
    use kalka_ui::Harness;

    const DOT: &[u8] = include_bytes!("../../../sites/tests/dot.png");
    /// A home page that leads to another, with what is hardest to carry over.
    const HOME: &str = r##"<div data-kalka-id="home" data-kalka-name="Winter menu" style="width: 1280px; height: 1200px; position: absolute; left: 0px; top: 0px; display: flex; flex-direction: column; background-color: #fffaf3; font-family: Geist, sans-serif; color: #1c1917">
<section data-kalka-id="hero" data-kalka-name="Hero" style="display: flex; gap: 48px; align-items: center; padding: 96px 80px; background-image: linear-gradient(120deg, #3b1d0fcc, #7c2d1299), url(../assets/dough.png); background-size: auto, cover; color: #fff"><div data-kalka-id="left" style="display: flex; flex-direction: column; gap: 20px; flex: 1 1 0"><h1 data-kalka-id="title" style="margin: 0px; font-size: 72px; line-height: 1.05; letter-spacing: -2px">Bread for <em>cold</em> mornings</h1><p data-kalka-id="lead" style="margin: 0px; font-size: 20px; line-height: 1.5; max-width: 480px">Dark rye, chestnut and honey, baked at four and gone by noon.</p><button data-kalka-id="more" class="go" style="border-radius: 999px; padding: 16px 28px; font-size: 17px; font-weight: 600; border-width: 0px; color: #fff; align-self: flex-start">See the menu</button></div></section>
<section data-kalka-id="cards" data-kalka-name="Cards" style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 24px; padding: 64px 80px"><div data-kalka-id="c1" class="card" style="display: flex; flex-direction: column; gap: 12px; padding: 28px; border-radius: 20px"><svg viewBox="0 0 24 24" style="width: 32px; height: 32px"><path d="M4 12h16M12 4v16" stroke="#c2410c" stroke-width="2" fill="none"></path></svg><h3 data-kalka-id="h1" style="margin: 0px; font-size: 22px">Dark rye</h3><p style="margin: 0px; font-size: 16px; line-height: 1.5">Three days of sourdough.</p></div><div data-kalka-id="c2" class="card" style="display: flex; flex-direction: column; gap: 12px; padding: 28px; border-radius: 20px"><h3 style="margin: 0px; font-size: 22px">Chestnut</h3><p style="margin: 0px; font-size: 16px; line-height: 1.5">From the hills behind the mill.</p></div><div data-kalka-id="c3" class="card" style="display: flex; flex-direction: column; gap: 12px; padding: 28px; border-radius: 20px"><h3 style="margin: 0px; font-size: 22px">Honey</h3><p style="margin: 0px; font-size: 16px; line-height: 1.5">On Saturdays only.</p></div></section></div>
<div data-kalka-id="phone" data-kalka-props='{"responsiveSource":"home"}' style="width: 390px; height: 1200px; position: absolute; left: 1400px; top: 0px; display: flex; flex-direction: column; background-color: #fffaf3"><section data-kalka-props='{"responsiveSource":"hero"}' style="display: flex; gap: 24px; align-items: center; padding: 48px 24px; background-image: linear-gradient(120deg, #3b1d0fcc, #7c2d1299), url(../assets/dough.png); background-size: auto, cover; color: #fff"><div data-kalka-props='{"responsiveSource":"left"}' style="display: flex; flex-direction: column; gap: 20px; flex: 1 1 0"><h1 data-kalka-props='{"responsiveSource":"title"}' style="margin: 0px; font-size: 40px; line-height: 1.05; letter-spacing: -2px">Bread for <em>cold</em> mornings</h1></div></section><section data-kalka-props='{"responsiveSource":"cards"}' style="display: grid; grid-template-columns: 1fr; gap: 24px; padding: 32px 24px"></section></div>
<div data-kalka-id="menu" data-kalka-name="The menu" style="width: 1280px; height: 700px; position: absolute; left: 1900px; top: 0px; display: flex; flex-direction: column; gap: 24px; padding: 80px; background-color: #f3e7d6"><h1 data-kalka-id="mt" style="margin: 0px; font-size: 56px">The winter menu</h1><button data-kalka-id="back" style="align-self: flex-start; background-color: #1c1917; color: #fff; padding: 14px 24px; border-radius: 12px; border-width: 0px; font-size: 16px">Back to the bread</button></div>"##;
    /// The design of a person, in the tab that is open.
    pub fn drawn(h: &mut Harness<Kalka>) {
        let mut d = Doc::new();
        d.read_sheet("styles.css", ".go { background-color: #c2410c } .go:hover { background-color: #1d4ed8 } .card { background-color: #ffffff } .card:hover { background-color: #fde68a }");
        let (body, _) = d.read_page(&format!("<html><body>{HOME}</body></html>"));
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page 1".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        use kalka_proto::model::{Action, Do, On, Reaction, write};
        for (from, to) in [("more", "menu"), ("back", "home")] {
            let id = d.by_kalka_id(from).unwrap();
            write(&mut d, id, &[Reaction::new(On::Click, vec![Action::to(Do::Navigate, to)])])
        }
        d.start_history();
        let tab = crate::Tab::new(d, None);
        tab.files.add("assets/dough.png", DOT);
        h.app.add(tab);
        calm(h)
    }
    fn site(h: &Harness<Kalka>) -> &Open {
        h.app.site().unwrap()
    }
    fn pick(h: &mut Harness<Kalka>, id: &str) {
        let id = h.app.now().edit.doc.by_kalka_id(id).unwrap();
        h.app.now_mut().edit.pick([id]);
        calm(h)
    }

    #[test]
    fn a_section_goes_on_a_page_of_the_site() {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        let mut b = Bakery::new();
        b.makers = vec![];
        let added = b.added.clone();
        opened(&mut h, b);
        drawn(&mut h);
        pick(&mut h, "hero");
        shot(&mut h, "send-0-design");
        h.send(crate::Msg::Do(crate::Command::SendToSite));
        calm(&mut h);
        assert!(h.app.site().is_some_and(|o| o.is_ready()) && h.sees("“Hero” is ready"), "it leads to the site that is open");
        shot(&mut h, "send-1-waits");
        press(&mut h, "Put it here");
        assert!(h.app.sending.is_none());
        let d = &h.app.now().edit.doc;
        let new = h.app.now().edit.one().expect("it is picked");
        assert_eq!(d.layer_name(new), "Hero");
        // At the end of the page: what is after is drawn by code.
        let before = d.prev(new).unwrap();
        assert_eq!(said(d, before, FROM), Some("home@9"));
        assert!(!d.outer_html(new).contains(PAGE), "a page the site has not leads nowhere: {}", d.outer_html(new));
        assert_eq!(h.app.site_changes().iter().map(|c| c.1).collect::<Vec<_>>(), [true]);
        shot(&mut h, "send-2-placed");
        h.send(on(Build::Send));
        until(&mut h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.waiting.is_empty()));
        let all = added.lock().unwrap();
        let [(item, new)] = &all[..] else { panic!("{all:?}") };
        let [New::Box { name, style, inner, .. }] = &new[..] else { panic!("{new:?}") };
        assert_eq!((item.as_str(), name.as_str()), ("home", "Hero"));
        assert!(style.looks.iter().any(|l| l.0 == Size::Phone && l.2.iter().any(|s| s.0.starts_with("padding"))), "{style:?}");
        assert!(matches!(&inner[..], [New::Picture { .. }, New::Box { .. }, New::Box { .. }]), "{inner:?}");
        fn button(all: &[New]) -> Option<&New> {
            all.iter().find_map(|n| match n {
                New::Box { inner, .. } => button(inner),
                New::Button { .. } => Some(n),
                _ => None,
            })
        }
        let Some(New::Button { link, style, .. }) = button(inner) else { panic!("{inner:?}") };
        assert!(link.is_empty() && style.looks.iter().any(|l| l.1 == State::Hover), "{style:?}")
    }
    #[test]
    fn a_whole_design_becomes_pages_that_lead_to_each_other() {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        let mut b = Bakery::new();
        b.makers = vec![("page+blank".into(), "Blank page".into()), ("page+elementor".into(), "Elementor".into())];
        let added = b.added.clone();
        drawn(&mut h);
        h.send(on(Build::Sends(Msg::Start)));
        calm(&mut h);
        assert!(h.app.at_door() && h.sees("2 pages are ready"));
        shot(&mut h, "send-3-door");
        opened(&mut h, b);
        calm(&mut h);
        press(&mut h, "New pages");
        shot(&mut h, "send-4-ways");
        press(&mut h, "Blank page");
        until(&mut h, "the pages", |k| k.sending.is_none());
        until(&mut h, "the first", |k| k.site().is_some_and(|o| o.going.is_none() && o.item.as_deref() == Some("new-0")));
        calm(&mut h);
        shot(&mut h, "send-5-filled");
        assert_eq!((site(&h).count(), site(&h).good().len()), (2, 2));
        h.send(on(Build::Send));
        until(&mut h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.waiting.is_empty()));
        let all = added.lock().unwrap();
        assert_eq!(all.iter().map(|a| a.0.as_str()).collect::<BTreeSet<_>>(), ["new-0", "new-1"].into());
        let said = format!("{all:?}");
        assert!(said.contains("https://moulin.example/new-1") && said.contains("https://moulin.example/new-0") && !said.contains(PAGE), "{said}")
    }

    #[test]
    fn a_site_that_makes_only_one_of_the_pages_leaves_the_rest_to_be_asked_again() {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        let mut b = Bakery::new();
        b.makers = vec![("page+blank".into(), "Blank page".into())];
        b.most = 1;
        drawn(&mut h);
        h.send(on(Build::Sends(Msg::Start)));
        opened(&mut h, b);
        calm(&mut h);
        press(&mut h, "New pages");
        until(&mut h, "the one page", |k| k.sending.as_ref().is_some_and(|d| d.filled.len() == 1 && d.queue.is_empty()) && k.site().is_some_and(|o| o.busy.is_none()));
        calm(&mut h);
        assert!(h.sees(t("New pages")) && !h.sees(t("Making it…")));
        assert_eq!((site(&h).item.as_deref(), site(&h).count()), (Some("new-0"), 1));
        // Asked again, the first is not made twice; the site still says no to the other.
        press(&mut h, "New pages");
        until(&mut h, "its answer", |k| k.site().is_some_and(|o| o.busy.is_none()));
        calm(&mut h);
        assert!(!h.sees(t("Making it…")) && h.app.sending.as_ref().is_some_and(|d| d.there.len() == 1))
    }
    #[test]
    fn a_new_page_that_is_thrown_away_is_no_longer_shown() {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        let mut b = Bakery::new();
        b.makers = vec![("page+blank".into(), "Blank page".into())];
        drawn(&mut h);
        h.send(on(Build::Sends(Msg::Start)));
        opened(&mut h, b);
        calm(&mut h);
        press(&mut h, "New pages");
        until(&mut h, "the first", |k| k.sending.is_none() && k.site().is_some_and(|o| o.going.is_none() && o.busy.is_none() && o.item.as_deref() == Some("new-0")));
        calm(&mut h);
        assert_eq!(site(&h).count(), 2);
        h.send(on(Build::Discard));
        until(&mut h, "it to go", |k| k.site().is_some_and(|o| o.busy.is_none()));
        calm(&mut h);
        assert_eq!((site(&h).item.clone(), site(&h).count(), site(&h).waiting.len()), (None, 0, 0));
        assert!(site(&h).problem.is_none(), "{:?}", site(&h).problem)
    }

    /// What is copied, once it is made.
    fn copied(h: &mut Harness<Kalka>) -> String {
        until(h, "the code", |k| crate::bell::now(k).is_some_and(|n| n.0 == t("The code is copied. Paste it in a code block of the site.")));
        calm(h);
        h.host.cx().paste().unwrap()
    }
    #[test]
    fn a_design_becomes_code_for_a_site_nobody_draws_in() {
        let Some(mut h) = window(1440.0, 900.0) else { return };
        drawn(&mut h);
        pick(&mut h, "home");
        h.send(on(Build::Sends(super::Msg::Start)));
        calm(&mut h);
        shot(&mut h, "send-8-code");
        assert!(h.sees(t("Copy its code")) && !h.sees(t("Save it for Wix…")));
        h.send(on(Build::Sends(super::Msg::Code { file: false })));
        let code = copied(&mut h);
        assert!(code.starts_with("<style>") && code.contains("data:image/png;base64,") && code.contains("@media (max-width: 767px)") && code.contains(":hover {") && !code.contains("data-kalka") && !code.contains("<script"), "{code}");
        if let Ok(to) = std::env::var("KALKA_CODE") {
            kalka_here::fs::write(to, code).unwrap()
        }
        super::super::shelves::shop(&mut h, "wix");
        calm(&mut h);
        shot(&mut h, "send-9-wix");
        assert!(h.sees(t("Copy its code")) && !h.sees(t("New page")))
    }
}
