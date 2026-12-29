// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Two states of a document: what differs, and taking it over.
use kalka_doc::{Doc, Id, Kind, NONE, Page, name};
use kalka_files::{VARIABLE_IDS, VARIABLES};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_parts::{insert_instance, make_component, overrides, watch};
use kalka_versions::*;

const HOME: &str = concat!(
    r#"<div data-kalka-id="b" data-kalka-name="Hero" style="width: 100px; height: 80px"><h1 data-kalka-id="t" style="color: red; font-size: 12px">Hello</h1>"#,
    r#"<p data-kalka-id="p">One <b>two</b> three</p><img src="a.png"><em class="x">loose</em></div>"#,
    r#"<div data-kalka-id="c" data-kalka-type="component" data-kalka-name="Button" style="background: blue; padding: 4px"><span data-kalka-id="l" data-kalka-name="Label">Go</span></div>"#,
    r#"<div data-kalka-id="f"></div>"#
);

fn doc(html: &str) -> Doc {
    let mut d = Doc::new();
    d.read_sheet("design-system/tokens.css", "");
    d.read_sheet("styles.css", ".a { color: red }\n.b { gap: 2px; color: blue }\n");
    let (body, read) = d.read_page(&format!("<html><body>{html}</body></html>"));
    d.read_in_page(Page { id: "page".into(), name: "Home".into(), file: "pages/home.html".into(), body, head: read.head, internal: false });
    d.start_history();
    watch(&mut d);
    d
}
/// The same document, read again from what a save writes.
fn again(d: &Doc) -> Doc {
    let mut n = Doc::new();
    for s in d.sheets() {
        n.read_sheet(&s.file, &s.css)
    }
    for f in [VARIABLES, VARIABLE_IDS] {
        n.read_text_file(f, &d.text_file(f))
    }
    for (i, p) in d.pages().iter().enumerate() {
        let (body, read) = n.read_page(&d.write_page(i));
        n.read_in_page(Page { body, head: read.head, ..p.clone() });
        for (a, b) in d.layers(p.body).zip(n.layers(body).collect::<Vec<_>>()) {
            let (x, y) = d.place(a);
            n.read_place(b, x, y)
        }
    }
    n.start_history();
    watch(&mut n);
    n
}
fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
fn step<T>(d: &mut Doc, f: impl FnOnce(&mut Doc) -> T) -> T {
    d.begin("Test");
    let out = f(d);
    d.commit();
    out
}
fn told(c: &Comparison) -> String {
    let one = |d: &Difference| {
        let parts: Vec<&str> = d.parts.iter().map(|p| p.family.label()).filter(|l| !l.is_empty()).collect();
        let inside = if d.inside > 0 { format!("+{}", d.inside) } else { String::new() };
        format!("{:?} {}{inside}{}[{}]", d.shift, d.name, if d.of.is_empty() { String::new() } else { format!(" in {}", d.of) }, parts.join(", "))
    };
    c.sections.iter().map(|s| format!("{}: {}", s.name, s.page.iter().map(|p| format!("(page) {}", one(p))).chain(s.list.iter().map(one)).collect::<Vec<_>>().join("; "))).collect::<Vec<_>>().join("\n")
}
/// Brings the differences whose name is one of these.
fn pick(d: &mut Doc, to: &Doc, names: &[&str]) -> usize {
    let c = compare(d, to);
    let some: Vec<usize> = c.sections.iter().flat_map(|s| s.page.iter().chain(&s.list)).filter(|x| names.contains(&x.name.as_str())).flat_map(|x| x.facts().collect::<Vec<_>>()).collect();
    assert!(!some.is_empty(), "nothing called {names:?} in\n{}", told(&c));
    bring(d, to, &c, Some(&some), "Bring").expect("not changed since")
}

#[test]
fn the_same_document_read_twice_is_the_same() {
    let mut d = doc(HOME);
    let (c, f) = (at(&d, "c"), at(&d, "f"));
    insert_instance(&mut d, c, f, NONE).unwrap();
    let c = compare(&d, &again(&d));
    assert!(c.is_same(), "{:?}", c.facts);
}

