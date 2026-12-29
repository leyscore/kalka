// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where the team says what the agent does once a frame is ready.
use super::{State, msg};
use crate::{Kalka, agent, t};
use kalka_notes::Status;
use kalka_notes::auto::{LANGUAGES, SIZES, automations, set_automations};
use kalka_ui::theme::*;
use kalka_ui::{Enter, Field, Ui, bx, txt};

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum What {
    Sizes,
    Languages,
    Check,
    Own,
}
#[derive(Clone, Debug)]
pub enum Msg {
    Open,
    Turn(What),
    /// One of the sizes or of the languages.
    Pick(What, usize),
    Own(String),
    /// Now, on the frame it was opened from.
    Run,
}
fn on(m: Msg) -> crate::Msg {
    msg(super::Msg::Auto(m))
}

pub fn update(k: &mut Kalka, m: Msg) {
    let mut a = automations(&k.now().edit.doc);
    match m {
        Msg::Open => {
            k.people.hand.turn += 1;
            k.people.hand.own = a.own;
            return k.open_beside(super::Aside::Automations);
        }
        Msg::Turn(What::Sizes) => a.resizes ^= true,
        Msg::Turn(What::Languages) => a.translates ^= true,
        Msg::Turn(What::Check) => a.checks ^= true,
        Msg::Turn(What::Own) => a.does_own ^= true,
        Msg::Pick(what, i) => {
            let l = if what == What::Sizes { &mut a.sizes } else { &mut a.languages };
            match l.iter().position(|x| *x == i) {
                Some(at) => _ = l.remove(at),
                None => l.push(i),
            }
            l.sort()
        }
        Msg::Own(words) => {
            k.people.hand.own = words.clone();
            a.own = words
        }
        Msg::Run => {
            k.leave_beside();
            if let Some((frame, true)) = k.given_developers() {
                agent::ready::run(k, frame)
            }
            return;
        }
    }
    set_automations(&mut k.now_mut().edit.doc, &a)
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let (s, a) = (&k.people.hand, automations(&k.now().edit.doc));
    one(ui, What::Sizes, a.resizes, ("Make ad sizes", "A copy of the frame composed for each size"), |ui| {
        let all = SIZES.iter().map(|x| (t(x.1), format!("{}×{}", x.2, x.3)));
        chips(ui, What::Sizes, all, &a.sizes)
    });
    one(ui, What::Languages, a.translates, ("Translate it", "A copy of the frame in each language"), |ui| {
        let all = LANGUAGES.iter().map(|x| (x.1, String::new()));
        chips(ui, What::Languages, all, &a.languages)
    });
    one(ui, What::Check, a.checks, ("Check the brand", "Comments where the frame strays from the design system and the rules of the project"), |_| {});
    one(ui, What::Own, a.does_own, ("Your own instruction", "Anything else to do with a ready frame"), |ui| own(s, ui));
}
pub fn can_run(k: &Kalka) -> bool {
    let e = &k.now().edit;
    let ready = |id| kalka_notes::review_of(&e.doc, e.doc.attr(id, kalka_doc::name::KALKA_ID)).is_some_and(|r| r.status == Status::Ready);
    k.has_ai() && automations(&e.doc).count() > 0 && k.given_developers().is_some_and(|g| ready(g.0))
}

fn one<'a>(ui: &mut Ui<'a, crate::Msg>, what: What, is_on: bool, (name, about): (&'static str, &'static str), more: impl FnOnce(&mut Ui<'a, crate::Msg>)) {
    ui.col(name, bx().fill_w().gap(10.0).settles(), |ui| {
        ui.row("head", bx().fill_w().mid().gap(12.0), |ui| {
            ui.col("words", bx().fill_w().gap(2.0), |ui| {
                ui.text(t(name), txt(13.0).medium());
                ui.text(t(about), txt(12.0).color(INK_MUTED).wrap().fill());
            });
            ui.toggle("on", is_on, on(Msg::Turn(what)));
        })
        .on_click(on(Msg::Turn(what)));
        if is_on {
            ui.col("more", bx().fill_w().gap(10.0).enter(Enter::From(0.0, -8.0, 0.0)), more);
        }
    });
}
fn chips<'a>(ui: &mut Ui<'a, crate::Msg>, what: What, all: impl Iterator<Item = (&'static str, String)>, picked: &[usize]) {
    ui.row("chips", bx().fill_w().gap(6.0).wrap(6.0), |ui| {
        for (i, (name, more)) in all.enumerate() {
            let is_on = picked.contains(&i);
            let b = bx().h(28.0).mid().gap(6.0).pad_xy(10.0, 0.0).round(6.0);
            ui.row(name, if is_on { b.bg(ACCENT_SOFT).border(ACCENT) } else { b.bg(FIELD).hover(FIELD_HOVER) }, |ui| {
                ui.text(name, txt(13.0));
                if !more.is_empty() {
                    ui.text(more, txt(12.0).color(INK_MUTED));
                }
            })
            .on_click(on(Msg::Pick(what, i)));
        }
    });
    if picked.is_empty() {
        ui.text(t("Pick at least one."), txt(12.0).color(INK_MUTED));
    }
}
fn own<'a>(s: &'a State, ui: &mut Ui<'a, crate::Msg>) {
    ui.col("field", bx().fill_w().round(6.0).bg(FIELD).hover(FIELD_HOVER).pad_xy(10.0, 6.0), |ui| {
        let look = Field::new(txt(13.0).line(18.0)).multi().hint(t("For example: make a dark version"));
        ui.field(("own", s.turn), &s.own, look.at(bx().fill_w().min_h(54.0))).on_text(|w| on(Msg::Own(w)));
    });
}

/// Under where a frame stands: how many there are, and the way to them.
pub fn line(k: &Kalka, ui: &mut Ui<crate::Msg>) {
    let n = automations(&k.now().edit.doc).count();
    ui.row("automations", bx().fill_w().mid().gap(6.0).pads(0.0, 6.0, 0.0, 0.0), |ui| {
        crate::agent::panel::creature(ui, 14.0);
        ui.text(t("Automations"), txt(12.0).color(INK_MUTED).fill());
        ui.text(if n == 0 { t("None").to_string() } else { n.to_string() }, txt(12.0).color(INK_MUTED));
        ui.text_button("set", t("Set up"), false, on(Msg::Open));
    });
}
