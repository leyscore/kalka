// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Which component draws which address in a project of React, and those around it: by the folders of Next.js, by the
//! files of TanStack, or by the list a project keeps in its code for React Router.
use super::files::{File, Files, Sort, Unit};
use super::markup::{Kind, Node, Val};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Route {
    pub file: String,
    /// The component that draws it, often of that file.
    pub of: Unit,
    /// `/blog/[slug]`
    pub address: String,
    /// One that only holds others is no page.
    pub page: bool,
    /// Those around it, from the outside.
    pub around: Vec<Unit>,
}

/// `:slug`, `$slug` and `*`, as `[slug]` and `[...rest]`.
fn part(p: &str) -> String {
    match p {
        "*" | "$" => "[...rest]".into(),
        // `:rest*`, as wouter says it.
        p if p.starts_with(':') && p.ends_with('*') => format!("[...{}]", &p[1..p.len() - 1]),
        p => match p.strip_prefix([':', '$']) {
            Some(n) => format!("[{}]", n.trim_end_matches('?')),
            None => p.into(),
        },
    }
}
fn joined(up: &str, path: &str) -> String {
    let all = if path.starts_with('/') && !up.is_empty() && path.starts_with(up) { path.to_string() } else { format!("{up}/{path}") };
    let parts: Vec<String> = all.split('/').filter(|p| !p.is_empty()).map(part).collect();
    format!("/{}", parts.join("/"))
}

pub fn routes(files: &Files) -> Vec<Route> {
    if files.all.keys().any(|n| n.starts_with("src/routes/__root.")) { of_files(files) } else { of_code(files) }
}

/// What a file of TanStack says draws it: `component: About`, or the code itself.
fn given(files: &Files, n: &str, f: &File, key: &str) -> Option<Unit> {
    let mut rest = f.text.as_str();
    while let Some(i) = rest.find(&format!("{key}:")) {
        let whole = !rest[..i].ends_with(|c: char| c.is_alphanumeric() || c == '_');
        rest = rest[i + key.len() + 1..].trim_start();
        if whole {
            let name: String = rest.chars().take_while(|c| c.is_alphanumeric() || matches!(c, '_' | '$')).collect();
            // It may be one of another file.
            return Some(files.unit(n, &name).unwrap_or((n.into(), "Route".into())));
        }
    }
    None
}
fn of_files(files: &Files) -> Vec<Route> {
    let all: Vec<(&String, &File, Vec<String>)> = files
        .all
        .iter()
        .filter_map(|(n, f)| {
            let r = n.strip_prefix("src/routes/")?.rsplit_once('.')?.0;
            // What a dash begins is left out by the tool.
            (f.sort == Sort::Jsx && !r.split('/').any(|p| p.starts_with('-')) && !r.starts_with("__root")).then(|| (n, f, r.split(['/', '.']).map(String::from).collect()))
        })
        .collect();
    let mut out = vec![];
    for (n, f, parts) in &all {
        let mut last = parts.clone();
        let index = last.last().is_some_and(|l| l == "index");
        if matches!(last.last().map(String::as_str), Some("index" | "route" | "lazy")) {
            last.pop();
        }
        // `_app` and `(shop)` are for those who write it; `blog_` is `blog`, outside of its page.
        let hidden = last.last().is_some_and(|l| l.starts_with('_') || l.starts_with('(')) && !index;
        let shown: Vec<&str> = last.iter().filter(|p| !p.starts_with('_') && !p.starts_with('(')).map(|p| p.trim_end_matches('_')).collect();
        let around = all
            .iter()
            .filter(|(m, _, up)| {
                let mut up = up.clone();
                if up.last().is_some_and(|l| l == "route") {
                    up.pop();
                }
                m != n && up.last().is_some_and(|l| l != "index") && parts.len() > up.len() && parts[..up.len()] == up[..]
            })
            .filter_map(|(m, f, up)| Some((up.len(), given(files, m, f, "component")?)));
        let mut around: Vec<(usize, Unit)> = around.collect();
        around.sort();
        let root = files.all.iter().find(|r| r.0.starts_with("src/routes/__root."));
        let mut units: Vec<Unit> = root.into_iter().flat_map(|(n, f)| ["shellComponent", "component"].into_iter().filter_map(move |k| given(files, n, f, k))).collect();
        units.extend(around.into_iter().map(|a| a.1));
        let Some((from, of)) = given(files, n, f, "component") else { continue };
        // One that holds an index of its own is only what is around it.
        let holds = !index && all.iter().any(|(_, _, p)| p.len() == last.len() + 1 && p[..last.len()] == last[..] && p[last.len()] == "index");
        out.push(Route { file: (*n).clone(), of: (from, of), address: joined("", &shown.join("/")), page: !hidden && !holds, around: units })
    }
    out
}

