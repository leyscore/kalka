// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An object seen under studio lights, on nothing.
//!
//! What each point of the picture shows is found first, four times a point, then lit once a surface. The object
//! is held by a ball of radius 1 and keeps, from many sides, how far it reaches: that is how little light the
//! hollows get, whichever way it is turned.
use crate::look::{Look, Motion};
use crate::math::{M4, V3, v3};
use crate::mesh::{Model, See, Skin, Stuff, linear, shown};
use crate::moves::{Clip, Moves};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex, OnceLock};

/// Runs `job` for each number below `n`, on every core there is.
pub(crate) fn share<T: Send>(n: usize, job: impl Fn(usize) -> T + Sync) -> Vec<T> {
    let next = AtomicUsize::new(0);
    let done = Mutex::new(Vec::with_capacity(n));
    let cores = kalka_here::thread::available_parallelism().map_or(2, |c| c.get()).min(n).min(12);
    kalka_here::thread::scope(|s| {
        for _ in 0..cores {
            s.spawn(|| {
                loop {
                    let i = next.fetch_add(1, Relaxed);
                    if i >= n {
                        return;
                    }
                    let got = job(i);
                    if let Ok(mut d) = done.lock() {
                        d.push((i, got))
                    }
                }
            });
        }
    });
    let mut done = done.into_inner().unwrap_or_else(|e| e.into_inner());
    done.sort_by_key(|d| d.0);
    done.into_iter().map(|d| d.1).collect()
}

/// A picture and its halves, down to one point.
struct Steps(Vec<Skin>);
impl Steps {
    fn of(s: &Skin) -> Steps {
        let mut all = vec![s.clone()];
        while let Some(l) = all.last().filter(|l| l.w > 1 || l.h > 1) {
            let (w, h) = ((l.w / 2).max(1), (l.h / 2).max(1));
            let at = |x: u32, y: u32| l.pixels[(y.min(l.h - 1) * l.w + x.min(l.w - 1)) as usize];
            let mut pixels = Vec::with_capacity((w * h) as usize);
            for y in 0..h {
                for x in 0..w {
                    let four = [at(x * 2, y * 2), at(x * 2 + 1, y * 2), at(x * 2, y * 2 + 1), at(x * 2 + 1, y * 2 + 1)];
                    pixels.push([0, 1, 2, 3].map(|c| (four.iter().map(|p| p[c] as u32).sum::<u32>() / 4) as u8))
                }
            }
            all.push(Skin { w, h, pixels })
        }
        Steps(all)
    }
    /// `area` is how much of the picture one point of the screen covers.
    fn at(&self, [u, v]: [f32; 2], area: f32) -> [f32; 4] {
        let whole = &self.0[0];
        let step = (0.5 * (area * whole.w as f32 * whole.h as f32).max(1e-9).log2() - 0.3).clamp(0.0, (self.0.len() - 1) as f32);
        let near = |i: usize| {
            let s = &self.0[i.min(self.0.len() - 1)];
            let (x, y) = ((u - u.floor()) * s.w as f32 - 0.5, (v - v.floor()) * s.h as f32 - 0.5);
            let (fx, fy) = (x - x.floor(), y - y.floor());
            let put = |v: f32, n: u32| (v.floor() as i64).rem_euclid(n as i64) as u32;
            let (x0, y0) = (put(x, s.w), put(y, s.h));
            let (x1, y1) = ((x0 + 1) % s.w, (y0 + 1) % s.h);
            let at = |x: u32, y: u32| s.pixels[(y * s.w + x) as usize].map(|v| v as f32 / 255.0);
            let (a, b, c, d) = (at(x0, y0), at(x1, y0), at(x0, y1), at(x1, y1));
            [0, 1, 2, 3].map(|i| (a[i] * (1.0 - fx) + b[i] * fx) * (1.0 - fy) + (c[i] * (1.0 - fx) + d[i] * fx) * fy)
        };
        let (i, t) = (step as usize, step.fract());
        let a = near(i);
        if t < 0.01 {
            return a;
        }
        let b = near(i + 1);
        [0, 1, 2, 3].map(|k| a[k] + (b[k] - a[k]) * t)
    }
}

