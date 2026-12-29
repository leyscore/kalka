// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Find and replace, in the place of the pages and the layers: words in the texts and in the layers'
//! names, and other words in their place in the texts.
use crate::words::say;
use crate::{Kalka, left, t};
use kalka_doc::{Change, Cursor, Doc, Id, name};
use kalka_edit::Editor;
use kalka_ui::theme::*;
use kalka_ui::{Cx, Field, Icon, Key, Mods, Ui, bx, title, txt};

/// The kinds of layer a search can be narrowed to.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Text,
    Frame,
    Section,
    Component,
    Instance,
    Group,
    Shape,
    Image,
}
const KINDS: [(&str, Kind); 8] = [
    ("Text", Kind::Text),
    ("Frames", Kind::Frame),
    ("Sections", Kind::Section),
    ("Components", Kind::Component),
    ("Instances", Kind::Instance),
    ("Groups", Kind::Group),
    ("Shapes", Kind::Shape),
    ("Images", Kind::Image),
];

struct By {
    words: String,
    texts: bool,
    names: bool,
    case: bool,
    whole: bool,
    /// Only these; none for every kind.
    kinds: Vec<Kind>,
    /// Every page, not only the one on screen.
    all: bool,
}
impl Default for By {
    fn default() -> By {
        By { words: String::new(), texts: true, names: true, case: false, whole: false, kinds: vec![], all: false }
    }
}

/// One place a search found: bytes `from` to `to` of a text, or of a layer's name.
#[derive(Clone, Copy, PartialEq, Debug)]
struct Match {
    page: usize,
    /// The artboard that holds it, or itself.
    board: Id,
    layer: Id,
    /// The words, in the layer; none for its name.
    text: Option<Id>,
    from: usize,
    to: usize,
}
#[derive(Clone, Copy)]
enum Line {
    Board(usize, Id),
    Match(usize),
}

#[derive(Default)]
pub struct State {
    open: bool,
    /// Kept while the panel is closed, so that it opens on the last search.
    by: By,
    with: String,
    filters: bool,
    replacing: bool,
    found: Vec<Match>,
    lines: Vec<Line>,
    /// The match the person is on.
    at: Option<usize>,
    /// How many the last replacement changed, until the search does.
    changed: Option<usize>,
    /// The tab, the page and the moment of the document `found` was read from.
    read: Option<(usize, Id, Cursor)>,
    show: Option<(usize, u64)>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Words(String),
    With(String),
    Filters,
    Replacing,
    All(bool),
    Texts,
    Names,
    Case,
    Whole,
    Only(Kind),
    Go(usize),
    /// To the next match, or to the one before.
    Step(bool),
    One,
    Every,
    Close,
}

impl State {
    pub fn is_open(&self) -> bool {
        self.open
    }
    pub fn shut(&mut self) {
        self.open = false
    }
    pub fn open(&mut self) {
        self.open = true;
        self.read = None
    }
    /// Before each frame: what is listed follows the document.
    pub fn follow(&mut self, tab: usize, e: &Editor) {
        if !self.open {
            return;
        }
        let same = self.read.is_some_and(|(t, page, c)| {
            let matters = |c: &Change| match c {
                Change::Attr(_, n) => *n == name::KALKA_NAME || *n == name::ID || *n == name::CLASS,
                Change::Placed(_) => false,
                _ => true,
            };
            (t, page) == (tab, e.body()) && !e.doc.changes_since(c).iter().any(matters)
        });
        if !same {
            self.search(e)
        }
        self.read = Some((tab, e.body(), e.doc.cursor()))
    }
    /// Stays on the match the person was on when it is still there.
    fn search(&mut self, e: &Editor) {
        let was = self.at.and_then(|i| self.found.get(i).copied());
        self.found = found(e, &self.by);
        self.at = was.and_then(|w| self.found.iter().position(|m| *m == w));
        self.lines.clear();
        let mut last = None;
        for (i, m) in self.found.iter().enumerate() {
            if last.replace((m.page, m.board)) != Some((m.page, m.board)) {
                self.lines.push(Line::Board(m.page, m.board))
            }
            self.lines.push(Line::Match(i))
        }
    }
    fn words(&self) -> String {
        let n = self.found.len();
        match (self.changed, self.at) {
            (Some(1), _) => t("Replaced 1 match").into(),
            (Some(n), _) => say("Replaced {0} matches", &[&n]),
            _ if self.by.words.is_empty() => String::new(),
            _ if n == 0 => t("No results").into(),
            (_, Some(i)) => say("{0} of {1}", &[&(i + 1), &n]),
            _ if n == 1 => t("1 result").into(),
            _ => say("{0} results", &[&n]),
        }
    }
}

