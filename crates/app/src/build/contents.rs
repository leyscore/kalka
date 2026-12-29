// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The contents of a site, products and articles, away from any page: which list is open, and which content. They are
//! what a page shows: one looks at them here, and writes them in the tool of the site.
use super::{Busy, Doing, Open, Shared, Told, changes, tools};
use crate::{Kalka, t};
use kalka_sites::model::{Brief, Item, There, Value};
use std::collections::HashMap;

#[derive(Clone, Debug)]
pub enum Msg {
    List(String),
    /// Back to the page.
    Leave,
    Search(String),
    Item(Option<String>),
    /// Its own page.
    See,
    /// Where its tool writes it.
    Write,
}

#[derive(Default)]
pub(super) struct Contents {
    pub on: bool,
    pub list: String,
    pub search: String,
    pub rows: Vec<Brief>,
    /// More than are read at once.
    pub cut: bool,
    pub item: Option<String>,
    /// Those that were opened, as they were read last.
    pub sheets: HashMap<String, Item>,
    pub problem: Option<String>,
    pub listing: Option<Busy>,
    pub reading: Option<Busy>,
}
impl Contents {
    pub fn sheet(&self) -> Option<&Item> {
        self.sheets.get(self.item.as_ref()?)
    }
}

impl Kalka {
    /// The contents of the site have the place of its page.
    pub(crate) fn sees_contents(&self) -> bool {
        !self.is_home() && self.site().is_some_and(|o| o.is_ready() && o.contents.on)
    }
}

/// Does this beside what else is going on. The ones before it for the same thing are given up.
fn aside(k: &mut Kalka, slot: fn(&mut Contents) -> &mut Option<Busy>, f: impl FnOnce(&Shared, &dyn Fn(Told)) -> Result<(), super::Fail> + Send + 'static) {
    let wake = k.waker();
    let Some(o) = k.site_mut() else { return };
    let Some(p) = o.platform.clone() else { return };
    *slot(&mut o.contents) = Some(super::start(wake, Doing::Contents, move |_, tell| f(&p, tell)))
}
fn list(k: &mut Kalka) {
    let Some(o) = k.site_mut() else { return };
    let c = &mut o.contents;
    c.problem = None;
    let (l, s) = (c.list.clone(), c.search.clone());
    aside(k, |c| &mut c.listing, move |p, tell| rows(p, &l, &s, tell))
}
pub(super) fn rows(p: &Shared, list: &str, search: &str, tell: &dyn Fn(Told)) -> Result<(), super::Fail> {
    let (all, cut) = super::gather(p, list, search)?;
    tell(Told::Rows(list.into(), search.into(), all, cut));
    Ok(())
}

pub fn update(k: &mut Kalka, m: Msg) {
    let Some(o) = k.site_mut().filter(|o| o.is_ready()) else { return };
    let c = &mut o.contents;
    match m {
        Msg::List(l) => {
            c.on = true;
            if c.list != l {
                (c.list, c.item) = (l, None);
                c.rows.clear();
                c.search.clear()
            }
            o.color = None;
            k.now_mut().edit.stop();
            k.now_mut().edit.unpick();
            list(k)
        }
        Msg::Leave => (c.on, c.problem) = (false, None),
        Msg::Search(s) => {
            c.search = s;
            list(k)
        }
        Msg::Item(i) => {
            (c.item, c.problem) = (i.clone(), None);
            o.review = false;
            let Some(i) = i else { return };
            aside(k, |c| &mut c.reading, move |p, tell| {
                let i = tools::lock(p).item(&i)?;
                tell(Told::Sheet(Box::new(i)));
                Ok(())
            })
        }
        Msg::See => {
            let Some(i) = c.sheet() else { return };
            let (id, title) = (i.id.clone(), i.title.clone());
            c.on = false;
            o.titles.insert(id.clone(), title);
            super::go(k, Some(id))
        }
        Msg::Write => {
            let Some(at) = c.sheet().map(|i| i.edit.clone()).filter(|a| !a.is_empty()) else { return };
            (k.browse)(&at);
        }
    }
}

