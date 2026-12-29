// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A WordPress that sells with WooCommerce, by the part of its API that is open to anyone: what the shop
//! shows its visitors.
use crate::{MOST, Money, Product, Trouble, plain, public};
use kalka_net::Net;
use serde_json::Value;

const PAGE: usize = 100;

/// A site that does not write addresses with words only knows the second way.
fn page(net: &Net, shop: &str, many: usize, page: usize) -> Result<Option<(Value, u64)>, Trouble> {
    let more = format!("per_page={many}&page={page}");
    let good = |v: Option<(Value, u64)>| v.filter(|v| v.0.is_array());
    match good(public(net, format!("{shop}/wp-json/wc/store/v1/products?{more}"))?) {
        Some(v) => Ok(Some(v)),
        None => Ok(good(public(net, format!("{shop}/?rest_route=/wc/store/v1/products&{more}"))?)),
    }
}
pub fn is_one(net: &Net, shop: &str) -> Result<bool, Trouble> {
    Ok(page(net, shop, 1, 1)?.is_some())
}
pub fn read(net: &Net, shop: &str) -> Result<Vec<Product>, Trouble> {
    let mut all = vec![];
    for n in 1.. {
        let Some((v, pages)) = page(net, shop, PAGE, n)? else { return if n == 1 { Err(Trouble::NoShop) } else { Ok(all) } };
        let some = v.as_array().ok_or(Trouble::NoShop)?;
        all.extend(some.iter().map(product));
        if some.is_empty() || n as u64 >= pages || all.len() >= MOST {
            break;
        }
    }
    all.truncate(MOST);
    Ok(all)
}
fn product(p: &Value) -> Product {
    let prices = &p["prices"];
    let decimals = prices["currency_minor_unit"].as_u64().unwrap_or(2).min(6) as u8;
    let money = |k: &str| Some(Money::of_coins(prices[k].as_str()?.parse().ok().filter(|c| *c >= 0)?, decimals, prices["currency_code"].as_str().unwrap_or_default()));
    let price = money("price");
    let words = |k: &str| plain(p[k].as_str().unwrap_or_default());
    Product {
        id: p["id"].to_string(),
        title: words("name"),
        about: Some(words("short_description")).filter(|s| !s.is_empty()).unwrap_or_else(|| words("description")),
        was: money("regular_price").filter(|w| price.as_ref().is_some_and(|p| w.coins > p.coins)),
        price,
        picture: p["images"][0]["src"].as_str().unwrap_or_default().into(),
        sold_out: p["is_in_stock"] == false,
    }
}
