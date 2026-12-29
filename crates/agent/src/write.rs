// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The tools that change layers.
use crate::css::{self, Sorted};
use crate::desk::{Args, Desk, Outcome, Worker, find_by_name};
use crate::studio::{Shoot, Want};
use crate::{id_of, patch, variables};
use kalka_doc::{Attr, Doc, Id, Kind, NONE, Name, decls, name, px};
use kalka_style as style;
use memchr::memmem;
use serde_json::{Map, Value, json};
use std::borrow::Cow;
use std::collections::HashSet;

/// Most HTML one call may give.
const MOST: usize = 8 << 20;
/// Between two frames an agent makes.
const GAP: f32 = 80.0;

/// HTML of an agent, read into layers that are nowhere yet.
pub(crate) struct Written {
    pub roots: Vec<Id>,
    css: Sorted,
    title: String,
    /// What was not kept, in words.
    left_out: Vec<&'static str>,
    /// Classes that took another name.
    pub renamed: Map<String, Value>,
    /// What the layers were read in, to scrap.
    holder: Id,
}
const EMPTY: &str = "This HTML holds no element to draw.";

fn read(d: &mut Doc, html: &str, inside: Option<Id>) -> Result<Written, String> {
    if html.len() > MOST {
        return Err("This is more than 8 MB of HTML. Write it in several calls.".into());
    }
    let mut left_out = vec![];
    let mut css = Sorted::default();
    let (text, title) = body_of(html);
    let head_end = memmem::find(html.as_bytes(), b"<body").unwrap_or(0);
    let mut keep = |tag: &str, attrs: &mut Vec<Attr>| {
        if matches!(tag, "iframe" | "object" | "embed" | "frame" | "frameset" | "applet" | "portal") {
            left_out.push("embedded pages");
            return false;
        }
        attrs.retain(|a| {
            let n = a.name.text();
            let runs = n.len() > 2 && n[..2].eq_ignore_ascii_case("on") || n.eq_ignore_ascii_case("srcdoc");
            let runs = runs || a.value.trim_start_matches(|c: char| c.is_whitespace() || c.is_control()).get(..11).is_some_and(|v| v.eq_ignore_ascii_case("javascript:"));
            if runs {
                left_out.push("scripts")
            }
            // Its properties belong to the app, and `data-n` to the canvas.
            !runs && a.name != name::KALKA_PROPS && n != "data-n"
        });
        true
    };
    let holder = d.read_loose(&text, inside, &mut keep);
    styles(&html[..head_end], &mut css);
    let raw: Vec<Id> = d.walk(holder).filter(|i| d.node(*i).kind() == Kind::Raw).collect();
    for r in raw {
        let t = d.node(r).text();
        let is = |tag: &str| t.get(1..1 + tag.len()).is_some_and(|w| w.eq_ignore_ascii_case(tag));
        if is("style") {
            styles(t, &mut css)
        } else if is("script") {
            left_out.push("scripts")
        } else if is("link") && t.contains("stylesheet") {
            left_out.push("stylesheets of other sites")
        }
        d.loosen(r)
    }
    if !css.imports.is_empty() {
        left_out.push("@import")
    }
    // Words on their own at the top are a layer of text.
    let mut roots = vec![];
    for c in d.children(holder).collect::<Vec<_>>() {
        d.loosen(c);
        match d.node(c).kind() {
            Kind::Element => roots.push(c),
            Kind::Text if !d.node(c).text().trim().is_empty() => {
                let p = d.create("p");
                d.insert(c, p, NONE);
                roots.push(p)
            }
            _ => {}
        }
    }
    left_out.sort_unstable();
    left_out.dedup();
    Ok(Written { roots, css, title, left_out, renamed: Map::new(), holder })
}
/// A whole page becomes its body, as one layer; anything else is as it is.
fn body_of(html: &str) -> (Cow<'_, str>, String) {
    let Some(at) = memmem::find(html.as_bytes(), b"<body") else {
        // A page without a body tag still says so.
        let html = html.trim_start();
        let html = if html.get(..9).is_some_and(|d| d.eq_ignore_ascii_case("<!doctype")) { html.split_once('>').map_or("", |p| p.1) } else { html };
        return (html.into(), String::new());
    };
    let end = html.rfind("</body").filter(|e| *e > at).unwrap_or(html.len());
    let title = html[..at].split_once("<title>").and_then(|t| t.1.split_once("</title>")).map(|t| t.0.trim().to_string()).unwrap_or_default();
    (format!("<div{}</div>", &html[at + 5..end]).into(), title)
}
/// The contents of every `<style>` in a piece of markup.
fn styles(html: &str, css: &mut Sorted) {
    let mut rest = html;
    while let Some(i) = rest.find("<style") {
        let Some((_, after)) = rest[i..].split_once('>') else { return };
        let (one, next) = after.split_once("</style").unwrap_or((after, ""));
        css.read(one);
        rest = next
    }
}

