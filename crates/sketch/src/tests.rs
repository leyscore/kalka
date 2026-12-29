// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use super::*;
use kalka_doc::name;
use kalka_files::Writer;
use kalka_parts::styles::{StyleUse, style_used};
use kalka_parts::variables::Variables;
use kalka_parts::{component_of, is_instance};
use serde_json::json;

fn zipped(files: &[(&str, &[u8])]) -> Vec<u8> {
    let mut w = Writer::new(vec![]);
    for (name, b) in files {
        w.add(name, b).unwrap()
    }
    w.end().unwrap().0
}
fn file(mut document: Value, layers: Value) -> Vec<u8> {
    document["pages"] = json!([{ "_ref": "pages/one" }]);
    let page = json!({ "_class": "page", "name": "Home", "layers": layers });
    zipped(&[("document.json", document.to_string().as_bytes()), ("pages/one.json", page.to_string().as_bytes())])
}
fn opened(document: Value, layers: Value) -> Doc {
    read("a", &file(document, layers)).unwrap().0
}
/// A layer of this class and name, which is its id too, with what else it says.
fn layer(class: &str, id: &str, [x, y, w, h]: [f64; 4], more: Value) -> Value {
    let mut v = json!({ "_class": class, "name": id, "do_objectID": id, "isVisible": true, "resizingConstraint": 63, "frame": { "x": x, "y": y, "width": w, "height": h } });
    v.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
    v
}
fn color(red: f64, green: f64, blue: f64) -> Value {
    json!({ "red": red, "green": green, "blue": blue, "alpha": 1 })
}
fn filled(c: Value) -> Value {
    json!({ "fills": [{ "isEnabled": true, "fillType": 0, "color": c }] })
}
fn words(s: &str) -> Value {
    json!({ "textBehaviour": 0, "attributedString": { "string": s, "attributes": [{ "location": 0, "length": s.len(), "attributes": letters(16.0) }] } })
}
fn letters(size: f64) -> Value {
    json!({ "MSAttributedStringFontAttribute": { "attributes": { "name": "Inter-Bold", "size": size } }, "MSAttributedStringColorAttribute": color(0.0, 0.0, 0.0) })
}
fn named(d: &Doc, name: &str) -> Id {
    let all: Vec<Id> = d.pages().iter().flat_map(|p| d.walk(p.body)).filter(|i| d.is_layer(*i) && d.layer_name(*i) == name).collect();
    *all.first().unwrap_or_else(|| panic!("no {name}"))
}
fn within(d: &Doc, at: Id, name: &str) -> Id {
    d.walk(at).skip(1).find(|i| d.is_layer(*i) && d.layer_name(*i) == name).unwrap_or_else(|| panic!("no {name} in {}", d.outer_html(at)))
}
fn is(d: &Doc, id: Id, all: &[(&str, &str)]) {
    for (k, v) in all {
        assert_eq!(d.style(id, k), *v, "{k} of {}", d.outer_html(id))
    }
}

/// A button that is as wide as its words, with room around them.
fn button() -> Value {
    layer("symbolMaster", "Button", [0.0, 0.0, 100.0, 40.0], json!({
        "symbolID": "button",
        "groupLayout": { "_class": "MSImmutableInferredGroupLayout", "axis": 0, "layoutAnchor": 0 },
        "layers": [
            layer("rectangle", "Ground", [0.0, 0.0, 100.0, 40.0], json!({ "style": filled(color(0.0, 0.0, 1.0)) })),
            layer("text", "Label", [20.0, 10.0, 60.0, 20.0], words("Label")),
        ],
    }))
}
fn change(path: &str, value: Value) -> Value {
    json!({ "_class": "overrideValue", "overrideName": path, "value": value })
}

