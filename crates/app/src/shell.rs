// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where everything is in the window.
use crate::layout::{self, EDGE_W, Side};
use crate::aside::Task;
use crate::{Command, Kalka, Msg, agent, bell, build, code, commands, design, draw, export, files, fill, find, folder, home, keys, knob, left, link, over_field, palette, parts, people, products, proto, rail, rename, reshape, screens, settings, stage, t, top_bar, welcome, with_ai};
use kalka_ui::theme::*;
use kalka_prefs::Stand;
use kalka_ui::{Bx, Enter, Float, Ui, bx, txt};

/// The menu or the popover that is open: one at a time, for the whole window.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Pop {
    App,
    Zoom,
    /// Where the tools and the panels stand.
    Layout,
    /// What was said since the app opened.
    Bell,
    About,
    /// What the tools leave behind their last button.
    MoreTools,
    /// What the Code panel writes.
    Code,
    /// The choices of a file of the Export section.
    Export(export::Pop),
    /// On a tab, at a place of the window.
    Tab(usize, f32, f32),
    Help,
    /// The panels that have no button of their own.
    MorePanels,
    /// The panels of the rail, on a right click there: which are in it.
    RailMenu(f32, f32),
    Palette,
    /// The panel of shortcuts.
    Keys,
    /// The value of a padding or of the gap of the selected frame, typed on the canvas.
    Knob(kalka_edit::Knob),
    /// The words of a form field, typed over on the canvas.
    OverField,
    /// The ways to see colours, on the canvas.
    Vision,
    /// The label of an arrow between screens.
    Arrow,
    /// Its colour.
    ArrowInk,
    /// The address some words open.
    Link,
    /// Shapes in space and files of them, to place one or put it in place of another.
    Solid(bool),
    /// A path made simpler, or one further out.
    Reshape,
    /// The lists of the site on screen.
    /// The other tools of a group, by its place in `commands::TOOLS`.
    Tools(usize),
    /// The choices of a setting, or what it asks to be sure.
    Setting(&'static str),
    /// On what was said in the chat, at a place of the window: the turn, and whether it is what was asked.
    Said(usize, bool, f32, f32),
    /// On a page of the list, at a place of the window.
    Page(usize, f32, f32),
    /// The pages the selection can go to.
    Pages,
    /// What splits a pane of the canvas.
    Pane(u32),
    /// On the canvas or a layer, at a place of the window.
    Context(f32, f32),
    /// Something of the right panel.
    Design(design::Pop),
    /// Something of Home.
    Home(home::Pop),
    /// Something of the prototype.
    Proto(proto::Pick),
    /// Something of components, variables or styles.
    Parts(parts::Pick),
    /// Something for developers.
    Hand(people::Hand),
    /// Of the bar under the selected screen.
    Under(crate::agent::under::Pop),
    /// Everyone who has the document open.
    People,
    /// Who else gets the document.
    Share,
}

pub use crate::layout::{Spots, TOP_H};

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, Msg>) {
    ui.menu_words(t("Search"), t("No results"));
    if k.settings.is_open() {
        settings::view(k, ui)
    } else if k.welcome.is_open() {
        // The window itself is behind the questions, and arranges itself as they are answered.
        ui.stack("window", bx().fill().bg(if k.is_wide() && !k.is_home() { design::ground(k) } else { GROUND }), |ui| {
            if !k.is_home() {
                editor(k, ui, Spots::of(k, ui.window()))
            }
            welcome::view(k, ui)
        });
    } else if k.is_home() {
        home::view(k, ui)
    } else if k.playing().is_some() {
        ui.col("window", bx().fill().bg(proto::backdrop(k)), |ui| {
            top_bar::view(k, ui);
            proto::present(k, ui)
        }).holds_window(TOP_H);
    } else {
        let s = Spots::of(k, ui.window());
        ui.stack("window", bx().fill().bg(if k.bare || k.is_wide() { design::ground(k) } else { GROUND }), |ui| {
            editor(k, ui, s);
            welcome::tour::view(k, ui)
        }).on_files(|f| Msg::Dropped(f, None)).holds_window(if k.bare || k.is_wide() { 0.0 } else { TOP_H });
    }
    if let Some(Pop::Context(x, y)) = k.pop {
        ui.menu("context", Float::Window(x, y), 252.0, commands::context_menu(k), Msg::Pop(None))
    }
    match k.pop {
        Some(Pop::Tab(i, x, y)) => ui.menu("tab", Float::Window(x, y), 190.0, top_bar::tab_menu(k, i), Msg::Pop(None)),
        Some(Pop::Page(i, x, y)) => ui.menu("page", Float::Window(x, y), 180.0, left::page_menu(k, i), Msg::Pop(None)),
        Some(Pop::Pages) => {
            let s = Spots::of(k, ui.window()).stage;
            ui.menu("pages", Float::Window(s.x + s.w / 2.0 - 110.0, s.y + 60.0), 220.0, commands::pages(k), Msg::Pop(None))
        }
        Some(Pop::Palette) => palette::view(k, ui),
        Some(Pop::Keys) => keys::panel(k, ui),
        Some(Pop::About) => bell::about(ui),
        Some(Pop::Reshape) => reshape::view(k, ui),
        Some(Pop::Knob(_)) => knob::view(k, ui),
        Some(Pop::OverField) => over_field::view(k, ui),
        Some(Pop::Arrow) => screens::field(k, ui),
        Some(Pop::Link) => link::view(k, ui),
        Some(Pop::Solid(swaps)) => design::space::sheet(k, ui, swaps),
        Some(Pop::Proto(proto::Pick::Map)) => proto::flow_map(k, ui),
        _ => {}
    }
    screens::bar(k, ui);
    parts::ghost(k, ui);
    build::piece_ghost(k, ui);
    parts::libraries(k, ui);
    parts::version_window(k, ui);
    parts::playground(k, ui);
    files::view(k, ui);
    design::dropper::view(k, ui);
    home::windows(k, ui);
    draw::view(k, ui);
    agent::autos::view(k, ui);
    settings::over(k, ui);
    settings::server::window(k, ui);
    agent::phone::view(k, ui);
    top_bar::frame(k, ui);
    bell::said(k, ui)
}

