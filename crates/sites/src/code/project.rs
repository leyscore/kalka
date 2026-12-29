// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site made of files, in a folder of this computer.
//!
//! The tool of the site draws a copy of the folder, where what waits is written. The folder itself is only written by
//! [`Platform::publish`]: until then nothing the person did here is in it, and whoever works on it meanwhile loses
//! nothing, for what waits is put again on what they wrote.
//!
//! Drawing a page runs the code of the project, as `npm run dev` does: whoever opens a folder has to have said yes to
//! that once. Its contents are read without running anything.
use super::change::{self, On, Site as Written};
use super::digest::digest;
use super::files::{Files, File, ITEM, Sort, spliced};
use super::follow;
use super::lists::{Shelf, shelves};
use super::merge::merged;
use super::names::Names;
use super::played;
use super::react;
use super::run::{self, Had, Serves, broken};
use super::seen::{Seen, seen};
use super::style::{Edits, Splice, shared};
use super::markup::{Attr, Code, Kind, Lang, Val};
use crate::book::{Book, Kept, Pair};
use crate::model::*;
use crate::tree::Tree;
use crate::{Trouble, plain, s};
use kalka_net::{Ask, Net};
use serde_json::{Value as Json, json};
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use kalka_here::Instant;
use std::time::Duration;

const PER_PAGE: usize = 50;
/// How long the tool of the site is given to start: it may prepare its libraries the first time.
const STARTS: Duration = Duration::from_secs(120);
/// A plugin for Astro. The one of Solid keeps what changed for itself, and the page then keeps the rules it had: here
/// all that depends on a file is forgotten before any other plugin is told.
const FRESH: &str = r"const fresh = { name: 'kalka-fresh', enforce: 'pre', hotUpdate: { order: 'pre', handler({ modules, timestamp }) {
  const env = this.environment;
  if (env?.config?.consumer !== 'server' || !env.moduleGraph) return;
  const old = new Set();
  const styles = [...env.moduleGraph.idToModuleMap].filter(([id]) => id.startsWith('\0virtual:astro:dev-css:')).map(([, m]) => m);
  for (const m of [...modules, ...styles]) env.moduleGraph.invalidateModule(m, old, timestamp, true);
  const ran = env.runner?.evaluatedModules;
  for (const { id } of old) {
    const m = id && ran?.getModuleById(id);
    if (m) ran.invalidateModule(m);
  }
} } };
";
/// A plugin for Vite, last of all. Some tools wait for a file to stay as it is, a whole second for Lovable, or watch
/// none: here a file is written at once, and told again until it is seen.
const SEES: &str = r"const sees = { name: 'kalka-sees', enforce: 'post', configResolved(c) {
  c.server.watch = { ...c.server.watch, awaitWriteFinish: false };
} };
";
/// How long it is given to notice that a file changed.
const NOTICES: Duration = Duration::from_millis(2500);
/// After that long, it may have missed it.
const NUDGE: Duration = Duration::from_millis(150);
/// The heaviest page.
const PAGE: usize = 24 << 20;
/// How many pages stay open for changes.
const OPEN: usize = 24;
/// In the copy, what each component draws ends with this: a page then says which of their states it was drawn from.
const MARK: &str = "<!--k:";
/// Under this name the project says how it is drawn, but for what only the copy needs.
const OWN: &str = "kalka.config";

pub struct Project {
    net: Net,
    real: PathBuf,
    /// The folder of all those it goes with, or the same.
    top: PathBuf,
    /// What waits, pictures and all, and the copy.
    room: PathBuf,
    node: PathBuf,
    book: Book,
    had: Had,
    /// As the copy has them: with what waits.
    files: Files,
    shelves: Vec<Shelf>,
    touches: BTreeMap<String, usize>,
    count: usize,
    marks: BTreeMap<String, String>,
    serves: Option<Serves>,
    looks: Option<Looks>,
    /// The pages as their scripts left them, by address: they are run once, not after each change.
    played: BTreeMap<String, String>,
    /// The addresses whose page did not come, and how many times: they are not waited for forever.
    absent: BTreeMap<String, usize>,
    /// When a file that leaves no mark was last written.
    wrote: Option<Instant>,
    /// What the page itself told of its trouble.
    why: Option<String>,
    /// One of them was written again before the tool was asked for a page: it may have seen only the first.
    twice: bool,
    /// Those written since a page was last drawn.
    last: Vec<String>,
    drawn: BTreeMap<String, String>,
    open: Vec<(String, Seen)>,
    back: Option<Crossing>,
}
fn no<T>(why: &str) -> Result<T, Trouble> {
    Err(Trouble::Refused(why.into(), String::new()))
}
fn cannot(c: Cannot) -> Trouble {
    Trouble::Refused(code(c).into(), String::new())
}
/// The same, for a rule of a sheet.
const RULE: &str = "kk";
/// A file as the copy has it. What it draws, and the rules it has, are read by the tool each at its own time.
fn marked(files: &Files, name: &str, b: Vec<u8>) -> Vec<u8> {
    let marks = files.marks(name);
    if !marks && !name.ends_with(".astro") && !name.ends_with(".css") {
        return b;
    }
    let t = match String::from_utf8(b) {
        Ok(t) => t,
        Err(e) => return e.into_bytes(),
    };
    let d = digest(name, &t);
    let rule = format!(".{RULE}{d}{{--k:0}}");
    if name.ends_with(".css") {
        return (t + "\n" + &rule).into_bytes();
    }
    let (vue, svelte) = (name.ends_with(".vue"), name.ends_with(".svelte"));
    if marks && !vue && !svelte {
        return react::marked(files, name, &t, &d).unwrap_or(t).into_bytes();
    }
    let code = Code::read(&t, if vue { Lang::Vue } else if svelte { Lang::Svelte } else { Lang::Astro });
    // Svelte leaves out the rules it sees no element for.
    let rule = if svelte { format!(":global(.{RULE}{d}){{--k:0}}") } else { rule };
    let ends: Vec<Splice> = code.all.iter().filter(|n| {
        let known = |l: &Attr| matches!(&l.value, Val::Words(at) if matches!(&t[at.clone()], "css" | "scss" | "less" | "postcss"));
        // The places of what follows on its line would no longer be those of the file.
        let last = !t[n.inner.clone()].rsplit('\n').next().is_some_and(|l| l.contains("//")) && t[n.end..].split('\n').next().is_some_and(|r| r.trim().is_empty());
        n.kind == Kind::Element && n.name == "style" && last && !n.inner.is_empty() && n.attr("lang").is_none_or(known)
    }).map(|n| (n.inner.end..n.inner.end, rule.clone())).collect();
    if marks {
        // The rules come last, or what is before them has its place.
        let t = spliced(&t, ends).unwrap_or(t);
        return react::marked(files, name, &t, &d).unwrap_or(t).into_bytes();
    }
    (spliced(&t, ends).unwrap_or(t) + MARK + &d + "-->").into_bytes()
}
/// What a page says of the states it was drawn from, each with whether a sheet says it, and the page without that.
fn unmarked(html: &str) -> (BTreeSet<(String, bool)>, String) {
    let (mut all, mut out, mut at, mut from) = (BTreeSet::new(), String::with_capacity(html.len()), 0, 0);
    let state = |t: &str| t.get(..16).filter(|d| d.bytes().all(|b| b.is_ascii_hexdigit())).map(String::from);
    let next = |from: usize| [html[from..].find(MARK).map(|i| (from + i, false)), html[from..].find(RULE).map(|i| (from + i, true))].into_iter().flatten().min();
    while let Some((i, sheet)) = next(from) {
        let name = i + if sheet { RULE.len() } else { MARK.len() };
        let end = state(&html[name..]).and_then(|d| {
            let to = if sheet { "}" } else { "-->" };
            Some((d, name + html[name..].find(to)? + to.len()))
        });
        // The tools give a class of a sheet another name, that still holds its own.
        let start = if sheet { html[at..i].rfind(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '-' | '\\'))).map(|j| at + j).filter(|j| html[*j..].starts_with('.')) } else { Some(i) };
        match end.zip(start) {
            Some(((d, end), start)) if !sheet || html[name..end].contains("--k") => {
                out += &html[at..start];
                all.insert((d, sheet));
                (at, from) = (end, end)
            }
            _ => from = name,
        }
    }
    (all, out + &html[at..])
}
fn file_of(item: &str) -> Option<&str> {
    item.strip_prefix(ITEM)
}
/// What gives a page once its scripts have run, by its address: a site only drawn in the browser says nothing before.
/// The second is a selector: many sites first show that they are loading, and the page is there once an element
/// answers it. It is empty when nothing says so, and may never come: after a few seconds, or once a script of the page
/// fails, what is there is given. When a script fails and nothing is there, the trouble is `Refused("script", …)` with
/// its words.
pub type Looks = Box<dyn FnMut(&str, &str) -> Result<String, Trouble> + Send>;
/// The pictures some edits bring to the project: where each goes, and what it is.
type Pictures = RefCell<BTreeMap<String, Vec<u8>>>;

