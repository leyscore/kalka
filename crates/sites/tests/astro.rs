// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! With the real Astro. `KALKA_ASTRO` is a project made by `npm create astro -- --template blog`, with its libraries:
//! each trial works on a copy of it. Without it, nothing is tried.
mod code;
use code::*;
use kalka_net::Net;
use kalka_sites::Trouble;
use kalka_sites::code::Project;
use kalka_sites::model::*;
use std::path::PathBuf;
use std::time::Instant;

fn trial(name: &str) -> Option<Trial> {
    Trial::of(name, &PathBuf::from(std::env::var_os("KALKA_ASTRO")?))
}

#[test]
fn a_page_is_opened_changed_sent_published_and_undone() {
    let Some(mut t) = trial("whole") else { return };
    let before = t.all();
    let start = Instant::now();
    let site = t.site.site().unwrap();
    println!("site {:?}", start.elapsed());
    assert_eq!(site.tool, "astro");
    let start = Instant::now();
    let p = t.site.open(None).unwrap();
    println!("opened in {:?}: {:?}", start.elapsed(), p.parts.keys().collect::<Vec<_>>());
    let start = Instant::now();
    t.site.open(None).unwrap();
    println!("again in {:?}", start.elapsed());

    // Words of the page, a constant every page shows, a link, a look.
    let (title, _) = origin(&p, "🧑‍🚀 Hello, Astronaut!");
    let (name, _) = origin(&p, "Astro Blog");
    let (link, _) = origin(&p, "Astro Integrations");
    println!("{title:?}\n{name:?}\n{link:?}");
    let edits = [
        edit(&title, What::Words("Hello & <em>welcome</em>".into())),
        edit(&title, What::Style { style: vec![("color".into(), "rgb(1, 2, 3)".into())], size: Size::Phone, state: State::Always, reach: Reach::Here }),
        edit(&name, What::Words("My \"own\" name".into())),
        edit(&link, What::Link("https://example.org/?a=1&b=2".into())),
    ];
    let start = Instant::now();
    let planned = t.site.plan(&p, &edits);
    println!("planned in {:?}: {planned:#?}", start.elapsed());
    assert!(planned.iter().all(Result::is_ok));
    let start = Instant::now();
    let p = t.send(&p, &edits);
    println!("sent in {:?}", start.elapsed());
    let h = html(&p);
    assert!(h.contains("welcome</em>") && h.contains("name") && h.contains("#010203") && h.contains("example.org/?a=1&"), "{}", body(h));
    // Nor where the folder is.
    assert!(!h.contains("data-astro-source") && !h.contains("dev-toolbar"));
    // Nothing of it is in the project before it is published.
    assert_eq!(t.all(), before);
    t.publish();
    assert_ne!(t.all(), before);
    assert!(t.real("src/consts.ts").contains(r#"My "own" name"#));
    t.undo();
    assert_eq!(t.all(), before);
    assert!(html(&t.again(&p)).contains("Hello, Astronaut!"))
}

const POST: &str = "file:src/content/blog/first-post.md";
const FIRST: &str = "src/content/blog/first-post.md";

#[test]
fn contents_are_changed_by_their_fields_and_on_their_page() {
    let Some(mut t) = trial("contents") else { return };
    let before = t.all();
    let all = t.site.list("blog", "", 1).unwrap();
    assert_eq!((all.items.len(), all.pages), (5, 1));
    assert_eq!(t.site.list("blog", "SECOND", 1).unwrap().items.len(), 1);
    let one = all.items.iter().find(|i| i.id == POST).unwrap();
    assert_eq!((one.address.as_str(), one.waiting), ("/blog/first-post", false));
    let i = t.site.item(POST).unwrap();
    println!("{:#?}", i.fields);
    let p = t.site.open(Some(POST)).unwrap();
    println!("{:?}", p.parts.iter().map(|p| (p.0, p.1.touches)).collect::<Vec<_>>());
    assert_eq!(p.parts["file:src/consts.ts"].touches, None);
    assert_eq!(p.parts["file:src/layouts/BlogPost.astro"].touches, Some(6));
    let (title, _) = origin(&p, "First post");
    assert_eq!(title, Origin::Field { item: POST.into(), field: "title".into() });
    let (line, _) = origin(&p, "Lorem ipsum");
    assert_eq!(line, Origin::Piece { item: POST.into(), at: "0".into() });
    let field = |f: &str| Origin::Field { item: POST.into(), field: f.into() };
    let picture = Picture::New { name: "My photo.PNG".into(), bytes: PNG.to_vec() };
    let edits = [
        edit(&title, What::Words("It's: new".into())),
        edit(&line, What::Words("Some <strong>bold</strong> <a href=\"/about\">words</a>".into())),
        edit(&line, What::Add { new: vec![New::Words { level: 2, html: "A heading".into(), style: vec![].into() }], side: Side::After }),
        edit(&field("pubDate"), What::Value(Value::Text("Feb 03 2026".into()))),
        edit(&field("heroImage"), What::Picture { picture, alt: None }),
    ];
    let p = t.send(&p, &edits);
    let h = html(&p);
    assert!(h.contains("It's: new") && h.contains("<strong>bold</strong>") && h.contains("A heading</h2>") && h.contains("Feb 3, 2026") && h.contains("my-photo"), "{}", body(h));
    assert_eq!(t.all(), before);
    assert!(t.site.list("blog", "new", 1).unwrap().items[0].waiting);
    t.publish();
    println!("{}", &t.real(FIRST)[..260]);
    assert!(t.folder().join("src/assets/my-photo.png").exists());
    t.undo();
    assert_eq!(t.all(), before);
}
#[test]
fn a_new_content_is_made_and_goes_away() {
    let Some(mut t) = trial("new") else { return };
    let before = t.all();
    let c = t.site.create("blog", "Été: a new one").unwrap();
    println!("{c:?}");
    let p = t.site.open(Some(&c.item)).unwrap();
    assert!(html(&p).contains("Été: a new one"));
    assert_eq!(t.all(), before);
    assert_eq!(t.site.list("blog", "", 1).unwrap().items.len(), 6);
    // Its words are first those one writes there.
    let body = Origin::Field { item: c.item.clone(), field: "body".into() };
    let p = t.send(&p, &[edit(&body, What::Value(Value::Rich("<p>First</p><ul><li>a</li><li>b</li></ul>".into())))]);
    assert!(html(&p).contains("First</p>"));
    t.publish();
    println!("{}", t.real(c.item.trim_start_matches("file:")));
    t.undo();
    assert_eq!(t.all(), before);
    let c = t.site.create("blog", "Another").unwrap();
    t.site.discard(&c.id).unwrap();
    assert_eq!(t.site.list("blog", "", 1).unwrap().items.len(), 5);
    assert_eq!(refused(t.site.open(Some(&c.item))), "gone");
}
#[test]
fn nothing_someone_else_wrote_is_lost() {
    let Some(mut t) = trial("others") else { return };
    let p = t.site.open(Some(POST)).unwrap();
    let field = |f: &str| Origin::Field { item: POST.into(), field: f.into() };
    let title = [edit(&field("title"), What::Value(Value::Text("Mine".into())))];
    let first = t.real(FIRST);
    // Between the reading and the sending.
    t.write(FIRST, &first.replace("Lorem ipsum", "Theirs ipsum"));
    assert_eq!(refused(t.site.send(&p, &title)), "version");
    let p = t.again(&p);
    assert!(html(&p).contains("Theirs ipsum"));
    let p = t.send(&p, &title);
    // Between the sending and the publishing, elsewhere in the file: both are kept.
    let theirs = t.real(FIRST).replace("Theirs ipsum", "Theirs again");
    t.write(FIRST, &theirs);
    let p = t.again(&p);
    assert!(html(&p).contains("Theirs again") && html(&p).contains("Mine"));
    t.publish();
    assert!(t.real(FIRST).contains("Theirs again") && t.real(FIRST).contains("Mine"));
    // They go on, and the change is undone: only it goes.
    t.write(FIRST, &t.real(FIRST).replace("Theirs again", "Theirs still"));
    t.undo();
    assert_eq!(t.real(FIRST), theirs.replace("Theirs again", "Theirs still"));
    // The same words both ways: one is asked.
    let p = t.again(&p);
    t.send(&p, &title);
    let theirs = t.real(FIRST).replace("First post", "Yours");
    t.write(FIRST, &theirs);
    let c = t.site.changes(false).unwrap().remove(0);
    assert_eq!(refused(t.site.publish(&c.id, false)), "conflict");
    assert_eq!(t.real(FIRST), theirs);
    t.site.publish(&c.id, true).unwrap();
    assert!(t.real(FIRST).contains("Mine"));
    t.undo();
    assert_eq!(t.real(FIRST), theirs);
}
#[test]
fn a_cut_is_taken_up_again() {
    let Some(mut t) = trial("cut") else { return };
    let before = t.all();
    let p = t.site.open(Some(POST)).unwrap();
    let (title, _) = origin(&p, "First post");
    t.send(&p, &[edit(&title, What::Words("Mine".into()))]);
    let again = |t: &Trial| Project::new(&Net::new(), &t.folder(), &t.at.join("room"), &node()).unwrap();
    t.site = again(&t);
    assert_eq!(t.site.changes(false).unwrap().len(), 1);
    assert!(html(&t.again(&p)).contains("Mine"));
    // The file was written, and the computer stopped before it was noted.
    let new = t.real(FIRST).replace("First post", "Mine");
    t.write(FIRST, &new);
    t.site = again(&t);
    t.publish();
    t.undo();
    assert_eq!(t.all(), before);
    // Discarded: the page is as it was.
    let p = t.again(&p);
    t.send(&p, &[edit(&title, What::Words("Mine".into()))]);
    let c = t.site.changes(false).unwrap().remove(0);
    t.site.discard(&c.id).unwrap();
    assert!(html(&t.again(&p)).contains("First post"));
}
#[test]
fn what_breaks_the_site_is_said_and_left_out() {
    let Some(mut t) = trial("broken") else { return };
    let page = "src/pages/index.astro";
    let good = t.real(page);
    let p = t.site.open(None).unwrap();
    t.write(page, &good.replace("<main>", "<main>{nothing.here}"));
    match t.site.open(None) {
        Err(Trouble::Refused(c, why)) => {
            println!("{why}");
            assert!(c == "tool" && why.contains("nothing"), "{c} {why}")
        }
        r => panic!("{r:?}"),
    }
    t.write(page, &good);
    assert_eq!(html(&t.again(&p)).len(), html(&p).len());
    // Words of code are only words.
    let (title, _) = origin(&p, "🧑‍🚀 Hello");
    let p = t.again(&p);
    let p = t.send(&p, &[edit(&title, What::Words("{nothing.here} &lt;b> `${x}`".into()))]);
    assert!(html(&p).contains("nothing.here&#125; &lt;b&gt; `"), "{}", body(html(&p)));
    // The site refuses a content without a title: it stays as it was.
    let p = t.site.open(Some(POST)).unwrap();
    let day = Origin::Field { item: POST.into(), field: "pubDate".into() };

    assert_eq!(refused(t.site.send(&p, &[edit(&day, What::Value(Value::Text("not a day".into())))])), "value");
    assert!(html(&t.again(&p)).contains("First post"));
    // The folder went away.
    std::fs::rename(t.folder(), t.at.join("elsewhere")).unwrap();
    assert_eq!(refused(t.site.open(None)), "gone");
    std::fs::rename(t.at.join("elsewhere"), t.folder()).unwrap();
    assert!(t.site.open(None).is_ok());
}
#[test]
fn a_page_is_put_in_another_order() {
    let Some(mut t) = trial("order") else { return };
    let before = t.all();
    let p = t.site.open(None).unwrap();
    let (title, _) = origin(&p, "🧑‍🚀 Hello");
    let (few, _) = origin(&p, "Here are a few ideas");
    let (item, _) = origin(&p, "Edit this page in");
    let look = |c: &str| vec![("color".to_string(), c.to_string())];
    let new = New::Box {
        name: "Card".into(),
        link: String::new(), style: vec![("display".into(), "flex".into()), ("gap".into(), "8px".into())].into(),
        inner: vec![New::Words { level: 3, html: "In a box".into(), style: look("#abcdef").into() }, New::Button { html: "Go".into(), link: "/about".into(), style: vec![].into() }, New::Picture { picture: Picture::New { name: "dot".into(), bytes: PNG.to_vec() }, alt: "A dot".into(), style: vec![].into() }],
    };
    // Each finds what it is about, whatever the others did before it.
    let edits = [
        edit(&few, What::Move { near: title.clone(), side: Side::Before }),
        edit(&title, What::Add { new: vec![new], side: Side::After }),
        edit(&title, What::Words("Moved".into())),
        edit(&few, What::Words("Now first".into())),
        edit(&item, What::Copy),
        edit(&item, What::Style { style: look("#123456"), size: Size::All, state: State::Hover, reach: Reach::Here }),
    ];
    let p = t.send(&p, &edits);
    let h = html(&p);
    let place = |w: &str| h.find(w).unwrap_or_else(|| panic!("{w}: {}", body(h)));
    assert!(place("Now first") < place("Moved") && place("Moved") < place("In a box") && place("In a box") < place("alt=\"A dot\""));
    assert!(h.contains("#abcdef") && h.contains("#123456") && h.matches("Edit this page in").count() == 2);
    println!("{}", t.site.changes(false).unwrap().len());
    let (title, _) = origin(&p, "Moved");
    let p = t.send(&p, &[edit(&title, What::Remove)]);
    assert!(!html(&p).contains("Moved"));
    // The colour of the whole site.
    let c = t.site.site().unwrap().colors.remove(0);
    let p = t.send(&p, &[edit(&Origin::Unknown, What::Color { id: c.id.clone(), value: "#00ff00".into() })]);
    assert!(html(&p).contains("--accent: #0f0") || html(&p).contains("--accent: #00ff00"), "{}", body(html(&p)));
    t.publish();
    println!("{}", t.real("src/pages/index.astro"));
    assert!(t.folder().join("public/images/dot.png").exists());
    t.undo();
    assert_eq!(t.all(), before);
}
#[test]
fn a_large_site_stays_quick() {
    let Some(mut t) = trial("large") else { return };
    let first = t.real(FIRST);
    for i in 0..1000 {
        t.write(&format!("src/content/blog/many-{i}.md"), &first.replace("First post", &format!("Many {i}")))
    }
    let page = "src/pages/index.astro";
    let lines: String = (0..250).map(|i| format!("\t\t\t<p>Line {i} <a href=\"/x\">of many</a></p>\n")).collect();
    t.write(page, &t.real(page).replace("\t\t</main>", &format!("{lines}\t\t</main>")));
    let start = Instant::now();
    assert_eq!(t.site.list("blog", "", 21).unwrap().items.len(), 5);
    println!("list {:?}", start.elapsed());
    let start = Instant::now();
    let p = t.site.open(None).unwrap();
    println!("first {:?}", start.elapsed());
    let start = Instant::now();
    let p = t.again(&p);
    println!("again {:?}", start.elapsed());
    let (line, _) = origin(&p, "Line 200");
    let e = [edit(&line, What::Words("Changed".into())), edit(&line, What::Style { style: vec![("color".into(), "red".into())], size: Size::All, state: State::Always, reach: Reach::Here })];
    let start = Instant::now();
    assert!(t.site.plan(&p, &e).iter().all(Result::is_ok));
    let took = start.elapsed();
    println!("plan {took:?}");
    let start = Instant::now();
    let p = t.send(&p, &e);
    println!("send {:?}", start.elapsed());
    assert!(html(&p).contains("Changed"));
    let start = Instant::now();
    let p = t.site.open(Some("/blog")).unwrap();
    println!("a list of a thousand {:?}, {} elements", start.elapsed(), html(&p).matches(FROM).count());
    // Half a minute, when each element looked for its place among all the others.
    assert!(start.elapsed().as_secs() < 15);
    let (one, _) = origin(&p, "Many 77<");
    assert_eq!(one, Origin::Field { item: "file:src/content/blog/many-77.md".into(), field: "title".into() });
    let start = Instant::now();
    let p = t.send(&p, &[edit(&one, What::Words("Seventy-seven".into()))]);
    println!("sent {:?}", start.elapsed());
    assert!(html(&p).contains("Seventy-seven"));
    assert!(took.as_millis() < 50, "{took:?}");
}
