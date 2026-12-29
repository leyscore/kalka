// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What agents find instead of having it drawn: photos of Pexels and Unsplash with the person's own key, and
//! icons of Iconify's public collections. Only the words they look for leave the computer.
use super::service::Shape;
use crate::code::icon_at;
use kalka_net::{Ask, Net};
use serde_json::Value;
use std::time::Duration;

const PATIENCE: Duration = Duration::from_secs(20);
const MOST: usize = 25 << 20;
/// How many photos are told of at once, and how many icons are fetched.
const PHOTOS: usize = 6;
pub const ICONS: usize = 12;
/// The set taken when none is named: one hand, plain lines, ISC.
const SET: &str = "lucide";

/// Its site, as the person knows it.
pub fn home(who: &str) -> &'static str {
    if who == "pexels" { "pexels.com" } else { "unsplash.com" }
}
/// Who has photos, by the first key there is.
pub fn who(has: impl Fn(&str) -> bool) -> Option<&'static str> {
    ["pexels", "unsplash"].into_iter().find(|s| has(s))
}

struct Photo {
    file: String,
    /// The same, a few hundred pixels wide.
    small: String,
    about: String,
    by: String,
    /// Unsplash counts what is taken there.
    told: Option<String>,
}

/// The work of a thread: the photo that is `number`th for these words, and what to tell the agent of it.
pub fn photo(net: &Net, by: &str, key: &str, query: &str, shape: Shape, number: usize, stand_in: &str) -> Result<(Vec<u8>, String), String> {
    let way = match shape.1.cmp(&shape.2) {
        std::cmp::Ordering::Greater => "landscape",
        std::cmp::Ordering::Less => "portrait",
        _ if by == "pexels" => "square",
        _ => "squarish",
    };
    let site = site(by);
    let all = search(net, by, key, query, way, stand_in)?;
    let n = number.clamp(1, all.len());
    let p = &all[n - 1];
    let file = fetch(net, by, &p.file, stand_in)?;
    if let Some(u) = p.told.as_deref().filter(|u| is_at(u, &["api.unsplash.com"], stand_in)) {
        // The photo is here: that it could not be counted changes nothing.
        let _ = net.send(signed(by, key, Ask::get(u)));
    }
    let others: Vec<String> = all.iter().enumerate().filter(|(i, _)| i + 1 != n).map(|(i, o)| format!("{}. {}", i + 1, o.about)).collect();
    let mut note = format!("Photo {n}: {}. By {} on {site}: credit them where the page allows it.", p.about, p.by);
    if !others.is_empty() {
        note.push_str(&format!("\nFor another, ask again with replace_id and number: {}", others.join("; ")))
    }
    Ok((file, note))
}
/// The first photo for these words, small, and whose it is.
pub fn small(net: &Net, by: &str, key: &str, query: &str, stand_in: &str) -> Result<(Vec<u8>, String), String> {
    let all = search(net, by, key, query, "landscape", stand_in)?;
    let p = &all[0];
    Ok((fetch(net, by, &p.small, stand_in)?, format!("{}, {}", p.by, site(by))))
}
fn site(by: &str) -> &'static str {
    if by == "pexels" { "Pexels" } else { "Unsplash" }
}
fn signed(by: &str, key: &str, a: Ask) -> Ask {
    a.secret("authorization", if by == "pexels" { key.to_string() } else { format!("Client-ID {key}") }).silence(PATIENCE)
}
/// Whether an address is one of theirs.
fn is_at(u: &str, hosts: &[&str], stand_in: &str) -> bool {
    hosts.iter().any(|h| u.strip_prefix("https://").and_then(|r| r.strip_prefix(h)).is_some_and(|r| r.starts_with('/'))) || !stand_in.is_empty() && u.starts_with(stand_in)
}
fn fetch(net: &Net, by: &str, file: &str, stand_in: &str) -> Result<Vec<u8>, String> {
    if !is_at(file, if by == "pexels" { &["images.pexels.com"] } else { &["images.unsplash.com", "plus.unsplash.com"] }, stand_in) {
        return Err(format!("{} answered without a photo.", site(by)));
    }
    net.send(Ask::get(file).silence(PATIENCE)).and_then(|a| a.good()).and_then(|a| a.bytes(MOST)).map_err(|e| e.to_string())
}
/// At least one.
fn search(net: &Net, by: &str, key: &str, query: &str, way: &str, stand_in: &str) -> Result<Vec<Photo>, String> {
    let pexels = by == "pexels";
    let (site, base) = if pexels { ("Pexels", "https://api.pexels.com/v1/search") } else { ("Unsplash", "https://api.unsplash.com/search/photos") };
    let base = if stand_in.is_empty() { base.to_string() } else { format!("{stand_in}/{by}") };
    let ask = signed(by, key, Ask::get(format!("{base}?query={}&orientation={way}&per_page={PHOTOS}", coded(query))));
    let b = net.send(ask).and_then(|a| a.good()).and_then(|a| a.bytes(4 << 20)).map_err(|e| e.to_string())?;
    let all = read(&serde_json::from_slice(&b).unwrap_or_default(), pexels);
    if all.is_empty() {
        return Err(format!("{site} has no photo for {query:?}. Try fewer or simpler words, in English."));
    }
    Ok(all)
}
fn read(v: &Value, pexels: bool) -> Vec<Photo> {
    let one = |v: &Value| {
        let text = |v: &Value| v.as_str().map(|s| s.split_whitespace().collect::<Vec<_>>().join(" ")).filter(|s| !s.is_empty());
        let short = |s: Option<String>| s.map_or("no description".into(), |s| s.chars().take(110).collect::<String>());
        Some(match pexels {
            true => Photo { small: text(&v["src"]["large"]).or_else(|| text(&v["src"]["large2x"]))?, file: text(&v["src"]["large2x"])?, about: short(text(&v["alt"])), by: short(text(&v["photographer"])), told: None },
            false => {
                let raw = text(&v["urls"]["raw"])?;
                let sized = |w: u32| format!("{raw}{}w={w}&q=80&fm=jpg&fit=max", if raw.contains('?') { '&' } else { '?' });
                Photo { small: sized(600), file: sized(1880), about: short(text(&v["alt_description"]).or_else(|| text(&v["description"]))), by: short(text(&v["user"]["name"])), told: text(&v["links"]["download_location"]) }
            }
        })
    };
    v[if pexels { "photos" } else { "results" }].as_array().into_iter().flatten().filter_map(one).take(PHOTOS).collect()
}

