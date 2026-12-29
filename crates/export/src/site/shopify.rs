// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site as a Shopify theme: a section for each box of a page, whose words, links and pictures people change in
//! Shopify's editor; boxes that repeat are blocks, to add, move and remove there.
mod store;

use super::{Page, Part, Prop, Shelf, Site, act, file, spread};
use crate::File;
use crate::markup::slug;
use crate::tree::{self, Given, Node, Say, Tag, Tongue, Use, push_attr, write_all};
use kalka_doc::escape_text;
use serde_json::{Map, Value, json};

/// The most sections of a page, blocks of a section and letters of a name Shopify takes.
const SECTIONS: usize = 25;
const BLOCKS: usize = 50;
const NAME: usize = 25;
/// The attribute that says where a block starts, in a part's markup.
const BLOCK: &str = "\0block";

pub(super) fn url(route: &str) -> String {
    match route {
        "" => "/".into(),
        r => format!("/pages/{r}"),
    }
}

/// Something people can change.
struct Setting {
    id: String,
    kind: &'static str,
    label: String,
    options: Vec<String>,
}
#[derive(Default)]
struct Settings {
    all: Vec<Setting>,
    /// What each is here, `None` for a picture nobody has chosen.
    values: Vec<Option<String>>,
}
impl Settings {
    /// A new one. `hint` is what it is for: `image alt`.
    fn add(&mut self, hint: &str, kind: &'static str, value: Option<&str>) -> String {
        let base = slug(hint).replace('-', "_");
        let base = if base.is_empty() { "text".into() } else { base };
        let (id, n) = (1..).map(|n| (if n == 1 { base.clone() } else { format!("{base}_{n}") }, n)).find(|(i, _)| !self.all.iter().any(|s| s.id == *i)).unwrap_or((base.clone(), 1));
        let mut label = base.replace('_', " ");
        label[..1].make_ascii_uppercase();
        if n > 1 {
            label.push_str(&format!(" {n}"))
        }
        self.all.push(Setting { id: id.clone(), kind, label, options: vec![] });
        self.values.push(value.map(String::from));
        id
    }
    fn values(&self) -> Value {
        let mut out = Map::new();
        for (s, v) in self.all.iter().zip(&self.values) {
            // An empty one is one that is not there.
            if let Some(v) = v.as_ref().filter(|v| !v.is_empty()) {
                out.insert(s.id.clone(), v.as_str().into());
            }
        }
        out.into()
    }
    fn schema(&self) -> Value {
        let one = |(s, v): (&Setting, &Option<String>)| {
            let mut o = json!({ "type": s.kind, "id": s.id, "label": s.label });
            if !s.options.is_empty() {
                o["options"] = s.options.iter().enumerate().map(|(n, v)| json!({ "value": v, "label": format!("Look {}", n + 1) })).collect()
            }
            // Shopify takes none for links and pictures.
            if let Some(v) = v.as_ref().filter(|v| !v.is_empty() && matches!(s.kind, "text" | "textarea" | "html" | "select")) {
                o["default"] = v.as_str().into()
            }
            o
        };
        self.all.iter().zip(&self.values).map(one).collect()
    }
}

