// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The first launch: the questions, the first design, then the tour of the editor.
use kalka_app::{Command, Kalka, Panel, Welcome};
use kalka_prefs::{Served, Theme, WithAi};
use kalka_ui::{Harness, Key, Mods};
use std::path::PathBuf;
use std::sync::Arc;

fn folder(name: &str) -> PathBuf {
    let f = std::env::temp_dir().join(format!("kalka-welcome-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&f);
    std::fs::create_dir_all(&f).unwrap();
    f
}
/// The app as someone opens it for the first time.
fn new(at: &std::path::Path) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(at.join("own"));
    k.offer_welcome();
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.wait(1.0);
    h
}
/// A server of the person's own, that asks for no key: something to draw with.
fn with_a_model(h: &mut Harness<Kalka>) {
    let s = Served { id: "1".into(), name: "Mine".into(), model: "m".into(), address: "http://localhost:9/v1".into(), ..Served::default() };
    h.app.own.prefs.set(|p| (p.served, p.design_model) = (vec![s], "key:1".into()));
    h.frame()
}
/// The document is laid out by another thread.
fn calm(h: &mut Harness<Kalka>) {
    for _ in 0..6 {
        std::thread::sleep(std::time::Duration::from_millis(40));
        h.wait(0.2)
    }
}
/// Lets the question come.
fn settle(h: &mut Harness<Kalka>) {
    for _ in 0..5 {
        h.wait(0.4)
    }
}
fn go(h: &mut Harness<Kalka>, m: Welcome) {
    h.send(kalka_app::Msg::Welcome(m));
    settle(h)
}
fn to_the_ai(h: &mut Harness<Kalka>) {
    h.key(Key::Enter, Mods::NONE);
    settle(h);
    h.click_text("Mostly with AI");
    settle(h);
    h.click_text("Continue");
    settle(h);
    assert!(h.sees("Which AI do I draw with?"));
}

#[test]
fn the_window_arranges_itself_as_they_answer() {
    let at = folder("asks");
    let mut h = new(&at);
    assert!(h.sees("Hi, I’m Pebble. And you?") && !h.sees("What do you want to create?") && !h.sees("Back"));
    // The field has the keyboard.
    h.type_text("Ada");
    h.key(Key::Enter, Mods::NONE);
    settle(&mut h);
    // The window is behind, with a document that is made up, whole at first.
    assert!(h.sees("How do you want to work?") && h.app.own.prefs.name == "Ada" && h.app.tabs.len() == 1);
    assert!(h.sees("Layers") && h.app.panel == Some(Panel::Layers) && !h.app.is_wide());
    h.click_text("Mostly with AI");
    settle(&mut h);
    assert!(!h.sees("Layers") && h.app.panel == Some(Panel::Agent) && h.app.is_wide() && h.app.own.prefs.with_ai == WithAi::First);
    h.click_text("Mostly by hand");
    settle(&mut h);
    assert!(h.sees("Layers") && !h.app.is_wide() && h.app.own.prefs.with_ai == WithAi::Balanced);
    // By hand too, they know which AIs there are.
    h.key(Key::Enter, Mods::NONE);
    settle(&mut h);
    assert!(h.sees("Which AI do I draw with?"));
    h.click_text("Back");
    settle(&mut h);
    // The arrows choose too.
    h.key(Key::Right, Mods::NONE);
    h.key(Key::Enter, Mods::NONE);
    settle(&mut h);
    assert!(h.sees("Which AI do I draw with?"));
    go(&mut h, Welcome::Next);
    // Only services with a key write down what is said.
    assert!(h.sees("Would you rather talk to me?") && h.sees("ElevenLabs") && h.sees("Later"));
    h.click_text("Later");
    settle(&mut h);
    // Skipping sends nothing.
    assert!(h.sees("Shall we get to know each other?"));
    h.click_text("Skip");
    settle(&mut h);
    // The library that is free is a line under the field, off until they want it.
    assert!(h.sees("What do we draw first?") && h.app.own.prefs.links.is_empty());
    h.click_text("Look at real screens before drawing, with Inspo (free)");
    assert!(!h.app.own.prefs.welcomed);
    h.click_text("Go to Home");
    assert!(h.app.own.prefs.welcomed && h.sees("What do you want to create?") && h.app.own.prefs.links.len() == 1);
    assert!(h.app.tabs.is_empty() && h.app.is_wide(), "the document behind is gone, their choice stays");
    // They are never asked again.
    h.app.offer_welcome();
    h.frame();
    assert!(h.sees("What do you want to create?"));
}

/// Without AI nothing asks about it any more, from the questions to the settings; those bring it back.
#[test]
fn someone_may_want_no_ai_at_all() {
    let at = folder("without");
    let mut h = new(&at);
    h.key(Key::Enter, Mods::NONE);
    settle(&mut h);
    assert!(h.sees("Without AI") && h.sees("Mostly by hand") && h.sees("Mostly with AI"));
    assert!(h.app.own.prefs.with_ai == WithAi::Balanced);
    // One further each time, and no further than the last.
    for (key, way) in [(Key::Right, WithAi::First), (Key::Right, WithAi::First), (Key::Left, WithAi::Balanced), (Key::Left, WithAi::Without), (Key::Left, WithAi::Without)] {
        h.key(key, Mods::NONE);
        assert!(h.app.own.prefs.with_ai == way)
    }
    settle(&mut h);
    assert!(h.sees("Layers") && h.app.panel == Some(Panel::Layers) && !h.app.is_wide());
    h.click_text("Continue");
    settle(&mut h);
    // Neither which AI, nor who writes down what they say.
    assert!(h.sees("Shall we get to know each other?"));
    h.click_text("Back");
    settle(&mut h);
    assert!(h.sees("How do you want to work?"));
    h.click_text("Continue");
    settle(&mut h);
    h.click_text("Skip");
    settle(&mut h);
    assert!(h.sees("What do we draw first?") && h.sees("Phone") && !h.sees("An app screen") && !h.sees("Look at real screens before drawing, with Inspo (free)"));
    h.click_text("Phone");
    settle(&mut h);
    let e = &h.app.now().edit;
    assert!(h.app.own.prefs.welcomed && h.app.tabs.len() == 1 && e.doc.style(e.picked()[0], "width") == "390px");
    // The settings say nothing of it, but where it is chosen.
    h.key(Key::Char(','), Mods::CMD);
    settle(&mut h);
    for page in ["Agent", "Models", "MCP connections"] {
        assert!(!h.sees(page), "{page}")
    }
    h.click_text("Activity");
    settle(&mut h);
    assert!(h.sees("How the app is doing.") && !h.sees("What the AI used"));
    h.click_text("Preferences");
    settle(&mut h);
    h.click_text("Balanced");
    settle(&mut h);
    assert!(h.sees("Agent") && h.sees("Models") && h.sees("MCP connections"));
}

/// What is behind the questions is only seen: neither a press, a key nor a menu reaches it, and it is not kept.
#[test]
fn nothing_reaches_the_window_behind() {
    let at = folder("behind");
    let mut h = new(&at);
    go(&mut h, Welcome::Next);
    let rev = h.app.now().edit.doc.rev();
    h.click_text("Layers");
    h.click(700.0, 150.0);
    h.key(Key::Char('r'), Mods::NONE);
    h.key(Key::Backspace, Mods::NONE);
    h.key(Key::Char('n'), Mods::CMD);
    h.send(kalka_app::Msg::Do(Command::SelectAll));
    h.send(kalka_app::Msg::Do(Command::Delete));
    settle(&mut h);
    assert!(h.app.now().edit.picked().is_empty() && h.app.now().edit.doc.rev() == rev && h.app.now().edit.doc.is_saved() && h.app.tabs.len() == 1);
    h.app.own.prefs.set(|p| (p.wide, p.with_ai) = (true, WithAi::First));
    h.app.panel = Some(Panel::Agent);
    settle(&mut h);
    h.type_text("hello");
    assert!(!h.sees("hello"), "the chat behind has no keyboard");
}

#[test]
fn it_can_be_passed_and_waits_when_something_else_is_opened() {
    let at = folder("passed");
    let mut h = new(&at);
    h.type_text("Lin");
    h.app.add(kalka_app::Tab::new(kalka_files::blank(), None));
    h.frame();
    assert!(!h.sees("Hi, I’m Pebble. And you?") && !h.app.own.prefs.welcomed && h.app.own.prefs.name == "Lin");
    assert!(h.app.tabs.len() == 1 && !h.app.is_home());
    assert!(!h.sees("Let’s draw your first frame. Take this tool."), "the tour comes after the questions");
    h.app.offer_welcome();
    h.wait(1.0);
    h.click_text("Skip");
    assert!(h.app.own.prefs.welcomed && !h.sees("Hi, I’m Pebble. And you?") && h.app.tabs.len() == 1);
}

#[test]
fn an_ai_is_chosen_or_a_key_is_given_beside_the_question() {
    let at = folder("key");
    let mut h = new(&at);
    to_the_ai(&mut h);
    h.click_text("Use an API key");
    assert!(h.sees("Add model") && h.sees("Which AI do I draw with?"));
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.sees("Add model") && h.sees("Which AI do I draw with?"));
    with_a_model(&mut h);
    settle(&mut h);
    assert!(h.sees("Mine") && !h.sees("Later"));
    h.click_text("Continue");
    settle(&mut h);
    assert!(h.sees("Would you rather talk to me?"));
    h.click_text("Groq");
    settle(&mut h);
    assert!(h.sees("Get a key"));
}

