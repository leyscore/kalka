// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A document seen in several places: each has its page, its camera and its selection, and the editor is in one.
use crate::{Editor, Sight};
use kalka_canvas::Camera;
use kalka_doc::{Doc, Id};

#[derive(Clone, Default)]
pub struct View {
    /// The body of its page.
    pub body: Id,
    pub camera: Camera,
    pub picked: Vec<Id>,
}

impl View {
    /// Its page now: the first once its own is gone.
    pub fn page(&self, d: &Doc) -> usize {
        d.pages().iter().position(|p| p.body == self.body).unwrap_or(0)
    }
}

impl Editor {
    pub fn shown(&self) -> View {
        View { body: self.body(), camera: self.camera, picked: self.picked().to_vec() }
    }
    /// Goes to another place, and gives the one it leaves. What was being done there ends.
    pub fn go_to_view(&mut self, s: Option<&impl Sight>, v: View) -> View {
        if let Some(s) = s {
            self.end_pen(s, false)
        }
        self.stop();
        self.end_typing();
        self.unpick_guide();
        self.hover = None;
        let was = self.shown();
        self.unpick();
        self.page = v.page(&self.doc);
        self.camera = v.camera;
        self.pick(v.picked);
        self.tidy();
        was
    }
}
