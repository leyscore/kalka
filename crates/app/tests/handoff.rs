// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a design tells its developers, in the app.
use kalka_app::{Command, Kalka, Msg, Panel, Tab};
use kalka_doc::Id;
use kalka_notes::{Status, develop, links, reviews, threads};
use kalka_ui::{Harness, Key, Mods};
use std::sync::{Arc, Mutex};

fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
fn open() -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 500.0));
    let page = r##"<div data-kalka-name="Card" style="position:absolute;left:40px;top:60px;width:200px;height:120px;background:#2f5bea;border-radius:12px;display:flex;gap:8px;padding:16px"></div>
<div data-kalka-name="Button" style="position:absolute;left:40px;top:240px;width:120px;height:40px;background:#1f7a3d"></div>"##;
    d.read_nodes(page, board);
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
fn layer(h: &Harness<Kalka>, name: &str) -> Id {
    let e = &h.app.now().edit;
    e.doc.walk(e.body()).find(|i| e.doc.layer_name(*i) == name).unwrap()
}
fn pick(h: &mut Harness<Kalka>, names: &[&str]) {
    let ids: Vec<Id> = names.iter().map(|n| layer(h, n)).collect();
    h.app.now_mut().edit.pick(ids);
    h.frame()
}
fn press(h: &mut Harness<Kalka>, tip: &str) {
    let r = h.tipped(tip).unwrap_or_else(|| panic!("no button {tip}"));
    h.click(r.x + r.w / 2.0, r.y + r.h / 2.0);
    h.frame()
}
fn annotate(h: &mut Harness<Kalka>, on: &str, words: &str) {
    pick(h, &[on]);
    h.key(Key::Char('t'), Mods::SHIFT);
    h.frame();
    h.type_text(words);
    h.key(Key::Enter, Mods::NONE);
    h.frame()
}

#[test]
fn a_note_is_written_given_a_category_and_points_at_the_style() {
    let Some(mut h) = open() else { return };
    annotate(&mut h, "Card", "Grows with its words");
    let doc = |h: &Harness<Kalka>| threads(&h.app.now().edit.doc);
    let t = doc(&h).remove(0);
    assert_eq!((t.messages[0].text.as_str(), t.messages[0].by.name.as_str(), h.app.panel), ("Grows with its words", "Ada", Some(Panel::Code)));
    h.click_text("No category");
    h.click_text("Interaction");
    h.click_text("Pin a property");
    h.click_text("border-radius");
    h.click_text("Pin a property");
    h.click_text("background");
    h.frame();
    let n = doc(&h).remove(0).note.unwrap();
    assert_eq!((n.category.as_str(), n.pins), ("interaction", vec!["fills".to_string(), "cornerRadius".into()]));
    assert!(h.sees("12px") && h.sees("#2f5bea"));
    // Each is a step of undo, unlike comments.
    h.key(Key::Esc, Mods::NONE);
    h.app.now_mut().edit.doc.undo();
    assert_eq!(doc(&h)[0].note.as_ref().unwrap().pins, ["cornerRadius"]);
    // A category of the document's own.
    pick(&mut h, &["Card"]);
    h.click_text("Interaction");
    h.click_text("Manage categories…");
    h.frame();
    h.type_text("Motion");
    h.key(Key::Enter, Mods::NONE);
    press(&mut h, "Close");
    let own = develop::categories(&h.app.now().edit.doc).remove(0);
    assert_eq!((own.label.as_str(), &doc(&h)[0].note.as_ref().unwrap().category), ("Motion", &own.id));
    press(&mut h, "Delete");
    assert!(doc(&h).is_empty())
}

#[test]
fn measures_are_kept_between_layers_and_follow_them() {
    let Some(mut h) = open() else { return };
    h.app.panel = Some(Panel::Code);
    pick(&mut h, &["Card", "Button"]);
    press(&mut h, "Keep measurement");
    assert!(h.sees("60px to Button"));
    pick(&mut h, &["Card"]);
    press(&mut h, "Keep measurement");
    assert!(h.sees("200px across Card"));
    let b = layer(&h, "Button");
    let d = &mut h.app.now_mut().edit.doc;
    d.begin("Move");
    d.set_style(b, "top", "300px");
    d.commit();
    calm(&mut h);
    assert!(h.sees("120px to Button"));
}

