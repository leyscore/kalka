// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What Webflow puts in the clipboard and takes from it: elements with their classes, in words of its own that it does
//! not document. A page made here is written that way, and what was copied there is read as layers.
//!
//! What one of the two cannot hold is counted, never left out in silence.
use super::edit::{LOOKS, long};
use crate::code::css::{self, Match, Rule, Seen};
use crate::code::digest::xxh64;
use crate::model::State;
use crate::tree::{DEEP, EMPTY, Tree, attributes};
use crate::{plain, s};
use kalka_doc::{escape_attr, escape_text};
use serde_json::{Value as Json, json};
use std::collections::{BTreeMap, BTreeSet, HashMap};

/// What was left out.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Miss {
    /// Pictures with no public address.
    Picture,
    /// Properties the other one does not keep.
    Style,
    /// What it looks like when it is pointed at, or on smaller screens.
    State,
    /// What is drawn before or after an element.
    Drawn,
    /// Pieces that need a script, a form or a list of Webflow.
    Piece,
    /// Colours and sizes kept in a variable of a site that is not known here.
    Variable,
}
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Copied {
    /// For the clipboard as `application/json`, or layers to paste.
    pub text: String,
    pub missed: BTreeMap<Miss, usize>,
}
impl Copied {
    fn miss(&mut self, m: Miss) {
        *self.missed.entry(m).or_default() += 1
    }
}

/// A picture that is at Webflow, or anywhere all can see it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Online {
    pub address: String,
    /// Its number in the library of the site.
    pub id: String,
}

type Look = BTreeMap<String, String>;
/// The screens of Webflow, from the widest: each takes what the one before says.
const SCREENS: [(&str, f64); 4] = [("main", 1280.0), ("medium", 991.0), ("small", 767.0), ("tiny", 479.0)];
const INHERITED: &[&str] = &["color", "font-family", "font-size", "font-weight", "font-style", "line-height", "letter-spacing", "text-align", "text-transform", "text-indent", "white-space", "word-break", "direction"];
/// What it is in a browser and not at Webflow, which starts from other sizes.
fn usual(tag: &str) -> &'static [(&'static str, &'static str)] {
    const NONE: &[(&str, &str)] = &[];
    match tag {
        "h1" => &[("font-size", "2em"), ("line-height", "inherit"), ("font-weight", "bold"), ("margin-top", "0.67em"), ("margin-bottom", "0.67em")],
        "h2" => &[("font-size", "1.5em"), ("line-height", "inherit"), ("font-weight", "bold"), ("margin-top", "0.83em"), ("margin-bottom", "0.83em")],
        "h3" => &[("font-size", "1.17em"), ("line-height", "inherit"), ("font-weight", "bold"), ("margin-top", "1em"), ("margin-bottom", "1em")],
        "h4" => &[("font-size", "1em"), ("line-height", "inherit"), ("font-weight", "bold"), ("margin-top", "1.33em"), ("margin-bottom", "1.33em")],
        "h5" => &[("font-size", "0.83em"), ("line-height", "inherit"), ("font-weight", "bold"), ("margin-top", "1.67em"), ("margin-bottom", "1.67em")],
        "h6" => &[("font-size", "0.67em"), ("line-height", "inherit"), ("font-weight", "bold"), ("margin-top", "2.33em"), ("margin-bottom", "2.33em")],
        "p" => &[("margin-top", "1em"), ("margin-bottom", "1em")],
        "ul" | "ol" => &[("margin-top", "1em"), ("margin-bottom", "1em"), ("padding-left", "40px")],
        "blockquote" => &[("margin-top", "1em"), ("margin-bottom", "1em"), ("margin-left", "40px"), ("margin-right", "40px"), ("padding-top", "0px"), ("padding-bottom", "0px"), ("padding-left", "0px"), ("padding-right", "0px"), ("border-left-width", "0px"), ("font-size", "inherit"), ("line-height", "inherit")],
        "figure" => &[("margin-top", "1em"), ("margin-bottom", "1em"), ("margin-left", "40px"), ("margin-right", "40px")],
        "img" => &[("display", "inline"), ("max-width", "none"), ("vertical-align", "baseline")],
        _ => NONE,
    }
}
/// What Webflow gives a tag before any class: it is said to layers, which start from a browser.
fn theirs(tag: &str) -> &'static [(&'static str, &'static str)] {
    match tag {
        "h1" => &[("font-size", "38px"), ("line-height", "44px"), ("font-weight", "bold"), ("margin-top", "20px"), ("margin-bottom", "10px")],
        "h2" => &[("font-size", "32px"), ("line-height", "36px"), ("font-weight", "bold"), ("margin-top", "20px"), ("margin-bottom", "10px")],
        "h3" => &[("font-size", "24px"), ("line-height", "30px"), ("font-weight", "bold"), ("margin-top", "20px"), ("margin-bottom", "10px")],
        "h4" => &[("font-size", "18px"), ("line-height", "24px"), ("font-weight", "bold"), ("margin-top", "10px"), ("margin-bottom", "10px")],
        "h5" => &[("font-size", "14px"), ("line-height", "20px"), ("font-weight", "bold"), ("margin-top", "10px"), ("margin-bottom", "10px")],
        "h6" => &[("font-size", "12px"), ("line-height", "18px"), ("font-weight", "bold"), ("margin-top", "10px"), ("margin-bottom", "10px")],
        "p" => &[("margin-top", "0px"), ("margin-bottom", "10px")],
        "ul" | "ol" => &[("margin-top", "0px"), ("margin-bottom", "10px"), ("padding-left", "40px")],
        "blockquote" => &[("margin", "0px 0px 10px"), ("padding", "10px 20px"), ("border-left", "5px solid #e2e2e2"), ("font-size", "18px"), ("line-height", "22px")],
        "figure" => &[("margin", "0px 0px 10px")],
        "img" => &[("max-width", "100%"), ("display", "inline-block"), ("vertical-align", "middle")],
        _ => &[],
    }
}
/// What its ready-made pieces look like before any class, read in the page of its Designer.
fn piece(kind: &str) -> &'static [(&'static str, &'static str)] {
    match kind {
        "Button" | "FormButton" => &[("display", "inline-block"), ("padding", "9px 15px"), ("color", "#ffffff"), ("background-color", "#3898ec"), ("border", "0px none #ffffff"), ("border-radius", "0px"), ("text-decoration", "none")],
        "TabsLink" => &[("display", "inline-block"), ("padding", "9px 30px"), ("color", "#222222"), ("background-color", "#dddddd"), ("text-decoration", "none"), ("vertical-align", "top")],
        "SliderWrapper" => &[("position", "relative"), ("height", "300px"), ("background-color", "#dddddd"), ("text-align", "center")],
        "SliderMask" => &[("height", "100%"), ("overflow", "hidden"), ("white-space", "nowrap")],
        "SliderSlide" => &[("display", "inline-block"), ("width", "100%"), ("height", "100%"), ("vertical-align", "top"), ("text-align", "left"), ("white-space", "normal")],
        "FormWrapper" => &[("margin", "0px 0px 15px")],
        "FormBlockLabel" => &[("display", "block"), ("margin-bottom", "5px"), ("font-weight", "bold")],
        "FormTextInput" | "FormTextarea" | "FormSelect" => &[("display", "block"), ("width", "100%"), ("padding", "8px 12px"), ("margin-bottom", "10px"), ("color", "#333333"), ("background-color", "#ffffff"), ("border", "1px solid #cccccc"), ("font-size", "14px"), ("line-height", "20px")],
        "DropdownWrapper" => &[("display", "inline-block"), ("position", "relative"), ("text-align", "left")],
        "DropdownToggle" => &[("display", "inline-block"), ("padding", "20px 40px 20px 20px"), ("color", "#222222"), ("white-space", "nowrap")],
        "LightboxWrapper" => &[("display", "inline-block"), ("max-width", "100%")],
        _ => &[],
    }
}
const PAPER: [(&str, &str); 4] = [("color", "#333333"), ("font-family", "Arial, sans-serif"), ("font-size", "14px"), ("line-height", "20px")];
const INLINE: &[&str] = &["a", "b", "strong", "i", "em", "span", "sup", "sub", "br", "u", "s", "small", "code", "mark"];

