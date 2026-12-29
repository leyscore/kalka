// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Real products in a design: in the cards that are drawn already, which keep their look, or in new ones.
//!
//! A card is known by what it shows, a picture or a price beside a name, not by how its layers are called:
//! any design works. It keeps the product it shows in [`FROM`], so that its price can be read again later.
use crate::money::{instead, is_price};
use crate::{Product, Source};
use kalka_doc::{Doc, Id, NONE, escape_attr, escape_text, name, px};
use kalka_style::paint::set_fills;
use kalka_style::{Fill, Kind, Rules, Scale};

/// The attribute of a card: where its product is from, and which one it is.
const FROM: &str = "data-kalka-product";
/// The most cards made at once.
pub const MOST_CARDS: usize = 60;
/// The most layers a selection holds for cards to be looked for in it.
const MOST_LAYERS: usize = 10_000;

/// A product to show, and its picture as the document names it: `../assets/images/….jpg`. Without one the
/// picture of the design stays.
pub struct Put<'a> {
    pub product: &'a Product,
    pub picture: Option<String>,
}

/// Where a card shows each thing.
#[derive(Debug, PartialEq)]
pub struct Spot {
    pub card: Id,
    picture: Option<Id>,
    title: Option<Id>,
    about: Option<Id>,
    price: Option<Id>,
    was: Option<Id>,
}

impl Source {
    /// Its name in a document.
    fn key(&self) -> String {
        match self {
            Source::Shopify { shop } => format!("shopify {shop}"),
            Source::Woo { shop } => format!("woocommerce {shop}"),
            Source::Webflow { list } => format!("webflow {list}"),
        }
    }
}

/// The layers of a card, itself included and hidden ones too: a price can come back.
fn inside(d: &Doc, id: Id) -> impl Iterator<Item = Id> + '_ {
    d.walk(id).filter(|i| d.is_layer(*i))
}
fn is_struck(d: &Doc, id: Id, card: Id) -> bool {
    d.up(id).take_while(|i| *i != card).chain([id]).any(|i| matches!(d.node(i).tag(), "s" | "del" | "strike") || d.look(i, "text-decoration").contains("line-through") || d.look(i, "text-decoration-line").contains("line-through"))
        // Or the sentence is all one struck part.
        || d.walk(id).any(|i| matches!(d.node(i).tag(), "s" | "del"))
}
fn is_picture(d: &Doc, id: Id) -> bool {
    d.node(id).tag_name() == name::IMG || !d.is_text_layer(id) && (d.look(id, "background-image").contains("url(") || d.look(id, "background").contains("url("))
}
/// An empty box as high as a picture: designs are drawn with these before there are pictures.
fn is_blank_box(d: &Doc, id: Id) -> bool {
    let high = px(&d.look(id, "height")).or(px(&d.look(id, "min-height"))).is_some_and(|h| h >= 60.0) || !d.look(id, "aspect-ratio").is_empty();
    let only_ink = d.layers(id).all(|c| d.node(c).tag_name() == name::SVG);
    d.node(id).tag_name() == name::DIV && high && only_ink && d.text_of(id).trim().is_empty() && !d.is_text_layer(id)
}
/// How large the words of a layer are, by itself or what is around it.
fn size(d: &Doc, id: Id) -> f32 {
    let said = std::iter::once(id).chain(d.up(id)).find_map(|i| px(&d.look(i, "font-size")));
    said.unwrap_or(match d.node(id).tag() {
        "h1" => 32.0,
        "h2" => 24.0,
        "h3" => 19.0,
        _ => 16.0,
    })
}
/// The words of a button say what it does, not what is sold.
fn in_button(d: &Doc, id: Id, card: Id) -> bool {
    let is = |i: Id| d.node(i).tag() == "button" || d.attr(i, kalka_doc::Name::of("role")) == "button";
    let mut around = std::iter::once(id).chain(d.up(id)).take_while(|i| *i != card);
    around.any(|i| is(i) || !d.is_text_layer(i) && d.layers(i).count() == 1 && !d.look(i, "background-color").is_empty() && !d.look(i, "border-radius").is_empty())
}

