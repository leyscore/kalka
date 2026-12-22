//! What an element and all in it are, for a caller that has to know more than their places: which
//! element, which attributes and which words.

use super::{NodeKind, Source};
use crate::json::Json;

impl Source {
    /// An element, or a text, and all in it in document order, as a JSON array: the `id` of each,
    /// its `parent`'s, whether the text of the page says it (`written`), and either its `name` and
    /// `attributes`, as a browser reads them, or its `text`. Comments are left out, and with
    /// `alone` so is all in it. Nothing for an id the page does not have.
    pub fn tell(&self, id: u32, alone: bool) -> String {
        let mut json = Json::new();
        json.begin_array();
        if let Some(index) = self.index_of(id) {
            self.write_element(index, alone, &mut json);
        }
        json.end_array();
        json.finish()
    }

    fn write_element(&self, index: usize, alone: bool, json: &mut Json) {
        let node = &self.nodes[index];
        if !matches!(node.kind, NodeKind::Comment(_)) {
            json.begin_object();
            json.key("id").number(f64::from(node.id));
            let parent = node.parent.map(|parent| f64::from(self.nodes[parent].id));
            json.key("parent").number_or_null(parent);
            json.key("written").bool(node.range.is_some());
            match &node.kind {
                NodeKind::Element {
                    name, attributes, ..
                } => {
                    json.key("name").string(name);
                    json.key("attributes").begin_object();
                    for (name, value) in attributes {
                        json.key(name).string(value);
                    }
                    json.end_object();
                }
                NodeKind::Text(text) => {
                    json.key("text").string(text);
                }
                NodeKind::Root | NodeKind::Comment(_) => {}
            }
            json.end_object();
        }
        if alone {
            return;
        }
        for &child in &node.children {
            self.write_element(child, alone, json);
        }
    }
}
