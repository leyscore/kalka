// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The sheets of "Simplify vector" and "Offset path", against the path. The canvas shows what they would do while their
//! number changes; applying keeps it, the cross or Esc takes it back.
use crate::{Kalka, Pop, spot, t};
use kalka_doc::Id;
use kalka_ui::theme::*;
use kalka_ui::{Field, Key, Mods, Press, Ui, bx, txt};
use kalka_vector::Corner;

#[derive(Default)]
pub struct State {
    /// A path further out, or else a simpler one.
    out: bool,
    /// The number, as typed.
    far: String,
    /// The corner last chosen, which the next path starts with.
    corner: Corner,
    /// What was selected, and how many steps the document had, while it holds what is shown.
    shown: Option<(Vec<Id>, usize)>,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Far(String),
    Corner(Corner),
    Apply,
}

impl State {
    /// What the number asks for, when that does anything.
    fn asked(&self) -> Option<f64> {
        self.far.trim().replace(',', ".").parse().ok().filter(|n: &f64| n.is_finite() && if self.out { *n != 0.0 } else { *n > 0.0 })
    }
}

pub fn open(k: &mut Kalka, out: bool) {
    k.reshape = State { out, far: if out { "10" } else { "1" }.into(), corner: k.reshape.corner, shown: None };
    k.pop = Some(Pop::Reshape);
    show(k)
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Far(s) => k.reshape.far = s,
        Msg::Corner(c) => k.reshape.corner = c,
        Msg::Apply => {
            if k.reshape.asked().is_some() {
                k.reshape.shown = None;
                k.pop = None
            }
            return;
        }
    }
    show(k)
}

fn show(k: &mut Kalka) {
    take_back(k);
    let Some(far) = k.reshape.asked() else { return };
    let (out, corner) = (k.reshape.out, k.reshape.corner);
    let t = k.now_mut();
    let was = (t.edit.picked().to_vec(), t.edit.doc.steps());
    t.with_sight(|e, s| if out { e.offset_path(s, far, corner) } else { e.simplify(s, far) });
    if t.edit.doc.steps() > was.1 {
        k.reshape.shown = Some(was)
    }
}
fn take_back(k: &mut Kalka) {
    if let Some((picked, steps)) = k.reshape.shown.take() {
        let e = &mut k.now_mut().edit;
        e.doc.reopen(steps);
        e.doc.cancel();
        e.pick(picked)
    }
}
/// Takes back what is shown once the sheet is gone, whatever closed it.
pub fn settle(k: &mut Kalka) {
    if k.reshape.shown.is_some() && k.pop != Some(Pop::Reshape) {
        take_back(k)
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let msg = crate::Msg::Reshape;
    let s = &k.reshape;
    let ready = s.asked().is_some();
    let close = crate::Msg::Pop(None);
    // What is seen stays when the person goes on with something else: it is one step to take back.
    let beside = if ready { msg(Msg::Apply) } else { close.clone() };
    let size = if s.out { (320.0, 118.0) } else { (280.0, 80.0) };
    spot::view(k, ui, t(if s.out { "Offset path" } else { "Simplify vector" }), size, close, Some(beside), |ui| {
        if s.out {
            ui.segments("corner", |ui| {
                for (words, c) in [("Miter", Corner::Miter), ("Round", Corner::Round), ("Bevel", Corner::Bevel)] {
                    ui.segment(words, t(words), s.corner == c, msg(Msg::Corner(c)));
                }
            });
        }
        ui.row("far", bx().fill_w().h(30.0).mid().gap(8.0), |ui| {
            ui.row("box", bx().fill().mid().gap(8.0).pad_xy(10.0, 0.0).round(8.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.text(t(if s.out { "Offset" } else { "Tolerance" }), txt(13.0).color(INK_MUTED));
                ui.field("f", &s.far, Field::new(txt(13.0)).at(bx().fill()).auto().select_all()).on_text(move |s| msg(Msg::Far(s))).on_key(Key::Enter, Mods::NONE, msg(Msg::Apply));
            });
            ui.press("yes", Press::new(t("Apply"), msg(Msg::Apply)).strong().off((!ready).then(|| t("Type a number first."))));
        });
    });
}
