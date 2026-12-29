// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use super::*;
use kalka_doc::Doc;
use kalka_files::Added;
use kalka_ui::{Harness, Key, Mods};

fn dir(name: &str) -> PathBuf {
    let p = std::env::temp_dir().join(format!("kalka-app-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&p);
    std::fs::create_dir_all(&p).unwrap();
    p
}
/// The app as it starts, in a hurry.
fn app(rescue: Option<&Path>) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.files.pace = Pace { rest: Duration::from_millis(30), quiet: Duration::from_millis(10), longest: Duration::from_millis(50) };
    k.add(Tab::new(kalka_files::blank(), None));
    if let Some(r) = rescue {
        k.files.rescue_in(r.into())
    }
    Harness::new(k, 1440.0, 900.0)
}
/// Lets the app do what it has to until `ready`, without a graphics card.
#[track_caller]
fn until(h: &mut Harness<Kalka>, mut ready: impl FnMut(&Kalka) -> bool) {
    let from = Instant::now();
    loop {
        h.app.files_woken();
        h.app.tend_files();
        h.frame();
        if ready(&h.app) {
            return;
        }
        assert!(from.elapsed().as_secs() < 8, "it never came");
        kalka_here::thread::sleep(Duration::from_millis(3))
    }
}
fn site(p: &Path) {
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 300.0, 300.0));
    d.add_page("Two");
    kalka_files::Folder::default().save_as(&Copier::default().copy(&d), &Added::new(), p).unwrap();
}
fn board(d: &Doc) -> kalka_doc::Id {
    d.layers(d.pages()[0].body).next().unwrap()
}
fn resize(k: &mut Kalka, w: &str) {
    let d = &mut k.now_mut().edit.doc;
    let b = board(d);
    d.set_style(b, "width", w)
}
fn width(p: &Path) -> String {
    let (d, _) = kalka_files::open(p).unwrap();
    d.style(board(&d), "width").into()
}
fn open(h: &mut Harness<Kalka>, p: &Path) {
    h.app.open(p);
    until(h, |k| !k.is_opening());
    assert_eq!(h.app.now().path.as_deref(), Some(p))
}

/// A component, an instance of it: made by the tests of `kalka-fig`.
const CARD: &[u8] = include_bytes!("card.fig");

