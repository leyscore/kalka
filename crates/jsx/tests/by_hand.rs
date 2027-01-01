// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a person changes on the canvas in a component that code draws goes in its code.
use kalka_doc::*;
use kalka_jsx::component::*;
use kalka_parts::code::code_of;
use kalka_parts::*;

const CARD: &str = r##"const tints = { calm: "#eef2ff", loud: "#ff0055" }

export default function Card({ title = "Hello", tone = "calm", big = false, tags = 2 }) {
  return (
    <Frame flex="col" gap={8} p={12} bg={tints[tone]} rounded={8}>
      <Text size={big ? 24 : 16} weight={600} color="#111111">{title}</Text>
      <Text size={12} color="#333333">Fixed words</Text>
      {big && <Rectangle name="Line" w={40} h={2} bg="#000000" />}
      <Frame name="Tags" flex="row" gap={4}>
        {Array.from({ length: tags }).map((_, i) => <Text size={11}>{`Tag ${i + 1}`}</Text>)}
      </Frame>
    </Frame>
  )
}
"##;

fn doc() -> Doc {
    let mut d = Doc::new();
    d.add_page("Page 1");
    kalka_jsx::watch(&mut d);
    let body = d.pages()[0].body;
    step(&mut d, |d| {
        let f = d.create("div");
        d.set_attr(f, name::KALKA_ID, "f");
        d.insert(f, body, NONE)
    });
    d
}
fn step<T>(d: &mut Doc, f: impl FnOnce(&mut Doc) -> T) -> T {
    d.begin("Test");
    let out = f(d);
    d.commit();
    out
}
fn made(d: &mut Doc, code: &str) -> Id {
    let body = d.pages()[0].body;
    make(d, body, code, &[]).unwrap_or_else(|e| panic!("{}", told(&e)))
}
fn placed(d: &mut Doc, c: Id) -> Id {
    let f = d.by_kalka_id("f").unwrap();
    insert_instance(d, c, f, NONE).unwrap()
}
fn text(d: &Doc, id: Id, n: usize) -> Id {
    d.walk(id).filter(|i| d.is_text_layer(*i)).nth(n).unwrap()
}
fn style(d: &mut Doc, id: Id, n: &str, v: &str) {
    step(d, |d| d.set_style(id, n, v));
}
fn say(d: &mut Doc, id: Id, words: &str) {
    let run = d.children(id).next().unwrap();
    step(d, |d| d.set_text(run, words))
}
#[track_caller]
fn has(d: &Doc, c: Id, part: &str) {
    let code = code_of(d, c).unwrap();
    assert!(code.contains(part), "no {part} in:\n{code}")
}

#[test]
fn a_value_changes_where_the_code_has_it() {
    let mut d = doc();
    let c = made(&mut d, CARD);
    let i = placed(&mut d, c);
    // Said on the element, chosen between two, and from a table.
    style(&mut d, c, "border-radius", "20px");
    has(&d, c, "rounded={20}");
    let t = text(&d, c, 0);
    style(&mut d, t, "font-size", "18px");
    has(&d, c, "size={big ? 24 : 18}");
    style(&mut d, c, "background", "#dddddd");
    has(&d, c, "calm: \"#dddddd\", loud: \"#ff0055\"");
    assert_eq!(text(&d, c, 0), t, "the same layer is there");
    assert_eq!((d.style(i, "border-radius"), d.style(text(&d, i, 0), "font-size")), ("20px", "18px"), "and instances follow");
    // One it did not say yet, and one it says in another way.
    style(&mut d, t, "letter-spacing", "2px");
    has(&d, c, "color=\"#111111\" letterSpacing={2}");
    style(&mut d, c, "padding", "12px 30px");
    has(&d, c, "gap={8} px={30} py={12} bg");
    assert!(!kalka_jsx::missed());
    // All in one step to take back.
    d.undo();
    has(&d, c, "p={12}");
    assert_eq!(d.style(i, "padding"), "12px")
}

#[test]
fn words_change_where_the_code_has_them() {
    let mut d = doc();
    let c = made(&mut d, CARD);
    let i = placed(&mut d, c);
    let (a, b, t) = (text(&d, c, 0), text(&d, c, 1), text(&d, c, 2));
    say(&mut d, a, "New title");
    has(&d, c, "title = \"New title\"");
    say(&mut d, b, "Other {words}");
    has(&d, c, "{\"Other {words}\"}</Text>");
    assert_eq!((d.text_of(text(&d, i, 0)), d.text_of(text(&d, i, 1))), ("New title".into(), "Other {words}".into()));
    // Worked out: nothing in the code is these words.
    let before = code_of(&d, c);
    assert!(!kalka_jsx::missed());
    say(&mut d, t, "Mine");
    assert!(kalka_jsx::missed());
    assert_eq!((code_of(&d, c), d.text_of(text(&d, c, 2))), (before, "Tag 1".into()))
}

