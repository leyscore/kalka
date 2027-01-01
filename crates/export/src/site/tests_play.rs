// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page whose layers do what only a script can. `KALKA_OUT=folder` writes it for a browser to play.
use super::tests::named;
use super::*;
use kalka_parts::{combine, insert_instance, watch};
use kalka_proto::model::{Action, Block, Do, On, Play, Reaction, Transition, Way, write};
use serde_json::json;

const FADE: &str = "animation: kalka-key-opacity-t0v0el-t400v1el 400ms linear 0ms both";

fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
fn text(id: &str, css: &str, words: &str) -> String {
    format!(r#"<p data-kalka-id="{id}" data-kalka-name="{id}" style="font-size: 16px; {css}">{words}</p>"#)
}
fn film(id: &str) -> String {
    format!(r#"<img data-kalka-id="{id}" data-kalka-lottie='{{"file":"../assets/lottie/go.json"}}' src="../assets/images/go.webp" style="width: 240px; height: 40px">"#)
}
fn with(mut a: Action, f: impl FnOnce(&mut Action)) -> Action {
    f(&mut a);
    a
}
fn design() -> Doc {
    let variant = |n: usize, name: &str, css: &str, inner: &str| format!(r#"<div data-kalka-id="b{n}" data-kalka-name="State={name}" data-kalka-type="component" style="display: flex; padding: 8px; {css}">{inner}</div>"#);
    let texts = ["grow", "tip", "look", "count", "warm", "pull", "swipe", "slow", "wide", "drag", "keys", "sheet", "either", "once", "over"].map(|i| text(i, "", i)).concat();
    let html = [
        format!(r#"<div data-kalka-id="bs" data-kalka-name="Button">{}{}{}</div>"#, variant(0, "Rest", "background-color: #eeeeee", "<p>Buy</p>"), variant(1, "Hover", "background-color: #00aa44", "<p>Buy</p>"), variant(2, "Done", "background-color: #3366ff", "<p>Thanks</p><p>Again</p>")),
        format!(
            r#"<div data-kalka-id="home" data-kalka-name="Home" style="width: 800px; height: 3000px; background-color: #ffffff; display: flex; flex-direction: column; gap: 16px; padding: 24px; align-items: flex-start">{texts}{}{}<div data-kalka-id="gap" style="height: 1400px"></div>{}{}</div>"#,
            text("faded", FADE, "Faded"),
            film("once-to") + &film("over-to") + &text("words", FADE, "One two <b>three</b>").replacen("<p", "<p data-kalka-pieces=\"word 80\"", 1),
            text("late", FADE, "Comes in sight"),
            text("scrolled", FADE, "Follows the scroll")
        ),
        r#"<div data-kalka-id="menu" data-kalka-name="Menu" style="width: 160px; height: 120px; background-color: #aaeeff"><p>First</p></div>"#.into(),
        r#"<div data-kalka-id="next" data-kalka-name="Next" style="width: 800px; height: 900px; background-color: #ffffff"><p>Next</p></div>"#.into(),
    ];
    let mut d = Doc::new();
    let (body, _) = d.read_page(&format!("<body>{}</body>", html.concat()));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
    d.start_history();
    watch(&mut d);
    let set = at(&d, "bs");
    combine(&mut d, set);
    let mut vars = kalka_parts::variables::Variables::of(&d);
    let c = vars.add_collection(&mut d, "Shop");
    let count = vars.add(&mut d, c, "count", kalka_parts::variables::VariableKind::Number, "0");
    vars.save(&mut d, "Variables");

    let mut does = |id: &str, all: Vec<Reaction>| {
        let l = at(&d, id);
        write(&mut d, l, &all)
    };
    let animate = |to: &str, play| with(Action::to(Do::Animate, to), |a| a.play = play);
    let style = |css: &[(&str, &str)], play| with(Action::new(Do::Style), |a| (a.play, a.look) = (play, css.iter().map(|x| (x.0.into(), x.1.into())).collect()));
    let soon = Some(Transition { seconds: 0.1, ..Transition::default() });
    let wait = |time| with(Action::new(Do::Wait), |a| a.time = time);
    let variable = json!({"type": "VARIABLE", "variableId": count});
    let sum = |op: &str, n: i32| json!({"type": "EXPRESSION", "operator": op, "operands": [variable, {"type": "VALUE", "value": n}]});
    let mut swipe = Reaction::new(On::Swipe, vec![style(&[("color", "rgb(1, 2, 3)")], Play::Forward)]);
    swipe.trigger.way = Way::Left;
    let mut key = Reaction::new(On::Key, vec![style(&[("color", "rgb(4, 5, 6)")], Play::Forward)]);
    key.trigger.keys = vec![17, 75];
    let mut changed = Reaction::new(On::Changed, vec![Action::when(vec![
        Block { condition: Some(sum("GREATER_THAN", 1)), actions: vec![style(&[("color", "rgb(255, 0, 0)")], Play::Forward)] },
        Block { condition: None, actions: vec![style(&[("color", "rgb(0, 0, 255)")], Play::Forward)] },
    ])]);
    changed.trigger.variable = count.clone();
    does("grow", vec![Reaction::new(On::Click, vec![animate("faded", Play::Toggle), animate("words", Play::Forward)])]);
    does("once", vec![Reaction::new(On::Hover, vec![animate("once-to", Play::Forward)])]);
    does("over", vec![Reaction::new(On::Click, vec![animate("over-to", Play::Loop)])]);
    does("tip", vec![Reaction::new(On::Hover, vec![Action::to(Do::Overlay, "menu")])]);
    does("look", vec![Reaction::new(On::Hover, vec![with(style(&[("color", "rgb(0, 128, 0)"), ("padding-left", "20px")], Play::Forward), |a| a.transition = soon)])]);
    does("count", vec![Reaction::new(On::Click, vec![with(Action::to(Do::SetVariable, &count), |a| a.value = Some(sum("ADDITION", 1)))])]);
    does("warm", vec![changed]);
    does("pull", vec![Reaction::new(On::Follow, vec![with(Action::new(Do::Follow), |a| a.by = 0.5)])]);
    does("swipe", vec![swipe]);
    does("keys", vec![key]);
    does("slow", vec![Reaction::new(On::Click, vec![wait(0.2), style(&[("color", "rgb(9, 9, 9)")], Play::Forward)])]);
    does("sheet", vec![Reaction::new(On::Click, vec![Action::to(Do::Navigate, "next")])]);
    does("either", vec![Reaction::new(On::Click, vec![wait(0.1), Action::to(Do::Navigate, "next")])]);
    does("late", vec![Reaction::new(On::InView, vec![animate("", Play::Forward)])]);
    does("scrolled", vec![Reaction::new(On::Scroll, vec![animate("", Play::Forward)])]);
    does("b0", vec![Reaction::new(On::Hover, vec![with(Action::to(Do::ChangeTo, "b1"), |a| a.transition = soon)])]);
    does("b1", vec![Reaction::new(On::Click, vec![Action::to(Do::ChangeTo, "b2")])]);
    does("b2", vec![Reaction::new(On::Click, vec![Action::to(Do::ChangeTo, "b0")])]);
    let (b0, home) = (at(&d, "b0"), at(&d, "home"));
    let first = d.layers(home).next().unwrap();
    let button = insert_instance(&mut d, b0, home, first).unwrap();
    kalka_proto::links::id_of(&mut d, button);
    d
}

#[test]
fn interactions_work_in_a_site() {
    let d = design();
    let roots: Vec<Root> = ["home", "next"].iter().map(|i| Root { id: at(&d, i), rect: [0.0, 0.0, 800.0, 900.0] }).collect();
    let s = Site::of(&d, &roots, &|_| None, &named("Plays"), &|r| format!("{r}.html")).unwrap();
    let mut body = String::new();
    s.pages[0].body.iter().chain(s.frame.iter().flat_map(|f| f.before.iter().chain(&f.after))).flat_map(|n| spread(n, &s.parts, &[], &|_| false)).for_each(|n| crate::tree::write(&n, 0, false, &mut crate::tree::Html, &mut body));
    let script = s.script.unwrap();
    if let Ok(dir) = std::env::var("KALKA_OUT") {
        std::fs::write(std::path::Path::new(&dir).join("plays.html"), format!("<!doctype html><meta charset=\"utf-8\"><style>{}</style><body>{body}<script>{script}</script></body>", s.css)).unwrap();
        for to in Target::ALL {
            for f in write_site(&d, &roots, &|_| None, &named("Plays"), *to).unwrap() {
                let path = std::path::Path::new(&dir).join(to.id()).join(&f.path);
                std::fs::create_dir_all(path.parent().unwrap()).unwrap();
                std::fs::write(path, &f.bytes).unwrap()
            }
        }
    }
    assert_eq!(s.pages.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), ["Home", "Next"]);
    for said in ["data-variant=\"state-rest\"", "id=\"window-menu\"", "data-held", "data-film", "<b>three</b>", "data-when=\"button-state-done\""] {
        assert!(body.contains(said), "{said}\n{body}")
    }
    for rule in ["[data-variant=\"state-hover\"] {\n  background-color: #00aa44", "calc(0ms + var(--n) * 80ms)", "animation-play-state: paused", "@keyframes kalka-key-opacity"] {
        assert!(s.css.contains(rule), "{rule}\n{}", s.css)
    }
    // A text is whole where people change its words, and in pieces where code is written.
    let astro = write_site(&d, &roots, &|_| None, &named("Plays"), Target::Astro).unwrap();
    assert!(astro.iter().any(|f| String::from_utf8_lossy(&f.bytes).contains("<span data-piece=\"\" style=\"--n: 2\">three</span>")));
    // A layer that only leads to a page stays a link, without a word for the script.
    let link = body.split("<a ").find(|a| a.contains(">sheet<")).unwrap();
    assert!(link.contains("href=\"next.html\"") && !link.split('>').next().unwrap().contains("data-does"), "{link}");
    assert!(script.contains("data-does"))
}

/// The app exports away from the window, from the part of the document a site needs: the variables come along, and the
/// rules an agent wrote about a layer still find it.
#[test]
fn what_is_drawn_works_once_exported_from_the_app() {
    let mut d = Doc::new();
    let part = |id: &str| format!(r#"<div data-kalka-id="{id}" data-kalka-name="Ana Sol {id}" class="wk-tile" style="padding: 8px"><style>@scope ([data-kalka-id="{id}"]) {{ .wk-name:hover {{ color: red }} }}</style><h3 class="wk-name">Ana Sol {id}</h3><p>Has drawn {id}</p><img src="{id}.png"></div>"#);
    let html = format!(
        r#"<div data-kalka-id="home" data-kalka-name="Home" style="width: 800px; height: 600px; font-family: 'Segoe WP', sans-serif"><style>@media (prefers-reduced-motion: reduce) {{ [data-kalka-id='go'] {{ animation: none }} }}</style><p data-kalka-id="go" style="transform: scale(.5); color: blue; transform: scale(calc(1 / 2))">Go</p>{}{}</div>"#,
        part("a"),
        part("b")
    );
    let (body, _) = d.read_page(&format!("<body>{html}</body>"));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
    d.start_history();
    let mut vars = kalka_parts::variables::Variables::of(&d);
    let c = vars.add_collection(&mut d, "Shop");
    let count = vars.add(&mut d, c, "count", kalka_parts::variables::VariableKind::Number, "0");
    vars.save(&mut d, "Variables");
    let variable = json!({"type": "VARIABLE", "variableId": count});
    let sum = |op: &str, n: i32| json!({"type": "EXPRESSION", "operator": op, "operands": [variable, {"type": "VALUE", "value": n}]});
    let set = with(Action::to(Do::SetVariable, &count), |a| a.value = Some(sum("ADDITION", 1)));
    let go = at(&d, "go");
    write(&mut d, go, &[Reaction::new(On::Click, vec![Action::when(vec![Block { condition: Some(sum("LESS_THAN", 5)), actions: vec![set] }])])]);
    let home = at(&d, "home");
    let (away, roots) = crate::Excerpt::of(&d, &[crate::Root { id: home, rect: [0.0, 0.0, 800.0, 600.0] }]).unwrap().open();
    let (files, absent) = make_site(&away, &roots, &|_| None, &named("Shop"), Target::React).unwrap();
    let all: String = files.iter().filter(|f| f.path.starts_with("src/")).map(|f| String::from_utf8_lossy(&f.bytes)).collect();
    assert!(all.contains(r#"\"do\":\"set\",\"var\":{\"name\":\"--count\""#) && !all.contains(r#"of\":[null"#) && !all.contains(r#"do\":[]"#), "{all}");
    assert!(!all.contains("data-kalka") && all.contains(r#"@scope ([data-scope=\"part-2\"])"#) && all.contains(r#"data-scope="part-2""#), "{all}");
    // The two tiles have the same rules, so they are one component, called after what they are and not after what one says.
    assert!(all.contains("function Tile(") && all.matches("@scope").count() == 1, "{all}");
    assert_eq!((all.matches("transform:").count(), all.contains("scale(calc(1 / 2))")), (1, true), "{all}");
    assert_eq!(absent, ["Segoe WP"]);
    assert!(all.contains("Inter, sans-serif") && files.iter().any(|f| f.path == "public/fonts/inter-latin.woff2"), "{all}")
}

/// A control that becomes another of its variants still does once exported from the app: its variants are drawn on an
/// artboard of their own, which is no page of the site.
#[test]
fn a_control_keeps_its_variants_once_exported_from_the_app() {
    let d = design();
    let all: Vec<Root> = ["home", "next"].iter().map(|i| Root { id: at(&d, i), rect: [0.0, 0.0, 800.0, 900.0] }).collect();
    let (away, roots) = crate::Excerpt::of(&d, &all).unwrap().open();
    let (files, _) = make_site(&away, &roots, &|_| None, &named("Shop"), Target::React).unwrap();
    let code: String = files.iter().filter(|f| f.path.starts_with("src/")).map(|f| String::from_utf8_lossy(&f.bytes)).collect();
    assert!(code.contains("data-turns=") && code.contains("data-variant=") && code.contains("state-hover"), "{code}");
    assert_eq!(files.iter().filter(|f| f.path.starts_with("src/routes/") && !f.path.contains("__root")).count(), 2)
}

/// An instance says the rules of its component in the words of that one: they are about it too.
#[test]
fn an_instance_has_the_rules_its_component_was_written_with() {
    let mut d = Doc::new();
    let card = r#"<div data-kalka-id="card" data-kalka-name="Card" data-kalka-type="component" class="card"><style>@scope ([data-kalka-id="card"]) { .card h2 { color: red } }</style><h2 data-kalka-id="t">One</h2></div>"#;
    let (body, _) = d.read_page(&format!(r#"<body><div data-kalka-id="home" data-kalka-name="Home" style="width: 800px; height: 600px">{card}</div></body>"#));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
    let (home, c) = (at(&d, "home"), at(&d, "card"));
    let i = kalka_parts::insert_instance(&mut d, c, home, kalka_doc::NONE).unwrap();
    assert_eq!(d.scope_mark(i), Some("card"));
    let (away, roots) = crate::Excerpt::of(&d, &[crate::Root { id: home, rect: [0.0, 0.0, 800.0, 600.0] }]).unwrap().open();
    let (files, _) = make_site(&away, &roots, &|_| None, &named("Shop"), Target::Astro).unwrap();
    let all: String = files.iter().filter(|f| f.path.starts_with("src/")).map(|f| String::from_utf8_lossy(&f.bytes)).collect();
    let (rules, layers) = (all.matches("@scope ([data-scope").count(), all.matches("data-scope=\"").count());
    assert!(rules > 0 && (layers - rules >= 2 || all.matches("<Card").count() >= 2), "{all}")
}
