// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The issues by rule: what they are about, and what mends them.
use super::super::bits::{U, is_open, msg as to, note, open};
use super::super::Pick;
use super::{At, Msg, Row, Scope};
use crate::ghost::{self, Ghost};
use crate::parts::bits::CLOSE;
use crate::words::say;
use crate::{Command, Kalka, marks::Show, t};
use kalka_lint::{Detail, Fix, Found, Issue, Level, Preset, Rule};
use kalka_style::Rgba;
use kalka_style::value::show;
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Item, bx, title, txt};

const LINE_H: f32 = 34.0;

fn msg(m: Msg) -> crate::Msg {
    to(super::super::Msg::Lint(m))
}
pub(super) fn face(l: Level) -> (Icon, Ink) {
    match l {
        Level::Error => (Icon::AlertCircle, DANGER),
        Level::Warning => (Icon::Alert, WARN),
        Level::Info => (Icon::Lightbulb, INK_FAINT),
    }
}
fn num(n: f32) -> String {
    show(n, 2)
}
/// The end of a variable's name, enough beside its colour: `Blue/600`.
fn short(name: &str) -> &str {
    name.rmatch_indices('/').nth(1).map_or(name, |(i, _)| &name[i + 1..])
}

/// What sets an issue apart from the others of its rule.
fn detail(i: &Issue) -> String {
    match &i.detail {
        Detail::None => String::new(),
        Detail::Contrast { ratio, .. } => format!("{}:1", num(*ratio)),
        Detail::Color { variable, stroke: false, .. } => short(variable).into(),
        Detail::Color { variable, .. } => say("Stroke {0}", &[&short(variable)]),
        Detail::Size { w, h } => format!("{} × {}", num(*w), num(*h)),
        Detail::Space { side, value } => {
            let n = num(*value);
            match *side {
                "gap" => say("Gap {0}", &[&n]),
                "top" => say("Top padding {0}", &[&n]),
                "right" => say("Right padding {0}", &[&n]),
                "bottom" => say("Bottom padding {0}", &[&n]),
                _ => say("Left padding {0}", &[&n]),
            }
        }
        Detail::Pixels(n) => format!("{} px", num(*n)),
        Detail::Component(s) | Detail::Source(s) => s.clone(),
        Detail::Near { name, gap } => format!("{name}, {} px", num(*gap)),
        Detail::Layers(n) => say("{0} layers", &[n]),
        Detail::Levels(n) => say("{0} levels", &[n]),
        Detail::Geometry(all) => all.iter().map(|(side, n)| format!("{side} {}", num(*n))).collect::<Vec<_>>().join(", "),
    }
}
/// What the button beside an issue does.
fn does(f: &Fix) -> String {
    match f {
        Fix::Paint { name, .. } | Fix::Bind { name, value: None, .. } => say("Use the variable {0}", &[&short(name)]),
        Fix::Bind { name, value: Some(n), .. } => say("Use the variable {0}, {1} px", &[&short(name), &num(*n)]),
        Fix::Set(all) => match all[..] {
            [(css, n)] if !matches!(css, "left" | "top" | "width" | "height") => say("Change to {0} px", &[&num(n)]),
            _ => t("Use whole pixels").into(),
        },
        Fix::Instance { name, .. } => say("Use the component {0}", &[name]),
        Fix::ToFrame => t("Convert to frame").into(),
        Fix::Delete => t("Delete layer").into(),
        Fix::Order(_) => t("Put them in reading order").into(),
        Fix::Decorative => t("Mark as decorative").into(),
    }
}