fn kind_of(d: &Doc, id: Id) -> Kind {
    if d.is_text_layer(id) {
        return Kind::Text;
    }
    match d.attr(id, name::KALKA_TYPE) {
        "instance" => return Kind::Instance,
        "component" | "component-set" => return Kind::Component,
        "section" => return Kind::Section,
        "group" => return Kind::Group,
        _ => {}
    }
    let picture = |p: &str| d.style(id, p).contains("url(");
    if d.node(id).tag_name() == name::IMG || picture("background-image") || picture("background") {
        Kind::Image
    } else if d.node(id).tag_name() == name::SVG || d.layers(id).next().is_none() && !d.is_artboard(id) {
        Kind::Shape
    } else {
        Kind::Frame
    }
}

/// Every match, in the order of the document: what a text says, then its name.
fn found(e: &Editor, by: &By) -> Vec<Match> {
    let mut out = vec![];
    if by.words.is_empty() {
        return out;
    }
    let d = &e.doc;
    for (page, p) in d.pages().iter().enumerate().filter(|(i, p)| !p.internal && (by.all || *i == e.page)) {
        for board in d.layers(p.body) {
            for layer in d.walk(board).filter(|l| d.is_layer(*l)) {
                if !by.kinds.is_empty() && !by.kinds.contains(&kind_of(d, layer)) {
                    continue;
                }
                let writes = d.is_text_layer(layer);
                if by.texts && writes {
                    for text in d.children(layer).filter(|c| !d.is_layer(*c)) {
                        out.extend(places(d.node(text).text(), by).into_iter().map(|(from, to)| Match { page, board, layer, text: Some(text), from, to }))
                    }
                }
                // A text without a name of its own is called by what it says: that would be found twice.
                let own = !writes || !by.texts || !d.attr(layer, name::KALKA_NAME).is_empty() && d.layer_name(layer) != d.text_of(layer);
                if by.names && own {
                    out.extend(places(&d.layer_name(layer), by).into_iter().map(|(from, to)| Match { page, board, layer, text: None, from, to }))
                }
            }
        }
    }
    out
}

/// Where the words are in `s`, in order, none over another.
fn places(s: &str, by: &By) -> Vec<(usize, usize)> {
    let low = |c: char| -> char { if by.case { c } else { c.to_lowercase().next().unwrap_or(c) } };
    let want: Vec<char> = by.words.chars().map(low).collect();
    let word = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == '_');
    let mut out = vec![];
    let mut from = 0;
    for (i, _) in s.char_indices() {
        if i < from {
            continue;
        }
        let mut rest = s[i..].chars();
        if !want.iter().all(|w| rest.next().map(low) == Some(*w)) {
            continue;
        }
        let end = s.len() - rest.as_str().len();
        if !by.whole || !word(s[..i].chars().next_back()) && !word(rest.next()) {
            out.push((i, end));
            from = end
        }
    }
    out
}

