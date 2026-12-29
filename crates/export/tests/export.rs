// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A small document through every writer.
use kalka_doc::{Doc, Page};
use kalka_export::{Excerpt, Failed, Format, Options, Quality, Setting, Studio, export, file_stem, pack, read_settings, safe_name, write_picture, write_settings};
use std::sync::Arc;

const TOKENS: &str = ":root { --ink: #111827; --gap: 8px; --unused: 1px } [data-theme=\"dark\"] { --ink: #f9fafb }";
const STYLES: &str = "
.btn { padding: 8px 16px; border-radius: 8px; background: #2563eb; color: white }
.btn:hover { background: #1d4ed8 }
@media (max-width: 600px) { .btn { padding: 4px } }
.never { color: red }
.list li:nth-child(2) { color: green }
.card { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2) }
@keyframes spin { to { rotate: 1turn } }
@keyframes unseen { to { rotate: 1turn } }
.turns { animation: spin 1s }
";
const BODY: &str = r##"<div data-kalka-name="Home" style="position: absolute; left: 100px; top: 50px; width: 640px; height: 480px; background: #ffffff; font-family: Inter; overflow: hidden">
<div data-kalka-name="Dark card" data-theme="dark" class="card" style="position: absolute; left: 20px; top: 30px; width: 300px; padding: 24px; background: #111827; border-radius: 12px; display: flex; flex-direction: column; gap: var(--gap)">
<h2 data-kalka-name="Title" style="font-size: 20px; line-height: 28px; color: var(--ink)">Hello &amp; {you}</h2>
<p style="font-size: 14px; line-height: 20px; color: #9ca3af">Two <b>words</b> here</p>
<button data-kalka-name="Buy" class="btn" onclick="steal()">Buy</button></div>
<ul class="list" style="position: absolute; left: 360px; top: 30px; width: 200px"><li style="font-size: 14px">One</li><li style="font-size: 14px">Two</li></ul>
<img data-kalka-name="Photo" class="turns" src="../assets/a b.png" alt="A &quot;photo&quot;" style="position: absolute; left: 360px; top: 200px; width: 64px; height: 64px">
<svg data-kalka-name="Mark" viewBox="0 0 24 24" fill="none" style="position: absolute; left: 460px; top: 200px; width: 24px; height: 24px"><defs><lineargradient id="g"><stop offset="0" stop-color="red"></stop><stop offset="1" stop-color="blue"></stop></lineargradient></defs><path d="M2 2h20v20z" fill="url(#g)" stroke-width="2"></path></svg>
<div data-kalka-name="Gone" hidden><p>secret</p></div>
</div>"##;

fn read(file: &str) -> Option<Vec<u8>> {
    (file == "assets/a b.png").then(|| {
        let mut out = std::io::Cursor::new(vec![]);
        image::RgbaImage::from_pixel(8, 8, image::Rgba([200, 30, 60, 255])).write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    })
}
fn doc(tokens: &str, styles: &str, body: &str) -> Doc {
    let mut d = Doc::new();
    d.read_sheet("design-system/tokens.css", tokens);
    d.read_sheet("styles.css", styles);
    let (body, _) = d.read_page(&format!("<!doctype html><html><head></head><body>{body}</body></html>"));
    d.read_in_page(Page { id: "p".into(), name: "Home".into(), file: "pages/home.html".into(), body, head: String::new(), internal: false });
    let board = d.layers(body).next().unwrap();
    d.read_place(board, 100.0, 50.0);
    d
}
fn named(d: &Doc, name: &str) -> u32 {
    d.walk(d.pages()[0].body).find(|i| d.layer_name(*i) == name).unwrap()
}
/// The engine wants a deep stack.
fn deep<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    std::thread::Builder::new().stack_size(moteur::STACK).spawn(f).unwrap().join().unwrap()
}
fn text(d: &Doc, layers: &[&str], o: Options) -> (String, Vec<String>) {
    let ids: Vec<u32> = layers.iter().map(|n| named(d, n)).collect();
    let roots = Studio::new(d, Arc::new(|f: &str| read(f).map(Into::into))).roots(d, &ids);
    let files = export(d, &roots, &read, &o).unwrap();
    // An excerpt gives the same.
    let (part, roots) = Excerpt::of(d, &roots).unwrap().open();
    assert!(export(&part, &roots, &read, &o).unwrap().iter().map(|f| &f.bytes).eq(files.iter().map(|f| &f.bytes)));
    (String::from_utf8(files[0].bytes.clone()).unwrap(), files.iter().map(|f| f.path.clone()).collect())
}

