// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What each tool does to a document.
mod common;
use common::{Table, ask, good};
use kalka_agent::Worker;
use serde_json::{Value, json};

fn ids(text: &str) -> Vec<String> {
    let v: Value = serde_json::from_str(text.lines().next().unwrap()).unwrap();
    v["ids"].as_array().unwrap().iter().map(|i| i.as_str().unwrap().into()).collect()
}

const CARD: &str = r#"<style>.card { padding: 24px } .card:hover { opacity: .8 }</style><div data-kalka-name="Home" style="width:400px;height:300px"><div class="card" data-kalka-name="Card"><h1 data-kalka-name="Title">Hello</h1></div></div>"#;

#[test]
fn a_frame_is_written_then_changed_in_place() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let a = good(&mut t, &mut w, "write_html", json!({ "html": CARD }));
    let home = ids(&a.text).remove(0);
    let named: Value = serde_json::from_str(&a.text).unwrap();
    let title = named["named"]["Title"].as_str().unwrap().to_string();
    assert!(t.doc.is_artboard(t.doc.layers(t.doc.pages()[0].body).next().unwrap()));
    assert!(t.html().contains("background-color: #ffffff"), "white under it: {}", t.html());

    good(&mut t, &mut w, "batch_update", json!({ "operations": [{ "id": title, "text": "Bye", "styles": { "fontSize": 40 } }] }));
    assert!(t.html().contains("font-size: 40px") && t.html().contains("Bye"), "{}", t.html());

    // A new version keeps the ids of what stays.
    let a = good(&mut t, &mut w, "write_html", json!({ "replace_id": home, "html": CARD.replace("Hello", "Again") }));
    assert_eq!(ids(&a.text), [home.clone()]);
    let named: Value = serde_json::from_str(&a.text).unwrap();
    assert_eq!(named["named"]["Title"], title);
    assert!(t.html().contains("Again") && !t.html().contains("Bye"));

    good(&mut t, &mut w, "edit_html", json!({ "id": home, "find": "Again", "replace": "Once more" }));
    assert!(t.html().contains("Once more"));
    let a = ask(&mut t, &mut w, "edit_html", json!({ "id": home, "find": "not there", "replace": "" }));
    assert!(a.failed);

    // Each was one step.
    for _ in 0..4 {
        good(&mut t, &mut w, "run_tool", json!({ "name": "undo" }));
    }
    assert_eq!(t.doc.layers(t.doc.pages()[0].body).count(), 0);
    assert!(ask(&mut t, &mut w, "undo", json!({})).failed);
    good(&mut t, &mut w, "redo", json!({}));
    assert!(t.html().contains("Hello"));
}

#[test]
fn an_agent_takes_back_only_its_own_steps() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let a = good(&mut t, &mut w, "write_html", json!({ "html": "<p data-kalka-name=\"A\">a</p>" }));
    let id = ids(&a.text).remove(0);
    // The person's.
    let mut person = Worker::default();
    good(&mut t, &mut person, "batch_update", json!({ "operations": [{ "id": id, "name": "Mine" }] }));
    good(&mut t, &mut w, "batch_update", json!({ "operations": [{ "id": id, "text": "b" }] }));
    good(&mut t, &mut w, "undo", json!({}));
    let a = ask(&mut t, &mut w, "undo", json!({}));
    assert!(a.failed && a.text.contains("person"), "{}", a.text);
    assert!(t.html().contains("Mine"));
}

#[test]
fn a_change_that_fails_half_way_changes_nothing() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let a = good(&mut t, &mut w, "write_html", json!({ "html": CARD }));
    let before = t.html();
    let a = ask(&mut t, &mut w, "batch_update", json!({ "operations": [{ "id": ids(&a.text)[0], "name": "X" }, { "id": "nope", "name": "Y" }] }));
    assert!(a.failed);
    assert_eq!(t.html(), before);
}

