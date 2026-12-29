// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The text of a layer, and what moves its letters one after another.
use crate::shapes::{outline, read};
use crate::value::{Anim, num};
use crate::{Lottie, Out, css_color, safe};
use kalka_vector::{Matrix, Path};
use serde_json::Value as Json;
use std::collections::HashMap;
use std::fmt::Write;

/// A letter drawn a hundred high, and how far the next one is.
pub struct Letter {
    path: Path,
    wide: f64,
}
pub fn letters(j: &Json) -> HashMap<(String, String), Letter> {
    let one = |c: &Json| {
        let key = (format!("{} {}", c["fFamily"].as_str()?, c["style"].as_str().unwrap_or("").to_lowercase()), c["ch"].as_str()?.to_string());
        Some((key, Letter { path: outline(&read(&c["data"]["shapes"], 0)), wide: num(&c["w"])? }))
    };
    j.as_array().into_iter().flatten().filter_map(one).collect()
}

#[derive(Default)]
struct Words {
    text: String,
    font: String,
    size: f64,
    color: Option<Vec<f64>>,
    line_color: Option<String>,
    line_wide: f64,
    line: f64,
    spacing: f64,
    /// 0 from the left, 1 to the right, 2 in the middle.
    side: usize,
    rise: f64,
}
pub struct Text {
    said: Vec<(f64, Words)>,
    moves: Vec<Moving>,
    /// What letters turn and grow around: 1 themselves, 2 their word, 3 their line, 4 all; and where in it.
    around: usize,
    middle: Anim,
}
/// What some of the letters do.
struct Moving {
    from: Anim,
    to: Option<Anim>,
    shift: Anim,
    amount: Anim,
    /// How it eases at its two ends.
    ease: [Anim; 2],
    /// Its ends are places, and not parts of a hundred.
    counts: bool,
    /// Counted in 1 letters, 2 letters but spaces, 3 words, 4 lines.
    by: usize,
    /// 1 square, 2 up, 3 down, 4 triangle, 5 round, 6 smooth.
    kind: usize,
    any_order: bool,
    at: Anim,
    scale: Anim,
    turn: Anim,
    opacity: Anim,
    spacing: Anim,
    color: Anim,
}
impl Moving {
    fn read(j: &Json) -> Moving {
        let (s, a) = (&j["s"], &j["a"]);
        let which = |k: &str| num(&s[k]).map_or(1, |v| v.clamp(0.0, 10.0) as usize);
        let of = |j: &Json, k: &str| Anim::read(&j[k]);
        let (at, scale, turn, opacity) = (of(a, "p"), of(a, "s"), of(a, "r"), of(a, "o"));
        let to = s.get("e").map(Anim::read).filter(|a| !a.is_empty());
        Moving { from: of(s, "s"), to, shift: of(s, "o"), amount: of(s, "a"), ease: [of(s, "ne"), of(s, "xe")], counts: which("r") == 2, by: which("b"), kind: which("sh"), any_order: num(&s["rn"]) == Some(1.0), at, scale, turn, opacity, spacing: of(a, "t"), color: of(a, "fc") }
    }
    /// How much of it is for the letter, word or line of this number.
    fn part(&self, n: usize, of: usize, t: f64) -> f64 {
        let k = if self.counts { 1.0 } else { of as f64 / 100.0 };
        let shift = self.shift.one(t, 0.0);
        let to = self.to.as_ref().map_or(if self.counts { of as f64 } else { 100.0 }, |e| e.one(t, 100.0));
        let (a, b) = ((self.from.one(t, 0.0) + shift) * k, (to + shift) * k);
        let (a, b, n) = (a.min(b), a.max(b), n as f64);
        let long = b - a;
        let along = if long > 0.0 { ((n + 0.5 - a) / long).clamp(0.0, 1.0) } else { f64::from(u8::from(n >= b)) };
        let part = match self.kind {
            2 => along,
            3 => 1.0 - along,
            4..=6 if long <= 0.0 => 0.0,
            4 => 1.0 - (along * 2.0 - 1.0).abs(),
            5 => (1.0 - (along * 2.0 - 1.0).powi(2)).max(0.0).sqrt(),
            6 => (1.0 - (along * std::f64::consts::TAU).cos()) / 2.0,
            _ => (b.min(n + 1.0) - a.max(n)).clamp(0.0, 1.0),
        };
        let [low, high] = [0, 1].map(|i| self.ease[i].one(t, 0.0) / 100.0);
        let eased = if self.kind != 1 && (low != 0.0 || high != 0.0) {
            crate::value::eased((low.max(0.0), (-low).max(0.0)), (1.0 - high.max(0.0), 1.0 + high.min(0.0)), part)
        } else {
            part
        };
        eased * self.amount.one(t, 100.0) / 100.0
    }
}

