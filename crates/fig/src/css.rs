// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! CSS and numbers as they are written, colours and matrices.
use crate::kiwi::{Val, key};
use std::fmt::Write;

/// The declarations of a `style` attribute, being written.
#[derive(Default)]
pub struct Style(pub String);
impl Style {
    /// Adds a declaration; an empty value adds none.
    pub fn put(&mut self, name: &str, value: impl AsRef<str>) {
        let value = value.as_ref();
        if value.is_empty() {
            return;
        }
        if !self.0.is_empty() {
            self.0.push_str("; ")
        }
        self.0.push_str(name);
        self.0.push_str(": ");
        self.0.push_str(value)
    }
    pub fn has(&self, name: &str) -> bool {
        kalka_doc::decls(&self.0).any(|d| d.0 == name)
    }
}

/// A number with at most `most` decimals, as short as it can be.
pub fn trimmed(x: f64, most: usize) -> String {
    // Halves go up, as JavaScript rounds them: the official app writes the same.
    let part = 10f64.powi(most as i32);
    let x = if x.abs() < 1e9 { (x * part + 0.5).floor() / part } else { x };
    let mut s = format!("{x:.most$}");
    if s.contains('.') {
        s.truncate(s.trim_end_matches('0').trim_end_matches('.').len())
    }
    if s == "-0" { "0".into() } else { s }
}
/// As CSS and SVG are written, to a ten-thousandth.
pub fn n(x: f64) -> String {
    // Most sizes are whole.
    if x.fract() == 0.0 && x.abs() < 1e15 { (x as i64).to_string() } else { trimmed(x, 4) }
}
pub fn px(x: f64) -> String {
    let mut s = n(x);
    s.push_str("px");
    s
}
/// To a hundredth: what gradients need.
pub fn n2(x: f64) -> String {
    trimmed(x, 2)
}
/// The first that says something.
pub fn or(a: String, b: impl FnOnce() -> String) -> String {
    if a.is_empty() { b() } else { a }
}

#[derive(Clone, Copy, Debug)]
pub struct Color {
    pub r: f64,
    pub g: f64,
    pub b: f64,
    pub a: f64,
}
impl Color {
    pub fn of(v: Val) -> Color {
        Color { r: v.get(key::r).num(0.0), g: v.get(key::g).num(0.0), b: v.get(key::b).num(0.0), a: v.get(key::a).num(1.0) }
    }
    pub fn css(self, opacity: f64) -> String {
        let byte = |x: f64| (x.clamp(0.0, 1.0) * 255.0).round() as u8;
        let (r, g, b, a) = (byte(self.r), byte(self.g), byte(self.b), self.a * opacity);
        if a > 0.9995 { format!("#{r:02x}{g:02x}{b:02x}") } else { format!("rgba({r}, {g}, {b}, {})", trimmed(a.max(0.0), 3)) }
    }
    /// `#rrggbb`, with two more digits for what is seen through.
    pub fn hex(self) -> String {
        let bytes = [self.r, self.g, self.b, self.a].map(|x| (x.clamp(0.0, 1.0) * 255.0).round() as u8);
        let shown = if bytes[3] == 255 { &bytes[..3] } else { &bytes[..] };
        shown.iter().fold("#".into(), |s, b| s + &format!("{b:02x}"))
    }
    /// As the official app keeps one in JSON.
    pub fn json(self) -> serde_json::Value {
        serde_json::json!({ "r": self.r, "g": self.g, "b": self.b, "a": self.a })
    }
    pub fn mix(self, to: Color, t: f64) -> Color {
        let f = |a: f64, b: f64| a + (b - a) * t;
        Color { r: f(self.r, to.r), g: f(self.g, to.g), b: f(self.b, to.b), a: f(self.a, to.a) }
    }
}

/// A 2 by 3 matrix: `x' = a x + c y + e`, `y' = b x + d y + f`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mat {
    pub a: f64,
    pub b: f64,
    pub c: f64,
    pub d: f64,
    pub e: f64,
    pub f: f64,
}
impl Mat {
    pub fn of(v: Val) -> Mat {
        let g = |k, other| v.get(k).num(other);
        Mat { a: g(key::m00, 1.0), b: g(key::m10, 0.0), c: g(key::m01, 0.0), d: g(key::m11, 1.0), e: g(key::m02, 0.0), f: g(key::m12, 0.0) }
    }
    /// The way back; that of a flat matrix is no change.
    pub fn inverse(self) -> Mat {
        let Mat { a, b, c, d, e, f } = self;
        let det = a * d - b * c;
        if det.abs() < 1e-12 {
            return Mat { a: 1.0, b: 0.0, c: 0.0, d: 1.0, e: 0.0, f: 0.0 };
        }
        Mat { a: d / det, b: -b / det, c: -c / det, d: a / det, e: (c * f - d * e) / det, f: (b * e - a * f) / det }
    }
    pub fn on(self, x: f64, y: f64) -> (f64, f64) {
        (self.a * x + self.c * y + self.e, self.b * x + self.d * y + self.f)
    }
    pub fn css(self) -> String {
        format!("matrix({} {} {} {} {} {})", n(self.a), n(self.b), n(self.c), n(self.d), n(self.e), n(self.f))
    }
}

/// `a` and `b` joined with commas, for the lists of CSS.
pub fn list(items: impl IntoIterator<Item = String>) -> String {
    let mut out = String::new();
    for x in items {
        let _ = write!(out, "{}{x}", if out.is_empty() { "" } else { ", " });
    }
    out
}