/// Puts the rules of what was written in the document, or with the layers they came with.
fn settle(d: &mut Doc, w: &mut Written, instead_of: &[Id]) -> Map<String, Value> {
    let mut renamed = Map::new();
    let mut inside: HashSet<Id> = HashSet::new();
    let mut looked = false;
    // A class the document has already is not changed under the layers of others.
    let known = variables::rules_of(d);
    for (class, body) in w.css.classes.clone() {
        let has = |c: &str| known.iter().find(|r| r.0.strip_prefix('.') == Some(c));
        if has(&class).is_none_or(|r| r.1 == body) {
            continue;
        }
        if !looked {
            looked = true;
            inside.extend(instead_of.iter().flat_map(|i| d.walk(*i)))
        }
        let others = d.pages().iter().flat_map(|p| d.walk(p.body)).any(|i| !inside.contains(&i) && d.attr(i, name::CLASS).split_ascii_whitespace().any(|c| c == class));
        if !others {
            continue;
        }
        let new = (2..).map(|n| format!("{class}-{n}")).find(|c| has(c).is_none_or(|r| r.1 == body) && w.css.classes.iter().all(|o| o.0 != *c)).expect("numbers go on");
        w.css.rename(&class, &new);
        for r in &w.roots {
            for i in d.walk(*r).collect::<Vec<_>>() {
                let is = d.attr(i, name::CLASS);
                if is.split_ascii_whitespace().any(|c| c == class) {
                    let to = is.split_ascii_whitespace().map(|c| if c == class { new.as_str() } else { c }).collect::<Vec<_>>().join(" ");
                    d.set_attr(i, name::CLASS, &to)
                }
            }
        }
        renamed.insert(class, new.into());
    }
    let mut sheet = d.sheets().iter().find(|s| s.file == variables::CLASSES).map(|s| s.css.to_string()).unwrap_or_default();
    for (class, body) in &w.css.classes {
        let selector = format!(".{class}");
        if known.iter().all(|r| r.0 != selector || r.1 != *body) {
            sheet = css::with_rule(&sheet, &selector, body)
        }
    }
    d.set_sheet(variables::CLASSES, &sheet);
    // The same for variables: one that is worth something else here is only so in these layers.
    let mut here = String::new();
    let mut new = vec![];
    for (n, v) in std::mem::take(&mut w.css.vars) {
        match variables::value(d, &n) {
            Some(old) if old == v => {}
            Some(_) => here.push_str(&format!("{n}: {v}; ")),
            None => new.push((n, v)),
        }
    }
    variables::add(d, &new);
    if !here.is_empty() {
        w.css.inside.insert_str(0, &format!(":scope {{ {here}}}\n"))
    }
    renamed
}

