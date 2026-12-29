// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the person did to a page of a site, found by looking at the page as it was read and as it is: any tool of
//! the editor changes a site this way, without knowing it is one.
use super::sizes;
use kalka_doc::{Doc, Id, Kind, NONE, Name, decls, name};
use kalka_element::{State as Case, states_of};
use kalka_sites::model::{Cannot, Dress, ENTRY, Edit, FIELD, FROM, New, Origin, Page, Picture, Piece, Reach, Side, Size, State, Style, What};
use std::collections::{HashMap, HashSet};

/// One thing that changed, as the list shows it.
#[derive(Clone, Debug)]
pub struct Made {
    /// The layers it shows on: the first is the one to look at.
    pub layers: Vec<Id>,
    pub edit: Edit,
    /// Known here already: no tool is asked.
    pub cannot: Option<Cannot>,
    back: Vec<Back>,
}
impl Made {
    /// The same change, whatever its value: a later one replaces it.
    pub fn same(&self, o: &Made) -> bool {
        self.edit.on == o.edit.on
            && match (&self.edit.what, &o.edit.what) {
                (What::Style { size: a, state: b, .. }, What::Style { size: c, state: d, .. }) => (a, b) == (c, d),
                (What::Color { id: a, .. }, What::Color { id: b, .. }) => a == b,
                (a, b) => std::mem::discriminant(a) == std::mem::discriminant(b) && !matches!(a, What::Add { .. } | What::Copy | What::Another { .. }),
            }
    }
}

impl Made {
    /// Only these properties of a style that changed.
    pub fn only(&self, some: &[String]) -> Made {
        let mut out = self.clone();
        if let What::Style { style, .. } = &mut out.edit.what {
            style.retain(|s| some.contains(&s.0))
        }
        for b in &mut out.back {
            if let Back::Style(_, all) | Back::Own(_, _, all) = b {
                all.retain(|s| some.contains(&s.0))
            }
        }
        out
    }
}

/// How the page is as it was again, for this change alone.
#[derive(Clone, Debug)]
enum Back {
    Style(Id, Vec<(String, String)>),
    Own(Id, Size, Vec<(String, String)>),
    Attr(Id, Name, Option<String>),
    Inner(Id, String),
    /// Out of the page.
    Out(Id),
    /// Again in this parent, before the first of these that is there.
    In(Id, Id, Vec<Id>),
    State(Id, String, Vec<(String, Option<String>)>),
}

/// What is known of the page, to read its changes.
pub struct Read<'a> {
    pub was: &'a Doc,
    pub now: &'a Doc,
    pub page: &'a Page,
    /// The kinds of elements that change on the whole site at once.
    pub everywhere: &'a HashSet<String>,
    /// The colours of the site: how a style says each, and what it is called there.
    pub colors: &'a [(String, String)],
    /// The layers that were selected at some time: a state is only changed there.
    pub looked: &'a HashSet<Id>,
    /// The bytes of a picture of the document.
    pub file: &'a dyn Fn(&str) -> Option<Vec<u8>>,
}

pub(super) fn said<'a>(d: &'a Doc, id: Id, n: &str) -> Option<&'a str> {
    d.node(id).attr(Name::of(n))
}
fn is_marked(d: &Doc, id: Id) -> bool {
    [FROM, FIELD, ENTRY].iter().any(|n| said(d, id, n).is_some())
}
/// Where the look of a layer comes from.
pub fn look_of(d: &Doc, id: Id) -> Origin {
    Origin::of(said(d, id, FROM), None)
}
pub fn words_of(d: &Doc, id: Id) -> Origin {
    Origin::of(said(d, id, FROM), said(d, id, FIELD))
}
/// Where its place does: the entry it is drawn for, in a list.
pub fn place_of(d: &Doc, id: Id) -> Origin {
    match said(d, id, ENTRY) {
        Some(e) => Origin::of(None, Some(e)),
        None => look_of(d, id),
    }
}
/// The layer that says where this one comes from: itself, or what holds it.
pub fn owner(d: &Doc, id: Id) -> Option<Id> {
    d.up(id).find(|i| is_marked(d, *i))
}
pub fn piece<'a>(page: &'a Page, on: &Origin) -> Option<&'a Piece> {
    match on {
        Origin::Piece { item, at } => page.parts.get(item)?.pieces.get(at),
        _ => None,
    }
}
/// Whether nothing else that is marked is in it: it is one piece with all it holds.
fn is_whole(d: &Doc, id: Id) -> bool {
    d.walk(id).skip(1).all(|i| !is_marked(d, i))
}
/// Whose piece the look of a layer belongs to.
fn dresser(d: &Doc, id: Id) -> Option<Id> {
    let o = owner(d, id)?;
    (o == id || is_whole(d, o)).then_some(o)
}

