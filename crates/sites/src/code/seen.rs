// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where each element of a page comes from, in the files that draw it. The tool says the line an element is written at.
//! What it says may come from elsewhere: from who uses the component, from a list, from a content. That is followed from
//! file to file, and only believed when the page says the very same words, and one place alone can be meant.
use super::digest::digest;
use super::files::{File, Files, ITEM, OUT, Sort, Unit, offset};
use super::markup::{Kind, Val, dashed};
use super::react::{self, AT, BY};
use crate::model::{ENTRY, FIELD, FROM};
use crate::tree::Tree;
use crate::{one_line, plain};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};

/// A component drawn once, or once for each entry of a list.
#[derive(Clone, Debug, Default)]
struct Use {
    file: String,
    /// Its name in that file, when it holds several.
    of: String,
    /// Where it is asked for; nothing for the page itself.
    by: Option<(String, usize)>,
    /// The one that asks.
    up: usize,
    many: bool,
    maybe: bool,
}
/// Which use of a component an element is in, and at which turn of its list.
type Turn = (usize, usize);
/// A place some words can come from: a file, the name of the field there, the words.
type Said = (String, String, String);

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Seen {
    /// The page as it was, with the origin of each element.
    pub html: String,
    /// The files that make this page.
    pub files: BTreeSet<String>,
    /// Where the address of a link is, for what a person points at: an origin, then a field.
    pub links: BTreeMap<String, (String, String)>,
    /// The same for pictures.
    pub pictures: BTreeMap<String, (String, String)>,
    /// What a picture is of, for those who do not see it.
    pub alts: BTreeMap<String, (String, String)>,
    /// What the code works out in the middle of words, and what it gave: `{year}` is `2026`.
    pub given: BTreeMap<String, Vec<(String, String)>>,
    /// How many times each element is on the page.
    pub times: BTreeMap<String, usize>,
    /// The use of a component that draws no element of its own but this one, and that element.
    pub roots: BTreeMap<String, String>,
    /// What writes each element, and the classes it has there: a component draws one thing or another by what it is
    /// given.
    pub classes: BTreeMap<String, BTreeSet<(String, String)>>,
}
type Places = (BTreeMap<usize, Vec<usize>>, BTreeMap<usize, Option<usize>>);

struct Reader<'a> {
    files: &'a Files,
    tree: &'a Tree<'a>,
    /// The file and the element each one of the page is written by.
    src: BTreeMap<usize, (String, usize)>,
    uses: Vec<Use>,
    /// For each component, its uses, in the order of the page.
    by: BTreeMap<Unit, Vec<usize>>,
    /// The use the page itself names for an element: what is given to a component goes down to there.
    named: BTreeMap<usize, (String, usize)>,
    /// The use each first element of a component is.
    first: BTreeMap<usize, Turn>,
    /// What each element holds, and the place of those already asked for.
    places: RefCell<Places>,
    /// The content the page is about.
    own: Option<String>,
    /// What only a browser draws is not there.
    hollow: bool,
}

