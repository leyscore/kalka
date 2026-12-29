// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A new version of the app comes by itself, from a server of this computer.
mod stand_in;
use kalka_app::renew::Source;
use kalka_app::{Kalka, Tab};
use kalka_prefs::Theme;
use kalka_renew::{Place, kind, new_key, seal};
use kalka_ui::{Harness, Key, Mods};
use std::path::{Path, PathBuf};
use std::sync::Arc;

const APP: &str = if cfg!(windows) { "kalka.exe" } else { "kalka" };

struct Bench {
    at: PathBuf,
    source: Source,
}
impl Drop for Bench {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.at);
    }
}
/// An app that is 0.4.0 in a folder, and 9.0.0 on the server; `true` spoils what the server gives.
fn bench(name: &str, spoilt: bool) -> Bench {
    let at = std::env::temp_dir().join(format!("kalka-renews-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&at);
    std::fs::create_dir_all(&at).unwrap();
    std::fs::write(at.join(APP), "old").unwrap();
    let mut w = kalka_files::Writer::new(vec![]);
    w.add(&format!("Kalka/{APP}"), b"new").unwrap();
    let mut package = w.end().unwrap().0;
    let sum = {
        use sha2::Digest;
        sha2::Sha256::digest(&package).iter().map(|b| format!("{b:02x}")).collect::<String>()
    };
    if spoilt {
        package[40] ^= 1
    }
    let (own, key) = new_key().unwrap();
    let (feed, _) = stand_in::service(move |path, here| match path {
        "/word" => seal(&serde_json::json!({ "version": "9.0.0", "packages": { kind(): { "url": format!("{here}/p.zip"), "size": package.len(), "sha256": sum } } }), &own),
        "/p.zip" => Some(package.clone()),
        _ => None,
    });
    Bench { source: Source { feed: format!("{feed}/word"), key, place: Some(Place::Folder(at.clone())), now: "0.4.0".into() }, at }
}
fn open(source: Option<Source>, page: bool) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    if let Some(s) = source {
        k.renew_from(s)
    }
    k.add(Tab::new(kalka_files::blank(), None));
    let mut h = Harness::new(k, 1440.0, 1600.0);
    if page {
        h.key(Key::Char(','), Mods::CMD);
        h.click_text("Activity")
    }
    h
}
fn read(p: impl AsRef<Path>) -> String {
    std::fs::read_to_string(p).unwrap()
}

#[test]
fn a_new_version_comes_and_is_put_when_one_restarts() {
    let b = bench("comes", false);
    let mut h = open(Some(b.source.clone()), true);
    h.click_text("Look for a new version");
    h.until(|k| k.new_version().is_some());
    h.frame();
    assert!(h.sees("Version 9.0.0 is ready. It is put in place when you close the app."));
    assert_eq!(read(b.at.join(APP)), "old");
    h.click_text("Restart now");
    assert_eq!(read(b.at.join(APP)), "new");
    // The next one finds nothing to put.
    let h = open(Some(Source { now: "9.0.0".into(), ..b.source.clone() }), true);
    assert!(h.sees("Look for a new version") && h.app.new_version().is_none());
}

#[test]
fn what_was_changed_on_the_way_is_not_put() {
    let b = bench("spoilt", true);
    let mut h = open(Some(b.source.clone()), true);
    h.click_text("Look for a new version");
    h.until(|k| k.own.diary.list().iter().any(|e| e.label == "A new version did not come"));
    h.frame();
    assert!(h.sees("What came is not a version of Kalka we signed. It was thrown away.") && h.sees("Try again"));
    assert_eq!(read(b.at.join(APP)), "old")
}

#[test]
fn a_copy_nobody_sealed_looks_nowhere_and_one_that_is_locked_says_where() {
    let h = open(None, true);
    assert!(h.sees("This copy does not update itself: a new version is downloaded by hand.") && !h.sees("Look for a new version"));
    let b = bench("locked", false);
    let mut h = open(Some(Source { place: None, ..b.source.clone() }), true);
    h.click_text("Look for a new version");
    for _ in 0..200 {
        std::thread::sleep(std::time::Duration::from_millis(20));
        let mut turns = 0;
        h.until(|_| std::mem::replace(&mut turns, 1) == 1);
        h.frame();
        if h.sees("Download") {
            return;
        }
    }
    panic!("it says nothing of the new version")
}

/// To see it: `KALKA_SHOTS=folder`.
#[test]
fn how_it_looks() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    for (name, theme, words, page) in [("sombre", Theme::Dark, "fr", "Activité"), ("clair", Theme::Light, "fr", "Activité")] {
        let b = bench(name, false);
        let mut h = open(Some(b.source.clone()), false);
        h.app.own.prefs.set(|p| (p.theme, p.language) = (theme, words.into()));
        assert!(h.open_gpu());
        (h.scale, h.size) = (2.0, (1440.0, 900.0));
        h.wait(0.2);
        h.key(Key::Char(','), Mods::CMD);
        h.wait(0.5);
        h.click_text(page);
        h.wait(0.5);
        h.shot(&format!("{to}/maj-{name}-1.png"));
        h.click_text("Chercher une nouvelle version");
        h.until(|k| k.new_version().is_some());
        h.wait(1.0);
        h.shot(&format!("{to}/maj-{name}-2.png"));
    }
}
