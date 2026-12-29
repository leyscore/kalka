// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The form someone gave a page's file, kept when Kalka writes the page: how it is indented, the quotes, the
//! comments around the layers. Only what the page says otherwise is written anew.
use crate::html::{from, is_kept, is_space, starts_tag, tag_end};
use crate::{Doc, Page};
use std::collections::HashMap;
use std::hash::{DefaultHasher, Hash, Hasher};

/// A page that changed more than this is written whole: to find what stayed would take longer than it helps.
const MOST: usize = 1500;

/// One tag, comment or text of a page, with the blanks before it.
struct Piece<'a> {
    before: &'a str,
    text: &'a str,
    /// What it says, however it is written.
    says: u64,
    /// A comment out of the body, which the document does not hold.
    is_aside: bool,
}

fn pieces<'a>(d: &mut Doc, s: &'a str) -> Vec<Piece<'a>> {
    let b = s.as_bytes();
    let body = s.find("<body").map_or(0, |at| tag_end(s, at));
    let end = s.rfind("</body").unwrap_or(b.len());
    let (mut out, mut i, mut start) = (vec![], 0, 0);
    while i < b.len() {
        let aside = i < body || i >= end;
        let at = i;
        let mut said = String::new();
        let mut is_aside = false;
        if b[i] != b'<' || !starts_tag(b.get(i + 1)) {
            i += 1;
            while i < b.len() && !(b[i] == b'<' && starts_tag(b.get(i + 1))) {
                i += 1
            }
            let raw = &s[at..i];
            // Blanks with a line break are how the file is laid out; others are a space one sees.
            if raw.bytes().all(is_space) && (aside || raw.contains('\n')) {
                continue;
            }
            // The blanks around words that stand on lines of their own are layout too: told apart when it is read again.
            crate::escape_text(&mut said, &crate::decode(&crate::html::collapse(raw)));
        } else if s[i..].starts_with("<!--") {
            i = from(s, "-->", i).map_or(b.len(), |e| e + 3);
            said.push_str(&s[at..i]);
            is_aside = aside
        } else {
            i = (tag_end(s, i) + 1).min(b.len());
            let tag = &s[at..i];
            let name: String = tag[1..].chars().take_while(|c| !c.is_whitespace() && !matches!(c, '>')).collect::<String>().trim_end_matches('/').to_ascii_lowercase();
            if tag.starts_with("<!") || name == "html" {
                // The language of a page is said there, which the document does not know.
                said = format!("<{}", if tag.starts_with("<!") { "!" } else { "html" })
            } else if let Some(ours) = ["charset=", "styles.css", "tokens.css"].into_iter().find(|w| aside && tag.contains(w)) {
                said = format!("<{ours}")
            } else if tag.starts_with("</") || is_kept(&name) {
                said = if tag.starts_with("</") { format!("<{name}") } else { tag.into() }
            } else {
                said = d.tag_as_written(tag)
            }
        }
        let mut h = DefaultHasher::new();
        said.hash(&mut h);
        out.push(Piece { before: &s[start..at], text: &s[at..i], says: h.finish(), is_aside });
        start = i
    }
    out
}

