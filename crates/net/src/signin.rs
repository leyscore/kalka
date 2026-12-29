// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Signing in to an MCP server in the person's browser: OAuth 2.1 with PKCE, where the server says by
//! itself who signs people in, and takes an app it never heard of.
//!
//! The browser comes back to an address of this computer, open for the time of the sign-in only; in a page, to another
//! page of the same place.
use crate::back::Desk;
use crate::{Answer, Ask, Error, Net, encoded};
use aws_lc_rs::{digest, rand};
use serde_json::{Value, json};
use kalka_here::{Instant, SystemTime, UNIX_EPOCH};
use std::time::Duration;
use ureq::http::Uri;

/// How long the person may take in their browser.
pub(crate) const MOST: Duration = Duration::from_secs(600);
/// A key about to end is renewed this many seconds before.
const BEFORE: i64 = 180;
/// More than any server says of itself.
const SAID: usize = 1 << 20;

/// What a sign-in leaves: the key to call with, and what renews it. It is a secret as a whole, so it has
/// no `Debug`.
#[derive(Clone, Default, PartialEq)]
pub struct Pass {
    /// Goes in `Authorization: Bearer …`.
    pub token: String,
    renew: String,
    /// In seconds since 1970; 0 when the server did not say.
    until: i64,
    client: String,
    secret: String,
    desk: String,
    resource: String,
}

#[derive(Debug)]
pub enum Refusal {
    /// The server does not say how to sign in, or not in a way that is safe.
    NoWay,
    /// It only takes the apps it knows.
    Stranger,
    /// The person said no in their browser.
    Declined,
    /// The server said no.
    No,
    /// Nothing came back from the browser.
    Late,
    /// This computer has no address to come back to.
    NoReturn,
    /// The sign-in ended: it takes a new one.
    Over,
    Net(Error),
}
impl From<Error> for Refusal {
    fn from(e: Error) -> Refusal {
        Refusal::Net(e)
    }
}

impl Pass {
    /// As one text, for the system's store.
    pub fn written(&self) -> String {
        json!({ "token": self.token, "renew": self.renew, "until": self.until, "client": self.client, "secret": self.secret, "desk": self.desk, "resource": self.resource }).to_string()
    }
    pub fn read(text: &str) -> Option<Pass> {
        let v: Value = serde_json::from_str(text).ok()?;
        let s = |name: &str| v[name].as_str().unwrap_or_default().to_string();
        let p = Pass { token: s("token"), renew: s("renew"), until: v["until"].as_i64().unwrap_or(0), client: s("client"), secret: s("secret"), desk: s("desk"), resource: s("resource") };
        (!p.token.is_empty()).then_some(p)
    }
    pub fn is_late(&self) -> bool {
        self.until != 0 && self.until - BEFORE < now()
    }
    /// The one that takes its place. This one may be worth nothing after that.
    pub fn renewed(&self, net: &Net) -> Result<Pass, Refusal> {
        if self.renew.is_empty() {
            return Err(Refusal::Over);
        }
        let a = self.ask(net, &[("grant_type", "refresh_token"), ("refresh_token", &self.renew)])?;
        match a.status() {
            // The server is tired, not the sign-in.
            429 | 500.. => Err(Error::Status(a.status(), String::new()).into()),
            _ => self.with(a).ok_or(Refusal::Over),
        }
    }
    fn ask(&self, net: &Net, what: &[(&str, &str)]) -> Result<Answer, Refusal> {
        let mut all = what.to_vec();
        all.push(("client_id", &self.client));
        if !self.resource.is_empty() {
            all.push(("resource", &self.resource))
        }
        if !self.secret.is_empty() {
            all.push(("client_secret", &self.secret))
        }
        let form = Ask::post(&self.desk).header("accept", "application/json").body("application/x-www-form-urlencoded", query(&all).into_bytes());
        Ok(net.send(form.sealed())?)
    }
    fn with(&self, a: Answer) -> Option<Pass> {
        self.given(&said(a)?)
    }
    fn given(&self, v: &Value) -> Option<Pass> {
        let token = v["access_token"].as_str().filter(|t| !t.is_empty() && !t.contains(|c: char| c.is_control() || c.is_whitespace()))?;
        let until = v["expires_in"].as_f64().map_or(0, |s| now().saturating_add(s as i64));
        // A server that gives no new one lets the last be used again.
        let renew = v["refresh_token"].as_str().unwrap_or(&self.renew);
        Some(Pass { token: token.into(), renew: renew.into(), until, ..self.clone() })
    }
}

