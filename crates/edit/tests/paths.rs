// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pen, the pencil and the points of a vector.
mod eye;
use eye::*;
use kalka_doc::{Id, Name, name};
use kalka_edit::*;
use kalka_vector::{Pt, Spot, pt};

const NONE: Press = Press { x: 0.0, y: 0.0, shift: false, alt: false, cmd: false, clicks: 1, pan: false };
const CMD: Press = Press { cmd: true, ..NONE };

fn page(html: &str) -> Editor {
    let mut d = kalka_doc::Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(html, body);
    d.start_history();
    let mut e = Editor::new(d);
    e.view = (2000.0, 2000.0);
    e
}
fn sheet() -> Editor {
    page("<div id=board style='position: relative; width: 400px; height: 300px'></div>")
}
fn click(e: &mut Editor, x: f32, y: f32) {
    drag(e, (x, y), (x, y), NONE)
}
fn drag(e: &mut Editor, from: (f32, f32), to: (f32, f32), keys: Press) {
    hold(e, from, to, keys);
    e.release(&eyes(e), Press { x: to.0, y: to.1, ..keys });
    e.follow_points(&eyes(e))
}
fn hold(e: &mut Editor, from: (f32, f32), to: (f32, f32), keys: Press) {
    let s = eyes(e);
    e.press(&s, Press { x: from.0, y: from.1, ..keys });
    if from != to {
        e.drag(&s, Press { x: (from.0 + to.0) / 2.0, y: (from.1 + to.1) / 2.0, ..keys });
        let s = eyes(e);
        e.drag(&s, Press { x: to.0, y: to.1, ..keys })
    }
}
fn path(e: &Editor, id: Id) -> String {
    e.doc.walk(id).map(|k| e.doc.attr(k, Name::of("d"))).find(|d| !d.is_empty()).unwrap_or("").into()
}
fn css(e: &Editor, id: Id, what: &str) -> String {
    e.doc.style(id, what).into()
}
/// A triangle drawn with the pen, closed on its first point.
fn triangle() -> (Editor, Id) {
    let mut e = sheet();
    e.take_up(&eyes(&e), Tool::Pen);
    for (x, y) in [(100.0, 100.0), (200.0, 100.0), (200.0, 200.0), (101.0, 99.0)] {
        click(&mut e, x, y)
    }
    let id = e.one().expect("a vector is picked");
    (e, id)
}
fn knots(e: &Editor) -> Vec<Pt> {
    e.points().unwrap().spots().map(|s| e.points().unwrap().knot(s).at).collect()
}
fn near(a: Pt, b: Pt) -> bool {
    a.dist(b) < 0.03
}

#[test]
fn the_pen_draws_a_path_and_closes_it_on_its_first_point() {
    let (mut e, v) = triangle();
    assert!(e.trace().is_none() && e.tool == Tool::Move);
    assert_eq!(path(&e, v), "M0 0L100 0L100 100Z");
    assert_eq!([css(&e, v, "left"), css(&e, v, "top"), css(&e, v, "width"), css(&e, v, "position")], ["100px", "100px", "100px", "absolute"]);
    assert_eq!(e.doc.attr(v, name::KALKA_NAME), "Vector 1");
    e.undo();
    assert!(e.doc.layers(e.doc.layers(e.body()).next().unwrap()).next().is_none() && !e.doc.can_undo())
}

#[test]
fn a_drag_bends_the_point_and_undo_takes_points_back_one_by_one() {
    let mut e = sheet();
    e.take_up(&eyes(&e), Tool::Pen);
    click(&mut e, 50.0, 100.0);
    drag(&mut e, (150.0, 100.0), (150.0, 160.0), NONE);
    click(&mut e, 250.0, 100.0);
    e.undo();
    assert_eq!(e.trace().unwrap().knots.len(), 2);
    e.end_pen(&eyes(&e), false);
    let v = e.one().unwrap();
    assert!(path(&e, v).contains('C') && !path(&e, v).ends_with('Z'), "{}", path(&e, v));
    // One point alone leaves nothing.
    let steps = e.doc.steps();
    e.take_up(&eyes(&e), Tool::Pen);
    click(&mut e, 10.0, 10.0);
    e.take_up(&eyes(&e), Tool::Move);
    assert_eq!(e.doc.steps(), steps)
}

#[test]
fn a_point_moves_and_the_box_follows() {
    let (mut e, v) = triangle();
    e.open_points(&eyes(&e));
    e.habits.objects = false;
    drag(&mut e, (100.0, 100.0), (60.0, 80.0), NONE);
    assert_eq!(knots(&e), [pt(60.0, 80.0), pt(200.0, 100.0), pt(200.0, 200.0)]);
    assert_eq!((path(&e, v).as_str(), css(&e, v, "left"), css(&e, v, "height")), ("M0 0L140 20L140 120Z", "60px".into(), "120px".into()));
    // Near the line of another point it stops on it.
    drag(&mut e, (60.0, 80.0), (62.0, 102.0), NONE);
    assert_eq!(knots(&e)[0], pt(62.0, 100.0));
    // Esc in the middle of a drag gives everything back.
    let was = path(&e, v);
    hold(&mut e, (200.0, 200.0), (260.0, 260.0), NONE);
    e.stop();
    assert_eq!((path(&e, v), knots(&e)[2]), (was, pt(200.0, 200.0)));
    e.undo();
    e.follow_points(&eyes(&e));
    assert_eq!(knots(&e)[0], pt(60.0, 80.0))
}

