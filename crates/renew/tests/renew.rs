// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A new version from a server of this computer, put in the place of an app made for the test.
use kalka_net::Net;
use kalka_renew::*;
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::sync::atomic::AtomicU64;

struct Bench {
    at: PathBuf,
    feed: String,
    key: String,
}
impl Drop for Bench {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.at);
    }
}
const APP: &str = if cfg!(windows) { "kalka.exe" } else { "kalka" };

fn package(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut w = kalka_files::Writer::new(vec![]);
    for (n, b) in files {
        w.add(n, b).unwrap()
    }
    w.end().unwrap().0
}
/// Gives `package` as version 9.0.0 of this kind of computer; `told` is what the word says of it.
fn bench(name: &str, package: Vec<u8>, told: Option<&[u8]>) -> Bench {
    let at = std::env::temp_dir().join(format!("kalka-renew-{}-{name}", std::process::id()));
    let _ = fs::remove_dir_all(&at);
    fs::create_dir_all(&at).unwrap();
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let home = format!("http://{}", l.local_addr().unwrap());
    let sum: String = Sha256::digest(told.unwrap_or(&package)).iter().map(|b| format!("{b:02x}")).collect();
    let (own, key) = new_key().unwrap();
    let word = seal(&json!({ "version": "9.0.0", "packages": { kind(): { "url": format!("{home}/p.zip"), "size": told.unwrap_or(&package).len(), "sha256": sum } } }), &own).unwrap();
    let all: HashMap<&str, Vec<u8>> = [("/word", word), ("/p.zip", package)].into();
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            let mut r = BufReader::new(s);
            let mut line = String::new();
            let _ = r.read_line(&mut line);
            let mut rest = String::new();
            while r.read_line(&mut rest).is_ok_and(|n| n > 2) {
                rest.clear()
            }
            let body = all.get(line.split(' ').nth(1).unwrap_or(""));
            let mut s = r.into_inner();
            let _ = write!(s, "HTTP/1.1 {}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", if body.is_some() { "200 OK" } else { "404 Not Found" }, body.map_or(0, Vec::len));
            let _ = s.write_all(body.map_or(&[], |b| b));
        }
    });
    Bench { at, feed: format!("{home}/word"), key }
}
fn look_there(b: &Bench) -> New {
    look(&Net::new(), &b.feed, &b.key, "0.4.0").unwrap().expect("a new version")
}
fn read(p: impl AsRef<std::path::Path>) -> String {
    fs::read_to_string(p).unwrap()
}

#[test]
fn the_programs_of_a_folder_are_replaced_and_the_rest_is_left() {
    let top = |n: &str| format!("Kalka/{n}");
    let b = bench("folder", package(&[(&top(APP), b"\x7fELF new"), (&top("kalka-page"), b"\x7fELF page"), (&top("share/new.txt"), b"hello")]), None);
    fs::write(b.at.join(APP), "old").unwrap();
    fs::write(b.at.join("kalka-page"), "old page").unwrap();
    fs::write(b.at.join("mine.txt"), "mine").unwrap();
    let place = Place::Folder(b.at.clone());
    let (new, came) = (look_there(&b), AtomicU64::new(0));
    assert_eq!(place.waits(), None);
    fetch(&Net::new(), &new, &place, &came).unwrap();
    assert_eq!(came.into_inner(), new.package.as_ref().unwrap().size);
    assert_eq!((read(b.at.join(APP)), place.waits()), ("old".into(), Some("9.0.0".into())), "nothing moves before it is asked");
    // Closed and opened again before that: it waits still.
    assert_eq!(place.tidy("0.4.0"), Some("9.0.0".into()));
    place.put().unwrap();
    assert_eq!((read(b.at.join(APP)), read(b.at.join("kalka-page")), read(b.at.join("share/new.txt")), read(b.at.join("mine.txt"))), ("\x7fELF new".into(), "\x7fELF page".into(), "hello".into(), "mine".into()));
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = |n: &str| fs::metadata(b.at.join(n)).unwrap().permissions().mode() & 0o777;
        assert_eq!((mode(APP), mode("share/new.txt")), (0o755, 0o644))
    }
    // Another window that had seen it wait does nothing more.
    place.put().unwrap();
    assert_eq!(place.tidy("9.0.0"), None);
    assert!(!b.at.join(".kalka-update").exists(), "nothing is left behind")
}