/// What a card shows, `None` when it is no card.
fn look_at(d: &Doc, card: Id) -> Option<Spot> {
    let all: Vec<Id> = inside(d, card).collect();
    let words: Vec<Id> = all.iter().copied().filter(|i| d.is_text_layer(*i) && !d.text_of(*i).trim().is_empty()).collect();
    let (prices, words): (Vec<Id>, Vec<Id>) = words.into_iter().partition(|i| is_price(&d.text_of(*i)));
    let words: Vec<Id> = words.into_iter().filter(|i| *i != card && !in_button(d, *i, card)).collect();
    let price = prices.iter().copied().find(|i| !is_struck(d, *i, card)).or(prices.first().copied());
    let was = prices.iter().copied().find(|i| Some(*i) != price);
    let picture = all.iter().copied().find(|i| *i != card && is_picture(d, *i)).or_else(|| all.iter().copied().find(|i| *i != card && is_blank_box(d, *i))).or(Some(card).filter(|i| is_picture(d, *i)));
    // The first of the largest: a name comes before what is said of it.
    let title = words.iter().copied().fold(None, |best: Option<Id>, i| if best.is_none_or(|b| size(d, i) > size(d, b)) { Some(i) } else { best });
    let long = |i: &Id| d.text_of(*i).trim().chars().count() >= 30;
    let about = words.iter().copied().find(|i| Some(*i) != title && long(i));
    (title.is_some() && (picture.is_some() || price.is_some())).then_some(Spot { card, picture, title, about, price, was })
}
/// How many things a layer sells: prices beside each other are of one.
fn sells(d: &Doc, id: Id) -> (usize, usize) {
    let mut near: Vec<Option<Id>> = inside(d, id).filter(|i| d.is_text_layer(*i) && is_price(&d.text_of(*i))).map(|i| d.parent(i)).collect();
    near.dedup();
    (near.len(), inside(d, id).filter(|i| *i != id && (is_picture(d, *i) || is_blank_box(d, *i))).count())
}
fn search(d: &Doc, id: Id, out: &mut Vec<Spot>) {
    // One that shows a product already is a card whatever became of it.
    if d.has_attr(id, kalka_doc::Name::of(FROM)) {
        return out.extend(look_at(d, id));
    }
    let (prices, pictures) = sells(d, id);
    if prices == 0 && pictures == 0 {
        return;
    }
    // What only wraps a card is not the card: copies of it would come one under the other.
    let mut held = d.layers(id);
    if let (Some(only), None) = (held.next(), held.next())
        && sells(d, only) == (prices, pictures)
    {
        return search(d, only, out);
    }
    if prices <= 1 && pictures <= 1
        && let Some(s) = look_at(d, id)
    {
        return out.push(s);
    }
    d.layers(id).for_each(|c| search(d, c, out))
}

/// The cards of the selection, in the order of the page: the layers picked, or those they hold.
pub fn spots(d: &Doc, picked: &[Id]) -> Vec<Spot> {
    let mut all = vec![];
    // Who picks a whole document of thousands of layers does not mean its cards, and would wait for them.
    for id in picked.iter().copied().filter(|i| d.has(*i) && d.walk(*i).nth(MOST_LAYERS).is_none()) {
        let mut some = vec![];
        search(d, id, &mut some);
        // A page also has pictures beside a title that sell nothing.
        if some.len() > 1 {
            if some.iter().any(|s| s.price.is_some()) {
                some.retain(|s| s.price.is_some())
            } else {
                let near = |s: &Spot| some.iter().filter(|o| d.parent(o.card) == d.parent(s.card)).count();
                if let Some(home) = some.iter().max_by_key(|s| near(s)).map(|s| d.parent(s.card)) {
                    some.retain(|s| d.parent(s.card) == home)
                }
            }
        }
        // Several things in one, such as a page of one product with many pictures.
        if some.is_empty() {
            some.extend(look_at(d, id).filter(|s| s.price.is_some()))
        }
        all.append(&mut some)
    }
    all.retain(|s| d.artboard_of(s.card).is_some());
    let mut met = std::collections::HashSet::new();
    all.retain(|s| met.insert(s.card));
    all
}

