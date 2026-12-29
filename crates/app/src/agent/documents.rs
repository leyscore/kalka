// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Agents of other apps go from one document to another: a new one, or one the person opened before. No other
//! file of the computer is within their reach. A conversation of the app stays with its document; it can save it.
use super::Session;
use super::chat::Asker;
use crate::files::Files;
use crate::{Kalka, Tab};
use kalka_agent::{Answer, Worker};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Weak};
use kalka_here::Instant;
use std::time::Duration;

pub(crate) const TOOLS: [&str; 3] = ["open_file", "new_document", "save_file"];
const PATIENCE: Duration = Duration::from_secs(60);
/// The most documents one answer names.
const MOST: usize = 30;

#[derive(Default)]
pub(super) struct State {
    waits: Vec<Wait>,
}
struct Wait {
    by: Asker,
    since: Instant,
    what: What,
}
enum What {
    /// The session goes there once it is open.
    Open(PathBuf, u64, String),
    Save(Weak<Files>),
}

/// The agent of a conversation asks for one of them.
pub(super) fn of_chat(k: &mut Kalka, files: *const Files, tool: &str, by: Asker) {
    if tool != "save_file" {
        return by.answer(Answer::refused("This conversation stays with its document. Ask the person to open the other one."));
    }
    save(k, files, by)
}
/// A session of another app.
pub(super) struct From {
    pub session: u64,
    pub client: String,
    /// It is not on this computer: it is told no folder.
    pub far: bool,
}
/// The same for one of those, which may have no document yet.
pub(super) fn of_session(k: &mut Kalka, from: From, tool: &str, args: &Value, by: Asker) {
    let (session, client, far) = (from.session, from.client.as_str(), from.far);
    let name = args["name"].as_str().unwrap_or("").trim();
    match tool {
        "save_file" => match k.agents.sessions.get(&session).map(|s| s.files.as_ptr()).or_else(|| Some(Arc::as_ptr(&k.tabs.get(k.tab)?.files))) {
            Some(files) => save(k, files, by),
            None => by.answer(Answer::refused("No document is open.")),
        },
        "new_document" => {
            let mut doc = kalka_files::blank();
            if !name.is_empty() {
                doc.name = name.chars().filter(|c| !c.is_control()).take(80).collect()
            }
            k.add(Tab::new(doc, None));
            goes(k, session, client, k.tab);
            by.answer(Answer::said(format!("{:?} is open, empty, and you work in it from now on. Kalka keeps it as a draft until the person saves it.", k.now().name())))
        }
        _ if name.is_empty() => by.answer(Answer::said(there(k, far))),
        _ => match found(k, name, far) {
            Ok(Found::Tab(i)) => {
                k.show_tab(i);
                goes(k, session, client, i);
                by.answer(opened(k, i))
            }
            Ok(Found::File(path)) => {
                k.open(&path);
                k.agents.documents.waits.push(Wait { by, since: Instant::now(), what: What::Open(path, session, client.into()) })
            }
            Err(why) => by.answer(Answer::refused(why)),
        },
    }
}
/// It works there from now on.
fn goes(k: &mut Kalka, session: u64, client: &str, i: usize) {
    let new = Session { files: Arc::downgrade(&k.tabs[i].files), worker: Worker::default(), last: Instant::now(), client: client.into() };
    if k.agents.sessions.insert(session, new).is_none() {
        k.log("Agents", "An agent connected", client, false)
    }
}
fn opened(k: &Kalka, i: usize) -> Answer {
    let t = &k.tabs[i];
    let pages: Vec<&str> = t.edit.doc.pages().iter().map(|p| &*p.name).collect();
    Answer::said(format!("{:?} is open and you work in it from now on. The ids of the other document do not hold here. Pages: {}.", t.name(), pages.join(", ")))
}

