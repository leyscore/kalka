// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The way in to a headless tool: its own servers, asked with the token the person gave, which goes nowhere else.
use crate::Trouble;
use kalka_net::{Answer, Ask, Error, Net, Verb};
use serde_json::Value as Json;
use kalka_here::Instant;
use std::time::Duration;

const MOST: usize = 48 << 20;
/// The longest one waits for a tool that asks to be asked less.
const PATIENCE: Duration = Duration::from_secs(60);

pub struct Door {
    net: Net,
    /// Where it is asked, without a last `/`.
    pub home: String,
    token: String,
    /// What it wants said each time.
    pub always: Vec<(&'static str, String)>,
}
/// What was answered, and how many there are in all when the tool says it beside.
pub struct Said {
    pub body: Json,
    pub total: usize,
}
/// Whether an address is one of these servers, or of this computer.
fn is_one(home: &str, hosts: &[&str]) -> bool {
    let here = home.strip_prefix("http://").is_some_and(|h| matches!(h.split([':', '/']).next(), Some("localhost" | "127.0.0.1")));
    let host = home.strip_prefix("https://").map(|h| h.split('/').next().unwrap_or_default()).unwrap_or_default();
    here || hosts.iter().any(|h| h.strip_prefix('*').map_or(host == *h, |end| host.strip_suffix(end).is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'))))
}
impl Door {
    /// `hosts` are those of the tool; `*.api.sanity.io` is any one name before the rest.
    pub fn new(net: &Net, home: &str, hosts: &[&str], token: String) -> Result<Door, Trouble> {
        if !is_one(home, hosts) {
            return Err(Trouble::Net(Error::Address));
        }
        Ok(Door { net: net.clone(), home: home.trim_end_matches('/').into(), token, always: vec![] })
    }
    pub fn net(&self) -> &Net {
        &self.net
    }
    pub fn get(&self, path: &str) -> Result<Said, Trouble> {
        self.ask(Verb::GET, path, &[], None)
    }
    pub fn ask(&self, verb: Verb, path: &str, more: &[(&str, String)], body: Option<&Json>) -> Result<Said, Trouble> {
        let kind = self.always.iter().find(|a| a.0 == "content-type").map_or("application/json", |a| &a.1);
        self.bytes(verb, path, more, body.map(|b| (kind, b.to_string().into_bytes())))
    }
    /// Reads by a question too long for an address.
    pub fn look(&self, path: &str, question: &Json) -> Result<Json, Trouble> {
        Ok(self.sent(Verb::POST, path, &[], Some(("application/json", question.to_string().into_bytes())), true)?.body)
    }
    pub fn bytes(&self, verb: Verb, path: &str, more: &[(&str, String)], body: Option<(&str, Vec<u8>)>) -> Result<Said, Trouble> {
        let reads = verb == Verb::GET;
        self.sent(verb, path, more, body, reads)
    }
    /// Asks. Reading is tried again when the line breaks; writing is not, as it can have been done.
    fn sent(&self, verb: Verb, path: &str, more: &[(&str, String)], body: Option<(&str, Vec<u8>)>, reads: bool) -> Result<Said, Trouble> {
        let (start, mut wait, mut again) = (Instant::now(), Duration::from_millis(400), 0);
        loop {
            let mut ask = Ask::new(verb.clone(), format!("{}{path}", self.home)).header("accept", "application/json").secret("authorization", self.token.clone());
            for (n, v) in self.always.iter().filter(|a| a.0 != "content-type") {
                ask = ask.header(n, v.clone())
            }
            for (n, v) in more {
                ask = ask.header(n, v.clone())
            }
            if let Some((kind, b)) = &body {
                ask = ask.body(kind, b.clone())
            }
            let a: Answer = match self.net.send(ask) {
                Ok(a) => a,
                Err(Error::Broken(..) | Error::Late(_)) if reads && again < 2 => {
                    again += 1;
                    continue;
                }
                Err(e) => return Err(e.into()),
            };
            match a.status() {
                // Nothing was done: asking the same again is safe.
                429 => {
                    let told = ["retry-after", "x-contentful-ratelimit-reset"].iter().find_map(|h| a.header(h).parse::<f64>().ok());
                    wait = told.map_or(wait, |t| Duration::from_secs_f64(t.clamp(0.1, 60.0)))
                }
                500.. if reads && again < 2 => again += 1,
                code @ (400 | 403 | 404 | 409 | 412 | 422 | 423) => {
                    let why = match code {
                        403 => "rights",
                        404 => "gone",
                        409 | 412 => "version",
                        423 => "busy",
                        _ => "value",
                    };
                    let v = a.bytes(MOST).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
                    return Err(Trouble::Refused(why.into(), words(&v)));
                }
                204 => return Ok(Said { body: Json::Null, total: 0 }),
                _ => {
                    let a = a.good()?;
                    let total = a.header("total").parse().unwrap_or(0);
                    let b = a.bytes(MOST)?;
                    let body = if b.iter().all(u8::is_ascii_whitespace) { Json::Null } else { serde_json::from_slice(&b).map_err(|e| Trouble::Said(e.to_string()))? };
                    return Ok(Said { body, total });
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
                kalka_here::thread::sleep(Duration::from_millis(50).min(until.saturating_duration_since(Instant::now())))
            }
            wait = (wait * 2).min(Duration::from_secs(10))
        }
    }
}
/// Why a tool says no, in the words it has for it, wherever it puts them.
fn words(v: &Json) -> String {
    fn all(v: &Json, out: &mut Vec<String>) {
        match v {
            Json::String(s) if !s.is_empty() => out.push(s.clone()),
            Json::Array(a) => a.iter().for_each(|v| all(v, out)),
            _ => {}
        }
    }
    let mut out = vec![];
    for at in ["/message", "/error/description", "/error", "/error/items/0/error/description"] {
        all(v.pointer(at).unwrap_or(&Json::Null), &mut out)
    }
    for e in v["details"]["errors"].as_array().into_iter().flatten() {
        let path: Vec<String> = e["path"].as_array().into_iter().flatten().map(crate::s).collect();
        out.push(format!("{} ({})", [&e["details"], &e["name"]].iter().find_map(|t| t.as_str()).unwrap_or_default(), path.join(".")))
    }
    // `{ "slug": ["has already been taken"] }`
    if out.is_empty() {
        for (n, e) in v.as_object().into_iter().flatten() {
            let mut its = vec![];
            all(e, &mut its);
            out.extend(its.into_iter().map(|w| format!("{n}: {w}")))
        }
    }
    out.dedup();
    out.join("\n").chars().take(400).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_token_only_goes_to_its_tool() {
        let hosts = ["mapi.storyblok.com", "*.api.sanity.io"];
        for good in ["https://mapi.storyblok.com/v1", "https://ab12.api.sanity.io/v1", "http://127.0.0.1:9", "http://localhost/x"] {
            assert!(is_one(good, &hosts), "{good}")
        }
        for bad in ["http://mapi.storyblok.com", "https://mapi.storyblok.com.evil.example", "https://a.b.api.sanity.io", "https://.api.sanity.io", "https://evil.example/mapi.storyblok.com", "https://x@mapi.storyblok.com", "http://127.0.0.1.evil.example", "https://evil.example\\.api.sanity.io"] {
            assert!(!is_one(bad, &hosts), "{bad}")
        }
    }
    #[test]
    fn why_a_tool_says_no_is_found_where_it_says_it() {
        assert_eq!(words(&json!({ "slug": ["has already been taken"] })), "slug: has already been taken");
        assert_eq!(words(&json!({ "error": { "description": "no", "type": "x" } })), "no");
        assert_eq!(words(&json!({ "message": "Validation error", "details": { "errors": [{ "name": "required", "path": ["fields", "title"] }] } })), "Validation error\nrequired (fields.title)");
    }
}
