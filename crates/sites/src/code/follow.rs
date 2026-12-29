// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An element is named by its place. When one goes, comes or moves, the names of the others change: here is what each
//! becomes, so that several changes made at once all find what they are about.
use super::files::{File, Files, ITEM, Sort, spliced};
use super::markup::Kind;
use super::seen::Seen;
use super::style::{Edits, Splice};
use crate::model::{Cannot, Edit, Origin, What};
use std::collections::BTreeMap;

/// Writes what an edit comes to in the files, and says the edits that follow with the names of then.
pub fn step(files: &mut Files, seen: &mut Seen, e: &Edit, all: Edits, later: &mut [Edit]) -> Result<(), Cannot> {
    let mine = |item: &str, file: &str| item.strip_prefix(ITEM) == Some(file);
    for (file, mut splices) in all {
        let old = files.all.get(&file).ok_or(Cannot::Unknown)?.clone();
        // As the rest of the file ends its lines.
        if old.text.contains("\r\n") {
            for s in &mut splices {
                s.1 = s.1.replace("\r\n", "\n").replace('\n', "\r\n")
            }
        }
        let text = spliced(&old.text, splices.clone()).ok_or(Cannot::Value)?;
        // What it is given now is there for the edits that follow.
        if let (What::Style { .. }, Origin::Piece { item, at }) = (&e.what, &e.on)
            && let Some(all) = seen.classes.get_mut(&format!("{item}@{at}")) {
                let more: String = splices.iter().map(|s| format!(" {}", s.1.replace(['"', '\'', '`'], " "))).collect();
                *all = std::mem::take(all).into_iter().map(|(o, c)| (o, c + &more)).collect()
            }
        let new = File::read(&file, text).ok_or(Cannot::Unknown)?;
        let moved = match (&e.what, &e.on) {
            (What::Move { .. }, Origin::Piece { item, at }) if mine(item, &file) => Some(at.as_str()),
            (What::Move { .. }, Origin::Field { item, field }) if mine(item, &file) => Some(field.as_str()),
            _ => None,
        };
        let n = names(&file, &old, &new, &splices, moved);
        if n.any() {
            later.iter_mut().for_each(|l| n.edit(l));
            n.seen(seen)
        }
        files.all.insert(file, new);
    }
    Ok(())
}

