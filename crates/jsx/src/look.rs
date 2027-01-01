// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Elements as layers: what each prop of design JSX is in CSS, written the way the editor writes it.
use crate::bind::{Bound, dress};
use crate::control::{self, Does};
use crate::known::{For, leading};
use crate::run::{Made, Members, Run, Runner, Value, member, shown};
use crate::syntax::{Problem, Reader};
use crate::{Drawing, Token};
use kalka_style::{Rgba, value};
use serde_json::{Value as Json, json};
use std::fmt::Write;

/// How a frame lays out what is in it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Flow {
    None,
    Row,
    Column,
    Grid,
}

/// One layer the code asks for.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Layer {
    pub tag: String,
    /// What `data-kalka-type` says; empty for a plain frame or a text.
    pub kind: &'static str,
    pub name: String,
    pub css: Css,
    pub hidden: bool,
    pub locked: bool,
    /// What CSS cannot say: members of the layer's `data-kalka-props`.
    pub fields: Vec<(&'static str, Json)>,
    /// The variables its look follows.
    pub bound: Vec<Bound>,
    /// The words of a text; the markup of an `<svg>`.
    pub words: String,
    /// For an icon: its name, such as `lucide:heart`. `words` is empty until its drawing is found.
    pub icon: String,
    /// For the root of a control: how it behaves.
    pub control: Option<Json>,
    /// In a control: the role a frame plays, or the value a text shows.
    pub slot: &'static str,
    pub shows: &'static str,
    /// For an instance: its component, and what it is given.
    pub of: String,
    pub given: Vec<(String, String)>,
    /// The place on the canvas, where the code says one.
    pub x: Option<f32>,
    pub y: Option<f32>,
    pub kids: Vec<usize>,
    /// Where the code has it: the first of several when a loop draws them.
    pub at: usize,
}
impl Layer {
    /// How large it says it is, in pixels; nothing for what it leaves to what it holds.
    pub fn size(&self) -> (f32, f32) {
        let px = |n: &str| self.css.get(n).strip_suffix("px").and_then(|v| v.parse::<f32>().ok()).unwrap_or(0.0);
        (px("width"), px("height"))
    }
    pub fn is_text(&self) -> bool {
        TEXTS.contains(&&*self.tag)
    }
}

/// Declarations, each property once.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Css(pub Vec<(&'static str, String)>);
impl Css {
    pub fn get(&self, name: &str) -> &str {
        self.0.iter().find(|d| d.0 == name).map_or("", |d| &d.1)
    }
    pub fn has(&self, name: &str) -> bool {
        self.0.iter().any(|d| d.0 == name)
    }
    /// One that would end the declaration and start another is left out.
    pub fn say(&mut self, name: &'static str, v: impl Into<String>) {
        let v = v.into();
        if v.trim().is_empty() || v.contains(['{', '}']) || kalka_doc::decls(&format!("a: {v}")).map(|d| d.1.len()).ne([v.trim().len()]) {
            return;
        }
        match self.0.iter_mut().find(|d| d.0 == name) {
            Some(d) => d.1 = v,
            None => self.0.push((name, v)),
        }
    }
    pub fn drop(&mut self, names: &[&str]) {
        self.0.retain(|d| !names.contains(&d.0))
    }
    fn stand(&mut self, x: Option<f32>, y: Option<f32>) {
        self.say("position", "absolute");
        self.say("left", value::to_px(x.unwrap_or(0.0)));
        self.say("top", value::to_px(y.unwrap_or(0.0)))
    }
}

const TEXTS: [&str; 8] = ["span", "p", "h1", "h2", "h3", "h4", "h5", "h6"];
const FRAMES: [&str; 14] = ["div", "main", "header", "footer", "nav", "article", "aside", "section", "ul", "li", "a", "button", "form", "label"];

/// How deep layers can stand in one another.
const DEEPEST: usize = 120;

/// Whether words are design JSX and no HTML or SVG: they begin with a layer that only it knows.
pub fn begins(code: &str) -> bool {
    let Some(rest) = code.trim_start().strip_prefix('<') else { return false };
    let tag = &rest[..rest.find(|c: char| !c.is_ascii_alphanumeric() && c != '-').unwrap_or(rest.len())];
    let tag = tag.to_ascii_lowercase();
    ["frame", "view", "text", "rectangle", "ellipse", "star", "group", "component", "component-set", "instance", "icon", "vector"].contains(&tag.as_str())
}
/// Reads design JSX, whole. `tokens` are the document's variables, `around` how the frame it goes in lays
/// out.
pub fn read(code: &str, tokens: &[Token], around: Flow) -> Result<Drawing, Problem> {
    drawn(code, tokens, around, None)
}
/// The same for the component a module exports, with what it is given. An element that the code does not
/// make is an instance of the component with that name.
pub(crate) fn read_component(code: &str, tokens: &[Token], given: &[(String, Given)]) -> Result<Drawing, Problem> {
    drawn(code, tokens, Flow::None, Some(given))
}
/// What a component is given.
#[derive(Clone, Debug, PartialEq)]
pub(crate) enum Given {
    Text(String),
    Number(f64),
    Flag(bool),
    /// Layers of the instance's own, in the place of the property with this id.
    Slot(String),
}
/// The prop of the frame that stands for such layers.
const SLOT: &str = " slot";

