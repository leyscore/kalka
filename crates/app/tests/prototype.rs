// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The prototype, made by hand in the app.
use kalka_app::{Kalka, Tab};
use kalka_doc::Id;
use kalka_parts::variables::{VariableKind, Variables};
use kalka_proto::model::{Action, Reaction};
use kalka_proto::{Do, Move, On, Transition, device, frame, links, model, motion};
use kalka_ui::{Event, Harness, Key, Mods};
use std::sync::Arc;

fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
/// Three screens: a home with a link, a login and a small menu.
fn open() -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    for (name, at, size, inside) in [
        ("Home", (0.0, 0.0), (300.0, 420.0), r##"<a data-kalka-name="Button" style="position:absolute;left:40px;top:60px;width:120px;height:40px;background:#2f5bea;color:#fff">Login</a>"##),
        ("Login", (440.0, 0.0), (300.0, 420.0), r##"<div data-kalka-name="Logo" style="position:absolute;left:20px;top:20px;width:30px;height:30px;background:#ffcc00"></div>"##),
        ("Menu", (440.0, 480.0), (200.0, 120.0), ""),
    ]
    .into_iter()
    {
        let board = kalka_files::add_artboard(&mut d, 0, name, (at.0, at.1, size.0, size.1));
        d.read_nodes(inside, board);
    }
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return None;
    }
    calm(&mut h);
    h.click_text("Prototype");
    calm(&mut h);
    Some(h)
}
fn named(h: &Harness<Kalka>, name: &str) -> Id {
    let d = &h.app.now().edit.doc;
    let body = h.app.now().edit.body();
    let mut all = d.layers(body).collect::<Vec<_>>();
    all.extend(all.clone().into_iter().flat_map(|b| d.layers(b).collect::<Vec<_>>()));
    all.into_iter().find(|i| d.layer_name(*i) == name).unwrap_or_else(|| panic!("{name}"))
}
fn pick(h: &mut Harness<Kalka>, name: &str) -> Id {
    let id = named(h, name);
    h.app.now_mut().edit.pick([id]);
    calm(h);
    id
}
/// The canvas starts after the rail and the layers, under the bar.
const STAGE: (f32, f32) = (356.0, 45.0);
/// The middle of a layer, in the window.
fn middle(h: &Harness<Kalka>, id: Id) -> (f32, f32, f32) {
    let t = h.app.now();
    let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, id).unwrap());
    let (x, y) = STAGE;
    (x + r.x + r.w / 2.0, y + r.y + r.h / 2.0, x + r.right())
}
fn undo(h: &mut Harness<Kalka>) {
    h.key(Key::Char('z'), Mods::CMD);
    calm(h)
}

#[test]
fn a_link_is_made_in_the_panel_then_changed() {
    let Some(mut h) = open() else { return };
    let id = pick(&mut h, "Button");
    let read = |h: &Harness<Kalka>| model::read(&h.app.now().edit.doc, id);
    assert!(h.sees("Interactions") && !h.sees("Flow starting point"));
    // The button is at the end of its section's head.
    let head = h.find("Interactions").unwrap();
    h.click(1440.0 - 14.0 - 7.0 - 1.0, head.center().1);
    h.frame();
    assert_eq!(read(&h).len(), 1);
    assert!(read(&h)[0].trigger.on == Some(On::Click) && h.sees("Navigate to"));
    h.click_text("On click");
    h.frame();
    h.click_text("While pressing");
    h.frame();
    assert_eq!(read(&h)[0].trigger.on, Some(On::Press));
    h.click_text("Instant");
    h.frame();
    h.click_text("Dissolve");
    h.frame();
    h.click_text("300");
    h.type_text("450");
    h.key(Key::Enter, Mods::NONE);
    assert!((read(&h)[0].actions[0].transition.unwrap().seconds - 0.45).abs() < 1e-4);
    // The next link moves the same way.
    let (other, to) = (named(&h, "Login"), named(&h, "Button"));
    h.app.now_mut().edit.pick([other]);
    calm(&mut h);
    let (from, end) = (middle(&h, other), middle(&h, to));
    h.drag((from.2 + 12.0, from.1), (end.0, end.1));
    calm(&mut h);
    let next = model::read(&h.app.now().edit.doc, other);
    assert_eq!(next[0].actions[0].transition, read(&h)[0].actions[0].transition);
    undo(&mut h);
    undo(&mut h);
    undo(&mut h);
    undo(&mut h);
    undo(&mut h);
    assert!(read(&h).is_empty())
}

