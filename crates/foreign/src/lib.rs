// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the readers of other apps' files share: what they take from JSON, and the HTML and CSS they write.
mod copies;
mod round;

pub use copies::{changes, is_of_letters, make_style, only};
pub use round::rounded;
use kalka_doc::{decls, escape_attr};
use serde_json::Value;

/// A member that is words, or none.
pub fn word<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("")
}
/// What a list holds.
pub fn items(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], |a| a)
}
/// A number; one no file means is none.
pub fn num(v: &Value, usual: f64) -> f64 {
    v.as_f64().filter(|x| x.abs() < 1e9).unwrap_or(usual)
}
/// A member that is yes or no.
pub fn on(v: &Value, key: &str, usual: bool) -> bool {
    v[key].as_bool().unwrap_or(usual)
}

/// Writes an attribute of a tag that is still open; an empty one is left out.
pub fn put(out: &mut String, name: &str, value: &str) {
    if !value.is_empty() {
        out.push(' ');
        out.push_str(name);
        out.push_str("=\"");
        escape_attr(out, value);
        out.push('"')
    }
}

/// The declarations of a layer.
#[derive(Default)]
pub struct Css(pub String);
impl Css {
    /// An empty value adds none.
    pub fn put(&mut self, name: &str, value: impl AsRef<str>) {
        let value = value.as_ref();
        if !value.is_empty() {
            for s in [if self.0.is_empty() { "" } else { "; " }, name, ": ", value] {
                self.0.push_str(s)
            }
        }
    }
}

/// A number with at most `most` decimals.
pub fn cut(x: f64, most: i32) -> String {
    let part = 10f64.powi(most);
    let x = (x * part).round() / part;
    if x == 0.0 { "0".into() } else { x.to_string() }
}
pub fn n4(x: f64) -> String {
    cut(x, 4)
}
pub fn px(x: f64) -> String {
    n4(x) + "px"
}
/// Red, green, blue and what is seen of it, from 0 to 1.
pub fn color_css([r, g, b, a]: [f64; 4]) -> String {
    let [r, g, b] = [r, g, b].map(|x| (x * 255.0).round() as u8);
    if a > 0.9995 { format!("#{r:02x}{g:02x}{b:02x}") } else { format!("rgba({r}, {g}, {b}, {})", cut(a, 3)) }
}

/// The number of a weight by its name, whatever else the name of a face says.
pub fn weight_of(style: &str) -> u32 {
    let s: String = style.to_ascii_lowercase().replace("italic", "").replace("oblique", "").chars().filter(char::is_ascii_alphanumeric).collect();
    // The long ones first: `extrabold` ends as `bold` does.
    const NAMES: [(&str, u32); 23] = [
        ("extralight", 200),
        ("ultralight", 200),
        ("extrabold", 800),
        ("ultrabold", 800),
        ("extrablack", 950),
        ("semibold", 600),
        ("demibold", 600),
        ("hairline", 100),
        ("regular", 400),
        ("medium", 500),
        ("black", 900),
        ("heavy", 900),
        ("light", 300),
        ("roman", 400),
        ("thin", 100),
        ("bold", 700),
        ("semi", 600),
        ("demi", 600),
        ("book", 400),
        ("med", 500),
        ("bd", 700),
        ("lt", 300),
        ("blk", 900),
    ];
    NAMES.iter().find(|n| s.contains(n.0)).map_or(400, |n| n.1)
}

/// A family's name as CSS takes it.
pub fn family_css(name: &str) -> String {
    if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphabetic() || c == ' ') {
        return name.into();
    }
    format!("'{}'", name.replace(['\'', '\\', '\n'], ""))
}

/// The declarations of `to` that `from` does not make, and a way back for those `to` leaves out.
pub fn differs(from: &str, to: &str) -> String {
    let mut css = Css::default();
    for (k, v) in decls(to) {
        if decls(from).all(|d| d != (k, v)) {
            css.put(k, v)
        }
    }
    for (k, _) in decls(from) {
        if decls(to).all(|d| d.0 != k) {
            css.put(k, if k == "color" { "inherit" } else if k == "text-transform" || k == "text-decoration-line" { "none" } else { "normal" })
        }
    }
    css.0
}
