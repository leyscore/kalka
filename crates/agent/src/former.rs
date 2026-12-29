// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Agents that were connected to Kalka 0.3.2 and before through a program of their own: `kalka-mcp` from npm, the plugin
//! of Claude, the extension of Claude Desktop. That program finds the app by a note in a folder, asks `/health` whether it
//! is there, and sends each call of a tool to `/rpc`. It lists the tools it was made with: most do here what they did, some
//! under another name, and the others answer with what to call instead.
use serde_json::{Map, Value, json};
use kalka_here::fs;
use std::io;
use std::path::{Path, PathBuf};
use kalka_here::Instant;
use std::time::Duration;

/// The note by which that program finds the app; taken away with it.
pub struct Note(PathBuf);
impl Note {
    pub fn leave(at: PathBuf, port: u16, key: &str) -> io::Result<Note> {
        if let Some(folder) = at.parent().filter(|f| !kalka_here::exists(&f)) {
            let mut make = fs::DirBuilder::new();
            make.recursive(true);
            #[cfg(unix)]
            std::os::unix::fs::DirBuilderExt::mode(&mut make, 0o700);
            make.create(folder)?
        }
        let since = kalka_here::SystemTime::now().duration_since(kalka_here::UNIX_EPOCH).unwrap_or_default().as_millis();
        let note = json!({
            "socketPath": null, "httpPort": port, "authToken": key, "authRequired": true, "scope": "document", "disabledTools": [],
            "version": env!("CARGO_PKG_VERSION"), "pid": kalka_here::run_number(), "startedAt": since.to_string(),
        });
        crate::server::write_alone(&at, note.to_string().as_bytes())?;
        Ok(Note(at))
    }
}
impl Drop for Note {
    fn drop(&mut self) {
        // Another Kalka opened since left its own.
        if said(&self.0).is_some_and(|n| n["pid"] == kalka_here::run_number()) {
            let _ = fs::remove_file(&self.0);
        }
    }
}
fn said(at: &Path) -> Option<Value> {
    serde_json::from_slice(&fs::read(at).ok()?).ok()
}

/// One call: the tool to run here with what it is given, and who asks.
#[derive(Debug, PartialEq)]
pub struct Asked {
    pub name: String,
    pub args: Value,
    /// Its session and its name, as that program tells them.
    pub session: String,
    pub client: String,
}
/// Reads what is sent to `/rpc`. The error is for the agent to read.
pub fn read(mut body: Value) -> Result<Asked, String> {
    let command = body["command"].as_str().unwrap_or("").to_string();
    let mut args = match body.get_mut("args").map(Value::take) {
        Some(Value::Object(m)) => m,
        _ => Map::new(),
    };
    let agent = args.remove("agent").unwrap_or_default();
    let word = |k: &str| agent[k].as_str().unwrap_or("").to_string();
    let (session, client) = (word("session"), word("client"));
    let document = args.remove("document_id").and_then(|d| Some(d.as_str()?.to_string()));
    let page = args.remove("page_id").and_then(|p| Some(p.as_str()?.to_string()));
    let (name, args) = if command == "tool" {
        let name = args.get("name").and_then(Value::as_str).unwrap_or("").to_string();
        let args = match args.remove("args") {
            Some(Value::Object(m)) => m,
            _ => Map::new(),
        };
        (name, args)
    } else {
        (command, args)
    };
    let (name, args) = if name == "activate_document" {
        let Some(d) = document else { return Err("document_id is missing: the name of a document, from list_documents.".into()) };
        ("open_file".into(), json!({ "name": d }))
    } else {
        // Ran where the agent is instead, it would write in another document than the one it means.
        if document.is_some() {
            return Err("Kalka no longer takes document_id: go to the document with activate_document, then call again without it.".into());
        }
        if page.is_some() && name != "switch_page" {
            return Err("Kalka no longer takes page_id: go to the page with switch_page, then call again without it.".into());
        }
        now(&name, args)?
    };
    Ok(Asked { name, args, session, client })
}

