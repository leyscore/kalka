// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use super::*;
use kalka_doc::name;
use kalka_files::Writer;
use kalka_parts::styles::{StyleUse, style_named, style_used};
use kalka_parts::variables::Variables;
use kalka_parts::{component_of, is_instance};
use serde_json::json;

/// A file with one artboard, `Home`, whose corner is 100 along and 50 down.
fn file(layers: Value, ux: Value, told: Value) -> Vec<u8> {
    let shared = json!({ "artboards": { "home": { "name": "Home", "x": 100, "y": 50, "width": 400, "height": 300 } }, "resources": { "meta": { "ux": ux } } });
    let page = json!({ "children": [{ "type": "artboard", "id": "home-1", "artboard": { "ref": "home", "children": layers }, "style": { "fill": solid(255, 255, 255) } }] });
    let mut w = Writer::new(vec![]);
    for (name, v) in [("artwork/artboard-1/graphics/graphicContent.agc", page), (SHARED, shared), ("interactions/interactions.json", told)] {
        w.add(name, v.to_string().as_bytes()).unwrap()
    }
    w.add("resources/photo", b"\x89PNG\r\n\x1a\n-").unwrap();
    w.end().unwrap().0
}
fn opened(layers: Value) -> Doc {
    read("a", &file(layers, Value::Null, Value::Null)).unwrap().0
}
fn solid(r: u8, g: u8, b: u8) -> Value {
    json!({ "type": "solid", "color": { "mode": "RGB", "value": { "r": r, "g": g, "b": b } } })
}
/// A layer called by its id, with what it says for its kind and its style.
fn layer(id: &str, [x, y]: [f64; 2], kind: &str, says: Value, style: Value) -> Value {
    json!({ "type": kind, "id": id, "name": id, "transform": { "a": 1, "b": 0, "c": 0, "d": 1, "tx": x, "ty": y }, kind: says, "style": style })
}
fn rect(id: &str, at: [f64; 2], [w, h]: [f64; 2], style: Value) -> Value {
    layer(id, at, "shape", json!({ "type": "rect", "x": 0, "y": 0, "width": w, "height": h }), style)
}
fn words(id: &str, at: [f64; 2], says: &str) -> Value {
    let mut t = layer(id, at, "text", json!({ "frame": { "type": "positioned" }, "rawText": says, "paragraphs": [{ "lines": [[{ "x": 0, "y": 0, "from": 0, "to": says.len() }]] }] }), json!({ "fill": solid(0, 0, 0), "font": { "family": "Inter", "style": "Bold", "size": 20 } }));
    t["meta"]["ux"]["rangedStyles"] = json!([{ "length": says.len(), "fontFamily": "Inter", "fontStyle": "Bold", "fontSize": 20, "charSpacing": 0, "fill": { "value": 0xFF000000u32 } }]);
    t
}
fn group(id: &str, at: [f64; 2], kids: Value, ux: Value) -> Value {
    let mut g = layer(id, at, "group", json!({ "children": kids }), Value::Null);
    g["meta"]["ux"] = ux;
    g
}
fn named(d: &Doc, name: &str) -> Id {
    d.pages().iter().flat_map(|p| d.walk(p.body)).find(|i| d.is_layer(*i) && d.layer_name(*i) == name).unwrap_or_else(|| panic!("no {name}"))
}
fn by_id(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no {id}"))
}
fn is(d: &Doc, id: Id, all: &[(&str, &str)]) {
    for (k, v) in all {
        assert_eq!(d.style(id, k), *v, "{k} of {}", d.outer_html(id))
    }
}

