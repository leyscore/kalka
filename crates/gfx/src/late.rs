// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Fonts that come while the app runs, where the computer gives none: a page of a browser. A letter that no font has is
//! asked for with [`wanted`], and leaves its place empty until [`came`] and [`answered`].
use skrifa::{FontRef, MetadataProvider};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::{Mutex, MutexGuard, PoisonError};

#[derive(Default)]
struct Late {
    fonts: Vec<&'static [u8]>,
    awaited: HashSet<char>,
    /// Those of `awaited` nobody has read yet.
    fresh: Vec<char>,
    refused: HashSet<char>,
}
static LATE: Mutex<Option<Late>> = Mutex::new(None);
static ON: AtomicBool = AtomicBool::new(false);
static TURN: AtomicUsize = AtomicUsize::new(0);

fn late() -> MutexGuard<'static, Option<Late>> {
    LATE.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Fonts can be asked for from now on.
pub fn may_come() {
    ON.store(true, Relaxed)
}
/// The letters missing since the last time.
pub fn wanted() -> Vec<char> {
    late().as_mut().map_or(vec![], |l| std::mem::take(&mut l.fresh))
}
/// A font for the interface: the next frame looks in it.
pub fn came(font: &'static [u8]) {
    late().get_or_insert_default().fonts.push(font);
    TURN.fetch_add(1, Relaxed);
}
/// Nothing more comes for these: those that no font has get the box of a missing letter.
pub fn answered(letters: impl IntoIterator<Item = char>) {
    let mut l = late();
    let l = l.get_or_insert_default();
    for c in letters {
        l.awaited.remove(&c);
        if !l.fonts.iter().any(|f| has(f, c)) {
            l.refused.insert(c);
        }
    }
    TURN.fetch_add(1, Relaxed);
}

pub(crate) fn has(font: &[u8], c: char) -> bool {
    FontRef::new(font).is_ok_and(|f| f.charmap().map(c).is_some_and(|g| g.to_u32() != 0))
}
/// Changes when an answer came.
pub(crate) fn turn() -> usize {
    TURN.load(Relaxed)
}
/// The fonts that came, after the `from` first ones.
pub(crate) fn fonts(from: usize) -> Vec<&'static [u8]> {
    late().as_ref().and_then(|l| l.fonts.get(from..)).map_or(vec![], <[_]>::to_vec)
}
/// Asks for a letter no font has.
pub(crate) fn miss(c: char) {
    if !ON.load(Relaxed) {
        return;
    }
    let mut l = late();
    let l = l.get_or_insert_default();
    if !l.refused.contains(&c) && l.awaited.insert(c) {
        l.fresh.push(c)
    }
}
/// Whether it may still come.
pub(crate) fn awaits(c: char) -> bool {
    ON.load(Relaxed) && late().as_ref().is_some_and(|l| l.awaited.contains(&c))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Face, Text, Type};
    #[test]
    fn a_letter_waits_for_its_font() {
        // Not letters of any script: no computer has them.
        let (c, never) = ('\u{3fff0}', '\u{3fff1}');
        let line = |t: &mut Text, c: char| t.words(&c.to_string(), Type { size: 20.0, face: Face::Regular }, 0.0).width;
        let mut t = Text::new();
        let boxed = line(&mut t, c);
        may_come();
        let mut t = Text::new();
        line(&mut t, c);
        assert!(awaits(c) && wanted().contains(&c));
        t.next_frame();
        assert_ne!(line(&mut t, c), boxed);
        line(&mut t, never);
        answered([c, never]);
        assert!(t.next_frame() && !awaits(c));
        assert_eq!(line(&mut t, c), boxed);
    }
}
