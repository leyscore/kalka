// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Screens drawn at several widths, and what goes from one to the others.
use kalka_doc::{Doc, Id, NONE, Page, name};
use kalka_widths::{Own, add_screen, own_values, reset, reset_some, screens, twin, wider};

/// A screen `a` 1440 wide with a title `t` and a box `b` that holds a line `l`, its tablet and its phone.
/// Beside it, a component `k` with a word and a slot.
fn sample() -> (Doc, Id, Id) {
    let mut d = Doc::new();
    let props = r#"{"componentPropertyDefinitions":[{"id":"s","name":"Slot","type":"SLOT","defaultValue":""}]}"#;
    let html = format!(
        r#"<html><body><div data-kalka-id="k" data-kalka-name="Button" data-kalka-type="component" data-kalka-props='{props}'><p data-kalka-id="kt">Go</p></div><div data-kalka-id="a" data-kalka-name="Home" style="width: 1440px; height: 900px; position: relative"><h1 data-kalka-id="t" style="color: red; font-size: 60px">Hello</h1><div data-kalka-id="b" style="position: absolute; left: 100px; top: 200px; width: 300px"><div data-kalka-id="l" style="position: absolute; left: 5px; top: 6px; width: 10px; height: 1px"></div></div></div></body></html>"#
    );
    let (body, read) = d.read_page(&html);
    d.read_in_page(Page { id: "page".into(), name: read.title, file: "pages/page-1.html".into(), body, head: read.head, internal: false });
    d.start_history();
    kalka_parts::watch(&mut d);
    kalka_widths::watch(&mut d);
    let a = at(&d, "a");
    let tablet = add_screen(&mut d, a, 810.0, "Home Tablet").unwrap();
    let phone = add_screen(&mut d, a, 390.0, "Home Phone").unwrap();
    (d, tablet, phone)
}
fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap_or_else(|| panic!("no layer {id}"))
}
fn on(d: &Doc, id: &str, screen: Id) -> Id {
    twin(d, at(d, id), screen).unwrap_or_else(|| panic!("no {id} there"))
}
fn step<T>(d: &mut Doc, f: impl FnOnce(&mut Doc) -> T) -> T {
    d.begin("Test");
    let out = f(d);
    d.commit();
    out
}
fn kids(d: &Doc, id: Id) -> Vec<Id> {
    d.layers(id).collect()
}
fn write(d: &mut Doc, id: Id, words: &str) {
    step(d, |d| d.set_words(id, words))
}
/// Each screen holds the same layers as the first, in the same order.
fn assert_same(d: &Doc) {
    fn same(d: &Doc, a: Id, b: Id, screen: Id) {
        let (x, y) = (kids(d, a), kids(d, b));
        assert_eq!(x.len(), y.len(), "{} / {}", d.outer_html(a), d.outer_html(b));
        for (x, y) in x.into_iter().zip(y) {
            assert_eq!(twin(d, x, screen), Some(y), "{} / {}", d.outer_html(a), d.outer_html(b));
            if !d.is_text_layer(x) {
                same(d, x, y, screen)
            }
        }
    }
    let a = at(d, "a");
    for s in &screens(d, a)[1..] {
        same(d, a, *s, *s)
    }
}

#[test]
fn other_widths_are_copies_beside_the_artboard_each_taken_back_in_one_step() {
    let (mut d, tablet, phone) = sample();
    let a = at(&d, "a");
    assert_eq!(screens(&d, a), [a, tablet, phone]);
    assert_eq!((d.style(phone, "width"), d.place(tablet).0, d.place(phone).0), ("390px", d.place(a).0 + 1560.0, d.place(a).0 + 2490.0));
    assert_eq!(wider(&d, on(&d, "l", phone)), Some(on(&d, "l", tablet)));
    assert_eq!(wider(&d, at(&d, "l")), None);
    for (id, w) in [(a, 2000.0), (a, 390.0), (phone, 100.0)] {
        assert_eq!(add_screen(&mut d, id, w, "No"), None)
    }
    d.undo();
    assert_eq!(screens(&d, a), [a, tablet]);
    d.redo();
    assert_same(&d)
}

