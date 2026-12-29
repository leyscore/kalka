// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use super::*;
use kalka_doc::{Id, name};
use kalka_files::Writer;
use kalka_parts::styles::{StyleUse, style_used};
use kalka_parts::variables::Variables;
use kalka_parts::{component_of, is_component, is_instance, is_set, watch};
use serde_json::json;

fn zipped(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut w = Writer::new(vec![]);
    for (name, b) in files {
        w.add(name, b).unwrap()
    }
    w.end().unwrap().0
}
/// A file of one page, with these layers, and what else goes with it.
fn file(layers: &[Value], more: &[(&str, Value)]) -> Vec<u8> {
    let mut all = vec![("manifest.json".to_string(), json!({ "files": [{ "id": "f", "name": "Shop" }] })), ("files/f/pages/p.json".into(), json!({ "id": "p", "name": "Home" }))];
    let tops: Vec<&str> = layers.iter().filter(|l| word(l, "parentId") == ROOT).map(|l| word(l, "id")).collect();
    all.push((format!("files/f/pages/p/{ROOT}.json"), json!({ "id": ROOT, "type": "frame", "shapes": tops })));
    all.extend(layers.iter().map(|l| (format!("files/f/pages/p/{}.json", word(l, "id")), l.clone())));
    all.extend(more.iter().map(|(n, v)| (format!("files/f/{n}"), v.clone())));
    let all: Vec<(String, String)> = all.into_iter().map(|(n, v)| (n, v.to_string())).collect();
    zipped(&all.iter().map(|(n, v)| (n.as_str(), v.as_bytes())).collect::<Vec<_>>())
}
fn opened(layers: &[Value], more: &[(&str, Value)]) -> Doc {
    read("a", &file(layers, more)).unwrap().0
}
/// A layer of this kind and name, which is its id too, in another, where it is on the page.
fn layer(kind: &str, id: &str, up: &str, [x, y, w, h]: [f64; 4], more: Value) -> Value {
    let mut v = json!({
        "id": id, "name": id, "type": kind, "parentId": up, "frameId": up, "x": x, "y": y, "width": w, "height": h,
        "selrect": { "x": x, "y": y, "width": w, "height": h }, "showContent": true,
        "points": [{ "x": x, "y": y }, { "x": x + w, "y": y }, { "x": x + w, "y": y + h }, { "x": x, "y": y + h }],
    });
    v.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    v
}
fn fill(color: &str) -> Value {
    json!([{ "fillColor": color, "fillOpacity": 1 }])
}
fn words(s: &str) -> Value {
    json!({ "growType": "auto-width", "content": { "type": "root", "children": [{ "type": "paragraph-set", "children": [{ "type": "paragraph", "children": [
        { "text": s, "fontFamily": "Inter", "fontSize": "16", "fontWeight": "600", "lineHeight": "1.2", "letterSpacing": "0", "fills": fill("#000000") },
    ] }] }] } })
}
fn named(d: &Doc, name: &str) -> Id {
    let all: Vec<Id> = d.pages().iter().flat_map(|p| d.walk(p.body)).filter(|i| d.is_layer(*i) && d.layer_name(*i) == name).collect();
    *all.first().unwrap_or_else(|| panic!("no {name}"))
}
fn is(d: &Doc, id: Id, all: &[(&str, &str)]) {
    for (k, v) in all {
        assert_eq!(d.style(id, k), *v, "{k} of {}", d.outer_html(id))
    }
}
fn row(more: Value) -> Value {
    let mut v = json!({ "layout": "flex", "layoutFlexDir": "row", "layoutAlignItems": "center", "layoutJustifyContent": "start", "layoutGap": { "rowGap": 0, "columnGap": 8 },
        "layoutPadding": { "p1": 4, "p2": 12, "p3": 4, "p4": 12 }, "layoutPaddingType": "multiple" });
    v.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    v
}

