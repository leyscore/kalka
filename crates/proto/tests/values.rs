// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Variables, conditions and changes of variant while a prototype plays.
use kalka_doc::{Doc, Id, NONE, Page, name};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_parts::{combine, component_of, insert_instance, watch};
use kalka_proto::formula::{Bad, read, show};
use kalka_proto::expr::{Worth, holds, worth};
use kalka_proto::model::{Block, write};
use kalka_proto::{Action, Do, On, Player, Reaction, Step};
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
    d.by_kalka_id(id).unwrap()
}
/// A screen `f` with a button `b`, one `g` in dark mode, and variables: count, name, open, accent.
fn doc() -> (Doc, [String; 4]) {
    let mut d = page(r#"<div data-kalka-id="f"><div data-kalka-id="b"></div></div><div data-kalka-id="g"></div>"#);
    let mut v = Variables::of(&d);
    let c = v.add_collection(&mut d, "Theme");
    let dark = v.add_mode(&mut d, c, "Dark", 0);
    let ids = [("count", VariableKind::Number, "2px"), ("name", VariableKind::Text, "\"Ada\""), ("open", VariableKind::Flag, "false"), ("accent", VariableKind::Color, "#ff0000")].map(|(n, k, w)| v.add(&mut d, c, n, k, w));
    v.set(&ids[0], dark, "7px");
    v.save(&mut d, "Test");
    let (switch, word) = (v.collections[c].switch(), v.collections[c].words()[dark].clone());
    d.begin("Test");
    let g = at(&d, "g");
    d.set_attr(g, kalka_doc::Name::of(&switch), &word);
    d.commit();
    (d, ids)
}
fn var(id: &str) -> Value {
    json!({ "type": "VARIABLE", "variableId": id })
}
fn val(v: impl Into<Value>) -> Value {
    json!({ "type": "VALUE", "value": v.into() })
}
fn op(sign: &str, of: &[Value]) -> Value {
    json!({ "type": "EXPRESSION", "operator": sign, "operands": of })
}

#[test]
fn an_expression_is_worked_out_in_the_modes_of_its_layer() {
    let (d, [count, name, open, accent]) = doc();
    let v = Variables::of(&d);
    let (f, g) = (at(&d, "b"), at(&d, "g"));
    let of = |e: &Value, on| worth(&d, &v, e, on);
    let n = |x| Some(Worth::Number(x));
    assert_eq!((of(&var(&count), f), of(&var(&count), g)), (n(2.0), n(7.0)));
    let dark = json!({ "type": "VARIABLE", "variableId": count, "modeId": v.collections[0].modes[1].id });
    assert_eq!(of(&dark, f), n(7.0));
    assert_eq!(of(&op("ADDITION", &[val("Hi "), var(&name)]), f), Some(Worth::Text("Hi Ada".into())));
    assert_eq!(of(&op("ADDITION", &[var(&count), op("NEGATE", &[val("0.5")])]), f), n(1.5));
    assert_eq!(of(&op("DIVIDE", &[val(1), val(0)]), f), None);
    for (e, yes) in [
        (op("AND", &[op("GREATER_THAN_OR_EQUAL", &[var(&count), val(2)]), op("NOT", &[var(&open)])]), true),
        (op("EQUALS", &[var(&accent), val(json!({ "r": 1, "g": 0, "b": 0, "a": 1 }))]), true),
        (op("EQUALS", &[op("ADDITION", &[val(0.1), val(0.2)]), val(0.3)]), true),
        (op("OR", &[var(&open), val("")]), false),
        (op("NOT_EQUAL", &[var(&name), val("Ada")]), false),
        // What cannot be read holds for nobody.
        (op("LESS_THAN", &[var("gone"), val(3)]), false),
        (op("SOMETHING", &[val(1), val(1)]), false),
        (op("NOT", &[]), false),
        (json!([1]), false),
    ] {
        assert_eq!(holds(&d, &e, f), yes, "{e}")
    }
}

fn click(p: &mut Player, d: &mut Doc, on: Id) -> usize {
    if let Some((from, r)) = p.found(d, On::Click, on) {
        p.run(from, &r)
    }
    let mut n = 0;
    while let Some(s) = p.next(d) {
        s.play(d, 0);
        n += 1
    }
    n
}

#[test]
fn a_click_counts_and_a_condition_ends_it() {
    let (mut d, [count, name, ..]) = doc();
    let set = |to: Value, id: &str| {
        let mut a = Action::new(Do::SetVariable);
        (a.to, a.value) = (id.into(), Some(to));
        a
    };
    let more = set(op("ADDITION", &[var(&count), val(1)]), &count);
    let blocks = vec![Block { condition: Some(op("LESS_THAN", &[var(&count), val(4)])), actions: vec![more] }, Block { condition: None, actions: vec![set(val("Done \"now\""), &name), set(val("many"), &count)] }];
    let b = at(&d, "b");
    write(&mut d, b, &[Reaction::new(On::Click, vec![Action::when(blocks)])]);
    let mut d = d.apart();
    let mut p = Player::new(0, at(&d, "f"));
    let now = |d: &Doc, id: &str, on: &str| Variables::of(d).shown_on(d, at(d, on))[&*Variables::of(d).get(id).unwrap().prop].to_string();
    assert_eq!((click(&mut p, &mut d, b), now(&d, &count, "f"), now(&d, &count, "g")), (1, "3px".into(), "3px".into()));
    click(&mut p, &mut d, b);
    click(&mut p, &mut d, b);
    // Words are no number: the count stays.
    assert_eq!((now(&d, &count, "f"), now(&d, &name, "f")), ("4px".into(), "\"Done \\\"now\\\"\"".into()))
}

#[test]
fn a_click_turns_every_screen_dark() {
    let (mut d, [count, ..]) = doc();
    let c = &Variables::of(&d).collections[0];
    let mut a = Action::new(Do::SetMode);
    (a.to, a.mode) = (c.id.clone(), c.modes[1].id.clone());
    let b = at(&d, "b");
    write(&mut d, b, &[Reaction::new(On::Click, vec![a])]);
    let mut p = Player::new(0, at(&d, "f"));
    assert!(kalka_proto::player::needs_copy(&d, 0) && click(&mut p, &mut d, b) == 1);
    assert_eq!(worth(&d, &Variables::of(&d), &var(&count), b), Some(Worth::Number(7.0)))
}

#[test]
fn a_hover_shows_another_variant_as_long_as_it_lasts() {
    let two = ["State=Off", "State=On"].iter().enumerate().map(|(n, v)| format!(r#"<div data-kalka-id="v{n}" data-kalka-name="{v}" data-kalka-type="component"><p data-kalka-id="t{n}">{n}</p></div>"#)).collect::<String>();
    let mut d = page(&format!(r#"<div data-kalka-id="s" data-kalka-name="Set">{two}</div><div data-kalka-id="f"></div>"#));
    let s = at(&d, "s");
    combine(&mut d, s);
    let v0 = at(&d, "v0");
    write(&mut d, v0, &[Reaction::new(On::Hover, vec![Action::to(Do::ChangeTo, "v1")])]);
    let f = at(&d, "f");
    let i = insert_instance(&mut d, v0, f, NONE).unwrap();
    assert!(!d.has_attr(i, name::HIDDEN) && kalka_proto::player::needs_copy(&d, 0));
    let mut p = Player::new(0, f);
    let play = |p: &mut Player, d: &mut Doc, on: Option<Id>| {
        p.hold(d, On::Hover, on);
        let mut out = vec![];
        while let Some(s) = p.next(d) {
            s.play(d, 0);
            out.push(matches!(s, Step::Restored { .. }))
        }
        out
    };
    let inner = |d: &Doc| d.layers(i).next();
    let on = inner(&d);
    assert_eq!(play(&mut p, &mut d, on), [false]);
    assert_eq!(component_of(&d, i), Some(at(&d, "v1")));
    // The pointer is on the new variant, which does nothing under it.
    let on = inner(&d);
    assert!(play(&mut p, &mut d, on).is_empty());
    assert_eq!(play(&mut p, &mut d, None), [true]);
    assert_eq!(component_of(&d, i), Some(v0))
}

#[test]
fn an_expression_is_typed_and_shown() {
    let (mut d, [count, name, open, accent]) = doc();
    let mut v = Variables::of(&d);
    let c = v.add_collection(&mut d, "Shop");
    let other = v.add(&mut d, c, "count", VariableKind::Number, "1");
    let long = v.add(&mut d, c, "Is it new", VariableKind::Flag, "true");
    let b = at(&d, "b");
    let there = |typed: &str| read(&v, typed).map(|e| (show(&v, &e).unwrap(), e));
    let same = |typed: &str| assert_eq!(there(typed).unwrap().0, typed);
    ["count + 1", "(count + 1) * 3 > 2 and not open", "count - (2 - 1)", "-count / 2.5", "not (open or {Is it new}) and count == 3", "name + \" \\\"x\\\" \\\\\"", "accent == #ff000080", "Shop/count + count[Dark]", "count - -1"].iter().for_each(|t| same(t));
    let shown = [("(count+1)*3>2&&!open", "(count + 1) * 3 > 2 and not open"), ("count/2", "count / 2"), ("NOT open || TRUE", "not open or true"), ("count = 2.50", "count == 2.5")];
    for (typed, to) in shown {
        assert_eq!(there(typed).map(|t| t.0).as_deref(), Ok(to), "{typed}")
    }
    assert_eq!(read(&v, "count + 1"), Ok(op("ADDITION", &[var(&count), val(1)])));
    assert_eq!(read(&v, "Shop/count"), Ok(var(&other)));
    assert_eq!(read(&v, "{Is it new}"), Ok(var(&long)));
    assert_eq!(worth(&d, &v, &read(&v, "count[Dark] * 2 + 1").unwrap(), b), Some(Worth::Number(15.0)));
    assert!(read(&v, "name").is_ok_and(|e| e == var(&name)) && read(&v, "open").is_ok_and(|e| e == var(&open)) && read(&v, "accent").is_ok_and(|e| e == var(&accent)));
    for bad in ["", "count +", "+ 1", "(count", "count)", "1 < 2 < 3", "count count", "\"a", "#12", "3rd", "count == not open", "&", "{count"] {
        assert_eq!(read(&v, bad), Err(Bad::Form), "{bad}")
    }
    assert_eq!(read(&v, "total > 1"), Err(Bad::Unknown("total".into())));
    assert_eq!(read(&v, "count[Night]"), Err(Bad::Unknown("count[Night]".into())));
    assert!(read(&v, &"(".repeat(100_000)).is_err() && read(&v, &"-".repeat(100_000)).is_err() && read(&v, &"not ".repeat(100_000)).is_err());
    // What other apps write and nobody can type is left alone.
    assert_eq!(show(&v, &op("MODULO", &[var(&count), val(1)])), None);
    assert_eq!(show(&v, &var("gone")), None);
    assert_eq!(show(&v, &op("AND", &[var(&open), val(true), op("IS_TRUTHY", &[var(&count)])])).unwrap(), "open and true and count")
}
