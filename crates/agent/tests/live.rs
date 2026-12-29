// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Designs drawn while they are written.
mod common;
use common::{Table, ask, good};
use kalka_agent::{Worker, layer_named};
use kalka_doc::name;
use serde_json::{Map, Value, json};
use std::time::Instant;

const HOME: &str = r##"<style>.card { padding: 8px } .card b { color: red } :root { --brand: #f00 }</style><div data-kalka-name="Home" style="width: 390px; background: #fff"><h1 style="color: var(--brand)">Good morning &amp; welcome</h1><div class="card"><b>One</b> and more</div><ul><li>Milk</li><li>Bread</li></ul><img src="a.png"><p>The end</p></div>"##;

fn args(v: Value) -> Map<String, Value> {
    v.as_object().unwrap().clone()
}
fn page(t: &Table) -> Vec<u32> {
    t.doc.layers(t.doc.pages()[0].body).collect()
}
/// As if it had been written at once.
fn at_once(call: Value) -> (String, Vec<(String, String)>) {
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", call);
    seen(&t)
}
/// The document without its ids.
fn seen(t: &Table) -> (String, Vec<(String, String)>) {
    let html = t.html();
    let mut out = String::new();
    for p in html.split(" data-kalka-id=\"") {
        out.push_str(if out.is_empty() { p } else { p.split_once('"').unwrap().1 })
    }
    // The rules that only see one layer name it.
    let mut parts = out.split("k:");
    let mut flat = parts.next().unwrap().to_string();
    parts.for_each(|p| flat.push_str(p.trim_start_matches(|c: char| c.is_ascii_digit())));
    (flat, t.doc.sheets().iter().map(|s| (s.file.to_string(), s.css.to_string())).collect())
}

#[test]
fn what_is_drawn_piece_by_piece_is_what_is_drawn_at_once() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let mut h1 = None;
    let mut drawn = 0;
    for n in 1..HOME.len() {
        if let Some(h) = HOME.get(..n) {
            drawn += w.draw(&mut t, "c", "write_html", &args(json!({ "html": h }))) as usize
        }
        let now = page(&t).first().and_then(|b| t.doc.walk(*b).find(|i| t.doc.node(*i).tag() == "h1"));
        // It is the same layer all along.
        assert!(h1.is_none() || h1 == now);
        h1 = now
    }
    assert!(drawn > 20 && h1.is_some(), "{drawn}");
    let a = good(&mut t, &mut w, "write_html", json!({ "html": HOME, "done": true }));
    assert!(a.pictures.len() == 1 && a.text.contains("ids"));
    assert_eq!(seen(&t), at_once(json!({ "html": HOME })));
    assert_eq!((t.doc.steps(), page(&t).len()), (1, 1));
    // Late news of its writing does not draw it twice.
    assert!(!w.draw(&mut t, "c", "write_html", &args(json!({ "html": HOME }))));
    // The agent can take back its design, whole.
    good(&mut t, &mut w, "undo", json!({}));
    assert!(page(&t).is_empty() && !t.doc.can_undo());
}

#[test]
fn several_agents_draw_at_once() {
    let mut t = Table::new();
    let mut all: Vec<Worker> = (0..3).map(|_| Worker::default()).collect();
    let html = |i: usize| HOME.replace("Home", &format!("Home {i}"));
    for n in (100..HOME.len()).step_by(7) {
        for (i, w) in all.iter_mut().enumerate() {
            if let Some(h) = html(i).get(..n) {
                w.draw(&mut t, &format!("c{i}"), "write_html", &args(json!({ "html": h })));
            }
        }
    }
    for (i, w) in all.iter_mut().enumerate() {
        good(&mut t, w, "write_html", json!({ "html": html(i) }));
    }
    let boards = page(&t);
    assert_eq!((boards.len(), t.doc.steps()), (3, 3));
    let x: Vec<f32> = boards.iter().map(|b| t.doc.place(*b).0).collect();
    assert_eq!(x, [0.0, 470.0, 940.0]);
    for left in [2, 1, 0] {
        t.doc.undo();
        assert_eq!(page(&t).len(), left)
    }
}

