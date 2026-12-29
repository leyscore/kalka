// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The conversations it kept, as this app writes its own. Only those about a document that is a file: one of a server
//! or never saved cannot be found again.
use super::vault::Vault;
use super::{list, seconds, word};
use serde_json::{Value, json};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

const BASE: &str = "kalka-chats";
/// Words longer than this were not read by anyone.
const MOST: usize = 200_000;

/// A name of letters as the number a conversation has here, the same at each run (FNV-1a).
fn number_of(id: &str) -> u64 {
    // JSON numbers are exact up to 53 bits.
    id.bytes().fold(0xcbf2_9ce4_8422_2325, |h: u64, b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3)) >> 11
}
fn whole(v: &Value) -> Option<String> {
    word(v).map(|w| w.chars().take(MOST).collect())
}

/// What a step was about, in a few words.
fn about(input: &Value) -> String {
    let file = || word(&input["file_path"])?.rsplit(['/', '\\']).next();
    let said = ["name", "text", "prompt", "query", "url", "command", "pattern"].iter().find_map(|n| word(&input[*n])).or_else(file);
    said.unwrap_or("").lines().next().unwrap_or("").chars().take(60).collect()
}
fn part(p: &Value) -> Option<Value> {
    let kind = p["type"].as_str()?;
    let tool = match kind {
        "text" => return Some(json!({ "words": whole(&p["text"])? })),
        "reasoning" => return Some(json!({ "thought": whole(&p["text"])? })),
        "dynamic-tool" => word(&p["toolName"])?,
        _ => kind.strip_prefix("tool-")?,
    };
    // Those of Kalka were given to the programs of the computer under a longer name.
    let tool = tool.rsplit("__").next().unwrap_or(tool);
    Some(json!({ "tool": tool, "on": about(&p["input"]), "failed": p["state"] != "output-available" }))
}

/// What the person asked, each with what was answered.
fn turns(messages: &Value) -> Vec<Value> {
    let mut all: Vec<Value> = vec![];
    for m in list(messages) {
        let of = &m["message"];
        let parts = list(&of["parts"]);
        if of["role"] == "user" {
            let said = || parts.filter(|p| p["type"] == "text").filter_map(|p| whole(&p["text"])).collect::<Vec<_>>().join("\n");
            let asked = whole(&m["displayText"]).unwrap_or_else(said);
            all.push(json!({ "asked": asked, "pictures": list(&m["attachments"]).count(), "parts": [], "took": null }))
        } else if of["role"] == "assistant" {
            if all.is_empty() {
                all.push(json!({ "asked": "", "pictures": 0, "parts": [], "took": null }))
            }
            if let Some(to) = all.last_mut().and_then(|t| t["parts"].as_array_mut()) {
                to.extend(parts.filter_map(part))
            }
        }
    }
    all
}

/// By their document, the oldest first.
pub(super) fn read(vault: &Vault, most: usize, goes: &dyn Fn() -> bool) -> BTreeMap<PathBuf, Vec<Value>> {
    let mut known = BTreeMap::new();
    vault.each(BASE, "conversations", &|_| false, &mut |_, v, _| {
        let path = v["documentId"].as_str().and_then(|d| d.strip_prefix("file:")).map(PathBuf::from).filter(|p| p.is_absolute());
        if let (Some(id), Some(path)) = (word(&v["id"]), path) {
            known.insert(id.to_string(), (path, whole(&v["title"]).unwrap_or_default(), word(&v["updatedAt"]).and_then(seconds).unwrap_or(0)));
        }
        goes()
    });
    let mut last = BTreeMap::<&Path, Vec<(i64, &str)>>::new();
    known.iter().for_each(|(id, (path, _, at))| last.entry(path).or_default().push((*at, id)));
    let old: Vec<String> = last.into_values().flat_map(|mut l| {
        l.sort();
        l.truncate(l.len().saturating_sub(most));
        l.into_iter().map(|c| c.1.to_string())
    }).collect();
    old.iter().for_each(|id| _ = known.remove(id));
    let known = known;
    let mut all = BTreeMap::<PathBuf, Vec<Value>>::new();
    let skip = |keys: &[String]| keys.first().is_none_or(|id| !known.contains_key(id));
    vault.each(BASE, "messages", &skip, &mut |keys, v, _| {
        let Some((path, title, at)) = keys.first().and_then(|id| known.get(id)) else { return true };
        let turns = turns(&v);
        if !turns.is_empty() {
            all.entry(path.clone()).or_default().push(json!({ "id": number_of(&keys[0]), "at": at, "name": title, "who": 0, "own": "", "model": "", "without": [], "resume": null, "turns": turns }))
        }
        goes()
    });
    all.values_mut().for_each(|l| l.sort_by_key(|c| c["at"].as_i64()));
    all
}
