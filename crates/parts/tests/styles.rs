// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Local styles, and the layers that use them.
mod page;
use kalka_doc::Doc;
use kalka_parts::styles::{StyleUse::*, *};
use page::*;

fn sample() -> Doc {
    page(
        r##"<div data-kalka-id="f"><div data-kalka-id="c" data-kalka-type="component" style="background-color: #ff0000; border: 2px solid #00ff00"><p data-kalka-id="t" style="font-size: 20px; color: #111111">Go</p></div>
<div data-kalka-id="b" style="background-color: #ff0000"></div><svg data-kalka-id="v" viewBox="0 0 9 9"><path d="M0 0L9 9Z" fill="#123456"/></svg></div>"##,
    )
}

#[test]
fn a_style_is_a_hidden_layer_that_undo_takes_away_with_its_page() {
    let mut d = sample();
    let one = add_style(&mut d, Fill, "Brand/Red", None);
    assert!(d.pages().len() == 2 && d.pages()[1].internal);
    let two = add_style(&mut d, Fill, "Blue", None);
    assert_eq!((styles(&d, Stroke), styles(&d, Text).len()), (vec![one, two], 0));
    assert!(style_id(&d, one).len() == 36 && style_id(&d, one) != style_id(&d, two));
    move_style(&mut d, two, Some(one));
    assert_eq!(styles(&d, Fill), [two, one]);
    move_style(&mut d, two, None);
    let copy = duplicate_style(&mut d, one);
    assert_eq!(styles(&d, Fill), [one, copy, two]);
    assert_ne!(style_id(&d, one), style_id(&d, copy));
    while d.undo().is_some() {}
    assert_eq!(d.pages().len(), 1)
}

#[test]
fn users_have_the_values_and_follow_them() {
    let mut d = sample();
    let (b, c, t, v) = (at(&d, "b"), at(&d, "c"), at(&d, "t"), at(&d, "v"));
    let s = add_style(&mut d, Fill, "Brand", Some(b));
    let id = style_id(&d, s).to_string();
    assert_eq!((d.style(s, "background-color"), style_used(&d, b, Fill)), ("#ff0000", Some(id.clone())));
    use_style(&mut d, c, Stroke, Some(s));
    use_style(&mut d, t, Fill, Some(s));
    use_style(&mut d, v, Fill, Some(s));
    let shape = d.walk(v).find(|i| d.node(*i).tag() == "path").unwrap();
    assert_eq!((d.style(c, "border"), d.style(t, "color"), d.attr(shape, kalka_doc::Name::of("fill"))), ("2px solid #ff0000", "#ff0000", "#ff0000"));
    style(&mut d, s, "background-color", "#0000ff");
    assert_eq!((d.style(c, "border"), d.style(t, "color"), d.attr(shape, kalka_doc::Name::of("fill"))), ("2px solid #0000ff", "#0000ff", "#0000ff"));
    assert_eq!((d.style(b, "background-color"), d.style(c, "background-color")), ("#0000ff", "#ff0000"));
    assert_eq!(style_users(&d, &id).len(), 4);
    d.undo();
    assert_eq!(d.style(b, "background-color"), "#ff0000");
    // Gone, they keep their look.
    step(&mut d, |d| d.remove(s));
    assert_eq!((d.style(b, "background-color"), style_used(&d, b, Fill), style_used(&d, c, Stroke)), ("#ff0000", None, None));
    d.undo();
    remove_style(&mut d, s);
    assert_eq!(style_used(&d, v, Fill), None);
    d.undo();
    assert_eq!((style_used(&d, v, Fill), style_users(&d, &id).len()), (Some(id.clone()), 4));
    step(&mut d, |d| d.set_attr(shape, kalka_doc::Name::of("fill"), "#000000"));
    assert_eq!(style_used(&d, v, Fill), None)
}

