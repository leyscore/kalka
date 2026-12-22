//! Copies a few fields of every record of a large Kiwi message into a small one.

use super::buffer::{write_var_uint, ReadResult, Reader};
use super::schema::{Definition, Kind, Schema, Type};

/// What to keep of a message, by the names its schema gives.
pub struct CompactRequest<'a> {
    /// The message's type, such as `Message`.
    pub root: &'a str,
    /// The root's array of records, such as `nodeChanges`.
    pub records: &'a str,
    /// The fields each record keeps; every other field is left out.
    pub keep: &'a [&'a str],
    /// Up to eight groups of field names to look for anywhere inside each record, kept or not,
    /// such as `assetRef`.
    pub watch: &'a [Vec<&'a str>],
    /// Which records to pick; every one with `None`. Picking leaves the root's other fields
    /// out, so the answer holds nothing but the picked records.
    pub only: Option<Only<'a>>,
}

/// Records whose enum field `field` holds one of the members `values`.
#[derive(Clone, Copy)]
pub struct Only<'a> {
    pub field: &'a str,
    pub values: &'a [&'a str],
}

/// [`Only`] by the schema's numbers: the field's position, and the members' values.
struct Pick {
    position: usize,
    values: Vec<u32>,
}

impl Pick {
    fn new(schema: &Schema, record: &Definition, only: &Only) -> ReadResult<Pick> {
        let position = record
            .fields
            .iter()
            .position(|field| field.name == only.field && !field.is_array)
            .ok_or_else(|| format!("{} has no field {}", record.name, only.field))?;
        let members = match record.fields[position].ty {
            Type::Definition(index) if schema.definitions[index].kind == Kind::Enum => {
                &schema.definitions[index].fields
            }
            _ => return Err(format!("{} is not an enum", only.field)),
        };
        let values = members
            .iter()
            .filter(|member| only.values.contains(&member.name.as_str()))
            .map(|member| member.id)
            .collect();
        Ok(Pick { position, values })
    }
}

pub struct Compacted {
    /// A message of the same schema: every root field as it was, unless records were picked, and
    /// each record with only the kept fields, their bytes unchanged.
    pub message: Vec<u8>,
    /// Where each record of the answer starts in the original message, to read it whole from there.
    pub starts: Vec<u32>,
    /// Per record of the answer, one bit per watched group: whether the record holds one of its
    /// fields.
    pub watched: Vec<u8>,
}

/// What skipping needs to know about the schema, computed once per call.
struct Plan<'s> {
    schema: &'s Schema,
    /// Per definition and field index: the bits of the groups that name the field.
    watched: Vec<Vec<u8>>,
    /// Per definition: the bits any value of it can set, so the rest are skipped without looking.
    reaches: Vec<u8>,
}

impl<'s> Plan<'s> {
    fn new(schema: &'s Schema, watch: &[Vec<&str>]) -> Self {
        let watched: Vec<Vec<u8>> = schema
            .definitions
            .iter()
            .map(|definition| {
                definition
                    .fields
                    .iter()
                    .map(|field| {
                        let named = |group: &Vec<&str>| {
                            definition.kind != Kind::Enum && group.contains(&field.name.as_str())
                        };
                        (0..).zip(watch).fold(0, |bits, (bit, group)| {
                            bits | (u8::from(named(group)) << bit)
                        })
                    })
                    .collect()
            })
            .collect();
        // A definition reaches what its fields are, and what their own definitions reach.
        let mut reaches: Vec<u8> = watched
            .iter()
            .map(|fields| fields.iter().fold(0, |bits, field| bits | field))
            .collect();
        loop {
            let mut changed = false;
            for (index, definition) in schema.definitions.iter().enumerate() {
                if definition.kind == Kind::Enum {
                    continue;
                }
                let reached = definition
                    .fields
                    .iter()
                    .fold(reaches[index], |bits, field| match field.ty {
                        Type::Definition(target) => bits | reaches[target],
                        _ => bits,
                    });
                if reached != reaches[index] {
                    reaches[index] = reached;
                    changed = true;
                }
            }
            if !changed {
                break;
            }
        }
        Plan {
            schema,
            watched,
            reaches,
        }
    }

    fn skip_value(&self, ty: Type, reader: &mut Reader, seen: &mut u8) -> ReadResult<()> {
        match ty {
            Type::Bool | Type::Byte => reader.skip(1),
            Type::Int | Type::Uint => reader.var_uint().map(drop),
            Type::Float => reader.skip_var_float(),
            Type::String => reader.string().map(drop),
            Type::Int64 | Type::Uint64 => reader.skip_var_uint64(),
            Type::Definition(index) => self.skip_definition(index, reader, seen),
        }
    }

