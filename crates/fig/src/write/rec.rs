// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Records on their way into a file: fields by the names Figma gives them, then their bytes. The schema is
//! Figma's own, so that every app that reads a `.fig` finds the numbers it expects.
use crate::kiwi::{self, BOOL, BYTE, Def, FLOAT, Form, Guid, INT, INT64, Kind, STRING};
use std::collections::HashMap;

/// A field's value.
#[derive(Clone, Debug, PartialEq)]
pub enum V {
    Yes(bool),
    Num(f64),
    /// A text, or the name of an enum's value.
    Text(String),
    Id(Guid),
    Bytes(Vec<u8>),
    /// Bytes kept beside the records, where the field has their place in the list.
    Blob(Vec<u8>),
    List(Vec<V>),
    Of(Rec),
}
impl From<bool> for V {
    fn from(x: bool) -> V {
        V::Yes(x)
    }
}
impl From<f64> for V {
    fn from(x: f64) -> V {
        // Numbers worked out twice, for a layer and for its copy, are the same number.
        V::Num(if x.is_finite() { (x * 1e6).round() / 1e6 } else { 0.0 })
    }
}
impl From<f32> for V {
    fn from(x: f32) -> V {
        f64::from(x).into()
    }
}
impl From<&str> for V {
    fn from(x: &str) -> V {
        V::Text(x.into())
    }
}
impl From<String> for V {
    fn from(x: String) -> V {
        V::Text(x)
    }
}
impl From<Guid> for V {
    fn from(x: Guid) -> V {
        V::Id(x)
    }
}
impl From<Rec> for V {
    fn from(x: Rec) -> V {
        V::Of(x)
    }
}
impl<T: Into<V>> From<Vec<T>> for V {
    fn from(x: Vec<T>) -> V {
        V::List(x.into_iter().map(Into::into).collect())
    }
}
impl V {
    /// The same but for what a person cannot see.
    pub fn is_like(&self, o: &V) -> bool {
        match (self, o) {
            (V::Num(a), V::Num(b)) => (a - b).abs() < 0.002,
            (V::List(a), V::List(b)) => a.len() == b.len() && a.iter().zip(b).all(|(a, b)| a.is_like(b)),
            (V::Of(a), V::Of(b)) => a.0.len() == b.0.len() && a.0.iter().all(|(k, v)| b.get(k).is_some_and(|w| v.is_like(w))),
            (a, b) => a == b,
        }
    }
}

/// A record, or a part of one.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Rec(pub Vec<(&'static str, V)>);
impl Rec {
    /// Sets a field, once: the last value counts.
    pub fn put(&mut self, name: &'static str, v: impl Into<V>) {
        let v = v.into();
        match self.0.iter_mut().find(|f| f.0 == name) {
            Some(f) => f.1 = v,
            None => self.0.push((name, v)),
        }
    }
    pub fn get(&self, name: &str) -> Option<&V> {
        self.0.iter().find(|f| f.0 == name).map(|f| &f.1)
    }
    /// A field's word or text, empty when it has none.
    pub fn text(&self, name: &str) -> &str {
        if let Some(V::Text(s)) = self.get(name) { s } else { "" }
    }
}
macro_rules! rec {
    ($($name:literal: $v:expr),* $(,)?) => { $crate::write::rec::Rec(vec![$(($name, $crate::write::rec::V::from($v))),*]) };
}
pub(crate) use rec;

const SCHEMA: &[u8] = include_bytes!("schema.bin");
/// The version of the format whose records these are.
const VERSION: u32 = 101;

struct Pen {
    defs: Vec<Def>,
    /// Where each field is in its definition, by name.
    names: Vec<HashMap<Box<str>, u16>>,
    blobs: Vec<Vec<u8>>,
    /// Icons drawn a hundred times are written once.
    known: HashMap<Vec<u8>, u32>,
}

fn number(out: &mut Vec<u8>, mut n: u64) {
    while n > 127 {
        out.push(n as u8 | 128);
        n >>= 7
    }
    out.push(n as u8)
}
fn word(out: &mut Vec<u8>, s: &str) {
    // A zero ends a text: one inside would cut the file.
    out.extend(s.bytes().filter(|b| *b != 0));
    out.push(0)
}

