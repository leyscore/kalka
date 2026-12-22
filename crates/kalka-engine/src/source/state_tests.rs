use super::states::NewState;
use super::{NodeKind, Refusal, Source};

const PAGE: &str = r#"<!doctype html>
<html>
<head>
  <style>
    .btn { background: black; padding: 8px }
    .btn:hover, .btn:focus-visible { background: #333; }
    .card:hover .btn { color: red; }
    .btn::after { content: "→"; }
    @media (max-width: 600px) {
      .btn { width: 100%; }
    }
  </style>
</head>
<body>
  <div class="card"><a class="btn" href="/">Buy</a></div>
  <a class="btn" style="background: blue">Sell</a>
  <p>Text</p>
</body>
</html>
"#;

fn id_of(source: &Source, wanted: &str, nth: usize) -> u32 {
    source
        .nodes()
        .iter()
        .filter(|node| matches!(&node.kind, NodeKind::Element { name, .. } if name == wanted))
        .nth(nth)
        .unwrap()
        .id
}

fn state<'a>(name: &'a str) -> NewState<'a> {
    NewState {
        media: None,
        state: Some(name),
        pseudo: None,
    }
}

/// Which of an element's states a page's rules are for: `hover`, `media`, `after`.
fn told(css: &str, body: &str, tag: &str) -> Vec<String> {
    let source = Source::new(format!("<style>{css}</style>{body}"));
    let json = source.states(id_of(&source, tag, 0)).unwrap();
    let names = ["hover", "focus", "active", "checked", "before", "after"];
    json.split("{\"rule\":")
        .skip(1)
        .map(|rule| {
            let rule = rule.split("\"declarations\"").next().unwrap();
            let mut told: Vec<&str> = names
                .into_iter()
                .filter(|name| rule.contains(&format!("\"{name}\"")))
                .collect();
            if rule.contains("\"text\"") {
                told.push("media");
            }
            told.join(" ")
        })
        .collect()
}

