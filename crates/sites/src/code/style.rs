// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How an element of a file gets another look, the way its site does: in the rule that is only about it when there is
//! one, in a class of its own otherwise, in its classes when the site is made with Tailwind.
use super::css::{self, Match, Rule, Said, WIDTHS};
use super::files::{File, Files, OUT, Sort};
use super::markup::{Kind, Node, Val};
use super::seen::head;
use super::wind;
use crate::model::{Cannot, Reach, Size, State, Style};
use std::collections::BTreeMap;
use std::ops::Range;

/// What becomes of each file: places in it, and what goes there.
pub type Edits = BTreeMap<String, Vec<(Range<usize>, String)>>;
/// One place, and what goes there.
pub type Splice = (Range<usize>, String);
/// How the names of our classes begin.
const OURS: &str = "k-";

pub struct Look<'a> {
    pub style: &'a Style,
    pub size: Size,
    pub state: State,
    pub reach: Reach,
    /// What writes it on the page, with its classes there, when that is known.
    pub shown: Vec<(String, usize, String)>,
}
/// An element of a file, for the selectors.
pub struct El<'a> {
    pub f: &'a File,
    pub n: usize,
    /// Asked for what it holds: what a component draws there is not known.
    pub over: bool,
}
impl El<'_> {
    fn node(&self) -> &Node {
        &self.f.code.all[self.n]
    }
}
/// The classes an element always has, those it may have, and whether the code can give it others.
pub fn classes(f: &File, n: &Node) -> (Vec<String>, Vec<String>, bool) {
    let (mut sure, mut maybe, mut more) = (vec![], vec![], n.attrs.iter().any(|a| a.name == "..."));
    for a in n.attrs.iter().filter(|a| matches!(a.name.as_str(), "class" | "className" | "class:list")) {
        match &a.value {
            Val::Words(at) => sure.extend(f.text[at.clone()].split_whitespace().map(String::from)),
            Val::Code(at) => {
                let t = &named(&modules(f), &f.text[at.clone()]);
                let mut rest = String::new();
                let mut before = String::new();
                for (part, quoted) in strings(t) {
                    if !quoted {
                        rest += part;
                        before = part.into();
                        continue;
                    }
                    let always = !before.contains(['{', '?', '&']) || before.trim_end().ends_with(',') && !rest.contains('{');
                    let to = if always { &mut sure } else { &mut maybe };
                    to.extend(part.split_whitespace().filter(|w| !w.contains("${")).map(String::from));
                    more |= part.contains("${")
                }
                // Names without quotes are words of the code: `offset: x` is a class too.
                for w in rest.split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '$' || c == '.')).filter(|w| w.starts_with(|c: char| c.is_alphabetic())) {
                    if rest.contains(&format!("{w}:")) {
                        maybe.push(w.into())
                    } else if !matches!(w, "cn" | "clsx" | "twMerge" | "true" | "false" | "undefined" | "null") {
                        more = true
                    }
                }
            }
            Val::Mixed(at) => {
                // `card {big ? 'big' : ''}`
                let t = &f.text[at.clone()];
                let (mut words, mut i) = (String::new(), 0);
                while let Some(o) = t[i..].find('{').map(|o| i + o) {
                    words += &t[i..o];
                    words.push('\0');
                    let end = css::closing(t, o).unwrap_or(t.len());
                    maybe.extend(strings(&t[o..end]).into_iter().filter(|s| s.1).flat_map(|s| s.0.split_whitespace().map(String::from).collect::<Vec<_>>()));
                    i = end
                }
                words += &t[i..];
                // What touches code is only a part of a word.
                sure.extend(words.split_whitespace().filter(|w| !w.contains('\0')).map(String::from));
                more = true
            }
            Val::None => {}
        }
    }
    maybe.extend(n.attrs.iter().filter_map(|a| a.name.strip_prefix("class:")).filter(|c| *c != "list").map(String::from));
    (sure, maybe, more)
}
/// Between the name of a sheet and that of one of its classes, once they are one name: no site has it in its own.
const OF: char = '\u{b7}';
/// The sheets whose classes the code asks for by their name, `styles.card`: what it calls each, and its file.
fn modules(f: &File) -> Vec<(String, Range<usize>)> {
    let is = |n: &str| [".module.css", ".module.scss", ".module.less"].iter().any(|e| n.ends_with(e));
    f.code.imports.iter().filter(|i| i.of == "default" && is(&f.text[i.from.clone()])).map(|i| (i.name.clone(), i.from.clone())).collect()
}
/// The same code where these are words between quotes, as other classes are.
fn named(all: &[(String, Range<usize>)], t: &str) -> String {
    let mut out = t.to_string();
    for m in all.iter().map(|m| m.0.as_str()).chain(["$style"]) {
        let mut from = 0;
        while let Some(i) = out[from..].find(m).map(|i| from + i) {
            let rest = &out[i + m.len()..];
            let bare = !out[..i].ends_with(|c: char| c.is_alphanumeric() || matches!(c, '_' | '$' | '.')) || out[..i].ends_with("${");
            let (name, len) = if let Some(r) = rest.strip_prefix('.') {
                let n: String = r.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
                (n.clone(), n.len() + 1)
            } else if let Some(r) = rest.strip_prefix("['").or_else(|| rest.strip_prefix("[\"")) {
                let n: String = r.chars().take_while(|c| c.is_alphanumeric() || matches!(c, '_' | '-')).collect();
                (n.clone(), n.len() + 4)
            } else {
                (String::new(), 0)
            };
            from = i + m.len();
            if !bare || name.is_empty() || out.len() < i + m.len() + len {
                continue;
            }
            let word = format!("{m}{OF}{name}");
            let end = i + m.len() + len;
            let held = out[..i].ends_with("${") && out[end..].starts_with('}');
            let (at, new) = if held { (i - 2..end + 1, word) } else { (i..end, format!("'{word}'")) };
            from = at.start + new.len();
            out.replace_range(at, &new)
        }
    }
    out
}
/// The rules of such a sheet, with the names the code calls them by.
fn called(rules: Vec<Rule>, by: &str) -> Vec<Rule> {
    let one = |sel: &String| {
        let mut out = String::new();
        let mut rest = sel.chars().peekable();
        while let Some(c) = rest.next() {
            out.push(c);
            if c == '.' && rest.peek().is_some_and(|c| c.is_alphabetic() || matches!(c, '_' | '-')) && !out.ends_with(":global(.") && !out.ends_with(":global .") {
                out += by;
                out.push(OF)
            }
        }
        out
    };
    rules.into_iter().map(|r| Rule { of: r.of.iter().map(one).collect(), ..r }).collect()
}
/// Code cut in what is between quotes and what is not.
fn strings(t: &str) -> Vec<(&str, bool)> {
    let (b, mut out, mut at, mut i) = (t.as_bytes(), vec![], 0, 0);
    while i < b.len() {
        if matches!(b[i], b'"' | b'\'' | b'`') {
            let q = b[i];
            let mut e = i + 1;
            while e < b.len() && b[e] != q {
                e += 1 + (b[e] == b'\\') as usize
            }
            let e = e.min(b.len());
            out.push((&t[at..i], false));
            out.push((t.get(i + 1..e).unwrap_or_default(), true));
            i = e + 1;
            at = i.min(b.len());
            continue;
        }
        i += 1
    }
    out.push((&t[at..], false));
    out
}
impl css::Seen for El<'_> {
    fn up(&self) -> Option<Box<dyn css::Seen + '_>> {
        let up = self.f.code.holder(self.n);
        (up != 0).then(|| Box::new(El { f: self.f, n: up, over: true }) as _)
    }
    fn before(&self) -> Vec<Box<dyn css::Seen + '_>> {
        let all = self.f.code.elements(self.f.code.holder(self.n));
        let i = all.iter().position(|e| *e == self.n).unwrap_or(0);
        all[..i].iter().rev().map(|n| Box::new(El { f: self.f, n: *n, over: false }) as _).collect()
    }
    fn tag(&self) -> &str {
        let n = self.node();
        // The tool's own ones draw a picture.
        if matches!(n.name.as_str(), "Image" | "Picture") { "img" } else if n.made() || n.name == "slot" { "" } else { &n.name }
    }
    fn has(&self, class: &str) -> Match {
        let n = self.node();
        let (sure, maybe, more) = classes(self.f, n);
        if sure.iter().any(|c| c == class) {
            Match::Yes
        } else if more || self.over && self.tag().is_empty() || maybe.iter().any(|c| c == class) {
            Match::Maybe
        } else {
            Match::No
        }
    }
    fn attr(&self, name: &str) -> Option<Option<String>> {
        let n = self.node();
        match n.attr(name) {
            Some(_) => Some(self.f.given(n, name)),
            None => (n.made() || n.attr("...").is_some()).then_some(None),
        }
    }
}