#[test]
fn differences_are_told_as_a_person_would() {
    let a = doc(HOME);
    let mut b = again(&a);
    step(&mut b, |d| {
        let (t, hero, l) = (at(d, "t"), at(d, "b"), at(d, "l"));
        d.set_styles(t, &[("color", "green"), ("font-size", "14px")]);
        d.set_attr(hero, name::KALKA_NAME, "Top");
        d.set_place(hero, 5.0, 6.0);
        let words = d.children(l).next().unwrap();
        d.set_text(words, "Send");
        let p = at(d, "p");
        d.remove(p);
        let new = d.create("div");
        d.set_attr(new, name::KALKA_NAME, "New");
        let k = d.create("div");
        d.insert(k, new, NONE);
        d.insert(new, hero, NONE);
        d.set_sheet("styles.css", ".a { color: red }\n.b { gap: 4px; color: blue }\n.c { x: y }\n");
    });
    b.add_page("Second");
    let mut v = Variables::of(&b);
    let k = v.add_collection(&mut b, "Theme");
    v.add(&mut b, k, "Sky/500", VariableKind::Color, "#00f");
    v.save(&mut b, "Variables");
    assert_eq!(
        told(&compare(&a, &b)),
        concat!(
            "Home: Changed Top[Name, Position]; Changed Hello in Top[Fill, Text]; Added New+1 in Top[]; Removed One two three in Hero[]\n",
            "Second: (page) Added Second[]\n",
            "Components: Changed Label in Button[Text]\n",
            "Styles: Changed .b[Auto layout]; Added .c[]\n",
            "Variables: Added Theme+1[]"
        )
    );
}

#[test]
fn an_instance_that_only_follows_says_nothing() {
    let mut a = doc(HOME);
    let (c, f) = (at(&a, "c"), at(&a, "f"));
    let i = insert_instance(&mut a, c, f, NONE).unwrap();
    let id = a.attr(i, name::KALKA_ID).to_string();
    let mut b = again(&a);
    step(&mut b, |d| {
        let (c, l) = (at(d, "c"), at(d, "l"));
        d.set_style(c, "background", "red");
        let words = d.children(l).next().unwrap();
        d.set_text(words, "Send");
        let new = d.create("i");
        d.set_attr(new, name::KALKA_NAME, "Icon");
        d.insert(new, c, NONE);
    });
    assert_eq!(told(&compare(&a, &b)), "Components: Changed Button[Fill]; Changed Label in Button[Text]; Added Icon in Button[]");
    // Its own change is told.
    let i = at(&b, &id);
    step(&mut b, |d| d.set_style(i, "background", "black"));
    assert!(told(&compare(&a, &b)).contains("Home: Changed Button in div[Component, Fill]"), "{}", told(&compare(&a, &b)));
    // Taking only the component's change gives it to its instances.
    let mut d = again(&a);
    assert_eq!(pick(&mut d, &b, &["Label"]), 0);
    let (c, i) = (at(&d, "c"), at(&d, &id));
    assert_eq!((d.text_of(c), d.text_of(i), d.style(i, "background")), ("Send".into(), "Send".into(), "blue"));
    assert!(overrides(&d, i).is_empty());
    d.undo();
    assert!(compare(&d, &a).is_same());
}

#[test]
fn some_of_it_can_be_taken() {
    let a = doc(HOME);
    let mut b = again(&a);
    step(&mut b, |d| {
        let (t, hero, p, f) = (at(d, "t"), at(d, "b"), at(d, "p"), at(d, "f"));
        d.set_styles(t, &[("color", "green"), ("font-size", "14px")]);
        d.set_attr(hero, name::KALKA_NAME, "Top");
        d.move_to(p, f, NONE);
        let new = d.create("div");
        d.set_attr(new, name::KALKA_NAME, "New");
        d.insert(new, hero, t);
        d.set_sheet("styles.css", ".z { x: y }\n.a { color: green }\n");
    });
    let mut d = again(&a);
    // One family of a layer.
    let c = compare(&d, &b);
    let text: Vec<usize> = c.sections[0].list.iter().find(|x| x.name == "Hello").unwrap().parts.iter().filter(|p| p.family == Family::Fill).flat_map(|p| p.facts.clone()).collect();
    assert_eq!(bring(&mut d, &b, &c, Some(&text), "Bring"), Some(0));
    assert_eq!(d.attr(at(&d, "t"), name::STYLE), "color: green; font-size: 12px");
    // What was compared before that is out of date.
    assert_eq!(bring(&mut d, &b, &c, Some(&text), "Bring"), None);
    pick(&mut d, &b, &["New", ".z", ".b"]);
    let hero = at(&d, "b");
    assert_eq!(d.layers(hero).take(3).map(|i| d.layer_name(i)).collect::<Vec<_>>(), ["New", "Hello", "One two three"]);
    assert_eq!((d.layer_name(hero), &*d.sheets()[1].css), ("Hero".into(), ".z { x: y }\n.a { color: red }\n"));
    pick(&mut d, &b, &["One two three"]);
    assert_eq!(d.parent(at(&d, "p")), Some(at(&d, "f")));
}

