// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Home: the ways to begin, and the documents opened last.
use kalka_app::Kalka;
use kalka_app::rail::Panel;
use kalka_prefs::Theme;
use kalka_ui::{Event, Harness, Key, Mods};
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn folder(name: &str) -> PathBuf {
    let f = std::env::temp_dir().join(format!("kalka-home-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&f);
    std::fs::create_dir_all(&f).unwrap();
    f
}
/// The app as it opens, without a document, with these ones opened before.
fn home(own: &Path, recent: &[PathBuf]) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(own.join("own"));
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
    // The first one was opened last.
    for (i, p) in recent.iter().enumerate().rev() {
        k.own.prefs.opened(&p.to_string_lossy(), now - i as i64 * 40_000)
    }
    Harness::new(k, 1440.0, 900.0)
}
fn page(at: &Path, name: &str, html: &str) -> PathBuf {
    let to = at.join(format!("{name}.kalka"));
    let (d, f, added) = kalka_web::from_html(html, name).unwrap();
    f.save_as(&kalka_files::Copier::default().copy(&d), &added, &to).unwrap();
    to
}
fn plain(at: &Path, name: &str) -> PathBuf {
    page(at, name, "<body style='margin:0;background:#0b5'><h1>Hello</h1></body>")
}

#[test]
fn it_opens_when_there_is_no_document_and_closing_the_last_one_comes_back() {
    let at = folder("opens");
    let mut h = home(&at, &[plain(&at, "Pomelo"), plain(&at, "Quay")]);
    assert!(h.app.is_home() && h.sees("What do you want to create?") && h.sees("Pomelo") && h.sees("Quay"));
    h.click_text("Pomelo");
    h.until(|k| !k.is_home());
    assert_eq!((h.app.tabs.len(), h.app.now().name().as_str()), (1, "Pomelo"));
    assert!(!h.sees("What do you want to create?"));
    // And back, with the document kept open.
    let r = h.tipped("Home").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    assert!(h.app.is_home() && h.app.tabs.len() == 1);
    // What acts on a document does nothing here.
    h.key(Key::Char('a'), Mods::CMD);
    h.key(Key::Char('r'), Mods::NONE);
    h.key(Key::Backspace, Mods::NONE);
    h.key(Key::Char('w'), Mods::CMD);
    assert_eq!(h.app.tabs.len(), 1);
    h.app.show_tab(0);
    h.frame();
    h.key(Key::Char('w'), Mods::CMD);
    assert!(h.app.tabs.is_empty() && h.sees("What do you want to create?"));
    // A picture may still be on its way there.
    let _ = std::fs::remove_dir_all(at);
}

#[test]
fn it_opens_without_a_document_however_the_window_was_left() {
    use kalka_prefs::{Edge, Stand};
    let at = folder("left");
    let mut h = home(&at, &[plain(&at, "Pomelo")]);
    // What is worked out before each frame needs a card, and so do these checks.
    if !h.open_gpu() {
        return;
    }
    let panels = [None, Some(Panel::Agent), Some(Panel::Project), Some(Panel::Layers), Some(Panel::Assets), Some(Panel::Variables), Some(Panel::Code), Some(Panel::Folder), Some(Panel::History), Some(Panel::Comments), Some(Panel::Lint)];
    for wide in [true, false] {
        for stand in [Stand::Docked, Stand::Floating, Stand::Hidden] {
            for panel in panels {
                h.app.own.prefs.set(|p| (p.wide, p.left, p.right, p.rulers, p.tools) = (wide, stand, stand, true, if wide { Edge::Left } else { Edge::Bottom }));
                h.app.panel = panel;
                h.frame();
                assert!(h.app.tabs.is_empty() && h.sees("What do you want to create?"), "{wide} {panel:?}")
            }
        }
    }
    // No shortcut looks for a document either, and the last one closes on Home from the wide canvas.
    h.app.own.prefs.set(|p| p.wide = true);
    for c in "abcdefghijklmnpqrstuvwxyz0123456789\\".chars().filter(|c| !"noq".contains(*c)) {
        for mods in [Mods::NONE, Mods::SHIFT, Mods::CMD, Mods::CMD_SHIFT, Mods { alt: true, ..Mods::CMD }] {
            h.key(Key::Char(c), mods);
            h.key(Key::Esc, Mods::NONE)
        }
    }
    h.app.own.prefs.set(|p| p.wide = true);
    if h.app.tabs.is_empty() {
        h.click_text("Pomelo");
        h.until(|k| !k.is_home())
    }
    while !h.app.tabs.is_empty() {
        h.key(Key::Char('w'), Mods::CMD)
    }
    h.frame();
    assert!(h.sees("What do you want to create?"));
    let _ = std::fs::remove_dir_all(at);
}

#[test]
fn the_line_under_the_field_begins_in_every_way() {
    let at = folder("ways");
    let mut h = home(&at, &[]);
    assert!(h.sees("An example to look into") && !h.sees("Begin with a size"));
    h.click_text("Other ways to begin");
    for words in ["Begin with a size", "Desktop", "1440 × 1024", "Custom", "Open…", "Import from Figma…", "Import from Paper…", "Paste HTML", "Open from a URL"] {
        assert!(h.sees(words), "{words}")
    }
    h.click_text("Phone");
    assert!(!h.app.is_home());
    let e = &h.app.now().edit;
    let r = e.picked()[0];
    assert_eq!((e.doc.style(r, "width"), e.doc.style(r, "height")), ("390px", "844px"));
    let r = h.tipped("Home").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    h.click_text("Other ways to begin");
    h.click_text("Paste HTML");
    assert!(h.app.is_home() && h.sees("Import"));
    // Once to the other ways, once to the page.
    h.key(Key::Esc, Mods::NONE);
    assert!(h.sees("Begin with a size") && !h.sees("Import"));
    h.key(Key::Esc, Mods::NONE);
    h.click_text("New project");
    assert_eq!(h.app.tabs.len(), 2);
    // A picture may still be on its way there.
    let _ = std::fs::remove_dir_all(at);
}

#[test]
fn asking_without_an_ai_shows_where_to_connect_one_and_keeps_the_words() {
    let at = folder("ask");
    let mut h = home(&at, &[]);
    h.click_text("Connect an AI, then describe a page to draw");
    h.type_text("A page for a lemon grower");
    h.key(Key::Enter, Mods::SHIFT);
    h.type_text("in yellow");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.sees("On this computer") && !h.sees("Other ways to begin"));
    let r = h.tipped("Back to Home").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    assert!(h.app.is_home() && h.sees("A page for a lemon grower\nin yellow"), "the words are kept");
    // Without AI, the sizes are there at once.
    h.app.own.prefs.set(|p| p.with_ai = kalka_prefs::WithAi::Without);
    h.frame();
    assert!(h.sees("Begin with a size") && !h.sees("A page for a lemon grower\nin yellow"));
    // A picture may still be on its way there.
    let _ = std::fs::remove_dir_all(at);
}

