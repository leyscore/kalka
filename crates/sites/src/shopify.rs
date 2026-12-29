// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A shop at Shopify, by the list its site gives to anyone: `products.json`. A shop closed by a password
//! gives nothing. What only its owner sees and changes is in [`Shopify`], with a key of theirs.
mod content;
mod door;
mod made;
mod marks;
mod pages;
mod platform;
mod rich;
mod shelf;
mod theme;
mod tongue;
mod value;

pub use door::{Key, home};
pub use platform::Shopify;

use crate::{MOST, Money, Product, Trouble, plain, public};
use kalka_net::Net;
use serde_json::Value;

/// The most the list gives at once.
const PAGE: usize = 250;

fn page(net: &Net, shop: &str, many: usize, page: usize) -> Result<Option<Value>, Trouble> {
    Ok(public(net, format!("{shop}/products.json?limit={many}&page={page}"))?.map(|v| v.0))
}
pub(crate) fn is_one(net: &Net, shop: &str) -> Result<bool, Trouble> {
    Ok(page(net, shop, 1, 1)?.is_some_and(|v| v["products"].is_array()))
}
pub(crate) fn read(net: &Net, shop: &str) -> Result<Vec<Product>, Trouble> {
    // The list has no currency: the cart, empty, says the one the shop shows.
    let currency = public(net, format!("{shop}/cart.js"))?.map(|v| v.0["currency"].as_str().unwrap_or_default().to_string()).unwrap_or_default();
    let mut all = vec![];
    for n in 1.. {
        let Some(v) = page(net, shop, PAGE, n)? else { return if n == 1 { Err(Trouble::NoShop) } else { Ok(all) } };
        let some = v["products"].as_array().ok_or(Trouble::NoShop)?;
        all.extend(some.iter().map(|p| product(p, &currency)));
        if some.len() < PAGE || all.len() >= MOST {
            break;
        }
    }
    all.truncate(MOST);
    Ok(all)
}
fn product(p: &Value, currency: &str) -> Product {
    let all: Vec<&Value> = p["variants"].as_array().into_iter().flatten().collect();
    // The one its own page opens on: the first that can be bought.
    let v = all.iter().find(|v| v["available"] == true).or(all.first()).copied().unwrap_or(&Value::Null);
    let money = |k: &str| Money::read(v[k].as_str()?, currency);
    let price = money("price");
    Product {
        id: p["id"].to_string(),
        title: plain(p["title"].as_str().unwrap_or_default()),
        about: plain(p["body_html"].as_str().unwrap_or_default()),
        was: money("compare_at_price").filter(|w| price.as_ref().is_some_and(|p| w.coins > p.coins)),
        price,
        picture: p["images"][0]["src"].as_str().unwrap_or_default().into(),
        sold_out: !all.is_empty() && all.iter().all(|v| v["available"] == false),
    }
}
/// Its pictures are as large as they were sent; Shopify gives them at any width.
pub(crate) fn smaller(address: &str, wide: u32) -> String {
    let own = address.strip_prefix("https://cdn.shopify.com/").is_some() || address.contains("/cdn/shop/");
    if !own || address.contains("width=") {
        return address.into();
    }
    format!("{address}{}width={wide}", if address.contains('?') { '&' } else { '?' })
}
