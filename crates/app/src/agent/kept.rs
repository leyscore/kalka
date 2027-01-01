// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The conversations of a document, kept in the app's own folder for the next time it is opened: a file
//! for each document that has a place on the disk. Neither the document nor who it is shared with has them.
use super::chat::{Chat, Did, Part, Step, Turn};
use super::moods::Choice;
use crate::Kalka;
use crate::files::Files;
use kalka_prefs::Kept;
use serde_json::{Value, json};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Weak};
use kalka_here::thread::JoinHandle;
use std::time::Duration;

/// Of one document: the oldest go first.
pub(crate) const MOST_CHATS: usize = 40;
const MOST_TURNS: usize = 200;
/// A file longer than this is not ours.
const MOST_BYTES: u64 = 32 << 20;

/// Where a document was when its conversations were read or written.
struct Known {
    files: Weak<Files>,
    path: PathBuf,
    /// Its conversations of before, being read.
    reading: Option<Receiver<Vec<Value>>>,
}

/// Writes in the order it is asked to, and is waited for when the app closes.
struct Writer {
    jobs: Option<Sender<(PathBuf, Option<Vec<u8>>)>>,
    thread: Option<JoinHandle<()>>,
}
impl Drop for Writer {
    fn drop(&mut self) {
        self.jobs = None;
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}
impl Writer {
    fn new() -> Writer {
        let (jobs, todo) = channel::<(PathBuf, Option<Vec<u8>>)>();
        let work = move || {
            |(at, bytes): (PathBuf, Option<Vec<u8>>), _: &_| {
                // A conversation that cannot be kept is not worth stopping the person for.
                let _ = match bytes {
                    Some(b) => write(&at, &b),
                    None => kalka_here::fs::remove_file(&at),
                };
                true
            }
        };
        Writer { jobs: Some(jobs), thread: kalka_here::line::each(kalka_here::thread::Builder::new().name("conversations".into()), todo, work).ok() }
    }
}
/// The old file or the new one, never half of it, for this person alone.
fn write(at: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    let mut dir = kalka_here::fs::DirBuilder::new();
    dir.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut dir, 0o700);
    dir.create(at.parent().unwrap_or(at))?;
    let new = at.with_extension(format!("{}.new", kalka_here::run_number()));
    let done = kalka_here::fs::File::create(&new).and_then(|mut f| f.write_all(bytes).and_then(|()| f.sync_all())).and_then(|()| kalka_here::fs::rename(&new, at));
    if done.is_err() {
        let _ = kalka_here::fs::remove_file(&new);
    }
    done
}

#[derive(Default)]
pub(super) struct State {
    known: Vec<Known>,
    writer: Option<Writer>,
}

/// The file for a document: its place, in a few letters that are the same on every run (FNV-1a).
fn file_of(home: &Path, path: &Path) -> PathBuf {
    let n = path.to_string_lossy().bytes().fold(0xcbf2_9ce4_8422_2325u64, |h, b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3));
    home.join("chats").join(format!("{n:016x}.json"))
}
fn read(at: &Path, path: &Path) -> Vec<Value> {
    if kalka_here::fs::metadata(at).map_or(true, |m| m.len() > MOST_BYTES) {
        return vec![];
    }
    let all: Value = kalka_here::fs::read(at).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    // Another place could have the same letters.
    if all["path"] != *path.to_string_lossy() {
        return vec![];
    }
    all["chats"].as_array().cloned().unwrap_or_default()
}

/// Puts conversations made elsewhere before those a document has, and says how many are new.
pub(crate) fn add(home: &Path, path: &Path, mut new: Vec<Value>) -> std::io::Result<usize> {
    let at = file_of(home, path);
    let mut all = read(&at, path);
    new.retain(|n| !all.iter().any(|c| super::past::id_of(c) == super::past::id_of(n)));
    new.drain(..new.len().saturating_sub(MOST_CHATS.saturating_sub(all.len())));
    let some = new.len();
    if some > 0 {
        all.splice(0..0, new);
        write(&at, json!({ "path": path.to_string_lossy(), "chats": all }).to_string().as_bytes())?
    }
    Ok(some)
}

