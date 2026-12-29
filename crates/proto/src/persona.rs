// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A prototype as someone else sees it: in the dark, on a phone. It changes the copy that plays, never the
//! design. What a new or a busy account sees comes from `kalka-sample`.
use crate::links::{screens, source};
use kalka_doc::{Doc, Id, Name, name, px, px_text};
use kalka_parts::variables::{Collection, Variables};

/// Who a prototype is seen as.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default, Hash)]
pub enum Persona {
    #[default]
    Designed,
    /// The first visit: empty lists, counts at zero.
    New,
    /// An account long in use: large counts.
    Busy,
    Dark,
    Mobile,
}
impl Persona {
    pub const ALL: [Persona; 5] = [Persona::Designed, Persona::New, Persona::Busy, Persona::Dark, Persona::Mobile];
    pub fn label(self) -> &'static str {
        match self {
            Persona::Designed => "As designed",
            Persona::New => "New user",
            Persona::Busy => "Busy user",
            Persona::Dark => "Dark mode",
            Persona::Mobile => "Mobile",
        }
    }
}

/// A screen this wide at most is a phone's.
pub const PHONE: f32 = 500.0;
/// The most room left on each side of a phone.
const SIDE: f32 = 20.0;
/// What people call a dark mode, in the languages of the app.
const DARK: [&str; 12] = ["dark", "sombre", "nuit", "night", "dunkel", "oscuro", "scuro", "ciemny", "тёмн", "темн", "暗", "ダーク"];

fn dark_mode(c: &Collection) -> Option<usize> {
    c.modes.iter().enumerate().position(|(i, m)| i != c.default_mode && DARK.iter().any(|w| m.name.to_lowercase().contains(w)))
}
/// The document has a dark mode to show.
pub fn has_dark(all: &Variables) -> bool {
    all.collections.iter().any(|c| dark_mode(c).is_some())
}
/// Shows a page in the dark mode of every collection that has one.
pub fn darken(d: &mut Doc, page: usize) {
    let mut all = Variables::of(d);
    let dark: Vec<_> = all.collections.iter().enumerate().filter_map(|(i, c)| Some((i, dark_mode(c)?))).collect();
    d.begin("Play");
    for (i, m) in &dark {
        let c = &all.collections[*i];
        let (switch, word) = (Name::of(&c.switch()), c.words().swap_remove(*m));
        for s in screens(d, page) {
            d.set_attr(s, switch, &word)
        }
    }
    d.commit();
    // A mode with a condition of its own does not hear the attribute.
    for (i, m) in dark {
        all.show_mode(d, i, m)
    }
}

/// The version of a screen drawn for a phone, itself perhaps.
pub fn on_phone(d: &Doc, page: usize, screen: Id) -> Option<Id> {
    let small = |s: Id| px(d.style(s, "width")).is_some_and(|w| w <= PHONE);
    if small(screen) {
        return Some(screen);
    }
    let id = |s| d.attr(s, name::KALKA_ID).to_string();
    let main = source(d, screen).unwrap_or_else(|| id(screen));
    screens(d, page).into_iter().find(|s| small(*s) && !main.is_empty() && (id(*s) == main || source(d, *s).as_ref() == Some(&main)))
}

/// Narrows a screen to a phone's width, as a site reflows on one: what is wider than the room left takes
/// that room, the space on its sides shrinks, rows wrap and so does text. It is `tall` at least. `laid` is where the layout put
/// a layer: its left, and how wide it is.
pub fn narrow(d: &mut Doc, screen: Id, wide: f32, tall: f32, laid: &dyn Fn(Id) -> Option<(f32, f32)>) {
    d.begin("Play");
    fit(d, screen, wide, false, laid);
    // Whatever its layout says, it is narrow now: it is not asked again.
    d.set_style(screen, "width", &px_text(wide));
    let least = px(d.style(screen, "min-height")).or_else(|| px(d.style(screen, "height"))).unwrap_or(0.0);
    if least < tall {
        d.set_style(screen, "min-height", &px_text(tall))
    }
    d.commit()
}
fn fit(d: &mut Doc, id: Id, room: f32, in_row: bool, laid: &dyn Fn(Id) -> Option<(f32, f32)>) {
    let Some((left, was)) = laid(id).filter(|_| room > 0.0) else { return };
    let flows = matches!(d.style(id, "display"), "flex" | "grid" | "inline-flex" | "inline-grid");
    let is_row = d.style(id, "display").ends_with("flex") && !d.style(id, "flex-direction").starts_with("column");
    let is_text = d.is_text_layer(id);
    let kids: Vec<Id> = if is_text { vec![] } else { d.layers(id).collect() };
    let too_wide = was > room + 0.5;
    if too_wide {
        d.set_style(id, "width", &px_text(room));
        if px(d.style(id, "min-width")).is_some_and(|w| w > room) {
            d.set_style(id, "min-width", "0px")
        }
        if is_text {
            d.set_style(id, "height", "");
            d.set_style(id, "white-space", "normal")
        }
        if is_row {
            d.set_style(id, "flex-wrap", "wrap")
        }
        // What wraps grows: a set height becomes the least.
        if flows && let Some(h) = px(d.style(id, "height")) {
            d.set_style(id, "height", "auto");
            d.set_style(id, "min-height", &px_text(h))
        }
        for side in ["padding-left", "padding-right"] {
            if side_of(d, id, side) > SIDE {
                d.set_style(id, side, &px_text(SIDE))
            }
        }
    }
    // One that shares its row would be crushed there: it goes to a line of its own when it has to.
    if in_row && !kids.is_empty() && !(d.style(id, "flex").is_empty() && d.style(id, "flex-grow").is_empty()) {
        d.set_style(id, "flex-basis", &px_text(was.min(room)))
    }
    let w = was.min(room);
    let inner = w - side_of(d, id, "padding-left") - side_of(d, id, "padding-right");
    for k in kids {
        let free = !flows || d.style(k, "position") == "absolute";
        let x = laid(k).map_or(0.0, |l| l.0 - left);
        fit(d, k, if free { w - x.max(0.0) } else { inner }, is_row && too_wide && !free, laid)
    }
}
/// How much room a layer keeps on a side.
fn side_of(d: &Doc, id: Id, side: &str) -> f32 {
    let all: Vec<&str> = d.style(id, "padding").split_whitespace().collect();
    let short = match (all.len(), side) {
        (4, "padding-left") => all[3],
        (2.., _) => all[1],
        (1, _) => all[0],
        _ => "",
    };
    px(d.style(id, side)).or_else(|| px(short)).unwrap_or(0.0)
}
