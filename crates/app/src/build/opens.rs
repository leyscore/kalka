// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site on its way: Pebble draws a page, which takes the colours of the site once they are known, then its other pages
//! come beside it under their names, and the drawing becomes the page itself. What it shows is what really came, and
//! nothing waits for it.
use super::view::on;
use super::{Doing, Open, Step, Tool, board, tools};
use crate::design::ground;
use crate::{Kalka, t, words::say};
use kalka_style::Rgba;
use kalka_ui::theme::*;
use kalka_ui::{Color, Enter, Painter, Press, Rect, Ui, bx, txt};
use std::cell::Cell;

type U<'a> = Ui<'a, crate::Msg>;

/// The page as it is drawn, 640 wide; the rest is counted from there.
const WIDE: f32 = 640.0;
const HIGH: f32 = 470.0;
/// Pebble goes to a thing in this time, then draws it in that one.
const GOES: f32 = 0.16;
const DRAWS: f32 = 0.27;
/// Then it looks at each again, this long.
const LOOKS: f32 = 1.5;
/// The drawing takes the place of the page in this time.
const LANDS: f64 = 0.5;

#[derive(Clone, Copy, PartialEq)]
enum Of {
    Words,
    Faint,
    Picture,
    Button,
    Card,
}
type Part = ([f32; 4], f32, Of);
/// What Pebble draws in one go: its place, then what is in it.
const PARTS: [([f32; 4], &[Part]); 9] = [
    ([28.0, 22.0, 74.0, 14.0], &[([28.0, 22.0, 74.0, 14.0], 5.0, Of::Words)]),
    ([468.0, 24.0, 144.0, 10.0], &[([468.0, 24.0, 40.0, 10.0], 5.0, Of::Faint), ([520.0, 24.0, 40.0, 10.0], 5.0, Of::Faint), ([572.0, 24.0, 40.0, 10.0], 5.0, Of::Faint)]),
    ([328.0, 62.0, 284.0, 188.0], &[([328.0, 62.0, 284.0, 188.0], 10.0, Of::Picture)]),
    ([28.0, 88.0, 262.0, 54.0], &[([28.0, 88.0, 262.0, 22.0], 7.0, Of::Words), ([28.0, 120.0, 188.0, 22.0], 7.0, Of::Words)]),
    ([28.0, 160.0, 236.0, 26.0], &[([28.0, 160.0, 236.0, 9.0], 4.5, Of::Faint), ([28.0, 177.0, 196.0, 9.0], 4.5, Of::Faint)]),
    ([28.0, 206.0, 104.0, 32.0], &[([28.0, 206.0, 104.0, 32.0], 8.0, Of::Button)]),
    ([28.0, 286.0, 186.0, 154.0], &card(28.0)),
    ([227.0, 286.0, 186.0, 154.0], &card(227.0)),
    ([426.0, 286.0, 186.0, 154.0], &card(426.0)),
];
const fn card(x: f32) -> [Part; 4] {
    [([x, 286.0, 186.0, 154.0], 10.0, Of::Card), ([x + 10.0, 296.0, 166.0, 90.0], 6.0, Of::Picture), ([x + 10.0, 398.0, 104.0, 10.0], 5.0, Of::Words), ([x + 10.0, 416.0, 68.0, 8.0], 4.0, Of::Faint)]
}

/// Where the drawing was last, for the page to take its place.
#[derive(Default)]
pub struct Way {
    frame: Cell<Option<Rect>>,
    landed: Cell<Option<f64>>,
}

