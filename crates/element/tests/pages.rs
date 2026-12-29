// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Fields, what opens and closes, and states, on pages as people and agents write them.
use kalka_doc::{Doc, Id, Kind, Name, name};
use kalka_element::*;

/// An artboard with this in it.
fn page(html: &str) -> (Doc, Id) {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(&format!("<div data-kalka-id=\"a\">{html}</div>"), body);
    d.start_history();
    let top = d.children(body).next().unwrap();
    (d, top)
}
fn all(d: &Doc, tag: &str) -> Vec<Id> {
    d.walk(d.pages()[0].body).filter(|i| d.node(*i).tag() == tag).collect()
}
fn one(d: &Doc, tag: &str) -> Id {
    all(d, tag)[0]
}
fn html(d: &Doc, id: Id) -> String {
    let s = d.outer_html(id);
    let mut out = String::new();
    for (i, p) in s.split(" data-kalka-id=\"").enumerate() {
        out.push_str(if i == 0 { p } else { p.split_once('"').unwrap().1 })
    }
    out.replace('\n', "").replace("  ", "")
}
fn has(d: &Doc, id: Id, n: &str) -> bool {
    d.has_attr(id, Name::of(n))
}

#[test]
fn a_field_takes_attributes_a_value_and_a_tick() {
    let (mut d, _) = page("<input name=city placeholder='Your city'><input type=MONTH><input type=file><input type=submit value=Go>");
    let [id, month, file, go] = all(&d, "input")[..] else { panic!() };
    let f = field_of(&d, id).unwrap();
    assert_eq!((f.kind.as_str(), f.value.as_str(), f.kinds().len(), f.has().placeholder), ("text", "", 14, true));
    edit_field(&mut d, id, FieldEdit::Value("Lyon\r\n1".into()));
    edit_field(&mut d, id, FieldEdit::Attribute("required", Some(String::new())));
    assert_eq!(d.attr(id, Name::of("value")), "Lyon 1");
    assert!(has(&d, id, "required"));
    edit_field(&mut d, id, FieldEdit::Attribute("required", None));
    assert!(!has(&d, id, "required"));
    // A type that is not in the list still shows, first.
    assert_eq!(field_of(&d, month).unwrap().kinds()[0], ("month", "month"));
    assert!(!field_of(&d, file).unwrap().has().value);
    let go = field_of(&d, go).unwrap();
    assert!(go.is_button() && go.kinds().len() == 3 && !go.has().required && go.has().value);
    let top = d.parent(id).unwrap();
    assert!(field_of(&d, top).is_none())
}

#[test]
fn typing_in_a_field_changes_what_it_shows() {
    let (mut d, _) = page("<input placeholder=City><input value=Lyon><input type=password value=x><textarea>One</textarea><select><option>Rye</option><option selected>Oat</option></select>");
    let [city, lyon, secret] = all(&d, "input")[..] else { panic!() };
    let (area, list) = (one(&d, "textarea"), one(&d, "select"));
    let words = |d: &Doc| [city, lyon, area, list].map(|i| field_words(d, i).unwrap());
    assert_eq!(words(&d), ["City", "Lyon", "One", "Oat"]);
    assert_eq!(field_words(&d, secret), None);
    for (id, was, now) in [(city, "City", "Town"), (lyon, "Lyon", "Paris & co"), (area, "One", "Two\nlines"), (list, "Oat", " Whole  wheat ")] {
        type_in_field(&mut d, id, was, now)
    }
    assert_eq!(words(&d), ["Town", "Paris & co", "Two\nlines", "Whole wheat"]);
    assert!(!has(&d, city, "value"))
}

#[test]
fn one_radio_button_of_a_group_is_chosen_and_one_option_of_a_list() {
    let (mut d, _) = page("<input type=radio name=a checked><input type=radio name=a><form><input type=radio name=a checked></form><select><option>Rye</option><optgroup><option>Oat</option></optgroup><option>Spelt</option></select>");
    let r = all(&d, "input");
    edit_field(&mut d, r[1], FieldEdit::Ticked(true));
    assert_eq!([0, 1, 2].map(|i| has(&d, r[i], "checked")), [false, true, true]);
    let (list, own) = (one(&d, "select"), all(&d, "option"));
    let said = |d: &Doc| field_of(d, list).unwrap().choices.iter().map(|c| if c.chosen { format!("[{}]", c.label) } else { c.label.clone() }).collect::<Vec<_>>().join(" ");
    assert_eq!(said(&d), "[Rye] Oat Spelt");
    edit_field(&mut d, list, FieldEdit::Choose(own[1]));
    edit_field(&mut d, list, FieldEdit::Move(own[0], 2));
    edit_field(&mut d, list, FieldEdit::Rename(own[2], "Emmer".into()));
    edit_field(&mut d, list, FieldEdit::Add("Corn".into()));
    assert_eq!(said(&d), "[Oat] Emmer Rye Corn");
    edit_field(&mut d, list, FieldEdit::Move(own[2], 0));
    assert_eq!((said(&d).as_str(), d.node(d.parent(own[2]).unwrap()).tag()), ("Emmer [Oat] Rye Corn", "optgroup"));
    edit_field(&mut d, list, FieldEdit::Remove(own[1]));
    // Nothing but its own choices goes.
    edit_field(&mut d, list, FieldEdit::Remove(r[0]));
    assert_eq!((said(&d).as_str(), all(&d, "input").len()), ("[Emmer] Rye Corn", 3))
}

