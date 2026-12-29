// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Contents written in Markdown: the fields above, in YAML, and the paragraphs below. Only what means the same
//! once written again can be changed; the rest is shown.
use super::markup::{Quote, Said};
use std::ops::Range;

/// A title, a paragraph, a line of a list.
#[derive(Clone, Debug, PartialEq)]
pub struct Block {
    /// What the page draws for it: `h2`, `p`, `li`.
    pub tag: String,
    /// Its words with their marks, without what makes it a title or a line.
    pub at: Range<usize>,
    /// With what makes it one, and the end of its last line.
    pub all: Range<usize>,
    /// The same as HTML, when nothing is lost by it.
    pub html: Option<String>,
}
#[derive(Clone, Debug, Default)]
pub struct Entry {
    pub said: Vec<Said>,
    pub blocks: Vec<Block>,
    /// Between the two `---`.
    pub front: Range<usize>,
    pub body: usize,
}
impl Entry {
    /// `code`: its words can hold components, as MDX.
    pub fn read(text: &str, code: bool) -> Entry {
        let mut e = Entry::default();
        let lead = if text.starts_with('\u{feff}') { 3 } else { 0 };
        if text[lead..].starts_with("---\n") || text[lead..].starts_with("---\r\n") {
            let start = lead + text[lead..].find('\n').map_or(0, |i| i + 1);
            let mut at = start;
            for l in text[start..].split_inclusive('\n') {
                if l.trim_end() == "---" {
                    e.front = start..at;
                    e.body = at + l.len();
                    break;
                }
                at += l.len()
            }
            if e.body > 0 {
                e.said = yaml(&text[e.front.clone()], start)
            }
        }
        e.blocks = blocks(text, e.body, code);
        e
    }
}

