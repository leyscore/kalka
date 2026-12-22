//! An element written again whole, as an agent sends it back: what is still there keeps its id.

use super::edit::{same_kind, spliced, Splice};
use super::{Node, NodeKind, Refusal, Source};

/// Whether a node can be one that was there before.
type Likeness<'a> = dyn Fn(&Node, &Node) -> bool + 'a;

impl Source {
    /// Writes `html` where an element is, or in place of the whole page for the document's id.
    /// The elements of it that were there before, changed or not, keep their ids.
    pub fn replace(&mut self, id: u32, html: &str) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let range = match &self.nodes[index].kind {
            NodeKind::Root => 0..self.text.len(),
            _ => self.nodes[index].range.clone().ok_or(Refusal::NotWritten)?,
        };
        let with = html.to_string();
        let mut next = Source::new(spliced(&self.text, &Splice { range, with }));
        next.next_id = self.next_id;
        let mut ids = vec![None; next.nodes.len()];
        next.recognize(0, self, 0, &mut ids);
        for (node, known) in next.nodes.iter_mut().zip(ids) {
            node.id = known.unwrap_or(next.next_id);
            next.next_id += u32::from(known.is_none());
        }
        if !next.holds_all_of(self, &[id]) {
            return Err(Refusal::Misread);
        }
        *self = next;
        Ok(())
    }

    /// Finds what the node at `index` and all in it were in `old`, it being the one at `was`.
    fn recognize(&self, index: usize, old: &Source, was: usize, ids: &mut [Option<u32>]) {
        ids[index] = Some(old.nodes[was].id);
        let mut left = old.nodes[was].children.clone();
        let mut pairs = vec![None; self.nodes[index].children.len()];
        // One left as it was is surely the same; then one of the same class, then of the same name.
        let likeness: [&Likeness; 3] = [
            &|new, before| match (&new.range, &before.range) {
                (Some(new), Some(before)) => self.text[new.clone()] == old.text[before.clone()],
                _ => false,
            },
            &|new, before| same_kind(new, before) && class(new) == class(before),
            &same_kind,
        ];
        for alike in likeness {
            for (&child, pair) in self.nodes[index].children.iter().zip(&mut pairs) {
                if pair.is_some() {
                    continue;
                }
                let new = &self.nodes[child];
                if let Some(at) = left.iter().position(|&at| alike(new, &old.nodes[at])) {
                    *pair = Some(left.remove(at));
                }
            }
        }
        for (&child, pair) in self.nodes[index].children.iter().zip(pairs) {
            if let Some(was) = pair {
                self.recognize(child, old, was, ids);
            }
        }
    }
}

fn class(node: &Node) -> Option<&str> {
    match &node.kind {
        NodeKind::Element { attributes, .. } => attributes
            .iter()
            .find(|(name, _)| name == "class")
            .map(|(_, value)| value.as_str()),
        _ => None,
    }
}
