// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How the props of a vector tell its stroke's widths, its brush, and the points of its path.
use crate::props::{num, num_of};
use kalka_vector::{Brush, Loop, Mirror, Path, Pt, Seg, Tip, Width, pt, threads};
use serde_json::{Value, json};

pub const WIDTHS: &str = "strokeWidthProfile";
pub const BRUSH: &str = "strokeBrush";
pub const POINTS: &str = "vectorNetwork";

/// The widths told along a vector's stroke; none for a plain one.
pub fn read_widths(said: &Value) -> Vec<Width> {
    let one = |v: &Value| {
        let n = |k: &str, other: f32| f64::from(num_of(v.get(k), other));
        Width { at: n("position", 0.0).clamp(0.0, 1.0), left: n("ascent", 0.5).max(0.0), right: n("descent", 0.5).max(0.0) }
    };
    let mut out: Vec<Width> = said.as_array().into_iter().flatten().take(200).map(one).collect();
    out.sort_by(|a, b| a.at.total_cmp(&b.at));
    out
}
/// The brush a vector's stroke is drawn with.
pub fn read_brush(v: &Value) -> Option<Brush> {
    let scatters = match v.get("type")?.as_str()? {
        "SCATTER" => true,
        "STRETCH" => false,
        _ => return None,
    };
    let b = Brush::new(Tip::of(v.get("id").and_then(Value::as_str).unwrap_or(""), scatters));
    let n = |k: &str, other: f64| f64::from(num_of(v.get(k), other as f32));
    Some(Brush {
        gap: n("gap", b.gap).max(0.0),
        wiggle: n("wiggle", 0.0),
        size_jitter: n("sizeJitter", 0.0).clamp(0.0, 1.0),
        angle_jitter: n("angularJitter", 0.0).clamp(0.0, 1.0),
        rotation: n("rotation", 0.0),
        reverse: v.get("reverse") == Some(&Value::Bool(true)),
        seed: v.get("seed").and_then(Value::as_f64).unwrap_or(1.0) as u32,
        ..b
    })
}

/// A path as the official app keeps one: its points, and what goes from one to another.
pub fn write_points(p: &Path, filled: bool) -> Value {
    let n = |v: f64| num(v as f32);
    let (mut points, mut segs, mut rings) = (vec![], vec![], vec![]);
    for t in threads(p) {
        let first = points.len();
        for k in &t.knots {
            let mirror = match k.mirror {
                Mirror::Free => "NONE",
                Mirror::Angle => "ANGLE",
                Mirror::Both => "ANGLE_AND_LENGTH",
            };
            points.push(json!({ "handleMirroring": mirror, "x": n(k.at.x), "y": n(k.at.y) }))
        }
        if t.closed {
            rings.push((segs.len()..segs.len() + t.segs()).collect::<Vec<_>>())
        }
        for i in 0..t.segs() {
            let to = (i + 1) % t.knots.len();
            let (a, b) = (t.knots[i].out, t.knots[to].into);
            segs.push(json!({ "start": first + i, "end": first + to, "tangentStart": { "x": n(a.x), "y": n(a.y) }, "tangentEnd": { "x": n(b.x), "y": n(b.y) } }))
        }
    }
    let regions = if filled && !rings.is_empty() { json!([{ "loops": rings, "windingRule": "NONZERO" }]) } else { json!([]) };
    json!({ "regions": regions, "segments": segs, "vertices": points })
}
pub fn read_points(v: &Value) -> Path {
    let list = |k: &str| v.get(k).and_then(Value::as_array).into_iter().flatten();
    let point = |v: Option<&Value>| pt(num_of(v.and_then(|v| v.get("x")), 0.0), num_of(v.and_then(|v| v.get("y")), 0.0));
    let points: Vec<Pt> = list("vertices").map(|v| point(Some(v))).collect();
    let mut out = Path::default();
    let mut last = None;
    for s in list("segments") {
        let end = |k: &str| s.get(k).and_then(Value::as_u64).map(|i| i as usize);
        let (Some(from), Some(to)) = (end("start"), end("end")) else { continue };
        let (Some(a), Some(b)) = (points.get(from), points.get(to)) else { continue };
        let (ahead, behind) = (point(s.get("tangentStart")), point(s.get("tangentEnd")));
        if last != Some(from) || out.loops.last().is_none_or(|l| l.closed) {
            out.loops.push(Loop::default())
        }
        if let Some(l) = out.loops.last_mut() {
            l.segs.push(if ahead.len() + behind.len() < 1e-9 { Seg::line(*a, *b) } else { Seg::curve(*a, *a + ahead, *b + behind, *b) });
            l.closed = l.segs[0].a == *b
        }
        last = Some(to)
    }
    out
}
