// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
mod page;
use kalka_doc::{Doc, Id, NONE, Name, name};
use kalka_parts::*;
use page::*;

/// A button (`c`) with a label (`t`) and an icon (`i`), a card (`g`) that will hold one, a frame (`f`).
const BUTTON: &str = r#"<div data-kalka-id="c" data-kalka-name="Button" data-kalka-type="component" style="position: absolute; left: 5px; width: 100px; color: red"><p data-kalka-id="t" data-kalka-name="Label">Go</p><div data-kalka-id="i" data-kalka-name="Icon" style="width: 8px"></div></div><div data-kalka-id="g" data-kalka-name="Card" data-kalka-type="component"></div><div data-kalka-id="f" data-kalka-name="Screen"></div>"#;

#[test]
fn an_instance_follows_its_component_and_one_undo_takes_both_back() {
    let mut d = page(BUTTON);
    let (i, c) = (placed(&mut d, "c"), at(&d, "c"));
    assert_eq!((d.style(i, "width"), d.style(i, "left"), d.layer_name(i).as_str()), ("100px", "", "Button"));
    let before = whole(&d);
    let label = at(&d, "t");
    step(&mut d, |d| {
        d.set_style(c, "color", "blue");
        d.set_style(c, "left", "50px");
        d.set_attr(label, name::HIDDEN, "");
        d.set_tag(label, "h1")
    });
    write(&mut d, label, "Stop");
    let copy = kid(&d, i, 0);
    assert_eq!((d.style(i, "color"), d.style(i, "left"), d.text_of(copy).as_str(), d.node(copy).tag()), ("blue", "", "Stop", "h1"));
    assert!(d.has_attr(copy, name::HIDDEN) && !has_changes(&d, i));
    d.undo();
    d.undo();
    assert_eq!(whole(&d), before);
    d.redo();
    assert_eq!(d.style(i, "color"), "blue")
}

#[test]
fn layers_come_move_and_go_as_in_the_component() {
    let mut d = page(BUTTON);
    let (i, c, t, icon) = (placed(&mut d, "c"), at(&d, "c"), at(&d, "t"), at(&d, "i"));
    let label = kid(&d, i, 0);
    write(&mut d, label, "Mine");
    let new = put(&mut d, c);
    assert_eq!(kids(&d, i), 3);
    step(&mut d, |d| d.move_to(t, new, NONE));
    assert_eq!(looks(&d, i).matches("Mine").count(), 1);
    assert_eq!(d.parent(label), Some(kid(&d, i, 1)), "the same copy moved, with what was changed in it");
    step(&mut d, |d| d.remove(icon));
    assert_eq!(kids(&d, i), 1);
    // Wrapped in one step: the new layer comes, the old one goes into it.
    step(&mut d, |d| {
        let w = d.create("section");
        d.insert(w, c, new);
        d.move_to(new, w, NONE);
        d.set_style(new, "color", "green")
    });
    assert_eq!(d.style(kid(&d, kid(&d, i, 0), 0), "color"), "green");
    assert_eq!(d.text_of(i), "Mine")
}

#[test]
fn what_an_instance_changed_stays() {
    let mut d = page(BUTTON);
    let (i, c, t) = (placed(&mut d, "c"), at(&d, "c"), at(&d, "t"));
    let other = placed(&mut d, "c");
    let label = kid(&d, i, 0);
    style(&mut d, i, "color", "green");
    write(&mut d, label, "Buy");
    step(&mut d, |d| {
        d.set_style(i, "left", "9px");
        d.set_attr(i, name::KALKA_NAME, "Mine")
    });
    assert_eq!(change_kinds(&d, i), ["text", "fill"]);
    step(&mut d, |d| {
        d.set_style(c, "color", "black");
        d.set_style(c, "width", "120px");
        d.set_style(t, "font-size", "20px")
    });
    write(&mut d, t, "Send");
    assert_eq!((d.style(i, "color"), d.style(i, "width"), d.style(i, "left"), d.text_of(label).as_str(), d.style(label, "font-size")), ("green", "120px", "9px", "Buy", "20px"));
    assert_eq!((d.style(other, "color"), d.text_of(other).as_str()), ("black", "Send"));
    assert!(reset_kind(&mut d, i, "text"));
    assert_eq!((d.text_of(label).as_str(), d.style(i, "color")), ("Send", "green"));
    assert!(reset(&mut d, i));
    assert_eq!((d.style(i, "color"), d.style(i, "left"), has_changes(&d, i)), ("black", "9px", false))
}

