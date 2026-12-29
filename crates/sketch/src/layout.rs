// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Groups that lay out what they hold: Sketch's smart layouts, and its stacks. A file says the way they
//! go, but the place of each layer too: a row or a column is made only where it gives those same places.
use crate::css::{Kind, frame};
use kalka_foreign::{Css, items, n4, num, on, px, word};
use serde_json::Value;

/// How near two places are to be one.
const NEAR: f64 = 0.51;

/// One place in the line: a layer, or those that stand side by side there, by hand.
pub struct Spot<'f> {
    pub held: Vec<&'f Value>,
    /// Around them, in the group.
    pub area: [f64; 4],
    /// The room before it, where it is not the same for all.
    pub margin: String,
}

pub struct Laid<'f> {
    row: bool,
    /// Its sides that are as long as what it holds.
    pub hug: [bool; 2],
    pub line: Vec<Spot<'f>>,
    /// What lies under and over all of that.
    pub under: Vec<&'f Value>,
    pub over: Vec<&'f Value>,
    css: Css,
}
impl Laid<'_> {
    pub fn kind(&self) -> Kind {
        if self.row { Kind::Row } else { Kind::Column }
    }
    pub fn css(&self) -> &str {
        &self.css.0
    }
}

/// Newer files say how a side is found: as it is, by what it holds, by the room there is.
fn sizing(n: &Value, wide: bool) -> i64 {
    num(&n[if wide { "horizontalSizing" } else { "verticalSizing" }], 0.0) as i64
}
const FIT: i64 = 1;
const FILL: i64 = 2;