#[test]
fn documents_are_looked_for_listed_copied_and_taken_off() {
    let at = folder("list");
    let (a, b) = (plain(&at, "Pomelo"), plain(&at, "Quay"));
    let mut h = home(&at, &[a.clone(), b, at.join("Gone.kalka")]);
    h.click_text("Search documents…");
    h.type_text("quay");
    assert!(h.sees("Quay") && !h.sees("Pomelo"));
    h.type_text("s");
    assert!(h.sees("Nothing found for “quays”"));
    for _ in 0..5 {
        h.key(Key::Backspace, Mods::NONE)
    }
    let r = h.tipped("As a list").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    assert!(h.app.own.prefs.home_rows && h.sees("Pomelo") && h.sees("Just now"));
    let more = |h: &mut Harness<Kalka>, name: &str| {
        let r = h.find(name).unwrap();
        let end = h.find("Just now").unwrap();
        h.click(end.x + end.w + 20.0, r.y + 10.0)
    };
    more(&mut h, "Pomelo");
    h.click_text("Duplicate");
    h.until(|k| k.own.prefs.recent.len() == 4);
    h.frame();
    assert!(h.sees("Pomelo copy") && at.join("Pomelo copy.kalka").exists());
    more(&mut h, "Pomelo copy");
    h.click_text("Remove from this list");
    assert!(!h.sees("Pomelo copy") && at.join("Pomelo copy.kalka").exists(), "the document stays");
    // One that is gone says so, once.
    h.click_text("Gone");
    h.until(|k| k.own.prefs.recent.len() == 2);
    h.frame();
    assert!(h.app.is_home() && !h.sees("Gone"));
    let r = h.tipped("Clear this list. The documents stay where they are.").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    assert!(h.sees("An example to look into") && a.exists());
    // A picture may still be on its way there.
    let _ = std::fs::remove_dir_all(at);
}

