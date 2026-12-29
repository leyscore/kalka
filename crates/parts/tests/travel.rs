// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers that go from a document to another with what they need.
use kalka_doc::{Doc, Id, NONE, name};
use kalka_parts::library::{self, Luggage, pack};
use kalka_parts::variables::{VariableKind, Variables};
use kalka_parts::{component_of, insert_instance, is_instance, make_component, overrides};

fn page(d: &Doc) -> Id {
    d.pages()[0].body
}
fn named(d: &Doc, top: Id, n: &str) -> Id {
    d.walk(top).find(|i| d.is_layer(*i) && d.layer_name(*i) == n).unwrap_or_else(|| panic!("no {n}"))
}
fn blank() -> Doc {
    let mut d = Doc::new();
    d.add_page("Page 1");
    kalka_parts::watch(&mut d);
    d
}
/// A button made of variables and a class, and a screen that shows it with other words.
fn shop(brand: &str) -> (Doc, Id) {
    let mut d = blank();
    let mut v = Variables::of(&d);
    let c = v.add_collection(&mut d, "Shop");
    v.add(&mut d, c, "base", VariableKind::Color, brand);
    v.add(&mut d, c, "brand", VariableKind::Color, "var(--color-base)");
    v.add(&mut d, c, "unused", VariableKind::Color, "#111111");
    v.save(&mut d, "Add");
    d.set_sheet("styles.css", ".btn { padding: 12px; }\n.btn:hover { opacity: 0.5; }\n.other { color: red; }\n");
    let p = page(&d);
    d.read_nodes("<div data-kalka-name='Button' class='btn' style='width:120px;height:40px;background:var(--color-brand)'><div data-kalka-name='Label'>Button</div></div>", p);
    let button = named(&d, p, "Button");
    make_component(&mut d, button);
    d.read_nodes("<div data-kalka-name='Screen' style='width:400px;height:300px'><img data-kalka-name='Photo' src='../assets/images/a.png'></div>", p);
    let screen = named(&d, p, "Screen");
    let i = insert_instance(&mut d, button, screen, NONE).unwrap();
    d.set_attr(i, name::KALKA_NAME, "Pay");
    say(&mut d, i, "Pay now");
    (d, screen)
}
fn say(d: &mut Doc, i: Id, words: &str) {
    let l = named(d, i, "Label");
    d.begin("Words");
    d.set_words(l, words);
    d.commit()
}
fn packed(d: &Doc, id: Id) -> Luggage {
    pack(d, &[id], &[d.outer_html(id)])
}
fn paste(l: &Luggage, html: &str, to: &mut Doc) -> Id {
    let p = page(to);
    to.begin("Paste");
    let new = l.unpack(to, &[html]).remove(0);
    let id = to.read_layers(&new.html)[0];
    to.insert(id, p, NONE);
    to.commit();
    id
}
fn words(d: &Doc, i: Id) -> String {
    d.text_of(i).split_whitespace().collect::<Vec<_>>().join(" ")
}
fn sheets(d: &Doc) -> String {
    d.sheets().iter().map(|s| s.css.to_string()).collect()
}

#[test]
fn what_layers_need_comes_with_them() {
    let (a, screen) = shop("#335ceb");
    let l = packed(&a, screen);
    assert_eq!(l.files, ["assets/images/a.png"]);
    let mut b = blank();
    // Its numbers are those of other layers there.
    let p = page(&b);
    b.read_nodes("<div data-kalka-id='k:3' data-kalka-name='Else'>Else</div>", p);
    let before = b.pages().len();
    let new = paste(&l, &a.outer_html(screen), &mut b);
    let pay = named(&b, new, "Pay");
    assert_eq!(words(&b, pay), "Pay now");
    let c = component_of(&b, pay).expect("the button came");
    assert_eq!((words(&b, c), b.look(pay, "background").into_owned()), ("Button".into(), "#335ceb".into()));
    let v = Variables::of(&b);
    assert_eq!(v.all().map(|x| x.1.name.as_str()).collect::<Vec<_>>(), ["base", "brand"]);
    let css = sheets(&b);
    assert!(css.contains(".btn:hover") && !css.contains(".other"), "{css}");
    // The component goes on leading, but for the words.
    b.set_styles(c, &[("height", "50px".to_string())]);
    b.commit();
    assert_eq!((b.style(pay, "height"), words(&b, pay)), ("50px", "Pay now".into()));

    // Once more: nothing is there twice.
    b.undo();
    let again = paste(&l, &a.outer_html(screen), &mut b);
    let pay = named(&b, again, "Pay");
    assert_eq!((component_of(&b, pay), words(&b, pay)), (Some(c), "Pay now".into()));
    assert_eq!((Variables::of(&b).len(), sheets(&b)), (2, css));
    // One step each.
    b.undo();
    b.undo();
    assert_eq!((b.pages().len(), Variables::of(&b).len()), (before, 0));
}

#[test]
fn what_is_there_is_used() {
    let (a, screen) = shop("#335ceb");
    // Another file of the same shop, in its own colour.
    let (mut b, old) = shop("#c0392b");
    b.remove(old);
    let button = named(&b, page(&b), "Button");
    b.set_styles(button, &[("height", "70px".to_string())]);
    b.set_sheet("styles.css", ".btn { padding: 20px; }");
    let n = b.pages().len();
    let new = paste(&packed(&a, screen), &a.outer_html(screen), &mut b);
    let pay = named(&b, new, "Pay");
    assert_eq!((words(&b, pay), b.look(pay, "background").into_owned(), b.pages().len()), ("Pay now".into(), "#c0392b".into(), n));
    assert_eq!(component_of(&b, pay).map(|c| b.layer_name(c)), Some("Button".into()));

    assert_eq!(b.style(pay, "height"), "70px");

    // A file that has a class of that name and nothing else: the look is kept by the layer.
    let mut c = blank();
    c.set_sheet("styles.css", ".btn { padding: 20px; }");
    let new = paste(&packed(&a, screen), &a.outer_html(screen), &mut c);
    let pay = named(&c, new, "Pay");
    assert_eq!(c.look(pay, "padding"), "12px");
}

#[test]
fn a_library_is_shared() {
    let (mut kit, _) = shop("#335ceb");
    let v = library::publish(&mut kit, library::Release { library: "shop", name: "Shop", about: "", at: 1 }, &["button"], None, &|_| None).unwrap();
    let user = |first: usize| {
        let mut d = blank();
        let p = page(&d);
        for _ in 0..first {
            d.read_nodes("<div data-kalka-name='Old'></div>", p);
        }
        let b = library::borrow(&mut d, &v, "button").unwrap();
        (d, b)
    };
    for first in [0, 7] {
        let (mut a, button) = user(0);
        let p = page(&a);
        a.read_nodes("<div data-kalka-name='Screen'></div>", p);
        let screen = named(&a, p, "Screen");
        let i = insert_instance(&mut a, button, screen, NONE).unwrap();
        say(&mut a, i, "Pay now");
        assert_eq!(overrides(&a, i).len(), 1);
        let (mut b, there) = user(first);
        let new = paste(&packed(&a, screen), &a.outer_html(screen), &mut b);
        let i = b.walk(new).find(|i| is_instance(&b, *i)).unwrap();
        assert_eq!((component_of(&b, i), words(&b, i)), (Some(there), "Pay now".into()), "{first}: {}", b.outer_html(new));
    }
}
