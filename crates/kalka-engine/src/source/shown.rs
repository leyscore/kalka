//! The text a canvas shows for written HTML. It says the same page, with two differences: each
//! element carries its id in an attribute, so an element of the page leads back to the text, and
//! lengths taken from the window's height are fixed ones. A canvas frame is as tall as its
//! content, so `100vh` inside it would make it grow each time it is laid out.

use std::ops::Range;

use super::css::{self, Declaration, Item};
use super::lexer::tag_name;
use super::{Node, NodeKind, Source};

fn is_name(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_') || !byte.is_ascii()
}

/// The end of the number at `at`, or `at` when there is none.
fn number_end(bytes: &[u8], at: usize) -> usize {
    let digits = |mut from: usize| {
        while bytes.get(from).is_some_and(u8::is_ascii_digit) {
            from += 1;
        }
        from
    };
    let whole = digits(at);
    if bytes.get(whole) == Some(&b'.') {
        let fraction = digits(whole + 1);
        if fraction > whole + 1 {
            return fraction;
        }
    }
    whole
}

/// The window a page is laid out for, in pixels.
#[derive(Debug, Clone, Copy)]
pub struct Window {
    pub height: f64,
    /// Given when the page is shown in a window of another width, whose `100vw` is not its own.
    pub width: Option<f64>,
    /// Given when the page is shown in a document whose root has another font size.
    pub rem: Option<f64>,
}

impl Window {
    /// A window as wide as the one the page is shown in, `height` pixels tall.
    pub fn tall(height: f64) -> Self {
        Self {
            height,
            width: None,
            rem: None,
        }
    }

    /// A length in a unit of the window, written as the pixels it is in this one.
    fn fixed(&self, number: &str, unit: &str) -> Option<String> {
        let hundredth = self.height / 100.0;
        let times = |pixels: f64| Some(format!("{}px", number.parse::<f64>().ok()? * pixels));
        let either = |pick: fn(f64, f64) -> f64, name: &str| match self.width {
            Some(width) => times(pick(width / 100.0, hundredth)),
            None => Some(format!("calc({number}*{name}(1vw,{hundredth}px))")),
        };
        match unit.to_ascii_lowercase().as_str() {
            "vh" | "svh" | "lvh" | "dvh" | "vb" | "svb" | "lvb" | "dvb" => times(hundredth),
            "vw" | "svw" | "lvw" | "dvw" | "vi" | "svi" | "lvi" | "dvi" => {
                times(self.width? / 100.0)
            }
            "vmin" | "svmin" | "lvmin" | "dvmin" => either(f64::min, "min"),
            "vmax" | "svmax" | "lvmax" | "dvmax" => either(f64::max, "max"),
            "rem" => times(self.rem?),
            _ => None,
        }
    }
}

type Splices = Vec<(Range<usize>, String)>;

/// Fixes the lengths of the value at `value` in `css`, which starts at `start` in the page.
fn fix_value(css: &str, value: Range<usize>, start: usize, window: &Window, into: &mut Splices) {
    let bytes = &css.as_bytes()[..value.end];
    let mut at = value.start;
    while at < value.end {
        // Strings, comments and addresses are passed over whole; brackets are looked into.
        let after = css::pass_over(css, at, value.end);
        if after > at {
            at = after;
        } else if is_name(bytes[at]) || bytes[at] == b'.' {
            let end = number_end(bytes, at);
            let mut stop = end.max(at + 1);
            while stop < value.end && is_name(bytes[stop]) {
                stop += 1;
            }
            // A minus sign before the number belongs to the text around it and stays there,
            // unless what follows it is a name such as `-moz-box`.
            if bytes[at] == b'-'
                && bytes
                    .get(at + 1)
                    .is_some_and(|byte| byte.is_ascii_digit() || *byte == b'.')
            {
                at += 1;
                continue;
            }
            if end > at {
                if let Some(with) = css
                    .get(end..stop)
                    .and_then(|unit| window.fixed(&css[at..end], unit))
                {
                    into.push((start + at..start + stop, with));
                }
            }
            at = stop;
        } else {
            at += 1;
        }
    }
}

