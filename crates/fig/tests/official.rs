// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Documents the official app wrote, opened and saved here with nothing lost: what this app has no screen
//! for yet too.
use kalka_doc::{Doc, Id, Name, name};
use kalka_files::{Added, Copier, Folder, Index, Writer};
use kalka_notes::about::{self, Site};
use std::io::Cursor;
use std::path::{Path, PathBuf};

fn named(d: &Doc, name: &str) -> Id {
    d.walk(d.pages()[0].body).find(|i| d.is_layer(*i) && d.layer_name(*i) == name).unwrap_or_else(|| panic!("no {name}"))
}
fn file_id(d: &Doc, name: &str) -> String {
    d.attr(named(d, name), name::KALKA_ID).into()
}
/// All the official app's document says, wherever it was read from.
fn check(d: &Doc) {
    let body = d.pages()[0].body;
    let arrows = about::arrows(d, body);
    let said: Vec<_> = arrows.iter().map(|a| (a.from.clone(), a.to.clone(), &*a.label)).collect();
    let (home, login) = (file_id(d, "Home"), file_id(d, "Login"));
    assert_eq!(said, [(home.clone(), login.clone(), "Sign \"in\" & go"), (login, home, "")]);
    assert_eq!(about::site(d), Site { name: "Acme".into(), address: "acme.com".into(), language: "fr".into(), icon: file_id(d, "Picture") });
    let sheet = about::sheet(d, named(d, "Home"));
    assert_eq!((&*sheet.title, &*sheet.description, sheet.image), ("Bikes", "Red ones", file_id(d, "Picture")));
    let shows = |n: &str| about::description(d, named(d, n));
    assert_eq!([shows("Picture"), shows("Decoration"), shows("Photo"), shows("Moving")], [Some("A red bike".into()), Some("".into()), Some("The shop".into()), None]);
    assert_eq!(d.attr(named(d, "Photo"), Name::of("alt")), "The shop");
    let moves = d.style(named(d, "Moving"), "animation");
    // The official app reads it from there.
    assert_eq!(kalka_style::props::member(d, named(d, "Moving"), "style").unwrap()["animation"], *moves);
    assert_eq!(moves, "kalka-key-opacity-t0v0eo-t600v1eo 600ms linear 0ms both, kalka-key-position-t0vn12p5w0el-t500v0w0el 500ms linear 100ms both")
}
fn of(file: &str) -> Vec<u8> {
    std::fs::read(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/official").join(file)).unwrap()
}
fn place(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("kalka-official-{}-{name}.kalka", std::process::id()))
}
/// The engine needs more stack than a test has.
fn deep(f: fn()) {
    std::thread::Builder::new().stack_size(moteur::STACK).spawn(f).unwrap().join().unwrap()
}
/// Saved as a `.kalka`, and opened again.
fn saved(d: &Doc, f: &Folder, files: &Added, name: &str) -> (Doc, Folder) {
    let p = place(name);
    f.save_as(&Copier::default().copy(d), files, &p).unwrap();
    let out = kalka_files::open(&p).unwrap();
    std::fs::remove_file(p).unwrap();
    out
}
/// Written as a `.fig` and read from Figma's records alone.
fn records(d: &Doc, files: &Added) -> (Doc, Folder, Added) {
    let b = kalka_fig::write(d, None, &|f| files.get(f).map(|b| b.to_vec())).unwrap();
    let mut r = Cursor::new(b);
    let index = Index::open(&mut r).unwrap();
    let mut out = Writer::new(Cursor::new(vec![]));
    for n in index.names().filter(|n| !n.starts_with("kalka/folder")).map(String::from).collect::<Vec<_>>() {
        out.add(&n, &index.read(&mut r, &n).unwrap()).unwrap()
    }
    kalka_fig::read("news", &out.end().unwrap().0.into_inner()).unwrap()
}

#[test]
fn a_kalka_file_keeps_all_it_says() {
    deep(|| {
        let (d, f, files) = kalka_files::from_bytes("news", &of("news.kalka")).unwrap();
        check(&d);
        check(&saved(&d, &f, &files, "kalka").0);
        check(&records(&d, &files).0)
    })
}
#[test]
fn a_fig_file_keeps_all_it_says() {
    deep(|| {
        let (d, f, files) = kalka_fig::read("news", &of("news.fig")).unwrap();
        check(&d);
        // Its page has the colour the official app gives a new one.
        assert_eq!(kalka_style::props::member(&d, d.pages()[0].body, "pageBackground"), Some("#F5F5F5".into()));
        check(&saved(&d, &f, &files, "fig").0);
        check(&records(&d, &files).0)
    })
}
#[test]
fn it_stays_right_when_layers_get_other_ids() {
    deep(|| {
        let (mut d, _, files) = kalka_files::from_bytes("news", &of("news.kalka")).unwrap();
        // No id of a record: each gets one, and what names it follows.
        for n in ["Home", "Login", "Picture"] {
            let (id, old, new) = (named(&d, n), file_id(&d, n), format!("k:{n}"));
            d.set_attr(id, name::KALKA_ID, &new);
            for i in [d.pages()[0].body, named(&d, "Home")] {
                let v = d.attr(i, name::KALKA_PROPS).replace(&old, &new);
                d.set_attr(i, name::KALKA_PROPS, &v)
            }
            d.set_text_file(kalka_files::SITE, &d.text_file(kalka_files::SITE).replace(&old, &new))
        }
        check(&d);
        let (back, ..) = records(&d, &files);
        assert_ne!(file_id(&back, "Home"), "k:Home");
        check(&back)
    })
}
#[test]
fn comments_and_the_document_s_id_are_in_the_records() {
    deep(|| {
        let project = r#"{"version":1,"root":{"id":"7:1","props":{"comments":[{"id":"c","nodeId":"k:a"}],"projectMemory":{"brief":"b"},"pluginData":[{"key":"x","pluginId":"other","value":"not JSON"}]}},"pages":[{"id":"0:1","name":"One","file":"pages/one.html"}]}"#;
        let files = Added::from([("project.json".to_string(), project.as_bytes().into()), ("pages/one.html".into(), (&b"<body><div data-kalka-id=\"k:a\" style=\"width: 9px; height: 9px\"></div></body>"[..]).into())]);
        let (d, _, _) = kalka_files::from_files("x", files.clone()).unwrap();
        let (back, ..) = records(&d, &files);
        let a = back.layers(back.pages()[0].body).next().unwrap();
        let props = kalka_files::root_props(&back);
        assert_eq!(props["comments"][0]["nodeId"], back.attr(a, name::KALKA_ID));
        assert_eq!((&props["projectMemory"]["brief"], &props["pluginData"][0]["value"]), (&"b".into(), &"not JSON".into()))
        })
}