#[test]
fn layers_put_in_taken_away_and_moved_are_in_the_code() {
    let mut d = doc();
    let c = made(&mut d, CARD);
    let i = placed(&mut d, c);
    let (a, b) = (text(&d, c, 0), text(&d, c, 1));
    let tag = text(&d, i, 2);
    style(&mut d, tag, "color", "red");
    // Another layer, between the two texts.
    let new = step(&mut d, |d| {
        let r = d.create("div");
        let id = d.fresh_id();
        d.set_attr(r, name::KALKA_ID, &id);
        d.set_attr(r, name::KALKA_TYPE, "rectangle");
        d.set_attr(r, name::KALKA_NAME, "Bar");
        d.set_styles(r, &[("width", "30px"), ("height", "4px"), ("background", "#00ff00")]);
        d.insert(r, c, b);
        r
    });
    has(&d, c, "{title}</Text>\n      <Rectangle name=\"Bar\" w={30} h={4} bg=\"#00ff00\" />\n      <Text size={12}");
    assert!(d.has(new) && d.parent(new) == Some(c), "it is the layer that was put there");
    assert_eq!(d.layers(i).count(), 4);
    // The two texts change places: each instance keeps what it changed.
    let mine = text(&d, i, 0);
    style(&mut d, mine, "color", "blue");
    step(&mut d, |d| {
        let _ = d.move_to(a, c, d.next(b).unwrap_or(NONE));
    });
    has(&d, c, "bg=\"#000000\" />}\n      <Text size={big");
    assert_eq!((d.text_of(text(&d, i, 1)), d.style(text(&d, i, 1), "color")), ("Hello".into(), "blue"));
    assert_eq!(text(&d, i, 1), mine);
    // One goes, and what shows only when asked stays where it was.
    step(&mut d, |d| d.remove(b));
    let code = code_of(&d, c).unwrap();
    assert!(!code.contains("Fixed words") && code.contains("{big && <Rectangle name=\"Line\""), "{code}");
    assert_eq!(d.style(text(&d, i, 1), "color"), "red", "the tag it changed: {code}");
    assert!(set_property(&mut d, i, "code:big", "true"));
    assert_eq!(d.layers(i).count(), 4);
    assert!(!kalka_jsx::missed());
    d.undo();
    d.undo();
    has(&d, c, "Fixed words")
}

#[test]
fn an_instance_in_it_is_given_values_in_the_code() {
    let mut d = doc();
    let card = made(&mut d, CARD);
    let c = made(&mut d, "export default function Row({ first = \"One\" }) {\n  return (\n    <Frame flex=\"row\" gap={8}>\n      <Card title={first} />\n      <Card tone=\"loud\" />\n    </Frame>\n  )\n}\n");
    let i = placed(&mut d, c);
    let two: Vec<Id> = d.layers(c).collect();
    assert!(set_property(&mut d, two[0], "code:title", "Uno"));
    has(&d, c, "first = \"Uno\"");
    assert!(set_property(&mut d, two[1], "code:big", "true"));
    has(&d, c, "<Card tone=\"loud\" big={true} />");
    let of = |d: &Doc| d.layers(i).map(|k| (d.text_of(text(d, k, 0)), d.style(text(d, k, 0), "font-size").to_string())).collect::<Vec<_>>();
    assert_eq!(of(&d), [("Uno".into(), "16px".into()), ("Hello".into(), "24px".to_string())]);
    // Its own code can change under it.
    let new = code_of(&d, card).unwrap().replace("big ? 24", "big ? 30");
    set_code(&mut d, card, &new, &[]).unwrap();
    assert_eq!(of(&d)[1].1, "30px")
}

