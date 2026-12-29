// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An agent of this computer at work in the window.
use kalka_agent::Address;
use kalka_app::{Kalka, Tab};
use kalka_prefs::WithAi;
use kalka_ui::{App, Harness, Key, Mods};
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, channel};
use std::time::Instant;

fn open(name: &str) -> Option<(Harness<Kalka>, PathBuf)> {
    let home = std::env::temp_dir().join(format!("kalka-app-agents-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(kalka_files::blank(), None));
    k.serve_agents(&home).unwrap();
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some((h, home))
}
/// Calls a tool as a program would, and waits for the answer.
fn ask(at: &Address, session: &str, name: &str, args: Value) -> Value {
    let session = if session.is_empty() { String::new() } else { format!("Mcp-Session-Id: {session}\r\n") };
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": name, "arguments": args } }).to_string();
    let mut c = TcpStream::connect(("127.0.0.1", at.port)).unwrap();
    write!(c, "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\n{session}Connection: close\r\nContent-Length: {}\r\n\r\n{body}", at.port, at.key, body.len()).unwrap();
    let mut s = String::new();
    c.read_to_string(&mut s).unwrap();
    let (head, body) = s.split_once("\r\n\r\n").unwrap();
    let mut v: Value = serde_json::from_str(body).unwrap();
    v["session"] = head.lines().find_map(|l| l.strip_prefix("Mcp-Session-Id: ")).unwrap().into();
    v
}
/// The same; the answer comes while the window lives.
fn call(h: &Harness<Kalka>, session: &str, name: &str, args: Value) -> Receiver<Value> {
    let (at, session, name) = (h.app.agents_address().unwrap().clone(), session.to_string(), name.to_string());
    let (tell, told) = channel();
    std::thread::spawn(move || {
        let _ = tell.send(ask(&at, &session, &name, args));
    });
    told
}
fn wait(h: &mut Harness<Kalka>, r: Receiver<Value>) -> Value {
    let mut got = None;
    h.until(|_| {
        got = got.take().or_else(|| r.try_recv().ok());
        got.is_some()
    });
    got.unwrap()
}
fn text(v: &Value) -> String {
    v["result"]["content"][0]["text"].as_str().unwrap_or_default().into()
}

/// Without AI, the agents of other apps find nobody; they come back without a new launch.
#[test]
fn agents_stay_out_when_the_person_wants_no_ai() {
    let Some((mut h, home)) = open("out") else { return };
    let at = h.app.agents_address().unwrap().clone();
    let told = call(&h, "", "look", json!({}));
    wait(&mut h, told);
    h.app.own.prefs.set(|p| p.with_ai = WithAi::Without);
    h.until(|k| k.agents_address().is_none());
    // Its thread stops a moment later.
    let shut = (0..100).any(|_| {
        std::thread::sleep(std::time::Duration::from_millis(20));
        TcpStream::connect(("127.0.0.1", at.port)).is_err()
    });
    let notes = std::fs::read_dir(home.join("agents")).unwrap().flatten().filter(|f| f.path().extension().is_some_and(|e| e == "port")).count();
    assert!(shut && notes == 0);
    h.app.own.prefs.set(|p| p.with_ai = WithAi::Balanced);
    h.until(|k| k.agents_address().is_some());
    let told = call(&h, "", "look", json!({}));
    assert!(wait(&mut h, told)["result"].is_object());
    // Opened that way, nobody is let in at all.
    let mut k = Kalka::new(Arc::new(|| {}));
    k.own.prefs.set(|p| p.with_ai = WithAi::Without);
    k.serve_agents(&home).unwrap();
    assert!(k.agents_address().is_none());
    let _ = std::fs::remove_dir_all(home);
}

#[test]
fn an_agent_draws_in_its_document_whatever_tab_is_shown() {
    let Some((mut h, home)) = open("draws") else { return };
    let r = call(&h, "", "write_html", json!({ "html": "<style>.big{font-size:64px;color:#1f5eff}</style><div data-kalka-name=\"Home\" style=\"width:800px;height:600px\"><h1 class=\"big\" data-kalka-name=\"Title\">Drawn by an agent</h1></div>", "done": true }));
    let r = wait(&mut h, r);
    assert_ne!(r["result"]["isError"], true, "{r}");
    assert_eq!(r["result"]["content"][1]["type"], "image");
    let session = r["session"].as_str().unwrap().to_string();
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.wait(0.3);
    assert!(h.sees("Home"), "the layers' list has it");
    // Shown whole, and in the class's colour, though nothing is saved.
    let (w, _, px) = h.pixels().unwrap();
    let blue = px.chunks_exact(4).filter(|p| p[0] < 90 && p[1] < 130 && p[2] > 220).count();
    assert!(blue > 300, "{blue} blue pixels");
    if let Ok(to) = std::env::var("KALKA_SEE") {
        image::RgbaImage::from_raw(w, px.len() as u32 / 4 / w, px).unwrap().save(to).unwrap()
    }

    // The person goes to another document: the agent stays in its own.
    h.app.add(Tab::new(kalka_files::blank(), None));
    h.frame();
    let r = call(&h, &session, "write_html", json!({ "html": "<div data-kalka-name=\"Second\"></div>" }));
    wait(&mut h, r);
    let boards = |t: &Tab| t.edit.doc.layers(t.edit.body()).count();
    assert_eq!((boards(&h.app.tabs[0]), boards(&h.app.tabs[1])), (2, 0));
    assert_eq!((h.app.tabs[0].hands.len(), h.app.tabs[1].hands.len()), (1, 0), "a version in Git names it");

    // Its document is closed: it is told, and not let loose in the other.
    h.app.tabs.remove(0);
    h.app.tab = 0;
    let r = call(&h, &session, "write_html", json!({ "html": "<div></div>" }));
    let r = wait(&mut h, r);
    assert!(r["result"]["isError"] == true && text(&r).contains("closed"), "{r}");
    assert_eq!(boards(&h.app.tabs[0]), 0);
    drop(h);
    std::fs::remove_dir_all(home).unwrap();
}

#[test]
fn an_agent_waits_while_the_person_moves_a_layer() {
    let Some((mut h, home)) = open("waits") else { return };
    let r = call(&h, "", "write_html", json!({ "html": "<div data-kalka-name=\"A\" style=\"width:400px;height:300px\"></div>" }));
    wait(&mut h, r);
    h.app.now_mut().edit.doc.begin("Move");
    let r = call(&h, "", "write_html", json!({ "html": "<div></div>" }));
    let start = Instant::now();
    h.until(|_| start.elapsed().as_millis() > 200);
    assert!(r.try_recv().is_err() && h.app.now().edit.doc.is_editing());
    h.app.now_mut().edit.doc.commit();
    assert_ne!(wait(&mut h, r)["result"]["isError"], true);
    // The person takes back what the agent did like anything else.
    let boards = |h: &Harness<Kalka>| h.app.now().edit.doc.layers(h.app.now().edit.body()).count();
    assert_eq!(boards(&h), 2);
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(boards(&h), 1);
    drop(h);
    std::fs::remove_dir_all(home).unwrap();
}

/// Between two frames of the screen, an agent alone with its document gets several answers; one per frame when the person
/// is there, who would feel the window stop.
#[test]
fn an_agent_that_works_alone_does_not_wait_for_the_screen() {
    let Some((mut h, home)) = open("alone") else { return };
    let r = call(&h, "", "get_page_tree", json!({}));
    let session = wait(&mut h, r)["session"].as_str().unwrap().to_string();
    let boards = |h: &Harness<Kalka>| h.app.now().edit.doc.layers(h.app.now().edit.body()).count();
    // The most artboards that came between two frames.
    let mut most = |touched: bool| {
        let (at, session, from) = (h.app.agents_address().unwrap().clone(), session.clone(), boards(&h));
        let agent = std::thread::spawn(move || {
            for _ in 0..20 {
                ask(&at, &session, "write_html", json!({ "html": "<div></div>" }));
            }
        });
        let (mut most, start) = (0, Instant::now());
        while boards(&h) < from + 20 {
            assert!(start.elapsed().as_secs() < 20, "it never came");
            if touched {
                h.move_to(700.0, 400.0)
            }
            let before = boards(&h);
            h.app.woken(&mut h.host.cx());
            most = most.max(boards(&h) - before)
        }
        agent.join().unwrap();
        most
    };
    assert!(most(false) > 1);
    // Some come with the frame of the hand itself.
    assert!(most(true) <= 1);
    drop(h);
    std::fs::remove_dir_all(home).unwrap();
}

/// `KALKA_FRAMES=frames.json cargo test --release -p kalka-app --test agents -- --ignored --nocapture`:
/// a list of `write_html` arguments, one call after the other.
#[test]
#[ignore = "a measure"]
fn many_frames() {
    let Ok(f) = std::env::var("KALKA_FRAMES") else { return };
    let all: Vec<Value> = serde_json::from_str(&std::fs::read_to_string(f).unwrap()).unwrap();
    for _ in 0..3 {
        let (mut h, home) = open("many").unwrap();
        h.wait(0.2);
        let r = call(&h, "", "get_page_tree", json!({}));
        let session = wait(&mut h, r)["session"].as_str().unwrap().to_string();
        let start = Instant::now();
        for f in &all {
            let r = call(&h, &session, "write_html", f.clone());
            assert_ne!(wait(&mut h, r)["result"]["isError"], true)
        }
        let answered = start.elapsed();
        println!("{} answered in {answered:?}", all.len());
        h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy() && !c.is_waiting()));
        println!("{} frames: answered in {answered:?}, drawn in {:?}", all.len(), start.elapsed());
        drop(h);
        std::fs::remove_dir_all(home).unwrap();
    }
}