/// Signs in with a code the person types on a page of the service: for an app it knows, which has no secret then.
/// `host` is `https://github.com`, `show` is given the code and the address of that page.
pub fn sign_in_by_code(net: &Net, host: &str, client: &str, show: impl FnOnce(&str, &str)) -> Result<Pass, Refusal> {
    let host = host.trim_end_matches('/');
    let form = |to: String, all: &[(&str, &str)]| net.send(Ask::post(to).header("accept", "application/json").body("application/x-www-form-urlencoded", query(all).into_bytes()).sealed());
    let v = said(form(format!("{host}/login/device/code"), &[("client_id", client)])?).ok_or(Refusal::Stranger)?;
    let (Some(device), Some(code), Some(page)) = (v["device_code"].as_str(), v["user_code"].as_str(), v["verification_uri"].as_str()) else { return Err(Refusal::Stranger) };
    // It is opened in their browser: nothing else than a page.
    if !page.starts_with("https://") && !page.starts_with("http://127.0.0.1") {
        return Err(Refusal::NoWay);
    }
    show(code, page);
    let start = Instant::now();
    let most = Duration::from_secs(v["expires_in"].as_u64().unwrap_or(900)).min(Duration::from_secs(1800));
    let mut every = v["interval"].as_u64().unwrap_or(5);
    let pass = Pass { client: client.into(), desk: format!("{host}/login/oauth/access_token"), ..Pass::default() };
    while start.elapsed() < most {
        let from = Instant::now();
        while from.elapsed() < Duration::from_secs(every) {
            if net.is_stopped() {
                return Err(Error::Stopped.into());
            }
            kalka_here::thread::sleep(Duration::from_millis(100))
        }
        let a = match form(pass.desk.clone(), &[("client_id", client), ("device_code", device), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")]) {
            Ok(a) if a.status() < 500 && a.status() != 429 => a,
            Err(Error::Stopped) => return Err(Error::Stopped.into()),
            // The network went for a moment: the code still holds.
            _ => continue,
        };
        let v = said(a).ok_or(Refusal::No)?;
        match v["error"].as_str() {
            None => return pass.given(&v).ok_or(Refusal::No),
            Some("authorization_pending") => {}
            Some("slow_down") => every = v["interval"].as_u64().unwrap_or(every + 5).max(every),
            Some("expired_token") => return Err(Refusal::Late),
            Some("device_flow_disabled" | "incorrect_client_credentials" | "Not Found") => return Err(Refusal::Stranger),
            Some(_) => return Err(Refusal::No),
        }
    }
    Err(Refusal::Late)
}

/// How a sign-in ended, for the page that is left in the browser.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum End {
    Done,
    Declined,
    Failed,
}