#[test]
fn what_runs_is_left_out() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let html = r#"<div style="width:300px" onclick="x()"><script>x()</script><a href=" javascript:x()">a</a><iframe src="https://a.b"></iframe><img src="a.png" ONERROR="x()"><svg><a href="javascript:x()"><text>t</text></a></svg></div>"#;
    let a = good(&mut t, &mut w, "write_html", json!({ "html": html }));
    let h = t.html().to_lowercase();
    for bad in ["script", "onclick", "onerror", "iframe"] {
        assert!(!h.contains(bad), "{bad}: {h}")
    }
    assert!(a.text.contains("scripts") && a.text.contains("embedded pages"));
    let link = h.split("data-kalka-id=\"").nth(1).unwrap().split('"').next().unwrap().to_string();
    assert!(ask(&mut t, &mut w, "batch_update", json!({ "operations": [{ "id": link, "attributes": { "onclick": "x()" } }] })).failed);
}

#[test]
fn a_class_of_another_frame_keeps_its_look() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", json!({ "html": CARD }));
    let a = good(&mut t, &mut w, "write_html", json!({ "html": CARD.replace("24px", "8px") }));
    assert!(a.text.contains("card-2"), "{}", a.text);
    let css: String = t.doc.sheets().iter().map(|s| s.css.to_string()).collect();
    assert!(css.contains("24px") && css.contains("8px"), "{css}");
    // The same look again is the same class.
    let a = good(&mut t, &mut w, "write_html", json!({ "html": CARD }));
    assert!(!a.text.contains("card-3"), "{}", a.text);
}

const BAD: &str = r#"<style>body { font-family: Inter } .t { font-size: 40px }</style><div data-kalka-name="S" style="width:400px;height:300px;position:relative;background:#eef">
      <h1 class="t" data-kalka-name="Cut" style="width:100px;overflow:hidden;white-space:nowrap">A long title that is cut</h1>
      <p data-kalka-name="One" style="position:absolute;left:20px;top:200px">Words on words</p><p data-kalka-name="Two" style="position:absolute;left:22px;top:202px">Words on words</p>
      <img src="assets/no.png" style="width:20px;height:20px"></div>"#;

#[test]
fn the_last_write_shows_the_screen_and_what_is_wrong() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let a = good(&mut t, &mut w, "write_html", json!({ "html": BAD, "done": true }));
    assert_eq!(a.pictures.len(), 1);
    let p = image::load_from_memory(&a.pictures[0]).unwrap().to_rgb8();
    assert_eq!((p.width(), p.height()), (400, 300));
    if let Ok(to) = std::env::var("KALKA_SEE") {
        std::fs::write(to, &a.pictures[0]).unwrap()
    }
    assert!(p.pixels().any(|p| p.0[0] < 80), "there are letters");
    assert!(a.text.contains("no.png"), "{}", a.text);
    assert!(!w.is_working());
}

#[test]
fn text_that_is_cut_or_overlaps_is_told() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let a = good(&mut t, &mut w, "write_html", json!({ "html": BAD, "done": true }));
    for said in ["is cut by", "overlap"] {
        assert!(a.text.contains(said), "{said}: {}", a.text)
    }
}

#[test]
fn an_agent_is_held_to_the_checks_of_the_person() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let html = "<style>:root { --soft: #c9c9c9 }</style><div data-kalka-name=\"S\" style=\"width:400px;height:300px;background:#fff;font-family:Inter\"><p data-kalka-name=\"Pale\" style=\"font-size:16px;color:var(--soft)\">Hard to read</p><p data-kalka-name=\"Tiny\" style=\"font-size:9px;color:#111\">Very small</p></div>";
    let a = good(&mut t, &mut w, "write_html", json!({ "html": html, "done": true }));
    if std::env::var("KALKA_SAY").is_ok() {
        println!("{}", a.text)
    }
    assert!(a.text.contains("4.5") && a.text.contains("12"), "{}", a.text);
}

