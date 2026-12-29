// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The free catalogue of fonts: Fontsource, which has every family of Google Fonts and others, each with
//! its licence. Its list, the families on their way into the document, and names drawn in their own font.
//! All of it is worked out on threads of its own; the window takes what came when it is woken.
use kalka_here::line::Turn;
use super::fonts::{Added, MOST, kind_of};
use kalka_canvas::Wake;
use kalka_gfx::{Path as Outline, outline_of};
use kalka_net::{Ask, Error, Net};
use serde_json::Value;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Condvar, Mutex};

/// Where the catalogue is. Tests have one of their own.
#[derive(Clone)]
pub struct Hosts {
    pub api: String,
    pub files: String,
    pub notes: String,
}
impl Default for Hosts {
    fn default() -> Hosts {
        Hosts { api: "https://api.fontsource.org/v1".into(), files: "https://cdn.jsdelivr.net/fontsource/fonts".into(), notes: "https://cdn.jsdelivr.net/npm/@fontsource".into() }
    }
}

/// A family of the catalogue.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Free {
    /// Its name in addresses.
    pub id: String,
    pub family: String,
    /// The same in small letters, to find and to sort.
    pub low: String,
    pub license: String,
    pub weights: Vec<u16>,
    pub variable: bool,
    /// From Google Fonts; the others are Fontsource's own.
    pub google: bool,
    /// Its main script.
    script: String,
    /// It has no upright style.
    slanted: bool,
}

const OPEN: [&str; 6] = ["OFL-1.1", "Apache-2.0", "UFL-1.0", "MIT", "CC0-1.0", "Unlicense"];
/// Scripts every download has, when the family does.
const USUAL: [&str; 7] = ["latin", "latin-ext", "vietnamese", "cyrillic", "cyrillic-ext", "greek", "greek-ext"];
/// Characters from here on are in none of them.
const FAR: char = '\u{530}';

/// It can stand in an address and in the name of a file.
fn is_id(s: &str) -> bool {
    (1..=120).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}
fn text<'a>(v: &'a Value, key: &str) -> &'a str {
    v[key].as_str().unwrap_or("")
}
fn license_of(v: &Value) -> Option<&'static str> {
    OPEN.into_iter().find(|l| l.eq_ignore_ascii_case(text(v, "license")))
}

/// The families of the list whose licence is open, by name.
fn read_list(v: &Value) -> Vec<Free> {
    let one = |v: &Value| {
        let (id, family, script) = (text(v, "id"), text(v, "family").trim(), text(v, "defSubset"));
        let plain = !family.is_empty() && family.len() < 100 && !family.contains(['"', '\\', '<', '>']) && !family.contains(char::is_control);
        (is_id(id) && plain).then_some(())?;
        Some(Free {
            id: id.into(),
            family: family.into(),
            low: family.to_lowercase(),
            license: license_of(v)?.into(),
            weights: v["weights"].as_array()?.iter().filter_map(|w| w.as_u64()?.try_into().ok()).collect(),
            variable: v["variable"] == true,
            google: v["type"] == "google",
            slanted: v["styles"].as_array().is_some_and(|s| !s.is_empty() && !s.iter().any(|s| s == "normal")),
            script: if is_id(script) { script } else { "latin" }.into(),
        })
    };
    let mut all: Vec<Free> = v.as_array().into_iter().flatten().filter_map(one).collect();
    all.sort_by(|a, b| a.low.cmp(&b.low));
    all
}

