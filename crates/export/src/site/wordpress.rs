// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site as a WordPress block theme: a pattern for each page and each part, the header and the footer as template
//! parts. Turning the theme on makes the pages.
//!
//! Patterns are PHP, and what a document says comes from strangers: whatever goes in one passes through [`php`].
mod theme;

use super::{Page, Shelf, Site, act, file, launch, opened, spread};
use crate::File;
use crate::tree::{self, Given, Html, Node, Tag, Use};
use serde_json::{Map, Value, json};

/// Around the route of a page and the name of an asset, until [`php`] says where they are. They are of the private
/// use of Unicode; a document that has them has nothing said for it.
const PAGE: char = '\u{f8f0}';
const ASSET: char = '\u{f8f1}';
const END: char = '\u{f8f2}';

pub(super) fn url(route: &str) -> String {
    format!("{PAGE}{route}{END}")
}

/// Elements that are words, in the middle of others.
const INLINE: &[&str] = &["a", "abbr", "b", "br", "cite", "code", "del", "em", "i", "ins", "kbd", "mark", "q", "s", "small", "span", "strong", "sub", "sup", "time", "u"];
/// Elements kept whole: what is in them is no words to change, or shows only there.
const WHOLE: &[&str] = &["audio", "canvas", "iframe", "math", "object", "picture", "select", "svg", "template", "textarea", "video"];