#[test]
fn a_link_is_pulled_from_a_layer_to_a_screen() {
    let Some(mut h) = open() else { return };
    let (id, to) = (pick(&mut h, "Button"), named(&h, "Login"));
    let (_, y, right) = middle(&h, id);
    let end = middle(&h, to);
    h.drag((right + 12.0, y), (end.0, end.1));
    calm(&mut h);
    let d = &h.app.now().edit.doc;
    let all = links::links(d, h.app.now().edit.body());
    assert_eq!(all.iter().map(|l| (l.from, l.to, l.kind)).collect::<Vec<_>>(), [(id, to, Do::Navigate)]);
    // Let go over nothing, there is no second one, and the layer has not moved.
    let left = d.style(id, "left").to_string();
    h.drag((right + 12.0, y), (right + 30.0, y + 250.0));
    let d = &h.app.now().edit.doc;
    assert_eq!((links::links(d, h.app.now().edit.body()).len(), d.style(id, "left")), (1, &*left));
    undo(&mut h);
    assert!(model::read(&h.app.now().edit.doc, id).is_empty())
}

#[test]
fn screens_are_linked_by_their_words_and_shown_on_the_map() {
    let Some(mut h) = open() else { return };
    h.app.now_mut().edit.unpick();
    h.frame();
    h.click_text("Link screens");
    calm(&mut h);
    let (d, page) = (&h.app.now().edit.doc, h.app.now().edit.page);
    // The button to Login, the logo back home.
    assert_eq!(links::links(d, h.app.now().edit.body()).len(), 2);
    assert_eq!(links::flows(d, page).len(), 1);
    h.click_text("Flow map");
    calm(&mut h);
    assert!(h.sees("1 click") && h.sees("Nothing leads here"));
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    assert!(!h.sees("1 click"))
}

#[test]
fn an_animation_is_picked_and_removed() {
    let Some(mut h) = open() else { return };
    let id = pick(&mut h, "Button");
    h.click_text("Slide");
    h.frame();
    let read = |h: &Harness<Kalka>| motion::read(&h.app.now().edit.doc, id);
    assert!(read(&h).is_some_and(|m| m.preset == motion::Preset::Slide) && h.sees("Direction"));
    h.click_text("Slide");
    h.frame();
    assert!(read(&h).is_none() && !h.sees("Direction"))
}

/// Waits for the prototype to be on a screen, at rest.
fn reaches(h: &mut Harness<Kalka>, name: &str) {
    let to = named(h, name);
    h.until(|k| k.playing().is_some_and(|s| s.player.screen() == to && s.is_still()));
    h.frame()
}
/// The colour at a point of the window.
fn color(h: &mut Harness<Kalka>, x: f32, y: f32) -> [u8; 3] {
    let (w, _, p) = h.pixels().unwrap();
    let at = (y as usize * w as usize + x as usize) * 4;
    [p[at], p[at + 1], p[at + 2]]
}

#[test]
fn a_prototype_plays_from_screen_to_screen() {
    let Some(mut h) = open() else { return };
    h.app.now_mut().edit.unpick();
    h.frame();
    assert!(h.sees("Export as HTML"));
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{to}/prototype-page.png"))
    }
    h.click_text("Link screens");
    h.frame();
    let was = h.app.now().edit.doc.write_page(0);
    h.key(Key::Enter, Mods { cmd: true, alt: true, ..Mods::NONE });
    reaches(&mut h, "Home");
    assert!(h.sees("Previewing") && !h.sees("Interactions"));
    // Home is 300 by 420, in the middle of what is between the tabs and the bar.
    let (x, y) = ((1440.0 - 300.0) / 2.0, 44.0 + 32.0 + (856.0 - 120.0 - 420.0) / 2.0);
    assert_eq!(color(&mut h, x + 50.0, y + 65.0), [0x2f, 0x5b, 0xea]);
    // A click beside the link shows where it is, and goes nowhere.
    h.click(x + 250.0, y + 300.0);
    h.frame();
    reaches(&mut h, "Home");
    h.click(x + 100.0, y + 80.0);
    reaches(&mut h, "Login");
    assert_eq!(color(&mut h, x + 35.0, y + 35.0), [0xff, 0xcc, 0x00]);
    h.click_text("Reset");
    reaches(&mut h, "Home");
    // Its keys do nothing to the document, and Esc comes back to it.
    h.key(Key::Delete, Mods::NONE);
    h.key(Key::Char('a'), Mods::CMD);
    h.key(Key::Esc, Mods::NONE);
    calm(&mut h);
    assert!(h.app.playing().is_none() && h.sees("Interactions") | h.sees("Flow map"));
    assert_eq!(h.app.now().edit.doc.write_page(0), was)
}