#[test]
fn agents_are_seen_where_they_work() {
    let Some((mut h, home)) = open("seen") else { return };
    let card = |n: &str, c: &str| format!("<div data-kalka-name=\"{n}\" style=\"height: 120px; background: {c}\"></div>");
    let r = call(&h, "", "write_html", json!({ "html": format!("<div data-kalka-name=\"Page\" style=\"width: 800px; height: 700px; background: #fff\">{}</div>", card("Head", "#dde6ff")) }));
    let r = wait(&mut h, r);
    let me = r["session"].as_str().unwrap().to_string();
    for (name, args) in [("plan_sections", json!({ "sections": [{ "name": "Prices", "height": 260 }, { "name": "Questions", "height": 180 }] })), ("set_status", json!({ "text": "Writing the prices" }))] {
        let r = call(&h, &me, "run_tool", json!({ "name": name, "arguments": args }));
        let r = wait(&mut h, r);
        assert_ne!(r["result"]["isError"], true, "{r}")
    }
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    // The pointer comes to rest at the end of what is written.
    h.wait(1.0);
    let first = h.app.agent_pointers();
    assert_eq!(first.len(), 1);
    assert!((first[0].1 - 120.0).abs() < 1.0, "{first:?}");
    if let Ok(to) = std::env::var("KALKA_SEE") {
        h.shot(&to)
    }
    let r = call(&h, &me, "write_html", json!({ "html": card("Prices", "#ffe9d6"), "parent_id": "Page" }));
    wait(&mut h, r);
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.wait(1.5);
    let then = h.app.agent_pointers();
    assert!((then[0].1 - 240.0).abs() < 1.0, "{then:?}");
    // Nothing is left of one that is done.
    let r = call(&h, &me, "run_tool", json!({ "name": "finish_working_on_nodes" }));
    wait(&mut h, r);
    h.wait(0.1);
    assert!(h.app.agent_pointers().is_empty());
    drop(h);
    std::fs::remove_dir_all(home).unwrap()
}

