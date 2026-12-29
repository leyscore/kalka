// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The contents of a site on screen, on a shop that is nowhere: its products and articles as its tool has them, and the
//! elements of its page that show them. `KALKA_SHOTS=folder` keeps a picture of each step, in both themes.
use super::contents::Msg;
use super::screens::{Bakery, calm, moulin, shot, until, window};
use crate::{Kalka, t};
use kalka_sites::model::*;
use kalka_sites::{Money, Trouble};
use kalka_ui::{Harness, Key, Mods};
use std::collections::BTreeMap;
use std::io::{Read, Write as _};
use std::sync::{Arc, Mutex};

fn on(m: Msg) -> crate::Msg {
    crate::Msg::Build(super::Msg::Contents(m))
}
const ARTICLE: &str = "<p>Notre levain a <strong>vingt ans</strong>. Il lève la nuit, <em>sans se presser</em>, et c’est lui qui donne au pain son goût et sa <a href=\"/croute\">croûte</a>.</p>\n<h2>Ce qu’il change</h2>\n<ul><li>Une mie qui se garde quatre jours</li><li>Un goût plus rond<ul><li>avec le seigle surtout</li></ul></li></ul>\n<figure><img src=\"PLACE/3.png\" alt=\"La miche\"></figure>\n<blockquote><p>Le temps est notre seul ingrédient secret.</p></blockquote>\n<h3>Chez vous</h3>\n<ol><li>Nourrissez-le la veille</li><li>Pétrissez peu</li></ol>";
/// The bakery with its shelves.
struct Shop {
    bakery: Bakery,
    tool: &'static str,
    at: String,
    items: BTreeMap<String, Item>,
    /// The field each piece of a line of products shows, or nothing.
    shown: BTreeMap<String, Option<String>>,
    /// What was asked of them.
    asked: Arc<Mutex<Vec<(String, Option<String>)>>>,
}
fn field(id: &str, name: &str, value: Value) -> Field {
    Field { id: id.into(), name: name.into(), value, ..Field::default() }
}
impl Shop {
    fn new(tool: &'static str) -> Shop {
        let at = pictures();
        let there = |n: usize| There { id: n.to_string(), address: format!("{at}/{n}.png"), alt: String::new() };
        let euros = |p: &str| Value::Price(p.into(), "EUR".into());
        let status = || Value::Choice("publish".into(), vec![("draft".into(), "Draft".into()), ("publish".into(), "Published".into())]);
        let kinds: Vec<(String, String)> = ["Bread", "Cakes", "Christmas"].iter().map(|k| (k.to_lowercase(), k.to_string())).collect();
        let mut items = BTreeMap::new();
        for (i, (name, price, stock)) in [("Pain de campagne", "6.50", 24.0), ("Tourte de seigle", "7.80", 12.0), ("Brioche au beurre", "9.00", 8.0), ("Baguette de tradition", "1.40", 60.0), ("Panettone aux agrumes", "28.00", 5.0), ("Fougasse aux olives", "4.20", 18.0), ("Miche de sarrasin", "8.10", 9.0)].into_iter().enumerate() {
            let id = format!("p{i}");
            let mut it = Item { id: id.clone(), list: "product".into(), title: name.into(), address: format!("{at}/{id}"), edit: format!("{at}/admin/{id}"), version: "1".into(), ..Item::default() };
            it.fields = vec![
                field("picture", "Picture", Value::Picture(Some(there(i)))),
                field("title", "Title", Value::Text(name.into())),
                field("price", "Price", euros(price)),
                field("stock", "Stock", Value::Number(Some(stock))),
                field("description", "Description", Value::Rich("<p>Farine de la vallée, levain de vingt ans, croûte <strong>bien cuite</strong>.</p><p>Se garde quatre jours.</p>".into())),
                field("kinds", "Tags", Value::Several(vec!["bread".into()], kinds.clone())),
                field("status", "Status", status()),
                field("featured", "Visible", Value::Yes(true)),
                field("until", "Date", Value::Date("2026-12-31".into())),
                field("gallery", "Pictures", Value::Pictures(vec![there(i), there(i + 1)])),
                Field { from: vec!["product".into()], ..field("beside", "Products", Value::Items(vec![("p1".into(), "Tourte de seigle".into())])) },
                Field { fixed: true, ..field("seen", "Theme", Value::Other("Moulin 2".into())) },
            ];
            if i == 4 {
                it.fields.retain(|f| f.id != "price" && f.id != "stock");
                it.options = vec![Options { name: "Taille".into(), values: vec!["500 g".into(), "1 kg".into()] }, Options { name: "Glaçage".into(), values: vec!["Nature".into(), "Amandes".into()] }];
                for (size, price) in [("500 g", "18.00"), ("1 kg", "28.00")] {
                    for top in ["Nature", "Amandes"] {
                        let v = format!("p4-{}{}", size.len(), top.len());
                        let options = vec![("Taille".to_string(), size.to_string()), ("Glaçage".to_string(), top.to_string())];
                        it.variants.push(Variant { id: v.clone(), options, price: Money::read(price, "EUR"), stock: Some(4), ..Variant::default() });
                        let fields = vec![field("price", "Price", euros(price)), field("before", "Price before the sale", euros("")), field("stock", "Stock", Value::Number(Some(4.0))), field("sku", "SKU", Value::Text(v.to_uppercase()))];
                        items.insert(v.clone(), Item { id: v, list: "variant".into(), title: format!("{name}, {size}"), version: "1".into(), fields, ..Item::default() });
                    }
                }
            }
            items.insert(id, it);
        }
        for (i, name) in ["Pourquoi le levain", "La farine de la vallée"].iter().enumerate() {
            let id = format!("a{i}");
            let body = if i == 0 { ARTICLE.replace("PLACE", &at) } else { "<table><tr><td>Un tableau</td></tr></table>".into() };
            let cover = Value::Picture(if i == 0 { Some(there(9)) } else { None });
            let fields = vec![field("title", "Title", Value::Text(name.to_string())), field("picture", "Picture", cover), field("body", "Body", Value::Rich(body)), field("excerpt", "Excerpt", Value::Text("Une farine, de l’eau, du temps.".into())), field("date", "Date", Value::Moment("2026-12-20 08:30:00".into()))];
            items.insert(id.clone(), Item { id, list: "post".into(), title: name.to_string(), version: "1".into(), fields, ..Item::default() });
        }
        let shown = [("picture", "0"), ("title", "1"), ("price", "2")].into_iter().map(|(f, n)| (format!("10.0.{n}"), Some(f.to_string()))).chain([("10.0.3".to_string(), None), ("10.0.4".to_string(), None)]).collect();
        Shop { bakery: Bakery::new(), tool, at, items, shown, asked: Default::default() }
    }
    fn brief(&self, i: &Item) -> Brief {
        let of = |id: &str| i.fields.iter().find(|f| f.id == id).map(|f| &f.value);
        let price = match of("price") {
            Some(Value::Price(p, c)) => Money::read(p, c),
            _ => i.variants.first().and_then(|v| v.price.clone()),
        };
        let picture = match of("picture") {
            Some(Value::Picture(Some(p))) => p.address.clone(),
            _ => String::new(),
        };
        Brief { id: i.id.clone(), title: i.title.clone(), draft: matches!(of("status"), Some(Value::Choice(c, _)) if c == "draft"), address: i.address.clone(), price, picture, ..Brief::default() }
    }
}
/// Pictures of this computer: warm squares, one for each number.
fn pictures() -> String {
    let door = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", door.local_addr().unwrap());
    kalka_here::thread::spawn(move || {
        for mut s in door.incoming().flatten() {
            let mut b = [0; 2048];
            let n = s.read(&mut b).unwrap_or(0);
            let ask = String::from_utf8_lossy(&b[..n]).into_owned();
            let i: u32 = ask.split(['/', '.']).nth(1).and_then(|p| p.parse().ok()).unwrap_or(0);
            let bytes = png(i);
            let _ = s.write_all(format!("HTTP/1.1 200 OK\r\ncontent-type: image/png\r\ncontent-length: {}\r\nconnection: close\r\n\r\n", bytes.len()).as_bytes());
            let _ = s.write_all(&bytes);
        }
    });
    at
}
fn png(i: u32) -> Vec<u8> {
    let i = i as f32;
    let picture = image::RgbImage::from_fn(200, 200, |x, y| {
        let (dx, dy) = (x as f32 - 100.0 - 12.0 * (i * 2.1).sin(), (y as f32 - 104.0) * (1.0 + 0.5 * (i * 1.3).sin().abs()));
        let far = (dx * dx + dy * dy).sqrt();
        let crust = 0.72 + 0.28 * ((dx + dy) * 0.12).sin().abs();
        let part = if far < 74.0 { crust * (1.0 - far / 210.0) } else { 0.0 };
        let mix = |bread: f32, table: f32| if far < 74.0 { bread * part } else { table - far * 0.12 };
        image::Rgb([mix(236.0, 246.0) as u8, mix(172.0 - i * 6.0, 236.0) as u8, mix(104.0 - i * 5.0, 218.0) as u8])
    });
    let mut out = std::io::Cursor::new(vec![]);
    picture.write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}
