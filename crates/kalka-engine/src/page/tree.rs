//! The tree html5ever builds a page into: nodes in one vector, named by index.

use std::borrow::Cow;
use std::cell::{Cell, RefCell};

use html5ever::interface::{ElementFlags, NodeOrText, QuirksMode, TreeSink};
use html5ever::tendril::StrTendril;
use html5ever::{Attribute, QualName};

pub enum Data {
    Document,
    /// A template's contents, which browsers keep apart from the template's children.
    Fragment,
    Element {
        /// Index into `Tree::names`.
        name: usize,
        attrs: Vec<Attribute>,
        contents: Option<usize>,
    },
    Text(StrTendril),
    Comment(StrTendril),
}

pub struct Node {
    pub data: Data,
    pub parent: Option<usize>,
    pub children: Vec<usize>,
}

/// A parsed page. `names` only grows, each name boxed, so a name lent to the parser stays put
/// while nodes are added.
pub struct Tree {
    pub nodes: RefCell<Vec<Node>>,
    #[allow(
        clippy::vec_box,
        reason = "a boxed name stays put when the vector grows"
    )]
    names: RefCell<Vec<Box<QualName>>>,
    quirks: Cell<QuirksMode>,
}

pub const DOCUMENT: usize = 0;

impl Tree {
    pub fn new() -> Self {
        Self {
            nodes: RefCell::new(vec![Node {
                data: Data::Document,
                parent: None,
                children: Vec::new(),
            }]),
            names: RefCell::new(Vec::new()),
            quirks: Cell::new(QuirksMode::NoQuirks),
        }
    }

    pub fn name(&self, index: usize) -> &QualName {
        let names = self.names.borrow();
        let name: *const QualName = &*names[index];
        // SAFETY: names are boxed and never removed or changed, so the box outlives `self`'s
        // borrow even when the vector holding it grows.
        unsafe { &*name }
    }

    fn add(&self, data: Data) -> usize {
        let mut nodes = self.nodes.borrow_mut();
        nodes.push(Node {
            data,
            parent: None,
            children: Vec::new(),
        });
        nodes.len() - 1
    }

    fn detach(nodes: &mut [Node], node: usize) {
        if let Some(parent) = nodes[node].parent.take() {
            nodes[parent].children.retain(|&child| child != node);
        }
    }

    /// Adds text at `at` among `parent`'s children, joined to a text node just before it.
    fn insert_text(&self, parent: usize, at: usize, text: StrTendril) {
        let mut nodes = self.nodes.borrow_mut();
        if at > 0 {
            let before = nodes[parent].children[at - 1];
            if let Data::Text(existing) = &mut nodes[before].data {
                existing.push_tendril(&text);
                return;
            }
        }
        drop(nodes);
        let node = self.add(Data::Text(text));
        let mut nodes = self.nodes.borrow_mut();
        nodes[node].parent = Some(parent);
        nodes[parent].children.insert(at, node);
    }

    fn insert(&self, parent: usize, at: Option<usize>, child: NodeOrText<usize>) {
        match child {
            NodeOrText::AppendText(text) => {
                let at = at.unwrap_or_else(|| self.nodes.borrow()[parent].children.len());
                self.insert_text(parent, at, text);
            }
            NodeOrText::AppendNode(node) => {
                let mut nodes = self.nodes.borrow_mut();
                Self::detach(&mut nodes, node);
                nodes[node].parent = Some(parent);
                let children = &mut nodes[parent].children;
                match at {
                    Some(at) => children.insert(at, node),
                    None => children.push(node),
                }
            }
        }
    }
}

impl TreeSink for Tree {
    type Handle = usize;
    type Output = Self;
    type ElemName<'a> = &'a QualName;

    fn finish(self) -> Self {
        self
    }

    fn parse_error(&self, _message: Cow<'static, str>) {}

    fn get_document(&self) -> usize {
        DOCUMENT
    }

    fn elem_name<'a>(&'a self, target: &'a usize) -> &'a QualName {
        match self.nodes.borrow()[*target].data {
            Data::Element { name, .. } => self.name(name),
            _ => panic!("not an element"),
        }
    }

    fn create_element(&self, name: QualName, attrs: Vec<Attribute>, flags: ElementFlags) -> usize {
        let contents = flags.template.then(|| self.add(Data::Fragment));
        let mut names = self.names.borrow_mut();
        names.push(Box::new(name));
        let name = names.len() - 1;
        drop(names);
        self.add(Data::Element {
            name,
            attrs,
            contents,
        })
    }

    fn create_comment(&self, text: StrTendril) -> usize {
        self.add(Data::Comment(text))
    }

    fn create_pi(&self, _target: StrTendril, data: StrTendril) -> usize {
        // HTML has no processing instructions; html5ever never asks for one when parsing it.
        self.add(Data::Comment(data))
    }

    fn append(&self, parent: &usize, child: NodeOrText<usize>) {
        self.insert(*parent, None, child);
    }

    fn append_based_on_parent_node(
        &self,
        element: &usize,
        prev_element: &usize,
        child: NodeOrText<usize>,
    ) {
        if self.nodes.borrow()[*element].parent.is_some() {
            self.append_before_sibling(element, child);
        } else {
            self.append(prev_element, child);
        }
    }

    fn append_doctype_to_document(&self, _: StrTendril, _: StrTendril, _: StrTendril) {}

    fn get_template_contents(&self, target: &usize) -> usize {
        match self.nodes.borrow()[*target].data {
            Data::Element {
                contents: Some(contents),
                ..
            } => contents,
            _ => panic!("not a template"),
        }
    }

    fn same_node(&self, x: &usize, y: &usize) -> bool {
        x == y
    }

    fn set_quirks_mode(&self, mode: QuirksMode) {
        self.quirks.set(mode);
    }

    fn append_before_sibling(&self, sibling: &usize, new_node: NodeOrText<usize>) {
        let nodes = self.nodes.borrow();
        let Some(parent) = nodes[*sibling].parent else {
            return;
        };
        let at = nodes[parent]
            .children
            .iter()
            .position(|child| child == sibling)
            .unwrap_or(0);
        drop(nodes);
        if let NodeOrText::AppendNode(node) = &new_node {
            // A node moved within the same parent shifts the position when it came before.
            let mut nodes = self.nodes.borrow_mut();
            Self::detach(&mut nodes, *node);
            let at = nodes[parent]
                .children
                .iter()
                .position(|child| child == sibling)
                .unwrap_or(at);
            drop(nodes);
            self.insert(parent, Some(at), new_node);
            return;
        }
        self.insert(parent, Some(at), new_node);
    }

    fn add_attrs_if_missing(&self, target: &usize, attrs: Vec<Attribute>) {
        let mut nodes = self.nodes.borrow_mut();
        if let Data::Element {
            attrs: existing, ..
        } = &mut nodes[*target].data
        {
            for attr in attrs {
                if !existing.iter().any(|old| old.name == attr.name) {
                    existing.push(attr);
                }
            }
        }
    }

    fn remove_from_parent(&self, target: &usize) {
        Self::detach(&mut self.nodes.borrow_mut(), *target);
    }

    fn reparent_children(&self, node: &usize, new_parent: &usize) {
        let mut nodes = self.nodes.borrow_mut();
        let children = std::mem::take(&mut nodes[*node].children);
        for &child in &children {
            nodes[child].parent = Some(*new_parent);
        }
        nodes[*new_parent].children.extend(children);
    }
}
