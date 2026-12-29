// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The files an artboard still takes from other sites: which sites, and the button that brings the files into
//! the document. Until then nothing is asked for: the site would know who opens the document.
use crate::bell::Tone;
use super::bits::*;
use super::fonts::{self, Added};
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_ui::theme::*;
use kalka_ui::{bx, txt};
use kalka_web::{Brought, Place};
use std::collections::BTreeSet;
use std::sync::mpsc::{Receiver, Sender, channel};

#[derive(Default)]
pub struct Far {
    /// The tab, the artboard and the state of the document they were looked for in.
    of: Option<(u64, Id, u64)>,
    places: Vec<Place>,
    sites: Vec<String>,
    /// The tab and the artboard whose files are on their way.
    going: Option<(u64, Id)>,
    line: Option<(Sender<Brought>, Receiver<Brought>)>,
}

/// Looks again when the artboard of the selection is another one, or has changed. Not during a gesture: it
/// goes through all the artboard.
pub fn follow(k: &mut Kalka) {
    let e = &k.now().edit;
    let Some(top) = e.picked().first().and_then(|p| e.doc.artboard_of(*p)) else { return };
    let of = Some((k.now().care.id, top, e.doc.rev()));
    if k.design.far.of == of || e.doc.is_editing() {
        return;
    }
    let places = kalka_web::places(&e.doc, top);
    let sites = if places.is_empty() { vec![] } else { kalka_web::sites(&places, &fonts::brought(e.doc.sheets())) };
    let f = &mut k.design.far;
    (f.of, f.places, f.sites) = (of, places, sites)
}

pub fn load(k: &mut Kalka) {
    let Some((tab, top, _)) = k.design.far.of.filter(|o| o.0 == k.now().care.id && k.design.far.going.is_none()) else { return };
    // A font comes in parts: the letters that capitals give count too.
    let html = k.now().edit.doc.outer_html(top);
    let chars: Vec<char> = html.chars().chain(html.chars().flat_map(char::to_uppercase)).collect::<BTreeSet<_>>().into_iter().collect();
    let (tell, wake) = (k.design.far.line.get_or_insert_with(channel).0.clone(), k.wake.clone());
    let places = k.design.far.places.clone();
    k.design.far.going = Some((tab, top));
    let sent = kalka_here::thread::Builder::new().name("files of sites".into()).spawn(move || {
        // Whatever happens there, the button comes back.
        let came = std::panic::catch_unwind(|| kalka_web::bring(places, &chars)).unwrap_or_default();
        if tell.send(came).is_ok() {
            wake()
        }
    });
    if sent.is_err() {
        k.design.far.going = None
    }
}

/// Puts what came where it was named, in one step. A place that has changed since stays as it is.
pub fn woken(k: &mut Kalka) {
    let Some(b) = k.design.far.line.as_ref().and_then(|l| l.1.try_recv().ok()) else { return };
    let Some((tab, _)) = k.design.far.going.take() else { return };
    if b.places.is_empty() && b.fonts.is_empty() {
        k.say_so(Tone::Wrong, t("None of these files could be loaded.").into());
        return;
    }
    let Some(one) = k.tabs.iter_mut().find(|t| t.care.id == tab) else { return };
    for (name, bytes) in &b.files {
        one.files.add(name, bytes)
    }
    let d = &mut one.edit.doc;
    // A gesture under way takes it into its own step.
    let alone = !d.is_editing();
    if alone {
        d.begin("Load files")
    }
    for (p, to) in &b.places {
        if !d.has(p.node) || p.name.map_or(d.node(p.node).text(), |n| d.attr(p.node, n)) != p.text {
            continue;
        }
        match p.name {
            Some(n) => d.set_attr(p.node, n, to),
            None => d.set_text(p.node, to),
        }
    }
    let own = fonts::brought(d.sheets());
    let all: Vec<Added> = b.fonts.into_iter().filter(|f| !own.contains(&f.family)).filter_map(Added::from_site).collect();
    for family in all.chunk_by(|a, b| a.family == b.family) {
        k.keep_fonts(tab, family, None, &[])
    }
    if alone && let Some(one) = k.tabs.iter_mut().find(|t| t.care.id == tab) {
        one.edit.doc.commit()
    }
}

