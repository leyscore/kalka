// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The contents of a site: their kinds under the pages, and one of them in the place of the canvas.
use super::contents::Msg;
use super::view::dot;
use super::{Open, kinds_of};
use crate::layout::Spots;
use super::contents::told;
use crate::words::say;
use crate::{Kalka, t};
use kalka_sites::{Product, Source};
use kalka_ui::theme::*;
use kalka_ui::{Face, Field, Float, Icon, Ink, Key, Mods, Picture, Ui, bx, title, txt};

type U<'a> = Ui<'a, crate::Msg>;
pub(super) fn on(m: Msg) -> crate::Msg {
    crate::Msg::Build(super::Msg::Contents(m))
}

// ---- the kinds, on the left

/// The room the kinds take under the pages: six at most, the others are under them.
pub fn kinds_high(k: &Kalka, row: f32, page: f32) -> f32 {
    let n = k.site().filter(|o| o.is_ready()).map_or(0, |o| kinds_of(&o.site).count());
    if n == 0 { 0.0 } else { row + page * (n.min(6) as f32 + if n > 6 { 0.5 } else { 0.0 }) + 10.0 }
}
pub fn kinds<'a>(k: &'a Kalka, ui: &mut U<'a>, row: f32, page: f32) {
    let Some(o) = k.site() else { return };
    let all: Vec<_> = kinds_of(&o.site).collect();
    ui.row("head", bx().fill_w().h(row).mid().pads(16.0, 0.0, 10.0, 0.0), |ui| {
        ui.text(t("Contents"), title().fill());
    });
    ui.list("all", bx().fill().pad_xy(8.0, 2.0), all.len(), page, None, |ui, i| {
        let l = all[i];
        let is = o.contents.on && o.contents.list == l.id;
        ui.col(("at", &l.id), bx().fill_w().h(page), |ui| {
            ui.row("kind", bx().fill_w().h(row).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(if is { PILL } else { Ink::CLEAR }).hover(if is { PILL } else { HOVER }), |ui| {
                let look = txt(13.0).fill();
                ui.text(told(&l.name), if is { look.medium() } else { look.color(INK_LABEL) });
                ui.text(l.count.to_string(), txt(12.0).color(INK_FAINT));
            })
            .on_click(on(Msg::List(l.id.clone())));
        });
    });
}

// ---- the list, in the middle

const LINE_H: f32 = 64.0;
const PIC: f32 = 48.0;
const PRICE: f32 = 116.0;
const STATE: f32 = 108.0;