/// `write_html`.
pub fn html(desk: &mut dyn Desk, w: &mut Worker, a: &Args) -> Result<Outcome, String> {
    let instead = if a.has("replace_id") { Some(find_by_name(desk, a.text("replace_id")?)?) } else { None };
    let parent = if a.has("parent_id") { Some(find_by_name(desk, a.text("parent_id")?)?) } else { None };
    if instead.is_some() && parent.is_some() {
        return Err("Give parent_id or replace_id, not both.".into());
    }
    if let Some(old) = instead {
        let (roots, new) = replace(desk.doc_mut(), a, old)?;
        return end(desk, w, a, roots, new);
    }
    let at = at(desk, a, parent)?;
    let html = a.text("html")?;
    w.ended = (String::new(), html.into());
    let draft = w.drawn(desk.doc_mut(), html, &at);
    let (at, old) = match &draft {
        Some(f) => (&f.at, &f.roots[..]),
        None => (&at, &[][..]),
    };
    w.joins = draft.as_ref().map(|f| (f.by, f.from));
    let new = lay(desk.doc_mut(), html, a.text_or("name"), at, old, true)?;
    let roots = new.roots.clone();
    end(desk, w, a, roots, new)
}

/// `write_html` with `replace_id`.
fn replace(d: &mut Doc, a: &Args, old: Id) -> Result<(Vec<Id>, Written), String> {
    let mut new = read(d, a.text("html")?, Some(old))?;
    if new.roots.is_empty() {
        return Err(EMPTY.into());
    }
    new.renamed = settle(d, &mut new, &[old]);
    let mut roots = new.roots.clone();
    entitle(d, &new, a.text_or("name"));
    // The layer stays itself: what the agent and the person know it by still holds.
    let (is_board, first) = (d.is_artboard(old), roots[0]);
    if is_board {
        frame(d, first, &new.css, d.style(old, "width").to_string().as_str())
    }
    if !d.has_attr(first, name::KALKA_NAME) && d.has_attr(old, name::KALKA_NAME) {
        let n = d.attr(old, name::KALKA_NAME).to_string();
        d.set_attr(first, name::KALKA_NAME, &n)
    }
    let id = id_of(d, old);
    patch::patch(d, old, first)?;
    style_in(d, old, &new.css, &id);
    roots[0] = old;
    let above = d.parent(old).ok_or("This layer is on no page.")?;
    let before = d.next(old).unwrap_or(NONE);
    for r in &roots[1..] {
        d.insert(*r, above, before);
        let id = id_of(d, *r);
        style_in(d, *r, &new.css, &id)
    }
    Ok((roots, new))
}
fn entitle(d: &mut Doc, new: &Written, name: &str) {
    let title = [name, &new.title].into_iter().find(|t| !t.is_empty()).unwrap_or("").to_string();
    if !title.is_empty() && !d.has_attr(new.roots[0], name::KALKA_NAME) {
        d.set_attr(new.roots[0], name::KALKA_NAME, &title)
    }
}

/// Where new layers go.
#[derive(Clone, Debug)]
pub(crate) struct At {
    pub above: Id,
    pub before: Id,
    /// For frames.
    pub place: (f32, f32),
    pub is_page: bool,
}
pub(crate) fn at(desk: &dyn Desk, a: &Args, parent: Option<Id>) -> Result<At, String> {
    let d = desk.doc();
    let page = d.pages()[desk.page()].body;
    let above = parent.unwrap_or(page);
    if kalka_doc::is_void(d.node(above).tag()) {
        return Err(format!("A <{}> holds no layer. Choose another parent_id.", d.node(above).tag()));
    }
    let before = match a.number("insert_index") {
        Some(i) => d.layers(above).nth(i.max(0.0) as usize).unwrap_or(NONE),
        None => NONE,
    };
    let beside = beside(desk);
    Ok(At { above, before, place: (a.number("x").unwrap_or(beside.0), a.number("y").unwrap_or(beside.1)), is_page: above == page })
}

