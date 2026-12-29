// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The live backgrounds of Paper, which are those of Kalka too: both come from Paper Shaders.
use kalka_jsx::{Prop, Tag};
use kalka_shade::{Preset, Shade};
use kalka_style::Rgba;

pub enum Found {
    Live(Shade),
    /// One that Kalka does not draw, by what stands for it.
    Still(String),
}

fn color(p: &Prop) -> Option<[f32; 4]> {
    p.words().and_then(Rgba::parse).map(|c| [c.r, c.g, c.b, c.a])
}

/// What a component draws when it is a shader. Its colours can be variables, which a live background
/// cannot follow: those of the preset stand for them.
pub fn read(name: &str, t: &Tag) -> Option<Found> {
    let mut dashed = String::new();
    for (i, c) in name.chars().enumerate() {
        if c.is_ascii_uppercase() && i > 0 {
            dashed.push('-')
        }
        dashed.push(c.to_ascii_lowercase())
    }
    let one = |k: &str| t.prop(k).and_then(color);
    let list: Vec<[f32; 4]> = if let Some(Prop::List(l)) = t.prop("colors") { l.iter().filter_map(color).collect() } else { vec![] };
    let Some(preset) = Preset::named(&dashed) else {
        if let Some(u) = t.prop("image").and_then(Prop::words) {
            return (u.starts_with("https://") || u.starts_with("http://")).then(|| Found::Still(format!("url(\"{}\")", u.replace('"', "%22"))));
        }
        let mut colors: Vec<_> = ["colorBack", "colorFront"].iter().filter_map(|k| one(k)).collect();
        colors.extend(list);
        // Any other component of a page may have a colour: a shader also says how fast it goes.
        return (!colors.is_empty() && t.prop("speed").is_some()).then(|| Found::Still(Shade { colors, ..Preset::named("mesh-gradient").expect("a preset").shade() }.stand_in()));
    };
    let mut s = preset.shade();
    let mut colors: Vec<[f32; 4]> = if preset.has_ground() { vec![one("colorBack").unwrap_or(s.colors[0])] } else { vec![] };
    let own = if dashed == "god-rays" { "colorBloom" } else { "colorMid" };
    colors.extend([own, "colorFront"].iter().filter_map(|k| one(k)));
    colors.extend(list);
    if colors.len() >= preset.least_colors() {
        colors.truncate(preset.most_colors());
        s.colors = colors
    }
    let number = |k: &str| t.prop(k).and_then(Prop::number).map(|n| n as f32);
    s.speed = number("speed").unwrap_or(1.0).clamp(-10.0, 10.0);
    for p in preset.params() {
        // Some have another name there, or go further than 1.
        let (theirs, most) = match (&*dashed, p.name) {
            ("swirl", "bands") => ("bandCount", 1.0),
            ("simplex-noise", "steps") => ("stepsPerColor", 1.0),
            ("dithering", "pixelSize") => ("size", 1.0),
            ("smoke-ring", "noise") => ("noiseScale", 5.0),
            ("waves", "frequency") | ("spiral", "density") => (p.name, 2.0),
            ("waves", "spacing") => (p.name, 3.0),
            _ => (p.name, 1.0),
        };
        if let Some(n) = number(theirs) {
            s.set_shown(p, n / most)
        }
    }
    Some(Found::Live(s))
}