#[test]
fn a_change_goes_to_the_narrower_ones_until_they_have_their_own() {
    let (mut d, tablet, phone) = sample();
    let t = at(&d, "t");
    let (tt, tp) = (on(&d, "t", tablet), on(&d, "t", phone));
    d.set_style(t, "color", "blue");
    assert_eq!((d.style(tt, "color"), d.style(tp, "color")), ("blue", "blue"));
    d.set_style(tt, "font-size", "40px");
    assert_eq!((d.style(t, "font-size"), d.style(tp, "font-size")), ("60px", "40px"));
    d.set_style(t, "font-size", "80px");
    assert_eq!(d.style(tt, "font-size"), "40px");
    assert_eq!(own_values(&d, tt), [Own::Style("font-size".into())]);
    d.undo();
    d.undo();
    assert_eq!(d.style(tp, "font-size"), "60px");
    d.undo();
    assert_eq!(d.style(tp, "color"), "red")
}

#[test]
fn a_drag_that_goes_through_a_value_of_another_width_does_not_take_it_along() {
    let (mut d, tablet, _) = sample();
    let b = at(&d, "b");
    let bt = on(&d, "b", tablet);
    d.set_style(bt, "left", "20px");
    d.begin("Move");
    for x in ["60px", "20px", "10px"] {
        d.set_style(b, "left", x);
        d.follow()
    }
    d.commit();
    assert_eq!(d.style(bt, "left"), "20px")
}

#[test]
fn words_and_hiding_follow_too_and_a_reset_gives_them_back() {
    let (mut d, tablet, phone) = sample();
    let t = at(&d, "t");
    let tp = on(&d, "t", phone);
    write(&mut d, t, "Welcome");
    assert_eq!(d.text_of(tp), "Welcome");
    write(&mut d, tp, "Hi");
    d.set_attr(tp, name::HIDDEN, "");
    write(&mut d, t, "Good morning");
    assert_eq!((d.text_of(on(&d, "t", tablet)), d.text_of(tp)), ("Good morning".into(), "Hi".into()));
    assert!(!d.has_attr(t, name::HIDDEN));
    assert_eq!(own_values(&d, tp), [Own::Attr(name::HIDDEN), Own::Inside]);
    assert!(reset(&mut d, tp) && !reset(&mut d, tp));
    assert_eq!((d.text_of(tp), d.has_attr(tp, name::HIDDEN)), ("Good morning".into(), false));
    // A word in bold is part of what it says.
    step(&mut d, |d| {
        let (b, s) = (d.create("strong"), d.create_text("!"));
        d.insert(s, b, NONE);
        d.insert(b, t, NONE)
    });
    assert_eq!(d.children(tp).count(), d.children(t).count());
    assert_eq!(d.text_of(tp), "Good morning!")
}

#[test]
fn the_size_the_name_and_the_place_of_a_screen_are_its_own() {
    let (mut d, tablet, _) = sample();
    let a = at(&d, "a");
    step(&mut d, |d| {
        d.set_styles(a, &[("width", "1200px"), ("height", "700px"), ("background", "black")]);
        d.set_attr(a, name::KALKA_NAME, "Start")
    });
    assert_eq!((d.style(tablet, "width"), d.style(tablet, "height"), d.style(tablet, "background")), ("810px", "900px", "black"));
    assert_eq!(d.layer_name(tablet), "Home Tablet");
    assert!(own_values(&d, tablet).is_empty())
}

