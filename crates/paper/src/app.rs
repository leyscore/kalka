// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The file open in the Paper app, asked over MCP. Each question counts for the person's plan there, so none
//! is asked twice, and what came before the last one allowed is kept.
use crate::html::Frame;
use crate::{Board, Came, File, Page, Why, build};
use kalka_jsx::Kid;
use kalka_net::{Error, Net};
use kalka_sites::{Mcp, Trouble};
use serde_json::{Map, Value, json};

/// Where the app answers, while it has a file open.
pub const HERE: &str = "http://127.0.0.1:29979/mcp";
/// How many pages are gone through, and how many artboards.
const PAGES: usize = 200;
const BOARDS: usize = 2_000;

/// Reads the file open in the app. `net` can be stopped from another thread, which ends it. It waits for the
/// app, and for the pictures: call it from a thread of its own.
pub fn from_app(net: &Net, at: &str) -> Result<Came, Why> {
    let mut m = Mcp::open(net, at, None).map_err(|t| why(&t))?;
    // Another program can answer there.
    if m.tool("get_basic_info").is_none() || m.tool("get_jsx").is_none() {
        return Err(Why::Closed);
    }
    let mut f = File::default();
    let first = info(&mut m, json!({}))?;
    f.name = [&first.head["file"]["name"], &first.is["fileName"], &first.is["name"]].iter().find_map(|v| v.as_str()).map(str::trim).filter(|n| !n.is_empty()).unwrap_or("Paper").into();
    let file = [&first.head["file"]["id"], &first.is["fileId"]].iter().find_map(|v| v.as_str()).map(String::from);
    f.tokens = tokens(&first.is["tokens"]);

    let mut pages = first.is["pages"].as_array().cloned().unwrap_or_default();
    pages.truncate(PAGES);
    if pages.is_empty() {
        pages.push(json!({ "id": first.is["pageId"], "name": "Page 1" }))
    }
    let here = pages.iter().position(|p| p["id"].is_string() && p["id"] == first.is["pageId"]).or_else(|| pages.iter().position(|p| p["isActive"] == true)).unwrap_or(0);
    let others = takes(&m, "get_basic_info", "pageId");
    let mut over = None;
    let mut count = 0;
    'pages: for (i, p) in pages.iter().enumerate() {
        let name = p["name"].as_str().filter(|n| !n.trim().is_empty()).map_or_else(|| format!("Page {}", i + 1), String::from);
        let boards = if i == here {
            first.is["artboards"].clone()
        } else if others && over.is_none() {
            match info(&mut m, json!({ "pageId": p["id"] })) {
                Ok(b) => b.is["artboards"].clone(),
                Err(w) => {
                    over = Some(w);
                    f.left += 1;
                    continue;
                }
            }
        } else {
            // Its artboards cannot be asked for: that there is a page is all that is known.
            f.left += 1;
            continue;
        };
        let mut page = Page { name, boards: vec![] };
        for b in boards.as_array().into_iter().flatten() {
            let Some(id) = b["id"].as_str() else { continue };
            count += 1;
            if over.is_some() || count > BOARDS {
                f.left += 1;
                continue;
            }
            match code(&mut m, id, file.as_deref()) {
                Ok(Some(tag)) => {
                    let n = |k: &str| b[k].as_f64().filter(|n| n.is_finite() && n.abs() < 1e7);
                    let at = n("x").zip(n("y")).or_else(|| n("left").zip(n("top"))).map(|p| (p.0 as f32, p.1 as f32));
                    let title = b["name"].as_str().unwrap_or("Artboard").to_string();
                    page.boards.push(Board { name: title, frame: Frame { at, size: (n("width"), n("height")) }, tag })
                }
                Ok(None) => f.left += 1,
                Err(w) => {
                    over = Some(w);
                    f.left += 1
                }
            }
            if net.is_stopped() {
                break 'pages;
            }
        }
        f.pages.push(page)
    }
    if net.is_stopped() {
        return Err(Why::Closed);
    }
    if let Some(w) = over.filter(|_| f.pages.iter().all(|p| p.boards.is_empty())) {
        return Err(w);
    }
    build(f, &mut kalka_web::pictures)
}

