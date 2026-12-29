// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A brief said aloud: the person talks while they click on the layers they mean. It is one recording, cut
//! where other layers are shown; each piece is written down, corrected if need be, and the whole goes to the
//! agent. The sound stays in memory, and goes only to the service that writes it down.
use crate::bell::Tone;
use super::card::{Look, button};
use crate::agent::brief::{Moment, send};
use crate::voice;
use crate::{Kalka, t, words::say};
use kalka_doc::Id;
use kalka_net::Net;
use kalka_sys::mic::Mic;
use kalka_ui::theme::*;
use kalka_ui::{Field, Float, Icon, Rect, Ui, bx, txt};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError};

/// Layers shown this soon after others are what the person was reaching for.
const SAME: f32 = 0.9;
const W: f32 = 440.0;
/// From the edges of the canvas, and from the one with the tools.
const GAP: f32 = 12.0;
const FOOT: f32 = 84.0;
/// The bars of the meter, the middle one the highest.
const BARS: [f32; 5] = [0.45, 0.75, 1.0, 0.75, 0.45];

#[derive(Default)]
pub struct State {
    /// The document it is about, and what is done with it.
    now: Option<(u64, Does)>,
    said: Vec<Said>,
    /// The fields of another list are others.
    turn: u32,
}
struct Said {
    layers: Vec<Id>,
    page: usize,
    /// Where it begins in the recording.
    from: usize,
    words: String,
    /// The service could not write it down.
    lost: bool,
}
type Sounds = Arc<Vec<Vec<u8>>>;
/// The words of each sound there is, or why there are none at all.
type Written = Result<Vec<Result<String, String>>, String>;
enum Does {
    Listens(Mic),
    Writes(Net, Sounds, Receiver<Written>),
    /// Nothing could be written down, and why. What was said is still there to try again.
    Failed(Sounds, String),
    Review,
}

#[derive(Clone, Debug)]
pub enum Msg {
    /// Begins one, or ends the recording.
    Toggle,
    Again,
    Cancel,
    Type(usize, String),
    Drop(usize),
    /// Selects the layers of a moment.
    Show(usize),
    Send,
}
fn on(m: Msg) -> super::Msg {
    super::Msg::Brief(m)
}

impl State {
    fn end(&mut self) {
        if let Some((_, Does::Writes(net, ..))) = self.now.take() {
            net.stop()
        }
        self.said.clear()
    }
}

impl Kalka {
    /// The microphone is on for it.
    pub(crate) fn hears_brief(&self) -> bool {
        matches!(self.people.brief.now, Some((_, Does::Listens(_))))
    }
    /// It has the place over the tools.
    pub(crate) fn has_brief(&self) -> bool {
        self.people.brief.now.as_ref().is_some_and(|n| n.0 == self.now().care.id)
    }
    /// Begins to record one, or ends the recording.
    pub(crate) fn brief(&mut self) {
        update(self, Msg::Toggle)
    }
    /// The microphone hears this too: for tests.
    pub fn say_aloud(&self, sound: &[f32]) {
        if let Some((_, Does::Listens(mic))) = &self.people.brief.now {
            mic.hear(sound, 16_000)
        }
    }
    fn sees_brief(&self) -> bool {
        !self.settings.is_open() && !self.welcome.is_open() && !self.is_home() && !self.bare && self.playing().is_none() && !self.sees_variables() && !self.is_reading() && self.has_brief()
    }
    fn shown_now(&self, from: usize) -> Said {
        let e = &self.now().edit;
        Said { layers: e.picked().to_vec(), page: e.page, from, words: String::new(), lost: false }
    }
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Toggle => match &k.people.brief.now {
            None => {
                k.drop_dictation();
                if let Some(mic) = k.listen(crate::Msg::People(on(Msg::Toggle))) {
                    k.people.brief.said = vec![k.shown_now(0)];
                    k.people.brief.now = Some((k.now().care.id, Does::Listens(mic)))
                }
            }
            Some(_) if !k.has_brief() => k.notice = Some(t("Another document has a brief that was not sent.").into()),
            Some(_) => done(k),
        },
        Msg::Again => {
            if let Some((_, Does::Failed(sounds, _))) = &k.people.brief.now {
                let sounds = sounds.clone();
                write(k, sounds)
            }
        }
        Msg::Cancel => k.people.brief.end(),
        Msg::Type(i, words) => {
            if let Some(m) = k.people.brief.said.get_mut(i) {
                m.words = words
            }
        }
        Msg::Drop(i) => {
            let s = &mut k.people.brief;
            if i < s.said.len() {
                s.said.remove(i);
            }
            s.turn += 1;
            if s.said.is_empty() {
                s.end()
            }
        }
        Msg::Show(i) => {
            let Some((layers, page)) = k.people.brief.said.get(i).map(|m| (m.layers.clone(), m.page)) else { return };
            let t = k.now_mut();
            let there: Vec<Id> = layers.into_iter().filter(|l| t.edit.doc.has(*l)).collect();
            if there.is_empty() {
                return;
            }
            if page != t.edit.page && page < t.edit.doc.pages().len() {
                t.show_page(page)
            }
            t.edit.pick(there);
            t.look = true
        }
        Msg::Send => {
            let all: Vec<Moment> = k.people.brief.said.iter().filter(|m| !m.words.trim().is_empty()).map(|m| Moment { layers: m.layers.clone(), said: m.words.clone() }).collect();
            if !all.is_empty() && send(k, &all) {
                k.people.brief.end()
            }
        }
    }
}