#[test]
fn a_layer_added_or_taken_away_at_one_width_is_so_at_all() {
    let (mut d, tablet, phone) = sample();
    let (a, b) = (at(&d, "a"), at(&d, "b"));
    let draw = |d: &mut Doc, parent: Id, css: &str| {
        step(d, |d| {
            let new = d.create("div");
            let first = d.children(parent).next().unwrap_or(NONE);
            d.insert(new, parent, first);
            d.set_css(new, css);
            new
        })
    };
    let new = draw(&mut d, b, "width: 30px");
    let mine = twin(&d, new, phone).unwrap();
    assert_eq!((d.style(mine, "width"), kids(&d, on(&d, "b", phone))[0]), ("30px", mine));
    assert_same(&d);
    // Drawn on the phone, it comes on the first one too.
    let small = draw(&mut d, phone, "height: 9px");
    let first = twin(&d, small, a).unwrap();
    assert!(first != small && kids(&d, a)[0] == first);
    assert_eq!(d.style(twin(&d, small, tablet).unwrap(), "height"), "9px");
    assert_same(&d);
    let tp = on(&d, "t", phone);
    d.remove(tp);
    assert_eq!(d.by_kalka_id("t"), None);
    assert_eq!(kids(&d, tablet).len(), 2);
    assert_same(&d);
    d.undo();
    assert_same(&d);
    assert_eq!(kids(&d, tablet).len(), 3);
    // A screen goes alone.
    d.remove(phone);
    assert_eq!((kids(&d, a).len(), screens(&d, a)), (3, vec![a, tablet]))
}

#[test]
fn a_layer_taken_to_another_parent_is_so_at_each_width_where_it_is_seen() {
    let (mut d, tablet, phone) = sample();
    let (a, b, l) = (at(&d, "a"), at(&d, "b"), at(&d, "l"));
    let (lt, lp) = (on(&d, "l", tablet), on(&d, "l", phone));
    d.set_style(lp, "left", "20px");
    step(&mut d, |d| {
        d.move_to(l, a, NONE);
        d.set_styles(l, &[("left", "105px"), ("top", "206px")])
    });
    assert_eq!((d.parent(lt), d.style(lt, "left"), d.style(lt, "top")), (Some(tablet), "105px", "206px"));
    assert_eq!((d.parent(lp), d.style(lp, "left"), d.style(lp, "top")), (Some(phone), "120px", "206px"));
    // And back, from the phone.
    step(&mut d, |d| {
        let bp = twin(d, b, phone).unwrap();
        d.move_to(lp, bp, NONE);
        d.set_styles(lp, &[("left", "20px"), ("top", "6px")])
    });
    assert_eq!((d.parent(l), d.style(l, "left"), d.style(l, "top")), (Some(b), "5px", "6px"));
    assert_eq!((d.style(lt, "left"), d.style(lp, "left")), ("5px", "20px"));
    assert_same(&d)
}

#[test]
fn a_group_made_at_one_width_is_around_the_same_layers_at_all_and_so_is_its_end() {
    let (mut d, tablet, phone) = sample();
    let (a, t, b) = (at(&d, "a"), at(&d, "t"), at(&d, "b"));
    let (tp, bp) = (on(&d, "t", phone), on(&d, "b", phone));
    d.set_style(t, "opacity", "0.5");
    let (tt, _) = (on(&d, "t", tablet), 0);
    d.set_style(tt, "color", "green");
    let g = step(&mut d, |d| {
        let g = d.create("div");
        d.set_attr(g, name::KALKA_TYPE, "group");
        d.insert(g, phone, tp);
        d.move_to(tp, g, NONE);
        d.move_to(bp, g, NONE);
        g
    });
    let first = twin(&d, g, a).unwrap();
    assert_eq!((kids(&d, a), kids(&d, first)), (vec![first], vec![t, b]));
    assert_same(&d);
    assert_eq!((on(&d, "t", tablet), d.style(tt, "color")), (tt, "green"));
    // Taken apart on the phone.
    step(&mut d, |d| {
        d.move_to(tp, phone, g);
        d.move_to(bp, phone, g);
        d.remove(g)
    });
    assert_eq!((kids(&d, a), kids(&d, phone)), (vec![t, b], vec![tp, bp]));
    assert_eq!((on(&d, "t", tablet), d.style(tt, "color")), (tt, "green"));
    assert_same(&d);
    d.undo();
    d.undo();
    assert_same(&d);
    assert_eq!(kids(&d, a), [t, b])
}

