// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What was said, to be put elsewhere: some words, a message, the whole conversation, or a file of it. It holds
//! what the chat shows as said and nothing else: neither what the app tells an agent beside a message, nor what the
//! agent thought, nor its tools and what these answered. That is the trace, which one asks for by its name.
use super::chat::{Chat, Part, Turn};
use super::{crew, trace};
use crate::words::say;
use crate::{Kalka, t};
use kalka_ui::Cx;
use std::path::PathBuf;

#[derive(Clone, Debug, PartialEq)]
pub enum Msg {
    /// These words: a piece of code, a quote.
    Words(String),
    /// What the person chose with the pointer.
    Chosen,
    /// What was asked at this turn, or else what was answered.
    Message(usize, bool),
    All(u64),
    /// The same in a file.
    Export(u64),
}

pub(super) fn update(k: &mut Kalka, on: u64, m: Msg, cx: &mut Cx) {
    let find = |n: u64| k.agents.chats.iter().find(|c| c.number == n);
    let words = match m {
        Msg::Words(w) => w,
        Msg::Chosen => cx.chosen_words().to_string(),
        Msg::Message(i, asked) => find(on).and_then(|c| c.turns.get(i)).map_or(String::new(), |t| if asked { t.asked.clone() } else { answer(t) }),
        Msg::All(n) => find(n).map_or(String::new(), all),
        Msg::Export(n) => {
            if let Some(c) = find(n) {
                let name = format!("{}.md", trace::name(c));
                k.ask_talk(n, name)
            }
            return;
        }
    };
    k.pop = None;
    if !words.is_empty() {
        cx.copy(&words)
    }
}
/// Writes the file.
pub(crate) fn save(k: &mut Kalka, number: u64, to: PathBuf) {
    if kalka_here::BROWSER {
        return;
    }
    let Some(c) = k.agents.chats.iter().find(|c| c.number == number) else { return };
    let all = all(c);
    k.agents.saving = Some(k.apart(move || kalka_here::fs::write(to, all + "\n").map_err(|e| e.to_string())))
}

/// Links and small versions the app adds by itself: they come after the answer's last words.
pub(super) fn is_ours(tool: &str) -> bool {
    [super::after::LINKS, super::after::WIDTHS].contains(&tool)
}
/// Which parts of an answer, or of a stretch of it between two questions, are what it says: its words since its
/// last step, or the last ones it had. The others are how it got there.
pub(super) fn said(parts: &[Part]) -> Vec<usize> {
    let after = parts.iter().rposition(|p| matches!(p, Part::Step(s) if !is_ours(&s.tool))).map_or(0, |n| n + 1);
    let is_said = |n: &usize| matches!(parts[*n], Part::Words(_));
    let mut all: Vec<usize> = (after..parts.len()).filter(is_said).collect();
    if all.is_empty() {
        all.extend((0..after).rev().find(is_said))
    }
    all
}
/// An answer as it was written, with what it asked on the way and what the person chose.
fn answer(turn: &Turn) -> String {
    let mut all: Vec<String> = vec![];
    for part in turn.parts.split_inclusive(|p| matches!(p, Part::Question { .. })) {
        let (words, asks) = match part.split_last() {
            Some((Part::Question { text, options, picked }, before)) => (before, Some((text, options, picked))),
            _ => (part, None),
        };
        all.extend(said(words).into_iter().filter_map(|n| if let Part::Words(w) = &words[n] { Some(w.trim().to_string()) } else { None }));
        if let Some((text, options, picked)) = asks {
            all.push(text.trim().into());
            all.push(match picked.as_deref() {
                None => options.iter().map(|o| format!("- {}", o.label)).collect::<Vec<_>>().join("\n"),
                Some("") => format!("> {}", t("Not answered")),
                Some(p) => format!("> {}", p.trim().replace('\n', "\n> ")),
            })
        }
    }
    all.retain(|w| !w.is_empty());
    all.join("\n\n")
}
pub(super) fn has_answer(turn: &Turn) -> bool {
    turn.parts.iter().any(|p| matches!(p, Part::Words(w) if !w.trim().is_empty()) || matches!(p, Part::Question { .. }))
}
/// The whole conversation, who said what. It may go to anyone: a key the person pasted in it does not follow.
fn all(c: &Chat) -> String {
    let mut out = format!("# {}", c.title().trim());
    for turn in c.turns.iter().filter(|t| !t.waits) {
        let mut asked = turn.asked.trim().to_string();
        if turn.pictured > 0 {
            asked = format!("{asked}\n\n*{}*", say("Pictures: {0}", &[&turn.pictured])).trim().into()
        }
        for (who, words) in [(t("You"), asked), (crew::name(c.who), answer(turn))] {
            if !words.is_empty() {
                out += &format!("\n\n**{who}**\n\n{words}")
            }
        }
    }
    without_keys(&out)
}

