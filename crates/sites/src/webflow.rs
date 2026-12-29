// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site at Webflow, by its MCP server: what its lists sell, for the window of products, and its contents to change,
//! by [`Webflow`].
mod bring;
pub mod clip;
mod door;
mod draw;
mod edit;
mod page;
mod platform;
mod value;

pub(crate) use platform::slug;
pub use platform::{Webflow, sites};

use crate::{MOST, Mcp, Money, Product, Trouble, plain};
use door::act;
use serde_json::{Map, Value};

const PAGE: usize = 100;
/// More sites than that are an agency's: reading them all would take minutes.
const SITES: usize = 20;

/// The objects of a list wherever the answer holds it, under one of these names.
fn all_of<'v>(v: &'v Value, name: &str) -> Vec<&'v Value> {
    match v {
        Value::Object(o) => match o.get(name).and_then(Value::as_array) {
            Some(a) => a.iter().collect(),
            None => o.values().flat_map(|v| all_of(v, name)).collect(),
        },
        Value::Array(a) => a.iter().flat_map(|v| all_of(v, name)).collect(),
        _ => vec![],
    }
}
fn text(v: &Value, names: &[&str]) -> String {
    names.iter().find_map(|n| v[*n].as_str().filter(|s| !s.is_empty())).unwrap_or_default().into()
}

/// The lists of every site, by their id: those that sell first.
pub fn lists(m: &mut Mcp) -> Result<Vec<(String, String)>, Trouble> {
    let sites = act(m, "list_sites", &[])?;
    let sites: Vec<(String, String)> = all_of(&sites, "sites").into_iter().map(|s| (text(s, &["id"]), text(s, &["displayName", "shortName"]))).filter(|s| !s.0.is_empty()).collect();
    let several = sites.len() > 1;
    let mut all = vec![];
    for (site, of) in sites.into_iter().take(SITES) {
        let found = act(m, "get_collection_list", &[("site_id", site.into())])?;
        for c in all_of(&found, "collections") {
            let (id, slug, name) = (text(c, &["id"]), text(c, &["slug"]).to_lowercase(), text(c, &["displayName", "singularName", "slug"]));
            // The sizes and colours of products, which only make sense with them.
            if !id.is_empty() && slug != "sku" {
                let sells = !matches!(slug.as_str(), "product" | "products");
                all.push((sells, id, if several { format!("{of}, {name}") } else { name }))
            }
        }
    }
    all.sort_by_key(|l| l.0);
    Ok(all.into_iter().map(|l| (l.1, l.2)).collect())
}

