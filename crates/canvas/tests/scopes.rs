// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Rules an agent wrote for one layer, which go by its id: they were in the document and never on the canvas.
use kalka_canvas::open_board;
use kalka_doc::{Doc, Id, NONE, Page};

/// The height of the letters of each text of the first artboard.
fn letters(d: &Doc) -> Vec<f32> {
    let board = d.layers(d.pages()[0].body).next().unwrap();
    let engine = moteur::Engine::new(|_: &str| None);
    open_board(&engine, d, board, "").text_runs().iter().map(|r| r.size).collect()
}
/// The engine wants a deep stack.
fn deep(f: fn()) {
    std::thread::Builder::new().stack_size(moteur::STACK).spawn(f).unwrap().join().unwrap()
}
fn read(html: &str) -> Doc {
    let mut d = Doc::new();
    let (body, read) = d.read_page(&format!("<html><body>{html}</body></html>"));
    d.read_in_page(Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: read.head, internal: false });
    d
}
const CARD: &str = "<div data-kalka-id='card' class='card' data-kalka-type='component'><style>\n@scope ([data-kalka-id=\"card\"]) {\n.card h2 {font-size:60px}\n}\n</style><h2 data-kalka-id='t'>Prices</h2></div>";

fn with_card() -> (Doc, Id, Id) {
    let d = read(&format!("<div data-kalka-id='b' style='width:900px;height:600px;font-size:10px'>{CARD}<h2 data-kalka-id='o'>Out</h2></div>"));
    let (b, c) = (d.by_kalka_id("b").unwrap(), d.by_kalka_id("card").unwrap());
    (d, b, c)
}

#[test]
fn a_rule_for_what_a_layer_holds_is_drawn_and_sees_only_that_layer() {
    deep(|| {
        let (d, ..) = with_card();
        let all = letters(&d);
        assert_eq!(all[0], 60.0);
        assert_ne!(all[1], 60.0)
    })
}

#[test]
fn a_copy_has_the_rules_of_what_it_was_copied_from() {
    deep(|| {
        let (mut d, b, c) = with_card();
        let new = d.copy(c);
        d.insert(new, b, NONE);
        assert_eq!(d.scope_mark(new), Some(d.attr(new, kalka_doc::name::KALKA_ID)), "by its own id");
        assert_eq!((letters(&d)[0], letters(&d)[2]), (60.0, 60.0));
        // Pasted, while the first is still there.
        let new = d.read_layers(CARD)[0];
        d.insert(new, b, NONE);
        assert_eq!(d.scope_mark(new), Some(d.attr(new, kalka_doc::name::KALKA_ID)));
        assert_eq!(letters(&d)[3], 60.0)
    })
}

#[test]
fn a_rule_that_names_another_layer_finds_it() {
    deep(|| {
        let d = read("<div data-kalka-id='b' style='width:900px;height:600px'><style>[data-kalka-id='go'] {font-size:50px}</style><p data-kalka-id='go'>Go</p></div>");
        assert_eq!(letters(&d), [50.0])
    })
}