#[test]
fn reading_tools_answer() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let a = good(&mut t, &mut w, "write_html", json!({ "html": CARD }));
    let id = ids(&a.text).remove(0);
    good(&mut t, &mut w, "set_variable", json!({ "variables": { "accent": "#1f5eff" } }));
    good(&mut t, &mut w, "select_nodes", json!({ "ids": [id] }));
    for (tool, args, has) in [
        ("get_page_tree", json!({}), "Title"),
        ("get_selection", json!({}), "Home"),
        ("get_html", json!({ "id": id }), "Hello"),
        ("get_node", json!({ "id": id }), "400"),
        ("find_nodes", json!({ "text": "hell" }), "Title"),
        ("find_nodes", json!({ "class": "card" }), "Card"),
        ("list_pages", json!({}), "Page 1"),
        ("list_variables", json!({}), "accent"),
        ("get_css_classes", json!({}), "card"),
        ("get_design_guide", json!({}), "Home"),
        ("find_tools", json!({ "query": "switch the page" }), "switch_page"),
    ] {
        let a = good(&mut t, &mut w, tool, args);
        assert!(a.text.contains(has), "{tool}: {}", a.text)
    }
    good(&mut t, &mut w, "clone_node", json!({ "id": id, "name": "Copy" }));
    good(&mut t, &mut w, "delete_node", json!({ "ids": [id] }));
    assert_eq!(t.doc.layers(t.doc.pages()[0].body).count(), 1);
    good(&mut t, &mut w, "create_page", json!({ "name": "Two" }));
    assert_eq!(t.page, 1);
}

#[test]
fn what_another_agent_builds_is_not_touched() {
    let (mut t, mut a, mut b) = (Table::new(), Worker::default(), Worker::default());
    let first = good(&mut t, &mut a, "write_html", json!({ "html": CARD }));
    let home = ids(&first.text).remove(0);
    let title = serde_json::from_str::<Value>(&first.text).unwrap()["named"]["Title"].as_str().unwrap().to_string();
    b.taken = a.on.iter().map(|i| (*i, "Moss".to_string())).collect();
    let was = t.html();
    for (tool, args) in [
        ("batch_update", json!({ "operations": [{ "id": title, "text": "Mine" }] })),
        ("write_html", json!({ "parent_id": home, "html": "<p>Mine</p>" })),
        ("write_html", json!({ "replace_id": home, "html": "<div>Mine</div>" })),
        ("delete_node", json!({ "id": home })),
    ] {
        let said = ask(&mut t, &mut b, tool, args);
        assert!(said.failed && said.text.starts_with("Moss is building"), "{tool}: {}", said.text);
        assert_eq!(t.html(), was)
    }
    // Beside it, all is allowed.
    good(&mut t, &mut b, "write_html", json!({ "html": "<div>Mine</div>" }));
    assert_eq!(t.doc.layers(t.doc.pages()[0].body).count(), 2);
}

#[test]
fn an_agent_draws_the_map_of_a_site() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    for n in ["Home", "Pricing", "Sign in"] {
        good(&mut t, &mut w, "write_html", json!({ "html": format!("<div data-kalka-name=\"{n}\" style=\"width:300px;height:200px\"><p data-kalka-name=\"In {n}\">x</p></div>") }));
    }
    let d = &t.doc;
    let v: Vec<_> = d.layers(d.pages()[0].body).collect();
    let id = |i| kalka_agent::id_of(d, i);
    let (home, pricing, sign_in, inside) = (id(v[0]), id(v[1]), id(v[2]), id(d.layers(v[0]).next().unwrap()));
    // A layer stands for the screen it is in.
    let said = good(&mut t, &mut w, "link_screens", json!({ "links": [{ "from": home, "to": pricing, "label": "See prices" }, { "from": inside, "to": sign_in }] })).text;
    assert!(said.lines().count() == 2 && said.contains("See prices"), "{said}");
    assert_eq!(good(&mut t, &mut w, "get_screen_links", json!({})).text, said);
    let one = good(&mut t, &mut w, "link_screens", json!({ "links": [{ "from": pricing, "to": sign_in }], "replace": true })).text;
    assert_eq!(one.lines().count(), 1);
    good(&mut t, &mut w, "undo", json!({}));
    assert_eq!(good(&mut t, &mut w, "get_screen_links", json!({})).text, said);
    assert!(ask(&mut t, &mut w, "link_screens", json!({ "links": [{ "from": home, "to": home }] })).failed)
}

