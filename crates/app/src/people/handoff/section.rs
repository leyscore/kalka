// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the selected layer tells developers, over its code.
use super::pins::css_of;
use super::{Pop, State, called, msg, stands};
use super::{Msg, CHANGED};
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_notes::links::Link;
use kalka_notes::{Status, Thread, develop, links, review_of};
use kalka_style::value;
use kalka_ui::theme::*;
use kalka_ui::{Align, Enter, Field, Float, Icon, Item, Key, Mods, Ui, bx, title, txt};

type U<'a> = Ui<'a, crate::Msg>;
/// The most of the window it takes: the code is still there.
const MOST: f32 = 0.45;

pub fn view(k: &Kalka, ui: &mut U) {
    let (s, e) = (&k.people.hand, &k.now().edit);
    // The right line is 14 from the edge, and a button is 5 wider than its drawing.
    ui.row("handoff", bx().fill_w().h(36.0).mid().gap(2.0).pads(14.0, 0.0, 9.0, 0.0), |ui| {
        ui.row("fold", bx().fill_w().h(24.0).mid().gap(4.0), |ui| {
            ui.fold_mark(!s.folded, 12.0, INK_MUTED);
            ui.text(t("Handoff"), title());
        })
        .on_click(msg(Msg::Fold));
        let (icon, tip) = if s.hidden { (Icon::EyeOff, t("Show on the canvas")) } else { (Icon::Eye, t("Hide on the canvas")) };
        ui.small_button("marks", icon, false, msg(Msg::Marks)).tip(tip, "");
    });
    if !s.folded {
        let most = (ui.window().1 * MOST).round();
        ui.col("told", bx().fill_w().max_h(most).gap(14.0).pads(14.0, 2.0, 14.0, 14.0).scroll(), |ui| {
            ui.about(e.picked(), |ui| {
                if let Some(id) = e.one() {
                    if kalka_notes::can_have_status(&e.doc, id) {
                        status(k, ui, id)
                    }
                    notes(k, ui, id);
                    measures(k, ui, Some(id));
                    resources(k, ui, id)
                } else {
                    measures(k, ui, e.picked().first().copied().filter(|_| e.picked().len() == 2))
                }
            })
        });
    }
    ui.hline()
}

/// A name, and a button for one more.
fn head(ui: &mut U, words: &'static str, more: Option<(&'static str, String, Msg)>) {
    ui.stack("head", bx().fill_w().h(24.0), |ui| {
        ui.row("words", bx().fill().mid(), |ui| {
            ui.text(t(words), txt(12.0).color(INK_MUTED));
        });
        if let Some((tip, keys, m)) = more {
            ui.row("more", bx().fill().mid().justify(Align::End).float(Float::At(5.0, 0.0)), |ui| {
                ui.small_button("add", Icon::Plus, false, msg(m)).tip(t(tip), keys);
            });
        }
    });
}
/// A field that opens a menu.
fn choice(k: &Kalka, ui: &mut U, shown: &str, pop: Pop, items: impl FnOnce() -> Vec<Item<crate::Msg>>) {
    let p = crate::Pop::Hand(pop);
    let open = k.pop == Some(p);
    ui.stack(pop, bx().fill_w().h(28.0), |ui| {
        ui.choice("v", shown, crate::Msg::Pop((!open).then_some(p)));
        if open {
            ui.menu("menu", Float::Under(4.0), 200.0, items(), crate::Msg::Pop(None))
        }
    });
}

fn status(k: &Kalka, ui: &mut U, id: Id) {
    let d = &k.now().edit.doc;
    let now = review_of(d, d.attr(id, kalka_doc::name::KALKA_ID));
    let at = now.as_ref().map(|r| r.status);
    ui.col("status", bx().fill_w(), |ui| {
        head(ui, "Dev status", None);
        ui.row("line", bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
            let shown = if at == Some(Status::Changed) { "Ready for dev" } else { stands(now.as_ref()) };
            choice(k, ui, t(shown), Pop::Status, || {
                let one = |words, to: Option<Status>, on| Item::new(t(words), msg(Msg::Status(id, to))).on(on);
                vec![one("No status", None, at.is_none()), one("Ready for dev", Some(Status::Ready), at == Some(Status::Ready)), one("Completed", Some(Status::Completed), at == Some(Status::Completed))]
            });
            if at == Some(Status::Changed) {
                ui.row("changed", bx().h(20.0).mid().pad_xy(8.0, 0.0).round(10.0).bg(CHANGED).enter(Enter::Pop), |ui| {
                    ui.text(t("Changed"), txt(11.0).medium().color(Ink::WHITE));
                })
                .tip(t("Something in it changed since it was ready."), "");
            }
        });
        if k.has_ai() {
            super::auto::line(k, ui)
        }
    });
}

