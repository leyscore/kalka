// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A file's pages and layers, as the HTML and CSS Kalka writes for them.
use crate::boxes::{Flow, Kind, Layer, PAGE, is_layer, page_color};
use crate::css::*;
use crate::html::Html;
use crate::instance::{Changed, Scope};
use crate::kiwi::{Guid, Val, key};
use crate::library::Props;
use crate::paint::{Effects, blend, kind, opacity, paints};
use crate::record::{Fields, Fig, Slot};
use kalka_shade::Shade;
use serde_json::{Value, json};
use std::borrow::Cow;
use std::collections::HashMap;

/// How deep layers may nest, and how much a document may hold: a file can have instances of instances that
/// multiply without end.
const DEEPEST: usize = 120;
const MOST_LAYERS: usize = 2_000_000;
const MOST_BYTES: usize = 2_000_000_000;
const FLOW: &str = "prototypeStartingPoint";

pub struct Page {
    pub id: String,
    pub name: String,
    pub internal: bool,
    /// What `project.json` keeps of it beside its layers.
    pub props: Props,
    pub html: Html,
    /// Its layers on the canvas: id, x and y.
    pub boards: Vec<Value>,
}

/// What is around a layer in the page's HTML.
#[derive(Clone, Copy)]
struct Around {
    /// A link may be written here: HTML has none inside another, nor in a button.
    links: bool,
    depth: usize,
    /// The record is a shared style's.
    style: bool,
}

pub struct Out<'a> {
    f: &'a Fig,
    pub pages: Vec<Page>,
    layers: usize,
    /// The page being written.
    html: Html,
    /// The id of each layer inside an instance, by the records that lead there.
    ids: HashMap<Box<[Guid]>, u32>,
    /// What each open instance changes, as its `instanceOverrides` lists it, outermost first.
    notes: Vec<String>,
    /// The frame the page's only flow starts at, in files from before pages had several.
    start: Option<Guid>,
}

