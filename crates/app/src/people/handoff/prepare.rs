// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What developers get of a page: how it is made, and each screen as HTML, in a folder beside the design
//! or as an archive, or as a pull request when the design is in Git.
use crate::bell::Tone;
use super::plan::{Plan, To};
use super::{Aside, Msg, msg};
use crate::export::{Told, excerpt, took};
use crate::words::{say, told};
use crate::{Kalka, t};
use kalka_export::{Excerpt, File, Options, Studio, export, safe_name};
use kalka_doc::Cursor;
use kalka_ui::theme::*;
use kalka_versions::{Git, Offer, pull_request};
use kalka_ui::{Bx, Enter, Icon, On, Press, Sign, Ui, bx, title, txt};
use std::io;
use std::path::{Path, PathBuf};

#[derive(Default)]
pub struct State {
    plan: Option<Plan>,
    /// The page it is of, and how far the document was then.
    of: Option<(usize, Cursor)>,
    zipping: Told<Result<File, String>>,
    writing: Told<Result<(), String>>,
    /// Git, and where this design is published: `""` when nowhere.
    looking: Told<Option<(Git, String)>>,
    repo: Option<(Git, String)>,
    offering: Told<Result<Offer, String>>,
    offer: Option<Offer>,
    sending: Told<Result<(), String>>,
    /// The offer on its way, then the branch it became.
    sent: Option<Offer>,
}
impl State {
    fn is_busy(&self) -> bool {
        self.zipping.is_some() || self.writing.is_some() || self.offering.is_some() || self.sending.is_some()
    }
}
const FOLDER: &str = "handoff";

/// The page and its screens, by their paths in the folder.
fn files(part: &Excerpt, load: kalka_canvas::Load, page: String, names: &[String]) -> Result<Vec<File>, String> {
    let (mut d, roots) = part.open();
    let ids: Vec<_> = roots.iter().map(|r| r.id).collect();
    let studio = Studio::new(&d, load.clone());
    studio.cut(&mut d, &ids);
    let roots = studio.roots(&d, &ids);
    let mut out = vec![File { path: "README.md".into(), bytes: page.into_bytes() }];
    for (r, name) in roots.iter().zip(names) {
        let o = Options { name: name.clone(), ..Options::default() };
        let made = export(&d, &[*r], &|f| kalka_canvas::whole(&load, f), &o).map_err(|e| t(e.0).to_string())?;
        out.extend(made.into_iter().map(|f| File { path: format!("screens/{}", f.path), ..f }))
    }
    Ok(out)
}
fn zip(files: &[File], name: &str) -> io::Result<File> {
    let mut z = kalka_files::Writer::new(vec![]);
    for f in files {
        z.add(&format!("{FOLDER}/{}", f.path), &f.bytes)?
    }
    Ok(File { path: format!("{name}-handoff.zip"), bytes: z.end()?.0 })
}
/// Writes them in the document's folder. That may come from a stranger: a link in it could lead anywhere,
/// and none is followed.
fn write(root: &Path, files: &[File]) -> io::Result<()> {
    for f in files {
        let mut at = root.join(FOLDER);
        let parts: Vec<&str> = f.path.split('/').collect();
        for (i, p) in parts.iter().enumerate() {
            if at.is_symlink() {
                return Err(io::Error::other(at.display().to_string()));
            }
            kalka_here::fs::create_dir_all(&at)?;
            at.push(p);
            if i + 1 == parts.len() {
                if at.is_symlink() {
                    return Err(io::Error::other(at.display().to_string()));
                }
                kalka_here::fs::write(&at, &f.bytes)?
            }
        }
    }
    Ok(())
}

/// The folder of the document, when it is one.
fn beside(k: &Kalka) -> Option<PathBuf> {
    k.now().files.place().filter(|f| !f.is_nowhere() && kalka_here::is_dir(&f.path)).map(|f| f.path)
}

