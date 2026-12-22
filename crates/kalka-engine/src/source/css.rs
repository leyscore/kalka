//! A style sheet or a `style` attribute read as ranges of its own text: rules, at-rules and
//! declarations, nested ones included. Nothing is rewritten or normalised, and what the reader
//! does not understand stays in the text, outside every range.

use std::ops::Range;

/// One property of a block, each range in the text the block was read from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Declaration {
    pub name: Range<usize>,
    /// The value without the spaces around it and without `!important`.
    pub value: Range<usize>,
    pub important: bool,
    /// The whole declaration, up to its `;` included when it has one.
    pub range: Range<usize>,
}

/// A rule or an at-rule. `prelude` is the selector, or an at-rule's whole head such as
/// `@media (width < 600px)`; `block` lies between the braces, absent from `@import …;`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rule {
    pub prelude: Range<usize>,
    pub block: Option<Range<usize>>,
    pub range: Range<usize>,
    pub items: Vec<Item>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Item {
    Rule(Rule),
    Declaration(Declaration),
}

/// Deeper blocks are kept as text only, so hostile input cannot exhaust the stack.
const MAX_DEPTH: usize = 64;

/// The rules of a style sheet.
pub fn sheet(text: &str) -> Vec<Item> {
    Reader { text }.items(0..text.len(), false, 0)
}

/// The declarations and nested rules of a block, such as a `style` attribute's text.
pub fn block(text: &str) -> Vec<Item> {
    Reader { text }.items(0..text.len(), true, 0)
}

/// The end of the comment, the string, the escape or the `url(…)` at `at`, or `at` when the
/// text there is none of these.
pub(super) fn pass_over(text: &str, at: usize, end: usize) -> usize {
    let reader = Reader { text };
    match reader.byte(at) {
        Some(b'"' | b'\'' | b'\\') => reader.plain(at, end),
        Some(b'/') if reader.byte(at + 1) == Some(b'*') => reader.plain(at, end),
        Some(b'(') => reader.bare_url(at, end).unwrap_or(at),
        _ => at,
    }
}

struct Reader<'a> {
    text: &'a str,
}

fn is_space(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r' | b'\x0c')
}

