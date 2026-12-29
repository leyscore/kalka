// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The eight reactions in their colours: the fonts the interface draws with have none.
use kalka_gfx::Gpu;
use kalka_ui::{Picture, Ui, bx, txt};
use std::cell::Cell;

/// In the order of `kalka_notes::REACTIONS`.
const PICTURES: [&[u8]; 8] = [
    include_bytes!("emoji/1f44d.png"),
    include_bytes!("emoji/2764.png"),
    include_bytes!("emoji/1f602.png"),
    include_bytes!("emoji/1f389.png"),
    include_bytes!("emoji/1f440.png"),
    include_bytes!("emoji/1f64f.png"),
    include_bytes!("emoji/2705.png"),
    include_bytes!("emoji/1f525.png"),
];

#[derive(Default)]
pub struct Emoji {
    here: Vec<Option<Picture>>,
    wanted: Cell<bool>,
}

impl Emoji {
    /// Before a frame: they go to the card the first time one was to be shown. `true` when they just did.
    pub fn give(&mut self, gpu: &mut Gpu) -> bool {
        if !self.wanted.get() || !self.here.is_empty() {
            return false;
        }
        let one = |png: &&[u8]| {
            let mut i = image::load_from_memory(png).ok()?.into_rgba8();
            // The card takes colours already multiplied by how solid they are.
            i.pixels_mut().for_each(|p| (0..3).for_each(|c| p.0[c] = (p.0[c] as u16 * p.0[3] as u16 / 255) as u8));
            gpu.add(i.width(), i.height(), &i)
        };
        self.here = PICTURES.iter().map(one).collect();
        true
    }
    pub fn view<M>(&self, ui: &mut Ui<'_, M>, emoji: &str, side: f32) {
        self.wanted.set(true);
        // The heart is written with a mark or without.
        let same = |a: &str| a.trim_end_matches('\u{fe0f}') == emoji.trim_end_matches('\u{fe0f}');
        let known = kalka_notes::REACTIONS.iter().position(|r| same(r));
        match known.map(|i| self.here.get(i).copied().flatten()) {
            Some(Some(p)) => {
                ui.image("emoji", bx().size(side, side), p, 0.0);
            }
            Some(None) => {
                ui.rect("emoji", bx().size(side, side));
            }
            None => {
                ui.text(emoji, txt(side - 2.0));
            }
        }
    }
}
