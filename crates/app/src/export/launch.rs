// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the site says of itself where people meet it first: in Google, in a shared link, in a tab. Each is shown as
//! it will be while its words are typed. The website exports write them in their code.
use super::work::{self, Shows, pages_among};
use super::{Pop, Told, excerpt, shown, took};
use crate::agent::panel::{CLAY, FACE};
use crate::design::bits::{U, beside, ends, head, small};
use crate::words::say;
use crate::{Kalka, person, t};
use kalka_doc::{Doc, Id};
use kalka_export::Bitmap;
use kalka_export::site::{Planned, SHARED, origin, pages_of, roots_of};
use kalka_gfx::{Gpu, Picture};
use kalka_notes::about::{self, Sheet, Site};
use kalka_prefs::{Access, Stand};
use kalka_style::value;
use kalka_ui::theme::*;
use kalka_ui::{Enter, Field, Float, Icon, Item, bx, title, txt};

/// Where the site is seen.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum See {
    #[default]
    Search,
    Link,
    Tab,
}
/// What can be said, of the page or of the site.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Part {
    Title,
    Description,
    Image,
    Name,
    Address,
    Language,
    Icon,
}
#[derive(Clone, Debug)]
pub enum Msg {
    Open(bool),
    Page(Id),
    See(See),
    /// Each letter, for the preview.
    Typing(Part, String),
    /// Of the page that was shown when it was typed.
    Say(Option<Id>, Part, String),
    /// The picked layer is this picture.
    Use(Option<Id>, Part),
    /// The agent writes what is missing.
    Fill,
}

#[derive(Default)]
pub struct State {
    pub open: bool,
    page: Option<Id>,
    see: See,
    typing: Option<(Part, String)>,
    /// The pages of the site, at a state of the document.
    pages: Vec<Planned>,
    at: Option<(u64, u64, Id)>,
    icon: Option<Picture>,
    image: Option<Picture>,
    /// What the pictures were made of.
    of: Option<(u64, u64, String, String)>,
    drawing: Told<Vec<(Shows, Option<Bitmap>)>>,
}

/// Where search results cut a title and a description, about.
const TITLE: usize = 60;
const DESCRIPTION: usize = 155;
/// The languages offered, by what a page says and what those who speak them call them.
const LANGUAGES: [(&str, &str); 14] = [
    ("en", "English"),
    ("de", "Deutsch"),
    ("es", "Español"),
    ("fr", "Français"),
    ("it", "Italiano"),
    ("ja", "日本語"),
    ("ko", "한국어"),
    ("nl", "Nederlands"),
    ("pl", "Polski"),
    ("pt", "Português"),
    ("ru", "Русский"),
    ("tr", "Türkçe"),
    ("uk", "Українська"),
    ("zh", "中文"),
];

fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Launch(m)
}
/// The artboards of a page of the document that make a site.
pub(crate) fn roots(d: &Doc, body: Id) -> Vec<kalka_export::Root> {
    let all: Vec<Id> = shown(d, body).collect();
    let page = d.page_of(body).unwrap_or(0);
    let kept = pages_among(d, &all);
    let side = |i, p| value::px(&d.look(i, p)).unwrap_or(1000.0);
    roots_of(d, page, &|i| kept.contains(&i).then(|| [d.place(i).0, d.place(i).1, side(i, "width"), side(i, "height")]))
}
fn planned(d: &Doc, body: Id) -> Vec<Planned> {
    pages_of(d, &roots(d, body))
}

