// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Under the picked picture, what can be done to it without leaving the canvas. What to erase or to change is
//! painted on the picture itself, where it is.
use super::Pop;
use super::bits::*;
use super::crop::{Place, covering, share};
use super::seen::Seen;
use super::seen::Places;
use super::write::{Act, List, Pen, Spot};
use crate::draw::retouch::{Ask, Offer, ask, is_busy, offer};
use crate::words::say;
use crate::{Kalka, t};
use image::ImageEncoder;
use kalka_doc::{Id, name};
use kalka_edit::{Frame, Sight};
use kalka_gfx::Gpu;
use kalka_style::{Kind, Rules, Scale};
use kalka_ui::theme::*;
use kalka_ui::{Act as Hand, Button, Cursor, Enter, Field, Float, Icon, Ink, Item, Key, Mods, Painter, Pointer, Rect, bx, txt};
use kalka_vector::pt;

/// A picture that a layer shows over its other paints.
#[derive(Clone, PartialEq, Debug)]
pub struct Picture {
    pub id: Id,
    pub spot: Spot,
    /// As the document says it, `../assets/images/….png`.
    pub address: String,
    pub size: (u32, u32),
}

/// What is painted on a picture, in its own pixels.
#[derive(Clone, Default, PartialEq, Debug)]
pub struct Area {
    size: (u32, u32),
    strokes: Vec<Stroke>,
}
#[derive(Clone, PartialEq, Debug)]
struct Stroke {
    wide: f32,
    points: Vec<(f32, f32)>,
}
impl Area {
    /// A grey PNG as large as the picture, white where it is painted. Slow: not on the window's thread.
    pub fn mask(&self) -> Vec<u8> {
        let (w, h) = self.size;
        let mut all = vec![0; w as usize * h as usize];
        for s in &self.strokes {
            brush(&mut all, (w, h), s.wide, &s.points)
        }
        let mut out = vec![];
        // Written in memory, it only fails for a picture of no size, that has no mask.
        image::codecs::png::PngEncoder::new(&mut out).write_image(&all, w, h, image::ExtendedColorType::L8).ok();
        out
    }
}
/// A round brush along a line of points. Where it goes twice is no stronger.
fn brush(all: &mut [u8], (w, h): (u32, u32), wide: f32, points: &[(f32, f32)]) {
    let r = (wide / 2.0).max(0.5);
    let again = [points, points].concat();
    let ways: &[(f32, f32)] = if points.len() == 1 { &again } else { points };
    for p in ways.windows(2) {
        let (a, b) = (p[0], p[1]);
        let (dx, dy) = (b.0 - a.0, b.1 - a.1);
        let long = (dx * dx + dy * dy).max(1e-9);
        let from = |v: f32, most: u32| (v - r - 1.0).clamp(0.0, most as f32) as usize;
        let to = |v: f32, most: u32| (v + r + 2.0).clamp(0.0, most as f32) as usize;
        for y in from(a.1.min(b.1), h)..to(a.1.max(b.1), h) {
            for x in from(a.0.min(b.0), w)..to(a.0.max(b.0), w) {
                let (px, py) = (x as f32 + 0.5 - a.0, y as f32 + 0.5 - a.1);
                let along = ((px * dx + py * dy) / long).clamp(0.0, 1.0);
                let far = (px - along * dx).hypot(py - along * dy);
                let v = ((r - far + 0.5).clamp(0.0, 1.0) * 255.0) as u8;
                let at = &mut all[y * w as usize + x];
                *at = v.max(*at)
            }
        }
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    Cut,
    Larger(u8),
    From,
    Paint,
    /// How wide the brush is, in points on the canvas.
    Brush(f32),
    Undo,
    Type(String),
    Go,
    Stop,
}

#[derive(Default)]
pub struct State {
    /// The picture of the selection, and the document it is in.
    of: Option<(u64, Picture)>,
    /// How many pixels each picture has, for those that were picked. `None` for one that cannot be read.
    sizes: std::collections::HashMap<String, Option<(u32, u32)>>,
    /// What is painted and asked. It stays until the picture is another, to be tried again.
    paint: Option<Paint>,
    wide: Option<f32>,
}
struct Paint {
    doc: u64,
    of: Picture,
    area: Area,
    words: String,
    open: bool,
    held: bool,
    /// What is painted as the card has it, where it was drawn, and what it was drawn for.
    shown: Option<(kalka_gfx::Picture, Rect, Look)>,
}
/// Where the picture is in the view, and how much is painted on it.
#[derive(Clone, PartialEq)]
struct Look(Frame, (f32, f32, f32), usize, usize);

/// How wide the brush can be on the canvas, in points, and the dot that stands for it. Closer or further, the
/// same one paints a smaller or a larger part.
const BRUSHES: [(f32, f32); 3] = [(18.0, 5.0), (48.0, 9.0), (110.0, 14.0)];

impl Kalka {
    /// The picture the picked layer shows on top of its paints. Its size is read on another thread.
    pub(super) fn follow_retouch(&mut self) {
        let t = &self.tabs[self.tab];
        let found = || {
            let (&[id], s) = (t.edit.picked(), self.design.reader.seen.as_ref()?) else { return None };
            // The picture of an object is drawn again whenever it is turned: nothing done to it would stay.
            if [name::KALKA_SOLID, name::KALKA_LOTTIE].iter().any(|n| !t.edit.doc.attr(id, *n).is_empty()) {
                return None;
            }
            let fills = s.fills.as_ref()?;
            let i = fills.iter().rposition(|f| f.shown)?;
            let f = &fills[i];
            let holds = f.kind == Kind::Image && !s.is_text() && !t.edit.is_locked(id) && t.files.has(f.image.trim_start_matches("../"));
            holds.then(|| (id, Spot::new(List::Fills, i), f.image.clone()))
        };
        let found = found();
        let doc = t.care.id;
        let d = &mut self.design.retouch;
        d.of = None;
        if let Some((id, spot, address)) = found {
            match d.sizes.get(&address) {
                Some(size) => d.of = size.map(|size| (doc, Picture { id, spot, address, size })),
                None => self.measure_picture(&address),
            }
        }
        let d = &mut self.design.retouch;
        if let Some(p) = d.paint.as_mut().filter(|p| p.open && d.of.as_ref().is_none_or(|o| (o.0, &o.1) != (p.doc, &p.of))) {
            (p.open, p.held) = (false, false)
        }
    }
    pub(super) fn picture_measured(&mut self, address: String, size: Option<(u32, u32)>) {
        self.design.retouch.sizes.insert(address, size);
        self.follow_retouch()
    }
    /// Before each frame: gives the card what is painted, as it is seen.
    pub(crate) fn give_paint(&mut self, gpu: &mut Gpu) {
        let look = painted(self).map(|(p, f, _)| {
            let c = &self.now().edit.camera;
            Look(f, (c.x, c.y, c.zoom), p.area.strokes.len(), p.area.strokes.last().map_or(0, |s| s.points.len()))
        });
        let Some(p) = &self.design.retouch.paint else { return };
        if p.shown.as_ref().map(|s| &s.2) == look.as_ref() {
            return;
        }
        let made = look.and_then(|l| Some((overlay(self)?, l)));
        let Some(p) = &mut self.design.retouch.paint else { return };
        if let Some(s) = p.shown.take() {
            gpu.free(s.0)
        }
        if let Some(((pixels, (w, h), at), l)) = made
            && let Some(card) = gpu.add(w, h, &pixels)
        {
            p.shown = Some((card, at, l))
        }
    }
}

/// What is being painted, the layer, and where its picture is.
fn painted(k: &Kalka) -> Option<(&Paint, Frame, Place)> {
    let p = k.design.retouch.paint.as_ref().filter(|p| p.open && p.doc == k.now().care.id)?;
    let f = k.now().canvas.as_ref()?.frame_of(&k.now().edit.doc, p.of.id)?;
    let fill = k.design.reader.seen.as_ref()?.paint(p.of.spot)?;
    let (picture, layer) = ((p.of.size.0 as f32, p.of.size.1 as f32), (f.r.w.max(0.01), f.r.h.max(0.01)));
    let place = match fill.scale {
        Scale::Crop => fill.crop().unwrap_or_else(|| covering(picture, layer)),
        Scale::Fill => covering(picture, layer),
        Scale::Fit => {
            let k = (layer.0 / picture.0).min(layer.1 / picture.1);
            let (w, h) = (picture.0 * k / layer.0, picture.1 * k / layer.1);
            [(1.0 - w) / 2.0, (1.0 - h) / 2.0, w, h]
        }
        // The first one: the others are the same.
        Scale::Tile => [0.0, 0.0, picture.0 / layer.0, picture.1 / layer.1],
    };
    Some((p, f, place))
}
/// Points of the view for one pixel of the picture.
fn scale(k: &Kalka, p: &Paint, f: &Frame, place: &Place) -> f32 {
    place[2] * f.r.w * k.now().edit.camera.zoom / p.of.size.0.max(1) as f32
}
/// A point of the view on the picture, in its pixels; `None` outside of what the layer shows of it.
fn on_picture(k: &Kalka, (x, y): (f32, f32)) -> Option<((f32, f32), bool)> {
    let (p, f, [px, py, pw, ph]) = painted(k)?;
    let at = k.now().edit.camera.to_canvas(x, y);
    let s = share(&f, pt(at.0, at.1))?;
    let (sx, sy) = (s.x as f32, s.y as f32);
    let (u, v) = ((sx - px) / pw, (sy - py) / ph);
    let inside = [sx, sy, u, v].iter().all(|n| (0.0..=1.0).contains(n));
    Some(((u * p.of.size.0 as f32, v * p.of.size.1 as f32), inside))
}
/// What is painted, in the colour of the app, over the part of the view the layer takes. Drawn flat and
/// then let through, so that a brush that goes back over its way does not darken it.
#[allow(clippy::type_complexity)]
fn overlay(k: &Kalka) -> Option<(Vec<u8>, (u32, u32), Rect)> {
    let (p, f, place) = painted(k)?;
    if p.area.strokes.is_empty() {
        return None;
    }
    let camera = &k.now().edit.camera;
    // Half of the points is enough for a large one: it is only a veil.
    let at = camera.rect_to_view(f.cover()).cut(&Rect::new(0.0, 0.0, 4000.0, 3000.0));
    let less = if at.w * at.h > 400_000.0 { 0.5 } else { 1.0 };
    let (w, h) = ((at.w * less).ceil() as u32, (at.h * less).ceil() as u32);
    if at.is_empty() {
        return None;
    }
    let size = (p.of.size.0.max(1) as f32, p.of.size.1.max(1) as f32);
    let mut veil = vec![0; w as usize * h as usize];
    for s in &p.area.strokes {
        let to = |q: &(f32, f32)| {
            let c = f.at(place[0] + q.0 / size.0 * place[2], place[1] + q.1 / size.1 * place[3]);
            let (x, y) = camera.to_view(c.x as f32, c.y as f32);
            ((x - at.x) * less, (y - at.y) * less)
        };
        let points: Vec<_> = s.points.iter().map(to).collect();
        brush(&mut veil, (w, h), s.wide * scale(k, p, &f, &place) * less, &points)
    }
    let ink = ACCENT.of(false).0.to_be_bytes();
    let mut out = vec![0; veil.len() * 4];
    for (i, v) in veil.iter().enumerate().filter(|v| *v.1 > 0) {
        let (x, y) = ((i as u32 % w) as f32 + 0.5, (i as u32 / w) as f32 + 0.5);
        if on_picture(k, (at.x + x / less, at.y + y / less)).is_some_and(|p| p.1) {
            out[i * 4..i * 4 + 4].copy_from_slice(&[ink[0], ink[1], ink[2], *v])
        }
    }
    Some((out, (w, h), at))
}

pub(crate) fn is_open(k: &Kalka) -> bool {
    painted(k).is_some()
}
fn wide(k: &Kalka) -> f32 {
    k.design.retouch.wide.unwrap_or(BRUSHES[1].0)
}

/// What the pointer does while a picture is painted on. `false` leaves it to the canvas.
pub fn pointer(k: &mut Kalka, p: &Pointer) -> bool {
    let Some((now, f, place)) = painted(k) else { return false };
    let held = now.held;
    let size = scale(k, now, &f, &place).max(1e-6);
    let at = on_picture(k, (p.x, p.y));
    let brush = wide(k) / size;
    let Some(paint) = &mut k.design.retouch.paint else { return false };
    match p.act {
        Hand::Down if p.button == Button::Left => {
            if let Some((q, true)) = at {
                paint.held = true;
                paint.area.strokes.push(Stroke { wide: brush, points: vec![q] })
            } else {
                // A press beside the picture leaves it. What is painted is there again when it is opened again.
                paint.open = false
            }
            true
        }
        Hand::Drag | Hand::Up if held => {
            if let (Some((q, _)), Some(s)) = (at, paint.area.strokes.last_mut())
                && s.points.last().is_none_or(|l| (l.0 - q.0).hypot(l.1 - q.1) >= s.wide / 10.0)
            {
                s.points.push(q)
            }
            paint.held = p.act != Hand::Up;
            true
        }
        Hand::Hover => true,
        _ => false,
    }
}
/// Keys that are for what is painted. `true` when it was one.
pub fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    let is = is_open(k) && mods == Mods::NONE;
    match key {
        Key::Esc if is => update(k, Msg::Stop),
        Key::Enter if is => update(k, Msg::Go),
        // The layer stays under what is painted on it.
        Key::Left | Key::Right | Key::Up | Key::Down => return is_open(k),
        _ => return false,
    }
    true
}
/// Takes back the last stroke rather than the last change of the document.
pub(crate) fn undo(k: &mut Kalka) -> bool {
    let any = has_strokes(k);
    if any {
        update(k, Msg::Undo)
    }
    any
}
pub(crate) fn has_strokes(k: &Kalka) -> bool {
    painted(k).is_some_and(|p| !p.0.area.strokes.is_empty())
}
pub fn cursor(k: &Kalka, x: f32, y: f32) -> Option<Cursor> {
    painted(k)?;
    Some(if on_picture(k, (x, y)).is_some_and(|p| p.1) { Cursor::Cross } else { Cursor::Arrow })
}
/// Draws what is painted, and the brush under the pointer. `false` when nothing is.
pub fn draw(k: &Kalka, p: &mut Painter, r: Rect, at: Option<(f32, f32)>) -> bool {
    let Some((now, f, _)) = painted(k) else { return false };
    if let Some((card, spot, _)) = &now.shown {
        p.scene.image(spot.moved(r.x, r.y), *card, 0.0, 0.5)
    }
    let e = &k.now().edit;
    let c = f.corners().map(|c| crate::stage::seen(e, r, c));
    for i in 0..4 {
        p.line(c[i], c[(i + 1) % 4], 1.0, ACCENT)
    }
    if let Some((x, y)) = at.filter(|at| now.held || on_picture(k, *at).is_some_and(|p| p.1)) {
        let w = wide(k);
        let ring = Rect::new(r.x + x - w / 2.0, r.y + y - w / 2.0, w, w);
        // Seen on a light picture and on a dark one.
        p.scene.rounded(ring.grown(1.0), [w / 2.0 + 1.0; 4], kalka_ui::Color::CLEAR, 1.0, Ink::BLACK.fade(0.5).of(false));
        p.scene.rounded(ring, [w / 2.0; 4], kalka_ui::Color::CLEAR, 1.0, Ink::WHITE.of(false))
    }
    true
}

