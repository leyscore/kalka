// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_app::marks::Show;
use kalka_app::{Command, Kalka, Tab};
use kalka_prefs::{Outline, Preview, Theme};
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

/// The app in a window of the size of the pictures of the official one.
fn open(tab: Tab) -> Option<Harness<Kalka>> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(tab);
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some(h)
}
fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
fn blank() -> Tab {
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    Tab::new(d, None)
}

#[test]
fn drawing_moving_and_undoing_with_the_mouse_and_the_keyboard() {
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    let layers = |h: &Harness<Kalka>| h.app.now().edit.doc.len();
    let before = layers(&h);
    h.key(Key::Char('r'), Mods::NONE);
    h.drag((600.0, 300.0), (800.0, 420.0));
    assert_eq!(layers(&h), before + 1);
    let id = h.app.now().edit.one().unwrap();
    calm(&mut h);
    assert!(h.sees("200 × 120") || h.app.now().canvas.as_ref().unwrap().rect_of(&h.app.now().edit.doc, id).is_some_and(|r| (r.w, r.h) == (200.0, 120.0)));
    let left = |h: &Harness<Kalka>| h.app.now().edit.doc.style(id, "left").to_string();
    let at = left(&h);
    h.drag((700.0, 360.0), (740.0, 360.0));
    assert_ne!(left(&h), at);
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(left(&h), at);
    h.key(Key::Right, Mods::SHIFT);
    assert_ne!(left(&h), at);
    // The layers' list has it, and picks it.
    h.app.now_mut().edit.unpick();
    h.frame();
    h.click_text("Rectangle 1");
    assert_eq!(h.app.now().edit.one(), Some(id));
    h.key(Key::Backspace, Mods::NONE);
    assert!(h.app.now().edit.picked().is_empty() && !h.sees("Rectangle 1"));
}

#[test]
fn a_field_of_the_panel_changes_the_layer() {
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    h.click_text("Home");
    h.frame();
    h.click_text("560");
    h.type_text("300");
    h.key(Key::Enter, Mods::NONE);
    let e = &h.app.now().edit;
    assert_eq!(e.doc.style(e.one().unwrap(), "width"), "300px");
}

fn point(h: &mut Harness<Kalka>, words: &str) {
    let (x, y) = h.find(words).unwrap_or_else(|| panic!("{words}")).center();
    h.move_to(x, y);
    h.wait(0.2)
}

#[test]
fn zooming_does_not_fill_the_card() {
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    let mut most: f32 = 0.0;
    for i in 0..12 {
        h.app.now_mut().edit.camera.zoom = 1.0 + i as f32 * 0.17;
        h.frame();
        calm(&mut h);
        most = most.max(h.app.card_megabytes)
    }
    // The view alone is 20 MB, and the artboard fills it twelve times.
    assert!(most > 4.0 && most < 90.0, "{most} MB")
}

#[test]
fn menus_do_what_they_say() {
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    h.press(700.0, 300.0, kalka_ui::Button::Right);
    point(&mut h, "Arrange and mask");
    assert!(h.sees("Bring to front"));
    h.click_text("Duplicate");
    assert_eq!(h.app.now().edit.doc.layers(h.app.now().edit.body()).count(), 2);
    assert!(!h.sees("Arrange and mask"));
}

#[test]
fn the_other_button_is_for_the_screen_it_is_on() {
    let mut d = kalka_files::blank();
    let ids: Vec<_> = [("Welcome", 0.0), ("Offline", 460.0)]
        .map(|(name, x)| {
            let b = kalka_files::add_artboard(&mut d, 0, name, (x, 0.0, 360.0, 500.0));
            d.read_nodes("<div data-kalka-name=Card style='position:absolute;left:40px;top:40px;width:280px;height:200px;background:#356'></div>", b);
            b
        })
        .into();
    let Some(mut h) = open(Tab::new(d, None)) else { return };
    calm(&mut h);
    // Points of the window, from the corner of a screen.
    let on = |h: &Harness<Kalka>, id, x: f32, y: f32| {
        let t = h.app.now();
        let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, id).unwrap());
        (356.0 + r.x + x, 45.0 + r.y + y)
    };
    let other = |h: &mut Harness<Kalka>, at: (f32, f32)| {
        h.press(at.0, at.1, kalka_ui::Button::Right);
        h.frame();
        let picked = h.app.now().edit.picked().to_vec();
        assert_eq!(h.sees("Arrange and mask"), !picked.is_empty());
        h.key(Key::Esc, Mods::NONE);
        h.frame();
        picked
    };
    let (a, b) = (ids[0], ids[1]);
    let name = |h: &Harness<Kalka>, id| on(h, id, 10.0, -12.0);
    let (name_a, name_b) = (name(&h, a), name(&h, b));
    // By its name: picked before, or not.
    h.click(name_b.0, name_b.1);
    assert_eq!(h.app.now().edit.picked(), [b]);
    assert_eq!(other(&mut h, name_b), [b]);
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.press(name_b.0, name_b.1, kalka_ui::Button::Right);
        h.wait(0.4);
        h.shot(std::path::Path::new(&to).join("menu-name.png").to_str().unwrap());
        h.key(Key::Esc, Mods::NONE)
    }
    assert_eq!(other(&mut h, name_a), [a]);
    // Inside a screen that is picked, the menu is still for it; elsewhere, for what is there.
    let card = on(&h, a, 100.0, 100.0);
    assert_eq!(other(&mut h, card), [a]);
    let card = on(&h, b, 100.0, 100.0);
    let one = other(&mut h, card);
    assert!(one.len() == 1 && h.app.now().edit.doc.layer_name(one[0]) == "Card");
    let ground = on(&h, b, 10.0, 400.0);
    assert_eq!(other(&mut h, ground), [b]);
    // Several stay together, by a name or from inside.
    h.app.now_mut().edit.pick([a, b]);
    assert_eq!(other(&mut h, name_a), [a, b]);
    assert_eq!(other(&mut h, card), [a, b]);
    // One that is locked, picked in the list, can be unlocked from there.
    h.app.now_mut().edit.pick([b]);
    h.app.now_mut().edit.lock(b);
    calm(&mut h);
    h.app.now_mut().edit.pick([b]);
    assert_eq!(other(&mut h, ground), [b]);
    // On nothing, nothing.
    let void = on(&h, a, -30.0, 200.0);
    assert!(other(&mut h, void).is_empty())
}

