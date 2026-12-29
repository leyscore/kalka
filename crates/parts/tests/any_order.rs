// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Edits in any order: whatever was done, an instance that is reset looks like its component, and undo
//! goes back through all of it.
mod page;
use kalka_doc::{Doc, Id, NONE, decls, name};
use kalka_parts::*;
use page::*;

const PAGE: &str = r#"<div data-kalka-id="a" data-kalka-name="A" data-kalka-type="component" style="color: red"><p data-kalka-id="a1" data-kalka-name="Label">Go</p><div data-kalka-id="a2" data-kalka-name="Box" style="width: 8px"></div></div><div data-kalka-id="b" data-kalka-name="B" data-kalka-type="component"><div data-kalka-id="b1" data-kalka-name="Box"></div></div><div data-kalka-id="c" data-kalka-name="C" data-kalka-type="component"><p data-kalka-id="c1" data-kalka-name="Label">C</p></div><div data-kalka-id="f" data-kalka-name="Screen"></div>"#;

struct Dice(u64);
impl Dice {
    fn roll(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n as u64) as usize
    }
    fn of<T: Copy>(&mut self, all: &[T]) -> T {
        all[self.roll(all.len())]
    }
}

/// The looks of what a layer holds, and its own style without its place and what a component does not
/// hand on.
fn inside(d: &Doc, id: Id) -> String {
    let mut out: Vec<String> = decls(d.attr(id, name::STYLE)).filter(|p| matches!(p.0, "color" | "width" | "opacity")).map(|p| format!("{}:{}", p.0, p.1)).collect();
    out.sort();
    for k in d.children(id) {
        out.push(looks(d, k))
    }
    out.join("|")
}

fn act(d: &mut Doc, dice: &mut Dice) {
    let body = d.pages()[0].body;
    let all: Vec<Id> = d.walk(body).skip(1).filter(|i| d.is_layer(*i)).collect();
    let id = dice.of(&all);
    let to = dice.of(&all);
    let base = [at(d, "a"), at(d, "b"), at(d, "c")];
    let is_base = base.contains(&id) || id == at(d, "f");
    match dice.roll(16) {
        0 | 1 => {
            let (prop, value) = (dice.of(&["color", "width", "opacity", "left"]), dice.of(&["1px", "2px", "red", ""]));
            style(d, id, prop, value)
        }
        2 => {
            let run = d.children(id).find(|k| d.node(*k).kind() == kalka_doc::Kind::Text);
            if let Some(run) = run {
                let words = format!("w{}", dice.roll(100));
                step(d, |d| d.set_text(run, &words))
            }
        }
        3 | 4 if fits(d, id, to) && !d.is_text_layer(to) && !is_base => {
            let before = d.layers(to).next().filter(|k| *k != id).unwrap_or(NONE);
            step(d, |d| d.move_to(id, to, before));
        }
        5 if !is_base => step(d, |d| d.remove(id)),
        6 | 7 if !d.is_text_layer(to) => {
            insert_instance(d, dice.of(&base), to, NONE);
        }
        8 if !is_closed(d, to) && !d.is_text_layer(to) => {
            // A new layer around what was there.
            let first = d.layers(to).next();
            step(d, |d| {
                let new = d.create("div");
                d.insert(new, to, NONE);
                if let Some(k) = first {
                    d.move_to(k, new, NONE);
                }
                // As a drag does, with more to come in the step.
                d.follow();
                d.set_style(new, "color", "blue")
            })
        }
        9 if is_instance(d, id) => {
            swap(d, id, dice.of(&base));
        }
        10 if is_instance(d, id) => match dice.roll(3) {
            0 => drop(detach(d, id)),
            1 => drop(reset(d, id)),
            _ => drop(push_to_component(d, id)),
        },
        11 => {
            let hidden = d.has_attr(id, name::HIDDEN);
            step(d, |d| if hidden { d.remove_attr(id, name::HIDDEN) } else { d.set_attr(id, name::HIDDEN, "") })
        }
        12 => drop(make_slot(d, id)),
        13 => {
            let what = dice.of(&[Drives::Text, Drives::Visible, Drives::Swap]);
            if what != Drives::Text || d.is_text_layer(id) {
                expose(d, id, what, "Its");
            }
        }
        14 if is_instance(d, id) => {
            let Some(p) = component_of(d, id).and_then(|c| properties(d, c).first().cloned()) else { return };
            let value = match p.kind {
                PropertyKind::Boolean => dice.of(&["true", "false"]),
                PropertyKind::Swap => dice.of(&["a", "b", "c"]),
                _ => "given",
            };
            set_property(d, id, &p.id, value);
        }
        15 => {
            let c = dice.of(&base[..]);
            if let Some(p) = properties(d, c).first().filter(|_| dice.roll(3) == 0) {
                drop_property(d, c, &p.id)
            } else if let Some(s) = slots_in(d, id).first().filter(|_| is_instance(d, id)) {
                reset_slot(d, s.0);
            }
        }
        _ => {}
    }
}

fn check(d: &mut Doc, seed: u64) {
    let body = d.pages()[0].body;
    // Every copy in an instance copies something that is there.
    for i in d.walk(body).collect::<Vec<_>>() {
        if instance_of(d, i).is_some_and(|k| component_of(d, k).is_some()) && !d.attr(i, name::KALKA_ID).is_empty() {
            assert!(source_of(d, i).is_some(), "seed {seed}: {} in an instance copies nothing", d.outer_html(i))
        }
    }
    let was = whole(d);
    let tops: Vec<Id> = d.walk(body).filter(|i| is_instance(d, *i) && d.up(*i).skip(1).all(|u| !is_instance(d, u) && !is_component(d, u))).collect();
    for i in tops {
        let Some(c) = component_of(d, i) else { continue };
        reset(d, i);
        assert_eq!(inside(d, i), inside(d, c), "seed {seed}: reset, it is not its component");
        // One that changed nothing leaves nothing to undo.
        if whole(d) != was {
            d.undo();
        }
        assert_eq!(whole(d), was, "seed {seed}: one undo takes a reset back")
    }
}

fn whatever_the_order(seeds: std::ops::Range<u64>) {
    for seed in seeds {
        let mut dice = Dice(seed.wrapping_mul(0x9E3779B97F4A7C15));
        let mut d = page(PAGE);
        let first = whole(&d);
        for _ in 0..60 {
            act(&mut d, &mut dice);
            // Components in components in components grow fast.
            if d.len() > 20_000 {
                break;
            }
        }
        check(&mut d, seed);
        let last = whole(&d);
        while d.undo().is_some() {}
        assert!(whole(&d) == first, "seed {seed}: undo");
        // The undos of `check` left steps to redo after the last of the test.
        while whole(&d) != last && d.redo().is_some() {}
        assert!(whole(&d) == last, "seed {seed}: redo")
    }
}

// Side by side: `cargo test` runs them at once.
#[test]
fn whatever_the_order_1() {
    whatever_the_order(1..500)
}
#[test]
fn whatever_the_order_2() {
    whatever_the_order(2000..2500)
}
