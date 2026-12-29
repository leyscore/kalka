// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Texts: their letters, the runs of them written apart, and where their box is. The file says where the
//! lines stand; how high a line is in CSS tells the rest.
use crate::Xd;
use crate::css::{Long, stroke};
use kalka_doc::escape_text;
use kalka_foreign::{Css, cut, differs, family_css, items, n4, num, on, px, put, weight_of, word};
use serde_json::Value;

/// The height of a line of one that has none said, in parts of the size of its letters.
pub const USUAL: f64 = 1.2;

/// How far under the middle of its line a font stands, in parts of its size: half of what it has over
/// the line less half of what it has under. Most fonts are near one another.
fn sinks(family: &str) -> f64 {
    match family {
        "Segoe UI" => 0.414,
        "Open Sans" | "Noto Sans" | "Lato" => 0.388,
        "Helvetica Neue" | "Helvetica" => 0.37,
        "Arial" => 0.347,
        _ => 0.355,
    }
}

fn say(n: &Value) -> &str {
    word(&n["text"], "rawText")
}
/// Runs of a text: what it says there, and how. Null for one written as the text is.
fn runs(n: &Value) -> Vec<(String, &Value)> {
    // Counted as UTF-16 does.
    let all: Vec<u16> = say(n).encode_utf16().collect();
    let mut out: Vec<(String, &Value)> = vec![];
    let mut at = 0;
    for r in items(&n["meta"]["ux"]["rangedStyles"]) {
        let to = at + (num(&r["length"], 0.0).max(0.0) as usize).min(all.len() - at);
        if to > at || all.is_empty() && out.is_empty() {
            out.push((String::from_utf16_lossy(&all[at..to]), r));
            at = to
        }
    }
    if at < all.len() || out.is_empty() {
        let rest = String::from_utf16_lossy(&all[at..]);
        match out.last_mut() {
            Some(l) => l.0.push_str(&rest),
            None => out.push((rest, items(&n["meta"]["ux"]["rangedStyles"]).first().unwrap_or(&Value::Null))),
        }
    }
    for r in &mut out {
        r.0 = r.0.replace("\r\n", "\n").replace(['\r', '\u{2028}', '\u{2029}'], "\n")
    }
    out
}
/// How most of a text is written.
fn main(n: &Value) -> &Value {
    // The first of those as long.
    runs(n).iter().rev().max_by_key(|r| r.0.len()).map_or(&Value::Null, |r| r.1)
}

struct Font<'v> {
    family: &'v str,
    face: &'v str,
    size: f64,
}
fn font<'v>(n: &'v Value, run: &'v Value) -> Font<'v> {
    let own = &n["style"]["font"];
    let or = |a: &'v str, b: &'v str| if a.is_empty() { b } else { a };
    Font { family: or(word(run, "fontFamily"), word(own, "family")), face: or(word(run, "fontStyle"), word(own, "style")), size: num(&run["fontSize"], num(&own["size"], 16.0)).max(0.0) }
}
fn align(n: &Value) -> &'static str {
    match word(&n["style"]["textAttributes"], "paragraphAlign") {
        "center" => "center",
        "right" => "right",
        "justify" => "justify",
        _ => "",
    }
}
fn line_height(n: &Value, size: f64) -> f64 {
    let said = num(&n["style"]["textAttributes"]["lineHeight"], 0.0);
    if said > 0.0 { said } else { size * USUAL }
}

/// The lines as Adobe XD broke them: where the first piece of each starts, and how far down it stands.
fn lines(n: &Value) -> Vec<[f64; 2]> {
    items(&n["text"]["paragraphs"]).iter().flat_map(|p| items(&p["lines"])).filter_map(|l| l.get(0)).map(|piece| [num(&piece["x"], 0.0), num(&piece["y"], 0.0)]).collect()
}
/// Its width comes from its words alone.
fn is_free(n: &Value) -> bool {
    !matches!(word(&n["text"]["frame"], "type"), "area" | "autoHeight")
}
/// The sides that are as long as the words need.
pub fn hugs(n: &Value) -> [Long; 2] {
    // Words set in the middle or at the end of a point would grow the wrong way.
    let wide = is_free(n) && align(n).is_empty();
    let high = word(&n["text"]["frame"], "type") != "area";
    [wide, high].map(|h| if h { Long::Hug } else { Long::Said })
}

