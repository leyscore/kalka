// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The scenes of a film as small pictures, drawn again on a thread of their own once what they show has changed.
use crate::export::{Told, excerpt, took, work};
use crate::{Kalka, files::Files};
use kalka_doc::{Change, Cursor, Doc, Id};
use kalka_export::Bitmap;
use kalka_gfx::Gpu;
use kalka_ui::{Ink, Picture};
use std::collections::{HashMap, HashSet};
use std::sync::Arc;

/// How high they are, in pixels: twice what the line of the scenes shows.
const HIGH: f32 = 96.0;

#[derive(Clone, Copy)]
pub(super) struct Thumb {
    pub picture: Picture,
    /// How wide it is for its height.
    pub wide: f32,
    /// What goes on past its sides.
    pub ground: Ink,
}
#[derive(Default)]
pub(super) struct Thumbs {
    of: Option<Arc<Files>>,
    here: HashMap<Id, Thumb>,
    /// Those that are as the document is.
    fresh: HashSet<Id>,
    read: Option<Cursor>,
    drawing: Told<(Id, Option<Bitmap>)>,
}
impl Thumbs {
    pub fn get(&self, id: Id) -> Option<Thumb> {
        self.here.get(&id).copied()
    }
    pub fn clear(&mut self, gpu: &mut Gpu) {
        self.here.drain().for_each(|t| gpu.free(t.1.picture));
        *self = Thumbs::default()
    }
    /// Forgets those that changed.
    fn follow(&mut self, d: &Doc) {
        let Some(c) = self.read.replace(d.cursor()).filter(|c| *c != d.cursor()) else { return };
        for x in d.changes_since(c) {
            match x {
                Change::Attr(i, _) | Change::Text(i) | Change::Inserted { parent: i, .. } | Change::Removed { parent: i, .. } => _ = d.artboard_of(*i).map(|a| self.fresh.remove(&a)),
                Change::All => self.fresh.clear(),
                Change::Placed(_) | Change::Pages | Change::TextFile => {}
            }
        }
    }
}

/// Before each frame while there is a film: one picture at a time.
pub(super) fn follow(k: &mut Kalka, frames: &[Id], gpu: &mut Gpu) {
    if frames.is_empty() {
        return if !k.proto.thumbs.here.is_empty() { k.proto.thumbs.clear(gpu) };
    }
    let files = k.now().files.clone();
    let mut s = std::mem::take(&mut k.proto.thumbs);
    if s.of.as_ref().is_none_or(|f| !Arc::ptr_eq(f, &files)) {
        s.clear(gpu);
        s.of = Some(files)
    }
    let d = &k.now().edit.doc;
    s.follow(d);
    if let Some((id, b)) = took(&mut s.drawing) {
        if let Some((b, p)) = b.and_then(|b| gpu.add(b.w, b.h, &b.pixels).map(|p| (b, p))) {
            // A little inside: its edge is perhaps only half covered.
            let at = ((b.h / 2 * b.w + (b.w / 2).min(2)) * 4) as usize;
            let ground = b.pixels.get(at..at + 4).map_or(Ink::CLEAR, |c| Ink::same(u32::from_be_bytes([c[0], c[1], c[2], c[3]])));
            if let Some(old) = s.here.insert(id, Thumb { picture: p, wide: b.w as f32 / b.h.max(1) as f32, ground }) {
                gpu.free(old.picture)
            }
        }
    }
    if s.drawing.is_none() && !d.is_editing() {
        let next = frames.iter().find(|f| !s.fresh.contains(f)).and_then(|f| Some((*f, excerpt(d, &[*f])?)));
        if let Some((id, part)) = next {
            s.fresh.insert(id);
            let load = k.load();
            let size = k.now().canvas.as_ref().and_then(|c| c.rect_of(d, id)).map_or((16.0, 9.0), |r| (r.w.max(1.0), r.h.max(1.0)));
            s.drawing = k.apart_deep(move || (id, work::shoot(&part, load, (HIGH / size.1).min(2.0), HIGH * 4.0).ok()))
        }
    }
    k.proto.thumbs = s
}
