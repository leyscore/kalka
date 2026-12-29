// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Comments, left and answered in the app.
use kalka_app::{Kalka, Tab};
use kalka_notes::{Author, Message, Stand, Thread, threads};
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
fn open() -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 500.0));
    d.read_nodes(r##"<div data-kalka-name="Card" style="position:absolute;left:40px;top:60px;width:200px;height:120px;background:#2f5bea"></div>"##, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    k.own.prefs.set(|p| p.name = "Ada".into());
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return None;
    }
    calm(&mut h);
    Some(h)
}
/// The canvas starts after the rail and the layers, under the bar.
const STAGE: (f32, f32) = (356.0, 45.0);
/// A point of the canvas, in the window.
fn at(h: &Harness<Kalka>, x: f32, y: f32) -> (f32, f32) {
    let (x, y) = h.app.now().edit.camera.to_view(x, y);
    (STAGE.0 + x, STAGE.1 + y)
}
fn all(h: &Harness<Kalka>) -> Vec<Thread> {
    threads(&h.app.now().edit.doc)
}
fn leave(h: &mut Harness<Kalka>, x: f32, y: f32, words: &str) {
    h.key(Key::Char('c'), Mods::NONE);
    assert!(h.sees("Post") || !h.app.now().edit.is_busy());
    let (x, y) = at(h, x, y);
    h.click(x, y);
    h.frame();
    h.type_text(words);
    h.key(Key::Enter, Mods::NONE);
    h.frame();
    // The card, then the mode.
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    h.frame()
}
/// Someone else's words, as they come from the file or another computer.
fn answer(h: &mut Harness<Kalka>, id: &str, name: &str, words: &str, mentions: &[&str]) {
    let at = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64 + 5;
    let mut m = Message::new(format!("{name}{at}"), Author { name: name.into(), ..Author::default() }, words, at);
    m.mentions = mentions.iter().map(|m| m.to_string()).collect();
    kalka_notes::change(&mut h.app.now_mut().edit.doc, id, |t| t.reply(m, None));
    h.frame();
    h.frame()
}

#[test]
fn a_comment_is_left_on_a_layer_answered_and_resolved() {
    let Some(mut h) = open() else { return };
    leave(&mut h, 100.0, 100.0, "Shorter");
    let t = all(&h).remove(0);
    let steps = h.app.now().edit.doc.can_undo();
    let layer = h.app.now().edit.doc.by_kalka_id(&t.at.layer).expect("it is on the card");
    assert_eq!((h.app.now().edit.doc.layer_name(layer).as_str(), t.messages[0].text.as_str(), t.messages[0].by.name.as_str()), ("Card", "Shorter", "Ada"));
    assert!((t.at.x - 60.0).abs() < 1.0 && (t.at.y - 40.0).abs() < 1.0, "{:?}", t.at);
    // Undo is for the design.
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!((all(&h).len(), h.app.now().edit.doc.is_saved()), (1, false), "{steps}");
    // A press on its pin opens it.
    let (x, y) = at(&h, 100.0, 100.0);
    h.click(x + 5.0, y - 5.0);
    h.frame();
    assert!(h.sees("Shorter") && !h.sees("Cancel"));
    h.type_text("@agent do it");
    assert!(h.sees("@agent will pick this up"));
    h.key(Key::Enter, Mods::NONE);
    h.frame();
    let t = all(&h).remove(0);
    assert_eq!((t.messages.len(), t.agent.clone()), (2, Some(("agent".into(), Stand::Waiting))));
    assert!(h.sees("Waiting for agent"));
    let r = h.tipped("Resolve").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    h.frame();
    assert!(all(&h)[0].resolved && !h.sees("Shorter"));
}

#[test]
fn a_pin_moves_and_a_name_is_completed() {
    let Some(mut h) = open() else { return };
    leave(&mut h, 100.0, 100.0, "Here");
    let id = all(&h)[0].id.clone();
    answer(&mut h, &id, "Bob Martin", "Why?", &[]);
    let (from, to) = (at(&h, 100.0, 100.0), at(&h, 300.0, 400.0));
    h.drag((from.0 + 5.0, from.1 - 5.0), (to.0 + 5.0, to.1 - 5.0));
    h.frame();
    let t = all(&h).remove(0);
    let board = h.app.now().edit.doc.by_kalka_id(&t.at.layer).unwrap();
    assert!(h.app.now().edit.doc.is_artboard(board) && (t.at.x - 300.0).abs() < 1.5 && (t.at.y - 400.0).abs() < 1.5, "{:?}", t.at);
    h.click(to.0 + 5.0, to.1 - 5.0);
    h.frame();
    h.type_text("Yes @bo");
    h.frame();
    h.click_text("@Bob Martin");
    h.frame();
    h.type_text("see");
    h.key(Key::Enter, Mods::NONE);
    let m = all(&h).remove(0).messages.pop().unwrap();
    assert_eq!((m.text.as_str(), m.mentions), ("Yes @Bob Martin see", vec!["Bob Martin".to_string()]))
}

