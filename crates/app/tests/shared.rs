// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The documents of a Kalka server and of a storage: opened, saved in place, changed by others, deleted. With
//! stand-ins that answer as the real ones do, and with the real ones when there are.
use kalka_app::Kalka;
use kalka_files::{Copier, Folder};
use kalka_net::{Net, Server};
use kalka_prefs::Theme;
use kalka_ui::{Harness, Key, Mods};
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

#[derive(Default)]
struct Doc {
    id: String,
    name: String,
    file: Vec<u8>,
    saved: i64,
    link: &'static str,
    of: Option<&'static str>,
    binned: bool,
    versions: Vec<String>,
}
#[derive(Default)]
struct There {
    docs: Vec<Doc>,
    clock: i64,
    /// It answers nothing any more.
    out: bool,
}
impl There {
    fn answer(&mut self, line: &str, body: Vec<u8>) -> (&'static str, Vec<u8>) {
        const ME: &str = r#"{"id":"u1","email":"ada@example.com","name":"Ada","role":"editor"}"#;
        let text = |s: String| ("200 OK", s.into_bytes());
        let none = || ("404 Not Found", b"{}".to_vec());
        let words = |b: &[u8], key: &str| String::from_utf8_lossy(b).split(&format!("\"{key}\":\"")).nth(1).and_then(|s| s.split('"').next()).unwrap_or_default().to_string();
        let told = |d: &Doc| {
            let of = d.of.map_or("null".into(), |o| format!("\"{o}\""));
            format!(
                r#"{{"id":"{}","name":"{}","createdBy":"u2","hasFile":{},"fileSavedAt":{},"updatedAt":{},"linkRole":"{}","branchOf":{of}}}"#,
                d.id,
                d.name,
                !d.file.is_empty(),
                d.saved,
                d.saved,
                d.link
            )
        };
        let (verb, path) = line.split_once(' ').unwrap();
        self.clock += 1000;
        let now = self.clock;
        let parts: Vec<&str> = path.trim_start_matches('/').split('/').collect();
        match (verb, &parts[..]) {
            ("GET", ["api", "server"]) => text(r#"{"kalkaServer":true,"name":"Studio North","setupRequired":false,"auth":{"password":true,"sso":null}}"#.into()),
            ("POST", ["api", "auth", "login"]) => text(format!(r#"{{"token":"s3ssion","user":{ME}}}"#)),
            ("GET", ["api", "me"]) => text(ME.into()),
            ("GET", ["api", "documents"]) => text(format!("[{}]", self.docs.iter().filter(|d| !d.binned).map(told).collect::<Vec<_>>().join(","))),
            ("GET", ["api", "trash"]) => {
                let one = |d: &Doc| format!(r#"{{"id":"{}","name":"{}","deletedAt":1798272000000,"deletedBy":"Ada","expiresAt":1800864000000}}"#, d.id, d.name);
                text(format!("[{}]", self.docs.iter().filter(|d| d.binned).map(one).collect::<Vec<_>>().join(",")))
            }
            ("POST", ["api", "documents"]) => {
                let d = Doc { id: format!("new{now}"), name: words(&body, "name"), link: "edit", ..Doc::default() };
                let t = told(&d);
                self.docs.push(d);
                text(t)
            }
            ("POST", ["api", "trash", id, "restore"]) => {
                self.docs.iter_mut().filter(|d| d.id == *id).for_each(|d| d.binned = false);
                text("{}".into())
            }
            ("DELETE", ["api", "trash", id]) => {
                self.docs.retain(|d| d.id != *id);
                text("{}".into())
            }
            (verb, ["api", "documents", id, rest @ ..]) => {
                let Some(d) = self.docs.iter_mut().find(|d| d.id == *id && !d.binned) else { return none() };
                match (verb, rest) {
                    ("GET", []) => text(told(d)),
                    ("DELETE", []) => {
                        d.binned = true;
                        text("{}".into())
                    }
                    ("GET", ["file"]) if !d.file.is_empty() => ("200 OK", d.file.clone()),
                    ("POST", ["versions"]) => {
                        d.versions.push(words(&body, "label"));
                        text("{}".into())
                    }
                    _ => none(),
                }
            }
            ("PROPFIND", ["dav", ""]) => {
                let one = |d: &Doc| format!("<d:response><d:href>/dav/{}.kalka</d:href><d:getetag>&#34;{}-{}&#34;</d:getetag></d:response>", d.id, d.id, d.saved);
                ("207 Multi-Status", self.docs.iter().filter(|d| !d.binned).map(one).collect::<String>().into_bytes())
            }
            ("PUT", ["dav", name]) => {
                let Some(d) = self.docs.iter_mut().find(|d| format!("{}.kalka", d.id) == *name) else { return none() };
                (d.file, d.saved) = (body, now);
                ("204 No Content", vec![])
            }
            _ => none(),
        }
    }
}

fn server(docs: Vec<Doc>) -> (String, Arc<Mutex<There>>) {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let there = Arc::new(Mutex::new(There { docs, clock: 1_798_272_000_000, out: false }));
    let all = there.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") && r.read_line(&mut head).unwrap_or(0) > 0 {}
            if head.is_empty() || all.lock().unwrap().out {
                continue;
            }
            let size = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ")?.parse().ok()).unwrap_or(0);
            let mut body = vec![0; size];
            r.read_exact(&mut body).unwrap();
            let line = head.lines().next().unwrap().trim_end_matches(" HTTP/1.1").to_string();
            let (status, answer) = all.lock().unwrap().answer(&line, body);
            let _ = write!(s, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", answer.len());
            let _ = s.write_all(&answer);
        }
    });
    (at, there)
}

/// A `.kalka` file with one frame of this width.
fn file(width: f32) -> Vec<u8> {
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, width, 800.0));
    let to = std::env::temp_dir().join(format!("kalka-shared-{}-{width}-{:?}.kalka", std::process::id(), std::thread::current().id()));
    Folder::default().save_as(&Copier::default().copy(&d), &Default::default(), &to).unwrap();
    let b = std::fs::read(&to).unwrap();
    std::fs::remove_file(to).unwrap();
    b
}
fn doc(id: &str, name: &str, width: f32) -> Doc {
    Doc { id: id.into(), name: name.into(), file: file(width), saved: 1_798_000_000_000, link: "edit", ..Doc::default() }
}
fn width(h: &Harness<Kalka>) -> String {
    let e = &h.app.now().edit;
    e.doc.style(e.doc.layers(e.body()).next().unwrap(), "width").into()
}
fn set_width(h: &mut Harness<Kalka>, to: &str) {
    let e = &mut h.app.now_mut().edit;
    let id = e.doc.layers(e.body()).next().unwrap();
    e.doc.set_style(id, "width", to);
}
/// What the server has: opened as a document.
fn width_in(file: &[u8]) -> String {
    let (d, ..) = kalka_files::from_bytes("x", file).unwrap();
    let e = kalka_edit::Editor::new(d);
    e.doc.style(e.doc.layers(e.body()).next().unwrap(), "width").into()
}

