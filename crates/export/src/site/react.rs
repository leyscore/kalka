// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site as a React project on TanStack Start, the shape Lovable and v0 take in: a route for each page, a typed
//! component for each part. What a page lists is not in the page but in `src/data`, a file for each list: these are the
//! samples of the design, and the one place where whoever goes on puts real data instead.
use super::{Page, Part, Prop, Site, act, file, launch, opened, used};
use crate::File;
use crate::markup::{is_flag, js_string, push_jsx_attr};
use crate::react::{camel, react_name, style_object};
use crate::sheet::pad;
use crate::tree::{self, Given, Node, Say, Tag, Tongue, Use, write_all};

struct React<'a> {
    parts: &'a [Part],
    own: Option<&'a Part>,
    /// The lists of the site met so far. Without them, what is written stays where it is.
    lists: Option<&'a mut Vec<List>>,
    /// The page being written, for the names of its lists.
    page: &'a str,
}
/// Uses of one part, one after the other.
struct List {
    /// `priceCards`.
    name: String,
    part: usize,
    rows: Vec<Vec<Given>>,
}
/// The fewest that are a list.
const ROWS: usize = 3;
impl React<'_> {
    fn prop(&self, i: usize) -> &str {
        self.own.map_or("", |p| &p.props[i].name)
    }
    /// Elements as the value of a property.
    fn nodes(&mut self, nodes: &[Node], level: usize) -> String {
        let mut said = String::new();
        write_all(nodes, level, true, self, &mut said);
        match nodes {
            [Node::Slot(i)] => self.prop(*i).into(),
            [Node::Tag(_) | Node::Use(_)] => said,
            _ => format!("<>{said}</>"),
        }
    }
    /// The list these are: the one there is with the same rows, else a new one.
    fn listed(&mut self, part: usize, rows: Vec<Vec<Given>>) -> Option<String> {
        let lists = self.lists.as_mut()?;
        if let Some(l) = lists.iter().find(|l| l.part == part && l.rows == rows) {
            return Some(l.name.clone());
        }
        let one = &self.parts[part].name;
        let base = one[..1].to_ascii_lowercase() + &one[1..] + if one.ends_with('s') { "" } else { "s" };
        // The same thing on another page says which page.
        let apart = camel(&format!("{}-{base}", self.page));
        let names = [base.clone(), apart].into_iter().chain((2..).map(|n| format!("{base}{n}")));
        let free = |n: &String| n.starts_with(|c: char| c.is_ascii_lowercase()) && !lists.iter().any(|l| l.name.eq_ignore_ascii_case(n));
        let name = names.into_iter().find(free)?;
        lists.push(List { name: name.clone(), part, rows });
        Some(name)
    }
}
/// Whether something says what the part around it is given.
fn asks(g: &Given) -> bool {
    match g {
        Given::Say(s) => matches!(s, Say::Prop(_)),
        Given::Nodes(n) => n.iter().any(super::parts::has_props),
    }
}
/// The property that tells the rows of a list apart.
fn key_of(p: &Part, rows: &[Vec<Given>]) -> Option<usize> {
    (0..p.props.len()).filter(|i| p.props[*i].attr.is_empty() && !p.props[*i].is_slot).find(|i| {
        let mut seen = std::collections::HashSet::new();
        rows.iter().all(|r| matches!(&r[*i], Given::Say(Say::Is(s)) if !s.trim().is_empty() && seen.insert(s)))
    })
}
/// Attributes whose values are numbers in React's types.
fn is_number(name: &str) -> bool {
    matches!(name, "tabIndex" | "colSpan" | "rowSpan" | "maxLength" | "minLength" | "size" | "rows" | "cols" | "span" | "start" | "high" | "low" | "optimum" | "border" | "aria-valuemin" | "aria-valuemax" | "aria-valuenow")
}
fn styles(css: &str) -> String {
    let own = style_object(css);
    if css.contains("--") { format!("{own} as CSSProperties") } else { own }
}
impl Tongue for React<'_> {
    fn text(&mut self, out: &mut String, say: &Say) {
        match say {
            Say::Prop(i) => out.push_str(&format!("{{{}}}", self.prop(*i))),
            Say::Is(s) => push_text(out, s),
        }
    }
    fn attr(&mut self, out: &mut String, tag: &Tag, name: &str, value: &Say) {
        // A handler written as text is code React would not run.
        if name.starts_with("on") || tag.tag == "option" && name == "selected" {
            return;
        }
        // React's types know none of these.
        if name.starts_with("shadowroot") {
            return out.push_str(&format!(" {{...{{ {name}: {} }}}}", js_string(value.is())));
        }
        let key = match name {
            "class" => "className".into(),
            "defaultValue" => name.into(),
            n => react_name(&tag.tag, n),
        };
        match value {
            Say::Prop(i) if is_number(&key) => out.push_str(&format!(" {key}={{Number({})}}", self.prop(*i))),
            Say::Prop(i) => out.push_str(&format!(" {key}={{{}}}", self.prop(*i))),
            Say::Is(v) if name == "style" => out.push_str(&format!(" style={{{}}}", styles(v))),
            Say::Is(v) if v.is_empty() && is_flag(name) => out.push_str(&format!(" {key}")),
            Say::Is(v) if is_number(&key) && v.trim().parse::<i32>().is_ok() => out.push_str(&format!(" {key}={{{}}}", v.trim())),
            Say::Is(v) => push_jsx_attr(out, &key, v),
        }
    }
    fn raw(&mut self, out: &mut String, markup: &str) {
        // A comment, which only the design needed.
        let Some((tag, attrs, inside)) = opened(markup) else { return };
        let runs = tag == "script" && !attrs.iter().any(|(k, v)| k == "type" && !v.contains("javascript") && v != "module");
        out.push('<');
        out.push_str(if runs { "PageScript" } else { tag });
        for (k, v) in &attrs {
            self.attr(out, &Tag { layer: 0, tag: tag.into(), attrs: vec![], kids: vec![], lines: false }, k, &Say::Is(v.clone()))
        }
        if runs && !inside.trim().is_empty() {
            out.push_str(&format!(" code={{{}}}", js_string(inside)))
        } else if !inside.trim().is_empty() {
            out.push_str(&format!(" dangerouslySetInnerHTML={{{{ __html: {} }}}}", js_string(inside)))
        }
        out.push_str(" />")
    }
    fn part(&mut self, out: &mut String, u: &Use, level: usize) {
        let p = &self.parts[u.part];
        out.push_str(&format!("<{}", p.name));
        for (prop, g) in p.props.iter().zip(&u.given) {
            match g {
                Given::Say(Say::Prop(i)) => out.push_str(&format!(" {}={{{}}}", prop.name, self.prop(*i))),
                Given::Say(Say::Is(v)) if prop.attr == "style" => out.push_str(&format!(" {}={{{}}}", prop.name, styles(v))),
                Given::Say(Say::Is(v)) => push_jsx_attr(out, &prop.name, v),
                Given::Nodes(n) => out.push_str(&format!(" {}={{{}}}", prop.name, self.nodes(n, level))),
            }
        }
        out.push_str(" />")
    }
    fn slot(&mut self, out: &mut String, prop: usize) {
        out.push_str(&format!("{{{}}}", self.prop(prop)))
    }
    fn list(&mut self, out: &mut String, all: &[Node], level: usize) -> usize {
        let Some(Node::Use(first)) = all.first() else { return 0 };
        let rows: Vec<Vec<Given>> = all.iter().map_while(|n| if let Node::Use(u) = n { Some(u) } else { None }).take_while(|u| u.part == first.part && !u.given.iter().any(asks)).map(|u| u.given.clone()).collect();
        let (n, p) = (rows.len(), &self.parts[first.part]);
        if n < ROWS || p.props.is_empty() {
            return 0;
        }
        let key = key_of(p, &rows);
        let Some(name) = self.listed(first.part, rows) else { return 0 };
        let (takes, key) = match key {
            Some(i) => ("item".to_string(), format!("item.{}", p.props[i].name)),
            None => ("item, i".into(), "i".into()),
        };
        out.push_str(&format!("{{{name}.map(({takes}) => (\n"));
        pad(out, level + 1);
        out.push_str(&format!("<{} key={{{key}}} {{...item}} />\n", p.name));
        pad(out, level);
        out.push_str("))}");
        n
    }
    fn void_end(&self) -> &'static str {
        " />"
    }
    fn closes_empty(&self) -> bool {
        true
    }
}
/// Text between tags. The spaces at its ends show, so they are said: an editor would lay them out otherwise.
fn push_text(out: &mut String, s: &str) {
    if s.contains('\n') {
        return out.push_str(&format!("{{{}}}", js_string(s)));
    }
    let core = s.trim_matches(' ');
    let ends = |out: &mut String, n: usize| if n > 0 { out.push_str(&format!("{{\"{}\"}}", " ".repeat(n))) };
    ends(out, if core.is_empty() { s.len() } else { s.len() - s.trim_start_matches(' ').len() });
    if core.contains(['{', '}', '<', '>', '&']) { out.push_str(&format!("{{{}}}", js_string(core))) } else { out.push_str(core) }
    if !core.is_empty() {
        ends(out, s.len() - s.trim_end_matches(' ').len())
    }
}
/// What a field starts with is one property of it in React, rather than what is inside.
fn fields(n: &mut Node) {
    let Node::Tag(t) = n else {
        if let Node::Use(u) = n {
            u.given.iter_mut().for_each(|g| if let Given::Nodes(n) = g { n.iter_mut().for_each(fields) })
        }
        return;
    };
    if t.tag == "textarea" {
        if let [Node::Text(said)] = t.kids.as_slice() {
            t.attrs.push(("defaultValue".into(), said.clone()));
            t.kids.clear()
        }
    } else if t.tag == "select" {
        let chosen = t.kids.iter().find_map(|k| match k {
            Node::Tag(o) if o.get("selected").is_some() => o.get("value").cloned().or_else(|| if let Some(Node::Text(s)) = o.kids.first() { Some(s.clone()) } else { None }),
            _ => None,
        });
        t.attrs.extend(chosen.map(|c| ("defaultValue".to_string(), c)))
    }
    t.kids.iter_mut().for_each(fields)
}

