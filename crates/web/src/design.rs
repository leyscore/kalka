// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A project exported from Claude Design: `canvas.json`, a component a file, their design systems and
//! their uploads. Each board becomes an artboard where the canvas had it.
//!
//! Components fill themselves with a script. It runs in the system's web view, through `kalka-live`,
//! in one go for all of them; see `design.js`. What comes back is a page as any other.
use crate::file::{HERE, beside, named};
use crate::page::{self, Source};
use crate::{Why, css, get, web};
use kalka_doc::{Doc, escape_attr, escape_text};
use kalka_files::{Added, Folder, Index};
use kalka_live::{Event, File};
use kalka_parts::variables::Variables;
use serde_json::{Value, json};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::channel;
use std::sync::{Arc, Mutex};

const ENDING: &str = ".dc.html";
/// How far down a folder a project is looked for, and in how many files.
const DEEPEST: usize = 8;
const MOST_FILES: usize = 20_000;
/// The most boards one project may show.
const MOST_BOARDS: usize = 1000;

/// What runs the scripts of a project.
enum Scripts {
    /// `kalka-page`, which holds the system's web view.
    Program(PathBuf),
    /// They ran elsewhere: what the page answered.
    Ran(String),
    /// Nothing yet: the page to run is only written there.
    Told(Arc<Mutex<Option<String>>>, bool),
}
thread_local! {
    static RAN: RefCell<HashMap<PathBuf, String>> = RefCell::default();
}
/// The page that runs the scripts of a project, for an app that is in a browser itself: it has it run apart, and gives
/// the words of its `#answer` to [`scripts_ran`] before it opens the project. Without `logic`, everything is shown as it
/// stands when no script runs.
pub fn scripts_of(path: &Path, logic: bool) -> Option<String> {
    let told = Arc::new(Mutex::new(None));
    let _ = with(path, Scripts::Told(told.clone(), logic));
    told.lock().ok()?.take()
}
/// The next opening of this project uses this answer.
pub fn scripts_ran(path: &Path, answer: String) {
    RAN.with_borrow_mut(|r| r.insert(path.into(), answer));
}

pub struct Design {
    pub document: (Doc, Folder, Added),
    pub artboards: usize,
    /// Pictures, fonts and style sheets that its pages name and that did not come.
    pub missing: usize,
    /// Components whose script did not run: they show what their page keeps for that case.
    pub still: Vec<String>,
}

/// Where a project's files are.
enum Place {
    Folder(PathBuf),
    Archive(RefCell<kalka_here::fs::File>, Index),
}

impl Place {
    fn read(&self, name: &str) -> Option<Vec<u8>> {
        match self {
            Place::Folder(p) => kalka_here::fs::read(beside(p, name)?).ok(),
            Place::Archive(f, i) => i.read(&mut *f.borrow_mut(), name),
        }
    }
    fn text(&self, name: &str) -> String {
        String::from_utf8_lossy(&self.read(name).unwrap_or_default()).into_owned()
    }
}

/// The names of the files of a folder, by their paths. Links are not followed.
fn list(top: &Path) -> Vec<String> {
    let mut out = vec![];
    let mut todo = vec![(top.to_path_buf(), String::new(), 0)];
    while let Some((folder, path, deep)) = todo.pop() {
        for e in kalka_here::fs::read_dir(folder).into_iter().flatten().flatten() {
            let (Ok(kind), Ok(name)) = (e.file_type(), e.file_name().into_string()) else { continue };
            if name.starts_with('.') || name == "node_modules" || name == "__MACOSX" {
                continue;
            }
            if kind.is_dir() && deep < DEEPEST {
                todo.push((e.path(), format!("{path}{name}/"), deep + 1))
            } else if kind.is_file() {
                out.push(format!("{path}{name}"))
            }
            if out.len() >= MOST_FILES {
                return out;
            }
        }
    }
    out
}

