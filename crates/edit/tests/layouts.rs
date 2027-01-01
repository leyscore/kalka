// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Moving, sizing and nesting layers, with an eye that lays out rows and columns as a browser does.
mod eye;
use eye::*;
use kalka_doc::{Id, name};
use kalka_edit::*;
use kalka_gfx::Rect;

/// A page from its HTML; layers are found by their `id`.
fn page(html: &str) -> Editor {
    let mut d = kalka_doc::Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(html, body);
    d.start_history();
    let mut e = Editor::new(d);
    e.view = (2000.0, 2000.0);
    // Off, so that the other tests say to the point where a layer goes.
    e.habits.objects = false;
    e
}
fn id(e: &Editor, n: &str) -> Id {
    e.doc.walk(e.body()).find(|i| e.doc.node(*i).attrs().iter().any(|a| a.name.text() == "id" && &*a.value == n)).unwrap_or_else(|| panic!("no {n}"))
}
fn at(e: &Editor, n: &str) -> Rect {
    BLIND.rect_of(&e.doc, id(e, n)).unwrap()
}
fn inside(e: &Editor, n: &str) -> String {
    e.doc.layers(id(e, n)).map(|c| e.doc.node(c).attrs().iter().find(|a| a.name.text() == "id").map_or("?".into(), |a| a.value.to_string())).collect::<Vec<_>>().join(" ")
}
fn css(e: &Editor, n: &str) -> String {
    e.doc.attr(id(e, n), name::STYLE).into()
}
fn drag(e: &mut Editor, n: &str, to: (f32, f32)) {
    drag_with(e, n, to, Press::default())
}
fn drag_with(e: &mut Editor, n: &str, to: (f32, f32), keys: Press) {
    let c = at(e, n).center();
    e.pick([id(e, n)]);
    let p = |x: f32, y: f32| Press { x, y, clicks: 1, ..keys };
    // Pressed without the keys: ⌘ would pick what is deeper.
    e.press(&eyes(e), Press { x: c.0, y: c.1, clicks: 1, ..Press::default() });
    for k in [0.3, 0.7, 1.0] {
        e.drag(&eyes(e), p(c.0 + (to.0 - c.0) * k, c.1 + (to.1 - c.1) * k))
    }
}
fn drop(e: &mut Editor) {
    e.release(&eyes(e), Press::default())
}

const ROW: &str = "<div id=board style='position: relative; width: 600px; height: 400px'>\
<div id=row style='position: absolute; left: 20px; top: 20px; display: flex; flex-direction: row; gap: 10px; padding: 10px'>\
<div id=a data-kalka-type=rectangle style='width: 50px; height: 40px'></div><div id=b data-kalka-type=rectangle style='width: 50px; height: 40px'></div><div id=c data-kalka-type=rectangle style='width: 50px; height: 40px'></div></div>\
<div id=free style='position: absolute; left: 300px; top: 200px; width: 200px; height: 150px'></div></div>";

#[test]
fn a_laid_out_layer_changes_places_in_its_frame() {
    let mut e = page(ROW);
    assert_eq!(at(&e, "c"), Rect::new(150.0, 30.0, 50.0, 40.0));
    drag(&mut e, "a", (146.0, 55.0));
    // Nothing else moves while it is carried, and a line shows where it goes: between b and c.
    assert_eq!(at(&e, "b").x, 90.0);
    assert_eq!(at(&e, "a").center(), (146.0, 55.0));
    let Some(Shape::Landing(l)) = e.shape() else { panic!("no line") };
    assert_eq!((l.line.0.x, l.line.1.x), (145.0, 145.0));
    drop(&mut e);
    assert_eq!(inside(&e, "row"), "b a c");
    assert_eq!(css(&e, "a"), "width: 50px; height: 40px");
    e.undo();
    assert_eq!(inside(&e, "row"), "a b c");
    assert_eq!(e.doc.can_undo(), false);
}

#[test]
fn a_layer_let_go_where_it_was_leaves_nothing_to_undo() {
    let mut e = page(ROW);
    drag(&mut e, "b", (120.0, 56.0));
    drop(&mut e);
    assert_eq!(inside(&e, "row"), "a b c");
    assert!(!e.doc.can_undo());
}

#[test]
fn a_layer_goes_out_of_its_frame_and_into_another() {
    let mut e = page(ROW);
    drag(&mut e, "a", (400.0, 300.0));
    drop(&mut e);
    assert_eq!((inside(&e, "row"), inside(&e, "free")), ("b c".into(), "a".into()));
    assert_eq!(at(&e, "a"), Rect::new(375.0, 280.0, 50.0, 40.0));
    // And back in the row, at its start.
    drag(&mut e, "a", (32.0, 50.0));
    assert!(matches!(e.shape(), Some(Shape::Landing(_))));
    drop(&mut e);
    assert_eq!(inside(&e, "row"), "a b c");
    assert_eq!(css(&e, "a"), "width: 50px; height: 40px");
    // Out on the canvas it is an artboard.
    drag(&mut e, "a", (900.0, 700.0));
    drop(&mut e);
    assert!(e.doc.is_artboard(id(&e, "a")));
    assert_eq!(at(&e, "a"), Rect::new(875.0, 680.0, 50.0, 40.0));
}

#[test]
fn command_leaves_the_layout_alone() {
    let mut e = page(ROW);
    drag_with(&mut e, "c", (60.0, 60.0), Press { cmd: true, ..Press::default() });
    assert_eq!(e.shape(), None);
    drop(&mut e);
    assert_eq!(inside(&e, "row"), "a b c");
    assert_eq!(at(&e, "c"), Rect::new(35.0, 40.0, 50.0, 40.0));
    assert!(floats(&e.doc, id(&e, "c")));
}