/// All that was given to write is written.
pub(crate) fn settle(k: &mut Kalka) {
    k.agents.kept.writer = None
}
/// Something was said with agents about the document of this tab.
pub(crate) fn has_talks(k: &Kalka, tab: usize) -> bool {
    k.agents.chats.iter().any(|c| c.is_of(&k.tabs[tab]) && !c.turns.is_empty())
}
/// What was said about it, for a document that has no place: its copy keeps it.
pub(crate) fn talks(k: &Kalka, tab: usize) -> Option<Vec<u8>> {
    let mut all: Vec<&Chat> = k.agents.chats.iter().filter(|c| c.is_of(&k.tabs[tab]) && !c.turns.is_empty()).collect();
    all.sort_by_key(|c| c.looked);
    let from = all.len().saturating_sub(MOST_CHATS);
    (!all.is_empty()).then(|| json!({ "chats": all[from..].iter().map(|c| tell(c)).collect::<Vec<_>>() }).to_string().into_bytes())
}
/// The copy came back in this tab.
pub(crate) fn bring_talks(k: &mut Kalka, tab: usize, talks: &[u8]) {
    let all: Value = serde_json::from_slice(talks).unwrap_or_default();
    let files = Arc::downgrade(&k.tabs[tab].files);
    k.agents.bring(&files, all["chats"].as_array().map_or(&[], |a| a))
}
/// Others were put beside those of the documents that are open.
pub(crate) fn read_again(k: &mut Kalka) {
    let home = k.agents.home.clone();
    for i in 0..k.agents.kept.known.len() {
        let path = k.agents.kept.known[i].path.clone();
        let at = file_of(&home, &path);
        k.agents.kept.known[i].reading = Some(k.apart(move || read(&at, &path)))
    }
    k.agents.past.forget()
}

/// Reads the conversations of the documents that were opened, and writes those that changed.
pub(super) fn follow(k: &mut Kalka) {
    let home = k.agents.home.clone();
    if home.as_os_str().is_empty() || k.waits_for_former() {
        return;
    }
    k.agents.kept.known.retain(|n| n.files.strong_count() > 0);
    for t in 0..k.tabs.len() {
        let Some(path) = k.tabs[t].path.clone() else { continue };
        let files = Arc::downgrade(&k.tabs[t].files);
        match k.agents.kept.known.iter().position(|n| n.files.ptr_eq(&files)) {
            None => {
                // One that was just saved for the first time brings its own.
                let has = k.agents.chats.iter().any(|c| c.is_in(&files) && !c.turns.is_empty());
                let (at, place) = (file_of(&home, &path), path.clone());
                let reading = (!has).then(|| k.apart(move || read(&at, &place)));
                if has {
                    k.agents.chats.iter_mut().filter(|c| c.is_in(&files)).for_each(|c| c.changed = true)
                }
                k.agents.kept.known.push(Known { files: files.clone(), path: path.clone(), reading })
            }
            Some(i) => {
                let n = &mut k.agents.kept.known[i];
                if n.path != path {
                    n.path.clone_from(&path);
                    k.agents.chats.iter_mut().filter(|c| c.is_in(&files)).for_each(|c| c.changed = true)
                }
                if let Some(all) = k.agents.kept.known[i].reading.as_ref().and_then(|r| r.try_recv().ok()) {
                    k.agents.kept.known[i].reading = None;
                    k.agents.bring(&files, &all);
                    k.agents.show_wanted(&path, &files)
                }
            }
        }
        let reading = k.agents.kept.known.iter().any(|n| n.files.ptr_eq(&files) && n.reading.is_some());
        let s = &mut k.agents;
        if !reading && (s.chats.iter().any(|c| c.is_in(&files) && c.changed) || s.gone.iter().any(|g| g.ptr_eq(&files))) {
            s.gone.retain(|g| !g.ptr_eq(&files));
            let mut all: Vec<&mut Chat> = s.chats.iter_mut().filter(|c| c.is_in(&files)).collect();
            all.iter_mut().for_each(|c| c.changed = false);
            all.retain(|c| !c.turns.is_empty());
            all.sort_by_key(|c| c.looked);
            let from = all.len().saturating_sub(MOST_CHATS);
            let bytes = (!all.is_empty()).then(|| json!({ "path": path.to_string_lossy(), "chats": all[from..].iter().map(|c| tell(c)).collect::<Vec<_>>() }).to_string().into_bytes());
            s.tell_past(&path, &files);
            let w = s.kept.writer.get_or_insert_with(Writer::new);
            if let Some(j) = &w.jobs {
                let _ = j.send((file_of(&home, &path), bytes));
            }
        }
    }
}

impl super::State {
    /// Puts back the conversations of before, under those begun since.
    fn bring(&mut self, files: &Weak<Files>, all: &[Value]) {
        let newer: Vec<Chat> = self.chats.extract_if(.., |c| c.is_in(files)).collect();
        for v in all.iter().filter(|v| !newer.iter().any(|c| c.id == super::past::id_of(v))) {
            self.count += 1;
            let mut c = Chat::new(self.count, files.clone(), self.count);
            hear(&mut c, v);
            self.chats.push(c)
        }
        for mut c in newer {
            self.count += 1;
            c.looked = self.count;
            // One the panel made to have something to show gives way.
            if !c.turns.is_empty() || !c.typing.is_empty() || all.is_empty() {
                self.chats.push(c)
            }
        }
    }
}

