// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Menus with menus inside, with the pointer and with the arrows.
use kalka_ui::*;

struct Demo {
    open: bool,
    did: Vec<&'static str>,
}
#[derive(Clone, Copy)]
enum Msg {
    Open,
    Close,
    Do(&'static str),
}
impl App for Demo {
    type Msg = Msg;
    fn view<'a>(&'a self, ui: &mut Ui<'a, Msg>) {
        ui.row("all", bx().fill().pad(10.0), |ui| {
            ui.row("button", bx().size(60.0, 24.0), |ui| {
                ui.text("Menu", txt(13.0));
                if self.open {
                    let deep = vec![Item::new("Deep one", Msg::Do("deep"))];
                    let file = vec![Item::new("New", Msg::Do("new")), Item::sub("More", deep), Item::new("Greyed", Msg::Do("greyed")).off(true)];
                    let edit = vec![Item::new("Undo", Msg::Do("undo"))];
                    ui.menu("menu", Float::Under(4.0), 160.0, vec![Item::sub("File", file), Item::LINE, Item::sub("Edit", edit), Item::new("Quit", Msg::Do("quit"))], Msg::Close)
                }
            })
            .on_click(Msg::Open);
        });
    }
    fn update(&mut self, m: Msg, _: &mut Cx) {
        match m {
            Msg::Open => self.open = true,
            Msg::Close => self.open = false,
            Msg::Do(s) => {
                self.did.push(s);
                self.open = false
            }
        }
    }
}
fn demo() -> Harness<Demo> {
    let mut h = Harness::new(Demo { open: false, did: vec![] }, 800.0, 500.0);
    h.click_text("Menu");
    h
}
fn point(h: &mut Harness<Demo>, words: &str) {
    let (x, y) = h.find(words).unwrap_or_else(|| panic!("{words}")).center();
    h.move_to(x, y)
}

#[test]
fn a_line_opens_its_menu_under_the_pointer() {
    let mut h = demo();
    assert!(h.sees("File") && !h.sees("New"));
    point(&mut h, "File");
    assert!(h.sees("New"));
    point(&mut h, "More");
    assert!(h.sees("New") && h.sees("Deep one"));
    h.click_text("Deep one");
    assert_eq!(h.app.did, ["deep"]);
    // It opens closed again.
    h.click_text("Menu");
    assert!(!h.sees("New"))
}

#[test]
fn crossing_another_line_leaves_the_menu_open_a_moment() {
    let mut h = demo();
    point(&mut h, "File");
    point(&mut h, "Edit");
    assert!(h.sees("New") && !h.sees("Undo"));
    h.wait(0.2);
    assert!(!h.sees("New") && h.sees("Undo"));
    point(&mut h, "Quit");
    h.wait(0.2);
    assert!(!h.sees("Undo"))
}

#[test]
fn what_is_greyed_does_nothing() {
    let mut h = demo();
    point(&mut h, "File");
    h.click_text("Greyed");
    assert!(h.app.did.is_empty() && h.app.open);
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.app.open)
}

#[test]
fn the_arrows_go_through_menus() {
    let mut h = demo();
    let key = |h: &mut Harness<Demo>, k| h.key(k, Mods::NONE);
    key(&mut h, Key::Down);
    key(&mut h, Key::Right);
    assert!(h.sees("New"));
    key(&mut h, Key::Down);
    key(&mut h, Key::Right);
    assert!(h.sees("Deep one"));
    key(&mut h, Key::Left);
    assert!(h.sees("New") && !h.sees("Deep one"));
    key(&mut h, Key::Left);
    assert!(!h.sees("New"));
    key(&mut h, Key::Up);
    key(&mut h, Key::Enter);
    assert_eq!(h.app.did, ["quit"])
}

// ---- long ones