#[test]
fn layers_stand_where_they_stood() {
    let d = opened(&[
        layer("frame", "Board", ROOT, [100.0, 50.0, 200.0, 100.0], json!({ "showContent": false, "fills": fill("#ff0000"), "shapes": ["Box", "Dot", "Words"] })),
        layer("rect", "Box", "Board", [110.0, 60.0, 20.0, 20.0], json!({ "fills": fill("#00ff00"), "r1": 4, "r2": 4, "r3": 4, "r4": 4 })),
        layer("circle", "Dot", "Board", [280.0, 130.0, 10.0, 10.0], json!({ "constraintsH": "right", "constraintsV": "bottom", "hidden": true })),
        layer("text", "Words", "Board", [110.0, 90.0, 60.0, 20.0], words("Hi <b>")),
    ], &[]);
    assert_eq!((d.pages().len(), d.pages()[0].name.as_str()), (1, "Home"));
    assert_eq!(d.place(named(&d, "Board")), (100.0, 50.0));
    is(&d, named(&d, "Board"), &[("width", "200px"), ("overflow", "hidden"), ("background-color", "#ff0000")]);
    is(&d, named(&d, "Box"), &[("left", "10px"), ("top", "10px"), ("border-radius", "4px")]);
    is(&d, named(&d, "Dot"), &[("right", "10px"), ("bottom", "10px")]);
    assert!(d.has_attr(named(&d, "Dot"), name::HIDDEN));
    assert_eq!(d.text_of(named(&d, "Words")).trim(), "Hi <b>");
    is(&d, named(&d, "Words"), &[("font-family", "Inter"), ("font-weight", "600")]);
    assert!(!d.is_saved() && !d.can_undo())
}

#[test]
fn a_layout_is_a_line_from_the_last_of_its_list() {
    let d = opened(&[
        layer("frame", "Bar", ROOT, [0.0, 0.0, 100.0, 28.0], row(json!({ "layoutItemHSizing": "auto", "layoutItemVSizing": "fix", "shapes": ["B", "A"] }))),
        layer("rect", "A", "Bar", [12.0, 4.0, 20.0, 20.0], json!({})),
        layer("rect", "B", "Bar", [40.0, 4.0, 20.0, 20.0], json!({})),
    ], &[]);
    let bar = named(&d, "Bar");
    assert_eq!(d.layers(bar).map(|k| d.layer_name(k)).collect::<Vec<_>>(), ["A", "B"]);
    // The page would hold it back with `fit-content`.
    is(&d, bar, &[("display", "flex"), ("width", "max-content"), ("height", "28px"), ("align-items", "center"), ("padding", "4px 12px")])
}

#[test]
fn layers_that_overlap_in_a_line_go_back_by_as_much() {
    let mut bar = row(json!({ "shapes": ["B", "A"] }));
    bar["layoutGap"]["columnGap"] = json!(-6);
    let d = opened(&[
        layer("frame", "Bar", ROOT, [0.0, 0.0, 100.0, 28.0], bar),
        layer("rect", "A", "Bar", [12.0, 4.0, 20.0, 20.0], json!({})),
        layer("rect", "B", "Bar", [26.0, 4.0, 20.0, 20.0], json!({})),
    ], &[]);
    assert!(!d.outer_html(named(&d, "A")).contains("-6px") && d.outer_html(named(&d, "B")).contains("-6px"))
}

/// A button, and a copy of it with other words, moved and wider.
fn button() -> Vec<Value> {
    let mut said = words("Buy");
    said["shapeRef"] = "Label".into();
    said["touched"] = json!(["content-group"]);
    said["name"] = "Label".into();
    vec![
        layer("frame", "Button", ROOT, [0.0, 0.0, 100.0, 40.0], json!({ "mainInstance": true, "componentRoot": true, "componentId": "c", "componentFile": "f", "fills": fill("#0000ff"), "shapes": ["Ground", "Label"] })),
        layer("rect", "Ground", "Button", [0.0, 0.0, 100.0, 40.0], json!({ "fills": fill("#111111") })),
        layer("text", "Label", "Button", [20.0, 10.0, 60.0, 20.0], words("Label")),
        layer("frame", "Used", ROOT, [300.0, 0.0, 100.0, 40.0], json!({ "componentRoot": true, "componentId": "c", "componentFile": "f", "shapeRef": "Button", "fills": fill("#0000ff"), "shapes": ["Ground2", "Label2"] })),
        layer("rect", "Ground2", "Used", [300.0, 0.0, 100.0, 40.0], json!({ "shapeRef": "Ground", "name": "Ground", "fills": fill("#111111") })),
        layer("text", "Label2", "Used", [330.0, 10.0, 60.0, 20.0], said),
    ]
}
fn component() -> (&'static str, Value) {
    ("components/c.json", json!({ "id": "c", "name": "Button", "path": "Forms", "mainInstanceId": "Button", "mainInstancePage": "p" }))
}

