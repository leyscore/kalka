// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The variables of the document, on a page of their own over the canvas.
//!
//! `page` shows them; `cell` is what opens on a value and on a name.
mod cell;
mod coming;
mod page;

use crate::bell::Tone;
use super::tint::{Slide, Tint};
use crate::words::say;
use crate::{Kalka, rail, t};
use kalka_doc::Doc;
use kalka_parts::variables::{Collection, Mode, Variable, VariableKind, Variables, is_font, number_of, quoted, unquoted};
use kalka_style::Rgba;
use kalka_style::value::variable;
use kalka_ui::{Cx, Icon};
use std::collections::HashMap;
use std::path::PathBuf;

pub(crate) use page::view;

/// A file of variables is text: one this long is something else.
const LONGEST: u64 = 32 << 20;

/// What a button of the page opens.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Tray {
    /// What a collection can do: the one shown, or one of the list.
    Collection,
    Listed(usize),
    /// The kinds of variables.
    New,
    Filter,
    Mode(usize),
    /// A value, by the place of its variable in the collection and its mode.
    Cell(usize, usize),
    /// Everything about a variable, and what can be done with it.
    Card(usize),
    Row(usize),
    /// The same menu, by the name: the right button opened it.
    Beside(usize),
    /// The fields a variable is for.
    Scopes(usize),
    /// A group, by the place of its first variable.
    Group(usize),
}

/// What is being named in place.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Naming {
    Collection(usize),
    Mode(usize),
    Condition(usize),
    Group(usize),
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// Shows a collection, or one group of it.
    Go(usize, Option<String>),
    Leave,
    Find(String),
    Seek(String),
    Kind(Option<VariableKind>),
    Code,
    Modes(usize),
    Name(Option<Naming>),
    Import,
    /// A file of the variables and the styles, for other tools.
    Export,
    Coming(coming::Choice),
    Css,
    Tailwind,
    /// Shows a mode on the canvas: nothing to undo.
    Look(usize),
    Tint(usize, usize, Slide, (f32, f32), bool),
    Do(Deal),
}