pub(crate) fn view<'a>(k: &'a Kalka, ui: &mut U<'a>) {
    let l = &k.parts.lint;
    let safe: usize = l.listed.safe.iter().sum();
    ui.row("head", bx().fill_w().h(42.0).mid().gap(4.0).pads(16.0, 6.0, 10.0, 0.0), |ui| {
        ui.text(t("Design issues"), title().fill());
        if safe > 0 {
            ui.text_button("all", &say("Fix all {0}", &[&safe]), false, msg(Msg::MendAll)).tip(t("Only what leaves the design as it looks"), "");
        }
    });
    ui.row("scopes", bx().fill_w().gap(2.0).pads(10.0, 0.0, 10.0, 4.0), |ui| {
        for (words, s) in [("Page", Scope::Page), ("Selection", Scope::Selection), ("Document", Scope::Document)] {
            let on = l.scope == s;
            let place = bx().h(28.0).mid().pad_xy(8.0, 0.0).round(6.0);
            ui.row(words, if on { place.glides(PILL) } else { place.hover(HOVER) }, |ui| {
                let look = txt(13.0).color(if on { INK } else { INK_MUTED });
                ui.text(t(words), if on { look.medium() } else { look });
            })
            .on_click(msg(Msg::Scope(s)));
        }
    });
    ui.row("levels", bx().fill_w().h(40.0).mid().gap(2.0).pads(10.0, 0.0, 10.0, 0.0), |ui| {
        for (i, (level, tip)) in [(Level::Error, "Errors"), (Level::Warning, "Warnings"), (Level::Info, "Suggestions")].into_iter().enumerate() {
            let (icon, ink) = face(level);
            let shut = l.shut[i];
            ui.row(tip, bx().h(26.0).mid().gap(5.0).pad_xy(6.0, 0.0).round(6.0).hover(HOVER), |ui| {
                let n = l.listed.counts[i];
                // A level with nothing in it steps back.
                let off = shut || n == 0;
                ui.icon(icon, 14.0, if off { INK_OFF } else { ink });
                ui.text(n.to_string(), txt(13.0).color(if off { INK_OFF } else { INK }));
            })
            .on_click(msg(Msg::Level(i)))
            .tip(t(tip), "");
        }
        ui.push();
        ui.stack("rules", bx().size(24.0, 24.0), |ui| {
            let on = is_open(k, Pick::Rules);
            ui.small_button("open", Icon::Sliders, on, open(k, Pick::Rules)).tip(t("Rules"), "");
            if on {
                ui.menu("menu", Float::UnderRight(4.0), 220.0, rules(k), CLOSE)
            }
        });
    });
    if l.is_checking() {
        ui.col("wait", bx().fill_w().pads(16.0, 14.0, 16.0, 0.0), |ui| note(ui, t("Checking…")));
        return;
    }
    let words = if l.scope == Scope::Selection && l.picked.is_empty() {
        "Select layers to see their issues"
    } else if !l.listed.rows.is_empty() {
        ui.list("issues", bx().fill().pads(6.0, 4.0, 6.0, 8.0), l.listed.rows.len(), LINE_H, l.show, |ui, i| match l.listed.rows[i] {
            Row::Rule(n) => rule(k, ui, &l.listed.rules[n], l.listed.safe[n]),
            Row::Issue(at) => issue(k, ui, at),
        });
        return;
    } else if l.listed.all.is_empty() {
        "Nothing to fix here"
    } else {
        "The issues there are, you chose not to see"
    };
    ghost::view(ui, Ghost::Issues, t(words), t("Kalka looks at contrast, text sizes, spacing and names while you design."), |ui| {
        if !l.listed.all.is_empty() {
            ui.text_button("show", t("Show all"), false, msg(Msg::ShowAll));
        }
    });
}

/// The menu of what is looked for.
fn rules(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let p = &k.own.prefs;
    let now = Preset::named(&p.issue_rules);
    let mut v = vec![Item::title(t("Rules"))];
    v.extend(Preset::ALL.map(|x| Item::new(t(x.name()), msg(Msg::Preset(x))).tick(x == now)));
    let off = p.issue_rules_off.len();
    if off > 0 {
        v.push(Item::LINE);
        v.push(Item::new(if off == 1 { t("Turn 1 rule back on").into() } else { say("Turn {0} rules back on", &[&off]) }, msg(Msg::TurnOn)))
    }
    v.push(Item::LINE);
    v.push(Item::new(t("Mark them on the canvas"), crate::Msg::Do(Command::Show(Show::Issues))).tick(p.issue_marks));
    v
}

