// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Editing with the mouse, on what the engine really lays out. `KALKA_SHOTS=folder` keeps pictures.
use kalka_app::{Kalka, Tab};
use kalka_prefs::Theme;
use kalka_doc::{Id, name};
use kalka_edit::{Flow, Shape, Tool, flow_of};
use kalka_ui::{Button, Event, Harness, Key, Mods, Rect};
use std::sync::Arc;

const PAGE: &str = "<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<div id=row data-kalka-name=Row style='position: absolute; left: 40px; top: 40px; display: flex; flex-direction: row; gap: 16px; padding: 16px; background-color: #eef0ff; border-radius: 12px'>\
<div id=a data-kalka-type=rectangle style='width: 90px; height: 60px; background-color: #6c5ce7'></div>\
<div id=b data-kalka-type=rectangle style='width: 90px; height: 60px; background-color: #00b894'></div>\
<div id=c data-kalka-type=rectangle style='width: 90px; height: 60px; background-color: #fdcb6e'></div></div>\
<div id=free data-kalka-name=Card style='position: absolute; left: 60px; top: 240px; width: 240px; height: 180px; background-color: #dfe6e9'></div>\
<div id=turned data-kalka-type=rectangle style='position: absolute; left: 420px; top: 260px; width: 120px; height: 80px; background-color: #e17055; transform: rotate(30deg)'></div></div>";

fn open() -> Option<Harness<Kalka>> {
    open_with(PAGE)
}
fn open_with(page: &str) -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    let body = d.pages()[0].body;
    d.read_nodes(page, body);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    k.own.prefs.set(|p| p.theme = Theme::Dark);
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some(h)
}
fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
fn id(h: &Harness<Kalka>, n: &str) -> Id {
    let d = &h.app.now().edit.doc;
    d.walk(h.app.now().edit.body()).find(|i| d.node(*i).attrs().iter().any(|a| a.name.text() == "id" && &*a.value == n)).unwrap()
}
fn on_canvas(h: &Harness<Kalka>, n: Id) -> Rect {
    let t = h.app.now();
    t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, n).unwrap()
}
/// The middle of a layer in the window.
fn middle(h: &Harness<Kalka>, n: &str) -> (f32, f32) {
    let v = h.app.now().edit.camera.rect_to_view(on_canvas(h, id(h, n))).center();
    // The canvas starts after the rail and the layers, under the bar.
    (v.0 + 356.0, v.1 + 45.0)
}
fn hold(h: &mut Harness<Kalka>, from: (f32, f32), to: (f32, f32)) {
    h.wait(1.0);
    h.move_to(from.0, from.1);
    h.event(Event::Down(Button::Left));
    for t in [0.3, 0.7, 1.0] {
        h.move_to(from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t)
    }
}
fn children(h: &Harness<Kalka>, n: &str) -> Vec<Id> {
    h.app.now().edit.doc.layers(id(h, n)).collect()
}
fn shot(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(dir) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{dir}/{name}.png"))
    }
}

#[test]
fn a_layer_is_carried_in_its_row_and_out_of_it() {
    let Some(mut h) = open() else { return };
    calm(&mut h);
    let (a, b, c) = (id(&h, "a"), id(&h, "b"), id(&h, "c"));
    h.app.now_mut().edit.pick([a]);
    let (from, over) = (middle(&h, "a"), middle(&h, "c"));
    hold(&mut h, from, (over.0 + 10.0, over.1 + 6.0));
    calm(&mut h);
    assert!(matches!(h.app.now().edit.shape(), Some(Shape::Landing(_))));
    shot(&mut h, "carried");
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    assert_eq!(children(&h, "row"), [b, c, a]);
    shot(&mut h, "landed");
    // Out of the row, in the card under it.
    let (from, over) = (middle(&h, "b"), middle(&h, "free"));
    h.app.now_mut().edit.pick([b]);
    hold(&mut h, from, over);
    calm(&mut h);
    shot(&mut h, "over-a-frame");
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    assert_eq!((children(&h, "row"), children(&h, "free")), (vec![c, a], vec![b]));
    assert_eq!(on_canvas(&h, b).center(), on_canvas(&h, id(&h, "free")).center());
    h.app.now_mut().edit.undo();
    h.app.now_mut().edit.undo();
    assert_eq!(children(&h, "row"), [a, b, c]);
}

#[test]
fn the_menu_lays_out_groups_and_turns() {
    let Some(mut h) = open() else { return };
    calm(&mut h);
    let turned = id(&h, "turned");
    h.app.now_mut().edit.pick([turned]);
    calm(&mut h);
    shot(&mut h, "turned");
    let was = on_canvas(&h, turned).center();
    h.app.now_mut().with_sight(|e, s| e.turn_by(s, 90.0));
    calm(&mut h);
    let now = on_canvas(&h, turned).center();
    assert!((was.0 - now.0).abs() < 0.6 && (was.1 - now.1).abs() < 0.6, "{was:?} {now:?}");
    let card = id(&h, "free");
    h.app.now_mut().edit.pick([card, turned]);
    let at = middle(&h, "free");
    h.press(at.0, at.1, Button::Right);
    h.click_text("Add auto layout");
    calm(&mut h);
    let frame = h.app.now().edit.one().unwrap();
    let d = &h.app.now().edit.doc;
    assert_eq!((flow_of(d, frame), d.attr(frame, name::KALKA_NAME)), (Flow::Row, "Frame 1"));
    shot(&mut h, "laid-out");
}

#[test]
fn layers_are_lined_up_copied_and_pasted() {
    let Some(mut h) = open() else { return };
    calm(&mut h);
    let (card, turned) = (id(&h, "free"), id(&h, "turned"));
    h.app.now_mut().edit.pick([card]);
    let from = middle(&h, "free");
    // Its left side comes near that of the row above it.
    let near = 22.0 * h.app.now().edit.camera.zoom;
    hold(&mut h, from, (from.0 - near, from.1 + 10.0));
    calm(&mut h);
    assert_eq!(on_canvas(&h, card).x, on_canvas(&h, id(&h, "row")).x);
    assert!(!h.app.now().edit.lined_up().is_empty());
    shot(&mut h, "lined-up");
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    let cmd = Mods { cmd: true, ..Mods::default() };
    h.key(Key::Char('c'), cmd);
    h.key(Key::Char('v'), cmd);
    calm(&mut h);
    let copy = h.app.now().edit.one().unwrap();
    assert!(copy != card);
    assert_eq!(on_canvas(&h, copy), on_canvas(&h, card));
    // Where the other button is pressed.
    let at = middle(&h, "turned");
    h.press(at.0, at.1, Button::Right);
    shot(&mut h, "menu");
    h.click_text("Paste here");
    calm(&mut h);
    let here = h.app.now().edit.one().unwrap();
    assert!(here != copy);
    let r = on_canvas(&h, here);
    let to = on_canvas(&h, turned).center();
    assert!([r.x, r.center().0].iter().any(|x| (x - to.0).abs() < 1.5), "{r:?} {to:?}");
    shot(&mut h, "pasted")
}