impl Kalka {
    pub(crate) fn shows_launch(&self) -> bool {
        self.export.launch.open && !self.design.prototype && self.now().edit.tool != kalka_edit::Tool::Frame
    }
    /// The page the panel is about.
    fn launch_page(&self) -> Option<&Planned> {
        let s = &self.export.launch;
        s.pages.iter().find(|p| Some(p.id) == s.page).or(s.pages.first())
    }
    /// What is said now, with what is being typed.
    fn launch_words(&self) -> (Site, Sheet) {
        let d = &self.now().edit.doc;
        let mut all = (about::site(d), self.launch_page().filter(|p| d.has(p.id)).map(|p| about::sheet(d, p.id)).unwrap_or_default());
        if let Some((p, words)) = &self.export.launch.typing {
            *place(&mut all.0, &mut all.1, *p) = words.clone()
        }
        all
    }
    /// Before each frame: the pages are those of the document, the pictures follow their layers.
    pub(super) fn follow_launch(&mut self, gpu: &mut Gpu) {
        let s = &mut self.export.launch;
        if let Some(all) = took(&mut s.drawing) {
            for (what, b) in all {
                let to = if what == Shows::Icon { &mut s.icon } else { &mut s.image };
                if let Some(p) = to.take() {
                    gpu.free(p)
                }
                *to = b.and_then(|b| gpu.add(b.w, b.h, &b.pixels))
            }
        }
        if self.tabs.is_empty() || !self.shows_launch() {
            let s = &mut self.export.launch;
            [s.icon.take(), s.image.take()].into_iter().flatten().for_each(|p| gpu.free(p));
            (s.of, s.at) = (None, None);
            return;
        }
        let e = &self.now().edit;
        let at = (self.now().care.id, e.doc.rev(), e.body());
        if self.export.launch.at != Some(at) {
            let pages = planned(&e.doc, e.body());
            let s = &mut self.export.launch;
            (s.pages, s.at) = (pages, Some(at))
        }
        let (site, sheet) = self.launch_words();
        let of = (at.0, at.1, site.icon, sheet.image);
        let e = &self.now().edit;
        if self.export.launch.of.as_ref() == Some(&of) || self.export.launch.drawing.is_some() || e.is_busy() {
            return;
        }
        let layer = |id: &str| if id.is_empty() { None } else { e.doc.by_kalka_id(id) };
        let all = [(Shows::Icon, layer(&of.2)), (Shows::Link(0), layer(&of.3))];
        // One that is gone leaves its place at once.
        let mut told: Vec<(Shows, Option<Bitmap>)> = all.iter().filter(|a| a.1.is_none()).map(|a| (a.0, None)).collect();
        let (uses, layers): (Vec<Shows>, Vec<Id>) = all.iter().filter_map(|(u, l)| Some((*u, (*l)?))).unzip();
        let part = excerpt(&e.doc, &layers);
        let load = self.load();
        self.export.launch.drawing = self.apart_deep(move || {
            if let Some(p) = part {
                told.extend(uses.iter().copied().zip(work::portraits(&p, &uses, load)))
            }
            told
        });
        self.export.launch.of = Some(of)
    }
    /// The one layer that is picked, when it can be a picture.
    fn one_picked(&self) -> Option<Id> {
        self.now().edit.one()
    }
}
fn place<'a>(site: &'a mut Site, sheet: &'a mut Sheet, p: Part) -> &'a mut String {
    match p {
        Part::Title => &mut sheet.title,
        Part::Description => &mut sheet.description,
        Part::Image => &mut sheet.image,
        Part::Name => &mut site.name,
        Part::Address => &mut site.address,
        Part::Language => &mut site.language,
        Part::Icon => &mut site.icon,
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Open(on) => {
            k.export.launch.open = on;
            k.export.launch.typing = None;
            if on {
                k.design.prototype = false;
                // Asked for from the menu, it comes even when its side was hidden.
                if k.own.prefs.right == Stand::Hidden {
                    k.own.prefs.set(|p| p.right = Stand::Docked)
                }
                // The page that is picked, when one is.
                let e = &k.now().edit;
                let board = e.picked().iter().find_map(|p| e.doc.artboard_of(*p)).and_then(|b| kalka_widths::first_screen(&e.doc, b).or(Some(b)));
                k.export.launch.page = board
            }
        }
        Msg::Page(id) => {
            k.pop = None;
            k.export.launch.page = Some(id);
            // Where the page is on the canvas.
            k.now_mut().edit.pick([id])
        }
        Msg::See(s) => k.export.launch.see = s,
        Msg::Typing(p, words) => {
            // What it changes is what is shown.
            match p {
                Part::Title | Part::Description if k.export.launch.see == See::Tab && p == Part::Description => k.export.launch.see = See::Search,
                Part::Address if k.export.launch.see == See::Tab => k.export.launch.see = See::Search,
                _ => {}
            }
            k.export.launch.typing = Some((p, words))
        }
        Msg::Say(page, p, words) => {
            k.pop = None;
            k.export.launch.typing = None;
            let of_page = matches!(p, Part::Title | Part::Description | Part::Image);
            let d = &mut k.now_mut().edit.doc;
            let page = page.filter(|i| d.has(*i));
            if of_page && page.is_none() {
                return;
            }
            let (mut site, mut sheet) = (about::site(d), page.map(|i| about::sheet(d, i)).unwrap_or_default());
            *place(&mut site, &mut sheet, p) = words.trim().into();
            d.begin("Change launch details");
            match page.filter(|_| of_page) {
                Some(i) => about::set_sheet(d, i, &sheet),
                None => about::set_site(d, &site),
            }
            d.commit()
        }
        Msg::Use(page, p) => {
            let Some(l) = k.one_picked() else { return };
            // Most layers have no name of their own until something has to find them again.
            let id = k.now_mut().edit.doc.lasting_id(l);
            k.export.launch.see = if p == Part::Icon { See::Tab } else { See::Link };
            update(k, Msg::Say(page, p, id))
        }
        Msg::Fill => k.ask_agent(t("Write the title and the description of each page of this site, for search results and shared links, and its name if it has none.").into(), vec![]),
    }
}

