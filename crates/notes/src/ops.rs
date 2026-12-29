// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What someone who may only look at a shared file does to its comments, and what a client says from a
//! link: the server hands it to an editor, whose app writes it in the document. The shape of a message is the
//! server's: `{"ops":[{"op":"add",…}]}`. The same one done twice changes nothing.
use crate::thread::{Anchor, Author, Message, REACTIONS, Thread, words};
use kalka_style::props::{Members, num, text_of};
use serde_json::{Value, json};

#[derive(Clone, PartialEq, Debug)]
pub enum Op {
    Add { thread: String, at: Anchor, said: Said },
    Reply { thread: String, said: Said },
    React { thread: String, message: String, emoji: String, on: bool },
    Resolve { thread: String, on: bool },
    Delete { thread: String },
}
#[derive(Clone, PartialEq, Debug)]
pub struct Said {
    id: String,
    text: String,
    mentions: Vec<String>,
    at: i64,
}
impl Said {
    fn of(m: &Message) -> Said {
        Said { id: m.id.clone(), text: m.text.clone(), mentions: m.mentions.clone(), at: m.at }
    }
    /// Never later than now: a clock ahead would keep a comment at the top for good.
    fn message(&self, by: &Author, now: i64) -> Option<Message> {
        let mut m = Message::new(self.id.clone(), by.clone(), &self.text, self.at.min(now));
        m.mentions = self.mentions.clone();
        (!m.text.is_empty()).then_some(m)
    }
}

/// The most the server's own apps take in one message, and the longest id.
const MOST: usize = 50;
const LONGEST_ID: usize = 256;

/// The messages that say these.
pub fn write_ops(ops: &[Op]) -> Vec<String> {
    ops.chunks(MOST).map(|c| json!({ "ops": c.iter().map(Op::write).collect::<Vec<_>>() }).to_string()).collect()
}
/// Nothing when one of them makes no sense: they go together.
pub fn read_ops(json: &str) -> Vec<Op> {
    let v: Value = serde_json::from_str(json).unwrap_or_default();
    let all = v.get("ops").and_then(Value::as_array).filter(|a| a.len() <= MOST);
    all.and_then(|a| a.iter().map(Op::read).collect()).unwrap_or_default()
}

impl Op {
    fn write(&self) -> Value {
        let said = |mut v: Value, s: &Said| {
            v["messageId"] = json!(s.id);
            v["text"] = json!(s.text);
            if !s.mentions.is_empty() {
                v["mentions"] = json!(s.mentions)
            }
            v["createdAt"] = json!(s.at);
            v
        };
        match self {
            Op::Add { thread, at, said: s } => {
                let layer = Some(&at.layer).filter(|l| !l.is_empty());
                said(json!({ "op": "add", "threadId": thread, "anchor": { "pageId": at.page, "nodeId": layer, "x": num(at.x), "y": num(at.y) } }), s)
            }
            Op::Reply { thread, said: s } => said(json!({ "op": "reply", "threadId": thread }), s),
            Op::React { thread, message, emoji, on } => json!({ "op": "react", "threadId": thread, "messageId": message, "emoji": emoji, "on": on }),
            Op::Resolve { thread, on } => json!({ "op": "resolve", "threadId": thread, "resolved": on }),
            Op::Delete { thread } => json!({ "op": "delete", "threadId": thread }),
        }
    }
    fn read(v: &Value) -> Option<Op> {
        let m = v.as_object()?;
        let id = |key: &str| Some(text_of(m, key)).filter(|i| !i.is_empty() && i.len() <= LONGEST_ID).map(String::from);
        let is = |key: &str| m.get(key).and_then(Value::as_bool);
        let said = || Some(Said { id: id("messageId")?, text: text_of(m, "text").into(), mentions: words(m.get("mentions")), at: m.get("createdAt")?.as_f64()? as i64 });
        let thread = id("threadId")?;
        Some(match text_of(m, "op") {
            "add" => Op::Add { thread, at: place(m.get("anchor")?.as_object()?)?, said: said()? },
            "reply" => Op::Reply { thread, said: said()? },
            "react" => Op::React { thread, message: id("messageId")?, emoji: REACTIONS.iter().find(|e| **e == text_of(m, "emoji"))?.to_string(), on: is("on")? },
            "resolve" => Op::Resolve { thread, on: is("resolved")? },
            "delete" => Op::Delete { thread },
            _ => return None,
        })
    }
}
fn place(m: &Members) -> Option<Anchor> {
    let point = |k: &str| m.get(k).and_then(Value::as_f64).map(|n| n as f32).filter(|n| n.is_finite());
    let page = Some(text_of(m, "pageId")).filter(|p| !p.is_empty())?;
    Some(Anchor { page: page.into(), layer: text_of(m, "nodeId").into(), x: point("x")?, y: point("y")? })
}

