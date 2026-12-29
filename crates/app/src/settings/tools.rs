// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Kalka given to the agents of other apps: how each is connected, and the tools they may use.
use super::brain_marks::library;
use super::bricks::{line_button, row_of, side, side_and, switch, switch_of};
use super::links::{sign, tile as app_tile, tile_width, title};
use super::msg;
use crate::words::say;
use crate::{Kalka, t};
use kalka_agent::Tool;
use kalka_ui::theme::*;
use kalka_ui::{Cx, Ui, bx, txt};

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Client {
    #[default]
    Claude,
    Codex,
    /// Any app that takes a file of settings.
    Other,
    /// On the web or another computer.
    Far,
}
const CLIENTS: [(Client, &str); 3] = [(Client::Claude, "Claude Code"), (Client::Codex, "Codex"), (Client::Other, "Another app")];

#[derive(Clone, Debug)]
pub enum Msg {
    For(Client),
    /// What connects the client that is shown.
    Copy,
    Address,
    /// Never shown, only copied.
    Key,
    /// The panel that connects an app.
    Setup(Client),
    /// The panel of the tools.
    Choose(bool),
    Turn(&'static str),
    /// All those that change the document, or all the others.
    Family(bool, bool),
    Every,
    Far(super::far::Msg),
}
fn say_so(m: Msg) -> super::Msg {
    super::Msg::Tools(m)
}

#[derive(Default)]
pub struct State {
    client: Client,
    /// The panel of `client` is there.
    pub setup: bool,
    pub open: bool,
    /// What was copied last, for its button to say so.
    copied: &'static str,
}

/// How the client that is shown is connected.
fn setup(c: Client) -> String {
    let v = kalka_agent::setup(&kalka_renew::program().unwrap_or_else(|| "kalka".into()));
    match c {
        Client::Claude => v["claude"].as_str().unwrap_or_default().into(),
        Client::Codex => v["codex"].as_str().unwrap_or_default().into(),
        Client::Other | Client::Far => serde_json::to_string_pretty(&v["json"]).unwrap_or_default(),
    }
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let s = &mut k.settings.tools;
    let mut copy = |what: &'static str, words: &str| {
        cx.copy(words);
        s.copied = what
    };
    match m {
        Msg::For(c) => (s.client, s.copied) = (c, ""),
        Msg::Copy => copy("setup", &setup(s.client)),
        Msg::Address => {
            if let Some(a) = k.agents.address() {
                copy("address", &a.url())
            }
        }
        Msg::Key => {
            if let Some(a) = k.agents.address() {
                copy("key", &a.key)
            }
        }
        Msg::Setup(c) => {
            k.settings.put_away();
            let s = &mut k.settings.tools;
            (s.client, s.copied, s.setup) = (c, "", true);
            if c == Client::Far && k.own.prefs.remote_agents {
                crate::agent::remote::ask(k)
            }
        }
        Msg::Choose(open) => {
            k.settings.put_away();
            k.settings.tools.open = open
        }
        Msg::Turn(name) => k.own.prefs.set(|p| if p.tools_off.iter().any(|o| o == name) { p.tools_off.retain(|o| o != name) } else { p.tools_off.push(name.into()) }),
        Msg::Family(writes, on) => k.own.prefs.set(|p| {
            p.tools_off.retain(|o| !family(writes).any(|t| t.name == o));
            if !on {
                p.tools_off.extend(family(writes).map(|t| t.name.to_string()))
            }
        }),
        Msg::Far(m) => {
            if super::far::update(k, m, cx) {
                k.settings.tools.copied = "far"
            }
        }
        Msg::Every => k.own.prefs.set(|p| p.every_tool = !p.every_tool),
    }
}

/// Those a person decides about: finding the others and running them is no tool of its own.
fn all() -> impl Iterator<Item = &'static Tool> {
    kalka_agent::tools().iter().filter(|t| !matches!(t.name, "find_tools" | "run_tool"))
}
fn family(writes: bool) -> impl Iterator<Item = &'static Tool> {
    all().filter(move |t| t.step.is_empty() != writes)
}
fn is_on(k: &Kalka, tool: &Tool) -> bool {
    !k.own.prefs.tools_off.iter().any(|o| o == tool.name)
}

const LATER: &str = "Run this once in a terminal, then start a new conversation.";
const ADD_IT: &str = "Add this to the MCP settings of the app, then start it again.";