#[test]
fn the_app_menu_and_the_zoom() {
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    h.click(26.0, 22.0);
    point(&mut h, "Preferences");
    // The panel says "Theme" as well: this one is over "Language".
    let (x, y) = h.find("Language").unwrap().center();
    h.move_to(x, y - 28.0);
    h.wait(0.2);
    h.click_text("Light");
    assert!(h.app.own.prefs.theme == Theme::Light && !h.sees("Language"));
    let zoom = format!("{}%", (h.app.now().edit.camera.zoom * 100.0).round());
    h.click_text(&zoom);
    h.type_text("150");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(h.app.now().edit.camera.zoom, 1.5);
    h.click_text("150%");
    h.click_text("Zoom to 50%");
    assert_eq!(h.app.now().edit.camera.zoom, 0.5)
}

#[test]
fn a_closed_document_comes_back() {
    let dir = std::env::temp_dir().join(format!("kalka-shut-{}", std::process::id()));
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    let copy = kalka_files::Copier::default().copy(&d);
    kalka_files::Folder::default().save_as(&copy, &Default::default(), &dir.join("One.kalka")).unwrap();
    let Some(mut h) = open(blank()) else { return };
    h.app.open(&dir.join("One.kalka"));
    h.until(|k| !k.is_opening());
    assert!(h.sees("One"));
    h.key(Key::Char('w'), Mods::CMD);
    assert!(!h.sees("One"));
    h.key(Key::Char('t'), Mods::CMD_SHIFT);
    h.until(|k| !k.is_opening());
    assert!(h.sees("One"));
    std::fs::remove_dir_all(dir).unwrap()
}

#[test]
fn the_palette_finds_and_runs() {
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    h.key(Key::Char('k'), Mods::CMD);
    assert!(h.sees("Find or run a command…") || h.sees("New"));
    h.type_text("zoom to 100");
    h.key(Key::Down, Mods::NONE);
    h.key(Key::Up, Mods::NONE);
    h.key(Key::Enter, Mods::NONE);
    assert!(h.app.pop.is_none() && h.app.now().edit.camera.zoom == 1.0);
    // What cannot be done now is not offered.
    h.key(Key::Char('k'), Mods::CMD);
    h.type_text("redo");
    assert!(!h.sees("Redo"));
    h.type_text("zz");
    assert!(h.sees("No commands found."));
    h.key(Key::Esc, Mods::NONE);
    assert!(h.app.pop.is_none())
}

#[test]
fn the_shortcuts_answer_to_the_keys_pressed() {
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    h.key(Key::Char('r'), Mods::NONE);
    h.key(Key::Char('/'), Mods::CMD);
    assert!(h.sees("Keyboard shortcuts") && h.sees("Hand"));
    h.key(Key::Char('z'), Mods::CMD);
    assert!(h.sees("2 shortcuts") && h.sees("Redo") && !h.sees("Hand"));
    h.click_text("Show everything");
    h.click_text("Filter shortcuts");
    h.type_text("ellipse");
    assert!(h.sees("Ellipse") && !h.sees("Redo"));
    h.key(Key::Esc, Mods::NONE);
    if h.app.pop.is_some() {
        h.key(Key::Esc, Mods::NONE)
    }
    assert!(h.app.pop.is_none())
}

#[test]
fn pages_are_renamed_copied_moved_and_deleted() {
    let Some(mut h) = open(blank()) else { return };
    // The right panel says the name of the page too.
    h.app.own.prefs.set(|p| p.right = kalka_prefs::Stand::Hidden);
    calm(&mut h);
    let names = |h: &Harness<Kalka>| h.app.now().edit.doc.pages().iter().map(|p| p.name.clone()).collect::<Vec<_>>().join(", ");
    let shown = |h: &Harness<Kalka>| h.app.now().edit.doc.pages()[h.app.now().edit.page].name.clone();
    let r = h.find("Page 1").unwrap().center();
    h.double_click(r.0, r.1);
    h.type_text("Start");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(names(&h), "Start");
    let menu = |h: &mut Harness<Kalka>, page: &str, words: &str| {
        let r = h.find(page).unwrap().center();
        h.press(r.0, r.1, kalka_ui::Button::Right);
        h.click_text(words)
    };
    menu(&mut h, "Start", "Duplicate");
    assert_eq!((names(&h), shown(&h)), ("Start, Start copy".into(), "Start copy".into()));
    assert!(h.sees("Home"), "the artboards are copied too");
    let (a, b) = (h.find("Start").unwrap().center(), h.find("Start copy").unwrap().center());
    h.drag(b, (b.0, a.1 - 12.0));
    assert_eq!((names(&h), shown(&h)), ("Start copy, Start".into(), "Start copy".into()));
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!((names(&h), shown(&h)), ("Start, Start copy".into(), "Start copy".into()));
    menu(&mut h, "Start copy", "Delete");
    assert_eq!((names(&h), shown(&h)), ("Start".into(), "Start".into()));
    // The last one stays.
    menu(&mut h, "Start", "Delete");
    assert_eq!(names(&h), "Start")
}