#[test]
fn a_turned_vector_stays_put_while_one_point_moves() {
    let mut e = page("<div id=board style='position: relative; width: 400px; height: 300px'>\
<svg id=v viewBox='0 0 10 10' width=100 height=100 style='position: absolute; left: 100px; top: 100px; width: 100px; height: 100px; transform: rotate(30deg)'><path d='M0 0L10 0L10 10L0 10Z' fill='none' stroke='#000' stroke-width=1 /></svg></div>");
    let v = e.doc.walk(e.body()).find(|i| e.doc.node(*i).tag() == "svg").unwrap();
    e.pick([v]);
    e.open_points(&eyes(&e));
    e.habits.objects = false;
    e.habits.points = false;
    let was = knots(&e);
    let from = (was[2].x as f32, was[2].y as f32);
    drag(&mut e, from, (from.0 + 40.0, from.1 + 10.0), CMD);
    let now = knots(&e);
    assert!(now[..2].iter().zip(&was).all(|(a, b)| near(*a, *b)), "{was:?} {now:?}");
    // Read again from the file, all is where it was.
    e.leave_points();
    e.open_points(&eyes(&e));
    let again = knots(&e);
    assert!(again.iter().zip(&now).all(|(a, b)| near(*a, *b)), "{again:?} {now:?}");
    // Its line is ten times wider in the new units, as it was seen.
    let line = e.doc.children(v).next().unwrap();
    assert_eq!(e.doc.attr(line, Name::of("stroke-width")), "10")
}

#[test]
fn points_come_go_and_join() {
    let (mut e, v) = triangle();
    e.open_points(&eyes(&e));
    e.press(&eyes(&e), Press { x: 150.0, y: 100.0, clicks: 2, ..NONE });
    e.release(&eyes(&e), NONE);
    assert_eq!(knots(&e).len(), 4);
    e.mend(&eyes(&e), Mend::Heal);
    assert_eq!(path(&e, v), "M0 0L100 0L100 100Z");
    click(&mut e, 200.0, 200.0);
    e.delete(&eyes(&e));
    assert_eq!(path(&e, v), "M0 0L100 0");
    // A click beside the layer leaves the points.
    click(&mut e, 300.0, 250.0);
    assert!(e.points().is_none() && e.one() != Some(v));
    e.pick([v]);
    e.open_points(&eyes(&e));
    // The pen goes on from a loose end and comes back to the other.
    e.take_up(&eyes(&e), Tool::Pen);
    click(&mut e, 200.0, 100.0);
    click(&mut e, 200.0, 180.0);
    click(&mut e, 100.0, 100.0);
    assert_eq!((path(&e, v).as_str(), e.points().is_some()), ("M0 0L100 0L100 80Z", true));
    // All of them gone, the layer goes.
    e.pick_all();
    e.delete(&eyes(&e));
    assert!(e.points().is_none() && e.picked().is_empty() && e.doc.page_of(v).is_none())
}

#[test]
fn handles_are_pulled_and_let_go() {
    let (mut e, v) = triangle();
    e.open_points(&eyes(&e));
    drag(&mut e, (200.0, 100.0), (200.0, 140.0), CMD);
    let k = |e: &Editor| *e.points().unwrap().knot(Spot { thread: 0, knot: 1 });
    assert_eq!((k(&e).out, k(&e).into), (pt(0.0, 40.0), pt(0.0, -40.0)));
    assert_eq!(e.doc.steps(), 2);
    drag(&mut e, (200.0, 140.0), (220.0, 140.0), Press { alt: true, ..NONE });
    assert_eq!((k(&e).out, k(&e).into), (pt(20.0, 40.0), pt(0.0, -40.0)));
    assert!(path(&e, v).contains('C'));
    // The handle in hand goes alone.
    e.delete(&eyes(&e));
    assert_eq!((k(&e).has_out(), k(&e).has_into()), (false, true))
}

#[test]
fn the_pencil_makes_one_smooth_line() {
    let mut e = sheet();
    e.take_up(&eyes(&e), Tool::Pencil);
    let s = eyes(&e);
    e.press(&s, Press { x: 50.0, y: 100.0, ..NONE });
    for i in 1..=100 {
        let t = i as f32 / 100.0;
        e.drag(&s, Press { x: 50.0 + 200.0 * t, y: 100.0 + 40.0 * (t * std::f32::consts::PI).sin(), ..NONE })
    }
    assert!(e.sketch().len() > 50);
    e.release(&s, NONE);
    let v = e.one().unwrap();
    assert!(path(&e, v).matches('C').count() < 5, "{}", path(&e, v));
    assert_eq!((css(&e, v, "width"), css(&e, v, "top")), ("200px".into(), "100px".into()))
}
