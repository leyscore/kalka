// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Skills called in the chat with a slash: the list over the field, and what an agent is told of the ones a
//! message names. Those of a project are files of its folder, read here off the window's thread.
use super::chat;
use crate::files::Files;
use crate::{Kalka, Panel, Tab, t};
use kalka_prefs::{OURS, Skill, slug};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Field, Float, Icon, Key, Mods, On, Ui, bx, title, txt};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Receiver, TryRecvError};
use std::sync::{Arc, Weak};

/// Where a document's folder has its own, one file each.
const FOLDER: &str = "instructions/skills";
/// How many are listed at once, and how much of a file is told.
const ROWS: usize = 10;
const LONGEST: usize = 24_000;
/// How many are read in one place of the computer.
const MOST: usize = 200;

/// Those of a project, each with its file.
type Theirs = Vec<(Skill, String)>;
/// Those of the project, and those the person gave to the agents of this computer.
type Found = (Theirs, Vec<Skill>);

#[derive(Default)]
pub(super) struct State {
    /// Those of the document that was looked at last.
    theirs: Option<(Weak<Files>, Theirs)>,
    /// Those of this computer's agents, when the settings let them in.
    computer: Vec<Skill>,
    /// The folder of the person, elsewhere in tests.
    pub home: Option<PathBuf>,
    reading: Option<(Weak<Files>, Receiver<Found>)>,
    /// They are on screen: files are read again when they come back.
    shown: bool,
    /// The line of the list that Enter takes.
    at: usize,
    /// The person closed the list while they write this word.
    shut: bool,
    /// The name of one to begin, in the panel Project.
    name: String,
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// Up or down the list.
    Step(isize),
    Take(String),
    Shut,
    /// Shows the file of one of the project.
    Open(String),
    /// The name of a new one, as it is typed.
    Name(String),
    New,
    /// Saves the document as a folder, which can have some.
    Folder,
}
fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Chat(chat::Msg::Skill(m))
}

/// The word being written, when it begins with a slash: only the end of the text is known here.
fn begun(typing: &str) -> Option<&str> {
    let last = typing.rsplit(char::is_whitespace).next()?;
    last.strip_prefix('/').filter(|w| !w.contains('/'))
}
/// Those a message names, each with those it relies on, in the order to read them.
fn called<'a>(words: &str, all: &'a [Skill]) -> (Vec<&'a Skill>, Vec<&'a Skill>) {
    let find = |n: &str| all.iter().find(|s| s.name == n);
    let mut named: Vec<&Skill> = vec![];
    for w in words.split_whitespace().filter_map(|w| w.strip_prefix('/')) {
        let w = w.trim_end_matches(|c: char| c.is_ascii_punctuation()).to_lowercase();
        named.extend(find(&w).filter(|s| named.iter().all(|n| n.name != s.name)))
    }
    let mut under: Vec<&Skill> = vec![];
    let mut next = named.clone();
    while let Some(s) = next.pop() {
        for u in s.uses.iter().filter_map(|u| find(u)) {
            if named.iter().chain(&under).all(|n| n.name != u.name) {
                under.push(u);
                next.push(u)
            }
        }
    }
    (named, under)
}
/// What an agent is told of the skills a message names. `known` are those it has already, as it was told them.
pub(super) fn told(words: &str, all: &[Skill], known: &mut Vec<Skill>) -> String {
    let (named, under) = called(words, all);
    if named.is_empty() {
        return String::new();
    }
    let names: Vec<String> = named.iter().map(|s| format!("/{}", s.name)).collect();
    let mut out = format!("\n\nThe person calls {}: ways of working to follow for this message.", names.join(" and "));
    for s in named.into_iter().chain(under) {
        if known.contains(s) {
            out.push_str(&format!("\n/{} is as you were told before.", s.name));
            continue;
        }
        out.push_str(&format!("\n<skill name=\"{}\">\n{}\n</skill>", s.name, s.text));
        known.retain(|k| k.name != s.name);
        known.push(s.clone())
    }
    out
}

