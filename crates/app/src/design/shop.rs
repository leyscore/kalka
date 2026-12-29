// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where fonts are chosen: the list under the font's field, the one in its place that adds some to the
//! document, and where they come from.
use super::bits::*;
use super::catalogue::{self, Free, State};
use super::fonts::{Family, brought};
use super::write::Act;
use super::{Msg, lacks};
use crate::{Kalka, t};
use kalka_prefs::Prefs;
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Ink, Key, Mods, Rect, bx, title, txt};

/// What the settings of fonts turn on and off.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Source {
    Online,
    Google,
    More,
}
impl Source {
    pub fn of_mut(self, p: &mut Prefs) -> &mut bool {
        match self {
            Source::Online => &mut p.online_fonts,
            Source::Google => &mut p.google_fonts,
            Source::More => &mut p.more_fonts,
        }
    }
}

/// The font under the pointer, or under the arrows, in a list.
#[derive(Clone, PartialEq, Debug)]
pub struct Trying {
    name: String,
    /// Its id in the catalogue.
    web: Option<String>,
}
/// What the canvas shows of it, on all that would take it.
pub fn tried(k: &Kalka) -> Option<kalka_canvas::TriedFont> {
    let (f, e) = (k.design.trying_font.as_ref()?, &k.now().edit);
    if e.typing().is_some() {
        return None;
    }
    let d = &e.doc;
    let missing = k.design.lacks.waiting(d, e.body());
    let all = missing.is_none();
    let of = match (missing, &k.design.fonts.wanted, k.design.style()) {
        (Some(ids), ..) => ids,
        // Chosen, and on its way.
        (None, Some(w), _) if k.pop.is_none() && w.0 == k.now().care.id => w.2.clone(),
        (None, _, Some(s)) => kalka_parts::styles::style_users(d, kalka_parts::styles::style_id(d, s)).into_iter().map(|u| u.0).collect(),
        _ => e.picked().iter().copied().filter(|i| d.is_text_layer(*i)).collect(),
    };
    let file = match &f.web {
        Some(id) => Some(k.design.fonts.web.sampled(id)?),
        None => None,
    };
    (!of.is_empty()).then(|| kalka_canvas::TriedFont { of, all, family: kalka_style::letters::family_css(&f.name), file })
}
/// The one the arrows are on.
pub fn at(k: &Kalka, i: usize) -> Option<Trying> {
    found(k).get(i).map(Row::tried)
}

/// How well a name answers what is typed, 0 the best.
fn rank(low: &str, q: &str) -> Option<u8> {
    let at = low.find(q)?;
    Some(if low == q { 0 } else { 1 + (at > 0) as u8 })
}
/// The families of the catalogue the person wants to see, by name.
fn free(k: &Kalka) -> impl Iterator<Item = &Free> {
    let p = &k.own.prefs;
    let (google, more) = (p.online_fonts && p.google_fonts, p.online_fonts && p.more_fonts);
    k.design.fonts.web.list.iter().filter(move |f| if f.google { google } else { more })
}

enum Row<'a> {
    /// In the document.
    Own(String),
    /// On this computer.
    Here(&'a Family),
    Web(&'a Free),
}
impl Row<'_> {
    fn name(&self) -> &str {
        match self {
            Row::Own(n) => n,
            Row::Here(f) => &f.name,
            Row::Web(f) => &f.family,
        }
    }
    fn tried(&self) -> Trying {
        Trying { name: self.name().into(), web: if let Row::Web(f) = self { Some(f.id.clone()) } else { None } }
    }
    /// Takes it for the picked texts, or in place of one that is missing.
    fn say(&self, instead: Option<&String>) -> crate::Msg {
        if let Some(from) = instead {
            return msg(Msg::Lacks(lacks::Msg::Replace(from.clone(), self.name().into())));
        }
        match self {
            Row::Web(f) => msg(Msg::Free(f.id.clone(), true)),
            r => act(Act::Family(r.name().into())),
        }
    }
}
/// The families that hold what is typed: those of the document first, then the others by name, the
/// computer's before the same one online.
fn found(k: &Kalka) -> Vec<Row<'_>> {
    let q = k.design.query.trim().to_lowercase();
    let own = brought(k.now().edit.doc.sheets());
    let mut out: Vec<Row> = own.iter().filter(|n| rank(&n.to_lowercase(), &q).is_some()).cloned().map(Row::Own).collect();
    let mut here = k.design.fonts.all.iter().filter(|f| rank(&f.low, &q).is_some() && !own.contains(&f.name)).peekable();
    let mut web = free(k).filter(|f| rank(&f.low, &q).is_some() && !own.contains(&f.family)).peekable();
    let first = out.len();
    loop {
        match (here.peek(), web.peek()) {
            (Some(a), Some(b)) if a.low == b.low => {
                web.next();
            }
            (Some(a), Some(b)) if a.low > b.low => out.extend(web.next().map(Row::Web)),
            (Some(_), _) => out.extend(here.next().map(Row::Here)),
            (None, Some(_)) => out.extend(web.next().map(Row::Web)),
            (None, None) => break,
        }
    }
    if !q.is_empty() {
        out[first..].sort_by_key(|r| match r {
            Row::Here(f) => rank(&f.low, &q),
            Row::Web(f) => rank(&f.low, &q),
            Row::Own(_) => None,
        })
    }
    out
}