#[test]
fn a_layer_deleted_in_an_instance_is_hidden_and_nothing_goes_in() {
    let mut d = page(BUTTON);
    let i = placed(&mut d, "c");
    let label = kid(&d, i, 0);
    step(&mut d, |d| d.remove(label));
    assert_eq!((kids(&d, i), kid(&d, i, 0)), (2, label));
    assert!(d.has_attr(label, name::HIDDEN));
    assert_eq!(change_kinds(&d, i), ["visibility"]);
    let t = at(&d, "t");
    style(&mut d, t, "color", "blue");
    assert!(d.has_attr(label, name::HIDDEN) && d.style(label, "color") == "blue");
    let f = at(&d, "f");
    assert!(is_closed(&d, i) && is_closed(&d, label) && !fits(&d, f, i) && !is_closed(&d, f));
    d.undo();
    d.undo();
    assert!(!d.has_attr(label, name::HIDDEN) && !has_changes(&d, i))
}

#[test]
fn a_component_never_holds_itself() {
    let mut d = page(BUTTON);
    let (c, g, f) = (at(&d, "c"), at(&d, "g"), at(&d, "f"));
    assert!(insert_instance(&mut d, c, c, NONE).is_none());
    assert!(insert_instance(&mut d, c, g, NONE).is_some());
    assert!(insert_instance(&mut d, g, c, NONE).is_none(), "the card holds the button");
    // Pasted without asking: it comes as plain layers.
    let i = placed(&mut d, "g");
    step(&mut d, |d| d.move_to(i, c, NONE));
    assert!(!is_instance(&d, i) && d.parent(i) == Some(c));
    assert!(instances(&d, g).is_empty() && !is_closed(&d, f))
}

#[test]
fn an_edit_travels_through_nested_components() {
    let mut d = page(BUTTON);
    let (c, g, t) = (at(&d, "c"), at(&d, "g"), at(&d, "t"));
    let inner = insert_instance(&mut d, c, g, NONE).unwrap();
    let i = placed(&mut d, "g");
    let deep = kid(&d, i, 0);
    assert!(is_instance(&d, deep) && component_of(&d, deep) == Some(c) && source_of(&d, deep) == Some(inner));
    write(&mut d, t, "Far");
    assert_eq!(d.text_of(i), "Far");
    // What the component changed of its own instance goes to the instances.
    style(&mut d, inner, "color", "pink");
    let its = kid(&d, inner, 0);
    write(&mut d, its, "Card's");
    write(&mut d, t, "Farther");
    assert_eq!((d.style(deep, "color"), d.text_of(deep).as_str(), d.text_of(inner).as_str()), ("pink", "Card's", "Card's"));
    assert!(!has_changes(&d, deep) && !has_changes(&d, i));
    style(&mut d, c, "opacity", "0.5");
    assert_eq!(d.style(deep, "opacity"), "0.5")
}

#[test]
fn a_detached_instance_is_plain_layers_that_look_the_same() {
    let mut d = page(BUTTON);
    let (c, g) = (at(&d, "c"), at(&d, "g"));
    let inner = insert_instance(&mut d, c, g, NONE).unwrap();
    style(&mut d, inner, "color", "pink");
    let i = placed(&mut d, "g");
    let deep = kid(&d, i, 0);
    write(&mut d, deep, "Mine");
    let before = looks(&d, i);
    assert!(detach(&mut d, i));
    assert_eq!(looks(&d, i), before);
    assert!(!is_instance(&d, i) && is_instance(&d, deep), "the button in it is still one, of the button");
    assert_eq!(source_of(&d, deep), Some(c));
    assert_eq!(change_kinds(&d, deep), ["text", "fill"]);
    step(&mut d, |d| {
        d.set_style(c, "color", "black");
        d.set_style(c, "width", "7px");
        d.set_style(g, "width", "7px")
    });
    assert_eq!((d.style(deep, "color"), d.style(deep, "width"), d.style(i, "width")), ("pink", "7px", ""))
}

#[test]
fn an_instance_gives_its_changes_to_its_component() {
    let mut d = page(BUTTON);
    let (i, other, c, t) = (placed(&mut d, "c"), placed(&mut d, "c"), at(&d, "c"), at(&d, "t"));
    style(&mut d, i, "color", "green");
    write(&mut d, i, "Buy");
    assert!(push_to_component(&mut d, i));
    assert_eq!((d.style(c, "color"), d.text_of(t).as_str(), d.text_of(other).as_str(), has_changes(&d, i)), ("green", "Buy", "Buy", false));
    assert!(!push_to_component(&mut d, i));
    d.undo();
    assert_eq!((d.text_of(t).as_str(), d.text_of(i).as_str(), has_changes(&d, i)), ("Go", "Buy", true))
}