/// The model for this computer comes while the other questions are asked. It is a file of the test.
#[test]
fn dictation_on_this_computer_comes_during_the_questions() {
    use sha2::{Digest, Sha256};
    use std::io::{Read, Write};
    let at = folder("ears");
    let mut h = new(&at);
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/", l.local_addr().unwrap());
    // What every language needs is there; its own file comes.
    let common = ["silero_vad.onnx.gz", "tinylid.bin.gz"];
    std::fs::create_dir_all(at.join("own/ears")).unwrap();
    common.iter().for_each(|f| std::fs::write(at.join("own/ears").join(f), [7; 9]).unwrap());
    let hears = |h: &mut Harness<Kalka>, sum: &str| h.app.hear_with("blood-stt".into(), address.clone(), &[("en-ru-uk.tzf.gz", sum, 400_000), (common[0], "", 9), (common[1], "", 9)]);
    let (go_on, may) = std::sync::mpsc::channel::<()>();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let _ = s.read(&mut [0; 4096]);
            let _ = s.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 400000\r\nconnection: close\r\n\r\n");
            let _ = s.write_all(&[7; 200_000]);
            // The rest waits for the test, which looks at the half.
            if may.recv().is_err() {
                return;
            }
            let _ = s.write_all(&[7; 200_000]);
        }
    });
    let sum = Sha256::digest([7; 400_000]).iter().map(|b| format!("{b:02x}")).collect::<String>();
    hears(&mut h, &"0".repeat(64));
    // What came is read before a frame, as in the window.
    if !h.open_gpu() {
        return;
    }
    let shots = std::env::var("KALKA_SHOTS").ok();
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        if let Some(to) = &shots {
            h.shot(&format!("{to}/ears-{name}.png"))
        }
    };
    let until = |h: &mut Harness<Kalka>, words: &str| {
        let from = std::time::Instant::now();
        while !h.sees(words) {
            assert!(from.elapsed().as_secs() < 30, "no {words:?}");
            std::thread::sleep(std::time::Duration::from_millis(5));
            h.wait(0.05)
        }
    };
    to_the_ai(&mut h);
    go(&mut h, Welcome::Next);
    settle(&mut h);
    assert!(h.sees("This computer only") && h.sees("Later"));
    shot(&mut h, "absent");
    // What is not the file announced is said, and can be asked for again.
    h.click_text("Download, 1 MB");
    until(&mut h, "50 %");
    go_on.send(()).unwrap();
    until(&mut h, "What came is not the whole model. Try again.");
    shot(&mut h, "wrong");
    // Stopped, then asked for again.
    hears(&mut h, &sum);
    h.frame();
    h.click_text("Download, 1 MB");
    until(&mut h, "50 %");
    h.click_text("50 %");
    settle(&mut h);
    assert!(h.sees("Download, 1 MB") && h.sees("Later"));
    go_on.send(()).unwrap();
    h.click_text("Download, 1 MB");
    until(&mut h, "50 %");
    settle(&mut h);
    shot(&mut h, "coming");
    h.click_text("Continue");
    settle(&mut h);
    assert!(h.sees("Shall we get to know each other?"));
    go_on.send(()).unwrap();
    until(&mut h, "Dictation works on this computer");
    go(&mut h, Welcome::Back);
    settle(&mut h);
    assert!(h.sees("This computer only") && !h.sees("Download, 1 MB") && h.sees("Continue"));
    shot(&mut h, "there");
    let _ = std::fs::remove_dir_all(at);
}

