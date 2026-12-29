// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Markdown as it reads. It knows what the notes of a project use: titles, lists, quotes, code, tables, rules,
//! and in a line bold, code and links. What it does not know stays as it is written.
use kalka_ui::theme::*;
use kalka_ui::{Align, Bx, Txt, Ui, bx, txt};

/// Longer ones are only shown as they are written.
pub const MOST: usize = 200_000;
/// The depth of quotes and lists that is followed.
const DEEP: usize = 6;

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Bit {
    text: String,
    bold: bool,
    code: bool,
    struck: bool,
    link: Option<String>,
}
/// What has no space in it.
type Word = Vec<Bit>;

#[derive(Clone, PartialEq, Debug)]
pub enum Block {
    Title(usize, Vec<Word>),
    Words(Vec<Word>),
    /// How deep it is, what stands before it, and its words.
    Item(usize, Dot, Vec<Word>),
    Quote(Vec<Block>),
    Code(String),
    /// Its rows, the first one the head.
    Table(Vec<Vec<Vec<Word>>>),
    Rule,
}
#[derive(Clone, PartialEq, Debug)]
pub enum Dot {
    Round,
    Number(String),
    Box(bool),
}

pub fn read(text: &str) -> Vec<Block> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut out = vec![];
    let mut body = text;
    // What a skill says of itself, between two rules at the top.
    if let Some(rest) = text.strip_prefix("---\n").or_else(|| text.strip_prefix("---\r\n"))
        && let Some(end) = rest.find("\n---")
    {
        out.push(Block::Code(rest[..end].trim_end().into()));
        body = rest[end + 4..].split_once('\n').map_or("", |r| r.1)
    }
    blocks(&body.lines().collect::<Vec<_>>(), 0, &mut out);
    out
}

fn blocks(lines: &[&str], deep: usize, out: &mut Vec<Block>) {
    let mut words = String::new();
    let mut i = 0;
    // The indents of the lists around, to know how deep an item is.
    let mut lists: Vec<usize> = vec![];
    let mut in_item = false;
    fn close(words: &mut String, out: &mut Vec<Block>, in_item: &mut bool) {
        if !words.is_empty() {
            let w = line(words);
            match out.last_mut() {
                Some(Block::Item(_, _, all)) if *in_item => all.extend(w),
                _ => out.push(Block::Words(w)),
            }
            words.clear()
        }
        *in_item = false
    }
    while i < lines.len() {
        let l = lines[i];
        let s = l.trim();
        let indent = l.chars().take_while(|c| c.is_whitespace()).map(|c| if c == '\t' { 4 } else { 1 }).sum::<usize>();
        i += 1;
        if s.is_empty() {
            close(&mut words, out, &mut in_item);
            continue;
        }
        if let Some(fence) = ["```", "~~~"].into_iter().find(|f| s.starts_with(f)) {
            close(&mut words, out, &mut in_item);
            let end = lines[i..].iter().position(|l| l.trim().starts_with(fence)).map_or(lines.len(), |n| i + n);
            out.push(Block::Code(lines[i..end].join("\n")));
            i = end + 1;
            continue;
        }
        let hashes = s.bytes().take_while(|b| *b == b'#').count();
        if (1..=6).contains(&hashes) && s[hashes..].starts_with(' ') {
            close(&mut words, out, &mut in_item);
            lists.clear();
            out.push(Block::Title(hashes, line(s[hashes..].trim().trim_end_matches('#').trim_end())));
            continue;
        }
        let bare: String = s.chars().filter(|c| *c != ' ').collect();
        if bare.len() > 2 && ["-", "*", "_"].iter().any(|r| bare.trim_matches(|c: char| r.starts_with(c)).is_empty()) {
            close(&mut words, out, &mut in_item);
            out.push(Block::Rule);
            continue;
        }
        if s.starts_with('>') && deep < DEEP {
            close(&mut words, out, &mut in_item);
            let end = lines[i..].iter().position(|l| !l.trim_start().starts_with('>')).map_or(lines.len(), |n| i + n);
            let inside: Vec<&str> = lines[i - 1..end].iter().map(|l| l.trim_start().trim_start_matches('>')).map(|l| l.strip_prefix(' ').unwrap_or(l)).collect();
            let mut held = vec![];
            blocks(&inside, deep + 1, &mut held);
            out.push(Block::Quote(held));
            i = end;
            continue;
        }
        if s.starts_with('|') && lines.get(i).is_some_and(|n| is_rule_of_table(n)) {
            close(&mut words, out, &mut in_item);
            let end = lines[i..].iter().position(|l| !l.trim_start().starts_with('|')).map_or(lines.len(), |n| i + n);
            let head = cells(s);
            let wide = head.len();
            let rest = lines[(i + 1).min(end)..end].iter().map(|l| {
                let mut c = cells(l);
                c.resize(wide, vec![]);
                c
            });
            out.push(Block::Table(std::iter::once(head).chain(rest).collect()));
            i = end;
            continue;
        }
        if let Some((dot, rest)) = item(s) {
            close(&mut words, out, &mut in_item);
            while lists.last().is_some_and(|l| *l > indent) {
                lists.pop();
            }
            if lists.last().is_none_or(|l| *l < indent) {
                lists.push(indent)
            }
            out.push(Block::Item((lists.len() - 1).min(DEEP), dot, vec![]));
            words.push_str(rest);
            in_item = true;
            continue;
        }
        if !in_item && indent == 0 {
            lists.clear()
        }
        if !words.is_empty() {
            words.push(' ')
        }
        words.push_str(s)
    }
    close(&mut words, out, &mut in_item)
}
fn item(s: &str) -> Option<(Dot, &str)> {
    if let Some(r) = ["- ", "* ", "+ "].iter().find_map(|m| s.strip_prefix(m)) {
        let r = r.trim_start();
        return Some(match (r.strip_prefix("[ ] "), r.strip_prefix("[x] ").or_else(|| r.strip_prefix("[X] "))) {
            (Some(r), _) => (Dot::Box(false), r),
            (_, Some(r)) => (Dot::Box(true), r),
            _ => (Dot::Round, r),
        });
    }
    let n = s.bytes().take_while(u8::is_ascii_digit).count();
    let r = s[n..].strip_prefix(". ").or_else(|| s[n..].strip_prefix(") "))?;
    (1..=9).contains(&n).then(|| (Dot::Number(format!("{}.", &s[..n])), r.trim_start()))
}
fn is_rule_of_table(l: &str) -> bool {
    let s = l.trim();
    s.starts_with('|') && s.contains('-') && s.chars().all(|c| "|-: ".contains(c))
}
fn cells(l: &str) -> Vec<Vec<Word>> {
    let s = l.trim();
    let s = s.strip_prefix('|').unwrap_or(s);
    let s = s.strip_suffix('|').unwrap_or(s);
    s.split('|').map(|c| line(c.trim())).collect()
}

