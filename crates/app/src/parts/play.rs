// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The playground of a component: an instance that is in no page, whose properties one tries. The document
//! only changes when the instance is put in the design.
use super::Pick;
use super::bits::*;
use super::component::yes_and_no;
use crate::shell::Pop;
use crate::{Kalka, t};
use kalka_canvas::{Load, STACK, Shot};
use kalka_doc::{Doc, Id, NONE, name, px_text};
use kalka_gfx::Gpu;
use kalka_parts as parts;
use kalka_parts::{PropertyKind, Set};
use kalka_ui::theme::*;
use kalka_ui::{Edit, Float, Item, Look, Picture, Rect, bx, title};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, TryRecvError, channel};

#[derive(Clone, Debug)]
pub enum Msg {
    Open(Id),
    /// A property, by its id, and what it is worth now.
    Set(String, String),
    Width(Option<f32>),
    /// The ground behind it is light.
    Light(bool),
    /// Everything as the component has it.
    Again,
    /// Puts it in the design as it is here.
    Insert,
}
fn msg(m: Msg) -> crate::Msg {
    super::bits::msg(super::Msg::Play(m))
}

const SIDE: f32 = 880.0;
/// Pixels, and how large it is on a canvas.
type Seen = Option<((u32, u32, Vec<u8>), (f32, f32))>;

/// One property as the instance has it.
struct Line {
    id: String,
    name: String,
    kind: PropertyKind,
    value: String,
    options: Vec<String>,
}

pub(super) struct Play {
    of: Id,
    /// What was set, in the order it was.
    set: Vec<(String, String)>,
    width: Option<f32>,
    light: bool,
    lines: Vec<Line>,
    picture: Option<(Picture, (f32, f32))>,
    /// It has to be drawn again.
    stale: bool,
    /// Of the document when it was drawn.
    rev: u64,
    work: Option<Receiver<Seen>>,
}

/// An instance with these values, nowhere yet.
fn make(d: &mut Doc, p: &Play) -> Option<Id> {
    let c = parts::default_variant(d, p.of)?;
    let new = parts::make_instance(d, c)?;
    for (id, v) in &p.set {
        parts::set_property(d, new, id, v);
    }
    if let Some(w) = p.width {
        d.set_style(new, "width", &px_text(w))
    }
    Some(new)
}
fn lines(d: &Doc, instance: Id) -> Vec<Line> {
    let Some(main) = parts::component_of(d, instance) else { return vec![] };
    let set = parts::set_of(d, main).map(|s| Set::of(d, s));
    let one = |p: parts::Property| {
        let options = match p.kind {
            PropertyKind::Variant => set.as_ref().map(|s| s.values(&p.id)).unwrap_or_default(),
            _ => p.options.clone(),
        };
        Line { value: parts::value_of(d, instance, &p), name: super::component::name_of(&p), id: p.id, kind: p.kind, options }
    };
    parts::properties(d, main).into_iter().filter(|p| !matches!(p.kind, PropertyKind::Slot | PropertyKind::Other(_))).map(one).collect()
}

pub(super) fn update(k: &mut Kalka, m: Msg) {
    if let Msg::Open(of) = m {
        k.now_mut().edit.end_typing();
        let old = k.parts.play.take().and_then(|p| p.picture);
        k.parts.play = Some(Play { of, set: vec![], width: None, light: true, lines: vec![], picture: old, stale: true, rev: 0, work: None });
        k.pop = Some(Pop::Parts(Pick::Play));
        return;
    }
    let Some(p) = &mut k.parts.play else { return };
    p.stale = true;
    match m {
        Msg::Open(_) => {}
        Msg::Set(id, v) => {
            p.set.retain(|s| s.0 != id);
            p.set.push((id, v));
            k.pop = Some(Pop::Parts(Pick::Play))
        }
        Msg::Width(w) => p.width = w,
        Msg::Light(on) => (p.light, p.stale) = (on, false),
        Msg::Again => {
            p.set.clear();
            p.width = None
        }
        Msg::Insert => {
            let Some(p) = k.parts.play.take() else { return };
            k.pop = None;
            super::deeds::insert_made(k, |d| make(d, &p), p.picture.map(|p| p.1));
            // `follow` gives its picture back.
            k.parts.play = Some(p)
        }
    }
}