/// `around` is what draws the page, from the outside.
pub fn seen(files: &Files, root: &str, around: &[Unit], own: Option<String>, html: &str) -> Seen {
    let tree = Tree::read(html);
    let mut r = Reader { files, tree: &tree, src: BTreeMap::new(), uses: vec![], by: BTreeMap::new(), named: BTreeMap::new(), first: BTreeMap::new(), places: RefCell::default(), own, hollow: react::hollow(html) };
    r.sources(root);
    r.written_by();
    for (file, of) in around {
        let i = r.uses.len();
        r.uses.push(Use { file: file.clone(), of: of.clone(), up: i, ..Use::default() });
        r.unit(file, of, i, false, false, 0)
    }
    for (i, u) in r.uses.iter().enumerate() {
        r.by.entry((u.file.clone(), u.of.clone())).or_default().push(i)
    }
    r.chosen();
    r.turns();
    r.marks()
}
/// The first element of a component, when it has one and always draws it. React has one for each way out of its code,
/// and those of its libraries may draw nothing themselves.
pub(super) fn heads(files: &Files, file: &str, of: &str) -> Vec<usize> {
    let Some(f) = files.all.get(file) else { return vec![] };
    let react = f.jsx();
    let mut out = vec![];
    if react {
        // What is asked of it goes to the one that takes the rest of what it is given, wherever it is.
        let takes = |n: &usize| f.code.all[*n].kind == Kind::Element && files.unit(file, &f.code.all[*n].name).is_none() && f.code.all[*n].attrs.iter().any(|a| a.name == "..." && super::style::passes(f, a));
        let all: Vec<usize> = (1..f.code.all.len()).filter(|n| of.is_empty() || f.code.maker(*n) == of).filter(takes).collect();
        if !all.is_empty() {
            return all;
        }
    }
    let drawn = |all: Vec<usize>| all.into_iter().filter(|n| f.code.all[*n].kind == Kind::Element && !matches!(f.code.all[*n].name.as_str(), "style" | "script")).collect::<Vec<_>>();
    let tops = drawn(f.code.elements(0).into_iter().filter(|n| of.is_empty() || f.code.maker(*n) == of).collect());
    for mut n in tops.into_iter().take(if react { usize::MAX } else { 1 }) {
        loop {
            let e = &f.code.all[n];
            let through = e.name.is_empty() || e.name == "Fragment" || e.name == "React.Fragment";
            if e.many || e.maybe && !react || e.name == "slot" || !through && e.made() && !files.chosen(f, e) && (!react || files.unit(file, &e.name).is_some()) {
                break;
            }
            if !through {
                out.push(n);
                if !e.made() || files.chosen(f, e) {
                    break;
                }
            }
            match drawn(f.code.elements(n)).first() {
                Some(next) => n = *next,
                None => break,
            }
        }
    }
    out
}
pub(super) fn head(files: &Files, file: &str, of: &str) -> Option<usize> {
    let all = heads(files, file, of);
    // The last way out of the code is the usual one.
    if files.all.get(file)?.page() { all.first().copied() } else { all.last().copied() }
}
impl Reader<'_> {
    fn sources(&mut self, root: &str) {
        let root = root.replace('\\', "/");
        let mut ends: BTreeMap<String, BTreeMap<usize, Vec<(usize, bool)>>> = BTreeMap::new();
        for n in 1..self.tree.all.len() {
            let (Some(file), Some(loc)) = (self.tree.attr(n, "data-astro-source-file"), self.tree.attr(n, "data-astro-source-loc")) else { continue };
            let file = file.replace('\\', "/");
            let name = match file.strip_prefix(root.as_str()) {
                Some(f) if !f.contains("node_modules/") => f.trim_start_matches('/').to_string(),
                _ => match file.rsplit_once("node_modules/") {
                    // Its lines are not ours to read: its elements are all the first one.
                    Some((_, f)) => {
                        self.src.insert(n, (format!("{OUT}{f}"), 0));
                        continue;
                    }
                    None => continue,
                },
            };
            let Some(f) = self.files.all.get(&name) else { continue };
            let Some(at) = loc.split_once(':').and_then(|(l, c)| offset(&f.text, l.parse().ok()?, c.parse().ok()?)) else { continue };
            // One that holds nothing is told by its beginning, the others by where what they hold begins: for
            // an element or a comment that touches them, that is after its `<` or its `<!--`.
            let ends = ends.entry(name.clone()).or_insert_with(|| {
                let mut ends: BTreeMap<usize, Vec<(usize, bool)>> = BTreeMap::new();
                for i in (1..f.code.all.len()).filter(|i| f.code.all[*i].kind == Kind::Element) {
                    let e = &f.code.all[i];
                    let next = &f.text[e.open.end..];
                    let skip = if next.starts_with("<!--") { 4 } else { next.starts_with('<') as usize };
                    ends.entry(e.open.end + skip).or_default().push((i, true));
                    ends.entry(e.open.start + 1).or_default().push((i, false))
                }
                ends
            });
            // The page may be older than its file: then the names differ.
            let all: Vec<_> = ends.get(&at).into_iter().flatten().filter(|(i, _)| f.code.all[*i].name.eq_ignore_ascii_case(&self.tree.all[n].tag)).collect();
            // `<div><div></div></div>` tells one place for both: the first one holds another that says the same.
            let holds = all.len() > 1 && (n + 1..self.tree.all.len()).any(|m| self.tree.all[m].up == n && self.tree.attr(m, "data-astro-source-loc").as_deref() == Some(&loc) && self.tree.attr(m, "data-astro-source-file") == self.tree.attr(n, "data-astro-source-file"));
            if let Some((i, _)) = all.iter().find(|a| all.len() == 1 || a.1 == holds) {
                self.src.insert(n, (name, *i));
            }
        }
    }
    /// The elements whose name the code of an Astro file chooses, `<Tag class="title">`: the page does not say
    /// where they are written. One is known by the component it is all of, where that one is asked for.
    fn chosen(&mut self) {
        let mut all: Vec<(&str, usize)> = vec![];
        for (file, _) in self.by.keys().filter(|u| u.1.is_empty()) {
            if let Some(f) = self.files.all.get(file).filter(|f| f.sort == Sort::Astro) {
                all.extend((1..f.code.all.len()).filter(|i| self.files.chosen(f, &f.code.all[*i])).map(|i| (file.as_str(), i)))
            }
        }
        if all.is_empty() {
            return;
        }
        let mut near: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
        for n in self.src.keys() {
            near.entry(self.tree.all[*n].up).or_default().push(*n)
        }
        for n in 1..self.tree.all.len() {
            let up = self.tree.all[n].up;
            let Some((of, holds)) = self.src.get(&up).cloned().filter(|_| !self.src.contains_key(&n) && self.tree.attr(n, "data-astro-source-loc").is_none()) else { continue };
            // What holds it in the files is what holds it on the page, or what holds the ones beside it.
            let mut within = vec![(of, holds)];
            for m in near.get(&up).into_iter().flatten() {
                let (f, i) = &self.src[m];
                if let Some(x) = self.files.all.get(f) {
                    within.push((f.clone(), x.code.holder(*i)))
                }
            }
            let is = |(file, i): &&(&str, usize)| {
                let f = &self.files.all[*file];
                let e = &f.code.all[*i];
                let asked = |by: &Option<(String, usize)>| by.as_ref().is_some_and(|(g, c)| self.files.all.get(g).is_some_and(|x| within.contains(&(g.clone(), x.code.holder(*c)))));
                let here = match f.code.holder(*i) {
                    0 => self.by.get(&(file.to_string(), String::new())).into_iter().flatten().any(|u| asked(&self.uses[*u].by)),
                    up => within.contains(&(file.to_string(), up)),
                };
                here && e.attrs.iter().all(|a| a.name.contains([':', '.']) || match f.given(e, &a.name) {
                    Some(v) if a.name == "class" => self.tree.attr(n, "class").is_some_and(|c| v.split_whitespace().all(|w| c.split_whitespace().any(|x| x == w))),
                    Some(v) => self.tree.attr(n, &a.name).as_deref() == Some(&v),
                    None => true,
                })
            };
            let mut fit = all.iter().filter(is);
            if let (Some((file, i)), None) = (fit.next(), fit.next()) {
                self.src.insert(n, (file.to_string(), *i));
            }
        }
    }
    /// The same, as the copy of a project of React says it.
    fn written_by(&mut self) {
        let mut states: BTreeMap<String, &String> = BTreeMap::new();
        for n in 1..self.tree.all.len() {
            for (name, by) in [(AT, false), (BY, true)] {
                let Some(m) = self.tree.attr(n, name) else { continue };
                if states.is_empty() {
                    states = self.files.all.iter().filter(|f| self.files.marks(f.0)).map(|(n, f)| (digest(n, &f.text), n)).collect()
                }
                let Some((file, i)) = react::read(&m).and_then(|(s, i)| Some(((*states.get(s)?).clone(), i))) else { continue };
                if self.files.all[&file].code.all.len() <= i {
                    continue;
                }
                if by {
                    // Nothing else says who draws it: it is what this one stands for.
                    self.src.entry(n).or_insert((file.clone(), i));
                    self.named.insert(n, (file, i));
                } else {
                    self.src.insert(n, (file, i));
                }
            }
        }
    }
    /// The component an element is written in.
    fn unit_of(&self, file: &str, node: usize) -> Unit {
        (file.into(), self.files.all.get(file).filter(|_| node != 0).map_or("", |f| f.code.maker(node)).into())
    }
    /// Follows what a component draws.
    fn unit(&mut self, file: &str, of: &str, me: usize, many: bool, maybe: bool, deep: usize) {
        if of.is_empty() {
            return self.draw(file, 0, me, many, maybe, deep);
        }
        let files = self.files;
        let Some(f) = files.all.get(file) else { return };
        self.these(file, &f.code.tops(of), me, many, maybe, deep)
    }
    /// Follows what a file draws, in the order it does.
    fn draw(&mut self, file: &str, node: usize, me: usize, many: bool, maybe: bool, deep: usize) {
        let files = self.files;
        let Some(f) = files.all.get(file) else { return };
        if deep > 60 || self.uses.len() > 5000 {
            return;
        }
        // A content that is a page: what draws it is said in its settings.
        if f.sort == Sort::Entry {
            if let Some(to) = f.entry.said.iter().find(|s| s.name == "layout").and_then(|s| files.meant(file, &s.value)) {
                let i = self.uses.len();
                self.uses.push(Use { file: to.clone(), by: Some((file.into(), 0)), up: me, many, maybe, ..Use::default() });
                self.draw(&to, 0, i, many, maybe, deep + 1)
            }
            return;
        }
        // One that takes all it is given shows what is put in it, without a word of it.
        let e = &f.code.all[node];
        if node != 0 && self.takes(file, node) {
            return self.slot(me, None, many || e.many, maybe || e.maybe, deep);
        }
        self.these(file, &e.below, me, many, maybe, deep)
    }
    /// Whether an element of React shows what its component was given to hold.
    fn takes(&self, file: &str, node: usize) -> bool {
        let Some(f) = self.files.all.get(file).filter(|f| f.jsx()) else { return false };
        let e = &f.code.all[node];
        e.kind == Kind::Element && !e.below.iter().any(|c| f.code.all[*c].kind != Kind::Words || !f.text[f.code.all[*c].inner.clone()].trim().is_empty()) && e.attrs.iter().any(|a| a.name == "..." && super::style::passes(f, a))
    }
    fn these(&mut self, file: &str, all: &[usize], me: usize, many: bool, maybe: bool, deep: usize) {
        let files = self.files;
        let Some(f) = files.all.get(file) else { return };
        if deep > 60 || self.uses.len() > 5000 {
            return;
        }
        for c in all {
            let e = &f.code.all[*c];
            let (many, maybe) = (many || e.many, maybe || e.maybe);
            match e.kind {
                Kind::Words => {}
                Kind::Code if matches!(f.text[e.inner.clone()].trim(), "children" | "props.children") => self.slot(me, None, many, maybe, deep),
                Kind::Code if self.icon(f, *c, me).is_some() => self.slot(me, self.icon(f, *c, me).as_deref(), many, maybe, deep),
                Kind::Code => self.draw(file, *c, me, many, maybe, deep + 1),
                Kind::Element if e.name == "slot" => {
                    let name = f.given(e, "name");
                    if self.slotted(me, name.as_deref()).is_empty() { self.draw(file, *c, me, many, maybe, deep + 1) } else { self.slot(me, name.as_deref(), many, maybe, deep) }
                }
                Kind::Element if e.made() => match files.unit(file, &e.name).filter(|_| !self.hollow || e.attr("client:only").is_none()) {
                    Some((to, of)) => {
                        let i = self.uses.len();
                        self.uses.push(Use { file: to.clone(), of: of.clone(), by: Some((file.into(), *c)), up: me, many, maybe });
                        self.unit(&to, &of, i, many, maybe, deep + 1)
                    }
                    None => self.draw(file, *c, me, many, maybe, deep + 1),
                },
                Kind::Element => self.draw(file, *c, me, many, maybe, deep + 1),
            }
        }
    }
    /// `{icon}` in React is what Astro put there with `slot="icon"`: the name of that place.
    fn icon(&self, f: &File, node: usize, me: usize) -> Option<String> {
        let e = &f.code.all[node];
        let x = f.text[e.inner.clone()].trim();
        let x = x.strip_prefix("props.").unwrap_or(x);
        if !f.jsx() || !e.below.is_empty() || x.is_empty() || !x.chars().all(|c| c.is_alphanumeric() || c == '_') {
            return None;
        }
        // `slot="big-icon"` is given as `bigIcon`.
        [x.to_string(), dashed(x)].into_iter().find(|n| !self.slotted(me, Some(n)).is_empty())
    }
    /// What was put in a component for one of its places.
    fn slotted(&self, me: usize, name: Option<&str>) -> Vec<usize> {
        let Some((file, n)) = &self.uses[me].by else { return vec![] };
        let Some(f) = self.files.all.get(file) else { return vec![] };
        let of = |c: &usize| {
            let e = &f.code.all[*c];
            let says = e.kind != Kind::Words || !f.text[e.inner.clone()].trim().is_empty();
            says && f.given(e, "slot").as_deref() == name
        };
        f.code.all[*n].below.iter().copied().filter(of).collect()
    }
    fn slot(&mut self, me: usize, name: Option<&str>, many: bool, maybe: bool, deep: usize) {
        let all = self.slotted(me, name);
        let Some((file, _)) = self.uses[me].by.clone() else { return };
        let up = self.uses[me].up;
        let files = self.files;
        let Some(f) = files.all.get(&file) else { return };
        for c in all {
            let e = &f.code.all[c];
            let (many, maybe) = (many || e.many, maybe || e.maybe);
            if e.made()
                && let Some((to, of)) = files.unit(&file, &e.name).filter(|_| !self.hollow || e.attr("client:only").is_none()) {
                    let i = self.uses.len();
                    self.uses.push(Use { file: to.clone(), of: of.clone(), by: Some((file.clone(), c)), up, many, maybe });
                    self.unit(&to, &of, i, many, maybe, deep + 1);
                    continue;
                }
            if e.kind != Kind::Words {
                self.draw(&file, c, up, many, maybe, deep + 1)
            }
        }
    }
    /// Whether an element is the first of its component.
    fn begins(&self, n: usize, all: &BTreeMap<Unit, Vec<usize>>) -> bool {
        let Some((f, i)) = self.src.get(&n) else { return false };
        if f.starts_with(OUT) {
            return true;
        }
        let me = self.unit_of(f, *i);
        let Some(all) = all.get(&me).filter(|a| a.contains(i)) else { return false };
        // With several, one can be in another.
        all.len() == 1 || self.tree.over(n, 0).filter(|m| *m != n).find_map(|m| self.src.get(&m)).is_none_or(|(f, i)| self.unit_of(f, *i) != me || !all.contains(i))
    }
    /// The unit of an element, for its uses: one of the tool is by its file alone.
    fn unit_at(&self, n: usize) -> Option<Unit> {
        let (f, i) = self.src.get(&n)?;
        Some(if f.starts_with(OUT) { (f.clone(), String::new()) } else { self.unit_of(f, *i) })
    }
    /// The uses the page names itself, from the outside in: only their turn is to be found.
    fn told(&mut self) {
        let mut count: BTreeMap<(usize, usize), usize> = BTreeMap::new();
        for (n, by) in self.named.clone() {
            let Some(unit) = self.unit_at(n) else { continue };
            // What the page names may ask for another, that asks for this one.
            let from = |mut u: usize| {
                for _ in 0..60 {
                    if self.uses[u].by.as_ref() == Some(&by) {
                        return Some(u);
                    }
                    if self.uses[u].up == u {
                        return None;
                    }
                    u = self.uses[u].up
                }
                None
            };
            let mut all: Vec<(usize, usize)> = self.by.get(&unit).into_iter().flatten().filter_map(|u| Some((*u, from(*u)?))).collect();
            if all.len() > 1 {
                // The same line of a component used several times: which of them it is in.
                let asks = self.unit_of(&by.0, by.1);
                let up = self.tree.over(n, 0).filter(|m| *m != n).find(|m| self.unit_at(*m).as_ref() == Some(&asks)).and_then(|m| self.turn(m));
                if let Some(t) = up {
                    all.retain(|x| self.uses[x.1].up == t.0)
                }
            }
            let one = match all.as_slice() {
                [one] => one.0,
                // Seen in the order they are drawn, when each is drawn once.
                several if !several.is_empty() && several.iter().all(|u| !self.uses[u.0].many) => {
                    let i = count.entry((by.1, usize::MAX)).or_insert(0);
                    *i += 1;
                    match several.get(*i - 1) {
                        Some(u) => u.0,
                        None => continue,
                    }
                }
                _ => continue,
            };
            let i = count.entry((one, self.tree.all[n].up)).or_insert(0);
            self.first.insert(n, (one, *i));
            *i += 1
        }
    }
    /// Gives each component found on the page the use it is, when there is no doubt.
    fn turns(&mut self) {
        self.told();
        let heads: BTreeMap<Unit, Vec<usize>> = self.by.keys().map(|u| (u.clone(), if self.files.all.get(&u.0).is_some_and(|f| f.sort != Sort::Astro) { heads(self.files, &u.0, &u.1) } else { head(self.files, &u.0, &u.1).into_iter().collect() })).collect();
        // What holds it on the page is what holds it in the file, from the top down.
        let mut near: BTreeMap<(usize, Unit), Vec<usize>> = BTreeMap::new();
        for n in self.src.keys() {
            let Some(unit) = self.unit_at(*n).filter(|_| !self.first.contains_key(n)) else { continue };
            if self.begins(*n, &heads)
                && let Some(up) = self.tree.over(*n, 0).filter(|m| m != n).find(|m| self.src.contains_key(m)) {
                    near.entry((up, unit)).or_default().push(*n)
                }
        }
        for ((up, unit), found) in near {
            let (of, node) = &self.src[&up];
            let turn = self.turn(up);
            let mut uses: Vec<usize> = self.by.get(&unit).into_iter().flatten().copied().filter(|u| self.uses[*u].by.as_ref().is_some_and(|(f, n)| f == of && self.files.all.get(f).is_some_and(|x| x.code.holder(*n) == *node))).collect();
            if let Some(t) = turn {
                uses.retain(|u| self.uses[*u].up == t.0)
            }
            let given = self.dealt(&found, &uses);
            self.first.extend(given)
        }
        // The others are told by their order in the whole page.
        for (unit, uses) in &self.by {
            let first: Vec<usize> = self.src.keys().copied().filter(|n| self.unit_at(*n).as_ref() == Some(unit) && self.begins(*n, &heads)).collect();
            if !first.iter().any(|n| self.first.contains_key(n)) {
                let given = self.dealt(&first, uses);
                self.first.extend(given)
            }
        }
    }
    fn dealt(&self, found: &[usize], uses: &[usize]) -> Vec<(usize, Turn)> {
        let many: Vec<usize> = (0..uses.len()).filter(|i| self.uses[uses[*i]].many).collect();
        let maybe = uses.iter().any(|u| self.uses[*u].maybe);
        match (uses, many.as_slice()) {
            ([one], _) if !many.is_empty() || found.len() == 1 => found.iter().enumerate().map(|(i, n)| (*n, (*one, i))).collect(),
            (_, []) if found.len() == uses.len() => found.iter().zip(uses).map(|(n, u)| (*n, (*u, 0))).collect(),
            // All that is not one of the others is its list.
            (_, [one]) if !maybe && found.len() + 1 >= uses.len() => {
                let more = found.len() + 1 - uses.len();
                let of = |i: usize| if i < *one { (i, 0) } else if i < one + more { (*one, i - one) } else { (i + 1 - more, 0) };
                found.iter().enumerate().map(|(i, n)| (*n, (uses[of(i).0], of(i).1))).collect()
            }
            _ => vec![],
        }
    }
    /// Whether two elements are drawn by the same line, for one entry of a list and another.
    fn alike(&self, a: usize, b: usize) -> bool {
        self.src.get(&a) == self.src.get(&b) || self.roots(a).iter().any(|u| self.uses[*u].many && self.roots(b).contains(u))
    }
    /// The uses an element is the first of: a component may only draw another one.
    fn roots(&self, n: usize) -> Vec<usize> {
        let mut out = vec![];
        let mut next = self.first.get(&n).map(|t| t.0);
        while let Some(u) = next.filter(|u| !out.contains(u)) {
            out.push(u);
            next = self.uses[u].by.as_ref().filter(|(g, m)| *m != 0 && self.files.all.get(g).is_some_and(|f| f.sort != Sort::Astro && f.code.holder(*m) == 0)).map(|_| self.uses[u].up)
        }
        out
    }
    /// Its place in the nearest list it is in: how many like it, or like what holds it, come before.
    fn index(&self, n: usize) -> Vec<usize> {
        let mut known = self.places.borrow_mut();
        let (within, places) = &mut *known;
        if within.is_empty() {
            for m in self.src.keys() {
                within.entry(self.tree.all[*m].up).or_default().push(*m)
            }
        }
        // All that a list holds is asked about, one after the other: each place is looked for once.
        self.tree.over(n, 0).filter(|m| self.src.contains_key(m)).filter_map(|m| {
            *places.entry(m).or_insert_with(|| {
                let same: Vec<usize> = within[&self.tree.all[m].up].iter().copied().filter(|x| self.alike(*x, m)).collect();
                (same.len() > 1).then(|| same.iter().position(|x| *x == m).unwrap_or(0))
            })
        }).collect()
    }
    /// The use of its component an element is in.
    fn turn(&self, n: usize) -> Option<Turn> {
        let unit = self.unit_at(n)?;
        for m in self.tree.over(n, 0) {
            let Some(t) = self.first.get(&m) else { continue };
            if self.unit_at(m).as_ref() == Some(&unit) {
                return Some(*t);
            }
            // One whose first element is another component: that one is in it.
            let mut u = t.0;
            for _ in 0..60 {
                if self.uses[u].up == u {
                    break;
                }
                u = self.uses[u].up;
                if self.uses[u].file == unit.0 && self.uses[u].of == unit.1 && self.files.all.get(&unit.0).is_some_and(|f| f.sort != Sort::Astro) {
                    return Some((u, 0));
                }
            }
        }
        match self.by.get(&unit)?.as_slice() {
            [one] if !self.uses[*one].many || !unit.1.is_empty() => Some((*one, 0)),
            _ => None,
        }
    }
    /// What a name or a path of React's code is, in the files: where it is written, and what it is called there.
    fn refs(&self, x: &str, file: &str, node: usize, at: Option<Turn>, deep: usize) -> Vec<Unit> {
        let Some(f) = self.files.all.get(file).filter(|f| f.sort != Sort::Astro && deep < 14) else { return vec![] };
        let bare = value_of(x).0.replace("?.", ".").replace(['[', '!'], ".").replace(']', "").replace("..", ".");
        let mut all: Vec<&str> = bare.trim_end_matches('.').split('.').collect();
        if all.iter().any(|p| p.is_empty() || !p.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '$'))) {
            return vec![];
        }
        let props = all.len() > 1 && matches!(all[0], "props" | "$props");
        if props {
            all.remove(0);
        }
        let (first, rest) = (all[0], &all[1..]);
        let join = |a: &str| std::iter::once(a).chain(rest.iter().copied()).filter(|p| !p.is_empty()).collect::<Vec<_>>().join(".");
        if !props && let Some((list, one, up)) = self.lists(file, node).into_iter().find(|l| names(&l.1).any(|n| n == first)) {
            let inside = one.starts_with(['{', '[']);
            let of = list.trim().strip_prefix("Object.entries(").or_else(|| list.trim().strip_prefix("Object.values(")).and_then(|l| l.rsplit_once(')')).map(|l| l.0);
            let mut out = vec![];
            for (g, name) in self.refs(of.unwrap_or(&list), file, up, at, deep + 1) {
                for k in self.under(&g, &name) {
                    match of {
                        // `[k, v]`: only what it holds is written as a value.
                        Some(_) => if names(&one).last().is_some_and(|l| l == first) {
                            out.push((g.clone(), format!("{name}.{}", join(&k))))
                        }
                        None if k.bytes().all(|b| b.is_ascii_digit()) => out.push((g.clone(), format!("{name}.{k}{}{}", if inside || !rest.is_empty() { "." } else { "" }, if inside { join(first) } else { rest.join(".") }))),
                        None => {}
                    }
                }
            }
            return out;
        }
        // Given by who uses the component.
        if let Some((u, _)) = at
            && let Some((g, m)) = &self.uses[u].by
                && self.unit_of(file, node) == (self.uses[u].file.clone(), self.uses[u].of.clone()) && let Some(o) = self.files.all.get(g) {
                    let (e, up) = (&o.code.all[*m], Some((self.uses[u].up, 0)));
                    let given = f.code.called(&f.text, &self.uses[u].of, first);
                    if let Some(a) = e.attr(&given).or_else(|| e.attr(&dashed(&given))) {
                        let given = &a.name;
                        return match &a.value {
                            Val::Words(_) if rest.is_empty() => vec![(g.clone(), format!("{}/{given}", o.code.at(*m)))],
                            Val::Code(v) if super::files::literal(o.text[v.clone()].trim()).is_some() => vec![(g.clone(), format!("{}/{given}", o.code.at(*m)))],
                            Val::Code(v) => self.refs(&join(value_of(&o.text[v.clone()]).0), g, *m, up, deep + 1),
                            _ => vec![],
                        };
                    }
                    for a in e.attrs.iter().filter(|a| a.name == "...") {
                        if let Val::Code(v) = &a.value {
                            let of = format!("{}.{}", o.text[v.clone()].trim().trim_start_matches("...").trim(), std::iter::once(given.as_str()).chain(rest.iter().copied()).collect::<Vec<_>>().join("."));
                            let all: Vec<Unit> = self.refs(&of, g, *m, up, deep + 1).into_iter().filter(|(g, n)| self.has(g, n)).collect();
                            if !all.is_empty() {
                                return all;
                            }
                        }
                    }
                }
        let name = join(first);
        if self.has(file, &name) {
            return vec![(file.into(), name)];
        }
        if f.sort == Sort::Vue && let Some(name) = self.vue(f, &name) {
            return vec![(file.into(), name)];
        }
        if let Some(i) = f.code.imports.iter().find(|i| i.name == first) {
            let Some(to) = self.files.meant(file, &f.text[i.from.clone()]) else { return vec![] };
            let name = match i.of.as_str() {
                "*" => rest.join("."),
                "default" if to.ends_with(".json") => rest.join("."),
                "default" => {
                    let main = self.files.all.get(&to).map(|o| o.code.main.clone()).unwrap_or_default();
                    join(if main.is_empty() { "default" } else { &main })
                }
                of => join(of),
            };
            return vec![(to, name)];
        }
        // `const top = plans.slice(0, 3)`
        let said = f.text.split(&format!("const {first} = ")).nth(1).and_then(|t| t.split([';', '\n']).next()).filter(|t| !t.trim().is_empty() && !t.contains("=>"));
        said.map(|t| self.refs(&join(value_of(t).0), file, node, at, deep + 1)).unwrap_or_default()
    }
    /// What Vue calls by its last name alone: `data() { return { title: 'A' } }`, `props: { title: { default: 'A' } }`,
    /// `withDefaults(…, { title: 'A' })`.
    fn vue(&self, f: &File, name: &str) -> Option<String> {
        let within = |n: &str| {
            let i = n.match_indices(name).map(|m| m.0).find(|i| n[..*i].ends_with('.') && (n[i + name.len()..].is_empty() || n[i + name.len()..].starts_with('.')))?;
            // Not in a list: one of its entries has a name of its own.
            (!n[..i].split('.').any(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))).then(|| format!("{}{}", &n[..i + name.len()], if n[i + name.len()..] == *".default" { ".default" } else { "" }))
        };
        let all: BTreeSet<String> = f.said().map(|s| &s.name).chain(f.code.rows.iter().map(|r| &r.0)).filter_map(|n| within(n)).collect();
        if all.len() == 1 { all.into_iter().next() } else { None }
    }
    /// Whether a file says something of this name, or in it.
    fn has(&self, file: &str, name: &str) -> bool {
        self.files.all.get(file).is_some_and(|f| f.said().map(|s| &s.name).chain(f.code.rows.iter().map(|r| &r.0)).any(|n| n.strip_prefix(name).is_some_and(|r| r.is_empty() || r.starts_with('.') || name.is_empty())))
            || name.split_once('/').is_some_and(|(at, a)| self.files.all.get(file).is_some_and(|f| f.code.find(at).is_some_and(|n| f.code.all[n].attr(a).is_some())))
    }
    /// The names right under this one: `0`, `1`… for a list.
    fn under(&self, file: &str, name: &str) -> BTreeSet<String> {
        let Some(f) = self.files.all.get(file) else { return BTreeSet::new() };
        f.said().map(|s| &s.name).chain(f.code.rows.iter().map(|r| &r.0)).filter_map(|n| if name.is_empty() { Some(n.as_str()) } else { n.strip_prefix(name)?.strip_prefix('.') }).filter_map(|r| r.split('.').next()).map(String::from).collect()
    }
    /// The lists an element is drawn for each entry of, from the nearest.
    fn lists(&self, file: &str, node: usize) -> Vec<(String, String, usize)> {
        let (mut out, mut n) = (vec![], node);
        while let Some(l) = self.list_near(file, n) {
            n = l.2;
            out.push(l)
        }
        out
    }
    /// The places a value worked out by a file can come from.
    fn places(&self, x: &str, file: &str, node: usize, at: Option<Turn>, deep: usize) -> Vec<Said> {
        let x = x.trim().trim_end_matches('!');
        let x = x.strip_suffix("as string").unwrap_or(x).trim();
        let x = x.split_once("??").or_else(|| x.split_once("||")).map_or(x, |p| p.0).trim();
        let Some(f) = self.files.all.get(file).filter(|_| deep < 12) else { return vec![] };
        let told: Vec<Said> = self.refs(x, file, node, at, deep).into_iter().flat_map(|(g, name)| {
            if let Some(text) = super::change::value(self.files, &g, &name) {
                return vec![(g, name, crate::model::shown(&text.0))];
            }
            // An entry that only says the name of something else: it is written there.
            let Some(o) = self.files.all.get(&g) else { return vec![] };
            let to = o.code.paths.iter().find_map(|(n, at)| name.strip_prefix(n.as_str()).filter(|r| r.is_empty() || r.starts_with('.')).map(|r| format!("{}{r}", &o.text[at.clone()])));
            to.map(|t| self.places(&t, &g, 0, None, deep + 1)).unwrap_or_default()
        }).collect();
        if !told.is_empty() {
            return told;
        }
        let bare = x.replace("?.", ".").replace('[', ".").replace(']', "");
        let mut all: Vec<&str> = bare.split('.').collect();
        if all.iter().any(|p| p.is_empty() || !p.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '$'))) {
            return vec![];
        }
        let props = bare.starts_with("Astro.props.") || bare.starts_with("props.");
        if props {
            all.drain(..if all[0] == "Astro" { 2 } else { 1 });
        }
        let Some((first, rest)) = all.split_first() else { return vec![] };
        let join = |a: &str, rest: &[&str]| std::iter::once(a).chain(rest.iter().copied()).collect::<Vec<_>>().join(".");
        // The name a list gives each of its entries.
        if let Some((list, over, at_list)) = (!props).then(|| self.list(file, node, first)).flatten() {
            let after = if over { rest.to_vec() } else { all.clone() };
            // A list in an entry of another one: `plan.features`.
            let bare = list.replace("?.", ".");
            let (one, inside) = bare.split_once('.').unwrap_or((&bare, ""));
            let outer = self.list(file, at_list, one).map(|o| if o.1 { inside } else { bare.as_str() });
            if let Some(inside) = outer.filter(|i| !i.is_empty()) {
                let all = self.entries(file, at_list, one, at, deep + 1);
                let mine = |r: &str| {
                    let r = r.strip_prefix(inside).and_then(|r| r.strip_prefix('.'))?;
                    let (n, r) = r.split_once('.').unwrap_or((r, ""));
                    (n.bytes().all(|b| b.is_ascii_digit()) && r == after.join(".")).then_some(())
                };
                let out: Vec<Said> = all.into_iter().filter(|(r, _)| mine(r).is_some()).map(|x| x.1).collect();
                if !out.is_empty() {
                    return out;
                }
            }
            let mut out = vec![];
            for (file, name, text) in self.places_in(&list, file, node, at, deep + 1) {
                let Some(r) = name.strip_prefix('.') else { continue };
                let p = r.split_once('.').unwrap_or((r, ""));
                if p.0.bytes().all(|b| b.is_ascii_digit()) && p.1 == after.join(".") {
                    out.push((file.clone(), format!("{}{name}", self.base(&list, &file)), text))
                }
            }
            if !out.is_empty() {
                return out;
            }
            // The list is one of contents, or one that a content has.
            let tail: Vec<&str> = list.split('.').skip(1).filter(|p| *p != "data").collect();
            let after: Vec<&str> = after.into_iter().skip_while(|p| *p == "data").collect();
            let of = self.contents(file, node);
            return of
                .into_iter()
                .filter(|s| {
                    if s.1 == after.join(".") {
                        return true;
                    }
                    let Some(r) = s.1.strip_prefix(&tail.join(".")).filter(|r| !tail.is_empty() && r.starts_with('.')) else { return false };
                    let (n, r) = r[1..].split_once('.').unwrap_or((&r[1..], ""));
                    !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()) && r == after.join(".")
                })
                .collect();
        }
        // Given by who uses it.
        if let Some((u, _)) = at
            && let Some((g, m)) = &self.uses[u].by
                && let Some(o) = self.files.all.get(g) {
                    let (e, up) = (&o.code.all[*m], Some((self.uses[u].up, 0)));
                    if let Some(a) = e.attr(first) {
                        return match &a.value {
                            Val::Words(v) if rest.is_empty() => vec![(g.clone(), format!("{}/{first}", o.code.at(*m)), plain(&o.text[v.clone()].replace('<', "&lt;")))],
                            Val::Code(v) => match super::files::literal(o.text[v.clone()].trim()) {
                                Some(t) => vec![(g.clone(), format!("{}/{first}", o.code.at(*m)), t)],
                                None => self.places(&join(o.text[v.clone()].trim(), rest), g, *m, up, deep + 1),
                            },
                            _ => vec![],
                        };
                    }
                    for a in e.attrs.iter().filter(|a| a.name == "...") {
                        if let Val::Code(v) = &a.value {
                            let all = self.places(&join(o.text[v.clone()].trim().trim_start_matches("..."), &all), g, *m, up, deep + 1);
                            if !all.is_empty() {
                                return all;
                            }
                        }
                    }
                }
        let name = all.join(".");
        let here: Vec<Said> = f.said().filter(|s| s.name == name).map(|s| (file.to_string(), s.name.clone(), s.value.clone())).collect();
        if !here.is_empty() || props {
            return here;
        }
        if let Some(i) = f.code.imports.iter().find(|i| i.name == *first) {
            let from = &f.text[i.from.clone()];
            if let Some(o) = self.files.meant(file, from).and_then(|to| Some((self.files.all.get(&to)?, to))) {
                let name = match i.of.as_str() {
                    "*" => rest.join("."),
                    "default" if o.1.ends_with(".json") => rest.join("."),
                    of => join(of, rest),
                };
                return o.0.said().filter(|s| s.name == name).map(|s| (o.1.clone(), s.name.clone(), s.value.clone())).collect();
            }
            // A picture: the file is what the import says.
            return vec![(file.into(), format!("{first}/from"), from.into())];
        }
        // A content, brought by the tool: its field has this name, wherever it is.
        let mut last = rest;
        if last.first() == Some(&"data") {
            last = &last[1..]
        }
        let name = if last.is_empty() { first.to_string() } else { last.join(".") };
        self.contents(file, node).into_iter().filter(|s| s.1 == name).collect()
    }
    /// All that is in the entries of the list this name is an entry of, each by what it is called there.
    fn entries(&self, file: &str, node: usize, name: &str, at: Option<Turn>, deep: usize) -> Vec<(String, Said)> {
        let Some((list, ..)) = self.list(file, node, name).filter(|_| deep < 12) else { return vec![] };
        let of = |(f, name, text): Said| {
            let (n, r) = name.strip_prefix('.')?.split_once('.')?;
            n.bytes().all(|b| b.is_ascii_digit()).then(|| (r.to_string(), (f.clone(), format!("{}{name}", self.base(&list, &f)), text)))
        };
        self.places_in(&list, file, node, at, deep).into_iter().filter_map(of).collect()
    }
    /// All the contents say: those of the one the page is about first of all, when they are not listed.
    fn contents(&self, file: &str, node: usize) -> Vec<Said> {
        let own = self.own.as_ref().filter(|_| self.list_near(file, node).is_none_or(|l| l.0.contains(".data.")));
        let of = |n: &str, sort: Sort| matches!(sort, Sort::Entry | Sort::Yaml) || n.ends_with(".json") && n.contains("content/");
        self.files.all.iter().filter(|f| own.map_or_else(|| of(f.0, f.1.sort), |o| f.0 == o)).flat_map(|(n, f)| f.said().map(move |s| (n.clone(), s.name.clone(), s.value.clone()))).collect()
    }
    /// The list an element is drawn for each entry of: what the code calls it, and what it calls an entry.
    fn list_near(&self, file: &str, node: usize) -> Option<(String, String, usize)> {
        let f = self.files.all.get(file)?;
        let mut n = node;
        while n != 0 {
            let e = &f.code.all[n];
            if let Some((list, one)) = &e.list {
                return Some((list.clone(), one.clone(), e.up));
            }
            if e.kind == Kind::Code {
                let t = &f.text[e.inner.clone()];
                if let Some(i) = t.find(".map(") {
                    let after = t[i + 5..].trim_start().trim_start_matches("async ").trim_start_matches('(').trim_start();
                    let one = if after.starts_with('{') { after[..=after.find('}')?].to_string() } else if after.starts_with('[') { after[..=after.find(']')?].to_string() } else { after.chars().take_while(|c| c.is_alphanumeric() || matches!(c, '_' | '$')).collect() };
                    return Some((t[..i].trim().to_string(), one, e.up));
                }
            }
            n = e.up
        }
        None
    }
    /// Whether this name is that of an entry, or of one of its fields when `{ title, to }` takes them out.
    fn list(&self, file: &str, node: usize, name: &str) -> Option<(String, bool, usize)> {
        let (list, one, up) = self.list_near(file, node)?;
        if one == name {
            return Some((list, true, up));
        }
        let inside = one.strip_prefix('{')?.strip_suffix('}')?;
        inside.split(',').any(|p| p.split([':', '=']).next().is_some_and(|p| p.trim() == name)).then_some((list, false, up))
    }
    /// What a list is called where it is written.
    fn base(&self, list: &str, file: &str) -> String {
        if list.starts_with('[') {
            // Written on the spot.
            let Some(f) = self.files.all.get(file) else { return String::new() };
            let at = f.code.said.iter().find(|s| s.name.contains("/list") && f.code.all.iter().any(|n| n.kind == Kind::Code && (n.inner.contains(&s.at.start) && f.text[n.inner.clone()].trim_start().starts_with(list) || n.open.contains(&s.at.start) && n.list.as_ref().is_some_and(|l| l.0 == list))));
            return at.map(|s| s.name[..s.name.find("/list").unwrap_or_default()].to_string() + "/list" + s.name[s.name.find("/list").unwrap_or_default() + 5..].split('.').next().unwrap_or_default()).unwrap_or_default();
        }
        let name = list.replace("?.", ".");
        let name = name.trim_start_matches("Astro.props.");
        let Some(f) = self.files.all.get(file) else { return String::new() };
        // The same name, or that of the end of it: `site.links` is `links` where it is exported.
        let mut n = name;
        loop {
            if f.said().any(|s| s.name.strip_prefix(n).is_some_and(|r| r.starts_with('.'))) {
                return n.into();
            }
            match n.split_once('.') {
                Some((_, r)) => n = r,
                None => break,
            }
        }
        if f.said().any(|s| s.name.starts_with("default.0")) { "default".into() } else { String::new() }
    }
    /// All a list holds, by `.0.title`; a list the tool gives is the contents themselves.
    fn places_in(&self, list: &str, file: &str, node: usize, at: Option<Turn>, deep: usize) -> Vec<Said> {
        if !list.starts_with('[') && !list.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '$' | '.' | '?')) {
            return vec![];
        }
        let list = list.replace("?.", ".");
        let mut parts = list.split('.');
        let first = if list.starts_with("Astro.props.") { parts.nth(2) } else { parts.next() }.unwrap_or_default().to_string();
        let mut look: Vec<String> = vec![file.into()];
        if let Some(f) = self.files.all.get(file) {
            look.extend(f.code.imports.iter().filter(|i| i.name == first).filter_map(|i| self.files.meant(file, &f.text[i.from.clone()])))
        }
        // Given by who uses the component.
        let mut turn = at;
        for _ in 0..8 {
            let Some((g, m)) = turn.and_then(|t| self.uses[t.0].by.clone()) else { break };
            if let Some(o) = self.files.all.get(&g)
                && let Some(Val::Code(v)) = o.code.all[m].attr(&first).map(|a| &a.value) {
                    let head: String = o.text[v.clone()].trim().split('.').next().unwrap_or_default().into();
                    look.push(g.clone());
                    look.extend(o.code.imports.iter().filter(|i| i.name == head).filter_map(|i| self.files.meant(&g, &o.text[i.from.clone()])))
                }
            turn = turn.map(|t| (self.uses[t.0].up, 0))
        }
        let _ = (node, deep);
        let mut out = vec![];
        for n in look {
            let base = self.base(&list, &n);
            let Some(f) = self.files.all.get(&n) else { continue };
            for s in f.said() {
                if let Some(r) = if base.is_empty() { None } else { s.name.strip_prefix(base.as_str()) }.filter(|r| r.starts_with('.')) {
                    out.push((n.clone(), r.to_string(), s.value.clone()))
                }
            }
        }
        out
    }
    /// The one place that says this. For the entries of a list, the one at this turn when several say the same.
    fn sure(&self, all: Vec<Said>, words: &str, turn: &[usize]) -> Option<(String, String)> {
        let mut all: Vec<Said> = all.into_iter().filter(|p| one_line(&p.2) == words).collect();
        all.sort();
        all.dedup();
        match all.as_slice() {
            [one] => Some((one.0.clone(), one.1.clone())),
            several => {
                // `plans.1.features.0` is the first of the second.
                let at = |name: &str| {
                    let all: Vec<usize> = name.split('.').rev().filter_map(|p| p.parse().ok()).collect();
                    !all.is_empty() && !turn.is_empty() && (all.iter().zip(turn).all(|x| x.0 == x.1) || all.len() < turn.len() && turn[turn.len() - all.len()..] == all[..])
                };
                let mut here = several.iter().filter(|p| at(&p.1));
                here.next().filter(|_| here.next().is_none()).map(|p| (p.0.clone(), p.1.clone()))
            }
        }
    }
    /// The entry of a list written in the code that an element is drawn for, when each entry draws one.
    fn row(&self, n: usize, file: &str, node: usize, at: Option<Turn>, index: &[usize]) -> Option<(String, String)> {
        let f = self.files.all.get(file)?;
        let (list, _, up) = self.list_near(file, node).filter(|_| f.code.all[node].many)?;
        // Only the first element for each entry, and not what is in it.
        let near = f.code.holder(node);
        if near != 0 && f.code.all[near].open.start > f.code.all[up].open.start && self.list_near(file, near).is_some_and(|l| l.2 == up && l.0 == list) {
            return None;
        }
        let i = *index.first()?;
        let mut cut = false;
        let digits = |r: &str| !r.is_empty() && r.bytes().all(|b| b.is_ascii_digit());
        // Where each list that can be meant is, by the name of its file and its own.
        let mut all: BTreeSet<(String, String)> = self.places_in(&list, file, node, at, 0).into_iter().map(|(g, ..)| (g.clone(), self.base(&list, &g))).collect();
        let bare = list.replace("?.", ".");
        let (one, inside) = bare.split_once('.').unwrap_or((&bare, ""));
        if let Some((_, over, _)) = self.list(file, up, one) {
            let inside = if over { inside } else { bare.as_str() };
            let outer = self.entries(file, up, one, at, 0);
            all = outer.into_iter().filter_map(|(r, s)| digits(r.strip_prefix(inside)?.strip_prefix('.')?.split('.').next()?).then(|| (s.0, s.1[..s.1.len() - r.len() + inside.len()].to_string()))).collect();
            // `plans.1.points`: that of the entry this one is in.
            all.retain(|(_, name)| index.get(1).is_some_and(|o| name.split('.').rev().find_map(|p| p.parse::<usize>().ok()) == Some(*o)))
        }
        if f.sort != Sort::Astro {
            // In the order they are written, or the first of them only.
            cut = value_of(&list).1?;
            all = self.refs(&list, file, up, at, 0).into_iter().filter(|(_, name)| name.split('.').rev().filter_map(|p| p.parse::<usize>().ok()).zip(&index[1..]).all(|x| x.0 == *x.1)).collect()
        }
        let (Some((g, name)), 1) = (all.first(), all.len()) else { return None };
        let rows = self.files.all.get(g)?.code.rows.iter().filter(|r| r.0.strip_prefix(name.as_str()).and_then(|r| r.strip_prefix('.')).is_some_and(digits)).count();
        // The code may leave some of them out, or put them in another order: that shows by their number.
        let same = self.src.keys().filter(|m| self.tree.all[**m].up == self.tree.all[n].up && self.alike(**m, n)).count();
        ((rows == same || cut && same < rows) && i < rows).then(|| (g.clone(), format!("{name}.{i}")))
    }
    fn marks(&self) -> Seen {
        let mut out = Seen::default();
        let mut from: BTreeMap<usize, String> = BTreeMap::new();
        let mut field: BTreeMap<usize, String> = BTreeMap::new();
        let mut entry: BTreeMap<usize, String> = BTreeMap::new();
        let piece = |f: &str, n: usize| self.files.all.get(f).map(|x| format!("{ITEM}{f}@{}", x.code.at(n)));
        let mut holds: BTreeMap<&str, Option<usize>> = BTreeMap::new();
        for (&n, (file, node)) in &self.src {
            // A page that waits for its first words says where they go.
            if *holds.entry(file).or_insert_with(|| super::fresh::empty(self.files, file)) == Some(*node) {
                from.insert(n, format!("{ITEM}{file}@"));
                out.files.insert(file.clone());
                continue;
            }
            let turn = self.turn(n);
            // The first element of a component is that component, for who points at it.
            let user = self.first.get(&n).and_then(|t| self.uses[t.0].by.clone());
            let own = if file.starts_with(OUT) { None } else { piece(file, *node) };
            if !file.starts_with(OUT) {
                out.files.insert(file.clone());
            }
            let me = match &user {
                Some((g, m)) if *m != 0 && self.alone(file, *node) => {
                    out.files.insert(g.clone());
                    let p = piece(g, *m);
                    if let (Some(p), Some(o)) = (&p, &own) {
                        out.roots.insert(p.clone(), o.clone());
                    }
                    p
                }
                _ => own.clone(),
            };
            let Some(me) = me else { continue };
            *out.times.entry(me.clone()).or_insert(0) += 1;
            if let Some(o) = &own {
                out.classes.entry(me.clone()).or_default().insert((o.clone(), self.tree.attr(n, "class").unwrap_or_default().to_string()));
            }
            from.insert(n, me.clone());
            let index = self.index(n);
            if file.starts_with(OUT) {
                // `Image` of the tool: what it shows is what it is given.
                if let Some((g, m)) = user {
                    let up = turn.map(|t| (self.uses[t.0].up, 0));
                    self.picture(n, &g, m, up, &index, &me, &mut field, &mut out)
                }
                continue;
            }
            let Some(f) = self.files.all.get(file) else { continue };
            let e = &f.code.all[*node];
            let row = self.row(n, file, *node, turn, &index).or_else(|| self.roots(n).into_iter().find_map(|u| {
                let (g, m) = self.uses[u].by.as_ref()?;
                self.row(n, g, *m, Some((self.uses[u].up, 0)), &index)
            }));
            if let Some((g, name)) = row {
                out.files.insert(g.clone());
                entry.insert(n, format!("{ITEM}{g}#{name}"));
            }
            if self.files.tag(f, e) == "img" {
                self.picture(n, file, *node, turn, &index, &me, &mut field, &mut out);
                continue;
            }
            // What it says.
            let words = self.tree.says(n);
            if !words.is_empty() {
                let inside: Vec<usize> = e.below.iter().copied().filter(|c| f.code.all[*c].kind != Kind::Words || !f.text[f.code.all[*c].inner.clone()].trim().is_empty()).collect();
                let takes = self.takes(file, *node);
                // What it is given, with a picture of its own beside.
                let put = |c: &&usize| {
                    if turn.is_some_and(|t| self.icon(f, **c, t.0).is_some()) {
                        return true;
                    }
                    let c = &f.code.all[**c];
                    c.kind == Kind::Element && c.name == "slot" || c.kind == Kind::Code && matches!(f.text[c.inner.clone()].trim(), "children" | "props.children")
                };
                if let Some(one) = inside.iter().find(put).or(if inside.len() == 1 { inside.first() } else { takes.then_some(node) }) {
                    let c = &f.code.all[*one];
                    let t = f.text[c.inner.clone()].trim();
                    let given = takes || put(&one);
                    let found = if given {
                        turn.and_then(|t| {
                            let (g, m) = self.uses[t.0].by.clone()?;
                            let o = self.files.all.get(&g)?;
                            let place = if c.name == "slot" { f.given(c, "name") } else { self.icon(f, *one, t.0) };
                            let mut inside = self.slotted(t.0, place.as_deref());
                            // A place of its own holds what is in it.
                            while let [one] = inside.as_slice()
                                && o.code.all[*one].name.starts_with('#') {
                                    let all = o.code.all[*one].below.clone();
                                    inside = all.into_iter().filter(|c| o.code.all[*c].kind != Kind::Words || !o.text[o.code.all[*c].inner.clone()].trim().is_empty()).collect()
                                }
                            if place.is_some() && !matches!(inside.as_slice(), [one] if o.code.all[*one].kind == Kind::Code) {
                                return None;
                            }
                            if let [one] = inside.as_slice() {
                                let c = &o.code.all[*one];
                                if c.kind == Kind::Code && c.below.is_empty() {
                                    return self.sure(self.places(&o.text[c.inner.clone()], &g, *one, Some((self.uses[t.0].up, 0)), 0), words, &index);
                                }
                            }
                            let said = o.reads(&inside).filter(|w| !w.contains('{') && one_line(&plain(w)) == words)?;
                            (!said.is_empty()).then(|| (g, format!("{}/words", o.code.at(m))))
                        })
                    } else if c.kind == Kind::Code && c.below.is_empty() {
                        self.sure(self.places(t, file, *one, turn, 0), words, &index)
                    } else {
                        None
                    };
                    if let Some((g, name)) = found {
                        out.files.insert(g.clone());
                        field.insert(n, format!("{ITEM}{g}#{name}"));
                    }
                }
            }
            // One field among what the file says there itself: `“{quote}”`, `{name}<small>{role}</small>`.
            if !field.contains_key(&n)
                && let Some((g, name)) = self.beside(n, f, file, *node, turn, &index) {
                    out.files.insert(g.clone());
                    field.insert(n, format!("{ITEM}{g}#{name}"));
                }
            if let Some((_, said)) = f.spoken(*node).filter(|s| s.1.contains('{'))
                && let Some(g) = worked(&said, self.tree.says(n)) {
                    out.given.insert(me.clone(), g);
                }
            // Where it goes.
            if let (Some(a), Some(to)) = (e.attr("href").or_else(|| e.attr("to")), self.tree.attr(n, "href")) {
                let found = match &a.value {
                    Val::Code(v) if super::files::literal(f.text[v.clone()].trim()).is_none() => self.sure(self.places(&f.text[v.clone()], file, *node, turn, 0), &to, &index).map(|(g, name)| (format!("{ITEM}{g}"), name)),
                    Val::None => None,
                    _ => own.clone().and_then(|o| o.split_once('@').map(|(i, at)| (i.to_string(), format!("{at}/{}", a.name)))),
                };
                if let Some(l) = found {
                    out.files.insert(l.0.trim_start_matches(ITEM).into());
                    // What is said there and where it goes: one asks for it by either.
                    out.links.insert(field.get(&n).cloned().unwrap_or_else(|| me.clone()), l);
                }
            }
        }
        self.body(&mut from, &mut out);
        out.html = self.written(&from, &field, &entry);
        out
    }
    /// Whether the file itself says words there, and not only signs.
    fn wordy(&self, f: &File, node: usize) -> bool {
        f.code.all[node].below.iter().map(|c| &f.code.all[*c]).any(|c| c.kind == Kind::Words && plain(&f.text[c.inner.clone()]).contains(char::is_alphanumeric))
    }
    /// The one field an element says itself, with elements beside it or signs around it.
    fn beside(&self, n: usize, f: &File, file: &str, node: usize, turn: Option<Turn>, index: &[usize]) -> Option<(String, String)> {
        let all: Vec<&super::markup::Node> = f.code.all[node].below.iter().map(|c| &f.code.all[*c]).collect();
        let text = |c: &super::markup::Node| f.text[c.inner.clone()].trim().to_string();
        let mut codes = f.code.all[node].below.iter().filter(|c| {
            let x = &f.code.all[**c];
            x.kind == Kind::Code && x.below.is_empty() && !text(x).is_empty() && !text(x).starts_with("/*") && super::files::literal(&text(x)).is_none()
        });
        let one = *codes.next().filter(|_| codes.next().is_none())?;
        // What the code draws or not would be read as words.
        if self.wordy(f, node) || all.iter().any(|c| c.kind == Kind::Code && !c.below.is_empty()) {
            return None;
        }
        let signs = |before: bool| {
            let here = |c: &&&super::markup::Node| (c.open.start < f.code.all[one].open.start) == before && c.kind == Kind::Words;
            one_line(&all.iter().filter(here).map(|c| plain(&f.text[c.inner.clone()])).collect::<String>())
        };
        let said = self.tree.alone(n);
        let words = said.strip_prefix(&signs(true))?.strip_suffix(&signs(false))?.trim();
        self.sure(self.places(&text(&f.code.all[one]), file, one, turn, 0), words, index).filter(|_| !words.is_empty())
    }
    /// Whether a component is one element with the rest in it.
    fn alone(&self, file: &str, node: usize) -> bool {
        file.starts_with(OUT) || self.files.all.get(file).is_some_and(|f| if f.jsx() {
            // Each way out of its code is one.
            let of = f.code.maker(node);
            f.code.elements(0).iter().filter(|n| f.code.maker(**n) == of).all(|n| !f.code.all[*n].name.is_empty() && !f.code.all[*n].name.ends_with("Fragment"))
        } else { f.code.elements(0).iter().filter(|n| !matches!(f.code.all[**n].name.as_str(), "style" | "script")).count() == 1 })
    }
    #[allow(clippy::too_many_arguments)]
    fn picture(&self, n: usize, file: &str, node: usize, turn: Option<Turn>, index: &[usize], me: &str, field: &mut BTreeMap<usize, String>, out: &mut Seen) {
        let Some(f) = self.files.all.get(file) else { return };
        let Some(a) = f.code.all[node].attr("src") else { return };
        let shown = self.tree.attr(n, "src").unwrap_or_default();
        let shown = unescaped(&shown);
        let found = match &a.value {
            Val::Code(v) if super::files::literal(f.text[v.clone()].trim()).is_none() => {
                let mut all: Vec<Said> = self.places(&f.text[v.clone()], file, node, turn, 0).into_iter().filter(|p| p.2.rsplit('/').next().is_some_and(|name| !name.is_empty() && shown.contains(name.rsplit_once('.').map_or(name, |x| x.0)))).collect();
                all.sort();
                all.dedup();
                let same = all.len();
                let one = all.iter().find(|p| p.1.contains(&format!(".{}.", index.first().copied().unwrap_or(0)))).filter(|_| same > 1).or_else(|| all.first().filter(|_| same == 1)).cloned();
                one.map(|p| (p.0, p.1))
            }
            Val::None => None,
            _ => Some((file.to_string(), format!("{}/src", f.code.at(node)))),
        };
        if let Some((g, name)) = found {
            out.files.insert(g.clone());
            // One the element itself says is its own.
            if format!("{ITEM}{g}@{}", name.trim_end_matches("/src")) != me {
                field.insert(n, format!("{ITEM}{g}#{name}"));
            }
            out.pictures.insert(field.get(&n).cloned().unwrap_or_else(|| me.into()), (format!("{ITEM}{g}"), name));
        }
        if let (Some(a), Some(alt)) = (f.code.all[node].attr("alt"), self.tree.attr(n, "alt").filter(|a| !a.is_empty())) {
            let found = match &a.value {
                Val::Code(v) if super::files::literal(f.text[v.clone()].trim()).is_none() => self.sure(self.places(&f.text[v.clone()], file, node, turn, 0), &alt, index),
                Val::None => None,
                _ => Some((file.to_string(), format!("{}/alt", f.code.at(node)))),
            };
            if let Some((g, name)) = found {
                out.alts.insert(field.get(&n).cloned().unwrap_or_else(|| me.into()), (format!("{ITEM}{g}"), name));
            }
        }
    }
    /// The words of the content the page is about: the tool does not say where they are written.
    fn body(&self, from: &mut BTreeMap<usize, String>, out: &mut Seen) {
        let Some(own) = &self.own else { return };
        let Some(e) = self.files.all.get(own) else { return };
        out.files.insert(own.clone());
        let mut by: BTreeMap<(String, String), Vec<usize>> = BTreeMap::new();
        for (i, b) in e.entry.blocks.iter().enumerate() {
            if let Some(h) = &b.html {
                by.entry((b.tag.clone(), one_line(&plain(h)))).or_default().push(i)
            }
        }
        let mut found: BTreeMap<(String, String), Vec<usize>> = BTreeMap::new();
        for n in 1..self.tree.all.len() {
            let tag = self.tree.all[n].tag.clone();
            if self.src.contains_key(&n) || !matches!(tag.as_str(), "p" | "li" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6") {
                continue;
            }
            let key = (tag, self.tree.says(n).to_string());
            if by.contains_key(&key) {
                found.entry(key).or_default().push(n)
            }
        }
        for (key, all) in found {
            let blocks = &by[&key];
            // The same words twice are in the same order in both.
            if blocks.len() == all.len() {
                for (n, b) in all.into_iter().zip(blocks) {
                    // A line of a list holds a paragraph when lines are apart: that is still the line.
                    from.insert(n, format!("{ITEM}{own}@{b}"));
                }
            }
        }
    }
    /// The page again, what the tool added for itself taken out.
    fn written(&self, from: &BTreeMap<usize, String>, field: &BTreeMap<usize, String>, entry: &BTreeMap<usize, String>) -> String {
        let (t, mut out, mut at) = (self.tree, String::with_capacity(self.tree.html.len()), 0);
        for n in 1..t.all.len() {
            let open = t.all[n].open.clone();
            if open.start < at {
                continue;
            }
            let tag = &t.html[open.clone()];
            // What only serves whoever writes the site: the page is drawn as visitors get it.
            let tool = t.all[n].tag == "script" && ["/@vite/", "dev-toolbar", "/@id/astro", "lang.css", "/src/"].iter().any(|k| tag.contains(k)) || t.all[n].tag == "script" && t.html[t.all[n].inner.clone()].contains("__astro_dev_toolbar__") || t.all[n].tag == "astro-dev-toolbar" || self.files.tool != "astro" && react::tools(t, n);
            out += &t.html[at..open.start];
            if tool {
                at = t.all[n].end;
                continue;
            }
            let mut cut = tag.to_string();
            for name in [" data-astro-source-file=\"", " data-astro-source-loc=\"", " data-vite-dev-id=\"", " data-kalka-at=\"", " data-kalka-by=\"", " data-tsd-source=\""] {
                if let Some(i) = cut.find(name)
                    && let Some(e) = cut[i + name.len()..].find('"') {
                        cut.replace_range(i..i + name.len() + e + 1, "")
                    }
            }
            let mut more = String::new();
            if let Some(f) = from.get(&n) {
                more += &format!(" {FROM}=\"{}\"", quoted(f))
            }
            if let Some(f) = field.get(&n) {
                more += &format!(" {FIELD}=\"{}\"", quoted(f))
            }
            if let Some(f) = entry.get(&n) {
                more += &format!(" {ENTRY}=\"{}\"", quoted(f))
            }
            let end = if cut.ends_with("/>") { cut.len() - 2 } else { cut.len() - cut.ends_with('>') as usize };
            cut.insert_str(end, &more);
            out += &cut;
            at = open.end
        }
        out + &t.html[at..]
    }
}
/// The names a function calls what it is given: `p`, `{ name, role: r }`, `[k, v]`.
fn names(one: &str) -> impl Iterator<Item = &str> {
    one.trim_matches(['{', '}', '[', ']']).split(',').filter_map(|p| p.split('=').next()?.rsplit(':').next()).map(str::trim).filter(|p| !p.is_empty())
}
/// A list without what is done with it, and whether only its first ones are then taken: nothing when its order is no
/// longer known. `ok && list.slice(0, 3)` is `list`.
fn value_of(x: &str) -> (&str, Option<bool>) {
    let (mut x, mut cut) = (x.trim(), Some(false));
    x = x.split_once("??").or_else(|| x.split_once("||")).map_or(x, |p| p.0).trim();
    for mark in ["&& ", "? "] {
        x = x.rsplit(mark).next().unwrap_or(x).trim()
    }
    loop {
        let y = x.strip_suffix('!').or_else(|| x.rsplit_once(" as ").map(|p| p.0)).or_else(|| x.strip_prefix("[...").and_then(|y| y.strip_suffix(']'))).or_else(|| x.strip_prefix('(').and_then(|y| y.strip_suffix(')'))).map(str::trim);
        let y = y.or_else(|| {
            let (from, what) = [(".slice(", true), (".filter(", false), (".sort(", false), (".toSorted(", false), (".reverse(", false), (".toReversed(", false)].into_iter().filter_map(|(k, w)| Some((x.rfind(k)?, (k, w)))).max()?;
            if !x.ends_with(')') {
                return None;
            }
            let first = what.1 && x[from + what.0.len()..].trim_start().starts_with("0,");
            cut = if first { cut.map(|_| true) } else { None };
            Some(x[..from].trim_end_matches('?'))
        });
        match y {
            Some(y) if y.len() < x.len() => x = y,
            _ => return (x, cut),
        }
    }
}
/// What each `{…}` of these words became, read between the words around them.
fn worked(said: &str, shown: &str) -> Option<Vec<(String, String)>> {
    let said = one_line(&super::down::plain(said));
    let (mut out, mut rest, mut at): (Vec<(String, String)>, _, _) = (vec![], said.as_str(), 0);
    let mut open: Option<String> = None;
    loop {
        let (words, code, after) = match rest.find('{') {
            Some(i) => {
                let end = super::css::closing(rest, i)?;
                (&rest[..i], Some(&rest[i..end]), &rest[end..])
            }
            None => (rest, None, ""),
        };
        let to = if words.trim().is_empty() && code.is_none() { shown.len() } else { at + shown.get(at..)?.find(words)? };
        match open.take() {
            Some(c) => out.push((c, shown[at..to].trim().to_string())),
            None if at == 0 && !shown[..to].trim().is_empty() => return None,
            None => {}
        }
        at = (to + words.len()).min(shown.len());
        match code {
            Some(c) => open = Some(c.into()),
            None => return Some(out),
        }
        rest = after;
        if rest.is_empty() {
            if let Some(c) = open.take() {
                out.push((c, shown.get(at..)?.trim().to_string()))
            }
            return Some(out);
        }
    }
}
fn quoted(t: &str) -> String {
    t.replace('&', "&amp;").replace('"', "&quot;")
}
/// `%2Fa%20b` is `/a b`.
fn unescaped(t: &str) -> String {
    let (b, mut out, mut i) = (t.as_bytes(), vec![], 0);
    while i < b.len() {
        match (b[i] == b'%').then(|| t.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())).flatten() {
            Some(c) => {
                out.push(c);
                i += 3
            }
            None => {
                out.push(b[i]);
                i += 1
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The places are those Astro 5 and 7 say for this page.
    #[test]
    fn elements_that_touch_each_other_are_told_apart() {
        let mut files = Files {
            all: [
                ("src/pages/index.astro", "<div><div></div></div>\n<ul><li><a href=\"/\"><b>x</b></a></li></ul>\n<p><!-- a --><i>t</i></p>\n<div><Title as=\"h1\" class=\"big\" /><p>y</p></div>\n<p set:html={'<h2>no</h2>'}></p>"),
                ("src/ui/Title.astro", "---\nconst { as: Tag = 'h2', class: more } = Astro.props;\n---\n<Tag class={more} data-t=\"1\" set:html={'z'} />"),
            ].iter().map(|(n, t)| (n.to_string(), File::read(n, t.to_string()).unwrap())).collect(),
            tool: "astro".into(),
            ..Files::default()
        };
        let page = files.all.get_mut("src/pages/index.astro").unwrap();
        *page = File::read("src/pages/index.astro", format!("---\nimport Title from '../ui/Title.astro';\n---\n{}", page.text)).unwrap();
        let at = |loc: &str| format!("data-astro-source-file=\"/s/src/pages/index.astro\" data-astro-source-loc=\"{loc}\"");
        let html = format!("<html><body><div {}><div {}></div></div><ul {}><li {}><a href=\"/\" {}><b {}>x</b></a></li></ul><p {}><i {}>t</i></p><div {}><h1 class=\"big\" data-t=\"1\">z</h1><p {}>y</p></div><p {}><h2 data-t=\"1\">no</h2></p></body></html>", at("4:7"), at("4:7"), at("5:6"), at("5:10"), at("5:22"), at("5:24"), at("6:8"), at("6:17"), at("7:7"), at("7:38"), at("8:2"));
        let s = seen(&files, "/s", &files.drawing("src/pages/index.astro", "/"), None, &html);
        let t = Tree::read(&s.html);
        let from: Vec<String> = (1..t.all.len()).filter(|n| !matches!(t.all[*n].tag.as_str(), "html" | "body")).map(|n| format!("{} {}", t.all[n].tag, t.attr(n, FROM).unwrap_or("-".into()).replace(&format!("{ITEM}src/"), ""))).collect();
        assert_eq!(from, ["div pages/index.astro@0", "div pages/index.astro@0.0", "ul pages/index.astro@1", "li pages/index.astro@1.0", "a pages/index.astro@1.0.0", "b pages/index.astro@1.0.0.0", "p pages/index.astro@2", "i pages/index.astro@2.0", "div pages/index.astro@3", "h1 pages/index.astro@3.0", "p pages/index.astro@3.1", "p pages/index.astro@4", "h2 -"]);
    }

    /// On a page a running Astro gave, kept in a file: `KALKA_SEEN=<folder of the project>:<address>:<file of the page>`.
    #[test]
    fn a_real_page_is_followed() {
        let Ok(all) = std::env::var("KALKA_SEEN") else { return };
        for one in all.split(',') {
            let p: Vec<&str> = one.split(':').collect();
            let files = Files::read(std::path::Path::new(p[0])).unwrap();
            let (page, _, given) = files.route_at(p[1]).unwrap();
            let own = given.last().and_then(|g| files.all.iter().find(|f| f.1.sort == Sort::Entry && f.0.rsplit_once('.').is_some_and(|x| x.0.ends_with(g.as_str()))).map(|f| f.0.clone()));
            println!("== {page} {own:?}");
            let start = kalka_here::Instant::now();
            let s = seen(&files, p[0], &files.drawing(&page, p[1].split('?').next().unwrap()), own, &std::fs::read_to_string(p[2]).unwrap());
            println!("{:?}", start.elapsed());
            let t = Tree::read(&s.html);
            for n in 1..t.all.len() {
                let (a, b) = (t.attr(n, FROM), t.attr(n, FIELD));
                if t.all[n].tag != "path" && !t.over(n, 0).any(|m| t.all[m].tag == "head") {
                    println!("{} {} | {} | {}", t.all[n].tag, a.unwrap_or("-".into()).replace(ITEM, ""), b.unwrap_or_default().replace(ITEM, ""), t.says(n).chars().take(40).collect::<String>())
                }
            }
            println!("links {:#?}\npictures {:#?}\nroots {:#?}", s.links, s.pictures, s.roots);
        }
    }
}
