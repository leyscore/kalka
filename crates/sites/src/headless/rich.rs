// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The formatted texts of the headless tools: a tree of paragraphs in JSON, each tool with its own, and HTML for whoever
//! edits it here. What HTML has no word for, a component put among the words, an entry they show, keeps its place in it
//! as an empty element with a number, and comes back as it was; so does each paragraph nobody touched.
use crate::one_line;
use crate::tree::{DEEP, Tree};
use serde_json::{Map, Value as Json, json};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dialect {
    Storyblok,
    Contentful,
    Sanity,
    /// The rich content of Wix, which it calls Ricos.
    Wix,
    /// HTML as it is, for tools that keep just that.
    Html,
}
/// What stands for something kept, by its number.
const KEPT: &str = "data-kalka-kept";

#[derive(Clone, Debug, PartialEq)]
enum Block {
    /// A paragraph at 0, a title from 1 to 6.
    Words(u8, Vec<Run>),
    Quote(Vec<Block>),
    Code(String),
    List(bool, Vec<Vec<Block>>),
    Rule,
    /// A picture that is seen here: where it is, what it shows, and as the tool says it, or nothing for a new one.
    Picture(String, String, Json),
    Kept(Json),
}
/// The picture a node of a tool is, when its address says itself.
fn pictured(d: Dialect, n: &Json) -> Option<Block> {
    let (src, alt) = match d {
        Dialect::Storyblok if n["type"] == "image" => (text(&n["attrs"]["src"]), text(&n["attrs"]["alt"])),
        Dialect::Wix if n["type"] == "IMAGE" => {
            let src = &n["imageData"]["image"]["src"];
            (src["url"].as_str().map(String::from).or_else(|| src["id"].as_str().filter(|i| !i.is_empty()).map(|i| format!("{WIX}{i}")))?, text(&n["imageData"]["altText"]))
        }
        _ => return None,
    };
    (!src.is_empty()).then(|| Block::Picture(src, alt, n.clone()))
}
const WIX: &str = "https://static.wixstatic.com/media/";
/// A picture as the tool says one: it is in its library by now, and its address says which.
fn picture_node(d: Dialect, src: &str, alt: &str, raw: &Json) -> Option<Json> {
    if !raw.is_null() {
        let mut n = raw.clone();
        let (at, name) = if d == Dialect::Wix { ("imageData", "altText") } else { ("attrs", "alt") };
        if text(&n[at][name]) != alt {
            n[at][name] = json!(alt)
        }
        return Some(n);
    }
    let clean = src.split(['?', '#']).next().unwrap_or_default();
    let path = clean.split_once("://").map_or(clean.trim_start_matches("//"), |x| x.1);
    let part = |n: usize| path.split('/').nth(n).filter(|p| !p.is_empty());
    Some(match d {
        Dialect::Storyblok => json!({ "type": "image", "attrs": { "src": src, "alt": alt } }),
        // `images.ctfassets.net/space/asset/…`
        Dialect::Contentful if path.split('/').next()?.ends_with("ctfassets.net") => json!({ "nodeType": "embedded-asset-block", "data": { "target": { "sys": { "type": "Link", "linkType": "Asset", "id": part(2)? } } }, "content": [] }),
        // `cdn.sanity.io/images/project/dataset/name-10x20.png`
        Dialect::Sanity if path.starts_with("cdn.sanity.io/images/") => {
            let (name, end) = part(4)?.rsplit_once('.')?;
            let mut n = json!({ "_type": "image", "asset": { "_type": "reference", "_ref": format!("image-{name}-{end}") } });
            if !alt.is_empty() {
                n["alt"] = json!(alt)
            }
            n
        }
        Dialect::Wix if clean.starts_with(WIX) => json!({ "type": "IMAGE", "nodes": [], "imageData": { "containerData": { "width": { "size": "CONTENT" }, "alignment": "CENTER" }, "image": { "src": { "id": part(2)? } }, "altText": alt } }),
        _ => return None,
    })
}
#[derive(Clone, Debug, Default, PartialEq)]
struct Run {
    text: String,
    marks: Vec<Mark>,
    link: Option<Link>,
    /// It is no words but something put among them.
    kept: Option<Json>,
}
#[derive(Clone, Debug, PartialEq)]
enum Mark {
    /// By the element that says it.
    Tag(&'static str),
    Kept(Json),
}
#[derive(Clone, Debug, PartialEq)]
struct Link {
    href: String,
    blank: bool,
    /// As the tool says it; nothing for a new one.
    raw: Json,
}

/// The element, then its name at Storyblok, at Contentful, at Sanity and at Wix, which has none for code in a line.
const MARKS: [(&str, [&str; 4]); 7] = [
    ("strong", ["bold", "bold", "strong", "BOLD"]),
    ("em", ["italic", "italic", "em", "ITALIC"]),
    ("u", ["underline", "underline", "underline", "UNDERLINE"]),
    ("s", ["strike", "strikethrough", "strike-through", "STRIKETHROUGH"]),
    ("code", ["code", "code", "code", ""]),
    ("sup", ["superscript", "superscript", "sup", "SUPERSCRIPT"]),
    ("sub", ["subscript", "subscript", "sub", "SUBSCRIPT"]),
];
fn tag_of(d: Dialect, name: &str) -> Option<&'static str> {
    MARKS.iter().find(|m| m.1[d as usize] == name).map(|m| m.0)
}
fn name_of(d: Dialect, tag: &str) -> &'static str {
    MARKS.iter().find(|m| m.0 == tag).map_or("", |m| m.1[d as usize])
}
fn all(v: &Json) -> &[Json] {
    v.as_array().map_or(&[], Vec::as_slice)
}
fn text(v: &Json) -> String {
    v.as_str().unwrap_or_default().into()
}

/// Its HTML.
pub fn html(d: Dialect, raw: &Json) -> String {
    if d == Dialect::Html {
        return text(raw);
    }
    let mut out = Out::default();
    out.blocks(&read(d, raw));
    out.html
}
/// Whether something in it has no word in HTML: a page that shows it is then no place to write it from.
pub fn keeps(d: Dialect, raw: &Json) -> bool {
    if d == Dialect::Html {
        return false;
    }
    let mut out = Out::default();
    out.blocks(&read(d, raw));
    !out.kept.is_empty()
}
/// The text for some HTML that was made from `old`. Nothing when it holds what such a text cannot.
pub fn written(d: Dialect, old: &Json, html: &str) -> Option<Json> {
    if d == Dialect::Html {
        return Some(json!(html));
    }
    let was = read(d, old);
    let mut out = Out::default();
    out.blocks(&was);
    if out.html == html {
        return Some(old.clone());
    }
    let t = Tree::read(html);
    // An element cut before its `>` would take the words after it away.
    if t.all.iter().skip(1).any(|n| !html[n.open.clone()].ends_with('>')) {
        return None;
    }
    let new = Reader { t: &t, kept: &out.kept, links: &out.links }.blocks(0, 0)?;
    let made = match d {
        Dialect::Sanity => {
            let mut all = vec![];
            for b in &new {
                sanity_blocks(b, None, 1, &mut all)?
            }
            all
        }
        Dialect::Wix => new.iter().map(wix_node).collect::<Option<Vec<_>>>()?,
        _ => new.iter().map(|b| node(d, b)).collect::<Option<Vec<_>>>()?,
    };
    let before = if d == Dialect::Sanity { old } else { &old[below(d)] };
    let made = Json::Array(again(d, made, all(before)));
    Some(match d {
        Dialect::Sanity => keyed(made),
        Dialect::Storyblok => json!({ "type": "doc", "content": made }),
        Dialect::Contentful => json!({ "nodeType": "document", "data": old["data"].as_object().cloned().unwrap_or_default(), "content": made }),
        // It says other things beside its words: how it looks, who made it.
        Dialect::Wix => {
            let mut all = if old.is_object() { old.clone() } else { json!({}) };
            all["nodes"] = made;
            all
        }
        Dialect::Html => return None,
    })
}
/// Where a node has what is in it.
fn below(d: Dialect) -> &'static str {
    if d == Dialect::Wix { "nodes" } else { "content" }
}