/// A change of the variables, on the collection shown. Variables are said by their place in it.
#[derive(Clone, Debug)]
pub enum Deal {
    NewCollection,
    NameCollection(usize, String),
    DropCollection(usize),
    NewMode(usize),
    NameMode(usize, String),
    Condition(usize, String),
    FirstMode(usize),
    DropMode(usize),
    New(VariableKind),
    Rename(usize, String),
    Describe(usize, String),
    Property(usize, String),
    Scope(usize, &'static str),
    Hide(usize),
    Twin(usize),
    Drop(usize),
    Move(usize, usize),
    /// A value as it was typed.
    Set(usize, usize, String),
    /// Another variable, by its id.
    Link(usize, usize, String),
    NameGroup(String, String),
    DropGroup(String),
}

#[derive(Default)]
pub struct State {
    all: Variables,
    /// Where each custom property is.
    by: HashMap<String, (usize, usize)>,
    /// The document they are of.
    of: u64,
    /// The collection shown.
    id: String,
    group: Option<String>,
    find: String,
    seek: String,
    kind: Option<VariableKind>,
    code: bool,
    /// The first mode in sight.
    from: usize,
    naming: Option<Naming>,
    /// A file that was read, until one says what to take of it.
    coming: Option<coming::Coming>,
    tint: Tint,
}

impl State {
    /// Before each frame: reads them again when the document says something else.
    pub(super) fn follow(&mut self, d: &Doc, of: u64) {
        if self.of != of {
            *self = State { of, code: self.code, all: Variables::of(d), ..State::default() }
        } else if !self.all.is_of(d) {
            self.all = Variables::of(d)
        } else {
            return;
        }
        self.index()
    }
    fn index(&mut self) {
        self.by.clear();
        for (c, k) in self.all.collections.iter().enumerate() {
            self.by.extend(k.variables.iter().enumerate().map(|(i, v)| (v.prop.clone(), (c, i))))
        }
    }
    /// The place of the collection shown.
    fn shown(&self) -> usize {
        self.all.collections.iter().position(|c| c.id == self.id).unwrap_or(0)
    }
    fn collection(&self) -> Option<&Collection> {
        self.all.collections.get(self.shown())
    }
    /// The variable a value is.
    fn linked(&self, css: &str) -> Option<&Variable> {
        self.by.get(variable(css.trim())?).map(|(c, i)| &self.all.collections[*c].variables[*i])
    }
    /// What a value is in the end, in a mode of its collection: other collections are in the one they
    /// start with.
    fn worth<'a>(&'a self, c: usize, v: &'a Variable, mode: usize) -> &'a str {
        let mut css = self.all.collections[c].value(v, mode);
        for _ in 0..32 {
            let Some((k, i)) = variable(css.trim()).and_then(|p| self.by.get(p)) else { break };
            let to = &self.all.collections[*k];
            css = to.value(&to.variables[*i], if *k == c { mode } else { to.default_mode })
        }
        css
    }
    /// This collection comes in sight, once it is read when it was just made.
    pub(super) fn show(&mut self, id: &str) {
        if self.id != id {
            (self.id, self.from, self.kind) = (id.into(), 0, None)
        }
    }
    fn go(&mut self, c: usize) {
        let Some(c) = self.all.collections.get(c) else { return };
        if self.id != c.id {
            self.id = c.id.clone();
            self.from = 0;
            self.kind = None
        }
    }
}

/// The groups of a name, and the name without them.
fn split(name: &str) -> (&str, &str) {
    name.rsplit_once('/').unwrap_or(("", name))
}
/// Whether a variable is in a group, or in one of its own.
fn is_in(name: &str, group: &str) -> bool {
    name.strip_prefix(group).is_some_and(|r| r.starts_with('/'))
}
fn icon_of(k: VariableKind) -> Icon {
    match k {
        VariableKind::Color => Icon::Palette,
        VariableKind::Number => Icon::Hash,
        VariableKind::Text => Icon::Letter,
        VariableKind::Flag => Icon::Toggle,
    }
}
const KINDS: [VariableKind; 4] = [VariableKind::Color, VariableKind::Number, VariableKind::Text, VariableKind::Flag];
fn kind_name(k: VariableKind) -> &'static str {
    match k {
        VariableKind::Color => "Color",
        VariableKind::Number => "Number",
        VariableKind::Text => "Text",
        VariableKind::Flag => "True or false",
    }
}

