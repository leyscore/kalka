// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
mod eye;
use eye::*;
use kalka_doc::{Doc, Id};
use kalka_edit::*;
use kalka_gfx::Rect;

fn rect(d: &Doc, id: Id) -> Option<Rect> {
    BLIND.rect_of(d, id)
}
fn at(x: f32, y: f32) -> Press {
    Press { x, y, clicks: 1, ..Press::default() }
}
fn go(e: &mut Editor, from: Press, to: Press) {
    e.press(&eyes(e), from);
    e.drag(&eyes(e), Press { x: (from.x + to.x) / 2.0, y: (from.y + to.y) / 2.0, ..to });
    e.drag(&eyes(e), to);
    e.release(&eyes(e), to)
}
fn click(e: &mut Editor, p: Press) {
    e.press(&eyes(e), p);
    e.release(&eyes(e), p)
}

/// An artboard of 400 × 300 at the corner, with a card that holds a dot, and a second artboard.
fn made() -> (Editor, Id, Id, Id, Id) {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let mut e = Editor::new(d);
    e.view = (1000.0, 800.0);
    e.tool = Tool::Frame;
    go(&mut e, at(0.0, 0.0), at(400.0, 300.0));
    let board = e.one().unwrap();
    e.tool = Tool::Rectangle;
    go(&mut e, at(50.0, 50.0), at(250.0, 200.0));
    let card = e.one().unwrap();
    let dot = e.doc.create("i");
    e.doc.set_attr(dot, kalka_doc::name::STYLE, "position: absolute; left: 20px; top: 20px; width: 40px; height: 40px");
    e.doc.insert(dot, card, kalka_doc::NONE);
    e.tool = Tool::Frame;
    go(&mut e, at(500.0, 0.0), at(700.0, 300.0));
    let other = e.one().unwrap();
    e.unpick();
    (e, board, card, dot, other)
}

#[test]
fn drawing_puts_layers_where_they_are_drawn() {
    let (e, board, card, _, other) = made();
    assert_eq!(e.doc.parent(card), Some(board));
    assert_eq!(rect(&e.doc, card), Some(Rect::new(50.0, 50.0, 200.0, 150.0)));
    assert_eq!(e.doc.place(other), (500.0, 0.0));
    assert_eq!(e.tool, Tool::Move);
}

#[test]
fn clicks_go_in_one_level_at_a_time() {
    let (mut e, board, card, dot, _) = made();
    click(&mut e, at(80.0, 80.0));
    assert_eq!(e.picked(), [card]);
    click(&mut e, Press { clicks: 2, ..at(80.0, 80.0) });
    assert_eq!(e.picked(), [dot]);
    // Beside what is selected, a click stays at that level, then comes back out.
    click(&mut e, at(81.0, 81.0));
    assert_eq!(e.picked(), [dot]);
    click(&mut e, at(200.0, 180.0));
    assert_eq!(e.picked(), [card]);
    click(&mut e, at(350.0, 250.0));
    assert_eq!(e.picked(), [board]);
    click(&mut e, at(450.0, 600.0));
    assert!(e.picked().is_empty());
    click(&mut e, Press { cmd: true, ..at(80.0, 80.0) });
    assert_eq!(e.picked(), [dot]);
    e.lock(dot);
    e.unpick();
    click(&mut e, Press { cmd: true, ..at(80.0, 80.0) });
    assert_eq!(e.picked(), [card]);
}

#[test]
fn what_is_picked_moves_by_what_it_holds() {
    let (mut e, board, card, _, other) = made();
    let was = rect(&e.doc, card);
    e.pick([board, other]);
    go(&mut e, at(150.0, 150.0), at(250.0, 550.0));
    assert_eq!((e.doc.place(board), e.doc.place(other)), ((100.0, 400.0), (600.0, 400.0)));
    assert_eq!(e.picked(), [board, other]);
    e.undo();
    assert_eq!(rect(&e.doc, card), was);
    // A press that stays picks the layer it is on.
    e.pick([board, other]);
    click(&mut e, at(150.0, 150.0));
    assert_eq!(e.picked(), [card]);
    // With Cmd, what is under the pointer goes alone.
    e.pick([board, other]);
    go(&mut e, Press { cmd: true, ..at(200.0, 180.0) }, Press { cmd: true, ..at(210.0, 190.0) });
    assert_eq!((e.picked(), e.doc.place(board)), (&[card][..], (0.0, 0.0)));
}

