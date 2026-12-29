// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The arrows between screens, made by hand in the app.
use kalka_app::{Kalka, Tab};
use kalka_doc::Id;
use kalka_edit::Tool;
use kalka_notes::about::{Arrow, Shape, Side};
use kalka_notes::arrows;
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
fn open() -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    for (name, x, y) in [("Home", 500.0, 0.0), ("Pricing", 0.0, 500.0), ("Sign in", 500.0, 500.0), ("Account", 1000.0, 500.0)] {
        let b = kalka_files::add_artboard(&mut d, 0, name, (x, y, 360.0, 300.0));
        d.read_nodes(&format!(r##"<h1 style="position:absolute;left:24px;top:20px;margin:0;font-size:32px;color:#1f1f1f">{name}</h1><div style="position:absolute;left:24px;top:90px;width:312px;height:180px;border-radius:16px;background:#eef1f6"></div>"##), b);
    }
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return None;
    }
    calm(&mut h);
    Some(h)
}
fn named(h: &Harness<Kalka>, name: &str) -> Id {
    let e = &h.app.now().edit;
    e.doc.layers(e.body()).find(|i| e.doc.layer_name(*i) == name).unwrap()
}
/// The canvas starts after the rail and the layers, under the bar.
const STAGE: (f32, f32) = (356.0, 45.0);
fn middle(h: &Harness<Kalka>, name: &str) -> (f32, f32) {
    let t = h.app.now();
    let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, named(h, name)).unwrap());
    (STAGE.0 + r.x + r.w / 2.0, STAGE.1 + r.y + r.h / 2.0)
}
fn all(h: &Harness<Kalka>) -> Vec<(String, String, String)> {
    let d = &h.app.now().edit.doc;
    arrows::arrows(d, 0).into_iter().map(|(a, f, t)| (d.layer_name(f).to_string(), d.layer_name(t).to_string(), a.label)).collect()
}
fn pull(h: &mut Harness<Kalka>, from: &str, to: &str, label: &str) {
    let (a, b) = (middle(h, from), middle(h, to));
    h.drag(a, b);
    h.frame();
    h.type_text(label);
    h.key(Key::Enter, Mods::NONE);
    h.frame()
}
fn shot(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(std::path::Path::new(&to).join(name).to_str().unwrap())
    }
}

#[test]
fn an_arrow_is_pulled_named_picked_and_deleted() {
    let Some(mut h) = open() else { return };
    h.key(Key::Char('x'), Mods::NONE);
    assert_eq!(h.app.now().edit.tool, Tool::Link);
    pull(&mut h, "Home", "Sign in", "Sign in");
    pull(&mut h, "Home", "Pricing", "See the prices");
    pull(&mut h, "Home", "Account", "");
    assert_eq!(all(&h), [("Home".into(), "Sign in".into(), "Sign in".into()), ("Home".into(), "Pricing".into(), "See the prices".into()), ("Home".into(), "Account".into(), String::new())]);
    shot(&mut h, "arrows-made.png");

    // Between Home and Sign in, its label is in the middle: picked, renamed, deleted, and back.
    h.key(Key::Char('v'), Mods::NONE);
    let (a, b) = (middle(&h, "Home"), middle(&h, "Sign in"));
    let at = (a.0, (a.1 + b.1) / 2.0);
    h.double_click(at.0, at.1);
    h.frame();
    shot(&mut h, "arrows-typing.png");
    h.type_text("Log in");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(all(&h)[0].2, "Log in");
    h.frame();
    shot(&mut h, "arrows-picked.png");
    h.key(Key::Delete, Mods::NONE);
    assert_eq!(all(&h).len(), 2);
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(all(&h).len(), 3);

    // A layer picked takes its place: Delete is for the layer.
    h.click(at.0, at.1);
    let id = named(&h, "Sign in");
    h.app.now_mut().edit.pick([id]);
    h.frame();
    h.key(Key::Delete, Mods::NONE);
    assert!(all(&h).len() == 2 && h.app.now().edit.doc.layers(h.app.now().edit.body()).count() == 3);
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(all(&h).len(), 3)
}

fn shown(h: &Harness<Kalka>) -> bool {
    kalka_app::Show::Arrows.is_on(&h.app)
}

#[test]
fn the_eye_hides_them_for_this_file_alone() {
    let Some(mut h) = open() else { return };
    assert!(h.tipped("Arrows between screens").is_none());
    h.key(Key::Char('x'), Mods::NONE);
    pull(&mut h, "Home", "Sign in", "Sign in");
    h.key(Key::Char('v'), Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    shot(&mut h, "eye-1-shown.png");
    let eye = h.tipped("Arrows between screens").unwrap().center();
    h.click(eye.0, eye.1);
    h.frame();
    assert!(!shown(&h));
    shot(&mut h, "eye-2-hidden.png");
    // What is not seen is not taken, and nothing is lost.
    let (a, b) = (middle(&h, "Home"), middle(&h, "Sign in"));
    h.click(a.0, (a.1 + b.1) / 2.0);
    h.key(Key::Delete, Mods::NONE);
    assert_eq!(all(&h).len(), 1);
    // The choice goes with the file once it has a place, and another file has its own.
    h.app.now_mut().path = Some("/a/One.kalka".into());
    h.send(kalka_app::Msg::Pop(None));
    assert_eq!(h.app.own.prefs.arrows_hidden, ["/a/One.kalka"]);
    let mut again = Tab::new(kalka_files::blank(), None);
    h.app.add(Tab::new(kalka_files::blank(), None));
    assert!(shown(&h));
    again.path = Some("/a/One.kalka".into());
    h.app.add(again);
    assert!(!shown(&h));
    h.key(Key::Char('x'), Mods { alt: true, ..Mods::NONE });
    assert!(shown(&h) && h.app.own.prefs.arrows_hidden.is_empty())
}

#[test]
fn the_tool_shows_hidden_arrows() {
    let Some(mut h) = open() else { return };
    h.key(Key::Char('x'), Mods { alt: true, ..Mods::NONE });
    assert!(!shown(&h));
    h.key(Key::Char('x'), Mods::NONE);
    assert!(shown(&h));
    // Let go over nothing, it makes none.
    let a = middle(&h, "Home");
    h.drag(a, (a.0, a.1 - 260.0));
    assert!(all(&h).is_empty())
}

fn first(h: &Harness<Kalka>) -> Arrow {
    arrows::arrows(&h.app.now().edit.doc, 0)[0].0.clone()
}
/// A place of a screen, as parts of its size, in the window.
fn on(h: &Harness<Kalka>, name: &str, x: f32, y: f32) -> (f32, f32) {
    let t = h.app.now();
    let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, named(h, name)).unwrap());
    (STAGE.0 + r.x + r.w * x, STAGE.1 + r.y + r.h * y)
}