/// A site found in a folder.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Found {
    /// Where it is in the folder; nothing when it is the folder itself.
    pub at: String,
    pub name: String,
    pub tool: String,
}
/// The sites a folder holds: itself, or some of those it brings together, as the projects of Replit do. The first is
/// the one a person most likely means.
pub fn sites(folder: &Path) -> Result<Vec<Found>, Trouble> {
    let mut names = vec![];
    super::files::walk(folder, "", &mut names).map_err(broken)?;
    let names: BTreeSet<String> = names.into_iter().map(|n| n.0).collect();
    let mut out = vec![];
    for n in names.iter().filter(|n| *n == "package.json" || n.ends_with("/package.json")) {
        let at = n.trim_end_matches("package.json").trim_end_matches('/');
        let read = |n: &str| std::fs::read_to_string(folder.join(at).join(n)).ok();
        let Some(about) = read("package.json").and_then(|t| crate::loose(&t)) else { continue };
        let tool = super::files::tool_of(&about);
        let under = |w: &str| names.iter().any(|m| m.strip_prefix(at).is_some_and(|m| m.trim_start_matches('/').ends_with(w)));
        // A library can be made with the same tool, and has no page.
        if tool.is_empty() || tool == "vite" && !under("index.html") {
            continue;
        }
        // Replit says what each is, and its title.
        let told = read(".replit-artifact/artifact.toml").unwrap_or_default();
        let line = |k: &str| told.lines().find_map(|l| l.strip_prefix(k)?.trim_start().strip_prefix('=').map(|v| v.trim().trim_matches('"').to_string()));
        let title = line("title").or_else(|| about["name"].as_str().map(String::from)).filter(|t| !t.is_empty());
        // Where its own tries of a design are kept is no site.
        let rank = (line("kind").is_some_and(|k| k != "web"), at.ends_with("mockup-sandbox"), at.matches('/').count());
        out.push((rank, Found { at: at.into(), name: title.unwrap_or_else(|| at.rsplit('/').next().unwrap_or_default().into()), tool: tool.into() }))
    }
    out.sort_by(|a, b| (&a.0, &a.1.at).cmp(&(&b.0, &b.1.at)));
    Ok(out.into_iter().map(|f| f.1).collect())
}

/// Whether a page has one of the marks that say it is there; always, when nothing can say it.
fn shows(html: &str, signs: &[String]) -> bool {
    signs.is_empty() || signs.iter().any(|m| html.contains(m))
}

impl Project {
    /// `real` is the folder of the site. `room` is one of ours, for this site alone: the copy and what waits are there.
    /// `node` is the program that runs its tool.
    pub fn new(net: &Net, real: &Path, room: &Path, node: &Path) -> Result<Project, Trouble> {
        let real = real.canonicalize().map_err(broken)?;
        std::fs::create_dir_all(room).map_err(broken)?;
        let room = room.canonicalize().map_err(broken)?;
        // The copy would copy itself.
        if room.starts_with(&real) {
            return no("place");
        }
        let top = run::top(&real);
        if room.starts_with(&top) {
            return no("place");
        }
        let book = Book::at(Some(room.join("changes.json")));
        let mut p = Project { net: net.clone(), real, top, room, node: node.into(), book, had: Had::new(), files: Files::default(), shelves: vec![], touches: BTreeMap::new(), count: 0, marks: BTreeMap::new(), serves: None, looks: None, played: BTreeMap::new(), absent: BTreeMap::new(), wrote: None, twice: false, why: None, last: vec![], drawn: BTreeMap::new(), open: vec![], back: None };
        p.sync()?;
        if p.files.tool.is_empty() {
            return Err(Trouble::NoShop);
        }
        Ok(p)
    }
    /// What draws the pages of a site that is only made in the browser.
    pub fn looks(&mut self, looks: Looks) {
        self.looks = Some(looks)
    }
    /// The files of the folder that are not as they were, for what is published: pictures and all.
    pub fn written(&mut self) -> Result<Vec<String>, Trouble> {
        self.book.load()?;
        let all: BTreeSet<String> = self.book.kept.iter().filter(|k| k.live).flat_map(|k| file_of(&k.item).into_iter().chain(pictures_of(k)).map(String::from).collect::<Vec<_>>()).collect();
        Ok(all.into_iter().collect())
    }
    /// Brings what the site is made with, as its own list of it says, without running what comes. It can take
    /// minutes.
    pub fn install(&self) -> Result<(), Trouble> {
        run::install(&self.node, &self.real, &self.top, &self.native()).map_err(|e| Trouble::Refused("install".into(), e))
    }
    /// Whether opening a page asks for that.
    pub fn needs_looks(&self) -> bool {
        self.files.tool == "vite" && self.looks.is_none()
    }
    fn react(&self) -> bool {
        self.files.tool != "astro"
    }
    fn copy(&self) -> PathBuf {
        let at = self.room.join("copy");
        // Joined to nothing, it would end with a stroke.
        if self.inside().as_os_str().is_empty() { at } else { at.join(self.inside()) }
    }
    /// Where the project is among those it goes with; nothing when it is alone.
    fn inside(&self) -> &Path {
        self.real.strip_prefix(&self.top).unwrap_or(Path::new(""))
    }
    /// What this computer needs and that the project leaves out.
    fn native(&self) -> PathBuf {
        self.room.join("native")
    }
    fn pictures(&self) -> PathBuf {
        self.room.join("pictures")
    }
    /// The text of a file of the project itself; nothing when there is none.
    fn now(&self, name: &str) -> Result<Option<String>, Trouble> {
        match std::fs::read(self.real.join(name)) {
            Ok(b) => String::from_utf8(b).map(Some).map_err(|_| Trouble::Refused("file".into(), name.into())),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(broken(e)),
        }
    }
    /// Brings to the copy what changed in the project, under what waits.
    fn sync(&mut self) -> Result<(), Trouble> {
        if !self.real.is_dir() {
            return no("gone");
        }
        self.book.load()?;
        let (mut texts, mut pictures, mut again) = (BTreeMap::new(), BTreeSet::new(), false);
        for i in 0..self.book.kept.len() {
            let k = &self.book.kept[i];
            if k.live {
                continue;
            }
            let Some(name) = file_of(&k.item).map(String::from) else { continue };
            pictures.extend(pictures_of(k).map(String::from));
            let Some(p) = k.fields.get("text") else { continue };
            let (was, mut new) = (p.was.as_str().map(String::from), s(&p.new));
            let now = self.now(&name)?;
            if now != was && now.as_deref() != Some(&new) {
                // Both can be: what waits is now a change of what they wrote.
                if let Some(t) = was.as_deref().zip(now.as_deref()).and_then(|(w, n)| merged(w, &new, n)) {
                    self.book.kept[i].fields.insert("text".into(), Pair { was: json!(now), new: json!(t) });
                    new = t;
                    again = true
                }
            }
            texts.insert(name, new);
        }
        if again {
            self.book.save()?
        }
        // Those someone puts in a change to come are kept too.
        let mut kept = vec![];
        if self.pictures().is_dir() {
            super::files::walk(&self.pictures(), "", &mut kept).map_err(broken)?
        }
        pictures.extend(kept.into_iter().map(|k| k.0));
        // How it names its files says which components are its own.
        if self.files.all.is_empty() {
            self.files = Files::read(&self.real).map_err(broken)?
        }
        let known = !self.touches.is_empty();
        let copy = self.copy();
        let mut had = std::mem::take(&mut self.had);
        let fresh = |n: &str| n.starts_with(OWN);
        let changed = run::copied(&self.real, &copy, &mut had, &|n| texts.contains_key(n) || pictures.contains(n) && !self.real.join(n).exists() || fresh(n), &|n, b| marked(&self.files, n, b));
        self.had = had;
        let mut changed = changed.map_err(broken)?;
        self.twice |= changed.iter().any(|n| self.last.contains(n) && !self.tells(n));
        self.last.extend(changed.iter().cloned());
        for n in &pictures {
            let to = copy.join(n);
            if !to.exists()
                && let Ok(b) = std::fs::read(self.pictures().join(n)) {
                    run::write(&to, &b).map_err(broken)?
                }
        }
        if !known || changed.iter().any(|n| matches!(n.as_str(), "package.json" | "tsconfig.json" | "tsconfig.app.json" | "jsconfig.json")) {
            self.files = Files::read(&self.real).map_err(broken)?;
            changed.extend(self.files.all.keys().cloned())
        }
        // Another copy of what it is made with, or other settings: it starts again.
        if changed.iter().any(|n| n == "package.json" || !n.contains('/') && n.contains(".config.")) {
            self.serves = None
        }
        for n in &changed {
            if texts.contains_key(n) {
                continue;
            }
            match self.now(n).ok().flatten().and_then(|t| File::read(n, t)) {
                Some(f) if self.files.all.contains_key(n) || f.text.len() < 2 << 20 => {
                    self.files.all.insert(n.clone(), f);
                }
                _ => {
                    self.files.all.remove(n);
                }
            }
        }
        if changed.iter().any(|n| !self.tells(n)) {
            self.wrote = Some(Instant::now())
        }
        let mut dirty = !changed.is_empty();
        for (n, t) in texts {
            dirty |= self.put(&n, t)?
        }
        if dirty {
            self.count()
        }
        Ok(())
    }
    /// A file of the copy, and what is known of it. Says whether it is another one now.
    fn put(&mut self, name: &str, text: String) -> Result<bool, Trouble> {
        let bytes = marked(&self.files, name, text.clone().into_bytes());
        let to = self.copy().join(name);
        let other = std::fs::read(&to).ok().as_ref() != Some(&bytes);
        if other {
            if let Some(s) = &self.serves {
                s.forget()
            }
            run::renew(&to, &bytes).map_err(broken)?;
            self.had.insert(name.into(), run::OURS);
            self.twice |= self.last.iter().any(|n| n == name) && !self.tells(name);
            self.last.push(name.into());
            if !self.tells(name) {
                self.wrote = Some(Instant::now())
            }
        }
        if self.files.all.get(name).is_some_and(|f| f.text == text) {
            return Ok(other);
        }
        if let Some(f) = File::read(name, text) {
            self.files.all.insert(name.into(), f);
        }
        Ok(true)
    }
    /// Whether one can know that the tool has read a file again.
    fn tells(&self, name: &str) -> bool {
        name.ends_with(".astro") || name.ends_with(".css") || self.files.marks(name) && self.files.all.get(name).is_some_and(|f| !f.code.elements(0).is_empty()) || self.store().is_some() && self.kept(name)
    }
    /// A content of a list: the tool keeps all of them apart, with the state it read each in.
    fn kept(&self, name: &str) -> bool {
        self.shelves.iter().any(|s| name.strip_prefix(s.folder.as_str()).is_some_and(|r| r.starts_with('/')))
    }
    fn store(&self) -> Option<PathBuf> {
        [".astro/data-store.json", "node_modules/.astro/data-store.json"].iter().map(|n| self.copy().join(n)).find(|p| p.is_file())
    }
    /// Whether the tool has the contents as they are now.
    fn stored(&self) -> bool {
        let mine: Vec<&String> = self.last.iter().filter(|n| self.kept(n)).collect();
        let Some(all) = Some(&mine).filter(|m| !m.is_empty()).and_then(|_| self.store()).and_then(|s| std::fs::read_to_string(s).ok()) else { return true };
        mine.iter().all(|n| match self.files.all.get(*n) {
            Some(f) if matches!(f.sort, Sort::Entry | Sort::Yaml | Sort::Plain) => all.contains(&super::digest::xxh64(f.text.as_bytes())),
            _ => !all.contains(&format!("\"{n}\"")),
        })
    }
    /// What follows from the files as they are now.
    fn count(&mut self) {
        self.marks = self.files.all.iter().filter(|f| f.0.ends_with(".astro") || f.0.ends_with(".css") || self.files.marks(f.0)).map(|(n, f)| (n.clone(), digest(n, &f.text))).collect();
        self.shelves = shelves(&self.files);
        let mut drawn = BTreeMap::new();
        for (page, route) in self.files.pages() {
            if route.contains('[') {
                drawn.insert(page.clone(), self.shelves.iter().filter(|s| s.page.as_ref().is_some_and(|p| p.0 == page)).map(|s| s.entries.len()).sum::<usize>().max(1));
            }
        }
        self.count = self.files.pages().iter().map(|p| drawn.get(&p.0).copied().unwrap_or(1)).sum();
        self.touches = self.files.touches(&drawn)
    }
    /// How many pages show a file; nothing for all of them.
    fn shown_by(&self, name: &str) -> Option<usize> {
        let n = self.touches.get(name).copied().unwrap_or(0);
        (n < self.count || self.count <= 1).then_some(n)
    }