impl<'a> Out<'a> {
    pub fn new(f: &'a Fig) -> Out<'a> {
        Out { f, pages: vec![], layers: 0, html: Html::default(), ids: HashMap::new(), notes: vec![], start: None }
    }
    /// The file holds more than this app opens: what is written is not all of it.
    pub fn is_too_much(&self) -> bool {
        self.layers >= MOST_LAYERS || self.html.len() + self.pages.iter().map(|p| p.html.len()).sum::<usize>() >= MOST_BYTES
    }

    /// The pages in their order, those of Figma's own last, then the shared styles.
    pub fn write(&mut self) {
        let f = self.f;
        let root = f.find(Guid::default()).map_or(&[][..], |r| f.kids(r));
        let pages = root.iter().copied().filter(|r| f.fields(*r).word(key::r#type) == "CANVAS");
        let (hidden, shown): (Vec<u32>, Vec<u32>) = pages.partition(|r| f.fields(*r).yes(key::internalOnly, false));
        for r in shown.into_iter().chain(hidden) {
            self.write_page(r)
        }
        self.write_styles()
    }

    fn write_page(&mut self, r: u32) {
        let f = self.f;
        let s = f.fields(r);
        let internal = s.yes(key::internalOnly, false);
        let kids: Vec<u32> = f.kids(r).iter().copied().filter(|k| is_layer(f.fields(*k))).collect();
        if internal && kids.is_empty() {
            return;
        }
        let name = s.text(key::name);
        let mut page = Page {
            id: f.id_of(r).to_string(),
            name: if name.is_empty() { format!("Page {}", self.pages.len() + 1) } else { name.into() },
            internal,
            props: Props::new(),
            html: Html::default(),
            boards: vec![],
        };
        if let Some(c) = page_color(s).filter(|_| !internal) {
            page.props.insert("pageBackground".into(), json!(c.hex().to_uppercase()));
        }
        if !internal {
            s.device_props(&mut page.props)
        }
        // Before a page had several flows, it named the frame its only one starts at.
        let start = s.get(key::prototypeStartNodeID).guid();
        self.start = Some(start).filter(|i| i.is() && kids.iter().all(|k| f.fields(*k).flow().is_null()));
        let entries = s.entries(&[]);
        if !entries.is_empty() {
            page.props.insert("pluginData".into(), entries.into());
        }
        for (i, k) in kids.iter().enumerate() {
            let s = f.fields(*k);
            let me = s.layer(&s.ours());
            page.boards.push(json!({ "id": f.id_of(*k).to_string(), "x": place(me.x), "y": place(me.y) }));
            self.write_layer(*k, &PAGE, kids.len() - i, Around { links: true, depth: 0, style: false }, &Scope::default())
        }
        page.html = std::mem::take(&mut self.html);
        self.pages.push(page)
    }

    /// Puts the shared styles on the page kept for them.
    fn write_styles(&mut self) {
        let list = self.f.styles();
        if list.is_empty() {
            return;
        }
        let i = self.pages.iter().position(|p| p.internal).unwrap_or_else(|| {
            self.pages.push(Page { id: "k:styles".into(), name: "Internal Only Canvas".into(), internal: true, props: Props::new(), html: Html::default(), boards: vec![] });
            self.pages.len() - 1
        });
        self.html = std::mem::take(&mut self.pages[i].html);
        for r in list {
            self.write_layer(r, &PAGE, 1, Around { links: false, depth: 0, style: true }, &Scope::default())
        }
        self.pages[i].html = std::mem::take(&mut self.html)
    }

    /// Writes a record and all it holds. `rank`: how many layers of its frame come from this one on.
    fn write_layer(&mut self, r: u32, up: &Layer, rank: usize, around: Around, scope: &Scope) {
        if around.depth > DEEPEST || self.is_too_much() {
            return;
        }
        self.layers += 1;
        let f = self.f;
        let id = f.id_of(r);
        let base = f.fields(r);
        let (mut slots, changes): (Cow<[Slot]>, _) = if scope.path.is_empty() {
            (base.slots.into(), vec![])
        } else {
            let (slots, changes) = scope.change(f, id, base);
            (slots.into(), changes)
        };
        let mut holds = r;
        let mut entered = None;
        if f.fields_of(&slots).word(key::r#type) == "INSTANCE"
            && let Some(c) = f.find(f.fields_of(&slots).component())
            // One that shows itself is left empty.
            && !scope.shows(f.id_of(c))
        {
            slots = f.over_component(c, &slots).into();
            holds = c;
            entered = Some(c)
        }
        let s = f.fields_of(&slots);
        let inner = entered.map(|c| scope.enter(f, s, id, c));
        let ours = s.ours();
        let mut me = s.layer(&ours);
        let text = me.kind == Kind::Text;
        // A joined shape is drawn whole: what it is made of has no place in HTML.
        let kids: Vec<u32> = if me.kind.is_drawn() || text { vec![] } else { f.kids(holds).iter().copied().filter(|k| is_layer(f.fields(*k))).collect() };
        me.mixed = !kids.is_empty() && (me.flow == Flow::Free || kids.iter().any(|k| f.fields(*k).word(key::stackPositioning) == "ABSOLUTE"));

        let fills = paints(s.get(key::fillPaints));
        let svg = me.kind.is_drawn() || me.kind == Kind::Ellipse && !s.arc(&me).is_empty() || me.kind == Kind::Line && s.has_heads();
        let picture = match fills[..] {
            [p] if !svg && !text && kids.is_empty() && is_picture(f, p) => Some(p),
            _ => None,
        };
        let wanted = ours.text("htmlTag");
        let tag = match picture {
            _ if svg => "svg",
            Some(_) => "img",
            None => tag_for(&wanted, s, me.kind, &kids, around.links),
        };
        self.html.open(tag);
        let own_id = self.id_for(&scope.path, id);
        self.html.attr("data-kalka-id", &own_id);
        if me.kind != implied(tag) && !svg && !(picture.is_some() && me.kind == Kind::Rectangle) {
            self.html.attr("data-kalka-type", me.kind.word())
        }
        self.html.attr("data-kalka-name", &s.text(key::name));
        if s.yes(key::locked, false) {
            self.html.flag("data-kalka-locked")
        }
        // A mask cuts what is over it; drawn as it is, it would hide it instead.
        if !s.yes(key::visible, true) || s.yes(key::mask, false) {
            self.html.flag("hidden")
        }
        if let Some(shade) = Shade::read(&ours.text("shader")) {
            self.html.flag("data-paper-shader");
            self.html.attr("data-kalka-shader", &shade.write())
        }
        // What a picture shows is said to those who cannot see it too.
        let shows = serde_json::from_str::<String>(&ours.text(SHOWS)).ok();
        match shows.as_deref() {
            Some("") if picture.is_some() => self.html.flag("alt"),
            Some("") => self.html.attr("aria-hidden", "true"),
            Some(t) if picture.is_some() => self.html.attr("alt", t),
            Some(t) => {
                self.html.attr("role", "img");
                self.html.attr("aria-label", t)
            }
            None => {}
        }
        self.html.attr("class", &class_text(&ours.text("htmlClasses")));

        let mut css = Style::default();
        if svg {
            css.put("display", "block");
            css.put("overflow", "visible")
        }
        s.place(&me, up, rank, &mut css);
        if text {
            s.text_css(&me, &mut css)
        } else if svg {
            // An empty side would draw nothing.
            let (w, h) = (n(me.w.max(1.0)), n(me.h.max(1.0)));
            self.html.attr("width", &w);
            self.html.attr("height", &h);
            self.html.attr("viewBox", &format!("0 0 {w} {h}"))
        } else if let Some(p) = picture {
            self.html.attr("src", &format!("../{}", f.media(p, key::image)));
            css.put("object-fit", if p.get(key::imageScaleMode).word() == "FIT" { "contain" } else { "cover" })
        } else {
            f.fills(&fills, me.w, me.h, &mut css)
        }
        if !svg && !text {
            s.lines(&me, &mut css)
        }
        f.effects(s.get(key::effects), if text { Effects::Text } else if svg { Effects::Drawing } else { Effects::Box }, &mut css);
        let see = s.num(key::opacity, 1.0) * picture.map_or(1.0, opacity);
        if see < 0.9995 {
            css.put("opacity", n(see))
        }
        css.put("mix-blend-mode", blend(s.get(key::blendMode)));
        if !svg && !text {
            s.corners(&me, &mut css);
            let cuts = s.get(key::frameMaskDisabled).is() && !s.yes(key::frameMaskDisabled, false) && !s.yes(key::resizeToFit, false);
            if picture.is_none() && cuts {
                css.put("overflow", "hidden")
            }
            s.lay(&me, &mut css)
        }
        if text {
            s.wrap_css(&me, &mut css)
        }
        self.html.attr("style", &with_own(css, ours.css(), tag, text || svg || picture.is_some()));
        if around.style {
            self.html.flag("data-kalka-internal");
            self.html.attr("data-kalka-style-id", &id.to_string())
        }
        // Known once what is inside is written.
        let late = self.html.later();

        if !scope.path.is_empty() {
            self.note_inside(&scope.path, id, &own_id, &changes)
        }
        let links = around.links && tag != "a" && tag != "button";
        if entered.is_some() {
            self.notes.push(String::new())
        }
        let mut brushed = None;
        if text {
            s.write_text(links, &mut self.html)
        } else if svg {
            brushed = s.draw_brushed(&ours, &me, &mut self.html);
            if brushed.is_none() {
                s.draw(&me, &mut self.html)
            }
        }
        for (i, k) in kids.iter().enumerate() {
            self.write_layer(*k, &me, kids.len() - i, Around { links, depth: around.depth + 1, style: false }, inner.as_ref().unwrap_or(scope))
        }
        if tag == "img" { self.html.close_void() } else { self.html.close(tag) }

        let inside = if entered.is_some() { self.notes.pop().unwrap_or_default() } else { String::new() };
        let mut props = if around.style { f.style_props(r) } else { self.props(s, r, &me, !scope.path.is_empty(), svg || text) };
        props.extend(brushed.into_iter().flatten());
        // The official app reads CSS it has no field for from here alone.
        let own = ours.css();
        if !own.is_empty() {
            props.insert("style".into(), Value::Object(own.into_iter().map(|(k, v)| (k, v.into())).collect()));
        }
        let entries = s.entries(if picture.is_some() && shows.is_some() { &[SHOWS] } else { &[] });
        if !entries.is_empty() {
            props.insert("pluginData".into(), entries.into());
        }
        let mut props = if props.is_empty() { String::new() } else { Value::Object(props).to_string() };
        if me.kind == Kind::Instance && !around.style {
            // The list can be long: it goes in as it is written.
            props.pop();
            props.push_str(",\"instanceOverrides\":{\"descendants\":{\"$map\":[");
            props.push_str(&inside);
            props.push_str("]},\"self\":{\"$map\":[]}}}")
        }
        if !props.is_empty() {
            self.html.attr_at(late, "data-kalka-props", &props)
        }
    }

    /// What a layer has that neither HTML nor CSS says.
    fn props(&self, s: Fields, r: u32, me: &Layer, copied: bool, words: bool) -> Props {
        let mut out = Props::new();
        if me.kind == Kind::Instance {
            out.insert("componentId".into(), json!(s.component().to_string()));
        } else if copied {
            out.insert("componentId".into(), json!(self.f.id_of(r).to_string()));
        }
        self.f.library_props(s, r, me.kind, &mut out);
        if !words {
            s.video_props(&mut out)
        }
        s.prototype_props(&mut out);
        // A flow starts at the frame itself, not at the copies of a component.
        if !copied {
            let flow = self.f.fields(r).flow();
            if !flow.is_null() {
                out.insert(FLOW.into(), flow);
            } else if self.start == Some(self.f.id_of(r)) {
                out.insert(FLOW.into(), json!({ "name": "Flow 1", "description": "", "position": "!" }));
            }
        }
        out
    }

    /// The id of a layer: its record's, or one of its own inside an instance.
    fn id_for(&mut self, path: &[Guid], id: Guid) -> String {
        if path.is_empty() {
            return id.to_string();
        }
        let key: Box<[Guid]> = path.iter().copied().chain([id]).collect();
        let next = self.ids.len() as u32 + 1;
        format!("k:{}", self.ids.entry(key).or_insert(next))
    }

    /// Notes a layer in each instance it is in: the layer it follows there, and what the instance changes.
    fn note_inside(&mut self, path: &[Guid], id: Guid, own_id: &str, changes: &[Changed]) {
        for level in 0..path.len() {
            let source = self.id_for(&path[level + 1..], id);
            let to = &mut self.notes[level];
            to.push_str(if to.is_empty() { "[\"" } else { ",[\"" });
            to.push_str(own_id);
            to.push_str("\",{\"$map\":[");
            for c in changes.iter().filter(|c| c.level == level) {
                to.push_str(&json!([c.field, c.value]).to_string());
                to.push(',')
            }
            to.push_str("[\"sourceComponentId\",\"");
            to.push_str(&source);
            to.push_str("\"]]}]")
        }
    }
}

/// A place on the canvas, whole when it is.
fn place(x: f64) -> Value {
    if x.fract() == 0.0 && x.abs() < 1e9 { json!(x as i64) } else { json!(x as f32) }
}

/// Whether a paint is what an `<img>` shows: a picture whole or covering, not cut or repeated.
fn is_picture(f: &Fig, p: Val) -> bool {
    kind(p) == "IMAGE" && !f.media(p, key::image).is_empty() && !matches!(p.get(key::imageScaleMode).word(), "TILE" | "STRETCH")
}

/// The name of what a picture shows, among what Kalka keeps in a record.
const SHOWS: &str = "imageDescription";

/// The tags a layer can be written as.
const TAGS: [&str; 43] = [
    "div", "span", "section", "header", "footer", "main", "nav", "article", "aside", "figure", "figcaption", "form", "fieldset", "address", "hgroup", "ul", "ol", "li", "dl", "dt", "dd", "h1", "h2",
    "h3", "h4", "h5", "h6", "p", "blockquote", "pre", "a", "button", "label", "legend", "strong", "em", "small", "code", "mark", "time", "details", "summary", "dialog",
];

/// The tag a layer asked for, unless HTML would read it back as something else.
fn tag_for(wanted: &str, s: Fields, kind: Kind, kids: &[u32], links: bool) -> &'static str {
    let blocks = kind == Kind::Text && s.has_blocks();
    let usual = match kind {
        Kind::Text if blocks => "div",
        Kind::Text => "span",
        Kind::Section => "section",
        _ => "div",
    };
    let Some(tag) = TAGS.iter().find(|t| **t == wanted) else { return usual };
    let holds_words = matches!(*tag, "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6");
    let fits = match *tag {
        "a" | "button" => links,
        "span" => !blocks,
        _ if holds_words => !blocks && kids.iter().all(|k| s.f.fields(*k).word(key::r#type) == "TEXT"),
        _ => true,
    };
    if fits { tag } else { usual }
}

/// What an element is to Kalka when nothing says it.
fn implied(tag: &str) -> Kind {
    match tag {
        "span" => Kind::Text,
        "section" => Kind::Section,
        _ => Kind::Frame,
    }
}

/// Classes are kept as a JSON list, or as an attribute writes them.
fn class_text(raw: &str) -> Cow<'_, str> {
    match serde_json::from_str::<Vec<String>>(raw) {
        Ok(list) => list.join(" ").into(),
        Err(_) => raw.into(),
    }
}

/// What was worked out for a layer, then its own CSS, each property once.
fn with_own(css: Style, mut own: Vec<(String, String)>, tag: &str, words: bool) -> String {
    let inline = matches!(tag, "span" | "a" | "button" | "label" | "strong" | "em" | "small" | "code" | "mark" | "time");
    let has_margin = matches!(tag, "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "ul" | "ol" | "dl" | "dd" | "figure" | "blockquote" | "pre" | "fieldset" | "dialog");
    if own.is_empty() && !has_margin && (words || !inline) {
        return css.0;
    }
    // Placed by its x and y, a layer is there already, its margin and its grid cell counted in.
    if css.0.contains("position: absolute") && (css.has("left") || css.has("top")) {
        own.retain(|(k, _)| k != "margin" && !["margin-", "grid-area", "grid-column", "grid-row"].iter().any(|s| k.starts_with(s)))
    }
    let says = |name: &str| own.iter().any(|x| x.0 == name);
    let mut out = Style::default();
    for (k, v) in kalka_doc::decls(&css.0).filter(|d| !says(d.0)) {
        out.put(k, v)
    }
    // A frame written as a link or a button is a box all the same.
    if !words && inline && !css.has("display") && !says("display") {
        out.put("display", "block")
    }
    // Browsers set these apart; a layer has no margin unless it says so.
    if has_margin && !says("margin") {
        out.put("margin", "0")
    }
    for (k, v) in &own {
        out.put(k, v)
    }
    out.0
}