#[test]
fn a_copy_made_on_a_narrow_screen_is_a_new_layer_everywhere_and_one_taken_elsewhere_leaves() {
    let (mut d, tablet, phone) = sample();
    let a = at(&d, "a");
    let tp = on(&d, "t", phone);
    let copy = step(&mut d, |d| {
        let c = d.copy(tp);
        d.insert(c, phone, NONE);
        c
    });
    assert_eq!((kids(&d, a).len(), kids(&d, tablet).len()), (3, 3));
    assert_same(&d);
    // One pasted still names what the copied one does.
    let html = d.outer_html(tp).replace(d.attr(tp, name::KALKA_ID), "pasted");
    step(&mut d, |d| {
        let k = d.read_layers(&html)[0];
        d.insert(k, phone, tp);
    });
    assert_eq!((kids(&d, a).len(), on(&d, "t", phone)), (4, tp));
    assert_same(&d);
    let body = d.parent(a).unwrap();
    d.move_to(copy, body, NONE);
    assert_eq!((kids(&d, a).len(), kids(&d, tablet).len()), (3, 3));
    assert!(!d.outer_html(copy).contains("responsiveSource"));
    assert_same(&d)
}

#[test]
fn a_layer_put_in_what_it_is_at_another_width_is_not_lost() {
    let (mut d, _, phone) = sample();
    let (b, bp) = (at(&d, "b"), on(&d, "b", phone));
    d.move_to(b, bp, NONE);
    assert_eq!(d.artboard_of(b), Some(phone))
}

#[test]
fn an_instance_changed_at_one_width_is_at_the_narrower_ones_and_still_follows_its_component() {
    let (mut d, tablet, phone) = sample();
    let (a, k, kt) = (at(&d, "a"), at(&d, "k"), at(&d, "kt"));
    let i = kalka_parts::insert_instance(&mut d, k, a, NONE).unwrap();
    let (it, ip) = (twin(&d, i, tablet).unwrap(), twin(&d, i, phone).unwrap());
    assert!(kalka_parts::is_instance(&d, ip));
    let word = kids(&d, i)[0];
    write(&mut d, word, "Buy");
    assert_eq!((d.text_of(it), d.text_of(ip)), ("Buy".into(), "Buy".into()));
    write(&mut d, kt, "Stop");
    assert_eq!(d.text_of(ip), "Buy");
    d.set_style(kt, "color", "green");
    assert_eq!(d.style(kids(&d, ip)[0], "color"), "green");
    // What the component is given later is the same layer at each width too.
    let new = step(&mut d, |d| {
        let new = d.create("div");
        d.insert(new, k, NONE);
        new
    });
    assert_same(&d);
    let mine = kids(&d, i)[1];
    d.set_style(mine, "color", "red");
    assert_eq!(d.style(kids(&d, ip)[1], "color"), "red");
    d.remove(new);
    assert_eq!(kids(&d, ip).len(), 1);
    kalka_parts::detach(&mut d, i);
    assert!(!kalka_parts::is_instance(&d, ip));
    assert_same(&d)
}

#[test]
fn one_taken_out_of_an_instance_leaves_the_instances_the_same_at_every_width() {
    let (mut d, _, phone) = sample();
    let (a, k) = (at(&d, "a"), at(&d, "k"));
    let i = kalka_parts::insert_instance(&mut d, k, a, NONE).unwrap();
    let word = kids(&d, i)[0];
    d.move_to(word, a, NONE);
    let again = kids(&d, i)[0];
    assert_ne!(again, word);
    let ip = twin(&d, i, phone).unwrap();
    assert_eq!(twin(&d, again, phone), Some(kids(&d, ip)[0]));
    kalka_parts::detach(&mut d, i);
    assert_same(&d);
    write(&mut d, again, "Buy");
    assert_eq!(d.text_of(ip), "Buy")
}

