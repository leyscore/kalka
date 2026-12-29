// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Kalka server the person is signed in to, for the parts that work with it: shared files, rooms,
//! links for clients.
//!
//! What needs one is asked for with [`crate::Msg::SignedIn`]: `on_click(Msg::SignedIn(Box::new(m)))` hands `m`
//! over at once, or after the person signed in in a small window over what they were doing.
use crate::secrets::Secrets;
use crate::{Kalka, t};
use kalka_net::Server;

/// A server someone is signed in to, before the key of their session is read.
#[derive(Clone)]
pub struct Place {
    pub url: String,
    key: String,
    secrets: Secrets,
}

impl Place {
    /// Reads the key, to make calls with. It waits: from a thread of your own.
    pub fn open(&self) -> Result<Server, String> {
        let token = self.secrets.read(&self.key).map_err(|e| e.to_string())?;
        let token = token.ok_or_else(|| t("Your computer no longer has the key of this service.").to_string())?;
        Ok(Server { url: self.url.clone(), token })
    }
}

impl Kalka {
    /// Nothing while nobody is signed in, or once the session ended. Who it is is in `prefs.account`.
    pub fn server(&self) -> Option<Place> {
        let a = &self.own.prefs.account;
        let key = a.key_name();
        (!a.url.is_empty() && self.has_key(&key)).then(|| Place { url: a.url.clone(), key, secrets: self.secrets.clone() })
    }
    /// Call it when the server at `url` answered `401`: the session ended, and the next thing that needs
    /// one asks the person to sign in again.
    pub fn session_over(&mut self, url: &str) {
        let a = &self.own.prefs.account;
        if a.url == url {
            let key = a.key_name();
            self.own.prefs.set(|p| p.keys.retain(|k| *k != key))
        }
    }
}
