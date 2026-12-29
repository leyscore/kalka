// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What was just drawn, moved, made smaller or paler: how a part of a window comes, gives way and goes, without
//! being laid out again.
use crate::scene::{Kind, Quad, Rect, Scene};

/// Where a scene was, level by level.
#[derive(Clone, Debug, Default)]
pub struct Mark(Vec<usize>);

impl Mark {
    /// Nothing drawn before it was drawn after `o`.
    pub fn is_before(&self, o: &Mark) -> bool {
        self.0.iter().enumerate().all(|(i, n)| *n <= o.0.get(i).copied().unwrap_or(0))
    }
}

/// How what was drawn is changed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Soft {
    /// From 0, unseen, to 1.
    pub alpha: f32,
    /// In points.
    pub by: (f32, f32),
    pub scale: f32,
    /// The point that stays where it is when it is scaled, in points.
    pub about: (f32, f32),
}

impl Soft {
    pub const NONE: Soft = Soft { alpha: 1.0, by: (0.0, 0.0), scale: 1.0, about: (0.0, 0.0) };
    pub fn is_none(&self) -> bool {
        self.alpha >= 1.0 && self.by == (0.0, 0.0) && self.scale == 1.0
    }
}

/// A part of a frame, kept after it.
#[derive(Clone, Default)]
pub struct Kept(Vec<(usize, Vec<Quad>)>);

