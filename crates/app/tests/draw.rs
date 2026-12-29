// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pictures and SVGs drawn from words, by a service of our own: none that is paid is asked.
use kalka_app::{Kalka, Tab};
use kalka_doc::Id;
use kalka_ui::{Harness, Key, Mods};
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::channel;

mod stand_in;
use stand_in::service;

fn png() -> Vec<u8> {
    let mut out = std::io::Cursor::new(vec![]);
    image::RgbImage::from_fn(96, 72, |x, y| image::Rgb([200, (x * 2) as u8, (y * 3) as u8])).write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}
const SVG: &str = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 200 100\"><script>alert(1)</script><circle cx=\"50\" cy=\"50\" r=\"40\" fill=\"#e4572e\"/></svg>";

fn open(name: &str, keys: &[&str], at: String) -> Option<(Harness<Kalka>, PathBuf)> {
    let home = std::env::temp_dir().join(format!("kalka-app-draw-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&home).unwrap();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(kalka_files::blank(), None));
    k.serve_agents(&home).unwrap();
    k.draw_at(at);
    for key in keys {
        k.secrets.write(key, Some("sk-secret")).unwrap()
    }
    let keys: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
    k.own.prefs.set(|p| (p.keys, p.language) = (keys, "en".into()));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some((h, home))
}
fn until_seen(h: &mut Harness<Kalka>, words: &str) {
    let from = std::time::Instant::now();
    while !h.sees(words) {
        assert!(from.elapsed().as_secs() < 20, "no {words:?}");
        std::thread::sleep(std::time::Duration::from_millis(20));
        h.frame()
    }
}
fn see(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SEE") {
        h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
        h.wait(0.6);
        h.shot(&format!("{to}/{name}.png"))
    }
}
fn tool(h: &mut Harness<Kalka>, session: &mut String, name: &str, args: Value) -> (bool, String) {
    let mine = if session.is_empty() { String::new() } else { format!("Mcp-Session-Id: {session}\r\n") };
    let at = h.app.agents_address().unwrap().clone();
    let (tell, told) = channel();
    let body = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": name, "arguments": args } }).to_string();
    std::thread::spawn(move || {
        let mut c = TcpStream::connect(("127.0.0.1", at.port)).unwrap();
        write!(c, "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:{}\r\nAuthorization: Bearer {}\r\n{mine}Connection: close\r\nContent-Length: {}\r\n\r\n{body}", at.port, at.key, body.len()).unwrap();
        let mut s = String::new();
        c.read_to_string(&mut s).unwrap();
        let (head, body) = s.split_once("\r\n\r\n").unwrap();
        let mut v: Value = serde_json::from_str(body).unwrap();
        v["session"] = head.lines().find_map(|l| l.strip_prefix("Mcp-Session-Id: ")).unwrap().into();
        let _ = tell.send(v);
    });
    let mut got = None;
    h.until(|_| {
        got = got.take().or_else(|| told.try_recv().ok());
        got.is_some()
    });
    let v = got.unwrap();
    *session = v["session"].as_str().unwrap().into();
    (v["result"]["isError"] == true, v["result"]["content"][0]["text"].as_str().unwrap_or_default().into())
}
fn tip(h: &mut Harness<Kalka>, words: &str) {
    h.frame();
    let (x, y) = h.tipped(words).unwrap().center();
    h.click(x, y)
}
fn boards(k: &Kalka) -> Vec<Id> {
    let e = &k.now().edit;
    e.doc.layers(e.body()).collect()
}
fn html(k: &Kalka, id: Id) -> String {
    k.now().edit.doc.outer_html(id)
}

#[test]
fn the_person_has_a_picture_drawn() {
    let (at, asked) = service(|_, _| Some(json!({ "data": [{ "b64_json": kalka_agent::base64(&png()) }] }).to_string().into()));
    let Some((mut h, _)) = open("person", &["openrouter"], at) else { return };
    tip(&mut h, "More tools");
    h.click_text("Generate Image…");
    assert!(h.sees("Nano Banana 3, paid to OpenRouter with your key"));
    h.type_text("A red boat at dawn, on a quiet lake.");
    h.click_text("16:9");
    see(&mut h, "image-window");
    h.key(Key::Enter, Mods::NONE);
    assert!(!h.sees("Generate an image"));
    h.until(|k| boards(k).len() == 1);
    let (path, key, body) = asked.try_recv().unwrap();
    assert_eq!((path.as_str(), key.as_str()), ("/images", "Bearer sk-secret"));
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap(), json!({ "model": "google/gemini-nano-banana-3", "prompt": "A red boat at dawn, on a quiet lake.", "aspect_ratio": "16:9" }));
    let id = boards(&h.app)[0];
    let said = html(&h.app, id);
    assert!(said.contains("A red boat at dawn, on a quiet lake") && said.contains("width: 768px") && said.contains("url(../assets/images/"), "{said}");
    assert_eq!(h.app.now().edit.picked(), [id]);
    see(&mut h, "image-drawn");
    // It is one step to take back.
    h.key(Key::Char('z'), Mods::CMD);
    h.until(|k| boards(k).is_empty())
}

