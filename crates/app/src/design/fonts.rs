// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The fonts a text can take: those of the computer, read once on a thread of their own, and those the
//! document brings.
use crate::bell::Tone;
use kalka_doc::{Id, Sheet};
use super::catalogue::{Came, Catalogue, Free, far_letters};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use kalka_here::fs::File;
use std::io::{Cursor, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, channel};

#[derive(Clone, PartialEq, Debug)]
pub struct Family {
    pub name: String,
    /// The weights there are, in order; the two ends of one that has them all.
    pub weights: Vec<u16>,
    pub any_weight: bool,
    /// The same name in small letters, to find and to sort.
    pub low: String,
    /// Its plainest face: the file, and which one it is there.
    pub file: Option<(PathBuf, u32)>,
}

#[derive(Default)]
pub struct Fonts {
    asked: Option<Receiver<Vec<Family>>>,
    pub all: Vec<Family>,
    line: Option<Line>,
    pub web: Catalogue,
    /// The list of the catalogue was asked since a list of fonts was opened.
    asked_web: bool,
    /// The family chosen for these texts, on its way.
    pub(super) wanted: Option<(u64, String, Vec<Id>)>,
}
type Batch = (u64, Vec<Option<Added>>);
type Line = (Sender<Batch>, Receiver<Batch>);
impl Fonts {
    /// Reads the computer's fonts, the first time a text is picked.
    pub fn start(&mut self, wake: &kalka_canvas::Wake) {
        if self.asked.is_none() {
            let (tell, got) = channel();
            self.asked = Some(got);
            let wake = wake.clone();
            kalka_here::thread::spawn(move || {
                if tell.send(computer(kalka_sys::font_folders())).is_ok() {
                    wake()
                }
            });
        }
        if let Some(v) = self.asked.as_ref().and_then(|a| a.try_iter().last()) {
            self.all = v
        }
    }
    /// Has the catalogue at hand while a list of fonts is open.
    pub fn browse(&mut self, open: bool, online: bool, wake: &kalka_canvas::Wake) {
        if open {
            self.web.open(wake)
        }
        if open && online && !self.asked_web {
            self.web.ask_list()
        }
        self.asked_web = open && online
    }
    pub fn of(&self, name: &str) -> Option<&Family> {
        let low = name.to_lowercase();
        self.all.binary_search_by(|f| f.low.cmp(&low)).ok().map(|i| &self.all[i])
    }
}

/// The families a document brings with it.
pub fn brought(sheets: &[Sheet]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for s in sheets {
        for part in s.css.split("@font-face").skip(1) {
            let Some((_, body)) = part.split_once('{') else { continue };
            let body = body.split('}').next().unwrap_or("");
            if let Some(f) = kalka_doc::decls(body).find(|d| d.0 == "font-family") {
                let f = kalka_style::letters::unquoted(f.1);
                if !f.is_empty() && !out.contains(&f) {
                    out.push(f)
                }
            }
        }
    }
    out.sort();
    out
}

fn computer(folders: Vec<PathBuf>) -> Vec<Family> {
    let mut all: BTreeMap<String, Family> = BTreeMap::new();
    // Always there: the canvas has it inside.
    all.insert("inter".into(), Family { name: "Inter".into(), weights: vec![100, 900], any_weight: true, low: "inter".into(), file: None });
    // How far from a plain face the one kept to show a name is.
    let mut off: BTreeMap<String, u16> = BTreeMap::new();
    let mut left: Vec<(PathBuf, u8)> = folders.into_iter().map(|f| (f, 0)).collect();
    while let Some((folder, deep)) = left.pop() {
        for f in kalka_here::fs::read_dir(folder).into_iter().flatten().flatten() {
            let p = f.path();
            if kalka_here::is_dir(&p) {
                if deep < 6 {
                    left.push((p, deep + 1))
                }
            } else if p.extension().is_some_and(|e| ["ttf", "otf", "ttc", "otc"].iter().any(|k| e.eq_ignore_ascii_case(k))) {
                for (at, Face { name, weights, any, italic }) in File::open(&p).ok().and_then(|mut f| faces(&mut f)).unwrap_or_default().into_iter().enumerate() {
                    // The system hides those whose name starts with a dot.
                    if name.is_empty() || name.starts_with('.') {
                        continue;
                    }
                    let low = name.to_lowercase();
                    let f = all.entry(low.clone()).or_insert_with(|| Family { name, weights: vec![], any_weight: false, low: low.clone(), file: None });
                    let far = italic as u16 * 1000 + if any { 0 } else { weights[0].abs_diff(400) };
                    if off.get(&low).is_none_or(|o| far < *o) {
                        f.file = Some((p.clone(), at as u32));
                        off.insert(low, far);
                    }
                    if any {
                        (f.weights, f.any_weight) = (weights, true)
                    } else if !f.any_weight {
                        f.weights.extend(weights);
                        f.weights.sort();
                        f.weights.dedup()
                    }
                }
            }
        }
    }
    all.into_values().collect()
}