/// Signs in to this server. `end` writes the page the browser is left on, once it is known how it went. `open` is given the page to show in the browser; it all waits for the person,
/// or for [`Net::stop`].
pub fn sign_in(net: &Net, server: &str, end: impl Fn(End) -> String, open: impl FnOnce(String)) -> Result<Pass, Refusal> {
    let door = Door::of(net, server)?;
    let desk = Desk::open()?;
    let back = desk.address()?;

    let me = json!({
        "client_name": "Kalka", "redirect_uris": [back], "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"], "token_endpoint_auth_method": "none"
    });
    let v = said(net.send(Ask::post(&door.register).json(&me))?).ok_or(Refusal::Stranger)?;
    let client = v["client_id"].as_str().filter(|c| !c.is_empty()).ok_or(Refusal::Stranger)?;
    let secret = v["client_secret"].as_str().unwrap_or_default();
    let pass = Pass { client: client.into(), secret: secret.into(), desk: door.token, resource: door.resource, ..Pass::default() };

    let (verifier, state) = (by_chance::<32>()?, by_chance::<16>()?);
    let challenge = base64(digest::digest(&digest::SHA256, verifier.as_bytes()).as_ref());
    let mut all = vec![
        ("response_type", "code"),
        ("client_id", &pass.client),
        ("redirect_uri", &back),
        ("state", &state),
        ("code_challenge", &challenge),
        ("code_challenge_method", "S256"),
        ("resource", &pass.resource),
    ];
    if !door.scope.is_empty() {
        all.push(("scope", &door.scope))
    }
    open(format!("{}{}{}", door.page, if door.page.contains('?') { '&' } else { '?' }, query(&all)));

    let (browser, came) = desk.wait(net, &state)?;
    let r = pass.taken(net, &came, &door.issuer, &back, &verifier);
    let how = match r {
        Ok(_) => End::Done,
        Err(Refusal::Declined) => End::Declined,
        Err(_) => End::Failed,
    };
    // The browser may be closed by now: the sign-in holds all the same.
    browser.leave(&end(how));
    r
}
impl Pass {
    /// Trades what the browser brought back for the key.
    fn taken(&self, net: &Net, came: &[(String, String)], issuer: &str, back: &str, verifier: &str) -> Result<Pass, Refusal> {
        let of = |name: &str| came.iter().find(|p| p.0 == name).map(|p| p.1.as_str());
        // Another server that signs people in may have sent the browser here with a code of its own.
        if of("iss").is_some_and(|i| i != issuer) {
            return Err(Refusal::No);
        }
        if of("error") == Some("access_denied") {
            return Err(Refusal::Declined);
        }
        let code = of("code").filter(|c| !c.is_empty()).ok_or(Refusal::No)?;
        let a = self.ask(net, &[("grant_type", "authorization_code"), ("code", code), ("redirect_uri", back), ("code_verifier", verifier)])?;
        self.with(a).ok_or(Refusal::No)
    }
}

/// Where a server lets people in.
struct Door {
    resource: String,
    scope: String,
    issuer: String,
    page: String,
    token: String,
    register: String,
}
impl Door {
    fn of(net: &Net, server: &str) -> Result<Door, Refusal> {
        let (origin, path) = parted(server).ok_or(Error::Address)?;
        // It answers a stranger by saying where to look; else there are two places it may be.
        let hello = json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" });
        let a = net.send(Ask::post(server).header("accept", "application/json, text/event-stream").json(&hello).silence(Duration::from_secs(20)))?;
        let told = told(a.header("www-authenticate"), "resource_metadata").filter(|a| is_safe(a));
        drop(a);
        let usual = format!("{origin}/.well-known/oauth-protected-resource");
        let mut resource = Value::Null;
        for page in told.into_iter().chain([format!("{usual}{path}"), usual]) {
            let v = look(net, &page)?;
            // What another server says of itself is not about this one.
            if v["resource"].as_str().and_then(parted).is_some_and(|r| r.0 == origin) {
                resource = v;
                break;
            }
        }
        let issuer = resource["authorization_servers"][0].as_str().unwrap_or(&origin).to_string();
        let (at, path) = parted(&issuer).filter(|_| is_safe(&issuer)).ok_or(Refusal::NoWay)?;
        let mut pages = vec![format!("{at}/.well-known/oauth-authorization-server{path}"), format!("{at}/.well-known/openid-configuration{path}")];
        if !path.is_empty() {
            pages.push(format!("{at}{path}/.well-known/openid-configuration"))
        }
        for page in pages {
            let v = look(net, &page)?;
            let s = |name: &str| v[name].as_str().unwrap_or_default().to_string();
            if s("issuer").trim_end_matches('/') != issuer.trim_end_matches('/') {
                continue;
            }
            let d = Door {
                resource: resource["resource"].as_str().unwrap_or(server).into(),
                scope: words(&resource["scopes_supported"]).unwrap_or_default().join(" "),
                page: s("authorization_endpoint"),
                token: s("token_endpoint"),
                register: s("registration_endpoint"),
                issuer: s("issuer"),
            };
            if !is_safe(&d.page) || !is_safe(&d.token) || words(&v["code_challenge_methods_supported"]).is_some_and(|m| !m.contains(&"S256")) {
                return Err(Refusal::NoWay);
            }
            return if is_safe(&d.register) { Ok(d) } else { Err(Refusal::Stranger) };
        }
        Err(Refusal::NoWay)
    }
}

fn words(list: &Value) -> Option<Vec<&str>> {
    Some(list.as_array()?.iter().filter_map(Value::as_str).collect())
}
/// What a page says, nothing when there is no such page.
fn look(net: &Net, page: &str) -> Result<Value, Error> {
    Ok(said(net.send(Ask::get(page).header("accept", "application/json"))?).unwrap_or_default())
}
fn said(a: Answer) -> Option<Value> {
    if !(200..300).contains(&a.status()) {
        return None;
    }
    a.json(SAID).ok()
}