#[test]
fn layers_stand_where_the_file_says() {
    let d = opened(json!({}), json!([
        layer("artboard", "Board", [50.0, -20.0, 300.0, 200.0], json!({ "layers": [
            layer("group", "Group", [10.0, 20.0, 100.0, 50.0], json!({ "layers": [
                layer("rectangle", "Box", [1.0, 2.0, 30.0, 40.0], json!({ "style": filled(color(1.0, 0.0, 0.0)) })),
                layer("oval", "Dot", [5.0, 5.0, 10.0, 10.0], json!({ "isVisible": false })),
            ] })),
            layer("rectangle", "Right", [200.0, 0.0, 100.0, 20.0], json!({ "resizingConstraint": 63 - 1 })),
        ] })),
    ]));
    let board = named(&d, "Board");
    assert_eq!(d.place(board), (50.0, -20.0));
    is(&d, board, &[("width", "300px"), ("height", "200px"), ("background-color", "#ffffff")]);
    is(&d, named(&d, "Group"), &[("position", "absolute"), ("left", "10px"), ("top", "20px")]);
    is(&d, named(&d, "Box"), &[("left", "1px"), ("top", "2px"), ("width", "30px"), ("background-color", "#ff0000")]);
    is(&d, named(&d, "Dot"), &[("border-radius", "50%")]);
    is(&d, named(&d, "Right"), &[("right", "0px"), ("left", "")]);
    assert!(d.has_attr(named(&d, "Dot"), name::HIDDEN));
    assert!(!d.is_saved() && !d.can_undo())
}

#[test]
fn a_smart_layout_is_a_line_with_its_ground_behind() {
    let d = opened(json!({}), json!([button()]));
    let b = named(&d, "Button");
    is(&d, b, &[("display", "flex"), ("width", "max-content"), ("height", "40px"), ("padding", "10px 20px 10px 20px")]);
    is(&d, named(&d, "Ground"), &[("position", "absolute"), ("width", "100%"), ("height", "100%")]);
    is(&d, named(&d, "Label"), &[("position", "relative"), ("font-weight", "700")]);
}

#[test]
fn those_that_overlap_in_a_line_share_one_place() {
    let d = opened(json!({}), json!([layer("group", "Bar", [0.0, 0.0, 110.0, 20.0], json!({
        "groupLayout": { "_class": "MSImmutableInferredGroupLayout", "axis": 0, "layoutAnchor": 2 },
        "layers": [
            layer("rectangle", "C", [90.0, 0.0, 20.0, 20.0], json!({})),
            layer("rectangle", "A", [0.0, 0.0, 30.0, 20.0], json!({})),
            layer("oval", "B", [20.0, 5.0, 20.0, 10.0], json!({})),
        ],
    }))]));
    let bar = named(&d, "Bar");
    let kids: Vec<String> = d.layers(bar).map(|k| d.layer_name(k)).collect();
    assert_eq!(kids, ["Group", "C"]);
    is(&d, named(&d, "Group"), &[("width", "40px"), ("position", "relative")]);
    is(&d, named(&d, "B"), &[("position", "absolute"), ("left", "20px"), ("top", "5px")]);
    is(&d, bar, &[("gap", "50px")])
}

#[test]
fn an_instance_keeps_what_it_changes() {
    let icon = |id: &str, w: f64| layer("symbolMaster", id, [0.0, 500.0, w, 10.0], json!({ "symbolID": id, "layers": [layer("oval", "Dot", [0.0, 0.0, w, 10.0], json!({}))] }));
    let card = layer("symbolMaster", "Card", [0.0, 200.0, 200.0, 100.0], json!({ "symbolID": "card", "layers": [
        layer("symbolInstance", "Action", [10.0, 10.0, 100.0, 40.0], json!({ "symbolID": "button" })),
        layer("symbolInstance", "Icon", [150.0, 10.0, 10.0, 10.0], json!({ "symbolID": "Round" })),
        layer("rectangle", "Line", [0.0, 90.0, 200.0, 1.0], json!({})),
    ] }));
    let used = layer("symbolInstance", "Used", [400.0, 0.0, 200.0, 100.0], json!({ "symbolID": "card", "overrideValues": [
        change("Action/Label_stringValue", json!("Buy <now>")),
        change("Icon_symbolID", json!("Square")),
        change("Line_isVisible", json!(false)),
        change("nowhere/at-all_stringValue", json!("lost")),
    ] }));
    // The instance comes before what it shows, and what that shows.
    let d = opened(json!({}), json!([used, card, icon("Round", 10.0), icon("Square", 10.0), button()]));
    let used = named(&d, "Used");
    assert!(is_instance(&d, used) && component_of(&d, used) == Some(named(&d, "Card")));
    assert_eq!(d.place(used), (400.0, 0.0));
    assert_eq!(d.text_of(within(&d, used, "Label")), "Buy <now>");
    assert_eq!(component_of(&d, within(&d, used, "Icon")), Some(named(&d, "Square")));
    assert!(d.has_attr(within(&d, used, "Line"), name::HIDDEN));
    let card = named(&d, "Card");
    assert_eq!(d.text_of(within(&d, card, "Label")), "Label");
    assert!(!d.has_attr(within(&d, card, "Line"), name::HIDDEN))
}

