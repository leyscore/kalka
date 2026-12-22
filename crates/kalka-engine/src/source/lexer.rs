//! Where the pieces of written HTML start and end: tags, comments and the text between them.
//!
//! html5ever says what the pieces mean but not where they were, so the text is cut here and fed
//! to it piece by piece. What a cut needs to know of the state of the parse, such as being
//! inside a `<style>`, comes back from html5ever, so the two never disagree on it.

use std::ops::Range;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Text,
    StartTag,
    EndTag,
    /// A comment, a doctype or anything else in `<…>` that is not a tag.
    Markup,
}

/// What the text at a position is part of.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Mode {
    Markup {
        /// Whether `<![CDATA[` opens a section, as inside `<svg>`, rather than a comment.
        cdata: bool,
    },
    /// Inside an element whose text is not markup, up to its end tag.
    Raw(String),
    /// After `<plaintext>`, which nothing ends.
    Plain,
}

fn is_space(byte: u8) -> bool {
    matches!(byte, b' ' | b'\t' | b'\n' | b'\r' | b'\x0c')
}

fn find(text: &str, from: usize, wanted: &str) -> Option<usize> {
    text.get(from..)?.find(wanted).map(|at| from + at)
}

/// The piece at `at`, which is before the end of `text`.
pub fn piece(text: &str, at: usize, mode: &Mode) -> (Kind, usize) {
    let end = text.len();
    match mode {
        Mode::Plain => (Kind::Text, end),
        Mode::Raw(name) => {
            if raw_end(text, at, name) {
                return (Kind::EndTag, tag_end(text, at));
            }
            let mut from = at + 1;
            while let Some(open) = find_from(text, from, "</") {
                if raw_end(text, open, name) {
                    return (Kind::Text, open);
                }
                from = open + 2;
            }
            (Kind::Text, end)
        }
        Mode::Markup { cdata } => {
            if let Some(kind) = opens(text, at) {
                let stop = match kind {
                    Kind::Markup => markup_end(text, at, *cdata),
                    _ => tag_end(text, at),
                };
                return (kind, stop);
            }
            let mut from = at + 1;
            while let Some(open) = find_from(text, from, "<") {
                if opens(text, open).is_some() {
                    return (Kind::Text, open);
                }
                from = open + 1;
            }
            (Kind::Text, end)
        }
    }
}

/// `find` from a position that may fall inside a character.
fn find_from(text: &str, mut from: usize, wanted: &str) -> Option<usize> {
    while from < text.len() && !text.is_char_boundary(from) {
        from += 1;
    }
    find(text, from, wanted)
}

/// What the `<` at `at` opens; nothing when it is only a character.
fn opens(text: &str, at: usize) -> Option<Kind> {
    let bytes = text.as_bytes();
    if bytes[at] != b'<' {
        return None;
    }
    match (bytes.get(at + 1)?, bytes.get(at + 2)) {
        (byte, _) if byte.is_ascii_alphabetic() => Some(Kind::StartTag),
        (b'/', Some(byte)) if byte.is_ascii_alphabetic() => Some(Kind::EndTag),
        (b'/', Some(_)) | (b'!' | b'?', _) => Some(Kind::Markup),
        _ => None,
    }
}

/// Whether `</name` at `at` can end the raw text of an element.
fn raw_end(text: &str, at: usize, name: &str) -> bool {
    let bytes = text.as_bytes();
    let after = at + 2 + name.len();
    bytes[at..].starts_with(b"</")
        && bytes
            .get(at + 2..after)
            .is_some_and(|word| word.eq_ignore_ascii_case(name.as_bytes()))
        && bytes
            .get(after)
            .is_some_and(|&byte| is_space(byte) || matches!(byte, b'/' | b'>'))
}

fn markup_end(text: &str, at: usize, cdata: bool) -> usize {
    let rest = &text[at..];
    let close = if rest.starts_with("<!--") {
        // `<!-->` and `<!--->` are whole comments; `--!>` ends one as `-->` does.
        if rest.starts_with("<!-->") {
            return at + 5;
        }
        if rest.starts_with("<!--->") {
            return at + 6;
        }
        let ends = [("-->", 3), ("--!>", 4)];
        ends.iter()
            .filter_map(|(mark, length)| find(text, at + 4, mark).map(|found| found + length))
            .min()
    } else if cdata && rest.starts_with("<![CDATA[") {
        find(text, at + 9, "]]>").map(|found| found + 3)
    } else {
        find(text, at + 2, ">").map(|found| found + 1)
    };
    close.unwrap_or(text.len())
}

/// An attribute as written in a tag.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Attribute {
    pub name: Range<usize>,
    /// The value between its quotes, if it has any.
    pub value: Option<Range<usize>>,
    pub quote: Option<u8>,
    /// From the name to the closing quote.
    pub range: Range<usize>,
}

fn tag_end(text: &str, at: usize) -> usize {
    read_tag(text, at, |_| {})
}

/// The attributes of the start tag at `at`, repeated ones included.
pub fn attributes(text: &str, at: usize) -> Vec<Attribute> {
    let mut found = Vec::new();
    read_tag(text, at, |attribute| found.push(attribute));
    found
}

/// The name of the tag at `at`, as written.
pub fn tag_name(text: &str, at: usize) -> Range<usize> {
    let bytes = text.as_bytes();
    let start = if bytes.get(at + 1) == Some(&b'/') {
        at + 2
    } else {
        at + 1
    };
    let mut end = start;
    while bytes
        .get(end)
        .is_some_and(|&byte| !is_space(byte) && !matches!(byte, b'/' | b'>'))
    {
        end += 1;
    }
    start..end
}

/// Walks a tag as the HTML tokenizer does and returns where it ends.
fn read_tag(text: &str, at: usize, mut found: impl FnMut(Attribute)) -> usize {
    let bytes = text.as_bytes();
    let end = bytes.len();
    let mut at = tag_name(text, at).end;
    loop {
        while at < end && (is_space(bytes[at]) || bytes[at] == b'/') {
            at += 1;
        }
        if at >= end {
            return end;
        }
        if bytes[at] == b'>' {
            return at + 1;
        }
        let start = at;
        // A `=` where a name should start is the name's first character.
        at += 1;
        while at < end && !is_space(bytes[at]) && !matches!(bytes[at], b'/' | b'>' | b'=') {
            at += 1;
        }
        let name = start..at;
        let mut next = at;
        while next < end && is_space(bytes[next]) {
            next += 1;
        }
        if next >= end || bytes[next] != b'=' {
            found(Attribute {
                range: name.clone(),
                name,
                value: None,
                quote: None,
            });
            continue;
        }
        at = next + 1;
        while at < end && is_space(bytes[at]) {
            at += 1;
        }
        let quote = bytes
            .get(at)
            .copied()
            .filter(|byte| matches!(byte, b'"' | b'\''));
        let value = if let Some(quote) = quote {
            let open = at + 1;
            at = open;
            while at < end && bytes[at] != quote {
                at += 1;
            }
            let value = open..at;
            at = (at + 1).min(end);
            value
        } else {
            let open = at;
            while at < end && !is_space(bytes[at]) && bytes[at] != b'>' {
                at += 1;
            }
            open..at
        };
        found(Attribute {
            name,
            value: Some(value),
            quote,
            range: start..at,
        });
    }
}