/// The contents, in the canvas's place. `false` when the page is seen.
pub fn instead<'a>(k: &'a Kalka, ui: &mut U<'a>, s: &Spots) -> bool {
    let Some(o) = k.site().filter(|_| k.sees_contents()) else { return false };
    let r = crate::folder::spot(k, s);
    let place = bx().size(r.w, r.h).bg(PANEL).float(Float::At(r.x - s.stage.x, r.y - s.stage.y));
    ui.col("contents", if k.is_wide() { place.round(12.0).border(LINE).clip() } else { place }, |ui| {
        // In the middle, no wider than one reads a line.
        let around = ((r.w - 920.0) / 2.0).max(if r.w < 560.0 { 14.0 } else { 28.0 });
        table(k, o, ui, around, r.w - around * 2.0);
        super::send::view(k, ui, r)
    });
    true
}
fn table<'a>(k: &'a Kalka, o: &'a Open, ui: &mut U<'a>, around: f32, wide: f32) {
    let c = &o.contents;
    let list = o.site.lists.iter().find(|l| l.id == c.list);
    let name = list.map_or("", |l| told(&l.name));
    ui.row("title", bx().fill_w().mid().gap(8.0).pads(around, 26.0, around, 0.0), |ui| {
        if o.leaf.was.is_some() {
            ui.icon_button("back", Icon::ChevronLeft, 28.0, false, on(Msg::Leave)).tip(t("Back to the page"), "Esc");
        }
        ui.text(name, txt(20.0).face(Face::Display).line(28.0).fill());
    });
    ui.row("tools", bx().fill_w().mid().gap(10.0).pads(around, 16.0, around, 12.0), |ui| {
        ui.row("search", bx().fill_w().h(28.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.icon(Icon::Search, 14.0, INK_FAINT);
            ui.field(("words", &c.list), &c.search, Field::new(txt(13.0)).hint(t("Search")).at(bx().fill())).on_text(|s| on(Msg::Search(s))).on_key(Key::Esc, Mods::NONE, on(Msg::Search(String::new())));
        });
    });
    let shown = &c.rows;
    let waits = |id: &str| o.waiting.iter().any(|w| w.item == id);
    if shown.is_empty() {
        return nothing(o, ui);
    }
    let prices = shown.iter().any(|b| b.price.is_some()) && wide > 420.0;
    let pictures = shown.iter().any(|b| !b.picture.is_empty());
    let state = if wide > 340.0 { STATE } else { 14.0 };
    ui.row("names", bx().fill_w().h(28.0).mid().gap(12.0).pad_xy(around + 8.0, 0.0), |ui| {
        let look = txt(12.0).color(INK_MUTED);
        ui.text(t("Name"), look.fill());
        if prices {
            ui.row("price", bx().w(PRICE), |ui| {
                ui.text(t("Price"), look);
            });
        }
        ui.row("state", bx().w(state), |ui| {
            if state == STATE {
                ui.text(t("State"), look);
            }
        });
    });
    ui.row("under", bx().fill_w().pad_xy(around, 0.0), |ui| ui.hline());
    let high = if pictures { LINE_H } else { 44.0 };
    ui.list(("rows", &c.list), bx().fill().pads(around, 6.0, around, 20.0), shown.len() + usize::from(c.cut), high, None, |ui, i| {
        let Some(b) = shown.get(i) else {
            ui.row("more", bx().fill_w().h(high).center(), |ui| {
                ui.text(say("These are the first {0}. Search to find the others.", &[&c.rows.len()]), txt(13.0).color(INK_MUTED));
            });
            return;
        };
        let is = c.item.as_ref() == Some(&b.id);
        ui.col(("at", &b.id), bx().fill_w().h(high).pad_xy(0.0, 1.0), |ui| {
            ui.row("row", bx().fill().mid().gap(12.0).pad_xy(8.0, 0.0).round(10.0).bg(if is { ACCENT.fade(0.1) } else { Ink::CLEAR }).hover(if is { ACCENT.fade(0.1) } else { HOVER }), |ui| {
                if pictures {
                    thumb(k, o, ui, &b.id, &b.picture, PIC)
                }
                ui.text(if b.title.trim().is_empty() { t("Untitled") } else { &b.title }, txt(14.0).medium().fill());
                if prices {
                    ui.row("price", bx().w(PRICE), |ui| {
                        let words = b.price.as_ref().map(super::contents::money).unwrap_or_default();
                        ui.text(words, txt(13.0).fill());
                    });
                }
                let r = ui.row("state", bx().w(state).mid().gap(7.0), |ui| {
                    let (words, ink) = if b.waiting || waits(&b.id) { ("Waiting", WARN) } else if b.draft { ("Draft", INK_FAINT) } else { ("Online", WORKS) };
                    dot(ui, ink);
                    if state == STATE {
                        ui.text(t(words), txt(13.0).color(INK_MUTED).fill());
                    }
                });
                drop(r)
            })
            .on_click(on(Msg::Item(Some(b.id.clone()))));
        });
    });
}
fn nothing(o: &Open, ui: &mut U) {
    let c = &o.contents;
    ui.col("nothing", bx().fill().center().gap(4.0).pad(20.0), |ui| {
        if let Some(p) = &c.problem {
            ui.text(p.clone(), txt(13.0).color(INK_MUTED).line(19.0).wrap().center());
            return;
        }
        if c.listing.is_some() && c.rows.is_empty() {
            ui.text(t("Loading…"), txt(13.0).color(INK_FAINT));
            return;
        }
        let words = if c.search.is_empty() { "Nothing here yet" } else { "Nothing has this name" };
        ui.text(t(words), txt(13.0).color(INK_MUTED));
    });
}
// ---- pictures