#[test]
fn symbols_shown_in_each_other_end() {
    let of = |id: &str, shows: &str| layer("symbolMaster", id, [0.0, 0.0, 50.0, 50.0], json!({ "symbolID": id, "layers": [layer("symbolInstance", "In", [0.0, 0.0, 50.0, 50.0], json!({ "symbolID": shows })), layer("symbolInstance", "Gone", [0.0, 0.0, 5.0, 5.0], json!({ "symbolID": "none" }))] }));
    let d = opened(json!({}), json!([of("a", "b"), of("b", "a"), of("c", "c")]));
    assert!(d.walk(d.pages()[0].body).count() < 500)
}

#[test]
fn swatches_and_shared_styles_are_followed() {
    let red = color(1.0, 0.0, 0.0);
    let mut of_swatch = red.clone();
    of_swatch["swatchID"] = "red".into();
    let shared = json!({ "do_objectID": "s", "name": "Brand/Red", "value": filled(of_swatch.clone()) });
    let title = json!({ "do_objectID": "t", "name": "Title", "value": { "textStyle": { "encodedAttributes": letters(16.0) } } });
    let mut text = words("Hello");
    text["sharedStyleID"] = "t".into();
    let d = opened(
        json!({ "sharedSwatches": { "objects": [{ "do_objectID": "red", "name": "Red", "value": red }] }, "layerStyles": { "objects": [shared] }, "layerTextStyles": { "objects": [title] } }),
        json!([
            layer("rectangle", "Same", [0.0, 0.0, 9.0, 9.0], json!({ "sharedStyleID": "s", "style": filled(of_swatch) })),
            layer("rectangle", "Other", [0.0, 0.0, 9.0, 9.0], json!({ "sharedStyleID": "s", "style": filled(color(0.0, 1.0, 0.0)) })),
            layer("text", "Words", [0.0, 0.0, 50.0, 20.0], text),
        ]),
    );
    let v = Variables::of(&d);
    let red = &v.collections[0].variables[0];
    assert_eq!((v.collections[0].name.as_str(), red.name.as_str()), ("Colors", "Red"));
    let same = named(&d, "Same");
    assert!(d.outer_html(same).contains(&red.prop) && style_used(&d, same, StyleUse::Fill).is_some());
    assert!(style_used(&d, named(&d, "Other"), StyleUse::Fill).is_none());
    assert!(style_used(&d, named(&d, "Words"), StyleUse::Text).is_some())
}

#[test]
fn a_mask_hides_what_is_out_of_it() {
    let d = opened(json!({}), json!([layer("group", "Group", [0.0, 0.0, 100.0, 100.0], json!({ "layers": [
        layer("rectangle", "Under", [0.0, 0.0, 100.0, 100.0], json!({})),
        layer("rectangle", "Mask", [10.0, 10.0, 50.0, 50.0], json!({ "hasClippingMask": true })),
        layer("rectangle", "Cut", [0.0, 0.0, 100.0, 100.0], json!({})),
        layer("rectangle", "Free", [0.0, 0.0, 100.0, 100.0], json!({ "shouldBreakMaskChain": true })),
    ] }))]));
    let mask = named(&d, "Mask");
    is(&d, mask, &[("overflow", "hidden"), ("left", "10px")]);
    is(&d, within(&d, mask, "Cut"), &[("left", "-10px"), ("top", "-10px")]);
    for k in ["Under", "Free"] {
        assert_eq!(d.parent(named(&d, k)), Some(named(&d, "Group")))
    }
}