/// An element of the page, as a selector sees it.
struct At<'t>(&'t Tree<'t>, usize);
impl Seen for At<'_> {
    fn up(&self) -> Option<Box<dyn Seen + '_>> {
        (self.1 != 0 && self.0.all[self.1].up != 0).then(|| Box::new(At(self.0, self.0.all[self.1].up)) as _)
    }
    fn before(&self) -> Vec<Box<dyn Seen + '_>> {
        let up = &self.0.all[self.0.all[self.1].up].below;
        up.iter().rev().skip_while(|n| **n != self.1).skip(1).map(|n| Box::new(At(self.0, *n)) as _).collect()
    }
    fn tag(&self) -> &str {
        &self.0.all[self.1].tag
    }
    fn has(&self, class: &str) -> Match {
        if self.0.classes(self.1).iter().any(|c| c == class) { Match::Yes } else { Match::No }
    }
    fn attr(&self, name: &str) -> Option<Option<String>> {
        self.0.attr(self.1, name).map(Some)
    }
}

/// A page, or a part of one with its `<style>`, for the clipboard of Webflow. `online` says where a picture is once it
/// can be seen by all.
pub fn to_webflow(page: &str, online: &dyn Fn(&str) -> Option<Online>) -> Copied {
    let tree = Tree::read(page);
    let mut sheet = String::new();
    for n in tree.all.iter().filter(|n| n.tag == "style") {
        sheet.push_str(&page[n.inner.clone()]);
        sheet.push('\n')
    }
    let rules = css::rules(&sheet, 0..sheet.len());
    let mut w = Writer { t: &tree, rules: &rules, online, seed: xxh64(page.as_bytes()), count: 0, nodes: vec![], styles: vec![], names: BTreeMap::new(), out: Copied::default() };
    w.unseen();
    let body = (0..tree.all.len()).find(|n| tree.all[*n].tag == "body").unwrap_or(0);
    let env = w.chain(body);
    let mut tops = vec![];
    for n in tree.all[body].below.clone() {
        if !matches!(tree.all[n].tag.as_str(), "style" | "script" | "head" | "title" | "meta" | "link") {
            tops.extend(w.element(n, &env, true, 0))
        }
    }
    if tops.len() > 1 {
        // Webflow stops working, whole, when it is given several elements that nothing holds.
        let data = json!({ "tag": "div", "displayName": "", "attr": { "id": "" }, "xattr": [], "search": { "exclude": false }, "visibility": { "conditions": [] }, "devlink": { "runtimeProps": {}, "slot": "" }, "text": false });
        let id = w.id();
        w.nodes.insert(0, json!({ "_id": id, "type": "Block", "tag": "div", "classes": [], "children": tops, "data": data }))
    }
    let (nodes, styles, mut out) = (w.nodes, w.styles, w.out);
    if nodes.is_empty() {
        return out;
    }
    out.text = json!({
        "type": "@webflow/XscpData",
        "payload": { "nodes": nodes, "styles": styles, "assets": [], "ix1": [], "ix2": { "interactions": [], "events": [], "actionLists": [] } },
        "meta": { "droppedLinks": 0, "dynBindRemovedCount": 0, "dynListBindRemovedCount": 0, "paginationRemovedCount": 0, "universalBindingsRemovedCount": 0, "unlinkedSymbolCount": 0 },
    })
    .to_string();
    out
}

