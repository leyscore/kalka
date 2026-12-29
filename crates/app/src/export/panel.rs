// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the person takes away: how it looks, the files it becomes, and the button that makes them, held at the foot
//! of the panel. The Design panel keeps one line of it.
use super::{Ground, Msg, PRESETS, Pop, SHOWN, Seen, can_be_films, drawn, film, film_view, msg, pictures, target, targets, too_large};
use crate::design::bits::{U, empty, ends, head, label, line, small};
use crate::design::hair;
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_export::{Format, PANEL, Setting, file_stem, read_settings, safe_name};
use kalka_style::value;
use kalka_ui::theme::*;
use kalka_ui::{Align, Float, Icon, Item, Look, Rect, bx, title, txt};

const NAME: &str = "Export";

/// The section of the Design panel. `lined`: names of empty sections come before.
pub(crate) fn section(ui: &mut U, k: &Kalka, lined: bool) {
    let list = read_settings(&k.now().edit.doc, target(k));
    if list.is_empty() {
        if !lined {
            hair(ui, NAME)
        }
        return empty(ui, NAME, |ui| small(ui, Icon::Plus, "Add an export", false, msg(Msg::Open(true))));
    }
    ui.col(NAME, bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, NAME, |ui| small(ui, Icon::Plus, "Add an export", false, msg(Msg::Add)));
        let one = |s: &Setting| if s.format.is_picture() || s.format.is_film() { format!("{} {}", s.format.label(), times(s.scale)) } else { s.format.label().into() };
        ui.row("files", bx().fill_w().h(28.0).mid().gap(4.0).pads(10.0, 0.0, 9.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.text(list.iter().map(one).collect::<Vec<_>>().join(", "), txt(13.0).fill());
            ui.icon(Icon::Chevron, 12.0, INK_FAINT);
        })
        .on_click(msg(Msg::Open(true)));
    });
}

/// The panel while something is exported. It follows what is picked, so that one layer after another can leave.
pub(crate) fn view<'a>(ui: &mut U<'a>, k: &'a Kalka) {
    ui.row("back", bx().fill_w().h(46.0).mid().gap(4.0).pad_xy(9.0, 0.0), |ui| {
        ui.small_button("back", Icon::ChevronLeft, false, msg(Msg::Open(false))).tip(t("Back to design"), "");
        ui.text(t(NAME), title());
    });
    ui.hline();
    let d = &k.now().edit.doc;
    let all = targets(k);
    let list = read_settings(d, all[0]);
    let nothing = matches!(&k.export.looks[..], [Err(why)] if *why == super::work::NOTHING.0);
    let film = super::film_of(k, &all).filter(|_| !nothing);
    ui.col("export", bx().fill().pads(0.0, 4.0, 0.0, 20.0).scroll(), |ui| {
        ui.col("what", bx().fill_w().pad_xy(14.0, 0.0), |ui| {
            about(ui, k, &all);
            looks(ui, k, all.len())
        });
        if nothing {
            return;
        }
        if let Some((i, s)) = film {
            return film_view::settings(ui, k, i, s, &all);
        }
        if list.is_empty() {
            return first(ui, can_be_films(k, &all));
        }
        ui.col("files", bx().fill_w().gap(6.0).pads(14.0, 8.0, 14.0, 0.0), |ui| {
            head(ui, "Files", |ui| small(ui, Icon::Plus, "Add an export", false, msg(Msg::Add)));
            for (i, s) in list.iter().enumerate() {
                line(ui, i, |ui| file(ui, k, i, *s, &all));
                if s.format.is_film() {
                    line(ui, ("film", i), |ui| paces(ui, k, i, *s, &all))
                }
            }
            if all.iter().skip(1).take(500).any(|i| read_settings(d, *i) != list) {
                ui.text(t("These layers had other files. Those above are for all of them."), txt(12.0).line(18.0).color(INK_MUTED).fill().wrap());
            }
        });
    });
    if !nothing && !list.is_empty() {
        ui.hline();
        match &k.export.done {
            Some(d) => film_view::foot(ui, k, d),
            None => foot(ui, k, &all, &list, film.map(|f| f.1)),
        }
    }
}

