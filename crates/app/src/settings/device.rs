// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Activity: what the app counted and noted on this computer, and which one it is.
use crate::bell::Tone;
use super::bricks::{HANGS, agent_face, creature, drop, field, fold, hint, icon_word, line_button, part, part_with, row, row_of, switch};
use super::brain_marks::{has_mark, library};
use super::links::entry;
use super::msg;
use crate::shell::Pop;
use crate::{Kalka, t, words::say};
use kalka_prefs::{Day, Event};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Icon, Item, Rect, Ui, bx, title, txt};
use std::path::Path;

type View<'u, 'a> = &'u mut Ui<'a, crate::Msg>;

/// How many events may be kept: one of these, or any number typed between the two last ones.
const KEPT: [u32; 3] = [100, 500, 1000];
const FEWEST: u32 = 50;
const MOST: u32 = 20_000;
/// The events shown at first, and added by Show more.
const SHOWN: usize = 20;

pub struct State {
    /// Of the usage page.
    days: usize,
    /// All that was noted is shown, not only the last problems.
    diary: bool,
    bad_only: bool,
    kind: Option<String>,
    shown: usize,
    /// The event whose detail is shown, by its place.
    event: Option<usize>,
    /// The number of events is typed rather than picked.
    typed: bool,
    wrong: bool,
    offset: i64,
}
impl Default for State {
    fn default() -> State {
        State { days: 30, diary: false, bad_only: false, kind: None, shown: SHOWN, event: None, typed: false, wrong: false, offset: kalka_sys::clock_offset() }
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    Days(usize),
    /// Goes to the chat, or to the field of Home.
    Begin,
    Diary,
    BadOnly(bool),
    Kind(Option<String>),
    Event(usize),
    More,
    /// None: another number, to type.
    Keep(Option<u32>),
    KeepTyped(String),
    Copy,
    Save,
    Clear,
}
fn on(m: Msg) -> super::Msg {
    super::Msg::Device(m)
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let s = &mut k.settings.device;
    match m {
        Msg::Days(d) => s.days = d,
        Msg::Begin => {
            k.settings.close();
            if !k.is_home() {
                k.panel = Some(crate::rail::Panel::Agent)
            }
        }
        Msg::Diary => (s.diary, s.event, s.shown) = (!s.diary, None, SHOWN),
        Msg::BadOnly(b) => (s.bad_only, s.event, s.shown) = (b, None, SHOWN),
        Msg::Kind(kind) => {
            (s.kind, s.event, s.shown) = (kind, None, SHOWN);
            k.pop = None
        }
        Msg::Event(i) => s.event = (s.event != Some(i)).then_some(i),
        Msg::More => s.shown += SHOWN,
        Msg::Keep(n) => {
            (s.typed, s.wrong) = (n.is_none(), false);
            k.pop = None;
            if let Some(n) = n {
                keep(k, n)
            }
        }
        Msg::KeepTyped(n) => match n.trim().parse() {
            Ok(n) if (FEWEST..=MOST).contains(&n) => {
                s.wrong = false;
                keep(k, n)
            }
            _ => s.wrong = true,
        },
        Msg::Copy => {
            cx.copy(&k.own.diary.export(crate::VERSION));
            k.say_so(Tone::Done, t("Copied. You can paste them in a message to us.").into())
        }
        Msg::Save => k.ask_diary(),
        Msg::Clear => {
            k.pop = None;
            s.event = None;
            k.own.diary.clear();
            k.own.usage.clear()
        }
    }
}
fn keep(k: &mut Kalka, n: u32) {
    k.settings.device.event = None;
    k.own.prefs.set(|p| p.events_kept = n);
    k.own.diary.keep(n as usize)
}

/// Writes the diary where the person said.
pub fn save_diary(k: &mut Kalka, to: &Path) {
    match kalka_here::fs::write(to, k.own.diary.export(crate::VERSION)) {
        Ok(()) => k.say_so(Tone::Done, t("The file is saved.").into()),
        Err(e) => k.say_so(Tone::Wrong, format!("{} {}", t("The diagnostics could not be saved."), crate::words::why(&e.to_string()))),
    }
}

// ---- usage

/// `1234567` is `1.2M`.
pub(crate) fn short(n: i64) -> String {
    let cut = |v: f64, unit: &str| {
        if v < 10.0 { format!("{:.1}{unit}", (v * 10.0).floor() / 10.0) } else { format!("{}{unit}", v as i64) }
    };
    match n {
        ..1000 => n.to_string(),
        1000..1_000_000 => cut(n as f64 / 1e3, "K"),
        1_000_000..1_000_000_000 => cut(n as f64 / 1e6, "M"),
        _ => cut(n as f64 / 1e9, "B"),
    }
}
pub(crate) fn price(v: f32) -> String {
    if v > 0.0 && v < 0.01 { "< $0.01".into() } else { format!("${v:.2}") }
}

pub fn view<'a>(k: &'a Kalka, ui: View<'_, 'a>, now: i64) {
    if k.has_ai() {
        usage(k, ui, now)
    }
    health(k, ui);
    crate::renew::view(k, ui);
    fold(ui, k, |ui| more(k, ui))
}