#[test]
fn the_panel_says_what_is_new_and_goes_there() {
    let Some(mut h) = open() else { return };
    leave(&mut h, 300.0, 400.0, "Mine");
    h.app.panel = Some(kalka_app::Panel::Comments);
    h.frame();
    assert!(h.sees("Mine") && !h.sees("1 unread"));
    let id = all(&h)[0].id.clone();
    answer(&mut h, &id, "Bob", "Done", &["Ada"]);
    assert!(h.sees("1 unread") && h.sees("On Page 1, 1 reply"));
    h.click_text("For you");
    assert!(h.sees("Mine"));
    h.click_text("Reply");
    calm(&mut h);
    assert!(h.sees("Done") && !h.sees("1 unread"));
    // It is in the middle of the canvas.
    let t = h.app.now();
    let (x, y) = t.edit.camera.to_view(300.0, 400.0);
    assert!((x - t.edit.view.0 / 2.0).abs() < 1.0 && (y - t.edit.view.1 / 2.0).abs() < 1.0, "{x} {y}");
    h.click_text("Resolved");
    assert!(h.sees("Nothing resolved yet"));
}

#[test]
fn share_leads_to_a_server_first() {
    let Some(mut h) = open() else { return };
    h.click_text("Share");
    calm(&mut h);
    assert!(h.sees("Share this file") && !h.sees("Public link") && h.sees("Prepare for developers"));
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{to}/share-alone.png"));
        h.light = true;
        h.app.own.prefs.set(|p| (p.language, p.theme) = ("fr".into(), kalka_prefs::Theme::Light));
        calm(&mut h);
        h.shot(&format!("{to}/share-light-fr.png"));
        h.app.own.prefs.set(|p| p.language = "en".into());
        calm(&mut h);
    }
    h.click_text("Change");
    h.key(kalka_ui::Key::Char('a'), kalka_ui::Mods::CMD);
    h.type_text("Zoe");
    h.key(kalka_ui::Key::Enter, kalka_ui::Mods::NONE);
    assert!(h.sees("Others see you as Zoe"));
    // The same button closes it.
    h.click_text("Share");
    assert!(!h.sees("Share this file"));
    // The document goes away with its panel open.
    h.click_text("Share");
    h.click_text("Sign in to a server");
    assert!(!h.sees("Share this file") && h.sees("Continue"));
}

/// `KALKA_SHOTS=folder cargo test -p kalka-app --test people pictures`
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    let mut h = open().unwrap();
    h.scale = 2.0;
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        calm(h);
        h.shot(&format!("{to}/people-{name}.png"))
    };
    h.app.panel = Some(kalka_app::Panel::Comments);
    shot(&mut h, "none");
    h.key(Key::Char('c'), Mods::NONE);
    shot(&mut h, "place");
    let (x, y) = at(&h, 100.0, 100.0);
    h.click(x, y);
    shot(&mut h, "draft");
    h.type_text("The title is too long for a phone. Could it be on two lines at most, and a little smaller?");
    h.key(Key::Enter, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    leave(&mut h, 300.0, 400.0, "Is this grey readable? 👀 👩🏽‍💻");
    let (one, two) = (all(&h)[0].id.clone(), all(&h)[1].id.clone());
    answer(&mut h, &one, "Bob Martin", "Two lines at 22 px, I will try it today.", &["Ada"]);
    kalka_notes::change(&mut h.app.now_mut().edit.doc, &one, |t| {
        t.messages[0].react("👍", "Bob Martin");
        t.messages[0].react("❤️", "Ada");
        t.messages[1].by.client = true;
        t.agent = Some(("agent".into(), Stand::Failed))
    });
    answer(&mut h, &two, "Cy", "No", &[]);
    shot(&mut h, "list");
    let r = h.find("Bob Martin");
    assert!(r.is_none());
    h.click_text("The title is too long for a phone. Could it be on two lines at most, and a little smaller?");
    calm(&mut h);
    shot(&mut h, "thread");
    let r = h.tipped("Add a reaction").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    h.type_text("@b");
    shot(&mut h, "reactions");
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Light);
    shot(&mut h, "light");
}

#[test]
fn a_long_talk_opens_at_its_last_words() {
    let Some(mut h) = open() else { return };
    leave(&mut h, 100.0, 100.0, "First words");
    let id = all(&h)[0].id.clone();
    for i in 0..12 {
        answer(&mut h, &id, "Bob", &format!("Answer {i}"), &[])
    }
    let (x, y) = at(&h, 100.0, 100.0);
    h.click(x + 5.0, y - 5.0);
    h.wait(0.1);
    // What is out of the box that scrolls is not shown.
    assert!(h.find("Answer 11").is_some_and(|r| r.bottom() < 900.0) && !h.sees("First words"));
    answer(&mut h, &id, "Bob", "One more", &[]);
    assert!(h.sees("One more"));
}
