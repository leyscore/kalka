// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Shapes joined, flattened, and strokes made shapes.
mod eye;
use eye::*;
use kalka_doc::{Id, Name, name};
use kalka_edit::*;
use kalka_vector::Join;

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
/// Two squares that cross by half, a red one under a blue one.
fn two() -> Editor {
    let one = "position: absolute; width: 100px; height: 100px";
    page(&format!("<div data-kalka-id=\"a\" style=\"position: relative; width: 400px; height: 300px\"><div data-kalka-id=\"b\" style=\"{one}; left: 20px; top: 30px; background-color: #ff0000\"></div><div data-kalka-id=\"c\" style=\"{one}; left: 70px; top: 30px; background-color: #0000ff\"></div></div>"))
}
fn id(e: &Editor, k: &str) -> Id {
    e.doc.by_kalka_id(k).unwrap_or_else(|| panic!("no {k}"))
}
fn pick(e: &mut Editor, all: &[&str]) {
    let v: Vec<Id> = all.iter().map(|k| id(e, k)).collect();
    e.pick(v)
}
fn css(e: &Editor, id: Id) -> [String; 4] {
    ["left", "top", "width", "height"].map(|n| e.doc.style(id, n).trim_end_matches("px").to_string())
}
fn drawing(e: &Editor, id: Id) -> Id {
    e.doc.children(id).find(|k| e.doc.node(*k).tag() == "path").unwrap()
}
fn said(e: &Editor, id: Id, n: &str) -> String {
    e.doc.attr(drawing(e, id), Name::of(n)).into()
}
fn nudge(e: &mut Editor, k: &str, dx: f32) {
    pick(e, &[k]);
    e.nudge(&eyes(e), dx, 0.0)
}
fn joined(how: Join) -> (Editor, Id) {
    let mut e = two();
    pick(&mut e, &["c", "b"]);
    e.join(&eyes(&e), how);
    let u = e.one().unwrap();
    (e, u)
}

#[test]
fn a_joined_shape_keeps_its_layers_and_follows_them() {
    let before = two();
    let before = before.doc.outer_html(id(&before, "a"));
    let (mut e, u) = joined(Join::Union);
    assert!(e.doc.is_joined(u) && e.doc.layers(u).count() == 2);
    assert_eq!((css(&e, u), said(&e, u, "fill"), e.doc.layer_name(u)), (["20", "30", "150", "100"].map(String::from), "#0000ff".into(), "Union".into()));
    // One of them moves: the box and the drawing follow, the other stays where it was.
    nudge(&mut e, "c", 30.0);
    assert_eq!(css(&e, u), ["20", "30", "180", "100"]);
    nudge(&mut e, "b", 10.0);
    assert_eq!((css(&e, u), css(&e, id(&e, "b"))), (["30", "30", "170", "100"].map(String::from), ["0", "0", "100", "100"].map(String::from)));
    assert_eq!(eyes(&e).frame_of(&e.doc, id(&e, "c")).unwrap().r.x, 100.0);
    e.pick([u]);
    e.join(&eyes(&e), Join::Intersect);
    assert_eq!((css(&e, u), e.doc.layer_name(u)), (["100", "30", "30", "100"].map(String::from), "Intersect".into()));
    while e.undo().is_some() {}
    assert_eq!(e.doc.outer_html(id(&e, "a")), before)
}

#[test]
fn a_layer_of_a_joined_shape_is_dragged_without_moving_the_others() {
    let (mut e, u) = joined(Join::Union);
    let keys = Press { x: 0.0, y: 0.0, shift: false, alt: false, cmd: true, clicks: 1, pan: false };
    let s = eyes(&e);
    let at = |x: f32, y: f32| Press { x, y, ..keys };
    // With Cmd the one under the pointer is taken, though nothing paints it.
    e.press(&s, at(30.0, 80.0));
    assert_eq!(e.picked(), [id(&e, "b")]);
    e.drag(&s, at(20.0, 80.0));
    assert_eq!((css(&e, u), said(&e, u, "d").starts_with("M-10")), (["20", "30", "150", "100"].map(String::from), true), "{}", said(&e, u, "d"));
    let s = eyes(&e);
    e.drag(&s, at(10.0, 80.0));
    e.release(&s, at(10.0, 80.0));
    assert_eq!(css(&e, u), ["0", "30", "170", "100"]);
    assert_eq!((e.doc.parent(id(&e, "b")), css(&e, id(&e, "c"))), (Some(u), ["70", "0", "100", "100"].map(String::from)));
    assert_eq!(e.doc.attr(u, Name::of("viewBox")), "0 0 170 100")
}

#[test]
fn a_joined_shape_is_resized_with_its_layers_and_comes_apart() {
    let (mut e, u) = joined(Join::Subtract);
    assert_eq!((said(&e, u, "fill"), css(&e, u)), ("#ff0000".into(), ["20", "30", "50", "100"].map(String::from)));
    e.doc.set_styles(u, &[("width", "100px"), ("height", "50px")]);
    assert_eq!((css(&e, id(&e, "b")), css(&e, id(&e, "c"))), (["0", "0", "200", "50"].map(String::from), ["100", "0", "200", "50"].map(String::from)));
    assert_eq!((e.doc.attr(u, Name::of("viewBox")), said(&e, u, "d").as_str()), ("0 0 100 50", "M0 0L100 0L100 50L0 50Z"));
    e.pick([u]);
    e.ungroup(&eyes(&e));
    let board = id(&e, "a");
    assert_eq!(e.doc.layers(board).collect::<Vec<_>>(), [id(&e, "b"), id(&e, "c")]);
    assert_eq!(css(&e, id(&e, "c")), ["120", "30", "200", "50"])
}