/// The key is asked for where the person is, then what they pressed goes on by itself.
#[test]
fn a_picture_has_a_style_and_an_empty_place_gives_the_idea() {
    let (at, asked) = service(|_, _| Some(json!({ "data": [{ "b64_json": kalka_agent::base64(&png()) }] }).to_string().into()));
    let Some((mut h, home)) = open("style", &["openrouter"], at) else { return };
    let mut me = String::new();
    let page = "<div data-kalka-name=\"Card\" style=\"width: 390px; height: 420px; display: flex; flex-direction: column; gap: 16px; padding: 24px; background: #fff\">\
        <div data-kalka-name=\"Image\" style=\"width: 342px; height: 220px; background: #eee\"></div><h2 data-kalka-name=\"Title\">Slow bread from the old mill</h2><p data-kalka-name=\"Text\">Every morning</p>\
        <div data-kalka-name=\"Baker at the oven\" style=\"width: 342px; height: 60px; background: #ddd\"></div></div>";
    let (failed, said) = tool(&mut h, &mut me, "write_html", json!({ "html": page }));
    assert!(!failed, "{said}");
    let pick = |h: &mut Harness<Kalka>, name: &str| {
        let e = &mut h.app.now_mut().edit;
        let id = e.doc.walk(e.body()).find(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == name).unwrap();
        e.pick(vec![id]);
        h.frame();
        id
    };
    // Nothing is said of a place that has something in it.
    pick(&mut h, "Card");
    tip(&mut h, "More tools");
    h.click_text("Generate Image…");
    assert!(!h.sees("Slow bread from the old mill, for") && !h.sees("An image for “Slow bread from the old mill”"));
    h.key(Key::Esc, Mods::NONE);
    pick(&mut h, "Baker at the oven");
    tip(&mut h, "More tools");
    h.click_text("Generate Image…");
    assert!(h.sees("Baker at the oven, for “Slow bread from the old mill”"));
    h.key(Key::Esc, Mods::NONE);

    let id = pick(&mut h, "Image");
    tip(&mut h, "More tools");
    h.click_text("Generate Image…");
    see(&mut h, "image-idea");
    h.click_text("An image for “Slow bread from the old mill”");
    // It is what the person typed, and theirs to change.
    h.frame();
    h.click_text("Style");
    see(&mut h, "image-styles");
    h.click_text("Watercolour");
    assert!(!h.sees("Collage") && h.sees("Watercolour"));
    see(&mut h, "image-style");
    h.click_text("Generate");
    h.until(|k| html(k, id).contains("url(../assets/images/"));
    let body: Value = serde_json::from_slice(&asked.try_recv().unwrap().2).unwrap();
    let prompt = body["prompt"].as_str().unwrap();
    assert!(prompt.starts_with("An image for “Slow bread from the old mill”\n\nStyle: a watercolour"), "{prompt}");
    // In a small dark window, in another language.
    h.app.own.prefs.set(|p| (p.language, p.theme) = ("fr".into(), kalka_prefs::Theme::Dark));
    (h.size, h.light) = ((900.0, 560.0), false);
    pick(&mut h, "Baker at the oven");
    h.send(kalka_app::Msg::Do(kalka_app::Command::Draw(kalka_app::Drawn::Image)));
    h.click_text("Style");
    see(&mut h, "image-styles-dark");
    // Esc leaves the styles first, then the window.
    h.click_text("Collage");
    assert!(h.sees("Collage") && !h.sees("Aquarelle") && h.sees("Que veux-tu voir ?"));
    h.click_text("Collage");
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.sees("Aquarelle") && h.sees("Que veux-tu voir ?"));
    let _ = std::fs::remove_dir_all(home);
}