/// The document and what stands around it.
fn editor<'a>(k: &'a Kalka, ui: &mut Ui<'a, Msg>, s: Spots) {
    if k.bare {
        ui.col("stage", bx().fill(), |ui| stage(k, ui, &s));
        top_bar::pill(k, ui);
        return;
    }
    if k.at_door() && k.is_wide() {
        side(k, ui, bx().fill(), |ui| build::door(k, ui));
        layout::rail_isle(ui, |ui| rail::view(k, ui));
        return top_bar::isles(k, ui);
    }
    if k.sees_variables() && k.is_wide() {
        ui.col("page", bx().fill().pads(62.0, 56.0, 8.0, 62.0), |ui| {
            ui.col("isle", layout::isle(PANEL).fill().pad(1.0), |ui| parts::variables(k, ui));
        });
        layout::rail_isle(ui, |ui| rail::view(k, ui));
        with_ai::islands(k, ui);
        return top_bar::isles(k, ui);
    }
    if k.is_wide() {
        side(k, ui, bx().fill(), |ui| _ = ui.col("stage", bx().fill(), |ui| stage(k, ui, &s)));
        if let Some(at) = s.foot {
            ui.col("timeline", layout::isle(PANEL).pad(1.0).size(at.w, at.h).float(Float::At(at.x, at.y)), |ui| proto::timeline(k, ui, at.w));
        }
        k.arrive(ui, "rail-comes", -24.0, 0.0, |ui| layout::rail_isle(ui, |ui| rail::view(k, ui)));
        with_ai::islands(k, ui);
    } else {
        ui.col("frame", bx().fill(), |ui| {
            top_bar::view(k, ui);
            // The rail is outside the sheet, and drawn after it: the button of the open panel is a part of it.
            ui.stack("main", bx().fill().pads(0.0, 0.0, EDGE_W, EDGE_W), |ui| {
                // From home or the settings, the document comes up to its place.
                ui.row("sheet-at", bx().fill().pads(EDGE_W + layout::RAIL_W - 1.0, 0.0, 0.0, 0.0).enter(Enter::From(0.0, 14.0, 0.0)), |ui| {
                    ui.row("sheet", bx().fill().bg(GROUND).border(LINE).round(12.0).pad(1.0).clip(), |ui| {
                        side(k, ui, bx().fill().bg(PANEL).round(11.0), |ui| {
                            if k.at_door() {
                                return build::door(k, ui);
                            }
                            if k.sees_variables() {
                                return parts::variables(k, ui);
                            }
                            if let Some(at) = s.left.filter(|_| k.stand(Side::Left) == Stand::Docked) {
                                ui.col("left", k.arrives(bx().w(at.w - 1.0).fill_h(), -36.0, 0.0), |ui| left_panel(k, ui));
                                layout::split(ui, Side::Left)
                            }
                            ui.col("middle", bx().fill(), |ui| {
                                ui.stack("stage", bx().fill().bg(design::ground(k)).clip(), |ui| stage(k, ui, &s));
                                if let Some(at) = s.foot {
                                    ui.col("timeline", bx().fill_w().h(at.h), |ui| proto::timeline(k, ui, at.w));
                                }
                            });
                            if let Some(at) = s.right.filter(|_| k.stand(Side::Right) == Stand::Docked) {
                                layout::split(ui, Side::Right);
                                ui.col("right", k.arrives(bx().w(at.w - 2.0).fill_h(), 36.0, 0.0), |ui| design::view(k, ui));
                            }
                        })
                    });
                });
                rail::view(k, ui)
            });
        });
        top_bar::opening(k, ui)
    }
    if k.sees_variables() || k.at_door() {
        return;
    }
    build::lands(k, ui, s.stage);
    let over = |side| k.is_wide() || k.stand(side) == Stand::Floating;
    if let Some(at) = s.left.filter(|_| over(Side::Left)) {
        k.arrive(ui, "left-comes", -40.0, 0.0, |ui| layout::over(k, ui, Side::Left, at, |ui| left_panel(k, ui)))
    }
    if let Some(at) = s.right.filter(|_| over(Side::Right)) {
        layout::over(k, ui, Side::Right, at, |ui| design::view(k, ui))
    }
    if k.is_wide() {
        k.arrive(ui, "top-comes", 0.0, -18.0, |ui| top_bar::isles(k, ui))
    }
}

