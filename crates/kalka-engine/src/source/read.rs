//! Builds the tree of written HTML with html5ever, noting which piece of the text each node came
//! from.

use std::cell::Cell;
use std::ops::Range;

use html5ever::tendril::StrTendril;
use html5ever::tokenizer::{
    BufferQueue, Token, TokenSink, TokenSinkResult, Tokenizer, TokenizerOpts,
};
use html5ever::tree_builder::{TreeBuilder, TreeBuilderOpts};
use html5ever::Attribute;

use super::lexer::{piece, tag_name, Kind, Mode};
use super::{Node, NodeKind};
use crate::page::markup::VOID_ELEMENTS;
use crate::page::tree::{Data, Node as Parsed, Tree, DOCUMENT};

/// The tree builder, watched for the state it puts the tokenizer in.
struct Watched {
    builder: TreeBuilder<usize, Tree>,
    raw: Cell<Option<bool>>,
    ended_raw: Cell<bool>,
}

impl TokenSink for Watched {
    type Handle = usize;

    fn process_token(&self, token: Token, line: u64) -> TokenSinkResult<usize> {
        if matches!(token, Token::TagToken(_)) {
            self.ended_raw.set(true);
        }
        let result = self.builder.process_token(token, line);
        match result {
            TokenSinkResult::RawData(_) => self.raw.set(Some(false)),
            TokenSinkResult::Plaintext => self.raw.set(Some(true)),
            _ => {}
        }
        result
    }

    fn end(&self) {
        self.builder.end();
    }

    fn adjusted_current_node_present_but_not_in_html_namespace(&self) -> bool {
        self.builder
            .adjusted_current_node_present_but_not_in_html_namespace()
    }
}

/// Elements an end tag closes even when others are open inside them, which then go on.
const FORMATTING: [&str; 14] = [
    "a", "b", "big", "code", "em", "font", "i", "nobr", "s", "small", "strike", "strong", "tt", "u",
];

/// Elements an end tag of another kind, such as `</span>`, does not reach past.
const BLOCKS: [&str; 46] = [
    "address",
    "article",
    "aside",
    "blockquote",
    "button",
    "center",
    "dd",
    "details",
    "dialog",
    "dir",
    "div",
    "dl",
    "dt",
    "fieldset",
    "figcaption",
    "figure",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "header",
    "hgroup",
    "li",
    "main",
    "menu",
    "nav",
    "ol",
    "p",
    "pre",
    "search",
    "section",
    "select",
    "summary",
    "table",
    "tbody",
    "td",
    "template",
    "tfoot",
    "th",
    "thead",
    "tr",
    "ul",
];

fn is_one_of(names: &[&str], name: &str) -> bool {
    names.iter().any(|known| known.eq_ignore_ascii_case(name))
}

fn is_heading(name: &str) -> bool {
    is_one_of(&["h1", "h2", "h3", "h4", "h5", "h6"], name)
}

/// The places in the text that make an element.
#[derive(Default, Clone)]
struct Place {
    range: Option<Range<usize>>,
    open: Option<Range<usize>>,
    close: Option<Range<usize>>,
}

struct Reader {
    places: Vec<Place>,
    /// Elements whose end tag has not been read, innermost last.
    unclosed: Vec<usize>,
    /// The last piece of text, which the browser can add as late as the tag after it.
    last_text: Range<usize>,
}

fn element_name(tree: &Tree, node: usize) -> Option<String> {
    match tree.nodes.borrow()[node].data {
        Data::Element { name, .. } => Some(tree.name(name).local.to_string()),
        _ => None,
    }
}

impl Reader {
    /// The node a tag named `written` made: the last of the new ones with that name, since the
    /// elements a browser adds around it come first.
    fn made(tree: &Tree, new: Range<usize>, written: &str) -> Option<usize> {
        new.rev().find(|&node| {
            element_name(tree, node).is_some_and(|name| {
                name.eq_ignore_ascii_case(written)
                    || (name == "img" && written.eq_ignore_ascii_case("image"))
            })
        })
    }

    fn start_tag(&mut self, tree: &Tree, new: Range<usize>, written: &str, range: Range<usize>) {
        if let Some(node) = Self::made(tree, new, written) {
            self.places[node].open = Some(range);
            if !is_one_of(&VOID_ELEMENTS, written) {
                self.unclosed.push(node);
            }
        } else if matches!(&*written.to_ascii_lowercase(), "html" | "head" | "body") {
            // The browser had added the element before its tag came; the tag gives it a place.
            let node = (0..self.places.len()).find(|&node| {
                self.places[node].open.is_none()
                    && element_name(tree, node)
                        .is_some_and(|name| name.eq_ignore_ascii_case(written))
            });
            if let Some(node) = node {
                self.places[node].open = Some(range);
                self.unclosed.push(node);
            }
        }
    }