fn is_in(d: &Doc, id: Id) -> bool {
    d.has(id) && d.page_of(id).is_some()
}
fn list(css: &str) -> Vec<(&str, &str)> {
    let mut out: Vec<(&str, &str)> = vec![];
    for (n, v) in decls(css).map(|d| (d.0, d.1)) {
        match out.iter_mut().find(|o| o.0 == n) {
            Some(o) => o.1 = v,
            None => out.push((n, v)),
        }
    }
    out
}
/// What the second has otherwise; an empty value for what it no longer has.
pub fn otherwise(was: &str, now: &str) -> Vec<(String, String)> {
    let (a, b) = (list(was), list(now));
    let new = b.iter().filter(|x| !a.contains(x)).map(|x| (x.0.to_string(), x.1.to_string()));
    new.chain(a.iter().filter(|x| !b.iter().any(|y| y.0 == x.0)).map(|x| (x.0.to_string(), String::new()))).collect()
}
/// Without what only Kalka reads.
fn clean(html: &str) -> String {
    let (mut out, mut rest) = (String::with_capacity(html.len()), html);
    while let Some(i) = rest.find(" data-kalka-") {
        out += &rest[..i];
        let after = &rest[i + 1..];
        let end = after.find(|c: char| c == '=' || c == ' ' || c == '>').unwrap_or(after.len());
        rest = &after[end..];
        if let Some(v) = rest.strip_prefix('=') {
            rest = match v.chars().next() {
                Some(q @ ('"' | '\'')) => v[1..].find(q).map_or("", |e| &v[e + 2..]),
                _ => &v[v.find([' ', '>']).unwrap_or(v.len())..],
            }
        }
    }
    out + rest
}
/// The words alone, blanks put together.
fn plain(html: &str) -> String {
    let (mut out, mut tag) = (String::new(), false);
    for c in html.chars() {
        match c {
            '<' => tag = true,
            '>' if tag => tag = false,
            c if !tag => out.push(c),
            _ => {}
        }
    }
    out = kalka_doc::decode(&out);
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
/// The same without any blank: a file and a page do not put them at the same places. Nor are signs told apart that a
/// site sets by itself: WordPress shows `It's 2x3 -- so...` as `It’s 2×3 – so…`, and keeps it as it was typed.
fn close(html: &str) -> String {
    let mut out = String::new();
    for c in plain(html).chars().filter(|c| *c != ' ') {
        match c {
            '‘' | '’' | '‚' | '′' => out.push('\''),
            '“' | '”' | '„' | '″' => out.push('"'),
            '…' => out += "...",
            '×' => out.push('x'),
            '™' => out += "(tm)",
            '-' | '–' | '—' => {
                if !out.ends_with('-') {
                    out.push('-')
                }
            }
            c => out.push(c),
        }
    }
    // Two single quotes and one double are the same sign, typed.
    out.replace("''", "\"")
}

/// All that changed, in the order of the page.
pub fn read(r: &Read) -> Vec<Made> {
    let mut f = Finder { r, out: vec![], moved: HashSet::new(), sheets: false, classed: vec![] };
    for (a, b) in r.was.pages().iter().zip(r.now.pages()) {
        f.go(a.body, b.body)
    }
    f.styles();
    f.together()
}

struct Finder<'a> {
    r: &'a Read<'a>,
    out: Vec<Made>,
    moved: HashSet<Id>,
    /// The rules of the page are not those it had.
    sheets: bool,
    /// Another class, or another kind of element: only a state is known to need one.
    classed: Vec<Id>,
}
impl Finder<'_> {
    /// Without the address this computer shows the site at: a link copied from the page leads there on the real one too.
    fn real(&self, s: &str) -> String {
        let at = &self.r.page.read;
        let Some(end) = at.strip_prefix("http://127.0.0.1:").map(|r| at.len() - r.len() + r.find('/').unwrap_or(r.len())) else { return s.into() };
        if s == &at[..end] { "/".into() } else { s.replace(&format!("{}/", &at[..end]), "/") }
    }
    fn say(&mut self, layers: Vec<Id>, on: Origin, what: What, back: Vec<Back>) {
        let what = match what {
            What::Words(w) => What::Words(self.real(&w)),
            What::Link(l) => What::Link(self.real(&l)),
            w => w,
        };
        self.out.push(Made { layers, edit: Edit { on, what }, cannot: None, back })
    }
    fn refuse(&mut self, id: Id, what: What, why: Cannot, back: Vec<Back>) {
        self.out.push(Made { layers: vec![id], edit: Edit { on: Origin::Unknown, what }, cannot: Some(why), back })
    }
    /// A node that is in both. What did not change inside is not gone through.
    fn go(&mut self, was: Id, now: Id) {
        let (a, b) = (self.r.was, self.r.now);
        if was == now && a.node(was).rev() == b.node(now).rev() {
            return;
        }
        if b.node(now).kind() == Kind::Raw {
            self.sheets |= a.node(was).text() != b.node(now).text();
            return;
        }
        if b.node(now).kind() == Kind::Element {
            self.one(now)
        }
        // It says a field from now on: its words are that, and nobody's.
        if b.attr(now, name::KALKA_SHOW) != a.attr(now, name::KALKA_SHOW) || b.has_attr(now, name::KALKA_SHOW) != a.has_attr(now, name::KALKA_SHOW) {
            return self.shown(now);
        }
        if a.is_text_layer(was) && b.is_text_layer(now) && !self.apart(now) {
            return self.words(now);
        }
        // Words beside layers have no name of their own: they are those of what holds them.
        let loose = |d: &Doc, id: Id| d.children(id).filter(|c| d.node(*c).kind() == Kind::Text).map(|c| d.node(c).text().trim().to_string()).collect::<String>();
        if loose(a, was) != loose(b, now) {
            self.beside(now)
        }
        let raw = |d: &Doc, id: Id| d.children(id).filter(|c| d.node(*c).kind() == Kind::Raw).collect::<Vec<_>>();
        self.sheets |= raw(a, was) != raw(b, now);
        self.children(was, now);
        for c in b.children(now).filter(|c| b.node(*c).kind() != Kind::Text) {
            if is_in(a, c) {
                self.go(c, c)
            }
        }
    }
    /// The layer itself: its style, where it leads, its picture.
    fn one(&mut self, id: Id) {
        let (a, b) = (self.r.was, self.r.now);
        let mut style = otherwise(&sizes::base(a, id), &sizes::base(b, id));
        if b.is_artboard(id) || b.parent(id).is_some_and(|p| b.is_artboard(p)) {
            // The colours of the site are tried on the whole page.
            let (named, rest): (Vec<_>, Vec<_>) = style.into_iter().partition(|s| self.r.colors.iter().any(|c| c.0 == s.0));
            for (n, value) in named {
                let was = a.style(id, &n).to_string();
                if let Some((_, color)) = self.r.colors.iter().find(|c| c.0 == n).filter(|_| !value.is_empty()) {
                    self.say(vec![id], Origin::Unknown, What::Color { id: color.clone(), value }, vec![Back::Style(id, vec![(n, was)])])
                }
            }
            style = rest
        }
        // The artboard is the window the page is seen in, and not of the site.
        if b.is_artboard(id) {
            return;
        }
        if a.attr(id, name::CLASS) != b.attr(id, name::CLASS) || a.node(id).tag_name() != b.node(id).tag_name() {
            self.classed.push(id)
        }
        let back = Back::Style(id, style.iter().map(|s| (s.0.clone(), a.style(id, &s.0).to_string())).collect());
        self.look(id, style, Size::All, back);
        self.own(id);
        let new = |n: Name| (a.node(id).attr(n) != b.node(id).attr(n)).then(|| b.attr(id, n).to_string());
        let old = |n: Name| Back::Attr(id, n, a.node(id).attr(n).map(String::from));
        if let Some(to) = new(name::HREF).filter(|to| self.real(to) != self.real(a.attr(id, name::HREF))) {
            let on = owner(b, id).map_or(Origin::Unknown, |o| look_of(b, o));
            self.say(vec![id], on, What::Link(to), vec![old(name::HREF)])
        }
        let (src, alt) = (new(name::SRC), new(Name::of("alt")));
        if b.node(id).tag() == "img" && !b.has_attr(id, name::KALKA_SHOW) && (src.is_some() || alt.is_some()) {
            let on = owner(b, id).map_or(Origin::Unknown, |o| words_of(b, o));
            let there = piece(self.r.page, &on).and_then(|p| p.picture.clone());
            let picture = match &src {
                Some(s) => self.picture(s),
                None => there.map(Picture::There),
            };
            let back = vec![old(name::SRC), old(Name::of("alt"))];
            match picture {
                Some(p) => self.say(vec![id], on, What::Picture { picture: p, alt }, back),
                None => self.refuse(id, What::Link(src.unwrap_or_default()), Cannot::Unknown, back),
            }
        }
    }
    /// The field it shows, or words of its own again.
    fn shown(&mut self, id: Id) {
        let (a, b) = (self.r.was, self.r.now);
        let field = Some(b.attr(id, name::KALKA_SHOW)).filter(|f| !f.is_empty()).map(String::from);
        let mut back = vec![Back::Attr(id, name::KALKA_SHOW, None)];
        match a.node(id).tag() {
            "img" => back.push(Back::Attr(id, name::SRC, a.node(id).attr(name::SRC).map(String::from))),
            _ => back.push(Back::Inner(id, a.inner_html(id))),
        }
        self.say(vec![id], look_of(b, id), What::Show(field), back)
    }
    /// What it has otherwise on a tablet and on a phone.
    fn own(&mut self, id: Id) {
        for size in [Size::Tablet, Size::Phone] {
            let own = sizes::own(self.r.now, id, size);
            let back = Back::Own(id, size, own.iter().map(|o| (o.0.clone(), String::new())).collect());
            self.look(id, own, size, back)
        }
    }
    fn look(&mut self, id: Id, style: Vec<(String, String)>, size: Size, back: Back) {
        let b = self.r.now;
        if !style.is_empty() {
            let on = dresser(b, id).map_or(Origin::Unknown, |o| look_of(b, o));
            let ours = style.iter().any(|s| s.1.contains("url(") && !s.1.contains("://"));
            let reach = if piece(self.r.page, &on).is_some_and(|p| self.r.everywhere.contains(&p.shared) && !p.shared.is_empty()) { Reach::Everywhere } else { Reach::Here };
            let what = What::Style { style, size, state: State::Always, reach };
            // A picture behind a layer has no library to go to.
            if ours { self.refuse(id, what, Cannot::Kind, vec![back]) } else { self.say(vec![id], on, what, vec![back]) }
        }
    }
    fn picture(&self, src: &str) -> Option<Picture> {
        let name = src.trim_start_matches("../");
        if name.contains("://") {
            return Some(Picture::There(kalka_sites::model::There { address: src.into(), ..Default::default() }));
        }
        if name.starts_with("data:") {
            let (bytes, mime) = kalka_export::Links::new(&|_| None, "", true, "").bytes(name)?;
            return Some(Picture::New { name: format!("picture.{}", mime.rsplit('/').next()?.split('+').next()?), bytes });
        }
        Some(Picture::New { name: name.rsplit('/').next()?.into(), bytes: (self.r.file)(name)? })
    }
    /// Words with others inside them that come from another place: each is changed where it is.
    fn apart(&self, id: Id) -> bool {
        let (a, b) = (self.r.was, self.r.now);
        let inside = |d: &Doc| d.children(id).filter(|c| d.node(*c).kind() == Kind::Element).collect::<Vec<_>>();
        let (all, own) = (inside(a), is_marked(b, id));
        let loose = a.children(id).any(|c| a.node(c).kind() == Kind::Text && !a.node(c).text().trim().is_empty());
        let whole = || loose && piece(self.r.page, &words_of(b, id)).is_some_and(|p| p.words.is_some());
        own && !all.is_empty() && all == inside(b) && !whole() && all.iter().all(|c| is_marked(a, *c) || a.node(*c).tag() != "br" && a.text_of(*c).trim().is_empty())
    }
    /// What a field becomes when it is shown with something around it: `“{quote}”`, `{price} a month`.
    fn bare(&self, on: &Origin, was: &str, now: &str) -> Option<String> {
        let Origin::Field { item, field } = on else { return Some(now.into()) };
        let value = self.r.page.parts.get(item).and_then(|p| p.fields.iter().find(|f| f.id == *field)).map(|f| match &f.value {
            kalka_sites::model::Value::Text(t) => plain(&{
                let mut out = String::new();
                kalka_doc::escape_text(&mut out, t);
                out
            }),
            _ => String::new(),
        });
        let (was, value) = (plain(was), value.unwrap_or_default());
        let Some((before, after)) = was.split_once(value.as_str()).filter(|x| !value.is_empty() && (!x.0.is_empty() || !x.1.is_empty())) else { return Some(now.into()) };
        let mut out = now.trim();
        // Quotes and the like stay whether they were typed again or not; words that went would come back.
        let sign = |t: &str| !t.contains(char::is_alphanumeric);
        for (there, cut) in [(before.trim(), out.strip_prefix(before.trim())), (after.trim(), None)] {
            match cut {
                Some(c) => out = c.trim(),
                None if there == after.trim() && out.ends_with(there) => out = out[..out.len() - there.len()].trim(),
                None if sign(there) => {}
                None => return None,
            }
        }
        Some(out.into())
    }
    /// The words of a layer: those of the piece it is, or is in, or of what holds them inside it.
    fn words(&mut self, id: Id) {
        let (a, b) = (self.r.was, self.r.now);
        let inner = |d: &Doc, i: Id| clean(&d.inner_html(i));
        let (was, now) = (inner(a, id), inner(b, id));
        if was == now {
            return;
        }
        let top = owner(b, id);
        let on = top.map_or(Origin::Unknown, |o| words_of(b, o));
        let known = piece(self.r.page, &on).and_then(|p| p.words.as_deref());
        // The piece says which words are its own: a button keeps them in a link inside it.
        let above = a.up(id).take_while(|i| Some(*i) != top.and_then(|t| a.parent(t))).skip(1).collect::<Vec<_>>();
        let around: Vec<Id> = above.into_iter().rev().chain(a.walk(id)).filter(|i| a.node(*i).kind() == Kind::Element).collect();
        let host = known.and_then(|w| {
            let exact = around.iter().rev().find(|i| inner(a, **i).trim() == w.trim());
            let same = || around.iter().rev().find(|i| close(&inner(a, **i)) == close(w));
            // `© {year} Us`: what the code works out is not said the same on the page.
            exact.or_else(same).copied().or_else(|| (top == Some(id) && w.contains('{')).then_some(id))
        });
        let host = match (known, host) {
            (None, _) => id,
            (_, Some(h)) if is_in(b, h) => h,
            // Written over whole: what is left is the words.
            (_, Some(_)) => id,
            // Only a part of what the piece says.
            (Some(_), None) => return self.refuse(id, What::Words(now), Cannot::Unknown, vec![Back::Inner(id, a.inner_html(id))]),
        };
        if host != id && a.is_inside(host, id) {
            // What is around the words, inside the layer.
            for i in b.up(host).take_while(|i| *i != id).collect::<Vec<_>>() {
                if is_in(a, i) {
                    self.one(i)
                }
            }
        }
        let new = inner(b, host);
        if new != inner(a, host) || !is_in(a, host) {
            let back = vec![Back::Inner(host, a.inner_html(host))];
            let whole = new.contains('<') || is_in(a, host) && inner(a, host).contains('<');
            match if whole { Some(new.trim().to_string()) } else { self.bare(&on, &inner(a, host), new.trim()) } {
                Some(w) => self.say(vec![id], on, What::Words(w), back),
                None => self.refuse(id, What::Words(new.trim().into()), Cannot::Given, back),
            }
        }
    }
    /// The words beside a picture or an icon, as in most buttons: the piece says them without it, and it stays there.
    fn beside(&mut self, id: Id) {
        let (a, b) = (self.r.was, self.r.now);
        // What is said, from its first word to its last one, unless a picture is between them.
        let said = |d: &Doc| {
            let says = |c: &Id| d.node(*c).kind() == Kind::Text && !d.node(*c).text().trim().is_empty() || d.is_layer(*c) && !d.text_of(*c).trim().is_empty();
            let all: Vec<Id> = d.children(id).collect();
            let (from, to) = (all.iter().position(says)?, all.iter().rposition(says)?);
            let one = |c: &Id| {
                if d.is_layer(*c) {
                    return (says(c) || d.node(*c).tag() == "br").then(|| clean(&d.outer_html(*c)));
                }
                let mut text = String::new();
                kalka_doc::escape_text(&mut text, d.node(*c).text());
                Some(text)
            };
            all[from..=to].iter().map(one).collect::<Option<String>>()
        };
        let back = vec![Back::Inner(id, a.inner_html(id))];
        let on = owner(b, id).map_or(Origin::Unknown, |o| words_of(b, o));
        // Words the tool keeps with their picture would lose it.
        let own = piece(self.r.page, &on).and_then(|p| p.words.as_deref()).is_some_and(|w| !w.contains("<img") && !w.contains("<svg") && said(a).is_some_and(|s| close(&s) == close(w)));
        // A field says its words beside what the page has there.
        if let (Origin::Field { .. }, true) = (&on, is_marked(b, id)) {
            let alone = |d: &Doc| {
                let mut all = d.children(id).filter(|c| d.node(*c).kind() == Kind::Text && !d.node(*c).text().trim().is_empty());
                let mut text = String::new();
                kalka_doc::escape_text(&mut text, d.node(all.next()?).text().trim());
                all.next().is_none().then_some(text)
            };
            let new = alone(b);
            return match alone(a).zip(new.as_deref()).and_then(|(was, new)| self.bare(&on, &was, new)) {
                Some(w) => self.say(vec![id], on, What::Words(w), back),
                None => self.refuse(id, What::Words(new.unwrap_or_default()), Cannot::Given, back),
            };
        }
        match said(b).filter(|_| own) {
            Some(new) => self.say(vec![id], on, What::Words(new.trim().into()), back),
            None => self.refuse(id, What::Words(clean(&b.inner_html(id))), Cannot::Unknown, back),
        }
    }
    /// What came, went and moved among the children of a node.
    fn children(&mut self, was: Id, now: Id) {
        let (a, b) = (self.r.was, self.r.now);
        let (before, after): (Vec<Id>, Vec<Id>) = (a.layers(was).collect(), b.layers(now).collect());
        if before == after {
            return;
        }
        for (i, id) in before.iter().enumerate().filter(|(_, id)| !is_in(b, **id)) {
            let back = vec![Back::In(*id, was, before[i + 1..].to_vec())];
            self.say(vec![*id], place_of(a, *id), What::Remove, back)
        }
        // Those that kept their order stay; the fewest move.
        let kept: Vec<(usize, Id)> = after.iter().filter_map(|id| Some((before.iter().position(|b| b == id)?, *id))).collect();
        let stay = longest(&kept);
        let mut new: Vec<Id> = vec![];
        for (i, id) in after.iter().enumerate() {
            if !is_in(a, *id) {
                new.push(*id);
                if after.get(i + 1).is_none_or(|n| is_in(a, *n)) {
                    self.came(&std::mem::take(&mut new), now, &after)
                }
            } else if !stay.contains(id) && self.moved.insert(*id) {
                let from = a.parent(*id).unwrap_or(was);
                let next = a.layers(from).skip_while(|x| x != id).skip(1).collect();
                let back = vec![Back::In(*id, from, next)];
                let near = near(b, &after, i, i, &|n| is_in(a, n));
                match near {
                    Some((near, side)) => self.say(vec![*id], place_of(b, *id), What::Move { near: place_of(b, near), side }, back),
                    None => self.refuse(*id, What::Copy, Cannot::Unknown, back),
                }
            }
        }
    }
    /// Layers side by side that the page did not have.
    fn came(&mut self, new: &[Id], holder: Id, all: &[Id]) {
        let (a, b) = (self.r.was, self.r.now);
        let Some(first) = all.iter().position(|i| Some(i) == new.first()) else { return };
        let near = near(b, all, first, first + new.len() - 1, &|n| is_in(a, n)).map(|(n, side)| (place_of(b, n), side));
        // A box put around what was there would take it away with it.
        if new.iter().any(|n| b.walk(*n).any(|i| b.node(i).kind() != Kind::Text && is_in(a, i))) {
            return self.refuse(new[0], What::Copy, Cannot::Kind, vec![]);
        }
        let (mut told, mut rest): (Vec<Made>, Vec<Id>) = (vec![], vec![]);
        for id in new {
            match self.copied(*id, all, &near) {
                Some(m) => {
                    if !rest.is_empty() {
                        told.push(self.fresh(std::mem::take(&mut rest), holder, &near))
                    }
                    told.push(m)
                }
                None => rest.push(*id),
            }
        }
        if !rest.is_empty() {
            told.push(self.fresh(rest, holder, &near))
        }
        // Each goes right after the same one: the last to go there is the first.
        if near.is_some_and(|n| n.1 == Side::After) {
            told.reverse()
        }
        self.out.extend(told)
    }
    /// Layers of the design that come from nothing of the page.
    fn fresh(&self, all: Vec<Id>, holder: Id, near: &Option<(Origin, Side)>) -> Made {
        let b = self.r.now;
        let new: Option<Vec<New>> = all.iter().map(|i| self.new(*i, 0)).collect();
        let back = all.iter().map(|i| Back::Out(*i)).collect();
        let made = |on: Origin, what: What, cannot: Option<Cannot>| Made { layers: all.clone(), edit: Edit { on, what }, cannot, back };
        match (new, near.clone()) {
            (Some(new), Some((near, side))) => made(near, What::Add { new, side }, None),
            // A page with nothing in it says so itself.
            (Some(new), None) if matches!(look_of(b, holder), Origin::Piece { at, .. } if at.is_empty()) => made(look_of(b, holder), What::Add { new, side: Side::After }, None),
            // In a box of the site that is empty, nothing says where.
            (new, _) => made(look_of(b, holder), What::Copy, Some(if new.is_none() { Cannot::Kind } else { Cannot::Unknown })),
        }
    }
    /// A layer that is one more of another of the page.
    fn copied(&self, id: Id, all: &[Id], near: &Option<(Origin, Side)>) -> Option<Made> {
        let (a, b) = (self.r.was, self.r.now);
        let on = place_of(b, id);
        if on == Origin::Unknown {
            return None;
        }
        let made = |on: &Origin, what: What, cannot: Option<Cannot>| Some(Made { layers: vec![id], edit: Edit { on: on.clone(), what }, cannot, back: vec![Back::Out(id)] });
        let of: Vec<Id> = all.iter().copied().filter(|o| is_in(a, *o) && place_of(b, *o) == on).collect();
        let same = |o: &&Id| clean(&b.outer_html(**o)) == clean(&b.outer_html(id));
        if !self.r.page.copies {
            // Beside the one it was copied from, a copy is all it is.
            return of.iter().find(same).and_then(|_| made(&on, What::Copy, None));
        }
        let from = of.iter().find(same).or(of.first()).copied().or_else(|| a.pages().iter().flat_map(|p| a.walk(p.body)).find(|o| place_of(a, *o) == on))?;
        let edits = self.unlike(from, id)?;
        let Some((near, side)) = near else { return made(&on, What::Copy, Some(Cannot::Unknown)) };
        match edits {
            Ok(edits) if edits.is_empty() && *near == on => made(&on, What::Copy, None),
            Ok(edits) => {
                let or = match near {
                    Origin::Piece { .. } => self.new(id, 0).into_iter().collect(),
                    _ => vec![],
                };
                made(&on, What::Another { edits, or, near: near.clone(), side: *side }, None)
            }
            // What it became can still be made anew where the site lets one add something.
            Err(_) if matches!(near, Origin::Piece { .. }) => None,
            Err(why) => made(&on, What::Copy, Some(why)),
        }
    }
    /// What a copy has otherwise than the layer it comes from, as edits of that one. Nothing when it is no longer one.
    fn unlike(&self, from: Id, copy: Id) -> Option<Result<Vec<Edit>, Cannot>> {
        let mut d = self.r.was.apart();
        if !alike(&d, from, self.r.now, copy) {
            return None;
        }
        turn(&mut d, from, self.r.now, copy);
        let none = (HashSet::new(), HashSet::new());
        let r = Read { now: &d, everywhere: &none.0, colors: &[], looked: &none.1, was: self.r.was, page: self.r.page, file: self.r.file };
        let mut f = Finder { r: &r, out: vec![], moved: HashSet::new(), sheets: false, classed: vec![] };
        f.go(from, from);
        if !f.classed.is_empty() {
            return Some(Err(Cannot::Kind));
        }
        Some(f.together().into_iter().map(|m| m.cannot.map_or(Ok(m.edit), Err)).collect())
    }
    /// All the look of something new: what it has at every size, and what another size or the pointer changes.
    fn dress(&self, id: Id) -> Dress {
        let d = self.r.now;
        let base: Style = list(&sizes::base(d, id)).into_iter().map(|(n, v)| (n.into(), v.into())).collect();
        let mut looks = vec![];
        for size in [Size::Tablet, Size::Phone] {
            // What a computer has and this size has not: there it is as if nothing was said.
            let own: Style = sizes::own(d, id, size).into_iter().map(|(n, v)| if v.is_empty() { (n.clone(), unsaid(&n).into()) } else { (n, v) }).collect();
            if !own.is_empty() {
                looks.push((size, State::Always, own))
            }
        }
        for (n, state) in [(kalka_export::plain::HOVER, State::Hover), (kalka_export::plain::FOCUS, State::Focus), (kalka_export::plain::PRESSED, State::Pressed)] {
            let own: Style = said(d, id, n).map_or(vec![], |s| list(s).into_iter().map(|(n, v)| (n.into(), v.into())).collect());
            if !own.is_empty() {
                looks.push((Size::All, state, own))
            }
        }
        Dress { base, looks }
    }
    /// A layer of the design in what every tool has.
    fn new(&self, id: Id, deep: usize) -> Option<New> {
        let d = self.r.now;
        if deep > 40 {
            return None;
        }
        let mut style = self.dress(id);
        let tag = d.node(id).tag();
        if tag == "img" {
            return Some(New::Picture { picture: self.picture(d.attr(id, name::SRC))?, alt: d.attr(id, Name::of("alt")).into(), style });
        }
        if tag == "svg" {
            let html = d.outer_html(id);
            let (open, rest) = html.trim().split_at(html.find('>')?);
            // Its look is said apart, with what it has at other sizes.
            let open: String = attributes(open).filter(|a| !a.starts_with("style=") && !a.starts_with("data-") && !a.starts_with("class=")).map(|a| format!(" {a}")).collect();
            return Some(New::Drawing { svg: format!("<svg{open}{rest}"), style });
        }
        if matches!(tag, "video" | "canvas" | "input" | "select" | "textarea" | "iframe" | "audio") {
            return None;
        }
        let link = self.real(d.attr(id, name::HREF));
        if d.is_text_layer(id) {
            let mut html = self.real(&clean(&d.inner_html(id)));
            if tag == "a" || tag == "button" {
                return Some(New::Button { html, link, style });
            }
            // A title that leads somewhere.
            if let Some(to) = said(d, id, "data-kalka-to").filter(|t| !t.is_empty() && !html.contains("<a ")) {
                html = format!("<a href=\"{}\">{html}</a>", to.replace('&', "&amp;").replace('"', "&quot;"))
            }
            let level = tag.strip_prefix('h').and_then(|l| l.parse().ok()).filter(|l| (1..=6).contains(l)).unwrap_or(0);
            return Some(New::Words { level, html, style });
        }
        let kids: Vec<Id> = d.layers(id).collect();
        // A box with words alone, that leads somewhere or looks like a button.
        if let [only] = kids[..]
            && (tag == "a" || tag == "button")
            && d.is_text_layer(only)
        {
            // Its letters are those of the words in it.
            let words = self.dress(only);
            for (n, v) in words.base {
                if is_of_letters(&n) && style.get(&n).is_none() {
                    style.base.push((n, v))
                }
            }
            return Some(New::Button { html: clean(&d.inner_html(only)), link, style });
        }
        let mut inner = self.behind(&mut style)?;
        inner.extend(kids.into_iter().map(|k| self.new(k, deep + 1)).collect::<Option<Vec<_>>>()?);
        // One link cannot be in another.
        let link = if inner.iter().any(leads) { String::new() } else { link };
        Some(New::Box { name: d.attr(id, name::KALKA_NAME).into(), link, style, inner })
    }
    /// The picture a box has behind it, as a layer of its own under the others: a site takes pictures, not files
    /// named in a style.
    fn behind(&self, s: &mut Dress) -> Option<Vec<New>> {
        let Some(at) = s.base.iter().position(|x| matches!(x.0.as_str(), "background" | "background-image") && x.1.contains("url(") && !x.1.contains("://")) else { return Some(vec![]) };
        let all: Vec<String> = kalka_style::value::list(&s.base[at].1).into_iter().map(String::from).collect();
        let file = all.iter().position(|l| l.contains("url("))?;
        let src = all[file].split_once("url(")?.1.split_once(')')?.0.trim().trim_matches(['"', '\'']).to_string();
        let picture = self.picture(&src)?;
        let own = |n: &str| s.get(n).map(|v| kalka_style::value::list(v).nth(file).unwrap_or(v).to_string());
        let (size, spot) = (own("background-size"), own("background-position"));
        let fit = match size.as_deref() {
            Some("contain") => "contain",
            Some("100% 100%") => "fill",
            _ if all[file].contains("contain") => "contain",
            _ => "cover",
        };
        let round = s.base.iter().filter(|x| x.0.contains("radius")).cloned().collect::<Vec<_>>();
        let layer = |more: &[(&str, &str)]| {
            let mut all: Style = [("position", "absolute"), ("top", "0"), ("left", "0"), ("width", "100%"), ("height", "100%"), ("z-index", "-1")].iter().chain(more).map(|(n, v)| (n.to_string(), v.to_string())).collect();
            all.extend(round.clone());
            Dress::from(all)
        };
        let mut out = vec![New::Picture { picture, alt: String::new(), style: layer(&[("object-fit", fit), ("object-position", spot.as_deref().unwrap_or("50% 50%"))]) }];
        // What was painted over it stays over it.
        if file > 0 {
            out.push(New::Box { name: String::new(), link: String::new(), style: layer(&[("background-image", &all[..file].join(", "))]), inner: vec![] })
        }
        let under = all[file + 1..].join(", ");
        s.base.retain(|x| !matches!(x.0.as_str(), "background" | "background-image" | "background-size" | "background-position" | "background-repeat"));
        if !under.is_empty() {
            s.base.push((if under.contains("gradient(") { "background-image" } else { "background-color" }.into(), under))
        }
        // They are under what the box holds, and not under the box.
        for (n, v) in [("position", "relative"), ("z-index", "1")] {
            if s.get(n).is_none_or(|x| x == "static" || x == "auto") {
                s.base.retain(|x| x.0 != n);
                s.base.push((n.into(), v.into()))
            }
        }
        Some(out)
    }

    /// What the rules say: under the pointer, on a phone. They change where a layer was selected.
    fn styles(&mut self) {
        let (a, b) = (self.r.was, self.r.now);
        let sheets = a.sheets() != b.sheets();
        let mut classed = std::mem::take(&mut self.classed);
        let mut any = false;
        if !self.sheets && !sheets {
            return self.classes(classed);
        }
        let mut looked: Vec<Id> = self.r.looked.iter().copied().filter(|i| is_in(a, *i) && is_in(b, *i) && b.is_layer(*i)).collect();
        looked.sort_unstable();
        for id in looked {
            let (was, now) = (states_of(a, id), states_of(b, id));
            for key in was.iter().chain(&now).map(|s| &s.key).collect::<std::collections::BTreeSet<_>>() {
                let of = |all: &[Case]| all.iter().find(|s| s.key == *key).cloned();
                let (old, new) = (of(&was), of(&now));
                let Some(case) = new.as_ref().or(old.as_ref()) else { continue };
                let css = |s: &Option<Case>| s.iter().flat_map(|s| &s.values).map(|(n, v)| format!("{n}:{}", v.trim_end_matches("!important").trim())).collect::<Vec<_>>().join(";");
                let style = otherwise(&css(&old), &css(&new));
                if style.is_empty() {
                    continue;
                }
                any = true;
                classed.retain(|c| *c != id);
                let had = |n: &str| old.as_ref().and_then(|s| s.values.iter().find(|v| v.0 == n)).map(|v| v.1.trim_end_matches("!important").trim().to_string());
                let back = vec![Back::State(id, key.clone(), style.iter().map(|s| (s.0.clone(), had(&s.0))).collect())];
                let on = dresser(b, id).map_or(Origin::Unknown, |o| look_of(b, o));
                let (size, state, known) = when(case, id);
                let what = What::Style { style, size, state, reach: Reach::Here };
                if known { self.say(vec![id], on, what, back) } else { self.refuse(id, what, Cannot::Kind, back) }
            }
        }
        self.classes(classed);
        if sheets || !any {
            let top = b.pages().first().map_or(NONE, |p| b.layers(p.body).next().unwrap_or(p.body));
            self.refuse(top, What::Style { style: vec![], size: Size::All, state: State::Always, reach: Reach::Everywhere }, Cannot::Kind, vec![])
        }
    }
    fn classes(&mut self, all: Vec<Id>) {
        for id in all {
            let back = vec![Back::Attr(id, name::CLASS, self.r.was.node(id).attr(name::CLASS).map(String::from))];
            self.refuse(id, What::Style { style: vec![], size: Size::All, state: State::Always, reach: Reach::Here }, Cannot::Kind, back)
        }
    }
    /// One change for all that is shared, and for each colour of the site.
    fn together(self) -> Vec<Made> {
        let mut out: Vec<Made> = vec![];
        for m in self.out {
            let shared = match &m.edit.what {
                What::Style { reach: Reach::Everywhere, .. } if m.cannot.is_none() => piece(self.r.page, &m.edit.on).map(|p| p.shared.clone()),
                What::Color { id, .. } => Some(format!("color {id}")),
                // The same element in each line of a list.
                What::Show(_) => Some(String::new()),
                _ => None,
            };
            let same = shared.as_ref().and_then(|s| {
                out.iter_mut().find(|o| match (&o.edit.what, &m.edit.what) {
                    (What::Color { id: a, .. }, What::Color { id: b, .. }) => a == b,
                    (What::Show(_), What::Show(_)) => o.edit.on == m.edit.on,
                    (What::Style { reach: Reach::Everywhere, size: a, state: b, .. }, What::Style { size: c, state: d, .. }) => (a, b) == (c, d) && piece(self.r.page, &o.edit.on).is_some_and(|p| p.shared == *s),
                    _ => false,
                })
            });
            match same {
                Some(o) => {
                    o.layers.extend(m.layers);
                    o.back.extend(m.back)
                }
                None => out.push(m),
            }
        }
        out
    }
}

