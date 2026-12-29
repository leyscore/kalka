// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Live backgrounds: a layer keeps a preset, its colours, a speed and the settings of the preset, written as the
//! official app writes them, in one attribute.
use kalka_doc::{Doc, Id, name};
use kalka_gfx::{Color, Ground, Pattern};
use serde_json::{Map, Value, json};

/// A live background. `params` go from 0 to 1.
#[derive(Clone, Debug, PartialEq)]
pub struct Shade {
    pub preset: Preset,
    /// Red, green, blue and opacity, from 0 to 1.
    pub colors: Vec<[f32; 4]>,
    /// 0 holds it still.
    pub speed: f32,
    pub params: Vec<(String, f32)>,
}

/// One setting of a preset.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Param {
    pub name: &'static str,
    /// How the interface calls it, in English.
    pub label: &'static str,
    pub otherwise: f32,
    /// Shown as a whole number between these two.
    pub count: Option<(u32, u32)>,
}

/// A way to draw, named by its place in [`PRESETS`].
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Preset(u8);

struct About {
    name: &'static str,
    label: &'static str,
    pattern: Pattern,
    /// How many colours at least and at most.
    colors: (usize, usize),
    /// The first colour is what the others are drawn on.
    ground: bool,
    first: &'static [u32],
    params: &'static [Param],
}

const fn share(name: &'static str, label: &'static str, otherwise: f32) -> Param {
    Param { name, label, otherwise, count: None }
}
const fn count(name: &'static str, label: &'static str, otherwise: f32, from: u32, to: u32) -> Param {
    Param { name, label, otherwise, count: Some((from, to)) }
}

const NIGHT: u32 = 0x0b0d1aff;
const BLUE: u32 = 0x2f5beaff;
const SKY: u32 = 0x9db7f5ff;
const INK: u32 = 0x121214ff;
const PAPER: u32 = 0xefefecff;

#[rustfmt::skip]
const ALL: [About; 13] = [
    About { name: "mesh-gradient", label: "Mesh gradient", pattern: Pattern::Mesh, colors: (1, 10), ground: false, first: &[BLUE, SKY, INK, PAPER],
        params: &[share("distortion", "Distortion", 0.8), share("swirl", "Swirl", 0.1), share("grainOverlay", "Grain", 0.0)] },
    About { name: "grain-gradient", label: "Grain gradient", pattern: Pattern::Grain, colors: (1, 7), ground: false, first: &[BLUE, SKY, INK, PAPER],
        params: &[share("softness", "Softness", 0.5), share("intensity", "Intensity", 0.5), share("noise", "Noise", 0.25)] },
    About { name: "warp", label: "Warp", pattern: Pattern::Warp, colors: (1, 10), ground: false, first: &[BLUE, SKY, INK, PAPER],
        params: &[share("proportion", "Proportion", 0.45), share("softness", "Softness", 1.0), share("distortion", "Distortion", 0.25), share("swirl", "Swirl", 0.8)] },
    About { name: "swirl", label: "Swirl", pattern: Pattern::Swirl, colors: (2, 11), ground: true, first: &[NIGHT, SKY, BLUE, PAPER],
        params: &[count("bands", "Bands", 0.3, 1, 11), share("twist", "Twist", 0.1), share("softness", "Softness", 0.2), share("noise", "Noise", 0.2)] },
    About { name: "simplex-noise", label: "Noise bands", pattern: Pattern::Bands, colors: (1, 10), ground: false, first: &[BLUE, SKY, PAPER, INK],
        params: &[count("steps", "Steps", 0.2, 1, 10), share("softness", "Softness", 0.6)] },
    About { name: "metaballs", label: "Metaballs", pattern: Pattern::Balls, colors: (2, 9), ground: true, first: &[NIGHT, BLUE, SKY, PAPER],
        params: &[count("count", "Count", 9.0 / 19.0, 1, 20), share("size", "Size", 0.8)] },
    About { name: "god-rays", label: "Light rays", pattern: Pattern::Rays, colors: (3, 7), ground: true, first: &[NIGHT, BLUE, SKY, PAPER],
        params: &[share("density", "Density", 0.3), share("intensity", "Intensity", 0.8), share("bloom", "Bloom", 0.4), share("spotty", "Spots", 0.3)] },
    About { name: "smoke-ring", label: "Smoke ring", pattern: Pattern::Smoke, colors: (2, 11), ground: true, first: &[NIGHT, SKY, BLUE],
        params: &[share("radius", "Radius", 0.25), share("thickness", "Thickness", 0.65), share("noise", "Noise", 0.6)] },
    About { name: "pulsing-border", label: "Glowing border", pattern: Pattern::Border, colors: (2, 6), ground: true, first: &[NIGHT, BLUE, SKY, PAPER],
        params: &[share("thickness", "Thickness", 0.1), share("roundness", "Roundness", 0.25), share("softness", "Softness", 0.75), share("intensity", "Intensity", 0.2)] },
    About { name: "neuro-noise", label: "Neural noise", pattern: Pattern::Neuro, colors: (3, 3), ground: true, first: &[NIGHT, BLUE, PAPER],
        params: &[share("brightness", "Brightness", 0.05), share("contrast", "Contrast", 0.3)] },
    About { name: "waves", label: "Waves", pattern: Pattern::Waves, colors: (2, 2), ground: true, first: &[NIGHT, SKY],
        params: &[share("frequency", "Frequency", 0.25), share("amplitude", "Amplitude", 0.5), share("spacing", "Spacing", 0.4), share("proportion", "Proportion", 0.1)] },
    About { name: "spiral", label: "Spiral", pattern: Pattern::Spiral, colors: (2, 2), ground: true, first: &[NIGHT, SKY],
        params: &[share("density", "Density", 0.5), share("strokeWidth", "Line width", 0.5), share("distortion", "Distortion", 0.0), share("noise", "Noise", 0.0)] },
    About { name: "dithering", label: "Dithering", pattern: Pattern::Dither, colors: (2, 2), ground: true, first: &[NIGHT, BLUE],
        params: &[count("pixelSize", "Pixel size", 1.0 / 19.0, 1, 20)] },
];

