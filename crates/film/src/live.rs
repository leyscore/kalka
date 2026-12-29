// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The document that plays. What controls and variables do is done to a copy, so that playing never
//! changes a design; a page where nothing does is played as it is, without one.
use crate::show::Show;
use kalka_doc::{Cursor, Doc, Id};
use kalka_proto::control::Controls;
use kalka_parts::variables::Variables;
use kalka_proto::persona::{Persona, darken, has_dark};
use kalka_proto::player::needs_copy;
use kalka_proto::links::screens;
use kalka_sample::{By, Scenario, fill};
use std::ops::Deref;
use kalka_here::Instant;

/// A copy is made again at most this many times its own cost apart: an agent may draw while it plays.
const REST: f64 = 10.0;

pub(crate) struct Copy {
    pub doc: Doc,
    pub all: Controls,
}
/// How far the copy, or the want of one, follows the document.
#[derive(Clone, Copy)]
pub(crate) struct Followed {
    of: Cursor,
    at: f64,
    cost: f64,
}

/// The document while something is done with it: the copy, or the one given.
pub(crate) struct Live<'a> {
    given: &'a Doc,
    pub copy: Option<Box<Copy>>,
}
impl Deref for Live<'_> {
    type Target = Doc;
    fn deref(&self) -> &Doc {
        self.copy.as_ref().map_or(self.given, |c| &c.doc)
    }
}
impl Live<'_> {
    /// Draws the controls as they were left.
    pub fn draw(&mut self, shown: &[Id]) {
        if let Some(c) = &mut self.copy {
            c.all.tend(&mut c.doc, shown)
        }
    }
}

impl Show {
    pub(crate) fn live<'a, T>(&mut self, d: &'a Doc, f: impl FnOnce(&mut Show, &mut Live<'a>) -> T) -> T {
        let mut l = Live { given: d, copy: self.copy.take() };
        let out = f(self, &mut l);
        self.copy = l.copy;
        out
    }
    /// The document it draws, for one that only looks.
    pub(crate) fn doc<'a>(&'a self, d: &'a Doc) -> &'a Doc {
        self.copy.as_ref().map_or(d, |c| &c.doc)
    }
    /// Has the copy follow the document: a change puts the controls back as designed. Answers in how long
    /// to come back when it is too soon.
    pub(crate) fn follow(&mut self, l: &mut Live) -> Option<f32> {
        let of = l.given.cursor();
        if let Some(f) = self.followed.filter(|f| f.of == of || self.now < f.at + REST * f.cost) {
            return (f.of != of && l.copy.is_some()).then_some((f.at + REST * f.cost - self.now) as f32);
        }
        let begun = Instant::now();
        let had = l.copy.take().is_some();
        self.has_dark = has_dark(&Variables::of(l.given));
        if self.persona != Persona::Designed || needs_copy(l.given, self.page()) {
            let mut doc = l.given.apart();
            kalka_jsx::watch(&mut doc);
            self.dress(&mut doc);
            l.copy = Some(Box::new(Copy { doc, all: Controls::default() }))
        }
        self.followed = Some(Followed { of, at: self.now, cost: begun.elapsed().as_secs_f64() });
        if had || l.copy.is_some() {
            self.changed_hands(l)
        }
        None
    }
    /// Makes the copy what the one it is seen as would see. A phone's width waits for a layout.
    fn dress(&self, d: &mut Doc) {
        let scenario = match self.persona {
            Persona::New => Scenario::Empty,
            Persona::Busy => Scenario::Loaded,
            Persona::Dark => return darken(d, self.page()),
            Persona::Designed | Persona::Mobile => return,
        };
        let all = screens(d, self.page());
        // The same each time: an edit does not change every name.
        fill(d, &all, By { scenario, seed: 1, language: self.speaks.0, today: self.speaks.1 });
    }
}