#[test]
fn a_copy_of_a_laid_out_layer_lands_beside_it() {
    let mut e = page(ROW);
    drag_with(&mut e, "a", (205.0, 50.0), Press { alt: true, ..Press::default() });
    drop(&mut e);
    assert_eq!(inside(&e, "row"), "a b c a");
    assert_eq!(e.picked().len(), 1);
    e.undo();
    assert_eq!(inside(&e, "row"), "a b c");
}

#[test]
fn esc_puts_a_carried_layer_back() {
    let mut e = page(ROW);
    let before = css(&e, "a");
    drag(&mut e, "a", (400.0, 300.0));
    e.stop();
    assert_eq!((inside(&e, "row"), css(&e, "a")), ("a b c".into(), before));
}

#[test]
fn the_keys_put_a_laid_out_layer_further() {
    let mut e = page(ROW);
    e.pick([id(&e, "a")]);
    e.nudge(&BLIND, 1.0, 0.0);
    assert_eq!(inside(&e, "row"), "b a c");
    e.nudge(&BLIND, 0.0, 1.0);
    assert_eq!(inside(&e, "row"), "b a c");
    e.pick([id(&e, "free")]);
    e.nudge(&BLIND, 0.0, 10.0);
    e.nudge(&BLIND, -1.0, 0.0);
    assert_eq!(at(&e, "free"), Rect::new(299.0, 210.0, 200.0, 150.0));
}

#[test]
fn a_layer_moves_the_way_it_is_held() {
    let mut e = page("<div id=board style='position: relative; width: 400px; height: 300px'>\
<div id=end style='position: absolute; right: 20px; bottom: 30px; width: 50px; height: 40px'></div>\
<div id=mid style='position: absolute; left: calc(50% - 25px); top: 25%; width: 50px; height: 40px'></div>\
<div id=both style='position: absolute; left: 20px; right: 30px; top: 200px; height: 20px'></div></div>");
    drag(&mut e, "end", (300.0, 100.0));
    drop(&mut e);
    assert_eq!(css(&e, "end"), "position: absolute; right: 75px; bottom: 180px; width: 50px; height: 40px");
    drag(&mut e, "mid", (210.0, 125.0));
    drop(&mut e);
    assert_eq!(css(&e, "mid"), "position: absolute; left: calc(50% - 15px); top: 35%; width: 50px; height: 40px");
    let was = at(&e, "both");
    e.pick([id(&e, "both")]);
    let eye = eyes(&e);
    e.press(&eye, Press { x: was.right(), y: 210.0, clicks: 1, ..Press::default() });
    e.drag(&eye, Press { x: was.right() - 40.0, y: 210.0, ..Press::default() });
    drop(&mut e);
    assert_eq!(css(&e, "both"), "position: absolute; left: 20px; right: 70px; top: 200px; height: 20px");
    // Another way of holding it does not move it.
    let was = at(&e, "end");
    for p in [Pin::Start, Pin::Middle, Pin::Both, Pin::Scale, Pin::End] {
        e.set_pin(&BLIND, id(&e, "end"), Axis::X, p);
        assert_eq!(pin_of(&e.doc, id(&e, "end"), Axis::X), p);
        assert_eq!(at(&e, "end"), was, "{p:?}")
    }
}

#[test]
fn a_laid_out_layer_is_given_a_size() {
    let mut e = page(ROW);
    e.doc.set_style(id(&e, "b"), "flex", "1 1 0");
    e.pick([id(&e, "b")]);
    let r = at(&e, "b");
    let eye = eyes(&e);
    assert_eq!(e.grip_at(&eye, r.right(), r.center().1), Some(Grip(1, 0)));
    e.press(&eye, Press { x: r.right(), y: r.center().1, clicks: 1, ..Press::default() });
    e.drag(&eye, Press { x: r.right() + 30.0, y: r.center().1, ..Press::default() });
    drop(&mut e);
    assert_eq!(sizing_of(&e.doc, id(&e, "b"), Axis::X), Sizing::Fixed);
    assert_eq!(at(&e, "b").w, r.w + 30.0);
    assert!(!floats(&e.doc, id(&e, "b")));
}

const LOOSE: &str = "<div id=board style='position: relative; width: 600px; height: 400px'>\
<div id=c style='position: absolute; left: 150px; top: 60px; width: 30px; height: 20px'></div>\
<div id=a style='position: absolute; left: 40px; top: 50px; width: 40px; height: 40px'></div>\
<div id=b style='position: absolute; left: 90px; top: 55px; width: 50px; height: 30px'></div></div>";

#[test]
fn auto_layout_reads_where_layers_stand() {
    let mut e = page(LOOSE);
    let was = ["a", "b", "c"].map(|n| at(&e, n));
    e.pick(["a", "b", "c"].map(|n| id(&e, n)));
    e.auto_layout(&BLIND);
    let frame = e.one().unwrap();
    assert_eq!(flow_of(&e.doc, frame), Flow::Row);
    assert_eq!(gaps_of(&e.doc, frame), (10.0, 10.0));
    assert_eq!(e.doc.layer_name(frame), "Frame 1");
    assert_eq!(["a", "b", "c"].map(|n| at(&e, n)), was);
    // Taken away again, they stand where they stood.
    e.set_flow(&BLIND, frame, Flow::Free);
    assert_eq!(["a", "b", "c"].map(|n| at(&e, n)), was);
    assert!(["a", "b", "c"].iter().all(|n| floats(&e.doc, id(&e, n))));
    e.undo();
    e.undo();
    assert_eq!(inside(&e, "board"), "c a b");
}