    fn skip_definition(&self, index: usize, reader: &mut Reader, seen: &mut u8) -> ReadResult<()> {
        let definition = &self.schema.definitions[index];
        // Once everything below is found, nothing there can change the answer.
        let look = self.reaches[index] & !*seen != 0;
        match definition.kind {
            Kind::Enum => reader.var_uint().map(drop),
            Kind::Struct => {
                for (position, field) in definition.fields.iter().enumerate() {
                    if look {
                        *seen |= self.watched[index][position];
                    }
                    self.skip_field(field.ty, field.is_array, reader, seen)?;
                }
                Ok(())
            }
            Kind::Message => loop {
                let id = reader.var_uint()?;
                if id == 0 {
                    return Ok(());
                }
                let position = message_field(&definition.by_id, id)?;
                if look {
                    *seen |= self.watched[index][position];
                }
                let field = &definition.fields[position];
                self.skip_field(field.ty, field.is_array, reader, seen)?;
            },
        }
    }

    fn skip_field(
        &self,
        ty: Type,
        is_array: bool,
        reader: &mut Reader,
        seen: &mut u8,
    ) -> ReadResult<()> {
        if !is_array {
            return self.skip_value(ty, reader, seen);
        }
        let length = reader.var_uint()? as usize;
        if ty == Type::Byte {
            return reader.skip(length);
        }
        for _ in 0..length {
            self.skip_value(ty, reader, seen)?;
        }
        Ok(())
    }
}

fn message_field(by_id: &[Option<usize>], id: u32) -> ReadResult<usize> {
    by_id
        .get(id as usize)
        .copied()
        .flatten()
        .ok_or_else(|| "Attempted to parse invalid message".to_string())
}

fn definition_of(schema: &Schema, name: &str, kind: Kind) -> ReadResult<usize> {
    let index = schema
        .find(name)
        .ok_or_else(|| format!("No type {name} in the schema"))?;
    if schema.definitions[index].kind != kind {
        return Err(format!("{name} is not a {kind:?}"));
    }
    Ok(index)
}

/// Copies `request.keep` of every record of `message` into a new message; see [`Compacted`].
pub fn compact(schema: &Schema, message: &[u8], request: &CompactRequest) -> ReadResult<Compacted> {
    let plan = Plan::new(schema, request.watch);
    let root_index = definition_of(schema, request.root, Kind::Message)?;
    let root = &schema.definitions[root_index];
    let records_position = root
        .fields
        .iter()
        .position(|field| field.name == request.records && field.is_array)
        .ok_or_else(|| format!("{} has no array {}", request.root, request.records))?;
    let record_index = match root.fields[records_position].ty {
        Type::Definition(index) if schema.definitions[index].kind == Kind::Message => index,
        _ => return Err(format!("{} does not hold messages", request.records)),
    };
    let record = &schema.definitions[record_index];
    let kept: Vec<bool> = record
        .fields
        .iter()
        .map(|field| request.keep.contains(&field.name.as_str()))
        .collect();
    let pick = request
        .only
        .as_ref()
        .map(|only| Pick::new(schema, record, only))
        .transpose()?;

    let mut reader = Reader::new(message);
    let mut out = Vec::with_capacity(message.len() / 8);
    let mut starts = Vec::new();
    let mut watched = Vec::new();
    let mut ignored = 0;
    loop {
        let field_start = reader.pos;
        let id = reader.var_uint()?;
        if id == 0 {
            out.push(0);
            break;
        }
        let position = message_field(&root.by_id, id)?;
        let field = &root.fields[position];
        if position != records_position {
            plan.skip_field(field.ty, field.is_array, &mut reader, &mut ignored)?;
            if pick.is_none() {
                out.extend_from_slice(&message[field_start..reader.pos]);
            }
            continue;
        }
        if !starts.is_empty() {
            return Err(format!("{} appears twice", request.records));
        }
        let count = reader.var_uint()?;
        if pick.is_none() {
            write_var_uint(&mut out, id);
            write_var_uint(&mut out, count);
            starts.reserve(count as usize);
            watched.reserve(count as usize);
        }
        for _ in 0..count {
            let start = reader.pos;
            let out_start = out.len();
            let mut picked = pick.is_none();
            let mut seen = 0;
            loop {
                let kept_start = reader.pos;
                let id = reader.var_uint()?;
                if id == 0 {
                    out.push(0);
                    break;
                }
                let position = message_field(&record.by_id, id)?;
                seen |= plan.watched[record_index][position];
                let field = &record.fields[position];
                if let Some(pick) = pick.as_ref().filter(|pick| pick.position == position) {
                    let value = Reader::new(&message[reader.pos..]).var_uint()?;
                    picked = pick.values.contains(&value);
                }
                plan.skip_field(field.ty, field.is_array, &mut reader, &mut seen)?;
                if kept[position] {
                    out.extend_from_slice(&message[kept_start..reader.pos]);
                }
            }
            if !picked {
                out.truncate(out_start);
                continue;
            }
            starts.push(u32::try_from(start).map_err(|_| "Message over 4 GiB".to_string())?);
            watched.push(seen);
        }
        if pick.is_some() {
            // Only now is the count known; nothing after the records is wanted.
            let mut head = Vec::new();
            write_var_uint(&mut head, id);
            write_var_uint(&mut head, starts.len() as u32);
            out.splice(0..0, head);
            out.push(0);
            break;
        }
    }
    Ok(Compacted {
        message: out,
        starts,
        watched,
    })
}