/// Whether a rule is about the root element, whose percentages are of the window.
fn styles_root(selector: &str) -> bool {
    selector.split(',').any(|part| {
        let part = part.trim();
        part.eq_ignore_ascii_case("html") || part.eq_ignore_ascii_case(":root")
    })
}

/// Fixes a height of the root element given in percent.
fn fix_root_height(
    css: &str,
    declaration: &Declaration,
    start: usize,
    window: &Window,
    into: &mut Splices,
) {
    let name = css[declaration.name.clone()].to_ascii_lowercase();
    if !matches!(name.as_str(), "height" | "min-height" | "max-height") {
        return;
    }
    let value = &declaration.value;
    let percent = css[value.clone()].strip_suffix('%');
    if let Some(percent) = percent.and_then(|number| number.parse::<f64>().ok()) {
        let with = format!("{}px", percent * window.height / 100.0);
        into.push((start + value.start..start + value.end, with));
    }
}

fn fix_items(css: &str, items: &[Item], start: usize, window: &Window, into: &mut Splices) {
    for item in items {
        match item {
            Item::Rule(rule) => {
                fix_items(css, &rule.items, start, window, into);
                if styles_root(&css[rule.prelude.clone()]) {
                    for item in &rule.items {
                        if let Item::Declaration(declaration) = item {
                            fix_root_height(css, declaration, start, window, into);
                        }
                    }
                }
            }
            Item::Declaration(declaration) => {
                fix_value(css, declaration.value.clone(), start, window, into);
            }
        }
    }
}

/// `text` from `range` with each of `splices`, which lie in it, made.
fn made(text: &str, range: Range<usize>, mut splices: Splices) -> String {
    splices.sort_by_key(|(range, _)| range.start);
    let mut out = String::with_capacity(range.len() + splices.len() * 24);
    let mut at = range.start;
    for (splice, with) in splices {
        out.push_str(&text[at..splice.start]);
        out.push_str(&with);
        at = splice.end;
    }
    out.push_str(&text[at..range.end]);
    out
}

impl Source {
    /// The text of an element, or of the whole page for the document's id, with the id of each
    /// written element in the attribute `mark`. None for one no text says.
    pub fn marked(&self, id: u32, mark: &str) -> Option<String> {
        let index = self.index_of(id)?;
        let range = match &self.nodes[index].kind {
            NodeKind::Root => 0..self.text.len(),
            _ => self.nodes[index].range.clone()?,
        };
        let marks = self
            .nodes
            .iter()
            .filter_map(|node| self.mark(node, mark))
            .filter(|(at, _)| range.start <= at.start && at.end <= range.end);
        Some(made(&self.text, range.clone(), marks.collect()))
    }

    /// The attribute `mark` with the id of an element, where it goes in its start tag.
    fn mark(&self, node: &Node, mark: &str) -> Option<(Range<usize>, String)> {
        let NodeKind::Element {
            open: Some(open), ..
        } = &node.kind
        else {
            return None;
        };
        let name = tag_name(&self.text, open.start).end;
        Some((name..name, format!(" {mark}=\"{}\"", node.id)))
    }

    /// The text to show in a frame of any height, laid out as in `window`,
    /// with the id of each written element in the attribute `mark`.
    pub fn shown(&self, mark: &str, window: &Window) -> String {
        let mut splices = Splices::new();
        for sheet in self.sheets() {
            let css = &self.text[sheet.clone()];
            fix_items(css, &css::sheet(css), sheet.start, window, &mut splices);
        }
        for (index, node) in self.nodes.iter().enumerate() {
            let Some(marked) = self.mark(node, mark) else {
                continue;
            };
            splices.push(marked);
            for attribute in self.written_attributes(index) {
                let Some(value) = attribute.value else {
                    continue;
                };
                if self.text[attribute.name].eq_ignore_ascii_case("style") {
                    let css = &self.text[value.clone()];
                    fix_items(css, &css::block(css), value.start, window, &mut splices);
                }
            }
        }
        made(&self.text, 0..self.text.len(), splices)
    }
}