fn how<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.settings.tools;
    ui.row("how", bx().fill_w().mid().gap(12.0).pads(0.0, 0.0, 0.0, 8.0), |ui| {
        ui.text(t(if s.client == Client::Other { ADD_IT } else { LATER }), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
        line_button(ui, "copy", copied(s, "setup"), say_so(Msg::Copy));
    });
    ui.col("code", bx().fill_w().pad_xy(12.0, 10.0).round(8.0).bg(FIELD), |ui| {
        ui.text(setup(s.client), txt(12.0).mono().line(18.0).wrap().fill());
    });
}
fn copied(s: &State, what: &str) -> &'static str {
    if s.copied == what { "Copied" } else { "Copy" }
}

/// The apps Kalka can be given to, by their logos.
pub fn apps<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, wide: f32) {
    ui.col("apps", bx().fill_w().gap(12.0), |ui| {
        title(ui, "Draw here from another app", "The agent you already use sees the open design, and draws in it with you.");
        let (w, s) = (tile_width(wide), &k.settings.tools);
        ui.row("tiles", bx().fill_w().wrap(8.0).gap(8.0).pad_xy(8.0, 0.0), |ui| {
            let mut one = |c, mark: &'static str, name: &'static str, about| {
                app_tile(ui, w, name, |ui| if mark.is_empty() { sign(ui, if c == Client::Far { kalka_ui::Icon::Globe } else { kalka_ui::Icon::Plug }, 32.0) } else { library(ui, mark, 32.0) }, if mark.is_empty() { t(name) } else { name }, t(about), "", "See how", s.setup && s.client == c, msg(say_so(Msg::Setup(c))))
            };
            one(Client::Claude, "claude", "Claude Code", "One command in a terminal");
            one(Client::Codex, "codex", "Codex", "One command in a terminal");
            one(Client::Other, "", "Another app", "By its MCP settings, or by an address");
            one(Client::Far, "", "An agent elsewhere", "On the web or another computer, through your server")
        });
    });
}

/// How an app is connected, beside the page.
pub fn setup_panel<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.settings.tools;
    if !s.setup {
        return;
    }
    if s.client == Client::Far {
        return super::far::panel(k, ui, copied(s, "far"));
    }
    let name = CLIENTS.iter().find(|c| c.0 == s.client).map_or("", |c| c.1);
    let state = |ui: &mut Ui<'a, crate::Msg>| {
        let on = k.has_agents();
        ui.rect("dot", bx().size(6.0, 6.0).round(3.0).bg(if on { WORKS } else { INK_OFF }));
        ui.text(t(if on { "An agent is connected" } else { "Waiting for a connection" }), txt(13.0).color(INK_MUTED).fill());
    };
    side_and(ui, if s.client == Client::Other { t(name) } else { name }, msg(super::Msg::Aside), state, |ui| {
        ui.col("setup", bx().fill_w(), |ui| how(k, ui));
        if s.client != Client::Other {
            return;
        }
        ui.col("direct", bx().fill_w().gap(4.0).pads(0.0, 12.0, 0.0, 0.0), |ui| {
            ui.text(t("Direct connection"), txt(14.0).semibold().line(20.0).fill());
            ui.text(t("For apps that reach Kalka by an address of this computer. Nothing outside it can."), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
        });
        let Some(a) = k.agents.address() else {
            ui.text(t("Kalka could not open its port. Start it again to retry."), txt(13.0).color(DANGER).line(18.0).wrap().fill());
            return;
        };
        let url = a.url();
        for (key, name, about, m) in [("address", "Address", url.as_str(), Msg::Address), ("key", "Key", t("The app sends it with each request. Treat it like a password."), Msg::Key)] {
            ui.row(key, bx().fill_w().mid().gap(12.0), |ui| {
                ui.col("words", bx().fill_w().gap(1.0), |ui| {
                    ui.text(t(name), txt(14.0).medium().line(20.0).fill());
                    ui.text(about, txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
                });
                line_button(ui, key, copied(s, key), say_so(m));
            });
        }
    })
}

/// What every agent that draws in Kalka may do, on the page Agent.
pub fn allowed<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let (on, of) = (all().filter(|t| is_on(k, t)).count(), all().count());
    row_of(ui, t("Tools"), &say("{0} of {1} are on, for every agent that draws in Kalka.", &[&on, &of]), |ui| {
        line_button(ui, "choose", "Choose", say_so(Msg::Choose(true)));
    });
    switch(ui, "Show every tool at once", "Usually an agent sees the main tools and looks for the others when it needs them, which costs less.", k.own.prefs.every_tool, say_so(Msg::Every));
}

