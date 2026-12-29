// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The style sheets of a page, written again as one that styles its artboard only: a page of the web
//! owns its window, an artboard shares its file with others. The rules stay those of the page, in their
//! order; those that no element of it can use are left out, as most sheets are made for a whole site.
use crate::address;
use std::collections::{BTreeMap, HashMap, HashSet};

/// How deep sheets may import others, and rules hold others.
const DEEPEST: usize = 24;

/// The attribute of the artboard that is a page of the web, and of the element that is its body.
pub(crate) const PAGE: &str = "data-kalka-web";
pub(crate) const BODY: &str = "data-kalka-web-body";

/// What a browser gives elements, which the canvas takes away. In a layer under those of the page.
const START: &str = "    :scope { box-sizing: border-box; contain: layout; font: 16px / normal serif; letter-spacing: normal; text-align: start; color: #000000 }
    *, *::before, *::after { box-sizing: revert }
    h1, h2, h3, h4, h5, h6, p, ul, ol, li, dl, dd, figure, blockquote, pre, fieldset, legend { margin: revert; padding: revert }
    ul, ol { list-style: revert }
    a { color: revert; text-decoration: revert }
    button, input, select, textarea { margin: revert; padding: revert; border: revert; background: revert; font: revert; color: revert; text-align: revert; appearance: revert }
    img, video { display: revert }
    [data-kalka-web-body] { margin: 8px }
";

/// What the elements of the page are, to tell which rules they can use.
#[derive(Default)]
pub(crate) struct Used {
    pub tags: HashSet<String>,
    pub classes: HashSet<String>,
    pub ids: HashSet<String>,
    pub attrs: HashSet<String>,
}

/// Files that came, by the whole address they were asked at.
pub(crate) type Came = HashMap<String, Vec<u8>>;

/// Where files go in the document once something kept names them.
#[derive(Default)]
pub(crate) struct Placed(pub kalka_files::Added);

impl Placed {
    fn put(&mut self, path: String, bytes: &[u8]) -> String {
        self.0.entry(path.clone()).or_insert_with(|| bytes.into());
        path
    }
    /// A picture, from `pages/` or from a sheet written in a page.
    pub fn picture(&mut self, bytes: &[u8]) -> String {
        format!("../{}", self.put(kalka_files::asset_path(bytes), bytes))
    }
}

#[derive(Debug)]
enum Item {
    Rule(String, String),
    Group(String, Vec<Item>),
}

pub(crate) struct Sheets<'a> {
    /// The names of the page's root, and those of all it holds.
    root: &'a Used,
    used: &'a Used,
    came: &'a Came,
    pub placed: &'a mut Placed,
    /// The size of the root's letters against the usual 16: an artboard's `rem` is the usual one.
    rem: f32,
    /// The height of the window the page is brought in for. An artboard has none: it is as tall as what
    /// it holds, so what was measured on the window's height keeps this one.
    high: f32,
    items: Vec<Item>,
    /// Names of the layers, in their order.
    layers: Vec<String>,
    /// `@keyframes` and `@property`, by name: they hold for the whole file.
    named: BTreeMap<String, (String, bool)>,
    /// `@font-face` rules, for `fonts/fonts.css`.
    pub fonts: Vec<String>,
}

/// Where a rule stands.
#[derive(Clone, Copy)]
struct At<'a> {
    base: &'a str,
    /// The layer around, `None` in one without a name.
    layer: Option<&'a str>,
    /// In an `@scope` of the page's own, `:scope` is another element.
    scoped: bool,
    deep: usize,
}

