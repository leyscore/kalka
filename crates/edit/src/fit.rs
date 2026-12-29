// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A screen's tablet and phone versions, each with a first fit to its width: large type and wide padding
//! get smaller, a row too long for its room stacks or wraps, a grid takes fewer columns, a layer wider
//! than its room fills it.
//!
//! What is too wide is only known once it is laid out, more than once. So it is done aside, on a small
//! document that holds the screen alone: [`Fit::new`] on the window's thread, [`Fit::run`] on another,
//! then [`Editor::add_versions`] writes all of it in one step.
use crate::{Editor, Sight};
use kalka_canvas::{Load, Shot};
use kalka_doc::{Doc, Id, NONE, Page, decls, name};
use kalka_gfx::Rect;
use kalka_style::Said;
use kalka_style::flow::{self, Flow, Sizing, Track, Unit};
use kalka_style::value;
use kalka_widths::{add_screen, screens};
use std::collections::HashMap;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Device {
    Tablet,
    Phone,
}
impl Device {
    pub const ALL: [Device; 2] = [Device::Tablet, Device::Phone];
    pub fn width(self) -> f32 {
        [810.0, 390.0][self as usize]
    }
    pub fn name(self) -> &'static str {
        ["Tablet", "Phone"][self as usize]
    }
}

/// A screen this wide is a computer's.
const DESKTOP: f32 = 1024.0;
/// How many times rows, then widths, are fitted: each shows what the one before left to do.
const PASSES: usize = 3;
/// What starts this near the top of a screen is its bar.
const TOP_BAR: f32 = 80.0;
const LARGE_TYPE: f32 = 32.0;
/// The narrowest a card that shares a row can still be read.
const LEAST_CARD: f32 = 200.0;
/// The space around new versions, as between those of a group.
const APART: f32 = 120.0;

fn width(d: &Doc, screen: Id) -> f32 {
    value::px(&d.look(screen, "width")).unwrap_or(0.0)
}
/// The devices narrower than an artboard that it has no version for yet.
pub fn missing(d: &Doc, first: Id) -> Vec<Device> {
    if !d.is_artboard(first) || kalka_widths::first_screen(d, first) != Some(first) {
        return vec![];
    }
    let all = screens(d, first);
    let is_new = |v: &Device| v.width() < width(d, first) && !all.iter().any(|s| (width(d, *s) - v.width()).abs() < 0.5);
    Device::ALL.into_iter().filter(is_new).collect()
}
/// Whether an artboard is a computer's screen that has no version yet, with something on it.
pub fn wants_versions(d: &Doc, id: Id) -> bool {
    d.is_artboard(id) && !d.has_attr(id, name::HIDDEN) && width(d, id) >= DESKTOP && missing(d, id).len() == Device::ALL.len() && screens(d, id).len() == 1 && d.layers(id).next().is_some()
}

/// Versions to make, away from the document.
pub struct Fit {
    d: Doc,
    devices: Vec<Device>,
    load: Load,
}
/// What a version says otherwise than the one it is a copy of, by the ids of the first screen's layers.
struct Version {
    device: Device,
    looks: Vec<(String, Vec<(String, String)>)>,
    hidden: Vec<String>,
    height: f32,
}
pub struct Fitted {
    first: String,
    versions: Vec<Version>,
}

impl Fit {
    /// Those of `devices` that an artboard lacks; `None` when it has them all.
    pub fn new(doc: &mut Doc, first: Id, devices: &[Device], load: Load) -> Option<Fit> {
        let devices: Vec<Device> = missing(doc, first).into_iter().filter(|v| devices.contains(v)).collect();
        if devices.is_empty() {
            return None;
        }
        // What is fitted finds its layer again by its id.
        kalka_widths::name_layers(doc, first);
        let mut d = Doc::new();
        let (body, _) = d.read_page("<html><body></body></html>");
        d.read_in_page(Page { id: String::new(), name: String::new(), file: String::new(), body, head: String::new(), internal: false });
        for s in screens(doc, first) {
            let new = d.copy_from(doc, s, &|_| false, &mut |_, _| {});
            d.insert(new, body, NONE)
        }
        for s in doc.shown_sheets() {
            d.read_sheet(&s.file, &s.css)
        }
        Some(Fit { d, devices, load })
    }