/// A file to download, and what it is.
#[derive(Debug, PartialEq)]
struct Part {
    url: String,
    file: String,
    weight: String,
    italic: bool,
    range: String,
    /// Named after what the family says it has: the file may not be there.
    maybe: bool,
}
/// What can go into a style sheet of the range of a script.
fn range_of<'a>(ranges: &'a Value, script: &str) -> &'a str {
    let range = ranges[script].as_str().or_else(|| ranges[format!("[{script}]")].as_str()).unwrap_or("");
    if range.bytes().all(|b| b.is_ascii_hexdigit() || b"Uu+-, ?".contains(&b)) { range } else { "" }
}
/// The files of a family the catalogue lists none for, which is so of nearly a third of it: they are there all the
/// same, under the names the others have.
fn guess(v: &Value, id: &str, axes: Option<&(&str, String)>, far: &[char], hosts: &Hosts) -> Vec<Part> {
    let mut out: Vec<Part> = vec![];
    let main = text(v, "defSubset");
    let ranges = &v["unicodeRange"];
    let scripts: Vec<&str> = ranges.as_object().into_iter().flatten().map(|(s, _)| s.trim_matches(['[', ']'])).filter(|s| is_id(s)).collect();
    // What is left of the letters of Europe. With a script of thousands of signs, it is as heavy as that script.
    let heavy = scripts.iter().any(|s| s.bytes().all(|b| b.is_ascii_digit()) || ["japanese", "korean", "chinese"].iter().any(|h| s.starts_with(h)));
    let weights: Vec<u16> = v["weights"].as_array().into_iter().flatten().filter_map(|w| w.as_u64()?.try_into().ok()).collect();
    for style in ["normal", "italic"].into_iter().filter(|s| v["styles"].as_array().is_some_and(|a| a.iter().any(|b| b == s))) {
        for script in &scripts {
            let range = range_of(ranges, script);
            if *script != main && !USUAL.contains(script) && !(*script == "extra" && !heavy) && !kalka_web::covers(range, far) {
                continue;
            }
            let mut add = |url: String, file: String, weight: String| out.push(Part { url, file, weight, italic: style == "italic", range: range.into(), maybe: true });
            match axes {
                Some((kind, weights)) => {
                    let file = format!("{script}-{kind}-{style}.woff2");
                    add(format!("{}/{id}:vf@latest/{file}", hosts.files), file, weights.clone())
                }
                None => {
                    for w in &weights {
                        let file = format!("{script}-{w}-{style}.woff2");
                        add(format!("{}/{id}@latest/{file}", hosts.files), file, w.to_string())
                    }
                }
            }
        }
    }
    out
}
/// The files to keep: every weight and style, in the usual scripts and in those the document writes in.
/// `axes` is the kind and the weights of a variable family's files.
fn plan(v: &Value, id: &str, axes: Option<&(&str, String)>, far: &[char], hosts: &Hosts) -> Vec<Part> {
    if v["variants"].as_object().is_none_or(|v| v.is_empty()) {
        return guess(v, id, axes, far, hosts);
    }
    let mut out: Vec<Part> = vec![];
    let main = text(v, "defSubset");
    let ranges = &v["unicodeRange"];
    for (weight, styles) in v["variants"].as_object().into_iter().flatten() {
        if weight.parse::<u16>().is_err() {
            continue;
        }
        for style in ["normal", "italic"] {
            for (script, one) in styles[style].as_object().into_iter().flatten() {
                let range = range_of(ranges, script);
                if !is_id(script) || script != main && !USUAL.contains(&script.as_str()) && !kalka_web::covers(range, far) {
                    continue;
                }
                let part = match axes {
                    Some((kind, weights)) => {
                        let file = format!("{script}-{kind}-{style}.woff2");
                        Part { url: format!("{}/{id}:vf@latest/{file}", hosts.files), file, weight: weights.clone(), italic: style == "italic", range: range.into(), maybe: false }
                    }
                    None => {
                        let found = ["woff2", "woff", "ttf"].into_iter().find_map(|k| Some((k, one["url"][k].as_str().filter(|u| u.starts_with("https://") || u.starts_with(&hosts.files))?)));
                        let Some((kind, url)) = found else { continue };
                        Part { url: url.into(), file: format!("{script}-{weight}-{style}.{kind}"), weight: weight.clone(), italic: style == "italic", range: range.into(), maybe: false }
                    }
                };
                if !out.iter().any(|p| p.file == part.file) {
                    out.push(part)
                }
            }
        }
    }
    out
}
/// The kind of files a variable family has, and its weights.
fn axes(v: &Value) -> Option<(&'static str, String)> {
    let a = v["axes"].as_object()?;
    let end = |k: &str| a.get("wght").and_then(|w| w[k].as_str().map(str::to_string).or_else(|| Some(w[k].as_f64()?.to_string()))?.parse::<f32>().ok()).map(|n| n as u16);
    let weights = match (end("min"), end("max")) {
        (Some(a), Some(b)) => format!("{a} {b}"),
        _ => "400".into(),
    };
    let only = a.contains_key("wght") && a.keys().all(|k| k == "wght" || k == "ital");
    Some((if only { "wght" } else { "standard" }, weights))
}