impl Reader<'_> {
    fn byte(&self, at: usize) -> Option<u8> {
        self.text.as_bytes().get(at).copied()
    }

    /// The end of the comment, string, `url(…)`, bracketed block or single character at `at`.
    fn component(&self, at: usize, end: usize) -> usize {
        let mut open: Vec<u8> = Vec::new();
        let mut at = at;
        loop {
            let Some(byte) = self.byte(at).filter(|_| at < end) else {
                return end;
            };
            if open.last() == Some(&byte) {
                open.pop();
                at += 1;
            } else {
                match byte {
                    b'(' => {
                        if let Some(close) = self.bare_url(at, end) {
                            at = close;
                        } else {
                            open.push(b')');
                            at += 1;
                        }
                    }
                    b'[' => {
                        open.push(b']');
                        at += 1;
                    }
                    b'{' => {
                        open.push(b'}');
                        at += 1;
                    }
                    _ => at = self.plain(at, end),
                }
            }
            if open.is_empty() {
                return at;
            }
        }
    }

    /// The end of the comment, the string, the escape or the character at `at`.
    fn plain(&self, at: usize, end: usize) -> usize {
        let after = match self.byte(at) {
            Some(b'/') if self.byte(at + 1) == Some(b'*') => self.text[at + 2..end.max(at + 2)]
                .find("*/")
                .map_or(end, |close| at + 2 + close + 2),
            Some(quote @ (b'"' | b'\'')) => self.string(at + 1, end, quote),
            Some(b'\\') => at + 1 + self.width(at + 1),
            _ => at + self.width(at),
        };
        after.min(end)
    }

    fn width(&self, at: usize) -> usize {
        self.text
            .get(at..)
            .and_then(|rest| rest.chars().next())
            .map_or(1, char::len_utf8)
    }

    /// The end of a string opened before `at`; a line end that is not escaped ends a bad one.
    fn string(&self, mut at: usize, end: usize, quote: u8) -> usize {
        while at < end {
            match self.byte(at) {
                Some(b'\\') => at += 1 + self.width(at + 1),
                Some(byte) if byte == quote => return at + 1,
                Some(b'\n' | b'\r' | b'\x0c') => return at,
                _ => at += self.width(at),
            }
        }
        end
    }

    /// The end of a `url(` whose address has no quotes, its bracket being at `at`: a quote, a
    /// `;` or a comment mark in the address is part of it.
    fn bare_url(&self, at: usize, end: usize) -> Option<usize> {
        let word = at.checked_sub(3)?;
        if !self.text.get(word..at)?.eq_ignore_ascii_case("url") {
            return None;
        }
        if word > 0 && self.byte(word - 1).is_some_and(is_name) {
            return None;
        }
        let mut at = self.skip_space(at + 1, end);
        if matches!(self.byte(at), Some(b'"' | b'\'')) {
            return None;
        }
        while at < end {
            match self.byte(at) {
                Some(b')') => return Some(at + 1),
                Some(b'\\') => at += 1 + self.width(at + 1),
                _ => at += self.width(at),
            }
        }
        Some(end)
    }

    fn skip_space(&self, mut at: usize, end: usize) -> usize {
        while at < end && self.byte(at).is_some_and(is_space) {
            at += 1;
        }
        at
    }

    /// Past the spaces, the comments and, in a sheet, the `<!--` and `-->` browsers ignore.
    fn skip_trivia(&self, mut at: usize, end: usize, in_block: bool) -> usize {
        loop {
            at = self.skip_space(at, end);
            let rest = &self.text[at..end];
            if rest.starts_with("/*") {
                at = self.plain(at, end);
            } else if !in_block && rest.starts_with("<!--") {
                at += 4;
            } else if !in_block && rest.starts_with("-->") {
                at += 3;
            } else {
                return at;
            }
        }
    }

    fn trim(&self, range: Range<usize>) -> Range<usize> {
        let start = self.skip_space(range.start, range.end);
        let mut end = range.end;
        while end > start && self.byte(end - 1).is_some_and(is_space) {
            end -= 1;
        }
        start..end
    }

    fn items(&self, range: Range<usize>, in_block: bool, depth: usize) -> Vec<Item> {
        let end = range.end;
        let mut items = Vec::new();
        let mut at = range.start;
        loop {
            at = self.skip_trivia(at, end, in_block);
            if at >= end {
                return items;
            }
            if in_block && self.byte(at) == Some(b';') {
                at += 1;
                continue;
            }
            let start = at;
            let at_rule = self.byte(at) == Some(b'@');
            // A custom property's value may hold a block, so only its `;` ends it.
            let custom =
                in_block && self.text[at..end].starts_with("--") && self.is_custom(at, end);
            let mut body = None;
            while at < end {
                match self.byte(at) {
                    Some(b';') if in_block || at_rule => break,
                    Some(b'{') if !custom => {
                        body = Some(at);
                        break;
                    }
                    _ => at = self.component(at, end),
                }
            }
            if let Some(open) = body {
                at = self.component(open, end);
                let closed = at > open + 1 && self.byte(at - 1) == Some(b'}');
                let inner = open + 1..if closed { at - 1 } else { at };
                let nested = if depth < MAX_DEPTH {
                    self.items(
                        inner.clone(),
                        self.holds_declarations(start, open, in_block),
                        depth + 1,
                    )
                } else {
                    Vec::new()
                };
                items.push(Item::Rule(Rule {
                    prelude: self.trim(start..open),
                    block: Some(inner),
                    range: start..at,
                    items: nested,
                }));
                continue;
            }
            let stop = at;
            if self.byte(at) == Some(b';') && at < end {
                at += 1;
            }
            if at_rule {
                items.push(Item::Rule(Rule {
                    prelude: self.trim(start..stop),
                    block: None,
                    range: start..at,
                    items: Vec::new(),
                }));
            } else if in_block {
                items.extend(self.declaration(start, stop, at).map(Item::Declaration));
            }
        }
    }

    /// Whether `--name` at `at` is followed by a colon, so a custom property, not a selector.
    fn is_custom(&self, at: usize, end: usize) -> bool {
        let name = self.name_end(at, end);
        self.byte(self.skip_space(name, end)) == Some(b':')
    }

    fn name_end(&self, mut at: usize, end: usize) -> usize {
        while at < end {
            match self.byte(at) {
                Some(b'\\') => at += 1 + self.width(at + 1),
                Some(byte) if is_name(byte) => at += self.width(at),
                _ => break,
            }
        }
        at.min(end)
    }

    /// Whether a rule's block is read as declarations: a style rule's is, and so is that of an
    /// at-rule inside one, or of one that groups no rules, such as `@font-face`.
    fn holds_declarations(&self, start: usize, open: usize, in_block: bool) -> bool {
        if in_block || self.byte(start) != Some(b'@') {
            return true;
        }
        let name = &self.text[start + 1..self.name_end(start + 1, open)];
        let name = name
            .trim_start_matches("-webkit-")
            .trim_start_matches("-moz-");
        ![
            "media",
            "supports",
            "container",
            "layer",
            "scope",
            "keyframes",
            "starting-style",
            "document",
        ]
        .iter()
        .any(|group| name.eq_ignore_ascii_case(group))
    }

    fn declaration(&self, start: usize, stop: usize, end: usize) -> Option<Declaration> {
        let name = start..self.name_end(start, stop);
        let colon = self.skip_trivia(name.end, stop, true);
        if name.is_empty() || self.byte(colon) != Some(b':') || colon >= stop {
            return None;
        }
        let mut value = self.trim(colon + 1..stop);
        let important = self.important(&value);
        if let Some(mark) = important {
            value = self.trim(value.start..mark);
        }
        Some(Declaration {
            name,
            value,
            important: important.is_some(),
            range: start..end,
        })
    }

    /// Where the `!important` that ends a value starts.
    fn important(&self, value: &Range<usize>) -> Option<usize> {
        let word = value.end.checked_sub("important".len())?;
        if word <= value.start
            || !self
                .text
                .get(word..value.end)?
                .eq_ignore_ascii_case("important")
        {
            return None;
        }
        let before = self.trim(value.start..word);
        (self.byte(before.end.checked_sub(1)?) == Some(b'!') && !before.is_empty())
            .then(|| before.end - 1)
    }
}

fn is_name(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_') || byte >= 0x80
}
