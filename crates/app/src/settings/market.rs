// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A service looked for by its name: those Kalka knows, then those of the public directory of MCP servers, which
//! anyone may add theirs to. What the directory says is shown as words, and is never obeyed.
use super::links::{self, Msg, entry, face, letter, linked, on, title};
use crate::{Kalka, t};
use kalka_net::{Ask, Net, encoded};
use kalka_prefs::{Auth, Library, Link, link_address};
use kalka_ui::theme::*;
use kalka_ui::{Field, Icon, Key, Mods, Ui, bx, txt};
use serde_json::Value;
use std::sync::mpsc::Receiver;
use std::time::Duration;

const DIRECTORY: &str = "https://registry.modelcontextprotocol.io";
/// The directory is asked once the person stops typing.
const RESTS: Duration = Duration::from_millis(300);
/// It says more of a server than its name: enough for fifty of them.
const SAID: usize = 4 << 20;
/// The names of the directory, and what they are for, are as long as their makers like.
const NAME: usize = 60;
const ABOUT: usize = 200;

/// A server of the directory which Kalka knows how to call.
#[derive(Clone, Debug, PartialEq)]
pub struct Offer {
    pub name: String,
    pub url: String,
    /// The site of who put it there: the directory checks that it is theirs.
    from: String,
    about: String,
    /// It says that it wants a key.
    pub key: bool,
}
#[derive(Default)]
pub struct State {
    pub words: String,
    /// Asking, with what stops it.
    going: Option<(Net, Receiver<Option<Vec<Offer>>>)>,
    /// `None` when the directory did not answer.
    got: Option<Vec<Offer>>,
    lost: bool,
    stand_in: Option<String>,
}
impl Kalka {
    /// Looks for services in this directory: for tests.
    pub fn services_are_in(&mut self, address: String) {
        self.settings.links.market.stand_in = Some(address)
    }
    /// For tests, that wait for its answer.
    pub fn is_asking_directory(&self) -> bool {
        self.settings.links.market.going.is_some()
    }
}

pub fn find(k: &mut Kalka, words: String) {
    let s = &mut k.settings.links.market;
    if let Some((net, _)) = s.going.take() {
        net.stop()
    }
    (s.words, s.lost) = (words, false);
    let asked = s.words.trim().to_string();
    if asked.chars().count() < 2 {
        s.got = None;
        return;
    }
    // A trial has its servers on this computer; the public directory has no reason to lead there.
    let local = s.stand_in.is_some();
    let directory = s.stand_in.clone().unwrap_or(DIRECTORY.into());
    let net = Net::new();
    let mine = net.clone();
    let told = k.apart(move || {
        kalka_here::thread::sleep(RESTS);
        let ask = Ask::get(format!("{directory}/v0.1/servers?version=latest&limit=50&search={}", encoded(&asked))).silence(Duration::from_secs(12));
        let v = mine.send(ask).and_then(|a| a.good()).and_then(|a| a.json(SAID)).ok()?;
        Some(read(&v, local))
    });
    k.settings.links.market.going = Some((net, told))
}
pub fn woken(k: &mut Kalka) {
    let s = &mut k.settings.links.market;
    let Some(got) = s.going.as_ref().and_then(|g| g.1.try_recv().ok()) else { return };
    (s.going, s.lost, s.got) = (None, got.is_none(), got)
}

/// The servers of an answer that are on the web, and ask for nothing Kalka could not give them.
fn read(v: &Value, local: bool) -> Vec<Offer> {
    let mut all: Vec<Offer> = Vec::new();
    for one in v["servers"].as_array().into_iter().flatten() {
        let s = &one["server"];
        let state = &one["_meta"]["io.modelcontextprotocol.registry/official"]["status"];
        if state.as_str().is_some_and(|s| s != "active") {
            continue;
        }
        let id = s["name"].as_str().unwrap_or_default();
        let Some((maker, last)) = id.split_once('/') else { continue };
        let Some((url, key)) = s["remotes"].as_array().into_iter().flatten().find_map(|r| way(r, local)) else { continue };
        let from = match maker.strip_prefix("io.github.") {
            Some(who) => format!("github.com/{who}"),
            None => maker.rsplit('.').collect::<Vec<_>>().join("."),
        };
        let name = Some(plain(&s["title"], NAME)).filter(|n| !n.is_empty()).unwrap_or_else(|| named(&from, last));
        if !all.iter().any(|o| o.url == url) {
            all.push(Offer { name, url, from: cut(&from, NAME), about: plain(&s["description"], ABOUT), key })
        }
    }
    all
}
/// Where a server is called, and whether it wants a key.
fn way(r: &Value, local: bool) -> Option<(String, bool)> {
    let url = r["url"].as_str().filter(|u| r["type"] == "streamable-http" && (local || u.starts_with("https://")) && !u.contains(['{', '}']))?;
    let mut key = false;
    for h in r["headers"].as_array().into_iter().flatten().filter(|h| h["isRequired"] == true) {
        // Kalka sends a key in one way: `Authorization: Bearer …`.
        let bearer = h["value"].as_str().is_none_or(|v| v.starts_with("Bearer "));
        if !bearer || !h["name"].as_str().is_some_and(|n| n.eq_ignore_ascii_case("authorization")) {
            return None;
        }
        key = true
    }
    Some((link_address(url)?, key))
}
/// For a server without a title: `com.acme/mcp` is Acme, `com.acme/shop-mcp` is Shop.
fn named(from: &str, last: &str) -> String {
    let words: Vec<&str> = last.split(['-', '_', '.']).filter(|w| !w.is_empty() && !["mcp", "server", "remote"].contains(&w.to_ascii_lowercase().as_str())).collect();
    let own = if words.is_empty() { from.rsplit('/').next().unwrap_or(from).split('.').next().unwrap_or(from).to_string() } else { words.join(" ") };
    let mut signs = own.chars();
    cut(&signs.next().map(|c| c.to_uppercase().chain(signs).collect::<String>()).unwrap_or_default(), NAME)
}
/// One line of words.
fn plain(v: &Value, most: usize) -> String {
    let line = v.as_str().unwrap_or_default().split(|c: char| c.is_whitespace() || c.is_control()).filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ");
    cut(&line, most)
}
fn cut(s: &str, most: usize) -> String {
    if s.chars().count() <= most { s.into() } else { s.chars().take(most - 1).chain(['…']).collect() }
}

