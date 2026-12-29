// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A Kalka server: where a team keeps its files and edits them together. What it says of itself, how a
//! member signs in to it, and the calls they make then.
//!
//! ```no_run
//! use kalka_net::{Net, Server, server_address};
//!
//! let net = Net::new();
//! let at = server_address("kalka.example.com").unwrap();
//! let found = Server::look(&net, &at)?;
//! println!("{} takes a password: {}", found.name, found.password);
//! let (server, me) = Server::enter(&net, &at, "ada@example.com", "…")?;
//! println!("{}", me.name);
//! let files = net.send(server.ask("GET".parse().unwrap(), "/api/documents"))?.good()?;
//! # Ok::<(), kalka_net::Refused>(())
//! ```
use crate::address::is_near;
use crate::signin::{base64, by_chance, decoded, parted, query};
use crate::{Answer, Ask, Error, Net, Refusal};
use aws_lc_rs::digest;
use serde_json::{Value, json};
use std::time::Duration;
use ureq::http::{Method, Uri};

const SAID: usize = 8 << 20;
/// A server answers these at once, or not at all.
pub(crate) const SILENCE: Duration = Duration::from_secs(20);

/// The address of a server as people type it, made whole: `kalka.example.com/` is
/// `https://kalka.example.com`, and one of this computer or its network goes without encryption when
/// nothing is said. What is behind `?` and `#` is left out, as it is no part of a server.
pub fn server_address(typed: &str) -> Option<String> {
    let t = typed.trim().split(['?', '#']).next()?.trim_end_matches('/');
    let whole = if typed.contains("://") {
        t.to_string()
    } else {
        let near = format!("http://{t}").parse::<Uri>().is_ok_and(|u| u.host().is_some_and(is_near));
        format!("{}://{t}", if near { "http" } else { "https" })
    };
    let (at, path) = parted(&whole)?;
    let web = at.starts_with("https://") || at.starts_with("http://");
    (web && !at.contains('@') && !at.ends_with("//") && whole.len() <= 2048).then(|| at + &path)
}

/// What a server says to someone who is not signed in.
#[derive(Clone, PartialEq, Debug)]
pub struct Found {
    pub name: String,
    /// Nobody is there yet: its first administrator is created on its page.
    pub empty: bool,
    /// It takes an email and a password.
    pub password: bool,
    /// It lets a company sign its people in: the name to show, and where that starts.
    pub company: Option<(String, String)>,
}

/// Who is signed in, as the server knows them.
#[derive(Clone, PartialEq, Debug)]
pub struct Member {
    pub id: String,
    pub name: String,
    pub email: String,
    /// `admin`, `editor` or `viewer`.
    pub role: String,
}

#[derive(Debug)]
pub enum Refused {
    /// No Kalka server there.
    NotThere,
    /// Not this email with this password.
    Wrong,
    /// Too many tries.
    Often,
    /// An administrator turned the account off.
    Off,
    /// It only takes people their company signs in.
    ByCompany,
    /// The company's sign-in ended, or is another one's.
    Over,
    /// The member's session ended.
    Ended,
    /// It takes an administrator.
    NotAllowed,
    /// More than the server takes.
    Large,
    /// The plan of the workspace does not go that far. In its words.
    Plan(String),
    /// Something went wrong there.
    Failed,
    Net(Error),
}
impl From<Error> for Refused {
    fn from(e: Error) -> Refused {
        Refused::Net(e)
    }
}

/// A server and the key of who is signed in there: a secret, so it has no `Debug`.
#[derive(Clone)]
pub struct Server {
    pub url: String,
    pub token: String,
}

impl Server {
    /// Looks at who is at this address, one made by [`server_address`].
    pub fn look(net: &Net, url: &str) -> Result<Found, Refused> {
        let a = net.send(Ask::get(format!("{url}/api/server")).header("accept", "application/json").silence(SILENCE))?;
        let v: Value = match a.status() {
            200..300 => a.json(SAID).map_err(|_| Refused::NotThere)?,
            429 => return Err(Refused::Often),
            500.. => return Err(Refused::Failed),
            _ => return Err(Refused::NotThere),
        };
        if v["kalkaServer"] != true {
            return Err(Refused::NotThere);
        }
        let sso = &v["auth"]["sso"];
        let start = sso["startPath"].as_str().filter(|p| p.starts_with('/'));
        Ok(Found { name: line(&v["name"], "Kalka"), empty: v["setupRequired"] == true, password: v["auth"]["password"] == true, company: start.map(|p| (line(&sso["label"], ""), p.into())) })
    }
    pub fn enter(net: &Net, url: &str, email: &str, password: &str) -> Result<(Server, Member), Refused> {
        Server::by(net, url, "/api/auth/login", &json!({ "email": email, "password": password }))
    }
    fn by(net: &Net, url: &str, path: &str, what: &Value) -> Result<(Server, Member), Refused> {
        let v = said(net.send(Ask::post(format!("{url}{path}")).json(what).silence(SILENCE).sealed())?)?;
        let token = v["token"].as_str().filter(|t| !t.is_empty() && t.chars().all(|c| c.is_ascii_graphic())).ok_or(Refused::Failed)?;
        Ok((Server { url: url.into(), token: token.into() }, member(&v["user"])?))
    }
    /// A call of the member: `path` is after the server's address, such as `/api/documents`. A `401` says
    /// that their session ended.
    pub fn ask(&self, method: Method, path: &str) -> Ask {
        // How this app holds the document of a room: Kalka Cloud has rooms of the app before it, which held them otherwise.
        Ask::new(method, format!("{}{path}", self.url)).header("x-kalka-room", "2").secret("authorization", format!("Bearer {}", self.token))
    }
    /// Who is signed in. `None` once the session ended.
    pub fn me(&self, net: &Net) -> Result<Option<Member>, Refused> {
        let a = net.send(self.ask(Method::GET, "/api/me").silence(SILENCE))?;
        if a.status() == 401 { Ok(None) } else { member(&said(a)?).map(Some) }
    }
    /// Ends the session there.
    pub fn leave(&self, net: &Net) -> Result<(), Refused> {
        net.send(self.ask(Method::POST, "/api/auth/logout").silence(SILENCE))?;
        Ok(())
    }
}

