// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the Code panel shows.
use super::*;
use crate::ghost::{self, Ghost};
use crate::t;
use kalka_jsx::Ink as Part;
use kalka_ui::theme::*;
use kalka_ui::{Align, Cursor, Field, Float, Icon, Ink, Item, Painter, Rect, Txt, Ui, bx, sheet, txt};

const MONO: Txt = txt(SIZE).mono().line(ROW);
const GOOD: Ink = Ink::new(0x6fcf8a, 0x1f7a3d);

fn ink_of(p: Part) -> Ink {
    match p {
        Part::Keyword => Ink::new(0xc4a7e7, 0x7c3aed),
        Part::Tag => Ink::new(0x82aaff, 0x2f5bea),
        Part::Text => Ink::new(0xa3d9a5, 0x1f7a3d),
        Part::Number => Ink::new(0xe5bc8b, 0xa1540a),
        Part::Comment => INK_FAINT,
        Part::Soft => INK_MUTED,
    }
}

type U<'a> = Ui<'a, crate::Msg>;

pub fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let source = k.source();
    if !k.now().edit.picked().is_empty() {
        crate::people::for_developers(k, ui)
    }
    ui.row("head", bx().fill_w().h(44.0).mid().gap(6.0).pads(10.0, 0.0, 10.0, 0.0), |ui| {
        let open = k.pop == Some(crate::Pop::Code);
        ui.stack("source", bx().fill_w().h(28.0), |ui| {
            ui.choice("v", source.label(), msg(Msg::Menu(!open)));
            if open {
                let items = Source::ALL.map(|s| Item::new(s.label(), msg(Msg::Source(s))).on(s == source));
                ui.menu("menu", Float::Under(4.0), 180.0, items.into(), msg(Msg::Menu(false)))
            }
        });
        if source == Source::Jsx && k.has_ai() {
            ui.small_button("guide", Icon::Book, false, msg(Msg::Guide)).tip(t("Copy the guide for AI agents"), "");
        }
    });
    ui.hline();
    let s = &k.code;
    if k.now().edit.picked().is_empty() && !s.drafting && !s.live.typed {
        return nothing(ui, source);
    }
    if s.too_many {
        ui.row("many", bx().fill().center().pad(24.0), |ui| {
            ui.text(t("Too many layers to show as Design JSX. Select fewer."), txt(12.0).color(INK_MUTED).wrap().center());
        });
        return;
    }
    paper(s, ui, source == Source::Jsx, msg);
    if let Went::Failed(why) = &s.live.went {
        ui.col("why", bx().fill_w().pad_xy(12.0, 8.0).bg(DANGER_SOFT), |ui| {
            ui.text(why.as_str(), txt(12.0).line(17.0).color(DANGER).wrap().fill());
        });
    }
    ui.hline();
    ui.row("foot", bx().fill_w().h(40.0).mid().gap(4.0).pads(12.0, 0.0, 8.0, 0.0), |ui| {
        let (words, good) = state_of(k);
        let ink = match good {
            None => INK_MUTED,
            Some(true) => GOOD,
            Some(false) => DANGER,
        };
        ui.text(t(words), txt(12.0).color(ink).fill());
        if s.live.typed && source == Source::Jsx {
            button(ui, Icon::Undo, "Reset", Msg::Reset)
        }
        button(ui, Icon::Copy, "Copy", Msg::Copy)
    });
}
fn button(ui: &mut U, icon: Icon, words: &'static str, m: Msg) {
    ui.row(words, bx().h(24.0).mid().gap(5.0).pad_xy(7.0, 0.0).round(6.0).hover(FIELD), |ui| {
        ui.icon(icon, 12.0, INK_LABEL);
        ui.text(t(words), txt(12.0).medium().color(INK_LABEL));
    })
    .on_click(msg(m));
}
/// Nothing is picked.
fn nothing(ui: &mut U, source: Source) {
    let more = match source {
        Source::Jsx => "You can also write Design JSX here to draw new layers on the page.",
        Source::Tailwind => "What you select is turned into Tailwind JSX.",
        Source::Html => "HTML and CSS are generated for the selected layers.",
    };
    ghost::view(ui, Ghost::Code, t("The code of a layer shows once you select it"), t(more), |ui| {
        if source == Source::Jsx {
            ui.row("write", bx().gap(8.0), |ui| {
                ui.text_button("component", t("New component"), false, msg(Msg::Draft(true)));
                ui.text_button("draft", t("Write JSX"), false, msg(Msg::Draft(false)));
            });
        }
    });
}

