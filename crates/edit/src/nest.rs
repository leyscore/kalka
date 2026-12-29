// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers put in others and taken out: groups, frames around a selection, and groups that keep fitting
//! what they hold.
use crate::flow::{Flow, flow_of, is_closed, is_frame, is_kept, kind_of};
use crate::place::{Axis, PLACE, floats, length};
use crate::turn::{Frame, Held, around_points};
use crate::{Editor, Sight};
use kalka_doc::{Id, NONE, name, px, px_text};
use kalka_style::props::restyle;
use kalka_gfx::Rect;
use kalka_vector::{Matrix, pt};

impl Editor {
    /// Does something as one step of undo, or in the step that is open.
    pub(crate) fn step<R>(&mut self, label: &str, f: impl FnOnce(&mut Editor) -> R) -> R {
        let own = !self.doc.is_editing();
        if own {
            self.doc.begin(label)
        }
        let r = f(self);
        if own {
            self.doc.commit()
        }
        r
    }

    /// Whether a layer may be put in another, or on the canvas.
    pub(crate) fn may_go_in(&self, id: Id, parent: Id) -> bool {
        let d = &self.doc;
        let on_canvas = !d.is_layer(parent);
        id != parent
            && !d.is_inside(parent, id)
            && !self.is_locked(id)
            && !is_kept(d, id)
            && (on_canvas || is_frame(d, parent))
            // A section keeps screens together: it goes on the canvas or in another.
            && (kind_of(d, id) != "section" || on_canvas || kind_of(d, parent) == "section")
            && (kind_of(d, id) != "component" || on_canvas || !d.up(parent).any(|u| kind_of(d, u) == "component"))
            && !self.would_hold_itself(id, parent)
    }
    /// Whether an instance, or one in what is moved, would stand in its own component: it would be cut loose.
    fn would_hold_itself(&self, id: Id, parent: Id) -> bool {
        let d = &self.doc;
        d.up(parent).filter(|c| kalka_parts::is_component(d, *c)).any(|c| d.walk(id).filter_map(|i| kalka_parts::component_of(d, i)).any(|of| !kalka_parts::can_hold(d, c, of)))
    }

    /// `Group 3`, when the page has two already.
    pub(crate) fn next_name(&self, word: &str) -> String {
        let most = self.doc.walk(self.body()).filter_map(|i| self.doc.attr(i, name::KALKA_NAME).strip_prefix(word)?.strip_prefix(' ')?.parse::<u32>().ok()).max();
        format!("{word} {}", most.unwrap_or(0) + 1)
    }

    /// Puts layers in a new frame that takes the place of the one on top.
    pub(crate) fn enclose(&mut self, s: &impl Sight, all: &[Held], word: &str) -> Option<Id> {
        let top = all.last()?;
        let parent = self.doc.parent(top.id)?;
        if all.iter().any(|h| h.id == parent || self.doc.is_inside(parent, h.id) || self.is_locked(h.id) || is_kept(&self.doc, h.id)) {
            return None;
        }
        // Measured the way the parent sees them.
        let back = top.up.back()?;
        let r = all.iter().map(|h| around_points(&h.frame.corners().map(|p| back.on(p)))).reduce(|a, b| a.around(&b))?;
        let r = Rect::new(r.x.round(), r.y.round(), (r.right().round() - r.x.round()).max(1.0), (r.bottom().round() - r.y.round()).max(1.0));
        let left: Vec<Id> = all.iter().filter_map(|h| self.doc.parent(h.id)).filter(|p| *p != parent).collect();
        let id = self.doc.create("div");
        let called = self.next_name(word);
        self.doc.set_attr(id, name::KALKA_NAME, &called);
        let before = self.doc.next(top.id).unwrap_or(NONE);
        self.doc.insert(id, parent, before);
        restyle(&mut self.doc, id, &[("position", "relative"), ("width", &px_text(r.w)), ("height", &px_text(r.h))]);
        if !self.doc.is_layer(parent) {
            self.doc.set_place(id, r.x, r.y)
        } else if floats(&self.doc, top.id) {
            restyle(&mut self.doc, id, &[("position", "absolute")]);
            self.put(s, id, &r, (false, false))
        }
        for h in all {
            let own = self.own_size(h.id, &h.frame.r);
            let bend = h.up.angle() - top.up.angle();
            let c = back.on(h.frame.center());
            self.doc.move_to(h.id, id, NONE);
            restyle(&mut self.doc, h.id, &own);
            restyle(&mut self.doc, h.id, &PLACE);
            if bend.abs() > 0.01 {
                crate::turn::turn_more(&mut self.doc, h.id, bend)
            }
            let f = h.frame.r;
            restyle(&mut self.doc, h.id, &[("position", "absolute".to_string()), ("left", px_text(c.x as f32 - f.w / 2.0 - r.x)), ("top", px_text(c.y as f32 - f.h / 2.0 - r.y))])
        }
        for p in left {
            self.refit(s, p)
        }
        Some(id)
    }

