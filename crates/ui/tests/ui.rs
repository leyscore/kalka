// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_ui::theme::*;
use kalka_ui::*;

#[derive(Clone, Debug, PartialEq)]
enum Msg {
    Open,
    Close,
    Pick(&'static str),
    Name(String),
    Named(String),
    X(Edit),
    Row(usize),
    Toggle,
    Dragged(f32),
    Dropped(f32),
}

struct Demo {
    open: bool,
    picked: &'static str,
    name: String,
    x: f32,
    from: f32,
    on: bool,
    show: Option<(usize, u64)>,
    log: Vec<Msg>,
    keys: Vec<Key>,
}

impl App for Demo {
    type Msg = Msg;
    fn view<'a>(&'a self, ui: &mut Ui<'a, Msg>) {
        ui.row("all", bx().fill().bg(PANEL), |ui| {
            ui.list("rows", bx().w(160.0).fill_h().pad_xy(6.0, 0.0), 10_000, 28.0, self.show, |ui, i| {
                ui.row(i, bx().fill_w().h(28.0).mid().gap(6.0).pad_xy(6.0, 0.0).round(6.0).hover(HOVER), |ui| {
                    ui.icon(Icon::Frame, 14.0, INK_MUTED);
                    ui.text(format!("Layer {i} with a long name"), txt(13.0).fill());
                })
                .on_click(Msg::Row(i));
            })
            .on_drag(|p| (p.act == Act::Up).then_some(Msg::Dropped(p.dy)));
            ui.vline();
            ui.col("side", bx().fill().pad(12.0).gap(8.0), |ui| {
                ui.row("title", bx().fill_w().mid(), |ui| {
                    ui.text("Position", title());
                    ui.push();
                    ui.icon_button("more", Icon::More, 24.0, self.open, Msg::Open).tip("More", "⌘M");
                    if self.open {
                        ui.menu("menu", Float::UnderRight(4.0), 180.0, vec![Item::new("Copy", Msg::Pick("copy")).icon(Icon::Copy).keys("⌘C"), Item::LINE, Item::new("Paste", Msg::Pick("paste")).off(true), Item::new("Delete", Msg::Pick("delete")).danger()], Msg::Close);
                    }
                });
                ui.row("xy", bx().fill_w().gap(8.0), |ui| {
                    ui.value("x", &format!("{}", self.x), Look { label: "X", ..Look::default() }, Msg::X);
                    ui.value("y", "88", Look { label: "Y", unit: "px", ..Look::default() }, Msg::X);
                });
                ui.row("name", bx().fill_w().h(28.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(FIELD), |ui| {
                    ui.field("f", &self.name, Field::new(txt(13.0)).hint("Name")).on_text(Msg::Name).on_commit(Msg::Named);
                });
                ui.segments("seg", |ui| {
                    ui.segment("a", "Fill", true, Msg::Toggle);
                    ui.segment("b", "Hug", false, Msg::Toggle);
                });
                ui.check("clip", "Clip content", self.on, Msg::Toggle);
                ui.toggle("t", self.on, Msg::Toggle);
                ui.text("An agent can read over, translate or make other sizes as soon as a frame is ready.", txt(13.0).color(INK_MUTED).line(20.0).wrap().fill());
                ui.row("buttons", bx().gap(8.0), |ui| {
                    ui.text_button("s", "Share", true, Msg::Toggle);
                    ui.text_button("c", "Cancel", false, Msg::Toggle);
                });
                ui.rect("pad", bx().fill()).on_drag(|p| (p.act == Act::Up).then_some(Msg::Dragged(p.dx)));
            });
        });
    }
    fn update(&mut self, m: Msg, _: &mut Cx) {
        self.log.push(m.clone());
        match m {
            Msg::Open => self.open = !self.open,
            Msg::Close => self.open = false,
            Msg::Pick(p) => (self.picked, self.open) = (p, false),
            Msg::Name(s) => self.name = s,
            Msg::Toggle => self.on = !self.on,
            Msg::X(Edit::Step(by)) => self.x += by,
            Msg::X(Edit::Done(s)) => self.x = s.parse().unwrap_or(self.x),
            Msg::X(Edit::Scrub(d, end)) => {
                self.x = self.from + d;
                if end {
                    self.from = self.x
                }
            }
            _ => {}
        }
    }
    fn key(&mut self, key: Key, _: Mods, _: bool, _: &mut Cx) {
        self.keys.push(key)
    }
}

fn demo() -> Harness<Demo> {
    Harness::new(Demo { open: false, picked: "", name: String::new(), x: 32.0, from: 32.0, on: false, show: None, log: vec![], keys: vec![] }, 480.0, 360.0)
}

#[test]
fn a_menu_opens_picks_and_closes() {
    let mut h = demo();
    h.click(455.0, 24.0);
    assert!(h.app.open);
    h.click_text("Paste");
    assert_eq!(h.app.picked, "", "what is off does nothing");
    h.click_text("Copy");
    assert_eq!((h.app.picked, h.app.open), ("copy", false));
    h.click(455.0, 24.0);
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.app.open);
    h.click(455.0, 24.0);
    // The press that closes a menu does nothing else.
    h.click_text("Clip content");
    assert_eq!((h.app.open, h.app.on), (false, false));
}