/// The words of a line, with what is bold, code or a link in them.
fn line(s: &str) -> Vec<Word> {
    let mut out: Vec<Word> = vec![vec![]];
    let mut on = Bit::default();
    let mut rest = s;
    let mut before = ' ';
    while let Some(c) = rest.chars().next() {
        let after = |n: usize| rest[n..].chars().next();
        if c == '\\' && after(1).is_some_and(|c| c.is_ascii_punctuation()) {
            put(&mut out, &on, &rest[1..2]);
            (before, rest) = ('.', &rest[2..]);
            continue;
        }
        if c == '`' {
            let n = rest.bytes().take_while(|b| *b == b'`').count();
            if let Some(end) = rest[n..].find(&rest[..n]) {
                let code = rest[n..n + end].trim();
                // It stays in one piece, spaces and all.
                if let Some(w) = out.last_mut() {
                    w.push(Bit { text: code.into(), code: true, ..on.clone() })
                }
                (before, rest) = ('.', &rest[n * 2 + end..]);
                continue;
            }
        }
        let twice = ["**", "__", "~~"].into_iter().find(|m| rest.starts_with(m));
        if let Some(m) = twice {
            let is_on = if m == "~~" { &mut on.struck } else { &mut on.bold };
            if if *is_on { !before.is_whitespace() } else { after(2).is_some_and(|c| !c.is_whitespace()) && rest[2..].contains(m) } {
                *is_on = !*is_on;
                rest = &rest[2..];
                continue;
            }
            put(&mut out, &on, m);
            (before, rest) = ('.', &rest[2..]);
            continue;
        }
        // Slanted words are told by their marks alone: the interface has no slanted letters.
        if c == '*' || c == '_' {
            let opens = !before.is_alphanumeric() && after(1).is_some_and(|n| !n.is_whitespace()) && rest[1..].contains(c);
            let closes = !before.is_whitespace() && after(1).is_none_or(|n| !n.is_alphanumeric()) && s[..s.len() - rest.len()].contains(c);
            if opens || closes {
                rest = &rest[1..];
                continue;
            }
        }
        let shown = rest.strip_prefix('!').filter(|r| r.starts_with('['));
        if on.link.is_none()
            && let Some((words, to, n)) = link(shown.unwrap_or(rest))
        {
            on.link = Some(to.into());
            for c in words.split_inclusive(' ') {
                put(&mut out, &on, c)
            }
            on.link = None;
            (before, rest) = ('.', &rest[n + shown.is_some() as usize..]);
            continue;
        }
        let n = c.len_utf8();
        put(&mut out, &on, &rest[..n]);
        (before, rest) = (c, &rest[n..])
    }
    out.retain(|w| !w.is_empty());
    out
}
fn put(out: &mut Vec<Word>, on: &Bit, s: &str) {
    for c in s.split_inclusive(char::is_whitespace) {
        let w = c.trim_end();
        if let Some(last) = out.last_mut().filter(|_| !w.is_empty()) {
            match last.last_mut() {
                Some(b) if !b.code && (b.bold, b.struck, &b.link) == (on.bold, on.struck, &on.link) => b.text.push_str(w),
                _ => last.push(Bit { text: w.into(), ..on.clone() }),
            }
        }
        if w.len() < c.len() {
            out.push(vec![])
        }
    }
}
/// `[words](address)`: the words, the address, and how long it is.
fn link(s: &str) -> Option<(&str, &str, usize)> {
    let mid = s.strip_prefix('[')?.find("](")? + 1;
    let end = s[mid + 2..].find(')')? + mid + 2;
    let words = &s[1..mid];
    (!words.contains(['[', ']'])).then(|| (words, s[mid + 2..end].split_whitespace().next().unwrap_or(""), end + 1))
}

