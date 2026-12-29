// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Everything two states of a document differ by.
use crate::arrange::{Section, arrange};
use crate::pair::Pairs;
use crate::rules::rules;
use kalka_doc::{Doc, Id, Kind, NONE, Name, decls, name};
use kalka_files::{LIBRARIES, ROOT_PROPS, SHOWN_MODES, SITE, VARIABLE_IDS, VARIABLES};
use kalka_parts::variables::{Collection, SHEET, Variable, Variables};
use kalka_style::props;
use std::collections::{HashMap, HashSet};

#[derive(Clone, PartialEq, Eq, Hash, Debug)]
pub enum What {
    Tag,
    Attr(Name),
    /// A declaration of the layer's own style.
    Style(String),
    /// A member of `data-kalka-props`.
    Prop(String),
    Words,
    /// It went to another layer, or to another place in the same one.
    Under,
    /// An artboard's place on the canvas.
    Place,
    Add,
    Remove,
    PageAdd,
    PageRemove,
    PageName,
    PageOrder,
    /// What its file says beyond what Kalka shows.
    PageRest,
    /// A rule of a stylesheet: the sheet, what the rule is for, which one of that name.
    Rule(String, String, usize),
    /// A stylesheet, or a text kept beside the pages, as a whole.
    Sheet(String),
    Text(String),
    /// By their ids.
    Collection(String),
    Variable(String),
}

/// One thing that differs. `a` is the node in the first state, `b` in the second, `NONE` where it is
/// not there or not a node. A page goes by its body.
#[derive(Clone, PartialEq, Debug)]
pub struct Fact {
    pub what: What,
    pub a: Id,
    pub b: Id,
}

/// Something both states changed since what they come from.
#[derive(Clone, PartialEq, Debug)]
pub enum Clash {
    /// This fact would undo what the first state did.
    Both(usize),
    /// A layer of the first state that it changed and the second took away.
    Gone(Id),
    /// A layer the second state changed, by its id there, and that the first took away.
    Lost(Id),
}

pub struct Comparison {
    pub facts: Vec<Fact>,
    pub sections: Vec<Section>,
    pub clashes: Vec<Clash>,
    pub(crate) pairs: Pairs,
    /// The first state as it was compared.
    pub(crate) rev: u64,
}

impl Comparison {
    pub fn is_same(&self) -> bool {
        self.facts.is_empty()
    }
    /// The layer of the second state that one of the first is, and the other way round.
    pub fn to(&self, a: Id) -> Option<Id> {
        self.pairs.to(a)
    }
    pub fn from(&self, b: Id) -> Option<Id> {
        self.pairs.from(b)
    }
    /// The facts of every difference shown.
    pub fn shown(&self) -> Vec<usize> {
        let mut out: Vec<usize> = self.sections.iter().flat_map(|s| s.page.iter().chain(&s.list)).flat_map(|d| d.facts()).collect();
        out.sort();
        out.dedup();
        out
    }
}

/// What takes one state to another.
pub fn compare(a: &Doc, b: &Doc) -> Comparison {
    let pairs = Pairs::of(a, b, &HashSet::new());
    let facts = facts(a, b, &pairs);
    Comparison { sections: arrange(a, b, &pairs, &facts), facts, clashes: vec![], pairs, rev: a.rev() }
}