#[test]
fn without_a_key_one_is_asked_for_there() {
    let (at, asked) = service(|_, _| None);
    let Some((mut h, _)) = open("nokey", &[], at) else { return };
    let mut me = String::new();
    let (failed, why) = tool(&mut h, &mut me, "generate_image", json!({ "prompt": "A cat" }));
    assert!(failed && why.contains("No service that draws is connected"), "{why}");
    tip(&mut h, "More tools");
    h.click_text("Generate SVG…");
    h.frame();
    see(&mut h, "key-asked");
    h.app.own.prefs.set(|p| (p.language, p.theme) = ("fr".into(), kalka_prefs::Theme::Light));
    h.frame();
    see(&mut h, "key-asked-fr");
    h.app.own.prefs.set(|p| (p.language, p.theme) = ("en".into(), kalka_prefs::Theme::Dark));
    h.frame();
    assert!(h.sees("Generate an SVG") && h.sees("Get a key") && !h.sees("What do you want to see?"));
    // A key that is typed is not lost by a press beside.
    h.click_text("fal.ai");
    h.type_text("sk-mine");
    h.click(900.0, 300.0);
    h.frame();
    assert!(h.sees("Get a key"));
    see(&mut h, "key-typed");
    h.click_text("Save");
    h.until(|k| !k.own.prefs.keys.is_empty());
    h.frame();
    assert!(h.sees("What do you want to see?"));
    assert_eq!(h.app.own.prefs.keys, ["fal"]);
    assert_eq!(h.app.secrets.read("fal").unwrap().as_deref(), Some("sk-mine"));
    assert!(!h.sees("Get a key") && asked.try_recv().is_err());
    // Left without one, nothing begins.
    h.key(Key::Esc, Mods::NONE);
    h.app.own.prefs.set(|p| p.keys.clear());
    tip(&mut h, "More tools");
    h.click_text("Generate Image…");
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    assert!(!h.sees("Get a key") && !h.sees("What do you want to see?"))
}