/// Nothing leaves before the button that says so, and then only the three answers.
#[test]
fn what_they_say_of_themselves_goes_when_they_send_it() {
    use std::io::{Read, Write};
    let at = folder("about");
    let mut h = new(&at);
    h.type_text("Ada");
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    h.app.answers_go_to(format!("http://{}/hello", l.local_addr().unwrap()));
    (0..4).for_each(|_| go(&mut h, Welcome::Next));
    assert!(h.sees("Shall we get to know each other?") && h.sees("Skip") && !h.sees("Send my answers"));
    h.click_text("Designer");
    h.click_text("2 to 10");
    h.click_text("Founder");
    h.click_text("YouTube");
    h.click_text("YouTube");
    settle(&mut h);
    l.set_nonblocking(true).unwrap();
    assert!(l.accept().is_err());
    l.set_nonblocking(false).unwrap();
    let got = std::thread::spawn(move || {
        let (mut s, _) = l.accept().unwrap();
        let (mut all, mut some) = (Vec::new(), [0; 4096]);
        while !all.ends_with(b"}") {
            let n = s.read(&mut some).unwrap();
            all.extend_from_slice(&some[..n])
        }
        s.write_all(b"HTTP/1.1 204 No Content\r\nconnection: close\r\n\r\n").unwrap();
        String::from_utf8(all).unwrap()
    });
    h.click_text("Send my answers");
    let got = got.join().unwrap();
    let said: serde_json::Value = serde_json::from_str(got.split("\r\n\r\n").nth(1).unwrap()).unwrap();
    assert_eq!(said, serde_json::json!({ "job": "founder", "team": "2-10", "source": "" }));
    assert!(!got.contains("Ada"));
    h.until(|k| k.notice.as_deref() == Some("Thank you! The Kalka team has your answers."));
    settle(&mut h);
    assert!(h.sees("What do we draw first?"));
}