/// What an element says of itself on each screen, its variables with it.
type Said = [Look; 4];
struct Writer<'w> {
    t: &'w Tree<'w>,
    rules: &'w [Rule],
    online: &'w dyn Fn(&str) -> Option<Online>,
    seed: String,
    count: usize,
    nodes: Vec<Json>,
    styles: Vec<Json>,
    /// The classes made, by their name: what each says and its number.
    names: BTreeMap<String, (String, String)>,
    out: Copied,
}
impl Writer<'_> {
    fn id(&mut self) -> String {
        self.count += 1;
        let h = format!("{}{}", xxh64(format!("{}{}", self.seed, self.count).as_bytes()), xxh64(format!("{}{}", self.count, self.seed).as_bytes()));
        let h: String = h.chars().filter(char::is_ascii_hexdigit).chain("0".chars().cycle()).take(32).collect();
        format!("{}-{}-{}-{}-{}", &h[..8], &h[8..12], &h[12..16], &h[16..20], &h[20..])
    }
    /// What no element here can say.
    fn unseen(&mut self) {
        let used = |r: &Rule, sel: &str| !r.said.is_empty() && (0..self.t.all.len()).any(|n| css::matches(sel, &At(self.t, n), State::Always) == Match::Yes);
        let mut drawn = 0;
        for r in self.rules {
            for sel in &r.of {
                if let Some(i) = sel.find("::before").or_else(|| sel.find("::after"))
                    && r.said.iter().any(|s| s.name == "content" && s.value != "none")
                    && used(r, if i == 0 { "*" } else { &sel[..i] })
                {
                    drawn += 1
                }
            }
        }
        (0..drawn).for_each(|_| self.out.miss(Miss::Drawn))
    }
    /// What the rules and its own `style` say of an element, from the weakest, in this state only.
    fn said(&self, n: usize, wide: f64, state: State) -> Vec<(String, String)> {
        let e = At(self.t, n);
        let classes = self.t.classes(n);
        let mut all = vec![];
        for (i, r) in self.rules.iter().enumerate().filter(|(_, r)| r.kind.is_empty() && !r.said.is_empty()) {
            if css::holds(&r.only, wide) == Some(false) {
                continue;
            }
            let best = r
                .of
                .iter()
                .filter(|sel| sel.rsplit([' ', '>', '+', '~']).next().is_some_and(|l| l.split(['.', ':', '[', '#']).nth(1).is_none_or(|c| !l.starts_with('.') || c.contains('\\') || classes.iter().any(|x| x == c))))
                // One that asks the state of what is around is about another element.
                .filter(|sel| state == State::Always || sel.rsplit([' ', '>', '+', '~']).next().is_some_and(|l| l.contains(':')))
                .filter(|sel| css::matches(sel, &e, state) == Match::Yes)
                .map(|sel| css::weight(sel))
                .max();
            if let Some(w) = best {
                all.extend(r.said.iter().map(|s| ((s.strong, !r.layer, false, w, i), s.name.clone(), s.value.clone())))
            }
        }
        if state == State::Always
            && let Some(own) = self.t.attr(n, "style")
        {
            all.extend(css::said(&own, 0..own.len()).into_iter().map(|s| ((s.strong, true, true, (0, 0, 0), 0), s.name, s.value)))
        }
        all.sort_by_key(|a| a.0);
        all.into_iter().map(|a| (a.1, a.2)).collect()
    }
    /// What an element gives to those it holds: its variables, and what they take from it.
    fn chain(&mut self, n: usize) -> Said {
        let mut ups: Vec<usize> = self.t.over(n, 0).filter(|u| *u != 0).collect();
        ups.reverse();
        let mut env = Said::default();
        // `:root` is no element of a part of a page.
        for (i, (_, wide)) in SCREENS.iter().enumerate() {
            for r in self.rules.iter().filter(|r| r.of.iter().any(|o| o == ":root") && css::holds(&r.only, *wide) == Some(true)) {
                env[i].extend(r.said.iter().map(|s| (s.name.clone(), s.value.clone())))
            }
        }
        for u in ups {
            let own = self.look(u, &env);
            env = given(&env, &own)
        }
        env
    }
    fn look(&mut self, n: usize, env: &Said) -> Said {
        let mut out = Said::default();
        for (i, (_, wide)) in SCREENS.iter().enumerate() {
            let all = self.said(n, *wide, State::Always);
            out[i] = self.settled(all, &env[i], i == 0)
        }
        out
    }
    /// Variables put in their places, and each property the long way.
    fn settled(&mut self, all: Vec<(String, String)>, env: &Look, counts: bool) -> Look {
        let mut out = Look::new();
        let own: Look = env.iter().map(|e| (e.0.clone(), e.1.clone())).chain(all.iter().filter(|a| a.0.starts_with("--")).cloned()).filter(|a| a.0.starts_with("--")).collect();
        for (name, value) in all {
            if name.starts_with("--") {
                out.insert(name, value);
                continue;
            }
            let Some(value) = resolved(&value, &own, 0) else {
                if counts {
                    self.out.miss(Miss::Variable)
                }
                continue;
            };
            let name = name.strip_prefix("-webkit-").filter(|n| LOOKS.contains(n)).map_or(name.clone(), Into::into);
            let each = if name == "font" { font(&value) } else if name == "overflow" { Some(vec![("overflow".into(), value.clone())]) } else { long(&name, &value).or_else(|| (name == "background").then(|| layers(&value)).flatten()) };
            match each {
                Some(each) => out.extend(each.into_iter().filter(|e| !e.1.is_empty())),
                None if name == "list-style" => {
                    // The mark and its side: a picture for one is lost.
                    for w in value.split_whitespace().filter(|w| !w.contains('(')) {
                        out.insert(if matches!(w, "inside" | "outside") { "list-style-position" } else { "list-style-type" }.into(), w.into());
                    }
                }
                None if LOOKS.contains(&name.as_str()) || matches!(name.as_str(), "vertical-align" | "list-style-type" | "list-style-position") => {
                    out.insert(name, value);
                }
                None => {
                    if counts && !silent(&name) {
                        self.out.miss(Miss::Style)
                    }
                }
            }
        }
        // `aspect-ratio` breaks what is pasted at Webflow.
        if out.remove("aspect-ratio").is_some_and(|v| v != "auto") && counts {
            self.out.miss(Miss::Style)
        }
        for v in out.iter_mut().filter(|v| !v.0.starts_with("--") && v.1.contains("url(")).map(|v| v.1).collect::<Vec<_>>() {
            *v = self.pictures(v, counts)
        }
        out
    }
    /// The addresses of a value, those that nobody else can see taken out.
    fn pictures(&mut self, v: &str, counts: bool) -> String {
        let (mut out, mut rest) = (String::new(), v);
        while let Some(i) = rest.find("url(") {
            out.push_str(&rest[..i]);
            let Some(len) = css::closing_mark(&rest[i + 4..]) else { return "none".into() };
            let at = rest[i + 4..i + 4 + len].trim().trim_matches(['"', '\'']);
            match self.address(at) {
                Some(o) => out.push_str(&format!("url(\"{}\")", o.address)),
                None => {
                    if counts {
                        self.out.miss(Miss::Picture)
                    }
                    out.push_str("none")
                }
            }
            rest = &rest[i + 5 + len..]
        }
        out + rest
    }
    fn address(&self, at: &str) -> Option<Online> {
        (self.online)(at).or_else(|| at.starts_with("https://").then(|| Online { address: at.into(), id: String::new() })).filter(|o| !o.address.contains(['"', '\\', ';']))
    }

    fn words(&self, from: usize, to: usize, keep: bool) -> String {
        let raw = &self.t.html[from..to];
        // Notes and signs are no words.
        let mut t = String::new();
        let mut rest = raw;
        while let Some(i) = rest.find("<!") {
            t.push_str(&rest[..i]);
            let shut = if rest[i..].starts_with("<!--") { "-->" } else { ">" };
            rest = rest[i..].find(shut).map_or("", |e| &rest[i + e + shut.len()..])
        }
        t.push_str(rest);
        let sign = |c: char| match c {
            '<' => "&lt;".to_string(),
            c if c.is_whitespace() && c != '\u{a0}' => if keep { format!("&#{};", c as u32) } else { "&#32;".into() },
            c => c.to_string(),
        };
        let mut out = decoded(&t.chars().map(sign).collect::<String>());
        if !keep {
            let mut one = String::new();
            for c in out.chars() {
                if c != ' ' || !one.ends_with(' ') {
                    one.push(c)
                }
            }
            out = one
        }
        out
    }
    /// Whether it only holds words and what is among words.
    fn bare(&self, n: usize) -> bool {
        self.t.all[n].below.iter().all(|b| INLINE.contains(&self.t.all[*b].tag.as_str()) && self.bare(*b))
    }
    fn speaks(&self, n: usize) -> bool {
        !self.t.says(n).is_empty()
    }

    /// One element and all that it holds. The number it got; `None` when it is not shown.
    fn element(&mut self, n: usize, env: &Said, top: bool, deep: usize) -> Option<String> {
        let tag = self.t.all[n].tag.clone();
        if self.t.attr(n, "hidden").is_some() || matches!(tag.as_str(), "script" | "style" | "template" | "noscript" | "link" | "meta") || deep > DEEP {
            return None;
        }
        let mut look = self.look(n, env);
        if look.iter().all(|l| l.get("display").is_some_and(|d| d == "none")) {
            return None;
        }
        let below = given(env, &look);
        for (i, l) in look.iter_mut().enumerate() {
            let mut or = |n: &str, v: &str| {
                if !l.contains_key(n) {
                    l.insert(n.into(), v.into());
                }
            };
            if top {
                // At Webflow it takes other sizes and another colour from the page.
                INHERITED.iter().filter_map(|n| env[i].get(*n).map(|v| (n, v))).for_each(|(n, v)| or(n, v));
                [("color", "#000000"), ("font-family", "Times New Roman, serif"), ("font-size", "16px"), ("line-height", "normal")].iter().filter(|_| tag != "svg").for_each(|(n, v)| or(n, v))
            }
            usual(&tag).iter().for_each(|(n, v)| or(n, v));
            if l.get("display").is_some_and(|d| d.ends_with("grid")) {
                // Otherwise the Designer adds an empty row.
                if !l.contains_key("grid-template-rows") {
                    l.insert("grid-template-rows".into(), "auto".into());
                }
            }
        }
        let keep = below[0].get("white-space").is_some_and(|w| w.starts_with("pre"));
        let id = self.id();
        let mine = self.nodes.len();
        self.nodes.push(Json::Null);
        let all: Vec<(String, String)> = {
            let t = &self.t.html[self.t.all[n].open.clone()];
            attributes(t).into_iter().map(|(n, v)| (n, decoded(&t[v].replace('<', "&lt;")))).collect()
        };
        let has = |n: &str| all.iter().find(|a| a.0 == n).map(|a| a.1.clone());
        let kept: Vec<Json> = all.iter().filter(|a| (a.0.starts_with("data-") && !a.0.starts_with("data-kalka") || a.0.starts_with("aria-") || a.0 == "role" || a.0 == "title") && !a.0.contains(':')).map(|a| json!({ "name": a.0, "value": a.1 })).collect();
        let mut data = json!({ "tag": tag, "displayName": "", "attr": { "id": has("id").unwrap_or_default() }, "xattr": kept, "search": { "exclude": false }, "visibility": { "conditions": [] }, "devlink": { "runtimeProps": {}, "slot": "" } });
        let (bare, speaks) = (self.bare(n), self.speaks(n));
        let mut kind = match tag.as_str() {
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => "Heading",
            "p" => "Paragraph",
            "blockquote" => "Blockquote",
            "strong" | "b" => "Strong",
            "em" | "i" => "Emphasized",
            "sup" => "Superscript",
            "sub" => "Subscript",
            "span" => "Span",
            "br" => "LineBreak",
            "ul" | "ol" => "List",
            "li" => "ListItem",
            "a" => "Link",
            "img" => "Image",
            "svg" => "HtmlEmbed",
            "div" | "section" | "header" | "footer" | "nav" | "main" | "article" | "aside" | "figure" | "address" | "figcaption" => "Block",
            "iframe" | "canvas" | "object" | "embed" | "video" | "audio" => {
                self.out.miss(Miss::Piece);
                "Block"
            }
            _ => "DOM",
        };
        // A span with boxes in it is none for Webflow.
        if matches!(kind, "Span" | "Strong" | "Emphasized") && (!bare || top) {
            kind = "Block"
        }
        let shut = matches!(tag.as_str(), "svg" | "iframe" | "canvas" | "object" | "embed" | "video" | "audio") || EMPTY.contains(&tag.as_str());
        let mut v = Json::Null;
        match kind {
            "Block" => {
                data["text"] = json!(bare && speaks && !shut);
                if matches!(tag.as_str(), "span" | "b" | "strong" | "i" | "em") {
                    data["tag"] = json!("div");
                    look.iter_mut().for_each(|l| {
                        l.entry("display".into()).or_insert("inline-block".into());
                    })
                } else if matches!(tag.as_str(), "iframe" | "canvas" | "object" | "embed" | "video" | "audio" | "figcaption") {
                    data["tag"] = json!(if tag == "figcaption" { "figcaption" } else { "div" })
                }
            }
            "List" => data["list"] = json!({ "type": if tag == "ol" { "ordered" } else { "unordered" }, "unstyled": false }),
            "Link" => {
                let to = has("href").filter(|h| !h.trim().to_ascii_lowercase().starts_with("javascript:") && !h.is_empty()).unwrap_or_else(|| "#".into());
                data["button"] = json!(false);
                data["block"] = json!(if bare { "" } else { "inline" });
                data["eventIds"] = json!([]);
                data["link"] = json!({ "mode": "external", "url": to });
                if has("target").as_deref() == Some("_blank") {
                    data["link"]["target"] = json!("_blank")
                }
                // The class Webflow gives a link that holds boxes says these.
                if !bare {
                    look.iter_mut().for_each(|l| {
                        l.entry("display".into()).or_insert("inline".into());
                        l.entry("max-width".into()).or_insert("none".into());
                    })
                }
            }
            "Image" => {
                let src = has("src").unwrap_or_default();
                let o = self.address(&src).unwrap_or_else(|| {
                    self.out.miss(Miss::Picture);
                    Online::default()
                });
                let side = |n: &str| has(n).filter(|v| v.parse::<f32>().is_ok()).unwrap_or_else(|| "auto".into());
                data["img"] = json!({ "id": o.id });
                data["srcsetDisabled"] = json!(false);
                data["sizes"] = json!([]);
                let a = &mut data["attr"];
                a["src"] = json!(o.address);
                a["alt"] = json!(has("alt").unwrap_or_default());
                a["loading"] = json!("lazy");
                (a["width"], a["height"]) = (json!(side("width")), json!(side("height")))
            }
            "HtmlEmbed" => {
                let svg = drawing(&self.t.html[self.t.all[n].open.start..self.t.all[n].end], &below[0]);
                match svg {
                    Some(svg) => {
                        let svg = boxed(&svg, &look[0]);
                        // Webflow puts it in a box of its own, which would break the line it is on.
                        look.iter_mut().for_each(|l| {
                            l.entry("display".into()).or_insert("inline-block".into());
                        });
                        data["embed"] = json!({ "type": "html", "meta": { "html": svg, "div": false, "iframe": false, "script": false, "compilable": false } });
                        data["insideRTE"] = json!(false);
                        v = json!(svg)
                    }
                    None => {
                        self.out.miss(Miss::Piece);
                        kind = "Block";
                        data["text"] = json!(false)
                    }
                }
                data["tag"] = json!("div")
            }
            "DOM" => {
                let each: Vec<Json> = all
                    .iter()
                    .filter(|a| !matches!(a.0.as_str(), "class" | "style" | "srcdoc" | "action" | "formaction") && !a.0.starts_with("on") && !a.0.starts_with("data-kalka") && !a.1.trim_start().to_ascii_lowercase().starts_with("javascript:"))
                    .map(|a| json!({ "name": a.0, "value": a.1 }))
                    .collect();
                data = json!({ "tag": tag, "attributes": each, "text": bare && speaks, "slot": "", "visibility": { "conditions": [] } })
            }
            _ => {}
        }
        let mut kids = vec![];
        if !shut {
            // Words beside boxes get a box of their own: Webflow only holds them in an element for words.
            let holds = bare || matches!(kind, "Heading" | "Paragraph" | "Blockquote" | "ListItem" | "DOM");
            let mut from = self.t.all[n].inner.start;
            let list = self.t.all[n].below.clone();
            for b in list.iter().copied().map(Some).chain([None]) {
                let to = b.map_or(self.t.all[n].inner.end, |b| self.t.all[b].open.start);
                let mut words = self.words(from, to.max(from), keep);
                if !keep && kids.is_empty() && !matches!(kind, "Span" | "Strong" | "Emphasized" | "Link" | "Superscript" | "Subscript") {
                    words = words.trim_start_matches(' ').into()
                }
                if !keep && b.is_none() && !matches!(kind, "Span" | "Strong" | "Emphasized" | "Link" | "Superscript" | "Subscript") {
                    words = words.trim_end_matches(' ').into()
                }
                if !holds && !keep {
                    words = words.trim().into()
                }
                // The blanks between two boxes are nothing.
                if !(words.is_empty() || words.trim().is_empty() && !(bare && speaks)) {
                    let id = self.id();
                    self.nodes.push(json!({ "_id": id, "text": true, "v": words }));
                    if holds {
                        kids.push(id)
                    } else {
                        let up = self.id();
                        self.nodes.push(json!({ "_id": up, "type": "Block", "tag": "div", "classes": [], "children": [id], "data": { "text": true, "tag": "div" } }));
                        kids.push(up)
                    }
                }
                if let Some(b) = b {
                    kids.extend(self.element(b, &below, false, deep + 1));
                    from = self.t.all[b].end
                }
            }
        }
        let class = self.class(n, &tag, &look);
        let mut node = json!({ "_id": id, "type": kind, "tag": data["tag"], "classes": class.into_iter().collect::<Vec<_>>(), "children": kids, "data": data });
        if !v.is_null() {
            node["v"] = v
        }
        self.nodes[mine] = node;
        Some(id)
    }
    /// The class that says all this, one already made when it says the same.
    fn class(&mut self, n: usize, tag: &str, look: &Said) -> Option<String> {
        let mut variants = serde_json::Map::new();
        for i in 1..4 {
            let less = lines(look[i].iter().filter(|(k, v)| look[i - 1].get(*k) != Some(v)).map(|(k, v)| (k.as_str(), v.as_str())).chain(look[i - 1].keys().filter(|k| !look[i].contains_key(*k)).map(|k| (k.as_str(), "unset"))));
            if !less.is_empty() {
                variants.insert(SCREENS[i].0.into(), json!({ "styleLess": less }));
            }
        }
        for (state, name) in [(State::Hover, "main_hover"), (State::Pressed, "main_active"), (State::Focus, "")] {
            let all = self.said(n, SCREENS[0].1, state);
            if all.is_empty() {
                continue;
            }
            if name.is_empty() {
                // One with this name stops the Designer.
                self.out.miss(Miss::State);
                continue;
            }
            let env: Look = look[0].clone();
            let on = self.settled(all, &env, false);
            let less = lines(on.iter().filter(|(k, v)| look[0].get(*k) != Some(v)).map(|(k, v)| (k.as_str(), v.as_str())));
            if !less.is_empty() {
                variants.insert(name.into(), json!({ "styleLess": less }));
            }
        }
        let main = lines(look[0].iter().map(|(k, v)| (k.as_str(), v.as_str())));
        if main.is_empty() && variants.is_empty() {
            return None;
        }
        let says = format!("{main}{}", Json::Object(variants.clone()));
        let own = self.t.classes(n).into_iter().find(|c| !c.contains([':', '[', '/']));
        let base = own.or_else(|| self.t.attr(n, "data-name")).map(|c| c.to_lowercase().split(|c: char| !c.is_alphanumeric()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join("-")).filter(|c| !c.is_empty()).unwrap_or_else(|| format!("kalka-{tag}"));
        // A name with a number first is no class.
        let base = if base.starts_with(|c: char| c.is_ascii_digit()) { format!("k-{base}") } else { base };
        let mut name = base.clone();
        let mut i = 2;
        while let Some((old, id)) = self.names.get(&name) {
            if *old == says {
                return Some(id.clone());
            }
            name = format!("{base}-{i}");
            i += 1
        }
        let id = self.id();
        self.names.insert(name.clone(), (says, id.clone()));
        self.styles.push(json!({ "_id": id, "fake": false, "type": "class", "name": name, "namespace": "", "comb": "", "styleLess": main, "variants": variants, "children": [], "createdBy": "000000000000000000000000", "origin": null, "selector": null }));
        Some(id)
    }
}
fn given(env: &Said, own: &Said) -> Said {
    let mut out = env.clone();
    for (o, own) in out.iter_mut().zip(own) {
        o.extend(own.iter().filter(|e| (e.0.starts_with("--") || INHERITED.contains(&e.0.as_str())) && e.1.as_str() != "inherit").map(|e| (e.0.clone(), e.1.clone())))
    }
    out
}
fn lines<'a>(all: impl Iterator<Item = (&'a str, &'a str)>) -> String {
    all.filter(|(n, v)| !n.starts_with("--") && !v.contains([';', '{', '}'])).map(|(n, v)| format!("{n}: {v};")).collect::<Vec<_>>().join(" ")
}
/// Properties that say nothing one would miss.
fn silent(n: &str) -> bool {
    n.starts_with('-') || matches!(n, "box-sizing" | "appearance" | "font" | "text-rendering" | "user-select" | "will-change" | "isolation" | "content" | "tab-size" | "overflow-wrap" | "word-wrap" | "font-synthesis" | "flex-line-pack" | "scroll-behavior")
}
/// A value with its variables read; `None` when one is not known.
fn resolved(v: &str, own: &Look, deep: usize) -> Option<String> {
    let Some(i) = v.find("var(") else { return Some(v.into()) };
    if deep > 20 || v.len() > 20_000 {
        return None;
    }
    let len = css::closing_mark(&v[i + 4..])?;
    let inner = &v[i + 4..i + 4 + len];
    let (name, or) = inner.split_once(',').map_or((inner, None), |(n, o)| (n, Some(o.trim())));
    let to = own.get(name.trim()).map(String::as_str).filter(|t| !t.is_empty()).or(or)?;
    resolved(&format!("{}{to}{}", &v[..i], &v[i + 5 + len..]), own, deep + 1)
}
/// `italic 600 18px/1.4 Inter, sans-serif`.
fn font(v: &str) -> Option<Vec<(String, String)>> {
    let mut out = vec![];
    let mut rest = v.trim();
    loop {
        let (one, more) = rest.split_once(' ')?;
        match one {
            "normal" | "small-caps" => {}
            "italic" | "oblique" => out.push(("font-style", one)),
            "bold" | "bolder" | "lighter" => out.push(("font-weight", one)),
            w if w.parse::<u16>().is_ok() => out.push(("font-weight", one)),
            size => {
                let (size, line) = size.split_once('/').unwrap_or((size, "normal"));
                out.extend([("font-size", size), ("line-height", line), ("font-family", more.trim())]);
                return Some(out.into_iter().map(|(n, v)| (n.to_string(), v.to_string())).collect());
            }
        }
        rest = more.trim_start()
    }
}
/// A background with a picture: `url(a) center / cover no-repeat #fff`.
fn layers(v: &str) -> Option<Vec<(String, String)>> {
    let mut at = v.trim();
    let (mut color, mut image, mut place, mut size, mut again) = ("transparent".to_string(), "none".to_string(), vec![], vec![], "repeat");
    let mut sized = false;
    while !at.is_empty() {
        let end = match (at.find([' ', '/']), at.find('(')) {
            (Some(s), Some(o)) if o < s => o + 2 + css::closing_mark(&at[o + 1..])?,
            (None, Some(o)) => o + 2 + css::closing_mark(&at[o + 1..])?,
            (Some(0), _) => 1,
            (Some(s), _) => s,
            _ => at.len(),
        };
        let one = &at[..end];
        match one {
            "/" => sized = true,
            "no-repeat" | "repeat-x" | "repeat-y" | "repeat" | "space" | "round" => again = one,
            "scroll" | "fixed" | "local" | "border-box" | "padding-box" | "content-box" => {}
            "cover" | "contain" | "auto" => size.push(one),
            "center" | "top" | "bottom" | "left" | "right" => place.push(one),
            o if o.contains(',') && !o.contains('(') => return None,
            o if o.starts_with("url(") || o.contains("gradient(") => image = o.into(),
            o if o.starts_with(|c: char| c.is_ascii_digit() || matches!(c, '-' | '.')) || o.starts_with("calc(") => if sized { size.push(o) } else { place.push(o) },
            o => color = o.into(),
        }
        at = at[end..].trim_start()
    }
    let or = |v: Vec<&str>, d: &str| if v.is_empty() { d.to_string() } else { v.join(" ") };
    Some(vec![("background-color".into(), color), ("background-image".into(), image), ("background-position".into(), or(place, "0% 0%")), ("background-size".into(), or(size, "auto")), ("background-repeat".into(), again.into())])
}
/// Words with their signs read, each blank as it is.
fn decoded(t: &str) -> String {
    if !t.contains('&') {
        return t.into();
    }
    let mut out = String::new();
    for (i, p) in t.split_inclusive(';').enumerate() {
        let _ = i;
        match p.rfind('&') {
            Some(a) => {
                out.push_str(&p[..a]);
                let sign = &p[a..];
                let code = sign.strip_prefix("&#").and_then(|c| c.strip_suffix(';')).and_then(|c| c.strip_prefix(['x', 'X']).map_or_else(|| c.parse().ok(), |h| u32::from_str_radix(h, 16).ok())).and_then(char::from_u32);
                match (code, sign) {
                    (Some(c), _) => out.push(c),
                    (_, "&nbsp;") => out.push('\u{a0}'),
                    (_, s) if s.ends_with(';') => out.push_str(&plain(s)),
                    (_, s) => out.push_str(s),
                }
            }
            None => out.push_str(p),
        }
    }
    out
}
/// A drawing that says its colours itself; `None` when it runs something.
/// A drawing for the box Webflow puts it in: the box has its looks, and the drawing fills it with no room under it.
fn boxed(svg: &str, look: &Look) -> String {
    let t = Tree::read(svg);
    let Some(open) = t.all.get(1).map(|n| n.open.clone()).filter(|o| svg[o.clone()].starts_with("<svg")) else { return svg.into() };
    let tag = &svg[open.clone()];
    let mut style = String::from("display:block");
    for side in ["width", "height"] {
        if look.get(side).is_some_and(|v| v != "auto") {
            style.push_str(&format!(";{side}:100%"))
        }
    }
    let own = attributes(tag).into_iter().find(|a| a.0 == "style").map(|a| a.1);
    let mut rest = tag[4..].to_string();
    if let Some(own) = own {
        for s in css::said(&tag[own.clone()], 0..own.len()).iter().filter(|s| !look.contains_key(&s.name) && long(&s.name, &s.value).is_none() && s.name != "display") {
            style.push_str(&format!(";{}:{}", s.name, s.value))
        }
        let quoted = tag[own.end..].starts_with(['"', '\'']) as usize;
        let start = tag[..own.start].to_ascii_lowercase().rfind("style").unwrap_or(own.start);
        rest = format!("{}{}", tag[4..start].trim_end(), &tag[own.end + quoted..])
    }
    format!("{}<svg style=\"{style}\"{rest}{}", &svg[..open.start], &svg[open.end..])
}
fn drawing(svg: &str, env: &Look) -> Option<String> {
    let low = svg.to_ascii_lowercase();
    let runs = ["<script", "<foreignobject", "javascript:", "<iframe", "<image", "<animate", "<set"].iter().any(|b| low.contains(b)) || Tree::read(svg).all.iter().any(|n| attributes(&svg[n.open.clone()]).iter().any(|a| a.0.starts_with("on")));
    if runs {
        return None;
    }
    let own: Look = env.iter().filter(|e| e.0.starts_with("--")).map(|e| (e.0.clone(), e.1.clone())).collect();
    // The marks of our own editor say nothing there.
    let mut out = String::new();
    let mut at = 0;
    for n in Tree::read(svg).all.iter().skip(1) {
        let t = &svg[n.open.clone()];
        for (name, v) in attributes(t).into_iter().filter(|a| a.0.starts_with("data-kalka")) {
            let end = n.open.start + v.end + t[v.end..].starts_with(['"', '\'']) as usize;
            let start = svg[..n.open.start + v.start].to_ascii_lowercase().rfind(&name).filter(|s| *s >= n.open.start)?;
            out.push_str(svg[at..start].trim_end());
            at = end
        }
    }
    out.push_str(&svg[at..]);
    resolved(&out, &own, 0)
}