/// What a click on the button does, set without the panel, then played.
fn play_with(h: &mut Harness<Kalka>, kind: Do, to: &str, transition: Transition) {
    let (from, to) = (named(h, "Button"), named(h, to));
    let d = &mut h.app.now_mut().edit.doc;
    let to = links::id_of(d, to);
    let mut a = Action::to(kind, &to);
    a.transition = Some(transition);
    model::write(d, from, &[Reaction::new(On::Click, vec![a])]);
    h.key(Key::Enter, Mods { cmd: true, alt: true, ..Mods::NONE });
    reaches(h, "Home");
}

#[test]
fn a_screen_pushes_the_other_one_out() {
    let Some(mut h) = open() else { return };
    play_with(&mut h, Do::Navigate, "Login", Transition { kind: Move::Push, ..Transition::default() });
    let (x, y) = (570.0, 238.0);
    h.click(x + 100.0, y + 80.0);
    // The yellow logo of the new screen comes from the right, and the screen has nothing out of itself.
    let mut on_its_way = false;
    let to = named(&h, "Login");
    for _ in 0..400 {
        h.wait(0.016);
        std::thread::sleep(std::time::Duration::from_millis(2));
        on_its_way |= (150..290).step_by(20).any(|i| color(&mut h, x + i as f32, y + 35.0) == [0xff, 0xcc, 0x00]);
        assert_ne!(color(&mut h, x + 310.0, y + 35.0), [0xff, 0xcc, 0x00]);
        if h.app.playing().is_some_and(|s| s.player.screen() == to && s.is_still()) {
            break;
        }
    }
    assert!(on_its_way);
    assert_eq!(color(&mut h, x + 35.0, y + 35.0), [0xff, 0xcc, 0x00])
}

#[test]
fn an_overlay_opens_on_a_device_and_closes_outside() {
    let Some(mut h) = open() else { return };
    let menu = named(&h, "Menu");
    {
        let page = h.app.now().edit.page;
        let d = &mut h.app.now_mut().edit.doc;
        frame::set_veil(d, menu, true);
        frame::set_closes_outside(d, menu, true);
        frame::set_place(d, menu, frame::Place::Bottom);
        device::write(d, page, Some(&device::PRESETS[0].into()));
    }
    play_with(&mut h, Do::Overlay, "Menu", Transition::default());
    let s = h.app.playing().unwrap().stage();
    assert!(s.zoom > 0.5 && s.slack == 0.0);
    let at = |x: f32, y: f32| (s.x + x * s.zoom, 44.0 + s.y + y * s.zoom);
    // The screen is smaller than the phone, and stands in its middle.
    let on = |x: f32, y: f32| at((s.w - 300.0) / 2.0 + x, (s.h - 420.0) / 2.0 + y);
    let before = color(&mut h, on(20.0, 20.0).0, on(20.0, 20.0).1);
    let (x, y) = on(100.0, 80.0);
    h.click(x, y);
    h.until(|k| k.playing().is_some_and(|s| s.player.overs().len() == 1 && s.is_still()));
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.scale = 2.0;
        h.wait(0.1);
        h.until(|k| k.playing().is_some_and(|s| s.is_still()));
        h.shot(&format!("{to}/prototype-overlay.png"));
        h.scale = 1.0
    }
    let (low, veiled) = (at(s.w / 2.0, s.h - 80.0), color(&mut h, on(20.0, 20.0).0, on(20.0, 20.0).1));
    assert_eq!(color(&mut h, low.0, low.1), [255, 255, 255]);
    assert!(veiled[0] < before[0], "{veiled:?} {before:?}");
    let (x, y) = at(20.0, 200.0);
    h.click(x, y);
    h.until(|k| k.playing().is_some_and(|s| s.player.overs().is_empty() && s.is_still()))
}