#[test]
fn the_first_design_begins_from_an_idea_a_site_or_nothing() {
    let at = folder("first");
    let mut h = new(&at);
    to_the_ai(&mut h);
    // Whatever this computer has.
    (0..3).for_each(|_| go(&mut h, Welcome::Next));
    h.click_text("A home page");
    h.type_text("a bakery");
    assert!(h.sees("A home page for a bakery"));
    // An idea gives way to another, what the person wrote does not.
    h.click_text("An app screen");
    assert!(h.sees("A home page for a bakery An app screen to "));
    h.key(Key::Char('a'), Mods::CMD);
    h.key(Key::Backspace, Mods::NONE);
    h.click_text("A home page");
    h.click_text("An app screen");
    assert!(h.sees("An app screen to "));
    h.type_text("cook");
    h.key(Key::Char('a'), Mods::CMD);
    h.key(Key::Backspace, Mods::NONE);
    h.click_text("Start from a site");
    h.type_text("127.0.0.1:9/none");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.app.own.prefs.welcomed && !h.sees("What do we draw first?") && h.sees("Open from a URL"));
    let at = folder("nothing");
    let mut h = new(&at);
    (0..5).for_each(|_| go(&mut h, Welcome::Next));
    h.click_text("Blank page");
    assert!(h.app.own.prefs.welcomed && h.app.tabs.len() == 1 && h.app.now().name() == "Untitled" && h.sees("Let’s draw your first frame. Take this tool."));
}