pub fn panel<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    if !k.settings.tools.open {
        return;
    }
    side(ui, "Tools", msg(say_so(Msg::Choose(false))), |ui| {
        for (writes, name) in [(false, "Look at the document"), (true, "Change the document")] {
            let on = family(writes).any(|t| is_on(k, t));
            ui.col(name, bx().fill_w(), |ui| {
                switch_of(ui, t(name), "", on, say_so(Msg::Family(writes, !on)));
                for tool in family(writes) {
                    let words = words_of(tool.name);
                    switch_of(ui, if words.is_empty() { tool.name } else { t(words) }, if words.is_empty() { tool.about } else { tool.name }, is_on(k, tool), say_so(Msg::Turn(tool.name)))
                }
            });
        }
    })
}

/// A tool in the words of a person; what it says of itself is for agents. Nothing for one that is not here
/// yet, which is then shown as agents see it.
pub(super) fn words_of(tool: &str) -> &'static str {
    match tool {
        "write_html" => "Draw a screen or a piece of one",
        "edit_html" => "Correct a passage of a layer’s code",
        "batch_update" => "Change several layers in one go",
        "get_screenshot" => "Take a picture of the design",
        "get_selection" => "See what you selected",
        "find_nodes" => "Search for layers",
        "get_page_tree" => "Go through the list of layers",
        "get_html" => "Read a layer’s code",
        "clone_node" => "Duplicate a layer",
        "delete_node" => "Delete layers",
        "set_variable" => "Create and change variables",
        "get_design_guide" => "Read Kalka’s design advice",
        "get_node" => "Read the details of one layer",
        "reparent_node" => "Move a layer in the list",
        "update_css_class" => "Create and change shared styles",
        "get_css_classes" => "Read the shared styles",
        "list_variables" => "Read the variables",
        "list_pages" => "See which pages there are",
        "create_page" => "Add a page",
        "switch_page" => "Go to another page",
        "select_nodes" => "Select layers for you",
        "viewport_zoom_to_fit" => "Move your view to a layer",
        "undo" => "Take back its own change",
        "redo" => "Put its own change back",
        "generate_image" => "Have a picture drawn, with your key",
        "generate_svg" => "Have an SVG drawn, with your key",
        "vectorize_image" => "Turn a picture into shapes, with your key",
        "find_photo" => "Add a photo from Pexels or Unsplash, with your key",
        "find_icons" => "Look for icons on Iconify",
        "get_components" => "Read the components and their code",
        "write_component" => "Create and change components in code",
        "use_component" => "Place components and set their values",
        "get_project_memory" => "Read the brief, the rules and the decisions",
        "update_project_memory" => "Note in the project what you told it",
        "get_comments" => "Read the comments and the notes for developers",
        "reply_to_comment" => "Answer a comment",
        "resolve_comment" => "Close a comment once it is done",
        "add_comment" => "Leave a comment on a layer",
        "get_frame_reviews" => "See which frames are ready to build",
        "set_frame_review" => "Say where a frame stands, when you ask",
        "animate_layers" => "Change how layers move",
        "get_animations" => "Read the animations",
        "set_interactions" => "Say what a click, a hover or a scroll does",
        "get_interactions" => "Read what the layers do",
        "get_site" => "See the site you opened in Build",
        "open_site_page" => "Go to another page of your site",
        "bind_to_data" => "Choose which content an element shows",
        "style_whole_site" => "Change a look on the whole site",
        "get_site_contents" => "Read the contents of your site",
        "get_site_changes" => "See what is ready to send",
        "drop_site_changes" => "Take back changes before you send them",
        "create_site_page" => "Ask you for a new page",
        kalka_agent::PROJECT => if kalka_here::BROWSER { "Turn a design into a project, kept in Kalka Cloud" } else { "Turn a design into a project, in a folder you choose" },
        "review_site_changes" => "Show you its changes before you send them",
        "open_file" => "Open a document you opened before",
        "new_document" => "Begin a new document",
        "save_file" => "Save the document where it is",
        "check_design" => "Check the design without a picture",
        "delete_variables" => "Delete variables",
        "import_tokens" => "Bring in variables from a file of tokens",
        "change_page" => "Rename, move, copy and delete pages",
        "arrange_layers" => "Align, group, order and combine layers",
        "get_code" => "Read the design as React, HTML, CSS or SVG",
        "export_layers" => "Export images, PDFs, code and films to a folder",
        "find_fonts" => "Look for free fonts",
        "add_font" => "Add a free font to the document",
        "add_screen_sizes" => "Make the tablet and phone versions of a screen",
        "find_library_components" => "Search your libraries",
        "add_library_component" => "Bring a component of your libraries",
        "import_website" => "Turn a web page into layers",
        "set_status" => "Tell you what it is doing",
        "plan_sections" => "Outline a long page before drawing it",
        "finish_working_on_nodes" => "Say that it is done",
        _ => "",
    }
}
