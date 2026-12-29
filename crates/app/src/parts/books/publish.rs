// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The form that publishes the components of the document as a version of a library.
use crate::bell::Tone;
use super::super::bits::*;
use super::super::{Pick, Piece};
use super::count;
use super::{Answer, say_it, shown, word_of};
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, t};
use kalka_parts::library::{self, Changed, Publication, Release, Shelf, Version, What};
use kalka_ui::theme::*;
use kalka_ui::{Field, Icon, Key, Mods, bx, txt};
use std::collections::HashSet;

#[derive(Clone, Debug)]
pub enum Msg {
    Name(String),
    Id(String),
    About(String),
    Find(String),
    Pick(String),
    PickAll,
    /// In the storage of the team too, or not.
    Share,
    Go,
}
fn fill(m: Msg) -> crate::Msg {
    say_it(super::Msg::Fill(m))
}

#[derive(Default, PartialEq)]
enum Step {
    /// The version before is not read yet.
    #[default]
    Waits,
    Ready,
    /// It is being written.
    Keeps,
}
#[derive(Default)]
pub struct Form {
    step: Step,
    /// What the document was last published as. The library is then chosen for good.
    since: Option<Publication>,
    name: String,
    id: String,
    /// The id was typed: it no longer follows the name.
    own_id: bool,
    about: String,
    find: String,
    changes: Vec<Changed>,
    picked: HashSet<String>,
    problem: Option<&'static str>,
    /// It goes in the storage of the team too.
    share: bool,
}
impl Form {
    fn found(&self) -> impl Iterator<Item = &Changed> {
        let q = self.find.trim().to_lowercase();
        self.changes.iter().filter(move |c| c.asset.name.to_lowercase().contains(&q))
    }
}

/// A name for files and links: `Our buttons` is `our-buttons`.
fn slug(name: &str) -> String {
    let mut out = String::new();
    for c in name.trim().chars().take(60) {
        if c.is_ascii_alphanumeric() {
            out.push(c.to_ascii_lowercase())
        } else if !out.is_empty() && !out.ends_with('-') {
            out.push('-')
        }
    }
    out.trim_end_matches('-').into()
}

pub(super) fn open(k: &mut Kalka) {
    let (wake, share, d) = (k.wake.clone(), k.has_storage(), &k.tabs[k.tab].edit.doc);
    let since = library::publication(d);
    let name = since.as_ref().map(|p| p.name.clone()).filter(|n| !n.is_empty()).unwrap_or_else(|| d.name.clone());
    let id = since.as_ref().map_or_else(|| slug(&name), |p| p.library.clone());
    let b = &mut k.parts.books;
    b.list(&wake);
    if let Some(p) = &since {
        b.want(&p.library, &p.version, &wake)
    }
    b.form = Form { since, name, id, share, ..Form::default() };
    k.pop = Some(Pop::Parts(Pick::Publish));
    super::team::look(k)
}

/// Looks for the changes once the version before is there.
pub(super) fn follow(k: &mut Kalka) {
    let b = &mut k.parts.books;
    if b.form.step != Step::Waits || k.pop != Some(Pop::Parts(Pick::Publish)) || b.listing {
        return;
    }
    let before = match &b.form.since {
        Some(p) if b.is_lost(&p.library, &p.version) => {
            (b.form.step, b.form.problem) = (Step::Ready, Some("The version this document was last published as is not on this computer."));
            return;
        }
        Some(p) => match b.book(&p.library, &p.version) {
            Some(b) => Some(&b.version.info),
            None => return,
        },
        None => None,
    };
    let changes = library::changes_in(&k.tabs[k.tab].edit.doc, before);
    b.form.picked = changes.iter().map(|c| c.asset.key.clone()).collect();
    b.form.changes = changes;
    b.form.step = Step::Ready
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    let f = &mut k.parts.books.form;
    if f.step == Step::Keeps {
        return;
    }
    match m {
        Msg::Name(n) => {
            if f.since.is_none() && !f.own_id {
                f.id = slug(&n)
            }
            (f.name, f.problem) = (n, None)
        }
        Msg::Id(i) if f.since.is_none() => (f.id, f.own_id, f.problem) = (i, true, None),
        Msg::Id(_) => {}
        Msg::About(a) => f.about = a,
        Msg::Find(q) => f.find = q,
        Msg::Pick(key) => {
            if !f.picked.remove(&key) {
                f.picked.insert(key);
            }
        }
        Msg::PickAll => {
            let found: Vec<String> = f.found().map(|c| c.asset.key.clone()).collect();
            if found.iter().all(|c| f.picked.contains(c)) {
                f.picked.retain(|p| !found.contains(p))
            } else {
                f.picked.extend(found)
            }
        }
        Msg::Share => f.share = !f.share,
        Msg::Go => go(k),
    }
}

