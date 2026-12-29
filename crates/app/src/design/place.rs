// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Position, constraints and layout.
use super::bits::*;
use super::own::Part;
use super::write::{Act, Prop};
use super::{Msg, Pop, space};
use crate::{Kalka, t};
use kalka_style::value::show;
use kalka_style::{Extent, Flow, Pin, Sizing, Track, Unit};
use kalka_ui::theme::*;
use kalka_ui::txt;
use kalka_ui::{Float, Icon, Ink, Item, Look, bx};

pub fn position(ui: &mut U, c: Cards) {
    let s = c.s;
    ui.col("position", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head_of(ui, c, Part::Position, "Position", |ui| space::buttons(ui, c));
        line(ui, "align", |ui| {
            group(ui, "across", |ui| {
                for (i, icon, tip) in [(0, Icon::AlignLeft, "Align left"), (1, Icon::AlignCenterV, "Align horizontal centers"), (2, Icon::AlignRight, "Align right")] {
                    in_group(ui, icon, tip, false, act(Act::Align(true, i)))
                }
            });
            group(ui, "down", |ui| {
                for (i, icon, tip) in [(0, Icon::AlignTop, "Align top"), (1, Icon::AlignCenterH, "Align vertical centers"), (2, Icon::AlignBottom, "Align bottom")] {
                    in_group(ui, icon, tip, false, act(Act::Align(false, i)))
                }
                if s.count > 1 {
                    in_group(ui, Icon::More, "More ways to arrange", c.is_open(Pop::Arrange), open(c, Pop::Arrange))
                }
            });
            if c.is_open(Pop::Arrange) {
                let few = s.count < 3;
                let v = vec![Item::new(t("Distribute horizontally"), act(Act::Spread(true))).off(few), Item::new(t("Distribute vertically"), act(Act::Spread(false))).off(few), Item::new(t("Tidy up"), act(Act::Tidy))];
                ui.menu("arrange", Float::UnderRight(4.0), 200.0, v, CLOSE)
            }
        });
        // In a layout, a layer can stand by itself.
        let laid = s.parent.is_some_and(|p| p != Flow::Free);
        line(ui, "xy", |ui| {
            number(ui, c, Prop::X, letter("X"));
            number(ui, c, Prop::Y, letter("Y"));
            if laid {
                ends(ui, 1, |ui| mode(ui, Icon::Dashed, "Absolute position", s.floats == Some(true), act(Act::Absolute)))
            }
        });
        if s.count > 1 {
            line(ui, "wh", |ui| {
                number(ui, c, Prop::W, letter("W"));
                number(ui, c, Prop::H, letter("H"))
            })
        }
        line(ui, "turn", |ui| {
            number(ui, c, Prop::Turn, Look { unit: "°", ..with(Icon::Rotated) });
            group(ui, "mirror", |ui| {
                in_group(ui, Icon::FlipH, "Flip horizontal", false, act(Act::Flip(true)));
                in_group(ui, Icon::FlipV, "Flip vertical", false, act(Act::Flip(false)));
                in_group(ui, Icon::Turn, "Rotate 90°", false, act(Act::Quarter))
            })
        });
        space::angles(ui, c)
    });
}

