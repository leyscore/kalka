// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Says that someone commented. In a document that is open, its room brings the words. For one that is closed,
//! the server is asked from time to time what clients wrote on its public link, and at each launch.
use super::clock;
use crate::bell::Tone;
use crate::export::took;
use crate::files::There;
use crate::words::say;
use crate::{Kalka, Tab};
use kalka_files::COMMENTS;
use kalka_net::{Net, Refused, Remark};
use kalka_notes::{read_list, same_name};
use kalka_ui::Cx;
use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::sync::Arc;
use std::sync::mpsc::Receiver;
use kalka_here::Instant;
use std::time::Duration;

/// How often the server is asked about the documents that are closed.
const LOOK: Duration = Duration::from_secs(120);
/// As much of a comment as is said.
const WORDS: usize = 90;

#[derive(Default)]
pub struct State {
    /// What each open document of a room had, by the number of its tab.
    known: HashMap<u64, Known>,
    /// What clients wrote, by the ids of the documents.
    asked: Option<Receiver<Found>>,
    last: Option<Instant>,
    /// The person goes to this thread of this document, once it is open.
    pub going: Option<(String, String)>,
}
/// Each document that was asked about, with its remarks. `None` when its link is closed.
type Found = Vec<(String, Option<Vec<Remark>>)>;

struct Known {
    text: Arc<str>,
    messages: HashSet<String>,
    /// Said before that, it is not news.
    since: i64,
}

/// Someone's words, and the thread they are in.
struct Said {
    thread: String,
    name: String,
    text: String,
    at: i64,
}

fn messages(text: &str) -> HashSet<String> {
    read_list(text).into_iter().flat_map(|t| t.messages).map(|m| m.id).collect()
}
/// The first words of a comment, on one line.
fn short(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() <= WORDS { line } else { format!("{}…", line.chars().take(WORDS).collect::<String>().trim_end()) }
}

/// What is there when a room is entered is not news, but what comes with it is: before it is joined.
pub(super) fn know(k: &mut Kalka, i: usize) {
    let t = &k.tabs[i];
    let text = t.edit.doc.text_file(COMMENTS);
    let since = told_until(k, i);
    k.people.remarks.known.entry(k.tabs[i].care.id).or_insert_with(|| Known { messages: messages(&text), text, since });
}
/// When the person was last told of the comments of a tab's document. From now on, the first time.
fn told_until(k: &mut Kalka, i: usize) -> i64 {
    let now = clock();
    let Some(path) = k.tabs[i].path.clone() else { return now };
    match k.copy_of(&path).map(|c| c.told) {
        Some(0) => k.change_copied(&path, |c| c.told = now),
        Some(at) => return at,
        None => {}
    }
    now
}

/// After what the rooms brought: says what the others wrote.
pub(super) fn woken(k: &mut Kalka, cx: &mut Cx) {
    let open: Vec<u64> = k.tabs.iter().map(|t| t.care.id).collect();
    k.people.remarks.known.retain(|id, _| open.contains(id));
    for i in 0..k.tabs.len() {
        if k.tabs[i].room.as_ref().is_some_and(|r| r.is_live()) {
            know(k, i);
            hear(k, i, cx)
        }
    }
    take(k, cx)
}
fn hear(k: &mut Kalka, i: usize, cx: &mut Cx) {
    let me = k.my_name();
    let t = &k.tabs[i];
    let text = t.edit.doc.text_file(COMMENTS);
    let Some(known) = k.people.remarks.known.get_mut(&t.care.id).filter(|x| !Arc::ptr_eq(&x.text, &text)) else { return };
    known.text = text.clone();
    let mut new = vec![];
    for t in read_list(&text) {
        for m in &t.messages {
            // An agent says itself what it did.
            if known.messages.insert(m.id.clone()) && m.at > known.since && !m.by.agent && !same_name(&m.by.name, &me) && t.is_talk() && !t.resolved {
                new.push(Said { thread: t.id.clone(), name: m.by.name.clone(), text: m.text.clone(), at: m.at })
            }
        }
    }
    // The thread is before their eyes.
    if i == k.tab && !k.is_home() {
        new.retain(|s| !k.reads_thread(&s.thread))
    }
    let (path, name) = (t.path.clone(), t.name());
    if let (Some(p), Some(last)) = (&path, new.iter().map(|s| s.at).max()) {
        k.change_copied(p, |c| c.told = c.told.max(last))
    }
    let id = path.and_then(|p| k.copy_of(&p).map(|c| c.id.clone())).unwrap_or_else(|| k.tabs[i].care.id.to_string());
    tell(k, new, id, &name, cx)
}
fn tell(k: &mut Kalka, new: Vec<Said>, id: String, file: &str, cx: &mut Cx) {
    let Some(last) = new.last() else { return };
    let words = match new.len() {
        1 => say("{0} commented on “{1}”: {2}", &[&last.name, &file, &short(&last.text)]),
        n => say("New comments on “{0}”: {1}", &[&file, &n]),
    };
    let go = super::msg(super::Msg::GoTo(id, last.thread.clone()));
    k.say_and_lead(Tone::Said, words, go);
    cx.call()
}

