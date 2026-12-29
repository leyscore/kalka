// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! One change, and changes as bytes.
use kalka_doc::Name;
use std::sync::Arc;

/// A node, the same for everyone; [`kalka_doc::Id`] is only what one copy calls it. `0` is nowhere.
pub type Kid = u64;

/// When something was said, by a clock that is never behind one it heard of; two at once are told apart
/// by who said them.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug, Default)]
pub struct Stamp {
    pub at: u64,
    pub by: u32,
}

/// A value of a document.
#[derive(Clone, PartialEq, Eq, Hash, Debug)]
pub enum Key {
    Attr(Kid, Name),
    Tag(Kid),
    /// The words of a `Text`, the markup of a `Raw`.
    Words(Kid),
    /// The HTML of what is one thing to a person: a text, a drawing.
    Inside(Kid),
    /// Where an artboard is: `x y`.
    Place(Kid),
    /// What a page says of itself, as JSON, for its body.
    Page(Kid),
    Sheet(Arc<str>),
    Text(Arc<str>),
}

/// Who a value is of.
pub enum Whose {
    Node(Kid),
    Doc,
}
impl Key {
    pub fn whose(&self) -> Whose {
        match self {
            Key::Attr(k, _) | Key::Tag(k) | Key::Words(k) | Key::Inside(k) | Key::Place(k) | Key::Page(k) => Whose::Node(*k),
            Key::Sheet(_) | Key::Text(_) => Whose::Doc,
        }
    }
}

#[derive(Clone, PartialEq, Debug)]
pub enum Set {
    /// A node as it was made. Nothing of it changes by this again.
    Birth { kid: Kid, kind: u8, on_lines: bool, tag: Name, attrs: Vec<(Name, Arc<str>)>, text: Option<Arc<str>> },
    /// Where it is: in `parent`, among the others by the order of their words; taken out with `0`.
    At { kid: Kid, parent: Kid, word: Box<str> },
    /// `part` is a path in the value; `None` for all of it. One that was `added` goes after the others,
    /// where it stands again if it was there.
    Value { key: Key, part: Option<String>, added: bool, value: Option<Arc<str>> },
    /// A picture or a font. Without bytes, the file on the server has it.
    Asset { path: Arc<str>, bytes: Option<Arc<[u8]>> },
}

#[derive(Clone, PartialEq, Debug)]
pub struct Change {
    pub stamp: Stamp,
    pub set: Set,
}

const MAGIC: &[u8] = b"Kalka\x01";
/// More than any document, less than what stops a computer.
pub(crate) const MOST: usize = 512 << 20;

/// Whether bytes are changes of ours: a room of the app before this one has another kind.
pub fn is_ours(b: &[u8]) -> bool {
    b.starts_with(MAGIC)
}

struct Out(Vec<u8>);
impl Out {
    fn num(&mut self, mut n: u64) {
        while n > 127 {
            self.0.push(n as u8 | 128);
            n >>= 7
        }
        self.0.push(n as u8)
    }
    fn bytes(&mut self, b: &[u8]) {
        self.num(b.len() as u64);
        self.0.extend_from_slice(b)
    }
    fn str(&mut self, s: &str) {
        self.bytes(s.as_bytes())
    }
    fn maybe(&mut self, s: Option<&[u8]>) {
        match s {
            Some(s) => {
                self.0.push(1);
                self.bytes(s)
            }
            None => self.0.push(0),
        }
    }
    fn key(&mut self, k: &Key) {
        let (n, kid, name) = match k {
            Key::Attr(k, n) => (0, *k, n.text()),
            Key::Tag(k) => (1, *k, ""),
            Key::Words(k) => (2, *k, ""),
            Key::Inside(k) => (3, *k, ""),
            Key::Place(k) => (4, *k, ""),
            Key::Page(k) => (5, *k, ""),
            Key::Sheet(n) => (6, 0, &**n),
            Key::Text(n) => (7, 0, &**n),
        };
        self.0.push(n);
        self.num(kid);
        self.str(name)
    }
}