#[test]
fn a_group_fits_what_it_holds() {
    let mut e = page(LOOSE);
    e.pick(["a", "b"].map(|n| id(&e, n)));
    e.group(&BLIND);
    let g = e.one().unwrap();
    assert_eq!(BLIND.rect_of(&e.doc, g), Some(Rect::new(40.0, 50.0, 100.0, 40.0)));
    assert_eq!((at(&e, "a").x, at(&e, "b").x), (40.0, 90.0));
    // One moved out of its edge: the group follows, the other stays.
    drag(&mut e, "b", (300.0, 170.0));
    drop(&mut e);
    assert_eq!(e.doc.parent(id(&e, "b")), Some(g));
    assert_eq!(at(&e, "a"), Rect::new(40.0, 50.0, 40.0, 40.0));
    assert_eq!(at(&e, "b"), Rect::new(275.0, 155.0, 50.0, 30.0));
    assert_eq!(BLIND.rect_of(&e.doc, g), Some(Rect::new(40.0, 50.0, 285.0, 135.0)));
    // Pulled twice as large, so is what it holds.
    e.pick([g]);
    let eye = eyes(&e);
    e.press(&eye, Press { x: 325.0, y: 185.0, clicks: 1, ..Press::default() });
    e.drag(&eye, Press { x: 610.0, y: 320.0, ..Press::default() });
    drop(&mut e);
    assert_eq!(at(&e, "b"), Rect::new(510.0, 260.0, 100.0, 60.0));
    e.undo();
    e.ungroup(&BLIND);
    assert_eq!(inside(&e, "board"), "c a b");
    assert_eq!(at(&e, "b"), Rect::new(275.0, 155.0, 50.0, 30.0));
    assert_eq!(e.picked().len(), 2);
    // The last one out takes the group away.
    e.undo();
    e.pick([id(&e, "a")]);
    e.delete(&BLIND);
    e.pick([id(&e, "b")]);
    e.delete(&BLIND);
    assert_eq!(inside(&e, "board"), "c");
}

#[test]
fn a_turned_layer_keeps_its_box() {
    let mut e = page(LOOSE);
    let a = id(&e, "a");
    e.pick([a]);
    e.turn_by(&BLIND, 90.0);
    assert_eq!(turn_of(&e.doc, a), 90.0);
    let f = BLIND.frame_of(&e.doc, a).unwrap();
    assert_eq!(f.r, Rect::new(40.0, 50.0, 40.0, 40.0));
    // Two turned together go about the middle of both.
    e.undo();
    e.pick(["a", "b"].map(|n| id(&e, n)));
    e.turn_by(&BLIND, 180.0);
    assert_eq!((at(&e, "a").x, at(&e, "b").x), (100.0, 40.0));
    e.undo();
    e.flip(&BLIND, true);
    assert_eq!((at(&e, "a").x, at(&e, "b").x), (100.0, 40.0));
    e.flip(&BLIND, true);
    assert_eq!((at(&e, "a").x, at(&e, "b").x), (40.0, 90.0));
}

#[test]
fn a_new_frame_takes_what_it_covers() {
    let mut e = page(LOOSE);
    e.tool = Tool::Frame;
    let eye = eyes(&e);
    e.press(&eye, Press { x: 30.0, y: 40.0, clicks: 1, ..Press::default() });
    e.drag(&eye, Press { x: 145.0, y: 100.0, ..Press::default() });
    drop(&mut e);
    let f = e.one().unwrap();
    assert_eq!(e.doc.layers(f).count(), 2);
    assert_eq!(at(&e, "a"), Rect::new(40.0, 50.0, 40.0, 40.0));
    // Drawn in a frame that lays out, a layer is one more in it.
    let mut e = page(ROW);
    e.tool = Tool::Rectangle;
    let eye = eyes(&e);
    e.press(&eye, Press { x: 86.0, y: 35.0, clicks: 1, ..Press::default() });
    e.drag(&eye, Press { x: 126.0, y: 65.0, ..Press::default() });
    drop(&mut e);
    assert_eq!(inside(&e, "row"), "a ? b c");
}

#[test]
fn the_list_of_layers_moves_them() {
    let mut e = page(ROW);
    let (row, free, body) = (id(&e, "row"), id(&e, "free"), e.body());
    // Among others, before itself: nothing changes.
    e.pick([id(&e, "b")]);
    assert!(e.move_layers(&BLIND, row, id(&e, "b")));
    assert!(!e.doc.can_undo());
    assert!(e.move_layers(&BLIND, row, id(&e, "a")));
    assert_eq!(inside(&e, "row"), "b a c");
    // In a frame that does not lay out, where it is seen; in one that does, where it is put.
    let was = at(&e, "b");
    assert!(e.move_layers(&BLIND, free, kalka_doc::NONE));
    assert_eq!((inside(&e, "free"), at(&e, "b")), ("b".into(), was));
    e.pick([free]);
    assert!(e.move_layers(&BLIND, row, id(&e, "a")));
    assert_eq!(inside(&e, "row"), "free a c");
    assert!(!floats(&e.doc, free));
    // Not in what it holds; and out on the canvas, an artboard.
    assert!(!e.move_layers(&BLIND, id(&e, "b"), kalka_doc::NONE));
    assert!(e.move_layers(&BLIND, body, kalka_doc::NONE));
    assert!(e.doc.is_artboard(free));
}