/// One face of a file.
#[derive(Debug)]
struct Face {
    name: String,
    /// Its weight, or the two ends of those it has.
    weights: Vec<u16>,
    any: bool,
    italic: bool,
}
/// Each face of a file. Only the few tables that say it are read: the fonts of a computer weigh
/// gigabytes.
fn faces(f: &mut (impl Read + Seek)) -> Option<Vec<Face>> {
    let head = part(f, 0, 12)?;
    let starts: Vec<u32> = if &head[..4] == b"ttcf" {
        let n = u32_at(&head, 8)?.min(64);
        let b = part(f, 12, n as usize * 4)?;
        (0..n as usize).filter_map(|i| u32_at(&b, i * 4)).collect()
    } else {
        vec![0]
    };
    Some(starts.into_iter().filter_map(|s| face(f, s)).collect())
}
fn face(f: &mut (impl Read + Seek), start: u32) -> Option<Face> {
    let n = u16_at(&part(f, start as u64, 12)?, 4)?.min(256) as usize;
    let list = part(f, start as u64 + 12, n * 16)?;
    let mut table = |tag: &[u8; 4], most: usize| {
        let r = (0..n).map(|i| i * 16).find(|i| &list[*i..i + 4] == tag)?;
        part(f, u32_at(&list, r + 8)? as u64, (u32_at(&list, r + 12)? as usize).min(most))
    };
    let name = family(&table(b"name", 1 << 18)?)?;
    let os = table(b"OS/2", 64).unwrap_or_default();
    let weight = u16_at(&os, 4).filter(|w| (1..=1000).contains(w)).unwrap_or(400);
    let italic = u16_at(&os, 62).is_some_and(|s| s & 1 == 1);
    let axis = table(b"fvar", 4096).and_then(|t| {
        let (at, count, size) = (u16_at(&t, 4)? as usize, u16_at(&t, 8)? as usize, u16_at(&t, 10)? as usize);
        let a = (0..count).map(|i| at + i * size).find(|a| t.get(*a..a + 4) == Some(b"wght"))?;
        Some(vec![u16_at(&t, a + 4)?, u16_at(&t, a + 12)?])
    });
    let any = axis.is_some();
    Some(Face { name, weights: axis.unwrap_or(vec![weight]), any, italic })
}
/// The name of a family in English: the one that covers all its weights before the older one.
fn family(t: &[u8]) -> Option<String> {
    let (n, words) = (u16_at(t, 2)? as usize, u16_at(t, 4)? as usize);
    let mut best: Option<(u8, String)> = None;
    for i in (0..n).map(|i| 6 + i * 12) {
        let [platform, _, language, id, long, at] = [0, 2, 4, 6, 8, 10].map(|o| u16_at(t, i + o).unwrap_or(0));
        if !matches!(id, 1 | 16) {
            continue;
        }
        let rank = (id == 16) as u8 * 4 + (platform == 3 && language == 0x409) as u8 * 2 + (platform == 3) as u8;
        if best.as_ref().is_some_and(|b| b.0 >= rank) {
            continue;
        }
        let Some(b) = t.get(words + at as usize..words + at as usize + long as usize) else { continue };
        let s = if platform == 1 {
            if !b.is_ascii() {
                continue;
            }
            String::from_utf8_lossy(b).into_owned()
        } else {
            String::from_utf16_lossy(&b.chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect::<Vec<_>>())
        };
        best = Some((rank, s.trim().to_string()))
    }
    best.map(|b| b.1)
}
fn part(f: &mut (impl Read + Seek), at: u64, long: usize) -> Option<Vec<u8>> {
    let mut b = vec![0; long];
    f.seek(SeekFrom::Start(at)).ok()?;
    f.read_exact(&mut b).ok()?;
    Some(b)
}
fn u16_at(b: &[u8], i: usize) -> Option<u16> {
    Some(u16::from_be_bytes(b.get(i..i + 2)?.try_into().ok()?))
}
fn u32_at(b: &[u8], i: usize) -> Option<u32> {
    Some(u32::from_be_bytes(b.get(i..i + 4)?.try_into().ok()?))
}

