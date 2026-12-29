// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Colours: read from CSS, shown in the ways a person types them, written back.
use crate::value::{call, number, show};

/// Red, green, blue and alpha from 0 to 1, in sRGB. Two are equal when a screen shows them the same.
#[derive(Clone, Copy, Debug)]
pub struct Rgba {
    pub r: f32,
    pub g: f32,
    pub b: f32,
    pub a: f32,
}

/// Hue in degrees, saturation and value from 0 to 1.
#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub struct Hsv {
    pub h: f32,
    pub s: f32,
    pub v: f32,
}

/// The ways the picker writes a colour.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Format {
    #[default]
    Hex,
    Rgb,
    Hsl,
    Hsb,
}
impl Format {
    pub const ALL: [Format; 4] = [Format::Hex, Format::Rgb, Format::Hsl, Format::Hsb];
    pub fn name(self) -> &'static str {
        ["Hex", "RGB", "HSL", "HSB"][self as usize]
    }
}

impl PartialEq for Rgba {
    fn eq(&self, o: &Rgba) -> bool {
        self.bits() == o.bits()
    }
}

impl Rgba {
    pub const BLACK: Rgba = Rgba { r: 0.0, g: 0.0, b: 0.0, a: 1.0 };
    pub const WHITE: Rgba = Rgba { r: 1.0, g: 1.0, b: 1.0, a: 1.0 };

    /// From `0xrrggbbaa`.
    pub const fn of(c: u32) -> Rgba {
        const fn part(c: u32, by: u32) -> f32 {
            (c >> by & 255) as f32 / 255.0
        }
        Rgba { r: part(c, 24), g: part(c, 16), b: part(c, 8), a: part(c, 0) }
    }
    /// As `0xrrggbbaa`.
    pub fn bits(self) -> u32 {
        [self.r, self.g, self.b, self.a].iter().fold(0, |c, p| c << 8 | (p.clamp(0.0, 1.0) * 255.0).round() as u32)
    }
    pub fn with_alpha(self, a: f32) -> Rgba {
        Rgba { a: a.clamp(0.0, 1.0), ..self }
    }
    pub fn opaque(self) -> Rgba {
        self.with_alpha(1.0)
    }

    /// A CSS colour; `None` for what is not one, `currentcolor` included.
    pub fn parse(s: &str) -> Option<Rgba> {
        let s = s.trim();
        if let Some(h) = s.strip_prefix('#') {
            return Rgba::hex(h);
        }
        let Some((f, inside)) = call(s) else {
            let s = s.to_ascii_lowercase();
            return if s == "transparent" { Some(Rgba::of(0)) } else { NAMES.binary_search_by(|n| n.0.cmp(&s)).ok().map(|i| Rgba::of(NAMES[i].1 << 8 | 255)) };
        };
        let parts: Vec<(f32, &str)> = inside.split([',', '/', ' ']).filter(|p| !p.is_empty()).map(|p| if p == "none" { Some((0.0, "")) } else { number(p) }).collect::<Option<_>>()?;
        if !(3..=4).contains(&parts.len()) {
            return None;
        }
        let a = parts.get(3).map_or(1.0, |p| if p.1 == "%" { p.0 / 100.0 } else { p.0 }).clamp(0.0, 1.0);
        let pct = |i: usize| (parts[i].0 / 100.0).clamp(0.0, 1.0);
        match f.to_ascii_lowercase().as_str() {
            "rgb" | "rgba" => {
                let c = |i: usize| if parts[i].1 == "%" { pct(i) } else { (parts[i].0 / 255.0).clamp(0.0, 1.0) };
                Some(Rgba { r: c(0), g: c(1), b: c(2), a })
            }
            "hsl" | "hsla" => Some(from_hsl(turn(parts[0]), pct(1), pct(2)).with_alpha(a)),
            "hwb" => {
                let (w, b) = (pct(1), pct(2));
                let c = Rgba::from(Hsv { h: turn(parts[0]), s: 1.0, v: 1.0 });
                let k = |c: f32| if w + b >= 1.0 { w / (w + b) } else { c * (1.0 - w - b) + w };
                Some(Rgba { r: k(c.r), g: k(c.g), b: k(c.b), a })
            }
            "oklch" | "oklab" => {
                let l = if parts[0].1 == "%" { parts[0].0 / 100.0 } else { parts[0].0 };
                let of = |i: usize| if parts[i].1 == "%" { parts[i].0 / 100.0 * 0.4 } else { parts[i].0 };
                let (x, y) = if f.ends_with('b') { (of(1), of(2)) } else { (of(1) * turn(parts[2]).to_radians().cos(), of(1) * turn(parts[2]).to_radians().sin()) };
                Some(from_oklab(l, x, y).with_alpha(a))
            }
            _ => None,
        }
    }
    /// Digits without their `#`: 3, 4, 6 or 8.
    fn hex(h: &str) -> Option<Rgba> {
        let n = u32::from_str_radix(h, 16).ok().filter(|_| h.bytes().all(|b| b.is_ascii_hexdigit()))?;
        let wide = |n: u32| (0..4).rev().fold(0, |c, i| c << 8 | (n >> (i * 4) & 15) * 17);
        Some(Rgba::of(match h.len() {
            3 => wide(n << 4 | 15),
            4 => wide(n),
            6 => n << 8 | 255,
            8 => n,
            _ => return None,
        }))
    }
    /// A colour typed by a person, and whether it says its alpha: with or without `#`, a name, `rgb()`.
    /// Fewer digits repeat, as `f` or `a0`.
    pub fn typed(s: &str) -> Option<(Rgba, bool)> {
        let s = s.trim();
        let bare = s.trim_start_matches('#');
        if !bare.is_empty() && bare.bytes().all(|b| b.is_ascii_hexdigit()) {
            return match bare.len() {
                1 => Rgba::hex(&bare.repeat(6)),
                2 => Rgba::hex(&bare.repeat(3)),
                // Most often six on their way: the last one is no alpha.
                4 | 5 => Rgba::hex(&bare[..3]),
                _ => Rgba::hex(bare),
            }
            .map(|c| (c, bare.len() == 8));
        }
        Rgba::parse(s).map(|c| (c, c.a < 1.0))
    }

