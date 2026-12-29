// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Copy, cut, paste and duplicate. What is copied is HTML: it goes to another document, or to a text
//! editor, as it is.
use crate::flow::{Sets, is_closed, is_frame, kind_of};
use crate::place::floats;
use crate::turn::{Frame, Held};
use crate::{Editor, Sight};
use kalka_doc::{Doc, Id, NONE, Name, decls, escape_text, name, px};
use kalka_gfx::Rect;
use kalka_parts::library::Luggage;
use kalka_style::props::restyle;
use kalka_vector::{Matrix, Pt, pt};
use std::collections::HashMap;

/// The room left between an artboard and its copy.
const ASIDE: f32 = 40.0;

/// Layers that were copied. The app keeps one for all its documents.
#[derive(Clone, Debug, Default)]
pub struct Clips {
    /// What the computer's clipboard was given.
    pub text: String,
    all: Vec<Clip>,
    /// The editor they come from.
    from: u64,
    /// What they need in another document.
    needs: Luggage,
}
impl Clips {
    /// Whether the computer's clipboard still holds these.
    pub fn is(&self, text: &str) -> bool {
        // A clipboard changes the ends of lines on some systems.
        let same = |a: &str, b: &str| a.split_whitespace().eq(b.split_whitespace());
        !self.all.is_empty() && (text.is_empty() || text == self.text || text.len().abs_diff(self.text.len()) < 1 + self.text.len() / 8 && same(text, &self.text))
    }
    /// The files that a document lacks to show these: none for the one they come from.
    pub fn files_for(&self, e: &Editor) -> &[String] {
        if self.from == e.serial { &[] } else { &self.needs.files }
    }
    /// The same, with other names for some of those files.
    pub fn with_files(&self, names: &HashMap<String, String>) -> Clips {
        let mut new = self.clone();
        new.needs.call(names);
        for c in &mut new.all {
            for (old, now) in names {
                c.html = c.html.replace(old.as_str(), now)
            }
        }
        new
    }
}
#[derive(Clone, Debug)]
struct Clip {
    html: String,
    frame: Frame,
    up: Matrix,
    parent: Id,
    /// From the corner of what holds it.
    at: (f32, f32),
    board: bool,
    /// It is a component, not one of the variants of a set.
    main: bool,
    /// The component of this document that it is a copy of.
    same: Option<Id>,
    floats: bool,
    /// Its size, when the frame it is taken from gave it.
    own: Sets,
}

/// Where a paste goes.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum PasteTo {
    /// In the frame selected, beside the selection, or where it was copied.
    Usual,
    /// At a point of the canvas, in the frame that is there.
    Point(f32, f32),
    /// Around a point of the canvas, in the frame that is there.
    Around(f32, f32),
    /// On the selection, which stays.
    Over,
    /// In the place of each layer selected.
    Replace,
}

/// A layer's look without its place, its size and its layout.
#[derive(Clone, Debug, Default)]
pub struct Look {
    css: Vec<(String, String)>,
    class: String,
    words: bool,
}

/// What is about where a layer is and how large, not how it looks.
fn is_look(n: &str) -> bool {
    let place = ["position", "left", "top", "right", "bottom", "inset", "width", "height", "min-width", "max-width", "min-height", "max-height", "transform", "rotate", "display", "order", "aspect-ratio"];
    !place.contains(&n) && !["flex", "grid", "align", "justify", "margin", "padding", "gap", "row-gap", "column-gap"].iter().any(|p| n.starts_with(p))
}
fn is_of_words(n: &str) -> bool {
    n == "color" || n == "line-height" || ["font", "text", "letter-", "word-"].iter().any(|p| n.starts_with(p))
}
fn is_shape(d: &Doc, id: Id) -> bool {
    matches!(kind_of(d, id), "rectangle" | "ellipse") && d.node(id).tag() == "div"
}
/// Gives a layer a look. What only words have goes to words.
fn dress(d: &mut Doc, id: Id, look: &Look) {
    let alike = d.is_text_layer(id) == look.words;
    let gone = decls(d.attr(id, name::STYLE)).filter(|d| is_look(d.0) && (alike || !is_of_words(d.0))).map(|d| (d.0.to_string(), String::new()));
    let mut css: Vec<(String, String)> = gone.filter(|d| !look.css.iter().any(|l| l.0 == d.0)).collect();
    css.extend(look.css.iter().filter(|d| alike || !is_of_words(&d.0)).cloned());
    let css: Vec<(&str, &str)> = css.iter().map(|d| (d.0.as_str(), d.1.as_str())).collect();
    restyle(d, id, &css);
    if alike && !look.class.is_empty() {
        d.set_attr(id, name::CLASS, &look.class)
    }
}