/// Pictures to look at beside the drawings: `KALKA_SHOTS=folder cargo test -p kalka-app --test home pictures`.
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else {
        return;
    };
    let at = folder("pictures");
    let site = |name: &str, ground: &str, ink: &str, strong: &str, title: &str| {
        let html = format!(
            "<body style='margin:0;width:1440px;height:1100px;background:{ground};color:{ink};font-family:Geist'><div style='display:flex;justify-content:space-between;padding:32px 64px;font-size:22px'><b>{name}</b><span>Shop &nbsp; About &nbsp; Contact</span></div><h1 style='font-size:120px;line-height:1;margin:90px 64px 32px;letter-spacing:-4px;width:1000px'>{title}</h1><div style='margin:0 64px;width:220px;padding:22px 0;text-align:center;border-radius:40px;background:{strong};color:{ground};font-size:24px'>Order now</div><div style='margin:70px 64px;height:400px;border-radius:24px;background:{strong}'></div></body>"
        );
        page(&at, name, &html)
    };
    let recent = [
        site("Pomelo", "#ffe9d6", "#4a1d05", "#f2681f", "Citrus, picked this morning"),
        site("Nocturne", "#0e1230", "#e8eaff", "#6a7bff", "Music for the last train"),
        site("Verger", "#e4f3dc", "#123a17", "#2f9e44", "An orchard in your street"),
        site("Ledger", "#ffffff", "#111111", "#222222", "Accounts that close themselves"),
        site("Rosa", "#ffe3ec", "#5b0d2a", "#e0457b", "Flowers every Friday"),
    ];
    let mut h = home(&at, &recent);
    assert!(h.open_gpu());
    h.scale = 2.0;
    h.app.own.prefs.set(|p| (p.seed, p.color) = ("ada".into(), 1));
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Phone", (0.0, 0.0, 390.0, 844.0));
    kalka_files::add_artboard(&mut d, 0, "Phone", (500.0, 0.0, 390.0, 844.0));
    h.app.add(kalka_app::Tab::new(d, None));
    h.key(Key::Char('w'), Mods::CMD);
    h.until(|k| k.drafts() == 1);
    // As the app does when it starts.
    h.click_text("Home");
    for (theme, name) in [(Theme::Dark, "dark"), (Theme::Light, "light")] {
        h.app.own.prefs.set(|p| p.theme = theme);
        h.frame();
        for _ in 0..40 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            h.frame()
        }
        h.shot(&format!("{to}/{name}-home.png"));
        let r = h.find("Connect an AI, then describe a page to draw").unwrap();
        h.move_to(r.x + 30.0, r.y + 5.0);
        let made: Vec<PathBuf> = (0..3).map(|i| at.join(format!("{i}.png"))).collect();
        for (i, p) in made.iter().enumerate() {
            image::RgbImage::from_fn(300, 200, |x, y| image::Rgb([(x * (i as u32 + 1) / 2) as u8, y as u8, 160])).save(p).unwrap()
        }
        h.event(Event::Files(made));
        std::thread::sleep(std::time::Duration::from_millis(300));
        let mut once = false;
        h.until(|_| std::mem::replace(&mut once, true));
        h.wait(0.2);
        h.shot(&format!("{to}/{name}-pictures.png"));
        while let Some(r) = h.tipped("Add pictures") {
            h.move_to(r.x + 20.0, r.y - 138.0);
            h.wait(0.1);
            let Some(r) = h.tipped("Remove") else { break };
            h.click(r.x + 5.0, r.y + 5.0)
        }
        let r = h.find("Nocturne").unwrap();
        h.move_to(r.x + 20.0, r.y - 60.0);
        h.event(Event::Wheel { dx: 0.0, dy: -300.0, smooth: true });
        h.wait(0.3);
        let r = h.find("Nocturne").unwrap();
        h.move_to(r.x + 20.0, r.y - 60.0);
        h.wait(0.6);
        h.shot(&format!("{to}/{name}-hover.png"));
        h.event(Event::Wheel { dx: 0.0, dy: 300.0, smooth: true });
        h.wait(0.3);
        h.click_text("Other ways to begin");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-ways.png"));
        h.key(Key::Esc, Mods::NONE);
        h.click_text("Local files");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-local.png"));
        h.app.own.prefs.set(|p| p.home_rows = true);
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-rows.png"));
        h.app.own.prefs.set(|p| p.home_rows = false);
        h.click_text("Home")
    }
    // The smallest window, with longer words.
    let mut k = h.app;
    k.own.prefs.set(|p| p.language = "fr".into());
    let mut h = Harness::new(k, 900.0, 560.0);
    assert!(h.open_gpu());
    h.scale = 2.0;
    h.wait(0.3);
    h.shot(&format!("{to}/small-home.png"));
    h.click_text("Autres façons de commencer");
    h.wait(0.3);
    h.shot(&format!("{to}/small.png"));
    // Nothing opened yet.
    for (theme, name) in [(Theme::Light, "light"), (Theme::Dark, "dark")] {
        let mut h = home(&folder("first"), &[]);
        h.app.own.prefs.set(|p| p.theme = theme);
        assert!(h.open_gpu());
        h.scale = 2.0;
        h.click_text("Home");
        for _ in 0..30 {
            std::thread::sleep(std::time::Duration::from_millis(50));
            h.frame()
        }
        h.shot(&format!("{to}/{name}-first.png"));
    }
    // A picture may still be on its way there.
    let _ = std::fs::remove_dir_all(at);
}

