// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Texts: their letters, and the runs of them written apart.
use crate::Sketch;
use crate::css::{Fill, borders, fill_type, frame, shown};
use kalka_doc::escape_text;
use kalka_foreign::{Css, differs, family_css, items, n4, num, on, put, px, weight_of, word};
use serde_json::Value;

/// A font by its PostScript name: `SFProText-SemiboldItalic` is a family, a weight and a slant.
struct Font {
    family: String,
    weight: u32,
    italic: bool,
}

/// The words of a name written as one: `OpenSans`, `IBMPlexSans`.
fn apart(name: &str) -> String {
    let c: Vec<char> = name.replace("JetBrains", "Jetbrains").chars().collect();
    let mut out = String::new();
    for (i, x) in c.iter().enumerate() {
        let before = i.checked_sub(1).map(|j| c[j]);
        let starts = x.is_uppercase() && before.is_some_and(|b| b.is_lowercase() || b.is_uppercase() && c.get(i + 1).is_some_and(|n| n.is_lowercase()));
        if starts || x.is_ascii_digit() && before.is_some_and(|b| b.is_lowercase()) {
            out.push(' ')
        }
        out.push(*x)
    }
    out.replace("Jetbrains", "JetBrains")
}

/// Runs of a text: what it says there, and its attributes.
pub fn runs(n: &Value) -> Vec<(String, &Value)> {
    let said = &n["attributedString"];
    let all: Vec<u16> = word(said, "string").encode_utf16().collect();
    let mut out: Vec<(String, &Value)> = vec![];
    let mut at = 0;
    for a in items(&said["attributes"]) {
        // Counted as UTF-16 does.
        let from = (num(&a["location"], 0.0).max(0.0) as usize).clamp(at, all.len());
        let to = from.saturating_add(num(&a["length"], 0.0).max(0.0) as usize).min(all.len());
        if to > from {
            // One without attributes goes with the next.
            out.push((String::from_utf16_lossy(&all[at..to]), &a["attributes"]));
            at = to
        }
    }
    if at < all.len() || out.is_empty() {
        let rest = String::from_utf16_lossy(&all[at..]);
        match out.last_mut() {
            Some(l) => l.0.push_str(&rest),
            None => out.push((rest, &n["style"]["textStyle"]["encodedAttributes"])),
        }
    }
    for r in &mut out {
        r.0 = r.0.replace("\r\n", "\n").replace(['\r', '\u{2028}', '\u{2029}'], "\n")
    }
    out
}

/// The attributes most of a text has: those its layer says.
pub fn main<'v>(runs: &[(String, &'v Value)]) -> &'v Value {
    runs.iter().max_by_key(|r| r.0.len()).map_or(&Value::Null, |r| r.1)
}

/// The width comes from the words alone.
pub fn is_free(n: &Value) -> bool {
    num(&n["textBehaviour"], 0.0) == 0.0
}
/// The sides that are as long as the words need.
pub fn hugs(n: &Value, laid: bool) -> [bool; 2] {
    // Words set in the middle or at the end of a place given by hand would grow the wrong way.
    let left = matches!(align(&runs(n)[0].1["paragraphStyle"]), "" | "left");
    [is_free(n) && (laid || left), num(&n["textBehaviour"], 0.0) != 2.0]
}
fn align(paragraph: &Value) -> &'static str {
    ["", "right", "center", "justify"].get(num(&paragraph["alignment"], 0.0) as usize).map_or("", |a| a)
}