/// `KALKA_SHOTS=folder cargo test -p kalka-app --test prototype pictures`
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    let mut h = open().unwrap();
    h.scale = 2.0;
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        calm(h);
        h.shot(&format!("{to}/prototype-{name}.png"))
    };
    h.app.now_mut().edit.unpick();
    h.frame();
    shot(&mut h, "page");
    h.click_text("Link screens");
    shot(&mut h, "linked");
    pick(&mut h, "Button");
    h.click_text("Instant");
    h.frame();
    h.click_text("Slide");
    h.frame();
    h.click_text("Ease out");
    h.frame();
    h.click_text("Custom bezier");
    shot(&mut h, "layer");
    h.click_text("Turn in");
    shot(&mut h, "motion");
    pick(&mut h, "Home");
    shot(&mut h, "screen");
    h.app.now_mut().edit.unpick();
    h.frame();
    h.click_text("Flow map");
    shot(&mut h, "map");
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Enter, Mods { cmd: true, alt: true, ..Mods::NONE });
    reaches(&mut h, "Home");
    h.click(900.0, 700.0);
    h.wait(0.1);
    h.shot(&format!("{to}/prototype-play.png"));
    h.click(1440.0 / 2.0 - 50.0, 238.0 + 80.0);
    reaches(&mut h, "Login");
    h.shot(&format!("{to}/prototype-play-login.png"))
}

#[test]
fn a_live_background_moves_in_the_preview() {
    let Some(mut h) = open() else { return };
    let id = pick(&mut h, "Home");
    let mut shade = kalka_shade::presets().find(|p| p.name() == "swirl").unwrap().shade();
    shade.speed = 2.0;
    let d = &mut h.app.now_mut().edit.doc;
    d.begin("Shader");
    kalka_shade::Shade::give(Some(&shade), d, id);
    d.commit();
    calm(&mut h);
    h.send(kalka_app::Msg::Do(kalka_app::Command::Play));
    for _ in 0..40 {
        h.wait(0.05);
        std::thread::sleep(std::time::Duration::from_millis(10));
        h.frame()
    }
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{to}/preview shader.png"))
    }
    let first = h.pixels().unwrap().2;
    h.wait(0.5);
    h.frame();
    assert!(first != h.pixels().unwrap().2, "it goes on by itself")
}

#[test]
fn a_condition_and_a_variable_are_typed_in_the_panel() {
    let Some(mut h) = open() else { return };
    let d = &mut h.app.now_mut().edit.doc;
    let mut v = Variables::of(d);
    let c = v.add_collection(d, "Shop");
    let night = v.add_mode(d, c, "Night", 0);
    let count = v.add(d, c, "count", VariableKind::Number, "0");
    let open = v.add(d, c, "Is open", VariableKind::Flag, "true");
    v.save(d, "Test");
    let night = v.collections[c].modes[night].id.clone();
    let id = pick(&mut h, "Button");
    model::write(&mut h.app.now_mut().edit.doc, id, &[Reaction::to("")]);
    calm(&mut h);
    let read = |h: &Harness<Kalka>| model::read(&h.app.now().edit.doc, id).remove(0).actions;
    let pick = |h: &mut Harness<Kalka>, from: &str, to: &str| {
        h.click_text(from);
        h.frame();
        h.click_text(to);
        h.frame()
    };
    let put = |h: &mut Harness<Kalka>, field: &str, words: &str| {
        h.click_text(field);
        h.frame();
        h.type_text(words);
        h.frame()
    };
    pick(&mut h, "Navigate to", "Conditional");
    // It starts from the variable that is true or false.
    assert!(h.sees("{Is open} == true"));
    put(&mut h, "{Is open} == true", "(");
    assert!(h.sees("Something is missing, or is not understood."));
    h.type_text("total >= 3");
    h.frame();
    assert!(h.sees("No variable is called total."));
    h.key(Key::Enter, Mods::NONE);
    h.frame();
    // What makes no sense stays there to be put right, and is not kept.
    assert!(h.sees("(total >= 3") && read(&h)[0].blocks[0].condition.as_ref().unwrap()["operator"] == "EQUALS");
    put(&mut h, "(total >= 3", "count>=3");
    h.key(Key::Enter, Mods::NONE);
    h.frame();
    assert!(h.sees("count >= 3") && !h.sees("No variable is called total."));
    let block = &read(&h)[0].blocks[0];
    assert_eq!(block.condition.as_ref().unwrap()["operands"][0]["variableId"], *count);
    // In it, a variable is set, then the mode. Its button is right under the condition.
    let at = h.find("count >= 3").unwrap();
    h.click(at.x + 30.0, at.center().1 + 33.0);
    h.frame();
    pick(&mut h, "Navigate to", "Set variable");
    pick(&mut h, "None", "count");
    put(&mut h, "Value, such as count + 1", "count + 1");
    h.key(Key::Enter, Mods::NONE);
    h.frame();
    h.click_text("Add else if");
    h.frame();
    h.click_text("Add else");
    h.frame();
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{to}/prototype-condition.png"))
    }
    let a = &read(&h)[0];
    assert_eq!(a.blocks.iter().map(|b| b.condition.is_some()).collect::<Vec<_>>(), [true, true, false]);
    let set = &a.blocks[0].actions[0];
    assert!(set.is(Do::SetVariable) && set.to == count && set.value.as_ref().unwrap()["operator"] == "ADDITION");
    assert_eq!(a.blocks[1].condition.as_ref().unwrap()["operands"][0]["variableId"], *open);
    pick(&mut h, "Set variable", "Set variable mode");
    let set = read(&h)[0].blocks[0].actions[0].clone();
    assert!(set.is(Do::SetMode) && set.mode == night && h.sees("Shop") && h.sees("Night"));
    pick(&mut h, "Set variable mode", "Video");
    pick(&mut h, "Play or pause", "Jump to a time");
    assert_eq!(read(&h)[0].blocks[0].actions[0].media, "SKIP_TO");
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{to}/prototype-video.png"))
    }
}

