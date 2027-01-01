// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use super::*;
use kalka_doc::name;
use kalka_parts::variables::Variables;
use kalka_parts::{component_of, is_instance, slot_of};
use serde_json::json;

fn opened(v: Value) -> Doc {
    read("a", v.to_string().as_bytes(), &|_| None, &|_| HashMap::new()).unwrap().0
}
fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no {id}"))
}
fn is(d: &Doc, id: Id, all: &[(&str, &str)]) {
    for (k, v) in all {
        assert_eq!(d.style(id, k), *v, "{k} of {}", d.outer_html(id))
    }
}
fn button() -> Value {
    json!({ "id": "button", "type": "frame", "name": "Button", "reusable": true, "width": 180, "height": 48, "gap": 6, "fill": "#ffffff", "children": [
        { "id": "icon", "type": "rectangle", "name": "Icon", "width": 16, "height": 16 },
        { "id": "label", "type": "text", "name": "Label", "content": "Button", "fill": "#ffffff" },
    ] })
}

#[test]
fn a_frame_lays_out_in_a_row_unless_it_says_otherwise() {
    let d = opened(json!({ "children": [
        { "id": "a", "type": "frame", "width": "fit_content(300)", "padding": [72, 80], "children": [{ "id": "b", "type": "frame", "width": "fill_container", "height": "fill_container" }] },
        { "id": "c", "type": "frame", "layout": "none", "x": 5, "y": -7.5, "children": [{ "id": "e", "type": "ellipse", "x": 3, "width": 8, "height": 9 }] },
        { "id": "n", "type": "note", "content": "not shown" },
        { "id": "t", "type": "text", "content": ["a ", { "content": "b<", "fontWeight": "bold" }] },
    ] }));
    is(&d, at(&d, "a"), &[("display", "flex"), ("width", "fit-content"), ("padding-inline", "80px")]);
    is(&d, at(&d, "b"), &[("flex-grow", "1"), ("align-self", "stretch"), ("flex-basis", "")]);
    is(&d, at(&d, "e"), &[("position", "absolute"), ("left", "3px"), ("top", "0px"), ("border-radius", "50%")]);
    assert_eq!(d.place(at(&d, "c")), (5.0, -7.5));
    assert!(d.by_kalka_id("n").is_none() && d.is_text_layer(at(&d, "t")));
    assert_eq!(d.text_of(at(&d, "t")), "a b<");
    assert!(!d.is_saved() && !d.can_undo())
}

#[test]
fn variables_go_by_theme() {
    let d = opened(json!({
        "themes": { "Mode": ["Light", "Dark"], "Room": ["Wide", "Tight"] },
        "variables": {
            "--primary": { "type": "color", "value": [{ "value": "#FF8400" }, { "value": "#111111", "theme": { "Mode": "Dark" } }] },
            "ink": { "type": "color", "value": "$--primary" },
            "gap": { "type": "number", "value": [{ "value": 9 }, { "value": 4, "theme": { "Room": "Tight" } }] },
            "word": { "type": "string", "value": "Hello" },
        },
        "children": [{ "id": "a", "type": "frame", "theme": { "Mode": "Dark" }, "fill": "$ink", "gap": "$gap", "opacity": "$none", "children": [{ "id": "t", "type": "text", "content": "$word" }] }],
    }));
    let v = Variables::of(&d);
    assert_eq!(v.collections.iter().map(|c| (c.modes.len(), c.variables.len())).collect::<Vec<_>>(), [(2, 3), (2, 1)]);
    let a = at(&d, "a");
    let worth = v.shown_on(&d, a);
    let see = |id, k| kalka_parts::variables::resolve(d.style(id, k), &worth);
    assert_eq!((see(a, "background-color"), see(a, "gap"), d.text_of(at(&d, "t"))), ("#111111".into(), "9px".into(), "Hello".into()))
}