/// What a file of the project's folder says. Its name is the skill's.
fn read(files: &Files) -> Theirs {
    let one = |n: String| {
        let name = n.strip_suffix(".md").or(n.strip_suffix(".txt")).filter(|n| !n.eq_ignore_ascii_case("readme"))?;
        let file = format!("{FOLDER}/{n}");
        let text = String::from_utf8_lossy(&files.read(&file)?).trim_start_matches('\u{feff}').chars().take(LONGEST).collect::<String>();
        let s = Skill::read(&slug(name), &text);
        (!s.name.is_empty() && !s.text.is_empty()).then_some((s, file))
    };
    files.names_in(FOLDER).into_iter().filter_map(one).collect()
}
/// Those the person gave to Claude Code and Codex: a folder each, with what it says in `SKILL.md`.
fn of_computer(home: &Path) -> Vec<Skill> {
    let mut all: Vec<Skill> = vec![];
    for place in [".claude/skills", ".agents/skills", ".codex/skills"] {
        let mut at: Vec<PathBuf> = kalka_here::fs::read_dir(home.join(place)).into_iter().flatten().flatten().map(|e| e.path()).collect();
        at.sort();
        for p in at.into_iter().take(MOST) {
            let Ok(f) = kalka_here::fs::File::open(p.join("SKILL.md")) else { continue };
            let mut b = vec![];
            if f.take(LONGEST as u64).read_to_end(&mut b).is_err() {
                continue;
            }
            let name = slug(&p.file_name().unwrap_or_default().to_string_lossy());
            let s = Skill { text: String::from_utf8_lossy(&b).trim().into(), uses: vec![], name };
            if !s.name.is_empty() && !s.text.is_empty() && all.iter().all(|o| o.name != s.name) {
                all.push(s)
            }
        }
    }
    all
}
/// Reads those of the document on screen when they are about to be shown.
pub(super) fn follow(k: &mut Kalka) {
    let Some(tab) = k.tabs.get(k.tab) else { return };
    let files = tab.files.clone();
    let typing = k.agents.chat_of(tab).is_some_and(|c| begun(&c.typing).is_some());
    let wanted = k.panel == Some(Panel::Project) || k.panel == Some(Panel::Agent) && typing;
    let is_new = |w: &Weak<Files>| !std::ptr::eq(w.as_ptr(), Arc::as_ptr(&files));
    let s = &k.agents.skills;
    let elsewhere = s.reading.as_ref().map_or_else(|| s.theirs.as_ref().is_none_or(|t| is_new(&t.0)), |r| is_new(&r.0));
    if wanted && (!s.shown || elsewhere) {
        let of = files.clone();
        let home = k.own.prefs.computer_skills.then(|| k.agents.skills.home.clone().or_else(std::env::home_dir)).flatten();
        let told = k.apart(move || (read(&of), home.map(|h| of_computer(&h)).unwrap_or_default()));
        k.agents.skills.reading = Some((Arc::downgrade(&files), told))
    }
    let s = &mut k.agents.skills;
    s.shown = wanted;
    if let Some((of, r)) = &s.reading {
        match r.try_recv() {
            Ok((theirs, computer)) => (s.theirs, s.computer, s.reading) = (Some((of.clone(), theirs)), computer, None),
            Err(TryRecvError::Disconnected) => s.reading = None,
            Err(TryRecvError::Empty) => {}
        }
    }
}
fn theirs<'a>(k: &'a Kalka, tab: &Tab) -> &'a [(Skill, String)] {
    k.agents.skills.theirs.as_ref().filter(|t| std::ptr::eq(t.0.as_ptr(), Arc::as_ptr(&tab.files))).map_or(&[], |t| &t.1)
}
/// All that can be called in a document. The project's come first, and take the place of others of
/// the same name.
pub(super) fn all(k: &Kalka, tab: &Tab) -> Vec<Skill> {
    let own = theirs(k, tab);
    let mut all: Vec<Skill> = own.iter().map(|o| o.0.clone()).collect();
    let more = if k.own.prefs.computer_skills { k.agents.skills.computer.as_slice() } else { &[] };
    for s in k.own.prefs.skills().iter().chain(more) {
        if all.iter().all(|o| o.name != s.name) {
            all.push(s.clone())
        }
    }
    all
}
/// The first words a skill says of itself.
fn gist(s: &Skill) -> &str {
    // Between two rules at its top, a file may say what it is for.
    let about = s.text.strip_prefix("---").and_then(|r| r.split_once("\n---")).and_then(|(head, _)| head.lines().find_map(|l| l.strip_prefix("description:")));
    about.or_else(|| s.text.lines().find(|l| !l.trim_start_matches(['#', '-']).trim().is_empty())).unwrap_or("").trim_start_matches('#').trim().trim_matches('"')
}

