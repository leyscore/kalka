// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A room between computers, without a server: three windows here, that meet at a small one of the tests.
use kalka_app::{Kalka, Tab};
use kalka_notes::{Anchor, Author, Message, Thread, threads};
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[path = "../../peers/tests/desk/mod.rs"]
#[allow(dead_code)]
mod desk;

type Window = Harness<Kalka>;

fn window(post: &str, name: &str) -> Option<Window> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.ways = kalka_peers::Ways { posts: vec![post.into()], near: true, ..Default::default() };
    k.own.prefs.set(|p| p.name = name.into());
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some(h)
}
#[track_caller]
fn until(all: &mut [&mut Window], what: impl Fn(&[&mut Window]) -> bool) {
    let start = Instant::now();
    while !what(all) {
        assert!(start.elapsed() < Duration::from_secs(30), "it never came");
        std::thread::sleep(Duration::from_millis(5));
        for h in all.iter_mut() {
            kalka_ui::App::woken(&mut h.app, &mut h.host.cx());
            h.wait(0.01)
        }
    }
}
fn shot(h: &mut Window, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.wait(0.6);
        h.shot(&format!("{to}/{name}.png"));
    }
}
fn join(h: &mut Window, code: &str) {
    h.click_text("Other ways to begin");
    h.click_text("Open a shared file…");
    h.type_text(code);
    h.key(Key::Enter, Mods::NONE);
}
fn names(h: &Window) -> Vec<String> {
    let e = &h.app.now().edit;
    e.doc.layers(e.body()).map(|l| e.doc.layer_name(l)).collect()
}

#[test]
fn a_file_is_worked_on_together_without_a_server() {
    let post = desk::open();
    let Some(mut a) = window(&post, "Ada") else { return };
    let mut d = kalka_files::blank();
    d.name = "Lamp".into();
    let home = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 390.0, 600.0));
    d.read_nodes(r#"<img data-kalka-name="Photo" src="assets/one.png" style="width:90px;height:90px">"#, home);
    d.start_history();
    a.app.add(Tab::new(d, None));
    a.app.now().files.add("assets/one.png", b"a picture");
    a.frame();
    a.click_text("Share");
    shot(&mut a, "direct-start");
    a.click_text("Work together now");
    let code = a.app.now().room.as_ref().unwrap().code.clone().unwrap().to_string();
    assert!(a.sees("Nobody else is here yet") && a.sees("Copied") && !a.sees("Public link"));

    let mut b = window(&post, "Bob").unwrap();
    join(&mut b, &code);
    until(&mut [&mut a, &mut b], |w| w[1].app.tabs.len() == 1);
    assert_eq!((names(&b), b.app.now().name()), (vec!["Home".to_string()], "Lamp".into()));
    until(&mut [&mut a, &mut b], |w| w[1].app.now().files.read("assets/one.png").is_some_and(|p| p == b"a picture") && w[0].sees("2 people here"));
    shot(&mut a, "direct-two");

    // Both ways.
    let e = &mut b.app.now_mut().edit;
    kalka_files::add_artboard(&mut e.doc, 0, "Cart", (500.0, 0.0, 390.0, 600.0));
    until(&mut [&mut a, &mut b], |w| names(w[0]) == ["Home", "Cart"]);
    let first = a.app.now().edit.doc.layers(a.app.now().edit.body()).next().unwrap();
    a.app.now_mut().edit.doc.set_style(first, "width", "777px");
    until(&mut [&mut a, &mut b], |w| {
        let e = &w[1].app.now().edit;
        e.doc.style(e.doc.layers(e.body()).next().unwrap(), "width") == "777px"
    });

    // What Bob says of the page, and where they are.
    let by = Author { name: "Bob".into(), ..Author::default() };
    let page = Anchor { page: "page".into(), layer: String::new(), x: 40.0, y: 50.0 };
    let words = Message::new("t1-1".into(), by, "Bigger, please", 1_790_000_000_000);
    kalka_notes::add(&mut b.app.now_mut().edit.doc, Thread::new("t1".into(), page, words));
    until(&mut [&mut a, &mut b], |w| {
        let all = threads(&w[0].app.now().edit.doc);
        all.len() == 1 && all[0].messages[0].text == "Bigger, please" && w[0].tipped("Follow Bob").is_some()
    });

    // Whoever opened it leaves: the others go on, and one more can still come.
    a.click_text("Leave the room");
    assert!(a.app.now().room.is_none() && a.sees("Work together now"));
    until(&mut [&mut a, &mut b], |w| w[1].app.now().room.as_ref().unwrap().presence.others.is_empty());
    let mut c = window(&post, "Chloe").unwrap();
    join(&mut c, &code);
    until(&mut [&mut b, &mut c], |w| w[1].app.tabs.len() == 1);
    assert_eq!(names(&c), ["Home", "Cart"]);
    kalka_files::add_artboard(&mut c.app.now_mut().edit.doc, 0, "Pay", (1000.0, 0.0, 390.0, 600.0));
    until(&mut [&mut b, &mut c], |w| names(w[0]) == ["Home", "Cart", "Pay"]);
    assert_eq!(names(&a), ["Home", "Cart"], "who left is alone with a copy");
    c.click_text("Share");
    until(&mut [&mut b, &mut c], |w| w[1].sees("2 people here"));
    c.app.own.prefs.set(|p| p.language = "fr".into());
    shot(&mut c, "direct-french");
}

#[test]
fn when_nobody_introduces_it_is_said() {
    let nobody = "ws://127.0.0.1:1/mqtt";
    let (Some(mut a), Some(mut b)) = (window(nobody, "Ada"), window(nobody, "Bob")) else { return };
    const SAID: &str = "The others can’t be reached. Check your connection, or share the file on a Kalka server.";
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 390.0, 600.0));
    a.app.add(Tab::new(d, None));
    a.frame();
    a.click_text("Share");
    a.click_text("Work together now");
    let code = a.app.now().room.as_ref().unwrap().code.clone().unwrap().to_string();
    join(&mut b, &code);
    assert!(b.sees("Opening…") && !a.sees(SAID));
    until(&mut [&mut a, &mut b], |w| w[0].sees(SAID) && w[1].sees(SAID));
    assert_eq!((names(&a), b.app.tabs.len()), (vec!["Home".to_string()], 0));
    shot(&mut a, "direct-away");
    shot(&mut b, "direct-nobody");
}