impl<'a> Sheets<'a> {
    pub fn new(root: &'a Used, used: &'a Used, came: &'a Came, placed: &'a mut Placed, rem: f32, high: f32) -> Sheets<'a> {
        Sheets { root, used, came, placed, rem, high, items: vec![], layers: vec![], named: BTreeMap::new(), fonts: vec![] }
    }

    /// Takes a sheet of the page, the next in its order.
    pub fn add(&mut self, css: &str, base: &str, media: &str) {
        let items = self.read(css, At { base, layer: Some(""), scoped: false, deep: 0 });
        let media = media.trim();
        if media.is_empty() || media.eq_ignore_ascii_case("all") {
            self.items.extend(items)
        } else if !for_paper(media) && !items.is_empty() {
            self.items.push(Item::Group(format!("@media {media}"), items))
        }
    }

    /// The content of the `<style>` of the artboard whose [`PAGE`] is `key`.
    /// All of it, for the artboard of this key. A `page` starts from what a browser gives every element.
    pub fn finish(&self, key: &str, page: bool) -> String {
        let mut rules = String::new();
        write(&self.items, 1, &mut rules);
        let mut out = String::from("\n@layer kalka-reset, kalka-page");
        for l in &self.layers {
            out.push_str(", ");
            out.push_str(l)
        }
        out.push_str(";\n");
        for (name, (css, always)) in &self.named {
            if *always || has_word(&rules, name) {
                out.push_str(css);
                out.push('\n')
            }
        }
        let start = if page { format!("  @layer kalka-page {{\n{START}  }}\n") } else { String::new() };
        out.push_str(&format!("@scope ([{PAGE}=\"{key}\"]) {{\n{start}{rules}}}\n"));
        held(out)
    }

    fn read(&mut self, css: &str, at: At) -> Vec<Item> {
        let mut out = vec![];
        if at.deep > DEEPEST {
            return out;
        }
        let deeper = At { deep: at.deep + 1, ..at };
        for (head, body) in rules(css) {
            let Some(body) = body else {
                self.statement(head, at, &mut out);
                continue;
            };
            if !head.starts_with('@') {
                if let Some(s) = self.selector(head, at.scoped) {
                    let body = self.value(body, at.base);
                    if !body.is_empty() {
                        out.push(Item::Rule(s, body))
                    }
                }
                continue;
            }
            let (word, rest) = head.split_at(head[1..].find(|c: char| !c.is_ascii_alphanumeric() && c != '-').map_or(head.len(), |i| i + 1));
            let rest = rest.trim();
            match &*word.to_ascii_lowercase() {
                "@media" if for_paper(rest) => {}
                "@media" | "@supports" | "@container" | "@starting-style" => out.extend(group(head, self.read(body, deeper))),
                "@scope" => out.extend(group(head, self.read(body, At { scoped: true, ..deeper }))),
                "@layer" => {
                    let full = self.layer(rest, at.layer);
                    let inside = self.read(body, At { layer: full.as_deref(), ..deeper });
                    out.extend(group(head, inside))
                }
                "@font-face" => self.font(body, at.base),
                "@keyframes" | "@-webkit-keyframes" => {
                    let name = rest.trim_matches(['"', '\'']).to_string();
                    let css = format!("@keyframes {rest} {{ {} }}", self.value(body, at.base));
                    self.named.insert(name, (css, false));
                }
                "@property" => {
                    let css = format!("{head} {{ {} }}", squeeze(body));
                    self.named.insert(rest.into(), (css, false));
                }
                "@counter-style" => {
                    let css = format!("{head} {{ {} }}", self.value(body, at.base));
                    self.named.insert(rest.into(), (css, true));
                }
                _ => {}
            }
        }
        out
    }

    /// `@import` and `@layer a, b;`, the ones that count.
    fn statement(&mut self, head: &str, at: At, out: &mut Vec<Item>) {
        let word = |w: &str| head.get(..w.len()).filter(|h| h.eq_ignore_ascii_case(w)).map(|_| head[w.len()..].trim());
        if let Some(names) = word("@layer") {
            for n in names.split(',') {
                self.layer(n.trim(), at.layer);
            }
        } else if let Some(what) = word("@import") {
            let Some((raw, end)) = named(what) else { return };
            let Some(url) = address::join(at.base, &raw) else { return };
            let Some(bytes) = self.came.get(&url) else { return };
            let css = moteur::decode_text(bytes.clone());
            let when = what[end..].trim();
            let (layer, needs, media) = conditions(when);
            if for_paper(media) {
                return;
            }
            let full = match layer {
                Some(l) => self.layer(l, at.layer),
                None => at.layer.map(str::to_string),
            };
            let mut items = self.read(&css, At { base: &url, layer: full.as_deref(), scoped: at.scoped, deep: at.deep + 1 });
            for (head, on) in [(format!("@media {media}"), !media.is_empty()), (if needs.starts_with('(') { format!("@supports {needs}") } else { format!("@supports ({needs})") }, !needs.is_empty()), (format!("@layer {}", layer.unwrap_or("")).trim().into(), layer.is_some())] {
                if on {
                    items = group(&head, items).into_iter().collect()
                }
            }
            out.extend(items)
        }
    }

    /// Notes a layer the first time it is named. Its whole name, `None` when it has none.
    fn layer(&mut self, name: &str, around: Option<&str>) -> Option<String> {
        let around = around?;
        if name.is_empty() {
            return None;
        }
        let whole = if around.is_empty() { name.to_string() } else { format!("{around}.{name}") };
        if !self.layers.contains(&whole) {
            self.layers.push(whole.clone())
        }
        Some(whole)
    }

    fn font(&mut self, body: &str, base: &str) {
        let mut file = None;
        let mut rest = String::new();
        for d in split(body, b';') {
            let Some((n, v)) = d.split_once(':') else { continue };
            let (n, v) = (n.trim().to_ascii_lowercase(), v.trim());
            if n != "src" {
                if n.starts_with("font-") || n == "unicode-range" {
                    rest.push_str(&format!("  {n}: {};\n", squeeze(v)))
                }
                continue;
            }
            // The last `src` a browser understands wins, and the first of its files.
            let known = split(v, b',').into_iter().find_map(|s| {
                let i = s.to_ascii_lowercase().find("url(")?;
                let (raw, _) = named(&s[i..])?;
                match inside(&raw) {
                    Some(b) => Some(b),
                    None => self.came.get(&address::join(base, &raw)?).cloned(),
                }
            });
            file = known.or(file)
        }
        let Some((bytes, kind)) = file.and_then(|b| Some((font_kind(&b)?, b))).map(|(k, b)| (b, k)) else { return };
        let name = format!("{}.{kind}", kalka_files::sha1_hex(&bytes));
        self.placed.put(format!("fonts/{name}"), &bytes);
        let css = format!("@font-face {{\n{rest}  src: url(\"{name}\");\n}}\n");
        if !self.fonts.contains(&css) {
            self.fonts.push(css)
        }
    }

    /// The selectors of a rule that an element of the page can answer to, `None` when there is none.
    fn selector(&self, s: &str, scoped: bool) -> Option<String> {
        let mut kept: Vec<String> = vec![];
        for s in split(s, b',').into_iter().map(str::trim).filter(|s| !s.is_empty()) {
            if !self.can_match(s, &[self.root, self.used]) {
                continue;
            }
            if scoped {
                kept.push(squeeze(s));
                continue;
            }
            // In an `@scope` a selector speaks of what is inside. The root, which nothing is above, can
            // only answer to the first part of one, and has to be called by its name there.
            let first = &s[..part_end(s)];
            let named = first.contains(['.', '#', '[']);
            if named && !names_root(first) && self.can_match(first, &[self.root]) && attrs_of(first).iter().all(|a| self.root.attrs.contains(a)) {
                let t = if starts_word(s, 0) { word_end(s, 0) } else { 0 };
                kept.push(format!("{}:where(:scope){}", if t > 0 { "div" } else { "" }, place(&s[t..])));
                if !self.can_match(first, &[self.used]) {
                    continue;
                }
            }
            kept.push(place(s))
        }
        (!kept.is_empty()).then(|| kept.join(", "))
    }

    /// Whether the page has the names a selector asks for. What is between brackets is not looked at.
    fn can_match(&self, s: &str, of: &[&Used]) -> bool {
        let b = s.as_bytes();
        let mut i = 0;
        while i < b.len() {
            match b[i] {
                b'(' | b'[' => i = close(s, i) + 1,
                b':' => {
                    while b.get(i) == Some(&b':') {
                        i += 1
                    }
                    let e = word_end(s, i);
                    // Letters only other browsers know: the rule is nothing to ours.
                    if ["-moz-", "-ms-", "-o-"].iter().any(|p| s[i..e].starts_with(p)) {
                        return false;
                    }
                    i = e
                }
                c if c == b'.' || c == b'#' || starts_word(s, i) => {
                    let from = if starts_word(s, i) { i } else { i + 1 };
                    let e = word_end(s, from);
                    let name = unescaped(&s[from..e]);
                    let has = match c {
                        b'.' => of.iter().any(|u| u.classes.contains(&name)),
                        b'#' => of.iter().any(|u| u.ids.contains(&name)),
                        _ => of.iter().any(|u| u.tags.contains(&name.to_ascii_lowercase())),
                    };
                    if !has && !name.is_empty() {
                        return false;
                    }
                    i = e.max(i + 1)
                }
                _ => i += 1,
            }
        }
        true
    }

    /// Declarations, and the rules between them: addresses lead into the document, and what was
    /// measured on the window or on the root's letters is measured without them.
    pub fn value(&mut self, css: &str, base: &str) -> String {
        let css = css.trim();
        let b = css.as_bytes();
        let mut out = String::with_capacity(css.len());
        let mut i = 0;
        while i < b.len() {
            match b[i] {
                b'/' if b.get(i + 1) == Some(&b'*') => i = quiet(css, i),
                b'"' | b'\'' => {
                    let e = quiet(css, i);
                    out.push_str(&css[i..e]);
                    i = e
                }
                c if c.is_ascii_whitespace() => {
                    if !out.ends_with(' ') {
                        out.push(' ')
                    }
                    i += 1
                }
                b'#' | b'@' => {
                    let e = word_end(css, i + 1);
                    out.push_str(&css[i..e]);
                    i = e
                }
                c if c.is_ascii_digit() || c == b'.' && b.get(i + 1).is_some_and(u8::is_ascii_digit) => {
                    let e = number_end(b, i);
                    let u = if starts_word(css, e) { word_end(css, e) } else { e };
                    self.length(&css[i..e], &css[e..u], &mut out);
                    i = u
                }
                _ if starts_word(css, i) => {
                    let e = word_end(css, i);
                    if css[i..e].eq_ignore_ascii_case("url") && b.get(e) == Some(&b'(') && let Some((raw, len)) = named(&css[i..]) {
                        let to = self.file(&raw, base);
                        out.push_str("url(\"");
                        out.push_str(&to.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', ""));
                        out.push_str("\")");
                        i += len
                    } else {
                        out.push_str(&css[i..e]);
                        i = e
                    }
                }
                _ => {
                    let e = i + css[i..].chars().next().map_or(1, char::len_utf8);
                    out.push_str(&css[i..e]);
                    i = e
                }
            }
        }
        out.trim().trim_end_matches(';').trim_end().into()
    }

    fn length(&self, n: &str, unit: &str, out: &mut String) {
        let v: f32 = n.parse().unwrap_or(0.0);
        let short = |v: f32| ((v * 1e4).round() / 1e4).to_string();
        match &*unit.to_ascii_lowercase() {
            "rem" if self.rem != 1.0 => out.push_str(&format!("{}rem", short(v * self.rem))),
            "vh" | "svh" | "lvh" | "dvh" => out.push_str(&format!("{}px", short(v * self.high / 100.0))),
            _ => {
                out.push_str(n);
                out.push_str(unit)
            }
        }
    }

    /// Where a picture is in the document, or on the web when it did not come: a page only asks for
    /// what it shows at this size.
    pub fn file(&mut self, raw: &str, base: &str) -> String {
        if let Some(b) = inside(raw) {
            return self.placed.picture(&b);
        }
        let Some(url) = address::join(base, raw) else { return raw.into() };
        let part = raw.find('#').map_or("", |i| &raw[i..]);
        match self.came.get(&url) {
            Some(b) => self.placed.picture(b) + part,
            None => url + part,
        }
    }
}