fn rule<'a>(k: &'a Kalka, ui: &mut U<'a>, f: &Found, safe: usize) {
    let l = &k.parts.lint;
    let (icon, ink) = face(f.level);
    let r: Rule = f.rule;
    let on = is_open(k, Pick::Rule(r));
    ui.stack(("rule", r), bx().fill_w().h(LINE_H), |ui| {
        ui.row("line", bx().fill().mid().gap(8.0).pads(8.0, 0.0, 10.0, 0.0).round(6.0).hover(HOVER), |ui| {
            let unfolded = l.is_unfolded(r, f.level);
            ui.fold_mark(unfolded, 12.0, INK_FAINT);
            ui.icon(icon, 14.0, ink);
            let name = txt(13.0).fill();
            ui.text(t(r.title()), if unfolded { name.medium() } else { name });
            if ui.hot() || on {
                if safe > 0 {
                    ui.small_button("mend", Icon::Wand, false, msg(Msg::MendRule(r))).tip(say("Fix {0}", &[&safe]), "");
                }
                ui.stack("more", bx().size(24.0, 24.0), |ui| {
                    ui.small_button("open", Icon::More, on, open(k, Pick::Rule(r))).tip(t("More"), "");
                    if on {
                        ui.menu("menu", Float::UnderRight(4.0), 180.0, vec![Item::new(t("Turn off this rule"), msg(Msg::TurnOff(r))).icon(Icon::EyeOff)], CLOSE)
                    }
                });
            }
            ui.text(f.at.len().to_string(), txt(12.0).color(INK_FAINT));
        })
        .on_click(msg(Msg::Fold(r)))
        .tip(t(r.about()), "");
    });
}

fn swatch(ui: &mut U, key: &str, c: Rgba) {
    ui.rect(key, bx().size(12.0, 12.0).round(3.0).bg(Ink::same(c.bits())).border(EDGE));
}

fn issue<'a>(k: &'a Kalka, ui: &mut U<'a>, at: At) {
    let l = &k.parts.lint;
    let Some(i) = l.issue(at) else { return };
    let e = &k.now().edit;
    let on = e.page == at.0 && e.is_picked(i.node);
    ui.row(("issue", at), bx().fill_w().h(LINE_H).pad_xy(0.0, 1.0), |ui| {
        ui.row("line", bx().fill().mid().gap(8.0).pads(26.0, 0.0, 4.0, 0.0).round(6.0).bg(if on { ACCENT_SOFT } else { Ink::CLEAR }).hover(if on { ACCENT_SOFT } else { HOVER }), |ui| {
            ui.text(i.name.clone(), txt(13.0).color(INK_LABEL).fill());
            match i.detail {
                Detail::Contrast { ink, back, .. } => ui.row("colors", bx().gap(2.0), |ui| {
                    swatch(ui, "ink", ink);
                    swatch(ui, "back", back)
                }),
                Detail::Color { color, .. } => ui.row("colors", bx(), |ui| swatch(ui, "color", color)),
                _ => ui.row("colors", bx(), |_| {}),
            };
            let words = detail(i);
            if !words.is_empty() {
                ui.text(words, txt(12.0).color(INK_FAINT));
            }
            if let Some(f) = i.best().filter(|_| ui.hot()) {
                ui.small_button("mend", Icon::Wand, false, msg(Msg::Mend(at))).tip(does(f), "");
            }
        })
        .on_click(msg(Msg::Open(at)))
        .on_hover(move |on| msg(Msg::Over(at, on)));
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_variable_goes_by_the_end_of_its_name() {
        assert_eq!((super::short("Colors/Blue/600"), super::short("Blue/600"), super::short("Accent")), ("Blue/600", "Blue/600", "Accent"))
    }
}