/// What people write on a design and which frames are ready, for the agent of another app.
#[test]
fn an_agent_reads_the_comments_and_answers_them() {
    use kalka_notes::{Anchor, Author, Message, Stand, Status, Thread, develop::Note};
    let Some((mut h, home)) = open("comments") else { return };
    let mut session = String::new();
    let mut tool = |h: &mut Harness<Kalka>, name: &str, args: Value| {
        let r = call(h, &session, "run_tool", json!({ "name": name, "arguments": args }));
        let r = wait(h, r);
        session = r["session"].as_str().unwrap().into();
        (r["result"]["isError"] == true, text(&r))
    };
    tool(&mut h, "write_html", json!({ "html": "<div data-kalka-name=\"Home\" style=\"width:800px;height:600px\"><h1 data-kalka-name=\"Title\" style=\"font-size:64px\">Hello</h1></div>" }));
    assert_eq!(tool(&mut h, "get_comments", json!({})), (false, "Nobody wrote anything on this design.".into()));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));

    let d = &mut h.app.now_mut().edit.doc;
    let layer = |d: &kalka_doc::Doc, name: &str| d.walk(d.pages()[0].body).find(|i| d.layer_name(*i) == name).unwrap();
    let title = layer(d, "Title");
    let at = Anchor { page: d.pages()[0].id.clone(), layer: d.lasting_id(title), x: 0.0, y: 0.0 };
    let ada = |words: &str| Message::new(format!("m-{words}"), Author { name: "Ada".into(), ..Default::default() }, words, 1);
    let mut asks = Thread::new("asks".into(), at.clone(), ada("@agent bigger"));
    asks.agent = Some(("agent".into(), Stand::Waiting));
    kalka_notes::add(d, asks);
    kalka_notes::add(d, Thread::new("talk".into(), at.clone(), ada("I like it")));
    let mut note = Note::default();
    (note.category, note.pins) = ("content".into(), vec!["fontSize".into()]);
    kalka_notes::develop::add(d, "note".into(), at, ada("Never cut"), Some(note), None);

    let (_, said) = tool(&mut h, "get_comments", json!({}));
    assert!(said.contains("asks on \"Title\"") && said.contains("IT WAITS FOR YOU\nAda: @agent bigger") && said.contains("a note for developers (Content); font-size: 64px\nAda: Never cut"), "{said}");
    let thread = |h: &Harness<Kalka>, id: &str| kalka_notes::threads(&h.app.now().edit.doc).into_iter().find(|t| t.id == id).unwrap();
    assert_eq!(thread(&h, "asks").agent.unwrap().1, Stand::Working);
    assert!(!tool(&mut h, "get_comments", json!({})).1.contains("WAITS"), "it is taken");

    // Its answer is on the pin, and its design can still be taken back.
    assert!(!tool(&mut h, "reply_to_comment", json!({ "thread_id": "asks", "text": "It is 80 px now." })).0);
    let t = thread(&h, "asks");
    assert!(t.agent.unwrap().1 == Stand::Answered && t.messages[1].by.agent && t.messages[1].text == "It is 80 px now.");
    assert!(!tool(&mut h, "resolve_comment", json!({ "thread_id": "asks" })).0 && thread(&h, "asks").resolved);
    assert!(tool(&mut h, "reply_to_comment", json!({ "thread_id": "none", "text": "?" })).0);
    let (_, said) = tool(&mut h, "add_comment", json!({ "id": "Title", "text": "The brand's blue is #2f5bea." }));
    let id = said.trim_start_matches("Pinned: ").trim_end_matches('.');
    assert!(thread(&h, id).at.layer == thread(&h, "asks").at.layer && thread(&h, id).at.x > 100.0);

    // Where a frame stands is a step it can take back.
    assert!(tool(&mut h, "set_frame_review", json!({ "id": "Title", "status": "ready" })).0, "only a frame has one");
    assert!(!tool(&mut h, "set_frame_review", json!({ "id": "Home", "status": "ready" })).0);
    let stands = |h: &Harness<Kalka>| kalka_notes::reviews(&h.app.now().edit.doc).first().map(|r| r.status);
    assert_eq!(stands(&h), Some(Status::Ready));
    assert!(tool(&mut h, "get_frame_reviews", json!({})).1.contains("\"Home\": ready to build"));
    assert!(!tool(&mut h, "undo", json!({})).0 && stands(&h).is_none());
    // What it says on the design is not between it and its last change.
    let boards = |h: &Harness<Kalka>| h.app.now().edit.doc.layers(h.app.now().edit.body()).count();
    tool(&mut h, "write_html", json!({ "html": "<div data-kalka-name=\"Second\"></div>" }));
    tool(&mut h, "reply_to_comment", json!({ "thread_id": "talk", "text": "There is a second one." }));
    assert!(boards(&h) == 2 && !tool(&mut h, "undo", json!({})).0 && boards(&h) == 1);
    drop(h);
    std::fs::remove_dir_all(home).unwrap();
}

