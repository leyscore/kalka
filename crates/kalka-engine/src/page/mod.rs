//! Reading a Kalka folder's pages: each page's HTML parsed as a browser parses it, with html5ever,
//! and handed to JavaScript in one answer shaped as the layer reader walks it.

pub(crate) mod markup;
mod style;
pub(crate) mod tree;

use html5ever::interface::QualName;
use html5ever::tendril::TendrilSink;
use html5ever::{ns, parse_document, Attribute, ParseOpts};

use crate::json::Json;
use tree::{Data, Tree, DOCUMENT};

/// What the reader needs to know to tell a layer's element from markup it keeps as written.
struct Config<'a> {
    /// The attribute naming a layer's type, such as `data-kalka-type`.
    type_attribute: &'a str,
    id_attribute: &'a str,
    /// The attribute of a `<template>` holding a layer's children.
    children_of: &'a str,
    /// The attribute holding a layer's saved fields as JSON.
    props: &'a str,
    /// Every type a layer can have, in capitals.
    layer_types: Vec<&'a str>,
}

/// Elements that are document plumbing, never layers.
const KEPT_ELEMENTS: [&str; 7] = ["script", "style", "link", "meta", "noscript", "br", "base"];

fn attr<'a>(attrs: &'a [Attribute], name: &str) -> Option<&'a str> {
    attrs
        .iter()
        .find(|attr| &*attr.name.local == name)
        .map(|attr| &*attr.value)
}

impl Config<'_> {
    fn is_layer_type(&self, value: &str) -> bool {
        let wanted = value.to_uppercase().replace('-', "_");
        self.layer_types.iter().any(|&kind| kind == wanted)
    }

    /// Whether the reader keeps an element as written rather than reading it as a layer, as
    /// `isKept` in `layers-read.ts` decides: plumbing, a custom element, a template that holds
    /// no layer's children, a type it does not know, or a drawing Kalka did not write.
    fn is_kept(&self, tag: &str, attrs: &[Attribute]) -> bool {
        if KEPT_ELEMENTS.contains(&tag) || tag.contains('-') {
            return true;
        }
        if tag == "template" {
            return attr(attrs, self.children_of).is_none();
        }
        if let Some(kind) = attr(attrs, self.type_attribute) {
            return !self.is_layer_type(kind);
        }
        attr(attrs, self.id_attribute).is_none() && tag == "svg"
    }
}

/// The request is `[u32 length][names joined by NUL][page HTML in UTF-8]`, the names being the
/// type attribute, the id attribute, the children-of attribute, the props attribute, then every
/// layer type. The answer is JSON:
///
/// ```text
/// { "head": Fragment | null, "body": Element }
/// Fragment = { "children": [Node], "comments"?: [[index, text]] }
/// Element  = { "type": "element", "tagName", "attrs": {}, "inlineStyle": {}, "props"?,
///              "children": [Node], "comments"?, "content"?: Fragment, "html"?: string }
/// Text     = { "type": "text", "text" }
/// ```
///
/// `attrs` leaves out `style`, read into `inlineStyle`, and the props attribute when it holds
/// valid JSON, which is `props` itself, parsed once with the answer.
/// Children are elements and text; a comment sits apart, at the index of the child it comes
/// before. A template's children are in `content`, its own `children` empty. An element the
/// reader keeps as written, and every element of `<head>`, carries its markup as `html`.
pub fn parse_packed(input: &[u8]) -> Result<Vec<u8>, String> {
    let (names, html) = crate::kiwi::take_part(input)?;
    let names = std::str::from_utf8(names).map_err(|_| "The names are not UTF-8".to_string())?;
    let mut names = names.split('\0');
    let mut next = || {
        names
            .next()
            .ok_or_else(|| "The request lacks a name".to_string())
    };
    let config = Config {
        type_attribute: next()?,
        id_attribute: next()?,
        children_of: next()?,
        props: next()?,
        layer_types: names.collect(),
    };
    // A byte order mark is the decoder's, not the page's, as `TextDecoder` takes it.
    let html = html.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(html);
    let tree = parse_document(Tree::new(), ParseOpts::default())
        .from_utf8()
        .one(html);
    let nodes = tree.nodes.borrow();
    Page {
        tree: &tree,
        nodes: &nodes,
        config: &config,
        json: Json::new(),
    }
    .write()
}

