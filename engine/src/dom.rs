//! Document tree: a simple array of nodes linked by index.

use std::rc::Rc;

pub type NodeId = usize;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Ns {
    Html,
    Svg,
    MathMl,
    /// Another namespace, by its fingerprint; 0: none.
    Other(u32),
}

#[derive(Clone, Debug)]
pub struct Elem {
    pub name: String,
    pub ns: Ns,
    pub attrs: Vec<(String, String)>,
}

impl Ns {
    pub fn of(uri: &str) -> Ns {
        match uri {
            "http://www.w3.org/1999/xhtml" => Ns::Html,
            "http://www.w3.org/2000/svg" => Ns::Svg,
            "http://www.w3.org/1998/Math/MathML" => Ns::MathMl,
            u => Ns::Other(u.bytes().fold(0, |h: u32, b| (h ^ b as u32 ^ 0x9e37).wrapping_mul(0x0100_0193))),
        }
    }
}
impl Elem {
    pub fn attr(&self, n: &str) -> Option<&str> {
        self.attrs.iter().find(|a| a.0 == n).map(|a| a.1.as_str())
    }
}

#[derive(Clone, Debug)]
pub enum Kind {
    Document,
    Element(Elem),
    Text(String),
    Comment,
    ProcessingInstruction(String),
    /// Root of a declarative shadow tree, attached to its host by `Dom::shadow`.
    ShadowRoot,
}

#[derive(Clone, Debug)]
pub struct Node {
    pub parent: Option<NodeId>,
    pub children: Vec<NodeId>,
    pub kind: Kind,
}

/// The nodes, copied at the first write: a page can show the previous state while the next one is prepared.
#[derive(Clone, Default, Debug)]
pub struct Nodes(Vec<Rc<Node>>);
impl Nodes {
    pub fn len(&self) -> usize {
        self.0.len()
    }
    pub fn iter(&self) -> impl Iterator<Item = &Node> {
        self.0.iter().map(|n| &**n)
    }
}
impl std::ops::Index<NodeId> for Nodes {
    type Output = Node;
    fn index(&self, n: NodeId) -> &Node {
        &self.0[n]
    }
}
impl std::ops::IndexMut<NodeId> for Nodes {
    fn index_mut(&mut self, n: NodeId) -> &mut Node {
        Rc::make_mut(&mut self.0[n])
    }
}

#[derive(Clone, Default, Debug)]
pub struct Dom {
    pub nodes: Nodes,
    pub quirks: bool,
    pub limited_quirks: bool,
    pub xml: bool,
    pub shadow: crate::hash::HashMap<NodeId, NodeId>,
    /// Attributes replaced by the animations of an SVG drawing
    pub over: Option<crate::smil::Over>,
}