fn drawn(code: &str, tokens: &[Token], around: Flow, given: Option<&[(String, Given)]>) -> Result<Drawing, Problem> {
    // Code can nest as deep as it likes: on a stack of its own, `DEEPEST` and `CALLS` always come first.
    kalka_here::thread::scope(|s| {
        let work = kalka_here::thread::Builder::new().name("design-jsx".into()).stack_size(32 << 20).spawn_scoped(s, || {
            let steps = Reader::new(code).program()?;
            let mut r = Runner::new(code, tokens);
            let shown = match given {
                None => r.program(&steps)?,
                Some(given) => {
                    let mut props = Members::new();
                    for (name, v) in given {
                        let v = match v {
                            Given::Text(s) => Value::str(s),
                            Given::Number(n) => Value::Num(*n),
                            Given::Flag(b) => Value::Bool(*b),
                            Given::Slot(id) => {
                                let of = [("name", &**name), ("flex", "col"), (SLOT, id)];
                                r.made(Made { tag: "Frame".into(), props: of.map(|(k, v)| (k.into(), Value::str(v))).into(), kids: vec![], at: code.len() })?
                            }
                        };
                        props.push((name.as_str().into(), v))
                    }
                    r.component(&steps, props)?
                }
            };
            let mut b = Builder { r, out: Drawing::default(), controls: 0, defined: vec![], names_components: given.is_some() };
            b.out.roots = b.children(&shown, around, 0)?;
            if b.out.roots.is_empty() { Err(Problem::new(code, 0, "There is no layer in the code.")) } else { Ok(b.out) }
        });
        let failed = || Problem::new(code, 0, "The code could not be read.");
        work.map_err(|_| failed())?.join().map_err(|_| failed())?
    })
}

struct Builder<'a> {
    r: Runner<'a>,
    out: Drawing,
    /// How many roots of controls are open.
    controls: u32,
    /// The properties of the components that are open, with their kinds.
    defined: Vec<Vec<(String, String)>>,
    /// Whether an element can be a component of the document.
    names_components: bool,
}

