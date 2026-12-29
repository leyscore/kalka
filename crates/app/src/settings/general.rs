// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Account and Preferences.
use super::bricks::{HANGS, card, drop, field, fold, hint, icon_word, part, press, row, switch};
use super::{Msg, Page, msg};
use crate::person::readable;
use crate::{Kalka, t};
use kalka_prefs::{Animations, Theme};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Ink, Item, Painter, Path, Rect, Ui, bx, txt};

type View<'u, 'a> = &'u mut Ui<'a, crate::Msg>;

// ---- account

const SEEN_W: f32 = 280.0;

pub fn account<'a>(k: &'a Kalka, ui: View<'_, 'a>, wide: f32) {
    ui.col("person", bx().fill_w().pads(HANGS, 0.0, HANGS, 36.0), |ui| person(k, ui, wide));
    part(ui, "Files for several people", "Two ways to share them: a Kalka server, where you work together, or a storage you already have.", |ui| {
        super::server::entry_of_it(k, ui);
        super::storage::entry_of_it(k, ui);
        super::server::more_of_it(k, ui)
    });
    super::phone::view(k, ui)
}
fn person<'a>(k: &'a Kalka, ui: View<'_, 'a>, wide: f32) {
    card(ui, "card", |ui| {
        ui.row("in", bx().fill_w(), |ui| {
            ui.row("me", bx().fill_w().gap(16.0).pads(20.0, 20.0, 20.0, 20.0), |ui| {
                ui.row("photo", bx().size(64.0, 64.0).round(32.0).hover(FIELD), |ui| k.my_face(ui, 64.0)).on_click(msg(Msg::Photo)).tip(t("Change photo"), "");
                ui.col("name", bx().fill_w().gap(6.0), |ui| {
                    ui.text(t("Your name"), txt(13.0).medium().line(18.0));
                    field(ui, "name", &k.own.prefs.name, hint(k.guest_name()), 0.0, Msg::Name, false);
                    ui.text(t("What others read next to your cursor when you work together."), txt(12.0).color(INK_MUTED).line(17.0).wrap().fill());
                    ui.row("buttons", bx().fill_w().gap(14.0).wrap(4.0).pads(0.0, 8.0, 0.0, 0.0), |ui| {
                        icon_word(ui, Icon::PictureUp, "Change photo", INK, msg(Msg::Photo));
                        icon_word(ui, Icon::Dice, "New pixel avatar", INK, msg(Msg::Creature));
                        if k.photo.is_some() {
                            icon_word(ui, Icon::Trash, "Remove photo", INK, msg(Msg::NoPhoto))
                        }
                    });
                    if let Some(p) = k.photo.problem {
                        ui.text(t(p), txt(13.0).color(DANGER).line(18.0).wrap().fill());
                    }
                });
            });
            if wide >= 640.0 {
                seen(k, ui)
            }
        });
    });
}

/// The person's cursor with their name, as it moves in a shared room.
fn seen<'a>(k: &'a Kalka, ui: View<'_, 'a>) {
    let color = readable(k.my_color());
    ui.stack("seen", bx().w(SEEN_W).fill_h().bg(CANVAS).rounds([0.0, 11.0, 11.0, 0.0]).clip(), |ui| {
        ui.paint("dots", bx().fill(), move |p, r| {
            for y in 0..(r.h / 14.0) as usize {
                for x in 0..(r.w / 14.0) as usize {
                    p.fill(Rect::new(r.x + x as f32 * 14.0 + 6.5, r.y + y as f32 * 14.0 + 6.5, 1.0, 1.0), INK.fade(0.16))
                }
            }
            arrow(p, Rect::new(r.x + 72.0, r.y + 58.0, 18.0, 18.0), Ink::WHITE);
            arrow(p, Rect::new(r.x + 74.5, r.y + 60.5, 13.0, 13.0), color)
        });
        ui.row("title", bx().pads(15.0, 12.0, 0.0, 0.0), |ui| {
            ui.text(t("How teammates see you"), txt(12.0).color(INK_MUTED));
        });
        ui.row("tag", bx().h(26.0).max_w(SEEN_W - 100.0).mid().gap(6.0).pads(4.0, 0.0, 8.0, 0.0).rounds([2.0, 6.0, 6.0, 6.0]).bg(color).shadow(2.0, 6.0, 0.2).float(Float::At(86.0, 74.0)), |ui| {
            ui.row("face", bx().size(16.0, 16.0).round(8.0).bg(Ink::WHITE), |ui| k.my_face(ui, 16.0));
            ui.text(k.my_name(), txt(13.0).medium().color(Ink::WHITE));
        });
    });
}

