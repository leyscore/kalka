// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The documents of a Kalka server, and its trash. Times are those of the server's clock, in milliseconds.
use crate::server::{SILENCE, line, said};
use crate::team::list;
use crate::{Net, Refused, Server, Verb};
use serde_json::{Value, json};
use std::time::Duration;

/// The largest file a server takes.
pub(crate) const MOST: usize = 30 * 1024 * 1024;
pub(crate) const KIND: &str = "application/vnd.kalka+zip";

#[derive(Clone, Debug, Default, PartialEq)]
pub struct Document {
    pub id: String,
    pub name: String,
    /// Who made it.
    pub by: String,
    /// The others only look at it.
    pub to_look: bool,
    /// The one it is a branch of.
    pub of: Option<String>,
    /// When its file was last written there, 0 while it has none.
    pub saved: i64,
    /// When something was last done to it. After `saved` when people work on it live, and their last edits
    /// are not in the file yet.
    pub touched: i64,
}
impl Document {
    fn read(v: &Value, id: String) -> Document {
        let saved = if v["hasFile"] == false { 0 } else { v["fileSavedAt"].as_i64().or(v["updatedAt"].as_i64()).unwrap_or(0) };
        Document {
            id,
            name: line(&v["name"], "Untitled"),
            by: line(&v["createdBy"], ""),
            to_look: v["linkRole"] == "view",
            of: v["branchOf"].as_str().map(String::from),
            saved,
            touched: v["updatedAt"].as_i64().unwrap_or(0),
        }
    }
    /// Nobody did anything to it since its file was `saved` at this time. Without a file, there is nothing
    /// to lose.
    pub fn is_as_of(&self, saved: i64) -> bool {
        self.saved == saved && (saved == 0 || self.touched <= saved)
    }
}

/// A document in the trash.
#[derive(Clone, Debug)]
pub struct Binned {
    pub id: String,
    pub name: String,
    /// Who put it there, when the server knows, and when.
    pub by: String,
    pub at: i64,
    /// It is erased for good then.
    pub until: i64,
}

impl Server {
    /// Those out of the trash, the last touched first.
    pub fn documents(&self, net: &Net) -> Result<Vec<Document>, Refused> {
        Ok(list(&self.call(net, Verb::GET, "/api/documents", None)?, Document::read))
    }
    /// `None` when there is no such document, or it is in the trash.
    pub fn document(&self, net: &Net, id: &str) -> Result<Option<Document>, Refused> {
        let v = self.call(net, Verb::GET, &format!("/api/documents/{id}"), None)?;
        Ok((!v.is_null()).then(|| Document::read(&v, id.into())))
    }
    pub fn trash(&self, net: &Net) -> Result<Vec<Binned>, Refused> {
        let read =
            |v: &Value, id| Binned { id, name: line(&v["name"], "Untitled"), by: line(&v["deletedBy"], ""), at: v["deletedAt"].as_i64().unwrap_or(0), until: v["expiresAt"].as_i64().unwrap_or(0) };
        Ok(list(&self.call(net, Verb::GET, "/api/trash", None)?, read))
    }
    pub fn bin(&self, net: &Net, id: &str) -> Result<(), Refused> {
        self.call(net, Verb::DELETE, &format!("/api/documents/{id}"), None).map(drop)
    }
    pub fn restore(&self, net: &Net, id: &str) -> Result<(), Refused> {
        self.call(net, Verb::POST, &format!("/api/trash/{id}/restore"), Some(json!({}))).map(drop)
    }
    /// For good: nothing brings it back.
    pub fn erase(&self, net: &Net, id: &str) -> Result<(), Refused> {
        self.call(net, Verb::DELETE, &format!("/api/trash/{id}"), None).map(drop)
    }
    /// A new document, without a file yet.
    pub fn create(&self, net: &Net, name: &str) -> Result<Document, Refused> {
        let v = self.call(net, Verb::POST, "/api/documents", Some(json!({ "name": name })))?;
        list(&Value::Array(vec![v]), Document::read).pop().ok_or(Refused::Failed)
    }
    /// The `.kalka` file of a document. `None` when nobody saved one there yet.
    pub fn file(&self, net: &Net, id: &str) -> Result<Option<Vec<u8>>, Refused> {
        let a = net.send(self.ask(Verb::GET, &format!("/api/documents/{id}/file")))?;
        match a.status() {
            200 => Ok(Some(a.bytes(4 * MOST)?)),
            404 => Ok(None),
            401 => Err(Refused::Ended),
            _ => Err(said(a).err().unwrap_or(Refused::Failed)),
        }
    }
    /// Writes the file of a document, and tells when that was. It goes in by the server's shared folder: the
    /// apps that have the document open live then take it, where they would write over it otherwise.
    pub fn put(&self, net: &Net, id: &str, file: Vec<u8>) -> Result<i64, Refused> {
        if file.len() > MOST {
            return Err(Refused::Large);
        }
        let was = self.document(net, id)?.ok_or(Refused::NotThere)?.saved;
        let there = net.send(self.ask(Verb::from_bytes(b"PROPFIND").map_err(|_| Refused::Failed)?, "/dav/").header("depth", "1").silence(SILENCE))?;
        let there = match there.status() {
            207 => there.bytes(MOST)?,
            401 => return Err(Refused::Ended),
            _ => return Err(Refused::Failed),
        };
        let place = place_of(&String::from_utf8_lossy(&there), id).ok_or(Refused::NotThere)?;
        let a = net.send(self.ask(Verb::PUT, &place).body(KIND, file))?;
        match a.status() {
            200..300 => {}
            401 => return Err(Refused::Ended),
            403 => return Err(Refused::NotAllowed),
            413 => return Err(Refused::Large),
            _ => return Err(said(a).err().unwrap_or(Refused::Failed)),
        }
        self.written(net, id, was)
    }
    /// When the file that was just sent was written. The list of documents learns it a little after.
    pub(crate) fn written(&self, net: &Net, id: &str, was: i64) -> Result<i64, Refused> {
        for wait in [0, 50, 200, 500, 1000, 2000] {
            kalka_here::thread::sleep(Duration::from_millis(wait));
            let now = self.document(net, id)?.ok_or(Refused::NotThere)?.saved;
            if now > was {
                return Ok(now);
            }
        }
        Err(Refused::Failed)
    }
    /// Keeps the file as it is now among the versions of the document, under this name.
    pub fn keep(&self, net: &Net, id: &str, name: &str) -> Result<(), Refused> {
        self.call(net, Verb::POST, &format!("/api/documents/{id}/versions"), Some(json!({ "label": name }))).map(drop)
    }
}

