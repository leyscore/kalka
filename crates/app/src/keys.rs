// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Every shortcut, by family, under a drawn keyboard that picks among them. The list is made from the
//! table of commands: a command added there is here at once. The panel and the page of the settings show
//! the same.
use crate::settings::bricks::card;
use crate::commands::{self, Command, Entry, MENUS, TOOLS, parts};
use crate::words::say;
use crate::{Kalka, t};
use kalka_ui::theme::*;
use kalka_ui::{Field, Icon, Ink, Key, Mods, Ui, bx, txt};

type View<'u, 'a> = &'u mut Ui<'a, crate::Msg>;

#[derive(Default)]
pub struct State {
    /// The keys picked, as they are written in the table of commands.
    picked: Vec<String>,
    tab: usize,
    find: String,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Pick(&'static str),
    All,
    Tab(usize),
    Find(String),
}

pub fn update(k: &mut Kalka, m: Msg) {
    let s = &mut k.keys;
    match m {
        Msg::Pick(key) => match s.picked.iter().position(|p| p == key) {
            Some(i) => {
                s.picked.remove(i);
            }
            None => s.picked.push(key.into()),
        },
        Msg::All => s.picked.clear(),
        Msg::Tab(i) => s.tab = i,
        Msg::Find(f) => s.find = f,
    }
}

/// A command was asked for by its keys: its line gets a tick.
pub(crate) fn pressed(k: &mut Kalka, c: Command) {
    let Some(l) = commands::line_of(c) else {
        return;
    };
    if !k.own.prefs.used_keys.iter().any(|u| u == l.words) {
        k.own.prefs.set(|p| p.used_keys.push(l.words.into()))
    }
}

/// Keys pressed for real are picked on the keyboard, but Esc when nothing is.
pub fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    let s = &mut k.keys;
    if key == Key::Esc {
        let some = !s.picked.is_empty();
        s.picked.clear();
        return some;
    }
    let name = match key {
        Key::Char(c) => under(c).to_uppercase().to_string(),
        Key::Enter => "Enter".into(),
        Key::Tab => "Tab".into(),
        Key::Space => "Space".into(),
        Key::Backspace => "Backspace".into(),
        Key::Left => "Left".into(),
        Key::Right => "Right".into(),
        Key::Up => "Up".into(),
        Key::Down => "Down".into(),
        _ => return false,
    };
    let held = [(mods.cmd, "Mod"), (mods.ctrl, "Ctrl"), (mods.alt, "Alt"), (mods.shift, "Shift")];
    s.picked = held.into_iter().filter(|h| h.0).map(|h| h.1.into()).chain([name]).collect();
    true
}
/// What is written on the key of `Mod+Shift+?`: `/`.
fn on_key(part: &str) -> String {
    let mut c = part.chars();
    match (c.next(), c.next()) {
        (Some(c), None) => under(c).into(),
        _ => part.into(),
    }
}
/// The sign of the drawn key that writes this one with Shift.
fn under(c: char) -> char {
    const PAIRS: &str = "!1@2#3$4%5^6&7*8(9)0_-+={[}]|\\:;\"'<,>.?/~`";
    let p: Vec<char> = PAIRS.chars().collect();
    p.chunks_exact(2).find(|p| p[0] == c).map_or(c, |p| p[1])
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Family {
    Tools,
    View,
    Zoom,
    Text,
    Shape,
    Selection,
    Edit,
    Transform,
    Arrange,
    Components,
    File,
    Ai,
}
use Family::*;
const FAMILIES: [(Family, &str); 12] = [
    (Tools, "Tools"),
    (View, "View"),
    (Zoom, "Zoom"),
    (Text, "Text"),
    (Shape, "Shape"),
    (Selection, "Selection"),
    (Edit, "Edit"),
    (Transform, "Transform"),
    (Arrange, "Arrange"),
    (Components, "Components"),
    (File, "File"),
    (Ai, "AI"),
];
const TABS: [(&str, &[Family]); 7] = [
    ("All", &[Tools, View, Zoom, Text, Shape, Selection, Edit, Transform, Arrange, Components, File, Ai]),
    ("Tools", &[Tools]),
    ("View", &[View, Zoom]),
    ("Edit", &[Selection, Edit, Transform]),
    ("Arrange", &[Arrange, Components]),
    ("Text and shapes", &[Text, Shape]),
    ("File and AI", &[File, Ai]),
];

/// The family of a command: its menu's, but for a few that are better found elsewhere.
fn family_of(menu: &str, words: &str) -> Family {
    let starts = |s: &[&str]| s.iter().any(|s| words.starts_with(s));
    if starts(&["Zoom"]) {
        Zoom
    } else if starts(&["Select ", "Hide", "Show", "Lock", "Unlock"]) {
        Selection
    } else if starts(&["Flip", "Rotate"]) {
        Transform
    } else if words.contains("omponent") || words.contains("nstance") {
        Components
    } else {
        match menu {
            "File" => File,
            "Edit" => Edit,
            "View" => View,
            "Text" => Text,
            "Vector" => Shape,
            _ => Arrange,
        }
    }
}

struct Line {
    words: &'static str,
    family: Family,
    ways: Vec<&'static str>,
    used: bool,
}

/// What the canvas listens to by itself, without a command.
const ON_THE_CANVAS: &[(&str, Family, &[&str])] = &[
    ("Hand (hold)", Tools, &["Space"]),
    ("Deselect or leave", Selection, &["Esc"]),
    ("Nudge", Transform, &["Left", "Up", "Right", "Down"]),
    ("Nudge further", Transform, &["Shift+Left", "Shift+Up", "Shift+Right", "Shift+Down"]),
];

fn lines(k: &Kalka) -> Vec<Line> {
    let used = |w: &str| k.own.prefs.used_keys.iter().any(|u| u == w);
    fn under(menu: &str, entries: &'static [Entry], out: &mut Vec<(&'static commands::Line, Family)>) {
        for e in entries {
            match e {
                Entry::Do(l) => out.push((l, family_of(menu, l.words))),
                Entry::Rule => {}
                Entry::Sub(_, v) => under(menu, v, out),
            }
        }
    }
    let mut all: Vec<_> = TOOLS.iter().flat_map(|g| g.iter().map(|t| (&t.1, Tools))).collect();
    for (menu, entries) in MENUS {
        under(menu, entries, &mut all)
    }
    let made = |c| !commands::is_left_out(k.has_ai(), c) && !commands::is_switched_off(k, c);
    let mut v: Vec<Line> = all.into_iter().filter(|(l, _)| !l.keys.is_empty() && made(l.command)).map(|(l, family)| Line { words: l.words, family, ways: ways(l.keys).collect(), used: used(l.words) }).collect();
    v.extend(ON_THE_CANVAS.iter().map(|(words, family, ways)| Line { words, family: *family, ways: ways.to_vec(), used: false }));
    v
}
/// The ways worth showing: `Mod++` is `Mod+Shift+=`.
fn ways(keys: &str) -> impl Iterator<Item = &str> {
    keys.split(' ').filter(|w| !w.ends_with("++"))
}
/// This way to press takes all these keys.
fn takes(way: &str, picked: &[String]) -> bool {
    picked.iter().all(|p| parts(way).any(|k| k == p || on_key(k) == *p))
}