/// The machine of an address, and its path without the slash at its end.
pub(crate) fn parted(address: &str) -> Option<(String, String)> {
    let u: Uri = address.parse().ok()?;
    let at = format!("{}://{}", u.scheme_str()?, u.authority()?).to_lowercase();
    Some((at, u.path().trim_end_matches('/').into()))
}
/// Codes and keys go there: over a secure connection, or without leaving this computer.
pub(crate) fn is_safe(address: &str) -> bool {
    let Ok(u) = address.parse::<Uri>() else { return false };
    u.authority().is_some_and(|a| !a.as_str().contains('@')) && (u.scheme_str() == Some("https") || u.scheme_str() == Some("http") && u.host().is_some_and(crate::is_here))
}
/// A value in a header such as `Bearer error="…", resource_metadata="…"`.
fn told(header: &str, name: &str) -> Option<String> {
    let rest = header.split_once(&format!("{name}="))?.1;
    let v = rest.strip_prefix('"').map_or_else(|| rest.split([',', ' ']).next(), |r| r.split('"').next())?;
    Some(v.into())
}
pub(crate) fn query(all: &[(&str, &str)]) -> String {
    all.iter().map(|(n, v)| format!("{n}={}", encoded(v))).collect::<Vec<_>>().join("&")
}
/// What an address writes with `%` and `+`.
pub fn decoded(s: &str) -> String {
    let (b, mut out, mut i) = (s.as_bytes(), Vec::new(), 0);
    while i < b.len() {
        let two = (b[i] == b'%').then(|| b.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(std::str::from_utf8(h).ok()?, 16).ok());
        out.push(match two {
            Some(v) => {
                i += 2;
                v
            }
            None if b[i] == b'+' => b' ',
            None => b[i],
        });
        i += 1
    }
    String::from_utf8_lossy(&out).into_owned()
}
pub(crate) fn by_chance<const N: usize>() -> Result<String, Refusal> {
    let mut b = [0; N];
    rand::fill(&mut b).map_err(|_| Refusal::NoReturn)?;
    Ok(base64(&b))
}
/// As addresses take it, without the `=` at its end.
pub(crate) fn base64(b: &[u8]) -> String {
    const SIGNS: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let mut out = String::new();
    for three in b.chunks(3) {
        let n = three.iter().fold(0, |n, b| n << 8 | *b as usize) << (8 * (3 - three.len()));
        for i in 0..=three.len() {
            out.push(SIGNS[n >> (18 - 6 * i) & 63] as char)
        }
    }
    out
}
fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn what_goes_in_addresses() {
        // The example of RFC 7636.
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        assert_eq!(base64(digest::digest(&digest::SHA256, verifier.as_bytes()).as_ref()), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        assert_eq!((base64(b"a").as_str(), base64(b"ab").as_str(), base64(b"abc").as_str()), ("YQ", "YWI", "YWJj"));
        assert_eq!(decoded(&encoded("a b/ç+%")), "a b/ç+%");
        assert_eq!(decoded("a+b%2"), "a b%2");
        assert_eq!(parted("https://A.b/mcp/"), Some(("https://a.b".into(), "/mcp".into())));
        assert_eq!(told("Bearer error=\"x\", resource_metadata=\"https://a/b\"", "resource_metadata").as_deref(), Some("https://a/b"));
        for a in ["http://a.b/", "http://localhost.evil.com/", "https://a@b/", "file:///a", ""] {
            assert!(!is_safe(a), "{a}")
        }
        assert!(is_safe("https://a.b/c") && is_safe("http://127.0.0.1:80/") && is_safe("http://[::1]/"));
    }
    #[test]
    fn a_pass_is_read_as_it_was_written() {
        let p = Pass { token: "t".into(), renew: "r".into(), until: now() + 60, client: "c".into(), secret: "s".into(), desk: "d".into(), resource: "x".into() };
        assert!(Pass::read(&p.written()) == Some(p.clone()) && p.is_late());
        assert!(!Pass { until: 0, ..p.clone() }.is_late() && !Pass { until: now() + 600, ..p }.is_late());
        assert!(Pass::read("{}").is_none() && Pass::read("a key").is_none());
    }
}
