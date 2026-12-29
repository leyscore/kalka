//! Reading HTML (and XML for .xht and .svg files).
use crate::dom::*;
use crate::entities::ENTITIES;

#[derive(Debug, Clone)]
enum Tok {
    Start { name: String, attrs: Vec<(String, String)>, close: bool },
    End(String),
    Text(String),
    Comment,
    Doctype { name: String, public: Option<String>, system: Option<String> },
    Pi(String),
    Eof,
}

struct Lexer<'a> {
    s: &'a [u8],
    src: &'a str,
    i: usize,
    xml: bool,
    raw: Option<String>,
    cdata: bool,
}

fn ws(c: u8) -> bool {
    matches!(c, b' ' | b'\n' | b'\t' | b'\r' | 12)
}

pub fn decode_entities(s: &str, attr: bool, extra: &[(String, String)]) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let b = s.as_bytes();
    let mut o = String::with_capacity(s.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] != b'&' {
            let j = s[i..].find('&').map(|x| x + i).unwrap_or(b.len());
            o.push_str(&s[i..j]);
            i = j;
            continue;
        }
        if i + 1 < b.len() && b[i + 1] == b'#' {
            let hex = i + 2 < b.len() && (b[i + 2] | 32) == b'x';
            let st = if hex { i + 3 } else { i + 2 };
            let mut j = st;
            while j < b.len() && (if hex { b[j].is_ascii_hexdigit() } else { b[j].is_ascii_digit() }) {
                j += 1
            }
            if j > st {
                let v = u32::from_str_radix(&s[st..j], if hex { 16 } else { 10 }).unwrap_or(0xfffd);
                const W: [u32; 32] = [
                    0x20ac, 0x81, 0x201a, 0x192, 0x201e, 0x2026, 0x2020, 0x2021, 0x2c6, 0x2030, 0x160, 0x2039, 0x152, 0x8d, 0x17d, 0x8f, 0x90,
                    0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014, 0x2dc, 0x2122, 0x161, 0x203a, 0x153, 0x9d, 0x17e, 0x178,
                ];
                let v = if (0x80..0xa0).contains(&v) { W[v as usize - 0x80] } else { v };
                o.push(if v == 0 { '\u{fffd}' } else { char::from_u32(v).unwrap_or('\u{fffd}') });
                i = if j < b.len() && b[j] == b';' { j + 1 } else { j };
                continue;
            }
            o.push('&');
            i += 1;
            continue;
        }
        let mut j = i + 1;
        while j < b.len() && b[j].is_ascii_alphanumeric() {
            j += 1
        }
        let semi = j < b.len() && b[j] == b';';
        if semi {
            if let Some(e) = extra.iter().find(|e| e.0 == s[i + 1..j]) {
                o.push_str(&e.1);
                i = j + 1;
                continue;
            }
            if let Ok(k) = ENTITIES.binary_search_by(|e| e.0.cmp(&s[i + 1..j + 1])) {
                o.push_str(ENTITIES[k].1);
                i = j + 1;
                continue;
            }
        }
        let mut found = false;
        let mut e = j;
        while e > i + 1 {
            if let Ok(k) = ENTITIES.binary_search_by(|x| x.0.cmp(&s[i + 1..e])) {
                if attr && e < b.len() && (b[e] == b'=' || b[e].is_ascii_alphanumeric()) {
                    break;
                }
                o.push_str(ENTITIES[k].1);
                i = e;
                found = true;
                break;
            }
            e -= 1;
        }
        if !found {
            o.push('&');
            i += 1;
        }
    }
    o
}