/// What the second state did since `base`, where the first may have gone on too: what only the first did
/// is left out. `clashes` names what both did.
pub fn compare_since(base: &Doc, a: &Doc, b: &Doc) -> Comparison {
    let ids = |d: &Doc| -> HashMap<String, Id> { d.pages().iter().flat_map(|p| d.walk(p.body)).filter_map(|i| Some((d.node(i).attr(name::KALKA_ID)?.to_string(), i))).collect() };
    let (old, new) = (ids(base), ids(b));
    // Two people who each add a layer may well give it the same id.
    let apart = ids(a).into_iter().filter(|(k, i)| !old.contains_key(k) && new.get(k).is_some_and(|n| a.outer_html(*i) != b.outer_html(*n))).map(|p| p.0).collect();
    let pairs = Pairs::of(a, b, &apart);
    let (mine, theirs) = (Pairs::of(base, a, &HashSet::new()), Pairs::of(base, b, &HashSet::new()));
    let said: HashMap<(What, Id), ()> = facts(base, a, &mine).into_iter().map(|f| ((f.what, f.b), ())).collect();
    let all = facts(base, b, &theirs);
    let wanted: HashSet<(&What, Id)> = all.iter().map(|f| (&f.what, f.b)).collect();
    let is_theirs = |f: &Fact| match f.what {
        What::Remove | What::PageRemove => mine.from(f.a).is_some_and(|o| theirs.to(o).is_none()),
        _ => wanted.contains(&(&f.what, f.b)),
    };
    let facts: Vec<Fact> = facts(a, b, &pairs).into_iter().filter(is_theirs).collect();
    let touched: HashSet<Id> = said.keys().map(|k| k.1).collect();
    let mut clashes = vec![];
    for (i, f) in facts.iter().enumerate() {
        match f.what {
            What::Remove | What::PageRemove => clashes.extend(a.walk(f.a).find(|n| touched.contains(n)).map(|_| Clash::Gone(f.a))),
            What::Add | What::PageAdd => {}
            // A sheet as a whole is told rule by rule.
            What::Sheet(_) | What::Text(_) => {}
            _ => clashes.extend(said.contains_key(&(f.what.clone(), f.a)).then_some(Clash::Both(i))),
        }
    }
    let mut lost = HashSet::new();
    for f in &all {
        // Not in the first state, though it was in what they come from.
        if f.a != NONE && f.b != NONE && !matches!(f.what, What::Under) && mine.to(f.a).is_none() && lost.insert(f.b) {
            clashes.push(Clash::Lost(f.b))
        }
    }
    Comparison { sections: arrange(a, b, &pairs, &facts), facts, clashes, pairs, rev: a.rev() }
}

/// The places of what has to move for a list to be in order: the longest run that is stays.
pub(crate) fn out_of_order(list: &[usize]) -> Vec<usize> {
    if list.is_sorted() {
        return vec![];
    }
    // For each length, where the run that ends lowest ends.
    let mut ends: Vec<usize> = vec![];
    let mut before = vec![usize::MAX; list.len()];
    for (i, v) in list.iter().enumerate() {
        let k = ends.partition_point(|e| list[*e] < *v);
        if k > 0 {
            before[i] = ends[k - 1]
        }
        if k == ends.len() { ends.push(i) } else { ends[k] = i }
    }
    let mut stays = vec![false; list.len()];
    let mut at = ends.last().copied().unwrap_or(usize::MAX);
    while at != usize::MAX {
        stays[at] = true;
        at = before[at]
    }
    (0..list.len()).filter(|i| !stays[*i]).collect()
}

fn facts(a: &Doc, b: &Doc, pairs: &Pairs) -> Vec<Fact> {
    let mut out = vec![];
    let mut say = |what, a, b| out.push(Fact { what, a, b });
    // The pages.
    for p in a.pages().iter().filter(|p| pairs.to(p.body).is_none()) {
        say(What::PageRemove, p.body, NONE)
    }
    let mut both = vec![];
    for p in b.pages() {
        let Some(at) = pairs.from(p.body).and_then(|o| a.pages().iter().position(|x| x.body == o)) else {
            say(What::PageAdd, NONE, p.body);
            continue;
        };
        both.push((at, p.body));
        let o = &a.pages()[at];
        if o.name != p.name {
            say(What::PageName, o.body, p.body)
        }
        if (&o.head, o.internal, &o.file) != (&p.head, p.internal, &p.file) {
            say(What::PageRest, o.body, p.body)
        }
    }
    for i in out_of_order(&both.iter().map(|p| p.0).collect::<Vec<_>>()) {
        say(What::PageOrder, a.pages()[both[i].0].body, both[i].1)
    }
    // The layers.
    let mut turn: HashMap<Id, usize> = HashMap::new();
    let mut alike = HashSet::new();
    for p in b.pages() {
        for n in b.walk(p.body) {
            let up = b.parent(n);
            match pairs.from(n) {
                // What is in an added layer comes with it.
                None if n == p.body => {}
                None => {
                    if up.is_some_and(|u| !alike.contains(&u) && (pairs.from(u).is_some() || b.node(u).kind() == Kind::Body)) {
                        say(What::Add, NONE, n)
                    }
                }
                Some(o) => {
                    if n != p.body {
                        if a.parent(o) != up.and_then(|u| pairs.from(u)) {
                            say(What::Under, o, n)
                        }
                        if a.place(o) != b.place(n) && a.is_artboard(o) && b.is_artboard(n) {
                            say(What::Place, o, n)
                        }
                    }
                    let is_run = |n: Id| b.node(n).kind() == Kind::Text && up.is_some_and(|u| alike.contains(&u));
                    if !is_run(n) {
                        node(a, b, o, n, &mut say)
                    }
                    if in_pieces(a, o) | in_pieces(b, n) && joined(a, o, &|k| pairs.to(k)) == joined(b, n, &Some) {
                        alike.insert(n);
                        continue;
                    }
                    // Those that stayed in it.
                    let kids: Vec<Id> = b.children(n).filter(|k| pairs.from(*k).is_some_and(|x| a.parent(x) == Some(o))).collect();
                    if kids.len() > 1 {
                        turn.clear();
                        turn.extend(a.children(o).enumerate().map(|(i, k)| (k, i)));
                        let order: Vec<usize> = kids.iter().filter_map(|k| turn.get(&pairs.from(*k)?).copied()).collect();
                        for i in out_of_order(&order) {
                            say(What::Under, pairs.from(kids[i]).unwrap_or(NONE), kids[i])
                        }
                    }
                }
            }
        }
    }
    for p in a.pages() {
        for n in a.walk(p.body).filter(|n| *n != p.body && pairs.to(*n).is_none()) {
            if a.parent(n).and_then(|u| pairs.to(u)).is_some_and(|u| !alike.contains(&u)) {
                say(What::Remove, n, NONE)
            }
        }
    }
    shared(a, b, &mut say);
    out
}