#[test]
fn an_agent_writes_what_a_site_says_of_itself() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", json!({ "html": "<div data-kalka-name=\"Home\" data-kalka-id=\"home\" style=\"width:300px;height:200px\"><p data-kalka-id=\"logo\" data-kalka-name=\"Logo\">x</p></div>" }));
    let before = good(&mut t, &mut w, "get_launch_details", json!({})).text;
    assert!(before.contains("address: not said") && before.contains("Home (home)"), "{before}");
    let said = good(&mut t, &mut w, "set_launch_details", json!({ "site": { "name": "Escale", "icon": "logo" }, "pages": [{ "id": "home", "title": "Tins of fish", "image": "home" }] })).text;
    assert!(["name: Escale", "icon: Logo (logo)", "title: Tins of fish", "image: Home (home)", "description: not said"].iter().all(|w| said.contains(w)), "{said}");
    // What is not given stays.
    let more = good(&mut t, &mut w, "set_launch_details", json!({ "pages": [{ "id": "logo", "description": "By hand" }] })).text;
    assert!(more.contains("title: Tins of fish") && more.contains("description: By hand") && more.contains("name: Escale"), "{more}");
    // One wrong line, and nothing is written.
    for wrong in [json!({}), json!({ "site": { "name": "Other" }, "pages": [{ "id": "Nowhere", "title": "x" }] }), json!({ "site": { "icon": "Nothing" } }), json!({ "site": { "name": 3 } })] {
        assert!(ask(&mut t, &mut w, "set_launch_details", wrong).failed)
    }
    assert_eq!(good(&mut t, &mut w, "get_launch_details", json!({})).text, more);
    for _ in 0..2 {
        good(&mut t, &mut w, "undo", json!({}));
    }
    assert_eq!(good(&mut t, &mut w, "get_launch_details", json!({})).text, before)
}

#[test]
fn an_agent_retouches_what_moves() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", json!({ "html": r#"<div data-kalka-name="Home" style="width:400px;height:300px"><style>@keyframes rise { from { opacity: 0; transform: translateY(24px) } to { opacity: 1; transform: none } }</style>
        <p data-kalka-name="One" style="animation: rise 600ms ease-out both">1</p><p data-kalka-name="Two" style="animation: rise 600ms ease-out both">2</p><p data-kalka-name="Still">3</p></div>"# }));
    let read = |t: &mut Table, w: &mut Worker| good(t, w, "get_animations", json!({})).text;
    // What was written as CSS is told as keys, and reading changes nothing.
    let was = t.html();
    let said = read(&mut t, &mut w);
    assert!(said.lines().count() == 2 && said.contains("0 to 600ms") && said.contains("position: 0ms 0 24 cubic-bezier(0,0,0.58,1), 600ms 0 0"), "{said}");
    assert_eq!(t.html(), was);
    let d = &t.doc;
    let ids: Vec<String> = d.walk(d.pages()[0].body).filter(|i| ["One", "Two", "Still"].contains(&d.layer_name(*i).as_str())).map(|i| kalka_agent::id_of(d, i)).collect();

    // Later and one after the other.
    let said = good(&mut t, &mut w, "animate_layers", json!({ "ids": ids[..2], "start": 100, "duration": 400, "stagger": 80, "ease": "spring 0.4" })).text;
    let two = said.lines().nth(1).unwrap();
    assert!(said.contains("100 to 500ms") && two.contains("180 to 580ms") && two.contains("spring 0.4"), "{said}");
    // The words that are read can be given back.
    let said = good(&mut t, &mut w, "animate_layers", json!({ "ids": [ids[2]], "keys": { "opacity": "0ms 0 steps 4, 0.5s 1", "fill": "0ms #ff0000 cubic-bezier(.2, 0, 0, 1), 500ms rgba(0, 0, 255, .5)" }, "repeat": "loop back" })).text;
    assert!(said.contains("opacity: 0ms 0 steps 4, 500ms 1 out (repeat loop back)") && said.contains("fill: 0ms #ff0000 cubic-bezier(0.2,0,0,1), 500ms #0000ff80"), "{said}");
    // One property alone changes, or goes.
    let said = good(&mut t, &mut w, "animate_layers", json!({ "ids": ids[2], "keys": { "fill": "", "scale": "0ms 0.5, 300ms 1" } })).text;
    assert!(said.contains("opacity") && said.contains("scale") && !said.contains("fill"), "{said}");
    assert!(good(&mut t, &mut w, "animate_layers", json!({ "ids": ids[2], "preset": "zoom", "start": 200 })).text.contains("200 to 700ms, preset zoom"));
    assert!(good(&mut t, &mut w, "animate_layers", json!({ "ids": ids[2], "remove": true })).text.ends_with("still"));

    let was = t.html();
    for wrong in [json!({ "ids": ids[2] }), json!({ "ids": ids[2], "keys": { "opacity": "soon 1" } }), json!({ "ids": ids[2], "keys": { "width": "0ms 1" } }), json!({ "ids": [ids[0], ids[2]], "start": 5 }), json!({ "ids": ids[0], "ease": "wobbly" }), json!({ "ids": ids[0], "repeat": 0 })] {
        assert!(ask(&mut t, &mut w, "animate_layers", wrong.clone()).failed, "{wrong}");
        assert_eq!(t.html(), was)
    }
}