#[test]
fn a_layer_stops_where_it_lines_up() {
    let mut e = page(LOOSE);
    e.habits.objects = true;
    // A point from the left side of `b`, and at the height of nothing.
    let a = at(&e, "a");
    drag(&mut e, "a", (a.center().0 + 51.0, a.center().1 + 150.0));
    assert_eq!(at(&e, "a").x, 90.0);
    let Some(g) = e.lined_up().first().copied() else { panic!("no guide") };
    assert_eq!((g.from, g.to), ((90.0, 55.0), (90.0, 240.0)));
    drop(&mut e);
    assert!(e.lined_up().is_empty());
    // ⌘ lets it go anywhere.
    drag_with(&mut e, "a", (113.0, 220.0), Press { cmd: true, ..Press::default() });
    drop(&mut e);
    assert_eq!(at(&e, "a").x, 93.0);
    // A side that is pulled stops too.
    let r = at(&e, "a");
    let eye = eyes(&e);
    e.press(&eye, Press { x: r.right(), y: 220.0, clicks: 1, ..Press::default() });
    e.drag(&eye, Press { x: 178.0, y: 220.0, ..Press::default() });
    drop(&mut e);
    assert_eq!(at(&e, "a"), Rect::new(93.0, 200.0, 87.0, 40.0));
}

#[test]
fn layers_are_lined_up_and_spread() {
    let mut e = page(LOOSE);
    e.pick(["a", "b", "c"].map(|n| id(&e, n)));
    e.align(&BLIND, Axis::Y, Side::Middle);
    assert_eq!(["a", "b", "c"].map(|n| at(&e, n).center().1), [70.0; 3]);
    drag(&mut e, "c", (300.0, 70.0));
    drop(&mut e);
    e.pick(["a", "b", "c"].map(|n| id(&e, n)));
    e.distribute(&BLIND, Axis::X);
    let r = ["a", "b", "c"].map(|n| at(&e, n));
    assert!((r[1].x - r[0].right() - (r[2].x - r[1].right())).abs() <= 1.0, "{r:?}");
    // One alone goes to its frame.
    e.pick([id(&e, "a")]);
    e.align(&BLIND, Axis::X, Side::End);
    assert_eq!(at(&e, "a").right(), 600.0);
    // A grid someone made by eye.
    let mut e = page("<div id=board style='position: relative; width: 600px; height: 400px'>\
<div id=a style='position: absolute; left: 10px; top: 12px; width: 50px; height: 50px'></div><div id=b style='position: absolute; left: 81px; top: 9px; width: 60px; height: 50px'></div>\
<div id=c style='position: absolute; left: 13px; top: 80px; width: 40px; height: 50px'></div><div id=d style='position: absolute; left: 85px; top: 77px; width: 60px; height: 50px'></div></div>");
    e.pick(["a", "b", "c", "d"].map(|n| id(&e, n)));
    e.tidy_up(&BLIND);
    let r = ["a", "b", "c", "d"].map(|n| at(&e, n));
    assert_eq!((r[0].x, r[0].y, r[0].x, r[1].x), (r[2].x, r[1].y, 10.0, r[3].x));
    assert_eq!(r[2].y, r[3].y);
    assert_eq!(r[2].y - r[0].bottom(), 15.0);
}

#[test]
fn layers_are_copied_and_pasted() {
    let mut e = page(ROW);
    e.pick([id(&e, "free")]);
    let clips = e.copy(&BLIND).unwrap();
    // Pasted beside itself, where it is.
    assert!(e.paste(&BLIND, &clips, &clips.text, PasteTo::Usual));
    let new = e.one().unwrap();
    assert_eq!((BLIND.rect_of(&e.doc, new), e.doc.parent(new)), (Some(at(&e, "free")), Some(id(&e, "board"))));
    assert_ne!(e.doc.attr(new, name::KALKA_ID), e.doc.attr(id(&e, "free"), name::KALKA_ID));
    e.undo();
    // At a point; and in a frame that lays out, laid out.
    e.unpick();
    assert!(e.paste(&BLIND, &clips, "", PasteTo::Point(700.0, 50.0)));
    assert_eq!(e.one().map(|i| (e.doc.is_artboard(i), e.doc.place(i))), Some((true, (700.0, 50.0))));
    e.undo();
    e.pick([id(&e, "row")]);
    assert!(e.paste(&BLIND, &clips, &clips.text, PasteTo::Usual));
    assert_eq!(inside(&e, "row"), "a b c free");
    assert!(!floats(&e.doc, e.one().unwrap()));
    e.undo();
    // In the place of others.
    e.pick([id(&e, "b")]);
    assert!(e.paste(&BLIND, &clips, &clips.text, PasteTo::Replace));
    assert_eq!(inside(&e, "row"), "a free c");
    e.undo();
    // Cut and pasted, a layer is itself again.
    e.pick([id(&e, "a")]);
    e.doc.set_attr(id(&e, "a"), name::KALKA_ID, "mine");
    let cut = e.cut(&BLIND).unwrap();
    assert_eq!(inside(&e, "row"), "b c");
    assert!(e.paste(&BLIND, &cut, &cut.text, PasteTo::Usual));
    assert_eq!((inside(&e, "row"), css(&e, "a")), ("b c a".into(), "width: 50px; height: 40px".into()));
    assert_eq!(e.doc.attr(id(&e, "a"), name::KALKA_ID), "mine");
    // Words from elsewhere are a text, never markup.
    e.unpick();
    assert!(e.paste(&BLIND, &cut, "1 < 2 & more", PasteTo::Point(700.0, 0.0)));
    assert_eq!(e.doc.text_of(e.one().unwrap()), "1 < 2 & more");
}

#[test]
fn a_copy_goes_as_far_as_the_one_before() {
    let mut e = page(LOOSE);
    e.pick([id(&e, "a")]);
    e.duplicate(&BLIND);
    e.nudge(&BLIND, 60.0, 0.0);
    e.duplicate(&BLIND);
    assert_eq!(BLIND.rect_of(&e.doc, e.one().unwrap()), Some(Rect::new(160.0, 50.0, 40.0, 40.0)));
    e.pick([id(&e, "board")]);
    e.duplicate(&BLIND);
    assert_eq!(e.doc.layers(e.body()).count(), 2);
}