/// Repeated boxes of a section: a kind of block, and what each of them is given.
struct Blocks {
    kind: String,
    name: String,
    settings: Settings,
    all: Vec<Value>,
}
struct Liquid<'a> {
    parts: &'a [Part],
    shelf: &'a Shelf,
    /// The settings being filled: those of the section, or of the block in `own`.
    settings: Settings,
    blocks: Vec<Blocks>,
    /// The part whose block is written, and what each of its uses is given.
    own: Option<(&'a Part, Vec<Vec<Given>>)>,
    /// How the values of properties are read here, each once.
    read: Vec<Option<String>>,
    /// The element whose text comes next.
    around: String,
}
fn is_address(v: &str) -> bool {
    v.starts_with("https://") || v.starts_with("http://") || v.starts_with('/') && !v.starts_with("//")
}
/// Text that Liquid would read as its own, said by Liquid.
pub(super) fn plain(s: &str) -> String {
    s.replace("{{", "{{ '{{' }}").replace("{%", "{{ '{%' }}")
}
impl<'a> Liquid<'a> {
    fn new(parts: &'a [Part], shelf: &'a Shelf) -> Liquid<'a> {
        Liquid { parts, shelf, settings: Settings::default(), blocks: vec![], own: None, read: vec![], around: String::new() }
    }
    fn scope(&self) -> &'static str {
        if self.own.is_some() { "block" } else { "section" }
    }
    fn asset(&self, s: &str) -> String {
        self.shelf.put(s, &|n| format!("{{{{ '{n}' | asset_url }}}}"))
    }
    /// What a use gives a property, as one text: a picture by the name of its file.
    fn given(&self, p: &Prop, g: &Given) -> String {
        match g {
            Given::Say(s) if p.attr == "src" => self.shelf.name(s.is()).unwrap_or(s.is()).into(),
            Given::Say(s) => s.is().into(),
            Given::Nodes(n) => {
                let mut out = String::new();
                write_all(n, 0, true, &mut tree::Html, &mut out);
                out
            }
        }
    }
    /// The setting a property of the block's part became, with what each block says of it.
    fn of_prop(&mut self, i: usize) -> String {
        if let Some(Some(id)) = self.read.get(i) {
            return id.clone();
        }
        let Some((part, uses)) = &self.own else { return String::new() };
        let prop = &part.props[i];
        let values: Vec<String> = uses.iter().map(|g| self.given(prop, &g[i])).collect();
        let mut different: Vec<String> = values.clone();
        different.sort();
        different.dedup();
        let (hint, kind) = match prop.attr.as_str() {
            _ if prop.is_slot => (prop.name.clone(), "html"),
            "" | "alt" | "title" | "aria-label" | "placeholder" => (prop.name.clone(), if values.iter().any(|v| v.len() > 90) { "textarea" } else { "text" }),
            "href" if values.iter().all(|v| is_address(v)) => ("link".into(), "url"),
            "src" => ("image file".into(), "text"),
            // The longest name Shopify takes for a choice.
            "class" | "style" if values.iter().all(|v| !v.is_empty() && v.chars().count() <= 50) => (prop.name.clone(), "select"),
            _ => (prop.name.clone(), "text"),
        };
        // `backgroundImage` as `background image`.
        let hint: String = hint.chars().flat_map(|c| if c.is_ascii_uppercase() { vec![' ', c.to_ascii_lowercase()] } else { vec![c] }).collect();
        let id = self.settings.add(&hint, kind, values.first().map(String::as_str));
        if kind == "select" {
            self.settings.all.last_mut().expect("just added").options = different
        }
        self.read.resize(part.props.len(), None);
        self.read[i] = Some(id.clone());
        id
    }
}
impl Tongue for Liquid<'_> {
    fn open(&mut self, tag: &Tag) {
        self.around = tag.tag.clone()
    }
    fn text(&mut self, out: &mut String, say: &Say) {
        let scope = self.scope();
        let s = match say {
            Say::Prop(i) => {
                let id = self.of_prop(*i);
                return out.push_str(&format!("{{{{ {scope}.settings.{id} | escape }}}}"));
            }
            Say::Is(s) => s,
        };
        let core = s.trim();
        if core.is_empty() {
            return escape_text(out, s);
        }
        // The spaces around are not kept by Shopify, and show.
        let at = s.len() - s.trim_start().len();
        out.push_str(&s[..at]);
        let hint = match self.around.as_str() {
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => "title",
            "a" | "button" | "label" => "label",
            _ => "text",
        };
        let id = self.settings.add(hint, if core.len() > 90 { "textarea" } else { "text" }, Some(core));
        out.push_str(&format!("{{{{ {scope}.settings.{id} | escape }}}}{}", &s[at + core.len()..]))
    }
    fn attr(&mut self, out: &mut String, tag: &Tag, name: &str, value: &Say) {
        let scope = self.scope();
        if name == BLOCK {
            return out.push_str(" {{ block.shopify_attributes }}");
        }
        if tag.tag == "img" && name == "srcset" {
            // A picture chosen in Shopify has its own sizes.
            let mut said = String::new();
            push_attr(&mut said, name, value.is());
            return out.push_str(&self.asset(&plain(&said)));
        }
        if tag.tag == "img" && name == "src" && tag.get("srcset").is_none() {
            let file = match value {
                Say::Prop(i) => {
                    let id = self.of_prop(*i);
                    format!("{{{{ {scope}.settings.{id} | asset_url }}}}")
                }
                Say::Is(v) if self.shelf.name(v).is_some() => self.asset(v),
                Say::Is(v) => return push_attr(out, name, &plain(v)),
            };
            let id = self.settings.add("image", "image_picker", None);
            return out.push_str(&format!(" src=\"{{% if {scope}.settings.{id} != blank %}}{{{{ {scope}.settings.{id} | image_url: width: 2000 }}}}{{% else %}}{file}{{% endif %}}\""));
        }
        match value {
            Say::Prop(i) => {
                let id = self.of_prop(*i);
                out.push_str(&format!(" {name}=\"{{{{ {scope}.settings.{id} | escape }}}}\""))
            }
            Say::Is(v) if tag.tag == "a" && name == "href" && is_address(v) => {
                let id = self.settings.add("link", "url", Some(v));
                out.push_str(&format!(" href=\"{{{{ {scope}.settings.{id} }}}}\""))
            }
            Say::Is(v) if tag.tag == "img" && name == "alt" && !v.trim().is_empty() => {
                let id = self.settings.add("image description", "text", Some(v));
                out.push_str(&format!(" alt=\"{{{{ {scope}.settings.{id} | escape }}}}\""))
            }
            Say::Is(v) => {
                let mut said = String::new();
                push_attr(&mut said, name, v);
                out.push_str(&self.asset(&plain(&said)))
            }
        }
    }
    fn raw(&mut self, out: &mut String, markup: &str) {
        out.push_str(&self.asset(&plain(markup)))
    }
    /// All the blocks of a kind, where a box holds them.
    fn part(&mut self, out: &mut String, u: &Use, level: usize) {
        let part = &self.parts[u.part];
        let uses: Vec<Vec<Given>> = u.given.iter().filter_map(|g| if let Given::Nodes(n) = g { Some(n) } else { None }).flatten().filter_map(|n| if let Node::Use(u) = n { Some(u.given.clone()) } else { None }).collect();
        let mut body = spread(&part.body, self.parts, &[], &|_| false).pop();
        if let Some(Node::Tag(t)) = &mut body {
            t.attrs.push((BLOCK.into(), "".into()))
        }
        let mut kind = slug(&words(&part.name));
        if self.blocks.iter().any(|b| b.kind == kind) {
            kind = format!("{kind}-{}", self.blocks.len() + 1)
        }
        let settings = std::mem::take(&mut self.settings);
        let names: Vec<Vec<Given>> = uses.clone();
        self.own = Some((part, uses));
        self.read.clear();
        let mut said = String::new();
        if let Some(b) = &body {
            tree::write(b, level + 1, false, self, &mut said)
        }
        let own = std::mem::replace(&mut self.settings, settings);
        // What each block says: what its use is given, and what is the same in all of them.
        let one = |g: &Vec<Given>| {
            let mut v = own.values();
            for (i, id) in self.read.iter().enumerate() {
                let Some(id) = id else { continue };
                let said = self.given(&part.props[i], &g[i]);
                if said.is_empty() {
                    v.as_object_mut().map(|o| o.remove(id));
                } else {
                    v[id] = said.into()
                }
            }
            json!({ "type": kind, "settings": v })
        };
        let all = names.iter().map(one).collect();
        let pad = "  ".repeat(level);
        out.push_str(&format!("{{%- for block in section.blocks -%}}\n{pad}  {{%- if block.type == '{kind}' -%}}\n{pad}    {said}\n{pad}  {{%- endif -%}}\n{pad}{{%- endfor -%}}"));
        self.own = None;
        self.blocks.push(Blocks { kind, name: words(&part.name), settings: own, all })
    }
    fn slot(&mut self, out: &mut String, prop: usize) {
        let id = self.of_prop(prop);
        out.push_str(&format!("{{{{ {}.settings.{id} }}}}", self.scope()))
    }
}
/// `BoxCard` as `Box card`, no longer than a name of Shopify's.
pub(super) fn words(name: &str) -> String {
    let mut out = String::new();
    for c in name.chars() {
        if c.is_ascii_uppercase() && !out.is_empty() {
            out.push(' ');
            out.push(c.to_ascii_lowercase())
        } else {
            out.push(c)
        }
    }
    short(&out)
}
fn short(s: &str) -> String {
    s.chars().take(NAME).collect::<String>().trim_end().into()
}