#[test]
fn an_agent_says_what_a_click_does() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", json!({ "html": r#"<div data-kalka-name="Home" style="width:400px;height:300px"><style>@keyframes rise { from { opacity: 0 } to { opacity: 1 } }</style>
        <button data-kalka-name="Buy">Buy</button><p data-kalka-name="Note" style="animation: rise 600ms both">Moves</p><p data-kalka-name="Still">3</p></div><div data-kalka-name="Shop" style="width:400px;height:300px"><p data-kalka-name="Back">Back</p></div>"# }));
    let d = &t.doc;
    let id = |n: &str| kalka_agent::id_of(d, d.walk(d.pages()[0].body).find(|i| d.is_layer(*i) && d.layer_name(*i) == n).unwrap());
    let [home, buy, note, still, shop, back] = ["Home", "Buy", "Note", "Still", "Shop", "Back"].map(id);
    let lines = [
        format!("click: go {shop} push left 300ms out"),
        format!("hover: play {note} turn"),
        format!("swipe up: style {still} {{ color: rgb(1, 2, 3); opacity: 0.5 }} 200ms spring(1,300,20,0) turn; wait 300ms; overlay {shop} dissolve 150ms both matching"),
        "key Ctrl+K: set count = count + 1; url https://example.com/a:b here".into(),
        format!("changed count: if count > 2 {{ scroll {note}; back }} else if count = 1 {{ if count < 0 {{ close }} }} else {{ style {{ width: 10px }} }}"),
        "mouse: follow 25%".into(),
        "after 800ms: video at 3000ms".into(),
        "long-press 900ms: video toggle-sound".into(),
    ];
    let said = good(&mut t, &mut w, "set_interactions", json!({ "state": { "count": 0, "open": false }, "interactions": { &buy: lines, &back: "click: back" } })).text;
    assert!(said.starts_with(&format!("Buy ({buy}):")) && said.contains(&lines[0]) && said.contains(&format!("Back ({back}):\n  click: back")), "{said}");
    // What is read says the same when it is given back.
    let read = |t: &mut Table, w: &mut Worker| good(t, w, "get_interactions", json!({})).text;
    let told = read(&mut t, &mut w);
    let again: Vec<&str> = told.lines().skip(1).take(lines.len()).map(str::trim).collect();
    assert_eq!(again.len(), lines.len());
    let was = t.html();
    good(&mut t, &mut w, "set_interactions", json!({ "interactions": { &buy: again } }));
    assert_eq!((read(&mut t, &mut w), t.html()), (told, was));
    // One that is wrong, and nothing is written.
    let was = t.html();
    for wrong in ["go there", "tap: back", "click: go 99:9", "click: go", "click: jump", "click: back twice", "swipe: back", "after: back", "key Banana: back", "click:", "click: set nothing = 1", "click: set count = (", "click: style { }", "click: style { color }", "click: style color: red", "click: url javascript:alert(1)", "scroll: back", "click: if count > 1 { back", "click: play loop", "click: spring", "video-at soon: back"] {
        let a = ask(&mut t, &mut w, "set_interactions", json!({ "interactions": { &back: [], &buy: [wrong] } }));
        assert!(a.failed, "{wrong}: {}", a.text);
        assert_eq!(t.html(), was, "{wrong}")
    }
    for (on, wrong) in [(&buy, format!("click: go {home}")), (&buy, format!("click: go {note}")), (&buy, format!("click: play {still}")), (&buy, format!("click: scroll {back}")), (&buy, format!("click: change {still}"))] {
        assert!(ask(&mut t, &mut w, "set_interactions", json!({ "interactions": { on: [&wrong] } })).failed, "{wrong}")
    }
    assert!(good(&mut t, &mut w, "set_interactions", json!({ "interactions": { &buy: [], &back: [] } })).text.contains("nothing"));
    assert_eq!(read(&mut t, &mut w), "No layer does anything here.")
}

