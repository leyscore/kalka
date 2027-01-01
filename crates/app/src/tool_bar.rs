// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The tools, over the canvas. The ones alike stand behind one button, that shows the last one used.
use crate::words::say;
use crate::commands::{TOOLS, item};
use crate::draw::service::Kind;
use crate::layout::{self, is_upright};
use crate::marks::Show;
use crate::shell::{Pop, tip_of};
use crate::{Command, Kalka, t};
use kalka_prefs::Edge;
use kalka_edit::Tool;
use crate::welcome::tour::Spot;
use kalka_ui::theme::*;
use kalka_ui::{Cursor, Float, Icon, Rect, Ui, bx, txt};

/// The tool each group shows, as a place among its own.
#[derive(Default)]
pub struct State {
    last: [usize; TOOLS.len()],
}
impl State {
    /// Before each frame: a key or another part of the app may have taken a tool.
    pub fn follow(&mut self, now: Tool) {
        for (g, last) in TOOLS.iter().zip(&mut self.last) {
            if let Some(i) = g.iter().position(|(_, l)| l.command == Command::Tool(now)) {
                *last = i
            }
        }
    }
}

/// What the bar is made of, in order. A tool and the arrow beside it are one part.
#[derive(Clone, Copy)]
enum Part {
    Grip,
    Tools(usize),
    /// Hides the arrows between screens, where there are some.
    Arrows,
    Line,
    Comment,
    More,
    Ask,
}

/// The canvas under which the tools have no room for words, nor for one row.
const NARROW: f32 = 576.0;

/// The microphone stands beside "Ask Pebble", once it is switched on in the settings.
pub(crate) fn has_live(k: &Kalka) -> bool {
    !kalka_here::BROWSER && k.own.prefs.voice_control
}

/// The rows of the bar over a canvas this wide: no tool is ever out of reach.
fn rows(wide: f32, live: bool) -> Vec<Vec<Part>> {
    let mut parts = vec![Part::Grip];
    parts.extend((0..TOOLS.len()).map(Part::Tools));
    parts.extend([Part::Arrows, Part::Line, Part::Comment, Part::More, Part::Ask]);
    if wide >= NARROW {
        return vec![parts];
    }
    parts.retain(|p| !matches!(p, Part::Line));
    let long = |p: &Part| match p {
        Part::Grip => 14.0,
        Part::Tools(i) if TOOLS[*i].len() > 1 => 52.0,
        Part::Ask if live => 74.0,
        _ => 36.0,
    };
    let room = wide - 16.0 - 14.0;
    let (mut out, mut taken) = (vec![vec![]], 0.0);
    for p in parts {
        if taken + long(&p) > room && taken > 0.0 {
            out.push(vec![]);
            taken = 0.0
        }
        taken += long(&p) + 2.0;
        out.last_mut().expect("there is always one").push(p)
    }
    out
}

/// What stands over the tools leaves this at the foot of the canvas. In a narrow one, they take several rows.
pub(crate) fn foot(k: &Kalka, stage: Rect) -> f32 {
    46.0 + 38.0 * rows(stage.w, has_live(k)).len() as f32
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, stage: Rect) {
    let look = bx().round(12.0).bg(BAR).border(EDGE).floats();
    if is_upright(k.own.prefs.tools) {
        ui.col("tools", look.w(48.0).mid().gap(2.0).pad_xy(0.0, 6.0), |ui| {
            for p in rows(f32::INFINITY, has_live(k)).concat() {
                part(k, ui, p, stage, true)
            }
        });
        return;
    }
    ui.col("tools", look.mid().gap(2.0).pad_xy(6.0, 5.0), |ui| {
        for (i, row) in rows(stage.w, has_live(k)).into_iter().enumerate() {
            ui.row(("row", i), bx().h(36.0).mid().gap(2.0), |ui| {
                for p in row {
                    part(k, ui, p, stage, false)
                }
            });
        }
    });
}

