//! A binary Kiwi schema, as a `.fig` file carries it, indexed for skipping values.

use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};

use super::buffer::{ReadResult, Reader};
use crate::names::RecentNames;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Kind {
    Enum,
    Struct,
    Message,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Type {
    Bool,
    Byte,
    Int,
    Uint,
    Float,
    String,
    Int64,
    Uint64,
    Definition(usize),
}

pub struct Field {
    pub name: String,
    pub ty: Type,
    pub is_array: bool,
    pub id: u32,
}

pub struct Definition {
    pub name: String,
    pub kind: Kind,
    pub fields: Vec<Field>,
    /// The fields by name: the index into `fields`.
    pub by_name: HashMap<String, usize, BuildHasherDefault<Fnv>>,
    /// A message's fields by ID: the index into `fields`, or `None` for an unknown ID.
    pub by_id: Vec<Option<usize>>,
}

pub struct Schema {
    pub definitions: Vec<Definition>,
    recent: RecentNames,
}

const NATIVE: [Type; 8] = [
    Type::Bool,
    Type::Byte,
    Type::Int,
    Type::Uint,
    Type::Float,
    Type::String,
    Type::Int64,
    Type::Uint64,
];

impl Schema {
    /// Reads the binary schema format that `decodeBinarySchema` reads.
    pub fn decode(bytes: &[u8]) -> ReadResult<Schema> {
        let mut reader = Reader::new(bytes);
        let count = reader.var_uint()? as usize;
        let mut raw = Vec::with_capacity(count.min(4096));
        for _ in 0..count {
            let name = String::from_utf8_lossy(reader.string()?).into_owned();
            let kind = match reader.byte()? {
                0 => Kind::Enum,
                1 => Kind::Struct,
                2 => Kind::Message,
                other => return Err(format!("Invalid definition kind {other}")),
            };
            let field_count = reader.var_uint()? as usize;
            let mut fields = Vec::with_capacity(field_count.min(4096));
            for _ in 0..field_count {
                let name = String::from_utf8_lossy(reader.string()?).into_owned();
                let ty = reader.var_int()?;
                let is_array = reader.byte()? & 1 != 0;
                let id = reader.var_uint()?;
                fields.push((name, ty, is_array, id));
            }
            raw.push((name, kind, fields));
        }
        let definition_count = raw.len();
        let mut definitions = Vec::with_capacity(definition_count);
        for (name, kind, raw_fields) in raw {
            let mut fields = Vec::with_capacity(raw_fields.len());
            for (field_name, ty, is_array, id) in raw_fields {
                let ty = if kind == Kind::Enum {
                    Type::Uint
                } else if ty < 0 {
                    *NATIVE
                        .get(!ty as usize)
                        .ok_or_else(|| format!("Invalid type {ty}"))?
                } else if (ty as usize) < definition_count {
                    Type::Definition(ty as usize)
                } else {
                    return Err(format!("Invalid type {ty}"));
                };
                fields.push(Field {
                    name: field_name,
                    ty,
                    is_array,
                    id,
                });
            }
            let mut by_id = Vec::new();
            if kind == Kind::Message {
                let largest = fields.iter().map(|field| field.id).max().unwrap_or(0) as usize;
                by_id = vec![None; largest + 1];
                for (index, field) in fields.iter().enumerate() {
                    by_id[field.id as usize] = Some(index);
                }
            }
            let by_name = fields
                .iter()
                .enumerate()
                .map(|(index, field)| (field.name.clone(), index))
                .collect();
            definitions.push(Definition {
                name,
                kind,
                fields,
                by_name,
                by_id,
            });
        }
        Ok(Schema {
            definitions,
            recent: RecentNames::default(),
        })
    }

    /// The index of a definition's field in its fields, by name.
    pub fn field(&self, definition: usize, name: &'static str) -> Option<usize> {
        // A literal's address always holds that literal, so the guess is right.
        if let Some(index) = self.recent.guess(name, definition as u32) {
            return Some(index as usize);
        }
        let index = *self.definitions[definition].by_name.get(name)?;
        self.recent.note(name, definition as u32, index as u32);
        Some(index)
    }

    pub fn find(&self, name: &str) -> Option<usize> {
        self.definitions
            .iter()
            .position(|definition| definition.name == name)
    }
}

/// FNV-1a: field names are short and trusted, and a lookup per field read must be cheap.
#[derive(Default)]
pub struct Fnv(u64);

impl Hasher for Fnv {
    fn finish(&self) -> u64 {
        self.0
    }

    fn write(&mut self, bytes: &[u8]) {
        let mut hash = if self.0 == 0 {
            0xcbf2_9ce4_8422_2325
        } else {
            self.0
        };
        for &byte in bytes {
            hash ^= u64::from(byte);
            hash = hash.wrapping_mul(0x0100_0000_01b3);
        }
        self.0 = hash;
    }
}