impl Platform for Shop {
    fn site(&mut self) -> Result<Site, Trouble> {
        let mut s = self.bakery.site()?;
        let list = |id: &str, name: &str, count, grows| List { id: id.into(), name: name.into(), count, grows };
        s.lists.truncate(1);
        if self.tool == "wix" {
            s.lists.clear()
        }
        s.lists.extend([list("product", "Products", 7, true), list("post", "Articles", 2, true)]);
        (s.tool, s.address) = (self.tool.into(), self.at.clone());
        Ok(s)
    }
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble> {
        if list == "page" {
            return self.bakery.list(list, search, page);
        }
        let items = self.items.values().filter(|i| i.list == list && i.title.to_lowercase().contains(&search.to_lowercase())).map(|i| self.brief(i)).collect();
        Ok(Briefs { items, pages: 1 })
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        self.items.get(id).cloned().ok_or(Trouble::Refused("gone".into(), String::new()))
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        assert!(self.tool != "wix", "it has no page to open");
        let mut page = Page { read: self.at.clone(), ..self.bakery.open(item)? };
        let Some((before, after)) = page.html.as_deref().and_then(|h| h.split_once("<form")).map(|(a, b)| (a.to_string(), b.to_string())) else { return Ok(page) };
        let mut lines = String::new();
        for i in self.items.values().filter(|i| i.list == "product").take(3) {
            let said = |at: &str| {
                let Some(f) = &self.shown[at] else { return ("Frais du jour".to_string(), String::new()) };
                let v = &i.fields.iter().find(|x| x.id == *f).unwrap().value;
                (if let Value::Picture(Some(p)) = v { p.address.clone() } else { super::contents::short(v) }, format!(" data-kalka-field=\"{}#{f}\"", i.id))
            };
            let one = |at: &str, tag: &str| {
                let (words, field) = said(at);
                format!("<{tag} data-kalka-from=\"home@{at}\"{field}>{words}</{tag}>")
            };
            let (picture, field) = said("10.0.0");
            lines += &format!("<article class=\"card\" data-kalka-from=\"home@10.0\"><img style=\"width:100%;height:190px;object-fit:cover;border-radius:12px\" data-kalka-from=\"home@10.0.0\"{field} src=\"{picture}\">{}{}{}<img style=\"width:40px;height:40px;border-radius:20px\" data-kalka-from=\"home@10.0.4\" src=\"{}/3.png\"></article>", one("10.0.1", "h3"), one("10.0.2", "p"), one("10.0.3", "p"), self.at);
            page.parts.insert(i.id.clone(), Part { title: i.title.clone(), list: "product".into(), version: "1".into(), touches: Some(1), fields: i.fields.iter().map(|f| Field { binds: !matches!(f.value, Value::Rich(_)), ..f.clone() }).collect(), ..Part::default() });
        }
        page.html = Some(format!("{before}<section class=\"grid\" data-kalka-from=\"home@10\">{lines}</section><form{after}"));
        let home = &mut page.parts.get_mut("home").unwrap().pieces;
        home.insert("10".into(), Piece { repeats: Some(Repeat { list: "product".into(), count: 3, ..Repeat::default() }), ..Piece::default() });
        home.insert("10.0".into(), Piece::default());
        for (at, f) in &self.shown {
            let words = (at == "10.0.3" && f.is_none()).then(|| "Frais du jour".to_string());
            home.insert(at.clone(), Piece { words, shows: f.clone(), frees: f.is_some(), takes: if ["10.0.0", "10.0.4"].contains(&at.as_str()) { Takes::Picture } else { Takes::Words }, ..Piece::default() });
        }
        Ok(page)
    }
    fn add(&mut self, _: &mut Page, _: &str) -> Result<(), Trouble> {
        Ok(())
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        self.bakery.create(list, title)
    }
    fn vary(&mut self, item: &str, options: &[(String, String)]) -> Result<Change, Trouble> {
        self.bakery.vary(item, options)
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        let one = |e: &Edit| match (&e.on, &e.what) {
            (Origin::Piece { at, .. }, What::Show(f)) => {
                let p = &page.parts["home"].pieces[at];
                let known = |f: &String| page.parts.values().flat_map(|p| &p.fields).any(|x| x.id == *f && matches!(x.value, Value::Picture(_)) == (p.takes == Takes::Picture));
                if f.as_ref().map_or(p.frees, known) { self.bakery.plan(page, std::slice::from_ref(e)).remove(0) } else { Err(Cannot::Value) }
            }
            _ => self.bakery.plan(page, std::slice::from_ref(e)).remove(0),
        };
        edits.iter().map(one).collect()
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        for e in edits {
            if let (Origin::Piece { at, .. }, What::Show(f)) = (&e.on, &e.what) {
                self.shown.insert(at.clone(), f.clone());
                self.asked.lock().unwrap().push((at.clone(), f.clone()))
            }
        }
        self.bakery.send(page, edits)
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        self.bakery.changes(live)
    }
    fn publish(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.bakery.publish(change, over)
    }
    fn undo(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.bakery.undo(change, over)
    }
    fn discard(&mut self, change: &str) -> Result<(), Trouble> {
        self.bakery.discard(change)
    }
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        self.bakery.upload(name, bytes, alt)
    }
}
/// The same, with a way to make a page.
pub(super) fn shop_that_grows(h: &mut Harness<Kalka>) {
    let mut s = Shop::new("wordpress");
    s.bakery.makers = vec![("page".into(), "Page".into())];
    opened(h, s)
}
pub(super) fn shop(h: &mut Harness<Kalka>, tool: &'static str) {
    opened(h, Shop::new(tool))
}
fn opened(h: &mut Harness<Kalka>, s: Shop) {
    h.app.open_site(moulin(), Box::new(s));
    until(h, "the site", |k| k.site().is_some_and(|o| o.is_ready() && o.busy.is_none()));
    calm(h)
}
fn quiet(h: &mut Harness<Kalka>) {
    until(h, "what is read", |k| k.site().is_some_and(|o| o.busy.is_none() && o.contents.listing.is_none() && o.contents.reading.is_none()));
    calm(h)
}
fn click(h: &mut Harness<Kalka>, words: &str) {
    quiet(h);
    h.click_text(words);
    quiet(h)
}
fn tip(h: &mut Harness<Kalka>, words: &'static str) {
    quiet(h);
    let r = h.tipped(t(words)).unwrap_or_else(|| panic!("no {words}"));
    h.click(r.x + r.w / 2.0, r.y + r.h / 2.0);
    quiet(h)
}
#[test]
fn contents_are_looked_at_and_written_in_their_tool() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    let went: Arc<Mutex<Vec<String>>> = Default::default();
    let to = went.clone();
    h.app.browse = Arc::new(move |at| {
        to.lock().unwrap().push(at.into());
        true
    });
    shop(&mut h, "wordpress");
    click(&mut h, t("Products"));
    assert!(h.app.sees_contents() && h.sees("Tourte de seigle"));
    shot(&mut h, "31-list");
    click(&mut h, "Pain de campagne");
    kalka_here::thread::sleep(std::time::Duration::from_millis(300));
    quiet(&mut h);
    shot(&mut h, "32-sheet");
    assert!(h.sees(&super::contents::price("6.50", "EUR")) && h.sees(&super::contents::said_day("2026-12-31")));
    // Its long name is that of the button, whatever the language.
    click(&mut h, &crate::words::say("Open in {0}", &[&"WordPress"]));
    assert!(went.lock().unwrap().iter().any(|a| a.ends_with("/admin/p0")), "{went:?}");
    assert_eq!(h.app.site().unwrap().count(), 0);
    click(&mut h, "Panettone aux agrumes");
    assert!(h.sees("500 g, Nature") && h.sees(&super::contents::price("28.00", "EUR")));
    shot(&mut h, "40-product");
    // An article has no such address here: nothing leads there.
    click(&mut h, t("Articles"));
    click(&mut h, "Pourquoi le levain");
    shot(&mut h, "44-article");
    assert!(!h.sees(&crate::words::say("Open in {0}", &[&"WordPress"])));
    h.send(on(Msg::Search("farine".into())));
    quiet(&mut h);
    assert!(h.sees("La farine de la vallée"));
    h.send(on(Msg::Search("rien".into())));
    quiet(&mut h);
    assert!(h.sees(t("Nothing has this name")));
    // Back to the page, by Escape: the sheet first.
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    quiet(&mut h);
    assert!(!h.app.sees_contents())
}