/// A letter in its line.
struct Set<'a> {
    of: Option<&'a Letter>,
    /// Which letter, letter but spaces, word and line it is.
    n: [usize; 4],
    wide: f64,
    x: f64,
}

impl Text {
    pub fn read(j: &Json) -> Text {
        let one = |k: &Json| {
            let s = &k["s"];
            let size = num(&s["s"]).unwrap_or(16.0);
            let numbers = |j: &Json| j.as_array().map(|a| a.iter().map(|v| num(v).unwrap_or(0.0)).collect::<Vec<_>>());
            let words = Words {
                text: s["t"].as_str()?.into(),
                font: s["f"].as_str().unwrap_or("").into(),
                size,
                color: numbers(&s["fc"]),
                line_color: numbers(&s["sc"]).map(|c| css_color(&c)),
                line_wide: num(&s["sw"]).unwrap_or(0.0).max(0.0),
                line: num(&s["lh"]).unwrap_or(size * 1.2),
                spacing: num(&s["tr"]).unwrap_or(0.0),
                side: num(&s["j"]).unwrap_or(0.0) as usize,
                rise: num(&s["ls"]).unwrap_or(0.0),
            };
            Some((num(&k["t"]).unwrap_or(0.0), words))
        };
        let list = |j: &Json| j.as_array().cloned().unwrap_or_default();
        Text {
            said: list(&j["d"]["k"]).iter().filter_map(one).collect(),
            moves: list(&j["a"]).iter().map(Moving::read).collect(),
            around: num(&j["m"]["g"]).unwrap_or(1.0) as usize,
            middle: Anim::read(&j["m"]["a"]),
        }
    }
    pub(crate) fn write(&self, of: &Lottie, t: f64, out: &mut Out) {
        let n = self.said.partition_point(|k| k.0 <= t).max(1) - 1;
        let Some((_, w)) = self.said.get(n) else { return };
        let usual = (w.font.split('-').next().unwrap_or("").to_string(), 400, false);
        let font = of.fonts.get(&w.font).unwrap_or(&usual);
        let lines: Vec<&str> = w.text.trim_end_matches(['\r', '\n', '\u{3}']).split(['\r', '\n', '\u{3}']).collect();
        // The file brings its letters, or the font is asked for by its name.
        let letters: Option<Vec<Vec<Option<&Letter>>>> = lines.iter().map(|l| l.chars().map(|c| of.letter(&w.font, &font.0, c)).collect()).collect();
        match letters {
            Some(l) if !of.letters.is_empty() => self.drawn(w, &lines, &l, t, out),
            _ => plain(w, font, &lines, out),
        }
    }
    fn drawn(&self, w: &Words, lines: &[&str], letters: &[Vec<Option<&Letter>>], t: f64, out: &mut Out) {
        let mut n = [0; 4];
        let mut all: Vec<Vec<Set>> = vec![];
        for (text, line) in lines.iter().zip(letters) {
            let set = |(c, of): (char, &Option<_>)| {
                let of: Option<&Letter> = *of;
                let s = Set { of, n, wide: of.map_or(0.0, |l| l.wide) * w.size / 100.0, x: 0.0 };
                n[0] += 1;
                if c.is_whitespace() { n[2] += 1 } else { n[1] += 1 }
                s
            };
            all.push(text.chars().zip(line).map(set).collect());
            n[2] += 1;
            n[3] += 1
        }
        let part = |m: &Moving, s: &Set| {
            let i = m.by.clamp(1, 4) - 1;
            let own = if m.any_order { shuffled(s.n[i], n[i]) } else { s.n[i] };
            m.part(own, n[i], t)
        };
        let middle = self.middle.two(t, 0.0);
        let high = w.size * 0.714;
        let mut from = 0.0;
        let mut words: HashMap<usize, (f64, f64)> = HashMap::new();
        for line in &mut all {
            let mut x = 0.0;
            for s in line.iter_mut() {
                s.x = x;
                let e = words.entry(s.n[2]).or_insert((x, x));
                e.1 = e.1.max(x + s.wide);
                x += s.wide + w.spacing * w.size / 1000.0 + self.moves.iter().map(|m| m.spacing.one(t, 0.0) * part(m, s)).sum::<f64>()
            }
            from = f64::max(from, x)
        }
        for (i, line) in all.iter().enumerate() {
            let wide = line.last().map_or(0.0, |s| s.x + s.wide);
            let left = [0.0, -wide, -wide / 2.0][w.side.min(2)];
            let y = i as f64 * w.line - w.rise;
            for s in line {
                let Some(l) = s.of.filter(|l| !l.path.is_empty()) else { continue };
                let (a, b) = match self.around {
                    2 => words.get(&s.n[2]).copied().unwrap_or((s.x, s.x + s.wide)),
                    3 => (0.0, wide),
                    4 => (0.0, from),
                    _ => (s.x, s.x + s.wide),
                };
                let (ax, ay) = ((a + b) / 2.0 + (b - a) * middle.0 / 200.0 + left, high * middle.1 / 100.0 + y);
                let (mut go, mut grow, mut turn, mut seen) = ((0.0, 0.0), (1.0, 1.0), 0.0, 1.0);
                let mut color = w.color.clone();
                for m in &self.moves {
                    let k = part(m, s);
                    let ((px, py), (sx, sy)) = (m.at.two(t, 0.0), m.scale.two(t, 100.0));
                    go = (go.0 + px * k, go.1 + py * k);
                    grow = (grow.0 * (1.0 + (sx / 100.0 - 1.0) * k), grow.1 * (1.0 + (sy / 100.0 - 1.0) * k));
                    turn += m.turn.one(t, 0.0) * k;
                    if !m.opacity.is_empty() {
                        // Twice by how much of it is there, as every player of these files does.
                        let k = k.clamp(0.0, 1.0);
                        seen += (m.opacity.one(t, 100.0) / 100.0 * k - seen) * k
                    }
                    if let Some(c) = color.as_mut().filter(|_| !m.color.is_empty()) {
                        c.iter_mut().zip(m.color.at(t)).for_each(|(a, b)| *a += (b - *a) * k)
                    }
                }
                if seen <= 0.001 {
                    continue;
                }
                let by = Matrix::moved(ax + go.0, ay + go.1) * Matrix::turn(turn) * Matrix::scale(grow.0, grow.1) * Matrix::moved(left + s.x - ax, y - ay) * Matrix::scale(w.size / 100.0, w.size / 100.0);
                let Matrix { a, b, c, d, e, f } = by;
                let _ = write!(out.body, "<path transform=\"matrix({a:.5} {b:.5} {c:.5} {d:.5} {e:.3} {f:.3})\" opacity=\"{:.3}\" d=\"{}\"", seen.min(1.0), l.path.write());
                look(w, color.as_deref(), 100.0 / w.size.max(0.01), out);
                out.body.push_str("/>")
            }
        }
    }
}
/// What letters are painted with; `k` is how much bigger than they show they are drawn.
fn look(w: &Words, color: Option<&[f64]>, k: f64, out: &mut Out) {
    let _ = write!(out.body, " fill=\"{}\"", color.map_or("none".into(), css_color));
    if let Some(c) = w.line_color.as_ref().filter(|_| w.line_wide > 0.0) {
        let _ = write!(out.body, " stroke=\"{c}\" stroke-width=\"{:.3}\" stroke-linejoin=\"round\"", w.line_wide * k);
    }
}
fn plain(w: &Words, (family, weight, leans): &(String, u32, bool), lines: &[&str], out: &mut Out) {
    for (i, line) in lines.iter().enumerate().filter(|l| !l.1.trim().is_empty()) {
        let _ = write!(
            out.body,
            "<text x=\"0\" y=\"{:.3}\" font-family=\"{}, Inter, sans-serif\" font-weight=\"{weight}\" font-style=\"{}\" font-size=\"{:.3}\" letter-spacing=\"{:.3}\" text-anchor=\"{}\" xml:space=\"preserve\"",
            i as f64 * w.line - w.rise,
            safe(family),
            if *leans { "italic" } else { "normal" },
            w.size,
            w.spacing * w.size / 1000.0,
            ["start", "end", "middle"][w.side.min(2)]
        );
        look(w, w.color.as_deref(), 1.0, out);
        let _ = write!(out.body, ">{}</text>", safe(line));
    }
}
/// The same mixed order each time, where every number comes once.
fn shuffled(n: usize, of: usize) -> usize {
    let mut all: Vec<usize> = (0..of).collect();
    let mut seed = 0x9e37_79b9_u64;
    for i in (1..of).rev() {
        seed = seed.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
        all.swap(i, (seed >> 33) as usize % (i + 1))
    }
    all.get(n).copied().unwrap_or(n)
}
impl Lottie {
    /// `None` when the file does not bring this letter; a space needs no drawing.
    #[expect(clippy::option_option)]
    fn letter(&self, font: &str, family: &str, c: char) -> Option<Option<&Letter>> {
        let style = self.styles.get(font).map_or("", |s| s);
        let key = (format!("{family} {style}"), c.to_string());
        match self.letters.get(&key) {
            Some(l) => Some(Some(l)),
            None if c.is_whitespace() => Some(None),
            None => None,
        }
    }
}