#[test]
fn a_long_list_only_declares_what_shows() {
    let mut h = demo();
    assert!(h.host.node_count() < 150, "{}", h.host.node_count());
    h.move_to(50.0, 100.0);
    h.event(Event::Wheel { dx: 0.0, dy: -28_000.0, smooth: true });
    h.click(50.0, 10.0);
    assert_eq!(h.app.log.last(), Some(&Msg::Row(1000)));
    h.app.show = Some((5000, 1));
    h.frame();
    assert!(h.sees("Layer 5000 with a long name"));
    h.app.show = Some((3, 2));
    h.frame();
    h.click(50.0, 10.0);
    assert_eq!(h.app.log.last(), Some(&Msg::Row(3)));
}

#[test]
fn a_number_is_typed_stepped_and_dragged() {
    let mut h = demo();
    h.click_text("32");
    h.type_text("100");
    assert_eq!(h.app.x, 32.0, "nothing changes before Enter");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(h.app.x, 100.0);
    h.click_text("100");
    h.key(Key::Up, Mods::SHIFT);
    assert_eq!(h.app.x, 110.0);
    h.key(Key::Esc, Mods::NONE);
    h.app.from = 110.0;
    let r = h.find("X").unwrap();
    h.drag(r.center(), (r.center().0 + 25.0, r.center().1));
    assert_eq!(h.app.x, 135.0);
}

#[test]
fn leaving_a_field_keeps_what_was_typed() {
    let mut h = demo();
    h.click_text("Name");
    h.type_text("Hero é");
    assert_eq!(h.app.name, "Hero é");
    h.key(Key::Char('d'), Mods::NONE);
    assert!(h.app.keys.is_empty(), "a letter typed is no shortcut");
    h.click_text("Position");
    assert_eq!(h.app.log.last(), Some(&Msg::Named("Hero é".into())));
    h.key(Key::Char('d'), Mods::NONE);
    assert_eq!(h.app.keys, [Key::Char('d')]);
}

#[test]
fn a_drag_goes_on_outside() {
    let mut h = demo();
    h.drag((300.0, 340.0), (20.0, 20.0));
    assert_eq!(h.app.log, [Msg::Dragged(-280.0)]);
}

#[test]
fn words_wrap_and_are_cut() {
    let mut h = demo();
    let r = h.find("An agent can read over, translate or make other sizes as soon as a frame is ready.").unwrap();
    assert_eq!(r.h, 40.0);
    h.scale = 2.0;
    h.app.open = true;
    h.move_to(50.0, 100.0);
    if let Ok(p) = std::env::var("KALKA_SHOT") {
        h.click_text("88");
        h.app.open = true;
        h.shot(&format!("{p}-dark.png"));
    }
}