/// Something in it leads somewhere already.
fn leads(n: &New) -> bool {
    match n {
        New::Box { link, inner, .. } => !link.is_empty() || inner.iter().any(leads),
        New::Button { link, .. } => !link.is_empty(),
        New::Words { html, .. } => html.contains("<a "),
        _ => false,
    }
}
/// What letters look like, and not the box around them.
fn is_of_letters(n: &str) -> bool {
    n.starts_with("font") || n.starts_with("text-") || matches!(n, "color" | "line-height" | "letter-spacing" | "white-space" | "word-spacing")
}
/// What an element has of a property nobody gives it.
fn unsaid(n: &str) -> &'static str {
    match n {
        "width" | "height" | "top" | "right" | "bottom" | "left" | "inset" | "z-index" | "flex-basis" | "align-self" | "justify-self" | "aspect-ratio" => "auto",
        "max-width" | "max-height" | "transform" | "box-shadow" | "text-shadow" | "background-image" | "filter" | "backdrop-filter" | "text-transform" | "border-style" | "float" => "none",
        "min-width" | "min-height" | "flex-grow" | "order" | "border-width" | "border-radius" => "0",
        "opacity" | "flex-shrink" => "1",
        "background-color" => "transparent",
        "position" => "static",
        "display" => "block",
        "flex-direction" => "row",
        "flex-wrap" => "nowrap",
        "overflow" => "visible",
        "align-items" | "justify-content" | "align-content" | "line-height" | "letter-spacing" | "font-style" | "white-space" => "normal",
        n if ["padding", "margin", "gap", "row-gap", "column-gap", "border"].iter().any(|p| n.starts_with(p)) => "0",
        _ => "initial",
    }
}
/// The attributes of an opening tag, as they are written.
fn attributes(open: &str) -> impl Iterator<Item = &str> {
    let mut rest = open.split_once(char::is_whitespace).map_or("", |o| o.1).trim();
    std::iter::from_fn(move || {
        let end = match rest.find(['=', ' ', '\n', '\t'])? {
            i if rest[i..].starts_with("=\"") => rest[i + 2..].find('"').map(|e| i + e + 3)?,
            i => i,
        };
        let one = &rest[..end];
        rest = rest[end..].trim();
        Some(one)
    })
}

