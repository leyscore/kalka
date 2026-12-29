// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Variables: what files say of them, and what changing them does to the document.
mod page;
use kalka_doc::{Doc, Name, name};
use kalka_parts::variables::{Variables, VariableKind::*};
use page::*;
use serde_json::{Value, json};

const TOKENS: &str = "design-system/tokens.json";
const IDS: &str = "project.json#variables";
const SHEET: &str = "design-system/tokens.css";

/// Colours in two modes, and a space that one refers to.
fn colors(d: &mut Doc) -> Variables {
    let mut v = Variables::of(d);
    let c = v.add_collection(d, "Theme");
    let ink = v.add(d, c, "Brand/ink", Color, "#111111");
    let dark = v.add_mode(d, c, "Dark", 0);
    assert!(v.set(&ink, dark, "#eeeeee"));
    v.save(d, "Add");
    let to = format!("var({})", v.get(&ink).unwrap().prop);
    v.add(d, c, "Brand/link", Color, &to);
    let s = v.add_collection(d, "Sizes");
    v.add(d, s, "space/s", Number, "8px");
    v.save(d, "Add");
    v
}
fn id(v: &Variables, name: &str) -> String {
    v.all().find(|x| x.1.name == name).unwrap().1.id.clone()
}
fn sheet(d: &Doc) -> String {
    d.sheets().iter().find(|s| s.file == SHEET).map(|s| s.css.to_string()).unwrap_or_default()
}

#[test]
fn the_sheet_has_each_mode_and_what_refers_to_it() {
    let mut d = page("<div data-kalka-id=\"1:1\"></div>");
    let mut v = colors(&mut d);
    assert_eq!(
        sheet(&d),
        ":root {\n  --color-brand-ink: #111111;\n  --color-brand-link: var(--color-brand-ink);\n  --spacing-s: 8px;\n}\n\n/* Theme: Mode 1 */\n[data-theme=\"mode-1\"] {\n  --color-brand-ink: #111111;\n  --color-brand-link: var(--color-brand-ink);\n}\n\n/* Theme: Dark */\n[data-theme=\"dark\"] {\n  --color-brand-ink: #eeeeee;\n  --color-brand-link: var(--color-brand-ink);\n}\n"
    );
    v.collections[0].modes[1].condition = "@media (prefers-color-scheme: dark)".into();
    v.save(&mut d, "Condition");
    assert!(sheet(&d).contains("@media (prefers-color-scheme: dark) {\n:root {\n  --color-brand-ink: #eeeeee;"));
    v.show_mode(&mut d, 0, 1);
    assert!(v.sheet(true).starts_with(":root {\n  --color-brand-ink: #eeeeee;"));
    // A layer that asks for the light one still gets it.
    v.collections[0].modes[1].condition.clear();
    assert!(v.sheet(true).contains("[data-theme=\"mode-1\"] {\n  --color-brand-ink: #111111;"), "{}", v.sheet(true));
    v.collections[0].modes[1].condition = "@media (prefers-color-scheme: dark)".into();
    assert!(v.theme().contains("@custom-variant dark (@media (prefers-color-scheme: dark));"), "{}", v.theme());
}