fn imports(nodes: &[Node], parts: &[Part], from: &str) -> String {
    used(nodes, parts).into_iter().map(|i| format!("import {{ {0} }} from '{from}{0}'\n", parts[i].name)).collect()
}
/// Runs a script of the design. It comes from a page of HTML, so it may wait for events that are over by the
/// time React has the page: those it is told of at once.
const SCRIPT: &str = "import { useEffect, useRef } from 'react'

interface PageScriptProps {
  code?: string
  src?: string
  type?: string
}

const isOver = (type: string) =>
  type === 'DOMContentLoaded' ? document.readyState !== 'loading' : type === 'load' && document.readyState === 'complete'

/** Has what waits for a page that is ready already run right after `run`. */
function told(target: Document | Window, run: () => void) {
  const add = target.addEventListener
  target.addEventListener = (type: string, on: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
    if (!isOver(type)) return add.call(target, type, on, options)
    const event = new Event(type)
    queueMicrotask(() => (typeof on === 'function' ? on.call(target, event) : on.handleEvent(event)))
  }
  try {
    run()
  } finally {
    target.addEventListener = add
  }
}

/** Scripts run one after the other, as in a page of HTML. */
let last: Promise<unknown> = Promise.resolve()

/** A script of the design. It runs once React has the page, so that React keeps what it changes. */
export function PageScript({ code, src, type }: PageScriptProps) {
  const isDone = useRef(false)
  useEffect(() => {
    if (isDone.current) return
    isDone.current = true
    last = last.then(() => {
      const script = document.createElement('script')
      if (type) script.type = type
      if (src) script.src = src
      if (code) script.text = code
      const loaded = src && new Promise((done) => (script.onload = script.onerror = done))
      told(document, () => told(window, () => document.body.append(script)))
      return loaded
    })
  }, [code, src, type])
  return null
}
";
/// The import of the script's component, when code has one.
fn scripts(code: &str, from: &str) -> String {
    if code.contains("<PageScript") { format!("import {{ PageScript }} from '{from}PageScript'\n") } else { String::new() }
}
/// Elements a script gives a meaning to, which React's types do not know.
fn own_elements(s: &Site) -> Vec<String> {
    fn look(n: &Node, out: &mut std::collections::BTreeSet<String>) {
        match n {
            Node::Tag(t) => {
                if t.tag.contains('-') {
                    out.insert(t.tag.clone());
                }
                t.kids.iter().for_each(|k| look(k, out))
            }
            Node::Use(u) => u.given.iter().for_each(|g| if let Given::Nodes(n) = g { n.iter().for_each(|k| look(k, out)) }),
            _ => {}
        }
    }
    let mut out = Default::default();
    s.pages.iter().flat_map(|p| &p.body).chain(s.parts.iter().map(|p| &p.body)).chain(s.frame.iter().flat_map(|f| f.before.iter().chain(&f.after))).for_each(|n| look(n, &mut out));
    out.into_iter().collect()
}
/// The import of React's types code names.
fn types(code: &str) -> String {
    let names: Vec<&str> = ["CSSProperties", "ComponentProps", "ReactNode"].into_iter().filter(|n| code.contains(n)).collect();
    if names.is_empty() { String::new() } else { format!("import type {{ {} }} from 'react'\n", names.join(", ")) }
}
fn type_of(p: &Prop) -> String {
    match p.attr.as_str() {
        _ if p.is_slot => "ReactNode".into(),
        "style" => "CSSProperties".into(),
        // One of a few words, for these.
        "type" | "inputmode" | "enterkeyhint" | "autocapitalize" | "loading" | "decoding" | "referrerpolicy" | "aria-checked" | "aria-pressed" | "aria-expanded" | "aria-selected" | "aria-disabled" | "aria-haspopup" => format!("ComponentProps<'{}'>['{}']", p.tag, react_name(&p.tag, &p.attr)),
        _ => "string".into(),
    }
}

