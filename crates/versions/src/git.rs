// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The versions of a document in Git, through the `git` the person has. Each function runs a fixed
//! command in the document's folder, on the document's own files: whatever else is in the repository is
//! left alone. Every one waits for git: not on the window's thread.
//!
//! A folder may come from a stranger with its `.git`, whose settings can name programs to run. Hooks
//! are never run, and a repository whose own settings name a program is not touched at all.
use kalka_doc::Doc;
use kalka_files::{Added, Bad, Folder};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use kalka_here::Instant;
use std::time::Duration;

/// Why git did not do it, in words for the person.
#[derive(Clone, PartialEq, Debug)]
pub struct GitError(pub String);
impl std::fmt::Display for GitError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}
impl std::error::Error for GitError {}
type Out<T> = Result<T, GitError>;
fn no<T>(s: impl Into<String>) -> Out<T> {
    Err(GitError(s.into()))
}

/// What happened to a file since the last version.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mark {
    New,
    Changed,
    Deleted,
    Moved,
    /// Two versions changed it, and nobody chose yet.
    Clash,
}
/// The letter a list of files shows for it.
pub fn letter(m: Mark) -> &'static str {
    match m {
        Mark::New => "N",
        Mark::Changed => "M",
        Mark::Deleted => "D",
        Mark::Moved => "R",
        Mark::Clash => "!",
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Commit {
    pub hash: String,
    pub author: String,
    /// Seconds since 1970.
    pub at: i64,
    pub subject: String,
    /// The agents whose changes it holds.
    pub agents: Vec<String>,
}

/// What git knows of a document.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Repo {
    /// `""` when the repository is on no branch.
    pub branch: String,
    pub branches: Vec<String>,
    /// Whether the branch is published, and how many versions each side lacks.
    pub is_published: bool,
    pub ahead: usize,
    pub behind: usize,
    /// The document's files that changed, by their paths in the repository.
    pub files: Vec<(String, Mark)>,
    /// The latest versions, the newest first.
    pub log: Vec<Commit>,
    /// Where versions are published, `""` for nowhere.
    pub remote: String,
    /// Who signs them.
    pub name: String,
    pub mail: String,
}

#[derive(Clone)]
pub struct Git {
    program: PathBuf,
    /// Where git runs, and what of that folder is the document's.
    dir: PathBuf,
    ours: String,
}

/// The line that names an agent in a version's message.
const AGENT: &str = "Kalka-Agent";
/// The most a version of a document may weigh.
const MOST_BYTES: u64 = 512 << 20;

impl Git {
    /// `program` is where git is, and `document` a folder or a `.kalka` file.
    pub fn new(program: impl Into<PathBuf>, document: &Path) -> Git {
        let program = program.into();
        if document.is_dir() {
            return Git { program, dir: document.into(), ours: ".".into() };
        }
        let ours = document.file_name().map_or(".".into(), |n| n.to_string_lossy().into_owned());
        Git { program, dir: document.parent().unwrap_or(Path::new(".")).into(), ours }
    }

