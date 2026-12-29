// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the system hands to the app: a document from the Finder or the command line, or one of our addresses, that any
//! page can write. An address shows something, and leaves the rest to the person.
//!
//! ```text
//! kalka://open?file=shop.kalka      a document they had open before, by the end of its place
//! kalka://join?room=…               a room, or a file of the server
//! kalka://server?url=https://…      a server to sign in to
//! kalka://back                      the window, from the page a sign-in leaves
//! ```
use crate::Kalka;
use kalka_net::{decoded, server_address};
use std::path::{Component, Path, PathBuf};

const MOST: usize = 2048;

#[derive(Debug, PartialEq)]
enum Link {
    Open(PathBuf),
    Join(String),
    Server(String),
}

fn read(link: &str) -> Option<Link> {
    let (_, rest) = link.split_once("://").filter(|_| link.len() <= MOST)?;
    let (what, about) = rest.split_once('?')?;
    let said = |name: &str| about.split(['&', '#']).find_map(|p| p.split_once('=').filter(|p| p.0 == name)).map(|p| decoded(p.1)).filter(|v| !v.is_empty());
    match what.trim_end_matches('/') {
        "open" => {
            let file = PathBuf::from(said("file")?);
            file.components().all(|c| matches!(c, Component::Normal(_))).then_some(Link::Open(file))
        }
        "join" => said("room").filter(|r| r.len() <= 100 && r.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')).map(Link::Join),
        "server" => said("url").and_then(|u| server_address(&u)).map(Link::Server),
        _ => None,
    }
}

impl Kalka {
    /// Opens a document by its place, or follows an address.
    pub fn hand(&mut self, what: &str) {
        if !what.contains("://") {
            return self.open(Path::new(what));
        }
        match read(what) {
            Some(Link::Open(file)) => {
                let known = self.own.prefs.recent.iter().map(|r| PathBuf::from(&r.path)).find(|p| p.ends_with(&file));
                if let Some(p) = known {
                    self.open(&p)
                }
            }
            Some(Link::Join(room)) => crate::people::show_room(self, room),
            Some(Link::Server(url)) => crate::settings::server::open_at(self, url),
            None => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_says_little() {
        assert_eq!(read("kalka://open?file=work%2Fshop.kalka&node=0:12"), Some(Link::Open("work/shop.kalka".into())));
        assert_eq!(read("kalka://join/?room=abcdefghjkmn"), Some(Link::Join("abcdefghjkmn".into())));
        assert!(matches!(read("kalka://server?url=https%3A%2F%2Fkalka.example.com"), Some(Link::Server(u)) if u.starts_with("https://kalka.example.com")));
        for no in ["kalka://back", "kalka://open?file=/etc/passwd", "kalka://open?file=../a.kalka", "kalka://join?room=a%3Cb", "kalka://server?url=file%3A%2F%2F%2Fetc", "kalka://open", "kalka:open?file=a"] {
            assert_eq!(read(no), None, "{no}")
        }
    }
    #[test]
    fn it_opens_only_what_the_person_had() {
        let mut k = Kalka::new(std::sync::Arc::new(|| {}));
        k.own.prefs.set(|p| p.recent = vec![kalka_prefs::Recent { path: "/work/shop.kalka".into(), at: 1 }]);
        k.hand("kalka://open?file=other.kalka");
        assert!(!k.is_opening());
        k.hand("kalka://open?file=shop.kalka");
        assert!(k.is_opening());
        k.hand("kalka://join?room=abcdefghjkmn");
        assert!(crate::people::is_joining(&k));
        k.hand("kalka://server?url=https://kalka.invalid");
        assert!(k.settings.server.is_open())
    }
}