/// The same, with a link (`c2`) that has a label too, and a card that holds a button.
fn with_link() -> (Doc, Id) {
    let mut d = page(&format!(
        r#"{BUTTON}<div data-kalka-id="c2" data-kalka-name="Link" data-kalka-type="component" style="color: navy"><p data-kalka-id="t2" data-kalka-name="Label">Read</p></div>"#
    ));
    let (c, g) = (at(&d, "c"), at(&d, "g"));
    let inner = insert_instance(&mut d, c, g, NONE).unwrap();
    (d, inner)
}

#[test]
fn a_swapped_instance_keeps_its_changes_on_layers_of_the_same_name() {
    let (mut d, _) = with_link();
    let (i, c2, t2) = (placed(&mut d, "c"), at(&d, "c2"), at(&d, "t2"));
    write(&mut d, i, "Mine");
    step(&mut d, |d| d.set_style(i, "left", "3px"));
    assert!(swap(&mut d, i, c2));
    assert_eq!((d.text_of(i).as_str(), kids(&d, i), d.style(i, "color"), d.style(i, "left"), d.layer_name(i).as_str()), ("Mine", 1, "navy", "3px", "Link"));
    write(&mut d, t2, "Later");
    assert_eq!(d.text_of(i), "Mine");
    reset(&mut d, i);
    assert_eq!(d.text_of(i), "Later");
    let g = at(&d, "g");
    assert!(!swap(&mut d, i, c2) && !can_show(&d, d.layers(g).next().unwrap(), g))
}

#[test]
fn an_inner_instance_swapped_in_one_instance_stays_swapped_until_reset() {
    let (mut d, inner) = with_link();
    let (i, j, c, c2, g) = (placed(&mut d, "g"), placed(&mut d, "g"), at(&d, "c"), at(&d, "c2"), at(&d, "g"));
    let deep = kid(&d, i, 0);
    assert!(swap(&mut d, deep, c2));
    let deep = kid(&d, i, 0);
    assert_eq!((d.text_of(i).as_str(), d.text_of(j).as_str(), change_kinds(&d, i)), ("Read", "Go", vec!["swap"]));
    assert_eq!(source_of(&d, deep), Some(inner));
    step(&mut d, |d| {
        // Where it stands is the card's to say, what it looks like the link's.
        d.set_style(inner, "margin-left", "4px");
        d.set_style(inner, "color", "gold");
        d.set_style(c2, "width", "44px")
    });
    write(&mut d, c2, "More");
    assert_eq!((d.style(deep, "margin-left"), d.style(deep, "color"), d.style(deep, "width"), d.text_of(deep).as_str()), ("4px", "navy", "44px", "More"));
    put(&mut d, g);
    assert_eq!((kids(&d, i), component_of(&d, kid(&d, i, 0))), (2, Some(c2)));
    // It moves with the one it stands for.
    let new = kid(&d, g, 1);
    step(&mut d, |d| d.move_to(inner, new, NONE));
    assert_eq!(component_of(&d, kid(&d, kid(&d, i, 0), 0)), Some(c2));
    assert!(reset(&mut d, i));
    assert_eq!((component_of(&d, kid(&d, kid(&d, i, 0), 0)), d.text_of(i).as_str()), (Some(c), "Go"));
    assert_eq!(looks(&d, i), looks(&d, j))
}

#[test]
fn a_copied_instance_has_the_changes_on_its_own_layers() {
    let mut d = page(BUTTON);
    let (i, f, t) = (placed(&mut d, "c"), at(&d, "f"), at(&d, "t"));
    write(&mut d, i, "Mine");
    let j = step(&mut d, |d| {
        let j = d.copy(i);
        d.insert(j, f, NONE);
        j
    });
    write(&mut d, t, "Later");
    assert_eq!(d.text_of(j), "Mine");
    reset(&mut d, i);
    assert_eq!((d.text_of(i).as_str(), d.text_of(j).as_str()), ("Later", "Mine"));
    // A layer copied out of an instance is a plain one.
    let label = kid(&d, j, 0);
    let out = step(&mut d, |d| {
        let k = d.copy(label);
        d.insert(k, f, NONE);
        k
    });
    write(&mut d, t, "Last");
    assert_eq!((d.text_of(out).as_str(), source_of(&d, out)), ("Mine", None))
}

