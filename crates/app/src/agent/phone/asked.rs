// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a phone does here: it writes to an agent, answers it, stops it, takes its work back, and has what it says
//! written down.
use super::super::chat::{self, Part};
use super::super::team::Rights;
use super::super::{crew, finished};
use super::read::{chat_of, question};
use super::{Asked, Later, Reply, gone, said, unclear, wrong};
use crate::words::say;
use crate::{Kalka, Tab, t};
use base64::Engine;
use kalka_prefs::Access;
use serde_json::{Value, json};
use std::sync::mpsc::channel;

/// The longest message, and the longest sound: a minute of it.
const WORDS: usize = 20_000;
const SOUND: usize = 60 * 16_000 * 2 + 1024;

pub(super) enum Did {
    Now(Reply),
    Later(Later),
}
type Done = Result<Reply, Reply>;

pub(super) fn act(k: &mut Kalka, s: &mut super::State, mut a: Asked) -> Did {
    let path: Vec<String> = a.path.split('/').map(String::from).collect();
    let path: Vec<&str> = path.iter().map(String::as_str).collect();
    let done = match path[..] {
        ["talk"] => return begin(k, s, a),
        ["hear"] => return hear(k, &a.body),
        ["talk", id] => write(k, id, &mut a),
        ["talk", id, "answer"] => answer(k, id, &a.body),
        ["talk", id, "stop"] => stop(k, id),
        ["talk", id, "back"] => back(k, id, &a.body),
        ["wait", id] => wait(k, id, &a.body),
        _ => Err(gone()),
    };
    Did::Now(done.unwrap_or_else(|no| no))
}
fn fine() -> Reply {
    said(200, json!({ "ok": true }))
}
fn words_of(v: &Value) -> String {
    v.as_str().unwrap_or_default().trim().chars().filter(|c| !c.is_control() || matches!(c, '\n' | '\t')).take(WORDS).collect()
}
fn changed() -> Reply {
    wrong(409, "changed", t("The document changed since. Undo goes back one step at a time."))
}

/// How free the agent is to be, as the phone asks. Full access is never given from there: the most is without asking.
fn access(b: &Value) -> Result<Option<Access>, Reply> {
    match b["access"].as_str() {
        None => Ok(None),
        Some("look") => Ok(Some(Access::Look)),
        Some("ask") => Ok(Some(Access::Ask)),
        Some("auto" | "full") => Ok(Some(Access::Auto)),
        Some(_) => Err(unclear()),
    }
}
/// The model and the rights a message comes with. One that may do everything asks again, once a phone writes to it.
fn settle(k: &mut Kalka, i: usize, b: &Value, wanted: Option<Access>) {
    let model = b["model"].as_str().filter(|m| k.models().iter().any(|x| x.id == *m)).map(String::from);
    if let Some(e) = b["effort"].as_str().filter(|e| super::super::minds::levels(&k.own.prefs, model.as_deref().unwrap_or(&k.chosen_model())).iter().any(|l| l.1 == *e)) {
        k.own.prefs.set(|p| p.effort = e.into())
    }
    let c = &mut k.agents.chats[i];
    let now = c.prefs(&k.own.prefs);
    let (is, web) = (now.access, now.web);
    if let Some(access) = wanted.or((is == Access::Full).then_some(Access::Auto)).filter(|a| *a != is) {
        c.rights = Some(Rights { access, web })
    }
    if let Some(m) = model {
        c.own = m
    }
    c.changed = true
}