/// The elements that come from this piece, and what each says.
fn all(h: &Harness<Kalka>, at: &str) -> Vec<(kalka_doc::Id, String)> {
    let d = &h.app.now().edit.doc;
    d.walk(d.pages()[0].body).filter(|i| d.attr(*i, kalka_doc::Name::of(FROM)) == at).map(|i| (i, d.text_of(i).trim().to_string())).collect()
}
fn said(h: &Harness<Kalka>, at: &str) -> Vec<String> {
    all(h, at).into_iter().map(|a| a.1).collect()
}
fn pick(h: &mut Harness<Kalka>, id: kalka_doc::Id) {
    h.app.now_mut().edit.pick([id]);
    quiet(h)
}

#[test]
fn an_element_shows_a_field_of_each_product() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    let s = Shop::new("wordpress");
    let asked = s.asked.clone();
    opened(&mut h, s);
    let names = said(&h, "home@10.0.1");
    assert_eq!(names, ["Pain de campagne", "Tourte de seigle", "Brioche au beurre"]);
    // A name is written in the tool: nobody types in it here, and what comes all the same is not sent.
    let title = all(&h, "home@10.0.1")[0].0;
    pick(&mut h, title);
    assert!(!h.app.now().edit.can_write() && h.sees(t("Data")));
    shot(&mut h, "50-given");
    h.app.now_mut().edit.doc.set_words(title, "Mine");
    quiet(&mut h);
    let o = h.app.site().unwrap();
    assert_eq!((o.count(), o.good().len()), (1, 0));
    assert!(matches!(o.leaf.plans[..], [Err(Cannot::Written)]));
    h.send(crate::Msg::Do(crate::Command::Undo));
    quiet(&mut h);
    // Its look is ours.
    h.app.now_mut().edit.doc.set_style(title, "color", "#123456");
    quiet(&mut h);
    assert_eq!(h.app.site().unwrap().good().len(), 1);
    h.send(crate::Msg::Do(crate::Command::Undo));
    quiet(&mut h);
    // Words of its own become the stock of each, in one step.
    let free = all(&h, "home@10.0.3")[1].0;
    pick(&mut h, free);
    assert!(h.app.now().edit.can_write());
    shot(&mut h, "51-own");
    h.click_text(t("None"));
    quiet(&mut h);
    shot(&mut h, "52-fields");
    h.click_text(t("Stock"));
    quiet(&mut h);
    assert_eq!(said(&h, "home@10.0.3"), ["24", "12", "8"]);
    assert_eq!(h.app.site().unwrap().count(), 1);
    shot(&mut h, "53-bound");
    h.send(crate::Msg::Do(crate::Command::Undo));
    quiet(&mut h);
    assert_eq!(said(&h, "home@10.0.3"), ["Frais du jour"; 3]);
    assert_eq!(h.app.site().unwrap().count(), 0);
    let bind = |f: Option<&str>| crate::Msg::Build(super::Msg::Bind(f.map(Into::into)));
    // A picture comes before it is shown, and is there for good.
    let round = all(&h, "home@10.0.4")[1].0;
    pick(&mut h, round);
    h.send(bind(Some("picture")));
    until(&mut h, "the pictures", |k| k.site().is_some_and(|o| o.pictures.is_none() && o.count() == 1));
    let src = h.app.now().edit.doc.attr(round, kalka_doc::name::SRC).to_string();
    assert!(src.strip_prefix("../").is_some_and(|f| h.app.now().files.has(f)), "{src}");
    quiet(&mut h);
    shot(&mut h, "55-pictures");
    h.send(crate::Msg::Do(crate::Command::Undo));
    quiet(&mut h);
    // Another one, then the one it had: there is nothing to send.
    pick(&mut h, title);
    h.send(bind(Some("price")));
    quiet(&mut h);
    assert_eq!(said(&h, "home@10.0.1")[0], super::contents::price("6.50", "EUR"));
    h.send(bind(Some("title")));
    quiet(&mut h);
    assert_eq!((said(&h, "home@10.0.1"), h.app.site().unwrap().count()), (names, 0));
    // Sent, and read again.
    let free = all(&h, "home@10.0.3")[0].0;
    pick(&mut h, free);
    h.send(bind(Some("price")));
    quiet(&mut h);
    h.send(crate::Msg::Build(super::Msg::Review(true)));
    quiet(&mut h);
    shot(&mut h, "54-review");
    click(&mut h, t("Send"));
    until(&mut h, "what was sent", |k| k.site().is_some_and(|o| o.busy.is_none() && !o.waiting.is_empty()));
    quiet(&mut h);
    assert_eq!(*asked.lock().unwrap(), [("10.0.3".to_string(), Some("price".to_string()))]);
    assert_eq!(said(&h, "home@10.0.3")[1], super::contents::price("7.80", "EUR"));
    // The content it speaks of.
    let title = all(&h, "home@10.0.1")[1].0;
    pick(&mut h, title);
    tip(&mut h, "See the content");
    quiet(&mut h);
    assert!(h.app.sees_contents() && h.app.site().unwrap().contents.item.as_deref() == Some("p1"));
}