/// The cards of a document that show products of this source, and the id of each.
pub fn from_shop(d: &Doc, from: &Source) -> Vec<(Id, String)> {
    let (name, key) = (kalka_doc::Name::of(FROM), from.key() + "#");
    d.pages().iter().flat_map(|p| d.walk(p.body)).filter_map(|i| Some((i, d.attr(i, name).strip_prefix(&*key)?.to_string()))).collect()
}

/// Puts products in cards, one each: `into` as [`spots`] gives them, or new ones on a page when it is
/// empty. One card alone is copied for the products after the first. Gives back the cards, inside a step
/// that the caller opened.
pub fn fill(d: &mut Doc, page: usize, into: &[Id], all: &[Put], from: &Source) -> Vec<Id> {
    let all = &all[..all.len().min(MOST_CARDS)];
    if all.is_empty() {
        return vec![];
    }
    let mut cards = into.to_vec();
    if cards.is_empty() {
        cards = grid(d, page, all)
    } else if cards.len() == 1 && all.len() > 1 && !d.is_artboard(cards[0]) {
        more(d, &mut cards, all.len())
    }
    cards.truncate(all.len());
    let rules = Rules::read(d.shown_sheets());
    for (card, p) in cards.iter().zip(all) {
        if let Some(s) = look_at(d, *card) {
            show(d, &rules, &s, p)
        }
        d.set_attr(*card, kalka_doc::Name::of(FROM), &format!("{}#{}", from.key(), p.product.id))
    }
    cards
}
/// Says something of a product, or hides what the design said: it keeps no word that is not true.
fn say(d: &mut Doc, at: Option<Id>, words: Option<String>) {
    let Some(id) = at else { return };
    match words.filter(|w| !w.is_empty()) {
        Some(w) => {
            if d.text_of(id) != w {
                d.set_words(id, &w)
            }
            if d.has_attr(id, name::HIDDEN) {
                d.remove_attr(id, name::HIDDEN)
            }
        }
        None if !d.has_attr(id, name::HIDDEN) => d.set_attr(id, name::HIDDEN, ""),
        None => {}
    }
}
fn prices(d: &mut Doc, s: &Spot, p: &Product) {
    for (at, m) in [(s.price, &p.price), (s.was, &p.was)] {
        let words = m.as_ref().zip(at).map(|(m, i)| instead(&d.text_of(i), m));
        say(d, at, words)
    }
}
fn show(d: &mut Doc, rules: &Rules, s: &Spot, put: &Put) {
    let p = put.product;
    say(d, s.title, Some(p.title.clone()));
    let long = s.about.map_or(0, |i| d.text_of(i).chars().count()).clamp(90, 400);
    say(d, s.about, Some(cut(&p.about, long)));
    prices(d, s, p);
    let (Some(id), Some(file)) = (s.picture, &put.picture) else { return };
    if d.node(id).tag_name() == name::IMG {
        d.set_attr(id, kalka_doc::Name::of("alt"), &p.title);
        // The other sizes are still of the old picture.
        for other in ["srcset", "sizes"].map(kalka_doc::Name::of) {
            if d.has_attr(id, other) {
                d.remove_attr(id, other)
            }
        }
    } else if s.card != id {
        // The sign that said a picture goes here.
        for sign in d.layers(id).filter(|c| d.node(*c).tag_name() == name::SVG).collect::<Vec<_>>() {
            d.remove(sign)
        }
    }
    let fit = if d.look(id, "object-fit") == "contain" || d.look(id, "background-size") == "contain" { Scale::Fit } else { Scale::Fill };
    set_fills(d, rules, id, &[Fill { kind: Kind::Image, image: file.clone(), scale: fit, ..Fill::default() }], (0.0, 0.0), &mut |f| f.image.clone())
}
/// The prices of a product in the card that shows it, and nothing else: the person may have written its name
/// their own way since. Inside a step that the caller opened.
pub fn price_again(d: &mut Doc, card: Id, p: &Product) {
    if let Some(s) = look_at(d, card) {
        prices(d, &s, p)
    }
}
/// The beginning of a text, at the end of a sentence or of a word.
fn cut(s: &str, most: usize) -> String {
    let Some((end, _)) = s.char_indices().nth(most) else { return s.into() };
    let some = &s[..end];
    match some.rfind(['.', '!', '?', '。']).filter(|i| *i > end / 3) {
        Some(i) => some[..i + some[i..].chars().next().map_or(1, char::len_utf8)].into(),
        None => format!("{}…", some.rfind(' ').map_or(some, |i| &some[..i]).trim_end_matches([',', ';', ' '])),
    }
}