#[test]
fn a_fig_opens_as_a_new_document() {
    let p = dir("fig");
    std::fs::write(p.join("Card.FIG"), CARD).unwrap();
    std::fs::write(p.join("cut.fig"), &CARD[..99]).unwrap();
    let mut h = app(None);
    h.app.open(&p.join("Card.FIG"));
    until(&mut h, |k| !k.is_opening());
    let t = h.app.now();
    assert_eq!((t.name().as_str(), &t.path, t.edit.doc.is_saved(), h.app.tabs.len()), ("Card", &None, false, 1));
    assert_eq!(t.edit.doc.pages()[0].name, "Home");
    h.app.open(&p.join("cut.fig"));
    until(&mut h, |k| !k.is_opening());
    assert!(h.app.files.news.is_some() && h.app.tabs.len() == 1);
    assert_eq!(std::fs::read(p.join("Card.FIG")).unwrap(), CARD);
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn a_document_is_written_as_a_fig_and_opens_again() {
    let p = dir("to-fig");
    let (a, to) = (p.join("a.kalka"), p.join("A.fig"));
    site(&a);
    let mut h = app(None);
    open(&mut h, &a);
    resize(&mut h.app, "310px");
    h.app.write_figma(0, to.clone());
    until(&mut h, |k| to.exists() && k.notice.as_ref().is_some_and(|n| n.contains("is ready")));
    assert!(h.app.now().path.as_deref() == Some(&*a) && !h.app.now().edit.doc.is_saved(), "the document stays where it is");
    h.app.open(&to);
    until(&mut h, |k| !k.is_opening());
    let d = &h.app.now().edit.doc;
    assert_eq!((h.app.tabs.len(), d.style(board(d), "width"), d.pages().len()), (2, "310px", 2));
    // A new document has nothing to lose once it is in a file.
    let i = h.app.tab;
    h.app.tabs[i].care.closing = true;
    resize(&mut h.app, "320px");
    h.app.write_figma(i, to.clone());
    until(&mut h, |k| k.tabs.len() == 1);
    h.app.write_figma(0, p.join("none/a.fig"));
    until(&mut h, |k| k.files.news.as_ref().is_some_and(|n| n.words.starts_with("Could not write")));
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn a_document_opens_beside_the_others_and_only_once() {
    let p = dir("open");
    site(&p.join("a.kalka"));
    site(&p.join("b"));
    let mut h = app(None);
    open(&mut h, &p.join("a.kalka"));
    assert_eq!(h.app.tabs.len(), 1, "the empty document gave its place");
    open(&mut h, &p.join("b"));
    h.app.open(&p.join("a.kalka"));
    assert_eq!((h.app.tabs.len(), h.app.tab), (2, 0));
    h.app.open(&p.join("none.kalka"));
    until(&mut h, |k| k.files.news.is_some());
    h.key(Key::Char('s'), Mods::CMD);
    std::fs::remove_dir_all(p).ok();
}

#[test]
fn it_saves_itself_when_asked_to() {
    let p = dir("auto");
    let a = p.join("a.kalka");
    site(&a);
    let mut h = app(None);
    open(&mut h, &a);
    resize(&mut h.app, "310px");
    kalka_here::thread::sleep(Duration::from_millis(60));
    h.app.tend_files();
    assert!(!h.app.now().edit.doc.is_saved(), "not before it is asked");
    crate::commands::run(&mut h.app, crate::Command::AutoSave, &mut h.host.cx());
    until(&mut h, |k| k.now().edit.doc.is_saved() && !k.now().care.saving);
    assert_eq!(width(&a), "310px");
    // Never in the middle of a gesture.
    h.app.now_mut().edit.doc.begin("Move");
    resize(&mut h.app, "320px");
    kalka_here::thread::sleep(Duration::from_millis(60));
    h.app.tend_files();
    assert!(!h.app.now().care.saving);
    h.app.now_mut().edit.doc.commit();
    until(&mut h, |k| k.now().edit.doc.is_saved() && !k.now().care.saving);
    assert_eq!(width(&a), "320px");
    std::fs::remove_dir_all(p).ok();
}

#[test]
fn what_another_app_changes_comes_in_or_is_told() {
    let p = dir("outside");
    let a = p.join("a");
    site(&a);
    let mut h = app(None);
    open(&mut h, &a);
    h.app.now_mut().edit.go_to_page(0);
    h.app.now_mut().edit.camera.x = 77.0;
    let b = board(&h.app.now().edit.doc);
    h.app.now_mut().edit.pick([b]);
    let other = |w: &str| {
        let (mut d, f) = kalka_files::open(&a).unwrap();
        let b = board(&d);
        d.set_style(b, "width", w);
        f.save(&Copier::default().copy(&d), &Added::new(), true).unwrap();
    };
    let now = |k: &Kalka| k.now().edit.doc.style(board(&k.now().edit.doc), "width").to_string();
    other("1310px");
    until(&mut h, |k| now(k) == "1310px");
    assert!(h.app.now().edit.camera.x == 77.0 && h.app.now().edit.one() == Some(board(&h.app.now().edit.doc)));
    assert!(h.app.now().edit.doc.is_saved());
    // With edits here, the person decides.
    resize(&mut h.app, "5px");
    other("1320px");
    until(&mut h, |k| k.files.news.is_some());
    assert_eq!(now(&h.app), "5px");
    h.wait(0.01);
    h.wait(1.0);
    if let Ok(d) = std::env::var("KALKA_SHOTS") {
        h.shot(&format!("{d}/news.png"))
    }
    h.click_text("Reload from disk");
    until(&mut h, |k| now(k) == "1320px");
    // A save that meets a change nobody was told of yet stops; asked for again, it replaces it.
    resize(&mut h.app, "6px");
    other("1330px");
    h.app.save(false);
    until(&mut h, |k| k.files.news.is_some());
    assert_eq!(width(&a), "1330px");
    assert!(!h.app.now().edit.doc.is_saved());
    h.app.save(false);
    until(&mut h, |k| !k.now().care.saving);
    assert_eq!(width(&a), "6px");
    assert!(h.app.files.news.is_none() && h.app.now().edit.doc.is_saved());
    std::fs::remove_dir_all(p).ok();
}

#[test]
fn a_crash_loses_nothing() {
    let p = dir("crash");
    let (a, own) = (p.join("a.kalka"), p.join("own"));
    site(&a);
    let mut h = app(Some(&own));
    open(&mut h, &a);
    resize(&mut h.app, "555px");
    until(&mut h, |k| k.now().care.kept.is_some());
    h.app.add(Tab::new(kalka_files::blank(), None));
    let e = &mut h.app.now_mut().edit;
    kalka_files::add_artboard(&mut e.doc, 0, "Draft", (0.0, 0.0, 9.0, 9.0));
    // The window closes with both unsaved: the next run offers the one that has a place, and Home the other.
    assert!(h.app.finish());
    drop(h);
    assert_eq!(width(&a), "300px");

    let mut h = app(Some(&own));
    until(&mut h, |k| !k.files.left.is_empty());
    h.app.go_home();
    h.frame();
    assert!(h.sees("a") && h.sees("Recover unsaved work") && h.app.files.left.len() == 1);
    if let Ok(to) = std::env::var("KALKA_SHOTS")
        && h.open_gpu()
    {
        h.scale = 2.0;
        h.wait(1.0);
        h.shot(&format!("{to}/recover.png"));
        h.scale = 1.0;
        h.frame()
    }
    assert_eq!(h.app.files.drafts.len(), 1);
    h.click_text("Restore");
    let draft = h.app.files.drafts[0].copy.clone();
    h.app.open_draft(&draft);
    until(&mut h, |k| k.tabs.len() == 2 && k.tabs.iter().all(|t| t.from.is_none()));
    let i = h.app.tabs.iter().position(|t| t.path.as_deref() == Some(&*a)).unwrap();
    h.app.show_tab(i);
    assert!(!h.app.now().edit.doc.is_saved());
    h.app.save(false);
    until(&mut h, |k| !k.now().care.saving);
    assert_eq!(width(&a), "555px");
    // The other is a draft again, then let go: nothing is left for the run after.
    h.app.show_tab(1 - i);
    h.key(Key::Char('w'), Mods::CMD);
    until(&mut h, |k| k.tabs.len() == 1 && k.files.drafts.len() == 1);
    h.app.discard(h.app.files.drafts[0].clone());
    assert!(h.app.finish());
    drop(h);
    let h = app(Some(&own));
    h.app.files.desk.finish().iter().for_each(|a| assert!(!matches!(a, Answer::Left(_))));
    std::fs::remove_dir_all(p).ok();
}

#[test]
fn closing_asks_before_it_loses_something() {
    let p = dir("close");
    let a = p.join("a.kalka");
    site(&a);
    let mut h = app(None);
    open(&mut h, &a);
    h.app.add(Tab::new(kalka_files::blank(), None));
    h.key(Key::Char('w'), Mods::CMD);
    assert_eq!(h.app.tabs.len(), 1, "nothing was done in it");
    resize(&mut h.app, "7px");
    assert!(!h.app.finish(), "no copy would be left");
    h.frame();
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Char('w'), Mods::CMD);
    assert!(h.sees("Close a?"));
    // Shortcuts wait too.
    h.key(Key::Char('z'), Mods::CMD);
    assert!(!h.app.now().edit.doc.is_saved());
    h.click_text("Save");
    until(&mut h, |k| k.tabs.is_empty());
    assert_eq!(width(&a), "7px");
    std::fs::remove_dir_all(p).ok();
}

#[test]
fn a_change_can_be_taken_back_to_the_file() {
    let p = dir("revert");
    let a = p.join("a.kalka");
    site(&a);
    let mut h = app(None);
    open(&mut h, &a);
    resize(&mut h.app, "7px");
    crate::commands::run(&mut h.app, crate::Command::Revert, &mut h.host.cx());
    h.frame();
    h.click_text("Revert to saved");
    until(&mut h, |k| k.now().edit.doc.is_saved());
    assert_eq!(h.app.now().edit.doc.style(board(&h.app.now().edit.doc), "width"), "300px");
    std::fs::remove_dir_all(p).ok();
}

#[test]
fn words_with_their_blanks() {
    assert_eq!(say("“{0}”: {1} {x} {7}", &["{1}", "b"]), "“{1}”: b {x} {7}");
    assert_eq!([500, 90 << 10, 3 << 20, 30 << 20].map(size_words), ["1 KB", "90 KB", "3.0 MB", "30 MB"]);
}

/// A site on this computer: a page with a picture, a drawing, and nothing else.
fn serve() -> String {
    use std::io::{Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap().to_string();
    kalka_here::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut b = [0; 4096];
            let n = s.read(&mut b).unwrap();
            let ask = String::from_utf8_lossy(&b[..n]).into_owned();
            let (code, kind, body) = match ask.split(' ').nth(1).unwrap() {
                "/" => ("200 OK", "text/html", "<!doctype html><style>h1{color:red}</style><h1>Hello</h1><img src=a.svg>"),
                "/a.svg" => ("200 OK", "image/svg+xml", "<svg xmlns='http://www.w3.org/2000/svg' width='40' height='20'><path d='M0 0h9v9z'/></svg>"),
                "/a.fig" => ("200 OK", "application/octet-stream", "not one"),
                _ => ("404 Not Found", "text/html", "no"),
            };
            write!(s, "HTTP/1.1 {code}\r\ncontent-type: {kind}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).unwrap()
        }
    });
    at
}

