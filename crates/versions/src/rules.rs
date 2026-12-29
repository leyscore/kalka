// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A stylesheet, one rule at a time.
use std::collections::HashMap;
use std::ops::Range;

/// A piece of a sheet: what it is for, such as `.card` or `@media print`, how many of that name came
/// before it, and where its text is, comments before it included.
pub(crate) type Rule = (String, usize, Range<usize>);

pub(crate) fn rules(css: &str) -> Vec<Rule> {
    let b = css.as_bytes();
    let mut out: Vec<Rule> = vec![];
    let mut known: HashMap<String, usize> = HashMap::new();
    let (mut start, mut i, mut deep, mut quote) = (0, 0, 0usize, 0u8);
    let mut head = vec![];
    while i < b.len() {
        let c = b[i];
        if quote == 0 && b[i..].starts_with(b"/*") {
            i = css[i + 2..].find("*/").map_or(b.len(), |e| i + e + 4);
            continue;
        }
        if deep == 0 && (quote != 0 || !matches!(c, b'{' | b'}' | b';')) {
            head.push(c)
        }
        i += 1;
        match c {
            b'\\' => {
                if deep == 0 {
                    head.extend(b.get(i))
                }
                i += 1
            }
            _ if quote != 0 => quote = if c == quote { 0 } else { quote },
            b'"' | b'\'' => quote = c,
            b'{' => deep += 1,
            b'}' | b';' => {
                deep -= usize::from(c == b'}' && deep > 0);
                if deep == 0 {
                    let name = String::from_utf8_lossy(&head).split_whitespace().collect::<Vec<_>>().join(" ");
                    let nth = known.entry(name.clone()).or_default();
                    start += css[start..i].len() - css[start..i].trim_start().len();
                    out.push((name, *nth, start..i));
                    *nth += 1;
                    head.clear();
                    start = i
                }
            }
            _ => {}
        }
    }
    out
}

/// What a rule says between its braces.
pub(crate) fn body(rule: &str) -> &str {
    let from = rules(rule).first().map_or("", |r| &rule[r.2.clone()]);
    let open = from.find('{').map_or(from.len(), |i| i + 1);
    from[open..].trim_end().trim_end_matches('}').trim()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sheet_is_read_rule_by_rule() {
        let css = "/* é { */ .a  .b { color: red }\n@import url(\"x;}\");\n.c { --x: '}' }\n@media print { .c { a: b } }\n.c { d: e }\n rest";
        let all = rules(css);
        let names: Vec<_> = all.iter().map(|r| (r.0.as_str(), r.1)).collect();
        assert_eq!(names, [(".a .b", 0), ("@import url(\"x;}\")", 0), (".c", 0), ("@media print", 0), (".c", 1)]);
        assert_eq!(&css[all[0].2.clone()], "/* é { */ .a  .b { color: red }");
        assert_eq!(body(&css[all[4].2.clone()]), "d: e");
        assert!(rules("é { \"").is_empty() && rules("}\\").len() == 1);
    }
}