#[test]
fn a_look_goes_from_one_layer_to_another() {
    let mut e = page(LOOSE);
    e.doc.set_styles(id(&e, "a"), &[("background-color", "red"), ("color", "blue"), ("opacity", "0.5")]);
    e.doc.set_styles(id(&e, "b"), &[("border", "1px solid"), ("background-color", "green")]);
    e.pick([id(&e, "a")]);
    let look = e.copy_look().unwrap();
    e.pick([id(&e, "b")]);
    e.paste_look(&look);
    assert_eq!(css(&e, "b"), "position: absolute; left: 90px; top: 55px; width: 50px; height: 30px; background-color: red; color: blue; opacity: 0.5");
    e.pick_same(Same::Fill);
    assert_eq!(e.picked(), [id(&e, "a"), id(&e, "b")]);
    e.pick_inverse();
    assert_eq!(e.picked(), [id(&e, "c")]);
    e.pick_parent();
    assert_eq!(e.picked(), [id(&e, "board")]);
    e.pick_children();
    assert_eq!(e.picked().len(), 3);
}

#[test]
fn a_corner_turns_a_layer_and_steps_with_shift() {
    let mut e = page(LOOSE);
    e.pick([id(&e, "b")]);
    // Ten points out of its bottom right corner.
    let (from, c) = ((147.0, 92.0), at(&e, "b").center());
    let eye = eyes(&e);
    assert!(e.turns_at(&eye, from.0, from.1));
    assert!(!e.turns_at(&eye, c.0, c.1) && !e.turns_at(&eye, 200.0, 200.0));
    // A quarter: the arm goes from (x, y) to (-y, x).
    let arm = (from.0 - c.0, from.1 - c.1);
    let to = |shift| Press { x: c.0 - arm.1, y: c.1 + arm.0 + if shift { 3.0 } else { 0.0 }, shift, clicks: 1, ..Press::default() };
    e.press(&eye, Press { x: from.0, y: from.1, clicks: 1, ..Press::default() });
    e.drag(&eye, Press { x: from.0, y: from.1 + 9.0, ..Press::default() });
    e.drag(&eye, to(false));
    assert_eq!(e.shape(), Some(Shape::Turn(90.0)));
    e.drag(&eye, to(true));
    e.release(&eye, to(true));
    assert_eq!(turn_of(&e.doc, id(&e, "b")), 90.0);
    assert_eq!(at(&e, "b").center(), c);
    // The handle that turns follows it: on its right now.
    let (top, foot) = e.stalk(&eyes(&e)).unwrap();
    assert!((top.x - foot.x - 24.0).abs() < 0.1 && (top.y - foot.y).abs() < 0.1, "{top:?} {foot:?}");
    e.undo();
    assert_eq!(turn_of(&e.doc, id(&e, "b")), 0.0);
}

#[test]
fn the_scale_tool_grows_all_that_is_in_a_layer() {
    let mut e = page("<div id=board style='position: relative; width: 600px; height: 400px'>\
<div id=card style='position: absolute; left: 100px; top: 100px; width: 100px; height: 50px; padding: 10px; border: 1px solid red'><span id=words style='position: absolute; left: 10px; top: 5px; width: 40px; height: 20px; font-size: 12px'>Hi</span></div></div>");
    e.pick([id(&e, "card")]);
    e.tool = Tool::Scale;
    let eye = eyes(&e);
    // By its top left corner: the bottom right one stays.
    e.press(&eye, Press { x: 100.0, y: 100.0, clicks: 1, ..Press::default() });
    e.drag(&eye, Press { x: 0.0, y: 50.0, ..Press::default() });
    e.release(&eye, Press::default());
    assert_eq!(at(&e, "card"), Rect::new(0.0, 50.0, 200.0, 100.0));
    assert!(css(&e, "card").contains("padding: 20px; border: 2px solid red"), "{}", css(&e, "card"));
    assert_eq!(css(&e, "words"), "position: absolute; left: 20px; top: 10px; width: 80px; height: 40px; font-size: 24px");
    e.scale_by(&BLIND, 0.5);
    assert_eq!(at(&e, "card"), Rect::new(0.0, 50.0, 100.0, 50.0));
    e.undo();
    e.undo();
    assert_eq!(at(&e, "card"), Rect::new(100.0, 100.0, 100.0, 50.0));
}

