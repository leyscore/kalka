//! Finding a name's number without hashing it: the code asks for the same few hundred names for
//! every layer, each a literal at one address, so where the name is says which one it is.

use std::cell::Cell;
use std::hash::{BuildHasherDefault, Hasher};

/// How many names it remembers; a name whose place is taken replaces the one there.
const PLACES: usize = 1024;

#[derive(Clone, Copy, Default)]
struct Entry {
    address: usize,
    scope: u32,
    number: u32,
}

/// The numbers last found for names, by the names' addresses. For a name that is no literal what
/// it answers is a guess: another name may be at that address since, so the caller compares them.
pub struct RecentNames {
    entries: Vec<Cell<Entry>>,
}

impl Default for RecentNames {
    fn default() -> Self {
        RecentNames {
            entries: vec![Cell::default(); PLACES],
        }
    }
}

impl RecentNames {
    fn place(&self, name: &str, scope: u32) -> &Cell<Entry> {
        let address = name.as_ptr() as usize;
        let mixed = (address as u32 ^ scope.wrapping_mul(0x9e37_79b9)).wrapping_mul(0x9e37_79b1);
        &self.entries[mixed as usize >> 22]
    }

    /// The number noted for a name at this address in `scope`.
    pub fn guess(&self, name: &str, scope: u32) -> Option<u32> {
        let entry = self.place(name, scope).get();
        (entry.address == name.as_ptr() as usize && entry.scope == scope).then_some(entry.number)
    }

    pub fn note(&self, name: &str, scope: u32, number: u32) {
        self.place(name, scope).set(Entry {
            address: name.as_ptr() as usize,
            scope,
            number,
        });
    }
}

/// FNV-1a: names and ids are short and trusted, and looking one up must be cheap.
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

/// Builds the hasher of a map keyed by names or ids.
pub type NameHash = BuildHasherDefault<Fnv>;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remembers_a_name_in_its_scope() {
        let names = RecentNames::default();
        let name = "fillPaints";
        assert_eq!(names.guess(name, 1), None);
        names.note(name, 1, 7);
        assert_eq!(names.guess(name, 1), Some(7));
        assert_eq!(names.guess(name, 2), None);
    }
}