struct Theme<'a> {
    s: &'a Site,
    shelf: Shelf,
    /// The name its patterns and its pages go by.
    id: String,
}
impl Theme<'_> {
    /// Markup with its assets marked, that WordPress takes for no block of its own.
    fn plain(&self, s: &str) -> String {
        self.shelf.put(s, &|n| format!("{ASSET}{n}{END}")).replace("<!-- wp:", "<!--wp:").replace("<!-- /wp:", "<!--/wp:")
    }
    fn html(&self, n: &Node) -> String {
        let mut out = String::new();
        tree::write(n, 0, true, &mut Html, &mut out);
        self.plain(&out)
    }
    fn blocks(&self, nodes: &[Node], out: &mut String) {
        for n in nodes.iter().flat_map(|n| spread(n, &self.s.parts, &[], &|_| false)) {
            self.block(&n, out)
        }
    }
    fn block(&self, n: &Node, out: &mut String) {
        let one = |out: &mut String, name: &str, html: &str| out.push_str(&format!("<!-- wp:{name} -->{html}<!-- /wp:{} -->\n", name.split(' ').next().unwrap_or(name)));
        let t = match n {
            Node::Tag(t) => t,
            Node::Text(_) => return one(out, "kalka/words", &self.html(n)),
            Node::Raw(s) if s.trim_start().starts_with("<!--") => return,
            Node::Raw(s) => {
                let code = matches!(opened(s), Some(("script" | "style", ..)));
                return one(out, if code { "html" } else { "kalka/markup" }, &self.plain(s));
            }
            Node::Use(_) | Node::Slot(_) => return,
        };
        let mut t = t.clone();
        if t.tag == "form" {
            // It would send what people write to a page that does not wait for it.
            t.attrs.retain(|a| !matches!(a.0.as_str(), "action" | "method" | "target"))
        }
        if t.tag == "img" {
            return one(out, "kalka/image", &self.html(n));
        }
        if WHOLE.contains(&t.tag.as_str()) || kalka_doc::is_void(&t.tag) || t.kids.iter().any(|k| matches!(k, Node::Raw(s) if s.starts_with("<template"))) {
            return one(out, "kalka/markup", &self.html(n));
        }
        let said = |k: &Node| matches!(k, Node::Text(s) if !s.is().trim().is_empty());
        if t.kids.iter().any(said) && t.kids.iter().all(is_words) {
            let html = self.html(&Node::Tag(t.clone()));
            return match core(&t) {
                Some((name, extra)) => {
                    let class = t.get("class").map_or("", |c| c.is());
                    let own = [extra, class].iter().filter(|c| !c.is_empty()).copied().collect::<Vec<_>>().join(" ");
                    let mut inside = String::new();
                    tree::write_all(&t.kids, 0, true, &mut Html, &mut inside);
                    let mut o = Map::new();
                    if name == "heading" && t.tag != "h2" {
                        o.insert("level".into(), (t.tag.as_bytes()[1] - b'0').into());
                    }
                    if !class.is_empty() {
                        o.insert("className".into(), class.into());
                    }
                    let class = if own.is_empty() { String::new() } else { format!(" class=\"{own}\"") };
                    one(out, format!("{name} {}", said_of(&o.into())).trim_end(), &format!("<{0}{class}>{1}</{0}>", t.tag, self.plain(&inside)))
                }
                None => one(out, "kalka/text", &html),
            };
        }
        let attributes: Map<String, Value> = t.attrs.iter().map(|(k, v)| (k.clone(), self.plain(v.is()).into())).collect();
        let mut o = Map::new();
        if t.tag != "div" {
            o.insert("tag".into(), t.tag.as_str().into());
        }
        if !attributes.is_empty() {
            o.insert("attributes".into(), attributes.into());
        }
        let kids = std::mem::take(&mut t.kids);
        let open = self.html(&Node::Tag(t.clone()));
        out.push_str(&format!("<!-- wp:kalka/element {} -->{}\n", said_of(&o.into()), open.strip_suffix(&format!("</{}>", t.tag)).unwrap_or(&open)));
        kids.iter().for_each(|k| self.block(k, out));
        out.push_str(&format!("</{}><!-- /wp:kalka/element -->\n", t.tag))
    }
    /// A pattern: its file says what it is in a comment, then its blocks.
    fn pattern(&self, slug: &str, title: &str, more: &str, nodes: &[Node]) -> File {
        let mut said = String::new();
        self.blocks(nodes, &mut said);
        let title = in_comment(title);
        file(format!("patterns/{slug}.php"), format!("<?php\n/**\n * Title: {}\n * Slug: {}/{slug}\n{more} */\n?>\n{}", if title.is_empty() { slug } else { &title }, self.id, php(&said, self.s, &self.shelf)))
    }
}
fn is_words(n: &Node) -> bool {
    match n {
        Node::Text(_) => true,
        Node::Tag(t) => INLINE.contains(&t.tag.as_str()) && t.kids.iter().all(is_words),
        _ => false,
    }
}
/// The block of WordPress's own that draws an element as it is, with the class it adds.
fn core(t: &Tag) -> Option<(&'static str, &'static str)> {
    let text: String = t.kids.iter().map(|k| if let Node::Text(s) = k { s.is() } else { "x" }).collect();
    // WordPress keeps one space where there are several.
    if t.attrs.iter().any(|a| a.0 != "class") || text.trim() != text || text.contains('\n') || text.contains("  ") {
        return None;
    }
    match t.tag.as_str() {
        "p" => Some(("paragraph", "")),
        "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => Some(("heading", "wp-block-heading")),
        _ => None,
    }
}
/// What a block says of itself, in the comment before it.
fn said_of(v: &Value) -> String {
    if v.as_object().is_some_and(Map::is_empty) {
        return String::new();
    }
    let s = serde_json::to_string(v).unwrap_or_default();
    s.replace("\\\\", "\\u005c").replace("--", "\\u002d\\u002d").replace('<', "\\u003c").replace('>', "\\u003e").replace('&', "\\u0026").replace("\\\"", "\\u0022")
}
/// Markup as a file of PHP: nothing in it is code but the addresses of pages and assets.
fn php(markup: &str, s: &Site, shelf: &Shelf) -> String {
    let mut out = String::with_capacity(markup.len());
    // What is written since the last address, made still as one: a mark left out may join two pieces into code.
    let mut said = String::new();
    let mut rest = markup;
    while let Some(at) = rest.find([PAGE, ASSET, END]) {
        said.push_str(&rest[..at]);
        let mark = rest[at..].chars().next().unwrap_or(END);
        rest = &rest[at + mark.len_utf8()..];
        let Some((name, after)) = rest.split_once(END).filter(|_| mark != END) else { continue };
        let known = if mark == PAGE { s.pages.iter().any(|p| p.route == name) } else { shelf.0.iter().any(|o| o.1 == name) };
        if !known || name.contains(['\'', '\\']) {
            continue;
        }
        out.push_str(&still(&std::mem::take(&mut said)));
        out.push_str(&if mark == PAGE { format!("<?php echo esc_url( kalka_link( '{name}' ) ); ?>") } else { format!("<?php echo esc_url( get_theme_file_uri( 'assets/{name}' ) ); ?>") });
        rest = after
    }
    said.push_str(rest);
    out + &still(&said)
}
fn still(s: &str) -> String {
    s.replace("<?", "<?php echo '<?'; ?>")
}
/// A name in a comment, which it cannot end.
fn in_comment(s: &str) -> String {
    s.chars().map(|c| if c.is_control() || matches!(c, '*' | '/' | '<' | '>' | '?') { ' ' } else { c }).collect::<String>().split_whitespace().collect::<Vec<_>>().join(" ")
}
fn slug_of(p: &Page) -> &str {
    if p.route.is_empty() { "home" } else { &p.route }
}
/// The first use of each part in the pages, with what it is given there.
fn first_uses(s: &Site) -> Vec<Option<Use>> {
    fn look(n: &Node, out: &mut Vec<Option<Use>>) {
        match n {
            Node::Tag(t) => t.kids.iter().for_each(|k| look(k, out)),
            Node::Use(u) => {
                out[u.part].get_or_insert_with(|| u.clone());
                u.given.iter().for_each(|g| if let Given::Nodes(n) = g { n.iter().for_each(|k| look(k, out)) })
            }
            _ => {}
        }
    }
    let mut out = vec![None; s.parts.len()];
    s.pages.iter().flat_map(|p| &p.body).for_each(|n| look(n, &mut out));
    out
}
fn has_form(n: &Node, s: &Site) -> bool {
    match n {
        Node::Tag(t) => t.tag == "form" || t.kids.iter().any(|k| has_form(k, s)),
        Node::Use(u) => has_form(&s.parts[u.part].body, s) || u.given.iter().any(|g| matches!(g, Given::Nodes(n) if n.iter().any(|k| has_form(k, s)))),
        _ => false,
    }
}
/// The rules a sheet has for a class alone.
fn rules_of<'a>(css: &'a str, class: &str) -> &'a str {
    let start = format!("\n.{class} {{\n");
    css.find(&start).map_or("", |at| css[at + start.len()..].split("\n}").next().unwrap_or(""))
}
/// What the editor needs besides the sheet: it gives every block a `position`, which would move what the design places.
fn editor(css: &str) -> String {
    const BLOCK: &str = ".wp-block.wp-block.wp-block";
    let mut out = format!("/* The editor gives every block a position of its own: these are those of the design. */\n{BLOCK}[class*=\"wp-block-kalka-\"] {{\n  position: static;\n}}\n");
    // Strong enough for the rules below to win over the one above.
    let mut open: Vec<&str> = vec![];
    for l in css.lines().map(str::trim) {
        if let Some(s) = l.strip_suffix('{') {
            open.push(s.trim())
        } else if l == "}" {
            open.pop();
        } else if let Some(position) = l.strip_prefix("position:")
            && let Some((selector, around)) = open.split_last()
            && !selector.contains(['(', '[', '"']) && !selector.contains("::")
        {
            let strong: Vec<String> = selector.split(',').map(|s| format!("{}{BLOCK}[class]", s.trim())).collect();
            let rule = format!("{} {{\n  position:{position}\n}}\n", strong.join(", "));
            out.push_str(&around.iter().rev().fold(rule, |r, a| format!("{a} {{\n{r}}}\n")))
        }
    }
    out
}
/// The colours the design gave names, for the editor to offer them.
fn palette(css: &str) -> Vec<Value> {
    let root = css.split(":root {\n").nth(1).and_then(|s| s.split("\n}").next()).unwrap_or("");
    let is_colour = |v: &str| v.starts_with('#') || ["rgb", "hsl", "oklch(", "oklab(", "lab(", "lch("].iter().any(|f| v.starts_with(f));
    let one = |l: &str| {
        let (name, value) = l.trim().trim_end_matches(';').strip_prefix("--")?.split_once(':')?;
        let mut label = name.replace(['-', '_'], " ");
        label.get_mut(..1)?.make_ascii_uppercase();
        is_colour(value.trim()).then(|| json!({ "slug": crate::markup::slug(name), "name": label, "color": value.trim() }))
    };
    root.lines().filter_map(one).take(40).collect()
}