#[test]
fn an_arrow_is_put_where_the_hand_wants_it() {
    let Some(mut h) = open() else { return };
    h.key(Key::Char('x'), Mods::NONE);
    pull(&mut h, "Pricing", "Account", "Then");
    h.key(Key::Char('v'), Mods::NONE);
    shot(&mut h, "way-1-made.png");
    // Under the row. Its label pulled further down takes the line with it, and only that.
    let zoom = h.app.now().edit.camera.zoom;
    let foot = on(&h, "Sign in", 0.5, 1.0);
    let under = (foot.0, foot.1 + 80.0 * zoom);
    h.drag(under, (under.0 + 50.0, under.1 + 40.0));
    h.frame();
    let a = first(&h);
    assert_eq!((a.start.map(|s| s.side), a.end.map(|s| s.side), a.through.len()), (Some(Side::Bottom), Some(Side::Bottom), 2));
    shot(&mut h, "way-2-lower.png");

    // The end goes to the right side of the last screen, then to the first screen.
    let (tip, right) = (on(&h, "Account", 0.5, 1.0), on(&h, "Account", 0.98, 0.4));
    h.drag(tip, right);
    h.frame();
    let end = first(&h).end.unwrap();
    assert!(end.side == Side::Right && (end.along - 0.4).abs() < 0.05, "{end:?}");
    shot(&mut h, "way-3-right.png");
    let (tip, home) = (on(&h, "Account", 1.0, end.along), on(&h, "Home", 0.04, 0.5));
    h.drag(tip, home);
    h.frame();
    assert_eq!((all(&h)[0].1.as_str(), first(&h).end.unwrap().side), ("Home", Side::Left));
    shot(&mut h, "way-4-home.png");
    // Let go over nothing, it stays; each step is undone alone.
    let kept = first(&h);
    let tip = on(&h, "Home", 0.0, kept.end.unwrap().along);
    h.drag(tip, (tip.0 - 150.0, tip.1 - 60.0));
    assert_eq!(first(&h), kept);
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(all(&h)[0].1, "Account");
    h.key(Key::Char('z'), Mods::CMD);
    h.key(Key::Char('z'), Mods::CMD);
    let back = first(&h);
    assert!(back.through.is_empty() && back.end.is_none())
}

#[test]
fn an_arrow_changes_its_look() {
    let Some(mut h) = open() else { return };
    h.key(Key::Char('x'), Mods::NONE);
    pull(&mut h, "Home", "Account", "");
    h.key(Key::Char('v'), Mods::NONE);
    h.frame();
    let press = |h: &mut Harness<Kalka>, tip: &str| {
        let at = h.tipped(tip).unwrap_or_else(|| panic!("{tip}")).center();
        h.click(at.0, at.1);
        h.frame()
    };
    press(&mut h, "Curved line");
    press(&mut h, "Dashed line");
    press(&mut h, "Color");
    shot(&mut h, "look-1-colors.png");
    h.click_text("#C2570C");
    h.type_text("#7c3aed");
    h.key(Key::Enter, Mods::NONE);
    let a = first(&h);
    assert_eq!((a.shape, a.dashed, a.color.as_str()), (Shape::Curve, true, "#7c3aed"));
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    shot(&mut h, "look-2-curve.png");
    // It winds: two places, one on each side.
    let (a, b) = (on(&h, "Home", 0.5, 1.0), on(&h, "Account", 0.5, 0.0));
    let middle = ((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0);
    h.drag(middle, (middle.0 - 60.0, middle.1 + 30.0));
    h.frame();
    assert_eq!(first(&h).through.len(), 1);
    shot(&mut h, "look-3-pulled.png");
    press(&mut h, "Turn it around");
    assert_eq!(all(&h)[0].0, "Account");
    press(&mut h, "Straight line");
    shot(&mut h, "look-4-straight.png");
    // The next one looks the same.
    h.key(Key::Char('x'), Mods::NONE);
    pull(&mut h, "Home", "Pricing", "Prices");
    let next = arrows::arrows(&h.app.now().edit.doc, 0)[1].0.clone();
    assert_eq!((next.shape, next.color.as_str(), next.through.len()), (Shape::Straight, "#7c3aed", 0));
    h.frame();
    shot(&mut h, "look-5-next.png");
    press(&mut h, "Delete");
    assert_eq!(all(&h).len(), 1)
}