#[test]
fn layers_stand_where_they_are_on_their_artboard() {
    let mut round = rect("Card", [110.0, 60.0], [80.0, 40.0], json!({ "fill": solid(255, 0, 0), "stroke": { "type": "solid", "color": solid(0, 0, 0)["color"], "width": 2, "align": "inside" }, "opacity": 0.5 }));
    round["shape"]["r"] = json!([4, 8, 4, 8]);
    round["meta"]["ux"] = json!({ "constraintRight": true, "constraintTop": true });
    let d = opened(json!([group("Row", [100.0, 50.0], json!([rect("In", [30.0, 20.0], [10.0, 10.0], json!({ "fill": solid(0, 0, 255) }))]), Value::Null), round]));
    is(&d, by_id(&d, "home-1"), &[("width", "400px"), ("height", "300px"), ("overflow", "hidden"), ("background-color", "#ffffff")]);
    is(&d, named(&d, "Card"), &[("right", "310px"), ("left", ""), ("top", "10px"), ("width", "80px"), ("background-color", "#ff0000"), ("border-radius", "4px 8px 4px 8px"), ("outline-offset", "-2px"), ("opacity", "0.5")]);
    // A group is as large as what it holds.
    is(&d, named(&d, "Row"), &[("left", "30px"), ("top", "20px"), ("width", "10px")]);
    is(&d, named(&d, "In"), &[("left", "0px"), ("top", "0px")]);
}

#[test]
fn a_polygon_has_its_corners_rounded_and_a_flat_line_shows() {
    let points = json!({ "type": "polygon", "points": [{ "x": 50, "y": 0 }, { "x": 100, "y": 100 }, { "x": 0, "y": 100 }] });
    let mut soft = points.clone();
    soft["uxdesign#cornerRadius"] = 10.into();
    let line = json!({ "stroke": solid(0, 0, 0) });
    let d = opened(json!([
        layer("Sharp", [0.0; 2], "shape", points, json!({ "fill": solid(1, 2, 3) })),
        layer("Soft", [0.0; 2], "shape", soft, json!({ "fill": solid(1, 2, 3) })),
        layer("Line", [100.0, 60.0], "shape", json!({ "type": "path", "path": "M 0 0 L 70 0" }), line),
    ]));
    let [sharp, soft] = ["Sharp", "Soft"].map(|n| d.inner_html(named(&d, n)));
    assert!(!sharp.contains('C') && soft.matches('C').count() == 3, "{soft}");
    is(&d, named(&d, "Line"), &[("width", "70px"), ("height", "1px"), ("top", "10px")]);
}

#[test]
fn glass_shows_what_is_behind_it() {
    let glass = |light: f64, seen: f64| json!({ "fill": solid(255, 255, 255), "filters": [{ "type": "uxdesign#blur", "params": { "blurAmount": 8, "brightnessAmount": light, "fillOpacity": seen, "backgroundEffect": true } }] });
    let mut star = layer("Star", [100.0, 50.0], "shape", json!({ "type": "path", "path": "M0 0L10 0L5 10Z" }), glass(0.0, 0.0));
    star["style"]["filters"][0]["global"] = true.into();
    let d = opened(json!([rect("Dark", [0.0; 2], [9.0; 2], glass(-25.0, 0.0)), rect("Light", [0.0; 2], [9.0; 2], glass(25.0, 0.5)), star]));
    is(&d, named(&d, "Dark"), &[("backdrop-filter", "blur(8px) brightness(0.667) contrast(1.5)"), ("background-color", "")]);
    is(&d, named(&d, "Light"), &[("backdrop-filter", "blur(8px) contrast(0.667) brightness(1.5)"), ("background-color", "rgba(255, 255, 255, 0.5)")]);
    // One that is no box is cut along its outline.
    let star = named(&d, "Star");
    assert!(d.style(star, "clip-path").starts_with("path(") && d.inner_html(star).contains("fill=\"none\""), "{}", d.outer_html(star));
}

