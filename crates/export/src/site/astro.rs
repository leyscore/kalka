// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site as an Astro project: a layout, a component for each part, a file for each page.
use super::{Page, Part, Site, act, file, launch, used};
use crate::File;
use crate::markup::js_string;
use crate::tree::{self, Given, Node, Say, Tag, Tongue, Use, push_attr, write_all};
use kalka_doc::escape_text;

struct Astro<'a> {
    parts: &'a [Part],
    /// The part being written.
    own: Option<&'a Part>,
}
impl Astro<'_> {
    fn prop(&self, i: usize) -> &str {
        self.own.map_or("", |p| &p.props[i].name)
    }
}
impl Tongue for Astro<'_> {
    fn text(&mut self, out: &mut String, say: &Say) {
        match say {
            Say::Prop(i) => out.push_str(&format!("{{{}}}", self.prop(*i))),
            Say::Is(s) => {
                let mut said = String::new();
                escape_text(&mut said, s);
                // Astro reads code between them.
                out.push_str(&said.replace('{', "&#123;").replace('}', "&#125;"))
            }
        }
    }
    fn attr(&mut self, out: &mut String, _: &Tag, name: &str, value: &Say) {
        match value {
            Say::Prop(i) => out.push_str(&format!(" {name}={{{}}}", self.prop(*i))),
            Say::Is(v) => push_attr(out, name, v),
        }
    }
    fn raw(&mut self, out: &mut String, markup: &str) {
        // As they are: Astro would read a style as its own, for this component alone.
        let start = ["<style", "<script"].into_iter().find(|t| markup.starts_with(t));
        match start {
            Some(t) => out.push_str(&format!("{t} is:inline{}", &markup[t.len()..])),
            None => out.push_str(markup),
        }
    }
    fn part(&mut self, out: &mut String, u: &Use, level: usize) {
        let p = &self.parts[u.part];
        out.push_str(&format!("<{}", p.name));
        for (prop, g) in p.props.iter().zip(&u.given) {
            match g {
                Given::Say(Say::Prop(i)) => out.push_str(&format!(" {}={{{}}}", prop.name, self.prop(*i))),
                Given::Say(Say::Is(v)) => out.push_str(&format!(" {}={}", prop.name, quoted(v))),
                Given::Nodes(_) => {}
            }
        }
        let slots: Vec<_> = p.props.iter().zip(&u.given).filter_map(|(p, g)| if let Given::Nodes(n) = g { Some((p, n)) } else { None }).collect();
        if slots.is_empty() {
            return out.push_str(" />");
        }
        out.push('>');
        for (p, nodes) in slots {
            out.push_str(&format!("<Fragment slot=\"{}\">", p.name));
            write_all(nodes, level, true, self, out);
            out.push_str("</Fragment>")
        }
        out.push_str(&format!("</{}>", p.name))
    }
    fn slot(&mut self, out: &mut String, prop: usize) {
        out.push_str(&format!("<slot name=\"{}\" />", self.prop(prop)))
    }
}
/// The value of a component's property: between quotes, it would keep `&quot;` as it is written.
fn quoted(v: &str) -> String {
    if v.contains(['"', '&', '\n', '\\', '{', '}']) { format!("{{{}}}", js_string(v)) } else { format!("\"{v}\"") }
}

fn imports(nodes: &[Node], parts: &[Part], from: &str) -> String {
    used(nodes, parts).into_iter().map(|i| format!("import {0} from '{from}{0}.astro'\n", parts[i].name)).collect()
}
fn head(code: &str) -> String {
    if code.is_empty() { String::new() } else { format!("---\n{code}---\n") }
}