/// A sheet as the content of a `<style>`, which nothing in it may end.
pub(crate) fn held(css: String) -> String {
    let low = css.to_ascii_lowercase();
    if !low.contains("</style") {
        return css;
    }
    let mut safe = String::new();
    let mut from = 0;
    for (i, _) in low.match_indices("</style") {
        safe.push_str(&css[from..i]);
        safe.push_str("<\\/");
        from = i + 2
    }
    safe + &css[from..]
}

/// What a `data:` address holds, when it is worth a file of its own.
fn inside(raw: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    let raw = raw.trim();
    let data = raw.get(..5).filter(|d| d.eq_ignore_ascii_case("data:")).map(|_| &raw[5..])?;
    let (kind, words) = data.split_once(',')?;
    if words.len() < 2048 || !kind.trim_end().ends_with("base64") {
        return None;
    }
    let clean: String = address::decode(words).chars().filter(|c| !c.is_whitespace() && *c != '=').collect();
    base64::engine::general_purpose::STANDARD_NO_PAD.decode(clean).ok()
}

pub(crate) fn font_kind(b: &[u8]) -> Option<&'static str> {
    Some(match b.get(..4)? {
        b"wOF2" => "woff2",
        b"wOFF" => "woff",
        b"OTTO" => "otf",
        b"true" | [0, 1, 0, 0] => "ttf",
        _ => return None,
    })
}