/// Words in a font once it is known, in the interface's until then.
fn sample<'a>(ui: &mut U<'a>, k: &'a Kalka, from: Option<catalogue::Source>, words: &str, size: f32, high: f32) {
    let look = from.and_then(|s| k.design.fonts.web.look(&s, words, size * ui.scale()));
    ui.stack("sample", bx().fill_w().h(high).clip(), |ui| {
        ui.row("words", bx().fill().mid(), |ui| {
            // Still there under the drawing: it says what it is.
            ui.text(words, txt(size).color(if look.is_some() { Ink::CLEAR } else { INK }).fill());
        });
        if let Some((key, path)) = look {
            ui.paint("drawn", bx().fill(), move |p, r| {
                let color = INK.of(p.light);
                p.text.drawing(p.scene, key, Rect::new(r.x, r.y + r.h / 2.0 + size * 0.35, size, size), color, |_| path.clone())
            });
        }
    });
}

/// The list of fonts. `now` is the one in use.
pub fn families<'a>(ui: &mut U<'a>, k: &'a Kalka, now: Option<&str>, place: Float) {
    const ROW: f32 = 34.0;
    let d = &k.design;
    let instead = d.lacks.replacing.as_ref();
    let all = found(k);
    let at = d.font_at.or_else(|| all.iter().position(|f| Some(f.name()) == now));
    if d.adding {
        ui.popover("free fonts", place, bx().w(340.0), CLOSE, |ui| more(ui, k));
        return;
    }
    ui.popover("fonts", place, bx().w(259.0), CLOSE, |ui| {
        let many = all.len();
        let step = |by: i32| msg(Msg::FontAt((at.map_or(if by > 0 { 0 } else { many as i32 - 1 }, |a| a as i32 + by)).clamp(0, many.max(1) as i32 - 1) as usize));
        let pick = at.and_then(|i| all.get(i)).map_or(CLOSE, |r| r.say(instead));
        ui.row("search", bx().fill_w().h(38.0).mid().gap(8.0).pad_xy(11.0, 0.0), |ui| {
            ui.icon(Icon::Search, 14.0, INK_FAINT);
            ui.field("q", &d.query, Field::new(txt(13.0)).hint(t("Search fonts…")).auto().at(bx().fill()))
                .on_text(|s| msg(Msg::FindFont(s)))
                .on_key(Key::Down, Mods::NONE, step(1))
                .on_key(Key::Up, Mods::NONE, step(-1))
                .on_key(Key::Enter, Mods::NONE, pick);
        });
        ui.hline();
        // Lists still come while it is open: nothing may move under the pointer then, or another font
        // is pressed than the one aimed at.
        let still = d.query.trim().is_empty();
        let word = if k.own.prefs.online_fonts && matches!(d.fonts.web.state, State::Loading | State::Failed) { 33.0 } else { 0.0 };
        if all.is_empty() && !still {
            ui.row("none", bx().fill_w().h(60.0).center(), |ui| {
                ui.text(t("No font found"), txt(13.0).color(INK_FAINT));
            });
        }
        let high = if still { 306.0 - word } else { (many as f32 * ROW).min(306.0) };
        // The one in use is in sight at first, then the one the arrows are on.
        let ticket = at.map(|i| (i, 1 + i as u64 + ((many as u64) << 32)));
        ui.row("in", bx().fill_w().pad(if many > 0 || still { 5.0 } else { 0.0 }), |ui| {
            ui.list("all", bx().fill_w().h(high), many, ROW, ticket, |ui, i| {
                let f = &all[i];
                let trying = f.tried();
                ui.row(i, bx().fill_w().h(ROW).mid().gap(8.0).pad_xy(8.0, 0.0).round(6.0).bg(if at == Some(i) { MENU_HOVER } else { Ink::CLEAR }).hover(MENU_HOVER), |ui| {
                    let from = match f {
                        Row::Web(f) => Some(catalogue::Source::of(f)),
                        Row::Here(f) => f.file.clone().map(|(p, i)| catalogue::Source::File(p, i)),
                        Row::Own(n) => d.fonts.web.named(n).map(catalogue::Source::of),
                    };
                    sample(ui, k, from, f.name(), 14.0, ROW);
                    if Some(f.name()) == now {
                        ui.icon(Icon::Tick, 14.0, INK);
                    }
                    if let Row::Web(f) = f {
                        badge(ui, if d.fonts.web.adding.contains(&f.id) { t("Adding…") } else if f.google { "Google" } else { "Fontsource" })
                    }
                })
                .on_hover(move |on| msg(Msg::TryFont(trying.clone(), on)))
                .on_click(f.say(instead));
            });
        });
        if word > 0.0 {
            ui.hline();
            ui.row("web", bx().fill_w().h(32.0).mid().pad_xy(13.0, 0.0), |ui| {
                ui.text(t(if d.fonts.web.state == State::Failed { "The free catalogue can’t be reached." } else { "Loading free fonts…" }), txt(12.0).color(INK_MUTED).fill());
            });
        }
        ui.hline();
        ui.row("add", bx().fill_w().h(38.0).mid().gap(8.0).pad_xy(13.0, 0.0).hover(MENU_HOVER), |ui| {
            ui.icon(Icon::Plus, 14.0, INK_MUTED);
            ui.text(t("Add font…"), txt(13.0));
        })
        .on_click(msg(Msg::AddFonts(true)));
    });
}
fn badge(ui: &mut U, words: &str) {
    ui.row("badge", bx().h(18.0).center().pad_xy(6.0, 0.0).round(4.0).bg(FIELD), |ui| {
        ui.text(words, txt(11.0).color(INK_MUTED));
    });
}