    /// Slow, and only on a thread with [`kalka_canvas::STACK`].
    pub fn run(mut self) -> Fitted {
        let d = &mut self.d;
        let first = d.layers(d.pages()[0].body).next().unwrap_or(NONE);
        let mut out = Fitted { first: d.attr(first, name::KALKA_ID).into(), versions: vec![] };
        for v in &self.devices {
            let all = screens(d, first);
            let Some(from) = all.iter().copied().rfind(|s| width(d, *s) > v.width()) else { continue };
            let Some(screen) = add_screen(d, first, v.width(), v.name()) else { continue };
            // The same tree, one layer after the other.
            let same: Vec<(Id, Id)> = d.walk(screen).zip(d.walk(from)).filter(|p| d.is_layer(p.0)).collect();
            let eyes = Shot::at(d, from, self.load.clone()).open();
            let wide: HashMap<Id, Rect> = eyes.layers().iter().map(|l| (l.id, l.rect)).collect();
            // What the document says of type leaves out the rules it cannot write.
            let type_of: HashMap<Id, [f32; 2]> = eyes.styles(&["font-size", "line-height"]).into_iter().map(|(id, v)| (id, [0, 1].map(|i| value::px(&v[i]).unwrap_or(0.0)))).collect();
            drop(eyes);
            let mut at = Fitting { d, screen, phone: *v == Device::Phone, all: same.iter().map(|p| p.0).skip(1).collect(), full: HashMap::new(), boxes: HashMap::new() };
            let shrunk = at.scale_down(&same, &type_of);
            for (k, was) in &same {
                at.know_full(*k, wide.get(was).map_or(0.0, |r| r.w) * shrunk.get(k).unwrap_or(&1.0))
            }
            for _ in 0..PASSES {
                at.boxes = seen(at.d, screen, &self.load);
                if !at.rows() {
                    break;
                }
            }
            for _ in 0..PASSES {
                at.boxes = seen(at.d, screen, &self.load);
                if !at.widths() {
                    break;
                }
            }
            at.boxes = seen(at.d, screen, &self.load);
            at.placed(&same.iter().filter_map(|(k, was)| Some((*k, *wide.get(was)?))).collect(), &self.load);
            at.height();
            let height = at.boxes.get(&screen).map_or(0.0, |r| r.h);
            let mut made = Version { device: *v, looks: vec![], hidden: vec![], height };
            for (k, was) in same {
                // A piece of a text has none.
                let Some(id) = source_id(d, k) else { continue };
                if d.has_attr(k, name::HIDDEN) && !d.has_attr(was, name::HIDDEN) {
                    made.hidden.push(id.clone())
                }
                let (a, b) = (d.attr(k, name::STYLE), d.attr(was, name::STYLE));
                let mut css: Vec<(String, String)> = decls(b).filter(|x| d.style(k, x.0).is_empty()).map(|x| (x.0.into(), String::new())).collect();
                css.extend(decls(a).filter(|x| d.style(was, x.0) != x.1 && !(k == screen && x.0 == "width")).map(|x| (x.0.into(), x.1.into())));
                if !css.is_empty() {
                    made.looks.push((id, css))
                }
            }
            out.versions.push(made)
        }
        out
    }
}
fn source_id(d: &Doc, id: Id) -> Option<String> {
    kalka_style::props::member(d, id, "responsiveSource")?.as_str().map(String::from)
}
fn seen(d: &Doc, screen: Id, load: &Load) -> HashMap<Id, Rect> {
    Shot::at(d, screen, load.clone()).open().layers().iter().map(|l| (l.id, l.rect)).collect()
}