fn usage<'a>(k: &'a Kalka, ui: View<'_, 'a>, now: i64) {
    let s = &k.settings.device;
    let quiet = txt(13.0).color(INK_MUTED).line(18.0);
    let days = k.own.usage.days(s.days, now, s.offset);
    let mut all = Day::default();
    for d in &days {
        all.replies += d.replies;
        all.tokens += d.tokens;
        all.cached += d.cached;
        all.cost = all.cost.into_iter().chain(d.cost).reduce(|a, b| a + b)
    }
    let counts = k.own.prefs.keep_usage;
    // Nothing at all yet, rather than nothing in these days.
    let new = k.own.usage.agents(30, now, s.offset).is_empty();
    let period = |ui: &mut Ui<'a, crate::Msg>| {
        if new || !counts {
            return;
        }
        ui.row("days", bx(), |ui| {
            ui.segments("strip", |ui| {
                for (d, words) in [(1, "Today"), (7, "7 days"), (30, "30 days")] {
                    ui.segment(d, t(words), s.days == d, msg(on(Msg::Days(d))));
                }
            });
        });
    };
    part_with(ui, "What the AI used", "", period, |ui| {
        if !counts {
            return empty(ui, "Nothing is counted for now", "The count of replies, tokens and cost is off.", "Count again", super::Msg::Flip(|p| &mut p.keep_usage));
        }
        if new {
            return empty(ui, "Nothing yet", "Ask your agent for a first screen: what it used is drawn here, day after day.", "Talk to the agent", on(Msg::Begin));
        }
        ui.row("sums", bx().fill_w().gap(32.0).pads(HANGS, 4.0, HANGS, 20.0), |ui| {
            let none = || t("Not reported").to_string();
            // Another period: the numbers run to theirs, and stop exactly there.
            let mut runs = |key: &str, to: f32| ui.ease((key, "runs"), to, COUNTS);
            let cost = all.cost.map(|c| runs("cost", c));
            let mut whole = |key: &str, to: i64| match runs(key, to as f32) {
                now if now == to as f32 => to,
                now => now as i64,
            };
            let (replies, tokens, cached) = (whole("replies", all.replies as i64), whole("tokens", all.tokens), whole("cached", all.cached));
            ui.col("cost", bx().fill_w().gap(2.0), |ui| {
                ui.text(cost.map_or_else(none, price), txt(40.0).face(kalka_ui::Face::Display).line(46.0));
                ui.text(t("Estimated from the prices the makers publish"), quiet.fill());
            });
            let each = if all.replies > 0 { say("{0} per reply", &[&short(all.tokens / all.replies)]) } else { String::new() };
            let sums = [
                ("Replies", replies.to_string(), each),
                ("Tokens", short(tokens), t("Read and written").into()),
                ("From the cache", if all.cached > 0 { short(cached) } else { none() }, t("Billed for less").into()),
            ];
            for (name, value, about) in sums {
                ui.col(name, bx().gap(1.0), |ui| {
                    ui.text(t(name), quiet);
                    ui.text(value, txt(16.0).semibold().line(24.0));
                    ui.text(about, txt(12.0).color(INK_MUTED).line(17.0));
                });
            }
        });
        if s.days > 1 {
            chart(ui, days);
            ui.space(12.0)
        }
        if all.replies == 0 {
            ui.row("none", bx().pad_xy(HANGS, 0.0), |ui| _ = ui.text(t("Nothing in these days."), quiet));
        }
        for (i, (name, d)) in k.own.usage.agents(s.days, now, s.offset).into_iter().enumerate() {
            // "Claude Code" has the mark of Claude.
            let mark = name.split_whitespace().next().unwrap_or_default().to_lowercase();
            let face = |ui: &mut Ui<'a, crate::Msg>| if has_mark(&mark) { library(ui, &mark, 40.0) } else { agent_face(ui, 0, 40.0) };
            let tokens = short(d.tokens);
            let words = if d.replies == 1 { say("1 reply, {0} tokens", &[&tokens]) } else { say("{0} replies, {1} tokens", &[&d.replies, &tokens]) };
            let cost = |ui: &mut Ui<'a, crate::Msg>| match d.cost {
                Some(c) => _ = ui.text(price(c), txt(14.0).medium()),
                None => _ = ui.text(t("Cost not reported"), quiet),
            };
            entry(ui, &format!("agent {i}"), face, name, &words, None, false, cost, None)
        }
    })
}

