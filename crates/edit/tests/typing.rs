// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Typing without a window: letters are 10 wide and lines 20 high, 10 letters long.
mod eye;
use eye::*;
use kalka_canvas::Letters;
use kalka_doc::{Doc, Id};
use kalka_edit::*;
use kalka_gfx::Rect;

/// Eyes that also see the letters of the text.
struct Lines(Eyes, Vec<Letters>);
impl Sight for Lines {
    fn rect_of(&self, d: &Doc, id: Id) -> Option<Rect> {
        self.0.rect_of(d, id)
    }
    fn hits(&self, x: f32, y: f32, thin: f32) -> Vec<Id> {
        self.0.hits(x, y, thin)
    }
    fn boards(&self) -> Vec<(Id, Rect)> {
        self.0.boards()
    }
    fn layers_of(&self, b: Id) -> Vec<(Id, Rect)> {
        self.0.layers_of(b)
    }
    fn letters(&self) -> &[Letters] {
        &self.1
    }
}
fn lines(e: &Editor) -> Lines {
    let mut out = vec![];
    let mut line = |from: usize, to: usize| {
        let rect = Rect::new(0.0, out.len() as f32 * 20.0, (to - from) as f32 * 10.0, 20.0);
        out.push(Letters { from, to, rect, matrix: [1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0], xs: (0..=to - from).map(|i| i as f32 * 10.0).collect(), upright: false })
    };
    let all: Vec<char> = e.typing().map(|i| e.doc.text_of(i)).unwrap_or_default().chars().collect();
    let mut from = 0;
    for i in 0..=all.len() {
        if i == all.len() || all[i] == '\n' {
            line(from, i);
            from = i + 1
        } else if i - from == 10 {
            line(from, i);
            from = i
        }
    }
    Lines(eyes(e), out)
}
/// An artboard with one layer, being typed in, all its words chosen.
fn typing(html: &str) -> (Editor, Id) {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(&format!("<div style='position: relative; width: 400px; height: 300px'>{html}</div>"), body);
    d.start_history();
    let mut e = Editor::new(d);
    let board = e.doc.layers(body).next().unwrap();
    let id = e.doc.layers(board).next().unwrap();
    e.pick([id]);
    e.write();
    assert_eq!(e.typing(), Some(id));
    (e, id)
}
fn go(e: &mut Editor, to: Go, times: usize) {
    for _ in 0..times {
        let s = lines(e);
        e.go(&s, to, Reach::One, false)
    }
}
fn choose(e: &mut Editor, times: usize) {
    for _ in 0..times {
        let s = lines(e);
        e.go(&s, Go::Right, Reach::One, true)
    }
}
fn erase(e: &mut Editor, reach: Reach) {
    let s = lines(e);
    e.erase(true, reach, &s)
}
/// What a layer holds, without what the app writes on it.
fn inner(e: &Editor, id: Id) -> String {
    let html = e.doc.outer_html(id);
    html[html.find('>').unwrap() + 1..html.rfind('<').unwrap()].to_string()
}

#[test]
fn words_look_like_those_they_follow_or_replace() {
    let (mut e, id) = typing("<p>one <b>two</b> three</p>");
    go(&mut e, Go::Left, 1);
    go(&mut e, Go::Right, 7);
    e.type_words("!");
    assert_eq!(inner(&e, id), "one <b>two!</b> three");
    go(&mut e, Go::Left, 4);
    choose(&mut e, 6);
    assert_eq!(e.chosen_words(), "two! t");
    e.type_words("X");
    assert_eq!(inner(&e, id), "one <b>X</b>hree");
    // The element goes with its last letter.
    erase(&mut e, Reach::One);
    assert_eq!(inner(&e, id), "one hree");
    e.end_typing();
    assert_eq!(e.doc.steps(), 1);
    e.undo();
    assert_eq!(inner(&e, id), "one <b>two</b> three");
    assert_eq!(e.doc.attr(id, kalka_doc::name::STYLE), "");
}