    fn end_tag(&mut self, tree: &Tree, new: Range<usize>, written: &str, range: Range<usize>) {
        // A stray `</p>` or `</br>` makes an element of its own.
        if let Some(node) = Self::made(tree, new, written) {
            self.places[node].close = Some(range);
            return;
        }
        let formatting = is_one_of(&FORMATTING, written);
        let mut found = None;
        for (at, &node) in self.unclosed.iter().enumerate().rev() {
            let Some(name) = element_name(tree, node) else {
                continue;
            };
            // The end tag of one heading ends any other, as browsers have it.
            if name.eq_ignore_ascii_case(written) || (is_heading(&name) && is_heading(written)) {
                found = Some(at);
                break;
            }
            if !formatting && is_one_of(&BLOCKS, &name) && !is_one_of(&BLOCKS, written) {
                break;
            }
        }
        let Some(at) = found else { return };
        let node = self.unclosed[at];
        self.places[node].close = Some(range);
        if formatting {
            self.unclosed.remove(at);
        } else {
            self.unclosed.truncate(at);
        }
    }

    /// Places the text and comments a piece made.
    fn leaves(&mut self, text: &str, tree: &Tree, new: Range<usize>, piece: &Range<usize>) {
        let nodes = tree.nodes.borrow();
        let cdata = text[piece.clone()].starts_with("<![CDATA[");
        for node in new {
            self.places[node].range = match &nodes[node].data {
                Data::Comment(_) => Some(piece.clone()),
                // The text of a CDATA section is not written as text is, so it has no place.
                Data::Text(_) if cdata => None,
                Data::Text(content) => Some(self.text_range(text, content)),
                _ => continue,
            };
        }
    }

    /// The part of the last text a node holds: a browser can put the spaces that start a text in
    /// one place, or nowhere, and what follows them in another.
    fn text_range(&self, text: &str, content: &str) -> Range<usize> {
        let is_space = |ch: char| matches!(ch, ' ' | '\t' | '\n' | '\r' | '\x0c');
        let range = self.last_text.clone();
        let written = &text[range.clone()];
        let spaces = written.len() - written.trim_start_matches(is_space).len();
        if spaces == 0 || spaces == written.len() {
            range
        } else if content.chars().all(is_space) {
            range.start..range.start + spaces
        } else if content.starts_with(is_space) {
            range
        } else {
            range.start + spaces..range.end
        }
    }

    /// Gives every element its range: from its start tag to its end tag, or to the end of what
    /// it holds when the end tag is left out.
    fn finish(&mut self, nodes: &[Parsed]) {
        // Parents can come after their children, so each is measured once its children are.
        let mut order = vec![DOCUMENT];
        let mut next = 0;
        while next < order.len() {
            let node = &nodes[order[next]];
            order.extend(&node.children);
            if let Data::Element {
                contents: Some(contents),
                ..
            } = node.data
            {
                order.push(contents);
            }
            next += 1;
        }
        for &index in order.iter().rev() {
            let Some(open) = self.places[index].open.clone() else {
                continue;
            };
            let inside = match &nodes[index].data {
                Data::Element {
                    contents: Some(contents),
                    ..
                } => &nodes[*contents].children,
                _ => &nodes[index].children,
            };
            let end = match &self.places[index].close {
                Some(close) => close.end,
                None => inside
                    .iter()
                    .filter_map(|&child| self.reach(nodes, child))
                    .fold(open.end, usize::max),
            };
            self.places[index].range = Some(open.start..end);
        }
    }

    /// How far a node goes in the text, through an element the browser added.
    fn reach(&self, nodes: &[Parsed], node: usize) -> Option<usize> {
        if let Some(range) = &self.places[node].range {
            return Some(range.end);
        }
        nodes[node]
            .children
            .iter()
            .filter_map(|&child| self.reach(nodes, child))
            .max()
    }
}

