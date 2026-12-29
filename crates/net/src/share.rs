// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How a document of a server is shared: who may change it, and its public link, which shows a copy of the
//! prototype to people who have no account.
use crate::server::SILENCE;
use crate::{Net, Refused, Server, Verb};
use serde_json::{Value, json};

/// The largest prototype a public link takes.
pub const PROTOTYPE_MOST: usize = 24 * 1024 * 1024;

/// The public link of a document.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Public {
    /// Its address, while it is open.
    pub url: Option<String>,
    /// When the prototype was last sent, on the server's clock, in milliseconds.
    pub sent: i64,
    /// How many comments came by it.
    pub comments: u64,
}
/// What a client wrote on a public link.
#[derive(Clone, Debug, PartialEq)]
pub struct Remark {
    /// Its thread in the document has the same id.
    pub id: String,
    pub name: String,
    pub text: String,
    /// Milliseconds since 1970, on the server's clock.
    pub at: i64,
}
fn public(v: Value) -> Result<Public, Refused> {
    if v.is_null() {
        return Err(Refused::NotThere);
    }
    // It is shown, copied and opened: only what a browser takes.
    let url = v["url"].as_str().filter(|u| v["enabled"] == true && (u.starts_with("https://") || u.starts_with("http://")) && u.bytes().all(|b| b.is_ascii_graphic() && !b"\"<>".contains(&b)));
    Ok(Public { url: url.map(String::from), sent: v["updatedAt"].as_i64().unwrap_or(0), comments: v["comments"].as_u64().unwrap_or(0) })
}

impl Server {
    /// Whether the others only look at a document, or change it as their account lets them.
    pub fn set_to_look(&self, net: &Net, id: &str, to_look: bool) -> Result<(), Refused> {
        let role = json!({ "linkRole": if to_look { "view" } else { "edit" } });
        let v = self.call(net, Verb::PATCH, &format!("/api/documents/{id}"), Some(role))?;
        if v.is_null() { Err(Refused::NotThere) } else { Ok(()) }
    }
    /// `NotThere` too from a server older than public links.
    pub fn public(&self, net: &Net, id: &str) -> Result<Public, Refused> {
        public(self.call(net, Verb::GET, &format!("/api/documents/{id}/client"), None)?)
    }
    /// What clients wrote on the public link at this address, which is one of this server, the oldest first.
    pub fn remarks(&self, net: &Net, url: &str) -> Result<Vec<Remark>, Refused> {
        let token = url.rsplit_once("/p/").map(|p| p.1).filter(|t| t.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')).ok_or(Refused::NotThere)?;
        let v = self.call(net, Verb::GET, &format!("/p/{token}/comments"), None)?;
        let one = |v: &Value| Some(Remark { id: v["id"].as_str()?.into(), name: v["name"].as_str()?.into(), text: v["text"].as_str()?.into(), at: v["createdAt"].as_i64()? });
        Ok(v.as_array().into_iter().flatten().filter_map(one).collect())
    }
    /// Sends the prototype, and opens the link when it is not. The link stays the same from one to the next.
    pub fn publish(&self, net: &Net, id: &str, prototype: Vec<u8>) -> Result<Public, Refused> {
        if prototype.len() > PROTOTYPE_MOST {
            return Err(Refused::Large);
        }
        let a = net.send(self.ask(Verb::PUT, &format!("/api/documents/{id}/client")).body("application/json", prototype))?;
        match a.status() {
            200..300 => public(a.json(1 << 20).map_err(|_| Refused::Failed)?),
            401 => Err(Refused::Ended),
            403 => Err(Refused::NotAllowed),
            404 => Err(Refused::NotThere),
            413 => Err(Refused::Large),
            _ => Err(Refused::Failed),
        }
    }
    /// The address leads nowhere from then on. Another one is made if it is opened again.
    pub fn unpublish(&self, net: &Net, id: &str) -> Result<(), Refused> {
        let a = net.send(self.ask(Verb::DELETE, &format!("/api/documents/{id}/client")).silence(SILENCE))?;
        match a.status() {
            200..300 | 404 => Ok(()),
            401 => Err(Refused::Ended),
            403 => Err(Refused::NotAllowed),
            _ => Err(Refused::Failed),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_is_one_of_the_web() {
        let of = |url: &str, on: bool| public(json!({"enabled": on, "url": url, "updatedAt": 5, "comments": 2})).unwrap().url;
        assert_eq!(of("https://a.b/p/x", true).as_deref(), Some("https://a.b/p/x"));
        for (u, on) in [("https://a.b/p/x", false), ("file:///etc", true), ("https://a.b/\"onload=x", true)] {
            assert_eq!(of(u, on), None)
        }
        assert!(matches!(public(Value::Null), Err(Refused::NotThere)))
    }
}