/// Puts what `html` says at a place, or makes `old`, that were made of its beginning, say it.
pub(crate) fn lay(d: &mut Doc, html: &str, name: &str, at: &At, old: &[Id], whole: bool) -> Result<Written, String> {
    let mut new = read(d, html, old.first().copied())?;
    let holder = new.holder;
    if new.roots.is_empty() {
        d.scrap(holder);
        return Err(EMPTY.into());
    }
    if !whole && old.is_empty() && at.is_page && !html.contains("<body") && says(d, new.roots[0], &new.css, &["width"]).is_none_or(|v| px(&v).is_none()) {
        // It may be a part of another layer that forgot to say so first: it waits for the whole call.
        d.scrap(holder);
        for r in new.roots {
            d.scrap(r)
        }
        return Err(String::new());
    }
    new.renamed = settle(d, &mut new, old);
    entitle(d, &new, name);
    let (mut x, y) = at.place;
    for i in 0..new.roots.len() {
        let r = new.roots[i];
        if at.is_page {
            frame(d, r, &new.css, "")
        }
        let id = id_of(d, old.get(i).copied().unwrap_or(r));
        style_in(d, r, &new.css, &id);
        match old.get(i) {
            Some(o) => {
                patch::grow(d, *o, r)?;
                d.scrap(r);
                new.roots[i] = *o;
                x = d.place(*o).0
            }
            None => {
                if at.is_page {
                    d.set_place(r, x, y)
                }
                // The one it goes before may have been deleted since.
                let before = if d.parent(at.before.min(d.len() as Id - 1)) == Some(at.above) { at.before } else { NONE };
                d.insert(r, at.above, before)
            }
        }
        if at.is_page {
            x += width(d, new.roots[i]) + GAP
        }
    }
    for gone in old.iter().skip(new.roots.len()) {
        d.remove(*gone)
    }
    d.scrap(holder);
    Ok(new)
}

/// What `write_html` answers.
fn end(desk: &mut dyn Desk, w: &mut Worker, a: &Args, roots: Vec<Id>, new: Written) -> Result<Outcome, String> {
    let d = desk.doc();
    for r in &roots {
        w.at_work_on(*r)
    }
    let mut out = Map::new();
    out.insert("ids".into(), roots.iter().map(|r| Value::from(id_of(d, *r))).collect());
    let named: Map<String, Value> = roots.iter().flat_map(|r| d.walk(*r).skip(1)).filter(|i| d.has_attr(*i, name::KALKA_NAME)).take(40).map(|i| (d.attr(i, name::KALKA_NAME).to_string(), id_of(d, i).into())).collect();
    if !named.is_empty() {
        out.insert("named".into(), named.into());
    }
    if !new.renamed.is_empty() {
        out.insert("renamed_classes".into(), new.renamed.into());
        out.insert("why".into(), "Other layers use these class names for another look, so yours have new names.".into());
    }
    if !new.left_out.is_empty() {
        out.insert("left_out".into(), json!(new.left_out));
    }
    w.plan.retain(|p| roots.iter().all(|r| d.attr(*r, name::KALKA_NAME) != p.0));
    if !a.yes("done") {
        return Ok(json!(out).to_string().into());
    }
    let boards: Vec<Id> = roots.iter().filter_map(|r| d.artboard_of(*r)).fold(vec![], |mut l, b| {
        if !l.contains(&b) {
            l.push(b)
        }
        l
    });
    w.rest();
    // A page of a site is long, and the rest of it is not theirs.
    let what: Vec<(Id, Option<Id>)> = match desk.site() {
        Some(_) => roots.iter().filter_map(|r| Some((desk.doc().artboard_of(*r)?, Some(*r)))).collect(),
        None => boards.iter().map(|b| (*b, None)).collect(),
    };
    Ok(Outcome::Look(Shoot::new(desk, &what, Want::Review, json!(out).to_string())))
}

