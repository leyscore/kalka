// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An instance beside what an update makes of it. The document is not touched before one says so.
use super::super::Pick;
use super::super::bits::*;
use super::{Outdated, bring_up, say_it, shown};
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, t};
use kalka_canvas::{Load, STACK, Shot};
use kalka_gfx::Gpu;
use kalka_parts::library;
use kalka_ui::theme::*;
use kalka_ui::{Act, Icon, Picture, Rect, bx, txt};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError, channel};

#[derive(Clone, Copy, Debug)]
pub enum Msg {
    /// The instance after, or before.
    Go(bool),
    /// One over the other, or side by side.
    Over(bool),
    /// How much the new one covers the old.
    Cover(f32),
    One,
    All,
    Back,
}
fn look(m: Msg) -> crate::Msg {
    say_it(super::Msg::Look(m))
}

/// The longest side of a picture, in pixels.
const SIDE: f32 = 900.0;
type Pixels = Option<(u32, u32, Vec<u8>)>;

pub struct Review {
    of: Outdated,
    /// The place of the instance shown.
    at: usize,
    over: bool,
    cover: f32,
    /// As it is, and as it would be.
    pictures: [Option<Picture>; 2],
    /// The new version has no such variant.
    falls: bool,
    /// The instance the pictures are of.
    drawn: Option<usize>,
    work: Option<Receiver<[Pixels; 2]>>,
}
impl Review {
    pub fn free(self, gpu: &mut Gpu) {
        for p in self.pictures.into_iter().flatten() {
            gpu.free(p)
        }
    }
}

pub(super) fn open(k: &mut Kalka, i: usize) {
    let Some(of) = k.parts.books.listed(k).find(|x| x.0 == i).map(|x| Outdated { instances: x.2, ..x.1.clone() }) else { return };
    k.parts.books.review = Some(Review { of, at: 0, over: false, cover: 0.5, pictures: [None; 2], falls: false, drawn: None, work: None });
    k.pop = Some(Pop::Parts(Pick::Review))
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    let Some(r) = &mut k.parts.books.review else { return };
    match m {
        Msg::Go(on) => r.at = if on { (r.at + 1).min(r.of.instances.len() - 1) } else { r.at.saturating_sub(1) },
        Msg::Over(on) => r.over = on,
        Msg::Cover(c) => r.cover = c,
        Msg::Back => k.pop = None,
        Msg::One | Msg::All => {
            let mut o = r.of.clone();
            if matches!(m, Msg::One) {
                o.instances = vec![o.instances[r.at]]
            }
            let label = say("Update {0}", &[&o.name]);
            bring_up(k, vec![o], vec![], &label, super::Msg::Look(m));
            // Not done yet when the version is still being read.
            if k.parts.books.waits.is_empty() {
                k.pop = None
            }
        }
    }
}

/// Has both pictures drawn, on another thread.
pub(super) fn follow(k: &mut Kalka, gpu: &mut Gpu) {
    if !shown(k, Pick::Review) {
        return;
    }
    let wake = k.wake.clone();
    let b = &mut k.parts.books;
    let Some(r) = &b.review else { return };
    let (library, instance) = (r.of.library.clone(), r.of.instances[r.at]);
    let Some(latest) = b.latest_of(&library).map(|i| i.id.clone()) else { return };
    b.want(&library, &latest, &wake);
    let Some(mut r) = b.review.take() else { return };
    if let Some(w) = &r.work {
        match w.try_recv() {
            Ok(came) => {
                for (to, new) in r.pictures.iter_mut().zip(came) {
                    if let Some(p) = to.take() {
                        gpu.free(p)
                    }
                    *to = new.and_then(|(w, h, px)| gpu.add(w, h, &px))
                }
                r.work = None
            }
            Err(TryRecvError::Disconnected) => r.work = None,
            Err(TryRecvError::Empty) => {}
        }
    }
    if r.work.is_none() && r.drawn != Some(r.at) && let Some(book) = b.book(&library, &latest) {
        let tab = &mut k.tabs[k.tab];
        let (files, added) = (tab.files.clone(), book.pictures.clone());
        let load: Load = Arc::new(move |f| files.data(f).or_else(|| added.get(f).map(|b| b.to_vec().into())));
        let d = &mut tab.edit.doc;
        if d.has(instance) {
            let now = Shot::alone(d, instance, load.clone());
            // Tried in the document, and taken back before anyone sees it.
            d.begin("Preview");
            if let Some(to) = library::borrow(d, &book.version, &r.of.key) {
                r.falls = library::lacks_variant(d, instance, to);
                library::move_instances(d, &[instance], to);
            }
            d.follow();
            d.tend();
            let new = Shot::alone(d, instance, load);
            d.cancel();
            let (tell, got) = channel();
            let draw = move || {
                if tell.send([now, new].map(|s| s.open().small(SIDE))).is_ok() {
                    wake()
                }
            };
            r.work = kalka_here::thread::Builder::new().stack_size(STACK).spawn(draw).is_ok().then_some(got)
        }
        r.drawn = Some(r.at)
    }
    b.review = Some(r)
}

// ---- the window