#[test]
fn an_agent_goes_from_one_document_to_another() {
    let Some((mut h, home)) = open("documents") else { return };
    // Kept from before: one that is on the disk, and one that was never opened in the app.
    let write = |name: &str| {
        let mut d = kalka_files::blank();
        kalka_files::add_artboard(&mut d, 0, name, (0.0, 0.0, 390.0, 800.0));
        let to = home.join(format!("{name}.kalka"));
        kalka_files::Folder::default().save_as(&kalka_files::Copier::default().copy(&d), &Default::default(), &to).unwrap();
        to
    };
    let (shop, secret) = (write("Shop"), write("Secret"));
    h.app.own.prefs.opened(&shop.to_string_lossy(), 1);
    let mut me = String::new();
    let mut tool = |h: &mut Harness<Kalka>, name: &str, args: Value| {
        let r = call(h, &me, name, args);
        let v = wait(h, r);
        me = v["session"].as_str().unwrap().into();
        (v["result"]["isError"] == true, text(&v))
    };
    // Without any document it can begin alone.
    h.app.tabs.clear();
    h.app.tab = 0;
    let (failed, said) = tool(&mut h, "get_page_tree", json!({}));
    assert!(failed && said.contains("new_document"), "{said}");
    let (failed, said) = tool(&mut h, "run_tool", json!({ "name": "new_document", "arguments": { "name": "Bakery" } }));
    assert!(!failed && h.app.tabs.len() == 1 && h.app.now().name() == "Bakery", "{said}");
    assert!(!tool(&mut h, "write_html", json!({ "html": "<div data-kalka-name=\"Oven\" style=\"width:300px;height:200px\"></div>" })).0);
    // Where it goes on the disk is the person's to say.
    let (failed, said) = tool(&mut h, "save_file", json!({}));
    assert!(failed && said.contains("ask them to save it once"), "{said}");

    let (failed, said) = tool(&mut h, "open_file", json!({}));
    assert!(!failed && said.contains("- Bakery") && said.contains("- Shop (") && !said.contains("Secret"), "{said}");
    // What the person never opened is out of its reach, by its path too.
    for name in ["Secret", secret.to_str().unwrap(), "../Secret.kalka", "/etc/passwd"] {
        let (failed, said) = tool(&mut h, "open_file", json!({ "name": name }));
        assert!(failed && said.contains("never opened"), "{said}")
    }
    let (failed, said) = tool(&mut h, "open_file", json!({ "name": "shop" }));
    assert!(!failed && said.contains("\"Shop\" is open"), "{said}");
    assert_eq!((h.app.tabs.len(), h.app.now().name().as_str()), (2, "Shop"));
    assert!(tool(&mut h, "get_page_tree", json!({})).1.contains("Shop"));
    assert!(!tool(&mut h, "write_html", json!({ "html": "<div data-kalka-name=\"Till\" style=\"width:300px;height:200px\"></div>" })).0);
    assert!(!h.app.now().edit.doc.is_saved());
    let (failed, said) = tool(&mut h, "save_file", json!({}));
    assert!(!failed && said.contains("is saved"), "{said}");
    assert!(h.app.now().edit.doc.is_saved());
    let (d, ..) = kalka_files::from_bytes("Shop", &std::fs::read(&shop).unwrap()).unwrap();
    assert!((0..d.pages().len()).any(|p| d.walk(d.pages()[p].body).any(|i| d.is_layer(i) && d.layer_name(i) == "Till")));
    // Back to the first, which has what was drawn there and nothing of the other.
    assert!(!tool(&mut h, "open_file", json!({ "name": "Bakery" })).0);
    let said = tool(&mut h, "get_page_tree", json!({})).1;
    assert!(said.contains("Oven") && !said.contains("Till"), "{said}");
    let _ = std::fs::remove_dir_all(home);
}

