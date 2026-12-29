// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The words a form field shows, typed over on the canvas in its own letters. They are written once the
//! field is left, whichever way.
use crate::{Kalka, Pop};
use kalka_doc::{Doc, Id, NONE};
use kalka_element::{field_words, type_in_field};
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Color, Field, Float, Key, Mods, Rect, Ui, bx, txt};

pub struct State {
    of: Id,
    was: String,
    now: String,
    /// The field, in the window.
    at: Rect,
}
impl Default for State {
    fn default() -> State {
        State { of: NONE, was: String::new(), now: String::new(), at: Rect::default() }
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    Typed(String),
    Leave,
}

/// Opens on the field selected, when it shows words and is under this point of a view whose corner is `corner`.
pub fn open(k: &mut Kalka, (x, y): (f32, f32), corner: (f32, f32)) {
    let t = k.now_mut();
    let Some(id) = t.edit.one().filter(|i| !t.edit.is_locked(*i)) else { return };
    let Some(r) = t.canvas.as_ref().and_then(|c| c.rect_of(&t.edit.doc, id)).map(|r| t.edit.camera.rect_to_view(r)) else { return };
    let Some(was) = field_words(&t.edit.doc, id).filter(|_| r.holds(x, y)) else { return };
    // The press is not the start of a move of it.
    t.with_sight(|e, s| e.release(s, Default::default()));
    k.over_field = State { of: id, now: was.clone(), was, at: r.moved(corner.0, corner.1) };
    k.pop = Some(Pop::OverField)
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Typed(s) => k.over_field.now = s,
        Msg::Leave => {
            let s = std::mem::take(&mut k.over_field);
            k.pop = None;
            let d = &mut k.now_mut().edit.doc;
            if s.now != s.was && d.has(s.of) && d.page_of(s.of).is_some() {
                d.begin("Edit field");
                type_in_field(d, s.of, &s.was, &s.now);
                d.commit()
            }
        }
    }
}

/// What a layer or the nearest around it says of a property.
fn inherited(d: &Doc, id: Id, prop: &str) -> String {
    d.up(id).map(|i| d.look(i, prop)).find(|v| !v.is_empty() && *v != "inherit").unwrap_or_default().into_owned()
}
/// The first ground under the words that hides what is behind it.
fn ground(d: &Doc, id: Id) -> Option<Rgba> {
    d.up(id).find_map(|i| [d.look(i, "background-color"), d.look(i, "background")].iter().find_map(|v| Rgba::parse(v)).filter(|c| c.a > 0.5))
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.over_field;
    let e = &k.now().edit;
    if !e.doc.has(s.of) {
        return;
    }
    let zoom = e.camera.zoom;
    let size = (kalka_doc::px(&inherited(&e.doc, s.of, "font-size")).unwrap_or(16.0) * zoom).clamp(6.0, 200.0);
    let ink = |c: Rgba| Ink::from(Color(c.opaque().bits()));
    let words = Rgba::parse(&inherited(&e.doc, s.of, "color")).map_or(Ink::BLACK, ink);
    let [_, right, _, left] = kalka_edit::padding_of(&e.doc, s.of).map(|p| p * zoom);
    let area = e.doc.node(s.of).tag() == "textarea";
    let field = Field::new(txt(size).color(words)).auto().select_all().at(bx().fill());
    let b = bx().size(s.at.w.max(40.0), s.at.h.max(size * 1.5)).mid().pads(left, 0.0, right, 0.0).round(2.0).bg(ground(&e.doc, s.of).map_or(Ink::WHITE, ink)).border(ACCENT);
    let leave = crate::Msg::OverField(Msg::Leave);
    ui.row("over-field", b.float(Float::Window(s.at.x, s.at.y)), |ui| {
        ui.field("f", &s.now, if area { field.lines() } else { field }).on_text(|s| crate::Msg::OverField(Msg::Typed(s))).on_key(Key::Enter, if area { Mods::CMD } else { Mods::NONE }, leave.clone());
    })
    .on_outside(leave.clone())
    .on_key(Key::Esc, Mods::NONE, leave);
}
