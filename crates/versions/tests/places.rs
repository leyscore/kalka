// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Versions on the disk, and those of a real repository.
use kalka_doc::{Doc, name};
use kalka_files::{Added, Copier, Folder};
use kalka_versions::*;
use std::path::{Path, PathBuf};
use std::process::Command;

fn dir(name: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("kalka-versions-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&p);
    std::fs::create_dir_all(&p).unwrap();
    p
}
fn design() -> (Doc, Added) {
    let mut d = kalka_files::blank();
    let a = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 100.0, 80.0));
    d.set_style(a, "background-image", "url(../assets/images/a.png)");
    (d, Added::from([("assets/images/a.png".to_string(), b"abc"[..].into())]))
}
fn color(d: &mut Doc, v: &str) {
    let a = d.layers(d.pages()[0].body).next().unwrap();
    d.set_style(a, "color", v)
}
fn color_of(d: &Doc) -> String {
    d.style(d.layers(d.pages()[0].body).next().unwrap(), "color").into()
}

#[test]
fn versions_are_kept_on_this_computer() {
    let base = dir("kept");
    let kept = Kept::new(base.join("versions"));
    let (mut d, added) = design();
    let nowhere = Folder::default();
    let keep = |d: &Doc, key: &str, kind, name: &str| kept.keep(key, kind, name, &nowhere, &Copier::default().copy(d), &added).unwrap();
    assert!(kept.of("new").is_empty());
    color(&mut d, "red");
    let first = keep(&d, "new", KeptKind::Auto, "").unwrap();
    // The same again is not kept twice, but takes the name given.
    assert_eq!(keep(&d, "new", KeptKind::Auto, ""), None);
    assert_eq!(keep(&d, "new", KeptKind::Named, " First "), None);
    let all = kept.of("new");
    assert_eq!((all.len(), all[0].name.as_str(), all[0].kind, &all[0].id), (1, "First", KeptKind::Named, &first.id));
    color(&mut d, "blue");
    keep(&d, "new", KeptKind::Before, "").unwrap();
    // It is saved: its versions go with it.
    kept.carry("new", "/designs/a.kalka");
    assert!(kept.of("new").is_empty());
    let all = kept.of("/designs/a.kalka");
    assert_eq!(all.iter().map(|v| v.kind).collect::<Vec<_>>(), [KeptKind::Before, KeptKind::Named]);
    let (old, place) = kept.open("/designs/a.kalka", &first.id).unwrap();
    assert_eq!((color_of(&old).as_str(), place.read("assets/images/a.png").as_deref()), ("red", Some(&b"abc"[..])));
    let c = compare(&d, &old);
    bring(&mut d, &old, &c, None, "Restore");
    assert_eq!(color_of(&d), "red");
    kept.rename("/designs/a.kalka", &all[0].id, "Blue").unwrap();
    kept.forget("/designs/a.kalka", &first.id);
    assert_eq!(kept.of("/designs/a.kalka").iter().map(|v| v.name.as_str()).collect::<Vec<_>>(), ["Blue"]);
    assert!(kept.open("/designs/a.kalka", "../../x").is_err());
    std::fs::remove_dir_all(base).unwrap();
}

fn git_program() -> Option<PathBuf> {
    std::env::split_paths(&std::env::var_os("PATH")?).map(|p| p.join("git")).find(|p| p.is_file())
}
fn raw(at: &Path, args: &[&str]) -> String {
    let out = Command::new("git").arg("-C").arg(at).args(args).output().unwrap();
    assert!(out.status.success(), "{args:?}: {}", String::from_utf8_lossy(&out.stderr));
    String::from_utf8(out.stdout).unwrap()
}

