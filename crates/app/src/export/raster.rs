// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers made one picture of themselves, and the frame that stands for the document.
use crate::bell::Tone;
use super::{Told, excerpt, targets, work};
use crate::words::say;
use crate::{Kalka, t};
use kalka_export::Failed;
use kalka_gfx::Rect;

/// What is being drawn: the file, the part of the canvas it shows, and the document at the time.
#[derive(Default)]
pub struct Raster {
    drawing: Told<Result<(Vec<u8>, [f32; 4]), Failed>>,
    of: (u64, u64),
}

#[cfg(test)]
impl Raster {
    pub fn is_done(&self) -> bool {
        self.drawing.is_none()
    }
}

impl Kalka {
    pub(crate) fn rasterize(&mut self) {
        let t = self.now();
        let of = (t.care.id, t.edit.doc.rev());
        let Some(part) = excerpt(&t.edit.doc, &targets(self)).filter(|_| t.edit.can_rasterize()) else { return };
        let load = self.load();
        self.export.raster = Raster { drawing: self.apart_deep(move || work::raster(&part, load)), of }
    }
    /// Puts the picture in the document once it is drawn.
    pub(super) fn rastered(&mut self) {
        let Some(r) = super::took(&mut self.export.raster.drawing) else { return };
        // The document of another window or tab is left alone.
        if self.tabs.is_empty() || self.now().care.id != self.export.raster.of.0 {
            return;
        }
        // Something changed in between: the picture is of what was.
        if self.now().edit.doc.rev() != self.export.raster.of.1 {
            return self.rasterize();
        }
        match r {
            Ok((bytes, [x, y, w, h])) => {
                let file = kalka_files::asset_path(&bytes);
                self.now().files.add(&file, &bytes);
                self.now_mut().with_sight(|e, s| e.rasterize(s, &format!("../{file}"), Rect::new(x, y, w, h)));
            }
            Err(e) => self.say_so(Tone::Wrong, t(e.0).into()),
        }
    }
    /// Has the selected frame stand for the document, or no longer when it does.
    pub(crate) fn turn_thumbnail(&mut self) {
        let e = &mut self.now_mut().edit;
        let one = e.one();
        let is_it = one.is_some() && one == kalka_files::thumbnail(&e.doc);
        let words = if is_it {
            kalka_files::set_thumbnail(&mut e.doc, None);
            t("The file's thumbnail is the default again.").into()
        } else if one.is_some() && kalka_files::set_thumbnail(&mut e.doc, one) {
            say("“{0}” is now the file's thumbnail.", &[&one.map(|i| e.doc.layer_name(i)).unwrap_or_default()])
        } else {
            t("Select one frame, section or component at the top of a page.").into()
        };
        self.notice = Some(words)
    }
}
