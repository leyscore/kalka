// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What to take of a file of variables: which collections, and what becomes of the variables there are
//! already.
use super::super::bits::*;
use super::Msg;
use super::page::say_it;
use crate::settings::bricks;
use crate::words::say;
use crate::{Kalka, t};
use kalka_parts::variables::{Collection, Variables, replace, uses};
use kalka_ui::theme::*;
use kalka_ui::{bx, txt};
use std::collections::HashMap;

/// A file that was read, and what was chosen of it.
pub struct Coming {
    all: Vec<Collection>,
    on: Vec<bool>,
    /// How many of its variables the document has too.
    known: Vec<usize>,
    /// Those keep the values they have.
    keep: bool,
    of: u64,
}
impl Coming {
    /// `None` when there is nothing to choose: it all comes in, and touches nothing.
    pub fn new(here: &Variables, all: &[Collection], of: u64) -> Option<Coming> {
        let known: Vec<usize> = all
            .iter()
            .map(|c| here.collections.iter().find(|h| h.name == c.name).map_or(0, |h| c.variables.iter().filter(|v| h.variables.iter().any(|x| x.name == v.name && x.kind == v.kind)).count()))
            .collect();
        (all.len() > 1 || known.iter().any(|n| *n > 0)).then(|| Coming { on: vec![true; all.len()], all: all.to_vec(), known, keep: false, of })
    }
    /// The collections chosen. What they take from one left out is worth what it is there.
    fn chosen(&self) -> Vec<Collection> {
        let out: Vec<&Collection> = self.all.iter().zip(&self.on).filter(|x| !x.1).map(|x| x.0).collect();
        let worth: HashMap<&str, &str> = out.iter().flat_map(|c| c.variables.iter().map(|v| (&*v.prop, c.value(v, c.default_mode)))).collect();
        let mut all: Vec<Collection> = self.all.iter().zip(&self.on).filter(|x| *x.1).map(|x| x.0.clone()).collect();
        for v in all.iter_mut().flat_map(|c| &mut c.variables).flat_map(|v| &mut v.values) {
            // One at a time: a chosen variable stays a link.
            for _ in 0..64 {
                let Some(p) = uses(v).find(|p| worth.contains_key(p)).map(String::from) else { break };
                let by = HashMap::from([(&*p, worth[&*p].to_string())]);
                *v = replace(v, &by).into_owned()
            }
        }
        all
    }
    fn count(&self) -> usize {
        self.all.iter().zip(&self.on).zip(&self.known).filter(|x| *x.0.1).map(|((c, _), k)| c.variables.len() - if self.keep { *k } else { 0 }).sum()
    }
}

#[derive(Clone, Copy, Debug)]
pub enum Choice {
    Take(usize),
    Keep(bool),
    Go,
    Close,
}

pub(super) fn update(k: &mut Kalka, c: Choice) {
    let Some(s) = &mut k.parts.vars.coming else { return };
    match c {
        Choice::Take(i) => {
            if let Some(on) = s.on.get_mut(i) {
                *on ^= true
            }
        }
        Choice::Keep(on) => s.keep = on,
        Choice::Close => k.parts.vars.coming = None,
        Choice::Go => {
            let (all, keep, of) = (s.chosen(), s.keep, s.of);
            k.parts.vars.coming = None;
            if k.now().care.id == of {
                k.take_variables(&all, keep)
            }
        }
    }
}

/// Beside the page of the variables, while there is something to choose.
pub(super) fn beside<'a>(ui: &mut U<'a>, s: &'a Coming) {
    let to = |c| say_it(Msg::Coming(c));
    let foot = |ui: &mut U<'a>| {
        ui.push();
        ui.text_button("no", t("Cancel"), false, to(Choice::Close));
        let n = s.count();
        button(ui, "go", &say("Import {0}", &[&n]), n > 0, to(Choice::Go))
    };
    bricks::side_and(ui, t("Import variables"), to(Choice::Close), foot, |ui| {
        ui.col("all", bx().fill_w(), |ui| {
            note(ui, t("Choose the collections to bring in"));
            ui.space(8.0);
            for (i, c) in s.all.iter().enumerate() {
                ui.row(("one", i), bx().fill_w().h(34.0).mid().gap(8.0), |ui| {
                    ui.row("name", bx().fill_w().mid(), |ui| {
                        ui.check("on", &c.name, s.on[i], to(Choice::Take(i)));
                    });
                    let words = if s.known[i] > 0 { say("{0}, {1} already here", &[&c.variables.len(), &s.known[i]]) } else { c.variables.len().to_string() };
                    ui.text(words, txt(12.0).color(INK_FAINT));
                });
            }
        });
        if s.known.iter().zip(&s.on).any(|x| *x.0 > 0 && *x.1) {
            ui.col("known", bx().fill_w().gap(8.0), |ui| {
                ui.text(t("Variables that are already here"), txt(13.0).color(INK_MUTED));
                ui.segments("which", |ui| {
                    ui.segment("new", t("Take the new values"), !s.keep, to(Choice::Keep(false)));
                    ui.segment("mine", t("Keep mine"), s.keep, to(Choice::Keep(true)));
                });
            });
        }
    })
}
