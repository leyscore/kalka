// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Texts: their letters, and the runs of them written apart.
use crate::css::{Css, color, cut, n4, paints, px, rgba, strokes, widths};
use crate::geometry::{Kind, Stand, Up};
use crate::{Penpot, num};
use kalka_foreign::{items, put, word};
use kalka_doc::{decls, escape_text};
use serde_json::Value;

fn family_css(name: &str) -> String {
    // The one font Penpot names in its own way.
    let name = if name == "sourcesanspro" { "Source Sans Pro" } else { name };
    if name.is_empty() || name.chars().all(|c| c.is_ascii_alphabetic() || c == ' ') {
        return name.into();
    }
    format!("'{}'", name.replace(['\'', '\\', '\n'], ""))
}

/// The paragraphs of a text, each with its runs. An empty one that has no size of its own takes no room.
fn paragraphs(n: &Value) -> Vec<&Value> {
    let bare = |p: &Value| p["fontSize"].is_null() && items(&p["children"]).iter().all(|r| word(r, "text").is_empty() && r["fontSize"].is_null());
    items(&n["content"]["children"]).iter().flat_map(|set| items(&set["children"])).filter(|p| !bare(p)).collect()
}
/// The run most of a text is written as.
pub fn main(n: &Value) -> &Value {
    let runs = paragraphs(n).into_iter().flat_map(|p| items(&p["children"]));
    // The first of those as long.
    runs.rev().max_by_key(|r| word(r, "text").len()).unwrap_or(&Value::Null)
}
fn align(p: &Value) -> &'static str {
    match word(p, "textAlign") {
        "center" => "center",
        "right" | "end" => "right",
        "justify" => "justify",
        _ => "",
    }
}

/// The sides that are as long as the words need.
pub fn hugs(n: &Value, up: Up) -> [bool; 2] {
    let laid = !matches!(up.holds(n), Kind::Free);
    // Words set in the middle or at the end of a place given by hand would grow the wrong way.
    let left = paragraphs(n).iter().all(|p| align(p).is_empty());
    match word(n, "growType") {
        "auto-width" => [laid || left, true],
        "auto-height" => [false, true],
        _ => [false; 2],
    }
}

impl Penpot<'_> {
    /// What a run says of its letters. `n`: the text it is in, which the tokens are on.
    pub fn letters(&self, n: &Value, a: &Value, css: &mut Css) {
        if let Some(p) = paints(a).first() {
            css.put("color", self.flat(n, p, "fill"))
        }
        css.put("font-family", self.token(n, "fontFamily", &family_css(word(a, "fontFamily"))));
        let said = |k: &str| num(&a[k], f64::NAN);
        if said("fontSize") > 0.0 {
            css.put("font-size", self.token(n, "fontSize", &px(said("fontSize"))))
        }
        if said("fontWeight") > 0.0 {
            css.put("font-weight", self.token(n, "fontWeight", &n4(said("fontWeight").clamp(1.0, 1000.0))))
        }
        css.put("font-style", if word(a, "fontStyle") == "italic" { "italic" } else { "" });
        if said("lineHeight") > 0.0 {
            css.put("line-height", self.token(n, "lineHeight", &n4(said("lineHeight"))))
        }
        if said("letterSpacing").abs() > 0.0 {
            css.put("letter-spacing", self.token(n, "letterSpacing", &(cut(said("letterSpacing"), 3) + "px")))
        }
        css.put("text-decoration-line", match word(a, "textDecoration") { "underline" => "underline", "line-through" => "line-through", _ => "" });
        css.put("text-transform", match word(a, "textTransform") { "uppercase" => "uppercase", "lowercase" => "lowercase", "capitalize" => "capitalize", _ => "" })
    }

    pub fn text_css(&self, n: &Value, css: &mut Css) {
        let a = main(n);
        self.letters(n, a, css);
        let fills = paints(a);
        match &fills[..] {
            [] => css.put("color", if a["fills"].is_array() { "transparent" } else { "#000000" }),
            [one] if one["fillColorGradient"].is_null() && one["fillImage"].is_null() => {}
            [one, ..] => {
                // Drawn in place of the colour of the letters.
                let ground = if one["fillImage"].is_null() { self.gradient(one, Stand::of(n).size) } else { self.picture(word(&one["fillImage"], "id")).map_or(String::new(), |f| format!("url(\"../{f}\")")) };
                if !ground.is_empty() {
                    css.put("background-image", ground);
                    css.put("-webkit-background-clip", "text");
                    css.put("background-clip", "text");
                    css.put("color", "transparent")
                }
            }
        }
        if let Some(s) = strokes(n).first() {
            css.put("-webkit-text-stroke", format!("{} {}", px(widths(s)[0]), color(rgba(&s["strokeColor"], &s["strokeOpacity"]))))
        }
        css.put("text-align", paragraphs(n).first().map_or("", |p| align(p)));
        css.put("align-content", match word(&n["content"], "verticalAlign") { "center" => "center", "bottom" => "end", _ => "" });
        css.put("white-space", if word(n, "growType") == "auto-width" { "pre" } else { "pre-wrap" })
    }

    pub fn write_text(&self, n: &Value, out: &mut String) {
        let mut base = Css::default();
        self.letters(n, main(n), &mut base);
        let all = paragraphs(n);
        // Paragraphs that do not go to the same side are blocks of their own.
        let apart = all.iter().any(|p| align(p) != all.first().map_or("", |f| align(f)));
        for (i, p) in all.iter().enumerate() {
            let runs = items(&p["children"]);
            if apart {
                out.push_str("<p");
                let side = align(p);
                put(out, "style", &format!("margin: 0; text-align: {}", if side.is_empty() { "left" } else { side }));
                out.push('>');
                if runs.iter().all(|r| word(r, "text").is_empty()) {
                    out.push_str("<br>")
                }
            } else if i > 0 {
                out.push('\n')
            }
            for r in runs.iter().filter(|r| !word(r, "text").is_empty()) {
                let words = word(r, "text").replace("\r\n", "\n").replace(['\r', '\u{2028}', '\u{2029}'], "\n");
                let mut css = Css::default();
                self.letters(n, r, &mut css);
                let css = differs(&base.0, &css.0);
                if css.is_empty() {
                    escape_text(out, &words);
                    continue;
                }
                out.push_str("<span");
                put(out, "style", &css);
                out.push('>');
                escape_text(out, &words);
                out.push_str("</span>")
            }
            if apart {
                out.push_str("</p>")
            }
        }
    }
}

/// The declarations of `to` that `from` does not make, and a way back for those `to` leaves out.
fn differs(from: &str, to: &str) -> String {
    let mut css = Css::default();
    for (k, v) in decls(to) {
        if decls(from).all(|d| d != (k, v)) {
            css.put(k, v)
        }
    }
    for (k, _) in decls(from) {
        if decls(to).all(|d| d.0 != k) {
            css.put(k, match k {
                "color" | "font-family" | "font-size" => "",
                "text-transform" | "text-decoration-line" => "none",
                _ => "normal",
            })
        }
    }
    css.0
}