fn folder(name: &str) -> PathBuf {
    let f = std::env::temp_dir().join(format!("kalka-shared-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&f);
    std::fs::create_dir_all(&f).unwrap();
    f
}
#[track_caller]
fn until(h: &mut Harness<Kalka>, what: impl Fn(&Harness<Kalka>) -> bool) {
    let start = std::time::Instant::now();
    while !what(h) {
        assert!(start.elapsed().as_secs() < 20, "it never came");
        std::thread::sleep(std::time::Duration::from_millis(10));
        kalka_ui::App::woken(&mut h.app, &mut h.host.cx());
        h.frame()
    }
}
#[track_caller]
fn shows(h: &mut Harness<Kalka>, words: &str) {
    until(h, |h| h.sees(words))
}
fn signed_in(at: &str, own: &std::path::Path, who: (&str, &str)) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(own.join("own"));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.key(Key::Char(','), Mods::CMD);
    if !h.sees("Sign in") {
        h.click_text("Account and settings")
    }
    if !h.sees("Sign in") {
        h.click_text("Account")
    }
    h.click_text("Sign in");
    h.type_text(at);
    h.click_text("Continue");
    shows(&mut h, "Password");
    h.type_text(who.0);
    h.key(Key::Tab, Mods::NONE);
    h.type_text(who.1);
    h.key(Key::Enter, Mods::NONE);
    until(&mut h, |h| h.app.server().is_some());
    let r = h.tipped("Back to Home").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    h
}
fn go_home(h: &mut Harness<Kalka>) {
    let r = h.tipped("Home").unwrap();
    h.click(r.x + 5.0, r.y + 5.0)
}
fn sent(h: &mut Harness<Kalka>) {
    h.key(Key::Char('s'), Mods::CMD);
    until(h, |h| !h.app.is_saving() && h.app.own.prefs.copied.iter().all(|c| !c.waits))
}

#[test]
fn a_document_of_the_server_is_opened_saved_there_and_never_over_someone_elses_work() {
    let at = folder("open");
    let (url, there) = server(vec![doc("quay1", "Quay", 390.0), Doc { of: Some("quay1"), ..doc("branch1", "Quay in blue", 391.0) }, Doc { link: "view", ..doc("look1", "Ledger", 500.0) }]);
    let mut h = signed_in(&url, &at, ("ada@example.com", "x"));
    h.click_text("Studio North");
    shows(&mut h, "Quay");
    assert!(h.sees("1 branch") && !h.sees("Quay in blue"));
    h.click_text("Quay");
    until(&mut h, |h| h.app.tabs.len() == 1);
    assert_eq!((h.app.now().name().as_str(), width(&h).as_str()), ("Quay", "390px"));
    set_width(&mut h, "400px");
    sent(&mut h);
    assert_eq!(width_in(&there.lock().unwrap().docs[0].file), "400px");
    // Its own save is not someone else's.
    set_width(&mut h, "401px");
    sent(&mut h);
    assert_eq!(width_in(&there.lock().unwrap().docs[0].file), "401px");

    // Someone else saved, and nothing waits here: theirs comes in.
    let theirs = |w: f32| {
        let mut t = there.lock().unwrap();
        t.clock += 1000;
        let now = t.clock;
        (t.docs[0].file, t.docs[0].saved) = (file(w), now)
    };
    theirs(700.0);
    go_home(&mut h);
    h.click_text("Studio North");
    until(&mut h, |h| width(h) == "700px");

    // They saved while the person was drawing: a question, and both stay.
    theirs(720.0);
    h.click_text("Quay");
    until(&mut h, |h| !h.app.is_home());
    set_width(&mut h, "410px");
    h.key(Key::Char('s'), Mods::CMD);
    shows(&mut h, "Someone else changed “Quay”");
    assert_eq!(width_in(&there.lock().unwrap().docs[0].file), "720px");
    h.click_text("Keep both");
    until(&mut h, |h| h.app.own.prefs.copied.iter().all(|c| !c.waits));
    {
        let t = there.lock().unwrap();
        let copy = t.docs.iter().find(|d| d.name == "Quay copy").unwrap();
        assert_eq!((width_in(&copy.file).as_str(), width_in(&t.docs[0].file).as_str()), ("410px", "720px"));
    }
    // The first one opens beside it, as they left it.
    go_home(&mut h);
    h.click_text("Studio North");
    shows(&mut h, "Quay copy");
    h.click_text("Quay");
    until(&mut h, |h| h.app.tabs.len() == 2);
    assert_eq!(width(&h), "720px");
    // Theirs is replaced, and kept among the versions.
    theirs(730.0);
    set_width(&mut h, "420px");
    h.key(Key::Char('s'), Mods::CMD);
    shows(&mut h, "Someone else changed “Quay”");
    h.click_text("Replace theirs");
    until(&mut h, |h| h.app.own.prefs.copied.iter().all(|c| !c.waits));
    {
        let t = there.lock().unwrap();
        assert_eq!((width_in(&t.docs[0].file), &t.docs[0].versions[..]), ("420px".into(), &["Before it was replaced".to_string()][..]));
    }

    // One to look at has no place to be saved.
    go_home(&mut h);
    h.click_text("Studio North");
    h.click_text("Ledger");
    until(&mut h, |h| h.app.tabs.len() == 3);
    assert!(h.app.now().path.is_none() && h.sees("You can only look at this file, and comment on it."));
    let _ = std::fs::remove_dir_all(at);
}

/// Types the way to a document in the sheet of Home that asks for it.
fn ask_for(h: &mut Harness<Kalka>, link: &str) {
    h.click_text("Other ways to begin");
    h.click_text("Open a shared file…");
    h.type_text(link);
    h.key(Key::Enter, Mods::NONE);
}
#[test]
fn a_document_is_joined_by_its_link_from_home() {
    let at = folder("join");
    let id = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6";
    let (url, _) = server(vec![doc(id, "Quay", 390.0)]);
    let mut h = signed_in(&url, &at, ("ada@example.com", "x"));
    // What the server says is read before a frame.
    if !h.open_gpu() {
        return;
    }
    // One it does not have.
    ask_for(&mut h, &id.replace('a', "b"));
    shows(&mut h, "No file has this link or ID on your server.");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text(&format!("{url}/share/{id}"));
    h.key(Key::Enter, Mods::NONE);
    until(&mut h, |h| h.app.tabs.len() == 1);
    assert_eq!((h.app.now().name().as_str(), width(&h).as_str()), ("Quay", "390px"));
    assert!(!h.sees("Open a file someone shared"));
    // By its id alone, open already: it is shown, not opened twice.
    go_home(&mut h);
    ask_for(&mut h, id);
    until(&mut h, |h| !h.app.is_home());
    assert_eq!(h.app.tabs.len(), 1);
}
#[test]
fn a_link_waits_for_the_sign_in() {
    let at = folder("join-out");
    let id = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6";
    let (url, _) = server(vec![doc(id, "Quay", 390.0)]);
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(at.join("own"));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return;
    }
    ask_for(&mut h, id);
    shows(&mut h, "Server address");
    h.type_text(&url);
    h.key(Key::Enter, Mods::NONE);
    shows(&mut h, "Password");
    h.type_text("ada@example.com");
    h.key(Key::Tab, Mods::NONE);
    h.type_text("x");
    h.key(Key::Enter, Mods::NONE);
    until(&mut h, |h| h.app.tabs.len() == 1);
    assert_eq!(h.app.now().name(), "Quay");
}