/// A sign-in by the person's company, in their browser. A server only sends the browser back to itself or
/// to a `kalka:` address, which belongs to the app that is installed: so it ends on a page of the server
/// that changes nothing, and the person brings the address of that page back. The code in it is worth
/// nothing without `verifier`, which stays here.
pub struct Company {
    url: String,
    verifier: String,
    state: String,
    /// The page to show in the browser.
    pub page: String,
}

impl Company {
    /// `start` is what [`Found::company`] says.
    pub fn new(url: &str, start: &str) -> Result<Company, Refusal> {
        let (verifier, state) = (by_chance::<32>()?, by_chance::<16>()?);
        let challenge = base64(digest::digest(&digest::SHA256, verifier.as_bytes()).as_ref());
        // Its own page takes the code out of the address at once; this one leaves it there.
        let back = format!("{url}/healthz?state={state}");
        let page = format!("{url}{start}{}{}", if start.contains('?') { '&' } else { '?' }, query(&[("return", &back), ("code_challenge", &challenge), ("code_challenge_method", "S256")]));
        Ok(Company { url: url.into(), verifier, state, page })
    }
    /// The code in the address the browser ended at, when it is the end of this very sign-in.
    pub fn code(&self, address: &str) -> Option<String> {
        let rest = address.trim().strip_prefix(&self.url)?.split_once('?')?.1.split('#').next()?;
        let of = |name: &str| rest.split('&').filter_map(|p| p.split_once('=')).find(|p| p.0 == name).map(|p| decoded(p.1));
        of("code").filter(|c| !c.is_empty() && of("state").as_deref() == Some(&self.state))
    }
    /// Gives the code for a session.
    pub fn enter(&self, net: &Net, code: &str) -> Result<(Server, Member), Refused> {
        Server::by(net, &self.url, "/api/auth/exchange", &json!({ "code": code, "verifier": self.verifier }))
    }
}

pub(crate) fn said(a: Answer) -> Result<Value, Refused> {
    let status = a.status();
    let v: Result<Value, _> = a.json(SAID);
    let why = || v.as_ref().ok().and_then(|v| v["error"].as_str()).unwrap_or_default().to_lowercase();
    Err(match status {
        200..300 => return v.map_err(|_| Refused::Failed),
        401 => Refused::Wrong,
        402 | 507 => Refused::Plan(v.as_ref().map(|v| line(&v["error"], "")).unwrap_or_default()),
        403 if why().contains("single sign-on") => Refused::ByCompany,
        403 if why().contains("disabled") => Refused::Off,
        400 if why().contains("sign-in") => Refused::Over,
        404 => Refused::NotThere,
        429 => Refused::Often,
        _ => Refused::Failed,
    })
}
fn member(v: &Value) -> Result<Member, Refused> {
    let id = v["id"].as_str().filter(|i| !i.is_empty()).ok_or(Refused::Failed)?;
    Ok(Member { id: id.into(), name: line(&v["name"], ""), email: line(&v["email"], ""), role: line(&v["role"], "viewer") })
}
/// A few words to show, whatever the server wrote.
pub(crate) fn line(v: &Value, usual: &str) -> String {
    let s: String = v.as_str().unwrap_or_default().chars().filter(|c| !c.is_control()).take(160).collect();
    if s.trim().is_empty() { usual.into() } else { s.trim().into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_as_people_type_them() {
        for (typed, whole) in [
            (" Kalka.Example.com/ ", "https://kalka.example.com"),
            ("localhost:8787", "http://localhost:8787"),
            ("192.168.1.4:8787", "http://192.168.1.4:8787"),
            ("https://a.b/w/Abc/?x=1#people", "https://a.b/w/Abc"),
            ("http://a.b", "http://a.b"),
        ] {
            assert_eq!(server_address(typed).as_deref(), Some(whole), "{typed}")
        }
        for typed in ["", "https://", "ftp://a.b", "me@a.b", "a b", "file:///etc"] {
            assert_eq!(server_address(typed), None, "{typed}")
        }
    }
    #[test]
    fn a_code_counts_only_for_the_sign_in_that_asked_for_it() {
        let c = Company::new("https://a.b", "/auth/start").unwrap();
        assert!(c.page.starts_with("https://a.b/auth/start?return=https%3A%2F%2Fa.b%2Fhealthz%3Fstate%3D") && !c.page.contains(&c.verifier));
        assert_eq!(c.code(&format!(" https://a.b/healthz?state={}&code=x%2By#z", c.state)).as_deref(), Some("x+y"));
        for a in [format!("https://c.d/healthz?state={}&code=x", c.state), "https://a.b/healthz?state=other&code=x".into(), format!("https://a.b/healthz?state={}", c.state)] {
            assert_eq!(c.code(&a), None, "{a}")
        }
    }
}