#[test]
fn a_page_has_what_it_needs_and_nothing_else() {
    deep(|| {
        let d = doc(TOKENS, STYLES, BODY);
        let (html, files) = text(&d, &["Home"], Options { name: "Home".into(), embed: true, ..Options::default() });
        assert_eq!(files, ["Home.html"]);
        for has in [".btn:hover", "@media (max-width: 600px)", ".list li:nth-child(2)", "@keyframes spin", "--ink: #111827", "data:image/png;base64,", "<linearGradient id=\"g\">", ".dark-card {", "viewBox"] {
            assert!(html.contains(has), "{has}\n{html}")
        }
        for not in ["never", "unseen", "unused", "secret", "data-kalka", "viewbox"] {
            assert!(!html.contains(not), "{not}\n{html}")
        }
        let (_, files) = text(&d, &["Photo"], Options { name: "../Photo".into(), ..Options::default() });
        assert_eq!(files, ["__Photo.html", "__Photo.assets/kalka.css", "__Photo.assets/images/a b.png"])
    })
}

#[test]
fn a_page_moves_as_the_preview_does() {
    deep(|| {
        let key = "kalka-key-opacity-t0v0eo-t500v1 500ms linear 0ms both";
        let body = BODY
            .replace("class=\"btn\"", "class=\"btn kalka-hover-grow kalka-press-shrink\" style=\"animation: kalka-slide 600ms linear 0ms both; --kalka-from-x: -60px\"")
            .replace("<h2 data-kalka-name=\"Title\" style=\"", &format!("<h2 data-kalka-name=\"Title\" style=\"animation: {key}; "));
        let d = doc(TOKENS, STYLES, &body);
        for format in [Format::Html, Format::TailwindHtml] {
            let (html, _) = text(&d, &["Home"], Options { format, embed: true, ..Options::default() });
            for has in ["@keyframes kalka-slide", "@keyframes kalka-key-opacity-t0v0eo-t500v1", ".kalka-hover-grow:hover", ".kalka-press-shrink:active", "kalka-hover-grow kalka-press-shrink", "--kalka-from-x"] {
                assert!(html.contains(has), "{has}\n{html}")
            }
            assert!(!html.contains("@keyframes kalka-zoom") && !html.contains("kalka-hover-lift"), "{html}")
        }
    })
}

#[test]
fn a_layer_alone_keeps_what_was_around_it() {
    deep(|| {
        let d = doc(TOKENS, STYLES, BODY);
        let (html, _) = text(&d, &["Title"], Options { fragment: true, ..Options::default() });
        // The mode of the card it was in, and the font of the artboard.
        assert!(html.contains("data-theme=\"dark\"") && html.contains("font-family: Inter") && html.contains("--ink: #f9fafb"), "{html}");
        let (jsx, _) = text(&d, &["Dark card"], Options { format: Format::Jsx, ..Options::default() });
        assert!(jsx.starts_with("<div className=\"") && jsx.contains("text-[#f9fafb]") && jsx.contains("{\"Hello & {you}\"}"), "{jsx}");
        assert!(jsx.contains("hover:bg-[#1d4ed8]") && jsx.contains("max-[600px]:p-1") && !jsx.contains("steal") && !jsx.contains("var("), "{jsx}")
    })
}

