// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The people of a Kalka server and how they get in. Only its administrators are answered.
use crate::server::{line, said};
use crate::{Net, Refused, Server, Verb};
use serde_json::{Value, json};

/// What an administrator sees of their server.
#[derive(Clone, Debug, Default)]
pub struct Team {
    pub name: String,
    pub people: Vec<Person>,
    /// Those nobody used yet.
    pub invites: Vec<Invite>,
    /// People sign in with a password.
    pub password: bool,
    /// Their company signs them in.
    pub company: bool,
    /// The server sends emails.
    pub email: bool,
    /// The one who runs the machine decided these there: nobody changes them from here.
    pub name_held: bool,
    pub password_held: bool,
}
#[derive(Clone, Debug)]
pub struct Person {
    pub id: String,
    pub name: String,
    pub email: String,
    pub role: String,
    pub off: bool,
    /// Their company signs them in: they have no password here.
    pub by_company: bool,
}
#[derive(Clone, Debug)]
pub struct Invite {
    pub id: String,
    pub role: String,
    /// Empty for a link that anyone can use once.
    pub email: String,
    /// In seconds since 1970.
    pub until: i64,
}
/// A link that lets someone in, once. `sent`: the server sent it by email.
pub struct Link {
    pub url: String,
    pub sent: bool,
}

const NAME: &str = "KALKA_SERVER_NAME";
const PASSWORD: &str = "KALKA_LOCAL_LOGIN";

impl Server {
    pub fn team(&self, net: &Net) -> Result<Team, Refused> {
        let get = |path| self.call(net, Verb::GET, path, None);
        let (people, invites, set) = (get("/api/users")?, get("/api/invites")?, get("/api/settings")?);
        let held = |key: &str| set["locked"].as_array().is_some_and(|l| l.iter().any(|k| k == key));
        Ok(Team {
            name: line(&set["values"][NAME], "Kalka"),
            people: list(&people, |v, id| Person { id, name: line(&v["name"], ""), email: line(&v["email"], ""), role: line(&v["role"], "viewer"), off: v["disabled"] == true, by_company: v["source"] == "sso" }),
            invites: list(&invites, |v, id| Invite { id, role: line(&v["role"], "viewer"), email: line(&v["email"], ""), until: v["expiresAt"].as_i64().unwrap_or(0) / 1000 }),
            password: set["values"][PASSWORD] != "false",
            company: set["ssoReady"] == true,
            email: set["emailReady"] == true,
            name_held: held(NAME),
            password_held: held(PASSWORD),
        })
    }
    /// `role`: `admin`, `editor` or `viewer`.
    pub fn set_role(&self, net: &Net, person: &str, role: &str) -> Result<(), Refused> {
        self.call(net, Verb::PATCH, &format!("/api/users/{person}"), Some(json!({ "role": role }))).map(drop)
    }
    /// Lets someone in again, or no longer: their account stays.
    pub fn turn_off(&self, net: &Net, person: &str, off: bool) -> Result<(), Refused> {
        self.call(net, Verb::PATCH, &format!("/api/users/{person}"), Some(json!({ "disabled": off }))).map(drop)
    }
    pub fn remove(&self, net: &Net, person: &str) -> Result<(), Refused> {
        self.call(net, Verb::DELETE, &format!("/api/users/{person}"), None).map(drop)
    }
    /// A link where someone chooses a new password.
    pub fn new_password(&self, net: &Net, person: &str) -> Result<Link, Refused> {
        self.call(net, Verb::POST, &format!("/api/users/{person}/reset"), Some(json!({}))).and_then(|v| link(&v))
    }
    /// For anyone who has the link when `email` is empty.
    pub fn invite(&self, net: &Net, email: &str, role: &str) -> Result<Link, Refused> {
        let what = if email.is_empty() { json!({ "role": role }) } else { json!({ "role": role, "email": email }) };
        self.call(net, Verb::POST, "/api/invites", Some(what)).and_then(|v| link(&v))
    }
    pub fn take_back(&self, net: &Net, invite: &str) -> Result<(), Refused> {
        self.call(net, Verb::DELETE, &format!("/api/invites/{invite}"), None).map(drop)
    }
    pub fn rename(&self, net: &Net, name: &str) -> Result<(), Refused> {
        self.set(net, NAME, name)
    }
    pub fn take_passwords(&self, net: &Net, yes: bool) -> Result<(), Refused> {
        self.set(net, PASSWORD, if yes { "true" } else { "false" })
    }
    fn set(&self, net: &Net, key: &str, to: &str) -> Result<(), Refused> {
        self.call(net, Verb::PUT, "/api/settings", Some(json!({ "values": { key: to } }))).map(drop)
    }
    /// A `401` is a session that ended, not a password that is wrong.
    pub(crate) fn call(&self, net: &Net, verb: Verb, path: &str, what: Option<Value>) -> Result<Value, Refused> {
        let ask = self.ask(verb, path).silence(crate::server::SILENCE);
        let a = net.send(match &what {
            Some(v) => ask.json(v),
            None => ask,
        })?;
        match a.status() {
            401 => Err(Refused::Ended),
            403 => Err(Refused::NotAllowed),
            // Another administrator was there first; the team is looked at again anyway.
            404 => Ok(Value::Null),
            _ => said(a),
        }
    }
}

/// Those that have an id made of letters and digits, as it goes into an address.
pub(crate) fn list<T>(v: &Value, of: impl Fn(&Value, String) -> T) -> Vec<T> {
    let id = |v: &Value| v["id"].as_str().filter(|i| !i.is_empty() && i.chars().all(|c| c.is_ascii_alphanumeric())).map(String::from);
    v.as_array().into_iter().flatten().filter_map(|v| Some(of(v, id(v)?))).collect()
}
fn link(v: &Value) -> Result<Link, Refused> {
    let url = v["url"].as_str().filter(|u| u.starts_with("https://") || u.starts_with("http://")).ok_or(Refused::Failed)?;
    Ok(Link { url: url.into(), sent: v["emailed"] == true })
}