const WORDS: &str = "<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<p id=rich style='position: absolute; left: 40px; top: 40px; width: 300px; font-size: 24px; line-height: 32px'>The quick <b>brown</b> fox jumps over the lazy dog</p>\
<div id=turned style='position: absolute; left: 380px; top: 200px; font-size: 28px; transform: rotate(-20deg)'>Turned words</div></div>";

fn words(h: &Harness<Kalka>, n: &str) -> String {
    h.app.now().edit.doc.text_of(id(h, n))
}

#[test]
fn words_are_typed_on_the_canvas() {
    let Some(mut h) = open_with(WORDS) else { return };
    calm(&mut h);
    let rich = id(&h, "rich");
    let (x, y) = middle(&h, "rich");
    h.double_click(x, y);
    calm(&mut h);
    assert_eq!(h.app.now().edit.typing(), Some(rich));
    shot(&mut h, "words-chosen");
    // The caret goes where the letters are.
    h.key(Key::Left, Mods::NONE);
    for _ in 0..12 {
        h.key(Key::Right, Mods::NONE)
    }
    h.type_text("XY  ");
    calm(&mut h);
    shot(&mut h, "words-typed");
    assert_eq!(h.app.now().edit.doc.text_of(rich), "The quick brXY  own fox jumps over the lazy dog");
    h.key(Key::End, Mods::SHIFT);
    calm(&mut h);
    shot(&mut h, "words-to-the-end");
    let line = h.app.now().edit.chosen_words();
    assert!(line.starts_with("own fox") && !line.contains("dog"), "{line:?}");
    h.key(Key::Down, Mods::NONE);
    h.key(Key::Down, Mods::NONE);
    h.type_text("!");
    assert!(words(&h, "rich").ends_with("dog!"));
    // ⌘Z while typing, then the whole at once.
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(words(&h, "rich"), "The quick brXY  own fox jumps over the lazy dog");
    h.key(Key::Esc, Mods::NONE);
    assert_eq!((h.app.now().edit.typing(), h.app.now().edit.one()), (None, Some(rich)));
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(words(&h, "rich"), "The quick brown fox jumps over the lazy dog");
    assert!(!h.app.now().edit.doc.can_undo());
}

#[test]
fn a_press_in_turned_words_finds_its_letter() {
    let Some(mut h) = open_with(WORDS) else { return };
    calm(&mut h);
    let (x, y) = middle(&h, "turned");
    h.double_click(x, y);
    calm(&mut h);
    h.double_click(x - 50.0, y + 18.0);
    calm(&mut h);
    shot(&mut h, "turned-word");
    assert_eq!(h.app.now().edit.chosen_words(), "Turned");
    h.key(Key::Char('i'), Mods::CMD);
    calm(&mut h);
    shot(&mut h, "turned-italic");
    h.type_text("Tilted");
    assert_eq!(words(&h, "turned"), "Tilted words");
}

#[test]
fn the_text_tool_writes_and_leaves_nothing_empty() {
    let Some(mut h) = open_with(WORDS) else { return };
    calm(&mut h);
    let steps = h.app.now().edit.doc.steps();
    let count = |h: &Harness<Kalka>| h.app.now().edit.doc.layers(h.app.now().edit.body()).count();
    let away = (420.0, 860.0);
    h.type_text("t");
    h.key(Key::Char('t'), Mods::NONE);
    h.click(away.0, away.1 - 60.0);
    calm(&mut h);
    assert!(h.app.now().edit.typing().is_some());
    assert!(h.app.now().edit.caret(h.app.now().canvas.as_ref().unwrap()).is_some(), "an empty text shows its caret");
    shot(&mut h, "empty-text");
    h.key(Key::Esc, Mods::NONE);
    assert_eq!((count(&h), h.app.now().edit.doc.steps()), (1, steps));
    h.key(Key::Char('t'), Mods::NONE);
    h.click(away.0, away.1 - 60.0);
    calm(&mut h);
    h.type_text("Hello t");
    h.key(Key::Enter, Mods::NONE);
    h.type_text("you");
    calm(&mut h);
    shot(&mut h, "new-text");
    let new = h.app.now().edit.typing().unwrap();
    assert_eq!(h.app.now().edit.doc.text_of(new), "Hello t\nyou");
    h.key(Key::Esc, Mods::NONE);
    assert_eq!(h.app.now().edit.doc.steps(), steps + 1);
}

/// Lines and shapes, on a frame and on the bare canvas.
#[test]
fn lines_and_stars_are_drawn() {
    let Some(mut h) = open_with("<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'></div>") else { return };
    calm(&mut h);
    let b = on_canvas(&h, id(&h, "board"));
    let place = |h: &Harness<Kalka>, x: f32, y: f32| {
        let v = h.app.now().edit.camera.to_view(b.x + x, b.y + y);
        (v.0 + 356.0, v.1 + 45.0)
    };
    for (tool, from, to) in [(Tool::Line, (40.0, 40.0), (240.0, 40.0)), (Tool::Line, (40.0, 60.0), (240.0, 160.0)), (Tool::Arrow, (280.0, 160.0), (440.0, 60.0)), (Tool::Polygon, (40.0, 220.0), (160.0, 340.0)), (Tool::Star, (200.0, 220.0), (400.0, 340.0)), (Tool::Arrow, (40.0, 520.0), (240.0, 620.0))] {
        h.app.now_mut().edit.tool = tool;
        let (from, to) = (place(&h, from.0, from.1), place(&h, to.0, to.1));
        hold(&mut h, from, to);
        shot(&mut h, "line-held");
        h.event(Event::Up(Button::Left));
        calm(&mut h);
        shot(&mut h, &format!("drawn-{tool:?}"))
    }
    assert_eq!(children(&h, "board").len(), 5);
    // A click on a slanted line picks it; beside it, nothing.
    let line = children(&h, "board")[1];
    let (x, y) = place(&h, 140.0, 111.0);
    h.click(x, y);
    assert_eq!(h.app.now().edit.one(), Some(line));
    h.wait(1.0);
    let (x, y) = place(&h, 220.0, 70.0);
    h.click(x, y);
    assert_ne!(h.app.now().edit.one(), Some(line))
}