#[test]
fn what_is_closed_opens_for_what_is_selected_in_it() {
    let (mut d, _) = page("<details><summary>More</summary><p>Words</p></details><dialog><p>Sure?</p></dialog><div popover>Tip</div>");
    let (more, label, sure) = (one(&d, "details"), one(&d, "summary"), one(&d, "dialog"));
    let words = all(&d, "p")[0];
    let tip = *all(&d, "div").last().unwrap();
    assert!(opened_for(&d, &[label, more]).is_empty());
    assert_eq!(opened_for(&d, &[words, sure, all(&d, "p")[1], tip]), [more, sure, tip]);
    let x = disclosure_of(&d, words).unwrap();
    assert_eq!((x.id, x.kind, disclosed(&d, &x)), (more, Opens::Details, vec![words]));
    set_open(&mut d, words, true);
    set_open(&mut d, tip, true);
    assert!(has(&d, more, "open") && !has(&d, tip, "open") && opened_for(&d, &[words]).is_empty())
}

// ---- states

fn shown(d: &Doc, id: Id) -> Vec<String> {
    let line = |s: &State| {
        let on: Vec<&str> = s.on.iter().map(|x| x.name.as_str()).collect();
        let around: Vec<&str> = s.media.iter().map(|m| m.text.as_str()).collect();
        let said: Vec<String> = s.values.iter().map(|v| format!("{}={}", v.0, v.1)).collect();
        format!("{}/{}/{}: {}", around.join("&"), on.join("+"), s.pseudo, said.join(" "))
    };
    states_of(d, id).iter().map(line).collect()
}
fn sheet(d: &Doc) -> String {
    d.walk(d.pages()[0].body).find(|i| d.node(*i).kind() == Kind::Raw).map_or(String::new(), |i| d.node(i).text().into())
}

#[test]
fn the_rules_for_an_element_are_read_by_case() {
    let (d, top) = page("<style>/* .x:hover{} */ .b { color: red } .b:hover { color: blue; opacity: 1 !important } .b:hover { color: green; opacity: .5 } .c:hover > .b::before, p { content: \"a;}\" } @media (max-width: 600px) { .b { width: 100% } p { color: red } }</style><section class=c><button class=b>Go</button></section>");
    let b = one(&d, "button");
    assert_eq!(shown(&d, b), ["(max-width: 600px)//: width=100%", "/hover/: color=green opacity=1", "/hover/before: content=\"a;}\""]);
    let s = states_of(&d, b);
    assert_eq!(Some(s[2].on[0].node), d.parent(b));
    let w = windows_of(&d, top);
    assert_eq!((w.len(), w[0].max, w[0].min), (1, Some(600.0), None));
    assert_eq!((width_for(&s[0].media, 1440.0), width_for(&s[0].media, 390.0)), (600.0, 390.0));
    assert!(shown(&d, top).is_empty())
}

/// A reset makes no box before every element.
#[test]
fn a_reset_for_all_is_no_state() {
    let (d, _) = page("<style>*, *::before, *::after { box-sizing: border-box } a::after { content: \"x\"; }</style><b>One</b><a>Two</a>");
    assert!(shown(&d, one(&d, "b")).is_empty());
    assert_eq!(states_of(&d, one(&d, "a")).iter().map(|s| &*s.pseudo).collect::<Vec<_>>(), ["after"])
}