// ---- the threads

/// Where the font of a name is.
#[derive(Clone, Hash, Debug)]
pub enum Source {
    File(PathBuf, u32),
    /// Its id, and the script, the weight and the style of its file.
    Web(String, String),
}
impl Source {
    pub fn of(f: &Free) -> Source {
        let w = if f.weights.is_empty() || f.weights.contains(&400) { 400 } else { f.weights[0] };
        Source::Web(f.id.clone(), format!("{}-{w}-{}", f.script, if f.slanted { "italic" } else { "normal" }))
    }
}

enum Job {
    List,
    /// Draws words in a font, that many pixels high.
    Look(u64, Source, String, f32),
    Add { tab: u64, font: Free, far: Vec<char> },
    /// Throws away the fonts kept to draw names.
    Clear,
}
enum Got {
    List(Option<Vec<Free>>),
    Look(u64, Option<Outline>),
    /// Too many were asked since.
    Dropped(u64),
    Added(Came),
}
/// A family that came, or why it did not.
pub struct Came {
    pub tab: u64,
    pub font: Free,
    /// Its files, and the words of its licence.
    pub files: Result<(Vec<Added>, String), Why>,
}
/// Why a family did not come.
#[derive(Debug)]
pub enum Why {
    Net(Error),
    /// Its licence is not an open one.
    Shut,
    /// There is no file for it.
    Nothing,
    /// What came is not a font.
    Unfit,
}
impl From<Error> for Why {
    fn from(e: Error) -> Why {
        Why::Net(e)
    }
}
impl std::fmt::Display for Why {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        match self {
            Why::Net(e) => e.fmt(f),
            Why::Shut => f.write_str("Its licence is not an open one."),
            Why::Nothing => f.write_str("Fontsource has no file for this font."),
            Why::Unfit => f.write_str("What Fontsource sent is not a font."),
        }
    }
}

const THREADS: usize = 4;
/// Names waiting to be drawn: the rows of a few screens.
const WAITING: usize = 40;
/// Largest font read to draw a name.
const LOOK: usize = 12 << 20;

struct Desk {
    hosts: Hosts,
    net: Net,
    /// The last asked is done first: it is the one in sight.
    jobs: Mutex<(Vec<Job>, bool)>,
    ready: Condvar,
    /// Where fonts downloaded to draw names are kept.
    folder: Option<PathBuf>,
    looks: Mutex<HashMap<String, Arc<Vec<u8>>>>,
}

#[derive(Default, PartialEq, Clone, Copy, Debug)]
pub enum State {
    #[default]
    Unasked,
    Loading,
    Here,
    Failed,
}

