// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page as an artboard: its own HTML, with what a browser would run or fetch taken away.
//!
//! The engine lays the page out first. That tells which files it needs at this size, which picture of
//! several it shows, and which blanks are words and which are only how its file is written.
use crate::address;
use crate::css::{self, BODY, Came, PAGE, Placed, Sheets, Used};
use kalka_doc::{Doc, Id, Kind, Name, escape_attr, escape_text, is_void};
use kalka_files::{Added, Bad, Folder};
use moteur::{Engine, Node, Page};
use std::cell::RefCell;
use std::rc::Rc;

/// The window a page is brought in for.
pub(crate) const WINDOW: (f32, f32) = (1440.0, 900.0);
/// How many times a page may ask for more: a sheet that imports another, then its pictures.
const ROUNDS: usize = 12;
const DEEPEST: usize = 400;

pub(crate) struct Source<'a> {
    pub html: &'a str,
    /// Where its relative addresses start; `about:blank` when nowhere.
    pub base: &'a str,
    pub name: &'a str,
    /// Files that are here already, by their address.
    pub came: Came,
    /// Of a picture, whose artboard has its size and nothing around it.
    pub size: Option<(f32, f32)>,
    /// The page's window, which gives the artboard its width.
    pub window: (f32, f32),
    /// Attributes the artboard has besides, as HTML, and what its style says before the page's own.
    pub mark: String,
    pub look: String,
    /// Whether its elements may say where they come from.
    pub marks: bool,
}

/// An artboard as HTML, and what it needs beside it.
pub(crate) struct Artboard {
    pub html: String,
    /// `@font-face` rules.
    pub fonts: Vec<String>,
    pub files: Added,
}

/// A document of one page. `None` when it has nothing to show. Call it from a thread with the stack of
/// [`moteur::STACK`].
pub(crate) fn document(s: Source, get: &mut dyn FnMut(Vec<String>) -> Vec<(String, Vec<u8>)>) -> Option<Result<(Doc, Folder, Added), Bad>> {
    let name = s.name;
    let a = artboard(s, get)?;
    Some(together(name, &[("Page 1".into(), a.html, serde_json::Value::Null)], &a.fonts, a.files))
}

/// A document of these pages: the name of each, its layers as HTML, and where its artboards are.
pub(crate) fn together(name: &str, pages: &[(String, String, serde_json::Value)], fonts: &[String], mut files: Added) -> Result<(Doc, Folder, Added), Bad> {
    let link = if fonts.is_empty() { "" } else { "  <link rel=\"stylesheet\" href=\"../fonts/fonts.css\">\n" };
    if !fonts.is_empty() {
        files.insert("fonts/fonts.css".into(), fonts.concat().as_bytes().into());
    }
    let mut list = vec![];
    for (i, (name, html, places)) in pages.iter().enumerate() {
        let (id, file) = (format!("0:{}", i + 1), format!("pages/page-{}.html", i + 1));
        let page = format!("<!doctype html>\n<html>\n<head>\n{link}</head>\n<body data-kalka-page=\"{id}\">\n{html}\n</body>\n</html>\n");
        files.insert(file.clone(), page.as_bytes().into());
        list.push(serde_json::json!({ "id": id, "name": name, "file": file, "artboards": places }))
    }
    files.insert("styles.css".into(), b"[hidden] {\n  display: none !important;\n}\n"[..].into());
    let project = serde_json::json!({ "format": "kalka", "version": 1, "pages": list });
    files.insert("project.json".into(), project.to_string().as_bytes().into());
    kalka_files::from_files(name, files)
}