/// Changes as messages of about `most` bytes before they are made smaller: one that is larger alone is
/// a message of its own.
pub fn pack(all: &[Change], most: usize) -> Vec<Vec<u8>> {
    let mut out = vec![];
    let mut o = Out(vec![]);
    let mut last = Stamp::default();
    let end = |o: &mut Out| {
        let mut b = MAGIC.to_vec();
        b.extend(miniz_oxide::deflate::compress_to_vec(&std::mem::take(&mut o.0), 6));
        b
    };
    for c in all {
        if c.stamp == last {
            o.0.push(0)
        } else {
            o.0.push(1);
            o.num(c.stamp.at);
            o.num(c.stamp.by.into());
            last = c.stamp
        }
        match &c.set {
            Set::Birth { kid, kind, on_lines, tag, attrs, text } => {
                o.0.extend([0, *kind, u8::from(*on_lines)]);
                o.num(*kid);
                o.str(tag.text());
                o.num(attrs.len() as u64);
                for (n, v) in attrs {
                    o.str(n.text());
                    o.str(v)
                }
                o.maybe(text.as_ref().map(|t| t.as_bytes()))
            }
            Set::At { kid, parent, word } => {
                o.0.push(1);
                o.num(*kid);
                o.num(*parent);
                o.str(word)
            }
            Set::Value { key, part, added, value } => {
                o.0.push(if *added { 4 } else { 2 });
                o.key(key);
                o.maybe(part.as_ref().map(|p| p.as_bytes()));
                o.maybe(value.as_ref().map(|v| v.as_bytes()))
            }
            Set::Asset { path, bytes } => {
                o.0.push(3);
                o.str(path);
                o.maybe(bytes.as_deref())
            }
        }
        if o.0.len() >= most {
            out.push(end(&mut o));
            last = Stamp::default()
        }
    }
    if !o.0.is_empty() {
        out.push(end(&mut o))
    }
    out
}

struct In<'a>(&'a [u8]);
impl<'a> In<'a> {
    fn byte(&mut self) -> Option<u8> {
        let (b, rest) = self.0.split_first()?;
        self.0 = rest;
        Some(*b)
    }
    fn num(&mut self) -> Option<u64> {
        let mut n = 0;
        for i in 0..10 {
            let b = self.byte()?;
            n |= u64::from(b & 127) << (7 * i);
            if b < 128 {
                return Some(n);
            }
        }
        None
    }
    fn bytes(&mut self) -> Option<&'a [u8]> {
        let n = usize::try_from(self.num()?).ok()?;
        let (b, rest) = self.0.split_at_checked(n)?;
        self.0 = rest;
        Some(b)
    }
    fn str(&mut self) -> Option<&'a str> {
        std::str::from_utf8(self.bytes()?).ok()
    }
    /// A tag or an attribute's name: what could not be one would end up as something else in a file.
    fn name(&mut self) -> Option<Name> {
        let s = self.str()?;
        let is_one = s.len() < 200 && !s.contains(|c: char| c.is_whitespace() || c.is_control() || matches!(c, '"' | '\'' | '<' | '>' | '/' | '='));
        is_one.then(|| Name::of(s))
    }
    fn maybe(&mut self) -> Option<Option<&'a [u8]>> {
        if self.byte()? == 0 { Some(None) } else { self.bytes().map(Some) }
    }
    fn maybe_str(&mut self) -> Option<Option<&'a str>> {
        match self.maybe()? {
            Some(b) => std::str::from_utf8(b).ok().map(Some),
            None => Some(None),
        }
    }
    fn key(&mut self) -> Option<Key> {
        let n = self.byte()?;
        let kid = self.num()?;
        Some(match n {
            0 => Key::Attr(kid, self.name()?),
            6 => Key::Sheet(self.str()?.into()),
            7 => Key::Text(self.str()?.into()),
            _ => {
                self.str()?;
                match n {
                    1 => Key::Tag(kid),
                    2 => Key::Words(kid),
                    3 => Key::Inside(kid),
                    4 => Key::Place(kid),
                    5 => Key::Page(kid),
                    _ => return None,
                }
            }
        })
    }
    fn set(&mut self) -> Option<Set> {
        Some(match self.byte()? {
            0 => {
                let (kind, on_lines, kid, tag) = (self.byte()?, self.byte()? != 0, self.num()?, self.name()?);
                let mut attrs = vec![];
                for _ in 0..self.num()? {
                    attrs.push((self.name()?, self.str()?.into()))
                }
                Set::Birth { kid, kind, on_lines, tag, attrs, text: self.maybe_str()?.map(Into::into) }
            }
            1 => Set::At { kid: self.num()?, parent: self.num()?, word: self.str()?.into() },
            n @ (2 | 4) => Set::Value { key: self.key()?, part: self.maybe_str()?.map(Into::into), added: n == 4, value: self.maybe_str()?.map(Into::into) },
            3 => Set::Asset { path: self.str()?.into(), bytes: self.maybe()?.map(Into::into) },
            _ => return None,
        })
    }
}

