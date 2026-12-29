// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The conversations begun before, of every document, where a new one starts: a click goes on with one.
use super::chat::{Chat, Msg};
use super::crew;
use crate::{Kalka, Panel, t, when};
use kalka_ui::theme::*;
use kalka_ui::{Enter, Ink, On, Ui, bx, txt};
use serde_json::Value;
use std::hash::Hash;
use std::path::{Path, PathBuf};
use std::sync::mpsc::Receiver;

/// Of the documents worked on last: their files are read once, and most people go on with a recent one.
const MOST_FILES: usize = 24;
/// Together they are read no further than this.
const MOST_BYTES: u64 = 64 << 20;
const MOST: usize = 40;
/// Before the person asks for the others.
const FIRST: usize = 4;

/// A conversation, without what was said in it.
#[derive(Clone, Debug, PartialEq)]
struct Past {
    path: PathBuf,
    id: u64,
    title: String,
    at: i64,
}

#[derive(Default)]
pub(super) struct State {
    all: Vec<Past>,
    reading: Option<Receiver<Vec<Past>>>,
    is_read: bool,
    /// Documents whose conversations were written since: what the disk said of them may be older.
    told: Vec<PathBuf>,
    /// One to show once its document is open.
    wanted: Option<(PathBuf, u64)>,
    /// The person wants to see more than the first ones.
    open: bool,
}

/// The name a conversation keeps from one run to the next. Those written before they had one take it from
/// their first words.
pub(super) fn id_of(v: &Value) -> u64 {
    v["id"].as_u64().unwrap_or_else(|| {
        let first = v["turns"][0]["asked"].as_str().unwrap_or("");
        first.bytes().fold(0xcbf2_9ce4_8422_2325, |h: u64, b| (h ^ b as u64).wrapping_mul(0x0100_0000_01b3))
    })
}
/// The person's own talks: neither a review nor what an automatic agent did by itself.
fn counts(c: &Chat) -> bool {
    c.auto.is_none() && c.who < crew::REVIEWER && !c.title().is_empty()
}

fn read(folder: &Path) -> Vec<Past> {
    let seconds = |m: &kalka_here::fs::Metadata| m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_secs() as i64);
    let mut files: Vec<(i64, u64, PathBuf)> = kalka_here::fs::read_dir(folder).into_iter().flatten().flatten().filter(|e| e.path().extension().is_some_and(|x| x == "json")).filter_map(|e| e.metadata().ok().map(|m| (seconds(&m), m.len(), e.path()))).collect();
    files.sort_by_key(|f| std::cmp::Reverse(f.0));
    let (mut all, mut left) = (vec![], MOST_BYTES);
    for (at, long, file) in files.into_iter().take(MOST_FILES) {
        let Some(l) = left.checked_sub(long) else { continue };
        left = l;
        let v: Value = kalka_here::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
        let path = PathBuf::from(v["path"].as_str().unwrap_or(""));
        // A document that was moved or deleted could not be opened.
        if !path.is_absolute() || !kalka_here::exists(&path) {
            continue;
        }
        for c in v["chats"].as_array().into_iter().flatten() {
            let who = c["who"].as_u64().unwrap_or(0);
            let title = Some(c["name"].as_str().unwrap_or("")).filter(|n| !n.is_empty()).or(c["turns"][0]["asked"].as_str()).and_then(|t| t.lines().next()).unwrap_or("");
            if title.is_empty() || c["auto"].is_object() || who >= crew::REVIEWER as u64 {
                continue;
            }
            all.push(Past { path: path.clone(), id: id_of(c), title: title.into(), at: c["at"].as_i64().filter(|a| *a > 0).unwrap_or(at) })
        }
    }
    all
}

/// Reads them the first time the panel is there.
pub(super) fn follow(k: &mut Kalka) {
    let s = &k.agents.past;
    if !s.is_read && s.reading.is_none() && k.panel == Some(Panel::Agent) && !k.waits_for_former() && !k.agents.home.as_os_str().is_empty() {
        let folder = k.agents.home.join("chats");
        k.agents.past.reading = Some(k.apart(move || read(&folder)))
    }
    let s = &mut k.agents.past;
    if let Some(got) = s.reading.as_ref().and_then(|r| r.try_recv().ok()) {
        (s.reading, s.is_read) = (None, true);
        let told = std::mem::take(&mut s.told);
        s.all.extend(got.into_iter().filter(|p| !told.contains(&p.path)))
    }
}
impl State {
    /// They are read anew.
    pub(super) fn forget(&mut self) {
        (self.all, self.told, self.reading, self.is_read) = (vec![], vec![], None, false)
    }
}
impl super::State {
    /// The conversations of a document as they are now.
    pub(super) fn tell_past(&mut self, path: &Path, files: &std::sync::Weak<crate::files::Files>) {
        let s = &mut self.past;
        s.all.retain(|p| p.path != path);
        if !s.is_read {
            s.told.push(path.into())
        }
        s.all.extend(self.chats.iter().filter(|c| c.is_in(files) && counts(c)).map(|c| Past { path: path.into(), id: c.id, title: c.title().into(), at: c.at }))
    }
    /// A document's conversations were read: the one the person clicked on comes on screen.
    pub(super) fn show_wanted(&mut self, path: &Path, files: &std::sync::Weak<crate::files::Files>) {
        if let Some((_, id)) = self.past.wanted.take_if(|w| w.0 == path)
            && let Some(n) = self.chats.iter().find(|c| c.is_in(files) && c.id == id).map(|c| c.number)
        {
            self.look(n)
        }
    }
}

