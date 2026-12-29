// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The databases a page kept (`indexedDB`): how Chromium lays them out in a LevelDB folder, and beside it the values
//! that are too long for one.
use super::cloned;
use super::shelf::{self, cut, number, unpack};
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// A value written in a file of its own may not be longer.
const MOST_FILE: u64 = 64 << 20;

pub(super) struct Vault {
    folder: PathBuf,
    files: PathBuf,
    /// Each database, with the number of each of its lists.
    bases: BTreeMap<String, (usize, BTreeMap<String, usize>)>,
}

/// What stands before every key: the numbers of a database, of a list in it, and of what is said of the list.
fn head(b: &mut &[u8]) -> Option<[usize; 3]> {
    let sizes = cut(b, 1)?[0] as usize;
    let mut one = |n: usize| cut(b, n + 1).map(|b| b.iter().rev().fold(0, |n, c| n << 8 | *c as usize));
    Some([one(sizes >> 5)?, one(sizes >> 2 & 7)?, one(sizes & 3)?])
}
/// Letters of two bytes, the large one first.
fn letters(b: &[u8]) -> String {
    String::from_utf16_lossy(&b.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect::<Vec<_>>())
}
fn text(b: &mut &[u8]) -> Option<String> {
    let n = number(b)?.checked_mul(2)?;
    Some(letters(cut(b, n)?))
}
/// The words of a key: those of a list are said one after the other.
fn key(b: &mut &[u8], out: &mut Vec<String>) -> Option<()> {
    match cut(b, 1)?[0] {
        1 => out.push(text(b)?),
        4 => {
            for _ in 0..number(b)? {
                key(b, out)?
            }
        }
        _ => return None,
    }
    Some(())
}

impl Vault {
    /// `None` when these pages kept no database.
    pub fn open(folder: &Path, origin: &str) -> Option<Vault> {
        let folder = folder.join("IndexedDB");
        let (files, folder) = (folder.join(format!("{origin}.indexeddb.blob")), folder.join(format!("{origin}.indexeddb.leveldb")));
        // What is said of the databases themselves, then of each one.
        let said = shelf::all(&folder, &|mut k| head(&mut k).is_some_and(|h| h[1..] == [0, 0]))?;
        let (mut names, mut lists) = (BTreeMap::new(), BTreeMap::<usize, BTreeMap<String, usize>>::new());
        for (k, v) in &said {
            let mut k = &k[..];
            let Some([base, ..]) = head(&mut k) else { continue };
            match (base, cut(&mut k, 1).map(|b| b[0])) {
                (0, Some(201)) => {
                    if let (Some(_), Some(name)) = (text(&mut k), text(&mut k)) {
                        names.insert(name, v.iter().rev().fold(0usize, |n, c| n << 8 | *c as usize));
                    }
                }
                (1.., Some(50)) => {
                    if let (Some(list), Some(&[0])) = (number(&mut k), cut(&mut k, 1)) {
                        lists.entry(base).or_default().insert(letters(v), list);
                    }
                }
                _ => {}
            }
        }
        let bases = names.into_iter().map(|(name, n)| (name, (n, lists.remove(&n).unwrap_or_default()))).collect();
        Some(Vault { folder, files, bases })
    }

    /// All that a list holds, by its keys, in no order. `each` is given the values one at a time, and only that one is
    /// in memory: they can be long, and many. It says `false` to stop there. Those `skip` names are not even opened.
    /// Says how many could not be read.
    pub fn each(&self, base: &str, list: &str, skip: &dyn Fn(&[String]) -> bool, each: &mut dyn FnMut(Vec<String>, Value, Vec<Vec<u8>>) -> bool) -> Option<usize> {
        let (base, lists) = self.bases.get(base)?;
        let list = lists.get(list)?;
        let of = |mut k: &[u8], part: usize| head(&mut k).is_some_and(|h| h == [*base, *list, part]);
        // The files a value is in, or needs, are said under the same key.
        let mut beside = BTreeMap::new();
        for (k, v) in shelf::all(&self.folder, &|k| of(k, 3))? {
            let mut rest = &k[..];
            head(&mut rest);
            beside.insert(rest.to_vec(), v);
        }
        let mut missed = 0;
        let gone = shelf::one_by_one(&self.folder, &|k| of(k, 1), &mut |mut k, mut v| {
            let mut words = vec![];
            head(&mut k);
            let from = beside.get(k);
            if key(&mut k, &mut words).is_none() || skip(&words) || number(&mut v).is_none() {
                return true;
            }
            match self.whole(*base, v, from.map(|f| &f[..])).and_then(|v| cloned::read(&v)) {
                Some((v, bytes)) => each(words, v, bytes),
                None => {
                    missed += 1;
                    true
                }
            }
        })?;
        Some(missed + gone)
    }
    /// A value as it was before it was packed, or put in a file.
    fn whole(&self, base: usize, v: &[u8], beside: Option<&[u8]>) -> Option<Vec<u8>> {
        match v {
            [0xff, 0x11, 1, rest @ ..] => {
                let mut rest = rest;
                let (_, at) = (number(&mut rest)?, number(&mut rest)?);
                let n = file(beside?, at)?;
                let path = self.files.join(format!("{base:x}")).join(format!("{:02x}", n >> 8 & 0xff)).join(format!("{n:x}"));
                if kalka_here::fs::metadata(&path).ok()?.len() > MOST_FILE {
                    return None;
                }
                let v = kalka_here::fs::read(path).ok()?;
                if v.starts_with(&[0xff, 0x11, 1]) { None } else { self.whole(base, &v, None) }
            }
            [0xff, 0x11, 2, rest @ ..] => unpack(rest),
            _ => Some(v.into()),
        }
    }
}
/// The number of the `at`th file of a value.
fn file(mut b: &[u8], at: usize) -> Option<usize> {
    for i in 0.. {
        let kind = cut(&mut b, 1)?[0];
        let n = number(&mut b)?;
        if i == at {
            return Some(n);
        }
        // Its type, then what a file has more than bytes do.
        text(&mut b)?;
        match kind {
            0 => _ = number(&mut b)?,
            1 => _ = (text(&mut b)?, number(&mut b)?, number(&mut b)?),
            _ => return None,
        }
    }
    None
}