impl Builder<'_> {
    fn push(&mut self, l: Layer) -> usize {
        self.out.layers.push(l);
        self.out.layers.len() - 1
    }
    /// Makes the layers of some values.
    fn children(&mut self, kids: &[Value], around: Flow, deep: usize) -> Run<Vec<usize>> {
        let mut out = vec![];
        if deep > DEEPEST {
            return self.r.wrong("Layers are nested too deep.");
        }
        for k in kids {
            self.r.count(1)?;
            match k {
                Value::Element(e) if e.is.tag.is_empty() => out.extend(self.children(&e.is.kids, around, deep + 1)?),
                Value::Element(e) => out.push(self.layer(&e.is, around, deep)?),
                Value::List(l) => out.extend(self.children(&l.is, around, deep + 1)?),
                Value::Str(_) | Value::Num(_) => {
                    let words = k.text().trim().to_string();
                    if !words.is_empty() {
                        out.push(self.push(Layer { tag: "span".into(), words, at: self.r.at, ..Layer::default() }))
                    }
                }
                Value::Function(..) | Value::Known(_) => return self.r.wrong("A function stands where a layer should: call it."),
                Value::Undefined | Value::Null | Value::Bool(_) => {}
                Value::Object(_) => return self.r.wrong("An object stands where a layer should."),
            }
        }
        Ok(out)
    }

    fn layer(&mut self, made: &Made, around: Flow, deep: usize) -> Run<usize> {
        self.r.at = made.at;
        let tag = &*made.tag;
        if tag == "svg" {
            return self.svg(made, around);
        }
        let mut l = Layer { at: made.at, tag: "div".into(), ..Layer::default() };
        let part = control::part(tag);
        let said = Props(&made.props);
        let (mut props, mut kids) = (made.props.clone(), made.kids.clone());
        let mut root = false;
        if let Some(p) = part {
            if matches!(p.does, Does::Slot | Does::Shows) && self.controls == 0 {
                return self.r.wrong(format!("`<{tag}>` must be inside its Root."));
            }
            match p.does {
                Does::Slot => l.slot = p.id,
                Does::Shows => l.shows = p.id,
                _ => {}
            }
            if p.does == Does::Root {
                root = !control::names_component(said);
                if root {
                    l.control = Some(control::spec(p.id, said));
                    props.retain(|x| !control::BEHAVIOUR.contains(&&*x.0));
                    if said.own("name").is_gone() {
                        props.push(("name".into(), Value::str(tag.trim_end_matches(".Root").trim_end_matches(".Item"))))
                    }
                    kids = self.r.gathered(&kids, p.id)?
                }
            } else {
                props = control::completed(made, if p.does == Does::Shows { "Text" } else { tag })
            }
        }
        let p = Props(&props);
        let is_text = matches!(tag, "Text" | "text") || TEXTS.contains(&tag) || !l.shows.is_empty();
        if is_text {
            l.tag = if TEXTS.contains(&tag) { tag } else { "span" }.into()
        } else if FRAMES.contains(&tag) {
            l.tag = tag.into()
        } else if !matches!(tag, "Frame" | "frame" | "View" | "view") {
            l.kind = match tag {
                "Rectangle" | "rectangle" | "Rect" | "rect" => "rectangle",
                "Ellipse" | "ellipse" => "ellipse",
                "Line" | "line" => "line",
                "Star" | "star" => "star",
                "Polygon" | "polygon" => "polygon",
                "Group" | "group" => "group",
                "Section" => "section",
                "Component" | "component" => "component",
                "ComponentSet" | "component-set" | "componentset" => "component-set",
                "Instance" | "instance" => "instance",
                "Icon" | "icon" | "Vector" | "vector" => return self.drawn(p, matches!(tag, "Icon" | "icon"), around),
                _ => match part {
                    Some(_) if root && kids.iter().any(|k| matches!(k, Value::Element(e) if matches!(&*e.is.tag, "Component" | "component"))) => "component-set",
                    Some(_) if root => "component",
                    Some(c) if c.does == Does::Root => "instance",
                    Some(_) => "",
                    None if self.names_components && tag.starts_with(|c: char| c.is_uppercase()) => "instance",
                    None => return self.r.wrong(format!("`<{tag}>` is not a layer. Use Frame, Text, Rectangle, Ellipse…")),
                },
            }
        }
        name(p, &mut l);
        l.fields = fields(p);
        let flow = if is_text { Flow::None } else { flow_in(p) };
        place(p, around, &mut l.css);
        lay_out(p, flow, &mut l.css);
        // On the page nothing says how wide a frame is that goes by what it holds.
        if around == Flow::None && flow != Flow::None && !l.css.has("width") {
            l.css.say("width", "fit-content")
        }
        paint(p, l.kind, &mut l.css);
        if is_text {
            type_set(p, &mut l.css);
            for k in &kids {
                words_of(k, &mut l.words)
            }
            if kids.is_empty() {
                l.words = ["text", "characters", "content", "value"].iter().map(|n| p.get(n)).find(|v| !v.is_gone()).map(|v| v.text()).unwrap_or_default()
            }
            if l.words.contains('\n') {
                l.css.say("white-space", "pre-wrap")
            }
            kids.clear()
        }
        let refs = p.own("propertyRefs");
        if !refs.is_gone() {
            let said = self.r.references(refs, is_text, l.kind, self.defined.last())?;
            l.fields.push(("componentPropertyReferences", said))
        }
        if let Some(id) = p.own(SLOT).as_str() {
            l.fields.push(("componentPropertyReferences", json!([{ "field": "SLOT_CONTENT", "propertyId": id }])))
        }
        let own = p.own("properties");
        let is_component = matches!(l.kind, "component" | "component-set");
        // A variant has the properties of its set.
        let mut known = if l.kind == "component" { self.defined.last().cloned() } else { None }.unwrap_or_default();
        if !own.is_gone() && l.kind != "instance" {
            let said = self.r.definitions(own, l.kind)?;
            known.extend(said.as_array().into_iter().flatten().map(|d| (d["id"].as_str().unwrap_or("").into(), d["type"].as_str().unwrap_or("").into())));
            l.fields.push(("componentPropertyDefinitions", said))
        }
        l.bound = self.r.bindings(p, is_text, l.kind, &l.css)?;
        if matches!(l.kind, "star" | "polygon") {
            shape(p, &mut l)
        }
        if l.kind == "instance" {
            l.of = ["of", "component", "componentId"].iter().map(|n| p.own(n)).find(|v| !v.is_gone()).map(|v| v.text()).unwrap_or_default();
            if l.of.is_empty() && part.is_none() && !matches!(tag, "Instance" | "instance") {
                l.of = tag.into()
            }
            if l.of.is_empty() {
                return self.r.wrong("An `Instance` says its component in `of`.");
            }
            let plain = |v: &Value| matches!(v, Value::Str(_) | Value::Bool(_) | Value::Num(_));
            l.given = own.object().into_iter().flatten().chain(props.iter().filter(|x| !OF_A_BOX.contains(&&*x.0))).filter(|x| plain(&x.1)).map(|x| (x.0.to_string(), x.1.text())).collect();
            kids.clear()
        }
        if around != Flow::None && p.is_placed() {
            l.css.stand(l.x, l.y)
        }
        let me = self.push(l);
        self.controls += u32::from(root);
        if is_component {
            self.defined.push(known)
        }
        let inside = self.children(&kids, flow, deep + 1)?;
        if is_component {
            self.defined.pop();
        }
        self.controls -= u32::from(root);
        if tag == control::PANELS {
            // The first panel shows; the others do once they are chosen.
            for (k, i) in kids.iter().zip(&inside).skip(1) {
                if matches!(k, Value::Element(e) if member(&e.is.props, "visible").is_gone()) {
                    self.out.layers[*i].hidden = true
                }
            }
        }
        self.settle(me, inside, flow, p);
        Ok(me)
    }
    /// Gives a layer what it holds, and to that what only the layer around knows.
    fn settle(&mut self, me: usize, inside: Vec<usize>, flow: Flow, p: Props) {
        // Without a word on it, layers stand at the start and are as wide as they need.
        let start = matches!(flow, Flow::Row | Flow::Column) && p.get("items").is_gone();
        let mut stands = false;
        for i in &inside {
            let l = &mut self.out.layers[*i];
            if flow == Flow::None {
                l.css.stand(l.x, l.y)
            }
            let free = l.css.get("position") == "absolute";
            stands |= free;
            if start && !free && !l.css.has("align-self") && !l.css.has(if flow == Flow::Row { "height" } else { "width" }) {
                l.css.say("align-self", "flex-start")
            }
        }
        // What stands by its own place needs a frame to stand in.
        if stands && !self.out.layers[me].css.has("position") {
            self.out.layers[me].css.say("position", "relative")
        }
        self.out.layers[me].kids = inside
    }

    /// An icon, or a vector, which has a paint and a size and is drawn with the pen.
    fn drawn(&mut self, p: Props, is_icon: bool, around: Flow) -> Run<usize> {
        let mut l = Layer { tag: "svg".into(), at: self.r.at, ..Layer::default() };
        name(p, &mut l);
        if is_icon {
            if l.name.find(':').unwrap_or(0) == 0 {
                return self.r.wrong("An `Icon` says which one in `name`, such as \"lucide:heart\".");
            }
            l.icon = std::mem::take(&mut l.name);
            l.name = p.word("label")
        }
        place(p, around, &mut l.css);
        let size = p.get("size").num().unwrap_or(24.0) as f32;
        for side in ["width", "height"] {
            if !l.css.has(side) {
                l.css.say(side, value::to_px(size))
            }
        }
        if !l.css.has("flex") && !l.css.has("flex-shrink") {
            l.css.say("flex-shrink", "0")
        }
        if is_icon {
            l.css.say("color", color(&p.get("color")).unwrap_or_else(|| "#000000".into()))
        } else {
            let ink = ["fill", "bg", "color"].iter().find_map(|n| color(&p.get(n))).unwrap_or_else(|| "#000000".into());
            l.words = format!("<svg><path d=\"\" fill=\"{}\"/></svg>", escaped(&ink));
            l.css.say("display", "block");
            l.css.say("overflow", "visible")
        }
        if around != Flow::None && p.is_placed() {
            l.css.stand(l.x, l.y)
        }
        Ok(self.push(l))
    }
    /// An `<svg>`: named, placed and coloured like a layer, as large as it says, or as its `viewBox` says.
    fn svg(&mut self, made: &Made, around: Flow) -> Run<usize> {
        let p = Props(&made.props);
        let mut l = Layer { tag: "svg".into(), at: made.at, fields: dress(p), ..Layer::default() };
        name(p, &mut l);
        if let Some(c) = color(p.own("color")) {
            l.css.say("color", c)
        }
        let (w, h) = (p.own("w").num(), p.own("h").num());
        let style = p.own("style");
        let sized = ["width", "height"].iter().any(|n| !p.own(n).is_gone() || !style.get(n).is_gone());
        if w.is_some() || h.is_some() || !sized {
            let view: Vec<f64> = p.own("viewBox").text().split([' ', ',']).filter(|x| !x.is_empty()).filter_map(|x| x.parse().ok()).collect();
            let (vw, vh) = if let [_, _, w, h] = view[..] { (w, h) } else { (24.0, 24.0) };
            let (vw, vh) = if vw > 0.0 && vh > 0.0 { (vw, vh) } else { (24.0, 24.0) };
            // The longer side is the size.
            let k = w.map(|w| w / vw).or(h.map(|h| h / vh)).or(p.own("size").num().map(|s| s / vw.max(vh))).unwrap_or(1.0);
            l.css.say("width", value::to_px((vw * k) as f32));
            l.css.say("height", value::to_px(if w.is_some() { h } else { None }.unwrap_or(vh * k) as f32));
            l.css.say("flex-shrink", "0")
        }
        if around != Flow::None && (p.any(&["x", "y"])) {
            l.css.stand(l.x, l.y)
        }
        // What says its place is no attribute of a drawing.
        let own = Made { tag: made.tag.clone(), props: made.props.iter().filter(|x| !["name", "size", "w", "h", "x", "y", "color", "strokeWidthProfile", "strokeBrush", "strokeAlign"].contains(&&*x.0)).cloned().collect(), kids: made.kids.clone(), at: made.at };
        markup(&own, &mut l.words);
        Ok(self.push(l))
    }
}