#[test]
fn without_the_server_work_goes_on_and_leaves_once_it_answers() {
    let at = folder("away");
    let (url, there) = server(vec![doc("quay1", "Quay", 390.0)]);
    let mut h = signed_in(&url, &at, ("ada@example.com", "x"));
    h.click_text("Studio North");
    shows(&mut h, "Quay");
    h.click_text("Quay");
    until(&mut h, |h| h.app.tabs.len() == 1);
    there.lock().unwrap().out = true;
    set_width(&mut h, "444px");
    h.key(Key::Char('s'), Mods::CMD);
    shows(&mut h, "“Quay” is saved on this computer, not on the server yet. It goes there once the server answers again.");
    h.key(Key::Char('w'), Mods::CMD);
    assert!(h.app.tabs.is_empty() && h.app.own.prefs.copied[0].waits);
    // It opens again without the server.
    h.click_text("Home");
    h.click_text("Quay");
    until(&mut h, |h| h.app.tabs.len() == 1);
    assert_eq!(width(&h), "444px");
    there.lock().unwrap().out = false;
    go_home(&mut h);
    h.click_text("Studio North");
    until(&mut h, |h| !h.app.own.prefs.copied[0].waits);
    assert_eq!(width_in(&there.lock().unwrap().docs[0].file), "444px");
    // Gone from there, what is here can go back.
    there.lock().unwrap().docs.clear();
    h.app.show_tab(0);
    h.frame();
    set_width(&mut h, "445px");
    h.key(Key::Char('s'), Mods::CMD);
    shows(&mut h, "“Quay” is no longer on the server");
    h.click_text("Put mine back there");
    until(&mut h, |h| !h.app.own.prefs.copied[0].waits);
    assert_eq!(width_in(&there.lock().unwrap().docs[0].file), "445px");
    let _ = std::fs::remove_dir_all(at);
}

