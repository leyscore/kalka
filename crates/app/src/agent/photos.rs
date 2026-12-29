// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Photos beside the choices of a question about a look, with the person's key of Pexels or Unsplash. The
//! question is there at once, its photos come when they come: one that does not is not missed.
use super::State;
use crate::draw::finds;
use crate::{Kalka, person};
use kalka_gfx::Gpu;
use kalka_net::Net;
use kalka_prefs::Web;
use kalka_ui::theme::*;
use kalka_ui::{Picture, Rect, Ui, bx, txt};
use std::sync::mpsc::{Receiver, TryRecvError};

/// As it is shown, and how many pixels it has for each of these.
const W: f32 = 248.0;
const H: f32 = 112.0;
const DENSE: f32 = 2.0;

struct One {
    /// The choice it is beside.
    option: usize,
    pixels: Vec<u8>,
    by: String,
    shown: Option<Picture>,
}
/// Those of the question that waits.
#[derive(Default)]
pub(super) struct Photos {
    /// Words to look for, by the choice.
    pub wanted: Vec<(usize, String)>,
    coming: Vec<(usize, Net, Receiver<Option<(Vec<u8>, String)>>)>,
    all: Vec<One>,
}
impl Photos {
    /// The question is answered, or another one comes.
    pub fn clear(&mut self) {
        self.wanted.clear();
        self.coming.drain(..).for_each(|c| c.1.stop());
        self.all.clear()
    }
    fn give(&mut self, gpu: &mut Gpu, new: &mut Vec<Picture>) {
        for o in self.all.iter_mut().filter(|o| o.shown.is_none() && !o.pixels.is_empty()) {
            o.shown = gpu.add((W * DENSE) as u32, (H * DENSE) as u32, &std::mem::take(&mut o.pixels));
            new.extend(o.shown)
        }
    }
    pub fn view(&self, ui: &mut Ui<'_, crate::Msg>, option: usize) {
        let one = self.all.iter().find(|o| o.option == option);
        // Its place is kept from the start: a choice must not move under the pointer.
        if one.is_none() && !self.coming.iter().any(|c| c.0 == option) {
            return;
        }
        let (p, by) = (one.and_then(|o| o.shown), one.map_or(String::new(), |o| o.by.clone()));
        ui.col("photo", bx().fill_w().gap(4.0).pads(0.0, 4.0, 0.0, 6.0), |ui| {
            ui.paint("picture", bx().fill_w().h(H), move |c, r| {
                let k = (r.w / W).min(1.0);
                let r = Rect::new(r.x, r.y, W * k, H * k);
                match p {
                    Some(p) => c.scene.image(r, p, 6.0, 1.0),
                    None => c.scene.rounded(r, [6.0; 4], FIELD_HOVER.of(c.light), 0.0, kalka_ui::Color::CLEAR),
                }
            });
            ui.text(by, txt(11.0).line(14.0).color(INK_FAINT).fill());
        });
    }
}

pub(super) fn follow(k: &mut Kalka) {
    let can = k.own.prefs.pictures_in_questions && k.own.prefs.web != Web::Off;
    let who = finds::who(|s| k.has_key(s)).filter(|_| can);
    for i in 0..k.agents.chats.len() {
        for (option, words) in std::mem::take(&mut k.agents.chats[i].photos.wanted) {
            let Some(who) = who else { break };
            let (net, secrets, at) = (Net::new(), k.secrets.clone(), k.draw_address());
            let mine = net.clone();
            let find = move || {
                let key = secrets.read(who).ok()??;
                let (file, by) = finds::small(&mine, who, &key, &words, &at).ok()?;
                let i = person::decode(&file).ok()?;
                Some((i.resize_to_fill((W * DENSE) as u32, (H * DENSE) as u32, image::imageops::FilterType::Triangle).into_rgba8().into_raw(), by))
            };
            let got = k.apart(find);
            k.agents.chats[i].photos.coming.push((option, net, got))
        }
        let p = &mut k.agents.chats[i].photos;
        let all = &mut p.all;
        p.coming.retain(|(option, _, r)| match r.try_recv() {
            Ok(got) => {
                all.extend(got.map(|(pixels, by)| One { option: *option, pixels, by, shown: None }));
                false
            }
            Err(e) => e == TryRecvError::Empty,
        })
    }
}
/// Gives the pictures of the conversations to the graphics card, and takes back those no longer shown: of an
/// answered question, an old answer, a conversation that was deleted.
pub(crate) fn give(k: &mut Kalka, gpu: &mut Gpu) {
    let State { chats, drawn, .. } = &mut k.agents;
    drawn.retain(|p| {
        let is_kept = chats.iter().any(|c| c.changes.shown().chain(c.photos.all.iter().filter_map(|o| o.shown)).any(|o| o == *p));
        if !is_kept {
            gpu.free(*p)
        }
        is_kept
    });
    for c in chats {
        c.photos.give(gpu, drawn);
        c.changes.give(gpu, drawn)
    }
}