/// The nodes that say what an old one says are the old one, with all this does not know of it.
fn again(d: Dialect, new: Vec<Json>, old: &[Json]) -> Vec<Json> {
    let same = |a: &Json, b: &Json| read_one(d, a) == read_one(d, b);
    let mut from = 0;
    let level = new.len() == old.len();
    new.into_iter()
        .enumerate()
        .map(|(i, n)| {
            if let Some(j) = (from..old.len()).find(|j| same(&n, &old[*j])) {
                from = j + 1;
                return old[j].clone();
            }
            match old.get(i).filter(|_| level) {
                Some(o) => inherit(d, n, o),
                None => n,
            }
        })
        .collect()
}
/// A node whose words changed keeps how it is laid out, and its name.
fn inherit(d: Dialect, mut n: Json, o: &Json) -> Json {
    let kind = match d {
        Dialect::Storyblok | Dialect::Wix | Dialect::Html => "type",
        Dialect::Contentful => "nodeType",
        Dialect::Sanity => "_type",
    };
    let (Some(new), Some(old)) = (n.as_object_mut(), o.as_object()) else { return n };
    if new.get(kind) != old.get(kind) {
        return n;
    }
    for (k, v) in old {
        match (new.get_mut(k), v) {
            // It is a line of a list, a title, or bold, no more.
            (None, _) if matches!(k.as_str(), "content" | "listItem" | "level" | "marks") => {}
            (None, _) => {
                new.insert(k.clone(), v.clone());
            }
            (Some(Json::Object(a)), Json::Object(b)) if k == "attrs" || d == Dialect::Wix => {
                for (k, v) in b {
                    a.entry(k.clone()).or_insert_with(|| v.clone());
                }
            }
            (Some(a @ Json::Array(_)), Json::Array(b)) if k == below(d) => {
                if let Json::Array(items) = a.take() {
                    *a = Json::Array(again(d, items, b))
                }
            }
            _ => {}
        }
    }
    n
}

fn read(d: Dialect, raw: &Json) -> Vec<Block> {
    match d {
        Dialect::Sanity => sanity_read(all(raw)),
        Dialect::Wix => all(&raw["nodes"]).iter().map(|n| wix_block(n, 0)).collect(),
        _ => all(&raw["content"]).iter().filter_map(|n| block(d, n, 0)).collect(),
    }
}
/// A node as it reads, whether it is a paragraph or something in one.
fn read_one(d: Dialect, n: &Json) -> (Option<Block>, Vec<Run>) {
    match d {
        // A line of a list says how deep it is, which its words do not.
        Dialect::Sanity => (Some(Block::Kept(json!([n["listItem"], n["level"], n["style"]]))), if n["_type"] == "block" { sanity_runs(n) } else { vec![Run { kept: Some(n.clone()), ..Run::default() }] }),
        Dialect::Wix => match n["type"].as_str() {
            Some("TEXT") => (None, wix_runs(std::slice::from_ref(n))),
            // Each has a number of its own, which says nothing.
            Some("LIST_ITEM") => (Some(Block::Quote(all(&n["nodes"]).iter().map(|n| wix_block(n, 0)).collect())), vec![]),
            _ => (Some(wix_block(n, 0)), vec![]),
        },
        _ => {
            let inside = runs(d, std::slice::from_ref(n), None, 0);
            if inside.iter().all(|r| r.kept.is_none()) && !inside.is_empty() { (None, inside) } else { (block(d, n, 0), vec![]) }
        }
    }
}

/// Of Storyblok and Contentful, whose trees only differ by their words.
fn kind(d: Dialect, n: &Json) -> &str {
    n[if d == Dialect::Storyblok { "type" } else { "nodeType" }].as_str().unwrap_or_default()
}
fn block(d: Dialect, n: &Json, deep: usize) -> Option<Block> {
    if deep > 40 {
        return Some(Block::Kept(n.clone()));
    }
    let below = || -> Vec<Block> { all(&n["content"]).iter().filter_map(|n| block(d, n, deep + 1)).collect() };
    let words = |level: u8| Block::Words(level, runs(d, all(&n["content"]), None, 0));
    let list = |ordered: bool| {
        let items = all(&n["content"]);
        if items.iter().any(|i| !matches!(kind(d, i), "list_item" | "list-item")) {
            return Block::Kept(n.clone());
        }
        Block::List(ordered, items.iter().map(|i| all(&i["content"]).iter().filter_map(|n| block(d, n, deep + 1)).collect()).collect())
    };
    Some(match kind(d, n) {
        "paragraph" => words(0),
        "heading" => match n["attrs"]["level"].as_u64() {
            Some(l @ 1..=6) => words(l as u8),
            _ => Block::Kept(n.clone()),
        },
        k if k.strip_prefix("heading-").is_some_and(|l| matches!(l, "1" | "2" | "3" | "4" | "5" | "6")) => words(k.as_bytes()[8] - b'0'),
        "bullet_list" | "unordered-list" => list(false),
        "ordered_list" | "ordered-list" => list(true),
        "blockquote" => Block::Quote(below()),
        "code_block" => Block::Code(all(&n["content"]).iter().map(|t| text(&t["text"])).collect()),
        "horizontal_rule" | "hr" => Block::Rule,
        _ => pictured(d, n).unwrap_or_else(|| Block::Kept(n.clone())),
    })
}
fn runs(d: Dialect, nodes: &[Json], link: Option<&Link>, deep: usize) -> Vec<Run> {
    let mut out = vec![];
    for n in nodes {
        let kept = || Run { kept: Some(n.clone()), link: link.cloned(), ..Run::default() };
        match kind(d, n) {
            "text" => {
                let mut r = Run { text: text(if d == Dialect::Storyblok { &n["text"] } else { &n["value"] }), link: link.cloned(), ..Run::default() };
                for m in all(&n["marks"]) {
                    match m["type"].as_str().unwrap_or_default() {
                        "link" => {
                            let a = &m["attrs"];
                            let mail = a["linktype"] == "email" && !text(&a["href"]).starts_with("mailto:");
                            let end = a["anchor"].as_str().filter(|a| !a.is_empty()).map(|a| format!("#{a}")).unwrap_or_default();
                            r.link = Some(Link { href: format!("{}{}{end}", if mail { "mailto:" } else { "" }, text(&a["href"])), blank: a["target"] == "_blank", raw: m.clone() })
                        }
                        name => r.marks.push(tag_of(d, name).map_or_else(|| Mark::Kept(m.clone()), Mark::Tag)),
                    }
                }
                sorted(&mut r.marks);
                // An empty one is only there because each paragraph has to have one.
                if !r.text.is_empty() {
                    out.push(r)
                }
            }
            "hard_break" => out.push(Run { text: "\n".into(), link: link.cloned(), ..Run::default() }),
            "hyperlink" | "entry-hyperlink" | "asset-hyperlink" | "resource-hyperlink" if deep == 0 => {
                let to = &n["data"]["target"]["sys"];
                let href = n["data"]["uri"].as_str().map_or_else(|| format!("contentful:{}/{}", text(&to["linkType"]).to_lowercase(), text(&to["id"])), Into::into);
                let l = Link { href, blank: false, raw: json!({ "nodeType": n["nodeType"], "data": n["data"] }) };
                out.extend(runs(d, all(&n["content"]), Some(&l), 1))
            }
            _ => out.push(kept()),
        }
    }
    joined(out)
}
/// Two runs that look the same are one.
fn joined(all: Vec<Run>) -> Vec<Run> {
    let mut out: Vec<Run> = vec![];
    for r in all {
        match out.last_mut() {
            Some(l) if l.kept.is_none() && r.kept.is_none() && l.marks == r.marks && l.link == r.link => l.text.push_str(&r.text),
            _ => out.push(r),
        }
    }
    out
}
fn sorted(marks: &mut Vec<Mark>) {
    marks.sort_by_key(|m| match m {
        Mark::Tag(t) => MARKS.iter().position(|m| m.0 == *t),
        Mark::Kept(_) => Some(MARKS.len()),
    });
    marks.dedup()
}