/// `None` when the page has nothing to show.
pub(crate) fn artboard(s: Source, get: &mut dyn FnMut(Vec<String>) -> Vec<(String, Vec<u8>)>) -> Option<Artboard> {
    let (wide, high) = s.window;
    let came = Rc::new(RefCell::new(s.came));
    let known = came.clone();
    // The engine and this crate write a same address in their own ways: ours is the key.
    let engine = Engine::new(move |u| known.borrow().get(&address::join(u, u)?).cloned());
    let mut p = Page::open(&engine, s.html, s.base, wide, high);
    wake_pictures(&mut p);
    if let Some((w, h)) = s.size
        && let Some(n) = p.query("svg, img")
    {
        for (k, v) in [("position", "absolute"), ("left", "0"), ("top", "0"), ("width", &*format!("{w}px")), ("height", &*format!("{h}px"))] {
            p.set_style(n, k, v)
        }
    }
    let mut asked = std::collections::HashSet::new();
    for _ in 0..ROUNDS {
        p.update();
        let want: Vec<(String, String)> = p.missing().iter().filter_map(|u| Some((u.clone(), address::join(u, u)?))).filter(|w| asked.insert(w.1.clone())).collect();
        if want.is_empty() {
            break;
        }
        for (url, bytes) in get(want.iter().map(|w| w.1.clone()).collect()) {
            for (u, _) in want.iter().filter(|w| w.1 == url) {
                engine.provide(u, bytes.clone())
            }
            came.borrow_mut().insert(url, bytes);
        }
    }
    let base = p.query("base[href]").and_then(|b| address::join(s.base, p.attr(b, "href")?)).unwrap_or(s.base.into());
    let root = p.query("html")?;
    let body = p.query("body")?;
    let px = |p: &Page, n, prop: &str| p.style(n, prop).and_then(|v| v.trim_end_matches("px").parse::<f32>().ok());
    let rem = px(&p, root, "font-size").map_or(1.0, |v| v / 16.0);
    // One that fills its window and scrolls inside it is as tall as the window.
    let tall = p.rects(body).first().is_some_and(|r| r[1] + r[3] >= high - 1.0) && p.content_size().1 <= high + 1.0;
    let (ground, own) = ground(&p, root, body);
    let sheets: Vec<(String, String, String)> = {
        let came = came.borrow();
        p.query_all("style, link").into_iter().filter_map(|n| sheet(&p, n, &base, &came)).collect()
    };
    settle(&mut p, &base, &came.borrow());
    let html = p.html(root);
    drop((p, engine));

    let mut d = Doc::new();
    d.add_page("");
    let top = d.pages()[0].body;
    d.read_nodes(&html, top);
    draw_uses(&mut d, top, &base, &mut came.borrow_mut(), get);
    let came = came.borrow();
    let root = d.children(top).find(|n| d.node(*n).tag() == "html")?;
    let body = d.children(root).find(|n| d.node(*n).tag() == "body")?;
    if !d.walk(body).any(|n| !d.node(n).text().trim().is_empty() && d.node(n).kind() == Kind::Text || is_seen(d.node(n).tag())) {
        return None;
    }
    let names = |all: &mut dyn Iterator<Item = Id>| {
        let mut out = Used::default();
        for n in all.filter(|n| d.node(*n).kind() == Kind::Element) {
            out.tags.insert(d.node(n).tag().to_ascii_lowercase());
            out.classes.extend(d.attr(n, Name::of("class")).split_whitespace().map(String::from));
            out.ids.extend(Some(d.attr(n, Name::of("id"))).filter(|i| !i.is_empty()).map(String::from));
            out.attrs.extend(d.node(n).attrs().iter().map(|a| a.name.text().to_ascii_lowercase()))
        }
        out
    };
    let (top, used) = (names(&mut [root].into_iter()), names(&mut d.walk(body)));
    let mut placed = Placed::default();
    let mut all = Sheets::new(&top, &used, &came, &mut placed, rem, high);
    for (css, base, media) in &sheets {
        all.add(css, base, media)
    }
    let key = kalka_files::sha1_hex(s.html.as_bytes())[..8].to_string();
    let css = if s.size.is_none() || !sheets.is_empty() { all.finish(&key, s.size.is_none()) } else { String::new() };

    let mut w = Writer { marks: s.marks, d: &d, base: &base, css: &css, sheets: all, out: String::new() };
    w.out.push_str(&format!("<div {PAGE}=\"{key}\"{} data-kalka-name=\"", s.mark));
    escape_attr(&mut w.out, s.name);
    w.out.push('"');
    match s.size {
        Some((wide, high)) => {
            w.out.push_str(&format!(" style=\"position: relative; width: {wide}px; height: {high}px; overflow: hidden\">"));
            w.style(&css);
            w.inside(body, 0)
        }
        None => {
            let height = if tall && !s.look.contains("height:") { format!("height: {high}px; ") } else { String::new() };
            w.attrs(root, &format!("position: relative; width: {wide}px; {height}overflow: hidden; {}{ground}", s.look));
            w.out.push('>');
            w.style(&css);
            w.out.push_str(&format!("<div {BODY} data-kalka-name=\"body\""));
            w.attrs(body, own);
            w.out.push('>');
            w.inside(body, 0);
            w.out.push_str("</div>")
        }
    }
    w.out.push_str("</div>");
    // What was not beside a page of this computer stays as it was written.
    let (html, fonts) = (w.out.replace(crate::file::HERE, ""), w.sheets.fonts);
    Some(Artboard { html, fonts, files: placed.0 })
}