#[test]
fn blanks_are_seen_while_they_are_typed() {
    let (mut e, id) = typing("<p>  one\n   two <br> three </p>");
    go(&mut e, Go::Right, 1);
    e.type_words("  ");
    assert_eq!(e.doc.text_of(id), "one twothree  ");
    assert_eq!(e.doc.style(id, "white-space"), "pre-wrap");
    erase(&mut e, Reach::One);
    erase(&mut e, Reach::One);
    assert_eq!(inner(&e, id), "one two<br>three");
    e.end_typing();
    // With a line break of its own, it would be read the same either way.
    let (mut e, id) = typing("<p>one</p>");
    go(&mut e, Go::Right, 1);
    e.type_words(" two");
    e.end_typing();
    assert_eq!((e.doc.text_of(id).as_str(), e.doc.style(id, "white-space")), ("one two", ""));
    e.write();
    go(&mut e, Go::Right, 1);
    e.type_words("\n");
    e.end_typing();
    assert_eq!((e.doc.text_of(id).as_str(), e.doc.style(id, "white-space")), ("one two\n", "pre-wrap"));
}

#[test]
fn keys_go_by_letters_words_and_lines() {
    let (mut e, _) = typing("<p>ab\u{301}c 👩‍👩‍👧 defg hij klm</p>");
    go(&mut e, Go::Left, 1);
    go(&mut e, Go::Right, 2);
    choose(&mut e, 1);
    assert_eq!(e.chosen_words(), "c", "an accent goes with its letter");
    go(&mut e, Go::Right, 2);
    choose(&mut e, 1);
    assert_eq!(e.chosen_words(), "👩‍👩‍👧");
    let (mut e, _) = typing("<p>0123456789abcdefghijxyz</p>");
    go(&mut e, Go::Left, 1);
    go(&mut e, Go::Right, 7);
    // It keeps its way along a shorter line.
    go(&mut e, Go::Down, 2);
    go(&mut e, Go::Up, 1);
    choose(&mut e, 1);
    assert_eq!(e.chosen_words(), "h");
    go(&mut e, Go::Start, 1);
    let s = lines(&e);
    e.go(&s, Go::End, Reach::One, true);
    assert_eq!(e.chosen_words(), "abcdefghij");
    // At the end of its line, not at the start of the next.
    go(&mut e, Go::End, 1);
    let (top, _) = e.caret(&lines(&e)).unwrap();
    assert_eq!((top.x, top.y), (100.0, 20.0));
    go(&mut e, Go::Up, 3);
    let s = lines(&e);
    e.go(&s, Go::Right, Reach::Word, true);
    assert_eq!(e.chosen_words(), "0123456789abcdefghijxyz");
}

#[test]
fn undo_goes_back_by_words_and_the_whole_is_one_step() {
    let (mut e, id) = typing("<p>one</p>");
    go(&mut e, Go::Right, 1);
    for c in [" ", "t", "w", "o", " ", "b", "i", "g"] {
        e.type_words(c)
    }
    e.undo();
    assert_eq!(e.doc.text_of(id), "one two ");
    e.redo();
    e.undo();
    e.undo();
    e.undo();
    e.undo();
    assert_eq!((e.doc.text_of(id).as_str(), e.typing()), ("one", Some(id)));
    e.type_words("s");
    assert_eq!(e.doc.text_of(id), "ones");
    e.end_typing();
    assert_eq!(e.doc.steps(), 1);
}

#[test]
fn letters_being_composed_give_way() {
    let (mut e, id) = typing("<p>a</p>");
    go(&mut e, Go::Right, 1);
    e.compose("ˆ");
    e.compose("ni");
    assert_eq!(e.doc.text_of(id), "ani");
    assert_eq!(e.composing_lines(&lines(&e)).len(), 1);
    e.compose("");
    e.type_words("你");
    assert_eq!(e.doc.text_of(id), "a你");
    e.compose("x");
    e.compose("");
    e.end_typing();
    e.undo();
    assert_eq!(e.doc.text_of(id), "a");
}

#[test]
fn a_text_left_empty_goes() {
    let (mut e, id) = typing("<p>a <b>b</b></p>");
    erase(&mut e, Reach::One);
    assert_eq!(e.doc.text_of(id), "");
    e.unpick();
    assert_eq!(e.doc.page_of(id), None);
    e.undo();
    assert_eq!(inner(&e, id), "a <b>b</b>");
}

#[test]
fn what_is_not_words_is_not_typed_in() {
    for html in ["<div><div>a</div></div>", "<div></div>", "<p>a <img src=x> b</p>", "<div>a <div>b</div></div>", "<div><span style='position: absolute'>a</span></div>"] {
        let mut d = Doc::new();
        d.add_page("Page 1");
        let body = d.pages()[0].body;
        d.read_nodes(html, body);
        let mut e = Editor::new(d);
        let id = e.doc.layers(body).next().unwrap();
        e.pick([id]);
        assert!(!e.can_write(), "{html}")
    }
}