#[test]
fn what_is_saved_reads_the_same() {
    let mut d = page("<div data-kalka-id=\"1:1\"></div>");
    let mut v = colors(&mut d);
    let c = 1;
    v.add_mode(&mut d, c, "Phone", 0);
    for (name, kind, value) in [
        ("space", Number, "1.5rem"),
        ("time/fast", Number, "150ms"),
        ("ratio", Number, "0.5"),
        ("sum", Number, "calc(100% - 3px)"),
        ("font/body", Text, "Inter, sans-serif"),
        ("words", Text, "\"a \\\"b\\\" \\\\ c\\a d\""),
        ("on", Flag, "true"),
        ("wide", Color, "oklch(0.7 0.1 200 / 0.5)"),
        ("clear", Color, "rgba(1, 2, 3, 0.25)"),
        ("mix", Color, "color-mix(in srgb, red, blue)"),
        ("empty", Number, ""),
        ("10", Number, "10px"),
        ("9", Number, "9px"),
        ("a.b/{c}", Number, "1px"),
        ("a-b/-c-", Number, "2px"),
        ("$x", Text, "\"\""),
    ] {
        v.add(&mut d, c, name, kind, value);
    }
    let deep = vec!["g"; 500].join("/");
    v.add(&mut d, c, &deep, Number, "3px");
    v.add(&mut d, c, "elsewhere", Color, "var(--color-brand-ink)");
    v.get_mut(&id(&v, "words")).unwrap().description = "Said".into();
    v.get_mut(&id(&v, "ratio")).unwrap().scopes = vec!["OPACITY".into()];
    v.get_mut(&id(&v, "time/fast")).unwrap().hidden = true;
    v.get_mut(&id(&v, "on")).unwrap().wanted = "--is-on".into();
    v.collections[0].attribute = "data-look".into();
    v.collections[1].set_note("k", "text");
    v.save(&mut d, "Add");
    let read = Variables::of(&d);
    for (a, b) in v.collections.iter().zip(&read.collections) {
        assert_eq!((&a.name, a.variables.len()), (&b.name, b.variables.len()));
        for (x, y) in a.variables.iter().zip(&b.variables) {
            let what = |v: &kalka_parts::variables::Variable| (v.id.clone(), v.name.clone(), v.kind, v.values.clone(), v.description.clone(), v.wanted.clone(), v.prop.clone(), v.scopes.clone(), v.hidden);
            assert_eq!(what(x), what(y))
        }
    }
    assert_eq!(read.collections[1].note("k"), "text");
    // Saved again, the files do not move.
    let (t, i) = (d.text_file(TOKENS), d.text_file(IDS));
    let mut again = Variables::of(&d);
    again.save(&mut d, "Nothing");
    assert_eq!(d.text_file(TOKENS), t);
    assert_eq!(d.text_file(IDS), i);
    let json: Value = serde_json::from_str(&t).unwrap();
    assert_eq!(json["Sizes/Mode 1"]["elsewhere"]["$extensions"]["com.figma.aliasData"], json!({"targetVariableName": "Brand/ink", "targetVariableSetName": "Theme"}));
    assert_eq!(json["Sizes/Mode 1"]["space"]["$root"]["$value"], json!({"value": 24, "unit": "px"}));
    let first: Vec<&String> = json["Sizes/Mode 1"].as_object().unwrap().keys().take(2).collect();
    assert_eq!(first, ["9", "10"])
}

#[test]
fn a_new_name_is_followed_and_a_loss_leaves_the_value() {
    let mut d = page("<div data-kalka-id=\"1:1\" style=\"color: var(--color-brand-link); gap: var(--spacing-s)\" data-kalka-props='{\"fills\":[{\"css\":\"var(--color-brand-ink)\"}]}'></div>");
    let mut v = colors(&mut d);
    d.read_sheet("styles.css", ".a { color: var(--color-brand-ink) }");
    let a = at(&d, "1:1");
    let before = d.text_file(TOKENS);
    v.get_mut(&id(&v, "Brand/ink")).unwrap().name = "Brand/text".into();
    v.save(&mut d, "Rename");
    assert!(d.attr(a, name::KALKA_PROPS).contains("var(--color-brand-text)"));
    assert!(d.sheets().iter().any(|s| &*s.css == ".a { color: var(--color-brand-text) }"));
    assert!(sheet(&d).contains("--color-brand-link: var(--color-brand-text)"));
    let (link, s) = (id(&v, "Brand/link"), id(&v, "space/s"));
    v.remove(&[&link, &s]);
    v.save(&mut d, "Delete");
    assert_eq!(d.style(a, "color"), "var(--color-brand-text)");
    assert_eq!(d.style(a, "gap"), "8px");
    d.undo();
    d.undo();
    assert_eq!(d.style(a, "color"), "var(--color-brand-link)");
    assert_eq!(d.text_file(TOKENS), before);
    assert!(!v.is_of(&d) && Variables::of(&d).get(&s).is_some());
}

