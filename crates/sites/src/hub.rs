// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site whose code is at GitHub, as those of Lovable, v0 and Bolt are. What is sent goes in a pull request, where
//! visitors see nothing of it; putting it online accepts that pull request.
//!
//! The folder the project was brought to is ours: what is sent is written there first, then proposed as it is.
use crate::Trouble;
use crate::code::Project;
use crate::github::{Shared, Stage};
use crate::model::*;
use kalka_files::write_file;
use serde_json::{Value as Json, json};
use std::path::PathBuf;

/// All that was sent is one change there, whatever the files.
const OFFER: &str = "offer";
/// The one that was accepted last.
const TAKEN: &str = "taken";
const ABOUT: &str = "Made in Kalka. Nothing of it is online until this pull request is accepted.";

/// Some changes that go together: what they are called, and their names in the project, oldest first.
#[derive(Clone, Default, Debug, PartialEq)]
struct Lot {
    title: String,
    all: Vec<String>,
}
impl Lot {
    fn read(v: &Json) -> Lot {
        let words = |v: &Json| v.as_str().unwrap_or_default().to_string();
        Lot { title: words(&v["title"]), all: v["all"].as_array().into_iter().flatten().map(words).collect() }
    }
    fn written(&self) -> Json {
        json!({ "title": self.title, "all": self.all })
    }
}

pub struct Hub {
    code: Project,
    hub: Shared,
    /// Where the site is in the project; nothing when it is the whole of it.
    inside: String,
    /// The person may write there.
    writes: bool,
    book: PathBuf,
    /// What is proposed, and what was accepted last.
    offer: Lot,
    taken: Lot,
}
impl Hub {
    pub fn new(code: Project, hub: Shared, inside: &str, writes: bool, book: PathBuf) -> Hub {
        let v: Json = kalka_here::fs::read(&book).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let mut h = Hub { code, hub, inside: inside.into(), writes, book, offer: Lot::read(&v["offer"]), taken: Lot::read(&v["taken"]) };
        // Someone accepted it there.
        if !h.waits().unwrap_or(true) && !h.offer.all.is_empty() {
            h.taken = std::mem::take(&mut h.offer)
        }
        h
    }
    fn save(&self) -> Result<(), Trouble> {
        write_file(&self.book, json!({ "offer": self.offer.written(), "taken": self.taken.written() }).to_string().as_bytes()).map_err(|e| Trouble::Refused("book".into(), e.0))
    }
    fn is_open(&self) -> bool {
        self.hub.offer().is_some_and(|o| o.stage == Stage::Open)
    }
    fn waits(&self) -> Result<bool, Trouble> {
        Ok(self.is_open() || !self.hub.waits()?.is_empty())
    }
    fn change(&self) -> Change {
        Change { id: OFFER.into(), title: self.offer.title.clone(), ..Change::default() }
    }
    /// The files of the project that are no longer as they were, by their place in the whole.
    fn propose(&mut self, title: &str) -> Result<bool, Trouble> {
        let files: Vec<String> = self.code.written()?.into_iter().map(|f| if self.inside.is_empty() { f } else { format!("{}/{f}", self.inside) }).collect();
        Ok(self.hub.propose(title, ABOUT, &files)?.is_some())
    }
    /// Puts back in the folder what these made, the last first.
    fn back(&mut self, all: &[String]) -> Result<(), Trouble> {
        for id in all.iter().rev() {
            match self.code.undo(id, false) {
                // Already done, by one that was cut.
                Err(Trouble::Refused(c, _)) if c == "gone" => {}
                r => drop(r?),
            }
        }
        Ok(())
    }
    /// What the project took goes in the folder, then there. All of it, or nothing.
    fn carry(&mut self, all: Vec<Change>) -> Result<(), Trouble> {
        let (mut done, mut wrong) = (vec![], None);
        for c in &all {
            match self.code.publish(&c.id, false) {
                Ok(c) => done.push(c.id),
                Err(e) => {
                    wrong = Some(e);
                    break;
                }
            }
        }
        let was = self.offer.clone();
        if wrong.is_none() {
            let mut names: Vec<&str> = was.title.split(", ").chain(all.iter().map(|c| c.title.as_str())).filter(|t| !t.is_empty()).collect();
            let mut seen = std::collections::HashSet::new();
            names.retain(|n| seen.insert(*n));
            self.offer = Lot { title: names.join(", "), all: [was.all.clone(), done.clone()].concat() };
            self.save()?;
            wrong = self.propose(&called(&self.offer.title)).err()
        }
        let Some(e) = wrong else { return Ok(()) };
        // The person still has it on the page: here it is as if nothing was sent.
        self.back(&done)?;
        for c in &all[done.len()..] {
            let _ = self.code.discard(&c.id);
        }
        self.offer = was;
        self.save()?;
        if !matches!(&e, Trouble::Refused(c, _) if c == "conflict") {
            return Err(e);
        }
        // Others wrote the same words: theirs come, unless what already waits is in their way.
        Err(Trouble::Refused(if self.hub.bring(false).is_ok() { "conflict" } else { "both" }.into(), String::new()))
    }
    fn offered(&mut self, sent: Vec<Sent>) -> Result<Vec<Sent>, Trouble> {
        self.carry(sent.iter().filter_map(|s| s.done.as_ref().ok()?.clone()).collect())?;
        // They are one change there: it is said once.
        let mut one = Some(self.change());
        Ok(sent.into_iter().map(|s| Sent { done: s.done.map(|c| c.and_then(|_| one.take())), ..s }).collect())
    }
    fn accept(&mut self) -> Result<(), Trouble> {
        self.hub.accept().map(drop).map_err(both)
    }
}
/// The name of a pull request.
fn called(title: &str) -> String {
    let short: String = title.chars().take(60).collect();
    if short.is_empty() { "Update the site".into() } else { format!("Update {short}") }
}
fn both(e: Trouble) -> Trouble {
    match e {
        Trouble::Refused(c, w) if c == "conflict" => Trouble::Refused("both".into(), w),
        e => e,
    }
}

