// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Kalka without a window, for scripts and agents: `kalka export`, `kalka info`, `kalka tools` and `kalka tool`.
use crate::export;
use crate::files::{Files, any_file};
use kalka_agent::{Answer, Desk, Outcome, Studio, Worker};
use kalka_canvas::Load;
use kalka_doc::{Doc, Id};
use kalka_files::{Added, Copier, Folder};
use kalka_gfx::Rect;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::mpsc::channel;

const HELP: &str = "kalka <file>…              opens files in the app
kalka export <document> …  a file or a website of its frames; `kalka export -h` says which
kalka info <document>      its pages and their frames, as JSON
kalka tools [<words>]      what agents can do in a document, or only what these words find
kalka tool <document> <name> ['<JSON>'] [--page <name>] [-o <file>] [--picture <file.jpg>]
                           does it on the first page, or that one, and saves the document: in its place, or in the file of -o

A document is a .kalka, a folder of Kalka, or any file the app opens: .fig, .pen, .penpot, .sketch, .xd, .html.
";

/// Does what the first word asks and gives what the program ends with. `None`: it is for the window.
pub fn run(args: &[String]) -> Option<i32> {
    let (first, rest) = args.split_first()?;
    let work: fn(&[String]) -> Result<String, String> = match first.as_str() {
        "-h" | "--help" | "help" => |_| Ok(HELP.trim_end().into()),
        "-v" | "--version" => |_| Ok(format!("Kalka {}", env!("CARGO_PKG_VERSION"))),
        "export" => export::command::run,
        "info" => info,
        "tools" => tools,
        "tool" => tool,
        _ => return None,
    };
    let rest = rest.to_vec();
    // The engine wants a deep stack.
    let done = kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn(move || work(&rest)).map_err(|e| e.to_string());
    Some(match done.and_then(|d| d.join().unwrap_or_else(|_| Err("Something in this document stopped Kalka.".into()))) {
        Ok(said) => {
            println!("{said}");
            0
        }
        Err(e) => {
            eprintln!("{e}");
            1
        }
    })
}

/// What needs the window, its keys or its canvas, or lasts longer than one call.
#[rustfmt::skip]
const IN_THE_WINDOW: &[&str] = &[
    "run_tool", "find_tools", "get_selection", "select_nodes", "viewport_zoom_to_fit", "undo", "redo", "set_status", "plan_sections",
    "finish_working_on_nodes", "generate_image", "generate_svg", "vectorize_image", "find_photo", "find_icons", "update_project_memory", "get_comments", "reply_to_comment",
    "resolve_comment", "add_comment", "get_frame_reviews", "set_frame_review", "switch_page", kalka_agent::PROJECT,
    "open_file", "new_document", "save_file",
    "arrange_layers", "get_code", "export_layers", "find_fonts", "add_font", "add_screen_sizes", "find_library_components", "add_library_component", "import_website",
];
fn alone(t: &kalka_agent::Tool) -> bool {
    !kalka_agent::SITES.contains(&t.name) && !IN_THE_WINDOW.contains(&t.name)
}
fn tools(words: &[String]) -> Result<String, String> {
    if words.is_empty() {
        return Ok(kalka_agent::tools().iter().filter(|t| alone(t)).map(|t| format!("{}  {}", t.name, t.takes)).collect::<Vec<_>>().join("\n"));
    }
    Ok(kalka_agent::find(&words.join(" ")))
}

fn info(args: &[String]) -> Result<String, String> {
    let [file] = args else { return Err("kalka info <document>".into()) };
    let (d, ..) = any_file(Path::new(file)).map_err(|e| e.0)?;
    let frame = |i: Id| json!({ "id": kalka_agent::id_of(&d, i), "name": d.layer_name(i), "width": d.style(i, "width"), "height": d.style(i, "height") });
    let pages: Vec<Value> = d.pages().iter().filter(|p| !p.internal).map(|p| json!({ "name": p.name, "frames": d.layers(p.body).map(frame).collect::<Vec<_>>() })).collect();
    serde_json::to_string_pretty(&json!({ "name": d.name, "pages": pages })).map_err(|e| e.to_string())
}

