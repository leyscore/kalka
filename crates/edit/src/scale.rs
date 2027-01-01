// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Scaling layers as a picture: their texts, their lines, their corners and their gaps grow with them,
//! where a resize only gives them another box.
use crate::flow::{Sizing, sizing_of};
use crate::place::{Axis, floats};
use crate::resize::Grip;
use crate::turn::{Frame, Held};
use crate::{Editor, Sight};
use kalka_doc::{Doc, Id, name, px, px_text};
use kalka_style::props::restyle;
use kalka_gfx::Rect;
use kalka_vector::{Pt, pt};

/// What a layer says in pixels, as it was.
type Lengths = (Id, Vec<(String, String)>);

/// Layers being scaled, as they were.
#[derive(Clone, Debug)]
pub(crate) struct Scaling {
    grip: Grip,
    frame: Frame,
    held: Vec<Held>,
    /// How each layer in hand gets its size.
    sizing: Vec<[Sizing; 2]>,
    lengths: Vec<Lengths>,
}

/// A value whose pixels are `k` times as many. Names, texts and addresses stay as they are.
fn scaled(v: &str, k: f64) -> String {
    let b = v.as_bytes();
    let (mut out, mut from, mut i) = (String::with_capacity(v.len() + 8), 0, 0);
    while i < b.len() {
        match b[i] {
            q @ (b'"' | b'\'') => i += 2 + b[i + 1..].iter().position(|c| *c == q).unwrap_or(b.len()),
            _ if v[i..].starts_with("url(") => i += b[i..].iter().position(|c| *c == b')').unwrap_or(b.len()),
            c if c.is_ascii_alphabetic() || !c.is_ascii() || matches!(c, b'_' | b'#') || c == b'-' && b.get(i + 1).is_some_and(|n| !n.is_ascii_digit() && *n != b'.') => {
                i += b[i..].iter().position(|c| !(c.is_ascii_alphanumeric() || !c.is_ascii() || matches!(c, b'-' | b'_' | b'#'))).unwrap_or(b.len()).max(1)
            }
            c if c.is_ascii_digit() || matches!(c, b'.' | b'-') => {
                let end = i + 1 + b[i + 1..].iter().position(|c| !c.is_ascii_digit() && *c != b'.').unwrap_or(b.len() - i - 1);
                if v[end..].starts_with("px") && let Ok(n) = v[i..end].parse::<f64>() {
                    out.push_str(&v[from..i]);
                    out.push_str(&px_text((n * k) as f32));
                    from = end + 2
                }
                // A unit is no name.
                i = end + b[end..].iter().position(|c| !c.is_ascii_alphabetic()).unwrap_or(b.len() - end)
            }
            _ => i += 1,
        }
        while i < b.len() && !v.is_char_boundary(i) {
            i += 1
        }
    }
    out.push_str(&v[from..]);
    out
}

fn lengths_of(d: &Doc, id: Id, root: bool, out: &mut Vec<Lengths>) {
    let mut said: Vec<(String, String)> = d.looks(id).into_iter().filter(|(n, v)| v.contains("px") && !(root && matches!(n.as_str(), "left" | "top" | "right" | "bottom" | "inset"))).collect();
    // Letters whose size comes from above what is scaled.
    if root && d.look(id, "font-size").is_empty() {
        let above = d.up(id).map(|u| d.look(u, "font-size")).find_map(|v| px(&v)).unwrap_or(16.0);
        said.push(("font-size".into(), px_text(above)))
    }
    out.push((id, said));
    // A drawing follows the size of its box.
    if d.node(id).tag_name() != name::SVG {
        for c in d.children(id).filter(|c| !d.node(*c).tag().is_empty()) {
            lengths_of(d, c, false, out)
        }
    }
}

