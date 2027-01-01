// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers to code, that code changed, and back over the same layers.
use kalka_doc::*;
use kalka_jsx::*;

fn doc(html: &str) -> Doc {
    let mut d = Doc::new();
    d.read_sheet("tokens.css", ":root { --brand: #ff0000; --gap: 12px }");
    d.read_sheet("styles.css", ".card { border-radius: 8px; box-shadow: 0 1px 2px #0003 }");
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(html, body);
    d
}
fn first(d: &Doc) -> Id {
    d.layers(d.pages()[0].body).next().unwrap()
}
fn code(d: &Doc) -> Code {
    write(d, &[first(d)], &|_| Some([10.0, 20.0, 300.0, 200.0]), &Alone)
}
/// The code of the first layer, read again: it has to be the same layers in the same order.
fn drawn(d: &Doc, c: &Code) -> Drawn {
    let drawing = match read(&c.text, &Alone.variables(d), around(d, first(d))) {
        Ok(d) => d,
        Err(e) => panic!("line {}: {}\n{}", e.line, e.why, c.text),
    };
    let starts: Vec<usize> = c.starts.iter().flatten().copied().collect();
    assert_eq!(drawing.layers.iter().map(|l| l.at).collect::<Vec<_>>(), starts, "{}", c.text);
    Drawn { nodes: c.nodes.iter().map(|n| Some(*n)).collect(), drawing }
}
const HERE: Spot = Spot { parent: 0, before: NONE, x: 0.0, y: 0.0 };
/// The HTML once the code of the first layer is changed, which one undo takes back.
#[track_caller]
fn changed(html: &str, how: impl Fn(&str) -> String) -> String {
    let mut d = doc(html);
    let was = d.write_page(0);
    let c = code(&d);
    let from = drawn(&d, &c);
    let new = how(&c.text);
    let to = read(&new, &Alone.variables(&d), Flow::None).unwrap_or_else(|e| panic!("{}: {}\n{new}", e.line, e.why));
    d.begin("Edit JSX");
    let (now, why) = draw(&mut d, &Alone, &from, to, HERE);
    d.commit();
    assert_eq!(why, None);
    assert!(now.nodes.iter().all(Option::is_some));
    let out = d.write_page(0);
    if out != was {
        d.undo();
        assert_eq!(d.write_page(0), was, "undo");
    }
    out
}

const PAGE: &str = r##"<div data-kalka-id="a" class="card" style="width: 100px; display: flex; flex-direction: column; background-color: red; clip-path: circle(4px)">
  <p data-kalka-id="b" style="color: blue">One</p>
  <p data-kalka-id="c">Two</p>
</div>"##;

#[test]
fn only_what_the_code_changes_is_changed() {
    let same = changed(PAGE, str::to_string);
    assert_eq!(same, doc(PAGE).write_page(0));
    let html = |from: &str, to: &str| changed(PAGE, |c| {
        assert!(c.contains(from), "no {from} in {c}");
        c.replacen(from, to, 1)
    });
    assert_eq!(html("w={100}", "w={200}"), same.replace("100px", "200px"));
    let green = html("bg=\"#ff0000\"", "bg=\"green\"");
    assert!(green.contains("background: green") && !green.contains("background-color") && green.contains("clip-path: circle(4px)") && green.contains("class=\"card\""), "{green}");
    let three = html(">Two<", ">Three<");
    assert!(three.contains(">Three</p>") && three.contains("data-kalka-id=\"c\""), "{three}");
    // What a class says is said no more.
    let flat = html(" rounded={8}", "");
    assert!(flat.contains("border-radius: unset"), "{flat}");
    let alone = changed(PAGE, |c| c.lines().filter(|l| !l.contains(">One<")).collect::<Vec<_>>().join("\n"));
    assert!(!alone.contains("One") && alone.contains("Two"), "{alone}")
}

#[test]
fn layers_change_places_and_new_ones_come_between() {
    let moved = changed(PAGE, |c| {
        let l: Vec<&str> = c.lines().collect();
        [l[0], l[2], "<Rectangle name=\"Bar\" w={4} h={4} />", l[1], l[3]].join("\n")
    });
    let at = |s: &str| moved.find(s).unwrap_or_else(|| panic!("no {s} in {moved}"));
    assert!(at("data-kalka-id=\"c\"") < at("\"Bar\"") && at("\"Bar\"") < at("data-kalka-id=\"b\""), "{moved}")
}