/// Does what `by` asked. A client only ever adds threads. Tells whether anything changed.
pub fn apply_ops(list: &mut Vec<Thread>, ops: &[Op], by: &Author, now: i64) -> bool {
    ops.iter().filter(|o| !by.client || matches!(o, Op::Add { .. })).fold(false, |any, o| apply(list, o, by, now).is_some() || any)
}
/// `None` when it changes nothing.
fn apply(list: &mut Vec<Thread>, op: &Op, by: &Author, now: i64) -> Option<()> {
    if let Op::Add { thread, at, said } = op {
        if list.iter().any(|t| t.id == *thread) {
            return None;
        }
        list.push(Thread::new(thread.clone(), at.clone(), said.message(by, now)?));
        return Some(());
    }
    let (Op::Reply { thread, .. } | Op::React { thread, .. } | Op::Resolve { thread, .. } | Op::Delete { thread } | Op::Add { thread, .. }) = op;
    let i = list.iter().position(|t| t.id == *thread && t.is_talk())?;
    let t = &mut list[i];
    match op {
        Op::Reply { said, .. } if t.messages.iter().all(|m| m.id != said.id) => t.reply(said.message(by, now)?, None),
        Op::React { message, emoji, on, .. } => {
            let m = t.messages.iter_mut().find(|m| m.id == *message)?;
            if gave(m, emoji, &by.name) == *on {
                return None;
            }
            m.react(emoji, &by.name)
        }
        Op::Resolve { on, .. } if t.resolved != *on => t.resolve(*on, &by.name),
        // Only whoever began a thread deletes it.
        Op::Delete { .. } if t.messages[0].by == *by => {
            list.remove(i);
        }
        _ => return None,
    }
    Some(())
}
fn gave(m: &Message, emoji: &str, who: &str) -> bool {
    m.reactions.iter().any(|r| r.emoji == emoji && r.people.iter().any(|p| p == who))
}

/// What `me` did between two states of the threads, of what someone who only looks may do.
pub fn ops_between(before: &[Thread], after: &[Thread], me: &str) -> Vec<Op> {
    let mut out = vec![];
    for t in after.iter().filter(|t| t.is_talk()) {
        let thread = || t.id.clone();
        let reply = |m: &Message| Op::Reply { thread: thread(), said: Said::of(m) };
        let Some(old) = before.iter().find(|o| o.id == t.id) else {
            out.push(Op::Add { thread: thread(), at: t.at.clone(), said: Said::of(&t.messages[0]) });
            out.extend(t.messages[1..].iter().map(reply));
            continue;
        };
        for m in &t.messages {
            let Some(was) = old.messages.iter().find(|o| o.id == m.id) else {
                out.push(reply(m));
                continue;
            };
            for e in REACTIONS.iter().filter(|e| gave(m, e, me) != gave(was, e, me)) {
                out.push(Op::React { thread: thread(), message: m.id.clone(), emoji: e.to_string(), on: gave(m, e, me) })
            }
        }
        if t.resolved != old.resolved {
            out.push(Op::Resolve { thread: thread(), on: t.resolved })
        }
    }
    out.extend(before.iter().filter(|o| o.is_talk() && after.iter().all(|t| t.id != o.id)).map(|o| Op::Delete { thread: o.id.clone() }));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn by(name: &str) -> Author {
        Author { name: name.into(), ..Author::default() }
    }
    fn talk(id: &str, who: &str) -> Thread {
        Thread::new(id.into(), Anchor { page: "p".into(), layer: "l".into(), x: 1.5, y: 2.0 }, Message::new(format!("{id}-1"), by(who), "Shorter", 1000))
    }

    #[test]
    fn what_a_viewer_does_arrives_whole() {
        let before = vec![talk("a", "Ada"), talk("b", "Bob"), talk("c", "Bob")];
        let mut after = vec![before[0].clone(), before[1].clone(), talk("d", "Bob")];
        after[0].reply(Message::new("a-2".into(), by("Bob"), "Yes", 2000), None);
        after[0].messages[0].react("👍", "Bob");
        after[1].resolve(true, "Bob");
        after[2].reply(Message::new("d-2".into(), by("Bob"), "And this", 3000), None);
        let sent = write_ops(&ops_between(&before, &after, "Bob"));
        assert_eq!(sent.len(), 1);
        let ops = read_ops(&sent[0]);
        assert_eq!(ops.len(), 6);
        let mut there = before.clone();
        assert!(apply_ops(&mut there, &ops, &by("Bob"), 9000));
        assert_eq!(there, after);
        assert!(!apply_ops(&mut there, &ops[..5], &by("Bob"), 9000), "twice is once");
        assert!(ops_between(&after, &there, "Bob").is_empty())
    }

    #[test]
    fn nobody_does_more_than_they_may() {
        let mut all = vec![talk("a", "Ada")];
        let client = Author { client: true, ..by("Zoe") };
        assert!(!apply_ops(&mut all, &[Op::Delete { thread: "a".into() }], &by("Bob"), 9000));
        assert!(!apply_ops(&mut all, &[Op::Resolve { thread: "a".into(), on: true }], &client, 9000));
        let add = read_ops(r#"{"ops":[{"op":"add","threadId":"z","messageId":"m","anchor":{"pageId":"p","nodeId":null,"x":0,"y":0},"text":"Hello","createdAt":99999}]}"#);
        assert!(apply_ops(&mut all, &add, &client, 9000));
        assert!(all[1].messages[0].by.client && all[1].messages[0].at == 9000);
        for bad in ["{", r#"{"ops":[{"op":"add"}]}"#, r#"{"ops":[{"op":"react","threadId":"a","messageId":"a-1","emoji":"x","on":true}]}"#] {
            assert!(read_ops(bad).is_empty())
        }
    }
}