/// Each gesture is made for real, and Pebble makes those one does not want to make.
#[test]
fn the_tour_is_done_by_hand_once() {
    let at = folder("tour");
    let mut h = new(&at);
    // The gestures of the canvas need one.
    if !h.open_gpu() {
        return;
    }
    h.click_text("Skip");
    h.app.add(kalka_app::Tab::new(kalka_files::blank(), None));
    calm(&mut h);
    let was = h.app.panel;
    assert!(h.sees("Let’s draw your first frame. Take this tool."));
    h.key(Key::Char('f'), Mods::NONE);
    settle(&mut h);
    assert!(h.sees("Now drag on the canvas."), "{:?}", h.app.now().edit.tool);
    h.drag((600.0, 300.0), (900.0, 600.0));
    calm(&mut h);
    assert!(h.sees("Now give it a color, right here."));
    h.click_text("Show me");
    settle(&mut h);
    assert!(h.sees("All about what you pick is in this panel: its size, its colors, its text, its effects."));
    h.click_text("Next");
    settle(&mut h);
    for (panel, about) in [(Panel::Code, "What you draw is already real HTML and CSS, yours to read and to copy."), (Panel::Agent, "Tell me what you want, in your own words. I draw on the canvas, next to you."), (Panel::Folder, "Your design is a folder on your computer. It stays yours, with or without Kalka."), (Panel::History, "Kalka keeps versions by itself while you work. You can always come back to one.")] {
        assert!(!h.sees(about) && h.app.panel != Some(panel), "{about}");
        h.click_text("Show me");
        settle(&mut h);
        assert!(h.app.panel == Some(panel) && h.sees(about), "{about}");
        h.click_text(if panel == Panel::History { "Done" } else { "Next" });
        settle(&mut h)
    }
    assert!(!h.sees("Kalka keeps versions by itself while you work. You can always come back to one.") && h.app.own.prefs.toured && h.app.panel == was);
    h.app.add(kalka_app::Tab::new(kalka_files::blank(), None));
    settle(&mut h);
    assert!(!h.sees("Let’s draw your first frame. Take this tool."));
}

/// The app as it really opens the first time.
fn with_the_opening(at: &std::path::Path) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(at.join("own"));
    k.open_welcome();
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.wait(0.1);
    h
}

#[test]
fn a_key_passes_the_opening() {
    let at = folder("film");
    let mut h = with_the_opening(&at);
    assert!(!h.sees("Hi, I’m Pebble. And you?"));
    h.wait(1.0);
    assert!(!h.sees("Hi, I’m Pebble. And you?"));
    h.key(Key::Char('x'), Mods::NONE);
    assert!(h.sees("Hi, I’m Pebble. And you?"));
    h.wait(1.2);
    h.type_text("Ada");
    h.key(Key::Enter, Mods::NONE);
    settle(&mut h);
    assert!(h.sees("How do you want to work?") && h.app.own.prefs.name == "Ada");
}

#[test]
fn the_opening_ends_by_itself_and_is_not_played_when_all_is_still() {
    let at = folder("film-end");
    let mut h = with_the_opening(&at);
    h.wait(3.2);
    assert!(!h.sees("Hi, I’m Pebble. And you?"));
    h.wait(0.2);
    h.wait(1.2);
    assert!(h.sees("Hi, I’m Pebble. And you?"));
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(at.join("still"));
    k.own.prefs.set(|p| p.animations = kalka_prefs::Animations::Off);
    k.open_welcome();
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.frame();
    assert!(h.sees("Hi, I’m Pebble. And you?"));
}

