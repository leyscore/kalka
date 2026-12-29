// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Strokes drawn with a brush. Figma knows none: the brush is in what Kalka keeps for itself in the record,
//! and what it covers is drawn anew, as Figma may have put the outline of a plain line there since.
use crate::boxes::Layer;
use crate::css::*;
use crate::html::Html;
use crate::kiwi::key;
use crate::library::Props;
use crate::paint::paints;
use crate::record::{Fields, Ours};
use kalka_style::swell::{BRUSH, POINTS, WIDTHS, read_brush, read_widths, write_points};
use kalka_style::{Cap, Fill, Join, Stroke};
use kalka_vector::{Corner, Path, Pen, Swell, brushed};
use serde_json::Value;

impl Fields<'_> {
    /// Draws such a vector in the `<svg>` just opened: the path to edit, then what its brush covers. Gives what
    /// goes in the layer's props, or `None`, nothing drawn, for a vector without a brush.
    pub fn draw_brushed(self, ours: &Ours, me: &Layer, out: &mut Html) -> Option<Props> {
        let told = |k: &str| serde_json::from_str::<Value>(&ours.text(k)).ok();
        let said = told(BRUSH)?;
        let brush = read_brush(&said)?;
        let widths = told(WIDTHS);
        let line = paints(self.get(key::strokePaints)).pop()?;
        let weight = self.num(key::strokeWeight, 1.0);
        let d = self.network(me);
        let path = Path::read(&d);
        if path.is_empty() || weight <= 0.0 {
            return None;
        }
        let (cap, join) = (self.word(key::strokeCap), self.word(key::strokeJoin));
        let pen = Pen {
            width: weight,
            cap: match cap {
                "ROUND" => kalka_vector::Cap::Round,
                "SQUARE" => kalka_vector::Cap::Square,
                _ => kalka_vector::Cap::Butt,
            },
            corner: match join {
                "ROUND" => Corner::Round,
                "BEVEL" => Corner::Bevel,
                _ => Corner::Miter,
            },
            ..Pen::default()
        };
        let cover = brushed(&path, &brush, &Swell::new(&widths.as_ref().map(read_widths).unwrap_or_default()), pen);

        let inside = paints(self.get(key::fillPaints)).pop().map(|p| self.f.ink(p, me, out)).filter(|v| !v.is_empty());
        let ink = self.f.ink(line, me, out);
        out.open("path");
        out.attr("d", &d);
        out.attr("fill", inside.as_deref().unwrap_or("none"));
        out.attr("stroke", &ink);
        out.attr("stroke-width", &n(weight));
        if matches!(cap, "ROUND" | "SQUARE") {
            out.attr("stroke-linecap", &cap.to_ascii_lowercase())
        }
        if matches!(join, "ROUND" | "BEVEL") {
            out.attr("stroke-linejoin", &join.to_ascii_lowercase())
        }
        out.attr("stroke-opacity", "0");
        out.close("path");
        out.open("path");
        out.flag("data-kalka-swell");
        out.attr("d", &cover.write());
        out.attr("fill", &ink);
        out.attr("stroke", "none");
        out.close("path");

        let mut props = Props::from_iter([(BRUSH.to_string(), said), (POINTS.into(), write_points(&path, inside.is_some()))]);
        props.extend(widths.map(|w| (WIDTHS.into(), w)));
        // The official app draws from these. A gradient is told by the drawing alone.
        if let Some(paint) = Fill::of_css(&ink) {
            let line = Stroke { paint, weight: weight as f32, align: kalka_style::Align::Center, cap: Cap::of(cap), join: Join::of(join), dash: vec![] };
            props.insert("strokes".into(), Value::Array(vec![line.to_json()]));
        }
        let fill = inside.map(|v| Fill::of_css(&v).map(|f| Value::Object(f.to_json())));
        if let Some(fills) = fill.map_or(Some(vec![]), |f| f.map(|f| vec![f])) {
            props.insert("fills".into(), Value::Array(fills));
        }
        Some(props)
    }
}