fn why(t: &Trouble) -> Why {
    match t {
        Trouble::Said(s) | Trouble::Refused(_, s) => said(s),
        Trouble::Net(Error::Status(429, _)) => Why::Limit,
        _ => Why::Closed,
    }
}
/// What went wrong, by the app's own words.
fn said(s: &str) -> Why {
    let s = s.to_lowercase();
    let has = |w: &str| s.contains(w);
    if has("limit reached") {
        Why::Limit
    } else if has("open a paper file") || has("no file") {
        Why::NoFile
    } else if has("not running") || has("n't running") || has("n’t running") {
        Why::Closed
    } else {
        Why::Unread
    }
}
/// Whether a tool knows an argument. Each version of the app has its own.
fn takes(m: &Mcp, tool: &str, arg: &str) -> bool {
    m.tool(tool).is_some_and(|t| t.takes["properties"].get(arg).is_some())
}

/// An answer: what it is about, then what it says.
struct Info {
    head: Value,
    is: Value,
}
/// The texts of an answer.
fn ask(m: &mut Mcp, tool: &str, with: Value) -> Result<Vec<String>, Why> {
    let (all, failed) = m.pieces(tool, with).map_err(|t| why(&t))?;
    let texts: Vec<String> = all.iter().filter_map(|p| p["text"].as_str()).map(String::from).collect();
    if failed { Err(said(&texts.join(" "))) } else { Ok(texts) }
}
fn info(m: &mut Mcp, with: Value) -> Result<Info, Why> {
    let texts = ask(m, "get_basic_info", with)?;
    let mut all: Vec<Value> = texts.iter().filter_map(|t| serde_json::from_str(t).ok()).filter(Value::is_object).collect();
    let i = all.iter().position(|v| v["artboards"].is_array()).ok_or_else(|| said(&texts.join(" ")))?;
    let is = all.swap_remove(i);
    Ok(Info { head: all.into_iter().find(|v| v["file"].is_object()).unwrap_or_default(), is })
}
/// The elements of an artboard. `None` when they could not be read: the next can still be.
fn code(m: &mut Mcp, id: &str, file: Option<&str>) -> Result<Option<kalka_jsx::Tag>, Why> {
    let mut with = Map::new();
    with.insert("nodeId".into(), json!(id));
    // Newer versions first; what a version does not take is not told to it.
    for (k, v) in [("styles", json!("inline")), ("format", json!("inline-styles")), ("expandInstances", json!(true)), ("includeRootPositioning", json!(true)), ("fileId", json!(file))] {
        if !v.is_null() && takes(m, "get_jsx", k) {
            with.insert(k.into(), v);
        }
    }
    let texts = match ask(m, "get_jsx", Value::Object(with)) {
        Err(Why::Unread) => return Ok(None),
        t => t?,
    };
    let jsx = texts.iter().find_map(|t| match serde_json::from_str::<Value>(t) {
        Ok(v) => ["jsx", "code"].iter().find_map(|k| v[k].as_str()).map(String::from),
        Err(_) => Some(t.clone()).filter(|t| t.contains('<')),
    });
    let kids = jsx.and_then(|j| kalka_jsx::elements(&j).ok()).unwrap_or_default();
    Ok(kids.into_iter().find_map(|k| if let Kid::Tag(t) = k { Some(t) } else { None }))
}
fn tokens(v: &Value) -> Vec<(String, String)> {
    let items = v["items"].as_array().or_else(|| v.as_array());
    let one = |t: &Value| {
        let value = match &t["value"] {
            Value::String(s) => s.clone(),
            v @ Value::Number(_) => v.to_string(),
            _ => return None,
        };
        let name = t["name"].as_str()?;
        Some((if name.starts_with("--") { name.into() } else { format!("--{name}") }, value))
    };
    items.into_iter().flatten().filter_map(one).collect()
}
