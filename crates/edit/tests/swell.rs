// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Strokes of several widths, brushes, and shapes built of the regions of others.
mod eye;
use eye::*;
use kalka_doc::{Id, Name, name};
use kalka_edit::*;
use kalka_gfx::Rect;
use kalka_vector::{Brush, Path, Profile, Tip};

fn page(inside: &str) -> Editor {
    let mut d = kalka_doc::Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(&format!("<div id=board style='position: relative; width: 600px; height: 400px'>{inside}</div>"), body);
    d.start_history();
    let mut e = Editor::new(d);
    e.view = (2000.0, 2000.0);
    e
}
fn id(e: &Editor, n: &str) -> Id {
    e.doc.walk(e.body()).find(|i| e.doc.node(*i).attrs().iter().any(|a| a.name.text() == "id" && &*a.value == n)).unwrap_or_else(|| panic!("no {n}"))
}
fn at(e: &Editor, i: Id) -> Rect {
    BLIND.rect_of(&e.doc, i).unwrap()
}
fn pull(e: &mut Editor, from: (f32, f32), to: (f32, f32), alt: bool) {
    let p = |(x, y): (f32, f32)| Press { x, y, alt, clicks: 1, ..Press::default() };
    e.follow_regions(&eyes(e));
    e.press(&eyes(e), p(from));
    if from != to {
        e.drag(&eyes(e), p(((from.0 + to.0) / 2.0, (from.1 + to.1) / 2.0)));
        e.drag(&eyes(e), p(to))
    }
    e.release(&eyes(e), p(to));
    e.follow_regions(&eyes(e))
}
/// What the stroke covers, from the corner of the layer.
fn cover(e: &Editor, i: Id) -> Option<Path> {
    let k = e.doc.children(i).find(|k| e.doc.has_attr(*k, name::KALKA_SWELL))?;
    Some(Path::read(e.doc.attr(k, Name::of("d"))))
}
fn html(e: &Editor, i: Id) -> String {
    e.doc.outer_html(i)
}

const LINE: &str = "<svg id=v viewBox='0 0 100 1' style='position: absolute; left: 50px; top: 100px; width: 100px; height: 1px; overflow: visible'><path d='M0 0L100 0' fill='none' stroke='#ff0000' stroke-width='10'></path></svg>";

