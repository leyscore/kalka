// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Lists filled with examples from the menu, and with the person's rows from the window.
use kalka_app::{Command, Kalka, Tab};
use kalka_doc::{Id, name};
use kalka_ui::{Button, Harness, Key, Mods};
use std::io::{BufRead, BufReader, Write};
use std::sync::Arc;

const CARD: &str = r##"<div data-kalka-name="Card" style="display: flex; flex-direction: column; gap: 8px; width: 220px; font-family: Geist"><div data-kalka-name="Photo" style="height: 180px; border-radius: 16px; background-color: #e9e6ff"></div><p data-kalka-name="Product name" style="margin: 0; font-size: 18px; font-weight: 600">Product name</p><p style="margin: 0; font-size: 13px; color: #666666">Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do.</p><p data-kalka-name="Price" style="margin: 0; font-size: 16px; color: #5b3df5">$29.00</p></div>"##;

fn open() -> Option<(Harness<Kalka>, Id)> {
    let mut d = kalka_files::blank();
    let b = kalka_files::add_artboard(&mut d, 0, "Shop", (0.0, 0.0, 820.0, 560.0));
    d.read_nodes(&format!("<h1 style=\"margin: 32px 40px 24px; font-family: Geist; font-size: 40px\">New this week</h1><div data-kalka-name=\"Grid\" style=\"display: flex; flex-wrap: wrap; gap: 40px; padding: 0 40px\">{CARD}{CARD}{CARD}</div>"), b);
    let grid = d.layers(b).nth(1).unwrap();
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    k.now_mut().edit.pick([grid]);
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some((h, grid))
}
/// `KALKA_SHOTS=folder`: a picture of the step, in both themes.
fn shot(h: &mut Harness<Kalka>, name: &str) {
    let Ok(folder) = std::env::var("KALKA_SHOTS") else { return };
    for (theme, end) in [(kalka_prefs::Theme::Dark, "dark"), (kalka_prefs::Theme::Light, "light")] {
        h.app.own.prefs.set(|p| p.theme = theme);
        h.scale = 2.0;
        for _ in 0..4 {
            h.pixels();
            h.wait(0.1);
            std::thread::sleep(std::time::Duration::from_millis(60))
        }
        h.shot(&format!("{folder}/{name}-{end}.png"))
    }
    h.scale = 1.0;
    h.frame()
}
fn wait_for(h: &mut Harness<Kalka>, words: &str) {
    for _ in 0..300 {
        let mut turns = 0;
        h.until(|_| {
            turns += 1;
            turns > 2
        });
        h.frame();
        if h.sees(words) {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(10))
    }
    panic!("{words} never came")
}
/// The names of the products seen.
fn names(h: &Harness<Kalka>, grid: Id) -> Vec<String> {
    let d = &h.app.now().edit.doc;
    d.layers(grid).filter(|c| !d.has_attr(*c, name::HIDDEN)).map(|c| d.text_of(d.layers(c).nth(1).unwrap())).collect()
}
fn middle(r: Option<kalka_ui::Rect>) -> (f32, f32) {
    r.map(|r| (r.x + r.w / 2.0, r.y + r.h / 2.0)).unwrap()
}
fn click(h: &mut Harness<Kalka>, words: &str) {
    h.click_text(words);
    h.frame()
}

#[test]
fn examples_come_from_the_menu_and_go_with_undo() {
    let Some((mut h, grid)) = open() else { return };
    wait_for(&mut h, "New this week");
    // The row above this one in the layers.
    let (x, y) = middle(h.find("New this week"));
    let y = y - 28.0;
    h.press(x, y, Button::Right);
    h.frame();
    for words in ["With AI", "Fill with examples"] {
        let Some(r) = h.find(words) else { h.shot("/tmp/s/failed.png"); panic!("no {words}") };
        let (x, y) = middle(Some(r));
        h.move_to(x, y);
        h.wait(0.4);
        h.frame()
    }
    assert!(h.sees("Hard cases") && h.sees("Your own data…"));
    shot(&mut h, "fill-menu");
    click(&mut h, "Realistic examples");
    let new = names(&h, grid);
    assert!(new.iter().all(|n| n != "Product name") && new[0] != new[1], "{new:?}");
    // An example may be what was there already: that layer is not counted.
    let told = |h: &Harness<Kalka>| (1..=9).any(|n| h.sees(&format!("Layers filled with examples: {n}")));
    assert!(told(&h));
    shot(&mut h, "fill-done");
    click(&mut h, "Undo");
    assert_eq!(names(&h, grid), ["Product name"; 3]);
    h.wait(0.3);
    assert!(!told(&h));
    // Once the document is another, the last step is no longer that one.
    h.send(kalka_app::Msg::Do(Command::Fill(kalka_app::With::Empty)));
    h.frame();
    assert_eq!(names(&h, grid).len(), 0);
    assert!(h.sees("Undo"));
    h.app.now_mut().edit.undo();
    h.frame();
    assert!(!h.sees("Undo"))
}