#[test]
fn an_agent_draws_in_a_layer_and_in_its_place() {
    let (at, asked) = service(|path, here| {
        Some(match path {
            "/file.png" => png(),
            "/file.svg" => SVG.into(),
            "/svgs/generations" => json!({ "data": [{ "svg": SVG }] }).to_string().into(),
            "/fal-ai/recraft/vectorize" => json!({ "image": { "url": format!("{here}/file.svg") } }).to_string().into(),
            _ => json!({ "images": [{ "url": format!("{here}/file.png") }] }).to_string().into(),
        })
    });
    let Some((mut h, _)) = open("agent", &["fal", "quiver"], at) else { return };
    let mut me = String::new();
    let page = "<div data-kalka-name=\"Card\" style=\"width: 400px; height: 500px\"><div data-kalka-name=\"Cover\" style=\"width: 400px; height: 220px; border-radius: 12px\"></div><div data-kalka-name=\"Logo\" style=\"width: 80px; height: 40px; margin: 8px; background: #ccc\"></div></div>";
    assert!(!tool(&mut h, &mut me, "write_html", json!({ "html": page })).0);
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    let card = boards(&h.app)[0];

    let (failed, said) = tool(&mut h, &mut me, "generate_image", json!({ "prompt": "Mountains", "replace_id": "Cover" }));
    assert!(!failed, "{said}");
    let (path, key, body) = asked.try_recv().unwrap();
    assert_eq!((path.as_str(), key.as_str()), ("/google/nano-banana-3", "Key sk-secret"));
    // The shape is that of the place.
    assert_eq!(serde_json::from_slice::<Value>(&body).unwrap()["aspect_ratio"], "16:9");
    // The file is fetched without the key.
    assert_eq!(asked.try_recv().unwrap().1, "");
    let now = html(&h.app, card);
    assert!(now.contains("background-image: url(../assets/images/") && now.contains("border-radius: 12px"), "{now}");

    let (failed, said) = tool(&mut h, &mut me, "generate_svg", json!({ "prompt": "A sun", "replace_id": "Logo", "name": "Sun" }));
    assert!(!failed, "{said}");
    let now = html(&h.app, card);
    assert!(now.contains("<circle") && !now.contains("script") && !now.contains("#ccc") && now.contains("margin: 8px") && now.contains("width: 80px; height: 40px"), "{now}");

    let (failed, said) = tool(&mut h, &mut me, "generate_image", json!({ "prompt": "A portrait", "parent_id": "Card", "shape": "3:4" }));
    assert!(!failed, "{said}");
    assert!(html(&h.app, card).contains("aspect-ratio: 864 / 1152"));
    see(&mut h, "image-agent");

    let (failed, said) = tool(&mut h, &mut me, "vectorize_image", json!({ "id": "Cover" }));
    assert!(!failed, "{said}");
    let now = html(&h.app, card);
    assert_eq!(now.matches("<circle").count(), 2, "{now}");
    // Its own undo takes back the last one only.
    assert!(!tool(&mut h, &mut me, "undo", json!({})).0);
    assert_eq!(html(&h.app, card).matches("<circle").count(), 1);

    // What another agent builds is not paid for and then refused.
    while asked.try_recv().is_ok() {}
    let (failed, why) = tool(&mut h, &mut String::new(), "generate_image", json!({ "prompt": "A cat", "parent_id": "Card" }));
    assert!(failed && why.contains("is building") && asked.try_recv().is_err(), "{why}");
    let (failed, why) = tool(&mut h, &mut me, "vectorize_image", json!({ "id": "Card" }));
    assert!(failed && why.contains("not an image"), "{why}");
}

#[test]
fn a_service_that_refuses_is_heard() {
    let (at, _asked) = service(|_, _| None);
    let Some((mut h, _)) = open("refused", &["recraft"], at) else { return };
    let mut me = String::new();
    let (failed, why) = tool(&mut h, &mut me, "generate_image", json!({ "prompt": "A cat" }));
    assert!(failed && !why.is_empty() && !why.contains("sk-secret"), "{why}");
    println!("{why}");
    assert!(boards(&h.app).is_empty())
}

