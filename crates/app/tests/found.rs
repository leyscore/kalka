// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What went wrong while films of the app were made, played again.
use kalka_app::{Kalka, Panel, Tab};
use kalka_doc::Id;
use kalka_ui::{Event, Harness, Key, Mods};
use std::sync::Arc;

const CMD: Mods = Mods { cmd: true, shift: false, alt: false, ctrl: false };

struct Desk {
    h: Harness<Kalka>,
}
/// A document with these layers on its page. `None` without a graphics card.
fn desk(page: &str) -> Option<Desk> {
    let mut d = kalka_files::blank();
    let body = d.pages()[0].body;
    d.read_nodes(page, body);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some(Desk { h })
}
impl Desk {
    fn calm(&mut self) {
        self.h.wait(0.2);
        std::thread::sleep(std::time::Duration::from_millis(60));
        self.h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
        self.h.frame();
        self.h.frame()
    }
    fn named(&self, name: &str) -> Id {
        let e = &self.h.app.now().edit;
        e.doc.walk(e.body()).find(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == name).unwrap_or_else(|| panic!("no layer {name}"))
    }
    fn pick(&mut self, name: &str) -> Id {
        self.calm();
        let id = self.named(name);
        self.h.app.now_mut().edit.pick([id]);
        self.calm();
        id
    }
}

#[test]
fn the_name_that_opens_after_a_copy_is_the_one_of_the_copy() {
    let Some(mut d) = desk("<div data-kalka-name='Option A' style='position: relative; width: 300px; height: 300px; background: #991525'></div>") else { return };
    let was = d.pick("Option A");
    // Its name on the canvas, then the keys, as in the film.
    let r = d.h.app.now().canvas.as_ref().unwrap().rect_of(&d.h.app.now().edit.doc, was).unwrap();
    let v = d.h.app.now().edit.camera.rect_to_view(r);
    d.h.click(v.x + 356.0 + 22.0, v.y + 45.0 - 11.0);
    d.h.wait(0.3);
    d.h.key(Key::Char('d'), CMD);
    d.h.wait(0.3);
    if let Ok(f) = std::env::var("KALKA_SHOTS") { d.h.shot(&format!("{f}/copy.png")) }
    let copy = d.h.app.now().edit.one().unwrap();
    assert_ne!(copy, was);
    d.h.key(Key::Char('r'), CMD);
    d.h.wait(0.3);
    d.h.type_text("Option B");
    d.h.key(Key::Enter, Mods::NONE);
    let name = |i| d.h.app.now().edit.doc.layer_name(i).to_string();
    assert_eq!((name(was), name(copy)), ("Option A".into(), "Option B".into()))
}

#[test]
fn a_picture_dropped_on_the_panel_goes_into_the_design() {
    let Some(mut d) = desk("<div data-kalka-name='Card' style='position: relative; width: 300px; height: 300px; background: #991525'></div>") else { return };
    d.pick("Card");
    let at = std::env::temp_dir().join(format!("kalka-found-{}.png", std::process::id()));
    std::fs::write(&at, include_bytes!("../../sites/tests/dot.png")).unwrap();
    d.h.move_to(1440.0 - 60.0, 500.0);
    d.h.event(Event::Files(vec![at.clone()]));
    d.h.until(|k| k.tabs.len() > 1 || k.now().edit.doc.steps() > 0);
    let k = &d.h.app;
    let e = &k.now().edit;
    assert_eq!(k.tabs.len(), 1, "no document of its own");
    assert!(e.doc.write_page(0).contains("assets/images/"));
    let _ = std::fs::remove_file(at);
}

#[test]
fn what_is_said_of_a_picture_is_kept_when_the_field_is_left() {
    let Some(mut d) = desk("<img data-kalka-name='Boat' style='position: relative; display: block; width: 300px; height: 300px'>") else { return };
    let id = d.pick("Boat");
    d.h.click_text("What does it show?");
    d.h.type_text("A red boat");
    d.h.key(Key::Esc, Mods::NONE);
    d.h.frame();
    assert_eq!(kalka_notes::about::description(&d.h.app.now().edit.doc, id).as_deref(), Some("A red boat"))
}

#[test]
fn all_is_mended_as_soon_as_the_button_shows() {
    let Some(mut d) = desk("<div data-kalka-name='Card' style='position: relative; width: 300px; height: 300px'><div data-kalka-name='Half' style='position: absolute; left: 40.5px; top: 30px; width: 100px; height: 60px; background-color: #335ceb'></div></div>") else { return };
    d.h.app.panel = Some(Panel::Lint);
    d.h.until(|k| k.now().canvas.is_some());
    for _ in 0..400 {
        d.h.frame();
        if d.h.sees("Fix all 1") {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(5))
    }
    if let Ok(f) = std::env::var("KALKA_SHOTS") { d.h.shot(&format!("{f}/fix.png")) }
    d.h.click_text("Fix all 1");
    let half = d.named("Half");
    assert_ne!(&*d.h.app.now().edit.doc.look(half, "left"), "40.5px")
}
