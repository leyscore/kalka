// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Which elements a selector is about, and what must happen to them: `.card:hover > .more` is about a
//! `.more`, when the card it is in is under the pointer.
use crate::rules::{blank, next_of};
use crate::tag_of;
use kalka_doc::{Doc, Id, Kind, Name, name};

/// Something that happens to an element: `hover`, `focus-visible`, `active`.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct On {
    pub name: String,
    pub node: Id,
}

/// How the value of an attribute is compared.
#[derive(Clone, Copy, PartialEq, Debug)]
enum How {
    There,
    Is,
    Word,
    Lang,
    Starts,
    Ends,
    Has,
}

/// One condition on an element itself.
#[derive(PartialEq, Debug)]
enum Simple {
    Any,
    Tag(String),
    Class(String),
    Id(String),
    Attr(Name, How, String),
    First,
    Last,
    /// The element an `@scope` is about.
    Scope,
}

#[derive(Default, Debug)]
struct Compound {
    /// How it follows the one on its left: b' ', b'>', b'+' or b'~'.
    after: u8,
    simples: Vec<Simple>,
    states: Vec<String>,
}

#[derive(Default, Debug)]
pub(crate) struct Selector {
    parts: Vec<Compound>,
    /// `before`, `after` or `""`.
    pub pseudo: String,
    /// How strong it is over others: ids, then classes and what is like them, then tags.
    pub strength: (u32, u32, u32),
}

/// How many elements may be looked at to answer one question. A page of a stranger can have selectors that
/// would take for ever.
pub(crate) const PATIENCE: u32 = 300_000;
/// A longer selector stays as it is written.
const LONGEST: usize = 24;

fn is_word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_') || c >= 128
}
/// Reads a name at the start of `s`, `\:` being a character of it, and says how long it is as written.
fn read_name(s: &str) -> (String, usize) {
    let (mut out, mut i) = (String::new(), 0);
    let b = s.as_bytes();
    while i < b.len() {
        if b[i] == b'\\' {
            let code: String = s[i + 1..].chars().take(6).take_while(char::is_ascii_hexdigit).collect();
            if let Some(c) = u32::from_str_radix(&code, 16).ok().and_then(char::from_u32) {
                out.push(c);
                i += 1 + code.len();
                i += usize::from(b.get(i).copied().is_some_and(blank))
            } else {
                let Some(c) = s[i + 1..].chars().next() else { break };
                out.push(c);
                i += 1 + c.len_utf8()
            }
        } else if is_word(b[i]) {
            let c = s[i..].chars().next().expect("a character starts here");
            out.push(c);
            i += c.len_utf8()
        } else {
            break;
        }
    }
    (out, i)
}
/// A name with what CSS would read as something else escaped, as `md:flex`.
pub(crate) fn escaped(name: &str) -> String {
    let mut out = String::new();
    for (i, c) in name.chars().enumerate() {
        if i == 0 && c.is_ascii_digit() || c.is_ascii_control() {
            out.push_str(&format!("\\{:x} ", c as u32));
            continue;
        }
        if c.is_ascii() && !is_word(c as u8) {
            out.push('\\')
        }
        out.push(c)
    }
    out
}