#[test]
fn an_agent_finds_photos_and_icons() {
    let (at, asked) = service(|path, here| {
        let photo = |n: u32| json!({ "src": { "large2x": format!("{here}/file.png") }, "alt": format!("Lake number {n}"), "photographer": "Ann Lee" });
        let of_unsplash = json!({ "urls": { "raw": format!("{here}/file.png?ixid=1") }, "alt_description": "A calm lake", "user": { "name": "Bo" }, "links": { "download_location": format!("{here}/count") } });
        Some(match path.split('?').next().unwrap() {
            "/pexels" => json!({ "photos": [photo(1), photo(2), photo(3)] }).to_string().into(),
            "/unsplash" if path.contains("nothing") => json!({ "results": [] }).to_string().into(),
            "/unsplash" => json!({ "results": [of_unsplash] }).to_string().into(),
            "/search" if path.contains("prefix=lucide") && path.contains("cart") => json!({ "icons": ["lucide:luggage-cart", "lucide:shopping-cart"] }).to_string().into(),
            "/search" if path.contains("prefix") || path.contains("nowhere") => json!({ "icons": [] }).to_string().into(),
            "/search" => json!({ "icons": ["mdi:goat"] }).to_string().into(),
            "/lucide/bad.svg" => "<svg><script>alert(1)</script></svg>".into(),
            p if p.ends_with(".svg") => format!("<svg viewBox=\"0 0 24 24\"><path id=\"{p}\" stroke=\"currentColor\" d=\"M1 1h9\"/></svg>").into(),
            _ => png(),
        })
    });
    let Some((mut h, _)) = open("finds", &["pexels"], at) else { return };
    let mut me = String::new();
    let page = "<div data-kalka-name=\"Card\" style=\"width: 400px; height: 500px\"><div data-kalka-name=\"Cover\" style=\"width: 400px; height: 220px\"></div></div>";
    assert!(!tool(&mut h, &mut me, "write_html", json!({ "html": page })).0);
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    let card = boards(&h.app)[0];

    let (failed, said) = tool(&mut h, &mut me, "find_photo", json!({ "query": "calm lake", "replace_id": "Cover", "number": 2 }));
    assert!(!failed && said.contains("Photo 2: Lake number 2. By Ann Lee on Pexels") && said.contains("1. Lake number 1; 3. Lake number 3"), "{said}");
    let (path, key, _) = asked.try_recv().unwrap();
    assert_eq!((path.as_str(), key.as_str()), ("/pexels?query=calm%20lake&orientation=landscape&per_page=6", "sk-secret"));
    // The file is fetched without the key.
    assert_eq!(asked.try_recv().unwrap().1, "");
    assert!(html(&h.app, card).contains("background-image: url(../assets/images/"));
    see(&mut h, "photo-agent");

    let icons = json!({ "icons": ["shopping cart", "goat", "nowhere", "lucide:house", "lucide:bad", "lucide:../x"] });
    let (failed, said) = tool(&mut h, &mut me, "find_icons", icons);
    assert!(!failed && said.contains("shopping cart: lucide:shopping-cart (also lucide:luggage-cart)\n<svg"), "{said}");
    assert!(said.contains("goat: not in lucide") && said.contains("/mdi/goat.svg") && said.contains("nowhere: Nothing") && said.contains("lucide:house: <svg") && !said.contains("alert") && said.contains("lucide:../x: There is none"), "{said}");
    assert_eq!(boards(&h.app).len(), 1);

    // Unsplash wants to know which photo is taken.
    while asked.try_recv().is_ok() {}
    h.app.secrets.write("unsplash", Some("sk-secret")).unwrap();
    h.app.own.prefs.set(|p| p.keys = vec!["unsplash".into()]);
    let (failed, said) = tool(&mut h, &mut me, "find_photo", json!({ "query": "lake", "parent_id": "Card", "shape": "1:1" }));
    assert!(!failed && said.contains("A calm lake. By Bo on Unsplash"), "{said}");
    let all: Vec<_> = asked.try_iter().map(|a| (a.0, a.1)).collect();
    assert_eq!(all[0], ("/unsplash?query=lake&orientation=squarish&per_page=6".into(), "Client-ID sk-secret".into()));
    assert_eq!((all[1].1.as_str(), all[2].0.as_str(), all[2].1.as_str()), ("", "/count", "Client-ID sk-secret"));
    let (failed, why) = tool(&mut h, &mut me, "find_photo", json!({ "query": "nothing" }));
    assert!(failed && why.contains("has no photo"), "{why}");

    // Without a key, or away from the web, nothing is asked.
    while asked.try_recv().is_ok() {}
    h.app.own.prefs.set(|p| p.keys = vec![]);
    let (failed, why) = tool(&mut h, &mut me, "find_photo", json!({ "query": "lake" }));
    assert!(failed && why.contains("No service of photos is connected"), "{why}");
    h.app.own.prefs.set(|p| p.web = kalka_prefs::Web::Off);
    for (name, args) in [("find_photo", json!({ "query": "lake" })), ("find_icons", json!({ "icons": ["cart"] }))] {
        let (failed, why) = tool(&mut h, &mut me, name, args);
        assert!(failed && why.contains("keeps you from the web"), "{why}")
    }
    assert!(asked.try_recv().is_err())
}

