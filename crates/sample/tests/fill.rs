// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Designs as people draw them, and what they say once filled.
use kalka_doc::{Doc, Id, name};
use kalka_sample::rows::{Table, Target};
use kalka_sample::{By, Scenario, fill};

const BY: By = By { scenario: Scenario::Realistic, seed: 7, language: 0, today: 20_813 };

fn page(html: &str) -> (Doc, Id) {
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Screen", (0.0, 0.0, 800.0, 600.0));
    let board = d.layers(d.pages()[0].body).next().unwrap();
    d.read_nodes(html, board);
    d.start_history();
    (d, board)
}
/// The words of the texts under a layer that are seen, in order.
fn said(d: &Doc, id: Id) -> Vec<String> {
    d.walk(id).filter(|i| d.is_text_layer(*i) && !d.parent(*i).is_some_and(|p| d.is_text_layer(p)) && !d.up(*i).any(|u| d.has_attr(u, name::HIDDEN))).map(|i| d.text_of(i).trim().to_string()).collect()
}
fn filled(html: &str, by: By) -> (Vec<String>, Vec<String>) {
    let (mut d, board) = page(html);
    let before = said(&d, board);
    fill(&mut d, &[board], by);
    let after = said(&d, board);
    d.undo();
    assert_eq!(said(&d, board), before, "one step takes it all back");
    (before, after)
}
fn times(n: usize, html: &str) -> String {
    html.repeat(n)
}

const PRODUCT: &str = "<div><div style='height:200px'></div><h3>Blue mug</h3><p>A mug for coffee or for tea, in blue</p><p><b>$24.99</b> <s>$39.99</s></p><button>Add to cart</button></div>";
const REVIEW: &str = "<div><p data-kalka-name='Author'>Someone</p><p>4.5/5</p><p>Mar 3, 2026</p><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit sed do.</p><p>12 replies</p><p>ada@site.org</p></div>";

#[test]
fn each_card_shows_a_product_of_its_own() {
    let (_, a) = filled(&format!("<h1>Our shop</h1><div>{}</div>", times(3, PRODUCT)), BY);
    assert_eq!(a[0], "Our shop");
    let cards: Vec<&[String]> = a[1..].chunks(4).collect();
    assert_eq!(cards.len(), 3, "{a:?}");
    for c in &cards {
        assert!(c[0] != "Blue mug" && c[1] != cards[0][1] || c == &cards[0], "{c:?}");
        let prices: Vec<f64> = c[2].split_whitespace().map(|p| p.trim_start_matches('$').parse().unwrap()).collect();
        assert!(prices.len() == 2 && prices[0] < prices[1], "the old price is the higher one: {c:?}");
        assert!(c[2].ends_with(".99"), "{c:?}");
        assert_eq!(c[3], "Add to cart")
    }
    assert!(cards[0][0] != cards[1][0] && cards[1][0] != cards[2][0])
}

#[test]
fn a_review_is_of_one_person() {
    let (_, a) = filled(&times(2, REVIEW), BY);
    for c in a.chunks(6) {
        let address = c[5].split('@').next().unwrap();
        assert!(c[0].to_lowercase().starts_with(&address.split('.').next().unwrap()[..1]) && c[5].ends_with("@example.com"), "{c:?}");
        assert!(c[1].ends_with("/5") && c[2].contains("202") && c[4].ends_with(" replies"), "{c:?}")
    }
    assert!(a[0] != a[6] && a[3] != a[9]);
    assert_eq!(a, filled(&times(2, REVIEW), BY).1, "the same seed gives the same examples");
    assert_ne!(a, filled(&times(2, REVIEW), By { seed: 8, ..BY }).1)
}