/// The pen, then the points of what it drew, then the pencil.
#[test]
fn a_path_is_drawn_and_its_points_are_edited() {
    let Some(mut h) = open_with("<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'></div>") else { return };
    calm(&mut h);
    let b = on_canvas(&h, id(&h, "board"));
    let place = |h: &Harness<Kalka>, x: f32, y: f32| {
        let v = h.app.now().edit.camera.to_view(b.x + x, b.y + y);
        (v.0 + 356.0, v.1 + 45.0)
    };
    h.key(Key::Char('p'), Mods::NONE);
    assert_eq!(h.app.now().edit.tool, Tool::Pen);
    let (from, to) = (place(&h, 80.0, 200.0), place(&h, 80.0, 120.0));
    hold(&mut h, from, to);
    h.event(Event::Up(Button::Left));
    let (from, to) = (place(&h, 240.0, 120.0), place(&h, 300.0, 160.0));
    hold(&mut h, from, to);
    h.event(Event::Up(Button::Left));
    let (x, y) = place(&h, 360.0, 240.0);
    h.wait(1.0);
    h.move_to(x, y);
    shot(&mut h, "pen");
    h.click(x, y);
    h.key(Key::Enter, Mods::NONE);
    calm(&mut h);
    let v = children(&h, "board")[0];
    assert_eq!(h.app.now().edit.one(), Some(v));
    shot(&mut h, "pen-done");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.app.now().edit.points().is_some());
    let (from, to) = (place(&h, 240.0, 120.0), place(&h, 240.0, 60.0));
    hold(&mut h, from, to);
    calm(&mut h);
    shot(&mut h, "point-held");
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    let at = h.app.now().edit.points().unwrap().threads[0].knots[1].at;
    assert!((at.x - f64::from(b.x) - 240.0).abs() < 0.5 && (at.y - f64::from(b.y) - 60.0).abs() < 0.5, "{at:?}");
    // Esc leaves the points, then the layer.
    h.key(Key::Esc, Mods::NONE);
    assert!(h.app.now().edit.points().is_none() && h.app.now().edit.one() == Some(v));
    h.key(Key::Char('p'), Mods { shift: true, ..Mods::NONE });
    let (from, to) = (place(&h, 100.0, 300.0), place(&h, 400.0, 420.0));
    hold(&mut h, from, to);
    shot(&mut h, "pencil");
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    assert_eq!(children(&h, "board").len(), 2)
}


#[test]
fn shapes_are_joined_and_a_path_is_offset_while_its_number_changes() {
    let one = "position: absolute; width: 140px; height: 140px";
    let page = format!("<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<div id=a data-kalka-type=ellipse data-kalka-name=Left style='{one}; left: 60px; top: 60px; border-radius: 50%; background-color: #6c5ce7'></div>\
<div id=b data-kalka-type=ellipse data-kalka-name=Right style='{one}; left: 140px; top: 90px; border-radius: 50%; background-color: #00b894'></div>\
<div id=c data-kalka-type=rectangle data-kalka-name=Box style='{one}; left: 400px; top: 60px; transform: rotate(20deg); outline: 12px dashed #e17055'></div></div>");
    let Some(mut h) = open_with(&page) else { return };
    calm(&mut h);
    let alt = Mods { alt: true, shift: true, ..Mods::NONE };
    let (a, b, c) = (id(&h, "a"), id(&h, "b"), id(&h, "c"));
    h.app.now_mut().edit.pick([a, b]);
    h.key(Key::Char('s'), alt);
    let u = h.app.now().edit.one().unwrap();
    assert!(h.app.now().edit.doc.is_joined(u));
    calm(&mut h);
    shot(&mut h, "joined");
    // The dialog shows the path further out, and Esc takes it back.
    h.app.now_mut().edit.pick([c]);
    h.send(kalka_app::Msg::Do(kalka_app::Command::OutlineStroke));
    calm(&mut h);
    let steps = h.app.now().edit.doc.steps();
    h.app.now_mut().edit.pick([u]);
    h.send(kalka_app::Msg::Do(kalka_app::Command::OffsetPath));
    calm(&mut h);
    let shown = h.app.now().edit.one().unwrap();
    assert!(shown != u && h.app.now().edit.doc.steps() == steps + 1);
    shot(&mut h, "offset");
    h.key(Key::Esc, Mods::NONE);
    calm(&mut h);
    assert_eq!((h.app.now().edit.one(), h.app.now().edit.doc.steps()), (Some(u), steps));
    h.send(kalka_app::Msg::Do(kalka_app::Command::OffsetPath));
    calm(&mut h);
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(h.app.now().edit.doc.steps(), steps + 1);
    h.app.now_mut().edit.pick([u]);
    h.key(Key::Char('f'), alt);
    let flat = h.app.now().edit.one().unwrap();
    assert!(flat != u && kalka_edit::has_points(&h.app.now().edit.doc, flat));
    calm(&mut h);
    shot(&mut h, "flat")
}

#[test]
fn an_instance_follows_the_joined_shape_of_its_component() {
    let one = "position: absolute; top: 20px; width: 60px; height: 60px; background-color: #6c5ce7";
    let page = format!("<div id=main data-kalka-id=main data-kalka-type=component data-kalka-name=Mark style='position: relative; width: 200px; height: 100px'>\
<div id=a style='{one}; left: 20px'></div><div id=b style='{one}; left: 50px'></div></div>\
<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 300px; background-color: #ffffff'></div>");
    let Some(mut h) = open_with(&page) else { return };
    let (a, b, board, main) = (id(&h, "a"), id(&h, "b"), id(&h, "board"), id(&h, "main"));
    let d = &mut h.app.now_mut().edit.doc;
    d.set_place(board, 0.0, 200.0);
    d.commit();
    calm(&mut h);
    h.app.now_mut().edit.pick([a, b]);
    h.key(Key::Char('u'), Mods { alt: true, shift: true, ..Mods::NONE });
    let d = &mut h.app.now_mut().edit.doc;
    let i = kalka_parts::insert_instance(d, main, board, kalka_doc::NONE).unwrap();
    calm(&mut h);
    let drawn = |h: &Harness<Kalka>, top: Id| {
        let d = &h.app.now().edit.doc;
        let u = d.walk(top).find(|k| d.is_joined(*k)).unwrap();
        let p = d.children(u).find(|k| d.node(*k).tag() == "path").unwrap();
        (d.style(u, "width").to_string(), d.attr(p, kalka_doc::Name::of("d")).to_string(), d.layers(u).count())
    };
    assert_eq!(drawn(&h, i), drawn(&h, main));
    let was = drawn(&h, i);
    h.app.now_mut().edit.pick([b]);
    h.key(Key::Right, Mods { shift: true, ..Mods::NONE });
    calm(&mut h);
    assert_eq!(drawn(&h, i), drawn(&h, main));
    assert_ne!(drawn(&h, i), was);
    // A step of its own, with nothing left to undo beside it.
    let steps = h.app.now().edit.doc.steps();
    h.app.now_mut().edit.undo();
    assert_eq!((drawn(&h, i), h.app.now().edit.doc.steps()), (was, steps - 1));
    shot(&mut h, "instance")
}