fn is_shown(k: &Kalka) -> bool {
    matches!(k.pop, Some(Pop::Parts(Pick::Play | Pick::PlayValue(_))))
}

pub(super) fn follow(k: &mut Kalka, gpu: &mut Gpu) {
    let shown = is_shown(k);
    let Some(mut p) = k.parts.play.take() else { return };
    if !shown || !k.now().edit.doc.has(p.of) {
        if let Some((p, _)) = p.picture {
            gpu.free(p)
        }
        if shown {
            k.pop = None
        }
        return;
    }
    if let Some(w) = &p.work {
        match w.try_recv() {
            Ok(seen) => {
                if let Some((old, _)) = p.picture.take() {
                    gpu.free(old)
                }
                p.picture = seen.and_then(|((w, h, px), size)| Some((gpu.add(w, h, &px)?, size)));
                p.work = None
            }
            Err(TryRecvError::Disconnected) => p.work = None,
            Err(TryRecvError::Empty) => {}
        }
    }
    let wake = k.wake.clone();
    let tab = &mut k.tabs[k.tab];
    let files = tab.files.clone();
    let body = tab.edit.body();
    let d = &mut tab.edit.doc;
    if p.work.is_none() && (p.stale || p.rev != d.rev()) && !d.is_editing() {
        // Tried in the document, and taken back before anyone sees it.
        d.begin("Preview");
        let load: Load = Arc::new(move |f| files.data(f));
        let shot = make(d, &p).map(|new| {
            d.set_styles(new, &[("position", "relative"), ("left", "0"), ("top", "0")]);
            d.insert(new, body, NONE);
            d.follow();
            d.tend();
            p.lines = lines(d, new);
            Shot::alone(d, new, load)
        });
        d.cancel();
        (p.stale, p.rev) = (false, d.rev());
        let (tell, got) = channel();
        let draw = move || {
            let seen = shot.and_then(|s| {
                let page = s.open();
                let r = page.seen().into_iter().find(|s| !s.words)?.rect;
                Some((page.small(SIDE)?, (r.w, r.h)))
            });
            if tell.send(seen).is_ok() {
                wake()
            }
        };
        p.work = kalka_here::thread::Builder::new().stack_size(STACK).spawn(draw).is_ok().then_some(got)
    }
    k.parts.play = Some(p)
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let Some(p) = k.parts.play.as_ref().filter(|_| is_shown(k)) else { return };
    let d = &k.now().edit.doc;
    if !d.has(p.of) {
        return;
    }
    let (w, h) = ui.window();
    ui.dialog_held("play", (w - 80.0).min(960.0), CLOSE, true, |ui| {
        ui.dialog_head(&d.layer_name(p.of), t("Try its properties: nothing changes in the design"), CLOSE);
        ui.row("body", bx().fill_w().h((h - 240.0).clamp(240.0, 480.0)), |ui| {
            stage(ui, p);
            ui.rect("edge", bx().w(1.0).fill_h().bg(LINE));
            ui.col("side", bx().w(296.0).fill_h().gap(6.0).pad(14.0).scroll(), |ui| controls(ui, k, p));
        });
        ui.row("foot", bx().fill_w().h(56.0).mid().gap(8.0).pad_xy(20.0, 0.0), |ui| {
            if !p.set.is_empty() || p.width.is_some() {
                ui.text_button("again", t("As the component has it"), false, msg(Msg::Again));
            }
            ui.push();
            button(ui, "insert", t("Put it in the design"), !p.lines.is_empty() || p.picture.is_some(), msg(Msg::Insert))
        });
    })
}

fn stage(ui: &mut U, p: &Play) {
    let ground = if p.light { Ink::same(0xf4f4f5ff) } else { Ink::same(0x161617ff) };
    ui.stack("stage", bx().fill().bg(ground), |ui| {
        if let Some((pic, (w, h))) = p.picture {
            ui.paint("picture", bx().fill(), move |c, r| {
                // As large as it is, or as large as fits.
                let k = ((r.w - 48.0) / w).min((r.h - 48.0) / h).min(1.0);
                let (w, h) = (w * k, h * k);
                c.scene.image(Rect::new((r.x + (r.w - w) / 2.0).round(), (r.y + (r.h - h) / 2.0).round(), w, h), pic, 0.0, 1.0)
            });
        }
    });
}

