// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Folder panel, on a folder of the disk with its repository, and on a document that is nowhere yet.
use kalka_app::{Kalka, Panel, Tab};
use kalka_ui::{Harness, Key, Mods};
use std::path::{Path, PathBuf};
use std::sync::Arc;

struct Place(PathBuf);
impl Drop for Place {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}
fn write(root: &Path, file: &str, s: &[u8]) {
    let p = root.join(file);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, s).unwrap()
}
fn git(at: &Path, args: &[&str]) {
    let done = std::process::Command::new("git").arg("-C").arg(at).args(["-c", "user.name=T", "-c", "user.email=t@t.t", "-c", "commit.gpgsign=false"]).args(args).output().unwrap();
    assert!(done.status.success(), "{}", String::from_utf8_lossy(&done.stderr))
}
/// A document in a folder of a repository, with a note, a picture and what Git has to say.
fn place(name: &str) -> Place {
    let at = std::env::temp_dir().join(format!("kalka-app-folder-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&at);
    let doc = at.join("design");
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    let copy = kalka_files::Copier::default().copy(&d);
    kalka_files::Folder::default().save_as(&copy, &Default::default(), &doc).unwrap();
    write(&doc, "instructions/rules.md", "# Rules\n\nWhat an agent **must** respect, in `tokens.css` or at [our site](https://kalka.design).\n\n- Voice: plain\n- Never: *three* dots\n\n1. First\n2. Second\n\n> A quote that goes on.\n\n| Color | Use |\n|---|---|\n| Red | What is urgent |\n\n```css\na { color: red }\n```\n".as_bytes());
    write(&doc, "assets/images/logo.svg", b"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 20'><rect width='40' height='20' fill='#2f5bea'/></svg>");
    write(&doc, "assets/raw.bin", b"\0\x01\x02");
    write(&doc, "old.txt", b"old");
    git(&at, &["init", "-q"]);
    git(&at, &["add", "."]);
    git(&at, &["commit", "-qm", "one"]);
    write(&doc, "new.txt", b"new");
    write(&doc, "instructions/summary.md", b"# Summary\n");
    std::fs::remove_file(doc.join("old.txt")).unwrap();
    Place(at)
}
fn open(tab: Tab) -> Option<Harness<Kalka>> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(tab);
    k.panel = Some(Panel::Folder);
    let light = std::env::var("KALKA_LIGHT").is_ok();
    k.own.prefs.set(|p| p.theme = if light { kalka_prefs::Theme::Light } else { kalka_prefs::Theme::Dark });
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some(h)
}
fn on_disk(p: &Place) -> Option<Harness<Kalka>> {
    let (d, f) = kalka_files::open(&p.0.join("design")).unwrap();
    open(Tab::new(d, Some(f)))
}
fn until(h: &mut Harness<Kalka>, words: &str) {
    for _ in 0..400 {
        h.frame();
        if h.sees(words) {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(10))
    }
    panic!("{words} never came")
}
fn shot(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.wait(0.3);
        h.shot(&format!("{to}/{name}.png"))
    }
}

#[test]
fn a_document_that_is_nowhere_shows_the_folder_it_would_be() {
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    let page = d.pages()[0].file.clone();
    let name = page.rsplit('/').next().unwrap().to_string();
    let Some(mut h) = open(Tab::new(d, None)) else { return };
    until(&mut h, &name);
    assert!(h.sees("Save as folder…") && h.sees("project.json") && h.sees("pages"));
    shot(&mut h, "folder-unsaved");
    h.click_text(&name);
    until(&mut h, "pages /");
    shot(&mut h, "folder-page");
    // One view, of the file as it is.
    assert!(!h.sees("Clean HTML") && !h.sees("Saved file"));
    h.click_text("pages");
    h.frame();
    assert!(h.sees("pages /"));
    // What changes layers nobody sees is not done.
    h.key(Key::Char('a'), Mods::CMD);
    h.key(Key::Backspace, Mods::NONE);
    assert_eq!(h.app.now().edit.doc.layers(h.app.now().edit.body()).count(), 1);
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    assert!(!h.sees("pages /"));
    // The page of the variables is an island too on the wide canvas.
    h.send(kalka_app::Msg::Do(kalka_app::Command::Wide));
    h.app.panel = Some(Panel::Variables);
    h.frame();
    shot(&mut h, "variables-wide");
    h.send(kalka_app::Msg::Do(kalka_app::Command::Wide));
    h.app.panel = Some(Panel::Variables);
    h.frame();
    shot(&mut h, "variables-docked");
}