/// Sanity has no tree: its lists are paragraphs that say how deep they are.
fn sanity_read(nodes: &[Json]) -> Vec<Block> {
    let mut out: Vec<Block> = vec![];
    for n in nodes {
        if n["_type"] != "block" {
            out.push(Block::Kept(n.clone()));
            continue;
        }
        let words = sanity_runs(n);
        let line = match n["style"].as_str().unwrap_or("normal") {
            "normal" => Block::Words(0, words),
            "blockquote" => match out.last_mut() {
                // Each paragraph of a quotation is one by itself.
                Some(Block::Quote(q)) if !n["listItem"].is_string() => {
                    q.push(Block::Words(0, words));
                    continue;
                }
                _ => Block::Quote(vec![Block::Words(0, words)]),
            },
            h if h.len() == 2 && h.starts_with('h') && matches!(h.as_bytes()[1], b'1'..=b'6') => Block::Words(h.as_bytes()[1] - b'0', words),
            // A style of the site: its words are nobody else's to lay out.
            _ => {
                out.push(Block::Kept(n.clone()));
                continue;
            }
        };
        let ordered = match n["listItem"].as_str() {
            None => {
                out.push(line);
                continue;
            }
            Some("bullet") => false,
            Some("number") => true,
            Some(_) => {
                out.push(Block::Kept(n.clone()));
                continue;
            }
        };
        // One that is deeper than what is above it by more than one goes as deep as it can.
        let into = deepest(&mut out, n["level"].as_u64().unwrap_or(1).clamp(1, 12) as usize - 1);
        match into.last_mut() {
            Some(Block::List(o, items)) if *o == ordered => items.push(vec![line]),
            _ => into.push(Block::List(ordered, vec![vec![line]])),
        }
    }
    out
}
fn deepest(all: &mut Vec<Block>, more: usize) -> &mut Vec<Block> {
    if more == 0 || !matches!(all.last(), Some(Block::List(_, items)) if !items.is_empty()) {
        return all;
    }
    match all.last_mut() {
        Some(Block::List(_, items)) => deepest(items.last_mut().expect("it has some"), more - 1),
        _ => unreachable!("it is a list"),
    }
}
fn sanity_runs(n: &Json) -> Vec<Run> {
    let mut out = vec![];
    for c in all(&n["children"]) {
        if c["_type"] != "span" {
            out.push(Run { kept: Some(c.clone()), ..Run::default() });
            continue;
        }
        let mut r = Run { text: text(&c["text"]), ..Run::default() };
        for m in all(&c["marks"]) {
            let def = all(&n["markDefs"]).iter().find(|d| d["_key"] == *m);
            match def {
                Some(def) if def["_type"] == "link" && def["href"].is_string() => r.link = Some(Link { href: text(&def["href"]), blank: def["blank"] == true || def["openInNewTab"] == true, raw: def.clone() }),
                Some(def) => r.marks.push(Mark::Kept(def.clone())),
                None => r.marks.push(tag_of(Dialect::Sanity, m.as_str().unwrap_or_default()).map_or_else(|| Mark::Kept(m.clone()), Mark::Tag)),
            }
        }
        sorted(&mut r.marks);
        if !r.text.is_empty() {
            out.push(r)
        }
    }
    joined(out)
}