/// Every preset, in the order they are offered.
pub fn presets() -> impl Iterator<Item = Preset> {
    (0..ALL.len() as u8).map(Preset)
}

impl Preset {
    pub fn named(name: &str) -> Option<Preset> {
        presets().find(|p| p.name() == name)
    }
    fn about(self) -> &'static About {
        &ALL[self.0 as usize]
    }
    /// As files write it.
    pub fn name(self) -> &'static str {
        self.about().name
    }
    /// How the interface calls it, in English.
    pub fn label(self) -> &'static str {
        self.about().label
    }
    pub fn params(self) -> &'static [Param] {
        self.about().params
    }
    /// The first of its colours is what the others are drawn on.
    pub fn has_ground(self) -> bool {
        self.about().ground
    }
    pub fn least_colors(self) -> usize {
        self.about().colors.0
    }
    pub fn most_colors(self) -> usize {
        self.about().colors.1
    }
    /// A new layer of it, moving slowly.
    pub fn shade(self) -> Shade {
        Shade { preset: self, colors: self.about().first.iter().map(|c| channels(Color(*c))).collect(), speed: 0.5, params: self.params().iter().map(|p| (p.name.into(), p.otherwise)).collect() }
    }
}

pub fn channels(c: Color) -> [f32; 4] {
    c.0.to_be_bytes().map(|b| f32::from(b) / 255.0)
}
pub fn color(c: [f32; 4]) -> Color {
    Color(u32::from_be_bytes(c.map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8)))
}