/// How far an object reaches towards one side, as seen from there.
struct Reach {
    way: V3,
    side: V3,
    up: V3,
    n: usize,
    /// The half of the side of what is seen.
    wide: f32,
    far: Vec<f32>,
}
impl Reach {
    fn of(at: &[V3], faces: &[[u32; 3]], way: V3, n: usize, wide: f32) -> Reach {
        let (side, up) = across(way);
        let mut r = Reach { way, side, up, n, wide, far: vec![f32::MIN; n * n] };
        let flat: Vec<V3> = at.iter().map(|p| r.put(*p)).collect();
        for f in faces {
            let [a, b, c] = f.map(|i| flat[i as usize]);
            let area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
            if area.abs() < 1e-9 {
                continue;
            }
            let edge = |v: f32| (v.max(0.0) as usize).min(n - 1);
            let (lo, hi) = (a.least(b).least(c), a.most(b).most(c));
            let k = 1.0 / area;
            for y in edge(lo.y)..=edge(hi.y) {
                for x in edge(lo.x)..=edge(hi.x) {
                    let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
                    let wb = ((px - a.x) * (c.y - a.y) - (py - a.y) * (c.x - a.x)) * k;
                    let wc = ((b.x - a.x) * (py - a.y) - (b.y - a.y) * (px - a.x)) * k;
                    if wb >= 0.0 && wc >= 0.0 && wb + wc <= 1.0 {
                        let z = a.z + (b.z - a.z) * wb + (c.z - a.z) * wc;
                        let slot = &mut r.far[y * n + x];
                        *slot = slot.max(z)
                    }
                }
            }
        }
        r
    }
    fn put(&self, p: V3) -> V3 {
        let k = self.n as f32 * 0.5;
        v3((p.dot(self.side) / self.wide + 1.0) * k, (p.dot(self.up) / self.wide + 1.0) * k, p.dot(self.way))
    }
    /// From 0, hidden from that side, to 1. `soft` is how much deeper one must be to be hidden for good.
    fn sees(&self, p: V3, soft: f32) -> f32 {
        let q = self.put(p);
        let (x, y) = (q.x - 0.5, q.y - 0.5);
        let (fx, fy) = (x - x.floor(), y - y.floor());
        let at = |x: f32, y: f32| {
            if x < 0.0 || y < 0.0 || x >= self.n as f32 || y >= self.n as f32 {
                return 1.0;
            }
            1.0 - ((self.far[y as usize * self.n + x as usize] - q.z) / soft).clamp(0.0, 1.0)
        };
        let (x, y) = (x.floor(), y.floor());
        (at(x, y) * (1.0 - fx) + at(x + 1.0, y) * fx) * (1.0 - fy) + (at(x, y + 1.0) * (1.0 - fx) + at(x + 1.0, y + 1.0) * fx) * fy
    }
}
/// Two ways across `w`, square to each other.
fn across(w: V3) -> (V3, V3) {
    let side = if w.y.abs() > 0.95 { v3(1.0, 0.0, 0.0) } else { v3(0.0, 1.0, 0.0) }.cross(w).unit();
    (side, w.cross(side))
}

/// An object ready to be drawn, as often as it is turned.
pub struct Ready {
    at: Vec<V3>,
    normals: Vec<V3>,
    uv: Vec<[f32; 2]>,
    tints: Vec<V3>,
    faces: Vec<[u32; 3]>,
    /// What each face is made of.
    of: Vec<u32>,
    stuffs: Vec<Stuff>,
    skins: Vec<Steps>,
    around: OnceLock<Vec<Reach>>,
    moves: Option<Arc<Moves>>,
    /// The animation it is held for, and its middle and reach there: the same from its first moment to its last.
    held: Option<(Option<usize>, V3, f32)>,
}

/// Where the points fall within one point of the picture, in 256ths.
const DOTS: [(i64, i64); 4] = [(96, 32), (224, 96), (32, 160), (160, 224)];
const NONE: u32 = u32::MAX;
/// How much of the picture the ball fills.
const HELD: f32 = 0.92;

/// A corner on the picture.
#[derive(Clone, Copy)]
struct Spot {
    x: i64,
    y: i64,
    /// Greater is nearer; changes evenly across the picture.
    near: f32,
    /// One over the distance.
    w: f32,
}
/// A surface one sees through, over some of the dots of a point.
struct Veil {
    pixel: u32,
    dots: u8,
    near: f32,
    face: u32,
}
struct Eye {
    /// 0 is infinitely far.
    away: f32,
    k: f32,
    mid: (f32, f32),
}
impl Eye {
    fn of(look: &Look, w: usize, h: usize) -> Eye {
        let half = look.lens.to_radians() * 0.5;
        let k = w.min(h) as f32 * 0.5 * look.zoom * HELD;
        let mid = (w as f32 * 0.5, h as f32 * 0.5);
        if look.lens < 1.0 { Eye { away: 0.0, k, mid } } else { Eye { away: 1.0 / half.sin(), k: k / half.tan(), mid } }
    }
    fn spot(&self, p: V3) -> Spot {
        let (w, near) = if self.away == 0.0 { (1.0, p.z) } else { (1.0 / (self.away - p.z).max(0.05), 1.0 / (self.away - p.z).max(0.05)) };
        Spot { x: ((self.mid.0 + p.x * w * self.k) * 256.0).round() as i64, y: ((self.mid.1 - p.y * w * self.k) * 256.0).round() as i64, near, w }
    }
    /// From where one looks through a point of the picture, and which way.
    fn ray(&self, x: f32, y: f32) -> (V3, V3) {
        let (x, y) = ((x - self.mid.0) / self.k, (self.mid.1 - y) / self.k);
        if self.away == 0.0 { (v3(x, y, 4.0), v3(0.0, 0.0, -1.0)) } else { (v3(0.0, 0.0, self.away), v3(x, y, -1.0).unit()) }
    }
}

