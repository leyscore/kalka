// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What goes to the clipboard of Webflow and what comes from it. The words of Webflow are those seen in elements copied
//! from its Designer.
use kalka_sites::webflow::clip::{Copied, Miss, Online, from_webflow, to_webflow};
use serde_json::{Value as Json, json};

const PAGE: &str = r##"<!DOCTYPE html><html><head><title>T</title><style>
:root { --ink: #102030; --gap: calc(var(--unit) * 2); --unit: 8px }
body { margin: 0; font-family: Inter, sans-serif; color: var(--ink) }
:where(h1, p) { margin: 0 }
.hero { display: grid; gap: var(--gap); padding: 10px 20px; background: url("a.png") center / cover no-repeat #fff; border: 1px solid rgba(0, 0, 0, 0.1) }
.hero::before { content: "x" }
.title { font: 600 40px/1.1 "Inter", sans-serif; color: var(--none, red) }
.card, .card.two { border-radius: 4px 8px; aspect-ratio: 1 }
.button { color: #fff; transition: opacity 0.2s }
.button:hover { opacity: 0.8 } .button:active { opacity: 0.5 } .button:focus { color: red }
.hero:hover .title { color: blue }
@media (max-width: 1000px) { .title { font-size: 30px } }
@media (max-width: 500px) { .title { font-size: 20px } .hero { display: flex } }
@media (min-width: 2000px) { .title { font-size: 99px } }
</style></head><body><script>bad()</script>
<section class="hero" id="top" data-x="1" data-kalka-id="k" onclick="bad()">
  <h1 class="title">Hello &amp; <strong>you</strong>, all<br>of you</h1>
  loose words
  <div class="card">One</div> <div class="card">Two</div>
  <a class="button" href="https://a.b/?a=1&amp;b=2" target="_blank">Go</a>
  <a href="javascript:x"><div>Box</div></a>
  <img src="b.png" alt="A &quot;b&quot;" width="40"><img src="gone.png">
  <svg viewBox="0 0 1 1" data-kalka-id="s"><path fill="var(--ink)" d="M0 0"/></svg>
  <svg><script>x</script></svg>
  <ol><li>a</li></ol><button type="button" onclick="x">Press</button>
  <p hidden>Not there</p><p style="white-space: pre-wrap">a
 b</p>
</section></body></html>"##;
fn online(a: &str) -> Option<Online> {
    (a != "gone.png").then(|| Online { address: format!("https://cdn/{a}"), id: format!("id-{a}") })
}
fn nodes(c: &Copied) -> (Json, Vec<Json>, Vec<Json>) {
    let v: Json = serde_json::from_str(&c.text).unwrap();
    let list = |n: &str| v["payload"][n].as_array().unwrap().clone();
    (v.clone(), list("nodes"), list("styles"))
}

// What the real Designer showed: several elements that nothing holds stop it, a list had its marks back, a drawing sat
// too high in its box.
#[test]
fn what_the_designer_gets_wrong_is_said_to_it() {
    let c = to_webflow(
        r#"<style>ul { list-style: none } ol { list-style: square inside url(a.png) } .i { width: 20px; margin: 4px }</style><header>A</header>
        <ul><li>a</li></ul><ol><li style="list-style-type: disc">b</li></ol>
        <p>Go <svg class="i" width="9" style='margin:3px;stroke:red;fill:blue' viewBox="0 0 1 1"><path d="M0 0"/></svg></p><footer>B</footer>"#,
        &online,
    );
    let (_, all, styles) = nodes(&c);
    let held: Vec<&str> = all.iter().flat_map(|n| n["children"].as_array().into_iter().flatten()).filter_map(Json::as_str).collect();
    let alone: Vec<&Json> = all.iter().filter(|n| !held.contains(&n["_id"].as_str().unwrap())).collect();
    assert_eq!((alone.len(), &alone[0]["_id"], &alone[0]["type"], alone[0]["children"].as_array().unwrap().len()), (1, &all[0]["_id"], &json!("Block"), 5));
    let less = |k: &str, tag: &str| {
        let n = all.iter().find(|n| n["type"] == k && n["tag"] == tag && n["classes"][0].is_string()).unwrap();
        styles.iter().find(|s| s["_id"] == n["classes"][0]).unwrap()["styleLess"].as_str().unwrap().to_string()
    };
    assert!(less("List", "ul").contains("list-style-type: none;"));
    assert!(less("List", "ol").contains("list-style-position: inside; list-style-type: square;"), "{}", less("List", "ol"));
    assert!(less("ListItem", "li").contains("list-style-type: disc;"));
    let svg = all.iter().find(|n| n["type"] == "HtmlEmbed").unwrap();
    assert_eq!(svg["v"], "<svg style=\"display:block;width:100%;stroke:red\" class=\"i\" width=\"9\" viewBox=\"0 0 1 1\"><path d=\"M0 0\"/></svg>");
    let look = less("HtmlEmbed", "div");
    for w in ["display: inline-block;", "width: 20px;", "margin-top: 3px;", "fill: blue;"] {
        assert!(look.contains(w), "{w} in {look}")
    }
    // Its box is not one more at each trip.
    let back = from_webflow(&c.text, &|_| None).unwrap().text;
    assert!(back.contains("<svg style=\"") && back.contains("width: 20px") && back.contains("; stroke: red\" class=\"i\" width=\"9\"") && !back.contains("100%"), "{back}");
    // One alone needs nothing around it.
    assert_eq!(nodes(&to_webflow("<p>a</p>", &online)).1[0]["type"], "Paragraph");
}

#[test]
fn a_page_is_said_in_the_words_of_webflow() {
    let c = to_webflow(PAGE, &online);
    let (v, all, styles) = nodes(&c);
    assert_eq!((&v["type"], &v["payload"]["ix2"]["events"]), (&json!("@webflow/XscpData"), &json!([])));
    let by = |k: &str, tag: &str| all.iter().find(|n| n["type"] == k && n["tag"] == tag).unwrap_or_else(|| panic!("{k} {tag} {all:#?}"));
    let style = |n: &Json| styles.iter().find(|s| s["_id"] == n["classes"][0]).unwrap().clone();
    let less = |s: &Json| s["styleLess"].as_str().unwrap().to_string();
    let hero = &all[0];
    assert_eq!((&hero["type"], &hero["tag"], &hero["data"]["text"], &hero["data"]["attr"]["id"], &hero["data"]["xattr"]), (&json!("Block"), &json!("section"), &json!(false), &json!("top"), &json!([{ "name": "data-x", "value": "1" }])));
    let s = style(hero);
    for w in ["row-gap: calc(8px * 2);", "padding-left: 20px;", "padding-top: 10px;", "background-image: url(\"https://cdn/a.png\");", "background-size: cover;", "background-position: center;", "background-color: #fff;", "border-top-color: rgba(0, 0, 0, 0.1);", "grid-template-rows: auto;", "color: #102030;", "font-family: Inter, sans-serif;", "font-size: 16px;"] {
        assert!(less(&s).contains(w), "{w} in {s:#}");
    }
    assert!(!v.to_string().contains("var(") && !v.to_string().contains("bad()") && !v.to_string().contains("kalka-id") && !v.to_string().contains("Not there"));
    assert_eq!(s["variants"], json!({ "tiny": { "styleLess": "display: flex; grid-template-rows: unset;" } }));
    let title = style(by("Heading", "h1"));
    for w in ["font-size: 40px;", "line-height: 1.1;", "font-weight: 600;", "margin-top: 0;", "color: red;"] {
        assert!(less(&title).contains(w), "{w} in {title:#}");
    }
    assert_eq!((title["name"].as_str(), &title["variants"]), (Some("title"), &json!({ "medium": { "styleLess": "font-size: 30px;" }, "tiny": { "styleLess": "font-size: 20px;" } })));
    let button = by("Link", "a");
    assert_eq!(button["data"]["link"], json!({ "mode": "external", "url": "https://a.b/?a=1&b=2", "target": "_blank" }));
    assert_eq!(style(button)["variants"], json!({ "main_hover": { "styleLess": "opacity: 0.8;" }, "main_active": { "styleLess": "opacity: 0.5;" } }));
    // Two of the same look have one class.
    let cards: Vec<&Json> = all.iter().filter(|n| n["data"]["text"] == true && n["classes"].as_array().is_some_and(|c| !c.is_empty())).collect();
    assert_eq!(cards[0]["classes"], cards[1]["classes"]);
    let words = |n: &Json| -> Vec<String> { n["children"].as_array().unwrap().iter().filter_map(|c| all.iter().find(|n| n["_id"] == *c)).map(|n| n["v"].as_str().unwrap_or(n["type"].as_str().unwrap_or("?")).to_string()).collect() };
    assert_eq!(words(by("Heading", "h1")), ["Hello & ", "Strong", ", all", "LineBreak", "of you"]);
    let loose = all.iter().find(|n| n["v"].as_str().is_some_and(|v| v.contains("loose"))).unwrap();
    assert!(all.iter().any(|n| n["data"]["text"] == true && n["children"] == json!([loose["_id"]])));
    let img = by("Image", "img");
    assert_eq!((&img["data"]["attr"]["src"], &img["data"]["attr"]["alt"], &img["data"]["attr"]["width"], &img["data"]["img"]["id"]), (&json!("https://cdn/b.png"), &json!("A \"b\""), &json!("40"), &json!("id-b.png")));
    let svg = by("HtmlEmbed", "div");
    assert_eq!(svg["v"], "<svg style=\"display:block\" viewBox=\"0 0 1 1\"><path fill=\"#102030\" d=\"M0 0\"/></svg>");
    assert_eq!(by("DOM", "button")["data"]["attributes"], json!([{ "name": "type", "value": "button" }]));
    assert_eq!(by("List", "ol")["data"]["list"]["type"], "ordered");
    assert!(all.iter().any(|n| n["v"] == "a\n b"));
    // Every number is one that is there, and there once.
    let ids: std::collections::BTreeSet<&str> = all.iter().chain(&styles).map(|n| n["_id"].as_str().unwrap()).collect();
    assert_eq!(ids.len(), all.len() + styles.len());
    assert!(all.iter().flat_map(|n| n["children"].as_array().into_iter().flatten().chain(n["classes"].as_array().into_iter().flatten())).all(|c| ids.contains(c.as_str().unwrap())));
    let missed: Vec<_> = c.missed.into_iter().collect();
    assert_eq!(missed, [(Miss::Picture, 1), (Miss::Style, 2), (Miss::State, 1), (Miss::Drawn, 1), (Miss::Piece, 1)]);
    assert_eq!(to_webflow("", &online), Copied::default());
}

#[test]
fn what_goes_there_comes_back_the_same() {
    let c = to_webflow(PAGE, &online);
    let back = from_webflow(&c.text, &|_| None).unwrap();
    let again = to_webflow(&back.text, &|_| None);
    let looks = |c: &Copied| {
        let (_, all, styles) = nodes(c);
        all.iter()
            .map(|n| {
                let mut less: Vec<String> = styles.iter().find(|s| s["_id"] == n["classes"][0]).and_then(|s| s["styleLess"].as_str()).unwrap_or_default().split("; ").map(|l| l.trim_end_matches(';').to_string()).filter(|l| !l.is_empty()).collect();
                less.sort();
                (n["type"].clone(), n["tag"].clone(), n["v"].clone(), less)
            })
            .filter(|n| !(n.0 == "Block" && n.3.is_empty()))
            .collect::<Vec<_>>()
    };
    assert_eq!(looks(&again), looks(&c));
}

#[test]
fn what_was_copied_there_becomes_layers() {
    let less = "color: @var_variable-1; grid-row-gap: 4px; background-image: @img_a1; width: @raw<|min(10px, 20%)|>; margin-top: 3px; height: @var_gone;";
    let text = json!({ "type": "@webflow/XscpData", "payload": {
        "nodes": [
            { "_id": "1", "type": "Section", "tag": "section", "classes": ["s", "c"], "children": ["2", "4", "6", "7", "8", "1"], "data": { "tag": "section", "displayName": "", "attr": { "id": "x" }, "xattr": [{ "name": "onclick", "value": "bad()" }, { "name": "data-y", "value": "<\"" }] } },
            { "_id": "2", "type": "Heading", "tag": "h2", "classes": ["c"], "children": ["3"], "data": { "tag": "h2" } },
            { "_id": "3", "text": true, "v": "A <b> & c" },
            { "_id": "4", "type": "Link", "tag": "a", "classes": [], "children": [], "data": { "block": "inline", "link": { "mode": "external", "url": "javascript:bad()" } } },
            { "_id": "6", "type": "Image", "tag": "img", "classes": [], "children": [], "data": { "img": { "id": "a1" }, "attr": { "src": "", "alt": "__wf_reserved_inherit", "width": "auto" } } },
            { "_id": "7", "type": "HtmlEmbed", "tag": "div", "classes": [], "children": [], "v": "<script>bad()</script>", "data": {} },
            { "_id": "8", "type": "SliderWrapper", "tag": "div", "classes": [], "children": [], "data": {} },
        ],
        "styles": [
            { "_id": "s", "type": "class", "name": "Hero", "styleLess": less, "variants": { "medium": { "styleLess": "color: red;" }, "small": { "styleLess": "" } } },
            { "_id": "c", "type": "class", "name": "is-dark", "comb": "&", "styleLess": "margin-top: 5px;", "variants": {} },
        ],
        "assets": [{ "_id": "a1", "cdnUrl": "https://cdn/x.png" }], "ix2": { "events": [] } } })
    .to_string();
    let c = from_webflow(&text, &|v| (v == "variable-1").then(|| "#abcdef".to_string())).unwrap();
    let t = &c.text;
    assert!(t.starts_with("<section data-name=\"Hero\" style=\"") && t.ends_with("</section>"), "{t}");
    for w in ["color: #abcdef", "row-gap: 4px", "background-image: url(&quot;https://cdn/x.png&quot;)", "width: min(10px, 20%)", "margin-top: 5px", "font-size: 14px", "id=\"x\"", "data-y=\"", "<h2 data-name=\"is-dark\" style=\"font-size: 32px; line-height: 36px; font-weight: bold; margin-bottom: 10px; margin-top: 5px\">A &lt;b&gt; &amp; c</h2>", "href=\"#\"", "<img style=\"max-width: 100%; display: inline-block; vertical-align: middle\" src=\"https://cdn/x.png\" alt=\"\">"] {
        assert!(t.contains(w), "{w} in {t}");
    }
    assert!(!t.contains("bad()") && !t.contains("@var") && !t.contains("margin-top: 3px") && !t.contains("height: @"));
    let missed: Vec<_> = c.missed.into_iter().collect();
    assert_eq!(missed, [(Miss::State, 1), (Miss::Piece, 2), (Miss::Variable, 1)]);
    // Anything else in the clipboard is not for this.
    for other in ["", "words", "{}", "{\"type\":\"x\"}", "<div></div>", "[1"] {
        assert_eq!(from_webflow(other, &|_| None), None);
    }
    // One made to go round stops.
    let round = json!({ "type": "@webflow/XscpData", "payload": { "nodes": [{ "_id": "0", "type": "Block", "children": ["1"] }, { "_id": "1", "type": "Block", "children": ["2", "1"] }, { "_id": "2", "type": "Block", "children": ["1"] }] } }).to_string();
    assert_eq!(from_webflow(&round, &|_| None).unwrap().text.matches("<div").count(), 3);
    for i in 0..text.len() {
        if text.is_char_boundary(i) {
            from_webflow(&text[..i], &|_| None);
        }
    }
    for i in (0..PAGE.len()).filter(|i| PAGE.is_char_boundary(*i)).step_by(7) {
        to_webflow(&PAGE[..i], &online);
        to_webflow(&PAGE[i..], &online);
    }
}

/// Copied from the real Designer, 26 December 2026, without what says nothing here.
#[test]
fn the_ready_made_pieces_of_webflow_are_seen_as_it_draws_them() {
    let clip = |nodes: Json, styles: Json| json!({ "type": "@webflow/XscpData", "payload": { "nodes": nodes, "styles": styles } }).to_string();
    let read = |nodes: Json, styles: Json| from_webflow(&clip(nodes, styles), &|_| None).unwrap();
    let tabs = read(
        json!([
            { "_id": "0", "type": "TabsWrapper", "tag": "div", "classes": [], "children": ["1", "2"], "data": { "tabs": { "current": "Tab 1", "type": "wrapper" } } },
            { "_id": "1", "type": "TabsMenu", "tag": "div", "classes": [], "children": ["3", "4"], "data": { "tag": "div" } },
            { "_id": "3", "type": "TabsLink", "tag": "a", "classes": [], "children": [], "data": { "block": "inline", "attr": { "data-w-tab": "Tab 1" } } },
            { "_id": "4", "type": "TabsLink", "tag": "a", "classes": [], "children": [], "data": { "block": "inline", "attr": { "data-w-tab": "Tab 2" } } },
            { "_id": "2", "type": "TabsContent", "tag": "div", "classes": [], "children": ["5", "6"], "data": { "tag": "div" } },
            { "_id": "5", "type": "TabsPane", "tag": "div", "classes": [], "children": [], "data": { "tag": "div", "attr": { "data-w-tab": "Tab 1" } } },
            { "_id": "6", "type": "TabsPane", "tag": "div", "classes": ["s"], "children": [], "data": { "tag": "div", "attr": { "data-w-tab": "Tab 2" } } }
        ]),
        json!([{ "_id": "s", "name": "pane", "styleLess": "display: flex;", "variants": {} }]),
    );
    assert_eq!((tabs.text.matches("display: none").count(), tabs.text.matches("#c8c8c8").count(), tabs.text.matches("#dddddd").count(), tabs.text.contains("flex")), (1, 1, 1, false), "{}", tabs.text);
    assert_eq!(tabs.missed.into_iter().collect::<Vec<_>>(), [(Miss::Piece, 1)]);
    let form = read(
        json!([
            { "_id": "0", "type": "FormWrapper", "tag": "div", "classes": [], "children": ["1", "2"], "data": { "form": { "type": "wrapper" } } },
            { "_id": "1", "type": "FormForm", "tag": "form", "classes": [], "children": ["3", "4", "5"], "data": { "attr": { "id": "f", "action": "https://a.b", "method": "get" } } },
            { "_id": "3", "type": "FormBlockLabel", "tag": "label", "classes": [], "children": ["t"], "data": { "attr": { "for": "email" } } },
            { "_id": "t", "text": true, "v": "Email" },
            { "_id": "4", "type": "FormTextInput", "tag": "input", "classes": ["s"], "children": [], "data": { "attr": { "maxlength": 256, "name": "email", "placeholder": "you@", "type": "email", "id": "email", "disabled": false, "required": true } } },
            { "_id": "5", "type": "FormButton", "tag": "input", "classes": [], "children": [], "data": { "attr": { "type": "submit", "value": "Send" } } },
            { "_id": "2", "type": "FormSuccessMessage", "tag": "div", "classes": [], "children": [], "data": {} }
        ]),
        json!([{ "_id": "s", "name": "field", "styleLess": "border-top-width: 3px; border-top-left-radius: 4px;", "variants": {} }]),
    );
    for w in ["type=\"email\" placeholder=\"you@\" name=\"email\" required=\"\"", "type=\"submit\" value=\"Send\"", "background-color: #3898ec", "for=\"email\"", "display: none", "border-top-width: 3px", "border-left-width: 1px"] {
        assert!(form.text.contains(w), "{w} in {}", form.text)
    }
    assert!(!form.text.contains("a.b"));
    let own = json!([{ "_id": "s", "name": "go", "styleLess": "background-color: red; padding-left: 40px;", "variants": {} }]);
    let button = read(json!([{ "_id": "0", "type": "Link", "tag": "a", "classes": ["s"], "children": [], "data": { "button": true, "block": "", "link": { "mode": "external" } } }]), own);
    assert!(button.text.contains("background-color: red") && button.text.contains("padding-top: 9px") && button.text.contains("padding-left: 40px") && !button.text.contains("#3898ec"), "{}", button.text);
    // One of its components comes as a number and nothing else: it is said to be missing.
    let part = read(json!([{ "_id": "0", "type": "Symbol", "tag": "div", "classes": [], "children": [], "data": { "sym": { "inst": "1" } } }]), json!([]));
    assert_eq!(part.missed.into_iter().collect::<Vec<_>>(), [(Miss::Piece, 1)]);
}

/// Every page of a folder said to Webflow, and back, to look at in a browser: `KALKA_CLIPS=folder`.
#[test]
fn pages_to_look_at() {
    let Some(folder) = std::env::var_os("KALKA_CLIPS").map(std::path::PathBuf::from) else { return };
    for f in std::fs::read_dir(&folder).unwrap().flatten().map(|f| f.path()).filter(|f| f.extension().is_some_and(|e| e == "html") && !f.to_string_lossy().ends_with(".back.html")) {
        let c = to_webflow(&std::fs::read_to_string(&f).unwrap(), &|a| Some(Online { address: a.into(), id: String::new() }));
        println!("{} {:?}", f.display(), c.missed);
        std::fs::write(f.with_extension("json"), &c.text).unwrap();
        let back = from_webflow(&c.text, &|_| None).unwrap();
        std::fs::write(f.with_extension("back.html"), format!("<!DOCTYPE html><html><head><style>*, *::before, *::after {{ box-sizing: border-box }} body {{ margin: 0 }}</style></head><body>{}</body></html>", back.text)).unwrap()
    }
}
