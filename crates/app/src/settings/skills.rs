// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Skills: instructions called with a slash in the chat. The person's own are written here; those of a
//! project are files of its folder, shown here and changed in its panel.
use super::bricks::{HANGS, field, hint, icon_button, line_button, part, part_with, press, row, row_of, switch_of};
use super::{Page, msg};
use crate::rail::Panel;
use crate::{Kalka, t};
use kalka_prefs::{OURS, OwnSkill, slug};
use kalka_ui::theme::*;
use kalka_ui::{Field, Icon, Ui, bx, txt};
use std::sync::mpsc::Receiver;

/// Where a document's folder has its own, one file each.
const FOLDER: &str = "instructions/skills";
/// The skills of each open document, by the number of its tab.
type Theirs = Vec<(u64, Vec<String>)>;

#[derive(Default)]
pub struct State {
    pub form: Option<Form>,
    theirs: Theirs,
    asked: Option<Receiver<Theirs>>,
}
/// The skill being written. It stays while other pages are looked at.
#[derive(Default)]
pub struct Form {
    /// The name it has, empty for a new one.
    was: String,
    name: String,
    text: String,
    /// What is wrong, with the name or else with the text.
    wrong: Option<(bool, &'static str)>,
    /// It asks before it deletes.
    dropping: bool,
    touched: bool,
}

#[derive(Clone, Debug)]
pub enum Msg {
    New,
    Edit(String),
    Name(String),
    Text(String),
    Save,
    Cancel,
    Drop(bool),
    Dropped,
    /// One of Kalka's, on or off.
    Turn(&'static str),
    /// Shows the panel of an open document that has its skills.
    Project(u64),
}
fn on(m: Msg) -> crate::Msg {
    msg(super::Msg::Skill(m))
}

pub fn update(k: &mut Kalka, m: Msg) {
    let s = &mut k.settings.skills;
    match m {
        Msg::New => s.form = Some(Form::default()),
        Msg::Edit(name) => {
            if let Some(o) = k.own.prefs.own_skills.iter().find(|o| o.name == name) {
                s.form = Some(Form { was: name.clone(), name, text: o.text.clone(), ..Form::default() })
            }
        }
        Msg::Turn(name) => k.own.prefs.set(|p| match p.skills_off.iter().position(|n| n == name) {
            Some(i) => drop(p.skills_off.remove(i)),
            None => p.skills_off.push(name.into()),
        }),
        Msg::Project(id) => {
            if let Some(i) = k.tabs.iter().position(|t| t.care.id == id) {
                k.show_tab(i);
                k.panel = Some(Panel::Project)
            }
        }
        m => {
            let Some(f) = &mut s.form else { return };
            match m {
                Msg::Name(n) => (f.name, f.wrong, f.touched) = (n, None, true),
                Msg::Text(t) => (f.text, f.wrong, f.touched) = (t, None, true),
                Msg::Drop(d) => f.dropping = d,
                Msg::Dropped => {
                    let was = std::mem::take(&mut f.was);
                    s.form = None;
                    k.own.prefs.set(|p| p.own_skills.retain(|o| o.name != was))
                }
                Msg::Save => {
                    const EMPTY: &str = "This field can’t be empty.";
                    let name = slug(&f.name);
                    let own = &k.own.prefs.own_skills;
                    f.wrong = if name.is_empty() {
                        Some((true, EMPTY))
                    } else if name != f.was && own.iter().any(|o| o.name == name) {
                        Some((true, "Another of your skills has this name."))
                    } else if f.text.trim().is_empty() {
                        Some((false, EMPTY))
                    } else {
                        None
                    };
                    if f.wrong.is_none() {
                        let (was, new) = (std::mem::take(&mut f.was), OwnSkill { name, text: std::mem::take(&mut f.text) });
                        s.form = None;
                        k.own.prefs.set(|p| {
                            p.own_skills.retain(|o| o.name != was);
                            p.own_skills.push(new);
                            p.own_skills.sort_by(|a, b| a.name.cmp(&b.name))
                        })
                    }
                }
                _ => s.form = None,
            }
        }
    }
}

/// The skill is on screen, and Esc was pressed: what was typed is not thrown away.
pub fn leaves(k: &mut Kalka) -> bool {
    let open = k.settings.page == Page::Skills && k.settings.skills.form.is_some();
    if open {
        k.settings.skills.form.take_if(|f| !f.touched);
    }
    open
}

/// Reads which skills the open documents have.
pub fn look(k: &mut Kalka) {
    let tabs: Vec<_> = k.tabs.iter().filter(|t| t.path.is_some()).map(|t| (t.care.id, t.files.clone())).collect();
    let told = k.apart(move || {
        let named = |n: String| n.strip_suffix(".md").or(n.strip_suffix(".txt")).filter(|n| !n.eq_ignore_ascii_case("readme")).map(String::from);
        tabs.into_iter().map(|(id, files)| (id, files.names_in(FOLDER).into_iter().filter_map(named).collect())).collect()
    });
    k.settings.skills.asked = Some(told)
}
pub fn woken(k: &mut Kalka) {
    let s = &mut k.settings.skills;
    if let Some(found) = s.asked.as_ref().and_then(|a| a.try_recv().ok()) {
        (s.theirs, s.asked) = (found, None)
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    if let Some(f) = &k.settings.skills.form {
        ui.col("form", bx().fill_w().pad_xy(HANGS, 0.0), |ui| form(f, ui));
        return;
    }
    let p = &k.own.prefs;
    let add = |ui: &mut Ui<'a, crate::Msg>| icon_button(ui, Icon::Plus, "New skill", super::Msg::Skill(Msg::New));
    part_with(ui, "Yours", "They follow you from file to file.", add, |ui| {
        if p.own_skills.is_empty() {
            row(ui, "No skill yet", "Something you explain often makes a good first one.", |_| {});
        }
        for s in &p.own_skills {
            let about = s.text.lines().map(|l| l.trim_start_matches('#').trim()).find(|l| !l.is_empty()).unwrap_or_default();
            press(ui, &format!("/{}", s.name), about, |ui| _ = ui.icon(Icon::Chevron, 14.0, INK_MUTED), on(Msg::Edit(s.name.clone())))
        }
    });
    part(ui, "From Kalka", "Ready to use, written by us.", |ui| {
        for s in OURS {
            let name = format!("/{}", s.name);
            if p.own_skills.iter().any(|o| o.name == s.name) {
                row_of(ui, &name, t("One of yours has the same name and takes its place."), |_| {});
            } else {
                let on = !p.skills_off.iter().any(|n| n == s.name);
                switch_of(ui, &name, t(s.about), on, super::Msg::Skill(Msg::Turn(s.name)))
            }
        }
    });
    part(ui, "From a project", "Saved with the project, for whoever opens it. Its Project panel shows them.", |ui| {
        if k.here().next().is_none() {
            row(ui, "No project is open", "Open one to see its skills here.", |_| {});
        }
        for tab in &k.tabs {
            let id = tab.care.id;
            let names = k.settings.skills.theirs.iter().find(|t| t.0 == id).map(|t| t.1.as_slice());
            let about = match names {
                _ if tab.path.is_none() => t("Save this design to give it skills of its own.").to_string(),
                None => String::new(),
                Some([]) => t("No skill of its own yet.").into(),
                Some(all) => all.iter().map(|n| format!("/{n}")).collect::<Vec<_>>().join(", "),
            };
            ui.col(id, bx().fill_w(), |ui| {
                row_of(ui, &tab.name(), &about, |ui| {
                    line_button(ui, "open", "Open", super::Msg::Skill(Msg::Project(id)));
                });
            });
        }
    });
}

/// Writing one takes the page.
fn form(f: &Form, ui: &mut Ui<'_, crate::Msg>) {
    let said = |ui: &mut Ui<'_, crate::Msg>, name: bool, about: &'static str| {
        let (words, ink) = f.wrong.filter(|w| w.0 == name).map_or((about, INK_MUTED), |w| (w.1, DANGER));
        ui.text(t(words), txt(12.0).color(ink).line(17.0).wrap().fill());
    };
    let title = |ui: &mut Ui<'_, crate::Msg>, words| {
        ui.text(t(words), txt(14.0).medium().line(20.0));
    };
    ui.col("name", bx().fill_w().gap(6.0).pads(0.0, 8.0, 0.0, 20.0), |ui| {
        title(ui, "Name");
        let f = if f.was.is_empty() { (hint("pricing-page").auto(), &f.name) } else { (hint("pricing-page"), &f.name) };
        field(ui, "name", f.1, f.0, 0.0, |s| super::Msg::Skill(Msg::Name(s)), true);
        said(ui, true, "Short, with hyphens: pricing-page becomes /pricing-page.");
    });
    ui.col("text", bx().fill_w().gap(6.0), |ui| {
        title(ui, "Instruction");
        ui.col("box", bx().fill_w().h(TEXT_H).scroll().pad_xy(12.0, 10.0).round(8.0).bg(FIELD), |ui| {
            let long = Field::new(txt(14.0).line(21.0)).lines().at(bx().fill_w().min_h(TEXT_H - 20.0));
            ui.field("text", &f.text, long).on_text(|s| on(Msg::Text(s)));
        });
        said(ui, false, "Write it as you would brief a colleague: the goal, the steps, the things to avoid.");
    });
}
const TEXT_H: f32 = 356.0;

/// The bar under the page while one is written.
pub fn bar(k: &Kalka, ui: &mut Ui<'_, crate::Msg>) {
    let Some(f) = k.settings.skills.form.as_ref().filter(|_| k.settings.page == Page::Skills) else { return };
    ui.hline();
    ui.row("bar", bx().fill_w().h(52.0).mid().gap(8.0).pad_xy(20.0, 0.0), |ui| {
        if f.dropping {
            ui.text(t("You will not find it again in any file."), txt(13.0).color(INK_MUTED));
            ui.text_button("keep", t("Keep it"), false, on(Msg::Drop(false)));
            super::bricks::icon_word(ui, Icon::Trash, "Delete", DANGER, on(Msg::Dropped))
        } else if !f.was.is_empty() {
            super::bricks::icon_word(ui, Icon::Trash, "Delete this skill", DANGER, on(Msg::Drop(true)))
        }
        ui.push();
        ui.text_button("no", t("Cancel"), false, on(Msg::Cancel));
        ui.text_button("save", t("Save"), true, on(Msg::Save));
    });
}
