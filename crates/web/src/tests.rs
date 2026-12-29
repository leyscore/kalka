// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use super::*;
use kalka_doc::{Name, name};

fn page(html: &str, files: &[(&str, &[u8])]) -> (Doc, Added, String) {
    let files: Vec<(String, Vec<u8>)> = files.iter().map(|(u, b)| (u.to_string(), b.to_vec())).collect();
    let html = html.to_string();
    kalka_here::thread::Builder::new()
        .stack_size(moteur::STACK)
        .spawn(move || {
            let mut get = |want: Vec<String>| files.iter().filter(|f| want.contains(&f.0)).cloned().collect();
            let (d, _, a) = page::document(page::Source { html: &html, base: "https://a.b/c/", name: "a.b c", came: css::Came::new(), size: None, window: page::WINDOW, mark: String::new(), look: String::new(), marks: false }, &mut get).unwrap().unwrap();
            let s = d.outer_html(d.layers(d.pages()[0].body).next().unwrap());
            (d, a, s)
        })
        .unwrap()
        .join()
        .unwrap()
}
const PNG: &[u8] = b"\x89PNG\r\n";

#[test]
fn a_page_keeps_its_own_code() {
    let (d, files, s) = page(
        "<!doctype html><html lang=fr class='dark no-js' style='--x:1'><head><title>T</title><link rel=stylesheet href=/s.css><style media='(min-width: 600px)'>.big{font-size:2rem}</style><script>x()</script></head>
        <body class=home onload=go()><!-- hi --><script>1</script><noscript>Turn it on</noscript>
        <nav id=menu data-v=1 data-open=1>  <a href=/about>About</a>  <a class=big href='javascript:x()'>  One
          <b>two</b></a> </nav><ul><li>a<li>b</ul>
        <p class=code>a
  b</p><img src=i.png srcset='j.png 1x, k.png 2x' alt=J><iframe src=https://x.y width=300 height=200></iframe><video poster=i.png src=v.mp4></video></body></html>",
        &[("https://a.b/s.css", b"html{background:#111} .no-js nav{top:0} .home{color:red} .unknown{top:0} [data-open]{left:0} .code{white-space:pre-wrap}"), ("https://a.b/c/i.png", PNG), ("https://a.b/c/j.png", b"\x89PNG j")],
    );
    let i = |b| format!("../{}", kalka_files::asset_path(b));
    for has in [
        "lang=\"fr\" class=\"dark no-js\" style=\"position: relative; width: 1440px; overflow: hidden; background-color: rgb(17, 17, 17); --x:1\"",
        "data-kalka-name=\"a.b c\"",
        "<div data-kalka-web-body data-kalka-name=\"body\" class=\"home\">",
        "<nav data-kalka-name=\"menu\" id=\"menu\" data-open=\"1\">",
        "<a href=\"https://a.b/about\">About</a> <a class=\"big\"> One <b>two</b></a>",
        "<li>a</li>",
        "<p class=\"code\" style=\"white-space: pre-wrap\">a\n  b</p>",
        &format!("<img src=\"{}\" alt=\"J\"", i(b"\x89PNG j")),
        &format!("<img src=\"{}\" style=", i(PNG)),
        "<div width=\"300\" height=\"200\" style=\"display: inline-block; width: 300px; height: 200px\"></div>",
        "  :where(:scope).no-js nav { top:0 }\n",
        "  @media (min-width: 600px) {\n    .big { font-size:2rem }\n  }\n",
    ] {
        assert!(s.contains(has), "{has}\n{s}")
    }
    for no in ["script", "onload", "Turn", "unknown", "data-v", "srcset", "k.png", "<!--", "javascript", "x.y", "mp4"] {
        assert!(!s.contains(no), "{no}\n{s}")
    }
    assert_eq!(files.len(), 2);
    let top = d.layers(d.pages()[0].body).next().unwrap();
    assert_eq!((d.attr(top, name::KALKA_NAME), d.name.as_str()), ("a.b c", "a.b c"));
    assert!(!d.is_saved());
}

#[test]
fn a_page_as_tall_as_its_window_stays_so() {
    let (d, _, s) = page("<!doctype html><style>html,body{height:100%;margin:0} body{background:#eee;height:100vh}</style><body><i>x", &[]);
    let top = d.layers(d.pages()[0].body).next().unwrap();
    assert_eq!((d.style(top, "height"), d.style(top, "background-color")), ("900px", "rgb(238, 238, 238)"));
    assert!(s.contains("height:900px"));
    let (d, _, _) = page("<!doctype html><p>x", &[]);
    let top = d.layers(d.pages()[0].body).next().unwrap();
    assert_eq!((d.style(top, "height"), d.style(top, "background-color")), ("", "#ffffff"));
}