#[test]
fn comments_are_left_and_read_while_it_plays() {
    let Some(mut h) = open() else { return };
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        if let Ok(to) = std::env::var("KALKA_SHOTS") {
            h.frame();
            h.shot(&format!("{to}/{name}.png"))
        }
    };
    let logo = named(&h, "Logo");
    play_with(&mut h, Do::Navigate, "Login", Transition::default());
    let (x, y) = (570.0, 234.0);
    h.click(x + 100.0, y + 80.0);
    reaches(&mut h, "Login");

    // The press leaves a comment on the logo: it does nothing to the prototype.
    h.key(Key::Char('c'), Mods::NONE);
    h.frame();
    shot(&mut h, "play-comment-place");
    h.click(x + 30.0, y + 40.0);
    h.frame();
    assert!(h.sees("Post"));
    h.type_text("Rounder?");
    shot(&mut h, "play-comment-typed");
    h.key(Key::Enter, Mods::NONE);
    h.frame();
    let d = &mut h.app.now_mut().edit.doc;
    let on = d.lasting_id(logo);
    let all = kalka_notes::threads(d);
    assert_eq!((all.len(), &*all[0].at.layer, all[0].at.x, all[0].at.y), (1, &*on, 10.0, 20.0));
    // Written, the screen is still the same one.
    reaches(&mut h, "Login");
    assert!(h.sees("Rounder?"));
    shot(&mut h, "play-comment");
    // The accent of the drop, on its point.
    let drop = |h: &mut Harness<Kalka>| color(h, x + 30.0 + 5.0, y + 40.0 - 6.0);
    let accent = drop(&mut h);
    assert_ne!(accent, [0xff, 0xcc, 0x00]);

    // Esc leaves the card, then the comments, and only then the preview.
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    assert!(!h.sees("Rounder?") && h.app.playing().is_some());
    // On another screen there is no pin; it is back with its own.
    h.click_text("Reset");
    reaches(&mut h, "Home");
    assert_eq!(drop(&mut h), [0xff; 3]);
    h.click(x + 100.0, y + 80.0);
    reaches(&mut h, "Login");
    h.click(x + 35.0, y + 34.0);
    h.frame();
    assert!(h.sees("Rounder?"));

    // Share is there too.
    h.click_text("Share");
    h.frame();
    shot(&mut h, "play-share");
    assert!(h.sees("Share this file"));
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    assert!(h.app.playing().is_some())
}

