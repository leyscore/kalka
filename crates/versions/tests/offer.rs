// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Files offered as a pull request, to a repository in another folder of this computer.
use kalka_versions::Git;
use std::path::{Path, PathBuf};
use std::process::Command;

fn raw(at: &Path, args: &[&str]) -> String {
    let out = Command::new("git").arg("-C").arg(at).args(args).output().unwrap();
    assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap()
}

#[test]
fn files_go_on_a_branch_of_their_own() {
    let Some(program) = std::env::split_paths(&std::env::var_os("PATH").unwrap()).map(|p| p.join("git")).find(|p| p.is_file()) else { return };
    let base: PathBuf = std::env::temp_dir().join(format!("kalka-offer-{}", std::process::id()));
    let (host, repo) = (base.join("host.git"), base.join("repo"));
    let at = repo.join("de\"sign é");
    std::fs::create_dir_all(&at).unwrap();
    std::fs::create_dir_all(&host).unwrap();
    raw(&host, &["init", "--bare"]);
    raw(&repo, &["init"]);
    // The computer's own settings say where that address is: Kalka gives git no path.
    let own = base.join("own");
    std::fs::write(&own, format!("[url \"{}\"]\n  insteadOf = https://example.com/site.git\n[user]\n  name = Ada\n  email = ada@example.com\n", host.display())).unwrap();
    // SAFETY: this program has one test.
    unsafe { std::env::set_var("GIT_CONFIG_GLOBAL", &own) };
    let git = Git::new(program, &at);
    let files = |s: &str| vec![("README.md".to_string(), s.as_bytes().to_vec()), ("screens/a \"b\".html".into(), b"<p>\n".to_vec()), ("screens/x.png".into(), vec![0, 1, 2, 255])];
    assert!(git.offer("handoff", &files("one\n"), "Handoff").unwrap_err().0.contains("first version"));
    std::fs::create_dir_all(at.join("handoff")).unwrap();
    std::fs::write(at.join("handoff/README.md"), "zero\n").unwrap();
    std::fs::write(at.join("handoff/old.md"), "old\n").unwrap();
    raw(&repo, &["add", "."]);
    raw(&repo, &["commit", "-m", "Design"]);
    // Work that is not recorded: some staged, some not.
    std::fs::write(at.join("staged"), "s").unwrap();
    raw(&repo, &["add", "."]);
    std::fs::write(at.join("handoff/README.md"), "mine\n").unwrap();
    let state = || (raw(&repo, &["status", "--porcelain"]), raw(&repo, &["branch"]), raw(&repo, &["rev-parse", "HEAD"]));
    let was = state();

    raw(&repo, &["remote", "add", "origin", "https://example.com/site.git"]);
    let o = git.offer("handoff", &files("one\ntwo\n"), "Handoff: Home\n").unwrap();
    assert_eq!((o.files, o.added, o.removed, o.remote.as_str()), (4, 3, 2, "https://example.com/site.git"));
    assert!(o.branch.starts_with("handoff-20") && raw(&host, &["branch"]).is_empty());
    git.send(&o).unwrap();
    assert_eq!(state(), was);
    let there = raw(&host, &["-c", "core.quotePath=false", "ls-tree", "-r", "-z", "--name-only", &o.branch]);
    assert_eq!(there.split_terminator('\0').collect::<Vec<_>>(), ["de\"sign é/handoff/README.md", "de\"sign é/handoff/screens/a \"b\".html", "de\"sign é/handoff/screens/x.png"]);
    assert_eq!(raw(&host, &["log", "--format=%an %s", &o.branch]), "Ada Handoff: Home\nAda Design\n");
    assert!(raw(&repo, &["for-each-ref", "refs/kalka"]).is_empty());

    // The next one the same day has another name; one that is given up leaves nothing.
    let next = git.offer("handoff", &files("one\n"), "Handoff").unwrap();
    assert_eq!(next.branch, format!("{}-2", o.branch));
    git.withdraw();
    assert!(raw(&repo, &["for-each-ref", "refs/kalka"]).is_empty());
    std::fs::remove_dir_all(base).unwrap()
}