#[test]
fn a_picture_fills_its_box_and_its_shadow_follows_it() {
    let shadow = json!([{ "type": "dropShadow", "params": { "dropShadows": [{ "dx": 1, "dy": 2, "r": 3, "color": solid(0, 0, 0)["color"] }] } }]);
    let photo = json!({ "type": "pattern", "pattern": { "width": 10, "height": 10, "meta": { "ux": { "scaleBehavior": "cover", "uid": "photo" } } } });
    let (d, _, added) = read("a", &file(json!([rect("Photo", [0.0; 2], [90.0, 40.0], json!({ "fill": photo, "filters": shadow })), rect("Box", [0.0; 2], [90.0, 40.0], json!({ "fill": solid(9, 9, 9), "filters": shadow }))]), Value::Null, Value::Null)).unwrap();
    let at = named(&d, "Photo");
    let html = d.outer_html(at);
    assert!(html.starts_with("<img") && added.len() == 1 && added.keys().all(|p| html.contains(&format!("src=\"../{p}\""))), "{html}");
    is(&d, at, &[("object-fit", "cover"), ("filter", "drop-shadow(1px 2px 3px #000000)")]);
    is(&d, named(&d, "Box"), &[("box-shadow", "1px 2px 6px #000000"), ("filter", "")]);
}

#[test]
fn a_mask_cuts_its_group() {
    let mut round = rect("m", [5.0, 5.0], [20.0, 20.0], Value::Null);
    round["shape"]["r"] = json!([3, 3, 3, 3]);
    let d = opened(json!([group("Cut", [100.0, 50.0], json!([rect("Wide", [0.0; 2], [200.0, 200.0], json!({ "fill": solid(1, 1, 1) }))]), json!({ "clipPathResources": { "children": [round] } }))]));
    is(&d, named(&d, "Cut"), &[("overflow", "hidden"), ("border-radius", "3px"), ("left", "5px"), ("width", "20px")]);
    is(&d, named(&d, "Wide"), &[("left", "-5px"), ("top", "-5px"), ("width", "200px")]);
}

#[test]
fn colours_and_letters_of_the_library_are_shared() {
    let element = |name: &str, kind: &str, content: Value| json!({ "name": name, "representations": [{ "type": kind, "content": content }] });
    let letters = json!({ "fontFamily": "Inter", "fontStyle": "Bold", "fontSize": 20, "charSpacing": 0, "lineSpacing": 0, "fontColor": { "value": 0xFF000000u32 } });
    let ux = json!({ "documentLibrary": { "elements": [
        element("Brand", "application/vnd.adobe.xdcolor+json", solid(20, 40, 60)["color"].clone()),
        element("", "application/vnd.adobe.xdcolor+json", solid(255, 0, 0)["color"].clone()),
        element("Title", "application/vnd.adobe.characterstyle+json", letters),
    ] } });
    let d = read("a", &file(json!([rect("Card", [0.0; 2], [9.0; 2], json!({ "fill": solid(20, 40, 60) })), words("Hi", [100.0, 70.0], "Hello")]), ux, Value::Null)).unwrap().0;
    let v = Variables::of(&d);
    let all: Vec<&str> = v.collections[0].variables.iter().map(|x| &*x.name).collect();
    assert_eq!(all, ["Brand", "FF0000"]);
    // The colour of a layer is the variable by its name in CSS, never an empty one.
    is(&d, named(&d, "Card"), &[("background-color", "var(--color-brand)")]);
    let hi = named(&d, "Hi");
    is(&d, hi, &[("font-size", "20px"), ("font-weight", "700"), ("color", "#000000")]);
    let style = style_used(&d, hi, StyleUse::Text).expect("a style");
    assert_eq!(d.layer_name(style_named(&d, &style).unwrap()), "Title");
}