fn controls(ui: &mut U, k: &Kalka, p: &Play) {
    ui.text(t("Properties"), title());
    ui.space(2.0);
    if p.lines.is_empty() && !p.stale {
        note(ui, t("This component has no property to try yet."))
    }
    for (i, l) in p.lines.iter().enumerate() {
        let id = l.id.clone();
        let set = move |v: &str| msg(Msg::Set(id.clone(), v.into()));
        named(ui, ("line", i), &l.name, |ui| match l.kind {
            PropertyKind::Boolean => {
                let on = l.value == "true";
                ui.toggle("on", on, set(if on { "false" } else { "true" }));
            }
            PropertyKind::Color => {
                let now = l.value.clone();
                ui.value("color", l.value.trim_start_matches('#'), Look { prose: true, ..Look::default() }, move |e| match e {
                    Edit::Typing(s) | Edit::Done(s) if s != now => match kalka_style::Rgba::parse(&s).or_else(|| kalka_style::Rgba::parse(&format!("#{s}"))) {
                        Some(c) => set(&super::component::hex(c)),
                        None => super::bits::msg(super::Msg::Typing),
                    },
                    _ => super::bits::msg(super::Msg::Typing),
                });
            }
            PropertyKind::Text | PropertyKind::Number => {
                let now = l.value.clone();
                ui.value("text", &l.value, Look { prose: true, ..Look::default() }, move |e| match e {
                    Edit::Typing(s) | Edit::Done(s) if s != now => set(&s),
                    _ => super::bits::msg(super::Msg::Typing),
                });
            }
            PropertyKind::Swap => {
                let d = &k.now().edit.doc;
                let shown = d.by_kalka_id(&l.value).map(|c| parts::component_name(d, c)).unwrap_or_default();
                pick(ui, k, i, &shown, || {
                    let all = parts::own_components(d).into_iter().filter(|c| *c != p.of).take(80);
                    all.filter_map(|c| Some((c, d.attr(parts::default_variant(d, c)?, name::KALKA_ID)))).map(|(c, id)| Item::new(parts::component_name(d, c), set(id)).on(id == l.value)).collect()
                })
            }
            _ => match yes_and_no(&l.options) {
                Some((y, n)) => {
                    let on = l.value == y;
                    ui.toggle("on", on, set(if on { n } else { y }));
                }
                None => {
                    let shown = |v: &str| if l.kind == PropertyKind::Choice { super::component::plain(v) } else { v.to_string() };
                    pick(ui, k, i, &shown(&l.value), || l.options.iter().map(|o| Item::new(shown(o), set(o)).on(*o == l.value)).collect())
                }
            },
        })
    }
    ui.space(10.0);
    ui.text(t("Preview"), title());
    ui.space(2.0);
    named(ui, "ground", t("Background"), |ui| {
        ui.segments("s", |ui| {
            ui.segment("light", t("Light"), p.light, msg(Msg::Light(true)));
            ui.segment("dark", t("Dark"), !p.light, msg(Msg::Light(false)));
        });
    });
    named(ui, "width", t("Width"), |ui| {
        let now = p.width.or(p.picture.map(|p| p.1.0)).unwrap_or(0.0).round();
        ui.value("w", &format!("{now}"), Look { label: "W", ..Look::default() }, move |e| {
            let to = match e {
                Edit::Done(s) if s.trim().is_empty() => return msg(Msg::Width(None)),
                Edit::Done(s) => s.trim().parse::<f32>().ok(),
                Edit::Step(by) => Some(now + by as f32),
                _ => None,
            };
            match to.filter(|w| *w != now && (1.0..=4000.0).contains(w)) {
                Some(w) => msg(Msg::Width(Some(w))),
                None => super::bits::msg(super::Msg::Typing),
            }
        });
    })
}
/// A menu inside the window: closing it leaves the window there.
fn pick(ui: &mut U, k: &Kalka, i: usize, shown: &str, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    ui.stack("choice", bx().fill_w().h(28.0), |ui| {
        let on = is_open(k, Pick::PlayValue(i));
        let to = |p| crate::Msg::Pop(Some(Pop::Parts(p)));
        ui.choice("v", shown, to(if on { Pick::Play } else { Pick::PlayValue(i) }));
        if on {
            ui.menu("menu", Float::Under(4.0), 180.0, items(), to(Pick::Play))
        }
    });
}
