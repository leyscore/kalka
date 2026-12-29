// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Renames every selected layer by a pattern, in the place of the layers, and shows the names it gives as it is
//! typed.
use crate::words::say;
use crate::{Kalka, aside, left, t};
use kalka_doc::{Doc, Id, name};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Field, Key, Mods, Press, Ui, bx, txt};
use regex_lite::{Captures, Regex};

#[derive(Default)]
pub struct State {
    open: bool,
    /// A regular expression; empty for the whole name.
    find: String,
    /// `$&` is what was found, `$1` its first group, `$n` counts up and `$N` down, as wide as written.
    with: String,
    /// The first number, as typed.
    start: Option<String>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Find(String),
    With(String),
    Start(String),
    /// Adds this at the end of the new name, whose field takes the keyboard back.
    Add(&'static str, u64),
    Done,
    Close,
}

impl State {
    pub fn is_open(&self) -> bool {
        self.open
    }
    pub fn open(&mut self) {
        self.open = true
    }
    fn is_empty(&self) -> bool {
        self.find.is_empty() && self.with.is_empty()
    }
    fn first(&self) -> i64 {
        self.start.as_ref().and_then(|s| s.trim().parse().ok()).unwrap_or(1)
    }
    /// The names the layers would have; none when the pattern is no regular expression.
    fn names(&self, d: &Doc, ids: &[Id]) -> Option<Vec<String>> {
        let find = self.pattern()?;
        Some((0..ids.len()).map(|i| self.name(d, &find, ids, i)).collect())
    }
    fn pattern(&self) -> Option<Regex> {
        Regex::new(if self.find.is_empty() { "^.*$" } else { &self.find }).ok()
    }
    /// The one of the layer at this place.
    fn name(&self, d: &Doc, find: &Regex, ids: &[Id], i: usize) -> String {
        let (n, count) = (i as i64, ids.len() as i64);
        let (up, down) = (self.first().saturating_add(n), self.first().saturating_add(count - 1 - n));
        let was = d.layer_name(ids[i]);
        let to = find.replace(&was, |c: &Captures| fill(&self.with, c, up, down)).trim().to_string();
        // A layer always has a name.
        if to.is_empty() { was } else { to }
    }
}

/// The new words, with their numbers and what was found.
fn fill(with: &str, found: &Captures, up: i64, down: i64) -> String {
    let mut out = String::new();
    let mut rest = with;
    while let Some(i) = rest.find('$') {
        out.push_str(&rest[..i]);
        rest = &rest[i + 1..];
        let Some(c) = rest.chars().next() else {
            out.push('$');
            break;
        };
        let wide = rest.chars().take_while(|x| *x == c).count();
        match c {
            'n' | 'N' => {
                let n = if c == 'n' { up } else { down };
                out.push_str(&format!("{n:0wide$}"));
                rest = &rest[wide..]
            }
            '&' | '0'..='9' => {
                out.push_str(found.get(c.to_digit(10).unwrap_or(0) as usize).map_or("", |m| m.as_str()));
                rest = &rest[1..]
            }
            '$' => {
                out.push('$');
                rest = &rest[1..]
            }
            _ => out.push('$'),
        }
    }
    out + rest
}

/// The selected layers, in the order of the list.
fn picked(k: &Kalka) -> Vec<Id> {
    let e = &k.now().edit;
    e.doc.in_order(e.body(), e.picked())
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Find(s) => k.rename.find = s,
        Msg::With(s) => k.rename.with = s,
        Msg::Start(s) => k.rename.start = Some(s),
        Msg::Add(s, field) => {
            k.rename.with.push_str(s);
            cx.focus(field)
        }
        Msg::Done => {
            let ids = picked(k);
            let names = k.rename.names(&k.now().edit.doc, &ids);
            let Some(names) = names.filter(|_| !k.rename.is_empty()) else { return };
            let d = &mut k.now_mut().edit.doc;
            d.begin("Rename selection");
            for (id, to) in ids.into_iter().zip(names) {
                if d.layer_name(id) != to {
                    d.set_attr(id, name::KALKA_NAME, &to)
                }
            }
            d.commit();
            k.rename = State::default()
        }
        Msg::Close => k.rename = State::default(),
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let msg = crate::Msg::Rename;
    let s = &k.rename;
    let d = &k.now().edit.doc;
    let ids = picked(k);
    let find = s.pattern();
    let why = if ids.is_empty() {
        Some(t("Select the layers to rename."))
    } else if find.is_none() {
        Some(t("Invalid regular expression"))
    } else if s.is_empty() {
        Some(t("Type a new name first."))
    } else {
        None
    };
    // One layer, or none, when the selection changed meanwhile.
    let name = if ids.len() > 1 { say("Rename {0} layers", &[&ids.len()]) } else { t("Rename").into() };
    let go = Press::new(t("Rename"), msg(Msg::Done)).off(why);
    let body = |ui: &mut Ui<'a, crate::Msg>| {
        let field = line(ui, "Rename to", &s.with, Field::new(txt(13.0)).auto(), Msg::With);
        ui.row("add", bx().gap(4.0), |ui| {
            for (words, what) in [("Name", "$&"), ("Number ↑", "$n"), ("Number ↓", "$N")] {
                ui.text_button(what, t(words), false, msg(Msg::Add(what, field)));
            }
        });
        let (up, down) = (s.with.contains("$n"), s.with.contains("$N"));
        if up || down {
            let words = if up { "Start ascending from" } else { "Stop descending at" };
            line(ui, words, s.start.as_deref().unwrap_or("1"), Field::new(txt(13.0)), Msg::Start);
        }
        line(ui, "Match", &s.find, Field::new(txt(13.0)).hint(t("The whole name")), Msg::Find);
        if find.is_none() {
            ui.text(t("Invalid regular expression"), txt(12.0).color(DANGER));
        }
        if ids.is_empty() {
            ui.text(t("Select the layers to rename."), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
            return;
        }
        ui.text(t("Preview"), txt(12.0).medium().color(INK_MUTED));
        // Only the names in sight are made: a selection may have thousands of layers.
        let new = find.as_ref().filter(|_| !s.is_empty());
        ui.list("names", bx().fill(), ids.len(), if new.is_some() { 42.0 } else { 28.0 }, None, |ui, i| {
            let was = d.layer_name(ids[i]);
            ui.row(i, bx().fill().mid().gap(8.0), |ui| {
                ui.icon(left::icon_of(d, ids[i]), 12.0, INK_MUTED);
                ui.col("words", bx().fill_w().gap(1.0), |ui| match new {
                    Some(find) => {
                        ui.text(s.name(d, find, &ids, i), txt(13.0).line(18.0).fill());
                        ui.text(was, txt(12.0).line(16.0).color(INK_FAINT).fill());
                    }
                    None => _ = ui.text(was, txt(13.0).fill()),
                });
            });
        });
    };
    aside::view(ui, &name, msg(Msg::Close), body, "", Some(go))
}

fn line(ui: &mut Ui<crate::Msg>, words: &'static str, value: &str, look: Field, f: fn(String) -> Msg) -> u64 {
    let mut id = 0;
    ui.col(words, bx().fill_w().gap(4.0), |ui| {
        ui.text(t(words), txt(12.0).medium().color(INK_MUTED));
        ui.row("box", bx().fill_w().h(28.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
            let on = |m| crate::Msg::Rename(m);
            id = ui.field("f", value, look.at(bx().fill())).on_text(move |s| on(f(s))).on_key(Key::Enter, Mods::NONE, on(Msg::Done)).on_key(Key::Esc, Mods::NONE, on(Msg::Close)).id();
        });
    });
    id
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pattern_gives_names_and_numbers() {
        let mut d = Doc::new();
        let ids: Vec<Id> = ["Card left", "Card", "Été"].into_iter().map(|n| {
            let i = d.create("div");
            d.set_attr(i, name::KALKA_NAME, n);
            i
        }).collect();
        let names = |find: &str, with: &str, start: &str| State { open: true, find: find.into(), with: with.into(), start: Some(start.into()) }.names(&d, &ids).map(|v| v.join("|"));
        assert_eq!(names("", "Row $nn", "9").unwrap(), "Row 09|Row 10|Row 11");
        assert_eq!(names("", "$N. $&", "1").unwrap(), "3. Card left|2. Card|1. Été");
        assert_eq!(names("(C)ard", "$1ell$$", "1").unwrap(), "Cell$ left|Cell$|Été");
        // A name is never left empty, and what is no pattern gives nothing.
        assert_eq!(names("^.*$", "", "1").unwrap(), "Card left|Card|Été");
        assert_eq!(names("(", "x", "1"), None)
    }
}
