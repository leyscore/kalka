//! HTML and CSS kept exactly as written, with the place of every element, attribute, rule and
//! value in it, so a change replaces only the characters it is about.
//!
//! The text is the document. The tree beside it is a reading of that text, built by html5ever as
//! a browser builds it, and each edit reads the text again: an element keeps its id through an
//! edit that does not remove it.

mod content;
pub mod css;
mod edit;
mod elements;
mod lexer;
mod media;
mod moved;
mod outrank;
mod read;
mod replace;
mod request;
mod rules;
mod selector;
mod shown;
#[cfg(test)]
mod state_tests;
mod states;
#[cfg(test)]
mod tests;

use std::ops::Range;

pub use content::LetterStyle;
pub use edit::Refusal;
pub use lexer::Attribute;
pub use shown::Window;

/// An element, a run of text or a comment.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Node {
    /// Stays the same through edits, and is never used again once the node is gone.
    pub id: u32,
    pub kind: NodeKind,
    /// Index into `Source::nodes`.
    pub parent: Option<usize>,
    pub children: Vec<usize>,
    /// The node in the text; none for an element the browser adds, such as a `<tbody>`.
    pub range: Option<Range<usize>>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NodeKind {
    /// The document itself.
    Root,
    Element {
        name: String,
        /// Names and values as the browser reads them, character references resolved.
        attributes: Vec<(String, String)>,
        open: Option<Range<usize>>,
        close: Option<Range<usize>>,
    },
    Text(String),
    Comment(String),
}

/// Written HTML and the reading of it.
#[derive(Debug, Clone)]
pub struct Source {
    text: String,
    nodes: Vec<Node>,
    next_id: u32,
}

impl Source {
    pub fn new(text: impl Into<String>) -> Self {
        let text = text.into();
        let mut nodes = read::nodes(&text);
        let mut next_id = 0;
        for node in &mut nodes {
            node.id = next_id;
            next_id += 1;
        }
        Self {
            text,
            nodes,
            next_id,
        }
    }

    /// Gives the nodes the ids they had when this text was last held, in document order. False
    /// when they are not as many as the nodes, so they are those of another text.
    pub fn restore_ids(&mut self, ids: &[u32]) -> bool {
        if ids.len() != self.nodes.len() {
            return false;
        }
        for (node, &id) in self.nodes.iter_mut().zip(ids) {
            node.id = id;
        }
        self.next_id = ids.iter().max().map_or(0, |last| last + 1);
        true
    }

    /// The id of each node in document order, the id of its parent (its own for the document)
    /// and what it is: 1 for an element, 2 for the `<body>`, 3 for text that shows, 0 for the rest.
    pub fn outline(&self) -> impl Iterator<Item = [u32; 3]> + '_ {
        self.nodes.iter().map(|node| {
            let kind = match &node.kind {
                NodeKind::Element { name, .. } if name == "body" => 2,
                NodeKind::Element { .. } => 1,
                NodeKind::Text(text) if !text.trim_ascii().is_empty() => 3,
                _ => 0,
            };
            let parent = node.parent.map_or(node.id, |parent| self.nodes[parent].id);
            [node.id, parent, kind]
        })
    }

    pub fn text(&self) -> &str {
        &self.text
    }

    /// The nodes, the document first.
    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }

    pub fn index_of(&self, id: u32) -> Option<usize> {
        self.nodes.iter().position(|node| node.id == id)
    }

    /// The attributes of an element as written in its start tag, repeated ones included.
    pub fn written_attributes(&self, index: usize) -> Vec<Attribute> {
        match &self.nodes[index].kind {
            NodeKind::Element {
                open: Some(open), ..
            } => lexer::attributes(&self.text, open.start),
            _ => Vec::new(),
        }
    }

    /// Where the text of each `<style>` lies, in document order.
    pub fn sheets(&self) -> Vec<Range<usize>> {
        self.nodes
            .iter()
            .filter(|node| matches!(&node.kind, NodeKind::Element { name, .. } if name == "style"))
            .flat_map(|node| &node.children)
            .filter_map(|&child| self.nodes[child].range.clone())
            .collect()
    }
}