/// The picture the bar is about: not that of a screen, which has a bar of its own.
fn about(k: &Kalka) -> Option<&Picture> {
    let e = &k.now().edit;
    let (doc, of) = k.design.retouch.of.as_ref()?;
    let is = *doc == k.now().care.id && e.picked() == [of.id] && k.has_ai();
    is.then_some(of)
}
fn cost(o: &Offer) -> String {
    say("About {0} at {1}", &[&o.price, &o.service])
}
fn on(m: Msg) -> crate::Msg {
    msg(super::Msg::Retouch(m))
}
const LARGER: [(u8, &str); 2] = [(2, "Twice as large"), (4, "Four times as large")];
/// Each way to have more pixels, with what it gives and costs.
fn larger(k: &Kalka, of: &Picture) -> Vec<(u8, &'static str, String)> {
    let one = |(by, words): (u8, &'static str)| {
        let o = offer(k, of, &Ask::Larger(by))?;
        let (w, h) = (of.size.0 * by as u32, of.size.1 * by as u32);
        Some((by, words, format!("{}. {}", say("{0} × {1} pixels", &[&w, &h]), cost(&o))))
    };
    LARGER.into_iter().filter_map(one).collect()
}

pub fn update(k: &mut Kalka, m: Msg) {
    k.pop = None;
    let doc = k.now().care.id;
    if let Msg::Cut | Msg::Larger(_) | Msg::From | Msg::Paint = &m {
        let Some(of) = about(k).cloned() else { return };
        let to = match m {
            Msg::Cut => Ask::Cut,
            Msg::Larger(by) => Ask::Larger(by),
            Msg::From => Ask::From,
            _ => {
                let d = &mut k.design.retouch;
                match d.paint.as_mut().filter(|p| p.doc == doc && p.of.address == of.address) {
                    Some(p) => (p.of, p.open) = (of, true),
                    None => {
                        let area = Area { size: of.size, strokes: vec![] };
                        // The card gives back the place of the last one before it goes.
                        let shown = d.paint.take().and_then(|p| p.shown);
                        d.paint = Some(Paint { doc, of, area, words: String::new(), open: true, held: false, shown })
                    }
                }
                return;
            }
        };
        return ask(k, of, to);
    }
    let Some(p) = k.design.retouch.paint.as_mut().filter(|p| p.open) else { return };
    match m {
        Msg::Undo => _ = p.area.strokes.pop(),
        Msg::Type(s) => p.words = s,
        Msg::Stop => (p.open, p.held) = (false, false),
        Msg::Brush(v) => k.design.retouch.wide = Some(v),
        Msg::Go if !p.area.strokes.is_empty() && !is_busy(k) => {
            let Some(p) = &mut k.design.retouch.paint else { return };
            (p.open, p.held) = (false, false);
            let (of, to) = (p.of.clone(), Ask::Change(p.area.clone(), p.words.trim().into()));
            ask(k, of, to)
        }
        _ => {}
    }
}