pub fn section(ui: &mut U, c: Cards) {
    let f = &c.k.design.far;
    let e = &c.k.now().edit;
    let here = e.picked().first().and_then(|p| e.doc.artboard_of(*p));
    if f.sites.is_empty() || e.picked().len() != 1 || !f.of.is_some_and(|o| o.0 == c.k.now().care.id && Some(o.1) == here) {
        return;
    }
    let going = f.going.is_some();
    ui.col("far", bx().fill_w().gap(8.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Files from other sites", |_| {});
        let words = say("This page uses files from {0}. They are not loaded, because the site would know who opens the document. Once loaded, they stay in the document.", &[&f.sites.join(", ")]);
        ui.text(words, txt(12.0).line(18.0).color(INK_MUTED).fill().wrap());
        let b = bx().fill_w().h(28.0).center().round(6.0).bg(FIELD);
        if going {
            ui.row("going", b, |ui| {
                ui.text(t("Loading…"), txt(13.0).color(INK_MUTED));
            });
        } else {
            ui.row("load", b.hover(FIELD_HOVER), |ui| {
                ui.text(t("Load into the document"), txt(13.0));
            })
            .on_click(msg(super::Msg::LoadFar));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_ui::Harness;
    use std::sync::Arc;

    #[test]
    fn files_of_other_sites_wait_for_a_click_and_come_in_one_step() {
        let mut d = kalka_files::blank();
        let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 300.0));
        d.read_nodes("<style>@font-face{font-family:Far;src:url(https://type.example.com/a.woff2)}</style><img data-kalka-name='One' src='https://pics.example.com/a.png'><img data-kalka-name='Two' src='https://pics.example.com/b.png'>", board);
        d.start_history();
        let named = |d: &kalka_doc::Doc, n: &str| d.walk(board).find(|i| d.layer_name(*i) == n).unwrap();
        let (one, two) = (named(&d, "One"), named(&d, "Two"));
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(crate::state::Tab::new(d, None));
        let mut h = Harness::new(k, 1440.0, 1000.0);
        if !h.open_gpu() {
            return;
        }
        h.app.now_mut().edit.pick([one]);
        h.until(|k| k.design.reader.seen.is_some());
        h.frame();
        assert_eq!(h.app.design.far.sites, ["type.example.com", "pics.example.com"]);
        assert!(h.sees("Files from other sites"));
        if let Ok(folder) = std::env::var("KALKA_SHOTS") {
            h.scale = 2.0;
            h.pixels();
            h.shot(&format!("{folder}/far.png"));
            h.scale = 1.0;
            h.frame()
        }
        // The site answers here instead of on the web.
        let (tell, line) = channel();
        let tab = h.app.now().care.id;
        h.app.design.far.line = Some((tell.clone(), line));
        h.app.design.far.going = Some((tab, board));
        h.frame();
        assert!(h.sees("Loading…") && !h.sees("Load into the document"));
        let was = h.app.now().edit.doc.outer_html(board);
        let places = h.app.design.far.places.iter().filter(|p| p.name.is_some()).map(|p| (p.clone(), "../assets/images/x.png".to_string())).collect();
        let font = kalka_web::Font { family: "Far".into(), weight: "400".into(), italic: false, range: String::new(), bytes: b"wOF2x".to_vec() };
        // This one was given another picture in the meantime.
        h.app.now_mut().edit.doc.begin("Edit");
        h.app.now_mut().edit.doc.set_attr(two, kalka_doc::Name::of("src"), "mine.png");
        h.app.now_mut().edit.doc.commit();
        tell.send(Brought { places, files: [("assets/images/x.png".to_string(), b"\x89PNG"[..].into())].into(), fonts: vec![font] }).unwrap();
        woken(&mut h.app);
        h.frame();
        let src = |h: &Harness<Kalka>, i| h.app.now().edit.doc.attr(i, kalka_doc::Name::of("src")).to_string();
        assert_eq!((src(&h, one), src(&h, two)), ("../assets/images/x.png".into(), "mine.png".into()));
        assert_eq!(h.app.now().files.read("assets/images/x.png").as_deref(), Some(&b"\x89PNG"[..]));
        assert_eq!(fonts::brought(h.app.now().edit.doc.sheets()), ["Far"]);
        assert!(!h.sees("Files from other sites"));
        h.app.now_mut().edit.undo();
        h.app.now_mut().edit.undo();
        assert_eq!(h.app.now().edit.doc.outer_html(board), was);
        assert!(fonts::brought(h.app.now().edit.doc.sheets()).is_empty());
    }
}
