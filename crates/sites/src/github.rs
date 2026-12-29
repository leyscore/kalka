// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A project that is at GitHub, as those of Lovable and v0 are: its files are brought to a folder of this computer,
//! where [`crate::code::Project`] changes them, and what was changed is proposed there.
//!
//! Nothing is ever written on the branch the site is made from. It goes on a branch of its own, with a pull request
//! that whoever looks after the site accepts, here or there. Only files Kalka changed go: a key left in the folder,
//! or what a tool made there, stays on this computer.
//!
//! No `git` is asked of the computer. Each step can be cut and asked again: the next one looks at what is there.
use crate::code::merged;
use crate::{Trouble, s};
use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use kalka_files::{Index, sha1_hex, write_file};
use kalka_net::{Answer, Ask, Error, Net, Verb, encoded};
use serde_json::{Value as Json, json};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};
use std::time::Duration;

const API: &str = "https://api.github.com";
/// The most one answer weighs: a list of a hundred thousand files is about this.
const ANSWER: usize = 64 << 20;
/// The heaviest project.
const WHOLE: usize = 1 << 30;
/// GitHub takes no heavier file.
const FILE: usize = 100 << 20;
const PAGES: usize = 20;
/// The branches Kalka makes begin with this.
const OURS: &str = "kalka/";
/// A file as others are.
const PLAIN: &str = "100644";

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Repo {
    /// `owner/name`
    pub name: String,
    pub about: String,
    pub private: bool,
    /// Whether the person may write there.
    pub writes: bool,
    /// The branch the site is usually made from.
    pub branch: String,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Stage {
    Open,
    Accepted,
    /// Someone said no.
    Closed,
}
/// What was proposed.
#[derive(Clone, Debug, PartialEq)]
pub struct Offer {
    pub number: u64,
    /// The page people read it on.
    pub address: String,
    pub stage: Stage,
    pub branch: String,
}

/// GitHub, as one person sees it.
pub struct Github {
    net: Net,
    api: String,
    token: String,
}
fn refused<T>(code: &str, why: impl Into<String>) -> Result<T, Trouble> {
    Err(Trouble::Refused(code.into(), why.into()))
}
fn path(p: &str) -> String {
    p.split('/').map(encoded).collect::<Vec<_>>().join("/")
}
/// What it says is wrong, with what it says of each thing.
fn said(v: &Json) -> String {
    let more = v["errors"].as_array().into_iter().flatten().map(|e| e.as_str().map(String::from).unwrap_or_else(|| s(&e["message"]))).filter(|m| !m.is_empty());
    std::iter::once(s(&v["message"])).chain(more).collect::<Vec<_>>().join(" ")
}
impl Github {
    pub fn new(net: &Net, token: &str) -> Github {
        Github::at(net, API, token)
    }
    /// One a company has in its walls: `https://github.acme.com/api/v3`.
    pub fn at(net: &Net, api: &str, token: &str) -> Github {
        Github { net: net.clone(), api: api.trim_end_matches('/').into(), token: token.into() }
    }
    fn ask(&self, verb: &Verb, to: &str, accept: &str, body: Option<&Json>) -> Result<Answer, Trouble> {
        let mut to = format!("{}{to}", self.api);
        for _ in 0..4 {
            let mut a = Ask::new(verb.clone(), to.clone()).secret("authorization", format!("Bearer {}", self.token)).header("accept", accept).header("x-github-api-version", "2022-11-28").stays();
            if let Some(b) = body {
                a = a.json(b)
            }
            let a = self.net.send(a)?;
            // A project someone renamed says where it is now. Only there does the key go.
            if matches!(a.status(), 301 | 307 | 308) && a.header("location").starts_with(&format!("{}/", self.api)) {
                to = a.header("location").to_string();
                continue;
            }
            return Ok(a);
        }
        refused("gone", to)
    }
    /// What it answers, or why not. Reading is tried again when the other side is tired; writing never is.
    fn call(&self, verb: Verb, to: &str, body: Option<&Json>) -> Result<Json, Trouble> {
        let reads = verb == Verb::GET;
        for i in 0.. {
            let a = match self.ask(&verb, to, "application/vnd.github+json", body) {
                Ok(a) if a.status() >= 500 && reads && i < 3 => {
                    drop(a);
                    kalka_here::thread::sleep(Duration::from_millis(400 << i));
                    continue;
                }
                a => a?,
            };
            return Github::given(a, !reads);
        }
        unreachable!()
    }
    fn given(a: Answer, writes: bool) -> Result<Json, Trouble> {
        let (status, tired) = (a.status(), a.header("x-ratelimit-remaining") == "0" || !a.header("retry-after").is_empty());
        if status == 204 {
            return Ok(Json::Null);
        }
        if status < 300 {
            return Ok(a.json(ANSWER)?);
        }
        let v = a.json(ANSWER).unwrap_or(Json::Null);
        let why = said(&v);
        match status {
            401 => Err(Trouble::Over),
            403 | 429 if tired || status == 429 => refused("busy", why),
            // It does not say that something is there to one who may not write it.
            403 => refused("rights", why),
            404 if writes => refused("rights", why),
            404 => refused("gone", why),
            405 => refused("checks", why),
            409 => refused("version", why),
            422 => refused("value", why),
            _ => Err(Error::Status(status, why).into()),
        }
    }
    fn all(&self, to: &str, key: &str) -> Result<Vec<Json>, Trouble> {
        let mut out = vec![];
        for page in 1..=PAGES {
            let v = self.call(Verb::GET, &format!("{to}{}per_page=100&page={page}", if to.contains('?') { '&' } else { '?' }), None)?;
            let v = if key.is_empty() { &v } else { &v[key] };
            let one = v.as_array().cloned().unwrap_or_default();
            let last = one.len() < 100;
            out.extend(one);
            if last {
                break;
            }
        }
        Ok(out)
    }
    /// The projects the person let Kalka see, the last that moved first.
    pub fn repos(&self) -> Result<Vec<Repo>, Trouble> {
        let mut all = vec![];
        match self.all("/user/installations", "installations") {
            Ok(i) => {
                for id in i.iter().filter_map(|i| i["id"].as_u64()) {
                    all.extend(self.all(&format!("/user/installations/{id}/repositories"), "repositories")?)
                }
            }
            // The key is one the person made: it sees what they chose for it.
            Err(Trouble::Refused(c, _)) if c == "rights" || c == "gone" => all = self.all("/user/repos?sort=pushed", "")?,
            Err(e) => return Err(e),
        }
        all.sort_by_key(|r| std::cmp::Reverse(s(&r["pushed_at"])));
        Ok(all.iter().filter(|r| r["archived"] != true).map(repo).collect())
    }
    pub fn repo(&self, name: &str) -> Result<Repo, Trouble> {
        Ok(repo(&self.call(Verb::GET, &format!("/repos/{}", path(name)), None)?))
    }
    pub fn branches(&self, name: &str) -> Result<Vec<String>, Trouble> {
        Ok(self.all(&format!("/repos/{}/branches", path(name)), "")?.iter().map(|b| s(&b["name"])).filter(|b| !b.starts_with(OURS)).collect())
    }
    /// The last commit of a branch; nothing when there is no such branch.
    fn head(&self, name: &str, branch: &str) -> Result<Option<String>, Trouble> {
        match self.call(Verb::GET, &format!("/repos/{}/git/ref/heads/{}", path(name), path(branch)), None) {
            Ok(v) => Ok(Some(s(&v["object"]["sha"])).filter(|x| !x.is_empty())),
            Err(Trouble::Refused(c, _)) if c == "gone" => Ok(None),
            Err(e) => Err(e),
        }
    }
    fn tree(&self, name: &str, commit: &str) -> Result<Tree, Trouble> {
        let top = s(&self.call(Verb::GET, &format!("/repos/{}/git/commits/{commit}", path(name)), None)?["tree"]["sha"]);
        let v = self.call(Verb::GET, &format!("/repos/{}/git/trees/{top}?recursive=1", path(name)), None)?;
        if v["truncated"] == true {
            return refused("large", name);
        }
        // A link, or a project in the project: neither is a file to change.
        let files = v["tree"].as_array().into_iter().flatten().filter(|e| e["type"] == "blob" && e["mode"] != "120000" && fits(&s(&e["path"]))).map(|e| (s(&e["path"]), (s(&e["sha"]), s(&e["mode"])))).collect();
        Ok(Tree { commit: commit.into(), top, files })
    }
    fn blob(&self, name: &str, sha: &str) -> Result<Vec<u8>, Trouble> {
        let a = self.ask(&Verb::GET, &format!("/repos/{}/git/blobs/{sha}", path(name)), "application/vnd.github.raw+json", None)?;
        if a.status() >= 300 {
            Github::given(a, false)?;
            return refused("gone", sha);
        }
        let b = a.bytes(FILE)?;
        if of(&b) == sha { Ok(b) } else { refused("cut", sha) }
    }
    /// All the files at once.
    fn whole(&self, name: &str, commit: &str) -> Result<Vec<u8>, Trouble> {
        let a = self.ask(&Verb::GET, &format!("/repos/{}/zipball/{commit}", path(name)), "application/vnd.github+json", None)?;
        let to = a.header("location").to_string();
        let a = match a.status() {
            // Somewhere else, by an address that is a key by itself.
            300..400 if to.starts_with("https://") || to.starts_with("http://127.0.0.1") => self.net.send(Ask::get(to))?.good()?,
            200 => a,
            _ => {
                Github::given(a, false)?;
                return refused("gone", name);
            }
        };
        Ok(a.bytes(WHOLE)?)
    }
}
fn repo(v: &Json) -> Repo {
    Repo { name: s(&v["full_name"]), about: s(&v["description"]), private: v["private"] == true, writes: v["permissions"]["push"] == true, branch: s(&v["default_branch"]) }
}
/// The name git knows some bytes by.
fn of(b: &[u8]) -> String {
    let mut all = format!("blob {}\0", b.len()).into_bytes();
    all.extend(b);
    sha1_hex(&all)
}
/// A name that stays in the folder on every system, and out of what git and the tools keep for themselves.
fn fits(name: &str) -> bool {
    !name.is_empty() && !name.contains(['\\', ':', '\0']) && Path::new(name).components().all(|c| matches!(c, Component::Normal(n) if !n.eq_ignore_ascii_case(".git") && n != "node_modules"))
}

/// The files of a commit: the name git knows each by, and its mode.
#[derive(Clone, Debug, Default, PartialEq)]
struct Tree {
    commit: String,
    top: String,
    files: BTreeMap<String, (String, String)>,
}
impl Tree {
    fn sha(&self, file: &str) -> Option<&str> {
        self.files.get(file).map(|f| f.0.as_str())
    }
    fn mode(&self, file: &str) -> &str {
        self.files.get(file).map_or(PLAIN, |f| f.1.as_str())
    }
    fn written(&self) -> Json {
        json!({ "commit": self.commit, "top": self.top, "files": self.files.iter().map(|(n, (sha, mode))| json!([n, sha, mode])).collect::<Vec<_>>() })
    }
    fn read(v: &Json) -> Tree {
        Tree { commit: s(&v["commit"]), top: s(&v["top"]), files: v["files"].as_array().into_iter().flatten().map(|f| (s(&f[0]), (s(&f[1]), s(&f[2])))).collect() }
    }
}

/// A project of GitHub, with a folder of its own on this computer.
pub struct Shared {
    hub: Github,
    at: PathBuf,
    pub repo: String,
    /// The branch the site is made from.
    pub branch: String,
    /// What the folder was made from.
    base: Tree,
    /// Where what is proposed is, and the last commit put there.
    ours: String,
    last: Tree,
    /// The commit of the branch of the site that is in ours.
    within: String,
    /// What Kalka changed, or changed back.
    mine: BTreeSet<String>,
    offer: Option<Offer>,
}
impl Shared {
    /// Brings the files, the first time, in a folder that is Kalka's own. `at` holds one project only.
    pub fn open(hub: Github, repo: &str, branch: &str, at: &Path) -> Result<Shared, Trouble> {
        let mut p = Shared { hub, at: at.into(), repo: repo.into(), branch: branch.into(), base: Tree::default(), ours: String::new(), last: Tree::default(), within: String::new(), mine: BTreeSet::new(), offer: None };
        match kalka_here::fs::read(p.book()) {
            Ok(b) => {
                p.read(&serde_json::from_slice(&b).map_err(|e| Trouble::Refused("book".into(), e.to_string()))?)?;
                if !p.folder().is_dir() {
                    return refused("gone", p.folder().to_string_lossy());
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => p.first()?,
            Err(e) => return Err(broken(&e)),
        }
        Ok(p)
    }
    /// The site, for [`crate::code::Project`].
    pub fn folder(&self) -> PathBuf {
        self.at.join("site")
    }
    /// And the room it works in.
    pub fn room(&self) -> PathBuf {
        self.at.join("room")
    }
    fn book(&self) -> PathBuf {
        self.at.join("github.json")
    }
    fn to(&self, rest: &str) -> String {
        format!("/repos/{}{rest}", path(&self.repo))
    }
    fn first(&mut self) -> Result<(), Trouble> {
        let Some(commit) = self.hub.head(&self.repo, &self.branch)? else { return refused("gone", &self.branch) };
        self.base = self.hub.tree(&self.repo, &commit)?;
        let all = std::io::Cursor::new(self.hub.whole(&self.repo, &commit)?);
        let part = self.at.join("part");
        if part.exists() {
            kalka_here::fs::remove_dir_all(&part).map_err(|e| broken(&e))?
        }
        kalka_here::fs::create_dir_all(&part).map_err(|e| broken(&e))?;
        let mut r = all;
        let index = Index::open(&mut r).map_err(|_| Trouble::Refused("cut".into(), self.repo.clone()))?;
        // All is in one folder, that has the name of the commit.
        let names: BTreeMap<&str, &str> = index.names().filter_map(|n| Some((n.split_once('/')?.1, n))).collect();
        for (n, (sha, _)) in &self.base.files {
            // A project can say what is left out of there, or written otherwise.
            let b = match names.get(n.as_str()).and_then(|x| index.read(&mut r, x)).filter(|b| of(b) == *sha) {
                Some(b) => b,
                None => self.hub.blob(&self.repo, sha)?,
            };
            put(&part.join(n), &b)?
        }
        if self.folder().exists() {
            // Something else is there, or the note about it was lost: it is not ours to take away.
            return refused("folder", self.folder().to_string_lossy());
        }
        kalka_here::fs::rename(&part, self.folder()).map_err(|e| broken(&e))?;
        self.save()
    }
    fn save(&self) -> Result<(), Trouble> {
        let offer = self.offer.as_ref().map(|o| json!([o.number, o.address, stage(o.stage), o.branch]));
        let v = json!({ "version": 1, "repo": self.repo, "branch": self.branch, "base": self.base.written(), "ours": self.ours, "last": self.last.written(), "within": self.within, "mine": self.mine, "offer": offer });
        write_file(&self.book(), v.to_string().as_bytes()).map_err(|e| Trouble::Refused("book".into(), e.0))
    }
    fn read(&mut self, v: &Json) -> Result<(), Trouble> {
        if v["version"] != 1 || s(&v["repo"]) != self.repo || s(&v["branch"]) != self.branch {
            return refused("book", format!("{} {}", s(&v["repo"]), s(&v["branch"])));
        }
        (self.base, self.last) = (Tree::read(&v["base"]), Tree::read(&v["last"]));
        (self.ours, self.within) = (s(&v["ours"]), s(&v["within"]));
        self.mine = v["mine"].as_array().into_iter().flatten().map(s).collect();
        let o = &v["offer"];
        self.offer = o[0].as_u64().map(|number| Offer { number, address: s(&o[1]), stage: if o[2] == "open" { Stage::Open } else if o[2] == "accepted" { Stage::Accepted } else { Stage::Closed }, branch: s(&o[3]) });
        Ok(())
    }
    fn here(&self, file: &str) -> Result<Option<Vec<u8>>, Trouble> {
        match kalka_here::fs::read(self.folder().join(file)) {
            Ok(b) => Ok(Some(b)),
            Err(e) if matches!(e.kind(), std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory) => Ok(None),
            Err(e) => Err(broken(&e)),
        }
    }
    /// What changed between two commits, put in the folder with what the person did there. Nothing is written when
    /// the two do not go together, unless `over`: the person's stays then.
    fn take(&self, old: &Tree, new: &Tree, over: bool) -> Result<(), Trouble> {
        let names: BTreeSet<&String> = old.files.keys().chain(new.files.keys()).filter(|n| old.sha(n) != new.sha(n)).collect();
        let mut out: Vec<(&String, Option<Vec<u8>>)> = vec![];
        for n in names {
            let here = self.here(n)?;
            let sha = here.as_deref().map(of);
            if sha.as_deref() == new.sha(n) {
                continue;
            }
            let theirs = new.sha(n).map(|x| self.hub.blob(&self.repo, x)).transpose()?;
            if sha.as_deref() == old.sha(n) {
                out.push((n, theirs));
                continue;
            }
            let was = old.sha(n).map(|x| self.hub.blob(&self.repo, x)).transpose()?;
            let text = |b: &Option<Vec<u8>>| b.as_ref().and_then(|b| String::from_utf8(b.clone()).ok());
            let both = text(&was).zip(text(&here)).zip(text(&theirs)).and_then(|((w, h), t)| merged(&w, &h, &t));
            match both {
                Some(t) => out.push((n, Some(t.into_bytes()))),
                None if over => {}
                None => return refused("conflict", n),
            }
        }
        for (n, b) in out {
            let to = self.folder().join(n);
            match b {
                Some(b) => put(&to, &b)?,
                None if to.exists() => kalka_here::fs::remove_file(&to).map_err(|e| broken(&e))?,
                None => {}
            }
        }
        Ok(())
    }
    /// Where things are there, and what others did since, put in the folder. `over`: where both changed the same
    /// words, those of this folder stay.
    pub fn bring(&mut self, over: bool) -> Result<(), Trouble> {
        if let Some(o) = self.offer.clone().filter(|o| o.stage == Stage::Open) {
            self.offer = Some(self.look(o.number)?)
        }
        if !self.ours.is_empty() {
            let head = self.hub.head(&self.repo, &self.ours)?;
            match head {
                Some(h) if h != self.last.commit => {
                    // Someone went on from there: what they did comes with us.
                    let new = self.hub.tree(&self.repo, &h)?;
                    self.take(&self.last, &new, over)?;
                    let theirs = self.last.files.keys().chain(new.files.keys()).filter(|n| self.last.sha(n) != new.sha(n));
                    self.mine.extend(theirs.cloned().collect::<Vec<_>>());
                    self.last = new;
                }
                Some(_) => {}
                // It was taken away, or never came to be.
                None => self.forget(),
            }
            // One that ended before this branch says nothing of it.
            if self.offer.as_ref().is_some_and(|o| o.stage != Stage::Open && o.branch == self.ours) {
                self.forget()
            }
            self.save()?
        }
        let Some(head) = self.hub.head(&self.repo, &self.branch)? else { return refused("gone", &self.branch) };
        if head != self.base.commit {
            let new = self.hub.tree(&self.repo, &head)?;
            self.take(&self.base, &new, over)?;
            self.base = new;
        }
        self.save()
    }
    fn forget(&mut self) {
        self.ours.clear();
        self.within.clear();
        self.last = Tree::default()
    }
    fn look(&self, number: u64) -> Result<Offer, Trouble> {
        Ok(offer(&self.hub.call(Verb::GET, &self.to(&format!("/pulls/{number}")), None)?))
    }
    /// The last one, as it was when it was last looked at.
    pub fn offer(&self) -> Option<&Offer> {
        self.offer.as_ref()
    }
    /// The files that are not there as they are here.
    pub fn waits(&self) -> Result<Vec<String>, Trouble> {
        let there = if self.ours.is_empty() { &self.base } else { &self.last };
        let mut out = vec![];
        for n in &self.mine {
            if self.here(n)?.as_deref().map(of).as_deref() != there.sha(n) {
                out.push(n.clone())
            }
        }
        Ok(out)
    }
    /// Proposes the files Kalka wrote as they now are, those already proposed included: on the same pull request as
    /// long as it is open. Once all is as it was, the pull request is closed and its branch goes.
    pub fn propose(&mut self, title: &str, about: &str, files: &[String]) -> Result<Option<Offer>, Trouble> {
        self.mine.extend(files.iter().filter(|f| fits(f)).cloned());
        self.save()?;
        self.bring(false)?;
        let mut all = vec![];
        for n in &self.mine {
            let here = self.here(n)?;
            if here.as_deref().map(of).as_deref() != self.base.sha(n) {
                all.push((n.clone(), here))
            }
        }
        if all.is_empty() {
            if !self.ours.is_empty() {
                self.withdraw()?
            }
            self.mine.clear();
            self.save()?;
            return Ok(None);
        }
        if self.ours.is_empty() || !self.waits()?.is_empty() || self.within != self.base.commit {
            self.commit(title, &all)?
        }
        if self.offer.as_ref().is_none_or(|o| o.stage != Stage::Open || o.branch != self.ours) {
            self.offer = Some(self.request(title, about)?);
            self.save()?
        }
        Ok(self.offer.clone())
    }
    fn commit(&mut self, title: &str, all: &[(String, Option<Vec<u8>>)]) -> Result<(), Trouble> {
        let (mut tree, mut new) = (vec![], self.base.clone());
        for (n, b) in all {
            let mode = if self.base.files.contains_key(n) { self.base.mode(n) } else { self.last.mode(n) }.to_string();
            let sha = match b {
                None => {
                    new.files.remove(n);
                    Json::Null
                }
                Some(b) => {
                    let sha = s(&self.hub.call(Verb::POST, &self.to("/git/blobs"), Some(&json!({ "content": STANDARD.encode(b), "encoding": "base64" })))?["sha"]);
                    if sha != of(b) {
                        return refused("cut", n);
                    }
                    new.files.insert(n.clone(), (sha.clone(), mode.clone()));
                    json!(sha)
                }
            };
            tree.push(json!({ "path": n, "mode": mode, "type": "blob", "sha": sha }))
        }
        new.top = s(&self.hub.call(Verb::POST, &self.to("/git/trees"), Some(&json!({ "base_tree": self.base.top, "tree": tree })))?["sha"]);
        let mut from = vec![];
        if !self.ours.is_empty() {
            from.push(self.last.commit.clone())
        }
        if self.within != self.base.commit {
            from.push(self.base.commit.clone())
        }
        new.commit = s(&self.hub.call(Verb::POST, &self.to("/git/commits"), Some(&json!({ "message": title, "tree": new.top, "parents": from })))?["sha"]);
        if self.ours.is_empty() {
            let name = format!("{OURS}{}", slug(title));
            for i in 0..50 {
                self.ours = if i == 0 { name.clone() } else { format!("{name}-{}", i + 1) };
                match self.hub.head(&self.repo, &self.ours)? {
                    // Made just before a cut.
                    Some(h) if h == new.commit => break,
                    Some(_) => continue,
                    None => {}
                }
                // Noted first: a cut leaves a name to look for.
                let was = std::mem::replace(&mut self.last, new.clone());
                self.within = self.base.commit.clone();
                self.save()?;
                match self.hub.call(Verb::POST, &self.to("/git/refs"), Some(&json!({ "ref": format!("refs/heads/{}", self.ours), "sha": new.commit }))) {
                    Ok(_) => return Ok(()),
                    // Another took the name at that moment.
                    Err(Trouble::Refused(c, _)) if c == "value" && self.hub.head(&self.repo, &self.ours)?.is_some() => self.last = was,
                    Err(e) => return Err(e),
                }
            }
        } else {
            match self.hub.call(Verb::PATCH, &self.to(&format!("/git/refs/heads/{}", path(&self.ours))), Some(&json!({ "sha": new.commit, "force": false }))) {
                Ok(_) => {}
                // Someone wrote there since it was looked at.
                Err(Trouble::Refused(c, why)) if c == "value" => return refused("version", why),
                Err(e) => return Err(e),
            }
        }
        (self.last, self.within) = (new, self.base.commit.clone());
        self.save()
    }
    /// The pull request of our branch: the one that is there, or a new one.
    fn request(&self, title: &str, about: &str) -> Result<Offer, Trouble> {
        let owner = self.repo.split('/').next().unwrap_or_default();
        let there = self.hub.call(Verb::GET, &self.to(&format!("/pulls?state=open&head={}:{}", encoded(owner), encoded(&self.ours))), None)?;
        if let Some(o) = there.as_array().and_then(|a| a.iter().find(|p| s(&p["head"]["ref"]) == self.ours)) {
            return Ok(offer(o));
        }
        Ok(offer(&self.hub.call(Verb::POST, &self.to("/pulls"), Some(&json!({ "title": title, "body": about, "head": self.ours, "base": self.branch })))?))
    }
    /// Takes back what was proposed.
    fn withdraw(&mut self) -> Result<(), Trouble> {
        if let Some(o) = self.offer.clone().filter(|o| o.stage == Stage::Open) {
            self.offer = Some(offer(&self.hub.call(Verb::PATCH, &self.to(&format!("/pulls/{}", o.number)), Some(&json!({ "state": "closed" })))?))
        }
        self.gone()?;
        self.forget();
        self.save()
    }
    /// Our branch has nothing left to say. Nobody else's is ever taken away, nor ours when someone wrote on it.
    fn gone(&self) -> Result<(), Trouble> {
        if !self.ours.starts_with(OURS) || self.hub.head(&self.repo, &self.ours)?.as_ref() != Some(&self.last.commit) {
            return Ok(());
        }
        self.hub.call(Verb::DELETE, &self.to(&format!("/git/refs/heads/{}", path(&self.ours))), None).map(|_| ())
    }
    /// Puts what was proposed on the branch of the site: it is online when the tool of the site has made it. Only
    /// what the person last saw goes, and never past what the project asks for before.
    pub fn accept(&mut self) -> Result<Offer, Trouble> {
        self.bring(false)?;
        let Some(o) = self.offer.clone().filter(|o| o.stage == Stage::Open) else { return refused("gone", &self.repo) };
        if !self.waits()?.is_empty() || self.within != self.base.commit {
            return refused("version", &self.ours);
        }
        // It takes it a moment to know whether the two go together, and says no until then.
        for i in 0..6 {
            if !self.hub.call(Verb::GET, &self.to(&format!("/pulls/{}", o.number)), None)?["mergeable"].is_null() {
                break;
            }
            kalka_here::thread::sleep(Duration::from_millis(250 << i))
        }
        let may = self.hub.call(Verb::GET, &self.to(""), None)?;
        let how = [("merge", "allow_merge_commit"), ("squash", "allow_squash_merge"), ("rebase", "allow_rebase_merge")].into_iter().find(|h| may[h.1] != false).map_or("merge", |h| h.0);
        self.hub.call(Verb::PUT, &self.to(&format!("/pulls/{}/merge", o.number)), Some(&json!({ "sha": self.last.commit, "merge_method": how })))?;
        self.offer = Some(self.look(o.number)?);
        // Some projects do it themselves.
        let _ = self.gone();
        self.forget();
        self.save()?;
        self.bring(false)?;
        self.offer.clone().map_or_else(|| refused("gone", &self.repo), Ok)
    }
}
fn stage(s: Stage) -> &'static str {
    match s {
        Stage::Open => "open",
        Stage::Accepted => "accepted",
        Stage::Closed => "closed",
    }
}
fn offer(v: &Json) -> Offer {
    let stage = if v["merged"] == true || v["merged_at"].is_string() { Stage::Accepted } else if v["state"] == "closed" { Stage::Closed } else { Stage::Open };
    Offer { number: v["number"].as_u64().unwrap_or(0), address: s(&v["html_url"]), stage, branch: s(&v["head"]["ref"]) }
}
fn broken(e: &std::io::Error) -> Trouble {
    Trouble::Refused("disk".into(), e.to_string())
}
fn put(to: &Path, b: &[u8]) -> Result<(), Trouble> {
    if let Some(p) = to.parent() {
        kalka_here::fs::create_dir_all(p).map_err(|e| broken(&e))?
    }
    write_file(to, b).map_err(|e| Trouble::Refused("disk".into(), e.0))
}
/// `New prices` is `new-prices`.
fn slug(t: &str) -> String {
    let all: String = t.chars().map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '-' }).collect();
    let short: String = all.split('-').filter(|p| !p.is_empty()).collect::<Vec<_>>().join("-").chars().take(40).collect();
    let short = short.trim_matches('-');
    if short.is_empty() { "changes".into() } else { short.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_have_the_names_git_gives_them() {
        assert_eq!(of(b""), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
        assert_eq!(of(b"hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
    }
    #[test]
    fn nothing_leaves_the_folder() {
        for (n, ok) in [("src/a b.tsx", true), ("../a", false), ("/etc/a", false), ("a/.GIT/hooks/x", false), ("a\\b", false), ("node_modules/a.js", false), (".github/a.yml", true)] {
            assert_eq!(fits(n), ok, "{n}")
        }
    }
    #[test]
    fn a_branch_has_a_plain_name() {
        assert_eq!((slug("New prices, été 2027!").as_str(), slug("价格").as_str()), ("new-prices-t-2027", "changes"))
    }
}