#[test]
fn an_app_of_a_mac_goes_whole() {
    let b = bench("bundle", package(&[("Kalka.app/Contents/Info.plist", b"<new>"), ("Kalka.app/Contents/MacOS/kalka", b"\xcf\xfa\xed\xfe")]), None);
    // `codesign` would say no of this one, on a Mac.
    if cfg!(target_os = "macos") {
        return;
    }
    let app = b.at.join("My Kalka.app");
    fs::create_dir_all(app.join("Contents/Old")).unwrap();
    fs::write(app.join("Contents/Info.plist"), "<old>").unwrap();
    let place = Place::Bundle(app.clone());
    fetch(&Net::new(), &look_there(&b), &place, &AtomicU64::new(0)).unwrap();
    place.put().unwrap();
    assert_eq!(read(app.join("Contents/Info.plist")), "<new>");
    assert!(!app.join("Contents/Old").exists() && app.join("Contents/MacOS/kalka").exists())
}

#[test]
fn what_is_not_what_was_sealed_is_never_put() {
    let real = package(&[(APP, b"real")]);
    for (name, given) in [("changed", package(&[(APP, b"evil")])), ("cut", real[..real.len() - 9].to_vec()), ("longer", [&real[..], b"more"].concat())] {
        let b = bench(name, given, Some(&real));
        fs::write(b.at.join(APP), "old").unwrap();
        let place = Place::Folder(b.at.clone());
        assert!(fetch(&Net::new(), &look_there(&b), &place, &AtomicU64::new(0)).is_err(), "{name}");
        assert_eq!(place.waits(), None, "{name}");
        place.put().unwrap();
        assert_eq!(read(b.at.join(APP)), "old", "{name}")
    }
    let b = bench("no app", package(&[("else.txt", b"x")]), None);
    assert!(matches!(fetch(&Net::new(), &look_there(&b), &Place::Folder(b.at.clone()), &AtomicU64::new(0)), Err(Why::Seal)));
    // The seal of someone else, and an address where nothing is.
    assert!(matches!(look(&Net::new(), &b.feed, &new_key().unwrap().1, "0.4.0"), Err(Why::Seal)));
    assert!(look(&Net::new(), &format!("{}-none", b.feed), &b.key, "0.4.0").unwrap().is_none());
    assert!(look(&Net::new(), &b.feed, &b.key, "9.0.0").unwrap().is_none(), "not newer")
}

#[test]
fn a_change_that_is_refused_puts_all_back() {
    let b = bench("refused", package(&[(APP, b"new"), ("a", b"new a"), ("b", b"new b")]), None);
    for n in [APP, "a", "b"] {
        fs::write(b.at.join(n), format!("old {n}")).unwrap()
    }
    let place = Place::Folder(b.at.clone());
    fetch(&Net::new(), &look_there(&b), &place, &AtomicU64::new(0)).unwrap();
    // The app, which goes last, is a folder no file can take the place of.
    fs::remove_file(b.at.join(".kalka-update/new").join(APP)).unwrap();
    fs::create_dir(b.at.join(".kalka-update/new").join(APP)).unwrap();
    let odd = b.at.join(".kalka-update/new").join(APP).join("x");
    fs::write(odd, "x").unwrap();
    assert!(place.put().is_err());
    for n in [APP, "a", "b"] {
        assert_eq!(read(b.at.join(n)), format!("old {n}"))
    }
}

#[cfg(unix)]
#[test]
fn where_one_cannot_write_it_says_so() {
    use std::os::unix::fs::PermissionsExt;
    let b = bench("locked", package(&[(APP, b"new")]), None);
    let app = b.at.join("app");
    fs::create_dir(&app).unwrap();
    fs::set_permissions(&app, fs::Permissions::from_mode(0o555)).unwrap();
    // Nothing is refused to an administrator.
    if fs::write(app.join("probe"), "").is_err() {
        assert!(matches!(fetch(&Net::new(), &look_there(&b), &Place::Folder(app), &AtomicU64::new(0)), Err(Why::Locked)))
    }
}