/// Which pieces of the second are pieces of the first too, by their places: the longest run of them in order.
/// `None` when they are too far apart.
fn same(a: &[u64], b: &[u64]) -> Option<Vec<(usize, usize)>> {
    let head = a.iter().zip(b).take_while(|x| x.0 == x.1).count();
    let tail = a[head..].iter().rev().zip(b[head..].iter().rev()).take_while(|x| x.0 == x.1).count();
    let (x, y) = (&a[head..a.len() - tail], &b[head..b.len() - tail]);
    let mut out: Vec<(usize, usize)> = (0..head).map(|i| (i, i)).collect();
    // Myers: how far each diagonal goes with so many changes.
    let (n, m) = (x.len() as i32, y.len() as i32);
    let mid = MOST as i32 + 1;
    let mut far = vec![0i32; 2 * mid as usize + 1];
    let mut steps: Vec<Vec<i32>> = vec![];
    let mut found = n == 0 && m == 0;
    let mut deep = 0;
    while !found && deep < MOST as i32 {
        steps.push(far[(mid - deep - 1) as usize..=(mid + deep + 1) as usize].to_vec());
        for k in (-deep..=deep).step_by(2) {
            let at = |k: i32| far[(mid + k) as usize];
            let mut i = if k == -deep || k != deep && at(k - 1) < at(k + 1) { at(k + 1) } else { at(k - 1) + 1 };
            while i < n && i - k < m && i - k >= 0 && x[i as usize] == y[(i - k) as usize] {
                i += 1
            }
            far[(mid + k) as usize] = i;
            if i >= n && i - k >= m {
                found = true;
                break;
            }
        }
        deep += 1
    }
    if !found {
        return None;
    }
    let mut back = vec![];
    let (mut i, mut j) = (n, m);
    for (deep, far) in steps.iter().enumerate().rev() {
        let deep = deep as i32;
        let at = |k: i32| far[(k + deep + 1) as usize];
        let k = i - j;
        let up = if k == -deep || k != deep && at(k - 1) < at(k + 1) { k + 1 } else { k - 1 };
        let (pi, pj) = if deep == 0 { (0, 0) } else { (at(up), at(up) - up) };
        while i > pi && j > pj {
            i -= 1;
            j -= 1;
            back.push((head + i as usize, head + j as usize))
        }
        (i, j) = (pi, pj)
    }
    out.extend(back.into_iter().rev());
    out.extend((0..tail).map(|t| (a.len() - tail + t, b.len() - tail + t)));
    Some(out)
}

/// The page in `new`, as Kalka writes it, in the form `old` has. `None` when it cannot be said in that form: `new`
/// is right as it is.
pub fn in_form_of(old: &str, new: &str) -> Option<String> {
    let mut d = Doc::new();
    let (a, b) = (pieces(&mut d, old), pieces(&mut d, new));
    let of = |v: &[Piece]| v.iter().map(|p| p.says).collect::<Vec<_>>();
    let pairs = same(&of(&a), &of(&b))?;
    let line = if old.contains("\r\n") { "\r\n" } else { "\n" };
    let level = |s: &str| s.rsplit_once('\n').filter(|_| s.bytes().all(is_space)).map(|x| x.1.len() / 2);
    // How the file indents each level, by what stayed.
    let mut lines: HashMap<usize, &str> = HashMap::new();
    for (i, j) in &pairs {
        if let Some(n) = level(b[*j].before)
            && let Some((_, blank)) = a[*i].before.rsplit_once('\n').filter(|x| x.1.bytes().all(is_space))
        {
            lines.entry(n).or_insert(blank);
        }
    }
    let unit = lines.get(&1).copied().unwrap_or("  ");
    let indent = |s: &str| match level(s) {
        Some(n) => format!("{line}{}", lines.get(&n).map_or_else(|| unit.repeat(n), |b| b.to_string())),
        None => s.to_string(),
    };
    let mut out = String::with_capacity(old.len().max(new.len()));
    let (mut at, mut pairs) = (0, pairs.into_iter().peekable());
    // Comments around the layers stay where they were.
    let asides = |from: usize, to: usize, out: &mut String| {
        for p in a[from..to].iter().filter(|p| p.is_aside) {
            out.push_str(p.before);
            out.push_str(p.text)
        }
    };
    for (j, p) in b.iter().enumerate() {
        if let Some((i, _)) = pairs.next_if(|x| x.1 == j) {
            asides(at, i, &mut out);
            out.push_str(a[i].before);
            out.push_str(a[i].text);
            at = i + 1
        } else {
            out.push_str(&indent(p.before));
            out.push_str(p.text)
        }
    }
    asides(at, a.len(), &mut out);
    let last = a.iter().map(|p| p.before.len() + p.text.len()).sum::<usize>();
    out.push_str(&old[last..]);
    // The form must not change what the page says.
    (read_again(&out)? == read_again(new)?).then_some(out)
}
/// A page read, and written as Kalka does.
fn read_again(html: &str) -> Option<String> {
    let mut d = Doc::new();
    let (body, read) = d.read_page(html);
    d.read_in_page(Page { id: read.id, name: read.title, file: "pages/a.html".into(), body, head: read.head, internal: false });
    (!d.pages().is_empty()).then(|| d.write_page(0))
}

