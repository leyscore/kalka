// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers as HTML with CSS, or with Tailwind utilities: a page that opens by itself, or a fragment to
//! paste in another. The document is HTML already, so its elements, attributes, classes and rules are
//! written as they are; what each layer has in its own `style` becomes a class named after it.
use crate::links::Links;
use crate::look::{Look, Paper};
use crate::markup::*;
use crate::sheet::{self, Asks, Item, Seen, pad, rule};
use crate::tailwind::{PREFLIGHT, Utility, utilities_of};
use crate::tree::{self, Node, Say, Tag};
use crate::{Options, Root, around};
use kalka_doc::{Id, Kind, decls, is_void, name};
use kalka_proto::keys::Moves;
use kalka_proto::pieces::{self, By, Pieces};
use kalka_style::value::{self, to_px};
use std::collections::{HashMap, HashSet};

/// What a page that is only the design starts from: tags with a look of their own lose what the canvas
/// does not draw, their margins, their bullets, a button's box.
pub(crate) const RESET: &str = "*, *::before, *::after {
  box-sizing: border-box;
}
body {
  margin: 0;
  font-family: Inter, system-ui, sans-serif;
}
[hidden] {
  display: none !important;
}
:where(h1, h2, h3, h4, h5, h6, p, ul, ol, li, dl, dd, figure, blockquote, pre, fieldset, legend) {
  margin: 0;
  padding: 0;
}
:where(ul, ol) {
  list-style: none;
}
:where(a) {
  color: inherit;
  text-decoration: none;
}
:where(button, input, select, textarea) {
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  color: inherit;
  appearance: none;
}
:where(img, video) {
  display: block;
}
";

/// The box several exported layers sit in, each where it is on the canvas.
const STAGE: &str = "kalka-canvas";

/// What says that an element holds a word or a letter that moves by itself.
pub(crate) const PIECE: &str = "data-piece";

struct Writer<'a, 'p> {
    p: &'a Paper<'p>,
    roots: &'a [Root],
    links: Links<'p>,
    marks: bool,
    out: String,
    tailwind: bool,
    /// The utilities used, each once.
    used: Vec<Utility>,
    seen: HashSet<String>,
    /// The class each own style became.
    names: HashMap<Dress, String>,
    /// Rules stronger than a class, what they ask for last and what they say: an element one can match keeps
    /// a `style` that says something else, which wins over them as it does on the canvas.
    strong: Vec<(Asks, String)>,
    /// The classes the rules that stay ask for.
    asked: HashSet<String>,
    all_inline: bool,
    /// The tags they ask for.
    tags: HashSet<String>,
    web: Option<&'a Web>,
    /// The layers that `@scope` rules are about, by what those call them, and the name they have here.
    scopes: HashMap<String, String>,
}

