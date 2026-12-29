// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A design judged by an agent that did not make it: a verdict with a score, and numbered problems pinned
//! on layers. They are threads beside the comments, in the official app's words, and undo never takes them
//! back.
use crate::thread::{Anchor, Author, Message, Stand, Thread, add, put, threads, words, write_threads};
use kalka_doc::Doc;
use kalka_style::props::{Members, num, text_of};
use serde_json::{Value, json};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Weight {
    Blocking,
    Important,
    Minor,
}
impl Weight {
    pub const ALL: [(Weight, &str); 3] = [(Weight::Blocking, "blocking"), (Weight::Important, "important"), (Weight::Minor, "minor")];
    /// What is not known is the least.
    pub fn named(s: &str) -> Weight {
        Weight::ALL.iter().find(|w| w.1 == s).map_or(Weight::Minor, |w| w.0)
    }
    pub fn word(self) -> &'static str {
        Weight::ALL.iter().find(|w| w.0 == self).map_or("", |w| w.1)
    }
}

/// What a thread is in a review.
#[derive(Clone, PartialEq, Debug)]
pub enum Judged {
    /// Its first message is the verdict; no score until the reviewer is done.
    Verdict { frames: Vec<String>, score: Option<f32> },
    /// Its first message is the problem.
    Problem { number: u32, weight: Weight, fix: String },
}
/// Where a problem stands for the person.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Fate {
    Open,
    Fixing,
    Fixed,
    Ignored,
}

/// A review as it is in a list of threads.
#[derive(Debug)]
pub struct Round<'a> {
    pub verdict: &'a Thread,
    pub frames: Vec<String>,
    pub score: Option<f32>,
    /// By their numbers.
    pub problems: Vec<Problem<'a>>,
}
#[derive(Debug)]
pub struct Problem<'a> {
    pub thread: &'a Thread,
    pub number: u32,
    pub weight: Weight,
    pub fix: String,
}

/// A problem to pin.
#[derive(Clone, Debug)]
pub struct Found {
    pub at: Anchor,
    pub weight: Weight,
    pub problem: String,
    pub fix: String,
}

const HIGHEST: f32 = 10.0;

impl Thread {
    /// The review it is of, by the id of its verdict, and what it is there.
    pub fn judged(&self) -> Option<(&str, Judged)> {
        let m = self.kept.get("review")?.as_object()?;
        let round = Some(text_of(m, "round")).filter(|r| !r.is_empty())?;
        let number = |k: &str| m.get(k).and_then(Value::as_f64);
        Some((round, match text_of(m, "kind") {
            "verdict" => Judged::Verdict { frames: words(m.get("frames")), score: number("score").map(|s| s as f32) },
            "finding" => Judged::Problem { number: number("number").unwrap_or(1.0).clamp(1.0, 999.0) as u32, weight: Weight::named(text_of(m, "severity")), fix: text_of(m, "fix").into() },
            _ => return None,
        }))
    }
    pub fn fate(&self) -> Fate {
        match &self.agent {
            _ if self.resolved => Fate::Ignored,
            None => Fate::Open,
            Some((_, Stand::Answered)) => Fate::Fixed,
            Some(_) => Fate::Fixing,
        }
    }
    fn of_review(mut self, round: &str, what: &Judged) -> Thread {
        let mut m = Members::new();
        put(&mut m, "round", Some(json!(round)));
        match what {
            Judged::Verdict { frames, score } => {
                put(&mut m, "kind", Some(json!("verdict")));
                put(&mut m, "frames", Some(json!(frames)));
                put(&mut m, "score", score.map(num))
            }
            Judged::Problem { number, weight, fix } => {
                put(&mut m, "kind", Some(json!("finding")));
                put(&mut m, "number", Some(json!(number)));
                put(&mut m, "severity", Some(json!(weight.word())));
                put(&mut m, "fix", Some(json!(fix)))
            }
        }
        self.kept.insert("review".into(), Value::Object(m));
        self
    }
}

/// The last review begun.
pub fn last_round(all: &[Thread]) -> Option<Round<'_>> {
    let (verdict, id, frames, score) = all.iter().rev().find_map(|t| match t.judged()? {
        (id, Judged::Verdict { frames, score }) => Some((t, id, frames, score)),
        _ => None,
    })?;
    let mut problems: Vec<Problem> = all.iter().filter_map(|t| match t.judged()? {
        (r, Judged::Problem { number, weight, fix }) if r == id => Some(Problem { thread: t, number, weight, fix }),
        _ => None,
    }).collect();
    problems.sort_by_key(|p| p.number);
    Some(Round { verdict, frames, score, problems })
}