/// Settings written one on a line, those of a group further in.
pub fn yaml(text: &str, base: usize) -> Vec<Said> {
    let mut out = vec![];
    // How far in each group is, its name, how many lines of a list it has, and whether it is one of those lines.
    let mut groups: Vec<(usize, String, usize, bool)> = vec![];
    let mut at = base;
    let mut lines = text.split_inclusive('\n').peekable();
    while let Some(l) = lines.next() {
        let start = at;
        at += l.len();
        let bare = l.trim_end();
        let mut deep = bare.len() - bare.trim_start().len();
        let mut rest = bare.trim_start();
        if rest.is_empty() || rest.starts_with('#') {
            continue;
        }
        while groups.last().is_some_and(|g| g.0 > deep || g.0 == deep && !g.3 && !rest.starts_with("- ") && rest != "-") {
            groups.pop();
        }
        let mut name = groups.last().map(|g| g.1.clone()).unwrap_or_default();
        let join = |a: &str, b: &str| if a.is_empty() { b.to_string() } else { format!("{a}.{b}") };
        while let Some(r) = rest.strip_prefix("- ").or_else(|| (rest == "-").then_some("")) {
            let i = match groups.last_mut() {
                Some(g) if g.0 <= deep && !g.3 => {
                    g.2 += 1;
                    g.2 - 1
                }
                _ => break,
            };
            name = join(&name, &i.to_string());
            let gap = rest.len() - r.trim_start().len();
            deep += gap;
            rest = r.trim_start();
            groups.push((deep, name.clone(), 0, true))
        }
        if let Some((key, value)) = key(rest) {
            // What a line of a list holds is in the group of that line.
            let name = join(&name, &key);
            let value_at = start + (bare.len() - value.len());
            if value.is_empty() || value.starts_with('#') {
                groups.push((deep + 1, name, 0, false));
                // A list can begin as far as its name.
                if let Some(n) = lines.peek().filter(|n| n.trim_start().starts_with("- ")) {
                    let far = n.len() - n.trim_start().len();
                    if let Some(g) = groups.last_mut() {
                        g.0 = far.max(deep)
                    }
                }
            } else {
                one(value, value_at, &name, &mut out);
                if matches!(value.as_bytes()[0], b'|' | b'>') {
                    // The lines further in are its words.
                    while lines.peek().is_some_and(|n| n.trim().is_empty() || n.len() - n.trim_start().len() > deep) {
                        at += lines.next().map_or(0, str::len)
                    }
                    held(text, base, at, &mut out)
                } else if lines.peek().is_some_and(|n| !n.trim().is_empty() && n.len() - n.trim_start().len() > deep) {
                    // One value over several lines: only shown.
                    while lines.peek().is_some_and(|n| !n.trim().is_empty() && n.len() - n.trim_start().len() > deep) {
                        at += lines.next().map_or(0, str::len)
                    }
                    out.retain(|s: &Said| !s.name.starts_with(&format!("{name}.")));
                    if let Some(s) = out.last_mut().filter(|s| s.name == name) {
                        s.quote = Quote::Block
                    }
                    held(text, base, at, &mut out)
                }
            }
        } else if !rest.is_empty() && !name.is_empty() {
            one(rest, start + (bare.len() - rest.len()), &name, &mut out)
        }
    }
    out
}
/// The last value goes on to here.
fn held(text: &str, base: usize, to: usize, out: &mut [Said]) {
    if let Some(s) = out.last_mut().filter(|s| s.quote == Quote::Block) {
        let from = s.at.start - base;
        s.value = text[from..to - base].trim_end().into();
        s.at = s.at.start..s.at.start + s.value.len()
    }
}
fn key(l: &str) -> Option<(String, &str)> {
    let (k, rest) = match l.as_bytes().first()? {
        q @ (b'"' | b'\'') => {
            let end = l[1..].find(*q as char)? + 1;
            (l[1..end].to_string(), &l[end + 1..])
        }
        _ => {
            let i = l.find(':')?;
            (l[..i].trim_end().to_string(), &l[i..])
        }
    };
    let v = rest.trim_start().strip_prefix(':')?;
    (v.is_empty() || v.starts_with([' ', '\t'])).then(|| (k, v.trim_start()))
}
/// One value, or those of a list between brackets.
fn one(v: &str, at: usize, name: &str, out: &mut Vec<Said>) {
    let mut say = |name: String, range: Range<usize>, quote, value: String| out.push(Said { name, at: range, quote, value });
    match v.as_bytes()[0] {
        q @ (b'"' | b'\'') => {
            let b = v.as_bytes();
            let mut j = 1;
            while j < b.len() && (b[j] != q || q == b'\'' && b.get(j + 1) == Some(&q)) {
                j += 1 + (b[j] == q || q == b'"' && b[j] == b'\\') as usize
            }
            let inside = v.get(1..j).unwrap_or_default();
            let end = (j + 1).min(b.len());
            if j >= b.len() || !v[end..].trim_start().is_empty() && !v[end..].trim_start().starts_with('#') {
                say(name.into(), at..at + v.len(), Quote::Block, v.into())
            } else if q == b'\'' {
                say(name.into(), at..at + end, Quote::Single, inside.replace("''", "'"))
            } else {
                say(name.into(), at..at + end, Quote::Double, super::markup::meant(inside))
            }
        }
        b'[' if v.trim_end().ends_with(']') && !v.contains(['{', '\\']) => {
            let (b, mut i, mut n) = (v.as_bytes(), 1, 0);
            while i < b.len() - 1 {
                while i < b.len() && (b[i].is_ascii_whitespace() || b[i] == b',') {
                    i += 1
                }
                let from = i;
                let quote = b.get(i).copied().filter(|q| matches!(q, b'"' | b'\''));
                if let Some(q) = quote {
                    i += 1;
                    while i < b.len() && b[i] != q {
                        i += 1
                    }
                    i += 1
                }
                while i < b.len() && !matches!(b[i], b',' | b']') {
                    i += 1
                }
                if let Some(t) = v.get(from..i).map(str::trim_end).filter(|t| !t.is_empty()) {
                    one(t, at + from, &format!("{name}.{n}"), out);
                    n += 1
                }
                if b.get(i) == Some(&b']') {
                    break;
                }
            }
        }
        b'|' | b'>' | b'[' | b'{' | b'&' | b'*' | b'!' => say(name.into(), at..at + v.len(), Quote::Block, v.into()),
        _ => {
            let end = v.find(" #").unwrap_or(v.len());
            let v = v[..end].trim_end();
            say(name.into(), at..at + v.len(), Quote::Bare, v.into())
        }
    }
}

