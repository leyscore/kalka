// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the copy of a project of React says on its pages, and those of Vue and Svelte in a site of Astro; and how a
//! page of React is made whole: its tool sends it in
//! pieces that scripts put in place, and leaves its rules in files apart.
use super::files::{Files, Sort, spliced};
use super::markup::{Code, Kind, Lang, Node, pascal};
use crate::tree::Tree;
use std::ops::Range;

/// The element an element of the page is written by: the state of its file, then its number there.
pub const AT: &str = "data-kalka-at";
/// The use of a component, that goes with what is given to it down to the page.
pub const BY: &str = "data-kalka-by";

/// The code with each element saying which one it is. None is added when nothing is drawn there.
pub fn marked(files: &Files, name: &str, text: &str, state: &str) -> Option<String> {
    match name.rsplit('.').next() {
        Some("vue") => return paged(files, name, text, state, Lang::Vue),
        Some("svelte") => return paged(files, name, text, state, Lang::Svelte),
        _ => {}
    }
    // These give all they are told to something else than a page.
    if text.contains("@react-three/") || text.contains("@react-pdf/") || text.contains("from 'ink'") {
        return None;
    }
    let code = Code::read(text, Lang::Jsx);
    // Some of these only pass on what a library has: the page is then theirs, all the same.
    let own = |n: &str| match code.imports.iter().find(|i| i.name == n) {
        Some(i) => files.ours(&text[i.from.clone()]),
        None => code.makes.iter().any(|m| m.0 == n && !code.tops(&code.drawer(text, n)).is_empty()),
    };
    let solid = code.imports.iter().any(|i| text[i.from.clone()].starts_with("solid-js"));
    let all: Vec<(Range<usize>, String)> = code
        .all
        .iter()
        .enumerate()
        .filter(|(_, n)| n.kind == Kind::Element && !n.name.is_empty() && !matches!(n.name.rsplit('.').next(), Some("Fragment" | "Suspense" | "StrictMode" | "Profiler" | "ViewTransition")) && !(solid && matches!(n.name.as_str(), "For" | "Index" | "Show" | "Switch" | "Match" | "ErrorBoundary" | "Portal" | "SuspenseList")))
        // `<List<Item> />`: the name does not end there.
        .filter(|(_, n)| text.as_bytes().get(n.open.start + 1 + n.name.len()) != Some(&b'<'))
        .map(|(i, n)| {
            let at = n.open.start + 1 + n.name.len();
            (at..at, format!(" {}=\"{state}.{i}\"", if n.made() && own(&n.name) { BY } else { AT }))
        })
        .collect();
    if all.is_empty() {
        return None;
    }
    // What comes in with a movement is drawn once it is there: before that, it is not to be seen.
    let theirs = |a: &str| code.imports.iter().any(|i| i.name == a && matches!(text[i.from.clone()].trim_matches(['"', '\'']), "motion/react" | "framer-motion" | "motion/react-client" | "motion/react-m" | "framer-motion/client" | "framer-motion/m"));
    let moves = |n: &str| match n.split_once('.') {
        Some((a, _)) => theirs(a),
        None => code.makes.iter().any(|m| m.0 == n && text[m.1.clone()].split_once('=').is_some_and(|x| { let x = x.1.trim_start(); let name = x.split(|c: char| !c.is_alphanumeric() && c != '_').next().unwrap_or_default(); [".create(", "("].iter().any(|c| x[name.len()..].starts_with(c)) && theirs(name) })),
    };
    let still = code.all.iter().filter(|n| n.kind == Kind::Element && moves(&n.name) && !n.name.contains("Config") && !n.name.contains("Presence")).flat_map(|n| {
        // One it has already is not said twice. Each thing stays on its line.
        let had = n.attr("initial").map(|a| (a.all.clone(), "\n".repeat(text[a.all.clone()].matches('\n').count())));
        let mut end = n.open.end - 1;
        if text[..end].ends_with('/') {
            end -= 1
        }
        had.into_iter().chain([(end..end, " initial={false}".to_string())])
    });
    let mut all = all;
    all.extend(still);
    spliced(text, all)
}
/// The same for a file that is one component.
fn paged(files: &Files, name: &str, text: &str, state: &str, lang: Lang) -> Option<String> {
    let code = Code::read(text, lang);
    let by = |n: &Node| {
        let head = n.name.split('.').next().unwrap_or_default();
        let from = code.imports.iter().find(|i| i.name == head || n.own && i.name == pascal(head)).map(|i| &text[i.from.clone()]).filter(|f| files.ours(f));
        let Some(from) = from else { return Some(AT) };
        // It has to go down to an element there: Vue gives it to the only one, Svelte to the one that takes the rest.
        let to = files.meant(name, from).and_then(|f| files.all.get(&f));
        let passes = to.is_none_or(|f| match f.sort {
            Sort::Vue => !f.text.contains("inheritAttrs") && f.code.elements(0).iter().filter(|e| !aside(&f.code.all[**e]) && !f.code.all[**e].attrs.iter().any(|a| a.name.starts_with("v-else"))).count() == 1,
            _ => f.code.all.iter().any(|e| e.attr("...").is_some()),
        });
        passes.then_some(BY)
    };
    let held = |n: &Node| matches!(n.name.as_str(), "slot" | "KeepAlive" | "keep-alive" | "Transition" | "transition" | "TransitionGroup" | "transition-group" | "Teleport" | "teleport" | "Suspense" | "suspense") || n.name.starts_with("svelte:") && n.name != "svelte:element";
    let all: Vec<(Range<usize>, String)> = code.all.iter().enumerate().filter(|(_, n)| n.kind == Kind::Element && !n.name.is_empty() && !aside(n) && !held(n)).filter_map(|(i, n)| {
        let at = n.open.start + 1 + n.name.len();
        let mark = if n.made() { by(n)? } else { AT };
        Some((at..at, format!(" {mark}=\"{state}.{i}\"")))
    }).collect();
    if all.is_empty() { None } else { spliced(text, all) }
}
fn aside(n: &Node) -> bool {
    matches!(n.name.as_str(), "script" | "style")
}
/// `0123456789abcdef.12`
pub fn read(mark: &str) -> Option<(&str, usize)> {
    let (state, n) = mark.split_once('.')?;
    Some((state, n.parse().ok()?))
}
/// The states of the files a page was drawn from.
pub fn states(html: &str) -> impl Iterator<Item = String> + '_ {
    [AT, BY].into_iter().flat_map(move |k| html.split(k).skip(1)).filter_map(|r| Some(r.strip_prefix("=\"")?.split_once('.')?.0.to_string()))
}