/// The props of an element, by any of the names people give them.
#[derive(Clone, Copy)]
pub(crate) struct Props<'a>(pub &'a Members);

/// The name design JSX writes, the others people do, and those that `style` says it under.
const NAMES: [(&str, &[&str], &[&str]); 21] = [
    ("w", &["width"], &["width"]),
    ("h", &["height"], &["height"]),
    ("bg", &["fill", "background", "backgroundColor"], &["background", "backgroundColor"]),
    ("stroke", &["border", "borderColor"], &["borderColor"]),
    ("strokeWidth", &["borderWidth"], &["borderWidth"]),
    ("rounded", &["cornerRadius", "borderRadius"], &["borderRadius"]),
    ("rotate", &["rotation"], &[]),
    ("p", &["padding"], &[]),
    ("colStart", &["col"], &[]),
    ("rowStart", &["row"], &[]),
    ("justify", &["justifyContent"], &[]),
    ("items", &["align", "alignItems"], &[]),
    ("size", &["fontSize"], &["fontSize"]),
    ("font", &["fontFamily"], &[]),
    ("weight", &["fontWeight"], &["fontWeight"]),
    ("textAlign", &["textAlignHorizontal", "textHorizontalAlignment"], &[]),
    ("textAlignVertical", &["textVerticalAlignment"], &[]),
    ("color", &[], &["color"]),
    ("opacity", &[], &["opacity"]),
    ("strokeDash", &["dashPattern"], &[]),
    ("flex", &["flow", "dir"], &[]),
];
/// What an instance says of its box, which is nothing its component asks for.
const OF_A_BOX: [&str; 40] = [
    "name", "key", "of", "component", "componentId", "w", "h", "width", "height", "minW", "maxW", "minH", "maxH", "x", "y", "top", "left", "position", "grow", "opacity", "visible", "locked", "rotate", "rotation", "constraints", "bg", "fill", "stroke",
    "strokeWidth", "rounded", "interactions", "style", "colStart", "colSpan", "rowStart", "rowSpan", "justifySelf", "alignSelf", "bind", "propertyRefs",
];

pub(crate) fn is_of_a_box(prop: &str) -> bool {
    OF_A_BOX.contains(&prop)
}
/// The other names of a prop.
pub(crate) fn also(prop: &str) -> &'static [&'static str] {
    NAMES.iter().find(|n| n.0 == prop).map_or(&[], |n| n.1)
}