/// The lines of a code, and the search under them. `to` says who hears what is done there.
pub fn paper<'a>(s: &'a State, ui: &mut U<'a>, writes: bool, to: fn(Msg) -> crate::Msg) {
    code(s, ui, to);
    if s.search.open {
        search(s, ui, writes, to)
    }
}
fn code<'a>(s: &'a State, ui: &mut U<'a>, msg: fn(Msg) -> crate::Msg) {
    ui.stack("code", bx().fill(), |ui| {
        let id = ui.id_of("lines");
        ui.watch(id);
        let scrolled = ui.scrolled("lines");
        let was = ui.was_at(id).unwrap_or_default();
        // Half a second lit, half a second not, while nothing moves.
        let lit = !s.typing || ui.time() % 1.06 < 0.53;
        if s.typing {
            ui.again_in((0.53 - ui.time() % 0.53) as f32)
        }
        let hot = ui.hot();
        let list = ui.list("lines", bx().fill().pads(0.0, TOP, 0.0, 24.0), s.text.rows().len(), ROW, s.show, |ui, i| {
            ui.paint(i, bx().fill_w().h(ROW), move |p, r| row(s, p, r, i, lit, hot));
        });
        let wary = !s.flags.is_empty();
        let list = list.cursor(Cursor::Text).on_pointer(move |p| {
            let use_it = matches!(p.act, Act::Down | Act::Drag) && p.button == kalka_ui::Button::Left || p.act == Act::Hover && wary;
            use_it.then(|| msg(Msg::Point { act: p.act, x: p.x, y: p.y + scrolled, clicks: p.clicks, mods: p.mods }))
        });
        let (row, col) = s.text.place(s.text.main().at);
        let corner = |row: usize, col: usize| (was.x + LEFT + col as f32 * LETTER, was.y + TOP + row as f32 * ROW - scrolled);
        if s.typing {
            let (x, y) = corner(row, col);
            list.on_leave(msg(Msg::Leave)).on_type(Rect::new(x, y, 1.0, ROW), move |t| is_ours(&t).then(|| msg(Msg::Type(t))));
        }
        if s.typing && !s.offered.names.is_empty() {
            let (row, col) = s.text.place(s.offered.from);
            let (x, y) = corner(row, col);
            offers(s, ui, x, y, msg)
        } else if let Some(f) = s.over.filter(|_| hot).and_then(|(x, y)| flag_at(s, x, y)) {
            let (row, col) = s.text.place(f.from);
            let (x, y) = corner(row, col);
            ui.row("why", sheet().float(Float::Window(x, y + ROW + 2.0)).pad_xy(10.0, 6.0).max_w(320.0), |ui| {
                ui.text(f.why.as_str(), txt(12.0).line(17.0).wrap());
            });
        }
    });
}
fn flag_at(s: &State, x: f32, y: f32) -> Option<&Flag> {
    let row = ((y - TOP) / ROW).max(0.0) as usize;
    let r = s.text.rows().get(row).filter(|_| x > LEFT)?;
    s.flags.iter().find(|f| {
        let (a, b) = (f.from.max(r.from), f.to.min(r.to));
        a < b && (s.text.place(a).1 as f32 * LETTER..=s.text.place(b).1 as f32 * LETTER).contains(&(x - LEFT))
    })
}
fn offers<'a>(s: &'a State, ui: &mut U<'a>, x: f32, y: f32, msg: fn(Msg) -> crate::Msg) {
    let o = &s.offered;
    let first = o.at.saturating_sub(OFFERS - 1);
    let high = o.names.len().min(OFFERS) as f32 * 26.0 + 10.0;
    // Under the word, or over it at the foot of the window.
    let y = if y + ROW + 2.0 + high > ui.window().1 { y - high - 2.0 } else { y + ROW + 2.0 };
    ui.col("offers", sheet().float(Float::Window(x - 15.0, y)).pad(5.0).min_w(180.0), |ui| {
        for (i, n) in o.names.iter().enumerate().skip(first).take(OFFERS) {
            ui.row(i, bx().fill_w().h(26.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(if i == o.at { MENU_HOVER } else { Ink::CLEAR }).hover(MENU_HOVER), |ui| {
                ui.text(*n, txt(12.0).mono());
            })
            .on_press(move |_| msg(Msg::Take(i)));
        }
    });
}