/// Why the form cannot be sent.
fn problem(k: &Kalka) -> Option<&'static str> {
    let (b, f) = (&k.parts.books, &k.parts.books.form);
    let id = f.id.trim();
    let there = b.latest_of(id).map(|i| &i.id);
    if f.name.trim().is_empty() {
        Some("Give the library a name.")
    } else if !library::is_id(id) {
        Some("An ID has letters without accents, digits, dots and dashes, and starts with a letter or a digit.")
    } else {
        match (&f.since, there) {
            (None, Some(_)) => Some("A library of this computer has this ID already."),
            (Some(p), Some(i)) if p.version != *i => Some("This library has a newer version than the one this document was published as."),
            _ => None,
        }
    }
}

fn go(k: &mut Kalka) {
    let problem = problem(k);
    let b = &mut k.parts.books;
    b.form.problem = problem;
    if problem.is_some() || b.form.picked.is_empty() || b.form.step != Step::Ready {
        return;
    }
    let Some(folder) = b.folder.clone() else {
        b.form.problem = Some("The library could not be written on this computer.");
        return;
    };
    let f = &b.form;
    let tab = &mut k.tabs[k.tab];
    let before = f.since.as_ref().and_then(|p| b.book(&p.library, &p.version)).map(|b| &b.version);
    if f.since.is_some() && before.is_none() {
        return;
    }
    let of = Release { library: f.id.trim(), name: &f.name, about: &f.about, at: crate::state::now().max(0) as u64 };
    let picked: Vec<&str> = f.picked.iter().map(|p| &**p).collect();
    let files = tab.files.clone();
    let Some(v) = library::publish(&mut tab.edit.doc, of, &picked, before, &|f| files.read(f)) else {
        b.form.problem = Some("There is nothing new to publish.");
        return;
    };
    b.form.step = Step::Keeps;
    let (id, wake) = (tab.care.id, k.wake.clone());
    b.aside(&wake, move || {
        let ok = Shelf::new(folder).put(&v).is_ok();
        Answer::Kept(id, Box::new(v), ok)
    })
}

/// It is written, or could not be.
pub(super) fn kept(k: &mut Kalka, tab: u64, v: Box<Version>, ok: bool) {
    k.parts.books.form.step = Step::Ready;
    if !ok {
        k.parts.books.form.problem = Some("The library could not be written on this computer.");
        return;
    }
    let i = v.info.clone();
    if let Some(t) = k.tabs.iter_mut().find(|t| t.care.id == tab) {
        library::set_publication(&mut t.edit.doc, &Publication { library: i.library.clone(), version: i.id.clone(), name: i.name.clone() })
    }
    let library = i.library.clone();
    let shelf = k.parts.books.shelf.get_or_insert_default();
    let words = if i.previous.is_empty() { say("“{0}” is published, with {1}", &[&i.name, &count(i.assets.len())]) } else { say("A new version of “{0}” is published", &[&i.name]) };
    match shelf.iter_mut().find(|s| s[0].library == i.library) {
        Some(s) => s.insert(0, i),
        None => shelf.push(vec![i]),
    }
    k.parts.books.hold(*v);
    k.say_so(Tone::Done, words);
    if k.parts.books.form.share {
        super::team::send(k, &library)
    }
    if shown(k, Pick::Publish) {
        k.pop = None
    }
}

// ---- the window

