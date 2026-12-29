// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The words of an artboard on a computer that has no font at all: those that come with the app are enough.
use kalka_canvas::open_board;
use kalka_doc::Doc;

/// Where the first element of an artboard has its words, from its left, and how wide they are.
fn words(engine: &moteur::Engine, layer: &str) -> (f32, f32) {
    let mut d = Doc::new();
    let html = format!("<html><body><div data-kalka-id='b' style='width:400px;height:100px;position:absolute'>{layer}</div></body></html>");
    let (body, read) = d.read_page(&html);
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: read.head, internal: false });
    let board = d.layers(body).next().unwrap();
    let page = open_board(engine, &d, board, "");
    let run = &page.text_runs()[0];
    (run.rect[0], run.rect[2])
}

/// One test, as the fonts of the computer are read once.
#[test]
fn inter_and_buttons_are_as_in_a_browser() {
    // SAFETY: nothing else runs yet in this program.
    unsafe { std::env::set_var("KALKA_FONTS", "/no/fonts/here") };
    std::thread::Builder::new()
        .stack_size(moteur::STACK)
        .spawn(|| {
            let engine = moteur::Engine::new(|_: &str| None);
            let of = |family: &str| words(&engine, &format!("<p style=\"font:600 40px '{family}'\">Kalka trial</p>")).1;
            assert_eq!(of("Inter"), of("Inter Variable"), "the file of the app answers to the name pages use");
            assert_ne!(of("Inter"), of("Geist"));
            let (x, w) = words(&engine, "<button style='width:300px;height:50px;font:600 20px Inter'>Kalka trial</button>");
            assert!((x + w / 2.0 - 150.0).abs() < 1.0, "the words of a button are in its middle: {x} {w}");
        })
        .unwrap()
        .join()
        .unwrap()
}