#[test]
fn an_instance_follows_its_component_but_for_what_it_changes() {
    let mut d = opened(json!({ "children": [
        { "id": "use", "type": "ref", "ref": "button", "x": 40, "width": 300, "descendants": {
            "label": { "content": "Send", "fill": "#000000", "name": "Action" }, "icon": { "enabled": false, "width": 20 }, "more": { "id": "more", "type": "rectangle", "width": 8 } } },
        button(),
    ] }));
    let (i, b) = (at(&d, "use"), at(&d, "button"));
    assert!(is_instance(&d, i) && component_of(&d, i) == Some(b));
    is(&d, i, &[("width", "300px"), ("height", "48px"), ("gap", "6px")]);
    assert_eq!((d.place(i), d.layer_name(i)), ((40.0, 0.0), "Button".into()));
    let kids: Vec<Id> = d.layers(i).collect();
    assert_eq!(kids.len(), 3);
    assert!(d.has_attr(kids[0], name::HIDDEN));
    is(&d, kids[0], &[("width", "20px"), ("height", "16px")]);
    is(&d, kids[1], &[("color", "#000000"), ("font-size", "14px")]);
    assert_eq!((d.text_of(kids[1]), d.layer_name(kids[1]), d.text_of(at(&d, "label"))), ("Send".into(), "Action".into(), "Button".into()));
    d.set_style(b, "gap", "10px");
    let label = d.children(at(&d, "label")).next().unwrap();
    d.set_text(label, "Other");
    is(&d, i, &[("gap", "10px"), ("width", "300px")]);
    assert_eq!(d.text_of(kids[1]), "Send")
}

#[test]
fn changes_written_as_pairs_are_read_too() {
    let d = opened(json!({ "children": [
        { "id": "use", "type": "ref", "ref": "button", "descendants": { "$$map": [["label", { "content": "Send" }], ["icon", { "width": 20 }], [3], 4] } },
        button(),
    ] }));
    let kids: Vec<Id> = d.layers(at(&d, "use")).collect();
    is(&d, kids[0], &[("width", "20px")]);
    assert_eq!((kids.len(), d.text_of(kids[1])), (2, "Send".into()))
}

#[test]
fn instances_in_components_go_wherever_these_are_used() {
    let d = opened(json!({ "children": [
        { "id": "use", "type": "ref", "ref": "card", "descendants": { "inner/label": { "content": "Deep" } } },
        { "id": "card", "type": "frame", "reusable": true, "children": [{ "id": "inner", "type": "ref", "ref": "button", "descendants": { "label": { "content": "Card's" }, "icon": { "width": 9 } } }] },
        button(),
        { "id": "lost", "type": "ref", "ref": "gone" },
        { "id": "self", "type": "frame", "reusable": true, "children": [{ "id": "again", "type": "ref", "ref": "self" }] },
    ] }));
    let words = |id| d.text_of(id);
    let inner = d.layers(at(&d, "use")).next().unwrap();
    assert!(is_instance(&d, inner));
    assert_eq!((words(inner), words(at(&d, "inner")), words(at(&d, "button"))), ("Deep".into(), "Card's".into(), "Button".into()));
    is(&d, d.layers(inner).next().unwrap(), &[("width", "9px")]);
    assert_eq!((d.layers(at(&d, "lost")).count(), d.layers(at(&d, "again")).count()), (0, 0))
}

