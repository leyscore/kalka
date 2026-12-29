// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Documents written as `.fig`, then read again from Figma's records alone.
use kalka_doc::{Doc, Id, NONE, name};
use kalka_files::{Added, Index, Writer, from_files};
use kalka_parts as parts;
use kalka_parts::styles::{self, StyleUse};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_parts::{Drives, PropertyKind};
use std::io::Cursor;

/// A page with these layers, each on the canvas.
fn doc(html: &str) -> Doc {
    let mut files = Added::new();
    files.insert("project.json".into(), (&br#"{"version":1,"pages":[{"id":"0:1","name":"One","file":"pages/one.html"}]}"#[..]).into());
    files.insert("pages/one.html".into(), format!("<body>{html}</body>").into_bytes().into());
    from_files("test", files).unwrap().0
}
/// The engine needs more stack than a test has.
fn deep<T: Send>(f: impl FnOnce() -> T + Send) -> T {
    std::thread::scope(|s| std::thread::Builder::new().stack_size(moteur::STACK).spawn_scoped(s, f).unwrap().join().unwrap())
}
fn write(d: &Doc, picked: Option<&[Id]>) -> Vec<u8> {
    kalka_fig::write(d, picked, &|_| None).unwrap()
}
/// The same without the document's own files: what Figma leaves of it.
fn records_alone(b: &[u8]) -> Vec<u8> {
    let mut r = Cursor::new(b);
    let index = Index::open(&mut r).unwrap();
    let mut out = Writer::new(Cursor::new(vec![]));
    for n in index.names().filter(|n| !n.starts_with("kalka/folder")).map(String::from).collect::<Vec<_>>() {
        out.add(&n, &index.read(&mut r, &n).unwrap()).unwrap()
    }
    out.end().unwrap().0.into_inner()
}
fn again(d: &Doc) -> Doc {
    kalka_fig::read("test", &records_alone(&write(d, None))).unwrap().0
}
fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("{id} is gone"))
}
fn named(d: &Doc, name: &str) -> Id {
    d.pages().iter().flat_map(|p| d.walk(p.body)).find(|i| d.is_layer(*i) && d.layer_name(*i) == name).unwrap_or_else(|| panic!("no {name}"))
}
/// Where each layer with an id is on its artboard.
fn places(d: &Doc) -> Vec<(String, [i32; 4])> {
    let e = moteur::Engine::new(|_| None);
    let mut out = vec![];
    for b in d.pages().iter().filter(|p| !p.internal).flat_map(|p| d.layers(p.body)) {
        for l in kalka_canvas::layers_of(&kalka_canvas::open_board(&e, d, b, "")).0 {
            let id = d.attr(l.id, name::KALKA_ID);
            if !id.is_empty() {
                out.push((id.to_string(), [l.rect.x, l.rect.y, l.rect.w, l.rect.h].map(|v| v.round() as i32)))
            }
        }
    }
    out.sort();
    out
}