/// Why the server left a part of the page to the browser, when it was not meant to.
pub fn errored(html: &str) -> Option<String> {
    // Its lines are kept apart, where a page would put them together.
    let one = |m: &str| Tree::read(&format!("<p title=\"{}\">", m.replace('\n', "\u{1}"))).attr(1, "title").map(|t| t.replace('\u{1}', "\n"));
    let all = html.split("<template data-msg=\"").skip(1).filter_map(|x| one(x.split('"').next()?));
    let why = all.filter_map(|m| m.split_once("errored:").map(|x| x.1.trim().to_string())).find(|m| !m.contains("BAILOUT_TO_CLIENT"))?;
    Some(why.lines().filter(|l| !l.trim().is_empty()).take(6).map(clean).collect::<Vec<_>>().join("\n"))
}
/// A line of trouble without colours, and with the code of the person rather than that of the copy.
pub fn clean(l: &str) -> String {
    let mut parts = l.split("\u{1b}[");
    let mut out = parts.next().unwrap_or_default().to_string();
    for p in parts {
        out += p.split_once('m').filter(|x| x.0.bytes().all(|b| b.is_ascii_digit() || b == b';')).map_or(p, |x| x.1)
    }
    for k in [AT, BY] {
        while let Some(i) = out.find(&format!(" {k}=\"")) {
            let from = i + k.len() + 3;
            let end = out[from..].find('"').map_or(out.len(), |e| from + e + 1);
            out.replace_range(i..end, "")
        }
    }
    out
}
/// What TanStack puts in the place of a page that cannot be drawn.
pub fn failed(html: &str) -> bool {
    html.contains(">Something went wrong!</strong>")
}
/// The page once the scripts that come with it have put each piece in its place.
pub fn whole(html: &str) -> String {
    let mut html = html.to_string();
    for _ in 0..400 {
        let Some(next) = placed(&html) else { break };
        html = next
    }
    html
}
/// `"B:0","S:0"`, in the calls that move them.
fn pair(t: &str) -> Option<(&str, &str)> {
    let mut all = t.split('"');
    let a = all.nth(1)?;
    Some((a, all.nth(1)?))
}
fn placed(html: &str) -> Option<String> {
    let t = Tree::read(html);
    let find = |id: &str| (1..t.all.len()).find(|n| t.attr(*n, "id").as_deref() == Some(id));
    for call in ["$RC(", "$RS(", "$RR("] {
        for part in html.split(call).skip(1) {
            let Some((a, b)) = pair(part) else { continue };
            // `$RS` names the piece first, the others the place.
            let (place, piece) = if call == "$RS(" { (b, a) } else { (a, b) };
            let (Some(p), Some(s)) = (find(place), find(piece)) else { continue };
            let (from, whole) = (t.all[p].open.start, t.all[s].inner.clone());
            let end = if call == "$RS(" { t.all[p].end } else { closing(html, t.all[p].end)? };
            let gone = t.all[s].open.start..t.all[s].end;
            if gone.start < end {
                continue;
            }
            return Some(format!("{}{}{}{}", &html[..from], &html[whole], &html[end..gone.start], &html[gone.end..]));
        }
    }
    None
}
/// The pieces of a page of Astro that only a browser draws.
fn islands<'a>(t: &'a Tree) -> impl Iterator<Item = usize> + 'a {
    (1..t.all.len()).filter(|n| t.all[*n].tag == "astro-island" && t.attr(*n, "client").as_deref() == Some("only"))
}
/// Whether some of them are not drawn yet.
pub fn hollow(html: &str) -> bool {
    let t = Tree::read(html);
    html.contains("client=\"only\"") && islands(&t).any(|n| !html[t.all[n].inner.clone()].contains(AT))
}
/// The page with them as `drawn`, the page of a browser, has them, and the rules that came with them.
pub fn filled(html: &str, drawn: &str) -> String {
    let (t, d) = (Tree::read(html), Tree::read(drawn));
    let (mine, theirs): (Vec<_>, Vec<_>) = (islands(&t).collect(), islands(&d).collect());
    if mine.len() != theirs.len() {
        return html.into();
    }
    let mut all: Vec<(Range<usize>, String)> = mine.into_iter().zip(theirs).map(|(n, m)| (t.all[n].inner.clone(), drawn[d.all[m].inner.clone()].to_string())).collect();
    let id = |t: &Tree, n: usize| t.attr(n, "data-vite-dev-id").filter(|_| t.all[n].tag == "style");
    let has: std::collections::BTreeSet<String> = (1..t.all.len()).filter_map(|n| id(&t, n)).collect();
    let more: String = (1..d.all.len()).filter(|n| id(&d, *n).is_some_and(|i| !has.contains(&i))).map(|n| &drawn[d.all[n].open.start..d.all[n].end]).collect();
    if let Some(at) = html.find("</head>") {
        all.push((at..at, more))
    }
    super::files::spliced(html, all).unwrap_or(html.into())
}
/// Where what stands there in the meantime ends.
fn closing(html: &str, from: usize) -> Option<usize> {
    let (mut at, mut deep) = (from, 0);
    loop {
        let i = at + html[at..].find("<!--")?;
        let rest = &html[i + 4..];
        if rest.starts_with("/$") || rest.starts_with("/&") {
            if deep == 0 {
                return Some(i);
            }
            deep -= 1
        } else if rest.starts_with('$') || rest.starts_with('&') {
            deep += 1
        }
        at = i + 4
    }
}

