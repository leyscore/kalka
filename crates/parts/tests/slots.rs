// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
mod page;
use kalka_doc::{Doc, Id, NONE, name};
use kalka_parts::*;
use page::*;

/// A card (`c`) with a title (`t`) and a body (`b`), made a slot, that holds a button (`k`) and a line
/// (`l`); an empty panel (`e`) whose frame (`p`) is called Body too; a screen (`f`).
fn card() -> Doc {
    let mut d = page(
        r#"<div data-kalka-id="k" data-kalka-name="Button" data-kalka-type="component"><p data-kalka-id="kt" data-kalka-name="Label">Go</p></div><div data-kalka-id="c" data-kalka-name="Card" data-kalka-type="component" style="width: 100px"><p data-kalka-id="t" data-kalka-name="Title">Hi</p><div data-kalka-id="b" data-kalka-name="Body" style="color: red"><p data-kalka-id="l" data-kalka-name="Line">One</p></div></div><div data-kalka-id="e" data-kalka-name="Panel" data-kalka-type="component"><div data-kalka-id="p" data-kalka-name="Body"></div></div><div data-kalka-id="f"></div>"#,
    );
    let (k, b, l) = (at(&d, "k"), at(&d, "b"), at(&d, "l"));
    insert_instance(&mut d, k, b, l).unwrap();
    make_slot(&mut d, b).unwrap();
    d
}
fn slot(d: &Doc, i: Id) -> Id {
    slots_in(d, i)[0].0
}

#[test]
fn a_frame_of_a_component_becomes_a_slot_in_one_step() {
    let mut d = card();
    let (b, c) = (at(&d, "b"), at(&d, "c"));
    let all = properties(&d, c);
    assert_eq!((all.len(), all[0].name.as_str(), all[0].kind == PropertyKind::Slot, slot_of(&d, b)), (1, "Body", true, Some(all[0].id.clone())));
    assert!(["b", "t", "c", "f"].iter().all(|i| !can_be_slot(&d, at(&d, i))) && can_be_slot(&d, at(&d, "p")));
    d.undo();
    assert!(slot_of(&d, b).is_none() && properties(&d, c).is_empty())
}

#[test]
fn a_slot_follows_the_component_until_something_is_put_in_it() {
    let mut d = card();
    let (i, b) = (placed(&mut d, "c"), at(&d, "b"));
    let s = slot(&d, i);
    assert!(!is_filled(&d, s) && is_closed(&d, i) && !is_closed(&d, s));
    put(&mut d, b);
    assert_eq!(kids(&d, s), 3);
    let mine = put(&mut d, s);
    assert!(is_filled(&d, s) && kids(&d, s) == 4 && instance_of(&d, mine).is_none());
    put(&mut d, b);
    assert_eq!(kids(&d, s), 4);
    style(&mut d, b, "color", "green");
    assert_eq!(d.style(s, "color"), "green", "the frame itself is the component's");
    // And what is in it can be changed without a trace on the instance.
    let line = kid(&d, s, 1);
    write(&mut d, line, "Two");
    let l = at(&d, "l");
    write(&mut d, l, "Three");
    assert!(d.text_of(line) == "Two" && !has_changes(&d, i))
}

#[test]
fn taking_a_layer_out_of_a_slot_is_one_step() {
    let mut d = card();
    let i = placed(&mut d, "c");
    let (s, before) = (slot(&d, i), whole(&d));
    let line = kid(&d, s, 1);
    step(&mut d, |d| d.remove(line));
    assert!(is_filled(&d, s) && kids(&d, s) == 1);
    d.undo();
    assert!(whole(&d) == before && !is_filled(&d, s))
}

#[test]
fn an_instance_in_a_slot_keeps_what_was_changed_in_it() {
    let mut d = card();
    let (b, k, kt) = (at(&d, "b"), at(&d, "k"), at(&d, "kt"));
    let button = kid(&d, b, 0);
    style(&mut d, button, "color", "gold");
    let i = placed(&mut d, "c");
    let s = slot(&d, i);
    let its = kid(&d, s, 0);
    write(&mut d, its, "Buy");
    put(&mut d, s);
    assert_eq!((source_of(&d, its), d.style(its, "color")), (Some(k), "gold"));
    step(&mut d, |d| {
        d.set_style(k, "opacity", "0.5");
        d.set_style(k, "color", "black")
    });
    write(&mut d, kt, "Later");
    assert_eq!((d.style(its, "opacity"), d.style(its, "color"), d.text_of(its).as_str()), ("0.5", "gold", "Buy"))
}

#[test]
fn a_slot_is_emptied_filled_and_given_back() {
    let mut d = card();
    let (i, k) = (placed(&mut d, "c"), at(&d, "k"));
    let s = slot(&d, i);
    let first = looks(&d, i);
    assert!(clear_slot(&mut d, s) && is_filled(&d, s) && kids(&d, s) == 0);
    let new = fill_slot(&mut d, s, k).unwrap();
    assert_eq!((component_of(&d, new), kids(&d, s)), (Some(k), 1));
    assert!(reset_slot(&mut d, s) && !is_filled(&d, s) && !reset_slot(&mut d, s));
    assert_eq!(looks(&d, i), first);
    put(&mut d, s);
    assert!(reset(&mut d, i));
    assert_eq!(looks(&d, i), first)
}

#[test]
fn another_component_takes_what_the_slot_of_the_same_name_holds() {
    let mut d = card();
    let (p, e) = (at(&d, "p"), at(&d, "e"));
    make_slot(&mut d, p);
    let i = placed(&mut d, "c");
    let s = slot(&d, i);
    let mine = put(&mut d, s);
    assert!(swap(&mut d, i, e));
    let s = slot(&d, i);
    assert!(is_filled(&d, s) && kids(&d, s) == 3 && d.parent(mine) == Some(s))
}

#[test]
fn a_property_taken_away_gives_the_slots_back() {
    let mut d = card();
    let (i, c, b) = (placed(&mut d, "c"), at(&d, "c"), at(&d, "b"));
    let s = slot(&d, i);
    put(&mut d, s);
    let p = slot_of(&d, b).unwrap();
    drop_property(&mut d, c, &p);
    assert!(slot_of(&d, b).is_none() && slots_in(&d, i).is_empty() && kids(&d, kid(&d, i, 1)) == 2 && is_closed(&d, s))
}

#[test]
fn what_a_slot_takes_is_kept_and_refused_layers_are_told() {
    let mut d = card();
    let (i, c, b) = (placed(&mut d, "c"), at(&d, "c"), at(&d, "b"));
    let p = slot_of(&d, b).unwrap();
    let rules = SlotRules { least: 1, most: 3, preferred: vec!["k".into()], preferred_only: true };
    set_slot_rules(&mut d, c, &p, &rules);
    assert_eq!(slot_rules(&defined(&d, c)[0]), rules);
    let s = slot(&d, i);
    assert_eq!(refused_in(&d, s), [kid(&d, s, 1)])
}

#[test]
fn a_slot_copied_in_its_component_is_a_plain_frame() {
    let mut d = card();
    let (b, c) = (at(&d, "b"), at(&d, "c"));
    let new = step(&mut d, |d| {
        let new = d.copy(b);
        d.insert(new, c, NONE);
        new
    });
    assert!(slot_of(&d, new).is_none() && slot_of(&d, b).is_some() && !d.attr(new, name::KALKA_ID).is_empty())
}