#[test]
fn a_copy_follows_its_component_but_for_what_it_changes() {
    let mut d = opened(&button(), &[component()]);
    let (main, used) = (named(&d, "Forms/Button"), named(&d, "Used"));
    assert!(is_component(&d, main) && is_instance(&d, used) && component_of(&d, used) == Some(main));
    watch(&mut d);
    let of = |d: &Doc, up: Id, name: &str| d.walk(up).skip(1).find(|i| d.is_layer(*i) && d.layer_name(*i) == name).unwrap();
    let (ground, label) = (of(&d, main, "Ground"), of(&d, main, "Label"));
    d.begin("Edit");
    d.set_styles(ground, &[("background-color", "#222222")]);
    d.set_styles(label, &[("font-size", "20px"), ("left", "22px")]);
    d.commit();
    is(&d, of(&d, used, "Ground"), &[("background-color", "#222222")]);
    let label = of(&d, used, "Label");
    is(&d, label, &[("font-size", "20px"), ("left", "30px")]);
    assert_eq!(d.text_of(label).trim(), "Buy");
    assert_eq!(d.place(used), (300.0, 0.0))
}

#[test]
fn variants_make_a_set() {
    let one = |id: &str, y: f64, of: &str| layer("frame", id, "Set", [0.0, y, 50.0, 20.0], json!({ "mainInstance": true, "componentRoot": true, "componentId": of, "componentFile": "f", "variantId": "Set" }));
    let of = |id: &str, main: &str, size: &str| json!({ "id": id, "name": "Button", "mainInstanceId": main, "mainInstancePage": "p", "variantId": "Set", "variantProperties": [{ "name": "Size", "value": size }] });
    let d = opened(
        &[layer("frame", "Set", ROOT, [0.0, 0.0, 50.0, 60.0], json!({ "isVariantContainer": true, "shapes": ["a", "b"] })), one("a", 0.0, "1"), one("b", 40.0, "2")],
        &[("components/1.json", of("1", "a", "Small")), ("components/2.json", of("2", "b", "Big, or so"))],
    );
    let set = named(&d, "Set");
    assert!(is_set(&d, set));
    assert_eq!(d.layers(set).map(|k| d.layer_name(k)).collect::<Vec<_>>(), ["Size=Small", "Size=Big  or so"])
}

#[test]
fn tokens_are_variables_with_their_modes() {
    let size = |v: &str| json!({ "$type": "sizing", "$value": v });
    let color = |v: &str| json!({ "$type": "color", "$value": v });
    let tokens = json!({
        "$metadata": { "tokenSetOrder": ["Base", "Theme/Light", "Theme/Dark"], "activeSets": ["Base", "Theme/Dark"] },
        "$themes": [],
        "Base": { "unit": size("4"), "big": size("round({unit} * 2.6) + 1rem / 2"), "loop": size("{loop} + 1"), "same": size("{unit}"),
            "none": size("{gone} * 2"), "bold": { "$type": "fontWeights", "$value": "Semi Bold" },
            "title": { "$type": "typography", "$value": { "fontFamilies": ["Inter"], "fontSizes": "16", "fontWeights": "{bold}", "lineHeights": "1.2" } } },
        "Theme/Light": { "ink": color("#000000") },
        "Theme/Dark": { "ink": color("#ffffff") },
    });
    let mut text = words("Hi");
    text["appliedTokens"] = json!({ "typography": "title" });
    let d = opened(&[
        layer("rect", "Box", ROOT, [0.0, 0.0, 18.0, 5.0], json!({ "fills": fill("#ffffff"), "appliedTokens": { "width": "big", "height": "unit", "fill": "ink" } })),
        layer("text", "Words", ROOT, [0.0, 40.0, 60.0, 20.0], text),
    ], &[("tokens.json", tokens)]);
    let v = Variables::of(&d);
    let sets: Vec<(&str, Vec<&str>)> = v.collections.iter().map(|c| (c.name.as_str(), c.modes.iter().map(|m| m.name.as_str()).collect())).collect();
    assert_eq!(sets, [("Base", vec!["Mode 1"]), ("Theme", vec!["Light", "Dark"])]);
    assert_eq!(v.collections[1].shown, 1, "the set in use is the mode shown");
    let base = &v.collections[0];
    let worth = |name: &str| base.variables.iter().find(|x| x.name == name).map(|x| base.value(x, 0).to_string());
    assert_eq!((worth("unit").as_deref(), worth("big").as_deref(), worth("bold").as_deref()), (Some("4px"), Some("18px"), Some("600")));
    assert!(worth("same").unwrap().starts_with("var("), "one that is another stays so");
    assert_eq!((worth("loop"), worth("none")), (None, None));
    // A value changed by hand since is no longer its token's.
    let var = |c: usize, name: &str| format!("var({})", v.collections[c].variables.iter().find(|x| x.name == name).unwrap().prop);
    is(&d, named(&d, "Box"), &[("width", &var(0, "big")), ("height", "5px"), ("background-color", &var(1, "ink"))]);
    assert!(style_used(&d, named(&d, "Words"), StyleUse::Text).is_some())
}