#[derive(Default)]
pub struct Catalogue {
    pub hosts: Hosts,
    pub folder: Option<PathBuf>,
    desk: Option<(Arc<Desk>, Receiver<Got>)>,
    pub list: Vec<Free>,
    pub state: State,
    /// The families on their way, by id.
    pub adding: Vec<String>,
    looks: HashMap<u64, Option<Outline>>,
    asked: RefCell<HashSet<u64>>,
}
impl Drop for Catalogue {
    fn drop(&mut self) {
        if let Some((d, _)) = &self.desk {
            d.net.stop();
            if let Ok(mut j) = d.jobs.lock() {
                *j = (vec![], true)
            }
            d.ready.notify_all()
        }
    }
}
impl Catalogue {
    /// Has the threads ready.
    pub fn open(&mut self, wake: &Wake) {
        if self.desk.is_some() {
            return;
        }
        let (tell, got) = channel();
        let desk = Arc::new(Desk { hosts: self.hosts.clone(), net: Net::new(), jobs: Default::default(), ready: Condvar::new(), folder: self.folder.clone(), looks: Default::default() });
        for _ in 0..THREADS {
            let (d, tell, wake) = (desk.clone(), tell.clone(), wake.clone());
            kalka_here::line::turns(kalka_here::thread::Builder::new(), move || move || work(&d, &tell, &wake)).ok();
        }
        self.desk = Some((desk, got))
    }
    fn ask(&self, j: Job) {
        let Some((d, _)) = &self.desk else { return };
        if let Ok(mut all) = d.jobs.lock() {
            all.0.push(j)
        }
        d.ready.notify_one()
    }
    /// Asks for the list once, and again after a failure.
    pub fn ask_list(&mut self) {
        if matches!(self.state, State::Unasked | State::Failed) {
            self.state = State::Loading;
            self.ask(Job::List)
        }
    }
    #[cfg(test)]
    pub fn looks_empty(&self) -> bool {
        self.looks.values().all(Option::is_none)
    }
    pub fn clear(&mut self) {
        self.ask(Job::Clear)
    }
    pub fn add(&mut self, tab: u64, font: &Free, far: Vec<char>) {
        if !self.adding.contains(&font.id) {
            self.adding.push(font.id.clone());
            self.ask(Job::Add { tab, font: font.clone(), far })
        }
    }
    pub fn named(&self, family: &str) -> Option<&Free> {
        let low = family.to_lowercase();
        self.list.binary_search_by(|f| f.low.cmp(&low)).ok().map(|i| &self.list[i])
    }
    /// Words in a font, that many pixels high, and what names them. Asked the first time: `None` until
    /// they come, and for good when the font has not got the letters.
    pub fn look(&self, s: &Source, words: &str, size: f32) -> Option<(u64, &Outline)> {
        let mut h = DefaultHasher::new();
        (s, words, size.to_bits()).hash(&mut h);
        let key = h.finish();
        match self.looks.get(&key) {
            Some(p) => p.as_ref().map(|p| (key, p)),
            None => {
                if self.desk.is_some() && self.asked.borrow_mut().insert(key) {
                    self.ask(Job::Look(key, s.clone(), words.into(), size))
                }
                None
            }
        }
    }
    /// The font a name was drawn in, once it is here.
    pub fn sampled(&self, id: &str) -> Option<Arc<Vec<u8>>> {
        self.desk.as_ref()?.0.looks.lock().ok()?.get(id).cloned()
    }
    /// Takes what came; answers the families to put in documents.
    pub fn take(&mut self) -> Vec<Came> {
        let got: Vec<Got> = self.desk.as_ref().map(|d| d.1.try_iter().collect()).unwrap_or_default();
        let mut came = vec![];
        for g in got {
            match g {
                Got::List(Some(l)) => (self.list, self.state) = (l, State::Here),
                Got::List(None) => self.state = State::Failed,
                Got::Look(key, p) => {
                    if self.looks.len() > 4000 {
                        self.looks.clear();
                        self.asked.borrow_mut().clear()
                    }
                    self.looks.insert(key, p);
                }
                Got::Dropped(key) => {
                    self.asked.borrow_mut().remove(&key);
                }
                Got::Added(c) => {
                    self.adding.retain(|i| *i != c.font.id);
                    if matches!(c.files, Err(Why::Nothing | Why::Shut)) {
                        // It is not offered again.
                        self.list.retain(|f| f.id != c.font.id)
                    }
                    came.push(c)
                }
            }
        }
        came
    }
}