pub fn constraints(ui: &mut U, c: Cards) {
    let s = c.s;
    if s.floats != Some(true) || s.board != Some(false) {
        return;
    }
    let pins = s.pins;
    ui.col("constraints", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Constraints", |_| {});
        ui.row("in", bx().fill_w().gap(6.0), |ui| {
            pins_box(ui, pins);
            ui.col("choices", bx().fill_w().gap(6.0), |ui| {
                for (across, words, pop) in [(true, "Horizontal constraint", Pop::Pin(true)), (false, "Vertical constraint", Pop::Pin(false))] {
                    let now = pins[!across as usize];
                    named(ui, words, |ui| {
                        choice(ui, c, now.map_or(t("Mixed"), |p| t(p.name(across))), pop, || one_of(&Pin::ALL, now, |p| p.name(across), |p| Act::Pin(across, p)))
                    })
                }
            });
        });
    });
}
/// The frame seen from above: a line on each side the layer keeps to.
fn pins_box(ui: &mut U, pins: [Option<Pin>; 2]) {
    let on = |across: bool, p: Pin| pins[!across as usize].is_some_and(|n| n == p || n == Pin::Both && matches!(p, Pin::Start | Pin::End));
    ui.stack("pins", bx().size(78.0, 62.0).round(6.0).bg(FIELD), |ui| {
        let mut pin = |key: &'static str, across: bool, p: Pin, x: f32, y: f32, w: f32, h: f32| {
            let is = on(across, p);
            ui.stack(key, bx().size(w, h).center().round(4.0).bg(if is { ACCENT_SOFT } else { Ink::CLEAR }).hover(if is { ACCENT_SOFT } else { FIELD_HOVER }).float(Float::At(x, y)), |ui| {
                let ink = if is { ACCENT_TEXT } else { INK_FAINT };
                ui.rect("mark", (if across { bx().size(2.0, 18.0) } else { bx().size(18.0, 2.0) }).round(1.0).bg(ink));
            })
            .on_click(act(Act::Pin(across, p)));
        };
        pin("left", true, Pin::Start, 5.0, 17.0, 16.0, 28.0);
        pin("right", true, Pin::End, 57.0, 17.0, 16.0, 28.0);
        pin("top", false, Pin::Start, 25.0, 3.0, 28.0, 14.0);
        pin("bottom", false, Pin::End, 25.0, 45.0, 28.0, 14.0);
        let (x, y) = (on(true, Pin::Middle), on(false, Pin::Middle));
        ui.paint("cross", bx().size(30.0, 30.0).float(Float::At(24.0, 16.0)), move |p, r| {
            let ink = |on: bool| if on { ACCENT_TEXT } else { INK_FAINT };
            let m = r.center();
            p.round(kalka_ui::Rect::new(m.0 - 6.0, m.1 - 1.0, 12.0, 2.0), 1.0, ink(x));
            p.round(kalka_ui::Rect::new(m.0 - 1.0, m.1 - 6.0, 2.0, 12.0), 1.0, ink(y))
        });
    });
}

