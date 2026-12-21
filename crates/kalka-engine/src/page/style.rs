//! A `style` attribute's declarations, read as `parseStyleDeclarations` in dom-css reads them:
//! property names lowercased, values trimmed, `!important` dropped, a later declaration of a
//! property replacing an earlier one in the earlier one's place.

use std::borrow::Cow;

/// The whitespace JavaScript's `trim` and `\s` take away, which Rust's `trim` does not match:
/// Rust keeps U+FEFF and drops U+0085.
fn is_js_space(ch: char) -> bool {
    matches!(
        ch,
        '\u{9}'..='\u{d}'
            | ' '
            | '\u{a0}'
            | '\u{1680}'
            | '\u{2000}'..='\u{200a}'
            | '\u{2028}'
            | '\u{2029}'
            | '\u{202f}'
            | '\u{205f}'
            | '\u{3000}'
            | '\u{feff}'
    )
}

fn js_trim(text: &str) -> &str {
    text.trim_matches(is_js_space)
}

/// Splits at `separator` outside quotes and parentheses, at most into `limit` parts.
fn split_top_level(text: &str, separator: u8, limit: usize) -> Vec<&str> {
    let bytes = text.as_bytes();
    let mut parts = Vec::new();
    let mut depth = 0usize;
    let mut quote: Option<u8> = None;
    let mut start = 0;
    let mut index = 0;
    while index < bytes.len() && parts.len() + 1 < limit {
        let byte = bytes[index];
        if let Some(open) = quote {
            if byte == b'\\' {
                // Skips the escaped character whole, as JavaScript skips one code unit and the
                // rest of a character never matches a quote.
                index += 1;
            } else if byte == open {
                quote = None;
            }
        } else if byte == b'"' || byte == b'\'' {
            quote = Some(byte);
        } else if byte == b'(' {
            depth += 1;
        } else if byte == b')' {
            depth = depth.saturating_sub(1);
        } else if byte == separator && depth == 0 {
            parts.push(&text[start..index]);
            start = index + 1;
        }
        index += 1;
    }
    // An escape at the very end can step past it; a separator is ASCII, so `start` is always
    // on a character boundary.
    parts.push(&text[start.min(text.len())..]);
    parts
}

/// The text with its `/* … */` comments taken out; an unclosed one stays.
fn strip_comments(text: &str) -> Cow<'_, str> {
    if !text.contains("/*") {
        return Cow::Borrowed(text);
    }
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(open) = rest.find("/*") {
        match rest[open + 2..].find("*/") {
            Some(close) => {
                out.push_str(&rest[..open]);
                rest = &rest[open + 2 + close + 2..];
            }
            None => break,
        }
    }
    out.push_str(rest);
    Cow::Owned(out)
}

/// The value without a trailing `!important`, matched as `/!\s*important\s*$/i` does.
fn without_important(value: &str) -> &str {
    let trimmed = value.trim_end_matches(is_js_space);
    let Some(word_start) = trimmed.len().checked_sub("important".len()) else {
        return value;
    };
    if !trimmed.is_char_boundary(word_start)
        || !trimmed[word_start..].eq_ignore_ascii_case("important")
    {
        return value;
    }
    let before = trimmed[..word_start].trim_end_matches(is_js_space);
    match before.strip_suffix('!') {
        Some(rest) => rest,
        None => value,
    }
}

/// The declarations in written order, each property once, at the place it first appeared.
pub fn declarations(text: &str) -> Vec<(String, String)> {
    let mut style: Vec<(String, String)> = Vec::new();
    let stripped = strip_comments(text);
    for declaration in split_top_level(&stripped, b';', usize::MAX) {
        let parts = split_top_level(declaration, b':', 2);
        if parts.len() < 2 {
            continue;
        }
        let property = js_trim(parts[0]);
        let value = js_trim(without_important(parts[1]));
        if property.is_empty() || value.is_empty() {
            continue;
        }
        // Custom properties keep their case, as CSS compares them case-sensitively.
        let property = if property.starts_with("--") {
            property.to_string()
        } else {
            property.to_lowercase()
        };
        let value = value.to_string();
        match style.iter_mut().find(|(name, _)| *name == property) {
            Some(existing) => existing.1 = value,
            None => style.push((property, value)),
        }
    }
    style
}