#[test]
fn what_fills_a_slot_fills_it_at_every_width() {
    let (mut d, tablet, phone) = sample();
    let (a, k) = (at(&d, "a"), at(&d, "k"));
    let frame = step(&mut d, |d| {
        let new = d.create("div");
        d.insert(new, k, NONE);
        new
    });
    kalka_parts::make_slot(&mut d, frame).unwrap();
    let i = kalka_parts::insert_instance(&mut d, k, a, NONE).unwrap();
    let slot = |d: &Doc, screen: Id| kalka_parts::slots_in(d, twin(d, i, screen).unwrap())[0].0;
    for from in [a, phone] {
        let to = slot(&d, from);
        step(&mut d, |d| {
            let new = d.create("p");
            d.insert(new, to, NONE)
        });
        for s in [a, tablet, phone] {
            assert_eq!(kids(&d, slot(&d, s)).len(), if from == a { 1 } else { 2 })
        }
        assert_same(&d)
    }
    let s = slot(&d, a);
    kalka_parts::reset_slot(&mut d, s);
    for s in [a, tablet, phone] {
        assert!(!kalka_parts::is_filled(&d, slot(&d, s)) && kids(&d, slot(&d, s)).is_empty())
    }
    let s = slot(&d, phone);
    step(&mut d, |d| {
        let new = d.create("p");
        d.insert(new, s, NONE)
    });
    assert_eq!(kids(&d, slot(&d, a)).len(), 1);
    assert_same(&d)
}

#[test]
fn a_filled_slot_taken_out_of_an_instance_is_the_same_at_every_width() {
    let (mut d, _, phone) = sample();
    let (a, k) = (at(&d, "a"), at(&d, "k"));
    let frame = step(&mut d, |d| {
        let new = d.create("div");
        d.insert(new, k, NONE);
        new
    });
    kalka_parts::make_slot(&mut d, frame).unwrap();
    let i = kalka_parts::insert_instance(&mut d, k, a, NONE).unwrap();
    let to = kalka_parts::slots_in(&d, i)[0].0;
    step(&mut d, |d| {
        let new = d.create("p");
        d.insert(new, to, NONE)
    });
    let ip = twin(&d, i, phone).unwrap();
    let slot = kalka_parts::slots_in(&d, ip)[0].0;
    d.move_to(slot, phone, NONE);
    let made = *kids(&d, a).last().unwrap();
    assert_eq!((twin(&d, made, phone), kids(&d, made).len()), (Some(slot), 1));
    assert_same(&d)
}