#[test]
fn a_picture_shows_the_layer_alone() {
    deep(|| {
        let d = doc(TOKENS, STYLES, BODY);
        let studio = Studio::new(&d, Arc::new(|f: &str| read(f).map(Into::into)));
        let photo = studio.shoot(&d, &[named(&d, "Photo")], 2.0, f32::MAX, None).unwrap();
        assert_eq!((photo.picture.w, photo.picture.h, photo.area), (128, 128, [460.0, 250.0, 64.0, 64.0]));
        assert!(photo.picture.pixels.chunks(4).all(|p| p == [200, 30, 60, 255]));
        let png = write_picture(&photo.picture, Format::Png, 2.0).unwrap();
        assert_eq!(image::load_from_memory(&png).unwrap().width(), 128);
        // A shadow is in the picture, the artboard behind is not.
        let card = studio.shoot(&d, &[named(&d, "Dark card")], 1.0, f32::MAX, None).unwrap();
        assert!(card.picture.w > 300 && card.picture.w < 310 && card.picture.pixels[3] < 60, "{} {:?}", card.picture.w, card.area);
        // A path of a drawing, and a layer its parent cuts.
        let path = d.walk(named(&d, "Mark")).find(|i| d.node(*i).tag() == "path").unwrap();
        let path = studio.shoot(&d, &[path], 1.0, f32::MAX, None).unwrap();
        assert_eq!((path.picture.w, path.picture.h), (20, 20));
        let mut d = doc(TOKENS, STYLES, BODY);
        d.begin("Move");
        let photo = named(&d, "Photo");
        d.set_style(photo, "left", "620px");
        d.commit();
        assert_eq!(studio.shoot(&d, &[photo, named(&d, "Mark")], 1.0, f32::MAX, None).unwrap().area, [560.0, 250.0, 224.0, 64.0]);
        let small = studio.shoot(&d, &[named(&d, "Home")], 2.0, 320.0, None).unwrap();
        assert_eq!((small.picture.w, small.picture.h), (320, 240));
        assert!(matches!(studio.shoot(&d, &[named(&d, "Home")], 1000.0, f32::MAX, None), Err(Failed(_))));
    })
}

fn drawing(body: &str, layer: &str, format: Format) -> Vec<u8> {
    let (body, layer) = (body.to_string(), layer.to_string());
    deep(move || {
        let d = doc(TOKENS, STYLES, &body);
        let id = named(&d, &layer);
        Studio::new(&d, Arc::new(|f: &str| read(f).map(Into::into))).draw(&d, &[id], &read, &Options { format, name: "Card".into(), ..Options::default() }).unwrap().remove(0).bytes
    })
}
#[test]
fn a_drawing_has_shapes_words_and_images() {
    let svg = String::from_utf8(drawing(BODY, "Home", Format::Svg)).unwrap();
    for part in [
        "width=\"640\" height=\"480\"",
        "<g id=\"Dark card\">",
        ">Hello &amp; {you}</text>",
        "fill=\"#f9fafb\"",
        "<g id=\"Buy\">",
        "<feGaussianBlur stdDeviation=\"1\"/>",
        "data:image/png;base64,",
        "<svg id=\"Mark\" x=\"460\" y=\"200\"",
        "<linearGradient id=\"s",
        "fill=\"url(#s",
    ] {
        assert!(svg.contains(part), "{part} is not in {svg}")
    }
    for part in ["secret", "steal", "class=", "data-kalka"] {
        assert!(!svg.contains(part), "{part} is in {svg}")
    }
}
#[test]
fn what_a_joined_shape_is_made_of_stays_out_of_what_is_written() {
    let body = "<div data-kalka-name=\"Home\" style=\"position:absolute;width:90px;height:90px\"><svg data-kalka-id=\"u\" data-kalka-name=\"Union\" data-kalka-type=\"boolean-operation\" viewBox=\"0 0 50 50\" style=\"position:absolute;left:5px;top:5px;width:50px;height:50px\"><path d=\"M0 0H50V50Z\" fill=\"#ff0000\"></path></svg><template data-kalka-children-of=\"u\"><div data-kalka-name=\"Source\" style=\"position:absolute;width:50px;height:50px;background:#00ff00\"></div></template></div>";
    let svg = String::from_utf8(drawing(body, "Home", Format::Svg)).unwrap();
    assert!(svg.contains("Union") && svg.contains("#ff0000") && !svg.contains("Source") && !svg.contains("00ff00"), "{svg}");
    deep(move || {
        let (html, _) = text(&doc(TOKENS, STYLES, body), &["Home"], Options { name: "Home".into(), embed: true, ..Options::default() });
        assert!(html.contains("M0 0H50V50Z") && !html.contains("template") && !html.contains("00ff00"), "{html}")
    })
}
/// A background for the letters, and one behind them.
#[test]
fn letters_have_a_ground_of_their_own() {
    let layer = r#"<div data-kalka-name="T" style="width: 200px; height: 60px; font-size: 40px; color: transparent; background-image: linear-gradient(90deg, #ff0000, #0000ff), linear-gradient(0deg, #00ff00, #ffff00); background-clip: text, border-box; -webkit-background-clip: text, border-box">Mots</div>"#;
    let svg = String::from_utf8(drawing(layer, "T", Format::Svg)).unwrap();
    assert!(!svg.contains("<image") && svg.contains("<text") && svg.matches("<linearGradient").count() == 2, "{svg}");
    assert!(svg.find("<rect").unwrap() < svg.find("<text").unwrap(), "{svg}");
}
#[test]
fn a_drawing_does_not_run() {
    let body = "<div data-kalka-name=\"A\" style=\"position:absolute;width:50px;height:50px\"><svg width=\"20\" height=\"20\" onload=\"x()\"><script>x()</script><a href=\"javascript:x()\"><path onclick=\"x()\" d=\"M0 0h9v9z\"></path></a></svg></div>";
    let svg = String::from_utf8(drawing(body, "A", Format::Svg)).unwrap();
    assert!(svg.contains("M0 0h9v9z") && !svg.contains("x()"), "{svg}")
}

