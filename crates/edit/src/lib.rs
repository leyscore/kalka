// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The editor without a window: what is selected, which tool is on, and what gestures and commands do
//! to the document. Tests drive it alone, with a [`Sight`] of their own.
//!
//! Gestures are given in points of the view. A gesture that changes the document opens one step of
//! undo on its first move and closes it on the release.

mod along;
mod arrange;
mod carry;
mod change;
mod clip;
mod distance;
mod drawing;
mod drawn;
mod dress;
mod even;
mod fit;
mod flow;
mod gesture;
mod grids;
mod guides;
mod holder;
mod joined;
mod knobs;
mod marked;
mod nest;
mod outlines;
mod pen;
mod pick;
mod place;
mod points;
mod reshape;
mod resize;
mod rows;
mod scale;
mod select;
mod shaper;
mod snap;
mod steps;
mod swell;
mod tilt;
mod turn;
mod typing;
mod view;
mod words;

pub use scale::Pull;
pub use arrange::Side;
pub use carry::Landing;
pub use clip::{Clips, Look, PasteTo};
pub use distance::{Gap, distances};
pub use drawing::{Regular, corners_of, regular_of};
pub use dress::{Css, Dress};
pub use even::Stand;
pub use fit::{Device, Fit, Fitted, missing, wants_versions};
pub use flow::{Flow, Sizing, flow_around, flow_of, gaps_of, is_frame, padding_of, sizing_of};
pub use gesture::{Press, Shape};
pub use grids::{Grid, bands, grids_of};
pub use drawn::has_points;
pub use guides::{Guide, guides_of};
pub use joined::{can_join, join_of};
pub use knobs::{Knob, Space};
pub use holder::{Holder, holder_of};
pub use pen::Trace;
pub use marked::{Marked, is_ground, is_mask};
pub use place::{Axis, Pin, floats, pin_of};
pub use points::{Arm, Mend, Points};
pub use resize::Grip;
pub use rows::List;
pub use select::Same;
pub use shaper::{Region, Regions};
pub use snap::Lined;
pub use steps::{Step, address_of};
pub use swell::{WidthMark, brush_of, can_swell, widths_of};
pub use turn::{Frame, turn_of};
pub use typing::{Go, Reach};
pub use view::View;
use kalka_canvas::{Camera, Canvas, Letters};
use kalka_doc::{Doc, Id};
use kalka_gfx::Rect;

/// Where layers are on the canvas. The canvas knows it from the engine.
pub trait Sight {
    fn rect_of(&self, d: &Doc, id: Id) -> Option<Rect>;
    /// Its flat box, and what turns it where it is seen.
    fn frame_of(&self, d: &Doc, id: Id) -> Option<Frame>
    where
        Self: Sized,
    {
        turn::frame_of(self, d, id)
    }
    /// The layers under a point, the one on top first, the artboard last. Thin ones are hit from as far as
    /// `thin`.
    fn hits(&self, x: f32, y: f32, thin: f32) -> Vec<Id>;
    /// Artboards of the page, the last over the others.
    fn boards(&self) -> Vec<(Id, Rect)>;
    /// The boxes of an artboard's layers, on the canvas.
    fn layers_of(&self, board: Id) -> Vec<(Id, Rect)>;
    /// It shows the document as it is now.
    fn is_settled(&self) -> bool {
        true
    }
    /// Another number when a layer may be somewhere else. Without one, places are worked out each time.
    fn laid(&self) -> Option<u64> {
        None
    }
    /// The letters of the text being typed in, from the corner of its artboard.
    fn letters(&self) -> &[Letters] {
        &[]
    }
}

