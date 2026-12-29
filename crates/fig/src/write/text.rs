// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Texts: their letters, the runs styled apart, their paragraphs and lists.
use super::Writer;
use super::paint::{matrix, solid, vector};
use super::rec::{Rec, V, rec};
use super::seen::*;
use kalka_doc::{Doc, Id, Kind, Name, name};
use kalka_export::ground;
use kalka_style::value::{list, number};
use kalka_style::{Rgba, Sizing, flow};
use kalka_vector::Matrix;
use std::collections::HashMap;

/// Whether an element is one text: words, or the paragraphs and lists a text of several is made of.
pub fn is_words(d: &Doc, id: Id) -> bool {
    d.is_text_layer(id)
        || d.attr(id, name::KALKA_TYPE) == "text"
            && d.layers(id).next().is_some()
            && d.walk(id).skip(1).all(|k| {
                let tag = d.node(k).tag();
                d.node(k).kind() != Kind::Element || is_block(tag) || matches!(tag, "br" | "a" | "abbr" | "b" | "cite" | "code" | "em" | "i" | "kbd" | "mark" | "q" | "s" | "small" | "span" | "strong" | "sub" | "sup" | "time" | "u")
            })
}
fn is_block(tag: &str) -> bool {
    matches!(tag, "p" | "ul" | "ol" | "li")
}

pub fn font_style(weight: f64, italic: bool) -> String {
    let i = ((weight / 100.0).round() as usize).clamp(1, 9) - 1;
    let name = ["Thin", "Extra Light", "Light", "Regular", "Medium", "Semi Bold", "Bold", "Extra Bold", "Black"][i];
    match (name, italic) {
        ("Regular", true) => "Italic".into(),
        (n, true) => format!("{n} Italic"),
        (n, false) => n.into(),
    }
}