/// As on GitHub: the word is in a release that never changes, the packages in that of the version, and both addresses
/// send to another place. All of it made by the program the makers run.
#[test]
fn what_the_makers_make_is_taken_through_a_page_that_sends_elsewhere() {
    let at = std::env::temp_dir().join(format!("kalka-renew-{}-made", std::process::id()));
    let _ = fs::remove_dir_all(&at);
    fs::create_dir_all(at.join("kalka")).unwrap();
    fs::write(at.join("kalka").join(APP), "new").unwrap();
    let run = |args: &[&str]| {
        let o = std::process::Command::new(env!("CARGO_BIN_EXE_kalka-seal")).current_dir(&at).args(args).output().unwrap();
        (o.status.success(), o.stdout)
    };
    let zip = format!("kalka-{}.zip", kind());
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let home = format!("http://{}", l.local_addr().unwrap());
    let (made, key) = run(&["key", "own"]);
    assert!(made && !run(&["key", "own"]).0, "never over one that is there");
    fs::write(at.join("release.pub"), &key).unwrap();
    assert!(run(&["pack", "kalka", &zip]).0);
    let (sealed, word) = run(&["word", "own", "9.0.0", &format!("{home}/download/rust-9.0.0"), &zip]);
    assert!(sealed);
    fs::write(at.join("word"), &word).unwrap();
    assert!(run(&["check", "release.pub", "word", &zip]).0);
    assert!(run(&["key", "other"]).0);
    fs::write(at.join("other.pub"), new_key().unwrap().1).unwrap();
    assert!(!run(&["check", "other.pub", "word", &zip]).0, "a key the apps do not know");

    let package = fs::read(at.join(&zip)).unwrap();
    let all: HashMap<String, Vec<u8>> = [("/download/rust/kalka-update.txt".to_string(), word), (format!("/download/rust-9.0.0/{zip}"), package)].into();
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            let mut r = BufReader::new(s);
            let (mut line, mut rest) = (String::new(), String::new());
            let _ = r.read_line(&mut line);
            while r.read_line(&mut rest).is_ok_and(|n| n > 2) {
                rest.clear()
            }
            let path = line.split(' ').nth(1).unwrap_or("");
            let mut s = r.into_inner();
            let _ = match (all.get(path), path.strip_prefix("/assets")) {
                (Some(_), _) => write!(s, "HTTP/1.1 302 Found\r\nlocation: /assets{path}\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"),
                (_, Some(p)) => write!(s, "HTTP/1.1 200 OK\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", all[p].len()).and_then(|_| s.write_all(&all[p])),
                _ => write!(s, "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"),
            };
        }
    });
    let key = String::from_utf8(key).unwrap();
    let new = look(&Net::new(), &format!("{home}/download/rust/kalka-update.txt"), &key, "0.4.0").unwrap().expect("a new version");
    fs::create_dir(at.join("here")).unwrap();
    fs::write(at.join("here").join(APP), "old").unwrap();
    let place = Place::Folder(at.join("here"));
    fetch(&Net::new(), &new, &place, &AtomicU64::new(0)).unwrap();
    place.put().unwrap();
    assert_eq!(read(at.join("here").join(APP)), "new");
    let _ = fs::remove_dir_all(&at);
}

/// Copied by hand once: a letter lost there, and no app would take a version any more.
#[test]
fn the_key_of_the_makers_is_whole() {
    use base64::Engine;
    let key = KEY.trim();
    assert!(key.is_empty() || base64::engine::general_purpose::STANDARD.decode(key).is_ok_and(|k| k.len() == 32), "release.pub holds something else")
}

#[cfg(unix)]
#[test]
fn an_app_in_one_file_is_replaced_by_the_file() {
    let b = bench("image", b"\x7fELF all of it".to_vec(), None);
    let app = b.at.join("Kalka.AppImage");
    fs::write(&app, "old").unwrap();
    let place = Place::Image(app.clone());
    fetch(&Net::new(), &look_there(&b), &place, &AtomicU64::new(0)).unwrap();
    assert_eq!((read(&app), place.waits()), ("old".into(), Some("9.0.0".into())));
    place.put().unwrap();
    assert_eq!(read(&app), "\x7fELF all of it");
    assert_eq!(std::os::unix::fs::PermissionsExt::mode(&fs::metadata(&app).unwrap().permissions()) & 0o777, 0o755);
    place.tidy("9.0.0");
    assert_eq!(fs::read_dir(&b.at).unwrap().count(), 1);
    // What is not a program is not put there.
    let b = bench("image-no", b"a page that says no".to_vec(), None);
    assert!(matches!(fetch(&Net::new(), &look_there(&b), &Place::Image(b.at.join("Kalka.AppImage")), &AtomicU64::new(0)), Err(Why::Seal)))
}
