// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the panel changes: a value of a field, or something asked by a button or a menu. Every picked
//! layer gets it, in one step of undo.
use kalka_proto::keys::What;
use super::pictures::{self, Copy};
use super::seen::{Places, Seen};
use super::shade;
use super::space;
use kalka_doc::Id;
use kalka_edit::{Axis, Editor, Side, Sight as _};
use kalka_shade::{Preset, Shade};
use kalka_style::guides::{self, Gather, LayoutGuide, Pattern};
use kalka_style::stroke::Strokes;
use kalka_style::{Align, Blend, Cap, Case, Effect, EffectKind, Extent, Fill, Flow, Join, Kind, Measure, Pin, Place, Rgba, Rules, Said, Scale, Sizing, Stop, Stroke, Track, Unit, effect, flow, letters, look, paint, props, stroke, value};
use kalka_vector::{Brush, Profile, Tip};

/// One of the three lists of paints.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum List {
    Fills,
    /// What a text has behind its words.
    Behind,
    Strokes,
    Effects,
    Guides,
    /// The colours of a live background.
    Tints,
    /// Not a list: the one colour an icon takes.
    Icon,
    /// The one colour an object in space takes.
    Solid,
    /// Not a list either: the values of the open state, by their place.
    State,
    /// A color of the timeline, at 0 what fills the layer, at 1 its words. It becomes a key at the playhead.
    Key,
}
/// A paint the picker can change: a fill, a stroke's, the colour of an effect or its second one.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Spot {
    pub list: List,
    pub at: usize,
    pub second: bool,
}
impl Spot {
    pub const fn new(list: List, at: usize) -> Spot {
        Spot { list, at, second: false }
    }
    /// The color of a layer, or of its words, on the timeline.
    pub fn key(what: What) -> Spot {
        Spot::new(List::Key, usize::from(what == What::Ink))
    }
}

/// A number of an effect.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Part {
    X,
    Y,
    Radius,
    Spread,
    Start,
    Grain,
    Density,
    Tone,
    Light,
    LightAngle,
    Refraction,
    Depth,
    Dispersion,
}
impl Part {
    /// Its name in the file, what it is worth when the file says nothing, and by how much it is shown.
    fn more(self) -> Option<(&'static str, f32, f32)> {
        Some(match self {
            Part::X | Part::Y | Part::Radius | Part::Spread => return None,
            Part::Start => ("startRadius", 0.0, 1.0),
            Part::Grain => ("noiseSize", 0.5, 1.0),
            Part::Density => ("density", 0.5, 100.0),
            Part::Tone => ("opacity", 1.0, 100.0),
            Part::Light => ("lightIntensity", 0.8, 100.0),
            Part::LightAngle => ("lightAngle", -45.0, 1.0),
            Part::Refraction => ("refraction", 0.8, 100.0),
            Part::Depth => ("depth", 20.0, 1.0),
            Part::Dispersion => ("dispersion", 0.5, 100.0),
        })
    }
    pub fn of(self, e: &Effect) -> f32 {
        match (self, self.more()) {
            (_, Some((key, other, by))) => e.number(key, other) * by,
            (Part::X, _) => e.x,
            (Part::Y, _) => e.y,
            (Part::Spread, _) => e.spread,
            _ => e.radius,
        }
    }
    fn set(self, e: &mut Effect, to: f32) {
        match (self, self.more()) {
            (Part::LightAngle, Some((key, ..))) => e.set_number(key, to.clamp(-360.0, 360.0)),
            (_, Some((key, _, by))) => e.set_number(key, if by > 1.0 { to.clamp(0.0, by) / by } else { to.max(0.0) }),
            (Part::X, _) => (e.x, e.follows[0]) = (to, None),
            (Part::Y, _) => (e.y, e.follows[1]) = (to, None),
            (Part::Spread, _) => (e.spread, e.follows[3]) = (to, None),
            _ => (e.radius, e.follows[2]) = (to.max(0.0), None),
        }
    }
}

/// A number of a layout guide.
/// What copies of a brush are told: how far apart and off the path they are, in widths of the stroke, and
/// how much each may differ.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum BrushPart {
    Gap,
    Wiggle,
    Size,
    Angle,
    Turn,
}
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum GuidePart {
    Count,
    Size,
    Offset,
    Gutter,
}

/// A number the panel has a field for. Sides and corners turn clockwise from the top (left).
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Prop {
    X,
    Y,
    W,
    H,
    Turn,
    /// Least and most of the width, then of the height.
    Limit(usize),
    PadAcross,
    PadDown,
    Pad(usize),
    /// Between columns, then between rows.
    Gap(usize),
    /// Of the rows rather than the columns, and which one.
    Track(bool, usize),
    /// How many rows, rather than columns, of its grid a layer covers.
    Span(bool),
    Opacity,
    Radius,
    Corner(usize),
    Smoothing,
    /// How many corners a polygon or a star has, and how far out the inner ones of a star are.
    Points,
    Inner,
    FontSize,
    LineHeight,
    Spacing,
    Paragraph(usize),
    Lines,
    Alpha(Spot),
    /// One of the numbers of the colour being changed, in the format shown.
    Channel(Spot, usize),
    Hue(Spot),
    Angle(Spot),
    StopAt(Spot, usize),
    StopAlpha(Spot, usize),
    Adjust(Spot, usize),
    Weight,
    SideWeight(usize),
    /// A dash, then the space after it.
    Dash(usize),
    Miter,
    Brush(BrushPart),
    Effect(usize, Part),
    Guide(usize, GuidePart),
    /// A setting of the live background, and how fast it goes.
    Shade(usize),
    Pace,
    /// How a layer is tilted, and how an object in space is seen.
    Space(space::Part),
}