#[test]
fn library_colors_are_followed() {
    let from = json!([{ "fillColor": "#ff0000", "fillOpacity": 1, "fillColorRefId": "red", "fillColorRefFile": "f" }]);
    let d = opened(&[layer("rect", "Box", ROOT, [0.0, 0.0, 9.0, 9.0], json!({ "fills": from }))], &[("colors/red.json", json!({ "id": "red", "name": "Red", "path": "Brand", "color": "#ff0000", "opacity": 1 }))]);
    let v = Variables::of(&d);
    let red = &v.collections[0].variables[0];
    assert_eq!(red.name, "Brand/Red");
    is(&d, named(&d, "Box"), &[("background-color", &format!("var({})", red.prop))])
}

#[test]
fn a_mask_cuts_its_group() {
    let d = opened(&[
        layer("group", "Cut", ROOT, [10.0, 10.0, 50.0, 50.0], json!({ "maskedGroup": true, "shapes": ["Mask", "Under"] })),
        layer("circle", "Mask", "Cut", [10.0, 10.0, 50.0, 50.0], json!({ "fills": fill("#000000") })),
        layer("rect", "Under", "Cut", [0.0, 0.0, 100.0, 100.0], json!({ "fills": fill("#ff0000") })),
    ], &[]);
    let cut = named(&d, "Cut");
    is(&d, cut, &[("overflow", "hidden"), ("border-radius", "50%")]);
    assert_eq!(d.layers(cut).count(), 1)
}

#[test]
fn drawings_are_drawn_from_their_own_corner() {
    let d = opened(&[layer("path", "Line", ROOT, [100.0, 100.0, 20.0, 10.0], json!({ "content": "M100,100L120,110L100,110Z", "fills": fill("#0000ff") }))], &[]);
    let line = named(&d, "Line");
    assert_eq!((d.node(line).tag(), d.place(line)), ("svg", (100.0, 100.0)));
    let html = d.outer_html(line);
    assert!(html.contains("L20 10") && html.contains("#0000ff"), "{html}")
}

#[test]
fn clicks_lead_to_frames() {
    let click = |to: Value| json!({ "interactions": [to] });
    let d = opened(&[
        layer("rect", "Go", ROOT, [0.0, 0.0, 9.0, 9.0], click(json!({ "eventType": "click", "actionType": "navigate", "destination": "Two" }))),
        layer("rect", "Out", ROOT, [0.0, 0.0, 9.0, 9.0], click(json!({ "eventType": "click", "actionType": "open-url", "url": "javascript:alert(1)" }))),
        layer("frame", "Two", ROOT, [50.0, 0.0, 9.0, 9.0], json!({})),
    ], &[]);
    let of = |k: &str| kalka_proto::model::read(&d, named(&d, k));
    assert_eq!(of("Go")[0].actions[0].to, "Two");
    assert!(of("Out").is_empty(), "only addresses of the web")
}