impl Selector {
    /// `None` for one that asks what is not known here, such as `:not(…)`: its rule stays as it is written.
    pub fn read(s: &str) -> Option<Selector> {
        let b = s.as_bytes();
        let mut out = Selector::default();
        let mut now = Compound::default();
        let mut i = 0;
        while i < b.len() {
            let rest = &s[i..];
            if blank(b[i]) || matches!(b[i], b'>' | b'+' | b'~') {
                let end = rest.bytes().position(|c| !blank(c) && !matches!(c, b'>' | b'+' | b'~')).unwrap_or(rest.len());
                let after = rest[..end].bytes().rfind(|c| !blank(*c)).unwrap_or(b' ');
                if !out.pseudo.is_empty() || now.is_empty() || out.parts.len() >= LONGEST {
                    return None;
                }
                out.parts.push(std::mem::replace(&mut now, Compound { after, ..Compound::default() }));
                i += end;
                continue;
            }
            if !out.pseudo.is_empty() {
                return None;
            }
            if let Some(r) = rest.strip_prefix(":where(:scope)") {
                now.simples.push(Simple::Scope);
                i = s.len() - r.len();
                continue;
            }
            match b[i] {
                b'*' => {
                    now.simples.push(Simple::Any);
                    i += 1
                }
                b'[' => {
                    let end = next_of(b, i + 1, b"]");
                    now.simples.push(read_attribute(s.get(i + 1..end).filter(|_| end < b.len())?)?);
                    out.strength.1 += 1;
                    i = end + 1
                }
                c @ (b'.' | b'#') => {
                    let (name, len) = read_name(&rest[1..]);
                    if name.is_empty() {
                        return None;
                    }
                    if c == b'.' { out.strength.1 += 1 } else { out.strength.0 += 1 }
                    now.simples.push(if c == b'.' { Simple::Class(name) } else { Simple::Id(name) });
                    i += 1 + len
                }
                b':' => {
                    let start = if rest.starts_with("::") { 2 } else { 1 };
                    let (name, len) = read_name(&rest[start..]);
                    let name = name.to_ascii_lowercase();
                    i += start + len;
                    if name.is_empty() || b.get(i) == Some(&b'(') {
                        return None;
                    }
                    if start == 2 || matches!(name.as_str(), "before" | "after" | "first-line" | "first-letter") {
                        out.pseudo = name;
                        out.strength.2 += 1;
                        continue;
                    }
                    out.strength.1 += 1;
                    match name.as_str() {
                        "first-child" => now.simples.push(Simple::First),
                        "last-child" => now.simples.push(Simple::Last),
                        "only-child" => now.simples.extend([Simple::First, Simple::Last]),
                        "scope" => now.simples.push(Simple::Scope),
                        _ => now.states.push(name),
                    }
                }
                c if is_word(c) || c == b'\\' => {
                    let (name, len) = read_name(rest);
                    if len == 0 {
                        return None;
                    }
                    now.simples.push(Simple::Tag(name.to_ascii_lowercase()));
                    out.strength.2 += 1;
                    i += len
                }
                _ => return None,
            }
        }
        if now.is_empty() && out.pseudo.is_empty() {
            return None;
        }
        out.parts.push(now);
        Some(out)
    }

    /// What must happen for it to be about an element, and to which; `None` when it is not about it.
    /// `scope` is the element of the `@scope` it is in. Gives up when `patience` ends.
    pub fn fits(&self, d: &Doc, id: Id, scope: Option<Id>, patience: &mut u32) -> Option<Vec<On>> {
        let mut when = vec![];
        self.fits_to(d, self.parts.len(), id, scope, patience, &mut when).then_some(when)
    }
    /// Whether its first `n` parts end at an element.
    fn fits_to(&self, d: &Doc, n: usize, id: Id, scope: Option<Id>, patience: &mut u32, when: &mut Vec<On>) -> bool {
        if *patience == 0 {
            return false;
        }
        *patience -= 1;
        let p = &self.parts[n - 1];
        if d.node(id).kind() != Kind::Element || !p.simples.iter().all(|s| s.holds(d, id, scope)) {
            return false;
        }
        let had = when.len();
        when.extend(p.states.iter().map(|s| On { name: s.clone(), node: id }));
        let mut then = |i: Id| self.fits_to(d, n - 1, i, scope, patience, when);
        let good = n == 1
            || match p.after {
                b' ' => d.up(id).skip(1).any(then),
                b'>' => d.parent(id).is_some_and(then),
                // Text between two elements does not part them.
                after => {
                    let mut before = std::iter::successors(d.prev(id), |i| d.prev(*i)).filter(|i| d.node(*i).kind() == Kind::Element);
                    if after == b'+' { before.next().is_some_and(then) } else { before.any(&mut then) }
                }
            };
        if !good {
            when.truncate(had)
        }
        good
    }
}