/// The uses of one part that fill a box, which become blocks.
fn is_list(t: &Tag) -> bool {
    let mut of = t.kids.iter().map(|k| if let Node::Use(u) = k { Some(u.part) } else { None });
    let first = of.next().flatten();
    first.is_some() && t.kids.len() > 1 && t.kids.len() <= BLOCKS && of.all(|p| p == first)
}
/// Lists as one node each, that says where its blocks go.
fn gather(n: &mut Node) {
    let Node::Tag(t) = n else { return };
    if is_list(t) {
        let kids = std::mem::take(&mut t.kids);
        let part = if let Some(Node::Use(u)) = kids.first() { u.part } else { return };
        t.lines = true;
        t.kids = vec![Node::Use(Use { part, given: vec![Given::Nodes(kids)] })];
        return;
    }
    t.kids.iter_mut().for_each(gather)
}

struct Section {
    /// The name of its file.
    kind: String,
    text: String,
}
/// What a template says of a section it shows.
struct Shown {
    kind: String,
    said: Value,
}
#[derive(Default)]
struct Theme {
    sections: Vec<Section>,
}
impl Theme {
    /// Makes nodes a section, or finds the one that is the same but for what people can change.
    fn section(&mut self, nodes: &[Node], hint: &str, s: &Site, shelf: &Shelf) -> Shown {
        let mut all: Vec<Node> = nodes.iter().flat_map(|n| spread(n, &s.parts, &[], &is_list)).collect();
        all.iter_mut().for_each(gather);
        let mut l = Liquid::new(&s.parts, shelf);
        let mut body = String::new();
        // Shopify puts a box around a section: it is the design's own, where it can be.
        let own = match all.as_slice() {
            [Node::Tag(t)] if t.attrs.iter().all(|a| a.0 == "class") && matches!(t.tag.as_str(), "article" | "aside" | "div" | "footer" | "header" | "section") => Some(t),
            _ => None,
        };
        let (tag, class) = match own {
            Some(t) => {
                l.around = t.tag.clone();
                write_all(&t.kids, 0, !t.lines, &mut l, &mut body);
                (t.tag.clone(), t.get("class").map_or(String::new(), |c| c.is().into()))
            }
            None => {
                write_all(&all, 0, all.len() == 1, &mut l, &mut body);
                ("div".into(), "unboxed".into())
            }
        };
        let blocks: Vec<Value> = l.blocks.iter().map(|b| json!({ "type": b.kind, "name": b.name, "settings": b.settings.schema() })).collect();
        let list: Vec<&Value> = l.blocks.iter().flat_map(|b| &b.all).collect();
        let mut said = json!({ "settings": l.settings.values() });
        if !list.is_empty() {
            let ids: Vec<String> = (1..=list.len()).map(|n| format!("block-{n}")).collect();
            said["blocks"] = ids.iter().cloned().zip(list.iter().map(|v| (*v).clone())).collect::<Map<_, _>>().into();
            said["block_order"] = ids.into()
        }
        let mut schema = json!({ "name": "", "tag": tag });
        if !class.is_empty() {
            schema["class"] = class.into()
        }
        schema["settings"] = l.settings.schema();
        if !blocks.is_empty() {
            schema["blocks"] = blocks.into()
        }
        let text = |name: &str| {
            let mut schema = schema.clone();
            schema["name"] = name.into();
            schema["presets"] = json!([{ "name": name }]);
            if !list.is_empty() {
                schema["presets"][0]["blocks"] = list.iter().map(|b| json!({ "type": b["type"] })).collect()
            }
            // The words of a person may hold what ends it.
            let schema = serde_json::to_string_pretty(&schema).unwrap_or_default().replace("{%", "{\\u0025");
            format!("{}\n\n{{% schema %}}\n{schema}\n{{% endschema %}}\n", body.trim_start())
        };
        let same = |s: &&Section| s.text.split("\n{% schema %}").next() == Some(&format!("{}\n", body.trim_start())) && s.text.contains(&format!("\"class\": {}", schema["class"])) == schema.get("class").is_some();
        if let Some(s) = self.sections.iter().find(same) {
            said["type"] = s.kind.as_str().into();
            return Shown { kind: s.kind.clone(), said };
        }
        let base = slug(hint);
        let base = if base.is_empty() { "section".into() } else { base };
        let kind = (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}-{n}") }).find(|k| !self.sections.iter().any(|s| s.kind == *k)).unwrap_or(base);
        let mut name = kind.replace('-', " ");
        name[..1].make_ascii_uppercase();
        self.sections.push(Section { kind: kind.clone(), text: text(&short(&name)) });
        said["type"] = kind.as_str().into();
        Shown { kind, said }
    }
}
/// What a box of a page is called: its part, its layer's class, the page.
fn hint(n: &Node, s: &Site, page: &str) -> String {
    match n {
        Node::Use(u) => words(&s.parts[u.part].name),
        Node::Tag(t) => {
            let class = t.get("class").map_or("", |c| c.is()).split_ascii_whitespace().last().unwrap_or("").to_string();
            let own = !class.is_empty() && !["row", "column", "box", "grid", "text", "page"].iter().any(|g| class.starts_with(g));
            match t.tag.as_str() {
                "header" | "footer" | "nav" | "form" => t.tag.clone(),
                _ if own => class,
                _ => format!("{page} content"),
            }
        }
        _ => format!("{page} content"),
    }
}