/// The pointer of someone in a room, its tip at the top left corner.
fn arrow(p: &mut Painter, r: Rect, ink: Ink) {
    const ID: u64 = 0x6172_726f_7700;
    p.text.drawing(p.scene, ID, r, ink.of(p.light), |side| {
        let mut a = Path::default();
        a.move_to(0.0, 0.0);
        a.line_to(side, side * 0.44);
        a.line_to(side * 0.58, side * 0.56);
        a.line_to(side * 0.4, side);
        a.close();
        a
    })
}

// ---- preferences

pub fn preferences<'a>(k: &'a Kalka, ui: View<'_, 'a>, wide: f32) {
    let p = &k.own.prefs;
    crate::former::offer_work(k, ui);
    part(ui, "Theme", "For the app only: a design keeps its own colors.", |ui| {
        ui.row("themes", bx().fill_w().gap(12.0).pad_xy(HANGS - 4.0, 0.0), |ui| {
            for (theme, words) in [(Theme::Light, "Light"), (Theme::Dark, "Dark"), (Theme::Auto, "Auto")] {
                let on = p.theme == theme;
                ui.col(words, bx().fill_w().gap(4.0), |ui| {
                    // The edge of the one that is on goes around the small window.
                    ui.stack("edge", bx().fill_w().pad(2.0).round(13.0).border_w(2.0).border(if on { ACCENT } else { Ink::CLEAR }), |ui| {
                        ui.paint("window", bx().fill_w().h(132.0), move |p, r| small_window(p, r, theme));
                    });
                    ui.row("name", bx().h(24.0).mid().pads(4.0, 0.0, 0.0, 0.0), |ui| {
                        ui.text(t(words), if on { txt(14.0).medium() } else { txt(14.0).color(INK_MUTED) });
                    });
                })
                .on_click(msg(Msg::Theme(theme)));
            }
        });
        ui.space(8.0);
        row(ui, "Language", "What Kalka speaks to you.", |ui| {
            let name = |l: &str| crate::words::LANGUAGES.iter().find(|x| x.0 == l).map_or(t("Same as the computer"), |x| x.1);
            drop(ui, k, "language", name(&p.language), 0.0, || {
                let mut v = vec![Item::new(t("Same as the computer"), msg(Msg::Language(""))).on(p.language.is_empty()), Item::LINE];
                v.extend(crate::words::LANGUAGES.iter().map(|(l, name)| Item::new(*name, msg(Msg::Language(l))).on(p.language == *l)));
                v
            })
        });
        row(ui, "Animations", "Turn movement off if it tires or slows you.", |ui| {
            let words = |a| t(if a == Animations::Off { "Off" } else { "Follow system" });
            drop(ui, k, "animations", words(p.animations), 0.0, || [Animations::System, Animations::Off].map(|a| Item::new(words(a), msg(Msg::Animations(a))).on(p.animations == a)).into())
        });
    });
    if !kalka_here::BROWSER {
        part(ui, "AI in the editor", "The place AI takes in the editor.", |ui| super::agent::place(ui, p.with_ai, wide));
    }
    part(ui, "Under your hand", if kalka_here::is_mac() { "Command, held during a drag, turns snapping off." } else { "Control, held during a drag, turns snapping off." }, |ui| {
        switch(ui, "Snap to objects", "What you move finds the sides and the middle of its neighbors.", p.snap_objects, Msg::Flip(|p| &mut p.snap_objects));
        switch(ui, "Snap to geometry", "While you draw a path, its points find one another.", p.snap_points, Msg::Flip(|p| &mut p.snap_points));
        switch(ui, "Snap to pixel grid", "Places and sizes have no decimals, so edges stay sharp.", p.snap_pixels, Msg::Flip(|p| &mut p.snap_pixels));
        switch(ui, "Keep tool selected after use", "The tool stays in hand after each shape, until you take another.", p.keep_tool, Msg::Flip(|p| &mut p.keep_tool));
        row(ui, "Nudge amount", "The step of an arrow key, alone and with Shift.", |ui| {
            ui.row("both", bx().gap(8.0), |ui| {
                field(ui, "one", &p.nudge.to_string(), hint(""), 64.0, |s| Msg::Nudge(false, s), false);
                field(ui, "big", &p.big_nudge.to_string(), hint(""), 64.0, |s| Msg::Nudge(true, s), false);
            });
        });
        press(ui, t("Keyboard shortcuts"), t("Every command and its keys."), |ui| _ = ui.icon(Icon::Chevron, 14.0, INK_MUTED), msg(Msg::Show(Page::Shortcuts)))
    });
    fold(ui, k, |ui| {
        switch(ui, "Rename duplicated layers", "The copy of Card 1 is called Card 2.", p.number_copies, Msg::Flip(|p| &mut p.number_copies));
        switch(ui, "Page’s own background", "The canvas takes the color of the page, as it was saved in the file.", p.page_background, Msg::Flip(|p| &mut p.page_background));
        switch(ui, "Keep copies of unsaved work", "Kalka keeps a copy of unsaved work on this computer, and offers it back after a crash.", p.keep_unsaved, Msg::Flip(|p| &mut p.keep_unsaved));
    })
}