impl Kept {
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl Scene {
    pub fn mark(&self) -> Mark {
        Mark(self.levels.iter().map(Vec::len).collect())
    }
    /// Changes all that was drawn since `from`. It stays within `within`, in points.
    pub fn soften(&mut self, from: &Mark, s: Soft, within: Rect) {
        self.soften_levels(from, s, within, ..)
    }
    /// The same for some levels only: what floats over a part does not always move with it, nor stay within it.
    pub fn soften_levels(&mut self, from: &Mark, s: Soft, within: Rect, levels: impl std::ops::RangeBounds<usize>) {
        if s.is_none() {
            return;
        }
        let (k, within) = (self.scale, within.scaled(self.scale));
        for (i, l) in self.levels.iter_mut().enumerate().filter(|l| levels.contains(&l.0)) {
            let start = from.0.get(i).copied().unwrap_or(0).min(l.len());
            l[start..].iter_mut().for_each(|q| soften(q, s, k, within))
        }
    }
    /// A copy of what was drawn between two marks.
    pub fn kept(&self, from: &Mark, to: &Mark) -> Kept {
        let part = |(i, l): (usize, &Vec<Quad>)| {
            let end = to.0.get(i).copied().unwrap_or(0).min(l.len());
            let start = from.0.get(i).copied().unwrap_or(0).min(end);
            (start < end).then(|| (i, l[start..end].to_vec()))
        };
        Kept(self.levels.iter().enumerate().filter_map(part).collect())
    }
    /// Draws a part of an earlier frame again, over what its levels have.
    pub fn put(&mut self, k: &Kept) {
        for (i, all) in &k.0 {
            self.set_level(*i);
            // Live backgrounds are in a list of their own frame.
            self.levels[*i].extend(all.iter().filter(|q| q.kind != Kind::Ground as u32))
        }
    }
}

impl Scene {
    /// Gives each thing a colour between the one it had in an earlier frame and its own, `t` of the way: for a window
    /// that turns light, or dark, where all else stays. What was not there has its own colour at once.
    /// The words go the other way than what is under them: both would be the same grey for a while. So they turn
    /// at once, in the middle.
    pub fn colors_from(&mut self, was: &Kept, t: f32, light: bool) {
        /// How far one more or one less in a frame is looked for.
        const NEAR: usize = 12;
        for (i, old) in &was.0 {
            let Some(l) = self.levels.get_mut(*i) else { continue };
            let mut at = 0;
            for q in l {
                let next = || old[at.min(old.len())..].iter().take(NEAR);
                // A drawing may be a hair larger in one of the two themes.
                let close = |o: &Quad| [o.rect.x - q.rect.x, o.rect.y - q.rect.y, o.rect.w - q.rect.w, o.rect.h - q.rect.h].iter().all(|d| d.abs() <= 3.0);
                let found = next().position(|o| o.kind == q.kind && o.rect == q.rect && o.uv == q.uv);
                let Some(n) = found.or_else(|| next().position(|o| q.kind == Kind::Mask as u32 && o.kind == q.kind && close(o))) else { continue };
                let o = &old[at + n];
                at += n + 1;
                for (c, o) in [(&mut q.color, o.color), (&mut q.color2, o.color2), (&mut q.border, o.border)] {
                    let against = bright(*c) != bright(o) && (bright(*c) > bright(o)) != light;
                    *c = mixed(o, *c, if against { if t < 0.5 { 0.0 } else { 1.0 } } else { t })
                }
            }
        }
    }
}
fn bright(c: [u8; 4]) -> u32 {
    c[0] as u32 * 3 + c[1] as u32 * 6 + c[2] as u32
}
/// What is clear has no colour of its own to give.
fn mixed(a: [u8; 4], b: [u8; 4], t: f32) -> [u8; 4] {
    if a == b {
        return b;
    }
    let (a, b) = (a.map(f32::from), b.map(f32::from));
    let alpha = a[3] + (b[3] - a[3]) * t;
    let part = |i: usize| if alpha > 0.0 { (a[i] * a[3] * (1.0 - t) + b[i] * b[3] * t) / alpha } else { 0.0 };
    [part(0), part(1), part(2), alpha].map(|v| v.round() as u8)
}

fn soften(q: &mut Quad, s: Soft, k: f32, within: Rect) {
    let at = |x: f32, y: f32| ((x - s.about.0 * k) * s.scale + (s.about.0 + s.by.0) * k, (y - s.about.1 * k) * s.scale + (s.about.1 + s.by.1) * k);
    let moved = |r: Rect| {
        let (x, y) = at(r.x, r.y);
        Rect::new(x, y, r.w * s.scale, r.h * s.scale)
    };
    if q.kind != Kind::Ground as u32 {
        q.rect = if q.kind == Kind::Mask as u32 {
            // Letters keep their size and stay on the pixels: they are only sharp so.
            let r = moved(q.rect);
            Rect::new((r.x + (r.w - q.rect.w) / 2.0).round(), (r.y + (r.h - q.rect.h) / 2.0).round(), q.rect.w, q.rect.h)
        } else {
            moved(q.rect)
        };
        if q.kind == Kind::Line as u32 {
            let (a, b) = (at(q.uv[0], q.uv[1]), at(q.uv[2], q.uv[3]));
            q.uv = [a.0, a.1, b.0, b.1]
        }
        q.radii = q.radii.map(|r| if q.kind == Kind::Blend as u32 { r } else { r * s.scale });
        // What nothing clips is not clipped once moved.
        if q.clip != Rect::ALL {
            q.clip = moved(q.clip).cut(&within)
        }
    }
    if q.kind == Kind::Blend as u32 {
        q.params[0] *= s.alpha;
        q.params[3] *= s.alpha;
        return;
    }
    for c in [&mut q.color, &mut q.color2, &mut q.border] {
        c[3] = (c[3] as f32 * s.alpha.clamp(0.0, 1.0)).round() as u8
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Color;

    #[test]
    fn a_part_is_softened_kept_and_put_back() {
        let mut s = Scene::new(2.0);
        s.fill(Rect::new(0.0, 0.0, 10.0, 10.0), Color::WHITE);
        let from = s.mark();
        s.set_level(3);
        s.push_clip(Rect::new(20.0, 20.0, 100.0, 100.0));
        s.fill(Rect::new(20.0, 20.0, 10.0, 10.0), Color::WHITE);
        s.soften(&from, Soft { alpha: 0.5, by: (0.0, 5.0), scale: 0.5, about: (20.0, 20.0) }, Rect::new(0.0, 0.0, 60.0, 60.0));
        assert_eq!((s.levels[0][0].rect, s.levels[0][0].color[3]), (Rect::new(0.0, 0.0, 20.0, 20.0), 255));
        let q = s.levels[3][0];
        assert_eq!((q.rect, q.clip, q.color[3]), (Rect::new(40.0, 50.0, 10.0, 10.0), Rect::new(40.0, 50.0, 80.0, 70.0), 128));
        let k = s.kept(&from, &s.mark());
        s.clear(2.0);
        s.put(&k);
        assert_eq!((s.levels[0].len(), s.levels[3][0].rect), (0, q.rect))
    }
    #[test]
    fn colors_go_from_one_frame_to_the_next() {
        let r = |x: f32| Rect::new(x, 0.0, 10.0, 10.0);
        let mut s = Scene::new(1.0);
        (0..3).for_each(|i| s.fill(r(i as f32 * 20.0), Color::BLACK));
        let was = s.kept(&Mark::default(), &s.mark());
        s.clear(1.0);
        // The middle one is gone, and one more came.
        [0.0, 40.0, 60.0].into_iter().for_each(|x| s.fill(r(x), Color::WHITE));
        s.colors_from(&was, 0.3, true);
        assert_eq!([0, 1, 2].map(|i| s.levels[0][i].color[0]), [77, 77, 255]);
        // Words that turn white on a ground that turns dark wait for the middle.
        s.clear(1.0);
        s.fill(r(0.0), Color::WHITE);
        s.colors_from(&was, 0.3, false);
        assert_eq!(s.levels[0][0].color[0], 0)
    }
}
