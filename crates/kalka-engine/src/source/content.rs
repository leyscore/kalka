//! What an element holds: its words changed where they stand, markup among them kept, or all of
//! it written again.

use std::ops::Range;

use super::edit::{escape_text, escape_value, Splice};
use super::{NodeKind, Refusal, Source};

/// A character a reader sees, with where it is written.
#[derive(Debug, Clone)]
struct Seen {
    character: char,
    /// Index into `Source::nodes`: the run of text, or the `<br>`.
    node: usize,
    /// Where in the run's text, character references resolved; none for a `<br>`.
    range: Option<Range<usize>>,
}

/// A space that does not collapse is a space to who reads it.
fn plain(character: char) -> char {
    if character == '\u{a0}' {
        ' '
    } else {
        character
    }
}

fn collapses(character: char) -> bool {
    matches!(character, ' ' | '\t' | '\n' | '\r')
}

/// What to write in a run of text: the bytes to take out, then the text to put where they were.
struct Rewrite {
    node: u32,
    range: Range<usize>,
    with: String,
}

/// A property some letters of an element take.
pub struct LetterStyle<'a> {
    pub name: &'a str,
    pub value: &'a str,
    /// Whether this is what the element itself has, so the letters need not say it.
    pub own: bool,
}

impl Source {
    /// Changes the words of an element from `was` to `now` as a person typing would: only the
    /// characters that differ, in the piece of text they are in. Refused when the element does
    /// not say `was`, or when a line break comes or goes.
    pub fn retype(&mut self, id: u32, was: &str, now: &str) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        if was == now {
            return Ok(());
        }
        let was: Vec<char> = was.chars().map(plain).collect();
        let seen = self.seen_as(index, &was)?;
        if seen.is_empty() {
            return self.set_content(id, &escape_text(now));
        }
        let rewrites = self.rewrites(&seen[..was.len()], &was, now)?;
        let mut next = self.clone();
        for rewrite in rewrites {
            next.rewrite(id, &rewrite)?;
        }
        *self = next;
        Ok(())
    }

    /// Writes `html` in place of everything an element holds.
    pub fn set_content(&mut self, id: u32, html: &str) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let node = &self.nodes[index];
        let NodeKind::Element { open, close, .. } = &node.kind else {
            return Err(Refusal::NotFound);
        };
        let (Some(open), Some(range)) = (open, &node.range) else {
            return Err(Refusal::NotWritten);
        };
        let end = close.as_ref().map_or(range.end, |close| close.start);
        // A shadow root is written in the element, yet is none of the content a page puts in it.
        let shadow: String = node
            .children
            .iter()
            .filter(|&&child| self.is_shadow_root(child))
            .filter_map(|&child| self.nodes[child].range.clone())
            .map(|range| &self.text[range])
            .collect();
        let html = shadow + html;
        let held: Vec<u32> = node
            .children
            .iter()
            .map(|&child| self.nodes[child].id)
            .collect();
        let splice = Splice {
            range: open.end..end,
            // The element ends where it did, past what it now holds: nothing in it closes it early.
            with: html.clone(),
        };
        let ends = range.end - (end - open.end) + html.len();
        self.change(splice, &held, |next| {
            next.index_of(id)
                .and_then(|index| next.nodes[index].range.as_ref())
                .is_some_and(|range| range.end == ends)
        })
    }

    fn is_shadow_root(&self, index: usize) -> bool {
        matches!(&self.nodes[index].kind, NodeKind::Element { name, attributes, .. }
            if name == "template" && attributes.iter().any(|(name, _)| name == "shadowrootmode"))
    }

    /// Gives the letters of an element from one place in its words, `was`, to another a style,
    /// in a `<span>` of their own around each piece of text.
    pub fn dress(
        &mut self,
        id: u32,
        was: &str,
        letters: Range<usize>,
        styles: &[LetterStyle],
    ) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let was: Vec<char> = was.chars().map(plain).collect();
        let seen = self.seen_as(index, &was)?;
        let mut pieces: Vec<(u32, Range<usize>)> = Vec::new();
        for seen in seen.get(letters).ok_or(Refusal::NotFound)? {
            let Some(range) = &seen.range else { continue };
            let node = self.nodes[seen.node].id;
            match pieces.last_mut() {
                Some((last, place)) if *last == node => place.end = range.end,
                _ => pieces.push((node, range.clone())),
            }
        }
        let mut next = self.clone();
        for (node, range) in pieces {
            next.dress_piece(id, node, range, styles)?;
        }
        *self = next;
        Ok(())
    }

    fn dress_piece(
        &mut self,
        within: u32,
        node: u32,
        range: Range<usize>,
        styles: &[LetterStyle],
    ) -> Result<(), Refusal> {
        let index = self.index_of(node).ok_or(Refusal::Misread)?;
        let NodeKind::Text(text) = &self.nodes[index].kind else {
            return Err(Refusal::NotFound);
        };
        let parent = self.nodes[index].parent.ok_or(Refusal::Misread)?;
        if range == (0..text.len()) && self.is_letter_span(parent) {
            return self.dress_span(within, parent, styles);
        }
        // A line drawn under or through the words around goes on under these.
        if styles
            .iter()
            .any(|style| style.name == "text-decoration-line" && style.value == "none")
        {
            return Err(Refusal::Misread);
        }
        let css: Vec<String> = styles
            .iter()
            .map(|style| format!("{}: {}", style.name, style.value))
            .collect();
        let with = format!(
            "{}<span style=\"{}\">{}</span>{}",
            escape_text(&text[..range.start]),
            escape_value(&css.join("; "), '"'),
            escape_text(&text[range.clone()]),
            escape_text(&text[range.end..]),
        );
        let range = self.nodes[index].range.clone().ok_or(Refusal::NotWritten)?;
        let elements = self.elements();
        self.change(Splice { range, with }, &[node], |next| {
            next.elements() == elements + 1
        })
    }

    /// Puts a run of text, without the white space around it, in a `<span>` that can be styled.
    pub fn wrap(&mut self, id: u32) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let node = &self.nodes[index];
        let NodeKind::Text(_) = node.kind else {
            return Err(Refusal::NotFound);
        };
        let range = node.range.clone().ok_or(Refusal::NotWritten)?;
        let text = self.text[range.clone()].trim_ascii();
        let start = range.start + self.text[range].find(text).unwrap_or(0);
        let splice = Splice {
            range: start..start + text.len(),
            with: format!("<span>{text}</span>"),
        };
        let elements = self.elements();
        self.change(splice, &[id], |next| next.elements() == elements + 1)
    }

    fn elements(&self) -> usize {
        self.nodes
            .iter()
            .filter(|node| matches!(node.kind, NodeKind::Element { .. }))
            .count()
    }

    /// Whether an element is only there to style the text in it.
    fn is_letter_span(&self, index: usize) -> bool {
        let node = &self.nodes[index];
        node.children.len() == 1
            && matches!(&node.kind, NodeKind::Element { name, attributes, .. }
                if name == "span" && attributes.iter().all(|(name, _)| name == "style"))
    }

    /// Changes the style of a span around letters, and takes the span away once it says nothing.
    fn dress_span(
        &mut self,
        within: u32,
        index: usize,
        styles: &[LetterStyle],
    ) -> Result<(), Refusal> {
        let span = self.nodes[index].id;
        let inherits = self.nodes[index]
            .parent
            .is_some_and(|parent| self.nodes[parent].id == within);
        for style in styles {
            let value = (!(style.own && inherits)).then_some(style.value);
            self.set_style(span, style.name, value)?;
        }
        if self.attribute(span, "style").is_some() {
            return Ok(());
        }
        let index = self.index_of(span).ok_or(Refusal::Misread)?;
        let NodeKind::Element { open, close, .. } = &self.nodes[index].kind else {
            return Err(Refusal::NotFound);
        };
        let (Some(open), Some(close)) = (open, close) else {
            return Ok(());
        };
        let splice = Splice {
            range: open.start..close.end,
            with: self.text[open.end..close.start].to_string(),
        };
        self.change(splice, &[span], |next| next.index_of(span).is_none())
    }

    /// The characters of an element that says `was`, one for each of its, and maybe a last space.
    fn seen_as(&self, index: usize, was: &[char]) -> Result<Vec<Seen>, Refusal> {
        [true, false]
            .into_iter()
            .map(|collapse| self.seen(index, collapse))
            .find(|seen| says(seen, was))
            .ok_or(Refusal::Misread)
    }

    /// The characters of an element, as a browser shows them when white space collapses.
    fn seen(&self, index: usize, collapse: bool) -> Vec<Seen> {
        let mut seen = Vec::new();
        match self.nodes[index].kind {
            NodeKind::Text(_) => self.see(&[index], collapse, &mut seen),
            _ => self.see(&self.nodes[index].children, collapse, &mut seen),
        }
        seen
    }

    fn see(&self, nodes: &[usize], collapse: bool, seen: &mut Vec<Seen>) {
        for &child in nodes {
            match &self.nodes[child].kind {
                NodeKind::Text(text) => {
                    for (at, character) in text.char_indices() {
                        let blank = collapse && collapses(character);
                        let after_blank = seen
                            .last()
                            .is_none_or(|last: &Seen| matches!(last.character, ' ' | '\n'));
                        if blank && after_blank {
                            continue;
                        }
                        seen.push(Seen {
                            character: if blank { ' ' } else { character },
                            node: child,
                            range: Some(at..at + character.len_utf8()),
                        });
                    }
                }
                NodeKind::Element { name, .. } if name == "br" => {
                    if collapse && seen.last().is_some_and(|last| last.character == ' ') {
                        seen.pop();
                    }
                    seen.push(Seen {
                        character: '\n',
                        node: child,
                        range: None,
                    });
                }
                // What a shadow root or a style sheet holds is not among the words around it.
                NodeKind::Element { name, .. }
                    if matches!(name.as_str(), "template" | "style" | "script") => {}
                NodeKind::Element { .. } => self.see(&self.nodes[child].children, collapse, seen),
                NodeKind::Root | NodeKind::Comment(_) => {}
            }
        }
    }

    /// What to write in each run of text so that `seen` says `now` rather than `was`.
    fn rewrites(&self, seen: &[Seen], was: &[char], now: &str) -> Result<Vec<Rewrite>, Refusal> {
        let now: Vec<char> = now.chars().collect();
        let same = |(a, b): &(&char, &char)| **a == plain(**b);
        let start = was.iter().zip(&now).take_while(same).count();
        let rest = was.len().min(now.len()) - start;
        let kept = was
            .iter()
            .rev()
            .zip(now.iter().rev())
            .take(rest)
            .take_while(same)
            .count();
        let gone = &seen[start..was.len() - kept];
        let typed = &now[start..now.len() - kept];
        if typed.contains(&'\n') || gone.iter().any(|seen| seen.range.is_none()) {
            return Err(Refusal::Misread);
        }
        let before = start.checked_sub(1).map(|at| &seen[at]);
        let after = seen.get(was.len() - kept);
        let typed = spaced(typed, before, after);

        let mut rewrites: Vec<Rewrite> = Vec::new();
        for (node, range) in gone
            .iter()
            .filter_map(|seen| Some((seen.node, seen.range.as_ref()?)))
        {
            let id = self.nodes[node].id;
            match rewrites.last_mut() {
                Some(last) if last.node == id => last.range.end = range.end,
                _ => rewrites.push(Rewrite {
                    node: id,
                    range: range.clone(),
                    with: String::new(),
                }),
            }
        }
        if let Some(first) = rewrites.first_mut() {
            first.with = typed;
            return Ok(rewrites);
        }
        // What is typed takes the style of the letter before it, or of the one after at the start.
        let place = |seen: Option<&Seen>, at: fn(&Range<usize>) -> usize| {
            let seen = seen?;
            let at = at(seen.range.as_ref()?);
            Some((self.nodes[seen.node].id, at))
        };
        let (node, at) = place(before, |range| range.end)
            .or_else(|| place(after, |range| range.start))
            .ok_or(Refusal::Misread)?;
        Ok(vec![Rewrite {
            node,
            range: at..at,
            with: typed,
        }])
    }

    /// Makes a change to a run of text, and takes away the markup inside `within` it empties.
    fn rewrite(&mut self, within: u32, rewrite: &Rewrite) -> Result<(), Refusal> {
        let index = self.index_of(rewrite.node).ok_or(Refusal::Misread)?;
        let node = &self.nodes[index];
        let NodeKind::Text(text) = &node.kind else {
            return Err(Refusal::NotFound);
        };
        let mut after = text.clone();
        after.replace_range(rewrite.range.clone(), &rewrite.with);
        if !after.is_empty() {
            return self.set_text(rewrite.node, &after);
        }
        // A text that says nothing is no longer there to type in.
        if rewrite.node == within {
            return Err(Refusal::Misread);
        }
        let mut emptied = index;
        while let Some(parent) = self.nodes[emptied].parent {
            if self.nodes[parent].id == within || self.nodes[parent].children.len() > 1 {
                break;
            }
            emptied = parent;
        }
        let range = self.nodes[emptied]
            .range
            .clone()
            .ok_or(Refusal::NotWritten)?;
        let id = self.nodes[emptied].id;
        let splice = Splice {
            range,
            with: String::new(),
        };
        self.change(splice, &[id], |next| next.index_of(id).is_none())
    }
}

/// Whether what is seen is `was`, but for a space at the end that the page does not show.
fn says(seen: &[Seen], was: &[char]) -> bool {
    seen.len() >= was.len()
        && seen
            .iter()
            .zip(was)
            .all(|(seen, was)| plain(seen.character) == *was)
        && seen[was.len()..]
            .iter()
            .all(|seen| seen.character.is_whitespace())
}

/// Typed text whose spaces all show: one next to another does not collapse.
fn spaced(typed: &[char], before: Option<&Seen>, after: Option<&Seen>) -> String {
    let is_space = |seen: Option<&Seen>| seen.is_none_or(|seen| collapses(seen.character));
    let mut after_space = is_space(before);
    let last = typed.len().saturating_sub(1);
    let mut out = String::new();
    for (at, &character) in typed.iter().enumerate() {
        let crowded = after_space || (at == last && after.is_some() && is_space(after));
        let space = character == ' ';
        out.push(if space && crowded {
            '\u{a0}'
        } else {
            character
        });
        after_space = space && !crowded;
    }
    out
}