/// The list over the field: what goes with the word being written.
pub(super) struct Offer {
    /// Their names, and a few words on each.
    all: Vec<(String, String)>,
    at: usize,
    /// Enter sends: the word is whole.
    whole: bool,
}
pub(super) fn offer(k: &Kalka, typing: &str) -> Option<Offer> {
    let w = begun(typing).filter(|_| !k.agents.skills.shut)?.to_lowercase();
    let mut all = all(k, k.now());
    all.retain(|s| s.name.contains(&w));
    // Those that begin as it is written come first, and Kalka's last.
    all.sort_by_key(|s| (!s.name.starts_with(&w), OURS.iter().any(|o| o.name == s.name)));
    let at = k.agents.skills.at.min(all.len().checked_sub(1)?);
    let own = theirs(k, k.now());
    let about = |s: &Skill| {
        let ours = OURS.iter().find(|o| o.name == s.name && k.own.prefs.own_skills.iter().all(|x| x.name != s.name) && own.iter().all(|x| x.0.name != s.name));
        ours.map_or_else(|| gist(s).to_string(), |o| t(o.about).to_string())
    };
    Some(Offer { whole: all[at].name == w, all: all.iter().map(|s| (s.name.clone(), about(s))).collect(), at })
}
impl Offer {
    /// The keys of the field while it is there. `enter` is what Enter does without it.
    pub fn keys<'u, 'a>(&self, f: On<'u, 'a, crate::Msg>, enter: crate::Msg) -> On<'u, 'a, crate::Msg> {
        use kalka_ui::{Key, Mods};
        let take = msg(Msg::Take(self.all[self.at].0.clone()));
        let f = f.on_key(Key::Up, Mods::NONE, msg(Msg::Step(-1))).on_key(Key::Down, Mods::NONE, msg(Msg::Step(1))).on_key(Key::Esc, Mods::NONE, msg(Msg::Shut)).on_key(Key::Tab, Mods::NONE, take.clone());
        f.on_key(Key::Enter, Mods::NONE, if self.whole { enter } else { take })
    }
    pub fn view(&self, ui: &mut Ui<'_, crate::Msg>) {
        let first = (self.at + 1).saturating_sub(ROWS);
        let sheet = kalka_ui::sheet().w(282.0).pad(5.0).float(Float::Above(6.0));
        ui.col("skills", sheet, |ui| {
            for (i, (name, about)) in self.all.iter().enumerate().skip(first).take(ROWS) {
                let lit = i == self.at;
                ui.row(("skill", name.as_str()), bx().fill_w().h(28.0).mid().gap(10.0).pad_xy(10.0, 0.0).round(6.0).bg(if lit { FIELD_HOVER } else { kalka_ui::Ink::CLEAR }).hover(FIELD_HOVER), |ui| {
                    ui.text(format!("/{name}"), txt(13.0));
                    ui.text(about.clone(), txt(12.0).color(INK_FAINT).fill());
                })
                .on_click(msg(Msg::Take(name.clone())));
            }
        })
        .on_outside(msg(Msg::Shut));
    }
}

/// Each letter typed.
pub(super) fn typed(k: &mut Kalka, typing: &str) {
    let s = &mut k.agents.skills;
    s.at = 0;
    s.shut &= begun(typing).is_some()
}
pub(super) fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    if crate::cloud::no_agents() {
        return;
    }
    let Some(tab) = k.tabs.get(k.tab) else { return };
    match m {
        Msg::Step(by) => {
            let Some(o) = k.agents.chat_of(tab).and_then(|c| offer(k, &c.typing)) else { return };
            k.agents.skills.at = (o.at as isize + by).rem_euclid(o.all.len() as isize) as usize
        }
        Msg::Take(name) => {
            let Some(chat) = k.agents.chat_of(tab).map(|c| c.number) else { return };
            k.agents.skills.at = 0;
            k.agents.hear(chat, true, |s| {
                if let Some(w) = begun(s) {
                    s.truncate(s.len() - w.len());
                    s.push_str(&name);
                    s.push(' ')
                }
            })
        }
        Msg::Shut => k.agents.skills.shut = true,
        Msg::Open(file) => {
            k.panel = Some(Panel::Folder);
            crate::folder::update(k, crate::folder::Msg::Open(file), cx)
        }
        Msg::Name(s) => k.agents.skills.name = s,
        Msg::New => {
            let words = std::mem::take(&mut k.agents.skills.name);
            let name = slug(&words);
            if name.is_empty() {
                return;
            }
            // One that has this name is shown.
            let there = theirs(k, k.now()).iter().find(|o| o.0.name == name).map(|o| o.1.clone());
            k.panel = Some(Panel::Folder);
            let m = match there {
                Some(file) => crate::folder::Msg::Open(file),
                None => crate::folder::Msg::New(format!("{FOLDER}/{name}.md"), format!("# {}\n\n", words.trim())),
            };
            crate::folder::update(k, m, cx)
        }
        Msg::Folder => crate::folder::update(k, crate::folder::Msg::SaveAsFolder, cx),
    }
}