/// A button of two layers, with the state shown when the pointer is on it.
fn button() -> Value {
    let state = |id: &str, name: &str, red: u8, ux: Value| {
        let mut s = group(id, [0.0; 2], json!([rect(&format!("{id}-back"), [0.0; 2], [80.0, 30.0], json!({ "fill": solid(red, 0, 0) })), words(&format!("{id}-says"), [10.0, 20.0], "Go")]), ux);
        s["name"] = name.into();
        (s["group"]["children"][0]["name"], s["group"]["children"][1]["name"]) = ("Back".into(), "Says".into());
        s
    };
    state("main", "Button", 0, json!({ "symbolId": "button", "states": [state("over", "Hover", 200, json!({ "stateId": "over-state" }))] }))
}
/// A copy of it that says this.
fn copy(id: &str, says: &str) -> Value {
    let mut g = group(id, [100.0, 50.0], json!([rect(&format!("{id}-b"), [0.0; 2], [80.0, 30.0], json!({ "fill": solid(0, 0, 0) })), words(&format!("{id}-s"), [10.0, 20.0], says)]), json!({ "symbolId": "button", "syncMap": { "main-back": format!("{id}-b"), "main-says": format!("{id}-s") } }));
    g["name"] = "Button".into();
    (g["group"]["children"][0]["name"], g["group"]["children"][1]["name"]) = ("Back".into(), "Says".into());
    g
}

#[test]
fn components_stand_on_their_own_page_and_copies_keep_what_they_change() {
    let d = read("a", &file(json!([copy("one", "Go"), copy("two", "Stop")]), json!({ "symbols": [button()] }), Value::Null)).unwrap().0;
    assert_eq!(d.pages().iter().map(|p| &*p.name).collect::<Vec<_>>(), ["Page 1", "Components"]);
    let main = by_id(&d, "main");
    for id in ["one", "two"] {
        assert!(is_instance(&d, by_id(&d, id)) && component_of(&d, by_id(&d, id)) == Some(main));
    }
    // Its two states are one set.
    let set = d.parent(main).unwrap();
    assert_eq!((d.attr(set, name::KALKA_TYPE), &*d.layer_name(set)), ("component-set", "Button"));
    let [one, two] = ["one", "two"].map(|id| d.attr(by_id(&d, id), name::KALKA_PROPS));
    assert!(!one.contains("two-s") && !one.contains("\"field\""), "{one}");
    assert!(two.contains("two-s") && !two.contains("two-b"), "{two}");
}

#[test]
fn taps_lead_to_artboards_and_states() {
    let ux = json!({ "symbols": [button()] });
    let tap = |action: &str, to: &str| json!([{ "action": action, "triggerEvent": "tap", "properties": { "destination": to, "transition": "slide-left", "duration": 0.4, "easing": "ease-out" } }]);
    let told = json!({ "homeArtboard": "home-1", "interactions": { "Link": tap("artboard-transition", "home-1"), "one": tap("state-transition", "over-state"), "Lost": tap("artboard-transition", "gone") } });
    let layers = json!([rect("Link", [0.0; 2], [9.0; 2], json!({ "fill": solid(1, 1, 1) })), rect("Lost", [0.0; 2], [9.0; 2], json!({ "fill": solid(1, 1, 1) })), copy("one", "Go")]);
    let d = read("a", &file(layers, ux, told)).unwrap().0;
    let of = |n: &str| kalka_proto::model::read(&d, by_id(&d, n));
    assert_eq!(of("Link")[0].actions[0].to, "home-1");
    assert_eq!(of("one")[0].actions[0].to, "over");
    assert!(of("Lost").is_empty());
}

#[test]
fn what_is_no_design_is_refused() {
    let of = |b: &[u8]| read("a", b).err().unwrap().0;
    assert!(of(b"hello").contains("not an Adobe XD document"));
    let mut w = Writer::new(vec![]);
    w.add("manifest", b"{}").unwrap();
    assert!(of(&w.end().unwrap().0).contains("holds no Adobe XD document"));
    // One that says nonsense opens with what is left.
    let odd = json!([null, 3, { "type": "group" }, { "type": "shape", "shape": { "type": "rect", "width": "x" } }, { "type": "text", "text": [] }, { "type": "shape", "shape": { "type": "polygon", "points": [1], "uxdesign#cornerRadius": 1e300 } }]);
    assert!(read("a", &file(odd, json!({ "symbols": [{}, 4], "documentLibrary": [] }), json!({ "interactions": [] }))).is_ok());
}