#[test]
fn an_example_is_there_until_something_is_opened() {
    let at = folder("example");
    let mut h = home(&at, &[]);
    assert!(h.tipped("Clear this list. The documents stay where they are.").is_none());
    h.click_text("Escale");
    assert!(!h.app.is_home() && h.app.now().name() == "Escale" && h.app.now().path.is_none());
    // Looked at and closed, it leaves nothing.
    h.key(Key::Char('w'), Mods::CMD);
    assert!(h.app.is_home() && h.app.drafts() == 0 && h.sees("An example to look into"));
    drop(h);
    let mut h = home(&at, &[plain(&at, "Pomelo")]);
    assert!(h.sees("Pomelo") && !h.sees("Escale"));
    let _ = std::fs::remove_dir_all(at);
}

/// The notice of the second hid the one of the first.
#[test]
fn drafts_put_away_one_after_the_other_are_told_together() {
    let at = folder("drafts-together");
    let mut h = home(&at, &[plain(&at, "Pomelo")]);
    for _ in 0..2 {
        h.click_text("Other ways to begin");
        h.click_text("Phone");
        let e = &mut h.app.now_mut().edit;
        let id = e.picked()[0];
        e.doc.set_style(id, "width", "391px");
        h.key(Key::Char('w'), Mods::CMD);
        h.until(|k| k.tabs.is_empty())
    }
    h.frame();
    assert!(h.app.notice.as_ref().is_some_and(|n| n.contains("Kept on Home, as drafts: Untitled, Untitled")), "{:?}", h.app.notice.is_some());
}

