// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A piece of a design as a block one puts in a site that lets nobody draw in its pages: HTML and CSS without any
//! JavaScript, for the code block of Squarespace or of Wix, or the same in a custom element, for Wix. Nothing of the
//! site's own look comes in, and nothing of the block's goes out.
use crate::html::RESET;
use crate::look::Paper;
use crate::plain::{FOCUS, HOVER, NOTHING, PHONE, PRESSED, TABLET};
use crate::sheet::{self, Item};
use crate::{Links, Read};
use kalka_doc::{Doc, Id, Kind, decls, escape_attr, escape_text};
use std::collections::{BTreeSet, HashMap};

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Block {
    /// To paste as it is.
    pub html: String,
    /// The file of a custom element that shows the same, and the name of that element.
    pub script: String,
    pub tag: String,
}

/// The sizes of screen what a layer has otherwise is for, and the states.
const WHEN: [(&str, &str, &str); 5] = [
    (HOVER, "", ":hover"),
    (FOCUS, "", ":focus-visible"),
    (PRESSED, "", ":active"),
    (TABLET, "@media (min-width: 768px) and (max-width: 1024px)", ""),
    (PHONE, "@media (max-width: 767px)", ""),
];

/// The rules of the fonts of these families the document has, their files in them. `page` is the one its layers are on.
pub fn faces(d: &Doc, page: usize, read: Read, families: &BTreeSet<String>) -> String {
    let p = Paper::new(d, read, page, &[]);
    let asked: Vec<&str> = families.iter().map(|f| f.as_str()).collect();
    if asked.is_empty() { String::new() } else { Links::new(read, "", true, "").font_faces(&p.sheet, &asked.join("\n")) }
}

/// `html` is what `plain` says of a piece. `to` finds the page of the site an artboard became, by its identifier.
pub fn block(name: &str, html: &str, faces: &str, read: Read, to: &dyn Fn(&str) -> Option<String>) -> Block {
    let mut d = Doc::new();
    let top = d.read_layers(html);
    let id = format!("kalka-{:08x}", sum(html));
    let mut w = Writer { d: &d, id: &id, links: Links::new(read, "", true, "pages/page.html"), to, names: HashMap::new(), rules: vec![], out: String::new() };
    top.iter().for_each(|i| w.node(*i, false, false));
    let (rules, body) = (w.rules, w.out);
    let mut css = format!("#{id} {{\n  all: initial;\n  display: block;\n  box-sizing: border-box;\n  width: 100%;\n  font-family: Inter, system-ui, sans-serif;\n}}\n");
    // What the site says of titles, links and pictures is taken back first; drawings keep what their attributes say.
    css += &format!("#{id} :not(svg, svg *) {{\n  all: revert;\n  box-sizing: border-box;\n}}\n");
    for i in sheet::read(RESET) {
        let Item::Rule { selector, body } = i else { continue };
        if selector.starts_with(":where(") {
            css += &rule(&format!("#{id} {selector}"), &body, "")
        }
    }
    for (class, own) in &rules {
        css += &rule(&format!("#{id} .{class}"), &own[0], "")
    }
    for (n, (_, when, state)) in WHEN.iter().enumerate() {
        let inner = if when.is_empty() { "" } else { "  " };
        let all: String = rules.iter().filter(|r| !r.1[n + 1].is_empty()).map(|(class, own)| rule(&format!("#{id} .{class}{state}"), &own[n + 1], inner)).collect();
        if !all.is_empty() {
            css += &if when.is_empty() { all } else { format!("{when} {{\n{all}}}\n") }
        }
    }
    // Nothing in a sheet may end it.
    let safe = |s: &str| s.replace('<', "\\3c ");
    let inside = format!("<style>\n{}</style>\n<div id=\"{id}\">{body}</div>\n", safe(&css));
    let word: String = name.to_lowercase().chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let word = word.split('-').filter(|w| !w.is_empty()).take(4).collect::<Vec<_>>().join("-");
    let tag = if word.is_empty() { id.clone() } else { format!("kalka-{word}") };
    Block { html: if faces.is_empty() { inside.clone() } else { format!("<style>\n{}</style>\n{inside}", safe(faces)) }, script: script(&tag, &id, &inside, faces), tag }
}
fn rule(selector: &str, body: &str, by: &str) -> String {
    let mut out = format!("{by}{selector} {{\n");
    for (n, v) in decls(body) {
        out += &format!("{by}  {n}: {};\n", if v == NOTHING { "revert" } else { v })
    }
    out + by + "}\n"
}
/// The fonts go in the page itself: a sheet inside an element has none.
fn script(tag: &str, id: &str, inside: &str, faces: &str) -> String {
    let text = |s: &str| serde_json::Value::from(s).to_string().replace('\u{2028}', "\\u2028").replace('\u{2029}', "\\u2029");
    let fonts = if faces.is_empty() {
        String::new()
    } else {
        format!("    if (!document.getElementById(\"{id}-fonts\")) {{\n      const fonts = document.createElement(\"style\");\n      fonts.id = \"{id}-fonts\";\n      fonts.textContent = {};\n      document.head.append(fonts);\n    }}\n", text(faces))
    };
    format!(
        "// Made with Kalka. The name of this element is \"{tag}\".\nif (!customElements.get(\"{tag}\")) {{\n  customElements.define(\"{tag}\", class extends HTMLElement {{\n    connectedCallback() {{\n      if (this.shadowRoot) return;\n{}      this.style.display = \"block\";\n      this.attachShadow({{ mode: \"open\" }}).innerHTML = {};\n    }}\n  }});\n}}\n",
        fonts.lines().map(|l| format!("  {l}\n")).collect::<String>(),
        text(inside)
    )
}
/// The same piece has the same name each time.
fn sum(s: &str) -> u32 {
    s.bytes().fold(0x811c9dc5, |h, b| (h ^ b as u32).wrapping_mul(0x01000193))
}
/// An address that opens something and runs nothing.
fn leads(a: &str) -> bool {
    let a = a.trim();
    match a.split_once(':') {
        Some((s, _)) if !s.contains(['/', '?', '#']) => matches!(s.to_ascii_lowercase().as_str(), "http" | "https" | "mailto" | "tel" | "sms"),
        _ => !a.is_empty(),
    }
}