#[test]
fn an_instance_comes_with_what_it_shows() {
    let mut a = doc(HOME);
    let (c, f) = (at(&a, "c"), at(&a, "f"));
    let i = insert_instance(&mut a, c, f, NONE).unwrap();
    let id = a.attr(i, name::KALKA_ID).to_string();
    let mut b = again(&a);
    let hero = at(&b, "b");
    make_component(&mut b, hero);
    let i = at(&b, &id);
    kalka_parts::swap(&mut b, i, hero);
    let t = b.walk(i).find(|k| b.node(*k).text() == "Hello").unwrap();
    step(&mut b, |d| d.set_text(t, "Mine"));
    let mut d = again(&a);
    let name = b.layer_name(i);
    pick(&mut d, &b, &["Hero", &name]);
    let i = at(&d, &id);
    assert_eq!(kalka_parts::component_of(&d, i), Some(at(&d, "b")));
    assert!(d.text_of(i).starts_with("Mine"), "{}", d.outer_html(i));
}

#[test]
fn two_branches_go_together() {
    let base = doc(HOME);
    let (mut a, mut b) = (again(&base), again(&base));
    let add = |d: &mut Doc, called: &str| {
        step(d, |d| {
            let new = d.create("div");
            d.set_attr(new, name::KALKA_NAME, called);
            let f = at(d, "f");
            d.insert(new, f, NONE);
            d.attr(new, name::KALKA_ID).to_string()
        })
    };
    // Both give their new layer the same id.
    assert_eq!(add(&mut a, "Mine"), add(&mut b, "Theirs"));
    step(&mut a, |d| {
        let (t, l, p) = (at(d, "t"), at(d, "l"), at(d, "p"));
        d.set_styles(t, &[("color", "black"), ("opacity", "0.5")]);
        d.set_style(l, "color", "white");
        d.remove(p)
    });
    step(&mut b, |d| {
        let (t, l, p) = (at(d, "t"), at(d, "l"), at(d, "p"));
        d.set_styles(t, &[("color", "green"), ("font-size", "20px")]);
        d.set_style(p, "color", "pink");
        d.remove(l)
    });
    let c = compare_since(&base, &a, &b);
    assert_eq!(told(&c), "Home: Changed Hello in Hero[Fill, Text]; Added Theirs in f[]\nComponents: Removed Label in Button[]".replace(" in f", &format!(" in {}", b.layer_name(at(&b, "f")))));
    let hello = c.facts.iter().position(|f| f.what == What::Style("color".into())).unwrap();
    assert_eq!(c.clashes, [Clash::Both(hello), Clash::Gone(at(&a, "l")), Clash::Lost(at(&b, "p"))]);
    let all = c.shown();
    assert_eq!(bring(&mut a, &b, &c, Some(&all), "Merge"), Some(0));
    let (t, f) = (at(&a, "t"), at(&a, "f"));
    assert_eq!((a.style(t, "color"), a.style(t, "font-size"), a.style(t, "opacity")), ("green", "20px", "0.5"));
    let names: Vec<_> = a.layers(f).map(|i| (a.layer_name(i), a.attr(i, name::KALKA_ID).to_string())).collect();
    assert_eq!((names[0].0.as_str(), names[1].0.as_str()), ("Mine", "Theirs"));
    assert_ne!(names[0].1, names[1].1);
}

#[test]
fn variables_are_taken_one_by_one() {
    let mut a = doc(HOME);
    let mut v = Variables::of(&a);
    let k = v.add_collection(&mut a, "Theme");
    let sky = v.add(&mut a, k, "Sky", VariableKind::Color, "#00f");
    let sea = v.add(&mut a, k, "Sea", VariableKind::Color, "#088");
    v.save(&mut a, "Variables");
    step(&mut a, |d| {
        let t = at(d, "t");
        d.set_style(t, "color", "var(--color-sky)")
    });
    let mut b = again(&a);
    let mut v = Variables::of(&b);
    v.add_mode(&mut b, 0, "Dark", 0);
    v.set(&sky, 1, "#003");
    v.get_mut(&sky).unwrap().name = "Heaven".into();
    v.set(&sea, 0, "#099");
    v.save(&mut b, "Variables");
    assert!(told(&compare(&a, &b)).ends_with("Variables: Changed Theme[Modes]; Changed Heaven in Theme[Name, Values]; Changed Sea in Theme[Values]"), "{}", told(&compare(&a, &b)));
    let mut d = again(&a);
    pick(&mut d, &b, &["Heaven"]);
    // Its uses follow its name, and a mode that is not there is left.
    let v = Variables::of(&d);
    assert_eq!((v.get(&sky).unwrap().name.as_str(), v.collections[0].modes.len()), ("Heaven", 1));
    assert_eq!(d.style(at(&d, "t"), "color"), "var(--color-heaven)");
    pick(&mut d, &b, &["Theme", "Sea", "Heaven"]);
    let c = compare(&d, &b);
    assert!(c.shown().is_empty(), "{}", told(&c));
}

/// A generator of numbers, the same at each run.
struct Dice(u64);
impl Dice {
    fn roll(&mut self, n: usize) -> usize {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((self.0 >> 33) as usize) % n.max(1)
    }
}

