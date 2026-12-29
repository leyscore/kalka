// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A layer's box: where it stands, how it is sized, how it lays its children out, its lines and corners.
use crate::css::*;
use crate::kiwi::{Guid, Key, key};
use crate::paint::{paints, shows};
use crate::record::{Fields, Ours};

/// What a layer is, as `data-kalka-type` says it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Page,
    Frame,
    Group,
    Section,
    Component,
    Set,
    Instance,
    Rectangle,
    Ellipse,
    Line,
    Text,
    Vector,
    Star,
    Polygon,
    Joined,
}
impl Kind {
    pub fn word(self) -> &'static str {
        match self {
            Kind::Page => "page",
            Kind::Frame => "frame",
            Kind::Group => "group",
            Kind::Section => "section",
            Kind::Component => "component",
            Kind::Set => "component-set",
            Kind::Instance => "instance",
            Kind::Rectangle => "rectangle",
            Kind::Ellipse => "ellipse",
            Kind::Line => "line",
            Kind::Text => "text",
            Kind::Vector => "vector",
            Kind::Star => "star",
            Kind::Polygon => "polygon",
            Kind::Joined => "boolean-operation",
        }
    }
    /// No box looks like it.
    pub fn is_drawn(self) -> bool {
        matches!(self, Kind::Vector | Kind::Star | Kind::Polygon | Kind::Joined)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Flow {
    Free,
    Row,
    Column,
    Grid,
}

/// What a layer and those in it need to know of it.
#[derive(Clone, Copy, Debug)]
pub struct Layer {
    pub kind: Kind,
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    /// Degrees, clockwise.
    turn: f64,
    flip: bool,
    pub flow: Flow,
    pub hug_w: bool,
    pub hug_h: bool,
    /// Its children that ask nothing fill it across.
    stretch: bool,
    /// It stands at a place of its own although its frame lays others out.
    absolute: bool,
    /// Something in it stands freely.
    pub mixed: bool,
    /// The first child is drawn over the others.
    first_on_top: bool,
    /// Lines that take room: top, right, bottom, left.
    edge: [f64; 4],
}

const NO_LAYER: Layer = Layer {
    kind: Kind::Page,
    x: 0.0,
    y: 0.0,
    w: 0.0,
    h: 0.0,
    turn: 0.0,
    flip: false,
    flow: Flow::Free,
    hug_w: false,
    hug_h: false,
    stretch: false,
    absolute: false,
    mixed: false,
    first_on_top: false,
    edge: [0.0; 4],
};
/// The page around its artboards.
pub const PAGE: Layer = NO_LAYER;

const SIDES: [&str; 4] = ["top", "right", "bottom", "left"];

fn align_css(name: &str) -> &'static str {
    match name {
        "MIN" => "flex-start",
        "CENTER" => "center",
        "MAX" => "flex-end",
        "STRETCH" => "stretch",
        "BASELINE" => "baseline",
        _ => "",
    }
}
fn hugs(size: &str) -> bool {
    size.starts_with("RESIZE_TO_FIT")
}

