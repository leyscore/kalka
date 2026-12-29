// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a public link shows: each screen of a page as a web page, and where clicks go. Nothing else of the
//! document leaves: neither its other pages, nor its comments.
use crate::export::excerpt;
use crate::{Tab, t};
use kalka_canvas::Load;
use kalka_doc::{Doc, Id, name};
use kalka_export::{Excerpt, File, Options, Root, Studio, export, safe_name};
use kalka_proto::clicks::{Goes, clicks};
use kalka_proto::{device, links, player};
use serde_json::{Value, json};

/// The most screens and clicks a server takes, and the longest name of one.
const SCREENS: usize = 200;
const CLICKS: usize = 5000;
const NAME: usize = 64;

/// A page to show, away from the window's thread.
pub struct Shown {
    part: Excerpt,
    load: Load,
    name: String,
    page: String,
    /// Its place among the screens.
    start: usize,
    /// The colour around them.
    around: String,
}
fn is_name(s: &str) -> bool {
    !s.is_empty() && s.len() <= NAME
}
/// Names come from documents: a server takes 200 characters, those of JavaScript.
fn short(s: &str) -> String {
    s.chars().take(100).collect()
}

impl Shown {
    /// `None` when the page has no screen.
    pub fn of(tab: &Tab, page: usize, load: Load) -> Option<Shown> {
        let d = &tab.edit.doc;
        // First those a person reads, then their versions for other widths.
        let mut ids = links::in_order(d, page);
        ids.extend(links::screens(d, page).into_iter().filter(|s| !d.has_attr(*s, name::HIDDEN) && links::source(d, *s).is_some()));
        ids.retain(|s| is_name(d.attr(*s, name::KALKA_ID)));
        let start = player::starts_at(d, page, &[]);
        let start = ids.iter().position(|s| Some(*s) == start).unwrap_or(0);
        if start >= SCREENS {
            ids.swap(0, start)
        }
        ids.truncate(SCREENS);
        Some(Shown { part: excerpt(d, &ids)?, load, name: short(&tab.name()), page: d.pages()[page].id.chars().take(NAME).collect(), start: if start < SCREENS { start } else { 0 }, around: format!("#{}", device::backdrop(d, page).digits()) })
    }
    /// The words a server takes. It takes the stack of the engine.
    pub fn write(self) -> Result<Vec<u8>, String> {
        let (mut d, roots) = self.part.open();
        Ok(self.made(&mut d, &roots)?.to_string().into_bytes())
    }
    /// One web page that plays the prototype by itself, without a network. It takes the stack of the engine.
    pub fn alone(self) -> Result<File, String> {
        let (mut d, roots) = self.part.open();
        let mut all = self.made(&mut d, &roots)?;
        // The versions of a screen for other widths have the same family.
        let id = |i: Id| d.attr(i, name::KALKA_ID).to_string();
        all["families"] = roots.iter().map(|r| (id(r.id), Value::from(links::source(&d, r.id).unwrap_or_else(|| id(r.id))))).collect::<serde_json::Map<_, _>>().into();
        // Without a `<`, no word of the document ends the script it is in.
        let words = all.to_string().replace('<', "\\u003c");
        let title = self.name.replace('&', "&amp;").replace('<', "&lt;");
        // The document's words last: they could hold the names of the others.
        let page = include_str!("alone.html").replace("{around}", &self.around).replacen("{title}", &title, 1);
        let (head, end) = page.rsplit_once("{prototype}").unwrap_or_default();
        Ok(File { path: format!("{} prototype.html", safe_name(&self.name)), bytes: [head, &words, end].concat().into_bytes() })
    }
    fn made(&self, d: &mut Doc, roots: &[Root]) -> Result<Value, String> {
        let ids: Vec<Id> = roots.iter().map(|r| r.id).collect();
        // What is pressed is found by its id: the layers of a page written by hand have none.
        for c in clicks(d, &ids) {
            if !d.has_attr(c.layer, name::KALKA_ID) {
                let id = d.fresh_id();
                d.set_attr(c.layer, name::KALKA_ID, &id)
            }
        }
        let named = |i: Id| d.attr(i, name::KALKA_ID).to_string();
        let mut goes = vec![];
        for c in clicks(d, &ids) {
            let target = match c.goes {
                Goes::Screen(s) => json!({"kind": "screen", "id": named(s)}),
                Goes::Back => json!({"kind": "back"}),
                Goes::Url(u) if u.len() <= 2000 => json!({"kind": "url", "url": u}),
                Goes::Url(_) => continue,
            };
            let layer = named(c.layer);
            if is_name(&layer) && goes.len() < CLICKS {
                goes.push(json!({"screen": named(c.screen), "node": layer, "target": target}))
            }
        }
        let studio = Studio::new(d, self.load.clone());
        studio.cut(d, &ids);
        let roots = studio.roots(d, &ids);
        let mut faces: Vec<String> = vec![];
        let mut screens = vec![];
        let mut start = Value::Null;
        for (i, r) in roots.iter().enumerate() {
            let o = Options { embed: true, marks: true, ..Options::default() };
            let page = export(d, &[*r], &|f| kalka_canvas::whole(&self.load, f), &o).map_err(|e| t(e.0).to_string())?.swap_remove(0).bytes;
            let html = without_faces(&String::from_utf8_lossy(&page), &mut faces);
            let id = d.attr(r.id, name::KALKA_ID);
            if i == 0 || ids.get(self.start) == Some(&r.id) {
                start = json!(id)
            }
            let side = |v: f32, most: f32| f64::from(v.round().clamp(1.0, most));
            screens.push(json!({"id": id, "name": short(&d.layer_name(r.id)), "width": side(r.rect[2], 20_000.0), "height": side(r.rect[3], 100_000.0), "html": html}))
        }
        if screens.is_empty() {
            return Err(t(NO_SCREEN).into());
        }
        Ok(json!({"version": 1, "name": self.name, "pageId": self.page, "start": start, "screens": screens, "links": goes, "fonts": faces.concat(), "tuning": null}))
    }
}
pub const NO_FILE: &str = "This page has no frame to export. Add one, then try again.";
pub const NO_SCREEN: &str = "This page has no frame to share. Add one, then try again.";