impl Editor {
    pub fn copy(&self, s: &impl Sight) -> Option<Clips> {
        let held = self.hold_all(s);
        let roots: Vec<Id> = held.iter().map(|h| h.id).collect();
        let all: Vec<Clip> = held
            .into_iter()
            .map(|h| {
                let up = self.doc.parent(h.id).filter(|p| self.doc.is_layer(*p)).and_then(|p| s.frame_of(&self.doc, p)).map_or((0.0, 0.0), |f| (f.r.x, f.r.y));
                Clip {
                    html: self.doc.outer_html(h.id),
                    frame: h.frame,
                    up: h.up,
                    parent: self.doc.parent(h.id).unwrap_or(NONE),
                    at: (h.frame.r.x - up.0, h.frame.r.y - up.1),
                    board: self.doc.is_artboard(h.id),
                    main: is_main(&self.doc, h.id),
                    same: None,
                    floats: floats(&self.doc, h.id),
                    own: self.own_size(h.id, &h.frame.r),
                }
            })
            .collect();
        let html: Vec<String> = all.iter().map(|c| c.html.clone()).collect();
        let needs = kalka_parts::library::pack(&self.doc, &roots, &html);
        (!all.is_empty()).then_some(Clips { text: html.join("\n"), all, from: self.serial, needs })
    }

    /// Pastes what the clipboard holds now: what the app copied, any HTML, or words.
    pub fn paste(&mut self, s: &impl Sight, clips: &Clips, text: &str, to: PasteTo) -> bool {
        if clips.is(text) {
            let ours = clips.from == self.serial;
            let mut all = clips.all.clone();
            let mut done = false;
            self.step("Paste", |e| {
                if ours {
                    for c in all.iter_mut().filter(|c| c.main) {
                        // What a component's copy stands for is there: it follows it.
                        c.same = c.html.split_once("data-kalka-id=\"").and_then(|r| e.doc.by_kalka_id(r.1.split('"').next()?))
                    }
                } else {
                    let html: Vec<&str> = clips.all.iter().map(|c| c.html.as_str()).collect();
                    for (c, a) in all.iter_mut().zip(clips.needs.unpack(&mut e.doc, &html)) {
                        (c.html, c.same, c.parent) = (a.html, a.same.filter(|_| c.main), NONE)
                    }
                }
                done = e.put_down(s, &all, ours, to)
            });
            return done;
        }
        let text = text.trim();
        if text.is_empty() {
            return false;
        }
        let html = if text.starts_with('<') {
            text.to_string()
        } else {
            let mut words = String::new();
            escape_text(&mut words, text);
            format!("<div data-kalka-type=\"text\" style=\"font-family: Inter; font-size: 16px; color: #000000; white-space: pre\">{words}</div>")
        };
        // Only to know how large each says it is.
        let read = self.doc.read_layers(&html);
        let mut x = 0.0;
        let all: Vec<Clip> = read
            .into_iter()
            .map(|id| {
                let drawn = self.doc.node(id).tag_name() == name::SVG;
                let of_drawing = if drawn { drawing_size(&self.doc, id) } else { None };
                let long = |n: &str, or: f32| px(&self.doc.look(id, n)).unwrap_or(or);
                let r = Rect::new(x, 0.0, long("width", of_drawing.map_or(100.0, |s| s.0)), long("height", of_drawing.map_or(40.0, |s| s.1)));
                x += r.w + ASIDE;
                if drawn && !self.doc.has_attr(id, name::KALKA_NAME) {
                    // What it is called in the app it comes from.
                    let title = self.doc.children(id).find(|k| self.doc.node(*k).tag() == "title").map(|k| self.doc.text_of(k)).unwrap_or_default();
                    if !title.trim().is_empty() {
                        self.doc.set_attr(id, name::KALKA_NAME, title.trim())
                    }
                }
                // It stood nowhere: a paste puts it in the middle.
                Clip { html: self.doc.outer_html(id), frame: Frame::new(r, Matrix::SAME), up: Matrix::SAME, parent: NONE, at: (r.x - 1e6, r.y), board: false, main: false, same: None, floats: true, own: vec![] }
            })
            .collect();
        !all.is_empty() && self.put_down(s, &all, false, to)
    }

