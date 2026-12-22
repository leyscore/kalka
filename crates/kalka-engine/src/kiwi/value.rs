//! Kiwi values read in place: a value is a position in the message, decoded only when a field
//! of it is asked for. A record is scanned once to find where its fields start; a field nobody
//! reads costs only that skip, and nothing is copied or allocated for it.

use super::buffer::{ReadResult, Reader};
use super::schema::{Kind, Schema, Type};

/// A value of one field: one value of its type, or an array of them.
#[derive(Clone, Copy)]
pub struct Value<'a> {
    schema: &'a Schema,
    ty: Type,
    is_array: bool,
    data: &'a [u8],
    pos: usize,
}

/// A struct or message with where each of its present fields starts.
pub struct Object<'a> {
    schema: &'a Schema,
    definition: usize,
    /// Present fields: the index into the definition's fields, and the value's position.
    fields: Vec<(u16, u32)>,
    /// For each of the definition's fields, its value's position, or `ABSENT`: one lookup per
    /// field read, where a record reads dozens of fields.
    slots: Vec<u32>,
    data: &'a [u8],
}

impl<'a> Value<'a> {
    /// The value of definition `root` that starts `data`.
    pub fn root(schema: &'a Schema, root: usize, data: &'a [u8]) -> Self {
        Value {
            schema,
            ty: Type::Definition(root),
            is_array: false,
            data,
            pos: 0,
        }
    }

    /// The value of definition `definition` that starts at `pos` in `data`.
    pub fn at(schema: &'a Schema, definition: usize, data: &'a [u8], pos: usize) -> Self {
        Value {
            pos,
            ..Value::root(schema, definition, data)
        }
    }