#[test]
fn a_page_opens_by_its_address() {
    let at = serve();
    let mut h = app(None);
    let ask = |h: &mut Harness<Kalka>, what: &str| {
        h.app.files.web = Default::default();
        h.frame();
        update(&mut h.app, Msg::Web(Web::Address), &mut h.host.cx());
        h.frame();
        h.frame();
        h.type_text(what);
        h.key(Key::Enter, Mods::NONE);
        h.frame()
    };
    ask(&mut h, "not a link");
    until(&mut h, |k| k.files.web.way.is_some() && !k.files.web_waits());
    assert!(h.sees("Enter a full link that starts with https:// or http://."));
    for (what, why) in [("/none", "The site has no page at this link, or keeps it closed."), ("/a.fig", "Kalka could not read what is at this link.")] {
        ask(&mut h, &format!("{at}{what}"));
        until(&mut h, |k| !k.files.web_waits());
        assert!(h.sees(why), "{what}")
    }
    ask(&mut h, &at);
    until(&mut h, |k| k.files.web.way.is_none());
    let t = h.app.now();
    let html = t.edit.doc.outer_html(board(&t.edit.doc));
    assert!(html.contains("h1 { color:red }") && html.contains("Hello") && t.path.is_none() && !t.edit.doc.is_saved());
    // A file of another kind by its reader; what was given up does not open later.
    ask(&mut h, &format!("{at}/a.svg"));
    until(&mut h, |k| k.files.web.way.is_none());
    assert_eq!((h.app.tabs.len(), h.app.now().name().as_str()), (2, "a"));
    ask(&mut h, &at);
    h.key(Key::Esc, Mods::NONE);
    kalka_here::thread::sleep(Duration::from_millis(300));
    h.app.files_woken();
    assert_eq!((h.app.tabs.len(), h.app.files.web.way.is_none()), (2, true));
}

