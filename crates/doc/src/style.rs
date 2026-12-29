// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Reading and writing the declarations of a `style` attribute.

/// The declarations of a style, as written: `(name, value)`.
#[derive(Clone)]
pub struct Decls<'a>(&'a str);

pub fn decls(style: &str) -> Decls<'_> {
    Decls(style)
}

impl<'a> Iterator for Decls<'a> {
    type Item = (&'a str, &'a str);
    fn next(&mut self) -> Option<(&'a str, &'a str)> {
        loop {
            if self.0.is_empty() {
                return None;
            }
            let end = end_of(self.0);
            let one = &self.0[..end];
            self.0 = self.0.get(end + 1..).unwrap_or("");
            if let Some((n, v)) = one.split_once(':') {
                let (n, v) = (n.trim(), v.trim());
                if !n.is_empty() && !v.is_empty() {
                    return Some((n, v));
                }
            }
        }
    }
}

/// The `;` that ends the first declaration: not one within quotes or parentheses, as in `url(data:…;…)`.
fn end_of(s: &str) -> usize {
    let (mut quote, mut depth) = (0u8, 0i32);
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'\\' => i += 1,
            c if quote != 0 => {
                if c == quote {
                    quote = 0
                }
            }
            c @ (b'"' | b'\'') => quote = c,
            b'(' => depth += 1,
            b')' => depth -= 1,
            b';' if depth <= 0 => return i,
            _ => {}
        }
        i += 1
    }
    s.len()
}

/// Whether a declaration of `one` says `other` too, and so takes the place of what was said of it before.
fn hides(one: &str, other: &str) -> bool {
    let sides = |all: &[&str]| all.contains(&other);
    other.strip_prefix(one).is_some_and(|r| r.starts_with('-'))
        || match one {
            "font" => other == "line-height",
            "inset" => sides(&["top", "right", "bottom", "left"]),
            "inset-inline" => sides(&["left", "right"]),
            "inset-block" => sides(&["top", "bottom"]),
            "gap" => sides(&["row-gap", "column-gap"]),
            "padding-inline" => sides(&["padding-left", "padding-right"]),
            "padding-block" => sides(&["padding-top", "padding-bottom"]),
            "margin-inline" => sides(&["margin-left", "margin-right"]),
            "margin-block" => sides(&["margin-top", "margin-bottom"]),
            "border-radius" => other.starts_with("border-") && other.ends_with("-radius"),
            "border-color" | "border-style" | "border-width" => other.starts_with("border-") && other.ends_with(&one[6..]),
            _ => false,
        }
}
/// What can hide the declaration of a name: the place of the last one after its first that says it too, `font` after
/// `font-family`.
fn hider(style: &str, name: &str) -> Option<usize> {
    let at = decls(style).position(|d| d.0 == name)?;
    decls(style).enumerate().skip(at + 1).filter(|(_, d)| hides(d.0, name)).map(|x| x.0).last()
}
/// Whether something said later than it has the last word on what a declaration says.
pub(crate) fn is_hidden(style: &str, name: &str) -> bool {
    hider(style, name).is_some_and(|l| !decls(style).skip(l + 1).any(|d| d.0 == name))
}
/// A style with one declaration set, in its place when it was there; removed with an empty value. One that a later
/// one hides goes right after that one, or it would change nothing.
pub fn set_decl(style: &str, name: &str, value: &str) -> String {
    let mut out = String::with_capacity(style.len() + name.len() + value.len() + 4);
    let mut put = |n: &str, v: &str| {
        if !out.is_empty() {
            out.push_str("; ")
        }
        out.push_str(n);
        out.push_str(": ");
        out.push_str(v)
    };
    let mut done = value.is_empty();
    let after = if done { None } else { hider(style, name) };
    for (i, (n, v)) in decls(style).enumerate() {
        if n != name {
            put(n, v)
        } else if !done && after.is_none() {
            put(name, value);
            done = true
        }
        if after == Some(i) {
            put(name, value);
            done = true
        }
    }
    if !done {
        put(name, value)
    }
    out
}

/// The number of a length in pixels: `12.5px`, or `0`.
pub fn px(v: &str) -> Option<f32> {
    let v = v.trim();
    let n = v.strip_suffix("px").unwrap_or(v).trim_end().parse::<f32>().ok()?;
    (n.is_finite() && (v.ends_with("px") || n == 0.0)).then_some(n)
}

/// A length as Kalka writes it: whole when it can be, two decimals at most.
pub fn px_text(v: f32) -> String {
    let v = (v * 100.0).round() / 100.0;
    // `-0px` is no length anyone writes.
    format!("{}px", if v == 0.0 { 0.0 } else { v })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_semicolon_in_a_url_ends_nothing() {
        let d: Vec<_> = decls("background: url(data:image/png;base64,AA==); color : red;; content: \"a;b\"").collect();
        assert_eq!(d, [("background", "url(data:image/png;base64,AA==)"), ("color", "red"), ("content", "\"a;b\"")]);
    }

    #[test]
    fn a_declaration_keeps_its_place() {
        assert_eq!(set_decl("left: 1px; top: 2px", "left", "5px"), "left: 5px; top: 2px");
        assert_eq!(set_decl("left: 1px; top: 2px", "left", ""), "top: 2px");
        assert_eq!(set_decl("", "left", "5px"), "left: 5px");
        assert_eq!(set_decl("left: 1px; left: 2px", "left", "5px"), "left: 5px");
        // Hidden by one said later: after it, and not after what it would hide itself.
        assert_eq!(set_decl("font-family: A; color: red; font: 500 60px B; margin: 0", "font-family", "C"), "color: red; font: 500 60px B; font-family: C; margin: 0");
        assert_eq!(set_decl("border-left: 0; border: 1px solid red; border-left-color: blue", "border-left", "2px"), "border: 1px solid red; border-left: 2px; border-left-color: blue");
        assert_eq!(set_decl("border-left-color: red; border-color: blue", "border-left-color", "tan"), "border-color: blue; border-left-color: tan");
        assert_eq!(set_decl("font-family: A; font: 1px B; font-family: C", "font-family", "D"), "font: 1px B; font-family: D");
    }
}
