// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Files offered to a repository as a pull request: a version of their own, published under a branch of its
//! own. The person's branch, their files and what they staged stay as they are.
use crate::git::{Git, GitError, is_remote};
use std::fmt::Write;
use std::time::Duration;

/// What is ready to be sent.
#[derive(Clone, PartialEq, Debug)]
pub struct Offer {
    pub branch: String,
    version: String,
    pub files: usize,
    pub added: usize,
    pub removed: usize,
    /// The address it goes to, without any password.
    pub remote: String,
}
type Out<T> = Result<T, GitError>;

/// Where git keeps the version until it is sent, so that it is on no list of branches.
const KEPT: &str = "refs/kalka/offer";

impl Git {
    /// Makes the version, from the last one here: `folder`, beside the document, then holds these files and no
    /// others. Nothing leaves this computer.
    pub fn offer(&self, folder: &str, files: &[(String, Vec<u8>)], message: &str) -> Out<Offer> {
        let from = self.run(&["rev-parse", "--verify", "--quiet", "HEAD"]).map_err(|e| match &*e.0 {
            "Git could not do this." => GitError("Record a first version of this design, then try again.".into()),
            _ => e,
        })?;
        let from = from.trim();
        let (name, mail) = (self.setting("user.name"), self.setting("user.email"));
        if name.is_empty() || mail.is_empty() {
            return Err(GitError("Say who signs the versions.".into()));
        }
        let at = format!("{}{folder}", self.raw(&["rev-parse", "--show-prefix"])?.trim_end_matches('\n'));
        let sign = |s: &str| s.replace(['<', '>', '\n'], " ");
        let mut all = format!("feature done\nreset {KEPT}\n\ncommit {KEPT}\ncommitter {} <{}> now\ndata {}\n{message}\nfrom {from}\nD {}\n", sign(&name), sign(&mail), message.len(), quoted(&at)).into_bytes();
        for (path, bytes) in files {
            all.extend(format!("M 100644 inline {}\ndata {}\n", quoted(&format!("{at}/{path}")), bytes.len()).into_bytes());
            all.extend(bytes);
            all.push(b'\n')
        }
        all.extend(b"done\n");
        self.bytes(&["fast-import", "--quiet", "--force", "--date-format=now"], all, Duration::from_secs(120))?;
        let made = self.raw(&["log", "-1", "--no-show-signature", "--format=%H %cs", KEPT])?;
        let (version, day) = made.trim().split_once(' ').unwrap_or_default();
        let changed = self.raw(&["diff", "--numstat", "-z", "--no-renames", "--no-ext-diff", "--no-textconv", from, version])?;
        let mut out = Offer { branch: String::new(), version: version.into(), files: 0, added: 0, removed: 0, remote: self.remote() };
        for line in changed.split('\0').filter(|l| !l.is_empty()) {
            // A picture has no lines: `-`.
            let mut n = line.split('\t').map(|w| w.parse().unwrap_or(0));
            out.files += 1;
            out.added += n.next().unwrap_or(0);
            out.removed += n.next().unwrap_or(0)
        }
        let taken = self.raw(&["for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads", "refs/remotes/origin"])?;
        let is_free = |b: &String| !taken.lines().any(|t| t.strip_prefix("origin/").unwrap_or(t) == b);
        out.branch = (1..).map(|n| if n == 1 { format!("handoff-{day}") } else { format!("handoff-{day}-{n}") }).find(is_free).unwrap_or_default();
        Ok(out)
    }
    /// Publishes it. It waits for the web.
    pub fn send(&self, o: &Offer) -> Out<()> {
        self.web(&["push", "--no-follow-tags", "origin", &format!("{}:refs/heads/{}", o.version, o.branch)])?;
        self.withdraw();
        Ok(())
    }
    /// It is sent, or no longer wanted.
    pub fn withdraw(&self) {
        let _ = self.run(&["update-ref", "-d", KEPT]);
    }
}
/// A path as `fast-import` reads it, whatever is in it.
fn quoted(path: &str) -> String {
    let mut out = String::from("\"");
    for c in path.chars() {
        match c {
            '"' | '\\' => out.extend(['\\', c]),
            '\n' => out.push_str("\\n"),
            c => out.push(c),
        }
    }
    out + "\""
}

/// The page where a host opens a pull request from a branch. `None` for a host whose page is not known.
pub fn pull_request(remote: &str, branch: &str) -> Option<String> {
    if !is_remote(remote) {
        return None;
    }
    let r = remote.trim();
    let (host, path) = match r.split_once("://") {
        Some((_, r)) => r.split_once('/')?,
        None => r.split_once(':')?,
    };
    // Without who signs in, nor the port of ssh.
    let host = host.rsplit('@').next()?;
    let host = host.split(':').next()?.to_ascii_lowercase();
    let path = path.trim_matches('/');
    let path = word(path.strip_suffix(".git").unwrap_or(path), true);
    let b = word(branch, false);
    match &*host {
        "github.com" => Some(format!("https://github.com/{path}/compare/{b}?expand=1")),
        "bitbucket.org" => Some(format!("https://bitbucket.org/{path}/pull-requests/new?source={b}")),
        h if h.starts_with("gitlab.") => Some(format!("https://{h}/{path}/-/merge_requests/new?merge_request%5Bsource_branch%5D={b}")),
        _ => None,
    }
}
fn word(s: &str, path: bool) -> String {
    let mut out = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-._~".contains(&b) || path && b == b'/' {
            out.push(b.into())
        } else {
            let _ = write!(out, "%{b:02X}");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_host_has_its_page() {
        let at = |r| pull_request(r, "handoff-1");
        for r in ["https://github.com/ada/site.git", "git@github.com:ada/site.git", "ssh://git@github.com:22/ada/site"] {
            assert_eq!(at(r).as_deref(), Some("https://github.com/ada/site/compare/handoff-1?expand=1"), "{r}")
        }
        assert_eq!(at("https://me:secret@gitlab.acme.dev/a/b/site.git").as_deref(), Some("https://gitlab.acme.dev/a/b/site/-/merge_requests/new?merge_request%5Bsource_branch%5D=handoff-1"));
        assert_eq!(at("https://bitbucket.org/ada/si\"te").as_deref(), Some("https://bitbucket.org/ada/si%22te/pull-requests/new?source=handoff-1"));
        assert_eq!((at("https://code.acme.dev/ada/site"), at("/tmp/site")), (None, None));
    }
}
