// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the agent of the chat is asked once a frame is ready to be built, by what the document says to do then.
use crate::bell::Tone;
use super::{chat, crew};
use crate::{Kalka, words::say, t};
use kalka_doc::Id;
use kalka_notes::auto::{Auto, LANGUAGES, SIZES, automations};

const HOW: &str = "The person marked a frame ready to be built, and the team wants this done each time:
- The ready frame stays as it is, with all it holds: any change to it sends it back to be looked at again. Copy it with clone_node and work on the copy.
- All you make goes in one section named “Drafts for” and the name of the frame, to its right with a clear gap (data-kalka-type=\"section\"). When it is there already, add to it, after what it holds.
- A copy is a draft: never mark it ready. Its name is that of the frame and what it is, as in “Home (Story 1080×1920)” or “Home (Spanish)”.
- Keep the variables, classes, components and fonts of the design.
At the end say in two or three short sentences what you made and what someone must look at.";

fn tasks(a: &Auto) -> Vec<String> {
    let mut out = vec![];
    if a.resizes && !a.sizes.is_empty() {
        let all: Vec<String> = a.sizes.iter().map(|i| format!("{} {}×{}", SIZES[*i].1, SIZES[*i].2, SIZES[*i].3)).collect();
        out.push(format!("Make a copy for each of these sizes: {}. Compose it anew for the size: change the order and the scale, leave out what does not fit, keep the message and what to press easy to read. Never stretch or crop.", all.join(", ")))
    }
    if a.translates && !a.languages.is_empty() {
        let all: Vec<&str> = a.languages.iter().map(|i| LANGUAGES[*i].2).collect();
        out.push(format!("Make a copy in each of these languages: {}. Write what someone there would write; names of brands and products stay. Where longer words break the layout, mend it.", all.join(", ")))
    }
    if a.checks {
        out.push("Compare the frame with the design system of the document (list_variables, get_css_classes, its components) and the rules of the project (get_project_memory). For each color, size, space or corner that is not of it, leave a short comment on that very layer with add_comment: what is off, and the value it should have. Change nothing.".into())
    }
    if a.does_own && !a.own.trim().is_empty() {
        out.push(format!("The team's own wish, on a copy too: {}", a.own.trim()))
    }
    out
}

/// Has them done for a frame of the document on screen. Nothing happens when there are none.
pub(crate) fn run(k: &mut Kalka, frame: Id) {
    let tab = &k.tabs[k.tab];
    let tasks = tasks(&automations(&tab.edit.doc));
    if tasks.is_empty() || !k.has_ai() {
        return;
    }
    if !k.has_model() {
        // The panel is where one is connected.
        k.notice = Some(t("Connect an AI, then choose “Run on this frame” in the automations.").into());
        return super::ask(k);
    }
    let i = match k.agents.last_with(tab, 0).map(|c| c.number) {
        Some(n) => k.agents.chats.iter().position(|c| c.number == n).unwrap_or(0),
        None => k.agents.new_chat(tab, 0),
    };
    let d = &mut k.tabs[k.tab].edit.doc;
    let (name, id) = (d.layer_name(frame).to_string(), d.lasting_id(frame));
    let list: Vec<String> = tasks.iter().enumerate().map(|(i, t)| format!("{}. {t}", i + 1)).collect();
    let beside = format!("{HOW}\n\nThe ready frame: {name:?} ({id})\n\n{}", list.join("\n"));
    k.agents.chats[i].aside = true;
    k.say_so(Tone::Agent(0), say("{0} makes the drafts next to the frame.", &[&crew::name(0)]));
    chat::send_turn(k, i, chat::Turn { asked: say("Automations on {0}", &[&format!("“{name}”")]), beside, ..Default::default() })
}