    pub fn group(&mut self, s: &impl Sight) {
        let all = self.hold_all(s);
        self.step("Group", |e| {
            if let Some(g) = e.enclose(s, &all, "Group") {
                e.doc.set_attr(g, name::KALKA_TYPE, "group");
                e.pick([g])
            }
        })
    }
    pub fn frame_selection(&mut self, s: &impl Sight) {
        let all = self.hold_all(s);
        self.step("Frame selection", |e| {
            if let Some(f) = e.enclose(s, &all, "Frame") {
                e.pick([f])
            }
        })
    }

    pub fn can_mask(&self) -> bool {
        let all = &self.picked;
        !all.is_empty() && !all.iter().any(|p| self.doc.is_artboard(*p) || self.is_locked(*p))
    }
    /// Has the lowest layer picked cut the others to its shape, in a group of their own; one alone cuts
    /// what is over it. On a mask, takes that back.
    pub fn toggle_mask(&mut self, s: &impl Sight) {
        if !self.can_mask() {
            return;
        }
        let all = self.hold_all(s);
        let Some(low) = all.first().map(|h| h.id) else { return };
        // The group a mask was put in is what stays selected: it is asked of that one to take it back.
        let own = |g: Id| self.doc.layers(g).next().filter(|m| crate::is_mask(&self.doc, *m));
        let low = if all.len() == 1 && self.is_group(low) { own(low).unwrap_or(low) } else { low };
        let on = !crate::is_mask(&self.doc, low);
        self.step(if on { "Use as mask" } else { "Remove mask" }, |e| {
            if on && all.len() > 1 {
                let Some(g) = e.enclose(s, &all, "Mask group") else { return };
                e.doc.set_attr(g, name::KALKA_TYPE, "group");
                e.pick([g])
            }
            kalka_style::props::set(&mut e.doc, low, [("isMask", on.then(|| true.into()))])
        })
    }

    pub fn is_group(&self, id: Id) -> bool {
        kind_of(&self.doc, id) == "group"
    }
    pub fn can_ungroup(&self, id: Id) -> bool {
        (self.doc.is_joined(id) && !is_closed(&self.doc, id) || is_frame(&self.doc, id) && matches!(kind_of(&self.doc, id), "" | "frame" | "group")) && self.doc.layers(id).next().is_some() && self.doc.children(id).all(|c| self.doc.node(c).kind() != kalka_doc::Kind::Text) && !self.is_locked(id)
    }
    /// Takes groups and frames away. What they held stays where it is and is selected.
    pub fn ungroup(&mut self, s: &impl Sight) {
        let all = self.in_order();
        self.step("Ungroup", |e| {
            let mut left = vec![];
            for id in all {
                let Some(parent) = e.doc.parent(id).filter(|_| e.can_ungroup(id)) else {
                    left.push(id);
                    continue;
                };
                // In a layout, what a frame that lays out held is laid out in its place.
                let held: Vec<Held> = e.doc.layers(id).filter_map(|c| e.hold(s, c)).collect();
                for h in held {
                    if e.adopt(s, &h, parent, id, h.frame.center(), floats(&e.doc, h.id) && flow_of(&e.doc, id) == Flow::Free && !floats(&e.doc, id)) {
                        left.push(h.id)
                    }
                }
                e.doc.remove(id);
                e.refit(s, parent)
            }
            e.pick(left)
        })
    }

    // ---- groups fit what they hold