    fn start(&mut self) -> Result<(), Trouble> {
        if self.serves.as_mut().is_some_and(Serves::lives) {
            return Ok(());
        }
        let copy = self.copy();
        run::around(&self.top, self.inside(), &self.room.join("copy")).map_err(broken)?;
        if run::linked(&self.real, &copy).is_err() || !copy.join("node_modules").join(match self.files.tool.as_str() {
            "start" => "vite",
            t => t,
        }).join("package.json").exists() || !run::lacks(&self.top, &self.native()).is_empty() {
            // What it is made with is not there: here is what brings it.
            return Err(Trouble::Refused("install".into(), run::how(&self.real, &self.top).into()));
        }
        let (script, args) = self.made(&copy)?;
        let kept = self.files.kept();
        let mut serves = Serves::start(&self.node, &copy, &self.native(), &script, &args, kept.as_deref()).map_err(broken)?;
        let since = Instant::now();
        let mut again = 0;
        while std::net::TcpStream::connect(serves.address.trim_start_matches("http://")).is_err() {
            if !serves.lives() {
                // What it says last can come just after its end.
                kalka_here::thread::sleep(Duration::from_millis(80));
                // Some tools want one more port, and look for a free one: two sites that open at once find the same.
                if again < 3 && serves.said().contains("EADDRINUSE") {
                    again += 1;
                    serves = Serves::start(&self.node, &copy, &self.native(), &script, &args, kept.as_deref()).map_err(broken)?;
                    continue;
                }
                return Err(Trouble::Refused("tool".into(), serves.said()));
            }
            if since.elapsed() > STARTS || self.net.is_stopped() {
                return Err(Trouble::Refused("tool".into(), serves.said()));
            }
            kalka_here::thread::sleep(Duration::from_millis(50))
        }
        self.serves = Some(serves);
        (self.wrote, self.twice) = (None, false);
        self.drawn.clear();
        Ok(())
    }
    /// The program that draws the copy, and what it is told; its settings are those of the project, and what a copy needs.
    #[allow(clippy::type_complexity)]
    fn made(&self, copy: &Path) -> Result<(PathBuf, Box<dyn Fn(&str) -> Vec<String>>), Trouble> {
        let tool = match self.files.tool.as_str() {
            "start" => "vite",
            t => t,
        };
        let own = ["mjs", "js", "ts", "mts", "cjs"].iter().map(|e| format!("{tool}.config.{e}")).find(|n| self.files.all.contains_key(n) || copy.join(n).exists());
        let end = own.as_ref().and_then(|n| n.rsplit('.').next()).filter(|e| *e != "cjs").unwrap_or("mjs");
        let config = format!("{OWN}.{end}");
        // Its libraries are where they always were, out of the copy; and only what draws its tools says where an
        // element is written.
        let above: Vec<PathBuf> = self.real.ancestors().map(|a| a.join("node_modules")).filter(|p| p.is_dir()).collect();
        let allowed = json!(std::iter::once(self.room.join("copy")).chain((self.top != self.real).then(|| self.top.clone())).chain(above.iter().filter_map(|p| p.canonicalize().ok())).chain(above.iter().cloned()).collect::<Vec<_>>());
        if tool == "next" {
            return self.next(copy, own);
        }
        let from = own.map_or("const own = {};".into(), |n| format!("import own from './{n}';"));
        if tool == "vite" {
            // Bolt leaves the icons out of what is made ready at the start: each page then asks for thousands of files.
            let text = format!(
                "{from}\n{SEES}export default async (env) => {{\n  const c = (typeof own === 'function' ? await own(env) : await own) ?? {{}};\n  return {{ ...c, optimizeDeps: {{ ...c.optimizeDeps, exclude: (c.optimizeDeps?.exclude ?? []).filter((n) => n !== 'lucide-react') }}, plugins: [...(c.plugins ?? []), sees], server: {{ ...c.server, open: false, https: undefined, fs: {{ ...c.server?.fs, allow: [...(c.server?.fs?.allow ?? []), ...{allowed}] }} }} }};\n}};\n"
            );
            run::write(&copy.join(&config), text.as_bytes()).map_err(broken)?;
            return Ok((copy.join("node_modules/vite/bin/vite.js"), Box::new(move |port| ["dev", "--port", port, "--strictPort", "--host", "127.0.0.1", "--config", &config].map(String::from).to_vec())));
        }
        let text = format!(
            "{from}\nconst c = typeof own === 'function' ? await own({{ command: 'dev', mode: 'development' }}) : await own;\nconst v = c.vite ?? {{}};\n{FRESH}{SEES}export default {{ ...c, devToolbar: {{ ...c.devToolbar, enabled: true }}, vite: {{ ...v, plugins: [...(v.plugins ?? []), fresh, sees], server: {{ ...v.server, fs: {{ ...v.server?.fs, allow: [...(v.server?.fs?.allow ?? []), ...{allowed}] }} }} }} }};\n"
        );
        run::write(&copy.join(&config), text.as_bytes()).map_err(broken)?;
        let args = move |port: &str| ["dev", "--port", port, "--host", "127.0.0.1", "--ignore-lock", "--config", &config].map(String::from).to_vec();
        let script = copy.join("node_modules/astro/bin/astro.mjs");
        let script = if script.exists() { script } else { copy.join("node_modules/astro/astro.js") };
        Ok((script, Box::new(args)))
    }
    /// Next.js only knows its settings by their name: those of the project get another in the copy.
    #[allow(clippy::type_complexity)]
    fn next(&self, copy: &Path, own: Option<String>) -> Result<(PathBuf, Box<dyn Fn(&str) -> Vec<String>>), Trouble> {
        let name = own.clone().unwrap_or("next.config.mjs".into());
        let end = name.rsplit('.').next().unwrap_or("mjs");
        let text = match own {
            Some(_) => self.now(&name)?.unwrap_or_default(),
            None => String::new(),
        };
        let old = end == "cjs" || text.contains("module.exports");
        run::write(&copy.join(format!("{OWN}.{end}")), if text.is_empty() { "export default {}" } else { &text }.as_bytes()).map_err(broken)?;
        // What it is made with is out of the copy: it only looks under one folder, that holds both.
        let next = copy.join("node_modules/next").canonicalize().map_err(broken)?;
        let root = [&self.real, &next].into_iter().fold(copy.to_path_buf(), |r, p| r.components().zip(p.components()).take_while(|c| c.0 == c.1).map(|c| c.0).collect());
        let root = json!(root);
        let from = if old { format!("const own = require('./{OWN}.{end}');") } else { format!("import own from './{OWN}{}';", if end == "ts" { String::new() } else { format!(".{end}") }) };
        let (check, sign, given) = if end == "ts" { ("// @ts-nocheck\n", "", "export default") } else { ("", "", if old { "module.exports =" } else { "export default" }) };
        let text = format!(
            "{check}{from}\n{given} async (phase{sign}, more{sign}) => {{\n  const c = (typeof own === 'function' ? await own(phase, more) : await own) ?? {{}};\n  return {{ ...c, devIndicators: false, outputFileTracingRoot: {root}, turbopack: {{ ...c.turbopack, root: {root} }} }};\n}};\n"
        );
        run::write(&copy.join(&name), text.as_bytes()).map_err(broken)?;
        Ok((copy.join("node_modules/next/dist/bin/next"), Box::new(|port| ["dev", "-p", port, "-H", "127.0.0.1"].map(String::from).to_vec())))
    }
    /// What a page of React is once it is all there: its pieces in their places, its rules in it.
    fn dressed(&mut self, url: &str, (until, marks): (&str, &[String]), status: u16, html: String) -> Result<(u16, String), Trouble> {
        if status >= 400 {
            return Ok((status, html));
        }
        let mut html = react::whole(&html);
        self.why = react::errored(&html);
        if self.why.is_some() {
            // The browser may do what the server could not.
            match &mut self.looks {
                Some(l) => html = l(url, until)?,
                None => return Ok((500, html)),
            }
            if !html.contains(react::AT) || html.contains("<vite-error-overlay") || react::errored(&html).is_some() || react::failed(&html) {
                return Ok((500, html));
            }
            self.why = None
        }
        if !html.contains(react::AT) {
            // A file that cannot be read is only said by itself: the page would stay empty.
            let host = url.split('/').take(3).collect::<Vec<_>>().join("/");
            // Asked before the page ever was, the tool would prepare its libraries for them alone, then again for it.
            for n in self.last.iter().filter(|_| !self.drawn.is_empty()).filter(|n| self.files.marks(n) || n.ends_with(".ts") || n.ends_with(".css")) {
                let Some(n) = n.strip_prefix(self.files.root.as_str()) else { continue };
                let a = self.net.send(Ask::get(format!("{host}/{n}")))?;
                if a.status() >= 500 {
                    return Ok((500, String::new()));
                }
            }
            match &mut self.looks {
                Some(l) => {
                    let mut look = || match l(url, until) {
                        Err(Trouble::Refused(c, w)) if c == "script" => Ok((String::new(), Some(react::clean(&w)))),
                        r => r.map(|h| (h, None)),
                    };
                    (html, self.why) = look()?;
                    // The first time, its tool may start again once it knows all it is made with.
                    if (!html.contains(react::AT) || !shows(&html, marks)) && self.drawn.is_empty() {
                        (html, self.why) = look()?
                    }
                    if !html.contains(react::AT) || html.contains("<vite-error-overlay") {
                        return Ok((500, html));
                    }
                }
                None if self.files.tool == "vite" => return no("look"),
                None => {}
            }
        }
        let net = self.net.clone();
        let mut get = |u: &str| net.send(Ask::get(u.to_string()).header("accept", "text/css,*/*;q=0.1")).ok().filter(|a| a.status() < 400).and_then(|a| a.bytes(PAGE).ok()).map(|b| String::from_utf8_lossy(&b).into_owned());
        Ok((status, react::dressed(&html, url, &mut get)))
    }
    /// What says that a page is there, and not only what stands for it as it loads: an element of the file that draws
    /// it, as it is now. With the marks such elements have.
    fn until(&self, address: &str) -> (String, Vec<String>) {
        let page = (self.react() && self.absent.get(address).is_none_or(|n| *n < 2)).then(|| self.files.route_at(address)).flatten();
        let states: Vec<&String> = page.iter().flat_map(|r| self.files.signs(&r.0)).filter_map(|n| self.marks.get(&n)).collect();
        let select: Vec<String> = states.iter().flat_map(|d| [react::AT, react::BY].map(|a| format!("[{a}^=\"{d}.\"]"))).collect();
        (select.join(","), states.iter().map(|d| format!("=\"{d}.")).collect())
    }
    /// A setting of the project, when it says it in words.
    fn setting(&self, name: &str) -> String {
        let config = format!("{}.config.", if self.files.tool == "start" { "vite" } else { &self.files.tool });
        self.files.all.iter().filter(|f| f.0.starts_with(&config)).flat_map(|f| f.1.code.said.iter()).find(|s| s.name == name || s.name.rsplit('.').next() == Some(name) && s.name.matches('.').count() <= 1).map(|s| s.value.clone()).unwrap_or_default()
    }
    /// A page of the copy, once it is drawn from the files as they are now.
    fn page(&mut self, address: &str) -> Result<(String, String), Trouble> {
        self.start()?;
        let base = self.setting(if self.files.tool == "next" { "basePath" } else { "base" });
        let base = base.trim_matches('/');
        let path: String = address.trim_start_matches('/').chars().map(|c| if c.is_ascii_graphic() { c.to_string() } else { kalka_net::encoded(&c.to_string()) }).collect();
        let at = |p: &Project| format!("{}/{base}{}{path}", p.serves.as_ref().map(|s| s.address.as_str()).unwrap_or_default(), if base.is_empty() { "" } else { "/" });
        let mut url = at(self);
        let mut fresh = false;
        let (until, signs) = self.until(address);
        let (mut since, mut other, mut last, mut nudged) = (Instant::now(), false, None::<String>, Instant::now());
        loop {
            // Asked first: they may come between the two.
            let stored = self.stored();
            let got = self.net.send(Ask::get(url.clone()).header("accept", "text/html")).and_then(|a| Ok((a.status(), a.bytes(PAGE)?)));
            let (status, html) = match got {
                // It lets go of who asks when it begins again by itself, as it does once it knows all it is made with.
                Err(_) if since.elapsed() < NOTICES * 2 && !self.net.is_stopped() && self.serves.as_mut().is_some_and(Serves::lives) => {
                    kalka_here::thread::sleep(Duration::from_millis(80));
                    continue;
                }
                got => got?,
            };
            let html = String::from_utf8_lossy(&html).into_owned();
            let (status, html) = if self.react() { self.dressed(&url, (&until, &signs), status, html)? } else { (status, html) };
            let settled = self.wrote.is_none_or(|w| w.elapsed() > NOTICES);
            if status >= 400 && !other {
                // Some sites only answer with a stroke at the end, others only without.
                other = true;
                let turned = match url.strip_suffix('/') {
                    Some(u) if !path.is_empty() => u.to_string(),
                    _ => format!("{url}/"),
                };
                if status == 404 {
                    let b = self.net.send(Ask::get(turned.clone()).header("accept", "text/html"))?;
                    if b.status() < 400 {
                        url = turned;
                        continue;
                    }
                }
            }
            let (mut marks, clean) = unmarked(&html);
            marks.extend(react::states(&clean).map(|s| (s, false)));
            // A page can come before the rules it was given: they are not old then, they are not there.
            let bare = since.elapsed() < NOTICES / 2 && self.last.iter().any(|n| {
                let Some(d) = self.marks.get(n) else { return false };
                marks.contains(&(d.clone(), false)) && !marks.contains(&(d.clone(), true)) && std::fs::read_to_string(self.copy().join(n)).is_ok_and(|t| t.contains(&format!(".{RULE}{d}")))
            });
            let current = stored && !bare && marks.iter().all(|m| self.marks.values().any(|d| *d == m.0));
            // A content the site does not take is never kept; and a page that breaks once begun ends there.
            let refused = !stored && self.serves.as_ref().is_some_and(|s| s.said().contains("InvalidContentEntry"));
            // Nothing of it is left then but the script of the tool. Right after a new picture that is only
            // for a moment: the tool lists the pictures of the contents half a second after the contents.
            let cut = status < 400 && (clean.trim().is_empty() || clean.trim().ends_with("/@vite/client\"></script>") && clean.matches('<').count() == 2);
            // Or it stops between two of its pieces, with no end. Some sites never write that end: they are left alone.
            let half = status < 400 && clean.contains("<html") && !clean.contains("</html");
            let ended = self.drawn.get(address).is_some_and(|d| d.contains("</html"));
            let cut = cut || half && ended;
            let status = if refused || cut || !stored && since.elapsed() > NOTICES * 2 { 500 } else { status };
            let waits = if refused {
                false
            } else if self.twice && status < 400 || half && !self.drawn.contains_key(address) && since.elapsed() < NOTICES / 2 {
                true
            } else if status >= 400 {
                since.elapsed() < NOTICES && (!settled || !self.drawn.is_empty())
            } else if !current {
                since.elapsed() < NOTICES * 4
            } else if settled {
                false
            } else {
                // Nothing says it was read: it takes a moment, and shows.
                let since = self.wrote.map_or(NOTICES, |w| w.elapsed());
                since < NOTICES / 6 || self.drawn.get(address).or(last.as_ref()) == Some(&clean) && since < NOTICES / 2 || last.is_none()
            };
            if waits && !self.net.is_stopped() {
                last = Some(clean);
                // Two changes one after the other can be taken for one: it is told again.
                if (!current || self.twice || status >= 400 && self.react()) && nudged.elapsed() > NUDGE {
                    nudged = Instant::now();
                    if std::mem::take(&mut self.twice) {
                        self.wrote = Some(nudged);
                        self.drawn.insert(address.into(), last.clone().unwrap_or_default());
                    }
                    for n in &self.last {
                        let to = self.copy().join(n);
                        if let Ok(b) = std::fs::read(&to) {
                            let _ = run::renew(&to, &b);
                        }
                    }
                }
                kalka_here::thread::sleep(Duration::from_millis(80));
                continue;
            }
            // On a busy computer Astro can stay between two states of the files, and say of the site what is not so. One
            // that begins again only knows them as they are.
            if status >= 500 && !refused && !fresh && !self.react() && !self.last.is_empty() && !self.net.is_stopped() {
                fresh = true;
                (self.serves, self.wrote) = (None, None);
                let had = std::mem::take(&mut self.drawn);
                self.start()?;
                self.drawn = had;
                url = at(self);
                since = Instant::now();
                continue;
            }
            return match status {
                404 => no("gone"),
                400.. => Err(Trouble::Refused("tool".into(), self.trouble())),
                _ => {
                    // What only a browser draws is asked of one, once all the rest is as it should be.
                    let mut whole = clean.clone();
                    if !self.react() && react::hollow(&clean) && let Some(l) = &mut self.looks {
                        let since = Instant::now();
                        while since.elapsed() < NOTICES * 2 && !self.net.is_stopped() {
                            let (more, page) = unmarked(&react::filled(&clean, &l(&url, "")?));
                            let now = more.iter().map(|m| m.0.clone()).chain(react::states(&page)).all(|d| self.marks.values().any(|m| *m == d));
                            whole = page;
                            if now && !react::hollow(&whole) {
                                break;
                            }
                        }
                    }
                    // What its scripts put there was brought once, and is put back each time.
                    if let Some(drawn) = self.played.get(address) {
                        whole = played::filled(&whole, drawn)
                    }
                    if !shows(&html, &signs) {
                        *self.absent.entry(address.into()).or_default() += 1
                    }
                    self.wrote = None;
                    self.last.clear();
                    self.drawn.insert(address.into(), clean);
                    Ok((url, whole))
                }
            };
        }
    }
    /// The last trouble its tool told of.
    fn trouble(&self) -> String {
        if let Some(w) = &self.why {
            return w.clone();
        }
        let all = self.serves.as_ref().map(Serves::said).unwrap_or_default();
        // It speaks to programs in lines of JSON, when it takes us for one.
        let words = |l: &str| serde_json::from_str::<Json>(l).ok().filter(Json::is_object).map_or_else(|| l.to_string(), |v| format!("{}{}", if v["level"] == "error" { "[ERROR] " } else { "" }, s(&v["message"])));
        // The copy is the project; where it was in the code of the tool says nothing to anyone.
        let copy = format!("{}/", self.copy().display());
        let silent = |l: &str| ["Stack trace:", "[...] See full", "- Did you forget"].iter().any(|k| l.starts_with(k)) || l.starts_with("at ") && (!l.contains(copy.as_str()) || l.contains("node_modules"));
        let all = all.lines().map(words).collect::<Vec<_>>().join("\n");
        let all = all.lines().map(react::clean).filter(|l| !silent(l.trim_start())).map(|l| l.replace(&copy, "")).collect::<Vec<_>>().join("\n");
        let from = all.rfind("[ERROR]").or_else(|| all.rfind("Error").max(all.rfind("error: "))).or_else(|| all.rfind("error")).unwrap_or(0);
        let from = all[..from].rfind('\n').map_or(0, |i| i + 1);
        all[from..].lines().take(6).collect::<Vec<_>>().join("\n")
    }
    /// The content a page of the site is about.
    fn about(&self, page: &str, given: &[String]) -> Option<String> {
        if self.files.all.get(page)?.sort == Sort::Entry {
            return Some(page.into());
        }
        let last = given.last()?;
        self.shelves.iter().filter(|s| s.page.as_ref().is_some_and(|p| p.0 == page)).flat_map(|s| &s.entries).find(|e| e.slug == *last).map(|e| e.file.clone())
    }
    fn address_of(&self, file: &str) -> Option<String> {
        if let Some(a) = self.shelves.iter().find_map(|s| s.address(file)) {
            return Some(a);
        }
        let pages = self.files.pages();
        if let Some((_, route)) = pages.iter().find(|p| p.0 == file) {
            return if route.contains('[') { self.shelves.iter().find(|s| s.page.as_ref().is_some_and(|p| p.0 == file)).and_then(|s| s.address(&s.entries.first()?.file)) } else { Some(route.clone()) };
        }
        // A component: the first page that shows it.
        pages.iter().filter(|p| self.files.reaches(&p.0, file)).find_map(|p| if p.1.contains('[') { self.address_of(&p.0) } else { Some(p.1.clone()) })
    }
    fn title(&self, file: &str) -> String {
        let entry = self.files.all.get(file).and_then(|f| f.entry.said.iter().find(|s| matches!(s.name.as_str(), "title" | "name")).map(|s| s.value.clone()));
        entry.filter(|t| !t.trim().is_empty()).unwrap_or_else(|| {
            let n = file.rsplit('/').next().unwrap_or(file);
            let n = n.rsplit_once('.').map_or(n, |x| x.0);
            // `index` says nothing: its folder does.
            if n == "index" { file.rsplit('/').nth(1).filter(|d| *d != "pages").unwrap_or("Home").into() } else { n.into() }
        })
    }
    fn waits(&self, file: &str) -> bool {
        self.book.waiting(&format!("{ITEM}{file}")).is_some()
    }

