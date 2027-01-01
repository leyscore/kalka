// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The choices of a question, and the look some propose, drawn with its own colours and font instead of told.
use crate::design::{fonts, swatch};
use crate::{Kalka, Tab};
use kalka_gfx::{Path as Outline, outline_at};
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Ui, bx, txt};
use serde_json::{Value, json};
use std::hash::{DefaultHasher, Hash, Hasher};

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Choice {
    pub label: String,
    /// A few words on it.
    pub about: String,
    pub mood: Option<Mood>,
}
/// The ground first, then the words and what stands out.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Mood {
    colors: Vec<Rgba>,
    font: String,
}

const H: f32 = 84.0;
const NAME: f32 = 30.0;
const WEIGHT: u16 = 700;

impl Choice {
    /// As a model writes it: bare words for some.
    pub fn read(v: &Value) -> Option<Choice> {
        let word = |v: &Value, most: usize| v.as_str().unwrap_or("").trim().chars().take(most).collect::<String>();
        if v.is_string() {
            return Some(Choice { label: word(v, 120), about: String::new(), mood: None }).filter(|c| !c.label.is_empty());
        }
        let colors: Vec<Rgba> = v["colors"].as_array().into_iter().flatten().filter_map(|c| Rgba::parse(c.as_str()?.trim())).map(Rgba::opaque).take(5).collect();
        let mood = (colors.len() > 1).then(|| Mood { colors, font: word(&v["font"], 60) });
        Some(Choice { label: word(&v["label"], 120), about: word(&v["about"], 240), mood }).filter(|c| !c.label.is_empty())
    }
    pub fn tell(&self) -> Value {
        let mut v = json!({ "label": self.label, "about": self.about });
        if let Some(m) = &self.mood {
            v["colors"] = m.colors.iter().map(|c| c.css()).collect();
            v["font"] = m.font.as_str().into()
        }
        v
    }
}

/// How bright a colour is to the eye, as the rules on contrast count it.
fn light(c: Rgba) -> f32 {
    let line = |v: f32| if v <= 0.04045 { v / 12.92 } else { ((v + 0.055) / 1.055).powf(2.4) };
    0.2126 * line(c.r) + 0.7152 * line(c.g) + 0.0722 * line(c.b)
}
pub(super) fn contrast(a: Rgba, b: Rgba) -> f32 {
    let (a, b) = (light(a), light(b));
    (a.max(b) + 0.05) / (a.min(b) + 0.05)
}
impl Mood {
    /// The ground, the words that can be read on it, and what stands out.
    fn parts(&self) -> [Rgba; 3] {
        let ground = self.colors[0];
        let far = |c: &Rgba| contrast(*c, ground);
        let best = self.colors[1..].iter().copied().max_by(|a, b| far(a).total_cmp(&far(b))).filter(|c| far(c) >= 3.0);
        let ink = best.unwrap_or(Rgba { r: 0.0, g: 0.0, b: 0.0, a: 1.0 });
        let ink = if far(&ink) < 3.0 { Rgba { r: 1.0, g: 1.0, b: 1.0, a: 1.0 } } else { ink };
        let accent = self.colors[1..].iter().copied().find(|c| *c != ink && far(c) > 1.2).unwrap_or(ink);
        [ground, ink, accent]
    }
}