#[test]
fn what_is_written_elsewhere_is_not_typed_in() {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes("<div data-kalka-given><p>Rye bread</p></div>", body);
    let mut e = Editor::new(d);
    let given = e.doc.layers(body).next().unwrap();
    let id = e.doc.layers(given).next().unwrap();
    e.pick([id]);
    assert!(e.is_given(id) && !e.can_write());
    e.write();
    assert!(e.typing().is_none())
}

#[test]
fn words_beside_an_icon_are_typed_in() {
    let said = "Buy now<svg width=\"16\"><path d=\"M0 0h9\"></path></svg>";
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(&format!("<div style='position: relative; width: 400px; height: 300px'><button>{said}</button></div>"), body);
    d.start_history();
    let mut e = Editor::new(d);
    let board = e.doc.layers(body).next().unwrap();
    let id = e.doc.layers(board).next().unwrap();
    let was = inner(&e, id);
    // Only looked at.
    e.pick([id]);
    assert!(e.can_write());
    e.write();
    e.end_typing();
    assert_eq!((inner(&e, id).as_str(), e.doc.steps(), e.picked()), (was.as_str(), 0, &[id][..]));
    // All is chosen: other words take the place of these, and the icon stays.
    e.write();
    for w in ["Add ", "to ", "cart"] {
        e.type_words(w)
    }
    e.end_typing();
    assert_eq!((inner(&e, id), e.doc.steps(), e.picked()), (was.replace("Buy now", "Add to cart"), 1, &[id][..]));
    e.undo();
    assert_eq!(inner(&e, id), was);
    // Taken back while it is typed, further than it goes.
    e.write();
    e.type_words("No ");
    for _ in 0..4 {
        e.undo();
    }
    e.end_typing();
    assert_eq!(inner(&e, id), was)
}

#[test]
fn a_part_of_the_words_takes_a_look_of_its_own() {
    let bare = |e: &Editor, id: Id| {
        let mut s = inner(e, id);
        while let Some(at) = s.find(" data-kalka-id=") {
            let end = at + s[at + 16..].find('"').unwrap() + 17;
            s.replace_range(at..end, "")
        }
        s
    };
    let (mut e, id) = typing("<p>one two three</p>");
    go(&mut e, Go::Left, 1);
    go(&mut e, Go::Right, 4);
    choose(&mut e, 3);
    assert!(!e.is_dressed(Dress::Bold));
    e.flip_dress(Dress::Bold);
    assert_eq!(bare(&e, id), "one <span style=\"font-weight: 700\">two</span> three");
    assert!(e.is_dressed(Dress::Bold) && e.chosen_words() == "two");
    // The next ones, bold too, are of the same element.
    go(&mut e, Go::Right, 1);
    choose(&mut e, 6);
    e.flip_dress(Dress::Bold);
    assert_eq!(bare(&e, id), "one <span style=\"font-weight: 700\">two three</span>");
    // All of them: the text says it, its parts nothing.
    e.choose_all_words();
    e.flip_dress(Dress::Bold);
    assert_eq!((bare(&e, id).as_str(), e.doc.style(id, "font-weight")), ("one two three", "700"));
    e.flip_dress(Dress::Bold);
    assert_eq!(e.doc.style(id, "font-weight"), "400");
    e.end_typing();
    e.undo();
    assert_eq!((inner(&e, id).as_str(), e.doc.attr(id, kalka_doc::name::STYLE)), ("one two three", ""));

    // A line is taken off a part of what it is under.
    let (mut e, id) = typing("<p>a <u>bcd</u></p>");
    go(&mut e, Go::Left, 1);
    go(&mut e, Go::Right, 3);
    choose(&mut e, 1);
    assert!(e.is_dressed(Dress::Underline));
    e.flip_dress(Dress::Underline);
    let line = |s: &str| format!("<span style=\"text-decoration-line: underline\">{s}</span>");
    assert_eq!(bare(&e, id), format!("a {}c{}", line("b"), line("d")));

    // With a caret alone, it is for the next words.
    let (mut e, id) = typing("<p>ab</p>");
    go(&mut e, Go::Left, 1);
    go(&mut e, Go::Right, 1);
    e.flip_dress(Dress::Italic);
    assert!(e.is_dressed(Dress::Italic));
    e.type_words("x");
    e.type_words("y");
    assert_eq!(bare(&e, id), "a<span style=\"font-style: italic\">xy</span>b");
    e.end_typing();
    // On the layer, without typing.
    assert!(!e.is_dressed(Dress::Italic));
    e.flip_dress(Dress::Italic);
    assert_eq!((bare(&e, id).as_str(), e.doc.style(id, "font-style")), ("axyb", "italic"));
}