#[test]
fn hard_cases_are_long_then_short_then_many() {
    let (_, a) = filled(&times(3, REVIEW), By { scenario: Scenario::Hard, ..BY });
    let c: Vec<&[String]> = a.chunks(6).collect();
    assert!(c[0][0].len() > 40 && c[0][3].len() > 150 && c[0][4] == "999+ replies", "{:?}", c[0]);
    assert!(c[1][0].len() < 10 && c[1][3].len() < 60 && c[1][4] == "0 replies" && c[1][1] == "0.0/5", "{:?}", c[1]);
    assert_eq!(c[2][4], "1,284,907 replies");
}

#[test]
fn an_empty_list_hides_its_items_and_counts_nothing() {
    let (_, a) = filled(&format!("<h1>Orders</h1><p>24 orders</p><div>{}</div>", times(3, REVIEW)), By { scenario: Scenario::Empty, ..BY });
    assert_eq!(a, ["Orders", "0 orders"])
}

#[test]
fn a_busy_account_counts_high() {
    let (_, a) = filled("<h1>Orders</h1><p>24 orders</p><div><p>Inbox</p><p>7</p></div>", By { scenario: Scenario::Loaded, ..BY });
    let n: u32 = a[1].trim_end_matches(" orders").replace(',', "").parse().unwrap();
    assert!(n >= 200 && a[0] == "Orders", "{a:?}");
    assert_eq!(a[3], "99+")
}

#[test]
fn a_table_keeps_its_head_and_a_form_its_labels() {
    let row = |a: &str, b: &str, c: &str| format!("<div style='display:flex'><p>{a}</p><p>{b}</p><p>{c}</p></div>");
    let (_, a) = filled(&format!("<div>{}{}{}</div>", row("Name", "Email", "Status"), row("John Doe", "john@doe.org", "Active"), row("Jane Doe", "jane@doe.org", "Pending")), BY);
    assert_eq!(a[..3], ["Name", "Email", "Status"]);
    assert!(a[3] != "John Doe" && a[4].ends_with("@example.com") && a[3] != a[6], "{a:?}");
    let (b, a) = filled("<form><div><p>Name</p><input></div><div><p>Email</p><input></div></form><nav><div><i></i><p>Home page</p></div><div><i></i><p>All settings</p></div></nav>", BY);
    assert_eq!(a, b);
    let step = |n: usize| format!("<div><p>{n}</p><h3>Choose a plan</h3></div>");
    let (_, a) = filled(&[step(1), step(2), step(3)].concat(), BY);
    assert_eq!([&a[0], &a[2], &a[4]], ["1", "2", "3"])
}

#[test]
fn a_design_is_filled_in_its_language() {
    let card = |s: &str| times(2, &format!("<div><h3>{s}</h3><p>1 290,00 €</p><p>3 mars 2025</p></div>"));
    let (_, a) = filled(&format!("<h1>Les produits de la saison pour vous</h1>{}", card("Le mug bleu")), BY);
    assert!(a[2].ends_with(",00 €") && a[3].contains("décembre 2026") || a[3].contains("novembre 2026"), "{a:?}");
    let (_, a) = filled(&card("青いマグカップ"), BY);
    assert!(a[0].chars().any(|c| c > '\u{2fff}'), "{a:?}")
}

#[test]
fn a_card_filled_alone_is_not_its_neighbour() {
    let (mut d, board) = page(&times(2, PRODUCT));
    let cards: Vec<Id> = d.layers(board).collect();
    for c in &cards {
        assert!(fill(&mut d, &[*c], BY) > 2)
    }
    assert_ne!(said(&d, cards[0])[0], said(&d, cards[1])[0]);
    // One text, and one that is locked.
    let (mut d, board) = page("<p data-kalka-name='Title'>Hello</p><p data-kalka-locked>$12</p>");
    let t: Vec<Id> = d.layers(board).collect();
    assert_eq!((fill(&mut d, &[t[0]], BY), fill(&mut d, &[t[1]], BY)), (1, 0));
    assert_eq!(d.text_of(t[1]), "$12");
    // The cents keep their own look.
    let (mut d, board) = page("<p><b>$49</b><small>/month</small></p>");
    fill(&mut d, &[board], BY);
    let t: Vec<String> = d.walk(board).filter(|i| d.node(*i).kind() == kalka_doc::Kind::Text).map(|i| d.node(i).text().to_string()).collect();
    assert!(t.len() == 2 && t[0] != "$49" && t[1] == "/month", "{t:?}")
}

