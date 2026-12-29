// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The panel where a model is connected, tried, changed and removed.
use super::brains::{self, dismiss};
use super::bricks::{INNER, drop, field, hint, icon_word, line_button, side_and};
use super::key_window::Hidden;
use super::msg;
use crate::{Kalka, t};
use kalka_net::{Ask, Net};
use kalka_prefs::{MAKERS, Maker, Served, Speech, base_of};
use kalka_ui::theme::*;
use kalka_ui::{Icon, Item, Key, Mods, Ui, bx, txt};
use serde_json::{Value, json};
use std::sync::mpsc::Receiver;
use std::time::Duration;

#[derive(Clone, Debug)]
pub enum Msg {
    /// A new one of this maker, or empty for a server.
    Add(&'static str),
    Edit(String),
    Close,
    Maker(&'static str),
    Model(&'static str),
    /// A model that is not in the list.
    Other,
    Name(String),
    Id(String),
    Address(String),
    Speech(Speech),
    Key(Hidden),
    Sees,
    Most(String),
    More,
    Try,
    Save,
    Remove,
}
fn on(m: Msg) -> crate::Msg {
    msg(super::Msg::Brain(m))
}

/// The field that is wrong.
#[derive(Clone, Copy, PartialEq)]
enum At {
    Address,
    Model,
    Key,
    Most,
    /// The window as a whole.
    All,
}

pub struct Window {
    served: Served,
    /// Its model is typed, not picked.
    other: bool,
    key: Hidden,
    most: String,
    /// The settings most people leave alone are shown.
    more: bool,
    wrong: Option<(At, String)>,
    /// The last try went well.
    good: bool,
    trying: Option<(Net, Receiver<Result<(), String>>)>,
    /// The keys are being written; then this happens to the model.
    busy: Option<(Change, Receiver<Result<(), String>>)>,
}
enum Change {
    Keep(Served),
    Forget(String),
}
impl Drop for Window {
    fn drop(&mut self) {
        self.stop()
    }
}

impl Window {
    /// It is about this model.
    pub fn is_of(&self, id: &str) -> bool {
        self.served.id == id
    }
    fn new(served: Served) -> Window {
        let other = served.maker().is_none_or(|m| m.model(&served.model).is_none());
        let most = if served.most > 0 { served.most.to_string() } else { String::new() };
        Window { other, most, served, key: Hidden::default(), more: false, wrong: None, good: false, trying: None, busy: None }
    }
    fn made_by(maker: &'static str) -> Window {
        let first = Maker::of(maker).map(|m| &m.models[0]);
        Window::new(Served { maker: maker.into(), model: first.map_or("", |m| m.id).into(), sees: first.is_some_and(|m| m.sees), ..Default::default() })
    }
    fn stop(&mut self) {
        if let Some((net, _)) = self.trying.take() {
            // It says goodbye to the other side: not on the window's thread.
            kalka_here::thread::spawn(move || net.stop());
        }
    }
    /// What is written, once it holds together.
    fn made(&self) -> Result<(Served, Option<String>), (At, &'static str)> {
        let mut s = self.served.clone();
        s.name = s.name.trim().into();
        s.model = s.model.trim().into();
        if s.maker().is_none() {
            s.address = base_of(&s.address).ok_or((At::Address, "A whole address is needed here, such as https://api.example.com/v1."))?
        }
        if s.model.is_empty() {
            return Err((At::Model, "Something goes here."));
        }
        s.most = match self.most.trim() {
            "" => 0,
            n => n.parse().ok().filter(|n| (256..=1_000_000).contains(n)).ok_or((At::Most, "This takes a whole number, from 256 to 1000000."))?,
        };
        let key = self.key.0.trim();
        if key.chars().any(|c| c.is_control() || c.is_whitespace()) {
            return Err((At::Key, "A key has no space and no line break."));
        }
        Ok((s, (!key.is_empty()).then(|| key.into())))
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Add(maker) => {
            k.settings.brain = Some(Window::made_by(maker));
            return;
        }
        Msg::Edit(id) => {
            k.settings.brain = k.own.prefs.served.iter().find(|s| s.id == id).cloned().map(Window::new);
            return;
        }
        _ => {}
    }
    let Some(w) = k.settings.brain.as_mut().filter(|w| w.busy.is_none()) else { return };
    match m {
        Msg::Add(_) | Msg::Edit(_) => {}
        Msg::Close => {
            (k.settings.brain, k.pop) = (None, None);
        }
        Msg::More => w.more = !w.more,
        Msg::Try => attempt(k),
        Msg::Save => save(k),
        Msg::Remove => {
            let id = w.served.id.clone();
            keep(k, Change::Forget(id), None)
        }
        m => {
            // What the last try said is of something else now.
            w.stop();
            (w.wrong, w.good) = (None, false);
            match m {
                Msg::Maker(maker) => {
                    k.pop = None;
                    let new = Window::made_by(maker);
                    let id = std::mem::take(&mut w.served.id);
                    *w = new;
                    w.served.id = id
                }
                Msg::Model(id) => {
                    k.pop = None;
                    w.other = false;
                    w.served.sees = w.served.maker().and_then(|m| m.model(id)).is_some_and(|m| m.sees);
                    w.served.model = id.into()
                }
                Msg::Other => {
                    k.pop = None;
                    (w.other, w.served.sees) = (true, true);
                    w.served.model.clear()
                }
                Msg::Name(s) => w.served.name = s,
                Msg::Id(s) => w.served.model = s,
                Msg::Address(s) => w.served.address = s,
                Msg::Speech(s) => w.served.speech = s,
                Msg::Key(s) => w.key = s,
                Msg::Sees => w.served.sees = !w.served.sees,
                Msg::Most(s) => w.most = s,
                _ => {}
            }
        }
    }
}

/// What is written, or the reason it cannot be taken, shown at its place.
fn made(k: &mut Kalka) -> Option<(Served, Option<String>)> {
    let w = k.settings.brain.as_mut()?;
    match w.made() {
        Ok(m) => {
            w.wrong = None;
            Some(m)
        }
        Err((at, why)) => {
            w.more |= at == At::Most;
            w.wrong = Some((at, t(why).into()));
            None
        }
    }
}

fn save(k: &mut Kalka) {
    let Some((mut s, key)) = made(k) else { return };
    if key.is_none() && s.needs_key() && !k.has_key(&s.key_name()) {
        return say(k, At::Key, t("Paste the key of this provider."));
    }
    if s.id.is_empty() {
        let last = k.own.prefs.served.iter().filter_map(|s| s.id.parse::<u64>().ok()).max();
        // From the clock, so that one removed does not give its jobs to the next.
        s.id = last.map_or(0, |n| n + 1).max(crate::state::now().max(0) as u64).to_string()
    }
    let key = key.map(|key| (s.key_name(), key));
    keep(k, Change::Keep(s), key)
}
fn say(k: &mut Kalka, at: At, why: &str) {
    if let Some(w) = &mut k.settings.brain {
        w.wrong = Some((at, why.into()))
    }
}

/// The models as they are after a change.
fn after(k: &Kalka, c: &Change) -> Vec<Served> {
    let mut all = k.own.prefs.served.clone();
    match c {
        Change::Keep(s) => match all.iter_mut().find(|o| o.id == s.id) {
            Some(o) => *o = s.clone(),
            None => all.push(s.clone()),
        },
        Change::Forget(id) => all.retain(|s| s.id != *id),
    }
    all
}
/// The keys no model needs any more once this is done.
fn orphans(k: &Kalka, c: &Change) -> Vec<String> {
    let after = after(k, c);
    let mut all: Vec<String> = k.own.prefs.served.iter().map(Served::key_name).filter(|n| k.has_key(n) && !after.iter().any(|s| s.key_name() == *n)).collect();
    all.dedup();
    all
}

/// Writes the key that came and forgets those that are of no use, on a thread; then makes the change.
fn keep(k: &mut Kalka, c: Change, key: Option<(String, String)>) {
    let (gone, secrets) = (orphans(k, &c), k.secrets.clone());
    let told = k.apart(move || {
        let all = key.iter().map(|(n, k)| (n, Some(k.as_str()))).chain(gone.iter().map(|n| (n, None)));
        let done = all.map(|(n, k)| secrets.write(n, k)).collect::<Result<Vec<()>, _>>();
        done.map(|_| ()).map_err(|e| e.to_string())
    });
    let Some(w) = &mut k.settings.brain else { return };
    w.stop();
    (w.busy, w.wrong) = (Some((c, told)), None)
}

/// Asks the model for one word.
fn attempt(k: &mut Kalka) {
    let Some((s, key)) = made(k) else { return };
    let kept = k.has_key(&s.key_name());
    if key.is_none() && !kept && s.needs_key() {
        return say(k, At::Key, t("Give it a key first."));
    }
    let (secrets, net) = (k.secrets.clone(), Net::new());
    let mine = net.clone();
    let told = k.apart(move || {
        let key = match key {
            None if kept => secrets.read(&s.key_name()).map_err(|e| e.to_string()),
            key => Ok(key),
        };
        key.and_then(|key| ask(&mine, &s, key.as_deref()))
    });
    let Some(w) = &mut k.settings.brain else { return };
    w.stop();
    (w.good, w.trying) = (false, Some((net, told)))
}
fn ask(net: &Net, s: &Served, key: Option<&str>) -> Result<(), String> {
    let hello = "Reply with OK.";
    let talk = json!([{ "role": "user", "content": hello }]);
    let mut body = match s.speech() {
        Speech::Messages => json!({ "max_tokens": 16, "messages": talk }),
        Speech::Completions => json!({ "messages": talk }),
        Speech::Responses => json!({ "max_output_tokens": 16, "store": false, "input": hello }),
    };
    body["model"] = s.model.clone().into();
    let mut a = Ask::post(s.url()).json(&body).silence(Duration::from_secs(60));
    for h in s.headers(key) {
        a = if h.secret { a.secret(h.name, h.value) } else { a.header(h.name, h.value) }
    }
    let answer = net.send(a).map_err(|e| e.to_string())?;
    let status = answer.status();
    let said = answer.bytes(1 << 20).map_err(|e| e.to_string())?;
    verdict(status, &String::from_utf8_lossy(&said)).map_err(|why| t(why).into())
}
/// What the answer to a try means. Services say the same thing in many ways.
fn verdict(status: u16, said: &str) -> Result<(), &'static str> {
    let v: Value = serde_json::from_str(said).unwrap_or_default();
    if (200..300).contains(&status) && v.is_object() && v["error"].is_null() {
        return Ok(());
    }
    let low = said.to_lowercase();
    let has = |all: &[&str]| all.iter().any(|w| low.contains(w));
    Err(if status == 402 || has(&["insufficient credit", "insufficient_quota", "insufficient balance", "credit balance", "no credits", "exceeded your current quota"]) {
        "There is no credit left on your account there. Once you add some, this works again."
    } else if matches!(status, 401 | 403) || has(&["invalid api key", "invalid x-api-key", "incorrect api key", "api key not valid", "authentication_error"]) {
        "This key was turned down. It may have been cut when you copied it, or be the key of another service."
    } else if status == 429 {
        "Too many requests in a short time. It opens again by itself in a moment."
    } else if status == 405 || has(&["unsupported endpoint", "not supported in the", "unknown url", "invalid url"]) {
        "The server answered in another format. Try the other choice: Completions or Responses."
    } else if status == 404 || has(&["model not found", "unknown model", "invalid model", "not a valid model"]) {
        "There is no model by that name there."
    } else {
        "No usable answer came back. Check the address and what is under More options."
    })
}

/// Reads what the try and the system's store said.
pub fn woken(k: &mut Kalka) {
    let Some(w) = &mut k.settings.brain else { return };
    if let Some(said) = w.trying.as_ref().and_then(|t| t.1.try_recv().ok()) {
        w.trying = None;
        w.good = said.is_ok();
        w.wrong = said.err().map(|e| (At::All, crate::words::why(&e)))
    }
    let Some(done) = w.busy.as_ref().and_then(|b| b.1.try_recv().ok()) else { return };
    let Some((change, _)) = w.busy.take() else { return };
    if let Err(e) = done {
        w.wrong = Some((At::All, crate::words::why(&e)));
        return;
    }
    let typed = !w.key.0.trim().is_empty();
    let gone = orphans(k, &change);
    let served = after(k, &change);
    k.settings.brain = None;
    k.own.prefs.set(|p| {
        p.keys.retain(|n| !gone.contains(n));
        match change {
            Change::Keep(s) => {
                let name = s.key_name();
                if typed && !p.keys.contains(&name) {
                    p.keys.push(name)
                }
                p.served = served
            }
            Change::Forget(id) => dismiss(p, &id),
        }
    })
}

const LOGO: f32 = 32.0;

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(w) = &k.settings.brain else { return };
    let s = &w.served;
    let maker = s.maker();
    let new = s.id.is_empty();
    let foot = |ui: &mut Ui<'a, crate::Msg>| {
        line_button(ui, "try", if w.trying.is_some() { "Testing…" } else { "Test connection" }, super::Msg::Brain(Msg::Try));
        ui.push();
        ui.text_button("save", t(if w.busy.is_some() { "Saving…" } else { "Save" }), true, on(Msg::Save));
    };
    side_and(ui, t(if new { "Add model" } else { "Edit model" }), on(Msg::Close), foot, |ui| {
        part(ui, w, "AI Provider", &[], |ui| {
            ui.row("who", bx().fill_w().mid().gap(12.0), |ui| {
                brains::logo(ui, &s.maker, "", LOGO);
                drop(ui, k, "brain-maker", maker.map_or(t("Your own server"), |m| m.name), INNER - LOGO - 12.0, || {
                    let mut all: Vec<_> = MAKERS.iter().map(|m| Item::new(m.name, on(Msg::Maker(m.id))).on(m.id == s.maker)).collect();
                    all.push(Item::LINE);
                    all.push(Item::new(t("Your own server"), on(Msg::Maker(""))).on(maker.is_none()));
                    all
                })
            });
        });
        if maker.is_none() {
            part(ui, w, "Base URL", &[At::Address], |ui| {
                typed(ui, "address", &s.address, "http://localhost:1234", new, Msg::Address);
            });
            part(ui, w, "API type", &[], |ui| {
                ui.segments("speech", |ui| {
                    for (v, words) in [(Speech::Completions, "Completions"), (Speech::Responses, "Responses"), (Speech::Messages, "Anthropic")] {
                        ui.segment(words, words, s.speech == v, on(Msg::Speech(v)));
                    }
                });
            });
        }
        part(ui, w, "Model", &[At::Model], |ui| {
            if let Some(m) = maker {
                let now = m.model(&s.model).filter(|_| !w.other).map_or(t("Another model…"), |m| m.name);
                drop(ui, k, "brain-model", now, INNER, || {
                    let mut all: Vec<_> = m.models.iter().map(|o| Item::new(o.name, on(Msg::Model(o.id))).keys(t(o.tag)).on(!w.other && o.id == s.model)).collect();
                    all.push(Item::LINE);
                    all.push(Item::new(t("Another model…"), on(Msg::Other)).on(w.other));
                    all
                })
            }
            if w.other {
                typed(ui, "id", &s.model, t("Its ID, as the provider writes it"), maker.is_some(), Msg::Id)
            }
        });
        part(ui, w, "API key", &[At::Key], |ui| {
            let there = k.has_key(&s.key_name());
            let words = match maker {
                _ if there => t("There is a key already. What you type here replaces it."),
                None => t("Leave empty if it asks for none"),
                Some(m) if m.hint.is_empty() => t("Paste your key"),
                Some(m) => m.hint,
            };
            let f = hint(words).secret();
            field(ui, "key", &w.key.0, if maker.is_some() && !w.other { f.auto() } else { f }, 0.0, |s| super::Msg::Brain(Msg::Key(Hidden(s))), true).on_key(Key::Enter, Mods::NONE, on(Msg::Save));
            ui.text(t("Kept by your computer, with its own passwords. Only this provider receives it."), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
        });
        if w.more {
            part(ui, w, "Name", &[], |ui| {
                let usual = Served { name: String::new(), ..s.clone() };
                typed(ui, "name", &s.name, if usual.shown().is_empty() { t("Design model") } else { usual.shown() }, false, Msg::Name)
            });
            part(ui, w, "Max output tokens", &[At::Most], |ui| typed(ui, "most", &w.most, t("Automatic"), false, Msg::Most));
            if w.other {
                ui.check("sees", t("It can look at images"), s.sees, on(Msg::Sees));
            }
        }
        ui.row("links", bx().fill_w().mid().gap(16.0), |ui| {
            icon_word(ui, if w.more { Icon::Minus } else { Icon::Plus }, if w.more { "Fewer options" } else { "More options" }, INK_MUTED, on(Msg::More));
            if let Some(m) = maker {
                icon_word(ui, Icon::External, "Get a key", INK_MUTED, msg(super::Msg::Web(m.page)))
            }
            if !new {
                icon_word(ui, Icon::Trash, "Remove", DANGER, on(Msg::Remove))
            }
        });
        match &w.wrong {
            Some((At::All, why)) => {
                ui.text(why.clone(), txt(13.0).color(DANGER).line(18.0).wrap().fill());
            }
            _ if w.good => {
                ui.row("good", bx().fill_w().mid().gap(6.0), |ui| {
                    ui.icon(Icon::Tick, 14.0, ACCENT_TEXT);
                    ui.text(t("An answer came back: you can use it."), txt(13.0).line(18.0).fill());
                });
            }
            _ => {}
        }
    })
}

/// A setting under its name, and what is wrong with it.
fn part<'a>(ui: &mut Ui<'a, crate::Msg>, w: &Window, name: &'static str, at: &[At], body: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    ui.col(name, bx().fill_w().gap(6.0), |ui| {
        ui.text(t(name), txt(13.0).medium().line(18.0));
        body(ui);
        if let Some((_, why)) = w.wrong.as_ref().filter(|o| at.contains(&o.0)) {
            ui.text(why.clone(), txt(12.0).color(DANGER).line(17.0).wrap().fill());
        }
    });
}
fn typed<'a>(ui: &mut Ui<'a, crate::Msg>, key: &str, value: &str, words: &str, first: bool, say: fn(String) -> Msg) {
    let f = hint(words);
    field(ui, key, value, if first { f.auto() } else { f }, 0.0, move |s| super::Msg::Brain(say(s)), true).on_key(Key::Enter, Mods::NONE, on(Msg::Save));
}

#[cfg(test)]
mod tests {
    use super::verdict;

    #[test]
    fn a_refusal_is_told_in_words() {
        assert_eq!(verdict(200, r#"{"choices":[]}"#), Ok(()));
        assert_eq!(verdict(200, r#"{"error":null}"#), Ok(()));
        for (status, said, word) in [
            (200, "<html>", "No usable answer"),
            (200, r#"{"error":"model not found"}"#, "no model by that name"),
            (401, "", "key was turned down"),
            (400, r#"{"error":{"message":"API key not valid."}}"#, "key was turned down"),
            (429, r#"{"error":{"code":"insufficient_quota"}}"#, "no credit left"),
            (429, "", "Too many requests"),
            (404, "", "no model by that name"),
            (405, "", "another format"),
        ] {
            assert!(verdict(status, said).unwrap_err().contains(word), "{status} {said}")
        }
    }
}
