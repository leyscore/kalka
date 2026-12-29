// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
mod page;
use kalka_doc::{Doc, Id, NONE, name};
use kalka_parts::library::{self, Info, Publication, Release, Shelf, Version, What};
use kalka_parts::*;
use page::*;

/// An icon, a button that uses it, a set of chips, one held back, and a use of a chip.
fn shop() -> Doc {
    let mut d = page(concat!(
        r#"<div data-kalka-id="i" data-kalka-type="component" data-kalka-name="Icon" style="position: absolute; left: 5px; width: 10px; height: 10px; background: var(--red)"></div>"#,
        r#"<div data-kalka-id="b" data-kalka-type="component" data-kalka-name="Big button" class="wide" style="padding-left: 3px; color: var(--mine, red)" data-kalka-props='{"symbolDescription":"Press it"}'><img data-kalka-id="p" src="assets/images/a.png"></div>"#,
        r#"<div data-kalka-id="s" data-kalka-type="component-set" data-kalka-name="Chip" data-kalka-props='{"componentPropertyDefinitions":[{"id":"v","type":"VARIANT","name":"State","defaultValue":"Off","variantOptions":["Off","On"]}]}'>"#,
        r#"<div data-kalka-id="s1" data-kalka-type="component" data-kalka-name="State=Off" data-kalka-props='{"componentPropertyValues":{"State":"Off"}}' style="width: 40px"></div>"#,
        r#"<div data-kalka-id="s2" data-kalka-type="component" data-kalka-name="State=On" data-kalka-props='{"componentPropertyValues":{"State":"On"}}' style="width: 50px"><p data-kalka-id="t" data-kalka-name="Label">On</p></div></div>"#,
        r#"<div data-kalka-id="h" data-kalka-type="component" data-kalka-name=".Hidden"></div>"#,
        r#"<div data-kalka-id="f"></div>"#
    ));
    step(&mut d, |d| {
        d.set_sheet("design-system/tokens.css", ":root { --red: #ff0000 }");
        d.set_sheet("styles.css", ".wide { width: 120px; padding: 8px }")
    });
    let (i, b) = (at(&d, "i"), at(&d, "b"));
    insert_instance(&mut d, i, b, NONE).unwrap();
    d
}
const ALL: [&str; 4] = ["icon", "big-button", "chip", "shown"];

