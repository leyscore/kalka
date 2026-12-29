// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Controls used in a prototype, on the copy that plays.
use kalka_doc::{Doc, Id, NONE, Page, name};
use kalka_parts::{build_control, combine, insert_instance, watch};
use kalka_proto::control::{Controls, With};
use serde_json::{Value, json};

fn page(html: &str) -> Doc {
    let mut d = Doc::new();
    let (body, _) = d.read_page(&format!("<body>{html}</body>"));
    d.read_in_page(Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
    d.start_history();
    watch(&mut d);
    d
}
fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
/// A layer of the page: its id, what it is called, what is in it.
fn layer(id: &str, name: &str, inner: &str) -> String {
    format!(r#"<div data-kalka-id="{id}" data-kalka-name="{name}">{inner}</div>"#)
}
fn component(id: &str, name: &str, inner: &str) -> String {
    layer(id, name, inner).replacen("<div", r#"<div data-kalka-type="component""#, 1)
}
/// A set with a variant for each name.
fn set(id: &str, name: &str, variants: &[&str], inner: &dyn Fn(usize) -> String) -> String {
    layer(id, name, &variants.iter().enumerate().map(|(n, v)| component(&format!("{id}{n}"), v, &inner(n))).collect::<String>())
}
fn built(d: &mut Doc, id: &str, spec: Value, parts: &[(&str, &str)]) {
    let s = at(d, id);
    if d.attr(s, name::KALKA_TYPE) != "component" {
        combine(d, s);
    }
    let parts: Vec<_> = parts.iter().map(|(r, l)| (*r, at(d, l))).collect();
    build_control(d, s, &spec, &parts).unwrap()
}
fn placed(d: &mut Doc, component: &str, home: Id) -> Id {
    insert_instance(d, at(d, component), home, NONE).expect("an instance")
}

/// A prototype on one screen, played by hand.
struct Play {
    d: Doc,
    all: Controls,
    screen: Id,
}
impl Play {
    fn of(d: &Doc) -> Play {
        let mut copy = d.apart();
        watch(&mut copy);
        let screen = at(d, "f");
        let mut p = Play { d: copy, all: Controls::default(), screen };
        p.tend();
        p
    }
    fn tend(&mut self) {
        self.all.tend(&mut self.d, &[self.screen])
    }
    fn under(&self, id: Id) -> Vec<Id> {
        self.d.up(id).take_while(|i| *i != self.d.pages()[0].body).collect()
    }
    fn click(&mut self, id: Id) {
        let under = self.under(id);
        let found = self.all.at(&self.d, &under);
        self.all.aim(found);
        if let Some((i, what)) = found {
            self.all.tap(i, what)
        }
        self.tend()
    }
    fn key(&mut self, key: u32) -> bool {
        self.key_with(key, With::default())
    }
    fn key_with(&mut self, key: u32, with: With) -> bool {
        let took = self.all.key(&self.d, key, with, &[self.screen]);
        self.tend();
        took
    }
    fn write(&mut self, s: &str) {
        assert!(self.all.write(s));
        self.tend()
    }
    /// The nth layer of the screen: it is another one after a change of variant.
    fn nth(&self, n: usize) -> Id {
        self.d.layers(self.screen).nth(n).unwrap()
    }
    /// The first layer of that name in the nth.
    fn inner(&self, n: usize, name: &str) -> Id {
        self.d.walk(self.nth(n)).find(|i| self.d.layer_name(*i) == name).unwrap_or_else(|| panic!("no {name}"))
    }
    /// The variant shown by the nth.
    fn is(&self, n: usize) -> String {
        let main = kalka_parts::component_of(&self.d, self.nth(n)).unwrap();
        kalka_parts::variant_values(&self.d, main).into_iter().map(|v| v.1).collect::<Vec<_>>().join(" ")
    }
}

const SCREEN: &str = r#"<div data-kalka-id="f" style="width: 400px; height: 300px"></div>"#;

fn switches(n: usize) -> Doc {
    let mut d = page(&(set("s", "Switch", &["State=Off, Look=Rest", "State=On, Look=Rest", "State=Off, Look=Hover"], &|_| String::new()) + SCREEN));
    built(&mut d, "s", json!({ "kind": "switch", "values": { "value": "State" }, "states": "Look" }), &[]);
    let f = at(&d, "f");
    for _ in 0..n {
        placed(&mut d, "s0", f);
    }
    d
}

#[test]
fn a_switch_flips_on_a_copy_and_the_design_stays() {
    let d = switches(2);
    let before = d.cursor();
    let mut p = Play::of(&d);
    assert_eq!(p.is(0), "Rest Off");
    p.click(p.nth(0));
    assert_eq!((p.is(0), p.is(1)), ("Rest On".into(), "Rest Off".into()));
    // Under the pointer it has a look only while it is off: on, it keeps what it is.
    let under = p.under(p.nth(0));
    p.all.point(&under, false);
    p.tend();
    assert_eq!(p.is(0), "Rest On");
    p.click(p.nth(0));
    assert_eq!(p.is(0), "Hover Off");
    p.all.point(&[], false);
    p.tend();
    assert_eq!(p.is(0), "Rest Off");
    // Tab goes from one to the next and around, the space bar flips.
    assert!(p.key(9) && p.key(32));
    assert_eq!((p.is(0), p.is(1)), ("Rest Off".into(), "Rest On".into()));
    assert!(p.key(9) && p.key(13) && !p.key(27));
    assert_eq!(p.is(0), "Rest On");
    assert_eq!(d.cursor(), before)
}

#[test]
fn what_a_hover_took_back_is_drawn_again() {
    let mut p = Play::of(&switches(1));
    let steps = p.d.steps();
    p.click(p.nth(0));
    while p.d.steps() > steps {
        p.d.undo();
    }
    assert_eq!(p.is(0), "Rest Off");
    p.all.redraw();
    p.tend();
    assert_eq!(p.is(0), "Rest On")
}

#[test]
fn of_a_group_of_radios_one_is_on() {
    let mut d = page(&(set("r", "Radio", &["State=Off", "State=On"], &|_| String::new()) + &component("g", "Group", &layer("i", "Items", "")) + SCREEN));
    built(&mut d, "r", json!({ "kind": "radio", "values": { "value": "State" } }), &[]);
    let items = at(&d, "i");
    for c in ["r0", "r1", "r0"] {
        placed(&mut d, c, items);
    }
    built(&mut d, "g", json!({ "kind": "radioGroup" }), &[("items", "i")]);
    let f = at(&d, "f");
    placed(&mut d, "g", f);
    let mut p = Play::of(&d);
    let radios = |p: &Play| {
        let items = p.inner(0, "Items");
        p.d.layers(items).map(|i| kalka_parts::component_of(&p.d, i) == p.d.by_kalka_id("r1")).collect::<Vec<_>>()
    };
    let nth = |p: &Play, n| p.d.layers(p.inner(0, "Items")).nth(n).unwrap();
    assert_eq!(radios(&p), [false, true, false]);
    p.click(nth(&p, 0));
    p.click(nth(&p, 0));
    assert_eq!(radios(&p), [true, false, false]);
    // The arrows go around, and Tab leaves the group.
    assert!(p.key(38));
    assert_eq!(radios(&p), [false, false, true]);
    assert!(p.key(40) && p.key(40));
    assert_eq!(radios(&p), [false, true, false]);
}

#[test]
fn an_accordion_opens_one_at_a_time() {
    let item = layer("t", "Trigger", "") + &layer("c", "Content", "");
    let mut d = page(&(component("o", "Item", &item) + &component("a", "Accordion", &layer("i", "Items", "")) + SCREEN));
    built(&mut d, "o", json!({ "kind": "collapsible" }), &[("trigger", "t"), ("content", "c")]);
    let items = at(&d, "i");
    for _ in 0..2 {
        placed(&mut d, "o", items);
    }
    built(&mut d, "a", json!({ "kind": "accordion" }), &[("items", "i")]);
    let f = at(&d, "f");
    placed(&mut d, "a", f);
    let mut p = Play::of(&d);
    let part = |p: &Play, n: usize, k: usize| p.d.layers(p.d.layers(p.inner(0, "Items")).nth(n).unwrap()).nth(k).unwrap();
    let open = |p: &Play| [0, 1].map(|n| !p.d.has_attr(part(p, n, 1), name::HIDDEN));
    assert_eq!(open(&p), [false, false]);
    p.click(part(&p, 0, 0));
    assert_eq!(open(&p), [true, false]);
    // What is inside does not close it.
    p.click(part(&p, 0, 1));
    p.click(part(&p, 1, 0));
    assert_eq!(open(&p), [false, true]);
    p.click(part(&p, 1, 0));
    assert_eq!(open(&p), [false, false])
}

#[test]
fn tabs_show_their_panel() {
    let three = |p: &str| (0..3).map(|n| layer(&format!("{p}{n}"), &format!("{p}{n}"), "")).collect::<String>();
    let mut d = page(&(component("t", "Tabs", &(layer("l", "List", &three("tab")) + &layer("p", "Panels", &three("panel")))) + SCREEN));
    built(&mut d, "t", json!({ "kind": "tabs" }), &[("list", "l"), ("panels", "p")]);
    let f = at(&d, "f");
    placed(&mut d, "t", f);
    let mut p = Play::of(&d);
    let shown = |p: &Play| (0..3).filter(|n| !p.d.has_attr(p.inner(0, &format!("panel{n}")), name::HIDDEN)).collect::<Vec<_>>();
    assert_eq!(shown(&p), [0]);
    p.click(p.inner(0, "tab2"));
    assert_eq!(shown(&p), [2]);
    assert!(p.key(39) && shown(&p) == [0] && p.key(37) && shown(&p) == [2])
}

#[test]
fn a_slider_goes_by_steps_with_its_thumb_inside() {
    let mut d = page(&(component("s", "Slider", &layer("t", "Track", &(layer("r", "Range", "") + &layer("u", "Thumb", "")))) + SCREEN));
    built(&mut d, "s", json!({ "kind": "slider", "numbers": { "value": { "min": 0, "max": 1, "step": 0.1, "default": 0.3 } } }), &[("track", "t"), ("range", "r"), ("thumb", "u")]);
    let f = at(&d, "f");
    placed(&mut d, "s", f);
    let mut p = Play::of(&d);
    let drawn = |p: &Play| (p.d.style(p.inner(0, "Range"), "width").to_string(), p.d.style(p.inner(0, "Thumb"), "left").to_string(), p.d.style(p.inner(0, "Thumb"), "transform").to_string());
    let says = |a: &str| (a.to_string(), a.to_string(), format!("translateX(-{a})"));
    assert_eq!(drawn(&p), says("30%"));
    let under = p.under(p.inner(0, "Thumb"));
    let s = p.all.slider(&under).unwrap();
    assert_eq!(p.all.track(&p.d, s), p.inner(0, "Track"));
    p.all.aim(p.all.at(&p.d, &under));
    p.all.slide(s, 0.68);
    p.tend();
    assert_eq!(drawn(&p), says("70%"));
    assert!(p.key(39) && drawn(&p) == says("80%") && p.key(40) && drawn(&p) == says("70%"));
    p.all.slide(s, 7.0);
    p.tend();
    assert_eq!(drawn(&p), says("100%"))
}

fn field(kind: &str, more: Value) -> Play {
    let words = r#"<p data-kalka-id="w" data-kalka-name="Words">Your name</p>"#;
    let buttons = layer("m", "More", "") + &layer("l", "Less", "");
    let mut d = page(&(set("s", "Field", &["Filled=No", "Filled=Yes"], &|n| words.replace("\"w\"", &format!("\"w{n}\"")) + &buttons.replace("\"m\"", &format!("\"m{n}\"")).replace("\"l\"", &format!("\"l{n}\""))) + SCREEN));
    let number = kind == "numberField";
    let mut spec = json!({ "kind": kind });
    if number { spec["numbers"] = more } else { spec["values"] = more }
    let role = if number { "text" } else { "value" };
    let parts: Vec<(&str, &str)> = if number { vec![(role, "w0"), (role, "w1"), ("increment", "m0"), ("increment", "m1"), ("decrement", "l0"), ("decrement", "l1")] } else { vec![(role, "w0"), (role, "w1")] };
    built(&mut d, "s", spec, &parts);
    let f = at(&d, "f");
    placed(&mut d, "s0", f);
    Play::of(&d)
}
fn said(p: &Play) -> String {
    p.d.text_of(p.inner(0, "Words"))
}

#[test]
fn words_are_typed_in_a_field_over_its_hint() {
    let mut p = field("textField", json!({ "filled": "Filled" }));
    assert_eq!((said(&p).as_str(), p.is(0).as_str()), ("Your name", "No"));
    assert!(!p.all.write("nobody listens"));
    p.click(p.nth(0));
    p.write("Ada  L\u{e9}a");
    assert_eq!((said(&p).as_str(), p.is(0).as_str()), ("Ada  L\u{e9}a", "Yes"));
    let words = With { words: true, ..With::default() };
    let shift = With { shift: true, ..With::default() };
    p.key_with(37, words);
    p.key(8);
    p.write("-");
    assert_eq!(said(&p), "Ada -L\u{e9}a");
    // Selected with Shift, copied, cut.
    p.key_with(36, shift);
    assert_eq!(p.all.copy(false).as_deref(), Some("Ada -"));
    assert_eq!(p.all.copy(true).as_deref(), Some("Ada -"));
    p.tend();
    assert_eq!(said(&p), "L\u{e9}a");
    p.all.put_caret(2, false);
    p.write("\n1");
    assert_eq!(said(&p), "L\u{e9} 1a", "one line");
    let (_, f) = p.all.typing(&p.d, &[p.screen]).unwrap();
    assert_eq!((f.caret, f.mark), (5, 5));
    // Emptied, it says its hint again.
    p.key_with(65, With { command: true, ..With::default() });
    p.key(46);
    assert_eq!((said(&p).as_str(), p.is(0).as_str()), ("Your name", "No"));
    assert!(!p.key(27) && p.key(65) && !p.key_with(82, With { command: true, ..With::default() }));
    p.click(p.screen);
    assert!(p.all.typing(&p.d, &[p.screen]).is_none())
}

#[test]
fn the_caret_goes_up_and_down_the_lines() {
    let mut p = field("textarea", json!({ "filled": "Filled" }));
    p.click(p.nth(0));
    p.write("one\r\ntwo");
    p.key(13);
    p.write("three");
    assert_eq!(said(&p), "one\ntwo\nthree");
    let caret = |p: &Play| p.all.typing(&p.d, &[p.screen]).unwrap().1.caret;
    p.key(38);
    assert_eq!(caret(&p), 7);
    p.key(36);
    p.key(38);
    assert_eq!(caret(&p), 0);
    p.key(38);
    p.key(40);
    p.key(35);
    p.key(40);
    assert_eq!(caret(&p), 11);
    p.key(40);
    assert_eq!(caret(&p), 13)
}

#[test]
fn a_number_stays_between_its_ends() {
    let mut p = field("numberField", json!({ "value": { "min": 0, "max": 10, "step": 2, "default": 4 } }));
    assert_eq!(said(&p), "4");
    p.click(p.inner(0, "More"));
    p.click(p.inner(0, "More"));
    p.click(p.inner(0, "Less"));
    assert_eq!(said(&p), "6");
    let all = With { command: true, ..With::default() };
    p.key_with(65, all);
    p.write("99");
    assert_eq!(said(&p), "99");
    p.key(13);
    assert_eq!(said(&p), "10");
    p.key_with(65, all);
    p.write("x");
    // Left for something else.
    p.click(p.screen);
    assert_eq!(said(&p), "10");
    p.click(p.nth(0));
    p.key_with(65, all);
    p.write("3,2");
    p.key(40);
    assert_eq!(said(&p), "2")
}

#[test]
fn what_is_disabled_does_nothing() {
    let mut d = page(&(set("s", "Toggle", &["State=Off, Look=Default", "State=On, Look=Default", "State=Off, Look=Disabled"], &|_| String::new()) + SCREEN));
    built(&mut d, "s", json!({ "kind": "toggle", "values": { "value": "State" }, "states": "Look" }), &[]);
    let f = at(&d, "f");
    placed(&mut d, "s2", f);
    let mut p = Play::of(&d);
    p.click(p.nth(0));
    assert_eq!(p.is(0), "Disabled Off");
    assert!(!p.key(9))
}

#[test]
fn a_field_of_a_written_page_takes_words() {
    let d = page(r#"<div data-kalka-id="f"><input data-kalka-id="n" type="text" placeholder="Your name"><textarea data-kalka-id="m">Hi</textarea><input data-kalka-id="o" disabled><input type="checkbox"></div>"#);
    let mut p = Play::of(&d);
    let (n, m, o) = (at(&p.d, "n"), at(&p.d, "m"), at(&p.d, "o"));
    let value = |p: &Play| p.d.attr(n, kalka_doc::Name::of("value")).to_string();
    p.all.follow_page(Some(n));
    assert!(p.all.write("Ada\nL") && p.all.key(&p.d, 8, With::default(), &[p.screen]));
    p.tend();
    assert_eq!(value(&p), "Ada ");
    // Tab is for the page, that has more than fields.
    assert!(!p.all.key(&p.d, 9, With::default(), &[p.screen]));
    p.all.follow_page(Some(m));
    p.all.write("Hello");
    p.tend();
    assert_eq!(p.d.text_of(m), "Hello");
    p.all.follow_page(Some(o));
    assert!(!p.all.write("no") && !p.all.is_in_page())
}
