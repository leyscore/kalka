// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Words along a path. The letters stand on it as a drawing lays them: each turned its own way.
mod eye;
use eye::*;
use kalka_canvas::Letters;
use kalka_doc::{Doc, Id, Name, name};
use kalka_edit::*;
use kalka_gfx::Rect;
use kalka_style::paint::{Fill, set_fills};
use kalka_style::{Rgba, Rules, Said};
use kalka_vector::Path;

fn page(inside: &str) -> Editor {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(&format!("<div style='position: relative; width: 400px; height: 300px'>{inside}</div>"), body);
    d.start_history();
    let mut e = Editor::new(d);
    e.view = (2000.0, 2000.0);
    e
}
fn stroke(css: &str, fill: &str) -> String {
    format!("<svg id=v viewBox='0 0 100 50' style='position: absolute; left: 20px; top: 30px; width: 100px; height: 50px; {css}'><path d='M0 50C0 0 100 0 100 50' fill='{fill}' stroke='#ff0000'/></svg>")
}
fn id(e: &Editor, n: &str) -> Id {
    e.doc.walk(e.body()).find(|i| e.doc.attr(*i, name::ID) == n).unwrap_or_else(|| panic!("no {n}"))
}
fn click(e: &mut Editor, s: &impl Sight, x: f32, y: f32, clicks: u8) {
    let p = Press { x, y, clicks, ..Press::default() };
    e.press(s, p);
    e.release(s, p)
}
fn track(e: &Editor, t: Id) -> Path {
    let p = e.doc.walk(t).find(|i| e.doc.node(*i).tag() == "path").unwrap();
    Path::read(e.doc.attr(p, Name::of("d")))
}

#[test]
fn the_text_tool_writes_along_a_stroked_path_in_its_place() {
    let mut e = page(&format!("{}<div id=z style='position: absolute; top: 200px; width: 9px; height: 9px'></div>", stroke("transform: rotate(10deg)", "none")));
    let (v, was) = (id(&e, "v"), e.doc.outer_html(id(&e, "v")));
    e.tool = Tool::Text;
    let s = eyes(&e);
    click(&mut e, &s, 60.0, 50.0, 1);
    let t = e.typing().expect("typing");
    assert_eq!((t, e.tool), (v, Tool::Move));
    assert!(e.doc.is_text_layer(t));
    assert_eq!(e.chosen_words(), "Type something");
    assert_eq!((e.doc.style(t, "left"), e.doc.style(t, "transform"), e.doc.style(t, "width")), ("20px", "rotate(10deg)", "100px"));
    // One line, whatever is typed.
    e.type_words("Hello\nyou");
    e.end_typing();
    assert_eq!((e.doc.text_of(t).as_str(), e.doc.layer_name(t).as_str()), ("Hello you", "Hello you"));
    let own = e.doc.attr(t, name::KALKA_ID).to_string();
    let html = e.doc.outer_html(t);
    assert!(html.contains(&format!("href=\"#path-{own}\">Hello you</")), "{html}");
    // All of it is one step.
    e.undo();
    assert_eq!(e.doc.outer_html(v), was);
}

#[test]
fn a_line_takes_words_and_a_filled_shape_does_not() {
    let mut e = page(&stroke("", "#00ff00"));
    let s = eyes(&e);
    assert_eq!(e.way_at(&s, (60.0, 50.0)), None);
    e = page("<svg id=v data-kalka-type=line viewBox='0 0 100 1' style='position: absolute; left: 20px; top: 30px; width: 100px; height: 1px'><line x1=0 y1=0.5 x2=100 y2=0.5 stroke='#000'/></svg>");
    let s = eyes(&e);
    let v = id(&e, "v");
    assert_eq!(e.way_at(&s, (60.0, 30.5)), Some(v));
    e.tool = Tool::Text;
    click(&mut e, &s, 60.0, 30.5, 1);
    assert_eq!(track(&e, v).write(), "M0 0.5L100 0.5");
    // Left empty, the line is there again.
    e.type_words("");
    let s = eyes(&e);
    e.erase(true, Reach::One, &s);
    e.end_typing();
    assert_eq!(regular_of(&e.doc, v), Some(Regular::Line));
}

/// A text along a path, and its number.
fn written(words: &str) -> (Editor, Id) {
    let mut e = page(&stroke("", "none"));
    e.tool = Tool::Text;
    let s = eyes(&e);
    click(&mut e, &s, 60.0, 50.0, 1);
    e.type_words(words);
    e.end_typing();
    let v = id(&e, "v");
    (e, v)
}

#[test]
fn the_path_stretches_with_its_layer_and_a_copy_has_its_own() {
    let (mut e, t) = written("ab");
    e.pick([t]);
    let s = eyes(&e);
    e.duplicate(&s);
    let c = e.one().unwrap();
    assert!(c != t);
    let own = format!("path-{}", e.doc.attr(c, name::KALKA_ID));
    assert!(e.doc.outer_html(c).contains(&format!("id=\"{own}\"")) && e.doc.outer_html(c).contains(&format!("href=\"#{own}\"")));
    e.doc.begin("t");
    e.doc.set_style(c, "width", "200px");
    e.doc.commit();
    let wide = |i: Id| track(&e, i).bounds().unwrap().max.x.round();
    assert_eq!((wide(c), wide(t)), (200.0, 100.0));
    assert_eq!(e.doc.attr(c, Name::of("viewBox")), "0 0 200 50")
}