#[test]
fn what_is_deleted_there_waits_in_the_trash() {
    let at = folder("trash");
    let (url, there) = server(vec![doc("quay1", "Quay", 390.0), doc("rosa1", "Rosa", 390.0)]);
    let mut h = signed_in(&url, &at, ("ada@example.com", "x"));
    h.click_text("Studio North");
    shows(&mut h, "Quay");
    h.app.own.prefs.set(|p| p.home_rows = true);
    h.frame();
    let r = h.find("Quay").unwrap();
    // The three dots, at the end of the row, under the end of the search field.
    let end = h.find("Search documents…").unwrap();
    h.click(end.x + 200.0, r.y + 10.0);
    h.click_text("Move to trash");
    until(&mut h, |_| there.lock().unwrap().docs[0].binned);
    assert!(h.sees("“Quay” is in the trash of the server.") && !h.sees("Quay") && h.sees("Rosa"));
    h.click_text("Trash");
    shows(&mut h, "Deleted by Ada on 2026-12-26. Erased for good on 2027-01-25.");
    h.click_text("Restore");
    until(&mut h, |_| !there.lock().unwrap().docs[0].binned);
    shows(&mut h, "The trash is empty");
    there.lock().unwrap().docs[0].binned = true;
    h.click_text("Studio North");
    h.click_text("Trash");
    shows(&mut h, "Erase…");
    h.click_text("Erase…");
    assert!(h.sees("Erase “Quay”?"));
    h.click_text("Cancel");
    h.click_text("Erase…");
    h.click_text("Erase for good");
    until(&mut h, |_| there.lock().unwrap().docs.len() == 1);
    let _ = std::fs::remove_dir_all(at);
}