fn notes(k: &Kalka, ui: &mut U, id: Id) {
    let all = k.told_on(id, true);
    ui.col("notes", bx().fill_w().gap(6.0), |ui| {
        head(ui, "Annotations", Some(("Add annotation", crate::shell::tip_of(crate::Command::Annotate).1, Msg::Annotate)));
        for (i, th) in all.into_iter().enumerate() {
            note(k, ui, id, i, th)
        }
    });
}

fn note(k: &Kalka, ui: &mut U, on: Id, i: usize, th: &Thread) {
    let Some(n) = &th.note else { return };
    let (label, ink) = k.category(&n.category);
    let id = || th.id.clone();
    ui.stack(&th.id, bx().fill_w().round(8.0).border(EDGE).enter(Enter::From(0.0, -8.0, 0.0)).settles(), |ui| {
        if let Some(ink) = ink {
            ui.col("side", bx().w(7.0).fill_h().pads(4.0, 8.0, 0.0, 8.0), |ui| {
                ui.rect("ink", bx().fill().round(1.5).bg(ink));
            });
        }
        ui.col("in", bx().fill_w().gap(6.0).pads(12.0, 8.0, 8.0, 8.0), |ui| {
            ui.row("top", bx().fill_w().h(28.0).mid().gap(4.0), |ui| {
                choice(k, ui, &label, Pop::Category(i), || {
                    let one = |to: &str, words: String| Item::new(words, msg(Msg::Category(id(), to.into()))).on(n.category == to);
                    let mut v = vec![one("", t("No category").into())];
                    v.extend(develop::PRESETS.iter().map(|p| one(p.0, t(p.1).into())));
                    v.extend(develop::categories(&k.now().edit.doc).iter().map(|c| one(&c.id, called(c))));
                    v.extend([Item::LINE, Item::new(t("Manage categories…"), msg(Msg::Manage(id())))]);
                    v
                });
                ui.small_button("delete", Icon::Trash, false, msg(Msg::Delete(id()))).tip(t("Delete"), "");
            });
            let s = &k.people.hand;
            let writes = s.writing.as_ref() == Some(&th.id);
            ui.col("field", bx().fill_w().round(6.0).bg(FIELD).hover(FIELD_HOVER).pad_xy(10.0, 5.0), |ui| {
                let mut look = Field::new(txt(13.0).line(18.0)).multi().hint(t("What should developers know?"));
                if writes {
                    look = look.auto()
                }
                let key = ("words", if writes { s.turn } else { 0 });
                let id = id();
                ui.field(key, &th.messages[0].text, look.at(bx().fill_w().min_h(36.0))).on_commit(move |w| msg(Msg::Written(id.clone(), w)));
            });
            if !n.pins.is_empty() {
                ui.col("pins", bx().fill_w().gap(2.0), |ui| {
                    for (css, pin) in develop::PINS.iter().filter(|p| n.pins.iter().any(|x| x == p.0)).map(|p| (p.1, p.0)) {
                        ui.row(pin, bx().fill_w().h(24.0).mid().gap(8.0).enter(Enter::From(0.0, -6.0, 0.0)).settles(), |ui| {
                            ui.text(css, txt(12.0).mono().color(INK_MUTED));
                            ui.text(super::pins::pin_value(k.now(), on, pin), txt(12.0).mono().fill());
                            ui.small_button("x", Icon::Close, false, msg(Msg::Pin(id(), pin, false))).tip(t("Remove"), "");
                        });
                    }
                });
            }
            choice(k, ui, t("Pin a property"), Pop::Pin(i), || {
                k.pins_for(on).filter(|p| n.pins.iter().all(|x| x != p.0)).map(|p| Item::new(css_of(p.0), msg(Msg::Pin(id(), p.0, true)))).collect()
            })
        });
    });
}

fn measures(k: &Kalka, ui: &mut U, on: Option<Id>) {
    let Some(on) = on else { return };
    ui.col("measures", bx().fill_w().gap(2.0), |ui| {
        head(ui, "Measurements", Some(("Keep measurement", String::new(), Msg::Measure)));
        for th in k.told_on(on, false) {
            let Some(m) = &th.measure else { continue };
            let d = &k.now().edit.doc;
            let name = d.by_kalka_id(&m.to).map_or(String::new(), |l| d.layer_name(l));
            let far = super::span_of(k.now(), th).map_or("?".into(), |s| value::to_px(s.far));
            ui.row(&th.id, bx().fill_w().h(24.0).mid().gap(6.0).enter(Enter::From(0.0, -6.0, 0.0)).settles(), |ui| {
                ui.icon(Icon::Ruler, 12.0, INK_FAINT);
                let words = if m.to == th.at.layer { "{0} across {1}" } else { "{0} to {1}" };
                ui.text(say(words, &[&far, &name]), txt(13.0).fill());
                ends(ui, |ui| {
                    ui.small_button("x", Icon::Close, false, msg(Msg::Delete(th.id.clone()))).tip(t("Remove"), "");
                })
            });
        }
    });
}
/// Buttons whose last drawing ends on the line of the fields.
fn ends<'a>(ui: &mut U<'a>, body: impl FnOnce(&mut U<'a>)) {
    ui.stack("ends", bx().w(45.0).h(24.0), |ui| {
        ui.row("in", bx().w(50.0).h(24.0).mid().justify(Align::End).gap(2.0).float(Float::At(0.0, 0.0)), body);
    });
}

