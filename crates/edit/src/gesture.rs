// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the pointer does on the canvas.
use crate::carry::{Carry, Landing};
use crate::flow::{Flow, flow_of, is_frame, kind_of};
use crate::knobs::{Knob, Tug};
use crate::place::{ground, settle};
use crate::resize::Pull;
use crate::snap::Lines;
use crate::scale::Scaling;
use crate::swell::Brim;
use crate::turn::{Held, Spin, matrix_of, turn_of};
use crate::{Arm, Editor, Sight, Tool};
use kalka_doc::{Id, NONE, name};
use kalka_style::props::restyle;
use kalka_gfx::Rect;
use kalka_vector::{Matrix, Pt, Spot, pt};

/// The pointer, in points from the view's corner.
#[derive(Clone, Copy, Debug, Default)]
pub struct Press {
    pub x: f32,
    pub y: f32,
    pub shift: bool,
    pub alt: bool,
    pub cmd: bool,
    pub clicks: u8,
    /// The middle button, or Space held: moves the view whatever the tool.
    pub pan: bool,
}

/// What a gesture shows over the canvas.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Shape {
    /// The box that selects.
    Marquee(Rect),
    /// A layer being drawn.
    Draw(Rect),
    Line(Pt, Pt),
    /// Where the layers in hand would go.
    Landing(Landing),
    /// How far the layers in hand are turned, in degrees.
    Turn(f64),
}

#[derive(Clone, Debug, Default)]
pub(crate) enum Gesture {
    #[default]
    None,
    Pan { last: (f32, f32) },
    /// Pressed on a layer: a move, once it goes far enough, else a click, which picks `click` or with Shift takes it out.
    Hold { from: Press, on: Id, click: Option<Id> },
    Move { from: Press, carry: Carry },
    Resize { from: Press, pull: Pull },
    Scale { from: Press, scaling: Scaling },
    Turn(Spin),
    Tug(Tug),
    Swell(Brim),
    /// Picks regions; where the pointer was.
    Build(Pt),
    /// An end of a line, its first or its last, and where the other one stays.
    End { line: Held, first: bool, still: Pt },
    Marquee { from: (f32, f32), to: (f32, f32), kept: Vec<Id> },
    /// The box that picks points.
    Catch { from: Pt, to: Pt, kept: Vec<Spot> },
    /// Moves the picked points; the one that was pressed leads.
    Knots { from: Pt, hold: Spot, lines: Lines },
    Arm(Arm),
    /// Pulls handles out of a point, the one ahead or the one behind.
    Bend { spot: Spot, from: Pt, out: Option<bool> },
    /// The pen's press, which bends the point it put.
    Bow { from: Pt, closing: bool },
    /// The pencil's line.
    Sketch(Vec<Pt>),
    Draw { from: (f32, f32), to: (f32, f32), square: bool, mid: bool, lines: Lines },
    /// Chooses words in the text being typed in.
    Words,
}

/// How far the pointer goes before a press is a drag.
const SLACK: f32 = 3.0;

