//! Changes to written HTML: each replaces the characters it is about and leaves every other one.
//!
//! An edit is tried on a copy, read again, and kept only when it did what was asked and nothing
//! else: every other element is still there, under the same parent.

use std::collections::HashMap;
use std::ops::Range;

use super::css::{self, Declaration, Item};
use super::{Node, NodeKind, Source};

/// Why an edit was not made; the text is then as it was.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Refusal {
    /// No node has this id, or it is not of the kind the edit is for.
    NotFound,
    /// The browser added the element; no text says it.
    NotWritten,
    /// Read by a browser, the changed text would say something else than what was asked.
    Misread,
}

/// Elements whose attributes a browser compares or carries to others as it reads a page: those it
/// opens again around what follows one left open, and those a page says once.
const REPEATED: &[&str] = &[
    "a", "b", "big", "body", "code", "em", "font", "html", "i", "nobr", "s", "small", "strike",
    "strong", "tt", "u",
];

/// Characters to replace.
pub(super) struct Splice {
    pub range: Range<usize>,
    pub with: String,
}

impl Splice {
    pub fn insert(at: usize, with: String) -> Self {
        Self {
            range: at..at,
            with,
        }
    }
}

pub(super) fn escape_text(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('\u{a0}', "&nbsp;")
}

pub(super) fn escape_value(value: &str, quote: char) -> String {
    let escaped = value.replace('&', "&amp;");
    match quote {
        '\'' => escaped.replace('\'', "&#39;"),
        _ => escaped.replace('"', "&quot;"),
    }
}

/// The blank text just before `at`, back to the end of what precedes it.
pub(super) fn blank_before(text: &str, at: usize) -> &str {
    let before = &text[..at];
    &before[before.trim_end_matches([' ', '\t', '\n', '\r']).len()..]
}

/// The line break and indent before `at`, or nothing when it does not start its line.
pub(super) fn line_start(text: &str, at: usize) -> &str {
    let blank = blank_before(text, at);
    blank.rfind('\n').map_or("", |line| {
        let line = if blank[..line].ends_with('\r') {
            line - 1
        } else {
            line
        };
        &blank[line..]
    })
}