impl Pen {
    fn blob(&mut self, b: &[u8]) -> u32 {
        if let Some(n) = self.known.get(b) {
            return *n;
        }
        self.blobs.push(b.into());
        self.known.insert(b.into(), self.blobs.len() as u32 - 1);
        self.blobs.len() as u32 - 1
    }
    fn message(&mut self, out: &mut Vec<u8>, def: Kind, r: &Rec) {
        for (name, v) in &r.0 {
            let Some(&i) = self.names[def as usize].get(*name) else {
                debug_assert!(false, "{} has no {name}", self.defs[def as usize].name);
                continue;
            };
            let f = &self.defs[def as usize].fields[i as usize];
            let (kind, many) = (f.kind, f.many);
            number(out, f.number.into());
            self.value(out, kind, many, v)
        }
        out.push(0)
    }
    fn value(&mut self, out: &mut Vec<u8>, kind: Kind, many: bool, v: &V) {
        if many {
            return match v {
                V::Bytes(b) => {
                    number(out, b.len() as u64);
                    out.extend(b)
                }
                V::List(all) => {
                    number(out, all.len() as u64);
                    all.iter().for_each(|v| self.value(out, kind, false, v))
                }
                _ => {
                    debug_assert!(false, "a list was expected: {v:?}");
                    out.push(0)
                }
            };
        }
        let n = match v {
            V::Num(n) => *n,
            V::Yes(y) => f64::from(u8::from(*y)),
            V::Blob(b) => f64::from(self.blob(b)),
            _ => 0.0,
        };
        match kind {
            BOOL | BYTE => out.push(n as u8),
            FLOAT => {
                let x = n as f32;
                // The exponent comes first: nothing, and what is next to nothing, is one byte.
                let turned = x.to_bits().rotate_right(23);
                if turned & 255 == 0 { out.push(0) } else { out.extend(turned.to_le_bytes()) }
            }
            INT | INT64 => {
                let n = n as i64;
                number(out, ((n << 1) ^ (n >> 63)) as u64)
            }
            STRING => word(out, if let V::Text(s) = v { s } else { "" }),
            ..0 => number(out, n.max(0.0) as u64),
            _ => self.of(out, kind, v),
        }
    }
    fn of(&mut self, out: &mut Vec<u8>, kind: Kind, v: &V) {
        match (self.defs[kind as usize].form, v) {
            (Form::Enum, V::Text(s)) => {
                let i = self.names[kind as usize].get(&**s).copied();
                debug_assert!(i.is_some(), "{} has no {s}", self.defs[kind as usize].name);
                number(out, self.defs[kind as usize].fields[i.unwrap_or(0) as usize].number.into())
            }
            (Form::Struct, V::Id(g)) => {
                number(out, g.0 >> 32);
                number(out, g.0 & 0xffff_ffff)
            }
            (Form::Struct, V::Of(r)) => {
                for i in 0..self.defs[kind as usize].fields.len() {
                    let f = &self.defs[kind as usize].fields[i];
                    let (kind, many) = (f.kind, f.many);
                    let v = r.get(&f.name);
                    debug_assert!(v.is_some(), "no {}", f.name);
                    self.value(out, kind, many, v.unwrap_or(&V::Num(0.0)))
                }
            }
            (Form::Message, V::Of(r)) => self.message(out, kind, r),
            _ => {
                debug_assert!(false, "{} is not {v:?}", self.defs[kind as usize].name);
                out.push(0)
            }
        }
    }
}

/// The bytes of `canvas.fig`.
pub fn canvas(records: &[Rec]) -> Vec<u8> {
    let defs = kiwi::unpack(SCHEMA).and_then(|b| kiwi::read_schema(&b)).expect("the schema of the app is whole");
    let names = defs.iter().map(|d| d.fields.iter().enumerate().map(|(i, f)| (f.name.clone(), i as u16)).collect()).collect();
    let find = |name: &str| defs.iter().position(|d| &*d.name == name).unwrap_or_default();
    let (top, node, blob) = (find("Message"), find("NodeChange") as Kind, find("Blob") as Kind);
    let mut pen = Pen { defs, names, blobs: vec![], known: HashMap::new() };
    let mut body = vec![];
    let field = |pen: &Pen, name: &str| u64::from(pen.defs[top].fields[pen.names[top][name] as usize].number);
    for (name, v) in [("type", V::from("NODE_CHANGES")), ("sessionID", 0.0.into()), ("ackID", 0.0.into())] {
        let f = &pen.defs[top].fields[pen.names[top][name] as usize];
        let (n, kind) = (f.number, f.kind);
        number(&mut body, n.into());
        pen.value(&mut body, kind, false, &v)
    }
    number(&mut body, field(&pen, "nodeChanges"));
    number(&mut body, records.len() as u64);
    for r in records {
        pen.message(&mut body, node, r)
    }
    let blobs = std::mem::take(&mut pen.blobs);
    number(&mut body, field(&pen, "blobs"));
    number(&mut body, blobs.len() as u64);
    for b in blobs {
        pen.value(&mut body, blob, false, &rec! { "bytes": V::Bytes(b) }.into())
    }
    body.push(0);
    let mut out = b"fig-kiwi".to_vec();
    out.extend(VERSION.to_le_bytes());
    for part in [SCHEMA.to_vec(), miniz_oxide::deflate::compress_to_vec(&body, 6)] {
        out.extend((part.len() as u32).to_le_bytes());
        out.extend(part)
    }
    out
}