/// Begins one, by `by`. `id` names it.
pub fn begin_round(d: &mut Doc, id: &str, at: Anchor, frames: Vec<String>, by: &str, now: i64) {
    let who = Author { name: by.into(), agent: true, client: false };
    let mut t = Thread::new(id.into(), at, Message::new(format!("{id}-v"), who, "", now));
    t.agent = Some((by.into(), Stand::Working));
    add(d, t.of_review(id, &Judged::Verdict { frames, score: None }))
}
/// What the reviewer found, all at once. Said again, the verdict is replaced and the problems are added.
/// `false` when there is no such review any more.
pub fn end_round(d: &mut Doc, id: &str, score: f32, verdict: &str, found: Vec<Found>, now: i64) -> bool {
    let mut all = comments(d);
    let Some(i) = all.iter().position(|t| t.id == id) else { return false };
    let Some((_, Judged::Verdict { frames, .. })) = all[i].judged() else { return false };
    let was = all[i].clone();
    let by = was.messages[0].by.clone();
    // To the half point.
    let score = (score.clamp(0.0, HIGHEST) * 2.0).round() / 2.0;
    let mut v = was.of_review(id, &Judged::Verdict { frames, score: Some(score) });
    v.messages[0].text = Message::new(String::new(), by.clone(), verdict, now).text;
    v.agent = v.agent.map(|a| (a.0, Stand::Answered));
    all[i] = v;
    let first = all.iter().filter(|t| t.judged().is_some_and(|j| j.0 == id)).count() as u32;
    for (n, f) in (first..).zip(found) {
        let said = Message::new(format!("{id}-{n}"), by.clone(), &f.problem, now);
        let what = Judged::Problem { number: n, weight: f.weight, fix: Message::new(String::new(), by.clone(), &f.fix, now).text };
        all.push(Thread::new(format!("{id}-{n}-f"), f.at, said).of_review(id, &what))
    }
    write_threads(d, &all);
    true
}
/// Takes a review off with its problems, and gives them.
pub fn drop_round(d: &mut Doc, id: &str) -> Vec<Thread> {
    let (gone, kept): (Vec<_>, Vec<_>) = comments(d).into_iter().partition(|t| t.judged().is_some_and(|j| j.0 == id));
    write_threads(d, &kept);
    gone
}
/// Puts threads back as they were, those that are gone too.
pub fn put_back(d: &mut Doc, old: Vec<Thread>) {
    let mut all = comments(d);
    for t in old {
        match all.iter_mut().find(|x| x.id == t.id) {
            Some(x) => *x = t,
            None => all.push(t),
        }
    }
    write_threads(d, &all)
}
fn comments(d: &Doc) -> Vec<Thread> {
    threads(d).into_iter().filter(|t| !t.is_for_developers()).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use kalka_files::COMMENTS;

    #[test]
    fn a_review_is_kept_in_the_official_words() {
        let mut d = Doc::new();
        let at = |layer: &str| Anchor { page: "0:1".into(), layer: layer.into(), x: 12.0, y: 12.0 };
        let found = |fix: &str| Found { at: at("1:3"), weight: Weight::Blocking, problem: " Too pale ".into(), fix: fix.into() };
        begin_round(&mut d, "r", at("1:2"), vec!["1:2".into()], "Reviewer", 5);
        assert!(d.text_file(COMMENTS).contains(r#""agent":{"name":"Reviewer","state":"working"}"#));
        assert!(end_round(&mut d, "r", 7.3, "Calm.", vec![found("#333"), found("#444")], 6) && !end_round(&mut d, "x", 1.0, "", vec![], 6));
        let all = threads(&d);
        assert!(all.iter().all(|t| !t.is_talk()));
        let r = last_round(&all).unwrap();
        assert_eq!((r.score, r.verdict.messages[0].text.as_str(), r.frames.len()), (Some(7.5), "Calm.", 1));
        assert_eq!(r.problems.iter().map(|p| (p.number, p.weight, p.fix.as_str(), p.thread.fate())).collect::<Vec<_>>(), [(1, Weight::Blocking, "#333", Fate::Open), (2, Weight::Blocking, "#444", Fate::Open)]);
        assert!(d.text_file(COMMENTS).contains(r##""review":{"round":"r","kind":"finding","number":1,"severity":"blocking","fix":"#333"}"##), "{}", d.text_file(COMMENTS));
        assert!(!d.can_undo());
        // Closed, then not.
        let gone = drop_round(&mut d, "r");
        assert!(gone.len() == 3 && threads(&d).is_empty());
        put_back(&mut d, gone);
        assert_eq!(last_round(&threads(&d)).unwrap().problems.len(), 2)
    }
}