impl Sight for Canvas {
    fn rect_of(&self, d: &Doc, id: Id) -> Option<Rect> {
        Canvas::rect_of(self, d, id)
    }
    fn hits(&self, x: f32, y: f32, thin: f32) -> Vec<Id> {
        Canvas::hits(self, x, y, thin)
    }
    fn boards(&self) -> Vec<(Id, Rect)> {
        Canvas::boards(self).collect()
    }
    fn layers_of(&self, board: Id) -> Vec<(Id, Rect)> {
        let Some((_, r)) = Canvas::boards(self).find(|b| b.0 == board) else { return vec![] };
        self.layers(board).iter().map(|l| (l.id, l.rect.moved(r.x, r.y))).collect()
    }
    fn is_settled(&self) -> bool {
        !self.is_busy()
    }
    fn laid(&self) -> Option<u64> {
        Some(Canvas::laid(self))
    }
    fn letters(&self) -> &[Letters] {
        Canvas::letters(self)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Hash)]
pub enum Tool {
    #[default]
    Move,
    Hand,
    /// Pulls layers as pictures.
    Scale,
    Frame,
    Section,
    Rectangle,
    Line,
    Arrow,
    Ellipse,
    Polygon,
    Star,
    Pen,
    Pencil,
    /// Tells the width of a stroke along its path.
    Width,
    /// Joins and takes away the regions shapes cut each other into.
    Builder,
    Text,
    /// Pulls an arrow from one screen to another: the window does it.
    Link,
}

impl Tool {
    /// The tools that pick layers and have handles.
    pub fn picks(self) -> bool {
        matches!(self, Tool::Move | Tool::Scale)
    }
    pub(crate) fn draws_a_line(self) -> bool {
        matches!(self, Tool::Line | Tool::Arrow)
    }
}

/// A step of the selection up or down among its siblings.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Order {
    Forward,
    Backward,
    Front,
    Back,
}

/// How the person wants the tools to behave.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Habits {
    /// What is dragged lines up with other layers, with guides, with layout grids.
    pub objects: bool,
    pub guides: bool,
    pub grids: bool,
    /// A point of a path, with the path's others.
    pub points: bool,
    /// It lands on whole pixels.
    pub pixels: bool,
    /// A tool stays after it drew.
    pub keep_tool: bool,
    /// Copies take the next number.
    pub number_copies: bool,
}
impl Default for Habits {
    fn default() -> Habits {
        Habits { objects: true, guides: true, grids: true, points: true, pixels: true, keep_tool: false, number_copies: false }
    }
}

pub struct Editor {
    pub doc: Doc,
    pub page: usize,
    pub camera: Camera,
    /// The size of the view, in points.
    pub view: (f32, f32),
    /// How much of its width is under a panel, on its left and on its right.
    pub under: (f32, f32),
    pub tool: Tool,
    /// The layer under the pointer.
    pub hover: Option<Id>,
    picked: Vec<Id>,
    covered: pick::Covered,
    standing: even::Standing,
    /// The layer that was entered with a double click: a click picks one of its children.
    inside: Option<Id>,
    gesture: gesture::Gesture,
    /// The guide that was clicked, by its owner and its place there; the one that moves.
    guide: Option<(Id, usize)>,
    pull: Option<guides::Pull>,
    marked: marked::Marked,
    pub habits: Habits,
    /// The page of a site: its artboard is the window it is seen in, and what fills it has no size of its own to pull.
    pub window: bool,
    /// The looks of what is drawn, of shapes and of words, once the person chose them.
    usual: [Option<Look>; 2],
    lined: Vec<Lined>,
    typing: Option<typing::Typing>,
    points: Option<Points>,
    /// The letters of texts about to be joined, flattened or put further out.
    inks: outlines::Inks,
    trace: Option<Trace>,
    swelling: swell::Swelling,
    regions: Option<Regions>,
    /// The copies just made, and where the middles of what they copy were: the next go as far again.
    twins: Vec<(Id, kalka_vector::Pt)>,
    /// Tells the documents of the app apart.
    serial: u64,
}