pub(crate) fn view<'a>(ui: &mut U<'a>, k: &'a Kalka) {
    ui.row("back", bx().fill_w().h(46.0).mid().gap(4.0).pad_xy(9.0, 0.0), |ui| {
        ui.small_button("back", Icon::ChevronLeft, false, msg(Msg::Open(false))).tip(t("Back to design"), "");
        ui.text(t("Launch details"), title());
    });
    ui.hline();
    let Some(page) = k.launch_page() else {
        ui.col("none", bx().fill_w().pad_xy(14.0, 14.0), |ui| {
            ui.text(t("Draw a frame first: each large frame becomes a page of the site."), txt(13.0).line(18.0).color(INK_MUTED).fill().wrap());
        });
        return;
    };
    let (site, sheet) = k.launch_words();
    let named = if site.name.is_empty() { k.now().name() } else { site.name.clone() };
    ui.col("launch", bx().fill().pads(14.0, 14.0, 14.0, 20.0).gap(6.0).scroll(), |ui| {
        preview(ui, k, page, &site, &sheet, &named);
        this_page(ui, k, page, &sheet, &named);
        the_site(ui, k, &site);
    });
    if k.has_ai() && k.own.prefs.access != Access::Look {
        ui.hline();
        ui.col("foot", bx().fill_w().pad(14.0), |ui| {
            ui.row("fill", bx().fill_w().h(36.0).center().gap(8.0).round(8.0).bg(PILL).hover(FIELD_HOVER), |ui| {
                person::face(ui, FACE, CLAY, 20.0);
                ui.text(t("Ask Pebble"), txt(13.0).medium());
            })
            .on_click(msg(Msg::Fill));
        });
    }
}