impl Compound {
    fn is_empty(&self) -> bool {
        self.simples.is_empty() && self.states.is_empty()
    }
}

/// `type="text"`, `data-open`, `class~=on`.
fn read_attribute(s: &str) -> Option<Simple> {
    let Some((name, value)) = s.split_once('=') else {
        let name = s.trim();
        return (!name.is_empty() && name.bytes().all(is_word)).then(|| Simple::Attr(Name::of(name), How::There, String::new()));
    };
    let (name, how) = match name.as_bytes().last()? {
        b'~' => (&name[..name.len() - 1], How::Word),
        b'|' => (&name[..name.len() - 1], How::Lang),
        b'^' => (&name[..name.len() - 1], How::Starts),
        b'$' => (&name[..name.len() - 1], How::Ends),
        b'*' => (&name[..name.len() - 1], How::Has),
        _ => (name, How::Is),
    };
    let (name, value) = (name.trim(), value.trim());
    let bare = ['"', '\''].iter().find_map(|q| value.strip_prefix(*q)?.strip_suffix(*q));
    // `[a="b" i]` compares in another way.
    let value = bare.or_else(|| value.bytes().all(is_word).then_some(value))?;
    (!name.is_empty() && name.bytes().all(is_word)).then(|| Simple::Attr(Name::of(name), how, value.into()))
}

pub(crate) fn has_word(s: &str, word: &str) -> bool {
    s.split_ascii_whitespace().any(|w| w == word)
}

impl Simple {
    fn holds(&self, d: &Doc, id: Id, scope: Option<Id>) -> bool {
        let ends = |other: fn(&Doc, Id) -> Option<Id>| std::iter::successors(other(d, id), |i| other(d, *i)).all(|i| d.node(i).kind() != Kind::Element);
        match self {
            Simple::Any => true,
            Simple::Tag(t) => tag_of(d, id) == t,
            Simple::Class(c) => has_word(d.attr(id, name::CLASS), c),
            Simple::Id(i) => d.attr(id, name::ID) == i,
            Simple::Scope => Some(id) == scope,
            Simple::First => ends(Doc::prev),
            Simple::Last => ends(Doc::next),
            Simple::Attr(name, how, value) => d.node(id).attr(*name).is_some_and(|v| match how {
                How::There => true,
                How::Is => v == value,
                How::Word => has_word(v, value),
                How::Lang => v == value || v.strip_prefix(value.as_str()).is_some_and(|r| r.starts_with('-')),
                How::Starts => !value.is_empty() && v.starts_with(value.as_str()),
                How::Ends => !value.is_empty() && v.ends_with(value.as_str()),
                How::Has => !value.is_empty() && v.contains(value.as_str()),
            }),
        }
    }
}

/// How many elements of an artboard a selector is about, as far as `patience` goes.
pub(crate) fn count(d: &Doc, top: Id, scope: Option<&Selector>, s: &Selector, patience: &mut u32) -> usize {
    let mut n = 0;
    for i in d.walk(top) {
        if *patience == 0 {
            break;
        }
        n += usize::from(about(d, i, scope, s, patience).is_some())
    }
    n
}
/// What must happen for a rule to be about an element, in the `@scope` it is in: the nearest it fits.
pub(crate) fn about(d: &Doc, id: Id, scope: Option<&Selector>, s: &Selector, patience: &mut u32) -> Option<Vec<On>> {
    let Some(scope) = scope else { return s.fits(d, id, None, patience) };
    let tops: Vec<Id> = d.up(id).filter(|u| scope.fits(d, *u, None, patience).is_some_and(|on| on.is_empty())).collect();
    tops.into_iter().find_map(|t| s.fits(d, id, Some(t), patience))
}