/// Lamps and walls, as the one who looks sees them.
struct Studio {
    key: V3,
    boxes: [(V3, V3, V3, [f32; 2], f32); 3],
    bright: f32,
}
impl Studio {
    fn of(look: &Look) -> Studio {
        let way = |around: f32, above: f32| {
            let ((s, c), (up, flat)) = (around.to_radians().sin_cos(), above.to_radians().sin_cos());
            v3(s * flat, up, c * flat)
        };
        let [a, b] = look.light;
        let lamp = |w: V3, half: [f32; 2], power: f32| {
            let (side, up) = across(w);
            (w, side, up, half, power)
        };
        let key = way(a, b);
        Studio { key, boxes: [lamp(key, [0.34, 0.34], 6.0), lamp(way(a + 135.0, 12.0), [0.16, 0.75], 3.2), lamp(way(a - 95.0, 5.0), [0.07, 0.6], 2.0)], bright: look.bright }
    }
    /// The walls alone.
    fn walls(d: V3) -> f32 {
        let t = d.y * 0.5 + 0.5;
        let t = t * t * (3.0 - 2.0 * t);
        0.2 + 0.75 * t
    }
    /// What a surface that is as rough as `rough` mirrors from a side.
    fn seen(&self, d: V3, rough: f32, key: f32) -> f32 {
        let wide = 0.02 + rough * rough * 1.1;
        let s = |x: f32| x / (1.0 + x * x).sqrt();
        let across = |x: f32, half: f32| 0.5 * (s((x + half) / wide) - s((x - half) / wide));
        let mut sum = Studio::walls(d) * 0.95;
        for (i, (w, side, up, half, power)) in self.boxes.iter().enumerate() {
            let front = (d.dot(*w) / wide.max(0.2)).clamp(0.0, 1.0);
            sum += across(d.dot(*side), half[0]) * across(d.dot(*up), half[1]) * power * front * if i == 0 { key } else { 1.0 }
        }
        sum * self.bright
    }
}

/// Khronos PBR Neutral: colours stay what they are, only what is too bright is brought back.
fn toned(c: V3) -> V3 {
    const START: f32 = 0.8 - 0.04;
    const FADE: f32 = 0.15;
    let least = c.x.min(c.y).min(c.z).max(0.0);
    let c = c - V3::all(if least < 0.08 { least - 6.25 * least * least } else { 0.04 });
    let peak = c.x.max(c.y).max(c.z);
    if peak < START {
        return c.most(V3::ZERO);
    }
    let d = 1.0 - START;
    let new = 1.0 - d * d / (peak + d - START);
    let g = 1.0 - 1.0 / (FADE * (peak - new) + 1.0);
    (c * (new / peak)).mix(V3::all(new), g).most(V3::ZERO)
}

/// The shadow under an object, on the floor it stands on.
struct Floor {
    n: usize,
    dark: Vec<f32>,
    level: f32,
    /// From how the one who looks sees it to how it lies.
    back: M4,
    up: V3,
}
impl Floor {
    const WIDE: f32 = 1.7;
}

/// All that lighting a point needs.
struct Scene<'a> {
    r: &'a Ready,
    at: Vec<V3>,
    normals: Vec<V3>,
    spots: Vec<Spot>,
    stuffs: Vec<Stuff>,
    eye: Eye,
    studio: Studio,
    turn: M4,
    key: Reach,
    around: Vec<(V3, f32, &'a Reach)>,
    /// Points on a disk, to soften the edge of the shadow.
    disk: Vec<(f32, f32)>,
}