#[test]
fn a_stroke_is_made_wider_at_a_place_and_plain_again() {
    let mut e = page(LINE);
    let v = id(&e, "v");
    let was = html(&e, v);
    e.tool = Tool::Width;
    // A click picks the vector, then a press on its stroke tells a width.
    pull(&mut e, (100.0, 100.0), (100.0, 100.0), false);
    assert_eq!((e.one(), widths_of(&e.doc, v).len()), (Some(v), 0));
    pull(&mut e, (100.0, 100.0), (100.0, 120.0), false);
    let w = widths_of(&e.doc, v);
    assert_eq!((w.len(), w[1].at, w[1].left, w[1].right), (3, 0.5, 2.0, 2.0));
    let b = cover(&e, v).unwrap().bounds().unwrap();
    assert!((b.max.y - 20.0).abs() < 0.2 && (b.min.y + 20.0).abs() < 0.2, "{b:?}");
    assert_eq!(e.width_marks(&eyes(&e)).len(), 3);
    // The official app finds what it draws from.
    let props = e.doc.attr(v, name::KALKA_PROPS).to_string();
    assert!(props.contains("\"x\":100") && props.contains("\"weight\":10") && props.contains("\"fills\":[]"), "{props}");
    // One edge alone, then its place along the path.
    pull(&mut e, (100.0, 120.0), (100.0, 105.0), true);
    assert_eq!({ let w = widths_of(&e.doc, v)[1]; (w.left, w.right) }, (2.0, 0.5));
    pull(&mut e, (100.0, 100.0), (75.0, 100.0), false);
    assert_eq!(widths_of(&e.doc, v)[1].at, 0.25);
    assert_eq!(e.doc.steps(), 3);
    e.delete(&eyes(&e));
    assert!(cover(&e, v).is_none() && e.doc.has(v));
    assert_eq!(html(&e, v), was);
    for _ in 0..4 {
        e.undo();
    }
    assert_eq!((html(&e, v), e.doc.can_undo()), (was, false))
}
#[test]
fn a_brush_follows_its_path_its_colour_and_its_size() {
    let mut e = page(LINE);
    let v = id(&e, "v");
    e.pick([v]);
    e.set_brush(Some(Brush::new(Tip::Dots)));
    assert_eq!((brush_of(&e.doc, v), cover(&e, v).unwrap().loops.len()), (Some(Brush::new(Tip::Dots)), 7));
    e.set_brush(Some(Brush { gap: 3.0, ..Brush::new(Tip::Dots) }));
    assert_eq!(cover(&e, v).unwrap().loops.len(), 3);
    e.set_profile(Profile::Eye);
    assert_eq!(Profile::of(&widths_of(&e.doc, v)), Some(Profile::Eye));
    // Its line painted anew, the cover is too; the fill leaves it alone.
    let rules = kalka_style::Rules::default();
    let mut line = kalka_style::stroke::strokes(kalka_style::Said::of(&e.doc), v);
    assert_eq!((line.list.len(), line.list[0].weight), (1, 10.0));
    line.list[0].weight = 20.0;
    line.list[0].paint = kalka_style::Fill::solid(kalka_style::Rgba::parse("#0000ff").unwrap());
    e.doc.begin("Paint");
    kalka_style::stroke::set_strokes(&mut e.doc, &rules, v, &line);
    kalka_style::paint::set_fills(&mut e.doc, &rules, v, &[kalka_style::Fill::solid(kalka_style::Rgba::WHITE)], (1.0, 1.0), &mut |_| String::new());
    e.doc.commit();
    let k = e.doc.children(v).find(|k| e.doc.has_attr(*k, name::KALKA_SWELL)).unwrap();
    assert_eq!(kalka_style::Rgba::parse(e.doc.attr(k, Name::of("fill"))), kalka_style::Rgba::parse("#0000ff"));
    assert_eq!(kalka_style::stroke::strokes(kalka_style::Said::of(&e.doc), v).list[0].weight, 20.0);
    assert_eq!(kalka_style::paint::fills(kalka_style::Said::of(&e.doc), v).len(), 1);
    // Its points are the path's, and the cover follows them.
    assert!(e.can_open_points());
    let far = cover(&e, v).unwrap().bounds().unwrap().max.x;
    e.open_points(&eyes(&e));
    assert_eq!(e.points().unwrap().threads[0].knots.len(), 2);
    pull(&mut e, (150.0, 100.0), (250.0, 100.0), false);
    assert!(cover(&e, v).unwrap().bounds().unwrap().max.x > far + 60.0);
    // Flattened, it is what is seen.
    e.leave_points();
    e.set_brush(None);
    e.set_profile(Profile::Uniform);
    assert!(cover(&e, v).is_none() && !e.doc.has_attr(v, name::KALKA_PROPS), "{}", html(&e, v))
}
#[test]
fn a_swelling_stroke_keeps_how_much_of_it_shows() {
    let mut e = page(&LINE.replace("stroke-width", "stroke-opacity='0.5' stroke-width"));
    let v = id(&e, "v");
    let was = html(&e, v);
    let read = |e: &Editor| kalka_style::stroke::strokes(kalka_style::Said::of(&e.doc), v);
    let on_cover = |e: &Editor| e.doc.children(v).find(|k| e.doc.has_attr(*k, name::KALKA_SWELL)).map(|k| e.doc.attr(k, Name::of("fill-opacity")).to_string());
    e.pick([v]);
    e.set_profile(Profile::Eye);
    assert_eq!((read(&e).list[0].paint.opacity, on_cover(&e).as_deref()), (0.5, Some("0.5")));
    e.set_brush(Some(Brush::new(Tip::Dots)));
    assert_eq!(read(&e).list[0].paint.opacity, 0.5);
    e.set_brush(None);
    e.set_profile(Profile::Uniform);
    assert_eq!(html(&e, v), was);
    // Another paint is seen whole.
    e.set_profile(Profile::Eye);
    let mut line = read(&e);
    line.list[0].paint = kalka_style::Fill::solid(kalka_style::Rgba::parse("#0000ff").unwrap());
    e.doc.begin("Paint");
    kalka_style::stroke::set_strokes(&mut e.doc, &kalka_style::Rules::default(), v, &line);
    e.doc.commit();
    assert_eq!((read(&e).list[0].paint.opacity, on_cover(&e).as_deref()), (1.0, Some("")))
}
#[test]
fn a_line_and_a_star_become_paths_when_they_swell() {
    let mut e = page("<svg id=l data-kalka-type=line viewBox='0 0 100 0.01' style='position: absolute; left: 10px; top: 50px; width: 100px; height: 0.01px'><line x1=0 y1=0 x2=100 y2=0 stroke='#000' stroke-width=4 /></svg>\
<svg id=s data-kalka-type=star viewBox='0 0 90 90' style='position: absolute; left: 200px; top: 50px; width: 90px; height: 90px'><polygon points='45,0 90,90 0,90' fill='#eee' stroke='#000' stroke-width=4 /></svg>\
<svg id=n viewBox='0 0 9 9' style='position: absolute; left: 0; top: 0; width: 9px; height: 9px'><path d='M0 0L9 9' fill='#000'/></svg>");
    let (l, s, n) = (id(&e, "l"), id(&e, "s"), id(&e, "n"));
    assert!(can_swell(&e.doc, l) && can_swell(&e.doc, s) && !can_swell(&e.doc, n));
    e.pick([l, s, n]);
    e.set_profile(Profile::Wedge);
    for i in [l, s] {
        assert!(cover(&e, i).is_some() && has_points(&e.doc, i) && regular_of(&e.doc, i).is_none(), "{}", html(&e, i))
    }
    assert!(cover(&e, n).is_none());
    e.undo();
    assert_eq!((regular_of(&e.doc, l), regular_of(&e.doc, s)), (Some(Regular::Line), Some(Regular::Star)))
}
#[test]
fn a_drawing_of_the_official_app_gives_its_path_back() {
    let props = r##"{"strokeWidthProfile":[{"position":0,"ascent":0.5,"descent":0.5},{"position":1,"ascent":0.1,"descent":0.1}],"vectorNetwork":{"regions":[],"segments":[{"start":0,"end":1,"tangentStart":{"x":0,"y":0},"tangentEnd":{"x":0,"y":0}}],"vertices":[{"x":0,"y":5},{"x":80,"y":5}]},"strokes":[{"type":"SOLID","visible":true,"opacity":1,"color":{"r":1,"g":0,"b":0,"a":1},"weight":10,"align":"CENTER","cap":"ROUND","join":"MITER"}],"fills":[]}"##;
    let mut e = page(&format!("<svg id=v data-kalka-props='{props}' viewBox='0 0 80 10' style='position: absolute; left: 20px; top: 20px; width: 80px; height: 10px'><path d='M0 0L80 4L80 6L0 10Z' fill='#ff0000'/></svg>"));
    let v = id(&e, "v");
    let was = html(&e, v);
    e.pick([v]);
    // Moving it leaves it as it came.
    e.nudge(&eyes(&e), 5.0, 0.0);
    assert_eq!(html(&e, v), was.replace("left: 20px", "left: 25px"));
    e.tool = Tool::Width;
    assert_eq!(e.width_marks(&eyes(&e)).len(), 2);
    e.set_brush(Some(Brush::new(Tip::Ink)));
    let k = e.doc.children(v).next().unwrap();
    assert_eq!((e.doc.attr(k, Name::of("d")), e.doc.attr(k, Name::of("stroke-width")), e.doc.attr(k, Name::of("stroke-linecap"))), ("M0 5L80 5", "10", "round"));
    assert!(cover(&e, v).is_some() && has_points(&e.doc, v) && widths_of(&e.doc, v).len() == 2)
}
#[test]
fn an_outlined_brush_is_the_shape_it_covers() {
    let mut e = page(LINE);
    let v = id(&e, "v");
    e.pick([v]);
    e.set_profile(Profile::Wedge);
    let was = cover(&e, v).unwrap();
    e.outline_stroke(&eyes(&e));
    let o = e.one().unwrap();
    let r = at(&e, o);
    let b = was.bounds().unwrap();
    assert!(o != v && (r.w - b.size().x as f32).abs() < 0.1 && (r.h - b.size().y as f32).abs() < 0.1, "{r:?} {b:?}")
}