/// The folder a project is in: the one of `canvas.json`, best one called `project`, or else that of the
/// component least deep.
fn root_of(names: &[String]) -> Option<&str> {
    let rank = |n: &str| {
        let (folder, file) = parted(n);
        let kind = match file {
            "canvas.json" if folder.trim_end_matches('/').ends_with("project") => 0,
            "canvas.json" => 1,
            f if f.ends_with(ENDING) => 2,
            _ => return None,
        };
        Some((kind, n.matches('/').count(), folder.to_string()))
    };
    names.iter().filter_map(|n| Some((rank(n)?, parted(n).0))).min().map(|r| r.1)
}

/// A path as its folder, with the slash, and its file.
fn parted(path: &str) -> (&str, &str) {
    path.split_at(path.rfind('/').map_or(0, |i| i + 1))
}

/// The upload a page asks for, however it calls it: `/_blob/ab12`, `../_blob/ab12.png`.
fn upload(path: &str) -> Option<&str> {
    let at = path.rfind("_blob/").filter(|i| *i == 0 || path.as_bytes()[i - 1] == b'/')?;
    path[at + 6..].split('.').next().filter(|id| !id.is_empty() && !id.contains('/'))
}

/// Whether a folder holds a project. It is no document of Kalka then.
pub fn is_design(folder: &Path) -> bool {
    root_of(&list(folder)).is_some()
}

/// Opens the archive or the folder of a project, or one component with those it uses. `live` is the
/// program that runs their scripts. Pictures of the web are asked for: call it from a thread of its own.
pub fn from_design(path: &Path, live: Option<&Path>) -> Result<Design, Why> {
    match RAN.with_borrow_mut(|r| r.remove(path)) {
        Some(answer) => with(path, Scripts::Ran(answer)),
        None => with(path, live.map_or_else(|| Scripts::Told(Arc::default(), true), |l| Scripts::Program(l.into()))),
    }
}
fn with(path: &Path, live: Scripts) -> Result<Design, Why> {
    let unread = |e: std::io::Error| Why::Bad(kalka_files::Bad(e.to_string()));
    let alone = path.file_name().and_then(|n| n.to_str()).filter(|n| n.ends_with(ENDING) && !kalka_here::is_dir(&path));
    let (place, names) = if kalka_here::is_dir(&path) || alone.is_some() {
        let folder = if alone.is_some() { path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new(".")) } else { path };
        let names = list(folder);
        (Place::Folder(kalka_here::fs::canonicalize(&folder).map_err(unread)?), names)
    } else {
        let mut f = kalka_here::fs::File::open(path).map_err(unread)?;
        let index = Index::open(&mut f).map_err(Why::Bad)?;
        let names = index.names().map(String::from).collect();
        (Place::Archive(RefCell::new(f), index), names)
    };
    let root = if alone.is_some() { "" } else { root_of(&names).ok_or(Why::NoDesign)? }.to_string();
    let title = path.file_stem().unwrap_or_default().to_string_lossy().trim_end_matches(".dc").to_string();
    let alone = alone.map(|n| n.trim_end_matches(ENDING).to_string());
    crate::deep(move || open(&place, &names, &root, &title, alone, &live))
}

/// A component on the canvas.
#[derive(Default)]
struct Board {
    name: String,
    title: String,
    /// `None` when the canvas does not place it.
    at: Option<(f64, f64)>,
    size: Option<(f64, f64)>,
    page: usize,
    /// It grows with what it holds.
    fills: bool,
    radius: Option<f64>,
}

/// A component once its script has run.
struct Filled {
    html: String,
    head: String,
    lang: String,
    title: String,
    size: (f32, f32),
    still: Vec<String>,
}

impl Filled {
    fn read(v: &Value) -> Option<Filled> {
        let word = |k: &str| Some(v[k].as_str()?.to_string());
        let size = (v["size"][0].as_f64()? as f32, v["size"][1].as_f64()? as f32);
        let still = each(&v["still"]).iter().filter_map(|s| s.as_str().map(String::from)).collect();
        Some(Filled { html: word("html")?, head: word("head")?, lang: word("lang")?, title: word("title")?, size, still })
    }
}

