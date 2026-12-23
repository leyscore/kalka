use super::css::{self, Item, Rule};
use super::{LetterStyle, NodeKind, Refusal, Source, Window};

const PAGE: &str = r#"<!doctype html>
<html lang="en">
<head>
  <style>
    :root { --ink: #14110f; } /* the brand */
    .btn { background: var(--ink); padding: 8px 16px }
    .btn:hover { opacity: .8; }
    @media (max-width: 600px) { .btn { width: 100%; } }
  </style>
</head>
<body>
  <!-- the way in -->
  <a class="btn" href="/buy?a=1&amp;b=2" data-track='go'>Buy &amp; go</a>
  <ul>
    <li>One
    <li>Two</li>
  </ul>
  <table><tr><td>1</table>
  <input type=email required>
  <svg viewBox="0 0 8 8"><path d="M0 0h8"/></svg>
</body>
</html>
"#;

fn id_of(source: &Source, wanted: &str, nth: usize) -> u32 {
    source
        .nodes()
        .iter()
        .filter(|node| matches!(&node.kind, NodeKind::Element { name, .. } if name == wanted))
        .nth(nth)
        .expect(wanted)
        .id
}

fn written(source: &Source, wanted: &str, nth: usize) -> String {
    let index = source.index_of(id_of(source, wanted, nth)).unwrap();
    source.text()[source.nodes()[index].range.clone().expect("a range")].to_string()
}

fn rules(items: &[Item]) -> Vec<&Rule> {
    items
        .iter()
        .filter_map(|item| match item {
            Item::Rule(rule) => Some(rule),
            Item::Declaration(_) => None,
        })
        .collect()
}

/// The rule with this selector, its block placed in the whole text.
fn block(source: &Source, selector: &str) -> std::ops::Range<usize> {
    let sheet = source.sheets()[0].clone();
    let text = &source.text()[sheet.clone()];
    let items = css::sheet(text);
    let found = rules(&items)
        .into_iter()
        .find(|rule| &text[rule.prelude.clone()] == selector)
        .and_then(|rule| rule.block.clone())
        .expect(selector);
    sheet.start + found.start..sheet.start + found.end
}

#[test]
fn elements_know_their_place_in_the_text() {
    let source = Source::new(PAGE);
    assert_eq!(source.text(), PAGE);
    assert_eq!(
        written(&source, "a", 0),
        r#"<a class="btn" href="/buy?a=1&amp;b=2" data-track='go'>Buy &amp; go</a>"#
    );
    assert_eq!(written(&source, "li", 0), "<li>One\n    ");
    assert_eq!(written(&source, "li", 1), "<li>Two</li>");
    assert_eq!(written(&source, "td", 0), "<td>1");
    assert_eq!(written(&source, "input", 0), "<input type=email required>");
    assert_eq!(written(&source, "path", 0), r#"<path d="M0 0h8"/>"#);
    // The browser adds a `<tbody>`, which no text says.
    let tbody = source.index_of(id_of(&source, "tbody", 0)).unwrap();
    assert_eq!(source.nodes()[tbody].range, None);
    let link = id_of(&source, "a", 0);
    assert_eq!(source.attribute(link, "href").unwrap(), "/buy?a=1&b=2");
}

#[test]
fn markup_that_is_only_text_stays_text() {
    let text = "<p title='a > b'>1 < 2 <3 </p ><textarea><b>x</textarea><script>if(a<b)'</p>'</script><b>y";
    let source = Source::new(text);
    assert_eq!(written(&source, "p", 0), "<p title='a > b'>1 < 2 <3 </p >");
    assert_eq!(written(&source, "textarea", 0), "<textarea><b>x</textarea>");
    assert_eq!(
        written(&source, "script", 0),
        "<script>if(a<b)'</p>'</script>"
    );
    assert_eq!(written(&source, "b", 0), "<b>y");
}

#[test]
fn a_style_sheet_is_read_with_its_nested_and_grouped_rules() {
    let text = "@import url(a;b.css);.a{color:red;&:hover{top:0}--x:{a:b};background:url(\"}\") !important}\
                @media (x){.b{left:0}}@font-face{font-family:\"A;B\"}";
    let items = css::sheet(text);
    let rules = rules(&items);
    let heads: Vec<&str> = rules
        .iter()
        .map(|rule| &text[rule.prelude.clone()])
        .collect();
    assert_eq!(
        heads,
        ["@import url(a;b.css)", ".a", "@media (x)", "@font-face"]
    );
    let said = |items: &[Item]| -> Vec<String> {
        items
            .iter()
            .map(|item| match item {
                Item::Rule(rule) => text[rule.prelude.clone()].to_string(),
                Item::Declaration(d) => format!(
                    "{}={}{}",
                    &text[d.name.clone()],
                    &text[d.value.clone()],
                    if d.important { "!" } else { "" }
                ),
            })
            .collect()
    };
    assert_eq!(
        said(&rules[1].items),
        [
            "color=red",
            "&:hover",
            "--x={a:b}",
            "background=url(\"}\")!"
        ]
    );
    assert_eq!(said(&rules[2].items), [".b"]);
    assert_eq!(said(&rules[3].items), ["font-family=\"A;B\""]);
}

#[test]
fn an_edit_changes_only_its_own_characters() {
    let mut source = Source::new(PAGE);
    let link = id_of(&source, "a", 0);
    source.set_attribute(link, "href", Some("/a?x&y")).unwrap();
    source.set_attribute(link, "data-track", None).unwrap();
    source.set_attribute(link, "id", Some("buy")).unwrap();
    source
        .set_in_rule(block(&source, ".btn"), "background", Some("red"))
        .unwrap();
    source
        .set_in_rule(block(&source, ".btn"), "gap", Some("4px"))
        .unwrap();
    source
        .set_in_rule(block(&source, ".btn:hover"), "opacity", None)
        .unwrap();
    let expected = PAGE
        .replace("/buy?a=1&amp;b=2", "/a?x&amp;y")
        .replace(" data-track='go'", " id=\"buy\"")
        .replace(
            "background: var(--ink); padding: 8px 16px }",
            "background: red; padding: 8px 16px; gap: 4px }",
        )
        .replace("{ opacity: .8; }", "{ }");
    assert_eq!(source.text(), expected);
    assert_eq!(id_of(&source, "a", 0), link);
}

#[test]
fn a_style_attribute_changes_one_declaration_at_a_time() {
    let mut source = Source::new(r#"<p style="color:red;padding-left:4px;padding:8px">a</p>"#);
    let p = id_of(&source, "p", 0);
    source.set_style(p, "color", Some("blue")).unwrap();
    // The shorthand after it would undo a change made in place.
    source.set_style(p, "padding-left", Some("1px")).unwrap();
    source
        .set_style(p, "font-family", Some("\"A\", serif"))
        .unwrap();
    assert_eq!(
        source.text(),
        r#"<p style="color:blue;padding-left:4px;padding:8px;padding-left:1px;font-family:&quot;A&quot;, serif">a</p>"#
    );
    assert_eq!(
        source.set_style(p, "color", Some("red;top:0")),
        Err(Refusal::Misread)
    );
    let mut bare = Source::new("<p>a</p>");
    let p = id_of(&bare, "p", 0);
    bare.set_style(p, "color", Some("red")).unwrap();
    assert_eq!(bare.text(), "<p style=\"color: red;\">a</p>");
    bare.set_style(p, "color", None).unwrap();
    assert_eq!(bare.text(), "<p>a</p>");
}

#[test]
fn nodes_come_and_go_on_their_own_lines() {
    let mut source = Source::new("<ul>\n  <li>One</li>\n  <li>Two</li>\n</ul>\n");
    let (list, two) = (id_of(&source, "ul", 0), id_of(&source, "li", 1));
    source.insert(list, 9, "<li>Three</li>").unwrap();
    source.insert(list, 0, "<li>Zero</li>").unwrap();
    source.remove(id_of(&source, "li", 1)).unwrap();
    assert_eq!(
        source.text(),
        "<ul>\n  <li>Zero</li>\n  <li>Two</li>\n  <li>Three</li>\n</ul>\n"
    );
    assert_eq!(id_of(&source, "li", 1), two);
}

#[test]
fn an_edit_a_browser_would_read_otherwise_is_refused() {
    let text = "<p>One <b>two</b></p><style>a{}</style>";
    let mut source = Source::new(text);
    let p = id_of(&source, "p", 0);
    // A `<div>` ends the paragraph it is written in.
    assert_eq!(source.insert(p, 1, "<div>x</div>"), Err(Refusal::Misread));
    let index = source.index_of(id_of(&source, "style", 0)).unwrap();
    let css = source.nodes()[source.nodes()[index].children[0]].id;
    assert_eq!(
        source.set_text(css, "a{}</style><i>"),
        Err(Refusal::Misread)
    );
    assert_eq!(source.text(), text);
    let one = source.nodes()[source.index_of(p).unwrap() + 1].id;
    source.set_text(one, "1 < 2 & 3 ").unwrap();
    assert!(source.text().starts_with("<p>1 &lt; 2 &amp; 3 <b>"));
}

/// Broken pages made from pieces of real ones: whatever comes in, places stay within the text,
/// tags are where the nodes say, and a change to one element leaves the rest.
#[test]
fn any_text_keeps_its_places() {
    let pieces = [
        "<div class=a>",
        "</div>",
        "<p>",
        "</p>",
        "<b>",
        "</b>",
        "<a href='x>y'>",
        "</a>",
        "text",
        " ",
        "\n",
        "&amp",
        "é",
        "<table>",
        "<tr>",
        "<td>",
        "</table>",
        "<style>a{b:c}</style>",
        "<svg>",
        "<path/>",
        "</svg>",
        "<![CDATA[<b>]]>",
        "<!--c-->",
        "<!-->",
        "<",
        "</",
        "\"",
        "=",
        "<li>",
        "<ul>",
        "</ul>",
        "<template>",
        "</template>",
        "<select>",
        "<option>",
        "</select>",
        "<script>",
        "<!--",
        "</script>",
        "<br/>",
        "</br>",
        "<body id=b>",
        "<title>",
        "</title>",
        "<span>",
        "</span>",
        "<h1>",
        "</h2>",
        "{",
        "}",
        ";",
        "/*",
        "'",
        "\\",
        "url(",
        "9vh",
        "<i style='top:9vh;a:",
    ];
    let mut seed = 7u32;
    let mut next = |count: usize| {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (seed >> 8) as usize % count
    };
    let mut edited = 0;
    for _ in 0..6000 {
        let text: String = (0..next(14) + 1)
            .map(|_| pieces[next(pieces.len())])
            .collect();
        css::sheet(&text);
        css::block(&text);
        let mut source = Source::new(text.as_str());
        for node in source.nodes() {
            if let (NodeKind::Text(content), Some(range)) = (&node.kind, &node.range) {
                let said = &text[range.clone()];
                assert!(
                    said.contains('&') || content.starts_with(said) || said.contains("CDATA"),
                    "{text}: {content}"
                );
            }
            let NodeKind::Element { name, open, .. } = &node.kind else {
                continue;
            };
            if let (Some(open), Some(range)) = (open, &node.range) {
                assert!(open.end <= range.end && range.end <= text.len(), "{text}");
                let tag = text[open.start + 1..open.end].to_ascii_lowercase();
                assert!(tag.starts_with(&name.to_ascii_lowercase()), "{text}");
            }
        }
        let shown = Source::new(source.shown("k", &Window::tall(900.0)));
        let kinds = |source: &Source| -> Vec<_> {
            let nodes = source.nodes().iter();
            nodes
                .map(|node| (std::mem::discriminant(&node.kind), node.parent))
                .collect()
        };
        assert_eq!(kinds(&shown), kinds(&source), "{text}");
        let target = next(source.nodes().len());
        let id = source.nodes()[target].id;
        if source.set_attribute(id, "data-x", Some("1")).is_ok() {
            edited += 1;
            source.set_attribute(id, "data-x", None).unwrap();
            assert_eq!(source.text(), text);
        }
    }
    assert!(edited > 1000, "{edited}");
}

#[test]
fn the_shown_text_marks_elements_and_fixes_window_heights() {
    let source = Source::new(
        "<style>.a{min-height:100vh;height:calc(100dvh - 60px);margin:-10vh 0;width:50vw;--h:1.5VH;\
         background:url(100vh.png);content:'9vh'}@media(x){.vh{top:.5svh}}.b{inset:2vmin var(--9vh)}</style>\
         <p style=\"height:50vh\">100vh<br/><table><tr><td>é</table>",
    );
    assert_eq!(
        source.shown("k", &Window::tall(900.0)),
        "<style k=\"3\">.a{min-height:900px;height:calc(900px - 60px);margin:-90px 0;width:50vw;--h:13.5px;\
         background:url(100vh.png);content:'9vh'}@media(x){.vh{top:4.5px}}.b{inset:calc(2*min(1vw,9px)) var(--9vh)}</style>\
         <p k=\"6\" style=\"height:450px\">100vh<br k=\"8\"/><table k=\"9\"><tr k=\"11\"><td k=\"12\">é</table>"
    );
    let root = Source::new(
        "<style>html, body{height:100%}@media all{:root{min-height:50%}}main{height:100%}</style>",
    );
    assert_eq!(
        root.shown("k", &Window::tall(900.0)),
        "<style k=\"3\">html, body{height:900px}@media all{:root{min-height:450px}}main{height:100%}</style>"
    );
    for page in [PAGE, "<p", "<a b='", "<svg><style>a{b:1vh", "<b><p></b>x"] {
        let source = Source::new(page);
        let shown = Source::new(source.shown("k", &Window::tall(900.0)));
        assert_eq!(shown.nodes().len(), source.nodes().len(), "{page}");
    }
}

#[test]
fn edits_come_as_json() {
    let mut source = Source::new("<p class=a>One</p>");
    let id = id_of(&source, "p", 0);
    let mut edit = |request: String| source.edit(&request);
    let style = format!(r#"{{"op":"style","id":{id},"name":"color","value":"red"}}"#);
    assert_eq!(edit(style), Ok(Ok(())));
    let class = format!(r#"{{"op":"attribute","id":{id},"name":"class","value":null}}"#);
    assert_eq!(edit(class), Ok(Ok(())));
    let insert = format!(r#"{{"op":"insert","id":{id},"before":null,"html":"<b>2</b>"}}"#);
    assert_eq!(edit(insert), Ok(Ok(())));
    assert_eq!(
        edit(r#"{"op":"remove","id":999}"#.into()),
        Ok(Err(Refusal::NotFound))
    );
    assert!(edit(r#"{"op":"remove"}"#.into()).is_err());
    assert!(edit(r#"{"op":"fly","id":1}"#.into()).is_err());
    assert!(edit("no".into()).is_err());
    assert_eq!(source.text(), "<p style=\"color: red;\">One<b>2</b></p>");
}

/// The page after an element's words went from `was` to `now`.
fn retyped(html: &str, element: &str, was: &str, now: &str) -> Result<String, Refusal> {
    let mut source = Source::new(html);
    source.retype(id_of(&source, element, 0), was, now)?;
    Ok(source.text().to_string())
}

#[test]
fn typing_changes_the_letters_and_keeps_the_markup_among_them() {
    let page = "<p class=x>\n  Open <a class=\"y\" href=/z>every  day</a>, all &copy; year\n</p>";
    let was = "Open every day, all © year";
    let to = |now: &str| retyped(page, "p", was, now).unwrap();
    assert_eq!(
        to("Open every long day, all © year"),
        page.replace("every  day", "every long  day")
    );
    assert_eq!(
        to("Now open every day, all © year"),
        page.replace("Open", "Now open")
    );
    // Typed at the end of the link, it is in the link; past the comma, it is not.
    assert_eq!(
        to("Open every days, all © year"),
        page.replace("day<", "days<")
    );
    assert_eq!(
        to("Open, all © year"),
        "<p class=x>\n  Open, all &copy; year\n</p>"
    );
}

#[test]
fn a_link_whose_words_are_deleted_goes_with_them() {
    assert_eq!(
        retyped(
            "<p>Go <a href=/>here</a> now</p>",
            "p",
            "Go here now",
            "Go  now"
        )
        .unwrap(),
        "<p>Go  now</p>"
    );
}

#[test]
fn spaces_typed_side_by_side_all_show() {
    let twice = retyped("<p>a b</p>", "p", "a b", "a  b").unwrap();
    assert_eq!(twice, "<p>a &nbsp;b</p>");
    assert_eq!(
        retyped(&twice, "p", "a  b", "a  bc").unwrap(),
        "<p>a &nbsp;bc</p>"
    );
    let ended = retyped("<p>a\n</p>", "p", "a", "a ").unwrap();
    assert_eq!(retyped(&ended, "p", "a ", "a b").unwrap(), "<p>a b\n</p>");
}

#[test]
fn an_element_emptied_can_be_typed_in_again() {
    let mut source = Source::new("<p>One</p><p>Two</p>");
    let (first, second) = (id_of(&source, "p", 0), id_of(&source, "p", 1));
    source.retype(first, "One", "").unwrap();
    assert_eq!(source.text(), "<p></p><p>Two</p>");
    // Read again, each element is still told apart by the id it had.
    let ids: Vec<u32> = source.outline().map(|[id, ..]| id).collect();
    let mut again = Source::new(source.text());
    assert!(again.restore_ids(&ids));
    again.retype(first, "", "1 < 2").unwrap();
    again.retype(second, "Two", "Three").unwrap();
    assert_eq!(again.text(), "<p>1 &lt; 2</p><p>Three</p>");
    assert!(!Source::new("<p>").restore_ids(&ids));
}

#[test]
fn typing_is_refused_where_it_would_guess() {
    let page = "<p>One<br>Two</p>";
    assert_eq!(retyped(page, "p", "One Two", "One"), Err(Refusal::Misread));
    assert_eq!(
        retyped(page, "p", "One\nTwo", "OneTwo"),
        Err(Refusal::Misread)
    );
    assert_eq!(
        retyped(page, "p", "One\nTwo", "One\n\nTwo"),
        Err(Refusal::Misread)
    );
    assert_eq!(
        retyped(page, "p", "One\nTwo", "One\nTwos").unwrap(),
        "<p>One<br>Twos</p>"
    );
}

#[test]
fn the_content_of_an_element_is_written_again_and_nothing_around_it() {
    let mut source = Source::new("<ul><li>One<li><b>Two</b> <i>x</i></ul><p>After</p>");
    source
        .set_content(id_of(&source, "li", 1), "<em>2</em>")
        .unwrap();
    assert_eq!(source.text(), "<ul><li>One<li><em>2</em></ul><p>After</p>");
    let before = source.text().to_string();
    let result = source.set_content(id_of(&source, "li", 1), "</ul>");
    assert_eq!((result, source.text()), (Err(Refusal::Misread), &*before));
}

fn weight(value: &str, own: bool) -> [LetterStyle<'_>; 1] {
    [LetterStyle {
        name: "font-weight",
        value,
        own,
    }]
}

#[test]
fn styled_letters_get_a_span_and_the_markup_around_them_stays() {
    let page = "<p>Go <a class=\"y\" href=/>right here</a> &copy;</p>";
    let mut source = Source::new(page);
    let p = id_of(&source, "p", 0);
    let was = "Go right here ©";
    source.dress(p, was, 9..13, &weight("700", false)).unwrap();
    let bold = page.replace("here", "<span style=\"font-weight: 700\">here</span>");
    assert_eq!(source.text(), bold);
    source.dress(p, was, 9..13, &weight("800", false)).unwrap();
    assert_eq!(source.text(), bold.replace("700", "800"));

    let mut plain = Source::new("<p>One two</p>");
    let p = id_of(&plain, "p", 0);
    plain
        .dress(p, "One two", 4..7, &weight("700", false))
        .unwrap();
    plain
        .dress(p, "One two", 4..7, &weight("400", true))
        .unwrap();
    assert_eq!(plain.text(), "<p>One two</p>");
}

#[test]
fn an_element_moves_and_is_copied_as_it_is_written() {
    let page =
        "<main>\n  <!-- a -->\n  <p class=x>One &copy;</p>\n  <ul>\n    <li>Two\n  </ul>\n</main>";
    let mut source = Source::new(page);
    let (p, li, ul) = (
        id_of(&source, "p", 0),
        id_of(&source, "li", 0),
        id_of(&source, "ul", 0),
    );
    source.copy(p, id_of(&source, "main", 0), Some(li)).unwrap();
    assert_eq!(
        source.text().matches("<p class=x>One &copy;</p>").count(),
        2
    );
    assert!(source.text().find("<ul>") > source.text().rfind("<p class"));
    assert_ne!(id_of(&source, "p", 1), p);

    source.relocate(p, ul, Some(li)).unwrap();
    assert_eq!(
        source.text(),
        "<main>\n  <!-- a -->\n  <p class=x>One &copy;</p>\n  <ul>\n    <p class=x>One &copy;</p>\n    <li>Two\n  </ul>\n</main>"
    );
    assert_eq!(id_of(&source, "p", 1), p);
    assert_eq!(id_of(&source, "li", 0), li);
    let main = id_of(&source, "main", 0);
    source.relocate(p, main, None).unwrap();
    assert!(source
        .text()
        .ends_with("</ul>\n  <p class=x>One &copy;</p>\n</main>"));
    assert_eq!(id_of(&source, "p", 1), p);
    // Into itself is nowhere.
    assert_eq!(source.relocate(ul, li, None), Err(Refusal::NotFound));
}

#[test]
fn an_element_written_again_keeps_the_ids_of_what_is_still_there() {
    let page = "<style>p { color: red }</style>\n<main><section class=a><h1>One</h1><p>Two</p><p>Three</p></section><p>Out</p></main>";
    let mut source = Source::new(page);
    let (section, title, two, three) = (
        id_of(&source, "section", 0),
        id_of(&source, "h1", 0),
        id_of(&source, "p", 0),
        id_of(&source, "p", 1),
    );
    assert_eq!(
        source.marked(section, "data-e").unwrap(),
        format!("<section data-e=\"{section}\" class=a><h1 data-e=\"{title}\">One</h1><p data-e=\"{two}\">Two</p><p data-e=\"{three}\">Three</p></section>")
    );
    source
        .replace(
            section,
            "<section class=b><p>Three</p><h1>Uno</h1><p>New</p><hr></section>",
        )
        .unwrap();
    assert_eq!(id_of(&source, "section", 0), section);
    assert_eq!(id_of(&source, "p", 0), three);
    assert_eq!(id_of(&source, "h1", 0), title);
    assert_eq!(id_of(&source, "p", 1), two);
    assert!(id_of(&source, "hr", 0) > three);

    // What would swallow the rest of the page is refused.
    let before = source.text().to_string();
    assert_eq!(
        source.replace(section, "<section><!-- "),
        Err(Refusal::Misread)
    );
    assert_eq!(source.text(), before);

    let document = source.nodes()[0].id;
    let page = source.text().replace("color: red", "color: blue");
    source.replace(document, &page).unwrap();
    assert_eq!(source.text(), page);
    assert_eq!(id_of(&source, "h1", 0), title);
}

#[test]
fn a_page_shown_in_another_window_keeps_its_own() {
    let page = "<style>h1 { width: 50vw; margin: 2rem; gap: min(10vmin, 3em) }</style><h1>a</h1>";
    let window = Window {
        height: 900.0,
        width: Some(400.0),
        rem: Some(10.0),
    };
    assert_eq!(
        Source::new(page).shown("k", &window),
        "<style k=\"3\">h1 { width: 200px; margin: 20px; gap: min(40px, 3em) }</style><h1 k=\"6\">a</h1>"
    );
}

#[test]
fn a_text_beside_elements_is_typed_in_moved_and_wrapped() {
    let mut source = Source::new("<p><i>a</i> loose &amp; free <b>c</b></p>");
    let text = |source: &Source| source.outline().filter(|node| node[2] == 3).nth(1).unwrap()[0];
    let id = text(&source);
    source.retype(id, "loose & free", "loose & easy").unwrap();
    assert_eq!(source.text(), "<p><i>a</i> loose &amp; easy <b>c</b></p>");
    assert_eq!(text(&source), id);
    source.wrap(id).unwrap();
    assert_eq!(
        source.text(),
        "<p><i>a</i> <span>loose &amp; easy</span> <b>c</b></p>"
    );
    let mut source = Source::new("<ul>\n  <li>a</li>\n  one\n</ul><p><b>two</b></p>");
    let id = text(&source);
    let p = id_of(&source, "p", 0);
    source.relocate(id, p, None).unwrap();
    let parent = source.nodes()[source.index_of(id).unwrap()].parent.unwrap();
    assert_eq!(source.nodes()[parent].id, p);
}

#[test]
fn tells_what_an_element_and_all_in_it_are() {
    let source = Source::new("<table><!-- unsaid --><tr><td class='a &amp; b'>1</table>");
    let table = id_of(&source, "table", 0);
    let told = source.tell(table, false);
    assert!(told.contains(r#""name":"tbody""#), "{told}");
    assert!(told.contains(r#""written":false"#), "{told}");
    assert!(told.contains(r#"{"class":"a & b"}"#), "{told}");
    assert!(told.contains(r#""text":"1""#), "{told}");
    assert!(!told.contains("unsaid"), "{told}");
    assert!(!source.tell(table, true).contains("tbody"));
    assert_eq!(source.tell(999, false), "[]");
}

#[test]
fn writes_a_switch_as_its_name_alone() {
    let mut source = Source::new("<input type=checkbox><img src=a>");
    let (input, img) = (id_of(&source, "input", 0), id_of(&source, "img", 0));
    source.set_attribute(input, "checked", Some("")).unwrap();
    source.set_attribute(img, "alt", Some("")).unwrap();
    assert_eq!(
        source.text(),
        "<input type=checkbox checked><img src=a alt=\"\">"
    );
    source.set_attribute(input, "checked", None).unwrap();
    assert!(source.text().starts_with("<input type=checkbox><"));
}

#[test]
fn rules_are_told_with_what_is_around_them() {
    let source = Source::new(
        "<style>@import 'a.css'; .a { color: red !important; &:hover { opacity: .5 } }</style>\
         <style>@media (width < 9px) { .a::before { content: '}' } }</style>",
    );
    assert_eq!(
        source.rules(),
        concat!(
            r#"[{"selector":".a","around":[],"declarations":[{"name":"color","value":"red","important":true}],"unread":[]},"#,
            r#"{"selector":"&:hover","around":[".a"],"declarations":[{"name":"opacity","value":".5","important":false}],"unread":[]},"#,
            r#"{"selector":"@media (width < 9px)","around":[],"declarations":[],"min":null,"max":8.98},"#,
            r#"{"selector":".a::before","around":["@media (width < 9px)"],"declarations":[{"name":"content","value":"'}'","important":false}],"unread":[]}]"#
        )
    );
}

#[test]
fn a_rule_changes_in_place_and_a_new_one_goes_after_it() {
    let mut source = Source::new(PAGE);
    // `:root`, `.btn`, `.btn:hover`, `@media`, and `.btn` in it.
    source.set_rule(2, "opacity", Some(".6")).unwrap();
    source.set_rule(4, "width", None).unwrap();
    source.set_rule(4, "padding", Some("4px")).unwrap();
    source
        .add_rule(2, ".btn:focus", "outline", "2px solid")
        .unwrap();
    // After a rule, past those nested in it.
    source.add_rule(4, ".late", "gap", "0").unwrap();
    let text = PAGE
        .replace(
            ".btn:hover { opacity: .8; }\n",
            ".btn:hover { opacity: .6; }\n    .btn:focus { outline: 2px solid; }\n",
        )
        .replace(
            "{ .btn { width: 100%; } }\n",
            "{ .btn { padding: 4px; } }\n    .late { gap: 0; }\n",
        );
    assert_eq!(source.text(), text);
    assert_eq!(source.set_rule(99, "gap", None), Err(Refusal::NotFound));
    for selector in [".a { } .b", ".a, /*", "</style><p>"] {
        assert_eq!(
            source.add_rule(1, selector, "gap", "0"),
            Err(Refusal::Misread)
        );
    }
    assert_eq!(
        source.add_rule(1, ".a", "gap", "0; } .b { top: 0"),
        Err(Refusal::Misread)
    );
    assert_eq!(source.text(), text);
}

#[test]
fn an_element_styled_in_place_is_what_reading_the_page_again_gives() {
    let page = PAGE
        .replace("<ul>", "<ul title='é' style=\"color: red; margin: 0\">")
        .replace("<li>One", "<li style=top:0>One");
    let mut source = Source::new(page);
    let ids: Vec<u32> = source.nodes().iter().map(|node| node.id).collect();
    let steps = [
        ("ul", 0, "color", Some("blue")),
        ("ul", 0, "background", Some("url(\"a&b.png\")")),
        ("ul", 0, "margin", None),
        ("li", 0, "left", Some("4px")),
        ("li", 1, "width", Some("10px")),
        ("li", 1, "width", None),
        ("input", 0, "width", Some("50%")),
        ("path", 0, "fill", Some("red")),
        ("td", 0, "color", Some("red")),
        ("a", 0, "color", Some("red")),
        ("ul", 0, "color", None),
        ("ul", 0, "background", None),
    ];
    for (name, nth, property, value) in steps {
        let id = id_of(&source, name, nth);
        source.set_style(id, property, value).expect(name);
        let mut again = Source::new(source.text());
        assert!(again.restore_ids(&ids));
        assert_eq!(source.nodes(), again.nodes(), "{name} {property}");
    }
    assert!(!source.text().contains("<ul title='é' style"));
}