/// The two sides a pair of fields changes, or `None` when they differ.
fn pair(a: Option<f32>, b: Option<f32>) -> Option<f32> {
    a.filter(|_| a == b)
}
impl Prop {
    /// What its field shows.
    pub fn of(self, s: &Seen) -> Option<f32> {
        let spot = |x: Spot| s.paint(x);
        let line = || s.strokes.as_ref()?.list.last();
        match self {
            Prop::X => s.x,
            Prop::Y => s.y,
            Prop::W => s.w,
            Prop::H => s.h,
            Prop::Turn => s.turn,
            Prop::Limit(i) => s.limits[i].flatten(),
            Prop::PadAcross => pair(s.padding[3], s.padding[1]),
            Prop::PadDown => pair(s.padding[0], s.padding[2]),
            Prop::Pad(i) => s.padding[i],
            Prop::Gap(i) => s.gaps[i],
            Prop::Track(rows, i) => Some(s.tracks[rows as usize].as_ref()?.get(i)?.size),
            Prop::Span(rows) => s.spans[rows as usize],
            Prop::Opacity => s.opacity.map(|o| o * 100.0),
            Prop::Radius => s.corners[1..].iter().fold(s.corners[0], |a, b| pair(a, *b)),
            Prop::Corner(i) => s.corners[i],
            Prop::Smoothing => s.smoothing.map(|o| o * 100.0),
            Prop::Points => s.points,
            Prop::Inner => s.inner.map(|o| o * 100.0),
            Prop::FontSize => s.size,
            Prop::LineHeight => s.line.map(|l| l.0),
            Prop::Spacing => s.spacing.map(|l| l.0),
            Prop::Paragraph(i) => s.paragraph[i],
            Prop::Lines => s.lines.map(|l| l as f32),
            Prop::Alpha(x) => Some(spot(x)?.opacity * 100.0),
            Prop::Angle(x) => Some(spot(x)?.angle),
            Prop::StopAt(x, i) => Some(spot(x)?.stops.get(i)?.at * 100.0),
            Prop::StopAlpha(x, i) => Some(spot(x)?.stops.get(i)?.color.a * 100.0),
            Prop::Adjust(x, i) => Some(spot(x)?.adjust[i] * 100.0),
            // The picker knows these: it holds the colour as the person makes it.
            Prop::Channel(..) | Prop::Hue(_) => None,
            Prop::Weight => match s.strokes.as_ref()?.sides {
                Some(w) => pair(pair(Some(w[0]), Some(w[1])), pair(Some(w[2]), Some(w[3]))),
                None => Some(line()?.weight),
            },
            Prop::SideWeight(i) => Some(s.strokes.as_ref()?.sides.map_or(line()?.weight, |w| w[i])),
            Prop::Dash(i) => line()?.dash.get(i).copied(),
            Prop::Miter => s.miter,
            Prop::Brush(p) => {
                let b = s.brush??;
                Some(match p {
                    BrushPart::Gap => b.gap * 100.0,
                    BrushPart::Wiggle => b.wiggle * 100.0,
                    BrushPart::Size => b.size_jitter * 100.0,
                    BrushPart::Angle => b.angle_jitter * 100.0,
                    BrushPart::Turn => b.rotation,
                } as f32)
            }
            Prop::Guide(i, p) => {
                let g = s.guides.as_ref()?.get(i)?;
                match p {
                    GuidePart::Count => g.count,
                    GuidePart::Size => Some(g.size),
                    GuidePart::Offset => Some(g.offset),
                    GuidePart::Gutter => Some(g.gutter),
                }
            }
            Prop::Shade(i) => {
                let one = s.shade.as_ref()?.as_ref()?;
                let p = one.preset.params().get(i)?;
                Some(if p.count.is_some() { one.shown(p) } else { (one.shown(p) * 100.0).round() })
            }
            Prop::Space(p) => p.of(s),
            Prop::Pace => Some((s.shade.as_ref()?.as_ref()?.speed * 100.0).round()),
            Prop::Effect(i, p) => Some(p.of(s.effects.as_ref()?.get(i)?)),
        }
    }
    /// By how much a step of the arrows changes it.
    pub fn step(self) -> f32 {
        if matches!(self, Prop::Effect(_, Part::Grain)) { 0.1 } else { 1.0 }
    }
}
impl Seen {
    /// The paint at a spot, when all the layers have the same.
    pub fn paint(&self, x: Spot) -> Option<Fill> {
        match x.list {
            List::Fills => self.fills.as_ref()?.get(x.at).cloned(),
            List::Behind => self.behind.as_ref()?.get(x.at).cloned(),
            List::Strokes => Some(self.strokes.as_ref()?.list.get(x.at)?.paint.clone()),
            List::Guides => {
                let c = self.guides.as_ref()?.get(x.at)?.color;
                Some(Fill { opacity: c.a, ..Fill::solid(c.opaque()) })
            }
            List::Tints => Some(shade::paint_of(*self.shade.as_ref()?.as_ref()?.colors.get(x.at)?)),
            List::Solid => space::paint_of(self.solid.as_ref()?.as_ref()?),
            List::Icon => self.icon.flatten().map(|c| Fill { opacity: c.a, ..Fill::solid(c.opaque()) }),
            List::State => {
                let c = Rgba::parse(&self.state.as_ref()?.values.get(x.at)?.1).unwrap_or(Rgba::of(0));
                Some(Fill { opacity: c.a, ..Fill::solid(c.opaque()) })
            }
            List::Key => self.keyed.filter(|k| Spot::key(k.0) == x).map(|k| Fill { opacity: k.2.a, ..Fill::solid(k.2.opaque()) }),
            List::Effects => {
                let e = self.effects.as_ref()?.get(x.at)?;
                Some(Fill { follows: e.follows[4].clone().filter(|_| !x.second), ..Fill::solid(if x.second { props::color_of(e.more.get("secondaryColor"), Rgba::WHITE) } else { e.color }) })
            }
        }
    }
    pub fn len_of(&self, l: List) -> Option<usize> {
        match l {
            List::Fills => self.fills.as_ref().map(Vec::len),
            List::Behind => self.behind.as_ref().map(Vec::len),
            List::Strokes => self.strokes.as_ref().map(|s| s.list.len()),
            List::Effects => self.effects.as_ref().map(Vec::len),
            List::Guides => self.guides.as_ref().map(Vec::len),
            List::Tints => self.shade.as_ref().map(|s| s.as_ref().map_or(0, |s| s.colors.len())),
            List::Icon | List::Solid | List::State | List::Key => None,
        }
    }
}