/// The size and the state a rule is for, and whether a site has such a case.
fn when(c: &Case, id: Id) -> (Size, State, bool) {
    let size = match &c.media[..] {
        [] => Some(Size::All),
        [m] if m.min.is_none() => m.max.map(|w| if w <= 700.0 { Size::Phone } else { Size::Tablet }).filter(|_| m.max.is_some_and(|w| w <= 1100.0)),
        _ => None,
    };
    let state = match &c.on[..] {
        [] => Some(State::Always),
        [o] if o.node == id => match o.name.as_str() {
            "hover" => Some(State::Hover),
            "focus" | "focus-visible" => Some(State::Focus),
            "active" => Some(State::Pressed),
            _ => None,
        },
        _ => None,
    };
    (size.unwrap_or_default(), state.unwrap_or_default(), size.is_some() && state.is_some() && c.pseudo.is_empty())
}

/// The neighbour that says where something is: the one before, else the one after.
fn near(d: &Doc, all: &[Id], first: usize, last: usize, there: &dyn Fn(Id) -> bool) -> Option<(Id, Side)> {
    let good = |i: &Id| there(*i) && place_of(d, *i) != Origin::Unknown;
    let before = first.checked_sub(1).and_then(|i| all.get(i)).copied().filter(|i| good(i)).map(|i| (i, Side::After));
    before.or_else(|| all.get(last + 1).copied().filter(|i| good(i)).map(|i| (i, Side::Before)))
}
/// Those of a row that need not move for it to be in order.
fn longest(row: &[(usize, Id)]) -> HashSet<Id> {
    let mut best: Vec<(usize, Option<usize>)> = vec![];
    for i in 0..row.len() {
        let from = (0..i).filter(|j| row[*j].0 < row[i].0).max_by_key(|j| best[*j].0);
        best.push((from.map_or(1, |j| best[j].0 + 1), from))
    }
    let mut at = (0..best.len()).max_by_key(|i| best[*i].0);
    let mut out = HashSet::new();
    while let Some(i) = at {
        out.insert(row[i].1);
        at = best[i].1
    }
    out
}