/// A document no window shows.
struct Table {
    doc: Doc,
    page: usize,
    picked: Vec<Id>,
    files: Arc<Files>,
}
impl Desk for Table {
    fn doc(&self) -> &Doc {
        &self.doc
    }
    fn doc_mut(&mut self) -> &mut Doc {
        &mut self.doc
    }
    fn page(&self) -> usize {
        self.page
    }
    fn open_page(&mut self, page: usize) {
        self.page = page
    }
    fn picked(&self) -> &[Id] {
        &self.picked
    }
    fn pick(&mut self, ids: Vec<Id>) {
        self.picked = ids
    }
    fn rect_of(&self, _: Id) -> Option<Rect> {
        None
    }
    fn show(&mut self, _: &[Id]) {}
    fn load(&self) -> Load {
        let files = self.files.clone();
        Arc::new(move |f| files.data(f))
    }
}

#[derive(Default, Debug, PartialEq)]
struct Asked {
    document: String,
    name: String,
    args: Value,
    page: Option<String>,
    out: Option<PathBuf>,
    picture: Option<PathBuf>,
}
fn asked(args: &[String]) -> Result<Asked, String> {
    let (mut a, mut plain) = (Asked { args: json!({}), ..Asked::default() }, vec![]);
    let mut all = args.iter();
    while let Some(x) = all.next() {
        let mut next = || all.next().ok_or(format!("{x} needs a value."));
        match x.as_str() {
            "-o" | "--output" => a.out = Some(next()?.into()),
            "--picture" => a.picture = Some(next()?.into()),
            "--page" => a.page = Some(next()?.clone()),
            o if o.starts_with('-') => return Err(format!("There is no option {o}.")),
            _ => plain.push(x),
        }
    }
    match plain[..] {
        [d, n] => (a.document, a.name) = (d.clone(), n.clone()),
        [d, n, j] => {
            (a.document, a.name) = (d.clone(), n.clone());
            a.args = serde_json::from_str(j).ok().filter(Value::is_object).ok_or("What the tool takes is written as a JSON object: '{\"id\": \"4\"}'.")?
        }
        _ => return Err(HELP.into()),
    }
    Ok(a)
}
fn tool(args: &[String]) -> Result<String, String> {
    let a = asked(args)?;
    let (name, args) = kalka_agent::meant(a.name, a.args);
    if !kalka_agent::named(&name).is_some_and(alone) {
        return Err(format!("There is no tool {name} here. `kalka tools` lists them."));
    }
    let path = Path::new(&a.document);
    let (doc, folder, added) = any_file(path).map_err(|e| e.0)?;
    let ours = !folder.is_nowhere();
    let page = match &a.page {
        Some(n) => doc.pages().iter().position(|p| p.name == *n || p.id == *n).ok_or(format!("There is no page {n}."))?,
        None => doc.pages().iter().position(|p| !p.internal).unwrap_or(0),
    };
    let mut t = Table { page, doc, picked: vec![], files: Arc::new(Files::new(Some(folder.clone()), added.clone())) };
    let before = t.doc.rev();
    let answer = match kalka_agent::run(&mut t, &mut Worker::default(), &name, &args) {
        Outcome::Done(a) => a,
        Outcome::Look(s) => {
            let (tell, told) = channel();
            Studio::default().take(s, move |a| drop(tell.send(a)));
            told.recv().map_err(|e| e.to_string())?
        }
    };
    let Answer { text, pictures, failed } = answer;
    if failed {
        return Err(text);
    }
    let mut said = text;
    match &a.picture {
        Some(to) => {
            for (i, p) in pictures.iter().enumerate() {
                // The first one has the name that was asked, the others a number.
                let to = if i == 0 { to.clone() } else { to.with_extension(format!("{}.jpg", i + 1)) };
                kalka_here::fs::write(&to, p).map_err(|e| format!("{}: {e}", to.display()))?;
                said += &format!("\n{}", to.display())
            }
        }
        None if !pictures.is_empty() => said += "\n--picture <file.jpg> keeps the picture.",
        None => {}
    }
    if t.doc.rev() != before {
        match &a.out {
            Some(to) => write(&t.doc, &folder, &added, to)?,
            None if ours => _ = folder.save(&Copier::default().copy(&t.doc), &added, false).map_err(|e| match e {
                kalka_files::NotSaved::Changed => "Another app changed this document meanwhile: nothing was saved.".to_string(),
                kalka_files::NotSaved::Bad(b) => b.0,
            })?,
            None => return Err(format!("{said}\nNothing was saved: say where with -o, {} stays as it is.", path.display())),
        }
    }
    Ok(said)
}
/// Writes a document somewhere, as a `.fig` when the name says so.
pub(crate) fn write(d: &Doc, from: &Folder, added: &Added, to: &Path) -> Result<(), String> {
    let copy = Copier::default().copy(d);
    if to.extension().is_some_and(|e| e.eq_ignore_ascii_case("fig")) {
        return crate::files::figma(&d.name, &Files::new(Some(from.clone()), added.clone()), &copy, to).map_err(|e| e.0);
    }
    from.save_as(&copy, added, to).map(|_| ()).map_err(|e| e.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!("kalka-line-{}-{name}", kalka_here::run_number()));
        let _ = kalka_here::fs::remove_dir_all(&p);
        kalka_here::fs::create_dir_all(&p).unwrap();
        p
    }
    fn line(all: &[&str]) -> i32 {
        run(&all.iter().map(|s| s.to_string()).collect::<Vec<_>>()).expect("it needs no window")
    }

    #[test]
    fn a_fig_is_read_converted_and_changed_without_a_window() {
        let dir = dir("fig");
        let at = |p: &str| dir.join(p).display().to_string();
        kalka_here::fs::write(dir.join("Card.fig"), include_bytes!("files/card.fig")).unwrap();
        assert_eq!(line(&["info", &at("Card.fig")]), 0);
        assert_eq!(line(&["export", &at("Card.fig"), "-f", "kalka", "-o", &at("Card.kalka")]), 0);
        // Never over a document.
        assert_eq!(line(&["export", &at("Card.fig"), "-f", "kalka", "-o", &at("Card.kalka")]), 1);
        let write = r#"{"html":"<div data-kalka-name='Added' style='width:300px;height:200px'>Hi</div>"}"#;
        assert_eq!(line(&["tool", &at("Card.kalka"), "write_html", write]), 0);
        let (d, ..) = any_file(&dir.join("Card.kalka")).unwrap();
        assert!(d.walk(d.pages()[0].body).any(|i| d.layer_name(i) == "Added"));
        // A file of another app stays as it is.
        let was = kalka_here::fs::read(dir.join("Card.fig")).unwrap();
        assert_eq!(line(&["tool", &at("Card.fig"), "write_html", write]), 1);
        assert_eq!(kalka_here::fs::read(dir.join("Card.fig")).unwrap(), was);
        assert_eq!(line(&["tool", &at("Card.fig"), "write_html", write, "-o", &at("New.fig")]), 0);
        let (d, ..) = any_file(&dir.join("New.fig")).unwrap();
        assert!(d.walk(d.pages()[0].body).any(|i| d.layer_name(i) == "Added"));
        assert_eq!(line(&["tool", &at("Card.kalka"), "no_such_tool"]), 1);
        kalka_here::fs::remove_dir_all(&dir).unwrap()
    }
    #[test]
    fn every_tool_of_the_list_is_known_without_the_window() {
        for t in kalka_agent::tools().iter().filter(|t| alone(t)) {
            let mut desk = Table { doc: kalka_files::blank(), page: 0, picked: vec![], files: Arc::new(Files::new(None, Added::new())) };
            if let Outcome::Done(a) = kalka_agent::run(&mut desk, &mut Worker::default(), t.name, &json!({})) {
                assert!(!a.text.contains("There is no tool"), "{}", a.text)
            }
        }
        for n in IN_THE_WINDOW {
            assert!(kalka_agent::named(n).is_some(), "{n}")
        }
    }
    #[test]
    fn what_is_for_the_window_is_left_to_it() {
        assert!(run(&["Shop.kalka".into()]).is_none() && run(&[]).is_none());
        assert!(asked(&["a.kalka".into(), "undo".into(), "[1]".into()]).unwrap_err().contains("JSON"))
    }
}