pub fn settings(ui: &mut U, k: &Kalka) {
    let p = &k.own.prefs;
    popover_title(ui, "Font settings");
    ui.col("in", bx().fill_w().gap(10.0).pad_xy(14.0, 12.0), |ui| {
        let mut one = |s: Source, words: &'static str, on: bool| super::paints::switch(ui, words, on, msg(Msg::FontSource(s)));
        one(Source::Online, "Free fonts online", p.online_fonts);
        if p.online_fonts {
            one(Source::Google, "Google Fonts", p.google_fonts);
            one(Source::More, "Fontsource", p.more_fonts);
        }
        ui.hline();
        ui.row("kept", bx().fill_w().mid().gap(8.0), |ui| {
            ui.text(t("Downloaded previews"), txt(13.0).fill());
            ui.text_button("clear", t("Clear"), false, msg(Msg::ClearFonts));
        });
    });
}

/// The free fonts, to add several to the document or to bring files.
fn more<'a>(ui: &mut U<'a>, k: &'a Kalka) {
    const ROW: f32 = 48.0;
    let d = &k.design;
    let web = &d.fonts.web;
    let q = d.free_query.trim().to_lowercase();
    let mut all: Vec<&Free> = free(k).filter(|f| rank(&f.low, &q).is_some()).collect();
    if !q.is_empty() {
        all.sort_by_key(|f| rank(&f.low, &q))
    }
    let own = brought(k.now().edit.doc.sheets());
    let quiet = txt(13.0).color(INK_MUTED);
    ui.row("title", bx().fill_w().h(40.0).mid().gap(4.0).pad_xy(10.0, 0.0), |ui| {
        ui.small_button("back", Icon::ChevronLeft, false, msg(Msg::AddFonts(false))).tip(t("Back"), "");
        ui.text(t("Add a font"), title().fill()).tip(t("Free fonts are saved in your document with their licence, so it looks the same offline and for your team."), "");
        ui.small_button("sampling", Icon::Letter, d.sampling, msg(Msg::Sampling(!d.sampling))).tip(t("Preview text"), "");
        ui.small_button("choose", Icon::FileIn, false, msg(Msg::ChooseFonts)).tip(t("Choose files…"), t("Drop .woff2, .ttf or .otf files here"));
    });
    ui.col("in", bx().fill_w().pads(12.0, 0.0, 12.0, 12.0).gap(8.0), |ui| {
        let field = |hint| Field::new(txt(13.0)).hint(hint).at(bx().fill());
        let around = bx().fill_w().h(30.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(8.0).bg(FIELD);
        ui.row("find", around, |ui| {
            ui.icon(Icon::Search, 14.0, INK_FAINT);
            ui.field("q", &d.free_query, field(t("Search Google Fonts and Fontsource")).auto()).on_text(|s| msg(Msg::FindFree(s)));
        });
        if d.sampling {
            ui.row("words", around, |ui| {
                ui.icon(Icon::Letter, 14.0, INK_FAINT);
                ui.field("s", &d.free_sample, field(t("Preview text")).auto()).on_text(|s| msg(Msg::FreeSample(s)));
            });
        }
            if all.is_empty() {
                ui.col("none", bx().fill_w().h(ROW * 6.5).center().gap(12.0).round(8.0).border(LINE), |ui| {
                    let words = match web.state {
                        _ if !k.own.prefs.online_fonts => "Free fonts online are turned off in the font settings.",
                        State::Failed => "The free font catalogue can’t be reached. Check your connection and try again.",
                        State::Here => "No free font has that name.",
                        _ => "Loading free fonts…",
                    };
                    ui.text(t(words), quiet);
                    if web.state == State::Failed && k.own.prefs.online_fonts {
                        ui.text_button("again", t("Try again"), false, msg(Msg::TryAgain));
                    }
                });
            } else {
                // A new search begins at its top.
                let ticket = q.bytes().fold(all.len() as u64, |h, b| h.wrapping_mul(31).wrapping_add(b as u64));
                ui.list("all", bx().fill_w().h(ROW * 6.5).clip(), all.len(), ROW, Some((0, ticket)), |ui, i| {
                    let f = all[i];
                    ui.row(i, bx().fill_w().h(ROW).mid().gap(12.0).pads(4.0, 0.0, 14.0, 0.0), |ui| {
                        let many = f.weights.len();
                        let weights = if f.variable { t("Variable").to_string() } else if many == 1 { t("1 weight").into() } else { crate::words::say("{0} weights", &[&many.to_string()]) };
                        let words = d.free_sample.trim();
                        // The sample is the name, unless it shows other words.
                        ui.col("about", bx().fill_w(), |ui| {
                            if !words.is_empty() {
                                ui.text(f.family.clone(), txt(12.0).line(16.0).color(INK_MUTED));
                            }
                            sample(ui, k, Some(catalogue::Source::of(f)), if words.is_empty() { &f.family } else { words }, 20.0, 30.0)
                        })
                        .tip(format!("{}, {weights}, {}", f.family, f.license), "");
                        if own.contains(&f.family) {
                            ui.text(t("Added"), quiet);
                        } else if web.adding.contains(&f.id) {
                            ui.text(t("Adding…"), quiet);
                        } else {
                            ui.text_button("add", t("Add"), false, msg(Msg::Free(f.id.clone(), false)));
                        }
                    });
                });
            }
    })
    .on_files(|f| msg(Msg::DropFonts(f)));
}