/// The colours of the site, for its pages before they are there.
#[derive(Clone, Copy)]
struct Tints {
    paper: Color,
    ink: Color,
    button: Color,
    pictures: (Color, Color),
}
fn tints(o: &Open) -> Option<Tints> {
    let all: Vec<Rgba> = o.site.colors.iter().filter_map(|c| Rgba::parse(&c.value)).filter(|c| c.a > 0.9).collect();
    let light = |c: &Rgba| 0.3 * c.r + 0.59 * c.g + 0.11 * c.b;
    let lively = |c: &Rgba| c.r.max(c.g).max(c.b) - c.r.min(c.g).min(c.b);
    // The first ones are those the site gives most weight to.
    let button = all.iter().copied().find(|c| lively(c) > 0.35);
    let most = |of: &dyn Fn(&Rgba) -> f32| all.iter().rev().copied().max_by(|a, b| of(a).total_cmp(&of(b)));
    let button = button.or_else(|| most(&lively).filter(|c| lively(c) > 0.15))?;
    let paper = most(&light).filter(|c| light(c) > 0.85).unwrap_or(Rgba { r: 1.0, g: 1.0, b: 1.0, a: 1.0 });
    let ink = most(&|c| -light(c)).filter(|c| light(c) < 0.4).unwrap_or(Rgba { r: 0.1, g: 0.1, b: 0.1, a: 1.0 });
    let mix = |a: Rgba, b: Rgba, v: f32| Rgba { r: a.r + (b.r - a.r) * v, g: a.g + (b.g - a.g) * v, b: a.b + (b.b - a.b) * v, a: 1.0 };
    let of = |c: Rgba| Color(u32::from_be_bytes([c.r, c.g, c.b, 1.0].map(|v| (v.clamp(0.0, 1.0) * 255.0).round() as u8)));
    Some(Tints { paper: of(paper), ink: of(ink), button: of(button), pictures: (of(mix(button, paper, 0.72)), of(mix(button, paper, 0.4))) })
}

fn smooth(v: f32) -> f32 {
    let v = v.clamp(0.0, 1.0);
    v * v * (3.0 - 2.0 * v)
}
fn mix(a: f32, b: f32, v: f32) -> f32 {
    a + (b - a) * v
}
fn between(a: Rect, b: Rect, v: f32) -> Rect {
    Rect::new(mix(a.x, b.x, v), mix(a.y, b.y, v), mix(a.w, b.w, v), mix(a.h, b.h, v))
}

/// The drawing, from the first to the last thing of it.
struct Page {
    /// Where it is, and how large 1 of it is.
    r: Rect,
    /// Seconds since Pebble began; what is not drawn by Pebble is there at once.
    time: Option<f32>,
    /// How far the colours of the site are in it.
    tint: f32,
    fade: f32,
}
impl Page {
    fn at(&self, [x, y, w, h]: [f32; 4]) -> Rect {
        let k = self.r.w / WIDE;
        Rect::new(self.r.x + x * k, self.r.y + y * k, w * k, h * k)
    }
    /// How far the thing of this rank is: 0 before, 1 once it is drawn. The page itself is the first.
    fn drawn(&self, rank: usize) -> f32 {
        self.time.map_or(1.0, |t| smooth((t - rank as f32 * (GOES + DRAWS) - GOES) / DRAWS))
    }
    fn paint(&self, p: &mut Painter, tints: Option<Tints>) {
        let (k, light) = (self.r.w / WIDE, p.light);
        // The grey one, then that of the site over it.
        let layers = [(None, 1.0), (tints, if tints.is_some() { self.tint } else { 0.0 })];
        for (tints, v) in layers {
            let fade = self.fade * v;
            // Once the page has its colours, nothing grey is left under them.
            if fade <= 0.0 || tints.is_none() && self.tint >= 1.0 {
                continue;
            }
            let there = self.drawn(0);
            let paper = tints.map_or(PAGE.of(light), |t| t.paper);
            p.scene.rounded(self.r, [10.0 * k; 4], paper.fade(fade * there), 0.0, Color::CLEAR);
            for (i, (_, parts)) in PARTS.iter().enumerate() {
                let there = self.drawn(i + 1);
                if there <= 0.0 {
                    continue;
                }
                for (at, round, of) in *parts {
                    let r = self.at(*at);
                    let ink = tints.map_or(INK.of(light), |t| t.ink);
                    let radii = [round * k; 4];
                    let fade = fade * there;
                    match (of, tints) {
                        (Of::Picture, Some(t)) => p.scene.gradient(r, radii, (t.pictures.0.fade(fade), t.pictures.1.fade(fade)), 0.0, Color::CLEAR),
                        (Of::Button, Some(t)) => p.scene.rounded(r, radii, t.button.fade(fade), 0.0, Color::CLEAR),
                        (Of::Card, _) => p.scene.rounded(r, radii, ink.fade(0.045 * fade), 0.0, Color::CLEAR),
                        (of, _) => {
                            let much = match of {
                                Of::Words => 0.2,
                                Of::Button => 0.26,
                                Of::Picture => 0.07,
                                _ => 0.11,
                            };
                            p.scene.rounded(r, radii, ink.fade(much * fade * if tints.is_some() && *of == Of::Words { 4.0 } else { 1.0 }), 0.0, Color::CLEAR)
                        }
                    }
                }
            }
        }
    }
    /// Pebble at work: what it draws grows under its cursor; once all is there, it looks at each again.
    fn pebble(&self, p: &mut Painter) {
        let Some(t) = self.time else { return };
        let place = |rank: usize| if rank == 0 { self.r } else { self.at(PARTS[rank - 1].0) };
        let one = GOES + DRAWS;
        let all = PARTS.len() + 1;
        let (rank, step) = ((t / one) as usize, t % one);
        let (from, now, there);
        if rank < all {
            let r = place(rank);
            from = if rank == 0 { (r.x - 60.0, r.y - 40.0) } else { let l = place(rank - 1); (l.right(), l.bottom()) };
            let go = smooth(step / GOES);
            there = smooth((step - GOES) / DRAWS);
            now = Rect::new(r.x, r.y, r.w * there, r.h * there);
            let at = if step < GOES { (mix(from.0, r.x, go), mix(from.1, r.y, go)) } else { (now.right(), now.bottom()) };
            if step >= GOES {
                frame(p, now, 1.0)
            }
            return cursor(p, at, smooth(t / 0.2))
        }
        // In an order that crosses the page.
        const ORDER: [usize; 6] = [3, 6, 4, 8, 7, 9];
        let since = t - all as f32 * one;
        let (n, step) = ((since / LOOKS) as usize, since % LOOKS);
        let to = place(ORDER[n % ORDER.len()]);
        let was = if n == 0 { place(all - 1) } else { place(ORDER[(n - 1) % ORDER.len()]) };
        let go = smooth(step / 0.5);
        let rest = |r: Rect| (r.x + r.w * 0.62, r.y + r.h * 0.6);
        let (a, b) = (if n == 0 { (was.right(), was.bottom()) } else { rest(was) }, rest(to));
        frame(p, to, smooth((step - 0.42) / 0.14) * (1.0 - smooth((step - LOOKS + 0.16) / 0.14)));
        cursor(p, (mix(a.0, b.0, go), mix(a.1, b.1, go)), 1.0)
    }
}
fn cursor(p: &mut Painter, at: (f32, f32), fade: f32) {
    crate::welcome::cursor(p, at, crate::welcome::PEBBLE.fade(fade), "Pebble", true, 1.0)
}
/// What is selected, as on the canvas.
fn frame(p: &mut Painter, r: Rect, fade: f32) {
    if fade <= 0.0 {
        return;
    }
    p.outline(r, 1.5, ACCENT.fade(fade));
    for (x, y) in [(r.x, r.y), (r.right(), r.y), (r.x, r.bottom()), (r.right(), r.bottom())] {
        let one = Rect::new(x - 3.5, y - 3.5, 7.0, 7.0);
        p.scene.rounded(one, [1.5; 4], Color::WHITE.fade(fade), 1.5, ACCENT.of(p.light).fade(fade))
    }
}