/// The lists of React Router and those like it: `<Route path="/about" element={<About />} />`, or `{ path, element }`.
fn of_code(files: &Files) -> Vec<Route> {
    let mut out = vec![];
    let start: Vec<Unit> = files.all.iter().filter(|(_, f)| matches!(f.sort, Sort::Jsx) && (f.text.contains("createRoot(") || f.text.contains("ReactDOM.render("))).map(|(n, _)| (n.clone(), String::new())).collect();
    for (n, f) in files.all.iter().filter(|(n, _)| n.contains("pages.config.")) {
        out.extend(of_pages(files, n, f, &start))
    }
    let named: Vec<String> = out.iter().map(|r| r.address.clone()).collect();
    for (n, f) in &files.all {
        if f.sort != Sort::Jsx {
            continue;
        }
        for (i, r) in f.code.all.iter().enumerate().filter(|(_, r)| r.kind == Kind::Element && r.name == "Route") {
            let Some(unit) = drawn(files, n, f, r).or_else(|| held(files, n, f, i)) else { continue };
            let (mut at, mut around, mut above, mut deep) = (i, vec![], vec![], false);
            loop {
                at = f.code.holder(at);
                let up = &f.code.all[at];
                if at == 0 {
                    break;
                }
                if up.name == "Route" {
                    above.push(f.given(up, "path").unwrap_or_default());
                    around.extend(drawn(files, n, f, up))
                }
            }
            for c in f.code.elements(i) {
                deep |= f.code.all[c].name == "Route"
            }
            above.reverse();
            around.reverse();
            let up = above.iter().fold(String::new(), |a, p| joined(&a, p).trim_end_matches('/').into());
            // One that says no address is for all those nobody answers, or is worked out by the code.
            let said = r.attr("index").is_some() || f.given(r, "path").is_some();
            let path = f.given(r, "path").unwrap_or_default();
            // `index` is the address of what holds it.
            let address = joined(&up, &path);
            let around = start.iter().cloned().chain(around).collect();
            out.push(Route { file: unit.0.clone(), of: unit, page: !deep && path != "*" && said, address, around })
        }
        // `createBrowserRouter([{ path: '/', element: <Home /> }])`
        if f.text.contains("RouterProvider") || f.text.contains("createBrowserRouter") || f.text.contains("useRoutes") {
            let all: Vec<_> = f.code.said.iter().filter(|s| s.name.rsplit('.').next() == Some("path")).collect();
            for (i, s) in all.iter().enumerate() {
                let end = all.get(i + 1).map_or(f.text.len(), |s| s.at.start);
                let next = f.code.all.iter().find(|e| e.kind == Kind::Element && e.made() && e.open.start > s.at.end && e.open.start < end);
                let Some(unit) = next.and_then(|e| files.unit(n, &e.name)) else { continue };
                // `routes.0.children.1.path` is in `routes.0`.
                let own = s.name.strip_suffix(".path").unwrap_or_default();
                let holds = |t: &str| own.strip_prefix(t).is_some_and(|r| r.starts_with(".children."));
                let ups: Vec<_> = all.iter().filter(|u| u.name.strip_suffix(".path").is_some_and(holds)).collect();
                let up = ups.iter().fold(String::new(), |a, u| joined(&a, &u.value).trim_end_matches('/').into());
                let around = ups.iter().filter_map(|u| f.code.all.iter().find(|e| e.kind == Kind::Element && e.made() && e.open.start > u.at.end)).filter_map(|e| files.unit(n, &e.name));
                let deep = all.iter().any(|c| c.name.strip_prefix(own).is_some_and(|r| r.starts_with(".children.")));
                out.push(Route { file: unit.0.clone(), of: unit, page: !deep && s.value != "*", address: joined(&up, &s.value), around: start.iter().cloned().chain(around).collect() })
            }
        }
    }
    // What such a list says is said by the code too, for any of its pages.
    let mut at = 0;
    out.retain(|r| {
        at += 1;
        at <= named.len() || !named.contains(&r.address)
    });
    // No list at all: one page.
    if out.is_empty()
        && let Some((n, _)) = start.first() {
            out.push(Route { file: n.clone(), of: (n.clone(), String::new()), address: "/".into(), page: true, around: vec![] })
        }
    out
}
/// The list Base44 writes: `export const pagesConfig = { mainPage: "Home", Pages: PAGES, Layout: __Layout }`. Each page
/// answers its name, and the main one the site itself.
fn of_pages(files: &Files, n: &str, f: &File, start: &[Unit]) -> Vec<Route> {
    let Some((_, about)) = f.text.split_once("pagesConfig") else { return vec![] };
    let word = |t: &str| t.trim_start().chars().take_while(|c| c.is_alphanumeric() || matches!(c, '_' | '$')).collect::<String>();
    let after = |k: &str| about.split_once(k).and_then(|x| x.1.trim_start().strip_prefix(':')).map(|t| t.trim_start().to_string());
    let around: Vec<Unit> = start.iter().cloned().chain(after("Layout").and_then(|t| files.unit(n, &word(&t)))).collect();
    let main = after("mainPage").map(|t| word(t.trim_start_matches(['"', '\''])));
    let Some((_, list)) = f.text.split_once("PAGES").and_then(|x| x.1.split_once('{')) else { return vec![] };
    let mut out = vec![];
    for one in list.split('}').next().unwrap_or("").split([',', '\n']) {
        // `"Home": Home`, or `Home`.
        let (name, of) = one.split_once(':').unwrap_or((one, one));
        let name = name.trim().trim_matches(['"', '\'']);
        let Some(unit) = files.unit(n, &word(of)).filter(|_| !name.is_empty() && !name.starts_with("//")) else { continue };
        let route = |address: String| Route { file: unit.0.clone(), of: unit.clone(), address, page: true, around: around.clone() };
        if main.as_ref().map_or(out.is_empty(), |m| m == name) {
            out.insert(0, route("/".into()))
        } else {
            out.push(route(format!("/{name}")))
        }
    }
    out
}
/// `<Route path="/lab"><Lab /></Route>`, as wouter lets one write it.
fn held(files: &Files, n: &str, f: &File, r: usize) -> Option<Unit> {
    let all: Vec<&Node> = f.code.elements(r).into_iter().map(|c| &f.code.all[c]).collect();
    if all.iter().any(|c| c.name == "Route") {
        return None;
    }
    all.iter().filter(|c| c.made()).find_map(|c| files.unit(n, &c.name))
}
/// The component a route names.
fn drawn(files: &Files, n: &str, f: &File, r: &Node) -> Option<Unit> {
    let a = r.attr("element").or_else(|| r.attr("component")).or_else(|| r.attr("Component"))?;
    let Val::Code(at) = &a.value else { return None };
    let t = f.text[at.clone()].trim().trim_start_matches('<');
    // The last one that is of the project: `<Guard><Page /></Guard>` shows the page.
    let names = t.split(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '$'))).filter(|w| w.starts_with(char::is_uppercase));
    names.filter_map(|w| files.unit(n, w)).next_back()
}