#[test]
fn a_layer_says_all_of_its_look() {
    let d = doc(
        r##"<section data-kalka-name="Hero" data-kalka-locked="true" data-kalka-props='{"cornerSmoothing":0.6,"isMask":true}' style="width: 300px; height: 50%; min-width: 20px; padding: 8px 16px; display: flex; gap: 12px; justify-content: space-between; background: linear-gradient(180deg, #f00 0%, #00f8 100%); border-bottom: 2px solid #123456; border-radius: 4px 4px 0 0; opacity: 0.5; transform: rotate(45deg); mix-blend-mode: multiply; overflow: hidden; filter: blur(3px); backdrop-filter: blur(4px)">
<h1 style="flex: 1 1 0; letter-spacing: 0.1em; line-height: 1.5">Big &amp; {bold}</h1>
<button style="padding: 4px; background: #000; color: #fff; text-align: center">Go</button>
Loose words
<div style="position: absolute; left: 3px; top: 4px; width: 5px; height: 6px; outline: 2px dashed red; outline-offset: -1px" hidden></div>
<svg viewBox="0 0 2 2" data-kalka-name="Mark" style="width: 2px"><path fill-rule="evenodd" d="M0 0"></path></svg></section>"##,
    );
    let c = code(&d);
    drawn(&d, &c);
    let is = r##"<Section name="Hero"##.replace("Section", "Frame")
        + r##"" w={300} h="50%" minW={20} x={0} y={0} fills={[linearGradient([['#ff0000', 0], ['#0000ff88', 1]], { transform: { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 } })]} stroke="#123456" strokeWeights={{ top: 0, right: 0, bottom: 2, left: 0 }} roundedTL={4} roundedTR={4} cornerSmoothing={0.6} mask="alpha" opacity={0.5} rotate={45} blendMode="multiply" overflow="hidden" blur={3} effects={[backgroundBlur({ radius: 4 })]} locked flex="row" gap={12} px={16} py={8} justify="between">
  <Text name="Big &amp; {bold}" w="fill" h="hug" size={32} weight={700} color="#000000" lineHeight={48} letterSpacing={3.2}>{"Big & {bold}"}</Text>
  <Frame name="Go" w="hug" h="hug" bg="#000000" flex="row" p={4} justify="center" items="center">
    <Text size={13.33} font="Arial" color="#ffffff" textAlign="center" textAlignVertical="center">Go</Text>
  </Frame>
  <Text size={16} color="#000000">Loose words</Text>
  <Frame name="div" w={5} h={6} position="absolute" x={3} y={4} stroke="#ff0000" strokeWidth={2} strokeAlign="center" strokeDash={[6, 4]} visible={false} />
  <svg name="Mark" viewBox="0 0 2 2" style={{ width: "2px" }}><path fillRule="evenodd" d="M0 0" /></svg>
</Frame>
"##;
    let is = is.replace("name=\"Big &amp; {bold}\"", "name={\"Big & {bold}\"}");
    assert_eq!(c.text, is)
}

#[test]
fn variables_are_said_beside_their_values() {
    let html = r##"<div style="width: 10px; display: flex; background: var(--brand); padding: 4px var(--gap); gap: var(--gap); border: 1px solid var(--brand)"><p style="color: var(--brand)">A</p></div>"##;
    let c = code(&doc(html)).text;
    assert!(c.contains("bg=\"#ff0000\"") && c.contains("bind={{ 'fills/0/color': designVar('brand'), itemSpacing: designVar('gap'), paddingLeft: designVar('gap'), paddingRight: designVar('gap'), 'strokes/0/color': designVar('brand') }}"), "{c}");
    assert!(c.contains("color=\"#ff0000\" bind={{ 'fills/0/color': designVar('brand') }}>A<"), "{c}");
    // Another value beside `bind` is what the person asks for; the others still follow.
    let out = changed(html, |c| c.replacen("bg=\"#ff0000\"", "bg=\"#00ff00\"", 1));
    assert!(out.contains("background: #00ff00") && out.contains("color: var(--brand)") && out.contains("gap: var(--gap)"), "{out}");
    let out = changed(html, |c| c.replacen("'fills/0/color': designVar('brand'), ", "", 1));
    assert!(out.contains("background: #ff0000"), "{out}")
}