/// `KALKA_SHOTS=folder` takes a picture of each question and of each stop of the tour.
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    for (theme, name, language) in [(Theme::Dark, "dark", "fr"), (Theme::Light, "light", "fr"), (Theme::Light, "ja", "ja")] {
        let at = folder(&format!("shots-{name}"));
        let mut h = new(&at);
        h.app.own.prefs.set(|p| (p.theme, p.language, p.color) = (theme, language.into(), 2));
        h.scale = 2.0;
        assert!(h.open_gpu());
        h.app.answers_go_to("http://127.0.0.1:9/".into());
        let mut n = 0;
        let mut shot = |h: &mut Harness<Kalka>, what: &str| {
            // The document behind is drawn by another thread.
            for _ in 0..6 {
                std::thread::sleep(std::time::Duration::from_millis(60));
                h.wait(0.5)
            }
            n += 1;
            h.shot(&format!("{to}/{name}-{n}-{what}.png"))
        };
        shot(&mut h, "name");
        h.type_text("Ada");
        for (what, m) in [("hand", Welcome::Next), ("without", Welcome::Way(WithAi::Without)), ("ai", Welcome::Way(WithAi::First)), ("which", Welcome::Next), ("voice", Welcome::Next), ("about", Welcome::Next), ("first", Welcome::Next)] {
            h.send(kalka_app::Msg::Welcome(m));
            shot(&mut h, what);
            if what == "voice" {
                h.click_text("Groq");
                shot(&mut h, "key");
                h.key(Key::Esc, Mods::NONE)
            }
        }
        // Without AI: how it is chosen, then the first design.
        h.app.answers_go_to("http://127.0.0.1:9/".into());
        (0..4).for_each(|_| go(&mut h, Welcome::Back));
        go(&mut h, Welcome::Way(WithAi::Without));
        shot(&mut h, "without");
        go(&mut h, Welcome::Next);
        go(&mut h, Welcome::Next);
        shot(&mut h, "first-without");
        go(&mut h, Welcome::Blank);
        shot(&mut h, "tour-without");
        h.key(Key::Char(','), Mods::CMD);
        shot(&mut h, "settings-without")
    }
}

/// Where the pictures of a film go, and where the pointer is, drawn as a ring.
struct Reel {
    out: std::io::BufWriter<std::fs::File>,
    hand: (f32, f32),
}
impl Reel {
    /// So many seconds, while the pointer goes there.
    fn film(&mut self, h: &mut Harness<Kalka>, seconds: f32, to: (f32, f32)) {
        use std::io::Write;
        let (from, n) = (self.hand, (seconds * 60.0).round().max(1.0) as u32);
        for i in 1..=n {
            if from != to {
                let t = i as f32 / n as f32;
                let t = t * t * (3.0 - 2.0 * t);
                self.hand = (from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t);
                h.event(kalka_ui::Event::Move { x: self.hand.0, y: self.hand.1 })
            }
            h.wait(1.0 / 60.0);
            let (w, _, mut p) = h.pixels().unwrap();
            for y in -9i32..=9 {
                for x in -9i32..=9 {
                    let far = ((x * x + y * y) as f32).sqrt();
                    let at = (self.hand.1 as i32 + y) * w as i32 + self.hand.0 as i32 + x;
                    if far < 9.0 && at >= 0 && let Some(c) = p.get_mut(at as usize * 4..at as usize * 4 + 3) {
                        c.iter_mut().for_each(|c| *c = if far > 6.5 { 255 } else { (*c as u32 * 4 / 10) as u8 })
                    }
                }
            }
            self.out.write_all(&p).unwrap()
        }
    }
    fn click(&mut self, h: &mut Harness<Kalka>, at: (f32, f32)) {
        use kalka_ui::{Button, Event};
        self.film(h, 0.7, at);
        h.event(Event::Down(Button::Left));
        self.film(h, 0.08, at);
        h.event(Event::Up(Button::Left))
    }
}

/// `KALKA_TOUR_FILM=file` writes the tour as someone does it, like the film of the questions.
#[test]
fn how_the_tour_goes() {
    use kalka_ui::{Button, Event};
    let Ok(to) = std::env::var("KALKA_TOUR_FILM") else { return };
    let dark = std::env::var("KALKA_DARK").is_ok();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(folder(&format!("tour-goes-{dark}")).join("own"));
    k.own.prefs.set(|p| (p.theme, p.language, p.welcomed) = (if dark { Theme::Dark } else { Theme::Light }, "fr".into(), true));
    let mut h = Harness::new(k, 1440.0, 900.0);
    assert!(h.open_gpu());
    h.app.add(kalka_app::Tab::new(kalka_files::blank(), None));
    h.frame();
    h.moves();
    let mut r = Reel { out: std::io::BufWriter::new(std::fs::File::create(to).unwrap()), hand: (980.0, 520.0) };
    r.film(&mut h, 2.0, (980.0, 520.0));
    // The tool under Pebble, then the frame.
    let says = h.find(kalka_app::t("Let’s draw your first frame. Take this tool.")).unwrap();
    let tool = h.tipped(kalka_app::t("Frame")).map_or((says.x, says.y), |t| t.center());
    r.click(&mut h, tool);
    r.film(&mut h, 3.0, (tool.0 + 60.0, 720.0));
    r.film(&mut h, 0.6, (560.0, 260.0));
    h.event(Event::Down(Button::Left));
    r.film(&mut h, 1.0, (860.0, 640.0));
    h.event(Event::Up(Button::Left));
    r.film(&mut h, 1.4, (860.0, 640.0));
    let mut words = |h: &mut Harness<Kalka>, w: &'static str, stays: f32| {
        let at = h.find(kalka_app::t(w)).unwrap_or_else(|| panic!("{w}")).center();
        r.click(h, at);
        r.film(h, stays, at)
    };
    words(&mut h, "Show me", 2.6);
    words(&mut h, "Next", 1.6);
    for i in 0..4 {
        words(&mut h, "Show me", 2.6);
        words(&mut h, if i == 3 { "Done" } else { "Next" }, 1.4)
    }
}

