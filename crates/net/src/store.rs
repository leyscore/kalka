// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The documents a team keeps in a bucket, where the official app keeps them: one file for the document, and
//! one beside it that says its name and when it was saved. The official app writes `.fig` files; ours are
//! `.kalka` files, which it leaves alone.
use crate::signin::by_chance;
use crate::{Answer, Bucket, Net, Refused, Verb};
use aws_lc_rs::digest::{SHA256, digest};
use serde_json::{Value, json};
use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use kalka_here::{SystemTime, UNIX_EPOCH};
use std::time::Duration;

const FOLDER: &str = "kalka_storage/canvases/";
const KALKA: &str = ".kalka";
const DETAILS: &str = ".meta.json";
/// The largest document that is read.
const MOST: usize = 512 << 20;
const SAID: usize = 8 << 20;
/// A bucket tells a thousand files at a time.
const PAGES: usize = 50;
/// How many names are read at once.
const AT_ONCE: usize = 12;
pub(crate) const SILENCE: Duration = Duration::from_secs(30);

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Stored {
    /// The name of its file, which says what kind it is: `abc.kalka`.
    pub id: String,
    pub name: String,
    /// In milliseconds, by the clock of who saved it.
    pub touched: i64,
    /// Stands for what its file holds: another one is another content. Never 0.
    pub mark: i64,
}
impl Stored {
    /// Whether this app saves it in place. The others open, and are saved as a new file.
    pub fn is_ours(&self) -> bool {
        is_ours(&self.id)
    }
}
fn is_ours(id: &str) -> bool {
    id.ends_with(KALKA)
}

/// The names that were read, each as long as its file does not change: a bucket is looked at often.
pub type Names = HashMap<String, (String, Option<String>, Option<i64>)>;

/// What [`Bucket::put`] may write over.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Over {
    /// The content of this mark, 0 for nothing at all.
    Only(i64),
    Anything,
}

