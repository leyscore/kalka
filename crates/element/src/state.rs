// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How an element looks in one case, read from every rule for that case, and how to change it.
use crate::rules::{Rule, owned, plain, rules_of, sheets_in};
use crate::selector::{On, PATIENCE, Selector, about, count, escaped, has_word};
use kalka_doc::{Doc, Id, NONE, Name, decls, name, px};
use std::collections::HashSet;

/// A window that rules are for: the text of its `@media`, and the widths it says.
#[derive(Clone, PartialEq, Debug)]
pub struct Media {
    /// `(max-width: 600px)`.
    pub text: String,
    pub min: Option<f32>,
    pub max: Option<f32>,
}

#[derive(Clone, PartialEq, Debug)]
pub struct State {
    /// The same as long as the case is, whatever is written for it.
    pub key: String,
    pub media: Vec<Media>,
    pub on: Vec<On>,
    /// `before`, `after` or `""`.
    pub pseudo: String,
    /// What it sets, each property with the value that wins.
    pub values: Vec<(String, String)>,
    /// How many other elements its rules change too.
    pub others: usize,
}

/// A case to write the first rule of: one of the three.
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum NewState {
    /// `hover`, `focus-visible`, `active`.
    On(&'static str),
    /// `before`, `after`.
    Pseudo(&'static str),
    /// `(max-width: 600px)`.
    Media(String),
}

/// A rule about an element, with the part of its selector that is.
struct Said {
    rule: Rule,
    part: usize,
    media: Vec<Media>,
    on: Vec<On>,
    selector: Selector,
    scope: Option<Selector>,
}

impl Said {
    fn key(&self) -> String {
        key_of(&self.media, &self.on, &self.selector.pseudo)
    }
}

/// The number after one of some words such as `(min-width:`, in pixels.
fn width_after(s: &str, words: [&str; 2]) -> Option<f32> {
    words.iter().find_map(|w| {
        let v = &s[s.find(w)? + w.len()..];
        let v = &v[..v.find(')')?];
        let em = v.strip_suffix("rem").or_else(|| v.strip_suffix("em")).and_then(|n| n.parse::<f32>().ok()).map(|n| n * 16.0);
        em.or_else(|| px(v)).filter(|n| n.is_finite() && *n >= 0.0)
    })
}
fn tight(s: &str) -> String {
    s.split_ascii_whitespace().collect()
}
pub fn read_media(text: &str) -> Media {
    let text = text.trim();
    let text = text.get(..6).filter(|m| m.eq_ignore_ascii_case("@media")).map_or(text, |_| text[6..].trim());
    let s = tight(text).to_ascii_lowercase();
    Media { text: text.into(), min: width_after(&s, ["(min-width:", "(width>="]), max: width_after(&s, ["(max-width:", "(width<="]) }
}

fn key_of(media: &[Media], on: &[On], pseudo: &str) -> String {
    let mut when: Vec<String> = on.iter().map(|x| format!("{} {}", x.name, x.node)).collect();
    when.sort();
    let around: Vec<String> = media.iter().map(|m| tight(&m.text)).collect();
    format!("{}|{}|{pseudo}", around.join("&"), when.join(","))
}

/// The rules about an element other than at rest, the one that wins last.
fn said_of(d: &Doc, id: Id, patience: &mut u32) -> Vec<Said> {
    let mut out = vec![];
    let Some(top) = d.artboard_of(id) else { return out };
    for rule in rules_of(d, top) {
        let scope = match &rule.scope {
            Some(s) => match Selector::read(s) {
                None => continue,
                s => s,
            },
            None => None,
        };
        for (part, s) in rule.selectors.iter().enumerate() {
            let Some(selector) = Selector::read(s) else { continue };
            let Some(on) = about(d, id, scope.as_ref(), &selector, patience) else { continue };
            if !(rule.media.is_empty() && on.is_empty() && selector.pseudo.is_empty()) && !rule.said(d).trim().is_empty() {
                let scope = rule.scope.as_deref().and_then(Selector::read);
                out.push(Said { rule: rule.clone(), part, media: rule.media.iter().map(|m| read_media(m)).collect(), on, selector, scope })
            }
        }
    }
    // Among equals, as they are written.
    out.sort_by_key(|s| s.selector.strength);
    out
}

/// What the rules of the artboard say of an element other than at rest, in the order they win. It reads every
/// `<style>` of the artboard: ask again when the document changed, not in every frame.
pub fn states_of(d: &Doc, id: Id) -> Vec<State> {
    let mut out: Vec<State> = vec![];
    let mut firm = HashSet::new();
    let mut patience = PATIENCE;
    for s in said_of(d, id, &mut patience) {
        let key = s.key();
        let at = out.iter().position(|x| x.key == key).unwrap_or_else(|| {
            out.push(State { key: key.clone(), media: s.media.clone(), on: s.on.clone(), pseudo: s.selector.pseudo.clone(), values: vec![], others: 0 });
            out.len() - 1
        });
        if let Some(top) = d.artboard_of(id) {
            out[at].others = out[at].others.max(count(d, top, s.scope.as_ref(), &s.selector, &mut patience).saturating_sub(1))
        }
        for (n, v, strong) in plain(decls(&s.rule.said(d))) {
            let mark = (at, n.to_string());
            if firm.contains(&mark) && !strong {
                continue;
            }
            if strong {
                firm.insert(mark);
            }
            let values = &mut out[at].values;
            match values.iter_mut().find(|x| x.0 == n) {
                Some(x) => x.1 = v.into(),
                None => values.push((n.into(), v.into())),
            }
        }
    }
    // A reset for all there is, as nearly every site has and the reader of pages too, makes nothing that shows.
    out.retain(|s| !matches!(&*s.pseudo, "before" | "after") || s.values.iter().any(|v| v.0 != "box-sizing"));
    out
}

impl NewState {
    /// The case it is for, of which no rule says anything yet.
    pub fn of(&self, id: Id) -> State {
        let (mut media, mut on, mut pseudo) = (vec![], vec![], "");
        match self {
            NewState::On(n) => on.push(On { name: (*n).into(), node: id }),
            NewState::Pseudo(p) => pseudo = p,
            NewState::Media(m) => media.push(read_media(m)),
        }
        State { key: key_of(&media, &on, pseudo), media, on, pseudo: pseudo.into(), values: vec![], others: 0 }
    }
}

/// Whether a value can stand in a rule: it closes what it opens and ends nothing.
pub fn is_value(v: &str) -> bool {
    let (mut quote, mut deep) = (None, 0);
    let mut letters = v.chars();
    while let Some(c) = letters.next() {
        match (quote, c) {
            (_, '\\') => {
                if letters.next().is_none() {
                    return false;
                }
            }
            // A quote ends with its line, and `</style` ends the sheet wherever it is.
            (_, '\n' | '\r' | '\x0c' | '<') => return false,
            (Some(q), c) => {
                if q == c {
                    quote = None
                }
            }
            (None, '"' | '\'') => quote = Some(c),
            (None, '(') => deep += 1,
            (None, ')') => deep -= 1,
            (None, '{' | '}' | ';' | '!') => return false,
            _ => {}
        }
        if deep < 0 {
            return false;
        }
    }
    !v.trim().is_empty() && quote.is_none() && deep == 0 && !v.contains("/*")
}
fn is_property(n: &str) -> bool {
    !n.is_empty() && n.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
}

/// The style of a layer is on the layer itself, which wins over any rule that does not insist.
fn insists(pseudo: &str, v: &str) -> String {
    let v = v.trim();
    if pseudo.is_empty() { format!("{v} !important") } else { v.into() }
}

fn rules_for(d: &Doc, id: Id, key: &str) -> Vec<Said> {
    let mut all = said_of(d, id, &mut { PATIENCE });
    all.retain(|s| s.key() == key);
    all
}

/// Sets a property an element has in one of its states, or takes it away for `None`, and with its last
/// property the state. False when it cannot be.
pub fn set_value(d: &mut Doc, id: Id, key: &str, name: &str, value: Option<&str>) -> bool {
    let all = rules_for(d, id, key);
    let Some(last) = all.len().checked_sub(1).filter(|_| is_property(name)) else { return false };
    let Some(v) = value else {
        take(d, all, Some(name));
        return true;
    };
    if !is_value(v) {
        return false;
    }
    // The rule that wins now, for its value to be the one that shows.
    let (mut to, mut firm) = (None, false);
    for (i, s) in all.iter().enumerate() {
        for (_, _, strong) in plain(decls(&s.rule.said(d))).filter(|x| x.0 == name) {
            if strong || !firm {
                (to, firm) = (Some(i), strong)
            }
        }
    }
    let s = &all[to.unwrap_or(last)];
    let mut said = owned(&s.rule.said(d));
    let new = insists(&s.selector.pseudo, v);
    if to.is_some() { said.iter_mut().filter(|x| x.0 == name).for_each(|x| x.1.clone_from(&new)) } else { said.push((name.into(), new)) }
    s.rule.write(d, &said);
    true
}

/// Takes away all that is said of an element in one of its states.
pub fn remove_state(d: &mut Doc, id: Id, key: &str) {
    let all = rules_for(d, id, key);
    take(d, all, None)
}

/// Takes a property out of rules, or for `None` the element. From the last on, so that no place moves.
fn take(d: &mut Doc, mut all: Vec<Said>, name: Option<&str>) {
    all.sort_by_key(|s| std::cmp::Reverse((s.rule.node, s.rule.all.start, s.part)));
    // A rule can be about it by two of its selectors.
    all.dedup_by_key(|s| (s.rule.node, s.rule.all.start, name.is_none().then_some(s.part)));
    let mut i = 0;
    while i < all.len() {
        let s = &all[i];
        let same = all[i..].iter().take_while(|o| (o.rule.node, o.rule.all.start) == (s.rule.node, s.rule.all.start)).count();
        let said = owned(&s.rule.said(d));
        let left: Vec<_> = said.iter().filter(|x| name.is_some_and(|n| x.0 != n)).cloned().collect();
        if left.len() < said.len() {
            let mine: Vec<usize> = all[i..i + same].iter().map(|o| o.part).collect();
            // The others it is about keep it.
            if left.is_empty() && mine.len() < s.rule.selectors.len() { s.rule.without(d, &mine) } else { s.rule.write(d, &left) }
        }
        i += same
    }
}

fn uses(d: &Doc, top: Id, attribute: Name, word: &str) -> usize {
    d.walk(top).filter(|i| has_word(d.attr(*i, attribute), word)).count()
}

/// `Buy now!` as `buy-now`.
fn slug(s: &str) -> String {
    let mut out = String::new();
    for w in s.to_lowercase().split(|c: char| !c.is_ascii_alphanumeric()).filter(|w| !w.is_empty()) {
        let w = if out.is_empty() { w.trim_start_matches(|c: char| c.is_ascii_digit()) } else { w };
        if !w.is_empty() && out.len() + w.len() < 24 {
            if !out.is_empty() {
                out.push('-')
            }
            out.push_str(w)
        }
    }
    if out.is_empty() { "layer".into() } else { out }
}

/// A selector for one element: its `id`, a class only it has, or one it is given.
fn own_selector(d: &mut Doc, id: Id, top: Id) -> String {
    let named = d.attr(id, name::ID);
    if !named.is_empty() && !named.contains(|c: char| c.is_whitespace()) && uses(d, top, name::ID, named) == 1 {
        return format!("#{}", escaped(named));
    }
    // A class of the document may be given to others later.
    let shared = |d: &Doc, c: &str| !d.given("", c).is_empty();
    let had = d.attr(id, name::CLASS).trim().to_string();
    if let Some(c) = had.split_ascii_whitespace().find(|c| !shared(d, c) && uses(d, top, name::CLASS, c) == 1) {
        return format!(".{}", escaped(c));
    }
    let base = slug(&d.layer_name(id));
    let new = (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}-{n}") }).find(|c| !shared(d, c) && uses(d, top, name::CLASS, c) == 0).unwrap_or_default();
    let class = if had.is_empty() { new.clone() } else { format!("{had} {new}") };
    d.set_attr(id, name::CLASS, &class);
    format!(".{new}")
}

/// Gives an element a state it has no rule for yet, with its first property.
pub fn add_state(d: &mut Doc, id: Id, new: &NewState, name: &str, value: &str) -> bool {
    let Some(top) = d.artboard_of(id).filter(|_| is_value(value) && is_property(name)) else { return false };
    if let NewState::Media(m) = new
        && !is_value(m)
    {
        return false;
    }
    let mut selector = own_selector(d, id, top);
    let mut pseudo = "";
    match new {
        NewState::On(n) => selector.push_str(&format!(":{n}")),
        NewState::Pseudo(p) => {
            selector.push_str(&format!("::{p}"));
            pseudo = p
        }
        NewState::Media(_) => {}
    }
    // Nothing is drawn before or after an element until it has a content.
    let content = if !pseudo.is_empty() && name != "content" { "content: \"\"; " } else { "" };
    let mut rule = format!("{selector} {{ {content}{name}: {} }}", insists(pseudo, value));
    let mut most = None;
    if let NewState::Media(m) = new {
        rule = format!("@media {m} {{ {rule} }}");
        most = read_media(m).max
    }
    let Some(to) = sheets_in(d, top).pop() else {
        let sheet = d.create_raw(&format!("<style>\n{rule}\n</style>"));
        let first = d.children(top).next().unwrap_or(NONE);
        d.insert(sheet, top, first);
        return true;
    };
    // A narrower window after a wider one: both apply on a phone, and the last wins.
    let narrower = most.and_then(|mine| rules_of(d, top).into_iter().find(|r| r.node == to && r.media.len() == 1 && read_media(&r.media[0]).max.is_some_and(|w| w < mine)));
    let css = d.node(to).text();
    let at = narrower.map(|r| r.start()).or_else(|| css.rfind("</style")).unwrap_or(css.len());
    let css = format!("{}\n{rule}\n{}", css[..at].trim_ascii_end(), &css[at..]);
    d.set_text(to, &css);
    true
}

/// The windows an artboard has rules for, each once, in the order they are written.
pub fn windows_of(d: &Doc, artboard: Id) -> Vec<Media> {
    let mut out: Vec<Media> = vec![];
    for m in rules_of(d, artboard).iter().filter_map(|r| r.media.last()).map(|m| read_media(m)) {
        if (m.min.is_some() || m.max.is_some()) && !out.iter().any(|x| tight(&x.text) == tight(&m.text)) {
            out.push(m)
        }
    }
    out
}

/// A window in which some `@media` apply, as near to a width as it can be.
pub fn width_for(media: &[Media], own: f32) -> f32 {
    media.iter().fold(own, |w, m| w.max(m.min.unwrap_or(0.0)).min(m.max.unwrap_or(f32::INFINITY)))
}