/// One row of the code.
fn row(s: &State, p: &mut Painter, r: Rect, i: usize, lit: bool, hot: bool) {
    let c = &s.text;
    let Some(l) = c.rows().get(i).copied() else { return };
    let text = c.text();
    let main = c.main().at;
    let x_of = |at: usize| r.x + LEFT + c.place(at).1 as f32 * LETTER;
    // Rows end where the next begins: a caret there is on that one.
    let on = |at: usize| at >= l.from && (at < l.to || at == l.to && l.is_last);
    let here = c.line_of(main) == l.line;
    if here && s.typing {
        p.fill(r, HOVER)
    }
    if l.is_first {
        let n = (l.line + 1).to_string();
        let t = MONO.color(if here { INK } else { INK_FAINT });
        let w = n.len() as f32 * LETTER;
        p.words(&n, t, r.x + LEFT - 18.0 - w, r.y);
        let folded = c.is_folded(l.line);
        if folded || hot && c.folds_to(l.line).is_some() {
            p.icon(if folded { Icon::Chevron } else { Icon::ChevronDown }, Rect::new(r.x + LEFT - 15.0, r.y + 4.5, 11.0, 11.0), INK_MUTED)
        }
    }
    let mut under = |from: usize, to: usize, ink: Ink, tail: bool| {
        let (a, b) = (from.max(l.from), to.min(l.to));
        // What goes on to the next line shows a little past the end of this one.
        let past = if tail && l.is_last && from <= l.to && to > l.to { LETTER / 2.0 } else { 0.0 };
        if a < b || past > 0.0 && a <= b {
            let (x, z) = (x_of(a), if b == l.to { r.x + LEFT + width_of(&text[l.from..l.to]) } else { x_of(b) });
            p.fill(Rect::new(x, r.y, z - x + past, r.h), ink)
        }
    };
    if s.search.open {
        let from = s.search.hits.partition_point(|h| h.1 <= l.from);
        for h in s.search.hits[from..].iter().take_while(|h| h.0 < l.to) {
            under(h.0, h.1, HIT, false)
        }
    }
    for k in c.carets().iter().filter(|k| !k.is_bare()) {
        under(k.range().0, k.range().1, ACCENT_SOFT, true)
    }
    // The pieces, each in its colour.
    let tints = if s.tints.0 == c.version { &s.tints.1[..] } else { &[] };
    let mut n = tints.partition_point(|t| t.to <= l.from);
    let mut at = l.from;
    while at < l.to {
        let (to, ink) = match tints.get(n) {
            Some(t) if t.from <= at => {
                n += 1;
                (t.to.min(l.to), ink_of(t.ink))
            }
            Some(t) => (t.from.min(l.to), INK),
            None => (l.to, INK),
        };
        if to > at {
            words(p, &text[at..to], x_of(at), r.y, MONO.color(ink))
        }
        at = to.max(at)
    }
    if l.is_last && c.is_folded(l.line) {
        let x = r.x + LEFT + width_of(&text[l.from..l.to]) + 6.0;
        p.round(Rect::new(x, r.y + 3.0, 20.0, r.h - 6.0), 4.0, PILL);
        p.words("…", MONO.color(INK_MUTED), x + 6.4, r.y - 2.0);
    }
    for f in &s.flags {
        let (a, b) = (f.from.max(l.from), f.to.min(l.to));
        if a < b {
            let end = r.x + LEFT + width_of(&text[l.from..b]);
            wave(p, x_of(a), end, r.y + r.h - 3.0, if f.bad { DANGER } else { WARN })
        }
    }
    if s.typing {
        if !c.composing.is_empty() && on(main) {
            let (x, w) = (x_of(main), width_of(&c.composing));
            p.fill(Rect::new(x, r.y, w, r.h), PANEL);
            words(p, &c.composing, x, r.y, MONO);
            p.fill(Rect::new(x, r.y + r.h - 2.0, w, 1.0), INK_MUTED)
        }
        for k in c.carets().iter().filter(|k| lit && on(k.at)) {
            p.fill(Rect::new(x_of(k.at).round(), r.y + 2.0, 1.5, r.h - 4.0), ACCENT_TEXT)
        }
    }
}
fn width_of(s: &str) -> f32 {
    s.chars().map(text::width).sum::<usize>() as f32 * LETTER
}
/// Letters on the grid of the code: those of two columns, and those the font lacks, stand by themselves.
fn words(p: &mut Painter, s: &str, mut x: f32, y: f32, t: Txt) {
    let mut rest = s;
    while !rest.is_empty() {
        let n = rest.find(|c: char| !c.is_ascii() || c == '\t').unwrap_or(rest.len());
        if n > 0 {
            p.words(&rest[..n], t, x, y);
            x += n as f32 * LETTER
        }
        rest = &rest[n..];
        if let Some(c) = rest.chars().next() {
            if c != '\t' {
                p.words(&rest[..c.len_utf8()], t, x, y);
            }
            x += text::width(c) as f32 * LETTER;
            rest = &rest[c.len_utf8()..]
        }
    }
}
fn wave(p: &mut Painter, from: f32, to: f32, y: f32, ink: Ink) {
    let mut x = from;
    let mut up = true;
    while x < to {
        let z = (x + 2.5).min(to);
        let (a, b) = if up { (y + 1.5, y) } else { (y, y + 1.5) };
        p.line((x, a), (z, b), 1.0, ink);
        (x, up) = (z, !up)
    }
}