/// The place of the chart before there is one: its days wait, and what fills them is one press away.
fn empty<'a>(ui: View<'_, 'a>, name: &'static str, about: &'static str, go: &'static str, m: super::Msg) {
    ui.stack("empty", bx().fill_w().h(220.0).center(), |ui| {
        ui.paint("days", bx().fill(), |p, r| {
            // No number: a shape that says what will be there.
            const TALL: [f32; 30] = [0.2, 0.35, 0.3, 0.5, 0.42, 0.25, 0.15, 0.4, 0.55, 0.7, 0.6, 0.45, 0.3, 0.2, 0.5, 0.65, 0.8, 0.72, 0.6, 0.35, 0.25, 0.55, 0.7, 0.9, 0.8, 0.62, 0.4, 0.3, 0.6, 0.75];
            let w = (r.w - HANGS * 2.0) / TALL.len() as f32;
            for (i, tall) in TALL.into_iter().enumerate() {
                let h = r.h * 0.8 * tall;
                p.round(Rect::new(r.x + HANGS + i as f32 * w + 2.0, r.bottom() - h, w - 4.0, h), 3.0, FIELD)
            }
        });
        ui.col("words", bx().w(340.0).mid().gap(4.0).pad_xy(20.0, 18.0).round(16.0).bg(PAGE), |ui| {
            creature(ui, 0, 40.0, true);
            ui.space(6.0);
            ui.text(t(name), txt(15.0).semibold().line(20.0));
            ui.row("about", bx().fill_w(), |ui| _ = ui.text(t(about), txt(13.0).color(INK_MUTED).line(18.0).wrap().center().fill()));
            ui.space(8.0);
            ui.text_button("go", t(go), true, msg(m));
        });
    });
}

/// How long the numbers run when the period changes.
const COUNTS: f32 = 0.4;
/// How long a bar grows, and how much later than the first the last one starts.
const GROWS: f32 = 0.36;
const FOLLOWS: f32 = 0.2;

/// The tokens of each day, as bars.
fn chart(ui: View<'_, '_>, days: Vec<Day>) {
    let most = days.iter().map(|d| d.tokens).max().unwrap_or(0);
    let count = days.len();
    // They grow one after the other, the oldest first.
    let grown = ui.comes(("grown", count), GROWS + FOLLOWS);
    let time = (1.0 - (1.0 - grown).cbrt()) * (GROWS + FOLLOWS);
    ui.col("chart", bx().fill_w().gap(6.0).pad_xy(HANGS, 0.0), |ui| {
        ui.row("bars", bx().fill_w().h(148.0), |ui| {
            for (i, d) in days.into_iter().enumerate() {
                let tip = if d.tokens > 0 { say("{0} tokens", &[&short(d.tokens)]) } else { String::new() };
                let late = FOLLOWS * i as f32 / count as f32;
                let part = 1.0 - (1.0 - ((time - late) / GROWS).clamp(0.0, 1.0)).powi(3);
                ui.stack(i, bx().fill(), |ui| {
                    let hot = ui.hot();
                    ui.paint("bar", bx().fill(), move |p, r| {
                        let gap = (r.w * 0.25).min(6.0);
                        let h = if d.tokens > 0 { (r.h * d.tokens as f32 / most as f32 * part).max(4.0) } else { 2.0 };
                        let ink = if d.tokens == 0 { PILL } else if hot || i + 1 == count { ACCENT } else { ACCENT.fade(0.45) };
                        p.round(Rect::new(r.x + gap / 2.0, r.bottom() - h, r.w - gap, h), (r.w * 0.2).min(4.0).min(h / 2.0), ink)
                    });
                })
                .tip(tip, "");
            }
        });
        ui.row("ends", bx().fill_w(), |ui| {
            let quiet = txt(12.0).color(INK_MUTED).line(18.0);
            ui.text(say("{0} days ago", &[&(count - 1)]), quiet);
            ui.push();
            ui.text(say("Tokens per day, {0} at most", &[&short(most)]), quiet);
            ui.push();
            ui.text(t("Today"), quiet);
        });
    });
}

