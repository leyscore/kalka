// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A layer as Figma's record: what it is, where it stands, how it lays its layers out.
use super::Writer;
use super::paint::{blend, matrix, vector};
use super::rec::{Rec, V, rec};
use super::seen::*;
use kalka_canvas::LAYER;
use kalka_doc::{Id, Name, name};
use kalka_export::look::Paper;
use kalka_shade::Shade;
use kalka_style::props::member;
use kalka_style::swell::{BRUSH, WIDTHS};
use kalka_style::{Blend, Pin, Sizing, Unit, flow, look};

/// A record and what it holds. Its id and its place among the others come when it is written.
#[derive(Clone, Debug, Default)]
pub struct Made {
    pub rec: Rec,
    pub kids: Vec<Kid>,
}
#[derive(Clone, Debug)]
pub enum Kid {
    Layer(Id),
    /// One the document has no layer for: the words in a box, a shape of a drawing.
    Own(Made),
}

/// What a field is when a record does not have it, for those that a copy may lack.
pub fn default_of(name: &str) -> Option<V> {
    Some(match name {
        "visible" => true.into(),
        "opacity" => 1.0.into(),
        "fillPaints" | "strokePaints" | "effects" | "dashPattern" | "layoutGrids" => V::List(vec![]),
        "locked" | "frameMaskDisabled" | "bordersTakeSpace" | "borderStrokeWeightsIndependent" | "rectangleCornerRadiiIndependent" | "resizeToFit" => false.into(),
        "strokeWeight" | "cornerRadius" | "cornerSmoothing" | "stackChildPrimaryGrow" | "stackSpacing" | "stackCounterSpacing" | "stackVerticalPadding" | "stackPaddingRight" | "stackPaddingBottom" | "stackHorizontalPadding"
        | "maxLines" | "paragraphSpacing" | "paragraphIndent" | "listSpacing" | "gridRowGap" | "gridColumnGap" | "rectangleTopLeftCornerRadius" | "rectangleTopRightCornerRadius"
        | "rectangleBottomRightCornerRadius" | "rectangleBottomLeftCornerRadius" => 0.0.into(),
        "stackMode" | "textDecoration" | "strokeCap" => "NONE".into(),
        "stackPositioning" | "stackChildAlignSelf" | "stackCounterAlignContent" => "AUTO".into(),
        "stackWrap" => "NO_WRAP".into(),
        "stackPrimaryAlignItems" | "stackCounterAlignItems" => "MIN".into(),
        "strokeAlign" => "INSIDE".into(),
        "strokeJoin" => "MITER".into(),
        "textTruncation" => "DISABLED".into(),
        "variableConsumptionMap" => rec! { "entries": Vec::<Rec>::new() }.into(),
        _ => return None,
    })
}

/// A kid as its frame places it.
struct Spot {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    /// It takes no part in the frame's layout.
    floats: bool,
    /// It is turned or stretched where it stands.
    turned: bool,
    fill: [bool; 2],
    own: String,
}
const NEAR: f64 = 0.75;
/// Auto layout along a line, `true` across: what the kids' places say it is.
struct Line {
    row: bool,
    gap: f64,
    pad: [f64; 4],
    along: &'static str,
    across: &'static str,
    wrap: Option<f64>,
}

