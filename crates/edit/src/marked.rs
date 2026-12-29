// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Which layers of the page have something of their own to show over the design.
use crate::{Editor, is_frame};
use kalka_doc::{Doc, Id, name};

/// Found again when the document changed, not for each frame: it reads the whole page.
#[derive(Default)]
pub struct Marked {
    of: Option<(u64, Id)>,
    pub guides: Vec<Id>,
    pub grids: Vec<Id>,
    /// Layers that cut those over them to their shape.
    pub masks: Vec<Id>,
}

impl Marked {
    /// Once a frame. `rests`: a gesture goes on, which changes none of it.
    pub fn find(&mut self, d: &Doc, body: Id, rests: bool) -> bool {
        let now = Some((d.rev(), body));
        if self.of == now || self.of.is_some_and(|m| m.1 == body) && rests {
            return false;
        }
        let mut m = Marked { of: now, ..Marked::default() };
        for id in d.walk(body) {
            let p = d.attr(id, name::KALKA_PROPS);
            if p.is_empty() {
                continue;
            }
            if p.contains("\"guides\"") {
                m.guides.push(id)
            }
            if is_mask(d, id) && !d.has_attr(id, name::HIDDEN) {
                m.masks.push(id)
            }
            if p.contains("\"layoutGrids\"") && !d.up(id).any(|i| d.has_attr(i, name::HIDDEN)) {
                m.grids.push(id)
            }
        }
        *self = m;
        true
    }
}
/// A frame with a corner layers and guides are placed from: not a group, nor a frame that is empty.
pub fn is_ground(d: &Doc, id: Id) -> bool {
    is_frame(d, id) && !matches!(crate::flow::kind_of(d, id), "group" | "section") && (d.is_artboard(id) || d.layers(id).next().is_some())
}
pub fn is_mask(d: &Doc, id: Id) -> bool {
    d.attr(id, name::KALKA_PROPS).contains("\"isMask\":true")
}

impl Editor {
    pub fn find_marked(&mut self) {
        let (body, rests) = (self.body(), self.is_busy());
        if self.marked.find(&self.doc, body, rests) && self.picked_guide().is_some_and(|(o, n)| !self.doc.has(o) || crate::guides_of(&self.doc, o).len() <= n) {
            self.unpick_guide()
        }
    }
    pub fn marked(&self) -> &Marked {
        &self.marked
    }
}