const WIDE: f32 = 680.0;
const BODY: Txt = txt(14.0).line(22.0).color(INK_LABEL);

/// The whole note, that scrolls. `open` says what a link asks for.
pub fn view<'a>(ui: &mut Ui<'a, crate::Msg>, all: &'a [Block], open: fn(String) -> crate::Msg) {
    ui.col("note", bx().fill().scroll().align(Align::Center).pads(24.0, 28.0, 24.0, 64.0), |ui| {
        ui.col("page", bx().fill_w().max_w(WIDE), |ui| list(ui, all, open));
    });
}
fn list<'a>(ui: &mut Ui<'a, crate::Msg>, all: &'a [Block], open: fn(String) -> crate::Msg) {
    for (i, b) in all.iter().enumerate() {
        let gap = match (i.checked_sub(1).map(|p| &all[p]), b) {
            (None, _) => 0.0,
            (_, Block::Title(1 | 2, _)) => 28.0,
            (_, Block::Title(..)) => 22.0,
            (Some(Block::Title(..)), _) => 8.0,
            (Some(Block::Item(..)), Block::Item(..)) => 4.0,
            _ => 14.0,
        };
        ui.col(i, bx().fill_w().pads(0.0, gap, 0.0, 0.0), |ui| match b {
            Block::Title(n, w) => {
                let size = [22.0, 17.0, 15.0, 14.0, 14.0, 14.0][(n - 1).min(5)];
                words(ui, w, txt(size).semibold().line((size * 1.4_f32).round()), open)
            }
            Block::Words(w) => words(ui, w, BODY, open),
            Block::Item(deep, dot, w) => {
                ui.row("item", bx().fill_w().pads(*deep as f32 * 20.0, 0.0, 0.0, 0.0), |ui| {
                    ui.row("dot", bx().w(22.0).h(22.0).mid(), |ui| match dot {
                        Dot::Round => {
                            ui.space(4.0);
                            ui.rect("round", bx().size(4.0, 4.0).round(2.0).bg(INK_FAINT));
                        }
                        Dot::Number(n) => {
                            ui.text(n.as_str(), BODY.color(INK_FAINT));
                        }
                        Dot::Box(on) => {
                            ui.icon(if *on { kalka_ui::Icon::CheckCircle } else { kalka_ui::Icon::Circle }, 14.0, if *on { ACCENT_TEXT } else { INK_FAINT });
                        }
                    });
                    ui.col("words", bx().fill_w(), |ui| words(ui, w, BODY, open));
                });
            }
            Block::Quote(held) => {
                ui.row("quote", bx().fill_w().gap(14.0), |ui| {
                    ui.rect("bar", bx().w(2.0).fill_h().round(1.0).bg(FIELD_HOVER));
                    ui.col("held", bx().fill_w(), |ui| list(ui, held, open));
                });
            }
            Block::Code(c) => {
                ui.col("code", bx().fill_w().round(8.0).bg(FIELD).pad_xy(14.0, 10.0), |ui| {
                    ui.text(c.as_str(), txt(12.0).mono().line(19.0).color(INK_LABEL).wrap());
                });
            }
            Block::Table(rows) => {
                ui.col("table", bx().fill_w().round(8.0).border(LINE).clip(), |ui| {
                    for (r, row) in rows.iter().enumerate() {
                        if r > 0 {
                            ui.hline()
                        }
                        ui.row(r, bx().fill_w().bg(if r == 0 { FIELD } else { Ink::CLEAR }), |ui| {
                            for (c, cell) in row.iter().enumerate() {
                                let t = txt(13.0).line(20.0);
                                ui.col(c, bx().share(1.0).pad_xy(12.0, 7.0), |ui| words(ui, cell, if r == 0 { t.medium() } else { t.color(INK_LABEL) }, open));
                            }
                        });
                    }
                });
            }
            Block::Rule => ui.hline(),
        });
    }
}

