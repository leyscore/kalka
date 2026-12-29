// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A text layer: its font, its paragraphs, and the runs styled apart.
use crate::boxes::Layer;
use crate::css::*;
use crate::html::Html;
use crate::kiwi::key;
use crate::paint::{is_gradient, paints};
use crate::record::{Fields, Fig, Slot};
use std::collections::HashMap;

/// The weight a font style's name says: `Semi Bold Italic` is 600.
fn weight_of(style: &str) -> u32 {
    let s: String = style.to_ascii_lowercase().replace("italic", "").replace("oblique", "").chars().filter(char::is_ascii_alphanumeric).collect();
    let digits: String = s.chars().skip_while(|c| !c.is_ascii_digit()).take_while(char::is_ascii_digit).collect();
    if let Ok(w @ 1..=1000) = digits.parse() {
        return w;
    }
    match &*s {
        "thin" | "hairline" | "extrathin" | "ultrathin" => 100,
        "extralight" | "ultralight" => 200,
        "light" => 300,
        "medium" => 500,
        "semibold" | "demibold" => 600,
        "bold" => 700,
        "extrabold" | "ultrabold" => 800,
        "black" | "heavy" => 900,
        _ => 400,
    }
}

/// A font's name as CSS takes it: quoted unless it is made of plain words.
fn family_css(name: &str) -> String {
    if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphabetic() || c == ' ' || c == '-') {
        return name.into();
    }
    format!("'{}'", name.replace(['\'', '\\', '\n'], ""))
}

/// An address a link of the document may have: nothing that runs or reads this computer.
fn is_address(s: &str) -> bool {
    let s = s.to_ascii_lowercase();
    ["http://", "https://", "mailto:", "tel:", "#"].iter().any(|p| s.starts_with(p))
}

/// The kind of list a paragraph is in.
#[derive(Clone, Copy, PartialEq)]
enum List {
    None,
    Dots,
    Numbers,
}

/// A text's characters with the style each has, 0 for the layer's own.
struct Letters {
    chars: Vec<(char, u32)>,
    styles: HashMap<u32, Vec<Slot>>,
}