/// The picked picture, worked on by a service that draws all of it again in blue.
#[test]
fn a_picture_is_worked_on_where_it_is() {
    let blue = |w, h| {
        let mut out = std::io::Cursor::new(vec![]);
        image::RgbImage::from_pixel(w, h, image::Rgb([20, 60, 230])).write_to(&mut out, image::ImageFormat::Png).unwrap();
        out.into_inner()
    };
    let (at, asked) = service(move |path, here| match path {
        "/made.png" => Some(blue(600, 400)),
        "/google/nano-banana-3/edit" => Some(json!({ "images": [{ "url": format!("{here}/made.png") }] }).to_string().into()),
        "/fal-ai/bria/background/remove" => None,
        _ => Some(json!({ "image": { "url": format!("{here}/made.png") } }).to_string().into()),
    });
    let Some((mut h, _)) = open("retouch", &["fal"], at) else { return };
    let photo = image::RgbImage::from_fn(600, 400, |x, y| image::Rgb([(90 + x / 5) as u8, (120 + y / 6) as u8, 90]));
    let mut b = std::io::Cursor::new(vec![]);
    photo.write_to(&mut b, image::ImageFormat::Png).unwrap();
    let was = photo.clone();
    h.app.now().files.add("assets/images/q.png", b.get_ref());
    let (failed, _) = tool(&mut h, &mut String::new(), "write_html", json!({ "html": "<div data-kalka-name='Page' style='width:700px;height:560px;background:#fff'><div data-kalka-name='Photo' style='position:absolute;left:50px;top:50px;width:600px;height:400px;background:url(../assets/images/q.png) center / cover'></div></div>" }));
    assert!(!failed);
    let photo_id = |k: &Kalka| {
        let e = &k.now().edit;
        e.doc.walk(e.body()).find(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == "Photo").unwrap()
    };
    let calm = |h: &mut Harness<Kalka>| {
        h.wait(0.5);
        std::thread::sleep(std::time::Duration::from_millis(60));
        h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
        h.frame();
        h.frame()
    };
    let id = photo_id(&h.app);
    h.app.now_mut().edit.pick(vec![id]);
    calm(&mut h);
    until_seen(&mut h, "Erase or change");
    see(&mut h, "retouch-bar");
    // Refused: it says why, and the picture stays.
    h.click_text("Remove background");
    let shown = |k: &Kalka| {
        let s = html(k, photo_id(k));
        s.split("assets/images/").nth(1).unwrap().split(')').next().unwrap().to_string()
    };
    h.wait(0.5);
    std::thread::sleep(std::time::Duration::from_millis(500));
    h.wait(0.5);
    see(&mut h, "retouch-refused");
    assert_eq!(shown(&h.app), "q.png");
    let paths = |n: usize| (0..n).map(|_| asked.recv_timeout(std::time::Duration::from_secs(20)).unwrap()).collect::<Vec<_>>();
    assert_eq!(paths(1)[0].1, "Key sk-secret");
    // Painted on, then asked with words.
    calm(&mut h);
    h.click_text("Erase or change");
    calm(&mut h);
    let place = {
        let t = h.app.now();
        let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, id).unwrap());
        let o = kalka_app::Spots::of(&h.app, (1440.0, 900.0)).stage;
        (o.x + r.x, o.y + r.y, r.w / 600.0)
    };
    let p = |x: f32, y: f32| (place.0 + x * place.2, place.1 + y * place.2);
    see(&mut h, "retouch-open");
    h.app.own.prefs.set(|p| p.language = "fr".into());
    calm(&mut h);
    see(&mut h, "retouch-open-fr");
    h.app.own.prefs.set(|p| p.language = "en".into());
    calm(&mut h);
    // A press beside it leaves, and what was painted is there again.
    h.drag(p(240.0, 160.0), p(320.0, 160.0));
    h.click(p(-25.0, 200.0).0, p(-25.0, 200.0).1);
    calm(&mut h);
    assert!(!h.sees("What to put there"));
    h.app.now_mut().edit.pick(vec![id]);
    calm(&mut h);
    h.click_text("Erase or change");
    calm(&mut h);
    h.click_text("What to put there");
    h.type_text("A red boat");
    calm(&mut h);
    see(&mut h, "retouch-painted");
    h.app.own.prefs.set(|p| p.language = "fr".into());
    calm(&mut h);
    see(&mut h, "retouch-painted-fr");
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Light);
    calm(&mut h);
    see(&mut h, "retouch-painted-light");
    h.size = (900.0, 560.0);
    calm(&mut h);
    see(&mut h, "retouch-small");
    h.size = (1440.0, 900.0);
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Dark);
    h.app.own.prefs.set(|p| p.language = "en".into());
    calm(&mut h);
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| shown(k) != "q.png");
    calm(&mut h);
    see(&mut h, "retouch-done");
    assert!(h.sees("Image changed"));
    let said = paths(2);
    let v: Value = serde_json::from_slice(&said[0].2).unwrap();
    assert!(v["prompt"].as_str().unwrap().ends_with("A red boat") && v["mask_url"].as_str().unwrap().starts_with("data:image/png;base64,"), "{v}");
    let made = image::load_from_memory(&h.app.now().files.read(&format!("assets/images/{}", shown(&h.app))).unwrap()).unwrap().into_rgb8();
    assert_eq!((made.dimensions(), made.get_pixel(280, 160).0), ((600, 400), [20, 60, 230]));
    assert!([(5, 5), (590, 390), (280, 300), (100, 160)].iter().all(|(x, y)| made.get_pixel(*x, *y) == was.get_pixel(*x, *y)));
    h.key(Key::Char('z'), Mods::CMD);
    h.until(|k| shown(k) == "q.png");
    // Larger, in the same place.
    calm(&mut h);
    h.click_text("Enlarge");
    h.click_text("Twice as large");
    h.until(|k| shown(k) != "q.png");
    let v: Value = serde_json::from_slice(&paths(2)[0].2).unwrap();
    assert_eq!((&v["upscale_factor"], &v["output_format"]), (&json!(2), &json!("png")));
    // Without a key, one is asked for, then the picture is worked on.
    calm(&mut h);
    h.app.own.prefs.set(|p| p.keys.clear());
    calm(&mut h);
    h.click_text("Enlarge");
    h.click_text("Twice as large");
    h.frame();
    assert!(h.sees("Get a key"));
    see(&mut h, "retouch-key");
    h.type_text("sk-new");
    h.key(Key::Enter, Mods::NONE);
    let mut key = String::new();
    h.until(|_| asked.try_recv().is_ok_and(|p| (key = p.1) == ()));
    assert_eq!(key, "Key sk-new")
}

