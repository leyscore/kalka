// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Guides, on the page and on frames. The official app keeps them in the layer's props, as
//! `guides: [{"id", "axis": "x" | "y", "position"}]`; `x` stands upright.
use crate::{Editor, Press, Sight, Tool};
use kalka_doc::{Doc, Id};
use kalka_gfx::Rect;
use kalka_style::props;
use serde_json::{Value, json};

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Guide {
    /// The frame it crosses, or the page's body.
    pub owner: Id,
    /// Its place among the guides of its owner.
    pub n: usize,
    pub upright: bool,
    /// From its owner's corner.
    pub at: f32,
}

impl Guide {
    /// The frame it crosses, none for the page's, and where it is on the canvas.
    pub fn spot(&self, s: &impl Sight, d: &Doc) -> Option<(Option<Rect>, f32)> {
        if d.pages().iter().any(|p| p.body == self.owner) {
            return Some((None, self.at));
        }
        let r = s.rect_of(d, self.owner)?;
        Some((Some(r), self.at + if self.upright { r.x } else { r.y }))
    }
}

/// A guide that the pointer holds.
#[derive(Clone, Copy, Debug)]
pub(crate) struct Pull {
    /// The one it was; `None` for one that comes out of a ruler.
    from: Option<Guide>,
    upright: bool,
    /// Where it would be left; `None` over the rulers.
    to: Option<(Id, f32)>,
    moved: bool,
}

/// How near the pointer has to be, in points.
const REACH: f32 = 4.0;

const GUIDES: &str = "guides";

pub fn guides_of(d: &Doc, owner: Id) -> Vec<Guide> {
    let Some(Value::Array(v)) = props::member(d, owner, GUIDES) else { return vec![] };
    v.iter().enumerate().filter_map(|(n, g)| Some(Guide { owner, n, upright: g.get("axis")?.as_str()? == "x", at: g.get("position")?.as_f64()? as f32 })).collect()
}
fn change(d: &mut Doc, owner: Id, f: impl FnOnce(&mut Vec<Value>)) {
    let mut v = match props::member(d, owner, GUIDES) {
        Some(Value::Array(v)) => v,
        _ => vec![],
    };
    f(&mut v);
    props::set(d, owner, [(GUIDES, (!v.is_empty()).then_some(Value::Array(v)))])
}

impl Editor {
    /// Every guide to draw or to land on, but the one that is held: those of the page, then those of
    /// its frames.
    pub fn guides(&self) -> impl Iterator<Item = Guide> + '_ {
        let held = self.pull.and_then(|p| p.from).filter(|_| self.pull.is_some_and(|p| p.moved));
        self.marked.guides.iter().filter(|id| self.doc.has(**id)).flat_map(|id| guides_of(&self.doc, *id)).filter(move |g| held.is_none_or(|h| (h.owner, h.n) != (g.owner, g.n)))
    }
    /// The guide that is held: what it crosses, `None` for the page, whether it stands, and where it is
    /// on the canvas.
    pub fn held_guide(&self, s: &impl Sight) -> Option<(Option<Rect>, bool, f32)> {
        let p = self.pull?;
        let (owner, at) = p.to?;
        self.spot(s, &Guide { owner, n: 0, upright: p.upright, at }).map(|(r, at)| (r, p.upright, at))
    }
    /// The frame a guide crosses, and where it is on the canvas.
    pub fn spot(&self, s: &impl Sight, g: &Guide) -> Option<(Option<Rect>, f32)> {
        g.spot(s, &self.doc)
    }
    pub fn is_pulling(&self) -> Option<bool> {
        self.pull.map(|p| p.upright)
    }
    /// The guide under a point of the view.
    pub fn guide_at(&self, s: &impl Sight, x: f32, y: f32) -> Option<Guide> {
        if self.tool != Tool::Move {
            return None;
        }
        self.guides().find(|g| {
            let Some((r, at)) = self.spot(s, g) else { return false };
            let line = self.camera.to_view(at, at);
            let near = if g.upright { (line.0 - x).abs() } else { (line.1 - y).abs() };
            near <= REACH && r.is_none_or(|r| self.camera.rect_to_view(r).holds(x, y))
        })
    }

    /// A press on a ruler: a new guide comes out of it.
    pub fn pull_new_guide(&mut self, upright: bool) {
        self.stop();
        self.guide = None;
        self.pull = Some(Pull { from: None, upright, to: None, moved: false })
    }
    /// A press on a guide.
    pub fn pull_guide(&mut self, g: Guide) {
        self.stop();
        self.unpick();
        self.guide = Some((g.owner, g.n));
        self.pull = Some(Pull { from: Some(g), upright: g.upright, to: Some((g.owner, g.at)), moved: false })
    }
    /// `on_ruler`: left there, the guide goes away.
    pub fn drag_guide(&mut self, s: &impl Sight, p: Press, on_ruler: bool) {
        let Some(pull) = self.pull else { return };
        let (x, y) = self.camera.to_canvas(p.x, p.y);
        let owner = match pull.from {
            Some(g) => g.owner,
            // One pulled out belongs to the frame it is dropped on.
            None => s.hits(x, y, 0.0).into_iter().find(|h| crate::is_ground(&self.doc, *h)).unwrap_or(self.body()),
        };
        let from = if owner == self.body() { (0.0, 0.0) } else { s.rect_of(&self.doc, owner).map_or((0.0, 0.0), |r| (r.x, r.y)) };
        let at = if pull.upright { x - from.0 } else { y - from.1 };
        self.pull = Some(Pull { to: (!on_ruler).then_some((owner, at.round())), moved: true, ..pull })
    }
    pub fn drop_guide(&mut self, copy: bool) {
        let Some(p) = self.pull.take().filter(|p| p.moved) else { return };
        let d = &mut self.doc;
        match (p.from, p.to) {
            (None, None) => {}
            (Some(g), None) => self.remove_guide(g.owner, g.n),
            (Some(g), Some((_, at))) if !copy => {
                d.begin("Move guide");
                change(d, g.owner, |v| v[g.n]["position"] = props::num(at));
                d.commit()
            }
            (_, Some((owner, at))) => {
                d.begin("Add guide");
                let mut n = 0;
                change(d, owner, |v| {
                    n = v.len();
                    let id = (1..).map(|i| format!("guide:{i}")).find(|i| v.iter().all(|g| g["id"] != **i));
                    v.push(json!({"id": id, "axis": if p.upright { "x" } else { "y" }, "position": props::num(at)}))
                });
                d.commit();
                self.guide = Some((owner, n))
            }
        }
    }
    /// The guide that was clicked.
    pub fn picked_guide(&self) -> Option<(Id, usize)> {
        self.guide
    }
    pub fn unpick_guide(&mut self) {
        self.guide = None
    }
    /// Takes the clicked guide away. `false` when there is none.
    pub fn delete_guide(&mut self) -> bool {
        let Some((owner, n)) = self.guide else { return false };
        self.remove_guide(owner, n);
        true
    }
    fn remove_guide(&mut self, owner: Id, n: usize) {
        self.guide = None;
        self.doc.begin("Remove guide");
        change(&mut self.doc, owner, |v| {
            if n < v.len() {
                v.remove(n);
            }
        });
        self.doc.commit()
    }
}