/// Puts what a service made in place of a picture, as one step of undo and dressed as the one before. The
/// document stayed open meanwhile: `false` when the picture is another by now, or gone.
pub fn put(k: &mut Kalka, doc: u64, of: &Picture, bytes: Vec<u8>, label: &str) -> bool {
    let Some(at) = k.tabs.iter().position(|t| t.care.id == doc) else { return false };
    let Ok((name, bytes)) = super::pictures::named(bytes) else { return false };
    let Some(size) = super::pictures::size_of(&bytes) else { return false };
    let tab = &mut k.tabs[at];
    if !tab.edit.doc.has(of.id) {
        return false;
    }
    let files = tab.files.clone();
    let address = format!("../{name}");
    let done = tab.with_sight(|e, c| {
        let rules = Rules::read(e.doc.shown_sheets());
        let places = Places::new(e, c);
        let mut seen = Seen::of_all(e, &[of.id], &rules, &places)?;
        seen.fills.iter_mut().flatten().for_each(|f| super::pictures::find(f, &files));
        if seen.paint(of.spot)?.image != of.address {
            return None;
        }
        files.add(&name, &bytes);
        // A gesture in the middle of it ends there, as a step of its own.
        e.doc.commit();
        e.doc.begin(label);
        let mut p = Pen { e, ids: vec![of.id], at: &places, rules: &rules, seen: &seen, files: &files, quick: false, copies: vec![], solids: vec![] };
        p.act(Act::Image(of.spot, address.clone(), Some((size.0 as f32, size.1 as f32))));
        let copies = p.copies;
        e.doc.commit();
        Some(copies)
    });
    let Some(Some(_)) = done else { return false };
    let d = &mut k.design.retouch;
    d.sizes.insert(address, Some(size));
    if let Some(p) = d.paint.as_mut().filter(|p| p.doc == doc && p.of.address == of.address) {
        p.area.strokes.clear();
        p.words.clear()
    }
    true
}