/// The names in a file, and what they are after some edits; nothing for those that are gone.
pub struct Names {
    file: String,
    new: BTreeMap<String, Option<String>>,
    /// The same for the entries of its lists: `plans.2` is `plans.1` once the first is gone.
    rows: BTreeMap<String, Option<String>>,
}
/// Those written in others: `plans.0.points.1` goes with `plans.0`.
fn rows(f: &File) -> Vec<(String, usize)> {
    f.code.rows.iter().map(|r| (r.0.clone(), r.1.start)).collect()
}
fn starts(f: &File) -> Vec<(String, usize)> {
    if f.sort == Sort::Entry {
        return f.entry.blocks.iter().enumerate().map(|(i, b)| (i.to_string(), b.all.start)).collect();
    }
    f.code.all.iter().enumerate().filter(|(_, n)| n.kind == Kind::Element).map(|(i, n)| (f.code.at(i), n.open.start)).collect()
}
/// `moved`: the one the edits take from its place and put in another.
pub fn names(file: &str, old: &File, new: &File, edits: &[Splice], moved: Option<&str>) -> Names {
    let (is_row, new_rows) = (moved.is_some_and(|m| old.code.rows.iter().any(|r| r.0 == m)), rows(new));
    let new_rows: BTreeMap<usize, String> = new_rows.into_iter().map(|(n, at)| (at, n)).collect();
    let after: BTreeMap<usize, String> = starts(new).into_iter().map(|(n, at)| (at, n)).collect();
    // Edits before a place push it; one it is inside takes it away.
    let mut edits = edits.to_vec();
    edits.sort_by_key(|e| (e.0.start, e.0.end));
    let place = |at: usize| {
        let mut to = at as isize;
        for (r, t) in &edits {
            if r.end <= at {
                to += t.len() as isize - r.len() as isize
            } else if r.start == at && !t.is_empty() {
                // Its first words are others: it is still there.
                break;
            } else if r.start <= at {
                return None;
            }
        }
        Some(to as usize)
    };
    let mut out: BTreeMap<String, Option<String>> = starts(old).into_iter().map(|(n, at)| (n, place(at).and_then(|p| after.get(&p).cloned()))).collect();
    let mut lists: BTreeMap<String, Option<String>> = rows(old).into_iter().map(|(n, at)| (n, place(at).and_then(|p| new_rows.get(&p).cloned()))).collect();
    for (out, after) in [(&mut out, &after), (&mut lists, &new_rows)].into_iter().skip(is_row as usize).take(1) {
        let Some(m) = moved else { break };
        // Where it went is the one name nobody else has.
        let taken: Vec<&String> = out.values().flatten().collect();
        let mut left: Vec<&String> = after.values().filter(|n| !taken.contains(n)).collect();
        left.sort_by_key(|n| (n.matches('.').count(), n.len()));
        if let Some(to) = left.first().map(|n| n.to_string()) {
            let mine: Vec<String> = out.keys().filter(|n| *n == m || n.strip_prefix(m).is_some_and(|r| r.starts_with('.'))).cloned().collect();
            for n in mine {
                let end = n[m.len()..].to_string();
                out.insert(n, Some(format!("{to}{end}")));
            }
        }
    }
    Names { file: file.into(), new: out, rows: lists }
}
impl Names {
    pub fn any(&self) -> bool {
        self.new.iter().chain(&self.rows).any(|(a, b)| b.as_ref() != Some(a))
    }
    /// `0.1/title` of this file.
    fn field(&self, name: &str) -> Option<String> {
        match name.split_once('/').filter(|(at, _)| !at.is_empty() && at.bytes().all(|b| b.is_ascii_digit() || b == b'.')) {
            Some((at, rest)) => Some(format!("{}/{rest}", self.new.get(at)?.as_ref()?)),
            None => {
                // The longest one it is in.
                let ends = std::iter::once(name.len()).chain(name.rmatch_indices('.').map(|i| i.0));
                match ends.filter_map(|e| Some((e, self.rows.get(&name[..e])?))).next() {
                    Some((e, to)) => Some(format!("{}{}", to.as_ref()?, &name[e..])),
                    None => Some(name.into()),
                }
            }
        }
    }
    pub fn origin(&self, o: &Origin) -> Origin {
        let mine = |item: &str| item.strip_prefix(ITEM) == Some(&self.file);
        match o {
            Origin::Piece { item, at } if mine(item) => self.new.get(at).cloned().flatten().map_or(Origin::Unknown, |at| Origin::Piece { item: item.clone(), at }),
            Origin::Field { item, field } if mine(item) => self.field(field).map_or(Origin::Unknown, |field| Origin::Field { item: item.clone(), field }),
            o => o.clone(),
        }
    }
    fn edit(&self, e: &mut Edit) {
        e.on = self.origin(&e.on);
        match &mut e.what {
            What::Move { near, .. } => *near = self.origin(near),
            What::Another { near, edits, .. } => {
                *near = self.origin(near);
                edits.iter_mut().for_each(|e| self.edit(e))
            }
            _ => {}
        }
    }
    fn key(&self, k: &str) -> Option<String> {
        let me = format!("{ITEM}{}", self.file);
        match k.strip_prefix(&me) {
            Some(r) if r.starts_with('@') => Some(format!("{me}@{}", self.new.get(&r[1..])?.as_ref()?)),
            Some(r) if r.starts_with('#') => Some(format!("{me}#{}", self.field(&r[1..])?)),
            _ => Some(k.into()),
        }
    }
    /// What was seen of the page, with the new names.
    pub fn seen(&self, s: &mut Seen) {
        let me = format!("{ITEM}{}", self.file);
        for m in [&mut s.links, &mut s.pictures, &mut s.alts] {
            *m = std::mem::take(m).into_iter().filter_map(|(k, (item, name))| Some((self.key(&k)?, if item == me { (item, self.field(&name)?) } else { (item, name) }))).collect()
        }
        s.given = std::mem::take(&mut s.given).into_iter().filter_map(|(k, v)| Some((self.key(&k)?, v))).collect();
        s.roots = std::mem::take(&mut s.roots).into_iter().filter_map(|(k, v)| Some((self.key(&k)?, self.key(&v)?))).collect();
        s.classes = std::mem::take(&mut s.classes).into_iter().filter_map(|(k, v)| Some((self.key(&k)?, v.into_iter().filter_map(|(o, c)| Some((self.key(&o)?, c))).collect()))).collect()
    }
}