#[cfg(test)]
mod tests {
    use super::*;

    const HAND: &str = "<!DOCTYPE html>\n<html lang=\"fr\">\n<!-- Ours -->\n<head>\n    <meta charset=\"UTF-8\" />\n    <title>Home</title>\n    <link rel='stylesheet' href=\"../design-system/tokens.css\" />\n    <link rel='stylesheet' href=\"../styles.css\" />\n</head>\n\n<!-- The page -->\n<body data-kalka-page='p1'>\n\n    <!-- One screen -->\n    <div data-kalka-id='1:1'\n         style='width: 300px'>\n        <h1 data-kalka-id='1:2'>Hello</h1>\n\n        <p data-kalka-id='1:3'>Two words</p>\n    </div>\n</body>\n</html>\n";

    fn doc() -> Doc {
        let mut d = Doc::new();
        let (body, read) = d.read_page(HAND);
        d.read_in_page(Page { id: read.id, name: read.title, file: "pages/a.html".into(), body, head: read.head, internal: false });
        d.start_history();
        d
    }
    #[test]
    fn a_page_keeps_its_form() {
        let mut d = doc();
        assert_eq!(in_form_of(HAND, &d.write_page(0)).as_deref(), Some(HAND));
        let (h, p) = (d.by_kalka_id("1:2").unwrap(), d.by_kalka_id("1:3").unwrap());
        d.begin("Style");
        d.set_style(h, "color", "red");
        d.commit();
        let once = HAND.replace("<h1 data-kalka-id='1:2'>", "<h1 data-kalka-id=\"1:2\" style=\"color: red\">");
        assert_eq!(in_form_of(HAND, &d.write_page(0)).as_deref(), Some(&*once));
        d.begin("Remove");
        d.remove(p);
        d.commit();
        assert_eq!(in_form_of(&once, &d.write_page(0)).unwrap(), once.replace("\n\n        <p data-kalka-id='1:3'>Two words</p>", ""));
        d.undo();
        d.begin("Add");
        let up = d.by_kalka_id("1:1").unwrap();
        d.read_nodes("<div data-kalka-id=\"1:9\"><b>New</b></div>", up);
        d.commit();
        let more = in_form_of(&once, &d.write_page(0)).unwrap();
        assert_eq!(more, once.replace("Two words</p>\n", "Two words</p>\n        <div data-kalka-id=\"1:9\">\n            <b>New</b>\n        </div>\n").as_str())
    }
    #[test]
    fn what_stays_is_found() {
        for (a, b) in [("abcabba", "cbabac"), ("", "ab"), ("ab", ""), ("abc", "abc"), ("axbxc", "abc"), ("abc", "xaybzc"), ("kitten", "sitting")] {
            let of = |s: &str| s.bytes().map(u64::from).collect::<Vec<_>>();
            let (x, y) = (of(a), of(b));
            let got = same(&x, &y).unwrap();
            assert!(got.iter().all(|(i, j)| x[*i] == y[*j]) && got.windows(2).all(|w| w[0].0 < w[1].0 && w[0].1 < w[1].1), "{a} {b} {got:?}");
            // As many as there can be.
            let mut t = vec![vec![0; y.len() + 1]; x.len() + 1];
            for i in 0..x.len() {
                for j in 0..y.len() {
                    t[i + 1][j + 1] = if x[i] == y[j] { t[i][j] + 1 } else { t[i][j + 1].max(t[i + 1][j]) }
                }
            }
            assert_eq!(got.len(), t[x.len()][y.len()], "{a} {b}")
        }
    }
}