/// The recording ends, and is written down.
fn done(k: &mut Kalka) {
    let Some((tab, Does::Listens(mic))) = k.people.brief.now.take_if(|n| matches!(n.1, Does::Listens(_))) else { return };
    let from: Vec<usize> = k.people.brief.said.iter().map(|m| m.from).collect();
    match mic.end_in(&from) {
        Ok(sounds) if sounds.iter().any(Option::is_some) => {
            // A moment without a word is none.
            let mut there = sounds.iter().map(Option::is_some);
            k.people.brief.said.retain(|_| there.next().unwrap_or(false));
            k.people.brief.now = Some((tab, Does::Review));
            write(k, Arc::new(sounds.into_iter().flatten().collect()))
        }
        Ok(_) => fail(k, t("No words were heard. Speak a little closer to the microphone.")),
        Err(e) => fail(k, voice::why(e)),
    }
}
fn fail(k: &mut Kalka, why: &str) {
    k.people.brief.end();
    k.say_so(Tone::Wrong, why.into())
}
fn write(k: &mut Kalka, sounds: Sounds) {
    let Some(tab) = k.people.brief.now.as_ref().map(|n| n.0) else { return };
    let does = match k.writer() {
        Some(writer) => {
            let (net, mine) = (writer.net.clone(), sounds.clone());
            let got = k.apart(move || writer.write(&mine.iter().map(Vec::as_slice).collect::<Vec<_>>()));
            Does::Writes(net, sounds, got)
        }
        // Its key was taken away meanwhile.
        None => Does::Failed(sounds, t("Your computer no longer has the key of this service.").into()),
    };
    k.people.brief.now = Some((tab, does))
}