/// Where the first part of a selector ends: before a blank, `>`, `+` or `~`.
fn part_end(s: &str) -> usize {
    let mut i = 0;
    while i < s.len() && !matches!(s.as_bytes()[i], b'>' | b'+' | b'~') && !s.as_bytes()[i].is_ascii_whitespace() {
        i = step(s, i)
    }
    i
}
fn names_root(part: &str) -> bool {
    let low = part.to_ascii_lowercase();
    low.contains(":root") || low.contains(":host") || word_end(&low, 0) == 4 && low.starts_with("html")
}
/// The attributes a part of a selector asks for.
fn attrs_of(part: &str) -> Vec<String> {
    let b = part.as_bytes();
    let (mut out, mut i) = (vec![], 0);
    while i < b.len() {
        if b[i] == b'[' {
            let from = i + 1 + (part[i + 1..].len() - part[i + 1..].trim_start().len());
            out.push(part[from..word_end(part, from)].to_ascii_lowercase())
        }
        i = step(part, i)
    }
    out
}

/// What an `@import` says after its address: its layer, then what it needs, then the screens it is for.
pub(crate) fn conditions(when: &str) -> (Option<&str>, &str, &str) {
    let (layer, when) = match when.get(..5).filter(|w| w.eq_ignore_ascii_case("layer")) {
        Some(_) if when[5..].starts_with('(') => {
            let e = close(when, 5);
            (Some(when[6..e].trim()), when.get(e + 1..).unwrap_or("").trim())
        }
        Some(_) if !when[5..].starts_with(|c: char| c.is_alphanumeric() || c == '-') => (Some(""), when[5..].trim()),
        _ => (None, when),
    };
    match when.get(..9).filter(|w| w.eq_ignore_ascii_case("supports(")) {
        Some(_) => {
            let e = close(when, 8);
            (layer, when[9..e].trim(), when.get(e + 1..).unwrap_or("").trim())
        }
        None => (layer, "", when),
    }
}