/// `KALKA_FILM=file` writes the questions as someone answers them, 60 raw pictures of 1440 by 900 a second;
/// `KALKA_DARK` in the dark theme, `KALKA_OPENING` the opening alone. A ring is where the pointer is.
#[test]
fn how_it_goes() {
    use kalka_ui::{Button, Event};
    let Ok(to) = std::env::var("KALKA_FILM") else { return };
    let at = folder(&format!("goes-{}", std::env::var("KALKA_DARK").is_ok()));
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(at.join("own"));
    let theme = if std::env::var("KALKA_DARK").is_ok() { Theme::Dark } else { Theme::Light };
    k.own.prefs.set(|p| (p.theme, p.language, p.color) = (theme, std::env::var("KALKA_WORDS").unwrap_or("fr".into()), 2));
    k.open_welcome();
    let mut h = Harness::new(k, 1440.0, 900.0);
    assert!(h.open_gpu());
    h.frame();
    h.moves();
    let mut reel = Reel { out: std::io::BufWriter::new(std::fs::File::create(to).unwrap()), hand: (1100.0, -40.0) };
    let mut film = |h: &mut Harness<Kalka>, seconds: f32, to: (f32, f32)| reel.film(h, seconds, to);
    film(&mut h, 4.6, (1100.0, -40.0));
    if std::env::var("KALKA_OPENING").is_ok() {
        return;
    }
    film(&mut h, 0.8, (1100.0, 720.0));
    for c in ["B", "a", "u", "r", "i", "c", "e"] {
        h.type_text(c);
        film(&mut h, 0.11, (1100.0, 720.0))
    }
    film(&mut h, 0.6, (1100.0, 720.0));
    h.key(Key::Enter, Mods::NONE);
    film(&mut h, 4.4, (1100.0, 720.0));
    for (words, stays) in [("Mostly with AI", 3.0), ("Mostly by hand", 2.0), ("Mostly with AI", 1.4), ("Continue", 2.4), ("Continue", 4.6), ("Later", 1.0), ("Designer", 0.3), ("2 to 10", 0.3), ("YouTube", 0.5), ("Send my answers", 2.4)] {
        let Some(r) = h.find(&kalka_app::t(words)).or_else(|| h.find(words)) else { continue };
        let to = (r.x + r.w / 2.0, r.y + r.h / 2.0);
        film(&mut h, 0.6, to);
        h.event(Event::Down(Button::Left));
        film(&mut h, 0.08, to);
        h.event(Event::Up(Button::Left));
        film(&mut h, stays, to)
    }
    for c in "Une page d’accueil pour ma boulangerie".chars() {
        h.type_text(&c.to_string());
        film(&mut h, 0.04, (1100.0, 760.0))
    }
    film(&mut h, 0.7, (1100.0, 760.0));
    // A service that never answers: the first moment of the work is what is shown.
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let s = Served { id: "1".into(), name: "Claude".into(), model: "m".into(), address: format!("http://{}/v1", l.local_addr().unwrap()), ..Served::default() };
    h.app.own.prefs.set(|p| (p.served, p.design_model) = (vec![s], "key:1".into()));
    h.key(Key::Enter, Mods::NONE);
    film(&mut h, 3.0, (1100.0, 760.0));
}