#[test]
fn a_picture_is_drawn_after_another() {
    let (at, asked) = service(|_, _| Some(json!({ "data": [{ "b64_json": kalka_agent::base64(&png()) }] }).to_string().into()));
    let Some((mut h, _)) = open("after", &["openrouter"], at) else { return };
    h.app.now().files.add("assets/images/q.png", &png());
    let mut me = String::new();
    let (failed, _) = tool(&mut h, &mut me, "write_html", json!({ "html": "<div data-kalka-name='Page' style='width:700px;height:560px;background:#fff'><div data-kalka-name='Photo' style='position:absolute;left:50px;top:50px;width:400px;height:300px;background:url(../assets/images/q.png) center / cover'></div></div>" }));
    assert!(!failed);
    let photo = {
        let e = &h.app.now().edit;
        e.doc.walk(e.body()).find(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == "Photo").unwrap()
    };
    h.app.now_mut().edit.pick(vec![photo]);
    h.wait(0.5);
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    // It is in the menu of the picture: the bar under it keeps to what changes the picture itself.
    let (x, y) = {
        let t = h.app.now();
        let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, photo).unwrap());
        let o = kalka_app::Spots::of(&h.app, (1440.0, 900.0)).stage;
        (o.x + r.x + r.w / 2.0, o.y + r.y + r.h / 2.0)
    };
    // Its size is read by another thread first.
    until_seen(&mut h, "Erase or change");
    h.press(x, y, kalka_ui::Button::Right);
    h.frame();
    let r = h.find("Edit image").unwrap();
    h.move_to(r.x + r.w / 2.0, r.y + r.h / 2.0);
    h.wait(0.5);
    until_seen(&mut h, "Start from this image");
    h.click_text("Start from this image");
    h.type_text("The same boat, at night");
    h.wait(0.4);
    std::thread::sleep(std::time::Duration::from_millis(300));
    h.frame();
    see(&mut h, "image-after");
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| boards(k).len() == 2);
    let v: Value = serde_json::from_slice(&asked.try_recv().unwrap().2).unwrap();
    let all = v["input_references"].as_array().unwrap();
    assert!(all.len() == 1 && all[0]["image_url"]["url"].as_str().unwrap().starts_with("data:image/jpeg;base64,") && v["aspect_ratio"] == "4:3", "{v}");
    // An agent does the same with the picture of a layer, and is told of one that has none.
    let (failed, said) = tool(&mut h, &mut me, "generate_image", json!({ "prompt": "By day", "example_ids": ["Photo"] }));
    assert!(!failed, "{said}");
    let v: Value = serde_json::from_slice(&asked.try_recv().unwrap().2).unwrap();
    assert_eq!(v["input_references"].as_array().unwrap().len(), 1);
    let (failed, said) = tool(&mut h, &mut me, "generate_image", json!({ "prompt": "By day", "example_ids": ["Page"] }));
    assert!(failed && said.contains("has no picture"), "{said}");
}

