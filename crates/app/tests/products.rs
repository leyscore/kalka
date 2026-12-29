// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Products of a shop in a design, with a shop of this computer.
use kalka_app::{Command, Kalka, Tab};
use kalka_doc::{Id, name};
use kalka_ui::{Harness, Key, Mods};
use serde_json::json;
use std::io::{BufRead, BufReader, Write};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

const NAMES: [(&str, &str, Option<&str>, u32); 8] = [
    ("Wool runner", "110.00", None, 0xc9b79c), ("Canvas sneaker", "85.00", Some("98.00"), 0x7d9aa8), ("Trail shoe", "135.00", None, 0x5f7350), ("Leather boot", "210.00", None, 0x7a4b32),
    ("Slip-on", "72.50", None, 0xd98f70), ("Rain boot", "95.00", Some("120.00"), 0xe0b43c), ("Sandal", "49.00", None, 0xb5a7c9), ("Kids runner", "60.00", None, 0xd46a7e),
];

/// A shop as those of Shopify answer. When `later`, prices are higher and the last product is gone.
fn shop(later: Arc<AtomicBool>) -> String {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let here = at.clone();
    std::thread::spawn(move || {
        for mut s in l.incoming().flatten() {
            let (here, later) = (here.clone(), later.clone());
            std::thread::spawn(move || {
                let mut r = BufReader::new(s.try_clone().unwrap());
                let mut first = String::new();
                r.read_line(&mut first).unwrap();
                let mut h = String::new();
                while r.read_line(&mut h).is_ok_and(|n| n > 2) {
                    h.clear()
                }
                let path = first.split(' ').nth(1).unwrap_or("").to_string();
                let more = later.load(Ordering::SeqCst);
                let body: Option<Vec<u8>> = if path.starts_with("/products.json") {
                    let all: Vec<_> = NAMES.iter().take(if more { 7 } else { 8 }).enumerate().map(|(i, n)| {
                        let price = if more { format!("{}.90", n.1.split('.').next().unwrap()) } else { n.1.to_string() };
                        json!({ "id": 100 + i, "title": n.0, "body_html": "<p>Made to last, with a sole that can be replaced. Free returns.</p>", "variants": [{ "price": price, "compare_at_price": n.2, "available": i != 4 }], "images": [{ "src": format!("{here}/p/{i}.png") }] })
                    }).collect();
                    Some(json!({ "products": all }).to_string().into())
                } else if path == "/cart.js" {
                    Some(json!({ "currency": "EUR" }).to_string().into())
                } else {
                    path.strip_prefix("/p/").and_then(|p| p.split('.').next()?.parse::<usize>().ok()).map(|i| {
                        let [_, r, g, b] = NAMES[i].3.to_be_bytes();
                        let i = image::RgbImage::from_fn(600, 600, |x, y| {
                            let far = ((x as f32 - 300.0).powi(2) / 4.0 + (y as f32 - 340.0).powi(2)).sqrt();
                            if far < 100.0 { image::Rgb([r, g, b]) } else { image::Rgb([244, 243, 240]) }
                        });
                        let mut out = std::io::Cursor::new(vec![]);
                        i.write_to(&mut out, image::ImageFormat::Png).unwrap();
                        out.into_inner()
                    })
                };
                let (status, body) = body.map_or(("404 Not Found", vec![]), |b| ("200 OK", b));
                let _ = write!(s, "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", body.len());
                let _ = s.write_all(&body);
            });
        }
    });
    at
}

const CARD: &str = r##"<div data-kalka-name="Card" style="display: flex; flex-direction: column; gap: 8px; width: 220px; font-family: Geist"><div data-kalka-name="Photo" style="height: 220px; border-radius: 16px; background-color: #e9e6ff"></div><p data-kalka-name="Name" style="margin: 0; font-size: 18px; font-weight: 600">Product name</p><p data-kalka-name="About" style="margin: 0; font-size: 13px; color: #666666">A short description of this product goes here.</p><div style="display: flex; gap: 8px"><p style="margin: 0; font-size: 16px; color: #5b3df5">29 €</p><p style="margin: 0; font-size: 16px; color: #999999; text-decoration: line-through">39 €</p></div></div>"##;