fn for_paper(media: &str) -> bool {
    media.trim().eq_ignore_ascii_case("print")
}

fn group(head: &str, items: Vec<Item>) -> Option<Item> {
    (!items.is_empty()).then(|| Item::Group(squeeze(head), items))
}

fn write(items: &[Item], level: usize, out: &mut String) {
    for i in items {
        out.extend(std::iter::repeat_n("  ", level));
        match i {
            Item::Rule(s, b) => out.push_str(&format!("{s} {{ {b} }}\n")),
            Item::Group(h, inside) => {
                out.push_str(&format!("{h} {{\n"));
                write(inside, level + 1, out);
                out.extend(std::iter::repeat_n("  ", level));
                out.push_str("}\n")
            }
        }
    }
}

/// A selector of a page, for its artboard: `html` is the artboard, `body` the element that stands for
/// it. They weigh what they weighed.
fn place(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'"' | b'\'' | b'/' | b'[' => {
                let e = match b[i] {
                    b'[' => (close(s, i) + 1).min(s.len()),
                    b'/' if b.get(i + 1) != Some(&b'*') => i + 1,
                    _ => quiet(s, i),
                };
                if b[i] != b'/' {
                    out.push_str(&s[i..e])
                }
                i = e
            }
            c if c.is_ascii_whitespace() => {
                if !out.ends_with(' ') {
                    out.push(' ')
                }
                i += 1
            }
            c @ (b'.' | b'#' | b':') => {
                let e = word_end(s, i + 1);
                let root = c == b':' && s[i + 1..e].eq_ignore_ascii_case("root");
                out.push_str(if root { ":scope" } else { &s[i..e] });
                i = e
            }
            _ if starts_word(s, i) => {
                let e = word_end(s, i);
                match &*s[i..e].to_ascii_lowercase() {
                    "html" => out.push_str("div:where(:scope)"),
                    "body" => out.push_str(&format!("div:where([{BODY}])")),
                    _ => out.push_str(&s[i..e]),
                }
                i = e
            }
            _ => {
                let e = i + s[i..].chars().next().map_or(1, char::len_utf8);
                out.push_str(&s[i..e]);
                i = e
            }
        }
    }
    out
}

// ---- reading

/// The rules of a sheet: what is before the brackets, and between them. Without any, a statement.
fn rules(css: &str) -> Vec<(&str, Option<&str>)> {
    let b = css.as_bytes();
    let mut out = vec![];
    let mut i = 0;
    while i < b.len() {
        // What old pages wrap their sheets in.
        if css[i..].starts_with("<!--") || css[i..].starts_with("-->") {
            i += if b[i] == b'<' { 4 } else { 3 };
            continue;
        }
        match b[i] {
            b'/' if b.get(i + 1) == Some(&b'*') => {
                i = quiet(css, i);
                continue;
            }
            c if c.is_ascii_whitespace() || c == b'}' || c == b';' => {
                i += 1;
                continue;
            }
            _ => {}
        }
        let from = i;
        while i < b.len() && !matches!(b[i], b'{' | b';' | b'}') {
            i = step(css, i)
        }
        let head = css[from..i].trim();
        if b.get(i) == Some(&b'{') {
            let e = close(css, i);
            out.push((head, Some(&css[i + 1..e])));
            i = e + 1
        } else {
            if head.starts_with('@') {
                out.push((head, None))
            }
            i += 1
        }
    }
    out
}

/// After what starts at `i`: a text in quotes, a comment, what is between brackets, or one letter.
fn step(s: &str, i: usize) -> usize {
    let b = s.as_bytes();
    match b[i] {
        b'"' | b'\'' => quiet(s, i),
        b'/' if b.get(i + 1) == Some(&b'*') => quiet(s, i),
        b'(' | b'[' | b'{' => (close(s, i) + 1).min(s.len()),
        b'\\' => escaped(s, i),
        _ => after(s, i),
    }
}
/// After the letter a `\` at `i` hides: the blank that ends its number is part of it, as in `a\2c _b`.
fn escaped(s: &str, i: usize) -> usize {
    let b = s.as_bytes();
    let digits = b[i + 1..].iter().take(6).take_while(|c| c.is_ascii_hexdigit()).count();
    match digits {
        0 => after(s, i + 1),
        n => i + 1 + n + usize::from(b.get(i + 1 + n).is_some_and(|c| c.is_ascii_whitespace())),
    }
}
fn after(s: &str, i: usize) -> usize {
    s.get(i..).and_then(|s| s.chars().next()).map_or(s.len(), |c| i + c.len_utf8())
}