/// A new conversation, in a document that may have to open first, or in a new one.
fn begin(k: &mut Kalka, s: &mut super::State, mut a: Asked) -> Did {
    let no = |r: Reply| Did::Now(r);
    let words = words_of(&a.body["words"]);
    if words.is_empty() && a.pictures.is_empty() {
        return no(unclear());
    }
    let wanted = match access(&a.body) {
        Ok(w) => w,
        Err(e) => return no(e),
    };
    if !k.has_model() {
        return no(wrong(409, "no_model", t("To chat, connect an AI provider first.")));
    }
    let tab = if let Some(name) = a.body["new"].as_str() {
        let mut doc = kalka_files::blank();
        let name: String = name.trim().chars().filter(|c| !c.is_control()).take(80).collect();
        if !name.is_empty() {
            doc.name = name
        }
        k.add_quietly(Tab::new(doc, None))
    } else {
        match s.found(k, a.body["document"].as_str().unwrap_or_default()) {
            None => return no(gone()),
            Some(Ok(i)) => i,
            Some(Err(path)) => {
                k.open_quietly(&path);
                return Did::Later(Later::Opens(path, Box::new(a)));
            }
        }
    };
    let document = s.document(&k.tabs[tab]);
    let who = a.body["agent"].as_str().and_then(crew::maker).unwrap_or(0);
    let most = k.own.prefs.agents_at_once.clamp(2, 6) as usize;
    let makers = k.agents.makers(&k.tabs[tab]);
    if !makers.contains(&who) && makers.len() >= most {
        return no(wrong(409, "too_many", say("This document has {0} agents, the most your settings allow.", &[&makers.len()])));
    }
    let d = &k.tabs[tab].edit.doc;
    let frames: Vec<String> = a.body["frames"].as_array().into_iter().flatten().filter_map(|f| f.as_str()?.strip_prefix('f')?.parse().ok()).filter(|b| d.has(*b) && d.is_artboard(*b)).take(20).map(|b| format!("- {:?} ({b})", d.layer_name(b))).collect();
    let beside = if frames.is_empty() { String::new() } else { format!("The person writes from their phone, and means these frames:\n{}", frames.join("\n")) };
    let i = k.agents.new_chat(&k.tabs[tab], who);
    settle(k, i, &a.body, wanted);
    let id = format!("t{}", k.agents.chats[i].number);
    chat::say_with(k, i, words, std::mem::take(&mut a.pictures), beside);
    no(said(200, json!({ "talk": id, "document": document })))
}
fn write(k: &mut Kalka, id: &str, a: &mut Asked) -> Done {
    let i = chat_of(k, id).ok_or_else(gone)?;
    let (words, wanted) = (words_of(&a.body["words"]), access(&a.body)?);
    if words.is_empty() && a.pictures.is_empty() {
        return Err(unclear());
    }
    settle(k, i, &a.body, wanted);
    // As in the chat, what is written while it asks is the answer.
    if k.agents.chats[i].is_asking() && !words.is_empty() {
        k.agents.chats[i].reply(Some(words), "")
    } else {
        chat::say_with(k, i, words, std::mem::take(&mut a.pictures), String::new())
    }
    Ok(fine())
}
fn answer(k: &mut Kalka, id: &str, b: &Value) -> Done {
    let i = chat_of(k, id).ok_or_else(gone)?;
    let c = &mut k.agents.chats[i];
    let (q, turn, part) = question(c).filter(|q| b["question"] == q.0.as_str()).ok_or_else(|| wrong(409, "answered", t("This question was answered already.")))?;
    debug_assert!(!q.is_empty());
    let said = match b["label"].as_str() {
        Some(l) => match &c.turns[turn].parts[part] {
            Part::Question { options, .. } if options.iter().any(|o| o.label == l) => l.to_string(),
            _ => return Err(unclear()),
        },
        None => words_of(&b["words"]),
    };
    if said.is_empty() {
        return Err(unclear());
    }
    if c.is_asking() { c.reply(Some(said), "") } else { chat::send(k, i, said, vec![]) }
    Ok(fine())
}
fn stop(k: &mut Kalka, id: &str) -> Done {
    let i = chat_of(k, id).ok_or_else(gone)?;
    if k.agents.chats[i].is_busy() {
        chat::stop(k, i)
    }
    Ok(fine())
}
fn back(k: &mut Kalka, id: &str, b: &Value) -> Done {
    let i = chat_of(k, id).ok_or_else(gone)?;
    let c = &k.agents.chats[i];
    let undo = b["undo"].as_bool().ok_or_else(unclear)?;
    let is_last = c.turns.len().checked_sub(1).is_some_and(|n| b["turn"] == format!("n{n}"));
    match c.goes_back().filter(|_| is_last) {
        None => Err(changed()),
        Some(is_back) if is_back == undo => Ok(fine()),
        Some(_) if chat::back(k, i, undo) => Ok(fine()),
        Some(_) => Err(changed()),
    }
}
fn wait(k: &mut Kalka, id: &str, b: &Value) -> Done {
    let n: u64 = id.strip_prefix('f').and_then(|n| n.parse().ok()).ok_or_else(gone)?;
    let of = k.tabs.iter().find_map(|t| finished::waiting(k, t).find(|d| d.n == n).map(|d| d.chat)).ok_or_else(gone)?;
    match b["do"].as_str() {
        Some("seen") => finished::looked(k, n),
        Some("undo") => {
            let i = of.and_then(|n| k.agents.chats.iter().position(|c| c.number == n)).ok_or_else(changed)?;
            if k.agents.chats[i].goes_back() != Some(false) || !chat::back(k, i, true) {
                return Err(changed());
            }
        }
        _ => return Err(unclear()),
    }
    Ok(fine())
}

/// What the person said to their phone, written down as the dictation of this computer does.
fn hear(k: &mut Kalka, b: &Value) -> Did {
    let sound = b["audio"].as_str().filter(|a| a.len() <= SOUND * 4 / 3 + 4).and_then(|a| base64::engine::general_purpose::STANDARD.decode(a).ok());
    let Some(sound) = sound.filter(|s| s.len() > 44 && s.starts_with(b"RIFF") && s[8..12] == *b"WAVE") else { return Did::Now(unclear()) };
    let Some(w) = k.writer() else { return Did::Now(wrong(409, "no_ear", t("Dictation is not set up on the computer."))) };
    let (to, from) = channel();
    let (wake, language) = (k.waker(), k.language().to_string());
    kalka_here::thread::spawn(move || {
        crate::words::speak(&language);
        let words = w.write(&[&sound]).and_then(|mut all| all.pop().unwrap_or_else(|| Ok(String::new())));
        let _ = to.send(match words {
            Ok(w) => said(200, json!({ "words": w })),
            Err(why) => wrong(502, "not_heard", why),
        });
        wake()
    });
    Did::Later(Later::Said(from))
}