/// The small picture of a content, or the mark of what has none. `from`: the content that speaks of it.
pub(super) fn thumb(k: &Kalka, o: &Open, ui: &mut U, from: &str, address: &str, side: f32) {
    let b = bx().size(side, side).round(8.0);
    match picture(k, o, from, address, side) {
        Some(p) => drop(ui.image("pic", b, p, 8.0)),
        None => {
            ui.row("pic", b.center().bg(FIELD), |ui| {
                ui.icon(Icon::Image, side * 0.36, INK_FAINT);
            });
        }
    }
}
fn picture(k: &Kalka, o: &Open, from: &str, address: &str, side: f32) -> Option<Picture> {
    let px = side.ceil() as u32 * 2;
    let (name, get) = got(o, from, address, px)?;
    k.site_pictures.at(&name, px, k, || get)
}
/// The whole of a picture, at most so many pixels wide and high.
pub(super) fn whole(k: &Kalka, o: &Open, from: &str, address: &str, most: u32) -> Option<Picture> {
    let (name, get) = got(o, from, address, most)?;
    k.site_pictures.whole(&name, most, k, || get)
}
pub(super) type Get = Box<dyn FnOnce(&kalka_net::Net) -> Option<Vec<u8>> + Send>;
/// Under which name a picture is kept, and how to have its bytes.
pub(super) fn got(o: &Open, from: &str, address: &str, px: u32) -> Option<(String, Get)> {
    if address.is_empty() {
        return None;
    }
    if kalka_here::BROWSER && o.is_code() {
        let file = beside(from, address)?;
        let at = format!("https://{}.machine.kalka{}?{}", o.way.id, kalka_sites::far::FILE, kalka_net::encoded(&file));
        return Some((format!("{}/{file}", o.way.id), Box::new(move |net| net.send(kalka_net::Ask::get(at).stays()).and_then(|a| a.good()).and_then(|a| a.bytes(16 << 20)).ok())));
    }
    if o.is_code() {
        let file = o.root.join(beside(from, address)?);
        return Some((file.to_string_lossy().into_owned(), Box::new(move |_| kalka_here::fs::read(file).ok())));
    }
    let shop = o.site.address.trim_end_matches('/').to_string();
    let from = if o.site.tool == "shopify" { Source::Shopify { shop } } else { Source::Woo { shop } };
    let p = Product { id: String::new(), title: String::new(), about: String::new(), price: None, was: None, picture: address.into(), sold_out: false };
    Some((address.into(), Box::new(move |net| kalka_sites::picture(net, &p, &from, px).ok())))
}
/// Where a folder keeps a picture that a content of it speaks of. Only what is in the folder.
fn beside(from: &str, address: &str) -> Option<String> {
    let address = address.split(['?', '#']).next().filter(|a| !a.contains("://") && !a.contains('\\'))?;
    let mut at: Vec<&str> = match address.starts_with('.') {
        true => {
            let file = from.split_once(':').map_or(from, |f| f.1).split('#').next()?;
            file.rsplit_once('/').map_or(vec![], |f| f.0.split('/').collect())
        }
        false => vec!["public"],
    };
    for part in address.split('/') {
        match part {
            "" | "." => {}
            ".." => drop(at.pop()?),
            p => at.push(p),
        }
    }
    Some(at.join("/"))
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_picture_is_found_beside_what_speaks_of_it() {
        let at = |a: &str| super::beside("item:src/content/blog/first.md", a);
        assert_eq!(at("../../assets/one.jpg").as_deref(), Some("src/assets/one.jpg"));
        assert_eq!(at("./one.jpg").as_deref(), Some("src/content/blog/one.jpg"));
        assert_eq!(at("/images/one.jpg?v=2").as_deref(), Some("public/images/one.jpg"));
        assert_eq!((at("../../../../../etc/passwd"), at("/../../etc/passwd"), at("https://a.example/a.jpg")), (None, None, None))
    }
}