#[test]
fn guides_and_layout_grids_stop_a_layer() {
    let mut e = page(LOOSE);
    let board = id(&e, "board");
    e.doc.set_attr(board, name::KALKA_PROPS, r#"{"guides":[{"id":"guide:1","axis":"x","position":300}],"layoutGrids":[{"pattern":"ROWS","alignment":"MIN","count":2,"sectionSize":100,"gutterSize":20,"offset":200}]}"#);
    e.find_marked();
    let c = at(&e, "a").center();
    // Its left side at 303, its top at 198: the guide stands at 300, the first row begins at 200.
    let to = (c.0 + 263.0, c.1 + 148.0);
    drag(&mut e, "a", to);
    assert_eq!(at(&e, "a"), Rect::new(300.0, 200.0, 40.0, 40.0));
    assert_eq!(e.lined_up().len(), 2);
    e.stop();
    e.habits.guides = false;
    e.habits.grids = false;
    drag(&mut e, "a", to);
    assert_eq!(at(&e, "a"), Rect::new(303.0, 198.0, 40.0, 40.0));
    e.stop();
    // Between two pixels when asked.
    e.habits.pixels = false;
    drag(&mut e, "a", (c.0 + 0.5, c.1 + 30.25));
    assert_eq!(at(&e, "a"), Rect::new(40.5, 80.25, 40.0, 40.0));
}

#[test]
fn a_layer_between_two_pixels_moves_by_less_than_one() {
    let mut e = page(LOOSE);
    let a = id(&e, "a");
    e.doc.set_style(a, "left", "10.37px");
    // Seen from near, where a hand can do that little.
    e.camera.zoom = 18.94;
    let mut go = |by: f32| {
        let c = at(&e, "a").center();
        e.pick([a]);
        let p = |x: f32| {
            let (x, y) = e.camera.to_view(x, c.1);
            Press { x, y, clicks: 1, ..Press::default() }
        };
        let (from, to) = (p(c.0), p(c.0 + by));
        e.press(&eyes(&e), from);
        e.drag(&eyes(&e), to);
        e.release(&eyes(&e), to);
        e.doc.style(a, "left").to_string()
    };
    assert_eq!(go(0.32), "10.69px");
    // The whole pixels hold it when it comes by, and take it once it goes farther than one.
    assert_eq!(go(0.28), "11px");
    assert_eq!(go(0.7), "12px");
    assert_eq!(go(3.2), "15px")
}

#[test]
fn copies_take_the_next_number_when_asked() {
    let mut e = page(LOOSE);
    e.doc.set_attr(id(&e, "a"), name::KALKA_NAME, "Card 4");
    e.pick([id(&e, "a")]);
    e.habits.number_copies = true;
    e.duplicate(&BLIND);
    assert_eq!(e.doc.attr(e.one().unwrap(), name::KALKA_NAME), "Card 5");
}

fn draw(e: &mut Editor, from: (f32, f32), to: (f32, f32)) {
    let p = |(x, y)| Press { x, y, clicks: 1, ..Press::default() };
    e.press(&eyes(e), p(from));
    e.drag(&eyes(e), p(to));
    e.release(&eyes(e), p(to))
}

#[test]
fn frames_groups_and_sections_become_one_another() {
    let mut e = page("<div id=board style='position: relative; width: 400px; height: 300px'><div id=f style='position: absolute; left: 10px; top: 20px; display: flex; gap: 10px; padding: 5px; background-color: #ff0000; border-radius: 4px'><i id=a style='width: 40px; height: 40px'></i><i id=b style='width: 40px; height: 40px'></i></div></div><section id=s style='position: relative; width: 50px; height: 50px'></section>");
    let (board, f, a, sec) = (id(&e, "board"), id(&e, "f"), id(&e, "a"), id(&e, "s"));
    let before = (at(&e, "a"), at(&e, "b"));
    assert_eq!([board, f, sec].map(|i| holder_of(&e.doc, i)), [Some(Holder::Frame), Some(Holder::Frame), Some(Holder::Section)]);
    assert!(!e.can_turn_into(f, Holder::Section) && !e.can_turn_into(sec, Holder::Group) && !e.can_turn_into(a, Holder::Group));
    let s = eyes(&e);
    e.turn_into(&s, f, Holder::Group);
    assert_eq!((at(&e, "a"), at(&e, "b")), before);
    assert_eq!(at(&e, "f"), Rect::new(15.0, 25.0, 90.0, 40.0));
    assert_eq!((holder_of(&e.doc, f), e.doc.style(f, "background-color"), e.doc.style(f, "border-radius")), (Some(Holder::Group), "", ""));
    let s = eyes(&e);
    e.turn_into(&s, f, Holder::Frame);
    assert_eq!((holder_of(&e.doc, f), at(&e, "a")), (Some(Holder::Frame), before.0));
    e.turn_into(&s, sec, Holder::Frame);
    assert_eq!(holder_of(&e.doc, sec), Some(Holder::Frame));
    e.undo();
    e.undo();
    e.undo();
    assert_eq!((holder_of(&e.doc, sec), e.doc.style(f, "display")), (Some(Holder::Section), "flex"));
}

#[test]
fn a_section_takes_the_screens_it_is_drawn_around() {
    let mut e = page("<div id=one style='position: relative; width: 100px; height: 100px'></div><div id=two style='position: relative; width: 100px; height: 100px'></div>");
    let (one, two) = (id(&e, "one"), id(&e, "two"));
    e.doc.set_place(two, 500.0, 0.0);
    e.tool = Tool::Section;
    draw(&mut e, (-20.0, -20.0), (150.0, 150.0));
    let s = e.one().unwrap();
    assert_eq!((holder_of(&e.doc, s), e.doc.parent(one), e.doc.is_artboard(two)), (Some(Holder::Section), Some(s), true));
    assert_eq!(at(&e, "one"), Rect::new(0.0, 0.0, 100.0, 100.0));
    // Over a screen, it stays on the canvas.
    e.tool = Tool::Section;
    draw(&mut e, (510.0, 10.0), (550.0, 50.0));
    assert!(e.doc.is_artboard(e.one().unwrap()));
}

#[test]
fn the_lowest_layer_masks_the_others() {
    let mut e = page("<div id=board style='position: relative; width: 400px; height: 300px'><div id=a data-kalka-type=ellipse style='position: absolute; left: 10px; top: 10px; width: 50px; height: 50px'></div><div id=b data-kalka-type=rectangle style='position: absolute; left: 30px; top: 20px; width: 80px; height: 80px'></div></div>");
    e.pick([id(&e, "b"), id(&e, "a")]);
    e.toggle_mask(&eyes(&e));
    let g = e.one().unwrap();
    assert!(e.is_group(g) && kalka_edit::is_mask(&e.doc, id(&e, "a")) && !kalka_edit::is_mask(&e.doc, id(&e, "b")));
    assert_eq!((e.doc.parent(id(&e, "b")), at(&e, "a")), (Some(g), Rect::new(10.0, 10.0, 50.0, 50.0)));
    e.pick([id(&e, "a")]);
    e.toggle_mask(&eyes(&e));
    assert!(!kalka_edit::is_mask(&e.doc, id(&e, "a")) && !e.doc.has_attr(id(&e, "a"), name::KALKA_PROPS));
    e.pick([id(&e, "board")]);
    assert!(!e.can_mask())
}

fn part<'a>(e: &'a Editor, of: Id, i: usize, attr: &str) -> &'a str {
    e.doc.attr(e.doc.children(of).nth(i).unwrap(), kalka_doc::Name::of(attr))
}
const ROOM: &str = "<div id=board style='position: relative; width: 600px; height: 400px'></div>";