impl Writer<'_> {
    /// Makes the records of a layer and of all it holds.
    pub fn make(&mut self, b: &Board, paper: &Paper, id: Id) {
        let Some(s) = b.seen.get(&id) else { return };
        let d = self.d;
        let tag = d.node(id).tag_name();
        let kind = d.attr(id, name::KALKA_TYPE);
        let v = &s.css;
        let mut r = rec! { "name": d.layer_name(id), "size": vector(s.w, s.h), "transform": matrix(s.at) };
        let shown = !s.hidden && !d.has_attr(id, name::HIDDEN) && !matches!(v.get(VISIBILITY), "hidden" | "collapse");
        r.put("visible", shown);
        let see = v.get(OPACITY).parse::<f64>().unwrap_or(1.0);
        r.put("opacity", see);
        r.put("blendMode", match Blend::of(v.get(BLEND)) { Some(m) if m != Blend::Normal => blend(m), _ => blend(look::blend(self.said, id)) });
        if d.has_attr(id, name::KALKA_LOCKED) {
            r.put("locked", true)
        }
        self.bind(id, &mut r);
        let mut kids = vec![];
        if b.texts.contains(&id) {
            if self.has_box(s) {
                r.put("type", "FRAME");
                let text = self.boxed_text(b, id, s);
                self.text_row(id, s, &text, &mut r);
                self.dress(b, id, s, &mut r);
                let mut text = text;
                for (name, v) in [("type", "TEXT"), ("blendMode", "PASS_THROUGH")] {
                    text.put(name, v)
                }
                kids.push(Kid::Own(Made { rec: text, kids: vec![] }))
            } else {
                let t = self.plain_text(b, id, s);
                t.0.into_iter().for_each(|(k, v)| r.put(k, v));
                r.put("type", "TEXT");
                self.lights(id, s, true, &mut r)
            }
        } else if tag == name::SVG {
            kids = self.drawing(b, paper, id, s, &mut r)
        } else if matches!(d.node(id).tag(), "img" | "video" | "canvas" | "iframe" | "object" | "embed" | "audio" | "progress" | "meter") {
            r.put("type", "ROUNDED_RECTANGLE");
            let fills = self.shown_picture(b, id, s);
            r.put("fillPaints", fills);
            self.edges(id, s, &mut r);
            self.corners(id, s, &mut r);
            self.lights(id, s, false, &mut r)
        } else {
            kids = self.frame(b, paper, id, s, kind, &mut r)
        }
        self.notes(id, &mut r);
        self.made.insert(id, Made { rec: r, kids });
    }

    fn frame(&mut self, b: &Board, paper: &Paper, id: Id, s: &Seen, kind: &str, r: &mut Rec) -> Vec<Kid> {
        let d = self.d;
        let page = b.page_of(s);
        // In the order of the page: layers, words beside them, and what stands before or after.
        let mut kids: Vec<Kid> = vec![];
        if let Some(w) = b.loose_at(s, s.node) {
            kids.push(self.word_kid(id, s, w))
        }
        for n in page.children(s.node) {
            if let Some(k) = page.attr(*n, LAYER).and_then(|v| v.parse::<Id>().ok()) {
                if d.is_layer(k) {
                    self.make(b, paper, k);
                    if self.made.contains_key(&k) {
                        kids.push(Kid::Layer(k))
                    }
                }
            } else if let Some(w) = b.loose_at(s, *n) {
                kids.push(self.word_kid(id, s, w))
            }
        }
        let is_leaf = kids.is_empty() && (matches!(kind, "rectangle" | "ellipse" | "line") || kind.is_empty() && s.css.get(CUT).starts_with("polygon"));
        let is_section = (kind == "section" || kind.is_empty() && d.node(id).tag() == "section") && (d.is_artboard(id) || d.parent(id).is_some_and(|p| self.sections.contains(&p)));
        let group = kind == "group";
        if is_leaf {
            if s.css.get(CUT).starts_with("polygon") && self.cut_out(b, id, s, r) {
                return kids;
            }
            r.put("type", match kind { "ellipse" => "ELLIPSE", "line" => "LINE", _ => "ROUNDED_RECTANGLE" })
        } else if is_section && !s.css.get(DISPLAY).ends_with("flex") && !s.css.get(DISPLAY).ends_with("grid") {
            self.sections.insert(id);
            r.put("type", "SECTION")
        } else {
            r.put("type", match kind { "component" => "SYMBOL", "instance" => "INSTANCE", _ => "FRAME" })
        }
        if kind == "line" && is_leaf {
            self.stroke_line(id, s, r);
            return kids;
        }
        self.dress(b, id, s, r);
        let clips = !matches!(s.css.get(OVERFLOW), "" | "visible") || !matches!(s.css.get(OVERFLOW_X), "" | "visible");
        if !is_leaf {
            r.put("frameMaskDisabled", !clips);
            if group {
                r.put("resizeToFit", true)
            }
            self.lay(b, id, s, &mut kids, r);
            let guides = self.guides(id);
            if !guides.is_empty() {
                r.put("layoutGrids", guides)
            }
        }
        kids
    }
    fn word_kid(&mut self, owner: Id, s: &Seen, w: &Said) -> Kid {
        let mut t = self.loose_text(owner, s, w);
        t.put("type", "TEXT");
        Kid::Own(Made { rec: t, kids: vec![] })
    }
    /// Fills, lines, corners and shadows.
    fn dress(&mut self, b: &Board, id: Id, s: &Seen, r: &mut Rec) {
        let fills = if s.css.get(CLIP) == "text" { vec![] } else { self.grounds(b, id, s) };
        r.put("fillPaints", fills);
        self.edges(id, s, r);
        self.corners(id, s, r);
        self.lights(id, s, false, r)
    }
    fn stroke_line(&mut self, id: Id, s: &Seen, r: &mut Rec) {
        // The app draws one as a shadow all around, or as a border at its top when it is dashed.
        let bare = Seen { node: s.node, m: s.m, at: s.at, w: s.w, h: s.h, css: Values::default(), hidden: s.hidden };
        self.lights(id, s, false, r);
        let ink = match r.get("effects") {
            Some(V::List(all)) => all.iter().find_map(|e| if let V::Of(e) = e { Some((e.get("color")?.clone(), e.get("spread")?.clone())) } else { None }),
            _ => None,
        };
        if kalka_style::props::member(self.d, id, "strokes").is_some() {
            self.edges(id, &bare, r)
        } else if s.css.border()[0] > 0.0 {
            self.edges(id, s, r);
            r.0.retain(|f| !matches!(f.0, "bordersTakeSpace" | "borderStrokeWeightsIndependent" | "borderTopWeight" | "borderRightWeight" | "borderBottomWeight" | "borderLeftWeight"));
        } else if let Some((V::Of(c), V::Num(w))) = ink {
            let n = |k: &str| if let Some(V::Num(n)) = c.get(k) { *n as f32 } else { 0.0 };
            r.put("strokePaints", vec![super::paint::solid(kalka_style::Rgba { r: n("r"), g: n("g"), b: n("b"), a: n("a") })]);
            r.put("strokeWeight", w * 2.0);
        }
        r.0.retain(|f| f.0 != "effects");
        r.put("strokeAlign", "CENTER");
        r.put("size", vector(s.w, 0.0))
    }

    pub fn corners(&self, id: Id, s: &Seen, r: &mut Rec) {
        let v = &s.css;
        // Percents, and two radii for a corner that is not round: the smallest is the nearest.
        let one = |p: usize| {
            let mut of = v.get(p).split(' ').zip([s.w, s.h]).map(|(w, long)| if let Some(n) = w.strip_suffix('%') { n.parse().unwrap_or(0.0) / 100.0 * long } else { kalka_style::value::px(w).unwrap_or(0.0).into() });
            let a: f64 = of.next().unwrap_or(0.0);
            let b = of.next().unwrap_or(if v.get(p).ends_with('%') { a / s.w.max(1e-6) * s.h } else { a });
            a.min(b).max(0.0)
        };
        let mut all: [f64; 4] = std::array::from_fn(|i| one(RADIUS + i));
        if all == [0.0; 4] {
            return;
        }
        // They are made smaller together until they hold on each side.
        let k = [(0, 1, s.w), (1, 2, s.h), (2, 3, s.w), (3, 0, s.h)].into_iter().map(|(a, b, long)| if all[a] + all[b] > long { long / (all[a] + all[b]) } else { 1.0 }).fold(1.0, f64::min);
        all = all.map(|r| r * k);
        r.put("cornerRadius", all[0]);
        if all.iter().any(|x| (x - all[0]).abs() > 0.001) {
            r.put("rectangleCornerRadiiIndependent", true)
        }
        for (name, x) in ["rectangleTopLeftCornerRadius", "rectangleTopRightCornerRadius", "rectangleBottomRightCornerRadius", "rectangleBottomLeftCornerRadius"].into_iter().zip(all) {
            r.put(name, x)
        }
        let smooth = look::smoothing(self.d, id);
        if smooth > 0.0 {
            r.put("cornerSmoothing", smooth)
        }
    }

    // ---- laying out

    fn spot(&self, b: &Board, k: &Kid) -> Option<Spot> {
        let rec = match k {
            Kid::Layer(id) => &self.made.get(id)?.rec,
            Kid::Own(m) => &m.rec,
        };
        let (V::Of(m), V::Of(size)) = (rec.get("transform")?, rec.get("size")?) else { return None };
        let n = |r: &Rec, k: &str| if let Some(V::Num(n)) = r.get(k) { *n } else { 0.0 };
        let turned = (n(m, "m00") - 1.0).abs() > 1e-4 || (n(m, "m11") - 1.0).abs() > 1e-4 || n(m, "m01").abs() > 1e-4 || n(m, "m10").abs() > 1e-4;
        let mut s = Spot { x: n(m, "m02"), y: n(m, "m12"), w: n(size, "x"), h: n(size, "y"), floats: false, turned, fill: [false; 2], own: String::new() };
        if let Kid::Layer(id) = k {
            let css = &b.seen.get(id)?.css;
            // What is hidden has no place among the others, whichever page it was measured on.
            s.floats = matches!(css.get(POSITION), "absolute" | "fixed") || b.seen.get(id)?.hidden;
            // A picture among words has its own size, whatever its frame's.
            let own = css.get(DISPLAY).starts_with("inline") || matches!(self.d.node(*id).tag(), "svg" | "img" | "canvas" | "video");
            let loose = flow::around(self.said, *id) == flow::Flow::Free;
            s.fill = [true, false].map(|a| flow::sizing(self.said, *id, a) == Sizing::Fill && !(own && loose) || a && self.is_paragraph(*id, css));
            s.own = css.get(SELF).into()
        }
        Some(s)
    }
    /// A text that is a block among blocks: as wide as its frame, however short its words.
    pub fn is_paragraph(&self, id: Id, css: &Values) -> bool {
        self.d.is_text_layer(id)
            && matches!(css.get(DISPLAY), "block" | "list-item" | "flex" | "grid" | "flow-root")
            && !matches!(css.get(POSITION), "absolute" | "fixed")
            && matches!(&*self.said.get(id, "width"), "" | "auto")
            && self.d.parent(id).is_some_and(|p| self.d.is_layer(p) && flow::flow(self.said, p) == flow::Flow::Free)
    }
    fn patch(&mut self, k: &mut Kid, fields: Vec<(&'static str, V)>) {
        let rec = match k {
            Kid::Layer(id) => self.made.get_mut(id).map(|m| &mut m.rec),
            Kid::Own(m) => Some(&mut m.rec),
        };
        if let Some(r) = rec {
            fields.into_iter().for_each(|(n, v)| r.put(n, v))
        }
    }

    fn lay(&mut self, b: &Board, id: Id, s: &Seen, kids: &mut [Kid], r: &mut Rec) {
        let v = &s.css;
        let spots: Vec<Option<Spot>> = kids.iter().map(|k| self.spot(b, k)).collect();
        let part: Vec<&Spot> = spots.iter().flatten().filter(|s| !s.floats).collect();
        let kind = self.d.attr(id, name::KALKA_TYPE);
        let line = if kind == "group" || r.text("type") == "SECTION" { None } else { self.in_line(s, &part) };
        let grid = if line.is_none() && v.get(DISPLAY).ends_with("grid") { self.in_grid(b, id, s, kids, &part, r) } else { false };
        let hug = [true, false].map(|a| flow::sizing(self.said, id, a) == Sizing::Hug);
        let size = |yes| if yes { "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE" } else { "FIXED" };
        if let Some(l) = &line {
            r.put("stackMode", if l.row { "HORIZONTAL" } else { "VERTICAL" });
            let (main, other) = if l.row { (hug[0], hug[1]) } else { (hug[1], hug[0]) };
            r.put("stackPrimarySizing", size(main && l.along != "SPACE_BETWEEN"));
            r.put("stackCounterSizing", size(other));
            r.put("stackPrimaryAlignItems", l.along);
            r.put("stackCounterAlignItems", l.across);
            if l.gap != 0.0 {
                r.put("stackSpacing", l.gap)
            }
            if let Some(gap) = l.wrap {
                r.put("stackWrap", "WRAP");
                r.put("stackCounterSpacing", gap)
            }
            for (name, p) in ["stackVerticalPadding", "stackPaddingRight", "stackPaddingBottom", "stackHorizontalPadding"].into_iter().zip(l.pad) {
                if p > 0.0 {
                    r.put(name, p)
                }
            }
        }
        let stands = matches!(v.get(ITEMS), "stretch" | "normal" | "");
        for (k, spot) in kids.iter_mut().zip(&spots) {
            let Some(p) = spot else { continue };
            let mut to: Vec<(&'static str, V)> = vec![];
            if let (Some(l), false) = (&line, p.floats) {
                let (main, other) = if l.row { (p.fill[0], p.fill[1]) } else { (p.fill[1], p.fill[0]) };
                if main {
                    to.push(("stackChildPrimaryGrow", 1.0.into()))
                }
                let own = match p.own.as_str() {
                    _ if other => "STRETCH",
                    "center" => "CENTER",
                    "flex-end" | "end" | "self-end" => "MAX",
                    "flex-start" | "start" | "self-start" if !stands => "MIN",
                    "baseline" => "BASELINE",
                    _ => "AUTO",
                };
                if own != "AUTO" {
                    to.push(("stackChildAlignSelf", own.into()))
                }
            }
            if line.is_none() && !grid || p.floats {
                if p.floats && (line.is_some() || grid) {
                    to.push(("stackPositioning", "ABSOLUTE".into()))
                }
                let pins = match k {
                    Kid::Layer(i) if p.floats => [true, false].map(|a| match flow::pin(self.said, *i, a) { Pin::Start => "MIN", Pin::End => "MAX", Pin::Both => "STRETCH", Pin::Middle => "CENTER", Pin::Scale => "SCALE" }),
                    Kid::Layer(_) => [if p.fill[0] { "STRETCH" } else { "MIN" }, "MIN"],
                    Kid::Own(_) => ["MIN", "MIN"],
                };
                to.push(("horizontalConstraint", pins[0].into()));
                to.push(("verticalConstraint", pins[1].into()))
            }
            self.patch(k, to)
        }
        // The last one of a page is on top unless its rules say another order.
        if line.is_none() && !grid {
            let rank = |k: &Kid| if let Kid::Layer(i) = k { b.seen.get(i).and_then(|s| s.css.get(Z).parse::<i64>().ok()).unwrap_or(0) } else { 0 };
            kids.sort_by_key(rank)
        }
        let limits: [f64; 4] = v.four(LIMIT);
        for (name, [x, y]) in [("minSize", [limits[0], limits[1]]), ("maxSize", [limits[2], limits[3]])] {
            if x > 0.0 || y > 0.0 {
                r.put(name, rec! { "value": vector(x, y) })
            }
        }
    }

    /// The auto layout that puts the kids where the page has them, if there is one. A page of blocks one under
    /// another is one as well as what `flex` says.
    fn in_line(&self, s: &Seen, all: &[&Spot]) -> Option<Line> {
        let v = &s.css;
        let flex = v.get(DISPLAY).ends_with("flex");
        if !flex && (!matches!(v.get(DISPLAY), "block" | "flow-root" | "list-item" | "inline-block") || all.is_empty()) || v.get(DIRECTION).ends_with("reverse") && flex || all.iter().any(|p| p.turned) {
            return None;
        }
        let row = flex && !v.get(DIRECTION).starts_with("column");
        let e = v.border();
        let mut pad = v.four(PADDING);
        let at = |p: &Spot, main: bool| if main == row { (p.x, p.w) } else { (p.y, p.h) };
        let mut gap = if flex { v.px(if row { COLUMN_GAP } else { ROW_GAP }) } else { 0.0 };
        if !flex {
            // Margins are how blocks stand apart.
            if let [a, b, ..] = all {
                gap = b.y - a.y - a.h
            }
            pad[0] = all.first()?.y - e[0];
            pad[2] = (s.h - e[2] - all.last()?.y - all.last()?.h).max(0.0);
            if gap < -NEAR || pad[0] < -NEAR {
                return None;
            }
            gap = gap.max(0.0);
            pad[0] = pad[0].max(0.0)
        }
        let inner = |main: bool| if main == row { (e[3] + pad[3], s.w - e[1] - e[3] - pad[1] - pad[3]) } else { (e[0] + pad[0], s.h - e[0] - e[2] - pad[0] - pad[2]) };
        let ((start, room), (side, wide)) = (inner(true), inner(false));
        let along = match v.get(JUSTIFY) {
            _ if !flex => "MIN",
            "center" => "CENTER",
            "flex-end" | "end" | "right" => "MAX",
            "space-between" => "SPACE_BETWEEN",
            "" | "normal" | "flex-start" | "start" | "left" | "stretch" => "MIN",
            _ if all.is_empty() => "MIN",
            _ => return None,
        };
        let items = v.get(ITEMS);
        let across = match items {
            _ if !flex => "MIN",
            "center" => "CENTER",
            "flex-end" | "end" => "MAX",
            "baseline" | "first baseline" => "BASELINE",
            _ => "MIN",
        };
        let wraps = flex && v.get(WRAP) == "wrap";
        let lead = if wraps { v.px(if row { ROW_GAP } else { COLUMN_GAP }) } else { 0.0 };
        // Lines, then where each layer would be in its own.
        let mut lines: Vec<Vec<&Spot>> = vec![vec![]];
        let mut used = 0.0;
        for p in all {
            let long = at(p, true).1;
            if wraps && !lines.last()?.is_empty() && used + long > room + NEAR {
                lines.push(vec![]);
                used = 0.0
            }
            used += long + gap;
            lines.last_mut()?.push(p)
        }
        let one = lines.len() == 1;
        let mut top = side;
        for l in &lines {
            let total: f64 = l.iter().map(|p| at(p, true).1).sum();
            let n = l.len() as f64;
            let free = room - total - gap * (n - 1.0).max(0.0);
            let (mut x, step) = match along {
                "CENTER" => (start + free / 2.0, gap),
                "MAX" => (start + free, gap),
                "SPACE_BETWEEN" if n > 1.0 => (start, ((room - total) / (n - 1.0)).max(gap)),
                _ => (start, gap),
            };
            let high = if one { wide } else { l.iter().map(|p| at(p, false).1).fold(0.0, f64::max) };
            for p in l {
                let ((px, pw), (py, ph)) = (at(p, true), at(p, false));
                let how = match p.own.as_str() {
                    "center" => "CENTER",
                    "flex-end" | "end" => "MAX",
                    "flex-start" | "start" => "MIN",
                    "baseline" => "BASELINE",
                    _ => across,
                };
                let y = match how { "CENTER" => top + (high - ph) / 2.0, "MAX" => top + high - ph, "BASELINE" => py, _ => top };
                if (px - x).abs() > NEAR || (py - y).abs() > NEAR {
                    return None;
                }
                x += pw + step
            }
            top += high + lead
        }
        Some(Line { row, gap, pad, along, across, wrap: wraps.then_some(lead) })
    }

    /// A grid whose layers stand in its cells one after another; false for one placed by hand.
    fn in_grid(&mut self, b: &Board, id: Id, s: &Seen, kids: &mut [Kid], all: &[&Spot], r: &mut Rec) -> bool {
        let v = &s.css;
        let cols = flow::tracks(self.said, id, false);
        if cols.is_empty() || all.iter().any(|p| p.turned) || self.said.get(id, "grid-template-columns").contains("auto-f") {
            return false;
        }
        let span = |v: &Values, from: usize, to: usize| [v.get(from), v.get(to)].into_iter().find_map(|x| x.strip_prefix("span ")?.trim().parse::<usize>().ok()).unwrap_or(1).clamp(1, 100);
        let mut cells: Vec<Vec<bool>> = vec![];
        let (mut row, mut col) = (0, 0);
        let mut lefts: Vec<Option<f64>> = vec![None; cols.len()];
        let mut tops: Vec<Option<f64>> = vec![];
        let mut to: Vec<(usize, Vec<(&'static str, V)>)> = vec![];
        for (i, k) in kids.iter().enumerate() {
            let Some(p) = self.spot(b, k).filter(|p| !p.floats) else { continue };
            let css = if let Kid::Layer(k) = k { b.seen.get(k).map(|s| &s.css) } else { None };
            let (mut w, mut h) = (1, 1);
            let mut how = [v.get(JUSTIFY_ITEMS), v.get(ITEMS)];
            if let Some(c) = css {
                if [COLUMN, ROW].iter().any(|x| c.get(*x).trim_start_matches('-').starts_with(|c: char| c.is_ascii_digit())) || c.four(MARGIN).iter().any(|m| *m != 0.0) {
                    return false;
                }
                (w, h) = (span(c, COLUMN, COLUMN_END).min(cols.len()), span(c, ROW, ROW_END));
                for (own, h) in [JUSTIFY_SELF, SELF].into_iter().zip(&mut how) {
                    if !matches!(c.get(own), "" | "auto" | "normal") {
                        *h = c.get(own)
                    }
                }
            }
            loop {
                while cells.len() < row + h {
                    cells.push(vec![false; cols.len()]);
                    tops.push(None)
                }
                if col + w <= cols.len() && (row..row + h).all(|y| (col..col + w).all(|x| !cells[y][x])) {
                    break;
                }
                col += 1;
                if col + w > cols.len() {
                    (col, row) = (0, row + 1)
                }
            }
            (row..row + h).for_each(|y| cells[y][col..col + w].fill(true));
            let words = how.map(|h| match h { "center" => "CENTER", "end" | "flex-end" => "MAX", "start" | "flex-start" => "MIN", _ => "AUTO" });
            // Those that fill their cells say where the tracks are.
            for (word, at, x) in [(words[0], &mut lefts[col], p.x), (words[1], &mut tops[row], p.y)] {
                if matches!(word, "AUTO" | "MIN") && (*at.get_or_insert(x) - x).abs() > NEAR {
                    return false;
                }
            }
            let mut f: Vec<(&'static str, V)> = vec![];
            if w > 1 {
                f.push(("gridColumnSpan", (w as f64).into()))
            }
            if h > 1 {
                f.push(("gridRowSpan", (h as f64).into()))
            }
            if words[0] == "AUTO" && p.fill[0] {
                f.push(("stackChildPrimaryGrow", 1.0.into()))
            }
            if words[1] == "AUTO" && p.fill[1] {
                f.push(("stackChildAlignSelf", "STRETCH".into()))
            }
            f.push(("gridChildHorizontalAlign", words[0].into()));
            f.push(("gridChildVerticalAlign", words[1].into()));
            to.push((i, f));
            col += w
        }
        for (i, f) in to {
            self.patch(&mut kids[i], f)
        }
        r.put("stackMode", "GRID");
        let rows = flow::tracks(self.said, id, true);
        let high = cells.len().max(rows.len()).max(1);
        for (order, sizes, all, n) in [("gridColumns", "gridColumnsSizing", &cols, cols.len()), ("gridRows", "gridRowsSizing", &rows, high)] {
            let (mut places, mut long) = (vec![], vec![]);
            for i in 0..n {
                let g = self.ids.fresh();
                let track = all.get(i).copied().unwrap_or(kalka_style::Track { size: 1.0, unit: Unit::Auto });
                let one = match track.unit {
                    Unit::Share => rec! { "type": "FLEX", "value": track.size },
                    Unit::Pixels => rec! { "type": "FIXED", "value": track.size },
                    Unit::Auto => rec! { "type": "HUG", "value": 1.0 },
                };
                places.push(rec! { "id": g, "position": super::order(i, n) });
                long.push(rec! { "id": g, "trackSize": rec! { "minSizing": one.clone(), "maxSizing": one } })
            }
            r.put(order, rec! { "entries": places });
            r.put(sizes, rec! { "entries": long })
        }
        for (name, x) in [("gridColumnGap", v.px(COLUMN_GAP)), ("gridRowGap", v.px(ROW_GAP))] {
            if x > 0.0 {
                r.put(name, x)
            }
        }
        let pad = v.four(PADDING);
        for (name, p) in ["stackVerticalPadding", "stackPaddingRight", "stackPaddingBottom", "stackHorizontalPadding"].into_iter().zip(pad) {
            if p > 0.0 {
                r.put(name, p)
            }
        }
        true
    }

    // ---- what is beside the look

    fn guides(&self, id: Id) -> Vec<Rec> {
        use kalka_style::guides::{Gather, Pattern};
        kalka_style::guides::guides(self.d, id)
            .iter()
            .map(|g| {
                rec! {
                    "type": match g.gather { Gather::Start => "MIN", Gather::Center => "CENTER", Gather::End => "MAX", Gather::Stretch => "STRETCH" },
                    "axis": if g.pattern == Pattern::Rows { "Y" } else { "X" },
                    "visible": g.shown,
                    "numSections": g.count.map_or(f64::from(i32::MAX), f64::from),
                    "offset": g.offset, "sectionSize": g.size, "gutterSize": g.gutter,
                    "color": super::paint::color(g.color),
                    "pattern": if g.pattern == Pattern::Grid { "GRID" } else { "STRIPES" },
                }
            })
            .collect()
    }

    /// What the app keeps in the record for itself: the tag, the classes, and the CSS Figma cannot say.
    fn notes(&self, id: Id, r: &mut Rec) {
        let d = self.d;
        let note = |key: &str, value: String| rec! { "pluginID": "kalka", "key": key, "value": value };
        let mut out = vec![note("htmlTag", d.node(id).tag().into())];
        let class = d.attr(id, name::CLASS);
        if !class.is_empty() {
            out.push(note("htmlClasses", serde_json::Value::from(class.split_whitespace().collect::<Vec<_>>()).to_string()))
        }
        if d.attr(id, name::KALKA_TYPE) == "component-set" {
            out.push(note("nodeType", "COMPONENT_SET".into()))
        }
        let own: serde_json::Map<String, serde_json::Value> = kalka_doc::decls(d.attr(id, name::STYLE)).filter(|p| is_beyond(p.0, p.1) && !(p.0 == "clip-path" && r.text("type") == "VECTOR")).map(|(k, v)| (k.into(), v.into())).collect();
        if !own.is_empty() {
            out.push(note("style", serde_json::Value::Object(own).to_string()))
        }
        if let Some(s) = Shade::of(d, id) {
            out.push(note("shader", s.write()))
        }
        // Beside anything but the path it follows, a brush would be drawn along the edge of what it covers.
        if r.text("type") == "VECTOR" && self.brush_line(id).is_some() {
            for k in [BRUSH, WIDTHS] {
                out.extend(member(d, id, k).map(|v| note(k, v.to_string())))
            }
        }
        let mut kept = self.entries(member(d, id, "pluginData"));
        // An `<img>` says what it shows in its own way.
        const SHOWS: &str = "imageDescription";
        if d.node(id).tag_name() == name::IMG && d.has_attr(id, Name::of("alt")) && !kept.iter().any(|e| e.text("pluginID") == "kalka" && e.text("key") == SHOWS) {
            kept.push(note(SHOWS, serde_json::Value::from(d.attr(id, Name::of("alt"))).to_string()))
        }
        out.extend(kept);
        r.put("pluginData", out)
    }

    /// The variables a layer's sizes, room, corners and letters follow.
    fn bind(&self, id: Id, r: &mut Rec) {
        const SIDES: [&[&str]; 4] = [&["padding", "padding-block", "padding-top"], &["padding", "padding-inline", "padding-right"], &["padding", "padding-block", "padding-bottom"], &["padding", "padding-inline", "padding-left"]];
        const CORNERS: [&[&str]; 4] = [&["border-radius", "border-top-left-radius"], &["border-radius", "border-top-right-radius"], &["border-radius", "border-bottom-right-radius"], &["border-radius", "border-bottom-left-radius"]];
        let grid = self.said.get(id, "display").ends_with("grid");
        let column = self.said.last(id, &["flex-direction", "flex-flow"]).is_some_and(|v| v.1.contains("column"));
        let (along, across): (&[&str], &[&str]) = if column { (&["gap", "row-gap"], &["gap", "column-gap"]) } else { (&["gap", "column-gap"], &["gap", "row-gap"]) };
        let wraps = flow::wraps(self.said, id);
        let mut out = vec![];
        let mut add = |field: &str, names: &[&str]| {
            if let Some((_, v)) = self.said.last(id, names)
                && let Some(var) = kalka_style::value::variable(v)
                && let Some(data) = self.alias(var)
            {
                out.push(rec! { "variableData": data, "variableField": field })
            }
        };
        for (field, name) in [("WIDTH", "width"), ("HEIGHT", "height"), ("MIN_WIDTH", "min-width"), ("MAX_WIDTH", "max-width"), ("MIN_HEIGHT", "min-height"), ("MAX_HEIGHT", "max-height"), ("OPACITY", "opacity")] {
            add(field, &[name])
        }
        for (field, names) in ["STACK_PADDING_TOP", "STACK_PADDING_RIGHT", "STACK_PADDING_BOTTOM", "STACK_PADDING_LEFT"].into_iter().zip(SIDES) {
            add(field, names)
        }
        for (field, names) in ["RECTANGLE_TOP_LEFT_CORNER_RADIUS", "RECTANGLE_TOP_RIGHT_CORNER_RADIUS", "RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS", "RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS"].into_iter().zip(CORNERS) {
            add(field, names)
        }
        if grid {
            add("GRID_COLUMN_GAP", &["gap", "column-gap"]);
            add("GRID_ROW_GAP", &["gap", "row-gap"])
        } else {
            add("STACK_SPACING", along);
            if wraps {
                add("STACK_COUNTER_SPACING", across)
            }
        }
        if self.d.is_text_layer(id) {
            for (field, name) in [("FONT_FAMILY", "font-family"), ("FONT_SIZE", "font-size"), ("LINE_HEIGHT", "line-height"), ("LETTER_SPACING", "letter-spacing")] {
                add(field, &[name])
            }
        }
        if !out.is_empty() {
            r.put("variableConsumptionMap", rec! { "entries": out })
        }
        self.uses(id, r);
        self.offers(id, r)
    }
}

/// CSS that no field of a record has, as far as the app shows it.
fn is_beyond(k: &str, v: &str) -> bool {
    let v = v.trim();
    match k {
        "cursor" | "transition" | "animation" | "pointer-events" | "user-select" | "clip-path" | "mask" | "mask-image" | "-webkit-mask" | "-webkit-mask-image" | "aspect-ratio" | "object-position" | "scroll-behavior" | "isolation"
        | "will-change" | "text-wrap" | "word-break" | "overflow-wrap" | "hyphens" | "font-feature-settings" | "font-variation-settings" | "font-variant-numeric" | "text-underline-offset" | "text-decoration-color"
        | "text-decoration-style" | "text-decoration-thickness" | "writing-mode" | "caret-color" | "accent-color" | "resize" | "touch-action" | "perspective" | "transform-style" | "backface-visibility" => true,
        "overflow" | "overflow-x" | "overflow-y" => matches!(v, "auto" | "scroll"),
        "filter" | "backdrop-filter" => kalka_style::value::calls(v).any(|c| !matches!(c.0, "blur" | "drop-shadow")),
        _ => k.starts_with("transition-") || k.starts_with("animation-") || k.starts_with("scroll-"),
    }
}
