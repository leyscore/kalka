// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How the MCP server of Webflow is asked. Its tools gather several actions each, and how these are written has changed
//! from one version to the next: what a tool says it takes decides how it is asked.
use crate::{Mcp, Trouble, s};
use kalka_net::Error;
use serde_json::{Map, Value, json};
use std::time::Duration;

/// The most actions given at once.
const TOGETHER: usize = 20;
/// How long to wait when Webflow says it was asked too much, which it counts by the minute.
const WAITS: [u64; 4] = [2, 8, 20, 35];
const WHY: &str = "Reading or changing the contents of a site for the person who owns it, at their request, from the design application they work in.";

type With<'w> = &'w [(&'w str, Value)];

/// Asks for an action of whichever tool has it.
pub fn act(m: &mut Mcp, action: &str, with: With) -> Result<Value, Trouble> {
    let mut waits = WAITS.iter();
    loop {
        match once(m, action, with) {
            Err(e) if is_too_much(&e) => match waits.next() {
                Some(w) => pause(m, *w)?,
                None => return Err(Trouble::Refused("later".into(), String::new())),
            },
            r => return r,
        }
    }
}
fn once(m: &mut Mcp, action: &str, with: With) -> Result<Value, Trouble> {
    let (tool, args) = asked(m, action, &[with]).ok_or_else(|| lacks(action))?;
    let v = m.call(&tool, args).map_err(understood)?;
    let mut all = answers(m, v);
    if all.len() == 1 { all.remove(0) } else { all.into_iter().collect::<Result<Vec<_>, _>>().map(Value::Array) }
}
/// The same action for each of these, in as few calls as can be.
pub fn act_all(m: &mut Mcp, action: &str, each: &[Vec<(&str, Value)>]) -> Vec<Result<Value, Trouble>> {
    let mut out = vec![];
    for some in each.chunks(TOGETHER) {
        let with: Vec<With> = some.iter().map(Vec::as_slice).collect();
        let together = asked(m, action, &with).filter(|(_, a)| a["actions"].is_array());
        let got = match together.map(|(tool, args)| m.call(&tool, args)) {
            Some(Ok(v)) => answers(m, v),
            _ => vec![],
        };
        // One alone waits when it has to, and says why it fails.
        let whole = got.len() == some.len();
        let mut got = got.into_iter();
        for w in some {
            out.push(match got.next().filter(|_| whole) {
                Some(Ok(v)) => Ok(v),
                Some(Err(e)) if !is_too_much(&e) => Err(e),
                _ => act(m, action, w),
            })
        }
    }
    out
}
/// The same for what changes a page, whose tools answer with how it went beside what they found.
pub fn touch(m: &mut Mcp, action: &str, with: With) -> Result<Value, Trouble> {
    told(act(m, action, with)?)
}
pub fn touch_all(m: &mut Mcp, action: &str, each: &[Vec<(&str, Value)>]) -> Vec<Result<Value, Trouble>> {
    act_all(m, action, each).into_iter().map(|r| r.and_then(told)).collect()
}
/// Makes elements of some HTML, at the end of an element, and answers what it made. This tool has no name for its only
/// action.
pub fn build(m: &mut Mcp, with: With, one: Value) -> Result<Value, Trouble> {
    let t = m.tools.iter().find(|t| t.takes["properties"]["actions"]["items"]["properties"]["html"].is_object()).ok_or_else(|| lacks("the making of elements"))?;
    let mut args = beside(&t.takes["properties"], with, &m.thread);
    args.insert("actions".into(), json!([one]));
    let (name, args) = (t.name.clone(), Value::Object(args));
    let v = m.call(&name, args).map_err(understood)?;
    told(answers(m, v).pop().unwrap_or(Ok(Value::Null))?)
}
pub fn builds(m: &Mcp) -> bool {
    m.tools.iter().any(|t| t.takes["properties"]["actions"]["items"]["properties"]["html"].is_object())
}
/// What such an answer found, or why it did not go.
fn told(v: Value) -> Result<Value, Trouble> {
    let mut one = match v {
        // Some tools give what they found bare.
        Value::Array(mut a) if a.first().is_some_and(|f| f["status"].is_string()) => a.swap_remove(0),
        v => v,
    };
    if one["status"] != "error" {
        return Ok(if one["status"].is_string() { one["data"].take() } else { one });
    }
    let why = one["data"].as_array().into_iter().flatten().find_map(|d| d["error"].as_str()).map_or_else(|| s(&one["message"]), Into::into);
    Err(refused(None, &json!({ "message": why })))
}
fn pause(m: &Mcp, seconds: u64) -> Result<(), Trouble> {
    for _ in 0..seconds * 10 {
        if m.net().is_stopped() {
            return Err(Error::Stopped.into());
        }
        kalka_here::thread::sleep(Duration::from_millis(100))
    }
    Ok(())
}
fn is_too_much(e: &Trouble) -> bool {
    matches!(e, Trouble::Net(Error::Status(429, _))) || matches!(e, Trouble::Refused(c, _) if c == "429")
}
fn lacks(action: &str) -> Trouble {
    Trouble::Said(format!("Webflow no longer has {action}"))
}

/// Whether some tool has this action, and takes this for it.
pub fn takes(m: &Mcp, action: &str, name: Option<&str>) -> bool {
    m.tools.iter().filter_map(|t| form(&t.takes, action)).any(|f| name.is_none_or(|n| same(f.props(), n).is_some() || same(&f.props()["request"]["properties"], n).is_some()))
}
/// The tool to call for an action, and what to give it.
fn asked(m: &Mcp, action: &str, each: &[With]) -> Option<(String, Value)> {
    // Publishing is in two of them for now, and stays in the one named after it.
    let named = |n: &str| action.contains("publish") && !n.contains("publish");
    let mut tools: Vec<_> = m.tools.iter().filter(|t| form(&t.takes, action).is_some()).collect();
    tools.sort_by_key(|t| named(&t.name));
    let t = tools.first()?;
    Some((t.name.clone(), written(&t.takes, action, each, &m.thread)?))
}
/// How a tool wants one of its actions.
enum Form<'t> {
    /// `actions: [{ list_sites: {} }]`, with a name for each when it wants one.
    Listed(&'t Value, bool),
    /// `action: "list_sites"`, with what it takes beside it.
    Alone(&'t Value),
}
impl<'t> Form<'t> {
    fn props(&self) -> &'t Value {
        match self {
            Form::Listed(p, _) | Form::Alone(p) => p,
        }
    }
}
fn form<'t>(takes: &'t Value, action: &str) -> Option<Form<'t>> {
    let props = &takes["properties"];
    let items = &props["actions"]["items"];
    let kinds = ["anyOf", "oneOf"].iter().filter_map(|k| items[*k].as_array()).flatten().chain(std::iter::once(items));
    for k in kinds {
        let of = &k["properties"];
        if of[action].is_object() {
            return Some(Form::Listed(&of[action]["properties"], of["label"].is_object()));
        }
    }
    let one = &props["action"];
    (one["enum"].as_array().is_some_and(|e| e.iter().any(|v| v == action)) || one["const"] == action).then_some(Form::Alone(props))
}
/// What to give a tool for an action, `None` when it does not have it that way.
fn written(takes: &Value, action: &str, each: &[With], thread: &str) -> Option<Value> {
    let props = &takes["properties"];
    let mut out = match form(takes, action)? {
        Form::Listed(of, label) => {
            let one = |w: &With| {
                let mut a = Map::from_iter([(action.to_string(), Value::Object(placed(of, w)))]);
                if label {
                    a.insert("label".into(), action.into());
                }
                Value::Object(a)
            };
            Map::from_iter([("actions".to_string(), each.iter().map(one).collect::<Value>())])
        }
        Form::Alone(of) => {
            let [with] = each else { return None };
            let mut a = placed(of, with);
            a.insert("action".into(), action.into());
            a
        }
    };
    out.extend(beside(props, each.first().copied().unwrap_or_default(), thread));
    Some(Value::Object(out))
}
/// What a tool takes beside its actions.
fn beside(props: &Value, with: With, thread: &str) -> Map<String, Value> {
    let mut out = Map::new();
    // Some want to be told who calls, why, and that it goes on from the last call.
    for (name, v) in [("context", WHY), ("agent_id", "kalka|desktop|kalka1"), ("session_id", if thread.is_empty() { "start" } else { thread })] {
        if props[name].is_object() {
            out.insert(name.into(), v.into());
        }
    }
    // The site and the page.
    for (name, v) in with {
        if let Some(n) = same(props, name).filter(|n| !out.contains_key(n) && n != "actions" && n != "action") {
            out.insert(n, v.clone());
        }
    }
    out
}
/// The arguments under the names this version gives them, `site_id` or `siteId`, and in its `request` those that go
/// there. What it does not know is left out: it would refuse the whole for it.
fn placed(props: &Value, with: With) -> Map<String, Value> {
    let mut out = Map::new();
    let inner = &props["request"];
    let mut request = Map::new();
    for (n, v) in with {
        if let Some(n) = same(props, n) {
            out.insert(n, v.clone());
        } else if let Some(n) = same(&inner["properties"], n) {
            request.insert(n, v.clone());
        } else if inner.is_object() && !inner["properties"].is_object() || !props.is_object() {
            request.insert((*n).into(), v.clone());
        }
    }
    if !request.is_empty() {
        out.insert("request".into(), request.into());
    }
    out
}
fn same(props: &Value, name: &str) -> Option<String> {
    let bare = |s: &str| s.replace('_', "").to_ascii_lowercase();
    props.as_object()?.keys().find(|k| bare(k) == bare(name)).cloned()
}