#[test]
fn copies_follow_a_new_name_without_a_change_of_their_own() {
    let mut d = page("<div data-kalka-id=\"1:1\"><div data-kalka-id=\"1:2\" style=\"color: var(--color-brand-ink)\"></div></div>");
    let mut v = colors(&mut d);
    let (all, one) = (at(&d, "1:1"), at(&d, "1:2"));
    step(&mut d, |d| kalka_parts::make_component(d, one));
    let i = kalka_parts::insert_instance(&mut d, one, all, kalka_doc::NONE).unwrap();
    v.get_mut(&id(&v, "Brand/ink")).unwrap().name = "ink".into();
    v.save(&mut d, "Rename");
    assert_eq!(d.style(i, "color"), "var(--color-ink)");
    assert!(!kalka_parts::has_changes(&d, i))
}

#[test]
fn layers_go_on_picking_a_mode() {
    let mut d = page("<div data-kalka-id=\"1:1\" data-theme=\"dark\"><i data-kalka-id=\"1:2\"></i></div>");
    let mut v = colors(&mut d);
    let (a, inside) = (at(&d, "1:1"), at(&d, "1:2"));
    assert_eq!(v.mode_on(&d, inside, &v.collections[0]), Some(1));
    assert_eq!(v.shown_on(&d, inside)["--color-brand-ink"], "#eeeeee");
    v.collections[0].modes[1].name = "Night".into();
    v.collections[0].name = "Look".into();
    v.save(&mut d, "Rename");
    assert_eq!((d.attr(a, Name::of("data-look")), d.attr(a, Name::of("data-theme"))), ("night", ""));
    // Two modes that exchange their names.
    v.collections[0].modes[0].name = "Night".into();
    v.collections[0].modes[1].name = "Mode 1".into();
    v.save(&mut d, "Rename");
    assert_eq!(d.attr(a, Name::of("data-look")), "mode-1");
    v.collections[0].remove_mode(1);
    v.save(&mut d, "Delete");
    assert_eq!(d.attr(a, Name::of("data-look")), "");
}

#[test]
fn modes_keep_what_they_showed() {
    let mut d = page("<div data-kalka-id=\"1:1\"></div>");
    let mut v = colors(&mut d);
    let c = &mut v.collections[0];
    c.variables[0].values[1] = String::new();
    assert_eq!(c.value(&c.variables[0], 1), "#111111");
    c.variables[0].values[1] = "#eeeeee".into();
    c.variables[1].values[1] = String::new();
    c.set_default_mode(1);
    assert_eq!(c.variables[1].values[1], "var(--color-brand-ink)");
    c.shown = 1;
    assert!(c.remove_mode(1));
    assert_eq!((c.modes.len(), c.default_mode, c.shown), (1, 0, 0));
    assert_eq!(c.variables[0].values, ["#111111"]);
    assert!(!c.remove_mode(0));
}

#[test]
fn nothing_refers_to_itself() {
    let mut d = page("<div data-kalka-id=\"1:1\"></div>");
    let mut v = colors(&mut d);
    let (ink, link) = (id(&v, "Brand/ink"), id(&v, "Brand/link"));
    assert!(!v.set(&ink, 1, "var(--color-brand-link)"));
    assert!(!v.set(&ink, 0, "color-mix(in srgb, var(--color-brand-ink), red)"));
    assert!(v.leads_to(&link, &ink) && !v.leads_to(&ink, &link));
    assert_eq!(v.users(&ink).len(), 1);
    assert_eq!(v.duplicate(&mut d, &ink).and_then(|t| Some(v.get(&t)?.name.clone())).as_deref(), Some("Brand/ink 2"));
}