/// What a text is made of, on its way into a record.
#[derive(Default)]
struct Letters {
    text: String,
    /// The style of each character, 0 for the text's own.
    styles: Vec<f64>,
    table: Vec<Rec>,
    known: HashMap<Id, u32>,
    /// Of each paragraph: what kind of list it is in, and how deep.
    lines: Vec<(&'static str, usize)>,
    blocks: bool,
}
impl Letters {
    fn push(&mut self, c: char, style: u32) {
        self.text.push(c);
        self.styles.push(f64::from(style))
    }
    fn pop(&mut self) {
        self.text.pop();
        self.styles.pop();
    }
    fn trim_end(&mut self) {
        while self.text.ends_with(' ') {
            self.pop()
        }
    }
}

impl Writer<'_> {
    /// The font and the letters of an element.
    fn font(&self, id: Id, v: &Values, used: &str) -> Rec {
        let generic = |f: &str| matches!(f, "" | "serif" | "sans-serif" | "monospace" | "cursive" | "fantasy" | "inherit" | "-apple-system" | "BlinkMacSystemFont") || f.starts_with("ui-") || f.starts_with("system-ui");
        let asked = list(v.get(FAMILY)).map(kalka_style::letters::unquoted).next().unwrap_or_default();
        let family = if !generic(&asked) { asked } else if used.is_empty() { kalka_style::letters::DEFAULT_FAMILY.into() } else { used.to_string() };
        let size = v.px(SIZE);
        let italic = v.get(STYLE).starts_with("italic") || v.get(STYLE).starts_with("oblique");
        // The unit people wrote, when it comes to the same.
        let share = |name: &str, px: f64| {
            let said = self.said.inherited(id, name);
            let (n, unit) = number(&said)?;
            let n = f64::from(n) * if unit == "%" { 0.01 } else { 1.0 };
            (matches!(unit, "" | "em" | "%") && (n * size - px).abs() < 0.02).then_some(n)
        };
        let line = v.px(LINE_HEIGHT);
        let line = if line <= 0.0 {
            rec! { "value": 100.0, "units": "PERCENT" }
        } else if let Some(n) = share("line-height", line) {
            rec! { "value": n, "units": "RAW" }
        } else {
            rec! { "value": line, "units": "PIXELS" }
        };
        let gap = v.px(SPACING);
        let gap = match share("letter-spacing", gap) {
            Some(n) if gap != 0.0 => rec! { "value": n * 100.0, "units": "PERCENT" },
            _ => rec! { "value": gap, "units": "PIXELS" },
        };
        rec! {
            "fontName": rec! { "family": family, "style": font_style(kalka_style::value::number(v.get(WEIGHT)).map_or(400.0, |n| n.0.into()), italic), "postscript": "" },
            "fontSize": size,
            "lineHeight": line,
            "letterSpacing": gap,
            "textCase": match v.get(CASE) { "uppercase" => "UPPER", "lowercase" => "LOWER", "capitalize" => "TITLE", _ => "ORIGINAL" },
        }
    }
    /// A line under the letters, or through them.
    fn line(v: &Values) -> Option<&'static str> {
        let d = v.get(DECORATION);
        if d.contains("underline") { Some("UNDERLINE") } else { d.contains("line-through").then_some("STRIKETHROUGH") }
    }
    fn ink(&self, id: Id, v: &Values) -> Rec {
        let mut p = solid(ground::color(v.get(COLOR)).unwrap_or(Rgba::BLACK));
        // Of the nearest that says a colour.
        let from = self.d.up(id).find(|i| !matches!(self.said.raw(*i, "color"), "" | "inherit" | "currentcolor"));
        self.tie(&mut p, "colorVar", from.and_then(|i| self.said.follows(i, "color")));
        p
    }

    /// A part styled apart: what differs from the text around, by its number.
    fn part(&self, b: &Board, whole: Id, id: Id, base: &Rec, out: &mut Letters) -> u32 {
        if id == whole {
            return 0;
        }
        if let Some(n) = out.known.get(&id) {
            return *n;
        }
        let mut now = b.seen.get(&id).map_or_else(Rec::default, |s| {
            let mut r = self.font(id, &s.css, "");
            r.put("fillPaints", vec![self.ink(id, &s.css)]);
            r
        });
        let up = || self.d.up(id).take_while(|i| *i != whole);
        if let Some(l) = up().find_map(|i| Self::line(&b.seen.get(&i)?.css)) {
            now.put("textDecoration", l)
        }
        now.0.retain(|(k, v)| base.get(k).is_none_or(|b| !b.is_like(v)));
        let link = up().find(|i| self.d.node(*i).tag() == "a").map(|i| self.d.attr(i, Name::of("href")));
        if let Some(to) = link.filter(|l| !l.is_empty()) {
            now.put("hyperlink", rec! { "url": to })
        }
        let n = if now.0.is_empty() {
            0
        } else {
            let same = |t: &Rec| t.0.len() == now.0.len() + 1 && now.0.iter().all(|(k, v)| t.get(k) == Some(v));
            match out.table.iter().position(same) {
                Some(i) => i as u32 + 1,
                None => {
                    let n = out.table.len() as u32 + 1;
                    now.put("styleID", f64::from(n));
                    out.table.push(now);
                    n
                }
            }
        };
        out.known.insert(id, n);
        n
    }

    fn letters(&self, b: &Board, whole: Id, at: Id, base: &Rec, deep: usize, out: &mut Letters) {
        let d = self.d;
        let kept = b.seen.get(&at).or_else(|| b.seen.get(&whole)).map_or("", |s| s.css.get(SPACE));
        for c in d.children(at) {
            let n = d.node(c);
            match n.kind() {
                Kind::Text => {
                    let style = self.part(b, whole, at, base, out);
                    for ch in n.text().chars() {
                        let blank = matches!(ch, ' ' | '\n' | '\t' | '\r');
                        match ch {
                            '\r' => {}
                            _ if !blank || kept.starts_with("pre") && kept != "pre-line" || kept == "break-spaces" => out.push(if ch == '\n' && out.blocks { '\u{2028}' } else { ch }, style),
                            '\n' if kept == "pre-line" => {
                                out.trim_end();
                                out.push('\n', style)
                            }
                            _ if out.text.is_empty() || out.text.ends_with([' ', '\n', '\u{2028}']) => {}
                            _ => out.push(' ', style),
                        }
                    }
                }
                Kind::Element if n.tag_name() == name::BR => {
                    if !kept.starts_with("pre") {
                        out.trim_end()
                    }
                    // The one that holds an empty paragraph open is no line of its own.
                    if !(is_block(d.node(at).tag()) && d.children(at).count() == 1) {
                        out.push(if out.blocks { '\u{2028}' } else { '\n' }, 0)
                    }
                }
                Kind::Element if matches!(n.tag(), "p" | "li") => {
                    if !out.lines.is_empty() {
                        out.trim_end();
                        out.push('\n', 0)
                    }
                    out.lines.push(match (n.tag(), d.node(at).tag()) {
                        ("p", _) => ("PLAIN", 0),
                        (_, "ol") => ("ORDERED_LIST", deep.max(1)),
                        _ => ("UNORDERED_LIST", deep.max(1)),
                    });
                    self.letters(b, whole, c, base, deep, out)
                }
                Kind::Element if is_block(n.tag()) => self.letters(b, whole, c, base, deep + 1, out),
                Kind::Element => self.letters(b, whole, c, base, deep, out),
                _ => {}
            }
        }
    }

    /// The fields of a text layer, but for its place and its size.
    fn text(&mut self, b: &Board, id: Id, s: &Seen) -> Rec {
        let used = b.said.get(&id).map_or("", |w| w.family.as_str());
        let mut r = self.font(id, &s.css, used);
        let clipped = s.css.get(CLIP) == "text";
        let fills = if clipped || kalka_style::props::member(self.d, id, "fills").is_some() { self.grounds(b, id, s) } else { vec![self.ink(id, &s.css)] };
        r.put("fillPaints", fills);
        if let Some(l) = Self::line(&s.css) {
            r.put("textDecoration", l)
        }
        let mut x = Letters { blocks: !self.d.is_text_layer(id), ..Letters::default() };
        self.letters(b, id, id, &r, 0, &mut x);
        if !s.css.get(SPACE).starts_with("pre") {
            x.trim_end()
        }
        // A break at the very end shows no line.
        if x.text.ends_with('\n') && !x.blocks {
            x.pop()
        }
        let mut data = rec! { "characters": std::mem::take(&mut x.text) };
        if !x.table.is_empty() {
            data.put("characterStyleIDs", V::List(x.styles.iter().map(|n| V::Num(*n)).collect()));
            data.put("styleOverrideTable", x.table)
        }
        let first = self.d.walk(id).skip(1).filter(|k| matches!(self.d.node(*k).tag(), "p" | "li")).find_map(|k| Some((self.d.node(k).tag(), &b.seen.get(&k)?.css)));
        if x.blocks {
            let line = |l: &(&'static str, usize)| rec! { "lineType": l.0, "indentationLevel": l.1 as f64, "styleId": 0.0 };
            data.put("lines", x.lines.iter().map(line).collect::<Vec<_>>());
            match first {
                Some(("p", v)) => {
                    r.put("paragraphSpacing", v.px(MARGIN_2));
                    r.put("paragraphIndent", v.px(INDENT))
                }
                Some((_, v)) => r.put("listSpacing", v.px(MARGIN_2)),
                None => {}
            }
        } else if s.css.px(INDENT) != 0.0 {
            r.put("paragraphIndent", s.css.px(INDENT))
        }
        r.put("textData", data);
        // A row or a column gathers its words with other properties.
        let laid = s.css.get(DISPLAY).ends_with("flex") || s.css.get(DISPLAY).ends_with("grid");
        let column = s.css.get(DIRECTION).starts_with("column");
        let (across, down) = match (laid, column) {
            (true, false) => (s.css.get(JUSTIFY), s.css.get(ITEMS)),
            (true, true) => (s.css.get(ITEMS), s.css.get(JUSTIFY)),
            _ => ("", s.css.get(CONTENT)),
        };
        let across = if matches!(across, "center" | "flex-end" | "end") { across } else { s.css.get(ALIGN) };
        let rtl = s.css.get(RTL) == "rtl";
        r.put("textAlignHorizontal", match across {
            "center" | "-webkit-center" => "CENTER",
            "right" | "end" | "flex-end" if !(rtl && across == "end") => "RIGHT",
            "justify" => "JUSTIFIED",
            "start" | "" if rtl => "RIGHT",
            _ => "LEFT",
        });
        r.put("textAlignVertical", match down { "center" => "CENTER", "end" | "flex-end" => "BOTTOM", _ => "TOP" });
        let cut: f64 = s.css.get(CLAMP).parse().unwrap_or(0.0);
        let one = s.css.get(ELLIPSIS) == "ellipsis" && matches!(s.css.get(SPACE), "nowrap" | "pre");
        if cut > 0.0 || one {
            r.put("textTruncation", "ENDING");
            r.put("maxLines", cut.max(1.0))
        }
        if kalka_style::stroke::is_around_letters(self.said, id) {
            self.letter_line(id, s, &mut r)
        }
        for (name, v) in [("textUserLayoutVersion", 4.0), ("textExplicitLayoutVersion", 1.0), ("textBidiVersion", 1.0)] {
            r.put(name, v)
        }
        r.put("fontVersion", "");
        r
    }
    fn letter_line(&mut self, id: Id, s: &Seen, r: &mut Rec) {
        let kept = kalka_style::stroke::strokes(self.said, id);
        if !kept.list.is_empty() {
            let bare = Seen { node: s.node, m: s.m, at: s.at, w: s.w, h: s.h, css: Values::default(), hidden: s.hidden };
            if kalka_style::props::member(self.d, id, "strokes").is_some() {
                return self.edges(id, &bare, r);
            }
            let k = &kept.list[0];
            let mut p = solid(k.paint.ink());
            self.tie(&mut p, "colorVar", k.paint.follows.as_deref());
            r.put("strokePaints", vec![p]);
            r.put("strokeWeight", k.weight);
            r.put("strokeAlign", "CENTER")
        }
    }

    /// A text layer whose box is only its words. `at` and `size` are where they stand.
    pub fn plain_text(&mut self, b: &Board, id: Id, s: &Seen) -> Rec {
        let mut r = self.text(b, id, s);
        let mut size = [s.w, s.h];
        let mut at = s.at;
        let said = b.said.get(&id);
        let cut = r.get("textTruncation").is_some();
        // Words told not to wrap may go past their box: theirs is as wide as they are.
        let long = !cut && matches!(s.css.get(SPACE), "nowrap" | "pre") && said.is_some_and(|w| w.rect[2] > s.w + 0.5);
        if (long || s.css.get(DISPLAY) == "inline")
            && let Some(w) = said
        {
            // An inline box is as high as its letters, not as its lines.
            let [x, y, bw, bh] = w.block(s.css.px(LINE_HEIGHT));
            let to = s.m.back().unwrap_or(Matrix::SAME) * w.m;
            at = s.at * to * Matrix::moved(x, y);
            size = [bw, bh]
        }
        let breaks = self.breaks(&r);
        let wraps = said.is_some_and(|w| w.lines > breaks);
        let inline = s.css.get(DISPLAY).starts_with("inline");
        let hug = |across| inline && !matches!(&*self.said.get(id, if across { "width" } else { "height" }), v if v.ends_with("px")) || flow::sizing(self.said, id, across) == Sizing::Hug && !(across && self.is_paragraph(id, &s.css));
        r.put("textAutoResize", if long || hug(true) && !wraps && !cut { "WIDTH_AND_HEIGHT" } else if hug(false) || cut { "HEIGHT" } else { "NONE" });
        r.put("size", vector(size[0], size[1]));
        r.put("transform", matrix(at));
        r
    }
    fn breaks(&self, r: &Rec) -> usize {
        let Some(V::Of(t)) = r.get("textData") else { return 1 };
        1 + t.text("characters").chars().filter(|c| matches!(c, '\n' | '\u{2028}')).count()
    }

    /// Whether a text is more than its words: a box with a ground, a line or room of its own.
    pub fn has_box(&self, s: &Seen) -> bool {
        let v = &s.css;
        let color = ground::color(v.get(GROUND)).is_some_and(|c| c.a > 0.0);
        let image = !matches!(v.get(IMAGE), "" | "none") && v.get(CLIP) != "text";
        let shadow = !matches!(v.get(SHADOW), "" | "none");
        let line = !matches!(v.get(OUTLINE), "" | "none") && v.px(OUTLINE_WIDTH) > 0.0;
        color || image || shadow || line || v.border().iter().chain(&v.four(PADDING)).any(|w| *w > 0.0)
    }
    /// The words of a text in a box: a layer of their own in it.
    pub fn boxed_text(&mut self, b: &Board, id: Id, s: &Seen) -> Rec {
        let mut r = self.text(b, id, s);
        let (e, p) = (s.css.border(), s.css.four(PADDING));
        let room = [s.w - e[1] - e[3] - p[1] - p[3], s.h - e[0] - e[2] - p[0] - p[2]];
        let hug = flow::sizing(self.said, id, true) == Sizing::Hug && !self.is_paragraph(id, &s.css);
        let wraps = b.said.get(&id).is_some_and(|w| w.lines > self.breaks(&r));
        let mut at = Matrix::moved(e[3] + p[3], e[0] + p[0]);
        let mut size = [room[0].max(0.0), room[1].max(0.0)];
        if let Some(w) = b.said.get(&id) {
            let [x, y, bw, bh] = w.block(s.css.px(LINE_HEIGHT));
            let to = s.m.back().unwrap_or(Matrix::SAME) * w.m * Matrix::moved(x, y);
            // Across it has the room there is; down, the words are where they are.
            at.f = to.f;
            size[1] = bh;
            if hug && !wraps {
                at.e = to.e;
                size[0] = bw
            }
        }
        r.put("name", self.d.text_of(id).trim().chars().take(60).collect::<String>());
        r.put("textAutoResize", if hug && !wraps { "WIDTH_AND_HEIGHT" } else { "HEIGHT" });
        if !(hug && !wraps) {
            r.put("stackChildPrimaryGrow", 1.0)
        }
        r.put("size", vector(size[0], size[1]));
        r.put("transform", matrix(at));
        r
    }
    /// The box around the words of a text, as a row that keeps them where they are.
    pub fn text_row(&self, id: Id, s: &Seen, text: &Rec, r: &mut Rec) {
        let (e, p) = (s.css.border(), s.css.four(PADDING));
        let hug = |across| flow::sizing(self.said, id, across) == Sizing::Hug && !(across && self.is_paragraph(id, &s.css));
        let size = |yes| if yes { "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE" } else { "FIXED" };
        r.put("stackMode", "HORIZONTAL");
        r.put("stackPrimarySizing", size(hug(true)));
        r.put("stackCounterSizing", size(hug(false)));
        for (name, v) in [("stackVerticalPadding", p[0]), ("stackPaddingRight", p[1]), ("stackPaddingBottom", p[2]), ("stackHorizontalPadding", p[3])] {
            if v > 0.0 {
                r.put(name, v)
            }
        }
        // Where the words are says how they are gathered, whatever the property.
        let (V::Of(at), V::Of(long)) = (text.get("transform").cloned().unwrap_or(V::Num(0.0)), text.get("size").cloned().unwrap_or(V::Num(0.0))) else { return };
        let n = |r: &Rec, k: &str| if let Some(V::Num(n)) = r.get(k) { *n } else { 0.0 };
        let free = s.h - e[0] - e[2] - p[0] - p[2] - n(&long, "y");
        let off = n(&at, "m12") - e[0] - p[0];
        if free > 1.0 {
            r.put("stackCounterAlignItems", if off < free * 0.25 { "MIN" } else if off < free * 0.75 { "CENTER" } else { "MAX" })
        }
        r.put("stackPrimaryAlignItems", match text.text("textAlignHorizontal") { "CENTER" => "CENTER", "RIGHT" => "MAX", _ => "MIN" })
    }

    /// Words that stand beside layers, or in a field, as a text of their own.
    pub fn loose_text(&mut self, owner: Id, s: &Seen, said: &Said) -> Rec {
        let mut r = self.font(owner, &s.css, &said.family);
        r.put("fillPaints", vec![self.ink(owner, &s.css)]);
        let text = said.text.trim();
        // The words are as they show: their case is changed already.
        r.put("textCase", "ORIGINAL");
        r.put("name", text.chars().take(60).collect::<String>());
        r.put("textData", rec! { "characters": text });
        let [x, y, w, h] = said.block(s.css.px(LINE_HEIGHT));
        let to = s.m.back().unwrap_or(Matrix::SAME) * said.m * Matrix::moved(x, y);
        r.put("textAutoResize", if said.lines > 1 { "HEIGHT" } else { "WIDTH_AND_HEIGHT" });
        r.put("size", vector(w, h));
        r.put("transform", matrix(to));
        for (name, v) in [("textUserLayoutVersion", 4.0), ("textExplicitLayoutVersion", 1.0), ("textBidiVersion", 1.0)] {
            r.put(name, v)
        }
        r.put("fontVersion", "");
        r
    }
}
