// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! With a pretend GitHub that holds a real git repository (`github/hub.mjs`): it takes `node` and `git`, and
//! `KALKA_GITHUB=1`, without which nothing is tried. With `GITHUB_API`, each question is held against what GitHub says
//! of itself. The first trial also takes `KALKA_REACT`, for a site that is really drawn.
mod code;
use code::*;
use kalka_net::{Ask, Net};
use kalka_sites::Trouble;
use kalka_sites::code::Project;
use kalka_sites::github::*;
use kalka_sites::model::*;
use serde_json::{Value as Json, json};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};

struct Hub {
    child: Child,
    address: String,
    at: PathBuf,
}
impl Drop for Hub {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_dir_all(&self.at);
    }
}
impl Hub {
    fn new(name: &str, site: Option<&Path>) -> Option<Hub> {
        std::env::var_os("KALKA_GITHUB")?;
        let at = std::env::temp_dir().join(format!("kalka-github-{name}-{}", std::process::id()));
        let from = at.join("from");
        match site {
            Some(s) => {
                copy(s, &from);
                // What the project keeps out of git stays out.
                let _ = std::fs::remove_file(from.join("node_modules"));
            }
            None => {
                for (n, t) in [("src/App.tsx", "export default () => (\n  <main>\n    <h1>Hello</h1>\n    <p>One</p>\n    <p>Two</p>\n    <p>Three</p>\n  </main>\n)\n"), ("README.md", "# A site\n"), (".gitattributes", "secret.md export-ignore\n"), ("secret.md", "Left out of the archive.\n")] {
                    std::fs::create_dir_all(from.join(n).parent().unwrap()).unwrap();
                    std::fs::write(from.join(n), t).unwrap()
                }
                std::fs::write(from.join("dot.png"), PNG).unwrap();
                #[cfg(unix)]
                std::os::unix::fs::symlink("/etc/passwd", from.join("link")).unwrap();
            }
        }
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/github/hub.mjs");
        let mut child = Command::new(node()).arg(script).arg(&from).arg(at.join("repo.git")).stdout(Stdio::piped()).spawn().unwrap();
        let mut port = String::new();
        BufReader::new(child.stdout.take().unwrap()).read_line(&mut port).unwrap();
        Some(Hub { child, address: format!("http://127.0.0.1:{}", port.trim()), at })
    }
    fn open(&self) -> Result<Shared, Trouble> {
        Shared::open(Github::at(&Net::new(), &self.address, "token"), "acme/site", "main", &self.at.join("mine"))
    }
    fn pretend(&self, what: &str, with: Json) -> Json {
        Net::new().send(Ask::post(format!("{}/pretend/{what}", self.address)).json(&with)).unwrap().good().unwrap().json(1 << 24).unwrap()
    }
    fn there(&self, branch: &str, file: &str) -> Option<String> {
        self.pretend("file", json!({ "branch": branch, "file": file }))["text"].as_str().map(String::from)
    }
    fn branches(&self) -> Vec<String> {
        self.pretend("state", json!({}))["branches"].as_array().unwrap().iter().map(|b| b.as_str().unwrap().into()).collect()
    }
    fn commit(&self, branch: &str, files: Json) {
        self.pretend("commit", json!({ "branch": branch, "files": files }));
    }
}
const APP: &str = "src/App.tsx";
fn change(p: &Shared, from: &str, to: &str) -> Vec<String> {
    let at = p.folder().join(APP);
    let t = std::fs::read_to_string(&at).unwrap();
    assert!(t.contains(from), "{t}");
    std::fs::write(at, t.replace(from, to)).unwrap();
    vec![APP.into()]
}
fn here(p: &Shared, file: &str) -> String {
    std::fs::read_to_string(p.folder().join(file)).unwrap()
}

