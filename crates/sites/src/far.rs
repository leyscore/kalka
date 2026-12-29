// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A project whose code is on a machine of its own, far from the window: what a browser has for want of a folder and of
//! Node.js. [`Far`] is the side of the window, a [`Platform`] as the others; [`Desk`] is the side of the machine, which
//! holds the real one. They speak in JSON, and what takes long is asked again until it is there.
use crate::model::*;
use crate::{Trouble, code::digest::xxh64};
use kalka_net::{Ask, Error, Net};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value as Json;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

/// Where the machine is asked: under a name no file of a site has.
pub const DO: &str = "/.kalka/do";
pub const JOB: &str = "/.kalka/job";
/// A file of the project, by its place in it.
pub const FILE: &str = "/.kalka/file";
/// Said in an answer after which what the machine has is worth keeping.
pub const KEEP: &str = "x-kalka-keep";
/// The most an answer weighs.
const MOST: usize = 64 << 20;
/// How much goes in one request, and comes in one answer. A larger file goes alone.
pub const LOAD: usize = 12 << 20;
/// How many pages, and how many ways back, a machine remembers.
const PAGES: usize = 24;
const WAYS: usize = 40;

/// The bytes of a picture, as letters.
pub(crate) mod packed {
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use serde::{Deserialize, Deserializer, Serializer, de::Error};
    pub fn serialize<S: Serializer>(b: &[u8], s: S) -> Result<S::Ok, S::Error> {
        s.serialize_str(&STANDARD.encode(b))
    }
    pub fn deserialize<'a, D: Deserializer<'a>>(d: D) -> Result<Vec<u8>, D::Error> {
        STANDARD.decode(String::deserialize(d)?).map_err(D::Error::custom)
    }
}

/// The project a machine is for.
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Start {
    /// `owner/name` at GitHub, and the branch when it is not the usual one.
    pub repo: String,
    pub branch: Option<String>,
    /// Another GitHub than the public one.
    pub api: Option<String>,
    /// Which part of the project is the site, when the person chose.
    pub place: String,
    pub token: String,
    /// It is of no other place: Kalka made it of a design, and [`put`] gave its files.
    #[serde(default)]
    pub made: bool,
}
/// Files of a project, by their place in it.
#[derive(Default, Serialize, Deserialize)]
pub struct Bundle(pub Vec<(String, Bytes)>);
#[derive(Serialize, Deserialize)]
pub struct Bytes(#[serde(with = "packed")] pub Vec<u8>);
/// What came of it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Started {
    Ready,
    /// It holds several sites: their places, and their names.
    Several(Vec<(String, String)>),
}
/// A page the machine has too, without all it is made of: its address, and the state each of its items was read in.
#[derive(Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct At {
    address: String,
    has: BTreeMap<String, String>,
    /// What was opened to read it, for a machine that is a new one: it was put to sleep, or it did not keep them.
    opened: Vec<Option<String>>,
}
#[derive(Serialize, Deserialize)]
pub enum Call {
    Start(Start),
    /// Files of a project that is made of a design, before it starts.
    Put(Bundle),
    /// The files of the project from this one on, and where to go on.
    Take(usize),
    Site,
    List(String, String, usize),
    Item(String),
    Open(Option<String>),
    Played(At),
    Add(At, String),
    Create(String, String),
    Vary(String, Vec<(String, String)>),
    Plan(At, Vec<Edit>),
    Send(At, Vec<Edit>),
    Cross(u64),
    Changes(bool),
    Publish(String, bool),
    Undo(String, bool),
    Discard(String),
    Upload(String, #[serde(with = "packed")] Vec<u8>, String),
}
impl Call {
    /// What the machine has is not the same after it.
    pub fn writes(&self) -> bool {
        matches!(self, Call::Start(_) | Call::Create(..) | Call::Vary(..) | Call::Send(..) | Call::Cross(_) | Call::Publish(..) | Call::Undo(..) | Call::Discard(_) | Call::Upload(..))
    }
}

/// A trouble, on its way.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum No {
    Over,
    NoShop,
    Said(String),
    Refused(String, String),
    Status(u16, String),
    Away(String),
    Late(String),
    Broken(String, String),
}
impl From<Trouble> for No {
    fn from(t: Trouble) -> No {
        match t {
            Trouble::Over => No::Over,
            Trouble::NoShop => No::NoShop,
            Trouble::Said(s) => No::Said(s),
            Trouble::Refused(c, w) => No::Refused(c, w),
            Trouble::Net(Error::Status(n, s)) => No::Status(n, s),
            Trouble::Net(Error::Away(h)) => No::Away(h),
            Trouble::Net(Error::Late(h)) => No::Late(h),
            Trouble::Net(e) => No::Broken(String::new(), e.to_string()),
        }
    }
}
impl From<No> for Trouble {
    fn from(n: No) -> Trouble {
        match n {
            No::Over => Trouble::Over,
            No::NoShop => Trouble::NoShop,
            No::Said(s) => Trouble::Said(s),
            No::Refused(c, w) => Trouble::Refused(c, w),
            No::Status(n, s) => Trouble::Net(Error::Status(n, s)),
            No::Away(h) => Trouble::Net(Error::Away(h)),
            No::Late(h) => Trouble::Net(Error::Late(h)),
            No::Broken(h, w) => Trouble::Net(Error::Broken(h, w)),
        }
    }
}
pub type Said = Result<Json, No>;
/// What the machine answers: the answer, or the work to ask for again.
#[derive(Serialize, Deserialize)]
pub enum Reply {
    Done(Said),
    Working(u64),
}