fn blocks(text: &str, from: usize, code: bool) -> Vec<Block> {
    let mut out: Vec<Block> = vec![];
    let mut at = from;
    let mut fence: Option<String> = None;
    // The paragraph being read, and whether what is above it lets it be one.
    let mut open = false;
    let mut raw = false;
    for l in text[from..].split_inclusive('\n') {
        let start = at;
        at += l.len();
        let line = l.trim_end();
        let bare = line.trim_start();
        let deep = line.len() - bare.len();
        if let Some(f) = &fence {
            if bare.starts_with(f.as_str()) && bare.trim_start_matches(&f[..1]).is_empty() {
                fence = None
            }
            continue;
        }
        if bare.is_empty() {
            (open, raw) = (false, false);
            continue;
        }
        if raw {
            continue;
        }
        if bare.starts_with("```") || bare.starts_with("~~~") {
            fence = Some(bare.chars().take_while(|c| *c == bare.as_bytes()[0] as char).collect());
            open = false;
            continue;
        }
        let level = bare.bytes().take_while(|b| *b == b'#').count();
        let begin = start + deep;
        if (1..=6).contains(&level) && bare[level..].starts_with(' ') && deep < 4 {
            let words = bare[level..].trim_start();
            let from = start + line.len() - words.len();
            out.push(block(text, &format!("h{level}"), from..from + words.trim_end_matches('#').trim_end().len(), begin..at, code));
            open = false;
            continue;
        }
        let mark = bare.strip_prefix(['-', '*', '+']).or_else(|| {
            let r = bare.trim_start_matches(|c: char| c.is_ascii_digit());
            (r.len() < bare.len()).then(|| r.strip_prefix(['.', ')'])).flatten()
        });
        if let Some(r) = mark.filter(|r| r.starts_with(' ')) {
            let words = r.trim_start();
            if words.starts_with("[ ] ") || words.starts_with("[x] ") || words.chars().all(|c| matches!(c, '-' | '*' | ' ')) {
                (open, raw) = (false, true);
                continue;
            }
            let from = start + line.len() - words.len();
            out.push(block(text, "li", from..start + line.len(), begin..at, code));
            open = true;
            continue;
        }
        // A line that belongs to the paragraph above.
        if open && !matches!(bare.as_bytes()[0], b'>' | b'|' | b'<') && !bare.chars().all(|c| matches!(c, '=' | '-' | '*' | '_')) {
            if let Some(b) = out.last_mut() {
                let tag = b.tag.clone();
                *b = block(text, &tag, b.at.start..start + line.len(), b.all.start..at, code)
            }
            continue;
        }
        if open && bare.chars().all(|c| c == '=' || c == '-') {
            if let Some(b) = out.last_mut() {
                b.tag = if bare.starts_with('=') { "h1" } else { "h2" }.into();
                b.all.end = at
            }
            open = false;
            continue;
        }
        // Tables, quotes, HTML, components, code by its margin: shown, and left alone.
        if deep >= 4 || matches!(bare.as_bytes()[0], b'>' | b'|' | b'<') || code && (bare.starts_with(['{']) || bare.starts_with("import ") || bare.starts_with("export ")) || bare.chars().all(|c| matches!(c, '-' | '*' | '_' | ' ')) || bare.starts_with('[') && bare.contains("]: ") {
            (open, raw) = (false, !bare.chars().all(|c| matches!(c, '-' | '*' | '_' | ' ')));
            continue;
        }
        out.push(block(text, "p", begin..start + line.len(), begin..at, code));
        open = true
    }
    out
}
fn block(text: &str, tag: &str, at: Range<usize>, all: Range<usize>, code: bool) -> Block {
    let words = &text[at.clone()];
    let html = html(words).filter(|h| marked(h, code).and_then(|m| html(&m)).as_ref() == Some(h));
    Block { tag: tag.into(), at, all, html }
}
/// What stands for something kept, by its number: the same as in the texts of the headless tools.
pub const KEPT: &str = "data-kalka-kept";
/// A piece of a whole text, for who edits all of it: one more than [`Block`] knows, a quotation, code, a picture, or
/// something only shown by its place.
#[derive(Clone, Debug, PartialEq)]
pub struct Part {
    /// Without the spaces before it and the lines after it.
    pub all: Range<usize>,
    /// `ul` and `ol` for a line of a list.
    pub list: &'static str,
    pub html: String,
}
/// All of a text, piece by piece, and what is kept in it as it is written.
pub fn parts(text: &str, from: usize, code: bool) -> (Vec<Part>, Vec<String>) {
    let (mut out, mut kept) = (vec![], vec![]);
    let mut at = from;
    let known = blocks(text, from, code);
    for b in &known {
        between(text, at..b.all.start, code, &mut out, &mut kept);
        let all = b.all.start..b.all.start + text[b.all.clone()].trim_end().len();
        let list = if b.tag != "li" { "" } else if text[all.clone()].starts_with(|c: char| c.is_ascii_digit()) { "ol" } else { "ul" };
        let html = match &b.html {
            Some(h) => format!("<{0}>{h}</{0}>", b.tag),
            None => match lone(&text[b.at.clone()]).filter(|_| list.is_empty()) {
                Some((src, alt)) => figure(&src, &alt),
                None => {
                    kept.push(text[b.at.clone()].to_string());
                    let (title, n) = (attribute(&text[b.at.clone()]), kept.len() - 1);
                    format!("<{0}><span {KEPT}=\"{n}\" title=\"{title}\"></span></{0}>", b.tag)
                }
            },
        };
        out.push(Part { all, list, html });
        at = b.all.end
    }
    between(text, at..text.len(), code, &mut out, &mut kept);
    (out, kept)
}
fn attribute(t: &str) -> String {
    escaped(&t.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect::<String>()).replace('"', "&quot;")
}
fn figure(src: &str, alt: &str) -> String {
    format!("<figure><img src=\"{}\" alt=\"{}\"></figure>", escaped(src).replace('"', "&quot;"), escaped(alt).replace('"', "&quot;"))
}
/// The address and the words of a picture that is alone.
fn lone(t: &str) -> Option<(String, String)> {
    let end = shut(t.strip_prefix('!')?)? + 1;
    let to = t[end + 1..].strip_prefix('(')?.strip_suffix(')')?;
    (!to.contains([' ', '(', ')', '<', '"', '\n'])).then(|| (to.to_string(), t[2..end].replace("\\]", "]").replace("\\[", "[")))
}
/// What is written between two paragraphs.
fn between(text: &str, all: Range<usize>, code: bool, out: &mut Vec<Part>, kept: &mut Vec<String>) {
    let mut at = all.start;
    let mut lines = text[all].split_inclusive('\n').peekable();
    while let Some(l) = lines.next() {
        let start = at + (l.len() - l.trim_start().len()).min(l.len());
        at += l.len();
        let bare = l.trim();
        if bare.is_empty() {
            continue;
        }
        let fence = bare.chars().next().filter(|c| matches!(c, '`' | '~')).map(|c| bare.chars().take_while(|x| *x == c).collect::<String>()).filter(|f| f.len() > 2);
        if let Some(f) = fence {
            let (deep, mut said, mut shut) = (l.len() - l.trim_start().len(), String::new(), false);
            for l in lines.by_ref() {
                at += l.len();
                if l.trim().starts_with(&f) && l.trim().trim_start_matches(&f[..1]).is_empty() {
                    shut = true;
                    break;
                }
                let lead = (l.len() - l.trim_start_matches(' ').len()).min(deep);
                said += &l[lead..]
            }
            let name = bare.trim_start_matches(&f[..1]).trim();
            let all = start..start + text[start..at].trim_end().len();
            // What more is said of the code is of the site: a title, lines to light.
            if !shut || name.contains([' ', '{', '"', '<']) {
                keep(text, all, out, kept);
                continue;
            }
            let class = if name.is_empty() { String::new() } else { format!(" class=\"language-{}\"", attribute(name)) };
            out.push(Part { all, list: "", html: format!("<pre><code{class}>{}</code></pre>", escaped(said.strip_suffix('\n').unwrap_or(&said))) });
            continue;
        }
        if bare.len() > 2 && ['-', '*', '_'].iter().any(|m| bare.chars().all(|c| c == *m || c == ' ')) {
            out.push(Part { all: start..start + bare.len(), list: "", html: "<hr>".into() });
            continue;
        }
        while lines.peek().is_some_and(|l| !l.trim().is_empty()) {
            at += lines.next().map_or(0, str::len)
        }
        let all = start..start + text[start..at].trim_end().len();
        let quoted: Option<Vec<&str>> = text[all.clone()].lines().map(|l| l.trim_start().strip_prefix('>').map(|l| l.strip_prefix(' ').unwrap_or(l))).collect();
        if let Some(q) = quoted {
            let inner = q.join("\n");
            let (all_in, kept_in) = parts(&inner, 0, code);
            if kept_in.is_empty() && !all_in.is_empty() {
                out.push(Part { all, list: "", html: format!("<blockquote>{}</blockquote>", joined(&all_in)) });
                continue;
            }
        }
        keep(text, all, out, kept)
    }
}
fn keep(text: &str, all: Range<usize>, out: &mut Vec<Part>, kept: &mut Vec<String>) {
    out.push(Part { list: "", html: format!("<div {KEPT}=\"{}\" title=\"{}\"></div>", kept.len(), attribute(&text[all.clone()])), all: all.clone() });
    kept.push(text[all].to_string())
}
/// The pieces as one page, their lines in lists.
pub fn joined(all: &[Part]) -> String {
    let (mut out, mut list) = (String::new(), "");
    for p in all {
        if p.list != list {
            if !list.is_empty() {
                out += &format!("</{list}>")
            }
            if !p.list.is_empty() {
                out += &format!("<{}>", p.list)
            }
            list = p.list
        }
        out += &p.html
    }
    if list.is_empty() { out } else { format!("{out}</{list}>") }
}
fn escaped(t: &str) -> String {
    t.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}