impl Ready {
    pub fn new(m: &Model) -> Ready {
        let mut r = Ready { at: vec![], normals: vec![], uv: vec![], tints: vec![], faces: vec![], of: vec![], stuffs: m.stuffs.clone(), skins: share(m.skins.len(), |i| Steps::of(&m.skins[i])), around: OnceLock::new(), moves: m.moves.clone(), held: None };
        for s in &m.meshes {
            let from = r.at.len() as u32;
            let n = s.at.len();
            r.at.extend(&s.at);
            r.normals.extend(&s.normals);
            r.normals.resize(from as usize + n, V3::ZERO);
            r.uv.extend(&s.uv);
            r.uv.resize(from as usize + n, [0.0; 2]);
            r.tints.extend(&s.tints);
            r.tints.resize(from as usize + n, V3::all(1.0));
            r.faces.extend(s.faces.iter().filter(|f| f.iter().all(|i| (*i as usize) < n)).map(|f| f.map(|i| i + from)));
            r.of.resize(r.faces.len(), s.stuff.min(m.stuffs.len().saturating_sub(1)) as u32)
        }
        if r.stuffs.is_empty() {
            r.stuffs.push(Stuff::default())
        }
        r
    }
    /// About what it takes, in bytes.
    pub fn weight(&self) -> usize {
        self.at.len() * 44 + self.faces.len() * 16 + self.skins.iter().flat_map(|s| &s.0).map(|s| s.pixels.len() * 4).sum::<usize>() + 32 * 192 * 192 * 4
    }
    /// The colour its surfaces have most of, to start from when one gives it another.
    pub fn color(&self) -> V3 {
        self.of.first().map_or(V3::all(0.8), |i| self.stuffs[*i as usize].color)
    }

    /// The animations of its file.
    pub fn clips(&self) -> &[Clip] {
        self.moves.as_ref().map_or(&[], |m| &m.clips)
    }
    /// Takes the pose of a moment, in seconds of the file.
    pub fn pose(&mut self, motion: Motion, at: f32) {
        let Some(moves) = self.moves.clone() else { return };
        let clip = if let Motion::Clip(i) = motion { Some(i).filter(|i| *i < moves.clips.len()) } else { None };
        if self.held.is_none_or(|h| h.0 != clip) {
            let Some((mid, far)) = moves.bounds(clip) else { return };
            self.held = Some((clip, mid, far))
        } else if clip.is_none() {
            return;
        }
        let Some((_, mid, far)) = self.held else { return };
        let all = moves.pose(clip.map(|c| (c, at)));
        let k = 1.0 / far;
        self.at.clear();
        self.normals.clear();
        for (at, normals) in all {
            self.at.extend(at.into_iter().map(|p| if p.is_finite() { (p - mid) * k } else { V3::ZERO }));
            self.normals.extend(normals)
        }
        self.around = OnceLock::new()
    }

    fn around(&self) -> &[Reach] {
        self.around.get_or_init(|| {
            const N: usize = 32;
            share(N, |i| {
                // Evenly spread over the ball.
                let y = 1.0 - (i as f32 + 0.5) * 2.0 / N as f32;
                let (s, c) = (i as f32 * 2.399_963).sin_cos();
                let r = (1.0 - y * y).sqrt();
                Reach::of(&self.at, &self.faces, v3(c * r, y, s * r), 192, 1.02)
            })
        })
    }

    /// Red, green, blue and how much is there, a byte each. `None` once `stop` is set.
    pub fn draw(&self, look: &Look, w: usize, h: usize, stop: &AtomicBool) -> Option<Vec<u8>> {
        let (w, h) = (w.clamp(1, 4096), h.clamp(1, 4096));
        let turn = M4::turned(look.turn);
        let eye = Eye::of(look, w, h);
        let studio = Studio::of(look);
        let at: Vec<V3> = self.at.iter().map(|p| turn.on(*p)).collect();
        let normals = self.normals.iter().map(|n| turn.bend(*n)).collect();
        let spots: Vec<Spot> = at.iter().map(|p| eye.spot(*p)).collect();
        let key = Reach::of(&at, &self.faces, studio.key, 768, 1.02);
        let around = self.around().iter().map(|r| {
            let d = turn.bend(r.way);
            (d, Studio::walls(d), r)
        });
        let disk = (0..14).map(|i| {
            let ((s, c), r) = ((i as f32 * 2.399_963).sin_cos(), ((i as f32 + 0.5) / 14.0).sqrt());
            (s * r, c * r)
        });
        let s = Scene { r: self, stuffs: self.stuffs.iter().map(|s| look.dress(s)).collect(), around: around.collect(), disk: disk.collect(), at, normals, spots, eye, studio, turn, key };
        if stop.load(Relaxed) {
            return None;
        }
        let floor = (look.shadow > 0.0).then(|| self.floor(look)).flatten();
        // Rows go together, a few at a time.
        let rows = 24.min(h);
        let bands = h.div_ceil(rows);
        let mut bins: Vec<Vec<u32>> = vec![vec![]; bands];
        for (i, f) in self.faces.iter().enumerate() {
            let y = f.map(|i| s.spots[i as usize].y >> 8);
            let (lo, hi) = (y[0].min(y[1]).min(y[2]), y[0].max(y[1]).max(y[2]));
            if hi < 0 || lo >= h as i64 {
                continue;
            }
            for b in lo.max(0) as usize / rows..=(hi.min(h as i64 - 1) as usize / rows) {
                bins[b].push(i as u32)
            }
        }
        let parts = share(bands, |b| {
            if stop.load(Relaxed) {
                return vec![];
            }
            let from = b * rows;
            s.band(&bins[b], w, from, rows.min(h - from), h, look, floor.as_ref())
        });
        (!stop.load(Relaxed)).then(|| parts.concat())
    }