    /// Puts down layers that come from another app, each where it stood beside the others. `frames` says that all can be
    /// artboards: they are, unless something selected takes them.
    pub fn paste_layers(&mut self, s: &impl Sight, all: &[(&str, Rect)], frames: bool, to: PasteTo) -> bool {
        let board = frames && self.picked.is_empty();
        let clip = |(html, r): &(&str, Rect)| Clip { html: html.to_string(), frame: Frame::new(*r, Matrix::SAME), up: Matrix::SAME, parent: NONE, at: (r.x, r.y), board, main: false, same: None, floats: true, own: vec![] };
        let all: Vec<Clip> = all.iter().map(clip).collect();
        !all.is_empty() && self.put_down(s, &all, false, to)
    }

    /// Puts new layers side by side, each with its size: around a point, or where a paste goes.
    pub fn place(&mut self, s: &impl Sight, all: &[(&str, f32, f32)], at: Option<(f32, f32)>) -> bool {
        let mut x = 0.0;
        let all: Vec<Clip> = all
            .iter()
            .map(|(html, w, h)| {
                let r = Rect::new(x, 0.0, *w, *h);
                x += w + 20.0;
                Clip { html: html.to_string(), frame: Frame::new(r, Matrix::SAME), up: Matrix::SAME, parent: NONE, at: (r.x, r.y), board: false, main: false, same: None, floats: true, own: vec![] }
            })
            .collect();
        let own = !self.doc.is_editing();
        if own {
            self.doc.begin("Place files")
        }
        let done = !all.is_empty() && self.put_down(s, &all, false, at.map_or(PasteTo::Usual, |(x, y)| PasteTo::Around(x, y)));
        // A drawing can carry what runs in a page: nothing here needs it. The document keeps it as it was written.
        let new: Vec<Id> = self.picked().iter().filter(|_| done).flat_map(|i| self.doc.walk(*i)).collect();
        for i in new {
            if !self.doc.has(i) {
                continue;
            }
            if self.doc.node(i).tag() == "script" || self.doc.node(i).kind() == kalka_doc::Kind::Raw && self.doc.node(i).text().to_ascii_lowercase().contains("<script") {
                self.doc.remove(i);
                continue;
            }
            let runs: Vec<_> = self.doc.node(i).attrs().iter().map(|a| a.name).filter(|n| n.text().starts_with("on")).collect();
            for n in runs {
                self.doc.remove_attr(i, n)
            }
        }
        if own {
            self.doc.commit()
        }
        done
    }

    fn put_down(&mut self, s: &impl Sight, all: &[Clip], ours: bool, to: PasteTo) -> bool {
        let picked = self.hold_all(s);
        let mut made = vec![];
        self.step("Paste", |e| {
            if to == PasteTo::Replace {
                for h in &picked {
                    let Some(parent) = e.doc.parent(h.id).filter(|p| !is_closed(&e.doc, *p) && !e.is_locked(h.id)) else { continue };
                    let next = e.doc.next(h.id).unwrap_or(NONE);
                    let from = h.frame.at(0.0, 0.0) - all[0].frame.at(0.0, 0.0);
                    let new = e.bring(s, all, parent, next, from, !floats(&e.doc, h.id));
                    if !new.is_empty() {
                        e.doc.remove(h.id);
                        made.extend(new);
                        e.refit(s, parent)
                    }
                }
                return;
            }
            let Some(cover) = all.iter().map(|c| c.frame.cover()).reduce(|a, b| a.around(&b)) else { return };
            let corner = pt(cover.x, cover.y);
            let (parent, by) = match to {
                PasteTo::Point(x, y) => {
                    let under = e.frame_under(s, (x, y)).filter(|_| !all.iter().any(|c| c.board));
                    (under.unwrap_or(e.body()), pt(x, y) - corner)
                }
                PasteTo::Around(x, y) => {
                    let mid = cover.center();
                    (e.frame_under(s, (x, y)).unwrap_or(e.body()), pt(x, y) - pt(mid.0, mid.1))
                }
                PasteTo::Over if !picked.is_empty() => {
                    let on = picked.iter().map(|h| h.frame.cover()).reduce(|a, b| a.around(&b)).unwrap_or_default();
                    (e.beside(picked[picked.len() - 1].id), pt(on.x, on.y) - corner)
                }
                _ => {
                    let parent = e.where_to(s, all, ours);
                    (parent, e.how_far(s, all, &cover, parent) - corner)
                }
            };
            // After the last one selected there.
            let next = picked.iter().rev().find(|h| e.doc.parent(h.id) == Some(parent)).and_then(|h| e.doc.next(h.id)).unwrap_or(NONE);
            let laid = !matches!(to, PasteTo::Over) && !all.iter().any(|c| c.floats && c.parent == parent);
            // Let go at a point of a plain block, whose text only flows, it stays at that point.
            let loose = matches!(to, PasteTo::Around(..)) && !matches!(e.doc.look(parent, "display").trim(), "flex" | "inline-flex" | "grid" | "inline-grid");
            let laid = laid && !loose;
            made = e.bring(s, all, parent, next, by, laid);
            e.refit(s, parent)
        });
        let done = !made.is_empty();
        if done {
            self.pick(made)
        }
        done
    }