    fn command(&self, args: &[&str]) -> Command {
        let mut c = Command::new(&self.program);
        // No setting of the repository gets to run a program, no name is read as a pattern.
        c.args(["--literal-pathspecs", "-c", "core.fsmonitor=false", "-c"]).arg(if cfg!(windows) { "core.hooksPath=NUL" } else { "core.hooksPath=/dev/null" });
        c.arg("-C").arg(&self.dir).args(args);
        // It asks nothing in a terminal, and speaks one language.
        c.env("GIT_TERMINAL_PROMPT", "0").env("LC_ALL", "C").env("GIT_OPTIONAL_LOCKS", "0");
        for v in ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"] {
            c.env_remove(v);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // Without a console that flashes by.
            c.creation_flags(0x0800_0000);
        }
        c
    }
    pub(crate) fn bytes(&self, args: &[&str], input: Vec<u8>, time: Duration) -> Out<Vec<u8>> {
        let mut c = self.command(args);
        let Ok(mut child) = c.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn() else {
            return no("Git is not on this computer. Install it, then try again.");
        };
        let read = |r: Option<Box<dyn Read + Send>>| {
            kalka_here::thread::spawn(move || {
                let mut out = vec![];
                // More than that is no document of ours.
                let _ = r.map(|r| r.take(MOST_BYTES).read_to_end(&mut out));
                out
            })
        };
        let out = read(child.stdout.take().map(|r| Box::new(r) as _));
        let err = read(child.stderr.take().map(|r| Box::new(r) as _));
        let given = child.stdin.take();
        kalka_here::thread::spawn(move || given.map(|mut i| i.write_all(&input)));
        let end = Instant::now() + time;
        let mut wait = Duration::from_millis(1);
        let status = loop {
            match child.try_wait() {
                Ok(Some(s)) => break s,
                Ok(None) if Instant::now() < end => {
                    kalka_here::thread::sleep(wait);
                    wait = (wait * 2).min(Duration::from_millis(50))
                }
                _ => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return no("Git took too long to answer.");
                }
            }
        };
        let (out, err) = (out.join().unwrap_or_default(), err.join().unwrap_or_default());
        if status.success() {
            return Ok(out);
        }
        let said = if err.iter().all(|b| b.is_ascii_whitespace()) { out } else { err };
        no(reason(&String::from_utf8_lossy(&said)))
    }
    pub(crate) fn raw(&self, args: &[&str]) -> Out<String> {
        Ok(String::from_utf8_lossy(&self.bytes(args, vec![], Duration::from_secs(30))?).into_owned())
    }
    /// Runs a command once the repository's own settings are known to run nothing.
    pub(crate) fn run(&self, args: &[&str]) -> Out<String> {
        self.is_safe()?;
        self.raw(args)
    }
    fn is_safe(&self) -> Out<()> {
        let all = self.raw(&["config", "--list", "--show-scope", "--includes", "-z"])?;
        let mut words = all.split('\0');
        while let (Some(scope), Some(one)) = (words.next(), words.next()) {
            let (key, value) = one.split_once('\n').unwrap_or((one, ""));
            if matches!(scope, "local" | "worktree") && names_program(key, value) {
                return no(format!("This repository’s settings run a program ({key}), so Kalka leaves it alone. Use Git in a terminal here."));
            }
        }
        Ok(())
    }
    pub(crate) fn setting(&self, key: &str) -> String {
        self.raw(&["config", "--get", key]).unwrap_or_default().trim().into()
    }

    pub(crate) fn remote(&self) -> String {
        without_secret(&self.setting("remote.origin.url"))
    }

    // ---- reading

    /// Whether the document is in a repository. Cheap: it runs nothing.
    pub fn is_there(&self) -> bool {
        self.dir.ancestors().any(|d| d.join(".git").exists())
    }
    /// `None` when the document is in no repository.
    pub fn read(&self) -> Out<Option<Repo>> {
        if !self.is_there() {
            return Ok(None);
        }
        let mut out = read_status(&self.run(&["status", "--porcelain=v2", "--branch", "-z", "--untracked-files=all", "--ignore-submodules=all", "--", &self.ours])?);
        // Without a version yet there is no log to show.
        let format = format!("--format=%H%x1f%an%x1f%at%x1f%s%x1f%(trailers:key={AGENT},valueonly,separator=%x2c)%x1e");
        out.log = read_log(&self.raw(&["log", "-n50", "--no-show-signature", &format]).unwrap_or_default());
        out.remote = self.remote();
        out.name = self.setting("user.name");
        out.mail = self.setting("user.email");
        out.branches = self.raw(&["branch", "--format=%(refname:short)"]).unwrap_or_default().lines().map(|l| l.trim().to_string()).filter(|l| !l.is_empty() && !l.starts_with('(')).collect();
        if !out.branch.is_empty() && !out.branches.contains(&out.branch) {
            out.branches.push(out.branch.clone())
        }
        Ok(Some(out))
    }
    /// The document as a version or a branch has it. `has` says which pictures need not be read again: they
    /// are named by what they hold.
    pub fn open(&self, at: &str, has: &dyn Fn(&str) -> bool) -> Out<(Doc, Folder, Added)> {
        self.is_safe()?;
        let at = if is_hash(at) { at.to_string() } else { self.branch(at)? };
        let bad = |e: Bad| GitError(e.0);
        if self.ours != "." {
            let zip = self.bytes(&["cat-file", "blob", &format!("{at}:./{}", self.ours)], vec![], Duration::from_secs(60))?;
            return kalka_files::from_bytes("", &zip).map_err(bad);
        }
        let all = self.raw(&["ls-tree", "-r", "-z", "--name-only", &at, "--", "."])?;
        let ours = |f: &&str| matches!(*f, "project.json" | "styles.css") || ["pages/", "design-system/", "assets/", "fonts/"].iter().any(|d| f.starts_with(d));
        let names: Vec<&str> = all.split('\0').filter(|f| !f.contains('\n') && !f.split('/').any(|p| p == "..")).filter(ours).filter(|f| !(f.starts_with("assets/") && has(f))).collect();
        let asked: String = names.iter().map(|f| format!("{at}:./{f}\n")).collect();
        let got = self.bytes(&["cat-file", "--batch"], asked.into_bytes(), Duration::from_secs(60))?;
        let mut files = Added::new();
        let mut rest = &got[..];
        for f in names {
            let Some(end) = rest.iter().position(|b| *b == b'\n') else { break };
            let head = String::from_utf8_lossy(&rest[..end]).into_owned();
            rest = &rest[end + 1..];
            // `name missing`, or `hash blob size`.
            let mut words = head.rsplit(' ');
            let (Some(Ok(size)), Some("blob")) = (words.next().map(str::parse::<usize>), words.next()) else { continue };
            if rest.len() <= size {
                break;
            }
            files.insert(f.into(), rest[..size].into());
            rest = &rest[size + 1..]
        }
        kalka_files::from_files("", files).map_err(bad)
    }

    // ---- versions

    /// Starts a repository in the document's folder. What a computer leaves beside a design is no part
    /// of it.
    pub fn begin(&self) -> Out<()> {
        // One made anywhere above would take this folder for its own.
        if self.is_there() {
            return no("This document is in a repository already.");
        }
        self.raw(&["init"])?;
        let ignore = self.dir.join(".gitignore");
        if !ignore.exists() {
            std::fs::write(ignore, ".DS_Store\nThumbs.db\n").map_err(|e| GitError(e.to_string()))?
        }
        Ok(())
    }
    /// Who signs the versions of this repository; the computer's settings stay as they are.
    pub fn sign(&self, name: &str, mail: &str) -> Out<()> {
        let (name, mail) = (name.trim(), mail.trim());
        if name.is_empty() || name.contains('\n') {
            return no("Say who signs the versions.");
        }
        if !mail.split_once('@').is_some_and(|(a, b)| !a.is_empty() && !b.is_empty()) || mail.contains(char::is_whitespace) {
            return no("This is not an e-mail address.");
        }
        self.run(&["config", "--local", "user.name", name])?;
        self.run(&["config", "--local", "user.email", mail]).map(drop)
    }
    /// Records what changed in the document. Whatever else is staged stays so.
    pub fn record(&self, message: &str) -> Out<()> {
        self.run(&["add", "--all", "--", &self.ours])?;
        self.raw(&["commit", "--no-gpg-sign", "--cleanup=whitespace", &format!("--message={message}"), "--", &self.ours]).map(drop)
    }
    /// Puts the document's files back as a version has them; files made since go. The caller records
    /// what there is first.
    pub fn put_back(&self, hash: &str) -> Out<()> {
        if !is_hash(hash) {
            return no("This is not a version.");
        }
        self.run(&["restore", &format!("--source={hash}"), "--staged", "--worktree", "--", &self.ours]).map(drop)
    }

    // ---- publishing

    /// Says where versions are published, in place of any earlier address.
    pub fn connect(&self, address: &str) -> Out<()> {
        if !is_remote(address) {
            return no("Paste the address of a repository, such as https://github.com/name/design.git.");
        }
        let verb = if self.setting("remote.origin.url").is_empty() { "add" } else { "set-url" };
        self.run(&["remote", verb, "origin", address.trim()]).map(drop)
    }
    /// Gets the versions others published. It waits for the web.
    pub fn pull(&self) -> Out<()> {
        self.web(&["pull", "--ff-only", "--no-recurse-submodules"])
    }
    /// Publishes the versions of the branch.
    pub fn push(&self) -> Out<()> {
        self.web(&["push", "--set-upstream", "origin", "HEAD"])
    }
    pub(crate) fn web(&self, args: &[&str]) -> Out<()> {
        // It may have been set by hand since: `ext::` and the like run what they name.
        if !is_remote(&self.setting("remote.origin.url")) {
            return no("The address versions are published to is not one Kalka can use.");
        }
        self.is_safe()?;
        self.bytes(args, vec![], Duration::from_secs(300)).map(drop)
    }

    // ---- branches

    fn branch(&self, name: &str) -> Out<String> {
        let n = name.trim();
        if n.is_empty() || n.starts_with('-') || n.len() > 100 || self.raw(&["check-ref-format", "--branch", n]).is_err() {
            return no(format!("“{n}” is not a valid branch name"));
        }
        Ok(n.into())
    }
    /// Starts a branch from what there is and goes on it; what is not recorded goes along.
    pub fn begin_branch(&self, name: &str) -> Out<()> {
        self.run(&["switch", "--create", &self.branch(name)?]).map(drop)
    }
    /// Goes on a branch. Git refuses while that would write over something.
    pub fn open_branch(&self, name: &str) -> Out<()> {
        self.run(&["switch", "--no-guess", &self.branch(name)?]).map(drop)
    }
    /// The version that a branch and this one both come from: what `compare_since` starts from.
    pub fn shared(&self, name: &str) -> Out<String> {
        Ok(self.run(&["merge-base", "HEAD", &self.branch(name)?])?.trim().into())
    }
    /// Merges a branch as one version. When both changed the same lines nothing is merged, and the files are
    /// named: their layers may still go together, by `compare_since`.
    pub fn merge(&self, name: &str) -> Out<()> {
        let b = self.branch(name)?;
        let Err(e) = self.run(&["merge", "--no-ff", "--no-edit", "--no-gpg-sign", &b]) else { return Ok(()) };
        let met = self.raw(&["diff", "--name-only", "--diff-filter=U", "-z"]).unwrap_or_default();
        let met: Vec<&str> = met.split('\0').filter(|f| !f.is_empty()).collect();
        if met.is_empty() {
            return Err(e);
        }
        self.raw(&["merge", "--abort"])?;
        no(format!("“{b}” and this branch both changed {}: nothing was merged", met.join(", ")))
    }
    /// Records that a branch was merged by hand, with the document as it is now.
    pub fn merged(&self, name: &str, message: &str) -> Out<()> {
        let b = self.branch(name)?;
        self.run(&["merge", "--no-ff", "--no-commit", "--no-gpg-sign", "--strategy=ours", &b])?;
        self.raw(&["add", "--all", "--", &self.ours])?;
        // What else was staged is of this version too: git merges the whole or nothing.
        self.raw(&["commit", "--no-gpg-sign", "--cleanup=whitespace", &format!("--message={message}")]).map(drop)
    }
    /// Deletes a branch. Git refuses one whose work would be lost.
    pub fn drop_branch(&self, name: &str) -> Out<()> {
        self.run(&["branch", "--delete", &self.branch(name)?]).map(drop)
    }
}

