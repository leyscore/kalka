// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
mod page;
use kalka_doc::Doc;
use kalka_parts::*;
use page::*;
use serde_json::json;

/// A switch (`s`) in two variants, each with a thumb (`a`, `b`); a slider (`r`) with a track (`t`), a thumb
/// (`u`) and words (`w`); a screen (`f`).
fn doc() -> Doc {
    let one = |id: &str, name: &str, thumb: &str| {
        format!(r#"<div data-kalka-id="{id}" data-kalka-name="{name}" data-kalka-type="component" style="width: 40px; height: 20px"><div data-kalka-id="{thumb}" data-kalka-name="Thumb"></div></div>"#)
    };
    let mut d = page(&format!(
        r#"<div data-kalka-id="s" data-kalka-name="Switch">{}{}</div><div data-kalka-id="r" data-kalka-name="Slider" data-kalka-type="component"><div data-kalka-id="t" data-kalka-name="Track"></div><div data-kalka-id="u" data-kalka-name="Thumb"></div><p data-kalka-id="w" data-kalka-name="Title">Volume</p></div><div data-kalka-id="f"></div>"#,
        one("off", "State=Off", "a"),
        one("on", "State=On", "b")
    ));
    let s = at(&d, "s");
    combine(&mut d, s);
    d
}
fn control(d: &Doc, id: &str) -> Control {
    Control::of(d, at(d, id)).expect("a control")
}

#[test]
fn a_set_becomes_a_switch_in_one_step() {
    let mut d = doc();
    let [s, a, b, on] = ["s", "a", "b", "on"].map(|i| at(&d, i));
    let before = whole(&d);
    build_control(&mut d, s, &json!({ "kind": "switch", "values": { "value": "State" } }), &[("thumb", a), ("thumb", b)]).unwrap();
    let c = control(&d, "s");
    let t = c.tied("value").unwrap();
    assert_eq!((c.kind.id, &*t.on, &*t.off, c.layers(&d, s, "thumb")), ("switch", "On", "Off", vec![a, b]));
    assert!(c.lacks(&d, s).is_empty() && slot_of(&d, a) == slot_of(&d, b) && Control::of(&d, on).is_none());
    assert_eq!(control_owner(&d, on), Some(s));
    // An instance is one too, and does not carry what makes it one.
    let i = placed(&mut d, "on");
    assert!(control_shown(&d, i) == Some(c.clone()) && !d.attr(i, kalka_doc::name::KALKA_PROPS).contains("pluginData") && !has_changes(&d, i));
    d.undo();
    // Asked again, nothing changes: no property comes twice.
    let done = whole(&d);
    let spec = c.spec(&d, s);
    build_control(&mut d, s, &spec, &[("thumb", a), ("thumb", b)]).unwrap();
    assert_eq!(whole(&d), done);
    // A part that is not spoken of stays, as long as its frame does.
    build_control(&mut d, s, &json!({ "kind": "switch" }), &[]).unwrap();
    assert!(control(&d, "s").tied("thumb").is_some() && control(&d, "s").lacks(&d, s) == ["value"]);
    d.undo();
    d.undo();
    assert_eq!(whole(&d), before)
}

#[test]
fn files_of_the_official_app_are_read_and_written_alike() {
    let mut d = doc();
    let r = at(&d, "r");
    let p = add_property(&mut d, r, PropertyKind::Boolean, "Off", "false");
    let said = |d: &Doc| {
        let v = kalka_style::props::member(d, at(d, "r"), "pluginData").unwrap();
        (v.as_array().unwrap().len(), serde_json::from_str::<serde_json::Value>(v[1]["value"].as_str().unwrap()).unwrap())
    };
    let theirs = json!({ "kind": "slider", "booleans": { "disabled": { "propertyId": p } }, "texts": {}, "numbers": { "value": { "min": -1, "max": 1, "step": 0.25, "default": 0 } }, "parts": {} });
    let notes = json!([{ "pluginId": "other", "key": "behaviour", "value": "x" }, { "pluginId": "kalka", "key": "behaviour", "value": theirs.to_string() }]);
    step(&mut d, |d| kalka_style::props::set(d, r, [("pluginData", Some(notes))]));
    let mut c = control(&d, "r");
    assert_eq!((c.range.step, &*c.tied("disabled").unwrap().property, c.lacks(&d, r)), (0.25, &*p, vec!["track", "thumb"]));
    c.save(&mut d, r);
    assert_eq!(said(&d), (2, theirs));
    c.range.step = 0.5;
    c.save(&mut d, r);
    assert_eq!(said(&d).1["numbers"]["value"]["step"], json!(0.5));
    remove_control(&mut d, r);
    assert!(Control::of(&d, r).is_none() && d.attr(r, kalka_doc::name::KALKA_PROPS).contains("other"));
    // What cannot be read makes no control, and what cannot be is as a new one.
    for (said, kind) in [("{", None), (r#"{"kind":"rocket"}"#, None), (r#"{"kind":"slider","numbers":{"value":{"min":5,"max":1}},"parts":[],"booleans":7}"#, Some(100.0))] {
        step(&mut d, |d| kalka_style::props::set(d, r, [("pluginData", Some(json!([{ "pluginId": "kalka", "key": "behaviour", "value": said }])))]));
        assert_eq!(Control::of(&d, r).map(|c| c.range.max), kind, "{said}")
    }
}

#[test]
fn what_cannot_play_a_role_is_told_with_what_there_is() {
    let mut d = doc();
    let s = at(&d, "s");
    let mut no = |spec: serde_json::Value| build_control(&mut d, s, &spec, &[]).unwrap_err();
    for (spec, says) in [
        (json!({ "kind": "rocket" }), "\"switch\""),
        (json!({ "kind": "switch", "values": { "value": "Mood" } }), "\"State\""),
        (json!({ "kind": "switch", "values": { "text": "State" } }), "\"value\", \"disabled\""),
        (json!({ "kind": "switch", "values": { "value": { "property": "State", "on": "Maybe" } } }), "\"Off\", \"On\""),
        (json!({ "kind": "switch", "parts": { "thumb": "Thumb" } }), "has none"),
        (json!({ "kind": "switch", "numbers": { "value": { "min": 1 } } }), "no such number"),
        (json!({ "kind": "slider", "numbers": { "value": { "min": 200 } } }), "\"max\""),
    ] {
        let why = no(spec);
        assert!(why.contains(says), "{why}")
    }
    assert!(Control::of(&d, s).is_none())
}

#[test]
fn looks_follow_the_names_of_variants() {
    let mut d = page(
        r#"<div data-kalka-id="s" data-kalka-name="Button"><div data-kalka-id="x" data-kalka-name="State=Default" data-kalka-type="component"></div><div data-kalka-id="y" data-kalka-name="State=Hover" data-kalka-type="component"></div><div data-kalka-id="z" data-kalka-name="State=Down" data-kalka-type="component"></div></div>"#,
    );
    let s = at(&d, "s");
    combine(&mut d, s);
    build_control(&mut d, s, &json!({ "kind": "button", "states": "State" }), &[]).unwrap();
    let c = control(&d, "s");
    let values: Vec<_> = c.looks.as_ref().unwrap().values.iter().map(|v| (*v.0, &**v.1)).collect();
    assert_eq!(values, [("hover", "Hover"), ("pressed", "Down"), ("rest", "Default")]);
    let spec = c.spec(&d, s);
    assert!(spec["states"]["property"] == "State" && Control::read(&d, s, &spec) == Ok(c.clone()));
    let p = c.looks.unwrap().property;
    drop_property(&mut d, s, &p);
    assert_eq!(control(&d, "s").lacks(&d, s), ["states"])
}

#[test]
fn what_a_role_lacks_is_made_in_every_variant() {
    let mut d = doc();
    let (s, r) = (at(&d, "s"), at(&d, "r"));
    let size = |_| [40.0, 20.0];
    assert!(!make_part(&mut d, s, "thumb", "Thumb", &size), "it is no control yet");
    build_control(&mut d, s, &json!({ "kind": "switch", "values": { "value": "State" } }), &[]).unwrap();
    assert!(make_part(&mut d, s, "thumb", "Knob", &size) && !make_part(&mut d, s, "value", "Value", &size));
    let made = control(&d, "s").layers(&d, s, "thumb");
    assert_eq!((made.len(), d.style(made[0], "width"), d.style(made[0], "height"), d.style(made[0], "left"), d.layer_name(made[1])), (2, "16px", "1px", "12px", "Knob".into()));
    d.undo();
    assert!(control(&d, "s").tied("thumb").is_none() && d.layers(at(&d, "on")).count() == 1);
    // Words are those of a text that is there.
    build_control(&mut d, r, &json!({ "kind": "textField" }), &[]).unwrap();
    assert!(make_part(&mut d, r, "value", "Value", &size));
    assert_eq!((control(&d, "r").layers(&d, r, "value"), &*defined(&d, r)[0].default), (vec![at(&d, "w")], "Volume"));
}

#[test]
fn a_new_set_behaves_as_its_component_did() {
    let mut d = page(r#"<div data-kalka-id="s"><div data-kalka-id="c" data-kalka-name="Go" data-kalka-type="component"></div></div>"#);
    let (s, c) = (at(&d, "s"), at(&d, "c"));
    build_control(&mut d, c, &json!({ "kind": "button" }), &[]).unwrap();
    start_set(&mut d, s, c);
    assert!(control(&d, "s").kind.id == "button" && Control::of(&d, c).is_none())
}