/// `KALKA_SERVER=http://localhost:8787` with the server of the official app, `KALKA_WHO=email:password`.
#[test]
fn a_real_server() {
    let (Ok(url), Ok(who)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_WHO")) else { return };
    let at = folder("real");
    let mut h = signed_in(&url, &at, who.split_once(':').unwrap());
    let s: Server = h.app.server().unwrap().open().unwrap();
    let net = Net::new();
    // Two of one name, one of them with what an address does not take.
    let d = s.create(&net, "Café d'or 50% & co").unwrap();
    let twin = s.create(&net, "Café d'or 50% & co").unwrap();
    assert!(s.file(&net, &d.id).unwrap().is_none());
    let first = s.put(&net, &d.id, file(390.0)).unwrap();
    assert!(s.document(&net, &d.id).unwrap().unwrap().is_as_of(first));
    s.put(&net, &twin.id, file(777.0)).unwrap();
    s.bin(&net, &twin.id).unwrap();
    let server_name = h.app.own.prefs.account.server.clone();
    h.click_text(&server_name);
    shows(&mut h, "Café d'or 50% & co");
    h.click_text("Café d'or 50% & co");
    until(&mut h, |h| h.app.tabs.len() == 1);
    assert_eq!(width(&h), "390px");
    set_width(&mut h, "400px");
    sent(&mut h);
    let there = || width_in(&s.file(&net, &d.id).unwrap().unwrap());
    assert_eq!(there(), "400px");
    s.put(&net, &d.id, file(700.0)).unwrap();
    set_width(&mut h, "410px");
    h.key(Key::Char('s'), Mods::CMD);
    shows(&mut h, "Someone else changed “Café d'or 50% & co”");
    assert_eq!(there(), "700px");
    h.click_text("Replace theirs");
    until(&mut h, |h| h.app.own.prefs.copied.iter().all(|c| !c.waits));
    assert_eq!(there(), "410px");
    s.bin(&net, &d.id).unwrap();
    go_home(&mut h);
    h.click_text("Trash");
    shows(&mut h, "Erase…");
    // Only what this test made.
    for b in s.trash(&net).unwrap().into_iter().filter(|b| [&d.id, &twin.id].contains(&&b.id)) {
        assert!(b.until > b.at && !b.by.is_empty());
        s.erase(&net, &b.id).unwrap()
    }
    let _ = std::fs::remove_dir_all(at);
}

/// A bucket: its files by their whole address, such as `/team/kalka_storage/canvases/a.kalka`.
#[derive(Default)]
struct Bucket {
    files: std::collections::BTreeMap<String, Vec<u8>>,
    out: bool,
    refuses: bool,
    /// It does not know how to write only over what is expected.
    simple: bool,
    asked: Vec<String>,
}
const PLACE: &str = "/team/kalka_storage/canvases/";
fn tag(b: &[u8]) -> String {
    kalka_files::sha1_hex(b)
}
impl Bucket {
    fn answer(&mut self, head: &str, body: Vec<u8>) -> (&'static str, String, Vec<u8>) {
        let line = head.lines().next().unwrap().trim_end_matches(" HTTP/1.1");
        self.asked.push(line.into());
        let none = |status| (status, String::new(), vec![]);
        if self.refuses {
            return none("403 Forbidden");
        }
        let (verb, path) = line.split_once(' ').unwrap();
        let wanted = |name: &str| head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix(&format!("{name}: ")).map(|v| v.trim().trim_matches('"').to_string()));
        if let Some(query) = path.strip_prefix("/team?") {
            // Two at a time, to be asked for the rest.
            let from = query.split('&').find_map(|q| q.strip_prefix("continuation-token=")).map_or(0, |n| n.parse().unwrap());
            let one = |(k, b): (&String, &Vec<u8>)| {
                format!("<Contents><Key>{}</Key><LastModified>2026-12-25T10:00:00.000Z</LastModified><ETag>&quot;{}&quot;</ETag></Contents>", &k["/team/".len()..], tag(b))
            };
            let all: String = self.files.iter().skip(from).take(2).map(one).collect();
            let more = if from + 2 < self.files.len() { format!("<NextContinuationToken>{}</NextContinuationToken>", from + 2) } else { String::new() };
            return ("200 OK", String::new(), format!("<ListBucketResult>{all}{more}</ListBucketResult>").into_bytes());
        }
        let there = self.files.get(path);
        match verb {
            "PUT" => {
                let (over, new) = (wanted("if-match"), wanted("if-none-match"));
                if self.simple && (over.is_some() || new.is_some()) {
                    return none("501 Not Implemented");
                }
                if new.is_some() && there.is_some() || over.is_some_and(|t| there.is_none_or(|b| tag(b) != t)) {
                    return none("412 Precondition Failed");
                }
                let t = tag(&body);
                self.files.insert(path.into(), body);
                ("200 OK", t, vec![])
            }
            _ => match there {
                Some(b) => ("200 OK", tag(b), if verb == "HEAD" { vec![] } else { b.clone() }),
                None => none("404 Not Found"),
            },
        }
    }
    fn put(&mut self, id: &str, name: &str, at: &str, file: Vec<u8>) {
        self.files.insert(format!("{PLACE}{id}"), file);
        let base = id.rsplit_once('.').unwrap().0;
        self.files.insert(format!("{PLACE}{base}.meta.json"), format!(r#"{{"name":"{name}","updatedAt":"{at}"}}"#).into_bytes());
    }
    fn width(&self, id: &str) -> String {
        width_in(&self.files[&format!("{PLACE}{id}")])
    }
    /// The document of this name: its id.
    fn called(&self, name: &str) -> Option<String> {
        let meta = self.files.iter().find(|(k, b)| k.ends_with(".meta.json") && String::from_utf8_lossy(b).contains(&format!("\"name\":\"{name}\"")))?.0;
        Some(format!("{}.kalka", meta.strip_prefix(PLACE)?.strip_suffix(".meta.json")?))
    }
}
fn bucket() -> (String, Arc<Mutex<Bucket>>) {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let there = Arc::new(Mutex::new(Bucket::default()));
    let all = there.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") && r.read_line(&mut head).unwrap_or(0) > 0 {}
            if head.is_empty() || all.lock().unwrap().out {
                continue;
            }
            let size = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ")?.parse().ok()).unwrap_or(0);
            let mut body = vec![0; size];
            r.read_exact(&mut body).unwrap();
            let (status, tag, answer) = all.lock().unwrap().answer(&head, body);
            let _ = write!(s, "HTTP/1.1 {status}\r\netag: \"{tag}\"\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", answer.len());
            let _ = s.write_all(&answer);
        }
    });
    (at, there)
}
/// Sets a storage from the page of Home, where nobody had one.
fn with_storage(at: &str, own: &std::path::Path, name: &str, key: (&str, &str)) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(own.join("own"));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.app.is_home() {
        go_home(&mut h)
    }
    h.click_text("Shared storage");
    fill_storage(&mut h, at, name, key);
    until(&mut h, |h| h.app.has_key("storage"));
    h
}
fn fill_storage(h: &mut Harness<Kalka>, at: &str, name: &str, key: (&str, &str)) {
    if !h.sees("Endpoint") {
        h.click_text("Set up storage")
    }
    h.type_text(at);
    for (field, value) in [("Bucket", name), ("Access key ID", key.0), ("Secret access key", key.1)] {
        let r = h.find(field).unwrap();
        h.click(r.x + 20.0, r.center().1 + 32.0);
        h.type_text(value)
    }
    h.click_text("Save")
}

