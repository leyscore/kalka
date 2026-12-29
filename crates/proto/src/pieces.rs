// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A text whose words or letters move one after the other.
//!
//! The document keeps the text whole: the layer has its animation, and an attribute says that its pieces play it in
//! turn. An app that does not know the attribute plays it on the whole text. A page is cut when it is made to be
//! played, never in the file.
use crate::keys::Moves;
use crate::motion::Preset;
use crate::words;
use kalka_doc::name::{self, Name};
use kalka_doc::{Doc, Id, Kind};
use kalka_style::value;
use std::sync::LazyLock;
use unicode_segmentation::UnicodeSegmentation;

words! {
    By {
        Word "word" "Word by word",
        Letter "letter" "Letter by letter",
    }
}
/// How a text is cut, and how much later each piece starts than the one before, in milliseconds.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Pieces {
    pub by: By,
    pub step: u32,
}
static ATTR: LazyLock<Name> = LazyLock::new(|| Name::of("data-kalka-pieces"));
/// The element around a piece: no rule of a page is for it.
pub const TAG: &str = "kalka-piece";
/// In more pieces than that a text plays whole: each has a picture of its own.
pub const MOST: usize = 400;
pub const LONGEST: u32 = 2000;

impl Pieces {
    pub fn new(by: By) -> Pieces {
        Pieces { by, step: if by == By::Word { 80 } else { 30 } }
    }
}
pub fn read(d: &Doc, id: Id) -> Option<Pieces> {
    let (by, step) = d.attr(id, *ATTR).split_once(' ')?;
    Some(Pieces { by: By::of(by)?, step: step.parse::<u32>().ok()?.min(LONGEST) })
}
pub fn write(d: &mut Doc, id: Id, p: Option<Pieces>) {
    match p {
        Some(p) => d.set_attr(id, *ATTR, &format!("{} {}", p.by.word(), p.step.min(LONGEST))),
        None => d.remove_attr(id, *ATTR),
    }
}
/// A text can be cut. One painted with a gradient cannot: what is behind its words is of the whole.
pub fn can_be(d: &Doc, id: Id) -> bool {
    d.is_text_layer(id) && !d.node(id).tag().eq_ignore_ascii_case("svg") && !d.attr(id, name::STYLE).contains("background-clip")
}
/// The pieces of a layer that play these moves in turn.
pub fn playing(d: &Doc, id: Id, moves: &Moves) -> Option<Pieces> {
    let whole = matches!(moves.preset(), Some(Preset::Cascade | Preset::Parallax | Preset::Marquee));
    read(d, id).filter(|_| !whole && can_be(d, id))
}
/// How much later the last piece of a layer ends than the first.
pub fn tail(d: &Doc, id: Id) -> u32 {
    let Some(p) = read(d, id).filter(|_| can_be(d, id)) else { return 0 };
    // Each stretch of words by itself, as they are cut: what is between two, a new line say, parts them too.
    let n: usize = d.walk(id).filter(|i| d.node(*i).kind() == Kind::Text).map(|i| count(d.node(i).text(), p.by)).sum();
    if n > MOST { 0 } else { n.saturating_sub(1) as u32 * p.step }
}
fn count(text: &str, by: By) -> usize {
    match by {
        By::Word => text.split_whitespace().count(),
        By::Letter => text.graphemes(true).filter(|g| !g.trim().is_empty()).count(),
    }
}

/// What a page has each piece play: the animation of its text, later by `--n` steps.
pub fn late(animation: &str, step: u32) -> String {
    let is_time = |w: &str| matches!(value::number(w), Some((_, "ms" | "s")));
    let one = |a: &str| {
        let mut words: Vec<&str> = value::words(a).collect();
        let times: Vec<usize> = (0..words.len()).filter(|i| is_time(words[*i])).collect();
        let rest = |i: usize| times.get(i).map_or("0ms", |t| words[*t]);
        let delay = format!("calc({} + var(--n) * {step}ms)", rest(1));
        match times.get(1) {
            Some(t) => words[*t] = &delay,
            None => words.push(&delay),
        }
        words.join(" ")
    };
    value::list(animation).map(one).collect::<Vec<_>>().join(", ")
}