#[test]
fn a_line_goes_from_where_it_is_pressed_to_where_it_is_let_go() {
    let mut e = page(ROOM);
    e.tool = Tool::Line;
    draw(&mut e, (100.0, 100.0), (200.0, 200.0));
    let l = e.one().unwrap();
    assert_eq!((e.doc.layer_name(l), regular_of(&e.doc, l), turn_of(&e.doc, l)), ("Line 1".into(), Some(Regular::Line), 45.0));
    let f = BLIND.frame_of(&e.doc, l).unwrap();
    assert!(f.at(0.0, 0.5).dist(kalka_vector::pt(100.0, 100.0)) < 1.0 && f.at(1.0, 0.5).dist(kalka_vector::pt(200.0, 200.0)) < 1.0, "{f:?}");
    assert_eq!((part(&e, l, 0, "x2"), e.doc.layers(l).count()), ("141.42", 0));
    // It is hit beside it, not from the box around it.
    assert_eq!((e.layer_at(&eyes(&e), 152.0, 150.0, false), e.layer_at(&eyes(&e), 190.0, 110.0, false)), (Some(l), Some(id(&e, "board"))));
    // One end goes, the other stays; Shift keeps to eighths of a turn.
    let p = |x: f32, y: f32, shift: bool| Press { x, y, clicks: 1, shift, ..Press::default() };
    e.press(&eyes(&e), p(200.0, 200.0, false));
    e.drag(&eyes(&e), p(300.0, 104.0, true));
    e.release(&eyes(&e), p(300.0, 104.0, true));
    let f = BLIND.frame_of(&e.doc, l).unwrap();
    assert!(f.at(0.0, 0.5).dist(kalka_vector::pt(100.0, 100.0)) < 1.0 && f.at(1.0, 0.5).dist(kalka_vector::pt(300.0, 100.0)) < 1.0, "{f:?}");
    assert_eq!(part(&e, l, 0, "x2"), "200");
    e.undo();
    assert_eq!(part(&e, l, 0, "x2"), "141.42");
    // A level line fills whole pixels.
    e.tool = Tool::Arrow;
    draw(&mut e, (10.0, 300.0), (110.0, 300.0));
    let a = e.one().unwrap();
    assert_eq!((BLIND.rect_of(&e.doc, a).unwrap(), part(&e, a, 1, "x2"), part(&e, a, 0, "y1")), (Rect::new(10.0, 300.0, 100.0, 1.0), "96.54", "0.5"));
    // Its head follows the thickness of its line.
    e.doc.begin("Thicker");
    for l in e.doc.children(a).collect::<Vec<_>>() {
        e.doc.set_attr(l, kalka_doc::Name::of("stroke-width"), "2")
    }
    e.doc.commit();
    assert_eq!(part(&e, a, 1, "x2"), "93.07")
}

#[test]
fn a_star_is_drawn_again_for_its_size() {
    let mut e = page(ROOM);
    e.tool = Tool::Polygon;
    draw(&mut e, (50.0, 50.0), (150.0, 150.0));
    let p = e.one().unwrap();
    assert!(part(&e, p, 0, "points").starts_with("50,0 93.3,75"));
    e.set_corners(4, None);
    assert_eq!(part(&e, p, 0, "points"), "50,0 100,50 50,100 0,50");
    // While its handle is pulled too.
    e.press(&eyes(&e), Press { x: 150.0, y: 150.0, clicks: 1, ..Press::default() });
    e.drag(&eyes(&e), Press { x: 250.0, y: 150.0, clicks: 1, ..Press::default() });
    assert_eq!(part(&e, p, 0, "points"), "100,0 200,50 100,100 0,50");
    e.stop();
    assert_eq!(part(&e, p, 0, "points"), "50,0 100,50 50,100 0,50");
    e.tool = Tool::Star;
    draw(&mut e, (200.0, 100.0), (300.0, 160.0));
    let s = e.one().unwrap();
    assert_eq!((part(&e, s, 0, "points").split(' ').count(), e.doc.attr(s, kalka_doc::Name::of("viewBox"))), (10, "0 0 100 60"));
    e.undo();
    e.undo();
    assert!(part(&e, p, 0, "points").starts_with("50,0 93.3,75"))
}


#[test]
fn a_click_out_of_a_mask_does_not_find_what_it_hides() {
    let mut e = page("<div id=board style='position: relative; width: 600px; height: 400px'>\
<div id=mask data-kalka-type=rectangle data-kalka-props='{\"isMask\":true}' style='position: absolute; left: 100px; top: 100px; width: 50px; height: 50px'></div>\
<div id=photo data-kalka-type=rectangle style='position: absolute; left: 0; top: 0; width: 300px; height: 300px'></div></div>");
    e.find_marked();
    let under = |e: &Editor, x: f32, y: f32| e.layer_at(&eyes(e), x, y, false);
    assert_eq!(under(&e, 120.0, 120.0), Some(id(&e, "photo")));
    assert_eq!(under(&e, 200.0, 200.0), Some(id(&e, "board")));
    e.doc.move_to(id(&e, "mask"), id(&e, "board"), kalka_doc::NONE);
    e.find_marked();
    assert_eq!(under(&e, 200.0, 200.0), Some(id(&e, "photo")));
}
#[test]
fn a_picture_takes_the_place_of_layers_of_a_row() {
    let mut e = page(ROW);
    e.pick([id(&e, "a"), id(&e, "b")]);
    let s = eyes(&e);
    assert!(e.can_rasterize());
    e.rasterize(&s, "../assets/images/x.png", Rect::new(30.0, 30.0, 110.0, 40.0));
    let one = e.one().unwrap();
    assert_eq!((inside(&e, "row").as_str(), e.doc.next(one)), ("? c", Some(id(&e, "c"))));
    assert_eq!((e.doc.style(one, "left"), e.doc.style(one, "width")), ("", "110px"));
    assert_eq!(at(&e, "c"), Rect::new(150.0, 30.0, 50.0, 40.0));
    // Layers of two parents, or one that is locked, stay.
    e.pick([id(&e, "c"), id(&e, "free")]);
    assert!(!e.can_rasterize());
    e.pick([id(&e, "c")]);
    e.lock(id(&e, "c"));
    e.pick([id(&e, "c")]);
    assert!(!e.can_rasterize())
}