fn rows(source: &str) -> Table {
    Table::read(source).unwrap()
}

#[test]
fn rows_are_read_from_csv_and_from_json() {
    let t = rows("\u{feff}name;price;note\r\n\"Lamp; brass\";49;\"Says \"\"hi\"\"\nthere\"\r\n\r\nDesk;120\r\n");
    assert_eq!(t.columns, ["name", "price", "note"]);
    assert_eq!(t.rows, [["Lamp; brass", "49", "Says \"hi\"\nthere"], ["Desk", "120", ""]]);
    let t = rows(r#"{"total":2,"data":[{"title":"Lamp","price":49,"seller":{"name":"Ada"},"tags":["new","sale"]},{"title":"Desk","price":120.5,"seller":{"name":"Lin"},"sold":true}]}"#);
    assert_eq!(t.columns, ["title", "price", "seller.name", "tags", "sold"]);
    assert_eq!(t.rows, [["Lamp", "49", "Ada", "new, sale", ""], ["Desk", "120.5", "Lin", "", "true"]]);
    for bad in ["", "{ not json", "only a head", "[]", "[1, 2]"] {
        assert!(Table::read(bad).is_none(), "{bad}")
    }
}

const ITEM: &str = "<div><p data-kalka-name='Product name'>Item</p><p data-kalka-name='Seller'>John Doe</p><p>$29.00</p><p>Mar 3, 2026</p><button>Buy</button></div>";

#[test]
fn a_list_takes_as_many_items_as_there_are_rows() {
    let (mut d, board) = page(&format!("<h1>Shop</h1><div>{}</div>", times(2, ITEM)));
    let t = rows("id,title,seller,amount,created_at\n1,Lamp,Ada Byron,49,2026-01-05\n2,Desk,Lin Chen,1120.5,2026-02-06T10:00:00Z\n3,Chair,Sam Roe,80,soon");
    let target = Target::of(&d, &[board]).unwrap();
    assert_eq!(target.fields.iter().map(|f| f.text.as_str()).collect::<Vec<_>>(), ["Item", "John Doe", "$29.00", "Mar 3, 2026"]);
    let columns = target.columns(&t);
    assert_eq!(columns, [Some(1), Some(2), Some(3), Some(4)]);
    assert!(target.fill(&mut d, &t, &columns, 0) > 8);
    assert_eq!(
        said(&d, board),
        ["Shop", "Lamp", "Ada Byron", "$49.00", "Jan 5, 2026", "Buy", "Desk", "Lin Chen", "$1,120.50", "Feb 6, 2026", "Buy", "Chair", "Sam Roe", "$80.00", "soon", "Buy"]
    );
    d.undo();
    assert_eq!(said(&d, board).len(), 11);
    // One row: the item left over is hidden, and comes back with more rows.
    let one = rows("title,seller\nLamp,Ada Byron");
    let target = Target::of(&d, &[board]).unwrap();
    target.fill(&mut d, &one, &target.columns(&one), 0);
    assert_eq!(said(&d, board), ["Shop", "Lamp", "Ada Byron", "$29.00", "Mar 3, 2026", "Buy"]);
    let target = Target::of(&d, &[board]).unwrap();
    target.fill(&mut d, &t, &target.columns(&t), 0);
    assert_eq!(said(&d, board).len(), 16);
    // Several cards picked one by one are the items; one alone takes one row.
    let (mut d, board) = page(&times(3, ITEM));
    let cards: Vec<Id> = d.layers(board).collect();
    let target = Target::of(&d, &cards[..1]).unwrap();
    target.fill(&mut d, &t, &target.columns(&t), 0);
    assert_eq!(said(&d, cards[0])[0], "Lamp");
    assert_eq!(said(&d, cards[1])[0], "Item");
    assert_eq!(Target::of(&d, &cards[1..]).unwrap().items.len(), 2);
    assert!(Target::of(&d, &[]).is_none())
}

#[test]
fn a_strange_table_stays_small() {
    let all: Vec<String> = (0..5000).map(|i| format!("{{\"k{i}\": {i}}}")).collect();
    let t = rows(&format!("[{}]", all.join(",")));
    assert_eq!((t.columns.len(), t.rows.len(), t.count), (200, 200, 5000));
    let t = rows(&format!("{}\n{}", "a,".repeat(9000), "b,".repeat(9000)));
    assert_eq!((t.columns.len(), t.rows[0].len()), (200, 200))
}

#[test]
fn items_go_on_as_the_last_ones_do() {
    let item = |more: &str, x: i32| format!("<div {more} style='position: absolute; left: {x}px; top: 10px; width: 80px'><p><b>It</b>em</p><p>$29.00</p></div>");
    let four = rows("item,price\nLamp,1\nDesk,2\nChair,3\nMug,4");
    // Placed freely: as far apart as the last two.
    let (mut d, board) = page(&(item("", 0) + &item("", 100)));
    let fill = |d: &mut Doc| {
        let t = Target::of(d, &[board]).unwrap();
        t.fill(d, &four, &t.columns(&four), 0)
    };
    fill(&mut d);
    let all: Vec<Id> = d.layers(board).collect();
    assert_eq!(all.iter().map(|i| d.style(*i, "left")).collect::<Vec<_>>(), ["0px", "100px", "200px", "300px"]);
    assert!(d.outer_html(all[3]).contains("<b>Mug</b>"), "{}", d.outer_html(all[3]));
    // A locked item keeps its words.
    let (mut d, board) = page(&(item("", 0) + &item("data-kalka-locked", 100) + &item("", 200)));
    let t = Target::of(&d, &[board]).unwrap();
    t.fill(&mut d, &four, &t.columns(&four), 0);
    assert_eq!(said(&d, board)[..6], ["Lamp", "$1.00", "Item", "$29.00", "Chair", "$3.00"]);
    // The list was taken away while one looked at it.
    let (mut d, board) = page(&(item("", 0) + &item("", 100)));
    let t = Target::of(&d, &[board]).unwrap();
    d.remove(board);
    assert_eq!(t.fill(&mut d, &four, &t.columns(&four), 0), 0)
}

#[test]
fn words_beside_other_layers_take_a_column_too() {
    let (mut d, board) = page("<div><p data-kalka-name='name'>Sardines</p> 2,80 € </div>");
    let row = d.layers(board).next().unwrap();
    let t = rows("name,price\nMackerel,3.50");
    let target = Target::of(&d, &[row]).unwrap();
    assert_eq!(target.fields.iter().map(|f| f.text.as_str()).collect::<Vec<_>>(), ["Sardines", "2,80 €"]);
    let columns = target.columns(&t);
    assert_eq!(columns, [Some(0), Some(1)]);
    target.fill(&mut d, &t, &columns, 0);
    let now = d.text_of(row);
    assert!(now.starts_with("Mackerel") && !now.contains("2,80") && now.contains('€'), "{now}")
}

#[test]
fn the_clock_of_the_phone_stays() {
    let bar = "<div data-kalka-name='Status'><span>9:41</span><svg data-kalka-name='Battery'></svg></div>";
    let (_, a) = filled(&format!("{bar}<div><h3>Meeting</h3><p>10:30</p><p>With all those of the team in it</p></div>"), BY);
    assert_eq!(a[0], "9:41");
    assert_ne!(a[2], "10:30", "the hours of the screen are filled: {a:?}")
}
