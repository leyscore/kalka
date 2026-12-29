// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the canvas shows of a design beside the design: the pixels, layout guides, outlines of masks and
//! frames, guides, distances. What to show is chosen in the View menu and kept in the settings.
use crate::{Kalka, Tab};
use crate::stage::{RULER, seen};
use kalka_canvas::{Camera, Canvas, Look, Outlines};
use kalka_doc::{Doc, Id};
use kalka_edit::{Editor, Frame, Guide, Knob, Marked, Stand, distances, grids_of, guides_of};
use kalka_gfx::Line;
use kalka_prefs::{Outline, Prefs, Preview};
use kalka_ui::theme::*;
use kalka_ui::{Cursor, Mods, Painter, Rect, txt};
use kalka_vector::{Bounds, Knot, Matrix, Path, Pt, Seg, Thread, inside_at, weave};

/// What the View menu shows or hides.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Show {
    Rulers,
    PixelGrid,
    LayoutGrids,
    /// All layers as lines, or the selection.
    Outlines(Outline),
    HiddenLayers,
    ObjectBounds,
    MaskOutlines,
    FrameOutlines,
    Pixels(Preview),
    /// Design issues.
    Issues,
    /// The arrows between screens.
    Arrows,
    /// The agents at work.
    Agents,
    /// The pointers of the others.
    Others,
}

impl Show {
    pub fn is_on(self, k: &Kalka) -> bool {
        let p = &k.own.prefs;
        match self {
            Show::Rulers => p.rulers,
            Show::PixelGrid => p.pixel_grid,
            Show::LayoutGrids => p.layout_grids,
            Show::Outlines(o) => p.outlines == o,
            Show::HiddenLayers => p.outline_hidden,
            Show::ObjectBounds => p.outline_bounds,
            Show::MaskOutlines => p.mask_outlines,
            Show::FrameOutlines => p.frame_outlines,
            Show::Pixels(x) => p.pixel_preview == x,
            Show::Issues => p.issue_marks,
            Show::Arrows => crate::screens::are_shown(k),
            Show::Agents => p.agents_on_canvas,
            Show::Others => p.others_on_canvas,
        }
    }
    pub fn flip(self, k: &mut Kalka) {
        let on = self.is_on(k);
        if self == Show::Arrows {
            return crate::screens::show(k, !on);
        }
        k.own.prefs.set(|p| {
            match self {
                Show::Rulers => p.rulers = !on,
                Show::PixelGrid => p.pixel_grid = !on,
                Show::LayoutGrids => p.layout_grids = !on,
                Show::Outlines(o) => p.outlines = if on { Outline::None } else { o },
                Show::HiddenLayers => p.outline_hidden = !on,
                Show::ObjectBounds => p.outline_bounds = !on,
                Show::MaskOutlines => p.mask_outlines = !on,
                Show::FrameOutlines => p.frame_outlines = !on,
                Show::Pixels(x) => p.pixel_preview = x,
                Show::Issues => p.issue_marks = !on,
                Show::Arrows => {}
                Show::Agents => p.agents_on_canvas = !on,
                Show::Others => p.others_on_canvas = !on,
            }
        })
    }
}

/// How pages are to be drawn.
pub(crate) fn look(p: &Prefs, t: &Tab, light: bool, calm: bool) -> Look {
    let e = &t.edit;
    // What is selected in a closed dialog can be seen.
    let mut as_if = t.as_if.clone();
    as_if.open.extend(kalka_element::opened_for(&e.doc, &e.picked()[..e.picked().len().min(MOST)]));
    let of = match p.outlines {
        Outline::None => None,
        Outline::All => Some(None),
        Outline::Selection => (!e.picked().is_empty()).then(|| Some(e.picked().to_vec())),
    };
    Look {
        calm,
        tried: None,
        font: None,
        // On a design's own white, black lines.
        outlines: of.map(|of| Outlines { white: of.is_none() && !light, of, bounds: p.outline_bounds, hidden: p.outline_hidden }),
        pixels: match p.pixel_preview {
            Preview::Off => None,
            Preview::One => Some(1.0),
            Preview::Two => Some(2.0),
        },
        as_if,
    }
}