#[test]
fn a_folder_shows_its_files_and_what_git_says() {
    let p = place("git");
    let Some(mut h) = on_disk(&p) else { return };
    until(&mut h, "N");
    assert!(!h.sees("Save as folder…") && !h.sees("logo.svg"));
    for words in ["instructions", "rules.md", "old.txt", "new.txt", "D", "project.json"] {
        assert!(h.sees(words), "{words}")
    }
    shot(&mut h, "folder-git");
    // A file that is gone does not open.
    h.click_text("old.txt");
    h.frame();
    h.click_text("assets");
    h.frame();
    h.click_text("raw.bin");
    until(&mut h, "This file has no preview.");
    h.click_text("logo.svg");
    until(&mut h, "assets / images /");
    shot(&mut h, "folder-picture");
    // In the islands it stands between them.
    h.send(kalka_app::Msg::Do(kalka_app::Command::Wide));
    h.app.panel = Some(Panel::Folder);
    until(&mut h, "rules.md");
    h.click_text("rules.md");
    until(&mut h, "A quote that goes on.");
    shot(&mut h, "folder-isles")
}

#[test]
fn a_note_reads_well_and_is_written_where_it_is() {
    let p = place("note");
    let Some(mut h) = on_disk(&p) else { return };
    let file = p.0.join("design/instructions/rules.md");
    until(&mut h, "rules.md");
    h.click_text("rules.md");
    until(&mut h, "A quote that goes on.");
    shot(&mut h, "folder-note");
    h.click_text("Write");
    h.frame();
    h.click(1000.0, 700.0);
    h.frame();
    h.type_text("- One more");
    h.frame();
    shot(&mut h, "folder-write");
    // It waits for the person, also behind another file.
    assert!(h.sees("Save") && !std::fs::read_to_string(&file).unwrap().contains("One more"));
    h.click_text("summary.md");
    until(&mut h, "Summary");
    h.click_text("rules.md");
    until(&mut h, "One more");
    h.key(Key::Char('s'), Mods::CMD);
    for _ in 0..200 {
        h.frame();
        if !h.sees("Save") {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(10))
    }
    assert!(!h.sees("Save") && std::fs::read_to_string(&file).unwrap().ends_with("- One more"));
    // Git says so, the document is not touched by it.
    until(&mut h, "M");
    assert!(h.app.now().edit.doc.is_saved());
    // What another app wrote meanwhile is not lost.
    h.click_text("Write");
    h.click(1000.0, 700.0);
    h.type_text(" and two");
    std::fs::write(&file, "theirs").unwrap();
    h.key(Key::Char('s'), Mods::CMD);
    h.until(|k| k.notice.is_some());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "theirs");
    // Another panel gives the canvas back.
    h.app.panel = Some(Panel::Layers);
    h.frame();
    assert!(!h.sees("Write"))
}

/// A project gets a skill from the panel of its agent: a note of its folder, begun with its name.
#[test]
fn a_skill_is_begun_for_a_project() {
    let p = place("skill");
    let Some(mut h) = on_disk(&p) else { return };
    let file = p.0.join("design/instructions/skills/shop-voice.md");
    h.app.panel = Some(Panel::Project);
    until(&mut h, "Name a skill to write");
    h.click_text("Name a skill to write");
    h.type_text("Shop voice");
    shot(&mut h, "skill-name");
    h.key(Key::Enter, Mods::NONE);
    until(&mut h, "shop-voice.md");
    shot(&mut h, "skill-write");
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "# Shop voice\n\n");
    assert!(h.sees("shop-voice.md") && h.app.now().edit.doc.is_saved());
    // The same name shows the one that is there, as it is.
    std::fs::write(&file, "# Shop voice\n\nShort and warm.").unwrap();
    h.app.panel = Some(Panel::Project);
    until(&mut h, "/shop-voice");
    h.click_text("Name a skill to write");
    h.type_text("shop voice");
    h.key(Key::Enter, Mods::NONE);
    until(&mut h, "Preview");
    // Off the window's thread, it is read again.
    for _ in 0..50 {
        h.frame();
        std::thread::sleep(std::time::Duration::from_millis(4))
    }
    h.click_text("Preview");
    until(&mut h, "Short and warm.");
    assert!(std::fs::read_to_string(&file).unwrap().ends_with("warm."))
}
