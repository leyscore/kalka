// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How things stand, for a phone: the documents and conversations, one conversation, one document's canvas.
use super::super::chat::{Chat, Did, Part, Turn};
use super::super::{crew, finished, minds, panel, seen};
use super::pictures;
use crate::{Kalka, Tab, t};
use kalka_doc::Id;
use kalka_ui::{Icon, Ink, Rect};
use serde_json::{Value, json};
use std::path::PathBuf;

/// Of what was opened before, and of the words of a conversation, the last ones first.
const RECENT: usize = 30;
const WORDS: usize = 150_000;

/// A document a phone was told of, by a number: where it is on the disk stays here.
pub(super) struct Known {
    pub n: u64,
    tab: Option<u64>,
    pub path: Option<PathBuf>,
}
/// What is told, and what changes all the time: it is told too, but nobody is woken for it.
pub(super) struct Told {
    pub what: Value,
    pub rest: Vec<(&'static str, Value)>,
}

impl super::State {
    fn known(&mut self, tab: Option<u64>, path: Option<&std::path::Path>) -> String {
        let at = self.documents.iter().position(|d| tab.is_some() && d.tab == tab).or_else(|| self.documents.iter().position(|d| path.is_some() && d.path.as_deref() == path));
        let i = at.unwrap_or_else(|| {
            let n = self.documents.last().map_or(1, |d| d.n + 1);
            self.documents.push(Known { n, tab: None, path: None });
            self.documents.len() - 1
        });
        let d = &mut self.documents[i];
        (d.tab, d.path) = (tab, path.map(Into::into));
        format!("d{}", d.n)
    }
    pub(super) fn document(&mut self, t: &Tab) -> String {
        self.known(Some(t.key), t.path.as_deref())
    }
    /// The one of this name: its tab when it is open, or where it is.
    pub(super) fn found(&self, k: &Kalka, id: &str) -> Option<Result<usize, PathBuf>> {
        let n: u64 = id.strip_prefix('d')?.parse().ok()?;
        let d = self.documents.iter().find(|d| d.n == n)?;
        let open = k.tabs.iter().position(|t| t.site.is_none() && (Some(t.key) == d.tab || d.path.is_some() && t.path == d.path));
        open.map(Ok).or_else(|| d.path.clone().map(Err))
    }
}
/// The place of a conversation in the app, by the name a phone has for it.
pub(super) fn chat_of(k: &Kalka, id: &str) -> Option<usize> {
    let n: u64 = id.strip_prefix('t')?.parse().ok()?;
    k.agents.chats.iter().position(|c| c.number == n && !c.turns.is_empty())
}
pub(super) fn hex(i: Ink) -> String {
    format!("#{:06X}", i.dark.0 >> 8)
}
/// The question it waits on: its name, and the turn and the part it is.
pub(super) fn question(c: &Chat) -> Option<(String, usize, usize)> {
    c.turns.iter().enumerate().rev().filter(|_| c.asks()).find_map(|(i, t)| {
        let n = t.parts.iter().rposition(|p| matches!(p, Part::Question { picked: None, .. }))?;
        Some((format!("q{i}-{n}"), i, n))
    })
}

pub(super) fn look(k: &Kalka, s: &mut super::State, path: &str) -> Option<Told> {
    match path.split_once('/') {
        None if path == "state" => Some(Told { what: state(k, s), rest: vec![] }),
        Some(("talk", id)) => {
            let c = &k.agents.chats[chat_of(k, id)?];
            Some(Told { what: talk(c, id), rest: vec![("seconds", c.seconds().into())] })
        }
        Some(("canvas", id)) => {
            // Nobody is taken to a document because a phone looks at it: only one that is open is shown.
            let i = s.found(k, id)?.ok()?;
            Some(Told { what: canvas(k, s, &k.tabs[i]), rest: vec![] })
        }
        _ => None,
    }
}

fn state(k: &Kalka, s: &mut super::State) -> Value {
    let recent = &k.own.prefs.recent;
    let open: Vec<&Tab> = k.tabs.iter().filter(|t| t.site.is_none()).collect();
    let mut documents: Vec<Value> = open
        .iter()
        .map(|tab| {
            let at = recent.iter().find(|r| tab.path.as_deref().is_some_and(|p| p == std::path::Path::new(&r.path))).map_or(0, |r| r.at);
            let first = pictures::boards(tab).first().map(|b| s.pictures.name(tab, *b));
            json!({ "id": s.document(tab), "name": tab.name(), "open": true, "at": at, "image": first })
        })
        .collect();
    for r in recent.iter().filter(|r| !open.iter().any(|t| t.path.as_deref() == Some(std::path::Path::new(&r.path)))).take(RECENT) {
        let p = PathBuf::from(&r.path);
        let name = p.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        documents.push(json!({ "id": s.known(None, Some(&p)), "name": name, "open": false, "at": r.at }))
    }
    let (mut talks, mut waits) = (vec![], vec![]);
    for tab in open {
        let document = s.document(tab);
        for c in k.agents.chats_of(tab).filter(|c| !c.turns.is_empty()) {
            let (id, p) = (format!("t{}", c.number), c.prefs(&k.own.prefs));
            let stand = match () {
                () if c.asks() => "asking",
                () if c.is_busy() => "working",
                () if c.why().is_some_and(|w| w != t("Stopped")) => "failed",
                () => "rest",
            };
            talks.push(json!({
                "id": id, "document": document, "agent": crew::name(c.who), "color": hex(crew::color(c.who)), "title": c.title(), "state": stand,
                "doing": if stand == "working" { doing(c) } else { String::new() }, "since": if c.is_busy() { c.at } else { 0 }, "at": c.at,
                "model": k.model_of(c), "effort": p.effort, "access": p.access.word(),
            }));
            if let Some((q, i, n)) = question(c)
                && let Part::Question { text, .. } = &c.turns[i].parts[n]
            {
                waits.push(json!({ "id": format!("{id}{q}"), "kind": if c.asks_right() { "right" } else { "question" }, "document": document, "talk": id, "title": crew::name(c.who), "text": text, "at": c.at }))
            }
        }
        for d in finished::waiting(k, tab) {
            let c = d.chat.and_then(|n| k.agents.chats.iter().find(|c| c.number == n));
            let names: Vec<String> = d.boards.iter().take(3).map(|b| tab.edit.doc.layer_name(*b)).collect();
            let image = d.boards.last().map(|b| s.pictures.name(tab, *b));
            waits.push(json!({ "id": format!("f{}", d.n), "kind": "done", "document": document, "talk": c.map(|c| format!("t{}", c.number)), "title": d.name, "text": names.join(", "), "at": d.since, "image": image }))
        }
    }
    waits.sort_by_key(|w| std::cmp::Reverse(w["at"].as_i64()));
    let maker = |id: &str| match id.split(':').next() {
        Some("claude") => "Claude Code",
        Some("codex") => "Codex",
        Some("gemini") => "Gemini CLI",
        Some("pi") => "Pi",
        _ => "",
    };
    let models: Vec<Value> = k.models().into_iter().map(|m| json!({ "id": m.id, "maker": maker(&m.id), "name": m.name, "ready": true })).collect();
    let efforts: Vec<Value> = minds::levels(&k.own.prefs, &k.chosen_model()).into_iter().map(|(name, id)| json!({ "id": id, "name": t(name) })).collect();
    let can: Vec<&str> = ["talk", "stop", "canvas", "new", "pictures", "waits", "back"].into_iter().chain(k.can_write_down().then_some("hear")).collect();
    json!({
        "v": 1, "run": s.run, "can": can, "app": { "version": crate::VERSION, "language": k.language() },
        "documents": documents, "talks": talks, "waits": waits, "models": models, "efforts": efforts,
    })
}
/// What it says it is doing, or its last step.
fn doing(c: &Chat) -> String {
    if !c.worker.doing.is_empty() {
        return c.worker.doing.clone();
    }
    let last = c.turns.iter().rev().find(|t| !t.waits).and_then(|t| t.parts.iter().rev().find_map(|p| if let Part::Step(s) = p { Some(s) } else { None }));
    last.map(|s| format!("{} {}", panel::doing(c, &s.tool).1, s.on).trim().to_string()).unwrap_or_default()
}

fn talk(c: &Chat, id: &str) -> Value {
    let stand = if c.asks() { "asking" } else if c.is_busy() { "working" } else { "rest" };
    let (mut turns, mut size) = (vec![], 0);
    for (i, t) in c.turns.iter().enumerate().rev() {
        let v = turn(c, i, t);
        size += v.to_string().len();
        // The last one is always there.
        if size > WORDS && !turns.is_empty() {
            break;
        }
        turns.push(v)
    }
    turns.reverse();
    json!({ "id": id, "state": stand, "more": turns.len() < c.turns.len(), "turns": turns })
}
fn turn(c: &Chat, i: usize, t: &Turn) -> Value {
    let back = match c.goes_back().filter(|_| i + 1 == c.turns.len()) {
        None => "none",
        Some(false) => "can",
        Some(true) => "done",
    };
    let pictures: Vec<String> = t.pictures.iter().enumerate().map(|(n, p)| format!("p{}-{i}-{n}-{:x}", c.number, pictures::sum(&p.bytes))).collect();
    let mut changes = vec![];
    for x in c.changes.told(i) {
        let name = |n: usize| (!x.files[n].is_empty()).then(|| format!("c{}-{i}-{}-{n}-{:x}", c.number, x.board, pictures::sum(&x.files[n])));
        changes.push(json!({ "frame": format!("f{}", x.board), "name": x.name, "before": name(0), "after": name(1) }))
    }
    let asked = question(c);
    let parts: Vec<Value> = t
        .parts
        .iter()
        .enumerate()
        .map(|(n, p)| match p {
            Part::Words(w) => json!({ "kind": "words", "text": w.trim() }),
            Part::Thought { words, .. } => json!({ "kind": "thought", "text": words.trim() }),
            Part::Step(s) => {
                let (icon, words) = panel::doing(c, &s.tool);
                let state = match s.state {
                    Did::Doing => "doing",
                    Did::Done => "done",
                    Did::Failed => "failed",
                };
                json!({ "kind": "step", "icon": sign(icon), "words": words, "on": s.on, "state": state })
            }
            Part::Question { text, options, picked } => {
                let id = format!("q{i}-{n}");
                let options: Vec<Value> = options.iter().map(|o| json!({ "label": o.label, "about": o.about })).collect();
                let is_open = asked.as_ref().is_some_and(|q| q.0 == id);
                json!({ "kind": "question", "id": id, "text": text, "picked": picked, "options": options, "right": is_open && c.asks_right(), "open": is_open })
            }
            Part::End(w) => json!({ "kind": "end", "text": w }),
        })
        .collect();
    json!({ "id": format!("n{i}"), "asked": t.asked, "pictures": pictures, "waits": t.waits, "took": t.took.map(|d| d.as_secs()), "back": back, "parts": parts, "changes": changes })
}
fn sign(i: Icon) -> &'static str {
    match i {
        Icon::Frame | Icon::Pencil | Icon::Duplicate | Icon::Trash | Icon::Palette | Icon::Component | Icon::AiDrawing | Icon::Play | Icon::Plus => "draw",
        Icon::Eye => "look",
        Icon::Image | Icon::AiImage => "image",
        Icon::Folder | Icon::Search => "read",
        Icon::Globe | Icon::Link => "link",
        Icon::Review | Icon::Tick => "check",
        _ => "tool",
    }
}