impl Editor {
    pub(crate) fn hold_scale(&self, s: &impl Sight, grip: Grip) -> Option<Scaling> {
        let held = self.hold_all(s);
        let mut lengths = vec![];
        held.iter().for_each(|h| lengths_of(&self.doc, h.id, true, &mut lengths));
        let sizing = held.iter().map(|h| Axis::BOTH.map(|a| sizing_of(&self.doc, h.id, a))).collect();
        Some(Scaling { grip, frame: self.frame(s)?, held, sizing, lengths })
    }
    /// The handle goes this far on the canvas: as far as it goes along the line from what stays to it
    /// counts. `both` keeps the middle.
    pub(crate) fn scale_to(&mut self, s: &impl Sight, g: &Scaling, by: (f32, f32), both: bool) {
        let by = g.frame.m.back().unwrap_or_default().bend(pt(by.0, by.1));
        let (r, Grip(gx, gy)) = (g.frame.r, g.grip);
        let arm = pt(r.w * f32::from(gx), r.h * f32::from(gy));
        let long = arm.x * arm.x + arm.y * arm.y;
        if long < 0.01 {
            return;
        }
        let k = 1.0 + (by.x * arm.x + by.y * arm.y) / long * if both { 2.0 } else { 1.0 };
        let stays = |side: i8| if both { 0.5 } else { f32::from(1 - side) / 2.0 };
        // Nothing gets thinner than a hundredth of itself.
        self.scale_about(s, g, k.max(0.01), g.frame.at(stays(gx), stays(gy)))
    }
    fn scale_about(&mut self, s: &impl Sight, g: &Scaling, k: f64, about: Pt) {
        for (id, said) in &g.lengths {
            let now: Vec<(&str, String)> = said.iter().map(|(n, v)| (n.as_str(), scaled(v, k))).collect();
            restyle(&mut self.doc, *id, &now)
        }
        for (h, sizing) in g.held.iter().zip(&g.sizing) {
            let r = h.frame.r;
            let size = [r.w, r.h].map(|v| v * k as f32);
            let c = h.up.back().unwrap_or_default().on(about + (h.frame.center() - about) * k) - h.drift() * k;
            let to = Rect::new(c.x as f32 - size[0] / 2.0, c.y as f32 - size[1] / 2.0, size[0], size[1]);
            let filled = Axis::BOTH.map(|a| sizing[a as usize] == Sizing::Fill || self.doc.look(h.id, a.size()).ends_with('%'));
            if floats(&self.doc, h.id) {
                self.put(s, h.id, &to, (filled[0], filled[1]))
            } else {
                for a in Axis::BOTH.into_iter().filter(|a| filled[*a as usize]) {
                    self.fix_size(h.id, a, &to)
                }
            }
        }
    }
    /// Scales the selection by a number, its top left corner staying.
    pub fn scale_by(&mut self, s: &impl Sight, k: f32) {
        if let Some(g) = self.hold_scale(s, Grip(1, 1)).filter(|_| k > 0.0 && k.is_finite()) {
            self.step("Scale", |e| {
                e.scale_about(s, &g, k.into(), g.frame.at(0.0, 0.0));
                e.end_scale(s, &g)
            })
        }
    }
    pub(crate) fn end_scale(&mut self, s: &impl Sight, g: &Scaling) {
        self.refit_around(s, g.held.iter().map(|h| h.id).collect::<Vec<_>>())
    }
}

/// The selection, held to be scaled a little more each frame by something else than the pointer.
pub struct Pull(Scaling);
impl Editor {
    pub fn hold_pull(&self, s: &impl Sight) -> Option<Pull> {
        self.hold_scale(s, Grip(1, 1)).map(Pull)
    }
    /// This many times as large as it was when it was held, its top left corner staying. In the step that is open.
    pub fn pull_to(&mut self, s: &impl Sight, p: &Pull, k: f32) {
        self.scale_about(s, &p.0, k.max(0.01).into(), p.0.frame.at(0.0, 0.0));
        self.end_scale(s, &p.0)
    }
}

#[cfg(test)]
mod tests {
    use super::scaled;

    #[test]
    fn only_pixels_grow() {
        let two = |v| scaled(v, 2.0);
        assert_eq!(two("0 4px -1.5px rgba(0, 0, 0, 0.5), inset 0 .5px 2em #12px34"), "0 8px -3px rgba(0, 0, 0, 0.5), inset 0 1px 2em #12px34");
        assert_eq!(two("calc(50% - 10px)"), "calc(50% - 20px)");
        assert_eq!(two("var(--a-2px, 3px) url(a 2px.png) \"é 2px\" 1px"), "var(--a-2px, 6px) url(a 2px.png) \"é 2px\" 2px");
        assert_eq!(two("\"2px"), "\"2px");
        assert_eq!(two("é-"), "é-");
    }
}