#[test]
fn fonts_and_drawings_come_with_it() {
    let (d, files, s) = page(
        "<!doctype html><style>@font-face{font-family:A;src:url(a.woff2)} p{font-family:A}</style><p>x</p><svg viewBox='0 0 8 8' width=8 height=8><title>t</title><linearGradient id=g><stop offset=1 /></linearGradient><path id=q d='M0 0h8v8z' fill='url(#g)'/></svg>",
        &[("https://a.b/c/a.woff2", b"wOF2...")],
    );
    assert!(d.pages()[0].head.contains("fonts/fonts.css"));
    assert!(d.sheets().iter().any(|s| s.file == "fonts/fonts.css" && s.css.contains("font-family: A;")));
    assert!(files.keys().any(|f| f.ends_with(".woff2")));
    assert!(s.contains("fill=\"url(#g)\"") && s.contains("<stop offset=\"1\"></stop>") && !s.contains("<title"), "{s}");
    assert!(!s.contains("kalka-name=\"q\""));
}

#[test]
fn icons_of_another_file_are_drawn() {
    let file = b"<?xml version='1.0'?><svg xmlns='http://www.w3.org/2000/svg'><symbol id='x' viewBox='0 0 9 9' fill='none'><script>1</script><path d='M1 1h7'/><circle r='2'/></symbol><path id='y' d='M0 0h1'/></svg>";
    let (_, files, s) = page(
        "<!doctype html><style>a[target=_blank]{top:0}</style><a target=_blank rel=x>o</a><svg width=9 height=9><use xlink:href='/i.svg#x' fill=red /></svg><svg><use href='/i.svg#y'/></svg><svg><use href='/i.svg#z'/></svg><svg><use href='#x'/></svg>",
        &[("https://a.b/i.svg", file)],
    );
    assert!(s.contains("<svg fill=\"red\" viewBox=\"0 0 9 9\"><path d=\"M1 1h7\"></path><circle r=\"2\"></circle></svg></svg>"), "{s}");
    assert!(s.contains("<g><path data-kalka-name=\"y\" id=\"y\" d=\"M0 0h1\"></path></g>") || s.contains("<g><path id=\"y\" d=\"M0 0h1\"></path></g>"), "{s}");
    assert!(s.contains("<use href=\"#x\">") && s.contains("<a target=\"_blank\">"), "{s}");
    assert!(!s.contains("script") && files.keys().filter(|f| f.starts_with("assets/")).count() <= 1);
}

#[test]
fn a_piece_of_html_and_nothing() {
    let (d, ..) = from_html("<section class=\"hero\" style=\"padding:10vh\"><h1>Hi</h1></section>", "Paste HTML").unwrap();
    let h1 = d.walk(d.pages()[0].body).find(|n| d.node(*n).tag() == "h1").unwrap();
    assert_eq!(d.text_of(h1), "Hi");
    assert_eq!(d.style(d.parent(h1).unwrap(), "padding"), "90px");
    assert_eq!(d.attr(d.parent(h1).unwrap(), Name::of("class")), "hero");
    assert!(matches!(from_html("<script>1</script>  ", "x"), Err(Why::Empty)));
    assert!(matches!(from_address("not a link", None), Err(Why::Address)));
}

#[test]
fn letters_of_old_pages() {
    assert_eq!(words(b"<meta charset='iso-8859-1'>\xe9", "text/html"), "<meta charset='iso-8859-1'>é");
    assert_eq!(words(b"\x8c", "text/html; charset=windows-1252"), "Œ");
    assert_eq!(words("é".as_bytes(), "text/html"), "é");
}

/// One white dot.
const DOT: &[u8] = b"\x89\x50\x4e\x47\x0d\x0a\x1a\x0a\x00\x00\x00\x0d\x49\x48\x44\x52\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\x0b\x49\x44\x41\x54\x78\x9c\x63\xf8\x0f\x04\x00\x09\xfb\x03\xfd\xfb\x5e\x6b\x2b\x00\x00\x00\x00\x49\x45\x4e\x44\xae\x42\x60\x82";

fn board(d: &Doc) -> String {
    d.outer_html(d.layers(d.pages()[0].body).next().unwrap())
}