impl Props<'_> {
    /// A prop by exactly this name.
    pub fn own(&self, name: &str) -> &Value {
        member(self.0, name)
    }
    pub fn get(&self, name: &str) -> Value {
        let v = self.own(name);
        if !v.is_gone() {
            return v.clone();
        }
        let Some((_, others, styles)) = NAMES.iter().find(|n| n.0 == name) else { return Value::Undefined };
        // `dir` is also the direction of a text, `flow` that of a line.
        let others = others.iter().map(|n| self.own(n)).filter(|v| !matches!(v.as_str(), Some("rtl" | "ltr")));
        if let Some(v) = others.into_iter().find(|v| !v.is_gone()) {
            return v.clone();
        }
        let style = self.own("style");
        let v = styles.iter().map(|n| style.get(n)).find(|v| !v.is_gone()).unwrap_or(&Value::Undefined);
        match v.as_str().and_then(|s| s.strip_suffix("px")).and_then(|s| s.trim().parse().ok()) {
            Some(n) => Value::Num(n),
            None => v.clone(),
        }
    }
    pub fn any(&self, names: &[&str]) -> bool {
        self.0.iter().any(|x| names.contains(&&*x.0))
    }
    fn word(&self, name: &str) -> String {
        self.get(name).as_str().unwrap_or("").into()
    }
    fn lower(&self, name: &str) -> String {
        self.word(name).to_lowercase()
    }
    /// Whether a layer stands by its own place in a frame that lays out.
    fn is_placed(&self) -> bool {
        self.word("position") == "absolute" || self.any(&["x", "y", "top", "left"])
    }
}

fn name(p: Props, l: &mut Layer) {
    l.name = p.word("name");
    l.hidden = matches!(p.own("visible"), Value::Bool(false)) || p.own("hidden").truth();
    l.locked = p.own("locked").truth();
    let of = |a: &str, b: &str| p.own(a).num().or(p.own(b).num()).map(|n| n as f32);
    (l.x, l.y) = (of("x", "left"), of("y", "top"))
}

/// What a layer keeps beside its CSS, for the props that set some.
fn fields(p: Props) -> Vec<(&'static str, Json)> {
    let mut out = vec![];
    if let Some(n) = p.own("cornerSmoothing").num().filter(|n| *n > 0.0) {
        out.push(("cornerSmoothing", json_num(n.min(1.0))))
    }
    let mask = p.own("mask");
    if mask.truth() {
        out.push(("isMask", json!(true)));
        let how = mask.text().to_uppercase();
        if matches!(&*how, "LUMINANCE" | "VECTOR") {
            out.push(("maskType", how.into()))
        }
    }
    for (n, field) in [("reverseZIndex", "itemReverseZIndex"), ("strokesInLayout", "strokesIncludedInLayout")] {
        if p.own(n).truth() {
            out.push((field, json!(true)))
        }
    }
    out
}

/// A number as JSON writes it, whole when it is.
pub(crate) fn json_num(n: f64) -> Json {
    if n.fract() == 0.0 && n.abs() < 1e15 { json!(n as i64) } else { json!(n) }
}

/// A number in pixels, or a length or a variable as it is.
pub(crate) fn length(v: &Value) -> Option<String> {
    match v {
        Value::Num(n) if n.is_finite() => Some(format!("{}px", shown(*n))),
        Value::Str(s) => {
            let s = s.trim();
            let known = s.starts_with("var(") || s.starts_with("calc(") || ["px", "%", "em", "vw", "vh"].iter().any(|u| s.strip_suffix(u).is_some_and(|n| n.trim_end_matches('r').parse::<f64>().is_ok()));
            if known { Some(s.into()) } else { s.parse::<f64>().ok().filter(|n| n.is_finite()).map(|n| format!("{}px", shown(n))) }
        }
        _ => None,
    }
}

/// A colour as text, whether written in CSS or as `{ r, g, b, a }` from 0 to 1.
pub(crate) fn color(v: &Value) -> Option<String> {
    if let Some(s) = v.as_str() {
        return Some(s.trim().into()).filter(|s: &String| !s.is_empty());
    }
    v.get("r").num()?;
    let part = |n: &str, or: f64| (v.get(n).num().unwrap_or(or).clamp(0.0, 1.0)) as f32;
    Some(Rgba { r: part("r", 0.0), g: part("g", 0.0), b: part("b", 0.0), a: part("a", 1.0) }.css())
}
/// How a frame lays out what is in it. Padding or an alignment says that it does.
fn flow_in(p: Props) -> Flow {
    if p.own("grid").truth() {
        return Flow::Grid;
    }
    let flex = p.get("flex");
    let hinted = p.any(&["p", "padding", "px", "py", "pt", "pr", "pb", "pl", "justify", "justifyContent", "items", "align", "alignItems", "gap", "wrap"]);
    match flex.as_str() {
        Some("none") => Flow::None,
        Some("grid") => Flow::Grid,
        Some("col" | "column" | "vertical") => Flow::Column,
        Some(_) => Flow::Row,
        None if flex.is_gone() && !hinted => Flow::None,
        None => Flow::Column,
    }
}

/// The size of a layer and where it stands, under a frame that lays out as `around` says.
fn place(p: Props, around: Flow, css: &mut Css) {
    let free = around == Flow::None || p.is_placed();
    for (n, name, along) in [("w", "width", Flow::Row), ("h", "height", Flow::Column)] {
        let v = p.get(n);
        let main = !free && around == along;
        if let Some(px) = length(&v) {
            css.say(name, px);
            // CSS shrinks what does not fit; a length asked for is kept.
            if main {
                css.say("flex-shrink", "0")
            }
        } else if v.as_str() == Some("fill") {
            if free {
                css.say(name, "100%")
            } else if main {
                css.say("flex", "1 1 0")
            } else if around != Flow::Grid {
                css.say("align-self", "stretch")
            }
        }
    }
    for (n, name) in [("minW", "min-width"), ("maxW", "max-width"), ("minH", "min-height"), ("maxH", "max-height")] {
        if let Some(px) = length(p.own(n)) {
            css.say(name, px)
        }
    }
    if let Some(n) = p.own("grow").num().filter(|n| !free && *n > 0.0) {
        css.say("flex", format!("{} 1 0", shown(n)))
    }
    if around == Flow::Grid && !free {
        for (from, span, name) in [("colStart", "colSpan", "grid-column"), ("rowStart", "rowSpan", "grid-row")] {
            let (from, span) = (p.get(from), p.own(span));
            match (from.is_gone(), span.is_gone()) {
                (true, true) => {}
                (true, false) => css.say(name, format!("span {}", span.text())),
                (false, true) => css.say(name, from.text()),
                _ => css.say(name, format!("{} / span {}", from.text(), span.text())),
            }
        }
        css.say("justify-self", p.word("justifySelf"));
        css.say("align-self", p.word("alignSelf"))
    }
}