impl Bucket {
    /// The documents there, the last saved first.
    pub fn documents(&self, net: &Net, names: &mut Names) -> Result<Vec<Stored>, Refused> {
        let files = self.files(net, FOLDER)?;
        // What is no longer there is forgotten.
        names.retain(|key, (tag, ..)| files.iter().any(|f| f.key == *key && f.tag == *tag));
        let todo: Vec<&File> = files.iter().filter(|f| f.key.ends_with(DETAILS) && !names.contains_key(&f.key)).collect();
        let (turn, read) = (AtomicUsize::new(0), Mutex::new(vec![]));
        kalka_here::thread::scope(|s| {
            for _ in 0..AT_ONCE.min(todo.len()) {
                s.spawn(|| {
                    while let Some(f) = todo.get(turn.fetch_add(1, Ordering::Relaxed)) {
                        // One that cannot be read now is asked again at the next look.
                        if let (Ok((name, at)), Ok(mut all)) = (self.details(net, &f.key), read.lock()) {
                            all.push((f.key.clone(), (f.tag.clone(), name, at)))
                        }
                    }
                });
            }
        });
        names.extend(read.into_inner().unwrap_or_default());
        let mut all: Vec<Stored> = files
            .iter()
            .filter_map(|f| {
                let id = f.key.strip_prefix(FOLDER).filter(|id| is_id(id))?;
                let (base, _) = id.rsplit_once('.')?;
                let (name, at) = names.get(&format!("{FOLDER}{base}{DETAILS}")).map_or((None, None), |(_, name, at)| (name.clone(), *at));
                Some(Stored { id: id.into(), name: name.unwrap_or(base.into()), touched: at.unwrap_or(f.at), mark: mark(&f.tag) })
            })
            .collect();
        all.sort_by(|a, b| b.touched.cmp(&a.touched).then_with(|| a.id.cmp(&b.id)));
        Ok(all)
    }
    /// What is under a folder of the bucket.
    pub(crate) fn files(&self, net: &Net, folder: &str) -> Result<Vec<File>, Refused> {
        let mut files = vec![];
        let mut next: Option<String> = None;
        for _ in 0..PAGES {
            let mut query = vec![("list-type", "2"), ("prefix", folder)];
            if let Some(n) = &next {
                query.push(("continuation-token", n))
            }
            let page = good(net.send(self.ask(Verb::GET, "", &query, vec![]).silence(SILENCE))?)?.bytes(SAID)?;
            let page = String::from_utf8_lossy(&page);
            files.extend(page.split("<Contents>").skip(1).filter_map(File::read));
            next = within(&page, "NextContinuationToken");
            if next.is_none() {
                break;
            }
        }
        Ok(files)
    }
    /// The file of a document and its mark. `None` when it is not there.
    pub fn file(&self, net: &Net, id: &str) -> Result<Option<(Vec<u8>, i64)>, Refused> {
        let a = net.send(self.ask(Verb::GET, &key(id)?, &[], vec![]))?;
        if a.status() == 404 {
            return Ok(None);
        }
        let a = good(a)?;
        let mark = mark(a.header("etag"));
        Ok(Some((a.bytes(MOST)?, mark)))
    }
    /// The mark of the file that is there now, 0 when there is none.
    pub fn mark(&self, net: &Net, id: &str) -> Result<i64, Refused> {
        Ok(self.tag(net, id)?.map_or(0, |t| mark(&t)))
    }
    fn tag(&self, net: &Net, id: &str) -> Result<Option<String>, Refused> {
        let a = net.send(self.ask(Verb::HEAD, &key(id)?, &[], vec![]).silence(SILENCE))?;
        if a.status() == 404 { Ok(None) } else { Ok(Some(good(a)?.header("etag").into())) }
    }
    /// Writes a document, and gives its new mark; `None` when something else is there than what it may write
    /// over. `name` is for a new one: those that have a name keep it.
    pub fn put(&self, net: &Net, id: &str, name: &str, file: Vec<u8>, over: Over) -> Result<Option<i64>, Refused> {
        let key = key(id)?;
        let there = self.tag(net, id)?;
        if let Over::Only(m) = over
            && there.as_deref().map_or(0, mark) != m
        {
            return Ok(None);
        }
        // Someone may write between the look and the save: the storage then says no by itself.
        let guard = match (&there, over) {
            (_, Over::Anything) => None,
            (Some(tag), _) if !tag.is_empty() => Some(("if-match", tag.clone())),
            (Some(_), _) => None,
            (None, _) => Some(("if-none-match", "*".into())),
        };
        let ask = |file: Vec<u8>| self.ask(Verb::PUT, &key, &[], file);
        let mut a = match &guard {
            Some((h, v)) => net.send(ask(file.clone()).header(h, v.clone()))?,
            None => net.send(ask(file.clone()))?,
        };
        // Some services do not know how to be careful.
        if guard.is_some() && matches!(a.status(), 400 | 501) {
            a = net.send(ask(file))?
        }
        if matches!(a.status(), 409 | 412) {
            return Ok(None);
        }
        let a = good(a)?;
        let mark = match a.header("etag") {
            "" => self.mark(net, id)?,
            tag => mark(tag),
        };
        // The document is there without its name too, so the name goes last, and its failure is no loss.
        let base = key.trim_end_matches(KALKA);
        let beside = format!("{base}{DETAILS}");
        let name = there.and_then(|_| self.details(net, &beside).ok()?.0).unwrap_or(name.into());
        let now = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64);
        let _ = net.send(self.ask(Verb::PUT, &beside, &[], json!({ "name": name, "updatedAt": iso(now) }).to_string().into_bytes()).silence(SILENCE));
        Ok(Some(mark))
    }
    /// The name and the date kept beside a document, as far as they can be read.
    fn details(&self, net: &Net, key: &str) -> Result<(Option<String>, Option<i64>), Refused> {
        let b = good(net.send(self.ask(Verb::GET, key, &[], vec![]).silence(SILENCE))?)?.bytes(1 << 20)?;
        let v: Value = serde_json::from_slice(&b).unwrap_or_default();
        let name = v["name"].as_str().map(|n| n.chars().map(|c| if c.is_control() { ' ' } else { c }).take(200).collect::<String>()).map(|n| n.trim().to_string());
        Ok((name.filter(|n| !n.is_empty()), v["updatedAt"].as_str().and_then(millis)))
    }
    /// The id of a new document. Nobody else has it.
    pub fn new_id() -> Result<String, Refused> {
        Ok(by_chance::<15>().map_err(|_| Refused::Failed)? + KALKA)
    }
}

/// A file of the bucket, as its list tells it.
pub(crate) struct File {
    pub key: String,
    tag: String,
    at: i64,
}
impl File {
    fn read(xml: &str) -> Option<File> {
        Some(File { key: within(xml, "Key")?, tag: within(xml, "ETag").unwrap_or_default(), at: within(xml, "LastModified").and_then(|d| millis(&d)).unwrap_or(0) })
    }
}