#[test]
fn a_mask_cuts_what_is_over_it() {
    let page = "<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<div id=round data-kalka-type=ellipse style='position: absolute; left: 100px; top: 100px; width: 200px; height: 200px; border-radius: 50%; background-color: #000000'></div>\
<div id=photo data-kalka-type=rectangle style='position: absolute; left: 80px; top: 80px; width: 300px; height: 160px; background-image: linear-gradient(90deg, #6c5ce7, #fd79a8)'></div></div>";
    let Some(mut h) = open_with(page) else { return };
    calm(&mut h);
    let (round, photo) = (id(&h, "round"), id(&h, "photo"));
    let spot = |h: &Harness<Kalka>, x: f32, y: f32| {
        let v = h.app.now().edit.camera.to_view(x, y);
        ((v.0 + 356.0) as u32, (v.1 + 45.0) as u32)
    };
    let ink = |h: &mut Harness<Kalka>, (x, y): (u32, u32)| {
        let (w, _, px) = h.pixels().unwrap();
        let i = (y * w + x) as usize * 4;
        [px[i], px[i + 1], px[i + 2]]
    };
    let (out, within) = (spot(&h, 350.0, 200.0), spot(&h, 200.0, 200.0));
    assert_ne!(ink(&mut h, out), [255; 3]);
    h.app.now_mut().edit.pick([round, photo]);
    h.app.now_mut().with_sight(|e, s| e.toggle_mask(s));
    h.app.now_mut().edit.unpick();
    calm(&mut h);
    shot(&mut h, "masked");
    assert_eq!(ink(&mut h, out), [255; 3]);
    assert_ne!(ink(&mut h, within), [255; 3]);
    h.app.now_mut().edit.undo();
    calm(&mut h);
    assert_ne!(ink(&mut h, out), [255; 3]);
}

