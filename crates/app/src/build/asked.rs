// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Agents of other apps on a site that is nowhere, asking as they do: through the door of the window.
use super::screens::{Bakery, calm, on, opened, shot, until, window};
use super::{Msg, agents::Stand};
use crate::{Kalka, Tab, t};
use kalka_agent::Address;
use kalka_sites::model::Size;
use kalka_ui::Harness;
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::sync::mpsc::{Receiver, channel};

pub(super) struct Agent {
    at: Address,
    session: String,
    home: std::path::PathBuf,
}
impl Drop for Agent {
    fn drop(&mut self) {
        let _ = kalka_here::fs::remove_dir_all(&self.home);
    }
}
impl Agent {
    pub fn new(h: &mut Harness<Kalka>, name: &str) -> Agent {
        let home = std::env::temp_dir().join(format!("kalka-site-agents-{name}-{}", kalka_here::run_number()));
        kalka_here::fs::create_dir_all(&home).unwrap();
        h.app.serve_agents(&home).unwrap();
        Agent { at: h.app.agents_address().unwrap().clone(), session: String::new(), home }
    }
    /// Calls and does not wait.
    pub fn starts(&self, name: &str, args: Value) -> Receiver<Value> {
        let (at, session, name) = (self.at.clone(), self.session.clone(), name.to_string());
        let (tell, told) = channel();
        kalka_here::thread::spawn(move || tell.send(post(&at, &session, "tools/call", json!({ "name": name, "arguments": args }))));
        told
    }
    pub fn ends(&mut self, h: &mut Harness<Kalka>, r: Receiver<Value>) -> (String, bool) {
        let mut got = None;
        for _ in 0..3000 {
            let mut turns = 0;
            h.until(|_| {
                turns += 1;
                got = got.take().or_else(|| r.try_recv().ok());
                turns > 3 || got.is_some()
            });
            h.frame();
            if got.is_some() {
                break;
            }
        }
        let v = got.expect("an answer");
        self.session = v["session"].as_str().unwrap().into();
        (v["result"]["content"][0]["text"].as_str().unwrap_or_default().into(), v["result"]["isError"] == true)
    }
    /// What it says, done or refused.
    pub fn asks(&mut self, h: &mut Harness<Kalka>, name: &str, args: Value) -> (String, bool) {
        let r = self.starts(name, args);
        let said = self.ends(h, r);
        if std::env::var("KALKA_SAY").is_ok() {
            println!("--- {name}{}\n{}", if said.1 { " REFUSED" } else { "" }, said.0)
        }
        said
    }
    pub fn does(&mut self, h: &mut Harness<Kalka>, name: &str, args: Value) -> String {
        let (said, failed) = self.asks(h, name, args);
        assert!(!failed, "{name}: {said}");
        said
    }
    pub fn is_refused(&mut self, h: &mut Harness<Kalka>, name: &str, args: Value) -> String {
        let (said, failed) = self.asks(h, name, args);
        assert!(failed, "{name}: {said}");
        said
    }
}
fn post(at: &Address, session: &str, method: &str, params: Value) -> Value {
    let session = if session.is_empty() { String::new() } else { format!("Mcp-Session-Id: {session}\r\n") };
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params }).to_string();
    let mut c = TcpStream::connect(("127.0.0.1", at.port)).unwrap();
    write!(c, "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\n{session}Connection: close\r\nContent-Length: {}\r\n\r\n{body}", at.port, at.key, body.len()).unwrap();
    let mut s = String::new();
    c.read_to_string(&mut s).unwrap();
    let (head, body) = s.split_once("\r\n\r\n").unwrap();
    let mut v: Value = serde_json::from_str(body).unwrap();
    v["session"] = head.lines().find_map(|l| l.strip_prefix("Mcp-Session-Id: ")).unwrap_or(&session).into();
    v
}
/// The id agents have for the element that comes from there.
fn id(h: &Harness<Kalka>, from: &str) -> String {
    let d = &h.app.now().edit.doc;
    kalka_agent::id_of(d, super::screens::at(h, from))
}
fn made(h: &Harness<Kalka>) -> Vec<(String, bool)> {
    h.app.site_changes()
}