enum Found {
    Tab(usize),
    File(PathBuf),
}
fn name_of(path: &Path) -> String {
    path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default()
}
/// The recent documents that are not open and still there, by name.
fn recent(k: &Kalka) -> impl Iterator<Item = PathBuf> + '_ {
    k.own.prefs.recent.iter().map(|r| PathBuf::from(&r.path)).filter(|p| !k.tabs.iter().any(|t| t.path.as_deref() == Some(p)))
}
fn there(k: &Kalka, far: bool) -> String {
    let open: Vec<String> = k.tabs.iter().filter(|t| t.site.is_none()).map(|t| format!("- {}", t.name())).collect();
    let recent: Vec<String> = recent(k).take(MOST).map(|p| if far { format!("- {}", name_of(&p)) } else { format!("- {} ({})", name_of(&p), p.display()) }).collect();
    let part = |title: &str, all: Vec<String>| if all.is_empty() { String::new() } else { format!("{title}\n{}\n", all.join("\n")) };
    let all = part("Open now:", open) + &part("Opened before:", recent);
    if all.is_empty() { "No document was opened yet. new_document makes one.".into() } else { format!("{all}Call open_file again with a name.") }
}
fn found(k: &Kalka, name: &str, far: bool) -> Result<Found, String> {
    let is = |n: &str, path: Option<&Path>| n.to_lowercase() == name.to_lowercase() || path.is_some_and(|p| !far && p == Path::new(name) || p.file_name().is_some_and(|f| f.to_string_lossy().to_lowercase() == name.to_lowercase()));
    let tabs: Vec<usize> = (0..k.tabs.len()).filter(|i| k.tabs[*i].site.is_none() && is(&k.tabs[*i].name(), k.tabs[*i].path.as_deref())).collect();
    let files: Vec<PathBuf> = recent(k).filter(|p| is(&name_of(p), Some(p))).collect();
    match (&tabs[..], &files[..]) {
        ([one], _) => Ok(Found::Tab(*one)),
        ([], [one]) => Ok(Found::File(one.clone())),
        ([], []) => Err(format!("The person never opened {name:?} in Kalka, and you only reach what they did: ask them to open it.\n{}", there(k, far))),
        ([], _) if far => Err("Several have this name. Ask the person to open the right one.".into()),
        ([], many) => Err(format!("Several have this name. Say which, by its whole path:\n{}", many.iter().map(|p| format!("- {}", p.display())).collect::<Vec<_>>().join("\n"))),
        _ => Err("Several documents that are open have this name. Ask the person which one.".into()),
    }
}

fn save(k: &mut Kalka, files: *const Files, by: Asker) {
    let Some(i) = k.tabs.iter().position(|t| std::ptr::eq(Arc::as_ptr(&t.files), files)) else { return by.answer(Answer::refused("The document was closed.")) };
    let t = &k.tabs[i];
    let why = match () {
        () if t.site.is_some() => "This is a site: what you change waits there for the person to send it. review_site_changes shows it to them.",
        () if t.path.is_none() => "This document has no place on the disk yet, and where it goes is the person's choice: ask them to save it once. Until then Kalka keeps it as a draft.",
        () if t.care.held => "Another app changed the file since. Kalka asked the person which version to keep: nothing was written.",
        () if t.edit.doc.is_saved() && !t.care.saving => return by.answer(Answer::said("It is saved already.")),
        () => {
            let files = Arc::downgrade(&t.files);
            if !t.care.saving {
                k.save_at(i)
            }
            return k.agents.documents.waits.push(Wait { by, since: Instant::now(), what: What::Save(files) });
        }
    };
    by.answer(Answer::refused(why))
}

/// Answers those whose document came, or was written.
pub(super) fn follow(k: &mut Kalka) {
    for w in std::mem::take(&mut k.agents.documents.waits) {
        let answer = match &w.what {
            What::Open(path, session, client) => match k.tabs.iter().position(|t| t.path.as_deref() == Some(path)) {
                Some(i) => {
                    goes(k, *session, client, i);
                    Some(opened(k, i))
                }
                None if k.is_opening() => None,
                None => Some(Answer::refused("It could not be opened. Kalka told the person why.")),
            },
            What::Save(files) => match k.tabs.iter().find(|t| std::ptr::eq(Arc::as_ptr(&t.files), files.as_ptr())) {
                None => Some(Answer::refused("The document was closed.")),
                Some(t) if t.care.saving => None,
                Some(t) if t.care.failing || t.care.held => Some(Answer::refused("It could not be saved. Kalka told the person why.")),
                Some(t) => Some(Answer::said(format!("{:?} is saved.", t.name()))),
            },
        };
        match answer {
            Some(a) => w.by.answer(a),
            None if w.since.elapsed() > PATIENCE => w.by.answer(Answer::refused("It takes too long. Look again later.")),
            None => k.agents.documents.waits.push(w),
        }
    }
}