fn lay_out(p: Props, flow: Flow, css: &mut Css) {
    match flow {
        Flow::None => return,
        Flow::Grid => {
            css.say("display", "grid");
            for (n, name) in [("columns", "grid-template-columns"), ("rows", "grid-template-rows")] {
                match p.own(n) {
                    Value::Num(n) => css.say(name, format!("repeat({}, minmax(0, 1fr))", shown(*n))),
                    v => css.say(name, v.as_str().unwrap_or("")),
                }
            }
        }
        _ => {
            css.say("display", "flex");
            css.say("flex-direction", if flow == Flow::Row { "row" } else { "column" });
            if p.own("wrap").truth() {
                css.say("flex-wrap", "wrap")
            }
        }
    }
    let gap = length(p.own("gap"));
    match (length(p.own("rowGap")), length(p.own("columnGap"))) {
        (None, None) => css.say("gap", gap.unwrap_or_default()),
        (row, col) => {
            let both = gap.unwrap_or("0px".into());
            css.say("gap", format!("{} {}", row.as_ref().unwrap_or(&both), col.as_ref().unwrap_or(&both)))
        }
    }
    css.say(
        "justify-content",
        match &*p.word("justify") {
            "center" => "center",
            "end" | "flex-end" => "flex-end",
            "between" | "space-between" => "space-between",
            "around" | "space-around" => "space-around",
            "evenly" | "space-evenly" => "space-evenly",
            _ => "",
        },
    );
    css.say(
        "align-items",
        match &*p.word("items") {
            "center" => "center",
            "baseline" => "baseline",
            "stretch" => "stretch",
            "end" | "flex-end" => "flex-end",
            _ if flow == Flow::Grid => "",
            _ => "flex-start",
        },
    );
    if p.word("flow") == "rtl" || p.word("dir") == "rtl" {
        css.say("direction", "rtl")
    }
    let side = |names: [&str; 2]| names.iter().find_map(|n| length(p.own(n))).or_else(|| length(&p.get("p"))).unwrap_or("0px".into());
    let sides = [side(["pt", "py"]), side(["pr", "px"]), side(["pb", "py"]), side(["pl", "px"])];
    if sides.iter().any(|s| s != "0px") {
        css.say("padding", four(&sides))
    }
}

/// Four sides as a shorthand.
fn four(s: &[String; 4]) -> String {
    let [t, r, b, l] = s;
    if t == r && r == b && b == l {
        t.clone()
    } else if t == b && l == r {
        format!("{t} {r}")
    } else {
        s.join(" ")
    }
}

fn paint(p: Props, kind: &str, css: &mut Css) {
    let fill = |v: &Value| For::Paint.of(v).map(str::to_string).or_else(|| color(v)).filter(|s| !s.is_empty());
    let mut fills: Vec<String> = match p.own("fills").list() {
        Some(l) => l.iter().filter_map(fill).collect(),
        None => fill(&p.get("bg")).into_iter().collect(),
    };
    let first = |name: &str| p.own("strokes").list().and_then(|l| l.first()).map(|s| s.get(name).clone()).filter(|v| !v.is_gone());
    let tint = first("color").and_then(|v| color(&v)).or_else(|| color(&p.get("stroke")));
    let width = length(&first("weight").unwrap_or_else(|| p.get("strokeWidth"))).unwrap_or("1px".into());
    if kind == "line" {
        css.say("background", tint.clone().or(fills.into_iter().next()).unwrap_or("#000000".into()));
        css.say("height", width)
    } else {
        // The last paint is on top, the first in CSS, where only the lowest may be a plain colour.
        for f in fills.iter_mut().skip(1).filter(|f| !f.contains("gradient(")) {
            *f = format!("linear-gradient({f}, {f})")
        }
        fills.reverse();
        css.say("background", fills.join(", "));
        if let Some(tint) = tint {
            let dashed = first("dash").unwrap_or_else(|| p.get("strokeDash")).list().is_some();
            let line = if dashed { "dashed" } else { "solid" };
            let side = p.lower("strokeAlign");
            let weights = p.own("strokeWeights");
            if weights.object().is_some() {
                css.say("border-width", four(&["top", "right", "bottom", "left"].map(|k| length(weights.get(k)).unwrap_or("0px".into()))));
                css.say("border-style", line);
                css.say("border-color", tint)
            } else if matches!(&*side, "center" | "outside") && !p.own("strokesInLayout").truth() {
                // Only an outline goes past the box.
                css.say("outline", format!("{width} {line} {tint}"));
                if side == "center" {
                    css.say("outline-offset", value::to_px(-value::px(&width).unwrap_or(1.0) / 2.0))
                }
            } else {
                css.say("border", format!("{width} {line} {tint}"))
            }
        }
    }
    let round = length(&p.get("rounded")).unwrap_or("0px".into());
    let corners = ["roundedTL", "roundedTR", "roundedBR", "roundedBL"].map(|k| length(p.own(k)).unwrap_or(round.clone()));
    if kind == "ellipse" {
        css.say("border-radius", "50%")
    } else if corners.iter().any(|c| c != "0px") {
        css.say("border-radius", if corners.iter().all(|c| *c == corners[0]) { corners[0].clone() } else { corners.join(" ") })
    }
    let o = p.get("opacity");
    if !o.is_gone() {
        css.say("opacity", o.text())
    }
    if let Some(n) = p.get("rotate").num().filter(|n| *n != 0.0) {
        css.say("transform", format!("rotate({}deg)", shown(n)))
    }
    match &*p.lower("blendMode").replace('_', "-") {
        "" | "normal" | "pass-through" => {}
        "linear-dodge" => css.say("mix-blend-mode", "plus-lighter"),
        b => css.say("mix-blend-mode", b),
    }
    if matches!(&*p.word("overflow"), "hidden" | "clip") {
        css.say("overflow", "hidden")
    }
    let effects = p.own("effects").list().unwrap_or(&[]);
    let made = |of: For| effects.iter().filter_map(move |e| of.of(e)).map(str::to_string);
    let mut shadows: Vec<String> = made(For::Shadow).collect();
    let said = p.own("shadow");
    shadows.extend(For::Shadow.of(said).map(str::to_string));
    shadows.extend(value::list(said.as_str().unwrap_or("")).filter(|s| *s != "none").map(with_units));
    css.say("box-shadow", shadows.join(", "));
    let blur = p.own("blur").num().map(|n| format!("blur({}px)", shown(n)));
    css.say("filter", blur.or(made(For::Blur).next_back()).unwrap_or_default());
    css.say("backdrop-filter", made(For::Behind).next_back().unwrap_or_default())
}