#[test]
fn a_real_site_is_changed_proposed_accepted_and_undone() {
    let sites = std::env::var("KALKA_REACT").unwrap_or_default();
    let Some(site) = sites.split(',').find(|s| !s.is_empty()).map(Path::new) else { return };
    let Some(hub) = Hub::new("real", Some(site)) else { return };
    let mut p = hub.open().unwrap();
    let mut code = Project::new(&Net::new(), &p.folder(), &p.room(), &node()).unwrap();
    code.looks(browser());
    // It has not what it is made with yet.
    assert_eq!(refused(code.open(None)), "install");
    if std::env::var_os("KALKA_INSTALL").is_some() {
        code.install().unwrap()
    } else {
        #[cfg(unix)]
        std::os::unix::fs::symlink(site.join("node_modules").canonicalize().unwrap(), p.folder().join("node_modules")).unwrap()
    }
    let page = code.open(None).unwrap();
    let (price, _) = origin(&page, "€29");
    let file = match &price {
        Origin::Field { item, .. } => item.trim_start_matches("file:").to_string(),
        o => panic!("{o:?}"),
    };
    let first = hub.there("main", &file).unwrap();
    for s in code.send(&page, &[edit(&price, What::Words("€31".into()))]).unwrap() {
        s.done.unwrap();
    }
    let c = code.changes(false).unwrap().remove(0);
    code.publish(&c.id, false).unwrap();
    let files = code.written().unwrap();
    assert_eq!(files, std::slice::from_ref(&file));
    let o = p.propose("New price", "From Kalka", &files).unwrap().unwrap();
    println!("{o:?}");
    assert_eq!((o.stage, o.branch.as_str()), (Stage::Open, "kalka/new-price"));
    assert_eq!(hub.there("main", &file).as_deref(), Some(first.as_str()));
    // That file and no other, whatever the tool wrote beside.
    assert_eq!(hub.pretend("log", json!({ "from": "main", "branch": o.branch }))["changed"], json!([file]));
    assert!(p.waits().unwrap().is_empty());
    let o = p.accept().unwrap();
    assert_eq!(o.stage, Stage::Accepted);
    assert!(hub.there("main", &file).unwrap().contains("€31"));
    assert_eq!(hub.branches(), ["main"]);
    // Undone after that: it is a change like another, and the site is as it was, to the letter.
    code.undo(&c.id, false).unwrap();
    let files = code.written().unwrap();
    assert!(files.is_empty());
    let o = p.propose("The old price", "", std::slice::from_ref(&file)).unwrap().unwrap();
    assert_eq!((o.stage, o.number), (Stage::Open, 2));
    p.accept().unwrap();
    assert_eq!(hub.there("main", &file), Some(first));
}
/// The same with the real GitHub and a project of a real account, made for this. `KALKA_HUB` is where GitHub is asked,
/// `KALKA_HUB_KEY` the key, `KALKA_HUB_REPO` the project, `KALKA_HUB_SITE` a copy of it with what it is made with, and
/// `KALKA_HUB_WORDS` some words of its first page. It leaves the project as it was; `KALKA_HUB_ACCEPT` goes all the way
/// to the branch of the site, and back.
#[test]
fn a_project_of_a_real_account_is_changed_and_left_as_it_was() {
    let get = |n: &str| std::env::var(format!("KALKA_HUB{n}")).unwrap_or_default();
    if get("").is_empty() {
        return;
    }
    let at = std::env::temp_dir().join(format!("kalka-github-account-{}", std::process::id()));
    let hub = || Github::at(&Net::new(), &get(""), &get("_KEY"));
    let mut p = Shared::open(hub(), &get("_REPO"), "main", &at).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(Path::new(&get("_SITE")).join("node_modules").canonicalize().unwrap(), p.folder().join("node_modules")).unwrap();
    let mut code = Project::new(&Net::new(), &p.folder(), &p.room(), &node()).unwrap();
    code.looks(browser());
    let page = code.open(None).unwrap();
    let (words, _) = origin(&page, &get("_WORDS"));
    let all = |p: &Shared| {
        let mut out = std::collections::BTreeMap::new();
        let mut next = vec![p.folder()];
        while let Some(d) = next.pop() {
            for e in std::fs::read_dir(d).unwrap().map(|e| e.unwrap()).filter(|e| e.file_name() != "node_modules") {
                if e.file_type().unwrap().is_dir() { next.push(e.path()) } else { out.insert(e.path(), std::fs::read(e.path()).unwrap()); }
            }
        }
        out
    };
    let first = all(&p);
    let write = |code: &mut Project, p: &mut Shared| {
        for s in code.send(&page, &[edit(&words, What::Words("Written in Kalka".into()))]).unwrap() {
            s.done.unwrap();
        }
        let c = code.changes(false).unwrap().remove(0);
        code.publish(&c.id, false).unwrap();
        let files = code.written().unwrap();
        let o = p.propose("Kalka trial", "One line changed in Kalka, to try it. Nothing to do here.", &files).unwrap().unwrap();
        println!("{o:?} {files:?}");
        assert_eq!(o.stage, Stage::Open);
        assert!(p.waits().unwrap().is_empty());
        (c.id, files)
    };
    let (c, files) = write(&mut code, &mut p);
    // Closed in between: it goes on where it was.
    drop(p);
    let mut p = Shared::open(hub(), &get("_REPO"), "main", &at).unwrap();
    code.undo(&c, false).unwrap();
    assert_eq!(p.propose("Back", "", &files).unwrap(), None);
    assert_eq!(p.offer().unwrap().stage, Stage::Closed);
    assert_eq!(all(&p), first);
    if !get("_ACCEPT").is_empty() {
        let (c, files) = write(&mut code, &mut p);
        assert_eq!(p.accept().unwrap().stage, Stage::Accepted);
        code.undo(&c, false).unwrap();
        p.propose("Kalka trial, undone", "", &files).unwrap().unwrap();
        assert_eq!(p.accept().unwrap().stage, Stage::Accepted);
        assert_eq!(all(&p), first);
    }
    drop(code);
    let _ = std::fs::remove_dir_all(at);
}
#[test]
fn what_is_undone_before_it_is_accepted_leaves_nothing() {
    let Some(hub) = Hub::new("undone", None) else { return };
    let mut p = hub.open().unwrap();
    // All came, even what the archive leaves out; but no link out of the folder.
    assert_eq!(here(&p, "secret.md"), "Left out of the archive.\n");
    assert_eq!(std::fs::read(p.folder().join("dot.png")).unwrap(), PNG);
    assert!(std::fs::symlink_metadata(p.folder().join("link")).is_err());
    assert_eq!(p.propose("Nothing", "", &[]).unwrap(), None);
    let files = change(&p, "Hello", "Welcome");
    // A key someone left there is nobody's business.
    std::fs::write(p.folder().join(".env"), "KEY=1").unwrap();
    std::fs::write(p.folder().join("new.png"), PNG).unwrap();
    let mut all = files.clone();
    all.push("new.png".into());
    let o = p.propose("Welcome", "", &all).unwrap().unwrap();
    assert_eq!(hub.pretend("log", json!({ "from": "main", "branch": o.branch }))["changed"], json!(["new.png", APP]));
    // More of it: the same pull request goes on.
    change(&p, "One", "First");
    assert_eq!(p.waits().unwrap(), [APP]);
    let again = p.propose("First", "", &files).unwrap().unwrap();
    assert_eq!((again.number, hub.pretend("log", json!({ "from": "main", "branch": o.branch }))["log"].as_array().unwrap().len()), (o.number, 3));
    // Asked twice, it does nothing more.
    p.propose("First", "", &files).unwrap();
    assert_eq!(hub.pretend("log", json!({ "from": "main", "branch": o.branch }))["log"].as_array().unwrap().len(), 3);
    // One of the two is taken back, then all.
    std::fs::remove_file(p.folder().join("new.png")).unwrap();
    p.propose("No picture", "", &[]).unwrap().unwrap();
    assert_eq!(hub.there(&o.branch, "new.png"), None);
    change(&p, "Welcome", "Hello");
    change(&p, "First", "One");
    assert_eq!(p.propose("Back", "", &files).unwrap(), None);
    assert_eq!(hub.branches(), ["main"]);
    assert_eq!((p.offer().unwrap().stage, hub.pretend("state", json!({}))["pulls"][0]["state"].as_str()), (Stage::Closed, Some("closed")));
    println!("{}", hub.pretend("fsck", json!({}))["said"]);
}
#[test]
fn what_others_do_meanwhile_is_kept() {
    let Some(hub) = Hub::new("others", None) else { return };
    let mut p = hub.open().unwrap();
    let app = hub.there("main", APP).unwrap();
    let files = change(&p, "Hello", "Welcome");
    // On the branch of the site: elsewhere in the same file, and in others.
    hub.commit("main", json!({ APP: app.replace("Three", "Four"), "new.md": "New\n", "README.md": null }));
    let o = p.propose("Welcome", "", &files).unwrap().unwrap();
    assert!(here(&p, APP).contains("Welcome") && here(&p, APP).contains("Four") && here(&p, "new.md") == "New\n");
    assert!(!p.folder().join("README.md").exists());
    assert_eq!(hub.pretend("log", json!({ "from": "main", "branch": o.branch }))["changed"], json!([APP]));
    // Again once it is proposed: ours takes it in.
    hub.commit("main", json!({ "new.md": "Newer\n" }));
    p.propose("Welcome", "", &files).unwrap().unwrap();
    assert_eq!(hub.there(&o.branch, "new.md").as_deref(), Some("Newer\n"));
    // Someone goes on from our branch: a word there, and a file of theirs.
    let theirs = hub.there(&o.branch, APP).unwrap();
    hub.commit(&o.branch, json!({ APP: theirs.replace("One", "Un"), "theirs.md": "Theirs\n" }));
    change(&p, "Four", "Five");
    p.propose("Five", "", &files).unwrap().unwrap();
    let t = hub.there(&o.branch, APP).unwrap();
    assert!(t.contains("Un<") && t.contains("Five") && t.contains("Welcome"), "{t}");
    assert_eq!(hub.there(&o.branch, "theirs.md").as_deref(), Some("Theirs\n"));
    // The same words: nothing is written, one is asked.
    hub.commit("main", json!({ APP: app.replace("Three", "Six") }));
    let (mine, was) = (here(&p, APP), hub.there(&o.branch, APP));
    assert_eq!(refused(p.propose("Five", "", &files)), "conflict");
    assert_eq!((here(&p, APP), hub.there(&o.branch, APP)), (mine, was));
    p.bring(true).unwrap();
    p.propose("Five", "", &files).unwrap().unwrap();
    hub.pretend("slow", json!({ "times": 2 }));
    p.accept().unwrap();
    let t = hub.there("main", APP).unwrap();
    assert!(t.contains("Five") && t.contains("Welcome") && t == here(&p, APP), "{t}");
}
#[test]
fn others_accept_it_or_refuse_it() {
    let Some(hub) = Hub::new("answers", None) else { return };
    for how in ["squash", "merge"] {
        let mut p = hub.open().unwrap();
        let files = change(&p, "<h1>", "<h1 id=\"a\">");
        let o = p.propose("A name", "", &files).unwrap().unwrap();
        hub.pretend("merge", json!({ "number": o.number, "how": how }));
        // Their branch is still there: the next one takes another name.
        p.bring(false).unwrap();
        assert_eq!(p.offer().unwrap().stage, Stage::Accepted);
        assert!(p.waits().unwrap().is_empty());
        let files = change(&p, "<h1 id=\"a\">", "<h1>");
        let o = p.propose("A name", "", &files).unwrap().unwrap();
        assert!(o.branch.starts_with("kalka/a-name-"), "{o:?}");
        hub.pretend("merge", json!({ "number": o.number, "how": how }));
        p.bring(false).unwrap();
    }
    let mut p = hub.open().unwrap();
    let files = change(&p, "Two", "Deux");
    let o = p.propose("French", "", &files).unwrap().unwrap();
    hub.pretend("close", json!({ "number": o.number }));
    p.bring(false).unwrap();
    assert_eq!(p.offer().unwrap().stage, Stage::Closed);
    // What was done here is not lost, and can be proposed again.
    assert!(here(&p, APP).contains("Deux"));
    let again = p.propose("French", "", &files).unwrap().unwrap();
    assert_ne!(again.number, o.number);
    // A project that asks for more says so.
    hub.pretend("refuse", json!({ "why": "At least 1 approving review is required." }));
    match p.accept() {
        Err(Trouble::Refused(c, why)) => assert!(c == "checks" && why.contains("review"), "{c} {why}"),
        r => panic!("{r:?}"),
    }
    hub.pretend("refuse", json!({ "why": null }));
    p.accept().unwrap();
}
#[test]
fn each_step_can_be_cut() {
    let Some(hub) = Hub::new("cut", None) else { return };
    let mut p = hub.open().unwrap();
    let mut n = 0;
    // The first time there are five writings: the file, the folder, the commit, the branch, the request. Then four.
    for (step, after) in (1..=5).flat_map(|s| [(s, false), (s, true)]) {
        n += 1;
        let files = change(&p, "<main", &format!("<main id=\"n{n}\""));
        hub.pretend("cut", json!({ "at": step, "after": after }));
        let r = p.propose(&format!("Step {n}"), "", &files);
        assert!(matches!(r, Err(Trouble::Net(_))), "{step} {after}: {r:?}");
        // The app was closed on that.
        p = hub.open().unwrap();
        p.bring(false).unwrap();
        let o = p.propose(&format!("Step {n}"), "", &files).unwrap().unwrap();
        assert_eq!(hub.there(&o.branch, APP).unwrap(), here(&p, APP));
        let v = hub.pretend("state", json!({}));
        assert_eq!(v["pulls"].as_array().unwrap().iter().filter(|p| p["state"] == "open").count(), 1, "{step} {after}: {v:#}");
        assert_eq!(hub.branches().len(), 2, "{step} {after}");
        p.accept().unwrap();
        change(&p, &format!("<main id=\"n{n}\""), "<main");
        p.propose("Back", "", &files).unwrap();
        p.accept().unwrap();
        assert_eq!(hub.branches(), ["main"], "{step} {after}")
    }
    println!("{}", hub.pretend("fsck", json!({}))["said"]);
}
#[test]
fn what_is_not_allowed_is_said() {
    let Some(hub) = Hub::new("rights", None) else { return };
    let all = Github::at(&Net::new(), &hub.address, "token").repos().unwrap();
    assert_eq!((all.len(), all[0].name.as_str(), all[0].writes, all[0].branch.as_str()), (1, "acme/site", true, "main"));
    assert!(matches!(Github::at(&Net::new(), &hub.address, "old").repos(), Err(Trouble::Over)));
    let mut p = hub.open().unwrap();
    let files = change(&p, "Hello", "Welcome");
    hub.pretend("rights", json!({ "writes": false }));
    assert_eq!(refused(p.propose("Welcome", "", &files)), "rights");
    hub.pretend("rights", json!({ "writes": true }));
    hub.pretend("tired", json!({ "tired": true }));
    assert_eq!(refused(p.propose("Welcome", "", &files)), "busy");
    hub.pretend("tired", json!({ "tired": false }));
    // The project has another name since: it is still found.
    hub.pretend("rename", json!({}));
    p.propose("Welcome", "", &files).unwrap().unwrap();
    assert_eq!(refused(Shared::open(Github::at(&Net::new(), &hub.address, "token"), "acme/site", "other", &hub.at.join("other")).map(|_| ())), "gone");
    assert_eq!(refused(Shared::open(Github::at(&Net::new(), &hub.address, "token"), "acme/site", "other", &hub.at.join("mine")).map(|_| ())), "book");
}
#[test]
fn one_signs_in_with_a_code() {
    let Some(hub) = Hub::new("code", None) else { return };
    let mut shown = String::new();
    let pass = kalka_net::sign_in_by_code(&Net::new(), &hub.address, "Iv1.pretend", |code, page| shown = format!("{code} {page}")).unwrap();
    assert_eq!(shown, "WDJB-MJHT https://github.com/login/device");
    // It lasts a second: it is renewed without any secret of the app.
    assert!(pass.is_late());
    let pass = kalka_net::Pass::read(&pass.written()).unwrap().renewed(&Net::new()).unwrap();
    assert_eq!(Github::at(&Net::new(), &hub.address, &pass.token).repos().unwrap().len(), 1);
    assert!(matches!(kalka_net::sign_in_by_code(&Net::new(), &hub.address, "other", |_, _| {}), Err(kalka_net::Refusal::Stranger)));
}
