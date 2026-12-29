// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What stands for `kalka-peers` in a browser: a demo is alone, and nobody comes in its rooms.
use std::fmt;
use std::time::Duration;

pub type Peer = String;

#[derive(Clone, PartialEq, Eq, Default)]
pub struct Code;
impl Code {
    pub fn new() -> Code {
        Code
    }
    pub fn read(_: &str) -> Option<Code> {
        None
    }
}
impl fmt::Display for Code {
    fn fmt(&self, _: &mut fmt::Formatter<'_>) -> fmt::Result {
        Ok(())
    }
}
impl fmt::Debug for Code {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Code(…)")
    }
}

#[derive(Clone, Default)]
pub struct Relay {
    pub at: String,
    pub user: String,
    pub word: String,
}
/// Without the word.
impl fmt::Debug for Relay {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Relay({})", self.at)
    }
}

#[derive(Clone, Default, Debug)]
pub struct Ways {
    pub posts: Vec<String>,
    pub stun: Vec<String>,
    pub relays: Vec<Relay>,
    pub near: bool,
    pub round: bool,
}

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Heard {
    Meets(bool),
    Came(Peer),
    Left(Peer),
    Said(Peer, Vec<u8>),
}

pub struct Room;
impl Room {
    pub fn open(_: &Code, _: Ways, hear: impl Fn(Heard) + Send + 'static) -> Room {
        hear(Heard::Meets(false));
        Room
    }
    pub fn me(&self) -> &str {
        ""
    }
    pub fn say(&self, _: Option<&str>, _: Vec<u8>) {}
    pub fn show(&self, _: Vec<u8>) {}
    pub fn leave(self, _: Duration) {}
}