fn work(d: &Desk, tell: &Sender<Got>, wake: &Wake) -> Turn {
    {
        let (job, old) = {
            let Ok(mut all) = d.jobs.lock() else { return Turn::Over };
            loop {
                if all.1 {
                    return Turn::Over;
                }
                // What the person asked for by a press goes before names.
                let i = all.0.iter().rposition(|j| !matches!(j, Job::Look(..))).or(all.0.len().checked_sub(1));
                if let Some(i) = i {
                    let job = all.0.remove(i);
                    let many = all.0.len().saturating_sub(WAITING);
                    break (job, all.0.drain(..many).collect::<Vec<_>>());
                }
                if kalka_here::BROWSER {
                    return Turn::Idle;
                }
                let Ok(w) = d.ready.wait(all) else { return Turn::Over };
                all = w
            }
        };
        for j in old {
            if let Job::Look(key, ..) = j {
                let _ = tell.send(Got::Dropped(key));
            }
        }
        let got = match job {
            Job::List => Got::List(d.json(&format!("{}/fonts", d.hosts.api)).ok().map(|v| read_list(&v)).filter(|l| !l.is_empty())),
            Job::Look(key, s, words, size) => Got::Look(key, d.look(&s, &words, size)),
            Job::Add { tab, font, far } => {
                let files = d.family(&font, &far);
                Got::Added(Came { tab, font, files })
            }
            Job::Clear => {
                d.clear();
                return Turn::Did;
            }
        };
        if tell.send(got).is_err() {
            return Turn::Over;
        }
        wake()
    }
    Turn::Did
}

impl Desk {
    fn json(&self, url: &str) -> Result<Value, Error> {
        self.net.send(Ask::get(url))?.good()?.json(16 << 20)
    }
    fn file(&self, url: &str, most: usize) -> Result<Vec<u8>, Error> {
        self.net.send(Ask::get(url))?.good()?.bytes(most)
    }

    fn look(&self, s: &Source, words: &str, size: f32) -> Option<Outline> {
        match s {
            Source::File(p, index) => {
                if kalka_here::fs::metadata(p).ok()?.len() > LOOK as u64 {
                    return None;
                }
                outline_of(&kalka_here::fs::read(p).ok()?, *index, words, size)
            }
            Source::Web(id, end) => outline_of(&self.sample(id, end)?, 0, words, size),
        }
    }
    /// The plainest file of a family: kept from one run to the next.
    fn sample(&self, id: &str, end: &str) -> Option<Arc<Vec<u8>>> {
        if let Some(b) = self.looks.lock().ok()?.get(id) {
            return Some(b.clone());
        }
        let kept = self.folder.as_ref().map(|f| f.join(format!("{id}.ttf")));
        let bytes = match kept.as_ref().and_then(|k| kalka_here::fs::read(k).ok()) {
            Some(b) => b,
            None => {
                let b = self.plainest(id, end)?;
                if let (Some(to), Some(folder)) = (&kept, &self.folder) {
                    // Without it, the font is only downloaded again. Another run never reads half of it.
                    let part = folder.join(format!("{id}.{}.part", kalka_here::run_number()));
                    let _ = kalka_here::fs::create_dir_all(folder).and_then(|()| kalka_here::fs::write(&part, &b)).and_then(|()| kalka_here::fs::rename(&part, to));
                }
                b
            }
        };
        let b = Arc::new(bytes);
        let mut all = self.looks.lock().ok()?;
        if all.len() > 60 {
            all.clear()
        }
        all.insert(id.into(), b.clone());
        Some(b)
    }

