// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is done to the selection from the left panel, in the place of the layers: the design stays in sight, and
//! another selection can be made meanwhile. One at a time.
use crate::rail::Panel;
use crate::{Kalka, Msg, t};
use kalka_ui::theme::*;
use kalka_ui::{Icon, Press, Ui, bx, title, txt};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Task {
    Rename,
    Fill,
    Products,
}

impl Kalka {
    /// What the layers leave their place to.
    pub(crate) fn task(&self) -> Option<Task> {
        [(self.rename.is_open(), Task::Rename), (self.fill.is_open(), Task::Fill), (self.products.is_open(), Task::Products)].into_iter().find(|t| t.0).map(|t| t.1)
    }
    /// Makes room for one of them: it opens itself afterwards.
    pub(crate) fn turn_aside(&mut self) {
        self.end_task();
        self.find.shut();
        self.pop = None;
        self.leave_home();
        (self.panel, self.bare) = (Some(Panel::Layers), false)
    }
    pub(crate) fn end_task(&mut self) {
        self.rename = Default::default();
        self.fill = Default::default();
        self.products.shut()
    }
}

/// Its name and its cross, what it needs, then what will come of it over the one button that does it. Without
/// one, the body has it, next to its only field.
pub fn view<'a>(ui: &mut Ui<'a, Msg>, name: &str, close: Msg, body: impl FnOnce(&mut Ui<'a, Msg>), hint: &str, go: Option<Press<Msg>>) {
    ui.row("head", bx().fill_w().h(42.0).mid().pads(16.0, 6.0, 10.0, 0.0), |ui| {
        ui.text(name, title().fill());
        ui.small_button("close", Icon::Close, false, close).tip(t("Close"), "Esc");
    });
    ui.col("in", bx().fill().gap(10.0).pads(12.0, 0.0, 12.0, 0.0).clip(), body);
    let Some(go) = go else { return };
    ui.hline();
    ui.col("end", bx().fill_w().gap(10.0).pad(12.0), |ui| {
        if !hint.is_empty() {
            ui.text(hint, txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
        }
        // No room for two beside each other: it takes the whole width.
        ui.foot(0.0, vec![go.strong()])
    });
}