/// Before each frame, whatever is on screen.
pub(super) fn follow(k: &mut Kalka) {
    let seen = k.people.brief.now.is_none() || !k.is_home() && k.sees_brief();
    let Some((tab, does)) = &k.people.brief.now else { return };
    let tab = *tab;
    if !k.tabs.iter().any(|t| t.care.id == tab) {
        // Its document was closed.
        return k.people.brief.end();
    }
    match does {
        Does::Listens(mic) => {
            if let Some(e) = mic.trouble() {
                return fail(k, voice::why(e));
            }
            // It never listens without showing it, and what was said until then is not lost.
            if mic.is_full() || !seen {
                return if mic.is_on() { done(k) } else { k.people.brief.end() };
            }
            let e = &k.now().edit;
            let Some(last) = k.people.brief.said.last().filter(|_| !e.is_busy()) else { return };
            if last.layers == e.picked() {
                return;
            }
            let (far, was) = (mic.far(), last.from);
            let same = mic.seconds(far - was) < SAME;
            let new = k.shown_now(if same { was } else { far });
            let said = &mut k.people.brief.said;
            if same {
                said.pop();
            }
            said.push(new)
        }
        Does::Writes(_, sounds, got) => {
            let r = match got.try_recv() {
                Ok(r) => r,
                Err(TryRecvError::Empty) => return,
                Err(TryRecvError::Disconnected) => Err(t("Dictation stopped before its end.").into()),
            };
            let all = r.and_then(|all| if all.iter().all(Result::is_err) { Err(all.into_iter().find_map(Result::err).unwrap_or_default()) } else { Ok(all) });
            let all = match all {
                Ok(all) => all,
                Err(why) => return k.people.brief.now = Some((tab, Does::Failed(sounds.clone(), why))),
            };
            let s = &mut k.people.brief;
            for (m, r) in s.said.iter_mut().zip(all) {
                m.lost = r.is_err();
                m.words = r.unwrap_or_default()
            }
            s.said.retain(|m| m.lost || !m.words.is_empty());
            s.turn += 1;
            s.now = Some((tab, Does::Review));
            if s.said.is_empty() {
                fail(k, t("No words were heard. Speak a little closer to the microphone."))
            }
        }
        Does::Failed(..) | Does::Review => {}
    }
}

pub(super) fn view(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, spot: Rect) {
    let Some((_, does)) = k.people.brief.now.as_ref().filter(|_| k.sees_brief()) else { return };
    // In the middle over the tools, as wide as it was in the last frame.
    let id = ui.id_of("brief");
    let was = ui.was_at(id).map_or((380.0, 44.0), |r| (r.w, r.h));
    ui.watch(id);
    let sight = k.now().panes.sight(spot);
    let x = sight.x - spot.x + ((sight.w - was.0) / 2.0).max(GAP);
    let y = sight.y - spot.y + (sight.h - FOOT - was.1).max(GAP);
    let look = bx().max_w(sight.w - 2.0 * GAP).round(12.0).bg(PANEL).border(EDGE).shadow(10.0, 24.0, 0.35).float(Float::At(x, y));
    if let Does::Review = does {
        ui.col("brief", look.w(W.min(sight.w - 2.0 * GAP)), |ui| review(k, ui, (sight.h - FOOT - 140.0).clamp(80.0, 400.0)));
        return;
    }
    ui.row("brief", look.h(44.0).mid().gap(10.0).pads(14.0, 0.0, 10.0, 0.0), |ui| match does {
        Does::Listens(mic) => listens(k, ui, mic),
        Does::Failed(_, why) => {
            ui.icon(Icon::Alert, 14.0, INK_MUTED);
            ui.row("why", bx().max_w(340.0), |ui| {
                ui.text(why.as_str(), txt(12.0));
            });
            button(ui, "cancel", t("Cancel"), Look::Bare, on(Msg::Cancel));
            button(ui, "again", t("Try again"), Look::Strong, on(Msg::Again))
        }
        _ => {
            ui.text(t("Writing what you said…"), txt(12.0).color(INK_MUTED));
            button(ui, "cancel", t("Cancel"), Look::Bare, on(Msg::Cancel))
        }
    });
}