// ---- lists and paragraphs

/// What the text holds, without the ids.
fn shape(e: &Editor, id: Id) -> String {
    let all = inner(e, id);
    let mut parts = all.split(" data-kalka-id=\"");
    let first = parts.next().unwrap_or_default().to_string();
    first + &parts.map(|p| p.split_once('"').map_or("", |p| p.1)).collect::<String>()
}
/// The same with only the tags.
fn tags(e: &Editor, id: Id) -> String {
    let all = shape(e, id);
    let mut parts = all.split('<');
    let first = parts.next().unwrap_or_default().to_string();
    let bare = |p: &str| p.split_once('>').map_or(String::new(), |(tag, words)| format!("<{}>{words}", tag.split(' ').next().unwrap_or_default()));
    first + &parts.map(bare).collect::<String>()
}
fn put_caret(e: &mut Editor, at: usize) {
    let s = lines(e);
    e.go(&s, Go::Up, Reach::All, false);
    for _ in 0..at {
        e.go(&s, Go::Right, Reach::One, false)
    }
}

#[test]
fn lines_become_items_and_words_again() {
    let (mut e, t) = typing("<div data-kalka-type=\"text\">One<br>two <b>bold</b></div>");
    let was = shape(&e, t);
    e.flip_list(List::Bullets);
    assert_eq!(tags(&e, t), "<ul><li>One</li><li>two <b>bold</b></li></ul>");
    assert!(e.is_list(List::Bullets) && !e.is_list(List::Numbers) && e.doc.is_text_layer(t));
    assert_eq!(e.chosen_words(), "One\ntwo bold");
    e.flip_list(List::Numbers);
    assert_eq!(tags(&e, t), "<ol><li>One</li><li>two <b>bold</b></li></ol>");
    e.flip_list(List::Numbers);
    assert!(!e.is_list(List::Numbers) && !shape(&e, t).contains("<li"));
    assert_eq!(e.chosen_words(), "One\ntwo bold");
    for _ in 0..3 {
        e.undo();
    }
    assert_eq!(shape(&e, t), was);
}
#[test]
fn a_line_break_in_bold_is_bold_on_both_sides() {
    let (mut e, t) = typing("<div data-kalka-type=\"text\" style=\"white-space: pre-wrap\">a <b>one\ntwo</b> z\n\nend</div>");
    e.flip_list(List::Bullets);
    assert_eq!(tags(&e, t), "<ul><li>a <b>one</b></li><li><b>two</b> z</li><li><br></li><li>end</li></ul>");
    assert_eq!(e.chosen_words(), "a one\ntwo z\n\nend");
}
#[test]
fn typing_goes_on_in_a_list() {
    let (mut e, t) = typing("<div data-kalka-type=\"text\">One<br>two</div>");
    e.flip_list(List::Bullets);
    put_caret(&mut e, 3);
    e.type_words("\n");
    assert_eq!(tags(&e, t), "<ul><li>One</li><li><br></li><li>two</li></ul>");
    e.type_words("half");
    assert_eq!(tags(&e, t), "<ul><li>One</li><li>half</li><li>two</li></ul>");
    // Deeper, then back.
    assert!(e.nest_items(true));
    assert_eq!(tags(&e, t), "<ul><li>One<ul><li>half</li></ul></li><li>two</li></ul>");
    e.type_words("!");
    assert_eq!(e.doc.text_of(t), "One\nhalf!\ntwo");
    let s = lines(&e);
    for _ in 0..5 {
        e.erase(true, Reach::One, &s)
    }
    assert_eq!(tags(&e, t), "<ul><li>One<ul><li><br></li></ul></li><li>two</li></ul>");
    // At its start, the item comes out one list at a time, then joins the line before.
    e.erase(true, Reach::One, &s);
    assert_eq!(tags(&e, t), "<ul><li>One</li><li><br></li><li>two</li></ul>");
    e.type_words("\n");
    assert_eq!(tags(&e, t), "<ul><li>One</li></ul><p><br></p><ul><li>two</li></ul>");
    e.erase(true, Reach::One, &s);
    assert_eq!(tags(&e, t), "<ul><li>One</li><li>two</li></ul>");
    e.erase(false, Reach::One, &s);
    assert_eq!(tags(&e, t), "<ul><li>Onetwo</li></ul>");
}
#[test]
fn what_is_chosen_across_items_goes_at_once() {
    let (mut e, t) = typing("<div data-kalka-type=\"text\"><p>Intro</p><ul><li>One<ol><li>deep</li></ol></li><li>two</li></ul><p>End</p></div>");
    assert_eq!(e.chosen_words(), "Intro\nOne\ndeep\ntwo\nEnd");
    put_caret(&mut e, 7);
    let s = lines(&e);
    for _ in 0..9 {
        e.go(&s, Go::Right, Reach::One, true)
    }
    assert_eq!(e.chosen_words(), "ne\ndeep\nt");
    e.type_words("-");
    assert_eq!(e.doc.text_of(t), "Intro\nO-wo\nEnd");
    assert_eq!(tags(&e, t), "<p>Intro</p><ul><li>O-wo</li></ul><p>End</p>");
    e.choose_all_words();
    e.type_words("all\nof it");
    assert_eq!(e.doc.text_of(t), "all\nof it");
}
#[test]
fn paragraphs_stand_apart_as_the_layer_says() {
    let (mut e, t) = typing("<div data-kalka-type=\"text\">One<br>two<br>three</div>");
    e.end_typing();
    let say = |e: &mut Editor, which: usize, to: f32| {
        e.doc.begin("Space");
        kalka_style::letters::set_paragraph(&mut e.doc, t, which, to);
        e.doc.commit()
    };
    say(&mut e, 0, 12.0);
    assert_eq!(shape(&e, t), "<p style=\"margin: 0 0 12px\">One</p><p style=\"margin: 0 0 12px\">two</p><p style=\"margin: 0\">three</p>");
    say(&mut e, 0, 20.0);
    assert!(shape(&e, t).starts_with("<p style=\"margin: 0 0 20px\">One</p>"));
    say(&mut e, 0, 0.0);
    assert_eq!(shape(&e, t), "One<br>two<br>three");
    say(&mut e, 1, 8.0);
    assert!(shape(&e, t).starts_with("<p style=\"margin: 0; text-indent: 8px\">One</p>"));
}
/// Random changes: the words are those a plain string would hold, and undo gives back what was.
#[test]
fn a_list_and_a_string_say_the_same_whatever_is_done() {
    let mut seed = 7u64;
    let mut roll = |n: usize| {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (seed >> 33) as usize % n.max(1)
    };
    for _ in 0..150 {
        let (mut e, t) = typing("<div data-kalka-type=\"text\" style=\"white-space: pre-wrap\">One <b>two\nthree</b> four\n\n<i>five</i>\nsix</div>");
        let start = shape(&e, t);
        let mut words: Vec<char> = e.chosen_words().chars().collect();
        for _ in 0..12 {
            let (a, b) = (roll(words.len() + 1), roll(words.len() + 1));
            let (a, b) = (a.min(b), a.max(b));
            put_caret(&mut e, a);
            let s = lines(&e);
            for _ in a..b {
                e.go(&s, Go::Right, Reach::One, true)
            }
            match roll(6) {
                0 => e.flip_list(List::Bullets),
                1 => e.flip_list(List::Numbers),
                2 => drop(e.nest_items(true)),
                3 => drop(e.nest_items(false)),
                n => {
                    // Alone at the start of an item, these would change the item.
                    let new = if n == 4 { "x\ny" } else { "zz" };
                    e.type_words(new);
                    words.splice(a..b, new.chars());
                }
            }
            e.choose_all_words();
            assert_eq!(e.chosen_words(), words.iter().collect::<String>(), "{}", shape(&e, t));
            assert!(e.doc.is_text_layer(t), "{}", shape(&e, t))
        }
        let end = shape(&e, t);
        e.end_typing();
        e.undo();
        assert_eq!(shape(&e, t), start);
        e.redo();
        assert_eq!(shape(&e, t), end)
    }
}