pub(super) fn write(s: Site) -> Vec<File> {
    let shelf = Shelf::of(&s.files);
    let mut theme = Theme::default();
    let mut out = vec![];
    let mut data = Map::new();
    let mut fixed = |theme: &mut Theme, nodes: &[Node], name: &str| {
        if nodes.is_empty() {
            return String::new();
        }
        let shown = theme.section(nodes, name, &s, &shelf);
        data.insert(shown.kind.clone(), shown.said);
        format!("\n      {{% section '{}' %}}", shown.kind)
    };
    let (before, after) = match &s.frame {
        Some(f) => (fixed(&mut theme, &f.before, "header"), fixed(&mut theme, &f.after, "footer")),
        None => Default::default(),
    };
    for p in &s.pages {
        // The box of a page is in the layout: what it holds are its sections.
        let kids: &[Node] = match p.body.as_slice() {
            [Node::Tag(t)] if s.frame.is_none() && t.kids.len() <= SECTIONS => &t.kids,
            all => all,
        };
        let name = if p.route.is_empty() { "home" } else { &p.route };
        let mut sections = Map::new();
        let mut order = vec![];
        let groups: Vec<&[Node]> = if kids.len() <= SECTIONS { kids.chunks(1).collect() } else { vec![kids] };
        for g in groups {
            let shown = theme.section(g, &hint(&g[0], &s, name), &s, &shelf);
            let id = (1..).map(|n| if n == 1 { shown.kind.clone() } else { format!("{}-{n}", shown.kind) }).find(|i| !sections.contains_key(i)).unwrap_or_default();
            sections.insert(id.clone(), shown.said);
            order.push(id)
        }
        out.push(file(template(p), pretty(&json!({ "sections": sections, "order": order }))))
    }
    out.push(file("layout/theme.liquid", layout(&s, &before, &after)));
    for x in theme.sections {
        out.push(file(format!("sections/{}.liquid", x.kind), x.text))
    }
    let name = if s.name.is_empty() { "Kalka" } else { &s.name };
    let mut settings = json!([{ "name": "theme_info", "theme_name": short(name), "theme_version": "1.0.0", "theme_author": "Kalka", "theme_documentation_url": "https://kalka.design", "theme_support_url": "https://kalka.design" }]);
    if let Some(all) = settings.as_array_mut().filter(|_| s.icon) {
        all.push(json!({ "name": "Icon", "settings": [{ "type": "image_picker", "id": "favicon", "label": "Icon in the tab" }] }))
    }
    out.push(file("config/settings_schema.json", pretty(&settings)));
    out.push(file("config/settings_data.json", pretty(&json!({ "current": { "sections": data } }))));
    out.push(file("assets/global.css", shelf.put(&s.css, &|n| n.into()) + ".unboxed {\n  display: contents;\n}\n"));
    if !s.fonts.is_empty() {
        out.push(file("assets/fonts.css", shelf.put(&s.fonts, &|n| n.into())))
    }
    out.extend(s.script.as_deref().map(|t| file(format!("assets/{}", act::FILE), t)));
    out.extend(store::files(&s));
    out.push(file("README.md", readme(&s)));
    out.extend(s.files.into_iter().map(|f| File { path: format!("assets/{}", shelf.name(&format!("/{}", crate::links::escape_url(&f.path))).unwrap_or("file")), ..f }));
    out
}
fn pretty(v: &Value) -> String {
    format!("{}\n", serde_json::to_string_pretty(v).unwrap_or_default())
}
fn template(p: &Page) -> String {
    match p.route.as_str() {
        "" => "templates/index.json".into(),
        "404" => "templates/404.json".into(),
        r => format!("templates/page.{r}.json"),
    }
}
/// When a page is the one that shows.
fn shown(p: &Page) -> String {
    match p.route.as_str() {
        "" => "template.name == 'index'".into(),
        "404" => "template.name == '404'".into(),
        r => format!("template.suffix == '{r}'"),
    }
}
/// The title of a page, and what search results and shared links say of it: the store's own words win over those of
/// the design.
fn card(s: &Site) -> (String, String) {
    let each = |name: &str, say: &dyn Fn(&Page) -> Option<String>| -> String {
        let all: Vec<(String, String)> = s.pages.iter().filter_map(|p| Some((shown(p), say(p)?))).collect();
        if all.is_empty() {
            return String::new();
        }
        let lines: String = all.iter().enumerate().map(|(n, (when, v))| format!("      {{%- {} {when} -%}}{v}\n", if n == 0 { "if" } else { "elsif" })).collect();
        format!("    {{%- capture {name} -%}}\n{lines}      {{%- endif -%}}\n    {{%- endcapture -%}}\n")
    };
    let words = |v: &str| (!v.is_empty()).then(|| {
        let mut out = String::new();
        kalka_doc::escape_attr(&mut out, &plain(v));
        out
    });
    let mut title = each("said_title", &|p| words(&p.title));
    title.push_str(if title.is_empty() { "    {%- capture said_title -%}{{ page_title | escape }}{%- endcapture -%}\n    <title>{{ said_title }}</title>\n" } else { TITLE });
    let mut says = String::new();
    if s.icon {
        says.push_str(ICON)
    }
    if s.has_cards() {
        says.push_str(&each("said", &|p| words(&p.description)));
        says.push_str(&each("said_image", &|p| p.image.as_ref().map(|i| format!("https:{{{{ '{}' | asset_url }}}}", i.rsplit('/').next().unwrap_or(i)))));
        says.push_str(CARD)
    }
    (title, says)
}
const TITLE: &str = r#"    {%- assign its_title = page.title | default: shop.name -%}
    {%- if said_title == blank or page_title != its_title -%}
      {%- capture said_title -%}{{ page_title | escape }}{%- endcapture -%}
    {%- endif -%}
    <title>{{ said_title }}</title>
