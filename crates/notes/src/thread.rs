// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A comment and its answers, pinned to a layer or to a place of a page.
use kalka_doc::Doc;
use kalka_files::{COMMENTS, DEV_NOTES};
use kalka_style::props::{Members, num, text_of};
use serde_json::{Value, json};

/// Where an agent stands on what a thread asks of it.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Stand {
    Waiting,
    Working,
    Answered,
    Failed,
}
impl Stand {
    const ALL: [(Stand, &str); 4] = [(Stand::Waiting, "waiting"), (Stand::Working, "working"), (Stand::Answered, "answered"), (Stand::Failed, "failed")];
    fn word(self) -> &'static str {
        Stand::ALL.iter().find(|s| s.0 == self).map_or("", |s| s.1)
    }
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Author {
    pub name: String,
    pub agent: bool,
    /// Someone outside the team, who wrote from a client link without an account.
    pub client: bool,
}

#[derive(Clone, PartialEq, Debug)]
pub struct Reaction {
    pub emoji: String,
    pub people: Vec<String>,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Message {
    pub id: String,
    pub by: Author,
    pub text: String,
    /// Milliseconds since 1970.
    pub at: i64,
    pub reactions: Vec<Reaction>,
    pub mentions: Vec<String>,
    /// Its members as they were read: those not known here go back with it.
    kept: Members,
}

/// A layer and a point from its corner, or with no layer a point of the page.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Anchor {
    pub page: String,
    /// The layer's `data-kalka-id`, or `""`.
    pub layer: String,
    pub x: f32,
    pub y: f32,
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Thread {
    pub id: String,
    pub at: Anchor,
    /// Never empty in a document.
    pub messages: Vec<Message>,
    pub resolved: bool,
    pub resolved_by: String,
    /// The agent it asks, and where that one is with it.
    pub agent: Option<(String, Stand)>,
    /// What makes it a note for developers, or a measure.
    pub note: Option<crate::develop::Note>,
    pub measure: Option<crate::develop::Measure>,
    pub(crate) kept: Members,
}

/// A comment is a note, not a document.
const LONGEST: usize = 4000;
pub const REACTIONS: [&str; 8] = ["👍", "❤️", "😂", "🎉", "👀", "🙏", "✅", "🔥"];

impl Message {
    /// Something to say, cut to what a comment may hold.
    pub fn new(id: String, by: Author, text: &str, at: i64) -> Message {
        let text = text.trim();
        let end = (0..=text.len().min(LONGEST)).rev().find(|i| text.is_char_boundary(*i)).unwrap_or(0);
        Message { id, by, text: text[..end].into(), at, ..Message::default() }
    }
    /// Gives a reaction, or takes it back.
    pub fn react(&mut self, emoji: &str, person: &str) {
        let Some(i) = self.reactions.iter().position(|r| r.emoji == emoji) else {
            return self.reactions.push(Reaction { emoji: emoji.into(), people: vec![person.into()] });
        };
        let who = &mut self.reactions[i].people;
        match who.iter().position(|p| p == person) {
            Some(p) => {
                who.remove(p);
            }
            None => who.push(person.into()),
        }
        if who.is_empty() {
            self.reactions.remove(i);
        }
    }
    fn read(v: &Value) -> Option<Message> {
        let m = v.as_object()?;
        let by = m.get("author")?.as_object()?;
        let agent = match text_of(by, "kind") {
            "person" => false,
            "agent" => true,
            _ => return None,
        };
        let reaction = |r: &Value| Some(Reaction { emoji: r.get("emoji")?.as_str()?.into(), people: words(r.get("people")) });
        Some(Message {
            id: Some(text_of(m, "id")).filter(|i| !i.is_empty())?.into(),
            by: Author { name: text_of(by, "name").into(), agent, client: by.get("client") == Some(&Value::Bool(true)) },
            text: text_of(m, "text").into(),
            at: m.get("createdAt")?.as_f64()? as i64,
            reactions: m.get("reactions").and_then(Value::as_array).into_iter().flatten().filter_map(reaction).collect(),
            mentions: words(m.get("mentions")),
            kept: m.clone(),
        })
    }
    fn write(&self) -> Value {
        let mut m = self.kept.clone();
        let mut by = json!({ "kind": if self.by.agent { "agent" } else { "person" }, "name": self.by.name });
        if self.by.client {
            by["client"] = true.into()
        }
        put(&mut m, "id", Some(json!(self.id)));
        put(&mut m, "author", Some(by));
        put(&mut m, "text", Some(json!(self.text)));
        put(&mut m, "createdAt", Some(json!(self.at)));
        let given = self.reactions.iter().map(|r| json!({ "emoji": r.emoji, "people": r.people })).collect::<Vec<_>>();
        put(&mut m, "reactions", (!given.is_empty()).then(|| given.into()));
        put(&mut m, "mentions", (!self.mentions.is_empty()).then(|| json!(self.mentions)));
        Value::Object(m)
    }
}

pub(crate) fn put(m: &mut Members, key: &str, v: Option<Value>) {
    match v {
        Some(v) => m.insert(key.into(), v),
        None => m.shift_remove(key),
    };
}
pub(crate) fn words(v: Option<&Value>) -> Vec<String> {
    v.and_then(Value::as_array).into_iter().flatten().filter_map(|x| x.as_str().map(String::from)).collect()
}

impl Thread {
    pub fn new(id: String, at: Anchor, first: Message) -> Thread {
        Thread { id, at, messages: vec![first], ..Thread::default() }
    }
    /// Puts it on `page`, where each layer it names is now called what `now` says.
    pub fn moves(&mut self, page: &str, mut now: impl FnMut(&str) -> String) {
        self.at.page = page.into();
        if !self.at.layer.is_empty() {
            self.at.layer = now(&self.at.layer)
        }
        // A verdict names the frames it is about.
        if let Some(Value::Array(frames)) = self.kept.get_mut("review").and_then(|r| r.get_mut("frames")) {
            for f in frames {
                *f = f.as_str().map(|f| now(f).into()).unwrap_or_default()
            }
        }
    }
    pub fn is_for_developers(&self) -> bool {
        self.note.is_some() || self.measure.is_some()
    }
    /// People talking, rather than a note for developers or a part of a review.
    pub fn is_talk(&self) -> bool {
        !self.is_for_developers() && self.kept.get("review").is_none_or(Value::is_null)
    }
    /// When the last thing was said.
    pub fn latest(&self) -> i64 {
        self.messages.iter().map(|m| m.at).max().unwrap_or(0)
    }
    /// An answer. An agent's settles what was asked of it, a person's may ask `agent`, and any opens a
    /// thread that was resolved.
    pub fn reply(&mut self, m: Message, agent: Option<&str>) {
        match (&mut self.agent, agent) {
            (Some(a), _) if m.by.agent => a.1 = Stand::Answered,
            (_, Some(name)) if !m.by.agent => self.agent = Some((name.into(), Stand::Waiting)),
            _ => {}
        }
        self.messages.push(m);
        self.resolved = false;
        self.resolved_by.clear()
    }
    pub fn resolve(&mut self, on: bool, by: &str) {
        self.resolved = on;
        self.resolved_by = if on { by.into() } else { String::new() }
    }
    /// `None` for one that makes no sense.
    fn read(v: &Value) -> Option<Thread> {
        let m = v.as_object()?;
        let at = m.get("anchor")?.as_object()?;
        let point = |k: &str| at.get(k).and_then(Value::as_f64).map(|n| n as f32);
        let messages = m.get("messages")?.as_array()?.iter().map(Message::read).collect::<Option<Vec<_>>>()?;
        let asked = m.get("agent").and_then(Value::as_object);
        let t = Thread {
            id: text_of(m, "id").into(),
            at: Anchor { page: text_of(at, "pageId").into(), layer: text_of(at, "nodeId").into(), x: point("x")?, y: point("y")? },
            messages,
            resolved: m.get("resolved") == Some(&Value::Bool(true)),
            resolved_by: text_of(m, "resolvedBy").into(),
            agent: asked.map(|a| (text_of(a, "name").into(), Stand::ALL.iter().find(|s| s.1 == text_of(a, "state")).map_or(Stand::Waiting, |s| s.0))),
            note: m.get("annotation").and_then(crate::develop::Note::read),
            measure: m.get("measurement").and_then(crate::develop::Measure::read),
            kept: m.clone(),
        };
        (!t.id.is_empty() && !t.messages.is_empty() && !t.at.page.is_empty()).then_some(t)
    }
    fn write(&self) -> Value {
        let mut m = self.kept.clone();
        let a = &self.at;
        put(&mut m, "id", Some(json!(self.id)));
        put(&mut m, "anchor", Some(json!({ "pageId": a.page, "nodeId": Some(&a.layer).filter(|l| !l.is_empty()), "x": num(a.x), "y": num(a.y) })));
        put(&mut m, "messages", Some(self.messages.iter().map(Message::write).collect::<Vec<_>>().into()));
        put(&mut m, "resolved", Some(self.resolved.into()));
        put(&mut m, "resolvedBy", (!self.resolved_by.is_empty()).then(|| json!(self.resolved_by)));
        put(&mut m, "agent", self.agent.as_ref().map(|(n, s)| json!({ "name": n, "state": s.word() })));
        if let Some(n) = &self.note {
            put(&mut m, "annotation", Some(n.write()))
        }
        if let Some(x) = &self.measure {
            put(&mut m, "measurement", Some(x.write()))
        }
        Value::Object(m)
    }
}

/// The threads of a text of the document.
pub fn read_list(json: &str) -> Vec<Thread> {
    let mut out: Vec<Thread> = vec![];
    for v in serde_json::from_str::<Vec<Value>>(json).unwrap_or_default() {
        if let Some(t) = Thread::read(&v).filter(|t| out.iter().all(|o| o.id != t.id)) {
            out.push(t)
        }
    }
    out
}
fn write_list(list: &[Thread]) -> String {
    if list.is_empty() { String::new() } else { Value::Array(list.iter().map(Thread::write).collect()).to_string() }
}

/// What people say in a document, then its notes and measures for developers.
pub fn threads(d: &Doc) -> Vec<Thread> {
    let mut all = read_list(&d.text_file(COMMENTS));
    all.extend(developers(d));
    all
}
pub(crate) fn developers(d: &Doc) -> Vec<Thread> {
    read_list(&d.text_file(DEV_NOTES))
}
/// `label` names the step of undo.
pub(crate) fn put_developers(d: &mut Doc, label: &str, list: &[Thread]) {
    let own = !d.is_editing();
    if own {
        d.begin(label)
    }
    d.set_text_file(DEV_NOTES, &write_list(list));
    if own {
        d.commit()
    }
}
/// What people say, all of it at once.
pub fn write_threads(d: &mut Doc, list: &[Thread]) {
    let json = write_list(list);
    if *d.text_file(COMMENTS) != *json {
        d.read_text_file(COMMENTS, &json);
        d.mark_unsaved()
    }
}
pub fn add(d: &mut Doc, t: Thread) {
    let mut all = read_list(&d.text_file(COMMENTS));
    all.push(t);
    write_threads(d, &all)
}
/// Changes one thread people talk in. `false` when it is not there.
pub fn change(d: &mut Doc, id: &str, f: impl FnOnce(&mut Thread)) -> bool {
    let mut all = read_list(&d.text_file(COMMENTS));
    let Some(t) = all.iter_mut().find(|t| t.id == id) else { return false };
    f(t);
    write_threads(d, &all);
    true
}
pub fn drop(d: &mut Doc, id: &str) {
    let mut all = read_list(&d.text_file(COMMENTS));
    all.retain(|t| t.id != id);
    write_threads(d, &all)
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(crate) fn said(id: &str, name: &str, text: &str, at: i64) -> Message {
        Message::new(id.into(), Author { name: name.into(), ..Author::default() }, text, at)
    }
    fn talk() -> Thread {
        Thread::new("t".into(), Anchor { page: "0:1".into(), layer: "1:2".into(), x: 10.5, y: -3.0 }, said("m", "Ada", " Shorter \n", 1000))
    }

    #[test]
    fn a_thread_is_saved_in_the_official_words_and_read_back() {
        let mut d = Doc::new();
        let mut t = talk();
        t.agent = Some(("agent".into(), Stand::Waiting));
        t.messages[0].react("👍", "Bob");
        add(&mut d, t);
        assert_eq!(
            &*d.text_file(COMMENTS),
            r#"[{"id":"t","anchor":{"pageId":"0:1","nodeId":"1:2","x":10.5,"y":-3},"messages":[{"id":"m","author":{"kind":"person","name":"Ada"},"text":"Shorter","createdAt":1000,"reactions":[{"emoji":"👍","people":["Bob"]}]}],"resolved":false,"agent":{"name":"agent","state":"waiting"}}]"#
        );
        assert!(!d.can_undo() && !d.is_saved());
        // What this app does not know stays.
        let later = d.text_file(COMMENTS).replace(r#""text""#, r#""later":[1],"text""#).replace(r#""resolved""#, r#""more":2,"resolved""#);
        d.read_text_file(COMMENTS, &later);
        change(&mut d, "t", |t| t.resolve(true, "Bob"));
        let now = d.text_file(COMMENTS);
        assert!(now.contains(r#""later":[1]"#) && now.contains(r#""more":2"#) && now.contains(r#""resolvedBy":"Bob""#))
    }

    #[test]
    fn one_that_makes_no_sense_is_left_out() {
        let ok = write_list(&[talk()]);
        let one = &ok[1..ok.len() - 1];
        assert_eq!(read_list(&format!(r#"[{one},{one},{{"id":"x"}},4,{{"id":"y","anchor":{{"pageId":"0:1","nodeId":null,"x":0,"y":0}},"messages":[]}}]"#)).len(), 1);
        assert!(read_list("{").is_empty())
    }

    #[test]
    fn an_answer_settles_what_was_asked_and_opens_what_was_resolved() {
        let mut t = talk();
        t.resolve(true, "Bob");
        t.reply(said("n", "Bob", "@agent do it", 2000), Some("agent"));
        assert!(!t.resolved && t.resolved_by.is_empty() && t.agent == Some(("agent".into(), Stand::Waiting)));
        t.reply(Message::new("o".into(), Author { name: "Pebble".into(), agent: true, client: false }, "Done", 3000), None);
        assert!(t.agent.as_ref().unwrap().1 == Stand::Answered && t.latest() == 3000)
    }

    #[test]
    fn a_reaction_given_twice_is_taken_back() {
        let mut m = said("m", "Ada", "x", 0);
        for who in ["Ada", "Bob", "Ada"] {
            m.react("🎉", who)
        }
        assert_eq!(m.reactions, [Reaction { emoji: "🎉".into(), people: vec!["Bob".into()] }]);
        m.react("🎉", "Bob");
        assert!(m.reactions.is_empty())
    }
}