impl Editor {
    pub fn is_busy(&self) -> bool {
        !matches!(self.gesture, Gesture::None) || self.pull.is_some()
    }
    pub(crate) fn tug(&self) -> Option<&Tug> {
        if let Gesture::Tug(t) = &self.gesture { Some(t) } else { None }
    }
    pub fn is_panning(&self) -> bool {
        matches!(self.gesture, Gesture::Pan { .. })
    }
    /// What to draw over the canvas for the gesture, on the canvas.
    pub fn shape(&self) -> Option<Shape> {
        match &self.gesture {
            Gesture::Marquee { from, to, .. } => Some(Shape::Marquee(Rect::between(*from, *to))),
            Gesture::Catch { from, to, .. } => Some(Shape::Marquee(Rect::between((from.x as f32, from.y as f32), (to.x as f32, to.y as f32)))),
            Gesture::Draw { from, to, square, mid, .. } if self.tool.draws_a_line() => {
                let (a, b) = line_drawn(*from, *to, *square, *mid);
                Some(Shape::Line(a, b))
            }
            Gesture::Draw { from, to, square, mid, .. } => Some(Shape::Draw(drawn(*from, *to, *square, *mid))),
            Gesture::Move { carry, .. } => carry.landing.map(Shape::Landing),
            Gesture::Turn(_) => self.one().map(|i| Shape::Turn(turn_of(&self.doc, i))),
            _ => None,
        }
    }
    /// A press on the name of a layer: it is held, whatever is under the pointer.
    pub fn press_name(&mut self, id: Id, p: Press) {
        self.stop();
        self.guide = None;
        self.end_typing();
        self.hold_layer(id, p)
    }
    fn hold_layer(&mut self, on: Id, p: Press) {
        // A press inside what is picked takes hold of all of it; without a move it picks what it is on. With Cmd
        // it is for that one.
        if !p.shift && !p.cmd && !self.is_picked(on) && let Some(holder) = self.doc.up(on).skip(1).find(|u| self.is_picked(*u)) {
            self.gesture = Gesture::Hold { from: p, on: holder, click: Some(on) };
            return;
        }
        let fresh = !self.is_picked(on);
        // One of several.
        let click = Some(on).filter(|_| !fresh && (p.shift || self.picked.len() > 1));
        if fresh && p.shift {
            self.pick_more(on)
        } else if fresh {
            self.pick([on])
        }
        self.gesture = Gesture::Hold { from: p, on, click }
    }
    pub fn press(&mut self, s: &impl Sight, p: Press) {
        self.stop();
        self.guide = None;
        if p.pan || self.tool == Tool::Hand {
            self.gesture = Gesture::Pan { last: (p.x, p.y) };
            return;
        }
        let at = self.camera.to_canvas(p.x, p.y);
        if self.typing().is_some() {
            if self.is_on_words(s, at) {
                self.press_words(s, at, p.clicks, p.shift);
                self.gesture = Gesture::Words;
                return;
            }
            self.end_typing()
        }
        match self.tool {
            Tool::Pen => return self.press_pen(s, pt(at.0, at.1), &p),
            Tool::Pencil => return self.gesture = Gesture::Sketch(vec![pt(at.0, at.1)]),
            Tool::Move if self.points.is_some() => return self.press_points(s, pt(at.0, at.1), &p),
            Tool::Width | Tool::Builder => {
                let to = pt(at.0, at.1);
                let taken = if self.tool == Tool::Width { self.press_width(s, to, &p) } else { self.press_region(s, to, &p) };
                if !taken {
                    // Elsewhere it chooses what to work on.
                    match self.layer_at(s, at.0, at.1, p.cmd).filter(|l| !self.doc.is_artboard(*l) || self.tool == Tool::Builder && self.can_cut(*l)) {
                        Some(l) if p.shift => self.pick_more(l),
                        Some(l) => self.pick([l]),
                        None => {
                            let kept = if p.shift { self.picked.clone() } else { vec![] };
                            self.pick(kept.clone());
                            self.gesture = Gesture::Marquee { from: at, to: at, kept }
                        }
                    }
                }
                return;
            }
            _ => {}
        }
        if self.tool == Tool::Text && let Some(t) = self.words_at(s, at) {
            self.write_in(t);
            if !self.habits.keep_tool {
                self.tool = Tool::Move
            }
            return;
        }
        if self.tool == Tool::Text && let Some(t) = self.way_at(s, at) {
            self.write_along(s, t);
            if !self.habits.keep_tool {
                self.tool = Tool::Move
            }
            return;
        }
        if !self.tool.picks() {
            let under = self.frame_under(s, at).unwrap_or(self.body());
            let lines = self.lines_in(s, under, &|_| false);
            let (dx, dy) = if p.cmd { (0.0, 0.0) } else { self.snap(&lines, &Rect::new(at.0, at.1, 0.0, 0.0), [None, None]) };
            let at = (at.0 + dx, at.1 + dy);
            self.gesture = Gesture::Draw { from: at, to: at, square: false, mid: false, lines };
            return;
        }
        if let Some(t) = self.take_knob(s, &p).filter(|_| !p.shift && !p.cmd) {
            if t.knob == Knob::Tidy { self.tidy_up(s) } else { self.gesture = Gesture::Tug(t) }
            return;
        }
        if p.clicks == 2 {
            if let Some(t) = self.words_at(s, at).filter(|t| self.one() == Some(*t)) {
                return self.write_in(t);
            }
            if self.can_open_points() && self.layer_at(s, at.0, at.1, true) == self.one() {
                return self.open_points(s);
            }
            if let Some(d) = self.deeper(s, at.0, at.1) {
                self.pick([d]);
                return;
            }
        }
        if let Some(grip) = self.grip_at(s, p.x, p.y) {
            let end = |line: Held| {
                let (first, (a, b)) = (grip.0 < 0, self.ends(&line));
                Gesture::End { line, first, still: if first { b } else { a } }
            };
            let g = if self.is_line() { self.one().and_then(|i| self.hold(s, i)).map(end) } else if self.tool == Tool::Scale { self.hold_scale(s, grip).map(|scaling| Gesture::Scale { from: p, scaling }) } else { self.grab(s, grip).map(|pull| Gesture::Resize { from: p, pull }) };
            if let Some(g) = g {
                self.gesture = g;
                return;
            }
        }
        if self.turns_at(s, p.x, p.y) && let Some(g) = self.hold_turn(s, at) {
            self.gesture = Gesture::Turn(g);
            return;
        }
        match self.layer_at(s, at.0, at.1, p.cmd) {
            Some(on) if !self.doc.is_artboard(on) || self.is_picked(on) || self.doc.layers(on).next().is_none() => self.hold_layer(on, p),
            // On the ground, or on an artboard that holds layers: a box that selects. A press that does
            // not move picks the artboard.
            _ => {
                let kept = if p.shift { self.picked.clone() } else { vec![] };
                if !p.shift {
                    self.unpick()
                }
                self.gesture = Gesture::Marquee { from: at, to: at, kept }
            }
        }
    }