#[test]
fn what_an_instance_puts_in_a_frame_goes_in_a_slot() {
    let d = opened(json!({ "children": [
        { "id": "panel", "type": "frame", "reusable": true, "layout": "vertical", "children": [
            { "id": "title", "type": "text", "content": "Title" }, { "id": "body", "type": "frame", "width": "fill_container", "children": [{ "id": "old", "type": "rectangle" }] }] },
        { "id": "one", "type": "ref", "ref": "panel", "descendants": { "body": { "children": [{ "id": "new", "type": "ref", "ref": "button", "width": "fill_container" }, { "id": "t", "type": "text", "content": "In" }] } } },
        { "id": "two", "type": "ref", "ref": "panel" },
        button(),
    ] }));
    let body = |i: &str| d.layers(at(&d, i)).nth(1).unwrap();
    assert!(slot_of(&d, at(&d, "body")).is_some());
    let kids: Vec<Id> = d.layers(body("one")).collect();
    assert_eq!((kids.len(), component_of(&d, kids[0]), kids[0]), (2, Some(at(&d, "button")), at(&d, "new")));
    is(&d, kids[0], &[("flex-grow", "1"), ("flex-basis", "0px"), ("width", "auto")]);
    assert_eq!(d.layers(body("two")).count(), 1);
}

#[test]
fn shapes_paints_and_pictures() {
    let v = json!({ "children": [
        { "id": "v", "type": "path", "width": 20, "height": 20, "geometry": "M5 5L15 5L15 15Z", "stroke": { "thickness": 1.5, "fill": "#ff0000", "dashPattern": [2, 3] } },
        { "id": "half", "type": "ellipse", "width": 10, "height": 10, "startAngle": 0, "sweepAngle": 90, "fill": "#00ff00" },
        { "id": "p", "type": "rectangle", "stroke": { "align": "inside", "thickness": 2, "fill": "#111;}<x" }, "fill": [
            { "type": "image", "url": "./a.png", "mode": "fit" }, { "type": "gradient", "gradientType": "linear", "rotation": 90, "colors": [{ "color": "#fff", "position": 0 }, { "color": "#000", "position": 1 }] }] },
    ] });
    let (d, _, added) = read("a", v.to_string().as_bytes(), &|f| (f == "./a.png").then(|| b"\x89PNG....".to_vec()), &|_| HashMap::new()).unwrap();
    let v = d.outer_html(at(&d, "v"));
    assert!(v.contains("d=\"M0 0L20 0L20 20Z\"") && v.contains("stroke-width=\"1.5\"") && v.contains("stroke-dasharray=\"2 3\""), "{v}");
    // From the right, against the clock: up.
    assert!(d.outer_html(at(&d, "half")).contains("M10 5A5 5 0 0 0 8.5355 1.4645A5 5 0 0 0 5 0L5 5Z"));
    let (p, file) = (at(&d, "p"), added.keys().next().unwrap());
    is(&d, p, &[("background-image", &format!("linear-gradient(-90deg, #fff 0%, #000 100%), url(\"../{file}\")")), ("background-size", "auto, contain"), ("outline", "2px solid #111x"), ("outline-offset", "-2px")])
}

/// What pen.dev writes since its layers are in pages.
#[test]
fn pages_strokes_and_icons_of_a_newer_file() {
    let d = opened(json!({ "version": "2.28", "children": [
        { "type": "page", "id": "p1", "name": "Home", "children": [
            { "id": "a", "type": "frame", "width": 100, "height": 40, "x": 10, "y": 20, "rotation": 90, "stroke": "#112233", "strokeWidth": 2, "strokeAlignment": "inner" },
            { "id": "s", "type": "frame", "width": 100, "height": 40, "stroke": "#112233", "strokeWidth": { "bottom": 3 } },
            { "id": "f", "type": "frame", "x": 50, "flipX": true, "layout": "vertical" },
            { "id": "i", "type": "icon", "library": "lucide", "icon": "plus", "width": 16, "height": 16, "fill": "#ff0000" }] },
        { "type": "page", "id": "p2", "children": [{ "id": "b", "type": "rectangle", "width": 9, "height": 9 }] },
    ] }));
    assert_eq!(d.pages().iter().map(|p| &*p.name).collect::<Vec<_>>(), ["Home", "Page 2"]);
    assert_eq!(d.parent(at(&d, "b")), Some(d.pages()[1].body));
    is(&d, at(&d, "a"), &[("outline", "2px solid #112233"), ("outline-offset", "-2px"), ("transform", "rotate(-90deg)"), ("transform-origin", "")]);
    // It turned about its corner, up and to the right.
    assert_eq!(d.place(at(&d, "a")), (-20.0, -50.0));
    is(&d, at(&d, "s"), &[("border-bottom-width", "3px"), ("border-top-width", "0px"), ("border-color", "#112233")]);
    is(&d, at(&d, "f"), &[("transform", "scale(-1, 1)"), ("transform-origin", "0 0")]);
    is(&d, at(&d, "i"), &[("font-family", "'lucide'"), ("font-size", "16px")]);
    assert_eq!(d.text_of(at(&d, "i")), "plus")
}