impl Source {
    /// Sets an attribute, adds it, or takes it away when `value` is none.
    pub fn set_attribute(
        &mut self,
        id: u32,
        name: &str,
        value: Option<&str>,
    ) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let open = self.open_tag(index)?;
        let existing = self
            .written_attributes(index)
            .into_iter()
            .find(|attribute| self.text[attribute.name.clone()].eq_ignore_ascii_case(name));
        let splice = match (existing, value) {
            (None, None) => return Ok(()),
            (Some(attribute), None) => {
                let blank = blank_before(&self.text, attribute.range.start).len();
                Splice {
                    range: attribute.range.start - blank..attribute.range.end,
                    with: String::new(),
                }
            }
            (Some(attribute), Some(value)) => match (attribute.value, attribute.quote) {
                (Some(range), Some(quote)) => Splice {
                    range,
                    with: escape_value(value, quote as char),
                },
                _ => Splice {
                    range: attribute.name.end..attribute.range.end,
                    with: format!("=\"{}\"", escape_value(value, '"')),
                },
            },
            (None, Some(value)) => {
                let last = self.written_attributes(index).pop();
                let at = last.map_or_else(
                    || super::lexer::tag_name(&self.text, open.start).end,
                    |attribute| attribute.range.end,
                );
                let with = if value.is_empty() && is_switch(name) {
                    format!(" {name}")
                } else {
                    format!(" {name}=\"{}\"", escape_value(value, '"'))
                };
                Splice::insert(at, with)
            }
        };
        if name.eq_ignore_ascii_case("style") && self.is_restyled_in_place(index, value) {
            self.restyle(index, splice, value);
            return Ok(());
        }
        self.change(splice, &[], |next| {
            next.attribute(id, name).as_deref() == value
        })
    }

    /// Whether giving an element this `style` attribute changes nothing else a browser reads, so
    /// a large page need not be read again for it.
    fn is_restyled_in_place(&self, index: usize, style: Option<&str>) -> bool {
        let NodeKind::Element { name, .. } = &self.nodes[index].kind else {
            return false;
        };
        !REPEATED.contains(&name.as_str())
            && style.is_none_or(|style| !style.contains(|character: char| character.is_control()))
    }

    /// Makes a change in the start tag of an element that only its `style` attribute comes of.
    fn restyle(&mut self, index: usize, splice: Splice, style: Option<&str>) {
        let Splice { range, with } = splice;
        let moved = |at: usize| {
            if at >= range.end {
                at - range.len() + with.len()
            } else {
                at
            }
        };
        let shift = |range: &mut Option<Range<usize>>| {
            if let Some(range) = range {
                *range = moved(range.start)..moved(range.end);
            }
        };
        for node in &mut self.nodes {
            shift(&mut node.range);
            if let NodeKind::Element { open, close, .. } = &mut node.kind {
                shift(open);
                shift(close);
            }
        }
        if let NodeKind::Element { attributes, .. } = &mut self.nodes[index].kind {
            let said = attributes
                .iter()
                .position(|(name, _)| name.eq_ignore_ascii_case("style"));
            match (said, style) {
                (Some(at), Some(style)) => attributes[at].1 = style.to_string(),
                (Some(at), None) => {
                    attributes.remove(at);
                }
                (None, Some(style)) => attributes.push(("style".into(), style.to_string())),
                (None, None) => {}
            }
        }
        self.text.replace_range(range.clone(), &with);
    }

    /// An attribute as the browser reads it.
    pub fn attribute(&self, id: u32, wanted: &str) -> Option<String> {
        match &self.nodes[self.index_of(id)?].kind {
            NodeKind::Element { attributes, .. } => attributes
                .iter()
                .find(|(name, _)| name.eq_ignore_ascii_case(wanted))
                .map(|(_, value)| value.clone()),
            _ => None,
        }
    }

    /// Replaces what a run of text says.
    pub fn set_text(&mut self, id: u32, text: &str) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let node = &self.nodes[index];
        let NodeKind::Text(_) = node.kind else {
            return Err(Refusal::NotFound);
        };
        if text.is_empty() {
            return self.remove(id);
        }
        let range = node.range.clone().ok_or(Refusal::NotWritten)?;
        let raw = node.parent.is_some_and(|parent| {
            matches!(&self.nodes[parent].kind, NodeKind::Element { name, .. }
                if name == "style" || name == "script")
        });
        let with = if raw {
            text.to_string()
        } else {
            escape_text(text)
        };
        self.change(Splice { range, with }, &[], |next| {
            next.index_of(id).is_some_and(
                |index| matches!(&next.nodes[index].kind, NodeKind::Text(now) if now == text),
            )
        })
    }

    /// Writes `html` as the child of an element at `position`, or after the last one, on a line
    /// of its own when the other children are.
    pub fn insert(&mut self, parent: u32, position: usize, html: &str) -> Result<(), Refusal> {
        let index = self.index_of(parent).ok_or(Refusal::NotFound)?;
        let children: Vec<Range<usize>> = self
            .shown_children(index)
            .filter_map(|child| self.nodes[child].range.clone())
            .collect();
        let splice = if let Some(next) = children.get(position) {
            let line = line_start(&self.text, next.start);
            Splice::insert(next.start, format!("{html}{line}"))
        } else if let Some(last) = children.last() {
            let line = line_start(&self.text, last.start);
            Splice::insert(last.end, format!("{line}{html}"))
        } else {
            let at = match &self.nodes[index].kind {
                NodeKind::Element { open, .. } => {
                    open.as_ref().map_or(self.text.len(), |open| open.end)
                }
                NodeKind::Root => self.text.len(),
                _ => return Err(Refusal::NotFound),
            };
            Splice::insert(at, html.to_string())
        };
        let count = self.nodes[index].children.len();
        self.change(splice, &[], |next| {
            next.index_of(parent)
                .is_some_and(|index| next.nodes[index].children.len() > count)
        })
    }

    /// The children of a node that are written and not blank, which `insert` counts.
    pub(super) fn shown_children(&self, index: usize) -> impl Iterator<Item = usize> + '_ {
        self.nodes[index].children.iter().copied().filter(|&child| {
            let child = &self.nodes[child];
            let blank = matches!(&child.kind, NodeKind::Text(text) if text.trim().is_empty());
            child.range.is_some() && !blank
        })
    }

    /// Takes a node away, with the line it stood on when it was alone there.
    pub fn remove(&mut self, id: u32) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let range = self.nodes[index].range.clone().ok_or(Refusal::NotWritten)?;
        let line = line_start(&self.text, range.start).len();
        let rest = &self.text[range.end..];
        let alone = rest.is_empty()
            || rest.trim_start_matches([' ', '\t', '\r']).starts_with('\n')
            || rest.trim_start().starts_with("</");
        let start = if alone {
            range.start - line
        } else {
            range.start
        };
        self.change(
            Splice {
                range: start..range.end,
                with: String::new(),
            },
            &[id],
            |next| next.index_of(id).is_none(),
        )
    }

    /// Sets a property of an element's `style` attribute, or takes it away when `value` is none.
    pub fn set_style(
        &mut self,
        id: u32,
        property: &str,
        value: Option<&str>,
    ) -> Result<(), Refusal> {
        let style = self.attribute(id, "style");
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let written = self
            .written_attributes(index)
            .into_iter()
            .find(|attribute| self.text[attribute.name.clone()].eq_ignore_ascii_case("style"))
            .and_then(|attribute| attribute.quote.and(attribute.value));
        let before = style.unwrap_or_default();
        let splice = declaration_splice(&before, property, value);
        let Some(splice) = splice else { return Ok(()) };
        let after = spliced(&before, &splice);
        if !says(&after, &before, property, value) {
            return Err(Refusal::Misread);
        }
        // Written without character references, the attribute's text is the CSS itself, so only
        // the declaration changes; otherwise the attribute is written again.
        if let Some(range) = written {
            let quotes = splice.with.contains(['"', '\'', '&']);
            if self.text[range.clone()] == *before && !quotes && !after.trim().is_empty() {
                let start = range.start;
                let splice = Splice {
                    range: start + splice.range.start..start + splice.range.end,
                    with: splice.with,
                };
                if self.is_restyled_in_place(index, Some(&after)) {
                    self.restyle(index, splice, Some(&after));
                    return Ok(());
                }
                return self.change(splice, &[], |next| {
                    next.attribute(id, "style").as_deref() == Some(&*after)
                });
            }
        }
        let after = Some(&*after).filter(|css| !css.trim().is_empty());
        self.set_attribute(id, "style", after)
    }

    /// Sets a property in a block of a `<style>`, given where the block lies in the text.
    pub fn set_in_rule(
        &mut self,
        block: Range<usize>,
        property: &str,
        value: Option<&str>,
    ) -> Result<(), Refusal> {
        let in_sheet = self
            .sheets()
            .iter()
            .any(|sheet| sheet.start <= block.start && block.end <= sheet.end);
        if !in_sheet {
            return Err(Refusal::NotFound);
        }
        let before = self.text[block.clone()].to_string();
        let Some(splice) = declaration_splice(&before, property, value) else {
            return Ok(());
        };
        let after = spliced(&before, &splice);
        if !says(&after, &before, property, value) {
            return Err(Refusal::Misread);
        }
        let splice = Splice {
            range: block.start + splice.range.start..block.start + splice.range.end,
            with: splice.with,
        };
        self.change(splice, &[], |next| {
            next.text[block.start..].starts_with(&*after)
        })
    }

    fn open_tag(&self, index: usize) -> Result<Range<usize>, Refusal> {
        match &self.nodes[index].kind {
            NodeKind::Element { open, .. } => open.clone().ok_or(Refusal::NotWritten),
            _ => Err(Refusal::NotFound),
        }
    }

    /// Makes a change when what comes of it is `wanted` and keeps every other node in place.
    pub(super) fn change(
        &mut self,
        splice: Splice,
        removed: &[u32],
        wanted: impl Fn(&Source) -> bool,
    ) -> Result<(), Refusal> {
        let mut next = Source::new(spliced(&self.text, &splice));
        next.next_id = self.next_id;
        next.take_ids(self, &splice);
        if !wanted(&next) || !next.holds_all_of(self, removed) {
            return Err(Refusal::Misread);
        }
        *self = next;
        Ok(())
    }

    /// Gives the nodes the ids they had before `splice`, and new ids to the ones it brought.
    fn take_ids(&mut self, old: &Source, splice: &Splice) {
        let grown = splice.with.len();
        let taken = splice.range.len();
        let mut starts: HashMap<usize, usize> = HashMap::new();
        for (index, node) in old.nodes.iter().enumerate() {
            let Some(range) = &node.range else { continue };
            if range.start >= splice.range.end {
                starts.insert(range.start - taken + grown, index);
            } else if range.start <= splice.range.start {
                starts.entry(range.start).or_insert(index);
            }
        }
        let mut before: Vec<Option<usize>> = Vec::with_capacity(self.nodes.len());
        for index in 0..self.nodes.len() {
            let node = &self.nodes[index];
            let found = match (&node.range, node.parent) {
                (Some(range), _) => starts
                    .get(&range.start)
                    .copied()
                    .filter(|&was| same_kind(&old.nodes[was], node)),
                (None, None) => Some(0),
                // An element the browser adds is the one it added to the same parent.
                (None, Some(parent)) => before[parent].and_then(|was| {
                    old.nodes[was].children.iter().copied().find(|&child| {
                        let child = &old.nodes[child];
                        child.range.is_none() && same_kind(child, node)
                    })
                }),
            };
            let found = found.filter(|found| !before.contains(&Some(*found)));
            before.push(found);
            self.nodes[index].id = match found {
                Some(was) => old.nodes[was].id,
                None => {
                    self.next_id += 1;
                    self.next_id - 1
                }
            };
        }
    }

    /// Whether every element of `old`, but the ones in `removed`, is here under the same parent.
    pub(super) fn holds_all_of(&self, old: &Source, removed: &[u32]) -> bool {
        let parents: HashMap<u32, Option<u32>> = self.parents().collect();
        let mut gone = vec![false; old.nodes.len()];
        for (index, node) in old.nodes.iter().enumerate() {
            gone[index] = removed.contains(&node.id) || node.parent.is_some_and(|at| gone[at]);
        }
        old.parents()
            .zip(&old.nodes)
            .zip(gone)
            .all(|(((id, parent), node), gone)| {
                gone || !matches!(node.kind, NodeKind::Element { .. })
                    || parents.get(&id) == Some(&parent)
            })
    }

    fn parents(&self) -> impl Iterator<Item = (u32, Option<u32>)> + '_ {
        self.nodes
            .iter()
            .map(|node| (node.id, node.parent.map(|parent| self.nodes[parent].id)))
    }
}