/// What a layer not yet in a page says of itself, or its classes do.
fn says(d: &Doc, id: Id, css: &Sorted, what: &[&str]) -> Option<String> {
    let own = decls(d.attr(id, name::STYLE)).filter(|x| what.contains(&x.0)).map(|x| x.1.to_string()).last();
    own.or_else(|| {
        let known = variables::rules_of(d);
        d.attr(id, name::CLASS).split_ascii_whitespace().flat_map(|c| {
            let mine = css.classes.iter().filter(move |k| k.0 == c).map(|k| k.1.clone());
            mine.chain(known.iter().filter(move |k| k.0.strip_prefix('.') == Some(c)).map(|k| k.1.clone())).collect::<Vec<_>>()
        }).find_map(|b| decls(&b).filter(|x| what.contains(&x.0)).map(|x| x.1.to_string()).last())
    })
}
/// What a frame needs to stand on the canvas: a width, and white under it as in a browser.
fn frame(d: &mut Doc, id: Id, css: &Sorted, other: &str) {
    let scoped = css.inside.contains(":scope");
    if says(d, id, css, &["width"]).is_none_or(|v| px(&v).is_none() && !v.starts_with("var(")) && !(scoped && css.inside.contains("width")) {
        d.set_style(id, "width", if other.is_empty() { "1440px" } else { other })
    }
    if says(d, id, css, &["background", "background-color", "background-image"]).is_none() && !(scoped && css.inside.contains("background")) {
        d.set_style(id, "background-color", "#ffffff")
    }
}
/// The rules that only see this layer, as its first child.
fn style_in(d: &mut Doc, id: Id, css: &Sorted, kalka: &str) {
    let text = css.style_for(kalka);
    if text.is_empty() || kalka_doc::is_void(d.node(id).tag()) {
        return;
    }
    let raw = d.create_raw(&text);
    let before = d.children(id).next().unwrap_or(NONE);
    d.insert(raw, id, before)
}

fn width(d: &Doc, id: Id) -> f32 {
    px(d.style(id, "width")).unwrap_or(1440.0)
}
/// Where the next frame goes: on the right of those there are, level with the last.
pub(crate) fn beside(desk: &dyn Desk) -> (f32, f32) {
    let d = desk.doc();
    let boards: Vec<Id> = d.layers(d.pages()[desk.page()].body).collect();
    let Some(last) = boards.last() else { return (0.0, 0.0) };
    let right = |b: &Id| {
        let w = px(d.style(*b, "width")).or_else(|| desk.rect_of(*b).map(|r| r.w)).unwrap_or(1440.0);
        d.place(*b).0 + w + GAP
    };
    (boards.iter().map(right).fold(f32::MIN, f32::max).round(), d.place(*last).1)
}

/// `edit_html`.
pub fn edit(desk: &mut dyn Desk, w: &mut Worker, a: &Args) -> Result<String, String> {
    let id = a.layer(desk.doc(), "id")?;
    let (find, replace) = (a.text("find")?, a.text("replace")?);
    let d = desk.doc_mut();
    let now = crate::read::html_of(d, id);
    let n = if find.is_empty() { 0 } else { now.matches(find).count() };
    if n != 1 {
        return Err(if n == 0 { "find is not in this layer's HTML. Copy it exactly as get_html gives it.".into() } else { format!("find is there {n} times. Take more around it, so that it is there once.") });
    }
    let mut new = read(d, &now.replacen(find, replace, 1), Some(id))?;
    let [root] = new.roots[..] else { return Err("After this change the layer would no longer be one element.".into()) };
    let renamed = settle(d, &mut new, &[id]);
    let kalka = id_of(d, id);
    patch::patch(d, id, root)?;
    // The rules that were in it went through `read` with the rest.
    style_in(d, id, &new.css, &kalka);
    w.at_work_on(id);
    Ok(if renamed.is_empty() { "Changed.".into() } else { json!({ "changed": true, "renamed_classes": renamed }).to_string() })
}

