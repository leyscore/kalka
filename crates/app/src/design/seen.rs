// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the selection says, all its layers together: read once after a change, then shown as often as
//! frames ask.
use super::bind::{self, BOUND};
use kalka_canvas::{Canvas, Letters};
use kalka_doc::{Doc, Id, Kind, name};
use kalka_edit::{Editor, Regular, Sight, brush_of, can_swell, corners_of, regular_of, widths_of};
use kalka_gfx::Rect;
use kalka_shade::Shade;
use kalka_style::guides::{self, LayoutGuide};
use kalka_style::{Blend, Case, Effect, Extent, Fill, Flow, Measure, Pin, Place, Rgba, Rules, Said, Sizing, Track, effect, flow, letters, look, paint, props, stroke};
use kalka_vector::{Brush, Profile};
use std::collections::{HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::sync::Arc;

/// Keeps what two layers have in common.
trait Common {
    fn meet(&mut self, o: &Self);
}
impl<T: PartialEq> Common for Option<T> {
    fn meet(&mut self, o: &Self) {
        if self != o {
            *self = None
        }
    }
}
impl<T: PartialEq, const N: usize> Common for [Option<T>; N] {
    fn meet(&mut self, o: &Self) {
        for (a, b) in self.iter_mut().zip(o) {
            a.meet(b)
        }
    }
}

macro_rules! seen {
    ($($(#[$m:meta])* $f:ident: $t:ty),* $(,)?) => {
        /// `None` where the layers do not agree.
        #[derive(Clone, Debug, Default)]
        pub struct Seen {
            pub count: usize,
            /// The state open in the panel, when one is.
            pub state: Option<super::states::Opened>,
            /// The color of the timeline that is open in the picker, and its moment.
            pub keyed: Option<(kalka_proto::keys::What, u32, kalka_style::Rgba)>,
            $($(#[$m])* pub $f: $t),*
        }
        impl Seen {
            fn meet(&mut self, o: &Seen) { $(self.$f.meet(&o.$f);)* }
        }
    };
}
seen! {
    board: Option<bool>,
    text: Option<bool>,
    /// Its strokes are around its letters.
    lettered: Option<bool>,
    /// Its stroke can have a width profile or a brush; which it has, the inner `None` for widths told by hand.
    swells: Option<bool>,
    /// Its line can be on one side of its edge.
    sided: Option<bool>,
    profile: Option<Option<Profile>>,
    brush: Option<Option<Brush>>,
    /// It can hold others.
    frame: Option<bool>,
    /// It holds layers, or is made to.
    holds: Option<bool>,
    drawing: Option<bool>,
    /// The colour an icon takes; none for any other layer.
    icon: Option<Option<Rgba>>,
    hidden: Option<bool>,
    x: Option<f32>,
    y: Option<f32>,
    w: Option<f32>,
    h: Option<f32>,
    turn: Option<f32>,
    /// It stands where it says.
    floats: Option<bool>,
    /// How its parent places its layers.
    parent: Option<Flow>,
    pins: [Option<Pin>; 2],
    flow: Option<Flow>,
    wraps: Option<bool>,
    /// The width's, then the height's.
    sizing: [Option<Sizing>; 2],
    limits: [Option<Option<f32>>; 4],
    padding: [Option<f32>; 4],
    gaps: [Option<f32>; 2],
    /// The columns, then the rows of its grid that it covers.
    spans: [Option<f32>; 2],
    spread: Option<bool>,
    gathered: Option<[Option<u8>; 2]>,
    /// The columns, then the rows.
    tracks: [Option<Vec<Track>>; 2],
    clips: Option<bool>,
    opacity: Option<f32>,
    blend: Option<Blend>,
    corners: [Option<f32>; 4],
    smoothing: Option<f32>,
    /// A polygon or a star, and which: its corners, and how far out the inner ones are.
    regular: Option<Option<Regular>>,
    points: Option<f32>,
    inner: Option<f32>,
    fills: Option<Vec<Fill>>,
    /// What a text has behind its words; nothing for any other layer.
    behind: Option<Vec<Fill>>,
    strokes: Option<stroke::Strokes>,
    miter: Option<f32>,
    effects: Option<Vec<Effect>>,
    guides: Option<Vec<LayoutGuide>>,
    /// It can have a live background, and the one it has.
    shades: Option<bool>,
    shade: Option<Option<Shade>>,
    /// It can be tilted, and how it is.
    tilts: Option<bool>,
    tilt: Option<look::Tilt>,
    /// The object in space it shows.
    solid: Option<Option<kalka_solid::Solid>>,
    extent: Option<Extent>,
    family: Option<String>,
    weight: Option<f32>,
    size: Option<f32>,
    line: Option<(f32, Measure)>,
    spacing: Option<(f32, Measure)>,
    italic: Option<bool>,
    underline: Option<bool>,
    strike: Option<bool>,
    case: Option<Case>,
    across: Option<u8>,
    down: Option<u8>,
    lines: Option<u32>,
    features: [Option<bool>; 3],
    direction: Option<Option<bool>>,
    paragraph: [Option<f32>; 3],
    /// The variables its numbers are, in the order of [`super::bind::CSS`].
    bound: [Option<Option<String>>; BOUND],
}

impl Seen {
    pub fn is_text(&self) -> bool {
        self.text == Some(true)
    }
    pub fn is_board(&self) -> bool {
        self.board == Some(true)
    }
    /// Its corners can be rounded.
    pub fn has_corners(&self) -> bool {
        // A text has some once it is a box as well.
        self.drawing == Some(false) && (self.text == Some(false) || self.behind.as_ref().is_some_and(|b| !b.is_empty()))
    }

    /// `parts` are the elements that hold the words of a text, or those chosen in it.
    fn of(s: Said, id: Id, at: &Places, parts: &[Id]) -> Seen {
        let d = s.doc;
        let (board, text) = (d.is_artboard(id), d.is_text_layer(id));
        let r = at.of(d, id);
        let from = d.parent(id).filter(|_| !board).and_then(|p| at.of(d, p)).unwrap_or_default();
        let regular = regular_of(d, id).filter(|r| *r != Regular::Line);
        let (points, inner) = corners_of(d, id);
        let swells = can_swell(d, id);
        let mut o = Seen {
            count: 1,
            board: Some(board),
            text: Some(text),
            lettered: Some(stroke::is_around_letters(s, id)),
            swells: Some(swells),
            sided: Some(!paint::is_drawing(d, id) || stroke::sided_shape(d, id).is_some()),
            profile: Some(if swells { Profile::of(&widths_of(d, id)) } else { Some(Profile::Uniform) }),
            brush: Some(brush_of(d, id).filter(|_| swells)),
            frame: Some(flow::is_frame(d, id)),
            holds: Some(holds(d, id)),
            drawing: Some(paint::is_drawing(d, id)),
            icon: Some((!kalka_style::icon::icon_of(d, id).is_empty()).then(|| kalka_style::icon::color_of(s, id)).flatten()),
            hidden: Some(d.has_attr(id, name::HIDDEN)),
            x: r.map(|r| r.x - from.x),
            y: r.map(|r| r.y - from.y),
            w: r.map(|r| r.w),
            h: r.map(|r| r.h),
            turn: Some(look::turn(s, id)),
            floats: Some(flow::floats(s, id)),
            parent: Some(d.parent(id).filter(|_| !board).map_or(Flow::Free, |p| flow::flow(s, p))),
            pins: [true, false].map(|a| Some(flow::pin(s, id, a))),
            flow: Some(flow::flow(s, id)),
            wraps: Some(flow::wraps(s, id)),
            sizing: [true, false].map(|a| Some(flow::sizing(s, id, a))),
            limits: look::limits(s, id).map(Some),
            padding: flow::padding(s, id).map(Some),
            gaps: flow::gaps(s, id).map(Some),
            spans: flow::spans(s, id).map(Some),
            spread: Some(flow::is_spread(s, id)),
            gathered: Some(flow::gathered(s, id)),
            tracks: [false, true].map(|rows| Some(flow::tracks(s, id, rows))),
            clips: Some(look::clips(s, id)),
            opacity: Some(look::opacity(s, id)),
            blend: Some(look::blend(s, id)),
            corners: flow::corners(s, id).map(Some),
            smoothing: Some(look::smoothing(d, id)),
            regular: Some(regular),
            points: regular.map(|_| points as f32),
            inner: regular.and(inner),
            fills: Some(paint::fills(s, id)),
            behind: Some(if text && d.text_path(id).is_none() { paint::backgrounds(s, id) } else { vec![] }),
            strokes: Some(stroke::strokes(s, id)),
            miter: Some(stroke::miter(s, id)),
            bound: bind::read(s, id),
            effects: Some(effect::effects(s, id)),
            guides: Some(guides::guides(d, id)),
            shades: Some(super::shade::can_have(d, id)),
            shade: Some(Shade::of(d, id)),
            tilts: Some(!board && d.text_path(id).is_none()),
            tilt: Some(look::tilt(s, id)),
            solid: Some(super::space::of(d, id)),
            ..Seen::default()
        };
        if text {
            let l = letters::letters(s, id);
            o.extent = Some(look::extent(s, id)).filter(|_| d.text_path(id).is_none());
            o.line = Some(l.line);
            let whole = [id];
            for (i, part) in (if parts.is_empty() { &whole } else { parts }).iter().enumerate() {
                let one = Seen::worn(s, *part, id);
                if i == 0 { o.wear(one) } else { o.meet_words(&one) }
            }
            o.across = Some(l.across);
            o.down = Some(l.down);
            o.lines = Some(l.lines);
            o.features = l.features.map(Some);
            o.direction = Some(l.direction);
            o.paragraph = l.paragraph.map(Some)
        }
        o
    }

    /// How a part of a text looks.
    fn worn(s: Said, part: Id, whole: Id) -> Seen {
        let l = letters::letters_in(s, part, whole);
        Seen {
            fills: Some(paint::fills_in(s, part, whole)),
            family: Some(l.family),
            weight: Some(l.weight),
            size: Some(l.size),
            spacing: Some(l.spacing),
            italic: Some(l.italic),
            underline: Some(l.underline),
            strike: Some(l.strike),
            case: Some(l.case),
            bound: bind::read_worn(s, part, whole),
            ..Seen::default()
        }
    }
    fn wear(&mut self, o: Seen) {
        (self.fills, self.family, self.weight, self.size, self.spacing) = (o.fills, o.family, o.weight, o.size, o.spacing);
        (self.italic, self.underline, self.strike, self.case) = (o.italic, o.underline, o.strike, o.case);
        for (i, b) in o.bound.into_iter().enumerate() {
            if bind::is_worn(i) {
                self.bound[i] = b
            }
        }
    }
    fn meet_words(&mut self, o: &Seen) {
        self.fills.meet(&o.fills);
        self.family.meet(&o.family);
        self.weight.meet(&o.weight);
        self.size.meet(&o.size);
        self.spacing.meet(&o.spacing);
        self.italic.meet(&o.italic);
        self.underline.meet(&o.underline);
        self.strike.meet(&o.strike);
        self.case.meet(&o.case);
        for (i, b) in o.bound.iter().enumerate() {
            if bind::is_worn(i) {
                self.bound[i].meet(b)
            }
        }
    }
    /// What was asked for the next words, with a caret alone.
    fn next(&mut self, asked: &[(String, String)]) {
        for (name, v) in asked {
            match name.as_str() {
                "color" => {
                    if let Some(c) = Rgba::parse(v) {
                        self.fills = Some(vec![Fill::solid(c)])
                    }
                }
                "font-family" => self.family = Some(letters::unquoted(v)),
                "font-weight" => self.weight = v.parse().ok(),
                "font-size" => self.size = kalka_style::value::px(v),
                "letter-spacing" => self.spacing = Some(match v.strip_suffix("em").and_then(|n| n.parse::<f32>().ok()) {
                    Some(n) => (n * 100.0, Measure::Percent),
                    None => (kalka_style::value::px(v).unwrap_or(0.0), Measure::Pixels),
                }),
                "font-style" => self.italic = Some(v == "italic"),
                "text-decoration-line" => (self.underline, self.strike) = (Some(v == "underline"), Some(v == "line-through")),
                "text-transform" => self.case = Case::ALL.into_iter().find(|c| c.css() == v),
                _ => {}
            }
        }
    }

    /// All these layers together. Layers written the same way are read once.
    pub fn of_all(e: &Editor, ids: &[Id], rules: &Rules, at: &Places) -> Option<Seen> {
        let s = Said { doc: &e.doc, rules };
        let mut all: Option<Seen> = None;
        let mut known = HashSet::new();
        let chosen = e.typing().filter(|_| ids == e.picked()).map(|_| e.worded());
        for id in ids {
            let parts = match &chosen {
                Some(c) => c.clone(),
                None => parts_of(&e.doc, *id),
            };
            let n = e.doc.node(*id);
            let mut h = std::hash::DefaultHasher::new();
            (n.tag_name(), n.parent(), e.doc.is_text_layer(*id), holds(&e.doc, *id)).hash(&mut h);
            for a in [name::STYLE, name::CLASS, name::KALKA_PROPS, name::KALKA_SOLID, name::HIDDEN] {
                n.attr(a).hash(&mut h)
            }
            // A drawing keeps its colours in what it holds.
            let same = !known.insert(h.finish()) && !paint::is_drawing(&e.doc, *id) && parts.is_empty();
            if let (true, Some(all)) = (same, &mut all) {
                // Alike in all but where they are.
                let r = at.of(&e.doc, *id);
                let from = e.doc.parent(*id).filter(|_| !e.doc.is_artboard(*id)).and_then(|p| at.of(&e.doc, p)).unwrap_or_default();
                all.x.meet(&r.map(|r| r.x - from.x));
                all.y.meet(&r.map(|r| r.y - from.y));
                all.w.meet(&r.map(|r| r.w));
                all.h.meet(&r.map(|r| r.h));
                continue;
            }
            let one = Seen::of(s, *id, at, &parts);
            match &mut all {
                Some(a) => a.meet(&one),
                None => all = Some(one),
            }
        }
        let mut all = all?;
        if chosen.is_some() {
            all.next(e.next_words())
        }
        Some(Seen { count: ids.len(), ..all })
    }
}

/// The elements that hold the words of a text; none when it holds them all itself.
fn parts_of(d: &Doc, id: Id) -> Vec<Id> {
    if !d.is_text_layer(id) || !d.children(id).any(|c| d.is_layer(c) && d.node(c).tag_name() != name::BR) {
        return vec![];
    }
    let says = |i: Id| d.children(i).any(|c| d.node(c).kind() == Kind::Text && !d.node(c).text().trim().is_empty());
    d.walk(id).filter(|i| says(*i)).collect()
}
fn holds(d: &Doc, id: Id) -> bool {
    flow::is_frame(d, id) && (d.is_artboard(id) || d.layers(id).next().is_some())
}

/// Where layers are. For a large selection, what the canvas knows is put in order first.
pub struct Places<'a> {
    canvas: &'a Canvas,
    map: Option<HashMap<Id, Rect>>,
}
impl<'a> Places<'a> {
    pub fn new(e: &Editor, canvas: &'a Canvas) -> Places<'a> {
        let map = (e.picked().len() > 32).then(|| {
            let boards: HashSet<Id> = e.picked().iter().filter_map(|i| e.doc.artboard_of(*i)).collect();
            let mut m = HashMap::new();
            for (b, r) in canvas.boards().filter(|b| boards.contains(&b.0)) {
                m.insert(b, r);
                m.extend(canvas.layers(b).iter().map(|l| (l.id, l.rect.moved(r.x, r.y))))
            }
            m
        });
        Places { canvas, map }
    }
    /// The box of a layer before it is turned, which is what its style speaks of.
    pub fn of(&self, d: &Doc, id: Id) -> Option<Place> {
        self.frame_of(d, id).map(|f| Place { x: f.r.x, y: f.r.y, w: f.r.w, h: f.r.h })
    }
}
impl Sight for Places<'_> {
    fn rect_of(&self, d: &Doc, id: Id) -> Option<Rect> {
        match &self.map {
            Some(m) => m.get(&id).copied(),
            None => self.canvas.rect_of(d, id),
        }
    }
    fn hits(&self, x: f32, y: f32, thin: f32) -> Vec<Id> {
        self.canvas.hits(x, y, thin)
    }
    fn boards(&self) -> Vec<(Id, Rect)> {
        self.canvas.boards().collect()
    }
    fn layers_of(&self, board: Id) -> Vec<(Id, Rect)> {
        self.canvas.layers_of(board)
    }
    fn letters(&self) -> &[Letters] {
        self.canvas.letters()
    }
}

type Words = Option<(Vec<Id>, Vec<(String, String)>)>;
/// When the selection was read, to know when to read it again.
#[derive(Default)]
pub struct Reader {
    /// Read again since it was last asked.
    pub fresh: bool,
    pub rules: Arc<Rules>,
    pub seen: Option<Seen>,
    of: (u64, usize, Vec<Id>),
    /// The words chosen while typing, and what was asked for the next ones.
    words: Words,
    /// The canvas had finished: where layers are will not change by itself.
    settled: bool,
    took: std::time::Duration,
    at: Option<kalka_here::Instant>,
}
impl Reader {
    /// The next look does not wait, however long the last one took.
    pub fn hurry(&mut self) {
        self.at = None
    }
    /// What it read is of the document as it is, and will not change by itself.
    #[cfg(test)]
    pub fn is_up_to(&self, e: &Editor) -> bool {
        self.settled && self.of.0 == e.doc.rev() && self.of.2 == e.picked()
    }
    /// Reads these layers again if something changed. Answers `true` when it leaves it for later:
    /// thousands of layers are not read at each frame of a gesture.
    pub fn follow(&mut self, tab: usize, e: &Editor, ids: &[Id], canvas: &Canvas) -> bool {
        let same_layers = self.of.1 == tab && self.of.2 == ids;
        let words = e.typing().map(|_| (e.worded(), e.next_words().to_vec()));
        let same_words = self.words == words;
        if same_layers && same_words && self.of.0 == e.doc.rev() && self.settled {
            return false;
        }
        if same_layers && same_words && self.took.as_millis() >= 2 && self.at.is_some_and(|t| t.elapsed() < self.took * 10) {
            return true;
        }
        let start = kalka_here::Instant::now();
        if !self.rules.is_of(&e.doc) {
            self.rules = Arc::new(Rules::read(e.doc.shown_sheets()))
        }
        // A layer that was just made has no size before the canvas drew it.
        let drawn = same_layers && self.of.0 == e.doc.rev() || ids.first().is_none_or(|i| canvas.rect_of(&e.doc, *i).is_some());
        self.settled = !canvas.is_busy() && drawn;
        self.fresh = true;
        self.seen = if ids.is_empty() { Some(Seen { fills: Some(vec![Fill::solid(page_ink(&e.doc, e.body()).unwrap_or(PAGE))]), ..Seen::default() }) } else { Seen::of_all(e, ids, &self.rules, &Places::new(e, canvas)) };
        self.of.0 = e.doc.rev();
        self.words = words;
        if !same_layers {
            self.of = (e.doc.rev(), tab, ids.to_vec())
        }
        self.took = start.elapsed();
        self.at = Some(kalka_here::Instant::now());
        !drawn
    }
}

/// Behind the artboards when nobody chose, as the official app writes it.
const PAGE: Rgba = Rgba::of(0x1e1e1eff);
/// The colour someone chose to have behind the artboards of a page.
pub fn page_ink(d: &Doc, body: Id) -> Option<Rgba> {
    Rgba::parse(props::member(d, body, "pageBackground")?.as_str()?)
}