/// After the comment or the text in quotes at `i`.
pub(crate) fn quiet(s: &str, i: usize) -> usize {
    let b = s.as_bytes();
    if b[i] == b'/' {
        return s[i + 2..].find("*/").map_or(s.len(), |e| i + 4 + e);
    }
    let mut k = i + 1;
    while k < b.len() && b[k] != b[i] {
        // A line that ends without its quote ends the text.
        if b[k] == b'\n' {
            return k;
        }
        k += if b[k] == b'\\' { 2 } else { 1 }
    }
    after(s, k.min(s.len()))
}

/// Where the bracket opened at `i` closes, the end when it does not.
pub(crate) fn close(s: &str, i: usize) -> usize {
    let b = s.as_bytes();
    // An address without quotes can hold any of the others.
    if b[i] == b'(' && i >= 3 && s.get(i - 3..i).is_some_and(|w| w.eq_ignore_ascii_case("url")) && !matches!(s[i + 1..].trim_start().as_bytes().first(), Some(b'"' | b'\'')) {
        return s[i..].find(')').map_or(s.len(), |e| i + e);
    }
    let mut open = vec![];
    let mut k = i;
    while k < b.len() {
        match b[k] {
            b'"' | b'\'' => {
                k = quiet(s, k);
                continue;
            }
            b'/' if b.get(k + 1) == Some(&b'*') => {
                k = quiet(s, k);
                continue;
            }
            b'\\' => {
                k = after(s, k + 1);
                continue;
            }
            b'(' if k > i && s.get(k.wrapping_sub(3)..k).is_some_and(|w| w.eq_ignore_ascii_case("url")) => {
                k = (close(s, k) + 1).min(s.len());
                continue;
            }
            c @ (b'(' | b'[' | b'{') => open.push(c),
            c @ (b')' | b']' | b'}') => {
                let of = match c {
                    b')' => b'(',
                    b']' => b'[',
                    _ => b'{',
                };
                if let Some(at) = open.iter().rposition(|o| *o == of) {
                    open.truncate(at);
                    if open.is_empty() {
                        return k;
                    }
                }
            }
            _ => {}
        }
        k += 1
    }
    s.len()
}

/// The parts between marks that are not between brackets or quotes.
pub(crate) fn split(s: &str, mark: u8) -> Vec<&str> {
    let b = s.as_bytes();
    let (mut out, mut from, mut i) = (vec![], 0, 0);
    while i < b.len() {
        if b[i] == mark {
            out.push(&s[from..i]);
            from = i + 1;
            i += 1
        } else {
            i = step(s, i)
        }
    }
    out.push(&s[from.min(s.len())..]);
    out
}

/// The address in `url(…)` or in quotes at the start, and where it ends.
pub(crate) fn named(s: &str) -> Option<(String, usize)> {
    let b = s.as_bytes();
    let from = if s.get(..4).is_some_and(|u| u.eq_ignore_ascii_case("url(")) { 4 } else { 0 };
    let at = from + (s[from..].len() - s[from..].trim_start().len());
    if matches!(b.get(at), Some(b'"' | b'\'')) {
        let e = quiet(s, at);
        let word = unescaped(s.get(at + 1..e.checked_sub(1)?).unwrap_or(""));
        let end = if from == 0 { e } else { s[e..].find(')').map_or(s.len(), |i| e + i + 1) };
        return Some((word, end));
    }
    if from == 0 {
        return None;
    }
    let e = s[at..].find(')').map_or(s.len(), |i| at + i);
    Some((unescaped(s[at..e].trim()), (e + 1).min(s.len())))
}

fn is_word(c: u8) -> bool {
    c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_') || c >= 128
}
/// Whether a name starts at `i`: `-1px` does not.
fn starts_word(s: &str, i: usize) -> bool {
    let b = s.as_bytes();
    let first = |i: usize| b.get(i).is_some_and(|c| c.is_ascii_alphabetic() || matches!(c, b'_' | b'\\') || *c >= 128);
    first(i) || b.get(i) == Some(&b'-') && (first(i + 1) || b.get(i + 1) == Some(&b'-'))
}
fn word_end(s: &str, mut i: usize) -> usize {
    let b = s.as_bytes();
    while i < b.len() {
        match b[i] {
            b'\\' => i = escaped(s, i),
            c if is_word(c) => i += 1,
            _ => break,
        }
    }
    i.min(b.len())
}
fn number_end(b: &[u8], mut i: usize) -> usize {
    let digits = |mut i: usize| {
        while b.get(i).is_some_and(u8::is_ascii_digit) {
            i += 1
        }
        i
    };
    i = digits(i);
    if b.get(i) == Some(&b'.') && b.get(i + 1).is_some_and(u8::is_ascii_digit) {
        i = digits(i + 1)
    }
    if matches!(b.get(i), Some(b'e' | b'E')) {
        let sign = i + 1 + matches!(b.get(i + 1), Some(b'+' | b'-')) as usize;
        if b.get(sign).is_some_and(u8::is_ascii_digit) {
            i = digits(sign)
        }
    }
    i
}