impl Fields<'_> {
    /// The font of a text or of a run, only what is set.
    fn font(self, css: &mut Style) {
        let name = self.get(key::fontName);
        if name.is() {
            let style = name.get(key::style).text();
            css.put("font-family", or(self.bound("FONT_FAMILY"), || family_css(&name.get(key::family).text())));
            css.put("font-weight", weight_of(&style).to_string());
            if style.to_ascii_lowercase().contains("italic") {
                css.put("font-style", "italic")
            }
        }
        if self.get(key::fontSize).is() {
            css.put("font-size", or(self.bound("FONT_SIZE"), || px(self.num(key::fontSize, 14.0))))
        }
        let line = self.line_height();
        if !line.is_empty() {
            css.put("line-height", or(self.bound("LINE_HEIGHT"), || line))
        }
        let gap = self.get(key::letterSpacing);
        let v = gap.get(key::value).num(0.0);
        if v != 0.0 {
            css.put("letter-spacing", or(self.bound("LETTER_SPACING"), || if gap.get(key::units).word() == "PERCENT" { format!("{}em", n(v / 100.0)) } else { px(v) }))
        }
        css.put("text-decoration-line", match self.word(key::textDecoration) { "UNDERLINE" => "underline", "STRIKETHROUGH" => "line-through", _ => "" });
        css.put("text-transform", match self.word(key::textCase) { "UPPER" => "uppercase", "LOWER" => "lowercase", "TITLE" => "capitalize", _ => "" })
    }

    /// A line height as set; Figma's automatic one is what it measured, when the file says it.
    fn line_height(self) -> String {
        let h = self.get(key::lineHeight);
        let v = h.get(key::value).num(0.0);
        match h.get(key::units).word() {
            "PIXELS" => return px(v),
            "RAW" => return n(v),
            _ => {}
        }
        let measured = self.get(key::derivedTextData).get(key::baselines).items().next().map_or(0.0, |l| l.get(key::lineHeight).num(0.0).round());
        if measured > 0.0 {
            px(measured)
        } else if v > 0.0 && v != 100.0 {
            // A share of the automatic one, which is about 1.2.
            n(v * 0.012)
        } else {
            String::new()
        }
    }

    pub fn text_css(self, me: &Layer, css: &mut Style) {
        let paints = paints(self.get(key::fillPaints));
        if paints.iter().any(|p| is_gradient(*p)) {
            self.f.fills(&paints, me.w, me.h, css);
            css.put("-webkit-background-clip", "text");
            css.put("background-clip", "text");
            css.put("color", "transparent")
        } else {
            // What has no paint at all is there and does not show.
            css.put("color", paints.last().map_or("transparent".into(), |p| self.f.flat(*p)))
        }
        if !self.get(key::fontSize).is() {
            css.put("font-size", "14px")
        }
        self.font(css);
        css.put("text-align", match self.word(key::textAlignHorizontal) { "CENTER" => "center", "RIGHT" => "right", "JUSTIFIED" => "justify", _ => "" });
        css.put("align-content", match self.word(key::textAlignVertical) { "CENTER" => "center", "BOTTOM" => "end", _ => "" })
    }

    /// How a text wraps and where it is cut.
    pub fn wrap_css(self, me: &Layer, css: &mut Style) {
        let mut most = self.num(key::maxLines, 0.0);
        let cut = self.word(key::textTruncation) == "ENDING";
        if cut && most == 0.0 && !me.hug_h {
            let h = self.get(key::lineHeight);
            let (v, size) = (h.get(key::value).num(0.0), self.num(key::fontSize, 14.0));
            let line = match h.get(key::units).word() {
                "PIXELS" => v,
                "RAW" => v * size,
                _ => 1.2 * size,
            };
            if line > 0.0 {
                most = (me.h / line).floor().max(1.0)
            }
        }
        if cut && most > 1.0 {
            for (name, value) in [("white-space", "pre-wrap"), ("overflow", "hidden"), ("display", "-webkit-box"), ("-webkit-box-orient", "vertical"), ("-webkit-line-clamp", &n(most))] {
                css.put(name, value)
            }
            return;
        }
        css.put("white-space", if most == 1.0 { "nowrap" } else if me.hug_w { "pre" } else { "pre-wrap" });
        if cut && most == 1.0 {
            css.put("overflow", "hidden");
            css.put("text-overflow", "ellipsis")
        }
    }

    fn letters(self) -> Letters {
        let data = self.get(key::textData);
        let styles: HashMap<u32, Vec<Slot>> = data.get(key::styleOverrideTable).items().map(|x| (x.get(key::styleID).num(0.0) as u32, self.f.slots_of(x))).collect();
        let mut ids = data.get(key::characterStyleIDs).items().map(|x| x.num(0.0) as u32);
        let mut chars = vec![];
        for c in data.get(key::characters).text().chars() {
            // One for each character, also for those that UTF-16 has in two parts.
            let id = ids.next().unwrap_or(0);
            // Figma breaks a line inside a paragraph with U+2028.
            chars.push((if c == '\u{2028}' { '\n' } else { c }, if styles.contains_key(&id) { id } else { 0 }))
        }
        Letters { chars, styles }
    }

    /// The list each paragraph is in, and how deep, from 1.
    fn list_lines(self) -> impl Iterator<Item = (List, usize)> {
        self.get(key::textData).get(key::lines).items().map(|l| {
            let kind = match l.get(key::lineType).word() {
                "ORDERED_LIST" => List::Numbers,
                "UNORDERED_LIST" => List::Dots,
                _ => List::None,
            };
            (kind, l.get(key::indentationLevel).num(1.0).clamp(1.0, 20.0) as usize)
        })
    }
    /// Paragraphs are blocks of their own: lists, or paragraphs set apart.
    pub fn has_blocks(self) -> bool {
        self.num(key::paragraphSpacing, 0.0) != 0.0 || self.num(key::paragraphIndent, 0.0) != 0.0 || self.list_lines().any(|l| l.0 != List::None)
    }

    /// The content of a text layer. `links`: HTML has no link inside another, nor in a button.
    pub fn write_text(self, links: bool, out: &mut Html) {
        let x = self.letters();
        if !self.has_blocks() {
            return self.f.runs(&x, &x.chars, links, out);
        }
        let mut lines = self.list_lines();
        let [apart, item_apart, indent] = [key::paragraphSpacing, key::listSpacing, key::paragraphIndent].map(|k| self.num(k, 0.0));
        // The lists open around the paragraph, each with an item still open.
        let mut open: Vec<List> = vec![];
        fn close(open: &mut Vec<List>, to: usize, out: &mut Html) {
            while open.len() > to {
                out.close("li");
                out.close(if open.pop() == Some(List::Numbers) { "ol" } else { "ul" })
            }
        }
        let mut all = x.chars.split(|c| c.0 == '\n').peekable();
        while let Some(words) = all.next() {
            let last = all.peek().is_none();
            let (kind, deep) = lines.next().unwrap_or((List::None, 1));
            if kind == List::None {
                close(&mut open, 0, out);
                let mut css = Style::default();
                css.put("margin", if last || apart == 0.0 { "0".into() } else { format!("0 0 {}", px(apart)) });
                if indent != 0.0 {
                    css.put("text-indent", px(indent))
                }
                out.open("p");
                out.attr("style", &css.0)
            } else {
                let keep = if open.get(deep - 1).is_some_and(|k| *k != kind) { deep - 1 } else { deep };
                close(&mut open, keep, out);
                if open.len() == deep {
                    out.close("li")
                }
                while open.len() < deep {
                    let marks = if kind == List::Numbers { ["decimal", "lower-alpha", "lower-roman"] } else { ["disc", "circle", "square"] };
                    out.open(if kind == List::Numbers { "ol" } else { "ul" });
                    out.attr("style", &format!("margin: 0; padding-inline-start: 1.5em; list-style-type: {}", marks[open.len() % 3]));
                    open.push(kind);
                    // A deeper list sits in an item of the one around.
                    if open.len() < deep {
                        out.open("li")
                    }
                }
                out.open("li");
                if item_apart != 0.0 && !last {
                    out.attr("style", &format!("margin-bottom: {}", px(item_apart)))
                }
            }
            if words.is_empty() {
                out.open("br");
                out.close_void()
            } else {
                self.f.runs(&x, words, links, out)
            }
            if kind == List::None {
                out.close("p")
            }
        }
        close(&mut open, 0, out)
    }
}

impl Fig {
    /// Writes characters, a run styled apart in a `<span>` or a link of its own.
    fn runs(&self, x: &Letters, chars: &[(char, u32)], links: bool, out: &mut Html) {
        for run in chars.chunk_by(|a, b| a.1 == b.1) {
            let text: String = run.iter().map(|c| c.0).collect();
            let mut tag = "";
            if let Some(slots) = x.styles.get(&run[0].1).filter(|_| run[0].1 != 0) {
                let s = Fields { f: self, slots };
                let mut css = Style::default();
                if let Some(p) = paints(s.get(key::fillPaints)).last() {
                    css.put("color", self.flat(*p))
                }
                s.font(&mut css);
                let link = s.get(key::hyperlink).get(key::url).text();
                if links && is_address(&link) {
                    if !css.has("color") {
                        css.put("color", "inherit")
                    }
                    tag = "a"
                } else if !css.0.is_empty() {
                    tag = "span"
                }
                if !tag.is_empty() {
                    out.open(tag);
                    if tag == "a" {
                        out.attr("href", &link)
                    }
                    out.attr("style", &css.0)
                }
            }
            out.text(&text);
            if !tag.is_empty() {
                out.close(tag)
            }
        }
    }
}
