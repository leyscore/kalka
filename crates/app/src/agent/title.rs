// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The title of a conversation, by the model for small tasks. Only when the person chose one: else it is their
//! first words, and nothing is asked that they would pay for.
use super::chat::{Part, find};
use crate::Kalka;
use kalka_prefs::Reply;
use kalka_chat::{Ask, Used, once};

const JOB: &str = "You give a title to a conversation between a person and a design agent. Answer with the title alone: two to five words, in the language of the person, that say what is made. No quotes, no full stop.";
/// Of what was said, enough to know what it is about.
const MOST: usize = 2000;

/// The first answer of a conversation ended well.
pub(super) fn begin(k: &mut Kalka, i: usize) {
    let model = k.own.prefs.small_model.clone();
    let c = &k.agents.chats[i];
    if model.is_empty() || c.judges() || !c.name.is_empty() || c.naming.is_some() {
        return;
    }
    let Some(t) = c.turns.first().filter(|t| !t.asked.is_empty()) else { return };
    let said: String = t.parts.iter().filter_map(|p| if let Part::Words(w) = p { Some(w.as_str()) } else { None }).collect::<Vec<_>>().join("\n");
    let cut = |s: &str| s.chars().take(MOST).collect::<String>();
    let text = format!("The person: {}\n\nThe agent: {}", cut(&t.asked), cut(&said));
    let (served, secrets, folder) = (k.own.prefs.served.clone(), k.secrets.clone(), k.agents.home.join("agent"));
    let ask = move || {
        let mind = find(&model, served, &secrets).ok()?;
        once(mind, JOB, Ask { text, ..Ask::default() }, folder).ok()
    };
    k.agents.chats[i].naming = Some(k.apart(ask))
}
pub(super) fn follow(k: &mut Kalka) {
    for i in 0..k.agents.chats.len() {
        let c = &mut k.agents.chats[i];
        let got: Option<(String, Used)> = match c.naming.as_ref().map(|r| r.try_recv()) {
            Some(Ok(g)) => g,
            Some(Err(std::sync::mpsc::TryRecvError::Disconnected)) => None,
            _ => continue,
        };
        c.naming = None;
        let Some((said, u)) = got else { continue };
        c.name = clean(&said);
        c.changed = true;
        let agent = k.own.prefs.small_model.split(':').next().unwrap_or("").to_string();
        k.own.count(Reply { at: crate::state::now(), agent, tokens: u.read + u.written, cached: u.cached, cost: u.cost.unwrap_or(-1.0) })
    }
}
/// A title, or nothing when it answered something else.
fn clean(s: &str) -> String {
    let line = s.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("");
    let line = line.trim_matches(|c: char| matches!(c, '"' | '\'' | '*' | '#' | '`' | '«' | '»' | '“' | '”' | '.') || c.is_whitespace());
    if line.chars().count() > 60 { String::new() } else { line.into() }
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_a_title_is_taken() {
        for (said, title) in [("\n**Bike shop**\n", "Bike shop"), ("« Atelier vélo ».", "Atelier vélo"), ("", "")] {
            assert_eq!(super::clean(said), title)
        }
        assert_eq!(super::clean(&"I cannot give a title to this conversation because ".repeat(2)), "")
    }
}