#[test]
fn an_elements_states_are_told_with_what_they_take() {
    let source = Source::new(PAGE);
    let (card, link) = (id_of(&source, "div", 0), id_of(&source, "a", 0));
    let states = source.states(link).unwrap();
    let hovered = format!(r#""states":[{{"name":"hover","element":{card}}}]"#);
    assert!(states.contains(&hovered), "{states}");
    assert!(states.contains(r#""part":1,"parts":2,"media":[],"states":[{"name":"focus-visible""#));
    assert!(
        states.contains(r#""media":[{"text":"@media (max-width: 600px)","min":null,"max":600}]"#)
    );
    assert!(states.contains(r#""pseudo":"after","reach":2"#));
    // What it is at rest is not a state.
    assert!(!states.contains("padding"));
    assert_eq!(source.states(id_of(&source, "p", 0)).unwrap(), "[]");
    assert_eq!(source.states(9999), None);
}

#[test]
fn selectors_match_as_a_browser_has_them() {
    let nav = "<nav><a class='md:x' href='/'>A</a><a data-on='yes no'>B</a></nav>";
    for css in [
        "a:hover{top:0}",
        "nav > a:first-child:hover{top:0}",
        ".md\\:x:hover{top:0}",
        "a { &:hover { top: 0 } }",
        ":hover > a:not(.b, :hover){top:0}",
        "nav a:nth-child(2n + 1):is(a:hover, b){top:0}",
        "a:not([data-on~=yes]):hover{top:0}",
        "@layer base { @supports (top: 0) { a:hover { top: 0 } } }",
        "@media (hover: hover) { a:hover { top: 0 } }",
    ] {
        assert_eq!(told(css, nav, "a"), ["hover"], "{css}");
    }
    for css in [
        "a:last-child:hover{top:0}",
        "nav + a:hover{top:0}",
        "b a:hover{top:0}",
        "a:hover::marker{top:0}",
        "a:has(b):hover{top:0}",
        "a:is(a:hover, a){top:0}",
        "@keyframes a { from { top: 0 } }",
        "@starting-style { a:hover { top: 0 } }",
    ] {
        assert_eq!(told(css, nav, "a"), [""; 0], "{css}");
    }
    let nested = "nav { a { @media print { top: 0 } &::before { top: 0 } } }";
    assert_eq!(told(nested, nav, "a"), ["media", "before"]);
    assert_eq!(
        told("input:checked{top:0}", "<input>", "input"),
        ["checked"]
    );
    assert_eq!(
        told("input:checked{top:0}", "<input checked>", "input"),
        [""; 0]
    );
}

#[test]
fn a_state_wins_over_what_the_element_is_at_rest() {
    let mut source = Source::new(PAGE);
    let (first, second) = (id_of(&source, "a", 0), id_of(&source, "a", 1));
    source.say(first, 1, "background", Some("#444")).unwrap();
    assert_eq!(source.text(), PAGE.replace("#333", "#444"));
    // The second link paints itself, which hides what a rule says without `!important`.
    source
        .say(second, 1, "background-color", Some("red"))
        .unwrap();
    let text = PAGE.replace("#333;", "#444; background-color: red !important;");
    assert_eq!(source.text(), text);
}

#[test]
fn an_element_painted_anew_keeps_its_states() {
    let mut source = Source::new(PAGE);
    let link = id_of(&source, "a", 0);
    source.outrank(link, "background-color", 1440.0).unwrap();
    source.outrank(link, "width", 1440.0).unwrap();
    source.outrank(link, "padding", 1440.0).unwrap();
    let text = PAGE
        .replace("#333", "#333 !important")
        .replace("100%", "100% !important");
    assert_eq!(source.text(), text);
    // In a narrow window the page shows that width, which the one given then replaces.
    let mut source = Source::new(PAGE);
    source.outrank(link, "width", 390.0).unwrap();
    assert_eq!(source.text(), PAGE);
}

#[test]
fn a_new_state_styles_one_element() {
    let mut source = Source::new(PAGE);
    let (link, text) = (id_of(&source, "a", 0), id_of(&source, "p", 0));
    source
        .add_state(link, &state("active"), "opacity", ".5")
        .unwrap();
    source
        .add_state(text, &state("hover"), "color", "red")
        .unwrap();
    let narrow = NewState {
        media: Some("(max-width:600px)"),
        state: None,
        pseudo: Some("before"),
    };
    source.add_state(text, &narrow, "color", "red").unwrap();
    let expected = PAGE
        .replace("<a class=\"btn\" href", "<a class=\"btn btn-2\" href")
        .replace("<p>", "<p class=\"p-2\">")
        .replace(
            "width: 100%; }\n    }\n",
            "width: 100%; }\n      .p-2::before { content: \"\"; color: red; }\n    }\n    \
             .btn-2:active { opacity: .5; }\n    .p-2:hover { color: red; }\n",
        );
    assert_eq!(source.text(), expected);
    for (wrong, value) in [
        ("hover{} b", "0"),
        ("hover", "0} b{top:0"),
        ("hover", "</style>"),
    ] {
        assert_eq!(
            source.add_state(text, &state(wrong), "top", value),
            Err(Refusal::Misread)
        );
    }
    assert_eq!(source.text(), expected);
}

#[test]
fn a_new_window_gets_its_media_and_a_page_without_styles_a_sheet() {
    let narrow = NewState {
        media: Some("(max-width: 600px)"),
        state: None,
        pseudo: None,
    };
    for (page, expected) in [
        ("<p id=\"a:b\">x</p>", "<style>\n@media (max-width: 600px) {\n  #a\\:b { top: 0; }\n}\n</style>\n<p id=\"a:b\">x</p>"),
        (
            "<html><head><title>t</title></head><body><p id=x>x</p></body></html>",
            "<html><head><title>t</title><style>\n@media (max-width: 600px) {\n  #x { top: 0; }\n}\n</style>\n</head><body><p id=x>x</p></body></html>",
        ),
        (
            "<body><p id=x style='top: 1px'>x</p></body>",
            "<style>\n@media (max-width: 600px) {\n  #x { top: 0 !important; }\n}\n</style>\n<body><p id=x style='top: 1px'>x</p></body>",
        ),
    ] {
        let mut source = Source::new(page);
        let id = id_of(&source, "p", 0);
        source.add_state(id, &narrow, "top", "0").unwrap();
        assert_eq!(source.text(), expected);
        assert_eq!(source.nodes()[source.index_of(id).unwrap()].id, id);
        // The next one goes in the same `@media`.
        source.add_state(id, &narrow, "left", "0").unwrap();
        assert_eq!(source.text().matches("@media").count(), 1);
    }
}

#[test]
fn a_rule_goes_with_what_only_it_was_in() {
    let mut source = Source::new(PAGE);
    source.remove_rule(5, 0).unwrap();
    source.remove_rule(1, 0).unwrap();
    let text = PAGE
        .replace(
            "\n    @media (max-width: 600px) {\n      .btn { width: 100%; }\n    }",
            "",
        )
        .replace(".btn:hover, ", "");
    assert_eq!(source.text(), text);
    source.remove_rule(1, 0).unwrap();
    let text = text.replace("\n    .btn:focus-visible { background: #333; }", "");
    assert_eq!(source.text(), text);
    assert_eq!(source.remove_rule(9, 0), Err(Refusal::NotFound));
}

#[test]
fn a_rule_with_others_in_it_only_loses_what_it_says() {
    let css = "a:hover { top: 0; b { left: 0 } }";
    let mut source = Source::new(format!("<style>{css}</style><a><b>x</b></a>"));
    source.remove_rule(0, 0).unwrap();
    assert_eq!(
        source.text(),
        "<style>a:hover { b { left: 0 } }</style><a><b>x</b></a>"
    );
}
