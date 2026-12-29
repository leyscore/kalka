// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A design system made of two screens: they follow it, and look as they did.
use kalka_canvas::{BASE, layers_of, open_board};
use kalka_doc::{Doc, Id};
use kalka_lint::make_system;
use kalka_parts::variables::Variables;
use kalka_style::Place;
use std::collections::HashMap;

const SCREEN: &str = "<div data-kalka-id='1:1' data-kalka-name='Home' style='display:flex;flex-direction:column;gap:24px;padding:32px;width:900px;background:#ffffff;font-family:Inter, sans-serif'>\
<h1 data-kalka-id='1:2' style='font-size:40px;color:#0f172a;margin:0'>Invoices</h1>\
<p data-kalka-id='1:3' style='font-size:16px;color:#475569;margin:0'>Paid on time</p>\
<button data-kalka-id='1:4' style='padding:8px 16px;border:none;border-radius:10px;background:#4f46e5'><span style='font-size:14px;color:#ffffff'>Start</span></button>\
<div data-kalka-id='1:5' style='display:flex;gap:24px'>CARDS</div></div>";
fn card(n: usize, words: &str) -> String {
    format!("<div data-kalka-id='2:{n}' style='display:flex;flex-direction:column;gap:8px;padding:24px;border-radius:18px;background:#f8fafc;box-shadow:0 8px 24px 0 #0f172a14;flex:1'><p style='font-size:16px;color:#0f172a;margin:0'>{words}</p><p style='font-size:14px;color:#475569;margin:0'>More of it</p></div>")
}
fn doc() -> Doc {
    let html = SCREEN.replace("CARDS", &(card(1, "Reminders") + &card(2, "Bank") + &card(3, "Portal")));
    let mut d = Doc::new();
    let (body, read) = d.read_page(&format!("<html><body>{html}</body></html>"));
    d.read_in_page(kalka_doc::Page { id: "page".into(), name: "Page 1".into(), file: "pages/page-1.html".into(), body, head: read.head, internal: false });
    d.start_history();
    kalka_parts::watch(&mut d);
    d
}
fn places(d: &Doc, page: usize) -> HashMap<Id, Place> {
    let sheets: Vec<_> = d.shown_sheets().iter().map(|s| (s.file.clone(), s.css.clone())).collect();
    let engine = moteur::Engine::new(move |url| {
        let file = url.strip_prefix(BASE)?.split('?').next()?;
        sheets.iter().find(|s| s.0 == file).map(|s| s.1.as_bytes().to_vec())
    });
    let mut all = HashMap::new();
    for b in d.layers(d.pages()[page].body) {
        all.extend(layers_of(&open_board(&engine, d, b, "")).0.iter().map(|l| (l.id, Place { x: l.rect.x, y: l.rect.y, w: l.rect.w, h: l.rect.h })))
    }
    all
}
fn shape(d: &Doc) -> Vec<[i32; 4]> {
    let all = places(d, 0);
    d.walk(d.pages()[0].body).filter_map(|i| all.get(&i)).map(|r| [r.x, r.y, r.w, r.h].map(|v| (v * 10.0).round() as i32)).collect()
}

#[test]
fn it_is_made_from_the_screens() {
    let mut d = doc();
    let (was, before) = (d.write_page(0), shape(&d));
    let all = places(&d, 0);
    let home = d.by_kalka_id("1:1").unwrap();
    let made = make_system(&mut d, &[home], "Ledgerly", &|i| all.get(&i).copied()).unwrap();
    let html = d.write_page(0);
    assert_eq!((made.colors, made.sizes, made.components), (5, 3, 2), "{html}");
    let v = Variables::of(&d);
    let names: Vec<&str> = v.all().map(|x| x.1.name.as_str()).collect();
    assert_eq!(names, ["Gray/50", "Gray/600", "Gray/900", "Indigo/600", "White", "Text size/sm", "Text size/base", "Text size/lg", "Font/Body", "Space/8", "Space/24", "Space/32", "Radius/md", "Radius/lg"]);
    // The screen has none of its own values left, and looks the same.
    for own in ["#4f46e5", "#475569", "font-size: 14px", "border-radius: 18px", "Inter, sans"] {
        assert!(!html.contains(own), "{own} in {html}")
    }
    assert_eq!(shape(&d), before);
    assert_eq!(d.walk(d.pages()[0].body).filter(|i| kalka_parts::is_instance(&d, *i)).count(), 4);
    assert!(html.contains("Reminders") && html.contains("Portal"));
    let sheet = d.outer_html(made.frame);
    assert!(d.pages()[made.page].name == "System" && sheet.contains("Shadow/base") && sheet.contains("Text sizes"));
    // Again, there is nothing to make; and one step takes it all back.
    let all = places(&d, 0);
    let rev = d.pages().len();
    let home = d.by_kalka_id("1:1").unwrap();
    assert!(make_system(&mut d, &[home], "Again", &|i| all.get(&i).copied()).is_none());
    assert_eq!(d.pages().len(), rev);
    assert!(d.undo().is_some());
    assert_eq!(d.write_page(0), was);
    assert!(Variables::of(&d).is_empty());
}