/// Which part of the way it is at, in plain words.
fn stage(o: &Open) -> String {
    let tool = Tool::of(&o.way.tool).map_or("", Tool::name);
    if o.is_doing(Doing::Installing) || o.installs {
        t("Installing its libraries. This can take a few minutes.").into()
    } else if o.platform.is_none() {
        if o.is(Tool::Folder) && !kalka_here::BROWSER { t("Reading the folder…").into() } else { say("Connecting to {0}…", &[&tool]) }
    } else if o.briefs.is_empty() {
        t("Looking for its pages…").into()
    } else {
        t("Bringing its home page…").into()
    }
}
/// In the place of the page there is not yet.
pub fn view<'a>(o: &'a Open, ui: &mut U<'a>) {
    let time = ui.since("way");
    let tint = ui.ease("tint", if tints(o).is_some() { 1.0 } else { 0.0 }, 0.7);
    let came = !o.briefs.is_empty();
    let beside: Vec<(String, f32)> = {
        let home = tools::bare(&o.site.address);
        let others = o.briefs.iter().filter(|b| b.id != "/" && b.address != "/" && (b.address.is_empty() || tools::bare(&b.address) != home)).take(4);
        others.enumerate().map(|(i, b)| (b.title.clone(), i as f32)).collect()
    };
    let since = if came { ui.since("pages").unwrap_or(9.0) } else { 0.0 };
    if time.is_some() {
        ui.again_in(0.0)
    }
    let tints = tints(o);
    let way = &o.opens;
    ui.paint("way", bx().fill(), move |p, r| {
        let side = (r.w * 0.5).min(WIDE).min((r.h - 190.0).max(120.0) * WIDE / HIGH);
        let high = side * HIGH / WIDE;
        let at = Rect::new(r.x + (r.w - side) / 2.0, r.y + ((r.h - high) / 2.0 - 34.0).max(44.0), side, high);
        way.frame.set(Some(at));
        let name = |p: &mut Painter, words: &str, r: Rect, fade: f32| {
            p.words_in(words, txt(12.0).color(INK_MUTED.fade(fade)).line(16.0), r.x, r.y - 22.0, r.w);
        };
        for (title, i) in &beside {
            // One on each side, then the next ones.
            let (turn, far) = (if *i as usize % 2 == 0 { 1.0 } else { -1.0 }, (*i as usize / 2 + 1) as f32);
            let v = smooth((since - i * 0.12) / 0.5);
            let there = at.moved(turn * (far * (side + 36.0) - (1.0 - v) * 60.0), 0.0);
            if v > 0.0 && there.right() > r.x && there.x < r.right() {
                let fade = v * if far > 1.0 { 0.5 } else { 0.85 };
                Page { r: there, time: Some((since - i * 0.12 - 0.2).max(0.0) * 3.0), tint: 0.0, fade }.paint(p, None);
                name(p, title, there, fade)
            }
        }
        let page = Page { r: at, time, tint, fade: 1.0 };
        page.paint(p, tints);
        name(p, t("Home page"), at, page.drawn(0));
        page.pebble(p)
    });
    ui.col("foot", bx().fill().center().justify(kalka_ui::Align::End).pads(20.0, 0.0, 20.0, 28.0), |ui| {
        // With the folder that was made, the card has the same room on each side.
        let made = matches!(o.make.as_ref().map(|m| &m.is), Some(super::make::Stand::Made(_)));
        let room = if made { [16.0; 4] } else { [18.0, 11.0, 12.0, 11.0] };
        ui.row("said", kalka_ui::sheet().mid().gap(14.0).pads(room[0], room[1], room[2], room[3]).round(14.0).bg(PAGE).max_w(560.0).enter(Enter::Rise), |ui| {
            // The words give way, never the button.
            ui.col("words", bx().fill_w().gap(1.0), |ui| {
                ui.text(say("Opening {0}…", &[&o.name()]), txt(14.0).medium().line(20.0));
                let words = stage(o);
                ui.col(&words, bx().enter(Enter::From(0.0, 5.0, 0.0)), |ui| {
                    ui.text(words.clone(), txt(13.0).color(INK_MUTED).line(18.0));
                });
                super::make::place(o, ui);
            });
            ui.press("stop", Press::new(t("Stop"), on(super::Msg::Stop)));
        });
    });
}