/// A version being fitted.
struct Fitting<'a> {
    d: &'a mut Doc,
    screen: Id,
    phone: bool,
    /// Its layers.
    all: Vec<Id>,
    /// How wide each would be with room enough: one that has not is squeezed.
    full: HashMap<Id, f32>,
    boxes: HashMap<Id, Rect>,
}
impl Fitting<'_> {
    /// Smaller type and tighter spacing, before anything is measured. Gives how much smaller each text is.
    fn scale_down(&mut self, same: &[(Id, Id)], type_of: &HashMap<Id, [f32; 2]>) -> HashMap<Id, f32> {
        let (scale, least, most_pad, most_gap) = if self.phone { (0.62, 28.0, 24.0, 32.0) } else { (0.8, 32.0, 40.0, 48.0) };
        let mut out = HashMap::new();
        for (id, was) in same.iter().copied() {
            let s = Said::of(self.d);
            if self.d.is_text_layer(id) {
                let Some([size, line]) = type_of.get(&was).copied().filter(|t| t[0] > LARGE_TYPE) else { continue };
                let now = (size * scale).round().max(least).min(size);
                // A height without a unit follows by itself.
                let line = (line > 0.0 && s.get(id, "line-height").ends_with("px")).then(|| value::to_px((line * now / size).round()));
                self.d.set_style(id, "font-size", &value::to_px(now));
                if let Some(line) = line {
                    self.d.set_style(id, "line-height", &line)
                }
                out.insert(id, now / size);
            } else if flow::flow(s, id) != Flow::Free {
                let (p, g) = (flow::padding(s, id), flow::gaps(s, id));
                if p.iter().any(|p| *p > most_pad) {
                    flow::set_padding(self.d, id, p.map(|p| p.min(most_pad)))
                }
                if g.iter().any(|g| *g > most_gap) {
                    flow::set_gaps(self.d, id, g.map(|g| g.min(most_gap)))
                }
            }
        }
        out
    }
    fn know_full(&mut self, id: Id, there: f32) {
        let s = Said::of(self.d);
        let full = match value::px(&s.get(id, "width")) {
            Some(w) => w,
            None if flow::sizing(s, id, true) == Sizing::Fill => return,
            None => there,
        };
        self.full.insert(id, full);
    }
    fn wide(&self, id: Id) -> f32 {
        self.boxes.get(&id).map_or(0.0, |r| r.w)
    }
    /// The width a frame has inside its padding.
    fn room(&self, id: Id) -> f32 {
        let s = Said::of(self.d);
        let (p, b) = (flow::padding(s, id), flow::borders(s, id));
        self.wide(id) - p[1] - p[3] - b[1] - b[3]
    }
    fn is_seen(&self, id: Id) -> bool {
        !self.d.up(id).any(|k| self.d.has_attr(k, name::HIDDEN))
    }
    fn laid(&self, id: Id) -> Vec<Id> {
        let s = Said::of(self.d);
        self.d.layers(id).filter(|k| !flow::floats(s, *k) && !self.d.has_attr(*k, name::HIDDEN)).collect()
    }
    /// Short texts side by side, such as the links of a navigation bar.
    fn is_links(&self, id: Id) -> bool {
        let kids = self.laid(id);
        flow::flow(Said::of(self.d), id) == Flow::Row && kids.len() > 1 && kids.iter().all(|k| self.d.is_text_layer(*k) && self.d.text_of(*k).split_whitespace().count() <= 3)
    }

    /// A phone's navigation drops its links, cards that share a row stack, other rows wrap.
    fn rows(&mut self) -> bool {
        let mut changed = false;
        for id in std::iter::once(self.screen).chain(self.all.clone()) {
            let s = Said::of(self.d);
            let flow = flow::flow(s, id);
            if !matches!(flow, Flow::Row | Flow::Grid) || flow::wraps(s, id) || !self.is_seen(id) || self.d.is_text_layer(id) {
                continue;
            }
            let kids = self.laid(id);
            if flow == Flow::Grid {
                changed |= self.columns(id, &kids);
                continue;
            }
            let fills = kids.iter().all(|k| flow::sizing(s, *k, true) == Sizing::Fill);
            let need: f32 = kids.iter().map(|k| self.wide(*k).max(self.full.get(k).copied().unwrap_or(0.0))).sum::<f32>() + flow::gaps(s, id)[0] * kids.len().saturating_sub(1) as f32;
            let narrow = kids.len() > 1 && fills && kids.iter().any(|k| self.wide(*k) < LEAST_CARD);
            if kids.is_empty() || need <= self.room(id) + 1.0 && !narrow {
                continue;
            }
            // A bar of short texts at the top of a phone keeps the first and the last: the name and the button.
            let top = self.boxes.get(&id).map_or(0.0, |r| r.y) - self.boxes.get(&self.screen).map_or(0.0, |r| r.y);
            if self.phone && kids.len() > 3 && top < TOP_BAR && self.is_links(id) {
                for k in &kids[1..kids.len() - 1] {
                    self.d.set_attr(*k, name::HIDDEN, "")
                }
                changed = true;
                continue;
            }
            let links = kids.iter().copied().find(|k| self.phone && self.is_links(*k));
            if let Some(k) = links {
                self.d.set_attr(k, name::HIDDEN, "")
            } else if kids.len() > 1 && (self.phone || fills) {
                self.d.set_styles(id, &[("flex-direction", "column"), ("height", ""), ("align-items", "")]);
                for k in kids {
                    // A picture keeps its height; a card takes that of what it holds.
                    self.d.set_styles(k, &[("flex", ""), ("flex-grow", ""), ("flex-shrink", ""), ("flex-basis", ""), ("width", ""), ("align-self", "stretch")])
                }
            } else if kids.len() > 1 {
                self.d.set_style(id, "flex-wrap", "wrap");
                // Two lines may be higher than the one there was.
                let high = self.d.look(id, "height").into_owned();
                if value::px(&high).is_some_and(|h| h > 0.0) {
                    self.d.set_styles(id, &[("height", ""), ("min-height", high.as_str())])
                }
            } else {
                continue;
            }
            changed = true
        }
        changed
    }
    /// The columns there is room for: a side bar keeps its width, cards that can be read share the rest.
    fn columns(&mut self, id: Id, kids: &[Id]) -> bool {
        let s = Said::of(self.d);
        let (all, gap, room) = (flow::tracks(s, id, false), flow::gaps(s, id)[0], self.room(id));
        let texts = kids.iter().filter(|k| self.d.is_text_layer(**k)).count();
        let right = self.boxes.get(&id).map_or(0.0, |r| r.right());
        // The cells of a table may be narrow.
        let narrow = texts * 2 < kids.len() && all.iter().any(|t| t.unit == Unit::Share) && kids.iter().any(|k| self.wide(*k) < LEAST_CARD);
        if all.len() < 2 || !narrow && !kids.iter().any(|k| self.boxes.get(k).is_some_and(|r| r.right() > right + 1.0)) {
            return false;
        }
        let need = |t: &Track| if t.unit == Unit::Pixels { t.size } else { LEAST_CARD };
        let mut n = all.len();
        while n > 1 && all[..n].iter().map(need).sum::<f32>() + gap * (n - 1) as f32 > room {
            n -= 1
        }
        if n == all.len() {
            return false;
        }
        flow::set_tracks(self.d, id, false, if n == 1 { &[Track { size: 1.0, unit: Unit::Share }] } else { &all[..n] });
        let beside_a_bar = n > 1 && all.iter().any(|t| t.unit == Unit::Pixels);
        for (i, k) in kids.iter().enumerate() {
            // One that says which columns it takes may name some that are gone. What stood after a side bar goes
            // under all of it, not in its narrow column.
            let column = if beside_a_bar && i >= n { "1 / -1" } else { "" };
            self.d.set_styles(*k, &[("grid-area", ""), ("grid-column-start", ""), ("grid-column-end", ""), ("grid-column", column)])
        }
        true
    }

    /// Layers wider than their room fill it.
    fn widths(&mut self) -> bool {
        let mut changed = false;
        let screen = self.wide(self.screen);
        for id in self.all.clone() {
            let s = Said::of(self.d);
            let (around, Some(up)) = (flow::around(s, id), self.d.parent(id)) else { continue };
            if !self.is_seen(id) || self.d.is_text_layer(up) {
                continue;
            }
            if self.d.is_text_layer(id) && self.wide(id) > screen && s.get(id, "white-space") == "nowrap" {
                self.d.set_style(id, "white-space", "normal");
                changed = true;
                continue;
            }
            if around == Flow::Free {
                // A block that says how wide it is, among others one under the other.
                if !flow::floats(s, id) && value::px(&s.get(id, "width")).is_some_and(|w| w > self.room(up) + 1.0) {
                    self.d.set_styles(id, &[("width", ""), ("max-width", "100%")]);
                    changed = true
                }
                continue;
            }
            let room = match around {
                Flow::Grid => continue,
                _ => self.room(up).floor().max(1.0),
            };
            let said = value::px(&s.get(id, "width")).unwrap_or(0.0);
            if said.max(self.wide(id)) <= room + 1.0 {
                continue;
            }
            if around == Flow::Column {
                self.d.set_styles(id, &[("width", ""), ("min-width", ""), ("align-self", "stretch")])
            } else {
                self.d.set_styles(id, &[("width", value::to_px(room).as_str()), ("min-width", "")])
            }
            changed = true
        }
        changed
    }
    /// Layers placed by hand that no longer fit in what holds them, or that cover what is laid out, go one
    /// under the other. Those that overlap, as two pictures do, stay together. `was` is where all were.
    fn placed(&mut self, was: &HashMap<Id, Rect>, load: &Load) {
        // What is inside first: it says how high what is around must be.
        for id in std::iter::once(self.screen).chain(self.all.clone()).collect::<Vec<_>>().into_iter().rev() {
            let (Some(old), Some(new)) = (was.get(&id).copied(), self.boxes.get(&id).copied()) else { continue };
            if new.w > old.w - 1.0 || !self.is_seen(id) {
                continue;
            }
            let s = Said::of(self.d);
            let there = |k: &Id| was.contains_key(k) && self.boxes.contains_key(k) && !self.d.has_attr(*k, name::HIDDEN);
            let (loose, laid): (Vec<Id>, Vec<Id>) = self.d.layers(id).filter(there).partition(|k| s.get(*k, "position") == "absolute");
            // What goes from one side to the other goes on doing so.
            let (across, loose): (Vec<Id>, Vec<Id>) = loose.into_iter().partition(|k| was[k].w > old.w * 0.95);
            let covers = |k: &Id| laid.iter().any(|l| !was[k].touches(&was[l]) && self.boxes[k].touches(&self.boxes[l]));
            let leaves = |k: &Id| self.boxes[k].right() > new.right() + 1.0 && was[k].x < old.right();
            let moves = loose.iter().any(|k| leaves(k) || covers(k));
            for k in across.into_iter().filter(|k| self.boxes[k].w > new.w + 1.0) {
                self.d.set_styles(k, &[("left", "0px"), ("right", ""), ("width", "100%")])
            }
            if moves {
                self.stack(id, &loose, &laid, was, load)
            }
        }
    }
    fn stack(&mut self, id: Id, loose: &[Id], laid: &[Id], was: &HashMap<Id, Rect>, load: &Load) {
        let edge = if self.phone { 24.0 } else { 40.0 };
        let room = self.wide(id) - 2.0 * edge;
        let has_words = |d: &Doc, k: Id| d.walk(k).any(|i| d.is_text_layer(i));
        let mut squeezed = false;
        for k in loose.iter().copied() {
            if !has_words(self.d, k) || self.wide(k) <= room {
                continue;
            }
            self.d.set_styles(k, &[("width", value::to_px(room).as_str()), ("min-width", ""), ("max-width", "")]);
            if self.d.is_text_layer(k) {
                self.d.set_style(k, "white-space", "normal")
            }
            squeezed = true
        }
        if squeezed {
            self.boxes = seen(self.d, self.screen, load);
            // What is in them has less room too.
            if self.widths() {
                self.boxes = seen(self.d, self.screen, load)
            }
        }
        let Some(home) = self.boxes.get(&id).copied() else { return };
        // Words whose box only nears a picture are beside it: a badge is on its picture.
        let together = |a: Id, b: Id| {
            let (r, o) = (was[&a], was[&b]);
            let shared = (r.right().min(o.right()) - r.x.max(o.x)).max(0.0) * (r.bottom().min(o.bottom()) - r.y.max(o.y)).max(0.0);
            r.touches(&o) && (has_words(self.d, a) == has_words(self.d, b) || shared > 0.25 * (r.w * r.h).min(o.w * o.h))
        };
        // Those that overlapped, each with the space they took.
        let mut groups: Vec<(Rect, Vec<Id>)> = vec![];
        for k in loose {
            let mut one = (was[k], vec![*k]);
            while let Some(i) = groups.iter().position(|g| g.1.iter().any(|a| one.1.iter().any(|b| together(*a, *b)))) {
                let g = groups.remove(i);
                one = (one.0.around(&g.0), g.1.into_iter().chain(one.1).collect())
            }
            groups.push(one)
        }
        groups.sort_by(|a, b| a.0.y.total_cmp(&b.0.y).then(a.0.x.total_cmp(&b.0.x)));
        // Side by side, they are read from left to right.
        for i in 1..groups.len() {
            for i in (1..=i).rev() {
                let (a, b) = (groups[i - 1].0, groups[i].0);
                if b.x < a.x && a.bottom().min(b.bottom()) - a.y.max(b.y) > a.h.min(b.h) / 2.0 {
                    groups.swap(i - 1, i)
                }
            }
        }
        let first = groups.iter().map(|g| g.0.y).fold(f32::MAX, f32::min);
        let low = |r: &HashMap<Id, Rect>| laid.iter().filter_map(|k| r.get(k)).map(|r| r.bottom()).reduce(f32::max);
        let mut y = low(&self.boxes).unwrap_or(home.y) + first - low(was).unwrap_or_else(|| was[&id].y);
        y = y.clamp(home.y + 16.0, low(&self.boxes).unwrap_or(home.y) + 2.0 * edge);
        for (all, kids) in groups {
            // A picture gets smaller, words take more lines.
            let k = if kids.iter().any(|k| has_words(self.d, *k)) { 1.0 } else { (room / all.w).min(1.0) };
            let mut end = y;
            for id in kids {
                let (from, now) = (was[&id], self.boxes.get(&id).copied().unwrap_or(was[&id]));
                let (w, h) = (now.w * k, now.h * k);
                let x = home.x + edge + ((from.x - all.x) * k).min(room - w).max(0.0);
                let top = y + (from.y - all.y) * k;
                // It gets smaller from its middle.
                let (x, top_left) = (x + (w - now.w) / 2.0 - home.x, top + (h - now.h) / 2.0 - home.y);
                let turned = self.d.look(id, "transform").into_owned();
                self.d.set_styles(id, &[("left", value::to_px(x.round()).as_str()), ("top", &value::to_px(top_left.round())), ("right", ""), ("bottom", "")]);
                if k < 1.0 {
                    let small = format!("scale({:.3})", k);
                    self.d.set_style(id, "transform", &if matches!(&*turned, "" | "none") { small } else { format!("{turned} {small}") })
                }
                end = end.max(top + h)
            }
            y = end + edge
        }
        if y > home.bottom() || value::px(&Said::of(self.d).get(id, "height")).is_some_and(|h| h > 0.0) {
            self.d.set_style(id, "height", &value::to_px((y - home.y).ceil()))
        }
        self.boxes = seen(self.d, self.screen, load)
    }
    /// The screen is as high as what it lays out.
    fn height(&mut self) {
        let s = Said::of(self.d);
        let Some(r) = self.boxes.get(&self.screen).copied() else { return };
        if value::px(&s.get(self.screen, "height")).is_none() {
            return;
        }
        // An agent's screen is often a plain block: what it holds is in line all the same.
        let is_placed = |k: &Id| matches!(&*s.get(*k, "position"), "absolute" | "fixed") || self.d.has_attr(*k, name::HIDDEN);
        let low = self.d.layers(self.screen).filter(|k| !is_placed(k)).filter_map(|k| self.boxes.get(&k)).map(|r| r.bottom()).fold(0.0, f32::max) + flow::padding(s, self.screen)[2];
        if low > r.bottom() + 1.0 {
            let h = (low - r.y).ceil();
            self.d.set_style(self.screen, "height", &value::to_px(h));
            self.boxes.insert(self.screen, Rect { h, ..r });
        }
    }
}

