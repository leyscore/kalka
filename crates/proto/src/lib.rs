// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Prototypes, without a window.
//!
//! - `model`: what a layer does when it is clicked, hovered, left alone… as files keep it.
//! - `links`: the screens of a page, its flows, and what leads where; `guess`: links guessed from words;
//!   `map`: how many clicks from the start each screen is.
//! - `clicks`: what a click does, for a web page to do the same.
//! - `motion`: a layer's own animation and its effects under the pointer; `ease`: how a move goes.
//! - `frame`: what scrolls, what stays, where an overlay opens. `device`: what a prototype is shown on.
//! - `control`: the components that work as controls, as they are left. `expr`: conditions, and what
//!   variables are set to.
//! - `scenes`: the film of a page, its frames one after the other, and their sounds.
//! - `player`: a prototype being played, one step at a time, on a copy of the document.
pub mod clicks;
pub mod control;
pub mod css;
pub mod device;
pub mod ease;
pub mod expr;
pub mod formula;
pub mod frame;
pub mod guess;
pub mod keys;
pub mod line;
pub mod links;
pub mod map;
pub mod model;
pub mod motion;
pub mod persona;
pub mod pieces;
pub mod player;
pub mod ready;
pub mod scenes;

pub use device::Device;
pub use ease::{Ease, Run};
pub use links::{Flow, Link};
pub use model::{Action, Block, Do, Move, On, Play, Reaction, Transition, Trigger, Way};
pub use motion::Motion;
pub use player::{Player, Step};

/// A list of words with the name files give each and the one people read.
macro_rules! words {
    ($(#[$m:meta])* $name:ident { $($(#[$v:meta])* $id:ident $file:literal $label:literal,)* }) => {
        $(#[$m])*
        #[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
        pub enum $name { $($(#[$v])* $id),* }
        impl $name {
            pub const ALL: &[$name] = &[$($name::$id),*];
            /// The name in files.
            pub fn word(self) -> &'static str { match self { $($name::$id => $file),* } }
            /// The name in the interface, in English.
            pub fn label(self) -> &'static str { match self { $($name::$id => $label),* } }
            pub fn of(word: &str) -> Option<$name> { $name::ALL.iter().copied().find(|x| x.word() == word) }
        }
    };
}
use words;