    fn floor(&self, look: &Look) -> Option<Floor> {
        const N: usize = 200;
        let lie = M4::turned([0.0, look.turn[1], look.turn[2]]);
        let tip = M4::turned([look.turn[0], 0.0, 0.0]);
        let up = tip.bend(v3(0.0, 1.0, 0.0));
        // Seen from the side or from below, a floor would be a line.
        if up.z < 0.02 {
            return None;
        }
        let at: Vec<V3> = self.at.iter().map(|p| lie.on(*p)).collect();
        let level = at.iter().fold(f32::MAX, |l, p| l.min(p.y));
        let under = Reach::of(&at, &self.faces, v3(0.0, -1.0, 0.0), N, Floor::WIDE);
        // The nearer to the floor, the darker.
        let mut dark: Vec<f32> = under.far.iter().map(|f| if *f == f32::MIN { 0.0 } else { (-(-f - level).max(0.0) * 2.6).exp() }).collect();
        let mut wide = dark.clone();
        soften(&mut dark, N, 4);
        soften(&mut wide, N, 13);
        dark.iter_mut().zip(wide).for_each(|(a, b)| *a = *a * 0.45 + b * 0.55);
        Some(Floor { n: N, dark, level, back: M4::turned([-look.turn[0], 0.0, 0.0]), up })
    }
}
/// Three passes of a plain mean are as good as a bell.
fn soften(v: &mut [f32], n: usize, r: usize) {
    let mut line = vec![0.0; n];
    for _ in 0..3 {
        for (step, next) in [(1, n), (n, 1)] {
            for i in 0..n {
                let from = i * next;
                let mut sum = 0.0;
                for k in 0..n + r {
                    if k < n {
                        sum += v[from + k * step]
                    }
                    if k > 2 * r {
                        sum -= v[from + (k - 2 * r - 1) * step]
                    }
                    if k >= r {
                        line[k - r] = sum / (2 * r + 1) as f32
                    }
                }
                for (k, l) in line.iter().enumerate() {
                    v[from + k * step] = *l
                }
            }
        }
    }
}
impl Floor {
    fn at(&self, eye: &Eye, x: f32, y: f32) -> f32 {
        let (from, way) = eye.ray(x, y);
        let down = way.dot(self.up);
        if down > -0.02 {
            return 0.0;
        }
        let p = self.back.on(from + way * ((self.level - from.dot(self.up)) / down));
        // The same sides as `Reach` gives what is seen from below.
        let (side, up) = across(v3(0.0, -1.0, 0.0));
        let put = |v: f32| (v / Floor::WIDE + 1.0) * self.n as f32 * 0.5 - 0.5;
        let (x, y) = (put(p.dot(side)), put(p.dot(up)));
        if !(x >= 0.0 && y >= 0.0 && x < self.n as f32 - 1.0 && y < self.n as f32 - 1.0) {
            return 0.0;
        }
        let (fx, fy, i) = (x.fract(), y.fract(), y as usize * self.n + x as usize);
        let d = &self.dark;
        ((d[i] * (1.0 - fx) + d[i + 1] * fx) * (1.0 - fy) + (d[i + self.n] * (1.0 - fx) + d[i + self.n + 1] * fx) * fy) * (self.up.z * 4.0).min(1.0)
    }
}