impl Editor {
    /// Adds versions that were fitted aside, in one step, where there is room for them. Gives them; none
    /// when the artboard is gone.
    pub fn add_versions(&mut self, s: &impl Sight, f: &Fitted) -> Vec<Id> {
        let Some(first) = self.doc.by_kalka_id(&f.first).filter(|i| self.doc.is_artboard(*i)) else { return vec![] };
        let mut made: Vec<(Id, f32, f32)> = vec![];
        self.doc.begin("Add tablet and phone versions");
        for v in &f.versions {
            let named = format!("{} {}", self.doc.layer_name(first), v.device.name());
            let Some(new) = add_screen(&mut self.doc, first, v.device.width(), &named) else { continue };
            made.push((new, v.device.width(), v.height));
            let by: HashMap<String, Id> = self.doc.walk(new).filter_map(|k| Some((source_id(&self.doc, k)?, k))).collect();
            for (id, css) in &v.looks {
                if let Some(k) = by.get(id) {
                    let css: Vec<(&str, &str)> = css.iter().map(|c| (c.0.as_str(), c.1.as_str())).collect();
                    self.doc.set_styles(*k, &css)
                }
            }
            for k in v.hidden.iter().filter_map(|id| by.get(id)) {
                self.doc.set_attr(*k, name::HIDDEN, "")
            }
        }
        self.place_versions(s, first, &made);
        self.doc.commit();
        made.into_iter().map(|m| m.0).collect()
    }
    /// In a row, in the first place that is free: right of the artboard, else under it, else under all
    /// that is there. Where screens are side by side, under comes first: each group reads the same way.
    fn place_versions(&mut self, s: &impl Sight, first: Id, made: &[(Id, f32, f32)]) {
        let boards: Vec<(Id, Rect)> = s.boards().into_iter().filter(|b| !made.iter().any(|m| m.0 == b.0)).collect();
        let Some(one) = boards.iter().find(|b| b.0 == first).map(|b| b.1) else { return };
        let w = made.iter().map(|m| m.1 + APART).sum::<f32>() - APART;
        let h = made.iter().map(|m| m.2).fold(0.0, f32::max);
        let group = screens(&self.doc, first);
        let right = boards.iter().filter(|b| group.contains(&b.0)).map(|b| b.1.right()).fold(one.right(), f32::max);
        let low = boards.iter().map(|b| b.1).filter(|r| r.x < one.x + w && one.x < r.right()).map(|r| r.bottom()).fold(one.bottom(), f32::max);
        let mates = boards.iter().any(|b| !group.contains(&b.0) && b.1.y < one.bottom() && one.y < b.1.bottom());
        let (beside, under) = ((right + APART, one.y), (one.x, one.bottom() + APART));
        let spots = if mates { [under, beside] } else { [beside, under] };
        let is_free = |p: &(f32, f32)| {
            let r = Rect::new(p.0 - APART / 2.0, p.1 - APART / 2.0, w + APART, h + APART);
            !boards.iter().any(|b| b.1.touches(&r))
        };
        let (mut x, y) = spots.into_iter().find(is_free).unwrap_or((one.x, low + APART));
        for (id, w, _) in made {
            self.doc.set_place(*id, x, y);
            x += w + APART
        }
    }
}