/// The changes of a message, or of several put together; `None` when it is not one of ours, or is broken.
pub fn unpack(b: &[u8]) -> Option<Vec<Change>> {
    let raw = miniz_oxide::inflate::decompress_to_vec_with_limit(b.strip_prefix(MAGIC)?, MOST).ok()?;
    let mut i = In(&raw);
    let mut out = vec![];
    let mut stamp = Stamp::default();
    while !i.0.is_empty() {
        if i.byte()? != 0 {
            stamp = Stamp { at: i.num()?, by: i.num()?.try_into().ok()? }
        }
        out.push(Change { stamp, set: i.set()? })
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_come_back_as_they_went() {
        let s = |at| Stamp { at, by: 7 };
        let all = vec![
            Change { stamp: s(1), set: Set::Birth { kid: 1 << 40, kind: 1, on_lines: true, tag: Name::of("div"), attrs: vec![(Name::of("style"), "left: 1px".into())], text: None } },
            Change { stamp: s(1), set: Set::At { kid: 1 << 40, parent: 0, word: "V".into() } },
            Change { stamp: s(u64::MAX), set: Set::Value { key: Key::Attr(3, Name::of("style")), part: Some("left".into()), added: true, value: None } },
            Change { stamp: s(2), set: Set::Value { key: Key::Sheet("styles.css".into()), part: None, added: false, value: Some("é".into()) } },
            Change { stamp: s(2), set: Set::Asset { path: "assets/a.png".into(), bytes: Some(vec![0, 1, 2].into()) } },
        ];
        for most in [1, 1000] {
            let bytes = pack(&all, most);
            assert_eq!(bytes.len(), if most == 1 { 5 } else { 1 });
            assert_eq!(bytes.iter().flat_map(|b| unpack(b).unwrap()).collect::<Vec<_>>(), all);
        }
        // Nothing a stranger sends stops the app.
        let whole = pack(&all, 1000).remove(0);
        let raw = miniz_oxide::inflate::decompress_to_vec(&whole[MAGIC.len()..]).unwrap();
        for n in 0..raw.len() {
            for flip in [0u8, 0xff] {
                let mut r = raw[..n].to_vec();
                r.push(raw[n] ^ flip);
                unpack(&[MAGIC, &miniz_oxide::deflate::compress_to_vec(&r, 1)[..]].concat());
            }
        }
        assert_eq!(unpack(&[1, 2, 3]), None);
    }

    #[test]
    fn a_name_that_would_break_a_file_is_refused() {
        let c = Change { stamp: Stamp::default(), set: Set::Value { key: Key::Attr(3, Name::of("a onclick=\"x\"")), part: None, added: false, value: None } };
        assert_eq!(unpack(&pack(&[c], 1000)[0]), None);
    }
}