    /// The file names are drawn with, as an app reads it. As pages have it first, for it is three times lighter and
    /// more families have it; some have only the one file of all their weights, and some no more than the Latin letters.
    fn plainest(&self, id: &str, end: &str) -> Option<Vec<u8>> {
        let latin = end.split('-').rev().take(2).collect::<Vec<_>>();
        let latin = format!("latin-{}-{}", latin.get(1)?, latin[0]);
        let style = end.rsplit('-').next()?;
        let mut all = vec![format!("{id}@latest/{end}.woff2"), format!("{id}@latest/{end}.ttf")];
        if latin != end {
            all.push(format!("{id}@latest/{latin}.woff2"))
        }
        all.push(format!("{id}:vf@latest/latin-wght-{style}.woff2"));
        for name in all {
            match self.file(&format!("{}/{name}", self.hosts.files), LOOK) {
                Ok(b) if kind_of(&b)? == "woff2" => return wuff::decompress_woff2(&b).ok(),
                Ok(b) => return Some(b),
                Err(Error::Status(404, _) | Error::TooBig(_)) => {}
                Err(_) => return None,
            }
        }
        None
    }

    fn clear(&self) {
        if let Ok(mut l) = self.looks.lock() {
            l.clear()
        }
        for f in self.folder.iter().flat_map(kalka_here::fs::read_dir).flatten().flatten().map(|f| f.path()) {
            if f.extension().is_some_and(|e| e == "ttf" || e == "part") {
                let _ = kalka_here::fs::remove_file(f);
            }
        }
    }

    fn family(&self, f: &Free, far: &[char]) -> Result<(Vec<Added>, String), Why> {
        let v = self.json(&format!("{}/fonts/{}", self.hosts.api, f.id))?;
        if license_of(&v).is_none() {
            return Err(Why::Shut);
        }
        let moving = if f.variable { self.json(&format!("{}/variable/{}", self.hosts.api, f.id)).ok().and_then(|v| axes(&v)) } else { None };
        // A family whose variable files are not all there has the others.
        let got = match &moving {
            Some(a) => self.parts(f, plan(&v, &f.id, Some(a), far, &self.hosts)).ok().filter(|g| !g.is_empty()),
            None => None,
        };
        let got = match got {
            Some(g) => g,
            None => self.parts(f, plan(&v, &f.id, None, far, &self.hosts))?,
        };
        if got.is_empty() {
            return Err(Why::Nothing);
        }
        let words = self.file(&format!("{}/{}/LICENSE", self.hosts.notes, f.id), 1 << 20).ok().and_then(|b| String::from_utf8(b).ok()).filter(|s| !s.trim().is_empty());
        let words = words.unwrap_or_else(|| format!("{} is licensed under {1}.\nThe licence's text: https://spdx.org/licenses/{1}.html\nDownloaded from Fontsource: https://fontsource.org/fonts/{2}\n", f.family, f.license, f.id));
        Ok((got, words))
    }
    /// Downloads files, a few at a time. All or none, but for those that may not be there.
    fn parts(&self, f: &Free, parts: Vec<Part>) -> Result<Vec<Added>, Why> {
        let mut out = vec![];
        for some in parts.chunks(6) {
            let got: Vec<_> = kalka_here::thread::scope(|s| {
                let all: Vec<_> = some.iter().map(|p| s.spawn(|| self.file(&p.url, MOST as usize))).collect();
                all.into_iter().map(|t| t.join().unwrap_or(Err(Error::Stopped))).collect()
            });
            for (p, b) in some.iter().zip(got) {
                let bytes = match b {
                    Err(Error::Status(404, _)) if p.maybe => continue,
                    b => b?,
                };
                if kind_of(&bytes).is_none() {
                    return Err(Why::Unfit);
                }
                out.push(Added { family: f.family.clone(), file: p.file.clone(), bytes, weight: p.weight.clone(), italic: p.italic, range: p.range.clone() })
            }
        }
        Ok(out)
    }
}