/// What is written on a key: a word, or an icon where the fonts have no sign.
fn cap(ui: View<'_, '_>, key: &str, ink: Ink) {
    let icon = match key {
        "Backspace" => Some(Icon::Backspace),
        "Left" => Some(Icon::ArrowLeft),
        "Right" => Some(Icon::ArrowRight),
        "Up" => Some(Icon::ArrowUp),
        "Down" => Some(Icon::ArrowDown),
        _ => None,
    };
    if let Some(i) = icon {
        ui.icon(i, 14.0, ink);
        return;
    }
    let mac = kalka_here::is_mac();
    let words = match key {
        "Mod" if mac => "Cmd",
        "Mod" => "Ctrl",
        "Alt" if mac => "Option",
        "PageUp" => "Page up",
        "PageDown" => "Page down",
        w => w,
    };
    ui.text(words, txt(13.0).medium().color(ink));
}
fn small_cap(ui: View<'_, '_>, n: usize, key: &str) {
    ui.row(n, bx().h(24.0).min_w(24.0).center().pad_xy(6.0, 0.0).round(6.0).bg(KEY).border(EDGE), |ui| cap(ui, key, INK));
}
/// A key that does something.
const KEY: Ink = Ink::new(0x424245, 0xfefefd);
const KEY_HOVER: Ink = Ink::new(0x4b4b4e, 0xf0f0ee);