/// Wix: a tree too, whose texts say all of how they are under names of their own.
fn wix_block(n: &Json, deep: usize) -> Block {
    let nodes = all(&n["nodes"]);
    let below = |n: &Json| -> Vec<Block> { all(&n["nodes"]).iter().map(|n| wix_block(n, deep + 1)).collect() };
    match n["type"].as_str().unwrap_or_default() {
        _ if deep > 40 => Block::Kept(n.clone()),
        "PARAGRAPH" => Block::Words(0, wix_runs(nodes)),
        "HEADING" => match n["headingData"]["level"].as_u64() {
            Some(l @ 1..=6) => Block::Words(l as u8, wix_runs(nodes)),
            _ => Block::Kept(n.clone()),
        },
        list @ ("BULLETED_LIST" | "ORDERED_LIST") if nodes.iter().all(|i| i["type"] == "LIST_ITEM") => Block::List(list == "ORDERED_LIST", nodes.iter().map(below).collect()),
        "BLOCKQUOTE" => Block::Quote(below(n)),
        "CODE_BLOCK" if nodes.iter().all(|t| t["type"] == "TEXT") => Block::Code(nodes.iter().map(|t| text(&t["textData"]["text"])).collect()),
        "DIVIDER" => Block::Rule,
        _ => pictured(Dialect::Wix, n).unwrap_or_else(|| Block::Kept(n.clone())),
    }
}
fn wix_runs(nodes: &[Json]) -> Vec<Run> {
    let mut out = vec![];
    for n in nodes {
        if n["type"] != "TEXT" {
            out.push(Run { kept: Some(n.clone()), ..Run::default() });
            continue;
        }
        let mut r = Run { text: text(&n["textData"]["text"]), ..Run::default() };
        for m in all(&n["textData"]["decorations"]) {
            let name = m["type"].as_str().unwrap_or_default();
            let link = &m["linkData"]["link"];
            let href = link["url"].as_str().map(String::from).or_else(|| link["anchor"].as_str().map(|a| format!("#{a}")));
            match (name, href) {
                ("LINK", Some(href)) => r.link = Some(Link { href, blank: link["target"] == "BLANK", raw: m.clone() }),
                // Such a word can also be told not to be bold, in a title.
                _ => r.marks.push(tag_of(Dialect::Wix, name).filter(|_| wix_is_on(m, name)).map_or_else(|| Mark::Kept(m.clone()), Mark::Tag)),
            }
        }
        sorted(&mut r.marks);
        if !r.text.is_empty() {
            out.push(r)
        }
    }
    joined(out)
}
fn wix_is_on(m: &Json, name: &str) -> bool {
    match name {
        "" => false,
        "BOLD" => m["fontWeightValue"].as_f64().is_none_or(|w| w >= 600.0),
        n => m[format!("{}Data", n.to_lowercase())] != false,
    }
}
fn wix_node(b: &Block) -> Option<Json> {
    let below = |all: &[Block]| all.iter().map(wix_node).collect::<Option<Vec<_>>>();
    let words = |all: &[Run]| all.iter().map(wix_text).collect::<Option<Vec<_>>>();
    Some(match b {
        Block::Words(0, w) => json!({ "type": "PARAGRAPH", "nodes": words(w)?, "paragraphData": {} }),
        Block::Words(l, w) => json!({ "type": "HEADING", "nodes": words(w)?, "headingData": { "level": l } }),
        // It only takes paragraphs there.
        Block::Quote(q) if q.iter().all(|b| matches!(b, Block::Words(0, _))) => json!({ "type": "BLOCKQUOTE", "nodes": below(q)?, "blockquoteData": {} }),
        Block::Quote(_) => return None,
        Block::Code(c) => json!({ "type": "CODE_BLOCK", "nodes": words(&[Run { text: c.clone(), ..Run::default() }])?, "codeBlockData": {} }),
        Block::List(ordered, items) => {
            let lines = items.iter().map(|i| {
                let mut i = below(i)?;
                if i.first().is_none_or(|f| f["type"] != "PARAGRAPH") {
                    i.insert(0, wix_node(&Block::Words(0, vec![]))?)
                }
                Some(json!({ "type": "LIST_ITEM", "nodes": i }))
            });
            let lines = lines.collect::<Option<Vec<_>>>()?;
            if *ordered { json!({ "type": "ORDERED_LIST", "nodes": lines, "orderedListData": {} }) } else { json!({ "type": "BULLETED_LIST", "nodes": lines, "bulletedListData": {} }) }
        }
        Block::Rule => json!({ "type": "DIVIDER", "nodes": [], "dividerData": { "lineStyle": "SINGLE", "width": "LARGE", "alignment": "CENTER" } }),
        Block::Picture(src, alt, raw) => picture_node(Dialect::Wix, src, alt, raw)?,
        Block::Kept(v) => v.clone(),
    })
}
fn wix_text(r: &Run) -> Option<Json> {
    if let Some(k) = &r.kept {
        return Some(k.clone());
    }
    let mut all = vec![];
    for m in &r.marks {
        all.push(match m {
            Mark::Kept(v) => v.clone(),
            Mark::Tag("code") => return None,
            Mark::Tag("strong") => json!({ "type": "BOLD", "fontWeightValue": 700 }),
            Mark::Tag(t) => {
                let name = name_of(Dialect::Wix, t);
                json!({ "type": name, (format!("{}Data", name.to_lowercase())): true })
            }
        })
    }
    if let Some(l) = &r.link {
        all.push(match l.raw.is_null() {
            true if l.href.starts_with('#') => json!({ "type": "LINK", "linkData": { "link": { "anchor": &l.href[1..] } } }),
            true => json!({ "type": "LINK", "linkData": { "link": { "url": l.href, "target": if l.blank { "BLANK" } else { "SELF" } } } }),
            false => l.raw.clone(),
        })
    }
    Some(json!({ "type": "TEXT", "nodes": [], "textData": { "text": r.text, "decorations": all } }))
}

#[derive(Default)]
struct Out {
    html: String,
    kept: Vec<Json>,
    links: Vec<Link>,
}
fn safe(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}
impl Out {
    fn stand(&mut self, tag: &str, v: &Json) {
        let name = ["component", "_type", "nodeType", "type"].iter().find_map(|k| v["attrs"]["body"][0][k].as_str().or(v[k].as_str())).unwrap_or_default();
        self.html.push_str(&format!("<{tag} {KEPT}=\"{}\" title=\"{}\"></{tag}>", self.kept.len(), safe(name)));
        self.kept.push(v.clone())
    }
    fn blocks(&mut self, all: &[Block]) {
        for b in all {
            match b {
                Block::Words(l, runs) => {
                    let tag = if *l == 0 { "p".to_string() } else { format!("h{l}") };
                    self.html.push_str(&format!("<{tag}>"));
                    self.runs(runs);
                    self.html.push_str(&format!("</{tag}>"))
                }
                Block::Quote(q) => {
                    self.html.push_str("<blockquote>");
                    self.blocks(q);
                    self.html.push_str("</blockquote>")
                }
                Block::Code(c) => self.html.push_str(&format!("<pre>{}</pre>", safe(c))),
                Block::List(ordered, items) => {
                    let tag = if *ordered { "ol" } else { "ul" };
                    self.html.push_str(&format!("<{tag}>"));
                    for i in items {
                        self.html.push_str("<li>");
                        // The words of a line need no paragraph around them.
                        let (first, rest) = match i.split_first() {
                            Some((Block::Words(0, w), rest)) if rest.iter().all(|b| matches!(b, Block::List(..))) => (Some(w), rest),
                            _ => (None, i.as_slice()),
                        };
                        if let Some(w) = first {
                            self.runs(w)
                        }
                        self.blocks(rest);
                        self.html.push_str("</li>")
                    }
                    self.html.push_str(&format!("</{tag}>"))
                }
                Block::Rule => self.html.push_str("<hr>"),
                Block::Picture(src, alt, raw) => {
                    let mark = if raw.is_null() { String::new() } else { format!(" {KEPT}=\"{}\"", self.kept.len()) };
                    self.html.push_str(&format!("<figure{mark}><img src=\"{}\" alt=\"{}\"></figure>", safe(src), safe(alt)));
                    if !raw.is_null() {
                        self.kept.push(raw.clone())
                    }
                }
                Block::Kept(v) => self.stand("div", v),
            }
        }
    }
    fn runs(&mut self, all: &[Run]) {
        let mut link: Option<&Link> = None;
        for r in all {
            if r.link.as_ref() != link {
                if link.is_some() {
                    self.html.push_str("</a>")
                }
                link = r.link.as_ref();
                if let Some(l) = link {
                    self.links.push(l.clone());
                    self.html.push_str(&format!("<a href=\"{}\"{}>", safe(&l.href), if l.blank { " target=\"_blank\"" } else { "" }))
                }
            }
            if let Some(v) = &r.kept {
                self.stand("span", v);
                continue;
            }
            for m in &r.marks {
                match m {
                    Mark::Tag(t) => self.html.push_str(&format!("<{t}>")),
                    Mark::Kept(v) => {
                        self.html.push_str(&format!("<span {KEPT}=\"{}\">", self.kept.len()));
                        self.kept.push(v.clone())
                    }
                }
            }
            self.html.push_str(&safe(&r.text).replace('\n', "<br>"));
            for m in r.marks.iter().rev() {
                self.html.push_str(&if let Mark::Tag(t) = m { format!("</{t}>") } else { "</span>".into() })
            }
        }
        if link.is_some() {
            self.html.push_str("</a>")
        }
    }
}