// ---- fonts a person adds: they go with the document, in `fonts/`, as the official app keeps them

const SHEET: &str = "fonts/fonts.css";
const LIST: &str = "fonts/fonts.json";

/// A font file read, ready to go with the document.
pub struct Added {
    pub family: String,
    pub file: String,
    pub bytes: Vec<u8>,
    pub weight: String,
    pub italic: bool,
    /// The characters it is for; empty for all.
    pub range: String,
}
impl Added {
    /// A font that came from the site of a page. Its name says what it is, as a family has several.
    pub fn from_site(f: kalka_web::Font) -> Option<Added> {
        let mark = &kalka_files::sha1_hex(&f.bytes)[..8];
        let file = format!("{}-{}-{mark}.{}", f.weight.replace(' ', "-"), if f.italic { "italic" } else { "normal" }, kind_of(&f.bytes)?);
        Some(Added { family: f.family, file, bytes: f.bytes, weight: f.weight, italic: f.italic, range: f.range })
    }
}
/// The file a document has for a family, the closest to a weight, as a font anything reads.
pub fn face_of(tab: &crate::state::Tab, family: &str, weight: u16) -> Option<Vec<u8>> {
    let mut best: Option<(u16, String)> = None;
    for s in tab.edit.doc.sheets() {
        for part in s.css.split("@font-face").skip(1) {
            let body = part.split_once('{').map_or("", |p| p.1).split('}').next().unwrap_or("");
            let said = |n: &str| kalka_doc::decls(body).find(|d| d.0 == n).map_or("", |d| d.1);
            // The letters of names are in the first file, the one of latin when they are split.
            let range = said("unicode-range");
            if !kalka_style::letters::unquoted(said("font-family")).eq_ignore_ascii_case(family) || said("font-style") == "italic" || !(range.is_empty() || kalka_web::covers(range, &['a'])) {
                continue;
            }
            let all: Vec<u16> = said("font-weight").split_whitespace().filter_map(|w| w.parse().ok()).collect();
            let (low, high) = (all.first().copied().unwrap_or(400), all.last().copied().unwrap_or(400));
            let far = weight.abs_diff(weight.clamp(low, high.max(low)));
            let Some(url) = said("src").split_once("url(").map(|u| u.1.split(')').next().unwrap_or("").trim_matches(['"', '\'', ' '])) else { continue };
            if best.as_ref().is_none_or(|b| far < b.0) {
                best = Some((far, beside(&s.file, url)))
            }
        }
    }
    let bytes = tab.files.read(&best?.1)?;
    match kind_of(&bytes)? {
        "woff" => wuff::decompress_woff1(&bytes).ok(),
        "woff2" => wuff::decompress_woff2(&bytes).ok(),
        _ => Some(bytes),
    }
}
/// A file named from a sheet, by its place in the document.
fn beside(sheet: &str, url: &str) -> String {
    let mut at: Vec<&str> = sheet.split('/').collect();
    at.pop();
    for part in url.split(['?', '#']).next().unwrap_or("").split('/') {
        match part {
            ".." => {
                at.pop();
            }
            "." | "" => {}
            p => at.push(p),
        }
    }
    at.join("/")
}

/// Largest file taken: the great Chinese and Japanese families are near 20 MB.
pub const MOST: u64 = 40 << 20;