pub(super) fn write(mut s: Site) -> Vec<File> {
    s.pages.iter_mut().flat_map(|p| &mut p.body).for_each(fields);
    s.parts.iter_mut().for_each(|p| fields(&mut p.body));
    if let Some(f) = &mut s.frame {
        f.before.iter_mut().chain(&mut f.after).for_each(fields)
    }
    let mut out = vec![];
    let title = s.package();
    out.push(file("README.md", ""));
    let package = serde_json::json!({
        "name": title, "type": "module", "version": "0.0.1", "private": true,
        "engines": { "node": ">=22.22.0" },
        "scripts": { "dev": "vite dev", "build": "vite build", "preview": "vite preview" },
        "dependencies": { "@tanstack/react-router": "^1.172.1", "@tanstack/react-start": "^1.170.3", "react": "^19.3.1", "react-dom": "^19.3.1" },
        "devDependencies": {
            "@types/node": "^22.0.0", "@types/react": "^19.3.4", "@types/react-dom": "^19.3.0", "@vitejs/plugin-react": "^6.4.0",
            "nitro": "^3.0.26122300", "typescript": "^7.1.2", "vite": "^8.4.6"
        }
    });
    out.push(file("package.json", format!("{}\n", serde_json::to_string_pretty(&package).unwrap_or_default())));
    let map = s.address.as_ref().map_or(String::new(), |a| format!(", sitemap: {{ enabled: true, host: {} }}", js_string(a)));
    out.push(file("vite.config.ts", "import { tanstackStart } from '@tanstack/react-start/plugin/vite'\nimport react from '@vitejs/plugin-react'\nimport { nitro } from 'nitro/vite'\nimport { defineConfig } from 'vite'\n\nexport default defineConfig({\n  // The styles stay as they were designed, not rewritten for older browsers.\n  build: { cssTarget: 'esnext' },\n  plugins: [\n    // Each page is HTML already when the site is built.\n    tanstackStart({ prerender: { enabled: true, crawlLinks: false }{MAP} }),\n    react(),\n    // Makes what the host needs: Vercel, Netlify, Cloudflare or a server with Node.\n    nitro()\n  ]\n})\n".replace("{MAP}", &map)));
    let config = serde_json::json!({
        "compilerOptions": {
            "strict": true, "jsx": "react-jsx", "module": "ESNext", "moduleResolution": "Bundler", "lib": ["DOM", "DOM.Iterable", "ES2024"],
            "target": "ES2024", "types": ["vite/client"], "isolatedModules": true, "skipLibCheck": true, "noEmit": true
        },
        "include": ["src", "vite.config.ts"]
    });
    out.push(file("tsconfig.json", format!("{}\n", serde_json::to_string_pretty(&config).unwrap_or_default())));
    out.push(file(".gitignore", "node_modules/\ndist/\n.output/\n.nitro/\n.tanstack/\n.vercel/\n.env\n.DS_Store\n"));
    let look = if s.frame.is_some() { "\n\n  interface StaticDataRouteOption {\n    /** The class of the box around the page. */\n    look?: string\n  }" } else { "" };
    out.push(file("src/router.tsx", format!("import {{ createRouter }} from '@tanstack/react-router'\nimport {{ routeTree }} from './routeTree.gen'\n\nexport const getRouter = () => createRouter({{ routeTree, scrollRestoration: true }})\n\ndeclare module '@tanstack/react-router' {{\n  interface Register {{\n    router: ReturnType<typeof getRouter>\n  }}{look}\n}}\n")));
    out.push(file("src/styles/global.css", s.css.as_str()));
    if !s.fonts.is_empty() {
        out.push(file("src/styles/fonts.css", s.fonts.as_str()))
    }
    let mut lists = vec![];
    // Those of the pages first: they have the plain names.
    let pages: Vec<File> = s.pages.iter().map(|p| file(path(p), page(&s, p, &mut lists))).collect();
    out.push(file("src/routes/__root.tsx", root(&s, &mut lists)));
    for p in &s.parts {
        out.push(file(format!("src/components/{}.tsx", p.name), component(&s, p, &mut lists)))
    }
    out.extend(pages);
    out.extend(lists.iter().map(|l| data(&s, l)));
    out[0] = file("README.md", readme(&s, &lists));
    if out.iter().any(|f| String::from_utf8_lossy(&f.bytes).contains("<PageScript")) {
        out.push(file("src/components/PageScript.tsx", SCRIPT))
    }
    let own = own_elements(&s);
    if !own.is_empty() {
        let all: String = own.iter().map(|t| format!("      '{t}': HTMLAttributes<HTMLElement> & Record<string, unknown>\n")).collect();
        out.push(file("src/elements.d.ts", format!("import type {{ HTMLAttributes }} from 'react'\n\n/** Elements the page's own scripts define. */\ndeclare module 'react' {{\n  namespace JSX {{\n    interface IntrinsicElements {{\n{all}    }}\n  }}\n}}\n")))
    }
    out.extend(s.script.as_deref().map(|t| file(format!("public/{}", act::FILE), t)));
    out.extend(s.robots("sitemap.xml"));
    out.extend(s.files.into_iter().map(|f| File { path: format!("public/{}", f.path), ..f }));
    out
}
fn path(p: &Page) -> String {
    format!("src/routes/{}.tsx", if p.route.is_empty() { "index" } else { &p.route })
}