#[test]
fn a_pdf_has_words_to_copy_and_no_picture_of_them() {
    let pdf = drawing(BODY, "Dark card", Format::Pdf);
    assert!(pdf.starts_with(b"%PDF-1.") && pdf.ends_with(b"%%EOF\n"));
    let has = |b: &[u8], s: &str| b.windows(s.len()).any(|w| w == s.as_bytes());
    assert!(has(&pdf, "/Subtype/Type3") && has(&pdf, "/ToUnicode"));
    // The letters of its words are named, each once.
    let mut said = String::new();
    for part in pdf.windows(7).enumerate().filter(|(_, w)| w == b"stream\n").map(|(i, _)| i + 7) {
        if let Ok(s) = miniz_oxide::inflate::decompress_to_vec_zlib(&pdf[part..]) {
            said.push_str(&String::from_utf8_lossy(&s))
        }
    }
    for letter in "Helo&{yu}".chars() {
        assert!(said.contains(&format!("> <{:04x}>", letter as u32)), "{letter}")
    }
}

#[test]
fn a_slide_has_words_and_boxes_to_change() {
    let cut = r#"<div data-kalka-name="Home" style="position: absolute; left: 0; top: 0; width: 400px; height: 200px; background: white; overflow: hidden; font-family: Inter">
<p data-kalka-name="Fish &amp; chips" style="position: absolute; left: 20px; top: 20px; width: 100px; margin: 0; font-size: 16px; line-height: 24px">One <b>paragraph</b> over lines</p>
<div data-kalka-name="Out" style="position: absolute; left: 350px; top: 20px; width: 100px; height: 40px; background: red"></div>
<div data-kalka-name="Turned" style="position: absolute; left: 200px; top: 100px; width: 40px; height: 20px; background: #0000ff80; border-radius: 4px; rotate: 90deg"></div></div>"#;
    let file = drawing(cut, "Home", Format::Pptx);
    let mut r = std::io::Cursor::new(file);
    let index = kalka_files::Index::open(&mut r).unwrap();
    let slide = String::from_utf8(index.read(&mut r, "ppt/slides/slide1.xml").unwrap()).unwrap();
    for part in [
        "<p:bg><p:bgPr><a:solidFill><a:srgbClr val=\"FFFFFF\">",
        "name=\"Fish &amp; chips\"",
        // One box for the paragraph, which breaks by itself.
        "wrap=\"square\"",
        "b=\"1\"",
        // What leaves the slide ends with it: 50 pixels of 100.
        "<a:ext cx=\"1523962\"",
        "rot=\"5400000\"",
        "prst=\"roundRect\"",
        "<a:alpha val=\"50000\"/>",
    ] {
        assert!(slide.contains(part), "{part} is not in {slide}")
    }
    assert!(!slide.contains("<a:br>") && !slide.contains("<p:pic>") && slide.matches("txBox").count() == 1, "{slide}");
    assert!(index.has("[Content_Types].xml") && index.has("ppt/theme/theme1.xml"))
}

