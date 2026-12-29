// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page with a control of each kind, a window and a menu.
use super::tests::named;
use super::*;
use kalka_doc::{NONE, name};
use kalka_parts::{build_control, combine, insert_instance, watch};
use kalka_proto::model::{Action, Do, On, Reaction, write};
use serde_json::json;

fn layer(id: &str, name: &str, css: &str, inner: &str) -> String {
    format!(r#"<div data-kalka-id="{id}" data-kalka-name="{name}" style="{css}">{inner}</div>"#)
}
fn component(id: &str, name: &str, css: &str, inner: &str) -> String {
    layer(id, name, css, inner).replacen("<div", r#"<div data-kalka-type="component""#, 1)
}
/// A set of variants: the name of each, its css, what is in it. `~` in ids is the number of the variant.
fn set(id: &str, name: &str, all: &[(&str, &str, &str)]) -> String {
    let one = |(n, v): (usize, &(&str, &str, &str))| component(&format!("{id}{n}"), v.0, v.1, &v.2.replace('~', &n.to_string()));
    layer(id, name, "", &all.iter().enumerate().map(one).collect::<String>())
}
fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
fn built(d: &mut Doc, id: &str, spec: serde_json::Value, parts: &[(&str, &str)]) {
    let s = at(d, id);
    if d.attr(s, name::KALKA_TYPE) != "component" {
        combine(d, s);
    }
    let parts: Vec<_> = parts.iter().map(|(r, l)| (*r, at(d, l))).collect();
    build_control(d, s, &spec, &parts).unwrap()
}
fn click(d: &mut Doc, id: &str, a: Action) {
    let l = at(d, id);
    write(d, l, &[Reaction::new(On::Click, vec![a])])
}

fn design() -> Doc {
    let track = |back: &str, side: &str| format!("width: 44px; height: 24px; border-radius: 12px; padding: 2px; display: flex; justify-content: {side}; background-color: {back}");
    let thumb = r#"<div data-kalka-name="Thumb" style="width: 20px; height: 20px; border-radius: 10px; background-color: #ffffff"></div>"#;
    let boxed = "width: 20px; height: 20px; border: 1px solid #333333; display: flex";
    let pill = "padding: 8px 16px; border: 1px solid #333333; border-radius: 20px";
    let tab = |n: usize| format!(r#"<div data-kalka-id="tab{n}" data-kalka-name="Tab" style="padding: 8px 12px">Tab {n}</div>"#);
    let panel = |n: usize| format!(r#"<div data-kalka-id="panel{n}" data-kalka-name="Panel" style="padding: 12px">Panel {n}</div>"#);
    let field = "width: 240px; padding: 10px 12px; border: 1px solid #999999; border-radius: 8px; display: flex";
    let parts = [
        set("sw", "Switch", &[("State=Off, Look=Rest", &track("#cccccc", "flex-start"), thumb), ("State=On, Look=Rest", &track("#00aa44", "flex-end"), thumb), ("State=Off, Look=Hover", &track("#aaaaaa", "flex-start"), thumb), ("State=On, Look=Hover", &track("#008833", "flex-end"), thumb)]),
        set("cb", "Checkbox", &[("State=Off", boxed, ""), ("State=On", boxed, r##"<svg width="18" height="18" viewBox="0 0 18 18"><path d="M3 9l4 4 8-8" stroke="#111111" fill="none"></path></svg>"##)]),
        set("ra", "Radio", &[("State=Off", pill, "<p>One</p>"), ("State=On", &format!("{pill}; background-color: #333333; color: #ffffff"), "<p>One</p>")]),
        component("rg", "Radios", "", &layer("rgi", "Items", "display: flex; gap: 8px", "")),
        component("tabs", "Tabs", "width: 300px", &(layer("list", "List", "display: flex", &(1..4).map(tab).collect::<String>()) + &layer("panels", "Panels", "", &(1..4).map(panel).collect::<String>()))),
        component("item", "Question", "width: 300px", &(layer("trigger", "Trigger", "padding: 8px", "<p>How long?</p>") + &layer("content", "Content", "padding: 8px", "<p>Two days.</p>"))),
        component("acc", "Questions", "", &layer("acci", "Items", "", "")),
        component("sl", "Slider", "width: 200px", &layer("track", "Track", "height: 20px; background-color: #dddddd; position: relative", &(layer("range", "Range", "height: 20px; background-color: #3366ff", "") + &layer("thumb", "Thumb", "width: 20px; height: 20px; border-radius: 10px; background-color: #111111", "")))),
        set("tf", "Field", &[("Filled=No, Look=Rest", field, r##"<p data-kalka-id="w~" data-kalka-name="Words" style="color: #888888; font-size: 16px">Your name</p>"##), ("Filled=Yes, Look=Rest", field, r##"<p data-kalka-id="w~" data-kalka-name="Words" style="color: #111111; font-size: 16px">Your name</p>"##), ("Filled=No, Look=Focus", &field.replace("#999999", "#3366ff"), r##"<p data-kalka-id="w~" data-kalka-name="Words" style="color: #888888; font-size: 16px">Your name</p>"##)]),
        component("nf", "Number", "display: flex; gap: 8px; width: 160px", &(r#"<p data-kalka-id="nw" data-kalka-name="Words" style="flex: 1">1</p>"#.to_string() + &layer("less", "Less", "", "<p>-</p>") + &layer("more", "More", "", "<p>+</p>"))),
        layer("home", "Home", "width: 800px; height: 900px; background-color: #ffffff; display: flex; flex-direction: column; gap: 16px; padding: 24px; align-items: flex-start", r#"<button data-kalka-id="login-go">Log in</button><p data-kalka-id="menu-go">Menu</p><p data-kalka-id="down">Further</p><p data-kalka-id="far">There</p>"#),
        layer("login", "Login", "width: 400px; height: 360px; background-color: #ffeeaa", r#"<p data-kalka-id="login-shut">Close</p><p data-kalka-id="login-menu">Swap</p>"#),
        layer("menu", "Menu", "width: 160px; height: 120px; background-color: #aaeeff", "<p>First</p>"),
        layer("other", "Other", "width: 800px; height: 900px; background-color: #ffffff", r#"<p data-kalka-id="back">Back</p>"#),
    ];
    let mut d = Doc::new();
    let (body, _) = d.read_page(&format!("<body>{}</body>", parts.concat()));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
    d.start_history();
    watch(&mut d);
    built(&mut d, "sw", json!({ "kind": "switch", "values": { "value": "State" }, "states": "Look" }), &[]);
    built(&mut d, "cb", json!({ "kind": "checkbox", "values": { "value": "State" } }), &[]);
    built(&mut d, "ra", json!({ "kind": "radio", "values": { "value": "State" } }), &[]);
    built(&mut d, "item", json!({ "kind": "collapsible" }), &[("trigger", "trigger"), ("content", "content")]);
    built(&mut d, "tabs", json!({ "kind": "tabs" }), &[("list", "list"), ("panels", "panels")]);
    built(&mut d, "sl", json!({ "kind": "slider", "numbers": { "value": { "min": 0, "max": 10, "step": 1, "default": 3 } } }), &[("track", "track"), ("range", "range"), ("thumb", "thumb")]);
    built(&mut d, "tf", json!({ "kind": "textField", "values": { "filled": "Filled" }, "states": "Look" }), &[("value", "w0"), ("value", "w1"), ("value", "w2")]);
    built(&mut d, "nf", json!({ "kind": "numberField", "numbers": { "value": { "min": 0, "max": 5, "step": 1, "default": 1 } } }), &[("text", "nw"), ("increment", "more"), ("decrement", "less")]);
    let place = |d: &mut Doc, c: &str, home: &str| {
        let (c, home) = (at(d, c), at(d, home));
        insert_instance(d, c, home, NONE).unwrap()
    };
    for c in ["ra0", "ra1", "ra0"] {
        place(&mut d, c, "rgi");
    }
    built(&mut d, "rg", json!({ "kind": "radioGroup" }), &[("items", "rgi")]);
    for _ in 0..2 {
        place(&mut d, "item", "acci");
    }
    built(&mut d, "acc", json!({ "kind": "accordion" }), &[("items", "acci")]);
    for c in ["sw0", "sw1", "cb0", "rg", "tabs", "acc", "sl", "tf0", "nf"] {
        place(&mut d, c, "home");
    }
    click(&mut d, "login-go", Action::to(Do::Overlay, "login"));
    let mut below = Action::to(Do::Overlay, "menu");
    below.offset = Some((4.0, 30.0));
    click(&mut d, "menu-go", below);
    click(&mut d, "login-shut", Action::new(Do::Close));
    click(&mut d, "login-menu", Action::to(Do::Swap, "menu"));
    click(&mut d, "down", Action::to(Do::ScrollTo, "far"));
    click(&mut d, "back", Action::new(Do::Back));
    let (login, menu) = (at(&d, "login"), at(&d, "menu"));
    kalka_proto::frame::set_veil(&mut d, login, true);
    kalka_proto::frame::set_closes_outside(&mut d, login, true);
    kalka_proto::frame::set_place(&mut d, menu, kalka_proto::frame::Place::ByHand);
    d
}
fn site() -> Site {
    let d = design();
    let roots: Vec<Root> = ["home", "login", "other"].iter().map(|i| Root { id: at(&d, i), rect: [0.0, 0.0, 800.0, 900.0] }).collect();
    if let Ok(dir) = std::env::var("KALKA_OUT") {
        for to in Target::ALL {
            for f in write_site(&d, &roots, &|_| None, &named("Controls"), *to).unwrap() {
                let path = std::path::Path::new(&dir).join(format!("controls-{}", to.id())).join(&f.path);
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, &f.bytes).unwrap()
            }
        }
    }
    Site::of(&d, &roots, &|_| None, &named("Controls"), &|r| format!("/{r}")).unwrap()
}

#[test]
fn controls_work_in_a_site() {
    let s = site();
    assert_eq!(s.pages.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Home", "Other"]);
    assert!(s.script.is_some());
    let css = &s.css;
    for rule in ["[data-on] {\n  justify-content: flex-end", ":not([data-on]):hover {", "[data-on]:hover {", "[data-when=\"checkbox-off\"]", ":focus-within {", "#window-login::backdrop"] {
        assert!(css.contains(rule), "{rule}\n{css}")
    }
    assert!(!css.contains("outline: unset") && !css.contains("min-width: unset"), "{css}");
}