/// The work of a thread: the lines of each icon that is asked, by its name (`lucide:house`) or in words.
pub fn icons(net: &Net, asked: &[String], set: &str, stand_in: &str) -> Result<String, String> {
    let base = if stand_in.is_empty() { "https://api.iconify.design" } else { stand_in };
    let set = if set.is_empty() { SET } else { set };
    let all: Vec<Result<String, String>> = kalka_here::thread::scope(|s| {
        let each: Vec<_> = asked.iter().take(ICONS).map(|a| s.spawn(move || icon(net, base, a, set))).collect();
        each.into_iter().map(|e| e.join().unwrap_or_else(|_| Err("It did not come.".into()))).collect()
    });
    let none = all.iter().all(|a| a.is_err());
    let lines: Vec<String> = asked.iter().zip(all).map(|(a, r)| format!("{a}: {}", r.unwrap_or_else(|why| why))).collect();
    let said = lines.join("\n\n");
    if none { Err(said) } else { Ok(format!("Paste them in your HTML with a width and a height; they take the color of the text.\n\n{said}")) }
}
fn icon(net: &Net, base: &str, asked: &str, set: &str) -> Result<String, String> {
    const OFF: &str = "Iconify does not answer. Draw it yourself, as <svg>.";
    if asked.contains(':') {
        return icon_at(net, base, asked).map_err(|_| OFF.to_string())?.ok_or_else(|| "There is none of this name. Ask in words.".into());
    }
    // The least it gives is 32.
    let find = |set: &str| -> Result<Vec<String>, String> {
        let within = if set.is_empty() { String::new() } else { format!("&prefix={}", coded(set)) };
        let ask = Ask::get(format!("{base}/search?query={}&limit=32{within}", coded(asked))).silence(PATIENCE);
        let b = net.send(ask).and_then(|a| a.good()).and_then(|a| a.bytes(1 << 20)).map_err(|_| OFF.to_string())?;
        let v: Value = serde_json::from_slice(&b).unwrap_or_default();
        Ok(v["icons"].as_array().into_iter().flatten().filter_map(|n| Some(n.as_str()?.to_string())).collect())
    };
    let mut names = find(set)?;
    let elsewhere = names.is_empty();
    if elsewhere {
        names = find("")?
    }
    // The name that says just this goes before those that say more.
    let want = asked.trim().to_lowercase().replace(' ', "-");
    let at = names.iter().position(|n| n.split_once(':').is_some_and(|(_, i)| i == want)).unwrap_or(0);
    let Some(name) = names.get(at).cloned() else { return Err("Nothing in these words. Try another, or draw it yourself, as <svg>.".into()) };
    let svg = icon_at(net, base, &name).map_err(|_| OFF.to_string())?.ok_or("It cannot be used here. Draw it yourself, as <svg>.")?;
    let others: Vec<&str> = names.iter().filter(|n| **n != name).take(5).map(String::as_str).collect();
    let more = if others.is_empty() { String::new() } else { format!(" (also {})", others.join(", ")) };
    let from = if elsewhere { format!("not in {set}, from another set with a licence of its own, ") } else { String::new() };
    Ok(format!("{from}{name}{more}\n{svg}"))
}

/// Words made part of an address.
fn coded(s: &str) -> String {
    s.trim().bytes().take(200).map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn photos_are_read_and_words_are_coded() {
        assert_eq!(coded("café & thé/#"), "caf%C3%A9%20%26%20th%C3%A9%2F%23");
        let p = read(&json!({ "results": [{ "urls": { "raw": "https://images.unsplash.com/a?ixid=1" }, "alt_description": null, "description": "A  lake", "user": { "name": "Ann" }, "links": { "download_location": "https://api.unsplash.com/d" } }, {}] }), false);
        assert_eq!((p.len(), p[0].about.as_str(), p[0].by.as_str()), (1, "A lake", "Ann"));
        assert!(p[0].file.starts_with("https://images.unsplash.com/a?ixid=1&w=1880"));
        assert_eq!(who(|k| k == "unsplash"), Some("unsplash"));
        assert_eq!(who(|_| false), None)
    }
}