    fn field(&self, file: &str, name: &str, binds: bool) -> Option<Field> {
        let (value, fixed) = change::value(&self.files, file, name)?;
        let of = |p: &str| {
            let p = p.rsplit('/').next().unwrap_or(p);
            let mut words = String::new();
            for c in p.replace(['_', '-', '.'], " ").chars() {
                if c.is_uppercase() && words.ends_with(char::is_lowercase) {
                    words.push(' ')
                }
                words.extend(c.to_lowercase())
            }
            let mut c = words.chars();
            c.next().map(|f| f.to_uppercase().chain(c).collect::<String>()).unwrap_or_default()
        };
        Some(Field { id: name.into(), name: of(name), value, fixed, binds, ..Field::default() })
    }
    /// All a content holds.
    fn fields(&self, file: &str) -> Vec<Field> {
        let Some(f) = self.files.all.get(file) else { return vec![] };
        let shown = self.shelves.iter().any(|s| s.page.is_some() && s.entries.iter().any(|e| e.file == file));
        let mut out: Vec<Field> = f.said().filter(|s| !s.name.is_empty()).filter_map(|s| self.field(file, &s.name, shown && !s.name.contains('.'))).collect();
        if f.sort == Sort::Entry {
            out.extend(self.field(file, "body", false))
        }
        out
    }
    fn part(&self, file: &str, seen: &Seen, tree: &Tree) -> Part {
        let mut part = Part { title: self.title(file), touches: self.shown_by(file), ..Part::default() };
        let Some(f) = self.files.all.get(file) else { return part };
        part.version = digest(file, &f.text);
        let item = format!("{ITEM}{file}");
        // A page can be such a file too: it is then no content.
        part.list = self.shelves.iter().find(|s| s.entries.iter().any(|e| e.file == file)).map(|s| s.name.clone()).unwrap_or_default();
        if f.sort == Sort::Entry {
            for (i, b) in f.entry.blocks.iter().enumerate() {
                part.pieces.insert(i.to_string(), Piece { kind: b.tag.clone(), words: b.html.clone(), ..Piece::default() });
            }
            part.fields = self.fields(file);
            return part;
        }
        // The fields this page shows of it, and the elements that say one.
        let (mut said, mut shows) = (BTreeSet::new(), BTreeSet::new());
        for n in 1..tree.all.len() {
            if let Some(i) = tree.attr(n, FIELD) {
                if let Some(name) = i.strip_prefix(&item).and_then(|r| r.strip_prefix('#')) {
                    said.insert(name.to_string());
                }
                shows.extend(tree.attr(n, FROM))
            }
        }
        // All that is written for an entry shown here: what it says, and what it does not show.
        for n in 1..tree.all.len() {
            let Some(of) = tree.attr(n, ENTRY).and_then(|i| i.strip_prefix(&item)?.strip_prefix('#').map(String::from)) else { continue };
            said.extend(f.said().filter(|s| s.name.strip_prefix(of.as_str()).is_some_and(|r| r.is_empty() || r.starts_with('.'))).map(|s| s.name.clone()))
        }
        for (g, name) in seen.links.values().chain(seen.pictures.values()).chain(seen.alts.values()) {
            if *g == item {
                said.insert(name.clone());
            }
        }
        part.fields = said.iter().filter_map(|n| self.field(file, n, false)).collect();
        let site = Written { files: &self.files, seen };
        let all = shared(&self.files, file);
        for (n, node) in f.code.all.iter().enumerate().filter(|n| n.1.kind == Kind::Element) {
            let at = f.code.at(n);
            let me = format!("{item}@{at}");
            let told = |m: &BTreeMap<String, (String, String)>| m.get(&me).and_then(|(g, name)| change::value(&self.files, file_of(g)?, name)).map(|v| v.0);
            let mut p = Piece { kind: node.name.clone(), stays: change::stays(f, n), shared: all.get(n).cloned().unwrap_or_default(), ..Piece::default() };
            p.words = f.spoken(n).map(|w| w.1);
            p.link = match told(&seen.links) {
                Some(Value::Link(l) | Value::Text(l)) => Some(l),
                _ => f.given(node, "href"),
            };
            let alt = match told(&seen.alts) {
                Some(Value::Text(t)) => t,
                _ => f.given(node, "alt").unwrap_or_default(),
            };
            p.picture = match told(&seen.pictures) {
                Some(Value::Picture(Some(x))) => Some(There { alt, ..x }),
                Some(Value::Text(x) | Value::Link(x)) => Some(There { alt, address: x, ..There::default() }),
                _ if node.name == "img" => f.given(node, "src").map(|x| There { alt, address: x, ..There::default() }),
                _ => None,
            };
            if let Some((_, x)) = change::shows(f, n) {
                match site.lead(&x) {
                    Some(lead) => {
                        p.shows = Some(x[lead.len()..].into());
                        p.takes = Takes::Words;
                        p.frees = !node.many && site.change(file, On::Piece(&at), &What::Show(None), &|_, _| Err(Cannot::Kind)).is_ok()
                    }
                    None if !shows.contains(&me) => p.shows = Some(String::new()),
                    None => {}
                }
            } else if p.words.is_some() && site.about(f, n).is_some() {
                p.takes = Takes::Words
            }
            // What the code draws once for each entry of a list.
            let each = node.below.iter().filter(|c| f.code.all[**c].kind == Kind::Code).find_map(|c| f.code.elements(*c).into_iter().find(|e| f.code.all[*e].many).map(|e| (*c, e)));
            // In Vue the element says it itself.
            let each = each.or_else(|| node.below.iter().find(|c| f.code.all[**c].kind == Kind::Element && f.code.all[**c].list.is_some()).map(|c| (*c, *c)));
            if let Some((c, e)) = each {
                let of = self.shelves.iter().find(|s| f.text.contains(&format!("getCollection('{}'", s.name)) || f.text.contains(&format!("getCollection(\"{}\"", s.name)));
                let count = seen.times.get(&format!("{item}@{}", f.code.at(e))).copied().unwrap_or(0);
                let x = &f.text[f.code.all[c].open.start..f.code.all[c].end];
                // `posts.map(` may as well be about something else than the contents this file reads.
                let of = of.filter(|_| x.contains(".data") || x.contains(".id") || x.contains(".slug"));
                p.repeats = Some(Repeat { list: of.map(|s| s.name.clone()).unwrap_or_default(), count, total: of.map(|s| s.entries.len()), ..Repeat::default() })
            }
            part.pieces.insert(at, p);
        }
        part
    }

