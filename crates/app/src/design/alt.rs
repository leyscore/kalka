// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the picked picture shows, in words, or that it only decorates the page.
use super::bits::*;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_notes::about::{describe, description};
use kalka_style::{Said, paint};
use kalka_ui::theme::*;
use kalka_ui::{Field, bx, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    /// The layer is named: the keyboard may leave the field because another was picked.
    Say(Id, String),
    Decorates(Id, bool),
}

/// A layer that shows a picture and holds nothing: one behind other layers is a ground, which nobody describes.
fn is_picture(s: Said, id: Id) -> bool {
    let d = s.doc;
    d.node(id).tag() == "img" || !d.is_text_layer(id) && d.layers(id).next().is_none() && paint::fills(s, id).iter().any(|f| f.shown && f.kind == paint::Kind::Image)
}
/// The picked layer and what is said of it, when it is a picture.
pub fn look(s: Said, picked: &[Id]) -> Option<(Id, Option<String>)> {
    let &[id] = picked else { return None };
    let words = description(s.doc, id);
    (words.is_some() || is_picture(s, id)).then_some((id, words))
}

pub fn update(k: &mut Kalka, m: Msg) {
    let (id, words) = match &m {
        Msg::Say(id, w) => (*id, Some(w.trim()).filter(|w| !w.is_empty())),
        Msg::Decorates(id, on) => (*id, on.then_some("")),
    };
    // Not through the selection, which may be another by now.
    let d = &mut k.now_mut().edit.doc;
    if d.has(id) {
        d.begin("Describe image");
        describe(d, id, words);
        d.commit()
    }
}

pub fn section(ui: &mut U, c: Cards) {
    let Some((id, words)) = &c.k.design.picture else { return };
    let (id, decorates) = (*id, words.as_deref() == Some(""));
    let m = |m| msg(super::Msg::Alt(m));
    ui.col("picture", bx().fill_w().gap(8.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Image description", |_| {});
        if !decorates {
            ui.row(("words", id), bx().fill_w().min_h(48.0).pad_xy(8.0, 5.0).round(6.0).bg(FIELD).hover(FIELD_HOVER).enter(COMES), |ui| {
                let f = Field::new(txt(13.0).line(19.0)).multi().hint(t("What does it show?")).at(bx().fill_w().min_h(38.0));
                ui.field("f", words.as_deref().unwrap_or_default(), f).on_commit(move |s| m(Msg::Say(id, s)));
            });
        }
        super::paints::switch(ui, "Only decorates the page", decorates, m(Msg::Decorates(id, !decorates)))
    });
}