    /// Makes the layers of some clips in a parent, moved from where they were copied. `laid` lets their
    /// parent lay them out, if it does.
    fn bring(&mut self, s: &impl Sight, all: &[Clip], parent: Id, before: Id, by: Pt, laid: bool) -> Vec<Id> {
        let mut made = vec![];
        for c in all {
            for id in self.doc.read_layers(&c.html) {
                let id = c.same.map_or(id, |m| copy_of(&mut self.doc, m, id));
                let h = Held { id, frame: c.frame, up: c.up };
                // One that comes back where its frame gave it its size gets it again.
                let own = if parent == c.parent && laid { vec![] } else { c.own.clone() };
                if self.adopt(s, &h, parent, before, c.frame.center() + by, !laid) {
                    restyle(&mut self.doc, id, &own);
                    made.push(id)
                }
            }
        }
        made
    }

    /// The nearest parent of a layer that something can be put in.
    fn beside(&self, id: Id) -> Id {
        let mut up = self.doc.parent(id);
        while let Some(p) = up.filter(|p| self.doc.is_layer(*p) && !is_frame(&self.doc, *p)) {
            up = self.doc.parent(p)
        }
        up.unwrap_or(self.body())
    }
    fn where_to(&self, s: &impl Sight, all: &[Clip], ours: bool) -> Id {
        let d = &self.doc;
        if all.iter().any(|c| c.board) {
            return self.body();
        }
        if let Some(last) = self.in_order().last() {
            // A frame just copied is not where its copy goes.
            let itself = ours && all.len() == self.picked.len() && d.outer_html(*last) == all[all.len() - 1].html;
            return if self.picked.len() == 1 && !itself && is_frame(d, *last) && kind_of(d, *last) != "group" { *last } else { self.beside(*last) };
        }
        let from = all[0].parent;
        if ours && d.has(from) && (from == self.body() || d.page_of(from) == Some(self.page) && is_frame(d, from)) {
            return from;
        }
        let mid = self.middle();
        self.frame_under(s, mid).unwrap_or(self.body())
    }
    /// The middle of the view, on the canvas.
    fn middle(&self) -> (f32, f32) {
        self.camera.to_canvas(self.view.0 / 2.0, self.view.1 / 2.0)
    }
    /// The corner of what is pasted: where it was in its frame when it shows there, else the middle.
    fn how_far(&self, s: &impl Sight, all: &[Clip], cover: &Rect, parent: Id) -> Pt {
        let Some(f) = s.frame_of(&self.doc, parent).filter(|_| self.doc.is_layer(parent)) else {
            let (w, h) = (self.view.0 / self.camera.zoom, self.view.1 / self.camera.zoom);
            let seen = Rect::new(self.camera.x, self.camera.y, w, h);
            let mut r = *cover;
            if !seen.touches(&r) || !all.iter().any(|c| c.board) {
                let m = self.middle();
                (r.x, r.y) = ((m.0 - r.w / 2.0).round(), (m.1 - r.h / 2.0).round())
            }
            return pt(if all.iter().any(|c| c.board) { free_right(s, &r) } else { r.x }, r.y);
        };
        let (x, y) = all.iter().fold((f32::MAX, f32::MAX), |a, c| (a.0.min(c.at.0), a.1.min(c.at.1)));
        if x >= 0.0 && y >= 0.0 && x + cover.w <= f.r.w + 0.5 && y + cover.h <= f.r.h + 0.5 {
            return f.on(pt(f.r.x + x, f.r.y + y));
        }
        let c = f.center();
        pt(c.x - f64::from(cover.w) / 2.0, c.y - f64::from(cover.h) / 2.0)
    }