/// Without a key, the Codex of the person draws on their subscription. This one is a script.
#[test]
#[cfg(unix)]
fn the_subscription_draws_without_a_key() {
    use std::os::unix::fs::PermissionsExt;
    let (at, asked) = service(|_, _| None);
    let Some((mut h, home)) = open("codex", &[], at) else { return };
    let codex = home.join("codex");
    std::fs::write(home.join("made.png"), png()).unwrap();
    let words = r#"#!/bin/sh
cat > 'HERE/said'; case "$(cat 'HERE/said')" in *bad*) echo '{"type":"turn.failed","error":{"message":"You have reached your limit."}}'; exit 1;; esac
to="${CODEX_HOME:-$HOME/.codex}/generated_images/kalka-app-$$"; mkdir -p "$to"; cp 'HERE/made.png' "$to/a.png"
echo "{\"type\":\"thread.started\",\"thread_id\":\"kalka-app-$$\"}"; echo '{"type":"turn.completed"}'
"#;
    std::fs::write(&codex, words.replace("HERE", home.to_str().unwrap())).unwrap();
    std::fs::set_permissions(&codex, std::fs::Permissions::from_mode(0o755)).unwrap();
    h.app.draw_by(codex);
    tip(&mut h, "More tools");
    h.click_text("Generate Image…");
    assert!(h.sees("ChatGPT, with your subscription"));
    see(&mut h, "codex-window");
    h.type_text("A red boat");
    h.click_text("16:9");
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| boards(k).len() == 1);
    assert!(html(&h.app, boards(&h.app)[0]).contains("url(../assets/images/"));
    let said = std::fs::read_to_string(home.join("said")).unwrap();
    assert!(said.contains("16:9") && said.contains("A red boat"), "{said}");
    // What it says when it cannot reaches the agent that asked. An SVG still takes a key.
    let mut me = String::new();
    let (failed, why) = tool(&mut h, &mut me, "generate_image", json!({ "prompt": "A bad cat" }));
    assert!(failed && why.contains("You have reached your limit"), "{why}");
    let (failed, why) = tool(&mut h, &mut me, "generate_svg", json!({ "prompt": "A cat" }));
    assert!(failed && why.contains("No service that draws"), "{why}");
    assert!(asked.try_recv().is_err());
    let _ = std::fs::remove_dir_all(home);
}