// ---- steps and links

#[test]
fn words_that_differ_grow_together() {
    let (mut e, t) = typing("<div data-kalka-type=\"text\" style=\"font-size: 16px\">One <span style=\"font-size: 24px\">two</span></div>");
    e.end_typing();
    e.step_words(Step::Size, true);
    assert_eq!((e.doc.style(t, "font-size"), shape(&e, t).as_str()), ("17px", "One <span style=\"font-size: 25px\">two</span>"));
    e.step_words(Step::Weight, true);
    e.step_words(Step::Weight, true);
    assert_eq!(e.doc.style(t, "font-weight"), "600");
    e.step_words(Step::Spacing, false);
    assert_eq!(e.doc.style(t, "letter-spacing"), "-0.1px");
    e.step_words(Step::LineHeight, true);
    assert_eq!(e.doc.style(t, "line-height"), "21px");
    e.align_words(1);
    assert_eq!(e.doc.style(t, "text-align"), "center");
    // Only the words chosen.
    e.write();
    put_caret(&mut e, 0);
    choose(&mut e, 3);
    e.step_words(Step::Size, true);
    assert_eq!(shape(&e, t), "<span style=\"font-size: 18px\">One</span> <span style=\"font-size: 25px\">two</span>")
}
#[test]
fn words_open_an_address_and_no_longer() {
    let (mut e, t) = typing("<div data-kalka-type=\"text\">Read <b>this</b> page</div>");
    let was = shape(&e, t);
    put_caret(&mut e, 5);
    assert!(!e.can_link());
    choose(&mut e, 9);
    e.set_link(Some("https://example.com"));
    assert_eq!(tags(&e, t), "Read <a><b>this</b> page</a>");
    assert_eq!(e.link().as_deref(), Some("https://example.com"));
    // A caret in it stands for all of it; what is typed after it is out of it.
    put_caret(&mut e, 14);
    e.type_words("!");
    assert_eq!(tags(&e, t), "Read <a><b>this</b> page</a>!");
    e.choose_all_words();
    assert!(e.can_link() && e.link().is_none());
    e.set_link(None);
    assert_eq!(shape(&e, t), was + "!");
}
#[test]
fn only_sites_mails_and_phones_are_addresses() {
    for (typed, whole) in [("example.com/a?b", "https://example.com/a?b"), (" http://a.b ", "http://a.b"), ("me@example.com", "mailto:me@example.com"), ("localhost:3000", "https://localhost:3000"), ("tel:+33", "tel:+33")] {
        assert_eq!(address_of(typed).as_deref(), Some(whole))
    }
    for no in ["", "hello", "javascript:alert(1)", "java\nscript:x", "JavaScript:a.b", "data:text/html,a.b", "file:///etc/a.b", "https://", "a b.com", "example.com:x"] {
        assert_eq!(address_of(no), None, "{no}")
    }
}