/// Kalka in small, in the greys of a theme whatever the one that is on.
fn small_window(p: &mut Painter, r: Rect, theme: Theme) {
    let tones = |light: bool| [GROUND, PANEL, PAGE, SEGMENT_FRAME].map(|c| Ink::from(c.of(light)));
    let radius = 9.0;
    let all = [(false, theme != Theme::Light), (true, theme != Theme::Dark)];
    for (light, _) in all.into_iter().filter(|a| a.1) {
        let half = theme == Theme::Auto;
        let part = match (half, light) {
            (false, _) => r,
            (true, true) => Rect::new(r.x, r.y, (r.w / 2.0).round(), r.h),
            (true, false) => Rect::new(r.x + (r.w / 2.0).round(), r.y, r.w - (r.w / 2.0).round(), r.h),
        };
        let [ground, side, page, frame] = tones(light);
        let left = if !half || light { radius } else { 0.0 };
        let right = if !half || !light { radius } else { 0.0 };
        p.scene.push_clip(part);
        p.scene.rounded(part, [left, right, right, left], ground.dark, 0.0, Ink::CLEAR.dark);
        p.round(Rect::new(r.x + 10.0, r.y + 26.0, 34.0, r.h - 37.0), 2.0, side);
        let w = Rect::new(r.x + 53.0, r.y + 26.0, r.w - 64.0, r.h - 37.0);
        p.round(w, 2.0, page);
        p.round(Rect::new(w.center().0 - 29.0, w.center().1 - 17.0, 58.0, 34.0), 2.0, frame);
        p.scene.pop_clip()
    }
    p.scene.rounded(r, [radius; 4], Ink::CLEAR.dark, 1.0, EDGE.of(p.light))
}
/// The artboard of the small window.
const SEGMENT_FRAME: Ink = Ink::new(0x3a3a3c, 0xe5e5e2);