/// The same as [`Sent`], on its way.
#[derive(Serialize, Deserialize)]
struct One {
    item: String,
    title: String,
    done: Result<Option<Change>, No>,
    left: Vec<String>,
}
fn packed_up(all: Vec<Sent>) -> Vec<One> {
    all.into_iter().map(|s| One { item: s.item, title: s.title, done: s.done.map_err(No::from), left: s.left }).collect()
}
fn unpacked(all: Vec<One>) -> Vec<Sent> {
    all.into_iter().map(|s| Sent { item: s.item, title: s.title, done: s.done.map_err(Trouble::from), left: s.left }).collect()
}

fn held<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

// ---- the side of the window

/// A page that was opened: its address, the item that was asked, and all it is made of.
type Seen = (String, Option<String>, HashSet<String>);
#[derive(Default)]
struct Plans {
    known: HashMap<String, Planned>,
    asked: HashSet<String>,
    /// What was asked before the project changed is no answer any more.
    age: u64,
    /// The machine did not answer: it is left alone until then.
    until: Option<kalka_here::Instant>,
    missing: bool,
    /// Those of the same moment go together.
    queue: Vec<(String, At, Edit)>,
    gathers: bool,
}
pub struct Far {
    net: Net,
    /// `https://` and the name of the machine.
    door: String,
    how: Start,
    wake: Arc<dyn Fn() + Send + Sync>,
    plans: Arc<Mutex<Plans>>,
    seen: Vec<Seen>,
    back: Option<u64>,
}
/// The same as [`ask`], once the machine knows its project: one that slept knows nothing.
fn ask_awake<T: DeserializeOwned>(net: &Net, door: &str, how: &Start, call: &Call) -> Result<T, Trouble> {
    match ask(net, door, call) {
        Err(Trouble::Refused(c, _)) if c == "asleep" => {
            let _: Started = ask(net, door, &Call::Start(how.clone()))?;
            ask(net, door, call)
        }
        r => r,
    }
}
/// Asks a machine, and waits for the answer however long it takes to make.
fn ask<T: DeserializeOwned>(net: &Net, door: &str, call: &Call) -> Result<T, Trouble> {
    ask_raw(net, door, call).map_err(|e| match &e {
        // What is before the machine has no more time for it, or could not wake it.
        Trouble::Net(Error::Status(402, said)) if said.contains("hours") => Trouble::Refused("hours".into(), String::new()),
        Trouble::Net(Error::Status(502 | 503, _)) => Trouble::Refused("machine".into(), String::new()),
        _ => e,
    })
}
fn ask_raw<T: DeserializeOwned>(net: &Net, door: &str, call: &Call) -> Result<T, Trouble> {
    let wrong = |e: serde_json::Error| Trouble::Net(Error::Broken(String::new(), e.to_string()));
    let body = serde_json::to_vec(call).map_err(wrong)?;
    let mut a = net.send(Ask::post(format!("{door}{DO}")).body("application/json", body).stays())?.good()?;
    let mut lost = 0;
    loop {
        match serde_json::from_slice(&a.bytes(MOST)?).map_err(wrong)? {
            Reply::Done(said) => return serde_json::from_value(said?).map_err(wrong),
            Reply::Working(id) => {
                a = loop {
                    match net.send(Ask::get(format!("{door}{JOB}?{id}")).stays()).and_then(|a| a.good()) {
                        Ok(a) => break a,
                        // The work goes on there: a line that is cut is taken again.
                        Err(Error::Away(_) | Error::Late(_) | Error::Broken(..)) if lost < 5 => {
                            lost += 1;
                            kalka_here::thread::sleep(Duration::from_secs(lost))
                        }
                        Err(e) => return Err(e.into()),
                    }
                }
            }
        }
    }
}
/// Has the machine bring the project, and what it is made with: it can take minutes the first time.
pub fn start(net: &Net, door: &str, how: &Start) -> Result<Started, Trouble> {
    ask(net, door, &Call::Start(how.clone()))
}
/// Gives a machine a project that Kalka made. Several files go together, as many as a request holds.
pub fn put(net: &Net, door: &str, files: impl IntoIterator<Item = (String, Vec<u8>)>) -> Result<(), Trouble> {
    let (mut now, mut size) = (Bundle::default(), 0);
    for (name, bytes) in files {
        if size > 0 && size + bytes.len() > LOAD {
            ask::<()>(net, door, &Call::Put(std::mem::take(&mut now)))?;
            size = 0
        }
        size += bytes.len();
        now.0.push((name, Bytes(bytes)))
    }
    ask(net, door, &Call::Put(now))
}
/// All the files of a project, as they are there.
pub fn take(net: &Net, door: &str, how: &Start) -> Result<Vec<(String, Vec<u8>)>, Trouble> {
    let (mut all, mut from) = (vec![], Some(0));
    while let Some(n) = from {
        let (some, next): (Bundle, Option<usize>) = ask_awake(net, door, how, &Call::Take(n))?;
        all.extend(some.0.into_iter().map(|(name, b)| (name, b.0)));
        from = next
    }
    Ok(all)
}
impl Far {
    /// `wake` is called when an answer [`Platform::plan`] did not have is there.
    pub fn new(net: &Net, door: &str, how: Start, wake: Arc<dyn Fn() + Send + Sync>) -> Far {
        Far { net: net.clone(), door: door.into(), how, wake, plans: Arc::default(), seen: vec![], back: None }
    }
    fn ask<T: DeserializeOwned>(&self, call: Call) -> Result<T, Trouble> {
        let r = ask_awake(&self.net, &self.door, &self.how, &call);
        if call.writes() || matches!(call, Call::Open(_) | Call::Add(..)) {
            let mut p = held(&self.plans);
            // Those that are on their way are of before.
            *p = Plans { age: p.age + 1, ..Plans::default() }
        }
        r
    }
    fn saw(&mut self, item: Option<String>, p: &Page) {
        self.seen.retain(|s| s.0 != p.address);
        self.seen.push((p.address.clone(), item, p.parts.keys().cloned().collect()));
        if self.seen.len() > PAGES {
            self.seen.remove(0);
        }
    }
    fn at(&self, p: &Page) -> At {
        let has: BTreeMap<String, String> = p.parts.iter().map(|(id, part)| (id.clone(), part.version.clone())).collect();
        let (mut opened, mut lacks): (Vec<Option<String>>, HashSet<&String>) = (vec![], has.keys().collect());
        // Its own first, then those that have what it lacks.
        let (own, others): (Vec<&Seen>, Vec<&Seen>) = self.seen.iter().rev().partition(|s| s.0 == p.address);
        for s in own.into_iter().chain(others) {
            if s.0 == p.address || lacks.iter().any(|id| s.2.contains(*id)) {
                lacks.retain(|id| !s.2.contains(*id));
                opened.push(s.1.clone())
            }
        }
        At { address: p.address.clone(), has, opened }
    }
}
impl Platform for Far {
    fn site(&mut self) -> Result<Site, Trouble> {
        self.ask(Call::Site)
    }
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble> {
        self.ask(Call::List(list.into(), search.into(), page))
    }
    fn item(&mut self, id: &str) -> Result<Item, Trouble> {
        self.ask(Call::Item(id.into()))
    }
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble> {
        let page = self.ask(Call::Open(item.map(Into::into)))?;
        self.saw(item.map(Into::into), &page);
        Ok(page)
    }
    /// The machine looks at the page itself: what this side saw does not count.
    fn played(&mut self, page: &Page, _: &str) {
        let _: Result<(), _> = self.ask(Call::Played(self.at(page)));
    }
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble> {
        let new: Page = self.ask(Call::Add(self.at(page), item.into()))?;
        (page.parts, page.closed) = (new.parts, new.closed);
        Ok(())
    }
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble> {
        self.ask(Call::Create(list.into(), title.into()))
    }
    fn vary(&mut self, item: &str, options: &[(String, String)]) -> Result<Change, Trouble> {
        self.ask(Call::Vary(item.into(), options.to_vec()))
    }
    /// What is not known yet is asked, and said to be old until it comes: nothing can be sent before.
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned> {
        let at = self.at(page);
        let here = serde_json::to_string(&(&at.address, &at.has)).unwrap_or_default();
        let key = |e: &Edit| xxh64(format!("{here}{}", serde_json::to_string(e).unwrap_or_default()).as_bytes());
        let mut p = held(&self.plans);
        let mut out = vec![];
        p.missing = false;
        for e in edits {
            let k = key(e);
            out.push(p.known.get(&k).cloned().unwrap_or(Err(Cannot::Old)));
            if !p.known.contains_key(&k) {
                p.missing = true;
                if !p.asked.contains(&k) && p.until.is_none_or(|t| kalka_here::Instant::now() >= t) {
                    p.asked.insert(k.clone());
                    p.queue.push((k, at.clone(), e.clone()))
                }
            }
        }
        if !p.queue.is_empty() && !p.gathers {
            p.gathers = true;
            let (plans, wake, net, door, how) = (self.plans.clone(), self.wake.clone(), self.net.clone(), self.door.clone(), self.how.clone());
            drop(p);
            kalka_here::thread::spawn(move || {
                kalka_here::thread::sleep(Duration::from_millis(12));
                let (mut queue, age) = {
                    let mut p = held(&plans);
                    p.gathers = false;
                    (std::mem::take(&mut p.queue), p.age)
                };
                while let Some(at) = queue.first().map(|q| q.1.clone()) {
                    let (these, rest): (Vec<_>, Vec<_>) = queue.into_iter().partition(|q| q.1 == at);
                    queue = rest;
                    let (keys, edits): (Vec<String>, Vec<Edit>) = these.into_iter().map(|q| (q.0, q.2)).unzip();
                    let said: Result<Vec<Planned>, Trouble> = ask_awake(&net, &door, &how, &Call::Plan(at, edits));
                    let mut p = held(&plans);
                    if p.age != age {
                        break;
                    }
                    for k in &keys {
                        p.asked.remove(k);
                    }
                    match said {
                        Ok(all) => p.known.extend(keys.into_iter().zip(all)),
                        Err(_) => p.until = Some(kalka_here::Instant::now() + Duration::from_secs(3)),
                    }
                }
                wake()
            });
        }
        out
    }
    fn pending(&self) -> bool {
        held(&self.plans).missing
    }
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble> {
        self.back = None;
        let (sent, back): (Vec<One>, Option<u64>) = self.ask(Call::Send(self.at(page), edits.to_vec()))?;
        self.back = back;
        Ok(unpacked(sent))
    }
    fn way_back(&mut self) -> Option<Crossing> {
        self.back.take().map(|id| Crossing { far: Some(id), ..Crossing::default() })
    }
    fn cross(&mut self, way: &mut Crossing) -> Result<Vec<Sent>, Trouble> {
        let Some(id) = way.far else { return Err(Trouble::Refused("gone".into(), String::new())) };
        self.ask(Call::Cross(id)).map(unpacked)
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble> {
        self.ask(Call::Changes(live))
    }
    fn publish(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.ask(Call::Publish(change.into(), over))
    }
    fn undo(&mut self, change: &str, over: bool) -> Result<Change, Trouble> {
        self.ask(Call::Undo(change.into(), over))
    }
    fn discard(&mut self, change: &str) -> Result<(), Trouble> {
        self.ask(Call::Discard(change.into()))
    }
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble> {
        self.ask(Call::Upload(name.into(), bytes.to_vec(), alt.into()))
    }
}

// ---- the side of the machine

/// What runs the scripts of a page, given its address.
pub type Look = Box<dyn Fn(&str) -> Option<String> + Send>;
/// Holds the project, and answers for it.
pub struct Desk {
    platform: Box<dyn Platform>,
    look: Look,
    /// The pages as they were read last, the newest at the end.
    pages: Vec<Page>,
    ways: Vec<(u64, Crossing)>,
    last: u64,
}
impl Desk {
    pub fn new(platform: Box<dyn Platform>, look: Look) -> Desk {
        Desk { platform, look, pages: vec![], ways: vec![], last: 0 }
    }
    fn keep(&mut self, p: Page) {
        self.pages.retain(|o| o.address != p.address);
        self.pages.push(p);
        if self.pages.len() > PAGES {
            self.pages.remove(0);
        }
    }
    /// The page as the window has it: each item in the state it was read in there, from whichever page has it.
    fn page(&mut self, at: &At) -> Result<Page, Trouble> {
        let mut own = self.pages.iter().rev().find(|p| p.address == at.address).cloned();
        if own.is_none() {
            // The first is the page itself. Its address says the door of a server that is no more.
            for item in &at.opened {
                let p = self.platform.open(item.as_deref())?;
                self.keep(p.clone());
                let _ = own.get_or_insert(p);
            }
        }
        let Some(mut p) = own else { return Err(Trouble::Refused("version".into(), String::new())) };
        for (id, version) in &at.has {
            if let Some(o) = p.parts.get_mut(id) {
                // It moved since: that is for the project to see.
                o.version = version.clone()
            } else if let Some(o) = self.pages.iter().rev().find_map(|p| p.parts.get(id)) {
                p.parts.insert(id.clone(), Part { version: version.clone(), ..o.clone() });
            }
        }
        Ok(p)
    }
    /// The address of a page as its own tool serves it now.
    pub fn serves(&self) -> Option<&str> {
        self.pages.last().map(|p| p.read.as_str())
    }
    pub fn answer(&mut self, call: Call) -> Said {
        fn said<T: Serialize>(r: Result<T, Trouble>) -> Said {
            serde_json::to_value(r?).map_err(|e| No::Broken(String::new(), e.to_string()))
        }
        let p = &mut self.platform;
        match call {
            // It is there already.
            Call::Start(_) => said(Ok(Started::Ready)),
            // Those are for what holds the files.
            Call::Put(_) | Call::Take(_) => said::<()>(Err(Trouble::Refused("file".into(), String::new()))),
            Call::Site => said(p.site()),
            Call::List(list, search, page) => said(p.list(&list, &search, page)),
            Call::Item(id) => said(p.item(&id)),
            Call::Open(item) => {
                let page = p.open(item.as_deref())?;
                self.keep(page.clone());
                said(Ok(page))
            }
            Call::Played(at) => {
                let page = self.page(&at)?;
                if let Some(drawn) = (self.look)(&page.read) {
                    self.platform.played(&page, &drawn)
                }
                said(Ok(()))
            }
            Call::Add(at, item) => {
                let mut page = self.page(&at)?;
                self.platform.add(&mut page, &item)?;
                self.keep(page.clone());
                page.html = None;
                said(Ok(page))
            }
            Call::Create(list, title) => said(p.create(&list, &title)),
            Call::Vary(item, options) => said(p.vary(&item, &options)),
            Call::Plan(at, edits) => {
                let page = self.page(&at)?;
                said(Ok(self.platform.plan(&page, &edits)))
            }
            Call::Send(at, edits) => {
                let page = self.page(&at)?;
                let sent = packed_up(self.platform.send(&page, &edits)?);
                let back = self.platform.way_back().map(|w| {
                    self.last += 1;
                    self.ways.push((self.last, w));
                    if self.ways.len() > WAYS {
                        self.ways.remove(0);
                    }
                    self.last
                });
                said(Ok((sent, back)))
            }
            Call::Cross(id) => match self.ways.iter_mut().find(|w| w.0 == id) {
                Some(w) => said(p.cross(&mut w.1).map(packed_up)),
                None => said::<()>(Err(Trouble::Refused("gone".into(), String::new()))),
            },
            Call::Changes(live) => said(p.changes(live)),
            Call::Publish(id, over) => said(p.publish(&id, over)),
            Call::Undo(id, over) => said(p.undo(&id, over)),
            Call::Discard(id) => said(p.discard(&id)),
            Call::Upload(name, bytes, alt) => said(p.upload(&name, &bytes, &alt)),
        }
    }
}