/// Who is connected that way, the last one to call at the end.
#[derive(Default)]
pub struct Known(Vec<(String, u64, String, Instant)>);
impl Known {
    /// The session and the name of who asks. That program does not say who asks to undo, or to change documents: it is
    /// the only one that worked lately, or nobody, since it could be the work of another that would be undone.
    pub fn who(&mut self, asked: &Asked, now: Instant, new: impl FnOnce() -> u64) -> Option<(u64, String)> {
        let nameless = |a: &(String, u64, String, Instant)| a.0.is_empty();
        let at = if asked.session.is_empty() {
            let lately = self.0.iter().filter(|a| now.saturating_duration_since(a.3) < LATELY).count();
            if lately > 1 && !matches!(asked.name.as_str(), "open_file" if asked.args["name"].is_null()) {
                return None;
            }
            self.0.len().checked_sub(1)
        } else {
            // Who asked for a document before anything else is known by its first call that says who it is.
            self.0.iter().position(|a| a.0 == asked.session).or_else(|| self.0.iter().position(nameless))
        };
        let mut a = at.map_or_else(|| (String::new(), new(), String::new(), now), |i| self.0.remove(i));
        if !asked.session.is_empty() {
            a.0.clone_from(&asked.session);
            a.2 = asked.client.chars().filter(|c| !c.is_control()).take(60).collect()
        }
        a.3 = now;
        let who = (a.1, a.2.clone());
        if self.0.len() >= 64 {
            self.0.remove(0);
        }
        self.0.push(a);
        Some(who)
    }
}
const LATELY: Duration = Duration::from_secs(600);

/// A number, which some agents write in quotes.
fn number(v: &Value) -> Option<f64> {
    v.as_f64().or_else(|| v.as_str()?.trim().parse().ok())
}
fn px(v: &Value) -> Option<Value> {
    number(v).map(|n| format!("{n}px").into())
}

/// What a layer is changed with was a list of its own, `font_size`: it is CSS here.
fn operation(id: &Value, props: Map<String, Value>) -> Result<Value, String> {
    let mut o = Map::from_iter([("id".to_string(), id.clone())]);
    let mut styles = Map::new();
    for (k, v) in props {
        let css = match k.as_str() {
            "styles" => {
                if let Value::Object(m) = v {
                    styles.extend(m)
                }
                continue;
            }
            "text" | "name" | "visible" | "locked" | "attributes" => {
                o.insert(k, v);
                continue;
            }
            "classes" => {
                let all = v.as_array().map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" "));
                o.insert(k, all.map_or(v, Value::from));
                continue;
            }
            "x" | "y" => {
                o.insert(k, number(&v).map_or(v, Value::from));
                continue;
            }
            "width" | "height" => px(&v).map(|v| (k.clone(), v)),
            "opacity" => Some((k.clone(), v)),
            "font_weight" => Some(("font-weight".into(), v)),
            "font_size" => px(&v).map(|v| ("font-size".into(), v)),
            "corner_radius" => px(&v).map(|v| ("border-radius".into(), v)),
            "spacing" => px(&v).map(|v| ("gap".into(), v)),
            "padding" => px(&v).map(|v| ("padding".into(), v)),
            _ => None,
        };
        match css {
            Some((name, v)) => drop(styles.insert(name, v)),
            None => return Err(format!("{k} is not known here: write it as CSS, in styles: {{\"id\": {id}, \"props\": {{\"styles\": {{\"display\": \"flex\", \"gap\": \"16px\"}}}}}}. Nothing was changed.")),
        }
    }
    if !styles.is_empty() {
        o.insert("styles".into(), styles.into());
    }
    Ok(o.into())
}