#[test]
fn a_pin_scrolls_with_what_it_is_on() {
    let Some(mut h) = open() else { return };
    let home = named(&h, "Home");
    let d = &mut h.app.now_mut().edit.doc;
    d.begin("Tall");
    d.set_style(home, "height", "3000px");
    d.commit();
    calm(&mut h);
    let (x, y) = (570.0, 300.0);
    h.key(Key::Enter, Mods { cmd: true, alt: true, ..Mods::NONE });
    reaches(&mut h, "Home");
    h.key(Key::Char('c'), Mods::NONE);
    h.click(x + 200.0, y);
    h.type_text("Here");
    h.key(Key::Enter, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    let drop = |h: &mut Harness<Kalka>, up: f32| color(h, x + 205.0, y - 6.0 - up);
    let accent = drop(&mut h, 0.0);
    assert_ne!(accent, [0xff; 3]);
    h.move_to(x + 100.0, y + 100.0);
    h.event(Event::Wheel { dx: 0.0, dy: -100.0, smooth: true });
    h.wait(0.5);
    h.frame();
    assert_eq!((drop(&mut h, 0.0), drop(&mut h, 100.0)), ([0xff; 3], accent));
    h.click(x + 205.0, y - 106.0);
    h.frame();
    assert!(h.sees("Here"))
}

/// What the preview shows of `Home`, whose button has this style more, once it does not change any more.
fn played(more: &str) -> Option<(usize, Vec<u8>)> {
    let mut h = open()?;
    let id = named(&h, "Button");
    let d = &mut h.app.now_mut().edit.doc;
    d.begin("Style");
    for (name, v) in more.split(';').filter_map(|s| s.split_once(':')) {
        d.set_style(id, name, v)
    }
    d.commit();
    calm(&mut h);
    h.send(kalka_app::Msg::Do(kalka_app::Command::Play));
    reaches(&mut h, "Home");
    for _ in 0..20 {
        h.wait(0.05);
        std::thread::sleep(std::time::Duration::from_millis(10));
        h.frame()
    }
    let (w, _, p) = h.pixels()?;
    Some((w as usize, p))
}
#[test]
fn keys_leave_a_layer_where_a_browser_does() {
    let key = |what: &str, v: &str| format!("kalka-key-{what}-t0v{v}el 1ms linear 0ms both");
    let both = [
        ("position", "20w35", "translate:20px 35px"),
        ("scale", "1p5", "scale:1.5"),
        ("rotation", "n30", "rotate:-30deg"),
        ("opacity", "0p4", "opacity:0.4"),
        ("blur", "4", "filter:blur(4px)"),
    ];
    let Some((_, none)) = played("") else { return };
    for (what, v, css) in both {
        let Some((w, a)) = played(&format!("animation:{}", key(what, v))) else { return };
        let (_, b) = played(css).unwrap();
        // The screen alone: what is around it says nothing.
        let screen = (200..620).flat_map(|y| (560..880).map(move |x| (y * w + x) * 4));
        let off = screen.clone().filter(|i| (0..3).any(|c| a[i + c].abs_diff(b[i + c]) > 40)).count();
        let moved = screen.filter(|i| (0..3).any(|c| a[i + c].abs_diff(none[i + c]) > 40)).count();
        // A layer that moves is a picture that is turned: its letters are a little softer. One degree more is over 400 pixels.
        assert!(moved > 300 && off < 25, "{what}: {off} pixels differ, {moved} moved")
    }
}

/// The states and the transition an agent writes in CSS are interactions like the others.
#[test]
fn what_css_does_under_the_pointer_is_an_interaction() {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 300.0, 420.0));
    d.read_nodes(r##"<style>.go { background: #2f5bea; transition: all .25s ease-out } .go:hover { background: #ff5a4f; transform: scale(1.1) } .go:active { opacity: .7 }</style><a class="go" data-kalka-name="Button" style="position:absolute;left:40px;top:60px;width:120px;height:40px;color:#fff">Login</a>"##, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return;
    }
    calm(&mut h);
    h.click_text("Prototype");
    let id = pick(&mut h, "Button");
    let (x, y, _) = middle(&h, id);
    let said = |h: &Harness<Kalka>| h.app.now().edit.doc.write_page(0);
    let see = |h: &mut Harness<Kalka>, name: &str| {
        if let Ok(to) = std::env::var("KALKA_SEE") {
            h.scale = 2.0;
            calm(h);
            h.shot(&format!("{to}/use-{name}.png"));
            h.scale = 1.0;
            calm(h)
        }
    };
    see(&mut h, "closed");
    assert!(h.sees("Hover") && h.sees("Background, Move or scale") && h.sees("Pressed") && !h.sees("Slows down"));
    let was = said(&h);
    h.click_text("Background, Move or scale");
    calm(&mut h);
    // The canvas shows it, and nothing is written.
    assert_eq!(color(&mut h, x - 50.0, y + 10.0), [0xff, 0x5a, 0x4f]);
    assert_eq!(said(&h), was);
    see(&mut h, "open");
    h.click_text("Slows down");
    h.frame();
    h.click_text("Even");
    h.frame();
    h.click_text("250");
    h.type_text("400");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(h.app.now().edit.doc.style(id, "transition"), "all 400ms linear");
    h.click_text("scale(1.1)");
    h.type_text("scale(1.2)");
    h.key(Key::Enter, Mods::NONE);
    calm(&mut h);
    assert!(said(&h).contains("transform: scale(1.2) !important"), "{}", said(&h));
    // An interaction that is added opens, and the look closes: the canvas is at rest again.
    let head = h.find("Interactions").unwrap();
    h.click(1440.0 - 14.0 - 7.0 - 1.0, head.center().1);
    calm(&mut h);
    see(&mut h, "both");
    assert!(h.sees("Navigate to") && !h.sees("scale(1.2)"));
    assert_eq!(color(&mut h, x - 50.0, y + 10.0), [0x2f, 0x5b, 0xea]);
}