/// Takes one change back, and leaves the others: a step like any other.
/// Other things in a layer, from what is written.
fn inner(d: &mut Doc, id: Id, html: &str) {
    let (old, part) = (d.children(id).collect::<Vec<_>>(), d.create("div"));
    d.read_inner(html, part);
    old.into_iter().for_each(|o| d.remove(o));
    for c in d.children(part).collect::<Vec<_>>() {
        let c = d.copy(c);
        d.insert(c, id, NONE)
    }
}
/// What it said, before another field was chosen for it. Within the step that is open.
pub fn as_it_was(d: &mut Doc, was: &Doc, id: Id) {
    if !d.has_attr(id, name::KALKA_SHOW) || !is_in(was, id) {
        return;
    }
    d.remove_attr(id, name::KALKA_SHOW);
    match was.node(id).attr(name::SRC) {
        Some(src) if was.node(id).tag() == "img" => d.set_attr(id, name::SRC, src),
        _ => inner(d, id, &was.inner_html(id)),
    }
}
pub fn take_back(d: &mut Doc, m: &Made) {
    d.without_last(|d| back(d, m))
}
fn back(d: &mut Doc, m: &Made) {
    d.begin("Undo");
    undo(d, m)
}
/// The same within the step that is open.
pub fn undo(d: &mut Doc, m: &Made) {
    for b in &m.back {
        match b {
            Back::Style(id, all) if is_in(d, *id) => sizes::set_base(d, *id, all),
            Back::Own(id, size, all) if is_in(d, *id) => sizes::set_own(d, *id, *size, all),
            Back::Attr(id, n, Some(v)) if is_in(d, *id) => d.set_attr(*id, *n, v),
            Back::Attr(id, n, None) if is_in(d, *id) => d.remove_attr(*id, *n),
            Back::Inner(id, html) if is_in(d, *id) => inner(d, *id, html),
            Back::Out(id) if is_in(d, *id) => d.remove(*id),
            Back::In(id, parent, next) if d.has(*id) && is_in(d, *parent) => {
                let before = next.iter().copied().find(|n| d.parent(*n) == Some(*parent)).unwrap_or(NONE);
                if d.parent(*id).is_some() {
                    d.move_to(*id, *parent, before);
                } else {
                    d.insert(*id, *parent, before)
                }
            }
            Back::State(id, key, all) if is_in(d, *id) => {
                for (n, v) in all {
                    kalka_element::set_value(d, *id, key, n, v.as_deref());
                }
            }
            _ => {}
        }
    }
}