impl Scene<'_> {
    #[allow(clippy::too_many_arguments)]
    fn band(&self, faces: &[u32], w: usize, from: usize, rows: usize, h: usize, look: &Look, floor: Option<&Floor>) -> Vec<u8> {
        let mut near = vec![f32::MIN; w * rows * 4];
        let mut who = vec![NONE; w * rows * 4];
        let mut veils: Vec<Veil> = vec![];
        let clear = |f: u32| {
            let s = &self.stuffs[self.r.of[f as usize] as usize];
            s.through > 0.0 || s.see == See::Clear
        };
        for f in faces.iter().copied().filter(|f| !clear(*f)) {
            let cut = match self.stuffs[self.r.of[f as usize] as usize].see {
                See::Cut(at) => Some(at),
                _ => None,
            };
            self.cover(f, w, from, rows, |pixel, dot, z, x, y| {
                let i = pixel * 4 + dot;
                if z > near[i] && cut.is_none_or(|c| self.there(f, x, y) >= c) {
                    near[i] = z;
                    who[i] = f
                }
            })
        }
        for f in faces.iter().copied().filter(|f| clear(*f)) {
            self.cover(f, w, from, rows, |pixel, dot, z, _, _| {
                if z <= near[pixel * 4 + dot] {
                    return;
                }
                match veils.last_mut().filter(|v| v.face == f && v.pixel == pixel as u32) {
                    Some(v) => v.dots |= 1 << dot,
                    None => veils.push(Veil { pixel: pixel as u32, dots: 1 << dot, near: z, face: f }),
                }
            })
        }
        veils.sort_by(|a, b| a.pixel.cmp(&b.pixel).then(a.near.total_cmp(&b.near)));
        let mut veils = veils.iter().peekable();
        let mut out = Vec::with_capacity(w * rows * 4);
        let middle = |dots: u8, x: usize, y: usize| {
            let on = (0..4).filter(|d| dots & (1 << d) != 0).map(|d| DOTS[d]).fold((0, 0, 0), |a, d| (a.0 + d.0, a.1 + d.1, a.2 + 1));
            let n = on.2.max(1) as f32 * 256.0;
            (x as f32 + on.0 as f32 / n, y as f32 + on.1 as f32 / n, on.2 as f32 * 0.25)
        };
        // Small faces that go on from each other are lit as one: most points of a round thing have several.
        let same = |a: usize, b: usize| {
            let (f, g) = (who[a], who[b]);
            f == g || {
                let [f, g] = [f, g].map(|f| f as usize);
                let n = |f: usize| self.normals[self.r.faces[f][0] as usize];
                g != NONE as usize && self.r.of[f] == self.r.of[g] && (near[a] - near[b]).abs() < 0.03 && n(f).dot(n(g)) > 0.97
            }
        };
        for y in 0..rows {
            for x in 0..w {
                let pixel = y * w + x;
                let four = &who[pixel * 4..pixel * 4 + 4];
                let mut met = 0u8;
                let (mut color, mut full) = (V3::ZERO, 0.0f32);
                for d in 0..4 {
                    // Each surface once, however many dots it has.
                    if four[d] == NONE || met & 1 << d != 0 {
                        continue;
                    }
                    let dots = (d..4).filter(|e| met & 1 << e == 0 && same(pixel * 4 + d, pixel * 4 + e)).fold(0, |m, e| m | 1 << e);
                    met |= dots;
                    let (px, py, part) = middle(dots, x, from + y);
                    color = color + self.lit(four[d], px, py).0 * part;
                    full += part
                }
                if let Some(f) = floor.filter(|_| full < 1.0) {
                    let edge = |v: f32, n: usize| (v.min(n as f32 - v) / (n as f32 * 0.1)).clamp(0.0, 1.0);
                    let (px, py) = (x as f32 + 0.5, (from + y) as f32 + 0.5);
                    let dark = f.at(&self.eye, px, py) * look.shadow * edge(px, w) * edge(py, h);
                    full += (1.0 - full) * dark.min(1.0)
                }
                while let Some(v) = veils.next_if(|v| v.pixel as usize == pixel) {
                    let (px, py, part) = middle(v.dots, x, from + y);
                    let (c, a) = self.lit(v.face, px, py);
                    color = c * part + color * (1.0 - a * part);
                    full = a * part + full * (1.0 - a * part)
                }
                if full < 1.0 / 512.0 {
                    out.extend([0; 4]);
                    continue;
                }
                let c = color * (1.0 / full);
                out.extend([c.x, c.y, c.z].map(|v| (shown(v.clamp(0.0, 1.0)) * 255.0 + 0.5) as u8));
                out.push((full.min(1.0) * 255.0 + 0.5) as u8)
            }
        }
        out
    }

    /// Calls `f` with every dot of a face: the point, the dot, how near, and where.
    fn cover(&self, face: u32, w: usize, from: usize, rows: usize, mut f: impl FnMut(usize, usize, f32, f32, f32)) {
        let [a, mut b, mut c] = self.r.faces[face as usize].map(|i| self.spots[i as usize]);
        let mut area = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
        if area == 0 {
            return;
        }
        if area < 0 {
            std::mem::swap(&mut b, &mut c);
            area = -area
        }
        let (left, right) = ((a.x.min(b.x).min(c.x) >> 8).max(0), (a.x.max(b.x).max(c.x) >> 8).min(w as i64 - 1));
        let (top, low) = ((a.y.min(b.y).min(c.y) >> 8).max(from as i64), (a.y.max(b.y).max(c.y) >> 8).min((from + rows) as i64 - 1));
        let k = 1.0 / area as f32;
        // Whole numbers: two faces that share an edge leave no hole along it.
        let edge = |p: Spot, q: Spot, x: i64, y: i64| (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x);
        for y in top..=low {
            for x in left..=right {
                for (d, (dx, dy)) in DOTS.iter().enumerate() {
                    let (px, py) = (x * 256 + dx, y * 256 + dy);
                    let (wb, wc) = (edge(c, a, px, py), edge(a, b, px, py));
                    if wb < 0 || wc < 0 || wb + wc > area {
                        continue;
                    }
                    let z = a.near + (b.near - a.near) * (wb as f32 * k) + (c.near - a.near) * (wc as f32 * k);
                    f((y as usize - from) * w + x as usize, d, z, px as f32 / 256.0, py as f32 / 256.0)
                }
            }
        }
    }
    /// How much of each corner there is at a place, as in space.
    fn mix(&self, face: u32, x: f32, y: f32) -> ([usize; 3], [f32; 3], f32) {
        let f = self.r.faces[face as usize].map(|i| i as usize);
        let [a, b, c] = f.map(|i| self.spots[i]);
        let n = |v: i64| v as f32 / 256.0;
        let (ux, uy, vx, vy) = (n(b.x - a.x), n(b.y - a.y), n(c.x - a.x), n(c.y - a.y));
        let area = ux * vy - uy * vx;
        let (px, py) = (x - n(a.x), y - n(a.y));
        let (wb, wc) = ((px * vy - py * vx) / area, (ux * py - uy * px) / area);
        let m = [(1.0 - wb - wc).clamp(0.0, 1.0) * a.w, wb.clamp(0.0, 1.0) * b.w, wc.clamp(0.0, 1.0) * c.w];
        let k = 1.0 / (m[0] + m[1] + m[2]).max(1e-12);
        (f, m.map(|v| v * k), area.abs())
    }
    /// The place in the pictures, and how much of them a point of the screen covers there.
    fn on(&self, f: [usize; 3], m: [f32; 3], area: f32) -> ([f32; 2], f32) {
        let [a, b, c] = f.map(|i| self.r.uv[i]);
        let uv = [0, 1].map(|k| a[k] * m[0] + b[k] * m[1] + c[k] * m[2]);
        (uv, ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])).abs() / area.max(1e-6))
    }
    fn there(&self, face: u32, x: f32, y: f32) -> f32 {
        let s = &self.stuffs[self.r.of[face as usize] as usize];
        let Some(skin) = s.color_skin.and_then(|i| self.r.skins.get(i)) else { return s.alpha };
        let (f, m, area) = self.mix(face, x, y);
        let (uv, wide) = self.on(f, m, area);
        skin.at(uv, wide)[3] * s.alpha
    }

    /// The light a point sends, already toned and as much as it hides what is behind, and that much.
    fn lit(&self, face: u32, x: f32, y: f32) -> (V3, f32) {
        let s = &self.stuffs[self.r.of[face as usize] as usize];
        let (f, m, area) = self.mix(face, x, y);
        let sum = |v: &[V3]| v[f[0]] * m[0] + v[f[1]] * m[1] + v[f[2]] * m[2];
        let p = sum(&self.at);
        let (_, way) = self.eye.ray(x, y);
        let to = -way;
        let [a, b, c] = f.map(|i| self.at[i]);
        let flat = (b - a).cross(c - a).unit();
        let mut n = sum(&self.normals).unit();
        if n == V3::ZERO {
            n = flat
        }
        // Both sides of a sheet are lit.
        if flat.dot(to) * flat.dot(n) < 0.0 {
            n = -n
        }
        let (uv, wide) = self.on(f, m, area);
        let skin = |i: Option<usize>| i.and_then(|i| self.r.skins.get(i)).map(|s| s.at(uv, wide));
        let mut color = s.color * sum(&self.r.tints);
        let mut alpha = s.alpha;
        if let Some([r, g, b, a]) = skin(s.color_skin) {
            color = color * v3(linear(r), linear(g), linear(b));
            alpha *= a
        }
        let mut glow = s.glow;
        if let Some([r, g, b, _]) = skin(s.glow_skin) {
            glow = glow * v3(linear(r), linear(g), linear(b))
        }
        let how = if s.see == See::Clear { alpha } else { 1.0 };
        if s.plain {
            return (color * how, how);
        }
        let (mut rough, mut metal) = (s.rough, s.metal);
        if let Some([_, g, b, _]) = skin(s.rough_skin) {
            rough *= g;
            metal *= b
        }
        if let Some([x, y, z, _]) = skin(s.bump_skin) {
            // Which way the picture lies on the face.
            let [ua, ub, uc] = f.map(|i| self.r.uv[i]);
            let (e1, e2) = (b - a, c - a);
            let (d1, d2) = ([ub[0] - ua[0], ub[1] - ua[1]], [uc[0] - ua[0], uc[1] - ua[1]]);
            let det = d1[0] * d2[1] - d1[1] * d2[0];
            if det.abs() > 1e-12 {
                let t = (e1 * d2[1] - e2 * d1[1]) * det.signum();
                let t = (t - n * n.dot(t)).unit();
                let low = (e2 * d1[0] - e1 * d2[0]) * det.signum();
                let low = (low - n * n.dot(low) - t * t.dot(low)).unit();
                // Pictures count upwards, places in them downwards.
                n = (t * ((x * 2.0 - 1.0) * s.bump) - low * ((y * 2.0 - 1.0) * s.bump) + n * (z * 2.0 - 1.0).max(0.05)).unit()
            }
        }
        let rough = rough.clamp(0.03, 1.0);
        let facing = n.dot(to).max(0.001);
        // How much of the room it sees. The room turns about the object, the object stays.
        let own = {
            let (p, n) = (sum(&self.r.at), self.r.normals[f[0]] * m[0] + self.r.normals[f[1]] * m[1] + self.r.normals[f[2]] * m[2]);
            let n = if self.turn.bend(n).dot(flat) * flat.dot(to) < 0.0 { -n } else { n };
            p + n.unit() * 0.025
        };
        let (mut open, mut room, mut most) = (0.0, 0.0, 0.0);
        for (d, wall, reach) in &self.around {
            let k = n.dot(*d);
            if k > 0.0 {
                let sees = k * reach.sees(own, 0.05);
                open += sees;
                room += sees * wall;
                most += k
            }
        }
        let (open, room) = (open / f32::max(most, 1e-6), room / f32::max(most, 1e-6));
        let key = self.studio.key;
        let falls = n.dot(key);
        let mut lamp = 0.0;
        if falls > 0.0 {
            let from = p + flat * (0.012 * flat.dot(n).signum()) + n * 0.01;
            let seen: f32 = self.disk.iter().map(|(x, y)| self.key.sees(from + self.key.side * (x * 0.035) + self.key.up * (y * 0.035), 0.012)).sum();
            lamp = seen / self.disk.len() as f32
        }
        let base = color * (1.0 - metal);
        let fill = n.dot(self.studio.boxes[1].0).max(0.0) * 0.18 * open;
        let soft = base * ((room * 0.7 + falls.max(0.0) * lamp * 0.88 + fill) * self.studio.bright);
        let mirror = n * (2.0 * n.dot(to)) - to;
        let tint = V3::all(0.04).mix(color, metal);
        // How much a surface mirrors, rough or smooth, facing or not: Karis' fit.
        let (r0, r1, r2, r3) = (1.0 - rough, 0.0425 - 0.0275 * rough, 1.04 - 0.572 * rough, 0.022 * rough - 0.04);
        let k = (r0 * r0).min((-9.28 * facing).exp2()) * r0 + r1;
        let (scale, more) = (r2 - 1.04 * k, r3 + 1.04 * k);
        let shut = ((facing + open).powf(2.0) - 1.0 + open).clamp(0.0, 1.0);
        let key = if falls > 0.0 { lamp } else { 0.4 * open };
        let shine = (tint * scale + V3::all(more.max(0.0))) * (self.studio.seen(mirror, rough, key) * shut);
        if s.through > 0.0 {
            // What goes through is bent a little: the room shows in it, brighter at the rim.
            let bent = (way - n * 0.45).unit();
            let rim = (1.0 - facing).powi(3);
            let body = color * (self.studio.seen(bent, 0.35, 1.0) * 0.6);
            let hides = (0.16 + 0.5 * rim) * s.through + (1.0 - s.through);
            let c = toned(body + glow) * hides;
            let shine = toned(shine * 1.4);
            let a = shine.x.max(shine.y).max(shine.z);
            return (shine + c * (1.0 - a), a + hides * (1.0 - a));
        }
        // What shines is not made clear by what is clear.
        let body = toned(soft + shine + glow);
        if how >= 1.0 {
            return (body, 1.0);
        }
        let top = toned(shine);
        let a = top.x.max(top.y).max(top.z).min(1.0);
        let how = how + (1.0 - how) * a;
        (body * how, how)
    }
}
