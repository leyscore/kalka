// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a prototype is shown on: a device's screen, its case and the colour behind.
use crate::links::of_page;
use kalka_doc::Doc;
use kalka_style::Rgba;
use kalka_style::props::{self, color, color_of, num, num_of, text_of};
use serde_json::{Value, json};

/// A device the menu offers: its name in files, its name for people, its screen.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Preset {
    pub word: &'static str,
    pub label: &'static str,
    pub w: f32,
    pub h: f32,
}
const fn of(word: &'static str, label: &'static str, w: f32, h: f32) -> Preset {
    Preset { word, label, w, h }
}
pub const PRESETS: &[Preset] = &[
    of("IPHONE_16", "iPhone 16", 393.0, 852.0),
    of("IPHONE_16_PRO_MAX", "iPhone 16 Pro Max", 440.0, 956.0),
    of("IPHONE_SE", "iPhone SE", 375.0, 667.0),
    of("ANDROID_COMPACT", "Android Compact", 412.0, 917.0),
    of("ANDROID_MEDIUM", "Android Medium", 700.0, 840.0),
    of("IPAD_MINI", "iPad mini 8.3", 744.0, 1133.0),
    of("IPAD_PRO_11", "iPad Pro 11\"", 834.0, 1194.0),
    of("MACBOOK_AIR", "MacBook Air", 1280.0, 832.0),
    of("DESKTOP", "Desktop", 1440.0, 1024.0),
];

#[derive(Clone, PartialEq, Debug)]
pub struct Device {
    /// Perhaps one this app does not offer.
    pub word: String,
    /// Of its screen, upright.
    pub w: f32,
    pub h: f32,
    /// Lying on its side.
    pub turned: bool,
}
impl From<Preset> for Device {
    fn from(p: Preset) -> Device {
        Device { word: p.word.into(), w: p.w, h: p.h, turned: false }
    }
}
impl Device {
    /// Its screen as it is held.
    pub fn size(&self) -> (f32, f32) {
        if self.turned { (self.h, self.w) } else { (self.w, self.h) }
    }
    pub fn label(&self) -> String {
        PRESETS.iter().find(|p| p.word == self.word).map_or_else(|| self.word.replace('_', " "), |p| p.label.into())
    }
    /// The case around it; a bare size has none.
    pub fn case(&self) -> Option<Case> {
        let is = |words: &[&str]| words.iter().any(|w| self.word.contains(w));
        if is(&["IPAD", "TABLET", "SURFACE", "ANDROID_MEDIUM", "GALAXY_TAB"]) {
            Some(Case { rim: 24.0, radius: 40.0, base: 0.0 })
        } else if is(&["IPHONE", "ANDROID", "PIXEL", "GALAXY"]) {
            Some(Case { rim: 14.0, radius: 62.0, base: 0.0 })
        } else if is(&["MACBOOK", "LAPTOP"]) {
            Some(Case { rim: 18.0, radius: 22.0, base: 28.0 })
        } else {
            None
        }
    }
}
/// The case drawn around a screen, in its pixels.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Case {
    pub rim: f32,
    pub radius: f32,
    /// The part of a laptop under its screen.
    pub base: f32,
}

pub fn read(d: &Doc, page: usize) -> Option<Device> {
    let v = of_page(d, page, "prototypeDevice")?;
    let m = v.as_object()?;
    let size = m.get("size").and_then(Value::as_object);
    let side = |k| size.map_or(0.0, |s| num_of(s.get(k), 0.0));
    let word = text_of(m, "presetIdentifier").to_string();
    let known = PRESETS.iter().find(|p| p.word == word);
    let (w, h) = (side("x"), side("y"));
    let (w, h) = if w >= 1.0 && h >= 1.0 { (w, h) } else { known.map(|p| (p.w, p.h))? };
    Some(Device { word, w: w.min(8192.0), h: h.min(8192.0), turned: text_of(m, "rotation") == "CCW_90" })
}
pub fn write(d: &mut Doc, page: usize, to: Option<&Device>) {
    let v = to.map(|x| json!({"presetIdentifier": x.word, "rotation": if x.turned { "CCW_90" } else { "NONE" }, "size": {"x": num(x.w), "y": num(x.h)}}));
    let body = d.pages()[page].body;
    props::set(d, body, [("prototypeDevice", v)])
}

/// The colour behind, as the official app starts with.
pub const BACKDROP: Rgba = Rgba { r: 30.0 / 255.0, g: 30.0 / 255.0, b: 30.0 / 255.0, a: 1.0 };

pub fn backdrop(d: &Doc, page: usize) -> Rgba {
    color_of(of_page(d, page, "prototypeBackground").as_ref(), BACKDROP)
}
pub fn set_backdrop(d: &mut Doc, page: usize, c: Rgba) {
    let body = d.pages()[page].body;
    props::set(d, body, [("prototypeBackground", Some(color(c)))])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guess::tests::site;

    #[test]
    fn a_page_keeps_its_device() {
        let mut d = site();
        assert_eq!(read(&d, 0), None);
        let phone = Device { turned: true, ..PRESETS[0].into() };
        write(&mut d, 0, Some(&phone));
        assert_eq!(read(&d, 0), Some(phone.clone()));
        assert_eq!((phone.size(), phone.label().as_str(), phone.case().unwrap().rim), ((852.0, 393.0), "iPhone 16", 14.0));
        set_backdrop(&mut d, 0, Rgba::parse("#ff0000").unwrap());
        assert_eq!(backdrop(&d, 0).digits(), "FF0000");
        write(&mut d, 0, None);
        assert_eq!(read(&d, 0), None)
    }
}