/// What is taken: its name, and a line about it.
fn about(ui: &mut U, k: &Kalka, all: &[Id]) {
    let (name, words) = match all[..] {
        [one] => {
            let (layers, name) = drawn(k, one);
            let page = one == k.now().edit.body();
            let words = match (page, layers.len()) {
                (true, 0) => crate::design::nothing_yet(k),
                (true, 1) => t("1 artboard").into(),
                (true, n) => say("{0} artboards", &[&n]),
                _ => k.export.looks.first().and_then(|l| l.as_ref().ok()).map_or(String::new(), |l| sides(l.1, 1.0)),
            };
            (name, words)
        }
        _ => {
            let mut names: Vec<String> = all.iter().take(SHOWN).map(|i| drawn(k, *i).1).collect();
            names.dedup();
            (say("{0} layers", &[&all.len()]), names.join(", "))
        }
    };
    ui.col("name", bx().fill_w().pads(0.0, 10.0, 0.0, 12.0).gap(2.0), |ui| {
        ui.text(name, txt(14.0).semibold().fill());
        let style = txt(13.0).line(18.0).color(INK_MUTED).fill();
        ui.text(words, if all.len() > 1 { style } else { style.wrap() });
    });
}

/// The pictures of what is taken: one, large, or the first ones side by side and how many more there are.
fn looks(ui: &mut U, k: &Kalka, n: usize) {
    let seen = &k.export.looks;
    if n == 1 {
        return look(ui, 0, seen.first(), if matches!(seen.first(), Some(Err(_))) { 96.0 } else { 232.0 }, 14.0);
    }
    let across = if n == 2 || n == 4 { 2 } else { 3 };
    let shown = n.min(SHOWN);
    ui.col("looks", bx().fill_w().gap(6.0), |ui| {
        for row in 0..shown.div_ceil(across) {
            ui.row(row, bx().fill_w().gap(6.0), |ui| {
                for i in row * across..(row + 1) * across {
                    if i >= shown {
                        ui.space(0.0);
                        ui.stack(i, bx().fill_w().h(1.0), |_| {});
                    } else if i == pictures(n) {
                        ui.row(i, bx().fill_w().h(84.0).center().round(8.0).bg(FIELD), |ui| {
                            ui.text(format!("+{}", n - i), txt(14.0).medium().color(INK_MUTED));
                        });
                    } else {
                        look(ui, i, seen.get(i), if across == 2 { 112.0 } else { 84.0 }, 8.0)
                    }
                }
            });
        }
    });
}
/// One picture on the ground of the canvas, whole and never larger than it was drawn at.
fn look(ui: &mut U, i: usize, seen: Option<&Seen>, h: f32, edge: f32) {
    let b = bx().fill_w().h(h).round(if h > 200.0 { 10.0 } else { 8.0 }).bg(CANVAS).clip();
    let (p, on) = match seen {
        Some(Ok((p, _, on))) => (*p, *on),
        _ => {
            ui.row(i, b.center().pad_xy(edge, 0.0), |ui| match seen {
                Some(Err(why)) if !why.is_empty() => {
                    ui.text(t(why), txt(13.0).line(18.0).color(INK_MUTED).fill().wrap().center());
                }
                _ if h > 200.0 => label(ui, "Drawing the preview…"),
                _ => {}
            });
            return;
        }
    };
    let b = match on {
        Some(Ground::Light) => b.bg(Ink::same(0xeeeeecff)),
        Some(Ground::Dark) => b.bg(Ink::same(0x171718ff)),
        None => b,
    };
    ui.paint(i, b, move |c, r| {
        let r = r.grown(-edge);
        let z = (r.w / p.w as f32).min(r.h / p.h as f32).min(1.0);
        let (w, h) = (p.w as f32 * z, p.h as f32 * z);
        c.scene.image(Rect::new(r.x + (r.w - w) / 2.0, r.y + (r.h - h) / 2.0, w, h), p, 0.0, 1.0)
    });
}

