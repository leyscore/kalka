//! CSS colours: spaces, conversions, mixing.
use crate::maths::Maths;
use crate::css::*;

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Sp {
    Srgb,
    /// sRGB written with the legacy syntax (interpolated in sRGB by default)
    Legacy,
    SrgbLinear,
    P3,
    P3Linear,
    A98,
    Prophoto,
    Rec2020,
    XyzD50,
    XyzD65,
    Lab,
    Lch,
    Oklab,
    Oklch,
    Hsl,
    Hwb,
}

/// Components in their space; NaN stands for `none`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Color {
    pub s: Sp,
    pub c: [f32; 3],
    pub a: f32,
}

type M3 = [[f64; 3]; 3];
fn mul(m: &M3, v: [f64; 3]) -> [f64; 3] {
    [0, 1, 2].map(|i| m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2])
}
const SRGB_XYZ: M3 = [
    [0.41239079926595934, 0.357584339383878, 0.1804807884018343],
    [0.21263900587151027, 0.715168678767756, 0.07219231536073371],
    [0.01933081871559182, 0.11919477979462598, 0.9505321522496607],
];
const XYZ_SRGB: M3 = [
    [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
    [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
    [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const P3_XYZ: M3 = [
    [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
    [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
    [0.0, 0.04511338185890264, 1.043944368900976],
];
const A98_XYZ: M3 = [
    [0.5766690429101305, 0.1855582379065463, 0.1882286462349947],
    [0.29734497525053605, 0.6273635662554661, 0.07529145849399788],
    [0.02703136138641234, 0.07068885253582723, 0.9913375368376388],
];
const PRO_XYZ: M3 = [
    [0.7977604896723027, 0.13518583717574031, 0.0313493495815248],
    [0.2880711282292934, 0.7118432178101014, 0.00008565396060525902],
    [0.0, 0.0, 0.8251046025104601],
];
const REC_XYZ: M3 = [
    [0.6369580483012914, 0.14461690358620832, 0.1688809751641721],
    [0.2627002120112671, 0.6779980715188708, 0.05930171646986196],
    [0.0, 0.028072693049087428, 1.060985057710791],
];
const D65_D50: M3 = [
    [1.0479298208405488, 0.022946793341019088, -0.05019222954313557],
    [0.029627815688159344, 0.990434484573249, -0.01707382502938514],
    [-0.009243058152591178, 0.015055144896577895, 0.7518742899580008],
];
const LMS: M3 = [
    [0.819022437996703, 0.3619062600528904, -0.1288737815209879],
    [0.0329836539323885, 0.9292868615863434, 0.0361446663506424],
    [0.0481771893596242, 0.2642395317527308, 0.6335478284694309],
];
const LMS_OK: M3 = [
    [0.210454268309314, 0.7936177747023054, -0.0040720430116193],
    [1.9779985324311684, -2.4285922420485799, 0.450593709617411],
    [0.0259040424655478, 0.7827717124575296, -0.8086757549230774],
];
fn inv(m: &M3) -> M3 {
    let d = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0])
        + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    let mut r = [[0.0; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            let (a, b, c, e) = ((j + 1) % 3, (j + 2) % 3, (i + 1) % 3, (i + 2) % 3);
            r[i][j] = (m[a][c] * m[b][e] - m[a][e] * m[b][c]) / d;
        }
    }
    r
}
fn lin(x: f64) -> f64 {
    let a = x.abs();
    x.signum() * if a <= 0.04045 { a / 12.92 } else { ((a + 0.055) / 1.055).powf_(2.4) }
}
fn gam(x: f64) -> f64 {
    let a = x.abs();
    x.signum() * if a <= 0.0031308 { a * 12.92 } else { 1.055 * a.powf_(1.0 / 2.4) - 0.055 }
}
fn hsl_rgb(h: f64, s: f64, l: f64) -> [f64; 3] {
    let f = |n: f64| {
        let k = (n + h / 30.0).rem_euclid(12.0);
        l - s * l.min(1.0 - l) * (k - 3.0).min(9.0 - k).clamp(-1.0, 1.0)
    };
    [f(0.0), f(8.0), f(4.0)]
}

impl Color {
    pub const BLACK: Color = Color { s: Sp::Legacy, c: [0.0; 3], a: 1.0 };
    pub const WHITE: Color = Color { s: Sp::Legacy, c: [1.0; 3], a: 1.0 };
    pub const CLEAR: Color = Color { s: Sp::Legacy, c: [0.0; 3], a: 0.0 };
    pub fn rgb8(r: u8, g: u8, b: u8) -> Color {
        Color { s: Sp::Legacy, c: [r as f32 / 255.0, g as f32 / 255.0, b as f32 / 255.0], a: 1.0 }
    }
    fn xyz(&self) -> [f64; 3] {
        let v = self.c.map(|x| if x.is_nan() { 0.0 } else { x as f64 });
        let pol = |v: [f64; 3]| [v[0], v[1] * v[2].to_radians().cos_(), v[1] * v[2].to_radians().sin_()];
        match self.s {
            Sp::Srgb | Sp::Legacy => mul(&SRGB_XYZ, v.map(lin)),
            Sp::SrgbLinear => mul(&SRGB_XYZ, v),
            Sp::P3 => mul(&P3_XYZ, v.map(lin)),
            Sp::P3Linear => mul(&P3_XYZ, v),
            Sp::A98 => mul(&A98_XYZ, v.map(|x| x.signum() * x.abs().powf_(563.0 / 256.0))),
            Sp::Prophoto => {
                let l = v.map(|x| if x.abs() <= 16.0 / 512.0 { x / 16.0 } else { x.signum() * x.abs().powf_(1.8) });
                mul(&inv(&D65_D50), mul(&PRO_XYZ, l))
            }
            Sp::Rec2020 => mul(&REC_XYZ, v.map(|x| x.signum() * x.abs().powf_(2.4))),
            Sp::XyzD65 => v,
            Sp::XyzD50 => mul(&inv(&D65_D50), v),
            Sp::Lab | Sp::Lch => {
                let v = if self.s == Sp::Lch { pol(v) } else { v };
                let fy = (v[0] + 16.0) / 116.0;
                let fx = v[1] / 500.0 + fy;
                let fz = fy - v[2] / 200.0;
                let (k, e) = (24389.0 / 27.0, 216.0 / 24389.0);
                let g = |f: f64| if f.powi(3) > e { f.powi(3) } else { (116.0 * f - 16.0) / k };
                let y = if v[0] > k * e { fy.powi(3) } else { v[0] / k };
                mul(&inv(&D65_D50), [g(fx) * 0.3457 / 0.3585, y, g(fz) * (1.0 - 0.3457 - 0.3585) / 0.3585])
            }
            Sp::Oklab | Sp::Oklch => {
                let v = if self.s == Sp::Oklch { pol(v) } else { v };
                mul(&inv(&LMS), mul(&inv(&LMS_OK), v).map(|x| x * x * x))
            }
            Sp::Hsl => mul(&SRGB_XYZ, hsl_rgb(v[0], v[1] / 100.0, v[2] / 100.0).map(lin)),
            Sp::Hwb => mul(&SRGB_XYZ, hwb(v).map(lin)),
        }
    }
    pub fn to(&self, s: Sp) -> Color {
        if s == self.s {
            return *self;
        }
        let rgbish = |s: Sp| matches!(s, Sp::Srgb | Sp::Legacy);
        if rgbish(s) && rgbish(self.s) {
            return Color { s, ..*self };
        }
        // Exact shortcuts between sRGB and its cylindrical forms
        if rgbish(s) && self.s == Sp::Hsl {
            let v = self.c.map(|x| if x.is_nan() { 0.0 } else { x as f64 });
            return Color { s, c: hsl_rgb(v[0], v[1] / 100.0, v[2] / 100.0).map(|x| x as f32), a: self.a };
        }
        if rgbish(s) && self.s == Sp::Hwb {
            return Color { s, c: hwb(self.c.map(|x| if x.is_nan() { 0.0 } else { x as f64 })).map(|x| x as f32), a: self.a };
        }
        if matches!(s, Sp::Hsl | Sp::Hwb) {
            let [r, g, b] = self.to(Sp::Srgb).c.map(|x| if x.is_nan() { 0.0 } else { x as f64 });
            let (mx, mn) = (r.max(g).max(b), r.min(g).min(b));
            let l = (mx + mn) / 2.0;
            let d = mx - mn;
            let mut h = f64::NAN;
            let mut sat = 0.0;
            if d.abs() > 1e-5 {
                sat = if l == 0.0 || l == 1.0 { 0.0 } else { (mx - l) / l.min(1.0 - l) };
                h = if mx == r {
                    (g - b) / d + if g < b { 6.0 } else { 0.0 }
                } else if mx == g {
                    (b - r) / d + 2.0
                } else {
                    (r - g) / d + 4.0
                } * 60.0;
            }
            let c = if s == Sp::Hsl {
                if sat < 0.0 {
                    h += 180.0;
                    sat = -sat
                }
                [h.rem_euclid(360.0), sat * 100.0, l * 100.0]
            } else {
                [h, mn * 100.0, (1.0 - mx) * 100.0]
            };
            return Color { s, c: c.map(|x| x as f32), a: self.a };
        }
        let x = self.xyz();
        let cyl = |v: [f64; 3], e: f64| {
            let c = v[1].hypot_(v[2]);
            [v[0], c, if c < e { f64::NAN } else { v[2].atan2_(v[1]).to_degrees().rem_euclid(360.0) }]
        };
        let c = match s {
            Sp::Srgb | Sp::Legacy => mul(&XYZ_SRGB, x).map(gam),
            Sp::SrgbLinear => mul(&XYZ_SRGB, x),
            Sp::P3 => mul(&inv(&P3_XYZ), x).map(gam),
            Sp::P3Linear => mul(&inv(&P3_XYZ), x),
            Sp::A98 => mul(&inv(&A98_XYZ), x).map(|x| x.signum() * x.abs().powf_(256.0 / 563.0)),
            Sp::Prophoto => {
                mul(&inv(&PRO_XYZ), mul(&D65_D50, x)).map(|x| if x.abs() >= 1.0 / 512.0 { x.signum() * x.abs().powf_(1.0 / 1.8) } else { 16.0 * x })
            }
            Sp::Rec2020 => mul(&inv(&REC_XYZ), x).map(|x| x.signum() * x.abs().powf_(1.0 / 2.4)),
            Sp::XyzD65 => x,
            Sp::XyzD50 => mul(&D65_D50, x),
            Sp::Lab | Sp::Lch => {
                let v = mul(&D65_D50, x);
                let v = [v[0] / (0.3457 / 0.3585), v[1], v[2] / ((1.0 - 0.3457 - 0.3585) / 0.3585)];
                let (k, e) = (24389.0 / 27.0, 216.0 / 24389.0);
                let f = v.map(|t| if t > e { t.cbrt_() } else { (k * t + 16.0) / 116.0 });
                let l = [116.0 * f[1] - 16.0, 500.0 * (f[0] - f[1]), 200.0 * (f[1] - f[2])];
                if s == Sp::Lch { cyl(l, 0.0015) } else { l }
            }
            Sp::Oklab | Sp::Oklch => {
                let l = mul(&LMS_OK, mul(&LMS, x).map(crate::maths::Maths::cbrt_));
                if s == Sp::Oklch { cyl(l, 0.000004) } else { l }
            }
            _ => unreachable!(),
        };
        Color { s, c: c.map(|x| x as f32), a: self.a }
    }
    /// Unpremultiplied sRGB, clamped to [0, 1].
    pub fn srgb(&self) -> [f32; 4] {
        let c = self.to(Sp::Srgb);
        let f = |x: f32| if x.is_nan() { 0.0 } else { x.clamp(0.0, 1.0) };
        [f(c.c[0]), f(c.c[1]), f(c.c[2]), f(c.a)]
    }
    pub fn rgba8(&self) -> [u8; 4] {
        self.srgb().map(|x| (x * 255.0).round() as u8)
    }
    pub fn with_alpha(mut self, a: f32) -> Color {
        self.a = if self.a.is_nan() { 0.0 } else { self.a * a };
        self
    }
    pub fn is_clear(&self) -> bool {
        !(self.a > 0.0)
    }
    pub fn is_legacy(&self) -> bool {
        matches!(self.s, Sp::Legacy | Sp::Hsl | Sp::Hwb)
    }
}
fn hwb(v: [f64; 3]) -> [f64; 3] {
    let (w, b) = (v[1] / 100.0, v[2] / 100.0);
    if w + b >= 1.0 {
        return [w / (w + b); 3];
    }
    hsl_rgb(v[0], 1.0, 0.5).map(|x| x * (1.0 - w - b) + w)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Hue {
    Shorter,
    Longer,
    Increasing,
    Decreasing,
}

pub fn hue_index(s: Sp) -> Option<usize> {
    match s {
        Sp::Hsl | Sp::Hwb => Some(0),
        Sp::Lch | Sp::Oklch => Some(2),
        _ => None,
    }
}

/// Nature of each component: two components of the same nature match from one space to another.
fn kinds(s: Sp) -> [u8; 3] {
    match s {
        Sp::Hsl => [b'h', b'c', b'l'],
        Sp::Hwb => [b'h', b'w', b'k'],
        Sp::Lab | Sp::Oklab => [b'l', b'a', b'b'],
        Sp::Lch | Sp::Oklch => [b'l', b'c', b'h'],
        _ => [b'x', b'y', b'z'],
    }
}
/// Mix a·(1-t) + b·t in the given space, premultiplied alpha.
pub fn mix(a: &Color, b: &Color, t: f32, s: Sp, hue: Hue) -> Color {
    let conv = |x: &Color| {
        let mut y = x.to(s);
        if x.s != s {
            // `none` carries over between analogous components
            if x.c.iter().any(|v| v.is_nan()) {
                let (from, to) = (kinds(x.s), kinds(s));
                for i in (0..3).filter(|i| x.c[*i].is_nan()) {
                    if let Some(j) = to.iter().position(|k| *k == from[i]) {
                        y.c[j] = f32::NAN
                    }
                }
            }
        }
        y
    };
    let (mut p, mut q) = (conv(a), conv(b));
    for i in 0..3 {
        if p.c[i].is_nan() {
            p.c[i] = q.c[i]
        }
        if q.c[i].is_nan() {
            q.c[i] = p.c[i]
        }
    }
    if p.a.is_nan() {
        p.a = q.a
    }
    if q.a.is_nan() {
        q.a = p.a
    }
    let hi = hue_index(s);
    if let Some(h) = hi {
        let (x, mut y) = (p.c[h], q.c[h]);
        let d = y - x;
        match hue {
            Hue::Shorter => {
                if d > 180.0 {
                    y -= 360.0
                } else if d < -180.0 {
                    y += 360.0
                }
            }
            Hue::Longer => {
                if d > 0.0 && d < 180.0 {
                    y -= 360.0
                } else if d > -180.0 && d <= 0.0 {
                    y += 360.0
                }
            }
            Hue::Increasing => {
                if d < 0.0 {
                    y += 360.0
                }
            }
            Hue::Decreasing => {
                if d > 0.0 {
                    y -= 360.0
                }
            }
        }
        q.c[h] = y;
    }
    let al = p.a * (1.0 - t) + q.a * t;
    let mut c = [0.0; 3];
    for i in 0..3 {
        c[i] = if Some(i) == hi {
            p.c[i] * (1.0 - t) + q.c[i] * t
        } else if al == 0.0 || al.is_nan() {
            p.c[i] * (1.0 - t) + q.c[i] * t
        } else {
            (p.c[i] * p.a * (1.0 - t) + q.c[i] * q.a * t) / al
        };
    }
    Color { s, c, a: al }
}

pub fn space(n: &str) -> Option<Sp> {
    Some(match n.to_ascii_lowercase().as_str() {
        "srgb" => Sp::Srgb,
        "srgb-linear" => Sp::SrgbLinear,
        "display-p3" => Sp::P3,
        "display-p3-linear" => Sp::P3Linear,
        "a98-rgb" => Sp::A98,
        "prophoto-rgb" => Sp::Prophoto,
        "rec2020" => Sp::Rec2020,
        "xyz" | "xyz-d65" => Sp::XyzD65,
        "xyz-d50" => Sp::XyzD50,
        "lab" => Sp::Lab,
        "lch" => Sp::Lch,
        "oklab" => Sp::Oklab,
        "oklch" => Sp::Oklch,
        "hsl" => Sp::Hsl,
        "hwb" => Sp::Hwb,
        _ => return None,
    })
}

/// Reads `in oklch longer hue`. Returns the number of tokens (without spaces) consumed.
pub fn interp(t: &[T]) -> Option<(Sp, Hue, usize)> {
    if !t.first()?.is("in") {
        return None;
    }
    let s = space(t.get(1)?.ident()?)?;
    if t.get(3).is_some_and(|x| x.is("hue")) {
        let h = match t[2].ident()?.to_ascii_lowercase().as_str() {
            "shorter" => Hue::Shorter,
            "longer" => Hue::Longer,
            "increasing" => Hue::Increasing,
            "decreasing" => Hue::Decreasing,
            _ => return None,
        };
        hue_index(s)?;
        return Some((s, h, 4));
    }
    Some((s, Hue::Shorter, 2))
}

/// Context for reading a colour.
pub struct Cc<'a> {
    pub current: Color,
    pub dark: bool,
    /// Evaluates a calc(): (token, base of percentages, keywords r/g/b…)
    pub num: &'a dyn Fn(&T, f32, &[(&str, f32)]) -> Option<f32>,
}

pub fn parse(t: &T, cx: &Cc) -> Option<Color> {
    match t {
        T::Hash(h, _) => {
            let h: Vec<u32> = h.chars().map(|c| c.to_digit(16)).collect::<Option<_>>()?;
            let v = match h.len() {
                3 | 4 => h.iter().map(|x| x * 17).collect::<Vec<_>>(),
                6 | 8 => h.chunks(2).map(|c| c[0] * 16 + c[1]).collect(),
                _ => return None,
            };
            let f = |i: usize| v[i] as f32 / 255.0;
            Some(Color { s: Sp::Legacy, c: [f(0), f(1), f(2)], a: if v.len() == 4 { f(3) } else { 1.0 } })
        }
        T::Ident(n) => {
            let n = n.to_ascii_lowercase();
            match n.as_str() {
                "transparent" => return Some(Color::CLEAR),
                "currentcolor" => return Some(cx.current),
                _ => {}
            }
            if let Ok(i) = NAMED.binary_search_by(|x| x.0.cmp(&n)) {
                let v = NAMED[i].1;
                return Some(Color::rgb8((v >> 16) as u8, (v >> 8) as u8, v as u8));
            }
            let (l, d) = match n.as_str() {
                "canvas" | "window" | "background" | "menu" | "infobackground" | "appworkspace" | "scrollbar" | "activecaption" | "inactivecaption" => (0xffffff, 0x121212),
                "canvastext" | "windowtext" | "menutext" | "infotext" | "captiontext" | "windowframe" | "activeborder" | "inactiveborder" | "threeddarkshadow" | "threedhighlight" | "threedlightshadow" | "threedshadow" | "buttonborder" | "buttontext" | "fieldtext" => (0, 0xffffff),
                "linktext" | "-webkit-link" => (0x0000ee, 0x9e9eff),
                "visitedtext" => (0x551a8b, 0xd0adf0),
                "-webkit-focus-ring-color" => (0x101010, 0xeeeeee),
                "activetext" | "-webkit-activelink" => (0xff0000, 0xff0000),
                "buttonface" | "threedface" | "buttonshadow" | "buttonhighlight" => (0xefefef, 0x6b6b6b),
                "field" => (0xffffff, 0x3b3b3b),
                "highlight" => return Some(Color { a: 0.8, ..Color::rgb8(0, 65, 198) }),
                "selecteditem" => (0x1967d2, 0x99c8ff),
                "highlighttext" | "accentcolortext" => (0xffffff, 0xffffff),
                "selecteditemtext" => (0xffffff, 0x3b3b3b),
                "mark" => (0xffff00, 0xffff00),
                "marktext" => (0, 0),
                "graytext" | "inactivecaptiontext" => (0x808080, 0x808080),
                "accentcolor" => (0x0075ff, 0x0075ff),
                _ => return None,
            };
            let v: u32 = if cx.dark { d } else { l };
            Some(Color::rgb8((v >> 16) as u8, (v >> 8) as u8, v as u8))
        }
        T::Func(n, a) => {
            let nw = no_ws(a);
            match &**n {
                "light-dark" => {
                    let p = split_comma(a);
                    if p.len() != 2 || p.iter().any(|x| x.len() != 1) {
                        return None;
                    }
                    let l = parse(&p[0][0], cx)?;
                    let d = parse(&p[1][0], cx)?;
                    Some(if cx.dark { d } else { l })
                }
                "color-mix" => {
                    let mut p: Vec<Vec<T>> = split_comma(a).iter().map(|x| no_ws(x)).collect();
                    let (s, h) = match interp(&p[0]) {
                        Some((s, h, _)) => {
                            p.remove(0);
                            (s, h)
                        }
                        None => (Sp::Oklab, Hue::Shorter),
                    };
                    let mut it = vec![];
                    for q in &p {
                        let mut col = None;
                        let mut pc = None;
                        for x in q {
                            match x {
                                T::Pct(v) => {
                                    if !(0.0..=100.0).contains(v) {
                                        return None;
                                    }
                                    pc = Some(*v)
                                }
                                T::Func(f, _) if &**f == "calc" => pc = Some((cx.num)(x, 100.0, &[])?),
                                _ => col = Some(parse(x, cx)?),
                            }
                        }
                        it.push((col?, pc))
                    }
                    if it.is_empty() {
                        return None;
                    }
                    let known: f32 = it.iter().filter_map(|x| x.1).sum();
                    let miss = it.iter().filter(|x| x.1.is_none()).count();
                    let mut w: Vec<f32> = it.iter().map(|x| x.1.unwrap_or(((100.0 - known) / miss as f32).max(0.0))).collect();
                    let sum: f32 = w.iter().sum();
                    if sum <= 0.0 {
                        return None;
                    }
                    let am = (sum / 100.0).min(1.0);
                    w.iter_mut().for_each(|x| *x /= sum);
                    let mut acc = it[0].0;
                    let mut aw = w[0];
                    if it.len() == 1 {
                        acc = acc.to(s)
                    }
                    for k in 1..it.len() {
                        let tot = aw + w[k];
                        if tot > 0.0 {
                            acc = mix(&acc, &it[k].0, w[k] / tot, s, h)
                        }
                        aw = tot;
                    }
                    if s == Sp::Srgb {
                        // A colour mixed in srgb is no longer "legacy"
                        acc.s = Sp::Srgb
                    }
                    if matches!(acc.s, Sp::Hsl | Sp::Hwb) {
                        acc = acc.to(Sp::Srgb)
                    }
                    acc.a *= am;
                    Some(acc)
                }
                "rgb" | "rgba" | "hsl" | "hsla" | "hwb" | "lab" | "lch" | "oklab" | "oklch" | "color" => {
                    let mut v = &nw[..];
                    let mut from = None;
                    if v.first().is_some_and(|x| x.is("from")) {
                        from = Some(parse(v.get(1)?, cx)?);
                        v = &v[2..];
                    }
                    let mut s = match &**n {
                        "rgb" | "rgba" => Sp::Legacy,
                        "hsl" | "hsla" => Sp::Hsl,
                        "color" => {
                            let s = space(v.first()?.ident()?)?;
                            v = &v[1..];
                            s
                        }
                        x => space(x)?,
                    };
                    let legacy = v.iter().any(|x| matches!(x, T::Comma));
                    let v: Vec<&T> = v.iter().filter(|x| !matches!(x, T::Comma | T::Delim('/'))).collect();
                    let raw = |x: &T| !matches!(x, T::Func(..));
                    // The hue is never a percentage; with commas, the other two always are
                    if matches!(s, Sp::Hsl | Sp::Hwb) && (matches!(v.first(), Some(T::Pct(_))) || legacy && v.iter().skip(1).take(2).any(|x| raw(x) && !matches!(x, T::Pct(_)))) {
                        return None;
                    }
                    if legacy && nw.iter().filter(|x| matches!(x, T::Comma)).count() + 1 != v.len() {
                        return None;
                    }
                    if legacy && v.len() >= 3 {
                        // Legacy syntax: no mixing of numbers and percentages
                        let p = v[..3].iter().filter(|x| matches!(x, T::Pct(_))).count();
                        let n = v[..3].iter().filter(|x| matches!(x, T::Num(..))).count();
                        if s == Sp::Legacy && p > 0 && n > 0 {
                            return None;
                        }
                    }
                    let mut kw: Vec<(&str, f32)> = vec![];
                    if let Some(f) = from {
                        if s == Sp::Legacy {
                            s = Sp::Srgb
                        }
                        let f = f.to(s);
                        let names: [&str; 3] = match s {
                            Sp::Hsl => ["h", "s", "l"],
                            Sp::Hwb => ["h", "w", "b"],
                            Sp::Lab | Sp::Oklab => ["l", "a", "b"],
                            Sp::Lch | Sp::Oklch => ["l", "c", "h"],
                            Sp::XyzD50 | Sp::XyzD65 => ["x", "y", "z"],
                            _ => ["r", "g", "b"],
                        };
                        let m = if matches!(&**n, "rgb" | "rgba") { 255.0 } else { 1.0 };
                        for i in 0..3 {
                            kw.push((names[i], if f.c[i].is_nan() { 0.0 } else { f.c[i] * m }))
                        }
                        kw.push(("alpha", f.a));
                    }
                    if v.len() < 3 || v.len() > 4 {
                        return None;
                    }
                    // Base of percentages per component
                    let base: [f32; 3] = match (&**n, s) {
                        ("rgb" | "rgba", _) => [255.0; 3],
                        (_, Sp::Hsl | Sp::Hwb) => [360.0, 100.0, 100.0],
                        (_, Sp::Lab) => [100.0, 125.0, 125.0],
                        (_, Sp::Lch) => [100.0, 150.0, 360.0],
                        (_, Sp::Oklab) => [1.0, 0.4, 0.4],
                        (_, Sp::Oklch) => [1.0, 0.4, 360.0],
                        _ => [1.0; 3],
                    };
                    let mut c = [0.0f32; 3];
                    for i in 0..3 {
                        c[i] = if v[i].is("none") { if legacy { return None } else { f32::NAN } } else { (cx.num)(v[i], base[i], &kw)? };
                    }
                    let mut a = match v.get(3) {
                        None => {
                            if from.is_some() {
                                kw[3].1
                            } else {
                                1.0
                            }
                        }
                        Some(x) if x.is("none") => f32::NAN,
                        Some(x) => (cx.num)(x, 1.0, &kw)?,
                    };
                    if !a.is_nan() {
                        a = a.clamp(0.0, 1.0)
                    }
                    if matches!(&**n, "rgb" | "rgba") {
                        c = c.map(|x| x / 255.0);
                        if from.is_none() {
                            c = c.map(|x| if x.is_nan() { x } else { (x.clamp(0.0, 1.0) * 255.0).round() / 255.0 })
                        }
                    }
                    match s {
                        Sp::Lab | Sp::Lch => c[0] = c[0].clamp(0.0, 100.0),
                        Sp::Oklab | Sp::Oklch => c[0] = c[0].clamp(0.0, 1.0),
                        _ => {}
                    }
                    if matches!(s, Sp::Lch | Sp::Oklch) && !c[1].is_nan() {
                        c[1] = c[1].max(0.0)
                    }
                    let mut col = Color { s, c, a };
                    // `none` does not exist in the legacy syntax
                    if s == Sp::Legacy && (a.is_nan() || c.iter().any(|x| x.is_nan())) {
                        col.s = Sp::Srgb
                    }
                    if matches!(s, Sp::Hsl | Sp::Hwb) {
                        if s == Sp::Hsl && !c[1].is_nan() {
                            col.c[1] = c[1].max(0.0)
                        }
                        if !col.c.iter().any(|x| x.is_nan()) {
                            col = col.to(if from.is_some() { Sp::Srgb } else { Sp::Legacy });
                            if from.is_none() {
                                col.c = col.c.map(|x| (x.clamp(0.0, 1.0) * 255.0).round() / 255.0)
                            }
                        }
                    }
                    Some(col)
                }
                "contrast-color" => {
                    let c = parse(nw.first()?, cx)?.to(Sp::SrgbLinear).c;
                    let l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
                    Some(if (1.05 / (l + 0.05)) >= ((l + 0.05) / 0.05) { Color::rgb8(255, 255, 255) } else { Color::BLACK })
                }
                _ => None,
            }
        }
        _ => None,
    }
}

pub static NAMED: &[(&str, u32)] = &[
    ("aliceblue", 0xf0f8ff),
    ("antiquewhite", 0xfaebd7),
    ("aqua", 0x00ffff),
    ("aquamarine", 0x7fffd4),
    ("azure", 0xf0ffff),
    ("beige", 0xf5f5dc),
    ("bisque", 0xffe4c4),
    ("black", 0x000000),
    ("blanchedalmond", 0xffebcd),
    ("blue", 0x0000ff),
    ("blueviolet", 0x8a2be2),
    ("brown", 0xa52a2a),
    ("burlywood", 0xdeb887),
    ("cadetblue", 0x5f9ea0),
    ("chartreuse", 0x7fff00),
    ("chocolate", 0xd2691e),
    ("coral", 0xff7f50),
    ("cornflowerblue", 0x6495ed),
    ("cornsilk", 0xfff8dc),
    ("crimson", 0xdc143c),
    ("cyan", 0x00ffff),
    ("darkblue", 0x00008b),
    ("darkcyan", 0x008b8b),
    ("darkgoldenrod", 0xb8860b),
    ("darkgray", 0xa9a9a9),
    ("darkgreen", 0x006400),
    ("darkgrey", 0xa9a9a9),
    ("darkkhaki", 0xbdb76b),
    ("darkmagenta", 0x8b008b),
    ("darkolivegreen", 0x556b2f),
    ("darkorange", 0xff8c00),
    ("darkorchid", 0x9932cc),
    ("darkred", 0x8b0000),
    ("darksalmon", 0xe9967a),
    ("darkseagreen", 0x8fbc8f),
    ("darkslateblue", 0x483d8b),
    ("darkslategray", 0x2f4f4f),
    ("darkslategrey", 0x2f4f4f),
    ("darkturquoise", 0x00ced1),
    ("darkviolet", 0x9400d3),
    ("deeppink", 0xff1493),
    ("deepskyblue", 0x00bfff),
    ("dimgray", 0x696969),
    ("dimgrey", 0x696969),
    ("dodgerblue", 0x1e90ff),
    ("firebrick", 0xb22222),
    ("floralwhite", 0xfffaf0),
    ("forestgreen", 0x228b22),
    ("fuchsia", 0xff00ff),
    ("gainsboro", 0xdcdcdc),
    ("ghostwhite", 0xf8f8ff),
    ("gold", 0xffd700),
    ("goldenrod", 0xdaa520),
    ("gray", 0x808080),
    ("green", 0x008000),
    ("greenyellow", 0xadff2f),
    ("grey", 0x808080),
    ("honeydew", 0xf0fff0),
    ("hotpink", 0xff69b4),
    ("indianred", 0xcd5c5c),
    ("indigo", 0x4b0082),
    ("ivory", 0xfffff0),
    ("khaki", 0xf0e68c),
    ("lavender", 0xe6e6fa),
    ("lavenderblush", 0xfff0f5),
    ("lawngreen", 0x7cfc00),
    ("lemonchiffon", 0xfffacd),
    ("lightblue", 0xadd8e6),
    ("lightcoral", 0xf08080),
    ("lightcyan", 0xe0ffff),
    ("lightgoldenrodyellow", 0xfafad2),
    ("lightgray", 0xd3d3d3),
    ("lightgreen", 0x90ee90),
    ("lightgrey", 0xd3d3d3),
    ("lightpink", 0xffb6c1),
    ("lightsalmon", 0xffa07a),
    ("lightseagreen", 0x20b2aa),
    ("lightskyblue", 0x87cefa),
    ("lightslategray", 0x778899),
    ("lightslategrey", 0x778899),
    ("lightsteelblue", 0xb0c4de),
    ("lightyellow", 0xffffe0),
    ("lime", 0x00ff00),
    ("limegreen", 0x32cd32),
    ("linen", 0xfaf0e6),
    ("magenta", 0xff00ff),
    ("maroon", 0x800000),
    ("mediumaquamarine", 0x66cdaa),
    ("mediumblue", 0x0000cd),
    ("mediumorchid", 0xba55d3),
    ("mediumpurple", 0x9370db),
    ("mediumseagreen", 0x3cb371),
    ("mediumslateblue", 0x7b68ee),
    ("mediumspringgreen", 0x00fa9a),
    ("mediumturquoise", 0x48d1cc),
    ("mediumvioletred", 0xc71585),
    ("midnightblue", 0x191970),
    ("mintcream", 0xf5fffa),
    ("mistyrose", 0xffe4e1),
    ("moccasin", 0xffe4b5),
    ("navajowhite", 0xffdead),
    ("navy", 0x000080),
    ("oldlace", 0xfdf5e6),
    ("olive", 0x808000),
    ("olivedrab", 0x6b8e23),
    ("orange", 0xffa500),
    ("orangered", 0xff4500),
    ("orchid", 0xda70d6),
    ("palegoldenrod", 0xeee8aa),
    ("palegreen", 0x98fb98),
    ("paleturquoise", 0xafeeee),
    ("palevioletred", 0xdb7093),
    ("papayawhip", 0xffefd5),
    ("peachpuff", 0xffdab9),
    ("peru", 0xcd853f),
    ("pink", 0xffc0cb),
    ("plum", 0xdda0dd),
    ("powderblue", 0xb0e0e6),
    ("purple", 0x800080),
    ("rebeccapurple", 0x663399),
    ("red", 0xff0000),
    ("rosybrown", 0xbc8f8f),
    ("royalblue", 0x4169e1),
    ("saddlebrown", 0x8b4513),
    ("salmon", 0xfa8072),
    ("sandybrown", 0xf4a460),
    ("seagreen", 0x2e8b57),
    ("seashell", 0xfff5ee),
    ("sienna", 0xa0522d),
    ("silver", 0xc0c0c0),
    ("skyblue", 0x87ceeb),
    ("slateblue", 0x6a5acd),
    ("slategray", 0x708090),
    ("slategrey", 0x708090),
    ("snow", 0xfffafa),
    ("springgreen", 0x00ff7f),
    ("steelblue", 0x4682b4),
    ("tan", 0xd2b48c),
    ("teal", 0x008080),
    ("thistle", 0xd8bfd8),
    ("tomato", 0xff6347),
    ("turquoise", 0x40e0d0),
    ("violet", 0xee82ee),
    ("wheat", 0xf5deb3),
    ("white", 0xffffff),
    ("whitesmoke", 0xf5f5f5),
    ("yellow", 0xffff00),
    ("yellowgreen", 0x9acd32),
];