/// What each action answers. One that fails says so in its place, the others go on.
fn answers(m: &mut Mcp, v: Value) -> Vec<Result<Value, Trouble>> {
    let all = match v {
        Value::Array(a) => a,
        v => vec![v],
    };
    let mut out = vec![];
    for mut v in all {
        let told = if v["mcp_session"].is_object() { v["mcp_session"].to_string() } else { v.as_str().filter(|t| t.starts_with("[session_id")).map(Into::into).unwrap_or_default() };
        if let Some(t) = thread(&told) {
            m.thread = t
        }
        if v.is_string() && !told.is_empty() {
            continue;
        }
        out.push(if v["error"].is_object() {
            Err(refused(v["error"]["status"].as_u64(), &v["error"]))
        } else if v["action"].is_string() && !v["result"].is_null() {
            Ok(v["result"].take())
        } else {
            Ok(v)
        })
    }
    out
}
/// The name Webflow gave this conversation, somewhere in these words.
fn thread(words: &str) -> Option<String> {
    let mut all = words.split(|c: char| !c.is_ascii_alphanumeric() && c != '_').filter(|w| w.starts_with("ses_") && w.len() == 31);
    all.next_back().map(Into::into)
}
/// A failure of the whole call, which older versions say with their own error inside.
fn understood(e: Trouble) -> Trouble {
    match e {
        Trouble::Said(w) => refused(None, &json!({ "message": w })),
        e => e,
    }
}
/// By its number, given or somewhere in the words: `Status code: 404`, `"statusCode":404`.
fn refused(status: Option<u64>, error: &Value) -> Trouble {
    let words = &s(&error["message"]);
    let found = || {
        let low = words.to_ascii_lowercase();
        let at = ["status code", "statuscode"].iter().find_map(|k| Some(low.find(k)? + k.len()))?;
        low[at..].trim_start_matches(|c: char| !c.is_ascii_digit()).get(..3)?.parse().ok()
    };
    let said = said(words, &error["details"]);
    let code = match status.or_else(found) {
        Some(401) => return Trouble::Over,
        Some(400 | 422) => "value",
        Some(403) => "rights",
        Some(404) => "gone",
        Some(409) => "state",
        Some(429) => "429",
        // Those of a page say it in words only.
        _ if words.contains("not found") => "gone",
        _ if words.contains("[Conflict]") => "state",
        _ => return Trouble::Said(said),
    };
    Trouble::Refused(code.into(), said)
}
/// The sentence for a person in what its API answers: `NotFoundError Status code: 404 Body: { "message": … }`, or the
/// message itself with its details beside it.
fn said(words: &str, beside: &Value) -> String {
    let body = words.find("Body:").and_then(|i| serde_json::from_str::<Value>(words[i + 5..].trim()).ok()).or_else(|| serde_json::from_str(words).ok());
    let body = body.map(|b| if b["error"]["body"].is_object() { b["error"]["body"].clone() } else { b });
    let one = |v: &Value| v["message"].as_str().map(String::from);
    let mut out = body.as_ref().and_then(one).unwrap_or_else(|| words.into());
    for d in body.iter().map(|b| &b["details"]).chain([beside]).flat_map(|d| d.as_array().into_iter().flatten()) {
        let more = [&d["param"], &d["description"]].map(s).into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join(": ");
        if !more.is_empty() {
            out.push_str(&format!(" ({more})"))
        }
    }
    out.chars().take(300).collect()
}
/// What it lists under this name, wherever the answer holds it.
pub fn listed(v: &Value, name: &str) -> Vec<Value> {
    super::all_of(v, name).into_iter().cloned().collect()
}
/// How many there are in all, whatever this page of them holds.
pub fn total(v: &Value) -> Option<usize> {
    v["pagination"]["total"].as_u64().map(|n| n as usize)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_action_is_written_as_the_tool_takes_it() {
        let site: With = &[("site_id", json!("s"))];
        let write = |t: &Value, a: &str, w: With| written(t, a, &[w], "");
        let many = json!({ "properties": { "context": {}, "actions": { "items": { "properties": { "get_collection_list": { "type": "object", "properties": { "siteId": {} } } } } } } });
        let v = write(&many, "get_collection_list", site).unwrap();
        assert!(v["actions"] == json!([{ "get_collection_list": { "siteId": "s" } }]) && v["context"].is_string() && v.get("siteId").is_none());
        let one = json!({ "properties": { "action": { "enum": ["get_collection_list"] }, "site_id": {} } });
        assert_eq!(write(&one, "get_collection_list", site), Some(json!({ "site_id": "s", "action": "get_collection_list" })));
        assert_eq!(write(&one, "publish", &[]), None);
        // As version 2.4 has it.
        let of = |n: &str, p: Value| json!({ "properties": { "label": {}, n: { "type": "object", "properties": p } } });
        let now = json!({ "properties": { "session_id": {}, "agent_id": {}, "context": {}, "pageId": {}, "actions": { "items": { "anyOf": [of("a", json!({})), of("list_collection_items", json!({ "collection_id": {}, "request": { "type": "object", "properties": { "limit": {}, "cmsLocaleId": {} } } }))] } } } });
        let with: With = &[("collection_id", json!("c")), ("limit", json!(9)), ("cms_locale_id", json!("l")), ("unknown", json!(1)), ("page_id", json!("p"))];
        let v = written(&now, "list_collection_items", &[with, with], "ses_1").unwrap();
        let action = json!({ "label": "list_collection_items", "list_collection_items": { "collection_id": "c", "request": { "limit": 9, "cmsLocaleId": "l" } } });
        assert_eq!((&v["actions"], &v["session_id"], &v["pageId"]), (&json!([action, action]), &json!("ses_1"), &json!("p")));
    }
    #[test]
    fn a_refusal_is_understood() {
        // Word for word what the server answers.
        let gone = "NotFoundError\nStatus code: 404\nBody: {\n  \"message\": \"Requested resource not found: The site cannot be found\",\n  \"code\": \"resource_not_found\",\n  \"details\": []\n}";
        for n in [Some(404), None] {
            assert!(matches!(refused(n, &json!({ "message": gone })), Trouble::Refused(c, w) if c == "gone" && w == "Requested resource not found: The site cannot be found"))
        }
        assert!(matches!(refused(None, &json!({ "message": "{\"name\":\"\",\"error\":{\"statusCode\":403,\"body\":{\"message\":\"No\"}}}" })), Trouble::Refused(c, w) if c == "rights" && w == "No"));
        assert!(matches!(refused(None, &json!({ "message": "No such list" })), Trouble::Said(w) if w == "No such list"));
        let value = json!({ "name": "WebflowApiError", "message": "Validation Error", "status": 400, "details": [{ "param": "slug", "description": "Unique value is already in database: 'a'" }] });
        assert!(matches!(refused(Some(400), &value), Trouble::Refused(c, w) if c == "value" && w == "Validation Error (slug: Unique value is already in database: 'a')"));
        let id = format!("ses_{}", "a1".repeat(13) + "b");
        assert_eq!(thread(&format!("[session_id issued — see x]\nsession_id: {id}\nThis")), Some(id));
    }
}