#[cfg(test)]
mod tests {
    use super::super::catalogue::Hosts;
    use kalka_ui::{Harness, Key, Mods};
    use serde_json::json;
    use std::io::{BufRead, BufReader, Write};
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{Arc, Mutex};

    const NAMES: [(&str, &str, bool); 12] = [
        ("abeezee", "ABeeZee", true),
        ("abel", "Abel", true),
        ("aboreto", "Aboreto", true),
        ("bricolage-one", "Bricolage One", true),
        ("inter", "Inter", true),
        ("cascadia-code", "Cascadia Code", false),
        ("lobster", "Lobster", true),
        ("mona-sans", "Mona Sans", false),
        ("roboto-mono", "Roboto Mono", true),
        // The catalogue lists no file for these: the first has one for all its weights, the second one of its two
        // weights, the last none.
        ("wood-moving", "Wood Moving", false),
        ("wood-plain", "Wood Plain", false),
        ("wood-none", "Wood None", false),
    ];
    /// Where the field of the family is, for a text alone in the middle of the panel.
    const FAMILY: (f32, f32) = (1270.0, 540.0);
    const UNLISTED: [&str; 2] = ["wood-moving:vf@latest/latin-wght-normal.woff2", "wood-plain@latest/latin-400-normal.woff2"];