const TWO: &str = "<div id=b data-kalka-type=rectangle style='position: absolute; left: 20px; top: 20px; width: 100px; height: 100px; background-color: #ff0000'></div>\
<div id=c data-kalka-type=rectangle style='position: absolute; left: 80px; top: 20px; width: 100px; height: 100px; background-color: #0000ff; opacity: 0.5'></div>";

#[test]
fn regions_are_made_one_or_taken_away() {
    let mut e = page(TWO);
    let (b, c) = (id(&e, "b"), id(&e, "c"));
    let was = html(&e, id(&e, "board"));
    e.pick([b, c]);
    e.tool = Tool::Builder;
    e.follow_regions(&eyes(&e));
    assert_eq!(e.regions().unwrap().all.len(), 3);
    pull(&mut e, (30.0, 50.0), (100.0, 50.0), false);
    // The left square whole, red, and what is left of the blue one, let through as before.
    let [made, rest] = e.picked()[..] else { panic!("{:?}", e.picked()) };
    assert!(!e.doc.layers(id(&e, "board")).any(|l| l == b || l == c));
    assert_eq!((at(&e, made), at(&e, rest)), (Rect::new(20.0, 20.0, 100.0, 100.0), Rect::new(120.0, 20.0, 60.0, 100.0)));
    assert_eq!((e.doc.look(made, "opacity").into_owned(), e.doc.look(rest, "opacity").into_owned()), (String::new(), "0.5".into()));
    assert_eq!(e.regions().unwrap().all.len(), 2);
    // With Alt, what is under the pointer goes.
    pull(&mut e, (150.0, 50.0), (150.0, 50.0), true);
    assert_eq!(e.picked(), [made]);
    e.undo();
    e.undo();
    assert_eq!((html(&e, id(&e, "board")), e.doc.can_undo()), (was, false));
    // Let go with Esc, nothing changes; beside the shapes, a click picks nothing.
    e.pick([b, c]);
    e.follow_regions(&eyes(&e));
    e.press(&eyes(&e), Press { x: 30.0, y: 50.0, clicks: 1, ..Press::default() });
    assert_eq!(e.regions().unwrap().picked.len(), 1);
    e.stop();
    assert!(e.regions().unwrap().picked.is_empty() && !e.doc.can_undo());
    pull(&mut e, (300.0, 300.0), (300.0, 300.0), false);
    assert!(e.picked().is_empty())
}
#[test]
fn a_line_across_a_shape_cuts_it() {
    let mut e = page("<div id=b data-kalka-type=rectangle style='position: absolute; left: 20px; top: 20px; width: 100px; height: 100px; background-color: #ff0000'></div>\
<svg id=v viewBox='0 0 140 1' style='position: absolute; left: 0px; top: 70px; width: 140px; height: 1px; overflow: visible'><path d='M0 0L140 0' fill='none' stroke='#000' stroke-width='10'></path></svg>");
    e.pick([id(&e, "b"), id(&e, "v")]);
    e.tool = Tool::Builder;
    e.follow_regions(&eyes(&e));
    // Above, below, where they cross, and the line's two ends.
    assert_eq!(e.regions().unwrap().all.len(), 5);
    // A fast drag misses none on its way.
    pull(&mut e, (70.0, 30.0), (70.0, 110.0), false);
    assert_eq!(at(&e, e.picked()[0]), Rect::new(20.0, 20.0, 100.0, 100.0))
}
#[test]
fn shapes_right_on_the_page_are_built_too() {
    let mut d = kalka_doc::Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(&format!("{TWO}<div id=screen data-kalka-type=frame style='position: absolute; left: 80px; top: 60px; width: 50px; height: 50px; background-color: #00ff00'></div>"), body);
    // Where a layer of the page is, the document says.
    for (l, x) in d.layers(body).collect::<Vec<_>>().into_iter().zip([20.0, 80.0, 80.0]) {
        d.set_place(l, x, 20.0)
    }
    d.start_history();
    let mut e = Editor::new(d);
    e.view = (2000.0, 2000.0);
    e.pick([id(&e, "b"), id(&e, "c"), id(&e, "screen")]);
    e.tool = Tool::Builder;
    e.follow_regions(&eyes(&e));
    // An empty frame is a screen: it is not cut.
    assert_eq!(e.regions().unwrap().all.len(), 3);
    let spot = |e: &Editor, n: &str| at(e, id(e, n));
    let (b, c) = (spot(&e, "b"), spot(&e, "c"));
    pull(&mut e, (b.x + 10.0, 50.0), (c.x + 10.0, 50.0), false);
    let [_, made, rest] = e.picked()[..] else { panic!("{:?}", e.picked()) };
    assert!(e.doc.is_artboard(made) && e.doc.is_artboard(rest));
    assert_eq!((at(&e, made), at(&e, rest).w), (b, c.right() - b.right()))
}