/// Something asked by a button or a menu.
#[derive(Clone, PartialEq, Debug)]
pub enum Act {
    /// Across rather than down, and at the start, the middle or the end.
    Align(bool, u8),
    /// The same room between layers, across or down.
    Spread(bool),
    Tidy,
    Flip(bool),
    Quarter,
    Absolute,
    Pin(bool, Pin),
    Flow(Flow),
    Wrap,
    Size(bool, Sizing),
    /// Gives a limit, or takes it away.
    Limit(usize, bool),
    Gather(u8, u8),
    GapAuto(bool),
    AddTrack(bool),
    DropTrack(bool, usize),
    TrackUnit(bool, usize, Unit),
    StrokesInLayout(bool),
    Clip,
    Hide,
    Blend(Blend),
    Extent(Extent),
    Family(String),
    FontWeight(f32),
    LineUnit(Measure),
    SpacingUnit(Measure),
    Bold,
    Italic,
    Underline,
    Strike,
    Case(Case),
    Across(u8),
    Down(u8),
    Truncate(bool),
    Feature(usize),
    Direction(Option<bool>),
    Add(List),
    /// Takes all the paints of a list away.
    Bare(List),
    /// The strokes take the paints of the fills, and the fills those of the strokes.
    Swap,
    Remove(List, usize),
    Show(List, usize),
    Move(List, usize, usize),
    Kind(Spot, Kind),
    PaintBlend(Spot, Blend),
    Scale(Spot, Scale),
    Image(Spot, String, Option<(f32, f32)>),
    /// A clip, by its name, and its poster; none is another poster of the same.
    Video(Spot, Option<String>, String),
    AddStop(Spot, f32),
    DropStop(Spot, usize),
    StrokeAlign(Align),
    Cap(Cap),
    Join(Join),
    Profile(Profile),
    Brush(Option<Tip>),
    /// The other way along the path.
    BrushBack,
    /// Other copies, by the same settings.
    BrushSeed,
    Dashed,
    Dotted,
    Sides(bool),
    EffectKind(usize, EffectKind),
    EffectWord(usize, &'static str, &'static str),
    EffectBlend(usize, Blend),
    Progressive(usize, bool),
    Side(usize, usize),
    ClipTexture(usize),
    GuidePattern(usize, Pattern),
    GuideGather(usize, Gather),
    GuideFits(usize),
    /// Another live background, or none.
    Shade(Option<Preset>),
    /// What an object is made of; none for its own colours.
    Finish(kalka_solid::Finish),
    /// What an object does by itself.
    Motion(kalka_solid::Motion),
    OwnColors,
    /// Tilts a layer, or lays it flat again.
    Flat,
}

/// What a side is given.
#[derive(Clone, Copy)]
pub(super) enum Give<'a> {
    Number(f32),
    Variable(&'a str),
    /// Its value stays, without its variable.
    Own,
}

/// The layers under hand and what is known of them, while they change. Inside a step that is open.
pub struct Pen<'a> {
    pub e: &'a mut Editor,
    /// The selection, or the style whose card is open.
    pub ids: Vec<Id>,
    pub at: &'a Places<'a>,
    pub rules: &'a Rules,
    pub seen: &'a Seen,
    pub files: &'a crate::files::Files,
    /// A slider is held: pictures are shown smaller.
    pub quick: bool,
    /// The copies of pictures to make.
    pub copies: Vec<Copy>,
    /// The objects in space to draw again.
    pub solids: Vec<space::Job>,
}