fn each(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], |a| a)
}
/// The members of an object, in their order.
fn members(v: &Value) -> impl Iterator<Item = (&String, &Value)> {
    v.as_object().into_iter().flatten()
}
fn word<'v>(v: &'v Value, key: &str) -> &'v str {
    v[key].as_str().unwrap_or("").trim()
}
fn two(v: &Value, a: &str, b: &str) -> Option<(f64, f64)> {
    Some((v[a].as_f64()?, v[b].as_f64()?))
}

fn open(place: &Place, names: &[String], root: &str, title: &str, alone: Option<String>, live: &Scripts) -> Result<Design, Why> {
    let mine: Vec<&str> = names.iter().filter_map(|n| n.strip_prefix(root)).collect();
    let components: BTreeMap<&str, String> = mine.iter().filter_map(|n| Some((n.strip_suffix(ENDING)?, place.text(&format!("{root}{n}"))))).collect();
    let uploads: BTreeMap<&str, &str> = names.iter().filter_map(|n| Some((upload(n)?, n.as_str()))).collect();
    let canvas = match place.read(&format!("{root}canvas.json")).filter(|_| alone.is_none()) {
        Some(b) => serde_json::from_slice::<Value>(&b).map_err(|_| Why::Bad(kalka_files::Bad("canvas.json".into())))?,
        None => Value::Null,
    };
    let pages: Vec<(&str, &str)> = each(&canvas["pages"]).iter().map(|p| (word(p, "id"), word(p, "name"))).filter(|p| !p.0.is_empty()).collect();
    let page_of = |v: &Value| pages.iter().position(|p| p.0 == word(v, "page")).unwrap_or(0);
    let mut boards = boards_of(&canvas, &components, page_of);
    match &alone {
        Some(n) => boards = vec![Board { name: n.clone(), ..Board::default() }],
        // The components that no board shows. Those of a design system are for the others to use.
        None => {
            let shown: HashSet<String> = boards.iter().map(|b| b.name.clone()).collect();
            boards.extend(components.keys().filter(|n| !n.starts_with("ds/") && !shown.contains(**n)).map(|n| Board { name: n.to_string(), ..Board::default() }))
        }
    }
    boards.truncate(MOST_BOARDS);
    let filled = fill(&components, &boards, live)?;
    stand(&mut boards, &filled);

    let mut missing = BTreeSet::new();
    let mut far = web(get::Site::new(false));
    let mut get = |want: Vec<String>| {
        let (mine, other): (Vec<String>, Vec<String>) = want.into_iter().partition(|u| u.starts_with(HERE));
        let found = |u: &String| {
            let path = named(u)?;
            let name = upload(&path).and_then(|id| uploads.get(id)).map_or_else(|| format!("{root}{path}"), |n| n.to_string());
            Some((u.clone(), place.read(&name)?))
        };
        let mut came: Vec<_> = mine.iter().filter_map(found).collect();
        came.extend(far(other.clone()));
        missing.extend(mine.into_iter().chain(other).filter(|u| came.iter().all(|c| c.0 != *u)));
        came
    };

    let mut layers = vec![String::new(); pages.len().max(1)];
    let mut places = vec![vec![]; layers.len()];
    let (mut fonts, mut files) = (vec![], Added::new());
    let mut id = layers.len();
    let mut next = |page: usize, at: (f64, f64)| {
        id += 1;
        let name = format!("0:{id}");
        places[page].push(json!({ "id": name, "x": at.0, "y": at.1 }));
        name
    };
    for (_, v) in members(&canvas["notes"]) {
        if let Some((at, write)) = note(v) {
            let page = page_of(v);
            layers[page].push_str(&write(&next(page, at)))
        }
    }
    let mut artboards = 0;
    for (b, f) in boards.iter().zip(&filled) {
        let html = format!("<!doctype html><html lang=\"{}\"><head>{}</head><body>{}</body></html>", f.lang.replace(['"', '&', '<'], ""), f.head, f.html);
        let base = format!("{HERE}{}", parted(&b.name).0);
        let at = b.at.unwrap_or_default();
        let id = next(b.page, at);
        let mut look = if b.fills { String::new() } else { format!("height: {}px; ", f.size.1) };
        if let Some(r) = b.radius {
            look.push_str(&format!("border-radius: {r}px; "))
        }
        let s = Source { html: &html, base: &base, name: &b.title, came: css::Came::new(), size: None, window: f.size, mark: format!(" data-kalka-id=\"{id}\""), look, marks: false };
        let Some(a) = page::artboard(s, &mut get) else { continue };
        layers[b.page].push_str(&a.html);
        files.extend(a.files);
        fonts.extend(a.fonts.into_iter().filter(|f| !fonts.contains(f)).collect::<Vec<_>>());
        artboards += 1
    }
    if artboards == 0 {
        return Err(Why::Empty);
    }
    let title = Some(word(&canvas, "title")).filter(|t| !t.is_empty()).unwrap_or(title);
    let whole: Vec<_> = layers
        .into_iter()
        .zip(places)
        .enumerate()
        .map(|(i, (html, at))| (pages.get(i).map(|p| p.1).filter(|n| !n.is_empty()).map_or_else(|| format!("Page {}", i + 1), String::from), html, Value::from(at)))
        .collect();
    let mut document = page::together(title, &whole, &fonts, files).map_err(Why::Bad)?;
    let tokens = mine.iter().filter(|n| n.starts_with("ds/") && n.ends_with("/tokens.json") && n.matches('/').count() == 2);
    for from in tokens.filter_map(|n| Variables::read_file(&place.text(&format!("{root}{n}")))) {
        let d = &mut document.0;
        let mut v = Variables::of(d);
        v.take_in(d, &from, false);
        v.save(d, "Open");
    }
    document.0.start_history();
    document.0.mark_unsaved();
    let still: BTreeSet<String> = filled.into_iter().flat_map(|f| f.still).collect();
    Ok(Design { document, artboards, missing: missing.len(), still: still.into_iter().collect() })
}

