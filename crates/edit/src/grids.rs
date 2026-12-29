// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layout guides: the squares, columns and rows a frame shows over its content, as the official app
//! keeps them in `layoutGrids`.
use kalka_doc::{Doc, Id};
use kalka_style::{Rgba, props};
use serde_json::Value;

#[derive(Clone, Debug, PartialEq)]
pub struct Grid {
    pub color: Rgba,
    /// Lines a pixel wide, every so many pixels both ways.
    pub every: Option<f32>,
    /// Bands: they stand or lie, and go from one place to another of the frame's side.
    pub upright: bool,
    pub bands: Vec<(f32, f32)>,
    pub offset: f32,
}

pub(crate) const KEY: &str = "layoutGrids";

/// The ones that show, for a frame of this size.
pub fn grids_of(d: &Doc, id: Id, w: f32, h: f32) -> Vec<Grid> {
    let Some(Value::Array(v)) = props::member(d, id, KEY) else { return vec![] };
    v.iter().filter(|g| g.get("visible") != Some(&Value::Bool(false))).map(|g| read(g, w, h)).collect()
}

fn read(g: &Value, w: f32, h: f32) -> Grid {
    let text = |k: &str| g.get(k).and_then(Value::as_str).unwrap_or("");
    let num = |k: &str, other: f32| g.get(k).and_then(Value::as_f64).map_or(other, |n| n as f32);
    let color = props::color_of(g.get("color"), Rgba::of(0xff00_001a));
    let offset = num("offset", 0.0);
    let pattern = text("pattern");
    if pattern == "GRID" {
        return Grid { color, every: Some(num("sectionSize", 10.0)).filter(|s| *s > 0.0), upright: true, bands: vec![], offset };
    }
    let upright = pattern == "COLUMNS" || pattern != "ROWS" && text("axis") != "Y";
    let align = [text("alignment"), text("type")].into_iter().find(|s| !s.is_empty()).unwrap_or("STRETCH");
    let count = ["count", "numSections"].into_iter().find_map(|k| g.get(k));
    // As many as there is room for.
    let count = match count {
        Some(Value::Null) => None,
        Some(n) => n.as_f64().filter(|n| *n < 2_147_483_600.0).map(|n| n as f32),
        None => Some(1.0),
    };
    Grid { color, every: None, upright, bands: bands(align, count, num("sectionSize", 0.0), offset, num("gutterSize", 0.0), if upright { w } else { h }), offset }
}

/// Where the columns or the rows are along a side.
pub fn bands(align: &str, count: Option<f32>, size: f32, offset: f32, gutter: f32, length: f32) -> Vec<(f32, f32)> {
    let stretch = align == "STRETCH";
    let n = match count {
        Some(n) => n.floor(),
        None if stretch || size <= 0.0 => return vec![],
        None => (((if align == "CENTER" { length } else { length - offset }) + gutter) / (size + gutter)).floor(),
    };
    // Past this many it is a solid block.
    let n = n.clamp(0.0, 2000.0);
    let gaps = (n - 1.0) * gutter;
    let wide = if stretch { (length - offset * 2.0 - gaps) / n } else { size };
    if n < 1.0 || wide <= 0.0 {
        return vec![];
    }
    let rest = length - n * wide - gaps;
    let from = match align {
        "CENTER" => rest / 2.0 + offset,
        "MAX" => rest - offset,
        _ => offset,
    };
    (0..n as usize).map(|i| from + i as f32 * (wide + gutter)).map(|a| (a, a + wide)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn columns_by_alignment() {
        assert_eq!(bands("STRETCH", Some(2.0), 0.0, 10.0, 20.0, 140.0), [(10.0, 60.0), (80.0, 130.0)]);
        assert_eq!(bands("CENTER", Some(1.0), 40.0, 0.0, 20.0, 100.0), [(30.0, 70.0)]);
        assert_eq!(bands("MAX", Some(2.0), 10.0, 5.0, 0.0, 100.0), [(75.0, 85.0), (85.0, 95.0)]);
        assert_eq!(bands("MIN", None, 40.0, 0.0, 10.0, 100.0).len(), 2);
        assert!(bands("STRETCH", None, 40.0, 0.0, 10.0, 100.0).is_empty())
    }
}