#[test]
fn icons_are_drawn_when_their_set_answers() {
    let v = json!({ "children": [
        { "id": "c", "type": "frame", "reusable": true, "children": [{ "id": "i", "type": "icon_font", "iconFontFamily": "lucide", "iconFontName": "plus", "width": 16, "height": 16, "fill": "#ff0000" }] },
        { "id": "use", "type": "ref", "ref": "c", "descendants": { "i": { "iconFontName": "x", "fill": "#00ff00" } } },
        { "id": "m", "type": "icon", "icon": "arrow_back", "width": 20, "height": 20 },
        { "id": "none", "type": "icon", "library": "lucide", "icon": "gone", "width": 20, "height": 20 },
    ] });
    let draw = |all: Vec<String>| {
        assert!(all.contains(&"material-symbols:arrow-back-outline-rounded".into()), "{all:?}");
        ["lucide:plus", "lucide:x", "material-symbols:arrow-back-rounded"].map(|n| (n.to_string(), format!("<svg viewBox=\"0 0 24 24\"><path d=\"M{} 0\"/></svg>", n.len()))).into()
    };
    let (d, ..) = read("a", v.to_string().as_bytes(), &|_| None, &draw).unwrap();
    let icon = |id| kalka_style::icon::icon_of(&d, id);
    let i = d.layers(at(&d, "use")).next().unwrap();
    assert_eq!([icon(at(&d, "i")), icon(i), icon(at(&d, "m"))], ["lucide:plus", "lucide:x", "material-symbols:arrow-back-rounded"]);
    is(&d, at(&d, "i"), &[("width", "16px"), ("color", "#ff0000")]);
    is(&d, i, &[("width", "16px"), ("color", "#00ff00")]);
    assert!(d.outer_html(i).contains("M8 0") && d.text_of(at(&d, "none")) == "gone")
}

#[test]
fn the_variants_of_a_component() {
    let variant = |id: &str, values: Value, wide: f32| json!({ "id": id, "type": "frame", "reusable": values, "width": wide, "stroke": "#000000", "strokeWidth": 1, "children": [{ "id": format!("{id}-t"), "type": "text", "content": id }] });
    let d = opened(json!({ "children": [{ "type": "page", "id": "p", "children": [
        { "id": "set", "type": "variants", "name": "Button", "reusable": { "Size": ["Small", "Large"], "State": ["On", "Off"] }, "children": [
            variant("so", json!({ "Size": "Small", "State": "On" }), 10.0), variant("lo", json!({ "Size": "Large", "State": "On" }), 20.0), variant("off", json!({ "State": "Off", "Size": "Large" }), 30.0)] },
        { "id": "usual", "type": "ref", "ref": "set" },
        { "id": "large", "type": "ref", "ref": "set", "variant": { "Size": "Large" }, "stroke": "#ff0000", "descendants": { "lo-t": { "content": "Go" } } },
    ] }] }));
    let set = at(&d, "set");
    assert!(kalka_parts::is_set(&d, set));
    assert_eq!((d.layer_name(set), kalka_parts::variants(&d, set).len()), ("Button".into(), 3));
    assert_eq!(kalka_parts::variant_values(&d, at(&d, "off")).into_iter().collect::<Vec<_>>(), [("Size".into(), "Large".into()), ("State".into(), "Off".into())]);
    assert_eq!((component_of(&d, at(&d, "usual")), component_of(&d, at(&d, "large"))), (Some(at(&d, "so")), Some(at(&d, "lo"))));
    assert_eq!(d.text_of(at(&d, "large")), "Go");
    is(&d, at(&d, "large"), &[("outline", "1px solid #ff0000")])
}

