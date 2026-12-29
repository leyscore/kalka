//! Fonts that come while the program runs, where the computer gives none: a page of a browser. What no font has is asked
//! for with [`wanted`], and holds its place without a drawing until [`came`] and [`answered`].
use crate::fonts::{describe, unpack, Entry};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::{Mutex, MutexGuard, PoisonError};

#[derive(Default)]
struct Late {
    /// The language each is for, `ja`, and the font.
    fonts: Vec<(String, Entry)>,
    /// What is missing and the language it is written in: all that was, and what nobody has read yet.
    asked: HashSet<(char, String)>,
    awaited: HashSet<char>,
    fresh: Vec<(char, String)>,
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
    ON.store(true, Relaxed);
    late().get_or_insert_default();
}
/// The letters missing since the last time, each with the language of its text, which may be empty.
pub fn wanted() -> Vec<(char, String)> {
    late().as_mut().map_or(vec![], |l| std::mem::take(&mut l.fresh))
}
/// A font for texts in this language, kept until the end, and given back unpacked. Pages have to be opened again to show it.
pub fn came(font: Vec<u8>, tongue: &str) -> Option<&'static [u8]> {
    let font: &'static [u8] = Box::leak(Box::new(unpack(font)?));
    let (_, e) = describe(font, 0)?;
    late().get_or_insert_default().fonts.push((tongue.into(), e));
    TURN.fetch_add(1, Relaxed);
    Some(font)
}
/// Nothing more comes for these: those that no font has get the box of a missing letter.
pub fn answered(letters: impl IntoIterator<Item = char>) {
    let mut l = late();
    let l = l.get_or_insert_default();
    for c in letters {
        l.awaited.remove(&c);
        if !l.fonts.iter().any(|f| f.1.has(c)) {
            l.refused.insert(c);
        }
    }
    TURN.fetch_add(1, Relaxed);
}

/// Changes when an answer came: the pages opened before do not have it.
pub fn turn() -> usize {
    TURN.load(Relaxed)
}
/// A font for this letter, one of its language if there is; it is asked for when there is not.
pub(crate) fn find(c: char, tongue: &str) -> Option<Entry> {
    if !ON.load(Relaxed) || c.is_control() {
        return None;
    }
    let mut l = late();
    let l = l.as_mut()?;
    let of = |all: bool| l.fonts.iter().find(|(t, e)| (all || t == tongue) && e.has(c)).map(|f| f.1.clone());
    let own = of(false);
    if own.is_some() {
        return own;
    }
    let other = of(true);
    if (other.is_none() || !tongue.is_empty()) && !l.refused.contains(&c) && l.asked.insert((c, tongue.into())) {
        l.fresh.push((c, tongue.into()));
        l.awaited.insert(c);
    }
    other
}
/// Whether a letter no font has may still come.
pub(crate) fn awaits(c: char) -> bool {
    ON.load(Relaxed) && late().as_ref().is_some_and(|l| l.awaited.contains(&c))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_missing_letter_is_asked_once_and_waits_for_the_answer() {
        may_come();
        let c = '\u{2f800}';
        assert!(find(c, "ja").is_none() && find(c, "ja").is_none() && awaits(c));
        assert_eq!(wanted().iter().filter(|w| w.0 == c).count(), 1);
        let before = turn();
        answered([c]);
        assert!(!awaits(c) && turn() != before && find(c, "zh").is_none() && !wanted().iter().any(|w| w.0 == c));
    }
}
