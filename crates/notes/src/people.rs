// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Who is mentioned, what is unread, and why it is for someone. People are known by their names.
use crate::Thread;

/// How an agent is asked in a comment: whoever is free, or the one of the chat.
pub const AGENTS: [&str; 2] = ["agent", "Pebble"];

fn in_name(c: char) -> bool {
    c.is_alphanumeric() || c == '_' || c == '-'
}
pub fn same_name(a: &str, b: &str) -> bool {
    a.trim().to_lowercase() == b.trim().to_lowercase()
}
/// The rest of a text after a name it starts with, whatever its capitals.
fn after<'a>(text: &'a str, name: &str) -> Option<&'a str> {
    let mut rest = text.chars();
    for n in name.chars() {
        if !rest.next()?.to_lowercase().eq(n.to_lowercase()) {
            return None;
        }
    }
    Some(rest.as_str())
}

/// The names a text mentions with `@`, each once, in order. A name with spaces is matched whole, and of
/// two at one place the longer wins.
pub fn mentioned(text: &str, people: &[String]) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for (i, _) in text.match_indices('@') {
        if text[..i].chars().next_back().is_some_and(in_name) {
            continue;
        }
        let whole = |p: &&String| !p.is_empty() && after(&text[i + 1..], p).is_some_and(|rest| !rest.chars().next().is_some_and(in_name));
        if let Some(p) = people.iter().filter(whole).max_by_key(|p| p.len()).filter(|p| !out.contains(p)) {
            out.push(p.clone())
        }
    }
    out
}

/// Whom a text can mention: whoever wrote in the document, but `me`.
pub fn people_in(all: &[Thread], me: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for m in all.iter().flat_map(|t| &t.messages).filter(|m| !m.by.agent && !m.by.name.is_empty()) {
        if !same_name(&m.by.name, me) && !out.iter().any(|n| same_name(n, &m.by.name)) {
            out.push(m.by.name.clone())
        }
    }
    out.sort_by_key(|n| n.to_lowercase());
    out
}

/// Why a message is for someone.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Reason {
    Mention,
    Reply,
}

impl Thread {
    /// The messages `me` has not read: someone else's words after the last read.
    pub fn unread(&self, read: i64, me: &str) -> impl Iterator<Item = usize> {
        self.messages.iter().enumerate().filter(move |(_, m)| m.at > read && (m.by.agent || !same_name(&m.by.name, me))).map(|m| m.0)
    }
    pub fn reason(&self, i: usize, me: &str) -> Option<Reason> {
        let m = &self.messages[i];
        if m.mentions.iter().any(|n| same_name(n, me)) {
            return Some(Reason::Mention);
        }
        self.messages.iter().any(|x| x.at < m.at && !x.by.agent && same_name(&x.by.name, me)).then_some(Reason::Reply)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Anchor, Author, Message};

    fn said(name: &str, text: &str, at: i64) -> Message {
        Message::new(format!("m{at}"), Author { name: name.into(), ..Author::default() }, text, at)
    }

    #[test]
    fn a_mention_begins_a_word_and_ends_the_name() {
        let who = ["Ada", "Ada Lovelace", "Bob", "Élodie"].map(String::from);
        assert_eq!(mentioned("hi @ada lovelace and @Bob, @Bob, @élodie!", &who), ["Ada Lovelace", "Bob", "Élodie"]);
        assert!(mentioned("me@ada.com @Adam", &who).is_empty())
    }

    #[test]
    fn what_is_unread_and_why() {
        let mut t = Thread::new("t".into(), Anchor::default(), said("Ada", "Shorter", 1000));
        t.reply(said("Bob", "hey", 2000), None);
        let unread = |t: &Thread, read, me: &str| t.unread(read, me).collect::<Vec<_>>();
        assert!(unread(&t, 0, "ada") == [1] && unread(&t, 2000, "ada").is_empty() && unread(&t, 0, "Cy") == [0, 1]);
        assert!(t.reason(1, "Ada") == Some(Reason::Reply) && t.reason(1, "Cy").is_none());
        t.messages[1].mentions = vec!["Cy".into()];
        assert_eq!(t.reason(1, "Cy"), Some(Reason::Mention));
        assert_eq!(people_in(&[t], "Bob"), ["Ada"])
    }
}