fn tell(c: &Chat) -> Value {
    let part = |p: &Part| match p {
        Part::Words(w) => json!({ "words": w }),
        Part::Thought { words, .. } => json!({ "thought": words }),
        Part::Step(s) => json!({ "tool": s.tool, "on": s.on, "failed": s.state == Did::Failed }),
        Part::Question { text, options, picked } => json!({ "question": text, "options": options.iter().map(Choice::tell).collect::<Vec<_>>(), "picked": picked }),
        Part::End(w) => json!({ "end": w }),
    };
    let turn = |t: &Turn| json!({ "asked": t.asked, "pictures": t.pictured, "parts": t.parts.iter().map(part).collect::<Vec<_>>(), "took": t.took.map(|d| d.as_millis() as u64) });
    let turns = c.turns.iter().filter(|t| !t.waits).skip(c.turns.len().saturating_sub(MOST_TURNS)).map(turn).collect::<Vec<_>>();
    json!({ "id": c.id, "at": c.at, "name": c.name, "who": c.who, "auto": c.auto.as_deref().map(Kept::write), "own": c.own, "access": c.rights.map(|r| r.access.write()), "web": c.rights.map(|r| r.web.write()), "model": c.model, "without": c.without, "resume": c.resume, "tokens": c.tokens, "cost": c.cost, "turns": turns })
}
fn hear(c: &mut Chat, v: &Value) {
    let word = |v: &Value| v.as_str().unwrap_or("").to_string();
    let list = |v: &Value| v.as_array().cloned().unwrap_or_default();
    let part = |p: &Value| {
        if p["words"].is_string() {
            Some(Part::Words(word(&p["words"])))
        } else if p["thought"].is_string() {
            Some(Part::Thought { words: word(&p["thought"]), open: None })
        } else if p["tool"].is_string() {
            Some(Part::Step(Step { call: String::new(), tool: word(&p["tool"]), on: word(&p["on"]), state: if p["failed"] == true { Did::Failed } else { Did::Done } }))
        } else if p["question"].is_string() {
            Some(Part::Question { text: word(&p["question"]), options: list(&p["options"]).iter().filter_map(Choice::read).collect(), picked: p["picked"].as_str().map(Into::into) })
        } else {
            p["end"].is_string().then(|| Part::End(word(&p["end"])))
        }
    };
    let turn = |t: &Value| Turn { asked: word(&t["asked"]), pictured: t["pictures"].as_u64().unwrap_or(0) as usize, parts: list(&t["parts"]).iter().filter_map(part).collect(), took: t["took"].as_u64().map(Duration::from_millis), ..Turn::default() };
    c.turns = list(&v["turns"]).iter().map(turn).collect();
    (c.id, c.at) = (super::past::id_of(v), v["at"].as_i64().unwrap_or(0));
    (c.tokens, c.cost) = (v["tokens"].as_i64().unwrap_or(0), v["cost"].as_f64().map(|c| c as f32));
    c.name = word(&v["name"]);
    c.model = word(&v["model"]);
    c.without = list(&v["without"]).iter().map(word).collect();
    (c.who, c.own) = (v["who"].as_u64().unwrap_or(0).min(super::crew::REVIEWER as u64) as usize, word(&v["own"]));
    // Rights that cannot be read are not those of the chat, which may be wider.
    if v["access"].is_string() {
        c.rights = Some(super::team::Rights { access: kalka_prefs::Access::read(&v["access"]).unwrap_or(kalka_prefs::Access::Look), web: kalka_prefs::Web::read(&v["web"]).unwrap_or(kalka_prefs::Web::Off) })
    }
    if let Some(a) = kalka_prefs::Automatic::read(&v["auto"]).filter(|a| !a.name.is_empty()) {
        c.who = super::crew::of(&a.name);
        c.auto = Some(Arc::new(a))
    }
    // Claude Code and Codex have it too, and find it by its name.
    c.resume = v["resume"].as_str().map(Into::into);
    c.recall = c.resume.is_none()
}

/// An automatic agent that looks only does not come back with the rights of the chat.
#[test]
fn an_automatic_agent_keeps_its_rights() {
    let mut a = Chat::new(1, Weak::new(), 1);
    a.auto = Some(Arc::new(kalka_prefs::Automatic { name: "Checker".into(), task: "Look".into(), ..Default::default() }));
    let mut b = Chat::new(2, Weak::new(), 2);
    hear(&mut b, &tell(&a));
    let p = kalka_prefs::Prefs { access: kalka_prefs::Access::Full, ..Default::default() };
    assert!(b.judges() && super::crew::name(b.who) == "Checker" && b.prefs(&p).access == kalka_prefs::Access::Look);
    b.auto = None;
    assert!(!b.judges() && b.prefs(&p).access == kalka_prefs::Access::Full)
}
