// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the scripts of a page put in it: a page of Astro can leave an element empty, and fill it once it is in a browser.
//! It is shown as it is, and nothing of it can be changed: no file has it.
use crate::tree::Tree;
use std::ops::Range;

/// Elements that say something else than what they hold, or that are empty for good.
const LEFT: [&str; 16] = ["script", "style", "template", "noscript", "iframe", "object", "textarea", "select", "video", "audio", "canvas", "svg", "head", "title", "br", "img"];

/// Whether scripts of the site itself run in this page.
pub fn has_scripts(html: &str) -> bool {
    let t = Tree::read(html);
    (1..t.all.len()).filter(|n| t.all[*n].tag == "script").any(|n| {
        let kind = t.attr(n, "type").unwrap_or_default();
        let runs = kind.is_empty() || kind == "module" || kind.ends_with("javascript");
        // These are those of the tool that serves it.
        let of = t.attr(n, "src").unwrap_or_default();
        runs && !["/@vite/", "/@id/"].iter().any(|s| of.starts_with(s)) && !of.contains("dev-toolbar") && (!of.is_empty() || !html[t.all[n].inner.clone()].trim().is_empty())
    })
}
/// Whether an element of it holds nothing yet.
pub fn has_empty(html: &str) -> bool {
    let t = Tree::read(html);
    (1..t.all.len()).any(|n| empty(&t, n))
}
fn empty(t: &Tree, n: usize) -> bool {
    let e = &t.all[n];
    e.below.is_empty() && !LEFT.contains(&e.tag.as_str()) && e.inner.end < e.end && bare(&t.html[e.inner.clone()])
}
/// Nothing but room and comments.
fn bare(mut s: &str) -> bool {
    loop {
        s = s.trim_start();
        match s.strip_prefix("<!--") {
            Some(r) => s = r.find("-->").map_or("", |i| &r[i + 3..]),
            None => return s.is_empty(),
        }
    }
}

/// The page with what its scripts put in its empty elements, as `drawn`, the page of a browser, has them.
pub fn filled(html: &str, drawn: &str) -> String {
    let (t, d) = (Tree::read(html), Tree::read(drawn));
    let mut all = vec![];
    below(&t, &d, 0, 0, 0, &mut all);
    if all.is_empty() {
        return html.into();
    }
    super::files::spliced(html, all).unwrap_or(html.into())
}
/// Whether something was put in it.
fn below(t: &Tree, d: &Tree, n: usize, m: usize, deep: usize, out: &mut Vec<(Range<usize>, String)>) -> bool {
    let (mut from, mut any) = (0, false);
    if deep > 400 {
        return false;
    }
    for &c in &t.all[n].below {
        // Both are in the same order; scripts add elements of their own between them.
        let others = &d.all[m].below;
        let Some(i) = (from..others.len()).find(|i| same(t, d, c, others[*i])) else { continue };
        let o = others[i];
        from = i + 1;
        if LEFT.contains(&t.all[c].tag.as_str()) {
            continue;
        }
        let came = if empty(t, c) {
            let new = &d.html[d.all[o].inner.clone()];
            let came = !bare(new);
            if came {
                out.push((t.all[c].inner.clone(), new.into()))
            }
            came
        } else {
            below(t, d, c, o, deep + 1, out)
        };
        if came {
            measures(t, d, c, o, out)
        }
        any |= came
    }
    any
}
fn same(t: &Tree, d: &Tree, n: usize, m: usize) -> bool {
    let classes = |t: &Tree, n| t.attr(n, "class").unwrap_or_default().split_whitespace().map(String::from).collect::<Vec<_>>();
    if t.all[n].tag != d.all[m].tag || t.attr(n, "id") != d.attr(m, "id") {
        return false;
    }
    let has = classes(d, m);
    classes(t, n).iter().take(1).all(|c| has.contains(c))
}
/// What it holds can be as large as a script has measured, which it says in variables on what is around.
fn measures(t: &Tree, d: &Tree, n: usize, m: usize, out: &mut Vec<(Range<usize>, String)>) {
    let was = t.attr(n, "style").unwrap_or_default();
    let has = |name: &str| was.split(';').any(|p| p.split(':').next().is_some_and(|k| k.trim() == name));
    let now = d.attr(m, "style").unwrap_or_default();
    // A value with one of these is no measure.
    let new: Vec<&str> = now.split(';').map(str::trim).filter(|p| p.starts_with("--") && !p.contains(['"', '<', '>', '&', '\''])).filter(|p| p.split_once(':').is_some_and(|(k, _)| !has(k.trim()))).collect();
    if new.is_empty() {
        return;
    }
    let open = t.all[n].open.clone();
    let words = &t.html[open.clone()];
    let new = new.join("; ");
    let edit = match words.find(" style=\"") {
        Some(i) => (open.start + i + 8, format!("{new}; ")),
        None if t.attr(n, "style").is_some() => return,
        None => (open.start + 1 + t.all[n].tag.len(), format!(" style=\"{new}\"")),
    };
    out.push((edit.0..edit.0, edit.1))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_scripts_put_in_a_page() {
        let html = "<html><head><script type=\"module\" src=\"/@vite/client\"></script></head><body><article class=\"card one\" style=\"--w: 700\" data-at=\"1\"><div class=\"in\"><div data-panel=\"a\"></div><p>Said</p><i class=\"dot\"></i></div></article><ul><!-- none --></ul><p hidden></p></body></html>";
        assert!(!has_scripts(html) && has_empty(html));
        assert!(has_scripts(&html.replace("/@vite/client", "/src/a.ts")) && has_scripts("<p>a</p><script>go()</script>") && !has_scripts("<script type=\"application/ld+json\">{}</script>"));
        let drawn = "<html><head></head><body><div class=\"extra\">x</div><article class=\"card one is-in\" style=\"--w: 700; --z: 0.8; opacity: 0\"><div class=\"in\"><div data-panel=\"a\"><b>Hello</b></div><p>Else</p><i class=\"dot\"></i></div></article><ul><li>1</li></ul><p hidden></p></body></html>";
        let whole = filled(html, drawn);
        assert!(whole.contains("<div data-panel=\"a\"><b>Hello</b></div><p>Said</p><i class=\"dot\"></i>"), "{whole}");
        assert!(whole.contains("style=\"--z: 0.8; --w: 700\" data-at=\"1\"") && whole.contains("<ul><li>1</li></ul><p hidden></p>"), "{whole}");
        assert!(!whole.contains("extra") && !whole.contains("opacity") && !whole.contains("is-in"));
        assert_eq!(filled(html, "<html><body></body></html>"), html);
    }
}