fn out(d: &mut Doc, picked: &[&str], before: Option<&Version>) -> Option<Version> {
    let at = before.map_or(1, |b| b.info.at);
    library::publish(d, Release { library: "shop", name: " Shop ", about: "", at }, picked, before, &|f| (f == "assets/images/a.png").then(|| b"abc".to_vec()))
}
fn told(d: &Doc, since: &Info) -> String {
    library::changes_in(d, Some(since)).iter().map(|c| format!("{:?} {}", c.what, c.asset.key)).collect::<Vec<_>>().join(", ")
}
fn blank() -> Doc {
    page(r#"<div data-kalka-id="f"></div>"#)
}
fn source(v: &Version, key: &str) -> Id {
    at(&v.doc, &v.info.asset(key).unwrap().source)
}

#[test]
fn a_version_holds_components_as_they_show() {
    let mut d = shop();
    let v = out(&mut d, &ALL, None).unwrap();
    assert_eq!(v.info.assets.iter().map(|a| &*a.key).collect::<Vec<_>>(), ["icon", "big-button", "chip"]);
    assert!(v.info.assets[2].set && v.info.assets[1].note == "Press it" && v.info.name == "Shop");
    let (i, b) = (source(&v, "icon"), source(&v, "big-button"));
    assert_eq!((v.doc.style(i, "background"), v.doc.style(i, "left"), v.doc.style(i, "position")), ("#ff0000", "", "relative"));
    // The layer's own padding wins over its class; the variable the document lacks waits for the next one.
    assert_eq!(v.doc.attr(b, name::STYLE), "width: 120px; padding: 8px; padding-left: 3px; color: var(--mine, red); position: relative");
    assert!(!v.doc.has_attr(b, name::CLASS) && v.doc.by_kalka_id("h").is_none() && v.doc.by_kalka_id("f").is_none());
    assert_eq!(v.pictures.len(), 1);
    // The document only gained keys, in a step.
    assert_eq!(library::key_of(&d, at(&d, "b")), "big-button");
    assert_eq!(d.undo().as_deref(), Some("Publish library"));
    assert_eq!(told(&d, &v.info), "");
}

#[test]
fn versions_are_files_on_a_shelf() {
    let dir = std::env::temp_dir().join(format!("kalka-shelf-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let shelf = Shelf::new(&dir);
    let mut d = shop();
    let one = out(&mut d, &ALL, None).unwrap();
    shelf.put(&one).unwrap();
    let set = at(&d, "s");
    style(&mut d, set, "gap", "4px");
    // Made in the same second: the one that follows is still the newest.
    let two = out(&mut d, &ALL, Some(&one)).unwrap();
    shelf.put(&two).unwrap();
    shelf.put(&two).unwrap();
    let all = shelf.libraries();
    assert_eq!(all, [vec![two.info.clone(), one.info.clone()]]);
    let back = shelf.get("shop", &one.info.id).unwrap();
    assert_eq!(back.info, one.info);
    assert_eq!(back.doc.outer_html(source(&back, "big-button")), one.doc.outer_html(source(&one, "big-button")));
    assert_eq!(&*back.pictures["assets/images/a.png"], b"abc");
    // Names lead nowhere else, and other files are no libraries.
    assert!(shelf.get("..", "x").is_err() && shelf.get("shop", "../shop/x").is_err() && shelf.versions("../").is_empty());
    let other = dir.join("shop/other.kalka");
    std::fs::write(&other, "no").unwrap();
    assert!(library::read(&other).is_err());
    assert_eq!(shelf.versions("shop").len(), 2);
    let mut bad = two;
    bad.info.library = "../out".into();
    assert!(shelf.put(&bad).is_err());
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn only_what_is_picked_changes() {
    let mut d = shop();
    let one = out(&mut d, &ALL, None).unwrap();
    assert_eq!(told(&d, &one.info), "");
    assert!(out(&mut d, &ALL, Some(&one)).is_none());
    step(&mut d, |d| {
        d.set_attr(at(d, "s"), name::KALKA_NAME, "Tag");
        d.set_style(at(d, "i"), "width", "12px");
        d.set_attr(at(d, "h"), name::KALKA_NAME, "Shown")
    });
    // The button changes with the icon it uses.
    assert_eq!(told(&d, &one.info), "Modified icon, Modified big-button, Renamed chip, Added shown");
    let two = out(&mut d, &["chip", "shown"], Some(&one)).unwrap();
    assert!(two.info.previous == one.info.id && two.info.id != one.info.id);
    assert_eq!(told(&d, &two.info), "Modified icon, Modified big-button");
    assert_eq!(two.doc.style(source(&two, "icon"), "width"), "10px");
    assert!(two.pictures.contains_key("assets/images/a.png"));
    step(&mut d, |d| d.remove(at(d, "s")));
    assert_eq!(told(&d, &two.info), "Modified icon, Modified big-button, Removed chip");
    let three = out(&mut d, &["chip"], Some(&two)).unwrap();
    assert!(three.info.asset("chip").is_none() && three.info.assets.len() == 3);
}

#[test]
fn borrowed_components_wait_for_the_person() {
    let mut d = shop();
    let one = out(&mut d, &ALL, None).unwrap();
    let mut to = blank();
    let b = library::borrow(&mut to, &one, "big-button").unwrap();
    assert!(is_component(&to, b) && is_borrowed(&to, b));
    assert_eq!(library::borrow(&mut to, &one, "big-button"), Some(b));
    assert!(library::borrow(&mut to, &one, "none").is_none());
    assert!(to.pages()[1].internal && own_components(&to).is_empty() && library::publishable(&to).is_empty());
    // The icon in it follows the copy that came with it.
    let icon = nested_instances(&to, b)[0];
    let its = component_of(&to, icon).unwrap();
    assert!(to.page_of(its) == Some(1) && to.style(icon, "background") == "#ff0000");

    let set = library::borrow(&mut to, &one, "chip").unwrap();
    let f = at(&to, "f");
    let on = variants(&to, set)[1];
    let mine = insert_instance(&mut to, on, f, NONE).unwrap();
    let label = kid(&to, mine, 0);
    write(&mut to, label, "Yes");
    assert_eq!(library::borrowed_uses(&to)[0].from.key, "chip");

    step(&mut d, |d| d.set_style(at(d, "s2"), "width", "70px"));
    let two = out(&mut d, &["chip"], Some(&one)).unwrap();
    assert_eq!(to.style(mine, "width"), "50px");
    let before = whole(&to);
    assert_eq!(library::update(&mut to, &two, &["icon"]), 0);
    assert_eq!(library::update(&mut to, &two, &[]), 1);
    let now = component_of(&to, mine).unwrap();
    assert_eq!((to.style(mine, "width"), variant_values(&to, now)["State"].as_str(), to.text_of(mine).as_str()), ("70px", "On", "Yes"));
    // What nothing shows is gone, the button and its icon too.
    assert_eq!(library::borrowed(&to).iter().map(|b| (&*b.1.key, b.1.version == two.info.id)).collect::<Vec<_>>(), [("chip", true)]);
    assert_eq!(library::update(&mut to, &two, &[]), 0);
    while whole(&to) != before {
        assert!(to.undo().is_some(), "one can go back")
    }
    assert_eq!((to.style(mine, "width"), component_of(&to, mine)), ("50px", Some(on)));
}

#[test]
fn keys_are_given_once() {
    let mut d = page(concat!(
        r#"<div data-kalka-id="a" data-kalka-type="component" data-kalka-name="Card"></div>"#,
        r#"<div data-kalka-id="b" data-kalka-type="component" data-kalka-name="Card"></div>"#,
        r#"<div data-kalka-id="c" data-kalka-type="component" data-kalka-name="日本"></div>"#,
        r#"<div data-kalka-id="e" data-kalka-type="component" data-kalka-name="Old" data-kalka-props='{"sourceLibraryKey":"x/1"}'></div>"#
    ));
    let every = library::changes_in(&d, None);
    assert!(every.iter().all(|c| c.what == What::Added));
    let keys: Vec<&str> = every.iter().map(|c| &*c.asset.key).collect();
    assert_eq!(keys[..2], ["card", "card-2"]);
    assert_eq!(keys[3], "x/1");
    let one = out(&mut d, &keys, None).unwrap();
    assert_eq!(one.info.assets.len(), 4);
    // A copy is another component.
    step(&mut d, |d| {
        let new = d.copy(at(d, "a"));
        d.insert(new, d.pages()[0].body, NONE)
    });
    assert_eq!(told(&d, &one.info), "Added card-3");
}

#[test]
fn a_document_says_what_it_uses_and_publishes() {
    let mut d = blank();
    library::use_library(&mut d, "shop", "r1", true);
    library::use_library(&mut d, "shop", "r2", false);
    assert_eq!(&*d.text_file("project.json#libraries"), r#"{"$map":[["shop",{"enabled":false,"libraryId":"shop","revisionId":"r2"}]]}"#);
    assert_eq!(library::used(&d).len(), 1);
    d.read_text_file("project.json#root", r#"{"pluginData":[{"pluginId":"x","key":"k","value":"v"}],"z":1}"#);
    assert_eq!(library::publication(&d), None);
    let p = Publication { library: library::new_library_id(), version: "r".into(), name: "Mine".into() };
    library::set_publication(&mut d, &p);
    library::set_publication(&mut d, &p);
    assert_eq!(library::publication(&d), Some(p));
    let root = d.text_file("project.json#root");
    assert!(root.contains(r#""pluginId":"x""#) && root.contains(r#""z":1"#) && root.matches("pluginId").count() == 2);
}

#[test]
fn a_component_brings_its_fonts_and_the_colours_of_its_drawings() {
    let mut d = page(concat!(
        r#"<div data-kalka-id="c" data-kalka-type="component" data-kalka-name="Fish" style="font-family: 'Instrument Sans', sans-serif">"#,
        r#"<svg data-kalka-id="v" data-kalka-type="vector" viewBox="0 0 8 8"><path d="M0 0h8" stroke="var(--red)"></path></svg></div>"#
    ));
    step(&mut d, |d| {
        d.set_sheet("design-system/tokens.css", ":root { --red: #ff0000 }");
        d.set_sheet("fonts/fonts.css", "@font-face { font-family: \"Instrument Sans\"; src: url(\"a/sans.woff2\") format(\"woff2\"); font-weight: 400 700 }\n@font-face { font-family: Other; src: url(b.woff2) }")
    });
    let v = library::publish(&mut d, Release { library: "sea", name: "Sea", about: "", at: 1 }, &["fish"], None, &|f| Some(f.as_bytes().to_vec())).unwrap();
    assert!(v.doc.outer_html(source(&v, "fish")).contains("stroke=\"#ff0000\""));
    assert_eq!(v.pictures.keys().map(|k| &**k).collect::<Vec<_>>(), ["fonts/a/sans.woff2"]);
    let mut to = blank();
    library::borrow(&mut to, &v, "fish").unwrap();
    let css = |d: &Doc| d.sheets().iter().find(|s| s.file == "fonts/fonts.css").map(|s| s.css.to_string()).unwrap_or_default();
    assert_eq!(css(&to), "@font-face {\n  font-family: \"Instrument Sans\";\n  src: url(\"../fonts/a/sans.woff2\") format(\"woff2\");\n  font-weight: 400 700;\n}\n");
    assert_eq!((to.undo().is_some(), css(&to).as_str()), (true, ""));
}