/// Annotation of a formula written in HTML.
fn written_html(e: &Elem) -> bool {
    e.ns == Ns::MathMl && e.name == "annotation-xml" && e.attr("encoding").is_some_and(|v| v.eq_ignore_ascii_case("text/html") || v.eq_ignore_ascii_case("application/xhtml+xml"))
}
impl<'a> Lexer<'a> {
    fn starts(&self, t: &str) -> bool {
        self.s[self.i..].len() >= t.len() && self.s[self.i..self.i + t.len()].eq_ignore_ascii_case(t.as_bytes())
    }
    fn next(&mut self, ents: &mut Vec<(String, String)>) -> Tok {
        if let Some(r) = self.raw.take() {
            let mut j = self.i;
            let pat = r.as_bytes();
            let end = loop {
                match self.src[j..].find("</") {
                    None => break self.s.len(),
                    Some(k) => {
                        let a = j + k + 2;
                        if self.s.len() >= a + pat.len()
                            && self.s[a..a + pat.len()].eq_ignore_ascii_case(pat)
                            && self.s.get(a + pat.len()).is_none_or(|&c| ws(c) || c == b'>' || c == b'/')
                        {
                            break j + k;
                        }
                        j = a;
                    }
                }
            };
            let t = &self.src[self.i..end];
            self.i = end;
            if !t.is_empty() {
                return Tok::Text(if r == "title" || r == "textarea" { decode_entities(t, false, ents) } else { t.to_string() });
            }
        }
        if self.i >= self.s.len() {
            return Tok::Eof;
        }
        if self.s[self.i] != b'<' {
            let j = self.src[self.i..].find('<').map(|x| x + self.i).unwrap_or(self.s.len());
            let t = decode_entities(&self.src[self.i..j], false, ents);
            self.i = j;
            return Tok::Text(t);
        }
        if self.starts("<!--") {
            let from = self.i + 4;
            if !self.xml && (self.src[from..].starts_with('>') || self.src[from..].starts_with("->")) {
                self.i = from + self.src[from..].find('>').unwrap() + 1;
                return Tok::Comment;
            }
            let a = self.src[from..].find("-->").map(|x| x + 3);
            // Only looked for before the normal end: elsewhere, the whole page would be read again at each comment
            let b = self.src[from..a.map_or(self.s.len(), |a| from + a)].find("--!>").map(|x| x + 4);
            let e = [a, b].into_iter().flatten().min();
            self.i = e.map(|x| from + x).unwrap_or(self.s.len());
            return Tok::Comment;
        }
        if (self.xml || self.cdata) && self.starts("<![CDATA[") {
            let from = self.i + 9;
            let e = self.src[from..].find("]]>").map(|x| x + from).unwrap_or(self.s.len());
            self.i = (e + 3).min(self.s.len());
            return Tok::Text(self.src[from..e].to_string());
        }
        if self.starts("<!doctype") {
            let from = self.i + 9;
            let mut depth = 0;
            let mut j = from;
            let mut q = 0u8;
            while j < self.s.len() {
                let c = self.s[j];
                if q != 0 {
                    if c == q {
                        q = 0
                    }
                } else if c == b'"' || c == b'\'' {
                    q = c
                } else if c == b'[' && self.xml {
                    depth += 1
                } else if c == b']' && self.xml {
                    depth -= 1
                } else if c == b'>' && depth == 0 {
                    break;
                }
                j += 1;
            }
            let body = &self.src[from..j.min(self.s.len())];
            self.i = (j + 1).min(self.s.len());
            if let Some(k) = body.find('[') {
                // Entities declared in the internal subset
                let mut r = &body[k..];
                while let Some(e) = r.find("<!ENTITY") {
                    r = &r[e + 8..];
                    let t = r.trim_start();
                    let n: String = t.chars().take_while(|c| !c.is_whitespace()).collect();
                    let rest = t[n.len()..].trim_start();
                    if let Some(qc) = rest.chars().next().filter(|c| *c == '"' || *c == '\'') {
                        if let Some(z) = rest[1..].find(qc) {
                            ents.push((n, decode_entities(&rest[1..1 + z], false, &[])));
                        }
                    }
                }
            }
            let name: String = body.trim_start().chars().take_while(|c| !c.is_whitespace() && *c != '[').collect();
            let quoted: Vec<String> = {
                let mut v = vec![];
                let mut r = body.split('[').next().unwrap_or("");
                while let Some(a) = r.find(['"', '\'']) {
                    let qc = r.as_bytes()[a] as char;
                    let rest = &r[a + 1..];
                    let z = rest.find(qc).unwrap_or(rest.len());
                    v.push(rest[..z].to_string());
                    r = &rest[(z + 1).min(rest.len())..];
                }
                v
            };
            let up = body.to_ascii_uppercase();
            let is_pub = up.contains("PUBLIC");
            let (public, system) = if is_pub {
                (quoted.first().cloned(), quoted.get(1).cloned())
            } else if up.contains("SYSTEM") {
                (None, quoted.first().cloned())
            } else {
                (None, None)
            };
            return Tok::Doctype { name: name.to_ascii_lowercase(), public, system };
        }
        if self.starts("<?") {
            let e = if self.xml { self.src[self.i..].find("?>").map(|x| x + 2) } else { self.src[self.i..].find('>').map(|x| x + 1) };
            let st = self.i + 2;
            self.i = e.map(|x| self.i + x).unwrap_or(self.s.len());
            return Tok::Pi(self.src[st.min(self.i)..self.i].to_string());
        }
        if self.starts("<!") {
            let e = self.src[self.i..].find('>').map(|x| x + self.i + 1).unwrap_or(self.s.len());
            self.i = e;
            return Tok::Comment;
        }
        let end = self.s.get(self.i + 1) == Some(&b'/');
        let mut j = self.i + 1 + end as usize;
        let ok = self.s.get(j).is_some_and(|c| c.is_ascii_alphabetic() || (self.xml && (*c == b'_' || *c >= 128)));
        if !ok {
            if end && self.i + 2 < self.s.len() {
                let e = self.src[self.i..].find('>').map(|x| x + self.i + 1).unwrap_or(self.s.len());
                self.i = e;
                return Tok::Comment;
            }
            self.i += 1;
            return Tok::Text("<".into());
        }
        let st = j;
        while j < self.s.len() && !ws(self.s[j]) && self.s[j] != b'>' && self.s[j] != b'/' {
            j += 1
        }
        let mut name = self.src[st..j].to_string();
        if !self.xml {
            name.make_ascii_lowercase()
        }
        let mut attrs: Vec<(String, String)> = vec![];
        let mut close = false;
        loop {
            while j < self.s.len() && (ws(self.s[j]) || self.s[j] == b'/') {
                close = self.s[j] == b'/';
                j += 1
            }
            if j >= self.s.len() {
                self.i = j;
                return if self.xml { Tok::Eof } else { Tok::Comment };
            }
            if self.s[j] == b'>' {
                j += 1;
                break;
            }
            close = false;
            let a = j;
            j += 1;
            while j < self.s.len() && !ws(self.s[j]) && !matches!(self.s[j], b'=' | b'>' | b'/') {
                j += 1
            }
            let mut n = self.src[a..j].to_string();
            if !self.xml {
                n.make_ascii_lowercase()
            }
            while j < self.s.len() && ws(self.s[j]) {
                j += 1
            }
            let mut v = String::new();
            if j < self.s.len() && self.s[j] == b'=' {
                j += 1;
                while j < self.s.len() && ws(self.s[j]) {
                    j += 1
                }
                if j < self.s.len() && (self.s[j] == b'"' || self.s[j] == b'\'') {
                    let q = self.s[j];
                    let a = j + 1;
                    j = a;
                    while j < self.s.len() && self.s[j] != q {
                        j += 1
                    }
                    v = decode_entities(&self.src[a..j], true, ents);
                    j = (j + 1).min(self.s.len());
                } else {
                    let a = j;
                    while j < self.s.len() && !ws(self.s[j]) && self.s[j] != b'>' {
                        j += 1
                    }
                    v = decode_entities(&self.src[a..j], true, ents);
                }
            }
            if !attrs.iter().any(|x| x.0 == n) {
                attrs.push((n, v))
            }
        }
        self.i = j;
        if end {
            Tok::End(name)
        } else {
            Tok::Start { name, attrs, close }
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Mode {
    Initial,
    BeforeHtml,
    BeforeHead,
    InHead,
    AfterHead,
    InBody,
    InTable,
    InCaption,
    InColgroup,
    InTbody,
    InRow,
    InCell,
    InTemplate,
    AfterBody,
}

struct Builder<'a> {
    dom: Dom,
    lx: Lexer<'a>,
    open: Vec<NodeId>,
    /// None = marker
    fmt: Vec<Option<NodeId>>,
    mode: Mode,
    tmodes: Vec<Mode>,
    head: Option<NodeId>,
    form: Option<NodeId>,
    foster: bool,
    skip_nl: bool,
    frameset_ok: bool,
}

const SCOPE: &[&str] = &["applet", "caption", "html", "table", "td", "th", "marquee", "object", "template", "select"];
const SPECIAL: &[&str] = &[
    "address", "applet", "area", "article", "aside", "base", "basefont", "bgsound", "blockquote", "body", "br", "button", "caption", "center",
    "col", "colgroup", "dd", "details", "dir", "div", "dl", "dt", "embed", "fieldset", "figcaption", "figure", "footer", "form", "frame",
    "frameset", "h1", "h2", "h3", "h4", "h5", "h6", "head", "header", "hgroup", "hr", "html", "iframe", "img", "input", "li", "link", "listing",
    "main", "marquee", "menu", "meta", "nav", "noembed", "noframes", "noscript", "object", "ol", "p", "param", "plaintext", "pre", "script",
    "search", "section", "select", "source", "style", "summary", "table", "tbody", "td", "template", "textarea", "tfoot", "th", "thead", "title",
    "tr", "track", "ul", "wbr", "xmp",
];
const FORMATTING: &[&str] = &["a", "b", "big", "code", "em", "font", "i", "nobr", "s", "small", "strike", "strong", "tt", "u"];

impl<'a> Builder<'a> {
    fn cur(&self) -> NodeId {
        *self.open.last().unwrap_or(&0)
    }
    fn cur_is(&self, n: &str) -> bool {
        self.dom.is_html(self.cur(), n)
    }
    fn is_any(&self, n: NodeId, l: &[&str]) -> bool {
        self.dom.elem(n).is_some_and(|e| e.ns == Ns::Html && l.contains(&e.name.as_str()))
    }
    fn place(&self) -> (NodeId, Option<NodeId>) {
        let t = self.cur();
        if self.foster && self.is_any(t, &["table", "tbody", "tfoot", "thead", "tr"]) {
            if let Some(k) = self.open.iter().rposition(|&n| self.dom.is_html(n, "table")) {
                if let Some(tp) = self.open.iter().rposition(|&n| self.dom.is_html(n, "template")) {
                    if tp > k {
                        return (self.open[tp], None);
                    }
                }
                let table = self.open[k];
                return match self.dom.nodes[table].parent {
                    Some(p) => (p, Some(table)),
                    None => (self.open[k - 1], None),
                };
            }
        }
        (t, None)
    }
    fn put(&mut self, n: NodeId) {
        let (p, b) = self.place();
        match b {
            Some(b) => self.dom.insert_before(p, n, b),
            None => self.dom.append(p, n),
        }
    }
    fn text(&mut self, t: &str) {
        if t.is_empty() {
            return;
        }
        let (p, b) = self.place();
        let prev = match b {
            Some(b) => {
                let i = self.dom.nodes[p].children.iter().position(|&c| c == b).unwrap();
                if i > 0 { Some(self.dom.nodes[p].children[i - 1]) } else { None }
            }
            None => self.dom.nodes[p].children.last().copied(),
        };
        if let Some(l) = prev {
            if let Kind::Text(s) = &mut self.dom.nodes[l].kind {
                s.push_str(t);
                return;
            }
        }
        let n = self.dom.push(Kind::Text(t.to_string()));
        self.put(n);
    }
    fn insert(&mut self, name: &str, attrs: Vec<(String, String)>) -> NodeId {
        self.insert_ns(name, attrs, Ns::Html)
    }
    fn insert_ns(&mut self, name: &str, attrs: Vec<(String, String)>, ns: Ns) -> NodeId {
        let n = self.dom.push(Kind::Element(Elem { name: name.into(), ns, attrs }));
        self.put(n);
        self.open.push(n);
        n
    }
    fn in_scope_with(&self, names: &[&str], extra: &[&str]) -> bool {
        for &n in self.open.iter().rev() {
            let Some(e) = self.dom.elem(n) else { return false };
            if e.ns == Ns::Html {
                if names.contains(&e.name.as_str()) {
                    return true;
                }
                if SCOPE.contains(&e.name.as_str()) || extra.contains(&e.name.as_str()) {
                    return false;
                }
            } else if matches!(e.name.as_str(), "foreignObject" | "desc" | "title" | "mi" | "mo" | "mn" | "ms" | "mtext" | "annotation-xml") {
                return false;
            }
        }
        false
    }
    fn in_scope(&self, n: &str) -> bool {
        self.in_scope_with(&[n], &[])
    }
    fn in_table_scope(&self, names: &[&str]) -> bool {
        for &n in self.open.iter().rev() {
            if self.is_any(n, names) {
                return true;
            }
            if self.is_any(n, &["html", "table", "template"]) {
                return false;
            }
        }
        false
    }
    fn implied(&mut self, except: &str) {
        while self.is_any(self.cur(), &["dd", "dt", "li", "optgroup", "option", "p", "rb", "rp", "rt", "rtc"]) && !self.cur_is(except) {
            self.open.pop();
        }
    }
    fn pop_until(&mut self, names: &[&str]) {
        while let Some(n) = self.open.pop() {
            if self.is_any(n, names) || self.open.is_empty() {
                break;
            }
        }
    }
    fn close_p(&mut self) {
        if self.in_scope_with(&["p"], &["button"]) {
            self.implied("p");
            self.pop_until(&["p"]);
        }
    }
    fn clear_fmt(&mut self) {
        while let Some(x) = self.fmt.pop() {
            if x.is_none() {
                break;
            }
        }
    }
    fn reconstruct(&mut self) {
        let Some(Some(l)) = self.fmt.last().copied() else { return };
        if self.open.contains(&l) {
            return;
        }
        let mut i = self.fmt.len() - 1;
        while i > 0 {
            match self.fmt[i - 1] {
                None => break,
                Some(n) if self.open.contains(&n) => break,
                _ => i -= 1,
            }
        }
        while i < self.fmt.len() {
            let e = self.dom.elem(self.fmt[i].unwrap()).unwrap().clone();
            let n = self.insert(&e.name, e.attrs);
            self.fmt[i] = Some(n);
            i += 1;
        }
    }
    fn adoption(&mut self, name: &str) {
        let c = self.cur();
        if self.dom.is_html(c, name) && !self.fmt.contains(&Some(c)) {
            self.open.pop();
            return;
        }
        for _ in 0..8 {
            let Some(fi) = self.fmt.iter().rposition(|x| x.is_none() || x.is_some_and(|n| self.dom.is_html(n, name))) else {
                return self.any_end(name);
            };
            let Some(fe) = self.fmt[fi] else { return self.any_end(name) };
            let Some(si) = self.open.iter().position(|&n| n == fe) else {
                self.fmt.remove(fi);
                return;
            };
            if !self.in_scope(name) {
                return;
            }
            let Some(bi) = (si + 1..self.open.len()).find(|&k| self.is_any(self.open[k], SPECIAL)) else {
                self.open.truncate(si);
                self.fmt.remove(fi);
                return;
            };
            let fb = self.open[bi];
            let common = self.open[si - 1];
            let mut mark = fi;
            let mut last = fb;
            let mut ni = bi;
            let mut cnt = 0;
            loop {
                cnt += 1;
                ni -= 1;
                let n = self.open[ni];
                if n == fe {
                    break;
                }
                let p = self.fmt.iter().position(|x| *x == Some(n));
                if cnt > 3 && p.is_some() {
                    self.fmt.remove(p.unwrap());
                    if p.unwrap() < mark {
                        mark -= 1
                    }
                    self.open.remove(ni);
                    continue;
                }
                let Some(p) = p else {
                    self.open.remove(ni);
                    continue;
                };
                let e = self.dom.elem(n).unwrap().clone();
                let nn = self.dom.push(Kind::Element(e));
                self.fmt[p] = Some(nn);
                self.open[ni] = nn;
                if last == fb {
                    mark = p + 1
                }
                self.dom.append(nn, last);
                last = nn;
            }
            self.dom.detach(last);
            if self.is_any(common, &["table", "tbody", "tfoot", "thead", "tr"]) {
                let save = std::mem::replace(&mut self.foster, true);
                let keep = self.open.split_off(si);
                self.put(last);
                self.open.extend(keep);
                self.foster = save;
            } else {
                self.dom.append(common, last);
            }
            let e = self.dom.elem(fe).unwrap().clone();
            let nn = self.dom.push(Kind::Element(e));
            for k in std::mem::take(&mut self.dom.nodes[fb].children) {
                self.dom.nodes[k].parent = None;
                self.dom.append(nn, k);
            }
            self.dom.append(fb, nn);
            if let Some(p) = self.fmt.iter().position(|x| *x == Some(fe)) {
                self.fmt.remove(p);
                if p < mark {
                    mark -= 1
                }
            }
            self.fmt.insert(mark.min(self.fmt.len()), Some(nn));
            self.open.retain(|&x| x != fe);
            let k = self.open.iter().position(|&x| x == fb).unwrap();
            self.open.insert(k + 1, nn);
        }
    }
    fn any_end(&mut self, name: &str) {
        for i in (0..self.open.len()).rev() {
            let n = self.open[i];
            if self.dom.is_html(n, name) {
                self.implied(name);
                self.open.truncate(i);
                return;
            }
            if self.is_any(n, SPECIAL) {
                return;
            }
        }
    }
    fn reset_mode(&mut self) {
        for i in (0..self.open.len()).rev() {
            let n = self.open[i];
            let m = match self.dom.name(n) {
                "td" | "th" if i > 0 => Mode::InCell,
                "tr" => Mode::InRow,
                "tbody" | "thead" | "tfoot" => Mode::InTbody,
                "caption" => Mode::InCaption,
                "colgroup" => Mode::InColgroup,
                "table" => Mode::InTable,
                "template" => *self.tmodes.last().unwrap_or(&Mode::InBody),
                "head" => Mode::InHead,
                "body" => Mode::InBody,
                "html" => {
                    if self.head.is_none() {
                        Mode::BeforeHead
                    } else {
                        Mode::AfterHead
                    }
                }
                _ => continue,
            };
            self.mode = m;
            return;
        }
        self.mode = Mode::InBody;
    }
    fn clear_to(&mut self, l: &[&str]) {
        while !self.is_any(self.cur(), l) && self.open.len() > 1 {
            self.open.pop();
        }
    }

    fn run(&mut self) {
        let mut ents = vec![];
        loop {
            let c = self.cur();
            self.lx.cdata = self.dom.elem(c).is_some_and(|e| e.ns != Ns::Html);
            let t = self.lx.next(&mut ents);
            if matches!(t, Tok::Eof) {
                // Creates html, head and body if they are missing
                for _ in 0..4 {
                    if matches!(self.mode, Mode::Initial | Mode::BeforeHtml | Mode::BeforeHead | Mode::InHead | Mode::AfterHead) {
                        self.step(Tok::Eof)
                    }
                }
                return;
            }
            let t = match t {
                Tok::Text(s) => {
                    let mut s = s.replace("\r\n", "\n").replace('\r', "\n").replace('\0', "");
                    if std::mem::take(&mut self.skip_nl) && s.starts_with('\n') {
                        s.remove(0);
                    }
                    Tok::Text(s)
                }
                t => {
                    self.skip_nl = false;
                    t
                }
            };
            if self.foreign(&t) {
                self.foreign_step(t)
            } else {
                self.step(t)
            }
        }
    }
    fn foreign(&self, t: &Tok) -> bool {
        let c = self.cur();
        let Some(e) = self.dom.elem(c) else { return false };
        if e.ns == Ns::Html {
            return false;
        }
        let html_ip = e.ns == Ns::Svg && matches!(e.name.as_str(), "foreignObject" | "desc" | "title");
        let html_ip = html_ip || written_html(e);
        let math_ip = e.ns == Ns::MathMl && matches!(e.name.as_str(), "mi" | "mo" | "mn" | "ms" | "mtext") && !matches!(t, Tok::Start { name, .. } if matches!(name.as_str(), "mglyph" | "malignmark"));
        let math_ip = math_ip || e.name == "annotation-xml" && matches!(t, Tok::Start { name, .. } if name == "svg");
        !(matches!(t, Tok::Start { .. } | Tok::Text(_)) && (html_ip || math_ip))
    }
    fn foreign_step(&mut self, t: Tok) {
        match t {
            Tok::Text(s) => self.text(&s),
            Tok::Start { name, attrs, close } => {
                const BREAK: &[&str] = &[
                    "b", "big", "blockquote", "body", "br", "center", "code", "dd", "div", "dl", "dt", "em", "embed", "h1", "h2", "h3", "h4",
                    "h5", "h6", "head", "hr", "i", "img", "li", "listing", "menu", "meta", "nobr", "ol", "p", "pre", "ruby", "s", "small", "span",
                    "strong", "strike", "sub", "sup", "table", "tt", "u", "ul", "var",
                ];
                if BREAK.contains(&name.as_str()) || (name == "font" && attrs.iter().any(|a| matches!(a.0.as_str(), "color" | "face" | "size"))) {
                    while self.dom.elem(self.cur()).is_some_and(|e| e.ns != Ns::Html)
                        && !matches!(self.dom.name(self.cur()), "foreignObject" | "desc" | "mi" | "mo" | "mn" | "ms" | "mtext")
                        && !self.dom.elem(self.cur()).is_some_and(written_html)
                    {
                        self.open.pop();
                    }
                    self.step(Tok::Start { name, attrs, close });
                    return;
                }
                let ns = self.dom.elem(self.cur()).unwrap().ns;
                self.start_foreign(name, attrs, close, ns);
            }
            Tok::End(name) => {
                for i in (1..self.open.len()).rev() {
                    let e = self.dom.elem(self.open[i]).unwrap();
                    if e.ns == Ns::Html {
                        self.step(Tok::End(name));
                        return;
                    }
                    if e.name.eq_ignore_ascii_case(&name) {
                        self.open.truncate(i);
                        return;
                    }
                }
            }
            _ => {}
        }
    }
    fn start_foreign(&mut self, name: String, mut attrs: Vec<(String, String)>, close: bool, ns: Ns) {
        let name = if ns == Ns::Svg { svg_case(&name).to_string() } else { name };
        if ns == Ns::Svg {
            for a in &mut attrs {
                a.0 = svg_attr_case(&a.0).to_string()
            }
        }
        self.insert_ns(&name, attrs, ns);
        if close {
            self.open.pop();
        }
    }
    fn step(&mut self, t: Tok) {
        match self.mode {
            Mode::Initial => {
                match &t {
                    Tok::Comment | Tok::Pi(_) => return,
                    Tok::Text(s) if s.trim_ascii().is_empty() => return,
                    Tok::Doctype { name, public, system } => {
                        let p = public.as_deref().unwrap_or("").to_ascii_lowercase();
                        let html4 = p.starts_with("-//w3c//dtd html 4.01 frameset//") || p.starts_with("-//w3c//dtd html 4.01 transitional//");
                        self.dom.quirks = name != "html"
                            || p.starts_with("-//w3c//dtd html 3")
                            || p.starts_with("-//w3c//dtd html 4.0 transitional")
                            || p.starts_with("-//w3c//dtd html 4.0 frameset")
                            || p.starts_with("-//ietf//dtd html")
                            || p.starts_with("-//w3c//dtd w3 html")
                            || (html4 && system.is_none())
                            || p == "html";
                        self.dom.limited_quirks = p.starts_with("-//w3c//dtd xhtml 1.0 frameset//")
                            || p.starts_with("-//w3c//dtd xhtml 1.0 transitional//")
                            || (html4 && system.is_some());
                        self.mode = Mode::BeforeHtml;
                        return;
                    }
                    _ => {}
                }
                self.dom.quirks = true;
                self.mode = Mode::BeforeHtml;
                self.step(t)
            }
            Mode::BeforeHtml => {
                match &t {
                    Tok::Comment | Tok::Doctype { .. } | Tok::Pi(_) => return,
                    Tok::Text(s) if s.trim_ascii().is_empty() => return,
                    Tok::Start { name, attrs, .. } if name == "html" => {
                        self.insert("html", attrs.clone());
                        self.mode = Mode::BeforeHead;
                        return;
                    }
                    Tok::End(n) if !matches!(n.as_str(), "head" | "body" | "html" | "br") => return,
                    _ => {}
                }
                self.insert("html", vec![]);
                self.mode = Mode::BeforeHead;
                if !matches!(t, Tok::Eof) {
                    self.step(t)
                }
            }
            Mode::BeforeHead => {
                match &t {
                    Tok::Comment | Tok::Doctype { .. } | Tok::Pi(_) => return,
                    Tok::Text(s) if s.trim_ascii().is_empty() => return,
                    Tok::Start { name, .. } if name == "html" => return self.body(t),
                    Tok::Start { name, attrs, .. } if name == "head" => {
                        let h = self.insert("head", attrs.clone());
                        self.head = Some(h);
                        self.mode = Mode::InHead;
                        return;
                    }
                    Tok::End(n) if !matches!(n.as_str(), "head" | "body" | "html" | "br") => return,
                    _ => {}
                }
                let h = self.insert("head", vec![]);
                self.head = Some(h);
                self.mode = Mode::InHead;
                if !matches!(t, Tok::Eof) {
                    self.step(t)
                }
            }
            Mode::InHead => {
                if let Tok::Text(s) = &t {
                    let k = s.len() - s.trim_ascii_start().len();
                    if k > 0 {
                        self.text(&s[..k].to_string())
                    }
                    if k == s.len() {
                        return;
                    }
                    let rest = Tok::Text(s[k..].to_string());
                    self.open.pop();
                    self.mode = Mode::AfterHead;
                    return self.step(rest);
                }
                if self.head_tag(&t) {
                    return;
                }
                match &t {
                    Tok::Comment | Tok::Doctype { .. } | Tok::Pi(_) => return,
                    Tok::Start { name, .. } if name == "html" => return self.body(t),
                    Tok::Start { name, .. } if name == "head" => return,
                    Tok::End(n) if n == "head" => {
                        self.open.pop();
                        self.mode = Mode::AfterHead;
                        return;
                    }
                    Tok::End(n) if !matches!(n.as_str(), "body" | "html" | "br") => return,
                    _ => {}
                }
                self.open.pop();
                self.mode = Mode::AfterHead;
                if !matches!(t, Tok::Eof) {
                    self.step(t)
                }
            }
            Mode::AfterHead => {
                match &t {
                    Tok::Comment | Tok::Doctype { .. } | Tok::Pi(_) => return,
                    Tok::Text(s) => {
                        let k = s.len() - s.trim_ascii_start().len();
                        if k == s.len() {
                            return self.text(&s.clone());
                        }
                        self.text(&s[..k].to_string());
                        self.insert("body", vec![]);
                        self.mode = Mode::InBody;
                        return self.step(Tok::Text(s[k..].to_string()));
                    }
                    Tok::Start { name, attrs, .. } => match name.as_str() {
                        "html" => return self.body(t),
                        "body" => {
                            self.insert("body", attrs.clone());
                            self.mode = Mode::InBody;
                            return;
                        }
                        "base" | "basefont" | "bgsound" | "link" | "meta" | "noframes" | "script" | "style" | "template" | "title" => {
                            let h = self.head.unwrap();
                            self.open.push(h);
                            self.head_tag(&t);
                            if let Some(k) = self.open.iter().rposition(|&x| x == h) {
                                self.open.remove(k);
                            }
                            return;
                        }
                        "head" => return,
                        _ => {}
                    },
                    Tok::End(n) if n == "template" => {
                        self.head_tag(&t);
                        return;
                    }
                    Tok::End(n) if !matches!(n.as_str(), "body" | "html" | "br") => return,
                    _ => {}
                }
                self.insert("body", vec![]);
                self.mode = Mode::InBody;
                if !matches!(t, Tok::Eof) {
                    self.step(t)
                }
            }
            Mode::InBody => self.body(t),
            Mode::AfterBody => match &t {
                Tok::Comment => {}
                Tok::Text(s) if s.trim_ascii().is_empty() => self.body(t),
                Tok::End(n) if n == "html" => {}
                _ => {
                    self.mode = Mode::InBody;
                    self.step(t)
                }
            },
            Mode::InTable => self.table(t),
            Mode::InCaption => {
                let end = match &t {
                    Tok::Start { name, .. } => {
                        matches!(name.as_str(), "caption" | "col" | "colgroup" | "tbody" | "td" | "tfoot" | "th" | "thead" | "tr")
                    }
                    Tok::End(n) => matches!(n.as_str(), "caption" | "table"),
                    _ => false,
                };
                if end {
                    if !self.in_table_scope(&["caption"]) {
                        return;
                    }
                    self.implied("");
                    self.pop_until(&["caption"]);
                    self.clear_fmt();
                    self.mode = Mode::InTable;
                    if !matches!(&t, Tok::End(n) if n=="caption") {
                        self.step(t)
                    }
                } else {
                    self.body(t)
                }
            }
            Mode::InColgroup => {
                match &t {
                    Tok::Text(s) if s.trim_ascii().is_empty() => return self.text(&s.clone()),
                    Tok::Comment => return,
                    Tok::Start { name, attrs, .. } if name == "col" => {
                        self.insert("col", attrs.clone());
                        self.open.pop();
                        return;
                    }
                    Tok::Start { name, .. } if name == "template" => {
                        self.head_tag(&t);
                        return;
                    }
                    Tok::End(n) if n == "template" => {
                        self.head_tag(&t);
                        return;
                    }
                    Tok::End(n) if n == "colgroup" => {
                        if self.cur_is("colgroup") {
                            self.open.pop();
                            self.mode = Mode::InTable;
                        }
                        return;
                    }
                    Tok::End(n) if n == "col" => return,
                    _ => {}
                }
                if self.cur_is("colgroup") {
                    self.open.pop();
                    self.mode = Mode::InTable;
                    self.step(t)
                }
            }
            Mode::InTbody => {
                match &t {
                    Tok::Start { name, attrs, .. } if name == "tr" => {
                        self.clear_to(&["tbody", "tfoot", "thead", "template", "html"]);
                        self.insert("tr", attrs.clone());
                        self.mode = Mode::InRow;
                        return;
                    }
                    Tok::Start { name, .. } if name == "th" || name == "td" => {
                        self.clear_to(&["tbody", "tfoot", "thead", "template", "html"]);
                        self.insert("tr", vec![]);
                        self.mode = Mode::InRow;
                        return self.step(t);
                    }
                    Tok::End(n) if matches!(n.as_str(), "tbody" | "tfoot" | "thead") => {
                        if self.in_table_scope(&[n]) {
                            self.clear_to(&["tbody", "tfoot", "thead", "template", "html"]);
                            self.open.pop();
                            self.mode = Mode::InTable;
                        }
                        return;
                    }
                    Tok::Start { name, .. } if matches!(name.as_str(), "caption" | "col" | "colgroup" | "tbody" | "tfoot" | "thead") => {}
                    Tok::End(n) if n == "table" => {}
                    Tok::End(n) if matches!(n.as_str(), "body" | "caption" | "col" | "colgroup" | "html" | "td" | "th" | "tr") => return,
                    _ => return self.table(t),
                }
                if self.in_table_scope(&["tbody", "tfoot", "thead"]) {
                    self.clear_to(&["tbody", "tfoot", "thead", "template", "html"]);
                    self.open.pop();
                    self.mode = Mode::InTable;
                    self.step(t)
                }
            }
            Mode::InRow => {
                match &t {
                    Tok::Start { name, attrs, .. } if name == "th" || name == "td" => {
                        self.clear_to(&["tr", "template", "html"]);
                        self.insert(name, attrs.clone());
                        self.mode = Mode::InCell;
                        self.fmt.push(None);
                        return;
                    }
                    Tok::Start { name, .. } if matches!(name.as_str(), "caption" | "col" | "colgroup" | "tbody" | "tfoot" | "thead" | "tr") => {}
                    Tok::End(n) if matches!(n.as_str(), "tr" | "table") => {}
                    Tok::End(n) if matches!(n.as_str(), "tbody" | "tfoot" | "thead") => {
                        if !self.in_table_scope(&[n]) {
                            return;
                        }
                    }
                    Tok::End(n) if matches!(n.as_str(), "body" | "caption" | "col" | "colgroup" | "html" | "td" | "th") => return,
                    _ => return self.table(t),
                }
                if self.in_table_scope(&["tr"]) {
                    self.clear_to(&["tr", "template", "html"]);
                    self.open.pop();
                    self.mode = Mode::InTbody;
                    if !matches!(&t, Tok::End(n) if n=="tr") {
                        self.step(t)
                    }
                }
            }
            Mode::InCell => {
                match &t {
                    Tok::End(n) if n == "td" || n == "th" => {
                        if self.in_table_scope(&[n]) {
                            self.implied("");
                            self.pop_until(&[&n.clone()]);
                            self.clear_fmt();
                            self.mode = Mode::InRow;
                        }
                        return;
                    }
                    Tok::Start { name, .. }
                        if matches!(name.as_str(), "caption" | "col" | "colgroup" | "tbody" | "td" | "tfoot" | "th" | "thead" | "tr") =>
                    {
                        if !self.in_table_scope(&["td", "th"]) {
                            return;
                        }
                    }
                    Tok::End(n) if matches!(n.as_str(), "table" | "tbody" | "tfoot" | "thead" | "tr") => {
                        if !self.in_table_scope(&[n]) {
                            return;
                        }
                    }
                    Tok::End(n) if matches!(n.as_str(), "body" | "caption" | "col" | "colgroup" | "html") => return,
                    _ => return self.body(t),
                }
                self.implied("");
                self.pop_until(&["td", "th"]);
                self.clear_fmt();
                self.mode = Mode::InRow;
                self.step(t)
            }
            Mode::InTemplate => {
                let m = match &t {
                    Tok::Start { name, .. } => match name.as_str() {
                        "caption" | "colgroup" | "tbody" | "tfoot" | "thead" => Mode::InTable,
                        "col" => Mode::InColgroup,
                        "tr" => Mode::InTbody,
                        "td" | "th" => Mode::InRow,
                        "base" | "link" | "meta" | "script" | "style" | "template" | "title" => {
                            self.head_tag(&t);
                            return;
                        }
                        _ => Mode::InBody,
                    },
                    Tok::End(_) => {
                        self.head_tag(&t);
                        return;
                    }
                    _ => return self.body(t),
                };
                self.tmodes.pop();
                self.tmodes.push(m);
                self.mode = m;
                self.step(t)
            }
        }
    }
    fn head_tag(&mut self, t: &Tok) -> bool {
        match t {
            Tok::Start { name, attrs, .. } => match name.as_str() {
                "base" | "basefont" | "bgsound" | "link" | "meta" => {
                    self.insert(name, attrs.clone());
                    self.open.pop();
                    true
                }
                "title" | "noscript" | "noframes" | "style" | "script" => {
                    self.insert(name, attrs.clone());
                    self.raw(name);
                    true
                }
                "template" => {
                    let mode = attrs.iter().find(|a| a.0 == "shadowrootmode").map(|a| a.1.to_ascii_lowercase());
                    let host = self.cur();
                    if mode.is_some_and(|m| m == "open" || m == "closed")
                        && !self.dom.shadow.contains_key(&host)
                        && self.dom.elem(host).is_some_and(|e| {
                            e.name.contains('-')
                                || matches!(
                                    e.name.as_str(),
                                    "article"
                                        | "aside"
                                        | "blockquote"
                                        | "body"
                                        | "div"
                                        | "footer"
                                        | "h1"
                                        | "h2"
                                        | "h3"
                                        | "h4"
                                        | "h5"
                                        | "h6"
                                        | "header"
                                        | "main"
                                        | "nav"
                                        | "p"
                                        | "section"
                                        | "span"
                                )
                        })
                    {
                        // The shadow root receives the content; the template element itself does not enter the tree.
                        let r = self.dom.push(Kind::ShadowRoot);
                        self.dom.shadow.insert(host, r);
                        let tn = self.dom.push(Kind::Element(Elem { name: "template".into(), ns: Ns::Html, attrs: attrs.clone() }));
                        self.open.push(tn);
                        self.dom.shadow.insert(tn, r);
                    } else {
                        self.insert(name, attrs.clone());
                    }
                    self.fmt.push(None);
                    self.tmodes.push(Mode::InTemplate);
                    self.mode = Mode::InTemplate;
                    true
                }
                _ => false,
            },
            Tok::End(n) if n == "template" => {
                if self.open.iter().any(|&x| self.dom.is_html(x, "template")) {
                    let k = self.open.iter().rposition(|&x| self.dom.is_html(x, "template")).unwrap();
                    let tn = self.open[k];
                    self.open.truncate(k);
                    if let Some(r) = self.dom.shadow.remove(&tn) {
                        for c in std::mem::take(&mut self.dom.nodes[tn].children) {
                            self.dom.nodes[c].parent = None;
                            self.dom.append(r, c);
                        }
                    }
                    self.clear_fmt();
                    self.tmodes.pop();
                    self.reset_mode();
                }
                true
            }
            _ => false,
        }
    }
    fn raw(&mut self, name: &str) {
        self.lx.raw = Some(name.to_string());
        let mut e = vec![];
        if let Tok::Text(s) = {
            let save = self.lx.i;
            let t = self.lx.next(&mut e);
            if !matches!(t, Tok::Text(_)) {
                self.lx.i = save;
            }
            t
        } {
            let mut s = s.replace("\r\n", "\n");
            if name == "textarea" && s.starts_with('\n') {
                s.remove(0);
            }
            self.text(&s);
        }
        self.lx.raw = None;
        let save = self.lx.i;
        if !matches!(self.lx.next(&mut e), Tok::End(_)) {
            self.lx.i = save;
        }
        self.open.pop();
    }
    fn table(&mut self, t: Tok) {
        match &t {
            Tok::Text(s) => {
                if s.trim_ascii().is_empty() {
                    self.text(&s.clone())
                } else {
                    self.foster = true;
                    self.body(t);
                    self.foster = false;
                }
                return;
            }
            Tok::Comment | Tok::Doctype { .. } | Tok::Pi(_) => return,
            Tok::Start { name, attrs, .. } => {
                let ctx: &[&str] = &["table", "template", "html"];
                match name.as_str() {
                    "caption" => {
                        self.clear_to(ctx);
                        self.fmt.push(None);
                        self.insert("caption", attrs.clone());
                        self.mode = Mode::InCaption;
                        return;
                    }
                    "colgroup" => {
                        self.clear_to(ctx);
                        self.insert("colgroup", attrs.clone());
                        self.mode = Mode::InColgroup;
                        return;
                    }
                    "col" => {
                        self.clear_to(ctx);
                        self.insert("colgroup", vec![]);
                        self.mode = Mode::InColgroup;
                        return self.step(t);
                    }
                    "tbody" | "tfoot" | "thead" => {
                        self.clear_to(ctx);
                        self.insert(name, attrs.clone());
                        self.mode = Mode::InTbody;
                        return;
                    }
                    "td" | "th" | "tr" => {
                        self.clear_to(ctx);
                        self.insert("tbody", vec![]);
                        self.mode = Mode::InTbody;
                        return self.step(t);
                    }
                    "table" => {
                        if self.in_table_scope(&["table"]) {
                            self.pop_until(&["table"]);
                            self.reset_mode();
                            self.step(t)
                        }
                        return;
                    }
                    "style" | "script" | "template" => {
                        self.head_tag(&t);
                        return;
                    }
                    "input" if attrs.iter().any(|a| a.0 == "type" && a.1.eq_ignore_ascii_case("hidden")) => {
                        self.insert("input", attrs.clone());
                        self.open.pop();
                        return;
                    }
                    "form" => {
                        if self.form.is_none() {
                            let f = self.insert("form", attrs.clone());
                            self.form = Some(f);
                            self.open.pop();
                        }
                        return;
                    }
                    _ => {}
                }
            }
            Tok::End(n) => match n.as_str() {
                "table" => {
                    if self.in_table_scope(&["table"]) {
                        self.pop_until(&["table"]);
                        self.reset_mode();
                    }
                    return;
                }
                "body" | "caption" | "col" | "colgroup" | "html" | "tbody" | "td" | "tfoot" | "th" | "thead" | "tr" => return,
                "template" => {
                    self.head_tag(&t);
                    return;
                }
                _ => {}
            },
            Tok::Eof => return,
        }
        self.foster = true;
        self.body(t);
        self.foster = false;
    }
    fn body(&mut self, t: Tok) {
        match t {
            Tok::Text(s) => {
                self.reconstruct();
                if !s.trim_ascii().is_empty() {
                    self.frameset_ok = false
                }
                self.text(&s)
            }
            Tok::Start { name, attrs, close } => self.body_start(name, attrs, close),
            Tok::End(name) => self.body_end(name),
            _ => {}
        }
    }
    fn body_start(&mut self, name: String, attrs: Vec<(String, String)>, close: bool) {
        let n = name.as_str();
        match n {
            "html" | "body" => {
                let target = if n == "html" { self.open.first() } else { self.open.get(1) };
                if let Some(&h) = target {
                    if self.dom.is_html(h, n) {
                        if let Kind::Element(e) = &mut self.dom.nodes[h].kind {
                            for a in attrs {
                                if e.attr(&a.0).is_none() {
                                    e.attrs.push(a)
                                }
                            }
                        }
                    }
                }
            }
            "base" | "basefont" | "bgsound" | "link" | "meta" | "noframes" | "script" | "style" | "template" | "title" | "noscript" => {
                self.head_tag(&Tok::Start { name, attrs, close });
            }
            "address" | "article" | "aside" | "blockquote" | "center" | "details" | "dialog" | "dir" | "div" | "dl" | "fieldset" | "figcaption"
            | "figure" | "footer" | "header" | "hgroup" | "main" | "menu" | "nav" | "ol" | "p" | "search" | "section" | "summary" | "ul" => {
                self.close_p();
                self.insert(n, attrs);
            }
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                self.close_p();
                if self.is_any(self.cur(), &["h1", "h2", "h3", "h4", "h5", "h6"]) {
                    self.open.pop();
                }
                self.insert(n, attrs);
            }
            "pre" | "listing" => {
                self.close_p();
                self.insert(n, attrs);
                self.skip_nl = true;
            }
            "form" => {
                if self.form.is_some() && self.tmodes.is_empty() {
                    return;
                }
                self.close_p();
                let f = self.insert(n, attrs);
                if self.tmodes.is_empty() {
                    self.form = Some(f)
                }
            }
            "li" | "dd" | "dt" => {
                let l: &[&str] = if n == "li" { &["li"] } else { &["dd", "dt"] };
                for i in (0..self.open.len()).rev() {
                    let x = self.open[i];
                    if self.is_any(x, l) {
                        let nm = self.dom.name(x).to_string();
                        self.implied(&nm);
                        self.pop_until(&[&nm]);
                        break;
                    }
                    if self.is_any(x, SPECIAL) && !self.is_any(x, &["address", "div", "p"]) {
                        break;
                    }
                }
                self.close_p();
                self.insert(n, attrs);
            }
            "plaintext" => {
                self.close_p();
                self.insert(n, attrs);
                let r = self.lx.src[self.lx.i..].to_string();
                self.lx.i = self.lx.s.len();
                self.text(&r);
            }
            "button" => {
                if self.in_scope("button") {
                    self.implied("");
                    self.pop_until(&["button"]);
                }
                self.reconstruct();
                self.insert(n, attrs);
            }
            "a" => {
                let from = self.fmt.iter().rposition(|x| x.is_none()).map(|x| x + 1).unwrap_or(0);
                if let Some(e) = self.fmt[from..].iter().flatten().copied().find(|&x| self.dom.is_html(x, "a")) {
                    self.adoption("a");
                    self.fmt.retain(|x| *x != Some(e));
                    self.open.retain(|x| *x != e);
                }
                self.reconstruct();
                let e = self.insert(n, attrs);
                self.push_fmt(e);
            }
            "nobr" => {
                self.reconstruct();
                if self.in_scope("nobr") {
                    self.adoption("nobr");
                    self.reconstruct();
                }
                let e = self.insert(n, attrs);
                self.push_fmt(e);
            }
            _ if FORMATTING.contains(&n) => {
                self.reconstruct();
                let e = self.insert(n, attrs);
                self.push_fmt(e);
            }
            "applet" | "marquee" | "object" => {
                self.reconstruct();
                self.insert(n, attrs);
                self.fmt.push(None);
            }
            "table" => {
                if !self.dom.quirks {
                    self.close_p();
                }
                self.insert(n, attrs);
                self.mode = Mode::InTable;
            }
            "area" | "br" | "embed" | "img" | "keygen" | "wbr" | "input" => {
                self.reconstruct();
                self.insert(n, attrs);
                self.open.pop();
            }
            "image" => self.body_start("img".into(), attrs, close),
            "param" | "source" | "track" => {
                self.insert(n, attrs);
                self.open.pop();
            }
            "hr" => {
                self.close_p();
                if self.in_scope("select") {
                    self.implied("");
                }
                self.insert(n, attrs);
                self.open.pop();
            }
            "textarea" | "xmp" | "iframe" | "noembed" => {
                if n == "xmp" {
                    self.close_p();
                    self.reconstruct();
                }
                self.insert(n, attrs);
                self.raw(n);
            }
            "select" => {
                if self.in_scope_with(&["select"], &[]) {
                    self.pop_until(&["select"]);
                    return;
                }
                self.reconstruct();
                self.insert(n, attrs);
            }
            "option" | "optgroup" => {
                if self.open.iter().any(|&x| self.dom.is_html(x, "select")) {
                    self.implied(if n == "option" { "optgroup" } else { "" });
                } else if self.cur_is("option") {
                    self.open.pop();
                }
                self.reconstruct();
                self.insert(n, attrs);
            }
            "rb" | "rtc" => {
                if self.in_scope("ruby") {
                    self.implied("");
                }
                self.insert(n, attrs);
            }
            "rp" | "rt" => {
                if self.in_scope("ruby") {
                    self.implied("rtc");
                }
                self.insert(n, attrs);
            }
            "math" => {
                self.reconstruct();
                self.start_foreign(name, attrs, close, Ns::MathMl)
            }
            "svg" => {
                self.reconstruct();
                self.start_foreign(name, attrs, close, Ns::Svg)
            }
            "caption" | "col" | "colgroup" | "frame" | "head" | "tbody" | "td" | "tfoot" | "th" | "thead" | "tr" | "frameset" => {}
            _ => {
                self.reconstruct();
                self.insert(n, attrs);
            }
        }
    }
    fn push_fmt(&mut self, e: NodeId) {
        let from = self.fmt.iter().rposition(|x| x.is_none()).map(|x| x + 1).unwrap_or(0);
        let el = self.dom.elem(e).unwrap();
        let same: Vec<usize> = (from..self.fmt.len())
            .filter(|&i| {
                let x = self.dom.elem(self.fmt[i].unwrap()).unwrap();
                x.name == el.name && x.attrs == el.attrs
            })
            .collect();
        if same.len() >= 3 {
            self.fmt.remove(same[0]);
        }
        self.fmt.push(Some(e));
    }
    fn body_end(&mut self, name: String) {
        let n = name.as_str();
        match n {
            "body" | "html" => {
                if self.in_scope("body") {
                    self.mode = Mode::AfterBody;
                }
            }
            "address" | "article" | "aside" | "blockquote" | "button" | "center" | "details" | "dialog" | "dir" | "div" | "dl" | "fieldset"
            | "figcaption" | "figure" | "footer" | "header" | "hgroup" | "listing" | "main" | "menu" | "nav" | "ol" | "pre" | "search" | "section"
            | "select" | "summary" | "ul" => {
                if self.in_scope(n) || (n == "select" && self.open.iter().any(|&x| self.dom.is_html(x, "select"))) {
                    self.implied("");
                    self.pop_until(&[n]);
                }
            }
            "form" => {
                let f = self.form.take();
                if let Some(f) = f {
                    if self.open.contains(&f) {
                        self.implied("");
                        self.open.retain(|&x| x != f);
                    }
                } else if self.in_scope("form") {
                    self.pop_until(&["form"]);
                }
            }
            "p" => {
                if !self.in_scope_with(&["p"], &["button"]) {
                    self.insert("p", vec![]);
                }
                self.close_p();
            }
            "li" => {
                if self.in_scope_with(&["li"], &["ol", "ul"]) {
                    self.implied("li");
                    self.pop_until(&["li"]);
                }
            }
            "dd" | "dt" => {
                if self.in_scope(n) {
                    self.implied(n);
                    self.pop_until(&[n]);
                }
            }
            "h1" | "h2" | "h3" | "h4" | "h5" | "h6" => {
                let l = &["h1", "h2", "h3", "h4", "h5", "h6"];
                if self.in_scope_with(l, &[]) {
                    self.implied("");
                    self.pop_until(l);
                }
            }
            _ if FORMATTING.contains(&n) => self.adoption(n),
            "applet" | "marquee" | "object" => {
                if self.in_scope(n) {
                    self.implied("");
                    self.pop_until(&[n]);
                    self.clear_fmt();
                }
            }
            "br" => self.body_start("br".into(), vec![], false),
            "template" => {
                self.head_tag(&Tok::End(name));
            }
            _ => self.any_end(n),
        }
    }
}

fn svg_case(n: &str) -> &str {
    const L: &[&str] = &[
        "altGlyph", "animateColor", "animateMotion", "animateTransform", "clipPath", "feBlend", "feColorMatrix", "feComponentTransfer",
        "feComposite", "feConvolveMatrix", "feDiffuseLighting", "feDisplacementMap", "feDistantLight", "feDropShadow", "feFlood", "feFuncA",
        "feFuncB", "feFuncG", "feFuncR", "feGaussianBlur", "feImage", "feMerge", "feMergeNode", "feMorphology", "feOffset", "fePointLight",
        "feSpecularLighting", "feSpotLight", "feTile", "feTurbulence", "foreignObject", "linearGradient", "radialGradient", "textPath",
    ];
    L.iter().find(|x| x.eq_ignore_ascii_case(n)).copied().unwrap_or(n)
}
fn svg_attr_case(n: &str) -> &str {
    const L: &[&str] = &[
        "attributeName", "attributeType", "baseFrequency", "baseProfile", "calcMode", "clipPathUnits", "diffuseConstant", "edgeMode",
        "filterUnits", "glyphRef", "gradientTransform", "gradientUnits", "kernelMatrix", "kernelUnitLength", "keyPoints", "keySplines",
        "keyTimes", "lengthAdjust", "limitingConeAngle", "markerHeight", "markerUnits", "markerWidth", "maskContentUnits", "maskUnits",
        "numOctaves", "pathLength", "patternContentUnits", "patternTransform", "patternUnits", "pointsAtX", "pointsAtY", "pointsAtZ",
        "preserveAlpha", "preserveAspectRatio", "primitiveUnits", "refX", "refY", "repeatCount", "repeatDur", "requiredExtensions",
        "requiredFeatures", "specularConstant", "specularExponent", "spreadMethod", "startOffset", "stdDeviation", "stitchTiles", "surfaceScale",
        "systemLanguage", "tableValues", "targetX", "targetY", "textLength", "viewBox", "viewTarget", "xChannelSelector", "yChannelSelector",
        "zoomAndPan",
    ];
    L.iter().find(|x| x.eq_ignore_ascii_case(n)).copied().unwrap_or(n)
}

pub fn parse_html(src: &str) -> Dom {
    let src = src.strip_prefix('\u{feff}').unwrap_or(src);
    let mut b = Builder {
        dom: Dom::new(),
        lx: Lexer { s: src.as_bytes(), src, i: 0, xml: false, raw: None, cdata: false },
        open: vec![],
        fmt: vec![],
        mode: Mode::Initial,
        tmodes: vec![],
        head: None,
        form: None,
        foster: false,
        skip_nl: false,
        frameset_ok: true,
    };
    b.run();
    crate::smil::freeze(&mut b.dom);
    b.dom
}

pub fn parse_xml(src: &str) -> Dom {
    let src = src.strip_prefix('\u{feff}').unwrap_or(src);
    let mut d = Dom::new();
    d.xml = true;
    let mut lx = Lexer { s: src.as_bytes(), src, i: 0, xml: true, raw: None, cdata: false };
    let mut open: Vec<(NodeId, String)> = vec![(0, String::new())];
    // Stack of namespaces: (prefix, uri)
    let mut nss: Vec<Vec<(String, String)>> = vec![vec![]];
    let mut ents = vec![];
    loop {
        let cur = open.last().unwrap().0;
        match lx.next(&mut ents) {
            Tok::Eof => break,
            Tok::Text(s) => {
                if cur == 0 || s.is_empty() {
                    continue;
                }
                let s = s.replace("\r\n", "\n");
                if let Some(&l) = d.nodes[cur].children.last() {
                    if let Kind::Text(t) = &mut d.nodes[l].kind {
                        t.push_str(&s);
                        continue;
                    }
                }
                let n = d.push(Kind::Text(s));
                d.append(cur, n);
            }
            Tok::Start { name, attrs, close } => {
                let mut ns = nss.last().unwrap().clone();
                for (k, v) in &attrs {
                    if k == "xmlns" {
                        ns.push((String::new(), v.clone()))
                    } else if let Some(p) = k.strip_prefix("xmlns:") {
                        ns.push((p.into(), v.clone()))
                    }
                }
                let (p, local) = name.split_once(':').unwrap_or(("", &name));
                let uri = ns.iter().rev().find(|x| x.0 == p).map(|x| x.1.as_str()).unwrap_or("");
                let kind = Ns::of(uri);
                let n = d.push(Kind::Element(Elem { name: local.to_string(), ns: kind, attrs }));
                d.append(cur, n);
                if !close {
                    open.push((n, name.clone()));
                    nss.push(ns);
                }
            }
            Tok::End(name) => {
                if open.len() > 1 {
                    if open.last().unwrap().1 != name {
                        break;
                    }
                    open.pop();
                    nss.pop();
                }
            }
            Tok::Pi(p) => {
                let n = d.push(Kind::ProcessingInstruction(p));
                d.append(cur, n);
            }
            Tok::Doctype { .. } | Tok::Comment => {}
        }
    }
    crate::smil::freeze(&mut d);
    d
}