/// Whether a layer holds words in several runs, or an empty one: a file that is saved and read again holds
/// them in one.
fn in_pieces(d: &Doc, id: Id) -> bool {
    let is_run = |i: Id| d.node(i).kind() == Kind::Text;
    d.children(id).any(|k| is_run(k) && (d.node(k).text().is_empty() || d.next(k).is_some_and(is_run)))
}
/// What a layer holds, each run of words as one, the rest by what it is in the second state.
fn joined(d: &Doc, id: Id, twin: &dyn Fn(Id) -> Option<Id>) -> Vec<Result<String, Option<Id>>> {
    let mut out: Vec<Result<String, Option<Id>>> = vec![];
    for k in d.children(id) {
        if d.node(k).kind() != Kind::Text {
            out.push(Err(twin(k)))
        } else if let Some(Ok(s)) = out.last_mut() {
            s.push_str(d.node(k).text())
        } else if !d.node(k).text().is_empty() {
            out.push(Ok(d.node(k).text().into()))
        }
    }
    // Blanks that met are one in the file.
    for s in out.iter_mut().flatten() {
        let mut blank = false;
        s.retain(|c| !std::mem::replace(&mut blank, c == ' ') || c != ' ')
    }
    out
}

fn node(a: &Doc, b: &Doc, x: Id, y: Id, say: &mut impl FnMut(What, Id, Id)) {
    let (o, n) = (a.node(x), b.node(y));
    if o.text() != n.text() {
        say(What::Words, x, y)
    }
    if o.tag_name() != n.tag_name() {
        say(What::Tag, x, y)
    }
    if o.attrs() == n.attrs() {
        return;
    }
    let names = o.attrs().iter().map(|t| t.name).chain(n.attrs().iter().map(|t| t.name).filter(|t| o.attr(*t).is_none()));
    // A page's file repeats its id.
    for t in names.filter(|t| *t != name::KALKA_PAGE && o.attr(*t) != n.attr(*t)) {
        match t {
            name::STYLE => {
                let of = |d: &Doc, i: Id| -> Vec<(String, String)> {
                    let mut out: Vec<(String, String)> = vec![];
                    for (k, v) in decls(d.attr(i, name::STYLE)) {
                        out.retain(|p| p.0 != k);
                        out.push((k.into(), v.into()))
                    }
                    out
                };
                let (p, q) = (of(a, x), of(b, y));
                let mut some = false;
                for k in p.iter().chain(q.iter().filter(|d| p.iter().all(|o| o.0 != d.0))).map(|d| &d.0) {
                    if p.iter().find(|d| d.0 == *k) != q.iter().find(|d| d.0 == *k) {
                        some = true;
                        say(What::Style(k.clone()), x, y)
                    }
                }
                if !some {
                    say(What::Attr(t), x, y)
                }
            }
            name::KALKA_PROPS => {
                let (p, q) = (props::read(a, x), props::read(b, y));
                for k in p.keys().chain(q.keys().filter(|k| !p.contains_key(*k))).filter(|k| p.get(*k) != q.get(*k)) {
                    say(What::Prop(k.clone()), x, y)
                }
                if p == q {
                    say(What::Attr(t), x, y)
                }
            }
            _ => say(What::Attr(t), x, y),
        }
    }
}