fn items(m: &mut Mcp, list: &str) -> Result<Vec<Value>, Trouble> {
    let mut all: Vec<Value> = vec![];
    loop {
        let v = act(m, "list_collection_items", &[("collection_id", list.into()), ("limit", PAGE.into()), ("offset", all.len().into())])?;
        let some: Vec<Value> = all_of(&v, "items").into_iter().cloned().collect();
        // A server that knows nothing of `offset` gives its first page again.
        let again = some.first().is_some_and(|f| all.iter().any(|a| a["id"] == f["id"]));
        let last = some.len() < PAGE;
        if !again {
            all.extend(some)
        }
        if last || again || all.len() >= MOST {
            return Ok(all);
        }
    }
}
pub fn read(m: &mut Mcp, list: &str) -> Result<Vec<Product>, Trouble> {
    let all = items(m, list)?;
    let mut out: Vec<Product> = all.iter().filter(|i| i["isArchived"] != true).map(item).collect();
    // In a shop, the price is not in the product but in its first variant, of another list.
    if out.iter().all(|p| p.price.is_none())
        && all.iter().any(|i| i["fieldData"]["default-sku"].is_string())
        && let Some(skus) = variants(m, list)?
    {
        let skus = items(m, &skus)?;
        for (p, i) in out.iter_mut().zip(all.iter().filter(|i| i["isArchived"] != true)) {
            let Some(s) = skus.iter().find(|s| s["id"] == i["fieldData"]["default-sku"]) else { continue };
            let s = item(s);
            (p.price, p.was) = (s.price, s.was);
            if p.picture.is_empty() {
                p.picture = s.picture
            }
        }
    }
    Ok(out)
}
/// The list of variants that goes with a list of products: the one of the same site.
fn variants(m: &mut Mcp, list: &str) -> Result<Option<String>, Trouble> {
    let sites = act(m, "list_sites", &[])?;
    for s in all_of(&sites, "sites").into_iter().take(SITES) {
        let found = act(m, "get_collection_list", &[("site_id", s["id"].clone())])?;
        let all = all_of(&found, "collections");
        if all.iter().any(|c| c["id"] == list) {
            return Ok(all.iter().find(|c| text(c, &["slug"]).eq_ignore_ascii_case("sku")).map(|c| text(c, &["id"])));
        }
    }
    Ok(None)
}
/// An item of any list: people name their fields as they like, so a price, a picture and words are known
/// by what they are, then by their name.
fn item(i: &Value) -> Product {
    let empty = Map::new();
    let f = i["fieldData"].as_object().unwrap_or(&empty);
    let money = |v: &Value| Some(Money::of_coins(v["value"].as_i64().filter(|c| *c >= 0)?, usual(v["unit"].as_str()?), v["unit"].as_str()?));
    let called = |name: &str, all: &[&str]| all.iter().any(|a| name.contains(a));
    let old = |name: &str| called(name, &["compare", "old", "before", "regular"]);
    let price = f.iter().filter(|(n, _)| !old(n)).find_map(|(_, v)| money(v)).or_else(|| {
        // A field of figures or words says no currency, unless its words do.
        let (_, v) = f.iter().find(|(n, v)| called(n, &["price", "prix", "precio", "preis", "prezzo"]) && !old(n) && (v.is_number() || v.is_string()))?;
        Money::read(&v.as_str().map_or_else(|| v.to_string(), |s| s.trim_matches(|c: char| !c.is_ascii_digit()).replace(',', ".")), "")
    });
    let words = |v: &Value| v.as_str().map(plain).filter(|s| !s.is_empty());
    let by = |names: &[&str]| f.iter().find(|(n, _)| called(n, names)).and_then(|(_, v)| words(v));
    let picture = |v: &Value| v["url"].as_str().or_else(|| v[0]["url"].as_str()).filter(|u| u.starts_with("https://")).map(String::from);
    let main = ["main-image", "image", "thumbnail", "photo", "cover"].iter().find_map(|n| f.iter().find(|(k, _)| k.contains(n)).and_then(|(_, v)| picture(v)));
    Product {
        id: text(i, &["id"]),
        title: f.get("name").and_then(words).unwrap_or_default(),
        about: by(&["description", "summary", "excerpt", "text"]).unwrap_or_default(),
        was: f.iter().filter(|(n, _)| old(n)).find_map(|(_, v)| money(v)).filter(|w| price.as_ref().is_some_and(|p| w.coins > p.coins)),
        price,
        picture: main.or_else(|| f.values().find_map(picture)).unwrap_or_default(),
        sold_out: false,
    }
}
/// Webflow counts in the smallest coin of each currency.
fn usual(currency: &str) -> u8 {
    Money::read("1", currency).map_or(2, |m| m.decimals)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn an_item_is_read_by_what_its_fields_are() {
        let p = item(&json!({ "id": "1", "fieldData": { "name": "Lamp", "old-price": { "value": 9900, "unit": "EUR" }, "cost": { "value": 7900, "unit": "EUR" }, "rich-description": "<p>Warm</p>", "gallery": [{ "url": "https://a.b/1.png" }] } }));
        assert_eq!((p.price.unwrap().coins, p.was.unwrap().coins, p.about.as_str(), p.picture.as_str()), (7900, 9900, "Warm", "https://a.b/1.png"));
        let p = item(&json!({ "id": "2", "fieldData": { "name": "Tea", "prix": 12.5, "image": { "url": "http://a.b/1.png" } } }));
        assert!(p.price == Money::read("12.5", "") && p.picture.is_empty() && p.was.is_none());
    }
}