    /// `FF8800`, without its alpha.
    pub fn digits(self) -> String {
        format!("{:06X}", self.bits() >> 8)
    }
    /// As CSS: `#ff8800`, or `#ff880080` when it lets something through.
    pub fn css(self) -> String {
        let c = self.bits();
        if c & 255 == 255 { format!("#{:06x}", c >> 8) } else { format!("#{c:08x}") }
    }
    pub fn hsl(self) -> (f32, f32, f32) {
        let Hsv { h, s, v } = self.into();
        let l = v * (1.0 - s / 2.0);
        (h, if l <= 0.0 || l >= 1.0 { 0.0 } else { (v - l) / l.min(1.0 - l) }, l)
    }
    /// The parts of a colour as the picker's fields show them; `Hex` has one.
    pub fn fields(self, f: Format) -> Vec<String> {
        let pct = |v: f32| show(v * 100.0, 0);
        match f {
            Format::Hex => vec![self.digits()],
            Format::Rgb => [self.r, self.g, self.b].map(|v| show(v * 255.0, 0)).into(),
            Format::Hsl => {
                let (h, s, l) = self.hsl();
                vec![show(h, 0), pct(s), pct(l)]
            }
            Format::Hsb => {
                let c = Hsv::from(self);
                vec![show(c.h, 0), pct(c.s), pct(c.v)]
            }
        }
    }
    /// With one of those parts changed.
    pub fn with_field(self, f: Format, i: usize, to: f32) -> Rgba {
        let part = (to / 100.0).clamp(0.0, 1.0);
        let hue = to.rem_euclid(360.0);
        let c = match f {
            Format::Hex => self,
            Format::Rgb => {
                let mut c = [self.r, self.g, self.b];
                c[i.min(2)] = (to / 255.0).clamp(0.0, 1.0);
                Rgba { r: c[0], g: c[1], b: c[2], a: 1.0 }
            }
            Format::Hsl => {
                let (h, s, l) = self.hsl();
                match i {
                    0 => from_hsl(hue, s, l),
                    1 => from_hsl(h, part, l),
                    _ => from_hsl(h, s, part),
                }
            }
            Format::Hsb => {
                let c = Hsv::from(self);
                Rgba::from(match i {
                    0 => Hsv { h: hue, ..c },
                    1 => Hsv { s: part, ..c },
                    _ => Hsv { v: part, ..c },
                })
            }
        };
        c.with_alpha(self.a)
    }
    /// Between two colours.
    pub fn mix(self, o: Rgba, k: f32) -> Rgba {
        let m = |a: f32, b: f32| a + (b - a) * k;
        Rgba { r: m(self.r, o.r), g: m(self.g, o.g), b: m(self.b, o.b), a: m(self.a, o.a) }
    }
}

