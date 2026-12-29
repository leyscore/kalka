// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The layers the Kalka made with Electron kept in its own store, by the names it had for their fields. They become
//! Figma's records, which say the same in other words, and those are read as a file's are.
use super::order;
use super::paint::{bytes_of, matrix, vector};
use super::rec::{Rec, V, canvas, rec};
use super::shape::{commands, network};
use super::text::font_style;
use crate::kiwi::Guid;
use kalka_doc::{Doc, Id, name};
use kalka_files::{Added, Bad, asset_path, from_files, sha1_hex};
use kalka_parts::{Override, set_overrides};
use kalka_style::props;
use kalka_style::swell::{BRUSH, WIDTHS, read_points};
use kalka_vector::{Loop, Matrix, Path, Seg, pt};
use serde_json::{Map, Value, json};
use std::collections::{HashMap, HashSet};
use std::f64::consts::{PI, TAU};

const DEEPEST: usize = 120;
/// What a layer is among components, under the names this app has for it too.
const KEPT: [&str; 17] = [
    "componentId", "componentKey", "componentPropertyAssignments", "componentPropertyDefinitions", "componentPropertyReferences", "componentPropertyValues", "horizontalConstraint", "isExposedInstance", "overrideKey", "publishId",
    "publishedVersion", "sharedSymbolVersion", "sourceLibraryKey", "symbolDescription", "symbolLinks", "variantPropSpecs", "verticalConstraint",
];

/// A layer's fields.
#[derive(Clone, Copy)]
struct Node<'a>(&'a Value);
impl<'a> Node<'a> {
    fn num(self, k: &str) -> f64 {
        self.0[k].as_f64().unwrap_or(0.0)
    }
    fn word(self, k: &str) -> &'a str {
        self.0[k].as_str().unwrap_or("")
    }
    fn yes(self, k: &str) -> bool {
        self.0[k] == true
    }
    fn list(self, k: &str) -> &'a [Value] {
        self.0[k].as_array().map_or(&[], |l| l)
    }
    /// Its way into the layer around: turned, mirrored within its box, then moved.
    fn matrix(self) -> Matrix {
        let (w, h) = (self.num("width"), self.num("height"));
        let (sin, cos) = self.num("rotation").to_radians().sin_cos();
        let mirror = |yes: bool| if yes { -1.0 } else { 1.0 };
        let (mx, my) = (mirror(self.yes("flipX")), mirror(self.yes("flipY")));
        // A line turns around its start.
        let (px, py) = if self.word("type") == "LINE" { (0.0, 0.0) } else { (w / 2.0, h / 2.0) };
        let (dx, dy) = (px - cos * px + sin * py, py - sin * px - cos * py);
        let (x, y) = (self.num("x") + if mx < 0.0 { w } else { 0.0 }, self.num("y") + if my < 0.0 { h } else { 0.0 });
        Matrix { a: mx * cos, b: my * sin, c: -mx * sin, d: my * cos, e: mx * dx + x, f: my * dy + y }
    }
}
fn num(v: &Value, other: f64) -> f64 {
    v.as_f64().unwrap_or(other)
}
fn is_empty(v: &Value) -> bool {
    match v {
        Value::Null | Value::Bool(false) => true,
        Value::String(s) => s.is_empty(),
        Value::Array(a) => a.is_empty(),
        Value::Object(m) => m.is_empty(),
        _ => false,
    }
}
/// One of the words Figma has for a thing, or the usual one.
fn one_of(v: &str, all: &[&'static str], other: &'static str) -> &'static str {
    all.iter().find(|w| **w == v).copied().unwrap_or(other)
}
fn color(v: &Value) -> Rec {
    rec! { "r": num(&v["r"], 0.0), "g": num(&v["g"], 0.0), "b": num(&v["b"], 0.0), "a": num(&v["a"], 1.0) }
}
fn blend(v: &Value) -> &'static str {
    const ALL: [&str; 17] = [
        "PASS_THROUGH", "DARKEN", "MULTIPLY", "COLOR_BURN", "LIGHTEN", "SCREEN", "COLOR_DODGE", "OVERLAY", "SOFT_LIGHT", "HARD_LIGHT", "DIFFERENCE", "EXCLUSION", "HUE", "SATURATION", "COLOR", "LUMINOSITY", "NORMAL",
    ];
    one_of(v.as_str().unwrap_or(""), &ALL, "NORMAL")
}
fn matrix_of(v: &Value) -> Rec {
    let n = |k: &str, other: f64| num(&v[k], other);
    rec! { "m00": n("m00", 1.0), "m01": n("m01", 0.0), "m02": n("m02", 0.0), "m10": n("m10", 0.0), "m11": n("m11", 1.0), "m12": n("m12", 0.0) }
}