#[test]
fn files_of_others_are_read() {
    let plain = r##"{"color":{"$type":"color","red":{"$value":"#f00"},"same":{"$value":"{color.red}"}},"gap":{"$type":"dimension","$value":"4px"},"font":{"$type":"fontFamily","$value":["Inter","sans-serif"]},"weight":{"$type":"fontWeight","$value":600},"shadow":{"$type":"shadow","$value":{}},"later":{"$value":"{gap}"}}"##;
    let all = Variables::read_file(plain).unwrap();
    let got: Vec<(&str, &str, &str)> = all[0].variables.iter().map(|v| (v.name.as_str(), v.prop.as_str(), v.values[0].as_str())).collect();
    assert_eq!(
        got,
        [
            ("color/red", "--color-red", "#f00"),
            ("color/same", "--color-same", "var(--color-red)"),
            ("gap", "--gap", "4px"),
            ("font", "--font", "Inter, sans-serif"),
            ("weight", "--font-weight-weight", "600"),
            ("later", "--later", "var(--gap)"),
        ]
    );
    assert_eq!((all[0].variables[5].kind, all[0].name.as_str()), (Number, "Tokens"));
    for bad in ["{", "[]", "3"] {
        assert!(Variables::read_file(bad).is_none())
    }
    // What makes no sense is passed over; nothing of it gets out of its place in the sheet.
    let odd = r#"{"$themes":3,"$metadata":[],"A/B":{"$extensions":{"design.kalka":{"condition":"} body{x:y","modeAttribute":"a]b","default":true}},"x":{"$type":"string","$value":"</style>"},"y":{"$type":"color","$value":"red;} *{color:blue"},"z":{"$type":"number","$value":[1]},"$root":{"$value":"{nowhere}"}},"C":7}"#;
    let mut d = page("<div data-kalka-id=\"1:1\"></div>");
    d.read_text_file(TOKENS, odd);
    let mut v = Variables::of(&d);
    v.save(&mut d, "Save");
    assert!(!sheet(&d).contains("blue") && !sheet(&d).contains("body") && !sheet(&d).contains("</style"), "{}", sheet(&d));
    d.read_text_file(TOKENS, "{ not json");
    let mut v = Variables::of(&d);
    assert!(v.broken && !v.save(&mut d, "Save"));
    assert_eq!(&*d.text_file(TOKENS), "{ not json");
}

#[test]
fn another_documents_are_taken_in() {
    let mut a = page("<div data-kalka-id=\"1:1\"></div>");
    colors(&mut a);
    let mut from = Variables::of(&a);
    from.get_mut(&id(&from, "Brand/ink")).unwrap().values[1] = "#ffffff".into();
    from.add(&mut a, 0, "Brand/new", Color, "var(--color-brand-ink)");
    let mut d = page("<div data-kalka-id=\"1:1\"></div>");
    let mut v = colors(&mut d);
    let (ink, before) = (id(&v, "Brand/ink"), v.len());
    assert_eq!(v.take_in(&mut d, &from.collections, false), 4);
    v.save(&mut d, "Import");
    assert_eq!(v.len(), before + 1);
    assert_eq!(v.get(&ink).unwrap().values[1], "#ffffff");
    assert_eq!(v.get(&id(&v, "Brand/new")).unwrap().values, ["var(--color-brand-ink)", "var(--color-brand-ink)"]);
}

/// Not a limit, a guard: 4,000 variables with a mode more, read, renamed and saved.
#[test]
fn many_are_quick() {
    let mut d = page("<div data-kalka-id=\"1:1\"></div>");
    let mut v = Variables::of(&d);
    let c = v.add_collection(&mut d, "All");
    v.add_mode(&mut d, c, "Dark", 0);
    for i in 0..4000 {
        let value = if i % 2 == 0 { "#112233".into() } else { format!("var(--color-g-{})", i - 1) };
        v.add(&mut d, c, &format!("g/{i}"), Color, &value);
    }
    let t = std::time::Instant::now();
    v.save(&mut d, "Add");
    let (saved, t) = (t.elapsed(), std::time::Instant::now());
    let v = Variables::of(&d);
    println!("{} saved in {saved:?}, read in {:?}", v.len(), t.elapsed());
    assert!(t.elapsed().as_secs() < 20);
}