/// Words that wrap. Those that all look the same are one text, which is measured once.
fn words<'a>(ui: &mut Ui<'a, crate::Msg>, all: &'a [Word], t: Txt, open: fn(String) -> crate::Msg) {
    let is_plain = |b: &Bit| !b.bold && !b.code && !b.struck && b.link.is_none();
    if all.iter().flatten().all(is_plain) {
        let whole: Vec<String> = all.iter().map(|w| w.iter().map(|b| b.text.as_str()).collect()).collect();
        ui.text(whole.join(" "), t.wrap());
        return;
    }
    let space = ui.width(" ", t);
    ui.row("words", bx().fill_w().mid().gap(space).wrap(0.0), |ui| {
        for (i, w) in all.iter().enumerate() {
            if let [one] = &w[..] {
                bit(ui, i, one, t, open)
            } else {
                ui.row(i, bx().mid(), |ui| w.iter().enumerate().for_each(|(i, b)| bit(ui, i, b, t, open)));
            }
        }
    });
}
fn bit<'a>(ui: &mut Ui<'a, crate::Msg>, key: usize, b: &'a Bit, t: Txt, open: fn(String) -> crate::Msg) {
    let mut look = if b.bold { t.semibold().color(INK) } else { t };
    if b.struck {
        look = look.strike()
    }
    let place: Bx = if b.code { bx().round(4.0).bg(FIELD).pad_xy(4.0, 0.0) } else { bx() };
    // An address of this computer or of the folder is not one to open.
    let to = b.link.as_ref().filter(|l| l.starts_with("https://") || l.starts_with("http://"));
    if to.is_some() {
        look = look.color(ACCENT_TEXT)
    }
    let on = ui.row(("bit", key), place, |ui| {
        ui.text(b.text.as_str(), if b.code { look.mono() } else { look });
    });
    if let Some(l) = to {
        on.on_click(open(l.clone())).cursor(kalka_ui::Cursor::Hand).tip(l.clone(), "");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn plain(w: &[Word]) -> String {
        w.iter().map(|w| w.iter().map(|b| if b.code { format!("`{}`", b.text) } else if b.bold { format!("*{}*", b.text) } else { b.text.clone() }).collect::<String>()).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn a_note_reads_as_it_is_meant() {
        let all = read("# Rules #\n\nOne line\nthat goes on.\n\n- **Voice**: plain,\n  direct\n  - deeper\n- [x] done\n3. third\n\n> Quoted\n> - inside\n\n```css\na {\n\n}\n```\n---\n| A | B |\n|---|:-:|\n| 1 |\n");
        let said: Vec<String> = all
            .iter()
            .map(|b| match b {
                Block::Title(n, w) => format!("{n} {}", plain(w)),
                Block::Words(w) => plain(w),
                Block::Item(d, dot, w) => format!("{d} {dot:?} {}", plain(w)),
                Block::Quote(q) => format!("quote {}", q.len()),
                Block::Code(c) => c.clone(),
                Block::Table(r) => format!("{}x{}", r.len(), r[1].len()),
                Block::Rule => "rule".into(),
            })
            .collect();
        assert_eq!(said, ["1 Rules", "One line that goes on.", "0 Round *Voice*: plain, direct", "1 Round deeper", "0 Box(true) done", "0 Number(\"3.\") third", "quote 2", "a {\n\n}", "rule", "2x2"])
    }
    #[test]
    fn marks_that_are_not_marks_stay() {
        let said = |s: &str| plain(&line(s));
        assert_eq!(said("2 * 3 * 4 and snake_case_name"), "2 * 3 * 4 and snake_case_name");
        assert_eq!(said("an *open* word, `a  b`, **two words** and 5 ** 2"), "an open word, `a  b`, *two* *words* and 5 ** 2");
        assert_eq!(said("\\*as is\\* ` alone"), "*as is* ` alone");
        assert_eq!(said("[a] (b) [x](y"), "[a] (b) [x](y");
        let l = line("see [the site](https://a.b \"t\").");
        assert_eq!((l.len(), l[1][0].link.as_deref(), l[2][1].text.as_str()), (3, Some("https://a.b"), "."))
    }
    #[test]
    fn what_a_file_holds_never_stops_it() {
        for s in ["---\n", "---\n---", "```", "|", "|\n|-|", "|a|\n|-", ">", ">>>>>>>>>>>>> x", "- ", "1. ", "é**é", "**", "[](", "\\", "\u{feff}# é", "~~~\n```", "* * *", "_", "__é__", "`é", "![](x)"] {
            read(s);
        }
        assert!(matches!(&read("---\nname: x\n---\nHello")[..], [Block::Code(c), Block::Words(_)] if c == "name: x"))
    }
}
