// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Reads what a page kept in Chromium's `localStorage`, and what is under its databases (`vault`): a folder in the public format of LevelDB, tables of sorted
//! entries packed with Snappy, and a log of the last ones. It only ever reads, asks for no lock, and what is broken
//! is passed over: the folder may be in use, or half written.
use std::collections::BTreeMap;
use std::path::Path;

/// A file larger than this holds something else than settings.
const MOST_FILE: u64 = 64 << 20;
/// What a block may open into.
const MOST_BLOCK: usize = 64 << 20;
/// The pieces a log is written in.
const PIECE: usize = 32 << 10;
/// What the tables end with.
const MAGIC: u64 = 0xdb4775248b80fb57;

/// What was last said of each key, and when: a table and the log may both hold it, and an erased key is `None`.
type Seen = BTreeMap<Vec<u8>, (u64, Option<Vec<u8>>)>;

/// Everything the pages of `origin` kept, as text.
pub(super) fn read(folder: &Path, origin: &str) -> Option<BTreeMap<String, String>> {
    let head = [b"_", origin.as_bytes(), b"\0"].concat();
    let all = all(folder, &|key| key.starts_with(&head))?;
    Some(all.into_iter().filter_map(|(k, v)| Some((text(&k[head.len()..])?, text(&v)?))).collect())
}
/// What a folder says last of the keys that are asked for.
pub(super) fn all(folder: &Path, wants: &dyn Fn(&[u8]) -> bool) -> Option<BTreeMap<Vec<u8>, Vec<u8>>> {
    let mut seen = Seen::new();
    walk(folder, &mut |key, when, value| {
        if wants(key) && seen.get(key).is_none_or(|old| old.0 <= when) {
            seen.insert(key.into(), (when, value.map(Into::into)));
        }
    })?;
    Some(seen.into_iter().filter_map(|(k, (_, v))| Some((k, v?))).collect())
}
/// The same for what may be long: only the keys are held, and `each` is given the values as they come, in no order,
/// until it says `false`. What it gives back is how many never came: the folder changed meanwhile.
pub(super) fn one_by_one(folder: &Path, wants: &dyn Fn(&[u8]) -> bool, each: &mut dyn FnMut(&[u8], &[u8]) -> bool) -> Option<usize> {
    let mut last = BTreeMap::<Vec<u8>, (u64, bool)>::new();
    walk(folder, &mut |key, when, value| {
        if wants(key) && last.get(key).is_none_or(|old| old.0 <= when) {
            last.insert(key.into(), (when, value.is_some()));
        }
    })?;
    last.retain(|_, l| l.1);
    let mut on = true;
    walk(folder, &mut |key, when, value| {
        if on
            && let Some(v) = value
            && last.get(key).is_some_and(|l| l.0 == when)
        {
            last.remove(key);
            on = each(key, v)
        }
    });
    Some(if on { last.len() } else { 0 })
}
/// Everything that was said, one file after the other.
fn walk(folder: &Path, put: &mut Put) -> Option<()> {
    for f in kalka_here::fs::read_dir(folder).ok()?.flatten() {
        let path = f.path();
        let kind = path.extension().and_then(|e| e.to_str()).unwrap_or_default();
        if !matches!(kind, "log" | "ldb" | "sst") || f.metadata().map_or(true, |m| !m.is_file() || m.len() > MOST_FILE) {
            continue;
        }
        let Ok(bytes) = kalka_here::fs::read(&path) else { continue };
        match kind {
            "log" => log(&bytes, put),
            _ => _ = table(&bytes, put),
        }
    }
    Some(())
}

/// Chromium writes how the letters are kept, then the letters.
fn text(b: &[u8]) -> Option<String> {
    let (kind, rest) = b.split_first()?;
    match kind {
        0 => Some(String::from_utf16_lossy(&rest.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect::<Vec<_>>())),
        1 => Some(rest.iter().map(|b| *b as char).collect()),
        _ => None,
    }
}

/// Takes `n` bytes off the front.
pub(super) fn cut<'a>(b: &mut &'a [u8], n: usize) -> Option<&'a [u8]> {
    let (one, rest) = b.split_at_checked(n)?;
    *b = rest;
    Some(one)
}
/// A number in as few bytes as it needs, seven bits in each.
pub(super) fn number(b: &mut &[u8]) -> Option<usize> {
    let mut n = 0u64;
    for i in 0..10 {
        let c = cut(b, 1)?[0];
        n |= u64::from(c & 0x7f).checked_shl(i * 7)?;
        if c < 0x80 {
            return n.try_into().ok();
        }
    }
    None
}
fn long(b: &[u8]) -> Option<u64> {
    Some(u64::from_le_bytes(b.try_into().ok()?))
}

type Put<'a> = dyn FnMut(&[u8], u64, Option<&[u8]>) + 'a;

