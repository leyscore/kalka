// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! ZIP archives: `.kalka` files, and those other apps make. Files are read one at a time, when they are
//! asked for, and one that does not change goes from an archive to the next without being unpacked.
//! No password, and no ZIP64: neither Kalka nor Figma writes them.
use crate::{Bad, bad, safe};
use miniz_oxide::deflate::compress_to_vec;
use miniz_oxide::inflate::decompress_to_vec_with_limit;
use std::collections::BTreeMap;
use std::io::{Read, Seek, SeekFrom, Write};

/// The most one file of an archive may hold once unpacked: a few bytes can say they are a terabyte.
const MOST: u32 = 1 << 30;
/// 1 January 2026 for every file, so that the same document always gives the same bytes.
const DATE: u16 = (2026 - 1980) << 9 | 1 << 5 | 1;

#[derive(Clone, Copy, PartialEq, Debug)]
struct Entry {
    /// Where its own header is.
    at: u32,
    packed: u32,
    size: u32,
    crc: u32,
    method: u16,
}

/// What an archive holds, without the bytes.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Index {
    entries: BTreeMap<String, Entry>,
}

fn u16_at(b: &[u8], i: usize) -> Option<usize> {
    Some(u16::from_le_bytes(b.get(i..i + 2)?.try_into().ok()?) as usize)
}
fn u32_at(b: &[u8], i: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(i..i + 4)?.try_into().ok()?))
}
fn damaged<T>() -> Result<T, Bad> {
    bad("This file is damaged or was not copied whole.")
}

pub fn is_zip(b: &[u8]) -> bool {
    b.starts_with(b"PK\x03\x04") || b.starts_with(b"PK\x05\x06")
}

impl Index {
    pub fn open(r: &mut (impl Read + Seek)) -> Result<Index, Bad> {
        match Index::try_open(r) {
            Some(i) => Ok(i),
            None => damaged(),
        }
    }
    fn try_open(r: &mut (impl Read + Seek)) -> Option<Index> {
        // The list is at the end, before a comment of 64 KB at most.
        let len = r.seek(SeekFrom::End(0)).ok()?;
        let tail = len.min(22 + 65535);
        let mut b = vec![0; tail as usize];
        r.seek(SeekFrom::Start(len - tail)).ok()?;
        r.read_exact(&mut b).ok()?;
        let end = b.windows(4).rposition(|w| w == b"PK\x05\x06")?;
        if b.len() < end + 22 {
            return None;
        }
        let (count, size, at) = (u16_at(&b, end + 10)?, u32_at(&b, end + 12)?, u32_at(&b, end + 16)?);
        if at as u64 + size as u64 > len {
            return None;
        }
        let mut b = vec![0; size as usize];
        r.seek(SeekFrom::Start(at as u64)).ok()?;
        r.read_exact(&mut b).ok()?;
        let mut out = Index::default();
        let mut i = 0;
        for _ in 0..count {
            if u32_at(&b, i)? != 0x0201_4b50 {
                return None;
            }
            let name_end = i + 46 + u16_at(&b, i + 28)?;
            let name = String::from_utf8_lossy(b.get(i + 46..name_end)?).into_owned();
            let e = Entry { method: u16_at(&b, i + 10)? as u16, crc: u32_at(&b, i + 16)?, packed: u32_at(&b, i + 20)?, size: u32_at(&b, i + 24)?, at: u32_at(&b, i + 42)? };
            let locked = u16_at(&b, i + 8)? & 1 == 1;
            i = name_end + u16_at(&b, i + 30)? + u16_at(&b, i + 32)?;
            // Folders, what a Mac adds, and paths that would leave the archive are no files of ours.
            if !locked && !name.ends_with('/') && !name.starts_with("__MACOSX/") && safe(&name).is_some() {
                out.entries.insert(name, e);
            }
        }
        Some(out)
    }
    pub fn names(&self) -> impl Iterator<Item = &str> {
        self.entries.keys().map(String::as_str)
    }
    pub fn has(&self, name: &str) -> bool {
        self.entries.contains_key(name)
    }
    /// Someone zipped the folder rather than what is in it: the paths start inside.
    pub fn enter(&mut self, file: &str) {
        if self.has(file) {
            return;
        }
        let mut tops = self.entries.keys().filter_map(|n| n.strip_suffix(file)).filter(|p| p.ends_with('/'));
        let (Some(top), None) = (tops.next().map(String::from), tops.next()) else { return };
        self.entries = std::mem::take(&mut self.entries).into_iter().filter_map(|(n, e)| Some((n.strip_prefix(&top)?.to_string(), e))).collect()
    }
    /// How long a file is, unpacked, and the sum of its bytes: enough to tell one from another.
    pub fn mark(&self, name: &str) -> Option<(u64, u32)> {
        self.entries.get(name).map(|e| (e.size as u64, e.crc))
    }
    /// The first `n` bytes of a file, or more: a picture says its size there. The sum is only checked on all of them.
    pub fn start(&self, r: &mut (impl Read + Seek), name: &str, n: usize) -> Option<Vec<u8>> {
        let e = self.entries.get(name)?;
        if e.method != 0 || n >= e.size as usize {
            return self.read(r, name);
        }
        packed(r, e, n as u64)
    }
    /// The bytes of a file, unpacked.
    pub fn read(&self, r: &mut (impl Read + Seek), name: &str) -> Option<Vec<u8>> {
        let e = self.entries.get(name).filter(|e| e.size <= MOST)?;
        let raw = packed(r, e, e.packed as u64)?;
        let out = match e.method {
            0 => raw,
            8 => decompress_to_vec_with_limit(&raw, e.size as usize).ok()?,
            _ => return None,
        };
        (out.len() == e.size as usize && crc32fast::hash(&out) == e.crc).then_some(out)
    }
}