#[test]
fn pictures_are_artboards_of_their_size() {
    let (d, _, files) = from_picture("My dot.png", DOT.into()).unwrap();
    let s = board(&d);
    assert!(s.contains("data-kalka-name=\"My dot\" style=\"position: relative; width: 1px; height: 1px; overflow: hidden\"") && s.contains(&kalka_files::asset_path(DOT)) && !s.contains("<style"), "{s}");
    assert_eq!(files.len(), 1);

    let svg = b"<?xml version='1.0'?><!DOCTYPE svg PUBLIC 'a' 'b'><svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 20' width='80'><style>.a{fill:red}.b{fill:blue}</style><script>x()</script><g id='Hand'><path class='a' onclick='x()' d='M0 0h8'/></g></svg>";
    let (d, _, files) = from_picture("Logo.SVG", svg.to_vec()).unwrap();
    let s = board(&d);
    for has in ["width: 80px; height: 40px; overflow: hidden\"", "  .a { fill:red }", "viewBox=\"0 0 40 20\"", "<path class=\"a\" d=\"M0 0h8\"></path>", "position: absolute; left: 0"] {
        assert!(s.contains(has), "{has}\n{s}")
    }
    for no in ["script", "onclick", ".b", "kalka-web-body", "revert"] {
        assert!(!s.contains(no), "{no}\n{s}")
    }
    assert!(files.is_empty());
    assert!(matches!(from_picture("a.png", b"nothing".to_vec()), Err(Why::Empty)));
}

#[test]
fn a_page_of_this_computer_reads_only_beside_it() {
    let top = std::env::temp_dir().join(format!("kalka-web-{}", std::process::id()));
    let site = top.join("site");
    std::fs::create_dir_all(site.join("img")).unwrap();
    std::fs::write(top.join("secret.css"), "p{color:red}").unwrap();
    std::fs::write(site.join("a b.css"), "p{top:1px}").unwrap();
    std::fs::write(site.join("img/dot.png"), DOT).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(top.join("secret.css"), site.join("out.css")).unwrap();
    let page = "<link rel=stylesheet href='a b.css'><link rel=stylesheet href=../secret.css><link rel=stylesheet href='%2e%2e%2fsecret.css'><link rel=stylesheet href=out.css><p>x<a href=two.html>two</a><img src=img/dot.png><img src=/etc/passwd>";
    std::fs::write(site.join("Home.html"), page).unwrap();
    let (d, _, files) = from_file(&site.join("Home.html")).unwrap();
    let s = board(&d);
    std::fs::remove_dir_all(&top).unwrap();
    assert_eq!(d.name, "Home");
    assert!(s.contains("top:1px") && !s.contains("red") && !s.contains("file.invalid"), "{s}");
    assert_eq!(files.keys().collect::<Vec<_>>(), [&kalka_files::asset_path(DOT)]);
}

/// `kalka-page`, built beside the tests, and the screen it needs.
fn live() -> Option<std::path::PathBuf> {
    let beside = || std::env::current_exe().ok()?.ancestors().map(|p| p.join("kalka-page")).find(|p| p.is_file());
    let p = std::env::var_os("KALKA_PAGE").map(Into::into).or_else(beside);
    if p.is_none() || cfg!(target_os = "linux") && std::env::var_os("DISPLAY").is_none() {
        eprintln!("not tried: no kalka-page (cargo build -p kalka-live) or no screen (xvfb-run)");
        return None;
    }
    p
}

const CANVAS: &str = r#"{"title":"Spring menu","pages":[{"id":"web","name":"Web"},{"id":"print","name":"Print"}],
"boards":{"Main.dc.html":{"x":0,"y":0,"w":1440,"h":900,"title":"Home","expand":"fill"},"Poster.dc.html":{"x":1520,"y":0,"w":600,"h":800,"page":"print","radius":12},"Broken.dc.html":{"x":"left","y":0,"w":10,"h":10},"Gone.dc.html":{"x":0,"y":0,"w":10,"h":10}},
"order":["Poster.dc.html","Main.dc.html"],
"notes":{"flows":{"x":0,"y":-300,"text":"Flows","kind":"title1","maxW":1840},"idea":{"x":2200,"y":0,"text":"Try a <darker> hero","w":200,"fill":"blue"},"arrow":{"x":0,"y":0,"text":"x","kind":"arrow"}}}"#;

fn component(body: &str, script: &str, head: &str) -> String {
    format!("<!doctype html><html lang=\"fr\"><head><meta charset=\"utf-8\"><script src=\"./support.js\"></script>{head}</head><body><x-dc><helmet><style>body{{margin:0}}</style></helmet>{body}</x-dc>{script}</body></html>")
}
fn logic(props: &str, inside: &str) -> String {
    format!("<script type=\"text/x-dc\" data-dc-script data-props='{props}'>class Component extends DCLogic {{ {inside} }}</script>")
}