/// The log: changes in the order they were made, each cut where a piece ends.
fn log(bytes: &[u8], put: &mut Put) {
    let mut whole: Option<Vec<u8>> = None;
    for mut piece in bytes.chunks(PIECE) {
        while let Some(head) = cut(&mut piece, 7) {
            let size = u16::from_le_bytes([head[4], head[5]]) as usize;
            let Some(part) = cut(&mut piece, size) else { break };
            match head[6] {
                1 => {
                    whole = None;
                    _ = changes(part, put)
                }
                2 => whole = Some(part.into()),
                3 | 4 => {
                    if let Some(w) = &mut whole {
                        w.extend(part)
                    }
                    if head[6] == 4
                        && let Some(w) = whole.take()
                    {
                        _ = changes(&w, put)
                    }
                }
                // Room that was made and not written yet.
                _ => break,
            }
        }
    }
}
fn changes(mut b: &[u8], put: &mut Put) -> Option<()> {
    let first = long(cut(&mut b, 8)?)?;
    let count = u32::from_le_bytes(cut(&mut b, 4)?.try_into().ok()?);
    for i in 0..u64::from(count) {
        let kind = cut(&mut b, 1)?[0];
        let n = number(&mut b)?;
        let key = cut(&mut b, n)?;
        let value = match kind {
            0 => None,
            1 => {
                let n = number(&mut b)?;
                Some(cut(&mut b, n)?)
            }
            _ => return None,
        };
        put(key, first.checked_add(i)?, value)
    }
    Some(())
}

/// A table: blocks of entries, and a last one that says where they are.
fn table(bytes: &[u8], put: &mut Put) -> Option<()> {
    let end = bytes.get(bytes.len().checked_sub(48)?..)?;
    if long(&end[40..])? != MAGIC {
        return None;
    }
    let mut places = &end[..40];
    // The first place is of what is said about the table itself.
    (number(&mut places)?, number(&mut places)?);
    let index = block(bytes, &mut places)?;
    entries(&index, &mut |_, mut place| {
        if let Some(b) = block(bytes, &mut place) {
            entries(&b, &mut |key, value| {
                // The last eight bytes say when, and whether it was erased.
                if let Some((key, tag)) = key.split_last_chunk::<8>() {
                    let tag = u64::from_le_bytes(*tag);
                    put(key, tag >> 8, (tag & 0xff == 1).then_some(value))
                }
            });
        }
    })
}
fn block(bytes: &[u8], place: &mut &[u8]) -> Option<Vec<u8>> {
    let (from, size) = (number(place)?, number(place)?);
    let end = from.checked_add(size)?;
    let packed = bytes.get(from..end)?;
    match bytes.get(end)? {
        0 => Some(packed.into()),
        1 => unpack(packed),
        _ => None,
    }
}
/// Each key says how much of the one before it begins with.
fn entries(b: &[u8], each: &mut dyn FnMut(&[u8], &[u8])) -> Option<()> {
    let (_, count) = b.split_last_chunk::<4>()?;
    let marks = (u32::from_le_bytes(*count) as usize).checked_mul(4)?.checked_add(4)?;
    let mut rest = b.get(..b.len().checked_sub(marks)?)?;
    let mut key = vec![];
    while !rest.is_empty() {
        let (same, new, size) = (number(&mut rest)?, number(&mut rest)?, number(&mut rest)?);
        if same > key.len() {
            return None;
        }
        key.truncate(same);
        key.extend(cut(&mut rest, new)?);
        each(&key, cut(&mut rest, size)?)
    }
    Some(())
}

/// Opens what Snappy packed: bytes as they are, and copies of bytes already there.
pub(super) fn unpack(mut b: &[u8]) -> Option<Vec<u8>> {
    let size = number(&mut b)?;
    if size > MOST_BLOCK {
        return None;
    }
    let mut out = Vec::with_capacity(size.min(b.len().saturating_mul(24)));
    while !b.is_empty() && out.len() < size {
        let tag = cut(&mut b, 1)?[0] as usize;
        let little = |b: &[u8]| b.iter().rev().fold(0usize, |n, c| n << 8 | *c as usize);
        let (back, n) = match tag & 3 {
            0 => {
                let n = match tag >> 2 {
                    n @ ..60 => n,
                    n => little(cut(&mut b, n - 59)?),
                };
                out.extend(cut(&mut b, n.checked_add(1)?)?);
                continue;
            }
            1 => ((tag >> 5) << 8 | cut(&mut b, 1)?[0] as usize, (tag >> 2 & 7) + 4),
            2 => (little(cut(&mut b, 2)?), (tag >> 2) + 1),
            _ => (little(cut(&mut b, 4)?), (tag >> 2) + 1),
        };
        let from = out.len().checked_sub(back).filter(|_| back > 0)?;
        // What it copies may be what it writes.
        for i in from..from + n {
            out.push(out[i])
        }
    }
    (out.len() == size).then_some(out)
}