const TRIANGLE: &str = "<svg id=v viewBox='0 0 100 100' style='position: absolute; left: 50px; top: 50px; width: 100px; height: 100px; overflow: visible'><path d='M0 0L100 0L100 100L0 100Z' fill='#00ff00' stroke='#ff0000' stroke-width='10'></path></svg>";

fn side(e: &mut Editor, v: Id, to: kalka_style::Align) {
    let rules = kalka_style::Rules::default();
    let mut l = lines(e, v);
    l.list[0].align = to;
    e.doc.begin("Change the stroke");
    kalka_style::stroke::set_strokes(&mut e.doc, &rules, v, &l);
    e.doc.commit()
}
fn lines(e: &Editor, v: Id) -> kalka_style::stroke::Strokes {
    kalka_style::stroke::strokes(kalka_style::Said::of(&e.doc), v)
}
/// How large what the line covers is, and whether its middle is empty.
fn covers(e: &Editor, v: Id) -> (f64, f64, bool) {
    let p = cover(e, v).unwrap();
    let b = p.bounds().unwrap();
    let mid = kalka_vector::pt((b.min.x + b.max.x) / 2.0, (b.min.y + b.max.y) / 2.0);
    let r = |v: f64| (v * 10.0).round() / 10.0;
    (r(b.min.x), r(b.max.x), !p.holds(mid))
}
#[test]
fn the_line_of_a_closed_path_goes_on_the_side_that_is_asked() {
    use kalka_style::Align;
    let mut e = page(TRIANGLE);
    let v = id(&e, "v");
    let was = html(&e, v);
    assert_eq!(lines(&e, v).list[0].align, Align::Center);
    side(&mut e, v, Align::Inside);
    assert_eq!((lines(&e, v).list[0].align, covers(&e, v)), (Align::Inside, (0.0, 100.0, true)));
    assert!(cover(&e, v).unwrap().holds(kalka_vector::pt(5.0, 50.0)) && !cover(&e, v).unwrap().holds(kalka_vector::pt(12.0, 50.0)));
    side(&mut e, v, Align::Outside);
    assert_eq!((lines(&e, v).list[0].align, covers(&e, v)), (Align::Outside, (-10.0, 110.0, true)));
    // It is still as wide, and of its colour.
    assert_eq!((lines(&e, v).list.len(), lines(&e, v).list[0].weight, lines(&e, v).list[0].paint.color.css()), (1, 10.0, "#ff0000".into()));
    // Its points moved, the line follows.
    e.pick([v]);
    e.open_points(&eyes(&e));
    pull(&mut e, (150.0, 150.0), (200.0, 150.0), false);
    assert!(covers(&e, v).1 > 155.0, "{:?}", covers(&e, v));
    e.leave_points();
    e.undo();
    side(&mut e, v, Align::Center);
    assert_eq!(html(&e, v), was);
    // Widths take the place of the side, which comes back after them.
    side(&mut e, v, Align::Inside);
    let inside = html(&e, v);
    e.pick([v]);
    e.set_profile(Profile::Eye);
    assert_eq!(lines(&e, v).list[0].align, Align::Center);
    e.set_profile(Profile::Uniform);
    assert_eq!(covers(&e, v), (0.0, 100.0, true));
    e.undo();
    e.undo();
    assert_eq!(html(&e, v), inside);
    e.undo();
    assert_eq!(html(&e, v), was)
}
#[test]
fn an_open_line_stays_over_its_path_and_a_star_keeps_its_side_when_it_grows() {
    use kalka_style::Align;
    let mut e = page(LINE);
    let v = id(&e, "v");
    let was = html(&e, v);
    side(&mut e, v, Align::Inside);
    assert_eq!((lines(&e, v).list[0].align, html(&e, v)), (Align::Center, was));

    let mut e = page("");
    e.tool = Tool::Star;
    pull(&mut e, (100.0, 100.0), (200.0, 200.0), false);
    let v = e.one().unwrap();
    e.doc.begin("Line");
    let l = kalka_style::stroke::Strokes { list: vec![kalka_style::Stroke { weight: 6.0, align: Align::Inside, dash: vec![4.0, 2.0], ..Default::default() }], ..Default::default() };
    kalka_style::stroke::set_strokes(&mut e.doc, &kalka_style::Rules::default(), v, &l);
    e.doc.commit();
    let (a, b, _) = covers(&e, v);
    assert!(a >= -0.1 && b <= 100.1 && b > 90.0, "{a} {b}");
    assert_eq!((lines(&e, v).list[0].align, lines(&e, v).list[0].dash.len()), (Align::Inside, 2));
    e.doc.begin("Size");
    e.doc.set_style(v, "width", "200px");
    e.doc.commit();
    let (a, b, _) = covers(&e, v);
    assert!(a >= -0.1 && b <= 200.1 && b > 180.0, "{a} {b}")
}