#[test]
fn a_list_scrolls_under_a_drag_that_stays_at_its_edge() {
    let mut h = demo();
    let bottom = 595.0;
    h.move_to(60.0, 40.0);
    h.event(Event::Down(Button::Left));
    h.move_to(60.0, 300.0);
    h.move_to(60.0, bottom);
    assert!(h.sees("Layer 0 with a long name"));
    for _ in 0..200 {
        h.wait(0.016)
    }
    // The row that was pressed is far above by now, and the drag still ends.
    assert!(!h.sees("Layer 1 with a long name"));
    h.event(Event::Up(Button::Left));
    assert_eq!(h.app.log.last(), Some(&Msg::Dropped(bottom - 40.0)));
}

#[test]
fn what_is_added_is_seen_coming_and_what_was_there_is_not() {
    struct List(Vec<u8>, u8);
    impl App for List {
        type Msg = ();
        fn view<'a>(&'a self, ui: &mut Ui<'a, ()>) {
            ui.about(self.1, |ui| {
                ui.col("all", bx().fill(), |ui| {
                    for i in &self.0 {
                        ui.rect(i, bx().size(20.0, 20.0).bg(Ink::WHITE).enter(Enter::From(0.0, 0.0, 0.0)));
                    }
                });
            })
        }
        fn update(&mut self, _: (), _: &mut Cx) {}
    }
    let mut h = Harness::new(List(vec![], 0), 40.0, 80.0);
    if !h.open_gpu() {
        return;
    }
    h.moves();
    h.frame();
    let full = |h: &mut Harness<List>, i: usize| {
        let (w, _, p) = h.pixels().unwrap();
        p[(w as usize * (i * 20 + 10) + 10) * 4] == 255
    };
    h.app.0.push(0);
    h.wait(1.0 / 60.0);
    assert!(!full(&mut h, 0));
    h.wait(1.0);
    assert!(full(&mut h, 0));
    // Another list is there at once.
    (h.app.0, h.app.1) = (vec![1, 2], 1);
    h.wait(1.0 / 60.0);
    assert!(full(&mut h, 0) && full(&mut h, 1))
}

/// Two sheets that slide, a list, and two controls side by side that say what they are.
struct Room {
    right: bool,
}
impl App for Room {
    type Msg = ();
    fn view<'a>(&'a self, ui: &mut Ui<'a, ()>) {
        ui.col("all", bx().fill(), |ui| {
            let to = if self.right { 1.0 } else { -1.0 };
            ui.row(("side", self.right), bx().size(100.0, 40.0).bg(if self.right { Ink::WHITE } else { Ink::same(0xff0000ff) }).clip().enter(Enter::Side(to)), |_| {});
            ui.row("two", bx().h(20.0), |ui| {
                ui.rect("a", bx().size(20.0, 20.0)).tip("first", "");
                ui.rect("b", bx().size(20.0, 20.0)).tip("second", "");
            });
            ui.col("list", bx().size(100.0, 60.0).scroll(), |ui| {
                for i in 0..20 {
                    ui.row(i, bx().h(20.0), |ui| _ = ui.text(format!("line {i}"), txt(12.0)));
                }
            });
        });
    }
    fn update(&mut self, _: (), _: &mut Cx) {}
}
fn room() -> Option<Harness<Room>> {
    let mut h = Harness::new(Room { right: false }, 100.0, 160.0);
    h.open_gpu().then(|| {
        h.moves();
        h.frame();
        h
    })
}
fn at(h: &mut Harness<Room>, x: usize, y: usize) -> [u8; 3] {
    let (w, _, p) = h.pixels().unwrap();
    let i = (y * w as usize + x) * 4;
    [p[i], p[i + 1], p[i + 2]]
}

