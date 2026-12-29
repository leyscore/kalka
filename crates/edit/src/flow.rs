// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Automatic layout: how a frame lays out what it holds, and how each layer gets its size there. A frame
//! that is given a layout keeps its look: the direction, the gap and the padding are read from where
//! its layers stand.
use crate::place::{Axis, floats};
use crate::{Editor, Sight};
use kalka_doc::{Doc, Id, name};
use kalka_gfx::Rect;
use kalka_style::props::restyle;
pub use kalka_style::Sizing;
use kalka_style::{Place, Rules, Said, flow};

/// How a frame places its layers.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash, Default)]
pub enum Flow {
    /// It does not: each has its own place.
    #[default]
    Free,
    Row,
    Column,
    Grid,
    /// One under the other as blocks of a page do. Pages written by hand have it.
    Block,
}
impl Flow {
    /// Along which axis layers follow each other.
    pub fn axis(self) -> Axis {
        if matches!(self, Flow::Row | Flow::Grid) { Axis::X } else { Axis::Y }
    }
}

pub(crate) type Sets = Vec<(&'static str, String)>;

pub fn flow_of(d: &Doc, id: Id) -> Flow {
    if !d.is_layer(id) {
        return Flow::Free;
    }
    let display = d.look(id, "display");
    if display.ends_with("grid") {
        Flow::Grid
    } else if display.ends_with("flex") {
        if d.look(id, "flex-direction").starts_with("column") { Flow::Column } else { Flow::Row }
    } else if d.layers(id).any(|c| !floats(d, c) && !d.has_attr(c, name::HIDDEN)) {
        Flow::Block
    } else {
        Flow::Free
    }
}
/// `row-reverse` and `column-reverse`: the first layer is at the end.
pub(crate) fn is_reversed(d: &Doc, id: Id) -> bool {
    d.look(id, "flex-direction").ends_with("-reverse")
}
/// The flow that places a layer; `Free` for one that stands by itself.
pub fn flow_around(d: &Doc, id: Id) -> Flow {
    match d.parent(id) {
        Some(p) if !floats(d, id) => flow_of(d, p),
        _ => Flow::Free,
    }
}

/// A component's copy says itself what is in it.
pub(crate) fn is_closed(d: &Doc, id: Id) -> bool {
    d.up(id).any(|i| d.attr(i, name::KALKA_TYPE) == "instance")
}
/// Whether a layer stays in what holds it: a component says what its copies hold, and a cell is nothing out of its table.
pub(crate) fn is_kept(d: &Doc, id: Id) -> bool {
    d.parent(id).is_some_and(|p| is_closed(d, p) || kalka_element::is_shut(d, p))
}
/// What a layer says it is. `<section>` with no more to say is one on the canvas or in another; deeper,
/// it is only how a page was written.
pub(crate) fn kind_of(d: &Doc, id: Id) -> &str {
    let said = d.attr(id, name::KALKA_TYPE);
    if said.is_empty() && d.node(id).tag() == "section" && (d.is_artboard(id) || d.parent(id).is_some_and(|p| kind_of(d, p) == "section")) { "section" } else { said }
}
/// Whether a layer can hold others.
pub fn is_frame(d: &Doc, id: Id) -> bool {
    d.is_layer(id)
        && !d.is_text_layer(id)
        && !kalka_doc::is_void(d.node(id).tag())
        && !kalka_element::is_shut(d, id)
        && !matches!(d.node(id).tag(), "svg" | "video" | "canvas" | "iframe" | "object" | "audio" | "picture")
        && matches!(kind_of(d, id), "" | "frame" | "group" | "section" | "component" | "component-set" | "slot")
        && !d.up(id).any(|u| d.node(u).tag_name() == name::SVG)
        && !is_closed(d, id)
}

/// Top, right, bottom and left.
pub fn padding_of(d: &Doc, id: Id) -> [f32; 4] {
    flow::padding(Said::of(d), id)
}
/// Between columns, and between rows.
pub fn gaps_of(d: &Doc, id: Id) -> (f32, f32) {
    let [across, down] = flow::gaps(Said::of(d), id);
    (across, down)
}
pub fn sizing_of(d: &Doc, id: Id, a: Axis) -> Sizing {
    flow::sizing(Said::of(d), id, a == Axis::X)
}
pub(crate) fn place_of(r: &Rect) -> Place {
    Place { x: r.x, y: r.y, w: r.w, h: r.h }
}
/// Where layers are, for what writes layouts: their flat boxes.
fn sight(s: &impl Sight) -> impl Fn(&Doc, Id) -> Option<Place> {
    |d, id| s.frame_of(d, id).map(|f| place_of(&f.r))
}

/// A layer and where it is.
pub(crate) type Seen = (Id, Rect);

impl Editor {
    /// The layers shown in a frame, with where they are.
    pub(crate) fn seen_in(&self, s: &impl Sight, id: Id) -> Vec<Seen> {
        self.doc.layers(id).filter(|c| !self.doc.has_attr(*c, name::HIDDEN)).filter_map(|c| Some((c, s.frame_of(&self.doc, c)?.r))).collect()
    }

    /// Gives a frame a layout, or takes it away. Its layers stay where they are when that can be.
    pub fn set_flow(&mut self, s: &impl Sight, id: Id, to: Flow) {
        let to = match to {
            Flow::Free => flow::Flow::Free,
            Flow::Row => flow::Flow::Row,
            Flow::Column => flow::Flow::Column,
            Flow::Grid => flow::Flow::Grid,
            Flow::Block => return,
        };
        if is_frame(&self.doc, id) {
            self.step("Auto layout", |e| flow::set_flow(&mut e.doc, &Rules::default(), id, to, &sight(s)))
        }
    }
    /// Changes how a layer gets its width or its height. A frame that hugs has no room to give: filling it
    /// gives it a length first, and a frame made to hug gives those that filled it theirs.
    pub fn set_sizing(&mut self, s: &impl Sight, id: Id, a: Axis, to: Sizing) {
        if sizing_of(&self.doc, id, a) != to {
            self.step("Resize", |e| flow::set_sizing(&mut e.doc, &Rules::default(), id, a == Axis::X, to, &sight(s)))
        }
    }
    /// Gives a layer a length one way, in the step that is open.
    pub(crate) fn fix_size(&mut self, id: Id, a: Axis, r: &Rect) {
        let css = flow::size_css(Said::of(&self.doc), id, a == Axis::X, Sizing::Fixed, place_of(r));
        restyle(&mut self.doc, id, &css)
    }
    /// What a layer has to be told of its size before it leaves the frame that gave it.
    pub(crate) fn own_size(&self, id: Id, r: &Rect) -> Sets {
        flow::own_size(Said::of(&self.doc), id, place_of(r))
    }
    /// Takes a layer out of its frame's layout without moving it, or puts it back in.
    pub fn ignore_layout(&mut self, s: &impl Sight, id: Id, ignore: bool) {
        if floats(&self.doc, id) != ignore {
            self.step("Ignore auto layout", |e| flow::toggle_absolute(&mut e.doc, &Rules::default(), id, &sight(s)))
        }
    }

    /// Lays out the frame selected as its layers read, or puts the selection in a new frame that does.
    pub fn auto_layout(&mut self, s: &impl Sight) {
        if let Some(id) = self.one().filter(|i| is_frame(&self.doc, *i) && kind_of(&self.doc, *i) != "group" && self.doc.layers(*i).next().is_some()) {
            if matches!(flow_of(&self.doc, id), Flow::Free | Flow::Block) {
                let to = flow::best(Said::of(&self.doc), id, &sight(s));
                self.step("Auto layout", |e| flow::set_flow(&mut e.doc, &Rules::default(), id, to, &sight(s)))
            }
            return;
        }
        let all = self.hold_all(s);
        self.step("Auto layout", |e| {
            let Some(frame) = e.enclose(s, &all, "Frame") else { return };
            // Nobody has seen the new frame yet: it covers what it was made around.
            let seen: Vec<(Id, Place)> = all.iter().map(|h| (h.id, place_of(&h.frame.cover()))).collect();
            let cover = all.iter().map(|h| h.frame.cover()).reduce(|a, b| a.around(&b)).unwrap_or_default();
            let at = |_: &Doc, i: Id| if i == frame { Some(place_of(&cover)) } else { seen.iter().find(|x| x.0 == i).map(|x| x.1) };
            let to = flow::best(Said::of(&e.doc), frame, &at);
            flow::set_flow(&mut e.doc, &Rules::default(), frame, to, &at);
            e.pick([frame])
        })
    }
}
