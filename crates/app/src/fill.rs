// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Fills designs with believable content: examples at once, or the person's own rows from the panel here,
//! in the place of the layers.
//! What reads rows and chooses words is in `kalka-sample`; only the change of the document is made on the
//! window's thread.
use crate::shell::Pop;
use crate::words::{self, say};
use crate::{Command, Kalka, aside, bell, t};
use kalka_doc::Id;
use kalka_net::{Ask, Error, Net};
use kalka_sample::rows::{Field as Slot, MOST_BYTES, MOST_ROWS, Table, Target};
use kalka_sample::{By, Scenario};
use kalka_ui::theme::*;
use kalka_edit::Editor;
use kalka_ui::{Field, Float, Icon, Item, Key, Mods, Press, Ui, bx, txt};
use std::path::PathBuf;
use std::sync::mpsc::Receiver;

/// What "Fill with examples" fills with.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum With {
    Realistic,
    Hard,
    Empty,
    /// The person's own rows.
    Yours,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Close,
    Typed(String),
    Address(String),
    Token(String),
    PickFile,
    Load,
    /// Takes away what was read, to give something else.
    Clear,
    /// The column that this text shows, or none.
    Column(usize, Option<usize>),
    Go,
}

/// Past it, what is pasted is not shown letter by letter.
const SHOWN: usize = 20_000;

type Read = Result<(String, Option<Table>), String>;

struct Asked {
    tab: u64,
    picked: Vec<Id>,
    /// What of the selection takes the rows; none when nothing does.
    target: Option<Target>,
    columns: Vec<Option<usize>>,
    text: String,
    address: String,
    /// Sent once and never kept.
    token: String,
    table: Option<Table>,
    /// What the rows come from when they were not typed.
    from: Option<String>,
    busy: Option<(Net, Receiver<Read>)>,
    loading: bool,
    problem: Option<String>,
}
impl Asked {
    fn ask(&mut self, loading: bool, made: (Net, Receiver<Read>)) {
        self.stop();
        (self.busy, self.loading, self.problem) = (Some(made), loading, None)
    }
    fn stop(&mut self) {
        self.loading = false;
        if let Some((net, _)) = self.busy.take() {
            kalka_here::thread::spawn(move || net.stop());
        }
    }
    fn take(&mut self, table: Option<Table>) {
        self.table = table;
        self.match_columns()
    }
    fn match_columns(&mut self) {
        self.columns = self.table.as_ref().zip(self.target.as_ref()).map_or(vec![], |(t, to)| to.columns(t))
    }
}
impl Drop for Asked {
    fn drop(&mut self) {
        self.stop()
    }
}

#[derive(Default)]
pub struct State(Option<Asked>);
impl State {
    pub fn is_open(&self) -> bool {
        self.0.is_some()
    }
    /// Before each frame: the rows go to what is selected now.
    pub fn follow(&mut self, tab: u64, e: &Editor) {
        let Some(w) = &mut self.0 else { return };
        if (w.tab, &w.picked[..]) != (tab, e.picked()) {
            (w.tab, w.picked) = (tab, e.picked().to_vec());
            w.target = Target::of(&e.doc, &w.picked);
            w.match_columns()
        }
    }
}

/// The lines of its menu.
pub fn menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let can = can(k);
    let line = |words, w| Item::new(t(words), crate::Msg::Do(Command::Fill(w))).off(!can);
    vec![line("Realistic examples", With::Realistic), line("Hard cases", With::Hard), line("Empty list", With::Empty), Item::LINE, line("Your own data…", With::Yours)]
}
pub fn can(k: &Kalka) -> bool {
    !k.now().edit.picked().is_empty()
}

pub fn fill(k: &mut Kalka, with: With) {
    if !can(k) {
        return;
    }
    k.now_mut().edit.stop();
    let scenario = match with {
        With::Realistic => Scenario::Realistic,
        With::Hard => Scenario::Hard,
        With::Empty => Scenario::Empty,
        With::Yours => return open(k),
    };
    // Others each time.
    let seed = kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |d| d.as_nanos() as u64);
    let by = By { scenario, seed, language: words::now(), today: crate::when::today() };
    let e = &mut k.now_mut().edit;
    let picked = e.picked().to_vec();
    match kalka_sample::fill(&mut e.doc, &picked, by) {
        0 => nothing(k),
        n if with == With::Empty => bell::done(k, say("Layers emptied: {0}", &[&n])),
        n => bell::done(k, say("Layers filled with examples: {0}", &[&n])),
    }
}
fn nothing(k: &mut Kalka) {
    k.notice = Some(t("Nothing to fill here. Select a list, a card or a screen with text.").into())
}