impl Dom {
    pub fn new() -> Dom {
        let mut d = Dom::default();
        d.push(Kind::Document);
        d
    }
    pub fn push(&mut self, kind: Kind) -> NodeId {
        self.nodes.0.push(Rc::new(Node { parent: None, children: vec![], kind }));
        self.nodes.len() - 1
    }
    pub fn append(&mut self, parent: NodeId, child: NodeId) {
        self.detach(child);
        self.nodes[child].parent = Some(parent);
        self.nodes[parent].children.push(child);
    }
    pub fn insert_before(&mut self, parent: NodeId, child: NodeId, before: NodeId) {
        self.detach(child);
        let i = self.nodes[parent].children.iter().position(|&c| c == before).unwrap_or(self.nodes[parent].children.len());
        self.nodes[child].parent = Some(parent);
        self.nodes[parent].children.insert(i, child);
    }
    pub fn detach(&mut self, child: NodeId) {
        if let Some(p) = self.nodes[child].parent.take() {
            self.nodes[p].children.retain(|&c| c != child);
        }
    }
    pub fn elem(&self, n: NodeId) -> Option<&Elem> {
        match &self.nodes[n].kind {
            Kind::Element(e) => Some(e),
            _ => None,
        }
    }
    pub fn name(&self, n: NodeId) -> &str {
        self.elem(n).map(|e| e.name.as_str()).unwrap_or("")
    }
    pub fn is_html(&self, n: NodeId, name: &str) -> bool {
        self.elem(n).is_some_and(|e| e.ns == Ns::Html && e.name == name)
    }
    pub fn attr(&self, n: NodeId, a: &str) -> Option<&str> {
        if let Some(v) = self.over.as_ref().and_then(|o| o.get(&n)?.iter().find(|x| x.0 == a)) {
            return Some(&v.1);
        }
        self.elem(n).and_then(|e| e.attr(a))
    }
    pub fn parent(&self, n: NodeId) -> Option<NodeId> {
        self.nodes[n].parent
    }
    /// Parent element; a shadow tree goes up to its host.
    pub fn parent_elem(&self, n: NodeId) -> Option<NodeId> {
        self.nodes[n].parent.filter(|&p| matches!(self.nodes[p].kind, Kind::Element(_)))
    }
    pub fn text_of(&self, n: NodeId) -> String {
        let mut s = String::new();
        self.collect_text(n, &mut s);
        s
    }
    fn collect_text(&self, n: NodeId, s: &mut String) {
        if let Kind::Text(t) = &self.nodes[n].kind {
            s.push_str(t)
        }
        for &c in &self.nodes[n].children {
            self.collect_text(c, s)
        }
    }
    pub fn root(&self) -> Option<NodeId> {
        self.nodes[0].children.iter().copied().find(|&c| self.elem(c).is_some())
    }
    pub fn walk(&self, n: NodeId, f: &mut dyn FnMut(NodeId)) {
        f(n);
        for &c in &self.nodes[n].children {
            self.walk(c, f)
        }
        if let Some(&s) = self.shadow.get(&n) {
            self.walk(s, f)
        }
    }
    /// Like `walk`, without entering shadow trees.
    pub fn walk_tree(&self, n: NodeId, f: &mut dyn FnMut(NodeId)) {
        f(n);
        for &c in &self.nodes[n].children {
            self.walk_tree(c, f)
        }
    }
    /// The node and those that contain it, from the nearest to the root.
    pub fn ups(&self, n: NodeId) -> impl Iterator<Item = NodeId> + '_ {
        std::iter::successors(Some(n), |&x| self.nodes[x].parent)
    }
    /// Is the node in the document? A removed node keeps its number.
    pub fn held(&self, n: NodeId) -> bool {
        let top = self.ups(n).last();
        top == Some(0) || matches!(top.map(|t| &self.nodes[t].kind), Some(Kind::ShadowRoot))
    }
    /// Copies a piece of another document under `parent`.
    pub fn graft(&mut self, from: &Dom, n: NodeId, parent: NodeId, before: Option<NodeId>) -> NodeId {
        let k = self.push(from.nodes[n].kind.clone());
        match before {
            Some(b) => self.insert_before(parent, k, b),
            None => self.append(parent, k),
        }
        for &c in &from.nodes[n].children {
            self.graft(from, c, k, None);
        }
        k
    }
    /// HTML of a node, tag included.
    pub fn html(&self, n: NodeId, o: &mut String) {
        let esc = |s: &str, q: bool, o: &mut String| {
            for c in s.chars() {
                match c {
                    '&' => o.push_str("&amp;"),
                    '\u{a0}' => o.push_str("&nbsp;"),
                    '"' if q => o.push_str("&quot;"),
                    '<' if !q => o.push_str("&lt;"),
                    '>' if !q => o.push_str("&gt;"),
                    c => o.push(c),
                }
            }
        };
        match &self.nodes[n].kind {
            Kind::Text(t) => {
                let raw = self.nodes[n].parent.is_some_and(|p| ["style", "script", "xmp", "iframe", "noembed", "noframes", "plaintext"].iter().any(|x| self.is_html(p, x)));
                if raw && !self.xml { o.push_str(t) } else { esc(t, false, o) }
            }
            Kind::Element(e) => {
                o.push('<');
                o.push_str(&e.name);
                for (k, v) in &e.attrs {
                    o.push(' ');
                    o.push_str(k);
                    o.push_str("=\"");
                    esc(v, true, o);
                    o.push('"')
                }
                o.push('>');
                const VOID: [&str; 14] = ["area", "base", "br", "col", "embed", "frame", "hr", "img", "input", "link", "meta", "source", "track", "wbr"];
                if e.ns == Ns::Html && VOID.contains(&e.name.as_str()) {
                    return;
                }
                for &c in &self.nodes[n].children {
                    self.html(c, o)
                }
                o.push_str("</");
                o.push_str(&e.name);
                o.push('>')
            }
            Kind::Document | Kind::ShadowRoot => {
                for &c in &self.nodes[n].children {
                    self.html(c, o)
                }
            }
            _ => {}
        }
    }
    pub fn by_id(&self, id: &str) -> Option<NodeId> {
        (0..self.nodes.len()).find(|&n| self.attr(n, "id") == Some(id) && self.held(n))
    }
}
