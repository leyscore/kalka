// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A document several people have open: the way in its room, and the file those in it write.
use crate::documents::{KIND, MOST};
use crate::server::SILENCE;
use crate::{Net, Refused, Server, Verb};
use serde_json::json;

/// The way in a room, good for once and for a moment.
pub struct Ticket {
    /// For [`crate::Line::open`].
    pub url: String,
    /// The person may only look.
    pub looks: bool,
}

impl Server {
    pub fn ticket(&self, net: &Net, id: &str) -> Result<Ticket, Refused> {
        let v = self.call(net, Verb::POST, &format!("/api/documents/{id}/ticket"), Some(json!({})))?;
        let url = v["url"].as_str().ok_or(Refused::NotThere)?;
        Ok(Ticket { url: url.into(), looks: v["role"] == "viewer" })
    }
    /// Writes the file of a document from its room: whoever is there has what it holds already.
    pub fn put_live(&self, net: &Net, id: &str, file: Vec<u8>) -> Result<i64, Refused> {
        if file.len() > MOST {
            return Err(Refused::Large);
        }
        let was = self.document(net, id)?.ok_or(Refused::NotThere)?.saved;
        let a = net.send(self.ask(Verb::PUT, &format!("/api/documents/{id}/file")).body(KIND, file))?;
        match a.status() {
            200..300 => self.written(net, id, was),
            401 => Err(Refused::Ended),
            403 => Err(Refused::NotAllowed),
            404 => Err(Refused::NotThere),
            413 => Err(Refused::Large),
            _ => Err(crate::server::said(a).err().unwrap_or(Refused::Failed)),
        }
    }
    /// The version that waits for someone in the room to put it in place, with its name.
    pub fn pending(&self, net: &Net, id: &str) -> Result<Option<(String, Vec<u8>)>, Refused> {
        let a = net.send(self.ask(Verb::GET, &format!("/api/documents/{id}/pending")).silence(SILENCE))?;
        match a.status() {
            200 => Ok(Some((a.header("x-kalka-version").into(), a.bytes(4 * MOST)?))),
            404 => Ok(None),
            401 => Err(Refused::Ended),
            _ => Err(Refused::Failed),
        }
    }
    /// It is no longer waiting. `true` for the one who is to put it in place, when several ask.
    pub fn take_pending(&self, net: &Net, id: &str, version: &str) -> Result<bool, Refused> {
        if version.is_empty() || !version.bytes().all(|b| b.is_ascii_alphanumeric()) {
            return Ok(false);
        }
        Ok(self.call(net, Verb::DELETE, &format!("/api/documents/{id}/pending?version={version}"), None)?["dismissed"] == true)
    }
}