/// A name without its escapes: `md\:flex` is the class `md:flex`.
fn unescaped(s: &str) -> String {
    if !s.contains('\\') {
        return s.into();
    }
    let mut out = String::with_capacity(s.len());
    let mut it = s.chars().peekable();
    while let Some(c) = it.next() {
        if c != '\\' {
            out.push(c);
            continue;
        }
        let mut n = 0;
        let mut digits = 0;
        while let Some(d) = it.peek().and_then(|c| c.to_digit(16)).filter(|_| digits < 6) {
            n = n * 16 + d;
            digits += 1;
            it.next();
        }
        if digits > 0 {
            out.push(char::from_u32(n).filter(|c| *c != '\0').unwrap_or('\u{fffd}'));
            it.next_if(|c| c.is_ascii_whitespace());
        } else if let Some(c) = it.next().filter(|c| *c != '\n') {
            out.push(c)
        }
    }
    out
}

/// On one line, without comments.
fn squeeze(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = String::with_capacity(s.len());
    let mut i = 0;
    while i < b.len() {
        match b[i] {
            b'/' if b.get(i + 1) == Some(&b'*') => i = quiet(s, i),
            b'"' | b'\'' => {
                let e = quiet(s, i);
                out.push_str(&s[i..e]);
                i = e
            }
            c if c.is_ascii_whitespace() => {
                if !out.ends_with(' ') {
                    out.push(' ')
                }
                i += 1
            }
            _ => {
                let e = after(s, i);
                out.push_str(&s[i..e]);
                i = e
            }
        }
    }
    out.trim().into()
}

fn has_word(s: &str, w: &str) -> bool {
    !w.is_empty() && s.match_indices(w).any(|(i, _)| !s[..i].bytes().next_back().is_some_and(is_word) && !s[i + w.len()..].bytes().next().is_some_and(is_word))
}

