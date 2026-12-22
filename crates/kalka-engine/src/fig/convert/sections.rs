//! The conversion a section at a time, so that what a record leaves unset costs nothing.
//!
//! A layer sets some twenty of a hundred and fifty fields, and the rest come out as they would
//! for a record that says nothing. A section that asks a record for fields it lacks, and gets
//! nothing the record did set, runs just as it does for that empty record. So each section is run
//! once on one, noting what it asks for and what it writes; from then on it runs only for a
//! record with one of those fields, and for any other its noted answer is written.

use super::record::Record;
use crate::json::Json;

/// What the sections do for a layer type's empty record.
#[derive(Default)]
pub struct Blanks {
    /// Per section, the fields it writes.
    written: Vec<Vec<(u32, Box<[u8]>)>>,
    /// Per field of a record, by its place in the schema, a bit for each section that asks for it.
    fields: Vec<u64>,
    /// The same for the keys of Kalka's plugin data.
    plugin_keys: Vec<(&'static str, u64)>,
}

impl Blanks {
    /// Drops the noted fields a reader finds without them being written.
    pub fn retain(&mut self, keep: impl Fn(u32, &[u8]) -> bool) {
        for written in &mut self.written {
            written.retain(|(key, value)| keep(*key, value));
        }
    }

    /// A bit for each section `record` has something for.
    fn to_run(&self, record: &Record) -> u64 {
        let fields = record.present();
        let asked = fields.filter_map(|index| self.fields.get(index));
        let plugin_keys = record.plugin_keys();
        let known =
            plugin_keys.flat_map(|key| self.plugin_keys.iter().filter(move |(k, _)| *k == key));
        asked
            .chain(known.map(|(_, sections)| sections))
            .fold(0, |all, bits| all | bits)
    }

    fn note(&mut self, section: usize, record: &Record, json: &Json, before: usize) {
        let bit = 1 << section;
        let asked = record.take_asked();
        for index in asked.fields {
            if self.fields.len() <= index {
                self.fields.resize(index + 1, 0);
            }
            self.fields[index] |= bit;
        }
        for key in asked.plugin_keys {
            match self.plugin_keys.iter_mut().find(|(known, _)| *known == key) {
                Some((_, sections)) => *sections |= bit,
                None => self.plugin_keys.push((key, bit)),
            }
        }
        let written = json.entries().skip(before);
        self.written
            .push(written.map(|(key, value)| (key, value.into())).collect());
    }
}

enum Mode<'b> {
    /// Runs every section.
    Every,
    /// Runs every section on an empty record, noting what each does.
    Note(&'b mut Blanks),
    /// Runs the sections with a bit in the number.
    Some(&'b Blanks, u64),
}

/// Runs a record's sections, which come in the same order for every record.
pub struct Sections<'b> {
    mode: Mode<'b>,
    next: usize,
}

impl<'b> Sections<'b> {
    pub fn every() -> Self {
        Sections {
            mode: Mode::Every,
            next: 0,
        }
    }

    /// For `Record::empty`.
    pub fn note(blanks: &'b mut Blanks) -> Self {
        Sections {
            mode: Mode::Note(blanks),
            next: 0,
        }
    }

    pub fn of(record: &Record, blanks: &'b Blanks) -> Self {
        Sections {
            mode: Mode::Some(blanks, blanks.to_run(record)),
            next: 0,
        }
    }

    /// Runs the next section, or writes what it gives an empty record.
    pub fn write(&mut self, json: &mut Json, record: &Record, section: impl FnOnce(&mut Json)) {
        self.write_with(json, record, true, section);
    }

    /// `write`, for a section that also uses something worked out from the record beforehand:
    /// `blank` says whether that is what an empty record gives.
    pub fn write_with(
        &mut self,
        json: &mut Json,
        record: &Record,
        blank: bool,
        section: impl FnOnce(&mut Json),
    ) {
        let index = self.next;
        self.next += 1;
        match &mut self.mode {
            Mode::Every => section(json),
            Mode::Note(blanks) => {
                let before = json.entries().count();
                record.take_asked();
                section(json);
                blanks.note(index, record, json, before);
            }
            Mode::Some(blanks, run) => {
                if !blank || *run & (1 << index) != 0 {
                    section(json);
                } else {
                    for (key, value) in &blanks.written[index] {
                        json.entry(*key, value);
                    }
                }
            }
        }
    }
}
