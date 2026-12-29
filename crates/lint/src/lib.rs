// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Checks of a design: what is hard to read or to press, what strays from the document's own system,
//! what will be hard to change. Each issue says what mends it, when something can.
//!
//! [`check`] walks a page once and asks every rule at each layer. The inside of an instance is left
//! out: it repeats its component, where an issue is told and mended once.
mod check;
mod gather;
mod mend;
mod read;
mod rule;
mod system;

pub use check::{Page, Walk, check};
pub use gather::{Made, make_system};
pub use mend::{Mend, mend, safe_mends};
pub use read::{is_plain_name, name_words};
pub use rule::{Level, Preset, Rule, Setup};

use kalka_doc::Id;
use kalka_style::Rgba;

/// What an issue is about, for a panel to show.
#[derive(Clone, PartialEq, Debug, Default)]
pub enum Detail {
    #[default]
    None,
    /// The two colours a contrast is between, opaque.
    Contrast { ratio: f32, ink: Rgba, back: Rgba },
    Color { variable: String, color: Rgba, stroke: bool },
    Size { w: f32, h: f32 },
    /// `gap`, `top`, `right`, `bottom` or `left`.
    Space { side: &'static str, value: f32 },
    Pixels(f32),
    Component(String),
    Layers(usize),
    Levels(usize),
    /// `X`, `Y`, `W` or `H`, and the length.
    Geometry(Vec<(&'static str, f32)>),
    Source(String),
    /// The other one, and the pixels between them.
    Near { name: String, gap: f32 },
}

/// A change to the layer of an issue that mends it.
#[derive(Clone, PartialEq, Debug)]
pub enum Fix {
    /// Has a variable set a fill or a stroke, by its place among them. `was` is the colour it has now, when the
    /// variable has another.
    Paint { stroke: bool, at: usize, variable: String, name: String, was: Option<Rgba> },
    /// Has a variable set a CSS property. `value` is what the layer then takes, when it had another.
    Bind { css: &'static str, variable: String, name: String, value: Option<f32> },
    /// Sets CSS properties, in pixels.
    Set(Vec<(&'static str, f32)>),
    /// Puts an instance that looks the same in the place of a copy.
    Instance { component: Id, name: String },
    ToFrame,
    Delete,
    /// Puts the layers it holds in this order, all of them named.
    Order(Vec<Id>),
    /// Says a picture shows nothing one needs to be told.
    Decorative,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Issue {
    pub rule: Rule,
    pub level: Level,
    pub node: Id,
    /// Its place among what the rule says of the layer.
    pub nth: usize,
    /// The layer's name when it was checked.
    pub name: String,
    pub detail: Detail,
    /// The layer was held to the document's own variables or components.
    pub system: bool,
    /// The same said in full, for who reads no panel.
    pub why: String,
    pub how: String,
    /// What mends it without changing how anything looks.
    pub fix: Option<Fix>,
    /// What mends it and changes the design.
    pub offer: Option<Fix>,
}
impl Issue {
    /// Whether it is marked on the canvas and on its layer: suggestions would hide the rest.
    pub fn is_problem(&self) -> bool {
        self.level != Level::Info
    }
    /// The change to offer beside it.
    pub fn best(&self) -> Option<&Fix> {
        self.fix.as_ref().or(self.offer.as_ref())
    }
}

/// The issues of a rule, by their places in the list they come from.
#[derive(Clone, PartialEq, Debug)]
pub struct Found {
    pub rule: Rule,
    pub level: Level,
    pub at: Vec<usize>,
}
/// The issues by rule: the worst rules first, then those that found the most.
pub fn by_rule<'a>(all: impl IntoIterator<Item = &'a Issue>, shown: impl Fn(&Issue) -> bool) -> Vec<Found> {
    let mut out: Vec<Found> = vec![];
    for (i, x) in all.into_iter().enumerate().filter(|x| shown(x.1)) {
        match out.iter_mut().find(|f| f.rule == x.rule) {
            Some(f) => f.at.push(i),
            None => out.push(Found { rule: x.rule, level: x.level, at: vec![i] }),
        }
    }
    out.sort_by_key(|f| (f.level, std::cmp::Reverse(f.at.len()), f.rule));
    out
}
/// How many issues there are of each level, the worst first.
pub fn count<'a>(all: impl IntoIterator<Item = &'a Issue>) -> [usize; 3] {
    let mut out = [0; 3];
    for i in all {
        out[i.level as usize] += 1
    }
    out
}