/// The layers of the page that look as this one does because they are of one kind on the site, each with the kind.
pub fn shared(d: &Doc, page: &Page, top: Id) -> HashMap<String, Vec<Id>> {
    let mut out: HashMap<String, Vec<Id>> = HashMap::new();
    for i in d.walk(top) {
        if let Some(p) = Some(look_of(d, i)).filter(|o| *o != Origin::Unknown).as_ref().and_then(|o| piece(page, o)).filter(|p| !p.shared.is_empty()) {
            out.entry(p.shared.clone()).or_default().push(i)
        }
    }
    out
}
/// Where a layer is in the one that holds it, by the place of each of its parents.
fn path(d: &Doc, from: Id, to: Id) -> Vec<usize> {
    let mut out: Vec<usize> = d.up(to).take_while(|i| *i != from).filter_map(|i| d.layers(d.parent(i)?).position(|l| l == i)).collect();
    out.reverse();
    out
}
fn follow(d: &Doc, from: Id, path: &[usize]) -> Option<Id> {
    path.iter().try_fold(from, |at, n| d.layers(at).nth(*n))
}
/// Gives the others of its kind the look that changed on one of them. `true` when something was to be done.
pub fn mirror(was: &Doc, d: &mut Doc, of: Id, all: &[Id]) -> bool {
    let mut to: Vec<(Id, String, String)> = vec![];
    let mut elsewhere: Vec<(Id, Size, Vec<(String, String)>)> = vec![];
    let here = sizes::at(d);
    for part in d.walk(of).filter(|i| d.is_layer(*i) && is_in(was, *i)).collect::<Vec<_>>() {
        let way = path(d, of, part);
        for o in all.iter().filter(|o| **o != of) {
            let Some(twin) = follow(d, *o, &way).filter(|t| is_in(was, *t)) else { continue };
            for size in [Size::Tablet, Size::Phone].into_iter().filter(|s| *s != here) {
                let own = sizes::own(d, part, size);
                if own != sizes::own(d, twin, size) {
                    elsewhere.push((twin, size, own))
                }
            }
            let mut names: Vec<String> = [part, twin].iter().flat_map(|i| otherwise(was.attr(*i, name::STYLE), d.attr(*i, name::STYLE))).map(|x| x.0).collect();
            names.sort();
            names.dedup();
            for n in names {
                let v = if d.style(part, &n) == was.style(part, &n) { was.style(twin, &n) } else { d.style(part, &n) };
                if d.style(twin, &n) != v {
                    to.push((twin, n, v.to_string()))
                }
            }
        }
    }
    if to.is_empty() && elsewhere.is_empty() {
        return false;
    }
    // With the step that changed the first: they are taken back together.
    if d.last_label() != Some(sizes::STEP) {
        d.reopen(d.steps().saturating_sub(1))
    }
    if !d.is_editing() {
        d.begin("Change the design")
    }
    for (id, n, v) in to {
        d.set_style(id, &n, &v)
    }
    for (id, size, own) in elsewhere {
        sizes::put(d, id, size, &own)
    }
    d.commit();
    true
}

/// What to send for the changes of several pages: the same element of a header is changed once, as it was last.
pub fn all_edits<'a>(all: impl Iterator<Item = &'a Made>) -> Vec<&'a Made> {
    let mut out: Vec<&Made> = vec![];
    for m in all {
        match out.iter().position(|o| o.same(m)) {
            Some(i) => out[i] = m,
            None => out.push(m),
        }
    }
    out
}

/// The same element of the site, whatever was changed in it.
fn alike(a: &Doc, x: Id, b: &Doc, y: Id) -> bool {
    let (m, n) = (a.node(x), b.node(y));
    m.kind() == n.kind() && m.tag_name() == n.tag_name() && [FROM, FIELD, ENTRY].iter().all(|k| said(a, x, k) == said(b, y, k))
}
/// Gives a layer what another one that is like it has.
fn turn(d: &mut Doc, id: Id, b: &Doc, like: Id) {
    if b.node(like).kind() != Kind::Element {
        return d.set_text(id, b.node(like).text());
    }
    let (had, has) = (d.node(id).attrs().iter().map(|a| a.name).collect::<Vec<_>>(), b.node(like).attrs());
    for a in has.iter().filter(|a| a.name != name::KALKA_ID) {
        d.set_attr(id, a.name, &a.value)
    }
    for n in had.into_iter().filter(|n| *n != name::KALKA_ID && !has.iter().any(|a| a.name == *n)) {
        d.remove_attr(id, n)
    }
    let (mut old, new) = (d.children(id).collect::<Vec<_>>(), b.children(like).collect::<Vec<_>>());
    let same = old.len() == new.len() && old.iter().zip(&new).all(|(x, y)| alike(d, *x, b, *y));
    if !same && b.is_text_layer(like) && d.is_text_layer(id) {
        return inner(d, id, &b.inner_html(like));
    }
    for c in new {
        match old.iter().position(|o| alike(d, *o, b, c)) {
            Some(i) => {
                let me = old[i];
                for gone in old.drain(..=i).filter(|o| *o != me).collect::<Vec<_>>() {
                    d.remove(gone)
                }
                turn(d, me, b, c)
            }
            None => {
                let part = d.create("div");
                let html = match b.node(c).kind() {
                    Kind::Element => b.outer_html(c),
                    _ => {
                        let mut t = String::new();
                        kalka_doc::escape_text(&mut t, b.node(c).text());
                        t
                    }
                };
                d.read_inner(&html, part);
                let before = old.first().copied().unwrap_or(NONE);
                for n in d.children(part).collect::<Vec<_>>() {
                    let n = d.copy(n);
                    d.insert(n, id, before)
                }
            }
        }
    }
    for gone in old {
        d.remove(gone)
    }
}