    pub fn drag(&mut self, s: &impl Sight, p: Press) {
        let at = self.camera.to_canvas(p.x, p.y);
        if let Gesture::Hold { from, on, .. } = self.gesture {
            if (p.x - from.x).hypot(p.y - from.y) < SLACK {
                return;
            }
            self.doc.begin(if p.alt { "Duplicate" } else { "Move" });
            let carry = self.take(s, on, p.alt);
            self.gesture = Gesture::Move { from, carry }
        }
        match std::mem::take(&mut self.gesture) {
            Gesture::Pan { last } => {
                self.camera.pan(p.x - last.0, p.y - last.1);
                self.gesture = Gesture::Pan { last: (p.x, p.y) }
            }
            Gesture::Move { from, mut carry } => {
                let (mut dx, mut dy) = ((p.x - from.x) / self.camera.zoom, (p.y - from.y) / self.camera.zoom);
                if p.shift {
                    if dx.abs() > dy.abs() { dy = 0.0 } else { dx = 0.0 }
                }
                self.carry(s, &mut carry, at, (dx, dy), p.cmd);
                self.gesture = Gesture::Move { from, carry }
            }
            Gesture::Resize { from, pull } => {
                if !self.doc.is_editing() {
                    self.doc.begin("Resize")
                }
                self.pull(&pull, ((p.x - from.x) / self.camera.zoom, (p.y - from.y) / self.camera.zoom), p.shift, p.alt, p.cmd);
                self.gesture = Gesture::Resize { from, pull }
            }
            Gesture::End { line, first, still } => {
                if !self.doc.is_editing() {
                    self.doc.begin("Resize")
                }
                let (_, to) = slanted((still.x as f32, still.y as f32), at, p.shift);
                let (a, b) = if first { (to, still) } else { (still, to) };
                self.lay_line(s, &line, a, b);
                self.gesture = Gesture::End { line, first, still }
            }
            Gesture::Scale { from, scaling } => {
                if !self.doc.is_editing() {
                    self.doc.begin("Scale")
                }
                self.scale_to(s, &scaling, ((p.x - from.x) / self.camera.zoom, (p.y - from.y) / self.camera.zoom), p.alt);
                self.gesture = Gesture::Scale { from, scaling }
            }
            Gesture::Turn(g) => {
                if !self.doc.is_editing() {
                    self.doc.begin("Rotate")
                }
                self.spin(s, &g, at, p.shift);
                self.gesture = Gesture::Turn(g)
            }
            Gesture::Tug(t) => {
                self.tug_to(s, &t, pt(at.0, at.1), &p);
                self.gesture = Gesture::Tug(t)
            }
            Gesture::Swell(b) => {
                self.drag_width(s, b, pt(at.0, at.1));
                self.gesture = Gesture::Swell(b)
            }
            Gesture::Build(from) => {
                let to = pt(at.0, at.1);
                self.pick_regions(from, to);
                if let Some(r) = &mut self.regions {
                    r.removing = p.alt
                }
                self.gesture = Gesture::Build(to)
            }
            Gesture::Marquee { from, kept, .. } => {
                let mut v = kept.clone();
                v.extend(self.picked_in(s, Rect::between(from, at)));
                self.pick(v);
                self.gesture = Gesture::Marquee { from, to: at, kept }
            }
            Gesture::Draw { from, lines, .. } => {
                self.lined.clear();
                let (dx, dy) = if p.cmd || p.shift { (0.0, 0.0) } else { self.snap(&lines, &Rect::new(at.0, at.1, 0.0, 0.0), [None, None]) };
                self.gesture = Gesture::Draw { from, to: (at.0 + dx, at.1 + dy), square: p.shift, mid: p.alt, lines }
            }
            Gesture::Catch { from, kept, .. } => {
                let at = pt(at.0, at.1);
                self.catch_points(from, at, &kept);
                self.gesture = Gesture::Catch { from, to: at, kept }
            }
            Gesture::Knots { from, hold, lines } => {
                self.lined.clear();
                if self.doc.is_editing() || from.dist(pt(at.0, at.1)) >= self.reach(SLACK.into()) {
                    self.drag_knots(s, from, hold, &lines, pt(at.0, at.1), &p)
                }
                self.gesture = Gesture::Knots { from, hold, lines }
            }
            Gesture::Arm(arm) => {
                self.drag_arm(s, arm, pt(at.0, at.1), &p);
                self.gesture = Gesture::Arm(arm)
            }
            Gesture::Bend { spot, from, out } => {
                let out = self.drag_bend(s, spot, from, out, pt(at.0, at.1), &p);
                self.gesture = Gesture::Bend { spot, from, out }
            }
            Gesture::Bow { from, closing } => {
                self.pull_pen(from, closing, pt(at.0, at.1), &p);
                self.gesture = Gesture::Bow { from, closing }
            }
            Gesture::Sketch(line) => {
                self.gesture = Gesture::Sketch(line);
                self.sketch_to(pt(at.0, at.1))
            }
            Gesture::Words => {
                self.press_words(s, at, 1, true);
                self.gesture = Gesture::Words
            }
            g => self.gesture = g,
        }
        if self.doc.is_editing() {
            self.doc.tend();
            self.doc.follow()
        }
    }