    /// Where a picture is in the project, once it is there. `old` is how the code says the one before.
    fn placed(&self, files: &Files, made: &Pictures, p: &Picture, old: &str) -> Result<String, Cannot> {
        let (beside, root) = (change::near_code(old), files.root.as_str());
        let had = |n: &str| self.copy().join(n).is_file().then(|| std::fs::read(self.copy().join(n)).ok()).flatten();
        let (name, bytes) = match p {
            Picture::New { name, bytes } => {
                crate::kind_of_picture(bytes).ok_or(Cannot::Value)?;
                (name.clone(), bytes.clone())
            }
            Picture::There(t) => {
                if t.address.contains("://") {
                    return Ok(t.address.clone());
                }
                let n = if !t.id.is_empty() { super::files::clean(&t.id) } else if t.address.starts_with('/') { super::files::clean(&format!("{root}public/{}", t.address)) } else { return Err(Cannot::Value) };
                let b = had(&n).ok_or(Cannot::Value)?;
                if beside == n.starts_with(&format!("{root}src/")) {
                    if self.pictures().join(&n).is_file() {
                        made.borrow_mut().insert(n.clone(), b);
                    }
                    return Ok(n);
                }
                (n.rsplit('/').next().unwrap_or("picture").into(), b)
            }
        };
        let end = match crate::kind_of_picture(&bytes) {
            Some("image/jpeg") => "jpg",
            Some(k) => k.strip_prefix("image/").unwrap_or("png"),
            None => name.rsplit('.').next().unwrap_or("svg"),
        };
        let stem = super::lists::slug(name.rsplit_once('.').map_or(name.as_str(), |x| x.0));
        let stem = if stem.is_empty() { "picture".to_string() } else { stem };
        // Where the others are.
        let images = format!("{root}src/images");
        let folder = if beside { if files.all.keys().any(|k| k.starts_with(&format!("{images}/"))) || self.copy().join(&images).is_dir() { images } else { format!("{root}src/assets") } } else { format!("{root}public/images") };
        for i in 1.. {
            let n = if i == 1 { format!("{folder}/{stem}.{end}") } else { format!("{folder}/{stem}-{i}.{end}") };
            let same = made.borrow().get(&n).map(|b| *b == bytes).or_else(|| had(&n).map(|b| b == bytes));
            if same != Some(false) {
                if same.is_none() || self.pictures().join(&n).is_file() {
                    made.borrow_mut().insert(n.clone(), bytes);
                }
                return Ok(n);
            }
        }
        Err(Cannot::Value)
    }
    /// What one edit comes to in some files.
    fn one(&self, files: &Files, seen: &Seen, made: &Pictures, e: &Edit) -> Result<Edits, Cannot> {
        if let What::Color { id, value } = &e.what {
            let (file, nth) = id.rsplit_once('#').and_then(|(f, n)| Some((file_of(f)?, n.parse().ok()?))).ok_or(Cannot::Unknown)?;
            return change::color(files, file, nth, value);
        }
        let (item, on) = match &e.on {
            Origin::Field { item, field } => (item, On::Field(field)),
            Origin::Piece { item, at } => (item, On::Piece(at)),
            Origin::Unknown => return Err(Cannot::Unknown),
        };
        let file = file_of(item).ok_or(Cannot::Unknown)?;
        Written { files, seen }.change(file, on, &e.what, &|p, old| self.placed(files, made, p, old))
    }
    /// The files that are no longer as this page was read.
    fn old(&self, page: &Page) -> BTreeSet<String> {
        page.parts.iter().filter_map(|(i, p)| Some((file_of(i)?, p))).filter(|(f, p)| self.files.all.get(*f).is_none_or(|x| digest(f, &x.text) != p.version)).map(|(f, _)| f.to_string()).collect()
    }
    fn said(&self, page: &Page, e: &Edit) -> (String, String) {
        let part = e.on.item().and_then(|i| page.parts.get(i));
        let (field, piece) = match &e.on {
            Origin::Field { field, .. } => (part.and_then(|p| p.fields.iter().find(|f| f.id == *field)), None),
            Origin::Piece { at, .. } => (None, part.and_then(|p| p.pieces.get(at))),
            Origin::Unknown => (None, None),
        };
        let was = field.map(|f| shown(&f.value)).unwrap_or_default();
        match &e.what {
            What::Words(w) => (if field.is_some() { was } else { piece.and_then(|p| p.words.as_deref()).map(plain).unwrap_or_default() }, plain(w)),
            What::Link(l) => (piece.and_then(|p| p.link.clone()).unwrap_or(was), l.clone()),
            What::Picture { picture, .. } => (piece.and_then(|p| p.picture.as_ref()).map(|p| p.address.clone()).unwrap_or(was), called(picture)),
            What::Style { style, .. } => (String::new(), style.iter().map(|(k, v)| format!("{k}: {v}")).collect::<Vec<_>>().join("; ")),
            What::Value(v) => (was, shown(v)),
            What::Show(f) => (piece.and_then(|p| p.shows.clone()).unwrap_or_default(), f.clone().unwrap_or_default()),
            What::Color { id, value } => {
                let of = id.rsplit_once('#').and_then(|(f, n)| Some((file_of(f)?, n.parse::<usize>().ok()?))).and_then(|(f, n)| change::colors(self.files.all.get(f)?).into_iter().nth(n));
                (of.map(|c| c.2.value).unwrap_or_default(), value.clone())
            }
            _ => Default::default(),
        }
    }
    fn plans(&self, page: &Page, old: &BTreeSet<String>, e: &Edit) -> Planned {
        let none = Seen::default();
        let seen = match self.open.iter().find(|o| o.0 == page.address) {
            Some(o) => &o.1,
            None if matches!(e.what, What::Color { .. } | What::Value(_)) => &none,
            None => return Err(Cannot::Old),
        };
        if e.on.item().and_then(file_of).is_some_and(|f| old.contains(f)) {
            return Err(Cannot::Old);
        }
        let all = self.one(&self.files, seen, &Pictures::default(), e)?;
        if all.keys().any(|f| old.contains(f)) {
            return Err(Cannot::Old);
        }
        if all.keys().any(|f| std::fs::metadata(self.real.join(f)).is_ok_and(|m| m.permissions().readonly())) {
            return Err(Cannot::Rights);
        }
        let mine = e.on.item().and_then(file_of);
        let file = all.keys().find(|f| Some(f.as_str()) == mine).or_else(|| all.keys().next()).ok_or(Cannot::Value)?.clone();
        // A component that only lets a class through looks the same wherever else it is.
        let here = mine.filter(|f| matches!(e.what, What::Style { reach: Reach::Here, .. }) && all.contains_key(*f));
        let touches = all.keys().filter(|f| here.is_none_or(|h| h == f.as_str())).map(|f| self.shown_by(f)).max_by_key(|t| t.unwrap_or(usize::MAX)).flatten();
        let (before, after) = self.said(page, e);
        let version = self.files.all.get(&file).map(|f| digest(&file, &f.text)).unwrap_or_default();
        Ok(Write { title: self.title(&file), item: format!("{ITEM}{file}"), before, after, version, touches })
    }
    /// All the edits at once: the files they change, whole.
    fn all(&self, page: &Page, edits: &[Edit], made: &Pictures) -> Result<Files, Cannot> {
        let (mut files, mut edits) = (self.files.clone(), edits.to_vec());
        let mut seen = self.open.iter().find(|o| o.0 == page.address).map(|o| o.1.clone()).unwrap_or_default();
        for i in 0..edits.len() {
            let e = edits[i].clone();
            let all = self.one(&files, &seen, made, &e)?;
            follow::step(&mut files, &mut seen, &e, all, &mut edits[i + 1..])?
        }
        Ok(files)
    }
    /// Adds a new state of some files to what waits, once the site was drawn with them.
    fn wait(&mut self, new: Vec<(String, String)>, pictures: BTreeMap<String, Vec<u8>>, address: Option<&str>) -> Result<Vec<Sent>, Trouble> {
        let before: Vec<(String, Option<String>)> = new.iter().map(|(n, _)| (n.clone(), self.files.all.get(n).map(|f| f.text.clone()))).collect();
        for (n, b) in &pictures {
            run::write(&self.pictures().join(n), b).map_err(broken)?;
            if !self.copy().join(n).exists() {
                run::write(&self.copy().join(n), b).map_err(broken)?;
                self.had.insert(n.clone(), run::OURS);
            }
        }
        for (n, t) in &new {
            self.put(n, t.clone())?;
        }
        self.count();
        // One that no longer draws would leave the person in front of a trouble only the code can end.
        if let Some(Err(e)) = address.filter(|_| self.serves.is_some()).map(|a| self.page(a)) {
            for (n, t) in before {
                match t {
                    Some(t) => {
                        self.put(&n, t)?;
                    }
                    None => {
                        let _ = std::fs::remove_file(self.copy().join(&n));
                        self.files.all.remove(&n);
                    }
                }
            }
            self.count();
            return Err(match e {
                Trouble::Refused(c, w) if c == "tool" || c == "gone" => Trouble::Refused("value".into(), w),
                e => e,
            });
        }
        let mut out = vec![];
        for (n, t) in new {
            let item = format!("{ITEM}{n}");
            let title = self.title(&n);
            let mut k = self.book.waiting(&item).cloned().unwrap_or_else(|| Kept { item: item.clone(), ..Kept::default() });
            let was = match k.fields.get("text") {
                Some(p) => p.was.clone(),
                None => json!(self.now(&n)?),
            };
            k.title = title.clone();
            if was.as_str() == Some(&t) {
                // All is again as it was.
                if k.id != 0 {
                    self.book.drop(k.id)
                }
                out.push(Sent { item, title, done: Ok(None), left: vec![] });
                continue;
            }
            for p in pictures.keys() {
                if t.contains(p.rsplit('/').next().unwrap_or(p)) {
                    k.fields.insert(format!("picture:{p}"), Pair { was: Json::Null, new: json!(true) });
                }
            }
            k.fields.insert("text".into(), Pair { was, new: json!(t) });
            if k.id == 0 {
                k.id = self.book.number()
            }
            self.book.put(k.clone());
            out.push(Sent { item, title, done: Ok(Some(k.change())), left: vec![] })
        }
        self.book.save()?;
        Ok(out)
    }
    /// Whether anything still shows a picture.
    fn used(&self, picture: &str) -> bool {
        let name = picture.rsplit('/').next().unwrap_or(picture);
        self.files.all.values().any(|f| f.text.contains(name))
    }
    /// The pictures nothing waits for any more.
    fn tidy(&self, k: &Kept) {
        for p in pictures_of(k) {
            if !self.used(p) && !self.book.kept.iter().any(|o| !o.live && o.id != k.id && pictures_of(o).any(|q| q == p)) {
                let _ = std::fs::remove_file(self.pictures().join(p));
                if !self.real.join(p).exists() {
                    let _ = std::fs::remove_file(self.copy().join(p));
                }
            }
        }
    }
}
fn pictures_of(k: &Kept) -> impl Iterator<Item = &str> {
    k.fields.keys().filter_map(|n| n.strip_prefix("picture:"))
}
/// An address as a person reads it: `%C3%A9` is `é`.
fn decoded(a: &str) -> String {
    let (b, mut out, mut i) = (a.as_bytes(), vec![], 0);
    while i < b.len() {
        match (b[i] == b'%').then(|| a.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok())).flatten() {
            Some(c) => (out.push(c), i += 3).1,
            None => (out.push(b[i]), i += 1).1,
        }
    }
    String::from_utf8(out).unwrap_or_else(|_| a.into())
}
/// `2026-12-26`, from the clock of this computer.
fn today() -> String {
    let days = kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).map_or(0, |t| t.as_secs() / 86400) as i64;
    // From the first of March of the year 0, whose leap day comes last.
    let z = days + 719_468;
    let (era, of) = (z / 146_097, z % 146_097);
    let year = (of - of / 1460 + of / 36_524 - of / 146_096) / 365;
    let day = of - (365 * year + year / 4 - year / 100);
    let month = (5 * day + 2) / 153;
    let (d, m) = (day - (153 * month + 2) / 5 + 1, if month < 10 { month + 3 } else { month - 9 });
    format!("{:04}-{m:02}-{d:02}", era * 400 + year + (m <= 2) as i64)
}