/// The nodes of `text`, the document first, each parent before its children.
pub fn nodes(text: &str) -> Vec<Node> {
    let sink = Watched {
        builder: TreeBuilder::new(
            Tree::new(),
            TreeBuilderOpts {
                // The canvas runs no scripts, so `<noscript>` holds elements there.
                scripting_enabled: false,
                ..TreeBuilderOpts::default()
            },
        ),
        raw: Cell::new(None),
        ended_raw: Cell::new(false),
    };
    let tokenizer = Tokenizer::new(
        sink,
        TokenizerOpts {
            discard_bom: false,
            ..TokenizerOpts::default()
        },
    );
    let queue = BufferQueue::default();
    let mut reader = Reader {
        places: vec![Place::default()],
        unclosed: Vec::new(),
        last_text: 0..0,
    };
    let mut mode = Mode::Markup { cdata: false };
    let mut at = 0;
    while at < text.len() {
        let (kind, end) = piece(text, at, &mode);
        let sink = &tokenizer.sink;
        sink.raw.set(None);
        sink.ended_raw.set(false);
        queue.push_back(StrTendril::from(&text[at..end]));
        // A script's end hands control back to run it; nothing runs here.
        while !queue.is_empty() {
            let _ = tokenizer.feed(&queue);
        }
        let tree = &sink.builder.sink;
        let first = reader.places.len();
        let count = tree.nodes.borrow().len();
        reader.places.resize(count, Place::default());
        let written = match kind {
            Kind::StartTag | Kind::EndTag => &text[tag_name(text, at)],
            Kind::Markup | Kind::Text => "",
        };
        if kind == Kind::Text {
            reader.last_text = at..end;
        }
        reader.leaves(text, tree, first..count, &(at..end));
        match kind {
            Kind::StartTag => reader.start_tag(tree, first..count, written, at..end),
            Kind::EndTag => reader.end_tag(tree, first..count, written, at..end),
            Kind::Markup | Kind::Text => {}
        }
        mode = match (sink.raw.get(), mode) {
            (Some(true), _) => Mode::Plain,
            (Some(false), _) => Mode::Raw(written.to_string()),
            (None, Mode::Raw(name)) if !sink.ended_raw.get() => Mode::Raw(name),
            _ => Mode::Markup {
                cdata: sink.adjusted_current_node_present_but_not_in_html_namespace(),
            },
        };
        at = end;
    }
    tokenizer.end();
    let tree = tokenizer.sink.builder.sink;
    let count = tree.nodes.borrow().len();
    let first = reader.places.len();
    reader.places.resize(count, Place::default());
    reader.leaves(text, &tree, first..count, &(at..at));
    reader.finish(&tree.nodes.borrow());
    listed(&tree, &reader.places)
}

/// The nodes in document order. A template's contents are listed as its children.
fn listed(tree: &Tree, places: &[Place]) -> Vec<Node> {
    let parsed = tree.nodes.borrow();
    let mut nodes: Vec<Node> = Vec::with_capacity(parsed.len());
    let mut waiting = vec![(DOCUMENT, None)];
    while let Some((index, parent)) = waiting.pop() {
        let place = &places[index];
        let mut inside = &parsed[index].children;
        let kind = match &parsed[index].data {
            Data::Document | Data::Fragment => NodeKind::Root,
            Data::Text(text) => NodeKind::Text(text.to_string()),
            Data::Comment(text) => NodeKind::Comment(text.to_string()),
            Data::Element {
                name,
                attrs,
                contents,
            } => {
                if let Some(contents) = contents {
                    inside = &parsed[*contents].children;
                }
                NodeKind::Element {
                    name: tree.name(*name).local.to_string(),
                    attributes: attrs
                        .iter()
                        .map(|attr| (attribute_name(attr), attr.value.to_string()))
                        .collect(),
                    open: place.open.clone(),
                    close: place.close.clone(),
                }
            }
        };
        let at = nodes.len();
        if let Some(parent) = parent {
            let parent: &mut Node = &mut nodes[parent];
            parent.children.push(at);
        }
        nodes.push(Node {
            id: 0,
            kind,
            parent,
            children: Vec::with_capacity(inside.len()),
            range: place.range.clone(),
        });
        waiting.extend(inside.iter().rev().map(|&child| (child, Some(at))));
    }
    nodes
}

/// An attribute's name as it is written, `xlink:href` and the like included.
fn attribute_name(attribute: &Attribute) -> String {
    match &attribute.name.prefix {
        Some(prefix) if !prefix.is_empty() => format!("{prefix}:{}", attribute.name.local),
        _ => attribute.name.local.to_string(),
    }
}
