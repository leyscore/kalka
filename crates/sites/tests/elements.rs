// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Every element of a project of code, of any of the tools that are known: each trial does nothing without
//! `KALKA_CODE`, the folder of one, or several with a comma between them.
mod code;
use code::*;
use kalka_sites::model::*;
use std::path::Path;
use std::time::Instant;

/// Every element of every page of a project, one after the other: what the plan promises is what the page then shows,
/// and all of it goes away. `KALKA_CODE` holds projects of any kind, with a comma between them.
#[test]
fn every_element_does_what_the_plan_says() {
    let Ok(all) = std::env::var("KALKA_CODE") else { return };
    let mut wrong = 0;
    for (i, from) in all.split(',').enumerate() {
        let Some(mut t) = Trial::of(&format!("all{i}"), Path::new(from)) else { return };
        let before = t.all();
        let site = t.site.site().unwrap();
        let mut pages = vec![];
        for l in &site.lists {
            let items = t.site.list(&l.id, "", 1).unwrap().items;
            pages.extend(items.into_iter().filter(|b| !b.address.is_empty()).take(if l.id == "pages" { 20 } else { 2 }).map(|b| b.address))
        }
        let one = std::env::var("KALKA_PAGE").ok();
        for a in one.map_or(pages, |o| vec![o]) {
            let p = match t.site.open(Some(&a)) {
                Ok(p) => p,
                Err(e) => {
                    println!("{from}{a}: {e:?}");
                    wrong += 1;
                    continue;
                }
            };
            let steady = html(&t.again(&p)) == html(&p);
            let mut seen = std::collections::BTreeMap::<(Origin, Origin, Origin), usize>::new();
            for tag in html(&p)[html(&p).find("<body").unwrap_or(0)..].split('<').skip(1) {
                let get = |n: &str| tag.split('>').next().unwrap().split_once(&format!("{n}=\"")).and_then(|x| x.1.split('"').next());
                if get(FROM).is_some() {
                    *seen.entry((Origin::of(get(FROM), get(FIELD)), Origin::of(get(FROM), None), Origin::of(get(FROM), get(ENTRY)))).or_default() += 1
                }
            }
            let (mut said, mut none, mut done) = (0, 0, 0);
            let total = seen.len();
            let only = std::env::var("KALKA_ONLY").ok();
            // `1/3` is one element of three, the others being for two more trials at the same time.
            let part = std::env::var("KALKA_PART").ok().and_then(|p| p.split_once('/').and_then(|(a, b)| Some((a.parse::<usize>().ok()?, b.parse::<usize>().ok()?)))).unwrap_or((0, 1));
            for (_, ((says, is, place), _)) in seen.into_iter().enumerate().filter(|(i, s)| i % part.1 == part.0 % part.1 && only.as_ref().is_none_or(|o| format!("{s:?}").contains(o.as_str()))) {
                for (on, what, shows) in [(&says, What::Words("Kalkaword".into()), "Kalkaword"), (&is, What::Style { style: vec![("outline-color".into(), "#a1b2c3".into())], size: Size::All, state: State::Always, reach: Reach::Here }, "a1b2c3"), (&place, What::Copy, ""), (&place, What::Remove, "")] {
                    let has = match on {
                        Origin::Piece { item, at } => p.parts[item].pieces.get(at).is_some_and(|x| x.words.is_some()),
                        _ => true,
                    };
                    if matches!(what, What::Words(_)) && !has {
                        continue;
                    }
                    said += 1;
                    let e = [edit(on, what)];
                    if let Err(c) = &t.site.plan(&p, &e)[0] {
                        none += 1;
                        println!("  {a} {on:?} {:?} no: {c:?}", std::mem::discriminant(&e[0].what));
                        continue;
                    }
                    let start = Instant::now();
                    let good = match t.site.send(&p, &e) {
                        Ok(_) => {
                            let q = t.again(&p);
                            let n = match e[0].what {
                                What::Copy => body(html(&q)).len() > body(html(&p)).len(),
                                What::Remove => body(html(&q)).len() < body(html(&p)).len(),
                                _ => html(&q).contains(shows),
                            };
                            if !n {
                                println!("WRONG {from}{a} {:?} is not shown", e[0]);
                                if only.is_some() {
                                    let (x, y) = (body(html(&p)), body(html(&q)));
                                    let i = x.bytes().zip(y.bytes()).position(|x| x.0 != x.1).unwrap_or(0);
                                    println!("{} {} {:?}\n{:?}", x.len(), y.len(), x.get(i.saturating_sub(100)..i + 300), y.get(i.saturating_sub(100)..i + 300))
                                }
                            }
                            n
                        }
                        Err(x) => {
                            println!("WRONG {from}{a} {:?}: {x:?}", e[0]);
                            false
                        }
                    };
                    wrong += !good as usize;
                    if start.elapsed().as_millis() > 1500 {
                        println!("SLOW {:?} {:?}", start.elapsed(), e[0])
                    }
                    done += good as usize;
                    for c in t.site.changes(false).unwrap() {
                        t.site.discard(&c.id).unwrap()
                    }
                }
            }
            let q = t.again(&p);
            // A sheet made of the classes in use may keep one more; and some pages are never twice the same.
            if body(html(&q)) != body(html(&p)) && steady {
                let i = html(&q).bytes().zip(html(&p).bytes()).position(|x| x.0 != x.1).unwrap_or(0);
                let near = |h: &str| h.get(i.saturating_sub(80)..i + 120).map(String::from);
                println!("WRONG {from}{a} is not as it was: {:?} / {:?}", near(html(&p)), near(html(&q)));
                wrong += 1
            }
            println!("{from}{a}: {total} elements, {said} changes, {done} done, {none} refused")
        }
        assert_eq!(t.all(), before);
    }
    assert_eq!(wrong, 0)
}