#[test]
fn a_sheet_pushes_the_one_beside_it() {
    let Some(mut h) = room() else { return };
    let (red, white) = ([255, 0, 0], [255, 255, 255]);
    assert_eq!(at(&mut h, 98, 20), red, "alone, it is there at once");
    h.app.right = true;
    h.wait(1.0 / 60.0);
    assert_eq!(at(&mut h, 98, 20), red);
    h.wait(0.1);
    assert_eq!((at(&mut h, 2, 20), at(&mut h, 98, 20)), (red, white), "both are seen on their way");
    h.wait(0.5);
    assert_eq!(at(&mut h, 2, 20), white);
    // And back, from the other side.
    h.app.right = false;
    h.wait(1.0 / 60.0);
    h.wait(0.1);
    assert_eq!((at(&mut h, 2, 20), at(&mut h, 98, 20)), (red, white))
}

#[test]
fn a_notch_of_the_wheel_glides_and_two_fingers_do_not() {
    let Some(mut h) = room() else { return };
    let top = |h: &Harness<Room>| h.find("line 3").map(|r| r.y);
    h.move_to(50.0, 100.0);
    h.event(Event::Wheel { dx: 0.0, dy: -20.0, smooth: true });
    let was = top(&h).unwrap();
    h.event(Event::Wheel { dx: 0.0, dy: -20.0, smooth: false });
    h.wait(1.0 / 60.0);
    let way = top(&h).unwrap();
    assert!(way < was && way > was - 20.0, "{was} {way}");
    // Two notches add up.
    h.event(Event::Wheel { dx: 0.0, dy: -10.0, smooth: false });
    (0..60).for_each(|_| h.wait(1.0 / 60.0));
    assert_eq!(h.find("line 4").unwrap().y, was + 20.0 - 30.0)
}

#[test]
fn the_words_of_the_next_control_come_at_once() {
    let Some(mut h) = room() else { return };
    // The ground of the words, under the first control and under the second.
    let shows = |h: &mut Harness<Room>| at(h, 30, 70) != [0, 0, 0];
    h.move_to(10.0, 50.0);
    h.wait(0.2);
    assert!(!shows(&mut h));
    h.wait(0.5);
    h.wait(0.2);
    assert!(shows(&mut h));
    h.move_to(30.0, 50.0);
    assert!(shows(&mut h), "no second wait");
    h.move_to(90.0, 50.0);
    h.wait(0.2);
    assert!(!shows(&mut h));
    h.wait(0.5);
    h.move_to(10.0, 50.0);
    assert!(!shows(&mut h), "it was too long ago")
}

/// Words on a ground, in both themes.
struct Lamp {
    light: bool,
}
impl App for Lamp {
    type Msg = ();
    fn is_light(&self, _: bool) -> bool {
        self.light
    }
    fn view<'a>(&'a self, ui: &mut Ui<'a, ()>) {
        ui.row("ground", bx().fill().bg(Ink::new(0x000000, 0xffffff)), |ui| {
            ui.rect("word", bx().size(20.0, 20.0).bg(Ink::new(0xffffff, 0x000000)));
        });
    }
    fn update(&mut self, _: (), _: &mut Cx) {}
}

#[test]
fn a_theme_turns_and_its_words_are_always_seen() {
    let mut h = Harness::new(Lamp { light: false }, 40.0, 20.0);
    if !h.open_gpu() {
        return;
    }
    let seen = |h: &mut Harness<Lamp>| {
        let (_, _, p) = h.pixels().unwrap();
        (p[10 * 4] as i32, p[30 * 4] as i32)
    };
    h.moves();
    h.frame();
    assert_eq!(seen(&mut h), (255, 0));
    h.app.light = true;
    h.wait(1.0 / 60.0);
    let mut grounds = vec![];
    for _ in 0..30 {
        let (word, ground) = seen(&mut h);
        assert!((word - ground).abs() >= 60, "{word} on {ground}");
        grounds.push(ground);
        h.wait(1.0 / 60.0)
    }
    assert!(grounds.is_sorted() && grounds.iter().any(|g| (1..255).contains(g)));
    assert_eq!(seen(&mut h), (0, 255))
}
