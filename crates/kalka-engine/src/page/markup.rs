//! An element written back as HTML, byte for byte as parse5's `serializeOuter` writes it, so
//! markup Kalka keeps comes out the same whichever parser read it. html5ever's own serializer
//! differs: it escapes `<` and `>` in attribute values.

use html5ever::{ns, Namespace};

use super::tree::{Data, Node, Tree};

pub(crate) const VOID_ELEMENTS: [&str; 18] = [
    "area", "base", "basefont", "bgsound", "br", "col", "embed", "frame", "hr", "img", "input",
    "keygen", "link", "meta", "param", "source", "track", "wbr",
];

/// Elements whose text is written as it is, scripting being on as parse5 has it by default.
const UNESCAPED_TEXT: [&str; 8] = [
    "style",
    "script",
    "xmp",
    "iframe",
    "noembed",
    "noframes",
    "plaintext",
    "noscript",
];

fn escape(out: &mut String, text: &str, attribute: bool) {
    for ch in text.chars() {
        match ch {
            '&' => out.push_str("&amp;"),
            '\u{a0}' => out.push_str("&nbsp;"),
            '"' if attribute => out.push_str("&quot;"),
            '<' if !attribute => out.push_str("&lt;"),
            '>' if !attribute => out.push_str("&gt;"),
            ch => out.push(ch),
        }
    }
}

fn is_html(namespace: &Namespace) -> bool {
    *namespace == ns!(html)
}

pub fn outer(tree: &Tree, nodes: &[Node], node: usize) -> String {
    let mut out = String::new();
    write_node(tree, nodes, node, &mut out);
    out
}

fn write_children(tree: &Tree, nodes: &[Node], parent: usize, out: &mut String) {
    for &child in &nodes[parent].children {
        write_node(tree, nodes, child, out);
    }
}

fn write_node(tree: &Tree, nodes: &[Node], node: usize, out: &mut String) {
    match &nodes[node].data {
        Data::Element {
            name,
            attrs,
            contents,
        } => {
            let name = tree.name(*name);
            out.push('<');
            out.push_str(&name.local);
            for attr in attrs {
                out.push(' ');
                let qualified = &attr.name;
                if qualified.ns == ns!(xml) {
                    out.push_str("xml:");
                } else if qualified.ns == ns!(xmlns) {
                    if &*qualified.local != "xmlns" {
                        out.push_str("xmlns:");
                    }
                } else if qualified.ns == ns!(xlink) {
                    out.push_str("xlink:");
                } else if let Some(prefix) = &qualified.prefix {
                    out.push_str(prefix);
                    out.push(':');
                }
                out.push_str(&qualified.local);
                out.push_str("=\"");
                escape(out, &attr.value, true);
                out.push('"');
            }
            out.push('>');
            if is_html(&name.ns) && VOID_ELEMENTS.contains(&&*name.local) {
                return;
            }
            write_children(tree, nodes, contents.unwrap_or(node), out);
            out.push_str("</");
            out.push_str(&name.local);
            out.push('>');
        }
        Data::Text(text) => {
            let raw = nodes[node]
                .parent
                .is_some_and(|parent| match &nodes[parent].data {
                    Data::Element { name, .. } => {
                        let name = tree.name(*name);
                        is_html(&name.ns) && UNESCAPED_TEXT.contains(&&*name.local)
                    }
                    _ => false,
                });
            if raw {
                out.push_str(text);
            } else {
                escape(out, text, false);
            }
        }
        Data::Comment(text) => {
            out.push_str("<!--");
            out.push_str(text);
            out.push_str("-->");
        }
        Data::Document | Data::Fragment => {}
    }
}