#[test]
fn the_file_keeps_the_layers_beside_the_shape() {
    let (e, _) = joined(Join::Exclude);
    let html = e.doc.outer_html(id(&e, "a"));
    assert!(html.contains("</svg>\n  <template data-kalka-children-of=\"") && html.contains("\"EXCLUDE\""), "{html}");
    let mut again = page(&html);
    let u = again.doc.parent(id(&again, "b")).unwrap();
    assert!(again.doc.is_joined(u) && again.doc.layers(u).count() == 2 && again.doc.children(id(&again, "a")).count() == 1);
    assert_eq!(again.doc.outer_html(id(&again, "a")).trim(), html.trim());
    nudge(&mut again, "b", -20.0);
    assert_eq!(css(&again, u)[2], "170");
    // Without its layers it is nothing.
    pick(&mut again, &["b", "c"]);
    again.delete(&eyes(&again));
    assert!(again.doc.layers(id(&again, "a")).next().is_none())
}

#[test]
fn joined_shapes_are_joined_in_turn() {
    let (mut e, u) = joined(Join::Subtract);
    let board = id(&e, "a");
    let circle = e.doc.create("div");
    e.doc.set_attr(circle, name::STYLE, "position: absolute; left: 20px; top: 130px; width: 50px; height: 50px; border-radius: 50%; background: linear-gradient(red, blue)");
    e.doc.insert(circle, board, kalka_doc::NONE);
    e.pick([u, circle]);
    e.join(&eyes(&e), Join::Union);
    let all = e.one().unwrap();
    assert_eq!((css(&e, all), e.doc.parent(u)), (["20", "30", "50", "150"].map(String::from), Some(all)));
    assert!(e.doc.attr(all, name::KALKA_PROPS).contains("GRADIENT_LINEAR"));
    // What is taken away goes: the inner one grows, and so does the outer one.
    nudge(&mut e, "c", 20.0);
    assert_eq!((css(&e, u)[2].clone(), css(&e, all)[2].clone()), ("70".into(), "70".into()))
}

#[test]
fn layers_are_flattened_in_the_place_of_the_lowest() {
    let mut e = two();
    pick(&mut e, &["b", "c"]);
    e.flatten(&eyes(&e), "Flatten");
    let v = e.one().unwrap();
    assert_eq!((css(&e, v), said(&e, v, "fill"), e.doc.layers(id(&e, "a")).count()), (["20", "30", "150", "100"].map(String::from), "#ff0000".into(), 1));
    assert!(has_points(&e.doc, v) && !e.can_flatten());
    // A star becomes the path it draws, and keeps its line.
    let mut e = page("<div data-kalka-id=a style='position: relative; width: 400px; height: 300px'><svg data-kalka-id=s data-kalka-name=Mine data-kalka-type=star viewBox='0 0 100 100' style='position: absolute; left: 10px; top: 10px; width: 100px; height: 100px'><polygon points='50,0 100,100 0,100' fill='#00ff00' stroke='#000000' stroke-width='4'></polygon></svg></div>");
    pick(&mut e, &["s"]);
    e.flatten(&eyes(&e), "Flatten");
    let v = e.one().unwrap();
    assert_eq!((e.doc.layer_name(v), css(&e, v), said(&e, v, "stroke"), said(&e, v, "stroke-width")), ("Mine".into(), ["10", "10", "100", "100"].map(String::from), "#000000".into(), "4".into()));
    assert_eq!(said(&e, v, "d"), "M50 0L100 100L0 100Z")
}

#[test]
fn a_stroke_becomes_a_shape() {
    let mut e = page("<div data-kalka-id=a style='position: relative; width: 400px; height: 300px'><div data-kalka-id=b style='position: absolute; left: 50px; top: 50px; width: 100px; height: 60px; background-color: #ffffff; outline: 10px solid #0000ff'></div></div>");
    pick(&mut e, &["b"]);
    assert!(e.can_outline_stroke());
    e.outline_stroke(&eyes(&e));
    let v = e.one().unwrap();
    // It stood around the box.
    assert_eq!((css(&e, v), said(&e, v, "fill")), (["40", "40", "120", "80"].map(String::from), "#0000ff".into()));
    assert_eq!(said(&e, v, "d").matches('Z').count(), 2);
    assert!(!e.can_outline_stroke())
}

#[test]
fn a_path_goes_around_another() {
    let mut e = two();
    pick(&mut e, &["b"]);
    e.offset_path(&eyes(&e), 10.0, kalka_vector::Corner::Miter);
    let v = e.one().unwrap();
    assert_eq!((css(&e, v), e.doc.prev(v), said(&e, v, "fill")), (["10", "20", "120", "120"].map(String::from), Some(id(&e, "b")), "#ff0000".into()));
    e.reverse(&eyes(&e));
    assert_eq!(css(&e, v), ["10", "20", "120", "120"]);
    pick(&mut e, &["b"]);
    let before = e.doc.steps();
    // Nothing is left of it.
    e.offset_path(&eyes(&e), -60.0, kalka_vector::Corner::Miter);
    assert_eq!(e.doc.steps(), before)
}

#[test]
fn a_turned_joined_shape_stays_where_it_is_when_a_layer_moves() {
    let (mut e, u) = joined(Join::Union);
    e.pick([u]);
    e.turn_by(&eyes(&e), 90.0);
    let at = |e: &Editor| eyes(e).frame_of(&e.doc, id(e, "c")).unwrap().center();
    let was = at(&e);
    // The arrows follow the axes of what holds the layer.
    pick(&mut e, &["b"]);
    e.nudge(&eyes(&e), 0.0, -40.0);
    assert!(was.dist(at(&e)) < 0.05, "{was:?} {:?}", at(&e));
    assert_eq!(css(&e, u)[2..], ["150", "140"])
}