/// A list of choices, with the one that is chosen.
struct Long {
    names: Vec<String>,
    open: bool,
    now: usize,
}
#[derive(Clone)]
enum Turn {
    Open(bool),
    Take(usize),
}
impl App for Long {
    type Msg = Turn;
    fn view<'a>(&'a self, ui: &mut Ui<'a, Turn>) {
        ui.row("all", bx().fill().pad(10.0), |ui| {
            ui.row("button", bx().size(60.0, 24.0), |ui| {
                ui.text("Menu", txt(13.0));
                if self.open {
                    let items = self.names.iter().enumerate().map(|(i, n)| Item::new(n.as_str(), Turn::Take(i)).on(i == self.now)).collect();
                    ui.menu("menu", Float::Under(4.0), 160.0, items, Turn::Open(false))
                }
            })
            .on_click(Turn::Open(true));
        });
    }
    fn update(&mut self, m: Turn, _: &mut Cx) {
        match m {
            Turn::Open(v) => self.open = v,
            Turn::Take(i) => (self.now, self.open) = (i, false),
        }
    }
}
fn long(count: usize, now: usize) -> Harness<Long> {
    let mut names: Vec<String> = (0..count).map(|i| format!("Line {i}")).collect();
    names[count - 2] = "Géorgien".into();
    let mut h = Harness::new(Long { names, open: false, now }, 800.0, 900.0);
    h.click_text("Menu");
    h.wait(0.3);
    h
}
fn top(h: &Harness<Long>, words: &str) -> f32 {
    h.find(words).unwrap_or_else(|| panic!("{words}")).y
}

#[test]
fn a_long_list_opens_on_the_chosen_one_and_is_looked_through() {
    let mut h = long(60, 30);
    // In the middle of twelve lines, under the field.
    let y = top(&h, "Line 30");
    assert!((180.0..300.0).contains(&y), "{y}");
    assert!(h.sees("Search"));
    h.type_text("geo");
    h.wait(0.3);
    assert!(h.sees("Géorgien") && !h.sees("Line 30") && top(&h, "Géorgien") < 110.0);
    h.key(Key::Enter, Mods::NONE);
    assert!(h.app.now == 58 && !h.app.open);
    // It opens again with nothing typed.
    h.click_text("Menu");
    h.wait(0.3);
    assert!(h.sees("Search") && h.sees("Géorgien") && h.sees("Line 59"));
    h.type_text("nothing");
    h.wait(0.3);
    assert!(h.sees("No results"));
    h.key(Key::Enter, Mods::NONE);
    assert!(h.app.open);
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.app.open && h.app.now == 58)
}

#[test]
fn the_arrows_bring_a_line_in_sight() {
    let mut h = long(60, 0);
    for _ in 0..20 {
        h.key(Key::Down, Mods::NONE)
    }
    h.wait(0.3);
    let y = top(&h, "Line 19");
    assert!((330.0..430.0).contains(&y), "{y}");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(h.app.now, 19)
}

#[test]
fn a_list_a_little_long_only_scrolls() {
    let h = long(16, 15);
    assert!(!h.sees("Search") && top(&h, "Line 15") < 390.0);
    // Short enough, it is seen whole.
    let h = long(12, 0);
    assert!(top(&h, "Line 11") - top(&h, "Line 0") == 11.0 * 28.0)
}

/// A button in a panel that clips, whose menu is larger than the panel.
struct Small(bool);
impl App for Small {
    type Msg = bool;
    fn view<'a>(&'a self, ui: &mut Ui<'a, bool>) {
        ui.col("panel", bx().size(100.0, 60.0).clip(), |ui| {
            ui.row("button", bx().size(60.0, 24.0), |ui| {
                ui.text("Menu", txt(13.0));
                if self.0 {
                    ui.popover("sheet", Float::Under(4.0), bx().size(300.0, 200.0), false, |ui| _ = ui.rect("far", bx().size(290.0, 190.0).bg(kalka_ui::theme::ACCENT)));
                }
            })
            .on_click(true);
        });
    }
    fn update(&mut self, m: bool, _: &mut Cx) {
        self.0 = m
    }
}
#[test]
fn a_menu_is_whole_while_its_button_still_gives_way() {
    let mut h = Harness::new(Small(false), 400.0, 300.0);
    h.moves();
    h.click_text("Menu");
    h.wait(0.08);
    let Some((w, _, p)) = h.pixels() else { return };
    let at = |x: usize, y: usize| p[(y * w as usize + x) * 4 + 2];
    // Far out of the panel, as near the button.
    assert!(at(20, 45) > 60 && at(250, 180) > 60, "{} {}", at(20, 45), at(250, 180))
}
