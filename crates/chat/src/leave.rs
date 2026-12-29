// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Leave to act outside the design: what a program asks, and the window answers later.
use crate::{Hands, News, Tell};
use serde_json::Value;
use std::path::{Component, Path};
use std::sync::mpsc::{Receiver, TryRecvError, channel};

#[derive(Default)]
pub struct Waits(Vec<(Value, Receiver<Result<(), String>>)>);
impl Waits {
    pub fn ask(&mut self, id: Value, tool: String, args: Value, tell: &Tell) {
        let (reply, said) = channel();
        self.0.push((id, said));
        tell.say(News::May { tool, args, reply })
    }
    /// Gives the answers that came; all are no once the person stopped.
    pub fn answered(&mut self, stopped: bool, mut give: impl FnMut(&Value, Result<(), String>)) {
        self.0.retain(|(id, said)| {
            let said = match said.try_recv() {
                Ok(s) => s,
                Err(TryRecvError::Empty) if !stopped => return true,
                Err(_) => Err("Stopped.".into()),
            };
            give(id, said);
            false
        })
    }
}

/// A place in the project's folder, which can be looked at without asking.
pub fn reads_there(h: &Hands, path: &str) -> bool {
    let Some(root) = h.folder.as_ref().and_then(|f| f.canonicalize().ok()) else { return false };
    let p = Path::new(path);
    p.is_absolute() && !p.components().any(|c| c == Component::ParentDir) && p.canonicalize().is_ok_and(|p| p.starts_with(root))
}