/// The tool that does it here, and what it is given.
fn now(name: &str, mut a: Map<String, Value>) -> Result<(String, Value), String> {
    let (somewhere, tagged) = (a.contains_key("path"), a.get("tag").is_some_and(|t| t != "auto"));
    let mut take = |k: &str| a.remove(k).unwrap_or_default();
    let changes = |all: Vec<Value>| Ok(("batch_update".to_string(), json!({ "operations": all })));
    let run = |name: &str, args: Value| Ok((name.to_string(), args));
    let arrange = |ids: Value, how: &str| Ok(("arrange_layers".to_string(), json!({ "ids": ids, "how": how })));
    match name {
        "batch_update" => {
            let all = match take("operations") {
                Value::String(s) => serde_json::from_str(&s).map_err(|e| format!("operations is not JSON: {e}."))?,
                v => v,
            };
            let Value::Array(all) = all else { return Err("operations is a list: [{\"id\":\"2:4\",\"props\":{\"styles\":{\"gap\":\"16px\"}}}].".into()) };
            let one = |o: Value| {
                let Value::Object(mut o) = o else { return Err("Each operation is {\"id\", \"props\"}.".to_string()) };
                match o.remove("props") {
                    Some(Value::Object(p)) => operation(&o.remove("id").unwrap_or_default(), p),
                    // As this app has it.
                    _ => Ok(o.into()),
                }
            };
            changes(all.into_iter().map(one).collect::<Result<_, _>>()?)
        }
        "update_styles" => changes(vec![json!({ "id": take("id"), "styles": take("styles") })]),
        "update_node" => {
            let id = take("id");
            changes(vec![operation(&id, a)?])
        }
        "set_text" | "rename_node" => changes(vec![json!({ "id": take("id"), (if name == "set_text" { "text" } else { "name" }): take(if name == "set_text" { "text" } else { "name" }) })]),
        "set_visible" | "set_locked" => changes(vec![json!({ "id": take("id"), (&name[4..]): take("value") })]),
        "node_move" | "node_resize" => {
            let id = take("id");
            changes(vec![operation(&id, a)?])
        }
        "set_opacity" => changes(vec![json!({ "id": take("id"), "styles": { "opacity": take("value") } })]),
        "set_html_element" if !tagged => {
            let id = take("id");
            a.remove("tag");
            changes(vec![operation(&id, a)?])
        }
        "delete_node" => run(name, json!({ "ids": [take("id")] })),
        "get_screenshot" => {
            let large = number(&take("scale")).is_some_and(|s| s > 1.0);
            a.remove("maxEdge");
            a.insert("large".into(), large.into());
            run(name, a.into())
        }
        "find_nodes" => {
            if let Value::Object(s) = take("style") {
                let of = |k: &str| s.get(k).and_then(Value::as_str).unwrap_or("").to_string();
                a.insert("css".into(), format!("{}: {}", of("property"), of("value")).trim_end_matches([':', ' ']).into());
            }
            if let Some(k) = ["type", "variable", "tolerance", "page", "variable_match"].iter().find(|k| a.contains_key(**k)) {
                return Err(format!("find_nodes no longer takes {k}. It takes name, text, style, root_id and limit."));
            }
            if let Some(id) = a.remove("root_id") {
                a.insert("within".into(), id);
            } else if a.get("within").is_some_and(|w| w == "document" || w == "selection") {
                a.remove("within");
            }
            run(name, a.into())
        }
        "get_design_guide" => {
            a.retain(|_, v| v.as_str().is_some_and(|t| crate::guide::TOPICS.contains(&t)));
            run(name, a.into())
        }
        // Theirs is a search, whose words a component is not known by here.
        "get_components" => run(name, json!({})),
        "set_frame_review" => {
            let ready = take("ready") != Value::Bool(false);
            let status = take("status");
            run(name, json!({ "id": take("id"), "status": if !ready { "draft".into() } else if status.is_null() { "ready".into() } else { status } }))
        }
        "set_variable" => {
            let id = take("id");
            let Some(id) = id.as_str() else { return Err("id is missing: the name of the variable.".into()) };
            run(name, json!({ "variables": { id: take("value") }, "mode": take("mode").as_str().unwrap_or("") }))
        }
        "create_variable" => {
            let id = take("name");
            let Some(id) = id.as_str() else { return Err("name is missing.".into()) };
            run("set_variable", json!({ "variables": { id: take("value") } }))
        }
        "delete_variable" => run("delete_variables", json!({ "names": [take("id")] })),
        "get_variable_defs" | "find_variables" | "get_variable" | "list_collections" => run("list_variables", json!({})),
        "list_variables" => run(name, json!({})),
        "design_to_tokens" => run("list_variables", json!({ "as_tokens": true })),
        "list_documents" => run("open_file", json!({})),
        "open_file" => run(name, json!({ "name": take("path") })),
        "new_document" => {
            let path = take("path");
            let name = path.as_str().and_then(|p| Path::new(p).file_stem()?.to_str()).map(str::to_string);
            run("new_document", name.map_or_else(|| json!({}), |n| json!({ "name": n })))
        }
        "save_file" if somewhere => Err("Kalka saves a document where it is: call save_file without path. The person chooses another place with Save as.".into()),
        "get_current_page" => run("list_pages", json!({})),
        "node_tree" | "get_metadata" | "node_children" | "page_bounds" => {
            let id = a.remove("id").or_else(|| a.remove("nodeId"));
            let mut to = Map::new();
            id.map(|i| to.insert("root_id".into(), i));
            if name == "node_children" {
                to.insert("depth".into(), 1.into());
            } else if let Some(d) = a.remove("depth") {
                to.insert("depth".into(), d);
            }
            run("get_page_tree", to.into())
        }
        "node_bounds" | "get_computed_styles" => run("get_node", json!({ "id": take("id") })),
        "get_jsx" => run("get_code", json!({ "id": take("id"), "as": "react" })),
        "add_font" => run(name, json!({ "name": take("family") })),
        "search_fonts" | "list_available_fonts" | "list_fonts" => {
            let q = [take("query"), take("family")].into_iter().find(Value::is_string);
            run("find_fonts", q.map_or_else(|| json!({}), |q| json!({ "query": q })))
        }
        "search_icons" => run("find_icons", json!({ "icons": take("queries") })),
        "fetch_icons" => run("find_icons", json!({ "icons": take("names") })),
        "stock_photo" => {
            let all = match take("requests") {
                Value::String(s) => serde_json::from_str(&s).unwrap_or_default(),
                v => v,
            };
            match all.as_array().map(Vec::as_slice) {
                Some([one]) => {
                    let mut to = json!({ "query": one["query"], "replace_id": one["id"] });
                    match one["orientation"].as_str() {
                        Some("portrait") => to["shape"] = "3:4".into(),
                        Some("square") => to["shape"] = "1:1".into(),
                        _ => {}
                    }
                    run("find_photo", to)
                }
                _ => Err("stock_photo takes one request at a time now: call it once for each layer.".into()),
            }
        }
        "add_breakpoint" => run("add_screen_sizes", json!({ "ids": [take("id")] })),
        "group_nodes" => arrange(take("ids"), "group"),
        "ungroup_node" => arrange(json!([take("id")]), "ungroup"),
        "flatten_nodes" => arrange(take("ids"), "flatten"),
        "boolean_union" => arrange(take("ids"), "unite"),
        "boolean_subtract" => arrange(take("ids"), "subtract"),
        "boolean_intersect" => arrange(take("ids"), "intersect"),
        "boolean_exclude" => arrange(take("ids"), "exclude"),
        "export_image" | "export_svg" | "export_pdf" => {
            let format = match name {
                "export_svg" => "svg".into(),
                "export_pdf" => "pdf".into(),
                _ => take("format").as_str().unwrap_or("png").to_lowercase(),
            };
            let mut to = json!({ "format": format });
            for k in ["ids", "scale"] {
                if let Some(v) = a.remove(k) {
                    to[k] = v
                }
            }
            run("export_layers", to)
        }
        "lint" => run("check_design", a.remove("ids").and_then(|i| i.get(0).cloned()).map_or_else(|| json!({}), |i| json!({ "id": i }))),
        "create_instance" => {
            let id = take("component_id");
            a.insert("id".into(), id);
            run("use_component", json!({ "instances": [a] }))
        }
        "list_libraries" => run("find_library_components", json!({})),
        "search_library_components" => run("find_library_components", json!({ "query": take("query") })),
        "ask_user" => Err("Kalka cannot ask for you any more: ask the person here, in your own conversation.".into()),
        "render" | "node_replace_with" => Err(format!("{name} is gone: write HTML and CSS with write_html, in parent_id or in the place of replace_id.")),
        "get_interactions" => run(name, a.into()),
        // The same name for another thing, which would do something else than asked.
        "set_interactions" | "undo_all" => Err(gone(name)),
        _ if crate::catalog::named(name).is_some() => run(name, a.into()),
        _ => Err(gone(name)),
    }
}
fn gone(name: &str) -> String {
    format!(
        "This version of Kalka has no {name}. Looks are CSS: batch_update or update_styles, such as {{\"display\": \"flex\", \"gap\": \"16px\"}}. What is in a layer is HTML: write_html, or get_html then edit_html. \
         For the other tools, tell the person to connect you again from Kalka's settings, under MCP: this connection was made by an older version."
    )
}