    pub fn cut(&mut self, s: &impl Sight) -> Option<Clips> {
        let c = self.copy(s)?;
        self.doc.begin("Cut");
        self.delete(s);
        self.doc.commit();
        Some(c)
    }

    // ---- looks

    pub fn copy_look(&self) -> Option<Look> {
        let id = *self.picked.first()?;
        let css = decls(self.doc.attr(id, name::STYLE)).filter(|d| is_look(d.0)).map(|d| (d.0.into(), d.1.into())).collect();
        Some(Look { css, class: self.doc.attr(id, name::CLASS).into(), words: self.doc.is_text_layer(id) })
    }
    /// Gives the selection a look. What only words have goes to words.
    pub fn paste_look(&mut self, look: &Look) {
        let all = self.in_order();
        self.step("Paste properties", |e| {
            for id in all.into_iter().filter(|i| !e.is_locked(*i)).collect::<Vec<_>>() {
                dress(&mut e.doc, id, look)
            }
        })
    }
    /// A text, or a rectangle or an ellipse: what `draw` makes with a look of its own.
    pub fn can_keep_look(&self) -> bool {
        self.one().is_some_and(|i| self.doc.is_text_layer(i) || is_shape(&self.doc, i))
    }
    /// The texts, or the shapes, drawn from now on look like the selection.
    pub fn keep_look(&mut self) {
        if let Some(l) = self.copy_look().filter(|_| self.can_keep_look()) {
            let words = usize::from(l.words);
            self.usual[words] = Some(l)
        }
    }
    /// The look kept for a layer just made, inside the step that makes it.
    pub(crate) fn wear_usual(&mut self, id: Id) {
        let words = self.doc.is_text_layer(id);
        if !words && !is_shape(&self.doc, id) {
            return;
        }
        let Some(mut l) = self.usual[usize::from(words)].clone() else { return };
        // It is what makes an ellipse of a box.
        let round = |d: &(String, String)| !d.0.ends_with("radius");
        if kind_of(&self.doc, id) == "ellipse" {
            let own = self.doc.attr(id, name::STYLE).to_string();
            l.css.retain(round);
            l.css.extend(decls(&own).filter(|d| d.0.ends_with("radius")).map(|d| (d.0.into(), d.1.into())))
        } else if !words && l.css.iter().any(|d| d.0 == "border-radius" && d.1 == "50%") {
            l.css.retain(round)
        }
        dress(&mut self.doc, id, &l)
    }

    // ---- copies