pub(super) fn write(s: Site) -> Vec<File> {
    let mut out = vec![];
    let title = s.package();
    let list: String = s.pages.iter().map(|p| format!("- `/{}`: `{}`\n", p.route, path(p))).collect();
    out.push(file("README.md", format!("# {}\n\nDesigned in [Kalka](https://kalka.design) and exported as an [Astro](https://astro.build) project.\n\n```sh\nnpm install\nnpm run dev\n```\n\n## Pages\n\n{list}\nWhat every page has around it is in `src/layouts/Layout.astro`, how it looks in `src/styles`, what repeats in\n`src/components`. Images and fonts are in `public`.\n", if s.name.is_empty() { &title } else { &s.name })));
    let mut package = serde_json::json!({
        "name": title, "type": "module", "version": "0.0.1", "private": true,
        "engines": { "node": ">=22.12.0" },
        "scripts": { "dev": "astro dev", "build": "astro build", "preview": "astro preview" },
        "dependencies": { "astro": "^7.5.3" }
    });
    // The map of the site needs its address.
    let [mut import, mut site] = [String::new(), String::new()];
    if let Some(a) = &s.address {
        package["dependencies"]["@astrojs/sitemap"] = "^3.7.8".into();
        import = "import sitemap from '@astrojs/sitemap'\n".into();
        site = format!("  site: {},\n  integrations: [sitemap()],\n", js_string(a))
    }
    out.push(file("package.json", format!("{}\n", serde_json::to_string_pretty(&package).unwrap_or_default())));
    out.push(file("astro.config.mjs", format!("// @ts-check\n{import}import {{ defineConfig }} from 'astro/config'\n\nexport default defineConfig({{\n{site}  // Spaces between words and links stay as they were designed.\n  compressHTML: false\n}})\n")));
    out.push(file("tsconfig.json", "{\n  \"extends\": \"astro/tsconfigs/strict\",\n  \"include\": [\".astro/types.d.ts\", \"**/*\"],\n  \"exclude\": [\"dist\"]\n}\n"));
    out.push(file(".gitignore", "dist/\n.astro/\nnode_modules/\n.env\n.env.production\n.DS_Store\n"));
    out.push(file("src/styles/global.css", s.css.as_str()));
    if !s.fonts.is_empty() {
        out.push(file("src/styles/fonts.css", s.fonts.as_str()))
    }
    out.push(file("src/layouts/Layout.astro", layout(&s)));
    for p in &s.parts {
        out.push(file(format!("src/components/{}.astro", p.name), component(&s, p)))
    }
    for p in &s.pages {
        out.push(file(path(p), page(&s, p)))
    }
    out.extend(s.script.as_deref().map(|t| file(format!("public/{}", act::FILE), t)));
    out.extend(s.robots("sitemap-index.xml"));
    out.extend(s.files.into_iter().map(|f| File { path: format!("public/{}", f.path), ..f }));
    out
}
fn path(p: &Page) -> String {
    format!("src/pages/{}.astro", if p.route.is_empty() { "index" } else { &p.route })
}

/// What a layout writes for search results and shared links.
const CARD: &str = r#"    {description && <meta name="description" content={description}>}
    {address && <link rel="canonical" href={address}>}
    <meta property="og:type" content="website">
    <meta property="og:title" content={title}>
    {description && <meta property="og:description" content={description}>}
    {address && <meta property="og:url" content={address}>}
    {image && <meta property="og:image" content={new URL(image, Astro.site ?? Astro.url).href}>}
    {image && <meta property="og:image:width" content="{W}">}
    {image && <meta property="og:image:height" content="{H}">}
    <meta name="twitter:card" content={image ? 'summary_large_image' : 'summary'}>
