// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Words that are only read, chosen with the pointer and copied.
use kalka_ui::*;
use std::cell::RefCell;
use std::rc::Rc;

#[derive(Default)]
struct Page {
    clicked: usize,
    keys: usize,
    typed: String,
}
impl App for Page {
    type Msg = String;
    fn view<'a>(&'a self, ui: &mut Ui<'a, String>) {
        ui.col("all", bx().fill(), |ui| {
            ui.row("field", bx().fill_w().h(28.0), |ui| _ = ui.field("f", &self.typed, Field::new(txt(13.0)).hint("Name")).on_text(|s| s));
            ui.col("page", bx().fill_w().h(200.0).gap(8.0).scroll(), |ui| {
                ui.text("One two three", txt(13.0).line(20.0).wrap().fill());
                ui.row("a", bx().fill_w(), |ui| _ = ui.text("First", txt(13.0).line(20.0).fill()));
                ui.row("b", bx().fill_w(), |ui| _ = ui.text("Second", txt(13.0).line(20.0).fill()));
                ui.row("button", bx().h(20.0), |ui| _ = ui.text("Press", txt(13.0))).on_click(String::new());
                ui.text("Été fini", txt(13.0).line(20.0).wrap().fill());
                for i in 0..20 {
                    ui.text(format!("Line {i}"), txt(13.0).line(20.0).wrap().fill());
                }
            })
            .reads();
        });
    }
    fn update(&mut self, m: String, _: &mut Cx) {
        if m.is_empty() { self.clicked += 1 } else { self.typed = m }
    }
    fn key(&mut self, _: Key, _: Mods, _: bool, _: &mut Cx) {
        self.keys += 1
    }
}
struct Shared(Rc<RefCell<String>>);
impl Clipboard for Shared {
    fn read(&mut self) -> Option<String> {
        Some(self.0.borrow().clone())
    }
    fn write(&mut self, s: &str) {
        *self.0.borrow_mut() = s.into()
    }
}
fn page() -> (Harness<Page>, Rc<RefCell<String>>) {
    let copied = Rc::new(RefCell::new(String::new()));
    let mut h = Harness::new(Page::default(), 300.0, 260.0);
    h.host.set_clipboard(Box::new(Shared(copied.clone())));
    h.frame();
    (h, copied)
}
/// Where a text starts, and where it ends: they fill the line, so far on the right is past the end.
fn ends(h: &Harness<Page>, s: &str) -> ((f32, f32), (f32, f32)) {
    let r = h.find(s).unwrap();
    ((r.x, r.y + 10.0), (r.right() - 2.0, r.y + 10.0))
}
fn copy(h: &mut Harness<Page>, copied: &Rc<RefCell<String>>) -> String {
    copied.borrow_mut().clear();
    h.key(Key::Char('c'), Mods::CMD);
    copied.borrow().clone()
}

#[test]
fn words_are_chosen_from_one_text_to_another() {
    let (mut h, copied) = page();
    assert_eq!((copy(&mut h, &copied).as_str(), h.app.keys), ("", 1), "nothing is chosen: the key is the app's");
    let (from, to) = (ends(&h, "One two three").0, ends(&h, "Été fini").1);
    h.drag(from, to);
    // Lines of a list follow each other, paragraphs are apart, and a button is not words.
    assert_eq!(copy(&mut h, &copied), "One two three\n\nFirst\nSecond\n\nÉté fini");
    assert_eq!((h.app.clicked, h.app.keys), (0, 1));
    // The same from its end to its start.
    h.drag(to, from);
    assert_eq!(copy(&mut h, &copied), "One two three\n\nFirst\nSecond\n\nÉté fini");
    // A click chooses nothing any more, and a button is still pressed.
    h.click(from.0, from.1);
    assert_eq!(copy(&mut h, &copied), "");
    h.click_text("Press");
    assert_eq!(h.app.clicked, 1)
}
#[test]
fn a_word_a_paragraph_all_and_none() {
    let (mut h, copied) = page();
    let (from, to) = ends(&h, "One two three");
    h.double_click(from.0 + 3.0, from.1);
    assert_eq!(copy(&mut h, &copied), "One");
    h.double_click(from.0 + 3.0, from.1);
    h.event(Event::Down(Button::Left));
    h.event(Event::Up(Button::Left));
    assert_eq!(copy(&mut h, &copied), "One two three", "three clicks take the paragraph");
    h.wait(1.0);
    h.click(from.0, from.1);
    h.event(Event::Mods(Mods::SHIFT));
    // Further left than the bar that scrolls.
    h.click(to.0 - 20.0, to.1);
    h.event(Event::Mods(Mods::NONE));
    assert_eq!(copy(&mut h, &copied), "One two three", "shift goes on to there");
    h.key(Key::Char('a'), Mods::CMD);
    let all = copy(&mut h, &copied);
    assert!(all.starts_with("One two three\n\nFirst") && all.ends_with("Line 19"), "{all}");
    let keys = h.app.keys;
    h.key(Key::Esc, Mods::NONE);
    assert_eq!((copy(&mut h, &copied).as_str(), h.app.keys), ("", keys + 1));
    // A field that is written in has its own words.
    h.drag(from, to);
    h.click(20.0, 14.0);
    h.type_text("abc");
    h.key(Key::Char('a'), Mods::CMD);
    assert_eq!(copy(&mut h, &copied), "abc")
}
#[test]
fn it_scrolls_under_a_pointer_past_its_foot() {
    let (mut h, copied) = page();
    let from = ends(&h, "One two three").0;
    h.move_to(from.0, from.1);
    h.event(Event::Down(Button::Left));
    h.move_to(200.0, 100.0);
    h.move_to(280.0, 250.0);
    for _ in 0..200 {
        h.wait(0.03)
    }
    h.event(Event::Up(Button::Left));
    let all = copy(&mut h, &copied);
    assert!(all.starts_with("One") && all.ends_with("Line 19"), "{all}")
}
#[test]
fn the_pointer_says_what_can_be_chosen() {
    let (mut h, _) = page();
    let at = ends(&h, "First").0;
    h.move_to(at.0 + 3.0, at.1);
    h.frame();
    assert_eq!(h.host.cursor(), Cursor::Text);
    let r = h.find("Press").unwrap();
    h.move_to(r.x + 2.0, r.y + 4.0);
    h.frame();
    assert_ne!(h.host.cursor(), Cursor::Text)
}