const TABLE: &str = "<div id=board style='position: relative; width: 600px; height: 400px'><table id=t style='position: absolute; left: 20px; top: 20px; width: 200px; height: 80px'><tr id=r1><td id=c1 style='width: 80px; height: 30px'>a</td><td id=c2 style='width: 80px; height: 30px'>b</td></tr><tr id=r2><td id=c3 style='width: 80px; height: 30px'>c</td><td id=c4 style='width: 80px; height: 30px'>d</td></tr></table>\
<div id=free style='position: absolute; left: 300px; top: 200px; width: 200px; height: 150px'></div></div>";

fn table(e: &Editor) -> String {
    let t = kalka_element::read_table(&e.doc, id(e, "t")).unwrap();
    t.rows.iter().map(|r| r.cells.iter().map(|c| format!("{} ", e.doc.text_of(t.cells[*c].id))).collect::<String>()).collect::<Vec<_>>().join("/ ")
}

#[test]
fn cells_are_deleted_and_copied_with_their_row_or_their_column() {
    let mut e = page(TABLE);
    e.pick([id(&e, "c1"), id(&e, "c3")]);
    e.duplicate(&eyes(&e));
    assert_eq!(table(&e), "a a b / c c d ");
    e.pick([id(&e, "r2")]);
    e.duplicate(&eyes(&e));
    assert_eq!(table(&e), "a a b / c c d / c c d ");
    e.delete(&eyes(&e));
    e.pick([id(&e, "c1")]);
    e.delete(&eyes(&e));
    // A cell alone is emptied: the others keep their places.
    assert_eq!(table(&e), " a b / c c d ");
    e.doc.undo();
    assert_eq!(table(&e), "a a b / c c d ");
    let all: Vec<Id> = kalka_element::read_table(&e.doc, id(&e, "t")).unwrap().cells.iter().map(|c| c.id).collect();
    e.pick(all);
    e.delete(&eyes(&e));
    assert_eq!(inside(&e, "board"), "free")
}

#[test]
fn a_cell_takes_its_table_along_and_lets_nothing_in_beside_it() {
    let mut e = page(TABLE);
    drag(&mut e, "c1", (400.0, 280.0));
    drop(&mut e);
    assert_eq!((inside(&e, "free").as_str(), e.picked(), table(&e).as_str()), ("t", &[id(&e, "t")][..], "a b / c d "));
    // The order of cells is that of their columns: no key changes it for one row alone.
    e.pick([id(&e, "c1")]);
    e.order(Order::Front);
    e.nudge(&eyes(&e), 1.0, 0.0);
    e.group(&eyes(&e));
    assert_eq!(table(&e), "a b / c d ")
}

const HELD: &str = "<div id=board style='position: relative; width: 600px; height: 400px'>\
<div id=row style='position: absolute; left: 20px; top: 20px; display: flex; flex-direction: row; gap: 10px; padding: 10px; width: 300px; height: 60px'>\
<div id=one style='width: 50px; height: 40px'></div></div>\
<div id=free style='position: absolute; left: 20px; top: 120px; width: 400px; height: 200px'>\
<div id=card style='position: absolute; left: 10px; top: 10px; width: 80px; height: 60px'><div><div id=dot style='position: absolute; left: 4px; top: 4px; width: 8px; height: 8px'></div></div></div>\
<div id=plain style='position: absolute; left: 110px; top: 10px; width: 80px; height: 60px'></div></div></div>";

/// What stands freely in a layer counts from it: it must not lose that when a frame lays it out.
#[test]
fn a_layer_laid_out_goes_on_holding_what_stands_in_it() {
    let position = |e: &Editor, n: &str| e.doc.style(id(e, n), "position").to_string();
    for to in [Flow::Grid, Flow::Row, Flow::Column] {
        let mut e = page(HELD);
        let free = id(&e, "free");
        e.set_flow(&BLIND, free, to);
        assert_eq!((position(&e, "card"), position(&e, "plain")), ("relative".into(), String::new()), "{to:?}");
        assert_eq!(e.doc.style(id(&e, "card"), "left"), "");
    }
    // Carried in a row.
    let mut e = page(HELD);
    drag(&mut e, "card", (200.0, 50.0));
    drop(&mut e);
    assert_eq!(inside(&e, "row"), "one card");
    assert_eq!(position(&e, "card"), "relative");
    // Put back among those its frame lays out.
    let mut e = page(HELD);
    let (row, card) = (id(&e, "row"), id(&e, "card"));
    e.doc.move_to(card, row, kalka_doc::NONE);
    e.ignore_layout(&BLIND, card, false);
    assert_eq!((position(&e, "card"), flow_around(&e.doc, card)), ("relative".into(), Flow::Row));
}