#[test]
fn an_agent_reads_a_site_and_prepares_its_changes() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    let mut a = Agent::new(&mut h, "reads");
    let said = a.does(&mut h, "get_site", json!({}));
    for w in ["Moulin", "WordPress", "\"The bakery\" [about] /about", "\"Visit\" [visit] /visit draft", "Accent #c2410c", "Prepared, not sent: 0 changes"] {
        assert!(said.contains(w), "{w}: {said}")
    }
    let said = a.does(&mut h, "find_nodes", json!({ "text": "Bread worth" }));
    let title = id(&h, "home@0");
    assert!(said.contains(&title), "{said}");
    let said = a.does(&mut h, "get_html", json!({ "id": title }));
    assert!(said.contains("font-size: 68px") && said.contains("color: #1c1917") && !said.contains("Geist"), "{said}");
    let said = a.does(&mut h, "batch_update", json!({ "operations": [{ "id": title, "text": "Bread worth getting up for", "styles": { "color": "#4d5d3a" } }] }));
    assert!(said.contains("Prepared for the site: 2 changes. Not sent."), "{said}");
    assert_eq!(made(&h).len(), 2);
    let said = a.does(&mut h, "get_site_changes", json!({}));
    assert!(said.contains("1. ") && said.contains("Bread worth getting up for") && said.contains("color: #4d5d3a"), "{said}");
    // The header is everywhere.
    let brand = id(&h, "head@1");
    let said = a.does(&mut h, "batch_update", json!({ "operations": [{ "id": brand, "text": "Le Moulin" }] }));
    assert!(said.contains("every page"), "{said}");
    // One of the three goes, the others stay; the person takes the rest back like anything else.
    let said = a.does(&mut h, "drop_site_changes", json!({ "numbers": [3] }));
    assert!(said.starts_with("1 change taken back") && said.contains("2. ") && !said.contains("3. "), "{said}");
    assert!(a.is_refused(&mut h, "drop_site_changes", json!({ "numbers": [9] })).contains("numbers"));
    a.does(&mut h, "undo", json!({}));
    assert_eq!(made(&h).len(), 3);
    a.does(&mut h, "undo", json!({}));
    a.does(&mut h, "undo", json!({}));
    assert_eq!(made(&h), []);
    assert_eq!(h.app.now().edit.doc.text_of(super::screens::at(&h, "home@0")), "Bread worth waking up for")
}

#[test]
fn what_the_site_does_not_take_is_put_back_at_once() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    let mut a = Agent::new(&mut h, "refused");
    let steps = h.app.now().edit.doc.steps();
    // Moving is locked there.
    let (title, words) = (id(&h, "home@0"), id(&h, "home@1"));
    let parent = { let d = &h.app.now().edit.doc; kalka_agent::id_of(d, d.parent(super::screens::at(&h, "home@0")).unwrap()) };
    let said = a.is_refused(&mut h, "reparent_node", json!({ "id": title, "parent_id": parent, "index": 2 }));
    assert!(said.contains("Nothing was changed") && said.contains("locked"), "{said}");
    assert_eq!((made(&h).len(), h.app.now().edit.doc.steps()), (0, steps));
    assert_eq!(h.app.finished_soon(), Vec::<String>::new(), "nothing to look at again");
    // What nobody knows the place of, along with what is fine: only this stays.
    let foot = "Open from seven to one, closed on Mondays";
    let link = { let d = &h.app.now().edit.doc; let i = d.walk(d.pages()[0].body).find(|i| d.text_of(*i) == foot).unwrap(); kalka_agent::id_of(d, i) };
    let said = a.does(&mut h, "batch_update", json!({ "operations": [{ "id": link, "text": "Us" }, { "id": words, "text": "Baked at four." }] }));
    assert!(said.contains("does not take this") && said.contains("1 change. Not sent"), "{said}");
    assert_eq!(made(&h).len(), 1);
    assert_eq!(h.app.finished_soon().len(), 1);
    assert!(h.app.now().edit.doc.walk(h.app.now().edit.doc.pages()[0].body).any(|i| h.app.now().edit.doc.text_of(i) == foot));
    // A step for the person, and for the agent.
    a.does(&mut h, "undo", json!({}));
    assert_eq!(h.app.finished_soon().len(), 0);
    assert_eq!(made(&h), []);
    for (tool, args, word) in [
        ("create_page", json!({ "name": "News" }), "create_site_page"),
        ("write_html", json!({ "html": "<p>A</p>" }), "parent_id"),
        ("list_pages", json!({}), "get_site"),
        ("set_variable", json!({ "name": "--accent", "value": "red" }), "style_whole_site"),
    ] {
        let said = a.is_refused(&mut h, tool, args);
        assert!(said.contains(word), "{tool}: {said}")
    }
    assert_eq!(made(&h), [])
}