    fn reader(&self) -> Reader<'a> {
        Reader {
            data: self.data,
            pos: self.pos,
        }
    }

    /// A number, as JavaScript reads `byte`, `int`, `uint` and `float`.
    pub fn number(&self) -> Option<f64> {
        if self.is_array {
            return None;
        }
        let mut reader = self.reader();
        match self.ty {
            Type::Byte => reader.byte().ok().map(f64::from),
            Type::Int => reader.var_int().ok().map(f64::from),
            Type::Uint => reader.var_uint().ok().map(f64::from),
            Type::Float => reader.var_float().ok().map(f64::from),
            _ => None,
        }
    }

    /// A 64-bit integer, which JavaScript reads as a `bigint`.
    pub fn big_int(&self) -> Option<i128> {
        if self.is_array {
            return None;
        }
        let mut reader = self.reader();
        match self.ty {
            Type::Uint64 => reader.var_uint64().ok().map(i128::from),
            Type::Int64 => {
                let value = reader.var_uint64().ok()?;
                let half = i128::from(value >> 1);
                Some(if value & 1 != 0 { !half } else { half })
            }
            _ => None,
        }
    }

    pub fn boolean(&self) -> Option<bool> {
        if self.is_array || self.ty != Type::Bool {
            return None;
        }
        self.reader().byte().ok().map(|byte| byte != 0)
    }

    /// Whether the value is an enum the schema does not name, which JavaScript reads as unset.
    pub fn is_unknown_enum(&self) -> bool {
        self.enum_name() == Some(None)
    }

    /// An enum's name: `Some(None)` for a value the schema does not name, `None` for another type.
    fn enum_name(&self) -> Option<Option<&'a str>> {
        let Type::Definition(index) = self.ty else {
            return None;
        };
        let definition = &self.schema.definitions[index];
        if self.is_array || definition.kind != Kind::Enum {
            return None;
        }
        let value = self.reader().var_uint().ok()?;
        Some(
            definition
                .fields
                .iter()
                .find(|field| field.id == value)
                .map(|field| field.name.as_str()),
        )
    }

    /// A string, or an enum's name: JavaScript sees both as strings. A string's leading byte
    /// order mark is dropped, as JavaScript's `TextDecoder` drops it.
    pub fn text(&self) -> Option<&'a str> {
        if self.is_array {
            return None;
        }
        match self.ty {
            Type::String => std::str::from_utf8(self.reader().string().ok()?)
                .ok()
                .map(|text| text.strip_prefix('\u{feff}').unwrap_or(text)),
            Type::Definition(_) => self.enum_name().flatten(),
            _ => None,
        }
    }

    /// Whether the value is a string, valid or not, as JavaScript would type it.
    pub fn is_string(&self) -> bool {
        !self.is_array && self.ty == Type::String
    }

    /// A `byte[]` field's bytes.
    pub fn bytes(&self) -> Option<&'a [u8]> {
        if !self.is_array || self.ty != Type::Byte {
            return None;
        }
        let mut reader = self.reader();
        let length = reader.var_uint().ok()? as usize;
        reader.data.get(reader.pos..reader.pos.checked_add(length)?)
    }

    /// A struct or message, scanned for its fields.
    pub fn object(&self) -> Option<Object<'a>> {
        let Type::Definition(index) = self.ty else {
            return None;
        };
        if self.is_array || self.schema.definitions[index].kind == Kind::Enum {
            return None;
        }
        Object::scan(self.schema, index, self.data, self.pos).ok()
    }

    /// Whether the value is a struct or message.
    pub fn is_object(&self) -> bool {
        matches!(self.ty, Type::Definition(index)
            if !self.is_array && self.schema.definitions[index].kind != Kind::Enum)
    }

    /// A field of a struct or message.
    pub fn get(&self, name: &'static str) -> Option<Value<'a>> {
        self.object()?.get(name)
    }

    /// A field of a message, read up to it and no further: for a large root whose fields
    /// after it are not needed. A message that repeats the field answers with the first.
    pub fn find(&self, name: &'static str) -> Option<Value<'a>> {
        let Type::Definition(index) = self.ty else {
            return None;
        };
        let definition = &self.schema.definitions[index];
        if self.is_array || definition.kind != Kind::Message {
            return self.get(name);
        }
        let wanted = *definition.by_name.get(name)?;
        let mut reader = self.reader();
        loop {
            let id = reader.var_uint().ok()? as usize;
            if id == 0 {
                return None;
            }
            let position = definition.by_id.get(id).copied().flatten()?;
            let field = &definition.fields[position];
            if position == wanted {
                return Some(Value {
                    schema: self.schema,
                    ty: field.ty,
                    is_array: field.is_array,
                    data: self.data,
                    pos: reader.pos,
                });
            }
            skip_field(self.schema, field.ty, field.is_array, &mut reader).ok()?;
        }
    }

    /// An array's items, other than a `byte[]`'s.
    pub fn items(&self) -> Option<Items<'a>> {
        if !self.is_array || self.ty == Type::Byte {
            return None;
        }
        let mut reader = self.reader();
        let remaining = reader.var_uint().ok()? as usize;
        Some(Items {
            schema: self.schema,
            ty: self.ty,
            reader,
            remaining,
        })
    }

    /// An array of structs or messages, each scanned once for its fields as it is reached.
    pub fn objects(&self) -> Option<Objects<'a>> {
        let Type::Definition(definition) = self.ty else {
            return None;
        };
        if self.schema.definitions[definition].kind == Kind::Enum {
            return None;
        }
        let items = self.items()?;
        Some(Objects { definition, items })
    }

    /// Whether the value is an array, `byte[]` included.
    pub fn is_array(&self) -> bool {
        self.is_array
    }

    /// The type's kind, for writing the value as JavaScript decodes it.
    pub fn shape(&self) -> Shape<'a> {
        if self.is_array {
            return if self.ty == Type::Byte {
                Shape::Bytes(self.bytes().unwrap_or_default())
            } else {
                Shape::Array
            };
        }
        match self.ty {
            Type::Bool => Shape::Bool(self.boolean().unwrap_or(false)),
            Type::Byte | Type::Int | Type::Uint | Type::Float => {
                Shape::Number(self.number().unwrap_or(f64::NAN))
            }
            Type::Int64 | Type::Uint64 => Shape::BigInt(self.big_int().unwrap_or(0)),
            Type::String => Shape::String(self.text().unwrap_or_default()),
            Type::Definition(_) => match self.enum_name() {
                Some(name) => Shape::Enum(name),
                None => Shape::Object,
            },
        }
    }
}