    pub fn release(&mut self, s: &impl Sight, p: Press) {
        self.lined.clear();
        match std::mem::take(&mut self.gesture) {
            Gesture::Hold { from, click: Some(on), .. } if from.shift => self.pick_more(on),
            Gesture::Hold { click: Some(on), .. } if !p.shift => self.pick([on]),
            // Shift and a click right on a handle is for the layer that is there.
            Gesture::Resize { .. } | Gesture::Scale { .. } | Gesture::End { .. } | Gesture::Turn(_) if p.shift && !self.doc.is_editing() => {
                let at = self.camera.to_canvas(p.x, p.y);
                if let Some(l) = self.layer_at(s, at.0, at.1, p.cmd) {
                    self.pick_more(l)
                }
            }
            Gesture::Swell(_) => self.doc.commit(),
            Gesture::Build(_) => self.build(s),
            Gesture::Marquee { from, to, .. } if from == to && self.tool.picks() => {
                if let Some(b) = self.layer_at(s, from.0, from.1, false).filter(|b| self.doc.is_artboard(*b)) {
                    if p.shift { self.pick_more(b) } else { self.pick([b]) }
                }
            }
            Gesture::Draw { from, to, square, mid, .. } if self.tool.draws_a_line() => {
                let (a, b) = line_drawn(from, to, square, mid);
                self.draw_line(s, a, b)
            }
            Gesture::Draw { from, to, square, mid, .. } => self.draw(s, from, drawn(from, to, square, mid)),
            Gesture::End { line, .. } => {
                self.refit_around(s, vec![line.id]);
                self.doc.commit()
            }
            Gesture::Catch { from, to, kept } if from == to => {
                let at = (from.x as f32, from.y as f32);
                let own = self.points.as_ref().and_then(|p| s.rect_of(&self.doc, p.id));
                // Beside the layer, a click leaves its points for what is there.
                if own.is_some_and(|r| r.holds(at.0, at.1)) {
                    if let Some(points) = &mut self.points {
                        points.picked = kept
                    }
                } else if !p.shift {
                    match self.layer_at(s, at.0, at.1, p.cmd) {
                        Some(l) => self.pick([l]),
                        None => self.unpick(),
                    }
                    self.points = None
                }
            }
            Gesture::Knots { .. } => self.drop_knots(s),
            Gesture::Arm(_) | Gesture::Bend { .. } if self.doc.is_editing() => self.close_points_step(s),
            Gesture::Bow { closing: true, .. } => self.end_pen(s, true),
            Gesture::Sketch(line) => self.end_sketch(s, line),
            Gesture::Move { carry, .. } => {
                self.drop(s, carry);
                self.doc.commit()
            }
            Gesture::Resize { pull, .. } => {
                self.let_go(s, &pull);
                self.doc.commit()
            }
            Gesture::Scale { scaling, .. } => {
                self.end_scale(s, &scaling);
                self.doc.commit()
            }
            Gesture::Tug(t) => {
                let at = self.camera.to_canvas(p.x, p.y);
                self.drop_tug(s, &t, pt(at.0, at.1))
            }
            Gesture::Turn(g) => {
                self.end_turn(s, &g);
                self.doc.commit()
            }
            _ => {}
        }
    }