fn part<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, p: Part, stage: Rect, up: bool) {
    // Lying down or upright, the thin parts turn.
    let thin = |a: f32, b: f32| if up { bx().size(b, a) } else { bx().size(a, b) };
    // Menus open away from the side the bar is on.
    let away = match k.own.prefs.tools {
        Edge::Bottom => Float::Above(12.0),
        Edge::Top => Float::Under(12.0),
        Edge::Left => Float::Beside(12.0),
        Edge::Right => Float::BesideLeft(12.0),
    };
    match p {
        Part::Grip => {
            ui.row("grip", thin(14.0, 36.0).center().round(6.0).hover(FIELD_HOVER), |ui| {
                ui.icon(if up { Icon::GripAcross } else { Icon::Grip }, 12.0, INK_FAINT);
            })
            .cursor(Cursor::Grab)
            .on_drag(move |p| Some(crate::Msg::Layout(layout::Msg::Grip(p, stage))))
            .tip(t("Drag to another side"), "");
        }
        Part::Tools(i) => {
            let group = TOOLS[i];
            let (icon, line) = &group[k.tools.last[i]];
            if group.iter().any(|g| g.1.command == Command::Tool(Tool::Frame)) {
                k.is_toured(Spot::Frame, ui.id_of(("tool", i)))
            }
            button(ui, ("tool", i), *icon, !k.people.placing && line.command == Command::Tool(k.now().edit.tool), line.command);
            if group.len() > 1 {
                let open = k.pop == Some(Pop::Tools(i));
                ui.row(("more", i), thin(14.0, 36.0).center().round(6.0).bg(if open { FIELD_HOVER } else { Ink::CLEAR }).hover(FIELD_HOVER), |ui| {
                    ui.icon(Icon::ChevronDown, 10.0, INK_FAINT);
                    if open {
                        let lines = group.iter().map(|(icon, l)| item(k, l.command).on(false).icon(*icon).tick(l.command == line.command));
                        ui.menu("menu", away, 210.0, lines.collect(), crate::Msg::Pop(None))
                    }
                })
                .on_click(crate::Msg::Pop(Some(Pop::Tools(i))));
            }
        }
        Part::Arrows => {
            if crate::screens::has_some(k) {
                let icon = if crate::screens::are_shown(k) { Icon::Eye } else { Icon::EyeOff };
                button(ui, "arrows", icon, false, Command::Show(Show::Arrows))
            }
        }
        Part::Line => {
            ui.row("line", thin(9.0, 20.0).center(), |ui| {
                ui.rect("line", thin(1.0, 20.0).bg(EDGE));
            });
        }
        Part::Comment => button(ui, "comment", Icon::Comment, k.people.placing, Command::Comment),
        Part::More => {
            ui.row("others", bx(), |ui| {
                let open = k.pop == Some(Pop::MoreTools);
                ui.icon_button("button", Icon::More, 36.0, open, crate::Msg::Pop(Some(Pop::MoreTools))).tip(t("More tools"), "");
                if open {
                    let lines = [(Icon::SmilePlus, Command::InsertIcon), (Icon::Cube, Command::InsertSolid), (Icon::AiImage, Command::Draw(Kind::Image)), (Icon::AiDrawing, Command::Draw(Kind::Svg)), (Icon::Diamonds, Command::Timeline), (Icon::Mic, Command::Brief)];
                    ui.menu("menu", away, 190.0, lines.into_iter().filter(|l| !crate::commands::is_left_out(k.has_ai(), l.1)).map(|(icon, c)| item(k, c).icon(icon)).collect(), crate::Msg::Pop(None))
                }
                if k.pop == Some(Pop::Design(crate::design::Pop::Icons)) {
                    crate::design::icons::picker(k, ui, away)
                }
            });
        }
        Part::Ask if !k.has_ai() => {}
        Part::Ask => {
            ask(k, ui, up || stage.w < NARROW);
            if has_live(k) {
                button(ui, "live", Icon::Mic, crate::agent::live::is_on(k), Command::Live)
            }
        }
    }
}

/// It has the name and the face of the agent that answers.
fn ask(k: &Kalka, ui: &mut Ui<crate::Msg>, short: bool) {
    let who = k.agents.speaks(k.now());
    let words = say("Ask {0}", &[&crate::agent::crew::name(who)]);
    let look = bx().h(32.0).round(8.0).bg(FIELD).border(EDGE).hover(FIELD_HOVER);
    let on = if short {
        ui.row("ask", look.w(32.0).center(), |ui| {
            crate::agent::panel::face(ui, who, 17.0);
        })
    } else {
        ui.row("ask", look.mid().gap(8.0).pads(10.0, 0.0, 5.0, 0.0), |ui| {
            crate::agent::panel::face(ui, who, 17.0);
            ui.text(words.as_str(), txt(13.0));
            ui.row("key", bx().size(20.0, 20.0).center().round(5.0).bg(FIELD), |ui| {
                ui.text("/", txt(12.0).color(INK_MUTED));
            });
        })
    };
    on.on_click(crate::Msg::Do(Command::Ask)).tip(if short { words } else { String::new() }, "");
}

fn button(ui: &mut Ui<crate::Msg>, key: impl std::hash::Hash, icon: Icon, on: bool, c: Command) {
    let (words, keys) = tip_of(c);
    let look = bx().size(36.0, 36.0).center().round(8.0);
    ui.row(key, if on { look.glides(ACCENT) } else { look.hover(FIELD_HOVER) }, |ui| {
        let ink = ui.lit(on, INK_BAR, Ink::WHITE);
        ui.icon(icon, 16.0, ink);
    })
    .on_click(crate::Msg::Do(c))
    .tip(words, keys);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_tool_is_lost_on_a_small_canvas() {
        let all = rows(2000.0, true)[0].len() - 1;
        for wide in [120.0, 264.0, 330.0, 575.0] {
            assert_eq!(rows(wide, true).iter().map(Vec::len).sum::<usize>(), all);
            assert!(rows(wide, true).iter().all(|r| !r.is_empty()))
        }
        assert_eq!(rows(330.0, false).len(), 2)
    }
}