fn open() -> Option<(Harness<Kalka>, Id)> {
    let mut d = kalka_files::blank();
    let b = kalka_files::add_artboard(&mut d, 0, "Shop", (0.0, 0.0, 820.0, 560.0));
    d.read_nodes(&format!("<h1 style=\"margin: 32px 40px 24px; font-family: Geist; font-size: 40px\">New this week</h1><div data-kalka-name=\"Grid\" style=\"display: flex; gap: 40px; padding: 0 40px\">{CARD}{CARD}{CARD}</div>"), b);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some((h, b))
}
fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
/// `KALKA_SHOTS=folder`: a picture of the step, in both themes.
fn shot(h: &mut Harness<Kalka>, name: &str) {
    let Ok(folder) = std::env::var("KALKA_SHOTS") else { return };
    for (theme, end) in [(kalka_prefs::Theme::Dark, "dark"), (kalka_prefs::Theme::Light, "light")] {
        h.app.own.prefs.set(|p| p.theme = theme);
        h.scale = 2.0;
        for _ in 0..4 {
            h.pixels();
            h.wait(0.1);
            std::thread::sleep(std::time::Duration::from_millis(60))
        }
        h.shot(&format!("{folder}/{name}-{end}.png"))
    }
    h.scale = 1.0;
    h.frame()
}
fn words(h: &Harness<Kalka>, id: Id) -> String {
    h.app.now().edit.doc.text_of(id).replace(['\u{a0}', '\u{202f}'], " ")
}
fn wait_for(h: &mut Harness<Kalka>, words: &str) {
    for _ in 0..200 {
        // It may be on screen by a frame nobody waits for.
        let mut turns = 0;
        h.until(|_| {
            turns += 1;
            turns > 2
        });
        h.frame();
        if h.sees(words) {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(10))
    }
    if std::env::var("KALKA_SHOTS").is_ok() {
        h.shot("/tmp/shots/failed.png")
    }
    panic!("{words} never came")
}
fn ask(h: &mut Harness<Kalka>) {
    h.send(kalka_app::Msg::Do(Command::Products));
    h.frame()
}