#[test]
fn a_ready_frame_that_changes_is_to_look_at_again() {
    let Some(mut h) = open() else { return };
    h.app.panel = Some(Panel::Code);
    pick(&mut h, &["Home"]);
    h.click_text("No status");
    h.click_text("Ready for dev");
    h.frame();
    let at = |h: &Harness<Kalka>| reviews(&h.app.now().edit.doc)[0].status;
    assert_eq!((at(&h), reviews(&h.app.now().edit.doc)[0].by.as_str()), (Status::Ready, "Ada"));
    // A note, a link and an id are not the design.
    annotate(&mut h, "Card", "A note");
    pick(&mut h, &["Home"]);
    h.click_text("https://");
    h.type_text("not a link");
    h.key(Key::Enter, Mods::NONE);
    h.frame();
    assert!(h.sees("Enter a web link that starts with http:// or https://."));
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("https://example.com/ticket");
    h.key(Key::Enter, Mods::NONE);
    h.frame();
    let (home, d) = (layer(&h, "Home"), &h.app.now().edit.doc);
    assert_eq!((links::read(d, home)[0].label(), at(&h)), ("example.com/ticket", Status::Ready));
    let seen = Arc::new(Mutex::new(String::new()));
    let to = seen.clone();
    h.app.browse = Arc::new(move |u| {
        *to.lock().unwrap() = u.into();
        true
    });
    h.click_text("example.com/ticket");
    assert_eq!(*seen.lock().unwrap(), "https://example.com/ticket");
    let b = layer(&h, "Button");
    let d = &mut h.app.now_mut().edit.doc;
    d.begin("Color");
    d.set_style(b, "background", "#ff0000");
    d.commit();
    h.frame();
    assert_eq!(at(&h), Status::Changed);
    // The lists of the comments panel go there.
    h.app.panel = Some(Panel::Comments);
    h.app.now_mut().edit.pick([]);
    h.frame();
    press(&mut h, "For developers");
    assert!(h.sees("A note") && h.sees("On Page 1, by Ada"));
    h.click_text("On Page 1, by Ada");
    calm(&mut h);
    assert_eq!(h.app.now().edit.one(), Some(layer(&h, "Home")))
}

#[test]
fn a_page_is_prepared_as_files_for_developers() {
    let Some(mut h) = open() else { return };
    let root = std::env::temp_dir().join(format!("kalka-prepare-{}", std::process::id()));
    std::fs::create_dir_all(&root).unwrap();
    let doc = kalka_files::blank();
    h.app.add(Tab::new(doc, Some(kalka_files::Folder::look(&root).unwrap())));
    h.send(Msg::Do(Command::Prepare));
    assert!(h.sees("This page has no frame. Add the screens to hand off, then come back."));
    h.key(Key::Esc, Mods::NONE);
    let d = &mut h.app.now_mut().edit.doc;
    kalka_files::add_artboard(d, 0, "Home", (0.0, 0.0, 400.0, 500.0));
    calm(&mut h);
    h.send(Msg::Do(Command::Prepare));
    assert!(h.sees("400 × 500"));
    // It follows the design, which stays in reach.
    let d = &mut h.app.now_mut().edit.doc;
    d.begin("Add");
    kalka_files::add_artboard(d, 0, "Cart", (500.0, 0.0, 390.0, 844.0));
    d.commit();
    calm(&mut h);
    calm(&mut h);
    h.click_text("390 × 844");
    h.click_text("In your design’s folder");
    h.until(|k| k.notice.is_some());
    assert_eq!(h.app.notice.as_deref(), Some("The handoff is written in the “handoff” folder of your design."));
    let read = |f: &str| std::fs::read_to_string(root.join("handoff").join(f)).unwrap();
    assert!(read("README.md").contains("- [Home](screens/home.html), 400 × 500"));
    assert!(read("screens/home.html").contains("Home") || read("screens/home.html").contains("400px"));
    std::fs::remove_dir_all(root).unwrap()
}