/// The names `[…]` selectors of a sheet ask for: only these say something to a design.
pub(crate) fn asks_for(css: &str, attr: &str) -> bool {
    css.match_indices(attr).any(|(i, _)| css[..i].trim_end().ends_with('[') && !css[i + attr.len()..].bytes().next().is_some_and(is_word))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn used() -> Used {
        let set = |s: &str| s.split(' ').map(String::from).collect();
        Used { tags: set("body p a div"), classes: set("card md:flex w-1/2 a,_b"), ids: set("top"), attrs: set("data-x") }
    }
    fn root() -> Used {
        let set = |s: &str| s.split(' ').map(String::from).collect();
        Used { tags: set("html"), classes: set("dark card"), ids: set("doc"), attrs: set("data-theme lang") }
    }
    fn page(css: &str, came: &[(&str, &[u8])], rem: f32) -> (String, Vec<String>, Placed) {
        let (root, used, mut placed) = (root(), used(), Placed::default());
        let came = came.iter().map(|(u, b)| (u.to_string(), b.to_vec())).collect();
        let mut s = Sheets::new(&root, &used, &came, &mut placed, rem, 900.0);
        s.add(css, "https://a.b/css/x.css", "");
        let out = s.finish("k", true);
        let fonts = std::mem::take(&mut s.fonts);
        let at = out.find("    [data-kalka-web-body]").unwrap();
        (out[..out.find("@scope").unwrap()].to_string() + &out[at..][out[at..].find("  }\n").unwrap() + 4..], fonts, placed)
    }

    #[test]
    fn the_page_is_its_artboard() {
        let (s, ..) = page(":root{--a:1} html.dark body > .card, body p{color:red} .md\\:flex{display:flex} .no{color:red} .card .no, #top:hover{top:0} html{margin:0} [data-x=\"body\"] p{left:0} :is(html,body) p{top:1px} button::-moz-focus-inner{border:0} .w-1\\/2{width:50%} .a\\2c _b{top:2px}", &[], 1.0);
        for has in [
            "  :scope { --a:1 }\n",
            "  div:where(:scope).dark div:where([data-kalka-web-body]) > .card, div:where([data-kalka-web-body]) p { color:red }\n",
            "  .md\\:flex { display:flex }\n",
            "  .a\\2c _b { top:2px }\n",
            "  #top:hover { top:0 }\n",
            "  div:where(:scope) { margin:0 }\n",
            "  [data-x=\"body\"] p { left:0 }\n",
            "  :is(div:where(:scope),div:where([data-kalka-web-body])) p { top:1px }\n",
            "  .w-1\\/2 { width:50% }\n",
        ] {
            assert!(s.contains(has), "{has}\n{s}")
        }
        assert!(!s.contains(".no") && !s.contains("moz"), "{s}");
    }

    #[test]
    fn names_on_the_root_are_found() {
        let (s, ..) = page(".dark{--a:1} .dark p>a{top:0} .card{top:1px} [data-theme=x] p{top:2px} [data-x] p{top:3px} #doc.dark{top:4px} .dark .dark p{top:5px} p:is(.dark *){top:6px} html.dark p{top:7px} .card,.dark,.gone p{top:8px}", &[], 1.0);
        for has in [
            "  :where(:scope).dark { --a:1 }\n",
            "  :where(:scope).dark p>a { top:0 }\n",
            "  :where(:scope).card, .card { top:1px }\n",
            "  :where(:scope)[data-theme=x] p, [data-theme=x] p { top:2px }\n",
            "  [data-x] p { top:3px }\n",
            "  :where(:scope)#doc.dark { top:4px }\n",
            "  p:is(.dark *) { top:6px }\n",
            "  div:where(:scope).dark p { top:7px }\n",
            "  :where(:scope).card, .card, :where(:scope).dark { top:8px }\n",
        ] {
            assert!(s.contains(has), "{has}\n{s}")
        }
    }

    #[test]
    fn lengths_of_the_window_and_of_the_root() {
        let (s, ..) = page("p{margin:-1.5rem 2REM;height:calc(100vh - 1e1px);width:50vw;--h1rem:.5vh;content:'2rem' url(#a2rem);color:#1e3rem}", &[], 0.625);
        assert!(s.contains("margin:-0.9375rem 1.25rem;height:calc(900px - 1e1px);width:50vw;--h1rem:4.5px;content:'2rem' url(\"#a2rem\");color:#1e3rem"), "{s}");
    }

    #[test]
    fn files_come_in_the_document() {
        let png = b"\x89PNG one";
        let (s, fonts, placed) = page(
            "@import 'more.css' layer(base) screen; @font-face{font-family:\"A\";src:url(a.eot);src:url(a.eot?#x) format('embedded'),url(../a.woff2) format('woff2')} @font-face{font-family:B;src:url(b.woff2)} p{background:url( ../i.png ) , url('gone.png')} .no{background:url(../unused.png)}",
            &[("https://a.b/css/more.css", b"@charset 'utf-8'; a{background:url(../i.png)} </StYle>"), ("https://a.b/a.woff2", b"wOF2x"), ("https://a.b/i.png", png), ("https://a.b/unused.png", b"\x89PNG two")],
            1.0,
        );
        let at = format!("../{}", kalka_files::asset_path(png));
        assert!(s.contains(&format!("  @layer base {{\n    @media screen {{\n      a {{ background:url(\"{at}\") }}\n    }}\n  }}\n")), "{s}");
        assert!(s.contains(&format!("p {{ background:url(\"{at}\") , url(\"https://a.b/css/gone.png\") }}")), "{s}");
        assert!(!s.to_lowercase().contains("</style"));
        assert_eq!(fonts, [format!("@font-face {{\n  font-family: \"A\";\n  src: url(\"{}.woff2\");\n}}\n", kalka_files::sha1_hex(b"wOF2x"))]);
        assert_eq!(placed.0.len(), 2);
    }

    #[test]
    fn layers_keep_their_order_and_names_are_kept_when_used() {
        let (s, ..) = page("@layer theme, base; @layer utilities{@layer deep{p{top:0}} @media (hover:hover){a:hover{left:0}}} @layer base{p{top:1px}} @media print{p{top:2px}} @keyframes in{from{top:1vh}} @keyframes out{} .card{animation:in 1s} @property --used{syntax:'*'} a{top:var(--used)} @scope (.card){:scope p{top:3px} html{top:4px}}", &[], 1.0);
        assert!(s.starts_with("\n@layer kalka-reset, kalka-page, theme, base, utilities, utilities.deep;\n"), "{s}");
        assert!(s.contains("@keyframes in { from{top:9px} }\n") && !s.contains("out") && s.contains("@property --used"), "{s}");
        assert!(!s.contains("print") && s.contains("  @scope (.card) {\n    :scope p { top:3px }\n    html { top:4px }\n  }\n"), "{s}");
    }

    #[test]
    fn what_is_broken_ends() {
        for s in ["p{", "@media", "@import url(", "p{color:\"", "@import \"", "}}}p{top:0", "/*", "p{a:url(\"x", "\\", "p\\", "@layer(", "@import url(x) layer(", "é{é:é}", "p{content:'\\", "@import 'more.css' supports(", "p{--a:1\\", "@font-face{src:url(", "[", ":", "p{top:1e}"] {
            page(s, &[("https://a.b/css/more.css", b"@import 'more.css';p{top:0}")], 1.0);
        }
        page(&"@media a{".repeat(4000), &[], 1.0);
    }
}