fn canvas(k: &Kalka, s: &mut super::State, tab: &Tab) -> Value {
    let e = &tab.edit;
    let whole = |r: Rect| json!({ "x": r.x.round(), "y": r.y.round(), "w": r.w.round(), "h": r.h.round() });
    let done: Vec<(Id, String)> = finished::waiting(k, tab).flat_map(|d| d.boards.into_iter().map(|b| (b, d.name.to_string())).collect::<Vec<_>>()).collect();
    let mut frames = vec![];
    for b in pictures::boards(tab) {
        let image = s.pictures.name(tab, b);
        s.pictures.measure(k, tab, b);
        let mut v = whole(s.pictures.rect(tab, b).unwrap_or_default());
        let by = done.iter().find(|d| d.0 == b).map(|d| d.1.as_str());
        (v["id"], v["name"], v["image"], v["by"], v["new"]) = (format!("f{b}").into(), e.doc.layer_name(b).into(), image.into(), by.into(), by.is_some().into());
        frames.push(v)
    }
    let mut agents = vec![];
    for m in seen::mates_of(k, tab) {
        let on: Vec<Rect> = m.worker.on.iter().rev().take(12).filter_map(|i| s.pictures.rect(tab, *i)).collect();
        let at = tab.canvas.as_ref().and_then(|c| seen::point(e, c, m.worker)).or_else(|| on.first().map(|r| (r.x + r.w * 0.6, r.bottom())));
        let plan: Vec<Value> = tab.canvas.iter().flat_map(|c| seen::planned(e, c, m.worker)).map(|(name, r)| {
            let mut v = whole(r);
            v["name"] = name.into();
            v
        }).collect();
        let doing = k.agents.chats.iter().find(|c| m.who == (true, c.number)).map_or_else(|| m.worker.doing.clone(), doing);
        agents.push(json!({
            "talk": m.who.0.then(|| format!("t{}", m.who.1)), "name": m.name, "color": hex(m.color), "doing": doing,
            "x": at.map(|a| a.0.round()), "y": at.map(|a| a.1.round()), "on": on.into_iter().map(whole).collect::<Vec<_>>(), "plan": plan,
        }))
    }
    json!({ "document": s.document(tab), "page": e.doc.pages()[e.page].name.to_string(), "frames": frames, "agents": agents })
}