pub fn layout(ui: &mut U, c: Cards) {
    let s = c.s;
    if s.count > 1 {
        return;
    }
    let frame = s.frame == Some(true);
    let flow = s.flow.unwrap_or_default();
    let laid = frame && flow != Flow::Free;
    ui.col("layout", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head_of(ui, c, Part::Layout, if laid { "Auto layout" } else { "Layout" }, |ui| {
            if frame {
                let tip = if laid { "Remove auto layout" } else { "Add auto layout" };
                mode(ui, Icon::Panels, tip, laid, msg(Msg::ToggleLayout))
            }
        });
        if s.extent.is_some() {
            line(ui, "resizing", |ui| {
                ui.segments("extent", |ui| {
                    for (e, icon, tip) in [(Extent::Width, Icon::MoveH, "Auto width"), (Extent::Height, Icon::Wrap, "Auto height"), (Extent::Fixed, Icon::Lock, "Fixed size")] {
                        ui.icon_segment(tip, icon, s.extent == Some(e), act(Act::Extent(e))).tip(t(tip), "");
                    }
                });
            })
        }
        if frame {
            line(ui, "flow", |ui| {
                ui.segments("ways", |ui| {
                    for (f, icon, tip) in [(Flow::Free, Icon::Free, "Free"), (Flow::Column, Icon::ArrowDown, "Vertical"), (Flow::Row, Icon::ArrowRight, "Horizontal"), (Flow::Grid, Icon::Cells, "Grid")] {
                        ui.icon_segment(tip, icon, flow == f, act(Act::Flow(f))).tip(t(tip), "");
                    }
                });
                if matches!(flow, Flow::Row | Flow::Column) {
                    ends(ui, 1, |ui| mode(ui, Icon::Wrap, "Wrap", s.wraps == Some(true), act(Act::Wrap)))
                }
            })
        }
        line(ui, "wh", |ui| {
            size(ui, c, true);
            size(ui, c, false)
        });
        if s.parent == Some(Flow::Grid) && s.floats == Some(false) {
            line(ui, "span", |ui| {
                for (rows, name, tip) in [(false, "C", "Columns it covers"), (true, "R", "Rows it covers")] {
                    ui.row(name, bx().fill_w(), |ui| number(ui, c, Prop::Span(rows), letter(name))).tip(t(tip), "");
                }
            })
        }
        for (i, icon) in [(0, "W"), (2, "H")] {
            // The least and the most, where one was asked for.
            if s.limits[i].flatten().is_some() || s.limits[i + 1].flatten().is_some() {
                line(ui, ("limits", icon), |ui| {
                    for (j, name) in [(i, "Min"), (i + 1, "Max")] {
                        let there = s.limits[j].flatten().is_some();
                        ui.stack(name, bx().fill_w(), |ui| {
                            if there {
                                number(ui, c, Prop::Limit(j), Look { unit: if i == 0 { t("W") } else { t("H") }, ..letter(name) })
                            }
                        });
                    }
                })
            }
        }
        if laid {
            match flow {
                Flow::Grid => grid(ui, c),
                _ => flex(ui, c, flow),
            }
            padding(ui, c)
        }
        if frame {
            ui.row("clip", bx().fill_w().h(28.0).mid(), |ui| {
                ui.check("on", t("Clip content"), s.clips == Some(true), act(Act::Clip));
            });
        }
    });
}

/// A width or a height, and how it is worked out.
fn size(ui: &mut U, c: Cards, across: bool) {
    let s = c.s;
    let (p, name) = if across { (Prop::W, "W") } else { (Prop::H, "H") };
    let how = s.sizing[!across as usize];
    let words = match how {
        Some(Sizing::Hug) => t("Hug"),
        Some(Sizing::Fill) => t("Fills"),
        _ => "",
    };
    number_menu(ui, c, p, None, Look { unit: words, ..letter(name) }, Pop::Size(across), || {
        let value = p.of(s).map(|v| show(v, 0)).unwrap_or_default();
        let holds = s.frame == Some(true) && s.flow != Some(Flow::Free) || s.is_text();
        let sits = s.board == Some(false) && s.parent.is_some_and(|f| f != Flow::Free) && s.floats == Some(false);
        let mut v = vec![Item::new(format!("{} ({value})", t("Fixed")), act(Act::Size(across, Sizing::Fixed))).on(how == Some(Sizing::Fixed))];
        if holds || how == Some(Sizing::Hug) {
            v.push(Item::new(t("Hug contents"), act(Act::Size(across, Sizing::Hug))).on(how == Some(Sizing::Hug)))
        }
        if sits || how == Some(Sizing::Fill) {
            v.push(Item::new(t("Fill container"), act(Act::Size(across, Sizing::Fill))).on(how == Some(Sizing::Fill)))
        }
        v.push(Item::LINE);
        let i = if across { 0 } else { 2 };
        for (j, add, remove) in [(i, ["Add min width", "Add min height"], ["Remove min width", "Remove min height"]), (i + 1, ["Add max width", "Add max height"], ["Remove max width", "Remove max height"])] {
            let there = s.limits[j].flatten().is_some();
            v.push(Item::new(t(if there { remove } else { add }[!across as usize]), act(Act::Limit(j, !there))))
        }
        v
    })
}