#[test]
fn a_document_closed_without_a_place_is_a_draft() {
    let at = folder("draft");
    let mut h = home(&at, &[plain(&at, "Pomelo")]);
    h.click_text("Other ways to begin");
    h.click_text("Phone");
    // As it began, there is nothing to keep.
    h.key(Key::Char('w'), Mods::CMD);
    assert!(h.app.tabs.is_empty());
    h.click_text("Other ways to begin");
    h.click_text("Phone");
    let e = &mut h.app.now_mut().edit;
    let id = e.picked()[0];
    e.doc.set_style(id, "width", "391px");
    h.key(Key::Char('w'), Mods::CMD);
    h.until(|k| k.tabs.is_empty());
    h.until(|k| k.drafts() == 1);
    h.frame();
    assert!(h.sees("Untitled") && h.sees("Draft") && h.sees("“Untitled” is kept on Home, as a draft."));
    let menu = |h: &mut Harness<Kalka>, words: &str| {
        let r = h.find("Draft").unwrap();
        h.click(r.x + r.w + 25.0, r.y + 6.0);
        h.click_text(words)
    };
    menu(&mut h, "Duplicate");
    h.until(|k| k.drafts() == 2);
    h.frame();
    h.click_text("Search documents…");
    h.type_text("copy");
    assert!(h.sees("Untitled copy") && !h.sees("Pomelo"));
    // Deleted, until the person thinks better of it.
    menu(&mut h, "Delete");
    assert!(!h.sees("Untitled copy") && h.sees("“Untitled copy” is deleted."));
    h.click_text("Undo");
    assert!(h.sees("Untitled copy"));
    menu(&mut h, "Delete");
    // Another run finds the one that is left, and no question.
    use kalka_ui::App;
    assert!(h.app.closing(&mut h.host.cx()));
    drop(h);
    let mut h = home(&at, &[]);
    h.until(|k| k.drafts() == 1);
    h.frame();
    assert!(h.sees("Untitled") && !h.sees("Untitled copy") && !h.sees("Recover unsaved work"));
    h.click_text("Untitled");
    h.until(|k| k.tabs.len() == 1);
    let e = &h.app.now().edit;
    assert_eq!(e.doc.style(e.doc.layers(e.body()).next().unwrap(), "width"), "391px");
    assert_eq!(h.app.drafts(), 0, "it is open, not a draft any more");
    drop(h);
    let _ = std::fs::remove_dir_all(at);
}

#[test]
fn a_shared_file_is_asked_for_in_the_same_sheet() {
    let at = folder("shared");
    let mut h = home(&at, &[]);
    h.click_text("Other ways to begin");
    h.click_text("Open a shared file…");
    assert!(h.sees("Open a file someone shared") && !h.sees("Paste HTML"));
    h.type_text("hello");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.sees("No file has this link or ID on your server."));
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.wait(0.6);
        h.shot(&format!("{to}/join.png"));
    }
    // Once back to the ways, once more to close them.
    h.key(Key::Esc, Mods::NONE);
    assert!(h.sees("Paste HTML") && !h.sees("Open a file someone shared"));
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.sees("Paste HTML"));
    // What was typed before is not there again.
    h.click_text("Other ways to begin");
    h.click_text("Open a shared file…");
    assert!(!h.sees("hello") && !h.sees("No file has this link or ID on your server."));
}

#[test]
fn the_page_keeps_its_height_while_one_looks() {
    let at = folder("search height");
    let all: Vec<_> = (0..9).map(|i| plain(&at, &format!("Pomelo {i}"))).collect();
    let mut h = home(&at, &all);
    h.app.own.prefs.set(|p| p.home_rows = true);
    h.frame();
    let r = h.find("Search documents…").unwrap();
    h.move_to(r.x + 5.0, r.y + 5.0);
    h.event(Event::Wheel { dx: 0.0, dy: 4000.0, smooth: false });
    h.wait(1.0);
    let r = h.find("Search documents…").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    h.wait(1.0);
    let before = h.find("Search documents…").unwrap().y;
    for (typed, seen) in [("3", "Pomelo 3"), ("zz", "Nothing found for “3zz”")] {
        h.type_text(typed);
        h.wait(1.0);
        assert!(h.find(seen).is_some(), "{seen}");
        let shown = h.find(if typed == "3" { "3" } else { "3zz" }).unwrap().y;
        assert!((shown - before).abs() < 1.0, "{shown} {before}")
    }
}
