//! The text a canvas shows for written HTML. It says the same page, with two differences: each
//! element carries its id in an attribute, so an element of the page leads back to the text, and
//! lengths taken from the window's height are fixed ones. A canvas frame is as tall as its
//! content, so `100vh` inside it would make it grow each time it is laid out.

use std::ops::Range;

use super::css::{self, Item};
use super::lexer::tag_name;
use super::{NodeKind, Source};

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

/// A length in a unit of the window's height, written for a window `height` pixels tall.
fn fixed(number: &str, unit: &str, height: f64) -> Option<String> {
    let hundredth = height / 100.0;
    match unit.to_ascii_lowercase().as_str() {
        "vh" | "svh" | "lvh" | "dvh" | "vb" | "svb" | "lvb" | "dvb" => {
            Some(format!("{}px", number.parse::<f64>().ok()? * hundredth))
        }
        "vmin" | "svmin" | "lvmin" | "dvmin" => {
            Some(format!("calc({number}*min(1vw,{hundredth}px))"))
        }
        "vmax" | "svmax" | "lvmax" | "dvmax" => {
            Some(format!("calc({number}*max(1vw,{hundredth}px))"))
        }
        _ => None,
    }
}

type Splices = Vec<(Range<usize>, String)>;

/// Fixes the lengths of the value at `value` in `css`, which starts at `start` in the page.
fn fix_value(css: &str, value: Range<usize>, start: usize, height: f64, into: &mut Splices) {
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
                    .and_then(|unit| fixed(&css[at..end], unit, height))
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

fn fix_items(css: &str, items: &[Item], start: usize, height: f64, into: &mut Splices) {
    for item in items {
        match item {
            Item::Rule(rule) => fix_items(css, &rule.items, start, height, into),
            Item::Declaration(declaration) => {
                fix_value(css, declaration.value.clone(), start, height, into);
            }
        }
    }
}

impl Source {
    /// The text to show in a frame of any height, laid out as in a window `height` pixels tall,
    /// with the id of each written element in the attribute `mark`.
    pub fn shown(&self, mark: &str, height: f64) -> String {
        let mut splices = Splices::new();
        for sheet in self.sheets() {
            let css = &self.text[sheet.clone()];
            fix_items(css, &css::sheet(css), sheet.start, height, &mut splices);
        }
        for (index, node) in self.nodes.iter().enumerate() {
            let NodeKind::Element {
                open: Some(open), ..
            } = &node.kind
            else {
                continue;
            };
            let name = tag_name(&self.text, open.start).end;
            splices.push((name..name, format!(" {mark}=\"{}\"", node.id)));
            for attribute in self.written_attributes(index) {
                let Some(value) = attribute.value else {
                    continue;
                };
                if self.text[attribute.name].eq_ignore_ascii_case("style") {
                    let css = &self.text[value.clone()];
                    fix_items(css, &css::block(css), value.start, height, &mut splices);
                }
            }
        }
        splices.sort_by_key(|(range, _)| range.start);
        let mut shown = String::with_capacity(self.text.len() + splices.len() * 24);
        let mut at = 0;
        for (range, with) in splices {
            shown.push_str(&self.text[at..range.start]);
            shown.push_str(&with);
            at = range.end;
        }
        shown.push_str(&self.text[at..]);
        shown
    }
}