#[test]
fn html_is_pasted() {
    let mut h = app(None);
    update(&mut h.app, Msg::Web(Web::Html), &mut h.host.cx());
    h.frame();
    h.frame();
    h.type_text("<p class=a>One</p>\n<b>two</b>");
    h.click_text("Import");
    until(&mut h, |k| k.files.web.way.is_none());
    assert!(h.app.now().edit.doc.outer_html(board(&h.app.now().edit.doc)).contains("One"));
    assert_eq!(h.app.tabs.len(), 1, "it took the place of the empty one");
}

#[test]
fn code_copied_from_paper_is_pasted() {
    let mut h = app(None);
    update(&mut h.app, Msg::Web(Web::Html), &mut h.host.cx());
    h.frame();
    h.frame();
    h.type_text("<div className=\"p-4\">Hi</div>");
    h.click_text("Import");
    until(&mut h, |k| !k.files.web_waits());
    assert!(h.sees("This code has its styles in classes. Copy it with inline styles, then paste it again."));
    update(&mut h.app, Msg::Web(Web::Back), &mut h.host.cx());
    h.frame();
    update(&mut h.app, Msg::Web(Web::Html), &mut h.host.cx());
    h.frame();
    h.frame();
    h.type_text("<div layer-name=\"Card\" style={{ width: '90px', height: '40px' }}>Hi</div>");
    h.click_text("Import");
    until(&mut h, |k| k.files.web.way.is_none());
    let d = &h.app.now().edit.doc;
    assert!(d.outer_html(board(d)).contains("data-kalka-name=\"Card\"") && d.style(board(d), "width") == "90px");
}

#[test]
fn the_paper_app_is_asked_at_once() {
    let mut h = app(None);
    update(&mut h.app, Msg::Web(Web::Paper), &mut h.host.cx());
    h.frame();
    assert!(h.app.files.web_waits());
    until(&mut h, |k| !k.files.web_waits());
    // Nothing answers there on a computer without it.
    assert!(h.sees("Open your file in the Paper app on this computer, then try again.") && h.sees("Try again"));
    h.click_text("Try again");
    assert!(h.app.files.web_waits());
}