#[test]
fn a_drag_is_one_step_of_undo() {
    let (mut e, _, card, _, _) = made();
    e.camera.zoom = 2.0;
    go(&mut e, at(400.0, 380.0), at(440.0, 361.0));
    assert_eq!(rect(&e.doc, card), Some(Rect::new(70.0, 41.0, 200.0, 150.0)));
    e.undo();
    assert_eq!(rect(&e.doc, card), Some(Rect::new(50.0, 50.0, 200.0, 150.0)));
    // Esc in the middle puts everything back and leaves nothing to redo.
    e.press(&eyes(&e), at(400.0, 380.0));
    e.drag(&eyes(&e), at(500.0, 380.0));
    e.stop();
    assert_eq!(rect(&e.doc, card), Some(Rect::new(50.0, 50.0, 200.0, 150.0)));
}

#[test]
fn what_an_undo_brings_back_is_picked() {
    let (mut e, board, card, dot, other) = made();
    e.pick([card, other]);
    e.delete(&eyes(&e));
    assert!(e.picked().is_empty());
    e.undo();
    // The dot came back with its card, and is not picked beside it.
    let mut back = e.picked().to_vec();
    back.sort();
    let mut gone = vec![card, other];
    gone.sort();
    assert_eq!(back, gone);
    assert!(e.doc.is_inside(dot, card));
    // An undo that brings nothing back leaves what is picked.
    e.pick([board]);
    go(&mut e, at(350.0, 250.0), at(370.0, 250.0));
    e.undo();
    assert_eq!(e.picked(), [board]);
}

#[test]
fn a_line_gets_and_loses_the_head_its_stroke_asks_for() {
    use kalka_style::stroke::{set_strokes, strokes};
    use kalka_style::{Cap, Rules, Said};
    let (mut e, ..) = made();
    e.tool = Tool::Line;
    go(&mut e, at(450.0, 400.0), at(650.0, 400.0));
    let line = e.one().unwrap();
    let rules = Rules::read(e.doc.sheets());
    let read = |d: &Doc| strokes(Said { doc: d, rules: &Rules::read(d.sheets()) }, line);
    let tags = |d: &Doc| d.children(line).map(|i| d.node(i).tag().to_string()).collect::<Vec<_>>();
    let mut s = read(&e.doc);
    assert_eq!(tags(&e.doc), ["line"]);
    for (cap, has) in [(Cap::Arrow, &["line", "line", "line"][..]), (Cap::Triangle, &["line", "polygon"]), (Cap::Arrow, &["line", "line", "line"]), (Cap::None, &["line"])] {
        s.list[0].cap = cap;
        s.list[0].dash = s.list[0].dashes();
        set_strokes(&mut e.doc, &rules, line, &s);
        assert_eq!(tags(&e.doc), has, "{cap:?}");
        assert_eq!(read(&e.doc).list[0].cap, cap);
        // The sides of a head are too short for dashes.
        let dashed = e.doc.children(line).filter(|i| !e.doc.attr(*i, kalka_doc::Name::of("stroke-dasharray")).is_empty()).count();
        assert_eq!(dashed, 1, "{cap:?}");
    }
}

#[test]
fn handles_resize() {
    let (mut e, _, card, _, _) = made();
    e.pick([card]);
    go(&mut e, at(250.0, 200.0), at(300.0, 260.0));
    assert_eq!(rect(&e.doc, card), Some(Rect::new(50.0, 50.0, 250.0, 210.0)));
    go(&mut e, at(50.0, 150.0), at(80.0, 150.0));
    assert_eq!(rect(&e.doc, card), Some(Rect::new(80.0, 50.0, 220.0, 210.0)));
    go(&mut e, at(300.0, 150.0), Press { alt: true, ..at(310.0, 150.0) });
    assert_eq!(rect(&e.doc, card), Some(Rect::new(70.0, 50.0, 240.0, 210.0)));
}