#[test]
fn shapes_are_drawn() {
    let corner = |x: f64, y: f64| json!({ "point": format!("{{{x}, {y}}}"), "curveFrom": format!("{{{x}, {y}}}"), "curveTo": format!("{{{x}, {y}}}"), "curveMode": 1, "cornerRadius": 0 });
    let three = json!([corner(0.0, 0.0), corner(1.0, 0.0), corner(0.5, 1.0)]);
    let d = opened(json!({}), json!([
        layer("triangle", "Three", [0.0, 0.0, 20.0, 10.0], json!({ "isClosed": true, "points": three, "style": filled(color(0.0, 0.0, 0.0)) })),
        layer("shapeGroup", "Ring", [0.0, 0.0, 20.0, 20.0], json!({ "style": filled(color(0.0, 0.0, 0.0)), "layers": [
            layer("oval", "out", [0.0, 0.0, 20.0, 20.0], json!({ "booleanOperation": -1 })),
            layer("oval", "in", [5.0, 5.0, 10.0, 10.0], json!({ "booleanOperation": 1 })),
        ] })),
    ]));
    for (k, holds) in [("Three", "20"), ("Ring", "<path")] {
        let k = named(&d, k);
        assert_eq!(d.node(k).tag(), "svg");
        assert!(d.outer_html(k).contains(holds), "{}", d.outer_html(k))
    }
}

#[test]
fn clicks_lead_to_artboards() {
    let d = opened(json!({}), json!([
        layer("artboard", "One", [0.0, 0.0, 100.0, 100.0], json!({ "isFlowHome": true, "layers": [layer("rectangle", "Go", [0.0, 0.0, 10.0, 10.0], json!({ "flow": { "destinationArtboardID": "Two", "animationType": 1 } }))] })),
        layer("artboard", "Two", [200.0, 0.0, 100.0, 100.0], json!({ "layers": [layer("rectangle", "Back", [0.0, 0.0, 10.0, 10.0], json!({ "flow": { "destinationArtboardID": "back" } }))] })),
    ]));
    let of = |k: &str| kalka_proto::model::read(&d, named(&d, k));
    let go = &of("Go")[0].actions[0];
    assert!(go.kind == Some(kalka_proto::Do::Navigate) && go.to == d.attr(named(&d, "Two"), name::KALKA_ID) && go.transition.is_some());
    assert!(of("Back")[0].actions[0].kind == Some(kalka_proto::Do::Back));
    assert_eq!(kalka_proto::links::flows(&d, 0).len(), 1)
}

#[test]
fn pictures_come_along() {
    let mut png = Cursor::new(vec![]);
    image::DynamicImage::new_rgb8(4, 2).write_to(&mut png, image::ImageFormat::Png).unwrap();
    let page = json!({ "name": "Home", "layers": [layer("bitmap", "Photo", [0.0, 0.0, 40.0, 20.0], json!({ "image": { "_ref_class": "MSImageData", "_ref": "images/p.png" } }))] });
    let b = zipped(&[("document.json", br#"{"pages":[{"_ref":"pages/one"}]}"#), ("pages/one.json", page.to_string().as_bytes()), ("images/p.png", png.get_ref())]);
    let (d, _, added) = read("a", &b).unwrap();
    let (path, bytes) = added.iter().next().unwrap();
    assert!(d.outer_html(named(&d, "Photo")).contains(path.as_str()) && bytes[..] == png.get_ref()[..])
}

#[test]
fn a_damaged_file_opens_or_is_refused() {
    for b in [&b"SQLite format 3"[..], b"", b"PK\x03\x04", &zipped(&[("a.txt", b"a")]), &zipped(&[("document.json", b"{}")]), &zipped(&[("document.json", b"[1")])] {
        assert!(read("a", b).is_err())
    }
    // Fields of another kind than they are to be, sizes that are none, layers with nothing.
    let odd = [json!({}), json!(null), json!("x"), json!([]), json!(-1), json!(1e300), json!([[[]]])];
    let fields = ["frame", "style", "layers", "points", "attributedString", "overrideValues", "groupLayout", "image", "flow", "symbolID", "booleanOperation", "rotation"];
    for class in ["artboard", "symbolMaster", "symbolInstance", "group", "shapeGroup", "shapePath", "rectangle", "oval", "text", "bitmap", "slice", "none"] {
        let layers: Vec<Value> = fields.iter().flat_map(|f| odd.iter().map(move |o| (f, o))).map(|(f, o)| {
            let mut l = layer(class, "x", [0.0, 0.0, 10.0, 10.0], words("héé\u{1F600}"));
            l["symbolID"] = "x".into();
            l["layers"] = json!([layer("rectangle", "y", [0.0; 4], json!({ "hasClippingMask": true }))]);
            l[*f] = o.clone();
            l
        }).collect();
        read("a", &file(json!({ "sharedSwatches": 3, "layerStyles": { "objects": [1, {}] }, "foreignSymbols": [{}] }), layers.into())).unwrap();
    }
}