fn flex(ui: &mut U, c: Cards, flow: Flow) {
    let s = c.s;
    let main = if flow == Flow::Row { 0 } else { 1 };
    let spread = s.spread == Some(true);
    ui.row("spot", bx().fill_w().gap(6.0), |ui| {
        // Where the layers gather.
        let at = s.gathered.unwrap_or_default();
        ui.col("nine", bx().size(78.0, 78.0).round(6.0).bg(FIELD).pad(3.0), |ui| {
            for y in 0..3u8 {
                ui.row(y, bx().fill(), |ui| {
                    for x in 0..3u8 {
                        // Spread layers have no place along their way: the whole line is on.
                        let on = |i: usize, v: u8| at[i] == Some(v) || spread && i == 1 - main;
                        let is = if spread { on(main, [x, y][main]) } else { at[0].unwrap_or(0) == x && at[1].unwrap_or(0) == y };
                        ui.row(x, bx().fill().center().round(4.0).bg(if is { ACCENT_SOFT } else { Ink::CLEAR }).hover(if is { ACCENT_SOFT } else { FIELD_HOVER }), |ui| {
                            ui.rect("dot", bx().size(4.0, 4.0).round(2.0).bg(if is { ACCENT_TEXT } else { INK_FAINT }));
                        })
                        .on_click(act(Act::Gather(x, y)));
                    }
                });
            }
        });
        ui.col("gaps", bx().fill_w().gap(6.0), |ui| {
            for i in [main, 1 - main].into_iter().take(1 + (s.wraps == Some(true)) as usize) {
                let look = with(if i == 0 { Icon::GapH } else { Icon::GapV });
                if i != main {
                    number(ui, c, Prop::Gap(i), look);
                    continue;
                }
                number_menu(ui, c, Prop::Gap(i), spread.then(|| t("Auto").into()), Look { prose: spread, ..look }, Pop::Gap, || {
                    let v = s.gaps[i].map(|v| show(v, 2)).unwrap_or_default();
                    vec![Item::new(v, act(Act::GapAuto(false))).on(!spread), Item::new(t("Auto (space between)"), act(Act::GapAuto(true))).on(spread)]
                })
            }
        });
    });
}

fn grid(ui: &mut U, c: Cards) {
    for (rows, name, add) in [(false, "Columns", "Add a column"), (true, "Rows", "Add a row")] {
        ui.stack(name, bx().fill_w().h(24.0), |ui| {
            ui.row("name", bx().fill().mid(), |ui| label(ui, name));
            ui.row("add", bx().fill().justify(kalka_ui::Align::End).float(Float::At(5.0, 0.0)), |ui| small(ui, Icon::Plus, add, false, act(Act::AddTrack(rows))));
        });
        let none: &Vec<Track> = &vec![];
        let tracks = c.s.tracks[rows as usize].as_ref().unwrap_or(none);
        for (i, tr) in tracks.iter().enumerate() {
            line(ui, (name, i), |ui| {
                let unit = match tr.unit {
                    Unit::Share => "fr",
                    Unit::Pixels => "px",
                    Unit::Auto => "",
                };
                let p = Prop::Track(rows, i);
                let shown = if tr.unit == Unit::Auto { t("Auto").to_string() } else { show(tr.size, 2) };
                ui.value(p, &shown, Look { label: if rows { "R" } else { "C" }, unit, prose: tr.unit == Unit::Auto, ..Look::default() }, move |e| msg(Msg::Set(p, e)));
                let units = [(Unit::Share, "Fill (fr)"), (Unit::Pixels, "Fixed (px)"), (Unit::Auto, "Auto")];
                let name = |u: Unit| units.iter().find(|x| x.0 == u).map_or("", |x| x.1);
                choice(ui, c, t(name(tr.unit)), Pop::Unit(rows, i), || one_of(&units.map(|u| u.0), Some(tr.unit), name, |u| Act::TrackUnit(rows, i, u)));
                ends(ui, 1, |ui| small(ui, Icon::Minus, "Remove", false, act(Act::DropTrack(rows, i))))
            })
        }
    }
    line(ui, "gaps", |ui| {
        number(ui, c, Prop::Gap(0), with(Icon::MoveH));
        number(ui, c, Prop::Gap(1), with(Icon::MoveV))
    })
}