#[test]
fn layers_stay_where_css_puts_them() {
    deep(|| {
        let d = doc(r#"
<div data-kalka-id="1:2" style="width: 600px; display: flex; flex-direction: column; gap: 12px; padding: 20px; background: linear-gradient(90deg, red, blue); border: 2px solid black">
  <h1 data-kalka-id="1:3" style="margin: 0; font-size: 40px; line-height: 48px">Hello <b>you</b></h1>
  <div data-kalka-id="1:4" style="display: grid; grid-template-columns: 1fr 2fr; gap: 10px">
    <div data-kalka-id="1:5" style="height: 30px; background: #123456"></div><div data-kalka-id="1:6" style="border-radius: 8px; box-shadow: 0 2px 4px rgba(0, 0, 0, 0.5)"></div>
    <div data-kalka-id="1:7" style="height: 50px; grid-column: span 2; opacity: 0.5"></div>
  </div>
  <div data-kalka-id="1:8" style="display: flex; justify-content: space-between; align-items: center">
    <div data-kalka-id="1:9" style="width: 50px; height: 20px"></div><div data-kalka-id="1:10" style="width: 50px; height: 60px; transform: rotate(90deg)"></div>
  </div>
  <div data-kalka-id="1:11" style="position: relative; height: 80px"><div data-kalka-id="1:12" style="position: absolute; right: 10px; bottom: 5px; width: 30px; height: 30px"></div>
    <svg data-kalka-id="1:13" width="24" height="24" viewBox="0 0 24 24"><path d="M2 2h20v20z" fill="red"/><circle cx="6" cy="16" r="4" stroke="blue" fill="none"/></svg></div>
  <ul data-kalka-id="1:14" style="margin: 0"><li data-kalka-id="1:15">one</li><li data-kalka-id="1:16" hidden>two</li></ul>
</div>"#);
        let back = again(&d);
        let (was, now) = (places(&d), places(&back));
        for (id, r) in &was {
            // The words of a list and the shapes of a drawing are one layer in Figma.
            let Some(n) = now.iter().find(|n| n.0 == *id) else { panic!("{id} is gone: {now:?}") };
            assert!(r.iter().zip(n.1).all(|(a, b)| (a - b).abs() <= 1), "{id} was at {r:?}, is at {:?}", n.1)
        }
        let css = |id: &str, p: &str| back.style(at(&back, id), p).to_string();
        assert_eq!((css("1:2", "display"), css("1:2", "gap"), css("1:4", "display"), css("1:7", "opacity")), ("flex".into(), "12px".into(), "grid".into(), "0.5".into()));
        assert!(css("1:2", "background-image").contains("linear-gradient"), "{}", back.attr(at(&back, "1:2"), name::STYLE));
        assert_eq!((back.node(at(&back, "1:3")).tag(), back.text_of(at(&back, "1:3"))), ("h1", "Hello you".into()));
        assert!(back.has_attr(at(&back, "1:16"), name::HIDDEN))
    })
}

const BUTTON: &str = r##"
<div data-kalka-id="1:2" data-kalka-name="Icon" style="width: 10px; height: 10px; background: #ff0000"></div>
<div data-kalka-id="1:3" data-kalka-name="Star" style="width: 14px; height: 14px; background: #ffff00"></div>
<div data-kalka-id="1:4" data-kalka-name="Button" style="display: flex; gap: 4px; padding: 8px; background: #eeeeee"><span data-kalka-id="1:5" data-kalka-name="Label">Go</span><div data-kalka-id="1:6" data-kalka-name="Dot" style="width: 6px; height: 6px; background: #00ff00"></div></div>
<div data-kalka-id="1:7" data-kalka-name="Screen" style="width: 400px; height: 300px; position: relative"></div>"##;

#[test]
fn components_keep_what_instances_change() {
    deep(|| {
        let mut d = doc(BUTTON);
        parts::watch(&mut d);
        let (icon, star, button, screen) = (at(&d, "1:2"), at(&d, "1:3"), at(&d, "1:4"), at(&d, "1:7"));
        for c in [icon, star, button] {
            assert!(parts::make_component(&mut d, c))
        }
        parts::insert_instance(&mut d, icon, button, NONE).unwrap();
        let (label, dot) = (at(&d, "1:5"), at(&d, "1:6"));
        let text = parts::expose(&mut d, label, Drives::Text, "Label").unwrap();
        let shows = parts::add_property(&mut d, button, PropertyKind::Boolean, "Dot", "true");
        parts::drive(&mut d, dot, Drives::Visible, Some(&shows));
        let one = parts::insert_instance(&mut d, button, screen, NONE).unwrap();
        let two = parts::insert_instance(&mut d, button, screen, NONE).unwrap();
        d.begin("");
        d.set_attr(two, name::KALKA_NAME, "Other");
        d.commit();
        assert!(parts::set_property(&mut d, two, &text, "Stop"));
        assert!(parts::set_property(&mut d, two, &shows, "false"));
        let nested = parts::nested_instances(&d, two)[0];
        assert!(parts::swap(&mut d, nested, star));
        d.begin("");
        d.set_style(two, "background", "#0000ff");
        d.commit();
        assert!(!parts::has_changes(&d, one));

        let back = again(&d);
        let button = at(&back, "1:4");
        assert!(parts::is_component(&back, button));
        let defs = parts::defined(&back, button);
        assert_eq!(defs.iter().map(|p| (&*p.name, &p.kind, &*p.default)).collect::<Vec<_>>(), [("Label", &PropertyKind::Text, "Go"), ("Dot", &PropertyKind::Boolean, "true")]);
        let (one, two) = (named(&back, "Screen"), named(&back, "Other"));
        let one = back.layers(one).next().unwrap();
        assert_eq!((parts::component_of(&back, one), parts::component_of(&back, two)), (Some(button), Some(button)));
        assert_eq!((back.text_of(one), back.text_of(two)), ("Go".into(), "Stop".into()));
        assert_eq!(defs.iter().map(|p| parts::value_of(&back, two, p)).collect::<Vec<_>>(), ["Stop", "false"]);
        assert_eq!((back.look(two, "background-color").to_lowercase(), back.look(one, "background-color").to_lowercase()), ("#0000ff".into(), "#eeeeee".into()));
        let shown = |i: Id| parts::component_name(&back, parts::component_of(&back, parts::nested_instances(&back, i)[0]).unwrap());
        assert_eq!((shown(one), shown(two)), ("Icon".into(), "Star".into()));
        assert_eq!(places(&d).len(), places(&back).len())
    })
}

#[test]
fn a_set_keeps_its_variants() {
    deep(|| {
        let set = r##"
<div data-kalka-id="1:2" data-kalka-type="component-set" data-kalka-name="Chip" style="width: 200px; height: 60px; position: relative" data-kalka-props='{"componentPropertyDefinitions":[{"id":"9:1","type":"VARIANT","name":"State","defaultValue":"Off","variantOptions":["On","Off"]}]}'>
<div data-kalka-id="1:3" data-kalka-type="component" data-kalka-name="State=Off" data-kalka-props='{"componentPropertyValues":{"State":"Off"}}' style="position: absolute; left: 0px; top: 0px; width: 20px; height: 20px; background: #111111"></div>
<div data-kalka-id="1:4" data-kalka-type="component" data-kalka-name="State=On" data-kalka-props='{"componentPropertyValues":{"State":"On"}}' style="position: absolute; left: 40px; top: 0px; width: 20px; height: 20px; background: #222222"></div>
</div><div data-kalka-id="1:5" data-kalka-name="Screen" style="width: 100px; height: 100px"></div>"##;
        let mut d = doc(set);
        parts::watch(&mut d);
        let (on, screen) = (at(&d, "1:4"), at(&d, "1:5"));
        parts::insert_instance(&mut d, on, screen, NONE).unwrap();
        let back = again(&d);
        let set = at(&back, "1:2");
        assert!(parts::is_set(&back, set));
        let p = &parts::defined(&back, set)[0];
        assert_eq!((&*p.id, &*p.default, &*p.options), ("9:1", "Off", &["On".to_string(), "Off".into()][..]));
        assert_eq!(parts::variant_values(&back, at(&back, "1:4"))["State"], "On");
        assert_eq!(parts::component_of(&back, back.layers(at(&back, "1:5")).next().unwrap()), Some(at(&back, "1:4")))
    })
}

#[test]
fn variables_and_styles_keep_their_links() {
    deep(|| {
        let mut d = doc(r##"<div data-kalka-id="1:2" style="width: 100px; height: 100px"><div data-kalka-id="1:3" style="width: 50px; height: 50px; background: #ff0000"></div><span data-kalka-id="1:4" style="font-size: 30px">Title</span></div>"##);
        parts::watch(&mut d);
        let mut v = Variables::of(&d);
        let c = v.add_collection(&mut d, "Theme");
        v.collections[c].modes[0].name = "Light".into();
        let dark = v.add_mode(&mut d, c, "Dark", 0);
        let ink = v.add(&mut d, c, "color/ink", VariableKind::Color, "#101010");
        assert!(v.set(&ink, dark, "#f0f0f0"));
        let gap = v.add(&mut d, c, "space/room", VariableKind::Number, "1.5rem");
        // A variable has its CSS name once it is kept.
        assert!(v.save(&mut d, "Variables"));
        let same = v.add(&mut d, c, "color/text", VariableKind::Color, &format!("var({})", v.get(&ink).unwrap().prop));
        assert!(v.save(&mut d, "Variables"));
        let (ink, gap, same) = (v.get(&ink).unwrap().clone(), v.get(&gap).unwrap().clone(), v.get(&same).unwrap().clone());
        let (board, title) = (at(&d, "1:2"), at(&d, "1:4"));
        let switch = kalka_doc::Name::of(&v.collections[c].switch());
        d.begin("");
        d.set_styles(board, &[("background", format!("var({})", ink.prop)), ("padding", format!("var({})", gap.prop))]);
        d.set_style(title, "color", &format!("var({})", same.prop));
        d.set_attr(board, switch, "dark");
        d.commit();
        let red = at(&d, "1:3");
        styles::add_style(&mut d, StyleUse::Fill, "Alarm", Some(red));
        styles::add_style(&mut d, StyleUse::Text, "Big", Some(title));

        let back = again(&d);
        let v = Variables::of(&back);
        assert_eq!(v.collections[0].modes.iter().map(|m| &*m.name).collect::<Vec<_>>(), ["Light", "Dark"]);
        let worth = |n: &str| v.all().find(|x| x.1.name == n).map(|x| x.1.values.iter().map(|s| s.to_lowercase()).collect::<Vec<_>>()).unwrap();
        assert_eq!(worth("color/ink"), ["#101010", "#f0f0f0"]);
        // Figma's numbers are pixels.
        assert_eq!(worth("space/room")[0], "24px");
        assert_eq!(worth("color/text")[0], format!("var({})", v.all().find(|x| x.1.name == "color/ink").unwrap().1.prop));
        let css = |id: &str| back.attr(at(&back, id), name::STYLE).to_string();
        assert!(css("1:2").contains(&format!("var({})", ink.prop)) && css("1:2").contains(&format!("var({})", gap.prop)), "{}", css("1:2"));
        assert!(css("1:4").contains(&format!("var({})", same.prop)), "{}", css("1:4"));
        for (id, u, n) in [("1:3", StyleUse::Fill, "Alarm"), ("1:4", StyleUse::Text, "Big")] {
            let s = styles::style_used(&back, at(&back, id), u).and_then(|s| styles::style_named(&back, &s)).unwrap();
            assert_eq!((back.layer_name(s), styles::style_kind(&back, s)), (n.into(), Some(u.kind())))
        }
    })
}

#[test]
fn css_figma_has_no_words_for_comes_back_with_the_document() {
    deep(|| {
        let d = doc(r#"<div data-kalka-id="1:2" style="width: calc(10vw + 3px); animation: spin 2s infinite">x</div>"#);
        let b = write(&d, None);
        let (back, ..) = kalka_fig::read("test", &b).unwrap();
        assert_eq!(back.write_page(0), d.write_page(0))
    })
}

#[test]
fn picked_layers_bring_what_they_need_and_nothing_else() {
    deep(|| {
        let mut d = doc(BUTTON);
        parts::watch(&mut d);
        let (icon, star, button, screen) = (at(&d, "1:2"), at(&d, "1:3"), at(&d, "1:4"), at(&d, "1:7"));
        for c in [icon, star, button] {
            assert!(parts::make_component(&mut d, c))
        }
        parts::insert_instance(&mut d, icon, button, NONE).unwrap();
        let one = parts::insert_instance(&mut d, button, screen, NONE).unwrap();
        d.begin("");
        d.set_attr(one, name::KALKA_NAME, "Picked");
        d.commit();
        let (back, ..) = kalka_fig::read("part", &write(&d, Some(&[one]))).unwrap();
        let shown: Vec<String> = back.pages().iter().filter(|p| !p.internal).flat_map(|p| back.layers(p.body)).map(|i| back.layer_name(i)).collect();
        assert_eq!(shown, ["Picked"]);
        let mut kept: Vec<String> = parts::components(&back).into_iter().map(|c| back.layer_name(c)).collect();
        kept.sort();
        assert_eq!(kept, ["Button", "Icon"]);
        assert!(back.pages().iter().all(|p| back.walk(p.body).all(|i| back.layer_name(i) != "Screen")));
        assert!(kalka_fig::write(&d, Some(&[]), &|_| None).is_err())
    })
}

#[test]
fn a_live_background_comes_back() {
    deep(|| {
        let waves = r#"{"colors":[{"a":1,"b":1,"g":0,"r":0},{"a":1,"b":1,"g":1,"r":1}],"params":{"frequency":0.25},"preset":"waves","speed":0.5}"#;
        let layer = |id: &str, s: &str| format!("<div data-kalka-id=\"{id}\" data-paper-shader data-kalka-shader='{s}' style=\"width: 80px; height: 40px; background: #ff0000\"></div>");
        let d = doc(&(layer("1:2", waves) + &layer("1:3", &waves.replace("waves", "nothing we know"))));
        let back = again(&d);
        let shade = kalka_shade::Shade::of(&back, at(&back, "1:2"));
        assert!(shade.is_some() && shade == kalka_shade::Shade::of(&d, at(&d, "1:2")));
        assert!(back.has_attr(at(&back, "1:2"), name::PAPER_SHADER));
        // What stands under it is Figma's to show.
        assert!(back.attr(at(&back, "1:2"), name::STYLE).contains("background"));
        assert!(!back.has_attr(at(&back, "1:3"), name::KALKA_SHADER))
    })
}

/// The shapes of a drawing: what each draws, and with what.
fn drawn(d: &Doc, id: Id) -> Vec<[String; 3]> {
    d.children(id).filter(|k| d.node(*k).tag() == "path").map(|k| ["d", "fill", "stroke-width"].map(|n| d.attr(k, kalka_doc::Name::of(n)).to_string())).collect()
}

#[test]
fn a_brush_comes_back_with_the_path_it_follows() {
    deep(|| {
        let props = r##"{"strokeBrush":{"type":"SCATTER","id":"dots","gap":3,"wiggle":0,"sizeJitter":0,"angularJitter":0,"rotation":0,"reverse":false,"seed":1},"vectorNetwork":{"regions":[],"segments":[{"start":0,"end":1,"tangentStart":{"x":0,"y":0},"tangentEnd":{"x":0,"y":0}}],"vertices":[{"x":0,"y":10},{"x":100,"y":10}]},"strokes":[{"type":"SOLID","visible":true,"opacity":1,"color":{"r":1,"g":0,"b":0,"a":1},"weight":10,"align":"CENTER","cap":"ROUND","join":"MITER"}],"fills":[]}"##;
        let svg = |id: &str, inside: &str| format!("<svg data-kalka-id='{id}' data-kalka-props='{props}' width='100' height='20' viewBox='0 0 100 20' style='position: absolute; left: 30px; top: 40px; overflow: visible'>{inside}</svg>");
        let cover = "d='M0 5L10 5L10 15L0 15ZM40 5L50 5L50 15L40 15Z' fill='#ff0000'";
        // Ours, then as the official app leaves one: without the path.
        let ours = svg("1:3", &format!("<path d='M0 10L100 10' fill='none' stroke='#ff0000' stroke-width='10' stroke-linecap='round' stroke-opacity='0'/><path data-kalka-swell {cover} stroke='none'/>"));
        let d = doc(&format!("<div data-kalka-id='1:2' style='position: relative; width: 300px; height: 200px'>{ours}{}</div>", svg("1:4", &format!("<path {cover}/>"))));
        let back = again(&d);
        for id in ["1:3", "1:4"] {
            let i = at(&back, id);
            let shapes = drawn(&back, i);
            assert_eq!(shapes.len(), 2, "{}", back.outer_html(i));
            assert_eq!(shapes[0][2], "10");
            assert_eq!(kalka_style::Rgba::parse(&shapes[1][1]), kalka_style::Rgba::parse("#ff0000"));
            // Three dots along a hundred points, thirty apart.
            assert_eq!(kalka_vector::Path::read(&shapes[1][0]).loops.len(), 3);
            let member = |d: &Doc, i: Id, k: &str| kalka_style::props::member(d, i, k);
            assert_eq!(member(&back, i, "strokeBrush"), member(&d, at(&d, id), "strokeBrush"));
            let path = kalka_style::swell::read_points(&member(&back, i, "vectorNetwork").unwrap()).bounds().unwrap();
            assert_eq!((path.min.x, path.max.x), (0.0, 100.0));
            assert_eq!(kalka_style::Stroke::of_json(&member(&back, i, "strokes").unwrap()[0]).unwrap().weight, 10.0)
        }
        // The path stands where it stood, its box being its own.
        let r = places(&back).into_iter().find(|p| p.0 == "1:3").unwrap().1;
        assert_eq!((r[0], r[1], r[2]), (30, 50, 100))
    })
}