/// Before each frame: asks about the documents that are closed, and goes where the person asked to.
pub(super) fn follow(k: &mut Kalka, cx: &mut Cx) {
    arrive(k);
    let since = k.people.remarks.last.map_or(LOOK, |l| l.elapsed());
    if since < LOOK {
        return cx.again_in((LOOK - since).as_secs_f32() + 0.01);
    }
    let Some(place) = k.server().filter(|_| k.people.remarks.asked.is_none()) else { return };
    let ids: Vec<String> = k.own.prefs.copied.iter().filter(|c| c.url == place.url && c.public && k.room_at(Path::new(&c.path)).is_none()).map(|c| c.id.clone()).collect();
    if ids.is_empty() {
        return;
    }
    k.people.remarks.last = Some(Instant::now());
    cx.again_in(LOOK.as_secs_f32() + 0.01);
    k.people.remarks.asked = Some(k.apart(move || {
        let (net, Ok(server)) = (Net::new(), place.open()) else { return vec![] };
        let mut found = vec![];
        for id in ids {
            let link = match server.public(&net, &id) {
                Ok(p) => p,
                Err(Refused::NotThere) => Default::default(),
                // The next time, then.
                Err(_) => continue,
            };
            match link.url {
                None => found.push((id, None)),
                Some(_) if link.comments == 0 => found.push((id, Some(vec![]))),
                Some(url) => found.extend(server.remarks(&net, &url).ok().map(|all| (id, Some(all)))),
            }
        }
        found
    }))
}
/// What the server answered.
fn take(k: &mut Kalka, cx: &mut Cx) {
    let Some(found) = took(&mut k.people.remarks.asked) else { return };
    let Some(url) = k.server().map(|p| p.url) else { return };
    for (id, all) in found {
        let Some(c) = k.own.prefs.copied.iter().find(|c| c.id == id && c.url == url).cloned() else { continue };
        let path = Path::new(&c.path);
        let Some(all) = all else {
            k.change_copied(path, |c| c.public = false);
            continue;
        };
        // It was opened meanwhile: its room says it.
        if k.room_at(path).is_some() {
            continue;
        }
        let new: Vec<Said> = all.into_iter().filter(|r| r.at > c.told).map(|r| Said { thread: r.id, name: r.name, text: r.text, at: r.at }).collect();
        if let Some(last) = new.iter().map(|s| s.at).max() {
            k.change_copied(path, |c| c.told = last)
        }
        let name = path.file_stem().unwrap_or_default().to_string_lossy().into_owned();
        tell(k, new, id, &name, cx)
    }
}

fn is_it(k: &Kalka, t: &Tab, id: &str) -> bool {
    t.care.id.to_string() == id || t.path.as_ref().and_then(|p| k.copy_of(p)).is_some_and(|c| c.id == id)
}
/// Opens the document if it is closed, then the thread.
pub(super) fn go(k: &mut Kalka, id: String, thread: String) {
    if let Some(i) = k.tabs.iter().position(|t| is_it(k, t, &id)) {
        k.show_tab(i)
    } else if let Some(c) = k.own.prefs.copied.iter().find(|c| c.id == id).cloned()
        && let Some(place) = k.server().filter(|p| p.url == c.url)
    {
        let name = Path::new(&c.path).file_stem().unwrap_or_default().to_string_lossy().into_owned();
        k.open_shared(There::Server(place), id.clone(), name)
    } else {
        return;
    }
    k.people.remarks.going = Some((id, thread))
}
fn arrive(k: &mut Kalka) {
    let Some((id, thread)) = &k.people.remarks.going else { return };
    if k.is_home() || k.tabs.get(k.tab).is_none_or(|t| !is_it(k, t, id)) {
        return;
    }
    // The thread comes with the room, after the document.
    if read_list(&k.now().edit.doc.text_file(COMMENTS)).iter().any(|t| t.id == *thread) {
        let thread = thread.clone();
        k.people.remarks.going = None;
        k.read_threads();
        k.reveal_thread(thread)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_long_comment_is_cut() {
        assert_eq!(short(" The title\n is  small "), "The title is small");
        let s = short(&"é".repeat(300));
        assert!(s.chars().count() == WORDS + 1 && s.ends_with('…'))
    }
}