#[test]
fn a_look_changes_on_the_whole_site_when_asked() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    let mut a = Agent::new(&mut h, "whole");
    let said = a.does(&mut h, "style_whole_site", json!({ "colors": { "accent": "#1d4ed8" } }));
    assert!(said.contains("1 change. Not sent"), "{said}");
    assert_eq!(made(&h), [("Accent".to_string(), true)]);
    assert!(a.does(&mut h, "get_site", json!({})).contains("Accent #1d4ed8"));
    let button = { let d = &h.app.now().edit.doc; kalka_agent::id_of(d, d.layers(super::screens::at(&h, "home@2")).next().unwrap()) };
    let said = a.does(&mut h, "style_whole_site", json!({ "id": button, "styles": { "background-color": "#1c1917" } }));
    assert!(said.contains("4 of this kind"), "{said}");
    let d = &h.app.now().edit.doc;
    let like = d.layers(super::screens::at(&h, "home@4")).next().unwrap();
    assert_eq!(d.style(like, "background-color"), "#1c1917");
    assert_eq!(made(&h).len(), 2, "{:?}", made(&h));
    a.does(&mut h, "undo", json!({}));
    assert_eq!(made(&h).len(), 1);
    assert!(a.is_refused(&mut h, "style_whole_site", json!({ "colors": { "Red": "#f00" } })).contains("Accent, Ink"));
    let title = id(&h, "home@0");
    assert!(a.is_refused(&mut h, "style_whole_site", json!({ "id": title, "styles": { "color": "red" } })).contains("alone"))
}

#[test]
fn an_agent_goes_to_a_page_and_to_a_size() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    opened(&mut h, Bakery::new());
    let mut a = Agent::new(&mut h, "goes");
    let title = id(&h, "home@0");
    a.does(&mut h, "batch_update", json!({ "operations": [{ "id": title, "text": "Mine" }] }));
    let said = a.does(&mut h, "open_site_page", json!({ "page": "the bakery" }));
    assert!(said.contains("\"The bakery\" is open, at desktop size"), "{said}");
    assert!(a.does(&mut h, "get_site_changes", json!({})).contains("On \"Home\": 1 change"));
    let said = a.does(&mut h, "open_site_page", json!({ "page": "https://moulin.example/", "size": "phone" }));
    assert!(said.contains("at phone size") && said.contains("1 change prepared"), "{said}");
    assert_eq!(h.app.site().unwrap().size, Size::Phone);
    let title = id(&h, "home@0");
    let said = a.does(&mut h, "batch_update", json!({ "operations": [{ "id": title, "styles": { "font-size": "36px" } }] }));
    assert!(said.contains("on a phone only"), "{said}");
    a.does(&mut h, "open_site_page", json!({ "size": "desktop" }));
    assert_eq!(h.app.now().edit.doc.style(super::screens::at(&h, "home@0"), "font-size"), "");
    assert!(a.is_refused(&mut h, "open_site_page", json!({ "page": "Contact" })).contains("no page"));
    // The person goes elsewhere: ids of before are not taken for those of now.
    h.send(on(Msg::Page(Some("about".into()))));
    until(&mut h, "the other page", |k| k.site().is_some_and(|o| o.item.as_deref() == Some("about") && o.leaf.was.is_some()));
    calm(&mut h);
    let said = a.is_refused(&mut h, "batch_update", json!({ "operations": [{ "id": title, "text": "Lost" }] }));
    assert!(said.contains("Another page") && said.contains("The bakery"), "{said}");
    assert!(a.does(&mut h, "get_page_tree", json!({})).contains("home@0") || made(&h).is_empty())
}

