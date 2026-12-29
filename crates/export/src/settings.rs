// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The files a layer or a page is exported as. They are written on it, so they travel with the document.
use crate::{File, Format, safe_name};
use kalka_doc::{Doc, Id};
use kalka_style::{props, value};
use serde_json::{Value, json};

const KEY: &str = "exportSettings";
/// The longest film, in seconds.
pub const LONGEST: f32 = 60.0;
/// The scales a person can type.
pub const SCALES: std::ops::RangeInclusive<f32> = 0.01..=1024.0;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Setting {
    pub format: Format,
    pub scale: f32,
    /// Of a film: pictures a second.
    pub fps: u32,
    /// Of a film, in seconds; 0 for as long as its animations.
    pub length: f32,
    pub quality: Quality,
    /// Of a GIF: it plays one time.
    pub once: bool,
    /// Of a film with sounds: without them.
    pub mute: bool,
}
/// How near a film is to what is drawn, against how much it weighs.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Quality {
    Light,
    #[default]
    Good,
    Best,
}
impl Default for Setting {
    fn default() -> Setting {
        Setting::of(Format::Png)
    }
}
impl Setting {
    pub fn of(format: Format) -> Setting {
        Setting { format, scale: 1.0, fps: format.paces()[2], length: 0.0, quality: Quality::Good, once: false, mute: false }
    }
    /// The same as another format, which may not have its pace.
    pub fn turned(self, format: Format) -> Setting {
        let fps = format.paces().into_iter().min_by_key(|p| p.abs_diff(self.fps)).unwrap_or(self.fps);
        Setting { format, fps, ..self }
    }
}

pub fn read_settings(d: &Doc, id: Id) -> Vec<Setting> {
    let Some(Value::Array(all)) = props::member(d, id, KEY) else { return vec![] };
    let one = |v: &Value| {
        let format = *PANEL.iter().find(|f| Some(f.id()) == v["format"].as_str())?;
        let scale = v["scale"].as_f64().map_or(1.0, |s| s as f32);
        let fps = v["fps"].as_u64().filter(|f| format.paces().contains(&(*f as u32))).map_or(format.paces()[2], |f| f as u32);
        let length = v["length"].as_f64().map_or(0.0, |s| (s as f32).clamp(0.0, LONGEST));
        let quality = match v["quality"].as_str() {
            Some("light") => Quality::Light,
            Some("best") => Quality::Best,
            _ => Quality::Good,
        };
        let is = |n: &str| v[n].as_bool().unwrap_or(false);
        Some(Setting { format, scale: scale.clamp(*SCALES.start(), *SCALES.end()), fps, length, quality, once: is("once"), mute: is("mute") })
    };
    all.iter().filter_map(one).collect()
}
/// Inside a step of the caller's.
pub fn write_settings(d: &mut Doc, id: Id, all: &[Setting]) {
    let one = |s: &Setting| {
        let mut v = json!({ "scale": props::num(s.scale), "format": s.format.id() });
        if s.format.is_film() {
            v["fps"] = s.fps.into();
            if s.length > 0.0 {
                v["length"] = props::num(s.length)
            }
            match s.quality {
                Quality::Light => v["quality"] = "light".into(),
                Quality::Good => {}
                Quality::Best => v["quality"] = "best".into(),
            }
            [("once", s.once), ("mute", s.mute)].into_iter().filter(|x| x.1).for_each(|(n, _)| v[n] = true.into())
        }
        v
    };
    let list = (!all.is_empty()).then(|| all.iter().map(one).collect::<Value>());
    props::set(d, id, [(KEY, list)])
}

/// The formats the panel offers, in its order.
pub const PANEL: [Format; 10] =
    [Format::Png, Format::Jpg, Format::Webp, Format::Svg, Format::Pdf, Format::Pptx, Format::Html, Format::Mp4, Format::Webm, Format::Gif];

/// The file a layer becomes, without its extension: a picture says its scale.
pub fn file_stem(name: &str, s: Setting) -> String {
    safe_name(&if s.format.is_picture() { format!("{name}@{}x", value::show(s.scale, 2)) } else { name.into() })
}

/// Files that travel as one: a page beside the images it links, or several exports. Two of one name are told
/// apart by a number. `None` for no file.
pub fn pack(mut sets: Vec<Vec<File>>, archive: &str) -> Option<File> {
    sets.retain(|s| !s.is_empty());
    if let [one] = &mut sets[..]
        && one.len() == 1
    {
        return one.pop();
    }
    let stem = |p: &str| p.rsplit_once('.').map_or(p, |x| x.0).to_string();
    let name = match &sets[..] {
        [] => return None,
        [one] => stem(&one[0].path),
        _ => archive.into(),
    };
    let mut all: Vec<File> = vec![];
    for f in sets.into_iter().flatten() {
        // What two exports share, such as an image both link to, is there once.
        if all.contains(&f) {
            continue;
        }
        let (stem, dot) = f.path.rsplit_once('.').map_or((f.path.clone(), String::new()), |(a, b)| (a.into(), format!(".{b}")));
        let mut path = f.path;
        let mut n = 2;
        while all.iter().any(|x| x.path == path) {
            path = format!("{stem} ({n}){dot}");
            n += 1
        }
        all.push(File { path, bytes: f.bytes })
    }
    archive_of(&all, &name)
}
/// Files as they are, in one archive.
pub fn archive_of(files: &[File], name: &str) -> Option<File> {
    let mut zip = kalka_files::Writer::new(Vec::new());
    for f in files {
        zip.add(&f.path, &f.bytes).ok()?
    }
    Some(File { path: format!("{name}.zip"), bytes: zip.end().ok()?.0 })
}