/// What pages of a web site have more than a picture of them has.
#[derive(Default)]
pub(crate) struct Web {
    /// How each layer looks in windows no wider than so many pixels, from the widest: the layer it is there.
    pub narrow: HashMap<Id, Vec<(u32, Id)>>,
    /// Where layers lead when they are clicked.
    pub links: HashMap<Id, String>,
    /// The artboards that are the same page at another width.
    pub others: Vec<Root>,
    /// Artboards that take the width of the window. The others keep theirs, in its middle.
    pub fluid: HashSet<Id>,
    /// Those that would hide some of what they hold in a window narrower than they are.
    pub rigid: HashSet<Id>,
    /// Those of a phone or a tablet that would come apart in a wider window: they stay as wide as they were drawn, in
    /// its middle.
    pub held: HashSet<Id>,
    /// What layers say of what they do: `role="switch"`.
    pub attrs: HashMap<Id, Vec<(String, String)>>,
    /// How each layer looks in the states of the control it is in: whether that is on or off, a selector with `&` for
    /// the layer, and the layer it is there.
    pub states: HashMap<Id, Vec<(Option<bool>, String, Id)>>,
    /// Layers that hold others when their control is on and when it is off, or in another variant: what `data-when` says
    /// of theirs, and of those of the others.
    pub swaps: HashMap<Id, (String, Vec<(String, Id)>)>,
    /// Texts that are what someone types.
    pub fields: HashMap<Id, Field>,
    /// The layers drawn for states, that are not of the page.
    pub drawn: Vec<Id>,
    /// Controls that answer nothing.
    pub off: HashSet<Id>,
    /// Frames that open over the pages.
    pub windows: HashSet<Id>,
    /// Rules that come last.
    pub more: String,
    /// The modes a layer may be put in, that none is in yet: an attribute and what it says.
    pub modes: Vec<(&'static str, String)>,
    /// Whether something needs the script, and whether an interaction does.
    pub works: bool,
    pub plays: bool,
}
pub(crate) struct Field {
    /// It takes several lines.
    pub lines: bool,
    pub number: bool,
    pub value: String,
    pub hint: String,
    pub name: String,
    pub off: bool,
}
/// What is written of what a layer holds.
pub(crate) fn shown_kids(d: &kalka_doc::Doc, id: Id) -> Vec<Id> {
    d.children(id).filter(|c| d.node(*c).attr(name::HIDDEN).is_none() && !d.is_source(*c) && !(d.node(*c).kind() == Kind::Text && d.node(*c).text().trim().is_empty() && d.node(*c).text().contains('\n'))).collect()
}
/// Artboards as the bodies of pages, what they all share beside them.
pub(crate) struct Pages {
    pub bodies: Vec<Node>,
    pub css: String,
    pub fonts: String,
    /// The families the pages ask for and the document has no file of.
    pub absent: Vec<String>,
    pub head: Vec<String>,
    pub files: Vec<crate::File>,
}

pub(crate) fn write(p: &Paper, roots: &[Root], o: &Options, tailwind: bool, page_file: &str, page_head: &str, title: &str) -> (String, Vec<crate::File>) {
    let d = p.doc;
    let (mut w, rules) = Writer::new(p, roots, Links::new(p.read, &crate::safe_name(&o.name), o.embed, page_file), tailwind, None);
    w.marks = o.marks;
    // What a condition says comes after what it changes.
    let (groups, mut rules): (Vec<Item>, Vec<Item>) = if tailwind { rules.into_iter().partition(|i| matches!(i, Item::Group { head, .. } if !head.starts_with("@layer"))) } else { (vec![], rules) };
    let own = if tailwind { vec![] } else { w.name_styles() };

    let mut level = if o.fragment { 0 } else { 2 };
    let stage = roots.len() > 1;
    if stage {
        pad(&mut w.out, level);
        w.out.push_str(&format!("<div class=\"{STAGE}\">\n"));
        level += 1
    }
    for r in roots {
        pad(&mut w.out, level);
        let n = w.node(r.id);
        tree::write(&n, level, false, &mut tree::Html, &mut w.out);
        w.out.push('\n')
    }
    if stage {
        pad(&mut w.out, level - 1);
        w.out.push_str("</div>\n");
        let b = around(roots);
        rules.push(rule(format!(".{STAGE}"), &[("position".into(), "relative".into()), ("width".into(), to_px(b[2])), ("height".into(), to_px(b[3]))]))
    }
    rules.extend(own);
    for u in std::mem::take(&mut w.used) {
        rules.push(rule(format!(".{}", escape_class(&u.name)), &u.css))
    }
    rules.extend(groups);
    // Attributes and own sheets ask for variables too.
    let mut asked = w.out.clone();
    roots.iter().for_each(|r| asked.push_str(&sheet::text(&p.root_look(r).0)));
    sheet::prune(&mut rules, &asked);
    let mut css = String::new();
    sheet::write(&rules, 0, &mut css);
    let from = w.links.base.clone();
    let css = w.links.css(&css, &from, "images");

    let faces = w.links.font_faces(&p.sheet, &format!("{RESET}{css}{}", w.out));
    if o.fragment {
        let body = w.out.trim_end();
        let style = if faces.is_empty() && css.is_empty() { String::new() } else { format!("<style>\n{}</style>\n", closed(&format!("{faces}{css}"))) };
        return (format!("{style}{body}\n"), w.links.files);
    }
    let css = format!("{faces}{}{css}", if tailwind { PREFLIGHT } else { RESET });
    let mut out = String::from("<!doctype html>\n<html>\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n    <title>");
    escape_text(&mut out, &if roots.len() == 1 { d.layer_name(roots[0].id) } else { title.into() });
    out.push_str("</title>\n");
    if o.embed {
        out.push_str(&format!("    <style>\n{}    </style>\n", closed(&css)))
    } else {
        // The sheet is beside the files it names, so its addresses start from there.
        let folder = w.links.folder.clone();
        let path = format!("{folder}/kalka.css");
        w.links.files.insert(0, crate::File { path: path.clone(), bytes: css.replace(&format!("url('{}/", crate::links::escape_url(&folder)), "url('").into_bytes() });
        out.push_str(&format!("    <link rel=\"stylesheet\" href=\"{}\">\n", crate::links::escape_url(&path)))
    }
    for l in w.head(page_head) {
        out.push_str(&format!("    {l}\n"))
    }
    out.push_str("  </head>\n  <body>\n");
    out.push_str(&w.out);
    out.push_str("  </body>\n</html>\n");
    (out, w.links.files)
}

/// Artboards as the pages of a site: they share one sheet, and name their files from its root.
pub(crate) fn pages(p: &Paper, roots: &[Root], web: &Web, page_file: &str, page_head: &str) -> Pages {
    let mut links = Links::new(p.read, "", false, page_file);
    links.folder.clear();
    // Rules that only a phone's version uses are kept too.
    let all: Vec<Root> = roots.iter().chain(&web.others).copied().collect();
    let drawn = web.drawn.iter().map(|id| Root { id: *id, rect: [0.0; 4] });
    let read: Vec<Root> = all.iter().copied().chain(drawn).collect();
    let (mut w, mut rules) = Writer::new(p, &read, links, false, Some(web));
    w.roots = roots;
    let own = w.name_styles();
    let mut bodies: Vec<Node> = roots.iter().map(|r| w.node(r.id)).collect();
    rules.extend(own);
    // What is around a page in a window larger than it.
    let mut grounds = HashSet::new();
    for (r, n) in roots.iter().zip(&bodies).filter(|x| !web.windows.contains(&x.0.id)) {
        let look = p.root_look(r);
        let c = [look.get("background-color"), look.get("background")].into_iter().find(|v| !v.is_empty()).unwrap_or("");
        let class = if let Node::Tag(t) = n { t.get("class").and_then(|c| c.is().split_ascii_whitespace().last()) } else { None };
        if let Some(class) = class.filter(|_| !c.is_empty() && !c.contains("url(") && !c.contains("gradient") && grounds.insert(class_and(n, c))) {
            rules.push(rule(format!("body:has(.{})", escape_class(class)), &[("background".into(), c.into())]))
        }
    }
    let mut asked = String::new();
    bodies.iter().for_each(|b| tree::write(b, 0, false, &mut tree::Html, &mut asked));
    all.iter().for_each(|r| asked.push_str(&sheet::text(&p.root_look(r).0)));
    sheet::prune(&mut rules, &asked);
    let mut css = String::new();
    sheet::write(&rules, 0, &mut css);
    let from = w.links.base.clone();
    css.push_str(&web.more);
    let mut css = w.links.css(&css, &from, "images");
    let brought = w.links.font_faces(&p.sheet, &format!("{RESET}{css}{asked}"));
    let head = w.head(page_head);
    let plain = all.iter().any(|r| has_plain_text(p, r));
    let fonts = crate::fonts::complete(brought, &mut css, &mut bodies, &head.concat(), plain);
    let mut files = w.links.files;
    files.extend(fonts.files);
    files.iter_mut().for_each(|f| f.path = f.path.trim_start_matches('/').into());
    Pages { bodies, css: format!("{RESET}{css}"), fonts: fonts.css, absent: fonts.absent, head, files }
}
/// Whether some text is drawn with the font of the pages, as nobody chose one.
fn has_plain_text(p: &Paper, r: &Root) -> bool {
    if !p.root_look(r).get("font-family").is_empty() {
        return false;
    }
    let d = p.doc;
    d.walk(r.id).any(|i| d.node(i).kind() == Kind::Text && !d.node(i).text().trim().is_empty() && !d.up(i).skip(1).take_while(|u| *u != r.id).any(|u| !p.look(u).get("font-family").is_empty()))
}
fn class_and(n: &Node, c: &str) -> String {
    let Node::Tag(t) = n else { return String::new() };
    format!("{} {c}", t.get("class").map_or("", |c| c.is()))
}

/// Whether two properties set the same thing, one maybe as part of the other.
fn meet(a: &str, b: &str) -> bool {
    let part = |a: &str, b: &str| a.strip_prefix(b).is_some_and(|r| r.starts_with('-')) && !b.starts_with("--");
    a == b || part(a, b) || part(b, a) || matches!((a, b), ("font", "line-height") | ("line-height", "font")) || a == "all"
}

/// CSS that a `<style>` can hold.
fn closed(css: &str) -> String {
    css.replace("</", "<\\/")
}

/// What the rules of an `@scope` go by in the document: the id of a layer, or the page it was read from. No file has
/// either, so those a rule names say [`SCOPE`] instead.
const MARKS: [&str; 2] = ["data-kalka-id", "data-kalka-web"];
const SCOPE: &str = "data-scope";

/// A `<style>` with the layers its rules go by called what `name` says: it is given
/// `data-kalka-id=k:1`.
fn named_scopes(markup: &str, name: &mut dyn FnMut(&str) -> Option<String>) -> String {
    if !markup.starts_with("<style") || !MARKS.iter().any(|m| markup.contains(m)) {
        return markup.into();
    }
    let mut out = String::with_capacity(markup.len());
    let mut at = 0;
    while let Some(from) = MARKS.iter().filter_map(|m| markup[at..].find(&format!("[{m}="))).min().map(|i| at + i) {
        let Some(end) = markup[from..].find(']').map(|i| from + i) else { break };
        let said = markup[from + 1..end].replace(['"', '\''], "");
        out.push_str(&markup[at..from]);
        match name(&said) {
            Some(n) => out.push_str(&format!("[{SCOPE}=\"{n}\"]")),
            None => out.push_str(&markup[from..=end]),
        }
        at = end + 1
    }
    out + &markup[at..]
}
/// The names of the layers that rules go by. Those with the same rules share one, so that what repeats is still the
/// same thing several times.
fn scopes_of(p: &Paper, roots: &[Root]) -> HashMap<String, String> {
    let mut rules: Vec<(String, String)> = vec![];
    for r in roots {
        for id in p.doc.walk(r.id).filter(|i| p.doc.node(*i).kind() == Kind::Raw) {
            let mut here: Vec<String> = vec![];
            let plain = named_scopes(p.doc.node(id).text(), &mut |mark| {
                here.push(mark.into());
                Some(String::new())
            });
            here.sort();
            here.dedup();
            for mark in here {
                match rules.iter_mut().find(|x| x.0 == mark) {
                    Some(x) if !x.1.contains(&plain) => x.1.push_str(&plain),
                    Some(_) => {}
                    None => rules.push((mark, plain.clone())),
                }
            }
        }
    }
    let mut out: HashMap<String, String> = HashMap::new();
    let mut names: Vec<(String, String)> = vec![];
    for (mark, css) in rules {
        let known = names.iter().find(|n| n.1 == css).map(|n| n.0.clone());
        let name = known.unwrap_or_else(|| {
            let layer = mark.split_once('=').and_then(|(m, v)| if m == MARKS[0] { p.doc.by_kalka_id(v) } else { None });
            let layer = layer.filter(|l| !is_its_words(p.doc, *l, p.doc.attr(*l, name::KALKA_NAME)));
            let base = Some(slug(layer.map_or("", |l| p.doc.attr(l, name::KALKA_NAME).trim()))).filter(|s| !s.is_empty() && s.len() <= 32).unwrap_or("part".into());
            let name = (1..).map(|n| if n == 1 { base.clone() } else { format!("{base}-{n}") }).find(|n| !names.iter().any(|x| x.0 == *n)).unwrap_or(base);
            names.push((name.clone(), css));
            name
        });
        out.insert(mark, name);
    }
    out
}

/// What the layers say of how they move by themselves: their animations and the classes of their effects.
fn moving(p: &Paper, roots: &[Root]) -> String {
    let mut out = String::new();
    sheet::write(&p.sheet, 0, &mut out);
    for r in roots {
        walk(p, r.id, &mut |id| {
            for s in [p.doc.style(id, "animation"), p.doc.attr(id, name::CLASS)] {
                if s.contains("kalka-") {
                    out.push_str(s);
                    out.push('\n')
                }
            }
        })
    }
    out
}
fn seen_of(p: &Paper, roots: &[Root]) -> Seen {
    let mut s = Seen::default();
    let add = &mut |s: &mut Seen, id: Id| {
        let n = p.doc.node(id);
        if n.kind() != Kind::Element {
            return;
        }
        s.tags.insert(n.tag());
        for a in n.attrs() {
            match a.name {
                name::CLASS => s.classes.extend(a.value.split_ascii_whitespace().map(String::from)),
                name::ID => {
                    s.ids.insert(a.value.to_string());
                }
                _ => {}
            }
            if a.name.text().starts_with("data-") || a.value.len() < 80 {
                s.attrs.entry(a.name.text()).or_default().insert(a.value.to_string());
            }
        }
    };
    for r in roots {
        walk(p, r.id, &mut |id| add(&mut s, id));
        for (n, v) in modes_around(p, r.id) {
            if n == "class" {
                s.classes.insert(v);
            } else {
                s.attrs.entry(n).or_default().insert(v);
            }
        }
    }
    s
}

/// What a layer written alone has to say of the modes of variables around it: `data-theme="dark"`, a class.
fn modes_around(p: &Paper, id: Id) -> Vec<(&'static str, String)> {
    let (attrs, classes) = sheet::modes(&p.sheet);
    let mut out: Vec<(&'static str, String)> = vec![];
    if attrs.is_empty() && classes.is_empty() {
        return out;
    }
    let has = |out: &Vec<(&'static str, String)>, n: &str| out.iter().any(|o| o.0 == n) || p.doc.node(id).attrs().iter().any(|a| a.name.text() == n);
    for up in p.doc.up(id).skip(1) {
        for a in p.doc.node(up).attrs() {
            if a.name == name::CLASS {
                out.extend(a.value.split_ascii_whitespace().filter(|c| classes.contains(*c)).map(|c| ("class", c.to_string())))
            } else if attrs.contains(a.name.text()) && !has(&out, a.name.text()) {
                out.push((a.name.text(), a.value.to_string()))
            }
        }
    }
    out
}

impl<'a, 'p> Writer<'a, 'p> {
    /// A writer for `roots`, and the rules of the document's sheets they can use.
    fn new(p: &'a Paper<'p>, roots: &'a [Root], links: Links<'p>, tailwind: bool, web: Option<&'a Web>) -> (Writer<'a, 'p>, Vec<Item>) {
        // Tailwind says what plain classes say; every other rule stays a rule.
        let leave = |a: &Asks| tailwind && a.pseudo.is_empty() && a.only_class().is_some();
        let mut seen = seen_of(p, roots);
        for (n, v) in web.into_iter().flat_map(|w| &w.modes) {
            seen.attrs.entry(n).or_default().insert(v.clone());
        }
        let mut rules = sheet::kept(&p.sheet, &seen, &leave);
        rules.extend(sheet::read(&kalka_proto::motion::rules(&moving(p, roots))));
        let mut strong = vec![];
        let mut asked = HashSet::new();
        let mut tags = HashSet::new();
        sheet::each_rule(&rules, &mut |selector, body| {
            for s in value::list(selector) {
                let c = sheet::compounds(s);
                asked.extend(c.iter().flat_map(|a| a.classes.iter().cloned()));
                tags.extend(c.iter().map(|a| a.tag.clone()));
                let plain = c.len() == 1 && (c[0].pseudo.is_empty() && c[0].only_class().is_some() || c[0].classes.is_empty() && c[0].id.is_empty() && c[0].attrs.is_empty() && c[0].pseudo.is_empty());
                if !plain {
                    strong.extend(c.into_iter().last().map(|a| (a, body.to_string())))
                }
            }
        });
        let w = Writer {
            p,
            roots,
            links,
            marks: false,
            out: String::new(),
            tailwind,
            used: vec![],
            seen: HashSet::new(),
            names: HashMap::new(),
            strong,
            asked,
            all_inline: !tailwind && roots.iter().any(|r| has_own_sheet(p, r.id)),
            tags,
            web,
            scopes: if tailwind { HashMap::new() } else { scopes_of(p, roots) },
        };
        (w, rules)
    }
    fn root(&self, id: Id) -> Option<&Root> {
        self.roots.iter().chain(self.web.into_iter().flat_map(|w| &w.others)).find(|r| r.id == id)
    }

    /// What a layer needs beside its classes, as a `style` would say it.
    fn own_style(&self, id: Id) -> String {
        let Some(root) = self.root(id) else {
            let said = self.p.doc.attr(id, name::STYLE).trim().trim_end_matches(';');
            let mut own = Look::of(said);
            return if self.p.stand_in(id, &mut own) { sheet::text(&own.compact().0) } else { said.into() };
        };
        let all = self.p.root_look(root);
        // What its classes say already is not repeated; what they say of its place is undone.
        let said = self.p.classes_look(id, &mut vec![]);
        let mut own = Look(all.0.iter().filter(|d| said.get(&d.0) != d.1).cloned().collect());
        for (n, _) in &said.0 {
            if !all.has(n) {
                own.put(n, if n.starts_with("margin-") { "0" } else { "initial" })
            }
        }
        match self.web {
            Some(w) => {
                let tall = own.get("height").to_string();
                fit(&mut own, w, id);
                // What fills its height in parts needs one to be a part of: with only a least one, it would shrink.
                if own.has("min-height") && !own.has("height") && self.p.doc.layers(id).any(|c| ["height", "min-height"].iter().any(|n| self.p.look(c).get(n).ends_with('%'))) {
                    own.put("height", tall);
                    own.put("min-height", "fit-content")
                }
            }
            None => place_among(self.roots, root, &mut own),
        }
        sheet::text(&own.compact().0)
    }
    /// The lines of a page's head that a page made from it needs.
    fn head(&mut self, page_head: &str) -> Vec<String> {
        page_head.lines().filter(|l| !l.trim().is_empty() && !l.contains("fonts/fonts.css")).map(|l| self.links.raw(&format!(" {}", l.trim())).trim_start().into()).collect()
    }
    /// What a layer of a site says otherwise in narrower windows, and what a link has to say to look like it.
    fn dress(&self, id: Id) -> Dress {
        let mut css = self.own_style(id);
        let mut own = vec![];
        // Its words or letters move, one after the other, and not the whole.
        if let Some(p) = self.pieces(id) {
            let (moves, rest): (Vec<_>, Vec<_>) = Look::of(&css).0.into_iter().partition(|x| x.0 == "animation");
            let all = moves.last().map_or("", |x| &x.1);
            own.push((format!("& [{PIECE}][style]"), format!("animation: {}", pieces::late(all, p.step))));
            // Where people change its words, it is whole again.
            own.push((format!("&:not(:has([{PIECE}]))"), format!("animation: {all}")));
            css = sheet::text(&rest)
        }
        let Some(web) = self.web else { return Dress { css, narrow: vec![], states: own } };
        // Windows and states differ from what the layer itself says, not from what its tag makes us add.
        let plain = css.clone();
        if let Some(f) = web.fields.get(&id) {
            let more = [("width", "100%"), ("min-width", "0"), ("outline", "none")];
            let mut own = Look::of(&css);
            more.iter().chain(if f.lines { [("resize", "none"), ("field-sizing", "content")].iter() } else { [].iter() }).filter(|m| own.get(m.0).is_empty()).cloned().collect::<Vec<_>>().into_iter().for_each(|m| own.put(m.0, m.1));
            css = sheet::text(&own.compact().0)
        }
        if web.links.contains_key(&id) && self.may_be_a(id) && self.p.look(id).get("display").is_empty() {
            let more = match self.p.doc.node(id).tag() {
                "a" | "span" => "",
                "button" => "display: inline-block; text-align: center",
                _ => "display: block",
            };
            css = [more, css.as_str()].iter().filter(|s| !s.is_empty()).copied().collect::<Vec<_>>().join("; ")
        }
        let mut narrow = vec![];
        let mut last = Look::of(&plain);
        for (width, twin) in web.narrow.get(&id).into_iter().flatten() {
            let new = Look::of(&self.own_style(*twin));
            let mut own = Look(new.0.iter().filter(|x| last.get(&x.0) != x.1).cloned().collect());
            for (n, _) in last.0.iter().filter(|x| !new.has(&x.0)) {
                own.put(n, if n.starts_with("margin-") { "0" } else { "unset" })
            }
            if !own.0.is_empty() {
                narrow.push((*width, sheet::text(&own.compact().0)))
            }
            last = new
        }
        own.extend(self.states(id, &plain, web));
        Dress { css, narrow, states: own }
    }
    /// What a layer says otherwise in the states of its control. One state may hold while another does, such as the
    /// pointer over what is on: what any of them changes, each says.
    fn states(&self, id: Id, css: &str, web: &Web) -> Vec<(String, String)> {
        let Some(all) = web.states.get(&id) else { return vec![] };
        let base = Look::of(css);
        let looks: Vec<(Option<bool>, &str, Look)> = all.iter().map(|(flag, asks, twin)| (*flag, asks.as_str(), Look::of(&self.own_style(*twin)))).collect();
        let named: Vec<&String> = looks.iter().flat_map(|l| &l.2.0).chain(&base.0).map(|x| &x.0).collect();
        let differs = |l: &Look, n: &str| l.get(n) != base.get(n);
        let mut out = vec![];
        for (i, (flag, asks, look)) in looks.iter().enumerate() {
            let mut own = Look::of("");
            for n in &named {
                if differs(look, n) || looks[..i].iter().any(|b| b.0 == *flag && differs(&b.2, n)) {
                    let said = look.get(n);
                    own.put(n, if !said.is_empty() { said } else if n.starts_with("margin-") { "0" } else { "unset" })
                }
            }
            if !own.0.is_empty() {
                out.push((asks.to_string(), sheet::text(&own.compact().0)))
            }
        }
        out
    }
    /// How a text is cut, when its pieces move in turn. Utilities say nothing of what is in a layer: it moves whole.
    fn pieces(&self, id: Id) -> Option<Pieces> {
        let d = self.p.doc;
        pieces::read(d, id).filter(|_| !self.tailwind).and_then(|_| pieces::playing(d, id, &Moves::read(d, id, None)?)).filter(|_| pieces::tail(d, id) > 0 && !d.style(id, "animation").is_empty())
    }
    /// Whether a layer can become a link itself: no rule asks for its tag, which it would lose.
    fn may_be_a(&self, id: Id) -> bool {
        let tag = self.p.doc.node(id).tag();
        tag == "a" || matches!(tag, "div" | "span" | "p" | "button" | "section" | "article") && !self.tags.contains(tag)
    }

    /// Whether a rule stronger than a class may say something else than a layer's own style.
    fn is_contested(&self, id: Id, css: &str) -> bool {
        if self.all_inline {
            return true;
        }
        let n = self.p.doc.node(id);
        self.strong.iter().any(|(a, body)| {
            (a.tag.is_empty() || a.tag == "*" || a.tag == n.tag())
                && (a.id.is_empty() || self.p.doc.attr(id, name::ID) == a.id)
                && a.classes.iter().all(|c| self.p.doc.attr(id, name::CLASS).split_ascii_whitespace().any(|k| k == c))
                && a.attrs.iter().all(|(k, _)| n.attrs().iter().any(|x| x.name.text() == k))
                && (body.contains('{') || decls(body).any(|r| decls(css).any(|o| meet(r.0, o.0))))
        })
    }

    /// The part of what a layer wears that a class can say: all of it, unless a stronger rule says otherwise.
    fn class_for(&self, id: Id, d: Dress) -> Dress {
        if d.is_empty() || !self.is_contested(id, &d.css) {
            return d;
        }
        // The rest is in its `style`, which only this wins over.
        let strong = |css: String| decls(&css).map(|(n, v)| format!("{n}: {v} !important")).collect::<Vec<_>>().join("; ");
        Dress { css: String::new(), narrow: d.narrow.into_iter().map(|(w, css)| (w, strong(css))).collect(), states: d.states.into_iter().map(|(a, css)| (a, strong(css))).collect() }
    }

    /// Gives each own style a class: after its layer when one has it, after what it does when several do.
    fn name_styles(&mut self) -> Vec<Item> {
        let mut found: Vec<(Dress, Id, usize)> = vec![];
        let mut at: HashMap<Dress, usize> = HashMap::new();
        // What a control holds in its other state is written too.
        let mut others: Vec<Id> = self.web.iter().flat_map(|w| w.swaps.values().flat_map(|s| s.1.iter().map(|x| x.1))).collect();
        others.sort_unstable();
        for r in self.roots.iter().map(|r| r.id).chain(others) {
            walk(self.p, r, &mut |id| {
                if self.p.doc.node(id).kind() != Kind::Element || self.p.is_in_svg(id) {
                    return;
                }
                let css = self.class_for(id, self.dress(id));
                if css.is_empty() {
                    return;
                }
                match at.get(&css) {
                    Some(i) => found[*i].2 += 1,
                    None => {
                        at.insert(css.clone(), found.len());
                        found.push((css, id, 1))
                    }
                }
            })
        }
        let has_pieces = found.iter().any(|f| f.0.states.iter().any(|s| s.0.contains(PIECE)));
        let mut taken: HashMap<String, u32> = HashMap::from([(STAGE.into(), 1)]);
        let free = |base: String, taken: &mut HashMap<String, u32>| loop {
            let n = taken.entry(base.clone()).or_insert(0);
            *n += 1;
            let name = if *n == 1 { base.clone() } else { format!("{base}-{n}") };
            if !self.p.knows_class(&name) && (*n == 1 || !taken.contains_key(&name)) {
                taken.entry(name.clone()).or_insert(1);
                return name;
            }
        };
        let mut rules = vec![];
        let mut states = vec![];
        let mut narrow: std::collections::BTreeMap<std::cmp::Reverse<u32>, Vec<Item>> = Default::default();
        for (css, id, count) in found {
            let mut base = if count > 1 { self.role(id, &css.css) } else { slug(&self.p.doc.layer_name(id)) };
            if count > 1 && self.web.is_some() && self.root(id).is_some() {
                base = "page".into()
            }
            if count == 1 && self.web.is_some() && self.is_named_by_words(id) && base.len() > 24 {
                base = self.place_of(id)
            }
            if base.is_empty() {
                base = slug(self.p.doc.node(id).tag())
            }
            // A box with no name is called after how it lays out.
            if base == "div" && self.web.is_some() {
                base = self.role(id, &css.css)
            }
            let name = free(base, &mut taken);
            if !css.css.is_empty() {
                rules.push(Item::Rule { selector: format!(".{name}"), body: css.css.clone() })
            }
            states.extend(css.states.iter().map(|(asks, css)| Item::Rule { selector: asks.replace('&', &format!(".{name}")), body: css.clone() }));
            for (width, css) in &css.narrow {
                narrow.entry(std::cmp::Reverse(*width)).or_default().push(Item::Rule { selector: format!(".{name}"), body: css.clone() })
            }
            self.names.insert(css, name);
        }
        if has_pieces {
            rules.push(Item::Rule { selector: format!("[{PIECE}]"), body: "display: inline-block; text-indent: 0; text-decoration: inherit; white-space: nowrap".into() })
        }
        rules.extend(states);
        // The narrowest last, for it to win over the others.
        rules.extend(narrow.into_iter().map(|(w, items)| Item::Group { head: format!("@media (max-width: {}px)", w.0), items }));
        rules
    }
    /// Whether a layer has no name but the words it holds.
    fn is_named_by_words(&self, id: Id) -> bool {
        self.p.doc.is_text_layer(id) && self.p.doc.attr(id, name::KALKA_NAME).trim().is_empty()
    }
    /// A long text by where it is and what it is there: `aside-text`, `hero-title`.
    fn place_of(&self, id: Id) -> String {
        let d = self.p.doc;
        let what = match d.node(id).tag() {
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => "title",
            "a" => "link",
            "button" => "button",
            "label" => "label",
            _ => "text",
        };
        let around = d.up(id).skip(1).take_while(|u| self.root(*u).is_none()).map(|u| slug(d.attr(u, name::KALKA_NAME))).find(|n| !n.is_empty() && n.len() <= 24 && !matches!(n.as_str(), "frame" | "group"));
        around.map_or(what.into(), |a| format!("{a}-{what}"))
    }
    /// What a style several layers share is for: `text-14-600`, `row`, `column`, or its tag.
    fn role(&self, id: Id, css: &str) -> String {
        let of = |n: &str| decls(css).filter(|d| d.0 == n).last().map_or("", |d| d.1);
        if self.p.doc.is_text_layer(id) {
            let mut out = String::from("text");
            for v in [of("font-size").trim_end_matches("px"), of("font-weight")] {
                let v = slug(&format!("a{v}"));
                if v.len() > 1 {
                    out.push('-');
                    out.push_str(&v[1..])
                }
            }
            return out;
        }
        match of("display") {
            d if d.ends_with("flex") => if of("flex-direction").starts_with("column") { "column" } else { "row" }.into(),
            d if d.ends_with("grid") => "grid".into(),
            _ => match self.p.doc.node(id).tag() {
                "div" => "box".into(),
                t => slug(t),
            },
        }
    }

    /// A layer as markup.
    fn node(&mut self, id: Id) -> Node {
        let d = self.p.doc;
        let n = d.node(id);
        match n.kind() {
            Kind::Text => return Node::Text(n.text().into()),
            // Read with the document's own sheets: its rules would win over every utility.
            Kind::Raw if self.tailwind && n.text().starts_with("<style") => return Node::Raw(String::new()),
            Kind::Raw => return Node::Raw(named_scopes(&self.links.raw(n.text()), &mut |mark| self.scopes.get(mark).cloned())),
            _ => {}
        }
        let drawn = self.p.is_in_svg(id);
        let tag = if drawn { svg_tag(n.tag()) } else { n.tag() };
        let mut attrs = vec![];
        let mut class = d.attr(id, name::CLASS).trim().to_string();
        let mut style = String::new();
        if drawn {
            style = d.attr(id, name::STYLE).into()
        } else if self.tailwind {
            // `.btn:hover` still needs `btn`, which the utilities stand for otherwise.
            let mut names: Vec<String> = class.split_ascii_whitespace().filter(|c| self.asked.contains(*c) && self.p.knows_class(c)).map(String::from).collect();
            for mut u in utilities_of(self.p, id, self.roots, false) {
                if u.name.contains("url(") {
                    let from = self.links.base.clone();
                    if self.links.embed || u.name.contains("data:") {
                        // A whole picture is no class.
                        style = sheet::text(&u.css);
                        continue;
                    }
                    u.name = self.links.css(&u.name, &from, "images")
                }
                if !u.css.is_empty() && self.seen.insert(u.name.clone()) {
                    self.used.push(u.clone())
                }
                names.push(u.name)
            }
            class = names.join(" ");
            let css = self.own_style(id);
            if self.is_contested(id, &css) {
                style = css
            }
        } else {
            let all = self.dress(id);
            let css = all.css.clone();
            let named = self.class_for(id, all);
            if named.css.is_empty() {
                style = css
            }
            if let Some(own) = self.names.get(&named) {
                if !class.is_empty() {
                    class.push(' ')
                }
                class.push_str(own)
            }
        }
        if !style.is_empty() {
            let from = self.links.base.clone();
            style = self.links.css(&style, &from, "images")
        }
        let modes = if self.root(id).is_some() { modes_around(self.p, id) } else { vec![] };
        for (_, v) in modes.iter().filter(|m| m.0 == "class") {
            class = format!("{class} {v}").trim().into()
        }
        let mut attr = |n: &str, v: String| attrs.push((n.to_string(), Say::Is(v)));
        if self.marks && !id_of(self.p, id).is_empty() {
            attr("data-kalka-node-id", id_of(self.p, id).into())
        }
        if let Some(s) = MARKS.iter().find_map(|m| self.scopes.get(&format!("{m}={}", self.p.doc.scope_mark(id).filter(|_| *m == MARKS[0]).or(n.attrs().iter().find(|a| a.name.text() == *m).map(|a| &*a.value))?))) {
            attr(SCOPE, s.clone())
        }
        if !class.is_empty() {
            attr("class", class)
        }
        for a in n.attrs() {
            if is_ours(a.name.text()) || a.name == name::CLASS || a.name == name::STYLE {
                continue;
            }
            attr(plain_name(a.name.text()), self.links.attr(n.tag(), a.name.text(), &a.value))
        }
        for (n, v) in modes.into_iter().filter(|m| m.0 != "class") {
            attr(n, v)
        }
        if !style.is_empty() {
            attr("style", style)
        }
        for (n, v) in self.web.and_then(|w| w.attrs.get(&id)).into_iter().flatten() {
            match attrs.iter_mut().find(|a| a.0 == *n) {
                Some(a) => a.1 = Say::Is(v.clone()),
                None => attrs.push((n.clone(), Say::Is(v.clone()))),
            }
        }
        if let Some(f) = self.web.and_then(|w| w.fields.get(&id)) {
            return Node::Tag(typed(id, f, attrs));
        }
        let mut kids: Vec<Node> = if is_void(tag) { vec![] } else { d.children(id).filter(|c| !self.p.is_left_out(*c)).map(|c| self.node(c)).collect() };
        if let Some(p) = self.pieces(id) {
            kids = cut(kids, p.by, &mut 0)
        }
        if let Some((now, others)) = self.web.and_then(|w| w.swaps.get(&id)) {
            kids = kids.into_iter().filter_map(|k| when(k, now)).collect();
            for (other, twin) in others {
                let more: Vec<Node> = shown_kids(d, *twin).into_iter().map(|c| self.node(c)).collect();
                kids.extend(more.into_iter().filter_map(|k| when(k, other)))
            }
        }
        let made = Tag { layer: id, tag: tag.into(), attrs, kids, lines: breaks_lines(self.p, id) };
        match self.web.and_then(|w| w.links.get(&id)) {
            Some(to) => self.linked(made, to),
            None => Node::Tag(made),
        }
    }
    /// A layer that leads somewhere: a link itself where it can be, else with one around it or in it.
    fn linked(&self, mut t: Tag, to: &str) -> Node {
        let link = |layer, kids, lines| Tag { layer, tag: "a".into(), attrs: vec![("href".into(), to.into()), ("style".into(), "display: contents".into())], kids, lines };
        if self.may_be_a(t.layer) {
            t.tag = "a".into();
            t.attrs.retain(|a| !matches!(a.0.as_str(), "type" | "role" | "target" | "disabled"));
            t.set("href", to);
            return Node::Tag(t);
        }
        if t.kids.is_empty() || t.tag == "svg" {
            return Node::Tag(link(t.layer, vec![Node::Tag(t)], false));
        }
        t.kids = vec![Node::Tag(link(t.layer, std::mem::take(&mut t.kids), t.lines))];
        Node::Tag(t)
    }
}

/// A text someone types, as the field it is in a page.
fn typed(layer: Id, f: &Field, mut attrs: Vec<(String, Say)>) -> Tag {
    let mut say = |n: &str, v: &str| attrs.push((n.into(), v.into()));
    // The sheet asks whether it shows.
    say("placeholder", if f.hint.is_empty() { " " } else { &f.hint });
    say("aria-label", if f.hint.is_empty() { &f.name } else { &f.hint });
    if f.number {
        say("inputmode", "decimal")
    }
    if f.off {
        say("disabled", "")
    }
    if f.lines {
        let kids = if f.value.is_empty() { vec![] } else { vec![Node::Text(f.value.as_str().into())] };
        return Tag { layer, tag: "textarea".into(), attrs, kids, lines: false };
    }
    say("value", &f.value);
    attrs.insert(0, ("type".into(), "text".into()));
    Tag { layer, tag: "input".into(), attrs, kids: vec![], lines: false }
}
/// The words or the letters of a text, each in an element with its number.
fn cut(kids: Vec<Node>, by: By, n: &mut usize) -> Vec<Node> {
    let piece = |attrs: Vec<(String, Say)>, kids| Node::Tag(Tag { layer: 0, tag: "span".into(), attrs: [(PIECE.to_string(), "".into())].into_iter().chain(attrs).collect(), kids, lines: false });
    let one = |s: &str, n: &mut usize| {
        *n += 1;
        piece(vec![("style".into(), format!("--n: {}", *n - 1).as_str().into())], vec![Node::Text(s.into())])
    };
    let mut out = vec![];
    for k in kids {
        match k {
            Node::Text(Say::Is(s)) => {
                for word in s.split_inclusive(char::is_whitespace) {
                    let bare = word.trim_end();
                    match by {
                        _ if bare.is_empty() => {}
                        By::Word => out.push(one(bare, n)),
                        By::Letter => out.push(piece(vec![], pieces::letters(bare).map(|l| one(l, n)).collect())),
                    }
                    if bare.len() < word.len() {
                        out.push(Node::Text(word[bare.len()..].into()))
                    }
                }
            }
            Node::Tag(mut t) => {
                let kids = std::mem::take(&mut t.kids);
                t.kids = cut(kids, by, n);
                out.push(Node::Tag(t))
            }
            k => out.push(k),
        }
    }
    out
}
/// What is only there in one state of its control.
fn when(n: Node, state: &str) -> Option<Node> {
    match n {
        Node::Tag(mut t) => {
            t.set("data-when", state);
            Some(Node::Tag(t))
        }
        Node::Text(Say::Is(s)) if s.trim().is_empty() => None,
        n => Some(Node::Tag(Tag { layer: 0, tag: "span".into(), attrs: vec![("data-when".into(), state.into())], kids: vec![n], lines: false })),
    }
}

/// What a layer wears: its own style, what changes in windows no wider than so many pixels, and in the states of its
/// control, each with what the sheet asks for.
#[derive(Clone, PartialEq, Eq, Hash, Default)]
struct Dress {
    css: String,
    narrow: Vec<(u32, String)>,
    states: Vec<(String, String)>,
}
impl Dress {
    fn is_empty(&self) -> bool {
        self.css.is_empty() && self.narrow.is_empty() && self.states.is_empty()
    }
}

/// An artboard as the body of a page: as wide as the window, or in the middle of it.
fn fit(own: &mut Look, w: &Web, id: Id) {
    if w.windows.contains(&id) {
        return own.put("max-width", "100%");
    }
    let wide = own.get("width").to_string();
    if w.fluid.contains(&id) {
        own.put("width", "100%");
        let tall = own.take("height");
        if value::px(&tall).is_some() {
            own.put("min-height", tall)
        }
        if w.held.contains(&id) && value::px(&wide).is_some() {
            own.put("max-width", wide.clone());
            own.put("margin-left", "auto");
            own.put("margin-right", "auto")
        }
        if w.rigid.contains(&id) && value::px(&wide).is_some() {
            own.put("min-width", wide)
        }
    } else {
        own.put("margin-left", "auto");
        own.put("margin-right", "auto")
    }
    // A box that hides what is over its edge keeps what should stay in sight as the page scrolls.
    for n in ["overflow", "overflow-x", "overflow-y"] {
        if own.get(n) == "hidden" {
            own.put(n, "clip")
        }
    }
}

/// Puts one of several exported layers where it is among them.
pub(crate) fn place_among(roots: &[Root], root: &Root, look: &mut Look) {
    if roots.len() > 1 {
        let b = around(roots);
        look.put("position", "absolute");
        look.put("left", to_px(root.rect[0] - b[0]));
        look.put("top", to_px(root.rect[1] - b[1]))
    }
}
