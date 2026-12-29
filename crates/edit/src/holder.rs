// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What holds layers: a section, a frame or a group, and how one becomes another in place.
use crate::flow::{Flow, flow_of, is_frame, kind_of};
use crate::{Editor, Sight};
use kalka_doc::{Doc, Id, name};
use kalka_style::props::{self, restyle};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Holder {
    /// Keeps screens together on the canvas.
    Section,
    Frame,
    /// As large as what it holds, with no look of its own.
    Group,
}
impl Holder {
    pub const ALL: [Holder; 3] = [Holder::Section, Holder::Frame, Holder::Group];
    pub fn name(self) -> &'static str {
        ["Section", "Frame", "Group"][self as usize]
    }
}

/// Which of the three a layer is; none for a shape, a component or what a copy holds.
pub fn holder_of(d: &Doc, id: Id) -> Option<Holder> {
    if !is_frame(d, id) {
        return None;
    }
    match kind_of(d, id) {
        "section" => Some(Holder::Section),
        "group" => Some(Holder::Group),
        "" | "frame" => Some(Holder::Frame),
        _ => None,
    }
}

/// What a group has not, and what a section has not.
const GROUND: &[&str] = &[
    "background", "background-color", "background-image", "background-size", "background-position", "background-repeat", "background-blend-mode",
    "border", "border-width", "border-style", "border-color", "border-image", "outline", "outline-offset", "overflow", "corner-shape",
    "border-top", "border-right", "border-bottom", "border-left",
    "border-top-width", "border-right-width", "border-bottom-width", "border-left-width",
    "border-top-style", "border-right-style", "border-bottom-style", "border-left-style",
    "border-top-color", "border-right-color", "border-bottom-color", "border-left-color",
    "border-radius", "border-top-left-radius", "border-top-right-radius", "border-bottom-right-radius", "border-bottom-left-radius",
];
const VEIL: &[&str] = &["opacity", "box-shadow", "filter", "backdrop-filter", "overflow"];

impl Editor {
    /// Whether a layer can become another of the three. A section stands on the canvas or in another; a
    /// group needs something to hold.
    pub fn can_turn_into(&self, id: Id, to: Holder) -> bool {
        let d = &self.doc;
        let Some(now) = holder_of(d, id).filter(|_| !self.is_locked(id)) else { return false };
        now == to
            || match to {
                Holder::Section => d.is_artboard(id) || d.parent(id).is_some_and(|p| kind_of(d, p) == "section"),
                Holder::Frame => !d.layers(id).any(|c| kind_of(d, c) == "section"),
                Holder::Group => now != Holder::Section && d.layers(id).next().is_some(),
            }
    }
    /// Makes a frame of a group, a section of a frame. It keeps its number, its name and its layers.
    pub fn turn_into(&mut self, s: &impl Sight, id: Id, to: Holder) {
        if holder_of(&self.doc, id) == Some(to) || !self.can_turn_into(id, to) {
            return;
        }
        let label = match to {
            Holder::Section => "Convert to section",
            Holder::Frame => "Convert to frame",
            Holder::Group => "Convert to group",
        };
        self.step(label, |e| {
            if to != Holder::Frame && flow_of(&e.doc, id) != Flow::Free {
                e.set_flow(s, id, Flow::Free)
            }
            let d = &mut e.doc;
            let bare = |d: &mut Doc, all: &[&str]| restyle(d, id, &all.iter().map(|n| (*n, "")).collect::<Vec<_>>());
            match to {
                Holder::Frame => {
                    restyle(d, id, &[("overflow", "hidden")]);
                    // `<section>` alone would still be one.
                    if d.node(id).tag() == "section" { d.set_attr(id, name::KALKA_TYPE, "frame") } else { d.remove_attr(id, name::KALKA_TYPE) }
                }
                Holder::Section => {
                    bare(d, VEIL);
                    props::set(d, id, [("effects", None), ("effectStyleId", None)]);
                    d.set_attr(id, name::KALKA_TYPE, "section")
                }
                Holder::Group => {
                    bare(d, GROUND);
                    props::set(d, id, ["fills", "strokes", "fillStyleId", "strokeStyleId", "layoutGrids", "gridStyleId", "cornerSmoothing"].map(|k| (k, None)));
                    d.set_attr(id, name::KALKA_TYPE, "group");
                    e.refit(s, id)
                }
            }
        })
    }
}