    /// A catalogue on this computer: what was asked of it, and where it is.
    fn catalogue(away: Arc<AtomicUsize>) -> (Arc<Mutex<Vec<String>>>, Hosts) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", l.local_addr().unwrap());
        let hosts = Hosts { api: format!("{base}/v1"), files: format!("{base}/files"), notes: format!("{base}/notes") };
        let asked = Arc::new(Mutex::new(vec![]));
        let (log, at) = (asked.clone(), base.clone());
        kalka_here::thread::spawn(move || {
            for mut s in l.incoming().flatten() {
                let (log, at, away) = (log.clone(), at.clone(), away.clone());
                kalka_here::thread::spawn(move || {
                    let mut r = BufReader::new(s.try_clone().unwrap());
                    let mut first = String::new();
                    r.read_line(&mut first).unwrap();
                    let mut h = String::new();
                    while r.read_line(&mut h).is_ok_and(|n| n > 2) {
                        h.clear()
                    }
                    let path = first.split(' ').nth(1).unwrap_or("").to_string();
                    log.lock().unwrap().push(path.clone());
                    let one = |id: &str| {
                        let n = NAMES.iter().find(|n| n.0 == id)?;
                        let wood = id.starts_with("wood");
                        let mut v = json!({"id": id, "family": n.1, "subsets": ["latin"], "weights": [400, 700], "styles": ["normal"], "defSubset": "latin", "variable": id == "inter" || id == "wood-moving", "license": "OFL-1.1", "type": if n.2 { "google" } else { "other" },
                            "unicodeRange": {"latin": "U+0000-00FF"}, "variants": {"400": {"normal": {"latin": {"url": {"ttf": format!("{at}/files/{id}@latest/latin-400-normal.ttf")}}}}, "700": {"normal": {"latin": {"url": {"ttf": format!("{at}/files/{id}@latest/latin-700-normal.ttf")}}}}}});
                        if wood {
                            v["variants"] = json!({})
                        }
                        Some(v)
                    };
                    let body: Option<Vec<u8>> = if away.load(Ordering::SeqCst) > 0 {
                        None
                    } else if path == "/v1/fonts" {
                        Some(json!(NAMES.iter().filter_map(|n| one(n.0)).collect::<Vec<_>>()).to_string().into())
                    } else if let Some(id) = path.strip_prefix("/v1/fonts/") {
                        one(id).map(|v| v.to_string().into())
                    } else if path == "/v1/variable/wood-moving" {
                        Some(json!({"axes": {"wght": {"min": "100", "max": "900"}}}).to_string().into())
                    } else if let Some(p) = path.strip_prefix("/files/wood") {
                        let there = UNLISTED.iter().any(|u| u.strip_prefix("wood") == Some(p));
                        there.then(|| kalka_here::fs::read(format!("{}/../export/fonts/inter-latin.woff2", env!("CARGO_MANIFEST_DIR"))).unwrap())
                    } else if let Some(p) = path.strip_prefix("/files/") {
                        let font = ["bricolage-grotesque-latin", "geist-mono-latin", "geist-latin"][p.bytes().map(usize::from).sum::<usize>() % 3];
                        kalka_here::fs::read(format!("{}/../gfx/fonts/{font}.ttf", env!("CARGO_MANIFEST_DIR"))).ok()
                    } else {
                        path.starts_with("/notes/").then(|| b"The licence, in full.".to_vec())
                    };
                    let (status, body) = body.map_or(("404 Not Found", vec![]), |b| ("200 OK", b));
                    let _ = write!(s, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                    let _ = s.write_all(&body);
                });
            }
        });
        (asked, hosts)
    }