#[test]
fn pages_and_pictures_of_the_disk_open() {
    let p = dir("others");
    std::fs::write(p.join("Mark.svg"), "<svg xmlns='http://www.w3.org/2000/svg' width='40' height='20'><path d='M0 0h9v9z'/></svg>").unwrap();
    std::fs::write(p.join("Site.html"), "<link rel=stylesheet href=s.css><p>Hi").unwrap();
    std::fs::write(p.join("s.css"), "p{top:3px}").unwrap();
    std::fs::write(p.join("Card.pen"), r##"{"version":"2.8","children":[{"id":"a","type":"frame","width":90,"fill":"#ff0000","children":[{"id":"b","type":"text","content":"Hi"}]}]}"##).unwrap();
    let mut sketch = kalka_files::Writer::new(vec![]);
    sketch.add("document.json", br#"{"pages":[{"_ref":"pages/a"}]}"#).unwrap();
    sketch.add("pages/a.json", br#"{"name":"Home","layers":[{"_class":"artboard","name":"Board","frame":{"x":0,"y":0,"width":90,"height":40}}]}"#).unwrap();
    std::fs::write(p.join("Shop.sketch"), sketch.end().unwrap().0).unwrap();
    let mut penpot = kalka_files::Writer::new(vec![]);
    penpot.add("manifest.json", br#"{"files":[{"id":"f","name":"Shop"}]}"#).unwrap();
    penpot.add("files/f/pages/p.json", br#"{"id":"p","name":"Home"}"#).unwrap();
    penpot.add("files/f/pages/p/00000000-0000-0000-0000-000000000000.json", br#"{"type":"frame","shapes":["a"]}"#).unwrap();
    penpot.add("files/f/pages/p/a.json", br#"{"id":"a","type":"frame","name":"Screen","width":90,"height":40}"#).unwrap();
    std::fs::write(p.join("Kit.penpot"), penpot.end().unwrap().0).unwrap();
    let mut xd = kalka_files::Writer::new(vec![]);
    xd.add("artwork/a/graphics/graphicContent.agc", br#"{"children":[{"type":"artboard","id":"a","artboard":{"ref":"r","children":[]}}]}"#).unwrap();
    xd.add("resources/graphics/graphicContent.agc", br#"{"artboards":{"r":{"name":"Welcome","width":90,"height":40}}}"#).unwrap();
    std::fs::write(p.join("Bank.xd"), xd.end().unwrap().0).unwrap();
    let mut h = app(None);
    for (file, has) in [("Kit.penpot", "Screen"), ("Bank.xd", "Welcome"), ("Mark.svg", "<path"), ("Site.html", "top:3px"), ("Card.pen", ">Hi<"), ("Shop.sketch", "Board")] {
        h.app.open(&p.join(file));
        until(&mut h, |k| !k.is_opening());
        let t = h.app.now();
        assert!(t.edit.doc.outer_html(board(&t.edit.doc)).contains(has) && t.path.is_none(), "{file}");
        assert_eq!(t.name(), file.split('.').next().unwrap());
    }
    std::fs::remove_dir_all(p).ok();
}

#[test]
fn pictures_of_the_dialogs() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    for (m, name) in [(Web::Address, "url"), (Web::Html, "html"), (Web::Paper, "paper")] {
        let mut h = app(None);
        assert!(h.open_gpu());
        h.scale = 2.0;
        update(&mut h.app, Msg::Web(m), &mut h.host.cx());
        h.frame();
        h.wait(1.0);
        h.shot(&format!("{to}/{name}.png"))
    }
}

#[test]
fn a_design_project_says_what_it_needs() {
    let p = dir("design");
    std::fs::write(p.join("A.dc.html"), "<x-dc>Hi</x-dc>").unwrap();
    let mut h = app(None);
    // Its folder is no document of Kalka, and the tests have nothing that runs its scripts beside them.
    h.app.open(&p);
    until(&mut h, |k| !k.is_opening());
    let words = &h.app.files.news.as_ref().unwrap().words;
    assert!(words.contains("web view"), "{words}");
    std::fs::remove_dir_all(p).unwrap();
}

/// The canvas keeps no picture: it reads it again in the document's place, and a save moves what is in the archive.
#[test]
fn a_picture_of_an_archive_is_read_again_after_a_save() {
    let p = dir("again");
    let a = p.join("a.kalka");
    let mut d = kalka_files::blank();
    let home = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 300.0, 300.0));
    d.read_nodes("<img src=\"../assets/z.png\">", home);
    let picture: Vec<u8> = (0..5000u32).map(|i| (i * 7) as u8).collect();
    let copy = Copier::default().copy(&d);
    let with = Added::from([("assets/z.png".to_string(), Arc::from(&picture[..]))]);
    kalka_files::Folder::default().save_as(&copy, &with, &a).unwrap();
    let files = Arc::new(Files::new(Some(kalka_files::open(&a).unwrap().1), Added::new()));
    let seen = files.data("assets/z.png").unwrap();
    assert_eq!((seen.len(), &*seen.head(10), &*seen.bytes()), (5000, &picture[..10], &picture[..]));
    // A longer document, and a picture before this one.
    d.read_nodes(&format!("<p>{}</p><img src=\"../assets/a.png\">", "Some words. ".repeat(900)), home);
    let more = Added::from([("assets/a.png".to_string(), Arc::from(&[9u8; 3000][..]))]);
    let place = files.place().unwrap();
    let (to, written) = place.save(&Copier::default().copy(&d), &more, false).unwrap();
    files.moved(to, &written, &more);
    assert_eq!((&*seen.head(10), &*seen.bytes()), (&picture[..10], &picture[..]));
    assert_eq!(&*files.data("assets/a.png").unwrap().bytes(), [9u8; 3000]);
    std::fs::remove_dir_all(p).unwrap()
}

/// The copy reads its pictures where the first document has them, which may move under it before it is saved.
#[test]
fn a_copy_of_a_document_is_saved_with_its_pictures() {
    let p = dir("copy");
    let (a, b) = (p.join("a.kalka"), p.join("b.kalka"));
    let mut d = kalka_files::blank();
    let home = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 300.0, 300.0));
    d.read_nodes("<img src=\"../assets/z.png\">", home);
    let picture: Vec<u8> = (0..5000u32).map(|i| (i * 7) as u8).collect();
    let with = Added::from([("assets/z.png".to_string(), Arc::from(&picture[..]))]);
    kalka_files::Folder::default().save_as(&Copier::default().copy(&d), &with, &a).unwrap();
    let mut h = app(None);
    open(&mut h, &a);
    h.app.duplicate_file();
    assert!((h.app.tabs.len(), h.app.tab) == (2, 1) && h.app.now().path.is_none() && !h.app.now().edit.doc.is_saved());
    resize(&mut h.app, "310px");
    // The first one changes and is saved: all that follows its pages in the archive is elsewhere.
    h.app.show_tab(0);
    let d = &mut h.app.now_mut().edit.doc;
    let home = board(d);
    d.read_nodes(&format!("<p>{}</p>", (0..4000).map(|i| (i * 7919).to_string()).collect::<String>()), home);
    h.app.save(false);
    until(&mut h, |k| k.now().edit.doc.is_saved() && !k.now().care.saving);
    assert_eq!(&*h.app.tabs[1].files.data("assets/z.png").unwrap().bytes(), &picture[..]);
    h.app.write(1, Some(b.clone()), false);
    until(&mut h, |k| k.tabs[1].path.is_some());
    assert_eq!((width(&a).as_str(), width(&b).as_str()), ("300px", "310px"));
    assert_eq!(kalka_files::open(&b).unwrap().1.read("assets/z.png").unwrap(), picture);
    std::fs::remove_dir_all(p).unwrap()
}

/// The words come from the computer otherwise, in English and with a number.
#[test]
fn a_file_in_the_way_is_said_plainly() {
    let p = dir("in-the-way");
    let at = p.join("Poster.sketch");
    std::fs::write(&at, "not ours").unwrap();
    let mut h = app(None);
    h.app.write(0, Some(at.clone()), true);
    until(&mut h, |k| k.files.news.is_some());
    let words = &h.app.files.news.as_ref().unwrap().words;
    assert!(words.contains("Another file has this name already. Your latest"), "{words}");
    assert_eq!(std::fs::read(&at).unwrap(), b"not ours")
}

#[test]
fn the_keys_ask_for_a_document() {
    let mut h = app(None);
    let cmd = Mods { cmd: true, ..Mods::NONE };
    for home in [false, true] {
        if home {
            h.app.go_home()
        }
        h.frame();
        let was = h.app.files.asks;
        h.key(Key::Char('o'), cmd);
        assert_eq!(h.app.files.asks, was + 1, "home: {home}")
    }
}