fn open(k: &mut Kalka) {
    let (tab, e) = (k.now().care.id, &k.now().edit);
    let picked = e.picked().to_vec();
    let Some(target) = Target::of(&e.doc, &picked) else { return nothing(k) };
    k.turn_aside();
    k.fill.0 = Some(Asked {
        tab, picked, target: Some(target), columns: vec![], text: String::new(), address: String::new(), token: String::new(), table: None, from: None, busy: None, loading: false, problem: None,
    })
}

pub fn update(k: &mut Kalka, m: Msg) {
    k.pop = None;
    let Some(w) = &mut k.fill.0 else { return };
    match m {
        Msg::Close => k.fill.0 = None,
        Msg::Typed(s) if s.len() > SHOWN => read(k, false, |_| Ok((t("Pasted data").into(), s.into_bytes()))),
        Msg::Typed(s) => {
            w.text = s.clone();
            read(k, false, |_| Ok((String::new(), s.into_bytes())))
        }
        Msg::Address(s) => (w.address, w.problem) = (s, None),
        Msg::Token(s) => w.token = s,
        Msg::PickFile => k.ask_data(),
        Msg::Load => load(k),
        Msg::Clear => {
            w.stop();
            w.take(None);
            (w.from, w.problem) = (None, None);
            w.text.clear()
        }
        Msg::Column(i, c) => {
            if let Some(at) = w.columns.get_mut(i) {
                *at = c
            }
        }
        Msg::Go => go(k),
    }
}

/// Gets something on a thread and reads its rows there.
fn read(k: &mut Kalka, loading: bool, get: impl FnOnce(&Net) -> Result<(String, Vec<u8>), String> + Send + 'static) {
    let net = Net::new();
    let mine = net.clone();
    let told = k.apart(move || {
        let (name, bytes) = get(&mine)?;
        Ok((name, Table::read(&String::from_utf8_lossy(&bytes))))
    });
    if let Some(w) = &mut k.fill.0 {
        w.ask(loading, (net, told))
    }
}
/// A file the person chose.
pub fn file(k: &mut Kalka, path: PathBuf) {
    // Words are looked up on this thread only.
    let (large, lost) = (t("This is too large: 5 MB at most."), t("This file could not be read."));
    read(k, true, move |_| {
        use std::io::Read;
        let mut bytes = vec![];
        let f = kalka_here::fs::File::open(&path).map_err(|_| lost)?;
        f.take(MOST_BYTES as u64 + 1).read_to_end(&mut bytes).map_err(|_| lost)?;
        if bytes.len() > MOST_BYTES {
            return Err(large.to_string());
        }
        Ok((path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), bytes))
    })
}
fn load(k: &mut Kalka) {
    let Some(w) = &mut k.fill.0 else { return };
    let address = w.address.trim().to_string();
    if address.is_empty() || w.loading {
        return;
    }
    if !address.starts_with("https://") && !address.starts_with("http://") {
        return w.problem = Some(t("An address starts with https://").into());
    }
    let mut ask = Ask::get(&address);
    if !w.token.trim().is_empty() {
        // Said to be secret, it goes to this address alone, in no log and through no redirect.
        ask = ask.secret("Authorization", w.token.trim())
    }
    let large = t("This is too large: 5 MB at most.");
    read(k, true, move |net| {
        let a = net.send(ask).and_then(|a| a.good()).and_then(|a| a.bytes(MOST_BYTES));
        let name = address.split("//").nth(1).and_then(|a| a.split(['/', '?', '#']).next()).unwrap_or_default().rsplit('@').next().unwrap_or_default().to_string();
        a.map(|b| (name, b)).map_err(|e| if matches!(e, Error::TooBig(_)) { large.into() } else { e.to_string() })
    })
}
pub fn woken(k: &mut Kalka) {
    let Some(w) = &mut k.fill.0 else { return };
    let Some(told) = w.busy.as_ref().and_then(|b| b.1.try_recv().ok()) else { return };
    (w.busy, w.loading) = (None, false);
    match told {
        Err(why) => w.problem = Some(crate::words::why(&why)),
        Ok((from, table)) => {
            let typed = from.is_empty();
            if table.is_none() && !(typed && w.text.trim().is_empty()) {
                w.problem = Some(t("Kalka could not read rows here. It takes CSV with a first line of names, or a list in JSON.").into())
            }
            if table.is_some() && !typed {
                (w.from, w.token) = (Some(from), String::new());
                w.text.clear()
            }
            if table.is_some() || typed {
                w.take(table)
            }
        }
    }
}