"#;
fn layout(s: &Site) -> String {
    let mut code = String::new();
    if !s.fonts.is_empty() {
        code.push_str("import '../styles/fonts.css'\n")
    }
    code.push_str("import '../styles/global.css'\n");
    let mut t = Astro { parts: &s.parts, own: None };
    let mut body = String::from("\n    <slot />");
    let mut own = "";
    if let Some(f) = &s.frame {
        code.push_str(&imports(&[f.before.as_slice(), &f.after].concat(), &s.parts, "../components/"));
        own = ", look";
        body = format!("\n    <{}", f.tag.tag);
        for (k, v) in &f.tag.attrs {
            if k == "class" { body.push_str(" class={look}") } else { t.attr(&mut body, &f.tag, k, v) }
        }
        body.push('>');
        write_all(&f.before, 3, false, &mut t, &mut body);
        body.push_str("\n      <slot />");
        write_all(&f.after, 3, false, &mut t, &mut body);
        body.push_str(&format!("\n    </{}>", f.tag.tag))
    }
    let mut takes = String::from("  title: string\n");
    let mut names = String::from("title");
    let mut says = String::new();
    let cards = s.has_cards();
    if cards {
        takes.push_str("  description?: string\n  image?: string\n");
        names.push_str(", description, image");
        code.push_str("\n// Pages say what is theirs. The address of the site is in astro.config.mjs.");
        says = CARD.replace("{W}", &launch::SHARED[0].to_string()).replace("{H}", &launch::SHARED[1].to_string());
        if !s.name.is_empty() {
            says.push_str(&format!("    {}\n", launch::meta("property", "og:site_name", &s.name)))
        }
    }
    if !own.is_empty() {
        takes.push_str("  look: string\n")
    }
    code.push_str(&format!("\ninterface Props {{\n{takes}}}\n\nconst {{ {names}{own} }} = Astro.props\n"));
    if cards {
        code.push_str("const address = Astro.site && new URL(Astro.url.pathname, Astro.site).href\n")
    }
    if s.icon {
        says.push_str(&format!("    <link rel=\"icon\" href=\"/{0}\" type=\"image/png\">\n    <link rel=\"apple-touch-icon\" href=\"/{0}\">\n", launch::ICON_FILE))
    }
    if s.address.is_some() {
        says.push_str("    <link rel=\"sitemap\" href=\"/sitemap-index.xml\">\n")
    }
    let mut more: String = s.head.iter().map(|l| format!("    {l}\n")).collect();
    if s.script.is_some() {
        more.push_str(&format!("    <script is:inline src=\"/{}\" defer></script>\n", act::FILE))
    }
    format!("{}<!doctype html>\n<html lang=\"{}\">\n  <head>\n    <meta charset=\"utf-8\">\n    <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n    <title>{{title}}</title>\n{says}{more}  </head>\n  <body>{body}\n  </body>\n</html>\n", head(&code), s.lang)
}
fn component(s: &Site, p: &Part) -> String {
    let mut code = imports(std::slice::from_ref(&p.body), &s.parts, "./");
    let said: Vec<&str> = p.props.iter().filter(|p| !p.is_slot).map(|p| p.name.as_str()).collect();
    if !said.is_empty() {
        if !code.is_empty() {
            code.push('\n')
        }
        code.push_str(&format!("interface Props {{\n{}}}\n\nconst {{ {} }} = Astro.props\n", said.iter().map(|n| format!("  {n}: string\n")).collect::<String>(), said.join(", ")))
    }
    let mut out = head(&code);
    // With no line at the end: a space would come after it among words.
    tree::write(&p.body, 0, false, &mut Astro { parts: &s.parts, own: Some(p) }, &mut out);
    out
}
fn page(s: &Site, p: &Page) -> String {
    let code = format!("import Layout from '../layouts/Layout.astro'\n{}", imports(&p.body, &s.parts, "../components/"));
    let mut out = head(&code);
    let mut says = String::new();
    if !p.description.is_empty() {
        says.push_str(&format!(" description={}", quoted(&p.description)))
    }
    if let Some(i) = &p.image {
        says.push_str(&format!(" image=\"/{i}\""))
    }
    out.push_str(&format!("\n<Layout title={}{says}{}>", quoted(&s.title(p)), if s.frame.is_some() { format!(" look={}", quoted(&p.class)) } else { String::new() }));
    write_all(&p.body, 1, false, &mut Astro { parts: &s.parts, own: None }, &mut out);
    out.push_str("\n</Layout>\n");
    out
}
