// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Flex and grid layouts, which Penpot has as CSS does.
use crate::css::{Css, n4, px, sides};
use crate::geometry::{Kind, Up, fills};
use crate::{Penpot, num, on};
use kalka_foreign::{items, word};
use serde_json::Value;

/// How a layer gets its width and its height in a layout: `fix`, `fill` or `auto`.
pub fn sizing(n: &Value) -> [&str; 2] {
    [["layoutItemHSizing", "layoutItemHsizing"], ["layoutItemVSizing", "layoutItemVsizing"]].map(|names| names.iter().map(|k| word(n, k)).find(|v| !v.is_empty()).unwrap_or("fix"))
}
fn along(v: &str) -> &'static str {
    match v {
        "center" => "center",
        "end" => "flex-end",
        "space-between" => "space-between",
        "space-around" => "space-around",
        "space-evenly" => "space-evenly",
        _ => "flex-start",
    }
}
fn across(v: &str) -> &'static str {
    match v {
        "center" => "center",
        "end" => "flex-end",
        "stretch" => "stretch",
        _ => "flex-start",
    }
}

/// Whether a layer takes room in the layout it is in.
pub fn in_flow(n: &Value) -> bool {
    !on(n, "hidden") && !on(n, "layoutItemAbsolute")
}

impl<'f> Penpot<'f> {
    /// The sides of a frame that what it holds gives.
    pub fn hugs(&self, n: &'f Value, kids: &[&'f Value]) -> [bool; 2] {
        if word(n, "type") != "frame" || word(n, "layout").is_empty() || !kids.iter().any(|k| in_flow(k)) {
            return [false; 2];
        }
        let [wide, high] = sizing(n).map(|s| s == "auto");
        // For Penpot a text that fills its frame does not say how wide this one is, for CSS it does.
        [wide && !kids.iter().any(|k| self.pushes(k, 0)), high]
    }
    /// Whether a layer fills its frame with text on several lines.
    fn pushes(&self, n: &'f Value, depth: usize) -> bool {
        if depth > crate::DEEPEST || !in_flow(n) || sizing(n)[0] != "fill" {
            return false;
        }
        match word(n, "type") {
            "text" => word(n, "growType") != "auto-width",
            "frame" => !word(n, "layout").is_empty() && self.held(n).into_iter().any(|k| self.pushes(k, depth + 1)),
            _ => false,
        }
    }
    /// Those that fill a line have the same length in Penpot. In CSS each starts from its padding, so
    /// when these differ all are to start from the largest.
    pub fn base(&self, n: &Value, kind: Kind, kids: &[&Value]) -> f64 {
        let i = match kind {
            Kind::Row => 0,
            Kind::Column => 1,
            _ => return 0.0,
        };
        let filling = || kids.iter().filter(|k| in_flow(k) && sizing(k)[i] == "fill");
        let pad = |k: &Value| if word(k, "layout").is_empty() { 0.0 } else { let p = paddings(k); p[i] + p[i + 2] };
        let all = || filling().map(|k| pad(k));
        let most = all().fold(0.0, f64::max);
        if sizing(n)[i] == "auto" || all().all(|p| p == most) { 0.0 } else { most }
    }
    /// How a frame lays out what it holds.
    pub fn layout(&self, n: &Value, kind: &str, css: &mut Css) {
        if kind.is_empty() {
            return;
        }
        if kind == "grid" {
            css.put("display", "grid");
            for (name, key) in [("grid-template-columns", "layoutGridColumns"), ("grid-template-rows", "layoutGridRows")] {
                let track = |t: &Value| match word(t, "type") {
                    "fixed" => px(num(&t["value"], 0.0)),
                    "percent" => n4(num(&t["value"], 100.0)) + "%",
                    "flex" => n4(num(&t["value"], 1.0)) + "fr",
                    _ => "auto".into(),
                };
                css.put(name, items(&n[key]).iter().map(track).collect::<Vec<_>>().join(" "))
            }
            css.put("justify-items", across(word(n, "layoutJustifyItems")));
            css.put("align-items", across(word(n, "layoutAlignItems")));
            for (name, key) in [("justify-content", "layoutJustifyContent"), ("align-content", "layoutAlignContent")] {
                let v = word(n, key);
                css.put(name, if matches!(v, "" | "stretch") { "" } else { along(v) })
            }
        } else {
            css.put("display", "flex");
            css.put("flex-direction", if word(n, "layoutFlexDir").starts_with("column") { "column" } else { "row" });
            // One as long as what it holds has a single line, whatever it says.
            let main = usize::from(word(n, "layoutFlexDir").starts_with("column"));
            if word(n, "layoutWrapType") == "wrap" && sizing(n)[main] != "auto" {
                css.put("flex-wrap", "wrap");
                let v = word(n, "layoutAlignContent");
                css.put("align-content", if matches!(v, "" | "stretch") { "stretch" } else { along(v) })
            }
            css.put("justify-content", along(word(n, "layoutJustifyContent")));
            css.put("align-items", across(word(n, "layoutAlignItems")))
        }
        // With as much room around each, the gap is only the least there may be.
        let around = kind != "grid" && matches!(word(n, "layoutJustifyContent"), "space-around" | "space-evenly");
        let main = if word(n, "layoutFlexDir").starts_with("column") { "rowGap" } else { "columnGap" };
        let [row, column] = ["rowGap", "columnGap"].map(|k| {
            let gap = num(&n["layoutGap"][k], 0.0);
            if gap < 0.0 || around && k == main { px(0.0) } else { self.token(n, k, &px(gap)) }
        });
        css.put("gap", if row == column { row } else { format!("{row} {column}") });
        let from = padded(n);
        let pads = paddings(n);
        let said = [0, 1, 2, 3].map(|i| self.token(n, from[i], &px(pads[i])));
        if said.iter().any(|s| s.starts_with("var(")) {
            let same = said.iter().all(|s| *s == said[0]);
            css.put("padding", if same { said[0].clone() } else { said.join(" ") })
        } else if pads != [0.0; 4] {
            css.put("padding", sides(pads))
        }
    }

    /// What a layer says of its own part in a layout.
    pub fn item(&self, n: &Value, up: Up, css: &mut Css) {
        for key in ["width", "height"].into_iter().filter(|k| !word(&n["appliedTokens"], k).is_empty()) {
            let is = px(num(&n["selrect"][key], 0.0));
            css.say(key, &is, &self.token(n, key, &is))
        }
        let kind = up.holds(n);
        if up.over && kind != Kind::Free && !matches!(word(n, "type"), "frame" | "group") {
            css.put("position", "relative")
        }
        if matches!(kind, Kind::Row | Kind::Column) {
            let main = if kind == Kind::Row { 0 } else { 1 };
            if fills(n, up, main) {
                css.put("flex-grow", "1");
                css.put("flex-basis", px(up.base));
                if up.of.is_some_and(|o| sizing(o)[main] != "auto") {
                    css.put(if main == 0 { "min-width" } else { "min-height" }, "0px")
                }
            } else {
                css.put("flex-shrink", "0")
            }
            css.put("align-self", if fills(n, up, 1 - main) { "stretch" } else { own(word(n, "layoutItemAlignSelf")) })
        } else if kind == Kind::Grid {
            let id = word(n, "id");
            let cells = up.of.and_then(|o| o["layoutGridCells"].as_object());
            let cell = cells.and_then(|c| c.values().find(|c| items(&c["shapes"]).iter().any(|s| s.as_str() == Some(id))));
            if let Some(c) = cell {
                for (name, at, span) in [("grid-column", "column", "columnSpan"), ("grid-row", "row", "rowSpan")] {
                    let (at, span) = (num(&c[at], 1.0).max(1.0), num(&c[span], 1.0).max(1.0));
                    css.put(name, if span > 1.0 { format!("{} / span {}", n4(at), n4(span)) } else { n4(at) })
                }
            }
            for (i, name, key) in [(0, "justify-self", "justifySelf"), (1, "align-self", "alignSelf")] {
                let set = cell.map_or("", |c| word(c, key));
                css.put(name, if fills(n, up, i) { "stretch" } else { own(set) })
            }
        }
        // Penpot heeds the least and the most only of what fills its frame.
        for (i, names) in [(0, [("min-width", "MinW"), ("max-width", "MaxW")]), (1, [("min-height", "MinH"), ("max-height", "MaxH")])] {
            for (name, key) in names.into_iter().filter(|_| fills(n, up, i)) {
                let (key, old) = (format!("layoutItem{key}"), format!("layoutItem{}{}", &key[..3], key[3..].to_lowercase()));
                let v = if n[&key].is_null() { &n[&old] } else { &n[&key] };
                if let Some(x) = v.as_f64().filter(|x| x.abs() < 1e9 && *x > 0.01) {
                    css.put(name, self.token(n, &key, &px(x)))
                }
            }
        }
        let over = num(&n["layoutItemZIndex"], num(&n["layoutItemZindex"], 0.0));
        if over != 0.0 && kind != Kind::Page {
            css.put("z-index", n4(over))
        }
    }
}
/// Which padding is on top, on the right, at the bottom and on the left.
fn padded(n: &Value) -> [&'static str; 4] {
    if word(n, "layoutPaddingType") == "multiple" { ["p1", "p2", "p3", "p4"] } else { ["p1", "p2", "p1", "p2"] }
}
fn paddings(n: &Value) -> [f64; 4] {
    padded(n).map(|k| num(&n["layoutPadding"][k], 0.0).max(0.0))
}
/// How one goes against its line, when it says so itself.
fn own(v: &str) -> &'static str {
    match v {
        "start" => "flex-start",
        "center" => "center",
        "end" => "flex-end",
        "stretch" => "stretch",
        _ => "",
    }
}