#[test]
fn a_site_without_pages_opens_on_its_contents() {
    let Some(mut h) = window(900.0, 560.0) else { return };
    shop(&mut h, "wix");
    quiet(&mut h);
    assert!(h.app.sees_contents() && h.sees("Brioche au beurre") && !h.sees(t("Pages")));
    click(&mut h, "Brioche au beurre");
    shot(&mut h, "48-small");
    h.send(crate::Msg::Do(crate::Command::Wide));
    h.app.panel = Some(crate::rail::Panel::Layers);
    quiet(&mut h);
    shot(&mut h, "49-small-wide");
}

/// Every list of a real site opened, then its first contents.
pub(super) fn contents_seen(h: &mut Harness<Kalka>, name: &str) {
    let lists: Vec<(String, String)> = super::kinds_of(&h.app.site().unwrap().site).map(|l| (l.id.clone(), l.name.clone())).collect();
    assert!(!lists.is_empty(), "it has contents");
    for (n, (id, words)) in lists.iter().enumerate() {
        h.send(on(Msg::List(id.clone())));
        quiet(h);
        let o = h.app.site().unwrap();
        assert_eq!(o.contents.problem, None, "{words}");
        eprintln!("{words}: {:?}", o.contents.rows.iter().map(|r| r.title.as_str()).collect::<Vec<_>>());
        shot(h, &format!("{name}-5-list-{n}"));
        let Some(first) = first_of(h) else { continue };
        h.send(on(Msg::Item(Some(first.clone()))));
        quiet(h);
        let o = h.app.site().unwrap();
        assert_eq!(o.contents.problem, None, "{words}");
        let sheet = o.contents.sheets.get(&first).expect("a sheet");
        eprintln!("  {} {:?}", sheet.edit, sheet.fields.iter().map(|f| (f.id.as_str(), f.name.as_str(), &f.value)).collect::<Vec<_>>());
        shot(h, &format!("{name}-6-sheet-{n}"))
    }
}
fn first_of(h: &Harness<Kalka>) -> Option<String> {
    h.app.site()?.contents.rows.first().map(|r| r.id.clone())
}