fn turn(p: (f32, &str)) -> f32 {
    match p.1 {
        "turn" => p.0 * 360.0,
        "rad" => p.0.to_degrees(),
        "grad" => p.0 * 0.9,
        _ => p.0,
    }
    .rem_euclid(360.0)
}
fn from_hsl(h: f32, s: f32, l: f32) -> Rgba {
    let v = l + s * l.min(1.0 - l);
    Rgba::from(Hsv { h, s: if v <= 0.0 { 0.0 } else { 2.0 * (1.0 - l / v) }, v })
}
impl Rgba {
    /// In OKLab: how light it is, then how far from grey, towards red and towards yellow.
    pub fn lab(self) -> [f32; 3] {
        let line = |x: f32| if x <= 0.040_45 { x / 12.92 } else { ((x + 0.055) / 1.055).powf(2.4) };
        let (r, g, b) = (line(self.r), line(self.g), line(self.b));
        let l = (0.412_221_46 * r + 0.536_332_55 * g + 0.051_445_995 * b).cbrt();
        let m = (0.211_903_5 * r + 0.680_699_5 * g + 0.107_396_96 * b).cbrt();
        let s = (0.088_302_46 * r + 0.281_718_85 * g + 0.629_978_7 * b).cbrt();
        [0.210_454_26 * l + 0.793_617_8 * m - 0.004_072_047 * s, 1.977_998_5 * l - 2.428_592_2 * m + 0.450_593_7 * s, 0.025_904_037 * l + 0.782_771_77 * m - 0.808_675_77 * s]
    }
    pub fn from_lab([l, a, b]: [f32; 3]) -> Rgba {
        from_oklab(l, a, b)
    }
}
fn from_oklab(l: f32, a: f32, b: f32) -> Rgba {
    let cube = |x: f32| x * x * x;
    let (l, m, s) = (cube(l + 0.396_337_78 * a + 0.215_803_76 * b), cube(l - 0.105_561_346 * a - 0.063_854_17 * b), cube(l - 0.089_484_18 * a - 1.291_485_5 * b));
    let out = |x: f32| (if x <= 0.003_130_8 { 12.92 * x } else { 1.055 * x.powf(1.0 / 2.4) - 0.055 }).clamp(0.0, 1.0);
    Rgba { r: out(4.076_741_7 * l - 3.307_711_6 * m + 0.230_969_94 * s), g: out(-1.268_438 * l + 2.609_757_4 * m - 0.341_319_4 * s), b: out(-0.004_196_086 * l - 0.703_418_6 * m + 1.707_614_7 * s), a: 1.0 }
}

impl From<Hsv> for Rgba {
    fn from(c: Hsv) -> Rgba {
        let at = |n: f32| {
            let k = (n + c.h / 60.0) % 6.0;
            c.v - c.v * c.s * k.min(4.0 - k).clamp(0.0, 1.0)
        };
        Rgba { r: at(5.0), g: at(3.0), b: at(1.0), a: 1.0 }
    }
}
impl From<Rgba> for Hsv {
    fn from(c: Rgba) -> Hsv {
        let v = c.r.max(c.g).max(c.b);
        let d = v - c.r.min(c.g).min(c.b);
        let h = if d <= 0.0 {
            0.0
        } else if v == c.r {
            (c.g - c.b) / d
        } else if v == c.g {
            (c.b - c.r) / d + 2.0
        } else {
            (c.r - c.g) / d + 4.0
        };
        Hsv { h: (h * 60.0).rem_euclid(360.0), s: if v <= 0.0 { 0.0 } else { d / v }, v }
    }
}