struct Scene<'a> {
    nodes: HashMap<&'a str, Node<'a>>,
    bytes: &'a [Vec<u8>],
    /// The hash of each picture's bytes, by the name it had.
    pictures: HashMap<&'a str, String>,
    records: Vec<Rec>,
    /// The layer of each record, which has its place in the list as its number.
    made: Vec<Option<Node<'a>>>,
    seen: HashSet<&'a str>,
}

impl<'a> Scene<'a> {
    fn blob(&self, v: &Value) -> &'a [u8] {
        v["$bytes"].as_u64().and_then(|n| self.bytes.get(n as usize)).map_or(&[], |b| b)
    }
    fn paint(&self, p: &Value) -> Option<Rec> {
        let kind = p["type"].as_str()?;
        let mut r = rec! { "opacity": num(&p["opacity"], 1.0), "visible": p["visible"] != false, "blendMode": blend(&p["blendMode"]) };
        match kind {
            "SOLID" => {
                // What a colour lets through is said by its paint.
                let mut c = color(&p["color"]);
                let a = num(&p["color"]["a"], 1.0);
                c.put("a", 1.0);
                r.put("type", "SOLID");
                r.put("color", c);
                r.put("opacity", num(&p["opacity"], 1.0) * a)
            }
            "GRADIENT_LINEAR" | "GRADIENT_RADIAL" | "GRADIENT_ANGULAR" | "GRADIENT_DIAMOND" => {
                r.put("type", kind);
                r.put("stops", Node(p).list("gradientStops").iter().map(|s| rec! { "color": color(&s["color"]), "position": num(&s["position"], 0.0) }).collect::<Vec<_>>());
                r.put("transform", matrix_of(&p["gradientTransform"]))
            }
            // A clip shows the frame that was kept of it.
            "IMAGE" | "VIDEO" => {
                let sha = self.pictures.get(p["imageHash"].as_str()?)?;
                r.put("type", "IMAGE");
                r.put("image", rec! { "hash": V::Bytes(bytes_of(sha)), "name": "" });
                r.put("imageScaleMode", match p["imageScaleMode"].as_str() { Some("CROP") => "STRETCH", Some(m) => one_of(m, &["FIT", "TILE"], "FILL"), None => "FILL" });
                if p["imageTransform"].is_object() {
                    r.put("transform", matrix_of(&p["imageTransform"]))
                }
                if let Some(s) = p["scale"].as_f64() {
                    r.put("scale", s)
                }
            }
            _ => return None,
        }
        Some(r)
    }
    fn paints(&self, all: &[Value]) -> Vec<Rec> {
        all.iter().filter_map(|p| self.paint(p)).collect()
    }

    fn write(&mut self, id: &'a str, up: Guid, place: String, deep: usize) {
        let Some(&n) = self.nodes.get(id) else { return };
        if deep > DEEPEST || !self.seen.insert(id) {
            return;
        }
        let g = Guid(1 << 32 | self.records.len() as u64 + 1);
        let shown: Vec<&Value> = n.list("strokes").iter().filter(|s| s["visible"] != false).collect();
        let mut r = rec! {
            "guid": g, "phase": "CREATED", "parentIndex": rec! { "guid": up, "position": place }, "type": "FRAME", "name": n.word("name"), "visible": n.0["visible"] != false, "opacity": num(&n.0["opacity"], 1.0),
            "blendMode": blend(&n.0["blendMode"]), "size": vector(n.num("width"), n.num("height")), "transform": matrix(n.matrix()), "fillPaints": self.paints(n.list("fills")),
        };
        if n.yes("locked") {
            r.put("locked", true)
        }
        if n.yes("isMask") {
            r.put("mask", true)
        }
        self.strokes(n, &shown, &mut r);
        Self::effects(n, &mut r);
        Self::in_frame(n, &mut r);
        let mut holds = true;
        match n.word("type") {
            "TEXT" => {
                self.text(n, &mut r);
                holds = false
            }
            "ELLIPSE" => {
                r.put("type", "ELLIPSE");
                let a = &n.0["arcData"];
                if a.is_object() {
                    r.put("arcData", rec! { "startingAngle": num(&a["startingAngle"], 0.0), "endingAngle": num(&a["endingAngle"], TAU), "innerRadius": num(&a["innerRadius"], 0.0) })
                }
                holds = false
            }
            "LINE" => {
                r.put("type", "LINE");
                holds = false
            }
            "RECTANGLE" | "ROUNDED_RECTANGLE" => {
                r.put("type", "ROUNDED_RECTANGLE");
                holds = false
            }
            kind @ ("VECTOR" | "STAR" | "POLYGON" | "BOOLEAN_OPERATION") => {
                // Joined shapes whose outline was not kept stay beside each other.
                holds = kind == "BOOLEAN_OPERATION" && n.list("fillGeometry").is_empty();
                if holds {
                    r.put("resizeToFit", true);
                } else {
                    r.put("type", match kind { "STAR" => "STAR", "POLYGON" => "REGULAR_POLYGON", "VECTOR" => "VECTOR", _ => "BOOLEAN_OPERATION" });
                    self.outline(n, &mut r)
                }
            }
            "GROUP" => r.put("resizeToFit", true),
            "SECTION" => r.put("type", "SECTION"),
            _ => {}
        }
        if holds {
            r.put("frameMaskDisabled", !n.yes("clipsContent"));
            Self::lay(n, &mut r)
        }
        Self::corners(n, &mut r);
        let note = |k: &str, v: String| rec! { "pluginID": "kalka", "key": k, "value": v };
        let mut notes: Vec<Rec> = ["shader", BRUSH, WIDTHS, "style"].iter().filter(|k| !is_empty(&n.0[**k])).map(|k| note(k, n.0[*k].to_string())).collect();
        if !n.word("htmlTag").is_empty() {
            notes.push(note("htmlTag", n.word("htmlTag").into()))
        }
        if n.word("type") == "COMPONENT_SET" {
            notes.push(note("nodeType", "COMPONENT_SET".into()))
        }
        r.put("pluginData", notes);
        self.records.push(r);
        self.made.push(Some(n));
        if holds {
            self.write_kids(n, g, deep)
        }
    }
    fn write_kids(&mut self, n: Node<'a>, g: Guid, deep: usize) {
        let kids = n.list("childIds");
        for (i, k) in kids.iter().enumerate() {
            if let Some(k) = k.as_str() {
                self.write(k, g, order(i, kids.len()), deep + 1)
            }
        }
    }

    /// Each line had a weight of its own there; Figma has one for a layer: that of the last, drawn over the others.
    fn strokes(&self, n: Node, shown: &[&Value], r: &mut Rec) {
        let Some(last) = shown.last() else { return };
        r.put("strokePaints", shown.iter().filter_map(|p| self.paint(p)).collect::<Vec<_>>());
        r.put("strokeWeight", num(&last["weight"], 1.0));
        r.put("strokeAlign", one_of(last["align"].as_str().unwrap_or(""), &["INSIDE", "OUTSIDE"], "CENTER"));
        // Its heads would need an outline that is not always kept.
        r.put("strokeCap", one_of(last["cap"].as_str().unwrap_or(n.word("strokeCap")), &["ROUND", "SQUARE"], "NONE"));
        r.put("strokeJoin", one_of(last["join"].as_str().unwrap_or(n.word("strokeJoin")), &["ROUND", "BEVEL"], "MITER"));
        let dashes = Node(last).list("dashPattern");
        let dashes = if dashes.is_empty() { n.list("dashPattern") } else { dashes };
        if !dashes.is_empty() {
            r.put("dashPattern", dashes.iter().map(|d| num(d, 0.0)).collect::<Vec<_>>())
        }
        if n.yes("strokesIncludedInLayout") {
            r.put("bordersTakeSpace", true)
        }
        if n.yes("independentStrokeWeights") {
            r.put("borderStrokeWeightsIndependent", true);
            for k in ["borderTopWeight", "borderRightWeight", "borderBottomWeight", "borderLeftWeight"] {
                r.put(k, n.num(k))
            }
        }
    }
    fn effects(n: Node, r: &mut Rec) {
        let one = |e: &Value| {
            let kind = match e["type"].as_str()? {
                "DROP_SHADOW" => "DROP_SHADOW",
                "INNER_SHADOW" => "INNER_SHADOW",
                "LAYER_BLUR" | "FOREGROUND_BLUR" => "FOREGROUND_BLUR",
                "BACKGROUND_BLUR" | "GLASS" => "BACKGROUND_BLUR",
                _ => return None,
            };
            let mut r = rec! { "type": kind, "radius": num(&e["radius"], 0.0), "visible": e["visible"] != false };
            if kind.ends_with("SHADOW") {
                r.put("color", color(&e["color"]));
                r.put("offset", vector(num(&e["offset"]["x"], 0.0), num(&e["offset"]["y"], 0.0)));
                r.put("spread", num(&e["spread"], 0.0));
                r.put("blendMode", blend(&e["blendMode"]))
            }
            Some(r)
        };
        let all: Vec<Rec> = n.list("effects").iter().filter_map(one).collect();
        if !all.is_empty() {
            r.put("effects", all)
        }
    }
    fn corners(n: Node, r: &mut Rec) {
        r.put("cornerRadius", n.num("cornerRadius"));
        if n.num("cornerSmoothing") > 0.0 {
            r.put("cornerSmoothing", n.num("cornerSmoothing"))
        }
        if n.yes("independentCorners") {
            r.put("rectangleCornerRadiiIndependent", true);
            for (to, k) in [("rectangleTopLeftCornerRadius", "topLeftRadius"), ("rectangleTopRightCornerRadius", "topRightRadius"), ("rectangleBottomRightCornerRadius", "bottomRightRadius"), ("rectangleBottomLeftCornerRadius", "bottomLeftRadius")] {
                r.put(to, n.num(k))
            }
        }
    }

    /// How a layer stands in the frame around it.
    fn in_frame(n: Node, r: &mut Rec) {
        const PINS: [&str; 5] = ["MIN", "CENTER", "MAX", "STRETCH", "SCALE"];
        r.put("horizontalConstraint", one_of(n.word("horizontalConstraint"), &PINS, "MIN"));
        r.put("verticalConstraint", one_of(n.word("verticalConstraint"), &PINS, "MIN"));
        if n.word("layoutPositioning") == "ABSOLUTE" {
            r.put("stackPositioning", "ABSOLUTE")
        }
        if n.num("layoutGrow") > 0.0 {
            r.put("stackChildPrimaryGrow", n.num("layoutGrow"))
        }
        r.put("stackChildAlignSelf", one_of(n.word("layoutAlignSelf"), &["MIN", "CENTER", "MAX", "STRETCH", "BASELINE"], "AUTO"));
        for (to, w, h) in [("minSize", "minWidth", "minHeight"), ("maxSize", "maxWidth", "maxHeight")] {
            if n.num(w) > 0.0 || n.num(h) > 0.0 {
                r.put(to, rec! { "value": vector(n.num(w), n.num(h)) })
            }
        }
        let at = &n.0["gridPosition"];
        if at.is_object() {
            r.put("gridColumnSpan", num(&at["columnSpan"], 1.0));
            r.put("gridRowSpan", num(&at["rowSpan"], 1.0))
        }
        for (to, k) in [("gridChildHorizontalAlign", "gridChildHorizontalAlign"), ("gridChildVerticalAlign", "layoutAlignSelf")] {
            if let w @ ("MIN" | "CENTER" | "MAX") = one_of(n.word(k), &["MIN", "CENTER", "MAX"], "") {
                r.put(to, w)
            }
        }
    }
    /// How a frame lays out what it holds.
    fn lay(n: Node, r: &mut Rec) {
        let mode = one_of(n.word("layoutMode"), &["HORIZONTAL", "VERTICAL", "GRID"], "");
        if mode.is_empty() {
            return;
        }
        r.put("stackMode", mode);
        for (to, k) in [("stackVerticalPadding", "paddingTop"), ("stackPaddingRight", "paddingRight"), ("stackPaddingBottom", "paddingBottom"), ("stackHorizontalPadding", "paddingLeft")] {
            r.put(to, n.num(k))
        }
        if mode == "GRID" {
            r.put("gridColumnGap", n.num("gridColumnGap"));
            r.put("gridRowGap", n.num("gridRowGap"));
            for (k, order_to, sizes_to, session) in [("gridTemplateColumns", "gridColumns", "gridColumnsSizing", 2u64), ("gridTemplateRows", "gridRows", "gridRowsSizing", 3)] {
                let all = n.list(k);
                let (mut places, mut sizes) = (vec![], vec![]);
                for (i, t) in all.iter().enumerate() {
                    let g = Guid(session << 32 | i as u64 + 1);
                    let one = rec! { "type": match t["sizing"].as_str() { Some("FIXED") => "FIXED", Some("AUTO") => "HUG", _ => "FLEX" }, "value": num(&t["value"], 1.0) };
                    places.push(rec! { "id": g, "position": order(i, all.len()) });
                    sizes.push(rec! { "id": g, "trackSize": rec! { "minSizing": one.clone(), "maxSizing": one } })
                }
                r.put(order_to, rec! { "entries": places });
                r.put(sizes_to, rec! { "entries": sizes })
            }
            return;
        }
        let size = |k: &str| if n.word(k) == "HUG" { "RESIZE_TO_FIT_WITH_IMPLICIT_SIZE" } else { "FIXED" };
        r.put("stackPrimarySizing", size("primaryAxisSizing"));
        r.put("stackCounterSizing", size("counterAxisSizing"));
        r.put("stackPrimaryAlignItems", one_of(n.word("primaryAxisAlign"), &["CENTER", "MAX", "SPACE_BETWEEN"], "MIN"));
        r.put("stackCounterAlignItems", one_of(n.word("counterAxisAlign"), &["CENTER", "MAX", "BASELINE"], "MIN"));
        // Those across the whole frame say so one by one in Figma's words, and all at once in the older ones.
        if n.word("counterAxisAlign") == "STRETCH" {
            r.0.retain(|f| f.0 != "stackCounterAlignItems");
            r.put("stackCounterAlign", "STRETCH")
        }
        r.put("stackSpacing", n.num("itemSpacing"));
        if n.word("layoutWrap") == "WRAP" {
            r.put("stackWrap", "WRAP");
            r.put("stackCounterSpacing", n.num("counterAxisSpacing"));
            if n.word("counterAxisAlignContent") == "SPACE_BETWEEN" {
                r.put("stackCounterAlignContent", "SPACE_BETWEEN")
            }
        }
        if n.yes("itemReverseZIndex") {
            r.put("stackReverseZIndex", true)
        }
    }

    /// The font of a text, or what a run has of its own.
    fn font(n: Node, around: Option<Node>, r: &mut Rec) {
        let has = |k: &str| around.is_none() || !n.0[k].is_null();
        let of = |k: &str| if n.0[k].is_null() { around.unwrap_or(n) } else { n };
        if ["fontFamily", "fontWeight", "italic"].iter().any(|k| has(k)) {
            let weight = Some(of("fontWeight").num("fontWeight")).filter(|w| *w > 0.0).unwrap_or(400.0);
            r.put("fontName", rec! { "family": of("fontFamily").word("fontFamily"), "style": font_style(weight, of("italic").yes("italic")), "postscript": "" })
        }
        if has("fontSize") {
            r.put("fontSize", num(&n.0["fontSize"], 14.0))
        }
        if let Some(h) = n.0["lineHeight"].as_f64() {
            r.put("lineHeight", rec! { "value": h, "units": "PIXELS" })
        } else if around.is_none() {
            r.put("lineHeight", rec! { "value": 100.0, "units": "PERCENT" })
        }
        if has("letterSpacing") {
            r.put("letterSpacing", rec! { "value": n.num("letterSpacing"), "units": "PIXELS" })
        }
        if has("textDecoration") {
            r.put("textDecoration", one_of(n.word("textDecoration"), &["UNDERLINE", "STRIKETHROUGH"], "NONE"))
        }
    }
    fn text(&self, n: Node, r: &mut Rec) {
        r.put("type", "TEXT");
        Self::font(n, None, r);
        r.put("textCase", one_of(n.word("textCase"), &["UPPER", "LOWER", "TITLE"], "ORIGINAL"));
        r.put("textAlignHorizontal", one_of(n.word("textAlignHorizontal"), &["CENTER", "RIGHT", "JUSTIFIED"], "LEFT"));
        r.put("textAlignVertical", one_of(n.word("textAlignVertical"), &["CENTER", "BOTTOM"], "TOP"));
        let grows = n.word("textAutoResize");
        r.put("textAutoResize", one_of(grows, &["HEIGHT", "WIDTH_AND_HEIGHT"], "NONE"));
        for k in ["paragraphSpacing", "paragraphIndent", "listSpacing"] {
            let k = one_of(k, &["paragraphSpacing", "paragraphIndent", "listSpacing"], "");
            if n.num(k) != 0.0 {
                r.put(k, n.num(k))
            }
        }
        if n.word("textTruncation") == "ENDING" || grows == "TRUNCATE" {
            r.put("textTruncation", "ENDING")
        }
        if n.num("maxLines") > 0.0 {
            r.put("maxLines", n.num("maxLines"))
        }
        let said = n.word("text");
        let mut data = rec! { "characters": said };
        // The store counts as UTF-16 does; a file of Figma has one style for each character.
        let long = said.encode_utf16().count();
        let (mut styles, mut table) = (vec![0.0; long], vec![]);
        for run in n.list("styleRuns") {
            let own = Node(&run["style"]);
            let (from, some) = (num(&run["start"], 0.0) as usize, num(&run["length"], 0.0) as usize);
            let mut s = Rec::default();
            Self::font(own, Some(n), &mut s);
            if own.0["fills"].is_array() {
                s.put("fillPaints", self.paints(own.list("fills")))
            }
            let link = Node(&own.0["hyperlink"]);
            if link.word("type") == "URL" {
                s.put("hyperlink", rec! { "url": link.word("value") })
            }
            if from < long && !s.0.is_empty() {
                let id = table.len() as f64 + 1.0;
                s.put("styleID", id);
                table.push(s);
                styles[from..from.saturating_add(some).min(long)].fill(id)
            }
        }
        if !table.is_empty() {
            let mut at = 0;
            let each = said.chars().map(|c| {
                at += c.len_utf16();
                styles[at - c.len_utf16()]
            });
            data.put("characterStyleIDs", each.collect::<Vec<f64>>());
            data.put("styleOverrideTable", table)
        }
        let line = |l: &Value| {
            let kind = match l["type"].as_str() { Some("ORDERED") => "ORDERED_LIST", Some("UNORDERED") => "UNORDERED_LIST", _ => "PLAIN" };
            rec! { "lineType": kind, "indentationLevel": num(&l["level"], 0.0) + 1.0, "styleId": 0.0 }
        };
        if !n.list("listLines").is_empty() {
            data.put("lines", n.list("listLines").iter().map(line).collect::<Vec<_>>())
        }
        r.put("textData", data)
    }

    /// The outline of what no box looks like, and the points it was drawn with.
    fn outline(&self, n: Node, r: &mut Rec) {
        let net = &n.0["vectorNetwork"];
        let (w, h) = (n.num("width"), n.num("height"));
        let odd = |v: &Value| if v["windingRule"] == "EVENODD" { "ODD" } else { "NONZERO" };
        let mut table: Vec<Rec> = vec![];
        // A part painted apart names a style, and the layer lists them.
        let mut style = |v: &Value| -> f64 {
            let Some(own) = v["fills"].as_array() else { return 0.0 };
            let id = table.len() as f64 + 1.0;
            table.push(rec! { "styleID": id, "fillPaints": self.paints(own) });
            id
        };
        let kept: Vec<Rec> = n.list("fillGeometry").iter().map(|g| rec! { "windingRule": odd(g), "commandsBlob": V::Blob(self.blob(&g["commandsBlob"]).into()), "styleID": style(g) }).collect();
        let points = read_points(net);
        let shapes = if !kept.is_empty() {
            kept
        } else if matches!(n.word("type"), "STAR" | "POLYGON") {
            let p = corners_of(n, w, h);
            r.put("vectorData", rec! { "vectorNetworkBlob": V::Blob(network(&p, false)), "normalizedSize": vector(w, h) });
            vec![rec! { "windingRule": "NONZERO", "commandsBlob": V::Blob(commands(&p)), "styleID": 0.0 }]
        } else {
            Node(net).list("regions").iter().map(|g| rec! { "windingRule": odd(g), "commandsBlob": V::Blob(commands(&region(net, g))), "styleID": style(g) }).collect()
        };
        r.put("fillGeometry", shapes);
        if !points.loops.is_empty() {
            let mut data = rec! { "vectorNetworkBlob": V::Blob(network(&points, false)), "normalizedSize": vector(w, h) };
            if !table.is_empty() {
                data.put("styleOverrideTable", table)
            }
            r.put("vectorData", data)
        } else {
            let lines: Vec<Rec> = n.list("strokeGeometry").iter().map(|g| rec! { "windingRule": odd(g), "commandsBlob": V::Blob(self.blob(&g["commandsBlob"]).into()), "styleID": 0.0 }).collect();
            if !lines.is_empty() {
                r.put("strokeGeometry", lines)
            }
        }
    }
}

