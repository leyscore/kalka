// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A screen at its sizes, from the right panel: made, gone to, changed for one of them, given back.
use kalka_app::{Kalka, Tab};
use kalka_doc::Id;
use kalka_prefs::Theme;
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

const PAGE: &str = "<div data-kalka-name='Hero' style='display:flex;flex-direction:column;gap:32px;padding:96px;background:#f4efe6'>\
<h1 data-kalka-name='Title' style='margin:0;font-size:88px;line-height:1.05;font-weight:700;color:#1b1b1d'>Slow bread, baked at dawn</h1>\
<p data-kalka-name='Lead' style='margin:0;font-size:22px;line-height:1.5;color:#5d5d62;width:640px'>Four loaves, one oven, and a queue that starts at seven. Come early, or write to us the day before.</p>\
<div data-kalka-name='Cards' style='display:flex;gap:24px'>\
<div data-kalka-name='Rye' style='flex:1 1 0;height:260px;border-radius:20px;background:#c98a4b'></div>\
<div data-kalka-name='Wheat' style='flex:1 1 0;height:260px;border-radius:20px;background:#e3c08a'></div>\
<div data-kalka-name='Spelt' style='flex:1 1 0;height:260px;border-radius:20px;background:#8a5a32'></div></div></div>";

/// `None` without a graphics card.
fn open(w: f32, height: f32, light: bool, page: &str) -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 1440.0, 900.0));
    d.read_nodes(page, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, w, height);
    h.scale = if std::env::var("KALKA_SHOTS").is_ok() { 2.0 } else { 1.0 };
    h.app.own.prefs.set(|p| p.theme = if light { Theme::Light } else { Theme::Dark });
    h.open_gpu().then_some(h)
}
fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.3);
    std::thread::sleep(std::time::Duration::from_millis(60));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.wait(0.3);
    h.frame()
}
fn boards(k: &Kalka) -> Vec<Id> {
    let e = &k.now().edit;
    e.doc.layers(e.body()).collect()
}
fn named(k: &Kalka, board: usize, name: &str) -> Id {
    let d = &k.now().edit.doc;
    d.walk(boards(k)[board]).find(|i| d.is_layer(*i) && d.layer_name(*i) == name).unwrap()
}
fn style(k: &Kalka, id: Id, p: &str) -> String {
    k.now().edit.doc.style(id, p).to_string()
}
/// Presses the button that says this when the pointer stays on it.
fn tip(h: &mut Harness<Kalka>, words: &str) {
    let (x, y) = h.tipped(words).unwrap_or_else(|| panic!("no button says {words}")).center();
    h.click(x, y);
    calm(h)
}
fn see(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(dir) = std::env::var("KALKA_SHOTS") {
        std::fs::create_dir_all(&dir).unwrap();
        h.shot(&format!("{dir}/{name}.png"))
    }
}

#[test]
fn a_size_is_made_gone_to_changed_and_given_back() {
    let Some(mut h) = open(1440.0, 900.0, false, PAGE) else { return };
    calm(&mut h);
    // A layer of a screen with one size has nowhere to go.
    let title = named(&h.app, 0, "Title");
    h.app.now_mut().edit.pick([title]);
    calm(&mut h);
    assert!(h.tipped("Phone").is_none());
    let home = boards(&h.app)[0];
    h.app.now_mut().edit.pick([home]);
    calm(&mut h);
    see(&mut h, "1-ecran");
    tip(&mut h, "Phone");
    h.until(|k| boards(k).len() == 2);
    calm(&mut h);
    let phone = boards(&h.app)[1];
    assert_eq!((h.app.now().edit.one(), style(&h.app, phone, "width")), (Some(phone), "390px".into()));
    // It is in sight.
    let t = h.app.now();
    let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, phone).unwrap());
    assert!(r.x >= 0.0 && r.right() <= t.edit.view.0, "{r:?}");
    see(&mut h, "2-telephone");

    // The title there is smaller: a dot says so beside its section.
    let small = named(&h.app, 1, "Title");
    h.app.now_mut().edit.pick([small]);
    calm(&mut h);
    let made = style(&h.app, small, "font-size");
    assert_ne!(made, "88px");
    see(&mut h, "3-valeurs");
    let dots = h.rects_tipped("Same as on desktop");
    let (x, y) = dots[1].center();
    h.click(x, y);
    calm(&mut h);
    assert!(h.sees("88"));
    see(&mut h, "4-retour");
    h.click_text("Font size");
    calm(&mut h);
    assert_eq!(style(&h.app, small, "font-size"), "88px");
    assert_eq!(style(&h.app, title, "font-size"), "88px");
    h.key(Key::Char('z'), Mods::CMD);
    calm(&mut h);
    assert_eq!(style(&h.app, small, "font-size"), made);

    // The same layer on the wide screen, and back.
    tip(&mut h, "Desktop");
    assert_eq!(h.app.now().edit.one(), Some(title));
    tip(&mut h, "Phone");
    assert_eq!(h.app.now().edit.one(), Some(small));

    // What the wide one is given comes here, but where this one has its own.
    let e = &mut h.app.now_mut().edit;
    e.doc.set_style(title, "font-size", "96px");
    e.doc.set_style(title, "color", "red");
    assert_eq!((style(&h.app, small, "font-size"), style(&h.app, small, "color")), (made, "red".into()));

    // The one between comes from the wide one.
    tip(&mut h, "Tablet");
    h.until(|k| boards(k).len() == 3);
    calm(&mut h);
    let tablet = h.app.now().edit.doc.artboard_of(h.app.now().edit.one().unwrap()).unwrap();
    assert_eq!(style(&h.app, tablet, "width"), "810px");
    assert_eq!(h.app.now().edit.doc.layer_name(h.app.now().edit.one().unwrap()), "Title");
    see(&mut h, "5-tablette");
}