impl Shade {
    /// Reads what an attribute holds: `None` when this app cannot draw it.
    pub fn read(text: &str) -> Option<Shade> {
        let v: Value = serde_json::from_str(text).ok()?;
        let number = |v: &Value| v.as_f64().map(|v| v as f32).filter(|v| v.is_finite());
        let color = |c: &Value| Some([number(&c["r"])?, number(&c["g"])?, number(&c["b"])?, number(&c["a"])?]);
        let colors: Vec<[f32; 4]> = v["colors"].as_array()?.iter().map(color).collect::<Option<_>>()?;
        if colors.is_empty() || colors.len() > 11 {
            return None;
        }
        let params = v["params"].as_object().into_iter().flatten().map(|(k, v)| Some((k.clone(), number(v)?))).collect::<Option<_>>()?;
        Some(Shade { preset: Preset::named(v["preset"].as_str()?)?, colors, speed: number(&v["speed"])?, params })
    }
    pub fn write(&self) -> String {
        // Six digits, and no `.0` behind a whole number.
        let n = |v: f32| {
            let v = (f64::from(v) * 1e6).round() / 1e6;
            if v.fract() == 0.0 { json!(v as i64) } else { json!(v) }
        };
        let colors: Vec<Value> = self.colors.iter().map(|c| json!({"r": n(c[0]), "g": n(c[1]), "b": n(c[2]), "a": n(c[3])})).collect();
        let params: Map<String, Value> = self.params.iter().map(|(k, v)| (k.clone(), n(*v))).collect();
        json!({"preset": self.preset.name(), "colors": colors, "speed": n(self.speed), "params": params}).to_string()
    }
    /// The one of a layer, wherever its page came from.
    pub fn of(d: &Doc, id: Id) -> Option<Shade> {
        Shade::read(said(d, id)?)
    }
    /// Gives it to a layer, or takes away the one it has.
    pub fn give(shade: Option<&Shade>, d: &mut Doc, id: Id) {
        d.remove_attr(id, name::SHADER);
        match shade {
            Some(s) => {
                d.set_attr(id, name::PAPER_SHADER, "");
                d.set_attr(id, name::KALKA_SHADER, &s.write())
            }
            None => {
                d.remove_attr(id, name::PAPER_SHADER);
                d.remove_attr(id, name::KALKA_SHADER)
            }
        }
    }
    /// The same with another preset. Its colours stay when they can play the same parts there.
    pub fn turned(&self, to: Preset) -> Shade {
        let mut out = Shade { speed: self.speed, ..to.shade() };
        if self.preset.has_ground() == to.has_ground() && self.colors.len() >= to.least_colors() {
            out.colors = self.colors[..self.colors.len().min(to.most_colors())].to_vec()
        }
        out
    }
    /// A setting, what its preset says when the layer has none.
    pub fn param(&self, name: &str) -> f32 {
        let own = self.params.iter().find(|p| p.0 == name).map(|p| p.1);
        own.or_else(|| Some(self.preset.params().iter().find(|p| p.name == name)?.otherwise)).unwrap_or(0.0)
    }
    pub fn set_param(&mut self, name: &str, v: f32) {
        match self.params.iter_mut().find(|p| p.0 == name) {
            Some(p) => p.1 = v,
            None => self.params.push((name.into(), v)),
        }
    }
    /// A setting as it is shown: a whole number for a count, else its share of 1.
    pub fn shown(&self, p: &Param) -> f32 {
        let v = self.param(p.name);
        p.count.map_or(v, |(from, to)| (from as f32 + v * (to - from) as f32).round())
    }
    pub fn set_shown(&mut self, p: &Param, v: f32) {
        let v = p.count.map_or(v, |(from, to)| (v.round() - from as f32) / (to - from) as f32);
        self.set_param(p.name, v.clamp(0.0, 1.0))
    }
    /// Its colours as a gradient, for a page where it does not run.
    pub fn stand_in(&self) -> String {
        let one = |c: &[f32; 4]| {
            let [r, g, b, _] = color(*c).0.to_be_bytes();
            if c[3] >= 1.0 { format!("rgb({r}, {g}, {b})") } else { format!("rgba({r}, {g}, {b}, {})", (c[3] * 1000.0).round() / 1000.0) }
        };
        let mut stops: Vec<String> = self.colors.iter().map(one).collect();
        if stops.len() == 1 {
            stops.push(stops[0].clone())
        }
        format!("linear-gradient(135deg, {})", stops.join(", "))
    }
    /// What to draw in a layer of this size, `time` seconds after it started, its speed taken into account.
    pub fn ground(&self, size: (f32, f32), time: f32) -> Ground {
        let mut settings = [0.0; 4];
        for (to, p) in settings.iter_mut().zip(self.preset.params()) {
            *to = self.shown(p)
        }
        let first = usize::from(self.preset.has_ground());
        let most = self.preset.most_colors();
        Ground {
            pattern: self.preset.about().pattern,
            back: if first == 1 { self.colors[0] } else { [0.0; 4] },
            colors: self.colors.iter().take(most).skip(first).copied().collect(),
            settings,
            size,
            time,
        }
    }
    /// Whether its picture changes with time.
    pub fn moves(&self) -> bool {
        self.speed != 0.0 && self.ground((1.0, 1.0), 0.0).moves()
    }
}

/// What a layer's attribute says, if it has one.
pub fn said(d: &Doc, id: Id) -> Option<&str> {
    let n = d.node(id);
    n.attr(name::KALKA_SHADER).or_else(|| n.attr(name::SHADER)).filter(|s| !s.is_empty())
}