/// A closed region of a network. Its loops name the lines around it, whichever way each was drawn.
fn region(net: &Value, region: &Value) -> Path {
    let point = |v: &Value| pt(num(&v["x"], 0.0), num(&v["y"], 0.0));
    let line = |i: &Value| {
        let s = &net["segments"][i.as_u64()? as usize];
        let end = |k: &str| Some(point(net["vertices"].get(s[k].as_u64()? as usize)?));
        let (a, d) = (end("start")?, end("end")?);
        let (b, c) = (point(&s["tangentStart"]), point(&s["tangentEnd"]));
        Some(if b.len() + c.len() < 1e-9 { Seg::line(a, d) } else { Seg::curve(a, a + b, d + c, d) })
    };
    let back = |s: Seg| Seg { a: s.d, b: s.c, c: s.b, d: s.a, line: s.line };
    let mut out = Path::default();
    for l in Node(region).list("loops") {
        let all: Vec<Seg> = l.as_array().into_iter().flatten().filter_map(line).collect();
        let mut segs: Vec<Seg> = vec![];
        for (i, s) in all.iter().enumerate() {
            let turned = match segs.last() {
                Some(p) => p.d.dist(s.a) > p.d.dist(s.d),
                None => all.get(i + 1).is_some_and(|n| s.d.dist(n.a).min(s.d.dist(n.d)) > s.a.dist(n.a).min(s.a.dist(n.d))),
            };
            segs.push(if turned { back(*s) } else { *s })
        }
        out.loops.push(Loop { closed: true, segs })
    }
    out
}
/// A star or a polygon in a box, its first point at the top.
fn corners_of(n: Node, w: f64, h: f64) -> Path {
    let some = (n.num("pointCount") as usize).clamp(3, 200);
    let star = n.word("type") == "STAR";
    let all = if star { some * 2 } else { some };
    let at = |i: usize| {
        let (sin, cos) = (TAU * i as f64 / all as f64 - PI / 2.0).sin_cos();
        let far = if star && i % 2 == 1 { n.num("starInnerRadius") } else { 1.0 };
        pt(w / 2.0 * (1.0 + far * cos), h / 2.0 * (1.0 + far * sin))
    };
    Path { loops: vec![Loop { closed: true, segs: (0..all).map(|i| Seg::line(at(i), at((i + 1) % all))).collect() }] }
}