#[cfg(test)]
mod tests {
    use super::super::buffer::write_var_uint;
    use super::*;

    fn string(out: &mut Vec<u8>, value: &str) {
        out.extend_from_slice(value.as_bytes());
        out.push(0);
    }

    fn var_int(out: &mut Vec<u8>, value: i32) {
        write_var_uint(out, ((value << 1) ^ (value >> 31)) as u32);
    }

    /// `(name, kind, [(field, type, is_array, id)])`, types as the binary format numbers them.
    type RawDefinition<'a> = (&'a str, u8, &'a [(&'a str, i32, bool, u32)]);

    fn schema_bytes(definitions: &[RawDefinition]) -> Vec<u8> {
        let mut out = Vec::new();
        write_var_uint(&mut out, definitions.len() as u32);
        for (name, kind, fields) in definitions {
            string(&mut out, name);
            out.push(*kind);
            write_var_uint(&mut out, fields.len() as u32);
            for (field, ty, is_array, id) in *fields {
                string(&mut out, field);
                var_int(&mut out, *ty);
                out.push(u8::from(*is_array));
                write_var_uint(&mut out, *id);
            }
        }
        out
    }

    const BOOL: i32 = !0;
    const BYTE: i32 = !1;
    const UINT: i32 = !3;
    const FLOAT: i32 = !4;
    const STRING: i32 = !5;
    const INT64: i32 = !6;

    fn sample_schema() -> Schema {
        Schema::decode(&schema_bytes(&[
            ("Kind", 0, &[("A", 0, false, 0), ("B", 0, false, 1)]),
            (
                "GUID",
                1,
                &[("sessionID", UINT, false, 0), ("localID", UINT, false, 0)],
            ),
            ("Ref", 2, &[("key", STRING, false, 1)]),
            (
                "Child",
                2,
                &[("assetRef", 2, false, 1), ("x", STRING, false, 2)],
            ),
            (
                "Node",
                2,
                &[
                    ("guid", 1, false, 1),
                    ("name", STRING, false, 2),
                    ("kids", 3, true, 3),
                    ("blob", BYTE, true, 4),
                    ("f", FLOAT, false, 5),
                    ("big", INT64, false, 6),
                    ("kind", 0, false, 7),
                    ("on", BOOL, false, 8),
                ],
            ),
            (
                "Root",
                2,
                &[
                    ("type", UINT, false, 1),
                    ("nodes", 4, true, 2),
                    ("tail", BYTE, true, 3),
                ],
            ),
        ]))
        .unwrap()
    }

    /// A node with every kind of field; `with_ref` puts an `assetRef` in its child.
    fn node(out: &mut Vec<u8>, session: u32, name: &str, with_ref: bool) -> (usize, Vec<u8>) {
        let start = out.len();
        let mut kept = Vec::new();
        // guid
        let field = out.len();
        write_var_uint(out, 1);
        write_var_uint(out, session);
        write_var_uint(out, 300);
        kept.extend_from_slice(&out[field..]);
        // kids
        write_var_uint(out, 3);
        write_var_uint(out, 1);
        if with_ref {
            write_var_uint(out, 1);
            write_var_uint(out, 1);
            string(out, "lib");
            write_var_uint(out, 0);
        }
        write_var_uint(out, 2);
        string(out, "child");
        write_var_uint(out, 0);
        // blob, float, int64, enum, bool
        write_var_uint(out, 4);
        write_var_uint(out, 3);
        out.extend_from_slice(&[0, 1, 2]);
        write_var_uint(out, 5);
        out.extend_from_slice(&[1, 2, 3, 4]);
        write_var_uint(out, 6);
        out.extend_from_slice(&[0xff; 8]);
        out.push(1);
        write_var_uint(out, 7);
        write_var_uint(out, 1);
        write_var_uint(out, 8);
        out.push(1);
        // name, kept, after skipped fields
        let field = out.len();
        write_var_uint(out, 2);
        string(out, name);
        kept.extend_from_slice(&out[field..]);
        write_var_uint(out, 0);
        kept.push(0);
        (start, kept)
    }

    #[test]
    fn keeps_named_fields_and_notes_where_records_start() {
        let schema = sample_schema();
        let mut message = Vec::new();
        write_var_uint(&mut message, 1);
        write_var_uint(&mut message, 7);
        write_var_uint(&mut message, 2);
        write_var_uint(&mut message, 2);
        let (first, first_kept) = node(&mut message, 1, "one", false);
        let (second, second_kept) = node(&mut message, 2, "two", true);
        write_var_uint(&mut message, 3);
        write_var_uint(&mut message, 2);
        message.extend_from_slice(&[9, 9]);
        write_var_uint(&mut message, 0);

        let compacted = compact(
            &schema,
            &message,
            &CompactRequest {
                root: "Root",
                records: "nodes",
                keep: &["guid", "name"],
                watch: &[vec!["assetRef"], vec!["big", "missing"]],
                only: None,
            },
        )
        .unwrap();

        let mut expected = vec![1, 7, 2, 2];
        expected.extend_from_slice(&first_kept);
        expected.extend_from_slice(&second_kept);
        expected.extend_from_slice(&[3, 2, 9, 9, 0]);
        assert_eq!(compacted.message, expected);
        assert_eq!(compacted.starts, vec![first as u32, second as u32]);
        assert_eq!(compacted.watched, vec![0b10, 0b11]);
    }

    #[test]
    fn picks_records_by_an_enum_member() {
        let schema = sample_schema();
        let mut message = vec![1, 7, 2, 3];
        node(&mut message, 1, "one", false);
        // The second record is of the other kind, the third of none.
        message.extend_from_slice(&[7, 0, 0]);
        let other = message.len() - 3;
        message.push(0);
        message.extend_from_slice(&[3, 1, 9, 0]);
        let pick = |values: &'static [&'static str]| {
            compact(
                &schema,
                &message,
                &CompactRequest {
                    root: "Root",
                    records: "nodes",
                    keep: &["kind"],
                    watch: &[],
                    only: Some(Only {
                        field: "kind",
                        values,
                    }),
                },
            )
            .unwrap()
        };

        let picked = pick(&["A"]);
        assert_eq!(picked.message, vec![2, 1, 7, 0, 0, 0]);
        assert_eq!(picked.starts, vec![other as u32]);
        assert_eq!(pick(&["A", "B"]).starts, vec![4, other as u32]);
        assert_eq!(pick(&[]).message, vec![2, 0, 0]);
    }

    #[test]
    fn refuses_what_it_cannot_read() {
        let schema = sample_schema();
        let request = CompactRequest {
            root: "Root",
            records: "nodes",
            keep: &["name"],
            watch: &[],
            only: None,
        };
        // A field ID the schema does not have.
        assert!(compact(&schema, &[9, 0], &request).is_err());
        // A message cut short.
        assert!(compact(&schema, &[2, 1, 2], &request).is_err());
        // A root that is not a message, and records that are not an array of messages.
        let wrong_root = CompactRequest {
            root: "GUID",
            ..request
        };
        assert!(compact(&schema, &[0], &wrong_root).is_err());
        let wrong_records = CompactRequest {
            records: "tail",
            ..request
        };
        assert!(compact(&schema, &[0], &wrong_records).is_err());
        // A field to pick by that is not an enum.
        let wrong_pick = CompactRequest {
            only: Some(Only {
                field: "name",
                values: &[],
            }),
            ..request
        };
        assert!(compact(&schema, &[0], &wrong_pick).is_err());
    }
}
