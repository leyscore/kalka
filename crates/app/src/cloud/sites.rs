// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The sites Build opens from a page: the Cloud keeps, for each person, the way in to each, what opens it, and what waits
//! there before it is put online. On a computer the same is in the settings, the system's store and a file; here these are
//! in memory, and each change of them goes to the Cloud by itself.
use super::{BUILD, in_cloud};
use crate::Kalka;
use crate::bell::Tone;
use kalka_here::{Instant, fs};
use kalka_net::{Ask, Net, Verb};
use kalka_prefs::Website;
use serde_json::{Value, json};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::mpsc::{Receiver, TryRecvError};
use std::sync::{Arc, Mutex};
use std::time::Duration;

/// Asked again after this, when the Cloud could not be reached.
const AGAIN: Duration = Duration::from_secs(10);
/// More than the Cloud ever says of one site.
const SAID: usize = 8 << 20;

/// Why Build opens nothing here.
#[derive(Clone, Copy, Default, PartialEq, Eq, Debug)]
pub(crate) enum Closed {
    /// It opens, or it is the page where one tries the app.
    #[default]
    No,
    /// The workspace is on Free.
    Plan,
    /// The person only looks, or comments.
    Role,
}

/// A site as the Cloud has it.
#[derive(Clone, Default)]
struct Kept {
    way: Website,
    key: Option<String>,
    book: String,
    rev: i64,
}
impl Kept {
    fn read(v: &Value) -> Option<Kept> {
        let of = |n: &str| v["way"][n].as_str().unwrap_or_default().to_string();
        let way = Website { id: of("id"), tool: of("tool"), name: of("name"), address: of("address"), door: of("door"), place: of("place") };
        let named = !way.id.is_empty() && way.id.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'));
        named.then(|| Kept { way, key: v["key"].as_str().map(String::from), book: v["book"].as_str().unwrap_or_default().into(), rev: v["rev"].as_i64().unwrap_or(0) })
    }
}
enum Answer {
    /// It has it, as this writing.
    Done(i64),
    Gone,
    /// Another window wrote it: what it has now, nothing when it is no longer there.
    Other(Option<Kept>),
    /// It could not be reached.
    Away,
    /// It does not take it, and says why.
    No(String),
}
#[derive(Default)]
pub(crate) struct Sites {
    pub closed: Closed,
    /// The seconds the machines of this person's projects of code ran this month, and those of the plan.
    pub hours: Option<(u64, u64)>,
    /// A sign-in page the browser did not open.
    pub stuck: Arc<Mutex<Option<String>>>,
    /// Where the Cloud keeps them.
    at: String,
    kept: Vec<Kept>,
    /// What is on its way there.
    going: Option<(Kept, Receiver<Answer>)>,
    rests: Option<Instant>,
    /// What it did not take: it is not asked again until it changes.
    refused: Option<Kept>,
}

fn same(a: &Kept, b: &Kept) -> bool {
    a.way == b.way && a.key == b.key && a.book == b.book
}
fn put(at: &str, k: &Kept) -> Answer {
    let w = &k.way;
    let way = json!({ "id": w.id, "tool": w.tool, "name": w.name, "address": w.address, "door": w.door, "place": w.place });
    let ask = Ask::new(Verb::PUT, format!("{at}/sites/{}", w.id)).json(&json!({ "way": way, "key": k.key, "book": k.book, "rev": k.rev }));
    let Ok(a) = Net::new().send(ask) else { return Answer::Away };
    let status = a.status();
    let v = a.json(SAID).unwrap_or_default();
    match status {
        200 => Answer::Done(v["rev"].as_i64().unwrap_or(k.rev + 1)),
        409 if !v["site"].is_null() || k.rev > 0 => Answer::Other(Kept::read(&v["site"])),
        // The page opens another session by itself.
        401 | 429 | 500.. => Answer::Away,
        _ => Answer::No(v["error"].as_str().unwrap_or_default().into()),
    }
}
fn drop_it(at: &str, id: &str) -> Answer {
    match Net::new().send(Ask::new(Verb::DELETE, format!("{at}/sites/{id}"))) {
        Ok(a) if a.status() == 200 => Answer::Gone,
        _ => Answer::Away,
    }
}