/// Writes other words over those of the matches that are in a text, in one step to undo. Gives how many.
fn replace(d: &mut Doc, matches: &[Match], with: &str) -> usize {
    let mut done = 0;
    d.begin("Replace text");
    // From the end, so that the places of those before stay right.
    let texts: Vec<(Id, usize, usize)> = matches.iter().rev().filter_map(|m| m.text.map(|t| (t, m.from, m.to))).collect();
    for one in texts.chunk_by(|a, b| a.0 == b.0) {
        let mut s = d.node(one[0].0).text().to_string();
        for (_, from, to) in one {
            s.replace_range(from..to, with);
            done += 1
        }
        d.set_text(one[0].0, &s)
    }
    d.commit();
    done
}

/// Selects what a match is in and brings it in sight, on its page.
fn go(k: &mut Kalka, i: usize) {
    let Some(m) = k.find.found.get(i).copied() else { return };
    let s = &mut k.find;
    s.at = Some(i);
    if let Some(row) = s.lines.iter().position(|l| matches!(l, Line::Match(n) if *n == i)) {
        s.show = Some((row, s.show.map_or(1, |s| s.1 + 1)))
    }
    let tab = k.now_mut();
    if tab.edit.page != m.page {
        tab.show_page(m.page)
    }
    tab.edit.pick([m.layer]);
    tab.look = true
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let at = k.tab;
    let s = &mut k.find;
    let mut again = true;
    match m {
        Msg::Words(ref w) => (s.by.words, s.at) = (w.clone(), None),
        Msg::All(v) => s.by.all = v,
        Msg::Texts => s.by.texts = !s.by.texts,
        Msg::Names => s.by.names = !s.by.names,
        Msg::Case => s.by.case = !s.by.case,
        Msg::Whole => s.by.whole = !s.by.whole,
        Msg::Only(kind) => match s.by.kinds.iter().position(|k| *k == kind) {
            Some(i) => {
                s.by.kinds.remove(i);
            }
            None => s.by.kinds.push(kind),
        },
        _ => again = false,
    }
    if again {
        s.changed = None;
        s.read = None;
        return s.follow(at, &k.tabs[at].edit);
    }
    match m {
        Msg::With(w) => s.with = w,
        Msg::Filters => s.filters = !s.filters,
        Msg::Replacing => s.replacing = !s.replacing,
        Msg::Close => {
            s.open = false;
            cx.blur()
        }
        Msg::Go(i) => go(k, i),
        Msg::Step(next) => {
            let n = s.found.len();
            let to = match (s.at, next) {
                _ if n == 0 => return,
                (Some(i), true) => (i + 1) % n,
                (Some(i), false) => (i + n - 1) % n,
                (None, true) => 0,
                (None, false) => n - 1,
            };
            s.changed = None;
            go(k, to)
        }
        // The one the person is on, or the first one in a text after it, then to the next.
        Msg::One => {
            let from = s.at.unwrap_or(0);
            let next = |v: &[Match], from: usize| (from..v.len()).find(|i| v[*i].text.is_some());
            let Some(i) = next(&s.found, from) else { return };
            let n = replace(&mut k.tabs[at].edit.doc, &s.found[i..=i], &s.with);
            // What was just written may hold the words again.
            let after = s.found[i].from + s.with.len();
            let text = s.found[i].text;
            s.follow(at, &k.tabs[at].edit);
            let past = |m: &Match| m.text != text || m.from >= after;
            let to = (i..s.found.len()).find(|n| past(&s.found[*n])).and_then(|i| next(&s.found, i));
            match to {
                Some(i) => go(k, i),
                None => s.at = None,
            }
            k.find.changed = Some(n)
        }
        Msg::Every => {
            let n = replace(&mut k.tabs[at].edit.doc, &s.found, &s.with);
            s.follow(at, &k.tabs[at].edit);
            (s.at, s.changed) = (None, Some(n))
        }
        _ => {}
    }
}

fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Find(m)
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.find;
    let d = &k.now().edit.doc;
    let some = !s.found.is_empty();
    ui.row("head", bx().fill_w().h(42.0).mid().pads(16.0, 6.0, 10.0, 0.0), |ui| {
        ui.text(t("Find and replace"), title().fill());
        ui.small_button("close", Icon::Close, false, msg(Msg::Close)).tip(t("Close"), "Esc");
    });
    ui.col("asks", bx().fill_w().gap(6.0).pads(12.0, 0.0, 12.0, 8.0), |ui| {
        ui.row("words", bx().fill_w().h(28.0).mid().gap(4.0), |ui| {
            words(ui, "find", Icon::Search, t("Find…"), &s.by.words, Msg::Words);
            ui.small_button("filters", Icon::Tune, s.filters, msg(Msg::Filters)).tip(t("Filters"), "");
            ui.small_button("replacing", Icon::Replace, s.replacing, msg(Msg::Replacing)).tip(t("Replace"), "");
        });
        if s.filters {
            filters(ui, &s.by)
        }
        if s.replacing {
            words(ui, "with", Icon::Letter, t("Replace with…"), &s.with, Msg::With);
            let can = s.found.iter().any(|m| m.text.is_some());
            ui.row("do", bx().fill_w().gap(4.0), |ui| {
                ui.push();
                for (words, m) in [("Replace", Msg::One), ("Replace all", Msg::Every)] {
                    let b = ui.row(words, bx().h(24.0).center().pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(if can { FIELD_HOVER } else { FIELD }), |ui| {
                        ui.text(t(words), txt(12.0).medium().color(if can { INK } else { INK_OFF }));
                    });
                    if can {
                        b.on_click(msg(m));
                    }
                }
            });
        }
        ui.row("state", bx().fill_w().h(24.0).mid().gap(4.0), |ui| {
            ui.text(s.words(), txt(12.0).color(INK_MUTED).fill());
            for (key, icon, next, tip, keys) in [("up", Icon::UpOne, false, "Previous result", "Shift+Enter"), ("down", Icon::DownOne, true, "Next result", "Enter")] {
                if some {
                    ui.small_button(key, icon, false, msg(Msg::Step(next))).tip(t(tip), keys);
                } else {
                    ui.row(key, bx().size(24.0, 24.0).center(), |ui| {
                        ui.icon(icon, 14.0, INK_OFF);
                    });
                }
            }
        });
    });
    ui.hline();
    if s.by.words.is_empty() {
        ui.col("empty", bx().fill().center().gap(10.0).pads(24.0, 0.0, 24.0, 40.0), |ui| {
            ui.icon(Icon::Search, 20.0, INK_FAINT);
            ui.text(t("Find text and layer names. Enter goes to the next result, Shift+Enter to the previous one."), txt(13.0).line(18.0).color(INK_LABEL).wrap().center().fill());
        });
        return;
    }
    ui.list("found", bx().fill().pads(0.0, 4.0, 0.0, 8.0), s.lines.len(), 28.0, s.show, |ui, n| match s.lines[n] {
        Line::Board(page, board) => {
            ui.row(("board", n), bx().fill_w().h(28.0).mid().gap(5.0).pad_xy(14.0, 0.0), |ui| {
                if s.by.all {
                    ui.text(format!("{} /", d.pages()[page].name), txt(12.0).color(INK_MUTED));
                }
                ui.text(d.layer_name(board), txt(12.0).semibold().fill());
            });
        }
        Line::Match(i) => row(ui, d, s, i),
    });
}

fn row(ui: &mut Ui<crate::Msg>, d: &Doc, s: &State, i: usize) {
    let m = s.found[i];
    let on = s.at == Some(i);
    let all = match m.text {
        Some(t) => d.node(t).text().to_string(),
        None => d.layer_name(m.layer),
    };
    // Shortly before what was found, and on one line.
    const LEAD: usize = 18;
    let start = all[..m.from].char_indices().rev().nth(LEAD - 1).map_or(0, |c| c.0);
    let one = |s: &str| s.chars().map(|c| if c.is_whitespace() { ' ' } else { c }).collect::<String>();
    let rest: String = all[m.to..].chars().take(80).collect();
    ui.row(("match", i), bx().fill_w().h(28.0).mid().pads(24.0, 0.0, 12.0, 0.0).gap(8.0).bg(if on { PILL } else { Ink::CLEAR }).hover(if on { PILL } else { HOVER }), |ui| {
        ui.icon(left::icon_of(d, m.layer), 12.0, INK_MUTED);
        ui.row("words", bx().fill().mid().clip(), |ui| {
            let look = txt(12.0);
            ui.text(format!("{}{}", if start > 0 { "…" } else { "" }, one(&all[start..m.from])), look);
            ui.row("hit", bx().h(18.0).mid().round(2.0).bg(HIT), |ui| {
                ui.text(one(&all[m.from..m.to]), look);
            });
            ui.text(one(&rest), look.fill());
        });
        if m.text.is_none() {
            ui.text(t("Layer name"), txt(11.0).color(INK_MUTED));
        }
    })
    .on_click(msg(Msg::Go(i)));
}