fn search<'a>(s: &'a State, ui: &mut U<'a>, writes: bool, msg: fn(Msg) -> crate::Msg) {
    let f = &s.search;
    let box_of = |ui: &mut U<'a>, key: &'static str, value: &'a str, hint: &'static str, note: String, auto: bool, m: fn(String) -> Msg| {
        ui.row(key, bx().fill_w().h(28.0).mid().gap(6.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD), |ui| {
            let mut field = Field::new(txt(12.0)).hint(t(hint)).select_all().at(bx().fill());
            if auto {
                field = field.auto()
            }
            ui.field("v", value, field).on_text(move |w| msg(m(w))).on_key(Key::Enter, Mods::NONE, msg(Msg::Step(true))).on_key(Key::Enter, Mods::SHIFT, msg(Msg::Step(false))).on_key(Key::Esc, Mods::NONE, msg(Msg::CloseSearch));
            if !note.is_empty() {
                ui.text(note, txt(12.0).color(INK_FAINT));
            }
        });
    };
    let note = match (f.hits.len(), s.hit()) {
        _ if f.words.is_empty() => String::new(),
        (0, _) => t("No results").into(),
        (n, Some(i)) => format!("{i}/{n}"),
        (n, None) => n.to_string(),
    };
    ui.hline();
    ui.col("search", bx().fill_w().gap(6.0).pads(10.0, 8.0, 10.0, 8.0), |ui| {
        ui.row("find", bx().fill_w().mid().gap(2.0), |ui| {
            box_of(ui, "box", &f.words, "Find", note, true, Msg::Words);
            ui.space(2.0);
            ui.row("exact", bx().size(24.0, 24.0).center().round(6.0).bg(if f.exact { PILL } else { Ink::CLEAR }).hover(FIELD), |ui| {
                ui.text("Aa", txt(12.0).medium().color(if f.exact { INK } else { INK_MUTED }));
            })
            .tip(t("Match case"), "")
            .on_click(msg(Msg::Exact));
            ui.small_button("up", Icon::ArrowUp, false, msg(Msg::Step(false)));
            ui.small_button("down", Icon::ArrowDown, false, msg(Msg::Step(true)));
            ui.small_button("close", Icon::Close, false, msg(Msg::CloseSearch));
        });
        if writes {
            ui.row("with", bx().fill_w().mid().gap(4.0), |ui| {
                box_of(ui, "box", &f.with, "Replace with", String::new(), false, Msg::With);
                for (words, all) in [("Replace", false), ("All", true)] {
                    ui.row(words, bx().h(24.0).align(Align::Center).pad_xy(7.0, 0.0).round(6.0).hover(FIELD), |ui| {
                        ui.text(t(words), txt(12.0).medium().color(INK_LABEL));
                    })
                    .on_click(msg(Msg::Replace(all)));
                }
            });
        }
    });
}