#[test]
fn rows_that_are_typed_fill_the_list() {
    let Some((mut h, grid)) = open() else { return };
    h.send(kalka_app::Msg::Do(Command::Fill(kalka_app::With::Yours)));
    h.frame();
    shot(&mut h, "data-empty");
    h.type_text("not a table");
    wait_for(&mut h, "Kalka could not read rows here. It takes CSV with a first line of names, or a list in JSON.");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("id;title;text;price\n1;Desk lamp;Warm light, brass foot.;49\n2;Oak chair;Made in the Jura.;1200.5\n3;Wool rug;Woven by hand.;310\n4;Blue mug;Holds a lot.;18\n5;Shelf;Two boards.;95");
    wait_for(&mut h, "Items added for the other rows: 2.");
    assert!(h.sees("Desk lamp") && h.sees("$49.00") && h.sees("Rows: 5, columns: 4"));
    shot(&mut h, "data-typed");
    // The text stays as it is, then shows its column again.
    click(&mut h, "text");
    shot(&mut h, "data-column");
    click(&mut h, "Keep as it is");
    assert!(!h.sees("Warm light, brass foot."));
    click(&mut h, "Use this data");
    assert_eq!(names(&h, grid), ["Desk lamp", "Oak chair", "Wool rug", "Blue mug", "Shelf"]);
    let d = &h.app.now().edit.doc;
    let second = d.layers(grid).nth(1).unwrap();
    assert_eq!(d.text_of(d.layers(second).nth(3).unwrap()), "$1,200.50");
    assert!(d.text_of(d.layers(second).nth(2).unwrap()).starts_with("Lorem"));
    wait_for(&mut h, "Undo");
    shot(&mut h, "data-done");
    click(&mut h, "Undo");
    assert_eq!(names(&h, grid), ["Product name"; 3])
}

#[test]
fn rows_come_from_an_address_with_its_key() {
    let Some((mut h, grid)) = open() else { return };
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}/products", l.local_addr().unwrap());
    std::thread::spawn(move || {
        for mut s in l.incoming().flatten() {
            let mut r = BufReader::new(s.try_clone().unwrap());
            let (mut line, mut key) = (String::new(), false);
            while r.read_line(&mut line).is_ok_and(|n| n > 2) {
                key |= line.to_lowercase().starts_with("authorization: bearer 42");
                line.clear()
            }
            let (status, body) = if key { ("200 OK", r#"{"data":[{"title":"Lamp","price":49},{"title":"Chair","price":80}]}"#) } else { ("401 Unauthorized", "") };
            let _ = write!(s, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
        }
    });
    h.send(kalka_app::Msg::Do(Command::Fill(kalka_app::With::Yours)));
    h.frame();
    click(&mut h, "https://api.example.com/products");
    h.type_text(&at);
    h.frame();
    click(&mut h, "Load");
    wait_for(&mut h, "Load");
    shot(&mut h, "data-refused");
    assert!(!h.sees("Use other data"));
    click(&mut h, "Authorization, if it asks for one. It is not kept.");
    h.type_text("Bearer 42");
    h.frame();
    assert!(!h.sees("Bearer 42"));
    click(&mut h, "Load");
    wait_for(&mut h, "Items hidden for lack of a row: 1.");
    shot(&mut h, "data-loaded");
    click(&mut h, "Use this data");
    assert_eq!(names(&h, grid), ["Lamp", "Chair"])
}