/// Whether a setting has git run something. Git LFS sets a filter in the repositories that use it.
fn names_program(key: &str, value: &str) -> bool {
    let k = key.to_ascii_lowercase();
    let last = k.rsplit('.').next().unwrap_or("");
    let is = match k.split('.').next().unwrap_or("") {
        "core" => matches!(last, "sshcommand" | "gitproxy" | "askpass" | "editor" | "pager" | "alternaterefscommand"),
        "filter" => matches!(last, "clean" | "smudge" | "process"),
        "diff" => matches!(last, "external" | "command" | "textconv"),
        "merge" | "mergetool" | "difftool" => matches!(last, "driver" | "cmd" | "path"),
        "remote" => matches!(last, "uploadpack" | "receivepack" | "vcs" | "proxy"),
        "credential" => last == "helper",
        "gpg" => last == "program" || last == "defaultkeycommand",
        "protocol" | "alias" | "sequence" => true,
        "url" => true,
        _ => false,
    };
    is && !value.is_empty() && !value.starts_with("git-lfs ")
}

/// The last thing git said, which is why it refused.
fn reason(said: &str) -> String {
    let last = said.trim().lines().last().unwrap_or("").trim();
    let last = ["fatal: ", "error: "].iter().find_map(|w| last.strip_prefix(w)).unwrap_or(last);
    if last.is_empty() { "Git could not do this.".into() } else { without_secret(last) }
}
/// An address without the password it may hold.
fn without_secret(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(i) = rest.find("://") {
        let from = i + 3;
        let end = rest[from..].find(|c: char| c == '/' || c == '\'' || c.is_whitespace()).map_or(rest.len(), |e| from + e);
        out.push_str(&rest[..from]);
        let host = &rest[from..end];
        out.push_str(host.rsplit('@').next().unwrap_or(host));
        rest = &rest[end..]
    }
    out + rest
}