pub fn laid(n: &Value) -> Option<Laid<'_>> {
    let g = &n["groupLayout"];
    let (row, stack) = match word(g, "_class") {
        "MSImmutableInferredGroupLayout" => (num(&g["axis"], 0.0) == 0.0, false),
        "MSImmutableFlexGroupLayout" => (num(&g["flexDirection"], 0.0) == 0.0, true),
        _ => return None,
    };
    let [_, _, w, h] = frame(n);
    let kids: Vec<&Value> = items(&n["layers"]).iter().filter(|k| on(k, "isVisible", true) && !matches!(word(k, "_class"), "slice" | "MSImmutableHotspotLayer")).collect();
    if kids.iter().any(|k| on(k, "hasClippingMask", false)) {
        return None;
    }
    // Start, end along the line, then across it.
    let span = |[x, y, w, h]: [f64; 4]| if row { [x, x + w, y, y + h] } else { [y, y + h, x, x + w] };
    let (long, wide) = if row { (w, h) } else { (h, w) };
    let around = |kids: &mut dyn Iterator<Item = &Value>| {
        let [a, b, c, d] = kids.map(frame).fold([f64::MAX, f64::MAX, f64::MIN, f64::MIN], |r, [x, y, w, h]| [r[0].min(x), r[1].min(y), r[2].max(x + w), r[3].max(y + h)]);
        [a, b, c - a, d - b]
    };
    // A ground is as long as all the others together, and longer than any.
    let is_ground = |k: &Value| {
        let [a, b, ..] = span(frame(k));
        let others = || kids.iter().copied().filter(|o| !std::ptr::eq(*o, k));
        let [c, d, ..] = span(around(&mut others()));
        others().next().is_some() && a <= c + NEAR && b >= d - NEAR && others().any(|o| { let [c, d, ..] = span(frame(o)); b - a > d - c + NEAR })
    };
    let (mut under, mut over, mut each) = (vec![], vec![], vec![]);
    for k in items(&n["layers"]) {
        let shows = kids.iter().any(|o| std::ptr::eq(*o, k));
        if shows && !is_ground(k) { each.push(k) } else if each.is_empty() { under.push(k) } else { over.push(k) }
    }
    if each.is_empty() || each.iter().any(|k| num(&k["rotation"], 0.0) != 0.0) {
        return None;
    }
    // Sorted by where they are, but drawn in their order.
    let mut sorted = each.clone();
    sorted.sort_by(|a, b| span(frame(a))[0].total_cmp(&span(frame(b))[0]));
    let mut line: Vec<Spot> = vec![];
    for k in sorted {
        match line.last_mut() {
            Some(s) if span(frame(k))[0] < span(s.area)[1] - NEAR => {
                s.held.push(k);
                s.area = around(&mut s.held.iter().copied())
            }
            _ => line.push(Spot { held: vec![k], area: frame(k), margin: String::new() }),
        }
    }
    if line.len() == 1 && each.len() > 1 {
        return None;
    }
    for s in &mut line {
        s.held = each.iter().copied().filter(|k| s.held.iter().any(|h| std::ptr::eq(*h, *k))).collect()
    }
    let spans: Vec<[f64; 4]> = line.iter().map(|s| span(s.area)).collect();
    let across = spans.iter().fold([f64::MAX, f64::MIN], |r, s| [r[0].min(s[2]), r[1].max(s[3])]);
    let pad = [spans[0][0], long - spans[spans.len() - 1][1], across[0], wide - across[1]];
    if pad.iter().any(|p| *p < -NEAR) {
        return None;
    }
    let gaps: Vec<f64> = spans.windows(2).map(|p| (p[1][0] - p[0][1]).max(0.0)).collect();
    let even = gaps.windows(2).all(|g| (g[0] - g[1]).abs() < NEAR);
    let all = |f: &dyn Fn(&[f64; 4]) -> f64| spans.iter().all(|s| f(s).abs() < NEAR);
    let middle = (across[0] + across[1]) / 2.0;
    let side = if all(&|s| s[2] - across[0]) {
        "flex-start"
    } else if all(&|s| (s[2] + s[3]) / 2.0 - middle) {
        "center"
    } else if all(&|s| s[3] - across[1]) {
        "flex-end"
    } else {
        ""
    };
    let mut css = Css::default();
    css.put("display", "flex");
    css.put("flex-direction", if row { "" } else { "column" });
    css.put("align-items", if side.is_empty() { "flex-start" } else { side });
    if even && gaps.first().is_some_and(|g| *g > 0.0) {
        css.put("gap", px(gaps[0]))
    }
    let pad = if row { [pad[2], pad[1], pad[3], pad[0]] } else { [pad[0], pad[3], pad[1], pad[2]] }.map(|p| n4(p.max(0.0)));
    if pad.iter().any(|p| p != "0") {
        css.put("padding", pad.map(|p| p + "px").join(" "))
    }
    let least = num(&g["minSize"], 0.0);
    if !stack && least > 0.0 {
        css.put(if row { "min-width" } else { "min-height" }, px(least))
    }
    for (i, (spot, s)) in line.iter_mut().zip(&spans).enumerate() {
        let mut css = Css::default();
        if !even && i > 0 && gaps[i - 1] > 0.0 {
            css.put(if row { "margin-left" } else { "margin-top" }, px(gaps[i - 1]))
        }
        if side.is_empty() && s[2] - across[0] > 0.0 {
            // One that grows towards the start keeps its end in place.
            if !row && matches!(spot.held[..], [one] if anchor(one) == 2) {
                css.put("margin-left", "auto");
                css.put("margin-right", px(across[1] - s[3]))
            } else {
                css.put(if row { "margin-top" } else { "margin-left" }, px(s[2] - across[0]))
            }
        }
        spot.margin = css.0
    }
    let hug = if stack { [sizing(n, true) == FIT, sizing(n, false) == FIT] } else { [row, !row] };
    Some(Laid { row, hug, line, under, over, css })
}

/// The end that a layer keeps in its place when what it holds makes it longer: 1 for its middle, 2 for the last.
pub fn anchor(n: &Value) -> i64 {
    num(&n["groupLayout"]["layoutAnchor"], 0.0) as i64
}

/// What a layer in a line takes of the room left there.
pub fn stretch(n: &Value, row: bool, css: &mut Css) {
    if sizing(n, row) == FILL {
        css.put("flex-grow", "1")
    }
    if sizing(n, !row) == FILL {
        css.put("align-self", "stretch")
    }
}