/// `batch_update`.
pub fn batch(desk: &mut dyn Desk, w: &mut Worker, a: &Args) -> Result<String, String> {
    let ops = a.0.get("operations").and_then(Value::as_array).filter(|o| !o.is_empty()).ok_or("operations is missing: a list of changes, each with an id.")?;
    let mut done = 0;
    for (n, op) in ops.iter().enumerate() {
        let at = |why: String| format!("Operation {}: {why} Nothing was changed.", n + 1);
        let op = Args(op.as_object().ok_or_else(|| at("it is not an object.".into()))?);
        let ids = if op.has("ids") { op.layers(desk.doc(), "ids") } else { op.layer(desk.doc(), "id").map(|i| vec![i]) }.map_err(at)?;
        for id in ids {
            one(desk.doc_mut(), id, &op).map_err(at)?;
            w.at_work_on(desk.doc().artboard_of(id).unwrap_or(id));
            done += 1
        }
    }
    Ok(format!("{done} changed."))
}
fn one(d: &mut Doc, id: Id, op: &Args) -> Result<(), String> {
    let mut any = false;
    if let Some(v) = op.0.get("styles") {
        let css = declarations(v)?;
        style::props::restyle(d, id, &css.iter().map(|c| (c.0.as_str(), c.1.as_str())).collect::<Vec<_>>());
        any = true
    }
    if op.has("text") {
        set_words(d, id, op.text("text")?)?;
        any = true
    }
    if op.has("name") {
        d.set_attr(id, name::KALKA_NAME, op.text("name")?.trim());
        any = true
    }
    if op.has("classes") {
        d.set_attr(id, name::CLASS, op.text("classes")?.trim());
        any = true
    }
    if let Some(v) = op.0.get("visible").and_then(Value::as_bool) {
        if v { d.remove_attr(id, name::HIDDEN) } else { d.set_attr(id, name::HIDDEN, "") }
        any = true
    }
    if let Some(v) = op.0.get("locked").and_then(Value::as_bool) {
        if v { d.set_attr(id, name::KALKA_LOCKED, "true") } else { d.remove_attr(id, name::KALKA_LOCKED) }
        any = true
    }
    for (k, v) in op.0.get("attributes").and_then(Value::as_object).into_iter().flatten() {
        attribute(d, id, k, v)?;
        any = true
    }
    let (x, y) = (op.number("x"), op.number("y"));
    if x.is_some() || y.is_some() {
        if d.is_artboard(id) {
            let p = d.place(id);
            d.set_place(id, x.unwrap_or(p.0), y.unwrap_or(p.1))
        } else if d.style(id, "position") == "absolute" {
            for (n, v) in [("left", x), ("top", y)] {
                if let Some(v) = v {
                    style::props::restyle(d, id, &[(n, format!("{v}px"))])
                }
            }
        } else {
            return Err(format!("{} is laid out by its parent: x and y are for frames and for layers with position absolute.", id_of(d, id)));
        }
        any = true
    }
    if any { Ok(()) } else { Err("it changes nothing. Give styles, text, name, classes, attributes, visible, x or y.".into()) }
}
fn attribute(d: &mut Doc, id: Id, k: &str, v: &Value) -> Result<(), String> {
    let known = |k: &str| matches!(k, "id" | "href" | "src" | "alt" | "title" | "type" | "value" | "placeholder" | "name" | "for" | "role" | "target" | "rel" | "lang" | "dir" | "width" | "height" | "viewBox" | "d" | "fill" | "stroke");
    if !known(k) && !k.starts_with("aria-") && !(k.starts_with("data-") && !k.starts_with("data-kalka") && k != "data-n") {
        return Err(format!("the attribute {k} cannot be set here. For styles and classes there are styles and classes; for the rest, edit_html."));
    }
    let text = match v {
        Value::Null => {
            d.remove_attr(id, Name::of(k));
            return Ok(());
        }
        Value::String(s) => s.clone(),
        o => o.to_string(),
    };
    if text.trim_start_matches(|c: char| c.is_whitespace() || c.is_control()).get(..11).is_some_and(|t| t.eq_ignore_ascii_case("javascript:")) {
        return Err("a script has no place in a design.".into());
    }
    d.set_attr(id, Name::of(k), &text);
    Ok(())
}
/// CSS an agent gives as an object, or as text. `""` takes a declaration out.
pub fn declarations(v: &Value) -> Result<Vec<(String, String)>, String> {
    let bad = || "styles is an object of CSS declarations, such as {\"padding\": \"24px\"}.".to_string();
    match v {
        Value::String(s) => Ok(decls(s).map(|d| (d.0.to_string(), d.1.to_string())).collect()),
        Value::Object(m) => m
            .iter()
            .map(|(k, v)| {
                // `fontSize` is `font-size`.
                let k = if k.starts_with("--") { k.clone() } else { k.chars().flat_map(|c| if c.is_ascii_uppercase() { vec!['-', c.to_ascii_lowercase()] } else { vec![c] }).collect() };
                let plain = k.starts_with("--") || k.contains("opacity") || matches!(k.as_str(), "z-index" | "font-weight" | "line-height" | "flex" | "flex-grow" | "flex-shrink" | "order" | "aspect-ratio" | "zoom" | "scale" | "orphans" | "widows" | "tab-size" | "column-count" | "-webkit-line-clamp" | "grid-row" | "grid-column");
                let v = match v {
                    Value::Null => String::new(),
                    Value::String(s) => s.trim().trim_end_matches(';').to_string(),
                    Value::Number(n) if plain || n.as_f64() == Some(0.0) => n.to_string(),
                    Value::Number(n) => format!("{n}px"),
                    _ => return Err(bad()),
                };
                // One value is one declaration.
                if decls(&format!("a: {v}")).count() > 1 || k.contains([':', ';']) { Err(format!("{k}: {v:?} is more than one value.")) } else { Ok((k, v)) }
            })
            .collect(),
        _ => Err(bad()),
    }
}
fn set_words(d: &mut Doc, id: Id, to: &str) -> Result<(), String> {
    if !d.is_text_layer(id) && d.layers(id).next().is_some() {
        return Err(format!("{} holds layers, not only words. Give the id of the text in it.", id_of(d, id)));
    }
    let inside: Vec<Id> = d.children(id).collect();
    let first = inside.iter().copied().find(|c| d.node(*c).kind() == Kind::Text);
    for c in inside.iter().filter(|c| Some(**c) != first) {
        d.remove(*c)
    }
    match first {
        Some(t) => d.set_text(t, to),
        None => {
            let t = d.create_text(to);
            d.insert(t, id, NONE)
        }
    }
    Ok(())
}