#[test]
fn a_component_deleted_and_made_again_leads_its_instances_as_before() {
    let mut d = page(BUTTON);
    let (i, j, c, f) = (placed(&mut d, "c"), placed(&mut d, "c"), at(&d, "c"), at(&d, "f"));
    write(&mut d, i, "Mine");
    step(&mut d, |d| d.remove(c));
    assert_eq!((component_of(&d, i), d.text_of(j).as_str()), (None, "Go"));
    let again = step(&mut d, |d| {
        let c = restore_component(d, i).unwrap();
        d.insert(c, f, NONE);
        c
    });
    assert_eq!((component_of(&d, j), d.text_of(j).as_str(), has_changes(&d, i)), (Some(again), "Mine", false));
    write(&mut d, again, "Both");
    assert_eq!((d.text_of(i).as_str(), d.text_of(j).as_str()), ("Both", "Both"))
}

#[test]
fn files_that_go_round_do_not_hang() {
    let mut d = page(
        r#"<div data-kalka-id="a" data-kalka-type="component"><div data-kalka-id="b" data-kalka-type="instance" data-kalka-props='{"componentId":"a"}'></div></div><div data-kalka-id="x" data-kalka-type="instance" data-kalka-props='{"componentId":"y"}'><p data-kalka-id="y" data-kalka-type="instance" data-kalka-props='{"componentId":"x"}'></p></div>"#,
    );
    for id in ["a", "b", "x", "y"] {
        let n = at(&d, id);
        style(&mut d, n, "color", "red");
        put(&mut d, n);
        let _ = (component_of(&d, n), source_of(&d, n), reset(&mut d, n));
    }
    let a = at(&d, "a");
    let _ = detach(&mut d, a);
}

#[test]
fn a_drawing_changed_in_a_component_changes_in_its_instances() {
    let mut d = page(r##"<div data-kalka-id="c" data-kalka-name="Icon" data-kalka-type="component"><svg data-kalka-id="s" viewBox="0 0 10 10"><g><path d="M0 0L5 5" fill="#ff0000"></path></g></svg><p data-kalka-id="t">One <b style="color: red">two</b></p></div><div data-kalka-id="f"></div>"##);
    let i = placed(&mut d, "c");
    let j = placed(&mut d, "c");
    let path = |d: &Doc, i: Id| d.walk(i).find(|n| d.node(*n).tag() == "path").unwrap();
    let bold = |d: &Doc, i: Id| d.walk(i).find(|n| d.node(*n).tag() == "b").unwrap();
    let (c, fill) = (at(&d, "c"), Name::of("fill"));
    let (p, b) = (path(&d, c), bold(&d, c));
    step(&mut d, |d| {
        d.set_attr(p, Name::of("d"), "M0 0L9 9");
        d.set_attr(p, fill, "#00ff00");
        d.set_attr(b, name::STYLE, "color: blue")
    });
    assert_eq!((d.attr(path(&d, i), Name::of("d")), d.attr(path(&d, i), fill), d.attr(bold(&d, i), name::STYLE)), ("M0 0L9 9", "#00ff00", "color: blue"));
    assert!(!has_changes(&d, i));
    // Coloured in one instance, it is that instance's own.
    let own = path(&d, i);
    step(&mut d, |d| d.set_attr(own, fill, "#0000ff"));
    assert!(has_changes(&d, i));
    step(&mut d, |d| d.set_attr(p, fill, "#ffffff"));
    assert_eq!((d.attr(path(&d, i), fill), d.attr(path(&d, j), fill)), ("#0000ff", "#ffffff"));
    step(&mut d, |d| {
        reset(d, i);
    });
    assert_eq!(d.attr(path(&d, i), fill), "#ffffff")
}

#[test]
fn an_instance_holds_what_stands_deep_inside_it() {
    // The badge is measured from the component, through a plain layer.
    let mut d = page(r#"<div data-kalka-id="c" data-kalka-type="component" style="position: absolute; left: 5px"><div><p style="position: absolute; right: 8px; top: 8px">New</p></div></div><div data-kalka-id="g" data-kalka-type="component"></div><div data-kalka-id="f"></div>"#);
    let i = placed(&mut d, "c");
    assert_eq!((d.style(i, "position"), d.style(i, "left")), ("relative", ""));
}