#[test]
fn alt_drag_copies() {
    let (mut e, _, _, _, other) = made();
    e.pick([other]);
    go(&mut e, at(600.0, 150.0), Press { alt: true, ..at(600.0, 550.0) });
    let copy = e.one().unwrap();
    assert_ne!(copy, other);
    assert_eq!((e.doc.place(other), e.doc.place(copy)), ((500.0, 0.0), (500.0, 400.0)));
    e.undo();
    assert_eq!(e.doc.layers(e.body()).count(), 2);
    assert!(e.picked().is_empty());
}

#[test]
fn a_box_selects() {
    let (mut e, board, card, _, other) = made();
    go(&mut e, at(-20.0, -20.0), at(800.0, 400.0));
    assert_eq!(e.picked(), [board, other]);
    e.unpick();
    go(&mut e, at(20.0, 20.0), at(100.0, 100.0));
    assert_eq!(e.picked(), [card]);
}

#[test]
fn order_and_delete() {
    let (mut e, board, _, _, other) = made();
    let order = |e: &Editor| e.doc.layers(e.body()).collect::<Vec<_>>();
    e.pick([board]);
    e.order(Order::Forward);
    assert_eq!(order(&e), [other, board]);
    e.order(Order::Back);
    assert_eq!(order(&e), [board, other]);
    e.delete(&BLIND);
    assert_eq!(order(&e), [other]);
    e.undo();
    assert_eq!(order(&e), [board, other]);
}

