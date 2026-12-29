// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A project of code on the disk, copied and worked on for a trial.
#![allow(dead_code)]
use kalka_net::Net;
use kalka_sites::Trouble;
use kalka_sites::code::Project;
use kalka_sites::model::*;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

pub struct Trial {
    pub at: PathBuf,
    pub of: String,
    pub site: Project,
}
impl Drop for Trial {
    fn drop(&mut self) {
        if std::env::var("KALKA_KEEP").is_err() {
            let _ = std::fs::remove_dir_all(&self.at);
        }
    }
}
pub fn copy(from: &Path, to: &Path) {
    std::fs::create_dir_all(to).unwrap();
    for e in std::fs::read_dir(from).unwrap().flatten() {
        let (a, b) = (e.path(), to.join(e.file_name()));
        match e.file_name().to_str().unwrap() {
            "node_modules" => link(&a, &b),
            ".astro" | "dist" | ".git" | ".next" | ".output" | ".tanstack" => {}
            _ if a.is_dir() => copy(&a, &b),
            _ => {
                std::fs::copy(&a, &b).unwrap();
            }
        }
    }
}
#[cfg(unix)]
pub fn link(a: &Path, b: &Path) {
    std::os::unix::fs::symlink(a.canonicalize().unwrap(), b).unwrap()
}
#[cfg(not(unix))]
pub fn link(_: &Path, _: &Path) {}

pub fn node() -> PathBuf {
    std::env::split_paths(&std::env::var_os("PATH").unwrap()).map(|p| p.join("node")).find(|p| p.is_file()).expect("node")
}
/// The pages of a site that is only made in the browser.
pub fn browser() -> kalka_sites::code::Looks {
    let mut child: Option<std::process::Child> = None;
    let mut from: Option<BufReader<std::process::ChildStdout>> = None;
    Box::new(move |url, until| {
        if from.is_none() {
            let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/code/draw.mjs");
            let mut c = Command::new(node()).arg(script).stdin(Stdio::piped()).stdout(Stdio::piped()).spawn().unwrap();
            from = c.stdout.take().map(BufReader::new);
            child = Some(c)
        }
        let from = from.as_mut().unwrap();
        writeln!(child.as_mut().unwrap().stdin.as_mut().unwrap(), "{url} {until}").unwrap();
        let mut line = String::new();
        from.read_line(&mut line).unwrap();
        let long: i64 = line.trim().parse().map_err(|_| Trouble::Refused("look".into(), url.into()))?;
        let mut all = vec![0; long.unsigned_abs() as usize];
        from.read_exact(&mut all).unwrap();
        let all = String::from_utf8(all).unwrap();
        if long < 0 { Err(Trouble::Refused("script".into(), all)) } else { Ok(all) }
    })
}
impl Trial {
    pub fn of(name: &str, from: &Path) -> Option<Trial> {
        // One of several projects is copied with the others: `replit:artifacts/web`.
        let (all, of) = from.to_str()?.split_once(':').unwrap_or((from.to_str()?, ""));
        Trial::inside(name, Path::new(all), of)
    }
    /// `of`: where the site is among those of the folder.
    fn inside(name: &str, from: &Path, of: &str) -> Option<Trial> {
        let at = std::env::temp_dir().join(format!("kalka-code-{name}-{}", std::process::id()));
        copy(from, &at.join("all"));
        // What `Project::install` brings from the network, brought once for all.
        let native = from.with_extension("native");
        if native.is_dir() {
            std::fs::create_dir_all(at.join("room")).unwrap();
            link(&native, &at.join("room/native"))
        }
        let mut t = Trial { site: Project::new(&Net::new(), &at.join("all").join(of), &at.join("room"), &node()).unwrap(), of: of.into(), at };
        t.site.looks(browser());
        Some(t)
    }
    pub fn folder(&self) -> PathBuf {
        self.at.join("all").join(&self.of)
    }
    pub fn real(&self, name: &str) -> String {
        std::fs::read_to_string(self.folder().join(name)).unwrap()
    }
    pub fn write(&self, name: &str, text: &str) {
        std::fs::write(self.folder().join(name), text).unwrap()
    }
    pub fn all(&self) -> Vec<(PathBuf, Vec<u8>)> {
        fn walk(p: &Path, out: &mut Vec<(PathBuf, Vec<u8>)>) {
            for e in std::fs::read_dir(p).unwrap().flatten() {
                if e.file_name() == "node_modules" {
                    continue;
                }
                if e.path().is_dir() { walk(&e.path(), out) } else { out.push((e.path(), std::fs::read(e.path()).unwrap())) }
            }
        }
        let mut out = vec![];
        walk(&self.at.join("all"), &mut out);
        out.sort();
        out
    }
    /// Sends, and gives the page as it is then.
    pub fn send(&mut self, page: &Page, edits: &[Edit]) -> Page {
        for s in self.site.send(page, edits).unwrap() {
            s.done.unwrap();
        }
        self.again(page)
    }
    pub fn again(&mut self, page: &Page) -> Page {
        self.site.open(Some(&page.address)).unwrap()
    }
    pub fn publish(&mut self) {
        for c in self.site.changes(false).unwrap() {
            assert!(self.site.publish(&c.id, false).unwrap().live)
        }
        assert!(self.site.changes(false).unwrap().is_empty())
    }
    pub fn undo(&mut self) {
        for c in self.site.changes(true).unwrap() {
            self.site.undo(&c.id, false).unwrap();
        }
        assert!(self.site.changes(true).unwrap().is_empty())
    }
}
pub fn html(p: &Page) -> &str {
    p.html.as_deref().unwrap()
}
/// What is drawn, to be read when something is not as it should.
pub fn body(h: &str) -> &str {
    &h[h.find("<body").unwrap_or(0)..]
}
/// The origin of the first element that says these words, as its attributes have it.
pub fn origin(p: &Page, words: &str) -> (Origin, Origin) {
    let h = &html(p)[html(p).find("<body").unwrap()..];
    let at = h.find(&format!(">{words}")).or_else(|| h.find(words)).unwrap_or_else(|| panic!("{words} is not on {}", p.address));
    let tag = &h[h[..at].rfind('<').unwrap()..at];
    let get = |n: &str| tag.split_once(&format!("{n}=\"")).and_then(|x| x.1.split('"').next());
    (Origin::of(get(FROM), get(FIELD)), Origin::of(get(FROM), None))
}
pub fn edit(on: &Origin, what: What) -> Edit {
    Edit { on: on.clone(), what }
}
pub fn refused<T: std::fmt::Debug>(r: Result<T, Trouble>) -> String {
    match r {
        Err(Trouble::Refused(c, _)) => c,
        r => panic!("{r:?}"),
    }
}
pub const PNG: &[u8] = &[0x89, b'P', b'N', b'G', 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 13, 73, 68, 65, 84, 120, 156, 99, 248, 207, 192, 240, 31, 0, 5, 0, 1, 255, 137, 153, 61, 29, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130];