#[test]
fn a_document_has_its_versions_in_git() {
    let Some(program) = git_program() else { return };
    let base = dir("git");
    let at = base.join("design");
    let (mut d, added) = design();
    color(&mut d, "red");
    let nowhere = Folder::default();
    let (mut folder, _) = nowhere.save_as(&Copier::default().copy(&d), &added, &at).unwrap();
    let git = Git::new(&program, &at);
    assert_eq!(git.read(), Ok(None));
    git.begin().unwrap();
    assert!(git.begin().is_err());
    assert!(git.sign("Ada", "nobody").is_err());
    git.sign("Ada", "ada@example.com").unwrap();
    let r = git.read().unwrap().unwrap();
    assert!(r.log.is_empty() && r.files.iter().all(|f| f.1 == Mark::New) && r.files.iter().any(|f| f.0 == "project.json"));
    git.record(&message("First", &["Claude"])).unwrap();
    let main = git.read().unwrap().unwrap().branch;


    let mut save = |d: &Doc| folder = folder.save(&Copier::default().copy(d), &Added::new(), true).unwrap().0;
    git.begin_branch("try it").unwrap_err();
    git.begin_branch("try-it").unwrap();
    color(&mut d, "blue");
    save(&d);
    let r = git.read().unwrap().unwrap();
    assert_eq!((r.branch.as_str(), r.files.len(), r.files[0].1), ("try-it", 1, Mark::Changed));
    git.record("Blue").unwrap();
    git.open_branch(&main).unwrap();
    let (mut here, place) = kalka_files::open(&at).unwrap();
    assert_eq!(color_of(&here), "red");

    // Both change the same line: git gives up, the layers do not.
    let a = here.layers(here.pages()[0].body).next().unwrap();
    here.set_style(a, "opacity", "0.5");
    let place = place.save(&Copier::default().copy(&here), &Added::new(), true).unwrap().0;
    git.record("Faint").unwrap();
    let e = git.merge("try-it").unwrap_err();
    assert!(e.0.contains("both changed pages/"), "{e}");
    assert!(git.read().unwrap().unwrap().files.is_empty());
    let from = git.shared("try-it").unwrap();
    let asked = std::cell::Cell::new(0);
    let open = |v: &str| {
        let has = |_: &str| {
            asked.set(asked.get() + 1);
            true
        };
        git.open(v, &has).unwrap()
    };
    let (old, theirs) = (open(&from), open("try-it"));
    assert!(asked.get() > 0 && old.2.is_empty());
    assert_eq!(git.open(&from, &|_| false).unwrap().2.len(), 1);
    let c = compare_since(&old.0, &here, &theirs.0);
    assert!(c.clashes.is_empty());
    bring(&mut here, &theirs.0, &c, Some(&c.shown()), "Merge");
    assert_eq!((here.style(a, "color"), here.style(a, "opacity")), ("blue", "0.5"));
    place.save(&Copier::default().copy(&here), &Added::new(), true).unwrap();
    git.merged("try-it", "Together").unwrap();
    git.drop_branch("try-it").unwrap();
    let r = git.read().unwrap().unwrap();
    assert_eq!(r.log.iter().map(|c| c.subject.as_str()).collect::<Vec<_>>().len(), 4);
    assert_eq!((r.log[0].subject.as_str(), r.branches.len(), r.files.len()), ("Together", 1, 0));
    assert_eq!(r.log.last().unwrap().agents, ["Claude"]);

    // Back to the first version, as one more change.
    git.put_back(&r.log.last().unwrap().hash).unwrap();
    assert_eq!(color_of(&kalka_files::open(&at).unwrap().0), "red");
    assert!(git.put_back("--all").is_err() && git.open("--all", &|_| false).is_err());

    // Published to another folder of this computer: only by hand, never by Kalka.
    assert!(git.connect("/tmp/x").is_err());
    git.connect("https://me:secret@example.com/a.git").unwrap();
    assert_eq!(git.read().unwrap().unwrap().remote, "https://example.com/a.git");
    raw(&at, &["remote", "set-url", "origin", "ext::sh -c touch% x"]);
    assert!(git.push().is_err() && git.pull().is_err());

    // A repository of a stranger that would run a program is left alone.
    let trap = base.join("trap");
    raw(&at, &["config", "filter.x.clean", &format!("touch {} && cat", trap.display())]);
    std::fs::write(at.join(".gitattributes"), "* filter=x\n").unwrap();
    std::fs::write(at.join(".git/hooks/pre-commit"), format!("#!/bin/sh\ntouch {}\n", trap.display())).unwrap();
    assert!(git.read().unwrap_err().0.contains("filter.x.clean"));
    assert!(git.record("x").is_err() && !trap.exists());
    std::fs::remove_dir_all(base).unwrap();
}

#[test]
fn a_file_has_its_versions_beside_other_files() {
    let Some(program) = git_program() else { return };
    let base = dir("file");
    let at = base.join("a design.kalka");
    let (mut d, added) = design();
    color(&mut d, "red");
    let (folder, _) = Folder::default().save_as(&Copier::default().copy(&d), &added, &at).unwrap();
    std::fs::write(base.join("code.js"), "1").unwrap();
    let git = Git::new(&program, &at);
    git.begin().unwrap();
    git.sign("Ada", "ada@example.com").unwrap();
    raw(&base, &["add", "code.js"]);
    // A hook of the repository does not run.
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let hook = base.join(".git/hooks/pre-commit");
        std::fs::create_dir_all(hook.parent().unwrap()).unwrap();
        std::fs::write(&hook, "#!/bin/sh\nexit 1\n").unwrap();
        std::fs::set_permissions(&hook, std::fs::Permissions::from_mode(0o755)).unwrap();
    }
    git.record("First").unwrap();
    assert_eq!(raw(&base, &["show", "--name-only", "--format=", "HEAD"]).trim(), "a design.kalka");
    assert!(raw(&base, &["status", "--porcelain"]).contains("A  code.js"));
    color(&mut d, "blue");
    folder.save(&Copier::default().copy(&d), &Added::new(), true).unwrap();
    let r = git.read().unwrap().unwrap();
    assert_eq!(r.files, [("a design.kalka".to_string(), Mark::Changed)]);
    let (old, _, files) = git.open(&r.log[0].hash, &|_| false).unwrap();
    assert_eq!((color_of(&old).as_str(), files.len()), ("red", 1));
    assert_eq!(old.attr(old.layers(old.pages()[0].body).next().unwrap(), name::KALKA_NAME), "Home");
    std::fs::remove_dir_all(base).unwrap();
}