/// Fonts and a page, as sites of the web give them.
fn web() -> String {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", l.local_addr().unwrap());
    let at = base.clone();
    std::thread::spawn(move || {
        for mut s in l.incoming().flatten() {
            let mut got = vec![];
            let mut part = [0; 2048];
            while !got.windows(4).any(|w| w == b"\r\n\r\n") {
                match s.read(&mut part) {
                    Ok(n) if n > 0 => got.extend(&part[..n]),
                    _ => break,
                }
            }
            let said = String::from_utf8_lossy(&got).into_owned();
            let path = said.split(' ').nth(1).unwrap_or("").to_string();
            let font = json!({"id": "lobster", "family": "Lobster", "subsets": ["latin"], "weights": [400], "styles": ["normal"], "defSubset": "latin", "variable": false, "license": "OFL-1.1", "type": "google", "unicodeRange": {"latin": "U+0000-00FF"}, "variants": {"400": {"normal": {"latin": {"url": {"ttf": format!("{at}/files/lobster@latest/latin-400-normal.ttf")}}}}}});
            let body: Vec<u8> = match path.as_str() {
                "/v1/fonts" => json!([font]).to_string().into(),
                "/v1/fonts/lobster" => font.to_string().into(),
                "/page" => b"<!doctype html><title>Bakery</title><style>body{margin:0;background:#fff4e0}.hero{padding:40px;color:#803010}</style><div class=hero><h1>Fresh bread</h1><img src=/dot.png width=40 height=40></div>".to_vec(),
                "/dot.png" => {
                    let mut out = vec![];
                    image::RgbImage::from_pixel(8, 8, image::Rgb([200, 30, 30])).write_to(&mut std::io::Cursor::new(&mut out), image::ImageFormat::Png).unwrap();
                    out
                }
                p if p.starts_with("/files/") => std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../gfx/fonts/geist-latin.ttf")).unwrap(),
                _ => b"The licence.".to_vec(),
            };
            let kind = if path == "/page" { "text/html" } else if path.ends_with("png") { "image/png" } else { "application/octet-stream" };
            let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
            let _ = s.write_all(&body);
        }
    });
    base
}