#[test]
fn pictures_come_along() {
    let more = [("media/m.json", json!({ "id": "m", "mediaId": "o" }))];
    let one = layer("rect", "Photo", ROOT, [0.0, 0.0, 40.0, 20.0], json!({ "fills": [{ "fillOpacity": 1, "fillImage": { "id": "m", "width": 4, "height": 2, "keepAspectRatio": true } }] }));
    let mut parts: Vec<(String, Vec<u8>)> = vec![];
    let b = file(&[one], &more);
    let mut r = Cursor::new(&b);
    let all = Index::open(&mut r).unwrap();
    for n in all.names().map(String::from).collect::<Vec<_>>() {
        parts.push((n.clone(), all.read(&mut r, &n).unwrap()))
    }
    parts.push(("objects/o.png".into(), b"\x89PNG\r\n\x1a\nhere".to_vec()));
    let (d, _, added) = read("a", &zipped(&parts.iter().map(|(n, b)| (n.as_str(), b.as_slice())).collect::<Vec<_>>())).unwrap();
    let (path, bytes) = added.iter().next().unwrap();
    assert!(d.outer_html(named(&d, "Photo")).contains(path.as_str()) && bytes.ends_with(b"here"))
}

#[test]
fn a_damaged_file_opens_or_is_refused() {
    let page = ("files/f/pages/p.json", &b"{}"[..]);
    for b in [&b""[..], &OLD, b"PK\x03\x04", &zipped(&[("a.txt", b"a")]), &zipped(&[("manifest.json", b"{\"files\":[]}")]), &zipped(&[("manifest.json", b"[1"), page])] {
        assert!(read("a", b).is_err())
    }
    // Fields of another kind than they are to be, sizes that are none, layers in themselves.
    let odd = [json!({}), json!(null), json!("x"), json!([]), json!(-1), json!(1e300), json!([[[]]]), json!([{}]), json!(["x"]), json!(true), json!("(((((1")];
    let fields = [
        "selrect", "transform", "points", "content", "fills", "strokes", "shadow", "blur", "shapes", "layout", "layoutGap", "layoutPadding", "layoutGridColumns", "layoutGridCells", "layoutItemMargin", "r1", "opacity", "rotation",
        "interactions", "appliedTokens", "touched", "shapeRef", "componentId", "variantId", "metadata", "svgAttrs", "parentId", "growType", "name",
    ];
    for kind in ["frame", "group", "rect", "circle", "path", "bool", "image", "text", "svg-raw", "none"] {
        for o in &odd {
            let mut layers: Vec<Value> = fields.iter().enumerate().map(|(i, f)| {
                let mut l = layer(kind, &format!("l{i}"), ROOT, [0.0, 0.0, 10.0, 10.0], row(words("héé\u{1F600}")));
                l["shapes"] = json!(["x", format!("l{i}")]);
                l["maskedGroup"] = true.into();
                l["mainInstance"] = true.into();
                l[*f] = o.clone();
                l
            }).collect();
            layers.push(layer("rect", "x", "l0", [0.0; 4], json!({})));
            let tokens = json!({ "$metadata": o, "$themes": o, "set": o, "one": { "a": { "$type": "sizing", "$value": o }, "b": { "$type": "typography", "$value": o }, "c": { "$type": "color", "$value": o } } });
            let more = ["components", "colors", "typographies", "media"].map(|k| (format!("{k}/x.json"), json!({ "id": "x", "name": o, "color": o, "path": o, "mainInstanceId": "l1", "mainInstancePage": "p", "variantProperties": o })));
            let mut more: Vec<(&str, Value)> = more.iter().map(|(n, v)| (n.as_str(), v.clone())).collect();
            more.push(("tokens.json", tokens));
            read("a", &file(&layers, &more)).unwrap();
        }
    }
}

#[test]
fn sums_end() {
    let deep = "(".repeat(100_000);
    let mut set = json!({ "deep": { "$type": "sizing", "$value": deep }, "minus": { "$type": "sizing", "$value": "-".repeat(100_000) }, "t0": { "$type": "sizing", "$value": "1" } });
    for i in 1..200 {
        // Each says the one before it twice.
        set[format!("t{i}")] = json!({ "$type": "number", "$value": format!("{{t{}}} * {{t{}}}", i - 1, i - 1) })
    }
    let (told, _) = kalka_parts::variables::sets::plain(&json!({ "$metadata": {}, "s": set }));
    let told = &told["s/Mode 1"];
    assert!(told["deep"].is_null() && told["minus"].is_null() && told["t9"]["$value"] == 1.0)
}