/// What a value is, for code that walks any value.
pub enum Shape<'a> {
    Bool(bool),
    Number(f64),
    BigInt(i128),
    String(&'a str),
    Enum(Option<&'a str>),
    Bytes(&'a [u8]),
    Array,
    Object,
}

/// The items of an array, decoded as they are reached.
pub struct Items<'a> {
    schema: &'a Schema,
    ty: Type,
    reader: Reader<'a>,
    remaining: usize,
}

impl<'a> Iterator for Items<'a> {
    type Item = Value<'a>;

    fn next(&mut self) -> Option<Value<'a>> {
        if self.remaining == 0 {
            return None;
        }
        self.remaining -= 1;
        let value = Value {
            schema: self.schema,
            ty: self.ty,
            is_array: false,
            data: self.reader.data,
            pos: self.reader.pos,
        };
        if skip_value(self.schema, self.ty, &mut self.reader).is_err() {
            self.remaining = 0;
        }
        Some(value)
    }
}

const ABSENT: u32 = u32::MAX;

/// Each field's position by its index; a repeated field keeps its last value, as JavaScript's
/// decoder does.
fn slots_of(count: usize, fields: &[(u16, u32)]) -> Vec<u32> {
    let mut slots = vec![ABSENT; count];
    for &(index, pos) in fields {
        slots[index as usize] = pos;
    }
    slots
}

/// The structs or messages of an array, from `Value::objects`. A malformed one ends it with
/// an error.
pub struct Objects<'a> {
    definition: usize,
    items: Items<'a>,
}

impl Objects<'_> {
    /// Passes over the next `count` items without reading their fields.
    pub fn skip_unread(&mut self, count: usize) {
        for _ in 0..count {
            if self.items.next().is_none() {
                return;
            }
        }
    }
}

impl<'a> Iterator for Objects<'a> {
    type Item = ReadResult<Object<'a>>;

    fn next(&mut self) -> Option<ReadResult<Object<'a>>> {
        let items = &mut self.items;
        if items.remaining == 0 {
            return None;
        }
        items.remaining -= 1;
        let data = items.reader.data;
        match scan_fields(items.schema, self.definition, &mut items.reader) {
            Ok(fields) => Some(Ok(Object {
                schema: items.schema,
                definition: self.definition,
                slots: slots_of(
                    items.schema.definitions[self.definition].fields.len(),
                    &fields,
                ),
                fields,
                data,
            })),
            Err(error) => {
                items.remaining = 0;
                Some(Err(error))
            }
        }
    }
}

impl<'a> Object<'a> {
    fn scan(schema: &'a Schema, definition: usize, data: &'a [u8], pos: usize) -> ReadResult<Self> {
        let mut reader = Reader { data, pos };
        let fields = scan_fields(schema, definition, &mut reader)?;
        Ok(Object {
            schema,
            definition,
            slots: slots_of(schema.definitions[definition].fields.len(), &fields),
            fields,
            data,
        })
    }

    /// An object with every field unset.
    pub fn empty(schema: &'a Schema, definition: usize) -> Self {
        Object {
            schema,
            definition,
            slots: slots_of(schema.definitions[definition].fields.len(), &[]),
            fields: Vec::new(),
            data: &[],
        }
    }

    /// The place in the schema of the field with this name.
    pub fn place(&self, name: &'static str) -> Option<usize> {
        self.schema.field(self.definition, name)
    }