/// Words with the marks of Markdown, as HTML. Nothing when some are not known here.
pub fn html(t: &str) -> Option<String> {
    let (mut out, mut i) = (String::new(), 0);
    let b = t.as_bytes();
    while i < b.len() {
        let rest = &t[i..];
        match b[i] {
            b'\\' if b.get(i + 1).is_some_and(u8::is_ascii_punctuation) => {
                out += &escaped(&rest[1..2]);
                i += 2
            }
            b'`' if !rest.starts_with("``") => {
                let end = rest[1..].find('`')? + 1;
                out += &format!("<code>{}</code>", escaped(&rest[1..end]));
                i += end + 1
            }
            b'*' | b'_' => {
                let c = b[i] as char;
                let n = rest.bytes().take_while(|x| *x == b[i]).count();
                let mark: String = std::iter::repeat_n(c, n).collect();
                // Inside a word a line is a line.
                let inside = c == '_' && i > 0 && b[i - 1].is_ascii_alphanumeric();
                if inside || rest[n..].starts_with([' ', '\n']) || rest.len() == n {
                    out += &mark;
                    i += n;
                    continue;
                }
                if n > 2 {
                    return None;
                }
                let mut from = n;
                let end = loop {
                    let e = from + rest[from..].find(&mark)?;
                    // Neither a stronger mark, nor one that opens.
                    let long = rest[e..].bytes().take_while(|x| *x == b[i]).count();
                    if long == n && !rest[..e].ends_with([' ', '\n', '\\']) {
                        break e;
                    }
                    from = e + long
                };
                let tag = if n == 2 { "strong" } else { "em" };
                out += &format!("<{tag}>{}</{tag}>", html(&rest[n..end])?);
                i += end + n
            }
            b'[' => {
                let end = shut(rest)?;
                let to = rest[end + 1..].strip_prefix('(')?;
                let stop = to.find(')')?;
                let address = &to[..stop];
                if address.contains([' ', '(', '<', '"']) {
                    return None;
                }
                out += &format!("<a href=\"{}\">{}</a>", escaped(address).replace('"', "&quot;"), html(&rest[1..end])?);
                i += end + 1 + 1 + stop + 1
            }
            b'!' if rest.starts_with("![") => return None,
            b'<' | b'~' if rest.starts_with("~~") || rest[1..].starts_with(|c: char| c.is_alphabetic() || c == '/' || c == '!') => return None,
            b'&' if rest[1..].find(';').is_some_and(|e| e < 9 && rest[1..=e].chars().all(|c| c.is_ascii_alphanumeric() || c == '#')) => return None,
            // Two spaces at the end of a line are a new line.
            b' ' if rest.trim_start_matches(' ').starts_with('\n') && rest.starts_with("  ") => return None,
            b':' if rest.starts_with("://") => return None,
            b'\n' => {
                out.push('\n');
                i += 1
            }
            _ => {
                let c = rest.chars().next()?;
                out += &escaped(&c.to_string());
                i += c.len_utf8()
            }
        }
    }
    Some(out)
}
fn shut(t: &str) -> Option<usize> {
    let mut deep = 0;
    for (i, c) in t.char_indices() {
        match c {
            '[' => deep += 1,
            ']' => {
                deep -= 1;
                if deep == 0 {
                    return Some(i);
                }
            }
            _ => {}
        }
    }
    None
}
/// The other way round. The words that would be read as marks get a `\`, the others are left as one types them.
pub fn marked(h: &str, code: bool) -> Option<String> {
    marked_with(h, code, &[])
}
/// With what is kept in the text by its number.
pub fn marked_with(h: &str, code: bool, kept: &[String]) -> Option<String> {
    let mut out = String::new();
    let mut ends: Vec<(String, String)> = vec![];
    let mut rest = h;
    while !rest.is_empty() {
        if let Some(tag) = rest.strip_prefix('<') {
            let end = tag.find('>')?;
            let (inside, after) = (&tag[..end], &tag[end + 1..]);
            rest = after;
            if let Some(name) = inside.strip_prefix('/') {
                let (was, close) = ends.pop()?;
                if was != name.trim() {
                    return None;
                }
                out += &close;
                continue;
            }
            let name = inside.split([' ', '/']).next()?.to_ascii_lowercase();
            match name.as_str() {
                "b" | "strong" => {
                    out += "**";
                    ends.push((inside.split(' ').next()?.into(), "**".into()))
                }
                "i" | "em" => {
                    out.push('*');
                    ends.push((inside.split(' ').next()?.into(), "*".into()))
                }
                "code" => {
                    let end = rest.find("</code>")?;
                    let words = plain(&rest[..end]);
                    if words.contains('`') || rest[..end].contains('<') {
                        return None;
                    }
                    out += &format!("`{words}`");
                    rest = &rest[end + 7..]
                }
                "a" => {
                    let open = format!("<{inside}>");
                    let href = crate::tree::attributes(&open).into_iter().find(|a| a.0 == "href").map(|a| plain(&open[a.1]))?;
                    out.push('[');
                    ends.push(("a".into(), format!("]({})", href.replace(' ', "%20").replace('(', "%28").replace(')', "%29"))))
                }
                "span" => {
                    let open = format!("<{inside}>");
                    if let Some(n) = crate::tree::attributes(&open).into_iter().find(|a| a.0 == KEPT).map(|a| open[a.1].to_string()) {
                        out += kept.get(n.parse::<usize>().ok()?)?
                    }
                    ends.push(("span".into(), String::new()))
                }
                "br" => out += "\\\n",
                _ => return None,
            }
            continue;
        }
        let end = rest.find('<').unwrap_or(rest.len());
        let words = plain(&rest[..end]);
        for (i, c) in words.char_indices() {
            let near = |c: Option<char>| c.is_some_and(char::is_alphanumeric);
            let mark = match c {
                '\\' | '`' | '[' | ']' => true,
                '*' => !(words[i + 1..].starts_with(' ') && (i == 0 || words[..i].ends_with(' '))),
                '_' => !(near(words[..i].chars().next_back()) && near(words[i + 1..].chars().next())),
                '<' => words[i + 1..].starts_with(|c: char| c.is_alphabetic() || c == '/' || c == '!'),
                '{' => code,
                '#' | '>' | '+' | '-' => out.is_empty() && words[i + 1..].starts_with([' ', '#']),
                '.' => !out.is_empty() && out.chars().all(|c| c.is_ascii_digit()) && words[i + 1..].starts_with(' '),
                _ => false,
            };
            if mark {
                out.push('\\')
            }
            out.push(c)
        }
        rest = &rest[end..]
    }
    ends.is_empty().then_some(out)
}
/// The words of some HTML, every space kept.
pub fn plain(t: &str) -> String {
    let mut out = String::new();
    let mut rest = t;
    while let Some(i) = rest.find('&') {
        out += &rest[..i];
        match rest[i..].find(';').filter(|e| *e < 10) {
            Some(e) => {
                let one = crate::one_line(&rest[i..i + e + 1]);
                out += if one.is_empty() { "\u{a0}" } else { &one };
                rest = &rest[i + e + 1..]
            }
            None => {
                out.push('&');
                rest = &rest[i + 1..]
            }
        }
    }
    out + rest
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fields_of_an_entry_are_read() {
        let text = "---\ntitle: 'It''s here' # note\ndate: 2026-12-26\ntags: [a, \"b, c\"]\nhero:\n  src: ../a.png\n  alt: \"A \\\"b\\\"\"\nauthors:\n- name: Ann\n  role: Dev\n- name: Bo\nmore:\n  - x\n  - y\nabout: >\n  long\n  words\nurl: https://a.b/c\ndraft: false\nnone:\n---\nHi\n";
        let e = Entry::read(text, false);
        let said: Vec<(&str, &str)> = e.said.iter().map(|s| (s.name.as_str(), s.value.as_str())).collect();
        assert_eq!(said, [("title", "It's here"), ("date", "2026-12-26"), ("tags.0", "a"), ("tags.1", "b, c"), ("hero.src", "../a.png"), ("hero.alt", "A \"b\""), ("authors.0.name", "Ann"), ("authors.0.role", "Dev"), ("authors.1.name", "Bo"), ("more.0", "x"), ("more.1", "y"), ("about", ">\n  long\n  words"), ("url", "https://a.b/c"), ("draft", "false")]);
        assert_eq!(e.said.iter().map(|s| &text[s.at.clone()]).take(4).collect::<Vec<_>>(), ["'It''s here'", "2026-12-26", "a", "\"b, c\""]);
        assert_eq!(&text[e.body..], "Hi\n");
    }
    #[test]
    fn the_paragraphs_of_an_entry_are_read() {
        let text = "import A from './a'\n\n# One **big** title #\n\nSome *words* with [a link](/x) and `code <b>`,\non two lines.\n\n- first\n- second\n  goes on\n\n1. one\n\n```js\n# no\n\nno\n```\n\n| a | b |\n|---|---|\n| c | d |\n\n<div>\nno\n</div>\n\n> quoted\n\nTitle\n===\n\n![pic](a.png)\n\n---\n\nsnake_case & 2 * 3 < 4\n";
        let e = Entry::read(text, true);
        let all: Vec<(&str, Option<&str>)> = e.blocks.iter().map(|b| (b.tag.as_str(), b.html.as_deref())).collect();
        assert_eq!(
            all,
            [
                ("h1", Some("One <strong>big</strong> title")),
                ("p", Some("Some <em>words</em> with <a href=\"/x\">a link</a> and <code>code &lt;b&gt;</code>,\non two lines.")),
                ("li", Some("first")),
                ("li", Some("second\n  goes on")),
                ("li", Some("one")),
                ("h1", Some("Title")),
                ("p", None),
                ("p", Some("snake_case &amp; 2 * 3 &lt; 4"))
            ]
        );
    }
    #[test]
    fn words_mean_the_same_once_written() {
        for h in ["a *b* c", "1. a", "# a", "- a", "[a](b)", "a_b_ _c_", "\\ `x`", "a &lt;b&gt; c", "{x}", "**", "a<strong> b </strong>", "x<em>y</em>z", "<a href=\"/a b(c)\">x</a>", "2 * 3 * 4"] {
            let m = marked(h, true).unwrap();
            // What an editor gives with a space inside its bold has none there in Markdown.
            if !h.contains(" </strong>") && !h.contains("a b(c)") {
                assert_eq!(html(&m).as_deref(), Some(h), "{m}")
            }
        }
        assert_eq!(marked("<a href=\"/a b(c)\">x</a>", false).as_deref(), Some("[x](/a%20b%28c%29)"));
        assert_eq!(marked("<b>x", false), None);
        assert_eq!(marked("<img src=x>", false), None);
    }
}