#[test]
fn one_frame_among_hundreds_costs_little() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    for i in 0..500 {
        let name = if i == 450 { "Account recovery".to_string() } else { format!("Screen {i}") };
        good(&mut t, &mut w, "write_html", json!({ "html": format!("<div data-kalka-name=\"{name}\" style=\"width:390px;height:844px\"><h1>Title {i}</h1></div>") }));
    }
    let list = good(&mut t, &mut w, "get_page_tree", json!({})).text;
    assert!(list.lines().count() < 25 && list.contains("500 frames in all") && list.contains("find_nodes"), "{list}");
    let all = good(&mut t, &mut w, "get_page_tree", json!({ "limit": 500, "depth": 0 })).text;
    assert!(all.contains("Account recovery") && all.contains("Screen 499") && !all.contains('…'), "{all}");
    for ask in [json!({ "name": "recovery" }), json!({ "name": "recovery account" })] {
        let found = good(&mut t, &mut w, "find_nodes", ask).text;
        assert!(found.lines().count() == 1 && found.contains("Account recovery"), "{found}");
    }
    // As written first: "screen 7" is not every name with a 7.
    let found = good(&mut t, &mut w, "find_nodes", json!({ "name": "screen 49" })).text;
    assert!(found.lines().count() == 11 && !found.contains("Screen 149"), "{found}");

    // From another page, and by its name alone.
    good(&mut t, &mut w, "create_page", json!({ "name": "Two" }));
    let found = good(&mut t, &mut w, "find_nodes", json!({ "text": "450 title" })).text;
    assert!(found.starts_with("On page \"Page 1\":") && found.contains("Title 450"), "{found}");
    assert!(good(&mut t, &mut w, "get_html", json!({ "id": "Account recovery" })).text.contains("Title 450"));
    good(&mut t, &mut w, "write_html", json!({ "html": "<div data-kalka-name=\"Account recovery\" style=\"width:390px;height:844px\"><h1>Second</h1></div>" }));
    assert!(good(&mut t, &mut w, "get_html", json!({ "id": "Account recovery" })).text.contains("Second"), "the open page first");
    let found = good(&mut t, &mut w, "find_nodes", json!({ "name": "recovery" })).text;
    assert!(found.lines().count() == 2 && found.contains("1 more on page \"Page 1\": k:"), "{found}");
    // Writing never goes to a page the person does not see.
    assert!(ask(&mut t, &mut w, "write_html", json!({ "parent_id": "Screen 3", "html": "<p>x</p>" })).failed);
    assert!(good(&mut t, &mut w, "find_nodes", json!({ "name": "nowhere" })).text.contains("on any page"));
}