/// The repository it goes to is another folder of this computer.
#[test]
fn a_page_goes_to_developers_as_a_pull_request() {
    let git = |at: &std::path::Path, args: &[&str]| {
        let out = std::process::Command::new("git").arg("-C").arg(at).args(args).output().unwrap();
        assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
        String::from_utf8(out.stdout).unwrap()
    };
    let Some(mut h) = open() else { return };
    let base = std::env::temp_dir().join(format!("kalka-pull-{}", std::process::id()));
    let (host, root) = (base.join("host.git"), base.join("design"));
    for d in [&host, &root] {
        std::fs::create_dir_all(d).unwrap()
    }
    let own = base.join("own");
    std::fs::write(&own, format!("[url \"{}\"]\n  insteadOf = https://github.com/ada/site.git\n[user]\n  name = Ada\n  email = ada@example.com\n", host.display())).unwrap();
    // SAFETY: nothing else in these tests reads what the environment says while this writes it.
    unsafe { std::env::set_var("GIT_CONFIG_GLOBAL", &own) };
    git(&host, &["init", "--bare"]);
    git(&root, &["init"]);
    std::fs::write(root.join("notes.txt"), "mine").unwrap();
    git(&root, &["add", "."]);
    git(&root, &["commit", "-m", "First"]);
    git(&root, &["remote", "add", "origin", "https://github.com/ada/site.git"]);
    let was = git(&root, &["branch"]);
    let mut doc = kalka_files::blank();
    kalka_files::add_artboard(&mut doc, 0, "Home", (0.0, 0.0, 400.0, 500.0));
    h.app.add(Tab::new(doc, Some(kalka_files::Folder::look(&root).unwrap())));
    let seen = Arc::new(Mutex::new(String::new()));
    let to = seen.clone();
    h.app.browse = Arc::new(move |u| {
        *to.lock().unwrap() = u.into();
        true
    });
    calm(&mut h);
    let until = |h: &mut Harness<Kalka>, ready: &dyn Fn(&Harness<Kalka>) -> bool| {
        for _ in 0..500 {
            if ready(h) {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
            kalka_ui::App::woken(&mut h.app, &mut h.host.cx());
            h.frame()
        }
        panic!("it never came, {:?}", h.app.notice)
    };
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        if let Ok(to) = std::env::var("KALKA_SHOTS") {
            h.shot(&format!("{to}/pull-{name}.png"))
        }
    };
    h.send(Msg::Do(Command::Prepare));
    until(&mut h, &|h| h.sees("As a pull request"));
    shot(&mut h, "start");
    h.click_text("As a pull request");
    until(&mut h, &|h| h.sees("Cancel"));
    shot(&mut h, "ready");
    // Nothing left before the person said so.
    assert!(git(&host, &["branch"]).is_empty());
    h.click_text("Send");
    until(&mut h, &|_| !seen.lock().unwrap().is_empty());
    shot(&mut h, "sent");
    let branch = git(&host, &["branch"]).trim().to_string();
    assert!(h.sees(&format!("Sent on the branch “{branch}”. Your browser opens the pull request.")));
    assert_eq!(*seen.lock().unwrap(), format!("https://github.com/ada/site/compare/{branch}?expand=1"));
    assert_eq!(git(&host, &["ls-tree", "-r", "--name-only", &branch]), "handoff/README.md\nhandoff/screens/home.assets/kalka.css\nhandoff/screens/home.html\nnotes.txt\n");
    assert!(!root.join("handoff").exists() && git(&root, &["branch"]) == was);
    // Made ready and left there: nothing of it stays in the repository.
    h.send(Msg::Do(Command::Prepare));
    until(&mut h, &|h| h.sees("As a pull request"));
    h.click_text("As a pull request");
    until(&mut h, &|h| h.sees("Cancel"));
    assert!(git(&root, &["for-each-ref"]).contains("refs/kalka/offer"));
    press(&mut h, "Close");
    until(&mut h, &|_| !git(&root, &["for-each-ref"]).contains("refs/kalka/offer"));
    std::fs::remove_dir_all(base).unwrap()
}

/// `KALKA_SHOTS=folder cargo test -p kalka-app --test handoff pictures`
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    let mut h = open().unwrap();
    h.scale = 2.0;
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        calm(h);
        h.shot(&format!("{to}/handoff-{name}.png"))
    };
    annotate(&mut h, "Card", "The card grows with its words, up to three lines. Then the words are cut.");
    h.click_text("No category");
    h.click_text("Behavior");
    h.click_text("Pin a property");
    h.click_text("border-radius");
    annotate(&mut h, "Button", "Goes to the checkout");
    pick(&mut h, &["Card", "Button"]);
    press(&mut h, "Keep measurement");
    pick(&mut h, &["Card"]);
    press(&mut h, "Keep measurement");
    shot(&mut h, "note");
    pick(&mut h, &["Button"]);
    h.click_text("No category");
    h.click_text("Manage categories…");
    h.type_text("Motion");
    h.key(Key::Enter, Mods::NONE);
    shot(&mut h, "categories");
    press(&mut h, "Close");
    pick(&mut h, &["Home"]);
    h.click_text("No status");
    shot(&mut h, "menu");
    h.click_text("Ready for dev");
    h.click_text("https://");
    h.type_text("https://example.com/ticket/42");
    h.key(Key::Enter, Mods::NONE);
    h.type_text("https://");
    shot(&mut h, "ready");
    h.send(Msg::Do(Command::Prepare));
    shot(&mut h, "prepare");
    h.key(Key::Esc, Mods::NONE);
    h.app.panel = Some(Panel::Comments);
    h.frame();
    press(&mut h, "For developers");
    shot(&mut h, "lists");
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Light);
    pick(&mut h, &["Card"]);
    h.app.panel = Some(Panel::Code);
    shot(&mut h, "light");
}