/// The rows of the keyboard, each key with its width when a letter's is 1.
fn keyboard() -> [Vec<(&'static str, f32)>; 5] {
    let row = |first: (&'static str, f32), middle: &'static str, last: (&'static str, f32)| {
        let mut v = vec![first];
        v.extend(middle.split(' ').map(|k| (k, 1.0)));
        v.push(last);
        v
    };
    let arrows = [("Left", 1.0), ("Up", 1.0), ("Down", 1.0), ("Right", 1.0)];
    let bottom: &[(&str, f32)] =
        if kalka_here::is_mac() { &[("Ctrl", 1.4), ("Alt", 1.4), ("Mod", 1.6), ("Space", 5.7), ("Mod", 1.4)] } else { &[("Mod", 1.7), ("Alt", 1.5), ("Space", 6.8), ("Mod", 1.5)] };
    [
        row(("Esc", 1.0), "` 1 2 3 4 5 6 7 8 9 0 - =", ("Backspace", 1.5)),
        row(("Tab", 1.5), "Q W E R T Y U I O P [ ]", ("\\", 2.0)),
        row(("Caps", 1.8), "A S D F G H J K L ; '", ("Enter", 2.7)),
        row(("Shift", 2.3), "Z X C V B N M , . /", ("Shift", 3.2)),
        [bottom, &arrows].concat(),
    ]
}

/// The panel, over the document.
pub fn panel<'a>(k: &'a Kalka, ui: View<'_, 'a>) {
    let (w, h) = ui.window();
    let wide = 1024.0f32.min(w * 0.96);
    ui.dialog("keys", wide, crate::Msg::Pop(None), |ui| {
        ui.dialog_head(t("Keyboard shortcuts"), t("Shortcuts you have already used have a check mark."), crate::Msg::Pop(None));
        ui.col("body", bx().fill_w().h((h * 0.75 - 77.0).max(200.0)).scroll().pads(20.0, 4.0, 20.0, 20.0), |ui| view(k, ui, wide - 42.0));
    });
}

/// The keyboard, the families, then the commands, `wide` across.
pub fn view<'a>(k: &'a Kalka, ui: View<'_, 'a>, wide: f32) {
    let s = &k.keys;
    let find = s.find.trim().to_lowercase();
    let all = lines(k);
    let family = |f: Family| t(FAMILIES.iter().find(|x| x.0 == f).expect("listed").1);
    let near: Vec<&Line> =
        all.iter().filter(|l| TABS[s.tab].1.contains(&l.family) && (find.is_empty() || t(l.words).to_lowercase().contains(&find) || family(l.family).to_lowercase().contains(&find))).collect();
    let shown: Vec<&Line> = near.iter().copied().filter(|l| l.ways.iter().any(|w| takes(w, &s.picked))).collect();

    draw_keyboard(ui, s, &near, &shown);
    ui.row("tabs", bx().fill_w().mid().gap(4.0).pads(0.0, 20.0, 0.0, 0.0), |ui| {
        for (i, (words, _)) in TABS.iter().enumerate() {
            let is = i == s.tab;
            let b = bx().h(32.0).center().pad_xy(10.0, 0.0).round(6.0);
            ui.row(*words, if is { b.bg(PILL) } else { b.hover(FIELD) }, |ui| {
                ui.text(t(words), if is { txt(14.0).medium() } else { txt(14.0).color(INK_MUTED) });
            })
            .on_click(crate::Msg::Keys(Msg::Tab(i)));
        }
        ui.push();
        ui.row("find", bx().size(if wide > 760.0 { 224.0 } else { 140.0 }, 32.0).mid().pad_xy(12.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            ui.field("words", &s.find, Field::new(txt(14.0)).hint(t("Filter shortcuts")).at(bx().fill())).on_text(|s| crate::Msg::Keys(Msg::Find(s)));
        });
    });
    if shown.is_empty() {
        ui.row("none", bx().fill_w().h(120.0).center(), |ui| {
            ui.text(t("No shortcut matches this search."), txt(14.0).color(INK_MUTED));
        });
    }
    for (f, name) in FAMILIES {
        let rows: Vec<&&Line> = shown.iter().filter(|l| l.family == f).collect();
        if rows.is_empty() {
            continue;
        }
        ui.row(("family", name), bx().fill_w().gap(32.0).pads(0.0, 36.0, 0.0, 0.0), |ui| {
            ui.row("title", bx().w(168.0).h(20.0).mid().gap(6.0), |ui| {
                ui.text(t(name), txt(14.0).semibold());
                ui.text(rows.len().to_string(), txt(14.0).color(INK_MUTED));
            });
            ui.col("side", bx().fill_w(), |ui| {
                card(ui, "card", |ui| {
                    for (i, l) in rows.into_iter().enumerate() {
                        if i > 0 {
                            ui.hline()
                        }
                        line(ui, l)
                    }
                });
            });
        });
    }
}