/// Sheets, variables and settings.
fn shared(a: &Doc, b: &Doc, say: &mut impl FnMut(What, Id, Id)) {
    let sheet = |d: &Doc, f: &str| d.sheets().iter().find(|s| s.file == f).map(|s| s.css.clone()).unwrap_or_default();
    let files: Vec<&String> = a.sheets().iter().map(|s| &s.file).chain(b.sheets().iter().map(|s| &s.file).filter(|f| a.sheets().iter().all(|s| s.file != **f))).collect();
    for f in files {
        let (x, y) = (sheet(a, f), sheet(b, f));
        if x == y {
            continue;
        }
        say(What::Sheet(f.clone()), NONE, NONE);
        // The variables' sheet is made from them, and that of fonts from its files.
        if f == SHEET || f.starts_with("fonts/") {
            continue;
        }
        let read = |css: &str| -> HashMap<(String, usize), String> { rules(css).into_iter().map(|r| ((r.0, r.1), css[r.2].to_string())).collect() };
        let (old, new) = (read(&x), read(&y));
        for (name, nth, _) in rules(&y).into_iter().chain(rules(&x).into_iter().filter(|r| !new.contains_key(&(r.0.clone(), r.1)))) {
            let k = (name, nth);
            if old.get(&k) != new.get(&k) {
                say(What::Rule(f.clone(), k.0, k.1), NONE, NONE)
            }
        }
    }
    for f in [VARIABLES, VARIABLE_IDS, SHOWN_MODES, LIBRARIES, ROOT_PROPS, SITE] {
        if a.text_file(f) != b.text_file(f) {
            say(What::Text(f.into()), NONE, NONE)
        }
    }
    if a.text_file(VARIABLES) == b.text_file(VARIABLES) && a.text_file(VARIABLE_IDS) == b.text_file(VARIABLE_IDS) {
        return;
    }
    let (x, y) = (Variables::of(a), Variables::of(b));
    let gone = x.collections.iter().filter(|c| y.collections.iter().all(|k| k.id != c.id));
    for c in y.collections.iter().chain(gone) {
        let (o, n) = (x.collections.iter().find(|k| k.id == c.id), y.collections.iter().find(|k| k.id == c.id));
        if o.map(bare) != n.map(bare) {
            say(What::Collection(c.id.clone()), NONE, NONE)
        }
    }
    let gone = x.all().filter(|v| y.get(&v.1.id).is_none());
    for (_, v) in y.all().chain(gone) {
        let (o, n) = (held(&x, &v.id), held(&y, &v.id));
        let same = matches!((o, n), (Some((c, v)), Some((k, w))) if c.id == k.id && fit(c, v, k) == *w);
        if !same {
            say(What::Variable(v.id.clone()), NONE, NONE)
        }
    }
}

/// A collection without what is in it, nor the mode it happens to show.
pub(crate) fn bare(c: &Collection) -> Collection {
    let mut c = c.clone();
    (c.variables, c.shown) = (vec![], 0);
    c
}
pub(crate) fn held<'a>(all: &'a Variables, id: &str) -> Option<(&'a Collection, &'a Variable)> {
    all.find(id).map(|(c, v)| (&all.collections[c], &all.collections[c].variables[v]))
}
/// A variable with its values in the modes of another state of its collection.
pub(crate) fn fit(from: &Collection, v: &Variable, to: &Collection) -> Variable {
    let value = |id: &str| from.modes.iter().position(|m| m.id == id).and_then(|i| v.values.get(i)).cloned().unwrap_or_default();
    let mut new = v.clone();
    new.values = to.modes.iter().map(|m| value(&m.id)).collect();
    new
}