/// A sheet an element can take its look from.
pub struct Sheet {
    pub file: String,
    pub rules: Vec<Rule>,
    /// Only for the elements of its file.
    pub own: bool,
    /// What the code calls the one its classes are asked of.
    pub by: Option<String>,
    /// Where one more rule goes.
    pub end: usize,
}
/// Those of the site, then those of the file.
pub fn sheets(files: &Files, file: &str) -> Vec<Sheet> {
    let mut out: Vec<Sheet> = files.all.iter().filter(|f| f.1.sort == Sort::Style && !f.0.contains(".module.")).map(|(n, f)| Sheet { file: n.clone(), rules: css::rules(f.sheet(), 0..f.text.len()), own: false, by: None, end: f.text.len() }).collect();
    if let Some(f) = files.all.get(file) {
        for n in f.code.all.iter().filter(|n| n.name == "style" && !n.inner.is_empty()) {
            let by = (f.sort == Sort::Vue && n.attr("module").is_some()).then(|| "$style".to_string());
            let rules = css::rules(f.sheet(), n.inner.clone());
            let rules = match &by {
                Some(by) => called(rules, by),
                None => rules,
            };
            out.push(Sheet { file: file.into(), rules, own: by.is_some() || own(f, n), by, end: n.inner.end })
        }
        for (by, from) in modules(f) {
            let Some(name) = files.meant(file, &f.text[from]) else { continue };
            let Some(s) = files.all.get(&name) else { continue };
            out.push(Sheet { file: name, rules: called(css::rules(s.sheet(), 0..s.text.len()), &by), own: true, by: Some(by), end: s.text.len() })
        }
    }
    out
}
/// Whether the rules of this sheet are only for the elements of its file.
fn own(f: &File, n: &Node) -> bool {
    if f.sort == Sort::Vue { n.attr("scoped").is_some() } else { n.attr("is:global").is_none() }
}
/// What a declaration weighs against the others.
type Weight = (bool, bool, (usize, usize, usize), usize);
struct Said1<'a> {
    sheet: usize,
    rule: &'a Rule,
    said: &'a Said,
    weight: Weight,
    sure: bool,
}
struct Target<'a> {
    files: &'a Files,
    file: &'a str,
    f: &'a File,
    n: usize,
    sheets: &'a [Sheet],
}
impl<'a> Target<'a> {
    fn el(&self) -> El<'a> {
        El { f: self.f, n: self.n, over: false }
    }
    /// All that says something of this property for the element, in this state.
    fn all(&self, name: &str, state: State) -> Vec<Said1<'a>> {
        let mut out = vec![];
        let mut order = 0;
        for (i, s) in self.sheets.iter().enumerate() {
            for r in &s.rules {
                order += 1;
                let Some((m, w)) = self.about(s, r, state) else { continue };
                for d in r.said.iter().filter(|d| css::over(&d.name, name)) {
                    out.push(Said1 { sheet: i, rule: r, said: d, weight: (d.strong, !r.layer, w, order), sure: m == Match::Yes })
                }
            }
        }
        out
    }
    fn about(&self, s: &Sheet, r: &Rule, state: State) -> Option<(Match, (usize, usize, usize))> {
        let e = self.el();
        let all = r.of.iter().map(|x| {
            let w = css::weight(x);
            // The sign of the file on each element of the selector.
            (css::matches(x, &e, state), if s.own && s.by.is_none() && !x.contains(":global(") { (w.0, w.1 + if self.f.sort == Sort::Astro { css::named(x) } else { 1 }, w.2) } else { w })
        });
        all.filter(|m| m.0 != Match::No).max()
    }
    /// The one that wins at this width.
    fn wins<'b>(&self, all: &'b [Said1<'a>], wide: f64) -> Option<&'b Said1<'a>> {
        all.iter().filter(|c| c.sure && css::holds(&c.rule.only, wide) == Some(true)).max_by_key(|c| c.weight)
    }
    /// Whether a rule is about this element and no other.
    fn alone(&self, s: &Sheet, r: &Rule, state: State) -> bool {
        let about = |n: usize| r.of.iter().any(|x| css::matches(x, &El { f: self.f, n, over: false }, state) != Match::No);
        s.own && (s.file == self.file || self.files.all.iter().filter(|(n, f)| modules(f).into_iter().any(|m| self.files.meant(n, &f.text[m.1]).as_ref() == Some(&s.file))).count() == 1) && !r.of.is_empty() && r.kind.is_empty() && self.about(s, r, state).is_some_and(|m| m.0 == Match::Yes) && (1..self.f.code.all.len()).filter(|n| *n != self.n && self.f.code.all[*n].kind == Kind::Element && !matches!(self.f.code.all[*n].name.as_str(), "style" | "script")).all(|n| !about(n))
    }
}
/// The widths a change is for.
fn wanted(size: Size, same: impl Fn(usize) -> bool) -> [bool; 3] {
    match size {
        Size::Phone => [true, false, false],
        Size::Tablet => [false, true, false],
        Size::All => [same(0), same(1), true],
    }
}
fn only(d: [bool; 3]) -> Vec<String> {
    let m = match d {
        [true, true, true] => return vec![],
        [true, true, false] => "(max-width: 1024px)",
        [true, false, false] => css::only(Size::Phone).unwrap_or_default(),
        [false, true, false] => css::only(Size::Tablet).unwrap_or_default(),
        [false, true, true] => "(min-width: 768px)",
        _ => "(min-width: 1025px)",
    };
    vec![m.into()]
}
/// `color: red;` in a rule, as the others there.
fn append(t: &str, r: &Rule, name: &str, value: &str) -> Splice {
    match r.said.last() {
        Some(l) => {
            let line = t[..l.at.start].rfind('\n').map_or(0, |i| i + 1);
            let lead = &t[line..l.at.start];
            let sign = if t[l.at.clone()].ends_with(';') { "" } else { ";" };
            let gap = if lead.trim().is_empty() && line > 0 { format!("\n{lead}") } else { " ".into() };
            (l.at.end..l.at.end, format!("{sign}{gap}{name}: {value};"))
        }
        None => (r.inner.start..r.inner.start, format!(" {name}: {value}; ")),
    }
}
fn put(t: &str, r: &Rule, name: &str, value: &str) -> Vec<Splice> {
    let last = r.said.iter().rposition(|d| css::over(&d.name, name));
    match last.map(|i| &r.said[i]) {
        Some(d) if d.name == name => {
            let sign = if t[d.at.clone()].ends_with(';') { ";" } else { "" };
            vec![(d.at.clone(), format!("{name}: {value}{}{sign}", if d.strong { " !important" } else { "" }))]
        }
        _ => vec![append(t, r, name, value)],
    }
}
/// A declaration taken away, with its line when it was alone on it.
fn without(t: &str, d: &Said) -> Splice {
    let line = t[..d.at.start].rfind('\n').map_or(0, |i| i + 1);
    let end = d.at.end + t[d.at.end..].find('\n').map_or(0, |i| i + 1);
    if t[line..d.at.start].trim().is_empty() && t[d.at.end..end].trim().is_empty() { (line..end, String::new()) } else { (d.at.clone(), String::new()) }
}
pub fn sign(state: State) -> &'static str {
    match state {
        State::Always => "",
        State::Hover => ":hover",
        State::Focus => ":focus-visible",
        State::Pressed => ":active",
    }
}
/// A name no file has, that says what it is for.
pub fn fresh(files: &Files, hint: &str) -> String {
    let hint: String = hint.chars().filter(|c| c.is_ascii_alphanumeric()).collect::<String>().to_lowercase();
    (1..).map(|i| format!("{OURS}{hint}-{i}")).find(|n| !files.all.values().any(|f| f.text.contains(n.as_str()))).unwrap_or_default()
}
/// The last sheet of a file that is only for it.
fn last(f: &File) -> Option<&Node> {
    f.code.all.iter().rev().find(|x| x.name == "style" && own(f, x) && x.attr("module").is_none() && !x.inner.is_empty() && x.end > x.inner.end)
}
/// How far in its rules are, and how much further what they say is.
pub fn lead(f: &File) -> (&str, &'static str) {
    let lead = last(f).map_or("\t", |s| {
        let first = f.text[s.inner.clone()].lines().find(|l| !l.trim().is_empty()).unwrap_or("\t");
        &first[..first.len() - first.trim_start().len()]
    });
    (lead, if lead.is_empty() || lead.contains('\t') { "\t" } else { "  " })
}
/// More rules at the end of it, or of the file when it has none.
pub fn sheet(f: &File, rules: &str) -> Splice {
    match last(f) {
        Some(s) => {
            let end = s.inner.start + f.text[s.inner.clone()].trim_end().len();
            let tail = &f.text[end..s.inner.end];
            (end..s.inner.end, format!("\n{rules}{}", tail.rsplit_once('\n').map_or("", |x| x.1)))
        }
        None => {
            let end = f.text.trim_end().len();
            (end..f.text.len(), format!("\n\n<style{}>\n{}</style>\n", if f.sort == Sort::Vue { " scoped" } else { "" }, rules.trim_start_matches('\n')))
        }
    }
}
/// A class to add: what it is called, or the code that gives it, and how it is given to the element.
#[derive(Clone, Copy)]
pub struct Class<'a> {
    pub name: &'a str,
    /// `styles['a']`, and not the class itself.
    pub code: bool,
    pub word: &'a str,
}
/// One more class on an element, however it says those it has.
pub fn classed(f: &File, n: &Node, class: Class) -> Splice {
    let (name, word) = (class.name, class.word);
    let one = if class.code { name.to_string() } else { format!("'{name}'") };
    let whole = if class.code { format!("{word}={{{name}}}") } else { format!("{word}=\"{name}\"") };
    let list = |x: &str| if f.sort == Sort::Astro && word == "class" { format!("class:list={{[{x}, {one}]}}") } else { format!("{word}={{[{x}, {one}].filter(Boolean).join(' ')}}") };
    let first = n.open.start + 1 + n.name.len();
    let all = || n.attrs.iter().filter(|a| matches!(a.name.as_str(), "class" | "className" | "class:list"));
    // Vue has both `class` and `:class`: what is always there goes in the first.
    let Some(a) = all().find(|a| matches!(a.value, Val::Words(_))).or_else(|| all().find(|_| f.sort != Sort::Vue)) else { return (first..first, format!(" {whole}")) };
    match &a.value {
        Val::Words(at) if class.code => {
            let had = f.text[at.clone()].trim();
            (a.all.clone(), if had.is_empty() { whole } else { format!("{word}={{`{had} ${{{name}}}`}}") })
        }
        // Without quotes, a second one would be another attribute.
        Val::Words(at) if !f.text[..at.start].ends_with(['"', '\'']) => (a.all.clone(), format!("{word}=\"{} {name}\"", &f.text[at.clone()])),
        Val::Words(at) => (at.end..at.end, if at.is_empty() { name.into() } else { format!(" {name}") }),
        Val::Mixed(at) => (at.end..at.end, if class.code { format!(" {{{name}}}") } else { format!(" {name}") }),
        Val::Code(at) => {
            let t = f.text[at.clone()].trim();
            let takes = f.sort == Sort::Svelte || a.name == "class:list";
            if takes && t.starts_with('[') && t.ends_with(']') {
                let end = at.start + f.text[at.clone()].rfind(']').unwrap_or(0);
                let comma = if f.text[at.start..end].trim_end().ends_with([',', '[']) { "" } else { ", " };
                return (end..end, format!("{comma}{one}"));
            }
            // `cn("a", b)`: one more word there.
            if t.ends_with(')') && ["cn(", "clsx(", "twMerge(", "classNames("].iter().any(|c| t.starts_with(c)) {
                let end = at.start + f.text[at.clone()].rfind(')').unwrap_or(0);
                return (end..end, format!(", {one}"));
            }
            if f.sort == Sort::Svelte {
                return (a.all.clone(), if t.starts_with('{') { format!("class={{[{t}, {one}]}}") } else { format!("class=\"{{{t}}} {name}\"") });
            }
            (a.all.clone(), list(t))
        }
        Val::None => (a.all.clone(), whole),
    }
}
/// Whether `{...x}` is what the component was given, and not something it made.
pub(super) fn passes(f: &File, a: &super::markup::Attr) -> bool {
    let of = match &a.value {
        Val::Words(at) | Val::Code(at) | Val::Mixed(at) => at.clone(),
        Val::None => a.all.clone(),
    };
    let x = f.text[of].trim().trim_start_matches(['{', '.']).trim_end_matches('}').trim();
    // React names them as it wants: `function Card({ title, ...rest })`, `Card(props)`.
    x.ends_with("props") || matches!(x, "$attrs" | "$$restProps" | "$$props") || x.ends_with("Props") || f.text.split(&format!("...{x}")).skip(1).any(|r| r.trim_start().starts_with('}') && (r.contains("Astro.props") || r.contains("$props()") || f.jsx()))
}
/// How a component lets who uses it add a class: what has to be written in it, when it does not yet. Nothing when it
/// cannot.
fn opens(f: &File, root: usize) -> Option<Option<Splice>> {
    let n = &f.code.all[root];
    let class = n.attrs.iter().find(|a| matches!(a.name.as_str(), "class" | "className" | "class:list"));
    let rest = n.attrs.iter().find(|a| a.name == "..." && passes(f, a));
    let says = |a: &super::markup::Attr| match &a.value {
        Val::Code(at) => {
            let t = &f.text[at.clone()];
            // `const { class: extra } = Astro.props` and `{ className }`.
            let named = f.text.split("class:").skip(1).chain(f.text.split("className:").skip(1)).filter_map(|x| x.trim_start().split(|c: char| !(c.is_alphanumeric() || c == '_')).next()).filter(|x| !x.is_empty() && !matches!(*x, "string" | "list")).any(|x| t.contains(x));
            t.contains("props.class") || t.contains("$$props.class") || t.contains("className") || named
        }
        _ => false,
    };
    // Vue gives them to the only element there is.
    if f.sort == Sort::Vue && !f.text.contains("inheritAttrs") && f.code.holder(root) == 0 && f.code.elements(0).iter().filter(|e| !matches!(f.code.all[**e].name.as_str(), "style" | "script")).count() == 1 {
        return Some(None);
    }
    if class.is_some_and(says) || class.is_none() && rest.is_some() {
        return Some(None);
    }
    if f.sort != Sort::Astro || rest.is_some_and(|r| class.is_some_and(|c| r.all.start < c.all.start)) {
        return None;
    }
    Some(Some(match class {
        None => {
            let at = n.open.start + 1 + n.name.len();
            (at..at, " class={Astro.props.class}".into())
        }
        Some(a) => match &a.value {
            Val::Words(at) => (a.all.clone(), format!("class:list={{[{}, Astro.props.class]}}", super::files::quoted(super::markup::Quote::Single, f.text[at.clone()].trim())?)),
            Val::Code(at) => {
                let t = f.text[at.clone()].trim();
                let inner = t.strip_prefix('[').and_then(|x| x.strip_suffix(']')).filter(|_| a.name == "class:list").map(|x| x.trim().trim_end_matches(','));
                (a.all.clone(), format!("class:list={{[{}, Astro.props.class]}}", inner.unwrap_or(t)))
            }
            Val::Mixed(_) => return None,
            Val::None => (a.all.clone(), "class={Astro.props.class}".into()),
        },
    }))
}
/// `interface Props { class?: string }`, for those who check their types.
fn typed(f: &File) -> Option<Splice> {
    let t = &f.text[f.code.front.clone()];
    let i = t.find("interface Props").or_else(|| t.find("type Props"))?;
    let open = i + t[i..].find('{')?;
    if t[i..open].contains(';') || t[open..].split('}').next()?.contains("class?") {
        return None;
    }
    let at = f.code.front.start + open + 1;
    Some((at..at, "\n\tclass?: string;".into()))
}
/// How many times a component is asked for in the whole site; many for a list.
pub fn uses(files: &Files, of: &str) -> usize {
    let mut count = 0;
    for (name, f) in &files.all {
        for n in f.code.all.iter().filter(|n| n.made()) {
            if files.draws(name, &n.name).is_some_and(|d| d.0 == of) {
                count += if n.many { 2 } else { 1 }
            }
        }
    }
    count
}