// ---- how the app is doing

/// How many problems are said before the diary is opened.
const FIRST: usize = 3;

fn health<'a>(k: &'a Kalka, ui: View<'_, 'a>) {
    let (s, list) = (&k.settings.device, k.own.diary.list());
    part(ui, "The app", "", |ui| {
        let bad = list.iter().filter(|e| e.bad).count();
        let words = match bad {
            _ if !k.own.prefs.keep_events => t("The app notes nothing for now").to_string(),
            0 => t("All is well").into(),
            1 => t("1 problem noted").into(),
            n => say("{0} problems noted", &[&n]),
        };
        let about = t("When something goes wrong, this helps us find out why. It stays on this computer, and holds none of your designs, messages, passwords or keys.");
        ui.row("state", bx().fill_w().mid().gap(12.0).pads(HANGS, 4.0, HANGS, 12.0), |ui| {
            ui.row("sign", bx().size(40.0, 40.0).center().round(20.0).bg(if bad > 0 { DANGER_SOFT } else { WORKS.fade(0.16) }), |ui| {
                ui.icon(if bad > 0 { Icon::Alert } else { Icon::Tick }, 18.0, if bad > 0 { DANGER } else { WORKS });
            });
            ui.col("words", bx().fill_w().gap(1.0), |ui| {
                ui.text(words, txt(14.0).medium().line(20.0).fill());
                ui.text(about, txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
            });
            if !list.is_empty() {
                line_button(ui, "diary", if s.diary { "Close the diary" } else { "See the diary" }, on(Msg::Diary));
            }
        });
        if s.diary && !list.is_empty() {
            return diary(k, ui);
        }
        for (i, e) in list.iter().enumerate().rev().filter(|e| e.1.bad).take(FIRST) {
            event(ui, i, e, s.event == Some(i))
        }
    });
}

fn diary<'a>(k: &'a Kalka, ui: View<'_, 'a>) {
    let (s, list) = (&k.settings.device, k.own.diary.list());
    let quiet = txt(13.0).color(INK_MUTED).line(18.0);
    ui.row("filters", bx().fill_w().mid().pads(HANGS, 0.0, HANGS, 8.0), |ui| {
        ui.row("level", bx(), |ui| {
            ui.segments("strip", |ui| {
                for (bad, words) in [(false, "All"), (true, "Errors and warnings")] {
                    ui.segment(words, t(words), s.bad_only == bad, msg(on(Msg::BadOnly(bad))));
                }
            });
        });
        ui.push();
        drop(ui, k, "kinds", s.kind.as_deref().unwrap_or(t("All categories")), 160.0, || {
            let mut kinds: Vec<&str> = list.iter().map(|e| &*e.kind).collect();
            kinds.sort();
            kinds.dedup();
            let mut v = vec![Item::new(t("All categories"), msg(on(Msg::Kind(None)))).on(s.kind.is_none())];
            v.extend(kinds.iter().map(|n| Item::new(*n, msg(on(Msg::Kind(Some((*n).into()))))).on(s.kind.as_deref() == Some(n))));
            v
        });
    });
    let found: Vec<(usize, &Event)> = list.iter().enumerate().rev().filter(|(_, e)| (!s.bad_only || e.bad) && s.kind.as_ref().is_none_or(|n| *n == e.kind)).collect();
    if found.is_empty() {
        ui.row("none", bx().pad_xy(HANGS, 8.0), |ui| _ = ui.text(t("Nothing matches these choices."), quiet));
    }
    for (i, e) in found.iter().take(s.shown) {
        event(ui, *i, e, s.event == Some(*i))
    }
    ui.row("foot", bx().fill_w().h(28.0).mid().gap(20.0).pads(HANGS, 8.0, HANGS, 0.0), |ui| {
        if found.len() > s.shown {
            ui.text(format!("{} / {}", s.shown, found.len()), quiet);
            line_button(ui, "more", "Show more", on(Msg::More));
        }
        ui.push();
        icon_word(ui, Icon::Copy, "Copy diagnostics", INK, msg(on(Msg::Copy)));
        icon_word(ui, Icon::Download, "Save diagnostics…", INK, msg(on(Msg::Save)))
    });
}