/// The page as people meet it. All three are as high, so that nothing moves below.
fn preview(ui: &mut U, k: &Kalka, page: &Planned, site: &Site, sheet: &Sheet, named: &str) {
    let s = &k.export.launch;
    let host = origin(&site.address);
    let bare = host.as_deref().map_or("example.com", |h| h.split_once("://").map_or(h, |x| x.1)).to_string();
    let titled = if sheet.title.is_empty() { page.title(named) } else { sheet.title.clone() };
    ui.segments("see", |ui| {
        for (w, on) in [("Google", See::Search), ("Shared link", See::Link), ("Tab", See::Tab)] {
            ui.segment(w, t(w), s.see == on, msg(Msg::See(on)));
        }
    });
    ui.space(2.0);
    ui.col("seen", bx().fill_w().h(PREVIEW).round(10.0).bg(CANVAS).clip().center(), |ui| match s.see {
        See::Search => {
            ui.col("search", bx().fill_w().pad_xy(14.0, 0.0).gap(4.0).enter(Enter::Fade), |ui| {
                ui.row("from", bx().fill_w().mid().gap(8.0), |ui| {
                    ui.row("icon", bx().size(28.0, 28.0).center().round(14.0).bg(FIELD), |ui| icon(ui, s.icon, 18.0));
                    ui.col("names", bx().fill_w(), |ui| {
                        ui.text(named, txt(13.0).line(17.0).fill());
                        let at = if page.route.is_empty() { bare.clone() } else { format!("{bare} › {}", page.route) };
                        ui.text(at, txt(12.0).line(15.0).color(INK_FAINT).fill());
                    });
                });
                ui.space(2.0);
                ui.text(titled, txt(17.0).line(22.0).color(ACCENT_TEXT).fill().wrap().lines(2));
                if sheet.description.is_empty() {
                    // Lines where the words will be.
                    for (n, w) in [200.0, 140.0].into_iter().enumerate() {
                        ui.row(("line", n), bx().h(18.0).mid(), |ui| drop(ui.row("l", bx().size(w, 6.0).round(3.0).bg(FIELD), |_| {})));
                    }
                } else {
                    ui.text(sheet.description.as_str(), txt(13.0).line(18.0).color(INK_MUTED).fill().wrap().lines(4));
                }
            });
        }
        See::Link => {
            ui.col("link", bx().fill_w().fill_h().enter(Enter::Fade), |ui| {
                ui.row("image", bx().fill_w().h(142.0).center().pads(6.0, 6.0, 6.0, 0.0), |ui| match s.image {
                    Some(p) => drop(ui.image("p", bx().size(129.0 * SHARED[0] as f32 / SHARED[1] as f32, 129.0), p, 6.0)),
                    None => drop(ui.col("none", bx().fill_w().fill_h().center().round(6.0).bg(FIELD), |ui| {
                        ui.icon(Icon::Image, 20.0, INK_FAINT);
                    })),
                });
                ui.col("words", bx().fill_w().pads(12.0, 9.0, 12.0, 0.0).gap(1.0), |ui| {
                    ui.text(bare, txt(12.0).line(15.0).color(INK_FAINT).fill());
                    ui.text(titled, txt(13.0).line(18.0).medium().fill());
                    ui.text(sheet.description.as_str(), txt(12.0).line(16.0).color(INK_MUTED).fill());
                });
            });
        }
        See::Tab => {
            ui.col("tab", bx().fill_w().pad_xy(14.0, 0.0).enter(Enter::Fade), |ui| {
                ui.row("strip", bx().fill_w().h(38.0).pads(10.0, 0.0, 0.0, 0.0), |ui| {
                    // Longer than what is seen, so that it is one with the bar below.
                    ui.row("it", bx().w(190.0).h(46.0).mid().gap(8.0).pads(10.0, 0.0, 10.0, 8.0).round(8.0).bg(PAGE), |ui| {
                        icon(ui, s.icon, 16.0);
                        ui.text(titled, txt(12.0).fill());
                        ui.icon(Icon::Close, 12.0, INK_FAINT);
                    });
                });
                ui.row("bar", bx().fill_w().h(46.0).mid().gap(8.0).pad_xy(12.0, 0.0).round(8.0).bg(PAGE), |ui| {
                    ui.icon(Icon::ArrowLeft, 14.0, INK_FAINT);
                    ui.icon(Icon::Refresh, 14.0, INK_FAINT);
                    ui.row("at", bx().fill_w().h(28.0).mid().pad_xy(12.0, 0.0).round(14.0).bg(FIELD), |ui| {
                        ui.text(if page.route.is_empty() { bare } else { format!("{bare}/{}", page.route) }, txt(12.0).color(INK_MUTED).fill());
                    });
                });
            });
        }
    });
}
const PREVIEW: f32 = 208.0;
/// The icon of the site, or the globe browsers show without one.
fn icon(ui: &mut U, p: Option<Picture>, side: f32) {
    match p {
        Some(p) => drop(ui.image("p", bx().size(side, side), p, side / 5.0)),
        None => drop(ui.icon(Icon::Globe, side - 2.0, INK_FAINT)),
    }
}