/// Every picture of a page, one after the other, becomes another one that comes with the change.
#[test]
fn every_picture_can_be_another() {
    let Ok(all) = std::env::var("KALKA_CODE") else { return };
    // One dot of one color.
    let png = [&b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x02\0\0\0\x90wS\xde"[..], b"\0\0\0\x0cIDATx\x9cc\xf8\xcf\xc0\0\0\x03\x01\x01\0\xc9\xfe\x92\xef", b"\0\0\0\0IEND\xaeB`\x82"].concat();
    let mut wrong = 0;
    for (i, from) in all.split(',').enumerate() {
        let Some(mut t) = Trial::of(&format!("pictures{i}"), Path::new(from)) else { return };
        let before = t.all();
        let p = t.site.open(Some(&std::env::var("KALKA_PAGE").unwrap_or("/".into()))).unwrap();
        let mut seen = std::collections::BTreeSet::new();
        for tag in html(&p)[html(&p).find("<body").unwrap_or(0)..].split('<').skip(1).filter(|t| t.starts_with("img")) {
            let get = |n: &str| tag.split('>').next().unwrap().split_once(&format!("{n}=\"")).and_then(|x| x.1.split('"').next());
            seen.insert((get(FROM).map(String::from), get(FIELD).map(String::from)));
        }
        let mut done = 0;
        for (a, b) in &seen {
            let on = Origin::of(a.as_deref(), b.as_deref());
            let e = [edit(&on, What::Picture { picture: Picture::New { name: "Kalka trial.png".into(), bytes: png.clone() }, alt: None })];
            if let Err(c) = &t.site.plan(&p, &e)[0] {
                println!("  {on:?} no: {c:?}");
                continue;
            }
            let shown = t.site.send(&p, &e).map(|_| html(&t.again(&p)).contains("kalka-trial"));
            if !matches!(shown, Ok(true)) {
                println!("WRONG {on:?}: {shown:?}");
                wrong += 1
            } else {
                done += 1
            }
            for c in t.site.changes(false).unwrap() {
                t.site.discard(&c.id).unwrap()
            }
        }
        println!("{from}: {} pictures, {done} done", seen.len());
        assert_eq!(t.all(), before);
    }
    assert_eq!(wrong, 0)
}

/// Writes in `KALKA_OUT` a page for each change of look, for `code/looks.mjs` to see in a browser what it does.
#[test]
fn looks_are_written_for_a_browser() {
    let (Ok(from), Ok(out)) = (std::env::var("KALKA_CODE"), std::env::var("KALKA_OUT")) else { return };
    let mut t = Trial::of("looks", Path::new(&from)).unwrap();
    let a = std::env::var("KALKA_PAGE").unwrap_or("/".into());
    let p = t.site.open(Some(&a)).unwrap();
    let mut all: Vec<String> = body(html(&p)).split(&format!("{FROM}=\"")).skip(1).map(|x| x.split('"').next().unwrap().to_string()).collect();
    all.sort();
    all.dedup();
    std::fs::create_dir_all(&out).unwrap();
    for (i, from) in all.iter().enumerate() {
        for (size, name) in [(Size::All, "all"), (Size::Tablet, "tablet"), (Size::Phone, "phone")] {
            let style = [("color", "rgb(1, 2, 3)"), ("padding-top", "33px"), ("font-size", "37px"), ("opacity", "0.5")].map(|(k, v)| (k.to_string(), v.to_string())).to_vec();
            let of = |style| [edit(&Origin::of(Some(from), None), What::Style { style, size, state: State::Always, reach: Reach::Here })];
            let mut e = of(style.clone());
            // One that moves has its own.
            if t.site.plan(&p, &e)[0].is_err() {
                e = of(style[..3].to_vec());
                println!("less {from} {name}")
            }
            if t.site.plan(&p, &e)[0].is_err() {
                println!("refused {from} {name}");
                continue;
            }
            let q = t.send(&p, &e);
            let of = if e[0].what == of(style)[0].what { "all" } else { "less" };
            std::fs::write(Path::new(&out).join(format!("{i}-{name}.html")), format!("<!-- {from} {of} -->{}", html(&q))).unwrap();
            for c in t.site.changes(false).unwrap() {
                t.site.discard(&c.id).unwrap()
            }
        }
    }
}

/// A change of words and one of look for a few elements all over a page: published, they are in the folder and nothing
/// else moved there; undone, the folder is as it was. `KALKA_PUBLISH=/page`.
#[test]
fn what_is_published_comes_back() {
    let (Ok(from), Ok(a)) = (std::env::var("KALKA_CODE"), std::env::var("KALKA_PUBLISH")) else { return };
    let mut t = Trial::of("back", Path::new(&from)).unwrap();
    let before = t.all();
    let p = t.site.open(Some(&a)).unwrap();
    let mut all: Vec<Edit> = vec![];
    for tag in body(html(&p)).split('<').skip(1) {
        let get = |n: &str| tag.split('>').next().unwrap().split_once(&format!("{n}=\"")).and_then(|x| x.1.split('"').next());
        let look = What::Style { style: vec![("outline-color".into(), "#a1b2c3".into())], size: Size::All, state: State::Always, reach: Reach::Here };
        for e in [edit(&Origin::of(get(FROM), get(FIELD)), What::Words("Kalkaword".into())), edit(&Origin::of(get(FROM), None), look)] {
            if !all.contains(&e) && t.site.plan(&p, std::slice::from_ref(&e))[0].is_ok() {
                all.push(e)
            }
        }
    }
    let every = all.len().div_ceil(40);
    let mut done = 0;
    for e in all.into_iter().step_by(every) {
        t.site.send(&p, std::slice::from_ref(&e)).unwrap();
        assert_eq!(t.all(), before, "{e:?} touched the folder before it was published");
        t.publish();
        let now = t.all();
        assert_eq!(now.len(), before.len());
        // The files that are not as before, and how many lines are new there.
        let moved: Vec<_> = now.iter().zip(&before).filter(|(a, b)| a != b).map(|(a, b)| {
            let (x, y) = (String::from_utf8_lossy(&a.1), String::from_utf8_lossy(&b.1));
            (a.0.file_name().unwrap(), x.lines().filter(|l| !y.lines().any(|m| m == *l)).count())
        }).collect();
        println!("{e:?}: {moved:?}");
        assert!(!moved.is_empty() && moved.iter().all(|m| m.1 < 12));
        t.undo();
        assert_eq!(t.all(), before);
        done += 1
    }
    println!("{from}{a}: {done} published and undone")
}
/// Tells where each element of a page comes from, to be read: `KALKA_CODE` and `KALKA_PAGE`.
#[test]
fn origins_are_told() {
    let (Ok(from), Ok(a)) = (std::env::var("KALKA_CODE"), std::env::var("KALKA_ORIGINS")) else { return };
    let mut t = Trial::of("told", Path::new(&from)).unwrap();
    println!("{:?}", t.site.site().unwrap().lists);
    let start = Instant::now();
    let p = t.site.open(Some(&a)).unwrap();
    println!("opened in {:?}", start.elapsed());
    for tag in body(html(&p)).split('<').skip(1).filter(|t| !t.starts_with(['/', '!'])) {
        let (open, words) = tag.split_once('>').unwrap();
        let get = |n: &str| open.split_once(&format!("{n}=\"")).and_then(|x| x.1.split('"').next());
        println!("{:8} {:60} {:50} {} {}", open.split_whitespace().next().unwrap_or_default(), get(FROM).unwrap_or("-"), get(FIELD).unwrap_or_default(), get(ENTRY).unwrap_or_default(), words.trim().chars().take(40).collect::<String>())
    }
}

/// A page more in each project: it opens as soon as it is made, takes what is drawn, goes online, and leaves nothing.
#[test]
fn a_new_page_is_filled() {
    let Ok(all) = std::env::var("KALKA_CODE") else { return };
    for (i, from) in all.split(',').enumerate() {
        let Some(mut t) = Trial::of(&format!("new{i}"), Path::new(from)) else { return };
        let before = t.all();
        assert!(t.site.site().unwrap().lists.iter().any(|l| l.id == "pages" && l.grows), "{from} takes a page");
        for n in ["Summer menu", "Summer menu"] {
            t.site.create("pages", n).unwrap_or_else(|e| panic!("{from}: {e:?}"));
        }
        let all = t.site.list("pages", "", 1).unwrap().items;
        for address in ["/summer-menu", "/summer-menu-2"] {
            let b = all.iter().find(|b| b.address.trim_end_matches('/') == address).unwrap_or_else(|| panic!("{from}: {all:?}"));
            let p = t.site.open(Some(&b.address)).unwrap();
            let h = html(&p);
            assert_eq!(h.matches("@\"").count(), 1, "{from}: one place waits: {}", body(h));
            let at = h.split(&format!("{FROM}=\"")).filter_map(|x| x.split('"').next()).find(|x| x.ends_with('@')).unwrap().to_string();
            let words = |w: &str| New::Words { level: 2, html: w.into(), style: Dress { base: vec![("color".into(), "#a1b2c3".into())], looks: vec![(Size::Phone, State::Always, vec![("color".into(), "#c3b2a1".into())])] } };
            let new = What::Add { new: vec![New::Box { name: "Offer".into(), link: String::new(), style: vec![("padding-top".into(), "40px".into())].into(), inner: vec![words("Kalkaword"), words("Kalkaother")] }], side: Side::After };
            let q = t.send(&p, &[edit(&Origin::of(Some(&at), None), new)]);
            let h = html(&q);
            assert!(h.contains("Kalkaword") && h.contains("Kalkaother") && !h.contains("@\""), "{from}: {}", body(h));
        }
        t.publish();
        let new: Vec<_> = t.all().into_iter().filter(|f| !before.contains(f)).collect();
        for (n, text) in &new {
            println!("---- {}\n{}", n.display(), String::from_utf8_lossy(text))
        }
        t.undo();
        assert!(t.all() == before, "{from} is as it was");
    }
}
