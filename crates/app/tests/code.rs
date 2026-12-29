// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Code panel and the canvas, each following the other. `KALKA_SHOTS=folder` keeps pictures.
use kalka_app::{Kalka, Tab};
use kalka_doc::Id;
use kalka_prefs::Theme;
use kalka_ui::{Harness, Key, Mods, Rect};
use std::sync::Arc;

const PAGE: &str = "<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<div id=row data-kalka-name=Row style='position: absolute; left: 40px; top: 40px; display: flex; flex-direction: row; gap: 16px; padding: 16px; background-color: #eef0ff; border-radius: 12px'>\
<div id=a data-kalka-name=Purple data-kalka-type=rectangle style='width: 90px; height: 60px; background-color: #6c5ce7'></div>\
<div id=b data-kalka-type=rectangle style='width: 90px; height: 60px; background-color: #00b894'></div></div>\
<div id=words data-kalka-type=text style='position: absolute; left: 60px; top: 240px; font-size: 24px'>Hello there</div></div>";

fn open(source: &str) -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    let body = d.pages()[0].body;
    d.read_nodes(PAGE, body);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let light = std::env::var("KALKA_LIGHT").is_ok();
    k.own.prefs.set(|p| (p.theme, p.code) = (if light { Theme::Light } else { Theme::Dark }, source.into()));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then(|| {
        calm(&mut h);
        let button = h.tipped("Code").unwrap().center();
        h.click(button.0, button.1);
        h
    })
}
/// Long enough for what was typed to be read, drawn and laid out.
fn calm(h: &mut Harness<Kalka>) {
    for _ in 0..8 {
        h.wait(0.2);
        std::thread::sleep(std::time::Duration::from_millis(25));
        h.frame()
    }
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
fn id(h: &Harness<Kalka>, n: &str) -> Id {
    let d = &h.app.now().edit.doc;
    d.walk(h.app.now().edit.body()).find(|i| d.node(*i).attrs().iter().any(|a| a.name.text() == "id" && &*a.value == n)).unwrap()
}
fn wide(h: &Harness<Kalka>, n: Id) -> Rect {
    let t = h.app.now();
    t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, n).unwrap()
}
fn shot(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(dir) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{dir}/{name}.png"))
    }
}
/// Looks for words in the code and takes the keyboard there.
fn go_to(h: &mut Harness<Kalka>, words: &str) {
    h.click(200.0, 300.0);
    h.key(Key::Char('f'), Mods::CMD);
    h.type_text(words);
    h.key(Key::Esc, Mods::NONE);
    h.frame()
}

#[test]
fn what_is_typed_is_drawn_in_one_step() {
    let Some(mut h) = open("jsx") else { return };
    shot(&mut h, "code-empty");
    let a = id(&h, "a");
    let row = id(&h, "row");
    h.app.now_mut().edit.pick([row]);
    calm(&mut h);
    assert!(h.sees("Up to date"));
    shot(&mut h, "code-jsx");
    let steps = h.app.now().edit.doc.steps();
    go_to(&mut h, "w={90}");
    h.type_text("w={120}");
    calm(&mut h);
    shot(&mut h, "code-typed");
    assert!(h.sees("Updated live"));
    assert_eq!((wide(&h, a).w, h.app.now().edit.doc.parent(a)), (120.0, Some(row)), "the layer itself changes");
    go_to(&mut h, "w={120}");
    h.type_text("w={150}");
    calm(&mut h);
    assert_eq!((wide(&h, a).w, h.app.now().edit.doc.steps()), (150.0, steps + 1));
    // Half a word is no code: the canvas stays as it is.
    go_to(&mut h, "w={150}");
    h.type_text("w={");
    h.key(Key::Delete, Mods::NONE);
    calm(&mut h);
    assert!(h.sees("Preview failed"));
    shot(&mut h, "code-wrong");
    assert_eq!(wide(&h, a).w, 150.0);
    h.click_text("Reset");
    calm(&mut h);
    assert!(h.sees("Up to date"));
    h.app.now_mut().edit.undo();
    calm(&mut h);
    assert_eq!(wide(&h, a).w, 90.0)
}

#[test]
fn new_layers_are_written() {
    let Some(mut h) = open("jsx") else { return };
    h.click_text("Write JSX");
    calm(&mut h);
    let t = h.app.now();
    let [new] = t.edit.picked() else { panic!("{:?}", t.edit.picked()) };
    assert_eq!((t.edit.doc.layer_name(*new).to_string(), wide(&h, *new).w), ("New frame".into(), 320.0));
    shot(&mut h, "code-draft");
    h.key(Key::Enter, Mods::NONE);
    h.type_text("<Te");
    h.frame();
    shot(&mut h, "code-offers");
    h.key(Key::Enter, Mods::NONE);
    h.type_text(" color=\"#111\">Second</Text>");
    calm(&mut h);
    shot(&mut h, "code-second");
    assert_eq!(h.app.now().edit.picked().len(), 2)
}

#[test]
fn the_others_are_read_only_and_follow() {
    for (source, name, has) in [("tailwind", "code-tailwind", "gap-4"), ("html", "code-html", "gap: 16px")] {
        let Some(mut h) = open(source) else { return };
        let row = id(&h, "row");
        h.app.now_mut().edit.pick([row]);
        calm(&mut h);
        assert!(h.sees("Generated, read only"));
        shot(&mut h, name);
        go_to(&mut h, has);
        h.key(Key::Char('c'), Mods::CMD);
        assert_eq!(h.host.cx().paste(), Some(has.to_string()));
        h.click_text("Copy");
        h.click(200.0, 300.0);
        h.type_text("zzz");
        calm(&mut h);
        assert_eq!(h.app.now().edit.doc.steps(), 0)
    }
}

#[test]
fn words_are_found_folded_and_replaced() {
    let Some(mut h) = open("jsx") else { return };
    let (row, b) = (id(&h, "row"), id(&h, "b"));
    h.app.now_mut().edit.pick([row]);
    calm(&mut h);
    // The caret in a layer's element shows it on the canvas.
    go_to(&mut h, "\"b\"");
    h.frame();
    shot(&mut h, "code-pointed");
    h.key(Key::Char('f'), Mods::CMD);
    h.type_text("60");
    h.frame();
    assert!(h.sees("2/2"));
    h.click_text("Replace with");
    h.type_text("80");
    shot(&mut h, "code-search");
    h.click_text("All");
    calm(&mut h);
    assert_eq!(wide(&h, b).h, 80.0);
    assert!(h.sees("No results"));
    h.key(Key::Esc, Mods::NONE);
    // The arrow of the first line hides what is in it.
    h.click(94.0, 117.0);
    h.move_to(200.0, 300.0);
    h.wait(1.0);
    shot(&mut h, "code-folded")
}