/// Where the name of a service is typed: over all there is on the page.
pub fn field<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let words = &k.settings.links.market.words;
    let b = bx().fill_w().h(44.0).mid().gap(10.0).pads(14.0, 0.0, 8.0, 0.0).round(12.0).bg(FIELD);
    ui.row("search", b, |ui| {
        ui.icon(Icon::Search, 16.0, INK_MUTED);
        let f = Field::new(txt(15.0)).hint(t("Search for a service")).at(bx().fill());
        ui.field("q", words, f).on_text(|s| on(Msg::Find(s))).on_key(Key::Esc, Mods::NONE, on(Msg::Find(String::new())));
        if !words.is_empty() {
            ui.small_button("clear", Icon::Close, false, on(Msg::Find(String::new()))).tip(t("Clear"), "");
        }
    });
}

/// What has these words: what is connected, what Kalka knows, then the directory.
pub fn found<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, known: Vec<&'static Library>) {
    let s = &k.settings.links.market;
    let q = s.words.trim().to_lowercase();
    let has = |words: &str| words.to_lowercase().contains(&q);
    let mine = &k.own.prefs.links;
    let same = |l: &Link, url: &str| l.url.trim_end_matches('/').eq_ignore_ascii_case(url.trim_end_matches('/'));
    // What it is for counts too, in the language of the person.
    let ours: Vec<_> = known.into_iter().filter(|b| has(b.name) || has(t(b.about))).collect();
    let own: Vec<_> = mine.iter().filter(|l| has(&l.name) && !ours.iter().any(|b| same(l, b.url)) && !s.got.iter().flatten().any(|o| same(l, &o.url))).collect();
    if !ours.is_empty() || !own.is_empty() {
        ui.col("ours", bx().fill_w().gap(4.0).pads(0.0, 0.0, 0.0, 28.0), |ui| {
            for l in own {
                linked(k, ui, l)
            }
            for b in &ours {
                match mine.iter().find(|l| same(l, b.url)) {
                    Some(l) => linked(k, ui, l),
                    None => offered(ui, b.name, b.name, t(b.about), "", Some(b.url), Msg::Connect(b.name)),
                }
            }
        });
    }
    if q.chars().count() < 2 {
        return;
    }
    ui.col("others", bx().fill_w().gap(4.0), |ui| {
        let others: Vec<_> = s.got.iter().flatten().enumerate().filter(|(_, o)| !ours.iter().any(|b| o.url.trim_end_matches('/') == b.url.trim_end_matches('/'))).collect();
        let waits = s.going.is_some() && others.is_empty();
        if waits || !others.is_empty() {
            title(ui, "Other services", "From the public MCP registry. Kalka has not checked them.");
        }
        for (i, o) in &others {
            match mine.iter().find(|l| same(l, &o.url)) {
                Some(l) => linked(k, ui, l),
                None => offered(ui, &o.url, &o.name, &o.about, &o.from, None, Msg::Take(*i)),
            }
        }
        if waits {
            for i in 0..3 {
                waiting(ui, i)
            }
        }
        if s.lost {
            ui.row("lost", bx().fill_w().mid().gap(12.0).pad_xy(8.0, 8.0), |ui| {
                ui.text(t("The list of services did not answer."), txt(13.0).color(INK_MUTED).line(18.0));
                super::bricks::line_button(ui, "again", "Try again", super::Msg::Link(Msg::Find(s.words.clone())));
            });
        } else if !waits && others.is_empty() && ours.is_empty() {
            ui.row("none", bx().fill_w().pad_xy(8.0, 8.0), |ui| {
                ui.text(t("No service has this name."), txt(13.0).color(INK_MUTED).line(18.0));
            });
        }
        if !waits {
            let sign = |ui: &mut Ui<'a, crate::Msg>| links::sign(ui, Icon::Plus, links::LOGO);
            entry(ui, "own", sign, t("Another service"), t("Your notes, your data or your tasks, by its address"), None, false, |_| {}, Some(on(Msg::Add)))
        }
    });
}
/// A service that may be connected: the whole of it is the button, which says so under the pointer.
fn offered<'a>(ui: &mut Ui<'a, crate::Msg>, key: &str, name: &str, about: &str, from: &str, known: Option<&str>, m: Msg) {
    let logo = |ui: &mut Ui<'a, crate::Msg>| match known {
        Some(url) => face(ui, &Link { url: url.into(), ..Link::default() }, links::LOGO),
        None => letter(ui, name, links::LOGO),
    };
    // Without a word on what it is, where it is from says something of it.
    let (about, from) = if about.is_empty() { (from, "") } else { (about, from) };
    let end = |ui: &mut Ui<'a, crate::Msg>| {
        // The line, not the words at its end.
        if ui.hot() {
            ui.text(t("Connect"), txt(13.0).medium().color(ACCENT_TEXT));
        } else if !from.is_empty() {
            ui.text(from, txt(12.0).color(INK_MUTED));
        }
    };
    entry(ui, key, logo, name, about, None, false, end, Some(on(m)))
}
/// Where one will be, while the directory is asked.
fn waiting(ui: &mut Ui<'_, crate::Msg>, i: usize) {
    ui.row(("waits", i), bx().fill_w().h(60.0).mid().gap(12.0).pads(8.0, 0.0, 12.0, 0.0), |ui| {
        ui.rect("logo", bx().size(links::LOGO, links::LOGO).round(links::LOGO / 4.0).bg(FIELD));
        ui.col("words", bx().fill_w().gap(8.0), |ui| {
            ui.rect("name", bx().size([120.0, 90.0, 150.0][i], 10.0).round(5.0).bg(FIELD));
            ui.rect("about", bx().size([320.0, 260.0, 290.0][i], 10.0).round(5.0).bg(FIELD));
        });
    });
}