/// What the project is, for whoever goes on with it: a person, or an agent that writes code.
fn readme(s: &Site, lists: &[List]) -> String {
    let title = s.package();
    let pages: String = s.pages.iter().map(|p| format!("- `/{}`: `{}`\n", p.route, path(p))).collect();
    let mut out = format!(
        "# {}\n\nDesigned in [Kalka](https://kalka.design) and exported as a [React](https://react.dev) project on [TanStack Start](https://tanstack.com/start).\n\n```sh\nnpm install\nnpm run dev\n```\n\n## Pages\n\n{pages}\nWhat every page has around it is in `src/routes/__root.tsx`, how it looks in `src/styles`, what repeats in\n`src/components`. Images and fonts are in `public`.\n",
        if s.name.is_empty() { &title } else { &s.name }
    );
    // What a server gives is words and numbers, not elements: the example is a list a server can give, when there is one.
    let drawn = |l: &&List| data(s, l).path.ends_with(".tsx");
    if let Some(l) = lists.iter().find(|l| !drawn(l)).or(lists.first()) {
        let kept = if drawn(&l) { "\nThese lists hold elements, such as drawings. A server gives words, numbers and addresses: keep the drawings in the\nproject, and choose one by a word of the row.\n" } else { "" };
        let all: String = lists.iter().map(|l| format!("- `{}`: a list of `{}`\n", data(s, l).path, s.parts[l.part].name)).collect();
        let (list, part) = (&l.name, &s.parts[l.part].name);
        out.push_str(&format!(
            "\n## Data\n\nThis is the front alone. What its pages list are the samples of the design, all in `src/data`:\n\n{all}\n## Adding a back\n\nThe same project can hold it: TanStack Start runs [server functions](https://tanstack.com/start/latest/docs/framework/react/guide/server-functions).\nPut real rows in the place of a list, of the same type, and the pages stay as they are. In the route that shows it:\n\n```tsx\nimport {{ createServerFn }} from '@tanstack/react-start'\nimport type {{ {part}Props }} from '../components/{part}'\n\nconst read = createServerFn().handler(async (): Promise<{part}Props[]> => {{\n  // Ask your database or your service here.\n  return []\n}})\n\n// In createFileRoute: loader: () => read()\n// In the page:        const {list} = Route.useLoaderData()\n```\n\nPages are written once, when the site is built. For rows that change, take `prerender` out of `vite.config.ts`.\n{kept}"
        ))
    }
    if !s.absent.is_empty() {
        let all: String = s.absent.iter().map(|f| format!("- {f}\n")).collect();
        out.push_str(&format!("\n## Fonts to add\n\nThe design names these fonts, and the project does not bring them: Kalka has no file of them to give.\n\n{all}\nWhere a computer lacks one, the next font of its list is used, down to Inter, which is in `public/fonts`. With a\nlicence for the web, put the file there and add an `@font-face` rule to `src/styles/fonts.css`.\n"))
    }
    out.push_str("\n## Going on in Lovable or v0\n\n- **Lovable**: zip this folder without `node_modules`, then choose Import project.\n- **v0**: in the menu of the prompt, upload the zip or import the repository from GitHub.\n");
    out
}
fn root(s: &Site, lists: &mut Vec<List>) -> String {
    let mut t = React { parts: &s.parts, own: None, lists: Some(lists), page: "" };
    let mut names = "HeadContent, Scripts, createRootRoute";
    let mut parts = String::new();
    let mut look = "";
    let mut body = String::from("\n        {children}");
    if let Some(f) = &s.frame {
        parts = imports(&[f.before.as_slice(), &f.after].concat(), &s.parts, "../components/");
        names = "HeadContent, Scripts, createRootRoute, useMatches";
        look = "  const look = useMatches({ select: (all) => all.at(-1)?.staticData.look })\n";
        body = format!("\n        <{}", f.tag.tag);
        for (k, v) in &f.tag.attrs {
            if k == "class" { body.push_str(" className={look}") } else { t.attr(&mut body, &f.tag, k, v) }
        }
        body.push('>');
        write_all(&f.before, 5, false, &mut t, &mut body);
        body.push_str("\n          {children}");
        write_all(&f.after, 5, false, &mut t, &mut body);
        body.push_str(&format!("\n        </{}>", f.tag.tag))
    }
    let mut head = String::new();
    for l in &s.head {
        head.push_str("\n        ");
        t.raw(&mut head, l)
    }
    let fonts = !s.fonts.is_empty();
    let sheets = if fonts { "{ rel: 'stylesheet', href: fonts },\n      { rel: 'stylesheet', href: styles }" } else { "{ rel: 'stylesheet', href: styles }" };
    let icon = if s.icon { format!(",\n      {{ rel: 'icon', href: '/{0}', type: 'image/png' }},\n      {{ rel: 'apple-touch-icon', href: '/{0}' }}", launch::ICON_FILE) } else { String::new() };
    let script = if s.script.is_some() { format!(",\n    scripts: [{{ src: '/{}', defer: true }}]", act::FILE) } else { String::new() };
    let code = format!(
        "export const Route = createRootRoute({{
  head: () => ({{
    meta: [{{ charSet: 'utf-8' }}, {{ name: 'viewport', content: 'width=device-width, initial-scale=1' }}],
    links: [
      {sheets}{icon}
    ]{script}
  }}),
  shellComponent: RootDocument,
  notFoundComponent: () => 'There is no page here.'
}})

