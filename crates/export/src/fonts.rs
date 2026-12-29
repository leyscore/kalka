// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The fonts of a site: Inter, which the canvas draws with where nobody chose one, goes with it. One whose file the
//! document does not have cannot, and is said: where a computer lacks it, Inter takes its place.
use crate::File;
use crate::sheet::{self, Item};
use crate::tree::{Node, Say};
use kalka_doc::decls;
use kalka_style::letters::unquoted;
use kalka_style::value;
use std::collections::HashSet;

/// Inter cut as pages load it: only the parts whose characters they show. Made from `crates/canvas/fonts/inter.ttf`.
const INTER: [(&str, &[u8], &str); 6] = [
    ("latin-ext", include_bytes!("../fonts/inter-latin-ext.woff2"), "U+0100-0130, U+0132-0151, U+0154-02BA, U+02BD-02C5, U+02C7-02D9, U+02DB, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF"),
    ("vietnamese", include_bytes!("../fonts/inter-vietnamese.woff2"), "U+0102-0103, U+0110-0111, U+0128-0129, U+0168-0169, U+01A0-01A1, U+01AF-01B0, U+0300-0301, U+0303, U+0309, U+0323, U+1EA0-1EF9, U+20AB"),
    ("greek", include_bytes!("../fonts/inter-greek.woff2"), "U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF, U+1F00-1FFF"),
    ("cyrillic", include_bytes!("../fonts/inter-cyrillic.woff2"), "U+0400-052F, U+1C80-1C8A, U+20B4, U+2116, U+2DE0-2DFF, U+A640-A69F, U+FE2E-FE2F"),
    ("symbols", include_bytes!("../fonts/inter-symbols.woff2"), "U+2070-209F, U+2100-2112, U+2114-2115, U+2117-2121, U+2123-218F, U+2190, U+2192, U+2194-2211, U+2213-2214, U+2216-2BFF"),
    ("latin", include_bytes!("../fonts/inter-latin.woff2"), "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD"),
];
const LICENCE: &[u8] = include_bytes!("../fonts/inter.LICENSE");

/// Families nobody misses: each computer has them, or one drawn to stand for them. The generic ones are no file.
fn is_everywhere(family: &str) -> bool {
    matches!(
        family,
        "serif" | "sans-serif" | "monospace" | "cursive" | "fantasy" | "math" | "emoji" | "system-ui" | "-apple-system" | "blinkmacsystemfont" | "inherit" | "initial" | "unset" | "revert" | "arial" | "helvetica" | "times" | "times new roman" | "georgia" | "verdana" | "courier" | "courier new" | "tahoma" | "trebuchet ms"
    ) || family.starts_with("ui-")
}
/// Gives each list of families of some CSS to `f`, which may say another. `also`: the variables that hold one.
fn each_stack(css: &str, also: &HashSet<String>, f: &mut dyn FnMut(&str) -> Option<String>) -> String {
    let mut out = String::with_capacity(css.len());
    let mut at = 0;
    while let Some(colon) = css[at..].find(':').map(|i| at + i) {
        let before = css[at..colon].trim_end();
        let word = before.len() - before.chars().rev().take_while(|c| c.is_alphanumeric() || matches!(c, '-' | '_')).map(char::len_utf8).sum::<usize>();
        let name = &before[word..];
        out.push_str(&css[at..=colon]);
        at = colon + 1;
        if name != "font-family" && !also.contains(name) {
            continue;
        }
        let mut quote = None;
        let end = css[at..].find(|c: char| {
            match quote {
                Some(q) if c == q => quote = None,
                None if matches!(c, '"' | '\'') => quote = Some(c),
                _ => {}
            }
            quote.is_none() && matches!(c, ';' | '}')
        });
        let end = end.map_or(css.len(), |i| at + i);
        let said = css[at..end].trim();
        match f(said) {
            Some(new) if !said.is_empty() => out.push_str(&css[at..end].replacen(said, &new, 1)),
            _ => out.push_str(&css[at..end]),
        }
        at = end
    }
    out + &css[at..]
}
/// The same for all the CSS some markup has.
fn each_stack_in(n: &mut Node, also: &HashSet<String>, f: &mut dyn FnMut(&str) -> Option<String>) {
    match n {
        Node::Raw(s) if s.starts_with("<style") => *s = each_stack(s, also, f),
        Node::Tag(t) => {
            for (_, v) in t.attrs.iter_mut().filter(|a| a.0 == "style") {
                if let Say::Is(s) = v {
                    *s = each_stack(s, also, f)
                }
            }
            t.kids.iter_mut().for_each(|k| each_stack_in(k, also, f))
        }
        _ => {}
    }
}
fn families(stack: &str) -> Vec<String> {
    value::list(stack.trim_end_matches("!important")).map(unquoted).filter(|f| !f.is_empty()).collect()
}