/// Over the canvas for a moment: the drawing goes to the place of the page, and lets it be seen.
pub fn lands(k: &Kalka, ui: &mut U, stage: Rect) {
    let Some(o) = k.site().filter(|o| o.step == Step::Ready) else { return };
    let Some(from) = o.opens.frame.get() else { return };
    let now = ui.time();
    let since = now - o.opens.landed.get().unwrap_or(now);
    if o.opens.landed.get().is_none() {
        o.opens.landed.set(Some(now))
    }
    if ui.is_calm() || since >= LANDS {
        return o.opens.frame.set(None);
    }
    ui.again_in(0.0);
    let tab = k.now();
    let to = tab.canvas.as_ref().zip(board(&tab.edit.doc)).and_then(|(c, b)| c.rect_of(&tab.edit.doc, b)).map(|r| tab.edit.camera.rect_to_view(r).moved(stage.x, stage.y));
    let (v, tints) = ((since / LANDS) as f32, tints(o));
    let ground = ground(k);
    ui.paint("lands", bx().size(stage.w, stage.h).float(kalka_ui::Float::Window(stage.x, stage.y)), move |p, r| {
        p.scene.push_clip(r);
        p.fill(r, ground.fade(1.0 - smooth(v / 0.6)));
        // Its width and its top are those of the page, which goes on lower.
        let to = to.map_or(from, |t| Rect::new(t.x, t.y, t.w, t.w * HIGH / WIDE));
        Page { r: between(from, to, smooth(v / 0.75)), time: None, tint: 1.0, fade: 1.0 - smooth((v - 0.45) / 0.55) }.paint(p, tints);
        p.scene.pop_clip()
    });
}