impl Kalka {
    fn book_of(&self, id: &str) -> Option<PathBuf> {
        Some(PathBuf::from(self.own.disk.place()?).join("sites").join(format!("{id}.json")))
    }
    /// Puts what the Cloud has of a site where the app looks for it.
    fn lay(&mut self, k: &Kept) {
        let _ = self.secrets.write(&k.way.link().key_name(), k.key.as_deref());
        let Some(at) = self.book_of(&k.way.id) else { return };
        if k.book.is_empty() {
            let _ = fs::remove_file(at);
        } else if let Some(folder) = at.parent() {
            let _ = fs::create_dir_all(folder).and_then(|()| fs::write(&at, &k.book));
        }
    }
    /// `{ url, closed, sites }`: `url` is where the Cloud answers for Build, and `closed` why it does not.
    pub(super) fn take_sites(&mut self, v: &Value) {
        let url = v["url"].as_str().unwrap_or_default();
        self.cloud.sites.closed = match v["closed"].as_str() {
            Some("plan") => Closed::Plan,
            Some("role") => Closed::Role,
            _ => Closed::No,
        };
        let on = !url.is_empty() && kalka_here::can_wait();
        BUILD.store(on, Ordering::Relaxed);
        #[cfg(target_arch = "wasm32")]
        kalka_net::relay_by(on.then(|| format!("{url}/relay")));
        if !on {
            return;
        }
        self.cloud.sites.hours = v["machine"]["used"].as_u64().zip(v["machine"]["most"].as_u64());
        let all: Vec<Kept> = v["sites"].as_array().into_iter().flatten().filter_map(Kept::read).collect();
        all.iter().for_each(|k| self.lay(k));
        self.own.prefs.set(|p| p.websites = all.iter().map(|k| k.way.clone()).collect());
        (self.cloud.sites.at, self.cloud.sites.kept) = (url.into(), all)
    }
    /// At each frame: what changed goes to the Cloud, one site after the other. Says whether something is not there yet.
    pub(super) fn tend_sites(&mut self) -> bool {
        if !in_cloud() || self.cloud.sites.at.is_empty() {
            return false;
        }
        if let Some((sent, told)) = self.cloud.sites.going.take() {
            match told.try_recv() {
                Err(TryRecvError::Empty) => {
                    self.cloud.sites.going = Some((sent, told));
                    return true;
                }
                a => self.answered_for(sent, a.unwrap_or(Answer::Away)),
            }
        }
        let Some(next) = self.not_there() else { return false };
        let gone = !self.own.prefs.websites.iter().any(|w| w.id == next.way.id);
        if self.cloud.sites.refused.as_ref().is_some_and(|r| same(r, &next)) {
            return true;
        }
        if self.cloud.sites.rests.is_some_and(|r| r.elapsed() < AGAIN) {
            return true;
        }
        let (at, it) = (self.cloud.sites.at.clone(), next.clone());
        let told = self.apart(move || if gone { drop_it(&at, &it.way.id) } else { put(&at, &it) });
        self.cloud.sites.going = Some((next, told));
        true
    }
    /// The first site that is not in the Cloud as it is here.
    fn not_there(&self) -> Option<Kept> {
        let now = |w: &Website| {
            let key = self.secrets.read(&w.link().key_name()).ok().flatten();
            let book = self.book_of(&w.id).and_then(|p| fs::read_to_string(p).ok()).unwrap_or_default();
            let rev = self.cloud.sites.kept.iter().find(|k| k.way.id == w.id).map_or(0, |k| k.rev);
            Kept { way: w.clone(), key, book, rev }
        };
        let here = &self.own.prefs.websites;
        let changed = here.iter().map(now).find(|n| !self.cloud.sites.kept.iter().any(|k| same(k, n)));
        changed.or_else(|| self.cloud.sites.kept.iter().find(|k| !here.iter().any(|w| w.id == k.way.id)).cloned())
    }
    fn answered_for(&mut self, sent: Kept, a: Answer) {
        let s = &mut self.cloud.sites;
        let id = sent.way.id.clone();
        s.rests = None;
        match a {
            Answer::Done(rev) => {
                s.refused = None;
                s.kept.retain(|k| k.way.id != id);
                s.kept.push(Kept { rev, ..sent })
            }
            Answer::Gone => s.kept.retain(|k| k.way.id != id),
            Answer::Away => s.rests = Some(Instant::now()),
            Answer::No(words) => {
                s.refused = Some(sent);
                self.say_and_keep(Tone::Wrong, crate::words::why(&words))
            }
            Answer::Other(there) => {
                s.kept.retain(|k| k.way.id != id);
                // Only the key is newer here: a session that was made longer. What waits is what the other window left.
                match there {
                    Some(k) if k.book == sent.book => s.kept.push(k),
                    Some(k) => {
                        s.kept.push(k.clone());
                        self.lay(&k);
                        self.own.prefs.set(|p| p.websites.iter_mut().filter(|w| w.id == id).for_each(|w| *w = k.way.clone()));
                        self.say_and_keep(Tone::Wrong, crate::t("Another window changed what waits for this site. Open its page again to start from what is there.").into())
                    }
                    None => self.own.prefs.set(|p| p.websites.retain(|w| w.id != id)),
                }
            }
        }
    }
}