/// `0 4 8 #0002` with the units CSS wants.
fn with_units(s: &str) -> String {
    value::words(s).map(|w| if w.parse::<f32>().is_ok() { format!("{w}px") } else { w.into() }).collect::<Vec<_>>().join(" ")
}

fn type_set(p: Props, css: &mut Css) {
    let font = p.word("font");
    css.say("font-family", if font.contains(' ') && !font.contains([',', '"', '\'', '(']) { format!("\"{font}\"") } else { font });
    css.say("font-size", length(&p.get("size")).unwrap_or_default());
    match p.get("weight") {
        Value::Num(n) => css.say("font-weight", shown(n)),
        Value::Str(s) => css.say(
            "font-weight",
            match &*s.to_lowercase().replace([' ', '-'], "") {
                "thin" => "100",
                "light" => "300",
                "medium" => "500",
                "semibold" => "600",
                "bold" => "700",
                "extrabold" => "800",
                "black" => "900",
                n if !leading(n).is_nan() || n.starts_with("var(") => &s,
                _ => "400",
            },
        ),
        _ => {}
    }
    if p.own("italic").truth() {
        css.say("font-style", "italic")
    }
    css.say("color", color(&p.get("color")).or_else(|| color(&p.get("bg"))).unwrap_or_default());
    // What would be behind the words is their colour here.
    css.drop(&["background"]);
    let line = p.own("lineHeight");
    css.say("line-height", length(line).unwrap_or_default());
    css.say("letter-spacing", length(p.own("letterSpacing")).unwrap_or_default());
    css.say(
        "text-align",
        match &*p.lower("textAlign") {
            "center" => "center",
            "right" | "end" => "right",
            s if s.starts_with("justif") => "justify",
            _ => "",
        },
    );
    match &*p.lower("textAlignVertical") {
        "center" | "middle" => css.say("align-content", "center"),
        "bottom" => css.say("align-content", "end"),
        _ => {}
    }
    match &*p.lower("textDecoration") {
        "underline" => css.say("text-decoration", "underline"),
        "strikethrough" | "line-through" => css.say("text-decoration", "line-through"),
        _ => {}
    }
    match &*p.lower("textCase") {
        "upper" | "uppercase" => css.say("text-transform", "uppercase"),
        "lower" | "lowercase" => css.say("text-transform", "lowercase"),
        "title" | "capitalize" => css.say("text-transform", "capitalize"),
        _ => {}
    }
    if p.word("dir") == "rtl" {
        css.say("direction", "rtl")
    }
    let most = p.own("maxLines").num();
    if let Some(n) = most.filter(|n| *n > 1.0) {
        css.say("display", "-webkit-box");
        css.say("-webkit-box-orient", "vertical");
        css.say("-webkit-line-clamp", shown(n));
        css.say("overflow", "hidden")
    } else if p.own("truncate").truth() || most.is_some() {
        css.say("white-space", "nowrap");
        css.say("overflow", "hidden");
        css.say("text-overflow", "ellipsis")
    }
    // The box follows the words that way, whatever size is written.
    match &*p.lower("textAutoResize") {
        "width" | "width_and_height" => css.drop(&["width", "height"]),
        "height" => css.drop(&["height"]),
        "truncate" if !css.has("text-overflow") => {
            css.say("overflow", "hidden");
            css.say("text-overflow", "ellipsis")
        }
        _ => {}
    }
}

/// The words in a text, those of an element in it, such as a link, too.
fn words_of(v: &Value, out: &mut String) {
    match v {
        Value::Element(e) if &*e.is.tag == "br" => out.push('\n'),
        Value::Element(e) => e.is.kids.iter().for_each(|k| words_of(k, out)),
        Value::List(l) => l.is.iter().for_each(|k| words_of(k, out)),
        Value::Str(_) | Value::Num(_) => out.push_str(&v.text()),
        _ => {}
    }
}