fn shake(d: &mut Doc, r: &mut Dice) {
    let all: Vec<Id> = d.pages().iter().filter(|p| !p.internal).flat_map(|p| d.walk(p.body).skip(1)).collect();
    let any = |d: &Doc, r: &mut Dice| all[r.roll(all.len())..].iter().copied().find(|i| d.is_layer(*i) && d.page_of(*i).is_some());
    if all.is_empty() {
        return;
    }
    let (Some(x), Some(y)) = (any(d, r), any(d, r)) else { return };
    let holds = |d: &Doc, i: Id| !kalka_doc::is_void(d.node(i).tag());
    match r.roll(11) {
        1 | 5 if !holds(d, x) || !holds(d, y) => {}
        0 => step(d, |d| d.set_style(x, ["color", "left", "padding", "padding-left"][r.roll(4)], ["1px", "2px", ""][r.roll(3)])),
        1 => step(d, |d| {
            let new = d.create(["div", "p"][r.roll(2)]);
            let t = d.create_text("new");
            d.insert(t, new, NONE);
            let first = d.children(x).next().unwrap_or(NONE);
            d.insert(new, x, first)
        }),
        2 => step(d, |d| d.remove(x)),
        3 | 4 => {
            let up = d.parent(y).unwrap();
            if !d.is_inside(y, x) && x != y {
                step(d, |d| d.move_to(x, up, y));
            }
        }
        5 => {
            if !d.is_inside(y, x) && x != y {
                step(d, |d| d.move_to(x, y, NONE));
            }
        }
        6 => drop(make_component(d, x)),
        7 => {
            if let Some(c) = kalka_parts::components(d).into_iter().nth(r.roll(3)) {
                let up = d.parent(y).unwrap();
                insert_instance(d, c, up, y);
            }
        }
        8 => {
            let text = d.walk(x).find(|i| d.node(*i).kind() == Kind::Text);
            if let Some(t) = text {
                step(d, |d| d.set_text(t, ["a", "b c"][r.roll(2)]))
            }
        }
        9 => step(d, |d| {
            let (a, b) = (r.roll(9) as f32, r.roll(9) as f32);
            if d.is_artboard(x) {
                d.set_place(x, a, b)
            }
            d.set_attr(x, name::CLASS, ["a", "b"][r.roll(2)]);
            d.set_sheet("styles.css", [".a { x: y }", "", ".b { c: d }\n.a { e: f }"][r.roll(3)])
        }),
        _ => match r.roll(4) {
            0 => drop(d.add_page("More")),
            _ => {
                let mut p = d.pages().to_vec();
                let n = p.len();
                p.swap(0, n - 1);
                if n > 2 && r.roll(2) == 0 {
                    p.pop();
                }
                if p.iter().any(|p| !p.internal) {
                    d.set_pages("Pages", p)
                }
            }
        },
    }
}

/// Whatever was done to a document, a version brought back is what it was, and undo takes that back too.
#[test]
fn a_version_comes_back_whole() {
    for seed in 0..400 {
        let mut r = Dice(seed * 7919 + 1);
        let mut a = doc(HOME);
        for _ in 0..r.roll(8) {
            shake(&mut a, &mut r)
        }
        let kept = again(&a);
        for _ in 0..1 + r.roll(14) {
            shake(&mut a, &mut r)
        }
        let before = again(&a);
        let c = compare(&a, &kept);
        assert_eq!(bring(&mut a, &kept, &c, None, "Restore"), Some(0), "seed {seed}");
        let left = compare(&a, &kept);
        assert!(left.is_same(), "seed {seed}: {:?}\n{}\n{}", left.facts, a.write_page(0), kept.write_page(0));
        // What follows the edits agrees that nothing is left to do.
        let p = a.pages()[0].body;
        step(&mut a, |d| d.set_attr(p, name::ID, "seen"));
        a.undo();
        let left = compare(&a, &kept);
        assert!(left.is_same(), "seed {seed}: {:?}", left.facts);
        if !c.is_same() {
            a.undo();
        }
        let left = compare(&a, &before);
        assert!(left.is_same(), "seed {seed}: {:?} {:?}", left.facts, left.facts.iter().filter(|f| f.a != NONE).map(|f| (a.node(f.a).clone(), a.parent(f.a).map(|p| a.node(p).tag()))).collect::<Vec<_>>());
        // Some of it never breaks the document.
        let c = compare(&a, &kept);
        let some: Vec<usize> = c.shown().into_iter().filter(|_| r.roll(2) == 0).collect();
        bring(&mut a, &kept, &c, Some(&some), "Some");
        assert!(a.pages().iter().any(|p| !p.internal));
        let rest = compare(&a, &again(&a));
        assert!(rest.is_same(), "seed {seed}: {:?}", rest.facts);
    }
}