fn line(ui: View<'_, '_>, l: &Line) {
    ui.row(l.words, bx().fill_w().h(47.0).mid().gap(8.0).pad_xy(16.0, 0.0), |ui| {
        ui.text(t(l.words).trim_end_matches('…'), txt(14.0));
        if l.used {
            ui.icon(Icon::Tick, 14.0, ACCENT_TEXT).tip(t("You have used it"), "");
        }
        ui.push();
        for (i, way) in l.ways.iter().enumerate() {
            if i > 0 {
                ui.text(t("or"), txt(13.0).color(INK_MUTED));
            }
            ui.row(("way", i), bx().gap(4.0), |ui| parts(way).enumerate().for_each(|(n, key)| small_cap(ui, n, key)));
        }
    });
}

fn draw_keyboard(ui: View<'_, '_>, s: &State, near: &[&Line], shown: &[&Line]) {
    // Those of a command of this list, and those that go with what is picked.
    let has = |v: &[&Line], key: &str, picked: &[String]| v.iter().flat_map(|l| &l.ways).any(|w| takes(w, picked) && takes(w, &[key.to_string()]));
    ui.col("keyboard", bx().fill_w().gap(6.0).bg(CARD).border(LINE).round(16.0).pad(13.0), |ui| {
        for (n, keys) in keyboard().into_iter().enumerate() {
            ui.row(n, bx().fill_w().h(40.0).gap(6.0), |ui| {
                for (i, (key, share)) in keys.into_iter().enumerate() {
                    let picked = s.picked.iter().any(|p| p == key);
                    let with = !s.picked.is_empty() && has(shown, key, &s.picked);
                    let free = !picked && !with && !has(near, key, &[]);
                    let b = bx().share(share).fill_h().center().round(8.0);
                    let (b, ink) = if picked {
                        (b.bg(ACCENT).border(ACCENT).hover(ACCENT_HOVER), Ink::WHITE)
                    } else if with {
                        (b.bg(ACCENT_SOFT).border(ACCENT), INK)
                    } else if free {
                        (b.border(LINE), INK_OFF)
                    } else {
                        (b.bg(KEY).border(EDGE).hover(KEY_HOVER).shadow(1.0, 1.0, 0.18), INK)
                    };
                    let k = ui.row(i, b, |ui| cap(ui, key, ink));
                    if !free {
                        k.on_click(crate::Msg::Keys(Msg::Pick(key)));
                    }
                }
            });
        }
        ui.row("line", bx().fill_w().pads(0.0, 4.0, 0.0, 0.0), |ui| ui.hline());
        ui.row("foot", bx().fill_w().h(34.0).mid().gap(8.0), |ui| {
            let quiet = txt(13.0).color(INK_MUTED);
            if s.picked.is_empty() {
                ui.text(t("Press a key or click one to see what it does."), quiet);
                return;
            }
            s.picked.iter().enumerate().for_each(|(i, p)| small_cap(ui, i, p));
            ui.text(if shown.len() == 1 { t("1 shortcut").into() } else { say("{0} shortcuts", &[&shown.len()]) }, quiet);
            ui.push();
            ui.text_button("all", t("Show everything"), false, crate::Msg::Keys(Msg::All));
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_way_takes_the_keys_picked() {
        let k = |s: &str| -> Vec<String> { s.split(' ').map(Into::into).collect() };
        assert!(takes("Mod+Shift+Z", &k("Shift")) && takes("Mod+Shift+Z", &k("Z Mod")) && takes("Mod+Shift+Z", &[]));
        assert!(!takes("Mod+Z", &k("Mod Shift")));
        assert!(takes("Mod++", &k("=")));
        assert_eq!([under('!'), under('?'), under('a')], ['1', '/', 'a']);
    }

    #[test]
    fn every_key_of_a_command_is_on_the_keyboard() {
        let keys: Vec<&str> = keyboard().concat().iter().map(|k| k.0).collect();
        for l in commands::lines() {
            for p in l.keys.split(' ').flat_map(parts).filter(|p| !["Delete", "PageUp", "PageDown"].contains(p)) {
                assert!(keys.contains(&on_key(p).as_str()), "{p} of {}", l.words)
            }
        }
    }
}