/// The first `n` bytes of a file as they are in the archive.
fn packed(r: &mut (impl Read + Seek), e: &Entry, n: u64) -> Option<Vec<u8>> {
    let mut head = [0; 30];
    r.seek(SeekFrom::Start(e.at as u64)).ok()?;
    r.read_exact(&mut head).ok()?;
    if u32_at(&head, 0)? != 0x0403_4b50 {
        return None;
    }
    // Its name again, with fields of its own.
    r.seek(SeekFrom::Current((u16_at(&head, 26)? + u16_at(&head, 28)?) as i64)).ok()?;
    let mut out = vec![];
    r.take(n).read_to_end(&mut out).ok()?;
    (out.len() as u64 == n).then_some(out)
}

/// Writes an archive, a file after the other.
pub struct Writer<W: Write> {
    w: W,
    at: u64,
    index: Index,
}

impl<W: Write> Writer<W> {
    pub fn new(w: W) -> Writer<W> {
        Writer { w, at: 0, index: Index::default() }
    }
    fn put(&mut self, name: &str, mut e: Entry, raw: &[u8]) -> std::io::Result<()> {
        let too_large = || std::io::Error::other("the document is larger than 4 GB");
        e.at = u32::try_from(self.at).map_err(|_| too_large())?;
        let mut head = vec![];
        head.extend(0x0403_4b50u32.to_le_bytes());
        head.extend(fields(&e, name));
        head.extend([0; 2]);
        head.extend(name.as_bytes());
        self.w.write_all(&head)?;
        self.w.write_all(raw)?;
        self.at += (head.len() + raw.len()) as u64;
        self.index.entries.insert(name.into(), e);
        Ok(())
    }
    pub fn add(&mut self, name: &str, bytes: &[u8]) -> std::io::Result<()> {
        let size = u32::try_from(bytes.len()).map_err(std::io::Error::other)?;
        let e = Entry { at: 0, packed: size, size, crc: crc32fast::hash(bytes), method: 0 };
        // Pictures and fonts are packed already.
        let ends = name.rsplit('.').next().unwrap_or("");
        if !matches!(ends, "png" | "jpg" | "jpeg" | "gif" | "webp" | "avif" | "woff" | "woff2" | "mp4" | "webm" | "mov") {
            let small = compress_to_vec(bytes, 6);
            if small.len() < bytes.len() {
                return self.put(name, Entry { packed: small.len() as u32, method: 8, ..e }, &small);
            }
        }
        self.put(name, e, bytes)
    }
    /// Copies a file of another archive as it is; `false` when it is not whole there.
    pub fn copy(&mut self, name: &str, from: &Index, r: &mut (impl Read + Seek)) -> std::io::Result<bool> {
        let Some((e, raw)) = from.entries.get(name).and_then(|e| Some((*e, packed(r, e, e.packed as u64)?))) else { return Ok(false) };
        self.put(name, e, &raw).map(|_| true)
    }
    /// Whether the other archive has the same bytes under this name.
    pub fn is_same(from: &Index, name: &str, bytes: &[u8]) -> bool {
        from.entries.get(name).is_some_and(|e| e.size as usize == bytes.len() && e.crc == crc32fast::hash(bytes))
    }
    /// Writes the list of the files, and gives it.
    pub fn end(mut self) -> std::io::Result<(W, Index)> {
        let mut list = vec![];
        for (name, e) in &self.index.entries {
            list.extend(0x0201_4b50u32.to_le_bytes());
            list.extend(20u16.to_le_bytes());
            list.extend(fields(e, name));
            list.extend([0; 12]);
            list.extend(e.at.to_le_bytes());
            list.extend(name.as_bytes())
        }
        let too_much = |_| std::io::Error::other("the document has too many files");
        let count = u16::try_from(self.index.entries.len()).map_err(too_much)?.to_le_bytes();
        let at = u32::try_from(self.at).map_err(too_much)?;
        let size = list.len() as u32;
        list.extend(0x0605_4b50u32.to_le_bytes());
        list.extend([0; 4]);
        list.extend(count);
        list.extend(count);
        list.extend(size.to_le_bytes());
        list.extend(at.to_le_bytes());
        list.extend([0; 2]);
        self.w.write_all(&list)?;
        Ok((self.w, self.index))
    }
}

