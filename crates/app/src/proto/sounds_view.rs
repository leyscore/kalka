// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How the sounds of the film show: their waves on lines under the scenes, with how loud they are drawn over them,
//! and the one that was chosen in the Prototype tab.
use super::edits::Pick;
use super::panel::{beside, section};
use super::sounds::{Known, Msg, Part, height_of};
use super::timeline::{Grip, Line};
use super::timeline_view::{Lane, gesture};
use crate::shell::Pop;
use crate::{Kalka, t};
use kalka_proto::scenes::{Scenes, Sound};
use kalka_sound::WAVES;
use kalka_ui::theme::*;
use kalka_ui::{Button, Cursor, Edit, Float, Icon, Item, Look, Painter, Rect, Ui, bx, txt};

type U<'a> = Ui<'a, crate::Msg>;
const fn msg(m: Msg) -> crate::Msg {
    crate::Msg::Proto(super::Msg::Sounds(m))
}

const ROW: f32 = 46.0;
const CLIP: f32 = 38.0;
/// How many lines are in sight at once.
const MOST: u32 = 3;
/// Between the ends of a clip and the line of how loud it is.
const EDGE: f32 = 5.0;
const DOT: f32 = 8.0;
/// The ground and the wave of a line: one line after the other has each.
const INKS: [(Ink, Ink); 3] = [(Ink::new(0x35275f, 0xe7e0fb), Ink::new(0xa78bfa, 0x7c5cdb)), (Ink::new(0x17454a, 0xd3eff0), Ink::new(0x4fc3cb, 0x1c8f99)), (Ink::new(0x4f3a17, 0xf8e8cc), Ink::new(0xe3a94a, 0xb3771a))];

/// How much of the panel they take.
pub(super) fn high(s: &Scenes) -> f32 {
    if s.sounds.is_empty() { 0.0 } else { s.lines().min(MOST) as f32 * ROW }
}