#[test]
fn layers_are_moved_by_hand_and_found() {
    let mut d = kalka_files::blank();
    let home = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 300.0, 300.0));
    let next = kalka_files::add_artboard(&mut d, 0, "Next", (400.0, 0.0, 300.0, 300.0));
    let mut add = |name: &str, left: f32| {
        let i = d.create("div");
        d.set_attr(i, kalka_doc::name::KALKA_NAME, name);
        d.set_attr(i, kalka_doc::name::STYLE, &format!("position: absolute; left: {left}px; top: 20px; width: 40px; height: 40px; background-color: #888"));
        d.insert(i, home, kalka_doc::NONE);
        i
    };
    let (one, two) = (add("One", 20.0), add("Two", 80.0));
    let Some(mut h) = open(Tab::new(d, None)) else { return };
    calm(&mut h);
    h.app.now_mut().edit.pick([one]);
    h.frame();
    // Places are read while nothing is selected: the panel on the right writes the names too.
    let at = |h: &mut Harness<Kalka>, s: &str| {
        let was = h.app.now().edit.picked().to_vec();
        h.app.now_mut().edit.unpick();
        h.frame();
        let r = h.find(s).unwrap_or_else(|| panic!("{s}")).center();
        h.app.now_mut().edit.pick(was);
        h.frame();
        r
    };
    let doc = |h: &Harness<Kalka>, id| (h.app.now().edit.doc.parent(id).unwrap(), h.app.now().edit.doc.layers(home).position(|l| l == id));
    // Over the other one, in the same artboard.
    let (a, b) = (at(&mut h, "One"), at(&mut h, "Two"));
    h.drag(a, (b.0, b.1 - 12.0));
    assert_eq!((doc(&h, two), doc(&h, one)), ((home, Some(0)), (home, Some(1))));
    // Both in the other artboard: they stay where they are on the canvas.
    let r = at(&mut h, "Two");
    h.event(kalka_ui::Event::Mods(Mods::CMD));
    h.click(r.0, r.1);
    h.event(kalka_ui::Event::Mods(Mods::NONE));
    let to = at(&mut h, "Next");
    h.drag(r, to);
    assert_eq!((doc(&h, one).0, doc(&h, two).0), (next, next));
    let d = &h.app.now().edit.doc;
    assert_eq!((d.style(one, "left"), d.style(two, "left"), d.layers(next).collect::<Vec<_>>()), ("-380px", "-320px", vec![two, one]));
    // An artboard does not go in what it holds.
    let (a, b) = (at(&mut h, "Next"), at(&mut h, "One"));
    h.drag(a, b);
    assert_eq!(h.app.now().edit.doc.parent(next), Some(h.app.now().edit.body()));
    // Found by a part of the name, then shown among the others.
    let r = at(&mut h, "Layers");
    h.click(334.0, r.1);
    h.type_text("tw");
    assert!(h.sees("Two") && !h.sees("One"));
    h.type_text("zz");
    assert!(h.sees("No layer has this name"));
    h.key(Key::Esc, Mods::NONE);
    assert!(h.sees("One") && h.sees("Layers"))
}

/// Two texts and a frame that say "Card".
fn texts() -> Tab {
    let mut d = kalka_files::blank();
    let home = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 300.0));
    for (i, words) in ["A card, and another card", "No CARDS here"].into_iter().enumerate() {
        let p = d.create("p");
        d.set_attr(p, kalka_doc::name::STYLE, &format!("position: absolute; left: 20px; top: {}px; margin: 0", 20 + i * 40));
        let w = d.create_text(words);
        d.insert(w, p, kalka_doc::NONE);
        d.insert(p, home, kalka_doc::NONE)
    }
    let c = d.create("div");
    d.set_attr(c, kalka_doc::name::KALKA_NAME, "Card");
    d.set_attr(c, kalka_doc::name::STYLE, "position: absolute; left: 20px; top: 120px; width: 100px; height: 60px; background-color: #ddd");
    d.insert(c, home, kalka_doc::NONE);
    Tab::new(d, None)
}

#[test]
fn words_are_found_and_replaced() {
    let Some(mut h) = open(texts()) else { return };
    calm(&mut h);
    h.key(Key::Char('f'), Mods::CMD);
    h.type_text("card");
    assert!(h.sees("4 results") && h.sees("Layer name"));
    h.key(Key::Enter, Mods::NONE);
    assert!(h.sees("1 of 4"));
    h.key(Key::Enter, Mods::SHIFT);
    assert!(h.sees("4 of 4") && h.app.now().edit.one().is_some_and(|i| h.app.now().edit.doc.layer_name(i) == "Card"));
    // Only in the words, then other words in their place.
    h.click(303.0, 109.0);
    h.click_text("Whole words");
    assert!(h.sees("3 of 3"));
    h.click(331.0, 109.0);
    h.click_text("Replace with…");
    h.type_text("box");
    h.click_text("Replace all");
    let texts = |h: &Harness<Kalka>| h.app.now().edit.doc.text_of(h.app.now().edit.body());
    assert_eq!(texts(&h), "A box, and another boxNo CARDS here");
    assert!(h.sees("Replaced 2 matches"));
    h.click(700.0, 860.0);
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(texts(&h), "A card, and another cardNo CARDS here");
    assert!(h.sees("Card"), "the list follows")
}

#[test]
fn a_selection_is_renamed_by_a_pattern() {
    let Some(mut h) = open(texts()) else { return };
    calm(&mut h);
    let ids: Vec<_> = {
        let e = &h.app.now().edit;
        e.doc.layers(e.doc.layers(e.body()).next().unwrap()).collect()
    };
    h.app.now_mut().edit.pick(ids.clone());
    h.key(Key::Char('r'), Mods::CMD);
    assert!(h.sees("Rename 3 layers"));
    h.type_text("Row ");
    h.click_text("Number ↑");
    // The field still has the keyboard: the name goes on.
    h.type_text("b");
    assert!(h.sees("Row 1b") && h.sees("Row 3b") && h.sees("Start ascending from"));
    h.key(Key::Enter, Mods::NONE);
    assert!(!h.sees("Rename 3 layers"));
    let d = &h.app.now().edit.doc;
    assert_eq!(ids.iter().map(|i| d.layer_name(*i)).collect::<Vec<_>>(), ["Row 1b", "Row 2b", "Row 3b"])
}