/// The words of the choices in their own font, once it was looked for.
#[derive(Default)]
pub(super) struct Moods(Vec<(String, String, Option<(u64, Outline)>)>);
impl Moods {
    pub fn clear(&mut self) {
        self.0.clear()
    }
    /// Reads the font of one choice. True when there may be another.
    pub fn follow(&mut self, all: &[Choice], tab: &Tab, own: &fonts::Fonts) -> bool {
        let next = all.iter().filter_map(|c| Some((&c.label, &c.mood.as_ref()?.font))).find(|(l, f)| !f.is_empty() && !self.0.iter().any(|o| (&o.0, &o.1) == (l, f)));
        let Some((label, font)) = next else { return false };
        let of_tab = || Some((fonts::face_of(tab, font, WEIGHT)?, 0));
        let of_computer = || {
            let (p, at) = own.of(font)?.file.clone()?;
            Some((kalka_here::fs::read(p).ok()?, at))
        };
        let drawn = of_tab().or_else(of_computer).and_then(|(b, at)| outline_at(&b, at, label, NAME * 2.0, WEIGHT.into()));
        let mut h = DefaultHasher::new();
        ("mood", label, font).hash(&mut h);
        self.0.push((label.clone(), font.clone(), drawn.map(|o| (h.finish(), o))));
        true
    }
    /// A piece of a page in that look: its name as a title, a line of text, a button.
    pub fn view<'a>(&'a self, ui: &mut Ui<'a, crate::Msg>, c: &'a Choice, m: &'a Mood) {
        let own = self.0.iter().find(|o| (&o.0, &o.1) == (&c.label, &m.font)).and_then(|o| o.2.as_ref());
        ui.stack("mood", bx().fill_w().h(H).round(8.0).clip(), |ui| {
            ui.paint("page", bx().fill(), move |p, r| {
                let [ground, ink, accent] = m.parts();
                let faint = swatch::color(ink.with_alpha(0.45));
                let [ground, ink, accent] = [ground, ink, accent].map(swatch::color);
                let none = kalka_ui::Color::CLEAR;
                p.scene.rounded(r, [8.0; 4], ground, 1.0, EDGE.of(p.light));
                let x = r.x + 14.0;
                if let Some((key, path)) = own {
                    // Smaller when it is long, never cut.
                    let long = path.bounds().map_or(1.0, |b| b[2] as f32 / (NAME * 2.0));
                    let side = NAME.min((r.w - 28.0) / long.max(0.1));
                    p.text.drawing(p.scene, *key, kalka_ui::Rect::new(x, r.y + 40.0, side, side), ink, |s| path.scaled(s / (NAME * 2.0)))
                }
                let button = kalka_ui::Rect::new(x, r.bottom() - 28.0, 44.0, 14.0);
                p.scene.rounded(button, [3.0; 4], accent, 0.0, none);
                for (i, w) in [92.0, 64.0].into_iter().enumerate() {
                    p.scene.rounded(kalka_ui::Rect::new(button.right() + 12.0, button.y + 1.0 + i as f32 * 8.0, w, 3.0), [1.5; 4], faint, 0.0, none)
                }
            });
            ui.row("name", bx().fill_w().h(52.0).mid().pad_xy(14.0, 0.0), |ui| {
                // Still there under the drawing: it says what it is.
                let [_, ink, _] = m.parts();
                let ink = if own.is_some() { kalka_ui::Ink::CLEAR } else { kalka_ui::Ink::same((ink.bits() >> 8) & 0xff_ffff) };
                ui.text(c.label.as_str(), txt(22.0).semibold().color(ink).fill());
            });
        });
    }
}
pub(super) fn follow(k: &mut Kalka) {
    let mut more = false;
    for c in &mut k.agents.chats {
        let Some(tab) = k.tabs.iter().find(|t| c.is_of(t)) else { continue };
        let last = c.turns.iter().rev().find(|t| !t.waits).and_then(|t| t.parts.last());
        if let Some(super::chat::Part::Question { options, picked: None, .. }) = last {
            more |= c.moods.follow(options, tab, &k.design.fonts)
        }
    }
    if more {
        // One a turn: a large file takes a moment.
        k.waker()()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_choice_is_read_and_told() {
        let v = json!({ "label": "Gift", "about": "Soft", "colors": ["#f7a8bd", "#12284c", "nonsense", "#fff"], "font": "Geist" });
        let c = Choice::read(&v).unwrap();
        let [ground, ink, accent] = c.mood.as_ref().unwrap().parts();
        assert_eq!((ground.css(), ink.css(), accent.css()), ("#f7a8bd".into(), "#12284c".into(), "#ffffff".into()));
        assert_eq!(Choice::read(&c.tell()), Some(c));
        assert_eq!(Choice::read(&json!("Small")).unwrap().label, "Small");
        // One colour is no look, and words that cannot be read on the ground are not used.
        assert!(Choice::read(&json!({ "label": "A", "colors": ["#fff"] })).unwrap().mood.is_none());
        let pale = Choice::read(&json!({ "label": "A", "colors": ["#fff", "#ffe"] })).unwrap().mood.unwrap();
        assert_eq!(pale.parts()[1].css(), "#000000");
        assert!(Choice::read(&json!({ "about": "no name" })).is_none());
    }
}