/// The boards the canvas places, back to front. Those its order forgets come after.
fn boards_of(c: &Value, components: &BTreeMap<&str, String>, page_of: impl Fn(&Value) -> usize) -> Vec<Board> {
    let name = |file: &str| file.trim_start_matches("./").trim_start_matches('/').strip_suffix(ENDING).map(String::from);
    let order: Vec<String> = each(&c["order"]).iter().filter_map(|o| name(o.as_str()?)).collect();
    let read = |(file, v): (&String, &Value)| {
        let name = name(file).filter(|n| components.contains_key(&**n))?;
        let size = two(v, "w", "h").filter(|s| s.0 >= 1.0 && s.1 >= 1.0)?;
        Some(Board { title: word(v, "title").into(), at: Some(two(v, "x", "y")?), size: Some(size), page: page_of(v), fills: word(v, "expand") == "fill", radius: v["radius"].as_f64(), name })
    };
    let mut all: Vec<Board> = members(&c["boards"]).filter_map(read).collect();
    all.sort_by_key(|b| order.iter().position(|o| *o == b.name).unwrap_or(usize::MAX));
    all
}

/// Gives its place to every board. Those the canvas did not place go in a row under the others.
fn stand(boards: &mut [Board], filled: &[Filled]) {
    let under = boards.iter().filter(|b| b.page == 0).filter_map(|b| Some(b.at?.1 + b.size?.1 + 120.0)).reduce(f64::max).unwrap_or(0.0);
    let mut x = 0.0;
    for (b, f) in boards.iter_mut().zip(filled) {
        if b.title.is_empty() {
            b.title = if f.title.is_empty() || b.at.is_some() { parted(&b.name).1.into() } else { f.title.clone() }
        }
        if b.at.is_none() {
            b.at = Some((x, under));
            x += f.size.0 as f64 + 80.0
        }
    }
}