/// The window as it was left, whichever way it stands: pictures, and what each way moves.
#[test]
fn the_panels_and_the_tools_stand_where_they_are_put() {
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    let to = std::env::var("KALKA_SHOTS").ok();
    h.scale = 2.0;
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        calm(h);
        if let Some(to) = &to {
            h.shot(&format!("{to}/layout-{name}.png"))
        }
    };
    let view = |h: &Harness<Kalka>| h.app.now().edit.view;
    let first = view(&h);
    // The line between the layers and the canvas.
    h.drag((355.5, 500.0), (455.5, 500.0));
    assert_eq!(view(&h).0, first.0 - 100.0);
    h.drag((1143.5, 500.0), (1043.5, 500.0));
    assert_eq!(view(&h).0, first.0 - 200.0);
    h.drag((455.5, 500.0), (60.0, 500.0));
    assert_eq!(view(&h).0, first.0 - 100.0 + 39.0, "a column keeps the width its fields need");
    let layout = |h: &mut Harness<Kalka>, words: &[&str]| {
        for w in words {
            h.app.pop = Some(kalka_app::Pop::Layout);
            h.frame();
            // The right panel's lines are the last ones.
            h.click_text(w)
        }
        h.frame()
    };
    layout(&mut h, &["Reset layout"]);
    assert_eq!(view(&h), first);
    // The tools, carried to the left.
    let grip = h.app.own.prefs.tools;
    h.click(10.0, 700.0);
    let bar = h.find("Ask Pebble").unwrap();
    let from = (bar.x - 420.0, bar.center().1);
    h.move_to(from.0, from.1);
    h.event(kalka_ui::Event::Down(kalka_ui::Button::Left));
    h.move_to(from.0 - 100.0, 600.0);
    h.move_to(420.0, 500.0);
    shot(&mut h, "carried");
    h.event(kalka_ui::Event::Up(kalka_ui::Button::Left));
    h.frame();
    assert_ne!(h.app.own.prefs.tools, grip);
    assert!(!h.sees("Ask Pebble"));
    shot(&mut h, "tools-left");
    h.app.pop = Some(kalka_app::Pop::Layout);
    shot(&mut h, "menu");
    layout(&mut h, &["Reset layout", "Hidden"]);
    assert!(view(&h).0 > first.0 && !h.sees("Prototype"));
    layout(&mut h, &["Floating"]);
    assert!(h.sees("Prototype") && h.sees("Right panel"));
    let head = h.find("Right panel").unwrap().center();
    h.drag(head, (head.0 - 200.0, head.1 + 60.0));
    let moved = h.find("Right panel").unwrap().center();
    assert_eq!((moved.0, moved.1), (head.0 - 200.0, head.1 + 60.0));
    shot(&mut h, "floating");
    layout(&mut h, &["Reset layout"]);
    // The canvas over the window: the layers wait behind the rail, the properties for a selection.
    h.key(Key::Char('\\'), Mods { shift: true, ..Mods::CMD });
    calm(&mut h);
    assert_eq!(view(&h), (1440.0, 900.0));
    assert!(!h.sees("Layers") && !h.sees("Prototype") && h.sees("Share"));
    shot(&mut h, "wide");
    h.app.now_mut().edit.pick_all();
    h.app.panel = Some(kalka_app::Panel::Layers);
    h.frame();
    assert!(h.sees("Layers") && h.sees("Prototype"));
    shot(&mut h, "wide-picked");
    // The buttons of the sections end on the line of the fields, however wide the panel is.
    let ends = |h: &Harness<Kalka>, edge: f32| {
        for tip in ["Add fill", "Add stroke", "Add effect"] {
            let r = h.tipped(tip).unwrap_or_else(|| panic!("no {tip}"));
            assert!((r.right() - (edge - 14.0 + 5.0)).abs() < 0.6, "{tip} ends at {} in a panel that ends at {edge}", r.right())
        }
    };
    ends(&h, 1440.0 - 8.0 - 1.0);
    h.key(Key::Char('\\'), Mods { shift: true, ..Mods::CMD });
    h.frame();
    assert!(h.sees("Layers") && view(&h) == first);
    h.drag((1143.5, 500.0), (1400.0, 500.0));
    shot(&mut h, "narrow");
    ends(&h, 1440.0 - 8.0 - 1.0);
    h.drag((1167.5, 500.0), (1000.0, 500.0));
    shot(&mut h, "large");
    ends(&h, 1440.0 - 8.0 - 1.0);
    h.app.own.prefs.set(|p| (p.right, p.right_card.w, p.right_card.h) = (kalka_prefs::Stand::Floating, 0.0, 800.0));
    shot(&mut h, "narrow-card");
    let card = h.find("Right panel").unwrap().x - 27.0 + 236.0;
    ends(&h, card - 1.0);
    layout(&mut h, &["Reset layout"]);
    h.app.pop = Some(kalka_app::Pop::Bell);
    shot(&mut h, "bell");
    h.app.pop = Some(kalka_app::Pop::About);
    shot(&mut h, "about");
    h.app.pop = None;
    h.key(Key::Char('\\'), Mods::CMD);
    shot(&mut h, "bare");
    h.key(Key::Char('\\'), Mods::CMD);
    // Many documents, then the smallest window.
    for _ in 0..14 {
        h.app.add(blank())
    }
    let at = h.app.tab;
    h.app.pop = Some(kalka_app::Pop::Tab(at, 700.0, 30.0));
    shot(&mut h, "tabs");
    h.click_text("Close");
    assert!(h.app.pop.is_none());
    h.key(Key::Esc, Mods::NONE);
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(blank());
    let mut h = Harness::new(k, 900.0, 560.0);
    h.scale = 2.0;
    if h.open_gpu() {
        shot(&mut h, "small")
    }
}

#[test]
fn the_language_changes_at_once() {
    let Some(mut h) = open(blank()) else { return };
    h.click(26.0, 22.0);
    point(&mut h, "Preferences");
    point(&mut h, "Language");
    h.click_text("Français");
    assert!(h.sees("Calques") && !h.sees("Layers"));
    assert_eq!(h.app.own.prefs.language, "fr")
}