/// What is noted and counted, how much of it, and how it all goes away.
fn more<'a>(k: &'a Kalka, ui: View<'_, 'a>) {
    let (s, p, list) = (&k.settings.device, &k.own.prefs, k.own.diary.list());
    if k.has_ai() {
        switch(ui, "Usage history", "Counts the replies of the AI, their tokens and their cost.", p.keep_usage, super::Msg::Flip(|p| &mut p.keep_usage))
    }
    switch(ui, "Local diagnostics", "Notes what happens in the app.", p.keep_events, super::Msg::Flip(|p| &mut p.keep_events));
    row(ui, "Diagnostics retention", "Beyond this, the oldest go first.", |ui| {
        let typed = s.typed || !KEPT.contains(&p.events_kept);
        ui.row("most", bx().mid().gap(8.0), |ui| {
            if typed {
                field(ui, "typed", &p.events_kept.to_string(), hint(""), 88.0, |n| on(Msg::KeepTyped(n)), false);
            }
            let shown = if typed { t("Custom…").into() } else { p.events_kept.to_string() };
            drop(ui, k, "events", &shown, 0.0, || {
                let mut v: Vec<_> = KEPT.iter().map(|n| Item::new(n.to_string(), msg(on(Msg::Keep(Some(*n))))).on(!typed && p.events_kept == *n)).collect();
                v.push(Item::new(t("Custom…"), msg(on(Msg::Keep(None)))).on(typed));
                v
            });
        });
    });
    if s.wrong {
        ui.row("wrong", bx().pads(HANGS, 0.0, 0.0, 8.0), |ui| {
            ui.text(say("Type a whole number from {0} to {1}.", &[&FEWEST, &MOST]), txt(13.0).color(DANGER).line(18.0));
        });
    }
    let size = k.own.diary.bytes().div_ceil(1024);
    let kept = if list.len() == 1 { say("1 event, {0} KB", &[&size]) } else { say("{0} events, {1} KB", &[&list.len(), &size]) };
    row_of(ui, t("What is kept here"), &kept, |ui| icon_word(ui, Icon::Trash, "Clear all", DANGER, super::pop(k, "clear")));
    if k.pop == Some(Pop::Setting("clear")) {
        ui.dialog("clear", 400.0, crate::Msg::Pop(None), |ui| {
            ui.col("in", bx().fill_w().gap(8.0).pad(20.0), |ui| {
                ui.text(t("Clear the diagnostics?"), title());
                ui.text(t("Everything noted and counted so far goes away, for good."), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
                ui.row("buttons", bx().fill_w().gap(8.0).pads(0.0, 12.0, 0.0, 0.0), |ui| {
                    ui.push();
                    ui.text_button("no", t("Cancel"), false, crate::Msg::Pop(None));
                    ui.text_button("yes", t("Delete"), true, msg(on(Msg::Clear)));
                });
            });
        })
    }
}

/// Something noted. Its detail says which of several alike it is, such as whose reply.
fn event(ui: View<'_, '_>, i: usize, e: &Event, open: bool) {
    let quiet = txt(13.0).color(INK_MUTED).line(18.0);
    ui.col(("event", i), bx().fill_w().round(10.0).hover(HOVER), |ui| {
        ui.row("line", bx().fill_w().h(36.0).mid().gap(10.0).pad_xy(HANGS, 0.0), |ui| {
            ui.icon(if e.bad { Icon::Alert } else { Icon::Tick }, 14.0, if e.bad { DANGER } else { INK_FAINT });
            ui.text(e.label.clone(), txt(13.0).medium());
            ui.text(if open { "" } else { e.detail.as_str() }, quiet.fill());
            ui.text(crate::when::moment(e.at), quiet);
        });
        if open {
            ui.col("detail", bx().fill_w().gap(4.0).pads(HANGS + 24.0, 0.0, HANGS, 12.0), |ui| {
                ui.text(e.kind.clone(), quiet);
                if !e.detail.is_empty() {
                    ui.text(e.detail.clone(), quiet.wrap().fill());
                }
            });
        }
    })
    .on_click(msg(on(Msg::Event(i))));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_are_short() {
        assert_eq!([0, 999, 1000, 9_990, 12_345, 999_999, 1_250_000, 3_000_000_000].map(short), ["0", "999", "1.0K", "9.9K", "12K", "999K", "1.2M", "3.0B"]);
        assert_eq!([0.0, 0.004, 1.5].map(price), ["$0.00", "< $0.01", "$1.50"]);
    }
}