fn padding(ui: &mut U, c: Cards) {
    let p = c.s.padding;
    let four = c.k.design.four_pads || p[1] != p[3] || p[0] != p[2];
    let button = |ui: &mut U| ends(ui, 1, |ui| mode(ui, Icon::Scan, "Individual padding", four, msg(Msg::FourPads)));
    if !four {
        line(ui, "padding", |ui| {
            number(ui, c, Prop::PadAcross, with(Icon::PadH));
            number(ui, c, Prop::PadDown, with(Icon::PadV));
            button(ui)
        });
        return;
    }
    line(ui, "padding", |ui| {
        number(ui, c, Prop::Pad(0), with(Icon::PadTop));
        number(ui, c, Prop::Pad(1), with(Icon::PadRight));
        button(ui)
    });
    line(ui, "padding 2", |ui| {
        number(ui, c, Prop::Pad(2), with(Icon::PadBottom));
        number(ui, c, Prop::Pad(3), with(Icon::PadLeft));
        ends(ui, 1, |_| {})
    })
}

/// Of a page with nothing on it, how to begin.
pub(crate) fn nothing_yet(k: &Kalka) -> String {
    t(if k.has_ai() { "Nothing on it yet. Draw a frame with F, or ask Pebble." } else { "Nothing on it yet. Draw a frame with F." }).into()
}

/// Nothing is picked: what the page is made of, and where it is kept.
pub fn page<'a>(ui: &mut U<'a>, k: &'a Kalka) {
    let tab = k.now();
    let e = &tab.edit;
    ui.col("page", bx().fill().pads(14.0, 4.0, 14.0, 20.0).scroll(), |ui| {
        ui.col("name", bx().fill_w().pads(0.0, 10.0, 0.0, 12.0).gap(2.0), |ui| {
            ui.text(e.doc.pages()[e.page].name.clone(), txt(14.0).semibold().fill());
            let n = e.doc.layers(e.body()).count();
            let words = match n {
                0 => nothing_yet(k),
                1 => t("1 artboard").into(),
                n => crate::words::say("{0} artboards", &[&n]),
            };
            ui.text(words, txt(13.0).line(18.0).color(INK_MUTED).fill().wrap());
        });
        let c = k.design.reader.seen.as_ref().map(|s| Cards::new(k, s));
        if let Some(c) = c {
            super::made::view(ui, k, c);
            super::modes::of_page(ui, c);
            super::modes::variables(ui, c);
            super::icons::all_here(ui, k);
        }
        crate::parts::local_styles(ui, k);
        if let Some(c) = c {
            ui.col("ground", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
                head(ui, "Background", |_| {});
                super::paints::page(ui, c)
            });
        }
        super::paints::hair(ui, "Theme");
        if let Some(c) = c {
            super::modes::none_yet(ui, c)
        }
        crate::export::section(ui, k, true)
    });
    ui.hline();
    // The foot says where the work goes, and takes it there when it is nowhere yet.
    let kept = tab.path.as_ref().map(|p| p.file_name().unwrap_or(p.as_os_str()).to_string_lossy().into_owned());
    ui.row("foot", bx().fill_w().h(56.0).mid().pads(14.0, 0.0, 14.0, 0.0).gap(8.0), |ui| {
        ui.col("words", bx().fill_w().gap(1.0), |ui| {
            ui.text(t(if kept.is_some() { "Saved in" } else { "Not saved yet" }), txt(12.0).color(INK_MUTED));
            ui.text(kept.clone().unwrap_or_else(|| tab.name()), txt(13.0).fill());
        });
        if !e.doc.is_saved() {
            ui.text_button("save", t("Save"), false, crate::Msg::Do(crate::Command::Save));
        }
    });
}