#[test]
fn a_component_made_out_of_another_is_whole() {
    let d = opened(json!({ "children": [
        button(),
        { "id": "danger", "type": "ref", "ref": "button", "reusable": true, "name": "Danger", "fill": "#ff0000", "descendants": { "label": { "content": "Delete" }, "icon": { "id": "cross", "type": "ellipse", "width": 5, "height": 5 } } },
        { "id": "last", "type": "ref", "ref": "danger", "reusable": true, "width": 90 },
        { "id": "use", "type": "ref", "ref": "last", "descendants": { "label": { "content": "Now" }, "cross": { "id": "two", "type": "ref", "ref": "button" } } },
        { "id": "words", "type": "text", "reusable": true, "content": "Hi" },
        { "id": "said", "type": "ref", "ref": "words", "x": 7, "content": "Bye" },
    ] }));
    for id in ["danger", "last"] {
        assert!(kalka_parts::is_component(&d, at(&d, id)) && d.text_of(at(&d, id)) == "Delete");
        is(&d, at(&d, id), &[("background-color", "#ff0000"), ("height", "48px")])
    }
    // An instance has the layers of its component: one that has others stands by itself.
    let u = at(&d, "use");
    let kids: Vec<Id> = d.layers(u).collect();
    assert_eq!((d.attr(u, name::KALKA_TYPE), kids.len(), component_of(&d, kids[0]), d.text_of(kids[1])), ("", 2, Some(at(&d, "button")), "Now".into()));
    assert_eq!((d.text_of(at(&d, "said")), d.place(at(&d, "said"))), ("Bye".into(), (7.0, 0.0)))
}

#[test]
fn an_instance_in_another_gives_its_place_to_one_of_another_component() {
    let d = opened(json!({ "children": [
        button(),
        { "id": "mark", "type": "frame", "reusable": true, "width": 5, "height": 5 },
        { "id": "card", "type": "frame", "reusable": true, "children": [{ "id": "inner", "type": "ref", "ref": "mark" }] },
        { "id": "use", "type": "ref", "ref": "card", "descendants": { "inner": { "id": "x", "type": "ref", "ref": "button", "descendants": { "label": { "content": "New" } } } } },
    ] }));
    let kids: Vec<Id> = d.layers(at(&d, "use")).collect();
    assert_eq!((kids.len(), component_of(&d, kids[0]), d.text_of(kids[0])), (1, Some(at(&d, "button")), "New".into()))
}

#[test]
fn components_and_variables_of_another_file() {
    let ui = json!({ "variables": { "accent": { "type": "color", "value": "#00ff00" } }, "children": [{ "type": "page", "id": "p", "children": [
        { "id": "button", "type": "frame", "reusable": true, "fill": "$accent", "children": [{ "id": "label", "type": "text", "content": "$5" }, { "id": "pic", "type": "rectangle", "fill": { "type": "image", "url": "a.png" } }] }] }] });
    let v = json!({ "imports": { "ui": "lib/ui.lib.pen", "gone": "none.pen" }, "children": [{ "type": "page", "id": "m", "name": "Main", "children": [
        { "id": "use", "type": "ref", "ref": "ui:button", "descendants": { "ui:label": { "fill": "$ui:accent" } } }] }] });
    let get = |f: &str| match f {
        "lib/ui.lib.pen" => Some(ui.to_string().into_bytes()),
        "lib/a.png" => Some(b"\x89PNG....".to_vec()),
        _ => None,
    };
    let (d, _, added) = read("a", v.to_string().as_bytes(), &get, &|_| HashMap::new()).unwrap();
    assert_eq!(d.pages().iter().map(|p| &*p.name).collect::<Vec<_>>(), ["Main", "ui"]);
    let (u, vars) = (at(&d, "use"), Variables::of(&d));
    assert_eq!((component_of(&d, u), added.len()), (Some(at(&d, "ui:button")), 1));
    let ink = d.style(d.layers(u).next().unwrap(), "color");
    assert_eq!((kalka_parts::variables::resolve(ink, &vars.shown()), &*vars.collections[0].variables[0].name), ("#00ff00".into(), "ui/accent"));
    assert_eq!(d.text_of(u), "$5")
}