struct Writer<'a> {
    d: &'a Doc,
    id: &'a str,
    links: Links<'a>,
    to: &'a dyn Fn(&str) -> Option<String>,
    /// The class of each look.
    names: HashMap<[String; 6], String>,
    rules: Vec<(String, [String; 6])>,
    out: String,
}
impl Writer<'_> {
    fn attr(&mut self, n: &str, v: &str) {
        self.out += &format!(" {n}=\"");
        escape_attr(&mut self.out, v);
        self.out.push('"')
    }
    fn css(&mut self, v: &str) -> String {
        self.links.css(v, "pages", "images")
    }
    /// The class of what the layer looks like, at each size and in each state.
    fn class(&mut self, id: Id) {
        let said = |n: &str| self.d.node(id).attrs().iter().find(|a| a.name.text() == n).map(|a| a.value.to_string()).unwrap_or_default();
        let mut own = [said("style"), said(HOVER), said(FOCUS), said(PRESSED), said(TABLET), said(PHONE)];
        if own.iter().all(|o| o.is_empty()) {
            return;
        }
        for o in &mut own {
            *o = self.css(o)
        }
        let n = self.rules.len() + 1;
        let class = self.names.entry(own.clone()).or_insert_with(|| {
            self.rules.push((format!("k{n}"), own));
            format!("k{n}")
        }).clone();
        self.attr("class", &class)
    }
    fn address(&self, v: &str) -> Option<String> {
        match v.strip_prefix(crate::plain::PAGE) {
            Some(board) => (self.to)(board),
            None => leads(v).then(|| v.to_string()),
        }
    }
    /// `drawn`: in a drawing. `linked`: in a link.
    fn node(&mut self, id: Id, drawn: bool, linked: bool) {
        let d = self.d;
        let n = d.node(id);
        match n.kind() {
            Kind::Text => return escape_text(&mut self.out, n.text()),
            Kind::Element => {}
            _ => return,
        }
        let tag = n.tag();
        if matches!(tag.to_ascii_lowercase().as_str(), "script" | "style" | "iframe" | "object" | "embed" | "foreignobject" | "link" | "meta" | "base" | "template" | "set" | "animate") {
            return;
        }
        self.out += &format!("<{tag}");
        let mut link = None;
        for a in n.attrs() {
            let (name, v) = (a.name.text(), &*a.value);
            let low = name.to_ascii_lowercase();
            if low.starts_with("on") || low.starts_with("data-") && low != "data-kalka-to" || matches!(low.as_str(), "class" | "srcdoc" | "contenteditable") {
                continue;
            }
            match low.as_str() {
                "style" if !drawn => {}
                "style" => {
                    let v = self.css(v);
                    self.attr("style", &v)
                }
                "href" if tag == "a" => {
                    if let Some(to) = self.address(v) {
                        self.attr("href", &to);
                        // The block of Wix is a page in the page.
                        self.attr("target", "_top")
                    }
                }
                "data-kalka-to" => link = self.address(v).filter(|_| !linked),
                "target" | "srcset" => {}
                "src" => {
                    let v = self.links.attr(tag, "src", v);
                    self.attr("src", &v)
                }
                "href" | "xlink:href" if v.starts_with('#') => self.attr(name, &format!("#{}-{}", self.id, &v[1..])),
                "href" | "xlink:href" => {
                    let v = self.links.attr(tag, "href", v);
                    if v.starts_with("data:image/") || leads(&v) {
                        self.attr(name, &v)
                    }
                }
                "id" if drawn => self.attr("id", &format!("{}-{v}", self.id)),
                "id" => {}
                _ if drawn && v.contains("url(") => {
                    let v = v.replace("url(#", &format!("url(#{}-", self.id)).replace("url('#", &format!("url('#{}-", self.id)).replace("url(\"#", &format!("url(\"#{}-", self.id));
                    self.attr(name, &v)
                }
                _ => self.attr(name, v),
            }
        }
        if !drawn {
            self.class(id)
        }
        if tag == "button" && !n.attrs().iter().any(|a| a.name.text() == "type") {
            self.attr("type", "button")
        }
        self.out.push('>');
        if matches!(tag, "img" | "br" | "hr" | "wbr" | "input" | "source") {
            return;
        }
        if let Some(to) = &link {
            self.out += "<a";
            self.attr("href", to);
            self.attr("target", "_top");
            self.out.push('>')
        }
        for c in d.children(id).collect::<Vec<_>>() {
            // A drawing and what holds layers have only lines between them.
            if d.node(c).kind() == Kind::Text && !d.is_text_layer(id) && !drawn && !linked_words(d, id) && d.node(c).text().trim().is_empty() {
                continue;
            }
            self.node(c, drawn || tag == "svg", linked || link.is_some() || tag == "a")
        }
        if link.is_some() {
            self.out += "</a>"
        }
        self.out += &format!("</{tag}>")
    }
}
/// In a sentence, a blank between two words in bold is one of its blanks.
fn linked_words(d: &Doc, id: Id) -> bool {
    d.up(id).skip(1).any(|u| d.is_text_layer(u))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_block_stands_alone() {
        let html = concat!(
            r##"<section data-kalka-name="Hero" style="padding: 40px; background-image: url(../assets/a.png); display: flex" data-kalka-phone="padding: 16px; display: -"><h1 data-kalka-type="text" data-kalka-to="kalka-page:o" onclick="x()" style="font-size: 80px" data-kalka-phone="font-size: 40px">Fresh <b>bread</b> <i>now</i></h1>"##,
            r##"<a data-kalka-type="text" href="kalka-page:none" style="color: #fff" data-kalka-hover="color: red">Buy</a><a data-kalka-type="text" href="javascript:x()" style="color: #fff" data-kalka-hover="color: red">Run</a><script>x()</script>"##,
            r##"<svg viewBox="0 0 2 2" style="width: 20px"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><path d="M0 0h2" fill="url(#g)"/></svg><img src="../assets/a.png" alt="A loaf" style="width: 50%"></section>"##
        );
        let read = |f: &str| (f == "assets/a.png").then(|| vec![1, 2, 3]);
        let b = block("Hero: one!", html, "@font-face {\n  font-family: Lora;\n}\n", &read, &|o| (o == "o").then(|| "/shop".into()));
        println!("{}\n{}", b.html, b.script);
        let has = |s: &str| assert!(b.html.contains(s), "{s}\n{}", b.html);
        for s in ["url('data:image/png;base64,AQID')", "src=\"data:image/png;base64,AQID\"", "<a href=\"/shop\" target=\"_top\">Fresh <b>bread</b> <i>now</i></a></h1>", ":hover {\n  color: red;", "@media (max-width: 767px) {", "display: revert", "all: revert", "font-family: Lora"] {
            has(s)
        }
        for s in ["x()", "script", "data-kalka", "kalka-page", "onclick", "../assets"] {
            assert!(!b.html.contains(s), "{s}\n{}", b.html)
        }
        let id = b.html.split("<div id=\"").nth(1).unwrap().split('"').next().unwrap();
        has(&format!("id=\"{id}-g\""));
        has(&format!("fill=\"url(#{id}-g)\""));
        // Two that look the same are said once.
        assert_eq!(b.html.matches(":hover {").count(), 1);
        assert_eq!(b.tag, "kalka-hero-one");
        assert!(b.script.contains("customElements.define(\"kalka-hero-one\"") && b.script.contains("attachShadow") && b.script.contains("document.head.append(fonts)"));
        assert_eq!(b, block("Hero: one!", html, "@font-face {\n  font-family: Lora;\n}\n", &read, &|o| (o == "o").then(|| "/shop".into())))
    }
}