    /// The pointer moves with no button held.
    pub fn point(&mut self, s: &impl Sight, x: f32, y: f32, deep: bool, shift: bool, alt: bool) {
        let at = self.camera.to_canvas(x, y);
        self.point_pen(pt(at.0, at.1), &Press { shift, cmd: deep, ..Press::default() });
        match self.tool {
            Tool::Width => self.point_width(s, pt(at.0, at.1)),
            Tool::Builder => self.point_region(pt(at.0, at.1), alt),
            _ => {}
        }
        self.hover = if self.has_grips() { self.layer_at(s, at.0, at.1, deep) } else { None }
    }

    /// Esc, or anything that ends a gesture without its release: the document is as before it.
    pub fn stop(&mut self) {
        self.pull = None;
        self.lined.clear();
        let g = std::mem::take(&mut self.gesture);
        if matches!(g, Gesture::Knots { .. } | Gesture::Arm(_) | Gesture::Bend { .. }) && self.doc.is_editing() {
            self.doc.cancel();
            self.restore_points()
        }
        self.drop_regions();
        if matches!(g, Gesture::Swell(_) | Gesture::Move { .. } | Gesture::Resize { .. } | Gesture::Scale { .. } | Gesture::Turn(_) | Gesture::Tug(_) | Gesture::End { .. }) {
            self.doc.cancel();
            self.tidy()
        }
    }

    fn draw(&mut self, s: &impl Sight, from: (f32, f32), r: Rect) {
        let tool = if self.habits.keep_tool { self.tool } else { std::mem::take(&mut self.tool) };
        let click = r.w < 2.0 && r.h < 2.0;
        let r = if click && tool != Tool::Text { Rect::new(r.x, r.y, 100.0, 100.0) } else { r };
        let r = Rect::new(self.whole(r.x), self.whole(r.y), self.whole(r.w).max(1.0), self.whole(r.h).max(1.0));
        self.doc.commit();
        let steps = self.doc.steps();
        self.doc.begin(match tool {
            Tool::Frame => "Draw a frame",
            Tool::Section => "Draw a section",
            Tool::Ellipse => "Draw an ellipse",
            Tool::Polygon => "Draw a polygon",
            Tool::Star => "Draw a star",
            Tool::Text => "Write",
            _ => "Draw a rectangle",
        });
        let regular = matches!(tool, Tool::Polygon | Tool::Star);
        let id = self.doc.create(if regular { "svg" } else { "div" });
        let (name, kind, look) = match tool {
            Tool::Frame => ("Frame", "", "background-color: #ffffff; overflow: hidden"),
            Tool::Section => ("Section", "section", "background-color: #ffffff; border-radius: 2px; outline: 1px solid #ffffff1a; outline-offset: -1px"),
            Tool::Ellipse => ("Ellipse", "ellipse", "background-color: #d9d9d9; border-radius: 50%"),
            Tool::Polygon => ("Polygon", "polygon", "display: block; overflow: visible"),
            Tool::Star => ("Star", "star", "display: block; overflow: visible"),
            Tool::Text => ("", "text", "font-family: Inter; font-size: 16px; color: #000000"),
            _ => ("Rectangle", "rectangle", "background-color: #d9d9d9"),
        };
        if !name.is_empty() {
            let name = self.next_name(name);
            self.doc.set_attr(id, name::KALKA_NAME, &name)
        }
        if !kind.is_empty() {
            self.doc.set_attr(id, name::KALKA_TYPE, kind)
        }
        let size = if tool == Tool::Text && click { "width: max-content; white-space: pre".into() } else { format!("width: {}px; height: {}px", r.w, r.h) };
        self.doc.set_attr(id, name::STYLE, &format!("position: relative; {size}; {look}"));
        if regular {
            crate::drawing::fill_regular(&mut self.doc, id)
        }
        self.wear_usual(id);
        self.place_new(s, id, from, &r);
        if tool == Tool::Section || tool == Tool::Frame && !click {
            self.take_covered(s, id, &r)
        }
        self.doc.commit();
        if tool == Tool::Text { self.write_new(id, steps) } else { self.pick([id]) }
    }
}