/// What draws an address, from the outside.
pub fn drawing(files: &Files, page: &str, address: &str) -> Vec<Unit> {
    if files.tool != "next" {
        let mut all = routes(files).into_iter().filter(|r| r.file == page);
        let all: Vec<Route> = all.by_ref().collect();
        let one = all.iter().find(|r| r.address == address).or(all.first());
        return one.map_or_else(|| vec![(page.into(), String::new())], |r| r.around.iter().cloned().chain([r.of.clone()]).collect());
    }
    let mut out = vec![];
    let folder = page.rsplit_once('/').map_or("", |p| p.0);
    let mut at = String::new();
    for p in folder.split('/') {
        at = if at.is_empty() { p.into() } else { format!("{at}/{p}") };
        for name in ["layout", "template"] {
            for end in ["tsx", "jsx", "js"] {
                let n = format!("{at}/{name}.{end}");
                if files.all.contains_key(&n) {
                    out.push(shown(files, &n))
                }
            }
        }
    }
    out.push(shown(files, page));
    out
}
/// What a file gives to who asks for no name: one of its own, or one it only passes on.
fn shown(files: &Files, n: &str) -> Unit {
    let Some(f) = files.all.get(n) else { return (n.into(), String::new()) };
    let of = f.code.drawer(&f.text, "default");
    if f.code.tops(&of).is_empty() || !f.code.makes.iter().any(|m| m.0 == of) {
        if let Some(u) = files.unit(n, &of) {
            return u;
        }
        if let Some(i) = f.text.find("export { default } from") {
            let to = f.text[i + 23..].trim_start().trim_start_matches(['"', '\'']).split(['"', '\'']).next().unwrap_or_default();
            if let Some(to) = files.meant(n, to).filter(|t| t != n) {
                return shown(files, &to);
            }
        }
    }
    (n.into(), of)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn some(tool: &str, all: &[(&str, &str)]) -> Files {
        Files { all: all.iter().map(|(n, t)| (n.to_string(), File::read(n, t.to_string()).unwrap())).collect(), tool: tool.into(), short: vec![("@/".into(), "src".into())], ..Files::default() }
    }
    fn seen(f: &Files) -> Vec<String> {
        f.pages().iter().map(|(n, a)| format!("{a} {}", f.drawing(n, a).iter().map(|u| format!("{}#{}", u.0.trim_start_matches("src/"), u.1)).collect::<Vec<_>>().join(" "))).collect()
    }
    #[test]
    fn next_goes_by_its_folders() {
        let p = "export default function P() { return <p/> }";
        let f = some("next", &[("app/layout.tsx", "export default function L({ children }) { return <html>{children}</html> }"), ("app/page.tsx", p), ("app/(shop)/layout.tsx", p), ("app/(shop)/cart/page.tsx", p), ("app/api/route.ts", "")]);
        assert_eq!(seen(&f), ["/cart app/layout.tsx#L app/(shop)/layout.tsx#P app/(shop)/cart/page.tsx#P", "/ app/layout.tsx#L app/page.tsx#P"]);
    }
    #[test]
    fn tanstack_goes_by_its_files() {
        let r = |c: &str| format!("export const Route = createFileRoute('x')({{ component: {c} }})\nfunction One() {{ return <p/> }}\n");
        let (one, own) = (r("One"), r("() => <p/>"));
        let f = some("start", &[
            ("src/routes/__root.tsx", "export const Route = createRootRoute({ shellComponent: Shell, component: () => <Outlet /> })\nfunction Shell() { return <html/> }"),
            ("src/routes/index.tsx", &one),
            ("src/routes/blog.$slug.tsx", &own),
            ("src/routes/blog.index.tsx", &one),
            ("src/routes/blog.tsx", &one),
            ("src/routes/_app/route.tsx", &one),
            ("src/routes/_app/me.tsx", &one),
            ("src/routes/-parts/x.tsx", &one),
            ("src/routes/far.tsx", "import { Far } from '@/far'\nexport const Route = createFileRoute('x')({ component: Far })"),
            ("src/far.tsx", "export function Far() { return <p/> }"),
        ]);
        assert_eq!(seen(&f), [
            "/me routes/__root.tsx#Shell routes/__root.tsx#Route routes/_app/route.tsx#One routes/_app/me.tsx#One",
            "/blog/[slug] routes/__root.tsx#Shell routes/__root.tsx#Route routes/blog.tsx#One routes/blog.$slug.tsx#Route",
            "/blog routes/__root.tsx#Shell routes/__root.tsx#Route routes/blog.tsx#One routes/blog.index.tsx#One",
            "/far routes/__root.tsx#Shell routes/__root.tsx#Route far.tsx#Far",
            "/ routes/__root.tsx#Shell routes/__root.tsx#Route routes/index.tsx#One",
        ]);
    }
    #[test]
    fn base44_goes_by_its_list() {
        let p = "export default function P() { return <p/> }";
        let list = "import Home from './pages/Home';\nimport Lab from './pages/Lab';\nimport __Layout from './Layout.jsx';\nexport const PAGES = {\n    \"Lab\": Lab,\n    \"Home\": Home,\n}\nexport const pagesConfig = {\n    mainPage: \"Home\",\n    Pages: PAGES,\n    Layout: __Layout,\n};";
        let f = some("vite", &[("src/main.jsx", "import App from './App'\ncreateRoot(x).render(<App />)"), ("src/App.jsx", "import { pagesConfig } from './pages.config'\nexport default function App() { return <p/> }"), ("src/pages.config.js", list), ("src/pages/Home.jsx", p), ("src/pages/Lab.jsx", p), ("src/Layout.jsx", p)]);
        let all = seen(&f);
        assert!(all.len() == 2 && all.iter().any(|a| a.starts_with("/ ") && a.ends_with("Layout.jsx#P pages/Home.jsx#P")) && all.iter().any(|a| a.starts_with("/Lab ") && a.ends_with("Layout.jsx#P pages/Lab.jsx#P")), "{all:?}");
    }
    #[test]
    fn react_router_goes_by_its_code() {
        let p = "export default function P() { return <p/> }";
        let main = "createRoot(x).render(<App />)";
        let tags = "import Home from './Home'\nimport Shell from '@/Shell'\nconst Post = lazy(() => import('./Post'))\nexport default function App() { return <Routes><Route element={<Shell />}><Route index element={<Home />} /><Route path=\"posts\"><Route path=\":id\" element={<Guard><Post /></Guard>} /></Route></Route><Route path=\"*\" element={<Home />} /></Routes> }";
        let all = [("src/main.tsx", main), ("src/App.tsx", tags), ("src/Home.tsx", p), ("src/Shell.tsx", p), ("src/Post.tsx", p)];
        let f = some("vite", &all);
        assert_eq!(seen(&f), ["/ main.tsx# Shell.tsx#P Home.tsx#P", "/posts/[id] main.tsx# Shell.tsx#P Post.tsx#P"]);
        let list = "import Home from './Home'\nimport Shell from '@/Shell'\nimport Post from './Post'\nconst router = createBrowserRouter([{ path: '/', element: <Shell />, children: [{ path: 'home', element: <Home /> }, { path: '/posts/:id', element: <Post /> }] }])";
        let f = some("vite", &[all[0], ("src/App.tsx", list), all[2], all[3], all[4]]);
        assert_eq!(seen(&f), ["/home main.tsx# Shell.tsx#P Home.tsx#P", "/posts/[id] main.tsx# Shell.tsx#P Post.tsx#P"]);
        // A page is not shown by the list that names it.
        assert_eq!((f.reaches("src/Home.tsx", "src/Shell.tsx"), f.reaches("src/Home.tsx", "src/Post.tsx")), (true, false));
        assert_eq!(seen(&some("vite", &[("src/main.tsx", main)])), ["/ main.tsx#"]);
    }
}
