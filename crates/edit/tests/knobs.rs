// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Corners, paddings, gaps and even layers, pulled on the canvas.
mod eye;
use eye::*;
use kalka_doc::Id;
use kalka_edit::*;
use kalka_gfx::Rect;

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
fn id(e: &Editor, n: &str) -> Id {
    e.doc.walk(e.body()).find(|i| e.doc.node(*i).attrs().iter().any(|a| a.name.text() == "id" && &*a.value == n)).unwrap_or_else(|| panic!("no {n}"))
}
fn at(e: &Editor, n: &str) -> Rect {
    BLIND.rect_of(&e.doc, id(e, n)).unwrap()
}
fn pick(e: &mut Editor, all: &str) {
    let all: Vec<Id> = all.split(' ').map(|n| id(e, n)).collect();
    e.pick(all)
}
fn pull(e: &mut Editor, from: (f32, f32), to: (f32, f32), alt: bool) {
    let p = |(x, y): (f32, f32)| Press { x, y, alt, clicks: 1, ..Press::default() };
    e.press(&eyes(e), p(from));
    e.drag(&eyes(e), p(((from.0 + to.0) / 2.0, (from.1 + to.1) / 2.0)));
    e.drag(&eyes(e), p(to));
    e.release(&eyes(e), p(to))
}

const ROW: &str = "<div id=board style='position: relative; width: 600px; height: 400px'>\
<div id=row style='position: absolute; left: 20px; top: 20px; display: flex; flex-direction: row; gap: 20px; padding: 30px'>\
<div id=a data-kalka-type=rectangle style='width: 60px; height: 60px'></div><div id=b data-kalka-type=rectangle style='width: 60px; height: 60px'></div></div>\
<div id=box style='position: absolute; left: 300px; top: 200px; width: 200px; height: 100px'></div></div>";

#[test]
fn a_corner_is_rounded_by_its_dot() {
    let mut e = page(ROW);
    pick(&mut e, "box");
    let dots = e.corner_dots(&eyes(&e)).unwrap();
    assert_eq!((dots[0].x, dots[0].y, dots[2].x, dots[2].y), (312.0, 212.0, 488.0, 288.0));
    assert_eq!(e.knob_at(&eyes(&e), 312.0, 212.0), Some(Knob::Corner(0)));
    pull(&mut e, (312.0, 212.0), (322.0, 222.0), false);
    assert_eq!(e.doc.style(id(&e, "box"), "border-radius"), "10px");
    // Never past half of the short side; with Alt, one corner.
    pull(&mut e, (488.0, 288.0), (300.0, 100.0), true);
    assert_eq!(e.doc.style(id(&e, "box"), "border-radius"), "10px 10px 50px");
    e.undo();
    e.undo();
    assert_eq!((e.doc.style(id(&e, "box"), "border-radius"), e.doc.can_undo()), ("", false))
}
#[test]
fn a_padding_and_a_gap_are_pulled_and_typed() {
    let mut e = page(ROW);
    pick(&mut e, "row");
    let s = eyes(&e);
    let (_, all) = e.spaces(&s).unwrap();
    assert_eq!(all.last().map(|k| (k.knob, k.r)), Some((Knob::Gap, Rect::new(110.0, 50.0, 20.0, 60.0))));
    assert_eq!((e.knob_at(&s, 35.0, 80.0), e.knob_at(&s, 120.0, 80.0), e.knob_at(&s, 80.0, 80.0)), (Some(Knob::Padding(3)), Some(Knob::Gap), None));
    pull(&mut e, (120.0, 80.0), (135.0, 80.0), false);
    assert_eq!((at(&e, "b").x, e.doc.style(id(&e, "row"), "gap")), (145.0, "35px"));
    // Alt pulls the side across too.
    pull(&mut e, (35.0, 80.0), (25.0, 80.0), true);
    assert_eq!(e.doc.style(id(&e, "row"), "padding"), "30px 20px");
    e.set_knob(Knob::Padding(0), 4.0);
    e.set_knob(Knob::Gap, 0.0);
    assert_eq!((e.doc.style(id(&e, "row"), "padding"), at(&e, "b").x - at(&e, "a").right()), ("4px 20px 30px", 0.0))
}

fn boxes(all: &[(&str, f32, f32, f32, f32)]) -> Editor {
    let one = |(n, x, y, w, h): &(&str, f32, f32, f32, f32)| format!("<div id={n} data-kalka-type=rectangle style='position: absolute; left: {x}px; top: {y}px; width: {w}px; height: {h}px'></div>");
    page(&format!("<div id=board style='position: relative; width: 900px; height: 900px'>{}</div>", all.iter().map(one).collect::<String>()))
}
#[test]
fn even_layers_share_their_room_and_change_places() {
    let mut e = boxes(&[("a", 10.0, 10.0, 40.0, 40.0), ("b", 70.0, 20.0, 60.0, 40.0), ("c", 150.0, 10.0, 50.0, 60.0)]);
    pick(&mut e, "a b c");
    let s = eyes(&e);
    assert_eq!((e.even(&s).unwrap().gaps[0], e.tidy_button(&s)), (20.0, None));
    assert_eq!(e.knob_at(&s, 60.0, 35.0), Some(Knob::Room(Axis::X)));
    pull(&mut e, (60.0, 35.0), (70.0, 35.0), false);
    assert_eq!([at(&e, "a").x, at(&e, "b").x, at(&e, "c").x], [10.0, 80.0, 170.0]);
    e.undo();
    // The first goes between the two others.
    pull(&mut e, (30.0, 30.0), (120.0, 40.0), false);
    assert_eq!([at(&e, "b").x, at(&e, "a").x, at(&e, "c").x], [10.0, 90.0, 150.0]);
    assert_eq!((at(&e, "a").y, e.even(&eyes(&e)).is_some()), (10.0, true));
    e.undo();
    assert_eq!((at(&e, "a").x, e.doc.can_undo()), (10.0, false));
    // A click on a middle picks the layer.
    let p = Press { x: 30.0, y: 30.0, clicks: 1, ..Press::default() };
    e.press(&eyes(&e), p);
    e.release(&eyes(&e), p);
    assert_eq!(e.one(), Some(id(&e, "a")))
}
#[test]
fn scattered_layers_are_tidied_by_the_button_and_stand_even() {
    let mut e = boxes(&[("a", 10.0, 10.0, 40.0, 40.0), ("b", 73.0, 14.0, 60.0, 40.0), ("c", 160.0, 8.0, 50.0, 60.0), ("d", 14.0, 90.0, 80.0, 40.0), ("f", 130.0, 95.0, 40.0, 40.0)]);
    pick(&mut e, "a b c d f");
    let s = eyes(&e);
    assert!(e.even(&s).is_none());
    let b = e.tidy_button(&s).unwrap().center();
    pull(&mut e, b, b, false);
    let s = eyes(&e);
    assert!(e.even(&s).is_some() && e.tidy_button(&s).is_none());
    assert_eq!((at(&e, "b").x, at(&e, "a").x), (at(&e, "f").x, at(&e, "d").x));
    // The room between the rows of a grid.
    let room = e.even(&s).unwrap().rooms().into_iter().find(|r| r.0 == Axis::Y).unwrap().1;
    let (was, m) = (at(&e, "d").y, room.center());
    pull(&mut e, m, (m.0, m.1 + 12.0), false);
    assert_eq!(at(&e, "d").y, was + 12.0)
}