    /// Where a free layer stands in its parent now: what its style says, else what was last seen.
    fn stands(&self, s: &impl Sight, id: Id) -> Option<Rect> {
        let d = &self.doc;
        let seen = s.frame_of(d, id).map(|f| f.r);
        let within = d.parent(id).filter(|p| d.is_layer(*p)).and_then(|p| s.frame_of(d, p).map(|f| (p, f.r)));
        let one = |a: Axis| {
            let size = px(&d.look(id, a.size())).or(seen.map(|r| a.long(&r)));
            let all = within.map_or(0.0, |(p, r)| px(&d.look(p, a.size())).unwrap_or(a.long(&r)));
            let (near, far) = (length(&d.look(id, a.near()), all), length(&d.look(id, a.far()), all));
            match (near, far, size) {
                (Some(n), Some(f), _) if d.look(id, a.size()).is_empty() => Some((n, all - n - f)),
                (Some(n), _, Some(size)) => Some((n, size)),
                (None, Some(f), Some(size)) => Some((all - f - size, size)),
                (_, _, size) => Some((a.from(&seen?) - within.map_or(0.0, |(_, r)| a.from(&r)), size?)),
            }
        };
        let ((x, w), (y, h)) = (one(Axis::X)?, one(Axis::Y)?);
        Some(Rect::new(x, y, w, h))
    }
    /// Has a frame be just as large as what stands in it, which does not move.
    fn fit(&mut self, s: &impl Sight, g: Id) {
        let inner: Vec<(Id, Rect)> = self.doc.layers(g).filter(|c| floats(&self.doc, *c) && !self.doc.has_attr(*c, name::HIDDEN)).filter_map(|c| Some((c, self.stands(s, c)?))).collect();
        let turned = |c: Id, r: &Rect| {
            let t = crate::turn::turn_of(&self.doc, c);
            if t == 0.0 { *r } else { Frame::new(*r, Matrix::turn(t).about(pt(r.center().0, r.center().1))).cover() }
        };
        let Some(all) = inner.iter().map(|(c, r)| turned(*c, r)).reduce(|a, b| a.around(&b)) else { return };
        let Some(was) = self.stands_or_place(s, g) else { return };
        let turn = crate::turn::turn_of(&self.doc, g);
        let grows = (all.w - was.w).abs() > 0.01 || (all.h - was.h).abs() > 0.01;
        for (c, r) in inner {
            // A share of the group would be another size once the group has another.
            let shares = |n: &str| grows && self.doc.look(c, n).contains('%');
            let sizes: Vec<(&str, String)> = [("width", r.w), ("height", r.h)].into_iter().filter(|n| shares(n.0)).map(|n| (n.0, px_text(n.1))).collect();
            if (all.x, all.y) != (0.0, 0.0) || ["left", "top", "right", "bottom"].iter().any(|n| shares(n)) {
                restyle(&mut self.doc, c, &[("left", px_text(r.x - all.x)), ("top", px_text(r.y - all.y)), ("right", String::new()), ("bottom", String::new())])
            }
            restyle(&mut self.doc, c, &sizes)
        }
        // A turned one turns about its middle, which moved in its own way.
        let mid = Matrix::turn(turn).bend(pt(all.center().0 - was.w / 2.0, all.center().1 - was.h / 2.0));
        let (x, y) = (was.center().0 + mid.x as f32 - all.w / 2.0, was.center().1 + mid.y as f32 - all.h / 2.0);
        if self.doc.is_artboard(g) {
            self.doc.set_place(g, x, y)
        } else if floats(&self.doc, g) {
            restyle(&mut self.doc, g, &[("left", px_text(x)), ("top", px_text(y)), ("right", String::new()), ("bottom", String::new())])
        }
        restyle(&mut self.doc, g, &[("width", px_text(all.w)), ("height", px_text(all.h))])
    }
    fn stands_or_place(&self, s: &impl Sight, g: Id) -> Option<Rect> {
        let r = self.stands(s, g)?;
        let (x, y) = self.doc.place(g);
        Some(if self.doc.is_artboard(g) { Rect::new(x, y, r.w, r.h) } else { r })
    }
    /// Has the groups from `parent` up fit what they hold again. One left empty goes away.
    pub(crate) fn refit(&mut self, s: &impl Sight, parent: Id) {
        let mut at = Some(parent);
        while let Some(g) = at.filter(|g| self.doc.is_layer(*g) && kind_of(&self.doc, *g) == "group" && !is_closed(&self.doc, *g)) {
            at = self.doc.parent(g);
            if at.is_none() {
                return;
            }
            if self.doc.layers(g).next().is_some() { self.fit(s, g) } else { self.doc.remove(g) }
        }
    }
    /// The same for all the groups around some layers.
    pub(crate) fn refit_around(&mut self, s: &impl Sight, ids: impl IntoIterator<Item = Id>) {
        let mut done = vec![];
        for p in ids.into_iter().filter_map(|i| self.doc.parent(i)).collect::<Vec<_>>() {
            if !done.contains(&p) {
                self.refit(s, p);
                done.push(p)
            }
        }
    }
    /// Frames take the size of what stands in them; those that lay out hug it.
    pub fn resize_to_fit(&mut self, s: &impl Sight) {
        let all = self.in_order();
        self.step("Resize to fit", |e| {
            for id in all.into_iter().filter(|i| is_frame(&e.doc, *i)).collect::<Vec<_>>() {
                if matches!(flow_of(&e.doc, id), Flow::Free) {
                    e.fit(s, id)
                } else {
                    let hug = if e.doc.is_artboard(id) { "fit-content" } else { "" };
                    restyle(&mut e.doc, id, &[("width", hug), ("height", hug)])
                }
                e.refit_around(s, [id])
            }
        })
    }

