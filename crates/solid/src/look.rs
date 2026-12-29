// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::gltf::light_of;
use crate::mesh::{See, Stuff};
use crate::shapes::Shape;
use serde_json::{Map, Value, json};

/// Which object: a shape that needs no file, or a file of the document, by its address.
#[derive(Clone, PartialEq, Eq, Debug, Hash)]
pub enum Of {
    Shape(Shape),
    File(String),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, Default)]
pub enum Finish {
    /// As its file has it.
    #[default]
    Original,
    Matte,
    Glossy,
    Metal,
    Glass,
    Clay,
}
impl Finish {
    pub const ALL: [Finish; 6] = [Finish::Original, Finish::Matte, Finish::Glossy, Finish::Metal, Finish::Glass, Finish::Clay];
    pub fn name(self) -> &'static str {
        ["original", "matte", "glossy", "metal", "glass", "clay"][self as usize]
    }
    pub fn label(self) -> &'static str {
        ["Original", "Matte", "Glossy", "Metal", "Glass", "Clay"][self as usize]
    }
}

/// How far the pace of a movement goes.
pub const SLOWEST: f32 = 0.1;
pub const FASTEST: f32 = 5.0;

/// What an object does by itself, over and over.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, Default)]
pub enum Motion {
    #[default]
    Still,
    /// Turns about itself.
    Turn,
    /// One of the animations of its file.
    Clip(usize),
}

/// How an object is shown.
#[derive(Clone, PartialEq, Debug)]
pub struct Look {
    /// Degrees about each axis, as the `rotateX`, `rotateY` and `rotateZ` of CSS.
    pub turn: [f32; 3],
    /// How wide the eye opens, in degrees. 0 looks from infinitely far: lines stay parallel.
    pub lens: f32,
    /// 1 holds all of it, whichever way it turns.
    pub zoom: f32,
    /// Where the light comes from: degrees around, from the front to the right, and above.
    pub light: [f32; 2],
    pub bright: f32,
    pub finish: Finish,
    pub color: Option<[u8; 3]>,
    /// How dark the shadow under it is.
    pub shadow: f32,
    pub motion: Motion,
    /// How many times faster than its file has it.
    pub speed: f32,
}
impl Default for Look {
    fn default() -> Self {
        Look { turn: [-20.0, -30.0, 0.0], lens: 30.0, zoom: 1.0, light: [-40.0, 50.0], bright: 1.0, finish: Finish::Original, color: None, shadow: 0.0, motion: Motion::Still, speed: 1.0 }
    }
}
impl Look {
    /// What a surface becomes.
    pub fn dress(&self, s: &Stuff) -> Stuff {
        let mut s = s.clone();
        let mut made = |rough, metal| {
            (s.rough, s.metal, s.through, s.plain) = (rough, metal, 0.0, false);
            s.rough_skin = None;
            if s.see == See::Clear {
                s.alpha = s.alpha.max(0.6)
            }
        };
        match self.finish {
            Finish::Original => {}
            Finish::Matte => made(0.95, 0.0),
            Finish::Glossy => made(0.12, 0.0),
            Finish::Metal => made(0.2, 1.0),
            Finish::Glass => {
                made(0.04, 0.0);
                s.through = 1.0
            }
            Finish::Clay => {
                made(1.0, 0.0);
                s = Stuff { rough: 1.0, color: light_of([226, 222, 216]), bump_skin: s.bump_skin, bump: s.bump, ..Stuff::default() }
            }
        }
        if let Some(c) = self.color {
            s.color = light_of(c);
            s.color_skin = None
        }
        s
    }
}

/// An object as a layer keeps it.
#[derive(Clone, PartialEq, Debug)]
pub struct Solid {
    pub of: Of,
    pub look: Look,
}
impl Solid {
    /// The value of the attribute. Only what was changed is said.
    pub fn write(&self) -> String {
        let (l, d) = (&self.look, Look::default());
        let mut o = Map::new();
        // Two digits are finer than the eye.
        let n = |v: f32| json!((v as f64 * 100.0).round() / 100.0);
        let of = match &self.of {
            Of::Shape(s) => s.name(),
            Of::File(f) => f,
        };
        o.insert("of".into(), of.into());
        o.insert("turn".into(), l.turn.map(n).to_vec().into());
        for (k, v, was) in [("lens", l.lens, d.lens), ("zoom", l.zoom, d.zoom), ("bright", l.bright, d.bright), ("shadow", l.shadow, d.shadow), ("speed", l.speed, d.speed)] {
            if v != was {
                o.insert(k.into(), n(v));
            }
        }
        if l.light != d.light {
            o.insert("light".into(), l.light.map(n).to_vec().into());
        }
        if l.finish != d.finish {
            o.insert("finish".into(), l.finish.name().into());
        }
        if let Some([r, g, b]) = l.color {
            o.insert("color".into(), format!("#{r:02x}{g:02x}{b:02x}").into());
        }
        match l.motion {
            Motion::Still => None,
            Motion::Turn => o.insert("motion".into(), "turn".into()),
            Motion::Clip(i) => o.insert("motion".into(), i.into()),
        };
        Value::Object(o).to_string()
    }
    /// `None` when it names no object. Numbers that make no sense are brought back to ones that do.
    pub fn read(text: &str) -> Option<Solid> {
        let v: Value = serde_json::from_str(text).ok()?;
        let of = v["of"].as_str().filter(|s| !s.is_empty())?;
        let of = Shape::of(of).map_or_else(|| Of::File(of.to_string()), Of::Shape);
        let d = Look::default();
        let n = |v: &Value, or: f32, from: f32, to: f32| v.as_f64().map_or(or, |v| v as f32).clamp(from, to);
        let turn = [0, 1, 2].map(|i| n(&v["turn"][i], d.turn[i], -36000.0, 36000.0));
        let look = Look {
            turn,
            lens: n(&v["lens"], d.lens, 0.0, LENS),
            zoom: n(&v["zoom"], d.zoom, 0.1, 10.0),
            light: [n(&v["light"][0], d.light[0], -36000.0, 36000.0), n(&v["light"][1], d.light[1], -90.0, 90.0)],
            bright: n(&v["bright"], d.bright, 0.0, 4.0),
            finish: Finish::ALL.into_iter().find(|f| Some(f.name()) == v["finish"].as_str()).unwrap_or_default(),
            color: v["color"].as_str().and_then(color),
            shadow: n(&v["shadow"], d.shadow, 0.0, 1.0),
            motion: match &v["motion"] {
                Value::String(s) if s == "turn" => Motion::Turn,
                m => m.as_u64().and_then(|i| usize::try_from(i).ok()).map_or(Motion::Still, Motion::Clip),
            },
            speed: n(&v["speed"], d.speed, SLOWEST, FASTEST),
        };
        Some(Solid { of, look })
    }
}
/// The widest the eye opens.
pub const LENS: f32 = 90.0;
fn color(s: &str) -> Option<[u8; 3]> {
    let v = s.strip_prefix('#').filter(|s| s.len() == 6 && s.is_ascii())?;
    let c = u32::from_str_radix(v, 16).ok()?;
    Some([(c >> 16) as u8, (c >> 8) as u8, c as u8])
}