impl<'a> Fields<'a> {
    pub fn kind(self, ours: &Ours) -> Kind {
        match self.word(key::r#type) {
            "TEXT" | "TEXT_PATH" => Kind::Text,
            "ELLIPSE" => Kind::Ellipse,
            "LINE" => Kind::Line,
            "VECTOR" => Kind::Vector,
            "STAR" => Kind::Star,
            "REGULAR_POLYGON" => Kind::Polygon,
            "BOOLEAN_OPERATION" => Kind::Joined,
            "SECTION" => Kind::Section,
            "GROUP" => Kind::Group,
            "INSTANCE" => Kind::Instance,
            "SYMBOL" | "COMPONENT" => Kind::Component,
            "COMPONENT_SET" => Kind::Set,
            // Figma keeps a set of components as a frame with a variant property, and a group as a frame
            // that fits what it holds.
            "FRAME" if ours.text("nodeType") == "COMPONENT_SET" || self.get(key::componentPropDefs).items().any(|d| d.get(key::r#type).word() == "VARIANT") => Kind::Set,
            "FRAME" if self.yes(key::resizeToFit, false) && matches!(self.word(key::stackMode), "" | "NONE") => Kind::Group,
            "FRAME" => Kind::Frame,
            _ => Kind::Rectangle,
        }
    }

    pub fn layer(self, ours: &Ours) -> Layer {
        let size = self.get(key::size);
        let mut me = Layer { kind: self.kind(ours), w: size.get(key::x).num(100.0), h: size.get(key::y).num(100.0), ..NO_LAYER };
        me.stand(Mat::of(self.get(key::transform)));
        me.absolute = self.word(key::stackPositioning) == "ABSOLUTE";
        if me.kind == Kind::Text {
            let grows = self.word(key::textAutoResize);
            me.hug_w = grows == "WIDTH_AND_HEIGHT";
            me.hug_h = me.hug_w || grows == "HEIGHT";
            return me;
        }
        me.flow = match self.word(key::stackMode) {
            "HORIZONTAL" => Flow::Row,
            "VERTICAL" => Flow::Column,
            "GRID" => Flow::Grid,
            _ => Flow::Free,
        };
        if matches!(me.flow, Flow::Row | Flow::Column) {
            let along = self.word(key::stackPrimarySizing);
            let (along, across) = (along.is_empty() || hugs(along), hugs(self.word(key::stackCounterSizing)));
            (me.hug_w, me.hug_h) = if me.flow == Flow::Row { (along, across) } else { (across, along) };
            me.stretch = self.across() == "STRETCH";
            me.first_on_top = self.yes(key::stackReverseZIndex, false)
        }
        if me.kind != Kind::Line && self.get(key::strokePaints).items().any(|p| shows(p) && p.get(key::opacity).num(1.0) > 0.0) {
            if self.yes(key::borderStrokeWeightsIndependent, false) {
                me.edge = [key::borderTopWeight, key::borderRightWeight, key::borderBottomWeight, key::borderLeftWeight].map(|k| self.num(k, 0.0))
            } else if self.yes(key::bordersTakeSpace, false) {
                me.edge = [self.num(key::strokeWeight, 1.0); 4]
            }
        }
        for (name, value) in ours.css() {
            me.own_edge(&name, &value)
        }
        me
    }

    /// How children stand across the frame's direction.
    fn across(self) -> &'a str {
        let now = self.word(key::stackCounterAlignItems);
        if now.is_empty() { self.word(key::stackCounterAlign) } else { now }
    }

    /// The layer fills its frame along the width, or the height.
    fn fills_frame(self, me: &Layer, up: &Layer, wide: bool) -> bool {
        let grows = || self.num(key::stackChildPrimaryGrow, 0.0) > 0.0;
        let own = || self.word(key::stackChildAlignSelf);
        match up.flow {
            _ if me.absolute => false,
            Flow::Free => false,
            // In a grid the two say how a layer fills its cell.
            Flow::Grid => if wide { grows() } else { own() == "STRETCH" },
            _ if (up.flow == Flow::Row) == wide => grows(),
            _ => own() == "STRETCH" || up.stretch && matches!(own(), "" | "AUTO"),
        }
    }

    /// Size and place: everything that depends on the frame around. `rank` is how many layers of the
    /// frame come from this one on.
    pub fn place(self, me: &Layer, up: &Layer, rank: usize, css: &mut Style) {
        let laid = up.flow != Flow::Free;
        let pinned = me.absolute && laid;
        let mut place = Style::default();
        for wide in [true, false] {
            let pick = |w: f64, h: f64| if wide { w } else { h };
            let name = if wide { "width" } else { "height" };
            let (first, last) = if wide { ("left", "right") } else { ("top", "bottom") };
            let [top, right, bottom, left] = up.edge;
            let (long, start) = (pick(me.w, me.h), pick(me.x - left, me.y - top));
            let room = pick(up.w - left - right, up.h - top - bottom);
            let up_hugs = if wide { up.hug_w } else { up.hug_h };
            let hug = if wide { me.hug_w } else { me.hug_h };
            let rule = if pinned && !up_hugs { self.word(if wide { key::horizontalConstraint } else { key::verticalConstraint }) } else { "" };
            let along = (up.flow == Flow::Row) == wide;
            let filled = self.fills_frame(me, up, wide) && !(along && up_hugs);
            let part = |x: f64| format!("{}%", n(x / room * 100.0));
            if rule == "SCALE" && room > 0.0 {
                css.put(name, part(long))
            } else if rule != "STRETCH" && long > 0.0 && !hug && !filled {
                css.put(name, or(self.bound(if wide { "WIDTH" } else { "HEIGHT" }), || px(long)))
            }
            // A page would stretch it from side to side.
            if wide && hug && up.kind == Kind::Page && me.kind != Kind::Text && me.flow != Flow::Free {
                css.put(name, "fit-content")
            }
            if pinned {
                let end = room - start - long;
                match rule {
                    "MAX" => place.put(last, px(end)),
                    "CENTER" => {
                        let off = start - room / 2.0;
                        place.put(first, format!("calc(50% {} {})", if off < 0.0 { "-" } else { "+" }, px(off.abs())))
                    }
                    "SCALE" if room > 0.0 => place.put(first, part(start)),
                    _ => {
                        place.put(first, px(start));
                        if rule == "STRETCH" {
                            place.put(last, px(end))
                        }
                    }
                }
            } else if up.kind != Kind::Page && !laid {
                place.put(first, px(start))
            }
        }
        if pinned || up.kind != Kind::Page && !laid {
            css.put("position", "absolute");
            if !place.0.is_empty() {
                css.0.push_str("; ");
                css.0.push_str(&place.0)
            }
        } else if me.mixed && me.kind != Kind::Text || laid && up.mixed {
            // What stands freely in a layer counts from its corner, and would be drawn over those beside
            // it that have no position.
            css.put("position", "relative")
        }
        for (name, field, axis, var) in [
            ("min-width", key::minSize, key::x, "MIN_WIDTH"),
            ("max-width", key::maxSize, key::x, "MAX_WIDTH"),
            ("min-height", key::minSize, key::y, "MIN_HEIGHT"),
            ("max-height", key::maxSize, key::y, "MAX_HEIGHT"),
        ] {
            let x = self.get(field).get(key::value).get(axis).num(0.0);
            if x > 0.0 {
                css.put(name, or(self.bound(var), || px(x)))
            }
        }
        if laid && !me.absolute {
            if up.flow == Flow::Grid { self.place_in_grid(css) } else { self.place_in_flow(me, up, css) }
        }
        if up.first_on_top {
            css.put("z-index", rank.to_string())
        }
        me.turned(css)
    }
    fn place_in_flow(self, me: &Layer, up: &Layer, css: &mut Style) {
        css.put("align-self", align_css(self.word(key::stackChildAlignSelf)));
        let row = up.flow == Flow::Row;
        if !self.fills_frame(me, up, row) {
            return css.put("flex-shrink", "0");
        }
        css.put("flex-grow", "1");
        if !(if row { up.hug_w } else { up.hug_h }) {
            css.put("flex-basis", "0px")
        }
        let least = if row { "min-width" } else { "min-height" };
        if !css.has(least) {
            css.put(least, "0px")
        }
    }
    fn place_in_grid(self, css: &mut Style) {
        for (field, name) in [(key::gridColumnSpan, "grid-column"), (key::gridRowSpan, "grid-row")] {
            let span = self.num(field, 1.0);
            if span > 1.0 {
                css.put(name, format!("span {0} / span {0}", n(span)))
            }
        }
        for (field, name) in [(key::gridChildVerticalAlign, "align-self"), (key::gridChildHorizontalAlign, "justify-self")] {
            css.put(name, match self.word(field) { "MIN" => "start", "CENTER" => "center", "MAX" => "end", _ => "" })
        }
    }

    /// How a frame lays out what it holds.
    pub fn lay(self, me: &Layer, css: &mut Style) {
        match me.flow {
            Flow::Free => return,
            Flow::Grid => {
                css.put("display", "grid");
                css.put("grid-template-columns", self.tracks(key::gridColumns, key::gridColumnsSizing));
                css.put("grid-template-rows", self.tracks(key::gridRows, key::gridRowsSizing));
                for (name, field) in [("column-gap", key::gridColumnGap), ("row-gap", key::gridRowGap)] {
                    let gap = self.num(field, 0.0);
                    if gap > 0.0 {
                        css.put(name, px(gap))
                    }
                }
            }
            _ => self.lay_in_line(me, css),
        }
        let base = self.num(key::stackPadding, 0.0);
        let pad = [
            (key::stackVerticalPadding, "STACK_PADDING_TOP"),
            (key::stackPaddingRight, "STACK_PADDING_RIGHT"),
            (key::stackPaddingBottom, "STACK_PADDING_BOTTOM"),
            (key::stackHorizontalPadding, "STACK_PADDING_LEFT"),
        ]
        .map(|(field, var)| {
            let x = self.num(field, base);
            if x > 0.0 { or(self.bound(var), || px(x)) } else { String::new() }
        });
        if pad[0] == pad[2] && pad[1] == pad[3] {
            if pad[0] == pad[1] {
                css.put("padding", &pad[0])
            } else {
                css.put("padding-block", &pad[0]);
                css.put("padding-inline", &pad[1])
            }
        } else {
            SIDES.iter().zip(&pad).for_each(|(side, p)| css.put(&format!("padding-{side}"), p))
        }
    }
    fn lay_in_line(self, me: &Layer, css: &mut Style) {
        css.put("display", "flex");
        let row = me.flow == Flow::Row;
        if !row {
            css.put("flex-direction", "column")
        }
        let main = match self.word(key::stackPrimaryAlignItems) {
            "" => self.word(key::stackJustify),
            w => w,
        };
        let spread = matches!(main, "SPACE_BETWEEN" | "SPACE_EVENLY");
        css.put("justify-content", if spread { "space-between" } else if main == "MIN" { "" } else { align_css(main) });
        css.put("align-items", match align_css(self.across()) { "" => "flex-start", a => a });
        let wraps = self.word(key::stackWrap) == "WRAP";
        if wraps {
            css.put("flex-wrap", "wrap");
            css.put("align-content", if self.word(key::stackCounterAlignContent) == "SPACE_BETWEEN" { "space-between" } else { "flex-start" })
        }
        let gap = |x: f64, var: &str| if x > 0.0 { or(self.bound(var), || px(x)) } else { String::new() };
        // Between layers that share the room out, the space is what is left, whatever the file says.
        let along = if spread && !wraps { String::new() } else { gap(self.num(key::stackSpacing, 0.0), "STACK_SPACING") };
        let across = gap(self.num(key::stackCounterSpacing, 0.0), "STACK_COUNTER_SPACING");
        if !wraps || along == across {
            css.put("gap", along)
        } else {
            css.put(if row { "column-gap" } else { "row-gap" }, along);
            css.put(if row { "row-gap" } else { "column-gap" }, across)
        }
    }
    /// The columns or the rows of a grid.
    fn tracks(self, order: Key, sizes: Key) -> String {
        let mut ids: Vec<(&[u8], Guid)> = self.get(order).get(key::entries).items().map(|x| (x.get(key::position).raw_text(), x.get(key::id).guid())).collect();
        ids.sort();
        let of = |id: Guid| {
            let Some(x) = self.get(sizes).get(key::entries).items().find(|x| x.get(key::id).guid() == id) else { return "1fr".into() };
            let size = x.get(key::trackSize);
            let most = size.get(key::maxSizing).or(|| size.get(key::minSizing));
            let v = most.get(key::value).num(0.0);
            match most.get(key::r#type).word() {
                "FIXED" => px(v),
                "HUG" => "auto".into(),
                _ => format!("{}fr", n(if v > 0.0 { v } else { 1.0 })),
            }
        };
        let all: Vec<String> = ids.into_iter().map(|t| of(t.1)).collect();
        if !all.is_empty() && all.iter().all(|x| x == "1fr") { format!("repeat({}, minmax(0, 1fr))", all.len()) } else { all.join(" ") }
    }

    /// The lines around a box.
    pub fn lines(self, me: &Layer, css: &mut Style) {
        let paints = paints(self.get(key::strokePaints));
        let color = paints.last().map_or_else(String::new, |p| self.f.flat(*p));
        if color.is_empty() {
            return;
        }
        let w = self.num(key::strokeWeight, 1.0);
        let line = if self.get(key::dashPattern).has_items() { "dashed" } else { "solid" };
        if me.kind == Kind::Line {
            return if line == "solid" { css.put("box-shadow", format!("0 0 0 {} {color}", px(w / 2.0))) } else { css.put("border-top", format!("{} {line} {color}", px(w))) };
        }
        if self.yes(key::borderStrokeWeightsIndependent, false) {
            css.put("border-style", line);
            css.put("border-color", color);
            return SIDES.iter().zip(me.edge).for_each(|(side, w)| css.put(&format!("border-{side}-width"), px(w)));
        }
        if w <= 0.0 {
            return;
        }
        let all = format!("{} {line} {color}", or(self.bound("STROKE_WEIGHT"), || px(w)));
        if self.yes(key::bordersTakeSpace, false) {
            return css.put("border", all);
        }
        css.put("outline", all);
        match self.word(key::strokeAlign) {
            "OUTSIDE" => {}
            "INSIDE" => css.put("outline-offset", px(-w)),
            _ => css.put("outline-offset", px(-w / 2.0)),
        }
    }

    pub fn corners(self, me: &Layer, css: &mut Style) {
        if me.kind == Kind::Ellipse {
            return css.put("border-radius", "50%");
        }
        let all = self.num(key::cornerRadius, 0.0);
        let each = [
            (key::rectangleTopLeftCornerRadius, "RECTANGLE_TOP_LEFT_CORNER_RADIUS"),
            (key::rectangleTopRightCornerRadius, "RECTANGLE_TOP_RIGHT_CORNER_RADIUS"),
            (key::rectangleBottomRightCornerRadius, "RECTANGLE_BOTTOM_RIGHT_CORNER_RADIUS"),
            (key::rectangleBottomLeftCornerRadius, "RECTANGLE_BOTTOM_LEFT_CORNER_RADIUS"),
        ]
        .map(|(field, var)| {
            let r = self.num(field, all);
            if r > 0.0 { or(self.bound(var), || px(r)) } else { "0px".into() }
        });
        if each.iter().any(|x| *x != each[0]) {
            css.put("border-radius", each.join(" "))
        } else if each[0].starts_with("var(") {
            css.put("border-radius", &each[0])
        } else if each[0] != "0px" {
            css.put("border-radius", or(self.bound("CORNER_RADIUS"), || each[0].clone()))
        }
    }
}

impl Ours<'_> {
    /// The CSS a layer has beyond what Figma can say, which Kalka keeps beside it.
    pub fn css(&self) -> Vec<(String, String)> {
        let raw = self.text("style");
        if raw.is_empty() {
            return vec![];
        }
        let v: serde_json::Map<String, serde_json::Value> = serde_json::from_str(&raw).unwrap_or_default();
        v.into_iter().filter_map(|(k, v)| Some((k, v.as_str()?.to_string()))).collect()
    }
}