/// Copies of a card after it, until there are `many`.
fn more(d: &mut Doc, cards: &mut Vec<Id>, many: usize) {
    let first = cards[0];
    let Some(home) = d.parent(first) else { return };
    // One that is placed by hand gives its copies their own places, beside it.
    let free = d.look(first, "position") == "absolute";
    let (left, wide) = (px(&d.look(first, "left")), px(&d.look(first, "width")));
    let mut last = first;
    for i in 1..many {
        let new = d.copy(first);
        let before = d.next(last).unwrap_or(NONE);
        d.insert(new, home, before);
        if let (true, Some(l), Some(w)) = (free, left, wide) {
            d.set_style(new, "left", &kalka_doc::px_text(l + (w + 24.0) * i as f32))
        }
        cards.push(new);
        last = new
    }
}

/// A new artboard at the right of the others, with a card for each product.
fn grid(d: &mut Doc, page: usize, all: &[Put]) -> Vec<Id> {
    const CARD: f32 = 280.0;
    const GAP: f32 = 24.0;
    const EDGE: f32 = 40.0;
    let across = all.len().clamp(1, 4);
    let rows = all.len().div_ceil(across) as f32;
    let body = d.pages()[page].body;
    let boards: Vec<Id> = d.layers(body).collect();
    let (mut x, mut y) = (0.0f32, None);
    for b in boards {
        let at = d.place(b);
        x = x.max(at.0 + px(&d.look(b, "width")).unwrap_or(1440.0) + 80.0);
        y = Some(y.map_or(at.1, |y: f32| y.min(at.1)))
    }
    let wide = across as f32 * (CARD + GAP) - GAP + EDGE * 2.0;
    let mut html = String::new();
    for p in all {
        let p = p.product;
        html.push_str("<div data-kalka-name=\"");
        escape_attr(&mut html, &p.title);
        html.push_str("\" style=\"display: flex; flex-direction: column; gap: 6px\"><div data-kalka-name=\"Picture\" style=\"width: 100%; height: 280px; margin-bottom: 8px; border-radius: 12px; background-color: #f3f3f3\"></div><p data-kalka-name=\"Name\" style=\"margin: 0; font-size: 16px; line-height: 22px; font-weight: 500; color: #171717\">");
        escape_text(&mut html, &p.title);
        html.push_str("</p>");
        if let Some(m) = &p.price {
            html.push_str("<div data-kalka-name=\"Prices\" style=\"display: flex; gap: 8px\">");
            let mut price = |name: &str, more: &str, m: &crate::Money| {
                html.push_str(&format!("<p data-kalka-name=\"{name}\" style=\"margin: 0; font-size: 15px; line-height: 20px; {more}\">"));
                escape_text(&mut html, &m.shown(""));
                html.push_str("</p>")
            };
            price("Price", "color: #525252", m);
            if let Some(w) = &p.was {
                price("Price before", "color: #a3a3a3; text-decoration: line-through", w)
            }
            html.push_str("</div>")
        }
        html.push_str("</div>")
    }
    let board = d.create("div");
    d.set_attr(board, name::KALKA_NAME, "Products");
    d.set_attr(board, name::STYLE, &format!("position: relative; width: {wide}px; min-height: {}px; box-sizing: border-box; padding: {EDGE}px; background-color: #ffffff; display: grid; grid-template-columns: repeat({across}, minmax(0, 1fr)); gap: 32px {GAP}px; align-content: start", rows * (CARD + 92.0) - 32.0 + EDGE * 2.0));
    d.read_nodes(&html, board);
    d.set_place(board, x, y.unwrap_or(0.0));
    d.insert(board, body, NONE);
    d.layers(board).collect()
}