#[test]
fn only_the_person_makes_a_page_and_sends() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    let mut b = Bakery::new();
    b.makers = vec![("page".into(), "Page".into())];
    opened(&mut h, b);
    let mut a = Agent::new(&mut h, "asks");
    let is = |k: &Kalka| k.site().and_then(|o| o.wish.as_ref()).map(|w| w.is.clone());
    // No.
    let r = a.starts("create_site_page", json!({ "name": "Christmas" }));
    until(&mut h, "the question", |k| is(k) == Some(Stand::Asked));
    calm(&mut h);
    shot(&mut h, "70-an-agent-asks");
    assert!(h.sees(t("No thanks")));
    h.send(on(Msg::Wish(false)));
    let (said, failed) = a.ends(&mut h, r);
    assert!(failed && said.contains("does not want"), "{said}");
    assert!(h.app.site().unwrap().wish.is_none());
    // Yes.
    let r = a.starts("create_site_page", json!({ "name": "Christmas" }));
    until(&mut h, "the question", |k| is(k) == Some(Stand::Asked));
    h.send(on(Msg::Wish(true)));
    let (said, failed) = a.ends(&mut h, r);
    assert!(!failed && said.contains("\"Christmas\" is open"), "{said}");
    calm(&mut h);
    let main = id(&h, "new-0@");
    assert!(said.contains("said yes") && said.contains(&format!("Write in {main}")), "{said}");
    let said = a.does(&mut h, "write_html", json!({ "parent_id": main, "html": "<section style=\"padding:64px\"><h1>Christmas at the mill</h1><p>Open until the 24th.</p></section>", "done": true }));
    assert!(said.contains("1 change. Not sent"), "{said}");
    let said = a.does(&mut h, "review_site_changes", json!({}));
    assert!(said.contains("The person sees them") && h.app.reviews(), "{said}");
    calm(&mut h);
    shot(&mut h, "71-to-review");
    assert!(h.app.site().unwrap().waiting.iter().all(|c| c.id.starts_with("made-")), "nothing but the page is there");
    // From another tab, they are told.
    h.send(on(Msg::Review(false)));
    h.app.add(Tab::new(kalka_files::blank(), None));
    h.frame();
    assert!(a.does(&mut h, "review_site_changes", json!({})).contains("something else"));
    calm(&mut h);
    shot(&mut h, "72-told")
}

#[test]
fn an_agent_on_a_design_is_led_to_the_site() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    let mut a = Agent::new(&mut h, "led");
    assert!(a.is_refused(&mut h, "get_site", json!({})).contains("No site is open"));
    a.does(&mut h, "get_page_tree", json!({}));
    opened(&mut h, Bakery::new());
    let said = a.does(&mut h, "get_site", json!({}));
    assert!(said.contains("You work on the site now") && said.contains("open_site_page") && said.contains("Moulin"), "{said}");
    let title = id(&h, "home@0");
    a.does(&mut h, "batch_update", json!({ "operations": [{ "id": title, "text": "Here" }] }));
    assert_eq!(made(&h).len(), 1)
}

