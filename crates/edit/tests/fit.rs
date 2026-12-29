// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Tablet and phone versions of a screen, laid out by the real engine.
mod eye;
use eye::*;
use kalka_canvas::{STACK, Shot};
use kalka_doc::{Doc, Id, name};
use kalka_edit::*;
use kalka_gfx::Rect;
use kalka_widths::{screens, twin};
use std::sync::Arc;

fn load() -> kalka_canvas::Load {
    Arc::new(|_| None)
}
/// A computer's screen: a bar with a logo, links and a button, a large title, three cards that share a
/// row, a grid of four, something wide.
fn sample() -> Editor {
    let card = |id: &str| format!(r#"<div data-kalka-id="{id}" style="display: flex; flex-direction: column; flex: 1 1 0; height: 200px"></div>"#);
    let cell = r#"<div style="height: 50px"></div>"#.repeat(4);
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(
        &format!(
            r#"<div data-kalka-id="a" data-kalka-name="Home" style="display: flex; flex-direction: column; box-sizing: border-box; width: 1440px; height: 900px; padding: 100px; gap: 80px"><div data-kalka-id="bar" style="display: flex; flex-direction: row; gap: 40px"><div data-kalka-id="logo" style="width: 120px; height: 30px; flex-shrink: 0"></div><div data-kalka-id="links" style="display: flex; gap: 24px"><p style="white-space: nowrap">Product tour</p><p style="white-space: nowrap">Pricing</p><p style="white-space: nowrap">Documentation</p></div><div data-kalka-id="button" style="width: 140px; height: 40px; flex-shrink: 0"></div></div><p data-kalka-id="t" style="font-size: 72px; line-height: 80px; margin: 0">Hello there</p><div data-kalka-id="cards" style="display: flex; gap: 24px">{}{}{}</div><div data-kalka-id="grid" style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 20px">{cell}</div><div data-kalka-id="wide" style="width: 1000px; height: 40px; flex-shrink: 0"></div></div>"#,
            card("c1"),
            card("c2"),
            card("c3")
        ),
        body,
    );
    d.start_history();
    kalka_parts::watch(&mut d);
    Editor::new(d)
}
fn id(e: &Editor, n: &str) -> Id {
    e.doc.by_kalka_id(n).unwrap()
}
fn aside<T: Send>(f: impl FnOnce() -> T + Send) -> T {
    std::thread::scope(|s| std::thread::Builder::new().stack_size(STACK).spawn_scoped(s, f).unwrap().join().unwrap())
}
fn add(e: &mut Editor, devices: &[Device]) -> Vec<Id> {
    let a = id(e, "a");
    let fit = Fit::new(&mut e.doc, a, devices, load()).unwrap();
    let done = aside(|| fit.run());
    e.add_versions(&eyes(e), &done)
}
fn boxes(e: &Editor, screen: Id) -> impl Fn(Id) -> Rect + use<> {
    let shot = Shot::at(&e.doc, screen, load());
    let all = aside(|| shot.open().layers());
    move |id| all.iter().find(|l| l.id == id).map(|l| l.rect).unwrap_or_default()
}

#[test]
fn tablet_and_phone_versions_are_fitted_in_one_step() {
    let mut e = sample();
    let a = id(&e, "a");
    assert!(wants_versions(&e.doc, a));
    let made = add(&mut e, &Device::ALL);
    assert_eq!(screens(&e.doc, a), [a, made[0], made[1]]);
    let on = |n: &str, s: Id| twin(&e.doc, id(&e, n), s).unwrap();
    let style = |n: &str, s: Id, p: &str| e.doc.style(on(n, s), p).to_string();
    let (tablet, phone) = (made[0], made[1]);
    assert_eq!((e.doc.layer_name(phone), e.doc.style(phone, "width")), ("Home Phone".into(), "390px"));
    assert_eq!([a, tablet, phone].map(|s| style("t", s, "font-size")), ["72px", "58px", "36px"]);
    assert_eq!(style("t", tablet, "line-height"), "64px");
    assert_eq!((padding_of(&e.doc, tablet)[0], padding_of(&e.doc, phone)[1], gaps_of(&e.doc, phone).0), (40.0, 24.0, 32.0));
    // On the phone the links go, the logo and the button stay; the cards stack.
    assert!(e.doc.has_attr(on("links", phone), name::HIDDEN) && !e.doc.has_attr(on("links", tablet), name::HIDDEN));
    assert_eq!((flow_of(&e.doc, on("bar", phone)), flow_of(&e.doc, on("cards", phone))), (Flow::Row, Flow::Column));
    let (small, middle) = (boxes(&e, phone), boxes(&e, tablet));
    assert_eq!((small(on("c1", phone)).w, small(on("c1", phone)).h, small(on("wide", phone)).w), (342.0, 200.0, 342.0));
    assert_eq!(middle(on("wide", tablet)).w, 730.0);
    // As many columns as can be read.
    assert_eq!((small(on("grid", phone)).h, middle(on("grid", tablet)).h), (4.0 * 50.0 + 3.0 * 20.0, 2.0 * 50.0 + 20.0));
    // Nothing goes out of a screen, and it is as high as what is on it.
    for (s, at) in [(tablet, &middle), (phone, &small)] {
        for k in e.doc.walk(s).filter(|k| e.doc.is_layer(*k)) {
            assert!(at(k).right() <= at(s).w + 0.5 && at(k).bottom() <= at(s).h + 0.5, "{}", e.doc.outer_html(k))
        }
    }
    assert!(!wants_versions(&e.doc, a) && missing(&e.doc, a).is_empty());
    e.doc.undo();
    assert_eq!(screens(&e.doc, a), [a]);
    assert!(!e.doc.can_undo())
}

#[test]
fn a_tablet_comes_after_a_phone_and_what_was_done_since_stays() {
    let mut e = sample();
    let phone = add(&mut e, &[Device::Phone])[0];
    let a = id(&e, "a");
    let t = id(&e, "t");
    let was = e.doc.style(twin(&e.doc, t, phone).unwrap(), "font-size").to_string();
    assert_eq!(missing(&e.doc, a), [Device::Tablet]);
    assert!(missing(&e.doc, phone).is_empty());
    let fit = Fit::new(&mut e.doc, a, &Device::ALL, load()).unwrap();
    // Taken away while it was being fitted.
    let c = id(&e, "c2");
    e.doc.remove(c);
    let done = aside(|| fit.run());
    let made = e.add_versions(&eyes(&e), &done);
    assert_eq!(screens(&e.doc, a), [a, made[0], phone]);
    assert_eq!(e.doc.layers(twin(&e.doc, id(&e, "cards"), made[0]).unwrap()).count(), 2);
    assert_eq!(e.doc.style(twin(&e.doc, t, phone).unwrap(), "font-size"), was);
    e.doc.remove(a);
    assert!(e.add_versions(&eyes(&e), &done).is_empty())
}

#[test]
fn versions_go_under_a_screen_that_has_others_beside_it() {
    let mut e = sample();
    let (a, body) = (id(&e, "a"), e.body());
    e.doc.read_nodes(r#"<div data-kalka-id="o" style="width: 1440px; height: 600px"></div>"#, body);
    let o = id(&e, "o");
    e.doc.set_place(o, 1600.0, 0.0);
    e.doc.set_place(a, 0.0, 0.0);
    let made = add(&mut e, &Device::ALL);
    assert_eq!([e.doc.place(made[0]), e.doc.place(made[1])], [(0.0, 1020.0), (930.0, 1020.0)])
}

/// A side bar, the page and a panel in fixed columns; a table; a title whose size and single line come from rules
/// that name two classes.
#[test]
fn columns_tables_and_rules_of_a_written_page_are_understood() {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(
        r#"<div data-kalka-id="a" style="display: grid; grid-template-columns: 260px minmax(0, 1fr) 380px; width: 1440px; height: 900px"><style>.main h1 { font-size: 90px; white-space: nowrap; margin: 0 }</style><div data-kalka-id="bar" style="height: 300px"></div><div data-kalka-id="main" class="main" style="min-width: 0"><h1 data-kalka-id="t">Everything a team has to know</h1><div data-kalka-id="row" style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr))"><p>One</p><p>Two</p><p>Three</p><p>Four</p></div><div data-kalka-id="block" style="width: 700px; height: 20px"></div></div><div data-kalka-id="panel" style="height: 200px"></div></div>"#,
        body,
    );
    d.start_history();
    let mut e = Editor::new(d);
    let made = add(&mut e, &Device::ALL);
    let on = |n: &str, s: Id| twin(&e.doc, id(&e, n), s).unwrap();
    for (s, w) in [(made[0], 810.0), (made[1], 390.0)] {
        let at = boxes(&e, s);
        // The panel is as wide as the screen, under the rest.
        assert_eq!((at(on("panel", s)).w, at(on("panel", s)).x), (w, at(s).x));
        assert!(at(on("panel", s)).y >= at(on("main", s)).bottom() - 0.5);
        for n in ["t", "block", "row"] {
            assert!(at(on(n, s)).right() <= at(s).right() + 0.5, "{n} at {w}")
        }
        let line: Vec<f32> = e.doc.layers(on("row", s)).map(|c| at(c).y).collect();
        assert!(line.len() == 4 && line.iter().all(|y| *y == line[0]))
    }
    let phone = made[1];
    assert_eq!((boxes(&e, made[0])(on("bar", made[0])).w, boxes(&e, phone)(on("bar", phone)).w), (260.0, 390.0));
    assert_eq!(e.doc.style(on("t", phone), "font-size"), "45px")
}

#[test]
fn a_plain_block_is_as_high_as_what_it_holds() {
    let mut e = sample();
    let one = e.doc.read_layers("<div data-kalka-id=\"plain\" style=\"position:absolute;left:0;top:3000px;width:1440px;height:500px\"><section data-kalka-id=\"row\" style=\"display:grid;grid-template-columns:repeat(3,1fr);gap:32px\"><div style=\"height:400px\"><p>One</p></div><div style=\"height:400px\"><p>Two</p></div><div style=\"height:400px\"><p>Three</p></div></section></div>")[0];
    let body = e.body();
    e.doc.begin("Draw");
    e.doc.insert(one, body, kalka_doc::NONE);
    e.doc.commit();
    let fit = Fit::new(&mut e.doc, one, &[Device::Phone], load()).unwrap();
    let done = aside(|| fit.run());
    let made = e.add_versions(&eyes(&e), &done);
    assert!(boxes(&e, made[0])(made[0]).h >= 1200.0)
}

#[test]
fn layers_placed_by_hand_go_one_under_the_other() {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    let text = |id: &str, w: &str| format!(r#"<p data-kalka-id="{id}" style="white-space: nowrap; margin: 0">{w}</p>"#);
    d.read_nodes(
        &format!(
            r#"<div data-kalka-id="a" style="width: 1200px; height: 900px; position: relative; overflow: hidden"><div data-kalka-id="hero" style="height: 600px; position: relative"><div data-kalka-id="bar" style="display: flex; padding: 20px 60px; gap: 40px">{}{}{}{}</div><div data-kalka-id="words" style="position: absolute; left: 60px; top: 150px; width: 690px; height: 100px"><p style="margin: 0">Tins of fish</p></div><div data-kalka-id="one" style="position: absolute; left: 700px; top: 150px; width: 400px; height: 280px; transform: rotate(-9deg)"></div><div data-kalka-id="two" style="position: absolute; left: 780px; top: 300px; width: 400px; height: 280px"></div></div><div data-kalka-id="next" style="height: 300px; display: flex; gap: 40px"><p style="margin: 0; width: 560px; height: 200px">Caught at dawn</p><svg data-kalka-id="fish" style="flex: none" width="400" height="260"></svg></div></div>"#,
            text("n", "Sea and company"),
            text("l1", "The season tins"),
            text("l2", "Boxes and gifts"),
            text("go", "Your basket")
        ),
        body,
    );
    d.start_history();
    let mut e = Editor::new(d);
    let made = add(&mut e, &Device::ALL);
    for (screen, wide) in made.into_iter().zip([810.0, 390.0]) {
        let at = boxes(&e, screen);
        let of = |n: &str| at(twin(&e.doc, id(&e, n), screen).unwrap());
        let (hero, bar, words, one, two, next) = (of("hero"), of("bar"), of("words"), of("one"), of("two"), of("next"));
        assert!(bar.h < 80.0, "{bar:?}");
        assert!(words.y >= bar.bottom() && one.y >= words.bottom() - 10.0, "{wide}: {bar:?} {words:?} {one:?}");
        for r in [words, one, two] {
            assert!(r.x >= hero.x - 1.0 && r.right() <= hero.right() + 60.0 && r.bottom() <= hero.bottom() + 1.0, "{wide}: {r:?} in {hero:?}")
        }
        // A row that wraps gets as high as its two lines.
        assert!(of("fish").bottom() <= next.bottom() + 1.0);
        assert!(next.y >= hero.bottom() - 0.5 && two.y > one.y)
    }
}