#[test]
fn the_canvas_shows_the_chosen_mode() {
    let mut d = page("<div data-kalka-id=\"1:1\" style=\"color: var(--color-brand-link)\"></div>");
    let mut v = colors(&mut d);
    let a = at(&d, "1:1");
    assert_eq!(d.look(a, "color"), "#111111");
    let saved = sheet(&d);
    v.show_mode(&mut d, 0, 1);
    assert_eq!((d.look(a, "color").as_ref(), sheet(&d)), ("#eeeeee", saved));
    // Undo does not change what is looked at, and what is looked at follows undo.
    let ink = id(&v, "Brand/ink");
    v.set(&ink, 1, "#dddddd");
    v.save(&mut d, "Set");
    assert_eq!(d.look(a, "color"), "#dddddd");
    d.undo();
    assert_eq!(d.look(a, "color"), "#eeeeee");
}

#[test]
fn styles_go_along_in_a_file_for_other_tools() {
    use kalka_parts::styles::{StyleUse, add_style, describe_style};
    let mut d = page("<div data-kalka-id=\"1:1\" style='background:#335ceb;box-shadow:0 4px 12px 0 #00000080'></div><p data-kalka-id=\"1:2\" style='font-family:Inter, sans-serif;font-size:20px;font-weight:600;line-height:30px;letter-spacing:-0.02em'>Hi</p>");
    let v = colors(&mut d);
    assert!(Variables::of(&Doc::new()).export(&Doc::new()).is_none());
    let (one, text) = (d.by_kalka_id("1:1").unwrap(), d.by_kalka_id("1:2").unwrap());
    d.begin("Styles");
    let prop = v.get(&id(&v, "Brand/ink")).unwrap().prop.clone();
    let blue = add_style(&mut d, StyleUse::Fill, "Brand/Blue", Some(one));
    describe_style(&mut d, blue, "Buttons");
    add_style(&mut d, StyleUse::Effect, "Card", Some(one));
    add_style(&mut d, StyleUse::Text, "Heading", Some(text));
    d.set_style(one, "background", &format!("var({prop})"));
    add_style(&mut d, StyleUse::Fill, "Ink", Some(one));
    d.commit();
    let v = Variables::of(&d);
    let text = v.export(&d).unwrap();
    let all: Value = serde_json::from_str(&text).unwrap();
    let s = &all["Styles"];
    assert_eq!((&s["Colors"]["Brand"]["Blue"]["$value"]["hex"], &s["Colors"]["Brand"]["Blue"]["$description"]), (&json!("#335ceb"), &json!("Buttons")), "{text}");
    assert_eq!(s["Colors"]["Ink"]["$value"], "{Brand.ink}");
    let h = &s["Typography"]["Heading"]["$value"];
    assert_eq!(*h, json!({ "fontFamily": ["Inter", "sans-serif"], "fontSize": { "value": 20, "unit": "px" }, "fontWeight": 600, "letterSpacing": { "value": -0.4, "unit": "px" }, "lineHeight": 1.5 }));
    let sh = &s["Effects"]["Card"];
    assert_eq!((&sh["$type"], &sh["$value"]["blur"]["value"], &sh["$value"]["offsetY"]["value"]), (&json!("shadow"), &json!(12), &json!(4)));
    // Read again, it is the variables alone.
    let back = Variables::read_file(&text).unwrap();
    assert_eq!(back.iter().map(|c| c.variables.len()).sum::<usize>(), v.len());
    assert_eq!(back.len(), v.collections.len());
}