/// What an instance changed: a list of pairs for each layer, as the store had maps.
fn changes(n: Node) -> Vec<Override> {
    let own = &n.0["instanceOverrides"];
    let of = |node: &str, all: &Value| -> Vec<Override> { all.as_array().into_iter().flatten().filter_map(|p| Some(Override { node: node.into(), field: p[0].as_str()?.into(), value: if p[1].is_null() { json!(true) } else { p[1].clone() } })).collect() };
    let mut out = of(n.word("id"), &own["self"]);
    for p in own["descendants"].as_array().into_iter().flatten() {
        out.extend(p[0].as_str().map(|id| of(id, &p[1])).unwrap_or_default())
    }
    out
}

/// Makes a document of the pages of `graph`. `bytes` are those it names by a number. Layers keep their ids. The
/// thread needs a stack of `moteur::STACK`.
pub fn read_scene(name: &str, graph: &Value, bytes: &[Vec<u8>]) -> Result<(Doc, Added), Bad> {
    let pairs = |k: &str| graph[k].as_array().into_iter().flatten().filter_map(|p| Some((p[0].as_str()?, &p[1])));
    let (mut files, mut images, mut pictures) = (Added::new(), HashMap::new(), HashMap::new());
    for (id, v) in pairs("images") {
        if let Some(b) = v["$bytes"].as_u64().and_then(|n| bytes.get(n as usize)).filter(|b| !b.is_empty()) {
            let (sha, path) = (sha1_hex(b), asset_path(b));
            files.insert(path.clone(), b.clone().into());
            images.insert(sha.clone(), path);
            pictures.insert(id, sha);
        }
    }
    let mut s = Scene { nodes: pairs("nodes").map(|(id, n)| (id, Node(n))).collect(), bytes, pictures, records: vec![], made: vec![], seen: HashSet::new() };
    let root = graph["rootId"].as_str().and_then(|r| s.nodes.get(r).copied()).ok_or_else(|| Bad("This library has no layers.".into()))?;
    s.records.push(rec! { "guid": Guid::default(), "phase": "CREATED", "type": "DOCUMENT", "name": "Document", "visible": true, "opacity": 1.0, "blendMode": "PASS_THROUGH", "transform": matrix(Matrix::SAME) });
    s.made.push(None);
    let pages: Vec<Node> = root.list("childIds").iter().filter_map(|p| s.nodes.get(p.as_str()?).copied()).collect();
    for (i, p) in pages.iter().enumerate() {
        let g = Guid(1 << 32 | s.records.len() as u64 + 1);
        s.records.push(rec! {
            "guid": g, "phase": "CREATED", "parentIndex": rec! { "guid": Guid::default(), "position": order(i, pages.len()) }, "type": "CANVAS", "name": p.word("name"), "visible": true, "opacity": 1.0,
            "blendMode": "PASS_THROUGH", "transform": matrix(Matrix::SAME), "internalOnly": p.yes("internalOnly"),
        });
        s.made.push(None);
        s.write_kids(*p, g, 0)
    }
    let files = crate::read_records(&canvas(&s.records), files, images, &mut false)?;
    let (mut d, _, files) = from_files(name, files)?;
    d.begin("Open");
    let all: Vec<(Id, Node)> = s.made.iter().enumerate().filter_map(|(i, n)| Some((d.by_kalka_id(&Guid(1 << 32 | i as u64 + 1).to_string())?, (*n)?))).collect();
    for (id, n) in &all {
        name_again(&mut d, *id, *n)
    }
    d.commit();
    d.start_history();
    Ok((d, files))
}
/// Gives a layer its id, and what Figma's words said another way.
fn name_again(d: &mut Doc, id: Id, n: Node) {
    d.set_attr(id, name::KALKA_ID, n.word("id"));
    if let Some(kind) = match n.word("type") { "COMPONENT" => Some("component"), "COMPONENT_SET" => Some("component-set"), "INSTANCE" => Some("instance"), _ => None } {
        d.set_attr(id, name::KALKA_TYPE, kind)
    }
    let usual = |k: &str, v: &Value| is_empty(v) || k.ends_with("Constraint") && v == "MIN";
    let kept: Map<String, Value> = KEPT.iter().filter(|k| !usual(k, &n.0[**k])).map(|k| (k.to_string(), n.0[*k].clone())).collect();
    if !kept.is_empty() {
        props::set(d, id, kept.iter().map(|(k, v)| (&**k, Some(v.clone()))))
    }
    if n.word("type") == "INSTANCE" {
        let all = changes(n);
        if !all.is_empty() {
            set_overrides(d, id, &all)
        }
    }
}