/// Another layer is animated, dressed or waits, from the panel alone.
#[test]
fn what_an_interaction_does_to_layers_is_made_in_the_panel() {
    let Some(mut h) = open() else { return };
    h.app.now_mut().edit.doc.begin("Name");
    let board = named(&h, "Home");
    h.app.now_mut().edit.doc.read_nodes(r##"<div data-kalka-name="Card" style="position:absolute;left:40px;top:160px;width:120px;height:80px;background:#ffcc00"></div>"##, board);
    h.app.now_mut().edit.doc.commit();
    let id = pick(&mut h, "Button");
    let card = named(&h, "Card");
    let read = |h: &Harness<Kalka>| model::read(&h.app.now().edit.doc, id);
    let see = |h: &mut Harness<Kalka>, name: &str| {
        if let Ok(to) = std::env::var("KALKA_SEE") {
            h.scale = 2.0;
            calm(h);
            h.shot(&format!("{to}/act-{name}.png"));
            h.scale = 1.0;
            calm(h)
        }
    };
    let choose = |h: &mut Harness<Kalka>, from: &str, to: &str| {
        h.click_text(from);
        h.frame();
        h.click_text(to);
        h.frame()
    };
    let head = h.find("Interactions").unwrap();
    h.click(1440.0 - 14.0 - 7.0 - 1.0, head.center().1);
    h.frame();
    h.click_text("On click");
    calm(&mut h);
    see(&mut h, "triggers");
    assert!(h.sees("Mouse and touch") && h.sees("Enters the view") && h.sees("Variable changes"));
    h.click_text("On double click");
    h.frame();
    assert_eq!(read(&h)[0].trigger.on, Some(On::Double));
    h.click_text("Navigate to");
    calm(&mut h);
    see(&mut h, "actions");
    h.click_text("Change style");
    calm(&mut h);
    choose(&mut h, "This layer", "Card");
    choose(&mut h, "Add a property", "Background");
    calm(&mut h);
    let a = read(&h)[0].actions[0].clone();
    assert!(a.is(Do::Style) && h.app.now().edit.doc.by_kalka_id(&a.to) == Some(card));
    assert_eq!(a.look, [("background-color".to_string(), "#ffcc00".to_string())]);
    see(&mut h, "style");
    // Its colour is typed; the design itself stays as it is.
    h.click_text("#ffcc00");
    h.type_text("#00aa55");
    h.key(Key::Enter, Mods::NONE);
    calm(&mut h);
    assert_eq!(read(&h)[0].actions[0].look[0].1.to_lowercase(), "#00aa55");
    assert!(h.app.now().edit.doc.style(card, "background").contains("ffcc00"));
    undo(&mut h);
    choose(&mut h, "Change style", "Animate");
    choose(&mut h, "This layer", "Card");
    see(&mut h, "animate");
    let (x, y) = h.tipped("Animate on a timeline").unwrap().center();
    h.click(x, y);
    calm(&mut h);
    assert!(h.app.now().edit.one() == Some(card) && h.sees("0.00 s"));
    see(&mut h, "line");
    // The longest words, on a small window.
    h.app.now_mut().edit.pick([id]);
    h.app.own.prefs.set(|p| p.language = "fr".into());
    h.size = (1100.0, 700.0);
    calm(&mut h);
    h.click_text("Au double clic");
    calm(&mut h);
    see(&mut h, "french");
    assert!(h.sees("Une variable change"))
}