fn pull(e: &mut Editor, to: Press, on_ruler: bool, copy: bool) {
    e.drag_guide(&eyes(e), to, on_ruler);
    e.drop_guide(copy);
    e.find_marked()
}
#[test]
fn guides_come_out_of_the_rulers_move_and_go() {
    let (mut e, _, _, _, board) = made();
    let body = e.body();
    e.doc.set_attr(board, kalka_doc::name::KALKA_PROPS, r#"{"guides":[{"id":"guide:1","axis":"y","position":7,"mine":1}]}"#);
    let far = e.doc.place(board);
    e.find_marked();
    let all = |e: &Editor| e.guides().map(|g| (g.owner, g.upright, g.at)).collect::<Vec<_>>();
    assert_eq!(all(&e), [(board, false, 7.0)]);
    // On the page, then on the frame it is dropped on, counted from its corner.
    e.pull_new_guide(true);
    pull(&mut e, at(-20.4, 600.0), false, false);
    e.pull_new_guide(true);
    pull(&mut e, at(far.0 + 30.0, far.1 + 60.0), false, false);
    assert_eq!(all(&e), [(body, true, -20.0), (board, false, 7.0), (board, true, 30.0)]);
    assert_eq!(e.picked_guide(), Some((board, 1)));
    // The pointer finds it; a click alone changes nothing.
    let g = e.guide_at(&eyes(&e), far.0 + 32.0, far.1 + 100.0).unwrap();
    assert_eq!((g.owner, g.n), (board, 1));
    assert_eq!(e.guide_at(&eyes(&e), far.0 + 32.0, far.1 - 100.0), None);
    let rev = e.doc.rev();
    e.pull_guide(g);
    e.drop_guide(false);
    assert_eq!(e.doc.rev(), rev);
    // A copy leaves the first where it is; what else a guide says stays.
    e.pull_guide(g);
    pull(&mut e, at(far.0 + 50.0, far.1 + 60.0), false, true);
    let row = e.guides().find(|g| !g.upright).unwrap();
    e.pull_guide(row);
    pull(&mut e, at(far.0, far.1 + 9.0), false, false);
    assert_eq!(e.doc.attr(board, kalka_doc::name::KALKA_PROPS), r#"{"guides":[{"id":"guide:1","axis":"y","position":9,"mine":1},{"id":"guide:2","axis":"x","position":30},{"id":"guide:3","axis":"x","position":50}]}"#);
    // Back on a ruler it goes; so does the clicked one with Delete.
    e.pull_guide(row);
    pull(&mut e, at(0.0, 0.0), true, false);
    e.pull_guide(e.guides().last().unwrap());
    e.drop_guide(false);
    let eyes = eyes(&e);
    e.delete(&eyes);
    e.find_marked();
    assert_eq!(all(&e), [(body, true, -20.0), (board, true, 30.0)]);
    e.undo();
    e.find_marked();
    assert_eq!(all(&e).len(), 3)
}

#[test]
fn a_layer_moved_in_the_list_stays_where_it_was() {
    let (mut e, board, _card, dot, other) = made();
    let at = |e: &Editor, id: Id| {
        let r = rect(&e.doc, id).unwrap();
        (r.x, r.y, r.w, r.h)
    };
    let was = at(&e, dot);
    e.pick([dot]);
    let s = eyes(&e);
    assert!(e.move_layers(&s, other, kalka_doc::NONE));
    assert_eq!((e.doc.parent(dot), at(&e, dot)), (Some(other), was));
    // Out of any artboard it becomes one, and comes back.
    assert!(e.move_layers(&s, e.body(), board));
    assert!(e.doc.is_artboard(dot) && at(&e, dot) == was && e.doc.next(dot) == Some(board));
    assert!(e.move_layers(&s, board, kalka_doc::NONE));
    assert_eq!((e.doc.parent(dot), at(&e, dot)), (Some(board), was));
    // Not in itself, nor in what it holds; and one that is laid out loses its place.
    e.pick([board]);
    assert!(!e.move_layers(&s, dot, kalka_doc::NONE) && !e.move_layers(&s, board, kalka_doc::NONE));
    e.doc.set_style(other, "display", "flex");
    e.pick([dot]);
    assert!(e.move_layers(&s, other, kalka_doc::NONE));
    assert_eq!((e.doc.style(dot, "position"), e.doc.style(dot, "left")), ("", ""));
    e.undo();
    assert_eq!(at(&e, dot), was)
}

/// A component, 100 × 60, at 50,40 in an artboard.
fn component() -> (Editor, Id) {
    let mut d = Doc::new();
    d.add_page("Page 1");
    kalka_parts::watch(&mut d);
    let mut e = Editor::new(d);
    e.view = (1000.0, 800.0);
    e.tool = Tool::Frame;
    go(&mut e, at(0.0, 0.0), at(400.0, 300.0));
    e.tool = Tool::Rectangle;
    go(&mut e, at(50.0, 40.0), at(150.0, 100.0));
    let i = e.one().unwrap();
    assert!(kalka_parts::make_component(&mut e.doc, i));
    (e, i)
}
#[test]
fn a_copy_of_a_component_is_an_instance_where_it_is_let_go() {
    let (mut e, c) = component();
    let s = eyes(&e);
    e.duplicate(&s);
    let one = e.one().unwrap();
    assert!(one != c && kalka_parts::is_instance(&e.doc, one));
    assert_eq!(rect(&e.doc, one), rect(&e.doc, c));
    e.undo();
    e.pick([c]);
    // On its way it passes over the component, which cannot hold it.
    let alt = |x, y| Press { alt: true, ..at(x, y) };
    let s = eyes(&e);
    e.press(&s, alt(70.0, 60.0));
    for p in [alt(75.0, 65.0), alt(110.0, 80.0), alt(170.0, 160.0)] {
        let s = eyes(&e);
        e.drag(&s, p)
    }
    let s = eyes(&e);
    e.release(&s, alt(170.0, 160.0));
    let two = e.one().unwrap();
    assert!(two != c && kalka_parts::is_instance(&e.doc, two), "{}", e.doc.outer_html(two));
    assert_eq!(rect(&e.doc, two), Some(Rect::new(150.0, 140.0, 100.0, 60.0)));
    assert!(kalka_parts::is_component(&e.doc, c))
}

/// A white vector, a triangle in the top left of its box, over a rectangle in the other corner.
#[test]
fn a_click_is_for_the_shape_that_is_there_not_for_its_box() {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(
        "<div style='width: 400px; height: 400px'><div id=r style='position: absolute; left: 60px; top: 60px; width: 30px; height: 30px'></div>\
         <svg id=v viewBox='0 0 100 100' style='position: absolute; left: 0px; top: 0px; width: 100px; height: 100px'><path d='M0 0L100 0L0 100Z' fill='#fff'/></svg>\
         <div id=o data-kalka-type=ellipse style='position: absolute; left: 200px; top: 0px; width: 100px; height: 100px; border-radius: 50%'></div></div>",
        body,
    );
    d.start_history();
    let mut e = Editor::new(d);
    e.view = (1000.0, 800.0);
    let id = |e: &Editor, n: &str| e.doc.walk(e.body()).find(|i| e.doc.attr(*i, kalka_doc::name::ID) == n);
    let (r, v, o) = (id(&e, "r"), id(&e, "v"), id(&e, "o"));
    click(&mut e, at(80.0, 80.0));
    assert_eq!(e.one(), r);
    click(&mut e, at(20.0, 20.0));
    assert_eq!(e.one(), v);
    // With nothing else there, its box still does: a thin drawing would be hard to take.
    click(&mut e, at(95.0, 40.0));
    assert_eq!(e.one(), v);
    click(&mut e, at(202.0, 2.0));
    assert_eq!(e.one(), o)
}

#[test]
fn shift_held_first_still_moves_and_resizes() {
    let (mut e, _, card, _, _) = made();
    e.pick([card]);
    go(&mut e, Press { shift: true, ..at(150.0, 150.0) }, Press { shift: true, ..at(190.0, 155.0) });
    assert_eq!((e.one(), rect(&e.doc, card)), (Some(card), Some(Rect::new(90.0, 50.0, 200.0, 150.0))));
    // Its corner: larger, as tall for its width as it was.
    go(&mut e, Press { shift: true, ..at(290.0, 200.0) }, Press { shift: true, ..at(310.0, 200.0) });
    assert_eq!(rect(&e.doc, card), Some(Rect::new(90.0, 50.0, 220.0, 165.0)));
    // Without a move it takes the layer out of the selection.
    click(&mut e, Press { shift: true, ..at(150.0, 150.0) });
    assert_eq!(e.one(), None)
}

#[test]
fn alt_draws_from_the_middle() {
    let (mut e, ..) = made();
    e.tool = Tool::Rectangle;
    go(&mut e, at(300.0, 250.0), Press { alt: true, ..at(320.0, 260.0) });
    assert_eq!(rect(&e.doc, e.one().unwrap()), Some(Rect::new(280.0, 240.0, 40.0, 20.0)))
}

#[test]
fn what_was_dropped_in_a_frame_is_what_moves_next() {
    let (mut e, _, card, _, other) = made();
    e.tool = Tool::Frame;
    go(&mut e, at(520.0, 100.0), at(690.0, 290.0));
    let inner = e.one().unwrap();
    assert_eq!(e.doc.parent(inner), Some(other));
    e.pick([card]);
    e.doc.set_style(card, "width", "80px");
    e.doc.set_style(card, "height", "80px");
    go(&mut e, at(90.0, 90.0), at(590.0, 200.0));
    assert_eq!((e.one(), e.doc.parent(card)), (Some(card), Some(inner)));
    let was = rect(&e.doc, inner);
    go(&mut e, at(590.0, 200.0), at(600.0, 220.0));
    assert_eq!((e.one(), rect(&e.doc, inner)), (Some(card), was))
}

#[test]
fn a_mask_is_taken_back_from_its_group() {
    let (mut e, _, card, _, _) = made();
    e.tool = Tool::Ellipse;
    go(&mut e, at(300.0, 100.0), at(380.0, 180.0));
    let round = e.one().unwrap();
    e.pick([card, round]);
    e.toggle_mask(&eyes(&e));
    let g = e.one().unwrap();
    assert!(e.is_group(g) && is_mask(&e.doc, card));
    e.toggle_mask(&eyes(&e));
    assert!(!is_mask(&e.doc, card) && !is_mask(&e.doc, g) && e.one() == Some(g))
}

#[test]
fn a_row_that_is_not_quite_straight_is_tidied_as_one() {
    let (mut e, ..) = made();
    let mut all = vec![];
    for r in [(20.0, 220.0, 60.0, 30.0), (100.0, 230.0, 40.0, 40.0), (180.0, 215.0, 30.0, 30.0)] {
        e.tool = Tool::Rectangle;
        go(&mut e, Press { cmd: true, ..at(r.0, r.1) }, Press { cmd: true, ..at(r.0 + r.2, r.1 + r.3) });
        all.extend(e.one())
    }
    e.pick(all.clone());
    e.tidy_up(&eyes(&e));
    let at: Vec<_> = all.iter().filter_map(|i| rect(&e.doc, *i)).map(|r| (r.x, r.y)).collect();
    assert_eq!(at, [(20.0, 215.0), (120.0, 215.0), (200.0, 215.0)])
}