/// The colours CSS names, in the order of the alphabet.
#[rustfmt::skip]
const NAMES: &[(&str, u32)] = &[
    ("aliceblue", 0xf0f8ff), ("antiquewhite", 0xfaebd7), ("aqua", 0x00ffff), ("aquamarine", 0x7fffd4), ("azure", 0xf0ffff),
    ("beige", 0xf5f5dc), ("bisque", 0xffe4c4), ("black", 0x000000), ("blanchedalmond", 0xffebcd), ("blue", 0x0000ff),
    ("blueviolet", 0x8a2be2), ("brown", 0xa52a2a), ("burlywood", 0xdeb887), ("cadetblue", 0x5f9ea0), ("chartreuse", 0x7fff00),
    ("chocolate", 0xd2691e), ("coral", 0xff7f50), ("cornflowerblue", 0x6495ed), ("cornsilk", 0xfff8dc), ("crimson", 0xdc143c),
    ("cyan", 0x00ffff), ("darkblue", 0x00008b), ("darkcyan", 0x008b8b), ("darkgoldenrod", 0xb8860b), ("darkgray", 0xa9a9a9),
    ("darkgreen", 0x006400), ("darkgrey", 0xa9a9a9), ("darkkhaki", 0xbdb76b), ("darkmagenta", 0x8b008b), ("darkolivegreen", 0x556b2f),
    ("darkorange", 0xff8c00), ("darkorchid", 0x9932cc), ("darkred", 0x8b0000), ("darksalmon", 0xe9967a), ("darkseagreen", 0x8fbc8f),
    ("darkslateblue", 0x483d8b), ("darkslategray", 0x2f4f4f), ("darkslategrey", 0x2f4f4f), ("darkturquoise", 0x00ced1), ("darkviolet", 0x9400d3),
    ("deeppink", 0xff1493), ("deepskyblue", 0x00bfff), ("dimgray", 0x696969), ("dimgrey", 0x696969), ("dodgerblue", 0x1e90ff),
    ("firebrick", 0xb22222), ("floralwhite", 0xfffaf0), ("forestgreen", 0x228b22), ("fuchsia", 0xff00ff), ("gainsboro", 0xdcdcdc),
    ("ghostwhite", 0xf8f8ff), ("gold", 0xffd700), ("goldenrod", 0xdaa520), ("gray", 0x808080), ("green", 0x008000),
    ("greenyellow", 0xadff2f), ("grey", 0x808080), ("honeydew", 0xf0fff0), ("hotpink", 0xff69b4), ("indianred", 0xcd5c5c),
    ("indigo", 0x4b0082), ("ivory", 0xfffff0), ("khaki", 0xf0e68c), ("lavender", 0xe6e6fa), ("lavenderblush", 0xfff0f5),
    ("lawngreen", 0x7cfc00), ("lemonchiffon", 0xfffacd), ("lightblue", 0xadd8e6), ("lightcoral", 0xf08080), ("lightcyan", 0xe0ffff),
    ("lightgoldenrodyellow", 0xfafad2), ("lightgray", 0xd3d3d3), ("lightgreen", 0x90ee90), ("lightgrey", 0xd3d3d3), ("lightpink", 0xffb6c1),
    ("lightsalmon", 0xffa07a), ("lightseagreen", 0x20b2aa), ("lightskyblue", 0x87cefa), ("lightslategray", 0x778899), ("lightslategrey", 0x778899),
    ("lightsteelblue", 0xb0c4de), ("lightyellow", 0xffffe0), ("lime", 0x00ff00), ("limegreen", 0x32cd32), ("linen", 0xfaf0e6),
    ("magenta", 0xff00ff), ("maroon", 0x800000), ("mediumaquamarine", 0x66cdaa), ("mediumblue", 0x0000cd), ("mediumorchid", 0xba55d3),
    ("mediumpurple", 0x9370db), ("mediumseagreen", 0x3cb371), ("mediumslateblue", 0x7b68ee), ("mediumspringgreen", 0x00fa9a), ("mediumturquoise", 0x48d1cc),
    ("mediumvioletred", 0xc71585), ("midnightblue", 0x191970), ("mintcream", 0xf5fffa), ("mistyrose", 0xffe4e1), ("moccasin", 0xffe4b5),
    ("navajowhite", 0xffdead), ("navy", 0x000080), ("oldlace", 0xfdf5e6), ("olive", 0x808000), ("olivedrab", 0x6b8e23),
    ("orange", 0xffa500), ("orangered", 0xff4500), ("orchid", 0xda70d6), ("palegoldenrod", 0xeee8aa), ("palegreen", 0x98fb98),
    ("paleturquoise", 0xafeeee), ("palevioletred", 0xdb7093), ("papayawhip", 0xffefd5), ("peachpuff", 0xffdab9), ("peru", 0xcd853f),
    ("pink", 0xffc0cb), ("plum", 0xdda0dd), ("powderblue", 0xb0e0e6), ("purple", 0x800080), ("rebeccapurple", 0x663399),
    ("red", 0xff0000), ("rosybrown", 0xbc8f8f), ("royalblue", 0x4169e1), ("saddlebrown", 0x8b4513), ("salmon", 0xfa8072),
    ("sandybrown", 0xf4a460), ("seagreen", 0x2e8b57), ("seashell", 0xfff5ee), ("sienna", 0xa0522d), ("silver", 0xc0c0c0),
    ("skyblue", 0x87ceeb), ("slateblue", 0x6a5acd), ("slategray", 0x708090), ("slategrey", 0x708090), ("snow", 0xfffafa),
    ("springgreen", 0x00ff7f), ("steelblue", 0x4682b4), ("tan", 0xd2b48c), ("teal", 0x008080), ("thistle", 0xd8bfd8),
    ("tomato", 0xff6347), ("turquoise", 0x40e0d0), ("violet", 0xee82ee), ("wheat", 0xf5deb3), ("white", 0xffffff),
    ("whitesmoke", 0xf5f5f5), ("yellow", 0xffff00), ("yellowgreen", 0x9acd32),
];