const PART: &str = "<!-- wp:template-part {\"slug\":\"NAME\",\"className\":\"kalka-bare\"} /-->\n";
const POSTS: &str = "<!-- wp:query {\"query\":{\"inherit\":true},\"layout\":{\"type\":\"constrained\"}} -->\n<div class=\"wp-block-query\"><!-- wp:post-template -->\n<!-- wp:post-title {\"isLink\":true} /-->\n<!-- wp:post-excerpt /-->\n<!-- /wp:post-template -->\n<!-- wp:query-pagination -->\n<!-- wp:query-pagination-previous /-->\n<!-- wp:query-pagination-next /-->\n<!-- /wp:query-pagination --></div>\n<!-- /wp:query -->";

pub(super) fn write(s: Site) -> Vec<File> {
    let t = Theme { shelf: Shelf::of(&s.files), id: s.package(), s: &s };
    let mut out = vec![];
    let hidden = " * Inserter: no\n";
    let mut around = |nodes: &[Node], name: &str, title: &str| {
        if nodes.is_empty() {
            return String::new();
        }
        out.push(t.pattern(name, title, hidden, nodes));
        out.push(file(format!("parts/{name}.html"), format!("<!-- wp:pattern {{\"slug\":\"{}/{name}\"}} /-->\n", t.id)));
        PART.replace("NAME", name)
    };
    let (before, after) = match &s.frame {
        Some(f) => (around(&f.before, "header", "Header"), around(&f.after, "footer", "Footer")),
        None => Default::default(),
    };
    let named: Vec<&str> = [("header", &before), ("footer", &after)].iter().filter(|p| !p.1.is_empty()).map(|p| p.0).collect();
    for p in &s.pages {
        out.push(t.pattern(&format!("page-{}", slug_of(p)), &p.name, hidden, &p.body))
    }
    for (n, u) in first_uses(&s).into_iter().enumerate() {
        let Some(u) = u else { continue };
        let name = super::shopify::words(&s.parts[n].name);
        out.push(t.pattern(&format!("part-{}", crate::markup::slug(&name)), &name, &format!(" * Categories: {}\n", t.id), &[Node::Use(u)]))
    }
    let boxed = |inside: &str| if s.frame.is_some() { format!("<!-- wp:kalka/box -->\n{before}{inside}\n{after}<!-- /wp:kalka/box -->\n") } else { format!("{inside}\n") };
    // What the design did not draw: posts, and lists of them.
    let space = "\"style\":{\"spacing\":{\"padding\":{\"top\":\"64px\",\"right\":\"24px\",\"bottom\":\"64px\",\"left\":\"24px\"}}}";
    let main = |inside: &str| boxed(&format!("<!-- wp:group {{\"tagName\":\"main\",{space},\"layout\":{{\"type\":\"constrained\"}}}} -->\n<main class=\"wp-block-group\" style=\"padding-top:64px;padding-right:24px;padding-bottom:64px;padding-left:24px\">{inside}</main>\n<!-- /wp:group -->"));
    out.push(file("templates/page.html", boxed("<!-- wp:post-content {\"className\":\"kalka-bare\",\"layout\":{\"type\":\"default\"}} /-->")));
    out.push(file("templates/index.html", main(POSTS)));
    out.push(file("templates/single.html", main("<!-- wp:post-title {\"level\":1} /-->\n<!-- wp:post-content {\"layout\":{\"type\":\"constrained\"}} /-->")));
    out.push(file("templates/404.html", if s.pages.iter().any(|p| p.route == "404") { boxed(&format!("<!-- wp:pattern {{\"slug\":\"{}/page-404\"}} /-->", t.id)) } else { main("<!-- wp:heading {\"level\":1} -->\n<h1 class=\"wp-block-heading\">404</h1>\n<!-- /wp:heading -->\n<!-- wp:search {\"label\":\"404\",\"showLabel\":false} /-->") }));

    let sheet = t.shelf.put(&s.css, &|n| n.into());
    let pages: Vec<Value> = s.pages.iter().map(|p| {
        let ground: Vec<&str> = p.class.split_ascii_whitespace().map(|c| rules_of(&sheet, c)).filter(|r| !r.is_empty()).collect();
        let image = p.image.as_ref().map_or("", |i| i.rsplit('/').next().unwrap_or(i));
        json!({ "route": p.route, "name": p.name, "class": p.class, "ground": ground.join("\n"), "title": p.title, "description": p.description, "image": image })
    }).collect();
    let theirs = ["home", "blog", "page", "single", "post", "search", "archive", "category", "tag", "author", "date", "paged", "attachment", "rtl", "error404", "admin-bar", "logged-in"];
    let classes: Vec<&str> = theirs.into_iter().filter(|c| sheet.contains(&format!(".{c} ")) || sheet.contains(&format!(".{c}:")) || sheet.contains(&format!(".{c},"))).collect();
    let the_box = s.frame.as_ref().map(|f| json!({ "tag": f.tag.tag, "attributes": f.tag.attrs.iter().map(|(k, v)| (k.clone(), v.is().into())).collect::<Map<String, Value>>() })).unwrap_or(json!({ "tag": "div", "attributes": {} }));
    let frame = s.frame.iter().flat_map(|f| f.before.iter().chain(&f.after));
    let forms = s.pages.iter().flat_map(|p| &p.body).chain(frame).any(|n| has_form(n, &s));
    let name = in_comment(&s.name);
    let name = if name.is_empty() { "Kalka".into() } else { name };
    out.push(file("design.json", pretty(&json!({ "id": t.id, "name": name, "box": the_box, "pages": pages, "classes": classes, "forms": forms, "icon": if s.icon { launch::ICON_FILE } else { "" }, "cards": s.has_cards() }))));
    let mut settings = json!({ "appearanceTools": true, "layout": { "contentSize": "720px", "wideSize": "1200px" }, "spacing": { "blockGap": null } });
    let colours = palette(&sheet);
    if !colours.is_empty() {
        settings["color"] = json!({ "palette": colours })
    }
    let parts: Vec<Value> = named.iter().map(|n| json!({ "name": n, "title": format!("{}{}", n[..1].to_uppercase(), &n[1..]), "area": n })).collect();
    out.push(file("theme.json", pretty(&json!({ "$schema": "https://schemas.wp.org/trunk/theme.json", "version": 3, "settings": settings, "templateParts": parts }))));
    out.push(file("style.css", format!("/*\nTheme Name: {name}\nDescription: Designed in Kalka. How it looks is in assets/site.css.\nVersion: 1.0.0\nRequires at least: 6.6\nTested up to: 7.2\nRequires PHP: 7.4\nText Domain: {}\n*/\n", t.id)));
    out.push(file("functions.php", theme::FUNCTIONS));
    out.push(file("blocks.js", theme::BLOCKS));
    out.push(file("assets/editor.css", editor(&sheet)));
    out.push(file("assets/site.css", sheet));
    if !s.fonts.is_empty() {
        out.push(file("assets/fonts.css", t.shelf.put(&s.fonts, &|n| n.into())))
    }
    out.extend(s.script.as_deref().map(|t| file(format!("assets/{}", act::FILE), t)));
    if !s.head.is_empty() {
        out.push(file("assets/head.html", s.head.iter().map(|l| format!("{l}\n")).collect::<String>()))
    }
    out.push(file("README.md", readme(&s, &name)));
    let shelf = t.shelf;
    out.extend(s.files.into_iter().map(|f| File { path: format!("assets/{}", shelf.name(&format!("/{}", crate::links::escape_url(&f.path))).unwrap_or("file")), ..f }));
    out
}
fn pretty(v: &Value) -> String {
    format!("{}\n", serde_json::to_string_pretty(v).unwrap_or_default())
}
fn readme(s: &Site, name: &str) -> String {
    let pages: String = s.pages.iter().filter(|p| p.route != "404").map(|p| format!("- **{}**: `/{}`\n", p.name, p.route)).collect();
    format!("# {name}\n\nDesigned in [Kalka](https://kalka.design) and exported as a [WordPress](https://wordpress.org) block theme.\n\n## Putting it on a site\n\nIn Appearance, Themes, choose Add Theme, then Upload Theme, with this folder as a zip file. Turning it on makes these\npages:\n\n{pages}\nThe pages the site has stay as they are. When one has the same address already, that of the design waits as a draft. A\nsite that has a front page keeps it: choose another in Settings, Reading.\n\nWords, links and pictures change in WordPress's editor; the header and the footer in Appearance, Editor. What repeats\nis among the patterns, to add more of it.\n\nForms send nothing yet: put one of a plugin in their place, or give them an `action`.\n")
}