pub fn delete(desk: &mut dyn Desk, a: &Args) -> Result<String, String> {
    let ids = a.layers(desk.doc(), if a.has("ids") { "ids" } else { "id" })?;
    let left: Vec<Id> = desk.picked().iter().copied().filter(|p| !ids.iter().any(|i| i == p || desk.doc().is_inside(*p, *i))).collect();
    if left.len() != desk.picked().len() {
        desk.pick(left)
    }
    for i in &ids {
        desk.doc_mut().remove(*i)
    }
    Ok(format!("{} deleted.", ids.len()))
}
pub fn copy(desk: &mut dyn Desk, w: &mut Worker, a: &Args) -> Result<String, String> {
    let id = a.layer(desk.doc(), "id")?;
    let to = if a.has("parent_id") { Some(a.layer(desk.doc(), "parent_id")?) } else { None };
    let at = beside(desk);
    let d = desk.doc_mut();
    let new = d.copy(id);
    if a.has("name") {
        d.set_attr(new, name::KALKA_NAME, a.text("name")?)
    }
    // Rules that see one layer by its id see its copy too.
    let is = id_of(d, new);
    for r in d.walk(new).filter(|c| d.node(*c).kind() == Kind::Raw).collect::<Vec<_>>() {
        let mut t = d.node(r).text().to_string();
        for (o, n) in d.walk(id).zip(d.walk(new)) {
            if d.is_layer(o) && t.contains(d.attr(o, name::KALKA_ID)) {
                t = t.replace(&format!("[data-kalka-id=\"{}\"]", id_of(d, o)), &format!("[data-kalka-id=\"{}\"]", id_of(d, n)))
            }
        }
        d.set_text(r, &t)
    }
    let (above, before) = match to {
        Some(p) => (p, NONE),
        None => (d.parent(id).ok_or("This layer is on no page.")?, d.next(id).unwrap_or(NONE)),
    };
    if d.is_artboard(id) && to.is_none() {
        d.set_place(new, a.number("x").unwrap_or(at.0), a.number("y").unwrap_or(d.place(id).1))
    }
    d.insert(new, above, before);
    w.at_work_on(new);
    let named: Map<String, Value> = d.walk(new).skip(1).filter(|i| d.has_attr(*i, name::KALKA_NAME)).take(40).map(|i| (d.attr(i, name::KALKA_NAME).to_string(), id_of(d, i).into())).collect();
    Ok(json!({ "id": is, "named": named }).to_string())
}
pub fn put_in(desk: &mut dyn Desk, a: &Args) -> Result<String, String> {
    let (id, to) = (a.layer(desk.doc(), "id")?, a.layer(desk.doc(), "parent_id")?);
    let d = desk.doc_mut();
    if kalka_doc::is_void(d.node(to).tag()) {
        return Err(format!("A <{}> holds no layer.", d.node(to).tag()));
    }
    let before = match a.number("index") {
        Some(i) => d.layers(to).filter(|c| *c != id).nth(i.max(0.0) as usize).unwrap_or(NONE),
        None => NONE,
    };
    if !d.move_to(id, to, before) {
        return Err("A layer cannot go inside itself.".into());
    }
    Ok("Moved.".into())
}
pub fn new_page(desk: &mut dyn Desk, a: &Args) -> Result<String, String> {
    let n = desk.doc_mut().add_page(a.text("name")?);
    desk.open_page(n);
    Ok(format!("Page {:?} is open and empty.", a.text("name")?))
}
/// `change_page`: its name, its place, a copy of it, or gone with all it holds.
pub fn change_page(desk: &mut dyn Desk, a: &Args) -> Result<String, String> {
    let said = a.text("page")?;
    let d = desk.doc();
    let i = d.pages().iter().position(|p| !p.internal && (p.id == said || p.name == said)).ok_or_else(|| format!("There is no page {said}. list_pages has them."))?;
    let seen: Vec<usize> = (0..d.pages().len()).filter(|i| !d.pages()[*i].internal).collect();
    // The one on screen is known by what it holds: the places of the others change.
    let open = d.pages()[desk.page()].body;
    let was = d.pages()[i].name.clone();
    if a.yes("remove") {
        let at = seen.iter().position(|p| *p == i).filter(|_| seen.len() > 1).ok_or("A document keeps its last page.")?;
        let next = d.pages()[seen[if at + 1 < seen.len() { at + 1 } else { at - 1 }]].body;
        let mut all = d.pages().to_vec();
        let gone = all.remove(i);
        if gone.body == open {
            desk.open_page(d_place(desk.doc(), next))
        }
        let stay = if gone.body == open { next } else { open };
        desk.doc_mut().set_pages("Delete page", all);
        let to = d_place(desk.doc(), stay);
        desk.open_page(to);
        return Ok(format!("Page {was:?} is deleted, with what it held."));
    }
    let mut i = i;
    let mut open = open;
    let name = a.text_or("name").trim().to_string();
    if a.yes("copy") {
        let d = desk.doc_mut();
        let from = d.pages()[i].clone();
        let body = d.copy(from.body);
        let boards: Vec<(Id, Id)> = d.layers(from.body).zip(d.layers(body)).collect();
        for (old, new) in boards {
            let (x, y) = d.place(old);
            d.set_place(new, x, y)
        }
        kalka_notes::about::copy_arrows(d, from.body, body);
        let last = d.add_page(&if name.is_empty() { format!("{} copy", from.name) } else { name.clone() });
        let mut all = d.pages().to_vec();
        let mut new = all.remove(last);
        (new.body, new.head) = (body, from.head);
        all.insert(i + 1, new);
        d.set_pages("Duplicate page", all);
        (i, open) = (i + 1, body)
    } else if name.is_empty() && a.number("index").is_none() {
        return Err("Say what to change: name, index, copy or remove.".into());
    }
    let d = desk.doc_mut();
    let mut all = d.pages().to_vec();
    if !name.is_empty() {
        all[i].name.clone_from(&name)
    }
    if let Some(to) = a.number("index") {
        let to = seen.get(to.max(0.0) as usize).copied().unwrap_or(all.len() - 1);
        let p = all.remove(i);
        all.insert(to.min(all.len()), p)
    }
    d.set_pages("Change page", all);
    let to = d_place(desk.doc(), open);
    desk.open_page(to);
    Ok(crate::read::pages(desk))
}
fn d_place(d: &Doc, body: Id) -> usize {
    d.pages().iter().position(|p| p.body == body).unwrap_or(0)
}