function RootDocument({{ children }}: {{ children: ReactNode }}) {{
{look}  return (
    <html lang=\"{}\">
      <head>{head}
        <HeadContent />
      </head>
      <body>{body}
        <Scripts />
      </body>
    </html>
  )
}}
",
        s.lang
    );
    format!("import {{ {names} }} from '@tanstack/react-router'\n{}{parts}{}{}{}import styles from '../styles/global.css?url'\n\n{code}", types(&code), datas(&code, lists), scripts(&code, "../components/"), if fonts { "import fonts from '../styles/fonts.css?url'\n" } else { "" })
}
fn component(s: &Site, p: &Part, lists: &mut Vec<List>) -> String {
    let mut code = String::new();
    let mut takes = String::new();
    if !p.props.is_empty() {
        code.push_str(&format!("export interface {}Props {{\n{}}}\n\n", p.name, p.props.iter().map(|p| format!("  {}: {}\n", p.name, type_of(p))).collect::<String>()));
        takes = format!("{{ {} }}: {}Props", p.props.iter().map(|p| p.name.as_str()).collect::<Vec<_>>().join(", "), p.name)
    }
    code.push_str(&format!("export function {}({takes}) {{\n  return (\n    ", p.name));
    tree::write(&p.body, 2, false, &mut React { parts: &s.parts, own: Some(p), lists: Some(lists), page: "" }, &mut code);
    code.push_str("\n  )\n}\n");
    let from = format!("{}{}{}{}", types(&code), datas(&code, lists), scripts(&code, "./"), imports(std::slice::from_ref(&p.body), &s.parts, "./"));
    if from.is_empty() { code } else { format!("{from}\n{code}") }
}
fn page(s: &Site, p: &Page, lists: &mut Vec<List>) -> String {
    let metas = s.metas(p).iter().map(|(by, name, v)| format!(",\n      {{ {by}: '{name}', content: {} }}", js_string(v))).collect::<String>();
    let metas = if metas.is_empty() { metas } else { format!("{metas}\n    ") };
    let canonical = s.place(p).map_or(String::new(), |a| format!(",\n    links: [{{ rel: 'canonical', href: {} }}]", js_string(&a)));
    let look = if s.frame.is_some() { format!("  staticData: {{ look: {} }},\n", js_string(&p.class)) } else { String::new() };
    let mut code = format!("export const Route = createFileRoute('/{}')({{\n{look}  head: () => ({{\n    meta: [{{ title: {} }}{metas}]{canonical}\n  }}),\n  component: Page\n}})\n\nfunction Page() {{\n  return (\n    ", p.route, js_string(&s.title(p)));
    let mut t = React { parts: &s.parts, own: None, lists: Some(lists), page: &p.route };
    match p.body.as_slice() {
        [one @ (Node::Tag(_) | Node::Use(_))] => tree::write(one, 2, false, &mut t, &mut code),
        all => {
            code.push_str("<>");
            write_all(all, 3, false, &mut t, &mut code);
            code.push_str("\n    </>")
        }
    }
    code.push_str("\n  )\n}\n");
    format!("import {{ createFileRoute }} from '@tanstack/react-router'\n{}{}{}{}\n{code}", types(&code), datas(&code, lists), scripts(&code, "../components/"), imports(&p.body, &s.parts, "../components/"))
}
/// The imports of the lists code goes through.
fn datas(code: &str, lists: &[List]) -> String {
    let mut all: Vec<&str> = lists.iter().map(|l| l.name.as_str()).filter(|n| code.contains(&format!("{{{n}.map("))).collect();
    all.sort_unstable();
    all.into_iter().map(|n| format!("import {{ {n} }} from '../data/{n}'\n")).collect()
}
/// A list in a file of its own.
fn data(s: &Site, l: &List) -> File {
    let p = &s.parts[l.part];
    let mut t = React { parts: &s.parts, own: None, lists: None, page: "" };
    let mut held = vec![];
    let mut code = format!("export const {}: {}Props[] = [\n", l.name, p.name);
    for (i, row) in l.rows.iter().enumerate() {
        code.push_str("  {\n");
        for (n, (prop, g)) in p.props.iter().zip(row).enumerate() {
            let said = match g {
                Given::Say(Say::Is(v)) if prop.attr == "style" => styles(v),
                Given::Say(v) => js_string(v.is()),
                Given::Nodes(n) => {
                    held.extend(n.iter().cloned());
                    t.nodes(n, 2)
                }
            };
            code.push_str(&format!("    {}: {said}{}\n", prop.name, if n + 1 < row.len() { "," } else { "" }))
        }
        code.push_str(if i + 1 < l.rows.len() { "  },\n" } else { "  }\n" })
    }
    code.push_str("]\n");
    let parts = imports(&held, &s.parts, "../components/");
    let text = format!("{}{parts}import type {{ {1}Props }} from '../components/{1}'\n\n{code}", types(&code), p.name);
    file(format!("src/data/{}.{}", l.name, if held.is_empty() { "ts" } else { "tsx" }), text)
}