/// The first ones, or all of them.
pub(super) fn show_all(k: &mut Kalka, yes: bool) {
    k.agents.past.open = yes
}
/// Goes on with one of them, in its document.
pub(super) fn resume(k: &mut Kalka, id: u64) {
    k.agents.past.open = false;
    k.agents.asked += 1;
    if let Some(c) = k.agents.chats.iter().find(|c| c.id == id)
        && let Some(i) = k.tabs.iter().position(|t| c.is_of(t))
    {
        let n = c.number;
        if i != k.tab {
            k.show_tab(i)
        }
        return k.agents.look(n);
    }
    let Some(path) = k.agents.past.all.iter().find(|p| p.id == id).map(|p| p.path.clone()) else { return };
    k.agents.past.wanted = Some((path.clone(), id));
    k.open(&path)
}

/// A line of the list.
struct Row<'a> {
    id: u64,
    title: &'a str,
    /// The name of its document, when it is another one than that on screen.
    of: Option<String>,
    at: i64,
    busy: bool,
}
/// Those of the document on screen, then the others, the last ones first. Those of open documents are as they
/// are now, the others as they were written.
fn rows(k: &Kalka) -> Vec<Row<'_>> {
    let name = |p: &Path| p.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let here = k.tabs.get(k.tab).and_then(|t| t.path.as_deref());
    let live = k.tabs.iter().enumerate().flat_map(|(i, t)| k.agents.chats_of(t).filter(|c| counts(c)).map(move |c| Row { id: c.id, title: c.title(), of: (i != k.tab).then(|| t.name()), at: c.at, busy: c.is_busy() }));
    let mut all: Vec<Row> = live.collect();
    let closed = k.agents.past.all.iter().filter(|p| !k.agents.chats.iter().any(|c| c.id == p.id));
    all.extend(closed.map(|p| Row { id: p.id, title: &p.title, of: (here != Some(&p.path)).then(|| name(&p.path)), at: p.at, busy: false }));
    all.sort_by_key(|r| (r.of.is_some(), std::cmp::Reverse(r.at)));
    all.truncate(MOST);
    all
}
/// A line of what there is to begin with: a little wider than its words, which stay under those of the title.
pub(super) fn line<'u, 'a>(ui: &'u mut Ui<'a, crate::Msg>, key: impl Hash, i: usize, body: impl FnOnce(&mut Ui<'a, crate::Msg>)) -> On<'u, 'a, crate::Msg> {
    ui.row(key, bx().fill_w().h(32.0).mid().gap(12.0).pad_xy(10.0, 0.0).round(8.0).hover(FIELD).enter(Enter::From(0.0, 6.0, 0.03 * i.min(8) as f32)), body)
}
/// Says whether there was one to show.
pub(super) fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) -> bool {
    let (all, open) = (rows(k), k.agents.past.open);
    if all.is_empty() {
        return false;
    }
    let more = all.len() > FIRST;
    let head = ui.row("recent", bx().h(28.0).mid().gap(4.0).pad_xy(10.0, 0.0).round(8.0).hover(if more { FIELD } else { Ink::CLEAR }), |ui| {
        ui.text(t("Recently"), txt(12.0).color(INK_FAINT));
        if more {
            ui.fold_mark(open, 12.0, INK_FAINT);
        }
    });
    if more {
        head.on_click(crate::Msg::Chat(Msg::Pasts(!open)));
    }
    for (i, r) in all.iter().take(if open { MOST } else { FIRST }).enumerate() {
        // Those that come when the list opens do not wait for the first ones.
        line(ui, ("past", r.id), if open { i.saturating_sub(FIRST) } else { i }, |ui| {
            ui.text(r.title, txt(13.0).fill());
            if r.busy {
                ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(ACCENT));
            }
            // One written by an older version does not know when it was.
            let aside = match &r.of {
                Some(of) => of.chars().take(16).collect(),
                None if r.at > 0 => when::ago(r.at),
                None => String::new(),
            };
            ui.text(aside, txt(12.0).color(INK_FAINT));
        })
        .on_click(crate::Msg::Chat(Msg::Resume(r.id)));
    }
    true
}
impl Kalka {
    pub(super) fn sees_all_past(&self) -> bool {
        self.agents.past.open
    }
}

#[test]
fn the_disk_gives_those_that_can_be_gone_on_with() {
    let home = std::env::temp_dir().join(format!("kalka-past-{}", kalka_here::run_number()));
    kalka_here::fs::create_dir_all(&home).unwrap();
    let doc = home.join("Bakery.kalka");
    kalka_here::fs::write(&doc, "").unwrap();
    let chat = |asked: &str| serde_json::json!({ "turns": [{ "asked": asked }], "at": 7 });
    let mut review = chat("Check it");
    review["who"] = crew::REVIEWER.into();
    let mut named = chat("Make a page\nwith bread");
    (named["name"], named["id"]) = ("Bread page".into(), 5.into());
    kalka_here::fs::write(home.join("a.json"), serde_json::json!({ "path": doc, "chats": [chat("Two\nlines"), review, named, chat("")] }).to_string()).unwrap();
    kalka_here::fs::write(home.join("b.json"), serde_json::json!({ "path": home.join("gone.kalka"), "chats": [chat("Lost")] }).to_string()).unwrap();
    kalka_here::fs::write(home.join("c.json"), "not ours").unwrap();
    let got = read(&home);
    kalka_here::fs::remove_dir_all(&home).unwrap();
    assert_eq!(got.iter().map(|p| (p.title.as_str(), p.at)).collect::<Vec<_>>(), [("Two", 7), ("Bread page", 7)]);
    // The same one again when its document is read, though it was written without a name.
    assert_eq!((got[0].id, got[1].id), (id_of(&chat("Two\nlines")), 5))
}