/// The side of the app that is open. Designs are on the left and sites on the right: from one to the other, the whole
/// sheet slides, and what stands around it stays.
fn side<'a>(k: &'a Kalka, ui: &mut Ui<'a, Msg>, b: Bx, body: impl FnOnce(&mut Ui<'a, Msg>)) {
    let site = k.in_build();
    let to = if site { 1.0 } else { -1.0 };
    let turns = ui.went("side").is_some_and(|was| was != to);
    ui.ease("side", to, 0.0);
    ui.row(("side", site), b.enter(Enter::Side(to)), |ui| {
        // What is on the sheet that comes is in its place on it.
        let was = ui.at_once(turns);
        ui.at_once(turns || was);
        body(ui);
        ui.at_once(was);
    });
}

/// The canvas, or the file of the folder that has its place.
fn stage<'a>(k: &'a Kalka, ui: &mut Ui<'a, Msg>, s: &Spots) {
    if !folder::instead(k, ui, s) && !build::instead(k, ui, s) {
        stage::view(k, ui, s.stage)
    }
}

/// The panel the rail opened.
fn left_panel<'a>(k: &'a Kalka, ui: &mut Ui<'a, Msg>) {
    // It comes from the side of the rail its button is on.
    let at = rail::place(k) as f32;
    let was = ui.ease("panel-at", at, 0.3);
    let down = if at == was { 0.0 } else { 14.0 * (at - was).signum() };
    ui.col(("panel", k.panel, k.task(), people::is_aside(k)), bx().fill().enter(Enter::From(0.0, down, 0.0)), |ui| panel_of(k, ui));
}
fn panel_of<'a>(k: &'a Kalka, ui: &mut Ui<'a, Msg>) {
    match k.panel {
        Some(rail::Panel::Agent) if k.has_ai() => agent::panel::view(k, ui),
        Some(rail::Panel::Layers) if k.task().is_some() => match k.task() {
            Some(Task::Rename) => rename::view(k, ui),
            Some(Task::Fill) => fill::view(k, ui),
            _ => products::view(k, ui),
        },
        Some(rail::Panel::Layers) if k.find.is_open() => find::view(k, ui),
        Some(rail::Panel::Project) => agent::project::view(k, ui),
        Some(rail::Panel::Assets) if k.has_pieces() => build::pieces_panel(k, ui),
        Some(rail::Panel::Assets) => parts::assets(k, ui),
        Some(rail::Panel::Lint) => parts::issues(k, ui),
        Some(rail::Panel::History) => parts::versions(k, ui),
        Some(rail::Panel::Layers | rail::Panel::Agent) => left::view(k, ui),
        Some(rail::Panel::Code) if people::is_aside(k) => people::beside(k, ui),
        Some(rail::Panel::Code) => code::view(k, ui),
        Some(rail::Panel::Comments) => people::panel(k, ui),
        Some(rail::Panel::Folder) => folder::view(k, ui),
        _ => {
            ui.row("soon", bx().fill().center(), |ui| {
                ui.text(t("Not made yet"), txt(13.0).color(INK_FAINT));
            });
        }
    }
}

/// A command as a button's tip: its words and its keys.
pub fn tip_of(c: Command) -> (&'static str, String) {
    (commands::line_of(c).map_or("", |l| t(l.words)), commands::keys_of(c))
}