#[test]
fn a_shop_is_connected_and_its_products_fill_the_cards() {
    let Some((mut h, board)) = open() else { return };
    let later = Arc::new(AtomicBool::new(false));
    let at = shop(later.clone());
    calm(&mut h);
    h.app.now_mut().edit.pick([board]);
    h.frame();
    ask(&mut h);
    assert!(h.sees("Connect your shop"));
    shot(&mut h, "connect");
    h.type_text("shop");
    h.click_text("Connect");
    assert!(h.sees("This is not the address of a shop. It looks like shop.example.com."));
    h.click_text("shop");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text(&format!("{at}/collections/all"));
    h.key(Key::Enter, Mods::NONE);
    wait_for(&mut h, "Wool runner");
    assert!(h.sees("Wool runner") && h.sees("Sold out") && h.sees("Add 3 products"));
    assert!(h.app.own.prefs.shops.len() == 1 && h.app.own.prefs.shops[0].url == at);
    h.click_text("Trail shoe");
    h.click_text("Canvas sneaker");
    assert!(h.sees("Add 2 products"));
    h.click_text("Wool runner");
    std::thread::sleep(std::time::Duration::from_millis(400));
    shot(&mut h, "products");
    if let Ok(f) = std::env::var("KALKA_SHOTS") {
        for code in ["de", "fr", "ru"] {
            h.app.own.prefs.set(|p| p.language = code.into());
            h.wait(0.2);
            h.shot(&format!("{f}/products-{code}.png"))
        }
        h.app.own.prefs.set(|p| p.language = "en".into());
        h.frame()
    }
    let was = h.app.now().edit.doc.outer_html(board);
    h.click_text("Add 3 products");
    h.until(|k| !k.now().edit.doc.is_saved());
    calm(&mut h);
    // In the order they were ticked, in the look of the cards.
    let all = words(&h, board);
    assert!(all.contains("New this week") && all.contains("Trail shoe") && all.contains("135 €") && all.contains("98 €") && !all.contains("Product name") && !all.contains("29 €"), "{all}");
    assert!(all.find("Trail").unwrap() < all.find("Canvas").unwrap() && all.find("Canvas").unwrap() < all.find("Wool").unwrap());
    let html = h.app.now().edit.doc.outer_html(board);
    let file = html.split("url(").nth(1).unwrap().split(')').next().unwrap().trim_matches(['"', '&', '\'']).replace("quot;", "").trim_start_matches("../").to_string();
    assert!(h.app.now().files.has(&file), "{file}");
    assert_eq!(h.app.now().edit.picked().len(), 3);
    shot(&mut h, "filled");

    // Later, the shop changed its prices: they follow, and nothing else does.
    let name = h.app.now().edit.doc.walk(board).find(|i| h.app.now().edit.doc.attr(*i, name::KALKA_NAME) == "Name").unwrap();
    let text = h.app.now().edit.doc.children(name).next().unwrap();
    h.app.now_mut().edit.doc.set_text(text, "Our own words");
    later.store(true, Ordering::SeqCst);
    ask(&mut h);
    wait_for(&mut h, "Update the prices already in this document");
    h.click_text("Update the prices already in this document");
    assert!(h.sees("Prices up to date: 3."));
    let all = words(&h, board);
    assert!(all.contains("135,90 €") && all.contains("Our own words"), "{all}");
    h.click_text("Search products");
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    assert!(!h.sees("Search products"));
    for _ in 0..3 {
        h.app.now_mut().edit.undo();
    }
    assert_eq!(h.app.now().edit.doc.outer_html(board), was);
}

#[test]
fn with_nothing_selected_cards_are_made() {
    let Some((mut h, _)) = open() else { return };
    let at = shop(Default::default());
    h.app.own.prefs.set(|p| p.shops.push(kalka_prefs::Shop { url: at, ..Default::default() }));
    calm(&mut h);
    ask(&mut h);
    wait_for(&mut h, "Wool runner");
    h.type_text("runner");
    h.frame();
    h.frame();
    assert!(h.sees("Kids runner") && !h.sees("Trail shoe"));
    h.click_text("Wool runner");
    h.click_text("Kids runner");
    h.click_text("Add 2 products");
    h.until(|k| !k.now().edit.doc.is_saved());
    calm(&mut h);
    let t = h.app.now();
    let new = t.edit.one().unwrap();
    assert!(t.edit.doc.is_artboard(new) && words(&h, new).contains("110,00 €"));
    shot(&mut h, "made");
}

#[test]
fn shops_and_site_tools_are_in_the_settings() {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(kalka_files::blank(), None));
    let mut h = Harness::new(k, 1440.0, 1500.0);
    h.open_gpu();
    h.app.own.prefs.set(|p| p.shops.push(kalka_prefs::Shop { url: "https://www.shoes.example".into(), ..Default::default() }));
    h.key(Key::Char(','), Mods::CMD);
    h.click_text("MCP connections");
    h.wait(0.3);
    assert!(["Shopify", "shoes.example", "WordPress", "Webflow", "Lovable", "v0"].iter().all(|w| h.sees(w)));
    shot(&mut h, "settings");
    // Every word of the window, in a language that takes room.
    for code in ["de", "fr", "ja"] {
        h.app.own.prefs.set(|p| p.language = code.into());
        h.wait(0.3);
        if let Ok(f) = std::env::var("KALKA_SHOTS") {
            h.shot(&format!("{f}/settings-{code}.png"));
        }
    }
    h.app.own.prefs.set(|p| p.language = "en".into());
    h.frame();
    // The shop there is opens over the document, out of the settings.
    h.click_text("shoes.example");
    assert!(h.sees("Search products") && !h.sees("Connect more"));
}
