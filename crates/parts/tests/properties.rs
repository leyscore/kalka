// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
mod page;
use kalka_doc::{Doc, Id, NONE, name};
use kalka_parts::*;
use page::*;

/// A button (`c`) with a label (`t`) and an icon (`i`), an instance of a star (`s`); a moon (`m`), a
/// frame (`f`).
fn button() -> Doc {
    let mut d = page(
        r#"<div data-kalka-id="s" data-kalka-name="Star" data-kalka-type="component"><p data-kalka-id="st">S</p></div><div data-kalka-id="m" data-kalka-name="Moon" data-kalka-type="component"><p data-kalka-id="mt">M</p></div><div data-kalka-id="c" data-kalka-name="Button" data-kalka-type="component"><p data-kalka-id="t" data-kalka-name="Label">Go</p></div><div data-kalka-id="f"></div>"#,
    );
    let (s, c) = (at(&d, "s"), at(&d, "c"));
    insert_instance(&mut d, s, c, NONE).unwrap();
    d
}

#[test]
fn properties_set_words_what_shows_and_which_component() {
    let mut d = button();
    let (c, t, m) = (at(&d, "c"), at(&d, "t"), at(&d, "m"));
    let icon = kid(&d, c, 1);
    let text = expose(&mut d, t, Drives::Text, "Label").unwrap();
    let shown = expose(&mut d, icon, Drives::Visible, "Has icon").unwrap();
    let which = expose(&mut d, icon, Drives::Swap, "Icon").unwrap();
    let i = placed(&mut d, "c");
    let all = properties(&d, c);
    assert_eq!(all.iter().map(|p| p.default.as_str()).collect::<Vec<_>>(), ["Go", "true", "s"]);
    assert!(d.attr(c, name::KALKA_PROPS).contains(r#""defaultValue":"true""#), "a switch is kept as words, as the official app reads it");
    assert!(set_property(&mut d, i, &text, "Buy") && set_property(&mut d, i, &shown, "false") && set_property(&mut d, i, &which, "m"));
    assert_eq!((d.text_of(kid(&d, i, 0)).as_str(), d.text_of(kid(&d, i, 1)).as_str()), ("Buy", "M"));
    assert!(d.has_attr(kid(&d, i, 1), name::HIDDEN) && !has_changes(&d, icon));
    assert_eq!(all.iter().map(|p| value_of(&d, i, p)).collect::<Vec<_>>(), ["Buy", "false", "m"]);
    write(&mut d, t, "Later");
    assert_eq!(d.text_of(kid(&d, i, 0)), "Buy");
    // Written on the canvas, the property knows.
    let label = kid(&d, i, 0);
    write(&mut d, label, "Canvas");
    assert_eq!(value_of(&d, i, &all[0]), "Canvas");
    assert!(!set_property(&mut d, i, &which, "nothing") && !set_property(&mut d, i, "prop:none", "x"));
    reset(&mut d, i);
    assert_eq!((d.text_of(i).as_str(), component_of(&d, kid(&d, i, 1))), ("LaterS", Some(at(&d, "s"))));
    assert!(set_property(&mut d, i, &which, "m"));
    assert_eq!(component_of(&d, kid(&d, i, 1)), Some(m));
    d.undo();
    assert_eq!(d.text_of(i), "LaterS")
}

#[test]
fn a_default_shows_on_the_layers_it_drives_and_on_instances_that_say_nothing() {
    let mut d = button();
    let (c, t) = (at(&d, "c"), at(&d, "t"));
    let p = expose(&mut d, t, Drives::Text, "Label").unwrap();
    let (i, j) = (placed(&mut d, "c"), placed(&mut d, "c"));
    set_property(&mut d, i, &p, "Mine");
    assert!(set_default(&mut d, c, &p, "New"));
    assert_eq!((d.text_of(t), d.text_of(kid(&d, i, 0)), d.text_of(kid(&d, j, 0))), ("New".into(), "Mine".into(), "New".into()));
    assert!(rename_property(&mut d, c, &p, " Words ") && !rename_property(&mut d, c, &p, " "));
    assert_eq!((free_name(&d, c, "Words"), free_name(&d, c, "Label")), ("Words 2".into(), "Label".into()));
    assert_eq!(driven(&d, c, &p), [(t, Drives::Text)]);
    push_to_component(&mut d, i);
    assert_eq!((defined(&d, c)[0].default.as_str(), d.text_of(kid(&d, j, 0)).as_str()), ("Mine", "Mine"));
    drop_property(&mut d, c, &p);
    assert!(defined(&d, c).is_empty() && driven_by(&d, t, Drives::Text).is_none() && driven_by(&d, kid(&d, i, 0), Drives::Text).is_none())
}

#[test]
fn a_nested_instance_is_offered_once_its_component_has_something_to_set() {
    let mut d = button();
    let (c, st) = (at(&d, "c"), at(&d, "st"));
    let icon = kid(&d, c, 1);
    assert!(!can_expose(&d, icon));
    let p = expose(&mut d, st, Drives::Text, "Letter").unwrap();
    assert!(can_expose(&d, icon) && !is_exposed(&d, icon));
    expose_instance(&mut d, icon, true);
    let i = placed(&mut d, "c");
    let inner = nested_instances(&d, i);
    assert!(inner.len() == 1 && is_exposed(&d, inner[0]));
    // What the component says of its own instance is what its instances start with.
    set_property(&mut d, icon, &p, "X");
    let its = &properties(&d, at(&d, "s"))[0];
    assert_eq!((d.text_of(inner[0]).as_str(), value_of(&d, inner[0], its).as_str()), ("X", "X"));
    set_property(&mut d, inner[0], &p, "Y");
    set_property(&mut d, icon, &p, "Z");
    assert_eq!((d.text_of(inner[0]).as_str(), d.text_of(icon).as_str()), ("Y", "Z"))
}

/// A set of four switches: State and Size.
fn switches() -> (Doc, Id) {
    let one = |state: &str, size: &str| format!(r#"<div data-kalka-id="{state}{size}" data-kalka-name="State={state}, Size={size}" data-kalka-type="component" style="width: {size}"><p data-kalka-name="Label">{state}</p></div>"#);
    let mut d = page(&format!(r#"<div data-kalka-id="set" data-kalka-name="Switch">{}{}{}</div><div data-kalka-id="f"></div>"#, one("On", "1px"), one("Off", "1px"), one("On", "2px")));
    let set = at(&d, "set");
    assert!(combine(&mut d, set));
    (d, set)
}

#[test]
fn variants_are_chosen_by_their_values() {
    let (mut d, set) = switches();
    let i = placed(&mut d, "set");
    let all = defined(&d, set);
    assert_eq!((all[0].name.as_str(), &all[0].options[..], all[1].default.as_str()), ("State", &["On".to_string(), "Off".into()][..], "1px"));
    assert_eq!((d.layer_name(i).as_str(), component_of(&d, i)), ("Switch", Some(at(&d, "On1px"))));
    assert_eq!(value_of(&d, i, &all[0]), "On");
    assert!(set_property(&mut d, i, &all[1].id, "2px"));
    assert_eq!((d.style(i, "width"), d.layer_name(i).as_str()), ("2px", "Switch"));
    // Off is only there in the small size: the nearest.
    assert!(set_property(&mut d, i, &all[0].id, "Off"));
    assert_eq!((d.text_of(i).as_str(), value_of(&d, i, &all[1]).as_str()), ("Off", "1px"));
    assert!(!set_property(&mut d, i, &all[0].id, "Broken"));
    assert_eq!(own_components(&d), [set])
}

#[test]
fn names_say_the_properties_of_a_new_set() {
    let of = |names: [&str; 3]| {
        let html: String = names.iter().map(|n| format!(r#"<div data-kalka-name="{n}" data-kalka-type="component"></div>"#)).collect();
        let mut d = page(&format!(r#"<div data-kalka-id="set">{html}</div>"#));
        let set = at(&d, "set");
        combine(&mut d, set);
        (d.layer_name(set), variants(&d, set).iter().map(|k| d.layer_name(*k)).collect::<Vec<_>>())
    };
    assert_eq!(of(["Button/Main/Large", "Button/Main/Small", "Button/Ghost/Small"]).0, "Button");
    assert_eq!(of(["Button/Main/Large", "Button/Main/Small", "Button/Ghost/Small"]).1[2], "Property 1=Ghost, Property 2=Small");
    assert_eq!(of(["Tab", "Tab", "Other"]).1, ["Property 1=Tab", "Property 1=Tab 2", "Property 1=Other"])
}

#[test]
fn values_are_added_renamed_and_leave_to_an_heir_that_keeps_variants_apart() {
    let (mut d, set) = switches();
    let (state, size) = (defined(&d, set)[0].id.clone(), defined(&d, set)[1].id.clone());
    let mut s = Set::of(&d, set);
    assert!(s.add_value(&state, "Hover") && !s.add_value(&state, " On "));
    assert!(s.rename_value(&state, "On", "Yes") && !s.rename_value(&state, "Yes", "Off"));
    assert_eq!(s.values(&state), ["Yes", "Off", "Hover"]);
    assert_eq!(s.remove_value(&size, "2px", None), Revalued::No);
    assert_eq!(s.remove_value(&size, "2px", Some("1px")), Revalued::Clash);
    assert_eq!(s.remove_value(&state, "Hover", None), Revalued::Yes);
    s.save(&mut d, set, "Edit variants");
    let last = at(&d, "On2px");
    assert_eq!((d.layer_name(last).as_str(), defined(&d, set)[0].default.as_str()), ("State=Yes, Size=2px", "Yes"));
    let mut s = Set::of(&d, set);
    assert_eq!(s.set_value(last, &size, "1px"), Revalued::Clash);
    assert_eq!(s.set_value(last, &size, "3px"), Revalued::Yes);
    assert_eq!(s.values(&size), ["1px", "3px"]);
    assert!(s.move_value(&size, 1, 0));
    s.save(&mut d, set, "Edit variants");
    assert_eq!((defined(&d, set)[1].default.as_str(), default_variant(&d, set)), ("3px", Some(last)));
    assert!(rename_property(&mut d, set, &size, "Width"));
    move_property(&mut d, set, &size, 0);
    assert_eq!(d.layer_name(last), "Width=3px, State=Yes");
    drop_property(&mut d, set, &size);
    assert_eq!((d.layer_name(last).as_str(), Set::of(&d, set).alike().len()), ("State=Yes", 1));
    for _ in 0..5 {
        d.undo();
    }
    assert_eq!(d.layer_name(last), "State=On, Size=2px")
}

#[test]
fn a_component_becomes_the_first_of_its_variants() {
    let mut d = button();
    let (c, t, f) = (at(&d, "c"), at(&d, "t"), at(&d, "f"));
    let p = expose(&mut d, t, Drives::Text, "Label").unwrap();
    let i = placed(&mut d, "c");
    set_property(&mut d, i, &p, "Mine");
    let (set, new) = step(&mut d, |d| {
        let set = d.create("div");
        d.insert(set, f, NONE);
        d.move_to(c, set, NONE);
        start_set(d, set, c);
        let new = d.copy(c);
        d.insert(new, set, NONE);
        name_new_variant(d, set, new);
        (set, new)
    });
    assert_eq!((d.layer_name(set).as_str(), d.layer_name(c).as_str(), d.layer_name(new).as_str()), ("Button", "Property 1=Default", "Property 1=Variant2"));
    let all = properties(&d, new);
    assert_eq!((all.len(), all[1].id == p, component_of(&d, i)), (2, true, Some(c)));
    // Its value goes to the other variant with it.
    assert!(set_property(&mut d, i, &all[0].id, "Variant2"));
    assert_eq!((component_of(&d, i), d.text_of(kid(&d, i, 0)).as_str(), value_of(&d, i, &all[1]).as_str()), (Some(new), "Mine", "Mine"))
}

#[test]
fn a_swap_stays_tied_when_the_component_it_shows_changes() {
    let mut d = button();
    let (c, s) = (at(&d, "c"), at(&d, "s"));
    let icon = kid(&d, c, 1);
    let which = expose(&mut d, icon, Drives::Swap, "Icon").unwrap();
    step(&mut d, |d| d.set_attr(s, name::KALKA_PROPS, r#"{"symbolDescription":"Shines"}"#));
    assert_eq!(driven_by(&d, icon, Drives::Swap).as_ref(), Some(&which));
    let i = placed(&mut d, "c");
    assert!(set_property(&mut d, i, &which, "m"));
    assert_eq!(d.text_of(kid(&d, i, 1)), "M")
}
