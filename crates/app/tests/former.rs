// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What someone set in the Kalka made with Electron is here at the first launch, and its keys once they said yes. The
//! folder was written by Electron for these tests, and its keys are none.
use kalka_app::{Command, Kalka, Welcome};
use kalka_prefs::{Theme, WithAi};
use kalka_ui::Harness;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

fn copy(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for f in std::fs::read_dir(from).unwrap().flatten() {
        let to = to.join(f.file_name());
        if f.path().is_dir() { copy(&f.path(), &to) } else { _ = std::fs::copy(f.path(), to).unwrap() }
    }
}
/// A folder of the test's own, with that of a former Kalka.
fn folder(name: &str) -> PathBuf {
    let at = std::env::temp_dir().join(format!("kalka-former-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&at);
    copy(&Path::new(env!("CARGO_MANIFEST_DIR")).join("../prefs/tests/former/Kalka"), &at.join("Kalka"));
    at
}
/// Every file under it.
fn files(at: &Path) -> BTreeMap<PathBuf, Vec<u8>> {
    let mut all = BTreeMap::new();
    for f in std::fs::read_dir(at).unwrap().flatten() {
        if f.path().is_dir() { all.extend(files(&f.path())) } else { _ = all.insert(f.path(), std::fs::read(f.path()).unwrap()) }
    }
    all
}
/// The app as it starts, `new` when it never did.
fn start(at: &Path, new: bool) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(at.join("own"));
    k.look_at_former(at.join("Kalka"), new);
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.wait(1.0);
    h
}
fn bring(h: &mut Harness<Kalka>) {
    h.send(kalka_app::Msg::Former(kalka_app::former::Msg::Bring));
    h.until(|k| k.own.prefs.former_work_done)
}
fn settle(h: &mut Harness<Kalka>) {
    for _ in 0..5 {
        h.wait(0.4)
    }
}
fn to_the_ai(h: &mut Harness<Kalka>) {
    h.app.offer_welcome();
    for _ in 0..2 {
        h.send(kalka_app::Msg::Welcome(Welcome::Next));
        settle(h)
    }
}
const OFFER: &str = "Your keys from the former Kalka";

#[test]
fn the_first_launch_takes_what_was_set() {
    let at = folder("first");
    let was = files(&at.join("Kalka"));
    let mut h = start(&at, true);
    let p = &h.app.own.prefs;
    assert_eq!((p.theme, &*p.language, &*p.name, p.with_ai, &*p.design_model), (Theme::Light, "fr", "Zoé 漢", WithAi::First, "claude:opus"));
    assert!(p.keys.is_empty() && !p.welcomed);
    let photo = at.join("own/photo.png");
    h.until(|_| photo.exists());
    // The questions are still asked, with what is known in them.
    h.app.own.prefs.set(|p| p.language = "en".into());
    h.app.offer_welcome();
    settle(&mut h);
    assert!(h.sees("Hi, I’m Pebble. And you?") && h.sees("Zoé 漢"));
    drop(h);
    assert_eq!(files(&at.join("Kalka")), was);

    // What is changed here stays: it is taken once.
    let mut h = start(&at, false);
    assert_eq!((h.app.own.prefs.theme, &*h.app.own.prefs.name), (Theme::Light, "Zoé 漢"));
    h.app.own.prefs.set(|p| p.theme = Theme::Dark);
    drop(h);
    assert_eq!(start(&at, false).app.own.prefs.theme, Theme::Dark);
    std::fs::remove_dir_all(at).unwrap()
}

/// Elsewhere, the system would be asked for the keys of the person who runs this.
#[test]
#[cfg(target_os = "linux")]
fn its_keys_come_after_a_yes() {
    let at = folder("keys");
    let was = files(&at.join("Kalka"));
    let mut h = start(&at, true);
    h.app.own.prefs.set(|p| p.language = "en".into());
    to_the_ai(&mut h);
    assert!(h.sees(OFFER) && h.sees("OpenRouter, localhost:1234, fal.ai +6") && !h.sees("GPT-6.1 Sol"));
    assert_eq!(h.app.secrets.read("groq"), Ok(None));

    h.click_text("Bring them in");
    h.until(|k| k.own.prefs.keys.len() == 10);
    settle(&mut h);
    assert!(!h.sees(OFFER) && h.sees("GPT-6.1 Sol"));
    let key = |n: &str| h.app.secrets.read(n).unwrap().unwrap_or_default();
    assert_eq!((key("fal"), key("model-openrouter"), key("openrouter"), key("link-mcp-c")), ("fal-fake-é".into(), "sk-fake-or".into(), "sk-fake-or".into(), "A=1\nB=2".into()));
    assert_eq!((key("storage"), key("kalka-server-https://kalka.example")), ("id-fake\nsecret-fake".into(), "session-fake".into()));
    drop(h);
    // They are nowhere in a file, and the other app keeps its own.
    for (path, b) in files(&at.join("own")) {
        assert!(!String::from_utf8_lossy(&b).contains("-fake"), "{path:?}")
    }
    assert_eq!(files(&at.join("Kalka")), was);
    let mut h = start(&at, false);
    h.app.own.prefs.set(|p| p.language = "en".into());
    to_the_ai(&mut h);
    assert!(!h.sees(OFFER));
    std::fs::remove_dir_all(at).unwrap()
}

#[test]
#[cfg(target_os = "linux")]
fn those_that_cannot_be_read_are_named() {
    let at = folder("broken");
    let file = at.join("Kalka/credentials.json");
    let text = std::fs::read_to_string(&file).unwrap();
    let mut all: serde_json::Value = serde_json::from_str(&text).unwrap();
    all["v1:groq:default:api-key"] = "djEwYWJjZGVm".into();
    std::fs::write(&file, all.to_string()).unwrap();
    // Someone who used this app already: nothing of theirs is changed, and the settings offer the keys.
    std::fs::create_dir_all(at.join("own")).unwrap();
    std::fs::write(at.join("own/settings.json"), r#"{"name":"Ada","welcomed":true}"#).unwrap();
    let mut h = start(&at, false);
    assert_eq!((&*h.app.own.prefs.name, h.app.own.prefs.served.len()), ("Ada", 0));
    h.send(kalka_app::Msg::Do(Command::Settings));
    h.until(|k| k.looked());
    h.click_text("Models");
    h.until(|k| k.has_former_keys());
    h.frame();
    assert!(h.sees(OFFER));
    h.click_text("Bring them in");
    h.until(|k| !k.own.prefs.keys.is_empty());
    h.frame();
    assert_eq!(h.app.own.prefs.keys, ["openrouter", "fal", "unsplash"]);
    assert!(h.sees("Could not be read. Type them again: Groq") && h.sees("Try again"));
    // The person wants to hear no more of it.
    let r = h.tipped("Leave them there").unwrap();
    h.click(r.x + r.w / 2.0, r.y + r.h / 2.0);
    h.frame();
    assert!(!h.sees(OFFER) && h.app.own.prefs.former_keys_done);
    drop(h);
    std::fs::remove_dir_all(at).unwrap()
}

/// `KALKA_SHOTS=folder` takes a picture of each place that offers the keys.
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    for (theme, name) in [(Theme::Light, "light"), (Theme::Dark, "dark")] {
        let at = folder(&format!("shots-{name}"));
        let mut h = start(&at, true);
        h.app.own.prefs.set(|p| (p.theme, p.welcomed) = (theme, false));
        h.scale = 2.0;
        assert!(h.open_gpu());
        to_the_ai(&mut h);
        std::thread::sleep(std::time::Duration::from_millis(400));
        settle(&mut h);
        h.shot(&format!("{to}/former-{name}-ai.png"));
        h.click_text("Les reprendre");
        h.until(|k| k.own.prefs.keys.len() == 10);
        settle(&mut h);
        h.shot(&format!("{to}/former-{name}-taken.png"));
        let _ = std::fs::remove_dir_all(&at);

        let at = folder(&format!("shots-{name}"));
        let mut h = start(&at, true);
        h.app.own.prefs.set(|p| (p.theme, p.welcomed, p.language) = (theme, true, "en".into()));
        h.scale = 2.0;
        assert!(h.open_gpu());
        h.send(kalka_app::Msg::Do(Command::Settings));
        h.until(|k| k.looked());
        h.click_text("Models");
        h.app.own.prefs.set(|p| p.language = "fr".into());
        h.wait(0.5);
        h.shot(&format!("{to}/former-{name}-settings.png"));
        h.click_text("Préférences");
        h.wait(0.5);
        h.shot(&format!("{to}/former-{name}-work.png"));
        bring(&mut h);
        drop(h);

        // What was said there, when its document is still where it was, and the library, of which a part is drawn.
        let own = at.join("own");
        let talks: Vec<_> = std::fs::read_dir(own.join("chats")).unwrap().flatten().collect();
        for f in talks {
            let mut v: serde_json::Value = serde_json::from_slice(&std::fs::read(f.path()).unwrap()).unwrap();
            let doc = at.join("Bakery.kalka");
            std::fs::write(&doc, "").unwrap();
            v["path"] = doc.to_str().unwrap().into();
            std::fs::write(f.path(), v.to_string()).unwrap()
        }
        let mut h = start(&at, false);
        h.app.serve_agents(&own).unwrap();
        h.scale = 2.0;
        assert!(h.open_gpu());
        h.send(kalka_app::Msg::Do(Command::New));
        h.app.panel = Some(kalka_app::Panel::Agent);
        settle(&mut h);
        h.shot(&format!("{to}/former-{name}-talks.png"));
        h.app.panel = Some(kalka_app::Panel::Assets);
        settle(&mut h);
        h.shot(&format!("{to}/former-{name}-library.png"));
        let _ = std::fs::remove_dir_all(&at);
    }
}

/// There may be more of it than a computer can take at a launch: it waits in the settings for the person.
#[test]
fn work_is_brought_when_it_is_asked_for() {
    let at = folder("asked");
    let mut h = start(&at, false);
    settle(&mut h);
    assert!(h.app.has_former_work() && !at.join("own/chats").exists() && !at.join("own/libraries").exists());
    h.app.own.prefs.set(|p| (p.welcomed, p.language) = (true, "en".into()));
    h.send(kalka_app::Msg::Do(Command::Settings));
    settle(&mut h);
    h.click_text("Preferences");
    settle(&mut h);
    assert!(h.sees("Your work from the former Kalka") && h.sees("Its conversations and its libraries"));
    h.click_text("Bring it in");
    h.until(|k| k.own.prefs.former_work_done);
    settle(&mut h);
    assert!(!h.sees("Your work from the former Kalka") && at.join("own/chats").exists() && at.join("own/libraries").exists());
    drop(h);
    std::fs::remove_dir_all(&at).unwrap()
}

/// What was said is put beside what is being said, in a document that is open.
#[test]
fn conversations_come_in_an_open_document() {
    let at = folder("open");
    let mut h = start(&at, false);
    bring(&mut h);
    drop(h);
    let chats = at.join("own/chats");
    let f = std::fs::read_dir(&chats).unwrap().flatten().next().unwrap().path();
    let v: serde_json::Value = serde_json::from_slice(&std::fs::read(&f).unwrap()).unwrap();
    assert_eq!((v["path"].as_str(), v["chats"].as_array().map(Vec::len)), (Some("/tmp/maison.kalka"), Some(2)));
    // One of them went on here since: it is not taken twice, nor put back as it was.
    let mut one = v.clone();
    one["chats"].as_array_mut().unwrap().truncate(1);
    one["chats"][0]["name"] = "Changed here".into();
    std::fs::write(&f, one.to_string()).unwrap();
    let mut h = start(&at, false);
    h.app.own.prefs.set(|p| p.former_work_done = false);
    bring(&mut h);
    drop(h);
    let v: serde_json::Value = serde_json::from_slice(&std::fs::read(&f).unwrap()).unwrap();
    let names: Vec<_> = v["chats"].as_array().unwrap().iter().map(|c| c["name"].as_str().unwrap()).collect();
    assert!(names.len() == 2 && names.contains(&"Changed here"), "{names:?}");
    std::fs::remove_dir_all(&at).unwrap()
}

/// What was said and made there comes for who already uses this app too, and only once.
#[test]
fn conversations_and_libraries_come_once() {
    let at = folder("work");
    let was = files(&at.join("Kalka"));
    let mut h = start(&at, false);
    bring(&mut h);
    assert_eq!(files(&at.join("Kalka")), was);
    let shelf = kalka_parts::library::Shelf::new(at.join("own/libraries"));
    let all = shelf.libraries();
    let [new, old] = &all[0][..] else { panic!("{all:?}") };
    assert_eq!((&*new.library, &*new.name, &new.previous, new.assets.len()), ("kit-1", "Kit", &old.id, 2));
    let v = shelf.get("kit-1", &new.id).unwrap();
    assert_eq!(v.pictures.len(), 1);
    let html: String = v.doc.pages().iter().flat_map(|p| v.doc.layers(p.body)).map(|b| v.doc.outer_html(b)).collect();
    for part in ["data-kalka-id=\"789006856:51\"", "data-kalka-type=\"component-set\"", "A <span style=\"color: #f26633; ", ">quiet</span> house by the sea", "stroke=\"#1a4de6\"", "rotate(15deg)", "border-radius: 24px", "p:label", "linear-gradient(180deg"] {
        assert!(html.contains(part), "{part}\n{html}")
    }
    if let Some(to) = std::env::var_os("KALKA_OUT") {
        kalka_parts::library::write(&v, Path::new(&to)).unwrap()
    }
    let talks = std::fs::read_dir(at.join("own/chats")).unwrap().count();
    assert_eq!(talks, 1);
    // One deleted here since does not come back.
    std::fs::remove_dir_all(at.join("own/chats")).unwrap();
    drop(h);
    let mut h = start(&at, false);
    settle(&mut h);
    assert!(!at.join("own/chats").exists());
    drop(h);
    std::fs::remove_dir_all(&at).unwrap()
}