/// What a file's header and its line in the list both say.
fn fields(e: &Entry, name: &str) -> Vec<u8> {
    let mut b = vec![];
    // Version 2.0, and names in UTF-8.
    for v in [20, 1 << 11, e.method, 0, DATE] {
        b.extend(v.to_le_bytes())
    }
    for v in [e.crc, e.packed, e.size] {
        b.extend(v.to_le_bytes())
    }
    b.extend((name.len() as u16).to_le_bytes());
    b
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn archive() -> Vec<u8> {
        let mut w = Writer::new(vec![]);
        w.add("project.json", "{}".repeat(500).as_bytes()).unwrap();
        w.add("assets/é.png", &[1, 2, 3]).unwrap();
        w.end().unwrap().0
    }

    #[test]
    fn what_is_written_is_read() {
        let b = archive();
        let mut r = Cursor::new(&b);
        let i = Index::open(&mut r).unwrap();
        assert_eq!(i.names().collect::<Vec<_>>(), ["assets/é.png", "project.json"]);
        assert_eq!(i.read(&mut r, "project.json").unwrap().len(), 1000);
        assert_eq!(i.read(&mut r, "assets/é.png").unwrap(), [1, 2, 3]);
        assert!(b.len() < 400);
        // A picture is there as it is: its start alone can be had. What is packed comes whole.
        assert_eq!(i.start(&mut r, "assets/é.png", 2).unwrap(), [1, 2]);
        assert_eq!(i.start(&mut r, "assets/é.png", usize::MAX).unwrap(), [1, 2, 3]);
        assert_eq!(i.start(&mut r, "project.json", 2).unwrap().len(), 1000);
        assert_eq!(i.mark("assets/é.png").unwrap().0, 3);
        let mut w = Writer::new(vec![]);
        for n in ["project.json", "assets/é.png"] {
            assert!(w.copy(n, &i, &mut r).unwrap())
        }
        assert!(!w.copy("no", &i, &mut r).unwrap());
        assert_eq!(w.end().unwrap().0, b);
    }

    #[test]
    fn the_folder_itself_may_be_in_the_archive() {
        let mut w = Writer::new(vec![]);
        for n in ["Site/project.json", "Site/pages/a.html", "other.txt"] {
            w.add(n, n.as_bytes()).unwrap()
        }
        let b = w.end().unwrap().0;
        let mut r = Cursor::new(&b);
        let mut i = Index::open(&mut r).unwrap();
        i.enter("project.json");
        assert_eq!(i.names().collect::<Vec<_>>(), ["pages/a.html", "project.json"]);
        assert_eq!(i.read(&mut r, "project.json").unwrap(), b"Site/project.json");
    }

    #[test]
    fn a_damaged_or_lying_archive_is_refused() {
        let b = archive();
        for n in 0..b.len() {
            let mut r = Cursor::new(&b[..n]);
            assert!(Index::open(&mut r).is_err(), "{n}")
        }
        // Any byte changed: an error or the same words, never a crash.
        for n in 0..b.len() {
            for flip in [0xff, 0x01, 0x80] {
                let mut x = b.clone();
                x[n] ^= flip;
                let mut r = Cursor::new(&x);
                if let Ok(i) = Index::open(&mut r) {
                    let names: Vec<String> = i.names().map(String::from).collect();
                    for name in names {
                        i.read(&mut r, &name);
                    }
                }
            }
        }
        let mut w = Writer::new(vec![]);
        w.add("../out", b"x").unwrap();
        w.add("/etc/out", b"x").unwrap();
        let b = w.end().unwrap().0;
        assert_eq!(Index::open(&mut Cursor::new(&b)).unwrap().names().count(), 0);
    }
}