#[test]
fn read_again_it_is_one_layer_whose_parts_have_their_look() {
    let (mut e, t) = written("ab cd");
    e.pick([t]);
    e.write();
    let s = Along(eyes(&e), arc(5));
    e.go(&s, Go::Start, Reach::One, false);
    e.go(&s, Go::Right, Reach::One, true);
    e.go(&s, Go::Right, Reach::One, true);
    e.flip_dress(Dress::Bold);
    e.end_typing();
    let html = e.doc.outer_html(t);
    assert!(html.contains("<tspan") && !html.contains("<span"), "{html}");
    let e = page(&html);
    let u = id(&e, "v");
    assert!(e.doc.is_text_layer(u) && e.doc.layers(u).next().is_none());
    assert_eq!(e.doc.text_of(u), "ab cd")
}

#[test]
fn it_is_painted_as_words_and_lined_as_a_drawing() {
    let (mut e, t) = written("ab");
    e.doc.begin("t");
    set_fills(&mut e.doc, &Rules::default(), t, &[Fill::solid(Rgba::parse("#00ff00").unwrap())], (1.0, 1.0), &mut |_| String::new());
    let mut line = kalka_style::stroke::Strokes::default();
    line.list.push(kalka_style::stroke::Stroke { weight: 2.0, paint: Fill::solid(Rgba::BLACK), ..Default::default() });
    kalka_style::stroke::set_strokes(&mut e.doc, &Rules::default(), t, &line);
    e.doc.commit();
    assert_eq!(e.doc.style(t, "color"), "#00ff00");
    let s = Said::of(&e.doc);
    assert_eq!((kalka_style::paint::fills(s, t).len(), kalka_style::stroke::strokes(s, t).list[0].weight), (1, 2.0));
    let html = e.doc.outer_html(t);
    assert!(html.contains("<text fill=\"currentColor\" stroke=") && !html.contains("text-stroke"), "{html}")
}

/// Letters ten wide around a half circle.
struct Along(Eyes, Vec<Letters>);
impl Sight for Along {
    fn rect_of(&self, d: &Doc, id: Id) -> Option<Rect> {
        self.0.rect_of(d, id)
    }
    fn hits(&self, x: f32, y: f32, thin: f32) -> Vec<Id> {
        self.0.hits(x, y, thin)
    }
    fn boards(&self) -> Vec<(Id, Rect)> {
        self.0.boards()
    }
    fn layers_of(&self, b: Id) -> Vec<(Id, Rect)> {
        self.0.layers_of(b)
    }
    fn letters(&self) -> &[Letters] {
        &self.1
    }
}
fn arc(n: usize) -> Vec<Letters> {
    (0..n)
        .map(|i| {
            let a = std::f32::consts::PI * ((i as f32 + 0.5) / n as f32 - 1.0);
            let (s, c) = (a + std::f32::consts::FRAC_PI_2).sin_cos();
            let (x, y) = (70.0 + 50.0 * a.cos(), 80.0 + 50.0 * a.sin());
            // The middle of the letter is on the circle.
            Letters { from: i, to: i + 1, rect: Rect::new(0.0, -15.0, 10.0, 20.0), matrix: [c, -s, x - 5.0 * c, s, c, y - 5.0 * s, 0.0, 0.0, 1.0], xs: vec![0.0, 10.0], upright: false }
        })
        .collect()
}

#[test]
fn the_caret_follows_the_letters_around() {
    let (mut e, t) = written("abcde");
    e.pick([t]);
    e.write();
    let s = Along(eyes(&e), arc(5));
    // At the very top, on the left half of the third letter.
    click(&mut e, &s, 67.0, 25.0, 1);
    let (a, b) = e.caret(&s).unwrap();
    assert!((a.x - b.x).abs() < 0.01 && (a.x - 65.0).abs() < 0.01, "{a:?} {b:?}");
    e.go(&s, Go::Right, Reach::One, false);
    let (a, b) = e.caret(&s).unwrap();
    assert!(a.x > b.x + 5.0, "leaning right: {a:?} {b:?}");
    e.go(&s, Go::Start, Reach::One, false);
    e.type_words("x");
    assert_eq!(e.doc.text_of(t), "xabcde");
    e.choose_all_words();
    assert_eq!(e.chosen_lines(&s).len(), 5)
}

#[test]
fn letters_the_official_app_drew_become_words_to_type_in() {
    let props = r#"{"text":"Hi","textPathBox":{"x":0,"y":0,"width":200,"height":10},"textPathData":{"forward":true,"network":{"regions":[],"segments":[{"start":0,"end":1,"tangentStart":{"x":0,"y":0},"tangentEnd":{"x":0,"y":0}}],"vertices":[{"x":0,"y":5},{"x":100,"y":5}]},"normalizedSize":{"x":100,"y":10},"tValue":0.25}}"#;
    let mut e = page(&format!("<svg id=v data-kalka-type=text viewBox='0 0 200 10' style='width: 200px; height: 10px' data-kalka-props='{props}'><path d='M0 0L1 1' fill='#ff0000'/></svg>"));
    let v = id(&e, "v");
    e.pick([v]);
    assert!(e.can_write());
    e.write();
    assert_eq!(e.chosen_words(), "Hi");
    e.type_words("Yo");
    e.end_typing();
    let html = e.doc.outer_html(v);
    assert!(html.to_lowercase().contains("startoffset=\"25%\"") && html.contains(">Yo</") && !html.contains("textPathData"), "{html}");
    assert_eq!((track(&e, v).write().as_str(), e.doc.style(v, "color")), ("M0 5L200 5", "#ff0000"));
    e.undo();
    assert!(e.doc.outer_html(v).contains("textPathData"))
}