/// A star or a polygon, drawn in its box as Figma does, from the top.
fn shape(p: Props, l: &mut Layer) {
    let (w, h) = (p.get("w").num().unwrap_or(100.0), p.get("h").num().unwrap_or(100.0));
    let star = l.kind == "star";
    let n = p.own("pointCount").num().or(p.own("points").num()).unwrap_or(if star { 5.0 } else { 3.0 }).clamp(3.0, 60.0) as usize;
    let inner = p.own("innerRadius").num().unwrap_or(0.382);
    let all = if star { n * 2 } else { n };
    let points: Vec<String> = (0..all)
        .map(|i| {
            let k = if star && i % 2 == 1 { inner } else { 1.0 };
            let (sin, cos) = (i as f64 * std::f64::consts::TAU / all as f64).sin_cos();
            let round = |v: f64| shown((v * 100.0).round() / 100.0);
            format!("{},{}", round(w / 2.0 * (1.0 + k * sin)), round(h / 2.0 * (1.0 - k * cos)))
        })
        .collect();
    // A drawing says its paints itself, and the variables they follow.
    let tied = |css: [&str; 2], plain: String| l.bound.iter().find(|b| css.contains(&b.css)).map_or(plain, |b| b.to.clone());
    let fill = tied(["background"; 2], color(&p.get("bg")).unwrap_or_default());
    let edge = tied(["border-color", "outline-color"], color(&p.get("stroke")).unwrap_or_default());
    let brush = dress(p);
    // Only a path can be drawn with a brush.
    let mut out = format!("<svg viewBox=\"0 0 {} {}\">", shown(w), shown(h));
    out += &if brush.iter().all(|b| b.0 == "strokeAlign") { format!("<polygon points=\"{}\"", points.join(" ")) } else { format!("<path d=\"M{} Z\"", points.join(" L")) };
    out += &format!(" fill=\"{}\"", if fill.is_empty() { "none".into() } else { escaped(&fill) });
    if !edge.is_empty() {
        out += &format!(" stroke=\"{}\" stroke-width=\"{}\"", escaped(&edge), shown(p.get("strokeWidth").num().unwrap_or(1.0)));
        for (n, name) in [("strokeCap", "stroke-linecap"), ("strokeJoin", "stroke-linejoin")] {
            let how = p.lower(n);
            if matches!((&*how, n), ("round", _) | ("square", "strokeCap") | ("bevel", "strokeJoin")) {
                out += &format!(" {name}=\"{how}\"")
            }
        }
    }
    l.words = out + "/></svg>";
    l.tag = "svg".into();
    l.fields.extend(brush);
    // The type stays: the editor counts the points with it.
    l.bound.retain(|b| matches!(b.css, "width" | "height" | "opacity"));
    l.css.0.retain(|d| d.0 != "background" && !d.0.starts_with("border") && !d.0.starts_with("outline"));
    l.css.say("width", format!("{}px", shown(w)));
    l.css.say("height", format!("{}px", shown(h)))
}

/// An element drawn as SVG, back in SVG's own spelling. What runs or opens something else is left out.
fn markup(m: &Made, out: &mut String) {
    let tag = &*m.tag;
    if matches!(tag, "script" | "foreignObject" | "iframe" | "") {
        return;
    }
    let _ = write!(out, "<{tag}");
    for (n, v) in &m.props {
        let lower = n.to_ascii_lowercase();
        if v.is_gone() || matches!(&**n, "key" | "children") || lower.starts_with("on") {
            continue;
        }
        let text = match v.object() {
            Some(all) => all.iter().map(|(k, v)| format!("{}: {}", dashed(k), v.text())).collect::<Vec<_>>().join("; "),
            None => v.text(),
        };
        if lower.ends_with("href") && !(text.starts_with('#') || text.starts_with("http") || text.starts_with("data:image/")) {
            continue;
        }
        let name = if &**n == "className" { "class".into() } else if is_dashed(n) { dashed(n) } else { n.to_string() };
        let _ = write!(out, " {name}=\"{}\"", escaped(&text));
    }
    out.push('>');
    for k in &m.kids {
        inner(k, out)
    }
    let _ = write!(out, "</{tag}>");
}
fn inner(v: &Value, out: &mut String) {
    match v {
        Value::Element(e) if e.is.tag.is_empty() => e.is.kids.iter().for_each(|k| inner(k, out)),
        Value::Element(e) => markup(&e.is, out),
        Value::List(l) => l.is.iter().for_each(|k| inner(k, out)),
        Value::Str(_) | Value::Num(_) => out.push_str(&escaped(&v.text())),
        _ => {}
    }
}
fn escaped(s: &str) -> String {
    let mut out = String::new();
    kalka_doc::escape_attr(&mut out, s);
    out.replace('<', "&lt;")
}

/// Attributes that React writes in one word and SVG in several; the others keep their capitals.
fn is_dashed(n: &str) -> bool {
    let starts = ["stroke", "fill", "stop", "font", "text", "flood", "marker", "clip", "color", "letter", "word", "dominant", "alignment", "vector", "shape", "paint", "image", "baseline", "lighting", "writing", "pointer"];
    let exact = ["textLength", "markerWidth", "markerHeight", "markerUnits", "clipPathUnits"];
    !exact.contains(&n) && n.bytes().any(|c| c.is_ascii_uppercase()) && starts.iter().any(|s| n.starts_with(s))
}
pub(crate) fn dashed(n: &str) -> String {
    let mut out = String::new();
    for c in n.chars() {
        if c.is_ascii_uppercase() {
            out.push('-')
        }
        out.push(c.to_ascii_lowercase())
    }
    out
}
