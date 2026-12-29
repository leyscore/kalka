// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Controls, variables and changes of variant in the preview, with a real pointer and real keys.
use kalka_app::{Kalka, Tab};
use kalka_doc::{Doc, Id, NONE, Name};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_parts::{build_control, combine, insert_instance};
use kalka_proto::model::write;
use kalka_proto::ease::{Ease, Kind};
use kalka_proto::{Action, Do, Move, On, Play, Reaction, Transition, Way};
use kalka_ui::{Harness, Key, Mods};
use serde_json::{Value, json};
use std::sync::Arc;

const TEXT: &str = "margin:0;font:400 14px/20px Inter;";

fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
/// The variants of a component, side by side: what each is called, its style, what is in it.
fn set(id: &str, name: &str, variants: &[(&str, String, String)]) -> String {
    let one = |(n, (v, css, inner)): (usize, &(&str, String, String))| format!(r#"<div data-kalka-id="{id}{n}" data-kalka-name="{v}" data-kalka-type="component" style="position:absolute;left:{}px;top:10px;{css}">{inner}</div>"#, n * 340);
    format!(r#"<div data-kalka-id="{id}" data-kalka-name="{name}" style="position:absolute;width:1040px;height:80px">{}</div>"#, variants.iter().enumerate().map(one).collect::<String>())
}
fn behaves(d: &mut Doc, id: &str, spec: Value, parts: &[(&str, &str)]) {
    let s = at(d, id);
    if d.layers(s).nth(1).is_some_and(|k| d.layer_name(k).contains('=')) {
        combine(d, s);
    }
    let parts: Vec<_> = parts.iter().map(|(r, l)| (*r, at(d, l))).collect();
    build_control(d, s, &spec, &parts).unwrap()
}

/// A screen of settings: a name, a switch, a slider, tabs, and a button that counts.
fn doc() -> Doc {
    let mut d = kalka_files::blank();
    let made = kalka_files::add_artboard(&mut d, 0, "Parts", (0.0, 0.0, 1100.0, 600.0));
    let screen = kalka_files::add_artboard(&mut d, 0, "Settings", (1300.0, 0.0, 400.0, 560.0));
    let field = |n: usize, ring: &str, color: &str| (["Filled=No, State=Default", "Filled=Yes, State=Default", "Filled=Yes, State=Focus"][n], format!("box-sizing:border-box;width:320px;height:44px;padding:12px 14px;overflow:hidden;border-radius:10px;background:#fff;border:1px solid {ring}"), format!(r#"<p data-kalka-id="words{n}" style="{TEXT}color:{color}">Your name</p>"#));
    let switch = |n: usize, back: &str, side: &str| (["State=Off", "State=On"][n], format!("display:flex;box-sizing:border-box;width:44px;height:26px;padding:3px;border-radius:13px;background:{back};justify-content:{side}"), r#"<div data-kalka-name="Thumb" style="width:20px;height:20px;border-radius:10px;background:#fff"></div>"#.to_string());
    let slider = (
        "Slider",
        "width:320px;height:20px;display:flex;align-items:center".to_string(),
        r#"<div data-kalka-id="track" data-kalka-name="Track" style="width:320px;height:6px;border-radius:3px;background:#e4e4ea"><div data-kalka-id="range" data-kalka-name="Range" style="height:6px;border-radius:3px;background:#5b5bd6"></div><div data-kalka-id="thumb" data-kalka-name="Thumb" style="top:-7px;width:20px;height:20px;border-radius:10px;background:#fff;box-shadow:0 1px 4px #0005"></div></div>"#.to_string(),
    );
    let tab = |n: usize, w: &str| format!(r#"<div data-kalka-name="Tab {n}" style="padding:6px 14px;border-radius:8px;background:#ececf2"><p style="{TEXT}">{w}</p></div>"#);
    let panel = |n: usize, w: &str| format!(r#"<div data-kalka-name="Panel {n}" style="padding:12px 0"><p style="{TEXT}color:#555">{w}</p></div>"#);
    let tabs = ("Tabs", "width:320px".to_string(), format!(r#"<div data-kalka-id="list" data-kalka-name="List" style="display:flex;gap:6px">{}{}</div><div data-kalka-id="panels" data-kalka-name="Panels">{}{}</div>"#, tab(1, "Account"), tab(2, "Billing"), panel(1, "Everything about you."), panel(2, "Your card ends in 42.")));
    let all = [
        set("field", "Field", &[field(0, "#d5d5dd", "#8a8a94"), field(1, "#d5d5dd", "#1b1b20"), field(2, "#5b5bd6", "#1b1b20")]),
        set("switch", "Switch", &[switch(0, "#c9c9d2", "flex-start"), switch(1, "#5b5bd6", "flex-end")]),
        set("slider", "Slider set", &[slider]),
        set("tabs", "Tabs set", &[tabs]),
    ];
    for (n, html) in all.iter().enumerate() {
        d.read_nodes(&html.replacen("position:absolute;width", &format!("position:absolute;top:{}px;width", 20 + n * 120), 1), made);
    }
    d.read_nodes(&format!(r#"<p style="{TEXT}position:absolute;left:40px;top:40px;font-size:24px;line-height:30px;font-weight:600">Settings</p><div data-kalka-id="add" data-kalka-name="Add" style="position:absolute;left:40px;top:440px;width:120px;height:44px;border-radius:10px;background:#1b1b20"></div><div data-kalka-id="grows" data-kalka-name="Grows" style="position:absolute;left:180px;top:440px;height:44px;border-radius:10px;background:#5b5bd6"></div>"#), screen);
    d.start_history();
    kalka_parts::watch(&mut d);
    behaves(&mut d, "field", json!({ "kind": "textField", "values": { "filled": "Filled" }, "states": "State" }), &[("value", "words0"), ("value", "words1"), ("value", "words2")]);
    behaves(&mut d, "switch", json!({ "kind": "switch", "values": { "value": "State" } }), &[]);
    behaves(&mut d, "slider0", json!({ "kind": "slider" }), &[("track", "track"), ("range", "range"), ("thumb", "thumb")]);
    behaves(&mut d, "tabs0", json!({ "kind": "tabs" }), &[("list", "list"), ("panels", "panels")]);
    for (n, c) in ["field0", "switch0", "slider0", "tabs0"].iter().enumerate() {
        let i = {
            let c = at(&d, c);
            insert_instance(&mut d, c, screen, NONE).unwrap()
        };
        d.begin("Test");
        d.set_styles(i, &[("position", "absolute"), ("left", "40px"), ("top", &format!("{}px", [100, 170, 230, 290][n]))]);
        d.commit();
    }
    let mut v = Variables::of(&d);
    let c = v.add_collection(&mut d, "Page");
    let wide = v.add(&mut d, c, "wide", VariableKind::Number, "20px");
    v.save(&mut d, "Test");
    let prop = v.get(&wide).unwrap().prop.clone();
    let mut a = Action::new(Do::SetVariable);
    (a.to, a.value) = (wide.clone(), Some(json!({ "type": "EXPRESSION", "operator": "ADDITION", "operands": [{ "type": "VARIABLE", "variableId": wide }, { "type": "VALUE", "value": 40 }] })));
    let (add, grows) = (at(&d, "add"), at(&d, "grows"));
    write(&mut d, add, &[Reaction::new(On::Click, vec![a])]);
    d.begin("Test");
    d.set_style(grows, "width", &format!("var({prop})"));
    d.commit();
    d.start_history();
    d
}
fn calm(h: &mut Harness<Kalka>) {
    // What was asked is begun.
    h.frame();
    h.until(|k| k.playing().is_none_or(|s| s.is_still()));
    h.wait(0.05)
}
fn play() -> Option<Harness<Kalka>> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(doc(), None));
    let mut h = Harness::new(k, 1200.0, 800.0);
    if !h.open_gpu() {
        return None;
    }
    h.wait(0.3);
    let d = &h.app.now().edit.doc;
    let screen = d.artboard_of(at(d, "add")).unwrap();
    h.app.now_mut().edit.pick([screen]);
    h.frame();
    h.key(Key::Enter, Mods { alt: true, ..Mods::CMD });
    calm(&mut h);
    Some(h)
}
/// A point of the screen, in the window.
fn on(h: &Harness<Kalka>, x: f32, y: f32) -> (f32, f32) {
    let s = h.app.playing().unwrap().stage();
    (s.x + x * s.zoom, s.y + y * s.zoom + 44.0)
}
fn shot(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{to}/playing-{name}.png"))
    }
}

fn click(h: &mut Harness<Kalka>, x: f32, y: f32) {
    let (x, y) = on(h, x, y);
    h.click(x, y);
    calm(h)
}
fn key(h: &mut Harness<Kalka>, k: Key, m: Mods) {
    h.key(k, m);
    calm(h)
}
/// Whether a point of the screen has the colour of what is on.
fn lit(h: &mut Harness<Kalka>, x: f32, y: f32) -> bool {
    let (x, y) = on(h, x, y);
    let (w, _, p) = h.pixels().unwrap();
    let at = (y as usize * w as usize + x as usize) * 4;
    // A film is only nearly the colour it was made of.
    p[at..at + 3].iter().zip([0x5b, 0x5b, 0xd6]).all(|(a, b)| a.abs_diff(b) < 6)
}
/// Where the caret of the field is, from its left.
fn caret(h: &Harness<Kalka>) -> f32 {
    let s = h.app.playing().unwrap();
    s.caret(&h.app.now().edit.doc).map_or(-1.0, |r| r.x - s.stage().x - 55.0)
}
/// The switch, the slider past its middle, the grown bar.
fn state(h: &mut Harness<Kalka>) -> [bool; 3] {
    [(46.0, 183.0), (230.0, 240.0), (250.0, 460.0)].map(|(x, y)| lit(h, x, y))
}

#[test]
fn a_screen_of_settings_is_used() {
    let Some(mut h) = play() else { return };
    let before = h.app.now().edit.doc.write_page(0);
    shot(&mut h, "1");
    assert_eq!(state(&mut h), [false; 3]);
    click(&mut h, 60.0, 183.0);
    assert_eq!(state(&mut h), [true, false, false]);
    click(&mut h, 100.0, 460.0);
    click(&mut h, 100.0, 460.0);
    assert_eq!(state(&mut h), [true, false, true]);
    // The slider is pulled by its thumb, well outside of its track.
    let (from, to) = (on(&h, 200.0, 240.0), on(&h, 280.0, 330.0));
    h.drag(from, to);
    calm(&mut h);
    assert_eq!(state(&mut h), [true; 3]);
    click(&mut h, 160.0, 305.0);
    shot(&mut h, "2");
    // Nothing of it is in the design, and it all starts again.
    assert!(h.app.now().edit.doc.write_page(0) == before && !h.app.now().edit.doc.can_undo());
    h.click_text("Reset");
    calm(&mut h);
    assert_eq!(state(&mut h), [false; 3]);
    // A change of the design puts the controls back too.
    click(&mut h, 60.0, 183.0);
    let d = &mut h.app.now_mut().edit.doc;
    let grows = at(d, "grows");
    d.begin("Test");
    d.set_style(grows, "width", "200px");
    d.commit();
    h.wait(0.5);
    calm(&mut h);
    assert_eq!(state(&mut h), [false, false, true])
}

#[test]
fn words_are_typed_in_a_field_of_the_preview() {
    let Some(mut h) = play() else { return };
    assert_eq!(caret(&h), -1.0);
    click(&mut h, 200.0, 122.0);
    assert!(caret(&h).abs() < 2.0, "before the hint");
    // Letters that are shortcuts of the app, and one no browser has a number for.
    h.type_text("Val\u{e9}rie");
    h.key(Key::Char('\u{e9}'), Mods::NONE);
    calm(&mut h);
    let end = caret(&h);
    assert!((35.0..60.0).contains(&end), "{end}");
    shot(&mut h, "typed");
    // A click puts the caret between two letters.
    click(&mut h, 55.0 + end / 2.0, 122.0);
    let middle = caret(&h);
    assert!(middle > 10.0 && middle < end - 10.0, "{middle}");
    key(&mut h, Key::Home, Mods { shift: true, ..Mods::NONE });
    key(&mut h, Key::Char('x'), Mods::CMD);
    assert!(caret(&h).abs() < 2.0);
    key(&mut h, Key::End, Mods::NONE);
    assert!((caret(&h) - (end - middle)).abs() < 2.0);
    key(&mut h, Key::Char('v'), Mods::CMD);
    assert!((caret(&h) - end).abs() < 2.0);
    // Two clicks choose a word, three the line.
    key(&mut h, Key::End, Mods::NONE);
    h.type_text(" Ma");
    calm(&mut h);
    let whole = caret(&h);
    let (x, y) = on(&h, 55.0 + end / 2.0, 122.0);
    h.double_click(x, y);
    calm(&mut h);
    assert!((caret(&h) - end).abs() < 2.0, "{} {end}", caret(&h));
    // All three at once: on a busy computer the third would come too late to go with the others.
    std::thread::sleep(std::time::Duration::from_millis(600));
    h.double_click(x, y);
    h.event(kalka_ui::Event::Down(kalka_ui::Button::Left));
    h.event(kalka_ui::Event::Up(kalka_ui::Button::Left));
    calm(&mut h);
    assert!((caret(&h) - whole).abs() < 2.0);
    // Letters being composed are there already, and the next ones take their place.
    for w in ["kk", "k", ""] {
        h.event(kalka_ui::Event::Compose(w.into()));
        calm(&mut h);
        if w == "kk" {
            shot(&mut h, "composing")
        }
    }
    assert!(caret(&h).abs() < 2.0);
    // Words longer than the field: the caret stays in it, and the first ones come back with it.
    h.type_text("A name that is a good deal longer than what this field can show");
    calm(&mut h);
    let end = caret(&h);
    assert!((280.0..294.0).contains(&end), "{end}");
    shot(&mut h, "long");
    key(&mut h, Key::Home, Mods::NONE);
    assert!(caret(&h).abs() < 2.0);
    // Tab goes to the switch, the space bar turns it on; Esc leaves it, then the preview.
    key(&mut h, Key::Tab, Mods::NONE);
    assert_eq!(caret(&h), -1.0);
    key(&mut h, Key::Space, Mods::NONE);
    assert!(state(&mut h)[0]);
    shot(&mut h, "tab");
    key(&mut h, Key::Esc, Mods::NONE);
    assert!(h.app.playing().is_some());
    key(&mut h, Key::Esc, Mods::NONE);
    assert!(h.app.playing().is_none())
}

#[test]
fn the_rules_a_page_has_for_the_pointer_are_followed() {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Page", (0.0, 0.0, 400.0, 300.0));
    d.read_nodes(r#"<style>.card{position:absolute;top:20px;width:100px;height:100px;background:#ddd}.card:hover{background:#5b5bd6}.card:hover i{background:#5b5bd6}.card:active{background:#111}i{display:block;width:20px;height:20px;background:#eee}</style><div class="card" style="left:20px"></div><div class="card" style="left:160px"><i></i></div>"#, board);
    d.set_sheet("styles.css", ".foot{position:absolute;top:200px;width:360px;height:40px} .foot:hover{background:#5b5bd6}");
    d.read_nodes(r#"<div class="foot"></div>"#, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1200.0, 800.0);
    if !h.open_gpu() {
        return;
    }
    h.wait(0.3);
    h.key(Key::Enter, Mods { alt: true, ..Mods::CMD });
    calm(&mut h);
    let seen = |h: &mut Harness<Kalka>| [(60.0, 100.0), (200.0, 100.0), (170.0, 30.0), (60.0, 220.0)].map(|(x, y)| lit(h, x, y));
    let go = |h: &mut Harness<Kalka>, x, y| {
        let (x, y) = on(h, x, y);
        h.move_to(x, y);
        calm(h)
    };
    assert_eq!(seen(&mut h), [false; 4]);
    go(&mut h, 60.0, 60.0);
    assert_eq!(seen(&mut h), [true, false, false, false]);
    go(&mut h, 200.0, 60.0);
    assert_eq!(seen(&mut h), [false, true, true, false]);
    let (x, y) = on(&h, 200.0, 60.0);
    h.event(kalka_ui::Event::Down(kalka_ui::Button::Left));
    calm(&mut h);
    assert_eq!(seen(&mut h), [false, false, true, false]);
    h.event(kalka_ui::Event::Up(kalka_ui::Button::Left));
    h.move_to(x, y + 160.0);
    calm(&mut h);
    assert_eq!(seen(&mut h), [false, false, false, true])
}

#[test]
fn a_preview_is_seen_as_someone_else() {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Orders", (0.0, 0.0, 1200.0, 700.0));
    d.set_attr(board, Name::of("style"), "position:absolute;width:1200px;height:700px;display:flex;flex-direction:column;gap:24px;padding:40px 64px;background:var(--color-ground)");
    let card = |n: &str, day: &str| format!(r#"<div data-name="Row" style="display:flex;flex-direction:column;flex:1;gap:4px;padding:16px;background:#5b5bd6;color:#fff"><p>{n}</p><p>{day}</p></div>"#);
    d.read_nodes(&format!(r#"<div style="display:flex;justify-content:space-between;width:1072px;height:40px"><p style="font-size:28px">Orders</p><p>24 orders</p></div><p style="width:900px;height:20px;white-space:nowrap">Everything your customers bought since you opened the shop, the last ones first, with what they paid.</p><div style="display:flex;gap:16px;width:1072px">{}{}{}</div>"#, card("John Doe", "Dec 3, 2025"), card("Jane Smith", "Dec 5, 2025"), card("Ada Hill", "Dec 9, 2025")), board);
    kalka_parts::watch(&mut d);
    let mut v = Variables::of(&d);
    let c = v.add_collection(&mut d, "Theme");
    let dark = v.add_mode(&mut d, c, "Dark", 0);
    let ground = v.add(&mut d, c, "ground", VariableKind::Color, "#ffffff");
    v.set(&ground, dark, "#101014");
    v.save(&mut d, "Test");
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1400.0, 900.0);
    if !h.open_gpu() {
        return;
    }
    h.wait(0.3);
    let before = h.app.now().edit.doc.write_page(0);
    h.key(Key::Enter, Mods { alt: true, ..Mods::CMD });
    calm(&mut h);
    let ground = |h: &mut Harness<Kalka>| {
        let (x, y) = on(h, 8.0, 100.0);
        let (w, _, p) = h.pixels().unwrap();
        p[(y as usize * w as usize + x as usize) * 4]
    };
    shot(&mut h, "as-1");
    assert_eq!(ground(&mut h), 255);
    for (n, who) in ["New user", "Busy user", "Dark mode", "Mobile", "As designed"].into_iter().enumerate() {
        h.click_text(who);
        calm(&mut h);
        shot(&mut h, &format!("as-{}", n + 2));
        let s = h.app.playing().unwrap();
        assert_eq!((s.persona().label(), s.device().is_some()), (who, who == "Mobile"));
        assert_eq!(ground(&mut h) < 40, who == "Dark mode", "{who}")
    }
    assert!(h.app.now().edit.doc.write_page(0) == before && !h.app.now().edit.doc.can_undo())
}

/// The colour of a point of the screen.
fn color(h: &mut Harness<Kalka>, x: f32, y: f32) -> [u8; 3] {
    let (x, y) = on(h, x, y);
    let (w, _, p) = h.pixels().unwrap();
    let at = (y as usize * w as usize + x as usize) * 4;
    [p[at], p[at + 1], p[at + 2]]
}
/// Lets a transition start, and go on for a while.
fn halfway(h: &mut Harness<Kalka>, seconds: f64) {
    h.frame();
    h.until(|k| k.playing().is_none_or(|s| s.is_turning()));
    h.wait(seconds)
}

#[test]
fn a_page_goes_from_one_look_to_the_next_as_it_says() {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Page", (0.0, 0.0, 400.0, 300.0));
    d.read_nodes(r#"<style>.card{position:absolute;top:20px;left:20px;width:100px;height:100px;background:#fff;transition:background-color 1s linear}.card:hover{background:#000}.at-once{left:260px;transition:none}</style><div class="card"></div><div class="card at-once"></div>"#, board);
    d.set_sheet("styles.css", ":root{--slow:1s} .go{position:absolute;top:200px;left:20px;width:50px;height:50px;background:#5b5bd6;transition:all var(--slow) linear} .go:hover{transform:translateX(200px)}");
    d.read_nodes(r#"<div class="go"></div>"#, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1200.0, 800.0);
    if !h.open_gpu() {
        return;
    }
    h.wait(0.3);
    h.key(Key::Enter, Mods { alt: true, ..Mods::CMD });
    calm(&mut h);
    let go = |h: &mut Harness<Kalka>, x, y| {
        let (x, y) = on(h, x, y);
        h.move_to(x, y)
    };
    go(&mut h, 60.0, 60.0);
    halfway(&mut h, 0.4);
    let grey = color(&mut h, 60.0, 60.0)[0];
    assert!((100..200).contains(&grey), "{grey}");
    shot(&mut h, "turns");
    // It turns back from where it is, and takes as long as it had taken.
    go(&mut h, 200.0, 60.0);
    // Its clock goes on without the threads that paint.
    for _ in 0..5 {
        h.frame();
        std::thread::sleep(std::time::Duration::from_millis(60))
    }
    h.wait(0.2);
    let back = color(&mut h, 60.0, 60.0)[0];
    assert!((grey..250).contains(&back), "{grey} {back}");
    h.wait(0.5);
    assert_eq!(color(&mut h, 60.0, 60.0), [255; 3]);
    calm(&mut h);
    go(&mut h, 300.0, 60.0);
    calm(&mut h);
    assert_eq!(color(&mut h, 300.0, 60.0), [0; 3]);
    // It goes there, and is not in two places at once.
    go(&mut h, 40.0, 220.0);
    halfway(&mut h, 0.5);
    let there: Vec<i32> = (0..380).step_by(10).filter(|x| lit(&mut h, *x as f32, 220.0)).collect();
    assert!((4..=6).contains(&there.len()) && (80..180).contains(&there[0]), "{there:?}");
    calm(&mut h);
    assert!(lit(&mut h, 225.0, 220.0) && !lit(&mut h, 100.0, 220.0))
}

#[test]
fn a_component_goes_from_one_variant_to_the_next() {
    let mut d = kalka_files::blank();
    let made = kalka_files::add_artboard(&mut d, 0, "Parts", (0.0, 0.0, 1100.0, 200.0));
    let screen = kalka_files::add_artboard(&mut d, 0, "Page", (1300.0, 0.0, 400.0, 300.0));
    let one = |n: &'static str, back: &str, x: u32| (n, format!("width:200px;height:40px;background:{back}"), format!(r#"<div data-kalka-name="Knob" style="position:absolute;left:{x}px;top:0;width:40px;height:40px;background:#5b5bd6"></div>"#));
    d.read_nodes(&set("pill", "Pill", &[one("On=No", "#fff", 0), one("On=Yes", "#000", 160)]), made);
    kalka_parts::watch(&mut d);
    let s = at(&d, "pill");
    combine(&mut d, s);
    for (n, kind) in [Move::Smart, Move::Dissolve].into_iter().enumerate() {
        let c = at(&d, "pill0");
        let i = insert_instance(&mut d, c, screen, NONE).unwrap();
        d.begin("Test");
        d.set_styles(i, &[("position", "absolute"), ("left", "40px"), ("top", &format!("{}px", 40 + n * 100))]);
        d.commit();
        let mut a = Action::new(Do::ChangeTo);
        (a.to, a.transition) = ("pill1".into(), Some(Transition { kind, seconds: 1.0, ease: Ease::of(Kind::Linear), ..Transition::default() }));
        write(&mut d, i, &[Reaction::new(On::Click, vec![a])])
    }
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1200.0, 800.0);
    if !h.open_gpu() {
        return;
    }
    h.wait(0.3);
    h.app.now_mut().edit.pick([screen]);
    h.frame();
    h.key(Key::Enter, Mods { alt: true, ..Mods::CMD });
    calm(&mut h);
    let press = |h: &mut Harness<Kalka>, y: f32| {
        let (x, y) = on(h, 140.0, y);
        h.click(x, y);
        halfway(h, 0.5)
    };
    // Its layers move: the knob is halfway.
    press(&mut h, 60.0);
    let knob = |h: &mut Harness<Kalka>, y: f32| -> Vec<i32> { (42..240).step_by(4).filter(|x| lit(h, *x as f32, y)).collect() };
    let mid = knob(&mut h, 60.0);
    assert!((9..=11).contains(&mid.len()) && (100..145).contains(&mid[0]), "{mid:?}");
    let grey = color(&mut h, 60.0, 60.0)[0];
    assert!((80..180).contains(&grey), "{grey}");
    shot(&mut h, "variant");
    calm(&mut h);
    assert!(knob(&mut h, 60.0)[0] >= 198);
    // Or one fades into the other, each where it is.
    press(&mut h, 160.0);
    assert!(knob(&mut h, 160.0).is_empty());
    let [a, b] = [60.0, 220.0].map(|x| color(&mut h, x, 160.0));
    assert!(a[2] > a[0] && b[2] > b[0], "{a:?} {b:?}");
    calm(&mut h);
    assert_eq!((color(&mut h, 60.0, 160.0), lit(&mut h, 220.0, 160.0)), ([0; 3], true))
}

#[test]
fn the_keyboard_goes_through_a_written_page() {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Page", (0.0, 0.0, 400.0, 300.0));
    d.read_nodes(r#"<style>*{outline:none}input,button,a{position:absolute;left:20px;width:100px;height:40px;background:#ddd;border:0}form:focus-within{background:#eee}input:focus{background:#5b5bd6}button:focus-visible{background:#5b5bd6}form{position:absolute;left:0;top:0;width:200px;height:140px}</style><form><input style="top:20px"><button style="top:80px"></button></form><a href="next" style="top:160px"></a>"#, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1200.0, 800.0);
    if !h.open_gpu() {
        return;
    }
    h.wait(0.3);
    h.key(Key::Enter, Mods { alt: true, ..Mods::CMD });
    calm(&mut h);
    let on = |h: &mut Harness<Kalka>| ([40.0, 100.0].map(|y| lit(h, 60.0, y)), color(h, 160.0, 70.0)[0] == 0xee);
    assert_eq!(on(&mut h), ([false; 2], false));
    click(&mut h, 60.0, 40.0);
    assert_eq!(on(&mut h), ([true, false], true));
    // A click does not show the keyboard on a button; the Tab key does.
    click(&mut h, 60.0, 100.0);
    assert_eq!(on(&mut h), ([false; 2], true));
    // The button leads nowhere: what can be used is shown for a moment, the field with it.
    h.wait(1.5);
    key(&mut h, Key::Tab, Mods::SHIFT);
    assert_eq!(on(&mut h), ([true, false], true));
    key(&mut h, Key::Tab, Mods::NONE);
    assert_eq!(on(&mut h), ([false, true], true));
    // The page says nothing of its link: it has a ring.
    key(&mut h, Key::Tab, Mods::NONE);
    assert_eq!(on(&mut h), ([false; 2], false));
    shot(&mut h, "ring");
    let ring = color(&mut h, 70.0, 160.0);
    assert!(ring[2] > 200 && ring[0] < 140, "{ring:?}");
    key(&mut h, Key::Esc, Mods::NONE);
    assert!(h.app.playing().is_some() && color(&mut h, 70.0, 160.0) == [0xdd; 3])
}

/// A page 400 points wide with what is in `inside`, played.
fn play_page(tall: f32, inside: &str, asks: impl FnOnce(&mut Doc)) -> Option<Harness<Kalka>> {
    play_files(tall, inside, &[], asks)
}
fn play_files(tall: f32, inside: &str, files: &[(&str, Vec<u8>)], asks: impl FnOnce(&mut Doc)) -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Page", (0.0, 0.0, 400.0, tall));
    d.read_nodes(inside, board);
    asks(&mut d);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    files.iter().for_each(|(n, b)| k.now().files.add(n, b));
    let mut h = Harness::new(k, 1200.0, 800.0);
    if !h.open_gpu() {
        return None;
    }
    h.wait(0.3);
    h.key(Key::Enter, Mods { alt: true, ..Mods::CMD });
    calm(&mut h);
    Some(h)
}
/// A square that goes 200 points to the right when its animation plays, and what starts it, on a row.
fn row(name: &str, y: u32) -> String {
    let at = |x: u32, more: &str| format!(r#"position:absolute;left:{x}px;top:{y}px;width:40px;height:40px;{more}"#);
    format!(r#"<div data-kalka-id="{name}" style="{}"></div><div data-kalka-id="{name}-to" style="{}"></div>"#, at(10, "background:#ddd"), at(60, "background:#5b5bd6;animation:go 400ms linear both"))
}
const GO: &str = "<style>@keyframes go{from{transform:none}to{transform:translateX(200px)}}</style>";
fn plays(name: &str, play: Play) -> Action {
    let mut a = Action::to(Do::Animate, &format!("{name}-to"));
    a.play = play;
    a
}
/// How far the square of a row went, in tenths of its way; -1 when it is nowhere.
fn went(h: &mut Harness<Kalka>, y: f32) -> i32 {
    (0..=10).find(|i| lit(h, 62.0 + 20.0 * *i as f32, y + 20.0)).unwrap_or(-1)
}

#[test]
fn an_animation_waits_for_what_starts_it() {
    let names = ["click", "hover", "double", "long", "swipe", "follow"];
    let rows: String = names.iter().zip(0..).map(|(n, i)| row(n, 10 + 50 * i)).collect();
    let page = play_page(320.0, &format!("{GO}{rows}"), |d| {
        for (n, on) in names.iter().zip([On::Click, On::Hover, On::Double, On::Long, On::Swipe, On::Follow]) {
            let mut r = Reaction::new(on, vec![plays(n, if on == On::Click { Play::Toggle } else { Play::Forward })]);
            r.trigger.way = Way::Right;
            let id = at(d, n);
            write(d, id, &[r])
        }
    });
    let Some(mut h) = page else { return };
    let y = |n: &str| 10.0 + 50.0 * names.iter().position(|x| *x == n).unwrap() as f32;
    let now = |h: &mut Harness<Kalka>, n: &str| went(h, y(n));
    let point = |h: &Harness<Kalka>, n: &str, x: f32| on(h, 10.0 + x, y(n) + 20.0);
    h.wait(0.6);
    shot(&mut h, "wait");
    assert_eq!(names.map(|n| now(&mut h, n)), [0; 6]);
    let (cx, cy) = point(&h, "click", 20.0);
    h.click(cx, cy);
    h.wait(0.2);
    let half = now(&mut h, "click");
    assert!((3..=7).contains(&half), "{half}");
    h.wait(0.4);
    assert_eq!(now(&mut h, "click"), 10);
    h.click(cx, cy);
    h.wait(0.6);
    assert_eq!(now(&mut h, "click"), 0);
    // Under the pointer it goes, then it comes back.
    let (x, py) = point(&h, "hover", 20.0);
    h.move_to(x, py);
    h.wait(0.6);
    assert_eq!(now(&mut h, "hover"), 10);
    h.move_to(cx, cy);
    h.wait(0.6);
    assert_eq!(now(&mut h, "hover"), 0);
    let (x, py) = point(&h, "double", 20.0);
    h.click(x, py);
    h.wait(1.0);
    assert_eq!(now(&mut h, "double"), 0);
    h.double_click(x, py);
    h.wait(0.6);
    assert_eq!(now(&mut h, "double"), 10);
    let (x, py) = point(&h, "long", 20.0);
    h.move_to(x, py);
    h.event(kalka_ui::Event::Down(kalka_ui::Button::Left));
    h.wait(0.3);
    assert_eq!(now(&mut h, "long"), 0);
    // One frame starts it, the next sees its end.
    h.wait(0.3);
    h.wait(0.6);
    assert_eq!(now(&mut h, "long"), 10);
    h.event(kalka_ui::Event::Up(kalka_ui::Button::Left));
    let (from, to) = (point(&h, "swipe", 35.0), point(&h, "swipe", 2.0));
    h.drag(from, (to.0 - 40.0, to.1));
    h.wait(0.6);
    assert_eq!(now(&mut h, "swipe"), 0);
    h.drag(to, (from.0 + 40.0, from.1));
    h.wait(0.6);
    assert_eq!(now(&mut h, "swipe"), 10);
    // The pointer is the time of the last one.
    for (x, there) in [(20.0, 5), (38.0, 9), (4.0, 1)] {
        let (x, py) = point(&h, "follow", x);
        h.move_to(x, py);
        h.wait(0.1);
        let got = now(&mut h, "follow");
        assert!((there - 1..=there + 1).contains(&got), "{got} for {there}")
    }
}

#[test]
fn a_look_changes_and_what_follows_waits() {
    let page = play_page(320.0, &format!(r#"{GO}{}<div data-kalka-id="mark" style="position:absolute;left:60px;top:200px;width:100px;height:60px;background:#fff"></div>"#, row("a", 10)), |d| {
        let (mut red, mut wait) = (Action::to(Do::Style, "mark"), Action::new(Do::Wait));
        red.look = vec![("background".into(), "#ff0000".into())];
        red.transition = Some(Transition { kind: Move::Smart, seconds: 0.4, ease: Ease::of(Kind::Linear), ..Transition::default() });
        wait.time = 0.6;
        let id = at(d, "a");
        write(d, id, &[Reaction::new(On::Hover, vec![red.clone(), wait, plays("a", Play::Forward)])]);
        let mark = at(d, "mark");
        let mut lead = Action::new(Do::Follow);
        lead.by = 0.5;
        write(d, mark, &[Reaction::new(On::Follow, vec![lead])]);
    });
    let Some(mut h) = page else { return };
    let before = h.app.now().edit.doc.write_page(0);
    let (x, y) = on(&h, 30.0, 30.0);
    h.move_to(x, y);
    halfway(&mut h, 0.2);
    let pink = color(&mut h, 100.0, 230.0);
    assert!(pink[0] > 250 && (60..200).contains(&pink[1]), "{pink:?}");
    calm(&mut h);
    assert_eq!((color(&mut h, 100.0, 230.0), went(&mut h, 10.0)), ([255, 0, 0], 0));
    h.wait(0.6);
    h.wait(0.6);
    assert_eq!(went(&mut h, 10.0), 10);
    // The pointer leaves: all is as it was.
    let (x, y) = on(&h, 300.0, 300.0);
    h.move_to(x, y);
    h.wait(0.3);
    calm(&mut h);
    h.wait(0.6);
    assert_eq!((color(&mut h, 100.0, 230.0), went(&mut h, 10.0)), ([255; 3], 0));
    // The mark goes half as far as the pointer from its middle, and comes back.
    let edge = |h: &mut Harness<Kalka>| h.app.playing().unwrap().rect_of(at(&h.app.now().edit.doc, "mark")).unwrap().0.x;
    let rest = edge(&mut h);
    let (x, y) = on(&h, 150.0, 230.0);
    h.move_to(x, y);
    h.wait(0.5);
    let k = h.app.playing().unwrap().stage().zoom;
    assert!(((edge(&mut h) - rest) / k - 20.0).abs() < 1.0, "{}", (edge(&mut h) - rest) / k);
    let (x, y) = on(&h, 300.0, 300.0);
    h.move_to(x, y);
    h.wait(0.5);
    assert!((edge(&mut h) - rest).abs() < 0.5);
    assert_eq!(h.app.now().edit.doc.write_page(0), before)
}

#[test]
fn what_comes_in_sight_and_the_scroll_drive_animations() {
    let page = play_page(3000.0, &format!("{GO}{}{}{}", row("seen", 1500), row("way", 1700), row("open", 10)), |d| {
        for (n, on) in [("seen", On::InView), ("way", On::Scroll), ("open", On::Opens)] {
            let id = at(d, n);
            write(d, id, &[Reaction::new(on, vec![plays(n, Play::Forward)])])
        }
    });
    let Some(mut h) = page else { return };
    h.wait(0.6);
    shot(&mut h, "opens");
    assert_eq!(went(&mut h, 10.0), 10);
    let far = |h: &Harness<Kalka>, n: &str| {
        let s = h.app.playing().unwrap();
        let r = s.rect_of(at(&h.app.now().edit.doc, &format!("{n}-to"))).unwrap().0;
        ((r.x - s.stage().x) / s.stage().zoom - 60.0).round() as i32
    };
    assert_eq!(far(&h, "seen"), 0);
    let (x, y) = on(&h, 200.0, 200.0);
    h.move_to(x, y);
    let scroll = |h: &mut Harness<Kalka>, by: f32| {
        let z = h.app.playing().unwrap().stage().zoom;
        h.event(kalka_ui::Event::Wheel { dx: 0.0, dy: -by * z, smooth: true });
        h.frame();
        h.wait(0.6);
        h.wait(0.6)
    };
    scroll(&mut h, 1300.0);
    let (seen, way) = (far(&h, "seen"), far(&h, "way"));
    assert!(seen == 200 && (1..199).contains(&way), "{seen} {way}");
    scroll(&mut h, 200.0);
    assert!(far(&h, "way") > way);
    scroll(&mut h, -1400.0);
    assert_eq!((far(&h, "seen"), far(&h, "way")), (200, 0))
}

/// A film of a square that goes from the left to the right in a second.
fn film() -> Vec<u8> {
    let picture = |i: usize| {
        let mut p = vec![0; 240 * 40 * 4];
        for (n, c) in p.chunks_exact_mut(4).enumerate() {
            if (i * 20..i * 20 + 40).contains(&(n % 240)) {
                c.copy_from_slice(&[0x5b, 0x5b, 0xd6, 255])
            }
        }
        (p, if i == 10 { 200 } else { 80 })
    };
    let mut out = kalka_solid::Strip::new(240, 40);
    out.add(&(0..=10).map(picture).collect::<Vec<_>>(), &false.into()).unwrap();
    out.end()
}
#[test]
fn a_film_waits_for_what_starts_it() {
    let names = ["once", "loop", "hover", "follow", "free"];
    let row = |(n, y): (&&str, u32)| {
        let at = |x: u32, more: &str| format!("position:absolute;left:{x}px;top:{y}px;height:40px;{more}");
        format!(r#"<div data-kalka-id="{n}" style="{}"></div><img data-kalka-id="{n}-to" data-kalka-lottie='{{"file":"../assets/lottie/go.json"}}' src="../assets/images/go.webp" style="{}">"#, at(10, "width:40px;background:#ddd"), at(60, "width:240px"))
    };
    let rows: String = names.iter().zip((0..).map(|i| 10 + 50 * i)).map(row).collect();
    let page = play_files(270.0, &rows, &[("assets/images/go.webp", film())], |d| {
        for (n, on, play) in [("once", On::Click, Play::Toggle), ("loop", On::Click, Play::Loop), ("hover", On::Hover, Play::Forward), ("follow", On::Follow, Play::Forward)] {
            let id = at(d, n);
            write(d, id, &[Reaction::new(on, vec![plays(n, play)])])
        }
    });
    let Some(mut h) = page else { return };
    let y = |n: &str| 10.0 + 50.0 * names.iter().position(|x| *x == n).unwrap() as f32;
    // Its pictures are read on a thread of their own.
    let now = |h: &mut Harness<Kalka>, n: &str| {
        for _ in 0..3 {
            std::thread::sleep(std::time::Duration::from_millis(40));
            h.wait(0.001)
        }
        went(h, y(n))
    };
    let point = |h: &Harness<Kalka>, n: &str, x: f32| on(h, 10.0 + x, y(n) + 20.0);
    h.wait(0.5);
    assert_eq!(["once", "loop", "hover"].map(|n| now(&mut h, n)), [0; 3]);
    let (cx, cy) = point(&h, "once", 20.0);
    h.click(cx, cy);
    h.wait(0.4);
    let half = now(&mut h, "once");
    assert!((3..=7).contains(&half), "{half}");
    h.wait(2.0);
    shot(&mut h, "film");
    assert_eq!(now(&mut h, "once"), 10, "it stays on its last picture");
    h.click(cx, cy);
    h.wait(1.2);
    assert_eq!(now(&mut h, "once"), 0);
    // Over and over, until it is asked to stop.
    let (x, py) = point(&h, "loop", 20.0);
    h.click(x, py);
    h.wait(1.4);
    let again = now(&mut h, "loop");
    assert!((3..=7).contains(&again), "{again}");
    // Under the pointer it goes, then it comes back.
    let (x, py) = point(&h, "hover", 20.0);
    h.move_to(x, py);
    h.wait(1.2);
    assert_eq!(now(&mut h, "hover"), 10);
    h.move_to(cx, cy);
    h.wait(1.2);
    assert_eq!(now(&mut h, "hover"), 0);
    let (x, py) = point(&h, "follow", 20.0);
    h.move_to(x, py);
    h.wait(0.1);
    let got = now(&mut h, "follow");
    assert!((5..=7).contains(&got), "{got}")
}

#[test]
fn the_caret_follows_what_is_typed_in_a_written_field() {
    let field = r#"<input placeholder="Your name" style="position:absolute;left:20px;top:20px;width:300px;height:44px;padding:0 12px;box-sizing:border-box;border:1px solid #888">"#;
    let Some(mut h) = play_page(300.0, field, |_| {}) else { return };
    let caret = |h: &Harness<Kalka>| h.app.playing().unwrap().caret(&h.app.now().edit.doc).unwrap();
    // The caret is said from the top of the stage, under the tabs.
    let middle = (0.0, on(&h, 100.0, 42.0).1 - 44.0);
    click(&mut h, 200.0, 42.0);
    let at_first = caret(&h);
    assert!((at_first.y + at_first.h / 2.0 - middle.1).abs() < 2.0, "{at_first:?} {middle:?}");
    h.type_text("Lina");
    calm(&mut h);
    let after = caret(&h);
    assert!((20.0..45.0).contains(&(after.x - at_first.x)), "{at_first:?} {after:?}");
    assert!((after.y + after.h / 2.0 - middle.1).abs() < 2.0);
    // A click in the words puts it there.
    click(&mut h, 34.0, 42.0);
    let back = caret(&h);
    assert!((back.x - at_first.x).abs() < 2.0, "{at_first:?} {back:?}");
    h.type_text("Ro");
    calm(&mut h);
    assert!(caret(&h).x < after.x)
}