/// What to look at beside the official pictures: `KALKA_SHOTS=folder cargo test -p kalka-app --test app screens`
#[test]
fn screens() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    let light = std::env::var("KALKA_LIGHT").is_ok();
    let fresh = || {
        let mut h = open(blank()).unwrap();
        h.scale = 2.0;
        h.app.own.prefs.set(|p| p.theme = if light { Theme::Light } else { Theme::Dark });
        calm(&mut h);
        h
    };
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        calm(h);
        h.shot(&format!("{to}/{name}.png"))
    };
    let mut h = fresh();
    h.click(26.0, 22.0);
    for m in ["File", "Edit", "View", "Object", "Vector", "Text", "Arrange"] {
        point(&mut h, m);
        if m == "View" {
            point(&mut h, "Theme")
        }
        shot(&mut h, &format!("menu-{m}"))
    }
    let mut h = fresh();
    h.press(700.0, 300.0, kalka_ui::Button::Right);
    point(&mut h, "Arrange and mask");
    shot(&mut h, "context");
    let mut h = fresh();
    let zoom = format!("{}%", (h.app.now().edit.camera.zoom * 100.0).round());
    h.click_text(&zoom);
    shot(&mut h, "zoom");
    let mut h = fresh();
    for i in 0..4 {
        h.app.pop = Some(kalka_app::Pop::Tools(i));
        h.frame();
        if i == 2 {
            shot(&mut h, "tools")
        }
    }
    h.app.pop = Some(kalka_app::Pop::Help);
    shot(&mut h, "help");
    let mut h = fresh();
    h.click(320.0, 100.0);
    // The one of the list: the panel of the page has its name too.
    let r = h.find_all("Page 1").into_iter().min_by(|a, b| a.x.total_cmp(&b.x)).unwrap().center();
    h.press(r.0, r.1, kalka_ui::Button::Right);
    shot(&mut h, "page-menu");
    h.click_text("Rename");
    shot(&mut h, "page-rename");
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Char('r'), Mods::NONE);
    h.drag((600.0, 300.0), (800.0, 420.0));
    h.key(Key::Char('o'), Mods::NONE);
    h.drag((600.0, 500.0), (700.0, 600.0));
    h.app.now_mut().edit.unpick();
    h.frame();
    let (a, b) = (h.find("Ellipse 1").unwrap().center(), h.find("Rectangle 1").unwrap().center());
    h.move_to(a.0, a.1);
    h.event(kalka_ui::Event::Down(kalka_ui::Button::Left));
    h.move_to(b.0, b.1);
    h.move_to(b.0, b.1 + 10.0);
    shot(&mut h, "layer-under");
    h.move_to(b.0, b.1);
    shot(&mut h, "layer-in");
    for l in ["fr", "de", "ja", "zh", "ru"] {
        let mut h = fresh();
        h.app.own.prefs.set(|p| p.language = l.into());
        h.frame();
        h.click(26.0, 22.0);
        h.move_to(60.0, 145.0);
        h.wait(0.5);
        shot(&mut h, &format!("lang-{l}"));
        h.app.pop = Some(kalka_app::Pop::Keys);
        shot(&mut h, &format!("lang-keys-{l}"))
    }
    let mut h = fresh();
    h.app.add(texts());
    calm(&mut h);
    h.key(Key::Char('f'), Mods::CMD);
    shot(&mut h, "find");
    h.type_text("card");
    h.click(303.0, 109.0);
    h.click(331.0, 109.0);
    h.click_text("All pages");
    shot(&mut h, "find-typed");
    let e = &h.app.now().edit;
    let all: Vec<_> = e.doc.layers(e.doc.layers(e.body()).next().unwrap()).collect();
    h.app.now_mut().edit.pick(all);
    h.send(kalka_app::Msg::Do(kalka_app::Command::Rename));
    h.frame();
    h.click_text("Number ↑");
    shot(&mut h, "rename");
    let mut h = fresh();
    h.app.add(cards());
    calm(&mut h);
    h.key(Key::Char('f'), Mods::CMD);
    shot(&mut h, "find");
    h.type_text("card");
    h.click(303.0, 109.0);
    h.click(331.0, 109.0);
    h.click_text("All pages");
    shot(&mut h, "find-typed");
    let e = &h.app.now().edit;
    let all: Vec<_> = e.doc.layers(e.doc.layers(e.body()).next().unwrap()).collect();
    h.app.now_mut().edit.pick(all);
    h.send(kalka_app::Msg::Do(kalka_app::Command::Rename));
    h.frame();
    h.click_text("Number ↑");
    shot(&mut h, "rename");
    let mut h = fresh();
    h.key(Key::Char('k'), Mods::CMD);
    shot(&mut h, "palette");
    h.type_text("zoom");
    shot(&mut h, "palette-typed");
    let mut h = fresh();
    h.key(Key::Char('r'), Mods::NONE);
    h.key(Key::Char('/'), Mods::CMD);
    shot(&mut h, "keys");
    h.key(Key::Char('z'), Mods::CMD);
    shot(&mut h, "keys-pressed")
}

#[test]
fn saving_writes_the_document_unless_another_app_changed_it() {
    let at = std::env::temp_dir().join(format!("kalka-app-{}.kalka", std::process::id()));
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    let copy = kalka_files::Copier::default().copy(&d);
    kalka_files::Folder::default().save_as(&copy, &Default::default(), &at).unwrap();
    let (d, f) = kalka_files::open(&at).unwrap();
    let Some(mut h) = open(Tab::new(d, Some(f))) else { return };
    calm(&mut h);
    let width = |h: &mut Harness<Kalka>, w: &str| {
        let e = &mut h.app.now_mut().edit;
        let id = e.doc.layers(e.body()).next().unwrap();
        e.doc.set_style(id, "width", w)
    };
    let there = || {
        let (d, _) = kalka_files::open(&at).unwrap();
        let id = d.layers(d.pages()[0].body).next().unwrap();
        d.style(id, "width").to_string()
    };
    width(&mut h, "300px");
    h.key(Key::Char('s'), Mods::CMD);
    h.until(|_| there() == "300px");
    h.until(|k| !k.is_saving());
    assert!(h.app.now().edit.doc.is_saved());
    std::fs::File::options().append(true).open(&at).unwrap().set_modified(std::time::SystemTime::UNIX_EPOCH).unwrap();
    width(&mut h, "200px");
    h.key(Key::Char('s'), Mods::CMD);
    h.until(|k| !k.is_saving());
    h.frame();
    assert!(!h.app.now().edit.doc.is_saved() && h.sees("Reload from disk"));
    assert_eq!(there(), "300px");
    // Told, the person saves again: theirs is the one that stays.
    h.key(Key::Char('s'), Mods::CMD);
    h.until(|k| !k.is_saving());
    assert_eq!(there(), "200px");
    std::fs::remove_file(&at).unwrap()
}