#[test]
fn an_agent_reads_the_contents_and_binds_an_element() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    super::shelves::shop_that_grows(&mut h);
    let mut a = Agent::new(&mut h, "binds");
    let said = a.does(&mut h, "get_site_contents", json!({}));
    assert!(said.contains("\"Products\" [product], 7") && said.contains("[post]"), "{said}");
    let said = a.does(&mut h, "get_site_contents", json!({ "list": "Products", "query": "seigle" }));
    assert!(said.contains("\"Tourte de seigle\" [p1]") && !said.contains("Brioche"), "{said}");
    let said = a.does(&mut h, "get_site_contents", json!({ "content": "p1" }));
    assert!(said.contains("Price [price]: ") && said.contains("Read only"), "{said}");
    let (words, price, picture) = (id(&h, "home@10.0.3"), id(&h, "home@10.0.2"), id(&h, "home@10.0.4"));
    let said = a.does(&mut h, "bind_to_data", json!({ "id": words }));
    assert!(said.contains("words of its own") && said.contains("[price]"), "{said}");
    // Every line of the list, each with its own.
    let said = a.does(&mut h, "bind_to_data", json!({ "id": words, "field": "price" }));
    assert!(said.contains("Prepared for the site: 1 change."), "{said}");
    let now = |h: &Harness<Kalka>, from: &str| { let d = &h.app.now().edit.doc; d.walk(d.pages()[0].body).filter(|i| d.attr(*i, kalka_doc::Name::of("data-kalka-from")) == from).map(|i| d.text_of(i)).collect::<Vec<_>>() };
    assert_eq!(now(&h, "home@10.0.3"), now(&h, "home@10.0.2"));
    // The words of a content are written in its tool.
    let said = a.is_refused(&mut h, "batch_update", json!({ "operations": [{ "id": price, "text": "1 €" }] }));
    assert!(said.contains("content") || said.contains("data"), "{said}");
    // A picture comes first.
    let said = a.does(&mut h, "bind_to_data", json!({ "id": picture, "field": "Picture" }));
    assert!(said.contains("Prepared for the site: 2 changes."), "{said}");
    assert!(a.is_refused(&mut h, "bind_to_data", json!({ "id": picture, "field": "price" })).contains("not for it"));
    assert!(a.does(&mut h, "get_site_changes", json!({})).contains("shows the field price"));
    for _ in 0..2 {
        a.does(&mut h, "undo", json!({}));
    }
    assert_eq!(made(&h), [])
}

/// A window for real agents: it stays until `<folder>/stop` is there. `KALKA_STAY=folder`, which holds how to reach it;
/// `KALKA_SITE=project`, or the shop that is nowhere. The person there says yes to a new page after a while.
#[test]
fn a_window_that_stays() {
    let (Ok(home), Some(mut h)) = (std::env::var("KALKA_STAY"), window(1440.0, 900.0)) else { return };
    let home = std::path::PathBuf::from(home);
    h.app.serve_agents(&home).unwrap();
    match std::env::var("KALKA_SITE") {
        Ok(folder) => {
            h.send(on(Msg::Switch(true)));
            h.app.site_folder(std::path::Path::new(&folder));
            h.send(on(Msg::Trust))
        }
        _ => super::shelves::shop_that_grows(&mut h),
    }
    let mut asked = None;
    // The person sends what waits, on each page: `<folder>/send`.
    let sends = |h: &mut Harness<Kalka>| {
        if kalka_here::fs::remove_file(home.join("send")).is_err() {
            return;
        }
        h.send(on(Msg::Review(true)));
        calm(h);
        shot(h, "review");
        h.send(on(Msg::Send));
        until(h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none()));
        if h.app.site().is_some_and(|o| o.published.is_empty()) {
            h.send(on(Msg::Publish));
            until(h, "what is online", |k| k.site().is_some_and(|o| o.busy.is_none()))
        }
        println!("SENT {:?} {:?}", h.app.site().unwrap().problem, h.app.site_changes())
    };
    while !kalka_here::exists(&home.join("stop")) {
        sends(&mut h);
        let start = kalka_here::Instant::now();
        h.until(|_| start.elapsed().as_millis() > 50);
        h.frame();
        if h.app.site().is_some_and(|o| o.wish.as_ref().is_some_and(|w| w.is == Stand::Asked)) {
            if asked.get_or_insert_with(kalka_here::Instant::now).elapsed().as_secs() > 4 {
                h.send(on(Msg::Wish(true)))
            }
        } else {
            asked = None
        }
    }
    calm(&mut h);
    shot(&mut h, "end")
}