/// A value as a person reads it.
fn told(kind: VariableKind, css: &str) -> String {
    match kind {
        VariableKind::Color => match Rgba::parse(css) {
            Some(c) if c.a < 1.0 => format!("#{} {}%", c.opaque().digits(), (c.a * 100.0).round()),
            Some(c) => format!("#{}", c.digits()),
            None => css.into(),
        },
        VariableKind::Text => unquoted(css),
        VariableKind::Flag => t(if css == "true" { "True" } else { "False" }).into(),
        VariableKind::Number => css.into(),
    }
}
/// What was typed as a value, `None` when it is none. A number alone keeps the unit there was.
fn typed(v: &Variable, was: &str, s: &str) -> Option<String> {
    let s = s.trim();
    match v.kind {
        VariableKind::Color => match Rgba::typed(s) {
            Some((c, alpha)) => {
                let was = Rgba::parse(was).map_or(1.0, |c| c.a);
                Some(if alpha { c } else { c.with_alpha(was) }.css())
            }
            None => (s.contains('(') && is_whole(s)).then(|| s.into()),
        },
        VariableKind::Number => match number_of(s) {
            Some((_, "")) => {
                let unit = number_of(was).map_or("px", |w| w.1);
                Some(format!("{s}{unit}"))
            }
            Some(_) => Some(s.into()),
            None => (s.contains('(') && is_whole(s)).then(|| s.into()),
        },
        VariableKind::Text if is_font(v) => Some(families(s)),
        VariableKind::Text => Some(quoted(s)),
        VariableKind::Flag => Some((s == "true").to_string()),
    }
}
/// Families as CSS lists them, whether they were typed with quotes or without.
fn families(s: &str) -> String {
    const ANY: [&str; 8] = ["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "emoji", "math"];
    let one = |f: &str| {
        let bare = f.trim().trim_matches(['"', '\'']).trim();
        let any = ANY.iter().any(|a| a.eq_ignore_ascii_case(bare)) || bare.starts_with("ui-") || bare == "-apple-system";
        if any { bare.to_string() } else { quoted(bare) }
    };
    s.split(',').filter(|f| !f.trim().is_empty()).map(one).collect::<Vec<_>>().join(", ")
}
/// Nothing in it ends the declaration it goes in.
fn is_whole(s: &str) -> bool {
    let mut deep = 0;
    s.chars().all(|c| {
        deep += (c == '(') as i32 - (c == ')') as i32;
        deep >= 0 && !matches!(c, ';' | '{' | '}' | '<' | '\\')
    }) && deep == 0
}

impl Kalka {
    /// The page of the variables is over the canvas.
    pub(crate) fn sees_variables(&self) -> bool {
        self.panel == Some(rail::Panel::Variables) && !self.bare && !self.is_home()
    }
    /// Changes the variables in one step of undo, that goes on while `held`. `f` says whether it changed
    /// something.
    fn revar(&mut self, label: &str, held: bool, f: impl FnOnce(&mut Variables, &mut Doc, usize) -> bool) -> bool {
        let at = self.tab;
        let s = &mut self.parts.vars;
        let d = &mut self.tabs[at].edit.doc;
        if s.all.broken {
            self.notice = Some(t("The file of the variables cannot be read: nothing is written over it.").into());
            return false;
        }
        let shown = s.shown();
        if !d.is_editing() {
            d.begin(label)
        }
        let did = f(&mut s.all, d, shown);
        if did {
            s.all.save(d, label);
        } else {
            s.all = Variables::of(d)
        }
        if !held {
            d.commit()
        }
        s.index();
        did
    }
    /// Takes in the variables of a file another tool made.
    pub fn import_variables(&mut self, p: &PathBuf) {
        let short = kalka_here::fs::metadata(p).is_ok_and(|m| m.len() < LONGEST);
        let text = short.then(|| kalka_here::fs::read_to_string(p).ok()).flatten();
        let Some(all) = text.and_then(|s| Variables::read_file(&s)).filter(|a| !a.is_empty()) else {
            self.notice = Some(t("There is no variable in this file.").into());
            return;
        };
        self.now_mut().edit.end_typing();
        let here = Variables::of(&self.now().edit.doc);
        self.parts.vars.coming = coming::Coming::new(&here, &all, self.now().care.id);
        if self.parts.vars.coming.is_some() {
            self.panel = Some(rail::Panel::Variables)
        } else {
            self.take_variables(&all, false)
        }
    }
    /// Those that are here already keep their values when `keep`.
    fn take_variables(&mut self, all: &[Collection], keep: bool) {
        let Some(name) = all.first().map(|c| c.name.clone()) else { return };
        let mut n = 0;
        self.revar("Import variables", false, |v, d, _| {
            n = v.take_in(d, all, keep);
            n > 0
        });
        let first = self.parts.vars.all.collections.iter().position(|c| c.name == name);
        self.parts.vars.go(first.unwrap_or(0));
        self.say_so(Tone::Done, if n == 1 { t("1 variable came in").into() } else { say("{0} variables came in", &[&n]) })
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let s = &mut k.parts.vars;
    match m {
        Msg::Go(c, group) => {
            s.go(c);
            (s.group, s.find) = (group, String::new())
        }
        Msg::Leave => k.panel = Some(rail::Panel::Layers),
        Msg::Find(w) => s.find = w,
        Msg::Seek(w) => s.seek = w,
        Msg::Kind(w) => {
            s.kind = w;
            k.pop = None
        }
        Msg::Code => s.code = !s.code,
        Msg::Modes(from) => s.from = from,
        Msg::Name(n) => {
            s.naming = n;
            k.pop = None
        }
        Msg::Import => k.ask_tokens(),
        Msg::Export => {
            k.pop = None;
            match s.all.export(&k.tabs[k.tab].edit.doc) {
                Some(text) => k.ask_export(kalka_export::File { path: "tokens.json".into(), bytes: text.into_bytes() }),
                None => k.notice = Some(t("There is nothing to export").into()),
            }
        }
        Msg::Coming(c) => coming::update(k, c),
        Msg::Css | Msg::Tailwind => {
            k.pop = None;
            cx.copy(&if matches!(m, Msg::Css) { s.all.sheet(false) } else { s.all.theme() });
            k.say_so(Tone::Done, t("Copied").into())
        }
        Msg::Look(mode) => {
            k.pop = None;
            let c = s.shown();
            s.all.show_mode(&mut k.tabs[k.tab].edit.doc, c, mode)
        }
        Msg::Tint(v, mode, what, at, last) => {
            let c = s.shown();
            let Some(one) = s.all.collections.get(c).and_then(|c| c.variables.get(v)) else { return };
            let now = Rgba::parse(s.worth(c, one, mode)).unwrap_or(Rgba::BLACK);
            let (id, to) = (one.id.clone(), s.tint.slide(now, what, at).css());
            k.revar("Change a variable", !last, |v, _, _| v.set(&id, mode, &to));
        }
        Msg::Do(d) => deal(k, d),
    }
}

fn deal(k: &mut Kalka, m: Deal) {
    let s = &mut k.parts.vars;
    s.naming = None;
    if !matches!(m, Deal::Describe(..) | Deal::Scope(..) | Deal::Hide(_) | Deal::Rename(..) | Deal::Property(..) | Deal::Set(..)) {
        k.pop = None
    }
    let c = s.shown();
    let of = |i: usize| s.all.collections.get(c).and_then(|c| c.variables.get(i)).cloned();
    match m {
        Deal::NewCollection => {
            let mut at = 0;
            k.revar("Add collection", false, |v, d, _| {
                at = v.add_collection(d, t("Collection"));
                true
            });
            let s = &mut k.parts.vars;
            s.go(at);
            (s.group, s.naming) = (None, Some(Naming::Collection(at)))
        }
        Deal::NameCollection(c, to) => {
            let to = to.trim().to_string();
            k.revar("Rename collection", false, |v, _, _| {
                let free = !to.is_empty() && v.collections.iter().all(|c| c.name != to);
                if let Some(c) = v.collections.get_mut(c).filter(|_| free) {
                    c.name = to
                }
                free
            });
        }
        Deal::DropCollection(c) => {
            k.revar("Delete collection", false, |v, _, _| c < v.collections.len() && { v.collections.remove(c); true });
        }
        Deal::NewMode(from) => {
            let mut at = 0;
            k.revar("Add mode", false, |v, d, c| {
                let Some(n) = v.collections.get(c).map(|c| c.modes.len()) else { return false };
                at = v.add_mode(d, c, &format!("{} {}", t("Mode"), n + 1), from);
                true
            });
            k.parts.vars.naming = Some(Naming::Mode(at))
        }
        Deal::NameMode(m, to) => {
            let to = to.trim().to_string();
            of_mode(k, "Rename mode", m, move |c, m| {
                let free = !to.is_empty() && c.modes.iter().all(|o| o.name != to);
                if free {
                    c.modes[m].name = to
                }
                free
            })
        }
        Deal::Condition(m, to) => {
            let to = to.trim().to_string();
            if !to.is_empty() && !is_whole(&to) {
                k.notice = Some(t("This is no selector and no media query.").into());
                return;
            }
            of_mode(k, "Change when a mode applies", m, move |c, m| {
                let new = c.modes[m].condition != to;
                c.modes[m].condition = to;
                new
            })
        }
        Deal::FirstMode(m) => of_mode(k, "Change the first mode", m, |c, m| {
            c.set_default_mode(m);
            c.shown = m;
            true
        }),
        Deal::DropMode(m) => of_mode(k, "Delete mode", m, |c, m| c.remove_mode(m)),
        Deal::New(kind) => {
            let group = s.group.clone();
            let value = match kind {
                VariableKind::Color => "#ffffff",
                VariableKind::Number => "0px",
                VariableKind::Text => "\"\"",
                VariableKind::Flag => "true",
            };
            k.revar("Add variable", false, |v, d, c| {
                let c = if v.collections.is_empty() { v.add_collection(d, t("Collection")) } else { c };
                let name = t(kind_name(kind));
                v.add(d, c, &group.map_or(name.into(), |g| format!("{g}/{name}")), kind, value);
                true
            });
            let s = &mut k.parts.vars;
            (s.find, s.kind) = (String::new(), None);
            let last = s.collection().map_or(0, |c| c.variables.len()).saturating_sub(1);
            k.pop = Some(open(Tray::Card(last)))
        }
        Deal::Rename(i, to) => {
            let to = to.split('/').map(str::trim).filter(|p| !p.is_empty()).collect::<Vec<_>>().join("/");
            let taken = s.collection().is_some_and(|c| c.variables.iter().any(|v| v.name == to));
            if taken {
                k.notice = Some(say("Another variable is already called “{0}”.", &[&to]))
            } else if !to.is_empty() {
                of_variable(k, "Rename variable", i, |v| v.name = to)
            }
        }
        Deal::Describe(i, to) => of_variable(k, "Describe a variable", i, |v| v.description = to),
        Deal::Property(i, to) => {
            let name: String = to.trim().trim_start_matches('-').chars().map(|c| if c.is_alphanumeric() || matches!(c, '-' | '_') { c } else { '-' }).collect();
            of_variable(k, "Rename variable", i, |v| v.wanted = if name.is_empty() { name } else { format!("--{name}") })
        }
        Deal::Scope(i, scope) => of_variable(k, "Change where a variable is offered", i, |v| match v.scopes.iter().position(|s| s == scope) {
            Some(at) => drop(v.scopes.remove(at)),
            None => {
                v.scopes.retain(|s| s != "ALL_SCOPES");
                v.scopes.push(scope.into())
            }
        }),
        Deal::Hide(i) => of_variable(k, "Hide a variable when publishing", i, |v| v.hidden = !v.hidden),
        Deal::Twin(i) => {
            let Some(v) = of(i) else { return };
            k.revar("Duplicate variable", false, |all, d, _| all.duplicate(d, &v.id).is_some());
        }
        Deal::Drop(i) => {
            let Some(v) = of(i) else { return };
            let d = &k.now().edit.doc;
            // Counted before: it is written out in them as it goes.
            let reads = format!("var({}", v.prop);
            let uses = |i: &kalka_doc::Id| d.node(*i).attrs().iter().any(|a| a.value.match_indices(&reads).any(|(at, _)| a.value[at + reads.len()..].starts_with([')', ',', ' '])));
            let n = d.pages().iter().flat_map(|p| d.walk(p.body)).filter(uses).count();
            let did = k.revar("Delete variable", false, |all, _, _| {
                all.remove(&[&v.id]);
                true
            });
            if did {
                let words = match n {
                    0 => say("“{0}” deleted", &[&v.name]),
                    n => say("“{0}” deleted. Layers that used it: {1}", &[&v.name, &n]),
                };
                crate::bell::done(k, words)
            }
        }
        Deal::Move(from, to) => {
            k.revar("Reorder variables", false, |v, _, c| {
                v.collections.get_mut(c).is_some_and(|c| {
                    c.move_variable(from, to);
                    true
                })
            });
        }
        Deal::Set(i, mode, to) => {
            let Some(v) = of(i) else { return };
            let was = s.worth(c, &v, mode).to_string();
            let Some(to) = typed(&v, &was, &to) else {
                k.notice = Some(say("“{0}” is no value for this variable.", &[&to]));
                return;
            };
            if s.all.collections[c].value(&v, mode) != to && !k.revar("Change a variable", false, |all, _, _| all.set(&v.id, mode, &to)) {
                k.notice = Some(t("A variable cannot refer to itself.").into())
            }
        }
        Deal::Link(i, mode, to) => {
            let (Some(v), Some(to)) = (of(i), s.all.get(&to).map(|v| format!("var({})", v.prop))) else { return };
            if !k.revar("Link a variable", false, |all, _, _| all.set(&v.id, mode, &to)) {
                k.notice = Some(t("A variable cannot refer to itself.").into())
            }
        }
        Deal::NameGroup(was, to) => {
            let to = to.split('/').map(str::trim).filter(|p| !p.is_empty()).collect::<Vec<_>>().join("/");
            if to == was {
                return;
            }
            let did = k.revar("Rename group", false, |v, _, c| {
                let Some(c) = v.collections.get_mut(c) else { return false };
                for i in 0..c.variables.len() {
                    if is_in(&c.variables[i].name, &was) {
                        let rest = c.variables[i].name[was.len() + 1..].to_string();
                        let name = if to.is_empty() { rest } else { format!("{to}/{rest}") };
                        c.variables[i].name = c.free_name(&name)
                    }
                }
                true
            });
            if did && k.parts.vars.group.is_some() {
                k.parts.vars.group = (!to.is_empty()).then_some(to)
            }
        }
        Deal::DropGroup(g) => {
            k.parts.vars.group = None;
            k.revar("Delete group", false, |v, _, c| {
                v.collections.get_mut(c).is_some_and(|c| {
                    c.variables.retain(|v| !is_in(&v.name, &g));
                    true
                })
            });
        }
    }
}
fn of_mode(k: &mut Kalka, label: &str, m: usize, f: impl FnOnce(&mut Collection, usize) -> bool) {
    k.revar(label, false, |v, _, c| v.collections.get_mut(c).filter(|c| m < c.modes.len()).is_some_and(|c| f(c, m)));
}
fn of_variable(k: &mut Kalka, label: &str, i: usize, f: impl FnOnce(&mut Variable)) {
    k.revar(label, false, |v, _, c| v.collections.get_mut(c).and_then(|c| c.variables.get_mut(i)).is_some_and(|v| {
        let was = v.clone();
        f(v);
        *v != was
    }));
}
fn open(what: Tray) -> crate::Pop {
    crate::Pop::Parts(super::Pick::Var(what))
}
/// The name of a mode, and when CSS applies it.
fn when(c: &Collection, m: usize) -> String {
    let mode: &Mode = &c.modes[m];
    if m == c.default_mode { t("Default").into() } else if mode.condition.is_empty() { c.selector(m) } else { mode.condition.clone() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_font_is_typed_with_quotes_or_without() {
        let mut font = Variable::default();
        (font.name, font.kind) = ("Font/Title".into(), VariableKind::Text);
        for (s, css, shown) in [
            ("League Gothic", "\"League Gothic\"", "League Gothic"),
            ("'League Gothic'", "\"League Gothic\"", "League Gothic"),
            ("League Gothic, sans-serif", "\"League Gothic\", sans-serif", "\"League Gothic\", sans-serif"),
            ("\"A b\", 'C d'", "\"A b\", \"C d\"", "\"A b\", \"C d\""),
        ] {
            assert_eq!(typed(&font, "", s).as_deref(), Some(css));
            assert_eq!(told(VariableKind::Text, css), shown)
        }
        // Words keep their quotes and their commas.
        font.name = "Title".into();
        let css = typed(&font, "", "'So', she said \"no\"").unwrap();
        assert_eq!(told(VariableKind::Text, &css), "'So', she said \"no\"")
    }
}