/// What a site has of its fonts.
pub(crate) struct Fonts {
    /// The `@font-face` rules.
    pub css: String,
    pub files: Vec<File>,
    /// The families it asks for and does not bring.
    pub absent: Vec<String>,
}
/// Completes `brought`, the `@font-face` rules of the document's own files. Lists of families that lead to nothing the
/// site brings are given Inter. `head`: what the pages load from elsewhere. `plain`: some text has no family.
pub(crate) fn complete(brought: String, css: &mut String, bodies: &mut [Node], head: &str, plain: bool) -> Fonts {
    let mut there: HashSet<String> = HashSet::from(["inter".into()]);
    for i in sheet::read(&brought).iter().chain(&sheet::read(css)) {
        if let Item::At { head, body } = i
            && head == "@font-face"
        {
            there.extend(decls(body).filter(|d| d.0 == "font-family").map(|d| unquoted(d.1).to_lowercase()))
        }
    }
    let own_inter = sheet::read(&brought).iter().any(|i| matches!(i, Item::At { body, .. } if decls(body).any(|d| d.0 == "font-family" && unquoted(d.1).eq_ignore_ascii_case("inter"))));
    let linked = head.to_lowercase().replace("%20", "+");
    let is_there = |f: &str| {
        let low = f.to_lowercase();
        there.contains(&low) || linked.contains(&format!("family={}", low.replace(' ', "+")))
    };
    // A list can be in a variable.
    let mut held: HashSet<String> = HashSet::new();
    let mut note = |s: &str| {
        held.extend(s.split("var(").skip(1).filter_map(|v| v.split([',', ')']).next()).map(|v| v.trim().to_string()));
        None
    };
    each_stack(css, &HashSet::new(), &mut note);
    bodies.iter_mut().for_each(|b| each_stack_in(b, &HashSet::new(), &mut note));
    let mut absent: Vec<String> = vec![];
    let mut uses = plain;
    let mut one = |s: &str| {
        let all = families(s);
        uses |= all.iter().any(|f| f.eq_ignore_ascii_case("inter"));
        let first = all.first().filter(|f| !f.starts_with("var(") && !is_everywhere(&f.to_lowercase()) && !is_there(f))?;
        if !absent.iter().any(|a| a.eq_ignore_ascii_case(first)) {
            absent.push(first.clone())
        }
        // Letters of another kind are better taken from the computer's own.
        let last = all.last().map(|f| f.to_lowercase()).unwrap_or_default();
        if all.iter().any(|f| is_there(f) || f.starts_with("var(")) || matches!(&*last, "serif" | "monospace" | "ui-monospace" | "ui-serif" | "cursive" | "fantasy" | "emoji" | "math") {
            return None;
        }
        uses = true;
        let (said, strong) = s.strip_suffix("!important").map_or((s, ""), |s| (s.trim_end(), " !important"));
        let mut list: Vec<&str> = value::list(said).collect();
        let at = if is_everywhere(&last) && list.len() > 1 { list.len() - 1 } else { list.len() };
        list.insert(at, "Inter");
        Some(list.into_iter().map(str::trim).collect::<Vec<_>>().join(", ") + strong)
    };
    *css = each_stack(css, &held, &mut one);
    bodies.iter_mut().for_each(|b| each_stack_in(b, &held, &mut one));
    absent.sort();
    let mut out = Fonts { css: brought, files: vec![], absent };
    if uses && !own_inter {
        for (part, bytes, range) in INTER {
            out.css.push_str(&format!("@font-face {{\n  font-family: \"Inter\";\n  src: url('/fonts/inter-{part}.woff2') format(\"woff2\");\n  font-weight: 100 900;\n  font-style: normal;\n  font-display: swap;\n  unicode-range: {range};\n}}\n"));
            out.files.push(File { path: format!("fonts/inter-{part}.woff2"), bytes: bytes.to_vec() })
        }
        out.files.push(File { path: "fonts/inter-LICENSE.txt".into(), bytes: LICENCE.to_vec() })
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const FACE: &str = "@font-face {\n  font-family: \"Geist\";\n  src: url('/fonts/geist.woff2');\n}\n";

    #[test]
    fn a_font_the_document_lacks_is_said_and_replaced() {
        let mut css = ".a { font-family: \"Segoe WP\", \"Segoe UI\", sans-serif; }\n.b { font-family: Geist, sans-serif; }\n.c { font-family: var(--own); }\n.d { font-family: \"Neue X\"!important }\n.e { font-family: 'Old; Style', serif }\n.f { font-family: Arial, sans-serif }\n:root { --own: Avenir, Geist; --gap: 4px }".to_string();
        let f = complete(FACE.into(), &mut css, &mut [], "", false);
        assert_eq!(f.absent, ["Avenir", "Neue X", "Old; Style", "Segoe WP"]);
        assert_eq!(css, ".a { font-family: \"Segoe WP\", \"Segoe UI\", Inter, sans-serif; }\n.b { font-family: Geist, sans-serif; }\n.c { font-family: var(--own); }\n.d { font-family: \"Neue X\", Inter !important }\n.e { font-family: 'Old; Style', serif }\n.f { font-family: Arial, sans-serif }\n:root { --own: Avenir, Geist; --gap: 4px }");
        assert!(f.css.starts_with(FACE) && f.css.matches("\"Inter\"").count() == 6);
        assert!(f.files.iter().any(|f| f.path == "fonts/inter-latin.woff2") && f.files.iter().any(|f| f.path == "fonts/inter-LICENSE.txt"));
    }
    #[test]
    fn inter_goes_only_where_it_is_asked_for() {
        let mut css = ".b { font-family: Geist }\n.c { font-family: Roboto Flex, sans-serif }".to_string();
        let linked = "<link href=\"https://fonts.googleapis.com/css2?family=Roboto+Flex:wght@400\">";
        let f = complete(FACE.into(), &mut css, &mut [], linked, false);
        assert!(f.css == FACE && f.files.is_empty() && f.absent.is_empty(), "{} {:?}", f.css, f.absent);
        assert_eq!(complete(FACE.into(), &mut css, &mut [], linked, true).files.len(), 7);
        // The document has its own.
        let own = FACE.replace("Geist", "Inter");
        assert_eq!(complete(own.clone(), &mut ".a { font-family: Inter }".into(), &mut [], "", true).css, own)
    }
}