/// Has the scripts of all boards run. One that never ends takes the others with it: they are then all
/// shown without.
fn fill(components: &BTreeMap<&str, String>, boards: &[Board], live: &Scripts) -> Result<Vec<Filled>, Why> {
    let boards: Vec<Value> = boards.iter().map(|b| json!({ "name": b.name, "w": b.size.map(|s| s.0), "h": b.size.map(|s| s.1) })).collect();
    let read = |answer: &str| each(&serde_json::from_str(answer).ok()?).iter().map(Filled::read).collect::<Option<Vec<_>>>().filter(|f| f.len() == boards.len());
    let written = |logic: bool| {
        // Nothing in it may end the element it is in.
        let project = json!({ "components": components, "boards": boards, "logic": logic }).to_string().replace('<', "\\u003c");
        format!("<!doctype html><html><head><meta charset=\"utf-8\"></head><body><script type=\"application/json\" id=\"project\">{project}</script><script>{}</script></body></html>", include_str!("design.js"))
    };
    let live = match live {
        Scripts::Program(p) => p,
        Scripts::Ran(answer) => return read(answer).ok_or(Why::NoWebView),
        Scripts::Told(to, logic) => {
            if let Ok(mut to) = to.lock() {
                *to = Some(written(*logic))
            }
            return Err(Why::NoWebView);
        }
    };
    let run = |logic: bool| {
        let (tell, told) = channel();
        let files = vec![File { address: "index.html".into(), kind: "text/html".into(), bytes: written(logic).into_bytes() }];
        let _run = kalka_live::read_own(live, files, "index.html", page::WINDOW.0 as u32, page::WINDOW.1 as u32, move |e| {
            let _ = tell.send(e);
        })?;
        let page = told.into_iter().find_map(|e| match e {
            Event::Page(p) => Some(Ok(p)),
            Event::Failed(w) => Some(Err(w)),
            _ => None,
        });
        let html = page.unwrap_or(Err(kalka_live::Why::Broken))?.html;
        let answer = html.split_once("<pre id=\"answer\">").and_then(|p| p.1.split_once("</pre>"));
        answer.and_then(|a| read(a.0)).ok_or(kalka_live::Why::Broken)
    };
    match run(true) {
        Err(kalka_live::Why::NoWebView) => Err(Why::NoWebView),
        Err(_) => run(false).map_err(|_| Why::NoWebView),
        Ok(f) => Ok(f),
    }
}

/// A note of the canvas: where it is, and its layer once it has an identity. Shapes, pen strokes and
/// pictures of the canvas are not notes.
fn note(v: &Value) -> Option<((f64, f64), impl Fn(&str) -> String)> {
    let (text, kind) = (word(v, "text").to_string(), word(v, "kind"));
    if text.is_empty() || !matches!(kind, "" | "title1") {
        return None;
    }
    let title = kind == "title1";
    let wide = v["maxW"].as_f64().or(v["w"].as_f64()).filter(|w| *w >= 1.0);
    let paper = match word(v, "fill") {
        "gray" => "#ececec",
        "red" => "#ffd9d6",
        "orange" => "#ffe3c2",
        "green" => "#d9f2d6",
        "teal" => "#cdefea",
        "blue" => "#d6e6ff",
        "purple" => "#e7dcff",
        "pink" => "#ffdcee",
        _ => "#fff2b3",
    };
    Some((two(v, "x", "y")?, move |id: &str| {
        let mut out = format!("<div data-kalka-id=\"{id}\" data-kalka-name=\"");
        escape_attr(&mut out, &text.chars().take(32).collect::<String>().replace('\n', " "));
        // A title stands on the canvas itself, which is dark or light.
        out.push_str(&match (title, wide) {
            (true, Some(w)) => format!("\" style=\"width: {w}px; font-family: Inter; font-size: 72px; font-weight: 700; line-height: 1.1; color: #808080; white-space: pre-wrap\">"),
            (true, None) => "\" style=\"font-family: Inter; font-size: 72px; font-weight: 700; line-height: 1.1; color: #808080; white-space: pre\">".into(),
            _ => format!("\" style=\"box-sizing: border-box; width: {}px; padding: 16px; background-color: {paper}; border-radius: 6px; font-family: Inter; font-size: 16px; line-height: 22px; color: #1a1a1a; white-space: pre-wrap\">", wide.unwrap_or(240.0)),
        });
        escape_text(&mut out, &text);
        out + "</div>"
    }))
}