    /// The places in the schema of the present fields.
    pub fn present(&self) -> impl Iterator<Item = usize> + '_ {
        self.fields.iter().map(|&(index, _)| usize::from(index))
    }

    /// A present field by name.
    pub fn get(&self, name: &'static str) -> Option<Value<'a>> {
        let definition = &self.schema.definitions[self.definition];
        let index = self.schema.field(self.definition, name)?;
        let pos = self.slots[index];
        if pos == ABSENT {
            return None;
        }
        let field = &definition.fields[index];
        Some(Value {
            schema: self.schema,
            ty: field.ty,
            is_array: field.is_array,
            data: self.data,
            pos: pos as usize,
        })
    }

    /// The present fields with their names, in the order they came.
    pub fn entries(&self) -> impl Iterator<Item = (&'a str, Value<'a>)> + '_ {
        let definition = &self.schema.definitions[self.definition];
        self.fields.iter().map(move |&(index, pos)| {
            let field = &definition.fields[index as usize];
            (
                field.name.as_str(),
                Value {
                    schema: self.schema,
                    ty: field.ty,
                    is_array: field.is_array,
                    data: self.data,
                    pos: pos as usize,
                },
            )
        })
    }
}

/// Where each present field of a struct or message starts; leaves the reader after it.
fn scan_fields(
    schema: &Schema,
    definition: usize,
    reader: &mut Reader,
) -> ReadResult<Vec<(u16, u32)>> {
    let definition_ref = &schema.definitions[definition];
    let mut fields = Vec::new();
    match definition_ref.kind {
        Kind::Struct => {
            for (index, field) in definition_ref.fields.iter().enumerate() {
                fields.push((index as u16, reader.pos as u32));
                skip_field(schema, field.ty, field.is_array, reader)?;
            }
        }
        Kind::Message => loop {
            let id = reader.var_uint()? as usize;
            if id == 0 {
                break;
            }
            let index = definition_ref
                .by_id
                .get(id)
                .copied()
                .flatten()
                .ok_or_else(|| format!("Unknown field {id} in {}", definition_ref.name))?;
            fields.push((index as u16, reader.pos as u32));
            let field = &definition_ref.fields[index];
            skip_field(schema, field.ty, field.is_array, reader)?;
        },
        Kind::Enum => return Err("An enum has no fields".to_string()),
    }
    Ok(fields)
}

fn skip_field(schema: &Schema, ty: Type, is_array: bool, reader: &mut Reader) -> ReadResult<()> {
    if !is_array {
        return skip_value(schema, ty, reader);
    }
    let length = reader.var_uint()? as usize;
    if ty == Type::Byte {
        return reader.skip(length);
    }
    for _ in 0..length {
        skip_value(schema, ty, reader)?;
    }
    Ok(())
}

fn skip_value(schema: &Schema, ty: Type, reader: &mut Reader) -> ReadResult<()> {
    match ty {
        Type::Bool | Type::Byte => reader.skip(1),
        Type::Int | Type::Uint => reader.var_uint().map(drop),
        Type::Float => reader.skip_var_float(),
        Type::String => reader.string().map(drop),
        Type::Int64 | Type::Uint64 => reader.skip_var_uint64(),
        Type::Definition(index) => {
            let definition = &schema.definitions[index];
            match definition.kind {
                Kind::Enum => reader.var_uint().map(drop),
                Kind::Struct => {
                    for field in &definition.fields {
                        skip_field(schema, field.ty, field.is_array, reader)?;
                    }
                    Ok(())
                }
                Kind::Message => {
                    loop {
                        let id = reader.var_uint()? as usize;
                        if id == 0 {
                            return Ok(());
                        }
                        let index =
                            definition.by_id.get(id).copied().flatten().ok_or_else(|| {
                                format!("Unknown field {id} in {}", definition.name)
                            })?;
                        let field = &definition.fields[index];
                        skip_field(schema, field.ty, field.is_array, reader)?;
                    }
                }
            }
        }
    }
}