/// Several sections with something of their own, by day and in a small window.
#[test]
fn a_layer_gives_back_one_section_or_all_of_it() {
    let Some(mut h) = open(900.0, 560.0, true, PAGE) else { return };
    calm(&mut h);
    let home = boards(&h.app)[0];
    h.app.now_mut().edit.pick([home]);
    calm(&mut h);
    tip(&mut h, "Phone");
    h.until(|k| boards(k).len() == 2);
    calm(&mut h);
    let hero = named(&h.app, 1, "Hero");
    let e = &mut h.app.now_mut().edit;
    e.pick([hero]);
    e.doc.set_style(hero, "gap", "12px");
    e.doc.set_style(hero, "background", "#223344");
    e.doc.set_style(hero, "border-radius", "24px");
    calm(&mut h);
    see(&mut h, "6-jour");
    // The one that gives all back, then each section.
    let dots = h.rects_tipped("Same as on desktop");
    assert!(dots.len() >= 3, "{dots:?}");
    let (x, y) = dots[1].center();
    h.click(x, y);
    calm(&mut h);
    see(&mut h, "7-jour-menu");
    h.click_text("All of them");
    calm(&mut h);
    assert_eq!((style(&h.app, hero, "gap"), style(&h.app, hero, "padding"), style(&h.app, hero, "border-radius")), ("32px".into(), "96px".into(), "24px".into()));
    let (x, y) = h.rects_tipped("Same as on desktop")[0].center();
    h.click(x, y);
    calm(&mut h);
    assert_eq!((style(&h.app, hero, "border-radius"), style(&h.app, hero, "background")), ("".into(), "#f4efe6".into()));
    assert!(h.tipped("Same as on desktop").is_none());

    // One that is hidden here says so, and can still be gone to and back.
    let lead = named(&h.app, 1, "Lead");
    let e = &mut h.app.now_mut().edit;
    e.pick([lead]);
    e.hide(lead);
    calm(&mut h);
    assert!(h.tipped("Same as on desktop").is_some());
    tip(&mut h, "Desktop");
    let wide = named(&h.app, 0, "Lead");
    assert_eq!(h.app.now().edit.one(), Some(wide));
    tip(&mut h, "Phone");
    assert_eq!(h.app.now().edit.one(), Some(lead));
}

/// What to look at, in French: `KALKA_SHOTS=folder cargo test -p kalka-app --test sizes`
#[test]
fn screens() {
    if std::env::var("KALKA_SHOTS").is_err() {
        return;
    }
    let page = PAGE.replace("Slow bread, baked at dawn", "Du pain lent, cuit à l’aube");
    let page = page.replace("Four loaves, one oven, and a queue that starts at seven. Come early, or write to us the day before.", "Quatre pains, un four, et une file dès sept heures. Venez tôt, ou écrivez-nous la veille.");
    let mut h = open(1440.0, 900.0, false, &page).unwrap();
    h.app.own.prefs.set(|p| p.language = "fr".into());
    let e = &mut h.app.now_mut().edit;
    let home = e.doc.layers(e.body()).next().unwrap();
    e.pick([home]);
    calm(&mut h);
    see(&mut h, "fr-1");
    tip(&mut h, "Téléphone");
    h.until(|k| boards(k).len() == 2);
    calm(&mut h);
    let hero = named(&h.app, 1, "Hero");
    h.app.now_mut().edit.pick([hero]);
    calm(&mut h);
    see(&mut h, "fr-2");
    let (x, y) = h.rects_tipped("Comme sur ordinateur")[1].center();
    h.click(x, y);
    calm(&mut h);
    see(&mut h, "fr-3")
}