/// Where a document is in the shared folder, from what the folder lists. The mark of each file begins with
/// the id of its document; the names are the server's to make.
fn place_of(folder: &str, id: &str) -> Option<String> {
    folder.split("<d:response>").find_map(|r| {
        let mark = r.split("<d:getetag>").nth(1)?.trim_start_matches("&#34;").trim_start_matches("&quot;").trim_start_matches('"');
        if !mark.strip_prefix(id)?.starts_with('-') {
            return None;
        }
        let place = r.split("<d:href>").nth(1)?.split('<').next()?.replace("&#39;", "'");
        // Of this folder and no other place of the server.
        let name = place.strip_prefix("/dav/")?;
        (!name.is_empty() && name.bytes().all(|b| b.is_ascii_graphic() && !b"/?#\\".contains(&b))).then_some(place)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_document_is_found_in_the_shared_folder_by_its_id() {
        let one = |href: &str, mark: &str| format!("<d:response><d:href>{href}</d:href><d:propstat><d:getetag>{mark}</d:getetag></d:propstat></d:response>");
        let all = [
            one("/dav/", "&#34;root-12&#34;"),
            one("/dav/Caf%C3%A9%20d&#39;or.kalka", "&#34;abc12-17&#34;"),
            one("/dav/Quay.kalka", "&#34;abc1-17&#34;"),
            one("/api/users", "&#34;bad-1&#34;"),
            one("/dav/../api/users", "&#34;up-1&#34;"),
        ]
        .concat();
        assert_eq!(place_of(&all, "abc12").as_deref(), Some("/dav/Caf%C3%A9%20d'or.kalka"));
        assert_eq!(place_of(&all, "abc1").as_deref(), Some("/dav/Quay.kalka"));
        for id in ["abc", "bad", "up", ""] {
            assert_eq!(place_of(&all, id), None, "{id}")
        }
    }
    #[test]
    fn edits_that_are_not_in_the_file_yet_count_as_changes() {
        let read = |v: Value| Document::read(&v, "a".into());
        let d = read(json!({ "name": "Quay", "hasFile": true, "fileSavedAt": 20, "updatedAt": 20, "linkRole": "view", "branchOf": "b" }));
        assert!(d.is_as_of(20) && !d.is_as_of(19) && d.to_look && d.of.as_deref() == Some("b"));
        assert!(!read(json!({ "hasFile": true, "fileSavedAt": 20, "updatedAt": 21 })).is_as_of(20));
        assert_eq!(read(json!({ "hasFile": false, "updatedAt": 21 })).saved, 0)
    }
}