/// What a format is good for.
fn good_for(f: Format) -> &'static str {
    match f {
        Format::Png => "Exact picture",
        Format::Jpg => "Light photo",
        Format::Webp => "Light picture for the web",
        Format::Svg => "Sharp at any size",
        Format::Pdf => "To print or send",
        Format::Pptx => "Slides to edit",
        Format::Mp4 => "Video that plays everywhere",
        Format::Webm => "Light video for the web",
        Format::Gif => "Plays by itself in a message",
        _ => "Web page",
    }
}
/// No file yet: all that it could be.
fn first(ui: &mut U, films: bool) {
    // The words of a line are on the edge of the picture, its ground goes 10 further.
    ui.col("first", bx().fill_w().pads(4.0, 8.0, 4.0, 0.0), |ui| {
        ui.col("head", bx().fill_w().pad_xy(10.0, 0.0), |ui| head(ui, "Choose a format", |_| {}));
        for f in formats(films) {
            ui.row(f.label(), bx().fill_w().h(34.0).mid().pad_xy(10.0, 0.0).round(8.0).hover(FIELD), |ui| {
                ui.text(f.label(), txt(13.0).medium().fill());
                ui.text(t(good_for(f)), txt(13.0).color(INK_MUTED));
            })
            .on_click(msg(Msg::First(f)));
        }
    });
}

fn formats(films: bool) -> impl Iterator<Item = Format> {
    PANEL.into_iter().filter(move |f| films || !f.is_film())
}

/// One file: its format, how large, and what that makes.
fn file(ui: &mut U, k: &Kalka, i: usize, s: Setting, all: &[Id]) {
    let layers = all.len();
    ui.stack("format", bx().w(82.0).h(28.0), |ui| {
        ui.choice("v", s.format.label(), open(k, Pop::Format(i)));
        if is_open(k, Pop::Format(i)) {
            let items = formats(can_be_films(k, all)).map(|f| Item::new(f.label(), msg(Msg::Format(i, f))).on(f == s.format)).collect();
            ui.menu("menu", Float::Under(4.0), 140.0, items, crate::Msg::Pop(None))
        }
    });
    let sized = s.format.is_picture() || s.format.is_film();
    if sized {
        scale(ui, k, i, s.scale)
    }
    let size = k.export.looks.first().and_then(|l| l.as_ref().ok()).map(|l| super::size_of(k, all, s, l.1));
    let words = match size {
        _ if !sized => t(good_for(s.format)).into(),
        Some(size) if too_large(s, size) => t("Too large").into(),
        Some(size) if layers == 1 && s.format.is_film() => film::size(size, s).map_or(String::new(), |(w, h)| format!("{w} × {h}")),
        Some(size) if layers == 1 => sides(size, s.scale),
        _ if layers > 1 => say("{0} files", &[&layers]),
        _ => String::new(),
    };
    let wrong = words == t("Too large");
    ui.text(words, txt(12.0).color(if wrong { DANGER } else { INK_MUTED }).fill().right());
    let web = s.format == Format::Html;
    ends(ui, 1 + web as usize, |ui| {
        if web {
            ui.stack("more", bx().size(24.0, 24.0), |ui| {
                small(ui, Icon::More, "More options", is_open(k, Pop::More(i)), open(k, Pop::More(i)));
                if is_open(k, Pop::More(i)) {
                    let items = vec![Item::new(t("Images inside the file"), msg(Msg::Embed)).on(!k.export.linked)];
                    ui.menu("menu", Float::UnderRight(4.0), 200.0, items, crate::Msg::Pop(None))
                }
            });
        }
        small(ui, Icon::Minus, "Remove", false, msg(Msg::Remove(i)))
    })
}
pub(super) fn is_open(k: &Kalka, p: Pop) -> bool {
    k.pop == Some(crate::Pop::Export(p))
}
pub(super) fn open(k: &Kalka, p: Pop) -> crate::Msg {
    crate::Msg::Pop((!is_open(k, p)).then_some(crate::Pop::Export(p)))
}
pub(super) fn times(scale: f32) -> String {
    format!("{}x", value::show(scale, 2))
}
/// The sides of a picture in pixels.
pub(super) fn sides(size: [f32; 2], scale: f32) -> String {
    let [w, h] = size.map(|v| (v * scale - 0.01).ceil().max(1.0));
    format!("{w} × {h}")
}
fn scale(ui: &mut U, k: &Kalka, i: usize, now: f32) {
    ui.stack("scale", bx().w(64.0).h(28.0).justify(Align::End), |ui| {
        ui.value("v", &times(now), Look { prose: true, ..Look::default() }, move |e| msg(Msg::Type(i, e)));
        let m = open(k, Pop::Scale(i));
        ui.row("more", bx().size(26.0, 28.0).center(), |ui| {
            ui.icon(Icon::ChevronDown, 12.0, if ui.hot() { INK } else { INK_FAINT });
        })
        .on_press(move |_| m.clone());
        if is_open(k, Pop::Scale(i)) {
            let items = PRESETS.map(|p| Item::new(times(p), msg(Msg::Scale(i, p))).on(p == now));
            ui.menu("menu", Float::Under(4.0), 110.0, items.into(), crate::Msg::Pop(None))
        }
    });
}