/// Whether an attribute of a form only has to be there, as `checked` does, whatever it says.
fn is_switch(name: &str) -> bool {
    matches!(
        name,
        "checked" | "disabled" | "multiple" | "readonly" | "required" | "selected"
    )
}

pub(super) fn same_kind(a: &Node, b: &Node) -> bool {
    match (&a.kind, &b.kind) {
        (NodeKind::Element { name: a, .. }, NodeKind::Element { name: b, .. }) => a == b,
        (a, b) => std::mem::discriminant(a) == std::mem::discriminant(b),
    }
}

pub(super) fn spliced(text: &str, splice: &Splice) -> String {
    let mut out = String::with_capacity(text.len() + splice.with.len());
    out.push_str(&text[..splice.range.start]);
    out.push_str(&splice.with);
    out.push_str(&text[splice.range.end..]);
    out
}

pub(super) fn declarations(text: &str) -> Vec<Declaration> {
    css::block(text)
        .into_iter()
        .filter_map(|item| match item {
            Item::Declaration(declaration) => Some(declaration),
            Item::Rule(_) => None,
        })
        .collect()
}

/// Whether two names are the same property; only custom ones mind capitals.
pub(super) fn same_property(a: &str, b: &str) -> bool {
    a == b || (!a.starts_with("--") && a.eq_ignore_ascii_case(b))
}