#[test]
fn tab_goes_from_cell_to_cell() {
    let (mut e, _) = typing("<p>Not a table</p><table><tbody><tr><td>One</td><td>Two</td></tr><tr><td><p>Three</p></td><td><img src=x.png></td></tr><tr><td>Four</td><td></td></tr></tbody></table>");
    assert!(!e.write_next_cell(false));
    let one = e.doc.walk(e.body()).find(|i| e.doc.node(*i).tag() == "td").unwrap();
    e.pick([one]);
    e.write();
    assert_eq!(e.chosen_words(), "One");
    let mut met = vec![];
    for back in [false, false, false, false, false, true, true] {
        assert!(e.write_next_cell(back));
        met.push(e.chosen_words())
    }
    // The one with a picture has no words; after the last there is nowhere to go.
    assert_eq!(met, ["Two", "Three", "Four", "", "", "Four", "Three"]);
    e.type_words("3");
    e.write_next_cell(true);
    e.end_typing();
    assert!(e.doc.can_undo());
    // One left empty stays a cell: the others would slide into its place.
    let cells = |e: &Editor| e.doc.walk(e.body()).filter(|i| e.doc.node(*i).tag() == "td").count();
    e.pick([one]);
    e.write();
    e.erase(true, Reach::One, &lines(&e).0);
    e.end_typing();
    assert_eq!((e.doc.text_of(one).as_str(), cells(&e)), ("", 6));
    // And it can be typed in again.
    e.pick([one]);
    e.write();
    e.type_words("1");
    e.end_typing();
    assert_eq!((e.doc.text_of(one).as_str(), cells(&e)), ("1", 6));
}