pub fn area(n: &Value) -> [f64; 4] {
    let f = font(n, main(n));
    let (line, lines) = (line_height(n, f.size), lines(n));
    // The file counts from the line the letters stand on, CSS from the top of the line around them.
    let top = lines.first().map_or(0.0, |l| l[1]) - line / 2.0 - sinks(f.family) * f.size;
    let frame = &n["text"]["frame"];
    let count = lines.len().max(1) as f64;
    if !is_free(n) {
        return [0.0, top, num(&frame["width"], 0.0).max(0.0), if frame["height"].is_number() { num(&frame["height"], 0.0).max(0.0) } else { line * count }];
    }
    // No font is asked how wide its letters are. Lines not at the left say it themselves.
    let longest = say(n).split(['\n', '\r']).map(|l| l.chars().count()).max().unwrap_or(0) as f64;
    let guess = longest * f.size * 0.5;
    let far = lines.iter().map(|l| -l[0]).fold(0.0, f64::max);
    let (from, wide) = match align(n) {
        "center" => {
            let half = if far > 0.0 { far } else { guess / 2.0 };
            (-half, half * 2.0)
        }
        "right" => {
            let wide = if far > 0.0 { far } else { guess };
            (-wide, wide)
        }
        _ => (0.0, guess),
    };
    [from, top, wide, line * count]
}

impl<'f> Xd<'f> {
    /// What a run says of its letters. The styles of a library say it in the same words.
    pub fn letters(&self, f: (&str, &str, f64), a: &Value, spacing: f64, css: &mut Css) {
        let (family, face, size) = f;
        css.put("font-family", if family.is_empty() { String::new() } else { family_css(family) });
        css.put("font-size", px(size));
        css.put("font-weight", weight_of(face).to_string());
        let low = face.to_ascii_lowercase();
        css.put("font-style", if low.contains("italic") || low.contains("oblique") { "italic" } else { "" });
        // It counts in thousandths of the size.
        let apart = cut(spacing * size / 1000.0, 3);
        css.put("letter-spacing", if apart == "0" { String::new() } else { apart + "px" });
        let lined: Vec<&str> = [("underline", "underline"), ("strikethrough", "line-through")].iter().filter(|l| on(a, l.0, false)).map(|l| l.1).collect();
        css.put("text-decoration-line", lined.join(" "));
        css.put("text-transform", match word(a, "textTransform") { "uppercase" => "uppercase", "lowercase" => "lowercase", "titlecase" => "capitalize", _ => "" });
        css.put("vertical-align", match word(a, "textScript") { "superscript" => "super", "subscript" => "sub", _ => "" })
    }
    fn run(&self, n: &'f Value, a: &Value, css: &mut Css) {
        let f = font(n, a);
        let own = &n["style"]["fill"];
        css.put("color", if word(own, "type") == "none" { "transparent".into() } else if a["fill"]["value"].is_number() { self.color(&a["fill"], 1.0) } else { self.flat(own) });
        self.letters((f.family, f.face, f.size), a, num(&a["charSpacing"], num(&n["style"]["textAttributes"]["letterSpacing"], 0.0)), css)
    }

    pub fn text_css(&self, n: &'f Value, css: &mut Css) {
        let a = main(n);
        self.run(n, a, css);
        let said = num(&n["style"]["textAttributes"]["lineHeight"], 0.0);
        css.put("line-height", if said > 0.0 { px(said) } else { n4(USUAL) });
        if let Some(s) = stroke(n) {
            css.put("-webkit-text-stroke", format!("{} {}", px(num(&s["width"], 1.0)), self.flat(s)))
        }
        css.put("text-align", align(n));
        css.put("white-space", if is_free(n) { "pre" } else { "pre-wrap" })
    }
    pub fn write_text(&self, n: &'f Value, out: &mut String) {
        let runs = runs(n);
        let mut base = Css::default();
        self.run(n, main(n), &mut base);
        for (words, a) in runs.iter().filter(|r| !r.0.is_empty()) {
            let mut css = Css::default();
            self.run(n, a, &mut css);
            let css = differs(&base.0, &css.0);
            if css.is_empty() {
                escape_text(out, words);
                continue;
            }
            out.push_str("<span");
            put(out, "style", &css);
            out.push('>');
            escape_text(out, words);
            out.push_str("</span>")
        }
    }
}