impl Pen<'_> {
    pub(super) fn ids(&self) -> Vec<Id> {
        self.ids.clone()
    }
    fn place(&self, id: Id) -> Option<Place> {
        self.at.of(&self.e.doc, id)
    }
    /// Reads something of a layer.
    pub(super) fn say<R>(&self, id: Id, f: impl FnOnce(Said, Id) -> R) -> R {
        f(Said { doc: &self.e.doc, rules: self.rules }, id)
    }
    pub(super) fn size(&self, id: Id) -> (f32, f32) {
        self.place(id).map_or((0.0, 0.0), |r| (r.w, r.h))
    }
    /// Puts a layer at a place of what holds it.
    fn stand(&mut self, id: Id, across: bool, to: f32) {
        if self.e.doc.is_artboard(id) {
            let (x, y) = self.e.doc.place(id);
            return if across { self.e.doc.set_place(id, to, y) } else { self.e.doc.set_place(id, x, to) };
        }
        let how = self.say(id, |s, i| flow::pin(s, i, across));
        let at = self.at;
        flow::anchor(&mut self.e.doc, self.rules, id, across, how, Some(to), &|d, i| at.of(d, i))
    }

    /// Changes the brush the strokes are drawn with, when it is the same for all.
    fn brush(&mut self, f: impl FnOnce(&mut Brush)) {
        if let Some(Some(mut b)) = self.seen.brush {
            f(&mut b);
            self.e.set_brush(Some(b))
        }
    }
    pub fn set(&mut self, p: Prop, v: f32) {
        match p {
            Prop::Alpha(x) => return self.paint(x, |f| f.opacity = (v / 100.0).clamp(0.0, 1.0)),
            Prop::Angle(x) => {
                return self.paint(x, |f| {
                    f.angle = v.rem_euclid(360.0);
                    f.raw.remove("gradientTransform");
                });
            }
            Prop::StopAt(x, i) => return self.paint(x, |f| f.stops.iter_mut().skip(i).take(1).for_each(|s| s.at = (v / 100.0).clamp(0.0, 1.0))),
            Prop::StopAlpha(x, i) => return self.paint(x, |f| f.stops.iter_mut().skip(i).take(1).for_each(|s| s.color.a = (v / 100.0).clamp(0.0, 1.0))),
            Prop::Adjust(x, i) => return self.paint(x, |f| f.adjust[i] = (v / 100.0).clamp(-1.0, 1.0)),
            Prop::Brush(p) => {
                let v = f64::from(v);
                return self.brush(|b| match p {
                    // Closer, there would be no end of copies.
                    BrushPart::Gap => b.gap = (v / 100.0).max(0.1),
                    BrushPart::Wiggle => b.wiggle = (v / 100.0).max(0.0),
                    BrushPart::Size => b.size_jitter = (v / 100.0).clamp(0.0, 1.0),
                    BrushPart::Angle => b.angle_jitter = (v / 100.0).clamp(0.0, 1.0),
                    BrushPart::Turn => b.rotation = v.rem_euclid(360.0),
                });
            }
            Prop::Weight => {
                return self.strokes(|s| {
                    s.sides = None;
                    for one in &mut s.list {
                        // Dashes nobody chose go with the width.
                        let (plain, dotted) = (one.dash == one.dashes(), one.is_dotted());
                        one.weight = v.max(0.0);
                        if dotted {
                            one.dash = vec![one.weight; 2]
                        } else if plain {
                            one.dash = one.dashes()
                        }
                    }
                });
            }
            Prop::SideWeight(i) => {
                return self.strokes(|s| {
                    let all = s.list.last().map_or(0.0, |l| l.weight);
                    s.sides.get_or_insert([all; 4])[i] = v.max(0.0)
                });
            }
            Prop::Dash(i) => return self.strokes(|s| s.list.iter_mut().filter_map(|l| l.dash.get_mut(i)).for_each(|d| *d = v.max(0.0))),
            Prop::Guide(i, part) => {
                return self.guide(i, |g| match part {
                    GuidePart::Count => g.count = Some(v.round().max(1.0)),
                    GuidePart::Size => g.size = v.max(1.0),
                    GuidePart::Offset => g.offset = v,
                    GuidePart::Gutter => g.gutter = v.max(0.0),
                });
            }
            Prop::Effect(i, part) => return self.effect(i, |e| part.set(e, v)),
            Prop::Shade(i) => {
                return self.shade(|s| {
                    if let Some(p) = s.preset.params().get(i) {
                        s.set_shown(p, if p.count.is_some() { v } else { v / 100.0 })
                    }
                });
            }
            Prop::Pace => return self.shade(|s| s.speed = (v / 100.0).clamp(0.0, 2.0)),
            _ => {}
        }
        let css = match p {
            Prop::FontSize => ("font-size", value::to_px(v.max(1.0))),
            Prop::Spacing => ("letter-spacing", letters::spacing_css((v, self.seen.spacing.map_or(Measure::Pixels, |s| s.1)))),
            _ => {
                for id in self.ids() {
                    self.set_one(id, p, v)
                }
                return;
            }
        };
        self.wear(&[css])
    }
    /// Gives a look to the words chosen, or to all those of the picked texts.
    pub(super) fn wear(&mut self, css: &[(&str, String)]) {
        // The card of a style is open: the editor only knows the layers picked under it.
        if self.ids != self.e.picked() {
            for id in self.ids() {
                props::restyle(&mut self.e.doc, id, css)
            }
            return;
        }
        let all: Vec<(&str, &str)> = css.iter().map(|c| (c.0, c.1.as_str())).collect();
        self.e.dress("Change the design", &all);
        if self.e.typing().is_some() {
            return;
        }
        // The editor leaves locked layers alone; who picks one and changes it here wants it changed.
        for id in self.ids() {
            if self.e.is_locked(id) {
                props::restyle(&mut self.e.doc, id, css)
            }
        }
    }
    fn set_one(&mut self, id: Id, p: Prop, v: f32) {
        let at = self.at;
        let rules = self.rules;
        match p {
            Prop::X => return self.stand(id, true, v),
            Prop::Y => return self.stand(id, false, v),
            _ => {}
        }
        let now = Said { doc: &self.e.doc, rules };
        match p {
            Prop::W | Prop::H => {
                let across = p == Prop::W;
                let is = flow::sizing(now, id, across);
                let drawn = at.rect_of(now.doc, id);
                let d = &mut self.e.doc;
                if is != Sizing::Fixed {
                    flow::set_sizing(d, rules, id, across, Sizing::Fixed, &|d, i| at.of(d, i))
                }
                let side = if across { "width" } else { "height" };
                let mut css = vec![(side, value::to_px(v.max(1.0)))];
                // Pages of the web count a box without its padding: what is typed is what is seen.
                if d.up(id).any(|u| d.has_attr(u, kalka_doc::Name::of("data-kalka-web"))) && d.look(id, "box-sizing") != "border-box" {
                    css.push(("box-sizing", "border-box".into()));
                    let other = if across { "height" } else { "width" };
                    if let Some(r) = drawn.filter(|_| value::px(&d.look(id, other)).is_some()) {
                        css.push((other, value::to_px(if across { r.h } else { r.w })))
                    }
                }
                props::restyle(d, id, &css);
                // Words on one line have to wrap in the width they are given.
                if across && d.is_text_layer(id) && d.text_path(id).is_none() && matches!(&*d.look(id, "white-space"), "pre" | "nowrap") {
                    props::restyle(d, id, &[("white-space", "pre-wrap")])
                }
            }
            Prop::Space(part) => self.space(id, part, v),
            Prop::Turn => look::set_turn(&mut self.e.doc, rules, id, v),
            Prop::Limit(i) => look::set_limit(&mut self.e.doc, id, i, Some(v)),
            Prop::PadAcross | Prop::PadDown | Prop::Pad(_) | Prop::Radius | Prop::Corner(_) | Prop::Gap(_) => self.sides(id, p, Give::Number(v)),
            Prop::Track(rows, i) => self.tracks(id, rows, |t| t.iter_mut().skip(i).take(1).for_each(|t| t.size = v.max(0.0))),
            Prop::Span(rows) => flow::set_span(&mut self.e.doc, rules, id, rows, v),
            Prop::Opacity => look::set_opacity(&mut self.e.doc, id, v / 100.0),
            Prop::Points => props::set(&mut self.e.doc, id, [("pointCount", Some(props::num(v.round().clamp(3.0, 60.0))))]),
            Prop::Inner => props::set(&mut self.e.doc, id, [("starInnerRadius", Some(props::num((v / 100.0).clamp(0.0, 1.0))))]),
            Prop::Smoothing => look::set_smoothing(&mut self.e.doc, id, v / 100.0),
            Prop::LineHeight => {
                let unit = letters::letters(now, id).line.1;
                letters::set_line(&mut self.e.doc, id, (v, if unit == Measure::Auto { Measure::Pixels } else { unit }))
            }
            Prop::Paragraph(i) => letters::set_paragraph(&mut self.e.doc, id, i, v.max(0.0)),
            Prop::Lines => letters::set_lines(&mut self.e.doc, id, v.round().clamp(1.0, 999.0) as u32),
            Prop::Miter => stroke::set_miter(&mut self.e.doc, id, v.max(0.0)),
            _ => {}
        }
    }
    /// Changes some paddings, corners or gaps of a layer; the others keep the variables they are.
    pub(super) fn sides(&mut self, id: Id, p: Prop, to: Give) {
        let now = Said { doc: &self.e.doc, rules: self.rules };
        let own = |f: Option<&str>| f.map(String::from);
        let one_gap = flow::flow(now, id) != Flow::Grid && !flow::wraps(now, id);
        let (which, short, names): (&[usize], _, &[&str]) = match p {
            Prop::PadAcross => (&[1, 3], "padding", &flow::PADDING),
            Prop::PadDown => (&[0, 2], "padding", &flow::PADDING),
            Prop::Pad(i) => (&[0, 1, 2, 3][i..][..1], "padding", &flow::PADDING),
            Prop::Radius => (&[0, 1, 2, 3], "border-radius", &flow::CORNERS),
            Prop::Corner(i) => (&[0, 1, 2, 3][i..][..1], "border-radius", &flow::CORNERS),
            // Only one shows when lines do not wrap: the other follows.
            Prop::Gap(_) if one_gap => (&[0, 1], "gap", &["column-gap", "row-gap"]),
            Prop::Gap(i) => (&[0, 1][i..][..1], "gap", &["column-gap", "row-gap"]),
            _ => return,
        };
        let (mut v, mut f) = match short {
            "padding" => (flow::padding(now, id).to_vec(), flow::padding_follows(now, id).map(own).to_vec()),
            "gap" => (flow::gaps(now, id).to_vec(), flow::gaps_follow(now, id).map(own).to_vec()),
            _ => (flow::corners(now, id).to_vec(), flow::corners_follow(now, id).map(own).to_vec()),
        };
        let spread = short == "gap" && flow::is_spread(now, id);
        for i in which {
            f[*i] = if let Give::Variable(n) = to { Some(n.into()) } else { None };
            if let Give::Number(n) = to {
                v[*i] = n.max(0.0)
            }
        }
        let d = &mut self.e.doc;
        match v[..] {
            [a, b] => flow::set_gaps(d, id, [a, b]),
            [a, b, c, e] if short == "padding" => flow::set_padding(d, id, [a, b, c, e]),
            [a, b, c, e] => flow::set_corners(d, id, [a, b, c, e]),
            _ => {}
        }
        let css = |f: &str| format!("var({f})");
        match &f[0] {
            Some(one) if f.iter().all(|o| o.as_ref() == Some(one)) => props::restyle(d, id, &[(short, css(one))]),
            _ => props::restyle(d, id, &names.iter().zip(&f).filter_map(|(n, f)| Some((*n, css(f.as_ref()?)))).collect::<Vec<_>>()),
        }
        if spread && !matches!(to, Give::Own) {
            props::restyle(d, id, &[("justify-content", "")])
        }
    }
    fn tracks(&mut self, id: Id, rows: bool, f: impl FnOnce(&mut Vec<Track>)) {
        let mut t = self.say(id, |s, i| flow::tracks(s, i, rows));
        f(&mut t);
        flow::set_tracks(&mut self.e.doc, id, rows, &t)
    }

    // ---- paints

    /// Changes a paint where it is, on every layer.
    pub fn paint(&mut self, x: Spot, f: impl FnOnce(&mut Fill)) {
        let Some(mut p) = self.seen.paint(x) else { return };
        f(&mut p);
        match x.list {
            List::Fills => self.fills(|l| l[x.at] = p),
            List::Behind => self.behind(|l| l[x.at] = p),
            List::Strokes => self.strokes(|s| s.list[x.at].paint = p),
            List::Guides => self.guide(x.at, |g| g.color = p.ink()),
            List::State => {
                self.state_at(x.at, &p.ink().css())
            }
            List::Key => {
                if let Some((what, ms, _)) = self.seen.keyed {
                    for id in self.ids() {
                        crate::proto::key_color(&mut self.e.doc, id, what, ms, p.ink())
                    }
                }
            }
            List::Tints => self.shade(|s| s.colors.iter_mut().skip(x.at).take(1).for_each(|c| *c = shade::channels(&p))),
            List::Solid => self.look(|l| l.color = Some(space::color_in(&p))),
            List::Icon => {
                for id in self.ids() {
                    self.e.doc.set_style(id, "color", &p.ink().css())
                }
            }
            List::Effects => self.effect(x.at, |e| {
                if x.second {
                    e.more.insert("secondaryColor".into(), props::color(p.ink()));
                } else {
                    e.color = p.ink();
                    e.follows[4] = p.follows
                }
            }),
        }
    }
    /// Changes the live background of the layers that have one.
    fn shade(&mut self, f: impl FnOnce(&mut Shade)) {
        let Some(Some(mut s)) = self.seen.shade.clone() else { return };
        f(&mut s);
        for id in self.ids() {
            Shade::give(Some(&s), &mut self.e.doc, id)
        }
    }
    pub fn fills(&mut self, f: impl FnOnce(&mut Vec<Fill>)) {
        let mut l = self.seen.fills.clone().unwrap_or_default();
        f(&mut l);
        if let (true, Some(f)) = (self.ids.is_empty(), l.first()) {
            // Nothing picked: it is the page's own.
            let to = Rgba { a: f.opacity, ..f.color }.css().to_uppercase();
            let body = self.e.body();
            return props::set(&mut self.e.doc, body, [("pageBackground", Some(to.into()))]);
        }
        if self.seen.is_text() {
            // The words are painted by the same properties as what is behind them.
            let behind: Vec<(Id, Vec<Fill>)> = self.ids().into_iter().map(|i| (i, self.say(i, paint::backgrounds))).collect();
            self.ink(&l);
            for (id, was) in behind {
                if self.say(id, paint::backgrounds) != was {
                    self.paint_behind(id, &was)
                }
            }
            return;
        }
        for id in self.ids() {
            self.paint_fills(id, &l)
        }
    }
    /// Changes what is behind the words of the picked texts.
    fn behind(&mut self, f: impl FnOnce(&mut Vec<Fill>)) {
        let mut l = self.seen.behind.clone().unwrap_or_default();
        f(&mut l);
        for id in self.ids() {
            self.paint_behind(id, &l)
        }
    }
    /// Paints the words chosen, or all those of the picked texts.
    fn ink(&mut self, l: &[Fill]) {
        const OWN: [&str; 4] = ["color", "background-image", "background-clip", "-webkit-background-clip"];
        let typing = self.e.typing().is_some();
        if !typing {
            // Words of another colour take this one too.
            self.wear(&OWN.map(|n| (n, String::new())));
            for id in self.ids() {
                self.paint_fills(id, l)
            }
            return;
        }
        let color = match l {
            [f] if f.shown && f.kind == Kind::Solid && f.blend.is_plain() => Some(f.color_css()),
            // Only a colour can wait for words that are not there.
            [.., f] if self.e.chosen_words().is_empty() => Some(f.ink().css()),
            _ => None,
        };
        if let Some(c) = color {
            return self.wear(&[(OWN[0], c), (OWN[1], String::new()), (OWN[2], String::new()), (OWN[3], String::new())]);
        }
        // A colour nothing has puts the words in elements of their own, to be painted.
        self.wear(&[(OWN[0], "#010203".into())]);
        if !self.e.doc.is_editing() {
            self.e.doc.begin("Change the design")
        }
        for part in self.e.worded() {
            self.paint_fills(part, l)
        }
    }
    fn strokes(&mut self, f: impl FnOnce(&mut Strokes)) {
        let mut l = self.seen.strokes.clone().unwrap_or_default();
        f(&mut l);
        for id in self.ids() {
            stroke::set_strokes(&mut self.e.doc, self.rules, id, &l)
        }
    }
    fn effects(&mut self, f: impl FnOnce(&mut Vec<Effect>)) {
        let mut l = self.seen.effects.clone().unwrap_or_default();
        f(&mut l);
        for id in self.ids() {
            let size = self.size(id);
            effect::set_effects(&mut self.e.doc, self.rules, id, &l, size)
        }
    }
    pub(super) fn effect(&mut self, i: usize, f: impl FnOnce(&mut Effect)) {
        self.effects(|l| {
            if let Some(e) = l.get_mut(i) {
                f(e)
            }
        })
    }

    fn guides(&mut self, f: impl FnOnce(&mut Vec<LayoutGuide>)) {
        let mut l = self.seen.guides.clone().unwrap_or_default();
        f(&mut l);
        for id in self.ids() {
            guides::set_guides(&mut self.e.doc, id, &l)
        }
    }
    fn guide(&mut self, i: usize, f: impl FnOnce(&mut LayoutGuide)) {
        self.guides(|l| {
            if let Some(g) = l.get_mut(i) {
                f(g)
            }
        })
    }

    // ---- asked by a button

    pub fn act(&mut self, a: Act) {
        let s = self.seen;
        match a {
            Act::Align(across, to) => {
                let side = [Side::Start, Side::Middle, Side::End][to.min(2) as usize];
                return self.e.align(self.at, if across { Axis::X } else { Axis::Y }, side);
            }
            Act::Tidy => return self.e.tidy_up(self.at),
            Act::Spread(across) => return self.e.distribute(self.at, if across { Axis::X } else { Axis::Y }),
            Act::Add(List::Fills) => {
                let new = if s.is_text() && s.fills.as_ref().is_some_and(Vec::is_empty) { Fill::solid(Rgba::BLACK) } else { Fill::default() };
                // Fills that differ are replaced.
                return self.fills(|l| l.push(new));
            }
            Act::Add(List::Behind) => return self.behind(|l| l.push(Fill::default())),
            Act::Add(List::Strokes) => {
                let first = self.ids.first().map_or_else(Stroke::default, |i| stroke::first_line(&self.e.doc, *i));
                return self.strokes(|l| l.list.push(l.list.last().map_or(first, |o| Stroke { paint: Fill::solid(Rgba::BLACK), ..o.clone() })));
            }
            Act::Add(List::Effects) => return self.effects(|l| l.push(Effect::default())),
            Act::Add(List::Tints) => {
                return self.shade(|s| {
                    if s.colors.len() < s.preset.most_colors() {
                        s.colors.extend(s.colors.last().copied())
                    }
                });
            }
            Act::Shade(to) => {
                for id in self.ids() {
                    let new = to.map(|p| Shade::of(&self.e.doc, id).map_or_else(|| p.shade(), |s| s.turned(p)));
                    Shade::give(new.as_ref(), &mut self.e.doc, id)
                }
                return;
            }
            Act::Finish(f) => return self.look(|l| l.finish = f),
            Act::Motion(m) => return self.look(|l| l.motion = m),
            Act::OwnColors => return self.look(|l| l.color = None),
            Act::Flat => return self.tilt_all(false),
            Act::Add(List::Guides) => return self.guides(|l| l.push(LayoutGuide::default())),
            Act::GuidePattern(i, to) => return self.guide(i, |g| g.set_pattern(to)),
            Act::GuideGather(i, to) => return self.guide(i, |g| g.set_gather(to)),
            Act::GuideFits(i) => return self.guide(i, |g| g.count = g.count.filter(|_| g.gather == Gather::Stretch)),
            Act::Remove(list, i) => {
                return self.list(list, |n, cut| {
                    if i < n {
                        cut(i, None)
                    }
                });
            }
            Act::Move(list, from, to) => {
                return self.list(list, |n, cut| {
                    if from < n && to < n {
                        cut(from, Some(to))
                    }
                });
            }
            Act::Show(List::Fills, i) => return self.paint(Spot::new(List::Fills, i), |f| f.shown = !f.shown),
            Act::Show(List::Behind, i) => return self.paint(Spot::new(List::Behind, i), |f| f.shown = !f.shown),
            Act::Show(List::Strokes, i) => return self.paint(Spot::new(List::Strokes, i), |f| f.shown = !f.shown),
            Act::Show(List::Guides, i) => return self.guide(i, |g| g.shown = !g.shown),
            Act::Show(List::Effects, i) => return self.effect(i, |e| e.shown = !e.shown),
            Act::Kind(x, k) => return self.paint(x, |f| f.become_kind(k)),
            Act::PaintBlend(x, b) => return self.paint(x, |f| f.blend = b),
            Act::Scale(x, to) => return self.paint(x, |f| f.scale = to),
            Act::Image(x, file, size) => return self.paint(x, |f| f.set_image(file, size)),
            Act::Video(x, clip, poster) => return self.paint(x, |f| f.set_clip(clip.as_deref(), poster)),
            Act::AddStop(x, at) => {
                return self.paint(x, |f| {
                    let color = f.color_at(at);
                    let i = f.stops.iter().position(|s| s.at > at).unwrap_or(f.stops.len());
                    f.stops.insert(i, Stop { at, color })
                });
            }
            Act::DropStop(x, i) => {
                return self.paint(x, |f| {
                    if f.stops.len() > 2 && i < f.stops.len() {
                        f.stops.remove(i);
                    }
                });
            }
            Act::StrokeAlign(to) => return self.strokes(|l| l.list.iter_mut().for_each(|s| s.align = to)),
            Act::Cap(to) => return self.strokes(|l| l.list.iter_mut().for_each(|s| s.cap = to)),
            Act::Join(to) => return self.strokes(|l| l.list.iter_mut().for_each(|s| s.join = to)),
            Act::Profile(p) => return self.e.set_profile(p),
            Act::Brush(tip) => return self.e.set_brush(tip.map(Brush::new)),
            Act::BrushBack => return self.brush(|b| b.reverse = !b.reverse),
            Act::BrushSeed => return self.brush(|b| b.seed = b.seed.wrapping_add(1).max(1)),
            Act::Dashed => return self.strokes(|l| l.list.iter_mut().for_each(|s| s.dash = if s.dash.is_empty() { s.dashes() } else { vec![] })),
            Act::Dotted => return self.strokes(|l| l.list.iter_mut().for_each(|s| s.dash = if s.is_dotted() { s.dashes() } else { vec![s.weight; 2] })),
            Act::Sides(on) => {
                return self.strokes(|l| {
                    let one = l.list.last().map_or(0.0, |s| s.weight);
                    if !on && let Some(w) = l.sides {
                        // The widest side is the one that was seen.
                        let most = w.into_iter().fold(0.0, f32::max);
                        l.list.iter_mut().for_each(|s| s.weight = most)
                    }
                    l.sides = on.then(|| l.sides.unwrap_or([one; 4]))
                });
            }
            Act::StrokesInLayout(on) => return self.strokes(|l| l.in_layout = on),
            Act::EffectKind(i, k) => return self.effect(i, |e| e.become_kind(k)),
            Act::EffectWord(i, key, to) => return self.effect(i, |e| e.set_word(key, to)),
            Act::EffectBlend(i, b) => return self.effect(i, |e| e.blend = b),
            Act::Progressive(i, on) => return self.effect(i, |e| e.set_progressive(on)),
            Act::Side(i, to) => return self.effect(i, |e| e.set_side(to)),
            Act::ClipTexture(i) => {
                return self.effect(i, |e| {
                    let on = e.more.get("clipToShape").is_none_or(|v| v != false);
                    e.more.insert("clipToShape".into(), (!on).into());
                });
            }
            _ => {}
        }
        let one_line = |on: bool, line: &str| vec![("text-decoration-line", if on { "none".into() } else { line.to_string() })];
        let css = match &a {
            Act::Family(f) => vec![("font-family", letters::family_css(f))],
            Act::FontWeight(w) => vec![("font-weight", value::show(w.clamp(1.0, 1000.0), 0))],
            Act::Bold => vec![("font-weight", if s.weight.is_some_and(|w| w >= 600.0) { "400" } else { "700" }.into())],
            Act::Italic => vec![("font-style", if s.italic == Some(true) { "normal" } else { "italic" }.into())],
            Act::Underline => one_line(s.underline == Some(true), "underline"),
            Act::Strike => one_line(s.strike == Some(true), "line-through"),
            Act::Case(c) => vec![("text-transform", c.css().into())],
            Act::SpacingUnit(to) => match (s.spacing, s.size) {
                (Some(now), Some(size)) => vec![("letter-spacing", letters::spacing_css(letters::in_unit(now, *to, size)))],
                _ => return,
            },
            _ => {
                for id in self.ids() {
                    self.act_one(id, &a)
                }
                return;
            }
        };
        self.wear(&css)
    }

    /// Takes a paint out of its list, or puts it elsewhere in it.
    fn list(&mut self, which: List, f: impl FnOnce(usize, &mut dyn FnMut(usize, Option<usize>))) {
        fn cut<T>(l: &mut Vec<T>, from: usize, to: Option<usize>) {
            let one = l.remove(from);
            if let Some(to) = to {
                l.insert(to.min(l.len()), one)
            }
        }
        match which {
            List::Fills => self.fills(|l| f(l.len(), &mut |a, b| cut(l, a, b))),
            List::Behind => self.behind(|l| f(l.len(), &mut |a, b| cut(l, a, b))),
            List::Strokes => self.strokes(|l| f(l.list.len(), &mut |a, b| cut(&mut l.list, a, b))),
            List::Guides => self.guides(|l| f(l.len(), &mut |a, b| cut(l, a, b))),
            List::Tints => self.shade(|s| f(s.colors.len(), &mut |a, b| cut(&mut s.colors, a, b))),
            List::Icon | List::Solid | List::State | List::Key => {}
            List::Effects => self.effects(|l| f(l.len(), &mut |a, b| cut(l, a, b))),
        }
    }

    fn paint_fills(&mut self, id: Id, l: &[Fill]) {
        self.paint_with(id, l, paint::set_fills)
    }
    fn paint_behind(&mut self, id: Id, l: &[Fill]) {
        self.paint_with(id, l, paint::set_backgrounds)
    }
    #[allow(clippy::type_complexity)]
    fn paint_with(&mut self, id: Id, l: &[Fill], set: fn(&mut kalka_doc::Doc, &Rules, Id, &[Fill], (f32, f32), &mut dyn FnMut(&Fill) -> String)) {
        let size = self.size(id);
        let (files, quick, copies) = (self.files, self.quick, &mut self.copies);
        let l: Vec<Fill> = l.iter().cloned().map(|mut f| {
            pictures::find(&mut f, files);
            f
        }).collect();
        set(&mut self.e.doc, self.rules, id, &l, size, &mut |f| pictures::shown(f, files, quick, copies))
    }
    /// Each layer keeps its own paints, however different they are.
    fn swap(&mut self, id: Id) {
        let (fills, mut lines) = (self.say(id, paint::fills), self.say(id, stroke::strokes));
        let like = lines.list.last().cloned().unwrap_or_else(|| stroke::first_line(&self.e.doc, id));
        let paints: Vec<Fill> = lines.list.iter().map(|s| s.paint.clone()).collect();
        lines.list = fills.into_iter().map(|paint| Stroke { paint, ..like.clone() }).collect();
        stroke::set_strokes(&mut self.e.doc, self.rules, id, &lines);
        self.paint_fills(id, &paints)
    }

    fn act_one(&mut self, id: Id, a: &Act) {
        let (at, rules, seen) = (self.at, self.rules, self.seen);
        let place = |d: &kalka_doc::Doc, i: Id| at.of(d, i);
        match a {
            Act::Bare(List::Fills) => self.paint_fills(id, &[]),
            Act::Bare(List::Strokes) => {
                let l = Strokes { list: vec![], ..self.say(id, stroke::strokes) };
                stroke::set_strokes(&mut self.e.doc, rules, id, &l)
            }
            Act::Bare(List::Effects) => {
                let size = self.size(id);
                effect::set_effects(&mut self.e.doc, rules, id, &[], size)
            }
            Act::Swap => self.swap(id),
            Act::Flip(across) => look::flip(&mut self.e.doc, rules, id, *across),
            Act::Quarter => {
                let to = self.say(id, look::turn) + 90.0;
                look::set_turn(&mut self.e.doc, rules, id, to)
            }
            Act::Absolute => flow::toggle_absolute(&mut self.e.doc, rules, id, &place),
            Act::Pin(across, how) => flow::anchor(&mut self.e.doc, rules, id, *across, *how, None, &place),
            Act::Flow(to) => flow::set_flow(&mut self.e.doc, rules, id, *to, &place),
            Act::Wrap => props::restyle(&mut self.e.doc, id, &[("flex-wrap", if seen.wraps == Some(true) { "" } else { "wrap" })]),
            Act::Size(across, to) => flow::set_sizing(&mut self.e.doc, rules, id, *across, *to, &place),
            Act::Limit(i, on) => {
                let r = self.size(id);
                look::set_limit(&mut self.e.doc, id, *i, on.then(|| if *i < 2 { r.0 } else { r.1 }.round()))
            }
            Act::Gather(x, y) => {
                let css = self.say(id, |s, i| flow::gather(s, i, *x, *y));
                props::restyle(&mut self.e.doc, id, &css)
            }
            Act::GapAuto(on) => props::restyle(&mut self.e.doc, id, &[("justify-content", if *on { "space-between" } else { "" })]),
            Act::AddTrack(rows) => self.tracks(id, *rows, |t| t.push(t.last().copied().unwrap_or_default())),
            Act::DropTrack(rows, i) => self.tracks(id, *rows, |t| {
                if *i < t.len() {
                    t.remove(*i);
                }
            }),
            Act::TrackUnit(rows, i, unit) => {
                let n = self.say(id, |s, x| flow::tracks(s, x, *rows)).len().max(1) as f32;
                let r = self.size(id);
                self.tracks(id, *rows, |t| {
                    if let Some(t) = t.get_mut(*i).filter(|t| t.unit != *unit) {
                        // About the size it has now.
                        t.size = if *unit == Unit::Pixels { (if *rows { r.1 } else { r.0 } / n).round() } else { 1.0 };
                        t.unit = *unit
                    }
                })
            }
            Act::Clip => look::set_clips(&mut self.e.doc, id, seen.clips != Some(true)),
            Act::Hide => {
                if self.e.doc.has_attr(id, kalka_doc::name::HIDDEN) == (seen.hidden == Some(true)) {
                    self.e.hide(id)
                }
            }
            Act::Blend(b) => look::set_blend(&mut self.e.doc, id, *b),
            Act::Extent(to) => look::set_extent(&mut self.e.doc, rules, id, *to, &place),
            Act::LineUnit(to) => {
                let l = letters::letters(Said { doc: &self.e.doc, rules }, id);
                letters::set_line(&mut self.e.doc, id, letters::in_unit(l.line, *to, l.size))
            }
            Act::Across(i) => letters::set_across(&mut self.e.doc, id, *i),
            Act::Down(i) => letters::set_down(&mut self.e.doc, id, *i),
            Act::Truncate(on) => letters::set_lines(&mut self.e.doc, id, *on as u32),
            Act::Feature(i) => {
                let now = self.say(id, |s, x| s.inherited(x, "font-feature-settings").into_owned());
                letters::set_feature(&mut self.e.doc, id, &now, letters::FEATURES[*i].0, seen.features[*i] != Some(true))
            }
            Act::Direction(to) => letters::set_direction(&mut self.e.doc, id, *to),
            _ => {}
        }
    }
}
