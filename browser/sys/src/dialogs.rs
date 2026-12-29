// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The dialogs of a browser. Files that are picked are first copied to the app's disk, in memory; one to write is written
//! there too, and given to the person as a download.
use crate::page;
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};

#[derive(Clone, Debug, Default)]
pub struct Ask {
    pub title: String,
    pub kinds: Vec<(String, Vec<String>)>,
    pub folder: bool,
    pub many: bool,
    pub save_as: Option<String>,
}

type Wake = Arc<dyn Fn() + Send + Sync>;
type Answer = (u64, Vec<PathBuf>);

thread_local! {
    /// Who waits for files of the page, by the number it was given.
    static WAIT: RefCell<HashMap<u32, (u64, Sender<Answer>, Wake)>> = RefCell::default();
}

/// Where what a person saves goes: what is written there is given to them.
pub const GIVEN: &str = "/downloads";

/// The page has the files that were asked for, on the app's disk: none when the person gave up.
pub fn picked(number: u32, files: Vec<PathBuf>) {
    if let Some((n, tell, wake)) = WAIT.with_borrow_mut(|w| w.remove(&number))
        && tell.send((n, files)).is_ok()
    {
        wake()
    }
}

pub struct Dialogs {
    tell: Sender<Answer>,
    done: Receiver<Answer>,
    wake: Wake,
}
impl Dialogs {
    pub fn new(wake: Wake) -> Dialogs {
        let (tell, done) = channel();
        Dialogs { tell, done, wake }
    }
    pub fn ask(&self, number: u64, a: Ask) {
        if a.folder || a.save_as.is_some() {
            let place = a.save_as.map_or(PathBuf::from(GIVEN), |name| PathBuf::from(GIVEN).join(name));
            let _ = self.tell.send((number, vec![place]));
            return (self.wake)();
        }
        let ends: Vec<String> = a.kinds.iter().flat_map(|k| &k.1).map(|e| format!(".{e}")).collect();
        let n = WAIT.with_borrow_mut(|w| {
            let n = w.keys().max().map_or(0, |n| n + 1);
            w.insert(n, (number, self.tell.clone(), self.wake.clone()));
            n
        });
        page::pick(n, &ends.join(","), a.many)
    }
    pub fn answers(&self) -> Vec<Answer> {
        self.done.try_iter().collect()
    }
}