/// The smallest window there is, screen by screen: what is in it stays in it.
/// `KALKA_SHOTS=folder` keeps the pictures.
#[test]
fn the_smallest_window_holds_everything() {
    let to = std::env::var("KALKA_SHOTS").ok();
    let fresh = |tab: Tab| {
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(tab);
        let mut h = Harness::new(k, 900.0, 560.0);
        h.open_gpu().then(|| {
            calm(&mut h);
            h
        })
    };
    let look = |h: &mut Harness<Kalka>, name: &str, held: &[&str]| {
        calm(h);
        if let Some(to) = &to {
            h.shot(&format!("{to}/small-{name}.png"))
        }
        for w in held {
            let r = h.find(w).unwrap_or_else(|| panic!("{name}: {w}"));
            assert!(r.x >= 0.0 && r.y >= 0.0 && r.right() <= 900.0 && r.bottom() <= 560.0, "{name}: {w} is at {r:?}")
        }
    };
    let Some(mut h) = fresh(cards()) else { return };
    look(&mut h, "editor", &["Share", "Layers", "Design"]);
    let first = h.app.now().edit.doc.layers(h.app.now().edit.body()).next().unwrap();
    let card = h.app.now().edit.doc.children(first).next().unwrap();
    h.app.now_mut().edit.pick([card]);
    look(&mut h, "picked", &["Share", "Design", "Prototype"]);
    h.press(420.0, 250.0, kalka_ui::Button::Right);
    look(&mut h, "context", &["Arrange and mask"]);
    h.key(Key::Esc, Mods::NONE);
    for (name, c) in [("palette", Command::Palette), ("keys", Command::Keys), ("find", Command::Find), ("split", Command::SplitRight)] {
        h.send(kalka_app::Msg::Do(c));
        look(&mut h, name, &["Share"]);
        h.send(kalka_app::Msg::Pop(None))
    }
    let mut h = fresh(cards()).unwrap();
    h.click(26.0, 22.0);
    for m in ["File", "Edit", "View", "Object", "Text"] {
        point(&mut h, m);
        look(&mut h, &format!("menu-{m}"), &[m])
    }
    let mut h = fresh(cards()).unwrap();
    let all: Vec<_> = h.app.now().edit.doc.children(first).collect();
    h.app.now_mut().edit.pick(all);
    h.send(kalka_app::Msg::Do(Command::Rename));
    look(&mut h, "rename", &[]);
    let mut h = fresh(cards()).unwrap();
    h.send(kalka_app::Msg::Do(Command::Wide));
    look(&mut h, "isles", &["Share"]);
    // The tools are beside the island of the agents.
    let r = (h.tipped("New conversation").unwrap(), h.tipped("Move").unwrap());
    assert!(r.0.right() + 20.0 < r.1.x, "{r:?}");
    h.app.panel = Some(kalka_app::Panel::Layers);
    h.app.now_mut().edit.pick([card]);
    look(&mut h, "isles-full", &["Share", "Layers"]);
    let mut h = fresh(cards()).unwrap();
    h.send(kalka_app::Msg::Do(Command::Settings));
    look(&mut h, "settings", &["Account"]);
    for p in ["Preferences", "Agent", "Models", "MCP connections", "Activity"] {
        if h.sees(p) {
            h.click_text(p);
            look(&mut h, &format!("settings-{p}"), &[p])
        }
    }
    let mut h = fresh(cards()).unwrap();
    h.send(kalka_app::Msg::Do(Command::About));
    look(&mut h, "about", &[])
}

/// `KALKA_DOC=folder KALKA_SHOT=picture.png cargo test -p kalka-app --test app picture`
#[test]
fn picture() {
    let (Ok(doc), Ok(shot)) = (std::env::var("KALKA_DOC"), std::env::var("KALKA_SHOT")) else { return };
    let (d, f) = kalka_files::open(doc.as_ref()).unwrap();
    let mut h = open(Tab::new(d, Some(f))).unwrap();
    h.scale = 2.0;
    calm(&mut h);
    calm(&mut h);
    let first = h.app.now().edit.doc.layers(h.app.now().edit.body()).next().unwrap();
    h.app.now_mut().edit.pick([first]);
    let theme = if std::env::var("KALKA_LIGHT").is_ok() { Theme::Light } else { Theme::Dark };
    h.app.own.prefs.set(|p| p.theme = theme);
    calm(&mut h);
    let _ = Command::ZoomFit;
    h.shot(&shot)
}

/// An artboard with a card, a word and a layer that is hidden.
fn cards() -> Tab {
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    let board = d.layers(d.pages()[0].body).next().unwrap();
    d.read_nodes(
        r##"<div style="position:absolute;left:60px;top:60px;width:200px;height:120px;background:#2f5bea;border-radius:24px"></div>
        <div style="position:absolute;left:330px;top:240px;width:120px;height:160px;background:#ffcc00;overflow:hidden" data-kalka-props='{"layoutGrids":[{"pattern":"COLUMNS","count":3,"gutterSize":10,"offset":10,"alignment":"STRETCH","visible":true}],"guides":[{"id":"guide:1","axis":"y","position":40}]}'><i style="position:absolute;left:10px;top:20px;width:30px;height:30px;background:red"></i></div>
        <h1 style="position:absolute;left:60px;top:440px;width:300px;font-size:48px;color:#111">Hello</h1>
        <svg style="position:absolute;left:380px;top:60px;width:100px;height:100px" viewBox="0 0 24 24"><path d="M2 20L12 3L22 20Z" fill="#0a0"/></svg>
        <div hidden style="position:absolute;left:60px;top:240px;width:200px;height:90px;background:#000"></div>"##,
        board,
    );
    d.start_history();
    Tab::new(d, None)
}