fn go(k: &mut Kalka) {
    let Some(w) = k.fill.0.as_mut().filter(|w| ready(w)) else { return };
    let Some(i) = k.tabs.iter().position(|t| t.care.id == w.tab) else { return k.fill.0 = None };
    let e = &mut k.tabs[i].edit;
    e.stop();
    // An agent may have worked meanwhile.
    let target = Target::of(&e.doc, &w.picked);
    if target != w.target {
        w.target = target;
        w.match_columns();
        w.problem = Some(t("The design changed meanwhile. Look again at what each text shows.").into());
        return;
    }
    let Some(w) = k.fill.0.take() else { return };
    let Some((table, target)) = w.table.as_ref().zip(w.target.as_ref()) else { return };
    let n = target.fill(&mut k.tabs[i].edit.doc, table, &w.columns, words::now());
    bell::done(k, say("Layers filled with your data: {0}", &[&n]))
}
fn ready(w: &Asked) -> bool {
    w.table.is_some() && w.busy.is_none() && w.columns.iter().any(Option::is_some)
}

// ---- the panel

fn on(m: Msg) -> crate::Msg {
    crate::Msg::Fill(m)
}
const ROW: f32 = 48.0;
/// The names of the open menus: a list has no more texts than that worth filling.
const SLOTS: [&str; 24] = [
    "fill 0", "fill 1", "fill 2", "fill 3", "fill 4", "fill 5", "fill 6", "fill 7", "fill 8", "fill 9", "fill 10", "fill 11", "fill 12", "fill 13", "fill 14", "fill 15", "fill 16", "fill 17", "fill 18", "fill 19", "fill 20", "fill 21", "fill 22", "fill 23",
];

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(w) = &k.fill.0 else { return };
    let hint = match (&w.table, &w.target) {
        (_, None) => t("Nothing to fill here. Select a list, a card or a screen with text.").into(),
        (Some(table), Some(target)) => outcome(target, table),
        _ => String::new(),
    };
    let go = Press::new(t("Use this data"), on(Msg::Go)).off((!ready(w)).then(|| t("Each row fills one item of the list. Paste a table or JSON, open a file, or load it from an address.")));
    let body = |ui: &mut Ui<'a, crate::Msg>| {
        match (&w.from, &w.table) {
            (Some(from), Some(table)) => given(from, table, ui),
            _ => source(w, ui),
        }
        if let Some(p) = &w.problem {
            ui.text(p.clone(), txt(13.0).color(DANGER).line(18.0).wrap().fill());
        }
        if let (Some(table), Some(target)) = (&w.table, &w.target) {
            slots(k, w, target, table, ui)
        }
    };
    aside::view(ui, t("Fill with your data"), on(Msg::Close), body, &hint, Some(go))
}

/// Where rows are pasted, or asked for.
fn source<'a>(w: &'a Asked, ui: &mut Ui<'a, crate::Msg>) {
    let h = if w.table.is_some() { 76.0 } else { 132.0 };
    ui.col("box", bx().fill_w().h(h).pad(12.0).round(6.0).bg(FIELD), |ui| {
        ui.field("f", &w.text, Field::new(txt(12.0).mono().line(17.0)).multi().auto().hint("name, price\nDesk lamp, 49").at(bx().fill().scroll())).on_text(|s| on(Msg::Typed(s))).on_key(Key::Enter, Mods::CMD, on(Msg::Go)).on_key(Key::Esc, Mods::NONE, on(Msg::Close));
    });
    if w.table.is_some() {
        return;
    }
    ui.row("file", bx().fill_w().h(30.0).center().gap(6.0).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.icon(Icon::FileIn, 14.0, INK_MUTED);
        ui.text(t("Open a file…"), txt(13.0).medium().color(INK_LABEL));
    })
    .on_click(on(Msg::PickFile));
    let around = bx().fill_w().h(30.0).mid().pad_xy(12.0, 0.0).round(8.0).bg(FIELD).hover(FIELD_HOVER);
    ui.row("address", around, |ui| {
        ui.field("f", &w.address, Field::new(txt(13.0)).hint("https://api.example.com/products").at(bx().fill())).on_text(|s| on(Msg::Address(s))).on_key(Key::Enter, Mods::NONE, on(Msg::Load)).on_key(Key::Esc, Mods::NONE, on(Msg::Close));
    });
    if !w.address.trim().is_empty() {
        ui.row("token", around, |ui| {
            ui.field("f", &w.token, Field::new(txt(13.0)).secret().hint(t("Authorization, if it asks for one. It is not kept.")).at(bx().fill())).on_text(|s| on(Msg::Token(s))).on_key(Key::Enter, Mods::NONE, on(Msg::Load));
        });
        ui.text_button("load", t(if w.loading { "Loading…" } else { "Load" }), false, on(Msg::Load));
    }
}
/// What the rows come from, once they are here.
fn given<'a>(from: &'a str, table: &Table, ui: &mut Ui<'a, crate::Msg>) {
    ui.row("given", bx().fill_w().h(52.0).mid().gap(12.0).pads(12.0, 0.0, 10.0, 0.0).round(8.0).bg(FIELD), |ui| {
        ui.icon(Icon::File, 16.0, INK_MUTED);
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(from, txt(13.0).medium().line(18.0).fill());
            ui.text(size(table), txt(12.0).color(INK_MUTED).line(16.0).fill());
        });
        ui.icon_button("x", Icon::Close, 28.0, false, on(Msg::Clear)).tip(t("Use other data"), "");
    });
}
fn size(t: &Table) -> String {
    say("Rows: {0}, columns: {1}", &[&t.count, &t.columns.len()])
}