/// The page without the fonts at the head of its style. Each weighs a lot and most screens have the same, so
/// they go once.
fn without_faces(html: &str, faces: &mut Vec<String>) -> String {
    const STYLE: &str = "<style>\n";
    const END: &str = "\n}\n";
    let Some(from) = html.find(STYLE).map(|i| i + STYLE.len()) else { return html.into() };
    let mut rest = &html[from..];
    while rest.starts_with("@font-face {")
        && let Some(i) = rest.find(END)
    {
        let (face, after) = rest.split_at(i + END.len());
        if !faces.iter().any(|f| f == face) {
            faces.push(face.into())
        }
        rest = after
    }
    format!("{}{rest}", &html[..from])
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_proto::{Action, Do, On, Reaction, model};

    fn tab(body: &str) -> Tab {
        let mut d = kalka_doc::Doc::new();
        let (body, _) = d.read_page(&format!("<body>{body}</body>"));
        d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: String::new(), internal: false });
        d.start_history();
        Tab::new(d, None)
    }
    /// The engine wants more stack than a test has.
    fn deep<T: Send>(f: impl FnOnce() -> T + Send) -> T {
        kalka_here::thread::scope(|s| kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn_scoped(s, f).unwrap().join().unwrap())
    }
    fn shown(body: &str) -> Value {
        let tab = tab(body);
        let s = Shown::of(&tab, 0, std::sync::Arc::new(|f| match f {
            "fonts/fonts.css" => Some(b"@font-face { font-family: \"Own\"; src: url(\"own.woff2\") }".to_vec().into()),
            "fonts/own.woff2" => Some(b"letters".to_vec().into()),
            _ => None,
        })).unwrap();
        serde_json::from_slice(&deep(|| s.write().unwrap())).unwrap()
    }

    #[test]
    fn a_page_goes_with_its_screens_and_nothing_else() {
        let v = shown(concat!(
            r#"<div data-kalka-id="a" data-kalka-name="Home" style="width:390px;height:800px"><p data-kalka-id="a1">Hello</p></div>"#,
            r#"<div data-kalka-id="b" data-kalka-name="Cart" style="width:390px;height:700px"><p data-kalka-id="b1">Pay</p></div>"#,
            r#"<div data-kalka-id="c" data-kalka-name="Secret" hidden style="width:390px;height:700px"><p>Not yet</p></div>"#
        ));
        assert_eq!(v["start"], "a");
        let s = v["screens"].as_array().unwrap();
        assert_eq!(s.iter().map(|s| (s["name"].as_str().unwrap(), s["width"].as_f64().unwrap(), s["height"].as_f64().unwrap())).collect::<Vec<_>>(), [("Home", 390.0, 800.0), ("Cart", 390.0, 700.0)]);
        let html = s[0]["html"].as_str().unwrap();
        assert!(html.contains("Hello") && html.contains(r#"data-kalka-node-id="a1""#), "{html}");
        assert!(!v.to_string().contains("Secret") && !v.to_string().contains("Not yet"))
    }
    #[test]
    fn a_layer_without_an_id_leads_somewhere() {
        let mut tab = tab(r#"<div data-kalka-id="a" style="width:390px;height:800px"><button>Go</button></div><div data-kalka-id="b" style="width:390px;height:800px"></div>"#);
        let d = &mut tab.edit.doc;
        let button = d.layers(d.by_kalka_id("a").unwrap()).next().unwrap();
        model::write(d, button, &[Reaction::to("b")]);
        let s = Shown::of(&tab, 0, std::sync::Arc::new(|_| None)).unwrap();
        let v: Value = serde_json::from_slice(&deep(|| s.write().unwrap())).unwrap();
        let l = &v["links"][0];
        assert_eq!((&l["screen"], &l["target"]["id"]), (&json!("a"), &json!("b")));
        assert!(v["screens"][0]["html"].as_str().unwrap().contains(&format!("data-kalka-node-id=\"{}\"", l["node"].as_str().unwrap())));
        // The document itself is as it was.
        assert!(!tab.edit.doc.has_attr(button, name::KALKA_ID))
    }
    #[test]
    fn a_file_plays_it_alone() {
        let mut tab = tab(concat!(
            r#"<div data-kalka-id="a" data-kalka-name="Home" style="width:900px;height:600px"><p data-kalka-id="a1">Cart &lt;/script&gt; {prototype}</p></div>"#,
            r#"<div data-kalka-id="b" data-kalka-name="Cart" style="width:900px;height:1400px"><p data-kalka-id="b1">Back</p><a href="https://example.com">Out</a></div>"#
        ));
        let d = &mut tab.edit.doc;
        for (from, a) in [("a1", Action::to(Do::Navigate, "b")), ("b1", Action::new(Do::Back))] {
            let id = d.by_kalka_id(from).unwrap();
            model::write(d, id, &[Reaction::new(On::Click, vec![a])])
        }
        let s = Shown::of(&tab, 0, std::sync::Arc::new(|_| None)).unwrap();
        let f = deep(|| s.alone().unwrap());
        // To try it in a browser.
        if let Ok(to) = std::env::var("KALKA_SHOTS") {
            kalka_here::fs::write(format!("{to}/alone.html"), &f.bytes).unwrap()
        }
        assert!(f.path.ends_with(" prototype.html"));
        let page = String::from_utf8(f.bytes).unwrap();
        assert_eq!(page.matches("</script>").count(), 2);
        let words = page.split_once(r#"id="prototype">"#).unwrap().1.split_once("</script>").unwrap().0;
        let v: Value = serde_json::from_str(words).unwrap();
        assert_eq!((&v["families"]["a"], &v["start"], v["links"].as_array().unwrap().len()), (&json!("a"), &json!("a"), 2));
        assert!(v["screens"][0]["html"].as_str().unwrap().contains("{prototype}") && page.contains("background: #1E1E1E"))
    }
    #[test]
    fn fonts_go_in_it() {
        let one = |id| format!(r#"<div data-kalka-id="{id}" style="width:390px;height:80px;font-family:Own"><p>Hello</p></div>"#);
        let v = shown(&(one("a") + &one("b")));
        let fonts = v["fonts"].as_str().unwrap();
        assert!(fonts.matches("@font-face").count() == 1 && fonts.contains("url('data:font/woff2;base64,"), "{fonts}");
        assert!(!v["screens"].to_string().contains("@font-face"))
    }
    #[test]
    fn fonts_go_once() {
        let page = |more: &str| format!("<html><style>\n@font-face {{\n  font-family: \"A\";\n}}\n{more}p {{\n  color: red;\n}}\n</style></html>");
        let mut faces = vec![];
        let one = without_faces(&page(""), &mut faces);
        let two = without_faces(&page("@font-face {\n  font-family: \"B\";\n}\n"), &mut faces);
        assert_eq!(one, "<html><style>\np {\n  color: red;\n}\n</style></html>");
        assert_eq!((two == one, faces.len()), (true, 2));
    }
}