pub(super) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let Some(r) = &k.parts.books.review else { return };
    let (w, h) = ui.window();
    let n = r.of.instances.len();
    ui.dialog_held("review", (w - 80.0).min(920.0), CLOSE, false, |ui| {
        ui.dialog_head(&say("Update {0}", &[&r.of.name]), "", look(Msg::Back));
        if r.falls {
            ui.row("falls", bx().fill_w().h(36.0).mid().gap(8.0).pad_xy(20.0, 0.0).bg(FIELD), |ui| {
                ui.icon(Icon::Help, 14.0, INK_MUTED);
                ui.text(t("The new version has no such variant: its default one takes over."), txt(12.0).color(INK_LABEL).fill());
            });
        }
        ui.stack("stage", bx().fill_w().h((h - 280.0).clamp(200.0, 460.0)).bg(PAGE), |ui| {
            if r.over {
                ui.stack("both", bx().fill(), |ui| {
                    side(ui, r, 0, 1.0, "");
                    side(ui, r, 1, r.cover, "");
                });
            } else {
                ui.row("both", bx().fill(), |ui| {
                    side(ui, r, 0, 1.0, t("Now"));
                    ui.rect("edge", bx().w(1.0).fill_h().bg(LINE));
                    side(ui, r, 1, 1.0, t("After"));
                });
            }
        });
        ui.row("how", bx().fill_w().h(48.0).mid().gap(12.0).pad_xy(20.0, 0.0), |ui| {
            ui.row("which", bx().h(28.0), |ui| {
                ui.segments("s", |ui| {
                    ui.segment("side", t("Side by side"), !r.over, look(Msg::Over(false)));
                    ui.segment("over", t("Stacked"), r.over, look(Msg::Over(true)));
                });
            });
            if r.over {
                let c = r.cover;
                ui.stack("cover", bx().size(140.0, 16.0), |ui| {
                    ui.paint("track", bx().fill(), move |p, r| {
                        let y = r.y + 6.0;
                        p.round(Rect::new(r.x, y, r.w, 4.0), 2.0, FIELD_HOVER);
                        p.round(Rect::new(r.x, y, r.w * c, 4.0), 2.0, ACCENT);
                        p.round(Rect::new(r.x + (r.w - 12.0) * c, r.y + 2.0, 12.0, 12.0), 6.0, Ink::WHITE)
                    });
                })
                .on_drag(|p| matches!(p.act, Act::Down | Act::Drag).then(|| look(Msg::Cover((p.x / p.rect.w).clamp(0.0, 1.0)))));
                ui.text(format!("{} %", (c * 100.0).round()), txt(12.0).color(INK_MUTED));
            }
            ui.push();
            if n > 1 {
                ui.small_button("before", Icon::ChevronLeft, false, look(Msg::Go(false))).tip(t("Previous instance"), "");
                ui.text(say("{0} of {1}", &[&(r.at + 1).to_string(), &n.to_string()]), txt(12.0).color(INK_MUTED));
                ui.small_button("after", Icon::Chevron, false, look(Msg::Go(true))).tip(t("Next instance"), "");
            }
        });
        ui.row("foot", bx().fill_w().h(56.0).mid().gap(8.0).pad_xy(20.0, 0.0), |ui| {
            ui.push();
            ui.text_button("no", t("Back"), false, look(Msg::Back));
            if n > 1 {
                ui.text_button("one", t("Update this one"), false, look(Msg::One));
            }
            let all = if n > 1 { say("Update {0} instances", &[&n.to_string()]) } else { t("Update").into() };
            ui.text_button("all", &all, true, look(Msg::All));
        });
    })
}

fn side(ui: &mut U, r: &Review, i: usize, alpha: f32, name: &str) {
    beside(ui, i, r.pictures[i], None, alpha, name)
}
/// A picture in its half of a window, under its name. `lit` is what to show in it, from 0 to 1 each way.
pub(in crate::parts) fn beside(ui: &mut U, i: usize, picture: Option<Picture>, lit: Option<Rect>, alpha: f32, name: &str) {
    ui.stack(("side", i), bx().fill(), |ui| {
        if let Some(p) = picture {
            ui.col("room", bx().fill().pad(36.0), |ui| {
                ui.paint("picture", bx().fill(), move |c, r| {
                    // As large as on the canvas at most.
                    let k = (r.w / p.w as f32).min(r.h / p.h as f32).min(0.5);
                    let (w, h) = (p.w as f32 * k, p.h as f32 * k);
                    c.scene.image(Rect::new(r.x + (r.w - w) / 2.0, r.y + (r.h - h) / 2.0, w, h), p, 0.0, alpha);
                    if let Some(l) = lit {
                        let (x, y) = (r.x + (r.w - w) / 2.0, r.y + (r.h - h) / 2.0);
                        c.outline(Rect::new(x + l.x * w, y + l.y * h, l.w * w, l.h * h).grown(2.0), 2.0, ACCENT)
                    }
                });
            });
        }
        if !name.is_empty() {
            ui.row("name", bx().pad(12.0), |ui| {
                ui.text(name.to_string(), txt(12.0).medium().color(INK_MUTED));
            });
        }
    });
}