#[test]
fn the_ways_to_show_a_design() {
    let Some(mut h) = open(cards()) else { return };
    h.scale = 2.0;
    calm(&mut h);
    let to = std::env::var("KALKA_SHOTS").ok();
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        calm(h);
        if let Some(to) = &to {
            h.shot(&format!("{to}/show-{name}.png"))
        }
    };
    let ways = [("outlines", Show::Outlines(Outline::All)), ("hidden", Show::HiddenLayers), ("bounds", Show::ObjectBounds), ("masks", Show::MaskOutlines), ("frames", Show::FrameOutlines)];
    for (name, w) in ways {
        w.flip(&mut h.app);
        assert!(w.is_on(&h.app));
        shot(&mut h, name)
    }
    let c = h.app.now().canvas.as_ref().unwrap();
    assert_eq!(c.unseen().map(|l| (l.rect.x, l.rect.y, l.rect.w, l.rect.h)).collect::<Vec<_>>(), [(60.0, 240.0, 200.0, 90.0)]);
    let first = h.app.now().edit.doc.layers(h.app.now().edit.doc.layers(h.app.now().edit.body()).next().unwrap()).next().unwrap();
    h.app.now_mut().edit.pick([first]);
    Show::Outlines(Outline::Selection).flip(&mut h.app);
    shot(&mut h, "picked");
    Show::Outlines(Outline::Selection).flip(&mut h.app);
    calm(&mut h);
    assert_eq!(h.app.now().canvas.as_ref().unwrap().unseen().count(), 0);
    // Alt measures from the selection to what is pointed at.
    let v = |h: &Harness<Kalka>, x: f32, y: f32| {
        let p = h.app.now().edit.camera.to_view(x, y);
        (p.0 + 357.0, p.1 + 45.0)
    };
    let p = v(&h, 440.0, 390.0);
    h.move_to(p.0, p.1);
    h.event(kalka_ui::Event::Mods(Mods::ALT));
    shot(&mut h, "distances");
    h.event(kalka_ui::Event::Mods(Mods::NONE));
    // A guide out of the left ruler.
    let p = v(&h, 300.0, 100.0);
    h.drag((362.0, 400.0), p);
    shot(&mut h, "guide");
    assert_eq!(h.app.now().edit.guides().count(), 2);
    h.key(Key::Backspace, Mods::NONE);
    assert_eq!(h.app.now().edit.guides().count(), 1);
    Show::Pixels(Preview::One).flip(&mut h.app);
    h.app.now_mut().edit.camera.zoom_at(300.0, 300.0, 12.0);
    shot(&mut h, "pixels")
}

/// A section, two screens in it, and an artboard beside.
#[test]
fn names_are_handles() {
    let mut d = kalka_files::blank();
    let body = d.pages()[0].body;
    d.read_nodes(
        r##"<section data-kalka-name="Checkout" style="position:absolute;left:0;top:0;width:700px;height:420px;background-color:#ffd9b3">
        <div data-kalka-name="Cart" style="position:absolute;left:60px;top:80px;width:240px;height:300px;background:#fff"><p style="margin:0">Hi</p></div>
        <div data-kalka-name="Pay" style="position:absolute;left:360px;top:80px;width:240px;height:300px;background:#fff"></div>
        <section data-kalka-name="Later" style="position:absolute;left:620px;top:20px;width:70px;height:120px;background-color:#123"></section></section>
        <div data-kalka-name="Alone" style="position:absolute;left:760px;top:0;width:200px;height:300px;background:#fff"><b>x</b></div>"##,
        body,
    );
    let alone = d.pages()[0].body;
    let alone = d.layers(alone).last().unwrap();
    d.set_place(alone, 760.0, 0.0);
    d.start_history();
    let Some(mut h) = open(Tab::new(d, None)) else { return };
    calm(&mut h);
    let of = |h: &Harness<Kalka>, n: &str| {
        let d = &h.app.now().edit.doc;
        d.walk(d.pages()[0].body).find(|i| d.layer_name(*i) == n && d.is_layer(*i)).unwrap()
    };
    let spot = |h: &Harness<Kalka>, id| {
        let t = h.app.now();
        let v = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, id).unwrap());
        let s = kalka_app::Spots::of(&h.app, (1440.0, 900.0)).stage;
        (s.x + v.x, s.y + v.y)
    };
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{to}/names.png"))
    }
    for (name, up) in [("Cart", 12.0), ("Alone", 12.0), ("Checkout", 18.0)] {
        let id = of(&h, name);
        let (x, y) = spot(&h, id);
        h.click(x + 8.0, y - up);
        assert_eq!(h.app.now().edit.one(), Some(id), "{name}");
    }
    let later = of(&h, "Later");
    let (x, y) = spot(&h, later);
    h.click(x + 12.0, y + 14.0);
    assert_eq!(h.app.now().edit.one(), Some(later));
    // Held by its name, a screen that holds layers moves.
    let id = of(&h, "Cart");
    let was = spot(&h, id);
    h.drag((was.0 + 8.0, was.1 - 12.0), (was.0 + 48.0, was.1 + 28.0));
    calm(&mut h);
    assert!(spot(&h, id).0 > was.0 + 20.0);
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{to}/names.png"))
    }
}

/// What is said comes over the canvas and goes. Only what came by itself is still behind the bell.
#[test]
fn what_is_said_comes_and_goes() {
    use kalka_app::bell::Tone;
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    h.light = std::env::var("KALKA_LIGHT").is_ok();
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        if let Ok(to) = std::env::var("KALKA_SEE") {
            h.scale = 2.0;
            h.frame();
            h.shot(&format!("{to}/{name}.png"));
            h.scale = 1.0;
            h.frame()
        }
    };
    h.app.notice = Some("Draw a frame first: the preview starts from one.".into());
    h.frame();
    h.wait(0.07);
    shot(&mut h, "said-comes");
    h.wait(0.4);
    assert!(h.sees("Draw a frame first: the preview starts from one."));
    shot(&mut h, "said-hint");
    h.click_text("Draw a frame first: the preview starts from one.");
    h.wait(0.4);
    assert!(h.app.notice.is_none() && !h.sees("Draw a frame first: the preview starts from one."));
    h.app.say_so(Tone::Done, "Copied: SVG".into());
    h.wait(0.01);
    h.wait(0.4);
    shot(&mut h, "said-done");
    kalka_app::bell::done(&mut h.app, "Layers filled with examples: 6".into());
    h.wait(0.01);
    h.wait(0.4);
    assert!(h.sees("Undo"));
    shot(&mut h, "said-undo");
    let long = "Fraunces could not be added. The folder of this design can only be read: choose another place for it, then try again.";
    h.app.say_so(Tone::Wrong, long.into());
    h.wait(0.01);
    h.wait(0.4);
    shot(&mut h, "said-wrong");
    h.app.notice = None;
    h.app.say_and_keep(Tone::Agent(0), "Pebble: The pricing page is ready, with its phone version.".into());
    h.wait(0.01);
    h.wait(0.4);
    shot(&mut h, "said-agent");
    h.app.pop = Some(kalka_app::Pop::Bell);
    h.app.notice = None;
    h.frame();
    h.wait(0.4);
    shot(&mut h, "said-bell");
    assert!(h.sees("Notifications") && h.sees("Pebble: The pricing page is ready, with its phone version.") && !h.sees("Copied: SVG") && !h.sees(long));
}

