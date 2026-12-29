// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The checks and what mends them, on small pages laid out by the engine.
use kalka_canvas::{BASE, layers_of, open_board};
use kalka_doc::{Doc, Id, name};
use kalka_lint::*;
use kalka_parts::variables::{VariableKind, Variables};
use kalka_style::{Place, Rgba};
use std::collections::HashMap;

fn sheet(html: &str) -> Doc {
    let mut d = Doc::new();
    let (body, read) = d.read_page(&format!("<html><body>{html}</body></html>"));
    d.read_in_page(kalka_doc::Page { id: "page".into(), name: read.title, file: "pages/page-1.html".into(), body, head: read.head, internal: false });
    d.start_history();
    kalka_parts::watch(&mut d);
    d
}
fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
fn run(d: &Doc, setup: &Setup) -> Vec<Issue> {
    let sheets: Vec<_> = d.shown_sheets().iter().map(|s| (s.file.clone(), s.css.clone())).collect();
    let engine = moteur::Engine::new(move |url| {
        let file = url.strip_prefix(BASE)?.split('?').next()?;
        sheets.iter().find(|s| s.0 == file).map(|s| s.1.as_bytes().to_vec())
    });
    let body = d.pages()[0].body;
    let mut all = HashMap::new();
    for b in d.layers(body) {
        let (x, y) = d.place(b);
        all.extend(layers_of(&open_board(&engine, d, b, "")).0.iter().map(|l| (l.id, Place { x: l.rect.x + x, y: l.rect.y + y, w: l.rect.w, h: l.rect.h })))
    }
    check(d, Page { body, rect: &|id| all.get(&id).copied() }, setup, None)
}
fn only(d: &Doc, rule: Rule, preset: Preset) -> Vec<Issue> {
    run(d, &Setup { preset, only: vec![rule], ..Setup::default() })
}
/// The ids of the layers a rule finds.
fn found(d: &Doc, rule: Rule) -> String {
    only(d, rule, Preset::Recommended).iter().map(|i| d.attr(i.node, name::KALKA_ID)).collect::<Vec<_>>().join(" ")
}
fn offered(all: &[Issue]) -> Vec<Mend> {
    all.iter().filter_map(|i| Some(Mend { node: i.node, fix: i.best()?.clone() })).collect()
}
/// Makes the change offered for each issue of a rule; gives how many could be made.
fn fix(d: &mut Doc, rule: Rule) -> usize {
    let all = offered(&only(d, rule, Preset::Recommended));
    mend(d, &all, |_, _| {})
}
fn css<'a>(d: &'a Doc, id: &str, n: &str) -> &'a str {
    d.style(at(d, id), n)
}
fn variable(d: &mut Doc, name: &str, kind: VariableKind, value: &str) {
    let mut v = Variables::of(d);
    let c = if v.collections.is_empty() { v.add_collection(d, "Acme") } else { 0 };
    v.add(d, c, name, kind, value);
    v.save(d, "Add variable");
}
fn part(id: &str, css: &str, inside: &str) -> String {
    format!(r#"<div data-kalka-id="{id}" data-kalka-name="Card" style="{css}">{inside}</div>"#)
}
fn words(id: &str, css: &str, text: &str) -> String {
    format!(r#"<p data-kalka-id="{id}" data-kalka-name="Words" style="margin: 0; {css}">{text}</p>"#)
}
fn named(tag: &str, id: &str, name: &str, css: &str, inside: &str) -> String {
    format!(r#"<{tag} data-kalka-id="{id}" data-kalka-name="{name}" style="{css}">{inside}</{tag}>"#)
}

#[test]
fn presets_say_how_serious_rules_are() {
    let mut s = Setup::default();
    assert_eq!((s.level_of(Rule::Contrast), s.level_of(Rule::Groups)), (Some(Level::Error), Some(Level::Info)));
    s.preset = Preset::Strict;
    assert_eq!((s.level_of(Rule::Contrast), s.level_of(Rule::Groups)), (Some(Level::Error), Some(Level::Warning)));
    s.preset = Preset::Accessibility;
    assert_eq!((s.level_of(Rule::SmallText), s.level_of(Rule::Groups)), (Some(Level::Error), None));
    s.off.push(Rule::SmallText);
    assert_eq!(s.level_of(Rule::SmallText), None);
    assert_eq!(Rule::ALL.len(), 26);
    assert!(Rule::ALL.iter().all(|r| Rule::named(r.id()) == Some(*r)) && Preset::ALL.iter().all(|p| Preset::named(p.id()) == *p));
}

#[test]
fn a_color_a_variable_has_is_bound() {
    let mut d = sheet(&(part("a", "width: 100px; height: 80px; background-color: #3b82f5", "") + &part("b", "width: 100px; height: 80px; background-color: #cccccc", "")));
    assert_eq!(found(&d, Rule::Colors), "");
    variable(&mut d, "Sky/500", VariableKind::Color, "#3b82f5");
    assert_eq!(found(&d, Rule::Colors), "a");
    let old = safe_mends(&only(&d, Rule::Colors, Preset::Recommended));
    assert_eq!(fix(&mut d, Rule::Colors), 1);
    assert_eq!(css(&d, "a", "background-color"), "var(--color-sky-500)");
    assert_eq!(found(&d, Rule::Colors), "");
    d.undo();
    assert_eq!(found(&d, Rule::Colors), "a");
    // One that changed since the check is left alone.
    let a = at(&d, "a");
    d.set_style(a, "background-color", "#cccccc");
    assert_eq!((old.len(), mend(&mut d, &old, |_, _| {})), (1, 0));
    assert_eq!(css(&d, "a", "background-color"), "#cccccc");
}

#[test]
fn lines_and_drawings_are_bound_too() {
    let mut d = sheet(concat!(
        r##"<div data-kalka-id="a" style="width: 100px; height: 80px; border: 2px solid #3b82f5"></div>"##,
        r##"<div data-kalka-id="b" style="width: 9px; height: 9px; background-color: #3b82f5" data-kalka-props='{"fills":[{"color":{"a":1,"b":0.9607843,"g":0.50980395,"r":0.23137255},"opacity":1,"type":"SOLID","visible":true}]}'></div>"##,
        r##"<svg data-kalka-id="v" viewBox="0 0 9 9" style="width: 9px; height: 9px"><path d="M0 0L9 9" fill="none" stroke="#3b82f5"></path></svg>"##,
        r##"<svg data-kalka-id="w" viewBox="0 0 9 9" style="width: 9px; height: 9px"><path d="M0 0L9 9" fill="#3b82f5"></path><path d="M0 0L9 9" fill="#ff0000"></path></svg>"##
    ));
    variable(&mut d, "Sky", VariableKind::Color, "#3b82f5");
    assert_eq!(found(&d, Rule::Colors), "a b v");
    assert_eq!(fix(&mut d, Rule::Colors), 3);
    assert_eq!(found(&d, Rule::Colors), "");
    assert!(d.outer_html(at(&d, "v")).contains(r#"stroke="var(--color-sky)""#));
    assert!(d.attr(at(&d, "a"), name::STYLE).contains("2px solid var(--color-sky)"));
}

#[test]
fn contrast_is_with_what_shows_behind() {
    let veil = part("veil", "width: 300px; height: 100px; background-color: rgba(255, 255, 255, 0.05)", &(words("clear", "color: #ffffff", "Clear") + &words("dim", "color: #33334d", "Dim")));
    let gradient = part("g", "width: 100px; height: 40px; background-image: linear-gradient(#ffffff, #cccccc)", &words("u", "color: #0d0f26", "Unknown"));
    let d = sheet(&part("hero", "width: 400px; height: 300px; background-color: #0d0f26", &(veil + &gradient)));
    assert_eq!(found(&d, Rule::Contrast), "dim");
    let d = sheet(&part("a", "width: 400px; height: 300px; background-color: #ffffff", &words("t", "color: #cccccc", "Hello")));
    let all = only(&d, Rule::Contrast, Preset::Recommended);
    assert_eq!(all.len(), 1);
    // A button made of words alone has its own ground.
    let d = sheet(&part("a", "width: 400px; height: 300px; background-color: #ffcf33", &(words("good", "color: #ffffff; background: #12284c", "Buy") + &words("bad", "color: #ffffff; background-color: #eeeeee", "Buy"))));
    assert_eq!(found(&d, Rule::Contrast), "bad");
    assert_eq!(all[0].detail, Detail::Contrast { ratio: 1.6, ink: Rgba::of(0xccccccff), back: Rgba::WHITE });
}

#[test]
fn what_one_presses_is_large_enough() {
    let size = |w: u32, h: u32| format!("width: {w}px; height: {h}px");
    let close = named("div", "b", "Close button", &size(16, 16), "");
    let all = [named("div", "a", "Button", &size(120, 48), &close), named("div", "c", "Chips", &size(60, 20), ""), named("div", "d", "Tablet preview", &size(20, 20), ""), named("div", "e", "IconButton2", &size(32, 32), "")];
    let d = sheet(&all.concat());
    assert_eq!(found(&d, Rule::Target), "c");
    assert_eq!(only(&d, Rule::Target, Preset::Strict).len(), 2);
}

#[test]
fn large_text_needs_less_contrast() {
    // Grey on white, 3.5 to 1.
    let t = |id: &str, css: &str| words(id, &format!("color: #888888; {css}"), "Buy");
    let d = sheet(&part("a", "width: 400px; height: 300px; background-color: #ffffff", &(t("small", "font-size: 20px") + &t("bold", "font-size: 20px; font-weight: 700") + &t("large", "font-size: 24px"))));
    assert_eq!(found(&d, Rule::Contrast), "small");
}

#[test]
fn small_things_to_press_are_not_side_by_side() {
    let icon = |id: &str, x: u32, w: u32| named("div", id, "Icon button", &format!("position: absolute; left: {x}px; top: 10px; width: {w}px; height: {w}px"), "");
    let d = sheet(&(part("a", "position: relative; width: 400px; height: 80px", &(icon("one", 0, 16) + &icon("two", 18, 18) + &icon("three", 100, 16) + &icon("four", 200, 40) + &icon("five", 240, 40))) + &part("b", "position: relative; width: 400px; height: 80px", &icon("six", 18, 16))));
    let all = only(&d, Rule::Near, Preset::Recommended);
    assert_eq!(all.iter().map(|i| (i.node, i.detail.clone())).collect::<Vec<_>>(), [(at(&d, "one"), Detail::Near { name: "Icon button".into(), gap: 2.0 })]);
    // What only holds them is not pressed.
    let d = sheet(&named("div", "menu", "Menu", "display: flex; flex-direction: column; width: 200px", &(named("a", "x", "Home", "display: block; height: 40px", "") + &named("a", "y", "About", "display: block; height: 40px", ""))));
    assert_eq!(found(&d, Rule::Near), "");
}

#[test]
fn layers_placed_by_hand_are_put_in_reading_order() {
    let t = |id: &str, x: u32, y: u32| words(id, &format!("position: absolute; left: {x}px; top: {y}px; width: 80px; height: 20px"), id);
    let back = part("back", "position: absolute; left: 0px; top: 0px; width: 400px; height: 300px; background-color: #eeeeee", "");
    let mut d = sheet(&part("a", "position: relative; width: 400px; height: 300px", &(back.clone() + &t("last", 10, 200) + &t("right", 200, 12) + &t("left", 10, 10))));
    let ids = |d: &Doc| d.layers(at(d, "a")).map(|k| d.attr(k, name::KALKA_ID).to_string()).collect::<Vec<_>>().join(" ");
    let all = only(&d, Rule::Order, Preset::Recommended);
    assert_eq!((all.len(), &all[0].detail), (1, &Detail::Layers(2)));
    let mends = safe_mends(&all);
    assert_eq!(mend(&mut d, &mends, |_, _| {}), 1);
    assert_eq!((ids(&d).as_str(), found(&d, Rule::Order).as_str()), ("back left right last", ""));
    assert_eq!(mend(&mut d, &mends, |_, _| {}), 0, "done already");
    d.undo();
    assert_eq!(ids(&d), "back last right left");
    // What is over something else would go under it.
    let d = sheet(&part("a", "position: relative; width: 400px; height: 300px", &(t("low", 10, 22) + &t("high", 10, 10))));
    assert_eq!(found(&d, Rule::Order), "");
}

#[test]
fn an_image_says_what_it_shows() {
    let img = |id: &str, more: &str| format!(r#"<img data-kalka-id="{id}" data-kalka-name="Photo" src="assets/a.png" style="width: 40px; height: 40px" {more}>"#);
    let fill = |id: &str, inside: &str| part(id, "width: 40px; height: 40px; background-image: url(assets/a.png)", inside);
    let mut d = sheet(&part("a", "width: 400px; height: 300px", &(img("bare", "") + &img("said", r#"alt="A harbour""#) + &img("nice", r#"alt="""#) + &fill("fill", "") + &fill("behind", &words("w", "", "Over it")))));
    assert_eq!(found(&d, Rule::Described), "bare fill");
    assert!(safe_mends(&only(&d, Rule::Described, Preset::Recommended)).is_empty(), "one has to look at it");
    assert_eq!(fix(&mut d, Rule::Described), 2);
    assert_eq!(found(&d, Rule::Described), "");
}

#[test]
fn names_are_read() {
    assert_eq!(name_words("IconButton2 / close-x"), ["icon", "button", "2", "close", "x"]);
    assert_eq!(name_words("Été CTA"), ["été", "cta"]);
    assert!(is_plain_name("Frame 12") && is_plain_name("text") && is_plain_name("Group3") && !is_plain_name("Frame header") && !is_plain_name(""));
}

#[test]
fn lengths_between_pixels_are_rounded_where_the_layer_decides() {
    let row = named("div", "r", "Row", "display: flex; position: absolute; left: 0px; top: 40px; width: 300px; height: 40px", &(part("c", "width: 12.3px; height: 8px", "") + &part("f", "flex: 1; width: 40.4px; height: 8.5px", "")));
    let mut d = sheet(&part("a", "position: relative; width: 400px; height: 300px", &(part("b", "position: absolute; left: 10.4px; top: 3px; width: 20.6px; height: 8px", "") + &row + &part("t", "position: absolute; left: 0px; top: 100px; width: 20.5px; height: 20px; transform: rotate(10deg)", ""))));
    assert_eq!(found(&d, Rule::Pixels), "b c f");
    assert_eq!(fix(&mut d, Rule::Pixels), 3);
    assert_eq!(["left", "width"].map(|n| css(&d, "b", n)), ["10px", "21px"]);
    assert_eq!((css(&d, "c", "width"), css(&d, "f", "height"), css(&d, "f", "width")), ("12px", "9px", "40.4px"));
}

#[test]
fn corners_and_spaces_go_by_a_scale_then_by_variables() {
    let mut d = sheet(&(part("a", "width: 200px; height: 100px; border-radius: 10px", "") + &part("b", "width: 80px; height: 28px; border-radius: 14px", "") + &part("c", "width: 200px; height: 100px; border-radius: 12px", "")));
    assert_eq!(found(&d, Rule::Radius), "a b");
    assert!(safe_mends(&only(&d, Rule::Radius, Preset::Recommended)).is_empty());
    assert_eq!(fix(&mut d, Rule::Radius), 2);
    assert_eq!((css(&d, "a", "border-radius"), css(&d, "b", "border-radius")), ("12px", "9999px"));
    variable(&mut d, "Radius/full", VariableKind::Number, "9999px");
    variable(&mut d, "Radius/md", VariableKind::Number, "12px");
    assert_eq!(safe_mends(&only(&d, Rule::Radius, Preset::Recommended)).len(), 3);

    let mut d = sheet(&part("a", "display: flex; flex-direction: column; gap: 7px; padding: 13px 16px 16px; width: 200px; height: 100px", ""));
    assert_eq!(found(&d, Rule::Spacing), "a a");
    assert_eq!(fix(&mut d, Rule::Spacing), 2);
    let a = at(&d, "a");
    let pads = |d: &Doc| kalka_style::flow::padding(kalka_style::Said::of(d), a);
    assert_eq!((css(&d, "a", "gap"), pads(&d)), ("8px", [12.0, 16.0, 16.0, 16.0]));
    variable(&mut d, "Gap/16", VariableKind::Number, "16px");
    // The three paddings of 16 have it already; the gap of 8 and the top of 12 have it as the nearest.
    assert_eq!(safe_mends(&only(&d, Rule::Spacing, Preset::Recommended)).len(), 3);
    assert_eq!(fix(&mut d, Rule::Spacing), 5);
    assert_eq!((css(&d, "a", "gap"), pads(&d)), ("var(--gap-16)", [16.0; 4]));
    assert_eq!(found(&d, Rule::Spacing), "");
}

#[test]
fn text_has_any_size_until_the_document_has_sizes() {
    let mut d = sheet(&words("t", "font-size: 19px", "Hello"));
    assert_eq!((found(&d, Rule::TextSize), found(&d, Rule::TextVariable)), (String::new(), String::new()));
    variable(&mut d, "Text size/base", VariableKind::Number, "16px");
    variable(&mut d, "Text size/lg", VariableKind::Number, "20px");
    assert_eq!(found(&d, Rule::TextVariable), "t");
    assert_eq!(fix(&mut d, Rule::TextSize), 1);
    assert_eq!(css(&d, "t", "font-size"), "var(--text-size-lg)");
}

#[test]
fn a_mistake_is_told_once_for_all_instances() {
    let mut d = sheet(&(part("c", "width: 100px; height: 40px", &words("t", "font-size: 9px", "New")) + &part("f", "width: 300px; height: 300px", "")));
    let (c, f) = (at(&d, "c"), at(&d, "f"));
    kalka_parts::make_component(&mut d, c);
    let i = kalka_parts::insert_instance(&mut d, c, f, kalka_doc::NONE).unwrap();
    assert_eq!(found(&d, Rule::SmallText), "t");
    assert_eq!(fix(&mut d, Rule::SmallText), 1);
    assert_eq!(d.style(d.layers(i).next().unwrap(), "font-size"), "12px");
}

#[test]
fn only_the_first_level_too_deep_is_told() {
    let html = (1..10).rev().fold(String::new(), |inside, n| part(&format!("n{n}"), "width: 100px; height: 100px", &inside));
    assert_eq!(found(&sheet(&html), Rule::Deep), "n7");
}

#[test]
fn hidden_layers_can_be_deleted() {
    let mut d = sheet(concat!(
        r#"<div data-kalka-id="p" hidden><div data-kalka-id="q" hidden></div></div><div data-kalka-id="l" hidden data-kalka-locked></div>"#,
        r#"<div data-kalka-id="c" data-kalka-type="component"><div data-kalka-id="k" hidden></div></div><div data-kalka-id="o" hidden></div>"#
    ));
    let issues = only(&d, Rule::Hidden, Preset::Recommended);
    assert_eq!(issues.len(), 5);
    let mut all = offered(&issues);
    assert_eq!(all.len(), 3);
    let (o, k) = (at(&d, "o"), at(&d, "k"));
    d.remove_attr(o, name::HIDDEN);
    all.push(Mend { node: k, fix: Fix::Delete });
    assert_eq!(mend(&mut d, &all, |_, _| {}), 2);
    assert_eq!(found(&d, Rule::Hidden), "l k");
    d.undo();
    assert_eq!(found(&d, Rule::Hidden), "p q l k");
}

#[test]
fn a_group_becomes_a_frame() {
    let g = format!(r#"<div data-kalka-id="g" data-kalka-type="group" style="position: absolute; left: 40px; top: 20px; width: 30px; height: 30px">{}</div>"#, part("d", "position: absolute; left: 0px; top: 0px; width: 10px; height: 10px", ""));
    let mut d = sheet(&part("a", "position: relative; width: 400px; height: 300px", &g));
    assert_eq!(found(&d, Rule::Groups), "g");
    assert_eq!((fix(&mut d, Rule::Groups), found(&d, Rule::Groups).as_str(), css(&d, "g", "left")), (1, "", "40px"));
}

#[test]
fn a_copy_of_a_component_becomes_an_instance() {
    let look = "width: 120px; height: 40px; background-color: #3b82f5";
    let copy = named("div", "b", "btn", look, &words("u", "", "Se<b>ll</b>"));
    let mut d = sheet(&(part("c", look, &words("t", "", "Buy")) + &part("o", "width: 9px; height: 9px", "") + &copy));
    assert_eq!(found(&d, Rule::Copies), "");
    let (c, b) = (at(&d, "c"), at(&d, "b"));
    kalka_parts::make_component(&mut d, c);
    d.set_place(b, 200.0, 40.0);
    let all = only(&d, Rule::Copies, Preset::Recommended);
    assert_eq!((all.len(), all[0].node), (1, b));
    let mut told = None;
    assert_eq!(mend(&mut d, &offered(&all), |old, new| told = Some((old, new))), 1);
    let new = d.layers(d.pages()[0].body).nth(2).unwrap();
    assert_eq!((told, kalka_parts::component_of(&d, new)), (Some((b, new)), Some(c)));
    assert_eq!((d.text_of(new).as_str(), d.layer_name(new).as_str(), d.place(new)), ("Sell", "btn", (200.0, 40.0)));
    // Its words stay when the component's change; the rest follows.
    let run = d.children(at(&d, "t")).next().unwrap();
    d.begin("Edit");
    d.set_text(run, "Order");
    d.set_style(c, "background-color", "#ff0000");
    d.commit();
    assert_eq!((d.text_of(new).as_str(), d.style(new, "background-color")), ("Sell", "#ff0000"));
}

#[test]
fn only_strict_goes_by_the_name_of_a_frame() {
    let d = sheet(&named("div", "b", "Button", "display: flex; width: 120px; height: 48px", &words("t", "", "Go")));
    assert_eq!((found(&d, Rule::Copies).as_str(), only(&d, Rule::Copies, Preset::Strict).len()), ("", 1));
}

#[test]
fn small_spaced_capitals_above_a_heading_are_told() {
    let label = "font-size: 12px; letter-spacing: 1.8px; text-transform: uppercase";
    let large = |id: &str, t: &str| words(id, "font-size: 48px", t);
    let column = |id: &str, more: &str, inside: String| part(id, &format!("display: flex; {more} width: 800px; height: 400px"), &inside);
    let down = "flex-direction: column;";
    let d = sheet(&[
        column("a", down, words("l", label, "Our process") + &large("h", "Built for crews")),
        column("b", down, part("x", "width: 600px", &words("m", "font-size: 12px; letter-spacing: 0.15em", "CASE STUDY")) + &part("y", "width: 600px", &large("n", "Built"))),
        column("c", down, words("p", label, "Our process") + &words("q", "font-size: 16px", "We answer within a day.")),
        column("d", "", words("v", label, "Crews") + &large("w", "48")),
    ].concat());
    assert_eq!(found(&d, Rule::Eyebrow), "l m");
}

#[test]
fn a_heading_is_not_tighter_than_what_is_offered() {
    let mut d = sheet(&[
        words("a", "font-size: 100px; letter-spacing: -6px; line-height: 100px", "Freight"),
        words("b", "font-size: 80px; line-height: 64px; height: 128px; width: 300px", "Two lines of display type"),
        words("c", "font-size: 80px; line-height: 64px; height: 64px", "One"),
        words("d", "font-size: 64px; letter-spacing: -0.03em", "Fine"),
        words("e", "font-size: 16px; letter-spacing: -1px", "Body"),
    ].concat());
    assert_eq!(found(&d, Rule::Heading), "a b");
    assert_eq!(fix(&mut d, Rule::Heading), 2);
    assert_eq!((css(&d, "a", "letter-spacing"), css(&d, "b", "line-height")), ("-3px", "76px"));
    assert_eq!(found(&d, Rule::Heading), "");
}

#[test]
fn pictures_glows_and_empty_frames() {
    let picture = |id: &str, src: &str| format!(r#"<img data-kalka-id="{id}" src="{src}" style="width: 40px; height: 30px">"#);
    let d = sheet(&[picture("a", "hero.jpg"), picture("b", "HTTPS://example.com/a.jpg"), picture("c", "../assets/images/x.png"), picture("d", "")].concat());
    assert_eq!(found(&d, Rule::Picture), "a d");

    let shadow = |tag: &str, id: &str, name: &str, size: &str, s: &str| named(tag, id, name, &format!("{size}; box-shadow: {s}"), "");
    let (small, large, glow) = ("width: 160px; height: 48px", "display: block; width: 400px; height: 320px", "0px 8px 24px rgba(59, 130, 245, 0.4)");
    let d = sheet(&[
        shadow("button", "a", "Start", small, glow),
        shadow("div", "b", "CTA", small, glow),
        shadow("div", "c", "Button", small, "0px 8px 24px rgba(0, 0, 0, 0.2)"),
        shadow("div", "d", "Button", small, "0px 8px 0px #3b82f5"),
        shadow("a", "e", "Project", large, glow),
    ].concat());
    assert_eq!(found(&d, Rule::Glow), "a b");

    let free = "position: absolute; left: 0px; top: 0px; width: 10px; height: 10px; background-color: #000000";
    let d = sheet(&[
        part("a", "position: relative; width: 100px; height: 100px", &(part("x", free, "") + &part("y", free, ""))),
        part("b", "width: 100px; height: 100px", &(part("z", "width: 10px; height: 10px; background-color: #000000", "") + &words("w", "", "One"))),
        part("e", "width: 40px; height: 40px", ""),
    ].concat());
    assert_eq!((found(&d, Rule::Layout).as_str(), found(&d, Rule::Empty).as_str()), ("a", "e"));
}

#[test]
fn issues_are_told_by_rule_the_worst_first() {
    let d = sheet(&part("a", "width: 400px; height: 300px; background-color: #ffffff", &(words("t", "font-size: 9px; color: #cccccc", "One") + &words("u", "font-size: 9px; color: #000000", "Two"))));
    let all = run(&d, &Setup::default());
    let g = by_rule(&all, |_| true);
    assert_eq!((g[0].rule, g[1].rule, g[1].at.len()), (Rule::Contrast, Rule::SmallText, 2));
    assert_eq!(count(&all)[..2], [1, 2]);
    assert_eq!(by_rule(&all, |i| i.is_problem()).len(), 2);
    let t = at(&d, "t");
    let some = check(&d, Page { body: d.pages()[0].body, rect: &|_| None }, &Setup::default(), Some(&[t]));
    assert!(!some.is_empty() && some.iter().all(|i| i.node == t));
}

#[test]
fn a_shade_off_a_variable_is_told() {
    let mut d = sheet(&(part("a", "width: 100px; height: 100px; background: #3b63ee", "") + &part("b", "width: 100px; height: 100px; background: #ee3b63", "")));
    variable(&mut d, "Brand", VariableKind::Color, "#335ceb");
    assert_eq!(found(&d, Rule::Colors), "a");
    // It changes how the design looks: it is offered, not made with the others.
    assert!(safe_mends(&only(&d, Rule::Colors, Preset::Recommended)).is_empty());
    assert_eq!(fix(&mut d, Rule::Colors), 1);
    assert_eq!((css(&d, "a", "background-color"), found(&d, Rule::Colors)), ("var(--color-brand)", String::new()));
}

#[test]
fn a_height_unlike_the_component_is_told() {
    let box_of = |id: &str, name: &str, high: u32| named("div", id, name, &format!("display: flex; width: 100px; height: {high}px"), "");
    let mut d = sheet(&(box_of("m", "Button", 48) + &box_of("x", "Card", 48) + &box_of("a", "Button Pay", 44) + &box_of("b", "Button Send", 48) + &box_of("c", "Card Pay", 44)));
    for id in ["m", "x"] {
        let id = at(&d, id);
        kalka_parts::make_component(&mut d, id);
    }
    let body = d.pages()[0].body;
    let m = at(&d, "m");
    let i = kalka_parts::insert_instance(&mut d, m, body, kalka_doc::NONE).unwrap();
    d.set_style(i, "height", "40px");
    let id = d.attr(i, name::KALKA_ID).to_string();
    // A card is as high as what it holds.
    assert_eq!(found(&d, Rule::Height), format!("a {id}"));
    assert_eq!(fix(&mut d, Rule::Height), 2);
    assert_eq!((css(&d, "a", "height"), css(&d, &id, "height"), found(&d, Rule::Height)), ("48px", "48px", String::new()));
}