#[test]
fn a_store_and_a_document_say_the_same() {
    let node = |id: &str, kind: &str, more: Value| {
        let mut v = json!({ "id": id, "type": kind, "name": id, "x": 0, "y": 0, "width": 100, "height": 50, "opacity": 1, "visible": true, "childIds": [], "fills": [], "strokes": [], "effects": [] });
        v.as_object_mut().unwrap().extend(more.as_object().unwrap().clone());
        json!([id, v])
    };
    let red = json!({ "type": "SOLID", "color": { "r": 1, "g": 0, "b": 0, "a": 0.5 }, "opacity": 1, "visible": true });
    let square = json!({ "vertices": [{ "x": 0, "y": 0 }, { "x": 10, "y": 0 }, { "x": 10, "y": 10 }], "regions": [{ "windingRule": "EVENODD", "loops": [[0, 1, 2]] }],
        "segments": [{ "start": 0, "end": 1 }, { "start": 2, "end": 1 }, { "start": 2, "end": 0, "tangentStart": { "x": -3, "y": 0 }, "tangentEnd": { "x": 0, "y": 3 } }] });
    let graph = json!({ "rootId": "r", "images": [], "nodes": [
        node("r", "FRAME", json!({ "childIds": ["p"] })),
        node("p", "CANVAS", json!({ "childIds": ["grid", "gone", "flip"], "internalOnly": true })),
        node("grid", "FRAME", json!({ "childIds": ["group", "wide", "grid"], "layoutMode": "GRID", "gridColumnGap": 8, "clipsContent": true, "gridTemplateColumns": [{ "sizing": "FIXED", "value": 40 }, { "sizing": "FR", "value": 2 }, { "sizing": "AUTO", "value": 0 }], "gridTemplateRows": [] })),
        node("group", "GROUP", json!({ "childIds": ["shape", "six"], "effects": [{ "type": "LAYER_BLUR", "radius": 8, "visible": true }] })),
        node("shape", "VECTOR", json!({ "fills": [red.clone()], "vectorNetwork": square })),
        node("six", "POLYGON", json!({ "pointCount": 6, "fills": [red.clone()], "isMask": true })),
        node("wide", "TEXT", json!({ "text": "One\nTwo 😀 é", "fontFamily": "Inter", "fontWeight": 400, "fontSize": 12, "gridPosition": { "column": 1, "columnSpan": 2, "row": 1, "rowSpan": 1 }, "listLines": [{ "type": "UNORDERED", "level": 0 }, { "type": "UNORDERED", "level": 1 }],
            "styleRuns": [{ "start": 11, "length": 9, "style": { "fontWeight": 700, "hyperlink": { "type": "URL", "value": "https://kalka.design" } } }] })),
        node("flip", "INSTANCE", json!({ "flipX": true, "rotation": 30, "x": 5, "y": 6, "strokes": [{ "type": "SOLID", "color": { "r": 0, "g": 0, "b": 0, "a": 1 }, "weight": 3, "align": "OUTSIDE", "dashPattern": [2, 2] }], "independentCorners": true, "topLeftRadius": 4, "componentId": "c", "minWidth": 20,
            "instanceOverrides": { "self": [["fills", null]], "descendants": [["x", [["text", "Hi"]]]] } })),
    ] });
    let (d, _) = read_scene("Kit", &graph, &[]).unwrap();
    let html: String = d.layers(d.pages()[0].body).map(|b| d.outer_html(b)).collect();
    for part in [
        "display: grid; grid-template-columns: 40px 2fr auto", "column-gap: 8px", "overflow: hidden", "filter: blur(4px)", "<path d=\"M0 0L10 0L10 10C7 10 0 3 0 0Z\" fill-rule=\"evenodd\" fill=\"rgba(255, 0, 0, 0.5)\"", "d=\"M50 0L93.301 12.5L93.301 37.5L50 50",
        "grid-column: span 2 / span 2", "<li>One<ul", "Two 😀 <a href=\"https://kalka.design\"", "outline: 3px dashed #000000", "border-radius: 4px 0px 0px 0px", "transform: scale(-1, 1) rotate(30deg)", "data-kalka-type=\"instance\"", "min-width: 20px",
    ] {
        assert!(html.contains(part), "{part}\n{html}")
    }
    // A layer that holds itself, or names one that is not there, stops nothing.
    let flip = d.by_kalka_id("flip").unwrap();
    assert_eq!(kalka_parts::overrides(&d, flip).iter().map(|o| (&*o.node, &*o.field, &o.value)).collect::<Vec<_>>(), [("flip", "fills", &json!(true)), ("x", "text", &json!("Hi"))]);
    assert!(read_scene("Kit", &json!({}), &[]).is_err())
}
