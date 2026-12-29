// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The document in the window behind the questions, made up, so that the person sees Kalka at work and how it
//! arranges itself. It is never kept: it goes with the questions. Home offers a copy of it as an example, until
//! the person has something of their own.
use super::Step;
use crate::files::Files;
use crate::layout::Spots;
use crate::{Kalka, Tab};
use kalka_canvas::Camera;
use kalka_ui::{Cx, Rect};
use std::sync::Arc;

const DOCUMENT: &[u8] = include_bytes!("escale.kalka");
/// Its frames for a computer, which are shown as wide as there is room.
const WIDE: f32 = 2500.0;
const AROUND: f32 = 48.0;
/// It goes to its new place in this time when the window is arranged another way.
const GOES: f64 = 0.45;

/// How it is seen, in the window: its scale, and where its corner is.
type Seen = [f32; 3];
#[derive(Default)]
pub struct State {
    /// The number of its tab.
    tab: Option<u64>,
    /// From where, to where, since when.
    goes: Option<(Seen, Seen, f64)>,
}

pub(crate) const NAME: &str = "Escale";
type Read = (kalka_doc::Doc, kalka_files::Folder, std::collections::HashMap<String, Arc<[u8]>>);
pub(crate) fn read() -> Option<Read> {
    kalka_files::from_bytes(NAME, DOCUMENT).ok()
}
fn tab((mut doc, folder, added): Read) -> Tab {
    doc.mark_saved();
    let mut t = Tab::new(doc, None);
    t.files = Arc::new(Files::new(Some(folder), added));
    t
}
/// The person looks into it, and changes it as they like: it is a copy, not saved yet.
pub(crate) fn open(k: &mut Kalka) {
    if let Some(read) = read() {
        k.add(tab(read))
    }
}

pub fn put(k: &mut Kalka) {
    let Some(read) = read() else { return };
    let mut t = tab(read);
    t.window = k.window();
    k.welcome.sample = State { tab: Some(t.care.id), goes: None };
    k.tabs.push(t);
    k.tab = k.tabs.len() - 1;
    k.leave_home()
}
pub fn take_away(k: &mut Kalka) {
    let Some(id) = k.welcome.sample.tab.take() else { return };
    if let Some(i) = k.tabs.iter().position(|t| t.care.id == id) {
        k.drop_tab(i)
    }
}

/// What of the window neither the panels nor the tools cover: the questions stand in it.
pub fn room(k: &Kalka, window: (f32, f32)) -> Rect {
    if k.tabs.is_empty() {
        return Rect::new(0.0, 0.0, window.0, window.1);
    }
    Spots::of(k, window).free()
}

/// Shows it whole in width, from its top.
pub fn follow(k: &mut Kalka, cx: &mut Cx) {
    let Some(i) = k.welcome.sample.tab.and_then(|id| k.tabs.iter().position(|t| t.care.id == id)) else { return };
    let window = cx.window();
    let (stage, room) = (Spots::of(k, window).stage, room(k, window));
    let zoom = ((room.w - AROUND * 2.0) / WIDE).clamp(0.05, 1.0);
    // The bar of the islands covers the top of the canvas.
    let top = if k.is_wide() { 96.0 } else { stage.y + 64.0 };
    let to: Seen = [zoom, room.x + (room.w - WIDE * zoom) / 2.0, top];
    let now = k.welcome.time.get();
    // Behind the sky it is there at once.
    let still = k.welcome.step == Step::Name || k.settings.is_calm(&k.own.prefs);
    let goes = &mut k.welcome.sample.goes;
    let at = |(a, b, since): &(Seen, Seen, f64)| {
        let t = ((now - since) / GOES).clamp(0.0, 1.0) as f32;
        let part = 1.0 - (1.0 - t).powi(3);
        std::array::from_fn::<f32, 3, _>(|i| a[i] + (b[i] - a[i]) * part)
    };
    match goes {
        Some(g) if g.1 == to => {}
        Some(g) if !still => *g = (at(g), to, now),
        _ => *goes = Some((to, to, now)),
    }
    let g = goes.as_ref().expect("it was just set");
    let [zoom, x, y] = at(g);
    if now - g.2 < GOES {
        cx.again_in(0.0)
    }
    let t = &mut k.tabs[i];
    t.edit.camera = Camera { x: (stage.x - x) / zoom, y: (stage.y - y) / zoom, zoom };
    // Nothing else places it.
    t.placed = Some(Camera { zoom: 0.0, ..t.edit.camera })
}
