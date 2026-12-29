// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! With the real tools of React. `KALKA_REACT` holds the folders `react/make.sh` makes, with a comma between them: the
//! same site for TanStack Start, for Next and for a browser alone. Each trial works on a copy. Without it, nothing is
//! tried.
mod code;
use code::*;
use kalka_net::Net;
use kalka_sites::code::Project;
use kalka_sites::model::*;
use kalka_sites::Trouble;
use std::path::Path;
use std::time::Instant;

/// One for each tool, and where its code is.
fn trials(name: &str) -> Vec<(Trial, &'static str)> {
    let all = std::env::var("KALKA_REACT").unwrap_or_default();
    let one = |(i, p): (usize, &str)| {
        let p = Path::new(p);
        println!("== {name}: {}", p.display());
        let t = Trial::of(&format!("{name}{i}"), p).unwrap();
        let src = ["src/", "client/src/", ""].into_iter().find(|s| t.folder().join(s).join("components").is_dir()).unwrap();
        (t, src)
    };
    all.split(',').filter(|p| !p.is_empty()).enumerate().map(one).collect()
}
/// Some write JavaScript, and others TypeScript.
fn named(t: &Trial, src: &str, name: &str) -> String {
    ["ts", "tsx", "js", "jsx"].iter().map(|e| format!("{src}{name}.{e}")).find(|n| t.folder().join(n).is_file()).unwrap()
}
fn color(c: &str) -> Vec<(String, String)> {
    vec![("color".into(), c.into())]
}
fn look(style: Vec<(String, String)>, size: Size, state: State, reach: Reach) -> What {
    What::Style { style, size, state, reach }
}