/// Of a film: how many pictures a second, and how long it is.
fn paces(ui: &mut U, k: &Kalka, i: usize, s: Setting, all: &[Id]) {
    ui.stack("pace", bx().w(82.0).h(28.0), |ui| {
        ui.choice("v", &say("{0} fps", &[&s.fps]), open(k, Pop::Pace(i))).tip(t("Pictures in a second"), "");
        if is_open(k, Pop::Pace(i)) {
            let items = s.format.paces().map(|p| Item::new(say("{0} fps", &[&p]), msg(Msg::Pace(i, p))).on(p == s.fps));
            ui.menu("menu", Float::Under(4.0), 110.0, items.into(), crate::Msg::Pop(None))
        }
    });
    let words = |s: f32| format!("{} s", value::show(s, 2));
    if let Some((_, whole)) = super::page_scenes(k, all) {
        ui.text(words(whole.ends() as f32 / 1000.0), txt(12.0).color(INK_MUTED).fill().right());
        return;
    }
    ui.row("length", bx().w(64.0).h(28.0), |ui| {
        let long = words(film::length(&k.now().edit.doc, all[0], s));
        ui.value("v", &long, Look { prose: true, ..Look::default() }, move |e| msg(Msg::Length(i, e))).tip(t("Length. Empty it to follow the animations."), "");
    });
}