impl Editor {
    /// The frame something put at a point goes in; none for the canvas.
    pub(crate) fn frame_under(&self, s: &impl Sight, at: (f32, f32)) -> Option<Id> {
        let d = &self.doc;
        s.hits(at.0, at.1, 0.0).into_iter().next().and_then(|top| d.up(top).find(|u| is_frame(d, *u) && kind_of(d, *u) != "group" && self.is_free(*u)))
    }
    /// Puts a layer that is nowhere yet with its corner and its size at `r`, in the frame under its middle.
    pub fn put_new(&mut self, s: &impl Sight, id: Id, r: &Rect) {
        self.place_new(s, id, r.center(), r)
    }
    /// Puts a new layer in the frame under a point: where it was drawn, or among those it lays out.
    pub(crate) fn place_new(&mut self, s: &impl Sight, id: Id, at: (f32, f32), r: &Rect) {
        let Some(parent) = self.frame_under(s, at).filter(|p| self.may_go_in(id, *p)) else {
            let body = self.body();
            self.doc.set_place(id, r.x, r.y);
            return self.doc.insert(id, body, NONE);
        };
        if flow_of(&self.doc, parent) != Flow::Free && let Some(l) = self.slot(s, parent, &|_| false, pt(at.0, at.1)) {
            settle(&mut self.doc, id);
            restyle(&mut self.doc, id, &[("flex-shrink", "0")]);
            return self.doc.insert(id, parent, l.before);
        }
        self.doc.insert(id, parent, NONE);
        restyle(&mut self.doc, id, &[("position", "absolute")]);
        ground(&mut self.doc, parent);
        // Drawn on a turned frame, it is turned with it: its middle is where it was drawn.
        let up = matrix_of(&self.doc, s, parent);
        let c = up.back().unwrap_or_default().on(pt(r.center().0, r.center().1));
        let at = if up.is_same() { *r } else { Rect::new((c.x as f32 - r.w / 2.0).round(), (c.y as f32 - r.h / 2.0).round(), r.w, r.h) };
        self.put(s, id, &at, (false, false))
    }
}

/// The box drawn from one point to another: from its corner, or with `mid` from its middle.
fn drawn(a: (f32, f32), b: (f32, f32), square: bool, mid: bool) -> Rect {
    let side = (b.0 - a.0).abs().max((b.1 - a.1).abs());
    let b = if square { (a.0 + side.copysign(b.0 - a.0), a.1 + side.copysign(b.1 - a.1)) } else { b };
    Rect::between(if mid { (2.0 * a.0 - b.0, 2.0 * a.1 - b.1) } else { a }, b)
}
fn line_drawn(a: (f32, f32), b: (f32, f32), steps: bool, mid: bool) -> (Pt, Pt) {
    let (a, b) = slanted(a, b, steps);
    (if mid { a * 2.0 - b } else { a }, b)
}

/// The ends of a line being drawn; by steps of 45 degrees with `steps`.
pub(crate) fn slanted(a: (f32, f32), b: (f32, f32), steps: bool) -> (Pt, Pt) {
    let (a, b) = (pt(a.0, a.1), pt(b.0, b.1));
    if !steps || a == b {
        return (a, b);
    }
    let v = b - a;
    let turn = (v.y.atan2(v.x) / std::f64::consts::FRAC_PI_4).round() * 45.0;
    let way = Matrix::turn(turn).on(pt(1.0, 0.0));
    (a, a + way * v.dot(way))
}