/// The kind of a font file by its first bytes: one that pages open.
pub fn kind_of(b: &[u8]) -> Option<&'static str> {
    match b.get(..4)? {
        b"wOFF" => Some("woff"),
        b"wOF2" => Some("woff2"),
        b"OTTO" => Some("otf"),
        [0, 1, 0, 0] | b"true" => Some("ttf"),
        // Pages open a collection nowhere.
        _ => None,
    }
}
fn read(p: &Path) -> Option<Added> {
    let mut bytes = vec![];
    File::open(p).ok()?.take(MOST + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > MOST {
        return None;
    }
    let end = kind_of(&bytes)?;
    let plain = match end {
        "woff" => Some(wuff::decompress_woff1(&bytes).ok()?),
        "woff2" => Some(wuff::decompress_woff2(&bytes).ok()?),
        _ => None,
    };
    let f = faces(&mut Cursor::new(plain.as_deref().unwrap_or(&bytes)))?.into_iter().next().filter(|f| !f.name.is_empty())?;
    let weight = f.weights.iter().map(u16::to_string).collect::<Vec<_>>().join(" ");
    let file = format!("{}-{}{}.{end}", folder(&f.name), weight.replace(' ', "-"), if f.italic { "-italic" } else { "" });
    Some(Added { family: f.name, file, bytes, weight, italic: f.italic, range: String::new() })
}
/// A family's folder: small letters and digits joined by dashes, other scripts kept.
fn folder(family: &str) -> String {
    let words: Vec<String> = family.to_lowercase().split(|c: char| !(c.is_ascii_alphanumeric() || c as u32 > 0xbf)).filter(|w| !w.is_empty()).map(String::from).collect();
    if words.is_empty() { "font".into() } else { words.join("-") }
}

impl crate::Kalka {
    pub(crate) fn read_fonts(&mut self, tab: u64, files: Vec<PathBuf>) {
        let (tell, wake) = (self.design.fonts.line.get_or_insert_with(channel).0.clone(), self.wake.clone());
        kalka_here::thread::spawn(move || {
            if tell.send((tab, files.iter().map(|p| read(p)).collect())).is_ok() {
                wake()
            }
        });
    }
    pub(crate) fn take_fonts(&mut self) {
        let got: Vec<Batch> = self.design.fonts.line.as_ref().map(|l| l.1.try_iter().collect()).unwrap_or_default();
        for (tab, all) in got {
            if all.iter().any(Option::is_none) {
                self.say_so(Tone::Wrong, crate::t("Some files are not fonts Kalka can keep.").into())
            }
            let all: Vec<Added> = all.into_iter().flatten().collect();
            let picked = if self.now().care.id == tab { self.in_hand() } else { vec![] };
            self.keep_fonts(tab, &all, None, &picked)
        }
        let came = self.design.fonts.web.take();
        let (good, bad) = (came.iter().filter(|c| c.files.is_ok()).count(), came.iter().any(|c| c.files.is_err()));
        for Came { tab, font, files } in came {
            let wanted = self.design.fonts.wanted.take_if(|w| w.0 == tab && w.1 == font.id);
            match files {
                Ok((all, words)) => {
                    let from = self.tabs.iter().find(|t| t.care.id == tab).map_or(0, |t| t.edit.doc.rev());
                    self.keep_fonts(tab, &all, Some((&font, &words)), &wanted.map(|w| w.2).unwrap_or_default());
                    crate::agent::craft::came(self, tab, &font.id, from)
                }
                Err(e) => self.say_so(Tone::Wrong, crate::words::say("{0} could not be added. {1}", &[&font.family, &crate::words::why(&e.to_string())])),
            }
        }
        if good > 0 || bad {
            super::lacks::came(self, good, bad)
        }
    }
    /// Downloads a family of the catalogue into the document on screen. `uses`: the picked texts take it.
    pub(super) fn add_free(&mut self, id: &str, uses: bool) {
        let Some(font) = self.design.fonts.web.list.iter().find(|f| f.id == id).cloned() else { return };
        if uses {
            // The last one asked for is the one these texts take.
            self.design.fonts.wanted = Some((self.now().care.id, font.id.clone(), self.in_hand()))
        }
        self.free_font(self.tab, &font)
    }
    /// The same into the document of a tab.
    pub(crate) fn free_font(&mut self, i: usize, font: &Free) {
        let tab = &self.tabs[i];
        let doc = &tab.edit.doc;
        // Every page: the family is for the whole document.
        let far = far_letters(doc.pages().iter().flat_map(|p| doc.walk(p.body)).map(|i| doc.node(i).text()));
        self.design.fonts.web.add(tab.care.id, font, far)
    }
    /// Puts fonts in a document, in one step of undo with the texts that take them, if still picked.
    pub(super) fn keep_fonts(&mut self, tab: u64, all: &[Added], free: Option<(&Free, &str)>, texts: &[Id]) {
        let Some(i) = self.tabs.iter().position(|t| t.care.id == tab) else { return };
        let Some(family) = all.first().map(|a| a.family.clone()) else { return };
        let still = i == self.tab && !texts.is_empty() && self.in_hand() == texts;
        let t = &mut self.tabs[i];
        let (css, list) = with(t, all, free.map(|f| f.0));
        for a in all {
            t.files.add(&format!("fonts/{}/{}", folder(&a.family), a.file), &a.bytes)
        }
        if let Some((f, words)) = free {
            t.files.add(&format!("fonts/{}/{LICENSE}", folder(&f.family)), words.as_bytes())
        }
        t.files.add(LIST, list.as_bytes());
        if still {
            return self.redesign("Add a font", false, |p| {
                p.e.doc.set_sheet(SHEET, &css);
                p.act(super::write::Act::Family(family))
            });
        }
        // A gesture under way takes it into its own step.
        let alone = !t.edit.doc.is_editing();
        if alone {
            t.edit.doc.begin("Add a font")
        }
        t.edit.doc.set_sheet(SHEET, &css);
        if alone {
            t.edit.doc.commit()
        }
    }
}
const LICENSE: &str = "LICENSE.txt";

/// A sheet without the faces whose files are in a folder of `fonts/`.
fn without(css: &str, folder: &str) -> String {
    let place = format!("../fonts/{folder}/");
    let mut out = String::new();
    let mut rest = css;
    while let Some(at) = rest.find("@font-face") {
        let end = rest[at..].find('}').map_or(rest.len(), |e| at + e + 1);
        out += &rest[..at];
        if rest[at..end].contains(&place) {
            rest = rest[end..].strip_prefix('\n').unwrap_or(&rest[end..])
        } else {
            out += &rest[at..end];
            rest = &rest[end..]
        }
    }
    out + rest
}
/// The document's sheet and list of fonts with these. A family of the catalogue takes the place of the
/// one of its name.
fn with(tab: &crate::state::Tab, all: &[Added], free: Option<&Free>) -> (String, String) {
    let quote = |s: &str| Value::from(s).to_string();
    let mut css = tab.edit.doc.sheets().iter().find(|s| s.file == SHEET).map(|s| s.css.to_string()).unwrap_or_default();
    let list = tab.files.read(LIST).and_then(|b| serde_json::from_slice(&b).ok());
    let mut list: serde_json::Map<String, Value> = list.unwrap_or_default();
    list.entry("version").or_insert(1.into());
    if css.is_empty() {
        // Saving keeps the files whose address is in a sheet: the list has to be there.
        css.push_str("/* Listed in ../fonts/fonts.json */\n")
    }
    let families = list.entry("families").or_insert(json!([]));
    if !families.is_array() {
        *families = json!([])
    }
    let families = families.as_array_mut().expect("made one just above");
    if let Some(f) = free {
        let place = folder(&f.family);
        css = without(&css, &place);
        let note = format!("/* Its licence: ../fonts/{place}/{LICENSE} */\n");
        if !css.contains(&note) {
            css += &note
        }
        families.retain(|x| x["family"] != f.family.as_str());
        families.push(json!({ "family": f.family, "source": "fontsource", "license": f.license, "catalogueId": f.id, "faces": [] }))
    }
    for a in all {
        let url = format!("../fonts/{}/{}", folder(&a.family), a.file);
        if css.contains(&url) {
            continue;
        }
        let style = if a.italic { "italic" } else { "normal" };
        let kind = match a.file.rsplit('.').next() {
            Some("otf") => "opentype",
            Some("ttf") | None => "truetype",
            Some(k) => k,
        };
        let range = if a.range.is_empty() { String::new() } else { format!("  unicode-range: {};\n", a.range) };
        css.push_str(&format!("@font-face {{\n  font-family: {};\n  src: url(\"{url}\") format(\"{kind}\");\n  font-weight: {};\n  font-style: {style};\n  font-display: swap;\n{range}}}\n", quote(&a.family), a.weight));
        let mut face = json!({ "file": a.file, "weight": a.weight, "style": style });
        if !a.range.is_empty() {
            face["unicodeRange"] = a.range.as_str().into()
        }
        match families.iter_mut().find(|f| f["family"] == a.family.as_str()).and_then(|f| f["faces"].as_array_mut()) {
            Some(f) => {
                // Listed before an undo took it out of the sheet.
                f.retain(|x| x["file"] != a.file.as_str());
                f.push(face)
            }
            None => families.push(json!({ "family": a.family, "source": "file", "license": null, "faces": [face] })),
        }
    }
    (css, serde_json::to_string_pretty(&list).unwrap_or_default() + "\n")
}

pub const WEIGHTS: [(u16, &str); 9] = [(100, "Thin"), (200, "Extra light"), (300, "Light"), (400, "Regular"), (500, "Medium"), (600, "Semi bold"), (700, "Bold"), (800, "Extra bold"), (900, "Black")];
/// The word for a weight, or its number when none is close.
pub fn weight_name(w: f32) -> String {
    WEIGHTS.iter().find(|n| n.0 as f32 == w).map_or(w.to_string(), |n| crate::t(n.1).into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_font_says_its_family_and_its_weights() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../canvas/fonts");
        let read = |f: &str| faces(&mut File::open(dir.join(f)).unwrap());
        let all = read("inter.ttf").unwrap();
        assert_eq!(all.len(), 1);
        assert!(all[0].name.starts_with("Inter"), "{all:?}");
        assert!(read("../Cargo.toml").is_none_or(|v| v.is_empty()));
        let f = Fonts { all: computer(vec![dir]), ..Fonts::default() };
        assert!(f.of("inter").is_some_and(|f| f.any_weight));
    }
    /// Added, seen by the canvas and the panel, saved with the document, and there once it is opened again.
    #[test]
    fn a_font_added_goes_with_the_document() {
        let mut d = kalka_files::blank();
        let body = d.pages()[0].body;
        d.read_nodes("<div style='width:400px;height:200px'><p data-kalka-name='Words'>Hello</p></div>", body);
        d.start_history();
        let mut k = crate::Kalka::new(std::sync::Arc::new(|| {}));
        k.add(crate::state::Tab::new(d, None));
        let mut h = kalka_ui::Harness::new(k, 1200.0, 800.0);
        if !h.open_gpu() {
            return;
        }
        let e = &mut h.app.now_mut().edit;
        let id = e.doc.walk(body).find(|i| e.doc.layer_name(*i) == "Words").unwrap();
        e.pick([id]);
        h.until(|k| k.design.reader.seen.as_ref().is_some_and(|s| s.is_text()));
        let font = Path::new(env!("CARGO_MANIFEST_DIR")).join("../gfx/fonts");
        let font = kalka_here::fs::read_dir(font).unwrap().flatten().map(|f| f.path()).find(|p| p.to_string_lossy().contains("bricolage")).unwrap();
        let tab = h.app.now().care.id;
        h.app.read_fonts(tab, vec![font, "Cargo.toml".into()]);
        h.until(|k| !k.now().edit.doc.style(id, "font-family").is_empty());
        assert!(h.app.notice.is_some());
        let family = kalka_style::letters::unquoted(h.app.now().edit.doc.style(id, "font-family"));
        assert!(family.starts_with("Bricolage"), "{family}");
        assert_eq!(brought(h.app.now().edit.doc.sheets()), [family.as_str()]);

        let to = std::env::temp_dir().join(format!("kalka-font-{}.kalka", kalka_here::run_number()));
        let files = h.app.now().files.clone();
        let file = with(h.app.now(), &[], None).1;
        let file: serde_json::Value = serde_json::from_str(&file).unwrap();
        let file = format!("fonts/{}/{}", folder(&family), file["families"][0]["faces"][0]["file"].as_str().unwrap());
        let added = [LIST.to_string(), file].map(|f| (f.clone(), files.read(&f).unwrap().into())).into();
        kalka_files::Folder::default().save_as(&kalka_files::Copier::default().copy(&h.app.now().edit.doc), &added, &to).unwrap();
        let (d, f) = kalka_files::open(&to).unwrap();
        assert_eq!(brought(d.sheets()), [family.as_str()]);
        let list: serde_json::Value = serde_json::from_slice(&f.read(LIST).unwrap()).unwrap();
        let face = &list["families"][0]["faces"][0];
        assert!(f.read(&format!("fonts/{}/{}", folder(&family), face["file"].as_str().unwrap())).is_some_and(|b| b.len() > 1000));
        kalka_here::fs::remove_file(&to).unwrap();
        // Undo takes it away from the text and from the document.
        h.app.now_mut().edit.undo();
        assert!(brought(h.app.now().edit.doc.sheets()).is_empty());
    }
    #[test]
    fn a_document_brings_fonts() {
        let s = Sheet { css: "@font-face{font-family:\"My Font\";src:url(a.woff2)} .a{} @font-face { font-family: Other }".into(), ..sheet() };
        assert_eq!(brought(&[s]), ["My Font", "Other"]);
    }
    fn sheet() -> Sheet {
        let mut d = kalka_doc::Doc::new();
        d.read_sheet("styles.css", "");
        d.sheets()[0].clone()
    }
}