/// The name of a field, and how long it is once that is too long.
fn over<'a>(ui: &mut U<'a>, words: &'static str, (n, most): (usize, usize), body: impl FnOnce(&mut U<'a>)) {
    ui.col(words, bx().fill_w().gap(4.0), |ui| {
        ui.row("over", bx().fill_w().mid(), |ui| {
            ui.text(t(words), txt(12.0).line(18.0).color(INK_MUTED).fill());
            // Said only once it is too long.
            if n > most {
                ui.text(format!("{n}/{most}"), txt(12.0).line(18.0).color(WARN)).tip(t("Search results cut the end off"), "");
            }
        });
        body(ui)
    });
}
fn this_page(ui: &mut U, k: &Kalka, page: &Planned, sheet: &Sheet, named: &str) {
    let (s, id) = (&k.export.launch, page.id);
    head(ui, "This page", |_| {});
    if s.pages.len() > 1 {
        ui.stack("page", bx().fill_w().h(28.0), |ui| {
            ui.choice("v", &page.name, open(k, Pop::Pages));
            if is_open(k, Pop::Pages) {
                // What is still to write shows from here.
                let d = &k.now().edit.doc;
                let done = |p: &Planned| d.has(p.id) && !about::sheet(d, p.id).description.is_empty();
                let items = s.pages.iter().map(|p| Item::new(p.name.clone(), msg(Msg::Page(p.id))).keys(if done(p) { "" } else { t("To write") }).on(p.id == id)).collect();
                ui.menu("menu", Float::Under(4.0), 220.0, items, crate::Msg::Pop(None))
            }
        });
    }
    let count = |s: &str| s.chars().count();
    over(ui, "Title", (count(&sheet.title), TITLE), |ui| area(ui, (id, "title"), &sheet.title, &page.title(named), 38.0, Some(id), Part::Title));
    over(ui, "Description", (count(&sheet.description), DESCRIPTION), |ui| area(ui, (id, "words"), &sheet.description, "", 76.0, Some(id), Part::Description));
    picture(ui, k, "Image", "Pick a layer on the canvas to show it with links to this page.", &sheet.image, Some(id), Part::Image)
}
/// Words on several lines, on one line in the end.
fn area(ui: &mut U, key: impl std::hash::Hash, words: &str, hint: &str, high: f32, page: Option<Id>, p: Part) {
    ui.row(key, bx().fill_w().min_h(high + 10.0).pads(10.0, 5.0, 8.0, 5.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        let f = Field::new(txt(13.0).line(19.0)).multi().hint(hint).at(bx().fill_w().min_h(high));
        ui.field("f", words, f).on_text(move |s| msg(Msg::Typing(p, s))).on_commit(move |s| msg(Msg::Say(page, p, s)));
    });
}
/// A layer that is a picture of the site: which, and the picked one in its place.
fn picture(ui: &mut U, k: &Kalka, words: &'static str, none: &'static str, id: &str, page: Option<Id>, p: Part) {
    let d = &k.now().edit.doc;
    let layer = if id.is_empty() { None } else { d.by_kalka_id(id) };
    let picked = k.one_picked().filter(|l| Some(*l) != layer);
    beside(ui, words, |ui| {
        ui.col("of", bx().fill_w().gap(6.0), |ui| {
            if !id.is_empty() {
                ui.row("it", bx().fill_w().mid().gap(6.0), |ui| {
                    ui.row("name", bx().fill_w().h(28.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD), |ui| {
                        ui.icon(Icon::Image, 14.0, INK_FAINT);
                        match layer {
                            Some(l) => ui.text(d.layer_name(l), txt(13.0).fill()),
                            None => ui.text(t("This layer is gone"), txt(13.0).color(DANGER).fill()),
                        };
                    });
                    ends(ui, 1, |ui| small(ui, Icon::Minus, "Remove", false, msg(Msg::Say(page, p, String::new()))))
                });
            }
            if let Some(l) = picked {
                ui.row("use", bx().fill_w().h(28.0).center().pad_xy(10.0, 0.0).round(6.0).bg(PILL).hover(FIELD_HOVER).clip(), |ui| {
                    ui.text(say("Use “{0}”", &[&super::panel::short(&d.layer_name(l))]), txt(13.0));
                })
                .on_click(msg(Msg::Use(page, p)));
            } else if id.is_empty() {
                ui.row("none", bx().fill_w().h(28.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD), |ui| {
                    ui.icon(Icon::Image, 14.0, INK_FAINT);
                    ui.text(t("Pick a layer"), txt(13.0).color(INK_FAINT).fill());
                })
                .tip(t(none), "");
            }
        });
    })
}
fn the_site(ui: &mut U, k: &Kalka, site: &Site) {
    head(ui, "The whole site", |_| {});
    let field = |ui: &mut U, words: &str, hint: &str, p: Part| {
        ui.row("v", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            let f = Field::new(txt(13.0)).hint(hint).at(bx().fill_w().fill_h());
            ui.field("f", words, f).on_text(move |s| msg(Msg::Typing(p, s))).on_commit(move |s| msg(Msg::Say(None, p, s)));
        });
    };
    beside(ui, "Name", |ui| field(ui, &site.name, &k.now().name(), Part::Name));
    beside(ui, "Address", |ui| field(ui, &site.address, "example.com", Part::Address));
    let typing = matches!(k.export.launch.typing, Some((Part::Address, _)));
    if !site.address.is_empty() && origin(&site.address).is_none() && !typing {
        ui.text(t("This is not the address of a site."), txt(12.0).line(18.0).color(DANGER).fill().wrap());
    }
    beside(ui, "Language", |ui| {
        ui.stack("language", bx().fill_w().h(28.0), |ui| {
            let known = LANGUAGES.iter().find(|l| l.0 == site.language).map(|l| l.1);
            ui.choice("v", if site.language.is_empty() { t("That of its words") } else { known.unwrap_or(&site.language) }, open(k, Pop::Languages));
            if is_open(k, Pop::Languages) {
                let one = |code: &str, name: &str| Item::new(name, msg(Msg::Say(None, Part::Language, code.into()))).on(site.language == code);
                let items = std::iter::once(one("", t("That of its words"))).chain(LANGUAGES.iter().map(|l| one(l.0, l.1))).collect();
                ui.menu("menu", Float::Under(4.0), 220.0, items, crate::Msg::Pop(None))
            }
        });
    });
    picture(ui, k, "Icon", "Pick a layer on the canvas to show it in tabs. A square one reads best.", &site.icon, None, Part::Icon)
}
fn is_open(k: &Kalka, p: Pop) -> bool {
    k.pop == Some(crate::Pop::Export(p))
}
fn open(k: &Kalka, p: Pop) -> crate::Msg {
    crate::Msg::Pop((!is_open(k, p)).then_some(crate::Pop::Export(p)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Tab;
    use kalka_doc::name;
    use kalka_prefs::Theme;
    use kalka_ui::{Harness, Key, Mods};
    use std::sync::Arc;
    use std::time::Duration;

    /// Two pages, and what is shown with their links.
    fn app() -> (Kalka, Id, Id) {
        let mut d = kalka_files::blank();
        let home = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 1200.0, 900.0));
        kalka_files::add_artboard(&mut d, 0, "Prices", (1300.0, 0.0, 1200.0, 900.0));
        let card = kalka_files::add_artboard(&mut d, 0, "Card", (0.0, 1000.0, 1200.0, 630.0));
        d.start_history();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(Tab::new(d, None));
        (k, home, card)
    }
    #[test]
    fn what_is_said_is_kept_in_the_document() {
        let (k, home, card) = app();
        let mut h = Harness::new(k, 1440.0, 900.0);
        h.app.own.prefs.set(|p| p.right = Stand::Hidden);
        h.send(msg(Msg::Open(true)));
        h.wait(0.1);
        assert!(h.app.shows_launch() && h.app.own.prefs.right == Stand::Docked);
        let names = |k: &Kalka| planned(&k.now().edit.doc, k.now().edit.body()).into_iter().map(|p| p.name).collect::<Vec<_>>();
        assert_eq!(names(&h.app), ["Home", "Prices", "Card"]);
        // What is typed is seen, and only written once done.
        h.send(msg(Msg::Typing(Part::Title, "Hel".into())));
        assert_eq!(h.app.launch_words().1.title, "Hel");
        assert!(about::sheet(&h.app.now().edit.doc, home).title.is_empty());
        h.send(msg(Msg::Say(Some(home), Part::Title, " Hello there ".into())));
        h.send(msg(Msg::Say(None, Part::Address, "example.com".into())));
        assert_eq!(about::sheet(&h.app.now().edit.doc, home).title, "Hello there");
        assert_eq!(about::site(&h.app.now().edit.doc).address, "example.com");
        // The picked layer becomes the picture, and is no page any more.
        h.app.now_mut().edit.pick([card]);
        h.send(msg(Msg::Use(Some(home), Part::Image)));
        assert_eq!(about::sheet(&h.app.now().edit.doc, home).image, h.app.now().edit.doc.attr(card, name::KALKA_ID));
        assert!(h.app.export.launch.see == See::Link);
        assert_eq!(names(&h.app), ["Home", "Prices"]);
        // A layer inside a frame, that nothing named yet, can be one too.
        let d = &mut h.app.now_mut().edit.doc;
        let mark = d.read_layers("<div data-kalka-name=\"Mark\" style=\"width: 32px; height: 32px\"></div>")[0];
        d.begin("Mark");
        d.insert(mark, home, kalka_doc::NONE);
        d.commit();
        h.app.now_mut().edit.pick([mark]);
        h.send(msg(Msg::Use(None, Part::Icon)));
        let d = &h.app.now().edit.doc;
        assert!(d.by_kalka_id(&about::site(d).icon) == Some(mark));
        h.key(Key::Char('z'), Mods::CMD);
        h.wait(0.1);
        h.key(Key::Char('z'), Mods::CMD);
        h.wait(0.1);
        // One step back takes back one thing.
        h.key(Key::Char('z'), Mods::CMD);
        h.wait(0.1);
        assert_eq!(names(&h.app), ["Home", "Prices", "Card"]);
        assert_eq!(about::sheet(&h.app.now().edit.doc, home).title, "Hello there")
    }

    /// To judge how it looks, by hand, with a copy of a design whose pages have their words:
    /// `KALKA_DOC=folder KALKA_SHOTS=folder cargo test -p kalka-app --lib launch_panel_with`
    #[test]
    fn the_launch_panel_with_a_real_design() {
        let (Ok(doc), Ok(to)) = (std::env::var("KALKA_DOC"), std::env::var("KALKA_SHOTS")) else { return };
        for (theme_name, theme) in [("light", Theme::Light), ("dark", Theme::Dark)] {
            for (size, w, high) in [("", 1440.0, 900.0), ("-small", 900.0, 560.0)] {
                let (d, f) = kalka_files::open(doc.as_ref()).unwrap();
                let mut k = Kalka::new(Arc::new(|| {}));
                k.add(Tab::new(d, Some(f)));
                k.own.prefs.set(|p| (p.theme, p.language) = (theme, std::env::var("KALKA_WORDS").unwrap_or("en".into())));
                let mut h = Harness::new(k, w, high);
                assert!(h.open_gpu());
                h.scale = 2.0;
                h.wait(0.2);
                h.key(Key::Char('1'), Mods::SHIFT);
                let shot = |h: &mut Harness<Kalka>, name: &str| {
                    for _ in 0..3 {
                        kalka_here::thread::sleep(Duration::from_millis(250));
                        h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()) && k.export.launch.drawing.is_none());
                        h.wait(0.2)
                    }
                    h.shot(&format!("{to}/launch-{name}{size}-{theme_name}.png"))
                };
                h.send(msg(Msg::Open(true)));
                shot(&mut h, "google");
                if !size.is_empty() {
                    continue;
                }
                h.send(msg(Msg::See(See::Link)));
                shot(&mut h, "link");
                h.send(msg(Msg::See(See::Tab)));
                shot(&mut h, "tab");
                h.send(crate::Msg::Pop(Some(crate::Pop::Export(Pop::Pages))));
                shot(&mut h, "pages");
                h.send(crate::Msg::Pop(None));
                let id = h.app.launch_page().unwrap().id;
                h.send(msg(Msg::Say(Some(id), Part::Title, "Un titre bien trop long pour Google, qui en coupe la fin sans prévenir personne".into())));
                h.send(msg(Msg::Say(Some(id), Part::Description, String::new())));
                h.send(msg(Msg::Say(Some(id), Part::Image, String::new())));
                h.send(msg(Msg::Say(None, Part::Icon, "gone".into())));
                h.send(msg(Msg::Say(None, Part::Address, "pas une adresse".into())));
                h.send(msg(Msg::See(See::Search)));
                h.app.now_mut().edit.pick([id]);
                shot(&mut h, "wrong");
                h.send(msg(Msg::See(See::Link)));
                h.app.now_mut().edit.pick([]);
                shot(&mut h, "bare")
            }
        }
    }
}