/// The words a change is said with, before and after, short enough for a line.
pub fn short(html: &str) -> String {
    // Two paragraphs are two words apart.
    let mut s = html.to_string();
    for tag in ["</p>", "</li>", "</div>", "</blockquote>", "</h1>", "</h2>", "</h3>", "</h4>", "</td>", "<br", "<li"] {
        s = s.replace(tag, &format!(" {tag}"))
    }
    plain(&s)
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_sites::model::{Part, There};

    const PAGE: &str = r##"<div data-kalka-name="body"><header data-kalka-from="head@0"><p data-kalka-from="head@0.0">Shoes</p></header><main data-kalka-from="home@0"><h1 data-kalka-from="home@0.0" style="color: red">Made to <b>last</b></h1><p data-kalka-from="home@0.1">Good soles.</p><img data-kalka-from="home@0.2" src="https://a.example/shoe.jpg" alt="Shoe"><div data-kalka-from="home@0.3"><a class="btn" href="/buy" style="padding: 8px">Buy</a></div><div data-kalka-from="home@0.4"><a class="btn" href="/more">More</a></div><p>Drawn by code</p></main></div>"##;

    fn site() -> Page {
        let one = |words: Option<&str>, shared: &str| Piece { words: words.map(Into::into), shared: shared.into(), ..Piece::default() };
        let home = [("0", one(None, "")), ("0.0", one(Some("Made to <b>last</b>"), "")), ("0.1", one(Some("Good soles."), "")), ("0.2", Piece { picture: Some(There { address: "https://a.example/shoe.jpg".into(), ..There::default() }), ..Piece::default() }), ("0.3", one(Some("Buy"), "button")), ("0.4", one(Some("More"), "button"))];
        let part = |all: Vec<(&str, Piece)>| Part { title: "Home".into(), touches: Some(1), pieces: all.into_iter().map(|(a, p)| (a.to_string(), p)).collect(), ..Part::default() };
        Page { parts: [("home".to_string(), part(home.into())), ("head".to_string(), part(vec![("0", one(None, "")), ("0.0", one(Some("Shoes"), ""))]))].into(), ..Page::default() }
    }
    struct Open {
        was: Doc,
        now: Doc,
        page: Page,
        everywhere: HashSet<String>,
        looked: HashSet<Id>,
    }
    fn open() -> Open {
        let mut d = kalka_files::blank();
        let b = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 800.0, 600.0));
        d.read_nodes(PAGE, b);
        d.start_history();
        Open { was: d.apart(), now: d, page: site(), everywhere: HashSet::new(), looked: HashSet::new() }
    }
    impl Open {
        fn at(&self, at: &str) -> Id {
            self.now.walk(self.now.pages()[0].body).find(|i| said(&self.now, *i, FROM) == Some(at)).unwrap()
        }
        fn made(&self) -> Vec<Made> {
            read(&Read { was: &self.was, now: &self.now, page: &self.page, everywhere: &self.everywhere, colors: &[("--ink".into(), "ink".into())], looked: &self.looked, file: &|n| (n == "assets/new.png").then(|| vec![1]) })
        }
        fn whats(&self) -> Vec<(String, What)> {
            self.made().into_iter().map(|m| (match m.edit.on { Origin::Piece { item, at } => format!("{item}@{at}"), o => format!("{o:?}") }, m.edit.what)).collect()
        }
        fn html(&self) -> String {
            clean(&self.now.outer_html(self.now.layers(self.now.pages()[0].body).next().unwrap()))
        }
    }
    fn on(at: &str) -> Origin {
        Origin::of(Some(at), None)
    }

    #[test]
    fn nothing_changed_is_nothing_to_send() {
        assert!(open().made().is_empty())
    }
    #[test]
    fn words_beside_an_icon_leave_it_there() {
        let mut o = open();
        let icon = "<svg width=\"16\"><path d=\"M0 0h9\"></path></svg>";
        let main = o.at("home@0");
        let html = format!("<button data-kalka-from=\"home@0.6\">{icon} Add to cart </button><p data-kalka-from=\"home@0.7\">From <img src=\"a.png\"> here</p>");
        o.now.read_nodes(&html, main);
        o.now.start_history();
        o.was = o.now.apart();
        let home = &mut o.page.parts.get_mut("home").unwrap().pieces;
        for (at, w) in [("0.6", "Add to cart"), ("0.7", "From <img src=\"a.png\"> here")] {
            home.insert(at.into(), Piece { words: Some(w.into()), ..Piece::default() });
        }
        let text = |o: &Open, at: &str| { let i = o.at(at); o.now.children(i).filter(|c| o.now.node(*c).kind() == Kind::Text && !o.now.node(*c).text().trim().is_empty()).last().unwrap() };
        let t = text(&o, "home@0.6");
        o.now.set_text(t, " Buy & go ");
        assert_eq!(o.whats(), [("home@0.6".into(), What::Words("Buy &amp; go".into()))]);
        // The page says a letter, the file its name.
        o.page.parts.get_mut("home").unwrap().pieces.get_mut("0.1").unwrap().words = Some("Good &eacute;t&#233;, it&apos;s".into());
        let p = o.at("home@0.1");
        o.now.set_words(p, "Good été, it's");
        o.now.start_history();
        o.was = o.now.apart();
        o.now.set_words(p, "Yours");
        assert_eq!(o.whats(), [("home@0.1".into(), What::Words("Yours".into()))]);
        o.now.undo();
        // A picture between words would be lost: that is said, not done.
        o.now.undo();
        assert!(o.whats().is_empty());
        let t = text(&o, "home@0.7");
        o.now.set_text(t, " there");
        assert!(matches!(&o.made()[..], [m] if m.cannot.is_some()))
    }
    #[test]
    fn signs_a_site_sets_by_itself_are_no_change() {
        let mut o = open();
        let p = o.at("home@0.1");
        // WordPress sets the signs by itself.
        o.page.parts.get_mut("home").unwrap().pieces.get_mut("0.1").unwrap().words = Some("...it's 2x3 -- &quot;so&quot;".into());
        o.now.set_words(p, "…it’s 2×3 – “so”");
        o.was = o.now.apart();
        o.now.set_words(p, "Ours");
        assert_eq!(o.whats(), [("home@0.1".into(), What::Words("Ours".into()))]);
    }
    #[test]
    fn words_are_those_the_piece_says_are_its_own() {
        let mut o = open();
        let h = o.at("home@0.0");
        o.now.set_words(h, "Made to stay");
        let buy = o.at("home@0.3");
        let a = o.now.layers(buy).next().unwrap_or_else(|| o.now.children(buy).next().unwrap());
        o.now.set_words(a, "Buy now");
        let all = o.whats();
        assert_eq!(all.len(), 2, "{all:?}");
        assert!(matches!(&all[0].1, What::Words(w) if plain(w) == "Made to stay"));
        assert_eq!(all[1], ("home@0.3".into(), What::Words("Buy now".into())));
        // One taken back leaves the other.
        let first = o.made().remove(0);
        take_back(&mut o.now, &first);
        assert_eq!(o.whats().len(), 1);
        o.now.undo();
        assert_eq!(o.whats().len(), 2)
    }
    #[test]
    fn a_look_a_link_and_a_picture() {
        let mut o = open();
        let a = o.now.children(o.at("home@0.3")).next().unwrap();
        o.now.set_style(a, "padding", "12px");
        o.now.set_attr(a, name::HREF, "/shop");
        let i = o.at("home@0.2");
        o.now.set_attr(i, name::SRC, "../assets/new.png");
        let h = o.at("home@0.0");
        o.now.set_style(h, "color", "");
        let all = o.whats();
        let style = |s: &[(&str, &str)]| What::Style { style: s.iter().map(|x| (x.0.into(), x.1.into())).collect(), size: Size::All, state: State::Always, reach: Reach::Here };
        assert_eq!(all[0], ("home@0.0".into(), style(&[("color", "")])));
        assert_eq!(all[1], ("home@0.2".into(), What::Picture { picture: Picture::New { name: "new.png".into(), bytes: vec![1] }, alt: None }));
        assert!(all.contains(&("home@0.3".into(), style(&[("padding", "12px")]))), "{all:?}");
        assert!(all.contains(&("home@0.3".into(), What::Link("/shop".into()))));
        assert_eq!(all.len(), 4);
        for m in o.made() {
            take_back(&mut o.now, &m)
        }
        assert!(o.made().is_empty(), "{}", o.html())
    }
    #[test]
    fn what_comes_goes_and_moves() {
        let mut o = open();
        let html = o.html();
        let (p, img, buy, main) = (o.at("home@0.1"), o.at("home@0.2"), o.at("home@0.3"), o.at("home@0"));
        o.now.remove(p);
        o.now.move_to(buy, main, img);
        let c = o.now.copy(img);
        let next = o.now.next(img).unwrap_or(NONE);
        o.now.insert(c, main, next);
        let new = o.now.read_layers("<h2 style=\"color: blue\">New</h2>")[0];
        if o.now.parent(new).is_some() {
            o.now.remove(new)
        }
        o.now.insert(new, main, img);
        let all = o.whats();
        assert_eq!(all[0], ("home@0.1".into(), What::Remove));
        assert!(all.contains(&("home@0.3".into(), What::Move { near: on("home@0.0"), side: Side::After })), "{all:?}");
        assert!(all.contains(&("home@0.2".into(), What::Copy)), "{all:?}");
        assert!(all.contains(&("home@0.3".into(), What::Add { new: vec![New::Words { level: 2, html: "New".into(), style: vec![("color".into(), "blue".into())].into() }], side: Side::After })), "{all:?}");
        assert_eq!(all.len(), 4);
        for m in o.made() {
            take_back(&mut o.now, &m)
        }
        assert_eq!(o.html(), html);
        assert!(o.made().is_empty())
    }
    #[test]
    fn a_copy_that_changed_says_what_it_has_otherwise() {
        let mut o = open();
        o.page.copies = true;
        let (h, buy) = (o.at("home@0.0"), o.at("home@0.3"));
        let main = o.at("home@0");
        let after = |o: &Open, i: Id| o.now.next(i).unwrap_or(NONE);
        // The one it comes from changes too: each has its own words.
        o.now.set_words(h, "Made to stay");
        let one = o.now.copy(h);
        let next = after(&o, h);
        o.now.insert(one, main, next);
        o.now.set_words(one, "Made to walk");
        o.now.set_style(one, "color", "blue");
        // Two more, the second put further, one of them as it was.
        let two = o.now.copy(buy);
        let next = after(&o, o.at("home@0.4"));
        o.now.insert(two, main, next);
        let a = o.now.children(two).next().unwrap();
        o.now.set_words(a, "Rent");
        let three = o.now.copy(buy);
        let next = after(&o, buy);
        o.now.insert(three, main, next);
        let all = o.whats();
        let edit = |at: &str, what: What| Edit { on: on(at), what };
        let blue = What::Style { style: vec![("color".into(), "blue".into())], size: Size::All, state: State::Always, reach: Reach::Here };
        let of = |at: &str, words: &str| all.iter().find_map(|(on, w)| match w {
            What::Another { edits, near, side, or } if on == at && edits.iter().any(|e| e.what == What::Words(words.into())) => Some((edits.clone(), near.clone(), *side, or.len())),
            _ => None,
        }).unwrap_or_else(|| panic!("{all:?}"));
        assert_eq!(of("home@0.0", "Made to <b>walk</b>"), (vec![edit("home@0.0", blue), edit("home@0.0", What::Words("Made to <b>walk</b>".into()))], on("home@0.0"), Side::After, 1));
        assert_eq!(of("home@0.3", "Rent"), (vec![edit("home@0.3", What::Words("Rent".into()))], on("home@0.4"), Side::After, 1));
        assert!(all.contains(&("home@0.3".into(), What::Copy)), "{all:?}");
        assert!(all.contains(&("home@0.0".into(), What::Words("Made to <b>stay</b>".into()))), "{all:?}");
        assert_eq!(all.len(), 4, "{all:?}");
        for m in o.made() {
            take_back(&mut o.now, &m)
        }
        assert!(o.made().is_empty())
    }
    #[test]
    fn what_was_drawn_goes_with_its_sizes_its_states_and_its_icon() {
        let mut o = open();
        let (main, img) = (o.at("home@0"), o.at("home@0.2"));
        let html = "<a href=\"/shop\" data-kalka-name=\"Card\" style=\"display: flex; gap: 20px; background-image: linear-gradient(red, blue), url(assets/new.png); background-size: auto, contain; border-radius: 8px\" data-kalka-phone=\"flex-direction: column; gap: -\" data-kalka-hover=\"opacity: 0.8\"><svg viewBox=\"0 0 9 9\" style=\"width: 9px\" data-kalka-name=\"Icon\"><path d=\"M0 0h9\"></path></svg><h3 data-kalka-type=\"text\" style=\"margin: 0px\">Boots</h3></a>";
        let new = o.now.read_layers(html)[0];
        if o.now.parent(new).is_some() {
            o.now.remove(new)
        }
        o.now.insert(new, main, img);
        let all = o.whats();
        let [(_, What::Add { new, .. })] = &all[..] else { panic!("{all:?}") };
        let [New::Box { name, link, style, inner }] = &new[..] else { panic!("{new:?}") };
        assert_eq!((name.as_str(), link.as_str()), ("Card", "/shop"));
        let pairs = |all: &[(&str, &str)]| all.iter().map(|(n, v)| (n.to_string(), v.to_string())).collect::<Style>();
        assert_eq!(style.base, pairs(&[("display", "flex"), ("gap", "20px"), ("border-radius", "8px"), ("position", "relative"), ("z-index", "1")]));
        assert_eq!(style.looks, [(Size::Phone, State::Always, pairs(&[("flex-direction", "column"), ("gap", "0")])), (Size::All, State::Hover, pairs(&[("opacity", "0.8")]))]);
        // The picture behind, what is painted over it, then what the box holds.
        let [New::Picture { style: picture, .. }, New::Box { style: over, .. }, New::Drawing { svg, style: icon }, New::Words { level: 3, .. }] = &inner[..] else { panic!("{inner:?}") };
        assert_eq!((picture.get("object-fit"), picture.get("z-index"), picture.get("border-radius")), (Some("contain"), Some("-1"), Some("8px")));
        assert_eq!(over.get("background-image"), Some("linear-gradient(red, blue)"));
        assert_eq!(svg, "<svg viewBox=\"0 0 9 9\"><path d=\"M0 0h9\"></path></svg>");
        assert_eq!(icon.get("width"), Some("9px"));
    }
    #[test]
    fn a_page_with_nothing_in_it_is_filled() {
        let mut d = kalka_files::blank();
        let b = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 800.0, 600.0));
        d.read_nodes("<div data-kalka-name=\"body\"><header data-kalka-from=\"head@0\"><p data-kalka-from=\"head@0.0\">Shoes</p></header><div data-kalka-from=\"home@\"></div></div>", b);
        d.start_history();
        let mut page = site();
        page.parts.get_mut("home").unwrap().pieces = [(String::new(), Piece::default())].into();
        let mut o = Open { was: d.apart(), now: d, page, everywhere: HashSet::new(), looked: HashSet::new() };
        let holder = o.at("home@");
        let new = o.now.read_layers("<h2>One</h2><p>Two</p>");
        for n in &new {
            if o.now.parent(*n).is_some() {
                o.now.remove(*n)
            }
            o.now.insert(*n, holder, NONE);
        }
        let all = o.whats();
        assert!(matches!(&all[..], [(on, What::Add { new, side: Side::After })] if on == "home@" && new.len() == 2), "{all:?}");
    }
    #[test]
    fn what_nothing_says_the_origin_of_is_refused() {
        let mut o = open();
        let last = o.now.layers(o.at("home@0")).last().unwrap();
        o.now.set_words(last, "Mine");
        // It is in a piece that holds others: which part of it this is, nobody knows.
        o.now.set_style(last, "color", "red");
        assert!(o.made().iter().any(|m| matches!(m.edit.what, What::Style { .. }) && m.edit.on == Origin::Unknown));
        let img = o.at("home@0.2");
        let group = o.now.create("div");
        let main = o.at("home@0");
        o.now.insert(group, main, img);
        o.now.move_to(img, group, NONE);
        assert!(o.made().iter().any(|m| m.cannot == Some(Cannot::Kind)))
    }
    #[test]
    fn one_kind_changes_everywhere_at_once() {
        let mut o = open();
        o.everywhere.insert("button".into());
        let (buy, more) = (o.at("home@0.3"), o.at("home@0.4"));
        let a = o.now.children(buy).next().unwrap();
        o.now.set_style(a, "border-radius", "99px");
        let top = o.now.pages()[0].body;
        let all = shared(&o.now, &o.page, top).remove("button").unwrap();
        assert_eq!(all, [buy, more]);
        assert!(mirror(&o.was, &mut o.now, buy, &all));
        assert!(!mirror(&o.was, &mut o.now, buy, &all));
        let b = o.now.children(more).next().unwrap();
        assert_eq!(o.now.style(b, "border-radius"), "99px");
        let made = o.made();
        assert_eq!(made.len(), 1, "{made:?}");
        assert!(matches!(&made[0].edit.what, What::Style { reach: Reach::Everywhere, .. }));
        // One step for both.
        o.now.undo();
        assert!(o.made().is_empty())
    }
    #[test]
    fn a_state_and_a_colour_of_the_site() {
        let mut o = open();
        let h = o.at("home@0.0");
        o.looked.insert(h);
        kalka_element::add_state(&mut o.now, h, &kalka_element::NewState::On("hover"), "color", "blue");
        kalka_element::add_state(&mut o.now, h, &kalka_element::NewState::Media("(max-width: 600px)".into()), "font-size", "20px");
        let board = o.now.layers(o.now.pages()[0].body).next().unwrap();
        o.now.set_style(board, "--ink", "#123456");
        let all = o.whats();
        assert!(all.iter().any(|a| matches!(&a.1, What::Style { state: State::Hover, style, .. } if style[0] == ("color".into(), "blue".into()))), "{all:?}");
        assert!(all.iter().any(|a| matches!(&a.1, What::Style { size: Size::Phone, .. })), "{all:?}");
        assert!(all.iter().any(|a| a.1 == What::Color { id: "ink".into(), value: "#123456".into() }));
        assert_eq!(all.len(), 3)
    }
    #[test]
    fn a_link_copied_from_the_page_shown_here_leads_there_on_the_site() {
        let mut o = open();
        o.page.read = "http://127.0.0.1:4321/blog/".into();
        let b = o.at("home@0.3");
        let a = o.now.layers(b).next().unwrap();
        o.now.set_attr(a, name::HREF, "http://127.0.0.1:4321/buy");
        assert_eq!(o.whats(), [], "it is the same place");
        o.now.set_attr(a, name::HREF, "http://127.0.0.1:4321/shop/one");
        assert_eq!(o.whats(), [("home@0.3".into(), What::Link("/shop/one".into()))]);
    }
}