pub(super) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let f = &k.parts.books.form;
    let high = (ui.window().1 - 470.0).clamp(120.0, 300.0);
    ui.dialog_held("publish", 520.0, CLOSE, true, |ui| {
        ui.dialog_head(t("Publish as a library"), t("A version of the components of this document, for the others"), CLOSE);
        ui.col("form", bx().fill_w().gap(8.0).pads(20.0, 16.0, 20.0, 12.0), |ui| {
            named(ui, "name", t("Name"), |ui| {
                ui.row("box", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                    ui.field("v", &f.name, Field::new(txt(13.0)).auto().select_all().at(bx().fill())).on_text(|n| fill(Msg::Name(n))).on_key(Key::Enter, Mods::NONE, fill(Msg::Go));
                });
            });
            named(ui, "id", t("ID"), |ui| {
                if f.since.is_some() {
                    ui.text(f.id.clone(), txt(13.0).color(INK_MUTED).fill());
                    return;
                }
                ui.row("box", bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                    ui.field("v", &f.id, Field::new(txt(13.0)).at(bx().fill())).on_text(|n| fill(Msg::Id(n))).on_key(Key::Enter, Mods::NONE, fill(Msg::Go));
                });
            });
            ui.row("about", bx().fill_w().gap(8.0), |ui| {
                ui.row("name", bx().w(84.0).h(28.0).mid(), |ui| {
                    ui.text(t("What is new"), txt(13.0).color(INK_MUTED).fill());
                });
                ui.col("box", bx().fill_w().pad_xy(10.0, 5.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                    ui.field("v", &f.about, Field::new(txt(13.0).line(18.0)).multi().hint(t("Optional")).at(bx().fill_w().min_h(36.0))).on_text(|n| fill(Msg::About(n)));
                });
            });
        });
        ui.row("head", bx().fill_w().h(44.0).mid().gap(10.0).pads(20.0, 0.0, 20.0, 0.0), |ui| {
            let all = f.found().next().is_some() && f.found().all(|c| f.picked.contains(&c.asset.key));
            ui.check("all", &say("Changes: {0} of {1}", &[&f.picked.len().to_string(), &f.changes.len().to_string()]), all, fill(Msg::PickAll));
            ui.push();
            if f.changes.len() > 6 {
                ui.row("find", bx().w(180.0).h(28.0).mid().gap(6.0).pad_xy(8.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                    ui.icon(Icon::Search, 14.0, INK_FAINT);
                    ui.field("v", &f.find, Field::new(txt(13.0)).hint(t("Find a component")).at(bx().fill())).on_text(|q| fill(Msg::Find(q)));
                });
            }
        });
        ui.col("list", bx().fill_w().h(high).pads(12.0, 0.0, 12.0, 8.0).scroll(), |ui| changes(k, ui, f));
        if let Some(p) = f.problem {
            ui.row("problem", bx().fill_w().pads(20.0, 8.0, 20.0, 8.0), |ui| {
                ui.text(t(p), txt(12.0).line(18.0).color(DANGER).fill().wrap());
            });
        }
        ui.row("foot", bx().fill_w().h(56.0).mid().gap(8.0).pad_xy(20.0, 0.0), |ui| {
            if k.has_storage() {
                ui.check("share", t("Share with your team"), f.share, fill(Msg::Share)).tip(t("In your shared storage"), "");
            }
            ui.push();
            ui.text_button("no", t("Cancel"), false, CLOSE);
            button(ui, "yes", t(if f.step == Step::Keeps { "Publishing…" } else { "Publish" }), f.step == Step::Ready && !f.picked.is_empty(), fill(Msg::Go))
        });
    })
}

fn nothing(ui: &mut U, icon: Icon, words: &str) {
    ui.col("nothing", bx().fill().center().gap(10.0), |ui| {
        ui.icon(icon, 20.0, INK_FAINT);
        ui.text(words, txt(13.0).color(INK_MUTED));
    });
}
fn changes<'a>(k: &'a Kalka, ui: &mut U<'a>, f: &'a Form) {
    if f.step == Step::Waits {
        return;
    }
    if f.changes.is_empty() {
        let none = library::publishable(&k.now().edit.doc).is_empty();
        return nothing(ui, if none { Icon::Component } else { Icon::Tick }, t(if none { "This document has no component to publish" } else { "Nothing changed since the last version" }));
    }
    let d = &k.now().edit.doc;
    for c in f.found() {
        let key = c.asset.key.clone();
        let on = f.picked.contains(&key);
        ui.row(("change", &c.asset.key), bx().fill_w().h(48.0).mid().gap(12.0).pad_xy(8.0, 0.0).round(8.0).hover(HOVER), |ui| {
            ui.check("on", "", on, fill(Msg::Pick(key.clone())));
            ui.row("picture", bx().size(36.0, 36.0).center().round(6.0).bg(FIELD), |ui| {
                let own = (c.what != What::Removed).then(|| d.by_kalka_id(&c.asset.source)).flatten();
                match own {
                    Some(id) => super::super::assets::picture(ui, k, Piece::Own(id), 28.0),
                    None => {
                        ui.icon(Icon::Diamond, 14.0, INK_FAINT);
                    }
                }
            });
            ui.text(c.asset.name.clone(), txt(13.0).fill());
            ui.text(word_of(c.what), txt(12.0).color(INK_MUTED));
        })
        .on_click(fill(Msg::Pick(key)));
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_name_gives_an_id() {
        let of = super::slug;
        assert_eq!((of("Our Buttons"), of(" Été / 2026! "), of("日本")), ("our-buttons".into(), "t-2026".into(), "".into()))
    }
}