    fn app(hosts: Hosts) -> Option<(Harness<crate::Kalka>, kalka_doc::Id)> {
        let mut d = kalka_files::blank();
        let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 300.0));
        d.read_nodes("<p data-kalka-name='Words' style='font-family:Geist'>Hello</p>", board);
        d.start_history();
        let id = d.walk(board).find(|i| d.layer_name(*i) == "Words").unwrap();
        let mut k = crate::Kalka::new(Arc::new(|| {}));
        k.add(crate::state::Tab::new(d, None));
        k.design.fonts.web.hosts = hosts;
        let mut h = Harness::new(k, 1440.0, 1000.0);
        if !h.open_gpu() {
            return None;
        }
        h.app.now_mut().edit.pick([id]);
        h.until(|k| k.design.reader.seen.as_ref().is_some_and(|s| s.is_text()));
        h.frame();
        Some((h, id))
    }
    fn shot(h: &mut Harness<crate::Kalka>, name: &str) {
        let Ok(folder) = std::env::var("KALKA_SHOTS") else { return };
        h.scale = 2.0;
        for _ in 0..4 {
            h.pixels();
            let mut turns = 0;
            h.until(|_| {
                turns += 1;
                turns > 60
            })
        }
        h.shot(&format!("{folder}/{name}.png"));
        h.scale = 1.0;
        h.frame()
    }

    #[test]
    fn a_free_font_is_found_taken_and_undone() {
        let (asked, hosts) = catalogue(Default::default());
        let Some((mut h, id)) = app(hosts) else { return };
        h.until(|k| !k.design.fonts.web.list.is_empty());
        assert_eq!(*asked.lock().unwrap(), ["/v1/fonts"], "only the list is asked, for a font that is not in the document");
        h.click_text("Geist");
        h.until(|k| !k.design.fonts.web.list.is_empty() && !k.design.fonts.all.is_empty());
        shot(&mut h, "font-list");
        h.type_text("bricolage o");
        h.frame();
        h.until(|k| !k.design.fonts.web.looks_empty());
        assert!(h.sees("Google"));
        h.key(Key::Enter, Mods::NONE);
        h.until(|k| k.now().edit.doc.style(id, "font-family").contains("Bricolage One"));
        let t = h.app.now();
        let css = t.edit.doc.sheets().iter().find(|s| s.file == "fonts/fonts.css").unwrap().css.to_string();
        assert_eq!((css.matches("@font-face").count(), css.matches("unicode-range: U+0000-00FF;").count()), (2, 2), "{css}");
        assert_eq!(t.files.read("fonts/bricolage-one/LICENSE.txt").unwrap(), b"The licence, in full.");
        assert!(t.files.read("fonts/bricolage-one/latin-700-normal.ttf").is_some());
        let list: serde_json::Value = serde_json::from_slice(&t.files.read("fonts/fonts.json").unwrap()).unwrap();
        let f = &list["families"][0];
        assert_eq!((&f["source"], &f["license"], &f["catalogueId"], f["faces"].as_array().unwrap().len()), (&json!("fontsource"), &json!("OFL-1.1"), &json!("bricolage-one"), 2));
        // Saved with its licence, and there again.
        let to = std::env::temp_dir().join(format!("kalka-free-{}.kalka", kalka_here::run_number()));
        let names = ["fonts/fonts.json", "fonts/bricolage-one/LICENSE.txt", "fonts/bricolage-one/latin-400-normal.ttf", "fonts/bricolage-one/latin-700-normal.ttf"];
        let added = names.map(|f| (f.to_string(), t.files.read(f).unwrap().into())).into();
        kalka_files::Folder::default().save_as(&kalka_files::Copier::default().copy(&t.edit.doc), &added, &to).unwrap();
        let (_, f) = kalka_files::open(&to).unwrap();
        assert!(names.iter().all(|n| f.read(n).is_some()));
        kalka_here::fs::remove_file(&to).unwrap();
        // One step takes it all back.
        h.app.now_mut().edit.undo();
        let doc = &h.app.now().edit.doc;
        assert!(super::brought(doc.sheets()).is_empty() && doc.style(id, "font-family").contains("Geist"));
    }

    /// Nearly a third of the catalogue lists no file: they are found all the same, tried and taken.
    #[test]
    fn a_font_with_no_file_listed_is_taken_all_the_same() {
        let (_, hosts) = catalogue(Default::default());
        let Some((mut h, id)) = app(hosts) else { return };
        for (name, file, weight) in [("Wood Moving", "wood-moving/latin-wght-normal.woff2", "100 900"), ("Wood Plain", "wood-plain/latin-400-normal.woff2", "400")] {
            let now = if name == "Wood Moving" { "Geist" } else { "Wood Moving" };
            h.click_text(now);
            h.until(|k| !k.design.fonts.web.list.is_empty() && !k.design.fonts.all.is_empty());
            h.type_text(name);
            h.frame();
            let web = name.to_lowercase().replace(' ', "-");
            h.until(|k| k.design.fonts.web.sampled(&web).is_some());
            h.key(Key::Enter, Mods::NONE);
            h.until(|k| k.now().edit.doc.style(id, "font-family").contains(name));
            let t = h.app.now();
            assert!(t.files.read(&format!("fonts/{file}")).is_some());
            let css = t.edit.doc.sheets().iter().find(|s| s.file == "fonts/fonts.css").unwrap().css.to_string();
            assert!(css.contains(&format!("font-weight: {weight};")), "{css}");
            h.until(|k| k.design.reader.seen.as_ref().is_some_and(|s| s.is_text()));
            h.frame();
            h.frame();
            assert!(h.sees(name));
        }
        // One with no file at all says so, leaves the text as it was, and is not offered again.
        let had = h.app.now().edit.doc.style(id, "font-family").to_string();
        h.app.design.fonts.web.list.iter().find(|f| f.family == "Wood None").unwrap();
        h.app.add_free("wood-none", true);
        h.until(|k| k.design.fonts.web.adding.is_empty());
        h.frame();
        assert!(h.sees("Wood None could not be added. Fontsource has no file for this font."));
        assert_eq!(h.app.now().edit.doc.style(id, "font-family").to_string(), had);
        assert!(h.app.design.fonts.web.named("Wood None").is_none());
    }

    /// An agent wrote `font` after `font-family`: the one a person chooses is seen all the same.
    #[test]
    fn a_font_is_taken_where_two_are_said() {
        let (_, hosts) = catalogue(Default::default());
        let Some((mut h, id)) = app(hosts) else { return };
        let d = &mut h.app.now_mut().edit.doc;
        d.begin("Write");
        d.set_css(id, "font-family: Abel; color: red; font: 500 60px/80px Inter, 'Geist', serif; margin: 0");
        d.commit();
        for name in ["Lobster", "Abel"] {
            h.until(|k| k.design.reader.seen.as_ref().is_some_and(|s| s.is_text()) && k.design.fonts.web.state == super::State::Here);
            h.app.add_free(&name.to_lowercase(), true);
            h.until(|k| k.design.fonts.web.adding.is_empty() && k.design.fonts.wanted.is_none());
            h.frame();
            h.frame();
            let css = h.app.now().edit.doc.attr(id, kalka_doc::name::STYLE).to_string();
            assert_eq!(css, format!("color: red; font: 500 60px/80px Inter, 'Geist', serif; font-family: {name}; margin: 0"));
            assert!(h.sees(name));
        }
    }

    /// With the real catalogue, by hand: `KALKA_REAL_FONTS="26F Galaxy Hebrew,Inter"`, and
    /// `KALKA_DOC=folder KALKA_LAYER=name` for a layer of a document.
    #[test]
    fn fonts_of_the_real_catalogue_are_taken() {
        let Ok(names) = std::env::var("KALKA_REAL_FONTS") else { return };
        let Some((mut h, mut id)) = app(Hosts::default()) else { return };
        if let (Ok(doc), Ok(layer)) = (std::env::var("KALKA_DOC"), std::env::var("KALKA_LAYER")) {
            let (doc, files) = kalka_files::open(doc.as_ref()).unwrap();
            id = doc.walk(doc.pages()[0].body).find(|i| doc.layer_name(*i) == layer).unwrap();
            h.app.add(crate::state::Tab::new(doc, None));
            h.app.now_mut().files = Arc::new(crate::files::Files::new(Some(files), Default::default()));
            h.app.now_mut().edit.pick([id]);
            h.until(|k| k.design.reader.seen.as_ref().is_some_and(|s| s.is_text()));
            h.frame()
        }
        for name in names.split(',') {
            let began = std::time::Instant::now();
            let now = h.app.now().edit.doc.style(id, "font-family").trim_matches('"').split('"').next().unwrap().to_string();
            if std::env::var("KALKA_DOC").is_ok() {
                h.click(FAMILY.0, FAMILY.1)
            } else {
                h.click_text(now.split(',').next().unwrap());
            }
            h.until(|k| !k.design.fonts.web.list.is_empty() && !k.design.fonts.all.is_empty());
            h.type_text(name);
            h.frame();
            let web = h.app.design.fonts.web.named(name).unwrap().id.clone();
            h.until(|k| k.design.fonts.web.sampled(&web).is_some());
            let seen = began.elapsed();
            eprintln!("{name}: seen after {seen:?}");
            h.key(Key::Enter, Mods::NONE);
            while !h.app.now().edit.doc.style(id, "font-family").contains(name) {
                assert!(began.elapsed().as_secs() < 90, "{name} never came: {}", h.app.now().edit.doc.style(id, "font-family"));
                h.wait(0.01);
                h.app.take_fonts()
            }
            for _ in 0..3 {
                h.wait(0.3)
            }
            h.until(|k| k.design.reader.seen.as_ref().is_some_and(|s| s.is_text()));
            h.frame();
            assert!(h.app.now().edit.doc.style(id, "font-family").contains(name));
            eprintln!("{name}: taken after {:?}", began.elapsed());
            shot(&mut h, &format!("real-{web}"));
        }
    }

    /// What the canvas says of the fonts the document does not bring.
    #[test]
    fn fonts_that_are_missing_are_offered_or_replaced() {
        let (_, hosts) = catalogue(Default::default());
        let Some((mut h, id)) = app(hosts) else { return };
        let d = &mut h.app.now_mut().edit.doc;
        let b = d.parent(id).unwrap();
        d.begin("Fonts");
        d.set_style(id, "font-family", "Abel");
        for one in d.read_layers("<p style='font-family:Lobster'>One</p><p style='font-family:\"Never Sold\", serif'>Two</p><p style='font-family:\"Never Sold\"'>Three</p><p style='font-family:serif'>Four</p>") {
            d.insert(one, b, kalka_doc::NONE)
        }
        d.commit();
        h.until(|k| !k.design.lacks.free.is_empty() && !k.design.lacks.gone.is_empty());
        h.frame();
        h.frame();
        assert_eq!(h.app.design.lacks.gone, [("Never Sold".to_string(), 2)]);
        assert!(h.sees("3 fonts to check") && !h.sees("Lobster"), "how many, not which");
        h.click_text("3 fonts to check");
        h.wait(0.01);
        h.wait(0.5);
        assert!(h.sees("Lobster") && h.sees("Abel") && h.sees("Add all") && h.sees("2 layers"));
        shot(&mut h, "font-lacks");
        let r = h.tipped("Select layers").unwrap();
        h.click(r.x + 5.0, r.y + 5.0);
        assert_eq!(h.app.now().edit.picked().len(), 2);
        h.click_text("Replace…");
        h.frame();
        h.frame();
        h.type_text("inter");
        h.frame();
        shot(&mut h, "font-instead");
        h.key(Key::Enter, Mods::NONE);
        h.frame();
        h.frame();
        assert!(h.app.design.lacks.gone.is_empty() && !h.app.now().edit.doc.outer_html(b).contains("Never"));
        h.app.now_mut().edit.undo();
        h.frame();
        assert_eq!(h.app.design.lacks.gone.len(), 1);
        h.click_text("Add all");
        h.until(|k| super::brought(k.now().edit.doc.sheets()).contains(&"Lobster".to_string()));
        h.frame();
        h.frame();
        assert!(!h.app.design.lacks.free.contains(&"Lobster".to_string()));
    }

    /// Twenty of them say no more than one, and go in two presses.
    #[test]
    fn many_missing_fonts_are_replaced_at_once() {
        let (_, hosts) = catalogue(Default::default());
        let Some((mut h, id)) = app(hosts) else { return };
        let d = &mut h.app.now_mut().edit.doc;
        let b = d.parent(id).unwrap();
        d.begin("Fonts");
        d.set_style(id, "font-family", "Inter");
        let names = ["Abel", "Lobster", "Aeonik Pro", "Akkurat", "Avenir Next", "Basis Grotesque", "Circular", "Cera Pro", "Founders Grotesk", "Gilroy", "Gotham", "Graphik", "Neue Haas Unica", "Proxima Nova", "Recoleta", "Sohne", "Suisse Intl", "Tiempos Text", "Visby", "Whyte"];
        for f in names {
            for one in d.read_layers(&format!("<p style='font-family:\"{f}\"'>One</p>")) {
                d.insert(one, b, kalka_doc::NONE)
            }
        }
        d.commit();
        h.until(|k| !k.design.lacks.free.is_empty() && !k.design.lacks.gone.is_empty());
        assert_eq!((h.app.design.lacks.free.len(), h.app.design.lacks.gone.len()), (2, 18), "{:?}", h.app.design.lacks.gone);
        h.wait(0.01);
        h.wait(0.5);
        assert!(h.sees("20 fonts to check") && !h.sees("Gotham"));
        shot(&mut h, "fonts-pill");
        h.click_text("20 fonts to check");
        h.wait(0.01);
        h.wait(0.5);
        shot(&mut h, "fonts-open");
        h.click_text("Replace all…");
        h.frame();
        h.frame();
        h.type_text("inter");
        h.frame();
        shot(&mut h, "fonts-instead");
        h.key(Key::Enter, Mods::NONE);
        h.wait(0.01);
        h.wait(0.5);
        assert!(h.app.design.lacks.gone.is_empty() && h.sees("18 fonts replaced with Inter."), "{:?}", h.app.design.lacks.gone);
        shot(&mut h, "fonts-done");
        h.click_text("Undo");
        h.frame();
        h.frame();
        assert_eq!(h.app.design.lacks.gone.len(), 18);
        // The card goes back up, now that nothing is said over it.
        h.wait(0.5);
        h.click_text("Add all");
        h.until(|k| k.design.lacks.free.is_empty());
        h.frame();
        assert!(h.sees("2 fonts added."));
    }

    #[test]
    fn fonts_are_added_from_their_window() {
        let away = Arc::new(AtomicUsize::new(1));
        let (_, hosts) = catalogue(away.clone());
        let Some((mut h, id)) = app(hosts) else { return };
        h.click_text("Geist");
        h.frame();
        h.click_text("Add font…");
        h.until(|k| k.design.fonts.web.state == super::State::Failed);
        h.frame();
        away.store(0, Ordering::SeqCst);
        h.click_text("Try again");
        h.until(|k| k.design.fonts.web.state == super::State::Here);
        h.frame();
        assert!(h.sees("ABeeZee") && h.tipped("ABeeZee, 2 weights, OFL-1.1").is_some());
        shot(&mut h, "font-window");
        h.click_text("Search Google Fonts and Fontsource");
        h.type_text("lob");
        h.frame();
        h.frame();
        assert!(h.sees("Lobster") && !h.sees("ABeeZee"));
        h.click_text("Add");
        h.until(|k| !super::brought(k.now().edit.doc.sheets()).is_empty());
        h.frame();
        assert!(h.sees("Added"));
        assert!(h.app.now().edit.doc.style(id, "font-family").contains("Geist"), "the text keeps its own");
        // Back in the list, then out of it.
        h.key(Key::Esc, Mods::NONE);
        h.frame();
        // The person can keep Kalka from asking anything online.
        let r = h.tipped("Font settings").unwrap().center();
        h.click(r.0, r.1);
        h.frame();
        shot(&mut h, "font-settings");
        let r = h.find("Free fonts online").unwrap();
        h.click(r.right() - 10.0, r.center().1);
        h.click(r.right() + 10.0, r.center().1);
        h.frame();
        h.frame();
        assert!(!h.app.own.prefs.online_fonts && !h.sees("Google Fonts"));
        h.key(Key::Esc, Mods::NONE);
        h.frame();
        h.click_text("Geist");
        h.frame();
        assert!(h.sees("Lobster") && !h.sees("Abel"), "what is in the document stays");
    }
}