pub(super) fn lines<'a>(k: &'a Kalka, ui: &mut U<'a>, l: &'a Line, lane: Lane) {
    let s = l.film();
    if s.sounds.is_empty() || l.scene().is_none() {
        return;
    }
    let n = s.lines();
    let on = match l.grip {
        Some(Grip::Sound(i)) => s.sounds.get(i).map(|x| (x.line as usize, i as u64)),
        _ => None,
    };
    ui.list("sounds", bx().fill_w().h(n.min(MOST) as f32 * ROW), n as usize, ROW, on, |ui, line| {
        let all = || s.sounds.iter().enumerate().filter(move |x| x.1.line as usize == line);
        ui.row(("line", line), bx().fill_w().h(ROW), |ui| {
            ui.row("name", bx().w(lane.names).fill_h().mid().gap(8.0).pads(12.0, 0.0, 8.0, 0.0), |ui| {
                ui.icon(Icon::Sound, 14.0, INK_MUTED);
                ui.text(all().next().map_or("", |x| &x.1.name), txt(13.0).fill());
            });
            ui.stack("lane", bx().fill().clip(), |ui| {
                for (i, x) in all() {
                    clip(k, ui, l, i, x, lane)
                }
            });
        });
    });
}
/// Where the line of a loudness is in a clip.
fn level(loud: f32) -> f32 {
    EDGE + (1.0 - height_of(loud)) * (CLIP - 2.0 * EDGE)
}
fn clip<'a>(k: &'a Kalka, ui: &mut U<'a>, l: &Line, i: usize, s: &'a Sound, lane: Lane) {
    let (on, by) = (l.grip == Some(Grip::Sound(i)), lane.by());
    let over = l.film().ends();
    let ends = s.ends().min(over).max(s.at);
    let (a, b) = (lane.x(s.at as f32), lane.x(ends as f32));
    let w = (b - a).max(4.0);
    let known = k.proto.sounds.known(&s.file);
    let heard = if let Some(Known::Is(h)) = known { Some(h.clone()) } else { None };
    let is_not = matches!(known, Some(Known::Not));
    let (ground, ink) = INKS[s.line as usize % INKS.len()];
    let drag = move |part: Part| move |p: kalka_ui::Pointer| (p.button == Button::Left && gesture(p.act)).then(|| msg(Msg::Drag(i, part, p, by, (CLIP - 2.0 * EDGE, ROW))));
    let at = Pop::Proto(Pick::Sound(i));
    ui.stack(("sound", i), bx().size(w, CLIP).float(Float::At(a, (ROW - CLIP) / 2.0)), |ui| {
        let hot = on || ui.hot() || ui.held();
        ui.paint("wave", bx().fill().round(8.0).bg(ground).clip(), move |p, r| {
            let Some(h) = &heard else { return p.fill(Rect::new(r.x + 8.0, r.center().1 - 0.5, (r.w - 16.0).max(0.0), 1.0), ink.fade(if is_not { 0.3 } else { 0.7 })) };
            wave(p, r, &h.wave, s, over, by, ink)
        })
        .tip(&*s.name, if is_not { t("This file has no sound Kalka can read") } else { "" })
        .cursor(Cursor::Grab)
        .on_right(move |_| crate::Msg::Pop(Some(at)))
        .on_pointer(drag(Part::Whole));
        if on || hot {
            ui.rect("ring", bx().fill().round(8.0).border_w(if on { 2.0 } else { 1.0 }).border(if on { ACCENT } else { ink.fade(0.7) }).float(Float::At(0.0, 0.0)));
        }
        let y = level(s.loud);
        let (rise, fall) = (s.rise as f32 / by, w - s.fall as f32 / by);
        // Nothing is drawn over a sound that is as its file, until someone comes to it.
        if hot || s.rise > 0 || s.fall > 0 || s.loud != 1.0 {
            ui.paint("loud", bx().fill().clip().float(Float::At(0.0, 0.0)), move |p, r| {
                let foot = CLIP - EDGE + 2.0;
                let points = [(0.0, if s.rise > 0 { foot } else { y }), (rise, y), (fall, y), (w, if s.fall > 0 { foot } else { y })];
                for two in points.windows(2) {
                    p.line((r.x + two[0].0, r.y + two[0].1), (r.x + two[1].0, r.y + two[1].1), 1.5, INK.fade(0.9))
                }
            });
        }
        if w > 40.0 {
            ui.row("level", bx().size((fall - rise - 2.0 * DOT).max(0.0), 10.0).float(Float::At(rise + DOT, y - 5.0)), |_| {}).cursor(Cursor::SizeY).on_pointer(drag(Part::Loud));
        }
        for (part, x, side) in [(Part::Start, 0.0, "start"), (Part::End, w - 7.0, "end")] {
            ui.row(side, bx().size(7.0, CLIP).float(Float::At(x, 0.0)), |_| {}).cursor(Cursor::SizeX).on_pointer(drag(part));
        }
        if hot && w > 40.0 {
            for (part, x, words) in [(Part::Rise, rise.max(DOT), "Fades in"), (Part::Fall, fall.min(w - DOT), "Fades out")] {
                ui.row(words, bx().size(14.0, 14.0).center().float(Float::At(x - 7.0, y - 7.0)), |ui| {
                    ui.rect("dot", bx().size(DOT, DOT).round(DOT / 2.0).bg(Ink::WHITE).border_w(1.0).border(ink));
                })
                .tip(t(words), "")
                .cursor(Cursor::SizeX)
                .on_pointer(drag(part));
            }
        }
        if k.pop == Some(at) {
            let here = l.time() > s.at as f32 && l.time() < ends as f32;
            let all = vec![Item::new(t("Split at the playhead"), msg(Msg::Split(i))).icon(Icon::Cut).off(!here), Item::LINE, Item::new(t("Delete"), msg(Msg::Remove(i))).danger()];
            ui.menu("menu", Float::Above(4.0), 184.0, all, crate::Msg::Pop(None))
        }
    });
}
/// Its bars are as high as what is heard, not as what is in the file.
fn wave(p: &mut Painter, r: Rect, all: &[u8], s: &Sound, over: u32, by: f32, ink: Ink) {
    const BAR: f32 = 3.0;
    let (cy, most) = (r.center().1, r.h / 2.0 - 3.0);
    let of = |ms: f32| (((ms + s.from as f32) * WAVES as f32 / 1000.0) as usize).min(all.len());
    for i in 0..(r.w / BAR) as usize {
        let ms = i as f32 * BAR * by;
        let (a, b) = (of(ms), of(ms + BAR * by));
        let peak = all[a..b.max(a + 1).min(all.len()).max(a)].iter().copied().max().unwrap_or(0);
        let loud = s.loud_at(s.at as f32 + ms + BAR * by / 2.0, over);
        let half = (f32::from(peak) / 255.0 * loud * most).clamp(0.75, most);
        p.round(Rect::new(r.x + i as f32 * BAR + 0.5, cy - half, BAR - 1.2, 2.0 * half), 0.9, ink)
    }
}

/// The sound that was chosen, in the Prototype tab. `false` when none is.
pub(super) fn chosen<'a>(k: &'a Kalka, ui: &mut U<'a>) -> bool {
    let Some(l) = k.timeline() else { return false };
    let Some(Grip::Sound(i)) = l.grip else { return false };
    let Some(s) = l.film().sounds.get(i) else { return false };
    ui.about(("sound", i), |ui| {
        section(ui, "Sound", |_| {}, |ui| {
            ui.text(&*s.name, txt(13.0).color(INK_MUTED).fill());
            beside(ui, "Volume", |ui| _ = ui.value("loud", &format!("{:.0}", s.loud * 100.0), Look { unit: "%", ..Look::default() }, |e: Edit| msg(Msg::Loud(e))));
            beside(ui, "Fades in", |ui| _ = ui.value("rise", &s.rise.to_string(), Look { unit: "ms", ..Look::default() }, |e: Edit| msg(Msg::Rise(e))));
            beside(ui, "Fades out", |ui| _ = ui.value("fall", &s.fall.to_string(), Look { unit: "ms", ..Look::default() }, |e: Edit| msg(Msg::Fall(e))))
        })
    });
    true
}