/// The answer to `/rpc`, from that of a tool.
pub fn answer(r: &Value) -> Value {
    let content = r["content"].as_array().map_or(&[][..], Vec::as_slice);
    let text: Vec<&str> = content.iter().filter_map(|c| c["text"].as_str()).collect();
    let text = text.join("\n");
    if r["isError"] == true {
        return json!({ "ok": false, "error": text });
    }
    let mut pictures = content.iter().filter(|c| c["type"] == "image").map(|c| json!({ "base64": c["data"], "mimeType": c["mimeType"] }));
    let Some(mut first) = pictures.next() else { return json!({ "ok": true, "result": serde_json::from_str::<Value>(&text).ok().filter(Value::is_object).unwrap_or(text.into()) }) };
    first["images"] = pictures.collect();
    first["said"] = text.into();
    json!({ "ok": true, "result": first })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tool(name: &str, args: Value) -> Result<(String, Value), String> {
        read(json!({ "command": "tool", "args": { "name": name, "args": args, "agent": { "session": "a-b", "kind": "mcp", "client": "claude-code" } } })).map(|a| {
            assert_eq!((a.session.as_str(), a.client.as_str()), ("a-b", "claude-code"));
            (a.name, a.args)
        })
    }
    #[test]
    fn what_agents_knew_is_done_by_what_is_there() {
        let is = |name: &str, args: Value, now: &str, to: Value| {
            assert_eq!(tool(name, args), Ok((now.into(), to)), "{name}");
            assert!(crate::catalog::named(now).is_some(), "{now}")
        };
        let write = json!({ "html": "<p>Hi</p>", "done": true });
        is("write_html", write.clone(), "write_html", write);
        is("batch_update", json!({ "operations": "[{\"id\":\"0:5\",\"props\":{\"spacing\":8,\"text\":\"Hi\",\"styles\":{\"color\":\"red\"}}}]" }), "batch_update", json!({ "operations": [{ "id": "0:5", "text": "Hi", "styles": { "gap": "8px", "color": "red" } }] }));
        is("update_node", json!({ "id": "1", "x": "12", "font_size": 20 }), "batch_update", json!({ "operations": [{ "id": "1", "x": 12.0, "styles": { "font-size": "20px" } }] }));
        is("set_visible", json!({ "id": "1", "value": false }), "batch_update", json!({ "operations": [{ "id": "1", "visible": false }] }));
        is("set_text", json!({ "id": "1", "text": "a" }), "batch_update", json!({ "operations": [{ "id": "1", "text": "a" }] }));
        is("delete_node", json!({ "id": "1" }), "delete_node", json!({ "ids": ["1"] }));
        is("get_screenshot", json!({ "scale": 2, "maxEdge": 900 }), "get_screenshot", json!({ "large": true }));
        is("find_nodes", json!({ "style": { "property": "color", "value": "#f00" } }), "find_nodes", json!({ "css": "color: #f00" }));
        is("get_design_guide", json!({ "topic": "anti-slop" }), "get_design_guide", json!({}));
        is("ungroup_node", json!({ "id": "1" }), "arrange_layers", json!({ "ids": ["1"], "how": "ungroup" }));
        is("export_image", json!({ "format": "JPG", "ids": ["1"] }), "export_layers", json!({ "format": "jpg", "ids": ["1"] }));
        for (name, args) in [("ask_user", json!({})), ("render", json!({ "jsx": "" })), ("set_fill", json!({})), ("set_interactions", json!({})), ("find_nodes", json!({ "type": "TEXT" })), ("batch_update", json!({ "operations": [{ "id": "1", "props": { "sizing_horizontal": "FILL" } }] })), ("", json!({}))] {
            assert!(tool(name, args).is_err(), "{name}")
        }
    }
    #[test]
    fn nothing_is_written_in_another_document_than_the_one_meant() {
        assert!(read(json!({ "command": "tool", "args": { "name": "write_html", "args": { "html": "a" }, "document_id": "tab-2" } })).is_err());
        assert!(read(json!({ "command": "undo", "args": { "page_id": "0:1" } })).is_err());
        let a = read(json!({ "command": "activate_document", "args": { "document_id": "Shop" } })).unwrap();
        assert_eq!((a.name.as_str(), a.args), ("open_file", json!({ "name": "Shop" })));
        assert_eq!(read(json!({ "command": "list_documents" })).unwrap().name, "open_file");
        assert!([json!(null), json!([]), json!({ "command": 1 }), json!({ "command": "tool", "args": [] })].into_iter().all(|v| read(v).is_err()))
    }
    #[test]
    fn who_does_not_say_its_name_is_the_one_who_worked_last() {
        let (mut k, t, mut n) = (Known::default(), Instant::now(), 0);
        let mut who = |session: &str, name: &str, after: u64| {
            let asked = Asked { name: name.into(), args: json!({}), session: session.into(), client: session.into() };
            k.who(&asked, t + Duration::from_secs(after), || {
                n += 1;
                n
            })
        };
        assert_eq!(who("", "new_document", 0), Some((1, "".into())));
        assert_eq!(who("a", "write_html", 1), Some((1, "a".into())));
        assert_eq!(who("", "undo", 2), Some((1, "a".into())));
        assert_eq!(who("b", "write_html", 3), Some((2, "b".into())));
        assert_eq!((who("", "undo", 4), who("", "open_file", 4)), (None, Some((2, "b".into()))));
        assert_eq!(who("a", "write_html", 5), Some((1, "a".into())));
        assert_eq!((who("a", "write_html", 700), who("", "undo", 701)), (Some((1, "a".into())), Some((1, "a".into()))));
    }
    #[test]
    fn a_picture_comes_as_a_file_does() {
        let r = answer(&json!({ "content": [{ "type": "text", "text": "Drawn." }, { "type": "image", "mimeType": "image/jpeg", "data": "AA==" }], "isError": false }));
        assert_eq!(r, json!({ "ok": true, "result": { "base64": "AA==", "mimeType": "image/jpeg", "images": [], "said": "Drawn." } }));
        assert_eq!(answer(&json!({ "content": [{ "type": "text", "text": "no" }], "isError": true })), json!({ "ok": false, "error": "no" }));
    }
}