#[test]
fn a_state_is_added_changed_and_taken_away() {
    let (mut d, _) = page("<button>Buy now!</button><a>x</a>");
    let b = one(&d, "button");
    let hover = NewState::On("hover");
    assert!(add_state(&mut d, b, &hover, "color", "red"));
    assert_eq!((d.attr(b, name::CLASS), sheet(&d).as_str()), ("buy-now", "<style>\n.buy-now:hover { color: red !important }\n</style>"));
    let key = hover.of(b).key;
    assert_eq!((states_of(&d, b)[0].key == key, shown(&d, b)), (true, vec!["/hover/: color=red".into()]));
    assert!(set_value(&mut d, b, &key, "opacity", Some("0.8")) && set_value(&mut d, b, &key, "color", Some("blue")));
    for bad in ["blue }", "rgb(1", "\"</style>\"", "\"a", "x\\", "red !important", ""] {
        assert!(!set_value(&mut d, b, &key, "color", Some(bad)), "{bad}")
    }
    assert!(!set_value(&mut d, b, &key, "a:b", Some("1")));
    assert_eq!(shown(&d, b), ["/hover/: color=blue opacity=0.8"]);
    let window = |w: &str| NewState::Media(format!("(max-width: {w})"));
    // The narrower one comes last, whatever comes first here.
    assert!(add_state(&mut d, b, &window("600px"), "width", "100%") && add_state(&mut d, b, &window("900px"), "width", "50%"));
    assert_eq!(shown(&d, b), ["(max-width: 900px)//: width=50%", "(max-width: 600px)//: width=100%", "/hover/: color=blue opacity=0.8"]);
    assert!(add_state(&mut d, b, &NewState::Pseudo("after"), "color", "red"));
    assert!(shown(&d, b).contains(&"//after: content=\"\" color=red".into()));
    assert!(set_value(&mut d, b, &key, "color", None));
    remove_state(&mut d, b, &window("900px").of(b).key);
    remove_state(&mut d, b, &NewState::Pseudo("after").of(b).key);
    assert_eq!(sheet(&d), "<style>\n.buy-now:hover { opacity: 0.8 !important }\n@media (max-width: 600px) { .buy-now { width: 100% !important } }\n</style>");
    while d.undo().is_some() {}
    assert_eq!((sheet(&d).as_str(), has(&d, b, "class")), ("", false))
}

#[test]
fn a_rule_shared_with_others_is_kept_for_them() {
    let (mut d, _) = page("<style>.b:hover, a:hover, button:hover { color: red } .q:hover { color: red }</style><button class=b>1</button><a>2</a><i class=q>3</i><b class=q>4</b>");
    let b = one(&d, "button");
    let key = states_of(&d, b)[0].key.clone();
    remove_state(&mut d, b, &key);
    assert_eq!(shown(&d, b), Vec::<String>::new());
    assert_eq!(shown(&d, one(&d, "a")), ["/hover/: color=red"]);
    assert_eq!(states_of(&d, one(&d, "i"))[0].others, 1)
}

/// Agents write their rules in an `@scope` about the layer they came with, and so do imported pages.
#[test]
fn rules_in_a_scope_are_about_what_is_in_it() {
    let css = "<style>\n@scope ([data-kalka-id=\"s\"]) {\n:scope:hover > .b { color: red }\n@media (width >= 40rem) {\n:scope { gap: 1px }\n}\n}\n</style>";
    let (mut d, _) = page(&format!("<section data-kalka-id=s>{css}<p class=b>1</p></section><p class=b>2</p>"));
    let p = all(&d, "p");
    let s = one(&d, "section");
    assert_eq!((shown(&d, p[0]), shown(&d, p[1]).len()), (vec!["/hover/: color=red".into()], 0));
    let window = &states_of(&d, s)[0];
    assert_eq!((window.media[0].min, window.values.len()), (Some(640.0), 1));
    // What held only it goes with it, `>` in what is around being no end of anything.
    remove_state(&mut d, s, &window.key);
    assert_eq!(sheet(&d), "<style>\n@scope ([data-kalka-id=\"s\"]) {\n:scope:hover > .b { color: red }\n}\n</style>");
    let key = states_of(&d, p[0])[0].key.clone();
    remove_state(&mut d, p[0], &key);
    assert_eq!(sheet(&d), "<style>\n</style>");
}

#[test]
fn a_page_made_to_be_slow_does_not_hold_the_editor() {
    let deep = "<div class=x>".repeat(600);
    let rules = ".x .x .x .x .x .x .x .x .x .no .x:hover { color: red } .x > .x:hover { top: 0 }".repeat(50);
    let blocks = "@media print {".repeat(20_000);
    let (d, _) = page(&format!("<style>{rules}{blocks}</style>{deep}<p class=x>y</p>{}", "</div>".repeat(600)));
    let at = std::time::Instant::now();
    states_of(&d, one(&d, "p"));
    windows_of(&d, d.parent(one(&d, "p")).unwrap());
    assert!(at.elapsed().as_secs_f32() < 2.0, "{:?}", at.elapsed())
}

#[test]
fn names_css_would_read_otherwise_are_written_for_it() {
    let (mut d, _) = page("<style>.md\\:flex:hover, #\\31 a:active { color: red }</style><i class='md:flex'>1</i><b id=1a>2</b><s id='x.y'>3</s>");
    assert_eq!((shown(&d, one(&d, "i")).len(), shown(&d, one(&d, "b")).len()), (1, 1));
    for tag in ["b", "s"] {
        let id = one(&d, tag);
        assert!(add_state(&mut d, id, &NewState::On("focus-visible"), "color", "blue"));
        assert_eq!(shown(&d, id).last().unwrap(), "/focus-visible/: color=blue", "{}", sheet(&d))
    }
    assert!(!html(&d, one(&d, "s")).contains("class"))
}