const GLASS: &str = r#"<div data-kalka-name="Home" style="position: absolute; left: 0; top: 0; width: 200px; height: 100px; background: tomato">
<div data-kalka-name="Glass" style="position: absolute; left: 20px; top: 20px; width: 60px; height: 30px; background: rgba(255, 255, 255, 0.5); backdrop-filter: blur(8px)"></div></div>"#;
#[test]
fn frosted_glass_is_as_large_as_it_looks() {
    deep(|| {
        let d = doc(TOKENS, STYLES, GLASS);
        let p = Studio::new(&d, Arc::new(|f: &str| read(f).map(Into::into))).shoot(&d, &[named(&d, "Glass")], 1.0, f32::MAX, None).unwrap().picture;
        assert_eq!((p.w, p.h), (60, 30))
    })
}

/// A tall picture is painted in parts of 1024 lines: a blur sees over their edges.
#[test]
fn frosted_glass_has_no_seam() {
    deep(|| {
        let body = "<div data-kalka-name=Tall style='position: relative; width: 80px; height: 2200px; background: linear-gradient(#000 1010px, #fff 1010px)'>\
<div style='position: absolute; left: 0; top: 800px; width: 80px; height: 500px; backdrop-filter: blur(30px)'></div></div>";
        let d = doc("", "", body);
        let p = Studio::new(&d, Arc::new(|f: &str| read(f).map(Into::into))).shoot(&d, &[named(&d, "Tall")], 1.0, f32::MAX, None).unwrap().picture;
        let light = |y: usize| p.pixels[(y * p.w as usize + 40) * 4];
        assert_eq!((light(820), light(1280)), (0, 255));
        for y in 821..1280 {
            assert!((0..8).contains(&(light(y) as i32 - light(y - 1) as i32)), "line {y}: {} then {}", light(y - 1), light(y))
        }
    })
}

