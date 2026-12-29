// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The screens a page is looked at on, and the strip that goes from one to the other. A design has an artboard for
//! each, a site one page that all of them show: only what a click does differs.
use crate::t;
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Ui, bx};
use std::hash::Hash;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Default)]
pub enum Size {
    #[default]
    Computer,
    Tablet,
    Phone,
}
impl Size {
    pub const ALL: [Size; 3] = [Size::Computer, Size::Tablet, Size::Phone];
    /// The one a width belongs to.
    pub fn of(width: f32) -> Size {
        if width >= 1024.0 {
            Size::Computer
        } else if width >= 600.0 {
            Size::Tablet
        } else {
            Size::Phone
        }
    }
    pub fn icon(self) -> Icon {
        [Icon::Monitor, Icon::Tablet, Icon::Phone][self as usize]
    }
    pub fn name(self) -> &'static str {
        t(["Desktop", "Tablet", "Phone"][self as usize])
    }
}

/// One of the screens of the strip.
#[derive(Clone, Copy, Debug)]
pub struct Choice {
    pub size: Size,
    pub on: bool,
    /// Without it, the icon is pale: a click makes it.
    pub there: bool,
    /// Something looks otherwise there: a dot says so.
    pub own: bool,
}

/// The strip, as wide as `cell` for each screen.
pub fn view<M: Clone>(ui: &mut Ui<M>, key: impl Hash, cell: f32, all: &[Choice], msg: impl Fn(Size) -> M) {
    ui.row(key, bx().size(cell * all.len() as f32 + 4.0, 28.0).pad(2.0).round(6.0).bg(SEGMENT), |ui| {
        for c in all {
            let look = bx().fill().center().round(4.0);
            ui.row(c.size as u8, if c.on { look.glides(SEGMENT_ON) } else { look.hover(FIELD_HOVER) }, |ui| {
                ui.icon(c.size.icon(), 14.0, if c.on { INK } else if c.there { INK_MUTED } else { INK_MUTED.fade(0.45) });
                if c.own {
                    ui.rect("own", bx().size(5.0, 5.0).round(2.5).bg(ACCENT).float(Float::At(cell / 2.0 + 7.0, 4.0)));
                }
            })
            .on_click(msg(c.size))
            .tip(c.size.name(), "");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::Size::{self, *};

    #[test]
    fn a_width_belongs_to_one_screen() {
        assert_eq!([1440.0, 1024.0, 810.0, 768.0, 600.0, 390.0].map(Size::of), [Computer, Computer, Tablet, Tablet, Tablet, Phone])
    }
}