/// Pictures that wait for a script to say where they are.
fn wake_pictures(p: &mut Page) {
    for n in p.query_all("img, source") {
        for (from, to) in [("data-src", "src"), ("data-lazy-src", "src"), ("data-original", "src"), ("data-srcset", "srcset"), ("data-lazy-srcset", "srcset")] {
            let empty = p.attr(n, to).is_none_or(|v| v.trim().is_empty() || v.starts_with("data:"));
            if empty && let Some(v) = p.attr(n, from).filter(|v| !v.is_empty()).map(str::to_string) {
                p.set_attr(n, to, &v)
            }
        }
    }
}

/// Many sites keep their icons in one file, and point at a drawing of it. A document holds its own
/// drawings, so each one takes the place of what points at it.
fn draw_uses(d: &mut Doc, top: Id, base: &str, came: &mut Came, get: &mut dyn FnMut(Vec<String>) -> Vec<(String, Vec<u8>)>) {
    const MOST: usize = 8 << 20;
    let href = |d: &Doc, n| ["href", "xlink:href"].iter().map(|a| d.attr(n, Name::of(a))).find(|v| !v.is_empty()).map(str::to_string);
    let uses: Vec<(Id, String, String)> = d
        .walk(top)
        .filter(|n| d.node(*n).tag() == "use")
        .filter_map(|n| {
            let raw = href(d, n)?;
            let (file, id) = raw.split_once('#')?;
            (!file.is_empty() && !id.is_empty()).then_some(())?;
            Some((n, address::join(base, file)?, address::decode(id)))
        })
        .collect();
    let mut want: Vec<String> = uses.iter().map(|u| u.1.clone()).filter(|u| !came.contains_key(u)).collect();
    want.sort();
    want.dedup();
    if !want.is_empty() {
        came.extend(get(want))
    }
    let mut files = std::collections::HashMap::new();
    let mut size = 0;
    for (n, url, id) in uses {
        let Some(bytes) = came.get(&url) else { continue };
        let (from, ids) = files.entry(url).or_insert_with(|| {
            let mut f = Doc::new();
            f.add_page("");
            let top = f.pages()[0].body;
            f.read_nodes(&String::from_utf8_lossy(bytes), top);
            let ids: std::collections::HashMap<String, Id> = f.walk(top).map(|n| (f.attr(n, Name::of("id")).to_string(), n)).filter(|i| !i.0.is_empty()).collect();
            (f, ids)
        });
        let Some(&it) = ids.get(&id) else { continue };
        // A symbol fits the box it is shown in, as an inner drawing does. The rest is drawn as it is.
        let boxed = matches!(from.node(it).tag(), "symbol" | "svg");
        let html: String = if boxed { from.children(it).map(|k| from.outer_html(k)).collect() } else { from.outer_html(it) };
        size += html.len();
        if size > MOST {
            return;
        }
        for a in ["href", "xlink:href"] {
            d.remove_attr(n, Name::of(a))
        }
        d.set_tag(n, if boxed { "svg" } else { "g" });
        for a in from.node(it).attrs().iter().filter(|a| boxed && a.name.text() != "id") {
            if !d.has_attr(n, a.name) {
                d.set_attr(n, a.name, &a.value)
            }
        }
        d.read_nodes(&html, n)
    }
}