/// How the last export went, or something else.
pub(super) fn said(ui: &mut U, k: &Kalka, otherwise: String) {
    ui.row("said", bx().fill_w().gap(6.0), |ui| {
        let (icon, words, ink) = match &k.export.said {
            Some(Ok(w)) => (Some((Icon::Check, ACCENT_TEXT)), w.clone(), INK),
            Some(Err(w)) => (Some((Icon::Alert, DANGER)), w.clone(), DANGER),
            None => (None, otherwise, INK_MUTED),
        };
        if let Some((icon, ink)) = icon {
            ui.row("icon", bx().size(14.0, 18.0).center(), |ui| {
                ui.icon(icon, 14.0, ink);
            });
        }
        ui.text(words, txt(12.0).line(18.0).color(ink).fill().wrap().lines(4));
    });
}
/// What will be on the disk, or how it went, and the button.
fn foot(ui: &mut U, k: &Kalka, all: &[Id], list: &[Setting], film: Option<Setting>) {
    ui.col("foot", bx().fill_w().pads(14.0, 12.0, 14.0, 14.0).gap(10.0), |ui| {
        match film.filter(|_| k.export.said.is_none()) {
            Some(s) => film_view::becomes(ui, k, s, all),
            None => said(ui, k, becomes(k, all, list)),
        }
        let busy = k.export.making.is_some() || k.export.writing.is_some();
        // Films take their time: how far they are, and a way out.
        let films = k.export.progress.share().filter(|_| k.export.making.is_some());
        let words = match all[..] {
            _ if films.is_some() => String::new(),
            _ if busy => t("Exporting…").into(),
            [one] => say("Export {0}", &[&short(&drawn(k, one).1)]),
            _ => say("Export {0}", &[&say("{0} layers", &[&all.len()])]),
        };
        let (bg, hover, ink) = if busy { (PILL, PILL, INK_MUTED) } else { (ACCENT, ACCENT_HOVER, Ink::WHITE) };
        let go = ui.row("go", bx().fill_w().h(36.0).center().pad_xy(12.0, 0.0).round(8.0).clip().bg(bg).hover(hover), |ui| {
            match films {
                Some(x) => {
                    ui.paint("done", bx().fill().float(Float::At(0.0, 0.0)), move |p, r| p.round(Rect::new(r.x, r.y, (r.w * x).max(16.0), r.h), 8.0, ACCENT_SOFT));
                    let words = if ui.hot() { t("Stop").into() } else { format!("{} %", (x * 100.0) as u32) };
                    ui.text(words, txt(13.0).medium().color(INK));
                }
                None => _ = ui.text(words, txt(13.0).medium().color(ink)),
            }
        });
        if films.is_some() {
            go.on_click(msg(Msg::Stop));
        } else if !busy {
            go.on_click(msg(Msg::Go));
        }
    });
}
/// The name of the file that comes out.
fn becomes(k: &Kalka, all: &[Id], list: &[Setting]) -> String {
    match (all, list) {
        ([one], [s]) => {
            let name = format!("{}.{}", file_stem(&drawn(k, *one).1, *s), s.format.extension());
            if s.format == Format::Html && k.export.linked { say("{0} and its images", &[&name]) } else { name }
        }
        _ => say("{0} files in {1}", &[&(all.len() * list.len()), &format!("{}.zip", safe_name(&k.now().name()))]),
    }
}