    /// Copies the selection where it is and selects the copies. Inside a step that is open.
    pub(crate) fn duplicate_in_place(&mut self) {
        let mut new = vec![];
        for id in self.in_order() {
            let Some(parent) = self.doc.parent(id).filter(|p| !is_closed(&self.doc, *p)) else { continue };
            let copy = copy_of(&mut self.doc, id, id);
            if kalka_parts::is_component(&self.doc, id) && !kalka_parts::is_component(&self.doc, copy) {
                // An instance stands nowhere by itself: over what it was made of.
                let place = ["position", "left", "top", "right", "bottom", "inset"].map(|n| (n, self.doc.style(id, n).to_string()));
                let place: Vec<_> = place.into_iter().filter(|p| !p.1.is_empty()).collect();
                restyle(&mut self.doc, copy, &place)
            }
            let next = self.doc.next(id).unwrap_or(NONE);
            let (x, y) = self.doc.place(id);
            self.doc.set_place(copy, x, y);
            self.doc.insert(copy, parent, next);
            let named = self.doc.attr(copy, name::KALKA_NAME);
            if self.habits.number_copies && let Some((word, n)) = named.rsplit_once(' ') && n.parse::<u32>().is_ok() {
                let next = self.next_name(word);
                self.doc.set_attr(copy, name::KALKA_NAME, &next)
            }
            new.push(copy)
        }
        self.pick(new)
    }
    /// Copies the selection: an artboard to its right where there is room, anything else on itself. Once a
    /// copy was moved, the next goes as far again.
    pub fn duplicate(&mut self, s: &impl Sight) {
        if let Some((t, cells)) = self.cells().filter(|(t, cells)| cells.len() < t.cells.len()) {
            return self.step("Duplicate", |e| kalka_element::duplicate_cells(&mut e.doc, &t, &cells));
        }
        let all: Vec<Held> = self.hold_all(s).into_iter().filter(|h| self.doc.parent(h.id).is_some_and(|p| !is_closed(&self.doc, p))).collect();
        if all.is_empty() {
            return;
        }
        let far = |h: &Held| self.twins.iter().find(|t| t.0 == h.id).map(|t| h.frame.center() - t.1);
        let again: Vec<Pt> = all.iter().filter_map(far).collect();
        let again = if again.len() == all.len() && self.twins.len() == all.len() { again } else { vec![Pt::default(); all.len()] };
        self.step("Duplicate", |e| {
            e.duplicate_in_place();
            let new = e.in_order();
            e.twins = new.iter().zip(&all).map(|(n, h)| (*n, h.frame.center())).collect();
            for ((id, h), by) in new.into_iter().zip(&all).zip(again) {
                let by = if e.doc.is_artboard(id) && by.len() < 0.5 { pt(free_right(s, &h.frame.r) - h.frame.r.x, 0.0) } else { h.up.back().unwrap_or_default().bend(by) };
                if by.len() > 0.0 && floats(&e.doc, id) {
                    // The copy is not on the canvas yet: it is where its style says, as the first is.
                    let (dx, dy) = (by.x as f32, by.y as f32);
                    if e.doc.is_artboard(id) {
                        let (x, y) = e.doc.place(id);
                        e.doc.set_place(id, x + dx, y + dy)
                    } else {
                        let to = crate::place::Stand::of(&e.doc, s, h.id, e.habits.pixels).moved([(dx, dx), (dy, dy)]);
                        restyle(&mut e.doc, id, &to)
                    }
                }
            }
            e.refit_around(s, all.iter().map(|h| h.id))
        })
    }
}

/// The size a drawing says in its own attributes: its width and height, else what it shows. One of the two gives the other.
fn drawing_size(d: &Doc, id: Id) -> Option<(f32, f32)> {
    let one = |n: &str| px(d.attr(id, Name::of(n))).or_else(|| d.attr(id, Name::of(n)).trim().parse().ok()).filter(|n: &f32| *n > 0.0);
    let view = ["viewBox", "viewbox"].into_iter().find_map(|n| {
        let v: Vec<f32> = d.attr(id, Name::of(n)).split([' ', ',']).filter_map(|p| p.parse().ok()).collect();
        (v.len() == 4 && v[2] > 0.0 && v[3] > 0.0).then(|| (v[2], v[3]))
    });
    match (one("width"), one("height"), view) {
        (Some(w), Some(h), _) => Some((w, h)),
        (Some(w), None, Some(v)) => Some((w, w * v.1 / v.0)),
        (None, Some(h), Some(v)) => Some((h * v.0 / v.1, h)),
        (None, None, v) => v,
        _ => None,
    }
}

fn is_main(d: &Doc, id: Id) -> bool {
    kalka_parts::is_component(d, id) && kalka_parts::set_of(d, id).is_none()
}
/// What a copy of a layer is: an instance for a component, else another layer, `new` when it is made.
fn copy_of(d: &mut Doc, id: Id, new: Id) -> Id {
    let instance = if is_main(d, id) { kalka_parts::make_instance(d, id) } else { None };
    instance.unwrap_or_else(|| if new == id { d.copy(id) } else { new })
}

/// The first place right of a box where it meets no artboard.
fn free_right(s: &impl Sight, r: &Rect) -> f32 {
    let boards = s.boards();
    let mut x = r.x;
    // Each time it goes past one: no more often than there are.
    for _ in 0..=boards.len() {
        let tried = Rect { x, ..*r };
        match boards.iter().filter(|b| b.1.touches(&tried)).map(|b| b.1.right()).reduce(f32::max) {
            Some(right) => x = right + ASIDE,
            None => break,
        }
    }
    x
}