#[test]
fn a_drawing_follows_piece_by_piece() {
    let (mut d, _, phone) = sample();
    let a = at(&d, "a");
    let svg = step(&mut d, |d| {
        let k = d.read_layers(r##"<svg data-kalka-id="v" data-kalka-type="vector" viewBox="0 0 9 9"><path d="M0 0H9" fill="#111"></path><path d="M0 9H9" fill="#222"></path></svg>"##)[0];
        d.insert(k, a, NONE);
        k
    });
    let mine = twin(&d, svg, phone).unwrap();
    let path = |d: &Doc, v: Id, n: usize| d.children(v).nth(n).unwrap();
    let ink = name::Name::of("fill");
    let p = path(&d, mine, 1);
    d.set_attr(p, ink, "#abc");
    let (p, q) = (path(&d, svg, 0), path(&d, svg, 1));
    step(&mut d, |d| {
        d.set_attr(p, ink, "#333");
        d.set_attr(q, ink, "#444")
    });
    assert_eq!((d.attr(path(&d, mine, 0), ink), d.attr(path(&d, mine, 1), ink)), ("#333", "#abc"));
    assert_same(&d)
}

#[test]
fn a_component_has_no_second_one_at_another_width() {
    let (mut d, _, phone) = sample();
    let k = at(&d, "k");
    d.set_style(k, "width", "900px");
    let small = add_screen(&mut d, k, 300.0, "Small").unwrap();
    assert!(!kalka_parts::is_component(&d, small));
    assert_eq!(kalka_parts::components(&d), [k]);
    // Nor one made on a screen.
    let b = at(&d, "b");
    kalka_parts::make_component(&mut d, b);
    assert_eq!(kalka_parts::components(&d).len(), 2);
    assert!(twin(&d, b, phone).is_some())
}

#[test]
fn without_other_widths_nothing_happens_and_a_file_that_has_them_is_followed() {
    let (d, _, phone) = sample();
    let html = d.write_page(0);
    let mut e = Doc::new();
    let (body, read) = e.read_page(&html);
    e.read_in_page(Page { id: "page".into(), name: read.title, file: "p.html".into(), body, head: read.head, internal: false });
    e.start_history();
    kalka_parts::watch(&mut e);
    kalka_widths::watch(&mut e);
    let phone = at(&e, d.attr(phone, name::KALKA_ID));
    let t = at(&e, "t");
    e.set_style(t, "color", "blue");
    assert_eq!(e.style(on(&e, "t", phone), "color"), "blue")
}

struct Dice(u64);
impl Dice {
    fn roll(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 % n as u64) as usize
    }
}
/// All the pages say, whatever the order of attributes.
fn whole(d: &Doc) -> String {
    let mut out = String::new();
    for id in d.pages().iter().flat_map(|p| d.walk(p.body)) {
        let mut attrs: Vec<String> = d.node(id).attrs().iter().map(|a| format!("{}={}", a.name.text(), a.value)).collect();
        attrs.sort();
        out.push_str(&format!("\n{}{} {} {}", " ".repeat(d.up(id).count()), d.node(id).tag(), d.node(id).text(), attrs.join(" ")))
    }
    out
}
/// The same layers in the same order, but in an instance: what one shows is its component's affair.
fn assert_alike(d: &Doc, a: Id, b: Id, screen: Id, after: &str) {
    if d.is_text_layer(a) || kalka_parts::is_closed(d, a) || kalka_parts::is_closed(d, b) {
        return;
    }
    let (x, y) = (kids(d, a), kids(d, b));
    let there: Vec<Id> = x.iter().filter_map(|k| twin(d, *k, screen)).collect();
    assert_eq!(there, y, "{after}: {}\n{}", d.outer_html(a), d.outer_html(b));
    for (x, y) in x.into_iter().zip(y) {
        assert_alike(d, x, y, screen, after)
    }
}
fn act(d: &mut Doc, dice: &mut Dice, all: &[Id]) -> String {
    let screen = all[dice.roll(all.len())];
    let inside: Vec<Id> = d.walk(screen).skip(1).filter(|k| d.is_layer(*k)).collect();
    let Some(&id) = inside.get(dice.roll(inside.len().max(1))) else { return "nothing".into() };
    let to = *inside.get(dice.roll(inside.len())).unwrap_or(&screen);
    let to = if dice.roll(4) == 0 { screen } else { to };
    let open = |d: &Doc| !d.is_text_layer(to) && !kalka_parts::is_closed(d, to);
    let what = dice.roll(12);
    match what {
        0..=2 => d.set_style(id, ["color", "left", "width", "position"][dice.roll(4)], ["1px", "absolute", "7px", ""][dice.roll(4)]),
        3 if d.is_text_layer(id) => write(d, id, &format!("w{}", dice.roll(50))),
        4 | 5 if kalka_parts::fits(d, id, to) && open(d) => {
            let before = d.layers(to).nth(dice.roll(3)).filter(|k| *k != id).unwrap_or(NONE);
            d.move_to(id, to, before);
        }
        6 if dice.roll(2) == 0 => d.remove(id),
        7 if open(d) => drop(kalka_parts::insert_instance(d, at(d, "k"), to, NONE)),
        8 if open(d) => step(d, |d| {
            // Around up to two of those there.
            let some: Vec<Id> = d.layers(to).take(2).collect();
            let new = d.create("div");
            d.insert(new, to, some.first().copied().unwrap_or(NONE));
            for k in some {
                d.move_to(k, new, NONE);
            }
        }),
        9 if open(d) => step(d, |d| {
            let c = d.copy(id);
            d.insert(c, to, NONE)
        }),
        10 if !d.is_text_layer(id) && !kalka_parts::is_closed(d, id) && !d.parent(id).is_some_and(|p| kalka_parts::is_closed(d, p)) => step(d, |d| {
            // Taken apart.
            let up = d.parent(id).unwrap();
            for k in d.layers(id).collect::<Vec<_>>() {
                d.move_to(k, up, id);
            }
            d.remove(id)
        }),
        11 if kalka_parts::is_instance(d, id) => match kalka_parts::slots_in(d, id).first() {
            Some(s) if dice.roll(3) > 0 => drop(kalka_parts::reset_slot(d, s.0)),
            _ if dice.roll(3) == 0 => drop(kalka_parts::detach(d, id)),
            _ => {}
        },
        _ => {}
    }
    format!("{what} on {} to {} of {screen}", id, to)
}