/// Names of documents only: no folder, and none of the files beside them.
fn is_id(id: &str) -> bool {
    let base = id.strip_suffix(KALKA).or(id.strip_suffix(".fig"));
    base.is_some_and(|b| !b.is_empty() && b != "." && b != ".." && !b.contains('/') && !b.contains(|c: char| c.is_control()))
}
fn key(id: &str) -> Result<String, Refused> {
    if is_id(id) { Ok(format!("{FOLDER}{id}")) } else { Err(Refused::NotThere) }
}
pub(crate) fn good(a: Answer) -> Result<Answer, Refused> {
    match a.status() {
        200..300 => Ok(a),
        401 | 403 => Err(Refused::NotAllowed),
        404 => Err(Refused::NotThere),
        413 => Err(Refused::Large),
        _ => Err(Refused::Failed),
    }
}
/// Services write the tag with quotes or without, and the list escapes them.
fn mark(tag: &str) -> i64 {
    let d = digest(&SHA256, tag.trim_start_matches("W/").trim_matches('"').as_bytes());
    let n = d.as_ref().iter().take(8).fold(0u64, |n, b| n << 8 | *b as u64);
    ((n >> 1) | 1) as i64
}
/// What is in the first element of this name, as it was before it was escaped.
fn within(xml: &str, name: &str) -> Option<String> {
    let from = xml.find(&format!("<{name}>"))? + name.len() + 2;
    let end = xml[from..].find(&format!("</{name}>"))?;
    let mut s = xml[from..from + end].to_string();
    for (coded, c) in [("&quot;", "\""), ("&#34;", "\""), ("&apos;", "'"), ("&#39;", "'"), ("&lt;", "<"), ("&gt;", ">"), ("&amp;", "&")] {
        s = s.replace(coded, c)
    }
    Some(s).filter(|s| !s.is_empty())
}

/// The milliseconds since 1970 of `2026-12-26T09:30:00.250Z`.
fn millis(s: &str) -> Option<i64> {
    let s = s.strip_suffix('Z')?;
    let (day, time) = s.split_once('T')?;
    let numbers = |s: &str, by: char| s.split(by).map(|n| n.parse::<i64>().ok().filter(|n| (0..10_000).contains(n))).collect::<Option<Vec<_>>>();
    let (time, part) = time.split_once('.').unwrap_or((time, "0"));
    let (&[y, m, d], &[h, min, sec]) = (&numbers(day, '-')?[..], &numbers(time, ':')?[..]) else { return None };
    if !(1..=12).contains(&m) || !part.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    // The first of March begins the year, so that a leap day ends it.
    let (y, m) = if m > 2 { (y, m - 3) } else { (y - 1, m + 9) };
    let days = 365 * y + y.div_euclid(4) - y.div_euclid(100) + y.div_euclid(400) + (153 * m + 2) / 5 + d - 1 - 719_468;
    let part: i64 = format!("{part:0<3}")[..3].parse().ok()?;
    Some((days * 86_400 + h * 3600 + min * 60 + sec) * 1000 + part)
}
fn iso(ms: i64) -> String {
    let s = crate::s3::stamp((ms / 1000) as u64);
    format!("{}-{}-{}T{}:{}:{}.{:03}Z", &s[..4], &s[4..6], &s[6..8], &s[9..11], &s[11..13], &s[13..15], ms % 1000)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_go_there_and_back() {
        for (ms, words) in [(951_782_400_000, "2000-02-29T00:00:00.000Z"), (1_798_277_400_250, "2026-12-26T09:30:00.250Z"), (0, "1970-01-01T00:00:00.000Z")] {
            assert_eq!((iso(ms).as_str(), millis(words)), (words, Some(ms)))
        }
        assert_eq!(millis("2026-12-26T09:30:00Z"), Some(1_798_277_400_000));
        for bad in ["", "2026-12-26", "2026-13-01T00:00:00Z", "2026-12-26T09:30Z", "2026-12-26T09:30:00.é25Z", "x-1-1T0:0:0Z"] {
            assert_eq!(millis(bad), None, "{bad}")
        }
    }
    #[test]
    fn a_mark_is_the_same_however_the_tag_is_written() {
        assert!(mark("\"abc\"") == mark("abc") && mark("abc") != mark("abd") && mark("") > 0);
        let f = File::read("<Key>kalka_storage/canvases/a&amp;b.fig</Key><LastModified>2026-12-26T09:30:00.250Z</LastModified><ETag>&quot;abc&quot;</ETag>").unwrap();
        assert_eq!((f.key.as_str(), mark(&f.tag), f.at), ("kalka_storage/canvases/a&b.fig", mark("abc"), 1_798_277_400_250))
    }
    #[test]
    fn only_documents_have_an_id() {
        assert!(is_id("abc.kalka") && is_id("a b.fig"));
        for bad in ["", ".kalka", "abc.meta.json", "abc.thumb.jpg", "../x.kalka", "a/b.kalka", "...kalka"] {
            assert!(!is_id(bad), "{bad}")
        }
    }
}