fn filters(ui: &mut Ui<crate::Msg>, by: &By) {
    let small = txt(12.0).medium().color(INK_MUTED);
    ui.col("filters", bx().fill_w().gap(8.0).pad_xy(0.0, 4.0), |ui| {
        ui.segments("where", |ui| {
            ui.segment("page", t("This page"), !by.all, msg(Msg::All(false)));
            ui.segment("all", t("All pages"), by.all, msg(Msg::All(true)));
        });
        ui.text(t("Look in"), small);
        for (words, on, m) in [("Text content", by.texts, Msg::Texts), ("Layer names", by.names, Msg::Names), ("Match case", by.case, Msg::Case), ("Whole words", by.whole, Msg::Whole)] {
            ui.check(words, t(words), on, msg(m));
        }
        ui.text(t("Layer types"), small);
        for (r, kinds) in KINDS.chunks(3).enumerate() {
            ui.row(("kinds", r), bx().fill_w().gap(4.0), |ui| {
                for (words, kind) in kinds {
                    let on = by.kinds.contains(kind);
                    ui.row(*words, bx().h(24.0).mid().pad_xy(8.0, 0.0).round(6.0).bg(if on { PILL } else { Ink::CLEAR }).hover(if on { PILL } else { HOVER }), |ui| {
                        ui.text(t(words), txt(12.0).color(if on { INK } else { INK_MUTED }));
                    })
                    .on_click(msg(Msg::Only(*kind)));
                }
            });
        }
    });
}

fn words(ui: &mut Ui<crate::Msg>, key: &str, icon: Icon, hint: &str, value: &str, f: fn(String) -> Msg) {
    ui.row(key, bx().fill_w().h(28.0).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.icon(icon, 14.0, INK_FAINT);
        let look = Field::new(txt(13.0)).hint(hint).at(bx().fill());
        let find = icon == Icon::Search;
        let field = ui.field("f", value, if find { look.auto().select_all() } else { look }).on_text(move |s| msg(f(s))).on_key(Key::Esc, Mods::NONE, msg(Msg::Close));
        if find {
            field
                .on_key(Key::Enter, Mods::NONE, msg(Msg::Step(true)))
                .on_key(Key::Enter, Mods::SHIFT, msg(Msg::Step(false)))
                .on_key(Key::Down, Mods::NONE, msg(Msg::Step(true)))
                .on_key(Key::Up, Mods::NONE, msg(Msg::Step(false)));
        } else {
            field.on_key(Key::Enter, Mods::NONE, msg(Msg::One)).on_key(Key::Enter, Mods { alt: true, ..Mods::CMD }, msg(Msg::Every));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_found_whatever_their_case() {
        let by = |words: &str, case, whole| By { words: words.into(), case, whole, ..By::default() };
        assert_eq!(places("Été, été", &by("ÉTÉ", false, false)), [(0, 5), (7, 12)]);
        assert_eq!(places("Été, été", &by("été", true, false)), [(7, 12)]);
        assert_eq!(places("cart card_ card", &by("card", false, true)), [(11, 15)]);
        assert_eq!(places("aaaa", &by("aa", false, false)), [(0, 2), (2, 4)])
    }
}