/// The characters of texts that need more than the usual scripts, each once.
pub fn far_letters<'a>(texts: impl Iterator<Item = &'a str>) -> Vec<char> {
    let all: HashSet<char> = texts.filter(|t| !t.is_ascii()).flat_map(str::chars).filter(|c| *c >= FAR).collect();
    all.into_iter().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_open_families_with_safe_names_are_listed() {
        let one = |id: &str, family: &str, license: &str| json!({"id": id, "family": family, "license": license, "weights": [400, 700], "variable": false, "type": "google", "defSubset": "latin"});
        let l = read_list(&json!([one("b", "Beta", "mit"), one("a", "alpha", "OFL-1.1"), one("../up", "Up", "OFL-1.1"), one("c", "C\"}", "OFL-1.1"), one("d", "D", "Commercial"), 3]));
        assert_eq!(l.iter().map(|f| (f.family.as_str(), f.license.as_str())).collect::<Vec<_>>(), [("alpha", "OFL-1.1"), ("Beta", "MIT")]);
        assert!(read_list(&json!({"error": 1})).is_empty());
    }

    #[test]
    fn a_family_comes_in_the_scripts_the_document_writes_in() {
        let h = Hosts::default();
        let url = |s: &str| json!({"url": {"woff2": format!("https://cdn/{s}.woff2"), "ttf": "file:///etc/passwd"}});
        let v = json!({"defSubset": "latin", "unicodeRange": {"latin": "U+0000-00FF", "arabic": "U+0600-06FF", "[4]": "U+4e00-4eff, U+30??", "greek": "U+0370;} body{"},
            "variants": {"400": {"normal": {"latin": url("l"), "arabic": url("a"), "4": url("c"), "greek": url("g"), "../x": url("x"), "latin-ext": {"url": {"ttf": "http://a/b"}}}}}});
        let names = |far: &[char]| {
            let mut all: Vec<String> = plan(&v, "one", None, far, &h).into_iter().map(|p| p.file).collect();
            all.sort();
            all
        };
        assert_eq!(names(&[]), ["greek-400-normal.woff2", "latin-400-normal.woff2"]);
        assert_eq!(names(&['ア']), ["4-400-normal.woff2", "greek-400-normal.woff2", "latin-400-normal.woff2"]);
        let greek = plan(&v, "one", None, &[], &h).into_iter().find(|p| p.file.starts_with("greek")).unwrap();
        assert_eq!(greek.range, "", "nothing but a range goes into the sheet");
        let a = axes(&json!({"axes": {"opsz": {"min": "14"}, "wght": {"min": "100", "max": "900"}}})).unwrap();
        assert_eq!(a, ("standard", "100 900".into()));
        assert!(plan(&v, "one", Some(&a), &['ب'], &h).iter().any(|p| p.url == "https://cdn.jsdelivr.net/fontsource/fonts/one:vf@latest/arabic-standard-normal.woff2"));
    }

    #[test]
    fn a_family_with_no_file_listed_has_those_it_says() {
        let h = Hosts::default();
        let one = |far: &[char], more: &str, axes: Option<&(&str, String)>| {
            let v = json!({"defSubset": "latin", "weights": [400, 700], "styles": ["normal"], "variants": {}, "unicodeRange": {"latin": "U+0000-00FF", "hebrew": "U+0590-05FF", "extra": "U+0100-0130;}", "../x": "U+0", more: "U+3000-30FF"}});
            plan(&v, "one", axes, far, &h).into_iter().map(|p| (p.url.rsplit_once("fonts/").unwrap().1.to_string(), p.range)).collect::<Vec<_>>()
        };
        let names = |all: Vec<(String, String)>| all.into_iter().map(|a| a.0).collect::<std::collections::BTreeSet<_>>().into_iter().collect::<Vec<_>>();
        let plain = one(&[], "greek", None);
        assert!(plain.iter().all(|p| !p.1.contains(';')), "nothing but a range goes into the sheet");
        assert_eq!(names(one(&['א'], "far", None)), ["one@latest/extra-400-normal.woff2", "one@latest/extra-700-normal.woff2", "one@latest/hebrew-400-normal.woff2", "one@latest/hebrew-700-normal.woff2", "one@latest/latin-400-normal.woff2", "one@latest/latin-700-normal.woff2"]);
        assert_eq!(names(one(&['ア'], "[4]", Some(&("wght", "50 300".into())))), ["one:vf@latest/4-wght-normal.woff2", "one:vf@latest/latin-wght-normal.woff2"], "the rest of a script of thousands of signs is heavy");
    }
}