impl Platform for Hub {
    fn site(&mut self) -> Result<Site, Trouble> {
        let mut s = self.code.site()?;
        (s.may.write, s.may.publish) = (s.may.write && self.writes, s.may.publish && self.writes);
        Ok(s)
    }
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble> {
        self.code.list(list, search, page)
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        self.code.item(id)
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        self.code.open(item)
    }
    fn played(&mut self, page: &Page, drawn: &str) {
        self.code.played(page, drawn)
    }
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble> {
        self.code.add(page, item)
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        let item = self.code.create(list, title)?.item;
        // Nothing else waits here: they are its own file, and the list of the pages when the code keeps one.
        let all = self.code.changes(false)?;
        self.carry(all)?;
        Ok(Change { item, ..self.change() })
    }
    fn vary(&mut self, item: &str, options: &[(String, String)]) -> Result<Change, Trouble> {
        self.code.vary(item, options)
    }
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        self.code.plan(page, edits)
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        let sent = self.code.send(page, edits)?;
        self.offered(sent)
    }
    fn way_back(&mut self) -> Option<Crossing> {
        self.code.way_back()
    }
    fn cross(&mut self, way: &mut Crossing) -> Result<Vec<Sent>, Trouble> {
        let sent = self.code.cross(way)?;
        // The project did not take it: all is as it was.
        self.offered(sent).inspect_err(|_| self.code.turned(way))
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        Ok(if !live && self.waits()? { vec![self.change()] } else { vec![] })
    }
    fn publish(&mut self, _: &str, _: bool) -> Result<Change, Trouble> {
        let title = self.offer.title.clone();
        // Nothing is proposed any more when all is again as it was.
        if self.propose(&called(&title)).map_err(both)? {
            self.accept()?
        }
        self.taken = std::mem::take(&mut self.offer);
        self.save()?;
        Ok(Change { id: TAKEN.into(), title, live: true, ..Change::default() })
    }
    fn undo(&mut self, _: &str, _: bool) -> Result<Change, Trouble> {
        let lot = self.taken.clone();
        self.back(&lot.all)?;
        self.offer = Lot { title: lot.title.clone(), all: vec![] };
        self.taken = Lot::default();
        self.save()?;
        if self.propose(&format!("Undo: {}", called(&lot.title))).map_err(both)? {
            self.accept()?
        }
        self.offer = Lot::default();
        self.save()?;
        Ok(Change { id: TAKEN.into(), title: lot.title, ..Change::default() })
    }
    fn discard(&mut self, _: &str) -> Result<(), Trouble> {
        let all = self.offer.all.clone();
        self.back(&all)?;
        self.propose(&called(&self.offer.title.clone())).map_err(both)?;
        self.offer = Lot::default();
        self.save()
    }
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        self.code.upload(name, bytes, alt)
    }
}