#[test]
fn a_component_made_of_layers_becomes_code() {
    let mut d = Doc::new();
    d.add_page("Page 1");
    kalka_jsx::watch(&mut d);
    let body = d.pages()[0].body;
    let c = step(&mut d, |d| {
        d.read_nodes("<div data-kalka-id=c data-kalka-name='Price tag' style='display: flex; flex-direction: row; gap: 6px; padding: 8px; background: #112233; border-radius: 6px'><div data-kalka-id=dot data-kalka-name=Dot data-kalka-type=rectangle style='width: 8px; height: 8px; background: #ff0000'></div><span data-kalka-id=t data-kalka-type=text style='font-size: 14px; color: #ffffff'>9 €</span></div><div data-kalka-id=f></div>", body);
        let c = d.by_kalka_id("c").unwrap();
        make_component(d, c);
        c
    });
    let (dot, t) = (d.by_kalka_id("dot").unwrap(), d.by_kalka_id("t").unwrap());
    let show = add_property(&mut d, c, PropertyKind::Boolean, "Show dot", "true");
    drive(&mut d, dot, Drives::Visible, Some(&show));
    let price = add_property(&mut d, c, PropertyKind::Text, "Price", "9 €");
    drive(&mut d, t, Drives::Text, Some(&price));
    let i = placed(&mut d, c);
    assert!(set_property(&mut d, i, &price, "12 €"));
    let mine = d.layers(i).next().unwrap();
    style(&mut d, mine, "background", "#00ff00");
    let was: Vec<Id> = d.layers(i).chain(d.layers(c)).collect();
    from_layers(&mut d, c).unwrap_or_else(|e| panic!("{}", told(&e)));
    has(&d, c, "export default function PriceTag({ showDot = true, price = \"9 €\" })");
    has(&d, c, "{showDot && <Rectangle name=\"Dot\" w={8} h={8} bg=\"#ff0000\" />}");
    has(&d, c, "{price}</Text>");
    assert_eq!(d.layers(i).chain(d.layers(c)).collect::<Vec<_>>(), was, "the same layers");
    assert_eq!((d.style(mine, "background"), d.text_of(text(&d, i, 0))), ("#00ff00", "12 €".into()));
    assert_eq!((d.style(c, "padding"), d.style(i, "gap")), ("8px", "6px"));
    let ps = defined(&d, c);
    assert_eq!(value_of(&d, i, &ps[1]), "12 €");
    assert!(set_property(&mut d, i, "code:showDot", "false"));
    assert_eq!(d.layers(i).count(), 1);
    // And back.
    kalka_parts::code::put_code(&mut d, c, None, &[], &[], Default::default());
    assert!(!kalka_parts::code::is_coded(&d, c) && d.layers(c).count() == 2)
}

const ITEM: &str = r##"const looks = {
  default: { bg: "#ffffff", ink: "#555555" },
  hover: { bg: "#ffffff", ink: "#111111" },
  active: { bg: "#111111", ink: "#ffffff" },
}

export default function NavItem({ label = "Home", state = "default" }) {
  const s = looks[state]
  return (
    <Frame name="NavItem" w={260} flex="row" items="center" gap={12} px={14} py={12} bg={s.bg} rounded={10}>
      <Text size={15} color={s.ink}>{label}</Text>
    </Frame>
  )
}
"##;

#[test]
fn what_was_changed_on_a_copy_goes_in_the_code_for_what_it_shows() {
    let mut d = doc();
    let c = made(&mut d, ITEM);
    let (a, b, other) = (placed(&mut d, c), placed(&mut d, c), placed(&mut d, c));
    for (i, state) in [(b, "active"), (other, "active")] {
        set_property(&mut d, i, "code:state", state);
    }
    set_property(&mut d, b, "code:label", "People");
    assert!(!looks_changed(&d, b), "its values are no change");
    // It fills its frame: that is its own.
    step(&mut d, |d| d.set_styles(b, &[("width", "100%"), ("align-self", "stretch")]));
    assert!(!looks_changed(&d, b) && !push(&mut d, b));

    step(&mut d, |d| d.set_styles(b, &[("padding", "8px"), ("background", "#0000ff")]));
    assert!(looks_changed(&d, b));
    let steps = d.steps();
    assert!(push(&mut d, b));
    assert_eq!(d.steps(), steps + 1);
    has(&d, c, "p={8}");
    has(&d, c, "active: { bg: \"#0000ff\"");
    has(&d, c, "default: { bg: \"#ffffff\"");
    has(&d, c, "label = \"Home\", state = \"default\"");
    let of = |d: &Doc, i| (d.style(i, "padding").to_string(), kalka_style::Rgba::parse(d.style(i, "background")).or(kalka_style::Rgba::parse(d.style(i, "background-color"))).unwrap().digits());
    assert_eq!(of(&d, other), ("8px".into(), "0000FF".into()), "the others follow");
    assert_eq!(of(&d, a), ("8px".into(), "FFFFFF".into()), "each in its state");
    assert_eq!(of(&d, b), of(&d, other));
    assert!(!looks_changed(&d, b), "nothing is its own any more: {:?}", overrides(&d, b));
    assert_eq!((d.style(b, "width"), d.text_of(text(&d, b, 0))), ("100%", "People".into()));
    d.undo();
    assert!(looks_changed(&d, b) && of(&d, other).0 != "8px");

    // A layer in it.
    let t = text(&d, a, 0);
    style(&mut d, t, "font-size", "18px");
    assert!(looks_changed(&d, a) && push(&mut d, a));
    has(&d, c, "size={18}");
    assert_eq!(d.style(text(&d, other, 0), "font-size"), "18px")
}