#[test]
fn files_let_go_on_the_canvas_are_put_there_and_documents_open() {
    let Some(mut h) = open() else { return };
    calm(&mut h);
    let dir = std::env::temp_dir().join(format!("kalka-drop-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
    let bytes = {
        let of = |c: u8| b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/".iter().position(|x| *x == c).unwrap() as u32;
        let png: Vec<u8> = png.bytes().filter(|c| *c != b'=').collect();
        png.chunks(4).flat_map(|c| {
            let n = c.iter().fold(0, |n, b| n << 6 | of(*b)) << (6 * (4 - c.len()));
            n.to_be_bytes()[1..c.len()].to_vec()
        }).collect::<Vec<u8>>()
    };
    std::fs::write(dir.join("dot.png"), bytes).unwrap();
    std::fs::write(dir.join("mark.svg"), "<?xml version='1.0'?><svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 80 80' onload='x()'><script>x()</script><circle cx='40' cy='40' r='40' fill='#e17055'/></svg>").unwrap();
    let (x, y) = middle(&h, "free");
    h.move_to(x, y);
    h.event(Event::Files(vec![dir.join("mark.svg"), dir.join("dot.png")]));
    h.until(|k| k.now().edit.picked().len() == 2);
    calm(&mut h);
    shot(&mut h, "dropped");
    let (card, d) = (id(&h, "free"), &h.app.now().edit.doc);
    let made = children(&h, "free");
    assert_eq!(made, h.app.now().edit.picked());
    assert_eq!((d.layer_name(made[0]), d.layer_name(made[1])), ("mark".into(), "dot".into()));
    let html = d.outer_html(card);
    assert!(!html.contains("script") && !html.contains("onload") && html.contains("url(../assets/images/"), "{html}");
    let (a, b) = (on_canvas(&h, made[0]), on_canvas(&h, made[1]));
    assert_eq!((a.w, a.h, b.w, b.x - a.right()), (80.0, 80.0, 1.0, 20.0));
    h.app.now_mut().edit.undo();
    assert!(children(&h, "free").is_empty() && !h.app.now().edit.doc.can_undo());
    // Not a picture: it opens, wherever it falls.
    std::fs::write(dir.join("page.html"), "<!doctype html><body><h1>Hello</h1></body>").unwrap();
    h.move_to(100.0, 400.0);
    h.event(Event::Files(vec![dir.join("page.html")]));
    h.until(|k| !k.is_opening());
    assert_eq!(h.app.tabs.len(), 2);
    std::fs::remove_dir_all(&dir).ok();
}

#[test]
fn letters_become_a_path_and_join_with_shapes() {
    let page = "<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<p id=a data-kalka-name=Word style='position: absolute; left: 40px; top: 40px; width: 260px; margin: 0; font-size: 80px; font-weight: 700; color: #6c5ce7; transform: rotate(10deg)'>Kalka</p>\
<div id=b data-kalka-type=rectangle style='position: absolute; left: 330px; top: 60px; width: 240px; height: 110px; background-color: #00b894'></div>\
<p id=c data-kalka-name=Hole style='position: absolute; left: 350px; top: 70px; margin: 0; font-size: 64px; text-decoration: underline'>Hole</p>\
<div id=row data-kalka-type=group style='position: absolute; left: 40px; top: 240px; display: flex; gap: 12px'><p id=d style='margin: 0; font-size: 60px; color: #e17055'>One</p><p id=e style='margin: 0; font-size: 60px; font-style: italic'>two</p></div></div>";
    let Some(mut h) = open_with(page) else { return };
    calm(&mut h);
    shot(&mut h, "letters-before");
    let run = |h: &mut Harness<Kalka>, picked: Vec<Id>, c: kalka_app::Command| {
        let steps = h.app.now().edit.doc.steps();
        h.app.now_mut().edit.pick(picked);
        h.send(kalka_app::Msg::Do(c));
        h.until(|k| k.now().edit.doc.steps() > steps);
        assert_eq!(h.app.now().edit.doc.steps(), steps + 1);
        calm(h);
        h.app.now().edit.one().unwrap()
    };
    use kalka_app::Command::{Flatten, Join, OutlineText};
    let a = id(&h, "a");
    let v = run(&mut h, vec![a], OutlineText);
    let d = &h.app.now().edit.doc;
    assert_eq!((d.node(v).tag(), d.layer_name(v).as_str()), ("svg", "Word"));
    let (b, c) = (id(&h, "b"), id(&h, "c"));
    let u = run(&mut h, vec![b, c], Join(kalka_vector::Join::Subtract));
    let d = &h.app.now().edit.doc;
    assert_eq!(d.layers(u).map(|k| d.node(k).tag()).collect::<Vec<_>>(), ["div", "svg"]);
    let row = id(&h, "row");
    run(&mut h, vec![row], Flatten);
    h.app.now_mut().edit.pick([]);
    calm(&mut h);
    shot(&mut h, "letters");
    // A press on Undo gives the words back.
    for _ in 0..3 {
        h.app.now_mut().edit.undo();
    }
    assert!(h.app.now().edit.doc.is_text_layer(id(&h, "c")))
}
#[test]
fn a_list_is_typed_and_its_words_open_an_address() {
    let page = "<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<div id=a data-kalka-type=text style='position: absolute; left: 40px; top: 40px; width: 420px; font-size: 24px'>Shopping</div></div>";
    let Some(mut h) = open_with(page) else { return };
    calm(&mut h);
    let a = id(&h, "a");
    h.app.now_mut().edit.pick([a]);
    h.key(Key::Enter, Mods::NONE);
    h.key(Key::Right, Mods::NONE);
    h.type_text("\n");
    h.send(kalka_app::Msg::Do(kalka_app::Command::List(kalka_edit::List::Bullets)));
    h.type_text("Bread");
    h.key(Key::Enter, Mods::NONE);
    h.key(Key::Tab, Mods::NONE);
    h.type_text("With seeds");
    h.key(Key::Enter, Mods::NONE);
    h.key(Key::Tab, Mods::SHIFT);
    h.type_text("Milk");
    h.key(Key::Enter, Mods::NONE);
    calm(&mut h);
    let words = "Shopping\nBread\nWith seeds\nMilk\n";
    let e = |h: &Harness<Kalka>| h.app.now().edit.doc.outer_html(a);
    assert!(e(&h).contains("<p") && e(&h).matches("<ul").count() == 2 && e(&h).matches("<li").count() == 4, "{}", e(&h));
    // The caret stands where each letter is: down one line at each line, to the right along it.
    let caret = |h: &Harness<Kalka>| h.app.now().edit.caret(h.app.now().canvas.as_ref().unwrap()).unwrap().0;
    h.key(Key::Up, Mods { cmd: true, ..Mods::NONE });
    h.key(Key::Home, Mods { cmd: true, ..Mods::NONE });
    let mut last = caret(&h);
    for c in words.chars() {
        h.key(Key::Right, Mods::NONE);
        let now = caret(&h);
        assert!(if c == '\n' { now.y > last.y + 10.0 } else { now.x > last.x && (now.y - last.y).abs() < 1.0 }, "{c:?}: {last:?} {now:?}");
        last = now
    }
    shot(&mut h, "list");
    // A link, on the word before.
    h.key(Key::Up, Mods::NONE);
    h.key(Key::End, Mods { shift: true, ..Mods::NONE });
    assert_eq!(h.app.now().edit.chosen_words(), "Milk");
    h.key(Key::Char('k'), Mods::CMD);
    h.type_text("javascript:alert(1)");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.sees("Create link") && !e(&h).contains("<a"));
    shot(&mut h, "link");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("example.com");
    h.key(Key::Enter, Mods::NONE);
    assert!(!h.sees("Create link") && e(&h).contains("href=\"https://example.com\""), "{}", e(&h));
    h.key(Key::Esc, Mods::NONE);
    h.app.now_mut().edit.doc.begin("Space");
    kalka_style::letters::set_paragraph(&mut h.app.now_mut().edit.doc, a, 0, 30.0);
    h.app.now_mut().edit.doc.commit();
    h.send(kalka_app::Msg::Do(kalka_app::Command::AlignWords(1)));
    calm(&mut h);
    shot(&mut h, "list-apart")
}
#[test]
fn spaces_corners_and_even_layers_are_pulled_on_the_canvas() {
    let card = |n: &str, x: f32, c: &str| format!("<div id={n} data-kalka-type=rectangle style='position: absolute; left: {x}px; top: 300px; width: 100px; height: 80px; background-color: {c}'></div>");
    let page = format!("<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>\
<div id=row style='position: absolute; left: 60px; top: 40px; display: flex; gap: 40px; padding: 30px; background-color: #f1f2f6; border-radius: 16px'>\
<div data-kalka-type=rectangle style='width: 120px; height: 120px; background-color: #6c5ce7'></div><div data-kalka-type=rectangle style='width: 120px; height: 120px; background-color: #00b894'></div></div>{}{}{}</div>", card("a", 60.0, "#e17055"), card("b", 190.0, "#0984e3"), card("c", 320.0, "#fdcb6e"));
    let Some(mut h) = open_with(&page) else { return };
    let place = |h: &Harness<Kalka>, n: Id| h.app.now().edit.camera.rect_to_view(on_canvas(h, n)).moved(356.0, 45.0);
    calm(&mut h);
    let row = id(&h, "row");
    h.app.now_mut().edit.pick([row]);
    let r = place(&h, row);
    let gap = r.center();
    h.move_to(gap.0, gap.1);
    calm(&mut h);
    shot(&mut h, "knobs-gap");
    hold(&mut h, gap, (gap.0 + 20.0, gap.1));
    calm(&mut h);
    shot(&mut h, "knobs-gap-pulled");
    h.event(Event::Up(Button::Left));
    assert_eq!(h.app.now().edit.doc.style(row, "gap"), "60px");
    calm(&mut h);
    // Twice on a padding, its value is typed.
    let left = (place(&h, row).x + 15.0, place(&h, row).center().1);
    h.double_click(left.0, left.1);
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("50");
    shot(&mut h, "knobs-typed");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(h.app.now().edit.doc.style(row, "padding"), "30px 30px 30px 50px");
    let all = ["a", "b", "c"].map(|n| id(&h, n));
    h.app.now_mut().edit.pick(all);
    calm(&mut h);
    let (a, b) = (place(&h, all[0]), place(&h, all[1]));
    let room = ((a.right() + b.x) / 2.0, a.center().1);
    h.move_to(room.0, room.1);
    calm(&mut h);
    shot(&mut h, "knobs-even");
    h.app.now_mut().edit.pick([all[0], all[1]]);
    h.app.now_mut().with_sight(|e, s| e.nudge(s, -7.0, 9.0));
    h.app.now_mut().edit.pick(all);
    calm(&mut h);
    shot(&mut h, "knobs-tidy")
}

#[test]
fn strokes_swell_brushes_draw_and_shapes_are_built() {
    let wave = |n: &str, y: u32, ink: &str| format!("<svg id={n} viewBox='0 0 240 60' style='position: absolute; left: 40px; top: {y}px; width: 240px; height: 60px; overflow: visible'><path d='M0 30C60 -40 90 -10 120 30S200 90 240 30' fill='none' stroke='{ink}' stroke-width='14'/></svg>");
    let round = |n: &str, x: u32, c: &str| format!("<div id={n} data-kalka-type=ellipse style='position: absolute; left: {x}px; top: 300px; width: 140px; height: 140px; border-radius: 50%; background-color: {c}'></div>");
    let page = format!("<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>{}{}{}{}</div>", wave("v", 40, "#6c5ce7"), wave("w", 160, "#e17055").replace("left: 40px", "left: 340px"), round("a", 60, "#00b894"), round("b", 150, "#fdcb6e"));
    let Some(mut h) = open_with(&page) else { return };
    calm(&mut h);
    let [v, w, a, b] = ["v", "w", "a", "b"].map(|n| id(&h, n));
    let place = |h: &Harness<Kalka>, x: f32, y: f32| {
        let r = on_canvas(h, id(h, "board"));
        let p = h.app.now().edit.camera.rect_to_view(Rect::new(r.x + x, r.y + y, 0.0, 0.0));
        (p.x + 356.0, p.y + 45.0)
    };
    h.app.now_mut().edit.pick([v]);
    h.key(Key::Char('w'), Mods::SHIFT);
    assert_eq!(h.app.now().edit.tool, Tool::Width);
    calm(&mut h);
    let (from, to) = (place(&h, 160.0, 70.0), place(&h, 180.0, 55.0));
    hold(&mut h, from, to);
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    assert_eq!(kalka_edit::widths_of(&h.app.now().edit.doc, v).len(), 3);
    h.app.now_mut().edit.pick([w]);
    h.app.now_mut().edit.set_brush(Some(kalka_vector::Brush::new(kalka_vector::Tip::Leaves)));
    h.app.now_mut().edit.pick([v]);
    calm(&mut h);
    shot(&mut h, "swell");
    h.app.now_mut().edit.pick([a, b]);
    h.key(Key::Char('m'), Mods::SHIFT);
    calm(&mut h);
    let (from, to) = (place(&h, 100.0, 370.0), place(&h, 175.0, 370.0));
    hold(&mut h, from, to);
    calm(&mut h);
    shot(&mut h, "build-pick");
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    shot(&mut h, "build-made");
    assert_eq!(h.app.now().edit.picked().len(), 2);
    // Every brush, to be looked at.
    let list: String = kalka_vector::Tip::ALL.iter().enumerate().map(|(i, _)| wave(&format!("t{i}"), 20 + (i as u32 % 4) * 110, "#2d3436").replace("left: 40px", if i < 4 { "left: 40px" } else { "left: 340px" })).collect();
    let Some(mut h) = open_with(&format!("<div id=board style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>{list}</div>")) else { return };
    for (i, t) in kalka_vector::Tip::ALL.into_iter().enumerate() {
        let one = id(&h, &format!("t{i}"));
        h.app.now_mut().edit.pick([one]);
        h.app.now_mut().edit.set_brush(Some(kalka_vector::Brush::new(t)))
    }
    h.app.now_mut().edit.unpick();
    calm(&mut h);
    shot(&mut h, "brushes")
}
#[test]
fn words_run_along_a_path() {
    let curve = "<svg id=v viewBox='0 0 400 160' style='position: absolute; left: 120px; top: 160px; width: 400px; height: 160px; overflow: visible'><path d='M0 160C0 -50 400 -50 400 160' fill='none' stroke='#6c5ce7' stroke-width='2'/></svg>";
    let Some(mut h) = open_with(&format!("<div id=board style='position: relative; width: 640px; height: 480px; background-color: #ffffff'>{curve}</div>")) else { return };
    calm(&mut h);
    let v = id(&h, "v");
    // The top of the curve.
    let r = on_canvas(&h, v);
    let p = h.app.now().edit.camera.rect_to_view(Rect::new(r.x + r.w / 2.0, r.y + 2.5, 0.0, 0.0));
    let (x, y) = (p.x + 356.0, p.y + 45.0);
    h.key(Key::Char('t'), Mods::NONE);
    h.move_to(x, y);
    h.event(Event::Down(Button::Left));
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    assert_eq!(h.app.now().edit.typing(), Some(v));
    h.app.now_mut().edit.type_words("Words go around the bend, each letter on its own way");
    calm(&mut h);
    // The caret turns with the letters: up the first side, down the other.
    let caret = |h: &Harness<Kalka>| h.app.now().edit.caret(h.app.now().canvas.as_ref().unwrap()).unwrap();
    h.key(Key::Home, Mods { cmd: true, ..Mods::NONE });
    let first = caret(&h);
    assert!((first.0.y - first.1.y).abs() < 6.0, "{first:?}");
    let mut last = first.1;
    for i in 0..20 {
        h.key(Key::Right, Mods::NONE);
        let now = caret(&h).1;
        assert!(now.y < last.y && now.x >= last.x - 0.5 && now.dist(last) < 20.0, "{i}: {last:?} {now:?}");
        last = now
    }
    // Pulled over with the mouse.
    let k = h.app.now().edit.camera;
    let at = |c: (kalka_vector::Pt, kalka_vector::Pt)| {
        let m = c.0.mix(c.1, 0.5);
        let p = k.rect_to_view(Rect::new(m.x as f32, m.y as f32, 0.0, 0.0));
        (p.x + 356.0, p.y + 45.0)
    };
    let to = at(caret(&h));
    h.wait(1.0);
    hold(&mut h, at(first), to);
    h.event(Event::Up(Button::Left));
    assert_eq!(h.app.now().edit.chosen_words(), "Words go around the ");
    shot(&mut h, "along-typed");
    h.app.now_mut().edit.end_typing();
    h.app.now_mut().edit.dress("Size", &[("font-size", "28px"), ("color", "#e17055"), ("text-decoration", "underline")]);
    calm(&mut h);
    shot(&mut h, "along");
    // Its letters as paths look the same.
    let picture = |h: &mut Harness<Kalka>| {
        h.app.now_mut().edit.unpick();
        h.move_to(1.0, 1.0);
        calm(h);
        h.pixels().unwrap().2
    };
    let before = picture(&mut h);
    h.app.now_mut().edit.pick([v]);
    let steps = h.app.now().edit.doc.steps();
    h.send(kalka_app::Msg::Do(kalka_app::Command::OutlineText));
    h.until(|k| k.now().edit.doc.steps() > steps);
    calm(&mut h);
    let html = h.app.now().edit.doc.outer_html(h.app.now().edit.one().unwrap());
    assert!(!html.to_lowercase().contains("textpath") && html.contains("<path"), "{html}");
    let after = picture(&mut h);
    shot(&mut h, "along-outlined");
    // On the canvas alone: the name of the layer in the list is another one.
    let far = before.chunks(4).zip(after.chunks(4)).enumerate().filter(|(i, (a, b))| (360..1130).contains(&(i % 1440)) && a.iter().zip(*b).any(|(a, b)| a.abs_diff(*b) > 80)).count();
    // An SVG is drawn from a whole pixel, as in browsers: the letters may move by half of one, which shows on their edges.
    assert!(far < 600, "{far}")
}

const FORM: &str = "<div id=board data-kalka-name=Page style='position: relative; width: 600px; height: 400px; background-color: #ffffff'>\
<input id=i placeholder='Your city' style='position: absolute; left: 40px; top: 40px; width: 200px; height: 40px; padding: 0px 12px; font-size: 18px; background-color: #eef0ff'>\
<table id=t style='position: absolute; left: 40px; top: 110px; border-collapse: collapse'><tr><td id=c1 style='width: 80px; height: 40px; border: 1px solid #888888'>a</td><td id=c2 style='width: 80px; border: 1px solid #888888'>b</td></tr><tr><td id=c3 style='height: 40px; border: 1px solid #888888'>c</td><td id=c4 style='border: 1px solid #888888'>d</td></tr></table>\
<details id=more style='position: absolute; left: 300px; top: 40px'><summary id=label>More</summary><p id=p>Words</p></details>\
<dialog id=box style='width: 200px; height: 80px; background-color: #ffeaa7'><p id=sure>Sure?</p></dialog></div>";

#[test]
fn the_words_of_a_field_are_typed_over_on_the_canvas() {
    let Some(mut h) = open_with(FORM) else { return };
    calm(&mut h);
    let i = id(&h, "i");
    let at = middle(&h, "i");
    let said = |h: &Harness<Kalka>| h.app.now().edit.doc.attr(i, kalka_doc::Name::of("placeholder")).to_string();
    h.app.now_mut().edit.pick([i]);
    h.double_click(at.0, at.1);
    h.type_text("Your town");
    shot(&mut h, "field-over");
    assert_eq!(said(&h), "Your city");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(said(&h), "Your town");
    h.app.now_mut().edit.doc.undo();
    assert_eq!(said(&h), "Your city");
    // A press elsewhere writes it too.
    h.wait(1.0);
    h.double_click(at.0, at.1);
    h.type_text("Town");
    h.click(at.0 + 200.0, at.1 + 200.0);
    assert_eq!(said(&h), "Town")
}

#[test]
fn a_cell_pulled_gives_its_column_a_width() {
    let Some(mut h) = open_with(FORM) else { return };
    calm(&mut h);
    let (c3, zoom) = (id(&h, "c3"), h.app.now().edit.camera.zoom);
    h.app.now_mut().edit.pick([c3]);
    calm(&mut h);
    let v = h.app.now().edit.camera.rect_to_view(on_canvas(&h, id(&h, "c3"))).moved(356.0, 45.0);
    hold(&mut h, (v.right(), v.center().1), (v.right() + 60.0 * zoom, v.center().1));
    h.event(Event::Up(Button::Left));
    calm(&mut h);
    shot(&mut h, "cell-pulled");
    let w = |n: &str| on_canvas(&h, id(&h, n)).w;
    assert!((w("c1") - w("c3")).abs() < 0.1 && (w("c1") - 141.0).abs() < 3.0, "{} {}", w("c1"), w("c3"))
}

#[test]
fn what_is_closed_is_drawn_open_for_what_is_selected_in_it() {
    let Some(mut h) = open_with(FORM) else { return };
    calm(&mut h);
    let tall = |h: &Harness<Kalka>, n: &str| h.app.now().canvas.as_ref().unwrap().rect_of(&h.app.now().edit.doc, id(h, n)).map_or(0.0, |r| r.h);
    assert_eq!((tall(&h, "p"), tall(&h, "box")), (0.0, 0.0));
    let html = h.app.now().edit.doc.outer_html(id(&h, "board"));
    for (inner, n) in [("p", "p"), ("sure", "box")] {
        let inner = id(&h, inner);
        h.app.now_mut().edit.pick([inner]);
        calm(&mut h);
        shot(&mut h, &format!("opened-{n}"));
        assert!(tall(&h, n) > 10.0, "{n}")
    }
    h.app.now_mut().edit.unpick();
    calm(&mut h);
    assert_eq!((tall(&h, "p"), tall(&h, "box")), (0.0, 0.0));
    assert_eq!(h.app.now().edit.doc.outer_html(id(&h, "board")), html)
}

#[test]
fn a_state_shows_on_the_canvas_alone() {
    let Some(mut h) = open_with("<div id=board style='position: relative; width: 600px; height: 400px'><style>@media (hover:hover) { .b:hover > i { height: 90px !important } } @media (max-width: 500px) { i { width: 10px !important } }</style><div class=b id=b><i id=i style='display: block; width: 50px; height: 20px'></i></div></div>") else { return };
    calm(&mut h);
    let (b, board, i) = (id(&h, "b"), id(&h, "board"), id(&h, "i"));
    let html = h.app.now().edit.doc.outer_html(board);
    let none = kalka_canvas::AsIf::default();
    let (over, phone) = (kalka_canvas::AsIf { on: vec![(b, "hover".into())], ..none.clone() }, kalka_canvas::AsIf { wide: Some((board, 480.0)), ..none.clone() });
    for (as_if, size) in [(over, (50.0, 90.0)), (phone, (10.0, 20.0)), (none, (50.0, 20.0))] {
        h.app.now_mut().as_if = as_if;
        calm(&mut h);
        let r = on_canvas(&h, i);
        assert_eq!((r.w, r.h), size)
    }
    assert_eq!(h.app.now().edit.doc.outer_html(board), html)
}

fn png(shade: u8) -> Vec<u8> {
    let mut b = std::io::Cursor::new(vec![]);
    image::RgbImage::from_pixel(8, 8, image::Rgb([shade, 0, 0])).write_to(&mut b, image::ImageFormat::Png).unwrap();
    b.into_inner()
}
/// What a layer shows, whatever its layers are numbered.
fn seen(h: &Harness<Kalka>, top: Id) -> Vec<String> {
    let d = &h.app.now().edit.doc;
    d.walk(top).skip(1).map(|i| format!("{} {} {}", d.layer_name(i), d.attr(i, name::STYLE), d.node(i).text())).collect()
}

/// A button of which all was changed, copied in its file and to another.
#[test]
fn a_changed_component_stays_so_when_it_is_pasted() {
    const PHOTO: &str = "assets/images/photo.png";
    let page = "<div data-kalka-name=Star style='width:20px;height:20px;background:#ff0'></div><div data-kalka-name=Moon style='width:20px;height:20px;background:#00f'><b>m</b></div>\
<div id=home data-kalka-name=Home style='width:640px;height:480px;background-color:#fff'><img data-kalka-name=Photo src='../assets/images/photo.png' style='width:80px;height:80px'></div>\
<div data-kalka-name=Button style='width:200px;height:48px;display:flex;background:#335ceb'><div data-kalka-name=Label style='color:#fff'>Button</div><i data-kalka-name=Dot style='width:8px;height:8px;background:#fff'></i></div>";
    let Some(mut h) = open_with(page) else { return };
    h.app.now().files.add(PHOTO, &png(1));
    let d = &mut h.app.now_mut().edit.doc;
    let body = d.pages()[0].body;
    let named = |d: &kalka_doc::Doc, top: Id, n: &str| d.walk(top).find(|i| d.is_layer(*i) && d.layer_name(*i) == n).unwrap();
    let [star, moon, button, home] = ["Star", "Moon", "Button", "Home"].map(|n| named(d, body, n));
    assert!(kalka_parts::make_component(d, star) && kalka_parts::make_component(d, moon));
    kalka_parts::insert_instance(d, star, button, kalka_doc::NONE).unwrap();
    assert!(kalka_parts::make_component(d, button));
    let pay = kalka_parts::insert_instance(d, button, home, kalka_doc::NONE).unwrap();
    d.set_attr(pay, name::KALKA_NAME, "Pay");
    let icon = named(d, pay, "Star");
    assert!(kalka_parts::swap(d, icon, moon));
    let (label, dot) = (named(d, pay, "Label"), named(d, pay, "Dot"));
    d.begin("Change");
    d.set_words(label, "Pay now");
    d.set_styles(label, &[("color", "#ff0000".to_string())]);
    d.set_styles(dot, &[("width", "14px".to_string())]);
    d.set_styles(pay, &[("background", "#00b894".to_string()), ("width", "300px".to_string())]);
    d.commit();
    calm(&mut h);
    let was = seen(&h, home);
    assert!(was.iter().any(|l| l.contains("Pay now")) && was.iter().any(|l| l.contains("#00f")), "{was:?}");
    let changes = |h: &Harness<Kalka>, top: Id| {
        let d = &h.app.now().edit.doc;
        let i = d.walk(top).find(|i| d.is_layer(*i) && d.layer_name(*i) == "Pay").unwrap();
        (kalka_parts::overrides(d, i).len(), kalka_parts::component_of(d, i).map(|c| d.layer_name(c).to_string()))
    };
    let had = changes(&h, home);
    h.app.now_mut().edit.pick([home]);
    calm(&mut h);
    h.key(Key::Char('c'), Mods::CMD);
    h.key(Key::Char('v'), Mods::CMD);
    calm(&mut h);
    let new = h.app.now().edit.one().unwrap();
    assert!(new != home);
    assert_eq!((seen(&h, new), changes(&h, new)), (was.clone(), had.clone()));

    // Another file, with another picture of that name.
    let mut other = kalka_files::blank();
    kalka_files::add_artboard(&mut other, 0, "Old", (0.0, 0.0, 200.0, 200.0));
    h.app.add(Tab::new(other, None));
    h.app.now().files.add(PHOTO, &png(200));
    calm(&mut h);
    h.key(Key::Char('v'), Mods::CMD);
    h.until(|k| k.now().edit.one().is_some());
    calm(&mut h);
    shot(&mut h, "pasted");
    let new = h.app.now().edit.one().unwrap();
    assert_eq!((seen(&h, new), changes(&h, new)), (was, had));
    let t = h.app.now();
    let photo = named(&t.edit.doc, new, "Photo");
    let file = t.edit.doc.attr(photo, name::SRC).trim_start_matches("../").to_string();
    assert!(file != PHOTO && t.files.read(&file) == Some(png(1)) && t.files.read(PHOTO) == Some(png(200)), "{file}");
    // One step brought all of it.
    h.key(Key::Char('z'), Mods::CMD);
    let d = &h.app.now().edit.doc;
    assert_eq!((d.pages().len(), d.layers(d.pages()[0].body).count()), (1, 1));
}

/// Lines of the menus that do one thing each: a look for what is drawn next, another page, a copy of the whole file.
#[test]
fn the_menus_keep_a_look_change_page_and_copy_the_file() {
    use kalka_app::Command::{Delete, DuplicateFile, KeepLook, MoveToPage, Nudge};
    let page = "<div id=board data-kalka-name=Home style='position: relative; width: 640px; height: 480px; background-color: #ffffff'><div id=box data-kalka-type=rectangle style='position: absolute; left: 20px; top: 20px; width: 100px; height: 60px; background-color: #e11d48; border-radius: 12px'></div><div id=row data-kalka-name=Row style='position: absolute; left: 200px; top: 20px; width: 40px; height: 40px'></div></div>";
    let Some(mut h) = open_with(page) else { return };
    let run = |h: &mut Harness<Kalka>, c: kalka_app::Command| {
        assert!(kalka_app::commands::can(&h.app, c), "{c:?}");
        h.send(kalka_app::Msg::Do(c));
        calm(h)
    };
    calm(&mut h);
    let b = on_canvas(&h, id(&h, "board"));
    let pick = |h: &mut Harness<Kalka>, n: &str| {
        let i = id(h, n);
        h.app.now_mut().edit.pick([i]);
        h.frame()
    };
    pick(&mut h, "row");
    assert!(!kalka_app::commands::can(&h.app, KeepLook) && !kalka_app::commands::can(&h.app, MoveToPage));

    pick(&mut h, "box");
    run(&mut h, KeepLook);
    let draw = |h: &mut Harness<Kalka>, tool: Tool, y: f32| {
        h.app.now_mut().edit.tool = tool;
        let at = |h: &Harness<Kalka>, x: f32, y: f32| {
            let v = h.app.now().edit.camera.to_view(b.x + x, b.y + y);
            (v.0 + 356.0, v.1 + 45.0)
        };
        let (from, to) = (at(h, 40.0, y), at(h, 140.0, y + 80.0));
        hold(h, from, to);
        h.event(Event::Up(Button::Left));
        calm(h);
        let d = &h.app.now().edit;
        d.doc.attr(d.one().unwrap(), kalka_doc::name::STYLE).to_string()
    };
    let (square, round) = (draw(&mut h, Tool::Rectangle, 160.0), draw(&mut h, Tool::Ellipse, 280.0));
    assert!(square.contains("#e11d48") && square.contains("border-radius: 12px") && square.contains("width: 100px"), "{square}");
    assert!(round.contains("#e11d48") && round.contains("border-radius: 50%"), "{round}");
    shot(&mut h, "kept-look");

    let steps = h.app.now().edit.doc.steps();
    let second = h.app.now_mut().edit.doc.add_page("Second");
    pick(&mut h, "box");
    let one = id(&h, "box");
    run(&mut h, MoveToPage);
    shot(&mut h, "pages");
    h.click_text("Second");
    calm(&mut h);
    let d = &h.app.now().edit.doc;
    assert!(d.is_inside(one, d.pages()[second].body) && d.steps() > steps);

    let tabs = h.app.tabs.len();
    run(&mut h, DuplicateFile);
    assert_eq!(h.app.tabs.len(), tabs + 1);
    let t = h.app.now();
    assert!(t.path.is_none() && !t.edit.doc.is_saved() && t.name() == "Untitled copy" && t.edit.doc.pages().len() == 2, "{}", t.name());
    shot(&mut h, "copied-file");
    // Each lives on its own.
    let before = h.app.tabs[tabs - 1].edit.doc.steps();
    pick(&mut h, "row");
    run(&mut h, Delete);
    assert_eq!(h.app.tabs[tabs - 1].edit.doc.steps(), before);
    run(&mut h, Nudge);
    shot(&mut h, "nudge")
}