/// Whether git can be given an address: the web, encrypted, or ssh. Never a path nor a transport that
/// names a program to run.
pub fn is_remote(address: &str) -> bool {
    let a = address.trim();
    if a.starts_with('-') || a.contains(char::is_whitespace) || a.contains("::") {
        return false;
    }
    if let Some(r) = a.strip_prefix("https://").or_else(|| a.strip_prefix("ssh://")) {
        return r.split_once('/').is_some_and(|(h, p)| !h.is_empty() && !h.starts_with('-') && !p.is_empty());
    }
    // git@github.com:name/design.git
    let host = a.split_once('@').and_then(|(u, r)| Some((u, r.split_once(':')?)));
    host.is_some_and(|(u, (h, p))| !u.is_empty() && !u.contains(['/', ':']) && !h.is_empty() && !h.starts_with('-') && !h.contains('/') && !p.is_empty())
}
fn is_hash(s: &str) -> bool {
    (7..=64).contains(&s.len()) && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// A version's message with a line for each agent whose changes it holds.
pub fn message(text: &str, agents: &[&str]) -> String {
    let mut names: Vec<String> = vec![];
    for a in agents {
        let n = a.replace(['\r', '\n', ','], " ").trim().to_string();
        if !n.is_empty() && !names.contains(&n) {
            names.push(n)
        }
    }
    let mut out = text.trim_end().to_string();
    if !names.is_empty() {
        out.push('\n')
    }
    for n in names {
        out.push_str(&format!("\n{AGENT}: {n}"))
    }
    out
}

/// How many versions each stretch of a log holds: those in a row by the same hands, none more than half an
/// hour from the next.
pub fn bursts(log: &[Commit]) -> Vec<usize> {
    let same = |a: &Commit, b: &Commit| a.author == b.author && a.at - b.at <= 1800 && a.agents.len() == b.agents.len() && a.agents.iter().all(|x| b.agents.contains(x));
    log.chunk_by(same).map(|c| c.len()).collect()
}

fn read_status(said: &str) -> Repo {
    let mut out = Repo::default();
    let mut all = said.split('\0');
    while let Some(line) = all.next() {
        // The path comes after so many words.
        let after = |n: usize| line.splitn(n + 1, ' ').nth(n).unwrap_or("").to_string();
        let mark = |xy: &str| if xy.contains('D') { Mark::Deleted } else if xy.contains('A') { Mark::New } else { Mark::Changed };
        let two = line.get(2..4).unwrap_or("");
        match line.split(' ').next().unwrap_or("") {
            "#" => match line.split(' ').nth(1).unwrap_or("") {
                "branch.head" if after(2) != "(detached)" => out.branch = after(2),
                "branch.upstream" => out.is_published = true,
                "branch.ab" => {
                    let n = |i: usize| line.split(' ').nth(i).and_then(|w| w[1..].parse().ok()).unwrap_or(0);
                    (out.ahead, out.behind) = (n(2), n(3))
                }
                _ => {}
            },
            "1" => out.files.push((after(8), mark(two))),
            "2" => {
                out.files.push((after(9), if two.contains('D') { Mark::Deleted } else { Mark::Moved }));
                // Then the name it had.
                all.next();
            }
            "?" => out.files.push((after(1), Mark::New)),
            "u" => out.files.push((after(10), Mark::Clash)),
            _ => {}
        }
    }
    out
}
fn read_log(said: &str) -> Vec<Commit> {
    let one = |e: &str| {
        let f: Vec<&str> = e.trim_start_matches('\n').split('\x1f').collect();
        let [hash, author, at, subject, agents] = f[..] else { return None };
        let agents = agents.split(',').map(|a| a.trim().to_string()).filter(|a| !a.is_empty()).collect();
        Some(Commit { hash: hash.into(), author: author.into(), at: at.parse().unwrap_or(0), subject: subject.into(), agents })
    };
    said.split('\x1e').filter_map(one).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn status_is_read() {
        let s = read_status("# branch.oid abc\0# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\x001 .M N... 100644 100644 100644 aa bb pages/a b.html\x002 R. N... 100644 100644 100644 aa bb R90 new.css\0old.css\0u UU N... 1 1 1 1 a b c project.json\0? x.png\x001 .D N... 1 1 1 a b gone.html\0");
        assert_eq!((s.branch.as_str(), s.is_published, s.ahead, s.behind), ("main", true, 2, 1));
        let files: String = s.files.iter().map(|f| format!("{} {};", letter(f.1), f.0)).collect();
        assert_eq!(files, "M pages/a b.html;R new.css;! project.json;N x.png;D gone.html;");
        assert_eq!(read_status("# branch.head (detached)\0").branch, "");
        read_status("# branch.ab\x001\x002 \0u");
    }

    #[test]
    fn a_log_is_read_in_stretches() {
        let log = read_log("h1\x1fAda\x1f5000\x1fThird\x1fClaude\x1e\nh2\x1fAda\x1f4000\x1fSecond\x1fClaude\x1e\nh3\x1fAda\x1f3900\x1fFirst\x1f\x1e\nh4\x1fAda\x1f100\x1fZero\x1f\x1e\n");
        assert_eq!((log.len(), log[1].hash.as_str(), log[0].agents.len(), log[3].at), (4, "h2", 1, 100));
        assert_eq!(bursts(&log), [2, 1, 1]);
        assert_eq!(message("Home\n", &["Claude", "Claude", "a,b"]), "Home\n\nKalka-Agent: Claude\nKalka-Agent: a b");
        assert_eq!(message("Home", &[]), "Home");
    }

    #[test]
    fn only_the_web_and_ssh_are_published_to() {
        for a in ["https://github.com/ada/site.git", "git@github.com:ada/site.git", "ssh://git@host/ada/site.git"] {
            assert!(is_remote(a), "{a}")
        }
        for a in ["", "/tmp/x", "ext::sh -c x", "--upload-pack=x", "file:///x", "http://x.y/z", "a:b", "ssh://-oProxyCommand=x/y", "a@-x:y", "https://", "C:\\a@b:c d"] {
            assert!(!is_remote(a), "{a}")
        }
        assert_eq!(reason("hint: x\nfatal: no 'https://me:secret@host/a.git/' there\n"), "no 'https://host/a.git/' there");
        assert_eq!(reason(" \n"), "Git could not do this.");
    }

    #[test]
    fn settings_that_run_programs_are_known() {
        for (k, v) in [("core.sshCommand", "x"), ("filter.a.b.clean", "x"), ("credential.https://a.b.helper", "x"), ("diff.x.textconv", "x"), ("url.ext::x.insteadof", "https://")] {
            assert!(names_program(k, v), "{k}")
        }
        for (k, v) in [("core.bare", "false"), ("filter.lfs.clean", "git-lfs clean -- %f"), ("remote.origin.url", "x"), ("filter.lfs.required", "true")] {
            assert!(!names_program(k, v), "{k}")
        }
    }
}
