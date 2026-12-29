// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How long an edit takes with 100,000 layers in instances: `cargo run --release -p kalka-parts --example speed`.
use kalka_doc::{Doc, Id, NONE, name};
use kalka_parts::*;
use std::time::Instant;

fn time<T>(what: &str, f: impl FnOnce() -> T) -> T {
    let t = Instant::now();
    let out = f();
    println!("{what:<58} {:>8.2} ms", t.elapsed().as_secs_f64() * 1000.0);
    out
}
fn step<T>(d: &mut Doc, f: impl FnOnce(&mut Doc) -> T) {
    d.begin("Edit");
    f(d);
    d.commit()
}
fn add(d: &mut Doc, tag: &str, parent: Id) -> Id {
    let id = d.create(tag);
    d.insert(id, parent, NONE);
    id
}

fn main() {
    let mut d = Doc::new();
    let page = d.add_page("Page 1");
    let body = d.pages()[page].body;
    d.begin("Fill");
    let button = add(&mut d, "div", body);
    d.set_attr(button, name::KALKA_TYPE, "component");
    let label = add(&mut d, "p", button);
    let words = d.create_text("Go");
    d.insert(words, label, NONE);
    let card = add(&mut d, "div", body);
    d.set_attr(card, name::KALKA_TYPE, "component");
    let rows: Vec<Id> = (0..19)
        .map(|_| {
            let row = add(&mut d, "div", card);
            for _ in 0..4 {
                let cell = add(&mut d, "div", row);
                d.set_css(cell, "width: 10px; height: 10px; background: red");
            }
            row
        })
        .collect();
    d.commit();
    watch(&mut d);
    let inner = insert_instance(&mut d, button, card, NONE).unwrap();
    let screen = {
        d.begin("Screen");
        let s = add(&mut d, "div", body);
        d.commit();
        s
    };
    let all: Vec<Id> = time("make 1,000 instances of 98 layers, one step", || {
        d.begin("Instances");
        let all = (0..1000).map(|_| insert_instance(&mut d, card, screen, NONE).unwrap()).collect();
        d.commit();
        all
    });
    println!("{} layers", d.walk(body).filter(|i| d.is_layer(*i)).count());
    let plain = rows[3];
    time("color of a layer outside components", || step(&mut d, |d| d.set_style(screen, "color", "red")));
    time("color of a layer with 1,000 copies", || step(&mut d, |d| d.set_style(plain, "color", "red")));
    time("words of the button in the card, with 1,001 copies", || step(&mut d, |d| d.set_text(words, "Stop")));
    time("undo it", || d.undo());
    time("change one instance", || step(&mut d, |d| d.set_style(all[500], "color", "red")));
    time("add a layer to the component", || step(&mut d, |d| add(d, "div", plain)));
    time("move a row in the component", || step(&mut d, |d| d.move_to(rows[0], card, NONE)));
    time("delete a row of the component", || step(&mut d, |d| d.remove(rows[1])));
    time("swap the button in the card", || {
        d.begin("Other");
        let other = add(&mut d, "div", body);
        d.set_attr(other, name::KALKA_TYPE, "component");
        d.commit();
        assert!(swap(&mut d, inner, other))
    });
    time("drag of 60 moves on a component, 1,000 instances", || {
        d.begin("Drag");
        for i in 0..60 {
            d.set_style(plain, "width", &format!("{i}px"));
            d.follow()
        }
        d.commit()
    });
    let mut links = Links::default();
    time("read who copies what, all layers", || links.follow(&d));
    time("reset one instance", || reset(&mut d, all[500]));
}