/// From this zoom each pixel has its square.
const PIXEL: f32 = 8.0;
const PIXEL_LINE: Ink = Ink::over(0xffffff24, 0x0000000e);
const MASK: Ink = Ink::same(0x0d99ffff);
const FRAME: Ink = Ink::over(0xffffff33, 0x00000080);
const UNSEEN: Ink = Ink::over(0xffffff66, 0x00000066);
/// Outlines at once, at most.
const MOST: usize = 600;
const GUIDE: Ink = Ink::same(0xd94a33c7);
const GUIDE_HOVER: Ink = Ink::same(0xf56642ff);
const GUIDE_HELD: Ink = Ink::same(0x1a73f2ff);
const DISTANCE: Ink = Ink::same(0xf24822ff);

fn dashes(p: &mut Painter, a: (f32, f32), b: (f32, f32), dash: (f32, f32), c: Ink) {
    let color = c.of(p.light);
    p.scene.line(a, b, Line { width: 1.0, color, dash })
}

/// A page as one pane of the canvas shows it: the editor's, or one the editor is not in.
pub(crate) struct Seen<'a> {
    pub doc: &'a Doc,
    pub camera: Camera,
    pub picked: &'a [Id],
    pub hover: Option<Id>,
    pub marked: &'a Marked,
}
impl<'a> Seen<'a> {
    pub fn of(e: &'a Editor) -> Seen<'a> {
        Seen { doc: &e.doc, camera: e.camera, picked: e.picked(), hover: e.hover, marked: e.marked() }
    }
}

/// Over the design, under the marks of the selection. `r` is the view.
pub(crate) fn under(k: &Kalka, e: &Seen, c: &Canvas, p: &mut Painter, r: Rect) {
    let prefs = &k.own.prefs;
    let to = |b: Rect| e.camera.rect_to_view(b).moved(r.x, r.y);
    if prefs.pixel_grid && e.camera.zoom >= PIXEL {
        let z = e.camera.zoom;
        let first = |from: f32| (from.ceil() - from) * z;
        for i in 0..=(r.w / z) as usize {
            let x = r.x + (first(e.camera.x) + i as f32 * z).round();
            p.fill(Rect::new(x, r.y, 1.0, r.h), PIXEL_LINE)
        }
        for i in 0..=(r.h / z) as usize {
            let y = r.y + (first(e.camera.y) + i as f32 * z).round();
            p.fill(Rect::new(r.x, y, r.w, 1.0), PIXEL_LINE)
        }
    }
    if prefs.layout_grids {
        for id in e.marked.grids.iter().copied().filter(|i| e.doc.has(*i)) {
            let Some(b) = c.rect_of(e.doc, id).filter(|b| to(*b).touches(&r)) else { continue };
            for g in grids_of(e.doc, id, b.w, b.h) {
                grid(e, p, r, b, &g)
            }
        }
    }
    let picked = prefs.outlines == Outline::Selection;
    for l in c.unseen().filter(|l| !picked || e.picked.iter().any(|i| e.doc.is_inside(l.id, *i))).take(MOST) {
        let b = to(l.rect);
        for (x, y) in [((b.x, b.y), (b.right(), b.y)), ((b.right(), b.y), (b.right(), b.bottom())), ((b.x, b.bottom()), (b.right(), b.bottom())), ((b.x, b.y), (b.x, b.bottom()))] {
            dashes(p, x, y, (3.0, 3.0), UNSEEN)
        }
    }
    if prefs.mask_outlines || prefs.frame_outlines {
        let mut left = MOST;
        for (board, at) in c.boards().filter(|b| to(b.1).touches(&r)) {
            let layers = c.layers(board).iter().map(|l| (l.id, l.rect.moved(at.x, at.y)));
            for (id, b) in layers.filter(|l| to(l.1).touches(&r)) {
                let mask = kalka_edit::is_mask(e.doc, id);
                if left > 0 && (mask && prefs.mask_outlines || !mask && prefs.frame_outlines && kalka_edit::is_ground(e.doc, id)) {
                    left -= 1;
                    p.outline(to(b), 1.0, if mask { MASK } else { FRAME })
                }
            }
        }
    }
}

/// `b` is the frame, on the canvas.
fn grid(e: &Seen, p: &mut Painter, r: Rect, b: Rect, g: &kalka_edit::Grid) {
    let color = Ink::same(g.color.bits());
    let v = e.camera.rect_to_view(b).moved(r.x, r.y);
    let z = e.camera.zoom;
    p.scene.push_clip(v);
    if let Some(step) = g.every.filter(|s| s * z >= 2.0) {
        for upright in [true, false] {
            let (from, long, near, far) = if upright { (v.x, b.w, r.x, r.right()) } else { (v.y, b.h, r.y, r.bottom()) };
            // Only the lines in sight.
            let first = ((near - from) / z - g.offset) / step;
            let last = ((far - from) / z - g.offset) / step;
            for i in first.floor().max(0.0) as i64..=last.ceil().max(0.0) as i64 {
                let at = g.offset + i as f32 * step;
                if (0.0..long).contains(&at) {
                    let at = from + at * z;
                    p.fill(if upright { Rect::new(at - 0.5, v.y, 1.0, v.h) } else { Rect::new(v.x, at - 0.5, v.w, 1.0) }, color)
                }
            }
        }
    }
    for (from, to) in &g.bands {
        let long = (to - from) * z;
        p.fill(if g.upright { Rect::new(v.x + from * z, v.y, long, v.h) } else { Rect::new(v.x, v.y + from * z, v.w, long) }, color)
    }
    p.scene.pop_clip()
}

// ---- guides

/// `(what it crosses, whether it stands, where it is on the canvas)`, as the editor gives it.
fn line(at_view: &Camera, p: &mut Painter, r: Rect, (owner, upright, at): (Option<Rect>, bool, f32), c: Ink) {
    let v = at_view.to_view(at, at);
    let x = if upright { r.x + v.0.round() } else { r.y + v.1.round() };
    let over = owner.map(|o| at_view.rect_to_view(o).moved(r.x, r.y));
    let (a, b) = match (over, upright) {
        (None, true) => (r.y, r.bottom()),
        (None, false) => (r.x, r.right()),
        (Some(o), true) => (o.y, o.bottom()),
        (Some(o), false) => (o.x, o.right()),
    };
    // The page's reads heavier.
    let wide = if owner.is_none() { 2.0 } else { 1.0 };
    p.fill(if upright { Rect::new(x - 0.5, a, wide, b - a) } else { Rect::new(a, x - 0.5, b - a, wide) }, c)
}

/// Those of a pane the editor is not in.
pub(crate) fn guides_aside(e: &Seen, c: &Canvas, p: &mut Painter, r: Rect) {
    for g in e.marked.guides.iter().filter(|i| e.doc.has(**i)).flat_map(|i| guides_of(e.doc, *i)) {
        if let Some((owner, at)) = g.spot(c, e.doc) {
            line(&e.camera, p, r, (owner, g.upright, at), GUIDE)
        }
    }
}
pub(crate) fn guides(e: &Editor, c: &Canvas, p: &mut Painter, r: Rect, hover: Option<Guide>) {
    for g in e.guides() {
        let Some((owner, at)) = e.spot(c, &g) else { continue };
        let ink = if e.picked_guide() == Some((g.owner, g.n)) {
            GUIDE_HELD
        } else if hover == Some(g) {
            GUIDE_HOVER
        } else {
            GUIDE
        };
        line(&e.camera, p, r, (owner, g.upright, at), ink)
    }
    if let Some(h) = e.held_guide(c) {
        line(&e.camera, p, r, h, GUIDE_HELD);
        // A frame's goes on across the view.
        if h.0.is_some() {
            let v = e.camera.to_view(h.2, h.2);
            let (a, b) = if h.1 { ((r.x + v.0, r.y), (r.x + v.0, r.bottom())) } else { ((r.x, r.y + v.1), (r.right(), r.y + v.1)) };
            dashes(p, a, b, (3.0, 4.0), GUIDE_HELD)
        }
    }
}

/// On the rulers: where the guide that moves is, or the clicked one and the one pointed at.
pub(crate) fn guide_places(e: &Editor, c: &Canvas, p: &mut Painter, r: Rect, hover: Option<Guide>) {
    let mut all: Vec<(Option<Rect>, bool, f32)> = vec![];
    match e.held_guide(c) {
        Some(h) => all.push(h),
        None => {
            for g in e.guides().filter(|g| hover == Some(*g) || e.picked_guide() == Some((g.owner, g.n))) {
                all.extend(e.spot(c, &g).map(|(o, at)| (o, g.upright, at)))
            }
        }
    }
    let t = txt(10.0).color(DISTANCE).line(15.0);
    for (owner, upright, at) in all {
        // The number is counted from what the guide belongs to.
        let from = owner.map_or(0.0, |o| if upright { o.x } else { o.y });
        let s = format!("{}", (at - from).round());
        let w = p.width(&s, t);
        let v = e.camera.to_view(at, at);
        if upright && v.0 >= RULER {
            let x = r.x + v.0 - w / 2.0;
            p.fill(Rect::new(x - 3.0, r.y + 2.0, w + 6.0, 15.0), kalka_ui::theme::RULER);
            p.words(&s, t, x, r.y + 2.0);
        } else if !upright && v.1 >= RULER {
            let y = r.y + v.1;
            p.fill(Rect::new(r.x + 2.0, y - w / 2.0 - 3.0, 15.0, w + 6.0), kalka_ui::theme::RULER);
            p.words_up(&s, t, r.x + 2.0, y + w / 2.0);
        }
    }
}

// ---- distances

/// The layer pointed at with Alt held, and how far it is from the selection.
pub(crate) fn measured(e: &Editor, c: &Canvas, mods: Mods) -> Option<(Rect, Rect)> {
    let over = e.hover.filter(|h| mods.alt && !e.is_busy() && !e.is_picked(*h))?;
    Some((e.bounds(c)?, c.rect_of(&e.doc, over)?))
}
pub(crate) fn draw_distances(e: &Editor, p: &mut Painter, r: Rect, (from, to): (Rect, Rect)) {
    let view = |b: Rect| e.camera.rect_to_view(b).moved(r.x, r.y);
    p.outline(view(to), 1.0, DISTANCE);
    let t = txt(10.0).color(Ink::WHITE).line(18.0);
    for g in distances(from, to) {
        let long = g.to - g.from;
        let l = view(if g.across { Rect::new(g.from, g.cross, long, 0.0) } else { Rect::new(g.cross, g.from, 0.0, long) });
        p.fill(Rect::new(l.x, l.y, l.w.max(1.0), l.h.max(1.0)), DISTANCE);
        let s = format!("{}", long.round());
        let w = p.width(&s, t);
        let (x, y) = l.center();
        p.round(Rect::new(x - w / 2.0 - 5.0, y - 9.0, w + 10.0, 18.0), 3.0, DISTANCE);
        p.words(&s, t, x - w / 2.0, y - 9.0);
    }
}

// ---- paddings, gaps, corners and layers that stand even

/// The lines over a space, what tints it, and what its value is written on.
const PADDING: [Ink; 3] = [Ink::same(0x4b74f0d1), Ink::same(0x4b74f01a), Ink::same(0x4597f8ff)];
const GAP: [Ink; 3] = [Ink::same(0xff52adc7), Ink::same(0xff52ad1a), Ink::same(0xe245afff)];
const GAP_FULL: Ink = Ink::same(0xff52adff);
/// Between two lines over a space.
const HATCH: f32 = 8.0;

/// What the pointer looks like over a knob; `None` for one that is only pressed.
pub(crate) fn knob_cursor(e: &Editor, n: Knob) -> Option<Cursor> {
    let across = match n {
        Knob::Corner(_) => return Some(Cursor::Arrow),
        Knob::Tidy => return Some(Cursor::Hand),
        Knob::Middle(_) => return Some(Cursor::Grab),
        Knob::Padding(i) => i % 2 == 1,
        Knob::Gap => e.one().is_some_and(|i| kalka_edit::flow_of(&e.doc, i) == kalka_edit::Flow::Row),
        Knob::Room(a) => a == kalka_edit::Axis::X,
    };
    Some(if across { Cursor::SizeX } else { Cursor::SizeY })
}

/// What can be pulled on the canvas. `at` is the pointer, in the view.
pub(crate) fn knobs(e: &Editor, c: &Canvas, p: &mut Painter, r: Rect, at: Option<(f32, f32)>) {
    let tugs = e.is_tugging();
    if e.is_busy() && tugs.is_none() {
        return;
    }
    let lit = tugs.or_else(|| at.and_then(|(x, y)| e.knob_at(c, x, y)));
    let mid = |r: &Rect| Pt { x: r.center().0.into(), y: r.center().1.into() };
    if e.picked().len() > 1 {
        let stand = e.stand(c);
        if let Some(b) = e.tidy_spot(c).filter(|_| tugs.is_none() && matches!(stand, Stand::Uneven)) {
            let b = b.moved(r.x, r.y);
            let (ground, dots) = if lit == Some(Knob::Tidy) { (ACCENT, Ink::WHITE) } else { (Ink::WHITE, ACCENT) };
            p.round(b, 5.0, ACCENT);
            p.round(b.grown(-1.0), 4.0, ground);
            for i in 0..4 {
                p.round(Rect::new(b.x + 5.0 + (i % 2) as f32 * 6.0, b.y + 5.0 + (i / 2) as f32 * 6.0, 4.0, 4.0), 1.0, dots)
            }
        }
        // A layer in hand is out of line: there is nothing even to show.
        let Stand::Even(even) = stand else { return };
        if matches!(tugs, Some(Knob::Middle(_))) {
            return;
        }
        let mut value = None;
        for (a, b) in even.rooms() {
            let on = lit == Some(Knob::Room(a));
            if on {
                hatch(e, p, r, &Frame::new(b, Matrix::SAME), b, GAP);
                value = value.or(tugs.map(|_| mid(&b)))
            }
            let (x, y) = seen(e, r, mid(&b));
            let (dx, dy) = if a == kalka_edit::Axis::X { (0.0, 6.0) } else { (6.0, 0.0) };
            p.line((x - dx, y - dy), (x + dx, y + dy), if on { 3.0 } else { 2.0 }, GAP_FULL)
        }
        for (id, m) in even.middles() {
            ring(p, seen(e, r, m), 9.5, 1.5, GAP_FULL, lit == Some(Knob::Middle(id)))
        }
        if let (Some(m), Some(n)) = (value, tugs) {
            amount(e, c, p, seen(e, r, m), n, 14.0, GAP[2])
        }
        return;
    }
    let inside = at.is_some_and(|(x, y)| {
        let at = e.camera.to_canvas(x, y);
        e.frame(c).is_some_and(|f| f.back(Pt { x: at.0.into(), y: at.1.into() }).is_some_and(|q| f.r.grown(6.0 / e.camera.zoom).holds(q.x as f32, q.y as f32)))
    });
    if !inside && tugs.is_none() {
        return;
    }
    if let Some((f, all)) = e.spaces(c).filter(|_| !matches!(tugs, Some(Knob::Corner(_)))) {
        let mut value = None;
        for s in &all {
            let inks = if s.knob == Knob::Gap { GAP } else { PADDING };
            let m = f.on(mid(&s.r));
            if lit == Some(s.knob) {
                hatch(e, p, r, &f, s.r, inks);
                value = value.or(Some((m, s.knob, inks[2])))
            }
            let half = f64::from(12.0 / e.camera.zoom);
            let along = f.m.bend(if s.across { Pt { x: 0.0, y: half } } else { Pt { x: half, y: 0.0 } });
            p.line(seen(e, r, m - along), seen(e, r, m + along), 1.5, inks[0])
        }
        if let Some((m, n, ink)) = value {
            amount(e, c, p, seen(e, r, m), n, 18.0, ink)
        }
    }
    if let Some(dots) = e.corner_dots(c).filter(|_| matches!(tugs, None | Some(Knob::Corner(_)))) {
        for (i, d) in dots.iter().enumerate() {
            ring(p, seen(e, r, *d), 8.0, 1.0, ACCENT, lit == Some(Knob::Corner(i)))
        }
        if let Some(n @ Knob::Corner(i)) = tugs {
            let (x, y) = seen(e, r, dots[i.min(3)]);
            amount(e, c, p, (x + 4.0, y + 30.0), n, 14.0, ACCENT)
        }
    }
}
fn ring(p: &mut Painter, (x, y): (f32, f32), side: f32, wide: f32, ink: Ink, full: bool) {
    let b = Rect::new(x - side / 2.0, y - side / 2.0, side, side);
    p.round(b, side / 2.0, ink);
    if !full {
        p.round(b.grown(-wide), side / 2.0 - wide, Ink::WHITE)
    }
}
/// The value of a knob, up and right of a point.
fn amount(e: &Editor, c: &Canvas, p: &mut Painter, (x, y): (f32, f32), n: Knob, far: f32, ink: Ink) {
    let Some(v) = e.knob_value(c, n) else { return };
    let t = txt(11.0).color(Ink::WHITE).line(17.0);
    let s = format!("{}", v.round());
    let w = p.width(&s, t) + 9.0;
    let b = Rect::new((x + far - w / 2.0).round(), (y - far - 8.5).round(), w, 17.0);
    p.round(b, 3.0, ink);
    p.words(&s, t, b.x + 4.5, b.y);
}
/// Lines at 45 degrees over a part of a frame, tinted.
fn hatch(e: &Editor, p: &mut Painter, r: Rect, f: &Frame, b: Rect, [ink, tint, _]: [Ink; 3]) {
    if b.is_empty() {
        return;
    }
    let at = |x: f32, y: f32| seen(e, r, f.on(Pt { x: x.into(), y: y.into() }));
    if f.m.is_same() {
        p.fill(e.camera.rect_to_view(b).moved(r.x, r.y), tint)
    }
    // No more lines than can be told apart, however large the space is.
    let step = (HATCH / e.camera.zoom).max((b.w + b.h) / 400.0);
    for i in 0..=((b.w + b.h) / step) as usize {
        // Each climbs as far as it goes to the right.
        let foot = b.x - b.h + i as f32 * step;
        let (from, to) = (foot.max(b.x), (foot + b.h).min(b.right()));
        if to > from {
            let (a, z) = (at(from, b.bottom() - (from - foot)), at(to, b.bottom() - (to - foot)));
            if Rect::between(a, z).grown(1.0).touches(&r) {
                p.line(a, z, 1.0, ink)
            }
        }
    }
}

/// The handles of the Variable width tool: a line across the stroke, its ends pull the edges.
pub(crate) fn widths(e: &Editor, c: &Canvas, p: &mut Painter, r: Rect) {
    for m in e.width_marks(c) {
        let ink = if m.faint { ACCENT.fade(0.5) } else { ACCENT };
        let [at, left, right] = [m.at, m.left, m.right].map(|v| seen(e, r, v));
        p.line(left, right, 1.0, ink);
        for end in [left, right] {
            ring(p, end, 7.0, 1.0, ink, m.held)
        }
        let b = Rect::new(at.0 - 3.0, at.1 - 3.0, 6.0, 6.0);
        p.round(b, 1.0, ink);
        if !m.held && !m.faint {
            p.round(b.grown(-1.0), 0.0, Ink::WHITE)
        }
    }
}
/// The regions of the Shape builder: the one under the pointer, and those picked, tinted.
pub(crate) fn regions(e: &Editor, p: &mut Painter, r: Rect) {
    let Some(all) = e.regions() else { return };
    let zoom = f64::from(e.camera.zoom);
    for (i, region) in all.all.iter().enumerate() {
        let on = all.picked.contains(&i) || all.under == Some(i);
        let ink = if all.removing { DISTANCE } else { ACCENT };
        // It is drawn as it is seen, a row of the screen at a time.
        let lines: Vec<(Pt, Pt)> = region.path.flat(0.2 / zoom).into_iter().map(|(a, b)| (seen(e, r, a), seen(e, r, b))).map(|(a, b)| (Pt { x: a.0.into(), y: a.1.into() }, Pt { x: b.0.into(), y: b.1.into() })).collect();
        let Some(b) = Bounds::of(lines.iter().map(|l| l.0)) else { continue };
        if on {
            let (top, foot) = (b.min.y.max(r.y.into()).floor() as i64, b.max.y.min(r.bottom().into()).ceil() as i64);
            for y in top..foot {
                for (from, to) in inside_at(&lines, y as f64 + 0.5) {
                    p.fill(Rect::new(from as f32, y as f32, (to - from) as f32, 1.0), ink.fade(0.25))
                }
            }
        }
        for (a, z) in &lines {
            let ends = [(a.x as f32, a.y as f32), (z.x as f32, z.y as f32)];
            if Rect::between(ends[0], ends[1]).grown(1.0).touches(&r) {
                p.line(ends[0], ends[1], if on { 1.5 } else { 1.0 }, if on { ink } else { ACCENT.fade(0.6) })
            }
        }
    }
}

/// The path being drawn or edited, its points and their handles.
pub fn points(e: &Editor, p: &mut Painter, r: Rect) {
    let sight = r.grown(8.0);
    let at = |v: Pt| seen(e, r, v);
    let along = |p: &mut Painter, path: &Path, wide: f32, ink: Ink| {
        for s in path.segs() {
            let ends = [s.a, s.b, s.c, s.d].map(at);
            let around = ends[1..].iter().fold(Rect::between(ends[0], ends[0]), |b, q| b.around(&Rect::between(*q, *q)));
            if !around.grown(1.0).touches(&sight) {
                continue;
            }
            let n = if s.line { 1 } else { s.steps(0.2 / f64::from(e.camera.zoom)) };
            let mut from = ends[0];
            for i in 1..=n {
                let to = at(s.at(i as f64 / n as f64));
                p.line(from, to, wide, ink);
                from = to
            }
        }
    };
    let dot = |p: &mut Painter, v: Pt, side: f32, ring: f32, full: bool| {
        let (x, y) = at(v);
        if !sight.holds(x, y) {
            return;
        }
        let b = Rect::new(x - side / 2.0, y - side / 2.0, side, side);
        let (edge, inside) = if full { (Ink::WHITE, ACCENT) } else { (ACCENT, Ink::WHITE) };
        p.round(b, ring, edge);
        p.round(b.grown(-1.0), (ring - 1.0).max(0.0), inside)
    };
    let arms = |p: &mut Painter, k: &Knot| {
        for v in [k.has_into().then(|| k.at + k.into), k.has_out().then(|| k.at + k.out)].into_iter().flatten() {
            p.line(at(k.at), at(v), 1.0, ACCENT);
            dot(p, v, 6.0, 3.0, false)
        }
    };
    let hand: Vec<Seg> = e.sketch().windows(2).map(|w| Seg::line(w[0], w[1])).collect();
    for s in hand {
        p.line(at(s.a), at(s.d), 1.5, ACCENT)
    }
    if let Some(held) = e.points() {
        along(p, &weave(&held.threads), 1.0, ACCENT);
        if e.trace().is_none() {
            for (arm, v) in held.arms() {
                p.line(at(held.knot(arm.spot).at), at(v), 1.0, ACCENT);
                dot(p, v, 6.0, 3.0, held.arm == Some(arm))
            }
            for s in held.spots() {
                let on = held.picked.contains(&s);
                dot(p, held.knot(s).at, if on { 9.0 } else { 7.0 }, 4.5, on)
            }
        }
    }
    let Some(t) = e.trace() else { return };
    along(p, &weave(&[Thread { knots: t.knots.clone(), closed: false }]), 1.5, ACCENT);
    let next = if t.closing { t.knots.first().copied() } else { t.next.map(Knot::sharp) };
    if let (Some(last), Some(next)) = (t.knots.last(), next) {
        along(p, &weave(&[Thread { knots: vec![*last, next], closed: false }]), 1.0, ACCENT.fade(0.6))
    }
    let last = t.knots.len().saturating_sub(1);
    for (i, k) in t.knots.iter().enumerate() {
        if i == last || i == 0 && t.closing {
            arms(p, k)
        }
        dot(p, k.at, if i == 0 && t.closing { 9.0 } else { 7.0 }, 4.5, i == last || i == 0 && t.closing)
    }
}