impl Platform for Project {
    fn site(&mut self) -> Result<Site, Trouble> {
        self.sync()?;
        let write = std::fs::metadata(&self.real).is_ok_and(|m| !m.permissions().readonly());
        let mut lists = vec![List { id: "pages".into(), name: "Pages".into(), count: self.files.pages().iter().filter(|p| !p.1.contains('[')).count(), grows: write && super::fresh::can(&self.files) }];
        lists.extend(self.shelves.iter().map(|s| List { id: s.name.clone(), name: s.called(), count: s.entries.len(), grows: write && s.entries.iter().any(|e| self.files.all[&e.file].sort == Sort::Entry) }));
        let (mut colors, mut fonts) = (vec![], vec![]);
        for (n, f) in &self.files.all {
            for (i, (name, of, d)) in change::colors(f).into_iter().enumerate() {
                let name = name.trim_start_matches('-').to_string();
                colors.push(Token { id: format!("{ITEM}{n}#{i}"), used: if change::inside(&d.value).is_some() { format!("hsl(var({}))", d.name) } else { format!("var({})", d.name) }, name: if of.is_empty() || of == ":root" { name } else { format!("{name} ({of})") }, value: change::inside(&d.value).unwrap_or(d.value) })
            }
            for d in change::fonts(f) {
                fonts.push(Token { id: d.name.clone(), used: format!("var({})", d.name), name: d.name.trim_start_matches('-').into(), value: d.value })
            }
        }
        let name = if self.files.name.is_empty() { self.real.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default() } else { self.files.name.clone() };
        Ok(Site { tool: self.files.tool.clone(), name, address: self.setting("site"), person: String::new(), may: May { write, publish: write, upload: write, restyle: write }, lists, colors, fonts, makers: vec![], components: super::place::components(&self.files) })
    }
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble> {
        self.sync()?;
        let mut all: Vec<Brief> = if list == "pages" {
            let pages: Vec<_> = self.files.pages().into_iter().filter(|p| !p.1.contains('[')).collect();
            // Code names a page after its file, and several are `page` or `index`: its address says which it is.
            let names = Names::read(&self.files, pages.iter().map(|p| p.1.as_str()));
            let title = |n: &str, route: &str| Some(names.of(route)).filter(|t| !t.is_empty()).unwrap_or_else(|| self.title(n));
            pages.into_iter().map(|(n, route)| Brief { title: title(&n, &route), waiting: self.waits(&n), id: format!("{ITEM}{n}"), address: route, ..Brief::default() }).collect()
        } else {
            let shelf = self.shelves.iter().find(|s| s.name == list).ok_or(Trouble::Refused("gone".into(), list.into()))?;
            shelf.entries.iter().map(|e| self.brief(shelf, &e.file)).collect()
        };
        let search = search.trim().to_lowercase();
        all.retain(|b| b.title.to_lowercase().contains(&search));
        let pages = all.len().div_ceil(PER_PAGE);
        Ok(Briefs { items: all.into_iter().skip(page.saturating_sub(1) * PER_PAGE).take(PER_PAGE).collect(), pages })
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        self.sync()?;
        let file = file_of(id).filter(|f| self.files.all.contains_key(*f)).ok_or(Trouble::Refused("gone".into(), id.into()))?.to_string();
        let shelf = self.shelves.iter().find(|s| s.entries.iter().any(|e| e.file == file));
        let translations = shelf.map(|s| s.others(&file).iter().map(|f| self.brief(s, f)).collect()).unwrap_or_default();
        let list = shelf.map_or_else(|| if self.files.pages().iter().any(|p| p.0 == file) { "pages".into() } else { String::new() }, |s| s.name.clone());
        Ok(Item { id: id.into(), list, title: self.title(&file), address: self.address_of(&file).unwrap_or_default(), edit: String::new(), version: digest(&file, &self.files.all[&file].text), fields: self.fields(&file), options: vec![], variants: vec![], language: shelf.map(|s| s.language(&file)).unwrap_or_default(), translations })
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        self.sync()?;
        let address = match item {
            None => "/".to_string(),
            // A link one followed on a page.
            Some(a) if a.starts_with('/') => decoded(a),
            Some(i) => file_of(i).and_then(|f| self.address_of(f)).ok_or(Trouble::Refused("gone".into(), i.into()))?,
        };
        let (read, html) = self.page(&address)?;
        let whole = html.clone();
        let (file, route, given) = self.files.route_at(&address).ok_or(Trouble::Refused("gone".into(), address.clone()))?;
        let own = self.about(&file, &given);
        let copy = self.copy();
        let seen = seen(&self.files, &copy.to_string_lossy(), &self.files.drawing(&file, &route), own.clone(), &html);
        if seen.files.is_empty() && !html.contains(if self.react() { react::AT } else { "data-astro-source" }) {
            return Err(Trouble::Refused("old".into(), if self.react() { String::new() } else { "devToolbar".into() }));
        }
        let tree = Tree::read(&seen.html);
        let mut parts = BTreeMap::new();
        for f in seen.files.iter().chain(std::iter::once(&file)).chain(&own).filter(|f| self.files.all.contains_key(*f)) {
            parts.entry(format!("{ITEM}{f}")).or_insert_with(|| self.part(f, &seen, &tree));
        }
        let html = Some(seen.html.clone());
        self.open.retain(|o| o.0 != address);
        if self.open.len() >= OPEN {
            self.open.remove(0);
        }
        self.open.push((address.clone(), seen));
        // Once is enough: a page its scripts leave as it is has nothing more to say.
        let plays = !self.react() && !self.played.contains_key(&address) && played::has_scripts(&whole) && played::has_empty(&whole);
        Ok(Page { address, read, html, parts, copies: true, closed: vec![], plays })
    }
    fn played(&mut self, page: &Page, drawn: &str) {
        self.played.insert(page.address.clone(), unmarked(drawn).1);
    }
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble> {
        self.sync()?;
        let file = file_of(item).filter(|f| self.files.all.contains_key(*f)).ok_or(Trouble::Refused("gone".into(), item.into()))?;
        let part = self.part(file, &Seen::default(), &Tree::read(""));
        let fields = self.fields(file);
        page.parts.insert(item.into(), Part { fields, ..part });
        Ok(())
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        self.sync()?;
        let title = title.trim();
        if title.is_empty() || title.contains(['\n', '\0']) {
            return no("value");
        }
        if list == "pages" {
            let new = super::fresh::fresh(&self.files, title).ok_or(Trouble::Refused("place".into(), list.into()))?;
            let file = new[0].0.clone();
            if self.real.join(&file).exists() {
                return no("value");
            }
            let mut files = self.files.clone();
            for (n, t) in &new {
                files.all.insert(n.clone(), File::read(n, t.clone()).ok_or(Trouble::Refused("value".into(), String::new()))?);
            }
            let address = files.pages().into_iter().find(|p| p.0 == file).map(|p| p.1).ok_or(Trouble::Refused("place".into(), list.into()))?;
            let done = self.wait(new, BTreeMap::new(), Some(&address))?;
            let item = format!("{ITEM}{file}");
            return done.into_iter().filter_map(|s| s.done.ok().flatten()).find(|c| c.item == item).ok_or(Trouble::Refused("value".into(), String::new()));
        }
        let shelf = self.shelves.iter().find(|s| s.name == list).cloned().ok_or(Trouble::Refused("gone".into(), list.into()))?;
        let (file, text) = shelf.fresh(&self.files, title, &today()).ok_or(Trouble::Refused("place".into(), list.into()))?;
        if self.real.join(&file).exists() {
            return no("value");
        }
        // Its page says at once whether the site takes it.
        let address = shelf.page.as_ref().map(|p| p.1.to(&super::lists::slug_of(&shelf, &file)));
        let mut done = self.wait(vec![(file, text)], BTreeMap::new(), address.as_deref())?;
        done.pop().and_then(|s| s.done.ok().flatten()).ok_or(Trouble::Refused("value".into(), String::new()))
    }
    fn vary(&mut self, _: &str, _: &[(String, String)]) -> Result<Change, Trouble> {
        no("place")
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        let old = self.old(page);
        edits.iter().map(|e| self.plans(page, &old, e)).collect()
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        self.sync()?;
        for p in self.plan(page, edits) {
            p.map_err(cannot)?;
        }
        let made = Pictures::default();
        let files = self.all(page, edits, &made).map_err(cannot)?;
        let new: Vec<(String, String)> = files.all.into_iter().filter(|(n, f)| self.files.all.get(n).is_none_or(|o| o.text != f.text)).map(|(n, f)| (n, f.text)).collect();
        // A file it makes has nothing to go back to.
        let texts: Option<Vec<_>> = new.iter().map(|(n, t)| Some((n.clone(), t.clone(), self.files.all.get(n)?.text.clone()))).collect();
        let (pictures, open) = (made.into_inner(), self.open.clone());
        self.back = None;
        let sent = self.wait(new, pictures.clone(), Some(&page.address))?;
        self.back = texts.map(|files| Crossing { files, pictures, open, far: None });
        Ok(sent)
    }
    fn way_back(&mut self) -> Option<Crossing> {
        self.back.take()
    }
    fn cross(&mut self, way: &mut Crossing) -> Result<Vec<Sent>, Trouble> {
        self.sync()?;
        if let Some((n, ..)) = way.files.iter().find(|(n, here, _)| self.files.all.get(n).is_none_or(|f| f.text != *here)) {
            return Err(Trouble::Refused("conflict".into(), n.clone()));
        }
        let sent = self.wait(way.files.iter().map(|(n, _, there)| (n.clone(), there.clone())).collect(), way.pictures.clone(), None)?;
        self.turned(way);
        Ok(sent)
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        self.book.load()?;
        Ok(self.book.kept.iter().rev().filter(|k| k.live == live).map(Kept::change).collect())
    }
    fn publish(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.sync()?;
        let mut k = self.book.find(change, false).cloned().ok_or(Trouble::Refused("gone".into(), change.into()))?;
        let (Some(name), Some(p)) = (file_of(&k.item), k.fields.get("text").cloned()) else { return no("gone") };
        let to = self.real.join(name);
        let (was, new, now) = (p.was.as_str(), s(&p.new), self.now(name)?);
        // Already there: a publishing that was cut. What someone wrote meanwhile was put under it, when it could be.
        let there = now.as_deref() == Some(&new);
        if !there && now.as_deref() != was && !over {
            return Err(Trouble::Refused("conflict".into(), name.into()));
        }
        for n in pictures_of(&k).filter(|n| new.contains(n.rsplit('/').next().unwrap_or(n))) {
            let real = self.real.join(n);
            if !real.exists() {
                run::write(&real, &std::fs::read(self.pictures().join(n)).map_err(broken)?).map_err(broken)?
            }
        }
        if !there {
            // Undoing gives back what was there last.
            k.fields.insert("text".into(), Pair { was: json!(now), new: p.new });
            self.book.put(k.clone());
            self.book.save()?;
            run::write(&to, new.as_bytes()).map_err(broken)?
        }
        k.live = true;
        self.book.drop(k.id);
        self.book.put(k.clone());
        self.book.save()?;
        self.sync()?;
        Ok(k.change())
    }
    fn undo(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.sync()?;
        let k = self.book.find(change, true).cloned().ok_or(Trouble::Refused("gone".into(), change.into()))?;
        let (Some(name), Some(p)) = (file_of(&k.item), k.fields.get("text")) else { return no("gone") };
        let to = self.real.join(name);
        let (was, new, now) = (p.was.as_str(), s(&p.new), self.now(name)?);
        let conflict = || Err(Trouble::Refused("conflict".into(), name.into()));
        if now.as_deref() != was {
            match (was, now.as_deref()) {
                // It was made for this change.
                (None, Some(n)) if n == new || over => std::fs::remove_file(&to).map_err(broken)?,
                (Some(w), Some(n)) if n == new || over => run::write(&to, w.as_bytes()).map_err(broken)?,
                (Some(w), None) if over => run::write(&to, w.as_bytes()).map_err(broken)?,
                (Some(w), Some(n)) => match merged(&new, w, n) {
                    Some(t) => run::write(&to, t.as_bytes()).map_err(broken)?,
                    None => return conflict(),
                },
                _ => return conflict(),
            }
        }
        self.book.drop(k.id);
        self.book.save()?;
        self.sync()?;
        // Its pictures go too, as they came, when nothing else shows them.
        for n in pictures_of(&k) {
            let (real, ours) = (self.real.join(n), self.pictures().join(n));
            if !self.used(n) && std::fs::read(&real).ok().is_some_and(|b| std::fs::read(&ours).ok() == Some(b)) {
                std::fs::remove_file(&real).map_err(broken)?;
            }
        }
        self.tidy(&k);
        Ok(Change { live: false, ..k.change() })
    }
    fn discard(&mut self, change: &str) -> Result<(), Trouble> {
        self.book.load()?;
        let k = self.book.find(change, false).cloned().ok_or(Trouble::Refused("gone".into(), change.into()))?;
        self.book.drop(k.id);
        self.book.save()?;
        self.sync()?;
        self.tidy(&k);
        Ok(())
    }
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        self.sync()?;
        let made = Pictures::default();
        let n = self.placed(&self.files, &made, &Picture::New { name: name.into(), bytes: bytes.to_vec() }, "").map_err(cannot)?;
        for (n, b) in made.into_inner() {
            run::write(&self.pictures().join(&n), &b).map_err(broken)?;
            run::write(&self.copy().join(&n), &b).map_err(broken)?;
            self.had.insert(n, run::OURS);
        }
        Ok(There { address: format!("/{}", n.trim_start_matches(self.files.root.as_str()).trim_start_matches("public/")), id: n, alt: alt.into() })
    }
}
impl Project {
    /// The other side is this one from now on.
    pub fn turned(&mut self, way: &mut Crossing) {
        way.files.iter_mut().for_each(|f| std::mem::swap(&mut f.1, &mut f.2));
        std::mem::swap(&mut self.open, &mut way.open)
    }
    fn brief(&self, shelf: &Shelf, file: &str) -> Brief {
        let f = &self.files.all[file];
        let said = |all: &[&str]| f.said().find(|s| all.contains(&s.name.as_str())).map(|s| s.value.clone()).unwrap_or_default();
        Brief { id: format!("{ITEM}{file}"), title: self.title(file), draft: said(&["draft"]) == "true", address: shelf.address(file).unwrap_or_default(), picture: said(&["image", "heroImage", "cover", "img", "thumbnail", "image.src", "image.url", "cover.src"]), waiting: self.waits(file), language: shelf.language(file), ..Brief::default() }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_folder_says_which_sites_it_holds() {
        let at = std::env::temp_dir().join(format!("kalka-sites-{}", std::process::id()));
        let put = |n: &str, t: &str| {
            std::fs::create_dir_all(at.join(n).parent().unwrap()).unwrap();
            std::fs::write(at.join(n), t).unwrap()
        };
        let vite = "{\"name\":\"@w/x\",\"devDependencies\":{\"vite\":\"7\",\"react\":\"19\"}}";
        put("package.json", "{\"workspaces\":[]}");
        for n in ["mockup-sandbox", "shop", "api"] {
            put(&format!("artifacts/{n}/package.json"), if n == "api" { "{}" } else { vite });
            put(&format!("artifacts/{n}/index.html"), "")
        }
        put("artifacts/shop/.replit-artifact/artifact.toml", "kind = \"web\"\ntitle = \"The shop\"\n");
        put("lib/ui/package.json", vite);
        let all: Vec<(String, String)> = sites(&at).unwrap().into_iter().map(|f| (f.at, f.name)).collect();
        assert_eq!(all, [("artifacts/shop".to_string(), "The shop".to_string()), ("artifacts/mockup-sandbox".into(), "@w/x".into())]);
        std::fs::remove_dir_all(&at).unwrap()
    }
    #[test]
    fn a_page_says_which_files_it_was_drawn_from() {
        let t = "<p>a</p>\n<style>\n\tp { color: red }\n</style>\n<p>b</p>\n";
        let m = String::from_utf8(marked(&Files { tool: "astro".into(), ..Files::default() }, "a.astro", t.into())).unwrap();
        // Each element stays on its line: the tool says where it is by that.
        assert_eq!(m.lines().take(5).map(|l| l.trim_end_matches("</style>").is_empty() || l.contains("--k") || t.contains(l)).filter(|x| *x).count(), 5);
        assert_eq!(m.lines().count(), t.lines().count() + 1);
        let (all, clean) = unmarked(&m);
        assert_eq!((all.len(), clean.as_str(), all.contains(&(digest("a.astro", t), true))), (2, t, true));
        // As a page has them.
        let d = digest("x.css", "p{}");
        let (all, clean) = unmarked(&format!("<style>p {{}} .kk{d}[data-astro-cid-a] {{\n  --k: 0;\n}}</style>kk .kkind<!--k:no-->"));
        assert_eq!((all.into_iter().collect::<Vec<_>>(), clean.as_str()), (vec![(d, true)], "<style>p {} </style>kk .kkind<!--k:no-->"));
        assert_eq!(decoded("/caf%C3%A9/100%"), "/café/100%");
        assert!(today().len() == 10 && today().starts_with("20"))
    }
}
