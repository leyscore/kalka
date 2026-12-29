// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components that code draws.
use kalka_doc::*;
use kalka_jsx::component::*;
use kalka_parts::*;

const BUTTON: &str = r##"type Props = { label?: string; size?: "sm" | "md" | "lg"; icon?: boolean; count?: number; tint?: string; onClick?: () => void; children?: React.ReactNode }

const pads = { sm: 6, md: 10, lg: 16 }

export default function Button({ label = "Get started", size = "md", icon = false, count = 0, tint = "#1f5eff", onClick, children }: Props) {
  return (
    <Frame flex="row" gap={8} p={pads[size]} bg={tint} rounded={8}>
      {icon && <Rectangle name="Icon" w={16} h={16} bg="#ffffff" />}
      <Text size={size === "lg" ? 18 : 14} color="#ffffff">{label}</Text>
      {count > 0 && <Text size={12} color="#ffffff">{`(${count})`}</Text>}
      {children}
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
fn words(d: &Doc, id: Id) -> Vec<String> {
    d.walk(id).filter(|i| d.is_text_layer(*i)).map(|i| d.text_of(i)).collect()
}
fn give(d: &mut Doc, i: Id, name: &str, v: &str) {
    assert!(set_property(d, i, &format!("code:{name}"), v), "{name}")
}
fn text(d: &Doc, id: Id, n: usize) -> Id {
    d.walk(id).filter(|i| d.is_text_layer(*i)).nth(n).unwrap()
}

#[test]
fn code_says_its_properties() {
    let a = about(BUTTON).unwrap();
    let all: Vec<_> = a.properties.iter().map(|p| (&*p.name, p.kind.clone(), &*p.default, p.options.join(" "))).collect();
    use PropertyKind::*;
    let one = |n, k, d, o: &str| (n, k, d, o.to_string());
    assert_eq!(all, [one("label", Text, "Get started", ""), one("size", Choice, "md", "sm md lg"), one("icon", Boolean, "false", ""), one("count", Number, "0", ""), one("tint", Color, "#1f5eff", ""), one("children", Slot, "", "")]);
    assert_eq!(a.name, "Button");
    // Without types, what the code does with them tells as much.
    let a = about(r#"const tones = { calm: "red", loud: "blue" }; const Tag = ({ tone = "calm", shape, off, words }) => <Frame bg={tones[tone]} rounded={shape === "round" ? 9 : 0}>{off ? null : <Text>{words}</Text>}</Frame>"#).unwrap();
    let all: Vec<_> = a.properties.iter().map(|p| (&*p.name, p.kind.clone(), p.options.join(" "))).collect();
    assert_eq!(all, [("tone", Choice, "calm loud".into()), ("shape", Choice, "round".into()), ("off", Boolean, "".into()), ("words", Text, "".into())])
}

#[test]
fn a_default_is_written_in_the_code() {
    let c = with_default(BUTTON, "label", "Say \"hi\"").unwrap();
    assert!(c.contains(r#"label = "Say \"hi\"", size = "md""#), "{c}");
    assert!(with_default(BUTTON, "count", "4.50").unwrap().contains("count = 4.5,"));
    assert!(with_default(BUTTON, "count", "many").is_none());
    let c = with_default("function A({ on, words }) { return <Frame>{on && <Text>{words}</Text>}</Frame> }", "words", "Go").unwrap();
    assert!(c.contains("{ on, words = \"Go\" }"), "{c}")
}

#[test]
fn an_instance_is_drawn_from_its_own_values() {
    let mut d = doc();
    let c = made(&mut d, BUTTON);
    assert_eq!((words(&d, c), d.style(c, "padding").to_string()), (vec!["Get started".into()], "10px".into()));
    let (a, b) = (placed(&mut d, c), placed(&mut d, c));
    give(&mut d, a, "size", "lg");
    give(&mut d, a, "icon", "true");
    give(&mut d, a, "count", "3");
    give(&mut d, a, "label", "Buy");
    assert_eq!((words(&d, a), d.style(a, "padding"), d.style(text(&d, a, 0), "font-size")), (vec!["Buy".into(), "(3)".into()], "16px", "18px"));
    assert_eq!(d.layers(a).count(), 4, "the icon, two texts and the slot");
    assert_eq!((words(&d, b), d.style(b, "padding")), (vec!["Get started".into()], "10px"));
    d.undo();
    assert_eq!(words(&d, a)[0], "Get started");
    d.redo();
    give(&mut d, a, "icon", "false");
    assert_eq!(d.layers(a).count(), 3);
    assert!(reset(&mut d, a));
    assert_eq!((words(&d, a), d.style(a, "padding")), (vec!["Get started".into()], "10px"))
}

#[test]
fn what_was_changed_in_an_instance_stays_whatever_the_code_draws() {
    let mut d = doc();
    let c = made(&mut d, BUTTON);
    let a = placed(&mut d, c);
    give(&mut d, a, "count", "3");
    let count = text(&d, a, 1);
    step(&mut d, |d| {
        d.set_style(count, "color", "red");
        d.set_style(a, "border-radius", "2px")
    });
    let label = text(&d, a, 0);
    let run = d.children(label).next().unwrap();
    step(&mut d, |d| d.set_text(run, "Typed"));
    assert_eq!(value_of(&d, a, &defined(&d, c)[0]), "Typed", "words that are a property change it");
    give(&mut d, a, "icon", "true");
    let new = BUTTON.replace("size={12} color=\"#ffffff\"", "size={11} weight={700} color=\"#eeeeee\"").replace("rounded={8}", "rounded={20} shadow=\"0 1px 2px #000\"");
    set_code(&mut d, c, &new, &[]).unwrap();
    assert_eq!(text(&d, a, 1), count, "the same layer");
    assert_eq!((d.style(count, "color"), d.style(count, "font-size"), d.style(count, "font-weight")), ("red", "11px", "700"));
    assert_eq!((d.style(a, "border-radius"), d.style(c, "border-radius")), ("2px", "20px"));
    assert_eq!(words(&d, a), ["Typed", "(3)"]);
    give(&mut d, a, "label", "Set");
    assert_eq!(words(&d, a), ["Set", "(3)"]);
    let first = d.write_page(0);
    let mut again = Doc::new();
    let (body, _) = again.read_page(&first);
    again.read_in_page(Page { id: "p".into(), name: "".into(), file: "p".into(), body, head: "".into(), internal: false });
    again.start_history();
    kalka_jsx::watch(&mut again);
    let layers = |s: &str| s[s.find("<div").unwrap()..].to_string();
    assert_eq!(layers(&again.write_page(0)), layers(&first));
    let a = again.by_kalka_id(d.attr(a, name::KALKA_ID)).unwrap();
    give(&mut again, a, "size", "sm");
    assert_eq!((again.style(a, "padding"), words(&again, a)), ("6px", vec!["Set".to_string(), "(3)".into()]))
}

#[test]
fn code_holds_other_components_and_gives_them_values() {
    let mut d = doc();
    let b = made(&mut d, BUTTON);
    let card = made(&mut d, r#"export default function Card({ title = "Plan", big = false }) { return <Frame flex="col" gap={4}><Text>{title}</Text><Button label={`Choose ${title}`} size={big ? "lg" : "sm"} grow={1} />{big && <Button label="Later" />}</Frame> }"#);
    let i = placed(&mut d, card);
    assert_eq!(words(&d, i), ["Plan", "Choose Plan"]);
    give(&mut d, i, "title", "Team");
    give(&mut d, i, "big", "true");
    assert_eq!(words(&d, i), ["Team", "Choose Team", "Later"]);
    let n = nested_instances(&d, i)[0];
    assert_eq!((component_of(&d, n), d.style(n, "padding")), (Some(b), "16px"));
    // The one inside follows its own code, and keeps what it is given.
    set_code(&mut d, b, &BUTTON.replace("lg: 16", "lg: 30"), &[]).unwrap();
    assert_eq!((d.style(n, "padding"), words(&d, i).join(" ").as_str()), ("30px", "Team Choose Team Later"));
    // A value of its own wins over what the code gives it.
    give(&mut d, n, "label", "Mine");
    give(&mut d, i, "title", "Solo");
    assert_eq!(words(&d, i), ["Solo", "Mine", "Later"]);
    // Neither can end up in itself.
    assert!(set_code(&mut d, b, "function Button() { return <Frame><Card /></Frame> }", &[]).unwrap_err().why.contains("cannot be in it"));
    assert!(set_code(&mut d, b, "function Button() { return <Frame><Nothing /></Frame> }", &[]).unwrap_err().why.contains("no component"));
    // A new name does not lose it.
    step(&mut d, |d| d.set_attr(b, name::KALKA_NAME, "Action"));
    give(&mut d, i, "title", "Pro");
    assert_eq!(words(&d, i), ["Pro", "Mine", "Later"])
}

#[test]
fn an_instance_of_an_instance_has_the_values_of_both() {
    let mut d = doc();
    let b = made(&mut d, BUTTON);
    let body = d.pages()[0].body;
    let plain = step(&mut d, |d| {
        let p = d.create("div");
        d.set_attr(p, name::KALKA_ID, "plain");
        d.set_attr(p, name::KALKA_TYPE, "component");
        d.insert(p, body, NONE);
        p
    });
    let inner = insert_instance(&mut d, b, plain, NONE).unwrap();
    give(&mut d, inner, "label", "Inner");
    give(&mut d, inner, "count", "2");
    let out = placed(&mut d, plain);
    let copy = nested_instances(&d, out)[0];
    assert_eq!(words(&d, out), ["Inner", "(2)"]);
    give(&mut d, copy, "size", "lg");
    let t = text(&d, inner, 1);
    step(&mut d, |d| d.set_style(t, "color", "red"));
    assert_eq!((words(&d, copy), d.style(copy, "padding"), d.style(text(&d, copy, 1), "color")), (vec!["Inner".into(), "(2)".into()], "16px", "red"));
    give(&mut d, inner, "label", "Both");
    assert_eq!(words(&d, copy), ["Both", "(2)"]);
    assert!(detach(&mut d, copy));
    let html = d.outer_html(copy);
    assert!(words(&d, copy) == ["Both", "(2)"] && !html.contains("codeKey") && !html.contains("componentId"), "{html}")
}

#[test]
fn a_slot_of_code_is_filled_and_kept() {
    let mut d = doc();
    let c = made(&mut d, BUTTON);
    let i = placed(&mut d, c);
    let slot = slots_in(&d, i)[0].0;
    step(&mut d, |d| {
        let k = d.create("p");
        let t = d.create_text("Inside");
        d.insert(t, k, NONE);
        d.insert(k, slot, NONE)
    });
    assert!(is_filled(&d, slot) && is_closed(&d, i) && !is_closed(&d, slot) && is_closed(&d, c));
    give(&mut d, i, "icon", "true");
    give(&mut d, i, "size", "lg");
    assert_eq!(words(&d, i), ["Get started", "Inside"])
}

#[test]
fn wrong_code_changes_nothing() {
    let mut d = doc();
    let c = made(&mut d, BUTTON);
    let before = d.write_page(0);
    for bad in ["function A( {", "function A() { return <Text>a</Text> }", "function A() { return [<Frame/>, <Frame/>] }", "function A({ s = \"a\" }) { const t = { a: { x: 1 }, b: 2 }; return <Frame w={t[s].x.y.z} /> }", "function A() { while (true) {} }"] {
        assert!(set_code(&mut d, c, bad, &[]).is_err(), "{bad}");
    }
    assert_eq!(d.write_page(0), before);
    let i = placed(&mut d, c);
    give(&mut d, i, "label", "Kept");
    kalka_parts::code::put_code(&mut d, c, None, &[], &[], Default::default());
    assert!(!kalka_parts::code::is_coded(&d, c) && !is_closed(&d, c));
    assert_eq!(words(&d, c), ["Get started"])
}

#[test]
fn many_instances_are_quick_to_draw() {
    let mut d = doc();
    let c = made(&mut d, BUTTON);
    d.begin("Many");
    let f = d.by_kalka_id("f").unwrap();
    for n in 0..1000 {
        let i = insert_instance(&mut d, c, f, NONE).unwrap();
        set_property(&mut d, i, "code:count", &(n % 50).to_string());
    }
    d.commit();
    let t = std::time::Instant::now();
    set_code(&mut d, c, &BUTTON.replace("gap={8}", "gap={12}"), &[]).unwrap();
    let took = t.elapsed();
    assert!(d.layers(f).all(|i| d.style(i, "gap") == "12px"));
    println!("{took:?}");
    assert!(took.as_secs() < 5, "{took:?}")
}
