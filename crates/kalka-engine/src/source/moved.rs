//! Elements put somewhere else in the page: written, moved or copied before another.

use super::{Node, NodeKind, Refusal, Source};

/// Whether a node is more than the line break before one.
fn shows(node: &Node) -> bool {
    match &node.kind {
        NodeKind::Element { .. } => true,
        NodeKind::Text(text) => !text.trim_ascii().is_empty(),
        _ => false,
    }
}

impl Source {
    /// Writes `html` in an element before `next`, one of its children or something in one, or
    /// after the last child when there is none.
    pub fn insert_before(
        &mut self,
        parent: u32,
        next: Option<u32>,
        html: &str,
    ) -> Result<(), Refusal> {
        let index = self.index_of(parent).ok_or(Refusal::NotFound)?;
        let position = next
            .and_then(|next| self.child_holding(index, next))
            .and_then(|child| self.shown_children(index).position(|at| at == child))
            .unwrap_or(usize::MAX);
        self.insert(parent, position, html)
    }

    /// Takes an element from where it is and writes it as it was in `parent`. It and all in it
    /// keep their ids.
    pub fn relocate(&mut self, id: u32, parent: u32, next: Option<u32>) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let range = self.nodes[index].range.clone().ok_or(Refusal::NotWritten)?;
        let html = self.text[range].to_string();
        let ids = self.subtree(index);
        let mut moved = self.clone();
        moved.remove(id)?;
        let first = moved.next_id;
        moved.insert_before(parent, next.filter(|&next| next != id), &html)?;
        // The line break before it is new too.
        let written = moved
            .nodes
            .iter()
            .position(|node| node.id >= first && shows(node))
            .ok_or(Refusal::Misread)?;
        let written = moved.subtree(written);
        if written.len() != ids.len() {
            return Err(Refusal::Misread);
        }
        for (new, old) in written.into_iter().zip(ids) {
            let at = moved.index_of(new).ok_or(Refusal::Misread)?;
            moved.nodes[at].id = old;
        }
        *self = moved;
        Ok(())
    }

    /// Writes an element again in `parent`, as it is written now.
    pub fn copy(&mut self, id: u32, parent: u32, next: Option<u32>) -> Result<(), Refusal> {
        let index = self.index_of(id).ok_or(Refusal::NotFound)?;
        let range = self.nodes[index].range.clone().ok_or(Refusal::NotWritten)?;
        let html = self.text[range].to_string();
        self.insert_before(parent, next, &html)
    }

    /// The ids of a node and all in it, in document order.
    pub(super) fn subtree(&self, index: usize) -> Vec<u32> {
        let mut ids = vec![self.nodes[index].id];
        for &child in &self.nodes[index].children {
            ids.extend(self.subtree(child));
        }
        ids
    }

    /// The child of the node at `index` that is `id` or has it inside.
    fn child_holding(&self, index: usize, id: u32) -> Option<usize> {
        let mut at = self.index_of(id)?;
        while let Some(parent) = self.nodes[at].parent {
            if parent == index {
                return Some(at);
            }
            at = parent;
        }
        None
    }
}