#[test]
fn a_long_list_keeps_every_frame() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    for i in 0..30 {
        let rows = "<p>Row</p>".repeat(30);
        good(&mut t, &mut w, "write_html", json!({ "html": format!("<div data-kalka-name=\"Screen {i}\" style=\"width:390px;height:844px\">{rows}</div>") }));
    }
    let list = good(&mut t, &mut w, "get_page_tree", json!({})).text;
    assert!(list.contains("Screen 29") && list.contains("(30 inside)") && !list.contains('…'), "{list}");
}

/// The person is told what an agent wrote in: neither what it read, moved or named, nor what it took back.
#[test]
fn only_what_it_changed_is_told() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    let page = |i: usize| format!("<div data-kalka-id=\"s{i}\" style=\"width:390px;height:700px\"><h1 data-kalka-id=\"t{i}\">Screen {i}</h1></div>");
    good(&mut t, &mut w, "write_html", json!({ "html": (0..7).map(page).collect::<String>() }));
    let all: Vec<u32> = (0..7).map(|i| t.doc.by_kalka_id(&format!("s{i}")).unwrap()).collect();
    assert_eq!(w.tell(), all);

    good(&mut t, &mut w, "get_page_tree", json!({}));
    good(&mut t, &mut w, "get_html", json!({ "id": "s2" }));
    good(&mut t, &mut w, "select_nodes", json!({ "ids": ["s1", "s2"] }));
    let line: Vec<Value> = (0..7).map(|i| json!({ "id": format!("s{i}"), "name": format!("{i} of 7"), "x": i * 500, "y": 80 })).collect();
    good(&mut t, &mut w, "batch_update", json!({ "operations": line }));
    assert!(w.wrote.is_empty() && t.doc.place(all[6]) == (3000.0, 80.0));

    good(&mut t, &mut w, "batch_update", json!({ "operations": [{ "id": "t3", "text": "Town" }] }));
    good(&mut t, &mut w, "batch_update", json!({ "operations": [{ "id": "t3", "text": "Your town" }, { "id": "t4", "text": "Food" }] }));
    good(&mut t, &mut w, "undo", json!({}));
    assert_eq!(w.wrote, [all[3]], "the first step on it stays");
    good(&mut t, &mut w, "redo", json!({}));
    assert_eq!(w.wrote, [all[3], all[4]]);
    good(&mut t, &mut w, "undo", json!({}));
    good(&mut t, &mut w, "undo", json!({}));
    assert!(w.wrote.is_empty());
    // A copy is a new one; the first is as it was.
    good(&mut t, &mut w, "clone_node", json!({ "id": "s5" }));
    let told = w.tell();
    assert!(told.len() == 1 && !all.contains(&told[0]));
}