"#;
const ICON: &str = r#"    {%- if settings.favicon != blank -%}
      <link rel="icon" type="image/png" href="{{ settings.favicon | image_url: width: 96, height: 96 }}">
    {%- else -%}
      <link rel="icon" type="image/png" href="{{ 'icon.png' | asset_url }}">
    {%- endif -%}
"#;
const CARD: &str = r#"    {%- if page_description != blank -%}
      {%- capture said -%}{{ page_description | escape }}{%- endcapture -%}
    {%- endif -%}
    {%- if page_image != blank -%}
      {%- capture said_image -%}https:{{ page_image | image_url: width: 1200 }}{%- endcapture -%}
    {%- endif -%}
    {%- if said != blank -%}
      <meta name="description" content="{{ said }}">
      <meta property="og:description" content="{{ said }}">
    {%- endif -%}
    <meta property="og:type" content="website">
    <meta property="og:title" content="{{ said_title }}">
    <meta property="og:site_name" content="{{ shop.name | escape }}">
    <meta property="og:url" content="{{ canonical_url }}">
    {%- if said_image != blank -%}
      <meta property="og:image" content="{{ said_image }}">
      <meta name="twitter:card" content="summary_large_image">
    {%- else -%}
      <meta name="twitter:card" content="summary">
    {%- endif -%}