#[test]
fn a_variable_goes_by_several_themes() {
    let all: Vec<Value> = [["Light", "Red"], ["Dark", "Red"], ["Light", "Blue"], ["Dark", "Blue"]].iter().map(|c| json!({ "id": c.concat(), "type": "frame", "theme": { "Mode": c[0], "Accent": c[1] }, "fill": "$c" })).collect();
    let d = opened(json!({
        "themes": { "Mode": ["Light", "Dark"], "Accent": ["Red", "Blue"] },
        "variables": { "c": { "type": "color", "value": [{ "value": "#aa0000" }, { "value": "#ff0000", "theme": { "Mode": "Dark" } }, { "value": "#0000aa", "theme": { "Accent": "Blue" } }, { "value": "#0000ff", "theme": { "Mode": "Dark", "Accent": "Blue" } }] } },
        "children": all,
    }));
    let v = Variables::of(&d);
    let see = |id: &str| kalka_parts::variables::resolve(d.style(at(&d, id), "background-color"), &v.shown_on(&d, at(&d, id)));
    assert_eq!(["LightRed", "DarkRed", "LightBlue", "DarkBlue"].map(see), ["#aa0000", "#ff0000", "#0000aa", "#0000ff"].map(String::from));
    assert_eq!(v.all().filter(|x| !x.1.hidden).count(), 1)
}

#[test]
fn what_is_no_document_says_so() {
    for (file, why) in [("{}", "no layers"), ("[", "not valid")] {
        let Err(e) = read("a", file.as_bytes(), &|_| None, &|_| HashMap::new()) else { panic!("{file}") };
        assert!(e.0.contains(why))
    }
    // Each shows the one before twice: 2 to the 40 layers.
    let mut all = vec![button()];
    for i in 0..40 {
        let of = if i == 0 { "button".into() } else { format!("c{}", i - 1) };
        all.push(json!({ "id": format!("c{i}"), "type": "frame", "reusable": true, "children": [{ "id": format!("a{i}"), "type": "ref", "ref": of }, { "id": format!("b{i}"), "type": "ref", "ref": of }] }))
    }
    assert!(read("a", json!({ "children": all }).to_string().as_bytes(), &|_| None, &|_| HashMap::new()).err().unwrap().0.contains("too many"))
}

/// `cargo test --release -p kalka-pen -- --ignored --nocapture`
#[test]
#[ignore]
fn how_long_a_large_file_takes() {
    let mut all = vec![button()];
    for i in 0..500 {
        let rows: Vec<Value> = (0..20).map(|k| json!({ "id": format!("r{i}-{k}"), "type": "ref", "ref": "button", "descendants": { "label": { "content": format!("{k}") } } })).collect();
        all.push(json!({ "id": format!("f{i}"), "type": "frame", "layout": "vertical", "x": i * 500, "children": rows }))
    }
    let s = json!({ "children": all }).to_string();
    let t = kalka_here::Instant::now();
    let (d, ..) = read("a", s.as_bytes(), &|_| None, &|_| HashMap::new()).unwrap();
    println!("{} layers in {:?}", d.walk(d.pages()[0].body).count(), t.elapsed())
}