/// Those of the project, in its panel.
pub(super) fn section(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    let own = theirs(k, k.now());
    ui.col("skills", bx().fill_w().gap(4.0), |ui| {
        ui.row("head", bx().fill_w().h(24.0).mid().gap(6.0), |ui| {
            ui.text(t("Skills"), title());
            if !own.is_empty() {
                ui.text(own.len().to_string(), txt(12.0).color(INK_FAINT));
            }
        });
        for (s, file) in own {
            ui.row(("skill", file.as_str()), bx().fill_w().h(29.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).hover(HOVER), |ui| {
                ui.icon(Icon::Wand, 14.0, INK_FAINT);
                ui.text(format!("/{}", s.name), txt(13.0));
                ui.text(gist(s).to_string(), txt(12.0).color(INK_FAINT).fill());
            })
            .on_click(msg(Msg::Open(file.clone())));
        }
        if k.now().files.place().is_some_and(|p| p.takes_notes()) {
            ui.row("more", bx().fill_w().h(30.0).mid().gap(8.0).pad_xy(10.0, 0.0).round(6.0).hover(FIELD), |ui| {
                ui.icon(Icon::Plus, 12.0, INK_FAINT);
                ui.field("f", &k.agents.skills.name, Field::new(txt(13.0)).hint(t("Name a skill to write")).at(bx().fill())).on_text(|s| msg(Msg::Name(s))).on_key(Key::Enter, Mods::NONE, msg(Msg::New));
            });
        } else {
            ui.text(t("The skills of a project are files of its folder."), txt(13.0).line(19.0).color(INK_MUTED).wrap().fill());
            ui.row("save", bx().pads(0.0, 6.0, 0.0, 0.0), |ui| drop(ui.text_button("folder", t("Save as folder…"), false, msg(Msg::Folder))));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn skills() -> Vec<Skill> {
        [("polish", "Go over it.", vec!["slop"]), ("slop", "Avoid it.", vec!["polish"]), ("copy", "Write.", vec![])].map(|(n, t, u)| Skill { name: n.into(), text: t.into(), uses: u.into_iter().map(String::from).collect() }).into()
    }

    #[test]
    fn a_slash_calls_what_it_names_and_what_that_needs() {
        let all = skills();
        let mut known = vec![];
        let one = told("/polish, then go", &all, &mut known);
        assert!(one.contains("calls /polish:") && one.contains("Go over it.") && one.contains("Avoid it.") && !one.contains("Write."), "{one}");
        // Told once, unless it changed.
        let two = told("Now /Copy and /polish", &all, &mut known);
        assert!(two.contains("/copy and /polish") && two.contains("Write.") && !two.contains("Go over it."), "{two}");
        let mut new = skills();
        new[0].text = "Slowly.".into();
        assert!(told("/polish", &new, &mut known).contains("Slowly."));
        for no in ["polish", "a/polish", "/usr/polish", "/unknown", ""] {
            assert_eq!(told(no, &all, &mut known), "", "{no}")
        }
    }

    #[test]
    fn a_word_that_begins_with_a_slash_opens_the_list() {
        assert_eq!((begun("/"), begun("Do it with /pol"), begun("a\n/x")), (Some(""), Some("pol"), Some("x")));
        assert_eq!((begun(""), begun("/polish "), begun("1/2"), begun("/usr/bin")), (None, None, None, None));
    }
}