#[test]
fn a_name_that_is_a_button_elsewhere_stays_as_the_site_gives_it() {
    crate::words::speak("fr");
    let all = ["Post", "Cover", "Blog posts", "Cover image"].map(super::contents::told);
    crate::words::speak("en");
    assert_eq!(all, ["Post", "Cover", "Articles du blog", "Image de couverture"])
}

#[test]
fn the_tab_in_front_is_a_part_of_what_it_shows() {
    let Some(mut h) = window(1440.0, 900.0) else { return };
    let tab = |h: &mut Harness<Kalka>, name: &str| {
        let mut d = kalka_files::blank();
        kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
        d.name = name.into();
        h.app.add(crate::Tab::new(d, None));
        h.wait(0.6);
    };
    h.host.set_frame_buttons(72.0, 0.0);
    h.wait(0.6);
    shot(&mut h, "79-one");
    h.send(crate::Msg::Home(crate::home::Msg::Show(crate::home::Place::Home)));
    h.wait(0.6);
    shot(&mut h, "79-one-home");
    tab(&mut h, "Boulangerie");
    h.wait(0.6);
    shot(&mut h, "80-two");
    h.send(crate::Msg::Home(crate::home::Msg::Show(crate::home::Place::Home)));
    h.wait(0.6);
    shot(&mut h, "80-two-home");
    h.app.own.prefs.set(|p| p.folded = true);
    h.wait(0.6);
    shot(&mut h, "80-two-folded");
    h.app.own.prefs.set(|p| p.folded = false);
    let last = h.app.tabs.len() - 1;
    h.send(crate::Msg::TopBar(crate::top_bar::Msg::Show(last)));
    h.wait(0.6);
    shop(&mut h, "wordpress");
    shot(&mut h, "81-site");
    quiet(&mut h);
    click(&mut h, t("Articles"));
    quiet(&mut h);
    shot(&mut h, "82-list");
    for name in ["Accueil", "Carte d’hiver", "Affiche du marché", "Étiquettes", "Menu", "Fiche recette", "Livre d’or", "Emballages", "Vitrine"] {
        tab(&mut h, name)
    }
    h.wait(0.6);
    assert_eq!(h.app.tabs.len(), 12);
    shot(&mut h, "83-twelve");
    let i = h.app.tabs.iter().position(|t| t.name() == "Accueil").unwrap();
    h.send(crate::Msg::TopBar(crate::top_bar::Msg::Show(i)));
    h.wait(0.6);
    h.wait(0.6);
    shot(&mut h, "84-middle");
    h.send(crate::Msg::Home(crate::home::Msg::Show(crate::home::Place::Home)));
    h.wait(0.6);
    shot(&mut h, "85-home");
    h.send(crate::Msg::TopBar(crate::top_bar::Msg::Show(i)));
    h.send(crate::Msg::Do(crate::Command::Wide));
    h.wait(0.8);
    shot(&mut h, "86-wide");
}
