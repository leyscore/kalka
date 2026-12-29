//! Animations written in an SVG drawing (animate, set, animateTransform, animateMotion), frozen at an instant:
//! those that end are shown at their end, those that run forever at their start.
use crate::dom::{Dom, Kind, NodeId, Ns};
use crate::hash::HashMap;
use std::rc::Rc;

/// Replaced attributes, by element.
pub type Over = Rc<HashMap<NodeId, Vec<(String, String)>>>;

const LATE: f32 = 60.0;

/// Duration in seconds. None: event or unknown syntax.
fn clock(s: &str) -> Option<f32> {
    let s = s.trim().trim_start_matches('+');
    if s.contains(':') {
        return s.split(':').try_fold(0.0, |a, x| Some(a * 60.0 + x.trim().parse::<f32>().ok()?));
    }
    let (n, k) = [("ms", 0.001), ("min", 60.0), ("s", 1.0), ("h", 3600.0)].iter().find_map(|(u, k)| s.strip_suffix(u).map(|n| (n, *k))).unwrap_or((s, 1.0));
    n.trim().parse::<f32>().ok().map(|v| v * k)
}
/// The target node: href, otherwise the parent.
fn target(d: &Dom, ids: &HashMap<&str, NodeId>, n: NodeId) -> Option<NodeId> {
    match d.attr(n, "href").or(d.attr(n, "xlink:href")) {
        Some(h) => ids.get(h.strip_prefix('#')?).copied(),
        None => d.parent_elem(n),
    }
}
/// Moment shown: `Some(false)` at the start, `Some(true)` at the end, None: the animation is not seen.
fn moment(d: &Dom, n: NodeId, set: bool) -> Option<bool> {
    let a = |k: &str| d.attr(n, k).map(str::trim);
    let begin = match a("begin") {
        None => 0.0,
        Some(b) => b.split(';').filter_map(clock).fold(f32::MAX, f32::min),
    };
    if begin == f32::MAX {
        return None;
    }
    let dur = a("dur").filter(|v| *v != "indefinite").and_then(clock).filter(|v| *v > 0.0);
    let rep = a("repeatCount").map(|r| if r == "indefinite" { f32::INFINITY } else { r.parse().unwrap_or(1.0) });
    let lim = a("repeatDur").map(|r| if r == "indefinite" { f32::INFINITY } else { clock(r).unwrap_or(f32::INFINITY) });
    let Some(dur) = dur else {
        // Without a duration, only `set` acts
        return (set && begin <= 0.0).then_some(false);
    };
    let total = match (rep, lim) {
        (None, None) => dur,
        (Some(r), None) => dur * r,
        (None, Some(l)) => l,
        (Some(r), Some(l)) => (dur * r).min(l),
    };
    if begin + total < LATE {
        return (a("fill") == Some("freeze")).then_some(true);
    }
    (begin <= 0.0).then_some(false)
}
/// First or last value.
fn value<'a>(d: &'a Dom, n: NodeId, end: bool) -> Option<&'a str> {
    if let Some(v) = d.attr(n, "values") {
        let mut l = v.split(';').map(str::trim).filter(|v| !v.is_empty());
        return if end { l.next_back() } else { l.next() };
    }
    d.attr(n, if end { "to" } else { "from" }).map(str::trim)
}
/// Displacement along a path, written as a `transform`.
fn motion(d: &Dom, ids: &HashMap<&str, NodeId>, n: NodeId, end: bool) -> Option<String> {
    let of = d.nodes[n].children.iter().find(|&&c| d.elem(c).is_some_and(|e| e.name == "mpath"));
    let line = match of {
        Some(&m) => {
            let p = *ids.get(d.attr(m, "href").or(d.attr(m, "xlink:href"))?.trim().strip_prefix('#')?)?;
            // The CSS property `d` comes before the attribute
            let own = d.attr(p, "style").and_then(|s| s.split_once("path(").filter(|x| x.0.trim_end().ends_with("d:")).map(|x| x.1.trim_start()));
            let own = own.and_then(|s| {
                let q = s.chars().next()?;
                s[1..].split_once(q).map(|x| x.0)
            });
            own.or(d.attr(p, "d"))?.to_string()
        }
        None => match d.attr(n, "path") {
            Some(p) => p.to_string(),
            None => format!("M{}", value(d, n, end)?),
        },
    };
    let p = crate::svg::path(&line);
    let l = crate::stroke::path_len(&p);
    let at = d.attr(n, "keyPoints").and_then(|k| {
        let mut l = k.split(';').filter_map(|v| v.trim().parse::<f32>().ok());
        if end { l.next_back() } else { l.next() }
    });
    let at = at.unwrap_or(if end { 1.0 } else { 0.0 }).clamp(0.0, 1.0);
    let (x, y, a) = match crate::stroke::point_at(&p, l * at) {
        Some(q) => q,
        None => match p.first()? {
            crate::fonts::Seg::M(x, y) => (*x, *y, 0.0),
            _ => return None,
        },
    };
    let a = match d.attr(n, "rotate").map(str::trim) {
        Some("auto") => a.to_degrees(),
        Some("auto-reverse") => a.to_degrees() + 180.0,
        Some(v) => v.parse().unwrap_or(0.0),
        None => 0.0,
    };
    Some(format!("translate({x},{y}) rotate({a})"))
}
/// Reads the animations of the document and records the state shown.
pub fn freeze(d: &mut Dom) {
    let kind = |k: &Kind| match k {
        Kind::Element(e) if e.ns == Ns::Svg => match e.name.as_str() {
            "animate" => 1,
            "set" => 2,
            "animateTransform" => 3,
            "animateMotion" => 4,
            _ => 0,
        },
        _ => 0,
    };
    let l: Vec<(NodeId, u8)> = d.nodes.iter().enumerate().map(|(i, n)| (i, kind(&n.kind))).filter(|x| x.1 > 0).collect();
    if l.is_empty() {
        return;
    }
    let mut ids: HashMap<&str, NodeId> = Default::default();
    for (i, n) in d.nodes.iter().enumerate() {
        if let Kind::Element(e) = &n.kind {
            if let Some(v) = e.attr("id") {
                ids.entry(v).or_insert(i);
            }
        }
    }
    let mut o: HashMap<NodeId, Vec<(String, String)>> = Default::default();
    let mut moves: Vec<(NodeId, String)> = vec![];
    for (n, k) in l {
        let Some(t) = target(d, &ids, n) else { continue };
        let Some(end) = moment(d, n, k == 2) else { continue };
        let sum = d.attr(n, "additive") == Some("sum");
        let (name, v) = match k {
            4 => {
                if let Some(m) = motion(d, &ids, n, end) {
                    moves.push((t, m))
                }
                continue;
            }
            3 => {
                let kind = d.attr(n, "type").unwrap_or("translate");
                let (Some(v), true) = (value(d, n, end), matches!(kind, "translate" | "scale" | "rotate" | "skewX" | "skewY")) else { continue };
                ("transform", format!("{kind}({v})"))
            }
            k => {
                let v = if k == 2 { d.attr(n, "to") } else { value(d, n, end) };
                let (Some(a), Some(v)) = (d.attr(n, "attributeName"), v) else { continue };
                // An addition requires the base value: left as is
                if sum || matches!(a, "id" | "class" | "style" | "href" | "xlink:href") {
                    continue;
                }
                (a, v.to_string())
            }
        };
        let e = o.entry(t).or_default();
        let v = if k == 3 && sum {
            let b = e.iter().find(|x| x.0 == name).map(|x| x.1.as_str()).or(d.attr(t, name)).unwrap_or("");
            format!("{b} {v}")
        } else {
            v
        };
        e.retain(|x| x.0 != name);
        e.push((name.into(), v))
    }
    for (t, m) in moves {
        let e = o.entry(t).or_default();
        let b = e.iter().find(|x| x.0 == "transform").map(|x| x.1.clone()).or(d.attr(t, "transform").map(|s| s.into())).unwrap_or_default();
        e.retain(|x| x.0 != "transform");
        e.push(("transform".into(), format!("{m} {b}")))
    }
    if !o.is_empty() {
        d.over = Some(Rc::new(o))
    }
}