#[test]
fn a_page_is_opened_changed_sent_published_and_undone() {
    for (mut t, src) in trials("whole") {
        let before = t.all();
        println!("{}", t.site.site().unwrap().tool);
        let start = Instant::now();
        let p = t.site.open(None).unwrap();
        println!("opened in {:?}", start.elapsed());
        // The title is given by the page to a component; a price is in a list, in a file apart.
        let (title, whole) = origin(&p, "Your work, safe in harbor");
        let (price, _) = origin(&p, "€29");
        let (story, _) = origin(&p, "Read our story");
        let (card, _) = origin(&p, "Why people stay");
        println!("{title:?} {price:?} {story:?}");
        assert_eq!(price, Origin::Field { item: format!("file:{}", named(&t, src, "lib/plans")), field: "plans.1.price".into() });
        let edits = [
            edit(&title, What::Words("Safe & \"sound\"".into())),
            edit(&whole, look(color("rgb(1, 2, 3)"), Size::Phone, State::Always, Reach::Here)),
            edit(&price, What::Words("€31".into())),
            edit(&story, What::Link("https://example.org/?a=1&b=2".into())),
            edit(&story, look(color("rgb(4, 5, 6)"), Size::All, State::Hover, Reach::Here)),
            edit(&card, What::Words("Why <em>they</em> stay".into())),
        ];
        let planned = t.site.plan(&p, &edits);
        assert!(planned.iter().all(Result::is_ok), "{planned:#?}");
        let start = Instant::now();
        let p = t.send(&p, &edits);
        println!("sent in {:?}", start.elapsed());
        let h = html(&p);
        for w in ["Safe &amp; ", "sound", "max-md:text-[rgb(1,_2,_3)]", ">€31<", "example.org/?a=1&amp;b=2", "hover:text-[rgb(4,_5,_6)]", "<em", "they</em>"] {
            assert!(h.contains(w), "{w}: {}", body(h))
        }
        assert!(!h.contains("€29") && !h.contains("data-kalka-at") && !h.contains("data-kalka-by"));
        // The rules of what was just written are there too.
        assert!(h.contains("max-md\\:text-") && h.contains("hover\\:text-"));
        assert_eq!(t.all(), before);
        t.publish();
        assert!(t.real(&named(&t, src, "lib/plans")).contains("price: \"€31\""));
        println!("{}", t.real(&named(&t, src, "components/site/hero")));
        // One opens the project anew: it is the same.
        assert!(html(&t.again(&p)).contains("€31"));
        t.undo();
        assert_eq!(t.all(), before);
        assert!(html(&t.again(&p)).contains("Your work, safe in harbor"))
    }
}
#[test]
fn nothing_someone_else_wrote_is_lost() {
    for (mut t, src) in trials("others") {
        let file = named(&t, src, "lib/plans");
        let p = t.site.open(None).unwrap();
        let (price, _) = origin(&p, "€29");
        let mine = [edit(&price, What::Words("€31".into()))];
        let first = t.real(&file);
        // Between the reading and the sending.
        t.write(&file, &first.replace("One site", "Two sites"));
        assert_eq!(refused(t.site.send(&p, &mine)), "version");
        let p = t.again(&p);
        assert!(html(&p).contains("Two sites"));
        let p = t.send(&p, &mine);
        // Between the sending and the publishing: both are kept.
        let theirs = t.real(&file).replace("Two sites", "Three sites");
        t.write(&file, &theirs);
        let p = t.again(&p);
        assert!(html(&p).contains("Three sites") && html(&p).contains("€31"));
        t.publish();
        assert!(t.real(&file).contains("Three sites") && t.real(&file).contains("€31"));
        // They go on, and only the change is undone.
        t.write(&file, &t.real(&file).replace("Three sites", "Four sites"));
        t.undo();
        assert_eq!(t.real(&file), theirs.replace("Three sites", "Four sites"));
        // The same words both ways: one is asked.
        let p = t.again(&p);
        t.send(&p, &mine);
        let theirs = t.real(&file).replace("€29", "€35");
        t.write(&file, &theirs);
        let c = t.site.changes(false).unwrap().remove(0);
        assert_eq!(refused(t.site.publish(&c.id, false)), "conflict");
        assert_eq!(t.real(&file), theirs);
        t.site.publish(&c.id, true).unwrap();
        assert!(t.real(&file).contains("€31"));
        t.undo();
        assert_eq!(t.real(&file), theirs);
    }
}
#[test]
fn a_cut_is_taken_up_again() {
    for (mut t, src) in trials("cut") {
        let (before, file) = (t.all(), named(&t, src, "lib/plans"));
        let p = t.site.open(None).unwrap();
        let (price, _) = origin(&p, "€29");
        let mine = [edit(&price, What::Words("€31".into()))];
        t.send(&p, &mine);
        let again = |t: &mut Trial| {
            t.site = Project::new(&Net::new(), &t.folder(), &t.at.join("room"), &node()).unwrap();
            t.site.looks(browser())
        };
        again(&mut t);
        assert_eq!(t.site.changes(false).unwrap().len(), 1);
        assert!(html(&t.again(&p)).contains("€31"));
        // The file was written, and the computer stopped before it was noted.
        t.write(&file, &t.real(&file).replace("€29", "€31"));
        again(&mut t);
        t.publish();
        t.undo();
        assert_eq!(t.all(), before);
        let p = t.again(&p);
        t.send(&p, &mine);
        let c = t.site.changes(false).unwrap().remove(0);
        t.site.discard(&c.id).unwrap();
        assert!(html(&t.again(&p)).contains("€29"));
    }
}
#[test]
fn what_breaks_the_site_is_said_and_left_out() {
    for (mut t, src) in trials("broken") {
        let page = named(&t, src, "components/site/hero");
        let good = t.real(&page);
        let p = t.site.open(None).unwrap();
        // One that ends at once, and one that cannot be read.
        for (bad, says) in [("{nothing.here}", "nothing"), ("<b", "")] {
            t.write(&page, &good.replace("    <Badge", &format!("    {bad}\n    <Badge")));
            match t.site.open(None) {
                Err(Trouble::Refused(c, why)) => {
                    println!("{c}: {why}");
                    assert!(c == "tool" && why.contains(says), "{c} {why}")
                }
                r => panic!("{bad}: {}", body(html(&r.unwrap()))),
            }
        }
        t.write(&page, &good);
        assert_eq!(html(&t.again(&p)).len(), html(&p).len());
        // Words of code are only words.
        let (words, _) = origin(&p, "Why people stay");
        let p = t.again(&p);
        let p = t.send(&p, &[edit(&words, What::Words("{nothing.here} &lt;b> `${x}` // \"a\"".into()))]);
        assert!(html(&p).contains("{nothing.here} &lt;b&gt; `${x}` // "), "{}", body(html(&p)));
        // One that is given by code, or that only a library draws, is left to them.
        let (icon, _) = origin(&p, "Stays where it is");
        assert!(matches!(t.site.plan(&p, &[edit(&icon, What::Link("/a".into()))]).remove(0), Err(Cannot::Kind)));
        std::fs::rename(t.folder(), t.at.join("elsewhere")).unwrap();
        assert_eq!(refused(t.site.open(None)), "gone");
        std::fs::rename(t.at.join("elsewhere"), t.folder()).unwrap();
        assert!(t.site.open(None).is_ok());
    }
}
#[test]
fn a_page_is_put_in_another_order() {
    for (mut t, src) in trials("order") {
        let before = t.all();
        let p = t.site.open(None).unwrap();
        let (_, title) = origin(&p, "Why people stay");
        let (_, note) = origin(&p, "Pick a plan");
        let plan = |i: usize| Origin::Field { item: format!("file:{}", named(&t, src, "lib/plans")), field: format!("plans.{i}") };
        let new = New::Box {
            name: "Card".into(),
            link: String::new(), style: vec![("display".into(), "flex".into()), ("gap".into(), "8px".into())].into(),
            inner: vec![New::Words { level: 3, html: "In a box".into(), style: color("#abcdef").into() }, New::Button { html: "Go".into(), link: "/about".into(), style: vec![].into() }, New::Picture { picture: Picture::New { name: "dot".into(), bytes: PNG.to_vec() }, alt: "A dot".into(), style: vec![].into() }],
        };
        // Each finds what it is about, whatever the others did before it.
        let edits = [
            edit(&title, What::Add { new: vec![new], side: Side::After }),
            edit(&title, What::Words("Changed".into())),
            edit(&plan(2), What::Move { near: plan(0), side: Side::Before }),
            edit(&plan(0), What::Copy),
            edit(&plan(1), What::Remove),
            edit(&note, What::Copy),
            edit(&note, look(color("#123456"), Size::All, State::Always, Reach::Here)),
            edit(&note, look(color("#654321"), Size::All, State::Always, Reach::Here)),
        ];
        let p = t.send(&p, &edits);
        let h = html(&p);
        let place = |w: &str| h.find(w).unwrap_or_else(|| panic!("{w}: {}", body(h)));
        assert!(place(">Changed") < place("In a box") && place("In a box") < place("alt=\"A dot\""));
        assert!(place("€99") < place("€9<") && !h.contains("€29"));
        assert!(h.contains("#abcdef") && h.contains("#654321") && !h.contains("#123456") && h.matches(">Pick a plan").count() == 2, "{}", body(h));
        // The colour of the whole site.
        let c = t.site.site().unwrap().colors;
        let c = c.iter().find(|c| c.name.contains("primary")).unwrap();
        let p = t.send(&p, &[edit(&Origin::Unknown, What::Color { id: c.id.clone(), value: "#00ff00".into() })]);
        assert!(html(&p).contains("--primary: #0f0") || html(&p).contains("--primary: #00ff00") || html(&p).contains("--primary: 120 100% 50%") || html(&p).contains("--primary:#0f0"));
        t.publish();
        println!("{}\n{}", t.real(&named(&t, src, "components/site/features")), t.real(&named(&t, src, "lib/plans")));
        assert!(t.folder().join(src).join(if src.is_empty() { "public" } else { "../public" }).join("images/dot.png").exists());
        t.undo();
        assert_eq!(t.all(), before);
    }
}
#[test]
fn a_large_page_stays_quick() {
    for (mut t, src) in trials("large") {
        let file = named(&t, src, "components/site/footer");
        let lines: String = (0..250).map(|i| format!("      <p>\n        Line {i} <a href=\"/x\">of many</a>\n      </p>\n")).collect();
        t.write(&file, &t.real(&file).replace("    </footer>", &format!("{lines}    </footer>")));
        let start = Instant::now();
        let p = t.site.open(None).unwrap();
        println!("first {:?}", start.elapsed());
        let start = Instant::now();
        let p = t.again(&p);
        println!("again {:?}", start.elapsed());
        let (line, _) = origin(&p, "Line 200");
        let e = [edit(&line, What::Words("Changed".into())), edit(&line, look(color("red"), Size::All, State::Always, Reach::Here))];
        let start = Instant::now();
        assert!(t.site.plan(&p, &e).iter().all(Result::is_ok));
        let took = start.elapsed();
        println!("plan {took:?}");
        let start = Instant::now();
        let p = t.send(&p, &e);
        println!("send {:?}", start.elapsed());
        assert!(html(&p).contains("Changed"));
        assert!(took.as_millis() < 50, "{took:?}");
    }
}
/// With `KALKA_INSTALL=1`, as it takes the network: each list of libraries is read by the program that wrote it.
#[test]
fn what_a_site_is_made_with_is_brought() {
    if std::env::var_os("KALKA_INSTALL").is_none() {
        return;
    }
    for (program, list) in [("npm", ""), ("pnpm@10", "pnpm-lock.yaml"), ("bun@1", "bun.lock"), ("yarn@1", "yarn.lock")] {
        let sites = std::env::var("KALKA_REACT").unwrap_or_default();
        let Some(site) = sites.split(',').find(|s| !s.is_empty()) else { return };
        let at = std::env::temp_dir().join(format!("kalka-install-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&at);
        // One of several projects: the list is where they all are, and brings what they all need.
        if let Some((all, of)) = site.split_once(':') {
            copy(Path::new(all), &at.join("site"));
            for n in ["node_modules", &format!("{of}/node_modules")] {
                let _ = std::fs::remove_file(at.join("site").join(n));
            }
            let mut p = Project::new(&Net::new(), &at.join("site").join(of), &at.join("room"), &node()).unwrap();
            p.looks(browser());
            assert_eq!(refused(p.open(None)), "install");
            p.install().unwrap();
            assert!(html(&p.open(None).unwrap()).contains("safe in harbor"));
            drop(p);
            std::fs::remove_dir_all(&at).unwrap();
            return;
        }
        copy(Path::new(site), &at.join("site"));
        let _ = std::fs::remove_file(at.join("site/node_modules"));
        if !list.is_empty() {
            std::fs::remove_file(at.join("site/package-lock.json")).unwrap();
            // The program writes its list, and what it brought is thrown away.
            assert!(std::process::Command::new("npm").args(["exec", "--yes", "--", program, "install", "--ignore-scripts"]).current_dir(at.join("site")).output().unwrap().status.success());
            std::fs::remove_dir_all(at.join("site/node_modules")).unwrap();
            assert!(at.join("site").join(list).is_file(), "{program}");
        }
        let before = std::fs::read_dir(at.join("site")).unwrap().count();
        let mut p = Project::new(&Net::new(), &at.join("site"), &at.join("room"), &node()).unwrap();
        p.looks(browser());
        assert_eq!(refused(p.open(None)), "install");
        let t = Instant::now();
        p.install().unwrap();
        println!("{program}: {:?}", t.elapsed());
        // Nothing else came in the folder.
        assert_eq!(std::fs::read_dir(at.join("site")).unwrap().count(), before + 1);
        assert!(html(&p.open(None).unwrap()).contains("safe in harbor"), "{program}");
        // A list that does not go with the project is said, not guessed.
        if list.is_empty() {
            std::fs::remove_dir_all(at.join("site/node_modules")).unwrap();
            let j = at.join("site/package.json");
            let t = std::fs::read_to_string(&j).unwrap().replacen("\"dependencies\": {", "\"dependencies\": {\n    \"left-pad\": \"1.3.0\",", 1);
            std::fs::write(&j, t).unwrap();
            match p.install() {
                Err(Trouble::Refused(c, why)) => assert!(c == "install" && why.contains("left-pad"), "{why}"),
                r => panic!("{r:?}"),
            }
        }
        drop(p);
        std::fs::remove_dir_all(&at).unwrap();
    }
}

/// A design that became a project: what its pages list is changed where it is kept. `KALKA_MADE` is its folder, with its
/// libraries; `KALKA_MADE_SAYS` are words of one of its lists, on its first page.
#[test]
fn a_design_that_became_a_project_is_changed_too() {
    let (Ok(at), Ok(words)) = (std::env::var("KALKA_MADE"), std::env::var("KALKA_MADE_SAYS")) else { return };
    let mut t = Trial::of("made", Path::new(&at)).unwrap();
    let site = t.site.site().unwrap();
    println!("{:?}", t.site.list(&site.lists[0].id, "", 1).unwrap().items);
    let p = t.site.open(None).unwrap();
    let (said, _) = origin(&p, &words);
    println!("{said:?}");
    let Origin::Field { item, .. } = &said else { panic!("{said:?}") };
    let file = item.strip_prefix("file:").unwrap().to_string();
    assert!(file.starts_with("src/data/"), "{file}");
    let edits = [edit(&said, What::Words("Changed in Build".into()))];
    assert!(t.site.plan(&p, &edits).iter().all(Result::is_ok));
    let p = t.send(&p, &edits);
    assert!(html(&p).contains(">Changed in Build<"));
    t.publish();
    let real = t.real(&file);
    assert!(real.contains("\"Changed in Build\"") && !real.contains(&words), "{real}")
}
