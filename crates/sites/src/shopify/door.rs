// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The way in to a shop: its real address, the key it is asked with, and its Admin API.
use crate::{Trouble, public_words, shop_address};
use kalka_net::{Answer, Ask, Error, Net, encoded};
use serde_json::{Value as Json, json};
use kalka_here::Instant;
use std::time::Duration;

/// Shopify keeps each version of its API for a year.
const VERSION: &str = "2026-10";
const MOST: usize = 24 << 20;
/// The longest one waits for a shop that asks to be asked less.
const PATIENCE: Duration = Duration::from_secs(60);

/// What a shop is asked with. It has no `Debug`, so that it ends in no log.
pub enum Key {
    /// The access token of an app of the shop.
    Token(String),
    /// An app the merchant made in Shopify, for the shops of their own organization: it makes itself a token for a day.
    App { id: String, secret: String },
}

/// The address a shop has at Shopify, which stays when it takes a name of its own: `shoes.myshopify.com`, from
/// that, from the page of its admin, or from its own site.
pub fn home(net: &Net, typed: &str) -> Result<String, Trouble> {
    let site = shop_address(typed).ok_or(Trouble::NoShop)?;
    let host = site.split_once("://").map_or("", |h| h.1);
    if is_home(host) {
        return Ok(site);
    }
    if host == "admin.shopify.com" {
        let name = typed.split("/store/").nth(1).and_then(|r| r.split(['/', '?', '#']).next()).unwrap_or_default();
        let host = format!("{name}.myshopify.com");
        return if is_home(&host) { Ok(format!("https://{host}")) } else { Err(Trouble::NoShop) };
    }
    // Every page Shopify draws says it, for the scripts of its theme.
    let page = public_words(net, &site)?;
    let named = page.split("Shopify.shop").nth(1).and_then(|r| r.trim_start().strip_prefix('=')).and_then(|r| r.trim_start().strip_prefix('"')?.split('"').next());
    named.filter(|h| is_home(h)).map(|h| format!("https://{h}")).ok_or(Trouble::NoShop)
}
fn is_home(host: &str) -> bool {
    host.strip_suffix(".myshopify.com").is_some_and(|n| !n.is_empty() && !n.starts_with('-') && n.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-'))
}

pub struct Door {
    net: Net,
    home: String,
    key: Key,
    /// The one an app made itself, and until when it holds.
    token: Option<(String, Instant)>,
}
impl Door {
    /// `home` is what [`home`] found: a key goes to Shopify, or stays on this computer, whatever a page says.
    pub fn new(net: &Net, home: &str, key: Key) -> Result<Door, Trouble> {
        let own = shop_address(home).filter(|h| h == home).ok_or(Trouble::NoShop)?;
        let host = own.split_once("://").map_or("", |h| h.1);
        if !is_home(host) && !matches!(host.split(':').next(), Some("localhost" | "127.0.0.1")) {
            return Err(Trouble::NoShop);
        }
        Ok(Door { net: net.clone(), home: own, key, token: None })
    }
    /// Where its administration opens a content; the list of its kind when it has no page known for one.
    pub fn admin(&self, id: &str) -> String {
        let mut parts = id.strip_prefix("gid://shopify/").unwrap_or_default().split(['/', '?']);
        let (kind, n) = (parts.next().unwrap_or_default(), parts.next().unwrap_or_default());
        if n.is_empty() || !n.bytes().all(|b| b.is_ascii_digit()) {
            return String::new();
        }
        let at = match kind {
            "Product" => format!("products/{n}"),
            "Collection" => format!("collections/{n}"),
            "Page" => format!("pages/{n}"),
            "Article" => format!("articles/{n}"),
            "Metaobject" => "content/metaobjects".into(),
            _ => return String::new(),
        };
        format!("{}/admin/{at}", self.home)
    }
    pub fn net(&self) -> &Net {
        &self.net
    }
    fn token(&mut self) -> Result<String, Trouble> {
        let (id, secret) = match &self.key {
            Key::Token(t) => return Ok(t.clone()),
            Key::App { id, secret } => (id, secret),
        };
        if let Some((t, _)) = self.token.as_ref().filter(|t| t.1 > Instant::now()) {
            return Ok(t.clone());
        }
        let with = format!("grant_type=client_credentials&client_id={}&client_secret={}", encoded(id), encoded(secret));
        // The body holds the secret: as one, it goes to this address and nowhere else.
        let a = self.net.send(Ask::post(format!("{}/admin/oauth/access_token", self.home)).secret("accept", "application/json").body("application/x-www-form-urlencoded", with.into_bytes()))?;
        // Not installed on this shop, or an app of someone else's organization.
        if matches!(a.status(), 400..=404) {
            return Err(Trouble::Over);
        }
        let v = a.good()?.json(MOST)?;
        let t = v["access_token"].as_str().ok_or(Trouble::Over)?.to_string();
        // A little early, for what is asked just before its end.
        let holds = Duration::from_secs(v["expires_in"].as_u64().unwrap_or(3600).saturating_sub(300));
        self.token = Some((t.clone(), Instant::now() + holds));
        Ok(t)
    }
    /// Asks, and gives `data`. What is refused for lack of rights is `rights`; what the shop did not do is an error,
    /// so that nothing passes for done.
    pub fn ask(&mut self, query: &str, with: Json) -> Result<Json, Trouble> {
        let changes = query.trim_start().starts_with("mutation");
        let body = json!({ "query": query, "variables": with });
        let (start, mut wait, mut renewed, mut again) = (Instant::now(), Duration::from_millis(500), false, 0);
        loop {
            let token = self.token()?;
            let a = self.net.send(Ask::post(format!("{}/admin/api/{VERSION}/graphql.json", self.home)).header("accept", "application/json").secret("x-shopify-access-token", token).json(&body));
            let a: Answer = match a {
                Ok(a) => a,
                // Reading twice changes nothing; writing twice could.
                Err(Error::Broken(..) | Error::Late(_)) if !changes && again < 2 => {
                    again += 1;
                    continue;
                }
                Err(e) => return Err(e.into()),
            };
            match a.status() {
                429 => wait = a.header("retry-after").parse().map_or(wait, Duration::from_secs_f64),
                500.. if !changes && again < 2 => again += 1,
                // A token can be taken back before its day is over.
                401 if !renewed && self.token.is_some() => {
                    renewed = true;
                    self.token = None;
                    continue;
                }
                402 | 423 => return Err(Trouble::Refused("closed".into(), String::new())),
                403 => return Err(Trouble::Refused("rights".into(), String::new())),
                _ => {
                    let mut v = a.good()?.json(MOST)?;
                    let Some(e) = v["errors"].as_array().and_then(|e| e.first()) else {
                        return if v["data"].is_object() { Ok(v["data"].take()) } else { Err(Trouble::Said(short(&v["errors"]))) };
                    };
                    match e["extensions"]["code"].as_str().unwrap_or_default() {
                        // What it lacks comes back so much a second.
                        "THROTTLED" => {
                            let cost = &v["extensions"]["cost"];
                            let (asks, status) = (cost["requestedQueryCost"].as_f64().unwrap_or(100.0), &cost["throttleStatus"]);
                            let lacks = asks - status["currentlyAvailable"].as_f64().unwrap_or(0.0);
                            wait = Duration::from_secs_f64((lacks / status["restoreRate"].as_f64().unwrap_or(50.0).max(1.0)).clamp(0.2, 20.0))
                        }
                        "ACCESS_DENIED" => return Err(Trouble::Refused("rights".into(), short(&e["message"]))),
                        "MAX_COST_EXCEEDED" => return Err(Trouble::Refused("heavy".into(), short(&e["message"]))),
                        _ => return Err(Trouble::Said(short(&e["message"]))),
                    }
                }
            }
            if start.elapsed() + wait > PATIENCE {
                return Err(Trouble::Refused("later".into(), String::new()));
            }
            // In short steps, so that a person who stops does not wait for it.
            let until = Instant::now() + wait;
            while Instant::now() < until {
                if self.net.is_stopped() {
                    return Err(Error::Stopped.into());
                }
                kalka_here::thread::sleep(Duration::from_millis(50).min(until - Instant::now().min(until)))
            }
            wait = (wait * 2).min(Duration::from_secs(10))
        }
    }
    /// Changes something, by the one mutation of `query`: what the shop finds wrong with it is an error, `value`.
    pub fn change(&mut self, query: &str, with: Json) -> Result<Json, Trouble> {
        let v = self.ask(query, with)?;
        let mut one = v.as_object().and_then(|o| o.values().next()).cloned().unwrap_or_default();
        for errors in ["userErrors", "mediaUserErrors"] {
            if let Some(e) = one[errors].as_array().and_then(|e| e.first()) {
                let why = match e["code"].as_str().unwrap_or_default() {
                    "STALE_OBJECT" | "CHANGE_FROM_QUANTITY_STALE" | "INVALID_TRANSLATABLE_CONTENT" => "conflict",
                    "ACCESS_DENIED" | "APP_NOT_AUTHORIZED" => "rights",
                    _ => "value",
                };
                return Err(Trouble::Refused(why.into(), short(&e["message"])));
            }
        }
        Ok(one.take())
    }
}
fn short(v: &Json) -> String {
    v.as_str().map_or_else(|| if v.is_null() { String::new() } else { v.to_string() }, Into::into).chars().take(300).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_only_goes_to_shopify() {
        let net = Net::new();
        for good in ["https://shoes.myshopify.com", "http://127.0.0.1:9"] {
            assert!(Door::new(&net, good, Key::Token("k".into())).is_ok(), "{good}")
        }
        for bad in ["https://shoes.example", "https://myshopify.com", "https://a.myshopify.com.evil.example", "http://shoes.myshopify.com", "https://a.b.myshopify.com", "https://shoes.myshopify.com/x"] {
            assert!(Door::new(&net, bad, Key::Token("k".into())).is_err(), "{bad}")
        }
    }
    #[test]
    fn a_shop_is_found_from_its_admin() {
        let net = Net::new();
        assert_eq!(home(&net, "https://admin.shopify.com/store/shoes-2/products?x=1").unwrap(), "https://shoes-2.myshopify.com");
        assert_eq!(home(&net, "Shoes.myshopify.com/admin").unwrap(), "https://shoes.myshopify.com");
        assert!(home(&net, "https://admin.shopify.com/").is_err());
    }
}
