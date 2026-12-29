// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The interface's colours, in both themes.
use kalka_gfx::Color;

/// A colour of the interface: what it is in the dark theme and in the light one.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Ink {
    pub dark: Color,
    pub light: Color,
}

impl Ink {
    pub const CLEAR: Ink = Ink::same(0);
    pub const WHITE: Ink = Ink::same(0xffffffff);
    pub const BLACK: Ink = Ink::same(0x000000ff);

    /// `0xRRGGBB` in the dark theme, then in the light one.
    pub const fn new(dark: u32, light: u32) -> Ink {
        Ink { dark: Color(dark << 8 | 255), light: Color(light << 8 | 255) }
    }
    /// `0xRRGGBBAA` whatever the theme: a colour of the person's document, or one that never changes.
    pub const fn same(c: u32) -> Ink {
        Ink { dark: Color(c), light: Color(c) }
    }
    /// `0xRRGGBBAA` in each theme.
    pub const fn over(dark: u32, light: u32) -> Ink {
        Ink { dark: Color(dark), light: Color(light) }
    }
    pub fn fade(self, a: f32) -> Ink {
        Ink { dark: self.dark.fade(a), light: self.light.fade(a) }
    }
    /// On the way to another one: 0 is this one, 1 the other.
    pub fn toward(self, o: Ink, t: f32) -> Ink {
        let mix = |a: Color, b: Color| {
            let (a, b) = (a.0.to_be_bytes().map(f32::from), b.0.to_be_bytes().map(f32::from));
            let alpha = a[3] + (b[3] - a[3]) * t;
            // What is clear has no colour of its own to give.
            let part = |i: usize| if alpha > 0.0 { (a[i] * a[3] * (1.0 - t) + b[i] * b[3] * t) / alpha } else { 0.0 };
            Color(u32::from_be_bytes([part(0), part(1), part(2), alpha].map(|v| v.round() as u8)))
        };
        if t <= 0.0 {
            return self;
        }
        if t >= 1.0 {
            return o;
        }
        Ink { dark: mix(self.dark, o.dark), light: mix(self.light, o.light) }
    }
    pub fn of(self, light: bool) -> Color {
        if light { self.light } else { self.dark }
    }
    pub(crate) fn is_clear(self) -> bool {
        self.dark.0 & 255 == 0
    }
}

impl From<Color> for Ink {
    fn from(c: Color) -> Ink {
        Ink::same(c.0)
    }
}

pub const PANEL: Ink = Ink::new(0x222224, 0xfbfbfa);
/// Behind everything: the window's bar and margins.
pub const GROUND: Ink = Ink::new(0x0e0e0f, 0xe4e4e2);
/// The tab that is on, over the ground.
pub const TAB: Ink = Ink::new(0x272729, 0xfdfdfc);
pub const CANVAS: Ink = Ink::new(0x171718, 0xeeeeec);
/// Home and settings.
pub const PAGE: Ink = Ink::new(0x29292b, 0xfdfdfc);
/// A raised card on a page.
pub const CARD: Ink = Ink::new(0x2f2f31, 0xf6f6f5);
/// The tool bar, over the canvas.
pub const BAR: Ink = Ink::new(0x262628, 0xfdfdfc);
/// The paper of a design on Home, an empty one behind it, and a mark on it.
pub const SHEET: Ink = Ink::new(0xd9d9da, 0xffffff);
pub const SPARE: Ink = Ink::new(0xc2c2c4, 0xefefed);
pub const SHEET_MARK: Ink = Ink::new(0x8b8b90, 0xb4b4b8);
/// A mark on the paper of a folder, whatever its color.
pub const PAPER_MARK: Ink = Ink::over(0xffffff24, 0xffffff80);
/// The light on the edge of a folder's front.
pub const FOLDER_EDGE: Ink = Ink::over(0xffffff1f, 0xffffff8c);
pub const MENU: Ink = Ink::new(0x2c2c2f, 0xfefefd);
/// Over the window, behind a dialog.
pub const VEIL: Ink = Ink::same(0x00000080);
/// Pointed at in a menu.
pub const MENU_HOVER: Ink = Ink::over(0xffffff14, 0x1e1e1c0f);
pub const ACCENT: Ink = Ink::new(0x2f5bea, 0x2f5bea);
pub const ACCENT_HOVER: Ink = Ink::new(0x4169ec, 0x4169ec);
/// Behind words that were looked for.
pub const HIT: Ink = Ink::over(0x2f5bea8c, 0x2f5bea40);
pub const ACCENT_TEXT: Ink = Ink::new(0x728ff1, 0x2f5bea);
/// Behind something chosen that keeps its own ink.
pub const ACCENT_SOFT: Ink = Ink::over(0x2f5bea4d, 0xdce4fcff);
/// The rulers.
pub const RULER: Ink = Ink::new(0x1a1a1b, 0xf4f4f2);
/// The edge of a menu or of a box to tick.
pub const EDGE: Ink = Ink::over(0xffffff1a, 0x1e1e1c1f);
/// Components and their instances.
pub const COMPONENT: Ink = Ink::new(0xbb8cff, 0x7c3aed);
/// The dot of what works.
pub const WORKS: Ink = Ink::new(0x4fb477, 0x2f9e5f);
/// Of a warning: something to look at, that breaks nothing.
pub const WARN: Ink = Ink::new(0xe5b45b, 0xa16207);
pub const DANGER: Ink = Ink::new(0xf2777a, 0xb91c1c);
/// Under white words: a button that destroys.
pub const RED: Ink = Ink::new(0xd93036, 0xd0282e);
pub const RED_HOVER: Ink = Ink::new(0xe2454b, 0xdb3a40);
pub const DANGER_SOFT: Ink = Ink::new(0x3a2627, 0xfbeaea);
pub const INK: Ink = Ink::new(0xededf0, 0x1b1b1d);
/// The icons of the window's bar and of the tools.
pub const INK_BAR: Ink = Ink::new(0xdcdce0, 0x28282b);
pub const INK_LABEL: Ink = Ink::new(0xc8c8ce, 0x3c3c40);
pub const INK_MUTED: Ink = Ink::new(0xadadb4, 0x5d5d62);
pub const INK_FAINT: Ink = Ink::new(0x9a9aa2, 0x66666c);
/// Not available now.
pub const INK_OFF: Ink = Ink::new(0x6d6d72, 0xadadb0);
pub const LINE: Ink = Ink::over(0xffffff0f, 0x1e1e1c14);
pub const HOVER: Ink = Ink::over(0xffffff0a, 0x1e1e1c0a);
pub const FIELD: Ink = Ink::over(0xffffff0f, 0x1e1e1c0d);
pub const FIELD_HOVER: Ink = Ink::over(0xffffff1a, 0x1e1e1c16);
/// The one chosen among others: a tab, a page, a side of a switch.
pub const PILL: Ink = Ink::over(0xffffff1a, 0x1e1e1c16);
/// The chosen side of a strip of buttons.
pub const SEGMENT: Ink = Ink::over(0xffffff0f, 0x1e1e1c0d);
pub const SEGMENT_ON: Ink = Ink::over(0xffffff24, 0xffffffff);