impl Layer {
    /// Reads a layer's matrix as CSS has it: a place, a mirror and a turn around the middle. A line turns
    /// around its start.
    fn stand(&mut self, m: Mat) {
        self.flip = m.a * m.d - m.c * m.b < 0.0;
        let angle = m.b.atan2(if self.flip { m.d } else { m.a });
        self.turn = angle.to_degrees();
        if self.kind == Kind::Line {
            (self.x, self.y) = (if self.flip { m.e - self.w } else { m.e }, m.f);
            return;
        }
        let (sin, cos) = angle.sin_cos();
        let (cx, cy) = (self.w / 2.0, self.h / 2.0);
        let side = if self.flip { -1.0 } else { 1.0 };
        self.x = m.e - cx + side * (cos * cx - sin * cy);
        self.y = m.f - cy + sin * cx + cos * cy
    }
    fn turned(&self, css: &mut Style) {
        let turned = self.turn.abs() > 0.0001;
        let mut out = vec![];
        if self.flip && self.kind == Kind::Line {
            out.push(format!("translate({}, {}) scale(-1, 1) translate({}, {})", px(self.w / 2.0), px(self.h / 2.0), px(-self.w / 2.0), px(-self.h / 2.0)))
        } else if self.flip {
            out.push("scale(-1, 1)".into())
        }
        if turned {
            out.push(format!("rotate({}deg)", n(self.turn)))
        }
        css.put("transform", out.join(" "));
        if !out.is_empty() && self.kind == Kind::Line {
            css.put("transform-origin", "0px 0px")
        }
    }
    /// The room a border of the layer's own CSS takes.
    fn own_edge(&mut self, name: &str, value: &str) {
        for (i, side) in SIDES.iter().enumerate() {
            let its = |n: &str| n.is_empty() || n == "-width" || n.strip_prefix('-').and_then(|n| n.strip_prefix(side)).is_some_and(|n| n.is_empty() || n == "-width");
            if name.strip_prefix("border").is_some_and(its) {
                self.edge[i] = value.split(' ').find_map(|w| w.strip_suffix("px")).and_then(|w| w.parse().ok()).unwrap_or(0.0)
            }
        }
    }
}

/// Whether a record is a layer, and not a style, a variable or what this app has no use for.
pub fn is_layer(s: Fields) -> bool {
    matches!(
        s.word(key::r#type),
        "FRAME" | "GROUP" | "RECTANGLE" | "ROUNDED_RECTANGLE" | "TEXT" | "TEXT_PATH" | "ELLIPSE" | "LINE" | "VECTOR" | "STAR" | "REGULAR_POLYGON" | "BOOLEAN_OPERATION" | "SECTION" | "SYMBOL" | "COMPONENT" | "COMPONENT_SET" | "INSTANCE"
    ) && matches!(s.word(key::styleType), "" | "NONE")
}

/// The colour behind a page's layers: that of its paint, or the one older files have alone.
pub fn page_color(s: Fields) -> Option<Color> {
    let c = match paints(s.get(key::backgroundPaints)).last() {
        Some(p) => p.get(key::color),
        None => s.get(key::backgroundColor),
    };
    c.is().then(|| Color::of(c))
}