"#;
/// The page every other goes in. The box around a page is its own, by which one it is.
fn layout(s: &Site, before: &str, after: &str) -> String {
    // What the page's box says of itself.
    let own = |p: &Page| -> String {
        let mut out = String::new();
        let (tag, class) = match (&s.frame, p.body.as_slice()) {
            (Some(f), _) => (&f.tag, Some(&p.class)),
            (None, [Node::Tag(t)]) if t.kids.len() <= SECTIONS => (t, None),
            _ => return " class=\"unboxed\"".into(),
        };
        for (k, v) in &tag.attrs {
            push_attr(&mut out, k, class.filter(|_| k == "class").map_or(v.is(), |c| c))
        }
        out
    };
    let mut open = String::from("    {%- capture dress -%}\n");
    for (n, p) in s.pages.iter().enumerate() {
        open.push_str(&format!("      {{%- {} {} -%}}{}\n", if n == 0 { "if" } else { "elsif" }, shown(p), own(p).trim_start()))
    }
    // What the store shows by itself, such as a product, is dressed as the first page when they share a frame.
    open.push_str(&format!("      {{%- else -%}}{}\n      {{%- endif -%}}\n    {{%- endcapture -%}}\n    <div {{{{ dress }}}}>", if s.frame.is_some() { own(&s.pages[0]).trim_start().to_string() } else { String::new() }));
    let mut head: String = s.head.iter().map(|l| format!("    {}\n", plain(l))).collect();
    let (title, says) = card(s);
    if s.script.is_some() {
        head.push_str(&format!("    <script src=\"{{{{ '{}' | asset_url }}}}\" defer=\"defer\"></script>\n", act::FILE))
    }
    let fonts = if s.fonts.is_empty() { "" } else { "    {{ 'fonts.css' | asset_url | stylesheet_tag }}\n" };
    format!(
        "<!doctype html>\n<html lang=\"{{{{ request.locale.iso_code }}}}\">\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n{title}    <link rel=\"canonical\" href=\"{{{{ canonical_url }}}}\">\n{says}{head}    {{{{ content_for_header }}}}\n{fonts}    {{{{ 'global.css' | asset_url | stylesheet_tag }}}}\n    {{{{ 'store.css' | asset_url | stylesheet_tag }}}}\n  </head>\n  <body>\n{open}{before}\n      {{{{ content_for_layout }}}}{after}\n    </div>\n  </body>\n</html>\n"
    )
}
fn readme(s: &Site) -> String {
    let pages: String = s.pages.iter().filter(|p| !p.route.is_empty() && p.route != "404").map(|p| format!("- **{}**: a page with the address `{}` and the template `page.{}`\n", p.name, p.route, p.route)).collect();
    let pages = if pages.is_empty() { String::new() } else { format!("\n## The pages\n\nShopify keeps pages apart from the theme. In Online Store, Pages, add:\n\n{pages}") };
    format!("# {}\n\nDesigned in [Kalka](https://kalka.design) and exported as a [Shopify](https://shopify.dev/docs/storefronts/themes) theme.\n\n## Putting it on a store\n\nIn Online Store, Themes, choose Add theme, then Upload zip file. It comes beside the theme that is live, and replaces\nit only when you publish it.\n{pages}\nEach box of a page is a section: its words, links and pictures change in the theme editor. Products, collections, the\ncart and the search have simple pages in the same fonts, in `templates`.\n", if s.name.is_empty() { "A theme" } else { &s.name })
}