/// Whether `later` can undo what `earlier` sets: `padding` after `padding-left`.
pub(super) fn covers(later: &str, earlier: &str) -> bool {
    let (later, earlier) = (later.to_ascii_lowercase(), earlier.to_ascii_lowercase());
    let is_part = match later.as_str() {
        "all" => true,
        "inset" => matches!(earlier.as_str(), "top" | "right" | "bottom" | "left"),
        "font" => earlier == "line-height",
        "gap" => matches!(earlier.as_str(), "row-gap" | "column-gap"),
        _ => false,
    };
    is_part
        || earlier
            .strip_prefix(&later)
            .is_some_and(|rest| rest.starts_with('-'))
}

/// The change to a block's text that gives `property` the value; none when it has it already.
fn declaration_splice(block: &str, property: &str, value: Option<&str>) -> Option<Splice> {
    let all = declarations(block);
    let named =
        |declaration: &Declaration| same_property(&block[declaration.name.clone()], property);
    // The last one wins, unless one before it is `!important`.
    let winner = all
        .iter()
        .rposition(|declaration| named(declaration) && declaration.important)
        .or_else(|| all.iter().rposition(named));
    let Some(value) = value else {
        let declaration = &all[winner?];
        let start = declaration.range.start - blank_before(block, declaration.range.start).len();
        return Some(Splice {
            range: start..declaration.range.end,
            with: String::new(),
        });
    };
    if let Some(at) = winner {
        let covered = all[at + 1..]
            .iter()
            .any(|later| covers(&block[later.name.clone()], property));
        if !covered || all[at].important {
            let range = all[at].value.clone();
            return (block[range.clone()] != *value).then(|| Splice {
                range,
                with: value.to_string(),
            });
        }
    }
    let Some(last) = all.last() else {
        // The spaces that an emptied block keeps stay on both sides of what comes in it.
        if block.trim().is_empty() {
            return Some(Splice {
                range: 0..block.len(),
                with: format!("{block}{property}: {value};{block}"),
            });
        }
        return Some(Splice::insert(0, format!("{property}: {value};")));
    };
    let blank = blank_before(block, last.range.start);
    let blank = if blank.is_empty() && !block[last.range.clone()].contains(": ") {
        ""
    } else if blank.is_empty() {
        " "
    } else {
        blank
    };
    let colon = if block[last.name.end..last.value.start].ends_with(' ') {
        ": "
    } else {
        ":"
    };
    let ended = block[last.range.clone()].ends_with(';');
    let (before, after) = if ended { ("", ";") } else { (";", "") };
    // After `!important` when the last declaration has one, before spaces that end the block.
    let end = if ended {
        last.range.end
    } else {
        block[..last.range.end].trim_end().len()
    };
    Some(Splice::insert(
        end,
        format!("{before}{blank}{property}{colon}{value}{after}"),
    ))
}

/// Whether `after` is `before` with `property` at the value, every other declaration and rule
/// being the same.
fn says(after: &str, before: &str, property: &str, value: Option<&str>) -> bool {
    let others = |text: &str| -> Vec<String> {
        css::block(text)
            .into_iter()
            .filter_map(|item| match item {
                Item::Rule(rule) => Some(text[rule.range].to_string()),
                Item::Declaration(declaration) => {
                    let name = &text[declaration.name.clone()];
                    (!same_property(name, property)).then(|| {
                        format!(
                            "{name}:{}!{}",
                            &text[declaration.value], declaration.important
                        )
                    })
                }
            })
            .collect()
    };
    let set = declarations(after).into_iter().any(|declaration| {
        same_property(&after[declaration.name], property)
            && Some(&after[declaration.value]) == value
    });
    set == value.is_some() && others(after) == others(before)
}
