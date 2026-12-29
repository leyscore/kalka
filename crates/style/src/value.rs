// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pieces of CSS values.

/// Splits outside of quotes and brackets, on what `at` says of a character.
fn split(v: &str, at: impl Fn(char) -> bool) -> impl Iterator<Item = &str> {
    let mut rest = Some(v);
    std::iter::from_fn(move || {
        let s = rest?;
        let (mut depth, mut quote, mut skip) = (0i32, None, false);
        for (i, c) in s.char_indices() {
            if skip {
                skip = false;
                continue;
            }
            match (c, quote) {
                ('\\', _) => skip = true,
                (c, Some(q)) => {
                    if c == q {
                        quote = None
                    }
                }
                ('"' | '\'', None) => quote = Some(c),
                ('(', None) => depth += 1,
                (')', None) => depth -= 1,
                (c, None) if depth <= 0 && at(c) => {
                    rest = Some(&s[i + c.len_utf8()..]);
                    return Some(s[..i].trim());
                }
                _ => {}
            }
        }
        rest = None;
        Some(s.trim())
    })
    .filter(|s| !s.is_empty())
}

/// The items of a list: `a, b(1, 2)` is two.
pub fn list(v: &str) -> impl Iterator<Item = &str> {
    split(v, |c| c == ',')
}
/// The words of a value: `1px solid rgb(0, 0, 0)` is three.
pub fn words(v: &str) -> impl Iterator<Item = &str> {
    split(v, char::is_whitespace)
}
/// The name and the inside of `name(inside)`.
pub fn call(v: &str) -> Option<(&str, &str)> {
    let v = v.trim();
    let (name, rest) = v.split_once('(')?;
    Some((name.trim(), rest.strip_suffix(')')?))
}
/// The functions of a value such as a `filter` or a `transform`, in order.
pub fn calls(v: &str) -> impl Iterator<Item = (&str, &str)> {
    words(v).filter_map(call)
}

/// The number a value starts with, and what is after it: `12.5px` is `(12.5, "px")`.
pub fn number(v: &str) -> Option<(f32, &str)> {
    let v = v.trim();
    let b = v.as_bytes();
    let mut i = usize::from(matches!(b.first(), Some(b'+' | b'-')));
    let from = i;
    while i < b.len() && (b[i].is_ascii_digit() || b[i] == b'.') {
        i += 1
    }
    if i == from {
        return None;
    }
    // An exponent, but not the `e` of `em`.
    if i + 1 < b.len() && b[i] | 32 == b'e' {
        let j = i + 1 + usize::from(matches!(b[i + 1], b'+' | b'-'));
        if b.get(j).is_some_and(u8::is_ascii_digit) {
            i = j;
            while i < b.len() && b[i].is_ascii_digit() {
                i += 1
            }
        }
    }
    let n: f32 = v[..i].parse().ok()?;
    n.is_finite().then(|| (n, v[i..].trim()))
}
/// A length in pixels, or a bare number.
pub fn px(v: &str) -> Option<f32> {
    number(v).filter(|n| matches!(n.1, "px" | "")).map(|n| n.0)
}
/// `50%` as 0.5, or a bare number as it is.
pub fn share(v: &str) -> Option<f32> {
    match number(v)? {
        (n, "%") => Some(n / 100.0),
        (n, "") => Some(n),
        _ => None,
    }
}

/// A number as written in a file and shown in a field: at most `places` decimals, no useless zero.
pub fn show(n: f32, places: usize) -> String {
    let mut s = format!("{n:.places$}");
    if s.contains('.') {
        s.truncate(s.trim_end_matches('0').trim_end_matches('.').len())
    }
    if s == "-0" { "0".into() } else { s }
}
pub fn to_px(n: f32) -> String {
    format!("{}px", show(n, 2))
}

/// The variable of `var(--name)` or `var(--name, other)`.
pub fn variable(v: &str) -> Option<&str> {
    let (_, inside) = call(v).filter(|c| c.0 == "var")?;
    list(inside).next().filter(|n| n.starts_with("--"))
}

/// What a person types in a number's field: a number with or without its unit, or a small sum such as
/// `12*3+4`.
pub fn typed(s: &str) -> Option<f32> {
    let s: String = s.chars().filter(|c| !c.is_whitespace()).map(|c| if c == ',' { '.' } else { c }).collect();
    let s = ["px", "%", "°", "deg"].iter().fold(s.as_str(), |s, u| s.strip_suffix(u).unwrap_or(s));
    let (n, rest) = sum(s, 0)?;
    (rest.is_empty() && n.is_finite()).then_some(n)
}
fn sum(s: &str, depth: u32) -> Option<(f32, &str)> {
    let (mut n, mut s) = product(s, depth)?;
    while let Some(c @ ('+' | '-')) = s.chars().next() {
        let (m, rest) = product(&s[1..], depth)?;
        n = if c == '+' { n + m } else { n - m };
        s = rest
    }
    Some((n, s))
}
fn product(s: &str, depth: u32) -> Option<(f32, &str)> {
    let (mut n, mut s) = one(s, depth)?;
    while let Some(c @ ('*' | '/')) = s.chars().next() {
        let (m, rest) = one(&s[1..], depth)?;
        n = if c == '*' { n * m } else { n / m };
        s = rest
    }
    Some((n, s))
}
fn one(s: &str, depth: u32) -> Option<(f32, &str)> {
    if let Some(inner) = s.strip_prefix('(') {
        // A person writes few brackets; a paste may hold a million.
        let (n, rest) = if depth < 32 { sum(inner, depth + 1)? } else { return None };
        return Some((n, rest.strip_prefix(')')?));
    }
    let i = s.char_indices().find(|(i, c)| !(c.is_ascii_digit() || *c == '.' || *i == 0 && *c == '-')).map_or(s.len(), |c| c.0);
    Some((s[..i].parse().ok()?, &s[i..]))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn values_split_outside_brackets_and_quotes() {
        assert_eq!(list("a(1, 2), \"b,c\",, d").collect::<Vec<_>>(), ["a(1, 2)", "\"b,c\"", "d"]);
        assert_eq!(words("1px  solid rgb(0, 0, 0)").collect::<Vec<_>>(), ["1px", "solid", "rgb(0, 0, 0)"]);
        assert_eq!(calls("blur(4px) drop-shadow(0 1px 2px rgb(0, 0, 0))").count(), 2);
        assert_eq!(variable("var(--a, 3px)"), Some("--a"));
    }
    #[test]
    fn numbers_come_with_their_unit() {
        assert_eq!(number("12.5px"), Some((12.5, "px")));
        assert_eq!(number("1.2em"), Some((1.2, "em")));
        assert_eq!(number("1e2"), Some((100.0, "")));
        assert_eq!((number("px"), px("3em"), share("40%")), (None, None, Some(0.4)));
        assert_eq!((show(3.0, 2), show(-0.001, 2), show(1.256, 2)), ("3".into(), "0".into(), "1.26".into()));
    }
    #[test]
    fn a_field_works_out_sums() {
        assert_eq!(typed("12"), Some(12.0));
        assert_eq!(typed("-3,5 px"), Some(-3.5));
        assert_eq!(typed("(10+2)*3"), Some(36.0));
        assert_eq!((typed("abc"), typed("1/0"), typed("2+"), typed(&"(".repeat(9999))), (None, None, None, None));
    }
}