#[test]
fn it_is_drawn_where_it_goes() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", json!({ "name": "Page", "html": "<div style='width:800px'><header>Top</header><footer>End</footer></div>" }));
    // A part of a page is not taken for a frame, while it does not say where it goes.
    assert!(!w.draw(&mut t, "a", "write_html", &args(json!({ "html": "<section><p>Hi</p>" }))));
    assert!(w.draw(&mut t, "b", "write_html", &args(json!({ "parent_id": "Page", "insert_index": 1, "html": "<section><p>Hi</p>" }))));
    let board = page(&t)[0];
    let tags = |t: &Table| t.doc.layers(board).map(|i| t.doc.node(i).tag().to_string()).collect::<Vec<_>>();
    assert_eq!(tags(&t), ["header", "section", "footer"]);
    good(&mut t, &mut w, "write_html", json!({ "parent_id": "Page", "insert_index": 1, "html": "<section><p>Hi</p></section>" }));
    assert_eq!((tags(&t), t.doc.steps()), (vec!["header".into(), "section".into(), "footer".into()], 2));
    // It said so too late: it moves there.
    w.draw(&mut t, "d", "write_html", &args(json!({ "html": "<section style='width:9px'><p>Hi</p>" })));
    assert_eq!(page(&t).len(), 2);
    good(&mut t, &mut w, "write_html", json!({ "html": "<section style='width:9px'><p>Hi</p></section>", "parent_id": "Page" }));
    assert_eq!((page(&t).len(), tags(&t).len()), (1, 4));
}

#[test]
fn what_is_not_called_after_all_goes() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let half = args(json!({ "html": &HOME[..230] }));
    assert!(w.draw(&mut t, "a", "write_html", &half));
    w.forget(&mut t, Some(&["other".into()]));
    assert_eq!(page(&t).len(), 1);
    w.forget(&mut t, Some(&["a".into()]));
    assert!(page(&t).is_empty() && t.doc.steps() == 0 && t.doc.sheets().iter().all(|s| s.css.is_empty()) && !w.is_working());
    // The person stopped it: what is there is theirs.
    w.draw(&mut t, "b", "write_html", &half);
    w.leave(&t);
    w.forget(&mut t, None);
    assert_eq!((page(&t).len(), t.doc.steps()), (1, 1));
}

#[test]
fn the_person_works_meanwhile() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    w.draw(&mut t, "a", "write_html", &args(json!({ "html": &HOME[..230] })));
    let b = page(&t)[0];
    // Not in the middle of a drag.
    t.doc.begin("Move");
    t.doc.set_place(b, 50.0, 60.0);
    assert!(!w.draw(&mut t, "a", "write_html", &args(json!({ "html": &HOME[..280] }))));
    t.doc.commit();
    assert!(w.draw(&mut t, "a", "write_html", &args(json!({ "html": &HOME[..280] }))));
    good(&mut t, &mut w, "write_html", json!({ "html": HOME }));
    assert_eq!((t.doc.place(b), t.doc.steps()), ((50.0, 60.0), 3));
    // They delete it: it is not drawn again until it is whole.
    w.draw(&mut t, "c", "write_html", &args(json!({ "html": &HOME[..230] })));
    let c = page(&t)[1];
    t.doc.remove(c);
    assert!(!w.draw(&mut t, "c", "write_html", &args(json!({ "html": &HOME[..280] }))));
    assert_eq!(page(&t).len(), 1);
}

#[test]
fn wrong_calls_leave_nothing() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    for a in [json!({ "html": "<p" }), json!({ "parent_id": "x", "html": HOME }), json!({ "replace_id": "x", "html": HOME }), json!({})] {
        assert!(!w.draw(&mut t, "a", "write_html", &args(a)))
    }
    assert!(!w.draw(&mut t, "a", "edit_html", &args(json!({ "html": HOME }))));
    assert!(ask(&mut t, &mut w, "write_html", json!({ "html": "" })).failed);
    assert!(layer_named(&t.doc, "x").is_none() && t.doc.steps() == 0 && !t.doc.has_attr(0, name::KALKA_NAME));
}

/// A page of 60 KB, as a model writes it in a minute: what all its drawings take, and the longest.
#[test]
#[ignore = "a measure"]
fn a_long_page() {
    let mut html = String::from("<div style=\"width:1440px;background:#fff\">");
    for i in 0..300 {
        html.push_str(&format!("<div style=\"display:flex;gap:12px;padding:16px;border-radius:12px;background:#f6f6f7;font-size:15px\"><b style=\"color:#111\">Row {i}</b><span style=\"color:#666;line-height:1.4\">Some words of row {i}</span></div>"))
    }
    html.push_str("</div>");
    let (mut t, mut w) = (Table::new(), Worker::default());
    let (mut all, mut longest) = (vec![], 0.0f64);
    for n in (60..html.len()).step_by(html.len() / 600) {
        let a = args(json!({ "html": &html[..n] }));
        let from = Instant::now();
        w.draw(&mut t, "a", "write_html", &a);
        let ms = from.elapsed().as_secs_f64() * 1000.0;
        longest = longest.max(ms);
        all.push(ms)
    }
    println!("{} KB, {} drawings, {:.0} ms in all, the longest {longest:.2} ms, {} nodes", html.len() / 1000, all.len(), all.iter().sum::<f64>(), t.doc.len());
}