#[test]
fn an_agent_has_the_hands_of_the_window() {
    use kalka_parts::library::{self, Release, Shelf};
    let Some((mut h, home)) = open("craft") else { return };
    let base = web();
    h.app.fonts_at(&base);
    h.app.remember(home.join("own"));
    let mut me = String::new();
    let mut tool = |h: &mut Harness<Kalka>, name: &str, args: Value| {
        let r = call(h, &me, "run_tool", json!({ "name": name, "arguments": args }));
        let v = wait(h, r);
        me = v["session"].as_str().unwrap().into();
        (v["result"]["isError"] == true, text(&v))
    };
    let mut good = |h: &mut Harness<Kalka>, name: &str, args: Value| {
        let (failed, said) = tool(h, name, args);
        assert!(!failed, "{name}: {said}");
        said
    };
    let boards = |h: &Harness<Kalka>| h.app.now().edit.doc.layers(h.app.now().edit.body()).count();
    let square = |n: &str, x: i32, y: i32| format!("<div data-kalka-name=\"{n}\" style=\"position:absolute;left:{x}px;top:{y}px;width:100px;height:100px;background:#1f5eff\"></div>");
    let html = format!("<div data-kalka-name=\"Home\" style=\"position:relative;width:1440px;height:900px;background:#fff\"><h1 data-kalka-name=\"Title\" style=\"color:#111\">Bread</h1>{}{}{}</div>", square("A", 100, 200), square("B", 150, 340), square("C", 420, 600));
    good(&mut h, "write_html", json!({ "html": html }));

    // Layers go where the menus put them, and what the person picked stays so.
    good(&mut h, "arrange_layers", json!({ "ids": ["A", "B", "C"], "how": "align-left" }));
    let left = |h: &Harness<Kalka>, n: &str| {
        let t = h.app.now();
        t.edit.doc.style(kalka_agent::find_by_name(t, n).unwrap(), "left").to_string()
    };
    assert_eq!((left(&h, "A"), left(&h, "B"), left(&h, "C")), ("100px".into(), "100px".into(), "100px".into()));
    let said = good(&mut h, "arrange_layers", json!({ "ids": ["A", "B"], "how": "group" }));
    assert!(said.contains("Done"), "{said}");
    good(&mut h, "undo", json!({}));
    good(&mut h, "undo", json!({}));
    assert_eq!(left(&h, "B"), "150px");
    let said = good(&mut h, "arrange_layers", json!({ "ids": ["A", "B"], "how": "unite" }));
    assert!(said.contains("Union") && h.app.now().edit.picked().is_empty(), "{said}");
    let (failed, said) = tool(&mut h, "arrange_layers", json!({ "ids": ["Title"], "how": "align-left" }));
    assert!(failed && said.contains("layout"), "{said}");
    let mut good = |h: &mut Harness<Kalka>, name: &str, args: Value| {
        let (failed, said) = tool(h, name, args);
        assert!(!failed, "{name}: {said}");
        said
    };

    // Code, and files beside the document, never over another.
    for (to, has) in [("react", "className"), ("tailwind", "class="), ("html", "<h1"), ("css", "color:"), ("svg", "<svg")] {
        let said = good(&mut h, "get_code", json!({ "id": "Home", "as": to }));
        assert!(said.contains(has) && (to == "css" || to == "svg" || said.contains("Bread")), "{to}: {said}")
    }
    h.app.now_mut().path = Some(home.join("Shop.kalka"));
    for (n, format) in ["png", "png", "pdf", "html", "fig"].into_iter().enumerate() {
        let said = good(&mut h, "export_layers", json!({ "ids": ["Home"], "format": format }));
        let file = PathBuf::from(said.lines().last().unwrap().trim_start_matches("- "));
        assert!(file.is_file() && file.parent().unwrap().parent() == Some(&home), "{said}");
        assert_eq!(file.file_name().unwrap().to_string_lossy(), ["Home@2x.png", "Home@2x 2.png", "Home.pdf", "Home.html", "Home.fig"][n]);
        if n == 0 {
            assert_eq!(image::image_dimensions(&file).unwrap().0, 2880)
        }
    }

    // A free font, which it can take back.
    assert!(good(&mut h, "find_fonts", json!({ "query": "lob" })).contains("- Lobster (400)"));
    let fonts = |h: &Harness<Kalka>| h.app.now().edit.doc.sheets().iter().any(|s| s.css.contains("font-family: \"Lobster\"") || s.css.contains("font-family:\"Lobster\""));
    good(&mut h, "add_font", json!({ "name": "lobster" }));
    assert!(fonts(&h));
    good(&mut h, "undo", json!({}));
    assert!(!fonts(&h));

    let c = kalka_agent::find_by_name(h.app.now(), "C").unwrap();
    let c = kalka_agent::id_of(&h.app.now().edit.doc, c);

    // The same screen for a tablet and a phone.
    let said = good(&mut h, "add_screen_sizes", json!({ "ids": ["Home"] }));
    assert_eq!(boards(&h), 3, "{said}");

    // A component of a library.
    let said = good(&mut h, "find_library_components", json!({}));
    assert!(said.contains("no library"), "{said}");
    let mut kit = kalka_files::blank();
    let page = kit.pages()[0].body;
    kit.read_nodes("<div data-kalka-id=\"9:1\" data-kalka-type=\"component\" data-kalka-name=\"Buy button\" style=\"width:120px;height:40px;background:#0a0\">Buy</div>", page);
    let made = library::publish(&mut kit, Release { library: "kit-9", name: "Kit", about: "", at: 1 }, &["buy-button"], None, &|_| None).unwrap();
    Shelf::new(home.join("own/libraries")).put(&made).unwrap();
    h.app.remember(home.join("own"));
    let said = good(&mut h, "find_library_components", json!({ "query": "buy" }));
    assert!(said.contains("- Buy button (library Kit)"), "{said}");
    let said = good(&mut h, "add_library_component", json!({ "name": "buy button" }));
    let id = said.split(": ").nth(1).unwrap().split(". ").next().unwrap().to_string();
    good(&mut h, "use_component", json!({ "instances": [{ "id": id, "parent_id": c }] }));
    let d = &h.app.now().edit.doc;
    assert!(d.outer_html(kalka_agent::find_by_name(h.app.now(), &c).unwrap()).contains("Buy"));

    // A page of the web beside the frames, with its pictures.
    let said = good(&mut h, "import_website", json!({ "address": format!("{base}/page") }));
    assert_eq!(boards(&h), 4, "{said}");
    let t = h.app.now();
    let d = &t.edit.doc;
    let last = d.layers(t.edit.body()).last().unwrap();
    let html = d.outer_html(last);
    assert!(html.contains("Fresh bread") && html.contains("assets/images/") && d.place(last).0 > 1440.0, "{html}");
    let file = html.split("assets/images/").nth(1).unwrap().split(['"', ')', '\'']).next().unwrap();
    assert!(t.files.has(&format!("assets/images/{file}")), "{file}");
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        good(&mut h, "viewport_zoom_to_fit", json!({}));
        h.wait(0.5);
        h.shot(&format!("{to}/craft.png"))
    }
    good(&mut h, "undo", json!({}));
    assert_eq!(boards(&h), 3);
    h.app.own.prefs.set(|p| p.web = kalka_prefs::Web::Off);
    let (failed, said) = tool(&mut h, "import_website", json!({ "address": format!("{base}/page") }));
    assert!(failed && said.contains("web"), "{said}");
    drop(h);
    let _ = std::fs::remove_dir_all(home);
}