/// How the keys of the usual services begin.
const KEYS: [&str; 26] = [
    "sk-", "sk_", "rk_", "pk_live_", "whsec_", "ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_", "glpat-", "gsk_", "xai-", "hf_", "r8_", "re_", "AIza", "AKIA", "ASIA", "xox", "shpat_", "shpss_", "shpca_", "npm_",
    "eyJ",
];
/// The words with their keys crossed out, but for how they begin.
fn without_keys(words: &str) -> String {
    let is_key = |w: &str| w.len() >= 20 && KEYS.iter().any(|k| w.starts_with(k)) && w.bytes().any(|b| b.is_ascii_digit());
    let mut out = String::with_capacity(words.len());
    let mut hides = false;
    for line in words.split_inclusive('\n') {
        // A private key is several lines, between two that say so.
        let edge = line.contains("PRIVATE KEY-----");
        if edge && line.contains("-----BEGIN") {
            hides = !line.contains("-----END");
            out += "-----BEGIN PRIVATE KEY-----…\n";
            continue;
        }
        if hides {
            hides = !edge;
            continue;
        }
        let bearer = line.to_ascii_lowercase().find("bearer ").map(|i| i + 7);
        let mut at = 0;
        for w in line.split_inclusive(|c: char| !(c.is_ascii_alphanumeric() || "-_.~+/".contains(c))) {
            let end = w.trim_end_matches(|c: char| !(c.is_ascii_alphanumeric() || "-_.~+/".contains(c)));
            if is_key(end) || bearer == Some(at) && end.len() >= 12 {
                out += &end[..4];
                out += "…";
                out += &w[end.len()..]
            } else {
                out += w
            }
            at += w.len()
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::chat::{Did, Step};

    #[test]
    fn keys_do_not_follow() {
        let all = without_keys("My key: sk-ant-api03-abcDEF123456789xyz, and\nAuthorization: Bearer abcdef.ghijkl-123\n-----BEGIN RSA PRIVATE KEY-----\nMIIE\nxx\n-----END RSA PRIVATE KEY-----\nA re_design of the sk-eleton, token=ghp_0123456789abcdefghij.");
        assert_eq!(all, "My key: sk-a…, and\nAuthorization: Bearer abcd…\n-----BEGIN PRIVATE KEY-----…\nA re_design of the sk-eleton, token=ghp_…");
    }
    #[test]
    fn an_answer_is_what_it_says() {
        let words = |w: &str| Part::Words(w.into());
        let step = || Part::Step(Step { call: "1".into(), tool: "write_html".into(), on: "secret step".into(), state: Did::Done });
        let turn = Turn {
            asked: "Hello".into(),
            beside: "hidden".into(),
            parts: vec![words("I look first."), step(), words("Which one?"), Part::Question { text: "Blue or red?".into(), options: vec![], picked: Some("Blue".into()) }, Part::Thought { words: "a thought".into(), open: None }, step(), words("**Done.**"), Part::End("why".into())],
            ..Turn::default()
        };
        assert_eq!(answer(&turn), "Which one?\n\nBlue or red?\n\n> Blue\n\n**Done.**");
    }
}