impl Kalka {
    pub(crate) fn prepare(&mut self) {
        // One of another document is not to be sent any more.
        if self.people.hand.pack.offer.is_some() {
            self.withdraw_offer()
        }
        self.plan();
        self.open_beside(Aside::Prepare);
        let looking = beside(self).map(|root| {
            self.apart(move || {
                let git = kalka_sys::programs::find("git")?;
                let git = Git::new(&git, &root);
                let remote = git.read().ok()??.remote;
                Some((git, remote))
            })
        });
        let s = &mut self.people.hand.pack;
        (s.looking, s.repo, s.offering, s.offer) = (looking, None, None, None);
        if s.sending.is_none() {
            s.sent = None
        }
    }
    fn plan(&mut self) {
        let (tab, d) = (self.now(), &self.now().edit.doc);
        let size = |id| tab.canvas.as_ref().and_then(|c| c.rect_of(d, id)).map_or((0.0, 0.0), |r| (r.w, r.h));
        let made = (Plan::of(d, tab.edit.page, tab.name(), size), (tab.edit.page, d.cursor()));
        let s = &mut self.people.hand.pack;
        (s.plan, s.of) = (Some(made.0), Some(made.1))
    }
    /// The panel stays open while the design changes: it is read again after each step.
    pub(in crate::people) fn follow_plan(&mut self) {
        if self.aside() != Some(Aside::Prepare) || self.panel != Some(crate::Panel::Code) {
            return;
        }
        let tab = self.now();
        let now = Some((tab.edit.page, tab.edit.doc.cursor()));
        if now != self.people.hand.pack.of && !tab.edit.doc.is_editing() && tab.canvas.as_ref().is_some_and(|c| !c.is_busy()) {
            self.plan()
        }
        // The canvas lays a new screen out after the step that made it.
        let tab = &self.tabs[self.tab];
        for s in self.people.hand.pack.plan.iter_mut().flat_map(|p| &mut p.screens) {
            if let Some(r) = tab.canvas.as_ref().and_then(|c| c.rect_of(&tab.edit.doc, s.id)) {
                s.size = (r.w.round() as i64, r.h.round() as i64)
            }
        }
    }
    fn git_beside(&self) -> Option<Git> {
        Some(self.people.hand.pack.repo.as_ref()?.0.clone())
    }
    /// Makes the branch ready here: the person sees what is in it before it goes.
    pub(super) fn offer(&mut self) {
        let s = &self.people.hand.pack;
        let (Some(plan), Some(git)) = (s.plan.as_ref().filter(|_| !s.is_busy()), self.git_beside()) else { return };
        let ids: Vec<_> = plan.screens.iter().map(|s| s.id).collect();
        let Some(part) = excerpt(&self.now().edit.doc, &ids) else { return };
        let (page, names) = (plan.page(), plan.screens.iter().map(|s| s.file.clone()).collect::<Vec<_>>());
        let (load, words) = (self.load(), format!("Handoff: {}", plan.name.replace('\n', " ")));
        let made = self.apart_deep(move || {
            let files: Vec<_> = files(&part, load, page, &names)?.into_iter().map(|f| (f.path, f.bytes)).collect();
            git.offer(FOLDER, &files, &words).map_err(|e| told(&e.0).to_string())
        });
        let s = &mut self.people.hand.pack;
        (s.offering, s.sent) = (made, None)
    }
    pub(super) fn send_offer(&mut self) {
        let Some(git) = self.git_beside().filter(|_| !self.people.hand.pack.is_busy()) else { return };
        let Some(o) = self.people.hand.pack.offer.clone() else { return };
        self.people.hand.pack.sent = Some(o.clone());
        self.people.hand.pack.sending = Some(self.apart(move || git.send(&o).map_err(|e| told(&e.0).to_string())))
    }
    pub(super) fn withdraw_offer(&mut self) {
        let Some(git) = self.git_beside().filter(|_| !self.people.hand.pack.is_busy()) else { return };
        self.people.hand.pack.offer = None;
        kalka_here::thread::spawn(move || git.withdraw());
    }
    /// Makes the files, then writes them there or as one archive.
    pub(super) fn pack(&mut self, beside_it: bool) {
        let s = &self.people.hand.pack;
        let Some(plan) = s.plan.as_ref().filter(|_| !s.is_busy()) else { return };
        let ids: Vec<_> = plan.screens.iter().map(|s| s.id).collect();
        let Some(part) = excerpt(&self.now().edit.doc, &ids) else { return };
        let (page, names) = (plan.page(), plan.screens.iter().map(|s| s.file.clone()).collect::<Vec<_>>());
        let (load, name) = (self.load(), safe_name(&plan.name));
        if beside_it {
            let Some(root) = beside(self) else { return };
            self.people.hand.pack.writing = self.apart_deep(move || write(&root, &files(&part, load, page, &names)?).map_err(|e| e.to_string()))
        } else {
            self.people.hand.pack.zipping = self.apart_deep(move || zip(&files(&part, load, page, &names)?, &name).map_err(|e| e.to_string()))
        }
    }
}

