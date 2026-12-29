// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The order in which the words of a text are read. What edits them and what draws them have a tree each,
//! and have to count the same characters.

/// What a node of a text is, for who counts its characters.
#[derive(Clone, PartialEq, Debug)]
pub enum Word {
    Text(String),
    /// One character that ends a line: a `<br>`, or a paragraph or an item after the first.
    Break,
    /// It counts for nothing, but has a place.
    Nothing,
}
pub trait WordTree {
    type Node: Copy;
    fn tag(&self, n: Self::Node) -> &str;
    /// The words of a node that is only words.
    fn text(&self, n: Self::Node) -> Option<String>;
    fn kids(&self, n: Self::Node) -> Vec<Self::Node>;
}

/// Goes through a text in the order it is read.
pub fn read_words<T: WordTree>(t: &T, top: T::Node, tell: &mut dyn FnMut(T::Node, Word)) {
    tell(top, Word::Nothing);
    // The words along a path are deeper in a drawing.
    let kid = |up: T::Node, tag: &str| t.kids(up).into_iter().find(|k| t.tag(*k).eq_ignore_ascii_case(tag));
    let along = if t.tag(top) == "svg" { kid(top, "text").and_then(|w| kid(w, "textpath")) } else { None };
    read_in(t, along.unwrap_or(top), &mut true, tell)
}
fn read_in<T: WordTree>(t: &T, up: T::Node, first: &mut bool, tell: &mut dyn FnMut(T::Node, Word)) {
    let kids = t.kids(up);
    let is_blank = |n: T::Node| t.text(n).is_some_and(|w| w.trim().is_empty());
    let is_list = |n: T::Node| matches!(t.tag(n), "ul" | "ol");
    let holds_rows = kids.iter().any(|k| matches!(t.tag(*k), "p" | "ul" | "ol" | "li"));
    for k in kids.iter().copied() {
        if let Some(w) = t.text(k) {
            // Blanks between paragraphs are not shown.
            tell(k, if holds_rows && w.trim().is_empty() { Word::Nothing } else { Word::Text(w) });
            continue;
        }
        match t.tag(k) {
            // Alone in a paragraph, it only keeps it open.
            "br" => {
                let alone = matches!(t.tag(up), "p" | "li") && kids.iter().all(|o| t.tag(*o) == "br" || is_list(*o) || is_blank(*o)) && kids.iter().filter(|o| t.tag(**o) == "br").count() == 1;
                tell(k, if alone && !*first { Word::Nothing } else { Word::Break })
            }
            "p" | "li" => {
                let inner = t.kids(k);
                // An item may only hold a deeper list.
                let only_lists = inner.iter().any(|o| is_list(*o)) && inner.iter().all(|o| is_list(*o) || is_blank(*o));
                tell(k, if only_lists || *first { Word::Nothing } else { Word::Break });
                *first &= only_lists;
                read_in(t, k, first, tell)
            }
            _ => {
                tell(k, Word::Nothing);
                read_in(t, k, first, tell)
            }
        }
    }
}