pub(super) fn came(o: &mut Open, told: Told) {
    let c = &mut o.contents;
    match told {
        Told::Rows(list, search, rows, cut) if c.list == list && c.search == search => {
            if !cut
                && search.is_empty()
                && let Some(l) = o.site.lists.iter_mut().find(|l| l.id == list)
            {
                l.count = rows.len()
            }
            (c.rows, c.cut) = (rows, cut)
        }
        Told::Sheet(i) => drop(c.sheets.insert(i.id.clone(), *i)),
        _ => {}
    }
}

// ---- how a value is said

/// A day of a site as one writes it: `31/12/2026`, or as it is where no order is the usual one.
pub fn said_day(kept: &str) -> String {
    let (d, rest) = kept.split_at_checked(10).unwrap_or((kept, ""));
    let rest = rest.strip_suffix(":00").filter(|r| r.contains(':')).unwrap_or(rest);
    let mark = match crate::words::LANGUAGES[crate::words::now()].0 {
        "fr" | "es" | "it" => "/",
        "de" | "pl" | "ru" => ".",
        _ => return format!("{d}{rest}"),
    };
    let parts: Vec<&str> = d.split('-').collect();
    let [y, m, d] = parts[..] else { return kept.into() };
    format!("{d}{mark}{m}{mark}{y}{rest}")
}
/// The name a site gives to a list or to a field, in the language of the window when it is one everybody has.
pub fn told(name: &str) -> &str {
    // The same word is another thing elsewhere in the app: a button to publish, a way to fill a frame.
    const ELSEWHERE: [&str; 21] = ["Post", "Cover", "At", "Match", "Watch", "Play", "Show", "Hide", "Open", "Close", "Save", "Send", "Share", "Back", "Stop", "Lock", "Track", "Fit", "Fill", "Order", "Range"];
    if ELSEWHERE.contains(&name) { name } else { crate::words::told(name) }
}
/// The name of a choice: WordPress says some of its own as its code does.
pub fn choice(name: &str) -> &str {
    crate::words::told(match name {
        "publish" => "Published",
        "draft" => "Draft",
        "pending" => "To be read again",
        "private" => "Private",
        "future" => "Planned",
        n => n,
    })
}
/// A value in a few words, for before and after.
pub fn short(v: &Value) -> String {
    let named = |s: &str, all: &[(String, String)]| choice(all.iter().find(|a| a.0 == s).map_or(s, |a| &a.1)).to_string();
    match v {
        Value::Text(s) | Value::Link(s) | Value::Color(s) => s.clone(),
        Value::Date(s) | Value::Moment(s) => said_day(s),
        Value::Other(s) => changes::short(s),
        Value::Rich(s) => changes::short(s),
        Value::Number(n) => n.map(figures).unwrap_or_default(),
        Value::Price(p, unit) => price(p, unit),
        Value::Picture(p) => p.as_ref().map(called).unwrap_or_default(),
        Value::Pictures(all) => match all.len() {
            1 => t("1 picture").into(),
            n => crate::words::say("{0} pictures", &[&n]),
        },
        Value::Choice(s, all) => named(s, all),
        Value::Several(some, all) => some.iter().map(|s| named(s, all)).collect::<Vec<_>>().join(", "),
        Value::Yes(y) => t(if *y { "Yes" } else { "No" }).into(),
        Value::Items(all) => all.iter().map(|i| i.1.as_str()).collect::<Vec<_>>().join(", "),
    }
}
fn called(p: &There) -> String {
    p.address.split(['?', '#']).next().unwrap_or_default().rsplit('/').next().unwrap_or_default().into()
}
/// Whether the language of the interface writes `6,50`.
pub fn comma() -> bool {
    matches!(crate::words::LANGUAGES[crate::words::now()].0, "de" | "es" | "fr" | "it" | "pl" | "ru")
}
pub fn money(m: &kalka_sites::Money) -> String {
    m.shown(if comma() { "1,00 €" } else { "" })
}
pub fn figures(n: f64) -> String {
    let s = n.to_string();
    if comma() { s.replace('.', ",") } else { s }
}
pub fn price(p: &str, unit: &str) -> String {
    let like = if comma() { "1,00 €" } else { "" };
    match kalka_sites::Money::read(p, unit) {
        Some(m) if comma() || !unit.is_empty() => m.shown(like),
        _ => p.into(),
    }
}
