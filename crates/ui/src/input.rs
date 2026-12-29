// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the window tells the interface.
use kalka_gfx::Rect;
use std::path::PathBuf;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Button {
    Left,
    Right,
    Middle,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Key {
    /// The letter in lower case, whatever Shift says.
    Char(char),
    Enter,
    Esc,
    Tab,
    Space,
    Backspace,
    Delete,
    Left,
    Right,
    Up,
    Down,
    Home,
    End,
    PageUp,
    PageDown,
    F(u8),
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Hash)]
pub struct Mods {
    /// ⌘ on a Mac, Ctrl elsewhere.
    pub cmd: bool,
    pub shift: bool,
    pub alt: bool,
    /// Ctrl on a Mac; never elsewhere.
    pub ctrl: bool,
}

impl Mods {
    pub const NONE: Mods = Mods { cmd: false, shift: false, alt: false, ctrl: false };
    pub const CMD: Mods = Mods { cmd: true, ..Mods::NONE };
    pub const SHIFT: Mods = Mods { shift: true, ..Mods::NONE };
    pub const ALT: Mods = Mods { alt: true, ..Mods::NONE };
    pub const CMD_SHIFT: Mods = Mods { cmd: true, shift: true, ..Mods::NONE };
}

/// Something that happened, in points from the window's top left corner.
#[derive(Clone, Debug)]
pub enum Event {
    Move { x: f32, y: f32 },
    Leave,
    Down(Button),
    Up(Button),
    /// How far the content goes: down and right are positive.
    Wheel { dx: f32, dy: f32, /** From a trackpad, already smooth. */ smooth: bool },
    /// Two fingers: 0.1 for a tenth larger.
    Pinch(f32),
    Mods(Mods),
    Key { key: Key, repeat: bool },
    KeyUp(Key),
    /// Letters typed.
    Text(String),
    /// Letters being composed, not typed yet; empty when it ends.
    Compose(String),
    /// Files held over the window, then let go.
    FilesOver(Vec<PathBuf>),
    Files(Vec<PathBuf>),
    FilesGone,
    /// The window comes to the front, or leaves it.
    Front(bool),
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Act {
    Down,
    /// The button is held.
    Drag,
    Up,
    /// No button is held.
    Hover,
    Leave,
    Wheel { dx: f32, dy: f32, smooth: bool },
    Pinch(f32),
}

/// What the keyboard does on a node that is typed in without being a field.
#[derive(Clone, PartialEq, Debug)]
pub enum Typed {
    Text(String),
    /// Letters being composed, in place of those before; empty when it ends.
    Compose(String),
    Key(Key, Mods),
}

/// What the pointer does on a node that listens to it.
#[derive(Clone, Copy, Debug)]
pub struct Pointer {
    pub act: Act,
    /// From the node's top left corner.
    pub x: f32,
    pub y: f32,
    /// Since the button went down.
    pub dx: f32,
    pub dy: f32,
    pub button: Button,
    /// 2 for a double click.
    pub clicks: u8,
    pub mods: Mods,
    /// Where the node is in the window.
    pub rect: Rect,
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Cursor {
    #[default]
    Arrow,
    Hand,
    Text,
    Grab,
    Grabbing,
    Cross,
    Move,
    SizeX,
    SizeY,
    SizeNwSe,
    SizeNeSw,
    No,
    Copy,
    ZoomIn,
    ZoomOut,
}