impl Sketch<'_> {
    fn font(&self, name: &str) -> Font {
        let (family, style) = name.split_once('-').unwrap_or((name, ""));
        let slanted = style.to_ascii_lowercase();
        Font {
            family: self.fonts.get(name).cloned().unwrap_or_else(|| apart(family)),
            weight: weight_of(style),
            italic: slanted.contains("italic") || slanted.contains("oblique") || slanted.ends_with("it"),
        }
    }

    /// What attributes say of letters.
    pub fn letters(&self, a: &Value, css: &mut Css) {
        let font = &a["MSAttributedStringFontAttribute"]["attributes"];
        if !a["MSAttributedStringColorAttribute"].is_null() {
            css.put("color", self.color(&a["MSAttributedStringColorAttribute"], 1.0))
        }
        if !word(font, "name").is_empty() {
            let f = self.font(word(font, "name"));
            css.put("font-family", family_css(&f.family));
            // A variable font says its axes by the numbers their four letters make.
            let mut weight = f.weight as f64;
            let mut axes = vec![];
            for (k, v) in font["variation"].as_object().into_iter().flatten() {
                let tag = k.parse::<u32>().map_or(k.clone(), |t| String::from_utf8_lossy(&t.to_be_bytes()).into_owned());
                if tag == "wght" {
                    weight = num(v, weight).clamp(1.0, 1000.0)
                } else if tag.len() == 4 && tag.chars().all(|c| c.is_ascii_alphanumeric()) {
                    axes.push(format!("'{tag}' {}", n4(num(v, 0.0))))
                }
            }
            css.put("font-weight", n4(weight));
            css.put("font-style", if f.italic { "italic" } else { "" });
            css.put("font-variation-settings", axes.join(", "))
        }
        if num(&font["size"], 0.0) > 0.0 {
            css.put("font-size", px(num(&font["size"], 14.0)))
        }
        let apart = num(&a["kerning"], 0.0);
        if apart != 0.0 {
            css.put("letter-spacing", px(apart))
        }
        let lines: Vec<&str> = [("underlineStyle", "underline"), ("strikethroughStyle", "line-through")].iter().filter(|l| num(&a[l.0], 0.0) > 0.0).map(|l| l.1).collect();
        css.put("text-decoration-line", lines.join(" "));
        css.put("text-transform", ["", "uppercase", "lowercase"].get(num(&a["MSAttributedStringTextTransformAttribute"], 0.0) as usize).map_or("", |s| s))
    }

    pub fn text_css(&self, n: &Value, css: &mut Css) {
        let runs = runs(n);
        let a = main(&runs);
        self.letters(a, css);
        // Fills are drawn in place of the colour of the letters.
        let fills: Vec<&Value> = shown(&n["style"], "fills").collect();
        let [_, _, w, h] = frame(n);
        match fills[..] {
            [] if a["MSAttributedStringColorAttribute"].is_null() => css.put("color", "#000000"),
            [] => {}
            [one] if fill_type(one) == Fill::Color => css.put("color", self.flat(one)),
            _ => {
                self.fills(&n["style"], [w, h], css);
                css.put("-webkit-background-clip", "text");
                css.put("background-clip", "text");
                css.put("color", "transparent")
            }
        }
        if let Some(b) = borders(&n["style"]).last() {
            css.put("-webkit-text-stroke", format!("{} {}", px(num(&b["thickness"], 1.0)), self.flat(b)))
        }
        let p = &a["paragraphStyle"];
        let line = num(&p["maximumLineHeight"], 0.0).max(num(&p["minimumLineHeight"], 0.0));
        css.put("line-height", if line > 0.0 { px(line) } else { measured(n, a, &runs) });
        css.put("text-align", align(p));
        let down = &a["textStyleVerticalAlignmentKey"];
        let down = if num(&n["textBehaviour"], 0.0) == 2.0 { num(down, num(&n["style"]["textStyle"]["verticalAlignment"], 0.0)) } else { 0.0 };
        css.put("align-content", ["", "center", "end"].get(down as usize).map_or("", |s| s));
        css.put("white-space", if is_free(n) { "pre" } else { "pre-wrap" })
    }

    pub fn write_text(&self, n: &Value, out: &mut String) {
        let runs = runs(n);
        let mut base = Css::default();
        self.letters(main(&runs), &mut base);
        let gap = num(&runs[0].1["paragraphStyle"]["paragraphSpacing"], 0.0);
        let pieces: Vec<(&str, String)> = runs
            .iter()
            .map(|(s, a)| {
                let mut css = Css::default();
                self.letters(a, &mut css);
                (&**s, differs(&base.0, &css.0))
            })
            .collect();
        let write = |s: &str, css: &str, out: &mut String| {
            if css.is_empty() {
                return escape_text(out, s);
            }
            out.push_str("<span");
            put(out, "style", css);
            out.push('>');
            escape_text(out, s);
            out.push_str("</span>")
        };
        if gap <= 0.0 || !pieces.iter().any(|p| p.0.contains('\n')) {
            for (s, css) in &pieces {
                write(s, css, out)
            }
            return;
        }
        // Paragraphs set apart are blocks of their own.
        let last = pieces.iter().map(|p| p.0.matches('\n').count()).sum::<usize>();
        let open = |i: usize, out: &mut String| {
            out.push_str("<p");
            put(out, "style", &if i < last { format!("margin: 0 0 {}", px(gap)) } else { "margin: 0".into() });
            out.push('>')
        };
        let (mut at, mut empty) = (0, true);
        open(0, out);
        for (s, css) in &pieces {
            for (i, part) in s.split('\n').enumerate() {
                if i > 0 {
                    out.push_str(if empty { "<br></p>" } else { "</p>" });
                    (at, empty) = (at + 1, true);
                    open(at, out)
                }
                if !part.is_empty() {
                    write(part, css, out);
                    empty = false
                }
            }
        }
        out.push_str(if empty { "<br></p>" } else { "</p>" })
    }
}

/// The height of a line the file does not say: what Sketch measured tells it.
fn measured(n: &Value, a: &Value, runs: &[(String, &Value)]) -> String {
    let size = num(&a["MSAttributedStringFontAttribute"]["attributes"]["size"], 0.0);
    let [_, _, _, h] = frame(n);
    let said = runs.iter().map(|r| r.0.matches('\n').count()).sum::<usize>() + 1;
    if size <= 0.0 || num(&n["textBehaviour"], 0.0) == 2.0 || on(n, "automaticallyDrawOnUnderlyingPath", false) {
        return String::new();
    }
    let lines = if is_free(n) { said as f64 } else { (h / (size * 1.2)).round().max(1.0) };
    let line = h / lines;
    if (0.9..1.8).contains(&(line / size)) { px(line) } else { String::new() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_font_name_is_read_back_into_words() {
        for (name, is) in [("OpenSans", "Open Sans"), ("IBMPlexSans", "IBM Plex Sans"), ("SFProText", "SF Pro Text"), ("Inter", "Inter"), ("JetBrainsMono", "JetBrains Mono"), ("SourceSans3", "Source Sans 3")] {
            assert_eq!(apart(name), is)
        }
        assert_eq!(["ExtraBoldItalic", "Semibold", "Bold", "UltraLight", "", "Italic"].map(weight_of), [800, 600, 700, 200, 400, 400])
    }
}