/// A picture to look at, where `KALKA_SHOTS` says.
fn bar_shot(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(dir) = std::env::var("KALKA_SHOTS") {
        std::fs::create_dir_all(&dir).unwrap();
        h.shot(&format!("{dir}/{name}.png"))
    }
}

#[test]
fn the_bar_of_the_app_carries_the_window() {
    use kalka_ui::Frame;
    let Some(mut h) = open(blank()) else { return };
    calm(&mut h);
    for (name, first, last) in [("mac", 72.0, 0.0), ("windows", 0.0, 138.0)] {
        h.host.set_frame_buttons(first, last);
        h.frame();
        let asks = |h: &mut Harness<Kalka>, x: f32, y: f32| {
            h.click(x, y);
            h.host.asked()
        };
        // The bar, beside its tabs and its buttons.
        assert_eq!(asks(&mut h, 800.0, 20.0), [Frame::Move], "{name}");
        assert_eq!(asks(&mut h, 800.0, 400.0), [], "the canvas is no bar");
        let home = h.tipped("Home").unwrap().center();
        assert!(home.0 > first + 14.0);
        h.double_click(800.0, 20.0);
        assert_eq!(h.host.asked(), [Frame::Move, Frame::Zoom]);
        bar_shot(&mut h, &format!("bar-{name}"));
        // The canvas over the whole window: the handle, the line along the top, the ground of an island.
        for (c, screen) in [(Command::Wide, "wide"), (Command::Bare, "bare")] {
            h.send(kalka_app::Msg::Do(c));
            h.wait(6.0);
            h.move_to(720.0, 10.0);
            for x in [720.0, 1000.0] {
                assert_eq!(asks(&mut h, x, 4.0), [Frame::Move], "{name}, {screen}, {x}");
            }
            assert_eq!(asks(&mut h, 1000.0, 40.0), [], "between the islands is the canvas");
            h.move_to(720.0, 10.0);
            h.wait(0.5);
            bar_shot(&mut h, &format!("{screen}-{name}"));
            if last > 0.0 {
                let close = h.tipped("Close").unwrap().center();
                assert!(close.0 > 1380.0);
                h.click(close.0, close.1);
                assert_eq!(h.host.asked(), [Frame::Close])
            }
        }
        h.send(kalka_app::Msg::Do(Command::Bare));
        h.send(kalka_app::Msg::Do(Command::Wide));
        // Every other screen has it too.
        h.click(home.0, home.1);
        h.wait(0.3);
        assert_eq!(asks(&mut h, 800.0, 20.0), [Frame::Move], "home");
        bar_shot(&mut h, &format!("home-{name}"));
        h.send(kalka_app::Msg::Do(Command::Settings));
        assert_eq!(asks(&mut h, 800.0, 20.0), [Frame::Move], "settings");
        bar_shot(&mut h, &format!("settings-{name}"));
        h.key(Key::Esc, Mods::NONE);
        let name = h.app.now().name().to_string();
        let tab = h.find_all(&name).into_iter().find(|r| r.y < 40.0).unwrap().center();
        assert_eq!(asks(&mut h, tab.0, tab.1), [], "a tab is no bar");
        // A Mac moves the window by its top unless it is told not to: over a tab it has to let go.
        assert!(h.host.takes_presses());
        h.move_to(800.0, 20.0);
        assert!(!h.host.takes_presses())
    }
}

/// What takes a place is put away by the line that opened it, and the wide canvas takes its message with it.
#[test]
fn a_line_that_opens_also_closes() {
    let mut h = open(blank()).unwrap();
    let run = |h: &mut Harness<Kalka>, c| {
        h.send(kalka_app::Msg::Do(c));
        h.wait(0.6)
    };
    let says = "brings back the full interface";
    run(&mut h, Command::Wide);
    assert!(h.app.notice.as_ref().is_some_and(|n| n.contains(says)));
    run(&mut h, Command::Wide);
    assert!(h.app.notice.is_none());
    run(&mut h, Command::Timeline);
    assert!(h.tipped("Close the timeline").is_some());
    run(&mut h, Command::Timeline);
    assert!(h.tipped("Close the timeline").is_none())
}

/// Over a wide canvas the panels hide what is under them: a design shown whole stands beside them, the first as the others.
#[test]
fn a_design_shown_whole_is_beside_the_panels() {
    let mut h = open(cards()).unwrap();
    let spots = |h: &Harness<Kalka>| kalka_app::Spots::of(&h.app, h.size);
    // Where all the screens are, in the window.
    let all = |h: &Harness<Kalka>| {
        let (e, s) = (&h.app.now().edit, spots(h));
        let boards = kalka_edit::Sight::boards(h.app.now().canvas.as_ref().unwrap());
        let r = boards.into_iter().map(|b| b.1).reduce(|a, b| a.around(&b)).unwrap();
        let x = |x: f32| s.stage.x + (x - e.camera.x) * e.camera.zoom;
        (x(r.x), x(r.right()))
    };
    h.send(kalka_app::Msg::Do(Command::Wide));
    let card = h.app.now().edit.doc.layers(h.app.now().edit.body()).next().unwrap();
    for (panel, picks) in [(None, false), (Some(kalka_app::Panel::Layers), false), (Some(kalka_app::Panel::Layers), true)] {
        h.app.panel = panel;
        h.app.now_mut().edit.pick(picks.then_some(card));
        h.wait(0.6);
        calm(&mut h);
        h.send(kalka_app::Msg::Do(Command::ZoomFit));
        h.wait(0.6);
        calm(&mut h);
        let (s, at) = (spots(&h), all(&h));
        assert!(s.left.is_some() == panel.is_some() && s.right.is_some() == picks);
        let free = s.free();
        assert!(at.0 >= free.x && at.1 <= free.right(), "{at:?} in {free:?}");
        // In the middle of what is left, not only inside.
        assert!((at.0 + at.1 - free.x - free.right()).abs() < 2.0, "{at:?} in {free:?}")
    }
}