/// The links a layer shows: its own, then those of what it is an instance of, with the name of that.
fn shown_links(k: &Kalka, id: Id) -> (Vec<Link>, Vec<(Link, String)>) {
    let d = &k.now().edit.doc;
    let main = kalka_parts::component_of(d, id).filter(|_| kalka_parts::is_instance(d, id));
    let set = main.and_then(|m| kalka_parts::set_of(d, m));
    let more = main.into_iter().chain(set).flat_map(|x| links::read(d, x).into_iter().map(move |l| (l, d.layer_name(x))));
    (links::read(d, id), more.collect())
}

fn resources(k: &Kalka, ui: &mut U, id: Id) {
    let State { url, name, editing, wrong, turn, .. } = &k.people.hand;
    let (own, more) = shown_links(k, id);
    ui.col("resources", bx().fill_w().gap(6.0), |ui| {
        ui.col("list", bx().fill_w().gap(2.0), |ui| {
            head(ui, "Dev resources", None);
            for (i, l) in own.iter().enumerate() {
                ui.row(("own", &l.url), bx().fill_w().h(24.0).mid().gap(6.0).enter(Enter::From(0.0, -6.0, 0.0)).settles(), |ui| {
                    link(ui, l);
                    ends(ui, |ui| {
                        ui.small_button("edit", Icon::Pencil, false, msg(Msg::Edit(i))).tip(t("Edit"), "");
                        ui.small_button("x", Icon::Close, false, msg(Msg::Remove(i))).tip(t("Remove"), "");
                    })
                });
            }
            for (i, (l, from)) in more.iter().enumerate() {
                ui.row(("more", i), bx().fill_w().h(24.0).mid().gap(6.0), |ui| {
                    link(ui, l);
                    ui.text(say("From {0}", &[from]), txt(12.0).color(INK_FAINT));
                });
            }
        });
        field(ui, ("url", *turn), "https://", url, *wrong, Msg::Url);
        if *wrong {
            ui.text(t("Enter a web link that starts with http:// or https://."), txt(12.0).line(17.0).color(DANGER).wrap().fill());
        }
        // The name is asked once there is something to name.
        if !url.trim().is_empty() {
            field(ui, ("name", *turn), t("Name (optional)"), name, false, Msg::Name);
            ui.row("save", bx().fill_w().h(28.0).mid().enter(Enter::From(0.0, -6.0, 0.0)).justify(Align::End).gap(6.0), |ui| {
                if editing.is_some() {
                    button(ui, "Cancel", false, Msg::Forget)
                }
                button(ui, if editing.is_some() { "Save link" } else { "Add link" }, true, Msg::Save)
            });
        }
    });
}
fn link(ui: &mut U, l: &Link) {
    ui.row("go", bx().fill_w().h(24.0).mid().gap(6.0), |ui| {
        ui.icon(Icon::Link, 12.0, INK_FAINT);
        ui.text(l.label(), txt(13.0).color(ACCENT_TEXT).fill());
    })
    .on_click(msg(Msg::Visit(l.url.clone())))
    .tip(l.url.as_str(), "");
}
pub(super) fn field(ui: &mut U, key: impl std::hash::Hash, hint: &str, value: &str, wrong: bool, f: impl Fn(String) -> Msg + 'static) {
    let look = bx().fill_w().h(28.0).mid().pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER).border(if wrong { DANGER } else { Ink::CLEAR });
    ui.row(key, look, |ui| {
        ui.field("v", value, Field::new(txt(13.0)).hint(hint).at(bx().fill())).on_text(move |s| msg(f(s))).on_key(Key::Enter, Mods::NONE, msg(Msg::Save));
    });
}
fn button(ui: &mut U, words: &'static str, strong: bool, m: Msg) {
    let (bg, over, ink) = if strong { (ACCENT, ACCENT_HOVER, Ink::WHITE) } else { (Ink::CLEAR, FIELD, INK_LABEL) };
    ui.row(words, bx().h(28.0).center().pad_xy(10.0, 0.0).round(6.0).bg(bg).hover(over), |ui| {
        ui.text(t(words), txt(12.0).medium().color(ink));
    })
    .on_click(msg(m));
}