/// Each text of an item, what it will say, and the column that says it.
fn slots<'a>(k: &'a Kalka, w: &'a Asked, target: &'a Target, table: &'a Table, ui: &mut Ui<'a, crate::Msg>) {
    ui.row("head", bx().fill_w().mid().pads(0.0, 4.0, 0.0, 0.0), |ui| {
        ui.text(t("What each text shows"), txt(13.0).medium().fill());
        if w.from.is_none() {
            ui.text(size(table), txt(12.0).color(INK_MUTED));
        }
    });
    let all = &target.fields;
    ui.list("slots", bx().fill(), all.len(), ROW, None, |ui, i| {
        let (f, c) = (&all[i], w.columns.get(i).copied().flatten());
        ui.row(("slot", i), bx().fill_w().h(ROW).mid().gap(12.0), |ui| {
            ui.col("words", bx().fill_w().gap(1.0), |ui| {
                let one = c.map(|c| f.says(&table.rows[0][c], words::now()));
                let (first, second) = said(f, one.as_deref());
                ui.text(first.to_string(), txt(13.0).line(18.0).color(if one.is_some() { INK } else { INK_MUTED }).fill());
                if !second.is_empty() {
                    ui.text(second, txt(12.0).line(16.0).color(INK_MUTED).fill());
                }
            });
            let pop = Pop::Setting(SLOTS[i.min(SLOTS.len() - 1)]);
            let open = i < SLOTS.len() && k.pop == Some(pop);
            ui.row("column", bx().w(120.0).h(28.0).mid().gap(6.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                let words = c.map_or(t("Keep as it is"), |c| table.columns[c].as_str());
                ui.text(words, txt(13.0).color(if c.is_some() { INK } else { INK_MUTED }).fill());
                ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
                if open {
                    let mut items = vec![Item::new(t("Keep as it is"), on(Msg::Column(i, None))).on(c.is_none()), Item::LINE];
                    items.extend(table.columns.iter().enumerate().map(|(n, name)| Item::new(name.as_str(), on(Msg::Column(i, Some(n)))).on(c == Some(n))));
                    ui.menu("menu", Float::UnderRight(4.0), 200.0, items, crate::Msg::Pop(None))
                }
            })
            .on_click(crate::Msg::Pop(if open { None } else { Some(pop) }));
        });
    });
}
/// The new words over the old ones; or the words that stay, under the name the person gave them.
fn said<'a, 'b: 'a>(f: &'b Slot, new: Option<&'a str>) -> (&'a str, &'b str) {
    match new {
        Some("") => ("–", f.text.as_str()),
        Some(new) => (new, f.text.as_str()),
        None => (f.text.as_str(), f.name.as_str()),
    }
}

/// What will come of it.
fn outcome(target: &Target, table: &Table) -> String {
    let (rows, items) = (table.rows.len(), target.items.len());
    if table.count > MOST_ROWS && target.grows {
        say("Only the first {0} rows are used.", &[&MOST_ROWS])
    } else if rows > items && target.grows {
        say("Items added for the other rows: {0}.", &[&(rows - items)])
    } else if rows < items {
        say("Items hidden for lack of a row: {0}.", &[&(items - rows)])
    } else {
        String::new()
    }
}