#[test]
fn tokens_of_penpot_and_tokens_studio_are_read() {
    // Their kinds, their sums, and two themes that become the modes of one collection.
    let file = r##"{
        "core": { "space": { "s": { "$type": "spacing", "$value": "4" }, "m": { "$type": "spacing", "$value": "{space.s} * 2" } },
                  "round": { "$type": "borderRadius", "$value": "roundTo({space.m} / 3, 1)" }, "corner": { "$type": "borderRadius", "$value": "round({space.m} * 1.5)" },
                  "half": { "$type": "opacity", "$value": "50%" }, "bold": { "$type": "fontWeights", "$value": "Semi Bold" }, "body": { "$type": "fontFamilies", "$value": "Inter" },
                  "size": { "$type": "fontSizes", "$value": "1rem" }, "loop": { "$type": "sizing", "$value": "{loop} + 1" }, "same": { "$type": "spacing", "$value": "{space.s}" } },
        "mode/light": { "ink": { "$type": "color", "$value": "#111111" } }, "mode/dark": { "ink": { "$type": "color", "$value": "#eeeeee" } },
        "$themes": [], "$metadata": { "tokenSetOrder": ["core", "mode/light", "mode/dark"], "activeSets": ["core", "mode/light"] } }"##;
    let all = Variables::read_file(file).unwrap();
    let core: Vec<(&str, &str)> = all[0].variables.iter().map(|v| (v.name.as_str(), v.values[0].as_str())).collect();
    for one in [("space/s", "4px"), ("space/m", "8px"), ("corner", "12px"), ("half", "0.5"), ("bold", "600"), ("body", "Inter"), ("size", "16px"), ("same", "var(--spacing-s)")] {
        assert!(core.contains(&one), "{one:?} in {core:?}")
    }
    assert!(!core.iter().any(|v| v.0 == "loop"), "one that is made of itself is worth nothing");
    let mode = &all[1];
    assert_eq!((mode.name.as_str(), mode.modes.iter().map(|m| m.name.as_str()).collect::<Vec<_>>(), &mode.variables[0].values[..]), ("mode", vec!["light", "dark"], &["#111111".to_string(), "#eeeeee".into()][..]));
    // The older way, one set without a name.
    let old = r##"{ "gap": { "small": { "value": "4", "type": "spacing" }, "large": { "value": "{gap.small} * 4", "type": "spacing", "description": "Between cards" } }, "ink": { "value": "#123456", "type": "color" } }"##;
    let all = Variables::read_file(old).unwrap();
    let got: Vec<(&str, &str)> = all[0].variables.iter().map(|v| (v.name.as_str(), v.values[0].as_str())).collect();
    assert_eq!((all.len(), got), (1, vec![("gap/small", "4px"), ("gap/large", "16px"), ("ink", "#123456")]))
}

#[test]
fn a_layer_in_another_mode_keeps_its_colour_when_the_variable_goes() {
    let mut d = page("<div data-kalka-id=\"1:1\" data-theme=\"dark\"><i data-kalka-id=\"1:2\"></i></div><i data-kalka-id=\"1:3\" style=\"color: var(--color-brand-ink)\"></i>");
    let mut v = colors(&mut d);
    let light = at(&d, "1:3");
    let ink = id(&v, "Brand/ink");
    v.remove(&[&ink]);
    v.save(&mut d, "Delete");
    assert_eq!(d.style(light, "color"), "#111111");
    let mut d = page("<div data-kalka-id=\"1:1\" data-theme=\"dark\" style=\"color: var(--color-brand-ink)\"></div>");
    let mut v = colors(&mut d);
    let ink = id(&v, "Brand/ink");
    v.remove(&[&ink]);
    v.save(&mut d, "Delete");
    assert_eq!(d.style(at(&d, "1:1"), "color"), "#eeeeee");
}

/// A document written by hand, whose sheet and pages say `--wall` where the app would say `--color-wall`.
#[test]
fn names_written_by_hand_are_kept() {
    let mut d = page("<div data-kalka-id=\"1:1\" style=\"color: var(--wall)\"></div>");
    d.read_text_file(TOKENS, &json!({ "wall": { "$type": "color", "$value": "#ff0000" }, "Big": { "$type": "dimension", "$value": "8px" } }).to_string());
    d.read_sheet(SHEET, ":root { --wall: #ff0000; --big: 8px }");
    let mut v = Variables::of(&d);
    let wall = id(&v, "wall");
    assert_eq!(v.get(&wall).unwrap().prop, "--wall");
    v.set(&wall, 0, "#00ff00");
    v.save(&mut d, "Change");
    assert!(sheet(&d).contains("--wall: #00ff00") && !sheet(&d).contains("--color-wall"), "{}", sheet(&d));
    assert_eq!(Variables::of(&d).get(&wall).map(|v| v.prop.clone()).as_deref(), Some("--wall"));
}