#[test]
fn variables_have_modes_and_survive_the_panel() {
    use kalka_parts::variables::Variables;
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", json!({ "html": "<style>:root { --ink: #111111; --lift: 0 2px 8px rgb(0 0 0 / 20%) }</style><p style=\"color:var(--ink);box-shadow:var(--lift)\">a</p>" }));
    good(&mut t, &mut w, "set_variable", json!({ "variables": { "accent": "#1f5eff", "--space": "8px" } }));
    let a = good(&mut t, &mut w, "set_variable", json!({ "mode": "Dark", "variables": { "accent": "#88aaff" } }));
    assert!(a.text.contains("Dark") && a.text.contains("batch_update"), "{}", a.text);
    let a = good(&mut t, &mut w, "list_variables", json!({}));
    for said in ["--accent: #1f5eff, Dark: #88aaff", "--ink", "--lift: 0 2px 8px", "--space: 8px"] {
        assert!(a.text.contains(said), "{said}: {}", a.text);
    }
    // The person changes one in the panel: those of the agent stay.
    let mut v = Variables::of(&t.doc);
    let id = v.by_prop("--space").unwrap().id.clone();
    assert!(v.set(&id, 0, "12px") && v.save(&mut t.doc, "Change"));
    let a = good(&mut t, &mut w, "list_variables", json!({}));
    assert!(a.text.contains("--space: 12px") && a.text.contains("--lift: 0 2px 8px") && a.text.contains("Dark: #88aaff"), "{}", a.text);

    let file = good(&mut t, &mut w, "list_variables", json!({ "as_tokens": true })).text;
    assert!(serde_json::from_str::<Value>(&file).is_ok(), "{file}");
    good(&mut t, &mut w, "delete_variables", json!({ "names": ["accent"] }));
    assert!(!good(&mut t, &mut w, "list_variables", json!({})).text.contains("--accent"));
    assert!(ask(&mut t, &mut w, "delete_variables", json!({ "names": ["nothing"] })).failed);
    // Out of one document, into another.
    let (mut o, mut z) = (Table::new(), Worker::default());
    good(&mut o, &mut z, "import_tokens", json!({ "tokens": file }));
    assert!(good(&mut o, &mut z, "list_variables", json!({})).text.contains("Dark"));
    assert!(ask(&mut o, &mut z, "import_tokens", json!({ "tokens": "{}" })).failed);
    // One that is worth itself is refused, and nothing changes.
    let before = good(&mut t, &mut w, "list_variables", json!({})).text;
    good(&mut t, &mut w, "set_variable", json!({ "variables": { "a": "var(--space)" } }));
    assert!(ask(&mut t, &mut w, "set_variable", json!({ "variables": { "space": "var(--a)" } })).failed);
    good(&mut t, &mut w, "undo", json!({}));
    assert_eq!(good(&mut t, &mut w, "list_variables", json!({})).text, before);
}

#[test]
fn pages_are_renamed_moved_copied_and_deleted() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", json!({ "html": CARD }));
    let names = |t: &Table| t.doc.pages().iter().filter(|p| !p.internal).map(|p| p.name.clone()).collect::<Vec<_>>();
    let first = names(&t).remove(0);
    assert!(ask(&mut t, &mut w, "change_page", json!({ "page": first, "remove": true })).failed, "the only one");
    assert!(ask(&mut t, &mut w, "change_page", json!({ "page": first })).failed, "nothing to do");
    good(&mut t, &mut w, "change_page", json!({ "page": first, "name": "Home" }));
    good(&mut t, &mut w, "change_page", json!({ "page": "Home", "copy": true, "name": "Try" }));
    assert_eq!(names(&t), ["Home", "Try"]);
    let body = t.doc.pages().iter().find(|p| p.name == "Try").unwrap().body;
    assert_eq!(t.doc.layers(body).count(), 1);
    good(&mut t, &mut w, "change_page", json!({ "page": "Try", "index": 0 }));
    assert_eq!(names(&t), ["Try", "Home"]);
    good(&mut t, &mut w, "change_page", json!({ "page": "Try", "remove": true }));
    assert_eq!(names(&t), ["Home"]);
    good(&mut t, &mut w, "undo", json!({}));
    assert_eq!(names(&t), ["Try", "Home"]);
    assert_eq!(t.doc.layers(t.doc.pages()[0].body).count(), 1);
}

#[test]
fn a_design_is_checked_without_a_picture() {
    let (mut t, mut w) = (Table::new(), Worker::default());
    good(&mut t, &mut w, "write_html", json!({ "html": "<div data-kalka-name=\"Pale\" style=\"width:400px;height:300px\"><p style=\"color:#dddddd;font-size:8px\">hard to read</p></div>" }));
    let a = good(&mut t, &mut w, "check_design", json!({}));
    assert!(a.pictures.is_empty() && a.text.contains("contrast"), "{}", a.text);
}