/// Reads what the threads made.
pub fn woken(k: &mut Kalka) {
    let wrong = |e: String| format!("{} {e}", t("The file could not be written."));
    let s = &mut k.people.hand.pack;
    if let Some(r) = took(&mut s.looking) {
        s.repo = r
    }
    match took(&mut s.offering) {
        Some(Ok(o)) => s.offer = Some(o),
        Some(Err(e)) => k.say_so(Tone::Wrong, e),
        None => {}
    }
    let s = &mut k.people.hand.pack;
    match took(&mut s.sending) {
        Some(Ok(())) => {
            s.offer = None;
            // The host's own page: there the person writes what it is about, and opens it.
            if let Some(u) = s.sent.as_ref().and_then(|o| pull_request(&o.remote, &o.branch)) {
                (k.browse)(&u);
            }
        }
        Some(Err(e)) => {
            s.sent = None;
            k.say_so(Tone::Wrong, e)
        }
        None => {}
    }
    // Left without an answer: nothing of it stays in the repository.
    let left = !k.people.hand.aside.is_some_and(|a| a.0 == Aside::Prepare && k.tabs.iter().any(|t| t.care.id == a.1));
    if k.people.hand.pack.offer.is_some() && left {
        k.withdraw_offer()
    }
    match took(&mut k.people.hand.pack.zipping) {
        Some(Ok(f)) => k.ask_export(f),
        Some(Err(e)) => k.say_so(Tone::Wrong, wrong(e)),
        None => {}
    }
    match took(&mut k.people.hand.pack.writing) {
        Some(Ok(())) => k.say_so(Tone::Done, t("The handoff is written in the “handoff” folder of your design.").into()),
        Some(Err(e)) => k.say_so(Tone::Wrong, wrong(e)),
        None => {}
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.people.hand.pack;
    let Some(p) = &s.plan else { return };
    if p.screens.is_empty() {
        ui.text(t("This page has no frame. Add the screens to hand off, then come back."), txt(13.0).line(18.0).wrap().fill());
        return;
    }
    let busy = s.is_busy();
    ui.col("ways", bx().fill_w().gap(6.0), |ui| {
        if beside(k).is_some() {
            way(ui, Icon::Folder, (t("In your design’s folder"), t("Written in a “handoff” folder, next to the pages.")), s.writing.is_some().then(|| t("Writing…")), busy, Msg::Beside)
        }
        way(ui, Icon::Download, (t("As an archive"), t("The list and each screen as HTML, in one .zip.")), s.zipping.is_some().then(|| t("Preparing…")), busy, Msg::Zip);
        if let Some((_, remote)) = &s.repo {
            pull(s, ui, remote)
        }
    });
    list(ui, "Screens", p.screens.iter().map(|s| (s.name.clone(), format!("{} × {}", s.size.0, s.size.1), String::new())));
    list(ui, "Components", p.parts.iter().map(|c| (c.name.clone(), say("used {0}×", &[&c.uses]), c.states.join(", "))));
    list(ui, "Interactions", p.links.iter().map(|l| {
        let goes = match &l.goes {
            To::Screen(s) => say("goes to {0}", &[s]),
            To::Back => t("goes back").into(),
            To::Url(u) => say("opens {0}", &[u]),
        };
        (format!("{} › {}", l.screen, l.layer), String::new(), goes)
    }));
}
/// A name with how many there are, then each: its name, a word at the end, and more under it.
fn list(ui: &mut Ui<crate::Msg>, name: &'static str, all: impl ExactSizeIterator<Item = (String, String, String)>) {
    ui.col(name, bx().fill_w().gap(6.0), |ui| {
        ui.row("head", bx().fill_w().h(20.0).mid().gap(6.0), |ui| {
            ui.text(t(name), title());
            ui.text(all.len().to_string(), txt(12.0).color(INK_FAINT));
        });
        for (i, (name, more, under)) in all.enumerate() {
            ui.col(i, bx().fill_w().gap(1.0), |ui| {
                ui.row("line", bx().fill_w().h(20.0).mid().gap(8.0), |ui| {
                    ui.text(name, txt(13.0).fill());
                    ui.text(more, txt(12.0).color(INK_MUTED));
                });
                if !under.is_empty() {
                    ui.text(under, txt(12.0).line(17.0).color(INK_MUTED).wrap().fill());
                }
            });
        }
    });
}
/// The pull request: made ready, then looked at, then sent.
fn pull(s: &State, ui: &mut Ui<crate::Msg>, remote: &str) {
    let name = t("As a pull request");
    if let Some(o) = s.sent.as_ref().filter(|_| s.sending.is_none()) {
        let known = pull_request(&o.remote, &o.branch).is_some();
        let words = if known { "Sent on the branch “{0}”. Your browser opens the pull request." } else { "Sent on the branch “{0}”. Open a pull request from it where your repository is." };
        return card(ui, name, &say(words, &[&o.branch]), bx(), |ui| ui.sign_drawn("sent", Sign::Done, 16.0), |_| {});
    }
    let branch = |ui: &mut Ui<crate::Msg>| _ = ui.icon(Icon::Branch, 16.0, INK_MUTED);
    if let Some(o) = &s.offer {
        if o.files == 0 {
            return card(ui, name, t("Nothing changed since the last handoff."), bx(), branch, |_| {});
        }
        let words = say("Branch “{0}” to {1}. Files: {2}, lines: +{3} −{4}.", &[&o.branch, &o.remote, &o.files, &o.added, &o.removed]);
        return card(ui, name, &words, bx(), branch, |ui| {
            let mut all = vec![Press::new(t(if s.sending.is_some() { "Sending…" } else { "Send" }), msg(Msg::Send)).strong().off(s.is_busy().then_some(""))];
            if s.sending.is_none() {
                all.insert(0, Press::new(t("Cancel"), msg(Msg::Withdraw)))
            }
            ui.space(6.0);
            ui.foot(180.0, all)
        });
    }
    if remote.is_empty() {
        return card(ui, name, t("Say where this design is published first, in its versions."), bx(), branch, |_| {});
    }
    way(ui, Icon::Branch, (name, t("On a branch of its own. You see what changes before it is sent.")), s.offering.is_some().then(|| t("Preparing…")), s.is_busy(), Msg::Offer)
}
/// One way to hand it over, all of it a button. `at_work` is what is said while it is done.
fn way(ui: &mut Ui<crate::Msg>, icon: Icon, (name, about): (&str, &str), at_work: Option<&str>, off: bool, m: Msg) {
    let look = bx().bg(FIELD);
    let on = card_of(ui, name, at_work.unwrap_or(""), if off { look } else { look.hover(FIELD_HOVER) }, |ui| _ = ui.icon(icon, 16.0, if off { INK_FAINT } else { INK }), |_| {});
    let on = on.tip(about, "");
    if !off {
        on.on_click(msg(m));
    }
}
fn card(ui: &mut Ui<crate::Msg>, name: &str, about: &str, look: Bx, sign: impl FnOnce(&mut Ui<crate::Msg>), more: impl FnOnce(&mut Ui<crate::Msg>)) {
    card_of(ui, name, about, look.border(EDGE), sign, more);
}
fn card_of<'u, 'a>(ui: &'u mut Ui<'a, crate::Msg>, name: &str, about: &str, look: Bx, sign: impl FnOnce(&mut Ui<'a, crate::Msg>), more: impl FnOnce(&mut Ui<'a, crate::Msg>)) -> On<'u, 'a, crate::Msg> {
    let look = look.fill_w().gap(10.0).pads(10.0, 9.0, 10.0, 10.0).round(8.0);
    ui.row(name, look, |ui| {
        ui.row("sign", bx().size(16.0, 18.0).center(), sign);
        // What it says now comes in the place of what it said.
        ui.col(("words", about), bx().fill_w().gap(1.0).enter(Enter::Fade), |ui| {
            ui.text(name, txt(13.0).line(18.0).medium());
            if !about.is_empty() {
                ui.text(about, txt(12.0).line(17.0).color(INK_MUTED).wrap().fill());
            }
            more(ui)
        });
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(unix)]
    #[test]
    fn no_link_in_the_folder_is_followed() {
        let root = std::env::temp_dir().join(format!("kalka-handoff-{}", kalka_here::run_number()));
        let away = root.join("away");
        kalka_here::fs::create_dir_all(&away).unwrap();
        let files = [File { path: "README.md".into(), bytes: b"new".to_vec() }, File { path: "screens/a.html".into(), bytes: vec![] }];
        let design = root.join("design");
        write(&design, &files).unwrap();
        assert!(kalka_here::is_file(&design.join("handoff/screens/a.html")));
        kalka_here::fs::remove_dir_all(design.join("handoff/screens")).unwrap();
        std::os::unix::fs::symlink(&away, design.join("handoff/screens")).unwrap();
        assert!(write(&design, &files).is_err() && !kalka_here::exists(&away.join("a.html")));
        kalka_here::fs::remove_dir_all(&root).unwrap()
    }
}