#[test]
fn code_draws_the_same_layers_elsewhere() {
    let d = doc(PAGE);
    let c = code(&d);
    let mut new = doc("");
    let body = new.pages()[0].body;
    let to = read(&c.text, &[], Flow::None).unwrap();
    new.begin("Paste");
    draw(&mut new, &Alone, &Drawn::default(), to, Spot { parent: body, x: 5.0, ..HERE });
    new.commit();
    assert_eq!(new.place(first(&new)), (0.0, 0.0));
    assert_eq!(code(&new).text, c.text.replace("shadow=\"0 ", "shadow=\"0px ").replace("flex=\"col\"", "flex=\"col\" items=\"start\""));
}

#[test]
fn an_icon_keeps_its_drawing_when_only_its_look_changes() {
    let mut d = doc("<div style=\"width: 9px; display: flex\"></div>");
    let c = code(&d);
    let from = drawn(&d, &c);
    let mut to = read("<Frame w={90} flex=\"row\"><Icon name=\"lucide:heart\" size={20} color=\"#ff0000\" label=\"Like\" /></Frame>", &[], Flow::None).unwrap();
    assert_eq!(to.dress(&icons_in(&d, [first(&d)])), ["lucide:heart"]);
    to.dress(&[("lucide:heart".into(), "<svg width=\"24\" viewBox=\"0 0 24 24\"><path d=\"M1 1H9\" stroke=\"currentColor\"/></svg>".into())]);
    let (was, _) = draw(&mut d, &Alone, &from, to, HERE);
    let icon = was.nodes[1].unwrap();
    assert_eq!((d.attr(icon, icon_name()), d.style(icon, "width"), d.style(icon, "color")), ("lucide:heart", "20px", "#ff0000"));
    assert!(code(&d).text.contains("<Icon name=\"lucide:heart\" size={20} color=\"#ff0000\" label=\"Like\" />"), "{}", code(&d).text);
    // The page has the drawing: nothing is asked again.
    let mut to = read("<Frame w={90} flex=\"row\"><Icon name=\"lucide:heart\" size={32} label=\"Like\" /><Icon name=\"lucide:heart\" label=\"Two\" /></Frame>", &[], Flow::None).unwrap();
    assert!(to.dress(&icons_in(&d, [first(&d)])).is_empty());
    let (now, _) = draw(&mut d, &Alone, &was, to, HERE);
    assert_eq!((now.nodes[1], d.style(icon, "width"), d.style(icon, "color")), (Some(icon), "32px", "#000000"));
    let two = now.nodes[2].unwrap();
    assert_eq!((d.layer_name(two).as_str(), d.style(two, "width")), ("Two", "24px"));
}

#[test]
fn several_new_artboards_stand_apart() {
    let mut d = doc(PAGE);
    let body = d.pages()[0].body;
    let to = read("<Frame w={1} h={1} /><Frame w={1} h={1} /><Frame x={7} w={1} h={1} />", &[], Flow::None).unwrap();
    let (n, _) = draw(&mut d, &Alone, &Drawn::default(), to, Spot { parent: body, before: NONE, x: 100.0, y: 50.0 });
    let places: Vec<(f32, f32)> = n.nodes.iter().map(|i| d.place(i.unwrap())).collect();
    assert_eq!(places, [(100.0, 50.0), (124.0, 74.0), (7.0, 98.0)]);
    let to = read("<Instance of=\"Nope\" />", &[], Flow::None).unwrap();
    assert_eq!(missing(&d, &Alone, &to), [("Nope".to_string(), 0)])
}

#[test]
fn a_drawing_says_the_side_its_line_is_on() {
    let d = doc("<svg data-kalka-props='{\"strokeAlign\":\"OUTSIDE\"}' viewBox=\"0 0 9 9\" style=\"width: 9px; height: 9px\"><path d=\"M0 0H9V9Z\" stroke=\"#ff0000\"/></svg>");
    let c = code(&d);
    assert!(c.text.contains("strokeAlign=\"outside\""), "{}", c.text);
    let mut new = doc("");
    let body = new.pages()[0].body;
    draw(&mut new, &Alone, &Drawn::default(), read(&c.text, &[], Flow::None).unwrap(), Spot { parent: body, ..HERE });
    assert_eq!(kalka_style::stroke::side_of(&new, first(&new)), kalka_style::Align::Outside);
    assert_eq!(code(&new).text, c.text)
}