/// What is behind the page, and what the body then says of its own. The body's colour is the window's when
/// the root paints nothing: it goes under all the page, with what the page puts behind its body.
fn ground(p: &Page, root: Node, body: Node) -> (String, &'static str) {
    let look = |n, prop: &str| p.style(n, prop).unwrap_or_default();
    let clear = |c: &str| c.is_empty() || c == "transparent" || c.starts_with("rgba(") && c.trim_end_matches(')').ends_with(", 0");
    let paints = |n| !clear(&look(n, "background-color")) || !matches!(&*look(n, "background-image"), "" | "none");
    if paints(root) {
        let c = look(root, "background-color");
        return (if clear(&c) { String::new() } else { format!("background-color: {c}") }, "");
    }
    let c = look(body, "background-color");
    if clear(&c) { ("background-color: #ffffff".into(), "") } else { (format!("background-color: {c}"), "background-color: transparent") }
}

/// The words of a sheet, where its addresses start, and the screens it is for.
fn sheet(p: &Page, n: Node, base: &str, came: &Came) -> Option<(String, String, String)> {
    let media = p.attr(n, "media").unwrap_or("").to_string();
    if p.name(n) == "style" {
        return Some((p.text(n), base.into(), media));
    }
    let rel = p.attr(n, "rel")?.to_ascii_lowercase();
    if !rel.split_whitespace().any(|r| r == "stylesheet") || rel.contains("alternate") || p.attr(n, "disabled").is_some() {
        return None;
    }
    let url = address::join(base, p.attr(n, "href")?)?;
    Some((moteur::decode_text(came.get(&url)?.clone()), url, media))
}

/// Whether an element shows something by itself.
fn is_seen(tag: &str) -> bool {
    matches!(tag, "img" | "svg" | "video" | "canvas" | "iframe" | "input" | "button" | "hr" | "select" | "textarea")
}

/// Everything that only the laid out page can tell is written on its elements.
fn settle(p: &mut Page, base: &str, came: &Came) {
    let Some(root) = p.root() else { return };
    // Every question first: the first change makes the answers old.
    let mut todo: Vec<Change> = vec![];
    let mut stack = vec![(root, false)];
    while let Some((n, flat)) = stack.pop() {
        let name = p.name(n);
        if matches!(name, "head" | "script" | "style" | "noscript" | "template" | "svg") {
            continue;
        }
        match name {
            "iframe" | "frame" | "object" | "embed" | "canvas" | "video" => {
                todo.push(Change::Size(n, size(p, n)));
                continue;
            }
            "img" => picture(p, n, base, came, &mut todo),
            _ => {}
        }
        let looks = p.styles(n, &["display", "white-space"]);
        let look = |i: usize| looks.get(i).and_then(|v: &Option<String>| v.as_deref()).unwrap_or("");
        let keeps = flat || look(1).starts_with("pre") || look(1) == "break-spaces";
        // Boxes of these take no words between them.
        let apart = ["flex", "grid", "table-row", "row-group", "table"].iter().any(|d| look(0).ends_with(d) && look(0) != "table-cell");
        let kids = p.children(n);
        for (i, &k) in kids.iter().enumerate() {
            if !p.name(k).is_empty() {
                stack.push((k, flat || name == "pre" || name == "textarea"));
                continue;
            }
            let t = p.text(k);
            if t.is_empty() || name == "textarea" {
                continue;
            }
            if keeps {
                if name != "pre" && !flat && (t.contains(['\n', '\t']) || t.contains("  ")) {
                    todo.push(Change::Space(n, look(1).into()))
                }
                continue;
            }
            let blank = t.bytes().all(|c| c.is_ascii_whitespace());
            if !blank {
                if t.contains(['\n', '\t', '\r']) || t.contains("  ") {
                    todo.push(Change::Words(k, collapse(&t)))
                }
            } else if !apart && i > 0 && i + 1 < kids.len() && flows(p, kids[i - 1]) && flows(p, kids[i + 1]) {
                todo.push(Change::Words(k, " ".into()))
            } else {
                todo.push(Change::Words(k, String::new()))
            }
        }
    }
    for c in todo {
        match c {
            Change::Words(n, t) => p.set_text(n, &t),
            Change::Space(n, v) => p.set_style(n, "white-space", &v),
            Change::Size(n, s) => {
                for (v, k) in s.iter().zip(["width", "height"]) {
                    if let Some(v) = v {
                        p.set_style(n, k, v)
                    }
                }
            }
            Change::Attr(n, k, v) => p.set_attr(n, k, &v),
        }
    }
}