/// The file and the element whose look this one's is: that of what a component draws first.
pub fn drawn(files: &Files, file: &str, n: usize) -> Option<(String, usize)> {
    let (mut file, mut n) = (file.to_string(), n);
    for _ in 0..20 {
        let f = files.all.get(&file)?;
        let node = f.code.all.get(n)?;
        if !node.made() || files.chosen(f, node) {
            break;
        }
        let react = files.all[&file].sort != Sort::Astro;
        let (to, of) = match files.unit(&file, &node.name) {
            Some(u) => u,
            // One of a library is its own element: it is told its look there.
            None if react => break,
            None => return None,
        };
        if to.starts_with(OUT) {
            break;
        }
        let root = head(files, &to, &of).or_else(|| files.all.get(&to)?.code.elements(0).into_iter().find(|e| !matches!(files.all[&to].code.all[*e].name.as_str(), "style" | "script")));
        let root = match root {
            Some(r) => r,
            // It asks a library for its element, with no word of it: `return useRender({ … })`.
            None if react => break,
            None => return None,
        };
        (file, n) = (to, root)
    }
    Some((file, n))
}

pub fn styled(files: &Files, file: &str, n: usize, look: &Look) -> Result<Edits, Cannot> {
    if look.style.iter().any(|(k, v)| !css::sound(k, v)) {
        return Err(Cannot::Value);
    }
    let (home, root) = drawn(files, file, n).ok_or(Cannot::Unknown)?;
    // React may draw another of its elements than the usual one, or several of them in a list.
    let mut all: Vec<(String, usize)> = look.shown.iter().filter(|s| files.all.get(&s.0).is_some_and(|f| f.sort != Sort::Astro)).map(|s| (s.0.clone(), s.1)).collect();
    all.sort();
    all.dedup();
    if all.is_empty() {
        all.push((home, root))
    }
    let mut out: Edits = BTreeMap::new();
    for (home, root) in all {
        for (g, s) in styled_at(files, (file, n), (home, root), look)? {
            let to = out.entry(g).or_default();
            for s in s {
                if !to.contains(&s) {
                    to.push(s)
                }
            }
        }
    }
    Ok(out)
}
fn styled_at(files: &Files, (file, n): (&str, usize), (home, root): (String, usize), look: &Look) -> Result<Edits, Cannot> {
    let f = files.all.get(&home).ok_or(Cannot::Unknown)?;
    let shown = sheets(files, &home);
    let t = Target { files, file: &home, f, n: root, sheets: &shown };
    let used = (home.as_str(), root) != (file, n);
    if look.reach == Reach::Everywhere {
        return if used { t.here(look, None) } else { t.everywhere(look) };
    }
    // The component is this element and nothing else: it is changed there.
    if !used || uses(files, &home) == 1 {
        return t.here(look, None);
    }
    let user = files.all.get(file).ok_or(Cannot::Unknown)?;
    // Through several files, each would have to pass the class on.
    let direct = files.draws(file, &user.code.all[n].name).is_some_and(|d| d.0 == home);
    match opens(f, root).filter(|_| direct) {
        Some(more) => {
            let mut out = t.here(look, Some((file, user, n)))?;
            if let (Some(s), true) = (more, out.contains_key(file)) {
                let all = out.entry(home.clone()).or_default();
                all.push(s);
                all.extend(typed(f))
            }
            Ok(out)
        }
        None => t.here(look, None),
    }
}
/// Whether a library moves it: `<motion.div animate={…}>`.
fn moves(n: &Node) -> bool {
    n.attrs.iter().any(|a| matches!(a.name.as_str(), "animate" | "whileInView" | "variants")) || ["motion.", "m."].iter().any(|p| n.name.starts_with(p)) && n.attrs.iter().any(|a| a.name == "..." || a.name == "initial")
}
/// How the code of an element calls a property: `fontSize`, and `'font-size'` in Solid.
fn key_in(f: &File, name: &str) -> String {
    if name.starts_with("--") || f.solid() && name.contains('-') {
        return format!("'{name}'");
    }
    name.split('-').filter(|p| !p.is_empty()).enumerate().map(|(i, p)| if i == 0 && !name.starts_with('-') { p.to_string() } else { p[..1].to_uppercase() + &p[1..] }).collect()
}
fn said_in(f: &File, value: &str) -> String {
    // In Vue the code is itself between quotes.
    if f.sort == Sort::Vue { format!("'{}'", value.replace(['"', '\''], "&quot;")) } else { format!("\"{}\"", value.replace('"', "'")) }
}
/// `color: "teal", fontSize: "20px"`
pub fn object_of(f: &File, style: &Style) -> Result<String, Cannot> {
    if style.iter().any(|s| s.1.contains('\\')) {
        return Err(Cannot::Value);
    }
    Ok(style.iter().map(|(k, v)| format!("{}: {}", key_in(f, k), said_in(f, v))).collect::<Vec<_>>().join(", "))
}
/// The same on an element that has no sheet to say it.
fn inline(f: &File, n: &Node, style: &Style) -> Result<Splice, Cannot> {
    let new = object_of(f, style)?;
    Ok(match n.attr("style").map(|a| (&a.value, &a.all)) {
        None => {
            let at = n.open.start + 1 + n.name.len();
            (at..at, format!(" style={{{{ {new} }}}}"))
        }
        Some((Val::Words(at), _)) => (at.end..at.end, style.iter().map(|(k, v)| format!("; {k}: {}", v.replace('"', "'"))).collect()),
        Some((Val::Code(at), _)) => {
            let t = f.text[at.clone()].trim_end();
            let inner = t.trim_start().strip_prefix('{').and_then(|x| x.strip_suffix('}')).ok_or(Cannot::Kind)?;
            let end = at.start + t.len() - 1 - (inner.len() - inner.trim_end().len());
            (end..end, if inner.trim().is_empty() { new } else if inner.trim_end().ends_with(',') { format!(" {new}") } else { format!(", {new}") })
        }
        _ => return Err(Cannot::Kind),
    })
}
/// Where a rule for an element of a file of React goes: a sheet the file asks for, and what it calls it, or one of the
/// site.
fn home(files: &Files, file: &str, f: &File) -> Option<(String, Option<String>)> {
    let all = modules(f).into_iter().find_map(|(by, from)| files.meant(file, &f.text[from]).filter(|n| files.all.contains_key(n)).map(|n| (n, Some(by))));
    all.or_else(|| f.code.imports.iter().filter(|i| i.name.is_empty()).find_map(|i| files.meant(file, &f.text[i.from.clone()]).filter(|n| files.all.get(n).is_some_and(|s| s.sort == Sort::Style)).map(|n| (n, None)))).or_else(|| Some((files.sheet_with(file)?, None)))
}
/// What an element of React says of a property in `style={{ color: "teal" }}`.
struct Object {
    /// The whole entry, its name, its value.
    at: Range<usize>,
    name: String,
    value: Range<usize>,
}
fn object(f: &File, n: &Node, name: &str) -> Option<Object> {
    let at = n.attrs.iter().filter(|a| a.name == "style").find_map(|a| if let Val::Code(at) = &a.value { Some(at) } else { None })?;
    let t = &f.text[at.clone()];
    let lead = t.len() - t.trim_start().len();
    let inner = t.trim().strip_prefix('{')?.strip_suffix('}')?;
    let (from, mut deep, mut quote, mut start, mut colon) = (at.start + lead + 1, 0, None, 0, None);
    let mut out = None;
    let mut end = |r: Range<usize>, colon: Option<usize>| {
        let one = &inner[r.clone()];
        let Some(c) = colon else { return };
        let key = inner[r.start..c].trim().trim_matches(['"', '\'']);
        let key: String = key.chars().flat_map(|c| if c.is_ascii_uppercase() { vec!['-', c.to_ascii_lowercase()] } else { vec![c] }).collect();
        if css::over(&key, name) {
            let (a, b) = (r.start + one.len() - one.trim_start().len(), r.start + one.trim_end().len());
            let v = c + 1 + inner[c + 1..b].len() - inner[c + 1..b].trim_start().len();
            out = Some(Object { at: from + a..from + b, name: key, value: from + v..from + b })
        }
    };
    let mut skip = false;
    for (i, c) in inner.char_indices() {
        if std::mem::take(&mut skip) {
            continue;
        }
        match (quote, c) {
            (Some(_), '\\') => skip = true,
            (Some(q), _) if q == c => quote = None,
            (Some(_), _) => {}
            (None, '"' | '\'' | '`') => quote = Some(c),
            (None, '{' | '[' | '(') => deep += 1,
            (None, '}' | ']' | ')') => deep -= 1,
            (None, ':') if deep == 0 && colon.is_none() => colon = Some(i),
            (None, ',') if deep == 0 => {
                end(start..i, colon.take());
                start = i + 1
            }
            _ => {}
        }
    }
    end(start..inner.len(), colon);
    out
}
impl Object {
    /// What to write there, unless the code works it out.
    fn says(&self, f: &File, name: &str, value: &str) -> Result<Splice, Cannot> {
        let text = &f.text;
        let v = &text[self.value.clone()];
        let new = said_in(f, value);
        if value.contains('\\') {
            return Err(Cannot::Value);
        }
        if self.name != name {
            // `padding`, and now the one on top too.
            let key = key_in(f, name);
            return if value.is_empty() { Err(Cannot::Value) } else { Ok((self.at.end..self.at.end, format!(", {key}: {new}"))) };
        }
        if v.parse::<f64>().is_err() && super::files::literal(v).is_none() {
            return Err(Cannot::Kind);
        }
        if value.is_empty() {
            let rest = &text[self.at.end..];
            let comma = rest.trim_start().starts_with(',').then(|| rest.find(',')).flatten().map_or(0, |i| i + 1);
            let more = rest[comma..].len() - rest[comma..].trim_start_matches(' ').len();
            return Ok((self.at.start..self.at.end + comma + if comma > 0 { more } else { 0 }, String::new()));
        }
        Ok((self.value.clone(), new))
    }
}
/// The words of an attribute without what the code works out, each still at its place.
fn blank(f: &File, at: &Range<usize>) -> String {
    let mut deep = 0;
    f.text[at.clone()].chars().map(|c| {
        deep += (c == '{') as i32 - (c == '}') as i32;
        if f.sort == Sort::Svelte && (deep > 0 || c == '}') { "_".repeat(c.len_utf8()) } else { c.to_string() }
    }).collect()
}
/// A rule to write: what it is only for, whether it has to be the strongest, how strong its selector is, what it says.
struct Fresh {
    only: Vec<String>,
    strong: bool,
    weight: usize,
    says: Vec<(String, String)>,
}
impl Target<'_> {
    /// `by`: the element is what a component draws, and this is the one place that uses it to change.
    fn here(&self, look: &Look, by: Option<(&str, &File, usize)>) -> Result<Edits, Cannot> {
        let mut out: Edits = BTreeMap::new();
        let text = &self.f.text;
        let node = &self.f.code.all[self.n];
        let mut new: Vec<Fresh> = vec![];
        let mut wind: Vec<(&str, &str)> = vec![];
        // A class it was given here before.
        let mine = by.and_then(|(_, f, n)| classes(f, &f.code.all[n]).0.into_iter().find(|c| c.starts_with(OURS)));
        for (name, value) in look.style {
            // What the element says itself comes before any sheet.
            if let Some(Val::Words(at) | Val::Mixed(at)) = node.attr("style").map(|a| &a.value)
                && let Some(d) = css::said(&blank(self.f, at), 0..at.len()).iter().rev().find(|d| css::over(&d.name, name)) {
                    let d = css::Said { at: d.at.start + at.start..d.at.end + at.start, ..d.clone() };
                    // No sheet wins over it, and what the code works out is left to it.
                    if (look.state, look.size) != (State::Always, Size::All) || by.is_some() || text[d.at.clone()].contains('{') && self.f.sort == Sort::Svelte {
                        return Err(Cannot::Kind);
                    }
                    let to = out.entry(self.file.into()).or_default();
                    match (value.is_empty(), d.name == *name) {
                        (true, true) => to.push((d.at.clone(), String::new())),
                        (true, false) => {}
                        (_, true) => to.push((d.at.clone(), format!("{name}: {};", value.replace('"', "'")))),
                        _ => to.push((at.end..at.end, format!("{}{name}: {}", if text[at.clone()].trim_end().ends_with(';') { " " } else { "; " }, value.replace('"', "'")))),
                    }
                    continue;
                }
            // What its movement ends with is said by the movement.
            if matches!(name.as_str(), "opacity" | "transform" | "translate" | "rotate" | "scale" | "filter") && look.state == State::Always && moves(node) {
                return Err(Cannot::Kind);
            }
            if self.f.sort != Sort::Astro && let Some(o) = object(self.f, node, name) {
                // No class wins over it.
                if (look.state, look.size) != (State::Always, Size::All) || by.is_some() {
                    return Err(Cannot::Kind);
                }
                out.entry(self.file.into()).or_default().push(o.says(self.f, name, value)?);
                continue;
            }
            // `style:color={main}` of Svelte: no class wins over it either.
            if let Some(a) = node.attrs.iter().rev().find(|a| a.name.strip_prefix("style:").is_some_and(|k| css::over(k.split('|').next().unwrap_or(k), name))) {
                let Val::Words(_) = &a.value else { return Err(Cannot::Kind) };
                if (look.state, look.size) != (State::Always, Size::All) || by.is_some() || a.name[6..] != **name {
                    return Err(Cannot::Kind);
                }
                out.entry(self.file.into()).or_default().push((a.all.clone(), if value.is_empty() { String::new() } else { format!("{}=\"{}\"", a.name, value.replace('"', "'")) }));
                continue;
            }
            let all = self.all(name, look.state);
            let win: Vec<Option<&Said1>> = WIDTHS.iter().map(|w| self.wins(&all, *w)).collect();
            let same = |i: usize, j: usize| win[i].map(|c| c.said.at.start) == win[j].map(|c| c.said.at.start) && win[i].map(|c| c.sheet) == win[j].map(|c| c.sheet);
            let d = wanted(look.size, |i| same(i, 2));
            let at = d.iter().rposition(|x| *x).unwrap_or(2);
            // With Tailwind, unless a sheet of the site has the last word.
            if self.files.tailwind && win[at].is_none_or(|c| !c.weight.1) && (by.is_none() || mine.is_none()) {
                wind.push((name, value));
                continue;
            }
            if let (Some(c), None) = (win[at], by) {
                let (s, reach) = (&self.sheets[c.sheet], (0..3).filter(|i| same(*i, at)).all(|i| d[i]));
                if reach && self.alone(s, c.rule, look.state) {
                    let to = out.entry(s.file.clone()).or_default();
                    let text = &self.files.all.get(&s.file).ok_or(Cannot::Unknown)?.text;
                    if value.is_empty() {
                        if c.said.name == *name {
                            to.push(without(text, c.said))
                        }
                    } else {
                        to.extend(put(text, c.rule, name, value))
                    }
                    continue;
                }
            }
            if let (Some((g, f, _)), Some(k)) = (by, &mine) {
                // The rule of that class, in the file that uses the component.
                let sheets = sheets(self.files, g);
                let want = only(d);
                let is = |r: &&Rule| r.of.iter().all(|x| {
                    let bare = x.replace(&format!(".{k}"), "");
                    bare != *x && (bare == format!(":global(){}", sign(look.state)) || bare == format!(":global({})", sign(look.state)) || f.jsx() && bare == sign(look.state))
                }) && r.only == want;
                if let Some((s, r)) = sheets.iter().filter(|s| s.file == *g || f.jsx() && home(self.files, g, f).is_some_and(|h| h.0 == s.file)).flat_map(|s| s.rules.iter().map(move |r| (s, r))).find(|(_, r)| is(r)) {
                    let to = out.entry(s.file.clone()).or_default();
                    let text = &self.files.all.get(&s.file).ok_or(Cannot::Unknown)?.text;
                    match (value.is_empty(), r.said.iter().find(|x| x.name == *name)) {
                        (true, Some(x)) => to.push(without(text, x)),
                        (true, None) => {}
                        _ => to.extend(put(text, r, name, value)),
                    }
                    continue;
                }
            }
            if value.is_empty() {
                continue;
            }
            let limits = match win[at] {
                Some(c) if WIDTHS.iter().zip(d).all(|(w, d)| (css::holds(&c.rule.only, *w) == Some(true)) == d) => c.rule.only.clone(),
                _ => only(d),
            };
            // All that could still win over it where it is for.
            let mut most: Weight = (false, true, (0, 0, 0), 0);
            let still = if look.state == State::Always { vec![] } else { self.all(name, State::Always) };
            // One that passes on what it is given passes the sign of the file that uses it too.
            let around = by.filter(|_| self.f.sort == Sort::Vue || node.attrs.iter().any(|a| a.name == "..." && passes(self.f, a))).map(|(g, f, n)| (sheets(self.files, g), g, f, n));
            let user = around.as_ref().map(|(all, g, f, n)| Target { files: self.files, file: g, f, n: *n, sheets: all });
            let there = user.as_ref().map(|t| t.all(name, look.state).into_iter().chain(if look.state == State::Always { vec![] } else { t.all(name, State::Always) }).collect::<Vec<_>>()).unwrap_or_default();
            for c in all.iter().chain(&still).chain(&there) {
                if (0..3).any(|i| d[i] && css::holds(&c.rule.only, WIDTHS[i]) != Some(false)) && c.weight.1 {
                    most = most.max((c.weight.0, true, c.weight.2, 0))
                }
            }
            // A rule there already is that can hold it.
            if by.is_none() {
                let good = self.sheets.iter().flat_map(|s| s.rules.iter().map(move |r| (s, r))).rev().find(|(s, r)| r.only == limits && !r.layer && self.alone(s, r, look.state) && self.about(s, r, look.state).is_some_and(|m| m.1 > most.2) && !most.0);
                if let Some((s, r)) = good {
                    let text = &self.files.all.get(&s.file).ok_or(Cannot::Unknown)?.text;
                    out.entry(s.file.clone()).or_default().extend(put(text, r, name, value));
                    continue;
                }
            }
            let strong = most.0 || most.2.0 > 0;
            // The sign of the file counts for one, when there is one.
            let weight = (most.2.1 + by.is_some() as usize).max(1) + (most.2.1 > 0 && by.is_none() && most.2.2 > 0) as usize;
            match new.iter_mut().find(|n| n.only == limits && n.strong == strong) {
                Some(n) => {
                    n.weight = n.weight.max(weight);
                    n.says.push((name.clone(), value.clone()))
                }
                None => new.push(Fresh { only: limits, strong, weight, says: vec![(name.clone(), value.clone())] }),
            }
        }
        if !wind.is_empty() {
            let (g, f, n) = by.unwrap_or((self.file, self.f, self.n));
            let s = {
                let shown: Vec<&str> = look.shown.iter().filter(|s| s.0 == self.file && s.1 == self.n).map(|s| s.2.as_str()).collect();
                wind::changed(f, &f.code.all[n], self.word(f, by.is_some()), &wind, look.size, look.state, &shown)
            }.ok_or(Cannot::Kind)?;
            out.entry(g.into()).or_default().extend(s)
        }
        if !new.is_empty() {
            let (g, f, n) = by.unwrap_or((self.file, self.f, self.n));
            self.write(g, f, n, by.is_some(), look.state, mine, new, &mut out)?
        }
        out.retain(|_, v| !v.is_empty());
        Ok(out)
    }
    #[allow(clippy::too_many_arguments)]
    fn write(&self, file: &str, f: &File, n: usize, global: bool, state: State, mine: Option<String>, new: Vec<Fresh>, out: &mut Edits) -> Result<(), Cannot> {
        let node = &f.code.all[n];
        let home = if f.page() { Some((file.to_string(), None)) } else { home(self.files, file, f) };
        let Some((home, by)) = home else {
            // It says it itself, when that is always so.
            if state != State::Always || global || new.iter().any(|r| !r.only.is_empty()) {
                return Err(Cannot::Kind);
            }
            let style = new.into_iter().flat_map(|r| r.says).collect();
            out.entry(file.to_string()).or_default().push(inline(f, node, &style)?);
            return Ok(());
        };
        let mut to: Vec<Splice> = vec![];
        // One of its classes that no other element of the file has.
        let others: Vec<String> = f.code.all.iter().enumerate().filter(|(i, x)| *i != n && x.kind == Kind::Element).flat_map(|(_, x)| {
            let c = classes(f, x);
            c.0.into_iter().chain(c.1)
        }).collect();
        let good = |c: &String| !others.contains(c) && c.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) && !c.starts_with(|x: char| x.is_ascii_digit());
        // The classes of a sheet that has names of its own are those it can hold; those of another are the site's.
        let own = classes(f, node).0.into_iter().filter_map(|c| match &by {
            Some(by) => others.iter().all(|o| *o != c).then(|| c.strip_prefix(by.as_str())?.strip_prefix(OF).map(String::from)).flatten(),
            None => Some(c),
        }).find(|c| good(c) && (!global && (f.page() || by.is_some() && self.files.all.values().filter(|x| x.text.contains(home.rsplit('/').next().unwrap_or(&home))).count() == 1) || c.starts_with(OURS)));
        let mine = mine.map(|c| c.rsplit(OF).next().unwrap_or(&c).to_string());
        let class = match mine.or(own) {
            Some(c) => c,
            None => {
                let c = fresh(self.files, &node.name);
                let code = by.as_ref().map(|by| format!("{by}['{c}']"));
                to.push(classed(f, node, Class { name: code.as_deref().unwrap_or(&c), code: code.is_some(), word: self.word(f, global) }));
                c
            }
        };
        let (lead, step) = if f.page() { lead(f) } else { ("", "\t") };
        let mut all = String::new();
        for r in new {
            let sel = format!(".{class}").repeat(r.weight.min(6));
            let sel = if !f.page() { format!("{sel}{}", sign(state)) } else if global && f.sort == Sort::Vue {
                // Vue forgets what follows.
                format!(":global({sel}{})", sign(state))
            } else if global { format!(":global({sel}){}", sign(state)) } else { format!("{sel}{}", sign(state)) };
            let mark = if r.strong { " !important" } else { "" };
            let deep = lead.to_string() + &step.repeat(r.only.len());
            all.push('\n');
            for (i, o) in r.only.iter().enumerate() {
                let word = if o.starts_with("container ") || o.starts_with("variant ") { format!("@{o}") } else { format!("@media {o}") };
                all += &format!("{lead}{}{word} {{\n", step.repeat(i))
            }
            all += &format!("{deep}{sel} {{\n");
            for (k, v) in r.says {
                all += &format!("{deep}{step}{k}: {v}{mark};\n")
            }
            all += &format!("{deep}}}\n");
            for i in (0..r.only.len()).rev() {
                all += &format!("{lead}{}}}\n", step.repeat(i))
            }
        }
        if !to.is_empty() {
            out.entry(file.to_string()).or_default().extend(to)
        }
        out.entry(home.clone()).or_default().push(if f.page() {
            sheet(f, &all)
        } else {
            let t = &self.files.all.get(&home).ok_or(Cannot::Unknown)?.text;
            (t.trim_end().len()..t.len(), format!("\n{all}"))
        });
        Ok(())
    }
    /// How the one that gets a class calls it: a component of React only knows the word it reads.
    fn word(&self, f: &File, given: bool) -> &'static str {
        if given && self.f.jsx() { if self.f.text.contains("className") { "className" } else { "class" } } else { f.word() }
    }
    /// The rule others follow too.
    fn everywhere(&self, look: &Look) -> Result<Edits, Cannot> {
        let mut out: Edits = BTreeMap::new();
        for (name, value) in look.style {
            let all = self.all(name, look.state);
            let win: Vec<Option<&Said1>> = WIDTHS.iter().map(|w| self.wins(&all, *w)).collect();
            let same = |i: usize, j: usize| win[i].map(|c| (c.sheet, c.said.at.start)) == win[j].map(|c| (c.sheet, c.said.at.start));
            let d = wanted(look.size, |i| same(i, 2));
            let at = d.iter().rposition(|x| *x).unwrap_or(2);
            let (sheet, rule) = match win[at] {
                Some(c) => (c.sheet, c.rule),
                None => self.shared(look.state).ok_or(Cannot::Kind)?,
            };
            let s = &self.sheets[sheet];
            let text = &self.files.all.get(&s.file).ok_or(Cannot::Unknown)?.text;
            let to = out.entry(s.file.clone()).or_default();
            let fits = win[at].is_none() && d == [true; 3] || win[at].is_some() && (0..3).filter(|i| same(*i, at)).all(|i| d[i]);
            if value.is_empty() {
                // It is not ours to take from the others what the site gives them.
                return Err(Cannot::Value);
            }
            if fits {
                to.extend(put(text, rule, name, value))
            } else {
                let line = text[..rule.at.start].rfind('\n').map_or(0, |i| i + 1);
                let lead = &text[line..rule.at.start];
                let lead = if lead.trim().is_empty() { lead } else { "" };
                let sel = text[rule.at.start..rule.inner.start - 1].trim();
                // The end of what holds it: a media rule inside another would hold for both.
                let end = if rule.only.is_empty() { rule.at.end } else { s.end };
                to.push((end..end, format!("\n{lead}@media {} {{\n{lead}\t{sel} {{\n{lead}\t\t{name}: {value};\n{lead}\t}}\n{lead}}}\n", only(d).first().map_or("all", |o| o))))
            }
        }
        out.retain(|_, v| !v.is_empty());
        Ok(out)
    }
    /// The rule of a class it has with others.
    fn shared(&self, state: State) -> Option<(usize, &Rule)> {
        let all = self.sheets.iter().enumerate().flat_map(|(i, s)| s.rules.iter().map(move |r| (i, s, r)));
        let one = |(i, s, r): (usize, &Sheet, &_)| {
            let r: &Rule = r;
            (r.only.is_empty() && r.kind.is_empty() && r.of.iter().any(|x| x.contains('.')) && self.about(s, r, state).is_some_and(|m| m.0 == Match::Yes) && !self.alone(s, r, state)).then_some(i)
        };
        let mut best = None;
        for (i, s, r) in all {
            if one((i, s, r)).is_some() {
                best = Some((i, r))
            }
        }
        best
    }
}
/// What one changes for all from here, for each element of a file: a component, or a class.
pub fn shared(files: &Files, file: &str) -> Vec<String> {
    let Some(f) = files.all.get(file) else { return vec![] };
    let all = sheets(files, file);
    let one = |(n, node): (usize, &Node)| {
        if node.kind != Kind::Element {
            return String::new();
        }
        if node.made() {
            return if drawn(files, file, n).is_some_and(|d| d.0 != file) { node.name.clone() } else { String::new() };
        }
        let t = Target { files, file, f, n, sheets: &all };
        let plain = |x: &String| x.split('.').enumerate().map(|(i, p)| if i == 0 { p.to_string() } else { format!(".{}", p.split_once(OF).map_or(p, |x| x.1)) }).collect::<String>();
        t.shared(State::Always).map(|(_, r)| r.of.iter().map(plain).collect::<Vec<_>>().join(", ")).unwrap_or_default()
    };
    f.code.all.iter().enumerate().map(one).collect()
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::code::files::spliced;

    #[test]
    fn what_react_says_in_an_object_is_changed_there() {
        for (was, name, value, new) in [
            ("color: \"teal\", fontSize: 18", "font-size", "20px", Some("color: \"teal\", fontSize: \"20px\"")),
            ("color: \"teal\", fontSize: 18", "color", "", Some("fontSize: 18")),
            ("padding: 4, 'z-index': f(1, 2)", "padding-top", "8px", Some("padding: 4, paddingTop: \"8px\", 'z-index': f(1, 2)")),
            ("color: main", "color", "red", None),
            ("color: main", "margin", "0", Some("color: main")),
        ] {
            let f = File::read("a.tsx", format!("export default () => <p style={{{{ {was} }}}}>a</p>")).unwrap();
            let t = match object(&f, &f.code.all[1], name) {
                Some(o) => o.says(&f, name, value).ok().map(|s| spliced(&f.text, vec![s]).unwrap()),
                None => Some(f.text.clone()),
            };
            assert_eq!(t, new.map(|n| format!("export default () => <p style={{{{ {n} }}}}>a</p>")), "{was} {name}")
        }
    }
    fn site(all: &[(&str, &str)]) -> Files {
        Files { all: all.iter().map(|(n, t)| (n.to_string(), File::read(n, t.to_string()).unwrap())).collect(), tool: "astro".into(), ..Files::default() }
    }
    fn done(files: &Files, file: &str, at: &str, style: &[(&str, &str)], size: Size, state: State, reach: Reach) -> Result<Files, Cannot> {
        let style: Style = style.iter().map(|(k, v)| (k.to_string(), v.to_string())).collect();
        let n = files.all[file].code.find(at).unwrap();
        let e = styled(files, file, n, &Look { style: &style, size, state, reach, shown: vec![] })?;
        let mut out = files.clone();
        for (name, all) in e {
            let t = spliced(&files.all[&name].text, all).unwrap();
            out.all.insert(name.clone(), File::read(&name, t).unwrap());
        }
        Ok(out)
    }
    const PAGE: &str = "---\nimport Card from './Card.astro';\n---\n<h1 class=\"title\">A</h1>\n<p>B</p>\n<p class=\"x\">C</p>\n<Card />\n<Card class=\"y\" />\n\n<style>\n\t.title {\n\t\tcolor: red;\n\t\tpadding: 4px;\n\t}\n\n\tp {\n\t\tcolor: blue;\n\t}\n\n\t@media (min-width: 50em) {\n\t\t.title {\n\t\t\tcolor: green;\n\t\t}\n\t}\n</style>\n";
    const CARD: &str = "---\ninterface Props {\n\ttitle?: string;\n}\n---\n<div class=\"card\"><slot /></div>\n\n<style>\n\t.card { color: red }\n</style>\n";

    #[test]
    fn the_rule_that_is_only_about_it_changes() {
        let s = site(&[("src/pages/a.astro", PAGE), ("src/pages/Card.astro", CARD)]);
        let (p, all, now, here) = ("src/pages/a.astro", Size::All, State::Always, Reach::Here);
        let after = |at: &str, st: &[(&str, &str)], size, state| done(&s, p, at, st, size, state, here).unwrap().all[p].text.clone();
        // What wins on a computer, and nothing of the phone.
        assert_eq!(after("0", &[("color", "pink")], all, now), PAGE.replace("green", "pink"));
        assert_eq!(after("0", &[("color", "pink")], Size::Phone, now), PAGE.replace("red", "pink"));
        assert_eq!(after("0", &[("padding", "9px")], all, now), PAGE.replace("4px", "9px"));
        assert_eq!(after("0", &[("padding-top", "9px"), ("margin", "0")], all, now), PAGE.replace("4px;", "4px;\n\t\tpadding-top: 9px;\n\t\tmargin: 0;"));
        assert_eq!(after("0", &[("padding", "")], all, now), PAGE.replace("\t\tpadding: 4px;\n", ""));
        // The other paragraph stays blue.
        let t = after("2", &[("color", "pink")], all, now);
        assert_eq!(t, PAGE.replace("\t}\n</style>", "\t}\n\n\t.x.x {\n\t\tcolor: pink;\n\t}\n</style>"), "{t}");
        let t = after("1", &[("color", "pink")], Size::Phone, State::Hover);
        assert!(t.contains("<p class=\"k-p-1\">B</p>") && t.contains("\t@media (max-width: 767px) {\n\t\t.k-p-1.k-p-1:hover {\n\t\t\tcolor: pink;\n\t\t}\n\t}\n</style>"), "{t}");
        // A second change goes where the first did.
        let two = done(&done(&s, p, "2", &[("color", "pink")], all, now, here).unwrap(), p, "2", &[("color", "gold"), ("margin", "0")], all, now, here).unwrap().all[p].text.clone();
        assert!(two.contains(".x.x {\n\t\tcolor: gold;\n\t\tmargin: 0;\n\t}") && !two.contains("pink"), "{two}");
        for bad in ["red; } body {", "</style>"] {
            assert_eq!(done(&s, p, "0", &[("color", bad)], all, now, here).err(), Some(Cannot::Value))
        }
    }
    #[test]
    fn one_use_of_a_component_changes_and_the_others_do_not() {
        let s = site(&[("src/pages/a.astro", PAGE), ("src/pages/Card.astro", CARD)]);
        let p = "src/pages/a.astro";
        let one = done(&s, p, "3", &[("color", "pink")], Size::All, State::Always, Reach::Here).unwrap();
        let (page, card) = (&one.all[p].text, &one.all["src/pages/Card.astro"].text);
        assert!(page.contains("<Card class=\"k-card-1\" />\n<Card class=\"y\" />") && page.contains(":global(.k-card-1.k-card-1.k-card-1) {\n\t\tcolor: pink;"), "{page}");
        assert_eq!(*card, CARD.replace("class=\"card\"", "class:list={['card', Astro.props.class]}").replace("Props {", "Props {\n\tclass?: string;"));
        // Then again: neither a second class nor a second rule.
        let two = done(&one, p, "3", &[("color", "gold"), ("margin", "0")], Size::All, State::Always, Reach::Here).unwrap();
        assert_eq!(two.all["src/pages/Card.astro"].text, *card);
        assert_eq!(two.all[p].text, page.replace("pink;", "gold;\n\t\tmargin: 0;"));
        // All of them.
        let all = done(&s, p, "3", &[("color", "pink")], Size::All, State::Always, Reach::Everywhere).unwrap();
        assert_eq!((&all.all[p].text, all.all["src/pages/Card.astro"].text.as_str()), (&s.all[p].text, CARD.replace("red", "pink").as_str()));
        assert_eq!((shared(&s, p)[s.all[p].code.find("3").unwrap()].clone(), shared(&s, p)[s.all[p].code.find("1").unwrap()].clone()), ("Card".to_string(), String::new()));
    }
    #[test]
    fn a_class_of_the_site_changes_for_all() {
        let s = site(&[("src/pages/a.astro", "<a class=\"btn\">A</a><a class=\"btn\">B</a>"), ("src/styles/g.css", ".btn { color: red; }\n@media (max-width: 700px) { .btn { color: blue; } }\n")]);
        let p = "src/pages/a.astro";
        let all = done(&s, p, "0", &[("color", "pink"), ("margin", "0")], Size::All, State::Always, Reach::Everywhere).unwrap();
        assert_eq!(all.all["src/styles/g.css"].text, ".btn { color: pink; margin: 0; }\n@media (max-width: 700px) { .btn { color: blue; } }\n");
        let one = done(&s, p, "0", &[("color", "pink")], Size::All, State::Always, Reach::Here).unwrap();
        // Its phone keeps its own colour.
        assert_eq!(one.all[p].text, "<a class=\"btn k-a-1\">A</a><a class=\"btn\">B</a>\n\n<style>\n\t@media (min-width: 768px) {\n\t\t.k-a-1 {\n\t\t\tcolor: pink;\n\t\t}\n\t}\n</style>\n");
        assert_eq!(shared(&s, p)[1], ".btn")
    }
    #[test]
    fn each_language_has_its_way_to_say_a_look() {
        let tsx = "import s from './a.module.css';\nexport default function A() {\n  return <div className={s.box}><p>x</p><b style={{ color: 'red' }}>y</b></div>;\n}\n";
        let plain = "import './a.css';\nexport default () => <div className=\"box\"><p className={x}>x</p></div>;\n";
        let none = "export default (props) => <div><p style={{ color: 'red' }} {...props}>x</p></div>;\n";
        let solid = "import { For } from 'solid-js';\nexport default () => <div><p>x</p></div>;\n";
        let vue = "<template>\n  <div class=\"box\" :class=\"{ on }\"><p :style=\"{ color: 'red' }\">x</p><b :class=\"[a]\">y</b></div>\n</template>\n\n<style scoped>\n.box {\n  color: red;\n}\n</style>\n";
        let svelte = "<div class=\"box {on ? 'on' : ''}\"><p style:color=\"red\">x</p><b class={a}>y</b><i style=\"color: {c}; margin: 0\">z</i></div>\n\n<style>\n\t.box {\n\t\tcolor: red;\n\t}\n</style>\n";
        let s = site(&[("a.tsx", tsx), ("a.module.css", ".box { color: red }\n"), ("b.tsx", plain), ("a.css", ".box { color: red }\n"), ("c.tsx", none), ("d.tsx", solid), ("e.vue", vue), ("f.svelte", svelte)]);
        let (color, size, always, over) = (("color", "pink"), ("font-size", "9px"), State::Always, State::Hover);
        let k = "className={s['k-p-1']}";
        for (f, at, st, state, says) in [
            // A sheet with names of its own.
            ("a.tsx", "0", color, always, vec![("a.module.css", ".box { color: pink }")]),
            ("a.tsx", "0", color, over, vec![("a.module.css", ".box:hover {\n\tcolor: pink;")]),
            ("a.tsx", "0.0", size, always, vec![("a.tsx", k), ("a.module.css", ".k-p-1 {\n\tfont-size: 9px;")]),
            ("a.tsx", "0.1", color, always, vec![("a.tsx", "style={{ color: \"pink\" }}")]),
            ("a.tsx", "0.1", size, always, vec![("a.tsx", "<b className={s['k-b-1']} style={{ color: 'red' }}>")]),
            // One that is for the whole site: its classes may be used elsewhere.
            ("b.tsx", "0", color, over, vec![("b.tsx", "\"box k-div-1\""), ("a.css", ".k-div-1:hover {")]),
            ("b.tsx", "0.0", color, always, vec![("b.tsx", "className={[x, 'k-p-1'].filter(Boolean).join(' ')}")]),
            // None.
            ("c.tsx", "0", size, always, vec![("c.tsx", "<div style={{ fontSize: \"9px\" }}>")]),
            ("c.tsx", "0.0", size, always, vec![("c.tsx", "style={{ color: 'red', fontSize: \"9px\" }}")]),
            ("c.tsx", "0", size, over, vec![]),
            ("d.tsx", "0", size, always, vec![("d.tsx", "<div style={{ 'font-size': \"9px\" }}>")]),
            ("e.vue", "0", size, always, vec![("e.vue", ".box {\n\tfont-size: 9px;")]),
            ("e.vue", "0.0", color, always, vec![("e.vue", ":style=\"{ color: 'pink' }\"")]),
            ("e.vue", "0.0", color, over, vec![]),
            ("e.vue", "0.1", color, over, vec![("e.vue", "<b class=\"k-b-1\" :class=\"[a]\">"), ("e.vue", ".k-b-1.k-b-1:hover {")]),
            ("f.svelte", "0", color, over, vec![("f.svelte", "\t.box.box:hover {\n\t\tcolor: pink;")]),
            ("f.svelte", "0.0", color, always, vec![("f.svelte", "<p style:color=\"pink\">")]),
            ("f.svelte", "0.0", color, over, vec![]),
            ("f.svelte", "0.1", size, always, vec![("f.svelte", "<b class=\"{a} k-b-1\">"), ("f.svelte", "\t.k-b-1 {\n\t\tfont-size: 9px;")]),
            ("f.svelte", "0.2", color, always, vec![]),
            ("f.svelte", "0.2", ("margin", "4px"), always, vec![("f.svelte", "style=\"color: {c}; margin: 4px;\"")]),
        ] {
            let now = done(&s, f, at, &[st], Size::All, state, Reach::Here);
            if says.is_empty() {
                assert_eq!(now.err(), Some(Cannot::Kind), "{f} {at} {st:?}");
                continue;
            }
            let now = now.unwrap();
            for (n, t) in says {
                assert!(now.all[n].text.contains(t), "{f} {at} {st:?}: {t}\n{}", now.all[n].text)
            }
        }
    }
}
