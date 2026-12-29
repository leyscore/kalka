// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What agents see and take of the libraries.
use super::{Book, Name, add_pictures};
use crate::Kalka;
use crate::files::Files;
use kalka_doc::{Doc, Id};
use kalka_parts::library::{self, Asset, Info};

/// The most components one answer names.
const MOST: usize = 80;

/// A version that lends, away from the shelf for that moment.
pub(crate) struct Lender(Name, Book);
impl Lender {
    /// The document has the component once this is done.
    pub fn lend(&self, d: &mut Doc, files: &Files, key: &str) -> Option<Id> {
        let new = library::borrow(d, &self.1.version, key)?;
        add_pictures(files, &self.1.version);
        Some(new)
    }
}

impl Kalka {
    /// The components whose name or note has these words. `None` until the libraries are read.
    pub(crate) fn lent(&mut self, query: &str) -> Option<String> {
        let wake = self.waker();
        let b = &mut self.parts.books;
        if b.shelf.is_none() {
            b.list(&wake);
            return None;
        }
        let low = query.to_lowercase();
        let words: Vec<&str> = low.split_whitespace().collect();
        let found = |i: &Info, a: &Asset| {
            let all = format!("{} {} {}", i.name, a.name, a.note).to_lowercase();
            words.iter().all(|w| all.contains(w))
        };
        let line = |i: &Info, a: &Asset| format!("- {} (library {}){}{}", a.name, i.name, if a.note.is_empty() { "" } else { ": " }, a.note);
        let all: Vec<String> = b.latest().flat_map(|i| i.assets.iter().filter(|a| found(i, a)).map(|a| line(i, a)).collect::<Vec<_>>()).collect();
        Some(match all.len() {
            0 if b.latest().next().is_none() => "There is no library on this computer.".into(),
            0 => format!("No component of the libraries matches. They are: {}.", b.latest().map(|i| i.name.as_str()).collect::<Vec<_>>().join(", ")),
            n => format!("add_library_component brings one, by its name:\n{}{}", all[..n.min(MOST)].join("\n"), if n > MOST { format!("\n… and {} others: say more in query.", n - MOST) } else { String::new() }),
        })
    }
    /// The version that has a component of this name, and its key there. `None` until it is read.
    pub(crate) fn lends(&mut self, name: &str, library: &str) -> Option<Result<(Lender, String), String>> {
        let wake = self.waker();
        let b = &mut self.parts.books;
        if b.shelf.is_none() {
            b.list(&wake);
            return None;
        }
        let same = |a: &str, b: &str| a.to_lowercase() == b.to_lowercase();
        let all: Vec<(String, String, String, String)> = b.latest().filter(|i| library.is_empty() || same(&i.name, library)).flat_map(|i| i.assets.iter().filter(|a| same(&a.name, name)).map(|a| (i.library.clone(), i.id.clone(), a.key.clone(), i.name.clone()))).collect();
        let (lib, id, key, _) = match &all[..] {
            [] => return Some(Err(format!("No library has a component {name:?}. find_library_components has their names."))),
            [one] => one,
            many => return Some(Err(format!("Several are called so. Say which library: {}.", many.iter().map(|m| m.3.as_str()).collect::<Vec<_>>().join(", ")))),
        };
        if b.is_lost(lib, id) {
            return Some(Err("This library could not be read.".into()));
        }
        b.want(lib, id, &wake);
        let name = super::name_of(lib, id);
        let book = b.open.get_mut(&name)?.take()?;
        Some(Ok((Lender(name, book), key.clone())))
    }
    pub(crate) fn has_back(&mut self, l: Lender) {
        self.parts.books.open.insert(l.0, Some(l.1));
    }
}