struct Page<'a> {
    tree: &'a Tree,
    nodes: &'a [tree::Node],
    config: &'a Config<'a>,
    json: Json,
}

impl<'a> Page<'a> {
    fn element(&self, node: usize) -> Option<(&'a QualName, &'a [Attribute])> {
        match &self.nodes[node].data {
            Data::Element { name, attrs, .. } => Some((self.tree.name(*name), attrs)),
            _ => None,
        }
    }

    fn child_named(&self, parent: usize, tag: &str) -> Option<usize> {
        self.nodes[parent].children.iter().copied().find(|&child| {
            self.element(child)
                .is_some_and(|(name, _)| name.ns == ns!(html) && &*name.local == tag)
        })
    }

    fn write(mut self) -> Result<Vec<u8>, String> {
        let html = self.child_named(DOCUMENT, "html");
        let head = html.and_then(|html| self.child_named(html, "head"));
        let body = html
            .and_then(|html| self.child_named(html, "body"))
            .ok_or_else(|| "A page has no <body>".to_string())?;
        self.json.begin_object().key("head");
        match head {
            Some(head) => self.fragment(head, true),
            None => {
                self.json.null();
            }
        }
        self.json.key("body");
        self.node(body, false);
        self.json.end_object();
        Ok(std::mem::take(&mut self.json).finish().into_bytes())
    }

    /// A parent's children, then its comments, as the keys of the object being written.
    fn children(&mut self, parent: usize, keep_all: bool) {
        let mut comments = Vec::new();
        self.json.key("children").begin_array();
        let mut index = 0;
        let nodes = self.nodes;
        for &child in &nodes[parent].children {
            if let Data::Comment(text) = &nodes[child].data {
                comments.push((index, &**text));
                continue;
            }
            self.node(child, keep_all);
            index += 1;
        }
        self.json.end_array();
        if comments.is_empty() {
            return;
        }
        self.json.key("comments").begin_array();
        for (index, text) in comments {
            self.json.begin_array();
            self.json.number(index as f64).string(text);
            self.json.end_array();
        }
        self.json.end_array();
    }

    fn fragment(&mut self, parent: usize, keep_all: bool) {
        self.json.begin_object();
        self.children(parent, keep_all);
        self.json.end_object();
    }

    /// An element or a text; `keep_all` writes every element's markup, as `<head>` needs.
    fn node(&mut self, node: usize, keep_all: bool) {
        let nodes = self.nodes;
        let (name, attrs, contents) = match &nodes[node].data {
            Data::Text(text) => {
                self.json.begin_object();
                self.json.key("type").string("text");
                self.json.key("text").string(text);
                self.json.end_object();
                return;
            }
            Data::Element {
                name,
                attrs,
                contents,
            } => (self.tree.name(*name), attrs, *contents),
            _ => return,
        };
        let tag = &*name.local;
        self.json.begin_object();
        self.json.key("type").string("element");
        self.json.key("tagName").string(tag);
        self.json.key("attrs").begin_object();
        let mut props = None;
        for attr in attrs {
            let name = &*attr.name.local;
            // An attribute in a namespace, such as `xlink:href`, is never one of these.
            if attr.name.ns == ns!() && name == "style" {
                continue;
            }
            if attr.name.ns == ns!()
                && name == self.config.props
                && crate::json_parse::parse(&attr.value).is_some()
            {
                props = Some(&*attr.value);
                continue;
            }
            self.json.key(name).string(&attr.value);
        }
        self.json.end_object();
        if let Some(props) = props {
            self.json.key("props").raw(props);
        }
        self.json.key("inlineStyle").begin_object();
        if let Some(text) = attr(attrs, "style") {
            for (property, value) in style::declarations(text) {
                self.json.key(&property).string(&value);
            }
        }
        self.json.end_object();
        if let Some(contents) = contents {
            self.json.key("children").begin_array().end_array();
            self.json.key("content");
            self.fragment(contents, false);
        } else {
            self.children(node, false);
        }
        if keep_all || self.config.is_kept(tag, attrs) {
            let html = markup::outer(self.tree, nodes, node);
            self.json.key("html").string(&html);
        }
        self.json.end_object();
    }
}

#[cfg(test)]
mod tests;