fn project(name: &str, files: &[(&str, String)]) -> std::path::PathBuf {
    let p = std::env::temp_dir().join(format!("kalka-web-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&p);
    for (f, text) in files {
        std::fs::create_dir_all(p.join(f).parent().unwrap()).unwrap();
        std::fs::write(p.join(f), text).unwrap()
    }
    p
}

#[test]
fn a_design_project_comes_with_all_it_has() {
    let row = component("<b title='{{ label }}'>{{label}}/{{at}}/{{tone}}/{{bigOne}}</b>", &logic(r#"{"tone":{"default":"calm"}}"#, "renderVals() { return this.props }"), "");
    let main = component(
        "<main>{{title}} {{ n }} {{open}}<img src='/_blob/abc123'><div class=b>x</div></main>
        <sc-for list='{{ items }}' as=it><dc-import name=Row label='{{it.name}}' at='{{$index}}' big-one='{{ 7 }}'></dc-import></sc-for><sc-if value='{{ no }}'>Never</sc-if>
        <p style='{{look}}' onclick='{{pick}}' hidden='{{ no }}' aria-busy='{{ yes }}'>{{ items.1.name }} of {{items.length}} &lt;i&gt; {{ wide }} {{ shown }}</p><dc-import name=Nowhere hint-size='40,50%'></dc-import>",
        &logic(
            "{}",
            "state = { n: 0 }; componentDidMount() { this.t = setInterval(() => this.setState(s => ({ n: s.n + 1 })), 1000); Promise.resolve('later').then(shown => this.setState({ shown })); setTimeout(() => this.setState({ late: 1 }), 9000); nothing.here }
            renderVals() { return { title: 'Hé <b>', n: this.state.n, shown: this.state.shown, open: this.state.late ?? 'on time', items: [{ name: 'One' }, { name: 'Two' }], no: 0, yes: true, look: { fontSize: 20, lineHeight: 2, '--a': 3 }, pick: () => {}, wide: innerWidth + (matchMedia('(max-width: 1500px)').matches ? ' narrow' : ' large') } }",
        ),
        "<link rel=stylesheet href='ds/ember/tokens.css'>",
    );
    let p = project(
        "design",
        &[
            ("export/project/canvas.json", CANVAS.into()),
            ("export/project/Main.dc.html", main),
            ("export/project/Row.dc.html", row),
            ("export/project/Poster.dc.html", component("<div style=\"background:url('art/no.png');height:50vh\">Poster</div>", "", "")),
            ("export/project/Broken.dc.html", component("<sc-for list='{{x}}' as=i hint-placeholder-count=2><i>row</i></sc-for>{{word}}", &logic(r#"{"word":{"default":"usual"},"$preview":{"width":320,"height":200}}"#, "renderVals() { return nowhere.at.all }"), "")),
            ("export/project/ds/ember/tokens.json", r##"{"color":{"brand":{"$type":"color","$value":"#ff5500"}}}"##.into()),
            ("export/project/ds/ember/tokens.css", ".b{color:#ff5500}".into()),
            ("export/project/ds/ember/Tile.dc.html", component("Tile", "", "")),
            ("export/_blob/abc123.png", String::from_utf8_lossy(PNG).into()),
        ],
    );
    assert!(is_design(&p) && matches!(from_design(&p, None), Err(Why::NoWebView)));
    // Where the app is in a browser, that browser runs the page, and says what came of it.
    let page = scripts_of(&p, true).unwrap();
    assert!(page.contains("id=\"project\"") && page.contains("\"logic\":true") && scripts_of(&p, false).unwrap().contains("\"logic\":false"));
    let filled = |n: usize| format!(r#"{{"html":"<p>Board {n}</p>","head":"","lang":"en","title":"","size":[300,200],"still":[]}}"#);
    scripts_ran(&p, format!("[{}]", (0..4).map(filled).collect::<Vec<_>>().join(",")));
    let given = from_design(&p, None).unwrap();
    assert!(given.artboards == 4 && given.document.0.outer_html(given.document.0.pages()[0].body).contains("Board 3"));
    assert!(matches!(from_design(&p, None), Err(Why::NoWebView)), "an answer is for one opening");
    scripts_ran(&p, "[]".into());
    assert!(from_design(&p, None).is_err());
    let Some(live) = live() else { return };
    let got = from_design(&p, Some(&live)).unwrap();
    let d = &got.document.0;
    assert_eq!((got.artboards, got.missing, got.still.join(","), d.name.as_str()), (4, 1, "Broken".into(), "Spring menu"));
    assert_eq!(d.pages().iter().map(|p| &*p.name).collect::<Vec<_>>(), ["Web", "Print"]);
    assert!(!d.is_saved() && !d.can_undo());
    let on = |page: usize| d.layers(d.pages()[page].body).map(|l| (d.attr(l, name::KALKA_NAME).to_string(), d.place(l))).collect::<Vec<_>>();
    let all = |v: &[(&str, (f32, f32))]| v.iter().map(|(n, p)| (n.to_string(), *p)).collect::<Vec<_>>();
    assert_eq!(on(0), all(&[("Flows", (0.0, -300.0)), ("Try a <darker> hero", (2200.0, 0.0)), ("Home", (0.0, 0.0)), ("Broken", (0.0, 1020.0)), ("Row", (400.0, 1020.0))]));
    assert_eq!(on(1), all(&[("Poster", (1520.0, 0.0))]));
    let page = |i: usize| d.layers(d.pages()[i].body).map(|l| d.outer_html(l)).collect::<String>();
    let (home, poster) = (page(0), page(1));
    for has in [
        "lang=\"fr\"", "Hé &lt;b&gt; 5 on time", "src=\"../assets/", "color:#ff5500", "One/0/calm/7", "title=\"Two\"", "Two/1/calm/7", "Two of 2 &lt;i&gt; 1440 narrow later", "font-size: 20px; line-height: 2; --a: 3",
        "aria-busy=\"true\"", "width: 40px; height: 50%", "#d6e6ff", "Try a &lt;darker&gt; hero", "<i>row</i><i>row</i>usual", "width: 320px; overflow: hidden; height: 200px",
    ] {
        assert!(home.contains(has), "{has}\n{home}")
    }
    for no in ["Never", "onclick", "hidden=", "script", "{{", "Tile"] {
        assert!(!home.contains(no), "{no}\n{home}")
    }
    assert!(poster.contains("height: 800px; ") && poster.contains("border-radius: 12px") && poster.contains("height:400px"), "{poster}");
    assert_eq!(kalka_parts::variables::Variables::of(d).len(), 1);

    let one = from_design(&p.join("export/project/Row.dc.html"), Some(&live)).unwrap();
    assert_eq!((one.artboards, one.document.0.name.as_str()), (1, "Row"));

    // The same in an archive, as the site gives it.
    let mut w = kalka_files::Writer::new(std::fs::File::create(p.join("all.zip")).unwrap());
    for f in ["Poster.dc.html", "canvas.json"] {
        w.add(&format!("x/project/{f}"), &std::fs::read(p.join("export/project").join(f)).unwrap()).unwrap()
    }
    w.end().unwrap();
    let zip = from_design(&p.join("all.zip"), Some(&live)).unwrap();
    assert_eq!((zip.artboards, zip.document.0.name.as_str()), (1, "Spring menu"));
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn a_script_without_an_end_leaves_the_rest() {
    let Some(live) = live().filter(|_| std::env::var_os("KALKA_SLOW").is_some()) else { return };
    let p = project("endless", &[("A.dc.html", component("<b>{{ word }}</b>", &logic(r#"{"word":{"default":"usual"}}"#, "renderVals() { for (;;) {} }"), ""))]);
    let got = from_design(&p, Some(&live)).unwrap();
    assert!(got.document.0.outer_html(got.document.0.pages()[0].body).contains("usual") && got.still == ["A"]);
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn a_folder_without_a_project() {
    let p = project("none", &[("readme.md", "#".into())]);
    assert!(!is_design(&p) && matches!(from_design(&p, None), Err(Why::NoDesign)));
    std::fs::remove_dir_all(p).unwrap();
}

#[test]
fn a_page_opens_as_wide_as_asked_once() {
    let p = project("wide", &[("a.html", "<!doctype html><style>p{color:red}@media(max-width:500px){p{color:blue}}</style><p>Hello</p>".into())]);
    let wide = || {
        let d = from_file(&p.join("a.html")).unwrap().0;
        d.outer_html(d.layers(d.pages()[0].body).next().unwrap()).contains("390px")
    };
    opens_wide(&p.join("a.html"), 390.0);
    assert!(wide() && !wide());
    std::fs::remove_dir_all(p).unwrap();
}