    /// Takes in a frame just drawn the free layers beside it that it covers whole.
    pub(crate) fn take_covered(&mut self, s: &impl Sight, id: Id, r: &Rect) {
        let Some(parent) = self.doc.parent(id) else { return };
        let beside: Vec<Held> = self.doc.layers(parent).filter(|c| *c != id && floats(&self.doc, *c) && self.is_free(*c)).filter_map(|c| self.hold(s, c)).filter(|h| r.cut(&h.frame.cover()) == h.frame.cover()).collect();
        for h in beside {
            let own = self.own_size(h.id, &h.frame.r);
            if self.may_go_in(h.id, id) {
                self.doc.move_to(h.id, id, NONE);
                restyle(&mut self.doc, h.id, &own);
                restyle(&mut self.doc, h.id, &PLACE);
                restyle(&mut self.doc, h.id, &[("position", "absolute".to_string()), ("left", px_text(h.frame.r.x - r.x)), ("top", px_text(h.frame.r.y - r.y))])
            }
        }
    }

    /// Puts the selection in a parent, before one of its layers or at the end (`NONE`), as the list of
    /// layers does. What changes parent stays where it is seen, unless its new parent lays it out.
    /// Nothing moves, and it says `false`, when one of them cannot go there.
    pub fn move_layers(&mut self, s: &impl Sight, parent: Id, mut before: Id) -> bool {
        let all = self.hold_all(s);
        if all.is_empty() || all.iter().any(|h| self.is_locked(h.id) || self.doc.parent(h.id) != Some(parent) && !self.may_go_in(h.id, parent) || is_closed(&self.doc, parent)) {
            return false;
        }
        while all.iter().any(|h| h.id == before) {
            before = self.doc.next(before).unwrap_or(NONE)
        }
        self.step("Move", |e| {
            let from: Vec<Id> = all.iter().filter_map(|h| e.doc.parent(h.id)).filter(|p| *p != parent).collect();
            for h in &all {
                if e.doc.parent(h.id) == Some(parent) {
                    e.doc.move_to(h.id, parent, before);
                } else {
                    e.adopt(s, h, parent, before, h.frame.center(), false);
                }
            }
            for p in from.into_iter().chain([parent]) {
                e.refit(s, p)
            }
        });
        true
    }

    /// Moves the selection to another page, where each layer is an artboard.
    pub fn move_to_page(&mut self, s: &impl Sight, page: usize) {
        let Some(body) = self.doc.pages().get(page).map(|p| p.body).filter(|_| page != self.page) else { return };
        let all = self.hold_all(s);
        self.step("Move to page", |e| {
            let left: Vec<Id> = all.iter().filter_map(|h| e.doc.parent(h.id)).collect();
            for h in &all {
                e.adopt(s, h, body, NONE, h.frame.center(), true);
            }
            for p in left {
                e.refit(s, p)
            }
            e.unpick()
        })
    }
}