/// The page with its rules in it: `get` brings those of an address of the tool.
pub fn dressed(html: &str, page: &str, get: &mut dyn FnMut(&str) -> Option<String>) -> String {
    let t = Tree::read(html);
    let host = page.split('/').take(3).collect::<Vec<_>>().join("/");
    let mut all: Vec<(Range<usize>, String)> = vec![];
    for n in 1..t.all.len() {
        if t.all[n].tag != "link" || t.attr(n, "rel").is_none_or(|r| !r.split_whitespace().any(|r| r == "stylesheet")) {
            continue;
        }
        let Some(to) = t.attr(n, "href").map(|h| h.replace("&amp;", "&")) else { continue };
        let url = if to.starts_with('/') && !to.starts_with("//") { format!("{host}{to}") } else if to.starts_with(&format!("{host}/")) { to } else { continue };
        let Some(css) = get(&url) else { continue };
        let media = t.attr(n, "media").map_or(String::new(), |m| format!(" media=\"{m}\""));
        all.push((t.all[n].open.clone(), format!("<style{media}>{}</style>", moved(&css, &url).replace("</style", "<\\/style"))))
    }
    // The same sheet can be asked for twice: once is enough.
    let mut had = std::collections::BTreeSet::new();
    for a in &mut all {
        if !had.insert(a.1.clone()) {
            a.1.clear()
        }
    }
    spliced(html, all).unwrap_or_else(|| html.into())
}
/// Rules whose addresses are those of where they were.
fn moved(css: &str, from: &str) -> String {
    let folder = from.split('?').next().and_then(|f| f.rsplit_once('/')).map_or("", |f| f.0);
    let host = from.split('/').take(3).collect::<Vec<_>>().join("/");
    let (mut out, mut rest) = (String::with_capacity(css.len()), css);
    while let Some(i) = rest.find("url(") {
        out += &rest[..i + 4];
        rest = &rest[i + 4..];
        let q = rest.len() - rest.trim_start_matches(['"', '\'', ' ']).len();
        out += &rest[..q];
        rest = &rest[q..];
        let to = rest.split([')', '"', '\'']).next().unwrap_or_default().trim();
        if to.starts_with('/') && !to.starts_with("//") {
            out += &host
        } else if !to.is_empty() && !to.contains(':') && !to.starts_with(['#', '/']) {
            out += &format!("{folder}/")
        }
    }
    out + rest
}
/// Whether an element of the page only serves its tool: what wakes the page up, or watches the files.
pub fn tools(t: &Tree, n: usize) -> bool {
    let e = &t.all[n];
    let src = t.attr(n, "src").or_else(|| t.attr(n, "href")).unwrap_or_default();
    let made = ["/_next/", "/@", "/src/", "/node_modules/", "/_build/", "virtual:"].iter().any(|k| src.contains(k));
    match e.tag.as_str() {
        "script" => {
            let x = &t.html[e.inner.clone()];
            made || ["self.__next", "$_TSR", "$RC", "$RB", "$RT", "$RS", "$RR", "__vite", "@react-refresh", "/@vite/", "/@id/", "__NEXT_DATA__", "virtual:"].iter().any(|k| x.contains(k))
        }
        "link" => t.attr(n, "rel").is_some_and(|r| r == "modulepreload" || r == "preload" && t.attr(n, "as").is_some_and(|a| a == "script")),
        "nextjs-portal" | "next-route-announcer" | "vite-error-overlay" => true,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_element_says_which_one_it_is() {
        let t = "import { Card } from './card'\nimport { Link } from 'x'\nexport const A = () => (\n  <>\n    <Card title=\"a\"><b {...p}>x</b></Card>\n    <Link to=\"/\">y</Link><Grid<T> />\n  </>\n)\n";
        let mut f = Files::default();
        for (n, t) in [("src/a.tsx", t), ("src/card.tsx", "export function Card() { return <i/> }")] {
            f.all.insert(n.into(), super::super::files::File::read(n, t.into()).unwrap());
        }
        let m = marked(&f, "src/a.tsx", t, "0123456789abcdef").unwrap();
        assert_eq!(m.lines().count(), t.lines().count());
        assert!(m.contains("<Card data-kalka-by=\"0123456789abcdef.") && m.contains("<b data-kalka-at=\"") && m.contains("<Link data-kalka-at=\"") && m.contains("<Grid<T> />"), "{m}");
        assert_eq!(states(&m).count(), 3);
        assert_eq!(marked(&f, "a.tsx", "export const a = 1", "x"), None);
    }
    #[test]
    fn what_comes_in_is_there() {
        let t = "import { motion as m, MotionConfig } from 'motion/react'\nconst Big = m.create(Card)\nexport const A = () => <m.div initial={{ opacity: 0 }}><m.img src=\"a\"/><Big {...p}>x</Big><b/></m.div>\n";
        let t = marked(&Files::default(), "a.tsx", t, "x").unwrap();
        assert!(t.contains(" initial={false}><m.img") && !t.contains("opacity") && t.contains("src=\"a\" initial={false}/>") && t.contains("{...p} initial={false}>x"), "{t}");
        assert_eq!(t.matches("initial={false}").count(), 3)
    }
    #[test]
    fn its_troubles_are_told() {
        let t = |m: &str| errored(&format!("<main><!--$!--><template data-msg=\"Switched to client rendering because the server rendering errored:\n\n{m}\"></template><!--/$--></main>"));
        assert_eq!(t("a is not\n\n 8 | &lt;p data-kalka-at=&quot;12.3&quot; id>").as_deref(), Some("a is not\n 8 | <p id>"));
        assert_eq!(t("Bail out: BAILOUT_TO_CLIENT_SIDE_RENDERING"), None)
    }
    #[test]
    fn a_page_in_pieces_is_made_whole() {
        let t = "<main><!--$?--><template id=\"B:0\"></template><p>wait <!--$-->x<!--/$--></p><!--/$--></main><div hidden=\"\" id=\"S:0\"><h1>Yes</h1><template id=\"P:1\"></template></div><script>$RC(\"B:0\",\"S:0\")</script><div hidden id=\"S:1\"><i>in</i></div><script>$RS(\"S:1\",\"P:1\")</script>";
        let w = whole(t);
        assert!(w.starts_with("<main><!--$?--><h1>Yes</h1><i>in</i><!--/$--></main><script>"), "{w}");
        assert!(!w.contains("hidden"));
    }
    #[test]
    fn its_rules_come_with_it() {
        let html = "<link rel=\"stylesheet\" href=\"/a/x.css?v=1\"/><link rel=\"stylesheet\" href=\"/a/x.css?v=1\"/><link rel=\"stylesheet\" href=\"https://fonts.dev/f.css\"/>";
        let d = dressed(html, "http://127.0.0.1:9/p", &mut |u| (u == "http://127.0.0.1:9/a/x.css?v=1").then(|| "@font-face{src:url(\"/f.woff2\"),url(g.woff2),url(data:x)}".into()));
        assert_eq!(d, "<style>@font-face{src:url(\"http://127.0.0.1:9/f.woff2\"),url(http://127.0.0.1:9/a/g.woff2),url(data:x)}</style><link rel=\"stylesheet\" href=\"https://fonts.dev/f.css\"/>");
    }
}