enum Change {
    Words(Node, String),
    Space(Node, String),
    Size(Node, [Option<String>; 2]),
    Attr(Node, &'static str, String),
}

fn size(p: &Page, n: Node) -> [Option<String>; 2] {
    ["width", "height"].map(|k| p.style(n, k).filter(|v| v.ends_with("px")))
}

/// Of the pictures an `<img>` can show, the one it does. The engine only asked for that one.
fn picture(p: &Page, n: Node, base: &str, came: &Came, todo: &mut Vec<Change>) {
    let around = p.parent(n).filter(|a| p.name(*a) == "picture");
    if p.attr(n, "srcset").is_none() && around.is_none() {
        return;
    }
    let sources = around.map_or(&[][..], |a| p.children(a)).iter().filter(|k| p.name(**k) == "source");
    let sets = sources.copied().chain([n]).filter_map(|k| p.attr(k, "srcset"));
    let shown = sets.flat_map(candidates).map(|c| c.0).find(|u| address::join(base, u).is_some_and(|u| came.contains_key(&u)));
    if let Some(u) = shown {
        todo.push(Change::Attr(n, "src", u.into()))
    }
    // One made for sharper screens would show at its full size. The sheets of the page still decide first.
    if p.attr(n, "width").is_none() && p.attr(n, "height").is_none() {
        for (v, k) in size(p, n).into_iter().zip(["width", "height"]) {
            if let Some(v) = v {
                todo.push(Change::Attr(n, k, v.trim_end_matches("px").into()))
            }
        }
    }
}

/// The addresses of a `srcset`, which can have commas of their own, each with the size it says.
pub(crate) fn candidates(set: &str) -> Vec<(&str, &str)> {
    let mut out = vec![];
    let mut rest = set;
    loop {
        rest = rest.trim_start_matches(|c: char| c.is_ascii_whitespace() || c == ',');
        if rest.is_empty() {
            return out;
        }
        let (url, after) = rest.split_at(rest.find(|c: char| c.is_ascii_whitespace()).unwrap_or(rest.len()));
        let alone = url.trim_end_matches(',');
        let end = if alone.len() < url.len() { 0 } else { after.find(',').unwrap_or(after.len()) };
        out.push((alone, after[..end].trim()));
        rest = &after[end..]
    }
}

/// Whether a node stands in a line of words.
fn flows(p: &Page, n: Node) -> bool {
    if p.name(n).is_empty() {
        return !p.text(n).trim().is_empty();
    }
    p.style(n, "display").is_some_and(|d| d.starts_with("inline") || d == "contents")
}

fn collapse(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        if !c.is_ascii_whitespace() {
            out.push(c)
        } else if !out.ends_with(' ') {
            out.push(' ')
        }
    }
    out
}

/// Attributes that run something, that fetch, or that say nothing once a page stands still.
const DROPPED: &[&str] = &[
    "srcset", "sizes", "loading", "decoding", "fetchpriority", "nonce", "integrity", "crossorigin", "referrerpolicy", "ping", "autofocus", "autoplay", "srcdoc", "action", "formaction", "background", "sandbox", "allow", "target", "rel",
];
/// Elements that show nothing, or nothing without a script.
const GONE: &[&str] = &["head", "title", "source", "track", "param", "datalist", "audio", "area", "map", "portal"];

struct Writer<'a> {
    marks: bool,
    d: &'a Doc,
    base: &'a str,
    css: &'a str,
    sheets: Sheets<'a>,
    out: String,
}