/// A long name would push the word before it out of the button.
pub(super) fn short(name: &str) -> String {
    match name.char_indices().nth(24) {
        Some(_) => name.chars().take(23).collect::<String>().trim_end().to_string() + "…",
        None => name.into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Tab;
    use kalka_prefs::Theme;
    use kalka_ui::{Edit, Harness, Key, Mods};
    use std::sync::Arc;
    use std::time::Duration;

    /// To judge how it looks, by hand: `KALKA_DOC=folder KALKA_SHOTS=folder cargo test -p kalka-app --lib panel_with`
    #[test]
    fn the_export_panel_with_a_real_design() {
        let (Ok(doc), Ok(to)) = (std::env::var("KALKA_DOC"), std::env::var("KALKA_SHOTS")) else { return };
        for (theme_name, theme) in [("light", Theme::Light), ("dark", Theme::Dark)] {
            let (d, f) = kalka_files::open(doc.as_ref()).unwrap();
            let mut k = Kalka::new(Arc::new(|| {}));
            k.add(Tab::new(d, Some(f)));
            k.own.prefs.set(|p| (p.theme, p.language) = (theme, std::env::var("KALKA_WORDS").unwrap_or("en".into())));
            let mut h = Harness::new(k, 1440.0, 900.0);
            assert!(h.open_gpu());
            h.scale = 2.0;
            h.wait(0.2);
            h.key(Key::Char('1'), Mods::SHIFT);
            let shot = |h: &mut Harness<Kalka>, name: &str| {
                for _ in 0..3 {
                    kalka_here::thread::sleep(Duration::from_millis(250));
                    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
                    h.wait(0.2)
                }
                h.shot(&format!("{to}/export-{name}-{theme_name}.png"))
            };
            let pick = |h: &mut Harness<Kalka>, n: usize| {
                let e = &mut h.app.now_mut().edit;
                let first = e.doc.layers(e.body()).next().unwrap();
                let v: Vec<Id> = if n == 1 { vec![first] } else { e.doc.walk(e.body()).filter(|i| e.doc.up(*i).count() == 4 && e.doc.layers(*i).next().is_some()).take(n).collect() };
                e.pick(v)
            };
            shot(&mut h, "warm");
            h.send(msg(Msg::Open(true)));
            shot(&mut h, "page");
            pick(&mut h, 1);
            shot(&mut h, "first");
            // Its layers come one after the other, and it leaves as a film.
            let e = &mut h.app.now_mut().edit;
            let frame = e.one().unwrap();
            let inside: Vec<Id> = e.doc.layers(frame).flat_map(|i| std::iter::once(i).chain(e.doc.layers(i))).filter(|i| e.doc.up(*i).count() == 5 || e.doc.layers(*i).next().is_none()).collect();
            for (n, i) in inside.into_iter().enumerate() {
                use kalka_proto::motion::{Motion, Preset, write};
                write(&mut e.doc, i, Some(Motion { delay: 150.0 * n as f32, duration: 900.0, ..Motion::new(if n % 3 == 1 { Preset::Blur } else { Preset::Slide }) }))
            }
            h.send(crate::Msg::Do(crate::commands::Command::Timeline));
            shot(&mut h, "timeline");
            h.send(super::super::film_of_timeline());
            shot(&mut h, "film");
            for f in [Format::Mp4, Format::Webm, Format::Gif] {
                h.send(msg(Msg::Format(0, f)));
                h.send(msg(Msg::Go));
                let from = kalka_here::Instant::now();
                if f == Format::Mp4 {
                    h.until(|k| k.export.progress.share() > Some(0.4));
                    h.shot(&format!("{to}/export-film-busy-{theme_name}.png"))
                }
                let made = h.app.export.making.take().unwrap().recv().unwrap().unwrap();
                println!("{}: {} KB in {:?}", made.path, made.bytes.len() / 1024, from.elapsed());
                kalka_here::fs::write(format!("{to}/{}", made.path), made.bytes).unwrap()
            }
            h.send(msg(Msg::Remove(0)));
            for m in [Msg::First(Format::Png), Msg::Add, Msg::Add, Msg::Format(2, Format::Html)] {
                h.send(msg(m))
            }
            shot(&mut h, "files");
            h.send(crate::Msg::Pop(Some(crate::Pop::Export(Pop::More(2)))));
            shot(&mut h, "more");
            h.send(crate::Msg::Pop(None));
            let (_hold, told) = std::sync::mpsc::channel();
            h.app.export.making = Some(told);
            shot(&mut h, "busy");
            h.app.export.making = None;
            h.app.export.said = Some(Ok(say("“{0}” is exported.", &[&"escale.zip"])));
            shot(&mut h, "done");
            h.send(msg(Msg::Type(1, Edit::Done("16x".into()))));
            h.wait(0.1);
            h.send(msg(Msg::Go));
            shot(&mut h, "error");
            pick(&mut h, 40);
            h.send(msg(Msg::First(Format::Webp)));
            h.send(msg(Msg::Add));
            h.send(msg(Msg::Format(1, Format::Svg)));
            shot(&mut h, "many");
            h.app.add(Tab::new(kalka_files::blank(), None));
            shot(&mut h, "blank")
        }
    }
}