/// The link an offer becomes. `None` when what the person typed changed under the pointer.
pub fn taken(k: &Kalka, i: usize) -> Option<Link> {
    let o = k.settings.links.market.got.as_ref()?.get(i)?;
    let all = &k.own.prefs.links;
    let there = |n: &str| n.eq_ignore_ascii_case("kalka") || all.iter().any(|l| l.name.to_lowercase() == n.to_lowercase());
    // Agents tell services by their names.
    let name = if there(&o.name) { cut(&format!("{} ({})", o.name, o.from), 80) } else { o.name.clone() };
    Some(Link { name, url: o.url.clone(), auth: if o.key { Auth::Token } else { Auth::Browser }, ..Link::default() })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_directory_is_read_without_trust() {
        let one = |name: &str, title: Value, remote: Value| json!({ "server": { "name": name, "title": title, "description": "Does\n things.", "remotes": [remote] }, "_meta": { "io.modelcontextprotocol.registry/official": { "status": "active" } } });
        let web = |url: &str| json!({ "type": "streamable-http", "url": url });
        let mut old = one("com.old/mcp", Value::Null, web("https://old.com/mcp"));
        old["_meta"]["io.modelcontextprotocol.registry/official"]["status"] = "deprecated".into();
        let head = |name: &str, value: Value| json!({ "type": "streamable-http", "url": "https://k.com/mcp", "headers": [{ "name": name, "isRequired": true, "value": value }] });
        let v = json!({ "servers": [
            one("com.acme/mcp", Value::Null, web("https://acme.com/mcp")),
            one("com.acme/again", Value::Null, web("https://acme.com/mcp")),
            one("io.github.ada/my-shop-mcp", Value::Null, web("https://shop.dev/mcp")),
            one("app.long/x", "n".repeat(300).into(), head("authorization", "Bearer {key}".into())),
            one("com.other/mcp", Value::Null, head("X-API-Key", Value::Null)),
            one("com.here/mcp", Value::Null, web("http://localhost:1/mcp")),
            one("com.holes/mcp", Value::Null, web("https://{shop}.com/mcp")),
            one("com.sse/mcp", Value::Null, json!({ "type": "sse", "url": "https://sse.com/" })),
            one("nothing", Value::Null, web("https://nothing.com/mcp")),
            old, 3, { "server": 1 },
        ] });
        let all = read(&v, false);
        let short: Vec<_> = all.iter().map(|o| (o.name.chars().take(8).collect::<String>(), o.from.as_str(), o.about.as_str(), o.key)).collect();
        assert_eq!(short, [("Acme".into(), "acme.com", "Does things.", false), ("My shop".into(), "github.com/ada", "Does things.", false), ("nnnnnnnn".into(), "long.app", "Does things.", true)]);
        assert_eq!(all[2].name.chars().count(), NAME);
        assert!(read(&json!([]), false).is_empty())
    }
}