impl Writer<'_> {
    fn attr(&mut self, name: &str, value: &str) {
        self.out.push(' ');
        self.out.push_str(name);
        if !value.is_empty() {
            self.out.push_str("=\"");
            escape_attr(&mut self.out, value);
            self.out.push('"')
        }
    }

    /// The attributes of an element. `look` goes before its own style.
    fn attrs(&mut self, id: Id, look: &str) {
        let tag = self.d.node(id).tag();
        let mut style = look.to_string();
        for a in self.d.node(id).attrs() {
            let (name, value) = (a.name.text(), &*a.value);
            let low = name.to_ascii_lowercase();
            match &*low {
                "style" => {
                    let own = self.sheets.value(value, self.base);
                    if !own.is_empty() {
                        style.push_str(if style.is_empty() { "" } else { "; " });
                        style.push_str(&own)
                    }
                }
                "src" | "href" | "xlink:href" | "poster" if matches!(tag, "img" | "image" | "use" | "feimage" | "video" | "input") => {
                    if low != "poster" {
                        let to = self.sheets.file(value, self.base);
                        self.attr(if tag == "use" || tag == "image" { "href" } else { name }, &to)
                    }
                }
                "href" if tag == "a" => {
                    let to = if value.starts_with('#') { Some(value.into()) } else { address::join(self.base, value).map(|u| u + value.find('#').map_or("", |i| &value[i..])) };
                    let words = value.trim().to_ascii_lowercase();
                    if let Some(u) = to.or_else(|| (words.starts_with("mailto:") || words.starts_with("tel:")).then(|| value.into())) {
                        self.attr("href", &u)
                    }
                }
                "src" | "data" | "code" => {}
                // Links to other sites are often marked by a sheet that looks for one of these.
                "target" | "rel" if css::asks_for(self.css, &low) => self.attr(name, value),
                _ if low.starts_with("on") || low.starts_with("xmlns") || DROPPED.contains(&&*low) => {}
                "data-kalka-from" | "data-kalka-field" | "data-kalka-entry" | "data-drawn-at" if self.marks => self.attr(&low, value),
                // Ours would mean something here.
                _ if low.starts_with("data-kalka") => {}
                _ if low.starts_with("data-") && !css::asks_for(self.css, &low) => {}
                _ => self.attr(name, value),
            }
        }
        if !style.is_empty() {
            self.attr("style", &style)
        }
    }

    fn style(&mut self, css: &str) {
        if !css.is_empty() {
            self.out.push_str("<style>");
            self.out.push_str(css);
            self.out.push_str("</style>")
        }
    }

    fn inside(&mut self, id: Id, deep: usize) {
        for c in self.d.children(id) {
            self.node(c, deep + 1)
        }
    }

    fn node(&mut self, id: Id, deep: usize) {
        let n = self.d.node(id);
        match n.kind() {
            Kind::Text => return escape_text(&mut self.out, n.text()),
            Kind::Element => {}
            // Its sheets are read, the rest shows nothing.
            _ => return,
        }
        let tag = n.tag();
        if GONE.contains(&tag) || deep > DEEPEST {
            return;
        }
        let poster = (tag == "video").then(|| self.d.attr(id, Name::of("poster"))).filter(|p| !p.is_empty());
        // What plays or holds another page stands as an empty box of its size.
        let still = matches!(tag, "video" | "iframe" | "frame" | "object" | "embed" | "canvas");
        let to = match tag {
            _ if poster.is_some() => "img",
            _ if still => "div",
            t => t,
        };
        self.out.push('<');
        self.out.push_str(to);
        if let Some(p) = poster {
            let src = self.sheets.file(p, self.base);
            self.attr("src", &src)
        }
        let name = [Name::of("aria-label"), Name::of("id")].into_iter().map(|a| self.d.attr(id, a).trim()).find(|v| !v.is_empty());
        if let Some(v) = name.filter(|_| tag == "svg" || !self.d.up(id).any(|a| self.d.node(a).tag() == "svg")) {
            self.attr("data-kalka-name", v)
        }
        self.attrs(id, if still && poster.is_none() { "display: inline-block" } else { "" });
        self.out.push('>');
        if is_void(to) {
            return;
        }
        if !still {
            self.inside(id, deep)
        }
        self.out.push_str("</");
        self.out.push_str(to);
        self.out.push('>')
    }
}