/// The lines of the other button, for a picture.
pub(crate) fn menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let Some(of) = about(k) else { return vec![] };
    let busy = is_busy(k);
    let mut v = vec![];
    let can = |a: &Ask| offer(k, of, a).is_some();
    if can(&Ask::Cut) {
        v.push(Item::new(t("Remove background"), on(Msg::Cut)).off(busy))
    }
    if can(&Ask::Change(Area::default(), String::new())) {
        v.push(Item::new(t("Erase or change"), on(Msg::Paint)).off(busy))
    }
    v.extend(larger(k, of).into_iter().map(|(by, words, _)| Item::new(t(words), on(Msg::Larger(by))).off(busy)));
    if can(&Ask::From) {
        v.push(Item::new(t("Start from this image"), on(Msg::From)))
    }
    v
}

const EDGE_GAP: f32 = 12.0;
/// From the layer, whose size is written under it.
const GAP: f32 = 36.0;
const PAINT_W: f32 = 400.0;

/// The bar under the picked picture, or what to paint with.
pub(crate) fn view(k: &Kalka, ui: &mut U, spot: Rect) {
    let (Some(c), e) = (&k.now().canvas, &k.now().edit) else { return };
    let paints = painted(k);
    let Some(of) = about(k).filter(|_| paints.is_some() || !e.is_busy() && e.tool.picks() && !crate::agent::here::is_open(k) && !crate::draw::is_open(k) && k.design.crop.is_none()) else { return };
    let is_screen = e.doc.is_artboard(of.id);
    if is_screen && paints.is_none() {
        return;
    }
    let Some(b) = e.bounds(c) else { return };
    let (b, sight) = (e.camera.rect_to_view(b), k.now().panes.sight(spot));
    // Off the screen, there is nothing to stand under.
    if b.cut(&Rect::new(0.0, 0.0, sight.w, sight.h)).is_empty() {
        return;
    }
    let id = ui.id_of("retouch");
    let was = ui.was_at(id).map_or((PAINT_W, 40.0), |r| (r.w, r.h));
    ui.watch(id);
    let top = EDGE_GAP + 24.0;
    let under = b.bottom() + if paints.is_some() { EDGE_GAP } else { GAP };
    let foot = crate::tool_bar::foot(k, spot);
    let y = if under + was.1 <= sight.h - foot { under } else { sight.h - foot - was.1 };
    let x = (b.x + (b.w - was.0) / 2.0).clamp(top, (sight.w - was.0 - EDGE_GAP).max(top));
    let at = Float::At(sight.x - spot.x + x, sight.y - spot.y + y.max(top));
    let sheet = bx().round(12.0).bg(PANEL).border(EDGE).shadow(2.0, 10.0, 0.22).float(at);
    match paints {
        Some((p, ..)) => _ = ui.row("retouch", sheet.w(PAINT_W.min(sight.w - top - EDGE_GAP)).mid().gap(8.0).pad(6.0), |ui| tools(k, ui, p)),
        None => {
            if [Ask::Cut, Ask::Change(Area::default(), String::new())].iter().any(|a| offer(k, of, a).is_some()) {
                ui.row("retouch", sheet.mid().gap(2.0).pad(5.0).enter(Enter::From(0.0, -8.0, 0.0)), |ui| buttons(k, ui, of));
            }
        }
    }
}
fn button<'a, 'u>(ui: &'u mut U<'a>, key: &'static str, busy: bool, m: crate::Msg) -> kalka_ui::On<'u, 'a, crate::Msg> {
    let ink = if busy { INK_OFF } else { INK_LABEL };
    let b = ui.row(key, bx().h(28.0).mid().pad_xy(10.0, 0.0).round(8.0).hover(if busy { Ink::CLEAR } else { FIELD }), |ui| {
        ui.text(t(key), txt(12.0).medium().color(ink));
    });
    if busy { b } else { b.on_click(m) }
}
fn buttons(k: &Kalka, ui: &mut U, of: &Picture) {
    let busy = is_busy(k);
    if let Some(o) = offer(k, of, &Ask::Cut) {
        button(ui, "Remove background", busy, on(Msg::Cut)).tip(cost(&o), "");
    }
    if let Some(o) = offer(k, of, &Ask::Change(Area::default(), String::new())) {
        button(ui, "Erase or change", busy, on(Msg::Paint)).tip(cost(&o), "");
    }
    let more = larger(k, of);
    if !more.is_empty() {
        let pop = crate::shell::Pop::Design(Pop::Larger);
        let open = k.pop.as_ref() == Some(&pop) && !busy;
        ui.stack("larger", bx(), |ui| {
            button(ui, "Enlarge", busy, crate::Msg::Pop(if open { None } else { Some(pop) }));
            if open {
                ui.popover("menu", Float::Under(6.0), bx().w(270.0).pad(5.0), CLOSE, |ui| {
                    ui.row("title", bx().h(26.0).mid().pad_xy(10.0, 0.0), |ui| {
                        ui.text(t("More pixels, in the same place"), txt(12.0).color(INK_FAINT));
                    });
                    for (by, words, hint) in more {
                        ui.col(words, bx().fill_w().gap(1.0).pad_xy(10.0, 6.0).round(6.0).hover(MENU_HOVER), |ui| {
                            ui.text(t(words), txt(13.0));
                            ui.text(hint, txt(12.0).color(INK_MUTED).wrap().fill());
                        })
                        .on_click(on(Msg::Larger(by)));
                    }
                });
            }
        });
    }
}
/// One line: how wide, what to put there, and go. What to do first is said by the field, while nothing is painted.
fn tools(k: &Kalka, ui: &mut U, p: &Paint) {
    let ready = !p.area.strokes.is_empty() && !is_busy(k);
    ui.row("brushes", bx().mid(), |ui| {
        for (i, (w, dot)) in BRUSHES.into_iter().enumerate() {
            let (is, b) = (w == wide(k), bx().size(26.0, 28.0).center().round(8.0));
            ui.row(("brush", i), if is { b.glides(FIELD_HOVER) } else { b }, |ui| {
                let ink = if is || ui.hot() { INK } else { INK_FAINT };
                ui.rect("dot", bx().size(dot, dot).round(dot / 2.0).bg(ink));
            })
            .on_click(on(Msg::Brush(w)))
            .tip(t("Brush size"), "");
        }
    });
    let hint = t(if p.area.strokes.is_empty() { "Paint over the image" } else { "What to put there" });
    let f = Field::new(txt(13.0).line(20.0)).hint(hint).at(bx().fill_w().h(28.0).pad_xy(4.0, 4.0));
    ui.field("f", &p.words, f).on_text(|s| on(Msg::Type(s))).on_key(Key::Enter, Mods::NONE, on(Msg::Go)).on_key(Key::Esc, Mods::NONE, on(Msg::Stop));
    if ready {
        ui.icon_button("undo", Icon::Undo, 28.0, false, on(Msg::Undo)).tip(t("Undo stroke"), "");
    }
    // With no words, it erases.
    let does = if p.words.trim().is_empty() { "Erase" } else { "Change" };
    let lit = ui.ease("ready", if ready { 1.0 } else { 0.0 }, 0.22);
    let price = offer(k, &p.of, &Ask::Change(Area::default(), String::new())).map(|o| cost(&o)).unwrap_or_default();
    ui.row("go", bx().size(28.0, 28.0).center().round(8.0).bg(PILL.toward(ACCENT, lit)).hover(if ready { ACCENT_HOVER } else { PILL }), |ui| {
        ui.icon(Icon::ArrowUp, 16.0, INK_OFF.toward(Ink::WHITE, lit));
    })
    .on_click(on(Msg::Go))
    .tip(format!("{}. {price}", t(does)), "");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mask_is_white_where_it_is_painted() {
        let a = Area { size: (100, 60), strokes: vec![Stroke { wide: 20.0, points: vec![(20.0, 30.0), (60.0, 30.0)] }, Stroke { wide: 6.0, points: vec![(90.0, 5.0)] }] };
        let m = image::load_from_memory(&a.mask()).unwrap().into_luma8();
        assert_eq!(m.dimensions(), (100, 60));
        let at = |x, y| m.get_pixel(x, y).0[0];
        assert_eq!((at(20, 30), at(40, 38), at(60, 22), at(90, 5)), (255, 255, 255, 255));
        assert_eq!((at(40, 45), at(75, 30), at(5, 30), at(90, 12)), (0, 0, 0, 0))
    }
}