struct Reader<'a> {
    t: &'a Tree<'a>,
    kept: &'a [Json],
    links: &'a [Link],
}
/// The words of a piece of HTML with their spaces, which [`one_line`] would make one.
fn said(t: &str) -> String {
    const SPACES: [char; 7] = [' ', '\n', '\t', '\r', '\u{a0}', '\u{202f}', '\u{2009}'];
    let sign = |i: usize| char::from_u32(0xe000 + i as u32).unwrap_or(' ');
    let t: String = t.replace("&nbsp;", "\u{a0}").replace("&#160;", "\u{a0}").chars().map(|c| SPACES.iter().position(|s| *s == c).map_or(c, sign)).collect();
    one_line(&t).chars().map(|c| SPACES.iter().enumerate().find(|(i, _)| sign(*i) == c).map_or(c, |s| *s.1)).collect()
}
fn plain_space(c: char) -> bool {
    matches!(c, ' ' | '\n' | '\t' | '\r')
}
/// The spaces at both ends of a paragraph are only how the HTML is laid out, and several are one.
fn trimmed(all: Vec<Run>) -> Vec<Run> {
    let mut all = joined(all);
    let mut space = true;
    for r in &mut all {
        if r.kept.is_some() {
            space = false;
            continue;
        }
        let mut out = String::new();
        for c in r.text.chars() {
            // `\n` is a line someone began; all the others were made spaces before.
            if c == ' ' && space {
                continue;
            }
            space = c == ' ' || c == '\n';
            if c == '\n' && out.ends_with(' ') {
                out.pop();
            }
            out.push(c)
        }
        r.text = out
    }
    while let Some(l) = all.last_mut().filter(|l| l.kept.is_none()) {
        l.text.truncate(l.text.trim_end_matches(' ').len());
        if !l.text.is_empty() {
            break;
        }
        all.pop();
    }
    all.retain(|r| r.kept.is_some() || !r.text.is_empty());
    all
}
impl Reader<'_> {
    fn number(&self, n: usize) -> Option<&Json> {
        self.kept.get(self.t.attr(n, KEPT)?.parse::<usize>().ok()?)
    }
    /// The words between its elements, and these, in their order.
    fn parts(&self, n: usize) -> Vec<Result<&str, usize>> {
        let node = &self.t.all[n];
        let mut at = node.inner.start;
        let mut out = vec![];
        for b in &node.below {
            let o = &self.t.all[*b];
            out.push(Ok(self.t.html.get(at..o.open.start).unwrap_or_default()));
            out.push(Err(*b));
            at = o.end
        }
        out.push(Ok(self.t.html.get(at..node.inner.end).unwrap_or_default()));
        out
    }
    fn blocks(&self, n: usize, deep: usize) -> Option<Vec<Block>> {
        if deep > DEEP / 4 {
            return None;
        }
        let mut out = vec![];
        let mut line: Vec<Run> = vec![];
        let end = |line: &mut Vec<Run>, out: &mut Vec<Block>| {
            let w = trimmed(std::mem::take(line));
            if !w.is_empty() {
                out.push(Block::Words(0, w))
            }
        };
        for p in self.parts(n) {
            let b = match p {
                Ok(words) => {
                    // A `<` that begins nothing is refused rather than lost.
                    if words.contains('<') && !words.contains("<!--") {
                        return None;
                    }
                    self.words(words, &Run::default(), &mut line);
                    continue;
                }
                Err(b) => b,
            };
            let tag = self.t.all[b].tag.as_str();
            let kept = self.number(b).filter(|_| tag == "div" || tag == "figure" && self.t.all[b].below.is_empty());
            if kept.is_none() && !is_block(tag) {
                self.inline(b, &Run::default(), &mut line, 0)?;
                continue;
            }
            end(&mut line, &mut out);
            match tag {
                _ if kept.is_some() => out.extend(kept.cloned().map(Block::Kept)),
                "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                    let level = if tag == "p" { 0 } else { tag.as_bytes()[1] - b'0' };
                    let mut w = vec![];
                    self.inside(b, &Run::default(), &mut w, 0)?;
                    out.push(Block::Words(level, trimmed(w)))
                }
                "ul" | "ol" => {
                    let mut items = vec![];
                    for l in &self.t.all[b].below {
                        match self.t.all[*l].tag.as_str() {
                            "li" => items.push(self.blocks(*l, deep + 1)?),
                            // Some editors put a list in another without a line around it.
                            "ul" | "ol" => items.last_mut()?.extend(self.list(*l, deep + 1)?),
                            _ => return None,
                        }
                    }
                    out.push(Block::List(tag == "ol", items))
                }
                "blockquote" => out.push(Block::Quote(self.blocks(b, deep + 1)?)),
                "pre" => {
                    let inner = self.t.all[b].inner.clone();
                    let code = self.t.html.get(inner).unwrap_or_default().replace("<br>", "\n").replace("<code>", "").replace("</code>", "");
                    if code.contains('<') {
                        return None;
                    }
                    out.push(Block::Code(said(&code)))
                }
                "hr" => out.push(Block::Rule),
                "figure" | "img" => {
                    let i = if tag == "img" { b } else { self.t.all[b].below.iter().copied().find(|i| self.t.all[*i].tag == "img")? };
                    // No tool says the words under a picture alike.
                    let more = self.t.all[b].below.iter().any(|o| *o != i && !self.t.html[self.t.all[*o].inner.clone()].trim().is_empty());
                    if more {
                        return None;
                    }
                    let (src, alt) = (self.t.attr(i, "src").filter(|s| !s.is_empty())?, self.t.attr(i, "alt").unwrap_or_default());
                    let was = self.number(b).filter(|k| [Dialect::Storyblok, Dialect::Wix].iter().any(|d| matches!(pictured(*d, k), Some(Block::Picture(s, ..)) if s == src)));
                    out.push(Block::Picture(src, alt, was.cloned().unwrap_or_default()))
                }
                "div" | "section" | "article" => out.extend(self.blocks(b, deep + 1)?),
                _ => return None,
            }
        }
        end(&mut line, &mut out);
        Some(out)
    }
    fn list(&self, n: usize, deep: usize) -> Option<Vec<Block>> {
        let items = self.t.all[n].below.iter().map(|l| self.blocks(*l, deep + 1)).collect::<Option<Vec<_>>>()?;
        Some(vec![Block::List(self.t.all[n].tag == "ol", items)])
    }
    fn words(&self, words: &str, like: &Run, out: &mut Vec<Run>) {
        let words = match words.split_once("<!--") {
            Some((a, b)) => format!("{a}{}", b.split_once("-->").map_or("", |b| b.1)),
            None => words.into(),
        };
        let text: String = said(&words).chars().map(|c| if plain_space(c) { ' ' } else { c }).collect();
        if !text.is_empty() {
            out.push(Run { text, ..like.clone() })
        }
    }
    fn inside(&self, n: usize, like: &Run, out: &mut Vec<Run>, deep: usize) -> Option<()> {
        for p in self.parts(n) {
            match p {
                Ok(w) if w.contains('<') && !w.contains("<!--") => return None,
                Ok(w) => self.words(w, like, out),
                Err(b) => self.inline(b, like, out, deep + 1)?,
            }
        }
        Some(())
    }
    fn inline(&self, n: usize, like: &Run, out: &mut Vec<Run>, deep: usize) -> Option<()> {
        if deep > DEEP / 4 {
            return None;
        }
        let tag = self.t.all[n].tag.as_str();
        let mut with = like.clone();
        let name = match tag {
            "b" => "strong",
            "i" => "em",
            "del" | "strike" => "s",
            "ins" => "u",
            t => t,
        };
        match name {
            "br" => {
                out.push(Run { text: "\n".into(), ..like.clone() });
                return Some(());
            }
            "a" => {
                let href = self.t.attr(n, "href").filter(|h| !h.is_empty())?;
                let blank = self.t.attr(n, "target").is_some_and(|t| t == "_blank");
                let known = self.links.iter().find(|l| l.href == href && l.blank == blank);
                with.link = Some(known.cloned().unwrap_or(Link { href, blank, raw: Json::Null }))
            }
            "span" => {
                if let Some(k) = self.number(n) {
                    if self.t.all[n].inner.is_empty() {
                        out.push(Run { kept: Some(k.clone()), link: like.link.clone(), ..Run::default() });
                        return Some(());
                    }
                    with.marks.push(Mark::Kept(k.clone()))
                }
            }
            t => match MARKS.iter().find(|m| m.0 == t) {
                Some(m) => with.marks.push(Mark::Tag(m.0)),
                // How a word looks is the affair of the site.
                None if matches!(t, "font" | "small" | "big" | "mark" | "abbr" | "time" | "label") => {}
                None => return None,
            },
        }
        sorted(&mut with.marks);
        self.inside(n, &with, out, deep)
    }
}
fn is_block(tag: &str) -> bool {
    matches!(tag, "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "ul" | "ol" | "blockquote" | "pre" | "hr" | "div" | "section" | "article" | "figure" | "img")
}

fn node(d: Dialect, b: &Block) -> Option<Json> {
    let story = d == Dialect::Storyblok;
    let of = |name: &str, content: Vec<Json>| if story { json!({ "type": name, "content": content }) } else { json!({ "nodeType": name, "data": {}, "content": content }) };
    let below = |all: &[Block]| all.iter().map(|b| node(d, b)).collect::<Option<Vec<_>>>();
    Some(match b {
        Block::Words(0, w) if story && w.is_empty() => json!({ "type": "paragraph" }),
        Block::Words(0, w) => of("paragraph", said_by(d, w)),
        Block::Words(l, w) if story => json!({ "type": "heading", "attrs": { "level": l }, "content": said_by(d, w) }),
        Block::Words(l, w) => of(&format!("heading-{l}"), said_by(d, w)),
        Block::Quote(q) => of("blockquote", below(q)?),
        Block::Code(c) if story => json!({ "type": "code_block", "content": if c.is_empty() { vec![] } else { vec![json!({ "type": "text", "text": c })] } }),
        Block::Code(c) => of("paragraph", vec![json!({ "nodeType": "text", "value": c, "marks": [{ "type": "code" }], "data": {} })]),
        Block::List(ordered, items) => {
            let lines = items.iter().map(|i| {
                let mut i = below(i)?;
                if i.is_empty() {
                    i.push(node(d, &Block::Words(0, vec![]))?)
                }
                Some(of(if story { "list_item" } else { "list-item" }, i))
            });
            of(match (story, ordered) { (true, true) => "ordered_list", (true, false) => "bullet_list", (false, true) => "ordered-list", _ => "unordered-list" }, lines.collect::<Option<Vec<_>>>()?)
        }
        Block::Rule if story => json!({ "type": "horizontal_rule" }),
        Block::Rule => of("hr", vec![]),
        Block::Picture(src, alt, raw) => picture_node(d, src, alt, raw)?,
        Block::Kept(v) => v.clone(),
    })
}
fn said_by(d: Dialect, all: &[Run]) -> Vec<Json> {
    let mut out: Vec<Json> = vec![];
    if d == Dialect::Storyblok {
        for r in all {
            if let Some(k) = &r.kept {
                out.push(k.clone());
                continue;
            }
            let mut marks: Vec<Json> = r.marks.iter().map(|m| match m { Mark::Tag(t) => json!({ "type": name_of(d, t) }), Mark::Kept(v) => v.clone() }).collect();
            if let Some(l) = &r.link {
                marks.push(if l.raw.is_null() {
                    let (href, how) = l.href.strip_prefix("mailto:").map_or((l.href.as_str(), "url"), |h| (h, "email"));
                    json!({ "type": "link", "attrs": { "href": href, "uuid": null, "anchor": null, "target": if l.blank { "_blank" } else { "_self" }, "linktype": how } })
                } else {
                    l.raw.clone()
                })
            }
            for (i, line) in r.text.split('\n').enumerate() {
                if i > 0 {
                    out.push(json!({ "type": "hard_break" }))
                }
                if !line.is_empty() {
                    let mut t = json!({ "type": "text", "text": line });
                    if !marks.is_empty() {
                        t["marks"] = json!(marks)
                    }
                    out.push(t)
                }
            }
        }
        return out;
    }
    let mut link: Option<&Link> = None;
    for r in all {
        let one = r.kept.clone().unwrap_or_else(|| {
            let marks: Vec<Json> = r.marks.iter().map(|m| match m { Mark::Tag(t) => json!({ "type": name_of(d, t) }), Mark::Kept(v) => v.clone() }).collect();
            json!({ "nodeType": "text", "value": r.text, "marks": marks, "data": {} })
        });
        let Some(l) = &r.link else {
            link = None;
            out.push(one);
            continue;
        };
        if link != Some(l) {
            let mut to = if l.raw.is_null() { json!({ "nodeType": "hyperlink", "data": { "uri": l.href } }) } else { l.raw.clone() };
            to["content"] = json!([]);
            out.push(to);
            link = Some(l)
        }
        if let Some(c) = out.last_mut().and_then(|n| n["content"].as_array_mut()) {
            c.push(one)
        }
    }
    if out.is_empty() {
        out.push(json!({ "nodeType": "text", "value": "", "marks": [], "data": {} }))
    }
    out
}
/// Without their keys, which are given at the end: two paragraphs that say the same are the same but for these.
fn sanity_blocks(b: &Block, list: Option<bool>, level: usize, out: &mut Vec<Json>) -> Option<()> {
    let line = |style: &str, w: &[Run]| {
        let (mut defs, mut children): (Vec<Json>, Vec<Json>) = (vec![], vec![]);
        for r in w {
            if let Some(k) = &r.kept {
                children.push(k.clone());
                continue;
            }
            let mut marks: Vec<Json> = vec![];
            let mut define = |def: Json| {
                let key = def["_key"].clone();
                if !defs.iter().any(|d: &Json| d["_key"] == key) {
                    defs.push(def)
                }
                marks.push(key)
            };
            for m in &r.marks {
                match m {
                    Mark::Kept(v) if v.is_object() => define(v.clone()),
                    _ => {}
                }
            }
            if let Some(l) = &r.link {
                define(if l.raw.is_null() { json!({ "_type": "link", "_key": key_for(&l.href), "href": l.href }) } else { l.raw.clone() })
            }
            marks.extend(r.marks.iter().filter_map(|m| match m { Mark::Tag(t) => Some(json!(name_of(Dialect::Sanity, t))), Mark::Kept(v) => v.is_string().then(|| v.clone()) }));
            children.push(json!({ "_type": "span", "text": r.text, "marks": marks }))
        }
        if children.is_empty() {
            children.push(json!({ "_type": "span", "text": "", "marks": [] }))
        }
        let mut n = json!({ "_type": "block", "style": style, "markDefs": defs, "children": children });
        if let Some(ordered) = list {
            n["listItem"] = json!(if ordered { "number" } else { "bullet" });
            n["level"] = json!(level)
        }
        n
    };
    match b {
        Block::Words(0, w) => out.push(line("normal", w)),
        Block::Words(l, w) => out.push(line(&format!("h{l}"), w)),
        Block::Quote(q) => {
            for b in q {
                match b {
                    Block::Words(0, w) => out.push(line("blockquote", w)),
                    // A title in a quotation has no place there.
                    _ => return None,
                }
            }
        }
        Block::Code(c) => out.push(line("normal", &[Run { text: c.clone(), marks: vec![Mark::Tag("code")], ..Run::default() }])),
        Block::List(ordered, items) => {
            for i in items {
                let level = if list.is_some() { level + 1 } else { 1 };
                let mut lines = i.iter();
                match lines.next() {
                    None => sanity_blocks(&Block::Words(0, vec![]), Some(*ordered), level, out)?,
                    Some(first @ Block::List(..)) => {
                        sanity_blocks(&Block::Words(0, vec![]), Some(*ordered), level, out)?;
                        sanity_blocks(first, Some(*ordered), level, out)?
                    }
                    Some(first) => sanity_blocks(first, Some(*ordered), level, out)?,
                }
                for more in lines {
                    // A second paragraph in a line is a line of its own.
                    sanity_blocks(more, Some(*ordered), level, out)?
                }
            }
        }
        Block::Rule => return None,
        Block::Picture(src, alt, raw) => out.push(picture_node(Dialect::Sanity, src, alt, raw)?),
        Block::Kept(v) => out.push(v.clone()),
    }
    Some(())
}
fn key_for(what: &str) -> String {
    crate::code::digest::xxh64(what.as_bytes()).chars().take(12).collect()
}
/// Each paragraph and each run has a key that no other near it has.
fn keyed(mut v: Json) -> Json {
    fn give(all: &mut [Json], near: &str) {
        let mut seen: Vec<String> = vec![];
        for (i, n) in all.iter_mut().enumerate() {
            let Some(o) = n.as_object_mut() else { continue };
            let old = o.get("_key").and_then(Json::as_str).filter(|k| !seen.iter().any(|s| s == k)).map(String::from);
            let key = old.unwrap_or_else(|| key_for(&format!("{near} {i} {}", Json::Object(o.clone()))));
            // First, as Sanity writes it.
            let mut with = Map::new();
            with.insert("_key".into(), json!(key));
            o.remove("_key");
            with.append(o);
            *o = with;
            if let Some(Json::Array(c)) = o.get_mut("children") {
                give(c, &key)
            }
            seen.push(key)
        }
    }
    if let Json::Array(all) = &mut v {
        give(all, "")
    }
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    const PAGE: &str = "<h2>Care</h2><p>Wash <strong>cold</strong> &amp; <strong><em>slow</em></strong>, see <a href=\"https://a.example/?a=1&amp;b=2\">how <em>we</em></a>.<br>Prix\u{a0}: 10\u{202f}€</p><ul><li>One<ol><li>Deep</li></ol></li><li>Two</li></ul><blockquote><p>So <u>it</u> is</p></blockquote>";
    const ALL: [Dialect; 4] = [Dialect::Storyblok, Dialect::Contentful, Dialect::Sanity, Dialect::Wix];

    #[test]
    fn a_text_comes_back_as_it_went() {
        for d in ALL {
            let raw = written(d, &Json::Null, PAGE).unwrap();
            assert_eq!(html(d, &raw), PAGE, "{d:?} {raw}");
            assert_eq!(written(d, &raw, PAGE).unwrap(), raw);
            // One word changes one paragraph.
            let new = written(d, &raw, &PAGE.replace("Two", "Three")).unwrap();
            assert_eq!(html(d, &new), PAGE.replace("Two", "Three"));
            assert_eq!(written(d, &new, PAGE).unwrap(), raw, "{d:?}");
            assert!(!keeps(d, &raw) && html(d, &Json::Null).is_empty());
        }
    }
    #[test]
    fn what_html_has_no_word_for_stays() {
        let story = json!({ "type": "doc", "content": [
            { "type": "paragraph", "attrs": { "textAlign": "center" }, "content": [{ "type": "text", "text": "Hi ", "marks": [{ "type": "styled", "attrs": { "class": "big" } }] }, { "type": "text", "text": "you", "marks": [{ "type": "link", "attrs": { "href": "/a", "uuid": "u", "anchor": "x", "target": "_self", "linktype": "story" } }, { "type": "bold" }] }, { "type": "emoji", "attrs": { "name": "smile" } }] },
            { "type": "blok", "attrs": { "id": "b", "body": [{ "_uid": "1", "component": "video" }] } },
            { "type": "paragraph", "content": [{ "type": "text", "text": "End" }] }] });
        let h = html(Dialect::Storyblok, &story);
        assert_eq!(h, "<p><span data-kalka-kept=\"0\">Hi </span><a href=\"/a#x\"><strong>you</strong></a><span data-kalka-kept=\"1\" title=\"emoji\"></span></p><div data-kalka-kept=\"2\" title=\"video\"></div><p>End</p>");
        let new = written(Dialect::Storyblok, &story, &h.replace("Hi", "Hello")).unwrap();
        let mut want = story.clone();
        want["content"][0]["content"][0]["text"] = json!("Hello ");
        assert_eq!(new, want);
        // Taken away, and moved.
        let moved = written(Dialect::Storyblok, &story, "<p>End</p><div data-kalka-kept=\"2\"></div>").unwrap();
        assert_eq!(moved["content"], json!([story["content"][2], story["content"][1]]));

        let entry = json!({ "nodeType": "embedded-entry-block", "data": { "target": { "sys": { "type": "Link", "linkType": "Entry", "id": "e" } } }, "content": [] });
        let doc = json!({ "nodeType": "document", "data": {}, "content": [{ "nodeType": "paragraph", "data": {}, "content": [{ "nodeType": "text", "value": "", "marks": [], "data": {} }, { "nodeType": "entry-hyperlink", "data": { "target": { "sys": { "type": "Link", "linkType": "Entry", "id": "e" } } }, "content": [{ "nodeType": "text", "value": "it", "marks": [], "data": {} }] }] }, entry] });
        let h = html(Dialect::Contentful, &doc);
        assert_eq!(h, "<p><a href=\"contentful:entry/e\">it</a></p><div data-kalka-kept=\"0\" title=\"embedded-entry-block\"></div>");
        let new = written(Dialect::Contentful, &doc, &h.replace(">it<", ">that<")).unwrap();
        assert_eq!((&new["content"][1], &new["content"][0]["content"][0]["nodeType"]), (&entry, &json!("entry-hyperlink")));

        let text = json!([{ "_type": "block", "_key": "a", "style": "normal", "markDefs": [{ "_key": "m", "_type": "internal", "reference": { "_ref": "p" } }], "children": [{ "_type": "span", "_key": "s", "text": "See", "marks": ["m", "strong", "gold"] }] },
            { "_type": "image", "_key": "i", "asset": { "_ref": "image-x" } }, { "_type": "block", "_key": "c", "style": "lead", "markDefs": [], "children": [{ "_type": "span", "_key": "t", "text": "x", "marks": [] }] }]);
        let h = html(Dialect::Sanity, &text);
        let new = written(Dialect::Sanity, &text, &h.replace("See", "Look")).unwrap();
        assert_eq!((&new[1], &new[2], &new[0]["_key"], &new[0]["markDefs"]), (&text[1], &text[2], &json!("a"), &text[0]["markDefs"]));
        assert_eq!((&new[0]["children"][0]["text"], &new[0]["children"][0]["marks"]), (&json!("Look"), &json!(["m", "strong", "gold"])));
        assert!(keeps(Dialect::Sanity, &text));
    }
    #[test]
    fn bold_goes_away_when_it_is_taken_away() {
        for d in ALL {
            let raw = written(d, &Json::Null, "<p><strong>All</strong></p>").unwrap();
            assert_eq!(html(d, &written(d, &raw, "<p>All</p>").unwrap()), "<p>All</p>", "{d:?}")
        }
    }
    #[test]
    fn a_text_of_wix_keeps_how_it_looks() {
        let t = |w: &str, d: Json| json!({ "type": "TEXT", "id": "", "nodes": [], "textData": { "text": w, "decorations": d } });
        let gold = json!({ "type": "COLOR", "colorData": { "foreground": "#ffcc00" } });
        let raw = json!({ "metadata": { "version": 1 }, "documentStyle": { "x": 1 }, "nodes": [
            { "type": "HEADING", "id": "h", "nodes": [t("Thin", json!([{ "type": "BOLD", "fontWeightValue": 400 }]))], "headingData": { "level": 2, "textStyle": { "textAlignment": "CENTER" } } },
            { "type": "PARAGRAPH", "id": "s", "nodes": [], "paragraphData": {} },
            { "type": "IMAGE", "id": "i", "nodes": [], "imageData": { "image": { "src": { "id": "a.jpg" } } } },
            { "type": "PARAGRAPH", "id": "p", "nodes": [t("Gold ", json!([gold])), t("here", json!([{ "type": "LINK", "linkData": { "link": { "url": "https://a.example", "target": "BLANK", "rel": { "nofollow": true } } } }]))], "paragraphData": { "textStyle": { "textAlignment": "RIGHT" } } },
            { "type": "BULLETED_LIST", "id": "l", "nodes": [{ "type": "LIST_ITEM", "id": "1", "nodes": [{ "type": "PARAGRAPH", "id": "2", "nodes": [t("One", json!([]))], "paragraphData": {} }] }], "bulletedListData": { "indentation": 0 } }] });
        let h = html(Dialect::Wix, &raw);
        assert_eq!(h, "<h2><span data-kalka-kept=\"0\">Thin</span></h2><p></p><figure data-kalka-kept=\"1\"><img src=\"https://static.wixstatic.com/media/a.jpg\" alt=\"\"></figure><p><span data-kalka-kept=\"2\">Gold </span><a href=\"https://a.example\" target=\"_blank\">here</a></p><ul><li>One</li></ul>");
        let new = written(Dialect::Wix, &raw, &h.replace("Gold", "Silver").replace("One</li>", "One</li><li>Two</li>")).unwrap();
        let mut want = raw.clone();
        want["nodes"][3]["nodes"][0]["textData"]["text"] = json!("Silver ");
        want["nodes"][4]["nodes"].as_array_mut().unwrap().push(json!({ "type": "LIST_ITEM", "nodes": [{ "type": "PARAGRAPH", "nodes": [{ "type": "TEXT", "nodes": [], "textData": { "text": "Two", "decorations": [] } }], "paragraphData": {} }] }));
        assert_eq!(new, want);
        assert!(written(Dialect::Wix, &raw, "<p><code>x</code></p>").is_none());
    }
    #[test]
    fn a_picture_is_put_among_the_words() {
        for (d, src, want) in [
            (Dialect::Storyblok, "https://a.storyblok.com/f/1/a.png", json!({ "type": "image", "attrs": { "src": "https://a.storyblok.com/f/1/a.png", "alt": "A \"b\"" } })),
            (Dialect::Contentful, "https://images.ctfassets.net/sp/pic1/ab/shoe.png", json!({ "nodeType": "embedded-asset-block", "data": { "target": { "sys": { "type": "Link", "linkType": "Asset", "id": "pic1" } } }, "content": [] })),
            (Dialect::Sanity, "https://cdn.sanity.io/images/p/production/abc-10x20.png", json!({ "_type": "image", "asset": { "_type": "reference", "_ref": "image-abc-10x20-png" }, "alt": "A \"b\"" })),
            (Dialect::Wix, "https://static.wixstatic.com/media/a_1~mv2.png", json!({ "type": "IMAGE", "nodes": [], "imageData": { "containerData": { "width": { "size": "CONTENT" }, "alignment": "CENTER" }, "image": { "src": { "id": "a_1~mv2.png" } }, "altText": "A \"b\"" } })),
        ] {
            let h = format!("<p>One</p><figure><img src=\"{src}\" alt=\"A &quot;b&quot;\"></figure><p>Two</p>");
            let raw = written(d, &Json::Null, &h).unwrap();
            let all = if d == Dialect::Sanity { &raw } else { &raw[below(d)] };
            let mut one = all[1].clone();
            if let Some(o) = one.as_object_mut() {
                o.remove("_key");
            }
            assert_eq!(one, want, "{d:?}");
            // It stays when words change, and the words it has in place of itself can change too.
            let now = html(d, &raw);
            let new = written(d, &raw, &now.replace("One", "Three")).unwrap();
            assert_eq!(if d == Dialect::Sanity { &new[1] } else { &new[below(d)][1] }, &all[1], "{now}");
            if matches!(d, Dialect::Storyblok | Dialect::Wix) {
                assert!(html(d, &written(d, &raw, &now.replace("A &quot;b&quot;", "C")).unwrap()).contains("alt=\"C\""))
            }
            // One that is not in its library has no place there.
            assert!(d == Dialect::Storyblok || written(d, &Json::Null, "<img src=\"https://else.example/a.png\">").is_none());
        }
    }
    #[test]
    fn what_an_editor_writes_is_understood() {
        for d in ALL {
            let to = |h: &str| html(d, &written(d, &Json::Null, h).unwrap());
            assert_eq!(to("Hello <b>you</b>"), "<p>Hello <strong>you</strong></p>");
            assert_eq!(to("<div>One </div>\n <p> Two\n more</p><!-- no -->"), "<p>One</p><p>Two more</p>");
            assert_eq!(to("<ul>\n<li><p>A</p></li>\n<ul><li>B</li></ul></ul>"), "<ul><li>A<ul><li>B</li></ul></li></ul>");
            assert_eq!(to("<p>1 &lt; 2</p>"), "<p>1 &lt; 2</p>");
            assert_eq!(to("<p>a<a href=\"mailto:x@y.z\">b</a></p>"), "<p>a<a href=\"mailto:x@y.z\">b</a></p>");
            for no in ["<p>a<img src=x></p>", "<table></table>", "a <b", "<script>x</script>", "<p>a <", "<iframe></iframe>"] {
                assert!(written(d, &Json::Null, no).is_none(), "{no}")
            }
            // Whatever is typed, nothing breaks.
            for i in (0..PAGE.len()).filter(|i| PAGE.is_char_boundary(*i)) {
                written(d, &Json::Null, &PAGE[..i]);
                written(d, &Json::Null, &PAGE[i..]);
            }
        }
        assert_eq!(html(Dialect::Storyblok, &written(Dialect::Storyblok, &Json::Null, "<pre>a  &lt;b&gt;\n c</pre><hr>").unwrap()), "<pre>a  &lt;b&gt;\n c</pre><hr>");
    }
}