#[cfg(test)]
mod tests {
    use super::*;

    fn css(s: &str) -> String {
        Rgba::parse(s).map(Rgba::css).unwrap_or_default()
    }

    #[test]
    fn css_colours_are_read() {
        assert!(NAMES.is_sorted_by_key(|n| n.0));
        assert_eq!(css("#f80"), "#ff8800");
        assert_eq!(css("#ff880080"), "#ff880080");
        assert_eq!(css("Tomato"), "#ff6347");
        assert_eq!(css("rgb(255 0 0 / 50%)"), "#ff000080");
        assert_eq!(css("rgba(1, 2, 3, 0)"), "#01020300");
        assert_eq!(css("hsl(120, 100%, 25%)"), "#008000");
        assert_eq!(css("hwb(0 100% 100%)"), "#808080");
        assert_eq!(css("oklch(0.62796 0.25768 29.2339)"), "#ff0000");
        assert_eq!(css("oklab(1 0 0)"), "#ffffff");
        for bad in ["#12345", "#é1", "red blue", "rgb(1,2)", "url(a)", "currentcolor", ""] {
            assert_eq!(Rgba::parse(bad), None, "{bad}")
        }
    }
    #[test]
    fn people_type_colours_their_way() {
        let t = |s: &str| Rgba::typed(s).map(|c| (c.0.css(), c.1));
        assert_eq!(t("f"), Some(("#ffffff".into(), false)));
        assert_eq!(t("#a0"), Some(("#a0a0a0".into(), false)));
        assert_eq!(t("ff880080"), Some(("#ff880080".into(), true)));
        assert_eq!(t("red"), Some(("#ff0000".into(), false)));
        assert_eq!(t("zz"), None);
    }
    #[test]
    fn every_format_gives_back_its_colour() {
        for c in [0xff8800ff, 0x12345680, 0x000000ff, 0xffffffff, 0x7f7f7fff, 0x0033ccff] {
            let c = Rgba::of(c);
            assert_eq!(Rgba::from(Hsv::from(c)).with_alpha(c.a).bits(), c.bits());
            let (h, s, l) = c.hsl();
            assert_eq!(from_hsl(h, s, l).with_alpha(c.a).bits(), c.bits());
        }
        let c = Rgba::of(0xff8800ff);
        assert_eq!(c.fields(Format::Hsl), ["32", "100", "50"]);
        assert_eq!(c.fields(Format::Rgb), ["255", "136", "0"]);
        assert_eq!(c.with_field(Format::Rgb, 2, 255.0).css(), "#ff88ff");
        assert_eq!(c.with_field(Format::Hsb, 1, 0.0).css(), "#ffffff");
    }
}
