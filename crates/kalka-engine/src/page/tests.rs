use super::parse_packed;

fn parse(html: &str) -> String {
    let names = "data-kalka-type\0data-kalka-id\0data-kalka-children-of\0data-kalka-props\0FRAME\0TEXT\0VECTOR";
    let mut input = (names.len() as u32).to_le_bytes().to_vec();
    input.extend_from_slice(names.as_bytes());
    input.extend_from_slice(html.as_bytes());
    String::from_utf8(parse_packed(&input).unwrap()).unwrap()
}

#[test]
fn reads_layers_styles_and_kept_markup() {
    let page = parse(
        "<!doctype html><html><head><meta charset=\"utf-8\"><!-- note --></head>\
         <body><div data-kalka-id=\"1\" style=\"WIDTH: 10px; color: red !important; --Brand: x\">\
         <script>a < b</script><!-- kept --></div></body></html>",
    );
    assert!(page.contains(r#""inlineStyle":{"width":"10px","color":"red","--Brand":"x"}"#));
    assert!(page.contains(r#""html":"<script>a < b</script>""#));
    assert!(page.contains(r#""html":"<meta charset=\"utf-8\">""#));
    assert!(page.contains(r#""comments":[[1," note "]]"#));
    assert!(page.contains(r#""comments":[[1," kept "]]"#));
}

#[test]
fn keeps_template_contents_apart() {
    let page = parse(
        "<body><template data-kalka-children-of=\"1\"><div data-kalka-id=\"2\"></div></template></body>",
    );
    assert!(
        page.contains(r#""children":[],"content":{"children":[{"type":"element","tagName":"div""#)
    );
    assert!(!page.contains(r#""html":"<template"#));
}

#[test]
fn writes_svg_as_parse5_does() {
    let page = parse(
        "<body><svg viewbox=\"0 0 1 1\" xlink:href=\"a&quot;<\"><lineargradient/></svg></body>",
    );
    assert!(
        page.contains(r#""attrs":{"viewBox":"0 0 1 1","href":"a\"<"}"#),
        "{page}"
    );
    assert!(page.contains(
        r#""html":"<svg viewBox=\"0 0 1 1\" xlink:href=\"a&quot;<\"><linearGradient></linearGradient></svg>""#
    ), "{page}");
}

#[test]
fn style_text_matches_dom_css() {
    let page = parse(
        "<body><p style=\"a: url('x;y'); b:c /* d; */ ; e : f ! IMPORTANT ; g; :h; a: 2\"></p></body>",
    );
    assert!(
        page.contains(r#""inlineStyle":{"a":"2","b":"c","e":"f"}"#),
        "{page}"
    );
}

#[test]
fn hands_props_over_parsed_and_style_once() {
    let page = parse(
        "<body><div data-kalka-id=\"1\" style=\"width: 1px\" data-kalka-props='{\"a\":[1,\"x\\\"\"]}'></div>\
         <div data-kalka-id=\"2\" data-kalka-props='{not json'></div></body>",
    );
    assert!(
        page.contains(
            r#""attrs":{"data-kalka-id":"1"},"props":{"a":[1,"x\""]},"inlineStyle":{"width":"1px"}"#
        ),
        "{page}"
    );
    assert!(
        page.contains(r#""attrs":{"data-kalka-id":"2","data-kalka-props":"{not json"}"#),
        "{page}"
    );
}

#[test]
fn escapes_strings_as_json() {
    let page = parse("<body><p title=\"a&quot;b\\c\u{1}\td\u{e9}\"></p></body>");
    assert!(
        page.contains(r#""title":"a\"b\\c\u0001\td\u{e9}""#.replace("\\u{e9}", "\u{e9}").as_str()),
        "{page}"
    );
}