#[test]
fn a_value_set_by_hand_ends_the_use_of_its_style_alone() {
    let mut d = sample();
    let (c, t) = (at(&d, "c"), at(&d, "t"));
    add_style(&mut d, Fill, "F", Some(c));
    let s = add_style(&mut d, Stroke, "S", Some(c));
    let w = add_style(&mut d, Text, "W", Some(t));
    assert_eq!((d.style(s, "background-color"), d.style(w, "font-size")), ("#00ff00", "20px"));
    let used = |d: &Doc| (style_used(d, c, Fill).is_some(), style_used(d, c, Stroke).is_some(), style_used(d, t, Text).is_some());
    style(&mut d, c, "width", "40px");
    style(&mut d, c, "border", "3px dashed #00ff00");
    style(&mut d, t, "color", "#222222");
    assert_eq!(used(&d), (true, true, true));
    style(&mut d, c, "border", "3px solid #0000ff");
    assert_eq!(used(&d), (true, false, true));
    style(&mut d, c, "background-color", "#000000");
    style(&mut d, t, "font-size", "22px");
    assert_eq!(used(&d), (false, false, false));
    d.undo();
    assert_eq!(used(&d), (false, false, true));
    update_style(&mut d, w, Text, t);
    style(&mut d, w, "font-size", "30px");
    assert_eq!(d.style(t, "font-size"), "30px");

}

#[test]
fn instances_take_it_from_their_component_or_have_their_own() {
    let mut d = sample();
    let (c, b) = (at(&d, "c"), at(&d, "b"));
    let i = placed(&mut d, "c");
    let j = placed(&mut d, "c");
    let s = add_style(&mut d, Fill, "A", Some(c));
    let id = style_id(&d, s).to_string();
    assert_eq!((style_used(&d, i, Fill), style_users(&d, &id)), (Some(id.clone()), vec![(c, Fill)]));
    let other = add_style(&mut d, Fill, "B", None);
    style(&mut d, other, "background-color", "#00ffff");
    use_style(&mut d, j, Fill, Some(other));
    // At each move of a drag.
    d.begin("Drag");
    for v in ["#000001", "#000002"] {
        d.set_style(s, "background-color", v);
        d.follow();
        assert_eq!((d.style(c, "background-color"), d.style(i, "background-color"), d.style(j, "background-color")), (v, v, "#00ffff"));
    }
    d.commit();
    assert_eq!((style_used(&d, c, Fill), style_used(&d, i, Fill)), (Some(id.clone()), Some(id)));
    style(&mut d, other, "background-color", "#00fffe");
    assert_eq!(d.style(j, "background-color"), "#00fffe");
    style(&mut d, i, "background-color", "#123456");
    assert!(style_used(&d, i, Fill).is_none() && style_used(&d, c, Fill).is_some());
    style(&mut d, s, "background-color", "#000003");
    assert_eq!((d.style(i, "background-color"), d.style(c, "background-color")), ("#123456", "#000003"));
    // At each move, what is dragged by hand is freed once and stays so.
    use_style(&mut d, b, Fill, Some(s));
    d.begin("Drag");
    for v in ["#000009", "#000008"] {
        d.set_style(b, "background-color", v);
        d.follow();
        assert_eq!((d.style(b, "background-color"), style_used(&d, b, Fill)), (v, None))
    }
    d.commit();
}


#[test]
fn a_box_takes_the_colour_of_a_style_whatever_its_way_to_write_it() {
    let mut d = page(
        r##"<div data-kalka-id="f"><div data-kalka-id="a" style="background:#eeeeee"></div><div class="b" style="background:#335ceb;display:flex"></div><div data-kalka-id="c" style="background-color:#335ceb"></div></div>"##,
    );
    let (a, c) = (at(&d, "a"), at(&d, "c"));
    // A layer written by hand, without an id.
    let b = d.next(a).unwrap();
    let s = add_style(&mut d, Fill, "Soft", Some(a));
    for i in [b, c] {
        use_style(&mut d, i, Fill, Some(s));
        assert_eq!(d.last_look(i, &["background", "background-color"]).map(|v| v.1), Some("#eeeeee"), "{}", d.attr(i, kalka_doc::name::STYLE));
    }
}
