// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A document several people have open at the same time, with the server of the official app on this computer:
//! `KALKA_SERVER=http://localhost:8787`, where ada@example.com runs it, bob@example.com is an editor and
//! vic@example.com a viewer, all with the password in `KALKA_ROOMS`. It takes ten sign-ins of a person in a
//! quarter of an hour: three runs of all this.
use kalka_app::Kalka;
use kalka_doc::Id;
use kalka_files::{Copier, Folder};
use kalka_net::{Net, Server};
use kalka_notes::{Anchor, Author, Message, Thread, threads};
use kalka_ui::{Harness, Key, Mods};
use std::io::{ErrorKind, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering::Relaxed};
use std::time::Duration;

type Window = Harness<Kalka>;

fn folder(name: &str) -> PathBuf {
    let f = std::env::temp_dir().join(format!("kalka-rooms-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&f);
    std::fs::create_dir_all(&f).unwrap();
    f
}
/// One the server has no document of: numbers of processes come back, and two of one name look the same.
fn new_name(word: &str) -> String {
    format!("{word} {}", std::time::UNIX_EPOCH.elapsed().unwrap().as_micros())
}
fn file() -> Vec<u8> {
    let mut d = kalka_files::blank();
    for (i, n) in ["Home", "Cart", "Pay"].into_iter().enumerate() {
        kalka_files::add_artboard(&mut d, 0, n, (i as f32 * 500.0, 0.0, 390.0, 800.0));
    }
    let to = folder(&new_name("file")).join("a.kalka");
    Folder::default().save_as(&Copier::default().copy(&d), &Default::default(), &to).unwrap();
    std::fs::read(to).unwrap()
}
/// Lets every window live until this is so.
#[track_caller]
fn until(all: &mut [&mut Window], mut what: impl FnMut(&[&mut Window]) -> bool) {
    let start = std::time::Instant::now();
    while !what(all) {
        if start.elapsed().as_secs() >= 20 {
            for h in all.iter_mut() {
                h.shot("/tmp/never.png");
                let k = &h.app;
                eprintln!("{} tabs, notice {:?}, copies {:?}", k.tabs.len(), k.notice, k.own.prefs.copied);
                if let Some(r) = k.tabs.first().and_then(|t| t.room.as_ref()) {
                    eprintln!("live {} online {} ended {:?} arrived {}", r.is_live(), r.online, r.ended.is_some(), r.has_arrived())
                }
            }
            panic!("it never came")
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        for h in all.iter_mut() {
            kalka_ui::App::woken(&mut h.app, &mut h.host.cx());
            h.wait(0.01)
        }
    }
}
fn window(at: &str, own: &std::path::Path, who: &str, password: &str) -> Window {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.remember(own.join(who));
    k.own.prefs.set(|p| p.name = format!("{}{}", who[..1].to_uppercase(), &who[1..]));
    let mut h = Harness::new(k, 1440.0, 900.0);
    assert!(h.open_gpu());
    if h.app.server().is_some() {
        return h;
    }
    h.key(Key::Char(','), Mods::CMD);
    for words in ["Account and settings", "Account"] {
        if !h.sees("Sign in") {
            h.click_text(words)
        }
    }
    h.click_text("Sign in");
    h.type_text(at);
    h.click_text("Continue");
    until(&mut [&mut h], |h| h[0].sees("Password"));
    h.type_text(&format!("{who}@example.com"));
    h.key(Key::Tab, Mods::NONE);
    h.type_text(password);
    h.key(Key::Enter, Mods::NONE);
    until(&mut [&mut h], |h| h[0].app.server().is_some());
    let r = h.tipped("Back to Home").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    h
}
/// A document on the server, and a window that shows it.
fn shown(at: &str, own: &std::path::Path, password: &str, name: &str) -> (Window, Server, String) {
    let mut a = window(at, own, "ada", password);
    let server: Server = a.app.server().unwrap().open().unwrap();
    let id = server.create(&Net::new(), name).unwrap().id;
    server.put(&Net::new(), &id, file()).unwrap();
    open(&mut a, name);
    (a, server, id)
}
fn open(h: &mut Window, name: &str) {
    let server = h.app.own.prefs.account.server.clone();
    h.click_text(&server);
    until(&mut [h], |h| h[0].sees(name));
    h.click_text(name);
    until(&mut [h], |h| h[0].app.tabs.len() == 1 && h[0].app.now().room.as_ref().is_some_and(|r| r.is_live()))
}
fn room(h: &Window) -> &kalka_app::people::room::Room {
    h.app.now().room.as_ref().unwrap()
}
fn layer(h: &Window, name: &str) -> Id {
    let d = &h.app.now().edit.doc;
    d.layers(h.app.now().edit.body()).find(|l| d.attr(*l, kalka_doc::name::KALKA_NAME) == name).unwrap_or_else(|| panic!("no {name}"))
}
fn style(h: &Window, name: &str, prop: &str) -> String {
    h.app.now().edit.doc.style(layer(h, name), prop).into()
}
fn set(h: &mut Window, name: &str, prop: &str, to: &str) {
    let id = layer(h, name);
    let d = &mut h.app.now_mut().edit.doc;
    d.begin("Change");
    d.set_style(id, prop, to);
    d.commit()
}

#[test]
fn people_change_a_document_together() {
    let (Ok(at), Ok(password)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_ROOMS")) else { return };
    let own = folder("together");
    let name = new_name("Quay");
    let net = Net::new();
    let (mut a, server, id) = shown(&at, &own, &password, &name);
    let mut b = window(&at, &own, "bob", &password);
    open(&mut b, &name);

    // Each their own layer, at once; then each undoes their own.
    set(&mut a, "Home", "width", "400px");
    set(&mut b, "Cart", "width", "500px");
    until(&mut [&mut a, &mut b], |w| style(w[1], "Home", "width") == "400px" && style(w[0], "Cart", "width") == "500px");
    b.app.now_mut().edit.doc.undo();
    until(&mut [&mut a, &mut b], |w| style(w[0], "Cart", "width") == "390px");
    assert_eq!((style(&a, "Home", "width"), style(&b, "Home", "width")), ("400px".into(), "400px".into()));

    // A viewer sees it, and what they draw goes away.
    let mut v = window(&at, &own, "vic", &password);
    open(&mut v, &name);
    assert_eq!(style(&v, "Home", "width"), "400px");
    set(&mut v, "Pay", "width", "1px");
    until(&mut [&mut v], |w| style(w[0], "Pay", "width") == "390px");
    set(&mut a, "Pay", "height", "900px");
    until(&mut [&mut a, &mut b, &mut v], |w| w.iter().all(|w| style(w, "Pay", "height") == "900px"));

    // The file follows, and the copy of each.
    let there = || {
        let d = kalka_files::from_bytes("", &server.file(&net, &id).unwrap().unwrap()).unwrap().0;
        let b = d.pages()[0].body;
        d.layers(b).map(|l| d.style(l, "height").to_string()).last().unwrap()
    };
    let start = std::time::Instant::now();
    while there() != "900px" {
        assert!(start.elapsed().as_secs() < 20);
        let mut frames = 0;
        until(&mut [&mut a, &mut b], |_| {
            frames += 1;
            frames > 20
        })
    }

    // One closes; the other goes on; whoever comes back finds all of it.
    b.key(Key::Char('w'), Mods::CMD);
    until(&mut [&mut b], |w| w[0].app.tabs.is_empty());
    set(&mut a, "Cart", "width", "600px");
    until(&mut [&mut a], |w| room(w[0]).has_arrived() && w[0].app.now().edit.doc.is_saved());
    open(&mut b, &name);
    assert_eq!(style(&b, "Cart", "width"), "600px");

    // Closed before its file went, while the other sent theirs: nobody is asked whose is the right one.
    for (i, to) in ["610px", "620px", "630px"].into_iter().enumerate() {
        set(&mut b, "Cart", "width", to);
        set(&mut a, "Home", "width", to);
        until(&mut [&mut a, &mut b], |w| style(w[0], "Cart", "width") == to && style(w[1], "Home", "width") == to);
        b.key(Key::Char('w'), Mods::CMD);
        a.key(Key::Char('s'), Mods::CMD);
        until(&mut [&mut a, &mut b], |w| w[1].app.tabs.is_empty() && w[0].app.now().edit.doc.is_saved());
        // The first time it opens again at once.
        if i > 0 {
            until(&mut [&mut a, &mut b], |w| w[1].app.own.prefs.copied.iter().all(|c| !c.waits));
        }
        assert!(!b.sees("Keep both"));
        open(&mut b, &name);
        assert_eq!((style(&b, "Cart", "width"), style(&b, "Home", "width")), (to.into(), to.into()))
    }
}

/// A line to the server that can be cut. The server tells the way in a room by its own address, so the port
/// is one as long as its own and takes its place in what it says.
struct Wire {
    at: String,
    cut: Arc<AtomicBool>,
}
fn swap(all: &mut [u8], from: &str, to: &str) {
    while let Some(i) = all.windows(from.len()).position(|w| w == from.as_bytes()) {
        all[i..i + to.len()].copy_from_slice(to.as_bytes())
    }
}
fn wire(to: &str) -> Wire {
    let to = to.trim_start_matches("http://").to_string();
    let l = (5000..9999).find_map(|p| TcpListener::bind(("127.0.0.1", p)).ok()).unwrap();
    let here = format!("localhost:{}", l.local_addr().unwrap().port());
    assert_eq!(here.len(), to.len(), "the server is on a port of four digits");
    let at = format!("http://{here}");
    let cut = Arc::new(AtomicBool::new(false));
    let off = cut.clone();
    std::thread::spawn(move || {
        for a in l.incoming().map_while(Result::ok) {
            let Some(b) = Some(&to).filter(|_| !off.load(Relaxed)).and_then(|t| TcpStream::connect(t).ok()) else { continue };
            for (mut from, mut into) in [(a.try_clone().unwrap(), b.try_clone().unwrap()), (b, a)] {
                let (off, to, here) = (off.clone(), to.clone(), here.clone());
                from.set_read_timeout(Some(Duration::from_millis(20))).unwrap();
                std::thread::spawn(move || {
                    let mut some = [0; 65536];
                    while !off.load(Relaxed) {
                        match from.read(&mut some) {
                            Ok(0) => break,
                            Ok(n) if {
                                swap(&mut some[..n], &to, &here);
                                swap(&mut some[..n], "gzip", "none");
                                into.write_all(&some[..n]).is_ok()
                            } => {}
                            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {}
                            _ => break,
                        }
                    }
                    let _ = (from.shutdown(Shutdown::Both), into.shutdown(Shutdown::Both));
                });
            }
        }
    });
    Wire { at, cut }
}

#[test]
fn work_without_the_line_arrives_later() {
    let (Ok(at), Ok(password)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_ROOMS")) else { return };
    let own = folder("apart");
    let name = new_name("Train");
    let net = Net::new();
    let (mut a, server, id) = shown(&at, &own, &password, &name);
    let line = wire(&at);
    let mut b = window(&line.at, &own, "bob", &password);
    open(&mut b, &name);

    // Both go on while the line is cut, and have the same once it is back.
    line.cut.store(true, Relaxed);
    until(&mut [&mut b], |w| !room(w[0]).online);
    set(&mut b, "Cart", "width", "510px");
    set(&mut a, "Home", "width", "410px");
    until(&mut [&mut a, &mut b], |w| room(w[0]).has_arrived() && w[1].app.now().edit.doc.is_saved());
    assert_eq!((style(&a, "Cart", "width"), style(&b, "Home", "width")), ("390px".into(), "390px".into()));
    line.cut.store(false, Relaxed);
    until(&mut [&mut a, &mut b], |w| style(w[0], "Cart", "width") == "510px" && style(w[1], "Home", "width") == "410px");

    // The document is closed while it is cut: what was done waits beside the copy, and goes when it opens.
    until(&mut [&mut b], |w| room(w[0]).has_arrived() && w[0].app.now().edit.doc.is_saved());
    line.cut.store(true, Relaxed);
    until(&mut [&mut b], |w| !room(w[0]).online);
    set(&mut b, "Pay", "width", "520px");
    until(&mut [&mut b], |w| w[0].app.now().edit.doc.is_saved());
    b.key(Key::Char('w'), Mods::CMD);
    until(&mut [&mut b], |w| w[0].app.tabs.is_empty());
    set(&mut a, "Pay", "height", "920px");
    until(&mut [&mut a], |w| room(w[0]).has_arrived());
    assert_eq!(style(&a, "Pay", "width"), "390px");
    line.cut.store(false, Relaxed);
    let copy = PathBuf::from(&b.app.own.prefs.copied[0].path);
    assert!(copy.with_extension("room").exists());
    open(&mut b, &name);
    until(&mut [&mut a, &mut b], |w| w.iter().all(|w| style(w, "Pay", "width") == "520px" && style(w, "Pay", "height") == "920px"));
    until(&mut [&mut b], |_| !copy.with_extension("room").exists());

    // What comes in by other ways takes the place of the document, for all, and can be undone.
    server.put(&net, &id, file()).unwrap();
    until(&mut [&mut a, &mut b], |w| w.iter().all(|w| style(w, "Pay", "width") == "390px" && style(w, "Home", "width") == "390px"));
}

fn comment(h: &mut Window, words: &str) {
    let by = Author { name: h.app.own.prefs.name.clone(), ..Author::default() };
    let d = &mut h.app.now_mut().edit.doc;
    let id = format!("t{}", words.len());
    let page = Anchor { page: threads(d).first().map_or("page".into(), |t| t.at.page.clone()), layer: String::new(), x: 40.0, y: 50.0 };
    kalka_notes::add(d, Thread::new(id.clone(), page, Message::new(format!("{id}-1"), by, words, 1_790_000_000_000)))
}
fn said(h: &Window) -> Vec<(String, String)> {
    threads(&h.app.now().edit.doc).into_iter().flat_map(|t| t.messages).map(|m| (m.by.name, m.text)).collect()
}

#[test]
fn who_may_only_look_can_comment_and_a_deleted_document_stays_as_a_copy() {
    let (Ok(at), Ok(password)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_ROOMS")) else { return };
    let own = folder("looking");
    let name = new_name("Harbour");
    let (mut a, server, id) = shown(&at, &own, &password, &name);
    let mut v = window(&at, &own, "vic", &password);
    open(&mut v, &name);
    comment(&mut v, "Bigger, please");
    until(&mut [&mut a, &mut v], |w| w.iter().all(|w| said(w) == [("Vic".into(), "Bigger, please".into())]));
    // Nobody who may put it in the document is there: it waits, and the others who look see it.
    a.key(Key::Char('w'), Mods::CMD);
    until(&mut [&mut a], |w| w[0].app.tabs.is_empty());
    comment(&mut v, "And rounder");
    until(&mut [&mut v], |w| room(w[0]).has_arrived());
    assert_eq!(said(&v).len(), 2);
    open(&mut a, &name);
    until(&mut [&mut a, &mut v], |w| w.iter().all(|w| said(w).len() == 2));
    comment(&mut a, "It is now");
    until(&mut [&mut a, &mut v], |w| w.iter().all(|w| said(w).len() == 3));
    until(&mut [&mut a], |w| room(w[0]).has_arrived() && w[0].app.now().edit.doc.is_saved());
    assert!(v.app.now().edit.doc.is_saved());

    server.bin(&Net::new(), &id).unwrap();
    until(&mut [&mut a, &mut v], |w| w.iter().all(|w| w.app.now().room.as_ref().is_none_or(|r| !r.is_live())));
    assert_eq!(said(&a).len(), 3);
    let notice = a.app.notice.as_deref().unwrap_or_default();
    assert!(notice.contains("What you see is your copy of it."), "{notice}");
    a.shot("/tmp/gone.png");
}

fn others(h: &Window) -> Vec<&kalka_app::people::presence::Face> {
    room(h).presence.others.iter().filter_map(|o| o.face.as_ref()).collect()
}

#[test]
fn people_see_where_the_others_are_and_follow_them() {
    let (Ok(at), Ok(password)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_ROOMS")) else { return };
    let own = folder("seeing");
    let name = new_name("Bridge");
    let (mut a, _, _) = shown(&at, &own, &password, &name);
    let mut b = window(&at, &own, "bob", &password);
    open(&mut b, &name);
    let mut v = window(&at, &own, "vic", &password);
    open(&mut v, &name);
    until(&mut [&mut a, &mut b, &mut v], |w| w.iter().all(|w| others(w).len() == 2));
    let cart = layer(&b, "Cart");
    b.app.now_mut().edit.pick([cart]);
    b.move_to(700.0, 400.0);
    until(&mut [&mut a, &mut b, &mut v], |w| others(w[0]).iter().any(|f| f.name == "Bob" && f.at.is_some() && f.picked.len() == 1));
    let t = std::time::Instant::now();
    until(&mut [&mut a, &mut b, &mut v], |_| t.elapsed().as_millis() > 600);
    let shots = std::env::var("KALKA_SHOTS").ok();
    if let Some(to) = &shots {
        a.shot(&format!("{to}/presence.png"))
    }

    // Ada goes where Bob goes, until Ada moves the view.
    let f = a.tipped("Follow Bob").unwrap();
    a.click(f.x + 5.0, f.y + 14.0);
    assert!(a.sees("Following Bob"));
    b.app.now_mut().edit.camera = kalka_canvas::Camera { x: 480.0, y: 100.0, zoom: 1.5 };
    let same = |a: kalka_canvas::Camera, b: kalka_canvas::Camera| (a.x - b.x).abs() < 1.0 && (a.y - b.y).abs() < 1.0 && (a.zoom - b.zoom).abs() < 0.02;
    until(&mut [&mut a, &mut b], |w| same(w[0].app.now().edit.camera, w[1].app.now().edit.camera));
    if let Some(to) = &shots {
        a.shot(&format!("{to}/following.png"))
    }
    // Both at once would go round for ever.
    let f = b.tipped("Follow Ada").unwrap();
    b.click(f.x + 5.0, f.y + 14.0);
    until(&mut [&mut a, &mut b], |w| !(w[0].sees("Following Bob") && w[1].sees("Following Ada")));
    a.key(Key::Esc, Mods::NONE);
    b.key(Key::Esc, Mods::NONE);
    assert!(!a.sees("Following Bob") && !b.sees("Following Ada"));

    // Who closes the document is no longer there.
    b.key(Key::Char('w'), Mods::CMD);
    until(&mut [&mut a, &mut b, &mut v], |w| others(w[0]).len() == 1 && others(w[2]).len() == 1);
}

/// What is at this address of the server, for anyone.
fn public(url: &str) -> (u16, serde_json::Value) {
    let a = Net::new().send(kalka_net::Ask::get(url)).unwrap();
    let status = a.status();
    (status, a.json(1 << 25).unwrap_or_default())
}
#[test]
fn a_file_goes_on_the_server_and_its_prototype_to_a_client() {
    let (Ok(at), Ok(password)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_ROOMS")) else { return };
    let shots = std::env::var("KALKA_SHOTS").ok();
    let shot = |h: &mut Window, name: &str| {
        if let Some(to) = &shots {
            h.shot(&format!("{to}/{name}.png"))
        }
    };
    let own = folder("sharing");
    let mut a = window(&at, &own, "ada", &password);
    let name = new_name("Lamp");
    let mine = own.join(format!("{name}.kalka"));
    std::fs::write(&mine, file()).unwrap();
    a.app.open(&mine);
    until(&mut [&mut a], |w| w[0].app.tabs.len() == 1);
    a.click_text("Share");
    shot(&mut a, "share-start");
    let team = a.app.own.prefs.account.server.clone();
    a.click_text("Can view");
    a.click_text(&format!("Save on {team}"));
    until(&mut [&mut a], |w| w[0].app.now().room.as_ref().is_some_and(|r| r.is_live() && r.has_arrived()));
    until(&mut [&mut a], |w| w[0].sees("Can view"));
    shot(&mut a, "share-server");
    let server: Server = a.app.server().unwrap().open().unwrap();
    let id = room(&a).id.clone();
    assert!(server.document(&Net::new(), &id).unwrap().unwrap().to_look);
    a.click_text("Can edit");
    until(&mut [&mut a], |_| !server.document(&Net::new(), &id).unwrap().unwrap().to_look);
    // The one it was made from stays as it was, where it was.
    assert!(mine.exists() && a.app.now().path.as_ref() != Some(&mine));

    // A teammate types what Ada sent them.
    a.click_text("Copy file ID");
    let mut b = window(&at, &own, "bob", &password);
    b.click_text("Other ways to begin");
    b.click_text("Open a shared file…");
    b.type_text("nothing");
    b.key(Key::Enter, Mods::NONE);
    assert!(b.sees("No file has this link or ID on your server."));
    shot(&mut b, "join");
    b.key(Key::Char('a'), Mods::CMD);
    b.type_text(&format!("{at}/documents/{id}"));
    b.key(Key::Enter, Mods::NONE);
    until(&mut [&mut a, &mut b], |w| w[1].app.tabs.len() == 1 && w[1].app.now().room.as_ref().is_some_and(|r| r.is_live()) && others(w[0]).len() == 1);

    // The public link.
    let on = a.tipped("A client opens the prototype of this page in a browser, without an account, and comments on it.").unwrap();
    a.click(on.center().0, on.center().1);
    until(&mut [&mut a, &mut b], |w| w[0].sees("Last sent: now") && w[0].sees("Copied"));
    shot(&mut a, "share-client");
    let url = server.public(&Net::new(), &id).unwrap().url.unwrap();
    let (_, p) = public(&format!("{url}/prototype"));
    let names: Vec<&str> = p["screens"].as_array().unwrap().iter().map(|s| s["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["Home", "Cart", "Pay"]);
    assert_eq!(p["start"], p["screens"][0]["id"]);
    if let Some(to) = &shots {
        std::fs::write(format!("{to}/client.url"), &url).unwrap()
    }

    // It follows what Ada does, and what the client says comes in.
    let on = a.tipped("Your changes are sent by themselves while the file is open here.").unwrap();
    a.click(on.center().0, on.center().1);
    a.key(Key::Esc, Mods::NONE);
    until(&mut [&mut a], |w| w[0].app.own.prefs.copied.iter().any(|c| c.id == id && !c.follows.is_empty()));
    let cart = layer(&a, "Cart");
    a.app.now_mut().edit.rename(cart, "Basket");
    until(&mut [&mut a, &mut b], |_| public(&format!("{url}/prototype")).1["screens"][1]["name"] == "Basket");
    let comment = serde_json::json!({"visitor": "a1b2c3d4e5f6a7b8", "name": "Chloe", "text": "Warmer, please", "screenId": p["start"], "x": 20, "y": 30});
    assert_eq!(Net::new().send(kalka_net::Ask::post(format!("{url}/comments")).json(&comment)).unwrap().status(), 201);
    until(&mut [&mut a, &mut b], |w| w.iter().all(|w| said(w).iter().any(|s| s.1 == "Warmer, please")));
    a.click_text("Share");
    until(&mut [&mut a], |w| w[0].sees("Last sent: now. Client comments: 1"));
    shot(&mut a, "share-comments");

    // Closed, it leads nowhere, and following does not open it again.
    let on = a.tipped("A client opens the prototype of this page in a browser, without an account, and comments on it.").unwrap();
    a.click(on.center().0, on.center().1);
    until(&mut [&mut a, &mut b], |_| public(&format!("{url}/prototype")).0 == 404);
    assert!(a.app.own.prefs.copied.iter().all(|c| c.follows.is_empty()));
}

/// The owner is told of what a client says: over the document, in the bell while it is closed, and at the next launch.
#[test]
fn a_comment_of_a_client_is_announced() {
    let (Ok(at), Ok(password)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_ROOMS")) else { return };
    let shots = std::env::var("KALKA_SHOTS").ok();
    let shot = |h: &mut Window, name: &str| {
        if let Some(to) = &shots {
            h.shot(&format!("{to}/{name}.png"))
        }
    };
    let own = folder("announced");
    let name = new_name("Quill");
    let (mut a, server, id) = shown(&at, &own, &password, &name);
    a.click_text("Share");
    let on = a.tipped("A client opens the prototype of this page in a browser, without an account, and comments on it.").unwrap();
    a.click(on.center().0, on.center().1);
    until(&mut [&mut a], |w| w[0].sees("Last sent: now"));
    a.key(Key::Esc, Mods::NONE);
    let url = server.public(&Net::new(), &id).unwrap().url.unwrap();
    let start = public(&format!("{url}/prototype")).1["start"].clone();
    let write = |who: &str, words: &str| {
        let c = serde_json::json!({"visitor": "a1b2c3d4e5f6a7b8", "name": who, "text": words, "screenId": start, "x": 20, "y": 30});
        assert_eq!(Net::new().send(kalka_net::Ask::post(format!("{url}/comments")).json(&c)).unwrap().status(), 201)
    };

    // Open, whatever is on screen.
    let told = |who: &str, words: &str| format!("{who} commented on “{name}”: {words}");
    write("Chloe", "The total, larger");
    until(&mut [&mut a], |w| w[0].sees(&told("Chloe", "The total, larger")));
    a.wait(0.6);
    shot(&mut a, "told-open");
    a.click_text("Open");
    until(&mut [&mut a], |w| w[0].app.notice.is_none() && w[0].sees("The total, larger"));
    a.wait(0.6);
    shot(&mut a, "told-thread");
    // What they say themselves is not news.
    comment(&mut a, "It is now");
    a.wait(0.5);
    assert_eq!(a.app.notice, None);
    until(&mut [&mut a], |w| room(w[0]).has_arrived() && w[0].app.now().edit.doc.is_saved());

    // The app is closed; it says it when it opens, once, and leads to the thread.
    a.key(Key::Char('w'), Mods::CMD);
    until(&mut [&mut a], |w| w[0].app.tabs.is_empty());
    let secrets = a.app.secrets.clone();
    // What is on its way arrives first.
    let close = |mut h: Window| assert!(kalka_ui::App::closing(&mut h.app, &mut h.host.cx()));
    close(a);
    write("Chloe", "And a warmer red");
    let launch = || {
        let mut k = Kalka::new(Arc::new(|| {}));
        k.secrets = secrets.clone();
        k.remember(own.join("ada"));
        let mut h: Window = Harness::new(k, 1440.0, 900.0);
        assert!(h.open_gpu());
        h
    };
    let mut a = launch();
    until(&mut [&mut a], |w| w[0].sees(&told("Chloe", "And a warmer red")));
    a.wait(0.6);
    shot(&mut a, "told-launch");
    let bell = a.tipped("Notifications").unwrap();
    a.click(bell.center().0, bell.center().1);
    shot(&mut a, "told-bell");
    let line = a.find_all(&told("Chloe", "And a warmer red"))[0];
    a.click(line.center().0, line.center().1);
    until(&mut [&mut a], |w| w[0].app.tabs.len() == 1 && said(w[0]).len() == 3 && w[0].find_all("And a warmer red").len() == 1 && !w[0].app.is_home());
    a.wait(0.5);
    shot(&mut a, "told-went");
    // Its room brought it again.
    assert_eq!(a.app.notice, None);
    a.key(Key::Char('w'), Mods::CMD);
    until(&mut [&mut a], |w| w[0].app.tabs.is_empty());
    close(a);
    let mut a = launch();
    let start = std::time::Instant::now();
    until(&mut [&mut a], |w| {
        assert_eq!(w[0].app.notice, None);
        start.elapsed().as_secs() >= 3
    });
    drop(a);
    std::fs::remove_dir_all(own).unwrap()
}

/// Leaves the link of `KALKA_FLOW` in `KALKA_CLIENT/client.url` for a browser to open, and waits for what is said there.
#[test]
fn a_client_in_a_browser() {
    let (Ok(at), Ok(password), Ok(flow), Ok(to)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_ROOMS"), std::env::var("KALKA_FLOW"), std::env::var("KALKA_CLIENT")) else { return };
    let own = folder("browser");
    let mut a = window(&at, &own, "ada", &password);
    a.app.open(std::path::Path::new(&flow));
    until(&mut [&mut a], |w| w[0].app.tabs.len() == 1);
    let (first, to_next) = (layer(&a, "Sign in"), layer(&a, "Invoices"));
    let d = &mut a.app.now_mut().edit.doc;
    let button = d.walk(first).find(|i| d.node(*i).tag() == "button").unwrap();
    let next = d.attr(to_next, kalka_doc::name::KALKA_ID).to_string();
    d.begin("Link");
    kalka_proto::model::write(d, button, &[kalka_proto::Reaction::to(&next)]);
    d.commit();
    a.click_text("Share");
    let team = a.app.own.prefs.account.server.clone();
    a.click_text(&format!("Save on {team}"));
    until(&mut [&mut a], |w| w[0].app.now().room.as_ref().is_some_and(|r| r.is_live() && r.has_arrived()));
    let on = a.tipped("A client opens the prototype of this page in a browser, without an account, and comments on it.").unwrap();
    a.click(on.center().0, on.center().1);
    until(&mut [&mut a], |w| w[0].sees("Last sent: now"));
    a.key(Key::Esc, Mods::NONE);
    let server: Server = a.app.server().unwrap().open().unwrap();
    let id = room(&a).id.clone();
    std::fs::write(format!("{to}/client.url"), server.public(&Net::new(), &id).unwrap().url.unwrap()).unwrap();
    a.app.own.prefs.set(|p| p.language = "fr".into());
    a.scale = 2.0;
    until(&mut [&mut a], |w| w[0].app.notice.as_ref().is_some_and(|n| n.contains(" a commenté ")));
    a.wait(0.6);
    a.shot(&format!("{to}/told.png"));
    a.key(Key::Char('c'), Mods::NONE);
    a.shot(&format!("{to}/designer.png"));
    println!("{:?}", said(&a))
}