#[test]
fn whatever_is_done_at_whatever_width_the_layers_stay_the_same_and_undo_goes_back() {
    let rounds = std::env::var("KALKA_ROUNDS").ok().and_then(|r| r.parse().ok()).unwrap_or(150);
    for seed in 1..=rounds {
        let (mut d, tablet, phone) = sample();
        let k = at(&d, "k");
        let frame = step(&mut d, |d| {
            let new = d.create("div");
            d.insert(new, k, NONE);
            new
        });
        kalka_parts::make_slot(&mut d, frame).unwrap();
        let a = at(&d, "a");
        let (start, steps) = (whole(&d), d.steps());
        let mut dice = Dice(seed * 7919);
        for n in 0..40 {
            let did = act(&mut d, &mut dice, &[a, tablet, phone]);
            for s in [tablet, phone] {
                assert_alike(&d, a, s, s, &format!("seed {seed}, {n}: {did}"))
            }
        }
        let end = whole(&d);
        while d.steps() > steps {
            d.undo();
        }
        assert_eq!(whole(&d), start, "seed {seed}");
        while d.redo().is_some() {}
        assert_eq!(whole(&d), end, "seed {seed}")
    }
}

#[test]
fn one_value_is_given_back_without_the_others() {
    let (mut d, tablet, phone) = sample();
    let (tt, tp) = (on(&d, "t", tablet), on(&d, "t", phone));
    d.set_style(tp, "font-size", "28px");
    d.set_style(tp, "color", "green");
    d.begin("Effect");
    kalka_style::props::set(&mut d, tp, [("effects", Some(serde_json::json!([{ "type": "NOISE" }])))]);
    d.commit();
    let own = own_values(&d, tp);
    assert_eq!(own, [Own::Style("color".into()), Own::Style("font-size".into()), Own::Kept("effects".into())]);
    assert!(!reset_some(&mut d, tp, &[]) && reset_some(&mut d, tp, &own[1..]));
    assert_eq!((d.style(tp, "font-size"), d.style(tp, "color")), ("60px", "green"));
    assert_eq!(own_values(&d, tp), own[..1]);
    // It follows again.
    d.set_style(tt, "font-size", "40px");
    assert_eq!(d.style(tp, "font-size"), "40px");
    d.undo();
    d.undo();
    assert_eq!(own_values(&d, tp), own)
}

/// A page written by hand may say a colour, then say it again for good.
#[test]
fn a_property_said_twice_is_what_it_says_last() {
    let (mut d, tablet, phone) = sample();
    let t = at(&d, "t");
    let twice = "color: black; font-size: 60px; color: white";
    for screen in [None, Some(tablet), Some(phone)] {
        let id = screen.map_or(t, |s| on(&d, "t", s));
        step(&mut d, |d| d.set_attr(id, name::STYLE, twice));
    }
    step(&mut d, |d| d.set_attr(t, name::STYLE, "color: black; font-size: 50px; color: white"));
    for s in [tablet, phone] {
        let copy = on(&d, "t", s);
        assert_eq!((d.style(copy, "color"), d.style(copy, "font-size")), ("white", "50px"))
    }
}