fn listens(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, mic: &Mic) {
    if !mic.is_on() {
        ui.text(t("Turning the microphone on…"), txt(12.0).color(INK_MUTED));
        return button(ui, "cancel", t("Cancel"), Look::Bare, on(Msg::Cancel));
    }
    ui.again_in(0.07);
    let s = mic.seconds(mic.far()) as u32;
    ui.rect("on", bx().size(8.0, 8.0).round(4.0).bg(super::NEW));
    ui.row("time", bx().w(28.0), |ui| {
        ui.text(format!("{}:{:02}", s / 60, s % 60), txt(12.0).medium());
    });
    ui.row("voice", bx().h(18.0).mid().gap(2.0), |ui| {
        let loud = mic.level();
        for (i, b) in BARS.iter().enumerate() {
            ui.rect(("bar", i), bx().size(3.0, 3.0 + loud * b * 13.0).round(1.5).bg(if loud > 0.04 { ACCENT_TEXT } else { INK_FAINT }));
        }
    });
    let said = &k.people.brief.said;
    let names = said.last().map(|m| names(k, m)).unwrap_or_default();
    ui.row("shown", bx().h(28.0).max_w(300.0).mid().gap(6.0).pad_xy(8.0, 0.0).round(8.0).bg(FIELD), |ui| {
        ui.icon(Icon::Pointer, 12.0, INK_MUTED);
        let (words, ink) = if names.is_empty() { (t("Click a layer to show it, then talk about it").into(), INK_MUTED) } else { (say("Showing {0}", &[&names]), INK) };
        ui.text(words, txt(12.0).color(ink));
    });
    ui.row("ends", bx().mid().gap(4.0), |ui| {
        button(ui, "cancel", t("Cancel"), Look::Bare, on(Msg::Cancel));
        button(ui, "finish", t("Finish"), Look::Strong, on(Msg::Toggle))
    });
}
fn names(k: &Kalka, m: &Said) -> String {
    let d = &k.now().edit.doc;
    let all: Vec<String> = m.layers.iter().filter(|l| d.has(**l)).map(|l| d.layer_name(*l)).collect();
    all.join(", ")
}

fn review(k: &Kalka, ui: &mut Ui<'_, crate::Msg>, high: f32) {
    let s = &k.people.brief;
    ui.col("head", bx().fill_w().gap(2.0).pads(14.0, 14.0, 14.0, 10.0), |ui| {
        ui.text(t("Your brief"), txt(13.0).semibold());
        ui.text(t("Correct what was misheard, then send it."), txt(12.0).color(INK_MUTED));
    });
    ui.col("moments", bx().fill_w().max_h(high).gap(6.0).pad_xy(14.0, 0.0).scroll(), |ui| {
        for (i, m) in s.said.iter().enumerate() {
            ui.col((s.turn, i), bx().fill_w().round(8.0).bg(FIELD).pads(10.0, 6.0, 6.0, 8.0).gap(2.0), |ui| {
                ui.row("of", bx().fill_w().h(24.0).mid().gap(6.0), |ui| {
                    ui.text((i + 1).to_string(), txt(12.0).medium().color(INK_MUTED));
                    let names = names(k, m);
                    if names.is_empty() {
                        ui.text(t("Whole page"), txt(12.0).color(INK_MUTED).fill());
                    } else {
                        ui.row("layers", bx().h(20.0).max_w(320.0).mid().gap(4.0).pad_xy(6.0, 0.0).round(6.0).bg(ACCENT_SOFT), |ui| {
                            ui.icon(Icon::Pointer, 11.0, ACCENT_TEXT);
                            ui.text(names, txt(11.0).medium().color(ACCENT_TEXT));
                        })
                        .on_click(super::msg(on(Msg::Show(i))))
                        .tip(t("Show these layers"), "");
                        ui.push()
                    }
                    ui.small_button("drop", Icon::Close, false, super::msg(on(Msg::Drop(i)))).tip(t("Remove this moment"), "");
                });
                let hint = if m.lost { t("This could not be written down. Type what you said.") } else { "" };
                ui.field("words", &m.words, Field::new(txt(13.0).line(19.0)).multi().hint(hint).at(bx().fill_w().min_h(20.0))).on_text(move |w| super::msg(on(Msg::Type(i, w))));
            });
        }
    });
    let any = s.said.iter().any(|m| !m.words.trim().is_empty());
    ui.row("foot", bx().fill_w().h(52.0).mid().gap(6.0).pad_xy(14.0, 0.0), |ui| {
        ui.push();
        button(ui, "cancel", t("Cancel"), Look::Bare, on(Msg::Cancel));
        button(ui, "send", t("Send to the agent"), if any { Look::Strong } else { Look::Off }, on(Msg::Send))
    });
}