impl Editor {
    pub fn new(mut doc: Doc) -> Editor {
        doc.tend_with(|d, changes, ends| {
            drawing::tend(d, changes);
            along::tend(d, changes);
            swell::tend(d, changes, ends);
            rows::tend(d, changes);
            joined::tend(d, changes, ends)
        });
        kalka_widths::watch(&mut doc);
        static MADE: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let serial = MADE.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        Editor { doc, page: 0, camera: Camera::default(), view: (0.0, 0.0), under: (0.0, 0.0), tool: Tool::Move, hover: None, picked: vec![], covered: Default::default(), standing: Default::default(), inside: None, gesture: gesture::Gesture::None, habits: Habits::default(), window: false, usual: [None, None], lined: vec![], typing: None, points: None, inks: Default::default(), trace: None, swelling: Default::default(), regions: None, guide: None, pull: None, marked: Default::default(), twins: vec![], serial }
    }
    /// The body of the page on screen: its children are the artboards.
    pub fn body(&self) -> Id {
        self.doc.pages()[self.page].body
    }
    /// Whether what is selected shows handles that resize and turn it.
    pub(crate) fn has_grips(&self) -> bool {
        self.tool.picks() && self.points.is_none()
    }
    /// Takes a tool; the path the pen was drawing ends.
    pub fn take_up(&mut self, s: &impl Sight, tool: Tool) {
        self.end_pen(s, false);
        // The pen goes on with the points it finds, the other tools do not.
        if !matches!(tool, Tool::Move | Tool::Pen | Tool::Hand) {
            self.leave_points()
        }
        self.tool = tool
    }
    /// A place or a size where a gesture leaves it.
    pub(crate) fn whole(&self, v: f32) -> f32 {
        if self.habits.pixels { v.round() } else { v }
    }
    pub fn go_to_page(&mut self, page: usize) {
        if page < self.doc.pages().len() && page != self.page {
            self.stop();
            self.trace = None;
            self.page = page;
            self.unpick()
        }
    }

    // ---- the view

    pub fn zoom_by(&mut self, k: f32) {
        self.zoom_to(self.camera.zoom * k)
    }
    /// Zooms around the middle of the view.
    pub fn zoom_to(&mut self, zoom: f32) {
        let (w, h) = self.view;
        self.camera.zoom_at(w / 2.0, h / 2.0, zoom)
    }
    /// The next round zoom in or out: 25, 50, 100, 200 %.
    pub fn zoom_step(&mut self, closer: bool) {
        let at = self.camera.zoom.log2();
        let to = if closer { (at + 0.01).floor() + 1.0 } else { (at - 0.01).ceil() - 1.0 };
        self.zoom_to(to.exp2())
    }
    pub fn zoom_to_fit(&mut self, s: &impl Sight) {
        if let Some(r) = s.boards().iter().map(|b| b.1).reduce(|a, b| a.around(&b)) {
            self.show(r)
        }
    }
    /// Shows what is much higher than the view, such as a whole page of a site, from its top and as wide as the view.
    /// The rest is shown whole.
    pub fn zoom_to_top(&mut self, s: &impl Sight, margin: f32) {
        let Some(r) = s.boards().iter().map(|b| b.1).reduce(|a, b| a.around(&b)) else { return };
        self.show(r);
        let (left, right) = self.under;
        let zoom = ((self.view.0 - left - right - margin * 2.0) / r.w.max(1.0)).min(1.0);
        if zoom > self.camera.zoom * 2.0 {
            self.camera = Camera { x: r.center().0 - (self.view.0 + left - right) / 2.0 / zoom, y: r.y - margin / zoom, zoom }
        }
    }
    pub fn zoom_to_picked(&mut self, s: &impl Sight) {
        match self.bounds(s) {
            Some(r) => self.show(r),
            None => self.zoom_to_fit(s),
        }
    }
    /// Brings a part of the page into view, beside the panels that are over the canvas.
    pub fn show(&mut self, r: Rect) {
        let most = if r.w.max(r.h) < 200.0 { 4.0 } else { 1.0 };
        let (left, right) = self.under;
        let free = self.view.0 - left - right;
        // Where panels leave next to nothing, it is better under them than tiny.
        let (left, wide) = if free < 240.0 { (0.0, self.view.0) } else { (left, free) };
        self.camera = Camera::fit(r, wide, self.view.1, 60.0, most);
        self.camera.x -= left / self.camera.zoom
    }
}