/// The inside of a text, with each of its pieces in an element, and how many there are. `open` gives the attributes of
/// each. `None` when there are none, or too many.
pub fn cut(html: &str, by: By, mut open: impl FnMut(usize) -> String) -> Option<(String, usize)> {
    // The place of a letter in the line, its spaces, its underline and its first indent are those of the text.
    const STYLE: &str = "display:inline-block;text-indent:0;text-decoration:inherit";
    let mut out = String::with_capacity(html.len() * 2);
    let (mut n, mut rest) = (0, html);
    while !rest.is_empty() {
        if rest.starts_with('<') {
            let end = tag_end(rest);
            out.push_str(&rest[..end]);
            rest = &rest[end..];
            continue;
        }
        let text = &rest[..rest.find('<').unwrap_or(rest.len())];
        rest = &rest[text.len()..];
        for word in text.split_inclusive(char::is_whitespace) {
            let bare = word.trim_end();
            if bare.is_empty() {
                out.push_str(word);
                continue;
            }
            let mut piece = |out: &mut String, s: &str| {
                out.push_str(&format!("<{TAG} style=\"{STYLE}\" {}>{s}</{TAG}>", open(n)));
                n += 1
            };
            match by {
                By::Word => piece(&mut out, bare),
                By::Letter => {
                    // A word does not break between its letters.
                    out.push_str(&format!("<{TAG} style=\"{STYLE};white-space:nowrap\">"));
                    letters(bare).for_each(|l| piece(&mut out, l));
                    out.push_str(&format!("</{TAG}>"))
                }
            }
            out.push_str(&word[bare.len()..]);
            if n > MOST {
                return None;
            }
        }
    }
    (n > 0).then_some((out, n))
}
/// What a reader takes for a letter; a letter written by its name in HTML is one.
pub fn letters(s: &str) -> impl Iterator<Item = &str> {
    let mut rest = s;
    std::iter::from_fn(move || {
        let named = rest.strip_prefix('&').and_then(|r| r.find(';')).filter(|n| *n <= 10).map(|n| n + 2);
        let end = named.or_else(|| rest.graphemes(true).next().map(str::len))?;
        let (one, left) = rest.split_at(end);
        rest = left;
        Some(one)
    })
}
/// Past the end of the tag or the comment that begins there.
fn tag_end(s: &str) -> usize {
    if s.starts_with("<!--") {
        return s.find("-->").map_or(s.len(), |i| i + 3);
    }
    let mut quote = None;
    for (i, b) in s.bytes().enumerate() {
        match (quote, b) {
            (None, b'"' | b'\'') => quote = Some(b),
            (Some(q), b) if q == b => quote = None,
            (None, b'>') => return i + 1,
            _ => {}
        }
    }
    s.len()
}
/// The inside of the element a page marks with an attribute, `data-n=12`.
pub fn inside(html: &str, mark: &str) -> Option<std::ops::Range<usize>> {
    let from = html[..html.match_indices(mark).find(|(i, _)| html[..*i].ends_with(' ') && html[i + mark.len()..].starts_with([' ', '>']))?.0].rfind('<')?;
    let start = from + tag_end(&html[from..]);
    let (mut at, mut deep) = (start, 0);
    while let Some(i) = html[at..].find('<').map(|i| at + i) {
        let tag = &html[i..i + tag_end(&html[i..])];
        let name = tag[1..].split(|c: char| c.is_whitespace() || c == '>' || c == '/').next().unwrap_or("");
        if tag.starts_with("</") {
            if deep == 0 {
                return Some(start..i);
            }
            deep -= 1
        } else if !tag.starts_with("<!") && !tag.ends_with("/>") && !kalka_doc::is_void(name) {
            deep += 1
        }
        at = i + tag.len()
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bare(html: &str, by: By) -> Option<(String, usize)> {
        let style = " style=\"display:inline-block;text-indent:0;text-decoration:inherit\"";
        cut(html, by, |i| format!("n{i}")).map(|(s, n)| (s.replace(style, "").replace(TAG, "p"), n))
    }
    #[test]
    fn a_text_is_cut_in_words() {
        assert_eq!(bare("Hello  <b title=\"a > b\">big</b> world", By::Word), Some(("<p n0>Hello</p>  <b title=\"a > b\"><p n1>big</p></b> <p n2>world</p>".into(), 3)));
        assert_eq!(bare(" <br> ", By::Word), None)
    }
    #[test]
    fn a_letter_is_what_is_read_as_one() {
        let n = |s| bare(s, By::Letter).unwrap().1;
        assert_eq!((n("ab c"), n("a&amp;b"), n("e\u{301}t"), n("👨‍👩‍👧!")), (3, 3, 2, 2));
        assert_eq!((n("&"), n("a & b;")), (1, 4));
        assert_eq!(bare(&"a".repeat(MOST + 1), By::Letter), None)
    }
    #[test]
    fn the_inside_of_a_layer_is_found() {
        let page = r#"<div data-n=1><p title="1 > 0" data-n=12>One<br><span>two</span></p><p data-n=2 class="a">x</p></div>"#;
        assert_eq!(inside(page, "data-n=12").map(|r| &page[r]), Some("One<br><span>two</span>"));
        assert_eq!(inside(page, "data-n=2").map(|r| &page[r]), Some("x"));
        assert_eq!(inside(page, "data-n=3"), None);
        assert_eq!(inside("<p data-n=4>never shut", "data-n=4"), None)
    }
    /// The time it takes is the one of as many pieces as it is cut in.
    #[test]
    fn a_new_line_parts_two_words() {
        let words = "The stone<br>is loud<br>tonight, <b>an</b>d so on";
        let mut d = Doc::new();
        let (body, _) = d.read_page(&format!("<body><p style=\"left:0\">{words}</p></body>"));
        let id = d.walk(body).find(|i| d.is_text_layer(*i)).unwrap();
        d.begin("x");
        for by in [By::Word, By::Letter] {
            write(&mut d, id, Some(Pieces { by, step: 10 }));
            assert_eq!(tail(&d, id) as usize / 10 + 1, bare(words, by).unwrap().1)
        }
    }
    #[test]
    fn what_a_file_says_is_read_back() {
        let mut d = Doc::new();
        let (body, _) = d.read_page("<body><p style=\"left:0\">Hello big world</p></body>");
        let id = d.walk(body).find(|i| d.is_text_layer(*i)).unwrap();
        d.begin("x");
        for p in [Some(Pieces { by: By::Letter, step: 40 }), Some(Pieces::new(By::Word)), None] {
            write(&mut d, id, p);
            assert_eq!(read(&d, id), p)
        }
        write(&mut d, id, Some(Pieces { by: By::Word, step: 100 }));
        assert_eq!(tail(&d, id), 200);
        d.set_attr(id, *ATTR, "word x");
        assert_eq!((read(&d, id), tail(&d, id)), (None, 0))
    }
}