/// What was copied at Webflow, as layers; `None` when it is something else. `known` gives the value of a variable of the
/// site it comes from, by its number.
pub fn from_webflow(text: &str, known: &dyn Fn(&str) -> Option<String>) -> Option<Copied> {
    let v: Json = serde_json::from_str(text.trim_start_matches('\u{feff}').trim()).ok()?;
    if v["type"] != "@webflow/XscpData" {
        return None;
    }
    let p = &v["payload"];
    let list = |n: &str| p[n].as_array().into_iter().flatten();
    let nodes: HashMap<&str, &Json> = list("nodes").filter_map(|n| Some((n["_id"].as_str()?, n))).collect();
    let mut held: BTreeSet<&str> = BTreeSet::new();
    for n in list("nodes") {
        held.extend(n["children"].as_array().into_iter().flatten().filter_map(Json::as_str))
    }
    let mut r = Reader {
        nodes,
        styles: list("styles").filter_map(|s| Some((s["_id"].as_str()?, s))).collect(),
        assets: list("assets").filter_map(|a| Some((a["_id"].as_str()?, a["cdnUrl"].as_str().or(a["s3Url"].as_str())?))).collect(),
        known,
        seen: BTreeSet::new(),
        tab: String::new(),
        out: Copied::default(),
    };
    let ids = || list("nodes").filter_map(|n| n["_id"].as_str());
    // Those that hold one another have no top: they come last, from the first.
    let tops: Vec<&str> = ids().filter(|i| !held.contains(i)).chain(ids()).collect();
    let mut html = String::new();
    for t in tops {
        r.element(t, &mut html, true, 0)
    }
    if p["ix2"]["events"].as_array().is_some_and(|e| !e.is_empty()) {
        r.out.miss(Miss::Piece)
    }
    r.out.text = html;
    Some(r.out)
}
struct Reader<'r> {
    nodes: HashMap<&'r str, &'r Json>,
    styles: HashMap<&'r str, &'r Json>,
    assets: HashMap<&'r str, &'r str>,
    /// The tab that is open in the tabs being read.
    tab: String,
    known: &'r dyn Fn(&str) -> Option<String>,
    seen: BTreeSet<String>,
    out: Copied,
}
impl Reader<'_> {
    fn value(&mut self, v: &str) -> Option<String> {
        let mut v = v.trim().to_string();
        // One typed by hand.
        while let Some(i) = v.find("@raw<|") {
            let end = v[i..].find("|>")?;
            v = format!("{}{}{}", &v[..i], &v[i + 6..i + end], &v[i + end + 2..])
        }
        for (sign, variable) in [("@var_", true), ("@img_", false)] {
            let mut turns = 0;
            while let Some(i) = v.find(sign) {
                let id: String = v[i + sign.len()..].chars().take_while(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_')).collect();
                let to = if variable { (self.known)(&id) } else { self.assets.get(id.as_str()).filter(|a| public(a)).map(|a| format!("url(\"{a}\")")) };
                turns += 1;
                let Some(to) = to.filter(|t| turns < 50 && !t.contains(sign)) else {
                    self.out.miss(if variable { Miss::Variable } else { Miss::Picture });
                    return None;
                };
                v = format!("{}{to}{}", &v[..i], &v[i + sign.len() + id.len()..])
            }
        }
        (!v.is_empty() && !v.contains(['{', '}', '<'])).then_some(v)
    }
    fn look(&mut self, classes: &Json, tag: &str, kind: &str, top: bool) -> Vec<(String, String)> {
        let mut out: Vec<(String, String)> = theirs(tag).iter().map(|(n, v)| (n.to_string(), v.to_string())).collect();
        if top {
            out.splice(0..0, PAPER.iter().filter(|p| !theirs(tag).iter().any(|t| t.0 == p.0)).map(|(n, v)| (n.to_string(), v.to_string())));
        }
        for (n, v) in piece(kind) {
            out.retain(|o| o.0 != *n);
            out.push((n.to_string(), v.to_string()))
        }
        for c in classes.as_array().into_iter().flatten().filter_map(Json::as_str) {
            let Some(st) = self.styles.get(c).copied() else { continue };
            if st["variants"].as_object().is_some_and(|v| v.values().any(|v| v["styleLess"].as_str().is_some_and(|s| !s.trim().is_empty()))) {
                self.out.miss(Miss::State)
            }
            let less = st["styleLess"].as_str().unwrap_or_default();
            for one in css::said(less, 0..less.len()) {
                let name = match one.name.as_str() {
                    "grid-row-gap" => "row-gap".to_string(),
                    "grid-column-gap" => "column-gap".to_string(),
                    n => n.to_string(),
                };
                if !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-') {
                    continue;
                }
                if let Some(v) = self.value(&one.value) {
                    let sides = |n: &str| out.iter().any(|o| o.0 == n);
                    // What the tag says at once gives way side by side.
                    if let Some(short) = ["margin", "padding", "border", "border-radius"].into_iter().find(|s| name.starts_with("border-") && *s == "border-radius" && name.ends_with("-radius") && sides(s) || name.starts_with(&format!("{s}-")) && !name.ends_with("-radius") && sides(s))
                        && let Some(i) = out.iter().position(|o| o.0 == short)
                    {
                        let old = out.remove(i);
                        out.splice(i..i, long(short, &old.1).unwrap_or_default());
                    }
                    out.retain(|o| o.0 != name);
                    out.push((name, v))
                }
            }
        }
        out
    }
    fn element(&mut self, id: &str, out: &mut String, top: bool, deep: usize) {
        let Some(n) = self.nodes.get(id).copied().filter(|_| deep < DEEP && self.seen.insert(id.into())) else { return };
        if n["text"] == true {
            return escape_text(out, n["v"].as_str().unwrap_or_default());
        }
        let d = &n["data"];
        let kind = n["type"].as_str().unwrap_or_default();
        let said = d["tag"].as_str().or(n["tag"].as_str()).unwrap_or("div").to_ascii_lowercase();
        let style = |all: Vec<(String, String)>| all.into_iter().map(|(n, v)| format!("{n}: {v}")).collect::<Vec<_>>().join("; ");
        let kids: Vec<String> = n["children"].as_array().into_iter().flatten().map(s).collect();
        if kind == "LineBreak" || said == "br" {
            return out.push_str("<br>");
        }
        if kind == "HtmlEmbed" {
            let html = [&n["v"], &d["embed"]["meta"]["html"], &d["content"]].into_iter().filter_map(Json::as_str).map(str::trim).find(|h| !h.is_empty()).unwrap_or_default();
            let look = self.look(&n["classes"], "div", kind, top);
            const OURS: &str = "<svg style=\"display:block";
            // One that went there from here has its box taken off again.
            if let Some((own, rest)) = html.strip_prefix(OURS).and_then(|h| h.split_once('"'))
                && drawing(html, &Look::new()).is_some()
                && Tree::read(html).all[0].below.len() == 1
            {
                let own = own.split(';').filter(|o| !o.is_empty() && !matches!(*o, "width:100%" | "height:100%")).filter_map(|o| o.split_once(':')).map(|(n, v)| (n.to_string(), v.to_string()));
                let all = style(look.into_iter().filter(|l| !(l.0 == "display" && l.1 == "inline-block")).chain(own).collect());
                out.push_str("<svg");
                if !all.is_empty() {
                    out.push_str(" style=\"");
                    escape_attr(out, &all.replace("&quot;", "\""));
                    out.push('"')
                }
                return out.push_str(rest);
            }
            let look = style(look);
            match drawing(html, &Look::new()).filter(|h| h.starts_with("<svg") && Tree::read(h).all[0].below.len() == 1) {
                Some(svg) => {
                    out.push_str("<div style=\"");
                    escape_attr(out, &look);
                    out.push_str(&format!("\">{svg}</div>"))
                }
                None => self.out.miss(Miss::Piece),
            }
            return;
        }
        // What only works with the script of Webflow or its lists shows as plain boxes.
        if ["Slider", "Tabs", "Dropdown", "Navbar", "Lightbox", "Form", "Dyn", "Map", "Video", "BackgroundVideo", "Symbol", "Search"].iter().any(|k| kind.starts_with(k)) && (kind.ends_with("Wrapper") || kind == "Symbol" || !kind.starts_with(['S', 'T', 'D', 'N', 'F'])) {
            self.out.miss(Miss::Piece)
        }
        const KNOWN: &[&str] = &["div", "section", "header", "footer", "nav", "main", "article", "aside", "figure", "figcaption", "address", "h1", "h2", "h3", "h4", "h5", "h6", "p", "blockquote", "a", "img", "ul", "ol", "li", "span", "strong", "em", "b", "i", "sup", "sub", "button", "label", "input", "textarea", "select", "option", "table", "thead", "tbody", "tr", "td", "th", "code", "pre", "hr", "small", "u", "s", "mark"];
        let tag = match kind {
            "Heading" if !said.starts_with('h') => "h2",
            "Paragraph" => "p",
            "Image" => "img",
            "Link" | "NavbarLink" | "NavbarBrand" | "DropdownLink" | "TabsLink" => "a",
            "Strong" => "strong",
            "Emphasized" => "em",
            _ => KNOWN.iter().find(|k| **k == said).copied().unwrap_or("div"),
        };
        let mut look = self.look(&n["classes"], tag, if d["button"] == true { "Button" } else { kind }, top);
        if tag == "a" && !d["block"].as_str().unwrap_or_default().is_empty() && !look.iter().any(|l| l.0 == "display") {
            look.push(("display".into(), "inline-block".into()));
        }
        // What the page of Webflow hides until somebody presses or sends something.
        if kind == "TabsWrapper" {
            self.tab = s(&d["tabs"]["current"])
        }
        if matches!(kind, "DropdownList" | "FormSuccessMessage" | "FormErrorMessage" | "DynamoEmpty") || kind == "TabsPane" && !self.tab.is_empty() && s(&d["attr"]["data-w-tab"]) != self.tab {
            look.retain(|l| l.0 != "display");
            look.push(("display".into(), "none".into()));
        }
        if kind == "TabsLink" && !self.tab.is_empty() && s(&d["attr"]["data-w-tab"]) == self.tab {
            look.iter_mut().filter(|l| l.0 == "background-color" && l.1 == "#dddddd").for_each(|l| l.1 = "#c8c8c8".into())
        }
        out.push_str(&format!("<{tag}"));
        let mut say = |n: &str, v: &str| {
            out.push_str(&format!(" {n}=\""));
            escape_attr(out, v);
            out.push('"')
        };
        // The class says what the layer is called.
        if let Some(name) = d["displayName"].as_str().filter(|n| !n.is_empty()).or_else(|| n["classes"][0].as_str().and_then(|c| self.styles.get(c)).and_then(|s| s["name"].as_str())) {
            say("data-name", name)
        }
        if !look.is_empty() {
            say("style", &style(look))
        }
        let a = &d["attr"];
        if let Some(id) = a["id"].as_str().filter(|i| !i.is_empty()) {
            say("id", id)
        }
        if matches!(tag, "input" | "textarea" | "select" | "label" | "button") {
            for k in ["type", "placeholder", "value", "name", "for"] {
                if let Some(v) = a[k].as_str().filter(|v| !v.is_empty()) {
                    say(k, v)
                }
            }
            for k in ["required", "disabled", "checked"] {
                if a[k] == true {
                    say(k, "")
                }
            }
        }
        let safe = |k: &str| !k.starts_with("on") && !matches!(k, "style" | "class" | "id" | "src" | "href" | "srcdoc" | "srcset" | "action" | "formaction") && !k.starts_with("data-kalka") && k.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_')) && !k.is_empty();
        for one in d["xattr"].as_array().into_iter().flatten().chain(d["attributes"].as_array().into_iter().flatten()) {
            let k = s(&one["name"]).to_ascii_lowercase();
            if safe(&k) && k != "data-name" {
                say(&k, &s(&one["value"]))
            }
        }
        if tag == "a" {
            let l = &d["link"];
            let to = l["url"].as_str().map(str::to_string).or_else(|| l["email"].as_str().map(|e| format!("mailto:{e}"))).or_else(|| l["tel"].as_str().map(|t| format!("tel:{t}"))).unwrap_or_else(|| "#".into());
            say("href", if to.trim().to_ascii_lowercase().starts_with("javascript:") { "#" } else { &to });
            if l["target"] == "_blank" {
                say("target", "_blank")
            }
        }
        if tag == "img" {
            let src = a["src"].as_str().filter(|s| public(s)).or_else(|| self.assets.get(d["img"]["id"].as_str()?).copied().filter(|s| public(s)));
            if src.is_none() {
                self.out.miss(Miss::Picture)
            }
            say("src", src.unwrap_or_default());
            // Its words come from the library, which is not here.
            say("alt", a["alt"].as_str().filter(|a| !a.starts_with("__wf_reserved")).unwrap_or_default());
            for side in ["width", "height"] {
                if let Some(v) = a[side].as_str().filter(|v| v.parse::<f32>().is_ok()) {
                    say(side, v)
                }
            }
        }
        out.push('>');
        if EMPTY.contains(&tag) {
            return;
        }
        for k in kids {
            self.element(&k, out, false, deep + 1)
        }
        out.push_str(&format!("</{tag}>"))
    }
}
fn public(a: &str) -> bool {
    a.starts_with("https://") && !a.contains(['"', '\\', '(', ')', ' ', '<'])
}