#[test]
fn settings_are_on_the_layer() {
    let mut d = doc("", "", BODY);
    let id = named(&d, "Title");
    let all = [Setting { scale: 1.5, ..Setting::of(Format::Webp) }, Setting::of(Format::Pdf), Setting { fps: 50, length: 2.5, quality: Quality::Light, once: true, ..Setting::of(Format::Gif) }];
    d.begin("Export");
    write_settings(&mut d, id, &all);
    d.commit();
    assert_eq!(read_settings(&d, id), all);
    assert!(d.attr(id, kalka_doc::name::KALKA_PROPS).contains(r#""exportSettings":[{"scale":1.5,"format":"webp"},{"scale":1,"format":"pdf"},{"scale":1,"format":"gif","fps":50,"length":2.5,"quality":"light","once":true}]"#), "{}", d.attr(id, kalka_doc::name::KALKA_PROPS));
    d.begin("Export");
    write_settings(&mut d, id, &[]);
    d.commit();
    assert!(!d.has_attr(id, kalka_doc::name::KALKA_PROPS));
    assert_eq!((file_stem("A/b", all[0]), file_stem("A", all[1])), ("A_b@1.5x".into(), "A".into()));
    assert_eq!((safe_name("con.txt"), safe_name(" .. "), safe_name("é".repeat(60).as_str()).len()), ("_con.txt".into(), "_".into(), 80))
}

#[test]
fn several_files_are_one_archive() {
    let f = |p: &str, b: &[u8]| kalka_export::File { path: p.into(), bytes: b.into() };
    assert_eq!(pack(vec![vec![f("a.png", b"1")]], "x").unwrap().path, "a.png");
    let zip = pack(vec![vec![f("a.png", b"1")], vec![f("a.png", b"2"), f("i.png", b"3")], vec![f("i.png", b"3")]], "All").unwrap();
    assert_eq!(zip.path, "All.zip");
    let index = kalka_files::Index::open(&mut std::io::Cursor::new(&zip.bytes)).unwrap();
    assert_eq!(index.names().collect::<Vec<_>>(), ["a (2).png", "a.png", "i.png"]);
    assert!(pack(vec![vec![]], "x").is_none())
}

/// `KALKA_PAGES=a.html:b.html KALKA_OUT=folder cargo test -p kalka-export --test export compare`, to open
/// what comes out beside the page the canvas draws.
#[test]
fn compare() {
    let (Ok(pages), Ok(out)) = (std::env::var("KALKA_PAGES"), std::env::var("KALKA_OUT")) else { return };
    for file in pages.split(':') {
        let (file, out) = (std::path::PathBuf::from(file), std::path::PathBuf::from(&out));
        deep(move || {
            let html = std::fs::read_to_string(&file).unwrap();
            let name = file.file_stem().unwrap().to_string_lossy().into_owned();
            let (head, body) = html.split_once("<body").unwrap_or(("", &html));
            let css: String = head.split("<style").skip(1).filter_map(|s| Some(s.split_once('>')?.1.split_once("</style>")?.0)).collect();
            let (attrs, body) = body.split_once('>').unwrap();
            let body = body.rsplit_once("</body>").map_or(body, |b| b.0);
            let d = doc("", &css, &format!("<div data-kalka-name=\"Board\" {attrs}><style>[x]{{}}</style>{body}</div>").replace("<style>[x]{}</style>", ""));
            let dir = file.parent().unwrap().to_path_buf();
            let load = move |f: &str| std::fs::read(dir.join(f.trim_start_matches("pages/"))).ok();
            let board = d.layers(d.pages()[0].body).next().unwrap();
            let studio = Studio::new(&d, Arc::new({ let load = load.clone(); move |f: &str| load(f).map(Into::into) }));
            let put = |n: String, b: &[u8]| {
                let p = out.join(n);
                std::fs::create_dir_all(p.parent().unwrap()).unwrap();
                std::fs::write(p, b).unwrap()
            };
            put(format!("{name}.sheet.css"), css.as_bytes());
            let ids: Vec<u32> = std::iter::once(board).chain(d.layers(board).take(6)).collect();
            for (i, r) in studio.roots(&d, &ids).into_iter().enumerate() {
                let stem = format!("{name}-{i}");
                put(format!("{stem}.canvas.html"), kalka_canvas::page_html(&d, board, 0, kalka_canvas::Grounds::Still).as_bytes());
                put(format!("{stem}.json"), format!("{{\"id\":{},\"rect\":{:?},\"area\":{:?}}}", r.id, r.rect, studio.shoot(&d, &[r.id], 1.0, f32::MAX, None).map_or(r.rect, |t| t.area)).as_bytes());
                for (f, k) in [(Format::Html, "css"), (Format::TailwindHtml, "tw"), (Format::Jsx, "react")] {
                    let o = Options { format: f, name: format!("{stem}.{k}"), embed: true, ..Options::default() };
                    match export(&d, &[r], &load, &o) {
                        Ok(files) => files.into_iter().for_each(|f| put(f.path, &f.bytes)),
                        Err(e) => eprintln!("{stem}: {}", e.0),
                    }
                }
                for format in [Format::Svg, Format::Pdf, Format::Pptx] {
                    match studio.draw(&d, &[r.id], &load, &Options { format, name: stem.clone(), ..Options::default() }) {
                        Ok(files) => files.into_iter().for_each(|f| put(f.path, &f.bytes)),
                        Err(e) => eprintln!("{stem}: {} {}", format.id(), e.0),
                    }
                }
                match studio.shoot(&d, &[r.id], 1.0, f32::MAX, Some(r.rect)) {
                    Ok(t) => put(format!("{stem}.png"), &write_picture(&t.picture, Format::Png, 1.0).unwrap()),
                    Err(e) => eprintln!("{stem}: {}", e.0),
                }
            }
        })
    }
}

/// A photo cut by a circle, a turned box and words cut by a fading one, and a layer before any mask.
const MASKED: &str = r##"<div data-kalka-name="Home" style="position:absolute;width:400px;height:300px;background:#ffffff">
<div data-kalka-name="Under" style="position:absolute;left:10px;top:10px;width:50px;height:50px;background:#00aa00"></div>
<div data-kalka-name="Mask group" style="position:absolute;left:100px;top:40px;width:200px;height:200px">
<div data-kalka-name="Circle" data-kalka-props='{"isMask":true,"maskType":"ALPHA"}' style="position:absolute;left:0px;top:0px;width:120px;height:120px;border-radius:50%;background:#000000"></div>
<div data-kalka-name="Photo" style="position:absolute;left:20px;top:20px;width:150px;height:90px;background:#ff0000"></div>
<div data-kalka-name="Turned" style="position:absolute;left:30px;top:50px;width:120px;height:40px;background:#0000ff;transform:rotate(30deg)"></div>
<div data-kalka-name="Fade" data-kalka-props='{"isMask":true,"maskType":"LUMINANCE"}' style="position:absolute;left:0px;top:130px;width:200px;height:60px;background:linear-gradient(90deg,#ffffff,#000000)"></div>
<p data-kalka-name="Words" style="position:absolute;left:0px;top:135px;margin:0;font-size:40px;line-height:50px;color:#111111">Masked</p>
</div></div>"##;

#[test]
fn masks_cut_in_every_format() {
    for f in [Format::Svg, Format::Pdf, Format::Pptx] {
        let made = drawing(MASKED, "Home", f);
        if let Ok(to) = std::env::var("KALKA_OUT") {
            std::fs::write(format!("{to}/masked.{}", f.extension()), &made).unwrap()
        }
        if f == Format::Svg {
            let svg = String::from_utf8(made).unwrap();
            assert!(svg.contains("Under") && svg.contains("#00aa00") && !svg.contains("#ff0000") && !svg.contains(">Masked<"), "{svg}")
        }
    }
    deep(|| {
        let mut d = doc(TOKENS, STYLES, MASKED);
        let home = named(&d, "Home");
        let studio = Studio::new(&d, Arc::new(|f: &str| read(f).map(Into::into)));
        let shot = write_picture(&studio.shoot(&d, &[home], 1.0, f32::MAX, None).unwrap().picture, Format::Png, 1.0).unwrap();
        studio.cut(&mut d, &[home]);
        assert!(d.style(named(&d, "Circle"), "visibility") == "hidden" && d.style(named(&d, "Photo"), "mask-position") == "-20px -20px" && d.style(named(&d, "Under"), "mask-image").is_empty());
        for (f, embed) in [(Format::Html, true), (Format::Html, false), (Format::TailwindHtml, false), (Format::Jsx, false)] {
            let o = Options { format: f, embed, name: format!("masked-{}-{embed}", f.id()), ..Options::default() };
            let made = export(&d, &studio.roots(&d, &[home]), &read, &o).unwrap();
            let all: String = made.iter().filter(|f| f.path.ends_with("html") || f.path.ends_with("css") || f.path.ends_with("jsx")).map(|f| String::from_utf8_lossy(&f.bytes)).collect();
            assert_eq!((all.matches("data:image/png;base64").count(), all.matches("data:image/svg+xml").count()), (2, 1), "{}", f.id());
            if let Ok(to) = std::env::var("KALKA_OUT") {
                std::fs::write(format!("{to}/masked.png"), &shot).unwrap();
                for f in made {
                    let at = std::path::Path::new(&to).join(&f.path);
                    std::fs::create_dir_all(at.parent().unwrap()).unwrap();
                    std::fs::write(at, &f.bytes).unwrap()
                }
            }
        }
    })
}

#[test]
fn a_live_background_goes_with_its_layer() {
    let says = r#"{&quot;preset&quot;:&quot;waves&quot;,&quot;colors&quot;:[{&quot;r&quot;:0,&quot;g&quot;:0,&quot;b&quot;:1,&quot;a&quot;:1},{&quot;r&quot;:1,&quot;g&quot;:1,&quot;b&quot;:1,&quot;a&quot;:1}],&quot;speed&quot;:1,&quot;params&quot;:{}}"#;
    let body = format!(r#"<div data-kalka-name="Home" style="position:absolute;left:0;top:0;width:200px;height:100px"><div data-kalka-name="Sea" data-paper-shader="" data-kalka-shader="{says}" style="width:200px;height:100px"><p style="margin:0;color:#fff">Over</p></div></div>"#);
    let d = doc("", "", &body);
    let (html, _) = text(&d, &["Home"], Options { name: "Home".into(), embed: true, ..Options::default() });
    assert!(html.contains("data-shader=\"{&quot;preset&quot;") && html.contains("data-paper-shader") && !html.contains("data-kalka"), "{html}");
    assert!(html.contains("linear-gradient(135deg, rgb(0, 0, 255), rgb(255, 255, 255))"), "{html}");
    // What was written is read again.
    let back = doc("", "", &html[html.find("<body").unwrap()..]);
    let sea = back.walk(back.pages()[0].body).find_map(|i| kalka_shade::Shade::of(&back, i)).expect("it is there");
    assert_eq!((sea.preset.name(), sea.speed), ("waves", 1.0));

    let svg = String::from_utf8(drawing(&body, "Sea", Format::Svg)).unwrap();
    assert!(svg.contains("Over"), "words stay words: {}", &svg[..svg.len().min(3000)]);
    assert!(svg.contains("data:image/png") || svg.contains("inearGradient"), "{}", &svg[..svg.len().min(3000)])
}