#[test]
fn a_document_of_the_storage_is_opened_and_saved_in_place() {
    let at = folder("stored");
    let (url, there) = bucket();
    {
        let mut b = there.lock().unwrap();
        b.put("quay1.kalka", "Quay", "2026-12-26T09:00:00.000Z", file(390.0));
        b.put("rosa1.kalka", "Rosa", "2026-12-24T09:00:00.000Z", file(391.0));
        b.files.insert(format!("{PLACE}quay1.thumb.jpg"), b"a picture".to_vec());
        b.files.insert("/team/kalka_storage/libraries/x.kalka".into(), b"not a document".to_vec());
    }
    let mut h = with_storage(&url, &at, "team", ("AKID", "s3cr3t"));
    // The page the person was on shows what is there, once a storage is set.
    shows(&mut h, "Rosa");
    assert!(h.sees("Quay") && !h.sees("quay1") && !h.sees("Set up storage"));
    h.click_text("Quay");
    until(&mut h, |h| h.app.tabs.len() == 1);
    assert_eq!((h.app.now().name().as_str(), width(&h).as_str()), ("Quay", "390px"));
    set_width(&mut h, "400px");
    sent(&mut h);
    set_width(&mut h, "401px");
    sent(&mut h);
    {
        let b = there.lock().unwrap();
        assert_eq!(b.width("quay1.kalka"), "401px");
        let said = String::from_utf8_lossy(&b.files[&format!("{PLACE}quay1.meta.json")]).into_owned();
        assert!(said.contains(r#""name":"Quay""#) && !said.contains("2026-12-26T09:00:00.000Z"), "{said}");
        // The names are read once, not at every look.
        assert_eq!(b.asked.iter().filter(|a| a.starts_with("GET") && a.ends_with("rosa1.meta.json")).count(), 1);
    }
    // What someone else saved comes in while nothing waits here, and is not lost otherwise.
    there.lock().unwrap().put("quay1.kalka", "Quay", "2026-12-26T10:00:00.000Z", file(700.0));
    go_home(&mut h);
    h.click_text("Shared storage");
    until(&mut h, |h| width(h) == "700px");
    there.lock().unwrap().put("quay1.kalka", "Quay", "2026-12-26T10:00:00.000Z", file(720.0));
    h.click_text("Quay");
    until(&mut h, |h| !h.app.is_home());
    set_width(&mut h, "410px");
    h.key(Key::Char('s'), Mods::CMD);
    shows(&mut h, "Someone else changed “Quay”");
    assert!(h.sees("What you saved is on this computer, and theirs is in the storage. If yours replaces it, theirs is lost for good."));
    h.click_text("Keep both");
    until(&mut h, |h| h.app.own.prefs.copied.iter().all(|c| !c.waits));
    {
        let b = there.lock().unwrap();
        assert_eq!((b.width("quay1.kalka").as_str(), b.width(&b.called("Quay copy").unwrap()).as_str()), ("720px", "410px"));
    }
    // A service that does not know how to be careful is written to all the same.
    there.lock().unwrap().simple = true;
    set_width(&mut h, "411px");
    sent(&mut h);
    {
        let b = there.lock().unwrap();
        assert_eq!(b.width(&b.called("Quay copy").unwrap()), "411px")
    }
    // Without the storage, work stays here and leaves later.
    there.lock().unwrap().out = true;
    set_width(&mut h, "412px");
    h.key(Key::Char('s'), Mods::CMD);
    shows(&mut h, "“Quay” is saved on this computer, not in the storage yet. It goes there once the storage answers again.");
    there.lock().unwrap().out = false;
    go_home(&mut h);
    h.click_text("Shared storage");
    until(&mut h, |h| h.app.own.prefs.copied.iter().all(|c| !c.waits));
    {
        let mut b = there.lock().unwrap();
        assert_eq!(b.width(&b.called("Quay copy").unwrap()), "412px");
        b.refuses = true;
    }
    h.click_text("Home");
    h.click_text("Shared storage");
    shows(&mut h, "The storage turned the key down. Look at it, and at what it may do.");
    let _ = std::fs::remove_dir_all(at);
}

#[test]
fn a_library_goes_through_the_storage_to_the_others_of_the_team() {
    use kalka_app::{Command, Deed, Msg, Tab};
    let (hers, his) = (folder("books-hers"), folder("books-his"));
    let (url, there) = bucket();
    const BOOKS: &str = "/team/kalka_storage/libraries/";
    there.lock().unwrap().files.insert(format!("{BOOKS}bad/1.kalka"), b"not a library".to_vec());
    let key = ("AKID", "s3cr3t");
    let mut a = with_storage(&url, &hers, "team", key);
    if !a.open_gpu() {
        return;
    }
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    d.read_nodes("<div data-kalka-name='Badge' style='position:absolute;left:40px;top:60px;padding:4px 8px;background:#335ceb'><div data-kalka-name='Label'>New</div></div>", board);
    let badge = d.layers(board).next().unwrap();
    d.start_history();
    a.app.add(Tab::new(d, None));
    a.frame();
    a.app.now_mut().edit.pick([badge]);
    let run = |h: &mut Harness<Kalka>, deed| {
        h.send(Msg::Do(Command::Part(deed)));
        h.frame()
    };
    let shot = |h: &mut Harness<Kalka>, name: &str| {
        if let Ok(dir) = std::env::var("KALKA_SHOTS") {
            h.wait(0.3);
            h.shot(&format!("{dir}/{name}.png"))
        }
    };
    run(&mut a, Deed::Create);

    // First on her computer only, then for the team.
    run(&mut a, Deed::Libraries);
    let press = |h: &mut Harness<Kalka>, words: &str| {
        let r = h.tipped(words).unwrap_or_else(|| panic!("no button {words}"));
        h.click(r.center().0, r.center().1)
    };
    press(&mut a, "Libraries");
    a.click_text("Publish this document…");
    shows(&mut a, "Changes: 1 of 1");
    a.type_text("Badges");
    a.click_text("Share with your team");
    a.click_text("Publish");
    shows(&mut a, "“Badges” is published, with 1 component");
    assert!(there.lock().unwrap().files.keys().all(|k| !k.contains("badges")));
    run(&mut a, Deed::Libraries);
    let r = a.tipped("Use in this document").unwrap();
    a.click(r.x - 18.0, r.center().1);
    until(&mut a, |h| h.sees("Share with your team"));
    shot(&mut a, "books-share");
    a.click_text("Share with your team");
    shows(&mut a, "“Badges” is in the storage, for your team");
    assert!(a.tipped("In your shared storage").is_some());

    // The one after goes there as it is published.
    let e = &mut a.app.now_mut().edit;
    e.doc.begin("Color");
    e.doc.set_style(badge, "background", "#c0392b");
    e.doc.commit();
    press(&mut a, "Libraries");
    a.click_text("Publish this document…");
    shows(&mut a, "Changes: 1 of 1");
    shot(&mut a, "books-publish");
    a.click_text("Publish");
    let count = || there.lock().unwrap().files.keys().filter(|k| k.starts_with(&format!("{BOOKS}badges/"))).count();
    until(&mut a, |_| count() == 2);

    // Another computer has it, with both versions.
    let mut b = with_storage(&url, &his, "team", key);
    b.open_gpu();
    b.app.add(Tab::new(kalka_files::blank(), None));
    b.frame();
    run(&mut b, Deed::Libraries);
    shows(&mut b, "Badges");
    assert!(!b.sees("bad"), "what is no library is left there");
    let shelf = kalka_parts::library::Shelf::new(his.join("own/libraries"));
    assert_eq!(shelf.versions("badges").len(), 2);
    // Nothing comes twice.
    let read = || there.lock().unwrap().asked.iter().filter(|l| l.starts_with(&format!("GET {BOOKS}badges/"))).count();
    let before = read();
    b.key(Key::Esc, Mods::NONE);
    run(&mut b, Deed::Libraries);
    there.lock().unwrap().refuses = true;
    b.key(Key::Esc, Mods::NONE);
    std::thread::sleep(std::time::Duration::from_millis(300));
    kalka_ui::App::woken(&mut b.app, &mut b.host.cx());
    b.frame();
    run(&mut b, Deed::Libraries);
    shows(&mut b, "The storage turned the key down. Look at it, and at what it may do.");
    assert!(b.sees("Badges") && read() == before);
    shot(&mut b, "books-refused");
    for f in [hers, his] {
        let _ = std::fs::remove_dir_all(f);
    }
}

#[test]
fn a_document_gets_a_place_in_the_storage() {
    let at = folder("placed");
    let (url, there) = bucket();
    // An official file: it opens, and is never written over.
    let fig = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/src/files/card.fig")).unwrap();
    there.lock().unwrap().put("old1.fig", "Pomelo", "2026-12-26T09:00:00.000Z", fig.clone());
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(at.join("own"));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.key(Key::Char('n'), Mods::CMD);
    h.send(kalka_app::Msg::Do(kalka_app::Command::SaveToStorage));
    // Nothing is set: the panel comes over the document, and the save goes on after it.
    assert!(!h.app.is_home() && h.sees("Endpoint"));
    fill_storage(&mut h, &url, "team", ("AKID", "s3cr3t"));
    until(&mut h, |h| h.app.now().path.is_some() && h.app.own.prefs.copied.iter().all(|c| !c.waits));
    assert!(!h.sees("Endpoint") && there.lock().unwrap().called("Untitled").is_some());
    go_home(&mut h);
    h.click_text("Shared storage");
    shows(&mut h, "Pomelo");
    assert!(h.sees(".fig") && h.sees("Untitled"));
    h.click_text("Pomelo");
    until(&mut h, |h| h.app.tabs.len() == 2);
    assert!(h.app.now().path.is_none() && h.sees("This is a file of the official app. Saving it makes a new one beside it in the storage."));
    sent(&mut h);
    until(&mut h, |h| h.app.now().path.is_some() && h.app.own.prefs.copied.iter().all(|c| !c.waits));
    let b = there.lock().unwrap();
    assert!(b.files[&format!("{PLACE}old1.fig")] == fig);
    assert_eq!(b.files.keys().filter(|k| k.ends_with(".kalka")).count(), 2);
    drop(b);
    let _ = std::fs::remove_dir_all(at);
}

/// `KALKA_S3=http://localhost:4568/bucket`, `KALKA_S3_KEY=id:secret`, with an S3 server that checks signatures.
#[test]
fn a_real_storage() {
    let (Ok(url), Ok(key)) = (std::env::var("KALKA_S3"), std::env::var("KALKA_S3_KEY")) else { return };
    let at = folder("real-storage");
    let ((address, name), key) = (url.rsplit_once('/').unwrap(), key.split_once(':').unwrap());
    let b = kalka_net::Bucket { address: address.into(), name: name.into(), region: String::new(), key: key.0.into(), secret: key.1.into() };
    let net = Net::new();
    let put = |id: &str, w, over| b.put(&net, id, "Café d'or 50% & co", file(w), over).unwrap();
    let id = kalka_net::Bucket::new_id().unwrap();
    let first = put(&id, 390.0, kalka_net::Over::Only(0)).unwrap();
    assert_eq!((put(&id, 391.0, kalka_net::Over::Only(0)), b.mark(&net, &id).unwrap()), (None, first));
    let mut h = with_storage(address, &at, name, key);
    shows(&mut h, "Café d'or 50% & co");
    h.click_text("Café d'or 50% & co");
    until(&mut h, |h| h.app.tabs.len() == 1);
    assert_eq!(width(&h), "390px");
    set_width(&mut h, "400px");
    sent(&mut h);
    let there = || width_in(&b.file(&net, &id).unwrap().unwrap().0);
    assert_eq!(there(), "400px");
    put(&id, 700.0, kalka_net::Over::Anything);
    set_width(&mut h, "410px");
    h.key(Key::Char('s'), Mods::CMD);
    shows(&mut h, "Someone else changed “Café d'or 50% & co”");
    assert_eq!(there(), "700px");
    h.click_text("Replace theirs");
    until(&mut h, |h| h.app.own.prefs.copied.iter().all(|c| !c.waits));
    assert_eq!(there(), "410px");
    let _ = std::fs::remove_dir_all(at);
}

/// `KALKA_SHOTS=folder`: the server's documents, its trash and the questions.
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    for (theme, name) in [(Theme::Dark, "dark"), (Theme::Light, "light")] {
        let at = folder(name);
        let all = vec![
            doc("quay1", "Quay", 390.0),
            Doc { of: Some("quay1"), ..doc("branch1", "Quay in blue", 391.0) },
            doc("rosa1", "Rosa", 390.0),
            doc("verger1", "Verger", 390.0),
            Doc { binned: true, ..doc("ledger1", "Ledger", 390.0) },
            Doc { binned: true, ..doc("pomelo1", "Pomelo", 390.0) },
        ];
        let (url, there) = server(all);
        let mut h = signed_in(&url, &at, ("ada@example.com", "x"));
        assert!(h.open_gpu());
        h.app.own.prefs.set(|p| (p.theme, p.seed) = (theme, "ada".into()));
        h.scale = 2.0;
        let shot = |h: &mut Harness<Kalka>, what: &str| {
            h.wait(0.5);
            h.shot(&format!("{to}/{name}-{what}.png"))
        };
        h.click_text("Studio North");
        shows(&mut h, "Verger");
        h.click_text("Quay");
        until(&mut h, |h| h.app.tabs.len() == 1);
        go_home(&mut h);
        h.click_text("Studio North");
        until(&mut h, |h| h.sees("1 branch"));
        std::thread::sleep(std::time::Duration::from_secs(2));
        shot(&mut h, "server");
        h.click_text("Home");
        shot(&mut h, "recent");
        h.click_text("Trash");
        shows(&mut h, "Restore");
        shot(&mut h, "trash");
        h.click_text("Erase…");
        shot(&mut h, "erase");
        h.key(Key::Esc, Mods::NONE);
        h.app.show_tab(0);
        there.lock().unwrap().docs[0].saved += 5000;
        set_width(&mut h, "444px");
        h.key(Key::Char('s'), Mods::CMD);
        shows(&mut h, "Someone else changed “Quay”");
        shot(&mut h, "changed");
        let _ = std::fs::remove_dir_all(&at);

        let (url, there) = bucket();
        for (i, (name, w)) in [("Quay", 390.0), ("Rosa", 391.0), ("Verger", 392.0)].into_iter().enumerate() {
            there.lock().unwrap().put(&format!("d{i}.kalka"), name, "2026-12-25T09:00:00.000Z", file(w))
        }
        there.lock().unwrap().put("old.fig", "Pomelo", "2026-12-20T09:00:00.000Z", vec![1]);
        let mut k = Kalka::new(Arc::new(|| {}));
        k.remember(at.join("own"));
        let mut h = Harness::new(k, 1440.0, 900.0);
        assert!(h.open_gpu());
        h.app.own.prefs.set(|p| (p.theme, p.seed) = (theme, "ada".into()));
        h.scale = 2.0;
        h.click_text("Shared storage");
        shot(&mut h, "no-storage");
        h.click_text("Set up storage");
        shot(&mut h, "set-storage");
        fill_storage(&mut h, &url, "team", ("AKID", "s3cr3t"));
        shows(&mut h, "Verger");
        h.click_text("Quay");
        until(&mut h, |h| h.app.tabs.len() == 1);
        go_home(&mut h);
        h.click_text("Shared storage");
        std::thread::sleep(std::time::Duration::from_secs(2));
        shot(&mut h, "storage");
        let _ = std::fs::remove_dir_all(at);
    }
}
